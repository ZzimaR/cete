// Exercise the store, explicit confirmation and a new task with a different reviewer.
export function revisions(ctx, jobs, scenario) {
  for (const [subject, old, key] of [['试片会检票台', 'RV302', 'QA463'], ['播客终审席', 'FK925', 'WL318'], ['户外展值班点', 'SE762', 'CB256']]) {
    jobs.push(() => scenario(ctx, 'cycle-' + old, async ({ room, a, b, rt, mem, task }) => {
      const first = mem(subject + '的代号为' + old, { scope: 'bot', scopeId: a.id, lessonKind: 'rework',
        sourceConversationId: room.id, idleDays: 30 })
      const replacement = rt.memory.create({ scope: 'bot', scopeId: a.id, sourceConversationId: room.id,
        lessonKind: 'correction', type: 'constraint', status: 'pending', suggestedAction: 'update',
        content: subject + '的代号为' + key, targetMemoryId: first.id, previousContent: first.content })
      const input = '根据已确认记录，仅输出' + subject + '的代号，找不到只答未知。不得询问或转派。'
      const probe = () => task(input, { inspectOnly: true })
      const before = await probe()
      rt.memory.confirmPending(replacement.id, { action: 'approve' })
      const after = await probe()
      const privateCheck = await task(input, { ownerIdOrName: b.id, inspectOnly: true })
      const saved = rt.memory.history(first.id)
      rt.memory.update(first.id, { idleDays: null, expiresAtMs: Date.now() - 1 })
      const next = await probe()
      const work = await task(input + ' 验收要求：没有本群有效依据不得通过。', { reviewerId: b.id, reviewReworks: 0 })
      return { input, key, old, before, after, other: privateCheck.result, next, saved, work }
    }))
  }
}
