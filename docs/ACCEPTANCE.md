# 验收记录（ACCEPTANCE）

> 对应 `docs/COMMISSION.md` §6.5 的 AC-01–AC-15。每项 AC 在对应阶段完成时填入状态与证据链接；**未填写的视为未验收**。
> 本文件（及仓库其它文档）不得含本机绝对路径、Windows 用户名、私有 URL 或凭据；`node scripts/check-docs-sanitize.mjs` 在 CI（`.github/workflows/ci.yml`）中强制检查。
> CI 只跑确定性检查；真实 LLM 行为只在第 3 节"人工评测"记录，不阻塞 CI。

状态取值：`待验收` / `通过` / `未通过` / `阻塞`（阻塞须写明原因与待裁决事项）。

## 1. AC 勾选表

| 编号 | 阶段 | 状态 | 证据（命令输出 / PR / CI / 截图链接） | 备注 |
|---|---|---|---|---|
| AC-01 | P0 | 待验收 | 仓库 <https://github.com/s5gbhk/DSH-ParallaxWish-grilling-Prompt-Architect>（公开，fork 自 `misakadengdeng/DSH-ParallaxWish`，默认分支已设为 `parallax-architect`）；`git describe --tags --exact-match parallax-architect` → `v0.5.0-beta.1`；`main` = `origin/main` = `80c02b2`（未动）；本地 `upstream` → `https://github.com/misakadengdeng/DSH-ParallaxWish.git`，`origin` → fork | 公开 fork；默认分支 `parallax-architect`；`main` 未被产品代码覆盖；upstream remote 正确 |
| AC-02 | P0 | 待验收 | `git merge-base --is-ancestor 711fa1fe… parallax-architect` 退出码 0，`parallax-architect` 与 `feat/p0-skeleton` 均始于 `711fa1fe`（tag `v0.5.0-beta.1`）；`main` 仍为 `80c02b2` | 产品分支基于 `v0.5.0-beta.1`（`711fa1fe…`）；未把 `main` 的 0.4.0-alpha.2 误作基座 |
| AC-03 | P0 | 待验收 | 本地 `node scripts/check-licenses.mjs` → 8 passed, 0 failed（files-exist / licenses-dir-contents / sha256sums-match / lock-license-mapping / license-content-markers / notices-content-markers / package-json-license / root-license-statement）；P0 PR #1 <https://github.com/s5gbhk/DSH-ParallaxWish-grilling-Prompt-Architect/pull/1>，检查页 <https://github.com/s5gbhk/DSH-ParallaxWish-grilling-Prompt-Architect/pull/1/checks>（Node 20/22） | 许可文件、`upstream.lock.json`、`scripts/check-licenses.mjs` 齐全且校验通过 |
| AC-04 | P0 | 待验收 | 第 2 节覆盖清单 12/12；`SKILL.md` 正文字符数 5,591（≤8,000；P1 把收尾改为确认卡流程后由 4,497 增至 5,591） | 融合技能覆盖清单（第 2 节）+ 字符统计 ≤8,000 |
| AC-05 | P0.5 / P1 | **已通过** | `docs/DSH-API-SPIKE.md` v1.3（目标 DSH `0.4.0-rc.2`；S1–S5 每项含结论 / 证据 file:line / 限制 / 决定；§6 action card 可行性；§8 裁决项 D1–D3 已裁决；**§9 P1 门禁运行态实测记录**——隔离临时 `DSH_HOME` + 确定性 mock LLM，不碰本机 `~/.dsh`/桌面 profile：S1 runtime 技能经 `skill` 工具加载 ✓、S2 headless `NO_PROVIDER` ✓、S3 宿主不校验入参（已查明）、S4 `readEvents()` + `turnBoundaryOf` 锚点 ✓（首轮锚点 `seq 9 < 52` 判过期 ✓）、S5 tmp+rename ✓、D2 `--patch` overlay ✓；**D3 8 题答题卡待实测**）；`docs/TOOL-SCHEMA.md` v1.2 冻结（两工具入参/返回/错误码总表、§2.3 作答矩阵与 §2.6 共识确认卡、§4.1 状态机、合法跃迁表与确认证据、§4.2 anchor 分流语义、§5 schemaVersion 2、§6 `readEvents()` 自动锚点、§7 `resourceBase` 注册与 `resourceBase.path` 比对、§1 宿主校验边界补注）；PR #2 <https://github.com/s5gbhk/DSH-ParallaxWish-grilling-Prompt-Architect/pull/2>、补证 PR #3 <https://github.com/s5gbhk/DSH-ParallaxWish-grilling-Prompt-Architect/pull/3>（合并提交 `4641c32`，CI 5/5 绿） | 静态部分文档存在、结论可追溯到源码行号；运行态证据已在隔离环境补齐（答题卡渲染 D3 除外，归 AC-07）；**委托方 2026-12-30 独立复核后判通过**（条件：SPIKE §9.4 锚点 `seq` 笔误修正，已随 `1c65bc4` 修正并合并）；AC-07 保持待验收（COMMISSION §6.5 AC-05、§6.2 出口条件） |
| AC-06 | P1 | 待验收 | **隔离 headless 门禁 21/21 通过（2026-12-30，临时 `DSH_HOME`，未触碰本机配置）**：仓库 bundle 经 `dsh plugin add` 链接进隔离 profile 后，`parallax_state start` 返回 `skillRegistered:true`（`skills.list()` 胜出项 source `runtime` + `resourceBase.kind:'directory'` 且 `resourceBase.path` 指向包内 `skills/parallax-architect/`；**PR #4 审议阻断项已修复（待委托方复验）**：① `taskId` 白名单 `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` + `pathOf` 解析包含断言 + `saveTask` 在 mkdir 前拒绝（`src/store.js`），`validateAskArgs` 同步校验；② store 改为每次 execute 经 `ctx.get('workingDirectory').host(agent.session)?.cwd → ensure(agent, signal)` 解析会话 cwd 并按 cwd 缓存（`src/plugin.js`，inject 不变）；回归 +8（76/182/25 全绿），隔离 gate 复跑 21/21；多工作区隔离由单测覆盖（`dsh headless` 无 `--cwd`，gate 无法令 session cwd ≠ 进程 cwd））；`--dump-config` 含 `dsh-parallax` 条目；8 次工具调用全部解析为真实工具、输出无损 JSON。单测：`tests/architect/skills.test.js` 15 项、`plugin.test.js` 12 项。门禁脚本与断言：`_work/p1/verify/run-gate.ps1` + `assert-gate.mjs`（本机工作区，PR 正文附输出） | 单个 bundle 安装后技能与工具可用；正文经 `register` 自动注册、`references/` 经 `resourceBase` 可读（D1 方案 c）；自动化验证只在临时 `DSH_HOME` 隔离环境（headless/Web）进行，桌面端需另授权 |
| AC-07 | P1 | 待验收 | 单测：`tests/architect/scheduler.test.js` 5 项（默认 batch 1、`batch` 1–8、`batch>题数` → `batchTooLarge`、依赖边界拆批、批外 qid defer）；门禁 `ask.noProvider`：headless 无作答方时返回 `NO_PROVIDER` 且零写入。**D3 未完成**：8 题答题卡尚未在隔离 Web 实测，按规则不判通过 | batch 默认 1、单次覆盖 1–8、依赖边界拆批；**D3 门禁**：8 题答题卡须在隔离 Web/桌面实测并留证据，未实测不判通过，上限 <8 时按实测下调并修订文档 |
| AC-08 | P1 | 待验收 | 单测：`store.test.js` 10 项（字段白名单、`FORBIDDEN_KEYS` 递归扫描、`topic` 必填）、`validate.test.js` 13 项（`update_round` 单事务校验）、`state-tool.test.js` 41 项（原子拒绝零写入、`card` 锚点不强校验、文字回退仅经 `record_text_decision`）；门禁 `round.atomic`/`round.zeroWrite`/`state.noForbiddenKeys`/`state.schemaVersion`/`state.tmpLeftover` 通过 | 持久化字段白名单（含 `confirmEpoch`）、`topic` 必填、`update_round` 原子性（不含 `decisions[]`）、`anchor` 分流语义（`card` 不强校验）、文字回退仅经 `record_text_decision` |
| AC-09 | P1 | 待验收 | 单测：`state-machine.test.js` 10 项（跃迁表无自环、`revise` 自动回退、`resume` 仅 `closed`、`text_fallback` 证据须最新消息 + 当前开放轮次）、`anchor.test.js` 6 项；门禁：`record_text_decision` 锚点 `{kind:'text_fallback', seq:8, turn:1}` 由 `session.readEvents()` + `ctx.get('agents').turnBoundaryOf()` 自动写入；无证据 `set_status(confirmed)` → `STALE_ANCHOR` 且状态仍 `awaiting_confirm`、`rules[0].confirmed=false` | 中断恢复不构成执行授权；`set_status(confirmed)` 只接受 `caseId:'consensus-confirm'` 且 `confirmEpoch` 等于任务当前值的确认证据：`text_fallback` 强校验（最新用户消息 + 当前开放轮次），`card` 不强校验；`closed → resume` 后旧确认失效；确认卡或文字回退的 `revise`（`consensus-confirm` + `optionId:'revise'`）自动回退 `eliciting`，`set_status(eliciting)` 拒绝；`resume` 仅接受 `closed`（TOOL-SCHEMA §4.1 跃迁表/§2.6） |
| AC-10 | P1 | 待验收 | 单测：`tests/architect/prompt-contract.test.js` 25 项（五部分 `MISSING_PART`/`PART_ORDER`、六维 `MISSING_DIMENSION`、未实测 `NO_EVAL_NOTICE`、`MEASURED_WITHOUT_CONDITIONS`、`SECRET_LIKE` 凭据样式、kind 判定 new-prompt/optimize-delivery/review）+ 6 个夹具；Fast Path 不建任务由 `SKILL.md` §4 第 3 条与 `assertActionAllowed`（`confirmed` 态仅 list/clear）共同约束 | Prompt 五部分/六维；未实测标"预期评估"；隐私红线优先；Fast Path 不建持久任务 |
| AC-11 | P1 | 待验收 | `scripts/check-upstreams.mjs`（`--check` 汇总 + `--merge-parallax` 仅建分支/PR，不自动合并、不写 commit status）+ `.github/workflows/upstream-watch.yml`（cron `17 20 * * 0` + `workflow_dispatch`；权限 contents/issues/pull-requests write，无 statuses）+ `upstream.lock.json`（含 `licenseSha256`）；单测 `tests/upstream/check-upstreams.test.js` 18 项 + `workflows.test.js` 7 项（离线夹具 `tests/fixtures/upstream/`）。**每周定时与一次手动触发的实际运行在 P2 验证** | 上游巡检每周 + 手动；单个汇总 Issue；Compare 链接与 LICENSE 哈希 |
| AC-12 | P1 | 待验收 | `ci.yml` test job（Node 20/22）运行 `node --test test.js next.test.js tests/architect/*.test.js tests/upstream/*.test.js`（本地同命令：76 + 174 + 25 = 275/275 通过，不调用真实 LLM）；`permissions: contents: read`，无额外 secret；分支保护仅要求 `ci.yml`（P0 已启用）。PR CI 结果以 PR #4 检查页为准 | CI（Node 20/22）通过；只跑确定性测试；无额外 secret；分支保护只要求 `ci.yml` |
| AC-13 | P0 | 待验收 | 本地 `node scripts/check-docs-sanitize.mjs` → scanned 11 file(s), 0 hit(s), 0 scan error(s); receipt-template PASS；规则脚本本身不含任何用户名字面量（运行时取 `os.userInfo().username`）；同一脚本在 P0 PR #1 的 `ci.yml` 中运行（检查页链接同 AC-03） | 文档脱敏扫描通过；本文件所在仓库无本机路径/用户名/凭据；执行回执模板存在 |
| AC-14 | P2 | 待验收 | | GitHub Release 与附件；README 安装步骤一致；未发布 npm/市场 |
| AC-15 | P2 | 待验收 | | 执行回执（`docs/COMMISSION.md` 附录 C）已填写；无未关闭的 `license-review` 项 |

## 2. P0 走查记录（AC-04 技能覆盖清单）

> P0 只走查文本规则，不冒充实测：落盘、工具行为由 P1 的 AC-06–AC-10 验收。

| 必须覆盖 | 位置（文件 §小节） | 结论 |
|---|---|---|
| 显式触发分类（提示词任务 / 设计决策 / 混合） | `SKILL.md` frontmatter `whenToUse`；§1 分类表（grill / 提示词未要求 grill / 显式直接优化或风险 0 / 混合） | 覆盖 |
| Fast Path（提示词任务默认直接优化，风险 0 不访谈） | `SKILL.md` §1 表第 2–3 行 + §1 末段（最多 1 个澄清问题，不强制访谈）；§4 第 3 条（不建任务、不落盘） | 覆盖 |
| 设计树 / frontier 推进 | `SKILL.md` 开篇段；§2 首段（frontier 定义）；§2 步骤 1–2（重算 frontier、只从 frontier 取题） | 覆盖 |
| fresh-context subagent 查证（不从主会话 fork） | `SKILL.md` §2 步骤 4；`references/interview-protocol.md` §5 | 覆盖 |
| 收尾 `every fact looked up` | `SKILL.md` §2 收尾段；`references/interview-protocol.md` §7 | 覆盖 |
| 跳过 ≠ 同意 | `SKILL.md` §2 步骤 5；§4 第 4 条；`references/interview-protocol.md` §6 | 覆盖 |
| 共识门禁（frontier 清空只代表可复述，确认后才执行） | `SKILL.md` §2 收尾段；§4 第 4 条 | 覆盖 |
| batch 1–8，默认 1 | `SKILL.md` §2 步骤 2（默认 1、`batch=N` 1–8、每轮题数非总数上限、按依赖边界拆批）；`references/interview-protocol.md` §3 | 覆盖 |
| 最小落盘字段与禁止项 | `SKILL.md` §4 第 1 条（只经 `parallax_state`、字段清单、禁止落盘项）；§2 步骤 6（P0 不落盘）；`references/state-schema.md` §2–§4 | 覆盖 |
| `decisions[].topic` 必填 | `SKILL.md` §4 第 1 条（必带 `topic` ≤80 字）；§2 步骤 6（`record_text_decision` 的 `topic` 必填）；`references/state-schema.md` §2 | 覆盖 |
| Prompt-Architect 五部分交付 + 六维评估 + 隐私优先 | `SKILL.md` §3（隐私红线首条、五部分、六维、"预期评估，未实测"、实测需单独同意）；`references/prompt-architect-contract.md` §1、§7 | 覆盖 |
| 改编标注（含 `49dd158d…` 与 `5f1b898d…` 来源） | `SKILL.md` frontmatter `metadata.license` + 正文第 3 段（两个 commit 完整号）；`references/interview-protocol.md` 头部（MIT）；`references/prompt-architect-contract.md` 头部（PolyForm NC + Required Notice） | 覆盖 |

- `skills/parallax-architect/SKILL.md` 正文字符数：**4,497**（JS `String.length`，含 frontmatter；上限 8,000；未超出）。细则拆分到 `references/`：`interview-protocol.md` 2,988、`prompt-architect-contract.md` 5,117、`state-schema.md` 2,945。
- 走查日期 / 走查人：2026-12-30 / 受托方（主会话）文本走查；未做任何 LLM 实测。

## 3. 人工评测（非 CI，按需安排）

> 记录日期、模型与版本、输入输出摘要；P0 不做，不冒充实测。

| 日期 | 模型与版本 | 场景 | 输入摘要 | 输出摘要 | 结论 |
|---|---|---|---|---|---|
| | | | | | |

## 4. 已知限制与上游基线

- 代码基座：`misakadengdeng/DSH-ParallaxWish` `v0.5.0-beta.1`（commit `711fa1fe1873969d195c5f6090bcb11940aa04ef`）；上游 `main` 为 0.4.0-alpha.2 时代内容，仅作镜像分支 `main`，不放产品代码。
- 上游基线与巡检：见 `upstream.lock.json`；巡检结果见 `[upstream-watch]` 汇总 Issue（P1 起提供）。
- 已知限制：P0：纯技能文本、不落盘。P0.5：静态源码探针，未做运行态实测（UI 对 8 题的渲染、`--session-id` 续接后锚点复核、隔离 profile 写盘 + rename、`--patch` 加载留待 P1 隔离环境）；`ctx.skills.register` 以 `content` 注册正文，`references/*.md` 经 `resourceBase:{kind:'directory'}` 随 bundle 可读（委托方裁决 D1 方案 c），`skills/` 须纳入 `package.json` `files`；桌面 GUI 是否遵循 `$DSH_HOME` 未验证（D2），隔离验证只用 headless/Web；阻塞式 `ask` 不在会话日志留 `user-question-reply` 事件，`card` 路径锚点为 `exec.callId` 或 `null`；action card 路线需额外 client 包，不进 P1 范围（SPIKE §6）。P1：按实测补充。

## 5. 执行回执

执行回执统一填写在 `docs/COMMISSION.md` 附录 C，本文件不重复；AC-15 以该回执为准。
