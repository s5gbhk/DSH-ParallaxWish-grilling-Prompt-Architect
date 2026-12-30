import { PluginError } from './errors.js'

export const STATUSES = ['eliciting', 'awaiting_confirm', 'confirmed', 'closed']

// TOOL-SCHEMA §4.1 合法跃迁表；表中未列出的跃迁一律 INVALID_TRANSITION。
// awaiting_confirm → eliciting 仅由 revise 决策写入自动完成（applyReviseDecision），set_status 恒非法。
export function checkSetStatus(task, to, { evidenceOk = false, inOpenTurn = false } = {}) {
  const from = task?.status
  const deny = (message) => ({ ok: false, code: 'INVALID_TRANSITION', message })
  if (!STATUSES.includes(to)) return deny(`set_status: 未知目标状态 ${String(to)}`)
  if (!STATUSES.includes(from)) return deny(`set_status: 未知当前状态 ${String(from)}`)
  if (to === 'eliciting') return deny('set_status(eliciting) 不是合法跃迁；回退仅由 revise 决策写入自动完成')
  if (from === 'closed') return deny(`set_status 自 closed 起一律非法（to=${to}）`)
  if (from === to) return deny(`set_status 同态跃迁 ${from}`)
  if (from === 'eliciting' && to === 'awaiting_confirm') {
    return { ok: true, effects: { confirmEpoch: (task.confirmEpoch ?? 0) + 1 } }
  }
  if (from === 'awaiting_confirm' && to === 'confirmed') {
    if (evidenceOk !== true) return { ok: false, code: 'STALE_ANCHOR', message: '缺少当前确认周期的共识确认证据' }
    if (inOpenTurn !== true) return { ok: false, code: 'STALE_ANCHOR', message: '调用不在当前开放轮次内' }
    return { ok: true, effects: {} }
  }
  if (to === 'closed') return { ok: true, effects: {} } // 自 eliciting/awaiting_confirm/confirmed 均合法
  return deny(`set_status: ${from} -> ${to} 不在合法跃迁表`)
}

export function checkResume(task) {
  if (task?.status === 'closed') return { ok: true }
  return {
    ok: false,
    code: 'INVALID_TRANSITION',
    message: `resume 仅接受 closed（当前 ${String(task?.status)}）`,
  }
}

// §4.1 ※：当前确认周期的共识确认证据；返回最后一条满足条件的 decision（无 → null）。
export function findConfirmEvidence(task) {
  const decisions = Array.isArray(task?.decisions) ? task.decisions : []
  for (let i = decisions.length - 1; i >= 0; i--) {
    const d = decisions[i]
    if (
      d?.caseId === 'consensus-confirm' &&
      d?.optionId === 'confirm' &&
      d?.confirmed === true &&
      d?.confirmEpoch === task.confirmEpoch
    ) {
      return d
    }
  }
  return null
}

// §2.6 / §4.1 回退：仅 awaiting_confirm + consensus-confirm/revise → eliciting（round、confirmEpoch 不变）。
export function applyReviseDecision(task, decision) {
  if (task?.status !== 'awaiting_confirm') return false
  if (decision?.caseId !== 'consensus-confirm' || decision?.optionId !== 'revise') return false
  task.status = 'eliciting'
  return true
}

// 进入 confirmed：rules[].confirmed 统一置 true，asOf = 进入时刻。
export function applyConfirmed(task, now) {
  const asOf = typeof now === 'function' ? now() : now
  task.status = 'confirmed'
  for (const rule of Array.isArray(task.rules) ? task.rules : []) {
    rule.confirmed = true
    rule.asOf = asOf
  }
}

// 动作门禁：confirmed 态仅 set_status(closed)/list/clear；closed 态仅 resume/list/clear；
// parallax_ask 普通题仅 eliciting（否则 NOT_ELICITING），确认卡（purpose:'confirm'）仅 awaiting_confirm。
// set_status / resume 的具体跃迁由 checkSetStatus / checkResume 再判。
export function assertActionAllowed(task, action, { purpose } = {}) {
  const status = task?.status
  if (status === 'confirmed') {
    if (action === 'set_status' || action === 'list' || action === 'clear') return
    throw new PluginError('INVALID_TRANSITION', `confirmed 态不允许 ${String(action)}（仅 set_status(closed)/list/clear）`)
  }
  if (status === 'closed') {
    if (action === 'resume' || action === 'list' || action === 'clear') return
    throw new PluginError('INVALID_TRANSITION', `closed 态不允许 ${String(action)}（仅 resume/list/clear）`)
  }
  if (action === 'parallax_ask') {
    if (purpose === 'confirm') {
      if (status !== 'awaiting_confirm') {
        throw new PluginError('INVALID_TRANSITION', `共识确认卡仅允许 awaiting_confirm（当前 ${String(status)}）`)
      }
      return
    }
    if (status !== 'eliciting') {
      throw new PluginError('NOT_ELICITING', `parallax_ask 普通提问仅允许 eliciting（当前 ${String(status)}）`)
    }
    return
  }
}
