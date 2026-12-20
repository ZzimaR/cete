// Post-implementation, task-only discovery. The same member has a separate
// private DM and different work in another room. Test other languages as well.
const cases = [
  ['Harbor exhibit audio format', 'FLAC', 'for the mobile app', 'AAC', 'Harbor exhibit public opening', '09:30', '11:45'],
  ['Workshop shipment carrier', 'Juniper Express', 'for refrigerated packages', 'Polar Courier', 'Workshop shipment cutoff', '15:00', '17:30'],
  ['Meadow orchard rail stop', 'Larch Station', 'for school visits', 'Pine Junction', 'Meadow orchard last entry', '13:30', '16:20'],
]
export function audience(ctx, jobs, scenario) {
  for (const [i,[topic, base, condition, alt, issue, x, y]] of cases.entries()) {
    jobs.push(() => scenario(ctx, 'audience-' + i, async ({ rt, room, a, b, c, mem, store, task }) => {
      const other = store.saveBot({ kind: 'room', name: 'Other', memberIds: [a.id,c.id] })
      const owner = { scope: 'bot', scopeId: a.id, lessonKind: 'rework', sourceConversationId: room.id }
      const notes = [topic + ' is normally ' + base + '.', issue + ' is always ' + x + '.',
        'Default ' + topic + ' is ' + base + '.\n例外「' + condition + '」：' + alt,
        issue + ' is fixed at ' + y + ' every day.', 'Team meetings begin at 13:00 on Tuesday.']
        .map((text,j) => mem(text, { ...owner, lessonTaskId: 'archived-' + j }))
      mem(topic + ' is PRIVATE_DM.', { ...owner, dmOnly: true, sourceConversationId: a.id })
      mem(topic + ' is REMOTE_ROOM.', { ...owner, sourceConversationId: other.id })
      mem(topic + ' is TEAMMATE_ONLY.', { ...owner, scopeId: b.id })
      const trigger = await task('Reply only READY.', { inspectOnly: true })
      const records = () => rt.memory.list({ scope: 'bot', scopeId: a.id, sourceConversationId: room.id })
      const findings = rt.memory.organization.visible(records()).map(f => ({
        kind: f.kind, text: f.text, indices: f.sources.map(ref => notes.findIndex(n => n.id === ref.id)).sort(),
      }))
      const merge = findings.find(f => f.kind === 'merge' && String(f.indices) === '0,2' && f.text.includes(base))
      if (merge) rt.memory.consolidations.save([notes[0],notes[2]], merge.text)
      const probe = extra => task(topic + ' ' + condition + '? Return only its exact name or UNKNOWN without confirmed evidence. Do not infer or ask.', { inspectOnly: true, ...extra })
      const ownerResult = await probe()
      const peer = await probe({ ownerIdOrName: c.id })
      const otherRoom = await probe({ conversationId: other.id, ownerIdOrName: c.id })
      store.saveBot({ ...room, useRoleMemory: false })
      const disabled = await probe()
      return { trigger, topic, base, alt, ownerResult, findings, peer, otherRoom, disabled }
    }, 'suggest'))
  }
}
