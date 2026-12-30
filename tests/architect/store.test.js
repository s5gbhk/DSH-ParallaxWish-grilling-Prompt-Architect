import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import nodeFs from 'node:fs'
import {
  createStore,
  assertSafeTaskId,
  assertPersistable,
  sanitizeTaskOnLoad,
  workspaceIdOf,
  stateDirFor,
  SCHEMA_VERSION,
} from '../../src/store.js'
import { PluginError } from '../../src/errors.js'

const T0 = '2026-01-01T00:00:00.000Z'
const TASK_ID = '11111111-2222-3333-4444-555555555555'

function makeTask(overrides = {}) {
  return {
    schemaVersion: SCHEMA_VERSION,
    taskId: TASK_ID,
    workspaceId: '0123456789abcdef',
    title: '标题',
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

function makeStore(fs = nodeFs) {
  const base = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'pa-store-'))
  const store = createStore({ dshHome: base, cwd: base, now: () => T0, rand: () => 0.5, fs })
  return { base, store }
}

test('workspaceIdOf / stateDirFor：sha256 前 16 位 hex 与目录拼接（平台无关）', () => {
  // 输入用当前平台的真实路径语义构造：Windows 上分隔符是 '\'，POSIX 上是 '/'，
  // 不能用硬编码的 'C:\...' 路径在 Linux runner 上期望被 path.resolve 规范化。
  const dir = path.join(os.tmpdir(), 'some', 'dir')
  const wid = workspaceIdOf(dir)
  assert.equal(wid.length, 16)
  assert.match(wid, /^[0-9a-f]{16}$/)
  assert.equal(wid, createHash('sha256').update(path.resolve(dir)).digest('hex').slice(0, 16))
  assert.equal(workspaceIdOf(dir + path.sep), wid)
  assert.equal(workspaceIdOf(path.join(os.tmpdir(), 'some', 'x', '..', 'dir')), wid)
  assert.notEqual(workspaceIdOf(path.join(dir, 'other')), wid)
  assert.equal(stateDirFor(path.join(os.tmpdir(), 'dsh'), 'abc'), path.join(os.tmpdir(), 'dsh', 'parallax-architect', 'state', 'abc'))
})

test('saveTask + loadTask 往返；updatedAt 注入；写临时文件后 rename，无 .tmp 残留', () => {
  const captured = []
  const fsi = {
    ...nodeFs,
    writeFileSync(p, c, o) {
      captured.push(String(p))
      return nodeFs.writeFileSync(p, c, o)
    },
  }
  const { base, store } = makeStore(fsi)
  const saved = store.saveTask(makeTask())
  assert.deepEqual(saved, { saved: true, path: store.pathOf(TASK_ID) })
  // rand=0.5 → floor(0.5*0xffffff)=0x7fffff，6 位十六进制
  assert.match(captured[0], /\.tmp$/)
  assert.ok(captured[0].includes(`.${process.pid}-7fffff.tmp`), captured[0])
  const names = nodeFs.readdirSync(path.dirname(captured[0]))
  assert.deepEqual(names.filter((n) => n.endsWith('.tmp')), [])

  const loaded = store.loadTask(TASK_ID)
  assert.equal(loaded.taskId, TASK_ID)
  assert.equal(loaded.updatedAt, T0)
  assert.equal(loaded.status, 'eliciting')
  assert.deepEqual(loaded.nextFrontier, [])

  const dir = path.join(base, 'parallax-architect', 'state', store.workspaceId)
  assert.deepEqual(nodeFs.readdirSync(dir), [`${TASK_ID}.json`])
  const text = nodeFs.readFileSync(path.join(dir, `${TASK_ID}.json`), 'utf8')
  assert.ok(text.endsWith('\n'))
  assert.ok(!text.includes('"question"'))
})

test('loadTask 不存在 → null；deleteTask 后再读 → null；deleteTask 幂等 false', () => {
  const { store } = makeStore()
  assert.equal(store.loadTask('nope'), null)
  store.saveTask(makeTask())
  assert.equal(store.deleteTask(TASK_ID), true)
  assert.equal(store.loadTask(TASK_ID), null)
  assert.equal(store.deleteTask(TASK_ID), false)
})

test('listTasks：忽略 .tmp、跳过损坏文件、按 updatedAt 降序', () => {
  const { base, store } = makeStore()
  const dir = path.join(base, 'parallax-architect', 'state', store.workspaceId)
  nodeFs.mkdirSync(dir, { recursive: true })
  nodeFs.writeFileSync(path.join(dir, 'a.json'), '{ broken')
  nodeFs.writeFileSync(path.join(dir, 'b.json.999-abc.tmp'), '{}')
  store.saveTask(makeTask())
  store.saveTask(makeTask({ taskId: '22222222-2222-3333-4444-555555555555', status: 'awaiting_confirm' }))
  const list = store.listTasks()
  assert.equal(list.length, 2)
  assert.ok(list.every((t) => typeof t.taskId === 'string' && typeof t.updatedAt === 'string'))
  // 列表项是摘要：含 decisions/open 计数，不含完整条目数组
  assert.ok(list.every((t) => typeof t.decisions === 'number' && typeof t.open === 'number'))
  assert.ok(list.every((t) => !Array.isArray(t.decisions)))
})

test('findActive：唯一 active 返回；多个 → MULTIPLE_TASKS；全 closed → null；空目录 → null', () => {
  const { base, store } = makeStore()
  const dir = path.join(base, 'parallax-architect', 'state', store.workspaceId)
  nodeFs.mkdirSync(dir, { recursive: true })
  assert.equal(store.findActive(), null)

  store.saveTask(makeTask({ taskId: 'aaaaaaaa-2222-3333-4444-555555555555', status: 'closed' }))
  assert.equal(store.findActive(), null)

  store.saveTask(makeTask({ taskId: TASK_ID, status: 'awaiting_confirm' }))
  const active = store.findActive()
  assert.equal(active.taskId, TASK_ID)

  store.saveTask(makeTask({ taskId: 'bbbbbbbb-2222-3333-4444-555555555555', status: 'confirmed' }))
  assert.throws(() => store.findActive(), (e) => {
    assert.ok(e instanceof PluginError)
    assert.equal(e.code, 'MULTIPLE_TASKS')
    assert.deepEqual(
      [...e.details.taskIds].sort(),
      ['11111111-2222-3333-4444-555555555555', 'bbbbbbbb-2222-3333-4444-555555555555'],
    )
    return true
  })
})

test('assertPersistable：拒绝 question 键（嵌套任意层级、大小写不敏感）', () => {
  assert.throws(
    () => assertPersistable(makeTask({ question: '泄漏？' })),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT' &&
      e.details.some((v) => v.path === 'question' && v.rule === 'forbiddenKey'),
  )
  assert.throws(
    () => assertPersistable(makeTask({ decisions: [{ qid: 'q1', Credentials: 'x' }] })),
    (e) => e.code === 'INVALID_ARGUMENT' && e.details.some((v) => v.rule === 'forbiddenKey'),
  )
})

test('assertPersistable：decisions 缺 topic / topic 超 80 / schemaVersion 非 2 / 未知顶层键', () => {
  assert.throws(
    () => assertPersistable(makeTask({ decisions: [{ qid: 'q1' }] })),
    (e) => e.details.some((v) => v.path === 'decisions[0].topic' && v.rule === 'required'),
  )
  assert.throws(
    () => assertPersistable(makeTask({ decisions: [{ topic: 'x'.repeat(81) }] })),
    (e) => e.details.some((v) => v.path === 'decisions[0].topic' && v.rule === 'maxLength'),
  )
  assert.throws(
    () => assertPersistable(makeTask({ schemaVersion: 1 })),
    (e) => e.details.some((v) => v.path === 'schemaVersion'),
  )
  assert.throws(
    () => assertPersistable(makeTask({ extra: 1 })),
    (e) => e.details.some((v) => v.path === 'extra' && v.rule === 'additionalProperty'),
  )
  // 多项违规一次列出
  assert.throws(
    () => assertPersistable(makeTask({ schemaVersion: 3, secret: 'x', decisions: [{ topic: '' }] })),
    (e) => {
      const rules = e.details.map((v) => `${v.path}:${v.rule}`)
      assert.ok(rules.includes('schemaVersion:schemaVersion'))
      assert.ok(rules.includes('secret:forbiddenKey'))
      assert.ok(rules.includes('decisions[0].topic:required'))
      return true
    },
  )
})

test('saveTask 拒绝不可持久化任务且零写入', () => {
  const { base, store } = makeStore()
  assert.throws(
    () => store.saveTask(makeTask({ prompt: 'x' })),
    (e) => e.code === 'INVALID_ARGUMENT',
  )
  const dir = path.join(base, 'parallax-architect', 'state', store.workspaceId)
  assert.equal(nodeFs.existsSync(dir), false)
  assert.deepEqual(store.listTasks(), [])
})

test('sanitizeTaskOnLoad：schemaVersion 非 2 → STATE_IO；status 不在枚举 → STATE_IO', () => {
  assert.throws(
    () => sanitizeTaskOnLoad(makeTask({ schemaVersion: 1 })),
    (e) => e instanceof PluginError && e.code === 'STATE_IO',
  )
  assert.throws(
    () => sanitizeTaskOnLoad(makeTask({ status: 'bogus' })),
    (e) => e.code === 'STATE_IO',
  )
})

test('sanitizeTaskOnLoad：只保留允许的顶层键与条目字段', () => {
  const raw = makeTask({
    decisions: [{ qid: 'q1', topic: 't', evict: 1, junk: 2 }],
    rules: [{ id: 'r1', text: 'x', confirmed: false, asOf: T0, junk: 3 }],
    facts: [{ id: 'f1', claim: 'c', source: 's', asOf: T0, verifiedBy: 'v', junk: 4 }],
    open: [{ qid: 'q9', title: 'o', dependsOn: [], rev: 1, junk: 5 }],
    nextFrontier: ['q9'],
    bonus: true,
  })
  const out = sanitizeTaskOnLoad(raw)
  assert.ok(!('bonus' in out))
  assert.deepEqual(Object.keys(out.decisions[0]).sort(), ['qid', 'topic'])
  assert.deepEqual(Object.keys(out.rules[0]).sort(), ['asOf', 'confirmed', 'id', 'text'])
  assert.deepEqual(Object.keys(out.facts[0]).sort(), ['asOf', 'claim', 'id', 'source', 'verifiedBy'])
  assert.deepEqual(Object.keys(out.open[0]).sort(), ['dependsOn', 'qid', 'rev', 'title'])
  assert.deepEqual(out.nextFrontier, ['q9'])
})

test('assertSafeTaskId/pathOf/loadTask/saveTask/deleteTask：穿越与非法 taskId 一律 INVALID_ARGUMENT', () => {
  const { store } = makeStore()
  const bad = [
    '../outside',
    '..\\outside',
    '..\\/outside',
    path.join(os.tmpdir(), 'pa-abs-target'),
    'a/b',
    '',
    'a'.repeat(65),
    '.hidden',
  ]
  for (const id of bad) {
    const label = `taskId=${JSON.stringify(id)}`
    assert.throws(
      () => assertSafeTaskId(id),
      (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT',
      `assertSafeTaskId ${label}`,
    )
    assert.throws(
      () => store.pathOf(id),
      (e) => e.code === 'INVALID_ARGUMENT' && e.details.some((v) => v.path === 'taskId' && v.rule === 'pathUnsafe'),
      `pathOf ${label}`,
    )
    assert.throws(() => store.loadTask(id), (e) => e.code === 'INVALID_ARGUMENT', `loadTask ${label}`)
    assert.throws(
      () => store.saveTask(makeTask({ taskId: id })),
      (e) => e.code === 'INVALID_ARGUMENT',
      `saveTask ${label}`,
    )
    assert.throws(() => store.deleteTask(id), (e) => e.code === 'INVALID_ARGUMENT', `deleteTask ${label}`)
  }
})

test('穿越 taskId 零写入：home 目录前后快照一致（状态目录都不创建）', () => {
  const root = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'pa-trav-'))
  const home = path.join(root, 'home')
  nodeFs.mkdirSync(home)
  const store = createStore({ dshHome: home, cwd: home, now: () => T0, rand: () => 0.5 })
  const snapshot = (dir) => {
    const out = []
    const stack = [dir]
    while (stack.length > 0) {
      const cur = stack.pop()
      for (const e of nodeFs.readdirSync(cur, { withFileTypes: true })) {
        const p = path.join(cur, e.name)
        out.push(path.relative(dir, p) + (e.isDirectory() ? path.sep : ''))
        if (e.isDirectory()) stack.push(p)
      }
    }
    return out.sort()
  }
  const before = snapshot(root)
  for (const id of ['../outside', '..\\outside', '..\\/outside', path.join(os.tmpdir(), 'pa-abs-target')]) {
    assert.throws(() => store.saveTask(makeTask({ taskId: id })), (e) => e.code === 'INVALID_ARGUMENT')
    assert.throws(() => store.loadTask(id), (e) => e.code === 'INVALID_ARGUMENT')
    assert.throws(() => store.deleteTask(id), (e) => e.code === 'INVALID_ARGUMENT')
  }
  assert.deepEqual(snapshot(root), before)
})

test('合法 taskId（UUID、A-b_9）通过；pathOf 落在状态目录内', () => {
  const { base, store } = makeStore()
  for (const id of [TASK_ID, 'A-b_9']) {
    store.saveTask(makeTask({ taskId: id }))
    assert.equal(store.loadTask(id).taskId, id)
    assert.equal(store.pathOf(id), path.join(base, 'parallax-architect', 'state', store.workspaceId, `${id}.json`))
    assert.equal(store.deleteTask(id), true)
  }
})
