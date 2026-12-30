import { PluginError } from './errors.js'
import { LIMITS, validateAskArgs } from './validate.js'
import { assertActionAllowed, applyReviseDecision } from './state-machine.js'
import { schedule } from './scheduler.js'

const ASK_TIMEOUT_MS = 120000
const RECOMMEND_SUFFIX = ' (Recommended)'

function qidNumber(qid) {
  const n = Number(String(qid ?? '').slice(1))
  return Number.isFinite(n) ? n : 0
}

function trunc(text, max) {
  return String(text).slice(0, max)
}

// 同 qid 重复出现时 rev 递增；ask 入口已对任务状态判重，此处主要是防御。
function nextRev(task, qid) {
  const revs = (Array.isArray(task?.decisions) ? task.decisions : [])
    .filter((d) => d?.qid === qid)
    .map((d) => (Number.isInteger(d.rev) ? d.rev : 0))
  return (revs.length > 0 ? Math.max(...revs) : 0) + 1
}

// 写 decision 后从 open/nextFrontier 移除该 qid（TOOL-SCHEMA §2.2 步骤 5）。
function removeFromOpen(task, qid) {
  if (Array.isArray(task.open)) task.open = task.open.filter((o) => o?.qid !== qid)
  if (Array.isArray(task.nextFrontier)) task.nextFrontier = task.nextFrontier.filter((x) => x !== qid)
}

function decisionBase(task, q, { optionId, label, custom, anchor, confirmed, now }) {
  const decision = {
    qid: q.qid,
    topic: q.topic,
    optionId,
    label,
    custom,
    source: 'card',
    anchor,
    rev: nextRev(task, q.qid),
    asOf: now(),
    confirmed,
  }
  if (q.caseId !== undefined) decision.caseId = q.caseId
  return decision
}

// §2.2：推荐项 label 加 ' (Recommended)' 并放首位；description 原样透传。
function hostOptionsOf(q) {
  const recommended = []
  const rest = []
  for (const o of Array.isArray(q.options) ? q.options : []) {
    const out = { label: o.recommended ? `${o.label}${RECOMMEND_SUFFIX}` : o.label }
    if (o.description !== undefined) out.description = o.description
    if (o.recommended === true) recommended.push(out)
    else rest.push(out)
  }
  return [...recommended, ...rest]
}

function matchOption(options, label) {
  const exact = options.find((o) => o.label === label)
  if (exact) return exact
  if (label.endsWith(RECOMMEND_SUFFIX)) {
    const stripped = label.slice(0, label.length - RECOMMEND_SUFFIX.length)
    return options.find((o) => o.label === stripped) ?? null
  }
  return null
}

// §2.2 ask 错误映射：UserQuestionError 按宿主错误码同名透传；其它异常 → ASK_ABORTED。
async function askHost(ctx, exec, toAsk) {
  const ask = ctx?.userQuestions?.ask
  if (typeof ask !== 'function') throw new PluginError('NO_PROVIDER', '宿主未提供 userQuestions 服务')
  const request = {
    questions: toAsk.map((q) => ({
      id: q.qid,
      header: `Q${qidNumber(q.qid)}·${q.title}`,
      question: q.question,
      options: hostOptionsOf(q),
      multiSelect: q.multiSelect,
    })),
    agent: exec?.agent,
    signal: exec?.signal,
    timeoutMs: ASK_TIMEOUT_MS,
  }
  let response
  try {
    response = await ask.call(ctx.userQuestions, request)
  } catch (e) {
    if (e && typeof e.code === 'string' && e.code !== '') {
      throw new PluginError(e.code, typeof e.message === 'string' && e.message !== '' ? e.message : e.code)
    }
    throw new PluginError('ASK_ABORTED', e?.message ? `ask 失败：${e.message}` : 'ask 失败')
  }
  return Array.isArray(response?.answers) ? response.answers : []
}

// §2.2/§2.3 作答回映。返回 { decision?, saved?, skipped?, outcome? }；
// 非法作答抛 INVALID_ANSWER（整次拒绝；此时尚未 saveTask，磁盘零写入）。
function encodeAnswer(task, q, answer, exec, now, purpose) {
  const cardId = exec?.callId ?? null
  const anchor = { kind: 'card', cardId }
  const selected = Array.isArray(answer?.selected) ? answer.selected : []
  const hasCustom = typeof answer?.custom === 'string' && answer.custom.length > 0
  const options = Array.isArray(q.options) ? q.options : []
  const matched = []
  for (const raw of selected) {
    if (typeof raw !== 'string') {
      if (!hasCustom) {
        throw new PluginError('INVALID_ANSWER', `INVALID_ANSWER: 作答选项不是字符串（qid=${q.qid}）`)
      }
      continue
    }
    const option = matchOption(options, raw)
    if (option) {
      matched.push(option)
    } else if (!hasCustom) {
      throw new PluginError(
        'INVALID_ANSWER',
        `INVALID_ANSWER: 未匹配的选项 label "${trunc(raw, 120)}"（qid=${q.qid}）`,
      )
    }
  }
  if (matched.length === 0 && !hasCustom) return { skipped: true }

  if (purpose === 'confirm') {
    // 确认卡只认 confirm/revise 两选项；custom 文本不构成确认或修改 → 跳过（任务保持 awaiting_confirm）。
    const picked = matched.find((o) => o.id === 'confirm') ?? matched.find((o) => o.id === 'revise') ?? null
    if (picked === null) return { skipped: true, outcome: 'skipped' }
    const decision = decisionBase(task, q, {
      optionId: picked.id,
      label: picked.label,
      custom: false,
      anchor,
      confirmed: true,
      now,
    })
    decision.caseId = 'consensus-confirm'
    decision.confirmEpoch = task.confirmEpoch
    if (picked.id === 'revise') applyReviseDecision(task, decision)
    return {
      decision,
      saved: { qid: q.qid, optionId: picked.id, custom: false, confirmed: true },
      outcome: picked.id,
    }
  }

  if (hasCustom) {
    const optionId = matched.length > 0 ? matched.map((o) => o.id).join('+') : null
    const decision = decisionBase(task, q, {
      optionId,
      label: trunc(answer.custom, LIMITS.custom),
      custom: true,
      anchor,
      confirmed: true,
      now,
    })
    return { decision, saved: { qid: q.qid, optionId, custom: true, confirmed: true } }
  }

  const optionId = matched.map((o) => o.id).join('+')
  const label = trunc(matched.map((o) => o.label).join('、'), LIMITS.label)
  const decision = decisionBase(task, q, { optionId, label, custom: false, anchor, confirmed: true, now })
  return { decision, saved: { qid: q.qid, optionId, custom: false, confirmed: true } }
}

// TOOL-SCHEMA §2 parallax_ask 宿主路径。校验/锚点失败一律抛 PluginError
// （execute 层转 { error, message, details? } 返回）；任何失败路径都尚未 saveTask → 零写入。
export async function runAsk(rawArgs, { ctx, exec, store, now, defaultBatch = 1 }) {
  const args = validateAskArgs(rawArgs, { defaultBatch })

  let task
  if (args.taskId !== undefined) {
    task = store.loadTask(args.taskId)
    if (task === null) throw new PluginError('NO_TASK', `任务不存在：${args.taskId}`)
  } else {
    task = store.findActive()
    if (task === null) throw new PluginError('NO_TASK', '当前 workspace 没有 active 任务')
  }

  assertActionAllowed(task, 'parallax_ask', { purpose: args.purpose })

  // §2.1 qid 判重：不得与已有 decisions/open 重复（要对照任务状态，validate 层做不了）。
  const existing = new Set()
  for (const d of Array.isArray(task.decisions) ? task.decisions : []) {
    if (typeof d?.qid === 'string') existing.add(d.qid)
  }
  for (const o of Array.isArray(task.open) ? task.open : []) {
    if (typeof o?.qid === 'string') existing.add(o.qid)
  }
  const duplicates = args.questions.filter((q) => existing.has(q.qid))
  if (duplicates.length > 0) {
    throw new PluginError(
      'INVALID_ARGUMENT',
      `qid 与已有 decisions/open 重复：${duplicates.map((q) => q.qid).join(', ')}`,
      duplicates.map((q) => ({ path: `questions[qid=${q.qid}]`, rule: 'unique' })),
    )
  }

  const { toAsk, autoAnswered, deferred } = schedule(args.questions, {
    decisions: task.decisions,
    batch: args.batch,
  })

  const saved = []
  const skipped = []
  let mutated = false

  // §4.3 risk 0：不问用户，以推荐项直接作答（confirmed:false、anchor:null）。
  for (const auto of autoAnswered) {
    const q = args.questions.find((x) => x.qid === auto.qid)
    if (!q) continue
    task.decisions.push(
      decisionBase(task, q, {
        optionId: auto.optionId,
        label: auto.label,
        custom: false,
        anchor: null,
        confirmed: false,
        now,
      }),
    )
    removeFromOpen(task, q.qid)
    saved.push({ qid: q.qid, optionId: auto.optionId, custom: false, confirmed: false })
    mutated = true
  }

  let outcome
  if (toAsk.length > 0) {
    const answers = await askHost(ctx, exec, toAsk)
    const byId = new Map(answers.map((a) => [a?.id, a]))
    for (const q of toAsk) {
      const result = encodeAnswer(task, q, byId.get(q.qid), exec, now, args.purpose)
      if (result.decision) {
        task.decisions.push(result.decision)
        removeFromOpen(task, q.qid)
        mutated = true
      }
      if (result.saved) saved.push(result.saved)
      if (result.skipped) skipped.push(q.qid)
      if (result.outcome !== undefined) outcome = result.outcome
    }
  } else if (args.purpose === 'confirm') {
    // 确认卡未发出（如 dependsOn 未满足）→ 不写、保持 awaiting_confirm。
    outcome = 'skipped'
  }

  if (mutated) store.saveTask(task)

  const out = {
    taskId: task.taskId,
    purpose: args.purpose,
    round: task.round,
    status: task.status,
    cardId: exec?.callId ?? null,
    saved,
    skipped,
    deferred: deferred.map((d) => d.qid),
  }
  if (args.purpose === 'confirm') out.outcome = outcome ?? 'skipped'
  return out
}
