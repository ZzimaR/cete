import { createContext, useContext, type ReactNode } from 'react'

import { previewUrl } from './previewUrl.ts'

export const OpenPage = createContext<((url: URL | undefined, trigger: HTMLElement) => void) | undefined>(undefined)

export function WebLink({ href, children }: { href: string; children: ReactNode }) {
  const open = useContext(OpenPage)
  const url = previewUrl(href)
  if (!url) return <span>{children}</span>
  return <a href={url.href} target="_blank" rel="noopener noreferrer" onClick={event => {
    if (!open || event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (url.origin === window.location.origin) return
    event.preventDefault()
    open(url, event.currentTarget)
  }}>{children}</a>
}

export type Selection = {
  change?: { message: string; id: string }
  taskId?: string
  sessionId?: string
  room: string
  file: string
  /** An additional folder. Files are in the main folder without it. */
  root?: string
  trigger: HTMLButtonElement
}
export const OpenFile = createContext<(selection: Selection) => void>(() => {})

export function WorkspaceLink({ room, file, children }: { room: string; file: string; children: ReactNode }) {
  const open = useContext(OpenFile)
  return <button type="button" className="cete_md_ref" title={file}
    onClick={e => open({ room, file, trigger: e.currentTarget })}>{children}</button>
}
