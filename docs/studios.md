# 科研与数据分析工作室

[English](studios.en.md)

在桌面应用的「团队模板」中选择科研或数据分析工作室。「创建群聊」只建立团队，不调用模型。需要逐步复核和 ZIP 交付时，选择「单独创建分阶段报告…」，填入问题和材料后再启动。工作室和普通群聊共用后台调度，报告中的执行与复核都只读。即使不开启检索，模型也会收到交给它分析的材料。

普通群聊可以通过[项目交接](memory.md#回查已验收的工作)引用以前公开验收的工作。分阶段报告直接传递本报告内已通过复核的成果，每个前序阶段最多传递 6000 个字符。报告任务不读取鲸语的项目交接引用，也不会自动把阶段成果加入项目交接。需要沿用其他报告的依据时，请在新报告里提供相应材料。

## 使用方式

以下示例使用应用内请求通道。GET `/api/cete/studios` 返回两个模板的角色、阶段、验收标准和文件名。向同一路径 POST 下方示例，启动报告并返回 `{ run }`。不填 `conversationId` 时自动创建独立群聊，此时请省略 `sessionId`。复用群聊时，群成员数量须与模板角色数量相同，系统按成员顺序分配角色。使用指定会话时一并传入 `sessionId`。

### 科研工作室

```json
{
  "action": "start",
  "template": "research",
  "objective": "论文的实验能否支持取消文档检索？提出可验证的对照方案。",
  "discovery": {
    "provider": "crossref",
    "query": "Lost in the Middle How Language Models Use Long Contexts"
  },
  "sources": [{
    "title": "Lost in the Middle: How Language Models Use Long Contexts",
    "url": "https://arxiv.org/abs/2307.03172",
    "authors": "Nelson F. Liu et al.",
    "year": "2023",
    "text": "论文摘要指出，多文档问答与键值检索对相关信息在输入中的位置敏感。",
    "access": "excerpt"
  }],
  "maxTurns": 22
}
```

5 名成员依次完成研究计划、来源清点、筛选、逐篇证据、比较、初稿、独立审稿和定稿。每一步的作者和复核人须为不同成员，两人可使用同一模型。共需至少 16 轮。可以和论文一起提交下方的 `table`。程序检查引用编号是否存在。逐篇证据和定稿各须引用至少一份有摘要、正文或摘录的来源，如 `[S1]`。带表格的报告还须在定稿中引用计算结果 `[D1]`。来源是否支持结论仍需读者复核。

- `sources` 最多 10 项。只读取传入的材料，不自动打开链接。来源不可重复。可提供 `doi`、`authors`、`year`，以及 `text` 或 `pdfBase64`。PDF 通过 `pages: [1,7]` 选择从 1 开始的页码，默认第一页。每份上限 12 MB、8 页，所有摘录不超过 34000 字符。引用索引记录页码和文件或文本的 SHA-256。
- 使用 PDF 文字层，无 OCR。双栏、数学公式和复杂表格可能出现错序。建议对照排版后的原页复查数值。研究包不再分发原论文。
- `discovery` 可省略。显式开启后，在开始前查询一次，返回最多 5 个候选，保存到 `discovery.csv` 和 `discovery.json`。各阶段及恢复复用已存快照。只有标题或网页片段的记录作为线索，不能单独启动研究。仅给出主题而没有材料时，Crossref 可用返回的摘要启动；无摘要时会提示补充。
- 也可单独 POST `{"action":"search","provider":"deepseek","query":"论文标题"}` 预览候选。只向选定服务发送查询词，不自动付费切换。Crossref 公开接口无需密钥。DeepSeek 搜索走官方独立接口，使用官方凭据，按搜索请求另计费用。自定义模型的密钥不会用于检索。搜索排名不代表可信度。
- 任务资料和阶段输出保存在当前数据目录的任务数据库。每轮可能有多次模型请求，轮次上限无法限定总费用。较长材料会在执行与复核时重复计入输入。

### 数据分析工作室

```json
{
  "action": "start",
  "template": "analysis",
  "objective": "检查耗时变化的方向、幅度及限制。",
  "table": {
    "description": "同一设备两次测试，单位毫秒",
    "csv": "case,before,after\nA,120,90\nB,100,101\nC,80,NA",
    "label": "case",
    "value": "before",
    "compare": "after"
  }
}
```

3 位成员完成设计、质量检查、统计解释、独立复核和交付，至少 10 轮。也可以用 `xlsxBase64` 替代 `csv`。支持标准 XLSX 的 `xl/worksheets/sheet1.xml` 数据及共享字符串，须先将公式转成值。使用单元格底层值，不解释 Excel 显示格式。最多 10000 行和 128 列。

受控计算仅执行后台预定义的数值运算，不运行模型生成的脚本。按列名选择标签和一列或两列数值，丢弃缺少标签或无效数值的行，报告排除行数。每列计算样本量、均值、中位数和极值。指定 `compare` 时，先逐行用它减去 `value`，再汇总差值。统计使用所有有效行；图和模型预览最多列出前 30 行。导出的清洗表覆盖全部保留行。

## 进度和控制

- GET `/api/cete/studio-runs?conversationId=...&id=...` 返回 `{ run }`。省略 `id` 时返回本会话最近 50 份报告 `{ runs }`，不含原始材料。已完成报告的详情包含 `result`。
- `index` 是已验收步数。`phase` 为执行（`work`）或复核（`review`）。`attempts` 记录成员、任务编号、恢复时间和退回原因。`accepted` 保存每步的工作任务、复核任务和通过依据。
- 向 `/api/cete/studio-runs` POST `{"action":"pause","conversationId":"room-id","id":"studio-id"}` 暂停，替换为实际编号。也可用 `resume` 恢复或 `cancel` 取消。指定会话时，查询、控制和下载都附加同一 `sessionId`。
- 暂停会停止在途尝试，保留已通过步骤。恢复时可用 `guidance` 补充说明。本步返工次数和整份报告的倒计时重置，累计轮次不清零。取消和完成后不能恢复。
- 接口启动或恢复时可传 `"reportLimit":{"unit":"words","max":500}` 强制检查长度，使用 `characters` 则按非空白字符计算。只检查最终报告，标题与引用计入长度。问题中写明的篇幅要求仍会交给作者和验收人判断。
- 接口默认 `maxTurns` 为 22，最多 24。桌面表单为每步执行和复核各留一轮，另加 4 轮。返工和中断恢复也消耗轮次，剩余轮次不足以完成后续执行和复核时自动暂停。`maxReworks` 每步默认 2 次，可设为 0 到 3 次。`timeoutSec` 默认 1800 秒，可设为 1 到 86400 秒。
- 缺材料、重复提交已退回的稿件、超时或额度不足时，查看 `pauseReason` 和 `detail`。已用尽轮次时需要新建报告。退出应用后不再执行。重启时，后台会检查过期租约，同一报告最多自动恢复两次，只重试中断的只读任务。中断的模型请求仍可能计费。

## 交付与复测

完成后，在群聊中下载 ZIP，或用 GET `/api/cete/studios?conversationId=...&id=...`。包中有阶段文档、复核依据、Markdown 报告和可打印的本地 HTML。提交文献时包含引用索引，科研报告还包括逐篇证据表。带表格的任务包括清洗后 CSV、统计 JSON 和 SVG。可从浏览器打印 HTML 为 PDF。下载前请保留底层任务，任一步成果或复核记录失效后无法读取报告或重新生成交付包。

离线测试使用固定回复，运行 `node --experimental-strip-types --test test/studio-runs.test.mjs test/studios.test.mjs`。

实测会产生费用。获得授权后先构建 `pnpm run desktop:build`。在 `tmp/pdfs/` 准备 [Lost in the Middle](https://arxiv.org/pdf/2307.03172)、[RULER](https://arxiv.org/pdf/2404.06654)、[NoLiMa](https://arxiv.org/pdf/2502.05167)，分别命名为 `middle.pdf`、`ruler.pdf`、`nolima.pdf`。执行 `node evals/studio-live.mjs --flash --study`，用隐藏输入提供官方密钥。脚本在独立目录测试两种检索服务，使用固定选页和表格评测两个工作室，输出至 `evals/reports/studio/`。搜索排名不参与固定样本的选择。每次运行最多 34 次模型请求，每次请求体至多 110000 字节、输出至多 3200 token，另有一次 DeepSeek 搜索和一次 Crossref 查询。此限制只作用于评测脚本。

