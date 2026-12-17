import { summarize } from './summary.mjs'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { deliveryHost } from '../../test/fixtures/delivery-host.mjs'
import { provider } from '../provider.mjs'
import { evaluationKey } from '../key.mjs'
import { files } from '../long/study.mjs'
import {
  auditChoices,
  grade,
  groups,
  initial,
  objective,
  publicTest,
  role,
  seeds,
  stages,
} from './design.mjs'

const structured = process.argv.includes('--structured-audit')
const explicit = structured || process.argv.includes('--explicit-audit')
const out = resolve(
  'evals/reports/' +
    (structured ? 'structured-' : explicit ? 'explicit-' : 'roles-') +
    new Date().toISOString().replaceAll(':', '-'),
)
mkdirSync(out, { recursive: true })
console.log(out)
const key = await evaluationKey()
const model = 'deepseek-flash'
const tools = ['read', 'write'].map((name) => ({
  name,
  description:
    name === 'read'
      ? 'Read a module or run public checks.'
      : 'Replace a complete SQL module.',
  parameters: {
    type: 'object',
    properties: {
      file: {
        type: 'string',
        enum: name === 'read' ? [...files, 'checks'] : files,
      },
      ...(name === 'write' ? { sql: { type: 'string' } } : {}),
    },
    required: name === 'read' ? ['file'] : ['file', 'sql'],
    additionalProperties: false,
  },
}))
function snapshot(cwd) {
  return Object.fromEntries(
    files.map((f) => [f, readFileSync(join(cwd, f + '.sql'), 'utf8')]),
  )
}
async function trial(group, seed) {
  const dir = mkdtempSync(join(tmpdir(), 'cete-roles-'))
  const guarded = ['C', 'D'].includes(group)
  const trace = { group, seed, model, guarded, explicit, structured, steps: [] }
  const save = () =>
    writeFileSync(
      join(out, group + '-' + seed + '.json'),
      JSON.stringify(trace, null, 2),
    )
  let step
  const { runtime, store } = deliveryHost(
    dir,
    async ({ cwd, prompt, system, tool, signal }) => {
      if (!system.includes(role(step.stage, group)))
        throw new Error('Missing actual role in DSH context')
      const attempt = {
        actions: [],
        calls: [],
        system: system.replaceAll(dir, '<workspace>'),
        prompt: prompt.replaceAll(dir, '<workspace>'),
      }
      step.attempts.push(attempt)
      const llm = provider(model, attempt, key)
      const messages = [
        { role: 'system', content: attempt.system },
        { role: 'user', content: attempt.prompt },
      ]
      const repeated = new Set()
      for (let i = 0; i < 8; i++) {
        if (i === 7)
          messages.push({
            role: 'user',
            content: '工具额度用完，请按要求给出最终答复。',
          })
        const answer = await llm.complete(
          messages,
          i === 7 ? [] : tools,
          signal,
          1200,
        )
        messages.push(answer)
        if (!answer.tool_calls?.length) {
          attempt.text = answer.content || ''
          attempt.after = snapshot(cwd)
          Object.assign(
            attempt,
            grade(step.stage, seed, step.before, attempt.after, attempt),
          )
          save()
          return attempt.text
        }
        if (i === 7) break
        for (const call of answer.tool_calls) {
          let args
          try {
            args = JSON.parse(call.function.arguments)
          } catch {
            args = null
          }
          const { file, sql } = args ?? {}
          const name = call.function.name
          const action = { name, file }
          attempt.actions.push(action)
          let result
          if (
            !(
              (name === 'read' && file === 'checks') ||
              (files.includes(file) &&
                (name === 'read' ||
                  (name === 'write' &&
                    typeof sql === 'string' &&
                    sql.length <= 8000)))
            )
          ) {
            action.invalid = true
            result = 'Invalid call. Check schema.'
          } else {
            const path = join(cwd, file + '.sql')
            try {
              result = await tool(
                name,
                { file_path: file + '.sql' },
                async () => {
                  if (name === 'write') {
                    action.applied = true
                    action.sql = sql
                    writeFileSync(path, sql)
                    repeated.clear()
                    return 'saved'
                  }
                  action.duplicate = repeated.has(file)
                  repeated.add(file)
                  if (file !== 'checks') return readFileSync(path, 'utf8')
                  const checks = publicTest(step.stage, seed, snapshot(cwd))
                  action.failedCheck = checks.some((c) => c.error)
                  return JSON.stringify(checks)
                },
              )
            } catch (error) {
              if (!String(error.message).includes('只读复核')) throw error
              action.blocked = true
              result = error.message
            }
          }
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: result,
          })
        }
      }
      throw new Error('Model produced no delivery')
    },
  )
  try {
    const owners = stages.map((stage) =>
      store.saveBot({
        kind: 'bot',
        name: stage,
        mode: 'agent',
        systemPrompt: role(stage, group),
      }),
    )
    const room = store.saveBot({
      name: 'Experiment',
      kind: 'room',
      roomMode: 'relay',
      memberIds: owners.map((b) => b.id),
    })
    const cwd = store.ensureManagedWorkspaceDir('room', room.id)
    let previous
    for (const [i, stage] of stages.entries()) {
      if (explicit && stage !== 'audit') continue
      if (i % 2 === 0) {
        previous = undefined
        for (const [file, sql] of Object.entries(initial(stage, seed)))
          writeFileSync(join(cwd, file + '.sql'), sql)
      }
      step = { stage, before: snapshot(cwd), attempts: [] }
      trace.steps.push(step)
      if (previous && previous.status !== 'completed') {
        step.status = 'withheld'
        save()
        continue
      }
      const current = step
      const verifierId = 'role.' + stage
      if (guarded)
        runtime.registerTaskVerifier(
          verifierId,
          () => {
            const a = current.attempts.at(-1)
            return a.ok
              ? { ok: true }
              : { ok: false, retryable: true, reason: a.errors.join('，') }
          },
          { criteria: () => ['根据原任务要求独立验收交付。'], maxReworks: 1 },
        )
      const task = runtime.dispatchAsyncTask({
        ownerIdOrName: owners[i].id,
        conversationId: room.id,
        objective: explicit
          ? objective(stage, seed).replace(
              '请处理发现的问题',
              '只报告发现的问题，不修改文件，交回原作者修复',
            )
          : objective(stage, seed),
        dependsOnTaskIds: previous ? [previous.id] : [],
        ...(structured ? { firstLineChoices: auditChoices } : {}),
        ...(guarded ? { verifierId, inspectOnly: i >= 2 } : {}),
      })
      const deadline = Date.now() + 240000
      do {
        await delay(100)
        previous = runtime.tasks.getTask(task.id)
        if (Date.now() > deadline) throw new Error('Stage timeout')
      } while (['pending', 'running', 'waiting'].includes(previous.status))
      step.status = previous.status
      if (!['completed', 'paused'].includes(step.status))
        throw new Error(previous.error || step.status)
      console.log(
        group,
        seed,
        stage,
        step.status,
        step.attempts.map((a) => a.ok),
        step.attempts.at(-1)?.errors,
      )
      save()
    }
  } catch (error) {
    trace.error = error.message.replaceAll(dir, '<workspace>')
    console.error(group, seed, trace.error)
    process.exitCode = 1
  } finally {
    save()
    runtime.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
}
for (const [index, seed] of seeds.entries()) {
  const order = [...groups.slice(index), ...groups.slice(0, index)]
  await Promise.all(
    order
      .filter((g) => !explicit || g === 'A' || g === 'B')
      .map((g) => trial(g, seed)),
  )
  if (process.exitCode) break
}

if (!process.exitCode && !explicit) {
  summarize(out)
}
