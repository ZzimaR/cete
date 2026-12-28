import { useCallback, useEffect, useRef, useState } from 'react'
import type { BotTeamActivityItem, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'

type BotTab = 'messages' | 'activity'

interface TeamActivity {
  botId: string
  items: BotTeamActivityItem[]
  total: number
  hasMore: boolean
}

export function useTeamActivity(selectedId: string, selectedBot: PublicBotRecord | null) {
  const [botTab, setBotTab] = useState<BotTab>('messages')
  const [teamActivity, setTeamActivity] = useState<TeamActivity | null>(null)
  const [activityLoading, setActivityLoading] = useState(false)
  const [activityError, setActivityError] = useState('')
  const activitySeq = useRef(0)
  const active = useRef({ selectedId, botTab })
  active.current = { selectedId, botTab }

  const loadTeamActivity = useCallback(async (botId: string) => {
    const seq = ++activitySeq.current
    if (!botId) {
      setTeamActivity(null)
      setActivityLoading(false)
      setActivityError('')
      return
    }
    const isCurrent = () => activitySeq.current === seq &&
      active.current.selectedId === botId && active.current.botTab === 'activity'
    setActivityLoading(true)
    setActivityError('')
    try {
      const { items, total, hasMore } = await ceteApi.getBotTeamActivity(botId, 50)
      if (isCurrent()) setTeamActivity({ botId, items, total, hasMore })
    } catch (err) {
      if (isCurrent()) setActivityError(err instanceof Error ? err.message : String(err))
    } finally {
      if (isCurrent()) setActivityLoading(false)
    }
  }, [])

  const refreshAfterRoomRun = useCallback(async (roomId: string) => {
    const { selectedId, botTab } = active.current
    if (botTab === 'activity' && selectedId !== roomId) await loadTeamActivity(selectedId)
  }, [loadTeamActivity])

  const isBotActivityTab = selectedBot?.kind === 'bot' && botTab === 'activity'
  const toggleActivity = () => {
    if (isBotActivityTab) {
      activitySeq.current += 1
      setActivityLoading(false)
      setBotTab('messages')
    } else setBotTab('activity')
  }

  useEffect(() => {
    if (botTab === 'activity' && selectedBot?.kind === 'bot') void loadTeamActivity(selectedBot.id)
  }, [botTab, selectedBot?.id, selectedBot?.kind, loadTeamActivity])

  useEffect(() => {
    setBotTab('messages')
    activitySeq.current += 1
    setTeamActivity(null)
    setActivityLoading(false)
    setActivityError('')
  }, [selectedId])

  const activeTeamActivity = teamActivity && teamActivity.botId === selectedBot?.id ? teamActivity : null
  return { botTab, setBotTab, isBotActivityTab, toggleActivity, activeTeamActivity,
    activityLoading, activityError, loadTeamActivity, refreshAfterRoomRun }
}
