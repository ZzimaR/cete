import assert from 'node:assert/strict'
import test from 'node:test'
import { roomTurns, settings, settingValue, withinLimits, type SettingKey } from '../packages/contracts/src/settings.ts'
import { readCeteConfig } from '../packages/core/src/config.ts'
import { Config } from '../packages/dsh-plugin/lib/index.js'

const keys = Object.keys(settings) as SettingKey[]

test('every general setting reaches the host configuration and the plugin form', () => {
  assert.deepEqual(Object.keys(readCeteConfig()), keys)
  assert.deepEqual(Object.keys(Config.dict!).sort(), [...keys].sort())
  for (const key of keys) assert.equal(readCeteConfig()[key], settings[key].default)
})

test('unusable settings take the default and numbers stay within their limits', () => {
  const config = readCeteConfig({
    maxAttachmentMb: { get: () => 60 }, maxHistoryMessages: 9000, defaultTimeoutSec: 'soon',
    enableAgentMode: { get: () => false }, semanticRecall: null, memoryWritePolicy: 'everything', backgroundModelMode: ' off ',
  })
  assert.equal(config.maxAttachmentMb, 60)
  assert.equal(config.maxHistoryMessages, settings.maxHistoryMessages.max)
  assert.equal(config.defaultTimeoutSec, settings.defaultTimeoutSec.default)
  assert.equal(config.enableAgentMode, false)
  assert.equal(config.semanticRecall, false)
  assert.equal(config.memoryWritePolicy, 'suggest')
  assert.equal(config.backgroundModelMode, 'off')
  assert.equal(settingValue('memoryAtlas', 'true'), false)
  assert.deepEqual([undefined, 0, 1, 7.6, 99].map(value => withinLimits(value, roomTurns)), [8, 8, 1, 8, 16])
})
