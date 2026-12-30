export const workspaceStyles = `
/* Workspace navigation and shared panels */
.cete_workspace_nav {
  position: relative; flex: none; margin: 0 var(--cete-row-end) 12px var(--cete-row-x); display: grid; gap: 1px;
}
.cete_workspace_nav button {
  position: relative;
  display: flex; align-items: center; gap: var(--cete-row-gap); padding: 0 var(--cete-row-pad); width: 100%; height: var(--cete-row-h);
  border-radius: 8px; border: 0; background: transparent; justify-content: flex-start; cursor: pointer;
  color: var(--cete-fg); font: inherit; font-size: 14px; font-weight: 450; text-align: start;
  transition: color var(--cete-fast), background var(--cete-fast);
}
.cete_workspace_nav button[data-group-break=true] { margin-top: 8px; }
.cete_workspace_nav button[data-group-break=true]::after {
  content: ''; position: absolute; left: var(--cete-row-pad); right: var(--cete-row-pad); top: -4px; height: 1px; background: var(--cete-line); pointer-events: none;
}
.cete_workspace_nav button svg { flex: none; width: 16px; height: 16px; margin-inline: calc((var(--cete-row-lead) - 16px) / 2); color: var(--cete-fg-2); }
.cete_workspace_nav button small { margin-left: auto; color: var(--cete-fg-3); font-size: 12px; white-space: nowrap; }
.cete_nav_badges { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; pointer-events: none; }
.cete_nav_live_dot { width: 6px; height: 6px; border-radius: 50%; background: var(--cete-ok); animation: cete_pulse 1.8s ease-in-out infinite; }
.cete_workspace_nav .cete_nav_badge {
  min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px;
  background: var(--cete-brand); color: var(--cete-canvas); font-size: 11px; font-weight: 600; line-height: 14px;
  display: inline-flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums; pointer-events: none;
}
.cete_workspace_nav .cete_nav_badge_need { background: var(--cete-amber); color: var(--cete-canvas); }
.cete_workspace_nav .cete_nav_badge_run { background: var(--cete-ok); }
.cete_workspace_nav button:hover { background: var(--cete-hover); }
.cete_workspace_nav button[data-active=true] { background: var(--cete-selected-rail); }
.cete_workspace_nav button[data-active=true]::before {
  content: ''; position: absolute; left: 0; top: 7px; bottom: 7px; width: 3px; border-radius: 999px; background: var(--cete-brand);
}
@media (prefers-reduced-motion: no-preference) {
  :is(.cete_workspace_nav button[data-active=true], .cete_item[data-selected='true'], .cete_session_row[aria-current=true])::before {
    animation: cete_rail_bar var(--cete-fast) var(--cete-ease) both;
  }
  @keyframes cete_rail_bar { from { transform: scaleY(0.35); opacity: 0; } }
}
.cete_workspace_nav button:focus-visible { outline: 2px solid var(--cete-focus); outline-offset: -2px; }
.cete_workspace_nav button:is(:hover, :focus-visible, [data-active=true]) svg { color: var(--cete-brand); }
@media (hover: hover) {
  .cete_workspace_nav button small { opacity: 0; transition: opacity var(--cete-fast) ease; }
  .cete_workspace_nav button:is(:hover, :focus-visible) small { opacity: 1; }
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .cete_workspace_nav button svg { transition: transform var(--cete-move) var(--cete-ease), color var(--cete-fast) ease; }
  .cete_workspace_nav .cete_session_launch:hover:not(:disabled) svg { animation: cete-nav-write var(--cete-slow) ease-out; }
  .cete_workspace_nav .cete_nav_search:hover:not(:disabled) svg { transform: scale(1.12) rotate(-10deg); }
  .cete_workspace_nav [data-page=memory]:hover:not(:disabled) svg { animation: cete-nav-brain var(--cete-slow) ease-out; }
  .cete_workspace_nav .cete_nav_inbox_btn:hover:not(:disabled) svg { animation: cete-nav-mail var(--cete-slow) ease-out; }
  .cete_sidebar_collapse_btn:hover svg { transform: translateX(-1.5px); }
}
@keyframes cete-nav-write {
  0%, 100% { transform: none; }
  30% { transform: translate(1px, -1.5px) rotate(-12deg); }
  65% { transform: translate(-0.5px, 0.5px) rotate(6deg); }
}
@keyframes cete-nav-brain {
  0%, 100% { transform: scale(1); }
  45% { transform: scale(1.16); }
}
@keyframes cete-nav-mail {
  0%, 100% { transform: none; }
  35% { transform: translateY(-2px) rotate(-7deg); }
  70% { transform: translateY(0.5px) rotate(4deg); }
}
@media (max-height: 520px) and (hover:hover) {
  .cete_workspace_nav { margin-bottom: 4px; }
  .cete_workspace_nav button { height: 28px; }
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
/* Every button answers a press. Wide rows move less, so their text stays put and the edge stays under the pointer.
   The heading of a disclosure does not move at all: it stays on the page, and only its arrow turns.
   Buttons whose ::after covers a whole card must not scale: that would shrink the card's hit area to the button mid-click. */
:where(.cete_shell, .cete_cfg_shell) :where(button, [role=button]) { user-select: none; transition: scale var(--cete-fast) ease; }
:where(.cete_shell, .cete_cfg_shell) :where(summary) { user-select: none; }
:where(.cete_shell, .cete_cfg_shell) :is(button, [role=button]):active:not(:disabled, [aria-disabled=true], .cete_product_toggle, .cete_flow_action, .cete_dm_toggle, .cete_viewer_wrap button, :has(:is(button, [role=button]):active)) { scale: .96; }
:is(.cete_shell, .cete_cfg_shell) :is(
  .cete_item, .cete_workspace_nav button, .cete_menu_row,
  .cete_session_row, .cete_session_hit, .cete_recent_head, .cete_provider_row, .cete_provider_add, .cete_process_line, .cete_step_head,
  .cete_wizard_cards button, .cete_model_select, .cete_diagram_image, .cete_starter, .cete_agent_row
):active:not(:disabled, .cete_viewer_wrap button, :has(:is(button, [role=button]):active)) { scale: .99; }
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
.cete_md_task { list-style: none; display: flex; align-items: flex-start; gap: 6px; margin-left: -16px; }
.cete_md_task > input[type='checkbox'] { margin-top: 4px; accent-color: var(--cete-accent); pointer-events: none; }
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
  .cete_workspace_nav :is(button, summary) { height: 44px; }
}
.cete_host_tools > div { display: grid; gap: 4px; padding: 12px 2px; overflow-wrap: anywhere; }
.cete_host_tools > div + div { border-top: 1px solid var(--cete-line); }
.cete_host_tools > div > span { color: var(--cete-fg-2); font-size: 13px; line-height: 1.55; }
.cete_host_tools > p:not(:only-child) { display: none; }
`
