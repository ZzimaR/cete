# Cete 真实模型评测

在仓库根目录运行。新终端需要设置 DEEPSEEK_API_KEY。请求发送到 DeepSeek 官方接口。默认模型为 deepseek-flash，每次运行最多同时执行三个独立场景。

```bash
pnpm eval:smoke
pnpm eval:full
pnpm eval --suite collaboration --repeat 3
pnpm eval --case two-hop
pnpm eval --model deepseek-flash --compare evals/reports/baseline/report.json
node evals/run.mjs --replay evals/reports/baseline/report.json
```

每次运行输出独立目录。打开 index.html 展开每条执行记录。report.json 用于程序分析和重新评分。断言失败时 CLI 返回退出码 1。真实调用产生费用，重复次数会增加调用量。pnpm verify 只执行离线测试。

## 测试边界

每个场景在新的临时数据目录建立房间和四位成员，通过 CeteRuntime.ask 发送请求，同一场景的后续消息沿用上下文。Cete 执行语义路由、Chat 工具、协作私信、公开接力、任务和 Inbox。后台记忆提取关闭。模型进行真实推理，外部 Agent 在测试宿主内执行受控网页工具。天气数据固定，核验码按次随机生成。该宿主用于测试对话和工具选择，生产宿主、浏览器和真实天气服务需要单独测试。

## 添加场景

在 scenarios.mjs 增加唯一 ID、目标会话、输入和预期，再加入对应 suite。多轮输入使用数组。who 按顺序检查全部公开回复，members 检查无序参与者。dm 检查已完成的私信任务收件人及次数，search/code 验证实际搜索和最终交付。asyncOwner 检查任务和 Inbox。开放式表达用可观察的工作结果评分。对关键词断言的失败，应查看原始回复再判断。

## 解读结果

通过率按运行次数统计。每条记录包括公开消息、模型报告的 token 数、耗时、路由输出、工具调用、任务与收件箱记录。多个参与者、工具调用和公开回复的成本都计入同一场景。输入脚本中的追问计数表示测试安排，不代表真实用户需要干预的次数。单次采样用于发现问题，比较模型或版本时应使用相同场景、相同工具并重复运行。文本质量、部分完成及重复表达仍需要人工抽查。

报告保存在被 Git 忽略的 reports/ 下，仅包含本次隔离测试的数据。复查失败时可离线 replay，避免重新调用模型。
