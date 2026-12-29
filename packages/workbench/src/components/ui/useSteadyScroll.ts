import { useLayoutEffect, useRef, type RefObject } from 'react'

/** How far below the top edge the reading line sits. */
const LINE = 40

/** Opening a step takes a moment. Growth right after a click is the reader's own. */
const OPENING = 600

/** The innermost block on the line, or the next one when the line falls between two blocks. */
function blockAt(root: Element, line: number): Element | undefined {
  let found: Element | undefined
  for (let node: Element | undefined = root; node;) {
    node = [...node.children].find(child => {
      const rect = child.getBoundingClientRect()
      return rect.height > 0 && rect.bottom > line
    })
    if (!node) break
    found = node
    if (node.getBoundingClientRect().top >= line) break
  }
  return found
}

/**
 * Keep the reading place when the conversation changes width, for example when the
 * sidebar opens. Text wraps again at the new width, so the same scroll offset would
 * show an earlier part of the conversation.
 *
 * New content below the last line also stays in view for a reader who was at the end,
 * for example the changed files, which arrive after the reply.
 *
 * Returns whether the size is changing right now. A panel that slides open rounds the
 * offset by a pixel between frames, which is not the reader moving up.
 */
export function useSteadyScroll(el: HTMLDivElement | null, followLatest: RefObject<boolean>,
  lastScrollTop: RefObject<number>): () => boolean {
  const size = useRef({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const thread = el?.firstElementChild
    if (!el || !thread) return
    size.current = { width: el.clientWidth, height: el.clientHeight }
    let length = el.scrollHeight, clicked = -OPENING
    let place: { node: Element; at: number } | undefined
    const remember = () => {
      if (el.clientWidth !== size.current.width) return
      place = undefined
      if (followLatest.current && el.scrollHeight - el.scrollTop - el.clientHeight <= 4) return
      const line = el.getBoundingClientRect().top + LINE
      const node = blockAt(thread, line)
      if (!node) return
      const rect = node.getBoundingClientRect()
      place = { node, at: (line - rect.top) / rect.height }
    }
    const observer = new ResizeObserver(() => {
      // A hidden conversation has no size. Wait until it is shown again.
      if (!el.clientWidth) return
      const wrapped = el.clientWidth !== size.current.width
      const resized = wrapped || el.clientHeight !== size.current.height
      size.current = { width: el.clientWidth, height: el.clientHeight }
      const wasAtEnd = length - el.scrollTop - el.clientHeight <= 4
      length = el.scrollHeight
      // Opening a step also changes the height. It must not move the step away.
      if (!resized && !(followLatest.current && wasAtEnd && performance.now() - clicked > OPENING)) return remember()
      if (followLatest.current) {
        el.scrollTop = el.scrollHeight
      } else if (wrapped && place?.node.isConnected) {
        const rect = place.node.getBoundingClientRect()
        el.scrollTop += rect.top + place.at * rect.height - el.getBoundingClientRect().top - LINE
      }
      lastScrollTop.current = el.scrollTop
    })
    const click = () => { clicked = performance.now() }
    observer.observe(el)
    observer.observe(thread)
    el.addEventListener('scroll', remember, { passive: true })
    thread.addEventListener('click', click, true)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', remember)
      thread.removeEventListener('click', click, true)
    }
  }, [el, followLatest, lastScrollTop])
  return () => Boolean(el) && (el!.clientWidth !== size.current.width || el!.clientHeight !== size.current.height)
}
