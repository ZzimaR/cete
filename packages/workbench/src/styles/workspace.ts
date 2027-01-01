export const workspaceStyles = `
/* Workspace navigation and shared panels */
.cete_workspace_nav {
  position: relative; flex: none; margin: 0 var(--cete-row-x) 8px; padding-bottom: 10px; border-bottom: 1px solid var(--cete-line);
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 4px; container: nav / inline-size;
}
.cete_workspace_nav > button {
  position: relative;
  display: flex; align-items: center; gap: var(--cete-row-gap); padding: 0 4px 0 var(--cete-row-pad);
  min-width: 0; width: 100%; height: var(--cete-row-h); white-space: nowrap;
  border-radius: 8px; border: 0; background: transparent; justify-content: flex-start; cursor: pointer;
  color: var(--cete-fg); font: inherit; font-size: 13px; font-weight: 450; text-align: start;
  transition: color var(--cete-fast), background var(--cete-fast);
}
/* Leave the saved order intact. Give the first action the full row when there is an odd one out. */
.cete_workspace_nav > button:first-child:nth-last-of-type(odd) { grid-column: 1 / -1; }
.cete_workspace_nav > button[data-shortcut]:first-child:nth-last-of-type(odd) {
  padding-right: 10px; margin-bottom: 4px; background: var(--cete-surface); box-shadow: var(--cete-outline), var(--cete-control-shadow);
}
.cete_workspace_nav > button[data-shortcut]:first-child:nth-last-of-type(odd):hover { background: var(--cete-hover); }
.cete_workspace_nav > button[data-shortcut]:first-child:nth-last-of-type(odd)::after {
  content: attr(data-shortcut); margin-left: auto; color: var(--cete-fg-3); font-size: 11px; font-weight: 400;
}
@container nav (max-width: 219px) {
  .cete_workspace_nav > button { grid-column: 1 / -1; }
}
.cete_workspace_nav > button svg { flex: none; width: 16px; height: 16px; margin-inline: calc((var(--cete-row-lead) - 16px) / 2); color: var(--cete-fg-2); }
.cete_nav_overflow > hr { border: 0; border-top: 1px solid var(--cete-line); margin: 4px 8px; }
.cete_nav_badges { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; pointer-events: none; }
.cete_workspace_nav > button:has(.cete_nav_badges) { padding-right: 2px; }
.cete_workspace_nav .cete_nav_badge {
  min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px;
  background: var(--cete-brand); color: var(--cete-canvas); font-size: 11px; font-weight: 600; line-height: 14px;
  display: inline-flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums; pointer-events: none;
}
.cete_workspace_nav .cete_nav_badge_need { background: var(--cete-amber); color: var(--cete-canvas); }
.cete_workspace_nav > button:hover { background: var(--cete-hover); }
.cete_workspace_nav > button:is([data-active=true], [aria-expanded=true]) { background: var(--cete-selected-rail); }
.cete_workspace_nav > button:focus-visible { outline: 2px solid var(--cete-focus); outline-offset: -2px; }
.cete_workspace_nav > button:is(:hover, :focus-visible, [data-active=true]) svg { color: var(--cete-brand); }
@media (max-height: 520px) and (hover:hover) {
  .cete_workspace_nav { margin-bottom: 4px; }
  .cete_workspace_nav > button { height: 28px; }
}
.cete_workspace_modal .cete_modal_head { padding-bottom: 18px; }
.cete_workspace_modal .cete_modal_body { padding-top: 10px; scrollbar-gutter: stable; }
.cete_workspace_result {
  border: 1px solid var(--cete-line);
  border-radius: 10px;
  padding: 6px 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  display: grid;
  gap: 4px;
  width: 100%;
  overflow-wrap: anywhere;
}
button.cete_workspace_result { cursor: pointer; }
button.cete_workspace_result:hover { background: color-mix(in srgb, var(--cete-fg) 8%, transparent); }
.cete_confirm_modal { width: min(400px, calc(100vw - 28px)); }
.cete_confirm_msg { margin: 0; white-space: pre-line; overflow-wrap: anywhere; font-size: 14px; line-height: 1.6; color: var(--cete-fg-2); }
.cete_confirm_foot { justify-content: flex-end; gap: 8px; }
:where(.cete_shell, .cete_cfg_shell) :where(button, [role=button], summary) { user-select: none; }
/* A disclosure without its own icon gets the same chevron as the others, not the browser's triangle. */
:where(.cete_shell, .cete_cfg_shell) summary:not(:has(svg)) { list-style: none; cursor: pointer; }
:where(.cete_shell, .cete_cfg_shell) summary:not(:has(svg))::-webkit-details-marker { display: none; }
:where(.cete_shell, .cete_cfg_shell) summary:not(:has(svg))::before {
  content: ''; display: inline-block; width: 5px; height: 5px; margin: 0 8px 2px 2px; border: solid currentColor; border-width: 0 1.4px 1.4px 0;
  opacity: .6; rotate: -45deg; transition: rotate var(--cete-fast) ease;
}
:where(.cete_shell, .cete_cfg_shell) details[open] > summary:not(:has(svg))::before { rotate: 45deg; }
:where(.cete_shell, .cete_cfg_shell) summary:not(:has(svg)):hover { color: var(--cete-fg); }
.cete_collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows var(--cete-move) ease, opacity var(--cete-fast) ease;
}
.cete_collapse[data-open='true'] {
  grid-template-rows: 1fr;
  opacity: 1;
}
.cete_collapse_inner {
  overflow: hidden;
  min-height: 0;
}
.cete_user_actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 4px;
  opacity: 0;
  transition: opacity var(--cete-fast) ease;
}
.cete_turn:hover .cete_user_actions,
.cete_user_actions:focus-within {
  opacity: 0.85;
}
.cete_user_actions .cete_icon_btn { width: 24px; height: 24px; }
.cete_edit_inline { display: flex; flex-direction: column; gap: 8px; min-width: 240px; }
.cete_edit_inline_acts { display: flex; justify-content: flex-end; gap: 6px; }
.cete_skill_card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  transition: border-color var(--cete-fast) ease, transform var(--cete-fast) ease;
}
.cete_skill_card:hover { border-color: var(--cete-line-strong); }
.cete_skill_card_desc { font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); flex: 1; }
.cete_confirm_check { margin-top: 10px; font-size: 13px; color: var(--cete-fg-2); }
.cete_composer_right { display: inline-flex; align-items: center; gap: 6px; }
.cete_composer_wrap > :is(.cete_queue_bar, .cete_bg_tasks_bar, .cete_compose_scope, .cete_composer, .cete_waiting) {
  max-width: var(--cete-content-width);
  margin-inline: auto;
  box-sizing: border-box;
}
@media (pointer: coarse) {
  .cete_workspace_nav > button { height: 44px; }
}
.cete_host_tools > div { display: grid; gap: 4px; padding: 12px 2px; overflow-wrap: anywhere; }
.cete_host_tools > div + div { border-top: 1px solid var(--cete-line); }
.cete_host_tools > div > span { color: var(--cete-fg-2); font-size: 13px; line-height: 1.55; }
.cete_host_tools > p:not(:only-child) { display: none; }
`
