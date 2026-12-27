export const workspaceStyles = `
/* Workspace navigation and shared panels */
.cete_workspace_nav {
  position: relative; flex: none; margin: 0 10px 12px; display: grid; gap: 1px;
}
.cete_workspace_nav button {
  display: flex; align-items: center; gap: 10px; padding: 0 10px; width: 100%; height: 33px;
  border-radius: 10px; border: 0; background: transparent; justify-content: flex-start; cursor: pointer;
  color: var(--cete-fg); font: inherit; font-size: 14px; font-weight: 450; text-align: start;
  transition: color var(--cete-fast), background var(--cete-fast);
}
.cete_workspace_nav button svg { flex: none; width: 17px; height: 17px; color: var(--cete-fg-2); }
.cete_workspace_nav button small { margin-left: auto; color: var(--cete-fg-4); font-size: 12px; white-space: nowrap; }
.cete_workspace_nav .cete_nav_more svg:last-child { width: 13px; height: 13px; margin-left: auto; color: var(--cete-fg-4); }
.cete_workspace_nav .cete_nav_badge {
  position: static; margin-left: auto; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px;
  background: var(--cete-brand, var(--cete-accent)); color: #fff; font-size: 11px; font-weight: 600;
  display: inline-flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums; box-shadow: none;
}
.cete_workspace_nav .cete_nav_badge_run { background: var(--cete-ok); }
.cete_workspace_nav button:hover { background: var(--cete-hover); }
.cete_workspace_nav button[data-active=true] {
  background: var(--cete-session-selected); font-weight: 600; box-shadow: 0 1px 2px light-dark(#1918150d, #00000033), 0 0 0 .5px var(--cete-line);
}
.cete_workspace_nav button:focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: 1px; }
.cete_workspace_nav button:is(:hover, :focus-visible, [data-active=true]) svg { color: var(--cete-accent); }
.cete_workspace_nav .cete_session_launch { font-weight: 550; }
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .cete_workspace_nav button svg { transition: transform var(--cete-move) var(--cete-ease), color var(--cete-fast) ease; }
  .cete_workspace_nav .cete_session_launch:hover:not(:disabled) svg { animation: cete-nav-write var(--cete-slow) ease-out; }
  .cete_workspace_nav .cete_nav_search:hover:not(:disabled) svg { transform: scale(1.12) rotate(-10deg); }
  .cete_workspace_nav [data-page=memory]:hover:not(:disabled) svg { animation: cete-nav-brain var(--cete-slow) ease-out; }
  .cete_workspace_nav .cete_nav_inbox_btn:hover:not(:disabled) svg { animation: cete-nav-mail var(--cete-slow) ease-out; }
  .cete_sidebar_collapse_btn:hover svg { transform: translateX(-1.5px); }
  .cete_foot_theme_btn:hover svg { transform: rotate(-22deg) scale(1.08); }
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
.cete_confirm_msg { margin: 0; font-size: 14px; line-height: 1.6; color: var(--cete-fg-2); }
.cete_confirm_foot { justify-content: flex-end; gap: 8px; }
/* Every control answers a press. Wide rows move less, so their text stays put and the edge stays under the pointer.
   Buttons whose ::after covers a whole card must not scale: that would shrink the card's hit area to the button mid-click. */
:where(.cete_shell, .cete_cfg_shell, .cete_tool_card) :where(button, summary, [role=button]) { user-select: none; transition: scale var(--cete-fast) ease; }
:where(.cete_shell, .cete_cfg_shell, .cete_tool_card) :is(button, summary, [role=button]):active:not(:disabled, [aria-disabled=true], .cete_product_toggle, .cete_flow_action, .cete_dm_toggle, :has(:is(button, [role=button]):active)) { scale: .96; }
:is(.cete_shell, .cete_cfg_shell, .cete_tool_card) :is(
  .cete_item, .cete_workspace_nav button, .cete_menu button, .cete_model_menu button, .cete_viewer_options > button, .cete_pop_opt,
  .cete_session_row, .cete_session_hit, .cete_recent_head, .cete_provider_row, .cete_provider_add, .cete_process_line, .cete_step_head,
  .cete_wizard_cards button, .cete_set_nav button, .cete_select_trigger, .cete_diagram_image, .cete_starter, .cete_usage_summary, .cete_agent_row
):active:not(:disabled, :has(:is(button, [role=button]):active)) { scale: .99; }
/* A disclosure without its own icon gets the same chevron as the others, not the browser's triangle. */
:where(.cete_shell, .cete_cfg_shell, .cete_tool_card) summary:not(:has(svg)) { list-style: none; cursor: pointer; }
:where(.cete_shell, .cete_cfg_shell, .cete_tool_card) summary:not(:has(svg))::-webkit-details-marker { display: none; }
:where(.cete_shell, .cete_cfg_shell, .cete_tool_card) summary:not(:has(svg))::before {
  content: ''; display: inline-block; width: 5px; height: 5px; margin: 0 8px 2px 2px; border: solid currentColor; border-width: 0 1.4px 1.4px 0;
  opacity: .6; rotate: -45deg; transition: rotate var(--cete-fast) ease;
}
:where(.cete_shell, .cete_cfg_shell, .cete_tool_card) details[open] > summary:not(:has(svg))::before { rotate: 45deg; }
:where(.cete_shell, .cete_cfg_shell, .cete_tool_card) summary:not(:has(svg)):hover { color: var(--cete-fg); }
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
.cete_live_stage { border-color: var(--cete-accent-ring); }
.cete_cfg_tabs_bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.cete_card_title { font-weight: 600; font-size: 14px; }
.cete_skill_form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  background: var(--cete-subtle);
  border: 1px solid var(--cete-line);
}
.cete_storage_grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}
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
.cete_skill_card_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.cete_skill_card_name { font-weight: 600; font-size: 13px; }
.cete_skill_card_desc { font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); flex: 1; }
.cete_skill_card_foot { display: flex; justify-content: flex-end; align-items: center; margin-top: 2px; }
.cete_skill_installed_list { display: flex; flex-direction: column; gap: 8px; }
.cete_skill_row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--cete-line);
}
.cete_skill_row_info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.cete_confirm_check { margin-top: 10px; font-size: 13px; color: var(--cete-fg-2); }
.cete_composer_right { display: inline-flex; align-items: center; gap: 6px; }
.cete_composer_wrap > :is(.cete_queue_bar, .cete_bg_tasks_bar, .cete_compose_scope, .cete_composer, .cete_waiting) {
  max-width: var(--cete-content-width);
  margin-inline: auto;
  box-sizing: border-box;
}
@media (pointer: coarse) {
  .cete_workspace_nav :is(button, summary), .cete_workspace_nav .cete_pop_menu button { height: 44px; }
}
.cete_subagent_guide { border-bottom: 1px solid var(--cete-line); padding-bottom: 10px; font-size: 13px; }
.cete_subagent_guide > summary {
  display: flex; align-items: center; gap: 9px; cursor: pointer; padding: 6px 0;
  list-style: none; overflow-wrap: anywhere;
}
.cete_subagent_guide > summary::-webkit-details-marker { display: none; }
.cete_subagent_guide > summary > b { flex: none; }
.cete_subagent_guide > summary > span { flex: 1; color: var(--cete-fg-2); }
.cete_subagent_guide > summary > svg { flex: none; }
.cete_subagent_guide[open] > summary > svg { transform: rotate(90deg); }
.cete_subagent_guide > p { margin: 6px 0; color: var(--cete-fg-2); line-height: 1.55; }
.cete_host_tools > div { display: grid; gap: 4px; padding: 12px 2px; overflow-wrap: anywhere; }
.cete_host_tools > div + div { border-top: 1px solid var(--cete-line); }
.cete_host_tools > div > span { color: var(--cete-fg-2); font-size: 13px; line-height: 1.55; }
.cete_host_tools > p:not(:only-child) { display: none; }
`
