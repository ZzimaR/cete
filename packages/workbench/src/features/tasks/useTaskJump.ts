import { useEffect, useRef, useState, type RefObject } from 'react'
import { legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import type { InboxItemRecord } from '@cete/contracts/types.ts'
import type { Conversation } from '../conversation/useRunStream.ts'
import { revealContribution } from '../conversation/deliveries.ts'

type Jump = Pick<InboxItemRecord, 'id' | 'taskId' | 'kind' | 'conversationId' | 'sessionId' | 'fromBotId' | 'createdAtMs'> & { fromResults?: boolean; messageId?: string }

export function useTaskJump(
  selectedId: string,
  sessionKey: string,
  visible: boolean,
  scrollRef: RefObject<HTMLDivElement | null>,
  setAtBottom: (value: boolean) => void,
  conversation: Pick<Conversation, 'messages' | 'historyReady' | 'historyError' | 'loadingEarlier' | 'hasEarlier' | 'loadMessages'>,
) {
  const { messages, historyReady, historyError, loadingEarlier, hasEarlier, loadMessages } = conversation
  const [jump, setJump] = useState<Jump>()
  const [jumpMissing, setJumpMissing] = useState(false)
  const checkedJump = useRef<string | undefined>(undefined)

  const startJump = (item: Jump) => {
    if (!item.taskId || (item.kind !== 'task_completed' && item.kind !== 'task_failed')) return
    checkedJump.current = undefined
    setJumpMissing(false)
    setJump(item)
  }

  /** Open the message a memory was saved from, paging back until it is found. */
  const startMessage = (conversationId: string, sessionId: string | undefined, messageId: string, at = 0) => {
    checkedJump.current = undefined
    setJumpMissing(false)
    setJump({ id: messageId, messageId, kind: 'task_completed', conversationId, sessionId, createdAtMs: at })
  }

  // Follow the receipt, even when the result predates the loaded page.
  useEffect(() => {
    if (!jump?.taskId && !jump?.messageId) return
    if (!visible || selectedId !== jump.conversationId || sessionKey !== (jump.sessionId ?? legacySessionId(selectedId))) {
      setJump(undefined)
      return
    }
    if (jumpMissing || !historyReady || loadingEarlier || historyError) return
    const match = jump.messageId ? messages.find(message => message.id === jump.messageId) : messages.find(message => message.role === 'bot'
      && (!jump.fromBotId || message.senderId === jump.fromBotId)
      && message.taskReceipt === true && message.notice?.params?.id === jump.taskId)
    if (match) {
      const node = scrollRef.current?.querySelector<HTMLElement>(`[data-cete-message="${CSS.escape(match.id)}"]`)
      if (!node) return
      setAtBottom(false)
      revealContribution(node)
      node.tabIndex = -1
      node.focus({ preventScroll: true })
      node.scrollIntoView({ block: 'center' })
      node.classList.add('cete_result_focus')
      window.setTimeout(() => node.classList.remove('cete_result_focus'), 2400)
      setJump(undefined)
    } else if (checkedJump.current !== jump.id) {
      checkedJump.current = jump.id
      void loadMessages(selectedId).then(() => setJump(current => current === jump ? { ...jump } : current))
    } else if (hasEarlier && messages[0] && messages[0].timestampMs >= jump.createdAtMs) {
      void loadMessages(selectedId, messages[0].seq)
    } else {
      setJumpMissing(true)
    }
  }, [jump, jumpMissing, visible, selectedId, sessionKey, historyReady, historyError, loadingEarlier,
    messages, hasEarlier, loadMessages, setAtBottom])

  return { jump, jumpMissing, startJump, startMessage, setJump }
}
