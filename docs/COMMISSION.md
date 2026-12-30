# DSH-ParallaxWish × grilling × Prompt-Architect 融合项目

## GitHub 公开托管 · 委托开发 · 上游自动同步方案（委托书 / 执行任务书）

> 文档版本：**v1.2**（2026-12-30）  
> v1.2 修订：采纳第二轮第三方审议意见——① 分支保护只要求 `ci.yml`，取消 `upstream-sync/ci` 与 `statuses: write`，同步 PR 由人工向 PR 分支推送 commit 触发完整 `ci.yml`；② `parallax_state` 的确认锚点改由宿主工具调用上下文自动提取、不暴露为模型入参；新增 `update_round` 单次原子批处理，减少工具往返；③ Matt Pocock 巡检基线对齐 `5f1b898d…`、为参考项补 `licenseSha256`、Job 2 补 `git remote add upstream`；④ P0 纯技能阶段不落盘，用户级状态写盘统一由 P1 `src/store.js` 接管。  
> v1.1 修订：采纳第一轮第三方审议意见——补 `decisions[].topic`、改用产品默认分支 `parallax-architect`、新增 P0.5 技术探针与工具 Schema、新增 Fast Path、原创代码改 MIT、仅分发组件入 `LICENSES/`、上游巡检瘦身为每周汇总 Issue + 仅代码基线开 PR、明确 CI 只做确定性检查、脱敏本机路径、补执行回执。  
> 文档状态：**方案定稿，待委托方确认 U6（GitHub owner/仓库名）并签署开工**。本文件只是委托方案；截至本版未创建 GitHub 仓库、未修改本机 DSH，也未安装任何新插件。  
> 项目定位：**个人 / 非商业**（委托方 2026-12-30 决策）。  
> 成品形态：**一个 DSH bundle 插件**，公开托管于 GitHub；内部融合访谈协议、提示词工程交付契约、调度/落盘能力。  
> 工作名：`dsh-parallax-architect`（仓库名与包名在创建 GitHub 仓库时最终确定）。

---

## 0. 一页速览

| 项目 | 结论 |
|---|---|
| 交付给谁 | 委托方个人 GitHub 账号（`<GITHUB_OWNER>` 待填）下的公开仓库；受托方为承接开发的编码代理/开发者 |
| 代码基座 | Fork [`misakadengdeng/DSH-ParallaxWish`](https://github.com/misakadengdeng/DSH-ParallaxWish)，产品分支从 **`v0.5.0-beta.1`** 切出（不是 main 的 `0.4.0-alpha.2`） |
| 分支模型 | 产品默认分支 **`parallax-architect`**；`main` 保留为上游 `main` 的只读镜像，不在其上放产品代码、不覆盖推送 |
| 融合内容 | ① grilling：设计树 / frontier / 事实查证 / 共识后行动；② Prompt-Architect：Latent → Parallax → Architect → Reviewer 与五部分交付、隐私优先；③ ParallaxWish：风险/熵排序、dependsOn、rev/supersedes、原生选择记录 |
| 产品增量 | **batch 可配置 1–8 默认 1**；**持久化只存决策（含 `topic` 主题）/规则/事实来源/未决 frontier**；**Fast Path** 避免对简单提示词任务强行访谈；单 bundle 内嵌技能；上游每周巡检 |
| 许可 | **原创代码/文档/测试/工作流：MIT**；fork 的 ParallaxWish 代码：MIT；改编自 Matt Pocock grilling 的文本：MIT；Prompt-Architect 嵌入/改编文本：**PolyForm Noncommercial 1.0.0**（保留 Required Notice）。**整包因包含 NC 组件，整体分发仅限非商业，不得整体标为 MIT** |
| 上游同步 | **每周一次 + 手动触发**；无快照、无 `lastSeen` 回写、无自动合入、无需 GitHub App/PAT。发现变化只维护**一个** `[upstream-watch]` 汇总 Issue（含 Compare 链接与 LICENSE 哈希校验）；仅 `DSH-ParallaxWish` 新 release 自动尝试 merge 并开 PR（不自动合并） |
| 阶段 | P0 文本与仓库骨架 → **P0.5 DSH API 技术探针（定死工具 Schema）** → P1 插件实现 → P2 发布 |
| 不在本版范围 | 不直接改上游仓库；不发 npm/dsh-market；不自动安装到本机；不做手机滑卡/中继服务；不在 CI 里调用真实 LLM |

---

## 1. 委托事项与边界

### 1.1 委托内容

委托方委托受托方完成以下工作，并以 GitHub 公开仓库作为唯一交付载体：

1. 以 `misakadengdeng/DSH-ParallaxWish` 为代码基座创建公开 fork（保留 upstream 关系），产品分支基于 `v0.5.0-beta.1`；
2. 将本机 `grilling` 访谈协议（改编自 Matt Pocock `grilling`）与 `Prompt-Architect` v1.1 的提示词工程交付契约融合为一份产品协议，并实现为**单个 DSH bundle**；
3. 按第 3 节的定稿默认实现：可配置 batch、最小必要落盘、共识门禁、Fast Path、隐私红线与回退格式；
4. 按第 2 节落实分组件许可、逐项目归属声明与 `THIRD_PARTY_NOTICES.md`；
5. 先完成 **P0.5 技术探针**，实测目标 DSH 版本的宿主 API 并冻结工具 Schema，再进入 P1；
6. 实现第 8 节精简后的上游巡检与许可守卫；
7. 产出 README（定位、安装、使用、许可、上游基线）、测试与验收记录、GitHub Release 与文末执行回执。

### 1.2 授权范围

**受托方可以：**

- 在委托方指定的 GitHub 账号/组织下创建仓库、fork、分支、提交、开 PR、开 issue、打 tag、发布 GitHub Release；
- 在仓库内新增/修改文件、实现代码与测试、运行 CI；
- 创建并配置 `.github/workflows/ci.yml`、`.github/workflows/upstream-watch.yml`、`upstream.lock.json`、巡检脚本。

**受托方不得（除非委托方另行书面同意）：**

- 向上游仓库（`misakadengdeng/DSH-ParallaxWish`、`misakadengdeng/Prompt-Architect`、`mattpocock/skills`、`hoodoos/grill-me`、`ranxianglei/billion-context`）提交、开 PR、改写或 force-push；
- 强推或直接覆盖 fork 的 `main`；向受保护分支直接 push；
- 发布 npm、dsh-market 或任何第三方包；把仓库设为私有后宣称"公开交付"；
- 修改本机现有 `~/.dsh/skills/grilling/SKILL.md`、`~/.dsh/profiles/` 配置、或自动安装/启用新插件；安装与启用需委托方单独确认；
- 向仓库、issue、PR、Actions 日志写本机绝对路径/用户名、真实凭据、私有对话原文、客户资料或未脱敏样本；
- 自行更改已定产品决策（第 3 节）或解除非商业许可。

### 1.3 非目标

- 不重新实现 Grill Me 的手机滑卡、E2E 中继、MCP 服务或 SQLite 服务端；
- 不把 Prompt-Architect 变成一个独立 DSH 工具或独立插件（它是内嵌文本/协议）；
- 不自动执行用户未确认的设计；不把"写入提示词"当作对外部系统执行操作的授权；
- 不要求上游必须采用我们的改动。

### 1.4 交付物清单

| 编号 | 交付物 | 位置 | 验收 |
|---|---|---|---|
| D1 | GitHub 公开仓库（fork 网络保留 upstream；默认分支 `parallax-architect`） | `<GITHUB_OWNER>/dsh-parallax-architect` | 网页可见、upstream 关系存在、默认分支受保护 |
| D2 | 融合后的技能文本（含 Fast Path、改编标注与来源；正文 ≤ 8,000 字符） | `skills/parallax-architect/SKILL.md`（细则可放 `references/`） | 含协议、batch/落盘/隐私/共识规则、`Adapted from ...@<sha>` |
| D3 | 可安装 DSH bundle | 仓库根 `package.json`、`cordis.patch.yml` 等 | 本机 DSH 可从本地目录安装并加载（安装动作经委托方确认） |
| D4 | 许可与声明文件 | `LICENSE`、`LICENSES/`（仅 4 份分发组件）、`THIRD_PARTY_NOTICES.md` | 逐项目列明；`scripts/check-licenses.mjs` 通过 |
| D5 | 上游基线与精简巡检 | `upstream.lock.json`、`scripts/check-upstreams.mjs`、`.github/workflows/upstream-watch.yml` | 手动触发可更新单个汇总 Issue；无变更幂等；仅代码基线可建 PR |
| D6 | 测试与验收记录 | `tests/`、`docs/DSH-API-SPIKE.md`、`docs/TOOL-SCHEMA.md`、`docs/ACCEPTANCE.md` | 第 6.5 节 AC 全部有证据 |
| D7 | README 与发布 | `README.md`、GitHub Release tarball | 安装、用法、许可、上游基线、已知限制清楚 |

---

## 2. 上游基线与许可（逐项目引用）

核查日期：2026-12-30（Asia/Shanghai）。以下版权行来自各仓库实际 `LICENSE` 文件或本地已安装包的实际 `LICENSE`，执行时原样复制，不自行改写。

### 2.1 来源总表

| # | 项目 | 地址 | 角色 | 基线（2026-12-30 核查） | 许可证 | 版权 / Required Notice |
|---|---|---|---|---|---|---|
| ① | **DSH-ParallaxWish** | <https://github.com/misakadengdeng/DSH-ParallaxWish> | **代码 fork 基座**：kernel、userQuestions 调用、风险/熵/dependsOn、decisions | `v0.5.0-beta.1`（Release target commit `711fa1fe1873969d195c5f6090bcb11940aa04ef`；Release 2026-12-22 发布、2026-12-29 更新品牌）。main 观测到 `80c02b2537ab4be63deb77b80df6e11ea4f063a3`（功能=0.4.0-alpha.2，仅作观察，不作基座） | **MIT** | `Copyright (c) 2026 dsh-parallax contributors` |
| ② | **Prompt-Architect** | <https://github.com/misakadengdeng/Prompt-Architect> | **分发文本来源（内嵌/改编）**：提示词工程契约（四模块、Latent 三态、五部分交付、隐私优先） | main `c9a891cda71f2e2859e0a08e612c74e2dd5202ce`（2026-12-29，v1.1 + 许可切换） | **PolyForm Noncommercial 1.0.0**（非 OSI 开源） | `Required Notice: Copyright (c) 2026 misakadengdeng` |
| ③ | **mattpocock/skills（grilling）** | <https://github.com/mattpocock/skills> | **分发文本来源（改编）**：设计树/frontier/查证/共识协议 | 本机技能所钉版本 `49dd158d1076134a641b33efb035946536778336`（2026-10-09）；按 U5 移植 `5f1b898d6bba14deb58e3055ae5333753333b245` 的两处改动（fresh-context subagent、"every fact looked up"）后，**P0 完成移植时 lock 巡检基线对齐 `5f1b898d6bba14deb58e3055ae5333753333b245`**（2026-12-27 的"总结即停"改动已当日回退） | **MIT** | `Copyright (c) 2026 Matt Pocock` |
| ④ | **hoodoos/grill-me** | <https://github.com/hoodoos/grill-me> | **设计参考（不复制代码/正文）**：滑卡访谈产品、0.2 会话协议（仅当前轮存储、会话持有历史）；其内置的 `packages/core/src/grilling.md` 即 Matt Pocock `49dd158` 原文，不另作分发文本来源 | 本地快照 2026-12-07（工作区 `grill-me-main/`，包版本 `grill-me-ai@0.2.0`；未记录 GitHub SHA，仓库初始化时解析并写入 lock） | **MIT** | `Copyright (c) 2026 hoodoos` + `Copyright (c) 2026 Matt Pocock` |
| ⑤ | **billion-context** | <https://github.com/ranxianglei/billion-context> | **设计参考（不复制代码/正文）**：摘要分层、按需检索、快照/asOf、只压已消费；不借鉴"保留原文可完整恢复" | 本地已安装 npm 包 `billion-context@0.1.219`；GitHub 仓库存在，默认分支/SHA 本次未核实（raw main 404、API 限流），初始化时解析 | **MIT** | `Copyright (c) 2026 ranxianglei` |

**关于"上游 4 个"的口径**：本方案实际登记 5 个 GitHub 来源。其中 ①②③ 直接进入成品（代码或文本），④ ⑤ 为参考来源（④ 本身还内置 ③ 的原文，容易混淆，故单列）。巡检对 5 个来源统一适用；④ ⑤ 只进汇总 Issue，不拉取内容。若委托方只指其中 4 个，只需在 `upstream.lock.json` 中删去对应条目，其余设计不变。

### 2.2 逐项目许可条款与使用方式

#### ① DSH-ParallaxWish — MIT

- 实际 `LICENSE`：MIT License，`Copyright (c) 2026 dsh-parallax contributors`。
- 义务：在副本或实质部分中保留版权行与许可全文；不得移除声明；可修改、再分发、再许可。
- 本项目使用：fork 并修改 `index.js`、`decisions.js`、`core.js` 等（调度器、落盘、内嵌技能注册）；fork 代码及其修改继续按 MIT 提供；保留上游 LICENSE，并记录来源 URL、基线 tag、基线 commit。
- 注意：不可把 Prompt-Architect 的 PolyForm NC 文本说成 MIT；也不可因上游代码是 MIT 就把整包声称为 MIT。

#### ② Prompt-Architect — PolyForm Noncommercial 1.0.0

- 实际 `LICENSE`：PolyForm Noncommercial License 1.0.0（<https://polyformproject.org/licenses/noncommercial/1.0.0>），文末原文 `Required Notice: Copyright (c) 2026 misakadengdeng`。
- 关键条款（以原文为准）：允许为非商业目的使用、修改、创作新作品与再分发；再分发时必须让接收者获得许可条款或 URL，以及所有 `Required Notice:` 行；不得再许可或转让许可；商业目的不在许可范围内。
- 本项目使用：将 `SKILL.md` 的提示词工程契约（四模块、隐私优先、五部分默认输出、六维评估、可选实测）嵌入/改编进融合技能。**嵌入和改编部分继续受 PolyForm NC 1.0.0 约束**，须附带条款 URL 与 Required Notice；仅换措辞不能规避许可。
- 成品根 `LICENSE` 不得把该部分标为 MIT；不得整体宣称"开源（OSI）"或用于商业发布/收费服务。
- 例外：除非委托方能证明其本人即 Prompt-Architect 的版权人并书面决定以其他条款发布，否则一律按第三方 NC 材料处理。

#### ③ mattpocock/skills（grilling） — MIT

- 实际 `LICENSE`（pin `49dd158d`）：MIT License，`Copyright (c) 2026 Matt Pocock`。
- 本项目使用：本机 `grilling` 技能即改编自该 pin 的 `skills/productivity/grilling/SKILL.md`；融合技能沿用其改编关系，需保留版权行、MIT 全文、来源 URL 与 pin commit，并标注修改。技能标注写明 `Adapted from https://github.com/mattpocock/skills @49dd158d1076134a641b33efb035946536778336; ports fresh-context subagent & "every fact looked up" from 5f1b898d6bba14deb58e3055ae5333753333b245`。
- 上游 `skills/productivity/grill-me/SKILL.md` 在该 pin 只是路由（`disable-model-invocation: true` → 调用 `grilling`），不是另一份协议；原库明确把原生问题选择器/批量问卷列为 out-of-scope，`≤8 题/次` 与默认卡片交互是本项目在 DSH 下的产品改造，不冒充原库行为。
- 本版按 U5 在 P0 移植两处上游改动：查证用 fresh-context subagent（不从主会话 fork）、收尾补 "every fact looked up"。移植完成后 `upstream.lock.json` 的 `baselineCommit` 直接对齐 `5f1b898d6bba14deb58e3055ae5333753333b245`（不是 `49dd158d…`），避免首次巡检把已移植的改动误报为新差异；来源标注同时保留 `49dd158d…` 作为原始改编基线。

#### ④ hoodoos/grill-me — MIT（设计参考，双版权行）

- 实际 `LICENSE`：MIT License，`Copyright (c) 2026 hoodoos`、`Copyright (c) 2026 Matt Pocock`。
- 本项目使用：**仅作交互/会话协议参考，不复制源码或文档正文，因此不把其 LICENSE 放入 `LICENSES/`**；只在 `THIRD_PARTY_NOTICES.md` 的"设计参考与致谢"小节注明来源与 MIT 归属。若后续真复制其代码/正文，再补入 `LICENSES/MIT-hoodoos-grill-me.txt`。
- 其 `packages/core/src/grilling.md` 为 Matt Pocock `49dd158` 原文（SHA256 `BEFDFF1E27A1DFE2A294D5871169AC1AFE16D983911DAA4F32627514A48C1E15`），文本来源登记仍归 ③。

#### ⑤ billion-context — MIT（仅设计参考）

- 依据：本机 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\billion-context\LICENSE`，MIT License，`Copyright (c) 2026 ranxianglei`；包版本 `0.1.219`。上游地址 <https://github.com/ranxianglei/billion-context>。
- lock 记录：④ ⑤ 虽不复制 LICENSE 文件（`licenseFile: null`），`upstream.lock.json` 仍记录其 `licenseSha256` 基线哈希，只用于巡检比对 `LICENSE-CHANGED`；不改变"仅在致谢"的许可落地，不放进 `LICENSES/`。
- 本项目使用：只借鉴压缩/恢复的**方法**（分层摘要、按需检索、`asOf` 历史标注、只压已消费内容），**不复制源码、文档正文或提示词，因此不放入 `LICENSES/`**；只在 `THIRD_PARTY_NOTICES.md` 的"设计参考与致谢"注明来源与 MIT 归属。若未来复制任何受版权保护的表达，先按 MIT 补文件并加入 `LICENSES/`。

### 2.3 成品仓库的许可落地

| 文件 | 内容 |
|---|---|
| `README.md` 的 License 段 | 一句话：**本仓库仅允许非商业目的的使用、修改与分发**；包含多种许可组件；引用 `THIRD_PARTY_NOTICES.md`；不写"整包 MIT licensed"字样 |
| `LICENSE`（根） | 混合许可总声明（不是单份许可全文）：逐组件列出许可名、适用目录/文件、完整文本所在 `LICENSES/`；明确"整体分发仅限非商业，因含 PolyForm Noncommercial 1.0.0 组件" |
| `LICENSES/MIT-ParallaxWish.txt` | 复制上游 `DSH-ParallaxWish/LICENSE` 原文（`Copyright (c) 2026 dsh-parallax contributors`） |
| `LICENSES/MIT-MattPocock.txt` | Matt Pocock MIT 原文（`Copyright (c) 2026 Matt Pocock`） |
| `LICENSES/MIT-Project.txt` | 本项目原创部分 MIT 原文（版权行建议 `Copyright (c) 2026 dsh-parallax-architect contributors`，可按委托方要求替换持有者） |
| `LICENSES/PolyForm-Noncommercial-1.0.0.txt` | 从 Prompt-Architect 上游 `LICENSE` 原样复制全文（含 `Required Notice: Copyright (c) 2026 misakadengdeng`） |
| `THIRD_PARTY_NOTICES.md` | ① 分发组件：逐项目列名称、URL、基线、许可、版权/Required Notice、修改说明、对应 `LICENSES/` 文件；② **设计参考与致谢**：hoodoos/grill-me（MIT，`Copyright (c) 2026 hoodoos` + `Copyright (c) 2026 Matt Pocock`）与 billion-context（MIT，`Copyright (c) 2026 ranxianglei`），注明"未在本仓库复制其代码或正文；仅作设计参考"。**不为其建立 `LICENSES/` 文件**，避免自动扫描器误报 |

组件许可映射（写入根 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`）：

| 组件 | 许可 | 说明 |
|---|---|---|
| 本项目原创代码（`src/scheduler.js`、`src/store.js`、`src/skill-register.js`、`src/adapters.js` 等）、测试、工作流、文档 | **MIT** | 保留本项目 MIT 文本与版权行；便于将来向 MIT 上游回贡通用模块或拆出独立库 |
| Fork 的 ParallaxWish 代码及其修改（`index.js`、`core.js`、`decisions.js` 等衍生部分） | MIT | 保留上游版权声明与全文 |
| 改编自 Matt Pocock grilling 的协议文本部分 | MIT | 保留版权 / 全文 / 来源 / 修改标注 |
| Prompt-Architect 嵌入/改编文本（含融合技能中的相应段落） | **PolyForm NC 1.0.0** | 保留条款 URL + Required Notice；仅非商业 |
| 参考来源（不复制内容） | 仅在 notices 致谢其 MIT | 不进入 `LICENSES/`；若将来复制按 MIT 履行 |

补充要求：

- **整包许可**：尽管原创代码与多处组件为 MIT，但仓库整体随附 PolyForm NC 文本，**整体分发/使用仍受非商业限制**；README、根 LICENSE、Release 说明三处都要醒目标注。MIT 组件本身的权利不因此被撤销。
- `package.json` 的 `license` 字段写 `"SEE LICENSE IN LICENSE"`（不得写 `"MIT"`）；不发布 npm（U7 定稿）。
- `scripts/check-licenses.mjs` 校验：`LICENSE`、`LICENSES/` 4 份文件（MIT×3 + PolyForm NC×1）、`THIRD_PARTY_NOTICES.md` 存在；4 份许可文件哈希与 `upstream.lock.json` / 本地记录一致；`THIRD_PARTY_NOTICES.md` 含所有分发组件的版权行/Required Notice，以及两个设计参考的 MIT 致谢；`LICENSES/` 不含参考项目文件；`package.json` 不含 `"MIT"` 许可字样；CI 中运行。
- 义务摘要不构成法律意见；有疑问时保留上游原文与 URL，不做扩大授权解释。

---

## 3. 决策（v1.2 定稿默认）

### 3.1 已定（不再重开讨论）

1. **成品是一个 DSH bundle**；从 GitHub 以公开仓库交付；个人 / 非商业定位。
2. **batch 可配置，默认 1**，范围 1–8，含义是"每轮一次向用户提出的问题数"，不是总题数上限，也不是选项数上限。
3. **持久化只允许**决策、规则、事实来源摘要、未决 frontier 等最小必要结构化内容；决策必须带 `topic` 主题短句；**不落盘**完整聊天、原始文档、提示词全文、未确认推测、凭据。
4. **共识门禁**：访谈结束（frontier 清空）只代表可以复述共识；必须等用户确认后才能执行外部动作；"跳过"不是同意。
5. **文本来源**：grilling（Matt Pocock，基于 pin `49dd158` 并于 P0 移植 `5f1b898d…` 的 fresh-context 查证与 "every fact looked up"）为访谈骨架；Prompt-Architect v1.1 为提示词交付契约；ParallaxWish `v0.5.0-beta.1` 为代码基座（复用其 v2 协议）；billion-context 只借方法。
6. **v1.1–v1.2 新增已定**：产品默认分支为 `parallax-architect`，`main` 保留为上游镜像；持久化状态只写用户级目录（不做工作区自动导出），**P0 纯技能阶段不落盘，P1 才由 `src/store.js` 接管写盘**；原创代码用 MIT；不保留 `upstream/` 快照、不做自动合入、上游巡检只维护一个每周汇总 Issue；提示词任务默认 Fast Path；进入 P1 前必须先通过 P0.5 技术探针并冻结工具 Schema；确认锚点只由宿主工具调用上下文自动提取（模型入参不接受）；分支保护只要求 `ci.yml`。

### 3.2 U1–U7 定稿（采纳第三方审议建议；U6 待委托方填写）

| # | 事项 | 本版定稿 | 说明 |
|---|---|---|---|
| U1 | batch 配置来源 | **全局默认 1 + 单次调用可传 `batch` 覆盖（1–8）**；P0 纯技能仅支持用户显式 `batch=N` 提示词约束 | 日常逐问负担低；批量配置项可临时 `batch=4` 提速。P1 由代码强制，P0 不硬约束 |
| U2 | 落盘默认开关 | **默认开启**；首次写入前告知状态路径与保存类别；支持 `persist=false` 关闭；返回 `saved:true/false` 与原因 | 续接是核心能力，默认关闭会让多数会话用不到；需透明告知 |
| U3 | 状态文件位置 | **P1 固定用户级 `~/.dsh/parallax-architect/state/`**（Windows `%USERPROFILE%\.dsh\parallax-architect\state\`），写盘统一由 P1 `src/store.js` 接管；**P0 不落盘**（纯 Markdown 技能只做会话内协议/模板走查，不调用写入工具操作 `~/.dsh/`，避免沙箱/高危路径问题）；**砍掉默认工作区导出**；仅提供显式手动 `export --task <id> --to <path>`（需用户明确指定路径并提示可能进入 Git 仓库） | 彻底避免把个人决策状态提交进业务仓库；与插件仓库隔离；P0 无需写权限即可完成验收 |
| U4 | 原文与标签边界 | 采纳默认，并**必须增加 `decisions[].topic`（≤80 字主题短句）**；`caseId` 与 `optionId/label` 的对应关系写入 Schema；自由输入为**尽责正则脱敏**（防呆兜底，不承诺绝对安全） | 解决跨会话恢复"只看到 label 不知在决定什么"的失忆问题；不堆砌不可能完备的脱敏承诺 |
| U5 | 是否移植 grilling 新改动 | **移植**：fresh-context subagent 查证（不从主会话 fork）+ 收尾 `every fact looked up` | 避免事实查证受主会话上下文污染，与"事实来源可审计"一致 |
| U6 | GitHub owner / 仓库名 / 可见性 | **待委托方确认**：填写 `<GITHUB_OWNER>`、最终仓库名（工作名 `dsh-parallax-architect`）、公开可见；分支策略已定：默认分支 `parallax-architect`，`main` 镜像上游 | 唯一仍需委托方输入的事项；未填不得开工 |
| U7 | 是否发布 npm / 市场 | **仅发 GitHub Release tarball；不发 npm、不发 dsh-market** | 省去 npm 侧额外交付与许可展示，降低包名占用 |

**开工条件**：委托方确认本文件 v1.2、填写 U6、给出明确开工指令。U1–U5、U7 已按建议定稿；如委托方要改其中任一项，在签署时注明并同步修订验收项。

---

## 4. 成品形态与核心协议

### 4.1 单 bundle 与工具面

- 一个 DSH bundle 包（`package.json` + `cordis.patch.yml` + 入口模块），安装一次即可用；
- **Skill 内嵌**：计划在插件入口注册融合技能（早前读过 `@deepseek-ai/dsh-skill` README 提及 `ctx.skills.register(...)` / `ctx.skills.registerProvider(...)`，但**尚未在目标 DSH 实测**；P0.5 验证后定稿）。安装后无需再手动放 `~/.dsh/skills/`；
- 不改变本机现有 `grilling` skill 的部署（分离开发；技能名用 `parallax-architect` 以免冲突）；
- **工具面定稿原则：新增独立的状态工具，不把状态写入塞进提问工具的参数。** 提问工具沿用/扩展现有 ParallaxWish 提问能力；状态写入统一走 `parallax_state`；原生卡片作答的决策由插件代码直接从宿主返回结果写入，模型不得代写。下列为工作名与工作字段，P0.5 实测后冻结为 `docs/TOOL-SCHEMA.md`。

| 工具（工作名） | 调用方 | 职责 | 关键入参（工作名） | 返回 / 写入 |
|---|---|---|---|---|
| `parallax_ask`（沿用/扩展现有提问工具） | 模型 | 一轮内向用户发 1–8 个问题（受 batch 配置/覆盖约束，按依赖边界分批），调用宿主 `ctx.userQuestions.ask`；`purpose:'confirm'` 时为共识确认卡 | `{ taskId?, purpose?: 'confirm', batch?, questions: [{ qid, topic, header, question, options?: [{ id, label, description?, recommended? }], multiSelect?, risk?, dependsOn?, caseId? }] }`；若首轮未建任务则由插件自动 `start` | 返回用户作答/跳过/自定义文本及 `saved` 状态；**插件直接把有效原生选择写入 `decisions`**（含 `topic`、`caseId`、`optionId`、`label`、`custom`、`source:"card"`、`anchor:{kind:"card",cardId}`、`rev`、`supersedes`、`asOf`、决策级 `confirmed:true`——仅用户实际作答才为 true）；`purpose:'confirm'` 确认卡（恰 1 题、`caseId:'consensus-confirm'`、选项 `确认共识`/`还需修改`）的作答是 `set_status(confirmed)` 的原生确认证据（TOOL-SCHEMA §2.6） |
| `parallax_state`（**新增独立工具**） | 模型（仅作确定性状态变更） | 写入 `rules` / `facts` / `open` / `status` 与文字回退决策 | `action` 枚举：<br>`start {title, mode}` → `taskId`<br>`update_round {taskId, addRules?, addFacts?, open?, nextFrontier?}`（**每轮首选批处理动作**：一次调用同时提交本轮新增规则/事实与更新后的 `open`/`nextFrontier`；单事务原子校验，任一子项非法则整批拒绝、不部分写入；成功返回分配的 rule/fact id 与新 revision）<br>`record_rule` / `record_fact` / `set_open`（单项便捷动作，可选；由 P0.5 定稿是否保留；语义同 `update_round` 对应字段）<br>`set_status {taskId, toStatus}`<br>`record_text_decision {taskId, qid, topic, caseId?, optionId?, label?, custom?}`（仅文字回退）<br>`resume {taskId}` / `list {workspaceId?}` / `clear {taskId}` | 插件在代码层校验：字段白名单、长度（`topic`≤80 字、`title`≤140 字、`label`≤80 字）、`open` 与 `nextFrontier` 引用一致、`update_round` 原子性、状态机（`eliciting → awaiting_confirm → confirmed → closed`；→ `closed` 自 `eliciting`/`awaiting_confirm`/`confirmed` 均合法，仅限用户要求停止/清除——这是对模型的调用纪律，插件只校验状态；`resume` 仅接受 `closed`；合法跃迁表见 `docs/TOOL-SCHEMA.md` §4.1）；`confirmed` 仅能在 `awaiting_confirm` 时设置，且**确认锚点由插件从宿主工具调用上下文自动提取并与最新用户消息比对，不作为模型入参**（原生选择/确认作答由插件直接记录）；无宿主确认证据时拒绝；非法调用返回结构化错误，不写入 |

**写入路径边界（回应"LLM 如何写 rules/facts/open/status"）：**

- `rules`、`facts`、`open`、`status`：**只经 `parallax_state` 写入**；本工具由 P1 插件注册，参数校验与状态机在 `src/store.js` 中执行，不靠提示词自觉；
- `decisions`：**原生卡片路径由插件代码直接写**（从 `ctx.userQuestions.ask` 返回的答案对象映射，不经模型转述）；文字回退路径才允许模型调用 `parallax_state.record_text_decision`，标 `source:"text_fallback"`，其用户消息锚点由插件从宿主工具调用上下文自动读取当前轮次/最新用户消息 ID 并核对（**不接受模型传入的锚点参数**），无法自动验证则不写入并返回原因（原生卡片路径不做消息锚点强校验：`anchor` 记录宿主原生确认交互 ID，宿主未返回则为 `null`，见 4.4）；topic/label 取用户可见文本，原样不超过限制；
- **锚点信任模型（v1.2）**：`userMessageAnchor` 不作为任何工具入参暴露给 LLM，也不允许模型提供消息 ID、确认句或复用旧锚点来"给自己签字"。插件代码只能依据宿主上下文/事件中可验证的当前轮次与最新用户消息（或原生结构化确认交互的宿主返回值）设置 `confirmed`。P0.5 S4 必须实测插件能否从 `ctx`/session 的工具调用上下文直接读取当前轮次与最新用户消息 ID；若拿不到，fallback 为「`confirmed` 只能由原生结构化确认交互写入（插件直接记录宿主返回），模型不得经 `parallax_state` 触发 `confirmed`」，并同步修订 `TOOL-SCHEMA.md` 与 AC-09；
- 模型不能通过 `parallax_state` 修改已确认决策；修订只能由同一 `qid` 的新一轮作答触发 `rev+1` + `supersedes`；
- `parallax_state` 的 `resume`（仅 `closed` 可续接，其它状态 → `INVALID_TRANSITION`）返回续接卡（已确认决策含 `topic`、规则、事实来源、未决 frontier）并明确"历史状态，不构成执行授权"；
- 若 P0.5 发现宿主无法一次 `ask` 多题或不支持所需返回字段，则在探针报告中定 fallback（见 6.2），不等到 P1 才发现。

### 4.2 触发分类、Fast Path 与主流程

**触发必须显式，且不得把"编写/优化提示词"一律拉进完整访谈：**

```text
用户消息
  │
  ├─ A. 用户显式说 "grill"/"grill me"/"grill 一下…" → 进入【完整访谈】（见下）
  │
  ├─ B. 用户要求编写/优化提示词，未要求 grill → 进入【Fast Path】
  │      · 直接按 Prompt-Architect 输出契约交付；不打开设计树访谈、不建持久任务、不派 fresh-context 事实查证（除非存在必须核实的事实且用户同意）
  │      · 如发现会改变结果的重大未定分支：最多问 1 个澄清问题（推荐"直接优化/进入完整访谈"二选一）；用户选直接优化则继续 Fast Path
  │
  ├─ C. 用户明确说 "直接优化/只改这几句/快速通道"，或风险评估为 0（无真实待定分支）→ 强制 Fast Path
  │
  └─ 用户既要求 grill 又涉及提示词 → 完整访谈 → 达成共识后按 Prompt-Architect 交付
```

**【完整访谈】流程（A / 用户显式选择完整访谈时）：**

```text
[1] 设计访谈（grilling + ParallaxWish 内核）
    设计树 / frontier；一次只问前置已满足的问题
    ├─ 事实 → fresh-context subagent 查证（不从主会话 fork）；只阻塞其下游问题
    └─ 决策 → 用户（原生卡片/文字回退），跳过≠同意
    每轮：答案 → 重塑设计树 → 重算 frontier → （经代码/规则写入）记录
        │
        ├─ 任务不是提示词 → frontier 清空 + every fact looked up → 复述共识 → 用户确认 → 结束（等待后续执行授权）
        │
        └─ 任务是提示词 → 达成共识后进入 [2]
        ▼
[2] Prompt-Architect 交付
    复用访谈已确认内容（不再重复问 Parallax 阶段已问过的问题）
    Latent 三态（已验证 / 推测 / 未知）；Reviewer 六维审查
    默认输出：新提示词直接给全文；优化已有按【五部分】：
      原始提示词（隐私红线优先时用脱敏稿并明确标注）
      优化后完整正文
      前后对比表（新增/删除/修改）
      修改说明
      效果评估（未实测须标注为预期评估）
    可选实测：需用户单独同意；同模型/设置/工具/权限/初始上下文；
             两份独立干净会话，只换提示词；不互相看输出
        │
        ▼
[3] 结束：复述共识 + 交付；用户确认后才可执行外部动作；
    状态只含最小字段（含 decisions[].topic）；提示词正文只留在会话，不落盘
```

**技能体量控制：**

- `skills/parallax-architect/SKILL.md` 正文目标 **≤ 8,000 字符**（与 DSH 既有文档技能的经验阈值一致）；协议必须精炼，不复制 Prompt-Architect 全文示例、不在技能里内嵌长 JSON Schema 或大段工作流模板；
- 可外置的细则放到 `references/`（按需加载）或**下沉到 P1 代码与工具错误信息**：字段校验、长度、状态机、batch 强制、禁止字段过滤、topic 必填等一律由 `src/store.js` / `src/scheduler.js` 实现，技能只声明原则；
- P0 纯技能阶段文本可验证但无硬约束；P1 交付时必须把该下沉做完，并在 AC-04 / AC-08 检查。

### 4.3 batch 调度（可配置，默认 1）

- 语义：一轮中向用户发起的提问数量 `batch ∈ [1,8]`，默认 1；不是访谈总问题数上限；不设总题数硬上限，不得凑数。
- 每轮先重算 frontier（依赖前置决策已敲定且事实已查证的问题集合）；只从 frontier 中取题。
- 调度顺序复用 ParallaxWish v2：risk 2 先于 risk 1、0 不问；同 risk 按信息熵；`dependsOn` 的前置未满足不得进入本轮。依赖本批次内尚未返回答案的问题的下游，一律留到下一轮。
- `batch=1`：最接近原生 grilling 逐问、认知负担最低；`batch>1`：适合彼此独立的问题，减少轮次。用户可在一次调用中覆盖（U1）。
- 题型：优先原生选择器卡片（推荐项放首位、label 加 `(Recommended)`、description 写理由；开放题可无选项或仅给方向；多答案题 `multiSelect:true`）；单次调用题数受宿主机限制（计划 ≤8）；超过时按依赖边界拆成多次调用，每批答案返回后再发下一批。用户要求文字或原生提问工具不可用时，回退为正文文本格式：`❓ **Q<n>** - **标题**：题干` + `➡️ 推荐答案`，用户逐条回复。
- ID/header：`id=q<n>` 全局唯一只增；`header=Q<n>·短标题`；跳过的题下轮可沿用原编号换问法重问；跳过不计入同意/拒绝；自定义文本按原意记录。
- P0 纯技能只能靠提示词声明；P1 插件在调度器中强制并由测试覆盖。

### 4.4 最小持久化、续接与压缩摘要

**只允许写入以下字段（结构化 JSON 为事实源；Markdown 仅人类可读派生稿）：**

```json
{
  "schemaVersion": 2,
  "taskId": "uuid",
  "workspaceId": "hash-or-id",
  "title": "任务短名",
  "status": "eliciting | awaiting_confirm | confirmed | closed",
  "confirmEpoch": 1,
  "createdAt": "ISO-8601",
  "updatedAt": "ISO-8601",
  "decisions": [
    {
      "qid": "q3",
      "topic": "状态文件是否默认开启",
      "caseId": "persist-default",
      "optionId": "A",
      "label": "默认开启",
      "custom": false,
      "source": "card | text_fallback",
      "anchor": "<host-derived message id | native interaction id | null>",
      "rev": 2,
      "asOf": "ISO-8601",
      "supersedes": "q3#rev1-or-null",
      "confirmed": true
    },
    {
      "qid": "qc1",
      "topic": "共识确认",
      "caseId": "consensus-confirm",
      "optionId": "confirm",
      "label": "确认共识",
      "custom": false,
      "source": "card",
      "anchor": { "kind": "card", "cardId": "<native interaction id | null>" },
      "rev": 1,
      "asOf": "ISO-8601",
      "confirmed": true,
      "confirmEpoch": 1
    }
  ],
  "rules": [
    { "id": "r1", "text": "用户确认的约束/验收口径短句", "confirmed": true, "asOf": "ISO-8601" }
  ],
  "facts": [
    { "id": "f1", "claim": "一句可复核的事实", "source": "path:line | URL | commit", "asOf": "ISO-8601", "verifiedBy": "subagent id-or-run" }
  ],
  "open": [
    { "qid": "q4", "title": "≤140 字的短标题", "dependsOn": ["q3"], "rev": 1 }
  ],
  "nextFrontier": ["q4", "q5"]
}
```

**字段语义（回应"恢复后看不懂历史决策"）：**

- `decisions[].topic`（**必填，≤80 字**）：当时这道题在决定什么主题/配置项，例如"状态文件是否默认开启"；取自问题的 `header/topic`，**不是完整题干**。禁止落盘完整题干的前提下，靠 `topic` 让新会话看到 `{topic, label}` 就能理解该决策的含义；若主题过短导致歧义，允许在 80 字内写清对象（如"是否把状态文件默认放在用户级目录"）。
- `decisions[].caseId`：与题目定义中稳定的场景/案例标识（上游 v2 输入里的 case 标识）一一对应；恢复/校验时要求 `optionId` 属于该 `caseId` 的选项集，`label` 与该选项当时展示的文本一致；`qid` 标识发问题的轮次编号，同一 `qid` 重问产生新 `rev` 并 `supersedes` 旧记录（旧 `topic` 可不同，保留在旧记录中）。
- `decisions[].source`：`card`（原生选择，由代码写入，默认路径）或 `text_fallback`（文字回退，模型经 `parallax_state.record_text_decision` 写入，标 `source:"text_fallback"`）；`confirmed:true` 仅在用户实际作答时写入。
- `decisions[].anchor`：由插件从宿主上下文自动注入的审计元数据，**不接受模型传入**，不含消息正文；按 `source` 分流——`source:"card"`（原生卡片路径，插件代码写入）允许记录宿主原生确认交互返回的交互 ID，宿主未返回时写 `null`，**不得因缺少消息锚点而拦截或丢弃原生卡片决策**；`source:"text_fallback"` 必须携带从宿主工具调用上下文自动提取的当前轮次/最新用户消息 ID，拿不到则不落盘。消息锚点强校验（旧锚点/跨轮复用必须拒绝）**仅约束 `text_fallback` 与 `set_status(confirmed)`**。P0.5 冻结 `docs/TOOL-SCHEMA.md`（S4）时须写明此分流语义。
- `confirmEpoch`（确认周期，P0.5 二审补充）：任务级整数，`start` 时为 0，每次进入 `awaiting_confirm` 时 `+1`；`caseId:'consensus-confirm'` 的决策由插件记录写入时的 `confirmEpoch`（决策级同名字段，**仅** `consensus-confirm` 决策携带，其它决策不得出现该字段）。`set_status(confirmed)` 只接受 `confirmEpoch` 与任务当前值一致的确认证据——确认卡或文字回退的"还需修改"（`caseId:'consensus-confirm'` + `optionId:'revise'`，插件自动回到 `eliciting`）或 `closed → resume` 之后，旧周期的确认自然失效，不得跨周期复用（AC-09；细则 `docs/TOOL-SCHEMA.md` §4.1/§5）。
- `facts`：只存已核实且带来源的断言（或明确标注 unknown 的未决项）；Prompt-Architect 的"推测/假设"只在当前会话展示，不写入 `facts`。
- `open`：未决问题的**标题与依赖**，不含题干正文；`nextFrontier` 列出下一轮候选 `qid`，与 `open` 的 qid 一致（由代码校验）。
- `rules`：只存用户确认的短约束/验收口径，不存模型自行推导的规则。

**禁止写入（任何文件、日志、issue、提交都不得出现）：**

- 完整聊天记录、系统提示词/工具输出原文、用户上传的原始文档/样稿全文、完整题干；
- 原始提示词全文与 Prompt-Architect 交付的提示词正文（只存在于当前会话输出中；原始提示词逐字稿仅在当前会话展示，且隐私红线优先）；
- 凭据、密钥、访问令牌、未脱敏的客户/私人资料；
- 模型未确认的推测、假设；
- 大段引用文本（只存来源指针与一句摘要）。

**自由输入与"尽力脱敏"的定位：**

- `store.js` 对用户自由输入（自定义答案、规则短句）做**尽力而为的模式检测**（如常见密钥前缀/高熵串/`password=`、`token:` 等；规则库保持小且可测试）作为防呆兜底；
- 这**不是安全边界**：可能漏掉无固定格式的客户机密、也可能误杀正常 ID/代码片段；检测到疑似凭据时**拒绝写入并提示用户改写为不含凭据的表述**（同时该轮仍可继续，不阻塞访谈）；用户可在配置中开启"严格模式"（自由输入一律不落盘，仅存选项 id/代码生成的标准化短标签）；
- 文档与提示语明确告知：**用户应避免在访谈自由输入中粘贴密钥、口令、客户原文或其它敏感原文**；不要依赖正则实现绝对安全；仍应保留用户主动清除与关闭落盘（U2）能力。

**保存时机与语义：**

- 只在决策被用户确认、轮次结束且用户实际作答、任务关闭或显式记录时提取；**未决内容不折叠成结论**；
- 决策由工具返回的原生选择直接写入结构化记录（不经模型转述）；模型只补充理由/摘要句（可空）；
- 修订用新记录 + `rev+1` + `supersedes`，追加写、不静默覆盖；启动时以最新 `rev` 为准；
- 恢复时先校验 `taskId/workspaceId` 与选项标签/编号是否仍匹配；不匹配的项标为失效并重问，不沿用；
- 用户可列出任务、查看状态、清除（`clear --task <id>` / 指令 `forget`）；清除为真删除（P1 无历史层）；配置 `persist=false` 时所有保存返回 `saved:false` 并如实告知；
- **存储位置（U3 定稿）**：P1 固定用户级 `~/.dsh/parallax-architect/state/`（Windows `%USERPROFILE%\.dsh\parallax-architect\state\`），写盘统一由 `src/store.js` 接管；**P0 不落盘**——纯 Markdown 技能只做会话内协议/模板走查，不调用文件写入工具创建 `~/.dsh/` 下任何目录/文件（避免宿主工作区沙箱限制或高危路径弹窗）；**默认不写工作区**，不依赖 `.gitignore` 防护；可选 `export --task <id> --to <path>` 仅在用户显式执行时导出单个任务摘要，并提醒目标路径可能位于 Git 仓库；状态文件权限最小化（用户目录；原子写：写临时文件后 rename）；**不进插件仓库**；
- 恢复流程：读索引/任务卡 → 校验版本 → 恢复已确认决策（含 `topic`）/规则/事实 → 恢复未决 `open/nextFrontier` → 向用户简短复述恢复到的状态 → 只对失效/冲突项重问；**恢复历史不构成执行授权**。

**参考 billion-context 的压缩纪律（只借方法，不复制代码/正文）：**

| billion-context 做法 | 本项目对应 |
|---|---|
| 只压缩已消费的区间 | 只提取已确认/已结束轮次；活跃未决问题不折叠 |
| 带 `asOf` 的自包含摘要、历史当历史读 | 每块记录 `asOf` 与来源；恢复时复述为"此前状态"，不作为当前指令 |
| 分层（续接卡 + 详细块）/ 按需检索 | P1：任务续接卡（一屏）+ 按轮/主题分块 + 按 id/关键词检索；P0：仅在会话内演示续接卡 + 追加块格式，不写文件 |
| 保留关键原句不转述 | 决策保存原始选项 id + 当时可见短标签 + `topic`（不靠模型改写）；规则保存用户确认短句；事实保存来源指针 |
| 可解压回原文 | **不借鉴**：本项目不保留原文层，恢复只能到达结构化纪要；必须诚实说明 |
| 模型可反复修改摘要 | 不让模型重写历史：结构化记录由代码直接写，模型仅按 `parallax_state` 写新增短记录；修订用新块 `supersedes` |

### 4.5 Prompt-Architect 部分的不可变规则

- 隐私与授权红线优先于全文展示、逐字保留与效果验证：疑似凭据用占位符；无权展示的私人/客户资料用占位符并说明脱敏范围；脱敏稿不得称"逐字副本"；引用不可信内容用纯文本/代码块；不把原文、样本、私有路径放进外发请求；
- 五部分交付与六维评估保留；未实测写"预期评估"；
- 已确认决策不重复问；Parallax 阶段问过的用户偏好直接沿用；
- 实测必须单独同意，且同模型设置/工具权限/初始上下文、两份独立干净会话、只替换提示词；
- Fast Path（B/C）只执行本节的交付契约，不启动完整设计树访谈；不得以"先 grill 一下"为由强制多轮访谈。

---

## 5. 仓库结构（建议，受托方可按 DSH 打包要求微调）

```text
dsh-parallax-architect/
├─ README.md                         # 定位、安装、用法、许可摘要、上游基线、Fast Path 说明
├─ LICENSE                           # 混合许可总声明（指向 LICENSES/）
├─ LICENSES/                         # 仅 4 份分发组件许可：MIT-ParallaxWish / MIT-MattPocock / MIT-Project / PolyForm-Noncommercial-1.0.0
├─ THIRD_PARTY_NOTICES.md            # 分发组件归属 + 设计参考/致谢（hoodoos/grill-me、billion-context）
├─ package.json                      # name/version/exports/dsh.bundle.patch；license: SEE LICENSE IN LICENSE
├─ cordis.patch.yml                  # DSH bundle 补丁（沿用 ParallaxWish）
├─ index.js                          # DSH 插件入口（fork 上游；最小改动）
├─ core.js                           # 上游核心（fork；按需改）
├─ decisions.js                      # 上游决策存储（fork；扩展为持久化）
├─ src/
│  ├─ scheduler.js                   # 本项目原创（MIT）：batch 调度、frontier 顺序、依赖边界
│  ├─ store.js                       # 本项目原创（MIT）：最小 JSON 状态存储、版本/清除/原子写、状态机
│  ├─ skill-register.js              # 本项目原创（MIT）：内嵌技能注册（P0.5 验证后定稿）
│  └─ adapters.js                    # 本项目原创（MIT）：上游 userQuestions / flow 适配层（隔离上游改动）
├─ skills/
│  └─ parallax-architect/
│     ├─ SKILL.md                    # 融合技能（含 Fast Path、改编标注；正文 ≤8,000 字符；由插件内嵌注册）
│     └─ references/                 # 可选：按需加载的细则/模板（不得含第三方 NC 原文以外的未标注内容）
├─ upstream.lock.json                # 机器可读上游基线（固定 SHA/版本、许可哈希；不做 lastSeen 回写）
├─ scripts/
│  ├─ check-upstreams.mjs            # 巡检/生成报告；默认只读；仅 ParallaxWish 可触发建 PR
│  └─ check-licenses.mjs             # 许可守卫（CI 中运行）
├─ tests/                            # 确定性单元 + 契约 + license 测试 + fixtures
├─ docs/
│  ├─ COMMISSION.md                  # 本委托书（入库前必须脱敏并已无本机路径）
│  ├─ DSH-API-SPIKE.md               # P0.5：目标 DSH 版本与 API 实测报告
│  ├─ TOOL-SCHEMA.md                 # P0.5 冻结的工具名、入参、返回、错误码、状态机
│  └─ ACCEPTANCE.md                  # 验收证据与记录
└─ .github/workflows/
   ├─ ci.yml
   └─ upstream-watch.yml             # 每周巡检 + 手动触发；维护单个汇总 Issue；仅代码基线建 PR
```

**无 `upstream/` 快照目录**：上游文本变化通过 GitHub Compare 链接人工查阅，决定移植时再按需拉取；不在仓库内维护不参与运行的参考副本。

---

## 6. 分阶段执行计划与验收

### 6.1 P0 — 文本与仓库骨架（M0）

1. 创建公开 fork 仓库（不动 `main`），从 `v0.5.0-beta.1` 建产品分支 `parallax-architect` 并设为默认分支（见第 7 节），落地文件结构与许可文件；
2. 定稿融合技能 `skills/parallax-architect/SKILL.md`（正文 ≤8,000 字符，细则放 `references/`）：含 4.1 工具面原则、4.2 触发分类与 Fast Path、4.3 batch、4.4 持久化字段（含 `decisions[].topic`）与红线、4.5 Prompt-Architect 规则、改编标注与来源；按 U5 移植 fresh-context subagent 与 "every fact looked up"（技能标注 `Adapted from ...@49dd158d…; ports ... from 5f1b898d…`）；P0 只写技能文本/模板，不落盘；
3. 写 `THIRD_PARTY_NOTICES.md`、`README.md`（先写设计与安装说明）、`LICENSES/` 4 份、`upstream.lock.json`（5 个来源基线 + `licenseSha256`）、`scripts/check-licenses.mjs`、`scripts/check-docs-sanitize.mjs`（文档脱敏扫描）、**P0 最小版** `.github/workflows/ci.yml`（仅跑 check-licenses 与脱敏扫描，不含单测；Action 以完整 SHA 固定）；
4. 写 `docs/ACCEPTANCE.md` 骨架；确认 `docs/COMMISSION.md` 已脱敏（无本机绝对路径/用户名；U6 占位符保留）；
5. P0 不安装、不改本机 profile、**不落盘**（不要求纯 Markdown 技能调用文件写入工具操作 `~/.dsh/`；仅做会话内协议/模板走查）；本地人工走查技能文本与 Fast Path 清单（不冒充实测）。

**P0 出口条件**：许可文件齐全且 check-licenses 通过；融合技能覆盖所有已定决策并 ≤8,000 字符（超出须记录理由并拆分）；没有未标注的第三方文本；文档脱敏检查通过；`upstream.lock.json` 中 Matt Pocock 基线已对齐移植后的 `5f1b898d…`；P0 PR 上最小版 `ci.yml`（check-licenses + 脱敏扫描）通过。**P0 合并后即可启用「只要求 `ci.yml`」的分支保护**（第 7 节步骤 5），P1 只向同一 `ci.yml` 追加单测，无需改动保护配置。P0 验收仅覆盖文本与会话内走查；实际持久化与工具行为由 P1 AC-06–AC-10 验收。

### 6.2 P0.5 — DSH API 技术探针（Spike，M0.5）

**目的**：在写 P1 代码前，实测目标 DSH 版本（记录 Desktop 版本号/运行时版本/日期，写进 `docs/DSH-API-SPIKE.md`）的插件宿主 API（技能注册、一次多题 ask、工具注册与 Schema、锚点自动读取、存储权限），避免返工。

| 探针 | 要验证的问题 | 产出 |
|---|---|---|
| S1 Skill 注册 | `ctx.skills.register(...)` / `ctx.skills.registerProvider(...)` 在目标 DSH 是否可用；注册后的技能能否在新会话被加载、是否支持多文件/references、命名冲突与热更新行为、是否需要额外权限 | 结论 + 可用调用片段 + fallback |
| S2 一次多题 ask | `ctx.userQuestions.ask({ questions: [...] })` 实际是否支持一次 1–8 题？返回结构是什么？跳过/留空/自定义文本/多选如何表达？`status` 状态值？单题/上限约束？是否支持 `header`/推荐项/说明？原生选择是否带稳定 id/值？ | 结论 + 真实响应样例（脱敏）+ 约束数字 |
| S3 工具注册与 Schema | 插件能否同时注册提问工具与 `parallax_state`；JSON Schema 校验/错误返回；复合入参（`update_round` 的 `addRules/addFacts/open/nextFrontier`）的单事务校验与原子拒绝能力；模型可见的工具说明长度限制；对非法参数/状态转移的拒绝能力 | 冻结 `docs/TOOL-SCHEMA.md` 草案 |
| S4 会话锚点与事件 | **插件能否从宿主工具调用上下文（`ctx`/session）直接读取当前轮次与最新用户消息 ID（不得依赖模型入参）**；能否校验并拒绝旧锚点/跨轮复用；原生确认作答的宿主返回结构；会话重启/恢复事件 | 锚点自动提取方式、可验证依据、校验代码与 fallback；在冻结的 `docs/TOOL-SCHEMA.md` 写明：`card` 路径 `anchor` 允许记录宿主原生交互 ID 或 `null`，消息锚点强校验仅约束 `text_fallback` 与 `set_status(confirmed)`，不得误拦原生卡片写入 |
| S5 存储与权限 | 用户级 `~/.dsh/parallax-architect/state/` 可写、权限、原子 rename 在 Windows 的行为 | 存储实现约束 |

**Fallback 预案（探针若失败，写入报告并据此修改方案与 AC）：**

- S2 若不支持一次多题：原生 UI 的 `batch` 实际限制为 1（每次调用一题、同轮多次调用）或采用正文文本多题回退；同步修订 4.3 与 AC-07，不假装支持 1–8 卡片；
- S1 若无法内嵌注册技能：改用 bundle 安装时随附技能目录/由 DSH 技能提供者机制加载，或 README 写明一次性手动放置步骤（需委托方确认）；同步修订 AC-06；
- S3 若难以注册第二个工具：退化为扩展提问工具参数加签名的 `action` 子对象（必须保留代码层校验与状态机），并在 `TOOL-SCHEMA.md` 记录原因；
- S4 若无法从宿主上下文自动读取并验证当前用户消息锚点：`set_status(confirmed)` 只能由原生结构化确认交互写入（插件直接记录宿主返回值），模型不得经 `parallax_state` 触发 `confirmed`；文字回退决策拿不到自动锚点时不落盘；同步修订 `TOOL-SCHEMA.md` 与 AC-09。

**P0.5 出口条件**：`docs/DSH-API-SPIKE.md` 完成（每项有结论、证据、目标版本、限制与 fallback 决定）；`docs/TOOL-SCHEMA.md` 冻结工具名、字段、返回、错误码、状态机；委托方知悉探针结论后进入 P1。**P0.5 未通过前不写 P1 运行时代码。**

### 6.3 P1 — 插件实现（M1）

1. 按冻结的 `TOOL-SCHEMA.md` 实现：保留 v2 协议能力（风险/熵、dependsOn、rev/supersedes、原生选择）；落地 `parallax_ask` 与 `parallax_state`；实现 `update_round` 单次原子批处理；所有确认锚点从宿主上下文自动提取（或按 S4 fallback 走原生确认交互），不设模型锚点入参；
2. 实现 batch 调度（全局默认 1 + 单次覆盖 1–8，依赖边界分批）；实现文字回退与 `record_text_decision` 校验；**D3 门禁**：最坏情况 8 题答题卡须在隔离 Web/桌面实测并留证据后方可放行（AC-07），实测上限 <8 时按上限下调并同步修订文档，不得静默降级；
3. 实现 `src/store.js`：4.4 schema（含 `decisions[].topic`）、用户级固定目录、原子写、列表/恢复/清除、`saved:false`、状态机与长度校验、字段白名单；`decisions` 由原生答案直接写入；`anchor` 只由插件代码注入；P0 不启用写盘（写盘仅 P1）；
4. 实现内嵌技能注册（P0.5 裁决 D1 方案 c：`ctx.skills.register` 以 `content` 注册 SKILL.md 正文，以 `resourceBase:{kind:'directory'}` 暴露包内 `skills/parallax-architect/` 目录供模型按需读取 `references/*.md`；`skills/` 纳入 `package.json` `files`，不手动复制），保证安装一个 bundle 后技能与工具均可用；
5. 实现 Prompt-Architect 输出契约（融合技能/参考文件中的文本 + 校验）；确保 Fast Path 不建任务、不落盘提示词；
6. 实现 `scripts/check-upstreams.mjs`、`.github/workflows/upstream-watch.yml`（按第 8 节精简设计）；`scripts/check-licenses.mjs`、脱敏扫描与 `.github/workflows/ci.yml` 已在 P0 入库，P1 **仅向同一 `ci.yml` 追加确定性单测步骤**，不新建第二个 CI workflow；
7. 写确定性测试（见 6.5）；真实 LLM 行为只用少量人工/本地走查验证，不进 CI。

### 6.4 P2 — 发布（M2）

1. 在 CI 通过的 `parallax-architect` 分支打 tag（建议 `v0.1.0`），创建 GitHub Release，附件为可分发的 bundle/tarball（如 `npm pack` 产物；即使不发布 npm 也作为 Release 附件）；
2. `docs/ACCEPTANCE.md` 填入每项 AC 的证据（命令/截图/链接）；README 增补实际安装步骤与已知限制；
3. 如委托方确认要做，再在本机 DSH 安装验证（单独授权步，不自动执行）；验证通过后回填记录与执行回执。

### 6.5 验收标准（AC）

| 编号 | 验收标准 | 验证方式 | 阶段 |
|---|---|---|---|
| AC-01 | GitHub 上存在公开仓库，显示 fork 自 `misakadengdeng/DSH-ParallaxWish`；**默认分支为 `parallax-architect`**；`main` 未被产品代码覆盖；upstream remote 正确 | 网页检查 + `git remote -v` + `git branch -a` | P0 |
| AC-02 | 产品分支基于 `v0.5.0-beta.1`（commit 记录在 lock/README）；未把 main 0.4.0-alpha.2 误作基座 | `git merge-base`/tag 对比 | P0 |
| AC-03 | `LICENSE`、`LICENSES/` 4 份（MIT×3 + PolyForm NC×1）、`THIRD_PARTY_NOTICES.md`、`upstream.lock.json`（5 个来源基线与 `licenseSha256`，Matt Pocock 基线 `5f1b898d…`）、`scripts/check-licenses.mjs` 齐全；版权行/Required Notice 原样；参考项目仅在致谢不在 `LICENSES/`；`package.json` 不写 MIT；check-licenses 通过并在 P0 PR 的 `ci.yml` 中运行 | `node scripts/check-licenses.mjs` 输出 + P0 PR 的 CI 链接 | P0 |
| AC-04 | 融合技能覆盖：显式触发分类、**Fast Path**、设计树/frontier、fresh-context 查证、every fact looked up、跳过≠同意、共识门禁、batch 1–8 默认 1、最小落盘/禁止项、`decisions[].topic` 必填、Prompt-Architect 五部分+六维+隐私优先、改编标注（含 49dd158 与 5f1b898 来源）；正文 ≤8,000 字符（超出有记录并拆分） | 人工走查清单 + `docs/ACCEPTANCE.md` + 字符统计（P0 仅走查文本规则，不含落盘/插件行为实测） | P0 |
| AC-05 | **P0.5 探针报告与冻结的 `TOOL-SCHEMA.md` 存在**：Skill 注册、一次多题 ask（或 fallback）、工具注册/校验（含 `update_round` 原子性）、锚点（含代码能否自动读取当前轮/最新用户消息 ID，或记录 fallback）、存储均有结论且可追溯到目标 DSH 版本的源码行号；无未决探针项。**P0.5 为静态源码探针**；运行态实测（S4 锚点读取、S5 写盘 + rename、隔离 profile 加载、答题卡渲染）属 **P1 开工后的隔离环境门禁**（D2/D3），实测推翻任何结论时先修订本文件与 `TOOL-SCHEMA.md` 再改代码；**合并 P0.5 PR 不等于本项通过**，本项在 P1 运行态证据补齐前保持"待验收" | `docs/DSH-API-SPIKE.md`、`docs/TOOL-SCHEMA.md` 审阅 + P1 隔离运行态实测记录 | P0.5 / P1 |
| AC-06 | 单个 DSH bundle 安装后：技能可被发现/加载，工具（`parallax_ask` + `parallax_state`）可调用；不依赖手动复制 skill 文件（或按探针 fallback 记录并经委托方确认）。技能正文经 `register` 自动注册，`references/` 随 bundle 以 `resourceBase` 目录可读（P0.5 裁决 D1 方案 c）。**自动化验证一律在临时 `DSH_HOME` 的隔离环境（headless/Web）进行**，不写真实 `~/.dsh`；桌面 GUI 是否遵循 `$DSH_HOME` 未验证，桌面冒烟需单独授权，未做前桌面端状态记"未验证" | 隔离环境安装验证（自动化）+ 测试；桌面端另需授权 | P1 |
| AC-07 | batch 默认 1；全局配置与单次覆盖按范围生效；超上限按依赖边界拆批；下游依赖不提前问；`batch=1` 与 `batch>1` 行为测试通过。**P1 放行门禁（D3）**：最坏情况 8 题答题卡的渲染、提交、回填与 `ask` 写入须在隔离 Web/桌面实测并留截图/日志证据；未实测前本项不得判通过；若实测可用上限 <8，按实测上限下调 `maxQuestions` 并同步修订 `TOOL-SCHEMA.md`、`ACCEPTANCE.md`、SKILL 后再验收，**不得静默降级** | 单元/夹具测试 + 隔离环境 8 题实测证据 | P1 |
| AC-08 | 持久化：只写 4.4 允许字段且 `decisions[].topic` 非空（≤80 字）、`caseId/optionId/label` 对应可由代码校验；`update_round` 单事务原子校验（任一非法子项整批拒绝、不部分写入）；`anchor` 只由插件注入且不接受模型入参——`card` 路径允许记录宿主原生交互 ID 或 `null`、**不得因缺消息锚点被误拦**，`text_fallback` 路径拿不到自动锚点则不落盘；默认写用户级目录；重启/新会话可恢复决策/规则/事实/未决 frontier；不存原始文档、题干全文、提示词全文、完整聊天、凭据；清除后文件删除；`saved:false` 准确；恢复后能看懂历史决策在决定什么 | 单测 + 状态文件字段白名单扫描 + 人工恢复走查 | P1 |
| AC-09 | 中断恢复不构成执行授权；修订用 rev/supersedes 追加写；冲突/失效项重问；`set_status(confirmed)` 只接受宿主上下文自动提取的确认锚点（**不作为模型入参**；无法验证、旧锚点或跨轮复用必须被代码拒绝；或按 S4 fallback 仅原生确认可写入）；该强校验**仅约束 `text_fallback` 与 `set_status(confirmed)`**，不约束 `card` 路径写入；确认证据须绑定当前 `confirmEpoch`，跨确认周期（含 `closed → resume` 后）不得复用；确认卡或文字回退的"还需修改"（`caseId:'consensus-confirm'` + `optionId:'revise'`）由插件自动回退 `eliciting`，`set_status(eliciting)` 必须被拒绝；`resume` 仅接受 `closed`，`set_status(closed)` 自三个活动态均合法（TOOL-SCHEMA §4.1 合法跃迁表） | 单测 | P1 |
| AC-10 | Prompt 交付符合五部分/六维；未实测标"预期评估"；隐私红线优先于逐字展示；原文不写状态文件/仓库/日志；Fast Path 不走完整访谈且不建持久任务 | 固定夹具解析/模板校验 + 人工一次走查（非 CI 真实 LLM） | P1 |
| AC-11 | 上游巡检：每周 + 手动可触发；只维护单个 `[upstream-watch]` 汇总 Issue；报告含每个上游 Compare 链接与 LICENSE 哈希校验结果（含参考项 ④⑤ 的 `licenseSha256` 基线比对）；Matt Pocock lock 基线为 `5f1b898d…`；无 `lastSeen` 回写、无快照提交、无自动合入；仅 ParallaxWish 新 release 可建同步 PR（Job 2 显式添加 `upstream` remote；干净则 PR、冲突则报告） | `workflow_dispatch` 实测 + 脚本夹具 + Actions 日志 | P1 |
| AC-12 | CI（`ci.yml` 自 P0 起存在：P0 最小版含 check-licenses + 脱敏扫描，P1 追加确定性单测；Node 20/22，可选 24）通过；license-check 通过；无第三方凭证入库；**CI 只跑确定性测试，不调用真实 LLM**；无 GitHub App/PAT 额外 secret（使用默认 `GITHUB_TOKEN`；不写 commit status、无 `statuses: write`）；分支保护只要求 `ci.yml`，人工向同步 PR 分支 push commit 后可触发完整 `ci.yml` 并合并 | Actions 结果 + workflow 文件审阅 | P1 |
| AC-13 | 入库的 `docs/COMMISSION.md`（及仓库其它文档）无本机绝对路径、Windows 用户名、私有 URL/凭据；扫描脚本 `scripts/check-docs-sanitize.mjs` 已入库、通过并在 P0 PR 的 `ci.yml` 中运行；文末执行回执模板存在 | `node scripts/check-docs-sanitize.mjs` 输出 + P0 PR 的 CI 链接 + 人工检查 | P0 |
| AC-14 | GitHub Release 存在、可下载附件、README 安装步骤与实际一致；已知限制与上游基线列出；未发布 npm/市场 | 网页检查 + 下载回验 | P2 |
| AC-15 | 执行回执已填写（附录 C），AC-01–AC-14 均有结果与证据链接；无未关闭的 `license-review` 未决项 | `docs/ACCEPTANCE.md` + 回执 | P2 |

**测试边界说明（回应"收窄测试预期"）：**

- CI 只运行**确定性**测试：状态文件字段白名单/禁止项扫描、状态机与迁移、Schema 校验、batch/依赖调度、固定输入下 Prompt 输出模板的结构校验（对预置输出样例，不调模型）、许可文件哈希、巡检报告渲染与幂等逻辑、workflow YAML 静态检查等；
- **不在 CI 中调用真实 LLM**（不烧 token、不产生偶发红灯）；融合技能是否被模型正确遵循，用少量人工/本地走查（记录日期、模型与版本、输入输出摘要）放在 `docs/ACCEPTANCE.md` 的"人工评测"小节，不阻塞 CI；需要评测时另行安排。

---

## 7. GitHub 委托执行流程（受托方操作清单）

> 本节为执行步骤；`<GITHUB_OWNER>`、仓库名、最终包名在委托方确认后替换。命令为示例（Windows/任意 shell 等价命令均可）。执行前先 `gh auth status` 确认具备目标账号权限。

1. **确认未决项**：请委托方确认本文件 v1.2、填写 U6（`<GITHUB_OWNER>`、最终仓库名、公开可见）并给出开工指令。
2. **建公开 fork**：在 GitHub 上 fork `misakadengdeng/DSH-ParallaxWish` 到 `<GITHUB_OWNER>`，重命名为 `dsh-parallax-architect`（GitHub 网页或 `gh repo fork` 后 `gh repo edit --rename`）；保留 GitHub 的 fork 关系。
3. **克隆、接线 upstream、建产品分支（不覆盖 `main`；无需 force a push）**：
   ```bash
   git clone https://github.com/<GITHUB_OWNER>/dsh-parallax-architect.git
   cd dsh-parallax-architect
   git remote add upstream https://github.com/misakadengdeng/DSH-ParallaxWish.git
   git fetch upstream --tags
   # main 保持 fork 自带的上游 main 镜像（80c02b25 / 0.4 alpha），不在此放产品代码
   git checkout -b parallax-architect v0.5.0-beta.1
   git push -u origin parallax-architect
   # 在 GitHub 仓库 Settings → Branches 将默认分支改为 parallax-architect
   gh repo edit <GITHUB_OWNER>/dsh-parallax-architect --default-branch parallax-architect
   ```
   说明：产品分支从 tag `v0.5.0-beta.1` 新建，不是改名/覆盖 `main`；即使它与 `origin/main` 非快进关系也不受影响，**不要强推 `main`**。若 fork 的 `main` 落后，可用 GitHub "Sync fork" 单独同步上游 `main`，与产品分支无关。在 README 与 `upstream.lock.json` 记录：`baselineTag=v0.5.0-beta.1`、commit `711fa1fe1873969d195c5f6090bcb11940aa04ef`；执行时用 `git ls-remote`/tag 解引用核对 tag 实际指向（本次因匿名 API 限流未二次核对 tag ref）。
4. **落地 P0 文件**：许可文件、notices、`upstream.lock.json`、`scripts/check-licenses.mjs`、`scripts/check-docs-sanitize.mjs`、最小版 `.github/workflows/ci.yml`、融合技能、README、`docs/COMMISSION.md`（本文件）、`docs/ACCEPTANCE.md`；分支 `feat/p0-skeleton` → PR **target `parallax-architect`**（用 `gh pr create --base parallax-architect` 或网页）。
5. **配置分支保护**：对 `parallax-architect` 要求 PR + 所需检查通过（**只要求 `ci.yml` 的检查**）；禁止直接 push；`main` 也不接受产品提交（仅作上游镜像，可一并保护）。**不要设置 `upstream-sync/ci` 或任何独立第二状态名**：`GITHUB_TOKEN` 创建的同步 PR 不触发 `ci.yml`，人工审阅后向该 PR 分支推送至少一个 commit（例如更新 `upstream.lock.json` 的 `baselineTag/baselineCommit` 或微调适配层），该人类 push 会立即触发完整 `ci.yml`，通过后即可正常合并（见 8.4）。**阶段**：P0 合并后即可启用本保护（此时 `ci.yml` 只含 check-licenses 与脱敏扫描）；P1 向同一 `ci.yml` 追加单测，保护配置不变。
6. **落地 P0.5 探针**：分支 `spike/dsh-api` → PR（含 `docs/DSH-API-SPIKE.md` 与冻结的 `docs/TOOL-SCHEMA.md`）；合并后才开 P1。
7. **落地 P1**：分支 `feat/p1-plugin` → PR → CI 通过后合并；按 AC 逐项填证据。
8. **落地 P2**：tag + Release；确认 `upstream-watch` 每周定时已启用并手动 `workflow_dispatch` 验证一次。
9. **交接**：在 `docs/ACCEPTANCE.md` 汇总 AC 表与证据链接；填写附录 C 执行回执；向委托方报告未关闭项与已知限制。

**委托完成定义（DoD）**：D1–D7 存在且 AC-01 至 AC-15 全部有证据；无未处理的 `license-review` 未决项；未触碰上游仓库与本机现有 DSH 配置；公开文档不含本机路径/用户名/凭据；本文件底部"执行回执"（附录 C）由受托方与委托方填写签署。

---

## 8. 上游自动更新机制（精简版）

### 8.1 原则

1. **自动巡检只负责发现与提醒**：每周一次 + 手动触发，结果写入**一个**汇总 Issue，附带 Compare 链接与 LICENSE 哈希校验；**不自动把任何上游内容写入仓库**（除仅 `DSH-ParallaxWish` 的 merge 尝试 PR，且不自动合并）。
2. 一切以 **lock 中固定的基线 SHA/版本 + 许可文件哈希**为参照，不以浮动分支名或"latest"为准；不把 `lastSeen` 写回代码仓库（Issue 本身即提醒状态）。
3. 变更分级：**代码基座（自动尝试 merge 开 PR）/ 分发文本与参考（只在汇总 Issue 中报告，人工决定是否移植）**。
4. 不向上游写回任何东西；不在仓库里保存参考快照（无 `upstream/`）；不自动合入任何 PR。
5. 许可变化优先：报告醒目标注 `LICENSE-CHANGED` / `LICENSE-UNAVAILABLE`，并保持 `license-review` 未决提醒直到人工裁决。

### 8.2 同步清单与策略矩阵

| 上游 | 跟踪对象 | 触发条件 | 自动动作 | 自动合入？ | 人工/受托方后续 |
|---|---|---|---|---|---|
| ① `misakadengdeng/DSH-ParallaxWish` | Releases/Tags（含 prerelease） | 最新 release/tag 的目标 commit ≠ lock 的 `baselineTag/baselineCommit` | **唯一自动建 PR 的上游**：从 `parallax-architect` 建临时分支，`git fetch upstream --tags && git merge --no-ff <newTag>`；干净则在同一 workflow 内先跑确定性测试+许可检查，再推分支并开 PR（目标 `parallax-architect`）；冲突则 `merge --abort`，把冲突文件与 compare 链接追加到汇总 Issue，不建分支 | **否**（永不自动合并） | 复核上游协议是否变更（schemaVersion/接口）、解决冲突、更新适配层、移植后由人工合并 PR 并更新 lock 基线 |
| ② `misakadengdeng/Prompt-Architect` | `main` 上 `SKILL.md`、`LICENSE` 的 commit | 路径最新 commit ≠ lock 的 `baselineCommit` | 只在汇总 Issue 报告：旧→新 SHA、Compare 链接、`LICENSE` 哈希 `unchanged/changed`；**不拉文件、不改产品文本、不开 PR** | 不适用 | 人工读 Compare 决定是否移植进融合技能；决定后手工更新 `skills/` 内 `Adapted from ...@<sha>` 与 `upstream.lock.json` 基线（即使决定不移植，也以一次人工提交更新基线表示"已评估"） |
| ③ `mattpocock/skills` | `main` 上 `skills/productivity/grilling/SKILL.md`、`skills/productivity/grill-me/SKILL.md`、`LICENSE` | 同上 | 只在汇总 Issue 报告（Compare + 许可哈希）；不拉文件、不开 PR | 不适用 | 受托方对照本地卡片/batch/落盘差异评估移植（如 fresh-context、every fact looked up）；人工改技能并更新 lock 基线 |
| ④ `hoodoos/grill-me` | Releases 与 `main` 的 `README.md`、`docs/SESSION-PROTOCOL.md`、`packages/core/src/grilling.md`、`LICENSE` | 新 release 或路径变化 | 只在汇总 Issue 报告（Compare + 许可哈希）；不拉代码/正文 | 不适用 | 评估交互/协议变化是否有借鉴价值；如需引用正文再按 MIT 加归属；人工更新基线 |
| ⑤ `ranxianglei/billion-context` | GitHub Releases/最新 tag + npm registry `billion-context` 的 `dist-tags.latest` + README/LICENSE 路径 | 新 release/npm 版本或路径变化 | 只在汇总 Issue 报告（版本、发布时间、Compare/变更链接、许可哈希）；不拉代码 | 不适用 | 评估压缩/续接设计更新；不复制；人工更新基线 |

### 8.3 `upstream.lock.json` 模板

```json
{
  "schemaVersion": 2,
  "updatedAt": "2026-12-30T00:00:00Z",
  "upstreams": [
    {
      "id": "dsh-parallax-wish",
      "repo": "misakadengdeng/DSH-ParallaxWish",
      "role": "code-fork",
      "license": "MIT",
      "licenseFile": "LICENSES/MIT-ParallaxWish.txt",
      "licenseSha256": "<computed-at-setup>",
      "track": {
        "kind": "releases",
        "includePrerelease": true,
        "baselineTag": "v0.5.0-beta.1",
        "baselineCommit": "711fa1fe1873969d195c5f6090bcb11940aa04ef"
      },
      "sync": { "mode": "merge-pr", "autoMerge": false }
    },
    {
      "id": "prompt-architect",
      "repo": "misakadengdeng/Prompt-Architect",
      "role": "distributed-text",
      "license": "PolyForm-Noncommercial-1.0.0",
      "licenseFile": "LICENSES/PolyForm-Noncommercial-1.0.0.txt",
      "licenseSha256": "<computed-at-setup>",
      "track": {
        "kind": "path-commits",
        "ref": "main",
        "paths": ["SKILL.md", "LICENSE"],
        "baselineCommit": "c9a891cda71f2e2859e0a08e612c74e2dd5202ce"
      },
      "sync": { "mode": "report" }
    },
    {
      "id": "mattpocock-skills",
      "repo": "mattpocock/skills",
      "role": "distributed-text",
      "license": "MIT",
      "licenseFile": "LICENSES/MIT-MattPocock.txt",
      "licenseSha256": "<computed-at-setup>",
      "track": {
        "kind": "path-commits",
        "ref": "main",
        "paths": [
          "skills/productivity/grilling/SKILL.md",
          "skills/productivity/grill-me/SKILL.md",
          "LICENSE"
        ],
        "baselineCommit": "5f1b898d6bba14deb58e3055ae5333753333b245",
        "baselineNote": "P0 ported fresh-context subagent and 'every fact looked up' from 5f1b898d6bba14deb58e3055ae5333753333b245 on top of pinned 49dd158d1076134a641b33efb035946536778336; skill attribution records both"
      },
      "sync": { "mode": "report" }
    },
    {
      "id": "hoodoos-grill-me",
      "repo": "hoodoos/grill-me",
      "role": "reference",
      "license": "MIT",
      "licenseFile": null,
      "licenseSha256": "<computed-at-setup>",
      "track": {
        "kind": "releases+path-commits",
        "includePrerelease": true,
        "ref": "main",
        "paths": ["README.md", "docs/SESSION-PROTOCOL.md", "packages/core/src/grilling.md", "LICENSE"],
        "baselineRef": "<resolve-at-setup>",
        "baselineNote": "local snapshot 2026-12-07, packages grill-me-ai@0.2.0"
      },
      "sync": { "mode": "report" }
    },
    {
      "id": "billion-context",
      "repo": "ranxianglei/billion-context",
      "role": "reference",
      "license": "MIT",
      "licenseFile": null,
      "licenseSha256": "<computed-at-setup>",
      "track": {
        "kind": "releases+npm",
        "npmPackage": "billion-context",
        "baselineVersion": "npm:0.1.219",
        "ref": "<default-branch-resolved-at-setup>",
        "paths": ["README.md", "README.zh-CN.md", "LICENSE"]
      },
      "sync": { "mode": "report" }
    }
  ]
}
```

说明：lock 只记录"已评估/已整合的基线"；**不记录 `lastSeen`，巡检不回写仓库**。参考项目 ④⑤ 同样记录 `licenseSha256`（`licenseFile: null`），仅用于巡检比对 `LICENSE-CHANGED`，不存许可文件、不进 `LICENSES/`。代码基座 PR 被人工合并时，同一个 PR 可更新 `baselineTag/baselineCommit`（或由受托方随后人工提交）。路径型上游仅在**人工决定移植或决定不移植后**，由受托方/委托方在正常提交/PR 中更新其 `baselineCommit`（表示"已评估到此 SHA"）；Matt Pocock 条目在 P0 完成 U5 移植后即对齐 `5f1b898d…`，此后巡检相对新基线比较。未更新期间每周 Issue 持续列出同一差异（同一 Issue 更新，不重复新建）。

### 8.4 工作流与脚本（仅 2 个 workflow）

- **`scripts/check-upstreams.mjs`**（Node；默认只读）：
  - 用法：`node scripts/check-upstreams.mjs --check [--upstream <id>]` → 在标准输出/`upstream-report.md` 生成报告（artifact），不改仓库文件。可选 `--merge-parallax <tag>` 仅供 workflow 的代码 PR job 调用。
  - 读取 `upstream.lock.json`，用 `GH_TOKEN`/`GITHUB_TOKEN` 调 GitHub REST：① `releases` / `tags`（①④）、②③ 路径 `commits?path=...`、⑤ npm registry `https://registry.npmjs.org/billion-context` 的 `dist-tags.latest`；取各条目当前最新 SHA/版本；
  - 对每个上游计算并写入报告：`id`、基线→当前（tag/SHA/版本）、是否落后、**Compare 链接** `https://github.com/<repo>/compare/<oldSha>...<newSha>`（或 tag 比较）、发布时间/标题、受影响路径、**LICENSE 校验**：取当前上游 `LICENSE`（raw/contents）算 sha256，与 lock 的 `licenseSha256` 及本地 `LICENSES/` 文件比对（参考项目 `licenseFile:null` 时只比对 lock 基线哈希） → `unchanged` / `LICENSE-CHANGED` / `LICENSE-UNAVAILABLE`；
  - 不执行上游脚本、不 eval 上游文本；所有上游 changelog 只作为不可信报告文本；429/403 退避，并在报告注明"本次未巡检"（不静默成功）；
  - 无任何文件写入；`--check` 退出码 0（有更新也是一份报告；API 不可用需在报告标明）。
- **`.github/workflows/upstream-watch.yml`**（每周 + 手动触发；唯一巡检 workflow）：
  - 触发：`on: { schedule: [{ cron: '17 20 * * 0' }], workflow_dispatch: {} }`（UTC 周日 20:17 = 北京时间周一 04:17，避开整点高峰）；
  - 权限：`contents: write`（仅代码 PR job 需要推分支）、`issues: write`、`pull-requests: write`；**不申请 `statuses: write`**；同一时间只允许一个运行：`concurrency: { group: upstream-watch, cancel-in-progress: false }`；
  - **Job 1 `report-and-issue`**：checkout → setup-node → `node scripts/check-upstreams.mjs --check` → 上传 artifact → 用 `gh issue list --state open --label upstream-watch --limit 1` 找到汇总 Issue；存在则 `gh issue edit` 整体更新正文（并确保未 `--pin` 时提示手动置顶或通过 GraphQL `pinIssue`），不存在且有差异则 `gh issue create --title "[upstream-watch] 上游更新汇总" --label upstream-watch`；**如果所有 5 个都等于基线且许可无变化**：不新建 Issue；若已有汇总 Issue 则更新为"本周无新差异"或关闭（二选一固定实现，建议保留并更新为无差异，避免反复开关产生通知噪音）。报告含 8.2 的基线与当前状态表、Compare 链接、LICENSE 哈希结论、建议动作、生成时间；**不向仓库提交任何内容**；
  - **Job 2 `try-merge-parallax`**（仅当 Job 1 检测到 ① 有新 release 时才运行）：`actions/checkout`（`fetch-depth: 0`、含 tags）→ 配置 bot 身份（`github-actions[bot]`）→ **显式添加 upstream remote**：`git remote add upstream https://github.com/misakadengdeng/DSH-ParallaxWish.git`（runner 默认只有 `origin`；也可直接 `git fetch https://github.com/misakadengdeng/DSH-ParallaxWish.git --tags`）→ `git fetch upstream --tags` → 基于 `origin/parallax-architect` 建 `upstream-sync/parallax-<shortsha>` → 尝试 `git merge --no-ff <newTag>`（若存在）：<br>　· 冲突：`git merge --abort`，用 `gh issue comment`/编辑汇总 Issue 追加"冲突文件 + Compare 链接"，不建分支；<br>　· 干净：在同一 job 运行 `npm ci`（或仓库实际安装）→ `node scripts/check-licenses.mjs` → 确定性测试；推分支并用 `gh pr create --base parallax-architect --head upstream-sync/parallax-<shortsha>` 开 PR（若同 head 已有 open PR 则跳过）；PR 正文含 release notes 链接、合并结果、**Job 2 预检结果摘要**、待办清单（复核协议/更新适配层/更新 lock 基线/人工推送 commit 触发 CI/人工合并）。**不自动合并，不自动更改基线，不写任何 commit status**；
  - **令牌与分支保护（v1.2 零 Secret 方案）**：默认只用仓库自带 `GITHUB_TOKEN`，**不需要 GitHub App 或 PAT secret**。`GITHUB_TOKEN` 创建的 PR 不触发 `pull_request` 事件工作流；同时分支保护**只要求 `ci.yml` 的检查**，不要为 bot 另设检查名。合并流程固定为：机器人开同步 PR → 人工审阅并向该 PR 分支**推送至少一个 commit**（例如更新 `upstream.lock.json` 的 `baselineTag/baselineCommit` 或微调适配层）→ 该人类 push 触发完整 `ci.yml` → 检查通过后由人合并。若只有机器人提交、无人 push 任何 commit，PR 会因缺少 `ci.yml` 检查而不能合并——这是预期门禁，不是故障。
- **`.github/workflows/ci.yml`**：
  - 触发：`pull_request`（base `parallax-architect`；含人工向 PR 分支 push 产生的 `synchronize`）与 `push`（`parallax-architect`）；分支保护唯一必需检查来自本 workflow；
  - 矩阵 Node 20/22（可选 24；按仓库实际支持）；步骤：安装 → `node scripts/check-licenses.mjs` → 确定性测试 → 文档脱敏检查 `node scripts/check-docs-sanitize.mjs`（本委托书及仓库文档无本机路径/用户名模式）。**分阶段**：P0 提交最小版（仅 check-licenses + 脱敏扫描），P1 在同一文件追加确定性测试步骤；文件名与 job 名保持不变，分支保护只配置一次。**不调用真实 LLM**；不 `pull_request_target` 检出/执行不可信代码；所有第三方 Action 用完整 commit SHA 固定（Dependabot 可管 Actions 自身版本 PR）。
  - 不需要 `upstream-sync.yml`，不需要 npm 发布 workflow，不需要 `upstream/` 目录或快照提交。

### 8.5 收到报告后的裁决流程

| 报告项 | 自动动作 | 谁看 | 判据 | 完成标志 |
|---|---|---|---|---|
| ParallaxWish 新 release，merge 干净 | 同步 PR（Job 2 预检结果写在 PR 正文；**不写 commit status**）+ 汇总 Issue 对应项 | 受托方审 PR；**人工向 PR 分支 push 至少一个 commit**（更新 lock 基线或微调适配层）触发 `ci.yml`，委托方/受托方合并 | 读 release notes；若 `schemaVersion`/输入输出契约/DSH API 变 → 更新适配层、`scheduler/store` 与测试；解决审查意见；确认 `ci.yml` 通过 | 人工 push 触发 `ci.yml` 且通过、PR 人工合并后，lock `baselineTag/baselineCommit` 已更新（PR 内或随后提交） |
| ParallaxWish 新 release，merge 冲突 | 汇总 Issue 追加冲突文件 + compare | 受托方 | 冲突多在上游改动密集处（`index.js`、`decisions.js`、`core.js`）；在本机/临时分支人工 merge 解决后走正常 PR | 解决 PR 合并 + 更新基线 |
| Prompt-Architect 路径变化 | 仅汇总 Issue（Compare + 许可哈希） | 受托方 | 逐段 diff：隐私/输出契约/阶段是否有语义变化；决定移植时同步修改 `skills/` 并保留 NC 与 Required Notice；许可变 → 委托方裁决，`license-review` 阻塞相关发布 | 人在正常 PR 中更新技能与 `Adapted from ...@<sha>`，并把 lock 的 `baselineCommit` 更新为已评估 SHA（决定不移植也更新以"确认已读"） |
| Matt Pocock grilling 路径变化 | 仅汇总 Issue | 受托方 | 对照本地偏离（卡片/Fast Path/batch/落盘/≤8）；评估是否移植；不覆盖融合技能 | 同上；基线更新 |
| hoodoos / billion-context 变化 | 仅汇总 Issue | 受托方提建议，委托方决定 | 是否影响交互协议/压缩续接设计；不复制代码/正文 | 记录采纳/不采纳；在正常提交中更新对应 `baselineRef`/`baselineVersion`（已评估） |
| 任一上游 LICENSE/Notice 变化、仓库私有/404 | 报告标 `LICENSE-CHANGED` / `LICENSE-UNAVAILABLE`；不自动做任何合并 | 委托方 | 是否仍可合规使用；替换来源或停止分发对应组件；开 `license-review` issue（人工/受托方开，不由机器人自动合入任何东西） | 委托方书面决定并记录；处理完成前不发布包含该组件的 Release |

### 8.6 护栏

- **无快照、无回写、无自动合并**：仓库不保存 `upstream/`；巡检 Job 1 不写仓库；lock 基线只经人工提交/PR 更新；任何自动创建的代码 PR 都不自动合并；
- **单一 Issue**：所有更新/提醒只落在同一个 `[upstream-watch]` Issue（label `upstream-watch`），不按上游/日期新建多个；同一差异每周更新同一正文；
- **路径白名单与许可守卫**：许可哈希不一致即醒目标注并保持关注，不自动改 `LICENSES/`；③② 的移植永远人工改 `skills/`；
- **幂等**：同一 release/tag 已建过同步 PR（按 head 分支名/PR 列表判断）不重复建；无更新不新建/重复评论（更新同一 Issue 或按固定策略置为无差异）；
- **不可信输入**：上游 changelog/README/issue 文本只作为报告数据，不交给代理执行；不 `pull_request_target` 执行上游代码；
- **上游重写/删除**：tag 被 force-update 或仓库 404 → 报告标"上游历史变化/不可用"，人工确认后再决定是否把新 SHA 作为基线，避免静默跟错 commit；
- **速率与频率**：每周一次 + 手动足够；主要用 `GITHUB_TOKEN`（认证额度）；429/403 退避并在报告注明；
- **不自动安装**：巡检不触发本机 DSH 安装/更新；本机安装仍是单独人工/委托方授权步骤。

### 8.7 初始化与演练

- 仓库建好后运行 `node scripts/check-upstreams.mjs --check`，把 5 个条目的真实基线（含 hoodoos、billion-context 本次未能核实的默认分支）与许可哈希补齐进 lock；再手动 `workflow_dispatch` 一次 `upstream-watch`：要求汇总 Issue 内容正确、无代码提交、无新增第二个 Issue；
- 演练（脚本夹具/临时分支即可，不触碰真实上游）：模拟 5 个上游各有变化 → 报告包含各自 compare 链接与许可状态；模拟 ① 新 tag 且 merge 干净 → 产生同步 PR（不自动合并），模拟冲突 → 汇总 Issue 出现冲突清单；连续两次无变化 → 不新建 Issue、不重复评论；模拟 LICENSE 改变 → 报告 `LICENSE-CHANGED` 且不合并任何东西；
- 在 `docs/ACCEPTANCE.md` 记录演练证据（运行链接/日志摘要/夹具位置）。

---

## 9. 风险登记与待裁决清单

| # | 风险/待裁决 | 影响 | 缓解 / 建议 |
|---|---|---|---|
| R1 | Prompt-Architect 为 PolyForm NC：误把整包标成 MIT/开源，或用于商业用途 | 许可违规 | 根目录混合声明；原创代码/其它组件 MIT 但整体非商业标注醒目；check-licenses 守卫；不发布 npm（U7） |
| R2 | 改编 Prompt-Architect 文本被认定为受 NC 约束的衍生作品（如实按此处理） | 限制与披露义务 | 保留 Required Notice、条款 URL；只在非商业项目使用；分离文件并标注来源 |
| R3 | 上游 ParallaxWish beta 协议与 main（0.4 alpha）分裂，未来稳定版变化导致适配层冲突 | 合并困难、行为回归 | 基座钉 v0.5.0-beta.1；产品分支 `parallax-architect` 与 `main` 镜像分离；只改 `src/` 适配层；同步 PR 人工审 + 人工 push 触发 `ci.yml`；冲突走人工 merge |
| R4 | 落盘状态泄漏隐私；`store.js` 正则脱敏漏检/误杀 | 隐私风险与错误拦截 | 只存最小字段（含 topic 短句不含题干）；**正则只是防呆兜底，不承诺绝对安全**；文档提示勿粘贴密钥/机密原文；提供严格模式（自由输入不落盘）、`persist=false` 与清除；用户级目录不随业务仓库 |
| R5 | 用户误以为"跳过的题已同意"或"恢复历史=已授权" | 授权越界 | 跳过≠同意写入协议与测试；恢复只读状态；`set_status(confirmed)` 仅接受宿主上下文自动提取的确认锚点（不信任模型入参；S4 不可行则仅原生确认交互可写入）；执行前仍需用户确认 |
| R6 | 自动 PR 用默认 `GITHUB_TOKEN` 不触发 `ci.yml`；若误设第二状态名（`upstream-sync/ci`）会与 `ci.yml` 互相排斥导致分支保护死锁，或误把机器人预检当完整 CI 合并 | 无法合并，或绕过检查 | **分支保护只要求 `ci.yml`**；不写 commit status、不申请 `statuses: write`；Job 2 预检仅作参考写入 PR 正文；人工审阅必须向 PR 分支 push 至少一个 commit（如更新 lock 基线或微调适配层）触发完整 `ci.yml`，通过后人工合并；不自动合并 |
| R7 | 上游 LICENSE 变更或仓库权限变化未处理，或把参考项目放进 `LICENSES/` 误导扫描器 | 合规风险/误导 | `LICENSE-CHANGED` 醒目标注；`license-review` 人工裁决；参考项目只进致谢；哈希守卫随 check-upstreams/check-licenses 运行 |
| R8 | 本机 DSH 的 `ctx.userQuestions` / 技能注册 API 版本漂移或与预期不符 | 插件失效、P1 返工 | **P0.5 实测并冻结 `TOOL-SCHEMA.md`**；记录支持的 DSH 版本；`src/adapters.js` 隔离；fallback 先写入探针报告；运行时测试覆盖 |
| R9 | 5 个来源口径歧义 | 范围误判 | 本文件登记 5 个来源并逐项策略；U6 确认时由委托方圈定最终保留条目（删条目即可） |
| R10 | 融合技能过长导致模型遵循度下降；提示词任务被强制访谈 | 体验与质量 | **Fast Path**（B/C）；正文 ≤8,000 字符、细则放 `references/` 或下沉到 P1 代码；真实效果用人工走查评估，不进 CI |
| R11 | 公开文档泄漏本机路径/用户名/私有信息 | 隐私风险 | 本文件路径全部改用 `%USERPROFILE%`/`<WORKSPACE>` 占位符；P0 入库前脱敏扫描（AC-13）；CI `ci.yml` 同步扫描仓库文档 |
| R12 | 上游巡检过重、噪音过多 | 维护负担超过功能 | 每周一次 + 手动；单 Issue；无快照/无回写/无自动合入/无额外 token；仅代码基座开 PR |
| R13 | 把 `userMessageAnchor` 作为 LLM 入参 → 模型幻觉锚点或复用旧锚点"自己给自己签字"绕过 `confirmed` 校验 | 未确认却被记为已确认 | 锚点不作为模型入参；由插件从 `ctx`/session 工具调用上下文自动读取当前轮次与最新用户消息 ID 并比对（P0.5 S4 实测）；无法自动验证时 `confirmed` 仅由原生结构化确认交互写入，模型不得经 `parallax_state` 触发；AC-09 单测覆盖旧锚点/跨轮复用拒绝 |
| — | **待委托方处理**：U6（`<GITHUB_OWNER>`、最终仓库名、公开可见）与 v1.2 签署/开工指令 | — | 唯一外部输入缺口；受托方在收到前不动手 |

---

## 10. 核查记录与证据（2026-12-30）

> 为公开入库安全，本节不写本机绝对路径或 Windows 用户名；统一用 `%USERPROFILE%`、`<WORKSPACE>` 占位符。`docs/COMMISSION.md` 入库前须通过脱敏扫描（AC-13）。

- **本机文件**：
  - `%USERPROFILE%\.dsh\skills\grilling\SKILL.md`（43 行；L11 改编标注；L37 共识门禁）；
  - `<WORKSPACE>\grill-me-main\`（hoodoos/grill-me 本地快照；`LICENSE` 双版权；`SPEC.md` L229–231 说明其内置 Matt Pocock `49dd158` 原文；`packages/core/src/grilling.md` SHA256 `BEFDFF1E27A1DFE2A294D5871169AC1AFE16D983911DAA4F32627514A48C1E15`）；
  - `<WORKSPACE>\grilling-skill-plan.md`（2026-12-07 本地技能方案）；
  - `%USERPROFILE%\.dsh\profiles\desktop\node_modules\billion-context\package.json`（0.1.219、MIT）与 `LICENSE`（Copyright (c) 2026 ranxianglei）。
- **在线读取（GitHub raw/网页）**：
  - `mattpocock/skills@49dd158d…`：`LICENSE`（MIT，Copyright (c) 2026 Matt Pocock）、`skills/productivity/grilling/SKILL.md`、`skills/productivity/grill-me/SKILL.md`；commit API（日期 2026-10-09）；main 文件与 out-of-scope 文档（原生问题工具/问题数上限 out of scope；fresh-context 与 every fact looked up 的新改动）。
  - `DSH-ParallaxWish`：`LICENSE`（MIT，Copyright (c) 2026 dsh-parallax contributors）；README（main 与 `v0.5.0-beta.1` 文档快照 `80ae1b14…`）；Release `v0.5.0-beta.1` 元数据（target_commitish `711fa1fe…`）；main commit `80c02b25…`；早前读取的 `index.js`、`decisions.js`（单题 ask、内存 WeakMap、无磁盘写入）。
  - `Prompt-Architect`：main commit `c9a891cd…`；`SKILL.md` v1.1；`LICENSE` 全文（PolyForm NC 1.0.0，末尾 `Required Notice: Copyright (c) 2026 misakadengdeng`）。
  - `hoodoos/grill-me`：本地快照与 `LICENSE`；上游地址见其 README（<https://github.com/hoodoos/grill-me>）。
  - `billion-context`：GitHub 仓库页面存在（HTTP 200）；默认分支与 commit 未核实（raw `main` 404、匿名 API 限流 403），以本地 npm 包 0.1.219 的信息为基线；执行时于仓库初始化解析并锁定。
- **未能核实/限制**：GitHub 匿名 API 在本次会话后段触发限流，`v0.5.0-beta.1` tag ref 未二次解引用；mattpocock main 只看到 grilling 文件最后改动 commit `5f1b898…`，未取仓库 HEAD 全量 SHA；hoodoos 远端 HEAD 未取。执行时统一在 `upstream.lock.json` 记录实际解引用结果。
- 本方案未修改任何上游仓库、未修改本机 DSH 配置、未创建 GitHub 仓库。

---

## 附录 A：许可文本引用

### A.1 MIT License（分发组件：DSH-ParallaxWish、Matt Pocock grilling、本项目原创部分）

各项目版权行不同，分别如下（对应 `LICENSES/` 文件的第一行版权段须原样替换为对应行；许可正文相同）：

- `LICENSES/MIT-ParallaxWish.txt`：`Copyright (c) 2026 dsh-parallax contributors`
- `LICENSES/MIT-MattPocock.txt`：`Copyright (c) 2026 Matt Pocock`
- `LICENSES/MIT-Project.txt`：`Copyright (c) 2026 dsh-parallax-architect contributors`（可按委托方要求替换持有者）

设计参考项目（不复制内容、不放入 `LICENSES/`；仅在 `THIRD_PARTY_NOTICES.md` 致谢并注明其 MIT 归属）：hoodoos/grill-me（`Copyright (c) 2026 hoodoos` + `Copyright (c) 2026 Matt Pocock`）、billion-context（`Copyright (c) 2026 ranxianglei`）。

MIT 许可正文（复制时请从各上游实际 LICENSE 文件逐字复制，以下为核对用标准文本）：

```text
MIT License

Copyright (c) <YEAR> <COPYRIGHT HOLDER>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### A.2 PolyForm Noncommercial License 1.0.0（Prompt-Architect）

许可条款：<https://polyformproject.org/licenses/noncommercial/1.0.0>  
Required Notice（必须随分发保留）：`Required Notice: Copyright (c) 2026 misakadengdeng`

分发时须让接收者获得条款文本或上述 URL，以及 Required Notice 行；完整文本须从 Prompt-Architect 上游 `LICENSE` 原样复制到 `LICENSES/PolyForm-Noncommercial-1.0.0.txt`（不得删改）。要点（非法律意见，以原文为准）：

- 允许：为非商业目的使用、修改、创作新作品并按条款再分发；
- 非商业目的包括 personal use、非商业组织等情形；任何预期商业应用不在许可内；
- 不得再许可或转让许可；
- 再分发必须附带条款/URL 与 Required Notice；
- 不提供保证，责任受限。

---

## 附录 B：上游巡检一页检查表（受托方每周）

1. 看唯一的 `[upstream-watch]` 汇总 Issue：是否有新差异？每个上游的 Compare 链接、LICENSE 哈希结论（`changed/unavailable` 需立即上报委托方）。
2. 代码基座（ParallaxWish）：有同步 PR 则读 release notes 与 PR 内检查结果 → 判断协议/schema/API 影响 → 解决适配/测试 → 人工合并 → 确认基线更新；有冲突清单则人工 merge。
3. 分发文本（Prompt-Architect、Matt Pocock）：读 Compare 决定是否移植；移植时改技能并保留来源/NC 声明；决定后更新 `upstream.lock.json` 基线（即使不移植也更新表示"已评估"）。
4. 参考（grill-me、billion-context）：是否值得更新设计说明；不复制；更新对应基线字段。
5. 任何不确定项 → 在 GitHub Issue 记录并告知委托方；不凭猜测自动合入任何内容。

---

## 附录 C：执行回执（受托方完成时填写）

> 本回执对应 DoD 与 AC-15。模板保留在 `docs/COMMISSION.md` 末尾；执行完成后填写并提交，由委托方验收签字。

| 项目 | 填写内容 |
|---|---|
| 受托方 / 执行人 | |
| 执行日期（开始 → 完成） | |
| 委托方确认的文档版本与开工日期 | v1.2 / YYYY-MM-DD |
| U 项确认记录（U1–U7；特别是 U6 的 owner、仓库名、可见性） | |
| GitHub 仓库 URL | |
| 默认分支（应为 `parallax-architect`）与 `main` 镜像状态 | |
| 基线 tag / commit（执行时核对结果） | v0.5.0-beta.1 / |
| P0.5 探针报告 / 冻结工具 Schema 链接 | `docs/DSH-API-SPIKE.md` / `docs/TOOL-SCHEMA.md` |
| 目标 DSH 版本（探针时记录） | |
| 交付物 D1–D7（逐项链接/证据） | |
| AC-01–AC-15 验收结果（通过/不通过 + 证据链接） | 详见 `docs/ACCEPTANCE.md` |
| 上游巡检首次手动验证记录（日期/运行链接/结论） | |
| 未决项 / 偏差 / 已知限制 | |
| 未自动执行的事项（如本机安装、任何发布） | |
| 委托方验收意见与签字 / 日期 | |

---

## 附录 D：文档修订记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-12-30 | 初稿：委托书、逐项目许可、产品协议、P0/P1/P2、上游同步（5 个来源，快照 + 自动合入 + 每日巡检） |
| **v1.1** | **2026-12-30** | 采纳第三方审议意见：① `decisions[]` 增加必填 `topic` 并澄清 `caseId/optionId/label` 语义；② 新增产品默认分支 `parallax-architect`，`main` 保留上游镜像，取消强推冲突；③ 新增 P0.5 DSH API 探针（S1–S5）与冻结 `TOOL-SCHEMA.md`，定义 `parallax_ask` + `parallax_state`（LLM 写入 `rules/facts/open/status` 的唯一入口）；④ 新增 Fast Path（提示词任务默认直接优化，风险 0 或用户指定直接优化时不访谈）并控制 `SKILL.md` ≤8,000 字符、约束下沉到代码；⑤ 上游同步瘦身：删除 `upstream/` 快照、自动合入、`lastSeen` 回写、`upstream-sync.yml`、GitHub App/PAT；改为每周一次 + 单个汇总 Issue + 仅 ParallaxWish 建 PR（不自动合并）+ Compare 链接与 LICENSE 哈希；⑥ 原创代码/测试/工作流改 MIT，参考项目移出 `LICENSES/` 仅在致谢中注明；⑦ AC-10/测试边界明确 CI 只跑确定性测试、不调真实 LLM；⑧ 明确正则脱敏仅为防呆兜底、不承诺绝对安全；⑨ 第 10 节路径全部占位符化并加入脱敏扫描要求；⑩ 补齐附录 C 执行回执；U1–U5、U7 采纳建议，U6 仍待委托方填写 |
| **v1.2** | **2026-12-30** | 采纳第二轮第三方审议意见：① 删除 `upstream-sync/ci` 与 `statuses: write`，分支保护只要求 `ci.yml`；同步 PR 的 Job 2 预检仅写入 PR 正文，由人工向 PR 分支 push 至少一个 commit（更新 lock 基线/微调适配层）触发完整 `ci.yml`，消除人工 PR 与 bot PR 的双状态死锁（第 7 节步骤 5、8.4、8.5、AC-12、R6）；② `parallax_state` 的确认锚点改为插件从宿主工具调用上下文自动提取当前轮次/最新用户消息 ID，`userMessageAnchor` 不再作为模型入参；P0.5 S4 实测自动读取能力并写明 fallback；新增 `update_round` 一次调用原子提交 `addRules/addFacts/open/nextFrontier`，减少串行工具往返（4.1、4.4、6.2、6.3、AC-05/08/09、R5、R13）；③ Matt Pocock lock 基线对齐 `5f1b898d…` 并在技能标注同时记录 `49dd158d…` 与移植来源（2.1、2.2③、6.1、6.5 AC-04/AC-11、8.3）；为 ④⑤ 参考项增加 `licenseSha256` 基线字段（仅比对、不入 `LICENSES/`）；Job 2 明确 `git remote add upstream` 初始化（8.4）；④ U3 改为 P0 不落盘、仅会话内协议/模板走查，用户级状态写盘统一由 P1 `src/store.js` 接管（3.1、3.2、4.4、6.1、AC-04）；⑤ 风险表新增 R13、执行回执版本更新为 v1.2 |
| v1.2（开工勘误） | 2026-12-30 | 开工前顺手修正，版本号不变：① P0/P1 交付顺序——`upstream.lock.json`、`scripts/check-licenses.mjs`、脱敏扫描、最小版 `ci.yml` 前置到 P0，P0 合并即可启用只要求 `ci.yml` 的分支保护；P1 仅向 `ci.yml` 追加单测并补 `check-upstreams.mjs`/`upstream-watch.yml`（6.1、6.3 第 6 项、7.4–5、8.4、AC-03/AC-12/AC-13）；② 第 3 节两处 v1.1 笔误改为 v1.2；③ 明确 `decisions[].anchor` 语义：`card` 路径允许记录宿主原生交互 ID 或 `null`，消息锚点强校验仅约束 `text_fallback` 与 `set_status(confirmed)`，不得误拦原生卡片写入（4.1、4.4、6.2 S4、AC-08/AC-09） |
| v1.2（P0.5 审议修订） | 2026-12-30 | 采纳委托方对 PR #2 的审议裁决，版本号不变：① AC-05 口径拆分——P0.5 为静态源码探针，运行态实测为 P1 隔离环境门禁，合并 P0.5 PR 不等于 AC-05 通过；② AC-06 明确自动化验证只在临时 `DSH_HOME` 隔离环境进行，桌面端未验证需另授权（D2）；③ AC-07 新增 8 题答题卡实测为 P1 放行门禁（D3）；④ 技能内嵌注册采用 `content` + `resourceBase(directory)`，`skills/` 纳入 `files`（D1 方案 c；4.1、6.3 第 4 项）；⑤ `parallax_ask` 新增可选 `purpose:'confirm'` 共识确认卡与保留 `caseId:'consensus-confirm'`，作为 `set_status(confirmed)` 的原生确认证据（4.1）；⑥ `TOOL-SCHEMA.md` 升至 v1.1：恢复 `record_text_decision`、`source` 枚举回到 `card | text_fallback`、作答矩阵、`readEvents()` 替代已废弃的 `snapshotEvents()` |
| v1.2（P0.5 二审修订） | 2026-12-30 | 版本号不变：① 确认卡"还需修改"由插件自动回退 `eliciting`，`set_status(eliciting)` 保持非法（4.4 字段语义、AC-09）；② 新增任务级 `confirmEpoch` 与 `consensus-confirm` 决策级 `confirmEpoch`，确认证据按周期绑定、跨周期不得复用（4.4、AC-09）；③ `TOOL-SCHEMA.md` 升至 v1.2：注册伪码补必填 `source:'runtime'`，状态图/动作表/状态字段同步 |
| v1.2（P0.5 三审修订） | 2026-12-30 | 版本号不变：① 文字回退"还需修改"（`record_text_decision` 写 `caseId:'consensus-confirm'` + `optionId:'revise'`）与确认卡同样由插件自动回退 `eliciting`（4.4 字段语义、AC-09；TOOL-SCHEMA §2.6/§3.1/§4.1）；② `resume` 入口统一为仅 `closed`，`→ closed` 自 `eliciting`/`awaiting_confirm`/`confirmed` 均合法，以 TOOL-SCHEMA §4.1 新增的合法跃迁表为准（4.1、4.4）；③ §4.4 示例把决策级 `confirmEpoch` 移到 `consensus-confirm` 决策上并使任务 `confirmEpoch` 一致（4.4） |
