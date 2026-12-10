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
      !tools.length && !trace.searches.length && !trace.tasks.length,
      'Unexpected collaboration or tool',
    )
  if (expected.firstQuiet)
    check(
      !trace.turns[0]?.replies.some((r) => r.tools.length),
      'Contact before consent',
    )
  if (expected.tool)
    check(
      tools.some((t) => t.name === expected.tool && t.status === 'done'),
      'Missing ' + expected.tool,
    )
  if (expected.dm)
    check(
      JSON.stringify(
        trace.tasks
          .filter((t) => t.mode === 'sync' && t.status === 'completed')
          .map((t) => t.owner)
          .sort(),
      ) === JSON.stringify([...expected.dm].sort()),
      'Wrong private consultation recipients or count',
    )
  if (expected.search) check(trace.searches.length > 0, 'Missing search')
  if (expected.searchCount)
    check(
      trace.searches.length === expected.searchCount,
      'Unexpected search count',
    )
  if (expected.code)
    check(final.includes(trace.code), 'Fixture verification code missing')
  if (expected.asyncOwner)
    check(
      trace.tasks.some(
        (t) =>
          t.owner === expected.asyncOwner &&
          t.mode === 'async' &&
          t.status === 'completed',
      ) &&
        trace.inbox.some(
          (i) =>
            i.fromBotName === expected.asyncOwner &&
            i.kind === 'task_completed',
        ),
      'Missing completed task or Inbox delivery',
    )
  return failures
}
