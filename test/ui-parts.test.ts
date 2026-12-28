import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

// Each part of the interface has one implementation. These checks name the file that owns it.
const root = join(import.meta.dirname, '../src/client')
const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter(file => /\.tsx?$/.test(file) && !file.startsWith('styles')).map(file => file.replaceAll('\\', '/'))
const using = (pattern: RegExp) => files.filter(file => pattern.test(readFileSync(join(root, file), 'utf8'))).sort()

test('Windows over the workbench all use Dialog', () => {
  // The setup wizard fills the whole shell, so it has its own frame around the same behavior.
  assert.deepEqual(using(/<dialog\b/), ['ButlerWizard.tsx', 'Dialog.tsx'])
  assert.deepEqual(using(/\.showModal\(/), ['Dialog.tsx', 'workbench/useShellDialog.ts'])
  assert.deepEqual(using(/aria-modal/), [])
  // The enlarged picture in a conversation.
  assert.deepEqual(using(/cete_backdrop/), ['WorkbenchPanel.tsx'])
})

test('Dropdowns are native selects and panels beside a button use Popover', () => {
  // The rest are a tooltip, a button that follows the selected text, and completion while typing.
  assert.deepEqual(using(/ popover="/), ['Popover.tsx', 'TooltipLayer.tsx', 'workbench/SelectionQuote.tsx'])
  assert.deepEqual(using(/aria-haspopup="listbox"/), ['BotEditorModal.tsx'])
  assert.deepEqual(using(/<details[^>]*onBlur/), [])
  // Only the hover card for usage and the selection button still watch for a press outside.
  assert.deepEqual(using(/addEventListener\('(?:mousedown|pointerdown)'/), ['TooltipLayer.tsx', 'workbench/SelectionQuote.tsx', 'workbench/SessionTelemetry.tsx'])
})

test('Tabs and short choices use Tabs', () => {
  // The settings page lists its sections down the side, and previews can be closed like browser tabs.
  assert.deepEqual(using(/role="tablist"/), ['ConfigPage.tsx', 'DeliveryPreview.tsx'])
  // The workbench panel still marks up one segment by hand.
  assert.deepEqual(using(/className="cete_segment[" ]/).filter(file => file !== 'WorkbenchPanel.tsx'), [])
  assert.deepEqual(using(/cete_(?:badge|modal_tab|tab_badge)\b/), [])
})

test('"5 minutes ago" is written in one place', () => {
  assert.deepEqual(using(/分钟前/).filter(file => !file.startsWith('en-')), ['workbench/display.tsx'])
})
