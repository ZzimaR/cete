# Interface guide

How Cete's interface looks and behaves. Read it before you add or change something a person sees. Tests check the parts that a program can check, and the files they name are the source of truth.

## Direction

Calm, dense and plain. The conversation is the main thing on every page, and everything around it stays quiet.

- **Leave out what does not help.** Before adding an element, ask what gets worse without it. No decoration, no second label for the same thing, no box around a box.
- **Separate with space first,** then with one hairline. Use a card only for something that stands on its own, such as a file change or a question.
- **One thing stands out per view.** A page or window has at most one filled button.
- **Nothing moves under the pointer.** A hover, a count or a longer name must not shift the text around it.

## Shared parts

Each part has one implementation, and `test/ui-parts.test.ts` fails when a second one appears. Extend the part when it lacks something.

| Need | Use |
| --- | --- |
| Window | `Dialog.tsx` |
| Panel beside a button | `Popover.tsx` |
| Menu | `Menu.tsx` |
| Dropdown | Native select, or `CeteSelect` in `ui.tsx` for a picture or second line |
| Error, warning or confirmation | `Notice.tsx`. Only the icon carries color, and buttons go into `actions` |
| Tabs and short choices | `Tabs.tsx`: `segment` inside a page, `line` across a page or window, `rail` for icons beside a list. A long rail scrolls and fades by itself |
| Reasoning strength in a chat | `EffortDial` in `ComposerControls.tsx` |
| Everything that can be changed about one model | `ModelTuning.tsx`. Each setting has a “Default” that follows the provider |
| On or off | `Switch` and `Toggle` in `rows.tsx` |
| List whose highlight follows the pointer | `data-glide` on a list of `cete_menu_row` inside `Popover.tsx` |
| Choosing a model | `ModelBrowser.tsx` |
| Logo of a provider | `ProviderMark.tsx`. Use a logo only where its owner hands it out and does not ask for approval first |
| What is left of a plan | `PlanUsage.tsx`: `PlanBadge` at a glance, `PlanLimits` for every limit |
| Plugin card and its page | `PluginCards.tsx` |
| Files, terminals, pages and lists beside a chat | A section of `SidePanel.tsx`, described in `useInspector.ts` |
| Empty page | `Empty` in `ui.tsx` |
| Relative time | `relativeTime` in `time.ts` |
| Icon | `Icon` in `icons.tsx`, and `FileIcon` for a file or folder |

## Buttons

| Class | Use | Height |
| --- | --- | --- |
| `cete_btn` | An action in a window, form or page | 32 px |
| `cete_btn cete_btn_primary` | The one action the view is for | 32 px |
| `cete_btn cete_btn_sm` | An action in a row, card or notice | 28 px |
| `cete_btn cete_btn_danger` | Deletes or stops something that cannot be brought back | 32 or 28 px |
| `cete_btn cete_btn_subtle` | A quiet secondary action without an outline | 32 or 28 px |
| `cete_text_action` | A quiet action in or under text, such as “Show all” | 28 px |
| `cete_icon_btn` | A familiar action with an icon alone. Needs `title` and `aria-label` | 28 px |

- **A button has an outline.** Use the page surface and the 1 px `--cete-outline` for secondary actions. The primary action uses `--cete-accent` against `--cete-on-accent`. Keep the stronger `--cete-border-input` available where the outline is the only way to recognize an input.
- **One place to look for the current session.** Highlight one row in the tree. Keep the parent neutral when the child is selected. Show member actions for the current session and a count for other sessions. Open the side panel for history, dependencies and controls.
- **A chosen row has a plate and no line or accent bar.** This holds for sessions, navigation, settings sections, providers, models and file tabs. The plate stands out from what lies behind it: `--cete-selected-rail` in the sidebar and the settings navigation, `--cete-selected` on a page, in a window or a menu. `--cete-hover` is weaker and only follows the pointer.
- **Settings and the Agent page auto-save.** Edits take effect with a quiet status note in the header rather than a floating Save bar. Only creation modals and room editors require an explicit Save button.
- **Discoverable actions.** Session rows expose a hover/focus `⋯` menu trigger alongside right-click, and sending while a reply is active offers both queuing and interrupting (`Alt+Enter`).
- **Compact in-stream AI cards.** Approvals use neutral borders and fold long non-diff details; agent checklists (`TodoList`) live inline inside the conversation turn; composer hints stay in the input placeholder so they disappear when typing.
- **Short choices are a gray track with a raised thumb.** That is `segment` in `Tabs.tsx`.
- Place buttons with the class of their container. Do not give one button its own height, corner, color or font size.
- A button starts with a verb and says what happens. Only links inside text are underlined.
- In a window, the main action is last, on the right.

## Scale

- **Type:** 11, 12, 13, 14, 16, 20 and 24 px. Controls and lists are 13, titles of rows and panels 14, notes 12. Message text follows the size the reader picks.
- **Corners:** 4 px for badges, 6 px for controls and rows, 8 px for cards and menus, 10–12 px for windows and the message box, 999 px for round ones.
- **Space:** 4, 6, 8, 12, 16, 24 and 32 px. Rows that belong together are closer to each other than to the next group.
- **Color:** only theme variables. Text uses `--cete-fg` to `--cete-fg-4` by importance, surfaces follow the four-level hierarchy (`--cete-surface-sunken`, `--cete-surface-default`, `--cete-surface-raised`, `--cete-surface-overlay`), and the pointer uses `--cete-hover`. Warning, error and success colors mark a state and never decorate.
- **Motion:** `--cete-fast` for color and hover, `--cete-move` with `--cete-ease` for state transitions and modals, `--cete-slow` for gentle accents. Respect reduced motion. Menus fade and never change size as they open.
- **Scrolling:** a page has one scrollbar. Give a list inside it its full height, and keep what must stay in view with `position: sticky`. The bar of a full-height page starts below the window buttons.

`test/style-scale.test.ts` and `test/palette.test.ts` check type, corners, motion and color.

## States

Every control has a hover, a visible keyboard focus and a disabled look. Lists and pages also need these:

- **Loading** keeps the layout in place and says what is loading only when it takes a while.
- **Empty** says what will appear and how to get there.
- **Failed** says what happened and what to do next, with the button that does it.

## Windows of any size

- The window can be as narrow as 420 px. Check 420, 640, 900 and 1360 px.
- A panel that leaves the conversation less than 390 px takes its whole place instead of squeezing it.
- The top right of the window belongs to the system's own buttons. `data-window-drag` marks what moves the window; modals and popovers always set `no-drag`, and tall dialogs stay symmetrically clear of the 51 px native title-bar overlay on Windows and Linux.
- Long names are cut with an ellipsis and stay readable in `title`.

## Words

- Use the [localization guide](../../docs/localization.md) for source strings and terminology. Check both languages in light and dark modes, including narrow windows. English is often longer.
- Say what the person can do or see. Keep names of tools, files and internal states out of it.
- Use the same word for the same thing on every page.

## Before you finish

Run `pnpm run desktop:test:ui`. Look at the changed pages in light, dark and English, and in a narrow window, and show the screenshots in the pull request.
