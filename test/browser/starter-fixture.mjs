// These suites use a disposable host and exercise a particular existing team.
export async function prepareCouncil(page) {
  const changed = await page.evaluate(async () => {
    const { bots } = await (await fetch('/api/cete/bots')).json()
    if (bots.some(bot => bot.id === 'room-council')) return false
    const response = await fetch('/api/cete/starters', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'room-council' }),
    })
    if (!response.ok) throw new Error('Could not prepare the council fixture')
    return true
  })
  if (changed) await page.reload()
}

/** Starters only appear once a model can answer. The disposable host has no key, so report its models as available. */
export async function connectModel(page) {
  await page.route('**/api/cete/status', async route => {
    const response = await route.fetch()
    const status = await response.json()
    for (const model of status.models) {
      model.available = true
      delete model.unavailableReason
    }
    await route.fulfill({ response, json: status })
  })
}

/** Drops route handlers first, so a request still in flight cannot fail a finished test. */
export async function closeBrowser(browser) {
  for (const context of browser.contexts()) {
    for (const page of context.pages()) await page.unrouteAll({ behavior: 'ignoreErrors' })
  }
  await browser.close()
}
