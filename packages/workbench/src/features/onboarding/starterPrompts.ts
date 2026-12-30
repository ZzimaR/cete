import type { DispatchMode } from '@cete/contracts/types.ts'
import type { IconName } from '../../components/ui/icons.tsx'

/** A task to try. Choosing one fills the message box and never sends. */
export interface StarterPrompt {
  icon: IconName
  label: string
  prompt: string
  /** The user pastes their own text below the prompt. */
  paste?: true
  /** How a room divides the work. */
  mode?: DispatchMode
  /** The first member has to work with files. */
  files?: true
}

export const STARTER_PROMPTS: Record<'butler' | 'chat' | 'agent' | 'room', readonly StarterPrompt[]> = {
  butler: [
    { icon: 'users', label: 'Set up a coding team that reviews its own work', prompt: 'Create a software delivery team. The lead assigns and accepts work, the developer implements and tests, and the independent reviewer reports issues for the developer to fix.' },
    { icon: 'check', label: 'Create a code review agent', prompt: 'Recommend settings and create an Agent for code reviews and architectural refactoring advice.' },
    { icon: 'edit', label: 'Set up a writing team: draft, polish, fact-check', prompt: 'Create a three-person content team: one writes the first draft, one polishes it and one checks the facts. Then give me a first task I can send right away.' },
    { icon: 'chart', label: 'Create a weekly report agent', prompt: "Create a Chat agent for weekly reports that turns scattered notes into progress, risks and next week's plan." },
    { icon: 'book', label: 'Set up a study group: explain, quiz, grade', prompt: 'Create a three-person study group: one explains, one writes exercises and one grades them and points out weak spots. First ask me what I want to learn.' },
    { icon: 'search', label: 'See which roles my crew is missing', prompt: 'Look at my agents and rooms. Tell me where roles overlap and which ones are missing. Do not change anything yet.' },
  ],
  chat: [
    { icon: 'edit', label: 'Make a paragraph more concise', prompt: 'Make the text below more concise. Keep the meaning and the key facts:', paste: true },
    { icon: 'file', label: 'Turn meeting notes into action items', prompt: 'Turn the meeting notes below into key points and action items with owners and due dates:', paste: true },
    { icon: 'alert', label: 'Find the weak spots in my plan', prompt: 'Review the plan below. Name the three places most likely to go wrong and suggest a fix for each:', paste: true },
    { icon: 'ask', label: 'Explain a concept in plain words', prompt: 'Explain a concept in plain words, with one everyday example. What I want to understand is: ' },
    { icon: 'mail', label: 'Write a short, polite email', prompt: 'Help me write a short, polite email. The recipient and what I need to say: ' },
    { icon: 'globe', label: 'Translate into fluent English', prompt: 'Translate the text below into natural, fluent English. Keep proper nouns as they are:', paste: true },
    { icon: 'layers', label: 'Compare two options for me', prompt: 'Compare two options. List the benefits, costs and best fit of each, then give a recommendation. The options are: ' },
    { icon: 'clock', label: 'Plan my week', prompt: "Turn this week's tasks into a plan with at most three a day, most important first. The tasks are: " },
  ],
  agent: [
    { icon: 'folder', label: 'Find out how this project runs', prompt: 'Look at the current folder. Explain what the project does, how to start it and what to watch out for. Do not change any files yet.' },
    { icon: 'code', label: 'Build a small browser game', prompt: 'Build a small game in the current folder that opens in a browser and uses a single HTML file. First ask me what kind of game I want.' },
    { icon: 'chart', label: 'Turn a spreadsheet into charts', prompt: 'Read a CSV file, find the changes worth noticing and build an HTML page with charts. The file path is: ' },
    { icon: 'search', label: 'List every TODO in the project', prompt: 'Find every TODO and FIXME in the project. Sort them by importance and name the file for each. Do not change anything yet.' },
    { icon: 'image', label: 'Turn a batch of photos into an album page', prompt: 'Turn a folder of photos into an album page I can browse. Do not change the originals. The photo folder is: ' },
    { icon: 'check', label: 'Check for outdated dependencies', prompt: "Check the project's dependency versions. List the outdated or insecure ones and explain what upgrading would affect. Do not upgrade yet." },
    { icon: 'wrench', label: 'Fix the most confusing error message', prompt: 'Improve the least clear error message in this project. Preserve existing behavior and add tests.' },
    { icon: 'book', label: 'Write a README for the project', prompt: 'Read this project and write a short README: what it is, how to install it and how to use it. Show it to me before saving.' },
  ],
  room: [
    { icon: 'users', label: 'Brainstorm together and pick the best idea', prompt: 'We want to build a tool people use every day. Suggest one idea each, then choose one to try.', mode: 'chat' },
    { icon: 'layers', label: 'Split up: launch copy and checklist', prompt: 'Prepare a product launch. The first member drafts the announcement and the second makes a launch checklist.', mode: 'parallel' },
    { icon: 'check', label: 'One does the work, another reviews it', prompt: 'Improve the least clear error message in this project. Preserve existing behavior and add tests.', mode: 'review', files: true },
    { icon: 'relay', label: 'Relay: interview outline, then the invitation', prompt: 'First, outline a user interview. Then have the second member write an invitation based on the outline.', mode: 'sequence' },
    { icon: 'alert', label: 'Poke holes in a plan together', prompt: 'Everyone, look at the plan below from your own angle and name only the most important problem:', paste: true, mode: 'chat' },
    { icon: 'search', label: 'Research two options side by side', prompt: 'Research two options. The first member takes the first one and the second member the second. Cover cost, risk and how hard it is to get started. The options are: ', mode: 'parallel' },
    { icon: 'file', label: 'One writes the weekly report, another checks it', prompt: 'Write a weekly update with progress, risks and plans for next week.', mode: 'review' },
    { icon: 'edit', label: 'Relay an article: outline, then draft', prompt: 'The first member outlines a short article and the second turns the outline into no more than 500 words. The topic is: ', mode: 'sequence' },
  ],
}
