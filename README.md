# dsh-cete

Standalone, native **Multi-Bot & Team Room Workbench** plugin for **DeepSeek Harness (DSH)**.

- **100% Standalone & Local**: Never reads external apps, browser cookies, or system keychains. All Bots, Team Rooms, conversation histories, and attachments are stored cleanly under `$DSH_HOME/cete/`.
- **Zero-Config DSH Models + Custom Endpoints**: Reuses every LLM provider configured in DSH (`ctx.llm`) out of the box, and also lets individual Bots target custom OpenAI-compatible HTTP endpoints (Ollama, vLLM, OpenRouter, etc.).
- **Dual Execution Modes**:
  - **Chat Mode**: Fast, low-overhead streaming conversations via `ctx.llm.stream` or custom OpenAI-compatible SSE.
  - **Agent Mode**: Isolated DSH native Agents (`ctx.agents.create`) with custom system prompts and full access to DSH tools.
- **Native Web & Desktop UI (Zero `<iframe>`)**:
  - Left sidebar entry (`sidebar.panellist`) + split-pane native React workbench (`main`) with live SSE streaming, collapsible reasoning, `@Bot` room mentions, drag-and-drop/paste attachments, and image lightbox.
  - Native plugin config & diagnostics page (`plugins.bundle.config`) powered by `.volatile()` Schemastery config.
  - Compact chat tool cards (`tool.call.toolview`) for all 8 `cete_*` tools.
- **Native `ctx.jobs` Integration**: Async tool calls (`wait: false`) dispatch as DSH background jobs with automatic session completion notices, `job_output` / `job_kill` support, and full `AbortSignal` cancellation.

## Installation

### From npm (after publish)

```bash
# Web profile
dsh plugin --profile web add dsh-cete

# CLI / default profile
dsh plugin --profile default add dsh-cete
```

For **DSH Desktop**, open **Plugins → Add Plugin** and install `dsh-cete` (or run Desktop's bundled `dsh plugin --profile desktop add dsh-cete` while Desktop is closed).

### Local Development

```bash
pnpm install
pnpm run verify
dsh plugin --profile web add /path/to/dsh-cete
dsh web
```

## Registered Tools

| Tool | Description |
| :--- | :--- |
| `cete_status` | Inspect runtime health, available DSH models, storage directory, and counts. |
| `cete_bot_list` | List all Bots and Team Rooms with mode, model, description, and message count. |
| `cete_bot_manage` | Create, update, or delete a Bot (`chat` / `agent`) or Team Room. |
| `cete_history` | Read recent conversation messages of a Bot or Room. |
| `cete_ask` | Send a prompt + optional files/attachments to a Bot or Room (`wait: true` sync or `wait: false` via `ctx.jobs`). |
| `cete_ask_team` | Fan out a prompt in parallel to up to 8 Bots. |
| `cete_attachment_upload` | Store a local file in `$DSH_HOME/cete/attachments/`. |
| `cete_attachment_download` | Read text preview or save an attachment back to disk. |

## Configuration (`cordis.patch.yml` or DSH Plugins UI)

All fields support live hot updates (`.volatile()`):

```yaml
- id: cete
  config:
    defaultProvider: ''        # empty = follow DSH default model
    defaultModel: ''
    defaultTimeoutSec: 120
    maxHistoryMessages: 40
    maxAttachmentMb: 25
    enableAgentMode: true
    dataDir: ''                # empty = $DSH_HOME/cete
```

## License

MIT
