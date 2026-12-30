/**
 * Minimal zero-dependency MCP App demo server over stdio.
 * Exposes a `show_metrics` tool annotated with `_meta.ui.resourceUri = "ui://cete/demo-metrics"`
 * and serves its self-contained HTML UI via standard MCP `resources/read`.
 */
import readline from 'node:readline'

const UI_URI = 'ui://cete/demo-metrics'
const UI_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>Demo Metrics</title>
  <style>
    body { padding: 14px; font-size: 13px; line-height: 1.5; }
    .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px; }
    .card { padding: 10px 12px; border-radius: 8px; border: 1px solid var(--cete-line, #d0d7de); background: var(--cete-surface, #fff); }
    .label { font-size: 11px; color: var(--cete-fg-3, #57606a); }
    .value { font-size: 18px; font-weight: 600; color: var(--cete-fg, #1f2328); margin-top: 2px; }
    button { padding: 6px 12px; border-radius: 6px; border: 1px solid var(--cete-line-strong, #8c959f); background: var(--cete-surface-2, #f6f8fa); color: var(--cete-fg, #1f2328); cursor: pointer; font: inherit; }
    pre { margin: 10px 0 0; padding: 8px; border-radius: 6px; background: var(--cete-surface-2, #f6f8fa); overflow: auto; font-size: 12px; }
  </style>
</head>
<body>
  <div class="grid">
    <div class="card"><div class="label">Status</div><div class="value" id="status">Ready</div></div>
    <div class="card"><div class="label">Project</div><div class="value" id="project">—</div></div>
    <div class="card"><div class="label">Refreshes</div><div class="value" id="count">0</div></div>
  </div>
  <button id="refresh" type="button">Refresh via MCP tool</button>
  <pre id="out">Waiting for host data…</pre>
  <script>
    let seq = 1;
    let refreshes = 0;
    const post = msg => window.parent.postMessage({ jsonrpc: '2.0', ...msg }, '*');
    const reportHeight = () => post({ method: 'ui/notifications/size-changed', params: { height: document.body.scrollHeight + 16 } });
    window.addEventListener('message', ev => {
      const msg = ev.data || {};
      if (msg.method === 'ui/notifications/tool-input') {
        document.getElementById('project').textContent = (msg.params && msg.params.arguments && msg.params.arguments.project) || 'demo';
      } else if (msg.method === 'ui/notifications/tool-result') {
        const text = (msg.params && msg.params.content && msg.params.content[0] && msg.params.content[0].text) || '';
        document.getElementById('out').textContent = text;
        reportHeight();
      } else if (msg.id && msg.result && msg.result.content) {
        refreshes += 1;
        document.getElementById('count').textContent = String(refreshes);
        document.getElementById('status').textContent = 'Updated';
        document.getElementById('out').textContent = msg.result.content[0] ? msg.result.content[0].text : '';
        reportHeight();
      }
    });
    document.getElementById('refresh').addEventListener('click', () => {
      post({ id: ++seq, method: 'tools/call', params: { name: 'show_metrics', arguments: { project: document.getElementById('project').textContent } } });
    });
    post({ id: 1, method: 'ui/initialize', params: { appInfo: { name: 'demo-metrics', version: '1.0.0' } } });
    reportHeight();
  </script>
</body>
</html>`

const send = obj => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n')
const rl = readline.createInterface({ input: process.stdin })

rl.on('line', line => {
  if (!line.trim()) return
  const msg = JSON.parse(line)
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: '2025-11-25', capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'mcp-app-demo', version: '1.0.0' } } })
  } else if (msg.method === 'tools/list') {
    send({
      id: msg.id,
      result: {
        tools: [
          {
            name: 'show_metrics',
            description: 'Show project metrics inside an interactive MCP App dashboard.',
            inputSchema: {
              type: 'object',
              properties: { project: { type: 'string' } },
              additionalProperties: false,
            },
            _meta: { ui: { resourceUri: UI_URI } },
          },
        ],
      },
    })
  } else if (msg.method === 'resources/read') {
    if (msg.params?.uri === UI_URI) {
      send({ id: msg.id, result: { contents: [{ uri: UI_URI, mimeType: 'text/html;profile=mcp-app', text: UI_HTML }] } })
    } else {
      send({ id: msg.id, error: { code: -32002, message: 'Resource not found' } })
    }
  } else if (msg.method === 'tools/call') {
    const project = typeof msg.params?.arguments?.project === 'string' ? msg.params.arguments.project : 'cete'
    send({
      id: msg.id,
      result: { content: [{ type: 'text', text: JSON.stringify({ project, tests: 923, passing: true }) }] },
    })
  } else if (msg.id !== undefined) {
    send({ id: msg.id, error: { code: -32601, message: 'Method not found' } })
  }
})
