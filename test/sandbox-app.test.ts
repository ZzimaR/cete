import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildSandboxSrcDoc, clampAppHeight, isSafeExternalLink, parseSandboxMessage, SANDBOX_CSP,
} from '../packages/workbench/src/features/plugins/sandboxHtml.ts'

test('buildSandboxSrcDoc enforces strict CSP, strips hijack tags, and injects safe theme variables', () => {
  const untrusted = `<!doctype html><html><head>
    <meta http-equiv="Content-Security-Policy" content="default-src * 'unsafe-eval'">
    <base href="https://evil.example/">
  </head><body><h1>Hi</h1></body></html>`

  const doc = buildSandboxSrcDoc(
    untrusted,
    {
      '--cete-canvas': '#ffffff',
      '--cete-fg': '#111111',
      '--cete-bad': 'red; } body { display: none',
      '--evil-var': '#000',
    },
    'dark',
  )

  assert.ok(doc.includes(SANDBOX_CSP))
  assert.doesNotMatch(doc, /unsafe-eval/i)
  assert.doesNotMatch(doc, /<base\b/i)
  assert.match(doc, /color-scheme: dark;/)
  assert.match(doc, /--cete-canvas: #ffffff;/)
  assert.match(doc, /--cete-fg: #111111;/)
  assert.doesNotMatch(doc, /--cete-bad/)
  assert.doesNotMatch(doc, /--evil-var/)
})

test('sandbox message parser strictly allowlists MCP Apps JSON-RPC frames and clamps heights', () => {
  assert.equal(clampAppHeight(20), 80)
  assert.equal(clampAppHeight(2000), 720)
  assert.equal(clampAppHeight('bad', 300), 300)

  assert.equal(isSafeExternalLink('https://example.com/docs'), 'https://example.com/docs')
  assert.equal(isSafeExternalLink('javascript:alert(1)'), undefined)
  assert.equal(isSafeExternalLink('file:///etc/passwd'), undefined)
  assert.equal(isSafeExternalLink('http://example.com'), undefined)

  assert.deepEqual(
    parseSandboxMessage({ jsonrpc: '2.0', id: 1, method: 'ui/initialize', params: {} }),
    { kind: 'initialize', id: 1 },
  )
  assert.deepEqual(
    parseSandboxMessage({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: 9999 } }),
    { kind: 'resize', height: 720 },
  )
  assert.deepEqual(
    parseSandboxMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'show_metrics', arguments: { project: 'cete' } } }),
    { kind: 'call-tool', id: 2, tool: 'show_metrics', args: { project: 'cete' } },
  )
  assert.deepEqual(
    parseSandboxMessage({ jsonrpc: '2.0', id: 3, method: 'ui/open-link', params: { url: 'javascript:alert(1)' } }),
    { kind: 'unsupported', id: 3, method: 'ui/open-link' },
  )
  assert.deepEqual(
    parseSandboxMessage({ jsonrpc: '2.0', id: 4, method: 'eval/host', params: {} }),
    { kind: 'unsupported', id: 4, method: 'eval/host' },
  )
  assert.equal(parseSandboxMessage({ method: 'ui/initialize' }), undefined)
})
