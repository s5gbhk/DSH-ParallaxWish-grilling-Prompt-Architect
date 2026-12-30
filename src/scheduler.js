import { PluginError } from './errors.js'

function qidNumber(qid) {
  const n = Number(String(qid ?? '').slice(1))
  return Number.isFinite(n) ? n : 0
}

// TOOL-SCHEMA §4.3 batch 调度：
// 1 dependsOn 未满足（前置 qid 无 decision）→ deferred('dependsOn')；
// 2 risk 0 不问，以 recommended 项直接作答（无推荐项 → INVALID_ARGUMENT）；
// 3 排序 risk 降序（缺省视为 1）→ 选项数（信息熵）降序 → qid 升序（按数字比较，q2 < q10）；
// 4 取前 batch 题 → toAsk，其余 → deferred('batch')。
export function schedule(questions, { decisions = [], batch = 1 } = {}) {
  const answered = new Set(
    (Array.isArray(decisions) ? decisions : []).map((d) => d?.qid).filter((x) => typeof x === 'string'),
  )
  const deferred = []
  const autoAnswered = []
  const askable = []
  for (const q of Array.isArray(questions) ? questions : []) {
    if (q?.dependsOn && !answered.has(q.dependsOn)) {
      deferred.push({ qid: q.qid, reason: 'dependsOn' })
      continue
    }
    if (q?.risk === 0) {
      const recommended = (Array.isArray(q.options) ? q.options : []).find((o) => o?.recommended === true)
      if (!recommended) {
        throw new PluginError('INVALID_ARGUMENT', `risk 0 的题 ${String(q.qid)} 缺少 recommended 项`, [
          { path: `questions[qid=${String(q.qid)}]`, rule: 'recommendedRequired' },
        ])
      }
      autoAnswered.push({ qid: q.qid, optionId: recommended.id, label: recommended.label })
      continue
    }
    askable.push(q)
  }
  askable.sort((a, b) => {
    const riskA = a?.risk ?? 1
    const riskB = b?.risk ?? 1
    if (riskA !== riskB) return riskB - riskA
    const optsA = Array.isArray(a?.options) ? a.options.length : 0
    const optsB = Array.isArray(b?.options) ? b.options.length : 0
    if (optsA !== optsB) return optsB - optsA
    return qidNumber(a?.qid) - qidNumber(b?.qid)
  })
  const limit = Math.max(0, Math.min(batch, askable.length))
  const toAsk = askable.slice(0, limit)
  for (const q of askable.slice(limit)) deferred.push({ qid: q.qid, reason: 'batch' })
  return { toAsk, autoAnswered, deferred }
}
