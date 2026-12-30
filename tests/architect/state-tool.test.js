import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runState } from '../../src/state-tool.js'
import { createStore } from '../../src/store.js'
import { PluginError } from '../../src/errors.js'
import { bundledSkillDir } from '../../src/skills.js'

const T0 = '2026-01-01T00:00:00.000Z'
const BOUNDARY = { openTurnStartSeq: 5, lastTurn: 3 }

function makeStore() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-state-'))
  return createStore({ dshHome: base, cwd: base, now: () => T0, rand: () => 0.5 })
}

function countingStore(store) {
  let saves = 0
  return {
    get saves() {
      return saves
    },
    get dir() {
      return store.dir
    },
    get workspaceId() {
      return store.workspaceId
    },
    pathOf: (taskId) => store.pathOf(taskId),
    listTasks: () => store.listTasks(),
    loadTask: (taskId) => store.loadTask(taskId),
    findActive: () => store.findActive(),
    saveTask: (task) => {
      saves += 1
      return store.saveTask(task)
    },
    deleteTask: (taskId) => store.deleteTask(taskId),
  }
}

function agentsOf(boundary) {
  return boundary === undefined ? undefined : { turnBoundaryOf: () => boundary }
}

function makeCtx({ agents = agentsOf(BOUNDARY), skills } = {}) {
  const ctx = {
    userQuestions: {
      async ask() {
        return { answers: [] }
      },
    },
    get(name) {
      if (name === 'agents') return agents
      if (name === 'skills') return skills
      return undefined
    },
  }
  if (skills) ctx.skills = skills
  return ctx
}

// agents 缺失用 null 表示（缺省键才落到默认 BOUNDARY）。
const NO_AGENTS_CTX = makeCtx({ agents: null })

function userEvent(seq, id) {
  return { type: 'user/message', seq, data: { id, source: { kind: 'user' }, content: [] } }
}

function makeExec({ events = [], withSession = true, callId = 'call-1' } = {}) {
  const agent = { cwd: '/w' }
  if (withSession) agent.session = { async readEvents() { return events } }
  return { callId, agent }
}

async function seed(store, overrides = {}) {
  const task = {
    schemaVersion: 2,
    taskId: 'task-1',
    workspaceId: 'w',
    title: '相册整理',
    status: 'eliciting',
    round: 0,
    confirmEpoch: 0,
    createdAt: T0,
    updatedAt: T0,
    decisions: [],
    rules: [],
    facts: [],
    open: [],
    nextFrontier: [],
    ...overrides,
  }
  store.saveTask(task)
  return task
}

function confirmDecision(epoch, extra = {}) {
  return {
    qid: 'q1',
    topic: '共识确认',
    caseId: 'consensus-confirm',
    optionId: 'confirm',
    label: '确认共识',
    custom: false,
    source: 'card',
    anchor: { kind: 'card', cardId: 'call-0' },
    rev: 1,
    asOf: T0,
    confirmed: true,
    confirmEpoch: epoch,
    ...extra,
  }
}

function assertLossless(value) {
  assert.deepEqual(value, JSON.parse(JSON.stringify(value)))
}

// ---------- start ----------

test('state start：新任务 eliciting/round 0/epoch 0，通用字段齐全', async () => {
  const store = makeStore()
  const ctx = makeCtx()
  const result = await runState({ action: 'start', title: '相册整理' }, { ctx, exec: makeExec(), store, now: () => T0 })
  assert.deepEqual(result, {
    action: 'start',
    taskId: result.taskId,
    status: 'eliciting',
    round: 0,
    confirmEpoch: 0,
    applied: { decisions: 0, rules: 0, facts: 0, open: 0 },
    skillRegistered: false,
  })
  assertLossless(result)
  const task = store.loadTask(result.taskId)
  assert.equal(task.status, 'eliciting')
  assert.equal(task.schemaVersion, 2)
})

test('state start 省略 taskId → randomUUID 形状', async () => {
  const store = makeStore()
  const result = await runState({ action: 'start', title: 't' }, { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 })
  assert.match(result.taskId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
})

test('state start 已有 active → ACTIVE_TASK_EXISTS', async () => {
  const store = makeStore()
  await seed(store)
  await assert.rejects(
    runState({ action: 'start', title: '第二个' }, { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'ACTIVE_TASK_EXISTS',
  )
})

test('state start 多个 active → MULTIPLE_TASKS', async () => {
  const store = makeStore()
  await seed(store)
  await seed(store, { taskId: 'task-2', title: '第二个' })
  await assert.rejects(
    runState({ action: 'start', title: '第三个' }, { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'MULTIPLE_TASKS',
  )
})

test('state start 的 mode 入参被剥除（可传但不落盘）', async () => {
  const store = makeStore()
  const result = await runState(
    { action: 'start', title: 't', mode: 'grill' },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  const task = store.loadTask(result.taskId)
  assert.equal('mode' in task, false)
  assert.equal('mode' in result, false)
})

test('state start taskId 含路径分隔符 → INVALID_ARGUMENT 不落盘', async () => {
  const store = makeStore()
  await assert.rejects(
    runState({ action: 'start', title: 't', taskId: 'a/b' }, { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT',
  )
  await assert.rejects(
    runState({ action: 'start', title: 't', taskId: '../evil' }, { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT',
  )
})

// ---------- update_round ----------

test('state update_round：rules/facts/open/frontier 一次原子提交，round+1', async () => {
  const store = makeStore()
  await seed(store)
  const result = await runState(
    {
      action: 'update_round',
      taskId: 'task-1',
      addRules: [{ id: 'r1', text: '按拍摄日期分组' }],
      addFacts: [{ id: 'f1', claim: '相册共 1200 张', source: 'a.js:1' }],
      open: [{ qid: 'q3', title: '命名规则' }],
      nextFrontier: ['q3'],
      bumpRound: true,
    },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  assert.deepEqual(result.ids, { rules: ['r1'], facts: ['f1'] })
  assert.equal(result.revision, 1)
  assert.equal(result.round, 1)
  assert.deepEqual(result.applied, { decisions: 0, rules: 1, facts: 1, open: 1 })
  assertLossless(result)
  const task = store.loadTask('task-1')
  assert.deepEqual(task.rules, [{ id: 'r1', text: '按拍摄日期分组', confirmed: false, asOf: T0 }])
  assert.deepEqual(task.facts, [{ id: 'f1', claim: '相册共 1200 张', source: 'a.js:1', asOf: T0 }])
  assert.deepEqual(task.open, [{ qid: 'q3', title: '命名规则', rev: 1 }])
  assert.deepEqual(task.nextFrontier, ['q3'])
  assert.equal(task.round, 1)
})

test('state update_round 合并语义：同 qid 更新 rev 不变、同 id rule 覆盖、未提及条目保留', async () => {
  const store = makeStore()
  await seed(store, {
    rules: [{ id: 'r1', text: '旧规则', confirmed: false, asOf: T0 }],
    open: [
      { qid: 'q3', title: '旧标题', rev: 2 },
      { qid: 'q4', title: '无关项', rev: 1 },
    ],
    nextFrontier: ['q3', 'q4'],
    round: 2,
  })
  await runState(
    {
      action: 'update_round',
      taskId: 'task-1',
      addRules: [{ id: 'r1', text: '新规则' }],
      open: [{ qid: 'q3', title: '新标题' }],
      nextFrontier: ['q3', 'q4'],
    },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  const task = store.loadTask('task-1')
  assert.deepEqual(task.rules, [{ id: 'r1', text: '新规则', confirmed: false, asOf: T0 }])
  assert.deepEqual(task.open, [
    { qid: 'q3', title: '新标题', rev: 2 },
    { qid: 'q4', title: '无关项', rev: 1 },
  ])
  assert.equal(task.round, 2) // 未 bumpRound
})

test('state update_round 非法 nextFrontier → 整体拒绝、零写入', async () => {
  const store = makeStore()
  await seed(store)
  const counted = countingStore(store)
  await assert.rejects(
    runState(
      {
        action: 'update_round',
        taskId: 'task-1',
        addRules: [{ id: 'r1', text: 'x' }],
        nextFrontier: ['q9'],
      },
      { ctx: makeCtx(), exec: makeExec(), store: counted, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT',
  )
  assert.equal(counted.saves, 0)
  assert.deepEqual(store.loadTask('task-1').rules, [])
})

test('state update_round 在 confirmed 任务上 → INVALID_TRANSITION 零写入', async () => {
  const store = makeStore()
  await seed(store, { status: 'confirmed' })
  const counted = countingStore(store)
  await assert.rejects(
    runState(
      { action: 'update_round', taskId: 'task-1', addRules: [{ id: 'r1', text: 'x' }] },
      { ctx: makeCtx(), exec: makeExec(), store: counted, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'INVALID_TRANSITION',
  )
  assert.equal(counted.saves, 0)
})

// ---------- record_rule / record_fact / set_open ----------

test('state record_rule：同 id 覆盖、confirmed:false', async () => {
  const store = makeStore()
  await seed(store, { rules: [{ id: 'r1', text: '旧', confirmed: true, asOf: 'old' }] })
  const result = await runState(
    { action: 'record_rule', taskId: 'task-1', id: 'r1', text: '新文本' },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  assert.deepEqual(result.applied, { decisions: 0, rules: 1, facts: 0, open: 0 })
  assert.deepEqual(store.loadTask('task-1').rules, [{ id: 'r1', text: '新文本', confirmed: false, asOf: T0 }])
})

test('state record_rule 缺 taskId → INVALID_ARGUMENT；未知任务 → NO_TASK', async () => {
  const store = makeStore()
  await assert.rejects(
    runState({ action: 'record_rule', id: 'r1', text: 'x' }, { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT',
  )
  await assert.rejects(
    runState(
      { action: 'record_rule', taskId: 'ghost', id: 'r1', text: 'x' },
      { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'NO_TASK',
  )
  await assert.rejects(
    runState(
      { action: 'record_rule', taskId: '../evil', id: 'r1', text: 'x' },
      { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT',
  )
})

test('state record_fact：source 保留、verifiedBy 可选', async () => {
  const store = makeStore()
  await seed(store)
  await runState(
    { action: 'record_fact', taskId: 'task-1', id: 'f1', claim: '共 1200 张', source: 'a.ts:9' },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  await runState(
    { action: 'record_fact', taskId: 'task-1', id: 'f2', claim: '含视频', source: 'b.ts:3', verifiedBy: '脚本 v2' },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  const task = store.loadTask('task-1')
  assert.deepEqual(task.facts[0], { id: 'f1', claim: '共 1200 张', source: 'a.ts:9', asOf: T0 })
  assert.deepEqual(task.facts[1], { id: 'f2', claim: '含视频', source: 'b.ts:3', asOf: T0, verifiedBy: '脚本 v2' })
})

test('state set_open：entries 增/改 + remove 删 + nextFrontier 剪除被删 qid', async () => {
  const store = makeStore()
  await seed(store, {
    open: [{ qid: 'q1', title: '旧一', rev: 1 }],
    nextFrontier: ['q1', 'q2'],
  })
  const result = await runState(
    {
      action: 'set_open',
      taskId: 'task-1',
      entries: [
        { qid: 'q1', title: '新一' },
        { qid: 'q2', title: '新二' },
      ],
      remove: ['q2'],
    },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  assert.deepEqual(result.applied, { decisions: 0, rules: 0, facts: 0, open: 2 })
  const task = store.loadTask('task-1')
  assert.deepEqual(task.open, [{ qid: 'q1', title: '新一', rev: 1 }])
  assert.deepEqual(task.nextFrontier, ['q1'])
})

// ---------- record_text_decision ----------

test('state record_text_decision：锚点有效 → 写入 text_fallback 决策并移出 open', async () => {
  const store = makeStore()
  await seed(store, { open: [{ qid: 'q1', title: '命名', rev: 1 }], nextFrontier: ['q1'] })
  const events = [userEvent(7, 'm7')]
  const exec = makeExec({ events })
  const result = await runState(
    { action: 'record_text_decision', taskId: 'task-1', qid: 'q1', topic: '命名', label: '用户原话：按日期命名' },
    { ctx: makeCtx(), exec, store, now: () => T0 },
  )
  assert.equal(result.qid, 'q1')
  assert.equal(result.rev, 1)
  assert.deepEqual(result.anchor, { kind: 'text_fallback', seq: 7, turn: 3 })
  assert.equal('outcome' in result, false)
  assertLossless(result)
  const task = store.loadTask('task-1')
  const d = task.decisions[0]
  assert.equal(d.source, 'text_fallback')
  assert.equal(d.confirmed, true)
  assert.deepEqual(d.anchor, { kind: 'text_fallback', messageId: 'm7', seq: 7, turn: 3 })
  assert.deepEqual(task.open, [])
  assert.deepEqual(task.nextFrontier, [])
})

test('state record_text_decision：同 qid 重复 → rev 递增、supersedes 指被替代 rev', async () => {
  const store = makeStore()
  await seed(store, {
    decisions: [{
      qid: 'q1',
      topic: '命名',
      optionId: 'by-date',
      label: '按日期',
      custom: false,
      source: 'card',
      anchor: { kind: 'card', cardId: 'call-0' },
      rev: 2,
      asOf: T0,
      confirmed: true,
    }],
  })
  const events = [userEvent(7, 'm7')]
  const result = await runState(
    { action: 'record_text_decision', taskId: 'task-1', qid: 'q1', topic: '命名', label: '改按地点' },
    { ctx: makeCtx(), exec: makeExec({ events }), store, now: () => T0 },
  )
  assert.equal(result.rev, 3)
  const task = store.loadTask('task-1')
  assert.equal(task.decisions.length, 2)
  assert.equal(task.decisions[1].rev, 3)
  assert.equal(task.decisions[1].supersedes, 2)
})

test('state record_text_decision：无 agents 边界 → STALE_ANCHOR 零写入', async () => {
  const store = makeStore()
  await seed(store)
  const counted = countingStore(store)
  const events = [userEvent(7, 'm7')]
  await assert.rejects(
    runState(
      { action: 'record_text_decision', taskId: 'task-1', qid: 'q1', topic: '命名', label: 'x' },
      { ctx: NO_AGENTS_CTX, exec: makeExec({ events }), store: counted, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'STALE_ANCHOR',
  )
  assert.equal(counted.saves, 0)
})

test('state record_text_decision：用户消息早于轮次起点 → STALE_ANCHOR 零写入', async () => {
  const store = makeStore()
  await seed(store)
  const counted = countingStore(store)
  const events = [userEvent(3, 'm3')]
  await assert.rejects(
    runState(
      { action: 'record_text_decision', taskId: 'task-1', qid: 'q1', topic: '命名', label: 'x' },
      { ctx: makeCtx(), exec: makeExec({ events }), store: counted, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'STALE_ANCHOR',
  )
  assert.equal(counted.saves, 0)
})

test('state record_text_decision：无用户消息 → STALE_ANCHOR', async () => {
  const store = makeStore()
  await seed(store)
  const events = [{ type: 'user/message', seq: 9, data: { id: 'm9', source: { kind: 'user-question-reply' } } }]
  await assert.rejects(
    runState(
      { action: 'record_text_decision', taskId: 'task-1', qid: 'q1', topic: '命名', label: 'x' },
      { ctx: makeCtx(), exec: makeExec({ events }), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'STALE_ANCHOR',
  )
})

test('state record_text_decision：agent 无 session → STALE_ANCHOR', async () => {
  const store = makeStore()
  await seed(store)
  await assert.rejects(
    runState(
      { action: 'record_text_decision', taskId: 'task-1', qid: 'q1', topic: '命名', label: 'x' },
      { ctx: makeCtx(), exec: makeExec({ withSession: false }), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'STALE_ANCHOR',
  )
})

test('state record_text_decision：模型自带 anchor/confirmed/asOf/source 被忽略', async () => {
  const store = makeStore()
  await seed(store)
  const events = [userEvent(7, 'm7')]
  await runState(
    {
      action: 'record_text_decision',
      taskId: 'task-1',
      qid: 'q4',
      topic: '占位',
      label: '用户原话',
      anchor: { kind: 'fake', messageId: 'hack' },
      confirmed: false,
      asOf: '1999-01-01T00:00:00.000Z',
      source: 'card',
      confirmEpoch: 99,
    },
    { ctx: makeCtx(), exec: makeExec({ events }), store, now: () => T0 },
  )
  const d = store.loadTask('task-1').decisions[0]
  assert.equal(d.source, 'text_fallback')
  assert.equal(d.confirmed, true)
  assert.equal(d.asOf, T0)
  assert.deepEqual(d.anchor, { kind: 'text_fallback', messageId: 'm7', seq: 7, turn: 3 })
  assert.equal('confirmEpoch' in d, false)
})

test('state record_text_decision：consensus-confirm/revise → 自动回 eliciting、outcome revise', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm', confirmEpoch: 1, round: 4 })
  const events = [userEvent(7, 'm7')]
  const result = await runState(
    {
      action: 'record_text_decision',
      taskId: 'task-1',
      qid: 'q2',
      topic: '共识确认',
      caseId: 'consensus-confirm',
      optionId: 'revise',
      label: '还需修改：命名规则要再谈',
    },
    { ctx: makeCtx(), exec: makeExec({ events }), store, now: () => T0 },
  )
  assert.equal(result.outcome, 'revise')
  const task = store.loadTask('task-1')
  assert.equal(task.status, 'eliciting')
  assert.equal(task.confirmEpoch, 1)
  assert.equal(task.round, 4)
  assert.equal(task.decisions[0].confirmEpoch, 1)
})

test('state record_text_decision：consensus-confirm/confirm → 决策带当前 confirmEpoch', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm', confirmEpoch: 1 })
  const events = [userEvent(7, 'm7')]
  const result = await runState(
    {
      action: 'record_text_decision',
      taskId: 'task-1',
      qid: 'q2',
      topic: '共识确认',
      caseId: 'consensus-confirm',
      optionId: 'confirm',
      label: '确认共识',
    },
    { ctx: makeCtx(), exec: makeExec({ events }), store, now: () => T0 },
  )
  assert.equal(result.outcome, undefined)
  assert.equal(store.loadTask('task-1').decisions[0].confirmEpoch, 1)
})

// ---------- set_status ----------

test('state set_status eliciting→awaiting_confirm：epoch+1', async () => {
  const store = makeStore()
  await seed(store)
  const result = await runState(
    { action: 'set_status', taskId: 'task-1', status: 'awaiting_confirm' },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(result.confirmEpoch, 1)
  assert.equal(result.status, 'awaiting_confirm')
  assertLossless(result)
  assert.equal(store.loadTask('task-1').confirmEpoch, 1)
})

test('state set_status awaiting_confirm→awaiting_confirm：同态跃迁 → INVALID_TRANSITION', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm', confirmEpoch: 1 })
  await assert.rejects(
    runState(
      { action: 'set_status', taskId: 'task-1', status: 'awaiting_confirm' },
      { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'INVALID_TRANSITION',
  )
})

test('state set_status：closed→resume→eliciting→awaiting_confirm 再进，epoch 累计到 2', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm', confirmEpoch: 1 })
  await runState({ action: 'set_status', taskId: 'task-1', status: 'closed' }, { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 })
  await runState({ action: 'resume', taskId: 'task-1' }, { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 })
  const result = await runState(
    { action: 'set_status', taskId: 'task-1', status: 'awaiting_confirm' },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(result.confirmEpoch, 2)
  assert.equal(store.loadTask('task-1').confirmEpoch, 2)
})

test('state set_status eliciting→confirmed → INVALID_TRANSITION', async () => {
  const store = makeStore()
  await seed(store)
  await assert.rejects(
    runState(
      { action: 'set_status', taskId: 'task-1', status: 'confirmed' },
      { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'INVALID_TRANSITION',
  )
})

test('state set_status awaiting_confirm→confirmed：card 证据 + 开放轮次 → 通过且 rules 全确认', async () => {
  const store = makeStore()
  await seed(store, {
    status: 'awaiting_confirm',
    confirmEpoch: 1,
    decisions: [confirmDecision(1)],
    rules: [
      { id: 'r1', text: '规则一', confirmed: false, asOf: T0 },
      { id: 'r2', text: '规则二', confirmed: false, asOf: T0 },
    ],
  })
  const result = await runState(
    { action: 'set_status', taskId: 'task-1', status: 'confirmed' },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(result.status, 'confirmed')
  const task = store.loadTask('task-1')
  assert.equal(task.status, 'confirmed')
  for (const rule of task.rules) {
    assert.equal(rule.confirmed, true)
    assert.equal(rule.asOf, T0)
  }
})

test('state set_status：card 证据但 epoch 不匹配 → STALE_ANCHOR 零写入', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm', confirmEpoch: 2, decisions: [confirmDecision(1)] })
  const counted = countingStore(store)
  await assert.rejects(
    runState(
      { action: 'set_status', taskId: 'task-1', status: 'confirmed' },
      { ctx: makeCtx(), exec: makeExec(), store: counted, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'STALE_ANCHOR',
  )
  assert.equal(counted.saves, 0)
})

test('state set_status：text_fallback 证据为当前轮最新消息 → 通过', async () => {
  const store = makeStore()
  await seed(store, {
    status: 'awaiting_confirm',
    confirmEpoch: 1,
    decisions: [
      confirmDecision(1, {
        source: 'text_fallback',
        anchor: { kind: 'text_fallback', messageId: 'm7', seq: 7, turn: 3 },
      }),
    ],
  })
  const events = [userEvent(7, 'm7')]
  const result = await runState(
    { action: 'set_status', taskId: 'task-1', status: 'confirmed' },
    { ctx: makeCtx(), exec: makeExec({ events }), store, now: () => T0 },
  )
  assert.equal(result.status, 'confirmed')
})

test('state set_status：text_fallback 证据过期（已有更新消息）→ STALE_ANCHOR 零写入', async () => {
  const store = makeStore()
  await seed(store, {
    status: 'awaiting_confirm',
    confirmEpoch: 1,
    decisions: [
      confirmDecision(1, {
        source: 'text_fallback',
        anchor: { kind: 'text_fallback', messageId: 'm7', seq: 7, turn: 3 },
      }),
    ],
  })
  const counted = countingStore(store)
  const events = [userEvent(7, 'm7'), userEvent(9, 'm9')]
  await assert.rejects(
    runState(
      { action: 'set_status', taskId: 'task-1', status: 'confirmed' },
      { ctx: makeCtx(), exec: makeExec({ events }), store: counted, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'STALE_ANCHOR',
  )
  assert.equal(counted.saves, 0)
})

test('state set_status：text_fallback 证据 seq 早于轮次起点 → STALE_ANCHOR', async () => {
  const store = makeStore()
  await seed(store, {
    status: 'awaiting_confirm',
    confirmEpoch: 1,
    decisions: [
      confirmDecision(1, {
        source: 'text_fallback',
        anchor: { kind: 'text_fallback', messageId: 'm7', seq: 7, turn: 3 },
      }),
    ],
  })
  const events = [userEvent(7, 'm7')]
  await assert.rejects(
    runState(
      { action: 'set_status', taskId: 'task-1', status: 'confirmed' },
      { ctx: makeCtx({ agents: agentsOf({ openTurnStartSeq: 8, lastTurn: 4 }) }), exec: makeExec({ events }), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'STALE_ANCHOR',
  )
})

test('state set_status：无边界（agents 缺失）→ 即使 card 证据也 STALE_ANCHOR', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm', confirmEpoch: 1, decisions: [confirmDecision(1)] })
  await assert.rejects(
    runState(
      { action: 'set_status', taskId: 'task-1', status: 'confirmed' },
      { ctx: NO_AGENTS_CTX, exec: makeExec(), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'STALE_ANCHOR',
  )
})

test('state set_status →closed：自前三态均合法', async () => {
  const store = makeStore()
  await seed(store, { taskId: 't-a', status: 'awaiting_confirm', confirmEpoch: 1 })
  await seed(store, { taskId: 't-b', status: 'eliciting' })
  await seed(store, { taskId: 't-c', status: 'confirmed', confirmEpoch: 1 })
  for (const taskId of ['t-a', 't-b', 't-c']) {
    const result = await runState(
      { action: 'set_status', taskId, status: 'closed' },
      { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
    )
    assert.equal(result.status, 'closed')
  }
})

test('state set_status 在 closed 任务上 → INVALID_TRANSITION；confirmed 任务写动作同样拒绝', async () => {
  const store = makeStore()
  await seed(store, { status: 'closed' })
  await assert.rejects(
    runState(
      { action: 'set_status', taskId: 'task-1', status: 'eliciting' },
      { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'INVALID_TRANSITION',
  )
  await seed(store, { taskId: 't-2', status: 'confirmed', confirmEpoch: 1 })
  await assert.rejects(
    runState(
      { action: 'record_rule', taskId: 't-2', id: 'r9', text: 'x' },
      { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'INVALID_TRANSITION',
  )
})

// ---------- resume ----------

test('state resume：closed → eliciting，round 保留，附 note', async () => {
  const store = makeStore()
  await seed(store, { status: 'closed', round: 6, confirmEpoch: 2 })
  const result = await runState(
    { action: 'resume', taskId: 'task-1' },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(result.resumed, true)
  assert.equal(result.note, '历史状态，不构成执行授权')
  assert.equal(result.status, 'eliciting')
  assert.equal(result.round, 6)
  assertLossless(result)
  assert.equal(store.loadTask('task-1').status, 'eliciting')
})

test('state resume 非 closed → INVALID_TRANSITION', async () => {
  const store = makeStore()
  await seed(store)
  await assert.rejects(
    runState(
      { action: 'resume', taskId: 'task-1' },
      { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'INVALID_TRANSITION',
  )
})

// ---------- list / clear ----------

test('state list：只读、返回任务摘要（不含任务级字段）、lossless', async () => {
  const store = makeStore()
  await seed(store)
  await seed(store, { taskId: 'task-2', title: '第二个', status: 'closed', round: 3 })
  const result = await runState({ action: 'list' }, { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 })
  assert.deepEqual(Object.keys(result).sort(), ['action', 'skillRegistered', 'tasks'])
  assert.equal(result.skillRegistered, false)
  assert.deepEqual(result.tasks.map((t) => t.taskId).sort(), ['task-1', 'task-2'])
  for (const summary of result.tasks) {
    assert.deepEqual(Object.keys(summary).sort(), ['decisions', 'open', 'round', 'status', 'taskId', 'title', 'updatedAt'])
  }
  assertLossless(result)
})

test('state clear：缺 confirm/false → CONFIRM_REQUIRED 零写入', async () => {
  const store = makeStore()
  await seed(store)
  const counted = countingStore(store)
  for (const confirm of [undefined, false]) {
    await assert.rejects(
      runState(
        { action: 'clear', taskId: 'task-1', ...(confirm === undefined ? {} : { confirm }) },
        { ctx: makeCtx(), exec: makeExec(), store: counted, now: () => T0 },
      ),
      (e) => e instanceof PluginError && e.code === 'CONFIRM_REQUIRED',
    )
  }
  assert.equal(counted.saves, 0)
  assert.notEqual(store.loadTask('task-1'), null)
})

test('state clear confirm:true → 删除文件、cleared true；再 clear → cleared false', async () => {
  const store = makeStore()
  await seed(store)
  const first = await runState(
    { action: 'clear', taskId: 'task-1', confirm: true },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  assert.deepEqual(first, { action: 'clear', taskId: 'task-1', cleared: true, skillRegistered: false })
  assert.equal(fs.existsSync(store.pathOf('task-1')), false)
  const second = await runState(
    { action: 'clear', taskId: 'task-1', confirm: true },
    { ctx: makeCtx(), exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(second.cleared, false)
})

// ---------- skillRegistered（缓存 + 检测） ----------

test('state skillRegistered：同 agent 缓存一次探测，新 agent 重新探测', async () => {
  const store = makeStore()
  await seed(store)
  let listCalls = 0
  const skills = {
    list: async () => {
      listCalls += 1
      return [{ name: 'parallax-architect', source: 'runtime', resourceBase: { kind: 'directory', path: bundledSkillDir() } }]
    },
  }
  const ctx = makeCtx({ skills })
  const execA = makeExec()
  const first = await runState({ action: 'list' }, { ctx, exec: execA, store, now: () => T0 })
  const second = await runState({ action: 'list' }, { ctx, exec: execA, store, now: () => T0 })
  assert.equal(listCalls, 1)
  assert.equal(first.skillRegistered, true)
  assert.equal(second.skillRegistered, true)
  const execB = makeExec()
  const third = await runState({ action: 'list' }, { ctx, exec: execB, store, now: () => T0 })
  assert.equal(listCalls, 2)
  assert.equal(third.skillRegistered, true)
})
