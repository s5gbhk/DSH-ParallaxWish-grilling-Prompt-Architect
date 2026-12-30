# 工具契约（冻结 v1）

- 版本：**v1（冻结于 P0.5，2026-12-30）**；目标 DSH `0.4.0-rc.2`（`engines.dsh: "^0.4.0-rc.2"`）
- 依据：`docs/COMMISSION.md` §4.1–4.4、`skills/parallax-architect/references/state-schema.md`、`docs/DSH-API-SPIKE.md`
- 冻结含义：工具名、字段、返回结构、错误码、状态机、锚点语义以本文为准。P1 实现若需变更，先提 PR 修改本文并记录版本，再改代码。
- 持久化红线：`decisions` 只存 §5 允许字段；`topic` 必填；**不持久化**题干全文、提示词、聊天原文、凭据。`confirmed` 锚点只能由宿主上下文或原生确认交互产生，模型入参中的任何 `anchor`/`confirmed` 字段一律剥离。

## 1. 工具总表

| 工具 | 用途 | 副作用 |
|---|---|---|
| `parallax_ask` | 一次抛出 1–8 题，收集原生作答并写入 `decisions` | 写状态文件 |
| `parallax_state` | 生命周期与原子批处理：`start / update_round / record_rule / record_fact / set_open / set_status / resume / list / clear` | 写状态文件（`list` 只读） |

两工具均为 `host: 'independent'`，`output.schema` 为 JSON Schema、`render` 输出 `JSON.stringify(value)` 文本块。

## 2. `parallax_ask`

### 2.1 入参（模型侧）

```json
{
  "taskId": "uuid（省略则取 state 中该 workspace 唯一 active 任务；多个则报 NO_TASK）",
  "batch": "integer 1..8，默认 1",
  "questions": [
    {
      "qid": "q<n>，全局唯一、只增不复用",
      "topic": "string ≤80，必填，决策主题（持久化）",
      "title": "string ≤140，必填，用于 header=Q<n>·<title>",
      "question": "string ≤2000，必填，题干（仅用于 ask，不持久化）",
      "caseId": "string，可选，关联案例 id",
      "options": [ { "id": "string /^[a-z][a-z0-9_]{0,30}$/", "label": "string ≤80", "description": "string ≤300，可选", "recommended": "boolean，可选" } ],
      "multiSelect": "boolean，默认 false",
      "risk": "0 | 1 | 2，可选，用于排序与跳过策略",
      "dependsOn": "qid，可选，前置未满足则不进本轮"
    }
  ]
}
```

校验规则（任一失败 → 整次拒绝、零写入，错误码 `INVALID_ARGUMENT` 并列出全部违规项）：
- `questions.length ∈ [1, 8]`；`batch ≤ questions.length`。
- `qid` 格式 `^q[1-9][0-9]*$`；同一任务内不得与已有 `decisions[].qid` / `open[].qid` 重复。
- `topic`/`title`/`question` 非空且不超长；`options` 为 0–5 项（有 options 时 ≥1）；同题 `id`、`label` 唯一；`label` 不得以下列保留文本开头：`撤销这一项`、`都不合适`、`暂时拿不准`，且不得自带 `(Recommended)` 后缀。
- `dependsOn` 必须指向同批更早的 `qid` 或已作答的 `qid`。
- 调度（§4.3）：`risk 2` 先于 `risk 1`；`risk 0` 不问、直接以推荐项作答（无推荐项则 `INVALID_ARGUMENT`）；同 risk 按信息熵（选项数）降序；`dependsOn` 前置未满足不进本轮。本轮实际问出的题 = 前 `batch` 题。

### 2.2 映射到 DSH `ctx.userQuestions.ask`

```
questions: questions.map(q => ({
  id: q.qid,
  header: `Q<n>·${q.title}`,
  question: q.question,
  options: q.options?.map(o => ({ label: o.recommended ? `${o.label} (Recommended)` : o.label, description: o.description })),
  multiSelect: q.multiSelect,
})), agent: exec.agent, signal: exec.signal, timeoutMs: 120000
```

- 推荐项放首位（与 DSH 约定一致，`dsh-tool-ask-user\src\index.ts:60`）。
- 答案 label → option 回映：先精确匹配；否则剥去 ` (Recommended)` 后匹配；仍无匹配且存在 `custom` → 自定义作答；否则 `INVALID_ANSWER`。

### 2.3 作答编码（写入 `decisions`）

| 原生返回 | 写入 |
|---|---|
| `selected: [label…]`（单选取首个） | `{ qid, topic, caseId?, optionId, label, custom:false, source:'ask', anchor:null, rev, asOf, supersedes?, confirmed:false }` |
| `selected: []` 且无 `custom` | **跳过**：不写 decision；保留 `open[]` 条目（`rev` 不变） |
| `custom` 存在（可伴随 selected） | `optionId: null, label: custom(≤500), custom:true, source:'ask'` |
| 整卡关闭（`ASK_CANCELLED`） | 零写入，返回错误 `ASK_CANCELLED` |

### 2.4 返回

```json
{ "taskId": "uuid", "round": 3, "status": "eliciting | awaiting_confirm | confirmed | closed",
  "saved": [ { "qid": "q3", "optionId": "opt_a", "custom": false } ],
  "skipped": [ "q5" ], "deferred": [ "q7" ] }
```

### 2.5 错误码

`INVALID_ARGUMENT` · `NO_TASK` · `MULTIPLE_TASKS` · `NOT_ELICITING` · `NO_PROVIDER`（无 UI 应答者） · `DELEGATED_CALLER`（subagent 内不可问） · `CALLER_NOT_LIVE` · `ASK_ABORTED` · `ASK_TIMED_OUT` · `ASK_CANCELLED` · `INVALID_ANSWER` · `STATE_IO` · `STALE_ANCHOR`

所有错误：零写入；`message` 含首个违规项与字段路径；不回显题干全文以外的用户数据（题干本身只在 `message` 中以截断 120 字符形式出现，与 DSH `CONTEXT_SUMMARY_MAX_CHARS` 一致）。

## 3. `parallax_state`

### 3.1 动作表

| action | 必填入参 | 可选入参 | 效果 |
|---|---|---|---|
| `start` | `title ≤140` | `taskId`(uuid) | 新建任务，`status='eliciting'`，`round=0`；同 workspace 已有 active 任务 → `ACTIVE_TASK_EXISTS` |
| `update_round` | `taskId` | `decisions[]`, `rules[]`, `facts[]`, `open[]`, `bumpRound:true` | **原子批处理**：全部校验通过后一次落盘；`bumpRound` 使 `round+1` |
| `record_rule` | `taskId`, `id`, `text ≤500` | `confirmed:false` | 追加/替换 `rules[]`，同 id 覆盖并 `rev+1` |
| `record_fact` | `taskId`, `id`, `claim ≤500`, `source` | `verifiedBy?` | 追加 `facts[]` |
| `set_open` | `taskId`, `entries:[{qid,title ≤140,dependsOn?}]` | — | 覆盖式更新 `open[]`（只能增/改，删除需 `entries` 省略且传 `remove:[qid]`） |
| `set_status` | `taskId`, `status` | — | 见 §4 状态机；`confirmed` 触发锚点强校验 |
| `resume` | `taskId` | — | `closed → eliciting`，`round` 不变，保留历史 |
| `list` | — | `taskId` | 只读：返回任务摘要（不含题干） |
| `clear` | `taskId` | `confirm:true` | 删除状态文件；`confirm` 缺省 → `CONFIRM_REQUIRED` |

### 3.2 `update_round.decisions[]` 条目

```json
{ "qid": "q<n>", "topic": "≤80 必填", "caseId?": "…", "optionId": "string | null", "label": "≤80 | 自定义 ≤500",
  "custom": "boolean", "source": "ask | text_fallback", "rev": "integer ≥1", "supersedes?": "rev" }
```

- 模型/工具入参中的 `anchor`、`confirmed`、`asOf` 字段**忽略**（不报错，不写入）。
- `source:'text_fallback'` 的条目：插件在 `execute` 内自动填 `anchor = §6 自动锚点`；校验失败 → `STALE_ANCHOR`，整批拒绝。
- 同 `qid` 再次出现必须 `rev` 递增且 `supersedes` 指向被替代的 `rev`。

### 3.3 返回

`{ action, taskId, status, round, applied: { decisions:n, rules:n, facts:n, open:n }, skillRegistered: boolean }`；`list` 返回 `{ tasks: [{taskId, title, status, round, decisions:n, open:n, updatedAt}] }`。

## 4. 状态机与调度

### 4.1 状态机

```
eliciting ──set_status(awaiting_confirm)──▶ awaiting_confirm ──set_status(confirmed)※──▶ confirmed ──set_status(closed)──▶ closed
   ▲                                            │                                                             │
   └──────────────── resume ◄───────────────────┴─────────────────────────────────────────────────────────────────────┘
```
- ※ `confirmed` 的前置：≥1 条 decision 的 `anchor` 有效（§6），且锚点来自宿主上下文（`text_fallback` 自动写入）或原生确认交互（`ask` 路径中用户点选即视为确认来源，写入 `confirmed:true` 需该 decision 的 `asOf` 在当前开放轮次内）。
- 其余跃迁一律 `INVALID_TRANSITION`。
- `parallax_ask` 仅允许 `eliciting`（否则 `NOT_ELICITING`）。

### 4.2 锚点语义（对 COMMISSION §4.4 / AC-08 / AC-09 的冻结解释）

```json
"anchor": null | { "kind": "text_fallback", "messageId": "uuid", "seq": "integer", "turn": "integer" }
         | { "kind": "card", "cardId": "string | null" }
```
- `text_fallback`：**强校验**——`messageId` 必须是 `snapshotEvents()` 中最新 `user/message`（`source.kind==='user'`）的 `id`，`seq` 一致，且 `seq ≥ turnBoundaryOf(session).openTurnStartSeq`（当前开放轮次）；否则 `STALE_ANCHOR`。
- `card`：允许记录宿主原生交互标识（DSH 0.4.0-rc.2 下为 assistant 消息 id）或 `null`；**不做强校验，不得因此拦截写入**（开工指令第 3 条）。
- `set_status(confirmed)` 只接受上述两类有效锚点；模型传入的任何锚点值忽略。

### 4.3 batch 调度（§4.3 原文落地）

1. 过滤：`dependsOn` 未满足（前置 `qid` 无 decision）→ 不进本轮，记入 `deferred`。
2. 排序：`risk` 降序 → 选项数（信息熵）降序 → `qid` 升序。
3. `risk 0`：不问，以 `recommended` 项直接作答（`source:'ask'`，`anchor:null`）。
4. 取前 `batch` 题调用 `ask`；其余记入 `deferred`。

## 5. 状态文件（schemaVersion 2）

路径：`dshHomePath('parallax-architect','state', <workspaceId>, <taskId>.json)`；`workspaceId` = 会话 cwd 的 sha256 前 16 位（不含明文路径）。

```json
{ "schemaVersion": 2, "taskId": "uuid", "workspaceId": "hex16", "title": "≤140",
  "status": "eliciting|awaiting_confirm|confirmed|closed", "round": 0,
  "createdAt": "ISO8601", "updatedAt": "ISO8601",
  "decisions": [ /* §3.2 */ ], "rules": [ { "id", "text", "confirmed", "asOf" } ],
  "facts": [ { "id", "claim", "source", "asOf", "verifiedBy?" } ],
  "open": [ { "qid", "title", "dependsOn?", "rev" } ], "nextFrontier": [ "string" ] }
```

写入：`<file>.<pid>-<rand>.tmp` → `renameSync`；读侧校验 `schemaVersion===2`，不符 → `STATE_IO`。**禁止写入**：题干全文、提示词、聊天原文、凭据、完整工具入参。

## 6. 宿主上下文自动锚点（S4 实现）

```
anchorOf(session, ctx):
  events = session.snapshotEvents()
  for e in reverse(events):
    if e.type === 'user/message' && (e.data.source?.kind ?? 'user') === 'user':
      boundary = ctx.agents.turnBoundaryOf(session)
      if boundary.openTurnStartSeq === null || e.seq < boundary.openTurnStartSeq → STALE_ANCHOR
      return { kind:'text_fallback', messageId: e.data.id, seq: e.seq, turn: boundary.lastTurn }
  → STALE_ANCHOR
```
排除来源：`'user-question-reply'`、goal 续轮、`agent.inject()` 合成消息等一切 `source.kind !== 'user'`。

## 7. 技能注册契约

`ctx.skills.register({ name:'parallax-architect', description, content: <skills/parallax-architect/SKILL.md 正文 ≤8,000 字符>, source:'runtime' })`；`invocation` 默认 `{modelInvocable:true,userInvocable:true}`。references 不随 `register` 分发（裁决项 D1）。

## 8. 错误码总表

`INVALID_ARGUMENT` · `NO_TASK` · `MULTIPLE_TASKS` · `ACTIVE_TASK_EXISTS` · `NOT_ELICITING` · `INVALID_TRANSITION` · `CONFIRM_REQUIRED` · `STALE_ANCHOR` · `INVALID_ANSWER` · `NO_PROVIDER` · `DELEGATED_CALLER` · `CALLER_NOT_LIVE` · `ASK_ABORTED` · `ASK_TIMED_OUT` · `ASK_CANCELLED` · `STATE_IO`

## 9. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1 | 2026-12-30 | P0.5 冻结 |
