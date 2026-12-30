// Prompt-Architect 交付契约 · 确定性结构校验（纯文本分析）。
// 不调用模型、不渲染 HTML、不加载外链、零依赖；全部纯函数、确定性。
// 规格来源：skills/parallax-architect/references/prompt-architect-contract.md §7
// 与 P1 任务书 §1-D（_work/p1/TASKBOOK.md）。

export const FIVE_PARTS = ['原始提示词', '优化后的提示词', '优化前后对比', '修改说明', '优化效果评估']

export const SIX_DIMENSIONS = ['目标明确程度', '指令完整程度', '歧义与冲突', '输出可控程度', '执行可行性', '目标 AI 适配程度']

// 五部分标题允许的编号前缀：`1.`、`1、`、`1)`，编号后可有空白。
const PART_NUMBERING = '(?:\\d+[.、)]\\s*)?'

// 审查措辞：正文出现即视为只审查交付的候选。
const REVIEW_WORDS = ['问题', '影响', '改法', '建议']

// 新写提示词判定的排除词（只查非代码正文）。
const PART_SECTION_WORDS = ['对比', '修改说明']

// 实测声明的伴随词：出现任一才视为声称实测。
const MEASURED_TRIGGERS = ['两次输出', '同条件', '运行结果', '实际输出']

// 实测必须写明的条件词（「模型/版本/设置」等）。
const MEASURED_CONDITION_WORDS = ['模型', '版本', '设置', '工具权限', '初始上下文']

// 疑似凭据样式；命中只报行号，绝不回显命中内容。
// 键值样式只认 ASCII 记号值（真实口令/密钥不含 CJK 与空白），
// 避免把「密码：请勿写进提示词」这类规则说明误报为泄露。
const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /Bearer\s+[A-Za-z0-9._-]{20,}/,
  /(密码|password|passwd|api[_-]?key|secret)\s*[:=]\s*["']?[A-Za-z0-9_\-./+=]{6,}/i,
]

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const PART_MATCHERS = FIVE_PARTS.map((name) => ({
  name,
  heading: new RegExp('^#{1,6}\\s*' + PART_NUMBERING + escapeRegExp(name)),
  bold: new RegExp('^\\*\\*' + PART_NUMBERING + escapeRegExp(name) + '\\*\\*'),
}))

function splitLines(markdown) {
  return markdown.split(/\r\n|\r|\n/)
}

function fenceOf(line) {
  const m = /^(`{3,}|~{3,})(.*)$/.exec(line.trim())
  if (!m) return null
  return { char: m[1][0], len: m[1].length, info: m[2].trim() }
}

// 提取全部围栏代码块（``` 或 ~~~）；未闭合的块按延伸到文末处理。
function extractFencedBlocks(lines) {
  const blocks = []
  let open = null
  for (let i = 0; i < lines.length; i++) {
    const f = fenceOf(lines[i])
    if (open) {
      if (f && f.char === open.char && f.len >= open.len && f.info === '') {
        blocks.push({ start: open.start, end: i, content: open.lines.join('\n') })
        open = null
      } else {
        open.lines.push(lines[i])
      }
    } else if (f) {
      open = { char: f.char, len: f.len, start: i, lines: [] }
    }
  }
  if (open) blocks.push({ start: open.start, end: lines.length - 1, content: open.lines.join('\n') })
  return blocks
}

// 五部分标题行：ATX 标题（可带编号前缀）或加粗行；返回 0-based 行索引或 null。
function findPartLine(lines, matcher) {
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim()
    if (matcher.heading.test(t) || matcher.bold.test(t)) return i
  }
  return null
}

function detectParts(lines) {
  const parts = {}
  for (const m of PART_MATCHERS) {
    const index = findPartLine(lines, m)
    parts[m.name] = { present: index !== null, index }
  }
  return parts
}

// 出现的部分按行序排列后，其 FIVE_PARTS 相对次序必须递增。
function checkPartOrder(parts) {
  const present = FIVE_PARTS.filter((n) => parts[n].present)
  const byLine = present.slice().sort((a, b) => parts[a].index - parts[b].index)
  for (let i = 1; i < byLine.length; i++) {
    if (FIVE_PARTS.indexOf(byLine[i]) <= FIVE_PARTS.indexOf(byLine[i - 1])) return false
  }
  return true
}

// 表格首列归一化：去 ** 包裹、去首尾空白、连续空白折叠为单个空格。
function cleanCellText(cell) {
  return cell.replace(/\*\*/g, '').trim().replace(/\s+/g, ' ')
}

function firstCellOfRow(trimmedRow) {
  let s = trimmedRow
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return cleanCellText(s.split('|')[0])
}

// 自 startLine（0-based，含）起在表格首列中找维度名。
function collectDimensionNames(lines, startLine) {
  const found = new Set()
  for (let i = Math.max(0, startLine); i < lines.length; i++) {
    const t = lines[i].trim()
    if (!t.startsWith('|')) continue
    const first = firstCellOfRow(t)
    if (SIX_DIMENSIONS.includes(first)) found.add(first)
  }
  return found
}

function countNonOverlapping(text, sub) {
  return text.split(sub).length - 1
}

// 省略判定：「其余同上」、连续 ≥6 个半角点、「……」出现两次及以上。
function hasEllipsis(text) {
  if (text.includes('其余同上')) return true
  if (/\.{6,}/.test(text)) return true
  if (countNonOverlapping(text, '……') >= 2) return true
  return false
}

// 取某部分标题行到下一个五部分标题行之间的围栏代码块内容。
function sectionCodeContent(lines, parts, blocks, partName) {
  const start = parts[partName].index
  if (start === null) return ''
  let end = lines.length
  for (const n of FIVE_PARTS) {
    const idx = parts[n].index
    if (idx !== null && idx > start && idx < end) end = idx
  }
  const contents = []
  for (const b of blocks) {
    if (b.start > start && b.start < end) contents.push(b.content)
  }
  return contents.join('\n')
}

// 全文逐行扫疑似凭据；一行多个命中合并为一条，message 只含行号。
function scanSecretLines(lines) {
  const hits = []
  for (let i = 0; i < lines.length; i++) {
    if (SECRET_PATTERNS.some((p) => p.test(lines[i]))) {
      hits.push({ rule: 'SECRET_LIKE', message: `第 ${i + 1} 行命中疑似凭据样式（内容已隐藏）`, severity: 'error' })
    }
  }
  return hits
}

function assertMarkdownString(markdown, fnName) {
  if (typeof markdown !== 'string') {
    const got = markdown === null ? 'null' : typeof markdown
    throw new TypeError(`${fnName} 的 markdown 参数必须是 string，实际收到 ${got}`)
  }
}

export function inspectPromptDelivery(markdown) {
  assertMarkdownString(markdown, 'inspectPromptDelivery')
  const lines = splitLines(markdown)
  const parts = detectParts(lines)
  const blocks = extractFencedBlocks(lines)

  const inCode = new Array(lines.length).fill(false)
  for (const b of blocks) {
    for (let i = b.start; i <= b.end; i++) inCode[i] = true
  }
  const bodyText = lines.filter((_, i) => !inCode[i]).join('\n')
  const bodyHasPartWords = PART_SECTION_WORDS.some((w) => bodyText.includes(w))
  const hasReviewWording = REVIEW_WORDS.some((w) => bodyText.includes(w))

  const presentCount = FIVE_PARTS.filter((n) => parts[n].present).length

  let kind = 'unknown'
  if (presentCount >= 3) {
    kind = 'optimize-delivery'
  } else if (blocks.length === 1 && !bodyHasPartWords) {
    kind = 'new-prompt'
  } else if (hasReviewWording) {
    kind = 'review'
  }

  const orderOk = checkPartOrder(parts)

  const evalPart = parts['优化效果评估']
  const dimSearchFrom = evalPart.present ? evalPart.index + 1 : 0
  const foundDims = collectDimensionNames(lines, dimSearchFrom)
  const dimensions = SIX_DIMENSIONS.map((name) => ({ name, present: foundDims.has(name) }))

  const hasExpectedEvalNotice = markdown.includes('预期评估') && markdown.includes('未实测')
  // 「未实测」里的「实测」不算实测声明，用负向后行断言排除。
  const measuredClaim = /(?<!未)实测/.test(markdown) && MEASURED_TRIGGERS.some((w) => markdown.includes(w))

  const issues = []
  if (kind === 'optimize-delivery') {
    for (const name of FIVE_PARTS) {
      if (!parts[name].present) {
        issues.push({ rule: 'MISSING_PART', message: `缺少部分「${name}」`, severity: 'error' })
      }
    }
    if (!orderOk) {
      issues.push({ rule: 'PART_ORDER', message: '五部分出现顺序与规范顺序不一致', severity: 'error' })
    }
    for (const d of dimensions) {
      if (!d.present) {
        issues.push({ rule: 'MISSING_DIMENSION', message: `缺少维度行「${d.name}」`, severity: 'error' })
      }
    }
    if (!hasExpectedEvalNotice && !measuredClaim) {
      issues.push({ rule: 'NO_EVAL_NOTICE', message: '未标注「预期评估，未实测」，也没有可核对的实测证据', severity: 'warn' })
    }
    if (measuredClaim && !MEASURED_CONDITION_WORDS.some((w) => markdown.includes(w))) {
      issues.push({ rule: 'MEASURED_WITHOUT_CONDITIONS', message: '声称实测但未写明模型、版本、设置等测试条件', severity: 'error' })
    }
    const optimizedCode = sectionCodeContent(lines, parts, blocks, '优化后的提示词')
    if (parts['优化后的提示词'].present && hasEllipsis(optimizedCode)) {
      issues.push({ rule: 'ELLIPSIS_IN_PROMPT', message: '优化后的提示词正文出现「其余同上」或省略号，任何部分都不得省略', severity: 'error' })
    }
  }
  if (kind === 'review' && parts['原始提示词'].present) {
    issues.push({ rule: 'REVIEW_FABRICATES_ORIGINAL', message: '只审查交付不应包含「原始提示词」部分，不得虚构原稿', severity: 'warn' })
  }
  // 新写提示词的块数校验：分类本身要求「恰有 1 个围栏代码块」，因此字面条件
  // （kind==='new-prompt' 且块数≠1）不可达；实际触发在「除块数外都符合新写
  // 交付特征（无五部分结构、正文无对比/修改说明、无审查措辞）」的文档上。
  if (presentCount < 3 && !bodyHasPartWords && !hasReviewWording && blocks.length !== 1) {
    issues.push({ rule: 'NEW_PROMPT_BLOCK_COUNT', message: `新写提示词交付应恰好包含 1 个围栏代码块，实际 ${blocks.length} 个`, severity: 'error' })
  }
  issues.push(...scanSecretLines(lines))

  return { kind, parts, orderOk, dimensions, hasExpectedEvalNotice, measuredClaim, issues }
}

const EXPECT_KINDS = ['optimize-delivery', 'new-prompt', 'review', 'auto']

export function validatePromptDelivery(markdown, { expect = 'auto' } = {}) {
  assertMarkdownString(markdown, 'validatePromptDelivery')
  if (!EXPECT_KINDS.includes(expect)) {
    throw new TypeError(`expect 必须是 ${EXPECT_KINDS.join('、')} 之一，实际收到 ${JSON.stringify(expect)}`)
  }
  const inspection = inspectPromptDelivery(markdown)
  const issues = inspection.issues.slice()
  if (expect !== 'auto' && inspection.kind !== expect) {
    issues.unshift({ rule: 'KIND_MISMATCH', message: `期望交付类型 ${expect}，实际 ${inspection.kind}`, severity: 'error' })
  }
  const ok = !issues.some((issue) => issue.severity === 'error')
  return { ok, kind: inspection.kind, issues }
}
