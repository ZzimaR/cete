import { useEffect, useState } from 'react'
import type { DesktopQuestion } from '@cete/contracts/desktop.ts'
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx'
import { t } from '../i18n/index.ts'

/** Questions the desktop app asks before it quits or opens a link outside Cete. */
export function HostQuestion() {
  const [questions, setQuestions] = useState<DesktopQuestion[]>([])
  useEffect(() => window.ceteDesktop?.onQuestion(question => setQuestions(list => [...list, question])), [])
  const question = questions[0]
  if (!question) return null
  const answer = (yes: boolean) => {
    setQuestions(list => list.filter(item => item !== question))
    void window.ceteDesktop?.answer(question.id, yes)
  }
  return question.kind === 'quit'
    ? <ConfirmDialog key={question.id} title={t("退出 Cete？")} message={t("仍有任务正在运行，退出会中断它们。")}
        confirmLabel={t("退出 Cete")} cancelLabel={t("继续运行")}
        onConfirm={() => answer(true)} onCancel={() => answer(false)} />
    : <ConfirmDialog key={question.id} title={t("在浏览器中打开这个链接？")} message={question.url} danger={false}
        confirmLabel={t("打开")} onConfirm={() => answer(true)} onCancel={() => answer(false)} />
}
