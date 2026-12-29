import { useCallback, useLayoutEffect, useState } from 'react'
import { t } from '../../i18n/index.ts'
import type { TabItem } from '../../components/ui/Tabs.tsx'

export type RoomView = 'overview' | 'flow' | 'results'
export type Section = RoomView | 'activity' | 'files' | 'review' | 'terminal' | 'tasks' | 'question' | 'preview'
export type Inspector = ReturnType<typeof useInspector>

export function useInspector(key: string, room: boolean) {
  const [section, select] = useState<Section>()
  const [origin, remember] = useState<RoomView>()
  const [wide, setWide] = useState(false)
  const close = useCallback(() => { remember(undefined); select(undefined); setWide(false) }, [])
  useLayoutEffect(close, [key, close])
  const home = room ? 'overview' : 'activity'
  const toggle = () => section ? close() : select(home)
  const roomView = section === 'flow' || section === 'results' || section === 'overview' ? section : undefined
  const openPreview = () => {
    if (section !== 'preview') remember(roomView)
    select('preview')
  }
  const tabs: TabItem<Section>[] = [
    { id: home, label: room ? t("概览") : t("动态") },
    { id: 'files', label: t("文件") },
  ]
  if (window.ceteDesktop) tabs.push(
    { id: 'review', label: t("审查") }, { id: 'terminal', label: t("终端") },
    { id: 'tasks', label: t("任务") }, { id: 'question', label: t("追问") },
  )
  if (room) tabs.push({ id: 'flow', label: t("流程") }, { id: 'results', label: t("成果") })
  const layout = !section ? 'closed' as const : wide ? 'wide' as const : 'split' as const
  return { section, select, openPreview, origin, wide, setWide, toggle, close, room, roomView, tabs, layout }
}
