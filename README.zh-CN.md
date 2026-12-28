<div align="center">

<img src="docs/screenshots/banner.svg" width="100%" alt="像素风的鲸鱼和海洋伙伴围绕着 Cete 的名字游动">

### Cete 是一个以 Agent 为核心的开源桌面运行框架。

[![Release](https://img.shields.io/github/v/release/ZzimaR/cete?style=flat-square&color=3973ed)](https://github.com/ZzimaR/cete/releases)
[![npm](https://img.shields.io/npm/v/dsh-cete?style=flat-square&color=3973ed)](https://www.npmjs.com/package/dsh-cete)
[![License](https://img.shields.io/github/license/ZzimaR/cete?style=flat-square&color=3973ed)](LICENSE)

[English](README.md) · 简体中文

[启动桌面版](#启动桌面版) · [安装 DSH 插件](#安装-dsh-插件) · [使用手册](docs/guide.md) · [参与贡献](CONTRIBUTING.md)

</div>

为每个 Agent 选择模型、配置技能和权限，让它在长期协作中积累自己的记忆。你可以单独和它工作，也可以邀请多位 Agent 组成团队。Cete 为每位成员准备上下文，编排任务的分工、执行与验收。换个会话或开始新项目，你依然可以和熟悉的团队继续协作。

## Cete 如何让团队协作

<table>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/zh/team-dark.webp">
  <img src="docs/screenshots/readme/zh/team-light.webp" width="100%" alt="总管分派两位成员，汇总结论后建议先向内部团队开放">
</picture>

**一个群聊，多位成员**<br>
成员可以并行工作、按顺序接力，也可以由总管分工。发送前还能单独调整这一条消息的回复顺序。

[协作模式](docs/guide.md#协作模式)

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/zh/review-dark.webp">
  <img src="docs/screenshots/readme/zh/review-light.webp" width="100%" alt="一条消息指定 Orca 执行、Lumi 复核，附两个验收项，最多返工一次">
</picture>

**验收人只看，不动手**<br>
使用交付验收时，Cete 会禁止验收人修改文件或执行命令。验收人可以要求返工，最多返工几次由你决定。

[分工与验收](docs/guide.md#分工与验收)

</td>
</tr>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/zh/memory-dark.webp">
  <img src="docs/screenshots/readme/zh/memory-light.webp" width="100%" alt="成员回答套票价格，并显示引用了你说过的哪句话">
</picture>

**记得住，也查得到出处**<br>
你的个人偏好、某位成员积累的经验和团队共同作出的决定，各有自己的适用范围。每条回复都能查看用到了哪些记忆。

[记忆与来源](docs/guide.md#试用-atlas-原话回忆)

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/zh/inbox-dark.webp">
  <img src="docs/screenshots/readme/zh/inbox-light.webp" width="100%" alt="收件箱里有一项待批准的文件修改和一个待答复的问题">
</picture>

**需要你时，再来找你**<br>
需要你答复的问题和审批请求会进入 **收件箱**。某位成员的回复中断后，可以单独恢复这一轮，前面已经完成的成员无需重来。

[任务与收件箱](docs/guide.md#6-回到收件箱处理阻塞)

</td>
</tr>
</table>

<p align="center"><sub>截图来自 Cete 桌面版，使用示例对话和文件 · <a href="docs/guide.md#功能演示">观看功能演示</a></sub></p>

每位成员都可以使用不同的**模型**，云端和本地都行。**技能**写一次，相关时自动加载。重复的工作可以交给**定时任务**。

## 快速开始

**Cete 桌面版**可以独立运行，目前可从源码启动 Windows x64 开发版。**DeepSeek Harness（DSH）插件**是目前唯一正式发布的版本。两者默认使用独立的数据目录。

### 启动桌面版

在 Windows x64 上准备好 Git、Node.js 24 和 pnpm 11 或更新版本，无需安装 DSH。

```powershell
git clone https://github.com/ZzimaR/cete.git
cd cete
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

在首屏选择模型服务商，点击 **测试并连接**。你可以使用云端模型、通过 Ollama 或 LM Studio 运行的本地模型，也可以接入兼容的自定义接口。使用 Agent 模式时，请选择支持工具调用的模型。

[桌面版配置、打包与数据导入](apps/desktop/README.md) · [可选的 MCP 工具、网页读取和 Windows 操作](apps/desktop/EXTENSIONS.md)

### 安装 DSH 插件

在 DSH Web 或 DSH Desktop 中打开 **插件 → 添加插件**，输入 `dsh-cete`，安装并启用 **Cete**。使用 DSH Web 时，也可以运行下面的命令，然后重启宿主。

```sh
dsh plugin --profile web add dsh-cete
```

[查看 DSH 兼容版本和升级步骤](docs/guide.md#安装)。如果从 v0.2.3 升级，请先停止宿主，备份整个 `$DSH_HOME/cete` 和外部项目目录。

## 试一次双人验收

打开 **鱼才码头 → 团队模板**，选一个团队，确认成员和权限后添加。在群聊输入框选择 **本条安排 → 交付验收**，把下面的两个名字换成群里的实际成员。

> @撰稿人 @验收人 请用两句话总结这次调查。40 位受访者中有 12 位希望支持离线访问。请写出比例，避免把结论推广到所有用户。

第一位成员起草，第二位成员只读复核。打开验收记录，你也可以检查两件事。比例是不是 **30%**？有没有说清楚统计范围是 **受访者**？发送前还可以设置最多允许返工几次。

用同一份调查再试试 **后台并行**，比较两位成员各自写的摘要。也可以选择 **后台接力**，先让分析师核对数字，再交给撰稿人写摘要。

[协作模式](docs/guide.md#协作模式) · [分工与验收](docs/guide.md#分工与验收) · [记忆与来源](docs/guide.md#试用-atlas-原话回忆)

模型服务商会收到每轮对话的上下文。并行回复、复核和返工都可能增加模型用量。授权前请核对目录权限，交付前请检查实际文件和测试结果。

## 参与贡献

桌面版和 DSH 插件共用界面和运行时。可以先看[代码地图](CONTRIBUTING.md)，找到要改的模块。在仓库根目录运行 `pnpm run verify:all` 可一起检查两个版本。

[反馈问题](https://github.com/ZzimaR/cete/issues) · [更新日志](CHANGELOG.md#简体中文) · [MIT 许可证](LICENSE)
