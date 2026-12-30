import { useId, useLayoutEffect, useRef, useState } from 'react'
import { official } from '@cete/contracts/providers.ts'
import type { AvailableModelInfo } from '@cete/contracts/types.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { closePopover, Popover } from '../../components/ui/Popover.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { t } from '../../i18n/index.ts'
import { updatePreferences, useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { EffortDial } from '../conversation/ComposerControls.tsx'
import { ReasoningWaves } from '../conversation/ReasoningWaves.tsx'
import { LONG_MODEL_LIST, matchesModel, modelName } from './modelLabels.ts'
import { PlanGauges } from './PlanUsage.tsx'
import { ProviderMark } from './ProviderMark.tsx'
import { DeepSeekBalance, PlanInUse } from './ProviderUsage.tsx'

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
  const list = useRef<HTMLDivElement>(null)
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
  return <>
    <div className="cete_model_columns">
      <div className="cete_model_rail">
        <Tabs label={t("服务商")} kind="choice" look="rail" value={source} onChange={next => { setSource(next); list.current!.scrollTop = 0 }} items={[
          { id: '', label: t("全部"), title: t("全部模型"), lead: <Icon name="grid" size={17} /> },
          ...(canStar ? [{ id: STARRED, label: t("已收藏"), title: t("已收藏"), lead: <Icon name="star" size={17} /> }] : []),
          ...Array.from(providers, ([id, name]) => ({ id, label: name, title: name, lead: <ProviderMark id={id} name={name} /> })),
        ]} />
        <PlanGauges />
        <button type="button" className="cete_icon_btn" data-aside="" title={settingsLabel} aria-label={settingsLabel} onClick={openSettings}>
          <Icon name="settings" size={16} /></button>
      </div>
      <div className="cete_model_main">
        <label className="cete_model_search">
          <Icon name="search" size={15} />
          <input type="search" value={query} aria-label={t("搜索模型")} placeholder={t("搜索模型")} spellCheck={false}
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
            <button type="button" className="cete_model_option" aria-pressed={followsDefault} aria-label={t("跟随默认")}
              disabled={choice.busy} onClick={() => void choice.choose()}>
              <i>{followsDefault && <Icon name="check" size={15} strokeWidth={2.2} />}</i>
              <span>{t("跟随默认")}</span><small>{modelName(fallback)}</small>
            </button>
          </div>}
          {Array.from(Map.groupBy(shown, item => item.provider), ([id, items]) =>
            <div className="cete_model_group" key={id} role="group" aria-label={providers.get(id)}>
              <header>{title(id)}{id === official && items.some(item => item.available) && <DeepSeekBalance />}</header>
              {items.map(item => <ModelRow key={item.id} item={item} on={!followsDefault && item === current}
                fast={fast && item === current && Boolean(item.fast)} choice={choice} used={item === current} standard={item === fallback}
                starred={canStar ? starredModels.includes(keyOf(item)) : undefined} star={() => star(item)} />)}
            </div>)}
          {!shown.length && <Empty fill>{source === STARRED && !needle ? t("点模型右侧的星标，常用的模型就会出现在这里。") : t("没有匹配的模型")}</Empty>}
        </div>
      </div>
    </div>
    {current?.provider === 'chatgpt' && <PlanInUse />}
    {failed && <Notice tone="error">{t("设置未保存")}</Notice>}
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
      {standard && <small>{t("默认")}</small>}
      {!item.available && <small>{t("未配置凭据")}</small>}
    </button>
    {starred !== undefined && <button type="button" className="cete_model_star" data-aside="" aria-pressed={starred} onClick={star}
      aria-label={t("收藏 {name}", { name })} title={starred ? t("取消收藏") : t("收藏")}><Icon name="star" size={15} /></button>}
    {item.available && <ModelLevel item={item} name={name} used={used} choice={choice} />}
  </div>
}

/** Opens the dial for one model. Keep the button held and move sideways to set the strength in one go. A model that is not in use is chosen together with it. */
function ModelLevel({ item, name, used, choice }: { item: AvailableModelInfo; name: string; used: boolean; choice: ModelChoice }) {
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
      popoverTarget={id} aria-haspopup="dialog" title={t("调整推理强度")} aria-label={t("{name} 的推理强度：{level}", { name, level: level.name })}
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
    <Popover id={id} align="end" className="cete_model_menu cete_effort_menu" label={t("{name} 的推理强度：{level}", { name, level: level.name })}
      onChange={open => { if (!open) end() }}>
      {() => <EffortDial busy={choice.busy} held={drag.current?.moved} preview={preview} setPreview={setPreview} close={() => closePopover(id)}
        config={{ options: levels, selected: levels[saved]!.id, inherited: !used, select }} />}
    </Popover>
  </>
}
