# 科研与数据分析工作室

工作室运行在桌面 Worker 和 DSH 共用的后台接口。本阶段未添加 UI。通过应用内请求通道调用 `/api/cete/studios`，使用 [Goal](goals.md) 查询、暂停、恢复和取消。未启用检索时，模型仍会收到交给它分析的材料。

## 使用方式

GET `/api/cete/studios` 返回两个模板的角色、阶段、验收标准和文件名。POST 创建团队并开始工作，返回 `{ goal }`。不填 `conversationId` 时自动创建独立群聊。复用群聊时按模板角色顺序匹配成员，使用独立会话时一并传入 `sessionId`。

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

5 名成员依次完成研究计划、来源清点、筛选、逐篇证据、比较、初稿、独立审稿和定稿。每步由不同成员验收，共需至少 16 轮。可以和论文一起提交下方的 `table`。论文标识为 `[S1]` 等，计算结果为 `[D1]`。程序检查编号存在性，语义支持程度仍需读者复核。执行和复核可使用同一模型。

- `sources` 最多 10 项。只读取传入的材料，不自动打开链接。来源不可重复。可提供 `doi`、`authors`、`year`，以及 `text` 或 `pdfBase64`。PDF 通过 `pages: [1,7]` 选择从 1 开始的页码，默认第一页。每份上限 12 MB、8 页，所有摘录不超过 34000 字符。引用索引记录页码和文件或文本的 SHA-256。
- 使用 PDF 文字层，无 OCR。双栏、数学公式和复杂表格可能出现错序。建议对照排版后的原页复查数值。研究包不再分发原论文。
- `discovery` 可省略。显式开启后，在开始前查询一次，返回最多 5 个候选，保存到 `discovery.csv` 和 `discovery.json`。各阶段及恢复复用已存快照。只有标题或网页片段的记录作为线索，不能单独启动研究。仅给出主题而没有材料时，Crossref 可用返回的摘要启动；无摘要时会提示补充。
- 也可单独 POST `{"action":"search","provider":"deepseek","query":"论文标题"}` 预览候选。只向选定服务发送查询词，不自动付费切换。Crossref 公开接口无需密钥。DeepSeek 搜索走官方独立接口，使用官方凭据，按搜索请求另计费用。自定义模型的密钥不会用于检索。搜索排名不代表可信度。
- 已验收的前序材料每步送入最多 6000 个字符。任务资料和阶段输出保存在当前数据目录的任务数据库。轮次上限不等同于费用上限。较长材料会在执行与复核时重复计入输入。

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

## 交付与复测

用 GET `/api/cete/goals?conversationId=...&id=...` 查进度。完成后 GET `/api/cete/studios?conversationId=...&id=...` 返回 ZIP。指定会话时两次请求都附加同一个 `sessionId`。包中有阶段文档、引用和证据表、复核依据、Markdown、可打印的本地 HTML。带表格的任务还包括清洗后 CSV、统计 JSON 和 SVG。可从浏览器打印 HTML 为 PDF。下载前请保留底层任务，删除成果后无法重新生成交付包。

复测先构建 `pnpm run desktop:build`。在 `tmp/pdfs/` 准备 [Lost in the Middle](https://arxiv.org/pdf/2307.03172)、[RULER](https://arxiv.org/pdf/2404.06654)、[NoLiMa](https://arxiv.org/pdf/2502.05167)，分别命名为 `middle.pdf`、`ruler.pdf`、`nolima.pdf`。执行 `node evals/goal-live.mjs --flash --study`，用隐藏输入提供官方密钥。脚本在独立目录测试两种检索服务，使用固定选页和表格评测两个工作室，输出至 `evals/reports/studio/`。搜索排名不参与固定样本的选择。此模式下每次运行最多 34 次模型请求，每次请求体至多 110000 字节、输出至多 3200 token，另有一次 DeepSeek 搜索和一次 Crossref 查询。此限制只作用于评测脚本。

