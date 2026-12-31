import { randomBytes } from 'node:crypto'

/** A separate origin, opaque sandbox and a single nonce-authorized entry point. */
export function viewDocument(script: string) {
  const nonce = randomBytes(24).toString('base64')
  const policy = [
    "sandbox allow-scripts", "default-src 'none'", "base-uri 'none'", "form-action 'none'",
    "frame-ancestors cete://app", "connect-src 'none'", "img-src data:", "style-src 'unsafe-inline'",
    "script-src 'nonce-" + nonce + "'", "worker-src 'none'", "object-src 'none'",
  ]
  const src = 'data:text/javascript;base64,' + Buffer.from(script).toString('base64')
  return new Response('<!doctype html><meta charset="utf-8"><body><script nonce="' + nonce + '" src="' + src + '"></script>', {
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy.join('; '),
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), clipboard-read=(), clipboard-write=()',
    },
  })
}
