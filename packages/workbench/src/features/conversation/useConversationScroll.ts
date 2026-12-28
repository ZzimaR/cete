import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useSteadyScroll } from '../../components/ui/useSteadyScroll.ts'

interface ScrollAnchor {
  id: string
  element: Element
  top: number
}

export function useConversationScroll() {
  const [atBottom, setAtBottomState] = useState(true)
  const followLatest = useRef(true)
  const lastScrollTop = useRef(0)
  const followFrame = useRef<number | null>(null)
  const setAtBottom = useCallback((value: boolean) => {
    if (followLatest.current === value) return
    followLatest.current = value
    setAtBottomState(value)
  }, [])
  const scrollRef = useRef<HTMLDivElement | null>(null)
  // The view mounts after the first load and again after other pages, so effects follow the node itself.
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const attachScroller = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node
    setScroller(node)
  }, [])

  const cancelFollow = useCallback(() => {
    if (followFrame.current !== null) {
      cancelAnimationFrame(followFrame.current)
      followFrame.current = null
    }
  }, [])

  // Follow arriving content until the reader moves up. Restore the anchor when prepending history.
  const followHistory = useCallback((sessionKey: string, anchor: ScrollAnchor | null) => {
    const el = scrollRef.current
    if (!el) return
    if (anchor?.id === sessionKey && el.contains(anchor.element)) {
      el.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top
      lastScrollTop.current = el.scrollTop
    } else if (followLatest.current && followFrame.current === null) {
      followFrame.current = requestAnimationFrame(() => {
        followFrame.current = null
        if (!followLatest.current || scrollRef.current !== el) return
        el.scrollTop = el.scrollHeight
        lastScrollTop.current = el.scrollTop
      })
    }
  }, [])

  const resizing = useSteadyScroll(scroller, followLatest, lastScrollTop)
  const handleScroll = () => {
    const el = scrollRef.current
    if (!el || resizing()) return
    const top = el.scrollTop
    const movedUp = top < lastScrollTop.current
    lastScrollTop.current = top
    // Collapsing a reasoning block can clamp scrollTop while still at the bottom.
    if (el.scrollHeight - top - el.clientHeight <= 4) {
      setAtBottom(true)
    } else if (movedUp) {
      setAtBottom(false)
    }
  }

  const scrollToBottom = () => {
    const el = scrollRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
      lastScrollTop.current = el.scrollTop
    }
    setAtBottom(true)
  }

  useLayoutEffect(() => {
    const el = scroller
    if (!el) return
    const desktop = /Windows.*Electron\//.test(navigator.userAgent)

    // On Windows Desktop a wheel tick can restore a stale position even after
    // Page Down or a jump to the latest message. Start from the visible offset.
    const wheel = (event: WheelEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey ||
        event.shiftKey || !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      for (const node of event.composedPath()) {
        if (node === el) break
        if (!(node instanceof HTMLElement) || node.scrollHeight <= node.clientHeight) continue
        // Let native scrolling handle reasoning, tool output and text editors.
        if (/^(auto|scroll)$/.test(getComputedStyle(node).overflowY) &&
          (event.deltaY < 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight - 1)) return
      }
      if (event.deltaY < 0 && el.scrollTop > 0) setAtBottom(false)
      if (!desktop || !event.cancelable) return
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? el.clientHeight
        : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? parseFloat(getComputedStyle(el).lineHeight) || 16 : 1
      event.preventDefault()
      el.scrollBy({ top: event.deltaY * scale, behavior: 'instant' })
    }
    el.addEventListener('wheel', wheel, { passive: !desktop })
    return () => el.removeEventListener('wheel', wheel)
  }, [scroller, setAtBottom])

  return { atBottom, setAtBottom, scrollRef, attachScroller, handleScroll, scrollToBottom, followHistory, cancelFollow }
}
