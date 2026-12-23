<div align="center">

<img src="icon.svg" alt="Cete" width="72">

# Cete

**把不同分工的 AI 助手拉进一个群，在 DeepSeek Harness 里一起完成项目。**

[English](README.en.md) · [更新](#本版更新) · [安装](#安装) · [使用手册](docs/guide.md) · [反馈](https://github.com/ZzimaR/cete/issues/new/choose)

**一条群消息，四条鱼接力开发。** 在 [p-limit](https://github.com/sindresorhus/p-limit) 源码副本里，给并发队列加上优先级调度。

<img src="docs/screenshots/software-feature.gif" width="960" alt="测试鱼复现失败，工程鱼实现优先级队列，接口鱼补上类型和文档，审查鱼修正测试并跑通集成回归">

<sub>DSH Web 实录 · DeepSeek Flash · 25 fps · 已剪短等待 · <a href="docs/screenshots/software-feature.png">查看结果</a></sub>

</div>

## 本版更新

**v0.3.0 · 协作记忆与验收追溯**

群聊里保存决定时可以写下原因和重新考虑的条件。交付后，从验收记录回看原始委托、退回原因和共同加载的群记忆数量。纠正与返工经验先确认再使用。语义召回默认关闭，后台提炼和整理可能消耗模型额度。升级前备份数据，重启后自动扩展本地数据库。[记忆与经验](docs/guide.md#4-保存记忆并在下一轮找回来) · [升级说明](CHANGELOG.md#简体中文)

**v0.2.3 · 仓库更名与安装指南**

GitHub 仓库已迁至 [ZzimaR/cete](https://github.com/ZzimaR/cete)。npm 包名仍为 `dsh-cete`，安装指南已更新。

**v0.2.2 · 长对话与工作区预览**　[完整更新日志与升级说明](CHANGELOG.md#简体中文) · [已发布版本](https://github.com/ZzimaR/cete/releases)

- **在长对话中延续要求。** 群聊接力时保留本轮请求。历史摘要暂时不可用时，成员仍能看到早期对话摘录。
- **就地核对文件。** 从聊天中的工作区链接只读预览支持的源码和文档。

- **跟进分工与验收。** 在流程图里答复任务提问，在成果页核对逐项验收依据。等待验收时，执行人可继续处理其他任务。

- **用一句话交代需求。** 在已有项目里，验收人先只读查看代码，拟定检查方案。原生 DSH Agent 按权限执行，你可以直接在群里看检查范围。
- **发现回归，交回原成员。** 测试失败后按设置返工，再跑局部和工程检查。拿不到可信的命令结果时暂停，保留返工机会。
- **点开文件核对结果。** 在回复下展开验收记录，看每版退回的原因。点文件名可在旁边只读查看与验收指纹一致的文本。
- **在群里跟进任务。** 按状态查看任务，单独暂停、恢复或补充要求。大批暂停任务不再挤掉正在执行的工作。
- **随时试，自己决定何时发。** 新群里的示例和左上角的指南会用本群成员填好草稿，已有草稿会保留。

<div align="center">

<img src="docs/screenshots/delivery-review.gif" width="760" alt="看板排序功能从群聊派发、独立验收、跨账户问题返工到打开交付文件">

<sub>DSH Web 界面演示 · 示例任务和验收数据 · <a href="docs/screenshots/delivery-review.png">查看静态图</a></sub>

</div>

## 安装

支持 DSH Web 和 Desktop。兼容范围为 `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`。

打开 **插件 → 添加插件**，在 **包名或地址** 中输入 `dsh-cete`，安装并启用 **Cete**。DSH Web 也可以用命令行安装。

```bash
dsh plugin --profile web add dsh-cete
```

可在 **插件** 页查看版本。若插件源提供的版本较旧，可复制[最新版安装包](https://github.com/ZzimaR/cete/releases/latest/download/dsh-cete.tgz)的链接，粘贴到 **包名或地址**。

命令行安装后请重启 Web 宿主。已有用户无需因仓库改名而重装，在 **插件** 页检查更新即可。[GitHub Release 与本地构建](docs/guide.md#安装)

## 从一条群消息开始

1. 打开 **Cete 管家**，说「帮我组一个开发和验收两人小组」。需要操作文件时，使用原生 **Agent**。进入群聊，从 **指南 → 关联本地项目** 选工作目录并保存。
2. 输入 `@工程鱼 让看板记住我的排序，刷新后保留，别影响其他用户。` 把名字换成本群成员，点 **加入验收**，确认分工后发送。
3. 在 **群聊面板 → 本群任务** 看进度。交付后点 **查看验收记录**，检查方案、退回原因和测试结果都在这里。

验收只覆盖选定的文件和测试，缺少可靠回归入口时会标明限制。复核和返工会产生额外模型用量。预览支持不超过 256 KiB 的 UTF-8 文本。工作区源码不会随回复归档。

## Cete 还能做什么

| 场景 | 在工作台里怎么做 |
| --- | --- |
| [一个人聊，或整组讨论](docs/screenshots/dm.gif) | 私信专家、让总管拆解任务，或开圆桌收集不同意见。 |
| [并行与接力](docs/screenshots/team-relay.gif) | 两人同时调研，或等第一人写完再交给下一人。群聊共享目录和备忘。 |
| [持续跟进](docs/screenshots/task-inbox.gif) | 后台执行、补充指令、暂停或恢复。定时跑例行任务，结果进收件箱。 |
| [长期记忆](docs/screenshots/memory.gif)与[技能](docs/screenshots/skills.gif) | 分开保存个人、角色和群聊偏好。把常用流程做成技能，输入 `/` 调用。 |

会话和工作区默认保存在宿主的 `$DSH_HOME/cete`。模型请求会发送到配置的服务。绑定目录前请核对成员权限。

[使用手册与演示](docs/guide.md) · [开发与测试](docs/guide.md#数据与开发) · [工具接口](docs/guide.md#工具接口) · [MIT](LICENSE)
