import { test } from 'node:test'
import assert from 'node:assert/strict'
import { schedule } from '../../src/scheduler.js'
import { PluginError } from '../../src/errors.js'

function q(qid, overrides = {}) {
  return { qid, topic: '主题', title: '标题', question: '问', options: [{ id: 'a', label: '甲' }], ...overrides }
}

test('空输入与默认参数', () => {
  assert.deepEqual(schedule([], {}), { toAsk: [], autoAnswered: [], deferred: [] })
  const one = schedule([q('q1')])
  assert.equal(one.toAsk.length, 1)
  assert.deepEqual(one.autoAnswered, [])
  assert.deepEqual(one.deferred, [])
})

test('dependsOn 未满足 → deferred(reason=dependsOn)；已答 → 正常调度', () => {
  const questions = [q('q1'), q('q2', { dependsOn: 'q1' }), q('q3', { dependsOn: 'q9' })]
  const r1 = schedule(questions, { decisions: [], batch: 8 })
  assert.deepEqual(r1.toAsk.map((x) => x.qid), ['q1'])
  assert.deepEqual(r1.deferred, [
    { qid: 'q2', reason: 'dependsOn' },
    { qid: 'q3', reason: 'dependsOn' },
  ])
  const r2 = schedule(questions, { decisions: [{ qid: 'q1', optionId: 'a' }], batch: 8 })
  assert.deepEqual(r2.toAsk.map((x) => x.qid), ['q1', 'q2'])
  assert.deepEqual(r2.deferred, [{ qid: 'q3', reason: 'dependsOn' }])
  // dependsOn 只认已记录的 decision：risk0 自动作答发生在本次调度内，前置仍算未满足（严格按 §4.3）
  const r3 = schedule(
    [q('q1', { risk: 0, options: [{ id: 'a', label: '甲', recommended: true }] }), q('q2', { dependsOn: 'q1' })],
    { decisions: [], batch: 8 },
  )
  assert.deepEqual(r3.autoAnswered, [{ qid: 'q1', optionId: 'a', label: '甲' }])
  assert.deepEqual(r3.toAsk, [])
  assert.deepEqual(r3.deferred, [{ qid: 'q2', reason: 'dependsOn' }])
})

test('risk 0：recommended 自动作答；无 recommended → INVALID_ARGUMENT', () => {
  const r = schedule([q('q1', { risk: 0, options: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙', recommended: true }] })])
  assert.deepEqual(r.autoAnswered, [{ qid: 'q1', optionId: 'b', label: '乙' }])
  assert.deepEqual(r.toAsk, [])
  assert.throws(
    () => schedule([q('q1', { risk: 0 })]),
    (e) => e instanceof PluginError && e.code === 'INVALID_ARGUMENT' &&
      e.details.some((v) => v.rule === 'recommendedRequired'),
  )
})

test('排序：risk 降序（缺省视为 1）→ 选项数降序 → qid 数字升序（q2 < q10）', () => {
  const questions = [
    q('q10', { risk: 1, options: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }, { id: 'c', label: '丙' }] }),
    q('q2', { risk: 1, options: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }, { id: 'c', label: '丙' }] }),
    q('q3', { risk: 2 }),
    q('q4', { risk: 1 }),
    q('q5', { risk: 1, options: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }, { id: 'c', label: '丙' }, { id: 'd', label: '丁' }] }),
  ]
  const r = schedule(questions, { batch: 8 })
  assert.deepEqual(r.toAsk.map((x) => x.qid), ['q3', 'q5', 'q2', 'q10', 'q4'])
})

test('batch 拆分：前 batch 进 toAsk，其余 deferred(reason=batch)', () => {
  const questions = [q('q1'), q('q2'), q('q3'), q('q4')]
  const r = schedule(questions, { batch: 2 })
  assert.deepEqual(r.toAsk.map((x) => x.qid), ['q1', 'q2'])
  assert.deepEqual(r.deferred, [
    { qid: 'q3', reason: 'batch' },
    { qid: 'q4', reason: 'batch' },
  ])
  const rAll = schedule(questions, { batch: 8 })
  assert.deepEqual(rAll.deferred, [])
})
