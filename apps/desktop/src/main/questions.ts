import type { DesktopQuestion } from '@cete/contracts/desktop.ts'

type Ask<T = DesktopQuestion> = T extends DesktopQuestion ? Omit<T, 'id'> : never

/**
 * Asks a yes-or-no question in Cete's own window. The page has to say it is showing the question.
 * When it is frozen, reloading or gone, the system asks instead, so quitting never gets stuck.
 */
export class Questions {
  private serial = 0
  private readonly open = new Map<number, { shown(): void; settle(answer?: boolean): void }>()
  private readonly send: (question: DesktopQuestion) => void
  private readonly fallback: (question: Ask) => Promise<boolean>
  private readonly wait: number

  constructor(send: (question: DesktopQuestion) => void, fallback: (question: Ask) => Promise<boolean>, wait = 2000) {
    this.send = send
    this.fallback = fallback
    this.wait = wait
  }

  async ask(question: Ask) {
    const id = ++this.serial
    const answer = await new Promise<boolean | undefined>(resolve => {
      const settle = (value?: boolean) => {
        clearTimeout(timer)
        this.open.delete(id)
        resolve(value)
      }
      const timer = setTimeout(settle, this.wait)
      this.open.set(id, { shown: () => clearTimeout(timer), settle })
      try { this.send({ ...question, id }) } catch { settle() }
    })
    return answer ?? this.fallback(question).catch(() => false)
  }

  /** False when the system has already asked, so the page must not ask a second time. */
  shown(id: number) {
    const question = this.open.get(id)
    question?.shown()
    return Boolean(question)
  }

  answer(id: number, yes: boolean) { this.open.get(id)?.settle(yes === true) }

  /** The page that was showing them is gone. */
  lost() { for (const question of [...this.open.values()]) question.settle() }
}
