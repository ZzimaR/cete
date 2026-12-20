import { createContext, useContext, type ReactNode } from 'react'

export type Selection = { taskId?: string; room: string; file: string; trigger: HTMLButtonElement }
export const OpenFile = createContext<(selection: Selection) => void>(() => {})

export function WorkspaceLink({ room, file, children }: { room: string; file: string; children: ReactNode }) {
  const open = useContext(OpenFile)
  return <button type="button" className="cete_md_ref" title={file}
    onClick={e => open({ room, file, trigger: e.currentTarget })}>{children}</button>
}
