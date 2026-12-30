import { useEffect, useState } from 'react'
import type { DesktopQuestion } from '@cete/contracts/desktop.ts'
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx'
import { t } from '../i18n/index.ts'

/** Questions the desktop app asks before it quits or opens a link outside Cete. */
export function HostQuestion() {
  const [questions, setQuestions] = useState<DesktopQuestion[]>([])
  useEffect(() => window.ceteDesktop.onQuestion(question => setQuestions(list => [...list, question])), [])
  const question = questions[0]
  if (!question) return null
  const answer = (yes: boolean) => {
    setQuestions(list => list.filter(item => item !== question))
    void window.ceteDesktop.answer(question.id, yes)
  }
  const count = questions.length > 1 ? ` (1/${questions.length})` : ''
  if (question.kind === 'quit') {
    return <ConfirmDialog key={question.id} title={t("Quit Cete?") + count} message={t("Agents are still working. Quitting will interrupt them.")}
      confirmLabel={t("Quit Cete")} cancelLabel={t("Keep running")}
      onConfirm={() => answer(true)} onCancel={() => answer(false)} />
  }
  let host = ''
  try { host = new URL(question.url).host } catch {}
  return <ConfirmDialog key={question.id}
    title={t("Open this link in your browser?") + count}
    message={host ? `${t("Destination site")}: ${host}\n${question.url}` : question.url}
    danger={false}
    confirmLabel={t("Open")} onConfirm={() => answer(true)} onCancel={() => answer(false)} />
}
