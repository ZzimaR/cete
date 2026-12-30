import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'

/** Only short display names should reach the renderer, never free-form account metadata. */
export function quotaLabel(value: unknown) {
  if (typeof value === 'string' && /^[\p{L}\p{N} ._()+&-]{1,80}$/u.test(value) && !containsSecretPattern(value)) return value.trim()
}
