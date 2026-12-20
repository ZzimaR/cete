import { extractExplicitRoomMentions, isDirectAssignment, suggestReview } from '../../shared/mentions.ts'
import { MemberChip } from '../markdown.tsx'
import { localize, t } from '../i18n.ts'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DispatchMode, PublicBotRecord, SkillRecord } from '../../shared/types.ts'
import { Icon } from '../icons.tsx'
import { avatarFor, type Conversation } from './display.tsx'

const DISPATCH_OPTIONS = localize([
  { mode: 'parallel', icon: 'layers', label: '后台并行', hint: '@ 多位成员，同时开工' },
  { mode: 'sequence', icon: 'arrowRight', label: '后台接力', hint: '开头依次 @ 成员，前一位成功后交接' },
  { mode: 'review', icon: 'check', label: '交付验收', hint: '先 @ 执行人，再 @ 只读验收人' },
  { mode: 'coordinator', icon: 'sparkle', label: '本次由总管带队', hint: '首位群成员分工并在群里汇总' },
] as const)

export interface Arrangement {
  mode: DispatchMode
  limit?: number
  original?: { before: string; after: string }
}

interface Props {
  arrangement: Arrangement
  setArrangement: (value: Arrangement) => void
  selectedName: string
  selectedId: string
  roomMembers: PublicBotRecord[]
  selectedBot: PublicBotRecord
  skills: SkillRecord[]
  selectedSkillIds: string[]
  setSelectedSkillIds: React.Dispatch<React.SetStateAction<string[]>>
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  selectedIdRef: React.RefObject<string>
  conversation: Pick<Conversation,
    'composerText' | 'setComposerText' | 'pendingAtts' | 'setPendingAtts' | 'uploading' | 'uploadFiles' | 'sending' | 'handleSend'>
}

export function MessageComposer({
  arrangement, setArrangement, selectedName, selectedId, roomMembers, selectedBot, skills, selectedSkillIds,
  setSelectedSkillIds, textareaRef, selectedIdRef, conversation,
}: Props) {
  const { composerText, setComposerText, pendingAtts, setPendingAtts, uploading, uploadFiles, sending, handleSend } = conversation
  const [dragging, setDragging] = useState(false)
  const [mentionIdx, setMentionIdx] = useState(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [toolsOpen, setToolsOpen] = useState<'tools' | 'dispatch' | null>(null)
  const { mode: dispatchMode, limit: reviewReworks = 1 } = arrangement
  const [showReviewTip, setShowReviewTip] = useState(() => {
    try { return !localStorage.getItem('cete:review-tip') } catch { return true }
  })
  useEffect(() => { setToolsOpen(null) }, [selectedId])
  // Autosize composer.
  useLayoutEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    const resize = () => {
      ta.style.height = 'auto'
      const next = ta.scrollHeight + 1
      ta.style.height = Math.min(next, 220) + 'px'
      ta.style.overflowY = next > 220 ? 'auto' : 'hidden'
    }
    resize()
    let width = ta.clientWidth
    const observer = new ResizeObserver(() => {
      if (ta.clientWidth === width) return
      width = ta.clientWidth
      resize()
    })
    observer.observe(ta)
    return () => observer.disconnect()
  }, [composerText, selectedId])

  // @mention autocomplete (rooms only) & /skill autocomplete (any conversation)
  const mentionMatch = selectedBot?.kind === 'room' ? /(^|\s)@([^\s@]*)$/.exec(composerText) : null
  const mentionOptions = mentionMatch
    ? roomMembers.filter(m => m.name.toLowerCase().startsWith((mentionMatch[2] ?? '').toLowerCase()))
    : []
  const applyMention = (name: string) => {
    setComposerText(prev => prev.replace(/(^|\s)@([^\s@]*)$/, `$1@${name} `))
    setMentionIdx(0)
    textareaRef.current?.focus()
  }

  const slashMatch = !mentionOptions.length ? /(?:^|\s)\/([^\s]*)$/.exec(composerText) : null
  const slashOptions = slashMatch
    ? skills.filter(s =>
        !selectedSkillIds.includes(s.id)
        && (s.name.toLowerCase().includes((slashMatch[1] ?? '').toLowerCase())
          || (s.tags ?? []).some(t => t.toLowerCase().includes((slashMatch[1] ?? '').toLowerCase()))),
      )
    : []
  const applySlashSkill = (skill: SkillRecord) => {
    setSelectedSkillIds(prev => prev.includes(skill.id) ? prev : [...prev, skill.id])
    setComposerText(prev => prev.replace(/(?:^|\s)\/([^\s]*)$/, '').trimStart())
    setMentionIdx(0)
    textareaRef.current?.focus()
  }
  const suggestion = selectedBot.kind === 'room' && dispatchMode === 'chat' && composerText.trimStart().startsWith('@')
    ? suggestReview(composerText, roomMembers) : undefined
  const dispatchOption = DISPATCH_OPTIONS.find(option => option.mode === dispatchMode)
  const insertShortcut = (shortcut: string) => {
    setComposerText(text => text.trimEnd() ? text.trimEnd() + ' ' + shortcut : shortcut)
    setMentionIdx(0)
    textareaRef.current?.focus()
  }
  const mentions = selectedBot.kind === 'room' && composerText.trimStart().startsWith('@')
    ? extractExplicitRoomMentions(composerText, roomMembers) : []
  const first = roomMembers[0]
  const second = roomMembers[1]
  const direct = isDirectAssignment(composerText, mentions, true)
  const parallel = sending && direct && dispatchMode === 'parallel'
  const worker = mentions[0]
  const body = worker ? composerText.trimStart().slice(worker.name.length + 1).replace(/^[\s,，]+/, '') : ''
  const partner = dispatchMode === 'chat' && !sending && direct && mentions.length === 1 && worker &&
    !selectedSkillIds.length && !body.includes('@') && body.trim().length >= 4
    ? roomMembers.find(member => member.id !== worker.id) : undefined
  const selectReview = (text: string, limit: number) => {
    setArrangement({ mode: 'review', limit, original: { before: composerText, after: text } })
    setComposerText(text)
    textareaRef.current?.focus()
  }
  const sendComposer = async (mode = dispatchMode) => {
    const skillsToSend = selectedSkillIds.length > 0 ? [...selectedSkillIds] : undefined
    if (await handleSend(undefined, skillsToSend, mode, mode === 'review' ? reviewReworks : undefined)) {
      setArrangement({ mode: 'chat' })
      if (skillsToSend && selectedIdRef.current === selectedId) setSelectedSkillIds([])
    }
  }

  const showMention = mentionOptions.length > 0
  const showSlash = !showMention && slashOptions.length > 0

  return (
    <div
      className="cete_composer"
      data-drag={dragging}
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files)
      }}
    >
      {showMention ? (
        <div className="cete_mention_pop">
          {mentionOptions.map((m, i) => (
            <button
              key={m.id}
              type="button"
              className="cete_mention_opt"
              data-active={i === mentionIdx % mentionOptions.length}
              onMouseDown={(e) => { e.preventDefault(); applyMention(m.name) }}
            >
              {avatarFor(m, 20)}
              <span>{m.name}</span>
              <span className="cete_mention_desc">{m.description}</span>
            </button>
          ))}
        </div>
      ) : showSlash ? (
        <div className="cete_mention_pop" role="listbox" aria-label={t("快捷技能")}>
          {slashOptions.map((sk, i) => (
            <button
              key={sk.id}
              type="button"
              className="cete_mention_opt"
              data-active={i === mentionIdx % slashOptions.length}
              onMouseDown={(e) => { e.preventDefault(); applySlashSkill(sk) }}
            >
              <Icon name="sparkle" size={14} />
              <span>/{sk.name}</span>
              <span className="cete_mention_desc">{sk.description}</span>
            </button>
          ))}
        </div>
      ) : null}

      {selectedSkillIds.length > 0 ? (
        <div className="cete_att_list">
          {selectedSkillIds.map(sid => {
            const sk = skills.find(s => s.id === sid)
            if (!sk) return null
            return (
              <span key={sid} className="cete_skill_tag">
                <Icon name="sparkle" size={12} />
                <span>{sk.name}</span>
                <button type="button" className="cete_icon_btn cete_icon_btn_xs" onClick={() => setSelectedSkillIds(prev => prev.filter(x => x !== sid))}>
                  <Icon name="close" size={11} />
                </button>
              </span>
            )
          })}
        </div>
      ) : null}

      {pendingAtts.length > 0 ? (
        <div className="cete_att_list">
          {pendingAtts.map(att => (
            <span key={att.id} className="cete_att_chip">
              <Icon name={att.isImage ? 'image' : 'file'} size={13} />
              <span>{att.fileName}</span>
              <button type="button" className="cete_icon_btn cete_icon_btn_xs" onClick={() => setPendingAtts(prev => prev.filter(x => x.id !== att.id))}>
                <Icon name="close" size={11} />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {partner && worker && !showSlash && !showMention && <div className="cete_review_roles">
        <button type="button" className="cete_text_action" onClick={() => {
          selectReview('@' + worker.name + ' @' + partner.name + ' ' + body, 1)
        }}><Icon name="check" size={13} />{t("加入验收")}</button>
        <MemberChip id={partner.id} name={partner.name} />
      </div>}
      {suggestion && <div className="cete_review_roles">
        <button type="button" className="cete_text_action" onClick={() => {
          selectReview(suggestion.text, suggestion.limit)
        }}>{t("改用交付验收")}</button>
        <MemberChip id={suggestion.reviewer.id} name={suggestion.reviewer.name} />
        <span>{t("只读复核")} · {t("返工 ≤ {count} 次", { count: suggestion.limit })}</span>
      </div>}
      {dispatchMode === 'review' && (
        <div className="cete_review_roles" aria-live="polite">
          {direct && mentions.length === 2 ? <>
            <span>{t("执行")} <MemberChip id={mentions[0]!.id} name={mentions[0]!.name} /></span>
            <Icon name="arrowRight" size={13} />
            <span>{t("只读验收")} <MemberChip id={mentions[1]!.id} name={mentions[1]!.name} /></span>
            <button type="button" className="cete_text_action" onClick={() => {
              const prefix = t("验收项：")
              if (!composerText.trimEnd().endsWith(prefix.trim())) setComposerText(composerText.trimEnd() + '\n' + prefix)
              requestAnimationFrame(() => {
                const input = textareaRef.current
                input?.focus()
                input?.setSelectionRange(input.value.length, input.value.length)
              })
            }}><Icon name="plus" size={12} />{t("添加验收项")}</button>
          </> : !first || !second ? t("再邀请一位成员，就能互相验收了。")
            : direct && mentions.length === 1 ? <>
              <MemberChip id={mentions[0]!.id} name={mentions[0]!.name} />
              {t("来执行，再 @ 一位同事帮忙检查。")}
            </> : <>
              {composerText.trim() ? t("先 @ 执行人，再 @ 只读验收人") : t("一位同事动手，另一位帮你把关。")}
              {!composerText.trim() && <button type="button" className="cete_text_action" onClick={() => {
                setComposerText('@' + first.name + ' @' + second.name + ' ' + t("写一份周报，列出进展、风险和下周计划。") + '\n' +
                  t("验收项：每项进展附上数据来源") + '\n' + t("验收项：下周计划写明负责人和日期"))
                textareaRef.current?.focus()
              }}>{t("试填一个例子")}</button>}
            </>}
          <details className="cete_check_help">
            <summary>{t("如何验收")}</summary>
            <p>{t("已有项目会先拟定检查方案。点开群聊面板里的任务，可查看测试范围和每次返工记录。")}</p>
            <p>{t("每行一个验收项，全部有依据且通过才会交付。也可另起一行写交付文件或验收命令。")}</p>
          </details>
          {showReviewTip && <div className="cete_review_tip">
            <span>{t("未通过时，会按你设置的次数自动返工。")}</span>
            <button type="button" className="cete_text_action" onClick={() => {
              setShowReviewTip(false)
              try { localStorage.setItem('cete:review-tip', '1') } catch {}
            }}>{t("知道了")}</button>
          </div>}
        </div>
      )}
      <textarea
        ref={textareaRef}
        className="cete_composer_input"
        rows={1}
        value={composerText}
        onChange={e => { setComposerText(e.target.value); setMentionIdx(0) }}
        onPaste={(e) => {
          const files = e.clipboardData?.files
          if (files && files.length > 0) {
            e.preventDefault()
            void uploadFiles(files)
          }
        }}
        onKeyDown={(e) => {
          if (showMention) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx(i => i + 1); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx(i => (i - 1 + mentionOptions.length) % mentionOptions.length); return }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              const pick = mentionOptions[mentionIdx % mentionOptions.length]
              if (pick) applyMention(pick.name)
              return
            }
          }
          if (showSlash) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx(i => i + 1); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx(i => (i - 1 + slashOptions.length) % slashOptions.length); return }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              const pick = slashOptions[mentionIdx % slashOptions.length]
              if (pick) applySlashSkill(pick)
              return
            }
          }
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void sendComposer()
          }
        }}
        placeholder={dispatchMode === 'review' ? t("@执行人 @验收人 写明任务和验收要求…") : sending
          ? selectedBot.kind === 'room' ? t("开头 @ 成员可并行派发，普通消息将排队…") : t("输入下一条消息，本轮结束后发送…")
          : (selectedBot.kind === 'room' ? selectedBot.name : selectedName).length > 14
          ? t("发送消息…")
          : selectedBot.kind === 'room'
          ? t("给「{name}」发消息…", { name: selectedBot.name })
          : t("给 {name} 发消息…", { name: selectedName })}
      />

      <div className="cete_composer_foot">
        <div className="cete_composer_tools">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files?.length) void uploadFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <div className="cete_pop_anchor" onBlur={e => {
            if (!e.currentTarget.contains(e.relatedTarget)) setToolsOpen(null)
          }} onKeyDown={e => { if (e.key === 'Escape') { setToolsOpen(null); textareaRef.current?.focus() } }}>
            <button type="button" className="cete_icon_btn cete_tools_toggle" aria-expanded={toolsOpen === 'tools'}
              title={t("消息工具")} aria-label={t("消息工具")} onClick={() => setToolsOpen(open => open === 'tools' ? null : 'tools')}>
              {uploading ? <span className="cete_spinner" /> : <Icon name="plus" size={17} />}
            </button>
            {selectedBot.kind === 'room' && (
              <button type="button" className="cete_shortcut" onClick={() => { setToolsOpen(null); insertShortcut('@') }}>
                <span aria-hidden="true">@</span>{t("点名")}
              </button>
            )}
            {skills.length > 0 && (
              <button type="button" className="cete_shortcut" onClick={() => { setToolsOpen(null); insertShortcut('/') }}>
                <Icon name="book" size={14} />{t("调用技能")}
              </button>
            )}
            {selectedBot.kind === 'room' && !dispatchOption && (
              <button type="button" className="cete_shortcut" aria-expanded={toolsOpen === 'dispatch'}
                onClick={() => setToolsOpen(open => open === 'dispatch' ? null : 'dispatch')}>
                <Icon name="layers" size={14} />{t("本条安排")}<Icon name="chevronDown" size={12} />
              </button>
            )}
            {toolsOpen ? (
              <div className="cete_pop_menu cete_tools_menu" onClick={() => setToolsOpen(null)}>
                {toolsOpen === 'tools' && (
                  <>
                    <button type="button" className="cete_pop_opt" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                      <span className="cete_pop_opt_title"><Icon name="paperclip" size={14} />{t("添加附件")}</span>
                    </button>
                    {selectedBot.kind === 'room' ? (
                      <button type="button" className="cete_pop_opt" onClick={() => insertShortcut('@')}>
                        <span className="cete_pop_opt_title"><Icon name="users" size={14} />{t("点名成员 @")}</span>
                      </button>
                    ) : null}
                    {skills.length ? (
                      <button type="button" className="cete_pop_opt" onClick={() => insertShortcut('/')}>
                        <span className="cete_pop_opt_title"><Icon name="book" size={14} />{t("调用技能 /")}</span>
                      </button>
                    ) : null}
                  </>
                )}
                {selectedBot.kind === 'room' ? (
                  <>
                    <div className="cete_tools_heading">{t("仅本条消息 · 发送后恢复群聊默认")}</div>
                    {DISPATCH_OPTIONS.map(option => (
                      <button key={option.mode} type="button" className="cete_pop_opt" data-active={dispatchMode === option.mode}
                        onClick={() => { setArrangement({ mode: option.mode }); textareaRef.current?.focus() }}>
                        <span className="cete_pop_opt_title"><Icon name={option.icon} size={14} />{option.label}</span>
                        <span className="cete_pop_opt_desc">{option.hint}</span>
                      </button>
                    ))}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
          {selectedBot.kind === 'room' && dispatchOption ? (
            <button type="button" className="cete_dispatch_tag" title={t("取消本次安排，恢复群聊默认")} onClick={() => {
              const original = arrangement.original
              if (original && composerText === original.after) setComposerText(original.before)
              setArrangement({ mode: 'chat' })
            }}>
              <Icon name={dispatchOption.icon} size={13} />{dispatchOption.label}<Icon name="close" size={12} />
            </button>
          ) : null}
          {dispatchMode === 'review' && (
            <button type="button" className="cete_dispatch_tag" title={t("点击切换自动返工上限（0–3 次）")}
              onClick={() => setArrangement({ ...arrangement, limit: (reviewReworks + 1) % 4 })}>
              {reviewReworks ? t("返工 ≤ {count} 次", { count: reviewReworks }) : t("不自动返工")}
            </button>
          )}
          <span className="cete_composer_hint">{sending && !parallel ? t("Enter 加入排队 · Shift+Enter 换行") : t("Enter 发送 · Shift+Enter 换行")}</span>
        </div>
        <div className="cete_composer_right">
          {sending && direct && dispatchMode === 'chat' && !selectedSkillIds.length && (
            <button type="button" className="cete_btn" disabled={uploading}
              title={t("让点名成员在后台处理，不打断当前回复")}
              onClick={() => void sendComposer('parallel')}>
              {t("并行派发")}
            </button>
          )}
          <button
            type="button"
            className="cete_send"
            data-queue={sending}
            disabled={uploading || (!composerText.trim() && pendingAtts.length === 0)}
            onClick={() => void sendComposer()}
            title={parallel ? t("并行派发") : sending ? t("加入发送队列") : t("发送")}
          >
            {parallel ? t("并行派发") : sending ? t("排队发送") : <Icon name="arrowUp" size={17} strokeWidth={2.2} />}
          </button>
        </div>
      </div>
    </div>
  )
}
