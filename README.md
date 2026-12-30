# DSH-ParallaxWish × Prompt-Architect

把已经说出口的愿望变成可以核对的需求，再把核对过的需求写成可执行、可验收的提示词。

本仓库是 [misakadengdeng/DSH-ParallaxWish](https://github.com/misakadengdeng/DSH-ParallaxWish)（v0.5.0-beta.1，MIT）的 fork，在同一插件里融合两件事：

1. **设计访谈（grilling + ParallaxWish 内核）**——把你的想法当作设计树，一次只问前置已满足的问题；事实由 agent 自己查，决策由你来定；无情追问直到达成共享理解，在此之前不执行任何动作。
2. **提示词交付（Prompt-Architect 契约）**——达成共识后按契约编写/优化提示词：五部分交付（原文、完整新版、对比表、修改说明、六维评估），未实测一律标"预期评估"。

触发必须显式：说 **"grill me" / "grill 一下这个方案"** 进入完整访谈；直接要求"写/优化提示词"走 Fast Path，不被拉进多轮访谈。

[English](README.en.md) · [变更记录](CHANGELOG.md) · [测试说明](TESTING.md) · [委托方案](docs/COMMISSION.md) · [验收记录](docs/ACCEPTANCE.md)

## 当前阶段

| 阶段 | 内容 | 状态 |
|---|---|---|
| P0 | 许可/声明文件、`upstream.lock.json`、守卫脚本、最小 `ci.yml`、技能文本 `skills/parallax-architect/` | 已合并（PR #1） |
| P0.5 | DSH API 探针（`docs/DSH-API-SPIKE.md`），冻结 `docs/TOOL-SCHEMA.md` | 已合并（PR #2、#3） |
| P1 | 插件实现：`parallax_ask`、`parallax_state`、`update_round` 原子批处理、batch 调度、内嵌技能注册、上游巡检、单测 | 实现完成，隔离 headless 门禁 21/21；待 PR 合并与委托方验收（8 题答题卡 D3 待隔离 Web 实测） |
| P2 | GitHub Release tarball、`upstream-watch` 巡检 | 未开始 |

P0/P0.5 阶段只有技能文本、仓库骨架与探针文档，**不安装、不写 `~/.dsh`**；P1 交付 `parallax_ask` / `parallax_state` 两个工具与内嵌技能注册，运行态只在临时 `DSH_HOME` 的隔离环境验证过。安装方法将随 P2 的 Release tarball 一并给出。

## 怎么用

- **完整访谈**：`grill 一下这个方案：<你的想法>`。AI 会按风险与依赖逐题发问（原生卡片，一次 1 题，说 `batch=N` 可改为每轮 N 题，1–8），可随时回答"跳过"（跳过 ≠ 同意）或"你决定"（代理决策，收尾单独列出）。访谈结束时 AI 复述全部决策，**你确认后才执行**。
- **写/改提示词**：`帮我优化这段提示词：<原文>`。隐私红线优先：疑似凭据与无权展示的资料一律占位符并标明脱敏范围；默认五部分交付；真实效果对比需要你单独同意。
- **两者兼有**：`grill 一下，然后把结论写成提示词`——先访谈，再按契约交付。

## 与上游的关系

- 代码基线：fork 自 `v0.5.0-beta.1`（commit `711fa1fe1873969d195c5f6090bcb11940aa04ef`）。上游 ParallaxWish 的 `parallax_review` 协议（plans / cases / risk / 信息熵 / dependsOn）继续作为提问内核；本仓库在其上增加调度、落盘（`src/store.js`）与内嵌技能注册。
- `main` 分支仅作上游镜像，**不放产品代码**；产品分支为 `parallax-architect`。
- 上游版本、许可哈希与 Compare 基线记录在 `upstream.lock.json`；`scripts/check-upstreams.mjs` + `.github/workflows/upstream-watch.yml`（P1）每周巡检，**不自动合入上游**。

## 许可与致谢

本仓库是**混合许可**，整体仅允许非商业使用（含 PolyForm Noncommercial 1.0.0 组件，不是 OSI 开源）。详见根目录 [LICENSE](LICENSE)、[LICENSES/](LICENSES/) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)：

| 组件 | 许可 |
|---|---|
| 本项目原创代码、脚本、测试、工作流、文档 | MIT |
| Fork 的 ParallaxWish 代码及其修改（Copyright (c) 2026 dsh-parallax contributors） | MIT |
| 改编自 Matt Pocock grilling 的访谈协议（Copyright (c) 2026 Matt Pocock） | MIT |
| 嵌入/改编自 [Prompt-Architect](https://github.com/misakadengdeng/Prompt-Architect) 的提示词契约文本（Required Notice: Copyright (c) 2026 misakadengdeng） | PolyForm Noncommercial 1.0.0 |

设计参考（未复制代码或正文）：[hoodoos/grill-me](https://github.com/hoodoos/grill-me)（MIT）、[ranxianglei/billion-context](https://github.com/ranxianglei/billion-context)（MIT）。

本项目为个人、非商业项目，仅通过 GitHub Release 发布 tarball，不发布到 npm 或 dsh-market。
