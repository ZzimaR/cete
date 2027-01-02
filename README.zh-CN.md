<div align="center">

<img src="docs/screenshots/banner.svg" width="100%" alt="像素风的鲸鱼和海洋伙伴围绕着 Cete 的名字游动">

### Cete 是一个用于多智能体协作的开源桌面应用。

[![License](https://img.shields.io/github/license/ZzimaR/cete?style=flat-square&color=3973ed)](LICENSE)

[English](README.md) · 简体中文

[快速开始](#快速开始) · [使用手册](docs/guide.md) · [参与贡献](CONTRIBUTING.md)

</div>

为每个智能体选择模型、配置技能和权限，让它在长期协作中积累自己的记忆。你可以和一位智能体单独工作，也可以邀请多位智能体组成团队。Cete 为每位成员准备上下文，安排任务的分工、执行与验收。换个会话或开始新项目，你依然可以和熟悉的团队继续协作。

## Cete 如何让团队协作

<table>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/zh/team-dark.webp">
  <img src="docs/screenshots/readme/zh/team-light.webp" width="100%" alt="总管分派两位成员，汇总结论后建议先向内部团队开放">
</picture>

**一个群聊，多位成员**<br>
说出任务，Cete 会选择合适的成员回复。也可以点名多位成员，请他们分别给出意见，或让后一位接着前一位的结果继续工作。

[智能协作](docs/guide.md#智能协作)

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
Cete Coda（鲸语）在本机检索当前私聊里的中英文原话，无需下载模型。你的个人偏好、某位成员积累的经验和团队共同作出的决定，各有自己的适用范围。成员也能在同群同项目内查回已公开、经独立验收的交付。每条回复都能查看用到了哪些记忆。

[记忆与来源](docs/guide.md#cete-coda)

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/zh/inbox-dark.webp">
  <img src="docs/screenshots/readme/zh/inbox-light.webp" width="100%" alt="收件箱里有一项待批准的文件修改和一个待答复的问题">
</picture>

**需要你时，再来找你**<br>
需要你答复的问题和审批请求会显示在 **任务中心 → 通知**。某位成员的回复中断后，可以单独恢复这一轮，前面已经完成的成员无需重来。

[任务通知](docs/guide.md#6-回到任务中心的通知处理阻塞)

</td>
</tr>
</table>

<p align="center"><sub>截图来自 Cete 桌面版，使用示例对话和文件 · <a href="docs/guide.md#功能演示">观看功能演示</a></sub></p>

每位成员都可以使用不同的**模型**，云端和本地都行。**技能**写一次，相关时自动加载。重复的工作可以交给**定时任务**。

## 快速开始

测试版发布后，可在 [Windows x64 测试版下载页](https://github.com/ZzimaR/cete/releases?q=desktop-v) 找到 `Cete-Setup-…-win-x64.exe`。安装前请从托盘退出正在运行的 Cete。测试版安装包未签名。

如需从源码启动，请先准备好 Git、Node.js 24 和 pnpm 11 或更新版本。

```powershell
git clone --recurse-submodules https://github.com/ZzimaR/cete.git
cd cete
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

在首屏选择模型服务商，点击 **测试并连接**。你可以使用云端模型、通过 Ollama 或 LM Studio 运行的本地模型，也可以接入兼容的自定义接口。使用 Agent 模式时，请选择支持工具调用的模型。

在「插件 → 插件市场」按需下载 ChatGPT 或 Antigravity，桌面安装包不含这两个插件。安装后可读取已有账号文件。模型目录、账号流程、用量动画和沙箱界面都由插件提供。

[官方插件](https://github.com/ZzimaR/cete-plugins) · [桌面版配置、打包与数据导入](apps/desktop/README.md) · [可选的 MCP 工具、网页读取和 Windows 操作](apps/desktop/EXTENSIONS.md)

要用 **DeepSeek Harness（DSH）插件**，请从 npm 安装 [`dsh-cete`](https://www.npmjs.com/package/dsh-cete)。具体步骤见[插件安装指南](https://github.com/ZzimaR/cete/tree/dsh-plugin#安装-dsh-插件)。

## 把一个项目交给群聊

打开 **鱼才码头 → 团队模板**，选一个团队，确认成员和权限后添加。在群里选好项目文件夹，直接发一条消息。

> 帮我查清楚为什么导入很慢，把它优化好，再做个简单的页面让我看懂前后差别。

负责人可以请成员分别提方案、处理分歧并派工。打开 **侧面板 → 流程**，查看谁在做什么，哪些结果已核实。跑长任务时请保持 Cete 开启，部分操作仍需你批准。[了解分工与验收](docs/delivery.md)

同一群聊绑定同一项目后，新会话可以引用已公开且独立验收通过的成果。项目更换、开启干净会话或撤回引用后，Coda 不会再把这些资料带入新任务。[了解记忆范围](docs/memory.md)

## 试一次双人验收

如果想亲自指定两位成员，在群聊输入框选择 **+ 消息工具 → 交付验收**，把下面的两个名字换成群里的实际成员。

> @撰稿人 @验收人 请用两句话总结这次调查。40 位受访者中有 12 位希望支持离线访问。请写出比例，避免把结论推广到所有用户。

第一位成员起草，第二位成员只读复核。打开验收记录，你也可以检查两件事。比例是不是 **30%**？有没有说清楚统计范围是 **受访者**？发送前还可以设置最多允许返工几次。

在 **＋ 消息工具 → 指定成员** 中选择 **并行协作**，比较两位成员各自写的摘要。也可以选择 **依次接力**，先让分析师核对数字，再交给撰稿人写摘要。

[智能协作](docs/guide.md#智能协作) · [分工与验收](docs/guide.md#分工与验收) · [记忆与来源](docs/guide.md#cete-coda)

模型服务商会收到每轮对话的上下文。并行回复、复核和返工都可能增加模型用量。授权前请核对目录权限，交付前请检查实际文件和测试结果。

## 参与贡献

可以先看[代码地图](CONTRIBUTING.md)，找到要改的模块。改完后在仓库根目录运行 `pnpm run verify` 检查。

[反馈问题](https://github.com/ZzimaR/cete/issues) · [更新日志](CHANGELOG.md#简体中文) · [Apache-2.0 许可证](LICENSE)
