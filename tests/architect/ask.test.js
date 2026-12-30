import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runAsk } from '../../src/ask.js'
import { createStore } from '../../src/store.js'
import { PluginError } from '../../src/errors.js'

const T0 = '2026-01-01T00:00:00.000Z'

function makeStore() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-ask-'))
  return createStore({ dshHome: base, cwd: base, now: () => T0, rand: () => 0.5 })
}

// 统计 saveTask 次数，用于零写入断言（比 mtime 更确定性）。委托而非拷贝，避免 this/闭包问题。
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

function makeTask(overrides = {}) {
  return {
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
}

function q(overrides = {}) {
  return {
    qid: 'q1',
    topic: '相册分组',
    title: '分组方式',
    question: '照片怎么分组？',
    options: [
      { id: 'auto', label: '自动', recommended: true, description: '省事' },
      { id: 'manual', label: '手动' },
    ],
    multiSelect: false,
    ...overrides,
  }
}

function confirmQuestion() {
  return q({
    topic: '共识确认',
    title: '确认共识',
    question: '确认这一轮共识吗？',
    caseId: 'consensus-confirm',
    options: [
      { id: 'confirm', label: '确认共识', recommended: true },
      { id: 'revise', label: '还需修改' },
    ],
    multiSelect: false,
  })
}

function makeCtx(askImpl) {
  const askCalls = []
  const ctx = {
    userQuestions: {
      async ask(request) {
        askCalls.push(request)
        if (askImpl) return askImpl(request)
        return { answers: [] }
      },
    },
    get: () => undefined,
  }
  return { ctx, askCalls }
}

function makeExec({ callId = 'call-1', signal = 'SIG' } = {}) {
  return { callId, signal, agent: { cwd: '/w' } }
}

async function seed(store, overrides = {}) {
  const task = makeTask(overrides)
  store.saveTask(task)
  return task
}

function assertLossless(value) {
  assert.deepEqual(value, JSON.parse(JSON.stringify(value)))
}

test('ask happy path：推荐项 (Recommended) 后缀回映、decision 完整形状、宿主请求映射', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx, askCalls } = makeCtx(() => ({ answers: [{ id: 'q1', selected: ['自动 (Recommended)'] }] }))
  const exec = makeExec()
  const result = await runAsk({ questions: [q()] }, { ctx, exec, store, now: () => T0, defaultBatch: 1 })

  // 宿主请求映射（§2.2）
  assert.equal(askCalls.length, 1)
  const req = askCalls[0]
  assert.equal(req.questions.length, 1)
  assert.equal(req.questions[0].id, 'q1')
  assert.equal(req.questions[0].header, 'Q1·分组方式')
  assert.equal(req.questions[0].question, '照片怎么分组？')
  assert.deepEqual(req.questions[0].options[0], { label: '自动 (Recommended)', description: '省事' })
  assert.equal(req.questions[0].options[1].label, '手动')
  assert.equal(req.questions[0].multiSelect, false)
  assert.equal(req.timeoutMs, 120000)
  assert.equal(req.agent, exec.agent)
  assert.equal(req.signal, 'SIG')

  // 返回形状（§2.4）
  assert.deepEqual(result, {
    taskId: 'task-1',
    purpose: 'elicit',
    round: 0,
    status: 'eliciting',
    cardId: 'call-1',
    saved: [{ qid: 'q1', optionId: 'auto', custom: false, confirmed: true }],
    skipped: [],
    deferred: [],
  })
  assertLossless(result)

  // 落盘 decision（§2.2/§2.3）
  const task = store.loadTask('task-1')
  assert.equal(task.decisions.length, 1)
  assert.deepEqual(task.decisions[0], {
    qid: 'q1',
    topic: '相册分组',
    optionId: 'auto',
    label: '自动',
    custom: false,
    source: 'card',
    anchor: { kind: 'card', cardId: 'call-1' },
    rev: 1,
    asOf: T0,
    confirmed: true,
  })
  assert.equal(task.updatedAt, T0)
})

test('ask 穿越 taskId → INVALID_ARGUMENT（validate pattern）且零写入', async () => {
  const store = makeStore()
  await seed(store)
  const counted = countingStore(store)
  const { ctx } = makeCtx(() => ({ answers: [] }))
  for (const id of ['../outside', '..\\outside', path.join(os.tmpdir(), 'pa-ask-abs'), 'a/b', '.hidden', 'x'.repeat(65)]) {
    await assert.rejects(
      runAsk({ taskId: id, questions: [q()] }, { ctx, exec: makeExec(), store: counted, now: () => T0, defaultBatch: 1 }),
      (e) =>
        e instanceof PluginError &&
        e.code === 'INVALID_ARGUMENT' &&
        e.details.some((v) => v.path === 'taskId' && (v.rule === 'pattern' || v.rule === 'pathUnsafe')),
      `taskId=${JSON.stringify(id)}`,
    )
  }
  assert.equal(counted.saves, 0)
  assert.equal(store.loadTask('task-1').decisions.length, 0)
})

test('ask 精确 label（无后缀）同样回映', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: ['手动'] }] }))
  const result = await runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store, now: () => T0 })
  assert.equal(result.saved[0].optionId, 'manual')
})

test('ask custom + selected：optionId 所选、label 为 custom 文本、custom:true', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: ['手动'], custom: '手动按日期分组' }] }))
  const result = await runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store, now: () => T0 })
  assert.deepEqual(result.saved[0], { qid: 'q1', optionId: 'manual', custom: true, confirmed: true })
  const d = store.loadTask('task-1').decisions[0]
  assert.equal(d.optionId, 'manual')
  assert.equal(d.label, '手动按日期分组')
  assert.equal(d.custom, true)
  assert.equal(d.confirmed, true)
})

test('ask 仅 custom（无选中）：optionId null、confirmed true', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: [], custom: '按拍摄地点分组' }] }))
  const result = await runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store, now: () => T0 })
  assert.deepEqual(result.saved[0], { qid: 'q1', optionId: null, custom: true, confirmed: true })
  const d = store.loadTask('task-1').decisions[0]
  assert.equal(d.optionId, null)
  assert.equal(d.custom, true)
})

test('ask multiSelect：optionId 以 + 连接、label 以 、 连接', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: ['自动', '手动'] }] }))
  const result = await runAsk(
    { questions: [q({ multiSelect: true })] },
    { ctx, exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(result.saved[0].optionId, 'auto+manual')
  assert.equal(store.loadTask('task-1').decisions[0].label, '自动、手动')
})

test('ask multiSelect label 截断 ≤80', async () => {
  const store = makeStore()
  await seed(store)
  const longA = '甲' + '长'.repeat(49)
  const longB = '乙' + '长'.repeat(49)
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: [longA, longB] }] }))
  const result = await runAsk(
    { questions: [q({ multiSelect: true, options: [{ id: 'a', label: longA }, { id: 'b', label: longB }] })] },
    { ctx, exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(result.saved[0].optionId, 'a+b')
  assert.ok(store.loadTask('task-1').decisions[0].label.length <= 80)
})

test('ask 跳过（空作答无 custom）：零写入、skipped 记录、open 不受影响', async () => {
  const store = makeStore()
  await seed(store, { open: [{ qid: 'q7', title: '无关项', rev: 2 }] })
  const counted = countingStore(store)
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: [] }] }))
  const result = await runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store: counted, now: () => T0 })
  assert.deepEqual(result.skipped, ['q1'])
  assert.deepEqual(result.saved, [])
  assert.equal(counted.saves, 0)
  const task = store.loadTask('task-1')
  assert.deepEqual(task.open, [{ qid: 'q7', title: '无关项', rev: 2 }])
  assert.equal(task.decisions.length, 0)
})

test('ask risk 0：不问宿主、推荐项自答 confirmed:false、anchor:null', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx, askCalls } = makeCtx(() => { throw new Error('不应询问宿主') })
  const result = await runAsk(
    { questions: [q({ qid: 'q9', risk: 0 })] },
    { ctx, exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(askCalls.length, 0)
  assert.deepEqual(result.saved, [{ qid: 'q9', optionId: 'auto', custom: false, confirmed: false }])
  const d = store.loadTask('task-1').decisions[0]
  assert.equal(d.confirmed, false)
  assert.equal(d.anchor, null)
  assert.equal(d.source, 'card')
})

test('ask risk 0 无推荐项 → INVALID_ARGUMENT 零写入', async () => {
  const store = makeStore()
  await seed(store)
  const counted = countingStore(store)
  const { ctx } = makeCtx(() => { throw new Error('不应询问宿主') })
  await assert.rejects(
    runAsk(
      { questions: [q({ qid: 'q3', risk: 0, options: [{ id: 'a', label: '甲' }] })] },
      { ctx, exec: makeExec(), store: counted, now: () => T0 },
    ),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT',
  )
  assert.equal(counted.saves, 0)
})

test('ask dependsOn 未满足 → deferred，不问宿主', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx, askCalls } = makeCtx(() => { throw new Error('不应询问宿主') })
  const result = await runAsk(
    { questions: [q({ qid: 'q2', dependsOn: 'q1' })] },
    { ctx, exec: makeExec(), store, now: () => T0 },
  )
  assert.deepEqual(result.deferred, ['q2'])
  assert.equal(askCalls.length, 0)
  assert.equal(store.loadTask('task-1').decisions.length, 0)
})

test('ask batch=1 拆分：risk 高者先问，其余 deferred(batch)', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx, askCalls } = makeCtx(() => ({ answers: [{ id: 'q2', selected: ['乙'] }] }))
  const result = await runAsk(
    {
      batch: 1,
      questions: [
        q({ qid: 'q1', topic: '输出格式', title: '格式', question: '要什么格式？', risk: 1, options: [{ id: 'x', label: '表格' }] }),
        q({ qid: 'q2', topic: '风险项', title: '风险', question: '怎么处理风险？', risk: 2, options: [{ id: 'b', label: '乙' }] }),
      ],
    },
    { ctx, exec: makeExec(), store, now: () => T0 },
  )
  assert.deepEqual(askCalls[0].questions.map((x) => x.id), ['q2'])
  assert.deepEqual(result.deferred, ['q1'])
  assert.deepEqual(result.saved.map((s) => s.qid), ['q2'])
})

test('ask NO_PROVIDER 透传且零写入', async () => {
  const store = makeStore()
  await seed(store)
  const counted = countingStore(store)
  const ctx = { userQuestions: {}, get: () => undefined }
  await assert.rejects(
    runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store: counted, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'NO_PROVIDER',
  )
  assert.equal(counted.saves, 0)
})

test('ask ASK_CANCELLED 同名透传且零写入', async () => {
  const store = makeStore()
  await seed(store)
  const counted = countingStore(store)
  const { ctx } = makeCtx(() => { throw Object.assign(new Error('用户取消'), { code: 'ASK_CANCELLED' }) })
  await assert.rejects(
    runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store: counted, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'ASK_CANCELLED',
  )
  assert.equal(counted.saves, 0)
})

test('ask 无 code 的宿主异常 → ASK_ABORTED', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx } = makeCtx(() => { throw new Error('内部炸了') })
  await assert.rejects(
    runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'ASK_ABORTED',
  )
})

test('ask 非 eliciting（awaiting_confirm）→ NOT_ELICITING', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm' })
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: ['自动'] }] }))
  await assert.rejects(
    runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'NOT_ELICITING',
  )
})

test('ask purpose confirm 但任务 eliciting → INVALID_TRANSITION', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx } = makeCtx(() => ({ answers: [] }))
  await assert.rejects(
    runAsk({ purpose: 'confirm', questions: [confirmQuestion()] }, { ctx, exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'INVALID_TRANSITION',
  )
})

test('confirm 卡：选 确认共识 → outcome confirm、decision 带 confirmEpoch', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm', confirmEpoch: 2 })
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: ['确认共识 (Recommended)'] }] }))
  const result = await runAsk(
    { purpose: 'confirm', questions: [confirmQuestion()] },
    { ctx, exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(result.outcome, 'confirm')
  assert.equal(result.status, 'awaiting_confirm')
  const d = store.loadTask('task-1').decisions[0]
  assert.equal(d.caseId, 'consensus-confirm')
  assert.equal(d.optionId, 'confirm')
  assert.equal(d.confirmEpoch, 2)
  assert.equal(d.confirmed, true)
  assert.deepEqual(d.anchor, { kind: 'card', cardId: 'call-1' })
  const task = store.loadTask('task-1')
  assert.equal(task.status, 'awaiting_confirm')
})

test('confirm 卡：选 还需修改 → outcome revise、自动回 eliciting、epoch/round 不变', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm', confirmEpoch: 2, round: 3 })
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: ['还需修改'] }] }))
  const result = await runAsk(
    { purpose: 'confirm', questions: [confirmQuestion()] },
    { ctx, exec: makeExec(), store, now: () => T0 },
  )
  assert.equal(result.outcome, 'revise')
  assert.equal(result.status, 'eliciting')
  const task = store.loadTask('task-1')
  assert.equal(task.status, 'eliciting')
  assert.equal(task.confirmEpoch, 2)
  assert.equal(task.round, 3)
})

test('confirm 卡：跳过 → outcome skipped、零写入、保持 awaiting_confirm', async () => {
  const store = makeStore()
  await seed(store, { status: 'awaiting_confirm', confirmEpoch: 1 })
  const counted = countingStore(store)
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: [] }] }))
  const result = await runAsk(
    { purpose: 'confirm', questions: [confirmQuestion()] },
    { ctx, exec: makeExec(), store: counted, now: () => T0 },
  )
  assert.equal(result.outcome, 'skipped')
  assert.equal(counted.saves, 0)
  assert.equal(store.loadTask('task-1').status, 'awaiting_confirm')
})

test('ask 未匹配 label 且无 custom → INVALID_ANSWER 零写入', async () => {
  const store = makeStore()
  await seed(store)
  const counted = countingStore(store)
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: ['不存在的选项'] }] }))
  await assert.rejects(
    runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store: counted, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'INVALID_ANSWER',
  )
  assert.equal(counted.saves, 0)
  assert.equal(store.loadTask('task-1').decisions.length, 0)
})

test('ask qid 与已有 decisions 重复 → INVALID_ARGUMENT', async () => {
  const store = makeStore()
  await seed(store, {
    decisions: [{ qid: 'q1', topic: '相册分组', optionId: 'auto', label: '自动', custom: false, source: 'card', anchor: { kind: 'card', cardId: 'old' }, rev: 1, asOf: T0, confirmed: true }],
  })
  const { ctx } = makeCtx(() => ({ answers: [] }))
  await assert.rejects(
    runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT' && /q1/.test(e.message),
  )
})

test('ask qid 与已有 open 重复 → INVALID_ARGUMENT', async () => {
  const store = makeStore()
  await seed(store, { open: [{ qid: 'q5', title: '排序', rev: 1 }] })
  const { ctx } = makeCtx(() => ({ answers: [] }))
  await assert.rejects(
    runAsk({ questions: [q({ qid: 'q5', topic: '排序', title: '排序', question: '怎么排序？' })] }, { ctx, exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT',
  )
})

test('ask 显式 taskId 不存在 → NO_TASK', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx } = makeCtx(() => ({ answers: [] }))
  await assert.rejects(
    runAsk({ taskId: 'ghost', questions: [q()] }, { ctx, exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'NO_TASK',
  )
})

test('ask 无 active 任务 → NO_TASK', async () => {
  const store = makeStore()
  const { ctx } = makeCtx(() => ({ answers: [] }))
  await assert.rejects(
    runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'NO_TASK',
  )
})

test('ask 多个 active 任务 → MULTIPLE_TASKS', async () => {
  const store = makeStore()
  await seed(store)
  await seed(store, { taskId: 'task-2', title: '第二个' })
  const { ctx } = makeCtx(() => ({ answers: [] }))
  await assert.rejects(
    runAsk({ questions: [q()] }, { ctx, exec: makeExec(), store, now: () => T0 }),
    (e) => e instanceof PluginError && e.code === 'MULTIPLE_TASKS',
  )
})

test('ask 写 decision 后清出 nextFrontier 中的该 qid（open 不动）', async () => {
  const store = makeStore()
  await seed(store, { open: [{ qid: 'q1', title: '已决项', rev: 1 }], nextFrontier: ['q1', 'q2'] })
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q2', selected: ['自动'] }] }))
  await runAsk(
    { questions: [q({ qid: 'q2', topic: '排序', title: '排序', question: '怎么排序？' })] },
    { ctx, exec: makeExec(), store, now: () => T0 },
  )
  const task = store.loadTask('task-1')
  assert.deepEqual(task.open, [{ qid: 'q1', title: '已决项', rev: 1 }])
  assert.deepEqual(task.nextFrontier, ['q1'])
})

test('ask 无 callId → cardId null（响应与 anchor）', async () => {
  const store = makeStore()
  await seed(store)
  const { ctx } = makeCtx(() => ({ answers: [{ id: 'q1', selected: ['自动'] }] }))
  // callId 显式 null（undefined 会触发默认参数），runAsk 侧 ?? null 同样归一为 null。
  const result = await runAsk({ questions: [q()] }, { ctx, exec: makeExec({ callId: null }), store, now: () => T0 })
  assert.equal(result.cardId, null)
  assert.deepEqual(store.loadTask('task-1').decisions[0].anchor, { kind: 'card', cardId: null })
})
