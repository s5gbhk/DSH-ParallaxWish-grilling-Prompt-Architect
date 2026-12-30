# 工具契约（冻结 v1.2）

- 版本：**v1.2（冻结于 P0.5，2026-12-30；同日按委托方对 PR #2 的一审、二审、三审意见自 v1 修订）**；目标 DSH `0.4.0-rc.2`（`engines.dsh: "^0.4.0-rc.2"`）
- 依据：`docs/COMMISSION.md` §4.1–4.4、§6.2–6.5（v1.2）、`skills/parallax-architect/SKILL.md`、`skills/parallax-architect/references/state-schema.md`、`docs/DSH-API-SPIKE.md` v1.3
- 冻结含义：工具名、字段、返回结构、错误码、状态机、锚点语义以本文为准。P1 实现若需变更，先提 PR 修改本文并记录版本，再改代码。
- 持久化红线：`decisions` 只存 §5 允许字段；`topic` 必填；**不持久化**题干全文、提示词、聊天原文、凭据。`confirmed` 锚点只能由宿主上下文或原生确认交互产生，模型入参中的任何 `anchor`/`confirmed`/`asOf`/`source` 字段一律剥离。
- 术语：本文有**两个 "confirmed"**——`decisions[].confirmed`（该决策是否由用户实际作答）与任务 `status:'confirmed'`（共识已确认，只能经 `set_status(confirmed)` 进入）。下文分别称"决策 confirmed"与"任务 confirmed"。

## 1. 工具总表

| 工具 | 用途 | 副作用 |
|---|---|---|
| `parallax_ask` | 一次抛出 1–8 题，收集原生作答并写入 `decisions`；`purpose:'confirm'` 时为共识确认卡（§2.6） | 写状态文件 |
| `parallax_state` | 生命周期与原子批处理：`start / update_round / record_text_decision / record_rule / record_fact / set_open / set_status / resume / list / clear` | 写状态文件（`list` 只读） |

两工具均为 `host: 'independent'`，`output.schema` 为 JSON Schema、`render` 输出 `JSON.stringify(value)` 文本块。

**宿主校验边界（v1.2 门禁实测补注，SPIKE §9.3）**：DSH 对普通 `ctx.tools.register({ parameters })` **不校验**模型入参——`INVALID_ARGS` 仅在 `defineTool` 包装路径触发，通用批次路径只做 `JSON.parse`，`minLength`/`enum`/嵌套 `additionalProperties:false`/顶层多余键/`maxItems` 违规全部原样到达 `execute`。因此本文所有入参约束（类型、枚举、长度、必填、`additionalProperties`）**由插件在 `execute` 入口以代码实现**，任一不合法返回 `INVALID_ARGUMENT` 且零写入；`parameters` 只是给模型的声明。模型入参中的 `anchor`/`confirmed`/`asOf`/`source` 在同一入口剥离。工具返回值须为无 `undefined` 的 lossless JSON（否则宿主以 `INVALID_TOOL_OUTPUT` 拒绝）。

## 2. `parallax_ask`

### 2.1 入参（模型侧）

```json
{
  "taskId": "uuid（省略则取 state 中该 workspace 唯一 active 任务；多个则报 NO_TASK）",
  "purpose": "'confirm' 可选；声明本次为共识确认卡，约束见 §2.6",
  "batch": "integer 1..8，默认 1",
  "questions": [
    {
      "qid": "q<n>，全局唯一、只增不复用",
      "topic": "string ≤80，必填，决策主题（持久化）",
      "title": "string ≤140，必填，用于 header=Q<n>·<title>",
      "question": "string ≤2000，必填，题干（仅用于 ask，不持久化）",
      "caseId": "string，可选，关联案例 id；`consensus-confirm` 为保留值，只能用于 purpose:'confirm'",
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
- `purpose:'confirm'`：`questions` 恰 1 题、`caseId:'consensus-confirm'`、`options` 恰 2 项（`{id:'confirm', label:'确认共识'}`、`{id:'revise', label:'还需修改'}`）、`multiSelect:false`、`risk` 省略；任务 `status` 必须为 `awaiting_confirm`。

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

- 推荐项放首位（与 DSH 约定一致，`dsh-tool-ask-user/src/index.ts:60`）。
- 答案 label → option 回映：先精确匹配；否则剥去 ` (Recommended)` 后匹配；仍无匹配且存在 `custom` → 自定义作答；否则 `INVALID_ANSWER`。
- 阻塞式 `ask` 不在会话日志中留下 `user-question-reply` 事件（该来源只用于 timed/continued 回复，`dsh-user-questions/src/index.ts:232-241`），因此 `card` 路径能拿到的宿主标识只有本次工具调用的 `exec.callId`（`dsh-tools/src/contracts.ts:253`）。

### 2.3 作答编码（写入 `decisions`）

| 原生返回 | 写入 |
|---|---|
| `selected: [label…]`，单选 | `{ qid, topic, caseId?, optionId, label, custom:false, source:'card', anchor:{kind:'card', cardId}, rev, asOf, supersedes?, confirmed:true }` |
| `selected` 多个（`multiSelect`） | 同上；`optionId` 以 `+` 连接所选项 id，`label` 以 `、` 连接 ≤80 字 |
| `custom` 存在（可伴随 `selected`） | `{ …, optionId: 所选项 id 或 null, label: custom(≤500), custom:true, source:'card', anchor:{kind:'card', cardId}, confirmed:true }` |
| `selected: []` 且无 `custom` | **跳过**：不写 decision；保留 `open[]` 条目（`rev` 不变） |
| `risk 0` 自动作答（未问用户） | `{ …, optionId: 推荐项 id, label, custom:false, source:'card', anchor:null, confirmed:false }` |
| 整卡关闭（`ASK_CANCELLED`） | 零写入，返回错误 `ASK_CANCELLED` |

- `cardId` = 本次 `parallax_ask` 调用的 `exec.callId`，由插件写入；宿主未提供 → `null`。**`card` 路径不做消息锚点强校验，不得因此拦截写入**（开工指令第 3 条、AC-08）。
- `asOf` = 答案返回时刻（ISO-8601，插件写入）。
- **决策 `confirmed:true` 只在用户实际作答时写入**；跳过、代理决策、`risk 0` 默认值一律不是 `true`（COMMISSION §4.4）。

### 2.4 返回

```json
{ "taskId": "uuid", "purpose": "elicit | confirm", "round": 3, "status": "eliciting | awaiting_confirm | confirmed | closed",
  "cardId": "string | null",
  "saved": [ { "qid": "q3", "optionId": "opt_a", "custom": false, "confirmed": true } ],
  "skipped": [ "q5" ], "deferred": [ "q7" ] }
```

### 2.5 错误码

`INVALID_ARGUMENT` · `NO_TASK` · `MULTIPLE_TASKS` · `NOT_ELICITING` · `NO_PROVIDER`（无 UI 应答者） · `DELEGATED_CALLER`（subagent 内不可问） · `CALLER_NOT_LIVE` · `ASK_ABORTED` · `ASK_TIMED_OUT` · `ASK_CANCELLED` · `INVALID_ANSWER` · `STATE_IO` · `STALE_ANCHOR`

所有错误：零写入；`message` 含首个违规项与字段路径；不回显题干全文以外的用户数据（题干本身只在 `message` 中以截断 120 字符形式出现，与 DSH `CONTEXT_SUMMARY_MAX_CHARS` 一致）。

### 2.6 共识确认卡（`purpose:'confirm'`）

- 用户选 `确认共识` → 写 decision `{ qid, topic:'共识确认', caseId:'consensus-confirm', optionId:'confirm', label:'确认共识', custom:false, source:'card', anchor:{kind:'card', cardId}, rev:1, asOf, confirmed:true, confirmEpoch:<task.confirmEpoch> }`。
- 用户选 `还需修改` → 写 decision `{ …, optionId:'revise', label:'还需修改', confirmed:true, confirmEpoch:<task.confirmEpoch> }`，并由**插件自动**把任务切回 `eliciting`（`round` 不变；不经 `set_status`，模型无需也不能调用 `set_status(eliciting)`）；返回 `{ outcome:'revise', status:'eliciting' }`，模型据此继续提修订问题。
- 跳过 / `ASK_CANCELLED` → 不写 decision，任务保持 `awaiting_confirm`（模型应重新发确认卡或等待用户正文回复）。
- `consensus-confirm` 且 `optionId:'confirm'` 的 decision 是 `set_status(confirmed)` 的确认证据（§4.1），且**必须与任务当前 `confirmEpoch` 相同**；每次发确认卡必须用新的 `qid`。旧 epoch 的确认决策只作历史记录，不构成证据。
- **文字回退的共识确认**：用户在正文回复"确认"时，模型调用 `record_text_decision { qid, topic:'共识确认', caseId:'consensus-confirm', optionId:'confirm', label:'确认共识' }`，插件按 §6 注入 `text_fallback` 锚点；拿不到有效锚点 → `STALE_ANCHOR`，不写入。模型**不得**用其它 `caseId` 的决策充当确认证据。
- **文字回退的"还需修改"**：用户在正文明确表示还要修改时，模型调用 `record_text_decision { qid, topic:'共识确认', caseId:'consensus-confirm', optionId:'revise', label:'还需修改' }`；插件同样按 §6 注入 `text_fallback` 锚点（拿不到 → `STALE_ANCHOR`，不写入），写入 `confirmed:true, confirmEpoch:<task.confirmEpoch>` 后由**插件自动**把任务切回 `eliciting`（`round`、`confirmEpoch` 不变；不经 `set_status`），返回 `{ outcome:'revise', status:'eliciting' }`。规则与确认卡路径完全一致。

## 3. `parallax_state`

### 3.1 动作表

| action | 必填入参 | 可选入参 | 效果 |
|---|---|---|---|
| `start` | `title ≤140` | `taskId`(uuid)、`mode` | 新建任务，`status='eliciting'`，`round=0`，`confirmEpoch=0`；同 workspace 已有 active 任务 → `ACTIVE_TASK_EXISTS` |
| `update_round` | `taskId` | `addRules[]`, `addFacts[]`, `open[]`, `nextFrontier[]`, `bumpRound:true` | **原子批处理**：全部校验通过后一次落盘；`bumpRound` 使 `round+1`；返回分配的 rule/fact id 与 revision。**不承载 `decisions[]`** |
| `record_text_decision` | `taskId`, `qid`, `topic ≤80` | `caseId?`, `optionId?`, `label ≤80`, `custom ≤500` | **仅文字回退**：插件注入 `source:'text_fallback'`、`anchor`（§6）、`confirmed:true`、`rev`、`asOf`；锚点校验失败 → `STALE_ANCHOR`，不写入；`caseId:'consensus-confirm'` + `optionId:'revise'` 时写入后插件自动回退 `eliciting` 并返回 `outcome:'revise'`（§2.6） |
| `record_rule` | `taskId`, `id`, `text ≤500` | — | 追加/替换 `rules[]`，同 id 覆盖并 `rev+1`；写入时 `confirmed:false` |
| `record_fact` | `taskId`, `id`, `claim ≤500`, `source` | `verifiedBy?` | 追加 `facts[]` |
| `set_open` | `taskId`, `entries:[{qid,title ≤140,dependsOn?[]}]` | `remove:[qid]` | 覆盖式更新 `open[]`（增/改经 `entries`，删经 `remove`） |
| `set_status` | `taskId`, `status` | — | 见 §4.1 状态机；进入 `awaiting_confirm` 时 `confirmEpoch+1`；`confirmed` 触发确认证据检查（含 `confirmEpoch` 匹配）；`set_status(eliciting)` 不是合法跃迁（回退只由 `consensus-confirm` + `optionId:'revise'` 的决策写入自动完成：确认卡或 `record_text_decision`，§2.6） |
| `resume` | `taskId` | — | **仅** `closed → eliciting`（其它状态 → `INVALID_TRANSITION`），`round` 不变，保留历史；返回续接卡并声明"历史状态，不构成执行授权" |
| `list` | — | `taskId` | 只读：返回任务摘要（不含题干） |
| `clear` | `taskId` | `confirm:true` | 删除状态文件；`confirm` 缺省 → `CONFIRM_REQUIRED` |

### 3.2 子项与决策条目

`update_round` 子项（模型可见入参）：

```json
{ "addRules": [ { "id": "r<n>", "text": "≤500" } ],
  "addFacts":  [ { "id": "f<n>", "claim": "≤500", "source": "path:line | URL | commit", "verifiedBy?": "…" } ],
  "open":      [ { "qid": "q<n>", "title": "≤140", "dependsOn?": ["q<n>"] } ],
  "nextFrontier": ["q<n>"], "bumpRound": true }
```

- `nextFrontier` 必须是 `open` 中 qid 的子集（代码校验）；`rules[]` 写入时 `confirmed:false`，任务进入 `confirmed` 时统一置 `true` 并记 `asOf`。

`record_text_decision` 决策条目（模型可见入参）：

```json
{ "qid": "q<n>", "topic": "≤80 必填", "caseId?": "…", "optionId?": "string", "label?": "≤80 | custom ≤500", "custom?": "string" }
```

- 插件补齐：`source:'text_fallback'`、`anchor`（§6）、`confirmed:true`、`rev`（同 `qid` 重现时递增）、`asOf`、`supersedes?`（指向被替代的 `rev`）。模型/工具入参中的 `anchor`、`confirmed`、`asOf`、`source` 字段**忽略**（不报错，不写入）。
- 决策条目**不允许**经 `update_round` 写入：原生决策只由插件从 `parallax_ask` 返回值写入，文字回退只走 `record_text_decision`（与 COMMISSION §4.1 一致）。
- 同 `qid` 再次出现必须 `rev` 递增且 `supersedes` 指向被替代的 `rev`；模型不能修改已确认决策，修订只能由同一 `qid` 的新一轮作答触发。

### 3.3 返回

- 通用：`{ action, taskId, status, round, confirmEpoch, applied: { decisions:n, rules:n, facts:n, open:n }, skillRegistered: boolean }`；`update_round` 另返回 `ids: { rules:[…], facts:[…] }, revision`；`parallax_ask purpose:'confirm'` 另返回 `outcome: 'confirm' | 'revise' | 'skipped'`。
- `record_text_decision`：另返回 `{ qid, rev, anchor: { kind:'text_fallback', seq, turn } }`（审计元数据，不含消息正文）。
- `list`：`{ tasks: [{taskId, title, status, round, decisions:n, open:n, updatedAt}] }`。

## 4. 状态机与调度

### 4.1 状态机

```
主线：eliciting ──set_status(awaiting_confirm)──▶ awaiting_confirm ──set_status(confirmed)※──▶ confirmed ──set_status(closed)──▶ closed
回退：awaiting_confirm ──写入 revise 决策（确认卡 或 record_text_decision，插件自动，§2.6）──▶ eliciting    // 不经 set_status；round 与 confirmEpoch 不变
续接：closed ──resume──▶ eliciting                                                                     // resume 唯一入口；round 不变
停止：eliciting | awaiting_confirm | confirmed ──set_status(closed)──▶ closed                              // 仅限用户要求停止（调用纪律；插件只校验状态）
```
合法跃迁表（插件按此校验；表中未列出的跃迁一律 `INVALID_TRANSITION`）：

| from ＼ to | `eliciting` | `awaiting_confirm` | `confirmed` | `closed` |
|---|---|---|---|---|
| `eliciting` | — | `set_status(awaiting_confirm)`；`confirmEpoch+1` | ✗ | `set_status(closed)` |
| `awaiting_confirm` | 仅 revise 决策写入后插件自动回退（确认卡 / `record_text_decision`，§2.6）；`set_status(eliciting)` → ✗ | — | `set_status(confirmed)`※ | `set_status(closed)` |
| `confirmed` | ✗（`resume` 亦拒绝） | ✗ | — | `set_status(closed)` |
| `closed` | `resume` | ✗ | ✗ | — |

- `set_status(closed)` 自 `eliciting`/`awaiting_confirm`/`confirmed` 均合法；"仅限用户要求停止/清除"是对模型的调用纪律（SKILL.md 约束），插件不校验用户意图。
- ※ 任务 `confirmed` 的前置（三者同时满足）：
  1. 当前 `status === 'awaiting_confirm'`；
  2. 存在**当前确认周期**的共识确认证据：一条 `caseId:'consensus-confirm'`、`optionId:'confirm'`、决策 `confirmed:true`、且 **`confirmEpoch === task.confirmEpoch`** 的 decision——`source:'text_fallback'` 者其锚点必须通过 §4.2 强校验（当前快照中最新 `user/message`、`seq ≥ openTurnStartSeq`），`source:'card'` 者不做消息强校验（`cardId` 可为 `null`）；
  3. 调用发生在当前开放轮次内（`ctx.agents.turnBoundaryOf(session).openTurnStartSeq !== null`）。
  任一不满足 → `STALE_ANCHOR`（证据无效、过期或 `confirmEpoch` 不匹配）或 `INVALID_TRANSITION`。
- **`confirmEpoch`（确认周期）**：`start` 时为 0；每次进入 `awaiting_confirm`（`set_status(awaiting_confirm)`）时 `+1`；`consensus-confirm` 决策由插件注入写入时的 `task.confirmEpoch`（§5）。`revise` 回退（确认卡或文字回退）、`set_status(closed)`、`resume` 都不回写已写决策的 `confirmEpoch`，因此旧周期的确认自然失效：`closed → resume → eliciting → awaiting_confirm` 后，旧证据因 epoch 不匹配被拒绝（AC-09）。模型入参中的 `confirmEpoch` 一律忽略。
- `awaiting_confirm → eliciting` **只**由 `revise` 决策写入自动完成（确认卡 `还需修改`，或 `record_text_decision` 写 `caseId:'consensus-confirm'` + `optionId:'revise'`，§2.6）；`set_status(eliciting)` → `INVALID_TRANSITION`。
- 进入 `confirmed` 时：`rules[].confirmed` 统一置 `true`，`asOf` = 进入时刻。任务 `confirmed` 后，除 `set_status(closed)`、`list`、`clear` 外的写动作一律 `INVALID_TRANSITION`（`resume` 仅接受 `closed`，见上表）。
- 其余跃迁（含非 `closed` 状态下的 `resume`、表中为 ✗ 的项）一律 `INVALID_TRANSITION`。
- `parallax_ask` 普通提问仅允许 `eliciting`（否则 `NOT_ELICITING`）；`purpose:'confirm'` 仅允许 `awaiting_confirm`。

### 4.2 锚点语义（对 COMMISSION §4.4 / AC-08 / AC-09 的冻结解释）

```json
"anchor": null | { "kind": "text_fallback", "messageId": "uuid", "seq": "integer", "turn": "integer" }
         | { "kind": "card", "cardId": "string | null" }
```
- `text_fallback`：**强校验**——`messageId` 必须是本次执行唯一一份 `await session.readEvents()` 快照中最新 `user/message`（`source.kind==='user'`）的 `id`，`seq` 一致，且 `seq ≥ ctx.agents.turnBoundaryOf(session).openTurnStartSeq`（当前开放轮次）；否则 `STALE_ANCHOR`。
- `card`：`cardId` = 本次 `parallax_ask` 工具调用的 `exec.callId`（宿主原生交互标识）或 `null`；**不做强校验，不得因此拦截写入**（开工指令第 3 条）。
- 模型传入的任何锚点值忽略；`set_status(confirmed)` 只接受 §4.1 ※所列两类确认证据。

### 4.3 batch 调度（§4.3 原文落地）

1. 过滤：`dependsOn` 未满足（前置 `qid` 无 decision）→ 不进本轮，记入 `deferred`。
2. 排序：`risk` 降序 → 选项数（信息熵）降序 → `qid` 升序。
3. `risk 0`：不问，以 `recommended` 项直接作答（`source:'card'`，`anchor:null`，`confirmed:false`）。
4. 取前 `batch` 题调用 `ask`；其余记入 `deferred`。

## 5. 状态文件（schemaVersion 2）

路径：`<dshHome>/parallax-architect/state/<workspaceId>/<taskId>.json`；`workspaceId` = 会话 cwd 的 sha256 前 16 位（不含明文路径）。`<dshHome>` 由插件自行解析（`@deepseek-ai/dsh-home-paths` 是官方插件各自的依赖，第三方 bundle 无法 import，SPIKE §9.5），顺序与官方 `resolveDshHome()` 一致：插件 `config.dshHome`（可选）> 非空 `$DSH_HOME`（展开 `~`）> `~/.dsh`（`<PKG>dsh-home-paths\README.md:34-35`）。

```json
{ "schemaVersion": 2, "taskId": "uuid", "workspaceId": "hex16", "title": "≤140",
  "status": "eliciting|awaiting_confirm|confirmed|closed", "round": 0, "confirmEpoch": 0,
  "createdAt": "ISO8601", "updatedAt": "ISO8601",
  "decisions": [ /* §2.3 / §3.2 */ ], "rules": [ { "id", "text", "confirmed", "asOf" } ],
  "facts": [ { "id", "claim", "source", "asOf", "verifiedBy?" } ],
  "open": [ { "qid", "title", "dependsOn?[]", "rev" } ], "nextFrontier": [ "string" ] }
```

决策条目字段：`{ qid, topic ≤80, caseId?, optionId: string|null, label ≤80|自定义 ≤500, custom, source: 'card'|'text_fallback', anchor: §4.2, rev ≥1, supersedes?, asOf, confirmed, confirmEpoch? }`；`confirmEpoch`（整数 ≥0）仅出现在 `caseId:'consensus-confirm'` 的决策上，由插件注入（§4.1）。

写入：`<file>.<pid>-<rand>.tmp` → `renameSync`；读侧校验 `schemaVersion===2`，不符 → `STATE_IO`。**禁止写入**：题干全文、提示词、聊天原文、凭据、完整工具入参。

## 6. 宿主上下文自动锚点（S4 实现）

```
anchorOf(session, ctx):
  events = await session.readEvents()        // 一次 execute 只取一份快照；禁止 snapshotEvents()（@deprecated，"new calls are prohibited"）
  for e of reverse(events):
    if e.type === 'user/message' && (e.data.source?.kind ?? 'user') === 'user':
      boundary = ctx.agents.turnBoundaryOf(session)
      if boundary.openTurnStartSeq === null || e.seq < boundary.openTurnStartSeq → STALE_ANCHOR
      return { kind:'text_fallback', messageId: e.data.id, seq: e.seq, turn: boundary.lastTurn }
  → STALE_ANCHOR
```
- 排除来源：`'user-question-reply'`、goal 续轮、`agent.inject()` 合成消息等一切 `source.kind !== 'user'`。
- 同一次 `execute` 内所有依赖事件日志的判断（锚点、轮次边界、续接检测）共用同一份 `readEvents()` 快照，保证判断一致。
- 依据：`dsh-session/src/session.ts:84-90`（`snapshotEvents` 废弃）、`:92-99`（`readEvents`）；`exec.agent.session`（`dsh-agent/src/runtime-types.ts:229-230`）。

## 7. 技能注册契约

```
ctx.skills.register({
  name: 'parallax-architect', description,
  source: 'runtime',                      // 必填：SkillSummary.source: SkillSource（dsh-skill/src/index.ts:77）；'runtime' 为合法值（:44）
  content: <skills/parallax-architect/SKILL.md 正文 ≤8,000 字符>,
  resourceBase: { kind: 'directory', path: <插件包内 skills/parallax-architect/ 的绝对路径，由 import.meta.url 推导> },
  provider: 'runtime',                    // 可省略：省略时注册表默认 RUNTIME_PROVIDER（:475-479）
})
```

- `invocation` 默认 `{modelInvocable:true, userInvocable:true}`。`resourceBase(directory)` 由宿主渲染为 "Base directory for this skill: <path>" 并指示模型按该目录解析相对路径、按需加载资源（`dsh-skill/src/index.ts:51-54, 211-239, 475-479`；技能工具返回 `resourceBase` + `content`，`dsh-tool-skill/src/index.ts:202-206`），因此 `references/*.md` 随 bundle 自动可达，**不手动复制**（P0.5 裁决 D1 方案 c）。
- `skills/` 必须列入 `package.json` 的 `files`，使发布包携带 `SKILL.md` 与 `references/`。
- 若宿主已存在同名 runtime skill，注册被忽略（仅 `logger.warn`，返回 no-op disposer，`dsh-skill/src/index.ts:471-474`），`register()` 返回值无法区分成败。**检测方式**：在 `execute` 内 `await ctx.skills.list({ scope: exec.agent, cwd })` 取 `name==='parallax-architect'` 的胜出项，`source==='runtime'` 即本包注册成功（`skillRegistered:true`），否则 `false`（project > runtime > user 跨层优先级；无 `scope` 的 `list()` 为空，SPIKE §1 运行态补证）。访问 `ctx.skills` 须在 `inject` 声明 `'skills'`（数组形式）或用 `ctx.get('skills')`。
- 仅凭 `source==='runtime'` 无法区分"本包注册成功"与"另一个 runtime skill 已占同名（first-wins）"。判定须**同时**满足：胜出项 `source==='runtime'` **且** `resourceBase.kind==='directory'` 且 `resourceBase.path` 等于本包 `skills/parallax-architect/` 的绝对路径（由 `import.meta.url` 推导，`path.resolve` 后比较）；不满足即 `skillRegistered:false` 并在首次调用时返回提示（委托方对 PR #3 的复核意见）。

## 8. 错误码总表

`INVALID_ARGUMENT` · `NO_TASK` · `MULTIPLE_TASKS` · `ACTIVE_TASK_EXISTS` · `NOT_ELICITING` · `INVALID_TRANSITION` · `CONFIRM_REQUIRED` · `STALE_ANCHOR` · `INVALID_ANSWER` · `NO_PROVIDER` · `DELEGATED_CALLER` · `CALLER_NOT_LIVE` · `ASK_ABORTED` · `ASK_TIMED_OUT` · `ASK_CANCELLED` · `STATE_IO`

## 9. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1 | 2026-12-30 | P0.5 冻结 |
| v1.1 | 2026-12-30 | 按委托方对 PR #2 的审议意见修订：① 恢复 `record_text_decision` 为 `parallax_state` 独立动作，`update_round` 不再承载 `decisions[]`，子项名对齐 COMMISSION §4.1（`addRules/addFacts/open/nextFrontier`）；② 决策 `source` 枚举改回 `card | text_fallback`（`card` = 原生结构化作答，当前 DSH 下为 `ask_user_question`），anchor `card.cardId` 来源明确为 `exec.callId`；③ 新增 §2.3 作答矩阵与 §2.6 共识确认卡（`purpose:'confirm'`、`caseId:'consensus-confirm'`），区分决策 `confirmed` 与任务 `confirmed`，消除 §4.1/§4.2 冲突；④ §6 改用 `await session.readEvents()`，`snapshotEvents()` 已废弃不得新调用；⑤ §7 技能注册改为 `content` + `resourceBase(directory)`，`skills/` 纳入 `files`（D1 方案 c）；⑥ 保留 `record_rule/record_fact/set_open` 单项便捷动作 |
| v1.2 | 2026-12-30 | 按委托方二审意见修订：① 确认卡 `还需修改` 由插件自动回退 `awaiting_confirm → eliciting`（§2.6、§3.1、§4.1 状态图），`set_status(eliciting)` 保持 `INVALID_TRANSITION`；② 新增确认周期 `confirmEpoch`（任务级，§5；`consensus-confirm` 决策级由插件注入），`set_status(confirmed)` 要求证据 `confirmEpoch === task.confirmEpoch`，`closed → resume` 后旧确认失效（§4.1；COMMISSION §4.4、AC-09）；③ §7 注册伪码补必填 `source:'runtime'`（`dsh-skill/src/index.ts:44,77,103-108`）；④ 通用返回增加 `confirmEpoch`，确认卡返回 `outcome` |
| v1.2（三审修订） | 2026-12-30 | 版本号不变：① 文字回退"还需修改"（`record_text_decision` 写 `caseId:'consensus-confirm'` + `optionId:'revise'`）与确认卡同样由插件自动回退 `eliciting`（§2.6、§3.1、§4.1）；② §4.1 新增合法跃迁表：`resume` 仅接受 `closed`，`set_status(closed)` 自 `eliciting`/`awaiting_confirm`/`confirmed` 均合法（对齐 `references/state-schema.md`、COMMISSION §4.1/§4.4）；③ 文首版本自述统一为 v1.2（历史记录保留旧号） |
| v1.2（门禁实测补注） | 2026-12-30 | 版本号不变（工具名、字段、返回、错误码、状态机均未改）：① §1 增"宿主校验边界"——普通 `register` 不校验入参，校验与剥离在插件代码层强制，返回值须为 lossless JSON；② §5 补 `<dshHome>` 解析顺序（插件自实现：`config.dshHome` > `$DSH_HOME` > `~/.dsh`）；③ §7 补 `skillRegistered` 检测方式（`list({ scope: exec.agent })` 胜出项 `source`）与 `inject 'skills'`；④ §7 `skillRegistered` 须同时比对 `resourceBase.path`，仅 `source==='runtime'` 不足以排除同名 runtime skill 占位（委托方复核意见）。依据 `docs/DSH-API-SPIKE.md` v1.3 §9（隔离环境运行态实测） |
