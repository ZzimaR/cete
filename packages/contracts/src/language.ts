export type Language = 'zh' | 'en'

/** Pick the interface language for a BCP 47 tag. Keep the Chinese default when no system tag is available. */
export function languageOf(tag: string | undefined): Language {
  return !tag || /^zh\b/i.test(tag) ? 'zh' : 'en'
}
