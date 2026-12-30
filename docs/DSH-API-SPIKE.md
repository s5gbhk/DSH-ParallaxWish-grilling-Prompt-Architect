# DSH API 探针报告（P0.5 / S1–S5）

- 版本：v1（2026-12-30）
- 目标 DSH 版本：**0.4.0-rc.2**（`Runtime.getVersion` 实测；`dsh/package.json:4`）
- 证据来源：DSH 安装包 `app.asar` 内只读源码 `dsh/node_modules/@deepseek-ai/`（下文 `<PKG>`，省略安装前缀），行号为该前缀下的文件行号；两个只读子代理调查（隔离 profile 加载路径、action card 形态）已并入。
- 性质：**纯静态源码探针**。未安装插件、未写 `~/.dsh`、未改本机配置。S4/S5 的运行态实测按方案 §7 在 P1 隔离 profile（临时 `DSH_HOME`）中进行，见 §7。

> 本文档冻结 `docs/TOOL-SCHEMA.md` v1；P1 不得偏离，若实测推翻任何结论，先修订两份文档再改代码。

## 0. 结论速览

| 探针 | 结论 | 决定 |
|---|---|---|
| S1 技能内嵌注册 | 可行：`ctx.skills.register()` 单文件、运行时加载；多文件 references 不能随 `register` 自动分发 | 技能正文单文件 ≤8,000 字符经 `register` 注册；references 留在 bundle 供手动放置（**需委托方确认**，见 §8） |
| S2 一次多题 ask | 可行：`ctx.userQuestions.ask()` 服务层**无题数上限**（仅要求 ≥1 题）；返回按题 `selected[]` + `custom?`；跳过 = `selected: []` | 保留 `batch∈[1,8]` 为插件自定策略；不需方案 §6.2 的 S2 fallback |
| S3 工具注册与原子批处理 | 可行：`ctx.tools.register(defineTool({...}))`；重名抛错；description 无长度上限；复合入参原子性由插件在 `execute` 内先校验后写入保证 | `parallax_ask` + `parallax_state` 两工具；全部校验通过才落盘 |
| S4 锚点自动读取 | 可行：`exec.agent.session.snapshotEvents()` 倒序取最新 `user/message`（`source.kind==='user'`），`id` 为 UUID，`seq` 单调；`ctx.agents.turnBoundaryOf(session).openTurnStartSeq` 判定轮次边界 | `text_fallback` 锚点由宿主上下文自动写入；跨轮/过期锚点拒绝 `STALE_ANCHOR` |
| S5 状态目录与原子写 | 可行：`dshHomePath('parallax-architect','state')`（`<PKG>dsh-home-paths\src\index.ts:161`），遵循 `$DSH_HOME`；同卷 `rename` 原子替换 | 路径 `~/.dsh/parallax-architect/state/<workspaceId>/<taskId>.json`；写 tmp + rename |

## 1. S1 技能内嵌注册

**问题**：插件能否用 `ctx.skills.register / registerProvider` 内嵌注册技能；多文件/references 支持与否；同名冲突行为；热更新。

**结论**：
- `ctx.skills.register(skill: SkillRegistration): () => void`（`<PKG>dsh-skill\src\index.ts:467-488`）。`SkillRegistration = Omit<SkillDefinition,'invocation'|'provider'> & {invocation?, provider?}`，`SkillDefinition extends SkillSummary {content; metadata?}`（`:95-108`）。默认 `invocation {modelInvocable:true, userInvocable:true}`、`provider 'runtime'`、rank 250（`RUNTIME_RANK`，`:28-32`；bundled 为 600）。
- 校验 `validateRuntimeSkill`（`:776-780`）：`name` 必须匹配 `SKILL_NAME=/^[a-z0-9]+(?:-[a-z0-9]+)*$/`（`:25`）、`description` 非空、`invocation` 合法，否则 `SkillError('SKILL_INVALID_DEFINITION')`。`parallax-architect` 合法。
- **单文件**：`content` 是一个字符串，`register` 不接受附属文件；`registerProvider`（`:418-456`）的 `get(candidate, {signal})` 可异步拼装内容（官方 `dsh-creation-recommendations\src\skill.ts:17-31` 用 `readFile(new URL('../skills/…md', import.meta.url))` 读包内文件后拼 JSON），但产物仍是**一份** content。
- **同名冲突**：同层同名 runtime skill **先注册者胜**，后到者 `warn runtime skill "<name>" ignored because it is already registered` 并返回 no-op disposer（`:467-488`）；provider 重名直接抛 `a skill provider named "<name>" is already registered`（`:418-456`）。两者均不覆盖对方。
- **热更新**：`register` 返回 disposer；插件重载即重新注册，无额外限制。

**限制**：
- references 不能作为独立技能文件自动分发；若把 references 全部拼进 content，受正文 ≤8,000 字符硬约束。
- 若宿主已存在同名 runtime skill（如用户手动放置），插件注册将被静默忽略（仅 warn）。

**决定**：P1 以 `ctx.skills.register({ name:'parallax-architect', description, content: <SKILL.md 正文>, source:'runtime' })` 注册；启动时若日志出现 ignored 警告，`parallax_state list` 的返回里带 `skillRegistered:false` 供模型感知。references 处理见 §8 裁决项 D1。

## 2. S2 一次多题 ask

**问题**：1–8 题、返回结构、跳过/留空/自定义/多选表达、`status`、`header`/推荐项、稳定 id。

**结论**：
- 服务：`ctx.userQuestions.ask(request: AskUserQuestionRequest): Promise<AskUserQuestionAnswer>`（`<PKG>dsh-user-questions\src\index.ts:365-369`）。`AskUserQuestionRequest = { questions: AskUserQuestionItem[]; agent?: Agent; signal?: AbortSignal } & ({wait?: {callId, timed?}} | {timeoutMs?: number})`（`:44-51`）。
- `AskUserQuestionItem { id; question; detail?; header?; options?: {label; description?}[]; multiSelect?: boolean; intent? }`（`<PKG>dsh-user-questions\src\types.ts:56-71`）。**选项只有 `label`/`description`，无 `id`、无 `recommended`、无 `risk`、无 `dependsOn`**——这些由插件自管，映射规则见 TOOL-SCHEMA §3.2。
- `validateAsk`（`index.ts:388-442`）：只要求 `questions.length ≥ 1`（否则 `EMPTY_QUESTIONS`）、intent 标签与选项一致、超时合法。**无题数上限**。
- 返回 `AskUserQuestionAnswer { answers: [{ id; selected: string[]; custom?: string }] }`（`types.ts:74-87`）。**跳过** = 该题 `selected: []`（`<PKG>dsh-client-ui-user-questions\src\client\question-reply.ts:94,105` "empty when the user skipped the question"）；**自定义** = `custom` 字符串（可伴随 `selected`，多选时）；**多选** = `selected` 多个 label。
- 用户关闭整张卡片（无 callId 的阻塞式请求）→ `ASK_CANCELLED`（`client\contract\slots.ts:110,114,297,598`）。
- 模型侧官方工具 `ask_user_question`（`<PKG>dsh-tool-ask-user\src\index.ts:39-120`）：参数 `questions[].{id, question, header?, options[].{label, description?}, multi_select?}`，无上限；推荐项约定 "put it first and append `(Recommended)` to that label"（`:60`）——与方案 §4.3 一致。
- 调用约束：`agent` 必须是 registry 中的活跃根 agent（`CALLER_NOT_LIVE`），subagent 来源拒绝（`DELEGATED_CALLER`，`index.ts:157-170`）；ask 期间发出 `agent/paused` / `agent/resumed`（`:371-386`）。
- 超时：不传 `timeoutMs` 则无限等待；传入须 1..2_147_483_647（`BAD_TIMEOUT`），超时抛 `ASK_TIMED_OUT`（`:441-470`）。上游 ParallaxWish 自实现 120 s 超时（`index.js:318-341`）同样可沿用。

**限制**：
- 服务层无上限 ≠ UI 无上限；Web/桌面答题卡对 >N 题的表现未实测（headless 无 UI，不能代替）。P1 隔离验证时记录 8 题实测截图。
- 无 UI 应答者（headless）→ `NO_PROVIDER`（`index.ts:474-477`）。

**决定**：`batch∈[1,8]` 保持为插件策略；不需方案 §6.2 S2 fallback。跳过/自定义/多选编码按 TOOL-SCHEMA §3.3 写入 `decisions`。

## 3. S3 工具注册、Schema 与原子性

**问题**：注册第二工具是否可行、复合入参能否单事务原子拒绝、工具说明长度限制。

**结论**：
- `ctx.tools.register(defineTool({...}))`，`ToolDefinition extends ToolSchema { output: ToolOutputDefinition; execute(args, exec: ToolRunContext): Promise<unknown>; timeoutMs?; host?: 'bound'|'explicit'|'independent'; … }`（`<PKG>dsh-tools\src\contracts.ts:57-122`）。`ToolOutputDefinition {schema; render(args, value): ContentBlock[]}`（`:19-26`）。
- `ToolExecutionInput.agent` "set by the agent loop"（`contracts.ts:252-287`）→ `execute(args, exec)` 内用 `exec.agent.session`（上游 `index.js:93` 同法）。
- 重名：`tool "<name>" is already registered in this scope`（`<PKG>dsh-tools\src\index.ts:55-57`）直接抛错，不静默。`parallax_ask`、`parallax_state` 与现有工具不冲突（本会话工具目录核对：无同名）。
- **description 无长度上限**（`dsh-tools` 内无相关校验；仅 MCP 导入工具有 `descriptionMaxLength`，`dsh-mcp-client\src\tool-loading.ts:46`）。参数校验由 `ToolArgsError`（`schema.ts:606`）在进入 `execute` 前完成。
- 原子性：DSH 不提供"多工具事务"。插件内 `execute` 必须**先完成全部校验（参数 + 状态机 + 锚点），再一次性写盘**；任何校验失败返回错误码且零写入。`update_round` 作为单 action 承载整批（见 TOOL-SCHEMA §4）。

**限制**：两个工具在同一 turn 内并发调用时需插件自行串行化（同一 taskId 的写入用内存锁 + 文件 rename）。

**决定**：两工具方案成立，不采用方案 §6.2 的"退化单工具"fallback。

## 4. S4 锚点自动读取与原生确认

**问题**：能否从 `ctx`/session 自动读取当前轮次与最新用户消息 ID；拒绝旧锚点/跨轮复用；原生确认交互返回结构；会话重启/恢复事件。

**结论**：
- **可以自动读取。** `session.snapshotEvents()` 返回事件日志（上游 `index.js:15-38` 用法：倒序找 `type==='user/message'` 且 `source.kind` 为空或 `'user'`）。事件信封 `SessionEvent { type; seq; time; data; ignorable? } & SurfaceIntent`（`<PKG>dsh-session\src\types.ts:499-522`）；`'user/message': UserMessage`（`:283-429`）；`UserMessage.id: MessageId`（UUID，`createMessage` 用 `randomUUID()`，`<PKG>dsh-llm\src\message.ts:246-253`）。→ 锚点三元组 `{ messageId: event.data.id, seq: event.seq, turn }`。
- **轮次边界**：`ctx.agents.turnBoundaryOf(session)` → `{ openTurnStartSeq, lastTurn, lastStepStartSeq, lastStepBoundary }`（投影 `turnBoundary`，`<PKG>dsh-agent\src\projection.ts:10-59`：`turn/start` 置 `openTurnStartSeq`，`turn/end` 清空）。官方用法 `ctx.agents.turnBoundaryOf(x.session).openTurnStartSeq !== null`（`dsh-api-session-controller\src\agent.ts:421` 等）。→ **跨轮拒绝规则**：`event.seq < openTurnStartSeq` 即旧锚点 → `STALE_ANCHOR`。
- 需排除的注入来源：`source.kind !== 'user'`（`'user-question-reply'`、goal 续轮、`agent.inject()` 合成消息等，`types.ts:283-429` 注释）。
- **原生确认交互返回结构**：`ask_user_question` 的答案就是结构化作答（§2），**没有独立的"确认交互 ID"**。action card 体系（`<PKG>dsh-action-cards\src\types.ts:52-56`）返回 `accepted | {settled, decision} | {refused} | {unconfirmed}`，亦无交互 ID；卡片 id = 含 fence 的 assistant 消息 id（`types.ts:11-12`）。→ 方案 §4.4 `anchor.card` 允许记录"宿主原生交互 ID 或 null"，实际能拿到的稳定标识只有 **用户消息 id（文本/ask 路径）** 与 **assistant 消息 id（卡片路径）**。
- **会话重启/恢复**：headless `--session-id` 续接须同 cwd、非 subagent、同 preset（`<PKG>dsh-headless\README.md:191`）；恢复后 `snapshotEvents()` 回放持久日志，锚点三元组可复核；ask 期间 `agent/paused`/`agent/resumed` 事件可用于检测"问题悬跨重启"（`index.ts:371-386`）。timed ask 的未答问题由 `userQuestions` 投影保留为 `continued`（`types.ts:89-97`）。

**限制**：
- 原生确认卡片若采用 action card，需配套浏览器侧插件才能有自定义按钮（见 §6）；仅 Host 只出 "Not now" fallback 卡。
- `anchor.kind==='card'` 的值在当前 DSH 下只能是 assistant 消息 id；"原生交互 ID" 概念保留为 `string | null`，不强校验。

**决定**：采用方案 fallback 的**加强版**——`text_fallback` 锚点由宿主上下文自动写入并强校验（最新用户消息 + 当前开放轮次）；`confirmed` 状态只能由 (a) 宿主上下文中带有效锚点的 `set_status(confirmed)`，或 (b) 原生确认交互（ask 答案 / 卡片 confirm）产生；模型入参中的 `anchor` 字段一律剥离。方案 AC-09 不需退让。

## 5. S5 状态目录可写性与原子写

**问题**：`~/.dsh/parallax-architect/state/` 可写、权限、Windows 原子 rename。

**结论**：
- 路径解析 API：`dshHomePath(...segments)`（`<PKG>dsh-home-paths\src\index.ts:161-163`，`join(resolveDshHome(), ...segments)`）；`resolveDshHome()` 优先级 显式配置 > `$DSH_HOME` > `~/.dsh`（`:127-136`，默认 `:71`）。官方先例：`dsh-llm-deepseek\src\upload-index.ts:118` 在 home 下自建子目录 `llm-deepseek/files-v3.json`。
- 插件在 Host 进程内运行，**不受工具沙箱（workspace-write）约束**；写 `~/.dsh` 属宿主权限，不是沙箱豁免。
- Windows 原子替换：同卷 `fs.renameSync(tmp, target)` 在 NTFS 上为原子替换（Node 在 Windows 用 `MoveFileEx(MOVEFILE_REPLACE_EXISTING)`）；tmp 必须与目标同目录。
- 隔离验证途径（子代理 spike-isolated-profile 结论）：临时 `$env:DSH_HOME` + `dsh plugin --profile <name> add <file:…>`，`dsh --profile <name> …` 或 `dsh headless …`（`<PKG>dsh-headless\README.md:33,87`）；`--patch <path>` 可重复、应用在 profile 层之后（`<PKG>dsh\src\args.ts:16-17,170`）；headless 禁用托管凭据库，API key 走环境变量/`.env`（`README.md:56`）。

**限制**：真实写入与 rename 实测留待 P1 隔离 profile；本机 `~/.dsh` 不动（开工指令）。

**决定**：状态文件 `dshHomePath('parallax-architect','state', <workspaceId>, <taskId>.json)`；写入 = 写 `<file>.<pid>-<rand>.tmp` → `renameSync`；读侧校验 `schemaVersion===2`。

## 6. 附：action card 作为"原生确认卡"的可行性（子代理 spike-action-card-client）

- 仅 Host 即可出卡：模型在 assistant 文本写 ```` ```action-card ```` fence，投影 admit，未知 kind 渲染 fallback 卡（标题+brief+唯一按钮 Not now，`<PKG>dsh-client-ui-action-cards\src\client\Card.tsx:130`）。**不注册浏览器侧 Body 就没有自定义按钮**。
- 自定义按钮需 client 半：`package.json` `"dsh": {"client": {"platform":"web","inject":["@deepseek-ai/dsh-client-locale","@deepseek-ai/dsh-client-ui-action-cards"]}}` + `exports["./client"]` + patch 一行（`<PKG>dsh-client-ui-creation-recommendations\package.json:24-38`）；第三方可单包双面（`dsh-agent-preset\skills\dsh-doc\references\ui-plugin.md:3-5`）。
- 投影只扫 assistant `text` 块（`<PKG>dsh-action-cards\src\projection.ts:75-77,112-114`）；工具输出中的 fence 不成卡；`record(agent, decision)` 只能对已存在卡片记 phase，**无 API 凭空创建提案**（`index.ts:259-264`）。
- **结论**：action card 路线需额外 client 包，超出方案 §4.1 工具表范围。P1 采用 `ask_user_question` 原生问答作为确认交互（已满足 `confirmed` 来源要求）；卡片路线记为后续可选增强，不进 P1 范围。

## 7. 隔离验证计划（P1 开工后执行，不在本阶段）

1. 临时 `DSH_HOME` + 专用 profile，`file:` 安装本地 bundle；`DSH_AGENTS_HOME`、`DSH_TELEMETRY_DISABLED` 一并设置。
2. `dsh headless --json` 跑确定性用例：S4 锚点读取（注入消息排除、跨轮拒绝）、S5 写盘 + rename、`NO_PROVIDER` 路径。
3. Web/桌面侧人工：8 题答题卡表现、跳过/自定义/多选编码、`--session-id` 续接后锚点复核。
4. 环境注意：子代理沙箱下 DSH exe 静默不执行；可用 `cmd /c "set ELECTRON_RUN_AS_NODE=1&& ""<exe>"" <args> 2>&1"`。

## 8. 未查明与需裁决事项

| # | 事项 | 建议 |
|---|---|---|
| D1 | S1 references 分发：`register` 单文件，无法自动附带 `references/*.md` | (a) 仅注册 SKILL.md 正文，references 留 bundle 供手动放置；(b) 用 `registerProvider` 把 references 拼进 content（受 8,000 字符约束，不可行）。**建议 (a)**，并修订 AC-06 为"正文自动注册 + references 随 bundle 分发" |
| D2 | 桌面 GUI 是否遵循 `$DSH_HOME`（源码 grep 无命中） | 隔离验证只用 headless/Web，不动桌面 profile |
| D3 | Web/桌面答题卡对 8 题的实际渲染 | P1 隔离验证项，不阻塞冻结 |
| U1 | `--patch` overlay 的 patch 文件 schema | 已知为 `- insert: - id/name/config` 列表（`compositions.md`），P1 实测 |
| U2 | 第三方 bundle 内 client 依赖包解析 | 仅卡片路线相关，P1 不涉及 |
