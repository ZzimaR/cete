# Cete 技术报告 · Technical report

**v0.3.0-beta.1 研究草案，尚未发布** · [实验设计](../evals/comparison/beta-memory/protocol.md) · [版本与升级](../CHANGELOG.md)

## 这份报告回答什么

- **记忆**　同一个问题交给同一个模型，换用新版记忆检索后，最终答对的次数是否增加？
- **协作**　同事能发现哪些执行人没发现的错误？当复核服务中断时，哪些工作可以安全地继续？

### 记忆研究进度

已冻结 LongMemEval Oracle 和 S 的输入与对照方案，完整评分待核验。Oracle 只提供包含依据的会话。S 还需要从大量历史对话中找到相关内容。两组使用同一批 500 个问题，不能合并为 1,000 道独立题。

### 协作研究进度

在 26 个已定位的 Java 缺陷上，单人迭代和同事独立诊断各修好 13 个。相同模型切换为独立上下文也能产生相同请求。现有数据不足以断言增加团队人数会提高修复率。

在 8 项要求不变的模拟验收中断中，保存送审稿让执行人调用从 16 次降至 8 次，正确交付数均为 1。恢复时仍需点击一次。该测试衡量重复执行，没有测量真实用户节省的时间。

## English summary

This unreleased beta study separates finding evidence from answering with it. The memory evaluation is in progress. Across 26 localized Java defects, solo iteration and independent peer diagnosis each resolved 13. In eight simulated review outages with unchanged requirements, retaining submissions reduced worker turns from 16 to eight. Each workflow delivered one correct answer. These experiments do not establish higher team accuracy or time saved by users.
