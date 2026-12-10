import assert from 'node:assert/strict'
import test from 'node:test'
import { score } from '../evals/score.mjs'
import { scenarios } from '../evals/scenarios.mjs'

test('live evaluation cases have unique IDs and runnable suites', () => {
  assert.equal(new Set(scenarios.map((s) => s.id)).size, scenarios.length)
  assert.ok(scenarios.every((s) => s.inputs.length && s.suite))
})

test('weather evidence must support the temperature quoted in the final answer', () => {
  const reply = {
    name: 'Lumi',
    text: '14–18°C，小雨。',
    status: 'done',
    tools: [],
  }
  const trace = {
    inputs: ['天气'],
    turns: [{ replies: [reply] }],
    searches: [],
    tasks: [],
    inbox: [],
  }
  assert.ok(score({ noWeather: true }, trace).length)
  trace.searches.push({ tool: 'web_search' })
  assert.deepEqual(score({ noWeather: true }, trace), [])
  reply.text = '35°C'
  assert.ok(score({ noWeather: true }, trace).length)
})

test('public silence passes only for a processed request and successful execution', () => {
  const trace = {
    inputs: ['谢谢'],
    turns: [{ replies: [] }],
    tasks: [],
    searches: [],
  }
  assert.deepEqual(score({ who: [] }, trace), [])
  assert.ok(score({ who: [] }, { ...trace, error: 'provider failure' }).length)
})
