import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  FIVE_PARTS,
  SIX_DIMENSIONS,
  inspectPromptDelivery,
  validatePromptDelivery,
} from '../../src/prompt-contract.js'

const here = dirname(fileURLToPath(import.meta.url))
const fixtureDir = join(here, '..', 'fixtures', 'prompt-delivery')

function fixture(name) {
  return readFileSync(join(fixtureDir, name), 'utf8')
}

function rulesOf(result, rule) {
  return result.issues.filter((issue) => issue.rule === rule)
}

// 生成一份规则意义上完整合规的优化交付；替换任一参数即可触发对应规则。
function makeOptimizeDoc({ original = '帮我正式点。', optimized = '保留原意，输出改写全文与三处主要调整。', evalNote = '预期评估，未实测。' } = {}) {
  return [
    '# 优化交付',
    '',
    '## 1、原始提示词',
    '',
    '```text',
    original,
    '```',
    '',
    '## 2、优化后的提示词',
    '',
    '```text',
    optimized,
    '```',
    '',
    '## 3、优化前后对比',
    '',
    '| 编号 | 对比项目 | 变动类型 | 优化前 | 优化后 |',
    '|---|---|---|---|---|',
    '| 1 | 输出结构 | [新增] | 原文无此项 | 另列三处调整 |',
    '',
    '## 4、修改说明',
    '',
    '- 新增输出结构要求。',
    '',
    '## 5、优化效果评估',
    '',
    evalNote,
    '',
    '| 维度 | 优化前 | 优化后 | 依据 |',
    '|---|---|---|---|',
    '| 目标明确程度 | 弱 | 强 | 改动 1 |',
    '| 指令完整程度 | 弱 | 强 | 改动 1 |',
    '| 歧义与冲突 | 中 | 强 | 改动 1 |',
    '| 输出可控程度 | 弱 | 强 | 改动 1 |',
    '| 执行可行性 | 中 | 强 | 全文 |',
    '| 目标 AI 适配程度 | 中 | 强 | 全文 |',
  ].join('\n')
}

test('导出常量与规格一致', () => {
  assert.deepEqual(FIVE_PARTS, ['原始提示词', '优化后的提示词', '优化前后对比', '修改说明', '优化效果评估'])
  assert.deepEqual(SIX_DIMENSIONS, ['目标明确程度', '指令完整程度', '歧义与冲突', '输出可控程度', '执行可行性', '目标 AI 适配程度'])
})

test('返回结构固定：inspect 为任务书签名的超集，issue 只含 rule/message/severity', () => {
  const r = inspectPromptDelivery('text')
  assert.deepEqual(Object.keys(r).sort(), ['dimensions', 'hasExpectedEvalNotice', 'issues', 'kind', 'measuredClaim', 'orderOk', 'parts'])
  assert.deepEqual(Object.keys(r.parts), FIVE_PARTS)
  assert.deepEqual(Object.keys(r.parts['原始提示词']).sort(), ['index', 'present'])
  for (const issue of r.issues) {
    assert.deepEqual(Object.keys(issue).sort(), ['message', 'rule', 'severity'])
  }
  const v = validatePromptDelivery('text')
  assert.deepEqual(Object.keys(v).sort(), ['issues', 'kind', 'ok'])
})

test('合规优化交付夹具：零问题', () => {
  const md = fixture('valid-optimize.md')
  const r = inspectPromptDelivery(md)
  assert.equal(r.kind, 'optimize-delivery')
  assert.equal(r.orderOk, true)
  assert.deepEqual(r.dimensions.map((d) => d.name), SIX_DIMENSIONS)
  assert.ok(r.dimensions.every((d) => d.present))
  assert.equal(r.hasExpectedEvalNotice, true)
  assert.equal(r.measuredClaim, false)
  assert.deepEqual(r.issues, [])
  assert.ok(FIVE_PARTS.every((n) => r.parts[n].present))
  assert.equal(validatePromptDelivery(md, { expect: 'optimize-delivery' }).ok, true)
})

test('缺两个维度行夹具：MISSING_DIMENSION 两条', () => {
  const md = fixture('missing-dimension.md')
  const r = inspectPromptDelivery(md)
  assert.equal(r.kind, 'optimize-delivery')
  const missing = rulesOf(r, 'MISSING_DIMENSION')
  assert.deepEqual(missing.map((i) => i.message), ['缺少维度行「执行可行性」', '缺少维度行「目标 AI 适配程度」'])
  assert.ok(missing.every((i) => i.severity === 'error'))
  assert.deepEqual(r.issues, missing)
  assert.equal(validatePromptDelivery(md).ok, false)
})

test('疑似凭据夹具：SECRET_LIKE 只报行号且不回显', () => {
  const md = fixture('secret-leak.md')
  const r = inspectPromptDelivery(md)
  assert.equal(r.kind, 'optimize-delivery')
  assert.equal(r.issues.length, 1)
  const hits = rulesOf(r, 'SECRET_LIKE')
  assert.equal(hits.length, 1)
  assert.equal(hits[0].severity, 'error')
  const lineNo = md.split(/\r\n|\r|\n/).findIndex((l) => l.includes('sk-AAAA')) + 1
  assert.ok(hits[0].message.includes(`第 ${lineNo} 行`))
  assert.equal(hits[0].message.includes('sk-AAAA'), false)
  assert.equal(validatePromptDelivery(md).ok, false)
})

test('省略正文夹具：ELLIPSIS_IN_PROMPT 一条', () => {
  const md = fixture('ellipsis-in-prompt.md')
  const r = inspectPromptDelivery(md)
  assert.equal(r.kind, 'optimize-delivery')
  assert.equal(rulesOf(r, 'ELLIPSIS_IN_PROMPT').length, 1)
  assert.equal(r.issues.length, 1)
  assert.equal(validatePromptDelivery(md).ok, false)
})

test('新写提示词夹具：单代码块、零问题', () => {
  const md = fixture('new-prompt.md')
  const r = inspectPromptDelivery(md)
  assert.equal(r.kind, 'new-prompt')
  assert.deepEqual(r.issues, [])
  assert.equal(validatePromptDelivery(md, { expect: 'new-prompt' }).ok, true)
})

test('只审查夹具：review 且不含原始提示词部分', () => {
  const md = fixture('review-only.md')
  const r = inspectPromptDelivery(md)
  assert.equal(r.kind, 'review')
  assert.deepEqual(r.issues, [])
  assert.ok(FIVE_PARTS.every((n) => !r.parts[n].present))
  assert.equal(validatePromptDelivery(md, { expect: 'review' }).ok, true)
})

test('KIND_MISMATCH：expect 与实际类型不符报 error，auto 不报', () => {
  const md = fixture('new-prompt.md')
  const v = validatePromptDelivery(md, { expect: 'optimize-delivery' })
  assert.equal(v.ok, false)
  assert.equal(v.kind, 'new-prompt')
  const mismatch = rulesOf(v, 'KIND_MISMATCH')
  assert.equal(mismatch.length, 1)
  assert.equal(mismatch[0].severity, 'error')
  assert.equal(rulesOf(validatePromptDelivery(md), 'KIND_MISMATCH').length, 0)
})

test('PART_ORDER：五部分齐全但顺序错（正/反）', () => {
  const misordered = [
    '# 优化交付',
    '',
    '## 1、原始提示词',
    '',
    '原文：帮我正式点。',
    '',
    '## 4、修改说明',
    '',
    '- 新增输出结构要求。',
    '',
    '## 2、优化后的提示词',
    '',
    '完整新版：你是商务邮件编辑，保留原意并输出全文与三处调整。',
    '',
    '## 3、优化前后对比',
    '',
    '| 编号 | 对比项目 | 变动类型 | 优化前 | 优化后 |',
    '|---|---|---|---|---|',
    '| 1 | 输出结构 | [新增] | 原文无此项 | 另列三处调整 |',
    '',
    '## 5、优化效果评估',
    '',
    '预期评估，未实测。',
    '',
    '| 维度 | 优化前 | 优化后 | 依据 |',
    '|---|---|---|---|',
    '| 目标明确程度 | 弱 | 强 | 改动 1 |',
    '| 指令完整程度 | 弱 | 强 | 改动 1 |',
    '| 歧义与冲突 | 中 | 强 | 改动 1 |',
    '| 输出可控程度 | 弱 | 强 | 改动 1 |',
    '| 执行可行性 | 中 | 强 | 全文 |',
    '| 目标 AI 适配程度 | 中 | 强 | 全文 |',
  ].join('\n')
  const r = inspectPromptDelivery(misordered)
  assert.equal(r.orderOk, false)
  assert.deepEqual(r.issues.map((i) => i.rule), ['PART_ORDER'])
  assert.equal(rulesOf(r, 'PART_ORDER')[0].severity, 'error')
  const okDoc = inspectPromptDelivery(makeOptimizeDoc())
  assert.equal(okDoc.orderOk, true)
  assert.deepEqual(okDoc.issues, [])
})

test('MEASURED_WITHOUT_CONDITIONS：声称实测但无条件词（正/反）', () => {
  const bad = inspectPromptDelivery(makeOptimizeDoc({ evalNote: '实测：两次输出对比后改写稿可用。' }))
  assert.equal(bad.measuredClaim, true)
  assert.deepEqual(rulesOf(bad, 'MEASURED_WITHOUT_CONDITIONS').length, 1)
  assert.equal(rulesOf(bad, 'MEASURED_WITHOUT_CONDITIONS')[0].severity, 'error')
  assert.equal(rulesOf(bad, 'NO_EVAL_NOTICE').length, 0)
  assert.deepEqual(bad.issues.map((i) => i.rule), ['MEASURED_WITHOUT_CONDITIONS'])
  const good = inspectPromptDelivery(makeOptimizeDoc({ evalNote: '实测：两次输出一致（相同模型与设置，独立会话）。' }))
  assert.deepEqual(good.issues, [])
})

test('NO_EVAL_NOTICE：未标预期评估且无实测证据（warn 不判失败）', () => {
  const doc = makeOptimizeDoc({ evalNote: '按六维判断如下。' })
  const r = inspectPromptDelivery(doc)
  const warns = rulesOf(r, 'NO_EVAL_NOTICE')
  assert.equal(warns.length, 1)
  assert.equal(warns[0].severity, 'warn')
  assert.deepEqual(r.issues.map((i) => i.rule), ['NO_EVAL_NOTICE'])
  const v = validatePromptDelivery(doc)
  assert.equal(v.ok, true)
  assert.equal(rulesOf(v, 'NO_EVAL_NOTICE').length, 1)
})

test('ELLIPSIS_IN_PROMPT：三种省略形态命中、边界形态不命中', () => {
  const fired = (optimized) => rulesOf(inspectPromptDelivery(makeOptimizeDoc({ optimized })), 'ELLIPSIS_IN_PROMPT').length
  assert.equal(fired('输出格式与异常处理其余同上。'), 1)
  assert.equal(fired('前两步见上，……后续同理……'), 1)
  assert.equal(fired('......'), 1)
  assert.equal(fired('第一步。第二步。第三步。'), 0)
  assert.equal(fired('详见第 3 节说明……'), 0)
  assert.equal(fired('等三点即可...'), 0)
})

test('SECRET_LIKE：五种凭据样式各自命中且 message 不回显', () => {
  const cases = [
    ['sk-', 'A'.repeat(16) + 'B'.repeat(16)],
    ['AKIA', 'ABCDEFGHIJKLMNOP'],
    ['ghp_', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'],
    ['Authorization: Bearer ', 'abcdefghijklmnopqrstuvwxyz'],
    ['password: ', 'hunter2secret'],
  ]
  for (const [prefix, tail] of cases) {
    const r = inspectPromptDelivery(`机密配置如下：\n${prefix}${tail}\n以上请勿外传。`)
    const hits = rulesOf(r, 'SECRET_LIKE')
    assert.equal(hits.length, 1, `应命中样式：${prefix}`)
    assert.equal(hits[0].severity, 'error')
    assert.ok(hits[0].message.includes('第 2 行'))
    assert.equal(hits[0].message.includes(tail), false)
    assert.equal(hits[0].message.includes(prefix.trim()), false)
  }
})

test('SECRET_LIKE：长度不足的样本不命中', () => {
  assert.equal(rulesOf(inspectPromptDelivery('sk-' + 'A'.repeat(15)), 'SECRET_LIKE').length, 0)
  assert.equal(rulesOf(inspectPromptDelivery('password: abc'), 'SECRET_LIKE').length, 0)
})

test('NEW_PROMPT_BLOCK_COUNT：0 个或多个代码块的新写交付报错', () => {
  const none = inspectPromptDelivery('你是邮件润色助手：保留原意，输出全文与调整清单。')
  assert.equal(none.kind, 'unknown')
  const hits0 = rulesOf(none, 'NEW_PROMPT_BLOCK_COUNT')
  assert.equal(hits0.length, 1)
  assert.ok(hits0[0].message.includes('实际 0 个'))
  const two = inspectPromptDelivery([
    '下面是可复制的提示词：',
    '',
    '```text',
    '你是会议纪要助手：输出结论、待办、待确认三节。',
    '```',
    '',
    '示例输出：',
    '',
    '```text',
    '结论：无',
    '```',
  ].join('\n'))
  const hits2 = rulesOf(two, 'NEW_PROMPT_BLOCK_COUNT')
  assert.equal(hits2.length, 1)
  assert.ok(hits2[0].message.includes('实际 2 个'))
  assert.equal(rulesOf(inspectPromptDelivery(fixture('new-prompt.md')), 'NEW_PROMPT_BLOCK_COUNT').length, 0)
})

test('REVIEW_FABRICATES_ORIGINAL：审查稿含原始提示词部分（正/反）', () => {
  const bad = inspectPromptDelivery([
    '**原始提示词**',
    '帮我正式点。',
    '',
    '主要问题：没有约定输出格式。',
    '影响：无法核对验收。',
    '改法：先全文后调整清单。',
    '建议：补充完成条件。',
  ].join('\n'))
  assert.equal(bad.kind, 'review')
  const warns = rulesOf(bad, 'REVIEW_FABRICATES_ORIGINAL')
  assert.equal(warns.length, 1)
  assert.equal(warns[0].severity, 'warn')
  assert.deepEqual(bad.issues.map((i) => i.rule), ['REVIEW_FABRICATES_ORIGINAL'])
  assert.equal(rulesOf(inspectPromptDelivery(fixture('review-only.md')), 'REVIEW_FABRICATES_ORIGINAL').length, 0)
})

test('维度行匹配：** 包裹与多余空白可容忍', () => {
  const r = inspectPromptDelivery([
    '**原始提示词**',
    '帮我正式点。',
    '**优化后的提示词**',
    '保留原意，输出全文。',
    '**优化前后对比**',
    '见下。',
    '**修改说明**',
    '新增输出结构。',
    '**优化效果评估**',
    '预期评估，未实测。',
    '',
    '| 维度 | 优化前 | 优化后 |',
    '|---|---|---|',
    '| **目标明确程度** | 弱 | 强 |',
    '|  指令完整程度  | 弱 | 强 |',
    '| 歧义与冲突 | 中 | 强 |',
    '| 输出可控程度 | 弱 | 强 |',
    '| 执行可行性 | 中 | 强 |',
    '| 目标 AI 适配程度 | 中 | 强 |',
  ].join('\n'))
  assert.equal(r.kind, 'optimize-delivery')
  assert.ok(r.dimensions.every((d) => d.present))
  assert.deepEqual(r.issues, [])
})

test('维度搜索范围：评估部分之前的同名表格首列不计入', () => {
  const trap = [
    '# 优化交付',
    '',
    '## 1、原始提示词',
    '',
    '帮我正式点。',
    '',
    '## 2、优化后的提示词',
    '',
    '保留原意，输出全文。',
    '',
    '## 3、优化前后对比',
    '',
    '| 编号 | 对比项目 | 变动类型 | 优化前 | 优化后 |',
    '|---|---|---|---|---|',
    '| 歧义与冲突 | 表述 | [修改] | 模糊 | 明确 |',
    '| 执行可行性 | 范围 | [修改] | 未定 | 已定 |',
    '',
    '## 4、修改说明',
    '',
    '- 明确表述与范围。',
    '',
    '## 5、优化效果评估',
    '',
    '预期评估，未实测。',
    '',
    '| 维度 | 优化前 | 优化后 | 依据 |',
    '|---|---|---|---|',
    '| 目标明确程度 | 弱 | 强 | 改动 1 |',
    '| 指令完整程度 | 弱 | 强 | 改动 1 |',
    '| 输出可控程度 | 弱 | 强 | 改动 1 |',
    '| 目标 AI 适配程度 | 中 | 强 | 全文 |',
  ].join('\n')
  const r = inspectPromptDelivery(trap)
  const missing = rulesOf(r, 'MISSING_DIMENSION')
  assert.deepEqual(missing.map((i) => i.message), ['缺少维度行「歧义与冲突」', '缺少维度行「执行可行性」'])
  assert.deepEqual(r.issues.map((i) => i.rule), ['MISSING_DIMENSION', 'MISSING_DIMENSION'])
})

test('维度搜索回退：无优化效果评估部分时全文查找', () => {
  const noEval = [
    '# 优化交付',
    '',
    '## 1、原始提示词',
    '',
    '帮我正式点。',
    '',
    '## 2、优化后的提示词',
    '',
    '保留原意，输出全文。',
    '',
    '## 3、优化前后对比',
    '',
    '| 编号 | 对比项目 | 变动类型 | 优化前 | 优化后 |',
    '|---|---|---|---|---|',
    '| 1 | 输出结构 | [新增] | 原文无此项 | 另列三处调整 |',
    '',
    '## 4、修改说明',
    '',
    '- 新增输出结构。',
    '',
    '## 六维自查',
    '',
    '预期评估，未实测。',
    '',
    '| 维度 | 优化前 | 优化后 | 依据 |',
    '|---|---|---|---|',
    '| 目标明确程度 | 弱 | 强 | 改动 1 |',
    '| 指令完整程度 | 弱 | 强 | 改动 1 |',
    '| 歧义与冲突 | 中 | 强 | 改动 1 |',
    '| 输出可控程度 | 弱 | 强 | 改动 1 |',
    '| 执行可行性 | 中 | 强 | 全文 |',
    '| 目标 AI 适配程度 | 中 | 强 | 全文 |',
  ].join('\n')
  const r = inspectPromptDelivery(noEval)
  assert.ok(r.dimensions.every((d) => d.present))
  assert.deepEqual(r.issues.map((i) => i.rule), ['MISSING_PART'])
  assert.ok(rulesOf(r, 'MISSING_PART')[0].message.includes('优化效果评估'))
})

test('kind 判定边界：3 个部分即优化交付、review 可容忍部分标题、纯文本为 unknown', () => {
  const three = [
    '## 原始提示词',
    '帮我正式点。',
    '## 优化后的提示词',
    '保留原意，输出全文。',
    '## 优化前后对比',
    '仅列真实变化。',
  ].join('\n')
  const threeResult = inspectPromptDelivery(three)
  assert.equal(threeResult.kind, 'optimize-delivery')
  assert.equal(rulesOf(threeResult, 'MISSING_PART').length, 2)
  const mixed = [
    '## 原始提示词',
    '帮我正式点。',
    '## 优化后的提示词',
    '保留原意，输出全文。',
    '',
    '建议补充输出格式；主要问题是没有完成条件。',
  ].join('\n')
  const mixedResult = inspectPromptDelivery(mixed)
  assert.equal(mixedResult.kind, 'review')
  assert.equal(rulesOf(mixedResult, 'REVIEW_FABRICATES_ORIGINAL').length, 1)
  assert.equal(inspectPromptDelivery('今天天气不错，记一句备注。').kind, 'unknown')
})

test('hasExpectedEvalNotice 与 measuredClaim 的判定边界', () => {
  assert.equal(inspectPromptDelivery('预期评估尚未给出。').hasExpectedEvalNotice, false)
  assert.equal(inspectPromptDelivery('本稿未实测。').hasExpectedEvalNotice, false)
  assert.equal(inspectPromptDelivery('预期评估，未实测。').hasExpectedEvalNotice, true)
  assert.equal(inspectPromptDelivery('两次输出放在这里。').measuredClaim, false)
  assert.equal(inspectPromptDelivery('预期评估，未实测；若用户提供两次输出可对照。').measuredClaim, false)
  assert.equal(inspectPromptDelivery('实测：两次输出一致。').measuredClaim, true)
})

test('输入必须是 string，expect 必须在白名单内，否则 TypeError', () => {
  for (const bad of [42, null, undefined, ['x'], {}]) {
    assert.throws(() => inspectPromptDelivery(bad), TypeError)
    assert.throws(() => validatePromptDelivery(bad), TypeError)
  }
  assert.throws(() => validatePromptDelivery('ok', { expect: 'optimize' }), TypeError)
})

test('标题编号与加粗行（含编号）均可识别五部分', () => {
  const numbered = [
    '# 1. 原始提示词',
    '',
    '帮我正式点。',
    '',
    '## 2)优化后的提示词',
    '',
    '保留原意，输出全文。',
    '',
    '### 3、优化前后对比',
    '',
    '仅列真实变化。',
    '',
    '#### 4. 修改说明',
    '',
    '- 新增输出结构。',
    '',
    '##### 5、优化效果评估',
    '',
    '预期评估，未实测。',
    '',
    '| 维度 | 优化前 | 优化后 |',
    '|---|---|---|',
    '| 目标明确程度 | 弱 | 强 |',
    '| 指令完整程度 | 弱 | 强 |',
    '| 歧义与冲突 | 中 | 强 |',
    '| 输出可控程度 | 弱 | 强 |',
    '| 执行可行性 | 中 | 强 |',
    '| 目标 AI 适配程度 | 中 | 强 |',
  ].join('\n')
  const r1 = inspectPromptDelivery(numbered)
  assert.equal(r1.kind, 'optimize-delivery')
  assert.ok(FIVE_PARTS.every((n) => r1.parts[n].present))
  assert.deepEqual(r1.issues, [])
  const boldNumbered = inspectPromptDelivery([
    '**1、原始提示词**',
    '帮我正式点。',
    '**2. 优化后的提示词**',
    '保留原意，输出全文。',
    '**3) 优化前后对比**',
    '仅列真实变化。',
    '**4、修改说明**',
    '- 新增输出结构。',
    '**5、优化效果评估**',
    '预期评估，未实测。',
    '',
    '| 维度 | 优化前 | 优化后 |',
    '|---|---|---|',
    '| 目标明确程度 | 弱 | 强 |',
    '| 指令完整程度 | 弱 | 强 |',
    '| 歧义与冲突 | 中 | 强 |',
    '| 输出可控程度 | 弱 | 强 |',
    '| 执行可行性 | 中 | 强 |',
    '| 目标 AI 适配程度 | 中 | 强 |',
  ].join('\n'))
  assert.equal(boldNumbered.kind, 'optimize-delivery')
  assert.deepEqual(boldNumbered.issues, [])
})

test('parts.index 记录各部分首次出现的行索引且按文档顺序递增', () => {
  const r = inspectPromptDelivery(makeOptimizeDoc())
  const indexes = FIVE_PARTS.map((n) => r.parts[n].index)
  assert.equal(indexes[0], 2)
  assert.ok(indexes.every((v, i) => i === 0 || v > indexes[i - 1]))
  for (const name of FIVE_PARTS) {
    assert.equal(r.parts[name].present, true)
  }
})
