export type Language = 'zh' | 'en'

/** Pick the interface language for a BCP 47 tag. Chinese is the source language, English covers everyone else. */
export function languageOf(tag: string | undefined): Language {
  return !tag || /^zh\b/i.test(tag) ? 'zh' : 'en'
}
