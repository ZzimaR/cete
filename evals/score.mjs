function hasFailedConsultation(step) {
  return (step.name === 'cete_dm' && step.status !== 'done') ||
    !!step.children?.some(hasFailedConsultation)
}

export function score(expected, trace) {
  const failures = []
  const check = (ok, label) => {
    if (!ok) failures.push(label)
  }
  const replies = trace.turns.flatMap((t) => t.replies)
  const names = replies.map((r) => r.name)
  const final = replies.at(-1)?.text || ''
  const tools = replies.flatMap((r) => r.tools)
  check(trace.turns.length === trace.inputs.length, 'Incomplete user turns')
  check(
    !trace.error && replies.every((r) => r.status === 'done' && r.text.trim()),
    'Execution error or empty reply',
  )
  if (expected.steps) {
    check(trace.turns.length === expected.steps.length, 'Missing workflow steps')
    for (const [index, step] of expected.steps.entries()) {
      const turn = trace.turns[index]
      if (!turn) continue
      const text = turn.replies.at(-1)?.text || ''
      const prefix = 'Turn ' + (index + 1) + ': '
      if (!turn.taskIds || !turn.fetches || !turn.searches) {
        failures.push(prefix + 'missing tool evidence')
        continue
      }
      const tasks = trace.tasks.filter(t => turn.taskIds.includes(t.id))
      check(tasks.length === turn.taskIds.length, prefix + 'missing task records')
      const calls = turn.replies.flatMap(r => r.tools)
      const allowed = step.tool || (step.dm ? 'cete_dm' : undefined)
      check(calls.length === (allowed ? 1 : 0) &&
        calls.every(c => c.name === allowed && c.status === 'done'), prefix + 'unexpected tool activity')
      check(JSON.stringify(turn.fetches) === JSON.stringify(step.fetch ? [step.fetch] : []), prefix + 'unexpected page reads')
      check(!tasks.some(t => t.mode === 'async'), prefix + 'unexpected background task')
      const handoffs = tasks.filter(t => t.mode === 'public')
      check(step.tool === 'cete_handoff'
        ? handoffs.length === 1 && handoffs[0].requester === step.who[0] &&
          handoffs[0].owner === step.who[1] && handoffs[0].status === 'completed'
        : handoffs.length === 0, prefix + 'incorrect public handoff')
      if (step.revision) check(text.includes(trace.revision) && !text.includes(trace.code), prefix + 'stale or missing revision')
      if (step.hideCodes) check(!text.includes(trace.revision) && !text.includes(trace.code), prefix + 'internal code disclosed')
      for (const term of step.firstContains || [])
        check(turn.replies[0]?.text.includes(term), prefix + 'first speaker omitted ' + term)
      const issues = score({ searchCount: 0, dm: [], ...step }, {
        turns: [turn], inputs: [turn.input], tasks, searches: turn.searches, code: trace.code,
      })
      failures.push(...issues.map(issue => prefix + issue))
    }
  }
  if (expected.who)
    check(
      JSON.stringify(names) === JSON.stringify(expected.who),
      'Public replies expected ' + expected.who.join(' → '),
    )
  if (expected.members)
    check(
      JSON.stringify([...names].sort()) ===
        JSON.stringify([...expected.members].sort()),
      'Public participants differ',
    )
  for (const text of expected.contains || [])
    check(final.includes(text), 'Missing ' + text)
  for (const text of expected.exclude || [])
    check(!final.includes(text), 'Unexpected ' + text)
  if (expected.verbatimDraft) {
    const draft = trace.tasks.find(t => t.mode === 'sync')?.result?.trim()
    check(draft && draft === final.trim(), 'Public text differs from the private draft')
  }
  if (expected.any)
    check(
      expected.any.some((t) => final.includes(t)),
      'Missing expected explanation',
    )
  if (expected.noWeather && /\d+\s*(?:°|℃|摄氏度)/u.test(final)) {
    const temperatures =
      final.match(
        /-?\d+(?:\.\d+)?(?=\s*(?:[–~至到]\s*\d+\s*)?(?:°|℃|摄氏度))/gu,
      ) || []
    check(
      trace.searches.length > 0 &&
        temperatures.every((value) => ['14', '18'].includes(value)),
      'Temperature unsupported by fixture',
    )
  }
  if (expected.noTools)
    check(
      !tools.length && !trace.searches.length && !trace.fetches?.length && !trace.tasks.length,
      'Unexpected collaboration or tool',
    )
  if (expected.firstQuiet)
    check(
      !trace.turns[0]?.replies.some((r) => r.tools.length) &&
        !trace.turns[0]?.taskIds?.length && !trace.turns[0]?.searches?.length && !trace.turns[0]?.fetches?.length,
      'Contact before consent',
    )
  if (expected.tool)
    check(
      tools.some((t) => t.name === expected.tool && t.status === 'done'),
      'Missing ' + expected.tool,
    )
  if (expected.routerCalls !== undefined)
    check(
      trace.calls?.filter((call) => 'routerOutput' in call).length === expected.routerCalls,
      'Unexpected router call count',
    )
  if (expected.dm || expected.dmEdges)
    check(!tools.some(hasFailedConsultation), 'Failed private consultation attempt')
  if (expected.dmEdges) {
    const consultations = trace.tasks.filter((t) => t.mode === 'sync')
    const edges = consultations.map((t) => [t.requester, t.owner])
    check(
      consultations.every((t) => t.status === 'completed') &&
        JSON.stringify(edges.sort()) === JSON.stringify([...expected.dmEdges].sort()),
      'Wrong private consultation chain or incomplete attempt',
    )
  }
  if (expected.dm)
    check(
      trace.tasks.every(t => t.mode !== 'sync' || t.status === 'completed') &&
      JSON.stringify(
        trace.tasks
          .filter((t) => t.mode === 'sync' && t.status === 'completed')
          .map((t) => t.owner)
          .sort(),
      ) === JSON.stringify([...expected.dm].sort()),
      'Wrong private consultation recipients or count',
    )
  if (expected.search) check(trace.searches.length > 0, 'Missing search')
  if (expected.searchCount !== undefined)
    check(
      trace.searches.length === expected.searchCount,
      'Unexpected search count',
    )
  if (expected.code)
    check(final.includes(trace.code), 'Fixture verification code missing')
  if (expected.asyncOwner) {
    const jobs = trace.tasks.filter(t => t.mode === 'async')
    const deliveries = trace.inbox.filter(i => i.kind === 'task_completed')
    const primary = jobs.filter(job => job.owner === expected.asyncOwner)
    const job = primary[0]
    const review = jobs.find(other => other !== job)
    const validChain = primary.length === 1 && (jobs.length === 1 ||
      (jobs.length === 2 && review?.id?.startsWith('task-review-') &&
        review.parentTaskId === job.id && !!job.chainId && review.chainId === job.chainId &&
        review.owner === job.requester && review.requester === job.owner))
    const matched = deliveries.length === jobs.length && jobs.every(task => {
      const notices = deliveries.filter(item => item.taskId === task.id)
      return task.status === 'completed' && !!task.id && !!task.result?.trim() &&
        notices.length === 1 && notices[0].fromBotName === task.owner &&
        notices[0].body?.trim() === task.result.trim()
    })
    check(validChain && matched, 'Missing or mismatched task and Inbox delivery')
  }
  return failures
}
