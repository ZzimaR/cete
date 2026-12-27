import { useState } from 'react'
import { ConfirmDialog } from '../ConfirmDialog.tsx'
import type { ConfigPageForm } from '../ConfigPage.tsx'
import { t } from '../i18n.ts'
import { DesktopWorkspace } from './DesktopOptions.tsx'
import { Choice, SettingGroup, TextSetting, Toggle } from './rows.tsx'
import { useConfigForm } from './useConfigForm.ts'
import type { DesktopState } from './useDesktopSettings.ts'

export function AgentOptions({ form, desktop }: { form?: ConfigPageForm; desktop?: DesktopState }) {
  const { read, save, saveAll, saving, readOnly, missing } = useConfigForm(form)
  if (missing) return <div className="cete_hint">{t("当前视图未挂载可写配置表单，请在 DSH 插件设置页中调整默认参数。")}</div>
  const policy = read<string>('memoryWritePolicy', 'suggest')
  const background = read<string>('backgroundModelMode', 'follow_bot')
  const ready = policy === 'learn' && background !== 'off'
  const locked = readOnly || saving
  const atlas = read<boolean>('memoryAtlas', false)
  const [confirming, setConfirming] = useState(false)
  // Atlas depends on both settings above it. Say so when changing one turns it off, and offer the way back.
  const [undo, setUndo] = useState<Record<string, unknown>>()
  const change = async (values: Record<string, unknown>, stopsAtlas: boolean) => {
    const previous = { memoryWritePolicy: policy, backgroundModelMode: background, memoryAtlas: true }
    setUndo(undefined)
    if (await saveAll({ ...values, ...(stopsAtlas && { memoryAtlas: false }) }) && stopsAtlas) setUndo(previous)
  }
  const number = (key: string, fallback: number, label: string, hint: string, unit: string, min: number, max: number) =>
    <TextSetting label={label} hint={hint} unit={unit} number={{ min, max }} disabled={readOnly}
      value={String(read(key, fallback))} onSave={value => save(key, Number(value))} />
  return <>
    <SettingGroup title={t("工具与工作目录")} note={t("单个智能体可以在自己的设置里另外指定。")}>
      <Toggle label={t("允许智能体使用工具")} disabled={readOnly} value={read('enableAgentMode', true)}
        hint={desktop ? t("读写工作目录里的文件。每次修改前仍会先问你。") : t("调用 DSH 的工具和文件，遵循会话的权限与审批设置。")}
        onChange={value => void save('enableAgentMode', value)} />
      {desktop && <DesktopWorkspace desktop={desktop} />}
    </SettingGroup>
    <SettingGroup title={t("记忆")}>
      <Choice label={t("保存记忆")} value={policy} disabled={locked} menu
        hint={policy === 'manual' ? t("只保存你主动添加的内容。可在消息下选择「保存为记忆」。")
          : policy === 'suggest' ? t("从对话中发现值得保留的内容时，先让你确认。")
          : policy === 'learn' ? t("后台模型会检查短消息，按原话保存到当前会话。群内约定对成员可见。存疑时先询问，会增加用量。")
          : t("允许自动新增记忆。建议定期在记忆页检查内容和使用范围。")}
        options={[['manual', t("仅手动保存")], ['suggest', t("先询问我")], ['learn', t("自动记住明确约定（试用）")], ['auto', t("自动保存新增记忆")]]}
        onChange={value => void change({ memoryWritePolicy: value }, atlas && value !== 'learn')} />
      {policy === 'learn' && (background === 'off' || background === 'follow_bot') &&
        <Toggle label={t("后台学习模型")} disabled={locked} value={background !== 'off'}
          hint={t("跟随智能体的模型，会额外使用模型额度。关闭后暂停自动学习和 Atlas。")}
          onChange={value => void change({ backgroundModelMode: value ? 'follow_bot' : 'off' }, atlas && !value)} />}
      {undo && !atlas && <div className="cete_set_row cete_set_undo" role="status">
        <span>{t("已同时关闭「按原话回忆」，它需要自动记住约定和后台学习模型。")}</span>
        <button type="button" className="cete_btn cete_btn_sm" disabled={locked}
          onClick={() => { setUndo(undefined); void saveAll(undo) }}>{t("恢复刚才的设置")}</button>
      </div>}
      <Toggle label={t("按原话回忆（Atlas 试用）")} disabled={locked} value={atlas}
        hint={!ready ? t("在中文私聊中引用你说过的原话，并给出出处。开启时会一并打开所需的自动记忆。")
          : t("在中文私聊中核对本会话已保存的原话。点开回复下的记忆可查看出处。英文和群聊沿用原有方式。")}
        onChange={value => {
          setUndo(undefined)
          if (value && !ready) setConfirming(true)
          else void save('memoryAtlas', value)
        }} />
      {atlas && ready && <Toggle label={t("聊天时顺带提醒")} disabled={locked} value={read('memoryAtlasProactive', false)}
        hint={t("在聊天间隙提起今天的安排。关闭后仍可主动询问。准时通知请使用定时任务。")}
        onChange={value => void save('memoryAtlasProactive', value)} />}
      <Toggle label={t("语义召回")} value={read('semanticRecall', false)} disabled={locked}
        hint={atlas && ready ? t("中文私聊已由「按原话回忆」处理，这项只影响英文和群聊。会增加模型用量。")
          : policy === 'suggest'
          ? t("后台模型会筛选记忆并核对时效。在建议模式下，还会检查当前短消息中的长期约定，需确认后生效。会增加模型用量，关闭后仍可按关键词查找。")
          : t("让后台模型筛选相关记忆并核对时效，会增加模型用量。关闭后仍可按关键词查找。")}
        onChange={value => void save('semanticRecall', value)} />
    </SettingGroup>
    {confirming && <ConfirmDialog danger={false} title={t("开启按原话回忆？")} confirmLabel={t("一起开启")}
      message={t("「保存记忆」会改为「自动记住明确约定」。后台模型会检查你的短消息，按原话自动保存，存疑时仍先问你。这会增加模型用量。")}
      onCancel={() => setConfirming(false)} onConfirm={() => {
        setConfirming(false)
        void saveAll({ memoryWritePolicy: 'learn', memoryAtlas: true, ...(background === 'off' && { backgroundModelMode: 'follow_bot' }) })
      }} />}
    <SettingGroup title={t("限制")}>
      {number('defaultTimeoutSec', 300, t("单轮超时"), t("一次回复最长等待时间，10 到 1800 秒。"), t("秒"), 10, 1800)}
      {number('maxHistoryMessages', 40, t("上下文条数上限"), t("每次请求最多携带的历史消息，4 到 200 条。"), t("条"), 4, 200)}
      {number('maxAttachmentMb', 25, t("单个附件上限"), t("1 到 100 MiB。"), 'MiB', 1, 100)}
    </SettingGroup>
  </>
}
