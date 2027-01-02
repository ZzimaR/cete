# @cete/contracts

[简体中文](#简体中文)

Shared data and pure helpers for the renderer, workers and desktop app. Keep these modules independent of React, Node APIs, Core and Electron.

| Topic | Owner |
| --- | --- |
| API path names, request shapes | [route.ts](src/route.ts), [requests.ts](src/requests.ts) |
| Stored and public records, room and permission IDs | [types.ts](src/types.ts) |
| Session identity and access | [sessions/catalog.ts](src/sessions/catalog.ts) |
| General settings, defaults and limits | [settings.ts](src/settings.ts) |
| Provider protocols, model capabilities | [providers.ts](src/providers.ts), [reasoning.ts](src/reasoning.ts) |
| Agent defaults, role content and avatars | [butler.ts](src/butler.ts), [roles.ts](src/roles.ts), [avatars.ts](src/avatars.ts) |

Add a named export path in [package.json](package.json) for a new module consumed outside this package. Preserve persisted IDs and explicit public projections. TypeScript request types do not validate wire input. See [Core](../core/README.md) for runtime checks.

## 简体中文

此包为渲染进程、工作线程和桌面应用提供共享数据与纯函数。模块不依赖 React、Node API、Core 或 Electron。

| 内容 | 实现位置 |
| --- | --- |
| API 路径与请求格式 | [route.ts](src/route.ts)、[requests.ts](src/requests.ts) |
| 存储记录、公开记录、群聊和权限标识 | [types.ts](src/types.ts) |
| 会话标识和访问权限 | [sessions/catalog.ts](src/sessions/catalog.ts) |
| 通用设置、默认值及范围 | [settings.ts](src/settings.ts) |
| 服务商协议与模型能力 | [providers.ts](src/providers.ts)、[reasoning.ts](src/reasoning.ts) |
| 内置智能体、角色文案与头像 | [butler.ts](src/butler.ts)、[roles.ts](src/roles.ts)、[avatars.ts](src/avatars.ts) |

供其他包使用的新模块须在 [package.json](package.json) 中声明命名导出路径。保留已保存的 ID 和明确的公开字段范围。TypeScript 请求类型无法验证收到的数据，运行时校验见 [Core](../core/README.md#简体中文)。
