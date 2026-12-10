export const SKILL_NAME = 'cete'

export const SKILL_DESCRIPTION = 'Manage and converse with standalone DSH-native Bots and Team Rooms via cete_* tools.'

export const SKILL_WHEN = 'When the user wants to talk to a specialist Bot, run a multi-bot Team Room discussion, create/edit Bots, inspect Bot history, or send/read attachments in Cete.'

export const SKILL_BODY = `# Cete — Native DSH Multi-Bot & Team Room Workbench

Cete is a standalone DeepSeek Harness plugin storing all Bots, Team Rooms, histories, and attachments locally under \`$DSH_HOME/cete/\`.

## Available Tools
- \`cete_status\`: Check runtime health, available DSH LLM models, bot/room counts, and active runs.
- \`cete_bot_list\`: List all Bots and Team Rooms (with mode, model, description, and member IDs).
- \`cete_bot_manage\`: Create, update, or delete a Bot (\`chat\` or \`agent\` mode) or Team Room.
- \`cete_history\`: Read recent messages of a Bot or Room before continuing a thread.
- \`cete_ask\`: Send a message (and optional local files / attachmentIds) to a Bot or Room.
  - Set \`wait: true\` (default) to receive the reply inline in the same tool call.
  - Set \`wait: false\` to run in the background via DSH native \`ctx.jobs\` — you receive a \`jobId\` immediately and DSH automatically notifies you upon completion (use \`job_output\` / \`job_kill\` to inspect or cancel).
  - In a Team Room, include \`@BotName\` in \`text\` to target specific members, or omit \`@\` to let the lightweight Semantic Router wake only the intended member(s). Rooms support \`roomMode: "relay"\` (default: smart routing + private \`cete_dm\` + explicit \`cete_handoff\` tool), \`"coordinator"\` (first member delegates and synthesizes), \`"roundtable"\` (multi-round discussion), and \`"once"\` (single pass), capped by \`maxTurns\`. Both Chat and Agent bots can privately consult teammates via ephemeral \`cete_dm\` (in rooms and 1:1 DMs) without mutating standalone histories.
  - Rooms may set an explicit shared working directory (\`cwd\`) that overrides individual bot \`cwd\` (or fall back to managed Cete workspace directories). Tool calls use native DSH tools and DSH's native approval policy; \`cwd\` is a working directory, not a security sandbox.
  - Shared instruction-only skills can be managed in Cete settings and assigned opt-in per Bot via \`skillIds\`.
- \`cete_ask_team\`: Fan out one prompt in parallel to up to 8 Bots.
- \`cete_attachment_upload\` / \`cete_attachment_download\`: Store a local file into Cete or read/save an attachment back to disk.

## Best Practices
1. Call \`cete_bot_list\` first if you do not know the exact Bot or Room name.
2. Prefer \`wait: false\` for slow Agent-mode Bots or large Team Rooms so you can continue other work while DSH's native job system delivers the completion notice.
3. Keep specialist Bots focused with clear \`systemPrompt\` instructions; use \`mode: "chat"\` for fast review/Q&A and \`mode: "agent"\` when the Bot needs DSH tools.
`
