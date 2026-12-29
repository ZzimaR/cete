import { useEffect, useRef, useState } from 'react'
import type React from 'react'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { t } from '../../i18n/index.ts'

/** Answers whether the page may close now. When it asks first, it calls `retry` once the user agrees. */
export type PageGuard = ((retry: () => void) => boolean) | undefined

/** Stops a navigation until the user has agreed to drop unsaved work. */
export function usePageGuard(slot: React.RefObject<PageGuard> | undefined, dirty: boolean, busy: boolean, leave: (action: () => void) => void) {
  const discarding = useRef(false)
  useEffect(() => {
    if (!slot) return
    slot.current = retry => {
      if (busy) return false
      if (!dirty || discarding.current) return true
      leave(() => { discarding.current = true; retry() })
      return false
    }
    return () => { slot.current = undefined }
  })
}

/** Leave at once when nothing changed. Otherwise ask before dropping the user's work. */
export function useDiscardGuard(dirty: boolean): {
  leave: (action: () => void) => void
  asking: boolean
  prompt: React.ReactNode
} {
  const [pending, setPending] = useState<{ action: () => void }>()
  return {
    leave: action => { if (dirty) setPending({ action }); else action() },
    asking: Boolean(pending),
    prompt: pending ? <ConfirmDialog
      title={t("放弃未保存的内容？")}
      message={t("关闭后，刚才填写的内容不会保留。")}
      confirmLabel={t("放弃内容")}
      cancelLabel={t("继续编辑")}
      onCancel={() => setPending(undefined)}
      onConfirm={() => { setPending(undefined); pending.action() }}
    /> : null,
  }
}
