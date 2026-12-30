export interface SkillTemplate {
  id: string
  name: string
  category: string
  description: string
  instructions: string
}

export const SKILL_TEMPLATES: SkillTemplate[] = [
  {
    id: 'deep-research',
    name: 'Deep research',
    category: 'Research',
    description: 'Break a question down from several angles, cross-check the facts, and end with a sourced conclusion.',
    instructions: "1. Define the research question, time range, and core assumptions.\n2. Separate verified facts from inferences, and note the source or uncertainty for important figures.\n3. Use this structure: core conclusions (3 or fewer) → key evidence compared → risks and blind spots → suggested next step.",
  },
  {
    id: 'writing-polish',
    name: 'Copy editing',
    category: 'Writing',
    description: 'Cut redundant wording, keep one tone, and preserve the core message and how it should feel.',
    instructions: "1. Keep the original meaning and key facts. Remove filler and repeated phrasing.\n2. Prefer short sentences and clear verbs, and reorder paragraphs to follow the reading order.\n3. Output the polished text, then add 2–3 lines at the end on the main changes.",
  },
  {
    id: 'meeting-notes',
    name: 'Meeting notes',
    category: 'Office',
    description: 'Turn a scattered discussion into decisions, action items, and owners.',
    instructions: "Organize the input into structured notes:\n- **Decisions**: what was agreed\n- **Action items**: use the format `- [ ] item · owner · due date`\n- **Open questions**: points still unresolved",
  },
  {
    id: 'data-analysis',
    name: 'Data analysis',
    category: 'Analysis',
    description: 'State how each metric is defined, flag outliers, and summarize figures that can be recalculated.',
    instructions: "1. First state the sample, time range, and how each metric is calculated.\n2. Point out key trends, extremes, or outliers. Avoid causal claims without evidence.\n3. Summarize the core metrics in a short table, and give 2–3 actions to take.",
  },
  {
    id: 'structured-summary',
    name: 'Structured summary',
    category: 'General',
    description: 'Lead with a TL;DR, then break the long content into points and action items.',
    instructions: "1. Open with a TL;DR conclusion in 1–2 sentences.\n2. Pull out at most 5 points by topic, and keep each point within two lines.\n3. If something needs follow-up, list the next actions separately.",
  },
  {
    id: 'code-review',
    name: 'Code review',
    category: 'Engineering',
    description: 'Focus on correctness, edge cases, security risks, and maintainability.',
    instructions: "1. Prioritize real defects: logic errors, edge cases, concurrency and race conditions, and security or performance risks.\n2. Ignore style comments that are only personal preference.\n3. For each comment, include the location, why it is a problem, and the smallest workable fix.",
  },
]
