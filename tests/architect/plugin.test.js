import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerArchitect } from '../../src/plugin.js'
import { createStore, stateDirFor, workspaceIdOf } from '../../src/store.js'
import { bundledSkillDir } from '../../src/skills.js'

const T0 = '2026-01-01T00:00:00.000Z'

function makeStore() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-plugin-'))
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

function makeCtx({ askImpl, skills, workingDirectory } = {}) {
  const toolDefs = []
  const skillCalls = []
  const ctx = {
    tools: {
      register(def) {
        toolDefs.push(def)
        return undefined
      },
    },
    userQuestions: {
      async ask(request) {
        if (askImpl) return askImpl(request)
        return { answers: [] }
      },
    },
    get(name) {
      if (name === 'skills') return skills
      if (name === 'workingDirectory') return workingDirectory
      if (name === 'agents') return undefined
      return undefined
    },
  }
  if (skills) {
    ctx.skills = skills
    skills.register = (def) => {
      skillCalls.push(def)
      return () => {}
    }
    skills.list = async () => []
  }
  return { ctx, toolDefs, skillCalls }
}

const EXEC = { callId: 'call-1', agent: { cwd: '/w' } }

function makePlugin({ config, deps, ...ctxOpts } = {}) {
  const store = deps?.store ?? makeStore()
  const { ctx, toolDefs, skillCalls } = makeCtx(ctxOpts)
  const api = registerArchitect(ctx, config ?? {}, { store, ...(deps ?? {}) })
  return { ctx, toolDefs, skillCalls, api, store }
}

test('注册恰好两个工具：host independent、parameters、render 输出 JSON 文本', () => {
  const { toolDefs } = makePlugin()
  assert.deepEqual(toolDefs.map((t) => t.name), ['parallax_ask', 'parallax_state'])
  for (const def of toolDefs) {
    assert.equal(def.host, 'independent')
    assert.equal(typeof def.execute, 'function')
    assert.equal(typeof def.description, 'string')
    assert.ok(def.description.length > 0)
    assert.equal(def.parameters.type, 'object')
    assert.ok(Array.isArray(def.parameters.required))
    assert.deepEqual(def.output.render({}, { a: 1, b: 'x' }), [{ type: 'text', text: '{"a":1,"b":"x"}' }])
    assert.deepEqual(def.output.render({}, []), [{ type: 'text', text: '[]' }])
  }
})

test('registerArchitect 用真实 SKILL.md 注册内嵌技能（source runtime + 目录 resourceBase）', () => {
  const skills = {}
  const { skillCalls } = makePlugin({ skills })
  assert.equal(skillCalls.length, 1)
  assert.equal(skillCalls[0].name, 'parallax-architect')
  assert.equal(skillCalls[0].source, 'runtime')
  assert.ok(skillCalls[0].content.includes('拷问式'))
  assert.equal(skillCalls[0].resourceBase.kind, 'directory')
  assert.equal(path.resolve(skillCalls[0].resourceBase.path), bundledSkillDir())
})

test('dispose 依次调用工具与技能的 disposer', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-dispose-'))
  const toolDisposed = []
  const skillDisposed = []
  const ctx = {
    tools: { register: (def) => () => toolDisposed.push(def.name) },
    get: () => undefined,
    skills: { register: () => () => skillDisposed.push('skill') },
  }
  const api = registerArchitect(ctx, {}, { store: makeStore() })
  api.dispose()
  assert.deepEqual(toolDisposed.sort(), ['parallax_ask', 'parallax_state'])
  assert.deepEqual(skillDisposed, ['skill'])
})

test('execute 把 PluginError 转成 { error, message } 返回（零写入）', async () => {
  const store = makeStore()
  const counted = countingStore(store)
  const { toolDefs } = makePlugin({ deps: { store: counted } })
  const askDef = toolDefs.find((t) => t.name === 'parallax_ask')
  const result = await askDef.execute({ taskId: 'ghost', questions: [q()] }, EXEC)
  assert.equal(result.error, 'NO_TASK')
  assert.equal(typeof result.message, 'string')
  assert.equal('details' in result, false)
  assert.equal(counted.saves, 0)
})

test('execute 非 PluginError 原样 rethrow', async () => {
  const store = makeStore()
  store.saveTask(makeTask())
  // saveTask 阶段抛非 PluginError（ask 层不会把非宿主异常吞掉的地方）。
  const bad = Object.create(store)
  bad.saveTask = () => {
    throw new RangeError('boom')
  }
  const { toolDefs } = makePlugin({
    deps: { store: bad },
    askImpl: () => ({ answers: [{ id: 'q1', selected: ['自动 (Recommended)'] }] }),
  })
  const askDef = toolDefs.find((t) => t.name === 'parallax_ask')
  await assert.rejects(
    askDef.execute({ questions: [q()] }, EXEC),
    (e) => e instanceof RangeError,
  )
})

test('execute 返回值 lossless（无 undefined，JSON 往返一致）', async () => {
  const store = makeStore()
  store.saveTask(makeTask())
  const { toolDefs } = makePlugin({
    askImpl: () => ({ answers: [{ id: 'q1', selected: ['自动 (Recommended)'] }] }),
    deps: { store },
  })
  const askDef = toolDefs.find((t) => t.name === 'parallax_ask')
  const result = await askDef.execute({ questions: [q()] }, EXEC)
  assert.deepEqual(result, JSON.parse(JSON.stringify(result)))
  assert.equal(result.saved[0].confirmed, true)
})

test('config.batch 作为 defaultBatch；非法值回落 1（batch ≤ questions.length）', async () => {
  const store = makeStore()
  store.saveTask(makeTask())
  const seen = []
  const { toolDefs } = makePlugin({
    config: { batch: 2 },
    deps: { store },
    askImpl: (request) => {
      seen.push(request.questions.length)
      return { answers: request.questions.map((x) => ({ id: x.id, selected: [x.options[0].label] })) }
    },
  })
  const askDef = toolDefs.find((t) => t.name === 'parallax_ask')
  await askDef.execute(
    { questions: [q(), q({ qid: 'q2', topic: '排序', title: '排序', question: '怎么排序？' })] },
    EXEC,
  )
  assert.equal(seen[0], 2)

  const store2 = makeStore()
  store2.saveTask(makeTask({ taskId: 'task-2' }))
  const seen2 = []
  const { toolDefs: defs2 } = makePlugin({
    config: { batch: 99 },
    deps: { store: store2 },
    askImpl: (request) => {
      seen2.push(request.questions.length)
      return { answers: request.questions.map((x) => ({ id: x.id, selected: [x.options[0].label] })) }
    },
  })
  const askDef2 = defs2.find((t) => t.name === 'parallax_ask')
  await askDef2.execute(
    {
      taskId: 'task-2',
      questions: [q(), q({ qid: 'q3', topic: '输出', title: '输出', question: '要什么输出？', risk: 2 })],
    },
    EXEC,
  )
  assert.equal(seen2[0], 1) // 99 非法 → 默认 1；risk 2 的 q3 先问
})

test('无 deps.store 时用 config.dshHome 建真实 store（文件落在该目录下）', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-home-'))
  const { ctx, toolDefs } = makeCtx()
  const api = registerArchitect(ctx, { dshHome: base }, { cwd: base })
  const stateDef = toolDefs.find((t) => t.name === 'parallax_state')
  // cwd 路由：会话 cwd 取法对齐 DSH workingDirectory 语义；服务缺失时回退 exec.agent.cwd
  const result = await stateDef.execute({ action: 'start', title: '接线冒烟' }, { callId: 'call-1', agent: { cwd: base } })
  assert.equal(result.error, undefined)
  // 与插件同参重建 store，确认文件真实存在（同一 cwd → 同一 workspaceId）
  const probe = createStore({ dshHome: base, cwd: base, now: () => T0, rand: () => 0.5 })
  assert.notEqual(probe.loadTask(result.taskId), null)
  api.dispose()
})

test('不同 session 挂不同 cwd（workingDirectory stub）→ 各自 workspace 状态目录；同 session 复用', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-wd-home-'))
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-wd-a-'))
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-wd-b-'))
  const workingDirectory = {
    host(session) {
      const cwd = session === 's1' ? dirA : session === 's2' ? dirB : undefined
      return cwd ? { id: String(session), cwd } : undefined
    },
    async ensure() {
      throw new Error('不应走到 ensure')
    },
  }
  const { ctx, toolDefs } = makeCtx({ workingDirectory })
  const api = registerArchitect(ctx, { dshHome: home }, {})
  const stateDef = toolDefs.find((t) => t.name === 'parallax_state')
  const r1 = await stateDef.execute({ action: 'start', title: 'A' }, { callId: 'c1', agent: { session: 's1' } })
  const r2 = await stateDef.execute({ action: 'start', title: 'B' }, { callId: 'c2', agent: { session: 's2' } })
  assert.equal(r1.error, undefined)
  assert.equal(r2.error, undefined)
  const widA = workspaceIdOf(dirA)
  const widB = workspaceIdOf(dirB)
  assert.notEqual(widA, widB)
  assert.ok(fs.existsSync(path.join(stateDirFor(home, widA), `${r1.taskId}.json`)))
  assert.ok(fs.existsSync(path.join(stateDirFor(home, widB), `${r2.taskId}.json`)))
  // 同一 session → 同一 cwd → 复用同一 store（start 看到已有 active 任务）
  const r3 = await stateDef.execute({ action: 'start', title: 'A2' }, { callId: 'c3', agent: { session: 's1' } })
  assert.equal(r3.error, 'ACTIVE_TASK_EXISTS')
  api.dispose()
})

test('host() 返回 undefined → 走 ensure(agent, signal) 并落到 ensure 的 cwd', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-ensure-home-'))
  const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-ensure-c-'))
  const ensureCalls = []
  const workingDirectory = {
    host() {
      return undefined
    },
    async ensure(agent, signal) {
      ensureCalls.push({ agent, signal })
      return { id: 'ensured', cwd: dirC }
    },
  }
  const { ctx, toolDefs } = makeCtx({ workingDirectory })
  const api = registerArchitect(ctx, { dshHome: home }, {})
  const stateDef = toolDefs.find((t) => t.name === 'parallax_state')
  const exec = { callId: 'c1', signal: 'SIG', agent: { session: 's9' } }
  const r = await stateDef.execute({ action: 'start', title: 'C' }, exec)
  assert.equal(r.error, undefined)
  assert.deepEqual(ensureCalls, [{ agent: exec.agent, signal: 'SIG' }])
  assert.ok(fs.existsSync(path.join(stateDirFor(home, workspaceIdOf(dirC)), `${r.taskId}.json`)))
  api.dispose()
})

test('workingDirectory 缺失 → 回退 exec.agent.cwd：不同 cwd 各自 workspace 目录，同 cwd 复用', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-fb-home-'))
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-fb-a-'))
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-fb-b-'))
  const { ctx, toolDefs } = makeCtx() // ctx.get('workingDirectory') → undefined
  const api = registerArchitect(ctx, { dshHome: home }, {})
  const stateDef = toolDefs.find((t) => t.name === 'parallax_state')
  const r1 = await stateDef.execute({ action: 'start', title: 'A' }, { callId: 'c1', agent: { cwd: dirA } })
  const r2 = await stateDef.execute({ action: 'start', title: 'B' }, { callId: 'c2', agent: { cwd: dirB } })
  assert.equal(r1.error, undefined)
  assert.equal(r2.error, undefined)
  assert.ok(fs.existsSync(path.join(stateDirFor(home, workspaceIdOf(dirA)), `${r1.taskId}.json`)))
  assert.ok(fs.existsSync(path.join(stateDirFor(home, workspaceIdOf(dirB)), `${r2.taskId}.json`)))
  const r3 = await stateDef.execute({ action: 'start', title: 'A2' }, { callId: 'c3', agent: { cwd: dirA } })
  assert.equal(r3.error, 'ACTIVE_TASK_EXISTS')
  api.dispose()
})

test('服务缺失且 exec 不带 cwd → 回退 process.cwd()', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-pwd-home-'))
  const { ctx, toolDefs } = makeCtx()
  const api = registerArchitect(ctx, { dshHome: home }, {})
  const stateDef = toolDefs.find((t) => t.name === 'parallax_state')
  const r = await stateDef.execute({ action: 'start', title: 'D' }, { callId: 'c1', agent: { session: 's1' } })
  assert.equal(r.error, undefined)
  assert.ok(fs.existsSync(path.join(stateDirFor(home, workspaceIdOf(process.cwd())), `${r.taskId}.json`)))
  api.dispose()
})

test('SKILL.md 读取失败 → 工具照常注册、技能不注册、不抛', () => {
  const { ctx, toolDefs, skillCalls } = makeCtx({ skills: {} })
  const api = registerArchitect(ctx, {}, { store: makeStore(), skillDir: 'Z:/no/such/dir' })
  assert.deepEqual(toolDefs.map((t) => t.name), ['parallax_ask', 'parallax_state'])
  assert.equal(skillCalls.length, 0)
  api.dispose()
})

test('skills 服务缺失 → 技能不注册、工具照常（降级不抛）', () => {
  const { ctx, toolDefs, skillCalls } = makeCtx() // ctx.get('skills') → undefined，无 ctx.skills
  const api = registerArchitect(ctx, {}, { store: makeStore() })
  assert.equal(toolDefs.length, 2)
  assert.equal(skillCalls.length, 0)
  api.dispose()
})

test('state 工具 execute：NO_TASK 以 { error } 返回；list 走通', async () => {
  const store = makeStore()
  store.saveTask(makeTask())
  const { toolDefs } = makePlugin({ deps: { store } })
  const stateDef = toolDefs.find((t) => t.name === 'parallax_state')
  const err = await stateDef.execute({ action: 'resume', taskId: 'ghost' }, EXEC)
  assert.equal(err.error, 'NO_TASK')
  const listed = await stateDef.execute({ action: 'list' }, EXEC)
  assert.equal(listed.action, 'list')
  assert.equal(listed.tasks.length, 1)
  assert.equal(listed.skillRegistered, false)
})

test('userQuestions 服务缺失 → NO_PROVIDER 错误返回（零写入）', async () => {
  const store = makeStore()
  store.saveTask(makeTask())
  const counted = countingStore(store)
  const { ctx, toolDefs } = makeCtx()
  delete ctx.userQuestions
  const api = registerArchitect(ctx, {}, { store: counted })
  const askDef = toolDefs.find((t) => t.name === 'parallax_ask')
  const result = await askDef.execute({ questions: [q()] }, EXEC)
  assert.equal(result.error, 'NO_PROVIDER')
  assert.equal(counted.saves, 0)
  api.dispose()
})
