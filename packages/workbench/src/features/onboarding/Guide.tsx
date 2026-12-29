import type { DispatchMode, PublicBotRecord } from '@cete/contracts/types.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { shortcutKeys } from '../../components/ui/shortcuts.ts'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'

const examples = [
  ['chat', 'users', '一起讨论', '听听不同看法', '我们想做一个让人愿意每天打开的工具。大家各提一个想法，再选出最值得试的那个。'],
  ['parallel', 'layers', '分头开工', '同时处理两件事', '准备一次产品发布，第一位起草发布文案，第二位列出上线前的检查清单。'],
  ['review', 'check', '交给同伴验收', '一位执行，一位把关', '检查项目里的错误提示，改善最难理解的一条，保持原有行为并补上测试。'],
  ['sequence', 'relay', '接力完成', '前一位完成后再交接', '第一位整理用户访谈提纲，第二位根据提纲写一封访谈邀请。'],
] as const

function RoomExamples({ members, fill }: {
  members: PublicBotRecord[]
  fill?: (text: string, mode: DispatchMode) => void
}) {
  const [first, second] = members
  if (!first || !second) return null
  const draft = (mode: DispatchMode, text: string) => {
    if (mode === 'chat') return t(text)
    const task = mode === 'review' && first.mode === 'chat' ? '写一份周报，列出进展、风险和下周计划。' : text
    return '@' + first.name + ' @' + second.name + ' ' + t(task)
  }
  return <div className="cete_starters" aria-label={t("协作示例")}>
    {examples.map(([mode, icon, label, hint, text]) =>
      <button type="button" className="cete_starter" data-mode={mode} key={mode} disabled={!fill}
        onClick={() => fill?.(draft(mode, text), mode)}>
        <span className="cete_guide_icon"><Icon name={icon} size={17} /></span>
        <span><b>{t(label)}</b><small>{t(hint)}</small></span>
        <Icon name="cornerDownRight" size={14} />
      </button>)}
    <small>{fill ? t("点选填入草稿，确认后再发送") : t("已有草稿或任务，稍后再试")}</small>
  </div>
}

export function Guide({ bot, members, fill, actions, room, selectRoom }: {
  bot: PublicBotRecord | null
  room?: PublicBotRecord
  selectRoom: (id: string) => void
  members: PublicBotRecord[]
  fill?: (text: string, mode: DispatchMode) => void
  actions: Record<'team' | 'workspace' | 'memory' | 'skills' | 'tasks' | 'schedule' | 'host', () => void>
}) {
  const links = [
    ['host', 'layers', window.ceteDesktop ? '工作区工具' : 'DSH 子智能体', window.ceteDesktop ? '查看可用的文件、终端、网页与协作工具' : '检查当前智能体的委派工具'],
    ['team', 'users', '组建群聊', '请管家帮你搭配成员'],
    ['workspace', 'folder', '关联本地项目', '选择当前会话的工作目录'],
    ['tasks', 'check', '查看交付进度', '跟进任务、返工和验收'],
    ['memory', 'brain', '记住我的偏好', '为自己或群聊保存一条记忆'],
    ['skills', 'sparkle', '复用常用做法', '创建技能后，在对话中输入 / 调用'],
    ['schedule', 'clock', '定时执行', '安排周期任务，查看记录'],
  ] as const
  return <section className="cete_page" aria-label={t("使用指南")}>
    <PageHeader icon="book" title={t("使用指南")} />
    <div className="cete_scroll"><div className="cete_guide">
      {members.length >= 2 && bot && <>
        <h3>{avatarFor(bot, 22)}{bot.name}</h3>
        <RoomExamples members={members} fill={fill} />
      </>}
      {members.length < 2 && room && <button type="button" className="cete_starter cete_guide_room" onClick={() => selectRoom(room.id)}>
        {avatarFor(room, 33)}
        <span><b>{t("去群里试试协作")}</b><small>{room.name} · {t("讨论、分工与验收")}</small></span>
        <Icon name="arrowRight" size={15} />
      </button>}
      <h3>{t("常用操作")}</h3>
      <div className="cete_guide_grid">
        {links.map(([key, icon, label, hint]) => key === 'workspace' && !bot ? null :
          <button key={key} type="button" className="cete_starter" onClick={actions[key]}>
            <span className="cete_guide_icon"><Icon name={icon} size={17} /></span>
            <span><b>{t(label)}</b><small>{t(hint)}</small></span>
            <Icon name="chevronRight" size={14} />
          </button>)}
      </div>
      <h3>{t("快捷键")}</h3>
      <dl className="cete_guide_keys">
        <div><dt>{t("查找智能体、会话和历史消息")}</dt><dd><kbd>{shortcutKeys('find')}</kbd></dd></div>
        <div><dt>{t("新会话")}</dt><dd><kbd>{shortcutKeys('new')}</kbd></dd></div>
        <div><dt>{t("打开侧栏中的第 1 到 9 项")}</dt><dd><kbd>{shortcutKeys(1)}</kbd> – <kbd>9</kbd></dd></div>
        <div><dt>{t("设置")}</dt><dd><kbd>{shortcutKeys('settings')}</kbd></dd></div>
      </dl>
    </div></div>
  </section>
}
