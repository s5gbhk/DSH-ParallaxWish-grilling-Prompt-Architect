import fs from 'node:fs'
import path from 'node:path'
import { PluginError } from './errors.js'
import { resolveDshHome } from './dsh-home.js'
import { createStore, SCHEMA_VERSION } from './store.js'
import { STATUSES } from './state-machine.js'
import { LIMITS } from './validate.js'
import { runAsk } from './ask.js'
import { runState } from './state-tool.js'
import { bundledSkillDir, registerSkill } from './skills.js'

const BATCH_MAX = 8
const ASK_TIMEOUT_HINT = '120000'

const QID_SCHEMA = { type: 'string', pattern: '^q[1-9][0-9]*$' }
const OPEN_ENTRY_SCHEMA = {
  type: 'object',
  properties: {
    qid: QID_SCHEMA,
    title: { type: 'string', maxLength: LIMITS.title },
    dependsOn: { type: 'array', items: QID_SCHEMA },
  },
  required: ['qid', 'title'],
}
const RULE_ITEM_SCHEMA = {
  type: 'object',
  properties: { id: { type: 'string', pattern: '^r[1-9][0-9]*$' }, text: { type: 'string', maxLength: LIMITS.ruleText } },
  required: ['id', 'text'],
}
const FACT_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: '^f[1-9][0-9]*$' },
    claim: { type: 'string', maxLength: LIMITS.claim },
    source: { type: 'string' },
    verifiedBy: { type: 'string' },
  },
  required: ['id', 'claim', 'source'],
}

const ASK_PARAMETERS = {
  type: 'object',
  properties: {
    taskId: { type: 'string', description: '任务 id；省略时取当前唯一 active 任务' },
    purpose: {
      type: 'string',
      enum: ['elicit', 'confirm'],
      description: 'elicit=澄清（默认）；confirm=共识确认卡（仅 awaiting_confirm，恰 1 题）',
    },
    batch: { type: 'integer', minimum: 1, maximum: 8, description: '本轮最多问几道（默认 1）' },
    questions: {
      type: 'array',
      minItems: 1,
      maxItems: LIMITS.questionsMax,
      items: {
        type: 'object',
        properties: {
          qid: QID_SCHEMA,
          topic: { type: 'string', maxLength: LIMITS.topic },
          title: { type: 'string', maxLength: LIMITS.title },
          question: { type: 'string', maxLength: LIMITS.question },
          caseId: { type: 'string', description: 'confirm 卡固定 consensus-confirm' },
          options: {
            type: 'array',
            maxItems: LIMITS.optionsMax,
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', pattern: '^[a-z][a-z0-9_]{0,31}$' },
                label: { type: 'string', maxLength: LIMITS.label },
                description: { type: 'string', maxLength: LIMITS.description },
                recommended: { type: 'boolean' },
              },
              required: ['id', 'label'],
            },
          },
          multiSelect: { type: 'boolean' },
          risk: { type: 'integer', minimum: 0, maximum: 2, description: '0 自动作答，1 一般，2 重大须先问' },
          dependsOn: { type: 'array', items: QID_SCHEMA },
        },
        required: ['qid', 'topic', 'title', 'question'],
      },
    },
  },
  required: ['questions'],
  additionalProperties: false,
}

const STATE_PARAMETERS = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['start', 'update_round', 'record_text_decision', 'record_rule', 'record_fact', 'set_open', 'set_status', 'resume', 'list', 'clear'],
    },
    taskId: { type: 'string' },
    title: { type: 'string', maxLength: LIMITS.title },
    mode: { type: 'string', maxLength: 40 },
    addRules: { type: 'array', items: RULE_ITEM_SCHEMA },
    addFacts: { type: 'array', items: FACT_ITEM_SCHEMA },
    open: { type: 'array', items: OPEN_ENTRY_SCHEMA },
    nextFrontier: { type: 'array', items: QID_SCHEMA },
    bumpRound: { type: 'boolean' },
    qid: QID_SCHEMA,
    topic: { type: 'string', maxLength: LIMITS.topic },
    caseId: { type: 'string' },
    optionId: { type: 'string' },
    label: { type: 'string', maxLength: LIMITS.label },
    custom: { type: 'string', maxLength: LIMITS.custom },
    id: { type: 'string' },
    text: { type: 'string', maxLength: LIMITS.ruleText },
    claim: { type: 'string', maxLength: LIMITS.claim },
    source: { type: 'string' },
    verifiedBy: { type: 'string' },
    entries: { type: 'array', items: OPEN_ENTRY_SCHEMA },
    remove: { type: 'array', items: QID_SCHEMA },
    status: { type: 'string', enum: STATUSES },
    confirm: { type: 'boolean', description: 'clear 必须显式 true' },
  },
  required: ['action'],
  additionalProperties: false,
}

const ASK_DESCRIPTION =
  '一次向用户抛出 1-8 道澄清题并经宿主原生作答卡收集答案，写入任务决策。taskId 省略取当前唯一 active 任务。' +
  `questions[{qid,topic,title,question,options[{id,label,description,recommended}],multiSelect,risk,dependsOn}]；` +
  `risk 0 按推荐项自动作答不打扰用户，2 必须先问；batch 控制本轮题数（默认 ${'1'}），超出部分 deferred。` +
  `purpose:"confirm" 发共识确认卡：恰 1 题、caseId "consensus-confirm"、选项 确认共识(confirm)/还需修改(revise)，仅 awaiting_confirm 可发。` +
  `超时 ${ASK_TIMEOUT_HINT}ms。跳过（空作答）不写决策。`

const STATE_DESCRIPTION =
  '任务生命周期与原子批处理（文件持久化，schemaVersion 2）。action：start 新任务（有 active 则拒绝）；' +
  'update_round 一次原子提交 addRules/addFacts/open/nextFrontier/bumpRound（任何子项非法则整体不写）；' +
  'record_rule/record_fact/set_open 单项便捷；record_text_decision 把用户的文字答复固化为决策（锚点由插件注入，禁止自带）；' +
  'set_status 状态机 eliciting→awaiting_confirm→confirmed→closed（confirmed 需当前确认周期的共识确认证据，且仅在开放轮次内）；' +
  'resume 仅 closed→eliciting（历史状态，不构成执行授权）；list 只读；clear 需 confirm:true。' +
  '入参中的 anchor/confirmed/asOf/source/confirmEpoch/rev/supersedes 一律忽略（插件注入）。'

function normalizeBatch(value) {
  return Number.isInteger(value) && value >= 1 && value <= BATCH_MAX ? value : 1
}

function executeOf(runner, deps) {
  return async function execute(args, exec) {
    try {
      const value = await runner(args, await deps(exec))
      // lossless：剥掉运行时可能带入的 undefined 值（TOOL-SCHEMA §1）。
      return JSON.parse(JSON.stringify(value))
    } catch (e) {
      if (e instanceof PluginError) return e.toJSON()
      throw e
    }
  }
}

// P1 宿主接线层：注册 parallax_ask / parallax_state 与内嵌技能（TOOL-SCHEMA §1/§7）。
// deps 参数仅供测试注入（store/now/env/fs/rand/skillDir/cwd），生产路径全部走默认。
export function registerArchitect(ctx, config = {}, deps = {}) {
  const now = deps.now ?? (() => new Date().toISOString())
  const defaultBatch = normalizeBatch(config.batch)
  const dshHome = resolveDshHome(config, deps.env)
  const injectedStore = deps.store
  const storeCache = new Map() // path.resolve(cwd) → store；同一进程同一 cwd 复用

  // 会话 cwd 取法对齐 DSH 官方：workingDirectory 服务不在上游 inject 列表，属性访问会被
  // Cordis 拒绝，必须 ctx.get('workingDirectory')；host(session) 无结果 → ensure(agent, signal)。
  // 服务缺失 / host / ensure 失败 → 回退链（测试注入兼容：deps.cwd 兜底）。
  async function sessionCwdOf(exec) {
    const agent = exec?.agent
    try {
      const wd = ctx.get('workingDirectory')
      if (wd && agent?.session != null && typeof wd.host === 'function') {
        const host = wd.host(agent.session)
        if (host && typeof host.cwd === 'string' && host.cwd !== '') return host.cwd
      }
      if (wd && agent != null && typeof wd.ensure === 'function') {
        const ensured = await wd.ensure(agent, exec?.signal)
        if (ensured && typeof ensured.cwd === 'string' && ensured.cwd !== '') return ensured.cwd
      }
    } catch {
      // 服务缺失 / host / ensure 抛错 → 走回退链
    }
    return agent?.cwd ?? agent?.workingDirectory ?? exec?.cwd ?? deps.cwd ?? process.cwd()
  }

  async function storeFor(exec) {
    if (injectedStore) return injectedStore
    const cwd = path.resolve(await sessionCwdOf(exec))
    let store = storeCache.get(cwd)
    if (!store) {
      store = createStore({ dshHome, cwd, fs: deps.fs, now, rand: deps.rand })
      storeCache.set(cwd, store)
    }
    return store
  }
  const disposers = []

  const track = (disposer) => {
    if (typeof disposer === 'function') disposers.push(disposer)
    else if (disposer && typeof disposer.dispose === 'function') disposers.push(() => disposer.dispose())
  }
  const register = (definition) => {
    try {
      track(ctx.tools.register(definition))
    } catch {
      // 工具注册失败不阻断技能注册（宿主保证同名静默 no-op，此处仅为防御）。
    }
  }

  register({
    name: 'parallax_ask',
    description: ASK_DESCRIPTION,
    parameters: ASK_PARAMETERS,
    host: 'independent',
    output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    execute: executeOf(runAsk, async (exec) => ({ ctx, exec, store: await storeFor(exec), now, defaultBatch })),
  })

  register({
    name: 'parallax_state',
    description: STATE_DESCRIPTION,
    parameters: STATE_PARAMETERS,
    host: 'independent',
    output: { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    execute: executeOf(runState, async (exec) => ({ ctx, exec, store: await storeFor(exec), now })),
  })

  // §7：读不到 SKILL.md → 不注册技能、不抛（工具仍可用）。
  try {
    const dir = deps.skillDir ?? bundledSkillDir()
    const content = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8')
    track(registerSkill(ctx, { dir, content }).dispose)
  } catch {
    // 静默降级：技能注册为尽力而为。
  }

  return {
    dispose() {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // 单个 disposer 失败不影响其余清理。
        }
      }
      disposers.length = 0
    },
  }
}
