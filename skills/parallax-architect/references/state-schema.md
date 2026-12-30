# 持久化字段语义（融合技能参考 · 按需加载）

> 本文件为本项目原创（MIT，Copyright (c) 2026 dsh-parallax-architect contributors）。字段以 P0.5 冻结的 `docs/TOOL-SCHEMA.md` 为准；本文只解释模型该知道的部分。校验、长度、状态机、batch 强制、禁止字段过滤一律由插件代码（`src/store.js`）执行，不靠提示词自觉。

## 1. 原则

- **持久化只经 `parallax_state`**，且只存**最小结构化字段**；P0 纯技能阶段没有该工具，**不落盘、不写任何工作区文件**。
- 结构化 JSON 是事实源；Markdown 只是派生的可读稿。
- 只在决策被用户确认、轮次结束且用户实际作答、任务关闭或显式记录时写入；**未决内容不折叠成结论**。

## 2. 字段一览

| 字段 | 语义 | 约束 |
|---|---|---|
| `status` | `eliciting → awaiting_confirm → confirmed → closed` | `confirmed` 只能在 `awaiting_confirm` 设置，且须有宿主确认证据；`→ closed` 自 `eliciting`/`awaiting_confirm`/`confirmed` 均合法，仅限用户要求停止/清除（调用纪律）；`awaiting_confirm → eliciting` 仅由 `revise` 决策写入自动完成；`resume` 仅 `closed → eliciting` |
| `decisions[].topic` | 当时这道题在决定什么（取自问题的 header/topic，**不是完整题干**） | **必填**，≤80 字；让新会话看到 `{topic, label}` 就能理解决策含义 |
| `decisions[].caseId / optionId / label` | 场景标识 / 所选项 / 项的展示文本 | `optionId` 必须属于该 `caseId` 的选项集；`label` 与当时展示文本一致 |
| `decisions[].qid / rev / supersedes` | 发问题的轮次编号 / 修订号 / 被替代的旧记录 | 同一 `qid` 重问产生新 `rev` 并 `supersedes` 旧记录；模型**不能**修改已确认决策，修订只能由同一 `qid` 的新一轮作答触发 |
| `decisions[].source` | `card`（原生卡片，**插件代码直接写入**）或 `text_fallback`（文字回退，模型经 `record_text_decision` 写入） | 原生卡片决策模型不得代写 |
| `decisions[].anchor` | 插件自动注入的审计元数据 | **不接受模型传入**，不含消息正文。`card` 路径：记录宿主原生确认交互 ID，宿主未返回则 `null`，**不得因缺锚点而拦截原生卡片决策**；`text_fallback` 路径：必须带插件从宿主上下文提取的当前轮次/最新用户消息 ID，拿不到则不落盘 |
| `decisions[].confirmed` | 用户实际作答才为 `true` | 跳过、代理决策、默认值都不是 `true` |
| `rules[]` | 用户确认的约束/验收口径短句 | 只存用户确认的，不存模型推导的；`{id, text, confirmed, asOf}` |
| `facts[]` | 已核实且带来源的断言 | `{id, claim, source: path:line \| URL \| commit, asOf, verifiedBy}`；推测/假设只在会话里展示，**不写入** |
| `open[]` | 未决问题的标题与依赖 | `{qid, title ≤140 字, dependsOn[], rev}`；不含题干正文 |
| `nextFrontier[]` | 下一轮候选 `qid` | 必须与 `open` 的 qid 一致（代码校验） |

长度上限：`topic` ≤80、`title` ≤140、`label` ≤80 字。

## 3. `parallax_state` 动作（模型视角）

| 动作 | 何时用 | 要点 |
|---|---|---|
| `start {title, mode}` | 首轮（若 `parallax_ask` 未自动建任务） | 返回 `taskId` |
| `update_round {taskId, addRules?, addFacts?, open?, nextFrontier?}` | **每轮结束的首选**：一次提交本轮新增规则/事实与更新后的 `open`/`nextFrontier` | 单事务原子校验，任一子项非法**整批拒绝、不部分写入**；收到错误就修正后整批重发 |
| `record_rule` / `record_fact` / `set_open` | 单项便捷动作（是否保留由 P0.5 定） | 语义同 `update_round` 对应字段 |
| `set_status {taskId, toStatus}` | 复述共识后请求确认（`awaiting_confirm`）；用户确认后设 `confirmed`；用户要求停止 → `closed`。用户在确认卡选 `还需修改` 时插件自动回到 `eliciting`；用户在**正文**表示还需修改 → 调 `record_text_decision` 写 `caseId:'consensus-confirm'` + `optionId:'revise'`，插件同样自动回到 `eliciting`；模型**不要**也不能调用 `set_status(eliciting)` | `confirmed` 只接受 `caseId:'consensus-confirm'` 且与任务当前 `confirmEpoch` 一致的确认证据：原生确认卡（`parallax_ask purpose:'confirm'`，选项 `确认共识`/`还需修改`）由插件写入 `card` 锚点；用户正文回复"确认"则经 `record_text_decision` 由插件提取并强校验锚点。**模型无法也无需传入任何消息 ID、确认句或 `confirmEpoch`** |
| `record_text_decision {taskId, qid, topic, caseId?, optionId?, label?, custom?}` | **仅文字回退**（用户用正文文字作答时） | `topic` 必填；锚点由插件自动读取，无法验证则不写入并返回原因 |
| `resume {taskId}` / `list` / `clear` | 续接、列出、清除 | `resume`（仅 `closed` 可续接）返回历史状态（已确认决策含 `topic`、规则、事实来源、未决 frontier）并明确**"历史状态，不构成执行授权"**；已确认决策不重问 |

## 4. 禁止写入（任何文件、日志、issue、提交）

- 完整聊天记录、系统提示词/工具输出原文、用户上传文档或样稿全文、**完整题干**；
- 原始提示词全文与 Prompt-Architect 交付的提示词正文（只存在于当前会话输出）；
- 凭据、密钥、访问令牌、未脱敏的客户/私人资料；
- 模型未确认的推测、假设；大段引用文本（只存来源指针与一句摘要）。

`store.js` 对自由输入只做**尽力而为**的凭据模式检测（防呆兜底，不是安全边界）；命中则拒绝写入并提示改写，访谈可继续。用户开启"严格模式"时自由输入一律不落盘。

## 5. 锚点信任模型（一句话版）

模型不能"给自己签字"：`confirmed` 与 `text_fallback` 决策的用户消息锚点只能来自宿主上下文或原生确认交互的宿主返回值；模型传入的消息 ID、确认句或复用旧锚点一律拒绝。原生卡片决策按宿主返回记录，不因缺消息锚点被拦。
