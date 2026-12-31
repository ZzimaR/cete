# Cete Coda offline checks / 鲸语离线验证

Run from the repository root with Node.js 24 and pnpm 11 or later. The suites use temporary profiles and scripted replies. They require no model key or private chat export. The first desktop build may download Electron.

在仓库根目录使用 Node.js 24 和 pnpm 11 或更高版本执行。测试使用临时配置与固定回复，无需模型密钥或导出用户聊天记录。首次桌面构建可能需要下载 Electron。

```sh
pnpm install --frozen-lockfile
node --test test/coda.test.mjs
pnpm run desktop:pack
node apps/desktop/test/ui/run.mjs coda memory room-delete
```

If the regular package is open, set `CETE_TEST_PACKAGE=1` for both packaging and UI tests. Use the same setting for both commands so the tests exercise the isolated package.

如常规包正在使用，请在打包和界面测试时都设置 `CETE_TEST_PACKAGE=1`，确保使用隔离测试包。

| Suite / 测试 | What to check / 检查内容 |
| --- | --- |
| [Core](../test/coda.test.mjs) | Multilingual recall, corrections, withdrawals after restart, budgets, source changes, project and role isolation, reminder timing and rollback. 中英文混合检索、更正、重启后撤回仍有效、预算、来源变化、项目与角色隔离、提醒时机及回滚。 |
| [Desktop](../apps/desktop/test/ui/coda.mjs) · [Memory](../apps/desktop/test/ui/memory.mjs) | Settings, chat notices, evidence, saved notes and source navigation. 设置、聊天提示、证据、保存条目和来源定位。 |
| [Room deletion](../apps/desktop/test/ui/room-delete.mjs) | Delete from the sidebar with a room tab open, verify memory archival and retain the current direct chat when deleting another room. 在群聊标签打开时从侧栏删群，确认群记忆归档，并检查删除其他群时当前私聊保持不变。 |

These checks verify what reaches the model and what users see. They do not measure live model answer quality. For the original preview's replay protocol and historical timings, see the archived [evaluation](https://github.com/ZzimaR/cete/tree/aae6f3eb2ece5186069ad5c6e57538b25db4d7f6/evals) and [design records](https://github.com/ZzimaR/cete/tree/aae6f3eb2ece5186069ad5c6e57538b25db4d7f6/docs). Those figures apply only to that preview.

这些检查验证送达模型的内容与界面行为，不衡量真实模型的回答质量。早期试用版的回放协议和耗时记录保留在[历史评测目录](https://github.com/ZzimaR/cete/tree/aae6f3eb2ece5186069ad5c6e57538b25db4d7f6/evals)与[历史设计文档](https://github.com/ZzimaR/cete/tree/aae6f3eb2ece5186069ad5c6e57538b25db4d7f6/docs)，数据仅适用于当时的试用版。

[Implementation and rollback / 实现与回滚](../docs/coda.md)
