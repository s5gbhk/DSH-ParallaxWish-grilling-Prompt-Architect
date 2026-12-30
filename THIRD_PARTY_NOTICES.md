# 第三方声明（THIRD_PARTY_NOTICES）

本仓库包含第三方代码与文本组件；各许可的完整文本位于 `LICENSES/` 目录。本仓库整体仅允许非商业目的的使用、修改与分发（原因与逐组件许可表见根 `LICENSE`）。

## 一、分发组件

### 1. DSH-ParallaxWish（代码 fork 基座）

- 项目：<https://github.com/misakadengdeng/DSH-ParallaxWish>
- 基线：`v0.5.0-beta.1`（Release target commit `711fa1fe1873969d195c5f6090bcb11940aa04ef`）
- 许可：MIT
- 版权行：`Copyright (c) 2026 dsh-parallax contributors`
- 修改说明：在 fork 基础上将增加调度、落盘、内嵌技能注册等修改；fork 代码及其修改继续按 MIT 提供
- 许可全文：`LICENSES/MIT-ParallaxWish.txt`

### 2. mattpocock/skills（grilling）

- 项目：<https://github.com/mattpocock/skills>
- 基线：原始改编基线 `49dd158d1076134a641b33efb035946536778336`；并移植 `5f1b898d6bba14deb58e3055ae5333753333b245` 的 fresh-context subagent 与 "every fact looked up" 两处改动
- 许可：MIT
- 版权行：`Copyright (c) 2026 Matt Pocock`
- 修改说明：在 DSH 下增加卡片、批量、落盘等产品改造，不冒充原库行为
- 许可全文：`LICENSES/MIT-MattPocock.txt`

### 3. Prompt-Architect

- 项目：<https://github.com/misakadengdeng/Prompt-Architect>
- 基线：main `c9a891cda71f2e2859e0a08e612c74e2dd5202ce`（v1.1）
- 许可：PolyForm Noncommercial 1.0.0（<https://polyformproject.org/licenses/noncommercial/1.0.0>）
- Required Notice：`Required Notice: Copyright (c) 2026 misakadengdeng`
- 修改说明：嵌入/改编其提示词工程契约（四模块、Latent 三态、五部分交付、六维评估、隐私优先）；嵌入与改编部分继续受 PolyForm Noncommercial 1.0.0 约束
- 许可全文：`LICENSES/PolyForm-Noncommercial-1.0.0.txt`

### 4. 本项目原创部分

- 许可：MIT
- 版权行：`Copyright (c) 2026 dsh-parallax-architect contributors`
- 许可全文：`LICENSES/MIT-Project.txt`

## 二、设计参考与致谢

以下两个项目仅作设计参考，未在本仓库复制其代码或正文；仅作设计参考，因此未在 `LICENSES/` 目录中放置其许可文件。

### hoodoos/grill-me

- 项目：<https://github.com/hoodoos/grill-me>
- 许可：MIT
- 版权行：`Copyright (c) 2026 hoodoos`、`Copyright (c) 2026 Matt Pocock`

### ranxianglei/billion-context

- 项目：<https://github.com/ranxianglei/billion-context>
- 许可：MIT
- 版权行：`Copyright (c) 2026 ranxianglei`

---

本文件与根 `LICENSE` 为事实性声明，不构成法律意见。
