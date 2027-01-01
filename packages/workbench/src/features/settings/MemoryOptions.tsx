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
  const learning = policy === 'learn'
  const [more, setMore] = useState(stopped && learning)

  const setBackground = (on: boolean) => {
    void save('backgroundModelMode', on ? resumed : 'off')
  }

  const choose = (next: SettingValues['memoryWritePolicy']) => {
    void saveAll({
      memoryWritePolicy: next,
      ...(next === 'learn' && stopped ? { backgroundModelMode: resumed } : {}),
    })
  }

  return (
    <SettingGroup title={t("How to remember what you say")}>
      <RadioList label={t("How to remember what you say")} value={policy} disabled={locked} onChange={choose} options={[
        { value: 'local', label: t("Recall statements in this chat"), hint: t("Cete Coda recalls what you said in direct chats locally without a background model. Say “Remember…” to save a note (rooms ask for confirmation).") },
        { value: 'manual', label: t("I save things myself"), hint: t("Nothing is recorded automatically. To keep something, choose Save as memory under a message.") },
        { value: 'learn', label: t("Learn from conversations with a model"),
          hint: t("Saves clear agreements word for word, extracts corrections and room choices for your approval, and checks for conflicts. Adds model usage.") },
      ]} />
      {stopped && learning && <div className="cete_set_block"><Notice tone="warning" actions={<button type="button" className="cete_btn cete_btn_sm" disabled={locked}
        onClick={() => setBackground(true)}>{t("Open")}</button>}>
        {t("The background learning model is off, so nothing is remembered automatically or quoted.")}
      </Notice></div>}
      {(local || (learning && !stopped)) && <Toggle label={t("Mention today's plans while chatting")} disabled={locked} value={read('memoryReminders')}
        hint={t("Comes up in a pause. For a reminder at a set time, use a schedule.")}
        onChange={value => void save('memoryReminders', value)} />}
      <details className="cete_set_more" open={more} onToggle={event => setMore(event.currentTarget.open)}>
        <summary><Icon name="chevronRight" size={14} />{t("memory::Advanced")}</summary>
        <Toggle label={t("Semantic recall")} value={read('semanticRecall')} disabled={locked}
          hint={local || (learning && !stopped)
            ? t("Direct chats already quote you via Coda. This adds model usage in rooms and background tasks.")
            : t("Use the background model to filter memories and check freshness. This adds model usage. Keyword search remains available when off.")}
          onChange={value => void save('semanticRecall', value)} />
        <Toggle label={t("Background learning model")} disabled={locked} value={!stopped}
          hint={t("Uses model quota for learning, consolidation and relevance checks. On-device saving works independently.")}
          onChange={value => setBackground(value)} />
        {desktop?.settings && !stopped && <BackgroundModel settings={desktop.settings} form={form} />}
      </details>
    </SettingGroup>
  )
}
