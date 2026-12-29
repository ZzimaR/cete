import { createContext, useContext, type ReactNode } from 'react'

import { previewUrl } from './previewUrl.ts'

export function WebLink({ href, children }: { href: string; children: ReactNode }) {
  const url = previewUrl(href)
  if (!url) return <span>{children}</span>
  return <a href={url.href} target="_blank" rel="noopener noreferrer">{children}</a>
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
