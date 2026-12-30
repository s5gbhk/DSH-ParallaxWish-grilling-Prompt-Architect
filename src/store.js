import nodeFs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { PluginError } from './errors.js'
import { STATUSES } from './state-machine.js'

export const SCHEMA_VERSION = 2

// TOOL-SCHEMA §5 各条目允许字段（读侧清洗，其余丢弃）。
const DECISION_FIELDS = [
  'qid', 'topic', 'caseId', 'optionId', 'label', 'custom', 'source', 'anchor', 'rev', 'supersedes', 'asOf', 'confirmed', 'confirmEpoch',
]
const RULE_FIELDS = ['id', 'text', 'confirmed', 'asOf']
const FACT_FIELDS = ['id', 'claim', 'source', 'asOf', 'verifiedBy']
const OPEN_FIELDS = ['qid', 'title', 'dependsOn', 'rev']

const ALLOWED_TOP_KEYS = [
  'schemaVersion', 'taskId', 'workspaceId', 'title', 'status', 'round', 'confirmEpoch',
  'createdAt', 'updatedAt', 'decisions', 'rules', 'facts', 'open', 'nextFrontier',
]

// 禁止入库键（TASKBOOK §0 / state-schema §4；大小写不敏感，含复数 credentials）。
const FORBIDDEN_KEYS = [
  'question', 'prompt', 'prompts', 'messages', 'chat', 'transcript', 'content', 'raw', 'input',
  'args', 'credential', 'credentials', 'secret', 'token', 'apikey', 'password', 'authorization',
]
const FORBIDDEN_SET = new Set(FORBIDDEN_KEYS)

export function workspaceIdOf(cwd) {
  return createHash('sha256').update(path.resolve(cwd)).digest('hex').slice(0, 16)
}

export function stateDirFor(dshHome, workspaceId) {
  return path.join(dshHome, 'parallax-architect', 'state', workspaceId)
}

// taskId 直接拼进状态文件路径（P1 目录穿越防护）：白名单字符集 + pathOf 解析后仍须落在状态目录内。
export const TASK_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

export function assertSafeTaskId(taskId) {
  if (typeof taskId !== 'string' || taskId === '' || !TASK_ID_PATTERN.test(taskId)) {
    throw new PluginError('INVALID_ARGUMENT', 'taskId: 需匹配 ^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$，拒绝', [
      { path: 'taskId', rule: 'pathUnsafe' },
    ])
  }
}

function failNow(violations) {
  const first = violations[0]
  throw new PluginError('INVALID_ARGUMENT', `${first.path || '(root)'}: ${first.rule}`, violations)
}

function scanForbidden(value, prefix, violations) {
  if (Array.isArray(value)) {
    value.forEach((item, i) => scanForbidden(item, `${prefix}[${i}]`, violations))
    return
  }
  if (value === null || typeof value !== 'object') return
  for (const key of Object.keys(value)) {
    const at = prefix ? `${prefix}.${key}` : key
    if (FORBIDDEN_SET.has(key.toLowerCase())) violations.push({ path: at, rule: 'forbiddenKey' })
    scanForbidden(value[key], at, violations)
  }
}

// 持久化红线兜底：schemaVersion===2；顶层只允许 §5 字段；任意层级禁止键（不区分大小写）；
// decisions[] 必须有非空 topic 且 ≤80。全部违规一次列出。
export function assertPersistable(task) {
  const violations = []
  if (task === null || typeof task !== 'object' || Array.isArray(task)) {
    throw new PluginError('INVALID_ARGUMENT', '(root): type', [{ path: '', rule: 'type' }])
  }
  if (task.schemaVersion !== SCHEMA_VERSION) {
    violations.push({ path: 'schemaVersion', rule: 'schemaVersion' })
  }
  for (const key of Object.keys(task)) {
    if (!ALLOWED_TOP_KEYS.includes(key)) violations.push({ path: key, rule: 'additionalProperty' })
  }
  scanForbidden(task, '', violations)
  if (task.decisions !== undefined) {
    if (!Array.isArray(task.decisions)) {
      violations.push({ path: 'decisions', rule: 'type' })
    } else {
      task.decisions.forEach((d, i) => {
        const topic = d?.topic
        if (typeof topic !== 'string' || topic === '') {
          violations.push({ path: `decisions[${i}].topic`, rule: 'required' })
        } else if (topic.length > 80) {
          violations.push({ path: `decisions[${i}].topic`, rule: 'maxLength' })
        }
      })
    }
  }
  if (violations.length > 0) failNow(violations)
}

function pickFields(entry, fields, at) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new PluginError('STATE_IO', `${at}: 条目不是对象`)
  }
  const out = {}
  for (const field of fields) {
    if (field in entry) out[field] = entry[field]
  }
  return out
}

function requireArray(raw, key) {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw new PluginError('STATE_IO', `${key} 不是数组`)
  return raw
}

// 读侧清洗：只保留允许的顶层键与 §5 条目字段；schemaVersion 不为 2 或 status 不在枚举 → STATE_IO。
export function sanitizeTaskOnLoad(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new PluginError('STATE_IO', '状态文件不是对象')
  }
  if (raw.schemaVersion !== SCHEMA_VERSION) {
    throw new PluginError('STATE_IO', `schemaVersion 不支持：${JSON.stringify(raw.schemaVersion ?? null)}`)
  }
  if (!STATUSES.includes(raw.status)) {
    throw new PluginError('STATE_IO', `status 不在枚举内：${JSON.stringify(raw.status ?? null)}`)
  }
  const out = {}
  for (const key of ALLOWED_TOP_KEYS) {
    const isList = key === 'decisions' || key === 'rules' || key === 'facts' || key === 'open' || key === 'nextFrontier'
    if (!isList && key in raw) out[key] = raw[key]
  }
  out.decisions = requireArray(raw.decisions, 'decisions').map((d, i) => pickFields(d, DECISION_FIELDS, `decisions[${i}]`))
  out.rules = requireArray(raw.rules, 'rules').map((r, i) => pickFields(r, RULE_FIELDS, `rules[${i}]`))
  out.facts = requireArray(raw.facts, 'facts').map((f, i) => pickFields(f, FACT_FIELDS, `facts[${i}]`))
  out.open = requireArray(raw.open, 'open').map((o, i) => pickFields(o, OPEN_FIELDS, `open[${i}]`))
  const frontier = requireArray(raw.nextFrontier, 'nextFrontier')
  for (const qid of frontier) {
    if (typeof qid !== 'string') throw new PluginError('STATE_IO', 'nextFrontier 含非字符串')
  }
  out.nextFrontier = frontier
  return out
}

function defaultNow() {
  return new Date().toISOString()
}

function randHex(rand) {
  return Math.floor(rand() * 0xffffff)
    .toString(16)
    .padStart(6, '0')
}

// 状态文件存取：<dshHome>/parallax-architect/state/<workspaceId>/<taskId>.json
// 写入：assertPersistable → updatedAt=now() → mkdir -p → <file>.<pid>-<rand>.tmp → renameSync 覆盖。
// fs / now / rand 均可注入（确定性测试）。
export function createStore({ dshHome, cwd = process.cwd(), fs = nodeFs, now = defaultNow, rand = Math.random } = {}) {
  const workspaceId = workspaceIdOf(cwd)
  const dir = stateDirFor(dshHome, workspaceId)
  // 路径兜底：即使调用方绕过了 assertSafeTaskId，这里也先过白名单，再做解析包含断言。
  const pathOf = (taskId) => {
    assertSafeTaskId(taskId)
    const finalPath = path.join(dir, `${taskId}.json`)
    const resolved = path.resolve(finalPath)
    const root = path.resolve(dir)
    const contained =
      resolved === finalPath ||
      resolved === path.join(root, path.basename(resolved)) ||
      resolved.startsWith(root + path.sep)
    if (!contained) {
      throw new PluginError('INVALID_ARGUMENT', `taskId: 解析后越出状态目录（taskId=${taskId}）`, [
        { path: 'taskId', rule: 'pathUnsafe' },
      ])
    }
    return finalPath
  }

  function readNames() {
    try {
      return fs.readdirSync(dir)
    } catch (e) {
      if (e && e.code === 'ENOENT') return null
      throw e
    }
  }

  function summary(task) {
    return {
      taskId: task.taskId,
      title: task.title,
      status: task.status,
      round: task.round,
      decisions: Array.isArray(task.decisions) ? task.decisions.length : 0,
      open: Array.isArray(task.open) ? task.open.length : 0,
      updatedAt: task.updatedAt,
    }
  }

  function listTasks() {
    const names = readNames()
    if (names === null) return []
    const tasks = []
    for (const name of names) {
      if (!name.endsWith('.json') || name.endsWith('.tmp')) continue
      let task
      try {
        task = loadTask(name.slice(0, -5))
      } catch {
        continue // 损坏 / 不合法文件跳过
      }
      if (task === null) continue
      tasks.push(summary(task))
    }
    tasks.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
    return tasks
  }

  function loadTask(taskId) {
    let text
    try {
      text = fs.readFileSync(pathOf(taskId), 'utf8')
    } catch (e) {
      if (e && e.code === 'ENOENT') return null
      throw e
    }
    let raw
    try {
      raw = JSON.parse(text)
    } catch {
      throw new PluginError('STATE_IO', `${taskId}.json 不是合法 JSON`)
    }
    return sanitizeTaskOnLoad(raw)
  }

  function saveTask(task) {
    assertPersistable(task)
    if (typeof task.taskId !== 'string' || task.taskId === '') {
      throw new PluginError('INVALID_ARGUMENT', 'taskId: required', [{ path: 'taskId', rule: 'required' }])
    }
    assertSafeTaskId(task.taskId) // mkdir 前拒绝，穿越 taskId 零写入
    task.updatedAt = now()
    fs.mkdirSync(dir, { recursive: true })
    const finalPath = pathOf(task.taskId)
    const tmpPath = `${finalPath}.${process.pid}-${randHex(rand)}.tmp`
    fs.writeFileSync(tmpPath, JSON.stringify(task, null, 2) + '\n', 'utf8')
    fs.renameSync(tmpPath, finalPath)
    return { saved: true, path: finalPath }
  }

  function deleteTask(taskId) {
    try {
      fs.unlinkSync(pathOf(taskId))
      return true
    } catch (e) {
      if (e && e.code === 'ENOENT') return false
      throw e
    }
  }

  function findActive() {
    const names = readNames()
    if (names === null) return null
    const active = []
    for (const name of names) {
      if (!name.endsWith('.json') || name.endsWith('.tmp')) continue
      let task
      try {
        task = loadTask(name.slice(0, -5))
      } catch {
        continue
      }
      if (task !== null && task.status !== 'closed') active.push(task)
    }
    if (active.length > 1) {
      throw new PluginError(
        'MULTIPLE_TASKS',
        `多个 active 任务：${active.map((t) => t.taskId).join(', ')}`,
        { taskIds: active.map((t) => t.taskId) },
      )
    }
    return active[0] ?? null
  }

  return { dir, workspaceId, pathOf, listTasks, loadTask, saveTask, deleteTask, findActive }
}
