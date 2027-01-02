import { useLayoutEffect, useState, type RefObject } from 'react'

// Keep in sync with the `@media (max-width: 767px)` block in styles/responsive.ts.
// Prefer chat + preview over keeping the 258px navigation column pinned.
export function usePaneLayout(shell: RefObject<HTMLDivElement | null>, preview: 'closed' | 'split' | 'wide') {
  const [size, setSize] = useState<'phone' | 'single' | 'split' | 'desktop'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'phone' : 'desktop')
  useLayoutEffect(() => {
    const node = shell.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width
      if (!width) return
      const side = parseFloat(getComputedStyle(node).getPropertyValue('--cete-sidebar-w')) || 258
      setSize(width < 768 ? 'phone' : width <= 790 ? 'single' : width <= 790 + side ? 'split' : 'desktop')
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [shell])
  const narrow = size === 'phone' || (preview !== 'closed' && size !== 'desktop')
  /** The panel hides the conversation. */
  const covered = preview === 'wide' || (preview === 'split' && (size === 'phone' || size === 'single'))
  // Only the desktop navigation is a preference. A narrow overlay is temporary.
  const pinned = useState(() => {
    try { return localStorage.getItem('cete.sidebarPinned') !== 'false' } catch { return true }
  })
  const [shown] = pinned
  useLayoutEffect(() => {
    try { localStorage.setItem('cete.sidebarPinned', String(shown)) } catch { /* Keep the in-memory preference. */ }
  }, [shown])
  const overlay = useState(false)
  const [, setOverlay] = overlay
  useLayoutEffect(() => { setOverlay(false) }, [narrow, setOverlay])
  const [sidebarOpen, setSidebarOpen] = narrow ? overlay : pinned
  return { narrow, covered, sidebarOpen, setSidebarOpen }
}
