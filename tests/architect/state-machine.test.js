import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  STATUSES,
  checkSetStatus,
  checkResume,
  findConfirmEvidence,
  applyReviseDecision,
  applyConfirmed,
  assertActionAllowed,
} from '../../src/state-machine.js'
import { PluginError } from '../../src/errors.js'

function task(status, extra = {}) {
  return { status, confirmEpoch: 2, decisions: [], rules: [], ...extra }
}

test('STATUSES 枚举', () => {
  assert.deepEqual(STATUSES, ['eliciting', 'awaiting_confirm', 'confirmed', 'closed'])
})

test('checkSetStatus 整张跃迁表', () => {
  // eliciting：→ awaiting_confirm 合法（confirmEpoch+1）；→ confirmed/closed… 仅 closed 合法
  assert.deepEqual(checkSetStatus(task('eliciting'), 'awaiting_confirm'), {
    ok: true,
    effects: { confirmEpoch: 3 },
  })
  assert.equal(checkSetStatus(task('eliciting'), 'confirmed').ok, false)
  assert.equal(checkSetStatus(task('eliciting'), 'closed').ok, true)
  assert.equal(checkSetStatus(task('eliciting'), 'eliciting').ok, false)

  // awaiting_confirm：→ confirmed 需证据+当前轮次；→ closed 合法；其余非法
  assert.deepEqual(checkSetStatus(task('awaiting_confirm'), 'confirmed', { evidenceOk: true, inOpenTurn: true }), {
    ok: true,
    effects: {},
  })
  assert.equal(checkSetStatus(task('awaiting_confirm'), 'closed').ok, true)
  assert.equal(checkSetStatus(task('awaiting_confirm'), 'eliciting').ok, false)
  assert.equal(checkSetStatus(task('awaiting_confirm'), 'awaiting_confirm').ok, false)

  // confirmed：→ closed 合法；→ awaiting_confirm / eliciting / 同态非法
  assert.equal(checkSetStatus(task('confirmed'), 'closed').ok, true)
  assert.equal(checkSetStatus(task('confirmed'), 'awaiting_confirm').ok, false)
  assert.equal(checkSetStatus(task('confirmed'), 'eliciting').ok, false)
  assert.equal(checkSetStatus(task('confirmed'), 'confirmed').ok, false)

  // closed：set_status 一律非法（含同态）
  for (const to of STATUSES) {
    const r = checkSetStatus(task('closed'), to)
    assert.equal(r.ok, false, `closed → ${to}`)
    assert.equal(r.code, 'INVALID_TRANSITION')
  }

  // 恒非法：to=eliciting、未知状态、同态
  for (const from of ['eliciting', 'awaiting_confirm', 'confirmed']) {
    const r = checkSetStatus(task(from), 'eliciting')
    assert.equal(r.ok, false)
    assert.equal(r.code, 'INVALID_TRANSITION')
    assert.equal(checkSetStatus(task(from), from).ok, false)
    assert.equal(checkSetStatus(task(from), 'nope').ok, false)
  }
})

test('checkSetStatus：awaiting_confirm→confirmed 缺证据或不在开放轮次 → STALE_ANCHOR', () => {
  const noEvidence = checkSetStatus(task('awaiting_confirm'), 'confirmed', { evidenceOk: false, inOpenTurn: true })
  assert.equal(noEvidence.ok, false)
  assert.equal(noEvidence.code, 'STALE_ANCHOR')

  const staleTurn = checkSetStatus(task('awaiting_confirm'), 'confirmed', { evidenceOk: true, inOpenTurn: false })
  assert.equal(staleTurn.ok, false)
  assert.equal(staleTurn.code, 'STALE_ANCHOR')

  // 默认参数（无证据、无轮次）同样 STALE_ANCHOR
  assert.equal(checkSetStatus(task('awaiting_confirm'), 'confirmed').code, 'STALE_ANCHOR')
})

test('checkResume：仅 closed 合法', () => {
  assert.deepEqual(checkResume(task('closed')), { ok: true })
  for (const status of ['eliciting', 'awaiting_confirm', 'confirmed']) {
    const r = checkResume(task(status))
    assert.equal(r.ok, false)
    assert.equal(r.code, 'INVALID_TRANSITION')
  }
})

test('findConfirmEvidence：只认当前 confirmEpoch 的 confirm 决策，返回最后一条', () => {
  const t = task('awaiting_confirm', {
    confirmEpoch: 2,
    decisions: [
      { qid: 'q1', caseId: 'consensus-confirm', optionId: 'confirm', confirmed: true, confirmEpoch: 1 },
      { qid: 'q2', caseId: 'consensus-confirm', optionId: 'revise', confirmed: true, confirmEpoch: 2 },
      { qid: 'q3', caseId: 'consensus-confirm', optionId: 'confirm', confirmed: true, confirmEpoch: 2 },
      { qid: 'q4', caseId: 'consensus-confirm', optionId: 'confirm', confirmed: false, confirmEpoch: 2 },
      { qid: 'q5', caseId: 'consensus-confirm', optionId: 'confirm', confirmed: true, confirmEpoch: 2 },
    ],
  })
  assert.equal(findConfirmEvidence(t).qid, 'q5')
  assert.equal(findConfirmEvidence(task('awaiting_confirm', { confirmEpoch: 3, decisions: t.decisions })), null)
  assert.equal(findConfirmEvidence(task('awaiting_confirm')), null)
})

test('applyReviseDecision：仅 awaiting_confirm + consensus-confirm/revise 回退 eliciting', () => {
  const t = task('awaiting_confirm', { decisions: [{ qid: 'q1', caseId: 'consensus-confirm', optionId: 'revise' }] })
  assert.equal(applyReviseDecision(t, t.decisions[0]), true)
  assert.equal(t.status, 'eliciting')

  // confirmEpoch / round 不变
  const t2 = task('awaiting_confirm', { confirmEpoch: 5, round: 3, decisions: [{ caseId: 'consensus-confirm', optionId: 'revise' }] })
  assert.equal(applyReviseDecision(t2, t2.decisions[0]), true)
  assert.equal(t2.confirmEpoch, 5)
  assert.equal(t2.round, 3)

  // 不满足条件：不改状态返回 false
  const t3 = task('eliciting', { decisions: [{ caseId: 'consensus-confirm', optionId: 'revise' }] })
  assert.equal(applyReviseDecision(t3, t3.decisions[0]), false)
  assert.equal(t3.status, 'eliciting')
  const t4 = task('awaiting_confirm', { decisions: [{ caseId: 'consensus-confirm', optionId: 'confirm' }] })
  assert.equal(applyReviseDecision(t4, t4.decisions[0]), false)
  assert.equal(t4.status, 'awaiting_confirm')
  const t5 = task('awaiting_confirm')
  assert.equal(applyReviseDecision(t5, null), false)
  assert.equal(t5.status, 'awaiting_confirm')
})

test('applyConfirmed：status=confirmed 且 rules 全部 confirmed/asOf 覆写', () => {
  const t = task('awaiting_confirm', {
    rules: [
      { id: 'r1', text: 'a', confirmed: false },
      { id: 'r2', text: 'b', confirmed: false },
    ],
  })
  applyConfirmed(t, '2026-06-01T00:00:00.000Z')
  assert.equal(t.status, 'confirmed')
  assert.ok(t.rules.every((r) => r.confirmed === true && r.asOf === '2026-06-01T00:00:00.000Z'))
  // now 可以是函数
  const t2 = task('awaiting_confirm', { rules: [{ id: 'r1', text: 'x' }] })
  applyConfirmed(t2, () => 'stamp')
  assert.equal(t2.rules[0].asOf, 'stamp')
})

test('assertActionAllowed：confirmed 态仅 set_status/list/clear', () => {
  const t = task('confirmed')
  for (const action of ['set_status', 'list', 'clear']) assert.doesNotThrow(() => assertActionAllowed(t, action))
  assert.throws(() => assertActionAllowed(t, 'resume'), (e) => e.code === 'INVALID_TRANSITION')
  assert.throws(() => assertActionAllowed(t, 'record_rule'), (e) => e.code === 'INVALID_TRANSITION')
  assert.throws(() => assertActionAllowed(t, 'parallax_ask'), (e) => e.code === 'INVALID_TRANSITION')
  assert.throws(() => assertActionAllowed(t, 'update_round'), (e) => e.code === 'INVALID_TRANSITION')
})

test('assertActionAllowed：closed 态仅 resume/list/clear', () => {
  const t = task('closed')
  for (const action of ['resume', 'list', 'clear']) assert.doesNotThrow(() => assertActionAllowed(t, action))
  assert.throws(() => assertActionAllowed(t, 'set_status'), (e) => e.code === 'INVALID_TRANSITION')
  assert.throws(() => assertActionAllowed(t, 'record_text_decision'), (e) => e.code === 'INVALID_TRANSITION')
  assert.throws(() => assertActionAllowed(t, 'parallax_ask'), (e) => e.code === 'INVALID_TRANSITION')
})

test('assertActionAllowed：parallax_ask 普通 eliciting（否则 NOT_ELICITING）、confirm 卡 awaiting_confirm', () => {
  assert.doesNotThrow(() => assertActionAllowed(task('eliciting'), 'parallax_ask'))
  assert.doesNotThrow(() => assertActionAllowed(task('eliciting'), 'parallax_ask', { purpose: 'elicit' }))
  assert.throws(
    () => assertActionAllowed(task('awaiting_confirm'), 'parallax_ask'),
    (e) => e instanceof PluginError && e.code === 'NOT_ELICITING',
  )
  assert.doesNotThrow(() => assertActionAllowed(task('awaiting_confirm'), 'parallax_ask', { purpose: 'confirm' }))
  assert.throws(
    () => assertActionAllowed(task('eliciting'), 'parallax_ask', { purpose: 'confirm' }),
    (e) => e.code === 'INVALID_TRANSITION',
  )
  // eliciting/awaiting_confirm 态其它动作不受门禁拦截（由 checkSetStatus 等再判）
  assert.doesNotThrow(() => assertActionAllowed(task('awaiting_confirm'), 'set_status'))
  assert.doesNotThrow(() => assertActionAllowed(task('eliciting'), 'record_rule'))
})
