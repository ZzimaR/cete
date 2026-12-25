export const workspaceStyles = `
/* Workspace navigation and shared panels */
.cete_workspace_nav {
  display: flex;
  align-items: center;
  gap: 2px;
  margin: 0 10px 6px;
  padding: 2px;
  border-radius: 9px;
  background: transparent;
}
.cete_workspace_nav :is(button, summary) {
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--cete-fg-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease, transform 0.1s ease;
}
.cete_workspace_nav :is(button, summary):hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_workspace_nav button[data-active='true'] {
  background: var(--cete-active);
  color: var(--cete-accent);
}
.cete_workspace_nav :is(button, summary):focus-visible {
  outline: 2px solid var(--cete-accent-ring);
  outline-offset: 1px;
}
.cete_workspace_nav > button:first-child {
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
  justify-content: flex-start;
  gap: 5px;
  padding-inline: 7px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
}
.cete_workspace_nav > button:first-child > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_workspace_more {
  position: relative;
  flex: 0 0 28px;
}
.cete_workspace_more summary { display: flex; list-style: none; }
.cete_workspace_more summary::-webkit-details-marker { display: none; }
.cete_workspace_more[open] summary { background: var(--cete-hover); color: var(--cete-fg); }
.cete_workspace_more > .cete_pop_menu { left: auto; right: 0; width: 144px; }
.cete_workspace_more .cete_pop_menu button {
  width: 100%;
  flex: none;
  justify-content: flex-start;
  gap: 8px;
  padding-inline: 8px;
  font: inherit;
  font-size: 13px;
}
.cete_workspace_modal .cete_modal_head { padding-bottom: 18px; }
.cete_workspace_modal .cete_modal_body { padding-top: 10px; scrollbar-gutter: stable; }
.cete_workspace_result {
  border: 1px solid var(--cete-line);
  border-radius: 8px;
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
.cete_confirm_msg { margin: 0; font-size: 13.5px; line-height: 1.6; color: var(--cete-fg-2); }
.cete_confirm_foot { justify-content: flex-end; gap: 8px; }
.cete_btn:active:not(:disabled),
.cete_icon_btn:active:not(:disabled),
.cete_new_btn:active:not(:disabled),
.cete_send:active:not(:disabled),
.cete_workspace_nav button:active:not(:disabled) {
  transform: scale(0.97);
}
.cete_collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 0.18s ease, opacity 0.15s ease;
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
  transition: opacity 0.14s ease;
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
  transition: border-color 0.14s ease, transform 0.14s ease;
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
  border-radius: 9px;
  border: 1px solid var(--cete-line);
}
.cete_skill_row_info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.cete_confirm_check { margin-top: 10px; font-size: 12.5px; color: var(--cete-fg-2); }
.cete_composer_right { display: inline-flex; align-items: center; gap: 6px; }
.cete_composer_wrap > :is(.cete_queue_bar, .cete_bg_tasks_bar, .cete_composer, .cete_waiting) {
  max-width: var(--cete-content-width);
  margin-inline: auto;
  box-sizing: border-box;
}
.cete_nav_label { display: none; }
.cete_workspace_nav > button:not(:first-child) svg, .cete_workspace_more summary svg { width: 16px; height: 16px; }
@media (min-width: 768px) {
  .cete_workspace_nav { margin-inline: 8px; gap: 1px; padding-inline: 0; }
  .cete_workspace_nav > button[data-memory] { width: auto; flex-basis: auto; padding: 0 3px; gap: 3px; }
  .cete_workspace_nav > button[data-memory] .cete_nav_label { display: block; font-size: 12px; }
  .cete_workspace_nav > button:first-child { padding-inline: 2px; gap: 3px; }
}
@media (max-width: 767px) {
  .cete_workspace_nav {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
    padding: 4px;
  }
  .cete_workspace_nav > button,
  .cete_workspace_nav > button:first-child,
  .cete_workspace_nav .cete_workspace_more summary {
    width: 100%;
    height: 44px;
    padding: 0;
    justify-content: center;
    flex-direction: column;
    gap: 3px;
    font: inherit;
    font-size: 12px;
    line-height: 15px;
  }
  .cete_nav_label { display: block; }
  .cete_workspace_nav .cete_nav_badge { top: 1px; right: 4px; }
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
