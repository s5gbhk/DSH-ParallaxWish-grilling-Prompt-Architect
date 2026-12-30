import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  validateAskArgs,
  validateStateArgs,
  validateRoundSubitems,
  validateTextDecision,
  stripModelOnly,
  LIMITS,
  STRIPPED_KEYS,
  RESERVED_LABEL_PREFIXES,
} from '../../src/validate.js'
import { PluginError } from '../../src/errors.js'

function q(overrides = {}) {
  return {
    qid: 'q1',
    topic: '主题',
    title: '标题',
    question: '问题？',
    options: [{ id: 'a', label: '甲' }],
    ...overrides,
  }
}

function expectViolations(fn, check) {
  assert.throws(fn, (e) => {
    assert.ok(e instanceof PluginError)
    assert.equal(e.code, 'INVALID_ARGUMENT')
    assert.ok(Array.isArray(e.details) && e.details.length > 0)
    check(e.details)
    return true
  })
}

test('stripModelOnly：剥离全部 STRIPPED_KEYS（含嵌套），其余保留', () => {
  assert.deepEqual([...STRIPPED_KEYS].sort(), ['anchor', 'asOf', 'confirmEpoch', 'confirmed', 'rev', 'source', 'supersedes'])
  const out = stripModelOnly({
    taskId: 't',
    anchor: '锚点',
    confirmed: true,
    asOf: 'x',
    source: 'y',
    confirmEpoch: 2,
    rev: 1,
    supersedes: 'q0',
    questions: [{ qid: 'q1', source: 'z', options: [{ id: 'a', label: '甲', anchor: 'b' }] }],
  })
  assert.deepEqual(out, {
    taskId: 't',
    questions: [{ qid: 'q1', options: [{ id: 'a', label: '甲' }] }],
  })
})

test('validateAskArgs：合法入参 → 规范化（默认 batch=1、multiSelect 默认 false、去未知键）', () => {
  const out = validateAskArgs({ taskId: 't', questions: [{ ...q({ unknown: 1, options: [{ id: 'a', label: '甲', description: '说明', recommended: true }] }) }] }, { defaultBatch: 1 })
  assert.deepEqual(out, {
    taskId: 't',
    purpose: 'elicit',
    batch: 1,
    questions: [{
      qid: 'q1',
      topic: '主题',
      title: '标题',
      question: '问题？',
      options: [{ id: 'a', label: '甲', description: '说明', recommended: true }],
      multiSelect: false,
    }],
  })
})

test('validateAskArgs：顶层未知键 → additionalProperty；purpose/batch/questions 各违规规则', () => {
  expectViolations(
    () => validateAskArgs({ taskId: 't', questions: [q()], extra: 1 }),
    (d) => assert.ok(d.some((v) => v.path === 'extra' && v.rule === 'additionalProperty')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q()], purpose: 'other' }),
    (d) => assert.ok(d.some((v) => v.path === 'purpose' && v.rule === 'enum')),
  )
  expectViolations(() => validateAskArgs({ questions: [q()], batch: 0 }), (d) =>
    assert.ok(d.some((v) => v.path === 'batch' && v.rule === 'range')),
  )
  expectViolations(() => validateAskArgs({ questions: [q()], batch: 1.5 }), (d) =>
    assert.ok(d.some((v) => v.path === 'batch' && v.rule === 'range')),
  )
  expectViolations(() => validateAskArgs({ questions: [q()], batch: 9 }), (d) =>
    assert.ok(d.some((v) => v.path === 'batch' && v.rule === 'range')),
  )
  expectViolations(() => validateAskArgs({ questions: [q()], batch: 2 }), (d) =>
    assert.ok(d.some((v) => v.path === 'batch' && v.rule === 'batchTooLarge')),
  )
  expectViolations(() => validateAskArgs({ questions: [] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions' && v.rule === 'minItems')),
  )
  expectViolations(
    () => validateAskArgs({ questions: Array.from({ length: 9 }, (_, i) => q({ qid: `q${i + 1}` })) }),
    (d) => assert.ok(d.some((v) => v.path === 'questions' && v.rule === 'maxItems')),
  )
})

test('validateAskArgs：qid / topic / title / question 逐条规则', () => {
  expectViolations(() => validateAskArgs({ questions: [q({ qid: 'x1' })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].qid' && v.rule === 'pattern')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ qid: 'q0' })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].qid' && v.rule === 'pattern')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q(), q()] }),
    (d) => assert.ok(d.some((v) => v.path === 'questions[1].qid' && v.rule === 'unique')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ topic: '' })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].topic' && v.rule === 'minLength')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ topic: '长'.repeat(81) })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].topic' && v.rule === 'maxLength')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ title: '长'.repeat(141) })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].title' && v.rule === 'maxLength')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ question: '长'.repeat(2001) })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].question' && v.rule === 'maxLength')),
  )
  expectViolations(() => validateAskArgs({ questions: [{ qid: 'q1' }] }), (d) => {
    assert.ok(d.some((v) => v.path === 'questions[0].topic' && v.rule === 'required'))
    assert.ok(d.some((v) => v.path === 'questions[0].title' && v.rule === 'required'))
    assert.ok(d.some((v) => v.path === 'questions[0].question' && v.rule === 'required'))
  })
})

test('validateAskArgs：caseId 保留字 / 长度；options 数量与 id/label 规则', () => {
  expectViolations(
    () => validateAskArgs({ questions: [q({ caseId: 'consensus-confirm' })] }),
    (d) => assert.ok(d.some((v) => v.path === 'questions[0].caseId' && v.rule === 'reserved')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ caseId: '长'.repeat(81) })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].caseId' && v.rule === 'maxLength')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ options: [] })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].options' && v.rule === 'minItems')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q({ options: Array.from({ length: 6 }, (_, i) => ({ id: `o${i}`, label: `选项${i}` })) })] }),
    (d) => assert.ok(d.some((v) => v.path === 'questions[0].options' && v.rule === 'maxItems')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ options: [{ id: 'Bad', label: '甲' }] })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].options[0].id' && v.rule === 'pattern')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q({ options: [{ id: 'a', label: '甲' }, { id: 'a', label: '乙' }] })] }),
    (d) => assert.ok(d.some((v) => v.path === 'questions[0].options[1].id' && v.rule === 'unique')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q({ options: [{ id: 'a', label: '同' }, { id: 'b', label: '同' }] })] }),
    (d) => assert.ok(d.some((v) => v.path === 'questions[0].options[1].label' && v.rule === 'unique')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ options: [{ id: 'a', label: '' }] })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].options[0].label' && v.rule === 'minLength')),
  )
  expectViolations(() => validateAskArgs({ questions: [q({ options: [{ id: 'a', label: '长'.repeat(81) }] })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].options[0].label' && v.rule === 'maxLength')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q({ options: [{ id: 'a', label: '都不合适，换个方向' }] })] }),
    (d) => assert.ok(d.some((v) => v.path.endsWith('.label') && v.rule === 'reserved')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q({ options: [{ id: 'a', label: '就用它 (Recommended)' }] })] }),
    (d) => assert.ok(d.some((v) => v.path.endsWith('.label') && v.rule === 'reserved')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q({ options: [{ id: 'a', label: '甲', description: '长'.repeat(301) }] })] }),
    (d) => assert.ok(d.some((v) => v.path === 'questions[0].options[0].description' && v.rule === 'maxLength')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q({ options: [{ id: 'a', label: '甲', recommended: 'yes' }] })] }),
    (d) => assert.ok(d.some((v) => v.path === 'questions[0].options[0].recommended' && v.rule === 'type')),
  )
})

test('validateAskArgs：multiSelect / risk / dependsOn / caseId=consensus-confirm 仅 confirm', () => {
  expectViolations(() => validateAskArgs({ questions: [q({ multiSelect: 'yes' })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].multiSelect' && v.rule === 'type')),
  )
  assert.deepEqual(validateAskArgs({ questions: [q({ multiSelect: true, risk: 0 })] }).questions[0], {
    qid: 'q1',
    topic: '主题',
    title: '标题',
    question: '问题？',
    options: [{ id: 'a', label: '甲' }],
    multiSelect: true,
    risk: 0,
  })
  expectViolations(() => validateAskArgs({ questions: [q({ risk: 3 })] }), (d) =>
    assert.ok(d.some((v) => v.path === 'questions[0].risk' && v.rule === 'enum')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q({ qid: 'q1', dependsOn: 'q1' }), q({ qid: 'q2', dependsOn: 'q1' })] }),
    (d) => assert.ok(d.some((v) => v.path === 'questions[0].dependsOn' && v.rule === 'dependency')),
  )
  expectViolations(
    () => validateAskArgs({ questions: [q({ qid: 'q1' }), q({ qid: 'q2', dependsOn: 'q3' }), q({ qid: 'q3' })] }),
    (d) => assert.ok(d.some((v) => v.path === 'questions[1].dependsOn' && v.rule === 'dependency')),
  )
  // 同批更早的 qid 合法；批外 qid 视为已作答引用，交调度层 defer
  const ok = validateAskArgs({ questions: [q({ qid: 'q1' }), q({ qid: 'q2', dependsOn: 'q1' })] })
  assert.equal(ok.questions[1].dependsOn, 'q1')
  const okOutside = validateAskArgs({ questions: [q({ qid: 'q2', dependsOn: 'q7' })] })
  assert.equal(okOutside.questions[0].dependsOn, 'q7')
})

test('validateAskArgs：一次调用多项违规全部列出（不做 fail-fast）', () => {
  expectViolations(
    () => validateAskArgs({
      junk: 1,
      batch: 2,
      questions: [{ qid: 'x', topic: '', title: '长'.repeat(141), question: '', multiSelect: 1, risk: 9 }],
    }),
    (d) => {
      const pairs = d.map((v) => `${v.path}:${v.rule}`)
      assert.ok(pairs.includes('junk:additionalProperty'))
      assert.ok(pairs.includes('batch:batchTooLarge'))
      assert.ok(pairs.includes('questions[0].qid:pattern'))
      assert.ok(pairs.includes('questions[0].topic:minLength'))
      assert.ok(pairs.includes('questions[0].title:maxLength'))
      assert.ok(pairs.includes('questions[0].question:minLength'))
      assert.ok(pairs.includes('questions[0].multiSelect:type'))
      assert.ok(pairs.includes('questions[0].risk:enum'))
      assert.equal(d.length, pairs.length)
      // PluginError message 取首个违规简述
      assert.ok(d.length >= 8)
    },
  )
})

test('validateAskArgs：confirm 卡约束（单题、caseId、固定两选项、无 multiSelect/risk）', () => {
  const confirmQ = q({
    caseId: 'consensus-confirm',
    options: [
      { id: 'revise', label: '还需修改' },
      { id: 'confirm', label: '确认共识' },
    ],
  })
  const out = validateAskArgs({ purpose: 'confirm', questions: [confirmQ] })
  assert.equal(out.purpose, 'confirm')
  assert.equal(out.questions[0].caseId, 'consensus-confirm')

  expectViolations(
    () => validateAskArgs({ purpose: 'confirm', questions: [confirmQ, q({ qid: 'q2', options: [{ id: 'a', label: '乙' }] })] }),
    (d) => assert.ok(d.some((v) => v.rule === 'confirmSingleQuestion')),
  )
  expectViolations(
    () => validateAskArgs({ purpose: 'confirm', questions: [q({ caseId: 'consensus-confirm' })] }),
    (d) => assert.ok(d.some((v) => v.rule === 'confirmOptions')),
  )
  expectViolations(
    () => validateAskArgs({ purpose: 'confirm', questions: [{ ...confirmQ, caseId: 'other' }] }),
    (d) => assert.ok(d.some((v) => v.rule === 'confirmCaseId')),
  )
  expectViolations(
    () => validateAskArgs({ purpose: 'confirm', questions: [{ ...confirmQ, multiSelect: true }] }),
    (d) => assert.ok(d.some((v) => v.rule === 'confirmMultiSelect')),
  )
  expectViolations(
    () => validateAskArgs({ purpose: 'confirm', questions: [{ ...confirmQ, risk: 1 }] }),
    (d) => assert.ok(d.some((v) => v.rule === 'confirmRisk')),
  )
})

test('validateStateArgs：action 白名单与必填项', () => {
  expectViolations(() => validateStateArgs({ action: 'nope' }), (d) =>
    assert.ok(d.some((v) => v.path === 'action' && v.rule === 'enum')),
  )
  expectViolations(() => validateStateArgs({ action: 'start' }), (d) =>
    assert.ok(d.some((v) => v.path === 'title' && v.rule === 'required')),
  )
  expectViolations(() => validateStateArgs({ action: 'record_rule', taskId: 't', id: 'r1' }), (d) =>
    assert.ok(d.some((v) => v.path === 'text' && v.rule === 'required')),
  )
  expectViolations(() => validateStateArgs({ action: 'record_fact', taskId: 't', id: 'f1', claim: 'c' }), (d) =>
    assert.ok(d.some((v) => v.path === 'source' && v.rule === 'required')),
  )
  // list 无必填：直接通过
  assert.deepEqual(validateStateArgs({ action: 'list' }), { action: 'list' })
  assert.deepEqual(validateStateArgs({ action: 'list', taskId: 't' }), { action: 'list', taskId: 't' })
})

test('validateStateArgs：各动作可选/长度/枚举/类型规则', () => {
  expectViolations(() => validateStateArgs({ action: 'set_status', taskId: 't', status: 'bogus' }), (d) =>
    assert.ok(d.some((v) => v.path === 'status' && v.rule === 'enum')),
  )
  assert.deepEqual(validateStateArgs({ action: 'set_status', taskId: 't', status: 'closed' }), {
    action: 'set_status',
    taskId: 't',
    status: 'closed',
  })
  expectViolations(() => validateStateArgs({ action: 'start', title: 't', mode: '长'.repeat(41) }), (d) =>
    assert.ok(d.some((v) => v.path === 'mode' && v.rule === 'maxLength')),
  )
  expectViolations(() => validateStateArgs({ action: 'update_round', taskId: 't' }), (d) =>
    assert.ok(d.some((v) => v.path === '' && v.rule === 'required')),
  )
  expectViolations(() => validateStateArgs({ action: 'update_round', taskId: 't', addRules: [], bumpRound: false }), (d) =>
    assert.ok(d.some((v) => v.path === '' && v.rule === 'required')),
  )
  expectViolations(() => validateStateArgs({ action: 'clear', taskId: 't', confirm: 'yes' }), (d) =>
    assert.ok(d.some((v) => v.path === 'confirm' && v.rule === 'type')),
  )
  // 模型剥离键静默移除；record_fact 的 source 保留
  const fact = validateStateArgs({ action: 'record_fact', taskId: 't', id: 'f1', claim: 'c', source: '文档', anchor: 'a', confirmed: true })
  assert.deepEqual(fact, { action: 'record_fact', taskId: 't', id: 'f1', claim: 'c', source: '文档' })
  expectViolations(() => validateStateArgs({ action: 'start', title: 't', decoy: 1 }), (d) =>
    assert.ok(d.some((v) => v.path === 'decoy' && v.rule === 'additionalProperty')),
  )
  // record_text_decision 必填
  expectViolations(() => validateStateArgs({ action: 'record_text_decision', taskId: 't' }), (d) => {
    assert.ok(d.some((v) => v.path === 'qid' && v.rule === 'required'))
    assert.ok(d.some((v) => v.path === 'topic' && v.rule === 'required'))
  })
})

test('validateRoundSubitems：addRules / addFacts / open / nextFrontier / bumpRound', () => {
  const ok = validateRoundSubitems(
    {
      addRules: [{ id: 'r1', text: '规则' }],
      addFacts: [{ id: 'f1', claim: '断言', source: '来源' }],
      open: [{ qid: 'q3', title: '新开放' }],
      nextFrontier: ['q3'],
      bumpRound: true,
    },
    { open: [{ qid: 'q1', title: '旧' }] },
  )
  assert.deepEqual(ok.nextFrontier, ['q3'])

  expectViolations(
    () => validateRoundSubitems({ addRules: [{ id: 'x1', text: '' }] }),
    (d) => {
      assert.ok(d.some((v) => v.path === 'addRules[0].id' && v.rule === 'pattern'))
      assert.ok(d.some((v) => v.path === 'addRules[0].text' && v.rule === 'minLength'))
    },
  )
  expectViolations(
    () => validateRoundSubitems({ addFacts: [{ id: 'f1', claim: 'c' }] }),
    (d) => assert.ok(d.some((v) => v.path === 'addFacts[0].source' && v.rule === 'required')),
  )
  expectViolations(
    () => validateRoundSubitems({ open: [{ qid: 'q2', title: 'a' }, { qid: 'q2', title: 'b' }] }),
    (d) => assert.ok(d.some((v) => v.path === 'open[1].qid' && v.rule === 'unique')),
  )
  expectViolations(
    () => validateRoundSubitems({ nextFrontier: ['q9'] }, { open: [{ qid: 'q1', title: '旧' }] }),
    (d) => assert.ok(d.some((v) => v.path === 'nextFrontier[0]' && v.rule === 'subset')),
  )
  expectViolations(() => validateRoundSubitems({ bumpRound: 'yes' }), (d) =>
    assert.ok(d.some((v) => v.path === 'bumpRound' && v.rule === 'type')),
  )
  expectViolations(() => validateRoundSubitems({ junk: 1 }), (d) =>
    assert.ok(d.some((v) => v.path === 'junk' && v.rule === 'additionalProperty')),
  )
  // nextFrontier 可含既有 open qid（currentOpen ∪ 本次 open）
  const ok2 = validateRoundSubitems(
    { open: [{ qid: 'q3', title: '新' }], nextFrontier: ['q1', 'q3'] },
    { open: [{ qid: 'q1', title: '旧' }] },
  )
  assert.deepEqual(ok2.nextFrontier, ['q1', 'q3'])
})

test('validateTextDecision：qid/topic 必填、label/custom 至少一项、consensus-confirm 选项枚举', () => {
  const out = validateTextDecision({ qid: 'q1', topic: 't', custom: '自定义答案' })
  assert.deepEqual(out, { qid: 'q1', topic: 't', custom: '自定义答案' })
  const out2 = validateTextDecision({ qid: 'q1', topic: 't', caseId: 'consensus-confirm', optionId: 'confirm', label: '确认共识' })
  assert.deepEqual(out2, { qid: 'q1', topic: 't', caseId: 'consensus-confirm', optionId: 'confirm', label: '确认共识' })

  expectViolations(() => validateTextDecision({ topic: 't', label: 'l' }), (d) =>
    assert.ok(d.some((v) => v.path === 'qid' && v.rule === 'pattern')),
  )
  expectViolations(() => validateTextDecision({ qid: 'q1' }), (d) => {
    assert.ok(d.some((v) => v.path === 'topic' && v.rule === 'required'))
    assert.ok(d.some((v) => v.path === 'label' && v.rule === 'required'))
  })
  expectViolations(
    () => validateTextDecision({ qid: 'q1', topic: 't', caseId: 'consensus-confirm', optionId: 'maybe', label: 'l' }),
    (d) => assert.ok(d.some((v) => v.path === 'optionId' && v.rule === 'enum')),
  )
  expectViolations(
    () => validateTextDecision({ qid: 'q1', topic: 't', caseId: 'consensus-confirm' }),
    (d) => assert.ok(d.some((v) => v.path === 'optionId' && v.rule === 'required')),
  )
})

test('LIMITS 与 RESERVED_LABEL_PREFIXES 导出值', () => {
  assert.deepEqual(LIMITS, {
    topic: 80,
    title: 140,
    question: 2000,
    label: 80,
    description: 300,
    custom: 500,
    ruleText: 500,
    claim: 500,
    optionsMax: 5,
    questionsMax: 8,
  })
  assert.deepEqual(RESERVED_LABEL_PREFIXES, ['撤销这一项', '都不合适', '暂时拿不准'])
})
