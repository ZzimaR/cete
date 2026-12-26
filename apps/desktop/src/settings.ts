import { safeStorage } from 'electron'
import { readFileSync, renameSync, writeFileSync, existsSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DesktopSettings, SettingsPatch } from '../../../src/shared/desktop.ts'

import { isProvider, official, providers, validModel, type ProviderId } from '../../../src/shared/providers.ts'
import { supportedEfforts, type Effort } from '../../../src/shared/reasoning.ts'

type Profile = { model: string; encryptedKey?: string; reasoningEffort?: Effort }
interface Stored {
  provider: ProviderId
  profiles: Partial<Record<ProviderId, Profile>>
  model: DesktopSettings['model']
  reasoningEffort: DesktopSettings['reasoningEffort']
  defaultWorkspace: string
  notifications: boolean
  closeToTray: boolean
  startAtLogin: boolean
  maxToolSteps: number
  config: Record<string, unknown>
}

const configKeys = new Set(['defaultTimeoutSec', 'maxHistoryMessages', 'maxAttachmentMb', 'enableAgentMode',
  'semanticRecall', 'memoryWritePolicy', 'backgroundModelMode', 'backgroundProvider', 'backgroundModel'])

function apply(stored: Stored, patch: SettingsPatch) {
  if (patch.provider !== undefined) {
    if (!isProvider(patch.provider)) throw Error('Invalid provider')
    stored.provider = patch.provider
    stored.model = stored.profiles[stored.provider]?.model ?? providers[stored.provider].model
  }
  if (patch.model !== undefined) {
    if (typeof patch.model !== 'string' || !validModel(stored.provider, patch.model)) throw Error('Invalid model')
    stored.model = patch.model
  }
  const previous = stored.profiles[stored.provider]
  const allowed = supportedEfforts(stored.provider, stored.model)
  const requested = patch.reasoningEffort ?? previous?.reasoningEffort
  stored.reasoningEffort = requested && allowed.includes(requested) ? requested : 'off'
  stored.profiles[stored.provider] = { ...previous, model: stored.model, reasoningEffort: stored.reasoningEffort }
  if (typeof patch.maxToolSteps === 'number' && Number.isFinite(patch.maxToolSteps)) {
    stored.maxToolSteps = Math.max(1, Math.min(32, Math.floor(patch.maxToolSteps)))
  }
  for (const name of ['notifications', 'closeToTray', 'startAtLogin'] as const) {
    if (typeof patch[name] === 'boolean') stored[name] = patch[name]
  }
  for (const [key, value] of Object.entries(patch.config ?? {})) {
    if (!configKeys.has(key)) continue
    if (value == null) delete stored.config[key]
    else if (['number', 'string', 'boolean'].includes(typeof value)) stored.config[key] = value
  }
}

export class Preferences {
  private file: string
  private dataDir: string
  private stored: Stored = {
    provider: official, profiles: {}, model: 'deepseek-flash', reasoningEffort: 'off', defaultWorkspace: '',
    notifications: false, closeToTray: false, startAtLogin: false, maxToolSteps: 8,
    config: { memoryWritePolicy: 'suggest', backgroundModelMode: 'off' },
  }
  private keys = new Map<ProviderId, { key: string; storage: DesktopSettings['credentialStorage'] }>()

  constructor(dir: string, environmentKey?: string) {
    this.file = join(dir, 'settings.json')
    this.dataDir = join(dir, 'data')
    if (existsSync(this.file)) {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Stored
      for (const id of Object.keys(providers) as ProviderId[]) {
        const profile = saved.profiles?.[id] ?? (id === official ? saved as Profile : undefined)
        if (!profile || !validModel(id, profile.model)) continue
        const { model, encryptedKey, reasoningEffort } = profile
        this.stored.profiles[id] = { model, encryptedKey, reasoningEffort }
        if (encryptedKey) {
          try {
            this.keys.set(id, { key: safeStorage.decryptString(Buffer.from(encryptedKey, 'base64')), storage: 'system' })
          } catch { /* Preserve ciphertext if the system vault is temporarily unavailable. */ }
        }
      }
      // Older profiles kept a single DeepSeek preference even when another provider was active.
      const deepSeek = this.stored.profiles[official]
      if (deepSeek && !deepSeek.reasoningEffort) deepSeek.reasoningEffort = saved.reasoningEffort
      apply(this.stored, { ...saved, reasoningEffort: undefined })
      if (typeof saved.defaultWorkspace === 'string') this.stored.defaultWorkspace = saved.defaultWorkspace
    }
    if (!this.keys.has(official) && environmentKey?.trim()) {
      this.keys.set(official, { key: environmentKey.trim(), storage: 'environment' })
    }
  }

  publicSettings(): DesktopSettings {
    const { profiles: _, ...values } = this.stored
    return { ...values, dataDir: this.dataDir, credentialStorage: this.keys.get(values.provider)?.storage ?? 'none',
      hasKey: Boolean(this.credential()) }
  }

  credential() { return this.keys.get(this.stored.provider)?.key ?? '' }

  save(patch: SettingsPatch) {
    if ((patch.expectedProvider !== undefined && patch.expectedProvider !== this.stored.provider) ||
      (patch.apiKey !== undefined && patch.provider !== undefined && patch.provider !== this.stored.provider)) {
      throw Error('Provider changed')
    }
    const next = structuredClone(this.stored)
    apply(next, patch)
    if (typeof patch.defaultWorkspace === 'string') {
      const folder = patch.defaultWorkspace.trim()
      if (folder && (!statSync(folder).isDirectory() || realpathSync.native(folder) !== folder)) throw Error('请选择有效的物理目录。')
      next.defaultWorkspace = folder
    }
    let key = ''
    let storage: DesktopSettings['credentialStorage'] = 'none'
    if (typeof patch.apiKey === 'string') {
      key = patch.apiKey.trim()
      if (key && !(next.provider === official ? /^sk-[a-zA-Z0-9_-]{12,256}$/ : /^[!-~]{12,512}$/).test(key)) {
        throw Error('Invalid API key')
      }
      delete next.profiles[next.provider]!.encryptedKey
      storage = key ? 'session' : 'none'
      if (key && safeStorage.isEncryptionAvailable() &&
        (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')) {
        next.profiles[next.provider]!.encryptedKey = safeStorage.encryptString(key).toString('base64')
        storage = 'system'
      }
    }
    writeFileSync(this.file + '.tmp', JSON.stringify(next, null, 2), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
    if (typeof patch.apiKey === 'string') this.keys.set(next.provider, { key, storage })
    this.stored = next
    return this.publicSettings()
  }
}
