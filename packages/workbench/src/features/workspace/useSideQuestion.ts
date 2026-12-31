import { useCallback, useRef } from 'react'
import type { MessageRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { useConversationState } from '../conversation/conversation.ts'
import { advanceReply, type ReplyProgress } from '../conversation/streamingDraft.ts'
import type { WorkSession } from '../sessions/useWorkSessions.ts'

export interface SideTurn extends ReplyProgress {
  question: string
  live: boolean
  durationMs?: number
  stopped?: boolean
  problem?: string
}

interface SideThread {
  /** The read-only branch, and the message of the main conversation it starts from. */
  branch?: { id: string; from: string }
  turns: SideTurn[]
  text: string
}

export type SideQuestions = ReturnType<typeof useSideQuestion>

const EMPTY: SideThread = { turns: [], text: '' }

/** Questions about each conversation. They outlive the panel, which closes and changes tabs. */
export function useSideQuestion(key: string, refresh: (id: string) => Promise<void>) {
  const [thread, setThread, , setThreadFor] = useConversationState(key, EMPTY)
  const runs = useRef(new Map<string, { controller: AbortController; runId?: string }>())

  const setText = useCallback((text: string) => setThread(prev => ({ ...prev, text })), [setThread])

  const stop = () => {
    const run = runs.current.get(key)
    run?.controller.abort()
    if (run?.runId) void ceteApi.cancelRun(run.runId).catch(() => {})
  }

  const ask = async (row: WorkSession, latest: MessageRecord, bot: PublicBotRecord) => {
    const question = thread.text.trim()
    if (!question || runs.current.has(key)) return
    const run: { controller: AbortController; runId?: string } = { controller: new AbortController() }
    const { signal } = run.controller
    runs.current.set(key, run)
    const startedAt = Date.now()
    // An older branch does not know what was said since. Its answers stay in the session list.
    const known = thread.branch?.from === latest.id ? thread.branch : undefined
    const update = (change: (turn: SideTurn) => Partial<SideTurn>) => setThreadFor(key, prev =>
      ({ ...prev, turns: prev.turns.map((turn, index) => index === prev.turns.length - 1 ? { ...turn, ...change(turn) } : turn) }))
    setThreadFor(key, prev => ({ ...prev, text: '',
      turns: [...known ? prev.turns : [], { question, reasoning: '', text: '', steps: [], startedAt, live: true }] }))
    try {
      let id = known?.id
      if (!id) {
        const created = await ceteApi.changeSession({ action: 'branch', botId: bot.id, sessionId: row.id,
          messageId: latest.id, permission: 'read-only', title: t("Follow-up · {text}", { text: question.replace(/\s+/g, ' ').slice(0, 100) }) })
        if (created.permission !== 'read-only') throw Error(t("Could not create a read-only branch"))
        id = created.id
        const branch = { id, from: latest.id }
        setThreadFor(key, prev => ({ ...prev, branch }))
      }
      signal.throwIfAborted()
      await ceteApi.sendStream({ botId: bot.id, sessionId: id, text: question }, event => {
        if (event.type === 'run-start') run.runId = event.runId
        else if (event.type === 'bot-done') update(turn => turn.text ? {} : { text: event.message.text })
        else if (event.type === 'run-error' || event.type === 'bot-error') update(() => ({ problem: event.error }))
        else update(turn => advanceReply(turn, event))
      }, signal)
    } catch (err) {
      if (!signal.aborted) {
        update(() => ({ problem: err instanceof Error ? err.message : String(err) }))
        if (!run.runId) setThreadFor(key, prev => ({ ...prev, text: prev.text || question }))
      }
    } finally {
      runs.current.delete(key)
      update(() => ({ live: false, durationMs: Date.now() - startedAt,
        ...(signal.aborted && { stopped: true, problem: undefined }) }))
      void refresh(bot.id)
    }
  }

  return { thread, setText, ask, stop }
}
