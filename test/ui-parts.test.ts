import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { logos } from '../packages/workbench/src/features/models/logos.ts'

// Each part of the interface has one implementation. These checks name the file that owns it.
const root = join(import.meta.dirname, '../packages/workbench/src')
const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter(file => /\.tsx?$/.test(file) && !file.startsWith('styles'))
  .map(file => ({ name: file.replaceAll('\\', '/'), path: join(root, file) }))
const using = (pattern: RegExp) => files.filter(file => pattern.test(readFileSync(file.path, 'utf8')))
  .map(file => file.name).sort()

test('Windows over the workbench all use Dialog', () => {
  // The setup wizard fills the whole shell, so it has its own frame around the same behavior.
  assert.deepEqual(using(/<dialog\b/), ['components/ui/Dialog.tsx', 'features/onboarding/ButlerWizard.tsx'])
  assert.deepEqual(using(/\.showModal\(/), ['components/ui/Dialog.tsx', 'components/ui/useShellDialog.ts'])
  assert.deepEqual(using(/aria-modal/), [])
  // The enlarged picture in a conversation now also uses Dialog.
  assert.deepEqual(using(/cete_backdrop/), [])
})

test('Dropdowns are native selects and panels beside a button use Popover', () => {
  // The rest are a tooltip, a button that follows the selected text, and completion while typing.
  assert.deepEqual(using(/ popover="/), ['components/ui/Popover.tsx', 'components/ui/TooltipLayer.tsx', 'features/conversation/SelectionQuote.tsx'])
  assert.deepEqual(using(/aria-haspopup="listbox"/), ['features/agents/BotEditorModal.tsx'])
  assert.deepEqual(using(/<details[^>]*onBlur/), [])
  // Only the hover card for usage and the selection button still watch for a press outside.
  assert.deepEqual(using(/addEventListener\('(?:mousedown|pointerdown)'/), ['components/ui/TooltipLayer.tsx', 'features/conversation/SelectionQuote.tsx', 'features/sessions/SessionTelemetry.tsx'])
})

test('Buttons share one set of styles', () => {
  // A framed button, a quiet text button and an icon button. Only links in text are underlined.
  const styles = readdirSync(join(root, 'styles')).map(name => ({ name, css: readFileSync(join(root, 'styles', name), 'utf8') }))
  assert.deepEqual(styles.filter(({ css }) => /(?:\.cete_\w*(?:btn|action)|\bbutton)(?::[^{},\s]*)?(?: \w+)?\s*\{[^}]*text-decoration:\s*underline/.test(css)).map(file => file.name), [])
  // The rest are half of a card: two rows that fill its width, a member, and a name inside a message.
  assert.deepEqual([...new Set(styles.flatMap(({ css }) => css.match(/^\.cete_\w*btn\w*(?= \{)/gm) ?? []))].sort(), [
    '.cete_btn', '.cete_btn_danger', '.cete_btn_ghost', '.cete_btn_primary', '.cete_btn_sm', '.cete_btn_subtle', '.cete_btn_warning',
    '.cete_folders_add_btn', '.cete_hero_dm_btn', '.cete_hero_member_btn',
    '.cete_icon_btn', '.cete_icon_btn_xs', '.cete_md_bot_chip_btn',
  ])
})

test('Tabs and short choices use Tabs', () => {
  // The settings page lists its sections down the side, and what is open in the side panel can be closed like browser tabs.
  assert.deepEqual(using(/role="tablist"/), ['features/settings/ConfigPage.tsx', 'features/workspace/SidePanel.tsx'])
  assert.deepEqual(using(/className="cete_segment[" ]/), [])
  assert.deepEqual(using(/cete_(?:badge|modal_tab|tab_badge)\b/), [])
})

test('Questions never use the browser or system prompt', () => {
  assert.deepEqual(using(/(?:window|globalThis)\.(?:alert|confirm|prompt)\(/), [])
  // Every page and window that can lose work asks with the same words.
  assert.deepEqual(using(/Discard unsaved changes\?/).filter(file => !file.startsWith('i18n/')), ['components/ui/useDiscardGuard.tsx'])
})

test('Only providers that hand out their logo show it', () => {
  // Each entry in logos.ts links to the owner's page. An icon library cannot give that permission.
  assert.deepEqual(Object.keys(logos).sort(), ['antigravity', 'chatgpt', 'deepseek-official', 'lmstudio', 'minimax', 'moonshot', 'openrouter', 'siliconflow'])
})

test('"5 minutes ago" is written in one place', () => {
  assert.deepEqual(using(/min ago/).filter(file => !file.startsWith('i18n/')), ['components/ui/time.ts'])
})

test('Errors, warnings and confirmations use Notice', () => {
  // Settings rows show a rejected value under the field.
  assert.deepEqual(using(/role="alert"/), ['app/WorkbenchPanel.tsx', 'components/avatars/PhotoEditor.tsx', 'features/settings/rows.tsx'])
  assert.deepEqual(using(/cete_(?:banner|modal_error|tasks_err|permission_notice|saved_note|usage_notice|connect_problem)\b/), [])
})
