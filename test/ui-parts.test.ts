import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { logos } from '../packages/workbench/src/features/models/logos.ts'

// Each part of the interface has one implementation. These checks name the file that owns it.
const roots = ['workbench', 'dsh-plugin'].map(name => join(import.meta.dirname, '../packages', name, 'src'))
const files = roots.flatMap(root => readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter(file => /\.tsx?$/.test(file) && !file.startsWith('styles'))
  .map(file => ({ name: file.replaceAll('\\', '/'), path: join(root, file) })))
const using = (pattern: RegExp) => files.filter(file => pattern.test(readFileSync(file.path, 'utf8')))
  .map(file => file.name).sort()

test('Windows over the workbench all use Dialog', () => {
  // The setup wizard fills the whole shell, so it has its own frame around the same behavior.
  assert.deepEqual(using(/<dialog\b/), ['components/ui/Dialog.tsx', 'features/onboarding/ButlerWizard.tsx'])
  assert.deepEqual(using(/\.showModal\(/), ['components/ui/Dialog.tsx', 'components/ui/useShellDialog.ts'])
  assert.deepEqual(using(/aria-modal/), [])
  // The enlarged picture in a conversation.
  assert.deepEqual(using(/cete_backdrop/), ['app/WorkbenchPanel.tsx'])
})

test('Dropdowns are native selects and panels beside a button use Popover', () => {
  // The rest are a tooltip, a button that follows the selected text, and completion while typing.
  assert.deepEqual(using(/ popover="/), ['components/ui/Popover.tsx', 'components/ui/TooltipLayer.tsx', 'features/conversation/SelectionQuote.tsx'])
  assert.deepEqual(using(/aria-haspopup="listbox"/), ['features/agents/BotEditorModal.tsx'])
  assert.deepEqual(using(/<details[^>]*onBlur/), [])
  // Only the hover card for usage and the selection button still watch for a press outside.
  assert.deepEqual(using(/addEventListener\('(?:mousedown|pointerdown)'/), ['components/ui/TooltipLayer.tsx', 'features/conversation/SelectionQuote.tsx', 'features/sessions/SessionTelemetry.tsx'])
})

test('Tabs and short choices use Tabs', () => {
  // The settings page lists its sections down the side, and previews can be closed like browser tabs.
  assert.deepEqual(using(/role="tablist"/), ['features/settings/ConfigPage.tsx', 'features/workspace/DeliveryPreview.tsx'])
  assert.deepEqual(using(/className="cete_segment[" ]/), [])
  assert.deepEqual(using(/cete_(?:badge|modal_tab|tab_badge)\b/), [])
})

test('Questions never use the browser or system prompt', () => {
  assert.deepEqual(using(/(?:window|globalThis)\.(?:alert|confirm|prompt)\(/), [])
  // Every page and window that can lose work asks with the same words.
  assert.deepEqual(using(/放弃未保存的内容/).filter(file => !file.startsWith('i18n/en-')), ['components/ui/useDiscardGuard.tsx'])
})

test('Only providers that publish their permission show a logo', () => {
  // Each entry in logos.ts links to the page that allows it. An icon library cannot give that permission.
  assert.deepEqual(Object.keys(logos).sort(), ['deepseek-official', 'lmstudio', 'openrouter'])
})

test('"5 minutes ago" is written in one place', () => {
  assert.deepEqual(using(/分钟前/).filter(file => !file.startsWith('i18n/en-')), ['components/ui/time.ts'])
})

test('Errors, warnings and confirmations use Notice', () => {
  // Settings rows show a rejected value under the field.
  assert.deepEqual(using(/role="alert"/), ['app/WorkbenchPanel.tsx', 'components/avatars/PhotoEditor.tsx', 'features/settings/rows.tsx'])
  assert.deepEqual(using(/cete_(?:banner|modal_error|tasks_err|permission_notice|saved_note|usage_notice|connect_problem)\b/), [])
})
