import { safeStorage } from 'electron'
import { readFileSync, renameSync, writeFileSync, existsSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { DesktopSettings, SettingsPatch } from '../../../src/shared/desktop.ts'

interface Stored {
  model: DesktopSettings['model']
  reasoningEffort: DesktopSettings['reasoningEffort']
  defaultWorkspace: string
  notifications: boolean
  closeToTray: boolean
  startAtLogin: boolean
  maxToolSteps: number
  config: Record<string, unknown>
  encryptedKey?: string
}

const configKeys = new Set(['defaultTimeoutSec', 'maxHistoryMessages', 'maxAttachmentMb', 'enableAgentMode',
  'semanticRecall', 'memoryWritePolicy', 'backgroundModelMode', 'backgroundProvider', 'backgroundModel'])

function apply(stored: Stored, patch: SettingsPatch) {
  if (patch.model === 'deepseek-flash' || patch.model === 'deepseek-v4-pro') stored.model = patch.model
  if (patch.reasoningEffort === 'off' || patch.reasoningEffort === 'high' || patch.reasoningEffort === 'max') {
    stored.reasoningEffort = patch.reasoningEffort
  }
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
    model: 'deepseek-flash', reasoningEffort: 'off', defaultWorkspace: '',
    notifications: false, closeToTray: false, startAtLogin: false, maxToolSteps: 8,
    config: { memoryWritePolicy: 'suggest', backgroundModelMode: 'off' },
  }
  private key = ''
  private storage: DesktopSettings['credentialStorage'] = 'none'

  constructor(dir: string, environmentKey?: string) {
    this.file = join(dir, 'settings.json')
    this.dataDir = join(dir, 'data')
    if (existsSync(this.file)) {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Stored
      apply(this.stored, saved)
      if (typeof saved.defaultWorkspace === 'string') this.stored.defaultWorkspace = saved.defaultWorkspace
      if (saved.encryptedKey) {
        this.stored.encryptedKey = saved.encryptedKey
        try {
          this.key = safeStorage.decryptString(Buffer.from(saved.encryptedKey, 'base64'))
          this.storage = 'system'
        } catch { /* Preserve the encrypted value if the OS vault is temporarily unavailable. */ }
      }
    }
    if (!this.key && environmentKey?.trim()) {
      this.key = environmentKey.trim()
      this.storage = 'environment'
    }
  }

  publicSettings(): DesktopSettings {
    const { encryptedKey: _, ...values } = this.stored
    return { ...values, dataDir: this.dataDir, credentialStorage: this.storage, hasKey: Boolean(this.key) }
  }

  credential() { return this.key }

  save(patch: SettingsPatch) {
    const next = structuredClone(this.stored)
    apply(next, patch)
    if (typeof patch.defaultWorkspace === 'string') {
      const folder = patch.defaultWorkspace.trim()
      if (folder && (!statSync(folder).isDirectory() || realpathSync.native(folder) !== folder)) throw Error('请选择有效的物理目录。')
      next.defaultWorkspace = folder
    }
    let key = this.key
    let storage = this.storage
    if (typeof patch.apiKey === 'string') {
      key = patch.apiKey.trim()
      if (key && !/^sk-[a-zA-Z0-9_-]{12,256}$/.test(key)) throw Error('DeepSeek API Key 格式不正确。')
      delete next.encryptedKey
      storage = key ? 'session' : 'none'
      if (key && safeStorage.isEncryptionAvailable() &&
        (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')) {
        next.encryptedKey = safeStorage.encryptString(key).toString('base64')
        storage = 'system'
      }
    }
    writeFileSync(this.file + '.tmp', JSON.stringify(next, null, 2), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
    this.key = key
    this.storage = storage
    this.stored = next
    return this.publicSettings()
  }
}
