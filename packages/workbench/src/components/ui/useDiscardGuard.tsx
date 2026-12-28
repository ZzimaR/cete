import { useState } from 'react'
import type React from 'react'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { t } from '../../i18n/index.ts'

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
