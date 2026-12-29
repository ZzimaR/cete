import type { ROLE_TEMPLATES } from './roles.ts'
import type { RoomMode } from './types.ts'

export type RoleId = typeof ROLE_TEMPLATES[number]['id']
export const categories = [
  { id: 'engineering', label: '工程开发' },
  { id: 'product', label: '产品设计' },
  { id: 'research', label: '数据与研究' },
  { id: 'writing', label: '写作与文档' },
  { id: 'video', label: '视频创作' },
  { id: 'daily', label: '日常生活' },
] as const

export type CategoryId = typeof categories[number]['id']

type Brief = { name?: string; description: string; prompt: string }
export type TeamBriefs = Partial<Record<RoleId, Brief & { en: Brief }>>
type TeamText = { title: string; goal: string; agreement: string; example?: string }

export const teams = [
  {
    id: 'fix-pair', category: 'engineering', icon: 'wrench',
    ids: ['developer', 'reviewer'], mode: 'relay',
    title: '修复搭档',
    goal: '修小问题，核对改动',
    agreement: '先复现再修复，由另一人独立验证。说明哪些测试还没跑。',
    en: {
      title: 'Fix and verify',
      goal: 'Fix and check small changes',
      agreement: 'Reproduce before fixing. Have another member verify independently. List tests not run.',
    },
  },
  {
    id: 'regression', category: 'engineering', icon: 'search',
    ids: ['tester', 'developer', 'reviewer'], mode: 'relay',
    title: '回归排查组',
    goal: '定位反复出现的问题，验证修复',
    agreement: '测试先复现并留下可重跑的用例，开发修复，复核按原始要求核对修复前后的结果。说明尚未运行的检查。',
    en: {
      title: 'Regression team',
      goal: 'Investigate recurring issues and verify fixes',
      agreement: 'The tester reproduces the issue and provides a reusable test. The developer fixes it. The reviewer checks the before and after results against the original request. Identify any checks that were not run.',
    },
  },
  {
    id: 'software-delivery', category: 'engineering', icon: 'layers',
    ids: ['coordinator', 'developer', 'reviewer'], mode: 'coordinator',
    title: '软件交付组',
    goal: '拆分需求，汇总交付',
    agreement: '总管明确验收条件和可改范围，开发先复现、实现并自测。复核人按原需求独立检查，只报告问题，交回开发修复。总管核对最终改动、实测结果和未验证项后交付。',
    en: {
      title: 'Software delivery',
      goal: 'Plan and deliver a feature',
      agreement: 'The lead defines acceptance criteria and permitted changes. The developer reproduces the problem, implements and tests. The reviewer independently checks the original request and reports findings only. Return fixes to the developer. The lead verifies the final changes and reports observed results and remaining gaps.',
    },
  },
  {
    id: 'evidence-check', category: 'research', icon: 'search',
    ids: ['researcher', 'editor'], mode: 'once',
    title: '科研证据核查',
    goal: '先核对文献摘录，再写可引用的结论',
    agreement: '仅根据用户提供的材料工作。调研员先逐条列出来源编号、原始数字、重复来源和证据缺口。编辑再对照原文复算，交付独立可读的结论，保留出处、反例和局限。材料不足就说明缺什么，不编造引用。',
    example: '请核查这句论文草稿“新界面能让所有人更快完成任务”。材料 A 为自选调查，新版 30/50 人完成，旧版 20/40 人完成。B 是 A 的新闻稿。C 为独立试点，新版 12/30 人完成，旧版 15/30 人完成。先列证据，再给带编号的修订稿。',
    en: {
      title: 'Research evidence check',
      goal: 'Check source excerpts, then draft a supported conclusion',
      agreement: 'Use only the supplied material. The researcher first lists source IDs, raw figures, duplicate sources and gaps. The editor then recalculates from the originals and delivers a standalone conclusion with citations, counterexamples and limitations. Identify missing evidence and never invent citations.',
      example: 'Check this draft claim: “The new interface helps everyone finish faster.” In self-selected survey A, 30/50 people finished with the new version and 20/40 with the old one. B is a press release about A. In separate pilot C, 12/30 finished with the new version and 15/30 with the old one. List the evidence, then revise the claim with source IDs.',
    },
    briefs: {
      'researcher': {
        description: '提取原始数字，标记同源报道和缺失证据。',
        prompt: '你负责第一步，下一位会写终稿。只摘录用户原文中的来源编号、研究设计、测量指标和原始数字，标出重复来源和空缺。每条材料一行，不作结论、不写改稿，不调用工具或分派任务。',
        en: {
          description: 'Extract raw figures and flag repeated sources and missing evidence.',
          prompt: 'You handle the first step. A colleague will write the final answer. Extract only source IDs, study designs, measured outcomes and raw figures from the user’s text. Flag duplicate sources and gaps. One line per source. Do not draw conclusions, draft the revision, use tools or delegate.',
        },
      },
      'editor': {
        description: '复算并核对测量指标，交付带出处和局限的修订稿。',
        prompt: '你负责终稿。回到用户原文复算各组及所需合计，核查同事的摘录。检查主张与实际测量的指标是否一致。只交一段可直接引用的修订稿，带编号、关键数字、反证和局限。未测的量明确写未测。遵守用户字数，省去标题、分工和重复清单。不调用工具。',
        en: {
          description: 'Recalculate results, check the outcome measured and revise the claim with sources and limitations.',
          prompt: 'Write the final text. Recalculate each group and any requested totals from the original material and check your colleague’s notes. Verify that the claim concerns the outcome actually measured. Deliver one ready-to-quote paragraph with source IDs, key numbers, counterevidence and limitations. Identify unmeasured outcomes. Respect the length limit and omit headings, assignments and repeated lists. Do not use tools.',
        },
      },
    },
  },
  {
    id: 'metric-check', category: 'research', icon: 'search',
    ids: ['data-quality', 'researcher'], mode: 'once',
    title: '指标复算搭档',
    goal: '先查异常行，再复算分母和指标',
    agreement: '核数员先按原始行列明重复、缺失、零值及纳入规则。调研员再独立检查原始数字，给出分子、分母、公式和结果。区分已知部分与全量，明确无法确定的量和所缺数据。只用提供的材料。',
    example: '帮我查这份订单表的客单价。每行是订单号、状态、金额（元）。A 已付 120，B 已付 80，B 已付 80，C 退款 60，D 已付但金额缺失，E 已付 0。按唯一已付订单计算，缺失不补零。先查异常，再复算并说明能否给出全量结果。',
    en: {
      title: 'Metric verification pair',
      goal: 'Check unusual rows, then recalculate the metric and its denominator',
      agreement: 'The data checker first identifies duplicates, missing values, zeros and inclusion rules by row. The researcher then checks the original figures independently and reports the numerator, denominator, formula and result. Distinguish the known subset from the full population and state what remains unknown and what data is missing. Use only the supplied material.',
      example: 'Check the average order value. Rows show order ID, status and amount in yuan. A paid 120, B paid 80, B paid 80, C refunded 60, D paid with amount missing, E paid 0. Count unique paid orders, without filling missing amounts with zero. Check anomalies, recalculate and explain whether the overall average is known.',
    },
    briefs: {
      'data-quality': {
        description: '列出重复、缺失和零值，说明哪些记录应计入。',
        prompt: '按原始标识去重，列清单交给下一位复算。第一行写全部符合条件的标识（含数值缺失的记录）和总条数。第二行写有数值的标识和原值，保留零。第三行写符合条件但数值未知的标识。第四行写去重和排除依据。不计算最终指标，不调用工具或分派任务。',
        en: {
          description: 'Flag duplicates, missing values and zeros, and list which records count.',
          prompt: 'Deduplicate by ID. List all eligible IDs and their count, including records with missing values. On line two give measured IDs with raw values, keeping zeros. On line three list eligible IDs with unknown values. On line four explain exclusions and deduplication. Leave the metric to the next member. Do not use tools or delegate.',
        },
      },
      'researcher': {
        description: '复算分子和分母，区分已知部分与整体结果。',
        prompt: '回到原始记录，按用户口径独立核数。先数符合条件的唯一标识，再数有测量值的记录。缺失数值不抹去已知计数。只输出三行。第一行算出已知部分的指标，写出分子、分母和算出的数值。第二行写整体指标的公式，保留所有已知计数，只给未知量设变量。第三行说明能否确定整体结果、还缺什么。不调用工具或分派任务。',
        en: {
          description: 'Recheck numerator and denominator and separate known values from the overall result.',
          prompt: 'Recheck the original records using the user’s criteria. Count eligible IDs first, then those with measurements. Missing values do not erase known counts. Give three lines. First calculate the measured subset metric, showing numerator, denominator and numeric result. Then give the full formula, preserving known counts and using variables only for missing values. Finally state whether the result is known and what is missing. Do not use tools or delegate.',
        },
      },
    },
  },
  {
    id: 'research', category: 'research', icon: 'brain',
    ids: ['coordinator', 'researcher', 'analyst', 'reviewer'], mode: 'coordinator',
    title: '科研分析组',
    goal: '查证来源，复算数据',
    agreement: '总管界定研究问题。调研员区分原始材料和转述，分析师核对样本、单位和分母，复核人寻找反例与替代解释。总管汇总时区分证据、推测和待验证的问题，保留分歧与出处。',
    en: {
      title: 'Research and analysis',
      goal: 'Check sources and calculations',
      agreement: 'The lead frames the question. The researcher separates primary sources from retellings. The analyst checks samples, units and denominators. The reviewer seeks counterexamples and alternative explanations. The lead distinguishes evidence, hypotheses and open questions, preserving disagreements and citations.',
    },
  },
  {
    id: 'editorial', category: 'writing', icon: 'edit',
    ids: ['researcher', 'editor', 'reviewer'], mode: 'relay',
    title: '内容编辑组',
    goal: '整理材料，撰写和校对',
    agreement: '先核实素材再成稿。保留出处，标明待核实的说法。',
    en: {
      title: 'Editorial team',
      goal: 'Research, write and proofread',
      agreement: 'Check material before drafting. Keep citations and flag unverified claims.',
    },
  },
  {
    id: 'product-design', category: 'product', icon: 'layers',
    ids: ['product', 'ux', 'reviewer'], mode: 'coordinator',
    title: '产品设计组',
    goal: '把需求变成界面流程和验收样例',
    agreement: '产品负责人确认范围，设计师交付界面状态表，复核者独立走查主路径和失败路径。汇总时交付需求稿、界面状态表和待决项。',
    en: {
      title: 'Product design',
      goal: 'Turn requirements into flows and test cases',
      agreement: 'The product lead sets scope, the designer delivers a state table and the reviewer independently checks happy paths and failures. Return the brief, state table and open decisions.',
    },
  },
  {
    id: 'docs-review', category: 'writing', icon: 'edit',
    ids: ['docs', 'tester', 'reviewer'], mode: 'relay',
    title: '文档验收组',
    goal: '让另一位成员照着指南完成一次安装',
    agreement: '文档作者整理步骤，测试人员在授权环境逐步验证，复核者列出阻碍首次使用的缺口。交付修订稿和每一步的验证记录。',
    en: {
      title: 'Documentation QA',
      goal: 'Test setup with an independent reader',
      agreement: 'The writer prepares a guide. The tester follows it within the authorized environment. The reviewer identifies first-use blockers. Deliver a revised guide and a verification record for each step.',
    },
  },
  {
    id: 'requirements', category: 'product', icon: 'brain',
    ids: ['product', 'developer', 'tester', 'reviewer'], mode: 'roundtable',
    title: '需求评审组',
    goal: '分别评估用户价值、实现成本和测试风险',
    agreement: '产品、研发和测试分别给出判断依据。复核者找出冲突和遗漏，列出必须先验证的假设。交付优先级、风险和下一步验证计划。',
    en: {
      title: 'Requirements review',
      goal: 'Compare value, implementation cost and test risk',
      agreement: 'Product, engineering and QA explain their assessments independently. The reviewer identifies conflicts, omissions and assumptions to test first. Deliver priorities, risks and a validation plan.',
    },
  },
  {
    id: 'transcript-edit', category: 'video', icon: 'edit',
    ids: ['video-editor', 'editor', 'researcher'], mode: 'relay',
    title: '访谈剪辑组',
    goal: '从访谈逐字稿整理出短片剪辑单',
    agreement: '剪辑师按目标时长挑选片段并标注原片位置。编辑检查衔接和字幕，调研员对照上下文核实引语和限定条件。交付有序剪辑单和待核对段落。没有时间码时按段落定位，不虚构时间或渲染结果。',
    en: {
      title: 'Interview editing',
      goal: 'Turn an interview transcript into a short-form cut list',
      agreement: 'The cut planner selects passages for the target length and identifies their source locations. The editor checks continuity and captions. The researcher verifies quotes and qualifications against context. Deliver an ordered cut list and passages to check. Use paragraph references if there are no timecodes. Never invent timings or claim a render.',
    },
  },
  {
    id: 'video-production', category: 'video', icon: 'layers',
    ids: ['video-script', 'researcher', 'video-editor'], mode: 'coordinator',
    title: '短视频策划组',
    goal: '从选题到分镜，列出拍摄与剪辑安排',
    agreement: '编导先确定受众和核心信息。调研员核对脚本中的数字与事实，剪辑师检查节奏、素材缺口和转场。编导汇总分镜、口播、预估时长和补拍清单，注明哪些素材尚未拍摄。',
    en: {
      title: 'Short video planning',
      goal: 'Plan the shots and edit for a short video',
      agreement: 'The scriptwriter sets the audience and central idea. The researcher checks claims and figures. The cut planner reviews pacing, missing footage and transitions. The scriptwriter assembles shots, narration, estimated durations and a pickup list, identifying material still to shoot.',
    },
  },
  {
    id: 'data-review', category: 'research', icon: 'search',
    ids: ['data-quality', 'analyst', 'reviewer'], mode: 'relay',
    title: '数据复盘组',
    goal: '核对表格、重算关键指标并解释差异',
    agreement: '核数员先说明表格范围、单位和异常行。分析师保留原值，列出每个指标的分母、公式和结果。复核员用独立样例验算并记录分歧。交付异常表、指标对照表和未解决的问题。',
    en: {
      title: 'Data review',
      goal: 'Audit a table, recalculate metrics and explain discrepancies',
      agreement: 'The data checker records table scope, units and suspect rows. The analyst preserves source values and documents each metric\'s denominator, formula and result. The reviewer independently checks examples and records disagreements. Return issue and metric comparison tables with unresolved questions.',
    },
  },
  {
    id: 'logic-challenge', category: 'daily', icon: 'brain',
    ids: ['daily-qa', 'researcher', 'editor'], mode: 'once',
    title: '推理挑战组',
    goal: '检验研究假设或解谜，找出还缺哪条线索',
    agreement: '先提出假设，再找反例，最后独立裁定。只用给出的条件，分清已知事实和额外假设。每人只做自己的部分，简短作答。',
    example: 'A、B、C 三个盒子里一共只有一枚金币。已知 A 是空的，能确定金币在 B 吗？最少还需要几条线索？举例说明怎么检验。',
    en: {
      title: 'Logic challenge',
      goal: 'Test a research hypothesis or solve a puzzle and identify the missing clue',
      agreement: 'Propose a hypothesis, look for a counterexample, then reach an independent verdict. Use only the supplied conditions and distinguish facts from added assumptions. Keep each contribution brief and focused on its own task.',
      example: 'There is exactly one gold coin among three boxes A, B and C. A is empty. Must the coin be in B? What is the minimum number of additional clues needed? Give an example and show how to test it.',
    },
    briefs: {
      'daily-qa': {
        name: '提案人', description: '提出可检验的假设，说明它能解释什么。',
        prompt: '把问题写成一个可以检验的主张。用已知条件说明为什么值得考虑，标出还需要的假设。说清什么观察会推翻它，先不下结论。',
        en: {
          name: 'Proposer', description: 'Offer a testable hypothesis and explain what it accounts for.',
          prompt: 'Frame the question as a testable claim. Explain why the given facts make it worth considering and identify any extra assumptions. Say what observation would rule it out. Leave the verdict open.',
        },
      },
      researcher: {
        name: '质疑者', description: '找出符合全部条件的反例或其他解释。',
        prompt: '回到原题，尝试找一个满足全部条件却使主张不成立的例子，逐条核对。研究问题可给出产生相同观察的另一种解释。找不到就指出检查了哪些可能，不把没找到反例当作证明。',
        en: {
          name: 'Skeptic', description: 'Look for a counterexample or another explanation that fits all the facts.',
          prompt: 'Try to construct a case where the claim fails. Check it against each original condition. For research questions, consider another explanation for the same observations. If none emerges, say what you checked. Failure to find a counterexample proves nothing on its own.',
        },
      },
      editor: {
        name: '裁判', description: '独立判断结论是否成立，给出区分可能性的检验。',
        prompt: '按原题独立核对主张和反例，直接回答用户并给出决定性依据。区分必然、可能和不可能。若证据不足，提出能区分剩余可能的最小检验，说明不同结果意味着什么。若主张最少，说明为何不能更少。',
        en: {
          name: 'Judge', description: 'Assess the claim independently and give a test that distinguishes the alternatives.',
          prompt: 'Check the claim and any counterexample against the original question. Answer directly with the decisive evidence. Distinguish what must, may and cannot hold. If evidence is insufficient, suggest the smallest test that distinguishes the remaining possibilities and explain each outcome. Justify any claim of minimality.',
        },
      },
    },
  },
  {
    id: 'daily-answers', category: 'daily', icon: 'brain',
    ids: ['daily-qa', 'researcher'], mode: 'relay',
    title: '生活答疑组',
    goal: '弄懂生活中的疑问，比较可行的做法',
    agreement: '问答助手先简明解释并提出可行做法。调研员按提供的材料核对关键事实和例外。最后给出适用条件、下一步操作和需要用户自行确认的时效信息。',
    en: {
      title: 'Everyday answers',
      goal: 'Explain a practical question and compare options',
      agreement: 'The explainer gives a short answer and proposes practical options. The researcher checks important facts and exceptions against the available material. Finish with the conditions for each option, the next step and any time-sensitive details to confirm.',
    },
  },
  {
    id: 'daily-plan', category: 'daily', icon: 'clock',
    ids: ['daily-planner', 'daily-qa'], mode: 'relay',
    title: '日程搭档',
    goal: '安排一天的待办和出行，准备延误预案',
    agreement: '计划助手根据固定安排、地点和预算给出时间表。问答助手检查冲突、遗漏和延误时的选择。交付一份留有缓冲的日程和准备清单，不代替用户预约、下单或修改日历。',
    en: {
      title: 'Day planning',
      goal: 'Schedule errands and travel with a backup plan',
      agreement: 'The day planner builds a schedule around commitments, places and budget. The explainer checks conflicts, omissions and alternatives for delays. Deliver a buffered schedule and preparation checklist. Do not book, purchase or modify a calendar.',
    },
  },
] as const satisfies readonly (TeamText & {
  id: string
  category: CategoryId
  icon: string
  ids: readonly RoleId[]
  mode: RoomMode
  en: TeamText
  briefs?: TeamBriefs
})[]

export type TeamPreset = typeof teams[number]
