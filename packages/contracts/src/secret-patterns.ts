const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/i,
  /-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY-----/,
  /(?:api[_-]?key|secret|password|passwd|access[_-]?token)["']?\s*[:=]\s*['"]?[A-Za-z0-9._/+=-]{10,}/i,
]

export function containsSecretPattern(text: string): boolean {
  if (!text) return false
  return SECRET_PATTERNS.some(re => re.test(text))
}

/**
 * Deterministically redact potential API keys, tokens, passwords, and private keys
 * locally BEFORE sending text to any background model. Line numbers stay the same.
 */
export function redactSecrets(text: string): string {
  if (!text) return ''
  let out = text
  out = out.replace(/-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END\s+[A-Z0-9 ]*PRIVATE KEY-----/g,
    key => '[REDACTED_PRIVATE_KEY]' + '\n'.repeat(key.split('\n').length - 1))
  out = out.replace(/-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
  out = out.replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED_API_KEY]')
  out = out.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[REDACTED_TOKEN]')
  out = out.replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_KEY]')
  out = out.replace(/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[REDACTED_KEY]')
  out = out.replace(/\b(Bearer\s+)[A-Za-z0-9._-]{20,}\b/gi, '$1[REDACTED_TOKEN]')
  out = out.replace(/((?:api[_-]?key|secret|password|passwd|access[_-]?token)["']?\s*[:=]\s*['"]?)[A-Za-z0-9._/+=-]{10,}/gi, '$1[REDACTED]')
  return out
}
