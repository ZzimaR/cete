import { Notice } from '../../components/ui/Notice.tsx'
import type { SettingValues } from '@cete/contracts/settings.ts'
import { useState } from 'react'
import type { ConfigPageForm } from './ConfigPage.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { BackgroundModel } from '../models/ModelProviders.tsx'
import type { DesktopState } from './useDesktopSettings.ts'
import { RadioList, SettingGroup, Toggle } from './rows.tsx'
import { useConfigForm } from './useConfigForm.ts'

export function MemoryOptions({ form, desktop }: { form: ConfigPageForm; desktop?: DesktopState }) {
  const { read, save, saveAll, saving, readOnly } = useConfigForm(form)
  const policy = read('memoryWritePolicy')
  const background = read('backgroundModelMode')
  const stopped = background === 'off'
  // The model chosen on the models page is kept while learning is off.
  const resumed = read('backgroundModel') ? 'custom' : 'follow_bot'
  const locked = readOnly || saving
  const local = policy === 'local'
  const atlas = read('memoryAtlas')
  // Learning and its quoting option pause together. Local recall is independent.
  const [held, setHeld] = useState(false)
  const quoting = policy === 'learn' && (atlas || (stopped && held))
  const setBackground = async (on: boolean) => {
    if (local) return void save('backgroundModelMode', on ? resumed : 'off')
    const values: Partial<SettingValues> = { backgroundModelMode: on ? resumed : 'off', ...(on ? held && { memoryAtlas: true } : atlas && { memoryAtlas: false }) }
    if (await saveAll(values)) setHeld(!on && atlas)
  }
  // Settings outside the common choices keep their own wording and stay visible.
  const [more, setMore] = useState(policy === 'auto' || (policy === 'learn' && !atlas) || stopped && !local)
  const choose = (next: SettingValues['memoryWritePolicy']) => {
    setHeld(false)
    void saveAll({
      memoryWritePolicy: next,
      // Both direct chat policies read original statements. Only learning needs a background model.
      ...(next === 'local' ? { memoryAtlas: true } : next === 'learn' ? { memoryAtlas: true, ...(stopped && { backgroundModelMode: resumed }) } : atlas && { memoryAtlas: false }),
    })
  }
  return (
    <SettingGroup title={t("How to remember what you say")}>
      <RadioList label={t("How to remember what you say")} value={policy} disabled={locked} onChange={choose} options={[
        { value: 'local', label: t("Recall statements in this chat"), hint: t("Cete Coda can find what you said earlier in this direct chat. Say “Remember…” to save a separate note. It works on this device without a background model.") },
        { value: 'manual', label: t("I save things myself"), hint: t("Nothing is recorded automatically. To keep something, choose Save as memory under a message.") },
        { value: 'suggest', label: t("Ask me first"), hint: t("When something looks worth keeping, you decide.") },
        policy === 'learn' && !quoting
          ? { value: 'learn', label: t("Remember automatically (trial)"), hint: t("Saves clear agreements from short messages word for word and asks when unsure. Adds model usage. Quoting is off. You can turn it on under Advanced.") }
          : { value: 'learn', label: t("Learn from conversations with a model"),
            hint: t("Saves clear agreements from short messages word for word and asks when unsure. Adds model usage. Agreements made in a room are visible to its members.") },
        ...(policy === 'auto' ? [{ value: 'auto' as const, label: t("Save rewritten notes automatically"), hint: t("The model rewrites and adds notes without asking. Check the memory page from time to time.") }] : []),
      ]} />
      {stopped && !local && policy !== 'manual' && <div className="cete_set_block"><Notice tone="warning" actions={<button type="button" className="cete_btn cete_btn_sm" disabled={locked}
        onClick={() => void setBackground(true)}>{t("Open")}</button>}>
        {policy === 'suggest' ? t("The background learning model is off, so nothing is suggested.") : t("The background learning model is off, so nothing is remembered automatically or quoted.")}
      </Notice></div>}
      {atlas && !local && policy !== 'learn' && <div className="cete_set_block"><Notice tone="warning" actions={<button type="button" className="cete_btn cete_btn_sm" disabled={locked}
        onClick={() => void save('memoryAtlas', false)}>{t("Turn off quoting")}</button>}>
        {t("Quoting is on but needs Remember automatically. Direct chats are not using any memories.")}
      </Notice></div>}
      {(local || quoting && !stopped) && <Toggle label={t("Mention today's plans while chatting")} disabled={locked} value={read('memoryAtlasProactive')}
        hint={t("Comes up in a pause. For a reminder at a set time, use a schedule.")}
        onChange={value => void save('memoryAtlasProactive', value)} />}
      <details className="cete_set_more" open={more} onToggle={event => setMore(event.currentTarget.open)}>
        <summary><Icon name="chevronRight" size={14} />{t("memory::Advanced")}</summary>
        {policy === 'learn' && !stopped && <Toggle label={t("Quote my words in direct chats")} disabled={locked} value={atlas}
          hint={t("Checks what you said in this session before answering. When off, things are still remembered and looked up the usual way. Rooms are not affected.")}
          onChange={value => void save('memoryAtlas', value)} />}
        <Toggle label={t("Save rewritten notes automatically")} disabled={locked} value={policy === 'auto'}
          hint={t("The model rewrites and adds notes without asking. Turning this on replaces the choice above. Turning it off switches to Ask me first.")}
          onChange={value => choose(value ? 'auto' : 'suggest')} />
        <Toggle label={t("Semantic recall")} value={read('semanticRecall')} disabled={locked}
          hint={local || quoting && !stopped ? t("Direct chats already quote you. This adds model usage in rooms.")
            : policy === 'suggest'
            ? t("The background model checks relevance and freshness. In Suggest mode it also checks short messages for lasting agreements, which require your approval. This uses more model calls. Keyword recall still works when off.")
            : t("Use the background model to filter memories and check freshness. This adds model usage. Keyword search remains available when off.")}
          onChange={value => void save('semanticRecall', value)} />
        <Toggle label={t("Background learning model")} disabled={locked} value={!stopped}
          hint={t("Uses model quota for learning, consolidation and relevance checks. On-device saving works independently.")}
          onChange={value => void setBackground(value)} />
        {desktop?.settings && !stopped && <BackgroundModel settings={desktop.settings} form={form} />}
      </details>
    </SettingGroup>
  )
}
