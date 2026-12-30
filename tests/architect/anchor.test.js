import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  readSnapshot,
  latestUserMessage,
  turnBoundaryOf,
  anchorOf,
  isCurrentTurn,
} from '../../src/anchor.js'
import { PluginError } from '../../src/errors.js'

function userEvent(seq, extra = {}) {
  return { type: 'user/message', seq, data: { id: `m${seq}`, source: { kind: 'user' }, text: '消息', ...extra } }
}

test('readSnapshot：透传 session.readEvents() 结果', async () => {
  const events = [userEvent(1)]
  const session = { readEvents: async () => events }
  assert.deepEqual(await readSnapshot(session), events)
})

test('readSnapshot：session 缺失 / readEvents 非函数 / 抛错 → STALE_ANCHOR', async () => {
  await assert.rejects(readSnapshot(null), (e) => e instanceof PluginError && e.code === 'STALE_ANCHOR' && e.message === 'session log unavailable')
  await assert.rejects(readSnapshot({}), (e) => e.code === 'STALE_ANCHOR')
  await assert.rejects(readSnapshot({ readEvents: 42 }), (e) => e.code === 'STALE_ANCHOR')
  await assert.rejects(
    readSnapshot({ readEvents: async () => { throw new Error('boom') } }),
    (e) => e.code === 'STALE_ANCHOR',
  )
})

test('latestUserMessage：取最后一条真实用户消息，排除合成来源', () => {
  const events = [
    userEvent(1),
    { type: 'user/message', seq: 2, data: { id: 'm2', source: { kind: 'agent', name: 'x' } } },
    { type: 'user/message', seq: 3, payload: { id: 'm3', source: { kind: 'user' } } },
    { type: 'other', seq: 4, data: { id: 'm4' } },
    userEvent(5, { source: { kind: 'user-question-reply' } }),
    { type: 'user/message', seq: 6, payload: { id: 'm6' } },
  ]
  const msg = latestUserMessage(events)
  assert.equal(msg.seq, 6)
  assert.equal(msg.id, 'm6')
  assert.deepEqual(msg.data, { id: 'm6' })
  // 去掉最后一条后回退到 seq=3（旧版 payload 负载）
  const msg2 = latestUserMessage(events.slice(0, -1))
  assert.equal(msg2.seq, 3)
  assert.equal(msg2.id, 'm3')
  // 无任何真实用户消息 → null
  assert.equal(latestUserMessage([{ type: 'user/message', seq: 1, data: { source: { kind: 'agent' } } }]), null)
  assert.equal(latestUserMessage([]), null)
  assert.equal(latestUserMessage(undefined), null)
})

test('anchorOf：当前轮 → text_fallback；过期 / 无边界 / 无消息 → null', () => {
  const boundary = { openTurnStartSeq: 5, lastTurn: 3 }
  const ok = anchorOf([userEvent(7)], boundary)
  assert.deepEqual(ok, { kind: 'text_fallback', messageId: 'm7', seq: 7, turn: 3 })

  // seq 早于开放轮次起点 → null（过期）
  assert.equal(anchorOf([userEvent(4)], boundary), null)
  // 无用户消息 → null
  assert.equal(anchorOf([], boundary), null)
  // msg.seq 非 number → null
  assert.equal(anchorOf([{ type: 'user/message', seq: 'x', data: { id: 'mx' } }], boundary), null)
  // boundary 缺失 / openTurnStartSeq 缺失或非 number → null
  assert.equal(anchorOf([userEvent(7)], null), null)
  assert.equal(anchorOf([userEvent(7)], {}), null)
  assert.equal(anchorOf([userEvent(7)], { openTurnStartSeq: null, lastTurn: 1 }), null)
  assert.equal(anchorOf([userEvent(7)], { openTurnStartSeq: '5' }), null)
  // lastTurn 缺失 → turn null；seq === startSeq 算当前轮
  assert.deepEqual(anchorOf([userEvent(5)], { openTurnStartSeq: 5 }), {
    kind: 'text_fallback',
    messageId: 'm5',
    seq: 5,
    turn: null,
  })
})

test('isCurrentTurn：布尔判定与边界条件', () => {
  assert.equal(isCurrentTurn(5, { openTurnStartSeq: 5 }), true)
  assert.equal(isCurrentTurn(9, { openTurnStartSeq: 5 }), true)
  assert.equal(isCurrentTurn(4, { openTurnStartSeq: 5 }), false)
  assert.equal(isCurrentTurn(9, null), false)
  assert.equal(isCurrentTurn(9, {}), false)
  assert.equal(isCurrentTurn('9', { openTurnStartSeq: 5 }), false)
  assert.equal(isCurrentTurn(null, { openTurnStartSeq: 5 }), false)
})

test('turnBoundaryOf：缺 agents / 非函数 → null；正常返回宿主结果', () => {
  assert.equal(turnBoundaryOf(null, 's'), null)
  assert.equal(turnBoundaryOf({}, 's'), null)
  assert.equal(turnBoundaryOf({ turnBoundaryOf: () => undefined }, 's'), null)
  assert.deepEqual(turnBoundaryOf({ turnBoundaryOf: () => ({ openTurnStartSeq: 1 }) }, 's'), { openTurnStartSeq: 1 })
})
