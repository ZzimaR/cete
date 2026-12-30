import { registerHooks } from 'node:module'

export async function preferenceClass() {
  // The settings class only calls Electron's vault for API keys. This test uses no keys or real accounts.
  const hook = registerHooks({
    resolve(specifier, context, next) {
      return specifier === 'electron' ? { url: 'data:text/javascript,export const safeStorage = {}', shortCircuit: true }
        : next(specifier, context)
    },
  })
  const { Preferences } = await import('../src/main/settings.ts').finally(() => hook.deregister())
  return Preferences
}
