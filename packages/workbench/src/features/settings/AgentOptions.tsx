import { Notice } from '../../components/ui/Notice.tsx'
import { settings, type SettingValues } from '@cete/contracts/settings.ts'
import { useState } from 'react'
import type { ConfigPageForm } from './ConfigPage.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { DesktopWorkspace } from './DesktopOptions.tsx'
import { RadioList, SettingGroup, TextSetting, Toggle } from './rows.tsx'
import { useConfigForm } from './useConfigForm.ts'
import type { DesktopState } from './useDesktopSettings.ts'

export function AgentOptions({ form, desktop }: { form?: ConfigPageForm; desktop?: DesktopState }) {
  if (!form) return <div className="cete_hint">{t("当前视图未挂载可写配置表单，请在 DSH 插件设置页中调整默认参数。")}</div>
  // Until the host answers, the defaults would look like the reader's own choices.
  if (!form.state.value && !form.state.writable) return <div className="cete_hint" role="status">{t("加载中...")}</div>
  return <Options form={form} desktop={desktop} />
}

function Options({ form, desktop }: { form: ConfigPageForm; desktop?: DesktopState }) {
  const { read, save, saveAll, saving, readOnly } = useConfigForm(form)
  const policy = read('memoryWritePolicy')
  const background = read('backgroundModelMode')
  const stopped = background === 'off'
  const locked = readOnly || saving
  const atlas = read('memoryAtlas')
  // With the background model off, quoting would leave Chinese DMs without any recall, so both stop and resume together.
  const [held, setHeld] = useState(false)
  const quoting = policy === 'learn' && (atlas || (stopped && held))
  const setBackground = async (on: boolean) => {
    const values: Partial<SettingValues> = { backgroundModelMode: on ? 'follow_bot' : 'off', ...(on ? held && { memoryAtlas: true } : atlas && { memoryAtlas: false }) }
    if (await saveAll(values)) setHeld(!on && atlas)
  }
  // Settings outside the three common choices keep their own wording and stay visible.
  const [more, setMore] = useState(policy === 'auto' || (policy === 'learn' && !atlas) || stopped)
  const choose = (next: SettingValues['memoryWritePolicy']) => {
    setHeld(false)
    void saveAll({
      memoryWritePolicy: next,
      // Quoting needs automatic saving and the background model. Another choice returns to ordinary recall.
      ...(next === 'learn' ? { memoryAtlas: true, ...(stopped && { backgroundModelMode: 'follow_bot' }) } : atlas && { memoryAtlas: false }),
    })
  }
  const number = (key: 'defaultTimeoutSec' | 'maxHistoryMessages' | 'maxAttachmentMb', label: string, hint: string, unit: string) =>
    <TextSetting label={label} hint={hint} unit={unit} number={settings[key]} disabled={readOnly}
      value={String(read(key))} onSave={value => save(key, Number(value))} />
  return <>
    <SettingGroup title={t("工具与工作目录")} note={t("单个智能体可以在自己的设置里另外指定。")}>
      <Toggle label={t("允许智能体使用工具")} disabled={readOnly} value={read('enableAgentMode')}
        hint={desktop ? t("读写文件、运行命令和联网。哪些操作先问你，由执行权限决定。") : t("调用 DSH 的工具和文件，遵循会话的权限与审批设置。")}
        onChange={value => void save('enableAgentMode', value)} />
      {desktop && <DesktopWorkspace desktop={desktop} />}
    </SettingGroup>
    <SettingGroup title={t("怎么记住你说的话")}>
      <RadioList label={t("怎么记住你说的话")} value={policy} disabled={locked} onChange={choose} options={[
        { value: 'manual', label: t("我自己保存"), hint: t("不会自动记录。想留下什么，在消息下点「保存为记忆」。") },
        { value: 'suggest', label: t("先问我"), hint: t("发现值得记的内容时，让你确认。") },
        policy === 'learn' && !quoting
          ? { value: 'learn', label: t("自动记住（试用）"), hint: t("按原话记下短消息里的明确约定，拿不准时先问你。会增加模型用量。没有开启引用原话，可在高级选项里打开。") }
          : { value: 'learn', label: t("自动记住，并在中文私聊里引用原话（试用）"),
            hint: t("按原话记下短消息里的明确约定，拿不准时先问你。会增加模型用量。群里的约定，成员都能看到。") },
        ...(policy === 'auto' ? [{ value: 'auto' as const, label: t("自动保存整理后的内容"), hint: t("由模型整理后直接新增，不会先问你。建议定期到记忆页检查。") }] : []),
      ]} />
      {stopped && policy !== 'manual' && <div className="cete_set_block"><Notice tone="warning" actions={<button type="button" className="cete_btn cete_btn_sm" disabled={locked}
        onClick={() => void setBackground(true)}>{t("打开")}</button>}>
        {policy === 'suggest' ? t("后台学习模型已关闭，现在不会提出建议。") : t("后台学习模型已关闭，现在不会自动记住，也不会引用原话。")}
      </Notice></div>}
      {atlas && policy !== 'learn' && <div className="cete_set_block"><Notice tone="warning" actions={<button type="button" className="cete_btn cete_btn_sm" disabled={locked}
        onClick={() => void save('memoryAtlas', false)}>{t("关闭引用原话")}</button>}>
        {t("引用原话已打开，但它需要「自动记住」。现在中文私聊不会用到记忆。")}
      </Notice></div>}
      {quoting && !stopped && <Toggle label={t("聊天时顺带提醒今天的安排")} disabled={locked} value={read('memoryAtlasProactive')}
        hint={t("在聊天间隙提起。需要准时通知时，请用定时任务。")}
        onChange={value => void save('memoryAtlasProactive', value)} />}
      <details className="cete_set_more" open={more} onToggle={event => setMore(event.currentTarget.open)}>
        <summary><Icon name="chevronRight" size={14} />{t("高级选项")}</summary>
        {policy === 'learn' && !stopped && <Toggle label={t("在中文私聊里引用原话")} disabled={locked} value={atlas}
          hint={t("核对本会话里你说过的话，再回答。关闭后仍会自动记住，查找沿用原有方式。英文和群聊不受影响。")}
          onChange={value => void save('memoryAtlas', value)} />}
        <Toggle label={t("自动保存整理后的内容")} disabled={locked} value={policy === 'auto'}
          hint={t("由模型整理后直接新增，不会先问你。打开后会替换上面的选择，关闭后改为「先问我」。")}
          onChange={value => choose(value ? 'auto' : 'suggest')} />
        <Toggle label={t("语义召回")} value={read('semanticRecall')} disabled={locked}
          hint={quoting && !stopped ? t("中文私聊已经会引用原话，这项只影响英文和群聊。会增加模型用量。")
            : policy === 'suggest'
            ? t("后台模型会筛选记忆并核对时效。在建议模式下，还会检查当前短消息中的长期约定，需确认后生效。会增加模型用量，关闭后仍可按关键词查找。")
            : t("让后台模型筛选相关记忆并核对时效，会增加模型用量。关闭后仍可按关键词查找。")}
          onChange={value => void save('semanticRecall', value)} />
        {(stopped || background === 'follow_bot') && <Toggle label={t("后台学习模型")} disabled={locked} value={!stopped}
          hint={t("跟随智能体的模型，会额外使用模型额度。关闭后，自动记住、整理和语义召回都会暂停。")}
          onChange={value => void setBackground(value)} />}
      </details>
    </SettingGroup>
    <SettingGroup title={t("限制")}>
      {number('defaultTimeoutSec', t("无进展超时"), t("回复连续这么久没有新内容时停止，10 到 1800 秒。"), t("秒"))}
      {number('maxHistoryMessages', t("上下文条数上限"), t("每次请求最多携带的历史消息，4 到 200 条。"), t("条"))}
      {number('maxAttachmentMb', t("单个附件上限"), t("1 到 100 MiB。"), 'MiB')}
    </SettingGroup>
  </>
}
