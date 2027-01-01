export const sessionStyles = `
/* Like a server list: rooms down the left edge, the projects and sessions of the open one beside them. */
.cete_shell:has(.cete_sidebar[data-rail]) { --cete-rail-w: 64px; }
.cete_sidebar[data-rail] {
  display: grid; grid-template: auto auto minmax(0, 1fr) auto / var(--cete-rail-w) minmax(0, 1fr);
}
.cete_sidebar[data-rail] > :is(.cete_sidebar_top, .cete_sidebar_foot) { grid-column: 1 / -1; }
.cete_sidebar[data-rail] > .cete_group_rail { grid-area: 2 / 1 / 4 / 2; }
.cete_sidebar[data-rail] > .cete_sidebar_scroll { grid-area: 3 / 2; }
.cete_sidebar[data-rail] .cete_viewer { padding-left: 0; }
.cete_group_rail {
  display: flex; flex-direction: column; align-items: center; gap: 6px; padding-bottom: 12px;
  overflow-y: auto; scrollbar-width: none; border-right: 1px solid var(--cete-line);
}
.cete_group_rail hr { flex: none; width: 20px; margin: 2px 0; border: 0; border-top: 1px solid var(--cete-line-strong); }
.cete_group_rail button {
  position: relative; flex: none; display: grid; place-items: center; width: 40px; height: 40px; padding: 0;
  border: 0; border-radius: 50%; background: none; color: var(--cete-fg-2); cursor: pointer;
}
.cete_group_rail button > svg { box-sizing: content-box; padding: 10px; border-radius: 50%; background: var(--cete-hover); }
.cete_group_rail button:is(:hover, [aria-pressed=true]) > svg { background: var(--cete-active); color: var(--cete-fg); }
/* A short bar marks the tile under the pointer, a long one the open tile. */
.cete_group_rail button::before {
  content: ''; position: absolute; left: -12px; width: 3px; height: 0; border-radius: 0 999px 999px 0; background: var(--cete-fg);
  transition: height var(--cete-fast) ease;
}
.cete_group_rail button:hover::before { height: 14px; }
.cete_group_rail button[aria-pressed=true]::before { height: 28px; }
.cete_group_rail button[data-drop]::after {
  content: ''; position: absolute; inset: -5px 0 auto; height: 2px; border-radius: 999px; background: var(--cete-accent);
}
.cete_group_rail button[data-drop=after]::after { inset: auto 0 -5px; }
.cete_group_rail button > :is(.cete_unread, .cete_need) { position: absolute; top: -2px; right: -2px; margin: 0; }
.cete_group_rail button > .cete_need { top: -7px; right: -7px; }
.cete_sessions_recent { margin-bottom: 14px; overflow-anchor: none; }
.cete_sidebar .cete_sidebar_scroll {
  --cete-sidebar-scrollbar: 10px;
  padding-inline: var(--cete-row-x) calc(var(--cete-row-x) - var(--cete-sidebar-scrollbar));
  scrollbar-gutter: stable; scrollbar-width: auto;
}
.cete_shell .cete_sidebar_scroll::-webkit-scrollbar { width: var(--cete-sidebar-scrollbar); }
.cete_shell .cete_sidebar_scroll::-webkit-scrollbar-thumb {
  border: 2px solid transparent; border-radius: 10px;
  background: transparent; background-clip: padding-box;
}
.cete_sidebar:is(:hover, :focus-within) .cete_sidebar_scroll::-webkit-scrollbar-thumb {
  background-color: color-mix(in srgb, var(--cete-fg) 15%, transparent);
}
.cete_sidebar .cete_sidebar_scroll::-webkit-scrollbar-thumb:hover {
  background-color: color-mix(in srgb, var(--cete-fg) 30%, transparent);
}
@media (hover: none), (forced-colors: active) {
  .cete_sidebar .cete_sidebar_scroll { scrollbar-width: thin; }
}
.cete_recent_bar { display: flex; align-items: center; padding-right: 4px; gap: 3px; }
.cete_recent_bar { height: 32px; }
.cete_recent_bar .cete_icon_btn { flex: none; width: 26px; height: 26px; }
.cete_sidebar .cete_item {
  --cete-item-bg: var(--cete-rail);
  border-radius: 8px;
}
@media (min-width: 768px) {
  .cete_shell[data-cete-compact=true] .cete_sidebar { --cete-row-h: 32px; }
  .cete_shell[data-cete-compact=true] .cete_sidebar .cete_item { padding-block: 2px; }
  .cete_shell[data-cete-compact=true] .cete_sidebar .cete_item:has(.cete_item_sub) { padding-block: 4px; }
}
@media (hover: hover) {
  .cete_sidebar .cete_item:hover {
    --cete-item-bg: color-mix(in srgb, var(--cete-fg) 5.5%, var(--cete-rail));
    background: var(--cete-item-bg);
  }
}
.cete_sidebar .cete_item[data-selected=true] {
  --cete-item-bg: var(--cete-selected-rail);
  background: var(--cete-item-bg);
}
/* Only one selection plate, even when the current session appears in the recent list. */
.cete_sidebar:has(.cete_session_row[aria-current=true]) .cete_item[data-selected=true] {
  --cete-item-bg: var(--cete-rail);
  background: transparent;
}
@media (hover: hover) {
  .cete_sidebar:has(.cete_session_row[aria-current=true]) .cete_item[data-selected=true]:hover { background: var(--cete-hover); }
}
.cete_sidebar .cete_item[data-dragging=true] { opacity: 0.42; }
.cete_sidebar .cete_item[data-drop=before]::after,
.cete_sidebar .cete_item[data-drop=after]::after {
  content: '';
  position: absolute;
  left: 6px;
  right: 6px;
  height: 2px;
  border-radius: 999px;
  background: var(--cete-brand, var(--cete-accent));
  pointer-events: none;
  z-index: 3;
}
.cete_sidebar .cete_item[data-drop=before]::after { top: -1px; }
.cete_sidebar .cete_item[data-drop=after]::after { bottom: -1px; }
@media (hover:hover) {
  .cete_sidebar :is(.cete_recent_bar, .cete_section_head) .cete_icon_btn:not(.cete_roster_create),
  .cete_sidebar .cete_project_head .cete_icon_btn,
  .cete_sidebar .cete_item .cete_agent_mark { opacity: 0; transition: opacity var(--cete-fast) ease; }
  .cete_sidebar :is(.cete_sessions_recent,.cete_section):is(:hover,:focus-visible,:has(:focus-visible)) :is(.cete_section_head,.cete_recent_bar) .cete_icon_btn,
  .cete_sidebar .cete_section_head .cete_icon_btn[aria-pressed=true],
  .cete_sidebar .cete_project_head:is(:hover,:has(:focus-visible)) .cete_icon_btn,
  .cete_sidebar .cete_item:is(:hover,:focus-visible,:has(:focus-visible)) .cete_agent_mark { opacity: 1; }
}
/* An open list shows by itself that it is open. The arrow appears when the pointer or the keyboard gets there. */
@media (hover: hover) {
  .cete_sidebar :is(.cete_tree_toggle, :is(.cete_section_toggle, .cete_recent_head) > svg) { transition: opacity var(--cete-fast) ease; }
  .cete_sidebar .cete_item:not(:hover, :focus-visible, :has(:focus-visible)) .cete_tree_toggle[aria-expanded=true],
  .cete_sidebar :is(.cete_section_head, .cete_recent_bar):not(:hover, :has(:focus-visible)) > [aria-expanded=true] > svg { opacity: 0; }
}
@media (max-height: 520px) {
  .cete_sessions_recent { margin-bottom: 5px; }
  .cete_sidebar .cete_section + .cete_section { margin-top: 5px; }
}
.cete_recent_head, .cete_session_row, .cete_session_placeholder, .cete_session_select, .cete_session_hit, .cete_session_excerpt button {
  border: 0; display: flex; gap: 7px; align-items: center; font: inherit; font-size: 13px;
  text-align: left; background: transparent; color: var(--cete-fg); border-radius: 10px;
  width: 100%; padding: 7px 9px; min-width: 0; cursor: pointer;
}
.cete_recent_head span, .cete_session_row small, .cete_session_select svg, .cete_sessions_browser svg { flex: none; }
.cete_recent_head { flex: 1; font-size: 12px; font-weight: 450; color: var(--cete-fg-3); padding: 7px var(--cete-row-pad); gap: 5px; }
.cete_recent_head small { font-size: inherit; color: var(--cete-fg-4); }
.cete_session_row small { margin-left: auto; font-size: 11px; color: var(--cete-fg-3); }
.cete_sessions_recent svg { flex: none; }
.cete_recent_head small, .cete_session_row:not([data-global=true]) > span, .cete_session_select strong,
.cete_session_hit > *, .cete_session_excerpt span, .cete_session_filters .cete_segment_opt {
  min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.cete_session_row, .cete_session_placeholder { min-height: var(--cete-row-h); line-height: 1.4; gap: var(--cete-row-gap); padding: 5px var(--cete-row-pad); font-size: 14px; }
.cete_session_row > svg:first-child { width: 14px; height: 14px; margin-inline: calc((var(--cete-row-lead) - 14px) / 2); }
:is(.cete_session_row, .cete_session_placeholder)[data-global=true] {
  height: 46px;
  min-height: 46px;
}
.cete_shell[data-cete-compact=true] :is(.cete_session_row, .cete_session_placeholder)[data-global=true] {
  height: 44px;
  min-height: 44px;
  padding-block: 3px;
}
.cete_session_row[data-global=true] .cete_av { flex: none; margin-inline: calc((var(--cete-row-lead) - 26px) / 2); }
.cete_session_row_body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  overflow: visible !important;
}
.cete_session_row_top {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  line-height: 1.3;
}
.cete_session_row_top > svg { flex: none; color: var(--cete-fg-3); }
.cete_session_row_title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 14px;
  font-weight: 500;
}
.cete_session_row_top small {
  margin-left: auto;
  flex: none;
  font-size: 11px;
  font-weight: 450;
  color: var(--cete-fg-4);
  font-variant-numeric: tabular-nums;
}
.cete_session_row[aria-current=true] .cete_session_row_top small { color: var(--cete-fg-3); }
.cete_session_row_sub {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  margin-top: 0 !important;
  font-size: 12px !important;
  line-height: 1.25;
  font-style: normal;
  font-weight: 400;
  color: var(--cete-fg-3);
}
.cete_session_placeholder, .cete_tree_sessions[data-loading]::before { visibility: hidden; }
.cete_recent_head:hover { color: var(--cete-fg); }
.cete_session_row svg { color: var(--cete-fg-3); }
.cete_session_pin { display: inline-flex; flex: none; color: var(--cete-fg-3); }
.cete_sidebar .cete_session_pin svg { color: inherit; }
.cete_session_wrap { position: relative; min-width: 0; }
.cete_session_activity { display: grid; grid-template-columns: minmax(0,1fr); gap: 1px; margin-top: 2px; }
.cete_sessions_recent > .cete_session_activity { margin-left: calc(var(--cete-row-lead) + var(--cete-row-gap)); }
.cete_session_action {
  display: flex; align-items: center; min-width: 0; min-height: 26px; gap: 6px; padding: 3px 4px 3px var(--cete-row-pad);
  border: none; border-radius: 6px; text-align: left; background: none; color: var(--cete-fg-3);
  cursor: pointer; font: inherit; font-size: 12px;
}
.cete_session_action:hover { background: var(--cete-hover); }
.cete_session_action > svg { flex: none; }
.cete_action_text { min-width: 0; flex: 1; display: flex; align-items: baseline; gap: 6px; line-height: 1.5; }
.cete_action_text :is(strong, span) { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_action_text strong { color: var(--cete-fg); font-weight: 500; flex: none; max-width: 35%; }
.cete_session_stamp { display: inline-flex; align-items: center; gap: 4px; }
.cete_session_action i, .cete_session_stamp i, .cete_member_busy { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--cete-brand); }
.cete_session_action i { margin-inline: 3px; }
.cete_session_action[data-state=working] { color: var(--cete-fg-2); }
.cete_session_action:is([data-state=approval],[data-state=attention]) { color: var(--cete-amber); }
.cete_session_overflow { display: flex; align-items: center; gap: 4px; }
.cete_session_more {
  position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
  width: 22px; height: 22px; z-index: 2;
}
@media (hover: hover) {
  .cete_session_wrap:not(:hover, :focus-within) .cete_session_more { opacity: 0; pointer-events: none; }
  .cete_session_wrap:is(:hover, :focus-within) .cete_session_row small { opacity: 0; }
}
.cete_session_row { position: relative; }
.cete_session_row[aria-current=true] { background: var(--cete-selected-rail); color: var(--cete-accent); font-weight: 500; }
.cete_session_row[aria-current=true] svg, .cete_session_select > svg:first-child,
.cete_session_result button[aria-pressed=true] { color: var(--cete-accent); }
.cete_session_row:not([aria-current=true]):hover, .cete_session_select:hover,
.cete_session_result:hover, .cete_session_excerpt button:hover { background: var(--cete-hover); }
.cete_tree_node { display: flex; flex-direction: column; }
.cete_tree_toggle {
  flex: none;
  margin-left: auto;
  order: 1;
  align-self: center;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--cete-fg-3);
  cursor: pointer;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_tree_toggle > svg {
  display: block;
  flex: none;
}
.cete_tree_toggle:hover {
  background: color-mix(in srgb, var(--cete-fg) 12%, transparent);
  color: var(--cete-fg);
}
.cete_tree_sessions {
  container-type: inline-size;
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 1px;
  /* Session titles start below the name they belong to. */
  --cete-tree-x: calc(var(--cete-row-lead) + var(--cete-row-gap));
  margin: 1px 0 4px var(--cete-tree-x);
}
.cete_tree_sessions::before {
  content: '';
  position: absolute;
  top: 2px;
  bottom: 4px;
  left: calc(var(--cete-row-pad) + var(--cete-row-lead) / 2 - var(--cete-tree-x));
  width: 1px;
  background: color-mix(in srgb, var(--cete-fg-3) 20%, transparent);
}
/* A project's folder sits on the line, so its name and its sessions start where every other title does. */
.cete_project_group { display: flex; flex-direction: column; gap: 1px; }
.cete_project_group + .cete_project_group { margin-top: 6px; }
.cete_project_head { position: relative; display: flex; align-items: center; min-height: 26px; padding-right: 4px; }
.cete_project_toggle {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; padding: 3px var(--cete-row-pad); border: 0; border-radius: 6px;
  background: none; color: var(--cete-fg-3); font: inherit; font-size: 12px; font-weight: 500; text-align: left; cursor: pointer;
}
.cete_project_toggle:hover { color: var(--cete-fg); }
.cete_project_toggle > span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_project_toggle > svg { flex: none; }
.cete_project_toggle > svg:first-child {
  position: absolute; left: calc(var(--cete-row-pad) + var(--cete-row-lead) / 2 - var(--cete-tree-x) - 6.5px);
  box-sizing: content-box; padding-block: 5px; background: var(--cete-rail);
}
.cete_project_head > .cete_icon_btn { flex: none; width: 22px; height: 22px; }
.cete_tree_session {
  min-height: 30px;
  padding: 4px var(--cete-row-pad);
  gap: 7px;
  font-size: 13px;
  border-radius: 6px;
}
.cete_shell[data-cete-compact=true] .cete_tree_session {
  min-height: 28px;
  padding-block: 3px;
  font-size: 12px;
}
.cete_tree_session_text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.cete_tree_session_text > span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.cete_tree_session_text em {
  margin-top: 0;
  font-size: 11px;
  color: var(--cete-fg-4);
}
.cete_tree_more {
  border: none;
  background: transparent;
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 12px;
  text-align: left;
  padding: 4px var(--cete-row-pad);
  min-height: 26px;
  border-radius: 6px;
  cursor: pointer;
}
.cete_tree_more:hover {
  background: var(--cete-hover);
  color: var(--cete-accent);
}
.cete_tree_filter_bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 10px 6px;
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--cete-fg-3);
  border-bottom: 1px solid var(--cete-line);
}
.cete_tree_filter_bar .cete_text_action {
  padding: 2px 6px;
  font-size: 12px;
}
/* Let the buttons take their own width so the name ellipsizes before the first action. */
.cete_item_actions {
  display: inline-flex;
  align-items: center;
}
@media (hover: hover) {
  /* A visible disclosure must stay under the pointer when the actions appear. */
  .cete_item:has(.cete_tree_toggle) .cete_item_tail > :not(.cete_item_actions) { position: absolute; }
  .cete_item:has(.cete_tree_toggle) .cete_pin_mark { left: 6px; }
  .cete_item:not(:hover,:focus-visible,:has(:focus-visible)) .cete_item_actions {
    opacity: 0;
    pointer-events: none;
  }
  .cete_item:not(:has(.cete_tree_toggle),:hover,:focus-visible,:has(:focus-visible)) .cete_item_actions { position: absolute; }
  .cete_item:is(:hover,:focus-visible,:has(:focus-visible)) .cete_item_tail > :not(.cete_item_actions) { display: none; }
}
.cete_item_tail .cete_item_actions .cete_icon_btn {
  width: 21px;
  height: 22px;
}
.cete_session_result, .cete_session_filters, .cete_sessions_browser form {
  display: flex; align-items: center; gap: 7px; min-width: 0;
}
.cete_session_select { flex: 0 1 auto; width: auto; padding: 5px 7px; font-size: 14px; gap: 8px; }
.cete_session_select:disabled { cursor: default; background: transparent; opacity: 1; }
.cete_session_select .cete_av { flex: none; }
.cete_session_select[data-named=true] .cete_header_title { color: var(--cete-fg-2); font-size: 13px; font-weight: 500; flex-shrink: 0; max-width: min(14em, 36cqw); }
.cete_session_select strong { font-weight: 600; }
.cete_session_select .cete_crumb, .cete_session_select > svg { color: var(--cete-fg-3); }
.cete_session_clean { flex: none; display: inline-flex; gap: 4px; align-items: center; font-size: 11px; color: var(--cete-accent); }
.cete_session_folder {
  display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 32%;
  color: var(--cete-fg-3); font-size: 11px;
}
.cete_session_folder bdi { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cete_session_folder svg { flex: none; }
@container (max-width: 220px) {
  .cete_tree_session:has(.cete_session_folder) { flex-wrap: wrap; row-gap: 2px; }
  .cete_tree_session .cete_session_folder { order: 1; flex-basis: 100%; max-width: 100%; }
}
.cete_session_heading { display: flex; align-items: center; gap: 10px; font-size: 20px; font-weight: 600; overflow-wrap: anywhere; }
.cete_session_folders {
  width: min(100%, 448px); margin-block: 6px; display: grid; grid-template-columns: minmax(0, 1fr);
  gap: 4px; padding: 8px; text-align: start;
  border-radius: 12px; background: var(--cete-surface); border: 1px solid var(--cete-line);
}
.cete_session_folders[data-single] {
  width: fit-content; max-width: 100%; border: none; padding: 0; background: none;
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px;
}
.cete_session_folders[data-single] header { width: auto; padding: 0; }
.cete_session_folders[data-single] header strong, .cete_session_folders[data-single] .cete_menu_row > svg:last-child { display: none; }
.cete_session_folders[data-single] .cete_menu_row {
  order: -1; width: auto; padding: 0; background: transparent; cursor: default; color: var(--cete-fg-3);
  border-radius: 0; border-inline-end: 1px solid var(--cete-line-strong); padding-inline-end: 12px;
}
.cete_session_folders[data-single] .cete_menu_row > span { font-size: 13px; font-weight: 400; }
.cete_session_folders[data-single] .cete_menu_row small { display: none; }
.cete_session_folders[data-single] .cete_menu_row[aria-pressed=true] > svg { width: 14px; color: inherit; }
.cete_session_folders header { width: 100%; display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 4px 10px 8px; font-size: 13px; }
.cete_session_folders .cete_text_action { margin: 0 -8px 0 auto; }
.cete_session_folders .cete_menu_row { padding: 10px 12px; gap: 12px; border-radius: 10px; }
.cete_session_folders:not([data-single]) .cete_menu_row[aria-pressed=true] { background: var(--cete-selected); }
.cete_session_folders .cete_menu_row[aria-pressed=true] > svg { color: var(--cete-brand); }
.cete_session_folders .cete_menu_row > span { flex: 1; min-width: 0; font-size: 14px; font-weight: 500; }
.cete_session_folders .cete_menu_row small[dir=rtl] { text-align: left; }
.cete_session_folders .cete_menu_row small {
  display: block; font-size: 12px; color: var(--cete-fg-3); margin: 2px 0 0; font-weight: 400;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cete_session_modes { display: grid; gap: 9px; justify-items: center; margin: 4px 0 10px; }
.cete_session_modes small, .cete_group_form small { color: var(--cete-fg-3); font-size: 12px; }
.cete_compose_scope { min-inline-size: 0; margin: 0; padding: 0; border: 0; }
.cete_compose_scope:disabled { opacity: .7; pointer-events: none; }
.cete_modal.cete_sessions_browser { width: min(560px, 100%); }
.cete_modal.cete_session_search { width: min(610px, 100%); height: min(540px, 100%); }
.cete_sessions_browser:not(.cete_session_search) .cete_modal_body { gap: 12px; }
.cete_sessions_browser:not(.cete_session_search) .cete_hint { margin: 0; }
.cete_sessions_browser:not(.cete_session_search) .cete_segment { margin-bottom: 2px; }
.cete_sessions_browser:not(.cete_session_search) label { display: grid; gap: 6px; }
.cete_session_search .cete_modal_head { padding-bottom: 4px; }
.cete_session_search .cete_modal_body { gap: 5px; padding-top: 12px; }
.cete_session_search .cete_workspace_actions { flex-wrap: nowrap; }
.cete_session_search .cete_workspace_actions input { min-width: 0; }
.cete_session_search .cete_workspace_actions button { flex: none; }
.cete_session_filters > input { width: 100%; }
.cete_session_filters { padding: 12px 18px; flex-wrap: wrap; justify-content: space-between; border-bottom: 1px solid var(--cete-line); }
.cete_session_filters .cete_segment { min-width: 0; max-width: 100%; }
.cete_sessions_browser form { width: 100%; }
.cete_sessions_browser form input { flex: 1; min-width: 0; }
.cete_session_result { border-radius: 10px; gap: 1px; padding: 3px 4px; }
.cete_session_result[data-current=true] { background: var(--cete-selected); }
.cete_session_hit { flex-direction: column; align-items: flex-start; flex: 1; gap: 3px; }
.cete_session_hit > * { max-width: 100%; }
.cete_session_hit small { font-size: 11px; color: var(--cete-fg-3); }
.cete_session_excerpt { max-height: 180px; overflow-y: auto; margin: 8px 0; }
.cete_session_excerpt button[aria-pressed=true] { background: var(--cete-selected); }
.cete_sessions_browser .cete_modal_body > .cete_segment { margin-bottom: 12px; }
.cete_session_excerpt svg { flex: none; }
.cete_sessions_browser textarea.cete_input { display: block; margin: 8px 0; min-height: 110px; resize: vertical; }
.cete_action_subject { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_sidebar > .cete_sidebar_top { position: relative; }
.cete_locate_notice { position: absolute; inset: 100% 6px auto; z-index: 5; }
.cete_group_dialog { width: min(360px, 100%); }
.cete_modal .cete_group_form { gap: 12px; }
.cete_group_dialog .cete_modal_foot { justify-content: flex-end; }
.cete_session_row em, .cete_session_placeholder em {
  display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-top: 2px;
  font-size: 12px; font-style: normal; font-weight: 400; color: var(--cete-fg-3);
}
.cete_sidebar .cete_recent_bar .cete_icon_btn.cete_list_trigger,
.cete_sidebar .cete_sidebar_top .cete_icon_btn.cete_list_trigger { opacity: 1; color: var(--cete-fg-3); }
.cete_sidebar .cete_recent_bar .cete_list_trigger:is([aria-expanded=true],[data-filtered=true]),
.cete_sidebar .cete_sidebar_top .cete_list_trigger:is([aria-expanded=true],[data-filtered=true]) {
  background: var(--cete-active); color: var(--cete-fg);
}
.cete_list_menu { width: min(290px, 100vw - 16px); }
.cete_list_menu hr { border: 0; border-top: 1px solid var(--cete-line); margin: 5px 0; }
.cete_list_menu > div:not(.cete_segment) {
  display: flex; align-items: center; gap: 8px; padding: 0 7px; border-radius: 10px; min-height: 34px;
}
.cete_list_menu > :is(div, button) > svg { color: var(--cete-fg-3); }
.cete_list_menu > div:not(.cete_segment):hover { background: var(--cete-hover); }
.cete_list_menu > div:has(select) { cursor: pointer; }
.cete_list_menu .cete_setting_choice { min-width: 0; flex: 1; flex-wrap: nowrap; cursor: pointer; }
.cete_list_menu .cete_setting_choice span { flex: none; }
.cete_shell .cete_list_menu .cete_setting_choice select.cete_input {
  border: 0; background: transparent; color: var(--cete-fg-3); font: inherit; width: auto;
  padding: 4px 1px; min-width: 0; min-height: 28px; height: auto; text-align: right; text-align-last: right;
}
.cete_list_menu .cete_setting_choice option { text-align: left; text-align-last: auto; }
.cete_list_menu .cete_segment { margin-bottom: 8px; }
@media (hover:none) {
  .cete_item_tail .cete_pin_mark { display: none; }
  .cete_item_tail .cete_need { position: absolute; right: -8px; top: -8px; pointer-events: none; }
  .cete_item_time { display: none; }
  .cete_item_tail .cete_unread { position: absolute; top: 1px; right: -4px; }
}
@media (max-width: 640px) {
  .cete_sessions_browser .cete_modal_body { padding: 9px; }
  .cete_session_filters { padding: 9px; }
}
`
