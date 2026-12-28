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
