import { accountPlan, isPlan, planList } from '@cete/contracts/plans.ts'
import { DEFAULT_SUBAGENTS, DEFAULT_TOOL_STEPS, subagentChoices, toolStepChoices } from '@cete/contracts/tools.ts'
import { safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync, existsSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defaultDesktopPolicy, standingPolicies, type CredentialStorage, type CustomProviderUpsert, type DesktopSettings, type SettingsPatch } from '@cete/contracts/desktop.ts'

import {
  isChatModel,
  isCustomProviderId,
  isPluginProviderId,
  isProvider,
  normalizeProviderBaseUrl,
  official,
  officialModels,
  providers,
  resolveProviderInfo,
  validKey,
  validModel,
  type CustomProvider,
  type CustomProviderId,
  type ProviderId,
} from '@cete/contracts/providers.ts'
import { pluginProviderId, type PluginHarnessState } from '@cete/contracts/plugins.ts'
import { readEffortInfo, type Effort, type EffortCatalog } from '@cete/contracts/reasoning.ts'
import { modelReasoning, readModelOptions, type ModelOptions } from '@cete/contracts/model-options.ts'
import { settings } from '@cete/contracts/settings.ts'

type Profile = { model: string; encryptedKey?: string; reasoningEffort?: Effort; explicitOff?: boolean; models?: string[]; enabled?: string[]
  /** A managed account decides which models exist, so a new one is offered until it is switched off. */
  hidden?: string[]
  effortCatalog?: EffortCatalog
  /** What the user changed about single models. */
  options?: Record<string, ModelOptions> }
interface Stored {
  provider: ProviderId
  profiles: Partial<Record<ProviderId, Profile>>
  customProviders: CustomProvider[]
  model: DesktopSettings['model']
  reasoningEffort: DesktopSettings['reasoningEffort']
  defaultWorkspace: string
  notifications: boolean
  closeToTray: boolean
  startAtLogin: boolean
  defaultPermission: DesktopSettings['defaultPermission']
  maxToolSteps: number
  maxSubagents: number
  config: Record<string, unknown>
}

const MAX_CUSTOM_PROVIDERS = 24
const MAX_CACHED_MODELS = 1000

// Desktop chooses the provider, model and data directory itself.
const configKeys = new Set(Object.keys(settings).filter(key => !['defaultProvider', 'defaultModel', 'dataDir'].includes(key)))

function sanitizeModelList(id: ProviderId, raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const unique = new Set<string>()
  for (const item of raw) {
    if (typeof item === 'string' && validModel(id, item)) {
      unique.add(item)
      if (unique.size >= MAX_CACHED_MODELS) break
    }
  }
  return unique.size > 0 ? [...unique] : []
}

function catalogFor(models: string[] | undefined, catalog?: EffortCatalog): EffortCatalog | undefined {
  if (!models || !catalog || typeof catalog !== 'object') return
  const entries = models.flatMap(id => {
    const info = Object.hasOwn(catalog, id) && readEffortInfo(catalog[id])
    return info ? [[id, info] as const] : []
  })
  return entries.length ? Object.fromEntries(entries) : undefined
}

function sanitizeOptions(id: ProviderId, raw: unknown): Record<string, ModelOptions> | undefined {
  if (!raw || typeof raw !== 'object') return
  const kept = Object.entries(raw).flatMap(([model, value]) => {
    const options = validModel(id, model) ? readModelOptions(value) : undefined
    return options ? [[model, options] as const] : []
  }).slice(0, MAX_CACHED_MODELS)
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** Models offered to agents. Profiles from before the choice existed offer everything that can chat. */
function offeredModels(id: ProviderId, profile: Profile | undefined, fallback: string): string[] {
  if (profile?.enabled?.length) return profile.enabled
  if (id === official) return officialModels.map(item => item.id)
  return [...new Set([profile?.model ?? fallback, ...(profile?.models ?? []).filter(isChatModel)])]
}

/** Keep the list of offered models and the provider's own default in step. */
function setOffered(id: ProviderId, profile: Profile, raw: unknown) {
  const enabled = sanitizeModelList(id, raw)
  if (!enabled?.length) throw Error('Choose at least one model')
  profile.enabled = enabled
  if (!enabled.includes(profile.model)) profile.model = enabled[0]!
}

export function encryptKey(key: string): { encryptedKey?: string; storage: CredentialStorage } {
  if (!key) return { storage: 'none' }
  if (safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')) {
    return { encryptedKey: safeStorage.encryptString(key).toString('base64'), storage: 'system' }
  }
  return { storage: 'session' }
}

function sanitizeCustomProvider(input: CustomProviderUpsert, existingId?: CustomProviderId): CustomProvider {
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 60) throw Error('Invalid provider name')
  const baseUrl = normalizeProviderBaseUrl(input.baseUrl)
  if (!baseUrl) throw Error('Invalid base URL')
  const id: CustomProviderId = existingId ?? (isCustomProviderId(input.id) ? input.id : `custom:${randomUUID().slice(0, 12)}` as CustomProviderId)
  const model = typeof input.model === 'string' ? input.model.trim() : ''
  if (!validModel(id, model)) throw Error('Invalid model')
  return { id, name, baseUrl, model, ...(input.protocol === 'anthropic' ? { protocol: 'anthropic' as const } : {}) }
}

function apply(
  stored: Stored,
  patch: SettingsPatch,
  planStates?: DesktopSettings['planStates'],
  pluginHarnesses?: readonly PluginHarnessState[],
) {
  if (patch.provider !== undefined) {
    if (!isProvider(patch.provider, stored.customProviders, pluginHarnesses)) throw Error('Invalid provider')
    stored.provider = patch.provider
    const info = resolveProviderInfo(stored.provider, stored.customProviders, pluginHarnesses)
    stored.model = stored.profiles[stored.provider]?.model
      ?? (isPlan(stored.provider) ? planStates?.[stored.provider]?.models[0]?.slug : undefined)
      ?? info?.model
      ?? providers[official].model
  }
  if (patch.model !== undefined) {
    if (typeof patch.model !== 'string' || !validModel(stored.provider, patch.model)) throw Error('Invalid model')
    stored.model = patch.model
  }
  const previous = stored.profiles[stored.provider]
  const own = previous?.options?.[stored.model]
  const { levels: allowed, resolve } = modelReasoning({
    planStates, pluginHarnesses,
    providerEfforts: previous?.effortCatalog ? { [stored.provider]: previous.effortCatalog } : undefined,
  }, stored.provider, stored.model, own?.levels)
  stored.reasoningEffort = resolve(patch.reasoningEffort ?? own?.effort ?? previous?.reasoningEffort)
  const cachedModels = patch.models !== undefined ? sanitizeModelList(stored.provider, patch.models) : previous?.models
  const profile: Profile = {
    ...previous,
    model: stored.model,
    reasoningEffort: stored.reasoningEffort,
    ...(previous?.enabled && !previous.enabled.includes(stored.model) ? { enabled: [...previous.enabled, stored.model] } : {}),
    ...(cachedModels !== undefined ? { models: cachedModels } : {}),
    // A strength of the model's own would otherwise win over the one chosen just now.
    ...(patch.reasoningEffort !== undefined && own?.effort
      ? { options: { ...previous?.options, [stored.model]: { ...own, effort: stored.reasoningEffort } } } : {}),
  }
  if (accountPlan(stored.provider)) {
    if (!allowed.length) profile.reasoningEffort = previous?.reasoningEffort
    else if (stored.reasoningEffort !== 'off') delete profile.explicitOff
    else if (patch.reasoningEffort === 'off') profile.explicitOff = true
    else if (!profile.explicitOff) delete profile.reasoningEffort
  }
  stored.profiles[stored.provider] = profile
  if (patch.defaultPermission !== undefined) {
    stored.defaultPermission = standingPolicies.find(policy => policy === patch.defaultPermission) ?? defaultDesktopPolicy
  }
  if (patch.maxSubagents !== undefined) {
    stored.maxSubagents = subagentChoices.find(count => count === patch.maxSubagents) ?? DEFAULT_SUBAGENTS
  }
  if (patch.maxToolSteps !== undefined) {
    // Limits of 32 and below come from versions without a terminal. They are too low for real work.
    stored.maxToolSteps = toolStepChoices.find(steps => steps === patch.maxToolSteps) ?? DEFAULT_TOOL_STEPS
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
    provider: official, profiles: {}, customProviders: [], model: 'deepseek-flash', reasoningEffort: 'off', defaultWorkspace: '',
    notifications: false, closeToTray: process.platform !== 'linux', startAtLogin: false, defaultPermission: defaultDesktopPolicy, maxToolSteps: DEFAULT_TOOL_STEPS, maxSubagents: DEFAULT_SUBAGENTS,
    config: { memoryWritePolicy: 'suggest', backgroundModelMode: 'off' },
  }
  // Keep dormant plugin preferences across unrelated saves without registering a provider or decrypting keys.
  private dormant = new Map<string, Profile>()
  private keys = new Map<ProviderId, { key: string; storage: CredentialStorage }>()

  planStates?: () => DesktopSettings['planStates']
  pluginHarnesses?: () => PluginHarnessState[]

  constructor(dir: string, environmentKey?: string, planInstalled: (id: string) => boolean = isPlan) {
    this.file = join(dir, 'settings.json')
    this.dataDir = join(dir, 'data')
    if (!existsSync(this.file)) {
      this.stored.config = { memoryWritePolicy: 'local', memoryAtlas: true, backgroundModelMode: 'off' }
    } else {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Stored>
      if (Array.isArray(saved.customProviders)) {
        const seen = new Set<string>()
        for (const raw of saved.customProviders) {
          if (!raw || typeof raw !== 'object' || !isCustomProviderId(raw.id) || seen.has(raw.id)) continue
          const baseUrl = normalizeProviderBaseUrl(raw.baseUrl)
          const name = typeof raw.name === 'string' ? raw.name.trim() : ''
          const model = typeof raw.model === 'string' ? raw.model.trim() : ''
          if (!baseUrl || !name || name.length > 60 || !validModel(raw.id, model)) continue
          seen.add(raw.id)
          this.stored.customProviders.push({ id: raw.id, name, baseUrl, model,
            ...(raw.protocol === 'anthropic' ? { protocol: 'anthropic' as const } : {}) })
          if (this.stored.customProviders.length >= MAX_CUSTOM_PROVIDERS) break
        }
      }
      const savedPluginIds = Object.keys(saved.profiles ?? {}).filter(isPluginProviderId)
      const allIds: ProviderId[] = [
        ...(Object.keys(providers) as ProviderId[]),
        ...this.stored.customProviders.map(item => item.id),
        ...savedPluginIds,
      ]
      for (const [id, profile] of Object.entries(saved.profiles ?? {})) {
        if (profile && /^[a-z][a-z0-9_]{0,31}$/.test(id) && !Object.hasOwn(Object.prototype, id) &&
            !allIds.includes(id as ProviderId)) this.dormant.set(id, profile)
      }
      const selected = saved.provider ?? official
      for (const id of allIds) {
        const profile = saved.profiles?.[id] ?? (id === official && selected === official ? saved as Profile : undefined)
        if (!profile || !validModel(id, profile.model)) continue
        this.restoreProfile(id, profile)
        const { encryptedKey } = profile
        if (encryptedKey && !isPlan(id) && !isPluginProviderId(id)) {
          try {
            this.keys.set(id, { key: safeStorage.decryptString(Buffer.from(encryptedKey, 'base64')), storage: 'system' })
          } catch { /* Preserve ciphertext if the system vault is temporarily unavailable. */ }
        }
      }
      // Older profiles kept a single DeepSeek preference even when another provider was active.
      const deepSeek = this.stored.profiles[official]
      if (deepSeek && !deepSeek.reasoningEffort) deepSeek.reasoningEffort = saved.reasoningEffort
      const harnesses = savedPluginIds.map(id => ({
        id: id.slice('plugin:'.length), name: id, command: '', args: [], hasKey: false, enabled: true, models: [],
      }))
      // A cached market entry can name a plan that has not been installed yet.
      // On fallback let apply select the destination profile's own model.
      const available = isProvider(selected, this.stored.customProviders, harnesses) && (!isPlan(selected) || planInstalled(selected))
      apply(this.stored, {
        ...saved, reasoningEffort: undefined,
        ...(available ? { provider: selected } : { provider: official, model: undefined, models: undefined }),
      }, undefined, harnesses)
      if (typeof saved.defaultWorkspace === 'string') this.stored.defaultWorkspace = saved.defaultWorkspace
    }
    if (!this.keys.has(official) && environmentKey?.trim()) {
      this.keys.set(official, { key: environmentKey.trim(), storage: 'environment' })
    }
  }

  private restoreProfile(id: ProviderId, profile: Profile) {
    const { model, encryptedKey, reasoningEffort } = profile
    const models = sanitizeModelList(id, profile.models)
    const enabled = sanitizeModelList(id, profile.enabled)
    const hidden = isPlan(id) || isPluginProviderId(id) ? sanitizeModelList(id, profile.hidden) : undefined
    const options = sanitizeOptions(id, profile.options)
    const restored: Profile = { model, encryptedKey, reasoningEffort, effortCatalog: catalogFor(models, profile.effortCatalog), ...(models ? { models } : {}), ...(options ? { options } : {}),
      ...(enabled?.length ? { enabled } : {}), ...(hidden?.length ? { hidden } : {}) }
    // Before account plans had an effort menu, every save wrote an Off placeholder.
    if (accountPlan(id) && reasoningEffort === 'off') {
      if (profile.explicitOff === true) restored.explicitOff = true
      else delete restored.reasoningEffort
    }
    this.stored.profiles[id] = restored
  }

  discoverProfiles() {
    for (const [id, profile] of this.dormant) {
      if (!isPlan(id) || !validModel(id, profile.model)) continue
      this.restoreProfile(id, profile)
      this.dormant.delete(id)
    }
  }

  publicSettings(): DesktopSettings {
    const { profiles, ...values } = this.stored
    const configuredProviders: Record<string, boolean> = {}
    const providerEfforts: NonNullable<DesktopSettings['providerEfforts']> = {}
    const providerModels: Record<string, string[]> = {}
    const enabledModels: Record<string, string[]> = {}
    const modelOptions: DesktopSettings['modelOptions'] = {}
    const keyStorage: Record<string, CredentialStorage> = {}
    for (const id of [...Object.keys(providers) as ProviderId[], ...values.customProviders.map(item => item.id)]) {
      configuredProviders[id] = Boolean(this.keys.get(id)?.key)
      keyStorage[id] = this.keys.get(id)?.storage ?? 'none'
      if (profiles[id]?.effortCatalog) providerEfforts[id] = structuredClone(profiles[id]!.effortCatalog!)
      if (profiles[id]?.models?.length) providerModels[id] = [...profiles[id]!.models!]
      enabledModels[id] = [...offeredModels(id, profiles[id], this.modelFor(id))]
      if (profiles[id]?.options) modelOptions[id] = structuredClone(profiles[id]!.options!)
    }
    const planStates = this.planStates?.() ?? {}
    for (const { id } of planList()) {
      const state = planStates[id]
      const connected = Boolean((state?.active || state?.connected) && state.models.length)
      configuredProviders[id] = connected
      keyStorage[id] = connected ? 'system' : 'none'
      const listed = providerModels[id] = connected ? state!.models.map(item => item.slug) : []
      const shown = listed.filter(model => !profiles[id]?.hidden?.includes(model) || values.provider === id && model === values.model)
      enabledModels[id] = shown.length ? shown : listed
      if (values.provider === id && state) {
        const profile = profiles[id]
        values.reasoningEffort = modelReasoning({ planStates }, id, values.model)
          .resolve(profile?.options?.[values.model]?.effort ?? profile?.reasoningEffort)
      }
    }
    const pluginHarnesses = this.pluginHarnesses?.() ?? []
    for (const harness of pluginHarnesses) {
      const pid = pluginProviderId(harness.id)
      const active = Boolean(harness.enabled && harness.models.length)
      configuredProviders[pid] = active
      keyStorage[pid] = active ? 'system' : 'none'
      const hListed = providerModels[pid] = harness.models.map(m => m.slug)
      const hShown = hListed.filter(model => !profiles[pid]?.hidden?.includes(model) || values.provider === pid && model === values.model)
      enabledModels[pid] = hShown.length ? hShown : hListed
      if (profiles[pid]?.options) modelOptions[pid] = structuredClone(profiles[pid]!.options!)
    }
    const activePluginHarness = isPluginProviderId(values.provider)
      ? pluginHarnesses.find(h => pluginProviderId(h.id) === values.provider) : undefined
    return {
      ...values,
      planStates,
      ...(pluginHarnesses.length ? { pluginHarnesses } : {}),
      customProviders: this.stored.customProviders.map(item => ({ ...item })),
      configuredProviders,
      keyStorage,
      providerModels,
      providerEfforts,
      enabledModels,
      modelOptions,
      dataDir: this.dataDir,
      credentialStorage: keyStorage[values.provider] ?? 'none',
      hasKey: isPlan(values.provider) ? Boolean(configuredProviders[values.provider])
        : activePluginHarness ? Boolean(activePluginHarness.enabled && activePluginHarness.models.length)
        : Boolean(this.credential()),
    }
  }

  credential(id?: ProviderId) {
    return this.keys.get(id ?? this.stored.provider)?.key ?? ''
  }

  /** Every usable key, for the process that sends the requests. */
  credentials(): Record<string, string> {
    return Object.fromEntries([...this.keys].map(([id, entry]) => [id, entry.key]))
  }

  modelFor(id: ProviderId) {
    return this.stored.profiles[id]?.model ?? resolveProviderInfo(id, this.stored.customProviders, this.pluginHarnesses?.())?.model ?? ''
  }

  save(patch: SettingsPatch) {
    if ((patch.expectedProvider !== undefined && patch.expectedProvider !== this.stored.provider) ||
      (patch.apiKey !== undefined && patch.provider !== undefined && patch.provider !== this.stored.provider)) {
      throw Error('Provider changed')
    }
    const next = structuredClone(this.stored)
    const keyUpdates = new Map<ProviderId, { key: string; storage: CredentialStorage } | null>()
    const pluginHarnesses = this.pluginHarnesses?.() ?? []
    const planStates = this.planStates?.() ?? {}
    const connected = (id: ProviderId) => isPlan(id) ? Boolean(planStates[id]?.models.length)
      : isPluginProviderId(id) ? pluginHarnesses.some(item => pluginProviderId(item.id) === id && item.enabled && item.models.length > 0)
      : isCustomProviderId(id)
      ? next.customProviders.some(item => item.id === id)
      : Boolean((keyUpdates.has(id) ? keyUpdates.get(id) : this.keys.get(id))?.key)
    /** Seal a key into its profile. The plain key is only kept in memory. */
    const setKey = (id: ProviderId, profile: Profile, raw: string) => {
      const key = raw.trim()
      if (!validKey(id, key)) throw Error('Invalid API key')
      delete profile.encryptedKey
      const sealed = encryptKey(key)
      if (sealed.encryptedKey) profile.encryptedKey = sealed.encryptedKey
      keyUpdates.set(id, { key, storage: sealed.storage })
    }
    /** The first provider that works becomes the default. A working default never changes by itself. */
    const adopt = (id: ProviderId) => {
      if (patch.provider !== undefined || connected(next.provider) || !connected(id)) return
      next.provider = id
      next.model = next.profiles[id]!.model
    }

    if (patch.deleteCustomProvider !== undefined) {
      const targetId = patch.deleteCustomProvider
      if (!isCustomProviderId(targetId)) throw Error('Invalid custom provider')
      const idx = next.customProviders.findIndex(item => item.id === targetId)
      if (idx < 0) throw Error('Custom provider not found')
      next.customProviders.splice(idx, 1)
      delete next.profiles[targetId]
      keyUpdates.set(targetId, null)
      if (next.provider === targetId) {
        next.provider = official
        next.model = next.profiles[official]?.model ?? providers[official].model
        next.reasoningEffort = next.profiles[official]?.reasoningEffort ?? 'off'
      }
    }

    if (patch.upsertCustomProvider !== undefined) {
      const input = patch.upsertCustomProvider
      const existing = input.id ? next.customProviders.find(item => item.id === input.id) : undefined
      if (input.id && !existing) throw Error('Custom provider not found')
      if (!existing && next.customProviders.length >= MAX_CUSTOM_PROVIDERS) {
        throw Error('Too many custom providers')
      }
      const record = sanitizeCustomProvider(input, existing?.id)
      const baseUrlChanged = Boolean(existing && existing.baseUrl !== record.baseUrl)
      if (existing) {
        const idx = next.customProviders.findIndex(item => item.id === existing.id)
        next.customProviders[idx] = record
      } else {
        next.customProviders.push(record)
      }
      const prevProfile = next.profiles[record.id]
      const models = input.models !== undefined ? sanitizeModelList(record.id, input.models) : prevProfile?.models
      const nextProfile: Profile = {
        ...prevProfile,
        model: record.model,
        ...(models !== undefined ? { models } : {}),
      }
      if (baseUrlChanged || existing?.protocol !== record.protocol || input.apiKey !== undefined || input.effortCatalog !== undefined) {
        nextProfile.effortCatalog = catalogFor(models, input.effortCatalog)
      }
      if (input.enabled !== undefined) setOffered(record.id, nextProfile, input.enabled)
      if (typeof input.apiKey === 'string') {
        setKey(record.id, nextProfile, input.apiKey)
      } else if (baseUrlChanged) {
        // Never silently reuse a saved key against a modified endpoint URL.
        delete nextProfile.encryptedKey
        keyUpdates.set(record.id, null)
      }
      next.profiles[record.id] = nextProfile
      if (patch.activateCustomProvider || next.provider === record.id) {
        next.provider = record.id
        next.model = nextProfile.model
        next.reasoningEffort = 'off'
      }
      adopt(record.id)
    }

    if (patch.updateProvider !== undefined) {
      const { id, apiKey, models, enabled, options } = patch.updateProvider
      if (!isProvider(id, next.customProviders, pluginHarnesses)) throw Error('Invalid provider')
      const profile: Profile = { ...next.profiles[id], model: this.modelFor(id) }
      next.profiles[id] = profile
      if (models !== undefined) profile.models = sanitizeModelList(id, models)
      if (patch.updateProvider.effortCatalog !== undefined || apiKey !== undefined) {
        profile.effortCatalog = catalogFor(profile.models, patch.updateProvider.effortCatalog)
      }
      if (enabled !== undefined) setOffered(id, profile, enabled)
      if (options !== undefined) {
        const current = id === next.provider ? next.model : undefined
        const before = current && profile.options?.[current]?.effort
        profile.options = sanitizeOptions(id, { ...profile.options, ...options })
        // The provider's strength is a copy of the default model's own. Without the original, the copy goes as well.
        if (before && !profile.options?.[current]?.effort) delete profile.reasoningEffort
      }
      if ((isPlan(id) || isPluginProviderId(id)) && profile.enabled) {
        const { enabled: offered, hidden = [] } = profile
        const listed = (isPlan(id) ? planStates[id]?.models : pluginHarnesses.find(h => pluginProviderId(h.id) === id)?.models)
          ?.map(item => item.slug) ?? []
        // Another account may list the models that are missing here.
        profile.hidden = [...hidden.filter(model => !listed.includes(model)), ...listed.filter(model => !offered.includes(model))]
        delete profile.enabled
      }
      if (typeof apiKey === 'string') setKey(id, profile, apiKey)
      if (next.provider === id) next.model = profile.model
      adopt(id)
    }

    if (patch.apiKey !== undefined && next.profiles[next.provider]) delete next.profiles[next.provider]!.effortCatalog
    apply(next, patch, planStates, pluginHarnesses)

    if (typeof patch.defaultWorkspace === 'string') {
      const folder = patch.defaultWorkspace.trim()
      if (folder) {
        const normalized = resolve(folder)
        const real = realpathSync.native(normalized)
        const samePath = process.platform === 'win32' ? real.toLowerCase() === normalized.toLowerCase() : real === normalized
        if (!statSync(real).isDirectory() || !samePath) throw Error('请选择有效的物理目录。')
        next.defaultWorkspace = real
      } else {
        next.defaultWorkspace = ''
      }
    }

    if (typeof patch.apiKey === 'string') {
      setKey(next.provider, next.profiles[next.provider]!, patch.apiKey)
    }

    // Ensure active provider is always valid (and never points to a deleted built-in/custom/plugin entry).
    if (!isProvider(next.provider, next.customProviders, pluginHarnesses)) {
      next.provider = official
      next.model = next.profiles[official]?.model ?? providers[official].model
    }

    const disk = { ...next, profiles: { ...Object.fromEntries(this.dormant), ...next.profiles } }
    writeFileSync(this.file + '.tmp', JSON.stringify(disk, null, 2), { mode: 0o600, flush: true })
    renameSync(this.file + '.tmp', this.file)
    for (const [id, entry] of keyUpdates) {
      if (entry === null || !entry.key) this.keys.delete(id)
      else this.keys.set(id, entry)
    }
    this.stored = next
    return this.publicSettings()
  }
}
