import { randomUUID } from 'node:crypto'
import { PluginError } from './errors.js'
import { LIMITS, validateStateArgs, validateRoundSubitems, validateTextDecision } from './validate.js'
import {
  assertActionAllowed,
  applyConfirmed,
  applyReviseDecision,
  checkResume,
  checkSetStatus,
  findConfirmEvidence,
} from './state-machine.js'
import { SCHEMA_VERSION } from './store.js'
import { anchorOf, isCurrentTurn, latestUserMessage, readSnapshot, turnBoundaryOf } from './anchor.js'
import { bundledSkillDir, skillRegistered } from './skills.js'

const SKILL_DIR = bundledSkillDir()
const ZERO_APPLIED = { decisions: 0, rules: 0, facts: 0, open: 0 }
const skillCache = new WeakMap() // exec.agent → Promise<boolean>，同一 agent 只探测一次

function skillRegisteredCached(ctx, exec) {
  const agent = exec?.agent
  if (agent && skillCache.has(agent)) return skillCache.get(agent)
  const pending = skillRegistered(ctx, exec, { dir: SKILL_DIR })
  if (agent) skillCache.set(agent, pending)
  return pending
}

function trunc(text, max) {
  return String(text).slice(0, max)
}

function nextRev(task, qid) {
  const revs = (Array.isArray(task?.decisions) ? task.decisions : [])
    .filter((d) => d?.qid === qid)
    .map((d) => (Number.isInteger(d.rev) ? d.rev : 0))
  return (revs.length > 0 ? Math.max(...revs) : 0) + 1
}

// 写 decision 后从 open/nextFrontier 移除该 qid，保住 nextFrontier ⊆ open 的不变量。
function removeFromOpen(task, qid) {
  if (Array.isArray(task.open)) task.open = task.open.filter((o) => o?.qid !== qid)
  if (Array.isArray(task.nextFrontier)) task.nextFrontier = task.nextFrontier.filter((x) => x !== qid)
}

// taskId 会拼进状态文件路径；拒绝路径分隔符与 '..'（防目录穿越），在 loadTask/deleteTask 之前。
function assertSafeTaskId(taskId) {
  if (typeof taskId !== 'string' || taskId === '' || /[\\/]/.test(taskId) || taskId.includes('..')) {
    throw new PluginError('INVALID_ARGUMENT', 'taskId: 含路径分隔符或为空，拒绝', [
      { path: 'taskId', rule: 'pathUnsafe' },
    ])
  }
}

function loadTask(store, taskId) {
  assertSafeTaskId(taskId)
  const task = store.loadTask(taskId)
  if (task === null) throw new PluginError('NO_TASK', `任务不存在：${taskId}`)
  return task
}

function commonOut(action, task, applied) {
  return {
    action,
    taskId: task.taskId,
    status: task.status,
    round: task.round,
    confirmEpoch: task.confirmEpoch,
    applied,
  }
}

async function withSkillRegistered(payload, ctx, exec) {
  return { ...payload, skillRegistered: await skillRegisteredCached(ctx, exec) }
}

// open 覆盖式合并（§3.2）：同 qid 原位更新（rev 不变）、新 qid 追加 rev:1、未出现者保留。
function mergeOpenEntries(task, entries) {
  for (const e of entries) {
    const existing = task.open.find((x) => x?.qid === e.qid)
    if (existing) {
      existing.title = e.title
      if (e.dependsOn !== undefined) existing.dependsOn = e.dependsOn
    } else {
      const entry = { qid: e.qid, title: e.title, rev: 1 }
      if (e.dependsOn !== undefined) entry.dependsOn = e.dependsOn
      task.open.push(entry)
    }
  }
}

// TOOL-SCHEMA §3.1 start。
async function startAction(args, { ctx, exec, store, now }) {
  const existing = store.findActive()
  if (existing !== null) {
    throw new PluginError('ACTIVE_TASK_EXISTS', `已有 active 任务：${existing.taskId}`)
  }
  const taskId = args.taskId ?? randomUUID()
  assertSafeTaskId(taskId)
  const t = now()
  const task = {
    schemaVersion: SCHEMA_VERSION,
    taskId,
    workspaceId: store.workspaceId,
    title: args.title,
    status: 'eliciting',
    round: 0,
    confirmEpoch: 0,
    createdAt: t,
    updatedAt: t,
    decisions: [],
    rules: [],
    facts: [],
    open: [],
    nextFrontier: [],
  }
  store.saveTask(task)
  return withSkillRegistered(
    { ...commonOut('start', task, ZERO_APPLIED) },
    ctx,
    exec,
  )
}

// §3.1/§3.2 update_round：先 validateStateArgs → validateRoundSubitems 全量校验，再一次性落盘。
async function updateRoundAction(args, { ctx, exec, store, now }) {
  const task = loadTask(store, args.taskId)
  assertActionAllowed(task, 'update_round')
  const sub = validateRoundSubitems(
    {
      addRules: args.addRules,
      addFacts: args.addFacts,
      open: args.open,
      nextFrontier: args.nextFrontier,
      bumpRound: args.bumpRound,
    },
    { open: task.open },
  )
  const t = now()
  const rulesIn = sub.addRules ?? []
  for (const r of rulesIn) {
    const entry = { id: r.id, text: r.text, confirmed: false, asOf: t }
    const i = task.rules.findIndex((x) => x?.id === r.id)
    if (i >= 0) task.rules[i] = entry
    else task.rules.push(entry)
  }
  const factsIn = sub.addFacts ?? []
  for (const f of factsIn) {
    const entry = { id: f.id, claim: f.claim, source: f.source, asOf: t }
    if (f.verifiedBy !== undefined) entry.verifiedBy = f.verifiedBy
    const i = task.facts.findIndex((x) => x?.id === f.id)
    if (i >= 0) task.facts[i] = entry
    else task.facts.push(entry)
  }
  mergeOpenEntries(task, sub.open ?? [])
  if (sub.nextFrontier !== undefined) task.nextFrontier = [...sub.nextFrontier]
  if (sub.bumpRound === true) task.round += 1
  store.saveTask(task)
  return withSkillRegistered(
    {
      ...commonOut('update_round', task, {
        decisions: 0,
        rules: rulesIn.length,
        facts: factsIn.length,
        open: (sub.open ?? []).length,
      }),
      ids: { rules: rulesIn.map((r) => r.id), facts: factsIn.map((f) => f.id) },
      revision: task.round,
    },
    ctx,
    exec,
  )
}

// §3.1 record_rule / record_fact / set_open：单项便捷动作，语义与 update_round 对应子项一致。
async function recordRuleAction(args, { ctx, exec, store, now }) {
  const task = loadTask(store, args.taskId)
  assertActionAllowed(task, 'record_rule')
  const entry = { id: args.id, text: args.text, confirmed: false, asOf: now() }
  const i = task.rules.findIndex((x) => x?.id === args.id)
  if (i >= 0) task.rules[i] = entry
  else task.rules.push(entry)
  store.saveTask(task)
  return withSkillRegistered(
    { ...commonOut('record_rule', task, { decisions: 0, rules: 1, facts: 0, open: 0 }) },
    ctx,
    exec,
  )
}

async function recordFactAction(args, { ctx, exec, store, now }) {
  const task = loadTask(store, args.taskId)
  assertActionAllowed(task, 'record_fact')
  const entry = { id: args.id, claim: args.claim, source: args.source, asOf: now() }
  if (args.verifiedBy !== undefined) entry.verifiedBy = args.verifiedBy
  const i = task.facts.findIndex((x) => x?.id === args.id)
  if (i >= 0) task.facts[i] = entry
  else task.facts.push(entry)
  store.saveTask(task)
  return withSkillRegistered(
    { ...commonOut('record_fact', task, { decisions: 0, rules: 0, facts: 1, open: 0 }) },
    ctx,
    exec,
  )
}

async function setOpenAction(args, { ctx, exec, store }) {
  const task = loadTask(store, args.taskId)
  assertActionAllowed(task, 'set_open')
  const entries = (args.entries ?? []).map((e) => {
    const out = { qid: e.qid, title: e.title }
    if (e.dependsOn !== undefined) out.dependsOn = e.dependsOn
    return out
  })
  mergeOpenEntries(task, entries)
  for (const qid of args.remove ?? []) {
    task.open = task.open.filter((x) => x?.qid !== qid)
    task.nextFrontier = task.nextFrontier.filter((x) => x !== qid)
  }
  store.saveTask(task)
  return withSkillRegistered(
    { ...commonOut('set_open', task, { decisions: 0, rules: 0, facts: 0, open: entries.length }) },
    ctx,
    exec,
  )
}

// §3.1/§4.2 record_text_decision：锚点取不到 → STALE_ANCHOR 零写入。
async function recordTextDecisionAction(args, { ctx, exec, store, now }) {
  const task = loadTask(store, args.taskId)
  assertActionAllowed(task, 'record_text_decision')
  const td = validateTextDecision({
    qid: args.qid,
    topic: args.topic,
    caseId: args.caseId,
    optionId: args.optionId,
    label: args.label,
    custom: args.custom,
  })

  const session = exec?.agent?.session
  const events = await readSnapshot(session)
  const boundary = turnBoundaryOf(ctx?.get?.('agents'), session)
  const anchor = anchorOf(events, boundary)
  if (anchor === null) {
    throw new PluginError('STALE_ANCHOR', '拿不到有效文字回退锚点（无最新用户消息或不在当前开放轮次）')
  }

  const rev = nextRev(task, td.qid)
  const prev = [...(Array.isArray(task.decisions) ? task.decisions : [])]
    .reverse()
    .find((d) => d?.qid === td.qid)
  const decision = {
    qid: td.qid,
    topic: td.topic,
    optionId: td.optionId ?? null,
    label: td.custom !== undefined ? trunc(td.custom, LIMITS.custom) : td.label,
    custom: td.custom !== undefined,
    source: 'text_fallback',
    anchor,
    rev,
    asOf: now(),
    confirmed: true,
  }
  if (td.caseId !== undefined) decision.caseId = td.caseId
  if (prev) decision.supersedes = prev.rev
  if (td.caseId === 'consensus-confirm') decision.confirmEpoch = task.confirmEpoch
  task.decisions.push(decision)
  removeFromOpen(task, td.qid)
  let outcome
  if (td.optionId === 'revise' && applyReviseDecision(task, decision)) outcome = 'revise'
  store.saveTask(task)
  const out = {
    ...commonOut('record_text_decision', task, { decisions: 1, rules: 0, facts: 0, open: 0 }),
    qid: td.qid,
    rev,
    anchor: { kind: anchor.kind, seq: anchor.seq, turn: anchor.turn },
  }
  if (outcome !== undefined) out.outcome = outcome
  return withSkillRegistered(out, ctx, exec)
}

// §3.1/§4.1 set_status：仅 to==='confirmed' 才取会话快照做证据检查。
async function setStatusAction(args, { ctx, exec, store, now }) {
  const task = loadTask(store, args.taskId)
  assertActionAllowed(task, 'set_status')
  let evidenceOk = false
  let inOpenTurn = false
  if (args.status === 'confirmed') {
    const session = exec?.agent?.session
    const events = await readSnapshot(session)
    const boundary = turnBoundaryOf(ctx?.get?.('agents'), session)
    const evidence = findConfirmEvidence(task)
    if (evidence) {
      if (evidence.source === 'card') {
        evidenceOk = true
      } else if (evidence.anchor?.kind === 'text_fallback') {
        const latest = latestUserMessage(events)
        evidenceOk =
          latest !== null &&
          latest.id === evidence.anchor.messageId &&
          isCurrentTurn(evidence.anchor.seq, boundary)
      }
    }
    inOpenTurn = boundary?.openTurnStartSeq != null
  }
  const check = checkSetStatus(task, args.status, { evidenceOk, inOpenTurn })
  if (!check.ok) throw new PluginError(check.code, check.message)
  task.status = args.status
  if (check.effects?.confirmEpoch !== undefined) task.confirmEpoch = check.effects.confirmEpoch
  if (args.status === 'confirmed') applyConfirmed(task, now)
  store.saveTask(task)
  return withSkillRegistered(
    { ...commonOut('set_status', task, ZERO_APPLIED) },
    ctx,
    exec,
  )
}

// §3.1 resume：仅 closed → eliciting；历史状态不构成执行授权。
async function resumeAction(args, { ctx, exec, store }) {
  const task = loadTask(store, args.taskId)
  const check = checkResume(task)
  if (!check.ok) throw new PluginError(check.code, check.message)
  task.status = 'eliciting'
  store.saveTask(task)
  return withSkillRegistered(
    {
      ...commonOut('resume', task, ZERO_APPLIED),
      resumed: true,
      note: '历史状态，不构成执行授权',
    },
    ctx,
    exec,
  )
}

async function listAction(args, { ctx, exec, store }) {
  return withSkillRegistered({ action: 'list', tasks: store.listTasks() }, ctx, exec)
}

async function clearAction(args, { ctx, exec, store }) {
  if (args.confirm !== true) {
    throw new PluginError('CONFIRM_REQUIRED', 'clear 需要 confirm:true 才会删除任务文件')
  }
  assertSafeTaskId(args.taskId)
  const cleared = store.deleteTask(args.taskId)
  return withSkillRegistered({ action: 'clear', taskId: args.taskId, cleared }, ctx, exec)
}

// TOOL-SCHEMA §3 parallax_state 宿主路径。
export async function runState(rawArgs, { ctx, exec, store, now }) {
  const args = validateStateArgs(rawArgs)
  switch (args.action) {
    case 'start':
      return startAction(args, { ctx, exec, store, now })
    case 'update_round':
      return updateRoundAction(args, { ctx, exec, store, now })
    case 'record_rule':
      return recordRuleAction(args, { ctx, exec, store, now })
    case 'record_fact':
      return recordFactAction(args, { ctx, exec, store, now })
    case 'set_open':
      return setOpenAction(args, { ctx, exec, store })
    case 'record_text_decision':
      return recordTextDecisionAction(args, { ctx, exec, store, now })
    case 'set_status':
      return setStatusAction(args, { ctx, exec, store, now })
    case 'resume':
      return resumeAction(args, { ctx, exec, store })
    case 'list':
      return listAction(args, { ctx, exec, store })
    case 'clear':
      return clearAction(args, { ctx, exec, store })
    default:
      throw new PluginError('INVALID_ARGUMENT', `action: 未知动作 ${args.action}`, [
        { path: 'action', rule: 'enum' },
      ])
  }
}
