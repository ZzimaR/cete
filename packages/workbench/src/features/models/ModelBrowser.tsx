import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { official } from '@cete/contracts/providers.ts'
import type { QuotaSource } from '@cete/contracts/desktop.ts'
import type { AvailableModelInfo } from '@cete/contracts/types.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { closePopover, Popover } from '../../components/ui/Popover.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { t } from '../../i18n/index.ts'
import { updatePreferences, useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { EffortDial } from '../conversation/ComposerControls.tsx'
import { ReasoningWaves } from '../conversation/ReasoningWaves.tsx'
import { LONG_MODEL_LIST, matchesModel, modelName } from './modelLabels.ts'
import { PlanDetailPanel, PlanGlass, planSourceOf, readsPlans, usePlans, usePlanUsage } from './PlanUsage.tsx'
import { ProviderMark } from './ProviderMark.tsx'
import { DeepSeekBalance } from './ProviderUsage.tsx'

const STARRED = ' starred'
const keyOf = (item: AvailableModelInfo) => item.provider + '/' + item.id

export interface ModelChoice {
  busy: boolean
  /** The level a model would use, so every row shows what choosing it means. */
  levelOf: (item: AvailableModelInfo) => string | undefined
  /** Without a model, the agent follows the default. Without a level, the strength stays as it is. */
  choose: (item?: AvailableModelInfo, level?: string) => Promise<void>
}

/** Every model that can answer, with its provider on the left and its strength on the right. */
export function ModelBrowser({ models, current, followsDefault, fallback, fast, failed, choice, openSettings, settingsLabel }: {
  models: AvailableModelInfo[]
  /** The model in use, chosen here or by default. */
  current?: AvailableModelInfo
  followsDefault: boolean
  fallback?: AvailableModelInfo
  fast: boolean
  failed: boolean
  choice: ModelChoice
  openSettings: () => void
  settingsLabel: string
}) {
  const { starredModels } = useWorkbenchPreferences()
  const [query, setQuery] = useState('')
  const [source, setSource] = useState('')
  const [hoveredPlan, setHoveredPlan] = useState<QuotaSource>()
  const [planSide, setPlanSide] = useState<'right' | 'left' | 'inline'>('right')
  const hoverTimer = useRef(0)
  const columns = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const plans = usePlans()
  const codexRows = usePlanUsage(plans.includes('codex') ? 'codex' : undefined)
  const agRows = usePlanUsage(plans.includes('antigravity') ? 'antigravity' : undefined)
  const planRows = (quota: QuotaSource) => quota === 'codex' ? codexRows : agRows

  useEffect(() => () => clearTimeout(hoverTimer.current), [])
  const showPlan = (quota?: QuotaSource, now?: boolean) => {
    clearTimeout(hoverTimer.current)
    if (now) setHoveredPlan(quota)
    else hoverTimer.current = window.setTimeout(() => setHoveredPlan(quota), quota ? 200 : 140)
  }

  useLayoutEffect(() => {
    if (!hoveredPlan || !columns.current) return
    const rect = columns.current.getBoundingClientRect()
    const needed = 288
    if (window.innerWidth - rect.right >= needed) setPlanSide('right')
    else if (rect.left >= needed) setPlanSide('left')
    else setPlanSide('inline')
  }, [hoveredPlan])

  // Searching and switching providers must not resize the panel under the pointer.
  useLayoutEffect(() => {
    const node = list.current!
    // The column of providers scrolls too, but a short one is shown whole.
    const rail = Array.from(node.closest('.cete_model_columns')!.querySelector('.cete_model_rail')!.children, part => part.scrollHeight)
    node.style.height = Math.max(232, Math.min(Math.max(node.scrollHeight, rail.reduce((sum, height) => sum + height, -24)), 408)) + 'px'
  }, [])
  const providers = new Map(models.map(item => [item.provider, t(item.providerName)]))
  const starred = models.filter(item => starredModels.includes(keyOf(item)))
  const canStar = starred.length > 0 || models.length > LONG_MODEL_LIST
  const needle = query.trim()
  const shown = (source === STARRED ? starred : source ? models.filter(item => item.provider === source) : models)
    .filter(item => !needle || matchesModel(item, needle))
  const star = (item: AvailableModelInfo) => updatePreferences({ starredModels: starredModels.includes(keyOf(item))
    ? starredModels.filter(key => key !== keyOf(item)) : [...starredModels, keyOf(item)] })
  const title = (id: string) => <><ProviderMark id={id} name={providers.get(id)!} /><strong title={providers.get(id)}>{providers.get(id)}</strong></>

  const railItems = [
    { id: '', label: t("All"), title: t("All models"), lead: <Icon name="grid" size={17} />, quota: undefined as QuotaSource | undefined },
    ...(canStar ? [{ id: STARRED, label: t("Starred"), title: t("Starred"), lead: <Icon name="star" size={17} />, quota: undefined as QuotaSource | undefined }] : []),
    ...Array.from(providers, ([id, name]) => {
      const quota = readsPlans ? planSourceOf(id) : undefined
      const hasQuota = quota && plans.includes(quota)
      return {
        id,
        label: name,
        title: hasQuota ? undefined : name,
        quota: hasQuota ? quota : undefined,
        lead: hasQuota ? <PlanGlass source={quota} rows={planRows(quota)} /> : <ProviderMark id={id} name={name} />,
      }
    }),
  ]

  const selectSource = (next: string) => {
    setSource(next)
    list.current!.scrollTop = 0
  }

  return <>
    <div className="cete_model_columns" ref={columns}>
      <div className="cete_model_rail">
        <div className="cete_rail_tabs" role="radiogroup" aria-orientation="vertical" aria-label={t("Providers")}
          onKeyDown={event => {
            if (event.key === 'Escape' && hoveredPlan) {
              event.preventDefault()
              event.stopPropagation()
              showPlan(undefined, true)
              return
            }
            const buttons = Array.from(event.currentTarget.querySelectorAll('button')).filter(button => !button.disabled)
            const at = buttons.indexOf(event.target as HTMLButtonElement)
            const next = { ArrowLeft: at - 1, ArrowUp: at - 1, ArrowRight: at + 1, ArrowDown: at + 1, Home: 0, End: buttons.length - 1 }[event.key]
            if (at < 0 || next === undefined) return
            event.preventDefault()
            const button = buttons[(next + buttons.length) % buttons.length]!
            button.focus()
            button.click()
          }}>
          {railItems.map(item => {
            const on = item.id === source
            return <button key={item.id} type="button" className="cete_rail_tab" data-active={on} data-tab={item.id}
              data-plan={item.quota ? '' : undefined}
              role="radio" aria-checked={on}
              tabIndex={on || !railItems.some(other => other.id === source) ? 0 : -1}
              title={item.title}
              aria-label={item.label}
              onClick={() => selectSource(item.id)}
              onMouseEnter={item.quota ? () => showPlan(item.quota) : undefined}
              onMouseLeave={item.quota ? () => showPlan() : undefined}
              onFocus={item.quota ? () => showPlan(item.quota, true) : undefined}
              onBlur={item.quota ? () => showPlan(undefined, true) : undefined}>
              {item.lead}
              <span className="cete_sr_only">{item.label}</span>
            </button>
          })}
        </div>
        <button type="button" className="cete_icon_btn" data-aside="" title={settingsLabel} aria-label={settingsLabel} onClick={openSettings}>
          <Icon name="settings" size={16} /></button>
      </div>
      <div className="cete_model_main">
        <label className="cete_model_search">
          <Icon name="search" size={15} />
          <input type="search" value={query} aria-label={t("Search models")} placeholder={t("Search models")} spellCheck={false}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || choice.busy) return
              const first = shown.find(item => item.available)
              if (event.key === 'Enter' && needle && first) { event.preventDefault(); void choice.choose(first) }
              if (event.key === 'ArrowDown') {
                const option = list.current?.querySelector<HTMLButtonElement>('.cete_model_option:enabled')
                if (option) { event.preventDefault(); option.focus() }
              }
            }} />
        </label>
        <div className="cete_model_list" data-glide="" ref={list}>
          {!source && !needle && fallback && <div className="cete_menu_row cete_model_row" data-on={followsDefault || undefined}>
            <button type="button" className="cete_model_option" aria-pressed={followsDefault} aria-label={t("Use the default")}
              disabled={choice.busy} onClick={() => void choice.choose()}>
              <i>{followsDefault && <Icon name="check" size={15} strokeWidth={2.2} />}</i>
              <span>{t("Use the default")}</span><small>{modelName(fallback)}</small>
            </button>
          </div>}
          {Array.from(Map.groupBy(shown, item => item.provider), ([id, items]) =>
            <div className="cete_model_group" key={id} role="group" aria-label={providers.get(id)}>
              <header>{title(id)}{id === official && items.some(item => item.available) && <DeepSeekBalance />}</header>
              {items.map(item => <ModelRow key={item.id} item={item} on={!followsDefault && item === current}
                fast={fast && item === current && Boolean(item.fast)} choice={choice} used={item === current} standard={item === fallback}
                starred={canStar ? starredModels.includes(keyOf(item)) : undefined} star={() => star(item)} />)}
            </div>)}
          {!shown.length && <Empty fill>{source === STARRED && !needle ? t("Star a model on its right to keep it here.") : t("No matching models")}</Empty>}
        </div>
      </div>
      {hoveredPlan && <PlanDetailPanel source={hoveredPlan} rows={planRows(hoveredPlan)} side={planSide}
        onEnter={() => showPlan(hoveredPlan, true)} onLeave={() => showPlan()} />}
    </div>
    {failed && <Notice tone="error">{t("Settings not saved")}</Notice>}
  </>
}

/** A press chooses the model, or its strength on the right. */
function ModelRow({ item, on, used, standard, fast, starred, star, choice }: {
  item: AvailableModelInfo; on: boolean; used: boolean; standard: boolean; fast: boolean; choice: ModelChoice
  /** Undefined while the list is too short for stars. */
  starred?: boolean; star: () => void
}) {
  const name = modelName(item)
  return <div className="cete_menu_row cete_model_row" data-on={on || undefined}>
    <button type="button" className="cete_model_option" aria-pressed={on} aria-label={name} data-scroll-target={on || undefined}
      title={item.description ?? (item.id === name ? undefined : item.id)} disabled={choice.busy || !item.available} onClick={() => void choice.choose(item)}>
      <i>{on && <Icon name="check" size={15} strokeWidth={2.2} />}</i>
      <span>{name}</span>
      {fast && <Icon name="bolt" size={14} className="cete_fast_mark" />}
      {standard && <small>{t("Default")}</small>}
      {!item.available && <small>{t("No credentials")}</small>}
    </button>
    {starred !== undefined && <button type="button" className="cete_model_star" data-aside="" aria-pressed={starred} onClick={star}
      aria-label={t("Star {name}", { name })} title={starred ? t("Remove star") : t("Star")}><Icon name="star" size={15} /></button>}
    {item.available && <ModelLevel item={item} name={name} used={used} choice={choice} />}
  </div>
}

/** Opens the dial for one model. Keep the button held and move sideways to set the strength in one go. A model that is not in use is chosen together with it. */
export function ModelLevel({ item, name, used, choice }: { item: AvailableModelInfo; name: string; used: boolean; choice: ModelChoice }) {
  const id = useId()
  const [preview, setPreview] = useState<number>()
  const drag = useRef<{ pointer: number; x: number; moved: boolean }>(undefined)
  const levels = item.reasoning?.efforts ?? []
  const saved = levels.findIndex(level => level.id === choice.levelOf(item))
  const last = levels.length - 1
  const level = levels[Math.min(last, Math.round(preview ?? saved))]
  if (!level) return null
  const select = async (wanted: string) => {
    await choice.choose(item, wanted)
    closePopover(id)
  }
  const end = () => { drag.current = undefined; setPreview(undefined) }
  return <>
    <button type="button" className="cete_model_level" data-aside="" data-on={used || undefined} disabled={choice.busy}
      popoverTarget={id} aria-haspopup="dialog" title={t("Change the reasoning effort")} aria-label={t("Reasoning effort of {name}: {level}", { name, level: level.name })}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return
        document.getElementById(id)?.togglePopover()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { pointer: event.pointerId, x: event.clientX, moved: false }
      }}
      onPointerMove={event => {
        const from = drag.current
        const rail = document.getElementById(id)?.querySelector('.cete_effort_rail')
        if (from?.pointer !== event.pointerId || !rail) return
        const distance = event.clientX - from.x
        if (!from.moved && Math.abs(distance) < 4) return
        from.moved = true
        // The handle moves as far as the pointer does.
        setPreview(Math.max(0, Math.min(last, saved + last * distance / rail.clientWidth)))
      }}
      onPointerUp={event => {
        const from = drag.current
        if (from?.pointer !== event.pointerId) return
        const next = Math.round(preview ?? saved)
        if (!from.moved || next === saved) return end()
        drag.current = undefined
        // Keep showing the chosen level while it is saved.
        setPreview(next)
        void select(levels[next]!.id).finally(() => setPreview(undefined))
      }}
      onPointerCancel={end}
      // The press has opened or closed the dial already. Only the keyboard still has to.
      onClick={event => { if (event.detail) event.preventDefault() }}>
      <ReasoningWaves level={level.id} levels={levels.map(option => option.id)} />
      <span>{level.name}</span>
    </button>
    <Popover id={id} align="end" className="cete_model_menu cete_effort_menu" label={t("Reasoning effort of {name}: {level}", { name, level: level.name })}
      onChange={open => { if (!open) end() }}>
      {() => <EffortDial busy={choice.busy} held={drag.current?.moved} preview={preview} setPreview={setPreview} close={() => closePopover(id)}
        config={{ options: levels, selected: levels[saved]!.id, inherited: !used, select }} />}
    </Popover>
  </>
}
