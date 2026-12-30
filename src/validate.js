import { PluginError } from './errors.js'
import { STATUSES } from './state-machine.js'
import { TASK_ID_PATTERN } from './store.js'

export const LIMITS = {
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
}

export const STRIPPED_KEYS = ['anchor', 'confirmed', 'asOf', 'source', 'confirmEpoch', 'rev', 'supersedes']

export const RESERVED_LABEL_PREFIXES = ['撤销这一项', '都不合适', '暂时拿不准']

const STRIPPED_SET = new Set(STRIPPED_KEYS)
const QID_PATTERN = /^q[1-9][0-9]*$/
const OPTION_ID_PATTERN = /^[a-z][a-z0-9_]{0,31}$/
const RULE_ID_PATTERN = /^r[1-9][0-9]*$/
const FACT_ID_PATTERN = /^f[1-9][0-9]*$/
const CASE_ID_MAX = 80
const MODE_MAX = 40

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// §0：模型入参中的 anchor/confirmed/asOf/source/confirmEpoch/rev/supersedes 一律剥离（深拷贝，递归全层级）。
// { keep } 供 record_fact / update_round(addFacts) 保留合法入参 source。
export function stripModelOnly(raw, { keep = [] } = {}) {
  const keepSet = new Set(keep)
  function walk(value) {
    if (Array.isArray(value)) return value.map((v) => walk(v))
    if (isPlainObject(value)) {
      const out = {}
      for (const key of Object.keys(value)) {
        if (!keepSet.has(key) && STRIPPED_SET.has(key)) continue
        out[key] = walk(value[key])
      }
      return out
    }
    return value
  }
  return walk(raw)
}

function failNow(violations) {
  if (violations.length === 0) return
  const first = violations[0]
  throw new PluginError('INVALID_ARGUMENT', `${first.path || '(root)'}: ${first.rule}`, violations)
}

function checkNonEmptyString(violations, path, value, max) {
  if (value === undefined) {
    violations.push({ path, rule: 'required' })
    return false
  }
  if (typeof value !== 'string') {
    violations.push({ path, rule: 'type' })
    return false
  }
  if (value === '') {
    violations.push({ path, rule: 'minLength' })
    return false
  }
  if (value.length > max) {
    violations.push({ path, rule: 'maxLength' })
    return false
  }
  return true
}

// §2.1 parallax_ask 入参校验：收集全部违规后一次抛出 INVALID_ARGUMENT（details=[{path, rule}]）；
// 返回规范化对象（去未知键）。顶层只允许 taskId/purpose/batch/questions。
export function validateAskArgs(raw, { defaultBatch = 1 } = {}) {
  const violations = []
  if (!isPlainObject(raw)) {
    throw new PluginError('INVALID_ARGUMENT', '(root): type', [{ path: '', rule: 'type' }])
  }
  const input = stripModelOnly(raw)
  const allowedTop = ['taskId', 'purpose', 'batch', 'questions']
  for (const key of Object.keys(input)) {
    if (!allowedTop.includes(key)) violations.push({ path: key, rule: 'additionalProperty' })
  }

  let purpose = 'elicit'
  if (input.purpose !== undefined) {
    if (input.purpose === 'elicit' || input.purpose === 'confirm') purpose = input.purpose
    else violations.push({ path: 'purpose', rule: 'enum' })
  }

  let taskId
  if (input.taskId !== undefined) {
    if (typeof input.taskId !== 'string' || input.taskId === '') violations.push({ path: 'taskId', rule: 'type' })
    else if (!TASK_ID_PATTERN.test(input.taskId)) violations.push({ path: 'taskId', rule: 'pattern' })
    else taskId = input.taskId
  }

  let batch = defaultBatch
  if (input.batch !== undefined) batch = input.batch
  const batchOk = Number.isInteger(batch) && batch >= 1 && batch <= LIMITS.questionsMax
  if (!batchOk) violations.push({ path: 'batch', rule: 'range' })

  if (!Array.isArray(input.questions)) {
    violations.push({ path: 'questions', rule: 'type' })
    failNow(violations)
  }
  const questions = input.questions
  if (questions.length < 1) violations.push({ path: 'questions', rule: 'minItems' })
  if (questions.length > LIMITS.questionsMax) violations.push({ path: 'questions', rule: 'maxItems' })
  if (batchOk && batch > questions.length) violations.push({ path: 'batch', rule: 'batchTooLarge' })

  const normalized = []
  const seenQids = new Set()
  questions.forEach((q, i) => {
    const at = `questions[${i}]`
    if (!isPlainObject(q)) {
      violations.push({ path: at, rule: 'type' })
      return
    }
    const out = {} // 未知键不入规范化结果
    if (typeof q.qid !== 'string' || !QID_PATTERN.test(q.qid)) {
      violations.push({ path: `${at}.qid`, rule: 'pattern' })
    } else if (seenQids.has(q.qid)) {
      violations.push({ path: `${at}.qid`, rule: 'unique' })
    } else {
      seenQids.add(q.qid)
      out.qid = q.qid
    }
    if (checkNonEmptyString(violations, `${at}.topic`, q.topic, LIMITS.topic)) out.topic = q.topic
    if (checkNonEmptyString(violations, `${at}.title`, q.title, LIMITS.title)) out.title = q.title
    if (checkNonEmptyString(violations, `${at}.question`, q.question, LIMITS.question)) out.question = q.question

    if (q.caseId !== undefined) {
      if (typeof q.caseId !== 'string' || q.caseId === '') violations.push({ path: `${at}.caseId`, rule: 'type' })
      else if (q.caseId.length > CASE_ID_MAX) violations.push({ path: `${at}.caseId`, rule: 'maxLength' })
      else {
        if (q.caseId === 'consensus-confirm' && purpose !== 'confirm') {
          violations.push({ path: `${at}.caseId`, rule: 'reserved' })
        }
        out.caseId = q.caseId
      }
    }

    if (q.options !== undefined) {
      if (!Array.isArray(q.options)) violations.push({ path: `${at}.options`, rule: 'type' })
      else if (q.options.length < 1) violations.push({ path: `${at}.options`, rule: 'minItems' })
      else if (q.options.length > LIMITS.optionsMax) violations.push({ path: `${at}.options`, rule: 'maxItems' })
      else {
        const optionIds = new Set()
        const optionLabels = new Set()
        out.options = q.options.map((o, j) => {
          const oat = `${at}.options[${j}]`
          if (!isPlainObject(o)) {
            violations.push({ path: oat, rule: 'type' })
            return {}
          }
          const no = {}
          if (typeof o.id !== 'string' || !OPTION_ID_PATTERN.test(o.id)) {
            violations.push({ path: `${oat}.id`, rule: 'pattern' })
          } else {
            if (optionIds.has(o.id)) violations.push({ path: `${oat}.id`, rule: 'unique' })
            optionIds.add(o.id)
            no.id = o.id
          }
          if (checkNonEmptyString(violations, `${oat}.label`, o.label, LIMITS.label)) {
            if (RESERVED_LABEL_PREFIXES.some((prefix) => o.label.startsWith(prefix))) {
              violations.push({ path: `${oat}.label`, rule: 'reserved' })
            }
            if (o.label.includes('(Recommended)')) violations.push({ path: `${oat}.label`, rule: 'reserved' })
            if (optionLabels.has(o.label)) violations.push({ path: `${oat}.label`, rule: 'unique' })
            optionLabels.add(o.label)
            no.label = o.label
          }
          if (o.description !== undefined) {
            if (typeof o.description !== 'string') violations.push({ path: `${oat}.description`, rule: 'type' })
            else if (o.description.length > LIMITS.description) violations.push({ path: `${oat}.description`, rule: 'maxLength' })
            else no.description = o.description
          }
          if (o.recommended !== undefined) {
            if (typeof o.recommended !== 'boolean') violations.push({ path: `${oat}.recommended`, rule: 'type' })
            else no.recommended = o.recommended
          }
          return no
        })
      }
    }

    let multiSelect = false
    if (q.multiSelect !== undefined) {
      if (typeof q.multiSelect !== 'boolean') violations.push({ path: `${at}.multiSelect`, rule: 'type' })
      else multiSelect = q.multiSelect
    }
    out.multiSelect = multiSelect

    if (q.risk !== undefined) {
      if (!Number.isInteger(q.risk) || (q.risk !== 0 && q.risk !== 1 && q.risk !== 2)) {
        violations.push({ path: `${at}.risk`, rule: 'enum' })
      } else {
        out.risk = q.risk
      }
    }

    if (q.dependsOn !== undefined) {
      if (typeof q.dependsOn !== 'string' || !QID_PATTERN.test(q.dependsOn)) {
        violations.push({ path: `${at}.dependsOn`, rule: 'pattern' })
      } else {
        // §2.1：同批更早的 qid 或已作答的 qid。指向同批自身或更晚 → 违规；
        // 批外合法 qid 视为已作答引用，由调度层（schedule）按无 decision defer。
        const selfOrLater = questions.some((x, k) => k >= i && isPlainObject(x) && x.qid === q.dependsOn)
        if (selfOrLater) violations.push({ path: `${at}.dependsOn`, rule: 'dependency' })
        else out.dependsOn = q.dependsOn
      }
    }

    normalized.push(out)
  })

  if (purpose === 'confirm') {
    if (questions.length !== 1) violations.push({ path: 'questions', rule: 'confirmSingleQuestion' })
    const q = questions[0]
    if (isPlainObject(q)) {
      if (q.caseId !== 'consensus-confirm') violations.push({ path: 'questions[0].caseId', rule: 'confirmCaseId' })
      const opts = Array.isArray(q.options) ? q.options : null
      const expected = [
        { id: 'confirm', label: '确认共识' },
        { id: 'revise', label: '还需修改' },
      ]
      const exact =
        opts !== null &&
        opts.length === 2 &&
        expected.every((e) => opts.some((o) => isPlainObject(o) && o.id === e.id && o.label === e.label))
      if (!exact) violations.push({ path: 'questions[0].options', rule: 'confirmOptions' })
      if (q.multiSelect === true) violations.push({ path: 'questions[0].multiSelect', rule: 'confirmMultiSelect' })
      if (q.risk !== undefined) violations.push({ path: 'questions[0].risk', rule: 'confirmRisk' })
    }
  }

  failNow(violations)
  const outArgs = { purpose, batch, questions: normalized }
  if (taskId !== undefined) outArgs.taskId = taskId
  return outArgs
}

function validateOpenEntry(entry, at, violations, seenQids) {
  if (!isPlainObject(entry)) {
    violations.push({ path: at, rule: 'type' })
    return null
  }
  const out = {}
  if (typeof entry.qid !== 'string' || !QID_PATTERN.test(entry.qid)) {
    violations.push({ path: `${at}.qid`, rule: 'pattern' })
  } else {
    if (seenQids.has(entry.qid)) violations.push({ path: `${at}.qid`, rule: 'unique' })
    seenQids.add(entry.qid)
    out.qid = entry.qid
  }
  if (checkNonEmptyString(violations, `${at}.title`, entry.title, LIMITS.title)) out.title = entry.title
  if (entry.dependsOn !== undefined) {
    if (!Array.isArray(entry.dependsOn)) {
      violations.push({ path: `${at}.dependsOn`, rule: 'type' })
    } else {
      const deps = []
      entry.dependsOn.forEach((d, j) => {
        if (typeof d !== 'string' || !QID_PATTERN.test(d)) violations.push({ path: `${at}.dependsOn[${j}]`, rule: 'pattern' })
        else deps.push(d)
      })
      out.dependsOn = deps
    }
  }
  return out
}

// §3.1 parallax_state 动作表：action 白名单 + 每动作必填/可选/长度。§0 剥离键静默移除；
// 例外：record_fact 与 update_round(addFacts) 的 source 是 §3.1/§3.2 要求的合法入参，保留。
const STATE_ACTION_SPECS = {
  start: { required: ['title'], optional: ['taskId', 'mode'] },
  update_round: { required: ['taskId'], optional: ['addRules', 'addFacts', 'open', 'nextFrontier', 'bumpRound'] },
  record_text_decision: { required: ['taskId', 'qid', 'topic'], optional: ['caseId', 'optionId', 'label', 'custom'] },
  record_rule: { required: ['taskId', 'id', 'text'], optional: [] },
  record_fact: { required: ['taskId', 'id', 'claim', 'source'], optional: ['verifiedBy'] },
  set_open: { required: ['taskId', 'entries'], optional: ['remove'] },
  set_status: { required: ['taskId', 'status'], optional: [] },
  resume: { required: ['taskId'], optional: [] },
  list: { required: [], optional: ['taskId'] },
  clear: { required: ['taskId'], optional: ['confirm'] },
}

export function validateStateArgs(raw) {
  const violations = []
  if (!isPlainObject(raw)) {
    throw new PluginError('INVALID_ARGUMENT', '(root): type', [{ path: '', rule: 'type' }])
  }
  const action = raw.action
  if (typeof action !== 'string' || !(action in STATE_ACTION_SPECS)) {
    throw new PluginError('INVALID_ARGUMENT', 'action: enum', [{ path: 'action', rule: 'enum' }])
  }
  const keepSource = action === 'record_fact' || action === 'update_round'
  const input = stripModelOnly(raw, { keep: keepSource ? ['source'] : [] })
  const spec = STATE_ACTION_SPECS[action]
  const allowed = [...spec.required, ...spec.optional]
  for (const key of Object.keys(input)) {
    if (key === 'action') continue
    if (!allowed.includes(key)) violations.push({ path: key, rule: 'additionalProperty' })
  }
  for (const key of spec.required) {
    if (input[key] === undefined) violations.push({ path: key, rule: 'required' })
  }

  if (input.taskId !== undefined && (typeof input.taskId !== 'string' || input.taskId === '')) {
    violations.push({ path: 'taskId', rule: 'type' })
  }

  if (action === 'start') {
    if (input.title !== undefined) checkNonEmptyString(violations, 'title', input.title, LIMITS.title)
    if (input.mode !== undefined) {
      if (typeof input.mode !== 'string') violations.push({ path: 'mode', rule: 'type' })
      else if (input.mode.length > MODE_MAX) violations.push({ path: 'mode', rule: 'maxLength' })
    }
  }

  if (action === 'update_round') {
    const listKeys = ['addRules', 'addFacts', 'open', 'nextFrontier']
    for (const key of listKeys) {
      if (input[key] !== undefined && !Array.isArray(input[key])) violations.push({ path: key, rule: 'type' })
    }
    if (input.bumpRound !== undefined && typeof input.bumpRound !== 'boolean') {
      violations.push({ path: 'bumpRound', rule: 'type' })
    }
    const hasContent =
      listKeys.some((key) => Array.isArray(input[key]) && input[key].length > 0) || input.bumpRound === true
    if (!hasContent) violations.push({ path: '', rule: 'required' })
  }

  if (action === 'record_text_decision') {
    if (input.qid !== undefined && (typeof input.qid !== 'string' || !QID_PATTERN.test(input.qid))) {
      violations.push({ path: 'qid', rule: 'pattern' })
    }
    if (input.topic !== undefined) checkNonEmptyString(violations, 'topic', input.topic, LIMITS.topic)
    if (input.caseId !== undefined) {
      if (typeof input.caseId !== 'string' || input.caseId === '') violations.push({ path: 'caseId', rule: 'type' })
      else if (input.caseId.length > CASE_ID_MAX) violations.push({ path: 'caseId', rule: 'maxLength' })
    }
    if (input.optionId !== undefined && (typeof input.optionId !== 'string' || input.optionId === '')) {
      violations.push({ path: 'optionId', rule: 'type' })
    }
    if (input.label !== undefined) checkNonEmptyString(violations, 'label', input.label, LIMITS.label)
    if (input.custom !== undefined) checkNonEmptyString(violations, 'custom', input.custom, LIMITS.custom)
  }

  if (action === 'record_rule') {
    if (input.id !== undefined && (typeof input.id !== 'string' || !RULE_ID_PATTERN.test(input.id))) {
      violations.push({ path: 'id', rule: 'pattern' })
    }
    if (input.text !== undefined) checkNonEmptyString(violations, 'text', input.text, LIMITS.ruleText)
  }

  if (action === 'record_fact') {
    if (input.id !== undefined && (typeof input.id !== 'string' || !FACT_ID_PATTERN.test(input.id))) {
      violations.push({ path: 'id', rule: 'pattern' })
    }
    if (input.claim !== undefined) checkNonEmptyString(violations, 'claim', input.claim, LIMITS.claim)
    if (input.source !== undefined && (typeof input.source !== 'string' || input.source === '')) {
      violations.push({ path: 'source', rule: 'type' })
    }
    if (input.verifiedBy !== undefined && (typeof input.verifiedBy !== 'string' || input.verifiedBy === '')) {
      violations.push({ path: 'verifiedBy', rule: 'type' })
    }
  }

  if (action === 'set_open') {
    if (input.entries !== undefined) {
      if (!Array.isArray(input.entries)) violations.push({ path: 'entries', rule: 'type' })
      else {
        const seen = new Set()
        input.entries.forEach((e, i) => validateOpenEntry(e, `entries[${i}]`, violations, seen))
      }
    }
    if (input.remove !== undefined) {
      if (!Array.isArray(input.remove)) violations.push({ path: 'remove', rule: 'type' })
      else {
        input.remove.forEach((qid, i) => {
          if (typeof qid !== 'string' || !QID_PATTERN.test(qid)) violations.push({ path: `remove[${i}]`, rule: 'pattern' })
        })
      }
    }
  }

  if (action === 'set_status') {
    if (input.status !== undefined && !STATUSES.includes(input.status)) violations.push({ path: 'status', rule: 'enum' })
  }

  if (action === 'clear') {
    if (input.confirm !== undefined && typeof input.confirm !== 'boolean') violations.push({ path: 'confirm', rule: 'type' })
  }

  failNow(violations)
  const out = { action }
  for (const key of allowed) {
    if (input[key] !== undefined) out[key] = input[key]
  }
  return out
}

// §3.2 update_round 子项：addRules[{id,text}] / addFacts[{id,claim,source,verifiedBy?}] /
// open[{qid,title,dependsOn?}] / nextFrontier[qid] / bumpRound 布尔。
// nextFrontier ⊆ 应用 open 后的 open qid 集合（currentOpen ∪ 本次 open 条目）。
export function validateRoundSubitems(items, { open: currentOpen = [] } = {}) {
  const violations = []
  if (!isPlainObject(items)) {
    throw new PluginError('INVALID_ARGUMENT', '(root): type', [{ path: '', rule: 'type' }])
  }
  const allowedKeys = ['addRules', 'addFacts', 'open', 'nextFrontier', 'bumpRound']
  for (const key of Object.keys(items)) {
    if (!allowedKeys.includes(key)) violations.push({ path: key, rule: 'additionalProperty' })
  }
  const out = {}

  if (items.addRules !== undefined) {
    if (!Array.isArray(items.addRules)) violations.push({ path: 'addRules', rule: 'type' })
    else {
      const seen = new Set()
      out.addRules = items.addRules.map((r, i) => {
        const at = `addRules[${i}]`
        if (!isPlainObject(r)) {
          violations.push({ path: at, rule: 'type' })
          return {}
        }
        const no = {}
        if (typeof r.id !== 'string' || !RULE_ID_PATTERN.test(r.id)) violations.push({ path: `${at}.id`, rule: 'pattern' })
        else {
          if (seen.has(r.id)) violations.push({ path: `${at}.id`, rule: 'unique' })
          seen.add(r.id)
          no.id = r.id
        }
        if (checkNonEmptyString(violations, `${at}.text`, r.text, LIMITS.ruleText)) no.text = r.text
        return no
      })
    }
  }

  if (items.addFacts !== undefined) {
    if (!Array.isArray(items.addFacts)) violations.push({ path: 'addFacts', rule: 'type' })
    else {
      const seen = new Set()
      out.addFacts = items.addFacts.map((f, i) => {
        const at = `addFacts[${i}]`
        if (!isPlainObject(f)) {
          violations.push({ path: at, rule: 'type' })
          return {}
        }
        const nf = {}
        if (typeof f.id !== 'string' || !FACT_ID_PATTERN.test(f.id)) violations.push({ path: `${at}.id`, rule: 'pattern' })
        else {
          if (seen.has(f.id)) violations.push({ path: `${at}.id`, rule: 'unique' })
          seen.add(f.id)
          nf.id = f.id
        }
        if (checkNonEmptyString(violations, `${at}.claim`, f.claim, LIMITS.claim)) nf.claim = f.claim
        if (checkNonEmptyString(violations, `${at}.source`, f.source, Number.MAX_SAFE_INTEGER)) nf.source = f.source
        if (f.verifiedBy !== undefined) {
          if (typeof f.verifiedBy !== 'string' || f.verifiedBy === '') violations.push({ path: `${at}.verifiedBy`, rule: 'type' })
          else nf.verifiedBy = f.verifiedBy
        }
        return nf
      })
    }
  }

  if (items.open !== undefined) {
    if (!Array.isArray(items.open)) violations.push({ path: 'open', rule: 'type' })
    else {
      const seen = new Set()
      out.open = items.open.map((e, i) => validateOpenEntry(e, `open[${i}]`, violations, seen))
    }
  }

  if (items.nextFrontier !== undefined) {
    if (!Array.isArray(items.nextFrontier)) violations.push({ path: 'nextFrontier', rule: 'type' })
    else {
      const applied = new Set(
        (Array.isArray(currentOpen) ? currentOpen : [])
          .map((o) => (isPlainObject(o) ? o.qid : undefined))
          .filter((x) => typeof x === 'string'),
      )
      if (Array.isArray(items.open)) {
        for (const e of items.open) {
          if (isPlainObject(e) && typeof e.qid === 'string' && QID_PATTERN.test(e.qid)) applied.add(e.qid)
        }
      }
      const seen = new Set()
      const frontier = []
      items.nextFrontier.forEach((qid, i) => {
        if (typeof qid !== 'string' || !QID_PATTERN.test(qid)) {
          violations.push({ path: `nextFrontier[${i}]`, rule: 'pattern' })
          return
        }
        if (seen.has(qid)) violations.push({ path: `nextFrontier[${i}]`, rule: 'unique' })
        seen.add(qid)
        if (!applied.has(qid)) violations.push({ path: `nextFrontier[${i}]`, rule: 'subset' })
        frontier.push(qid)
      })
      out.nextFrontier = frontier
    }
  }

  if (items.bumpRound !== undefined) {
    if (typeof items.bumpRound !== 'boolean') violations.push({ path: 'bumpRound', rule: 'type' })
    else out.bumpRound = items.bumpRound
  }

  failNow(violations)
  return out
}

// §3.2 record_text_decision：qid/topic 必填；label 或 custom 至少一项；
// caseId==='consensus-confirm' 时 optionId ∈ {confirm, revise}。
export function validateTextDecision(args = {}) {
  const violations = []
  const input = stripModelOnly(isPlainObject(args) ? args : {})
  const out = {}
  if (typeof input.qid !== 'string' || !QID_PATTERN.test(input.qid)) violations.push({ path: 'qid', rule: 'pattern' })
  else out.qid = input.qid
  if (checkNonEmptyString(violations, 'topic', input.topic, LIMITS.topic)) out.topic = input.topic

  if (input.caseId !== undefined) {
    if (typeof input.caseId !== 'string' || input.caseId === '') violations.push({ path: 'caseId', rule: 'type' })
    else if (input.caseId.length > CASE_ID_MAX) violations.push({ path: 'caseId', rule: 'maxLength' })
    else out.caseId = input.caseId
  }

  if (input.optionId !== undefined) {
    if (typeof input.optionId !== 'string' || input.optionId === '') {
      violations.push({ path: 'optionId', rule: 'type' })
    } else {
      if (input.caseId === 'consensus-confirm' && input.optionId !== 'confirm' && input.optionId !== 'revise') {
        violations.push({ path: 'optionId', rule: 'enum' })
      }
      out.optionId = input.optionId
    }
  } else if (input.caseId === 'consensus-confirm') {
    violations.push({ path: 'optionId', rule: 'required' })
  }

  const labelOk = input.label === undefined ? false : checkNonEmptyString(violations, 'label', input.label, LIMITS.label)
  const customOk =
    input.custom === undefined ? false : checkNonEmptyString(violations, 'custom', input.custom, LIMITS.custom)
  if (!labelOk && !customOk) violations.push({ path: 'label', rule: 'required' })
  if (labelOk) out.label = input.label
  if (customOk) out.custom = input.custom

  failNow(violations)
  return out
}
