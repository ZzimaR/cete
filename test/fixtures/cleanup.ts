import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

type Cleanup = () => void | Promise<void>
const cleanups = new WeakMap<TestContext, Cleanup[]>()

export function afterTest(t: TestContext, cleanup: Cleanup): void {
  let callbacks = cleanups.get(t)
  if (!callbacks) {
    const stack: Cleanup[] = []
    cleanups.set(t, stack)
    t.after(async () => {
      const errors: unknown[] = []
      // Close dependent resources before the temporary directory they use.
      while (stack.length) {
        try {
          await stack.pop()!()
        } catch (error) {
          errors.push(error)
        }
      }
      if (errors.length) throw new AggregateError(errors, 'Test cleanup failed')
    })
    callbacks = stack
  }
  callbacks.push(cleanup)
}

export function testTempDir(t: TestContext, prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  afterTest(t, () => rmSync(dir, { recursive: true, force: true }))
  return dir
}

export function trackDisposable<T extends { dispose(): void }>(t: TestContext, resource: T): T {
  afterTest(t, () => resource.dispose())
  return resource
}
