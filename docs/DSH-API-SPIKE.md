# DSH API 探针报告（P0.5 / S1–S5）

- 版本：v1.3（2026-12-30；v1.1 按委托方对 PR #2 的一审意见修订，v1.2 按二审、三审意见补 `source:'runtime'`、确认卡/文字回退 `revise` 回退、`confirmEpoch` 与 §4.1 合法跃迁表，见 §8；**v1.3 补入 P1 门禁运行态实测记录 §9**，冻结契约 `TOOL-SCHEMA.md` 字段/返回/错误码不变）
- 目标 DSH 版本：**0.4.0-rc.2**（`Runtime.getVersion` 实测；`dsh/package.json:4`）
- 证据来源：DSH 安装包 `app.asar` 内只读源码 `dsh/node_modules/@deepseek-ai/`（下文 `<PKG>`，省略安装前缀），行号为该前缀下的文件行号；三路只读子代理调查（隔离 profile 加载路径、action card 形态、委托方引用核实）已并入。
- 性质：**P0.5 为静态源码探针**——每项结论可追溯到目标版本源码行号；未安装插件、未写 `~/.dsh`、未改本机配置。运行态实测是 **P1 开工后的隔离环境门禁**（委托方裁决 D2/D3，COMMISSION §6.5 AC-05/AC-07）：v1.3 已在临时 `DSH_HOME` 的隔离 headless/Web profile 完成 S1/S3/S4/S5 与 `--patch` overlay 实测（§9），**S2 答题卡渲染（D3）仍待隔离 Web 实测**；本机真实 `~/.dsh` 与桌面 profile 全程未动。

> 本文档冻结 `docs/TOOL-SCHEMA.md` v1.2；P1 不得偏离，若运行态实测推翻任何结论，先修订两份文档再改代码。

## 0. 结论速览

| 探针 | 结论 | 决定 |
|---|---|---|
| S1 技能内嵌注册 | 可行：`ctx.skills.register()` 以 `content` 注册正文；`SkillRegistration` 经 `SkillSummary` 继承 `resourceBase`（`kind:'directory'`），宿主渲染 "Base directory for this skill: <path>" 并指示模型按需加载相对路径资源（`<PKG>dsh-skill\src\index.ts:44, 51-54, 77, 81, 103-108, 211-239, 475-479`）；`source: SkillSource` 为**必填**（`:77`），`provider` 可省略 | 正文经 `register` 注册 + `resourceBase:{kind:'directory'}` 暴露包内 `skills/parallax-architect/`，`references/*.md` 随 bundle 自动可达；`skills/` 纳入 `files`（裁决 D1 方案 c）。**运行态通过（§9.1）**：模型经 `skill` 工具加载 runtime 注册技能，返回 `<skill_resources>` 基目录提示 + 正文 |
| S2 一次多题 ask | 可行：`ctx.userQuestions.ask()` 服务层**无题数上限**（仅要求 ≥1 题）；返回按题 `selected[]` + `custom?`；跳过 = `selected: []` | 保留 `batch∈[1,8]` 为插件自定策略；不需方案 §6.2 的 S2 fallback；headless 无 UI 时 `ask` 立即抛 `NO_PROVIDER`（§9.2）；8 题答题卡 UI 表现为 P1 门禁（D3，**待实测**） |
| S3 工具注册与原子批处理 | 可行：`ctx.tools.register(defineTool({...}))`；重名抛错；description 无长度上限；复合入参原子性由插件在 `execute` 内先校验后写入保证 | `parallax_ask` + `parallax_state` 两工具；全部校验通过才落盘。**运行态发现（§9.3）**：宿主对普通 `ctx.tools.register({parameters})` **不校验**模型入参，`INVALID_ARGS` 仅 `defineTool` 路径——代码层校验/剥离为硬要求 |
| S4 锚点自动读取 | 可行：`await session.readEvents()`（`snapshotEvents()` 已 `@deprecated`，"new calls are prohibited"）倒序取最新 `user/message`（`source.kind==='user'`），`id` 为 UUID，`seq` 单调；`ctx.agents.turnBoundaryOf(session).openTurnStartSeq` 判定轮次边界（`<PKG>dsh-agent\src\index.ts:261`）。阻塞式 `ask` 不在会话日志留事件，`card` 路径锚点只能取 `exec.callId` 或 `null` | `text_fallback` 锚点由宿主上下文自动写入并强校验；`card` 不强校验；跨轮/过期锚点拒绝 `STALE_ANCHOR`。**运行态通过（§9.4）**：`exec.agent.session.readEvents()` 最新用户消息 `{seq:9,id}` 与 `ctx.get('agents').turnBoundaryOf(session)` → `{openTurnStartSeq:5,lastTurn:1}` 一致 |
| S5 状态目录与原子写 | 可行：`dshHomePath('parallax-architect','state')`（`<PKG>dsh-home-paths\src\index.ts:161`），遵循 `$DSH_HOME`；同卷 `rename` 原子替换 | 路径 `~/.dsh/parallax-architect/state/<workspaceId>/<taskId>.json`；写 tmp + rename。**运行态通过（§9.5）**：tmp+rename（含覆盖已存在目标）在 Windows 隔离 home 通过；`@deepseek-ai/dsh-home-paths` 不可从第三方 bundle import，P1 按文档顺序自行解析（TOOL-SCHEMA §5 注） |

## 1. S1 技能内嵌注册

**问题**：插件能否用 `ctx.skills.register / registerProvider` 内嵌注册技能；多文件/references 支持与否；同名冲突行为；热更新。

**结论**：
- `ctx.skills.register(skill: SkillRegistration): () => void`（`<PKG>dsh-skill\src\index.ts:467-488`）。`SkillRegistration = Omit<SkillDefinition,'invocation'|'provider'> & {invocation?, provider?}`（`:103-108`），`SkillDefinition extends SkillSummary {content; metadata?}`（`:95-100`）——因此 `source: SkillSource` **必填**（`SkillSummary.source`，`:77`；`'runtime'` 为合法取值，`:44`），`provider` 可省略（省略时注册表默认 `'runtime'`）。默认 `invocation {modelInvocable:true, userInvocable:true}`、rank 250（`RUNTIME_RANK`，`:28-32`；bundled 为 600）。
- 校验 `validateRuntimeSkill`（`:776-780`）：`name` 必须匹配 `SKILL_NAME=/^[a-z0-9]+(?:-[a-z0-9]+)*$/`（`:25`）、`description` 非空、`invocation` 合法，否则 `SkillError('SKILL_INVALID_DEFINITION')`。`parallax-architect` 合法。
- **references 分发**：`SkillSummary.resourceBase?: SkillResourceBase`（`:81`），`SkillResourceBase = {kind:'directory'; path; host?} | {kind:'url'; url} | {kind:'opaque'; description}`（`:51-54`）。`register()` 以 `...skill` 展开保留 `resourceBase`（`:475-479`）。渲染技能内容时 `renderSkillContent`（`:190-202`）调用 `renderResourceHint`（`:211-239`），`directory` 类型输出：
  `Base directory for this skill: <path>` 与 `Resolve relative paths mentioned in this skill against the base directory before using them. Load referenced resources only as needed.`
  技能工具（`<PKG>dsh-tool-skill\src\index.ts`）的输出 schema 含 `name`、`provider`、`resourceBase`（三种形态，`directory` 含必填 `path`，`:142-180`）、`content`（`:178`），返回 `{name, provider, ...resourceBase, content}`（`:202-206`）——模型据此以 `path` 为基准按需读取 `references/*.md`。
- **同名冲突**：同层同名 runtime skill **先注册者胜**，后到者 `warn runtime skill "<name>" ignored because it is already registered` 并返回 no-op disposer（`:467-488`）；provider 重名直接抛 `a skill provider named "<name>" is already registered`（`:418-456`）。两者均不覆盖对方。
- **热更新**：`register` 返回 disposer；插件重载即重新注册，无额外限制。

**限制**：
- `content` 仍是单一字符串（SKILL.md 正文 ≤8,000 字符）；`references/` 不拼进正文，靠 `resourceBase` 目录按需读取。
- `resourceBase.path` 必须是发布包内的绝对目录（由 `import.meta.url` 推导）；`skills/` 必须列入 `package.json` 的 `files`，否则 tarball 不携带 `references/`。
- 若宿主已存在同名 runtime skill（如用户手动放置），插件注册将被静默忽略（仅 warn）。

**决定**：P1 以 `ctx.skills.register({ name:'parallax-architect', description, source:'runtime', content: <SKILL.md 正文>, resourceBase: { kind:'directory', path: <包内 skills/parallax-architect/> }, provider:'runtime' })` 注册（TOOL-SCHEMA §7；`source` 必填，`provider` 可省略）；`parallax_state` 返回 `skillRegistered` 供模型感知注册结果。references 不手动复制（裁决 D1 方案 c，§8）。

**运行态补证（v1.3，§9.1）**：插件在 `apply()` 内调用 `ctx.skills.register({ name, description, source:'runtime', content, resourceBase:{kind:'directory', path} })`（省略 `provider`）返回 disposer；同一进程内模型调用 `skill` 工具（`<PKG>dsh-tool-skill\src\index.ts:136`）加载该技能，返回 `<skill_content name=…>` + `<skill_resources>`（"Base directory for this skill: <path>" + "Resolve relative paths… Load referenced resources only as needed."）+ `<skill_instructions>` 正文。注意两点：① 插件自身在 apply 时无 `scope` 调用 `ctx.skills.list()/snapshot()/get()` 返回空目录（运行态实测 `listCount:0`）——模型侧可见性由 `dsh-tool-skill` 传 `{ cwd, signal, scope: agent }`（`:114-115`）决定；P1 判断 `skillRegistered` 应在 `execute` 内用 `ctx.skills.list({ scope: exec.agent, cwd })` 查 `name==='parallax-architect'` 的胜出项 `source==='runtime'`，不能只看 `register()` 返回值（重名时返回 no-op disposer，仅 `logger.warn`，`dsh-skill/src/index.ts:471-474`）；② 直接访问 `ctx.skills` 需在 `inject` 中声明 `'skills'`（未声明抛 `cannot get property "skills" without inject`），或用 `ctx.get('skills')`。

## 2. S2 一次多题 ask

**问题**：1–8 题、返回结构、跳过/留空/自定义/多选表达、`status`、`header`/推荐项、稳定 id。

**结论**：
- 服务：`ctx.userQuestions.ask(request: AskUserQuestionRequest): Promise<AskUserQuestionAnswer>`（`<PKG>dsh-user-questions\src\index.ts:365-369`）。`AskUserQuestionRequest = { questions: AskUserQuestionItem[]; agent?: Agent; signal?: AbortSignal } & ({wait?: {callId, timed?}} | {timeoutMs?: number})`（`:44-51`）。
- `AskUserQuestionItem { id; question; detail?; header?; options?: {label; description?}[]; multiSelect?: boolean; intent?: AskUserQuestionIntent }`（`<PKG>dsh-user-questions\src\types.ts:56-71`）。**选项只有 `label`/`description`，无 `id`、无 `recommended`、无 `risk`、无 `dependsOn`**——这些由插件自管，映射规则见 TOOL-SCHEMA §2.2。`intent` 为 `plan-review | approval` 两种展示意图（`types.ts:25-53`），"an intent changes presentation only, never the protocol"，本项目不使用。
- `validateAsk`（`index.ts:388-442`）：只要求 `questions.length ≥ 1`（否则 `EMPTY_QUESTIONS`）、intent 标签与选项一致、超时合法。**无题数上限**。
- 返回 `AskUserQuestionAnswer { answers: [{ id; selected: string[]; custom?: string }] }`（`types.ts:74-87`）。**跳过** = 该题 `selected: []`（`<PKG>dsh-client-ui-user-questions\src\client\question-reply.ts:94,105` "empty when the user skipped the question"）；**自定义** = `custom` 字符串（可伴随 `selected`，多选时）；**多选** = `selected` 多个 label。
- **阻塞式 ask 不落事件**：会话日志中 `source.kind==='user-question-reply'` 的 `user/message` 只由 `Remote answer()`（timed/continued 回复路径）注入（`index.ts:232-241`）；阻塞式 `ask`（本项目用法）直接把答案返回给工具调用，不写会话事件。因此原生作答的宿主标识只有工具调用的 `exec.callId`（`<PKG>dsh-tools\src\contracts.ts:253` `ToolExecutionInput.callId`）。
- 用户关闭整张卡片（无 callId 的阻塞式请求）→ `ASK_CANCELLED`（`client\contract\slots.ts:110,114,297,598`）。
- 模型侧官方工具 `ask_user_question`（`<PKG>dsh-tool-ask-user\src\index.ts:39-120`）：参数 `questions[].{id, question, header?, options[].{label, description?}, multi_select?}`，无上限；推荐项约定 "put it first and append `(Recommended)` to that label"（`:60`）——与方案 §4.3 一致。
- 调用约束：`agent` 必须是 registry 中的活跃根 agent（`CALLER_NOT_LIVE`），subagent 来源拒绝（`DELEGATED_CALLER`，`index.ts:157-170`）；ask 期间发出 `agent/paused` / `agent/resumed`（`:371-386`）。
- 超时：不传 `timeoutMs` 则无限等待；传入须 1..2_147_483_647（`BAD_TIMEOUT`），超时抛 `ASK_TIMED_OUT`（`:441-470`）。上游 ParallaxWish 自实现 120 s 超时（`index.js:318-341`）同样可沿用。

**限制**：
- 服务层无上限 ≠ UI 无上限；Web/桌面答题卡对 8 题的表现未实测（headless 无 UI，不能代替）。**P1 门禁（裁决 D3）**：隔离 Web/桌面实测 8 题渲染、提交、回填与 `ask` 写入并留证据；实测上限 <8 时按上限下调 `maxQuestions` 并同步修订文档，不得静默降级。
- 无 UI 应答者（headless）→ `NO_PROVIDER`（`index.ts:474-477`）。

**决定**：`batch∈[1,8]` 保持为插件策略；不需方案 §6.2 S2 fallback。作答编码矩阵见 TOOL-SCHEMA §2.3（`source:'card'`、`anchor:{kind:'card',cardId}`、决策级 `confirmed:true` 仅用户实际作答）。

## 3. S3 工具注册、Schema 与原子性

**问题**：注册第二工具是否可行、复合入参能否单事务原子拒绝、工具说明长度限制。

**结论**：
- `ctx.tools.register(defineTool({...}))`，`ToolDefinition extends ToolSchema { output: ToolOutputDefinition; execute(args, exec: ToolRunContext): Promise<unknown>; timeoutMs?; host?: 'bound'|'explicit'|'independent'; … }`（`<PKG>dsh-tools\src\contracts.ts:57-122`）。`ToolOutputDefinition {schema; render(args, value): ContentBlock[]}`（`:19-26`）。
- `ToolExecutionInput.agent` "set by the agent loop"、`callId: ToolCallId`（`contracts.ts:252-287`）→ `execute(args, exec)` 内用 `exec.agent.session`（上游 `index.js:93` 同法）与 `exec.callId`。
- 重名：`tool "<name>" is already registered in this scope`（`<PKG>dsh-tools\src\index.ts:55-57`）直接抛错，不静默。`parallax_ask`、`parallax_state` 与现有工具不冲突（本会话工具目录核对：无同名）。
- **description 无长度上限**（`dsh-tools` 内无相关校验；仅 MCP 导入工具有 `descriptionMaxLength`，`dsh-mcp-client\src\tool-loading.ts:46`）。
- **参数校验分两条路径**：`defineTool` 路径由 `ToolArgsError`（`INVALID_ARGS`，`<PKG>dsh-tools\src\schema.ts:462-481`，"Execute the tool after argument validation" `:515-520`）在进入 `execute` 前完成；**普通 `ctx.tools.register({ parameters })` 路径宿主不校验**——`batch.ts:93-101 parseArguments` 仅 `JSON.parse`（非法 JSON 原样作为字符串传入 "for tool-owned argument diagnostics"），运行态实测 `minLength`、`enum`、嵌套 `additionalProperties:false`、顶层多余键 `anchor`、`maxItems` 五类非法入参全部原样到达 `execute`（§9.3）。因此 P1 两工具要么用 `defineTool`，要么在 `execute` 入口按 TOOL-SCHEMA 自校验；模型入参中的 `anchor/confirmed/asOf/source` 剥离必须在代码层完成，`parameters` 里的 `additionalProperties:false` 只是给模型看的声明。
- 原子性：DSH 不提供"多工具事务"。插件内 `execute` 必须**先完成全部校验（参数 + 状态机 + 锚点），再一次性写盘**；任何校验失败返回错误码且零写入。`update_round` 作为单 action 承载整批（TOOL-SCHEMA §3）。

**限制**：两个工具在同一 turn 内并发调用时需插件自行串行化（同一 taskId 的写入用内存锁 + 文件 rename）。

**决定**：两工具方案成立，不采用方案 §6.2 的"退化单工具"fallback。

## 4. S4 锚点自动读取与原生确认

**问题**：能否从 `ctx`/session 自动读取当前轮次与最新用户消息 ID；拒绝旧锚点/跨轮复用；原生确认交互返回结构；会话重启/恢复事件。

**结论**：
- **可以自动读取。** `session.readEvents(fromSeq?, toSeqExclusive?): Promise<readonly SessionEvent[]>`（`<PKG>dsh-session\src\session.ts:92-99`，"Read an immutable snapshot of a half-open event sequence range. The range is captured when the call starts"）返回事件日志；**`snapshotEvents()` 已标 `@deprecated`——"Existing logic may remain unmigrated for now, but new calls are prohibited"（`:84-90`），新实现不得使用**（上游 `index.js:15-38` 的旧用法属存量逻辑）。一次 `execute` 只取一份快照，所有依赖事件日志的判断共用（TOOL-SCHEMA §6）。
- 事件信封 `SessionEvent { type; seq; time; data; ignorable? } & SurfaceIntent`（`<PKG>dsh-session\src\types.ts:499-522`）；`'user/message': UserMessage`（`:311`；注释 `:304-310` 说明 direct human prompt / `agent.inject()` / goal 续轮三者由 `source` 区分）；`UserMessage.id: MessageId`（UUID，`createMessage` 用 `randomUUID()`，`<PKG>dsh-llm\src\message.ts:246-253`）。→ 锚点三元组 `{ messageId: event.data.id, seq: event.seq, turn }`。
- **轮次边界**：`ctx.agents.turnBoundaryOf(session): TurnBoundaryProjection`（`<PKG>dsh-agent\src\index.ts:261`）→ `{ openTurnStartSeq, lastTurn, lastStepStartSeq, lastStepBoundary }`（`dsh-agent\src\types.ts:67-76`；投影 `turnBoundary`，`dsh-agent\src\projection.ts:10-59`：`turn/start` 置 `openTurnStartSeq`，`turn/end` 清空）。官方用法 `const boundary = this.ctx.agents.turnBoundaryOf(session)`（`dsh-api-session-controller\src\agent.ts:421`）。`exec.agent.session`：`dsh-agent\src\runtime-types.ts:229-230`。→ **跨轮拒绝规则**：`event.seq < openTurnStartSeq` 即旧锚点 → `STALE_ANCHOR`。
- 需排除的注入来源：`source.kind !== 'user'`（`'user-question-reply'`、goal 续轮、`agent.inject()` 合成消息等）。`MessageSourceMap` 为可合并扩展和类型，各生产者在自己模块声明 `kind`（`dsh-llm\src\message.ts:128-140`）。
- **原生确认交互返回结构**：`ask_user_question` 的答案就是结构化作答（§2），**没有独立的"确认交互 ID"**，且阻塞式 ask 不落会话事件。action card 体系（`<PKG>dsh-action-cards\src\types.ts:52-56`）返回 `accepted | {settled, decision} | {refused} | {unconfirmed}`，亦无交互 ID；卡片 id = 含 fence 的 assistant 消息 id（`types.ts:11-12`）。→ 方案 §4.4 `anchor.card` 允许记录"宿主原生交互 ID 或 null"，实际能拿到的稳定标识是 **本次工具调用的 `exec.callId`**（`dsh-tools\src\contracts.ts:253`），拿不到则 `null`。
- **会话重启/恢复**：headless `--session-id` 续接须同 cwd、非 subagent、同 preset（`<PKG>dsh-headless\README.md:191`）；恢复后 `readEvents()` 回放持久日志，锚点三元组可复核；ask 期间 `agent/paused`/`agent/resumed` 事件可用于检测"问题悬跨重启"（`index.ts:371-386`）。timed ask 的未答问题由 `userQuestions` 投影保留为 `continued`（`types.ts:89-97`）。

**限制**：
- 原生确认卡片若采用 action card，需配套浏览器侧插件才能有自定义按钮（见 §6）；仅 Host 只出 "Not now" fallback 卡。
- `card` 路径按方案与开工指令第 3 条**不做消息锚点强校验**；`cardId` 为 `exec.callId` 或 `null`，不得因缺锚点拦截写入。

**决定**（TOOL-SCHEMA v1.2 §2.3/§2.6/§4.1/§4.2/§6）：
- `text_fallback` 锚点由宿主上下文自动写入并强校验（`readEvents()` 快照中最新用户消息 + 当前开放轮次）；拿不到 → `STALE_ANCHOR`，不落盘。
- `card` 决策（原生作答）由插件从 `ask` 返回值直接写入，`anchor:{kind:'card',cardId}`，不强校验。
- 任务 `confirmed` 只能经 `set_status(confirmed)` 进入，且须有 `caseId:'consensus-confirm'` 的确认证据：`text_fallback` 来源者强校验，`card` 来源者（`purpose:'confirm'` 确认卡）不做消息强校验。模型入参中的任何锚点字段一律剥离。方案 AC-09 不需退让。

## 5. S5 状态目录可写性与原子写

**问题**：`~/.dsh/parallax-architect/state/` 可写、权限、Windows 原子 rename。

**结论**：
- 路径解析 API：`dshHomePath(...segments)`（`<PKG>dsh-home-paths\src\index.ts:161-163`，`join(resolveDshHome(), ...segments)`）；`resolveDshHome()` 优先级 显式配置 > `$DSH_HOME` > `~/.dsh`（`:127-136`，默认 `:71`）。官方先例：`dsh-llm-deepseek\src\upload-index.ts:118` 在 home 下自建子目录 `llm-deepseek/files-v3.json`。
- 插件在 Host 进程内运行，**不受工具沙箱（workspace-write）约束**；写 `~/.dsh` 属宿主权限，不是沙箱豁免。
- Windows 原子替换：同卷 `fs.renameSync(tmp, target)` 在 NTFS 上为原子替换（Node 在 Windows 用 `MoveFileEx(MOVEFILE_REPLACE_EXISTING)`）；tmp 必须与目标同目录。
- 隔离验证途径（子代理 spike-isolated-profile 结论）：临时 `$env:DSH_HOME` + `dsh plugin --profile <name> add <file:…>`，`dsh --profile <name> …` 或 `dsh headless …`（`<PKG>dsh-headless\README.md:33,87`）；`--patch <path>` 可重复（`--patch a.yml --patch b.yml`，"Never variadic"）、应用在 profile 层之后（`<PKG>dsh\src\args.ts:16-17,73-74,112-117,170`）；headless 禁用托管凭据库，API key 走环境变量/`.env`（`README.md:56`）。

**限制**：真实写入与 rename 已在隔离环境实测通过（v1.3，§9.5）；本机 `~/.dsh` 不动（开工指令）。桌面 GUI 是否遵循 `$DSH_HOME` 源码 grep 无命中——隔离验证只用 headless/Web（裁决 D2），桌面冒烟需单独授权。`@deepseek-ai/dsh-home-paths` 是各官方插件各自的依赖，**第三方 bundle 无法 `import`**（运行态 `Cannot find package '@deepseek-ai/dsh-home-paths'`，profile `node_modules` 下无 `@deepseek-ai/`），P1 需按其文档顺序自行解析：显式配置（插件 `config.dshHome`）> 非空 `$DSH_HOME`（展开 `~`）> `~/.dsh`（`<PKG>dsh-home-paths\README.md:34-35`；官方先例 `dsh-agent-instructions/src/config.ts:123`、`dsh-anonymous-user-id/src/index.ts:58` 均带 `config.dshHome` 入口）。

**决定**：状态文件 `dshHomePath('parallax-architect','state', <workspaceId>, <taskId>.json)`；写入 = 写 `<file>.<pid>-<rand>.tmp` → `renameSync`；读侧校验 `schemaVersion===2`。

## 6. 附：action card 作为"原生确认卡"的可行性（子代理 spike-action-card-client）

- 仅 Host 即可出卡：模型在 assistant 文本写 ```` ```action-card ```` fence，投影 admit，未知 kind 渲染 fallback 卡（标题+brief+唯一按钮 Not now，`<PKG>dsh-client-ui-action-cards\src\client\Card.tsx:130`）。**不注册浏览器侧 Body 就没有自定义按钮**。
- 自定义按钮需 client 半：`package.json` `"dsh": {"client": {"platform":"web","inject":["@deepseek-ai/dsh-client-locale","@deepseek-ai/dsh-client-ui-action-cards"]}}` + `exports["./client"]` + patch 一行（`<PKG>dsh-client-ui-creation-recommendations\package.json:24-38`）；第三方可单包双面（`dsh-agent-preset\skills\dsh-doc\references\ui-plugin.md:3-5`）。
- 投影只扫 assistant `text` 块（`<PKG>dsh-action-cards\src\projection.ts:75-77,112-114`）；工具输出中的 fence 不成卡；`record(agent, decision)` 只能对已存在卡片记 phase，**无 API 凭空创建提案**（`index.ts:259-264`）。
- **结论**：action card 路线需额外 client 包，超出方案 §4.1 工具表范围。P1 采用 `ask_user_question` 原生问答作为确认交互（`purpose:'confirm'` 确认卡，TOOL-SCHEMA §2.6）；卡片路线记为后续可选增强，不进 P1 范围。

## 7. 隔离验证（v1.2 计划 → v1.3 执行记录）

计划（v1.2）：① 临时 `DSH_HOME` + 专用 profile，`file:`/`link:` 安装本地 bundle；只用 headless/Web，不动桌面 profile；② `dsh headless --json` 跑确定性用例（S4/S5/`NO_PROVIDER`/`resourceBase`）；③ Web 侧人工：8 题答题卡表现、`--session-id` 续接后锚点复核、`--patch` overlay schema；④ 环境注意：子代理沙箱下 DSH exe 静默不执行。

执行状态（v1.3，2026-12-30，详见 §9）：

| 项 | 状态 | 证据 |
|---|---|---|
| 隔离 profile 加载（临时 `DSH_HOME`，`link:` 安装探针 bundle） | 通过 | §9.0 |
| S1 runtime 技能注册 + 模型侧 `skill` 工具加载 + `resourceBase` 提示 | 通过 | §9.1 |
| S2 `NO_PROVIDER` 路径（headless 无 UI） | 通过 | §9.2 |
| S3 宿主对工具入参的校验边界 | 已查明（不校验） | §9.3 |
| S4 `readEvents()` 锚点读取 + `turnBoundaryOf` 轮次边界 | 通过 | §9.4 |
| S5 写盘 + tmp→rename（含覆盖） | 通过 | §9.5 |
| D2 `--patch` overlay 覆盖 `dsh-parallax` 的 `config.guide` | 通过 | §9.6 |
| `--session-id` 续接后锚点复核 | 见 §9.4 末行 | §9.4 |
| D3 8 题答题卡渲染/真实 `ask` 返回结构（隔离 Web） | **待实测**（自动化浏览器访问未获授权，见 §9.7） | — |
| `references/interview-protocol.md` 经相对路径被模型加载 | 未单测（`resourceBase` 提示文本已实测，加载属模型行为） | — |

## 8. 裁决记录（委托方 2026-12-30 审议 PR #2）

| # | 事项 | 裁决 / 现状 |
|---|---|---|
| D1 | S1 references 分发 | **已裁决：方案 c**——正文经 `content` 注册，`references/` 经 `resourceBase:{kind:'directory'}` 随 bundle 可读；`skills/` 纳入 `package.json` `files`；AC-06 相应修订 |
| D2 | 桌面 GUI 是否遵循 `$DSH_HOME` | **已裁决**：自动化验证一律用临时 `DSH_HOME` 的 headless/Web，不碰真实桌面 profile；桌面端状态记"未验证"，桌面冒烟需单独授权门禁 |
| D3 | Web/桌面答题卡对 8 题的实际渲染 | **已裁决：P1 放行门禁**——不阻塞 P0.5 冻结，但 8 题未实测前 AC-07 不得判通过；实测上限 <8 时按上限下调 `maxQuestions` 并修订 TOOL-SCHEMA/ACCEPTANCE/SKILL 后再验收，不得静默降级 |
| U1 | `--patch` overlay 的 patch 文件 schema | 已知为 `- insert: - id/name/config` 列表（`compositions.md`），P1 隔离实测 |
| U2 | 第三方 bundle 内 client 依赖包解析 | 仅卡片路线相关，P1 不涉及 |

同次审议要求修正的四项（均已在 v1.1 落实）：S1 漏掉 `resourceBase`（§1）；冻结契约缺 `record_text_decision` 且动作名/来源名与 COMMISSION/SKILL 不一致（TOOL-SCHEMA v1.1 ①②）；`ask` 的确认语义与锚点强校验自相矛盾（TOOL-SCHEMA §2.3/§2.6/§4.1）；`snapshotEvents()` 已废弃（§4、TOOL-SCHEMA §6）。

二审（同日）要求修正的三项已在 v1.2 落实：确认卡 `revise` 由插件自动回退 `eliciting`，`set_status(eliciting)` 保持非法（TOOL-SCHEMA §2.6/§3.1/§4.1）；确认证据绑定 `confirmEpoch`，`closed → resume` 后旧确认失效（TOOL-SCHEMA §4.1/§5、COMMISSION §4.4、AC-09）；注册伪码补必填 `source:'runtime'`（TOOL-SCHEMA §7、本文 §1）。

三审（同日）要求修正的四项亦已在 v1.2 落实：文字回退"还需修改"（`record_text_decision` 写 `caseId:'consensus-confirm'` + `optionId:'revise'`）与确认卡同样由插件自动回退 `eliciting`（TOOL-SCHEMA §2.6/§3.1/§4.1）；本文与 TOOL-SCHEMA 的当前版本自述统一为 v1.2（历史变更记录保留旧号）；TOOL-SCHEMA §4.1 新增合法跃迁表——`resume` 仅接受 `closed`，`set_status(closed)` 自 `eliciting`/`awaiting_confirm`/`confirmed` 均合法，与 `references/state-schema.md`、COMMISSION §4.1 对齐；COMMISSION §4.4 示例把决策级 `confirmEpoch` 移到 `consensus-confirm` 决策上并使任务 `confirmEpoch` 一致。

## 9. P1 门禁运行态实测记录（v1.3，2026-12-30）

本节记录 P1 开工前在**隔离环境**执行的运行态探针结果，为 AC-05 运行态部分与 D2 门禁提供证据。所有路径为占位符；原始事件流与探针 JSON 保存在受托方工作区 `_work/p1-gate/evidence/`（不入库：含本机绝对路径）。

### 9.0 环境与方法

- 目标：DSH `0.4.0-rc.2`（Desktop 安装包内 `app.asar`，同 §头部版本）；Windows 11；PowerShell 5.1 驱动。
- 隔离：`DSH_HOME=<临时目录>\home`、`DSH_AGENTS_HOME`/`DSH_TELEMETRY_DISABLED` 同设；`dsh --profile web --dump-config` 物化出 `profiles/headless` 与 `profiles/web`；`dsh plugin --profile <p> add link:<仓库>` + `link:<探针 bundle>`；本机真实 `~/.dsh`、Desktop profile 全程未动。
- LLM：本地确定性 mock（Anthropic Messages 协议，按脚本回放 `tool_use`），**不调用真实模型**；探针 bundle `p1gate-probe` 注册 `p1gate_probe`（S4/S5）、`p1gate_ask8`（S2）、`p1gate_schema`（S3）三个工具并在 `apply()` 内做 S1 注册。
- 运行：`dsh --profile headless --json --approval-policy never "<prompt>"`、`dsh --profile web --no-open --port <n>`；每次运行捕获 NDJSON 事件流。
- 教训（写进 P1 实现约束）：① 工具返回值必须是无 `undefined` 的 lossless JSON，否则宿主拒绝 `ToolOutputError: … value is not lossless JSON`（`INVALID_TOOL_OUTPUT`）——P1 返回前 `JSON.parse(JSON.stringify(value))`；② `inject` 只接受**数组**形式（`{ required, optional }` 对象会被当成服务名，插件永远 `pending (waiting for services: required, optional)`），可选服务用 `ctx.get(name)`；③ PowerShell 调用 Electron 必须经管道（`| Out-String`）才会等待并拿到 `$LASTEXITCODE`。

### 9.1 S1 技能内嵌注册 — 通过

- `apply()` 内 `ctx.skills.register({ name:'p1gate-skill-probe', description, source:'runtime', content:<SKILL.md 4,497 字符>, resourceBase:{kind:'directory', path:<仓库>/skills/parallax-architect} })` → `ok:true`，返回 `function`（disposer）。
- 模型侧：mock 触发 `skill({ name:'p1gate-skill-probe' })` → `tool_result` 为 `<skill_content name="p1gate-skill-probe"><skill_resources>Base directory for this skill: <仓库>/skills/parallax-architect\nResolve relative paths mentioned by this skill against the base directory before using them. Load referenced resources only as needed.</skill_resources><skill_instructions>…SKILL.md 全文…`（`status:"completed"`）。
- 插件自身无 `scope` 的 `list()/snapshot()` 为空（`listCount:0`、`snapshot:{skills:[],complete}`、`get()→undefined`）——模型可见性走 `dsh-tool-skill` 的 `{scope: agent}` 视图（§1 运行态补证）。
- 命名冲突（静态）：同层同名 runtime 技能 first-wins，后者 `logger.warn("runtime skill \"<name>\" ignored because it is already registered")` 并返回 no-op disposer（`<PKG>dsh-skill\src\index.ts:471-474`）；跨层：project > runtime > user（`:460-462`）。热更新：runtime 条目随插件 apply/dispose 存活，无文件监听；动态目录才需 `registerProvider` + `control.invalidate()`。额外权限：无；只需 `inject` 含 `'skills'`。

### 9.2 S2 一次多题 ask — headless 路径通过；答题卡 UI 待实测

- `ctx.userQuestions.ask({ questions:<8 题各异形态>, agent: exec.agent, signal: exec.signal, timeoutMs: 15000 })` 在无 UI 的 headless profile 中 1 ms 内抛 `UserQuestionError{ code:'NO_PROVIDER', message:'no user-questions answerer accepted the request' }`；`ask` 为函数、`providers()` 非函数。
- 服务层错误码全集（`<PKG>dsh-user-questions\src\index.ts`）：`BAD_TIMEOUT`(:65-66)、`ASK_TIMED_OUT`(:317)、`NO_PROVIDER`(:328)、`EMPTY_QUESTIONS`(:392-393 "requires at least one question")、`BAD_INTENT`(:414-421，审批题不支持 `multiSelect` :427-428)、`BAD_ANSWER`(:224-230，答案批次必须对每题恰好一次)、`CALLER_NOT_LIVE`(:358)、中止 `ask_user_question was aborted before the user answered`(:72)；答案来源 `source:{ kind:'user-question-reply', callId, outcome:'answered' }`(:233)。**无题数上限**。
- Web profile 的答题卡由客户端插件 `@deepseek-ai/dsh-client-ui-user-questions`（`<PKG>dsh-web-app\cordis.patch.yml:594-595`）在浏览器内提供，服务端无 REST 端点可代替人工作答——D3 必须在浏览器实测（§9.7）。

### 9.3 S3 工具注册与入参校验边界 — 已查明：普通 `register` 不校验

- `p1gate_schema` 以 `parameters:{ type:'object', properties:{ taskId:{type:'string',minLength:3}, update_round:{ type:'object', additionalProperties:false, properties:{ addRules:{type:'array',items:{type:'string'},maxItems:2}, toStatus:{type:'string',enum:[…]} }, required:['toStatus'] } }, required:['taskId','update_round'], additionalProperties:false }` 注册，`execute(args)` 原样回显。
- 四次调用全部 `reachedExecute:true` 且 `args` 原样：① `taskId:"ab"`（违反 minLength）；② `update_round.toStatus:"bogus"` + 嵌套多余键 `extra` + 顶层多余键 `anchor:"model-supplied"`；③ `addRules` 3 项（违反 maxItems）；④ 合法入参。宿主均 `status:"completed"`，无 `INVALID_ARGS`。
- 结论：`INVALID_ARGS`/`ToolArgsError` 只在 `defineTool` 包装下触发（`<PKG>dsh-tools\src\schema.ts:462-520`）；通用批次路径 `parseArguments` 仅 JSON 解析（`batch.ts:93-101`）。LM 层的 `INVALID_TOOL_ARGUMENTS` 只针对"不是 JSON / 不是对象"（`<PKG>dsh-llm-deepseek\src\translate.ts:94-127`），且在默认重试码表内（`dsh-llm\src\retry-policy.ts:21`）。重名注册抛 `tool "<name>" is already registered in this scope`（`dsh-tools\src\index.ts:55-57`）。
- 对 P1 的硬约束：`parallax_ask`/`parallax_state` 在 `execute` 入口做字段白名单、类型/枚举/长度、状态机与锚点校验，校验全部通过才写盘；模型传入的 `anchor/confirmed/asOf/source` 一律剥离；`update_round` 原子性完全由插件保证（宿主无事务）。

### 9.4 S4 锚点自动读取 — 通过

- `exec` 键：`token, callId, rootCallId, name, signal, agent, toolStep, definition, deferContext, concludeTurn, arguments`；`exec.callId === exec.rootCallId === 'toolu_mock_1'`。
- `await exec.agent.session.readEvents()` → 18 条事件；倒序首条 `user/message`（`data.source.kind==='user'`）→ `{ seq:9, id:<uuid>, hasContent:true }`（事件 `data` 无 `turn` 字段）。
- `ctx.get('agents').turnBoundaryOf(session)` → `{"openTurnStartSeq":5,"lastStepStartSeq":7,"lastStepBoundary":{"kind":"start","seq":7},"lastTurn":1}`；`seq 9 ≥ openTurnStartSeq 5` → 锚点属当前开放轮次，`turn = lastTurn = 1`。与 TOOL-SCHEMA §6 的伪码一致；跨轮规则 `event.seq < openTurnStartSeq → STALE_ANCHOR` 可直接落地。
- 服务名确认：`ctx.agents`（`<PKG>dsh-agent\src\index.ts:196` 注释、`:221 super(ctx,'agents')`）；直接 `ctx.userQuestions` 无 inject 抛 `cannot get property "userQuestions" without inject`，`ctx.get(n)` 对 `agents/userQuestions/skills/systemPrompt/tools` 均返回服务。
- `--session-id` 续接（跨进程）：`dsh --profile headless --json --session-id <已持久会话 id> "<新指令>"` 后 `readEvents()` 回放 59 条持久事件（首轮 4 次工具调用 + 本轮），最新用户消息 `{seq:55, id:<新 uuid>, turn:null}`，`turnBoundaryOf` → `{"openTurnStartSeq":52,"lastStepStartSeq":54,"lastStepBoundary":{"kind":"start","seq":54},"lastTurn":3}`；`55 ≥ 52` 锚点属当前轮，首轮锚点 `seq 9 < 52` → 按规则判 `STALE_ANCHOR`。会话重启不丢失锚点三元组所需数据；续接须同 cwd（`dsh-headless/README.md:191`，实测 cwd 不变即可）。

### 9.5 S5 写盘与原子 rename — 通过

- 在 `<DSH_HOME>\p1gate-evidence\` 下：`mkdir -p`、写 `<file>.<pid>-<rand>.tmp`、`renameSync(tmp, target)`、再次写 tmp 后 `renameSync` **覆盖已存在目标**、读回校验、清理——8/8 步通过（Windows NTFS 同目录 rename 为原子替换）。
- `import '@deepseek-ai/dsh-home-paths'` 失败：`Cannot find package '@deepseek-ai/dsh-home-paths' imported from <探针 bundle>` → P1 自实现解析顺序（§5 限制段）。

### 9.6 D2 `--patch` overlay — 通过

- `dsh --profile headless --dump-config --patch <overlay.yml>`，overlay 内容 `- id: parallax\n  config:\n    guide: false`；输出出现 `# == dsh-parallax, patched by <overlay.yml>` 且该项 `config.guide: false` 已合并，其余条目（含 `p1gate-probe`）不变。patch 文件 schema 即 `- insert/- id/config` 列表（U1 关闭）。

### 9.7 未完成项：D3 答题卡（隔离 Web）

- 隔离 Web profile（`dsh --profile web --no-open --port <n>`，带 token 的本机 URL）已可启动并加载 `p1gate-probe`；但自动化操作浏览器需 Computer Use 对 Edge 的访问授权，本轮请求超时未获授权（按规则不自动重试）。D3 需：① 委托方授权后由受托方在隔离 Web 自动化点击；或 ② 委托方本人打开隔离 URL（mock 会触发 8 题 `p1gate_ask8`，作答结构将落到 mock 请求日志）；或 ③ 维持"待实测"，AC-07 不判通过直至完成。P0.5 其余出口条件已满足。

### 9.8 P1 实现复验（真实插件，2026-12-30）

- 用仓库真实 bundle（`index.js` + `src/`）替换探针 bundle，`dsh plugin add <仓库>` 链接进同一隔离 `headless` profile；mock LLM 脚本依次调用 `parallax_state start → update_round（合法）→ update_round（`nextFrontier` 越界）→ parallax_ask（新 qid）→ record_text_decision → set_status(awaiting_confirm) → set_status(confirmed) → list`，断言脚本 21/21 通过（`_work/p1/verify/assert-gate.mjs`）。
- 关键结果：`skillRegistered:true`（§7 检测口径在真实宿主成立）；非法 `update_round` 返回 `INVALID_ARGUMENT`（`nextFrontier[0]: subset`）且零写入；`parallax_ask` 无作答方 → `NO_PROVIDER` 零写入；`record_text_decision` 锚点 `{kind:'text_fallback', seq:8, turn:1}` 由宿主上下文自动写入；无证据 `set_status(confirmed)` → `STALE_ANCHOR`，状态保持 `awaiting_confirm`；落盘文件无禁止键、`schemaVersion 2`、无 `.tmp` 残留；8 次工具调用输出均为无损 JSON。
- 实现注记：宿主 Cordis 对未在 `inject` 声明的服务做属性访问会抛 `cannot get property "skills" without inject`；`ctx.get('skills')`/`ctx.get('agents')` 按名查找不受此限。P1 代码一律先走 `ctx.get`，`inject` 维持上游的 `['tools','userQuestions','systemPrompt']` 不变（`skills`/`agents` 缺失时只降级为不注册内嵌技能/`STALE_ANCHOR`，不阻断 `parallax_review`）。
- 仍待 D3：8 题答题卡在隔离 Web 的实测（§9.7），AC-07 不判通过。
