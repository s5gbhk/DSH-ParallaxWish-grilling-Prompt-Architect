import { PluginError } from './errors.js'

// 一次 execute 只取一份快照（TOOL-SCHEMA §6）；snapshotEvents() 已废弃，不得新调用。
export async function readSnapshot(session) {
  if (!session || typeof session.readEvents !== 'function') {
    throw new PluginError('STALE_ANCHOR', 'session log unavailable')
  }
  try {
    return await session.readEvents()
  } catch {
    throw new PluginError('STALE_ANCHOR', 'session log unavailable')
  }
}

// 从末尾向前找最新一条真实用户消息；排除 user-question-reply、goal 续轮、agent.inject 合成等
// 一切 source.kind !== 'user'。旧版宿主的负载在 e.payload，新版在 e.data。
export function latestUserMessage(events) {
  const list = Array.isArray(events) ? events : []
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i]
    if (e?.type !== 'user/message') continue
    const data = e.data ?? e.payload
    const kind = data?.source?.kind ?? 'user'
    if (kind !== 'user') continue
    // messageId must be a real string: it is echoed into tool output, and an undefined
    // member would make the whole result non-lossless (host: INVALID_TOOL_OUTPUT).
    if (typeof data?.id !== 'string' || data.id === '') return null
    return { id: data.id, seq: e.seq, data }
  }
  return null
}

export function turnBoundaryOf(agents, session) {
  const fn = agents?.turnBoundaryOf
  if (typeof fn !== 'function') return null
  return fn.call(agents, session) ?? null
}

function openTurnStartSeqOf(boundary) {
  const seq = boundary?.openTurnStartSeq
  return typeof seq === 'number' && Number.isFinite(seq) ? seq : null
}

// boundary 缺失 / openTurnStartSeq 非数值或 null / 无用户消息 / seq 早于开放轮次起点 → null
// （调用方把 null 转为 STALE_ANCHOR，不写入）。
export function anchorOf(events, boundary) {
  const startSeq = openTurnStartSeqOf(boundary)
  if (startSeq === null) return null
  const msg = latestUserMessage(events)
  if (!msg || typeof msg.seq !== 'number' || typeof msg.id !== 'string' || msg.id === '') return null
  if (msg.seq < startSeq) return null
  return { kind: 'text_fallback', messageId: msg.id, seq: msg.seq, turn: boundary.lastTurn ?? null }
}

export function isCurrentTurn(seq, boundary) {
  const startSeq = openTurnStartSeqOf(boundary)
  if (startSeq === null) return false
  return typeof seq === 'number' && seq >= startSeq
}
