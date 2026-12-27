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
        onChange={value => void saveAll({ memoryWritePolicy: value, ...(atlas && value !== 'learn' && { memoryAtlas: false }) })} />
      {policy === 'learn' && (background === 'off' || background === 'follow_bot') &&
        <Toggle label={t("后台学习模型")} disabled={locked} value={background !== 'off'}
          hint={t("跟随智能体的模型，会额外使用模型额度。关闭后暂停自动学习和 Atlas。")}
          onChange={value => void saveAll({ backgroundModelMode: value ? 'follow_bot' : 'off', ...(!value && { memoryAtlas: false }) })} />}
      <Toggle label={t("按原话回忆（Atlas 试用）")} disabled={locked || (!ready && !atlas)} value={atlas}
        hint={policy !== 'learn' ? t("先选择「自动记住明确约定」，再开启试用。")
          : !ready ? t("先开启后台学习模型。")
          : t("在中文私聊中核对本会话已保存的原话。点开回复下的记忆可查看出处。英文和群聊沿用原有方式。")}
        onChange={value => void save('memoryAtlas', value)} />
      {atlas && ready && <Toggle label={t("聊天时顺带提醒")} disabled={locked} value={read('memoryAtlasProactive', false)}
        hint={t("在聊天间隙提起今天的安排。关闭后仍可主动询问。准时通知请使用定时任务。")}
        onChange={value => void save('memoryAtlasProactive', value)} />}
      <Toggle label={t("语义召回")} value={read('semanticRecall', false)} disabled={locked}
        hint={policy === 'suggest'
          ? t("后台模型会筛选记忆并核对时效。在建议模式下，还会检查当前短消息中的长期约定，需确认后生效。会增加模型用量，关闭后仍可按关键词查找。")
          : t("让后台模型筛选相关记忆并核对时效，会增加模型用量。关闭后仍可按关键词查找。")}
        onChange={value => void save('semanticRecall', value)} />
    </SettingGroup>
    <SettingGroup title={t("限制")}>
      {number('defaultTimeoutSec', 300, t("单轮超时"), t("一次回复最长等待时间，10 到 1800 秒。"), t("秒"), 10, 1800)}
      {number('maxHistoryMessages', 40, t("上下文条数上限"), t("每次请求最多携带的历史消息，4 到 200 条。"), t("条"), 4, 200)}
      {number('maxAttachmentMb', 25, t("单个附件上限"), t("1 到 100 MiB。"), 'MiB', 1, 100)}
    </SettingGroup>
  </>
}
