export const sessionStyles = `
.cete_channel_navigation { display: flex; align-items: flex-start; gap: 5px; }
.cete_channel_sections { flex: 1; min-width: 0; }
.cete_group_rail { display: grid; flex: none; gap: 5px; width: 45px; }
.cete_group_rail button {
  width: 45px; display: grid; justify-items: center; align-items: center;
  gap: 4px; padding: 6px 2px; background: transparent; border: 0; cursor: pointer;
  font: inherit; color: var(--cete-fg-3); font-size: 11px; border-radius: 9px;
}
.cete_group_rail button:hover { background: var(--cete-hover); }
.cete_group_rail button[aria-pressed=true] { background: var(--cete-active); color: var(--cete-accent); }
.cete_group_rail span:not(.cete_av) { max-width: 40px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_channel_project { margin: 4px 0; max-width: 100%; }
.cete_sessions_recent { margin-bottom: 14px; overflow-anchor: none; }
.cete_sidebar .cete_sidebar_scroll {
  padding-inline: 10px 3px; scrollbar-gutter: stable; scrollbar-width: auto;
}
.cete_shell .cete_sidebar_scroll::-webkit-scrollbar { width: 10px; }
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
.cete_sidebar .cete_brand { gap: 9px; padding-left: max(16px, var(--dsh-frame-leading-clearance, 16px)); }
.cete_sidebar .cete_brand_name { font-size: 18px; font-weight: 650; }
.cete_recent_bar { display: flex; align-items: center; padding-right: 4px; gap: 3px; }
.cete_sidebar .cete_section + .cete_section { margin-top: 14px; }
.cete_recent_bar, .cete_sidebar .cete_section_head { height: 32px; }
.cete_recent_bar .cete_icon_btn { flex: none; width: 26px; height: 26px; }
.cete_sidebar .cete_section_toggle { font-size: 12px; font-weight: 450; }
.cete_sidebar .cete_item {
  --cete-item-bg: var(--cete-rail);
  border-radius: 8px;
}
.cete_sidebar .cete_item[data-channel=false] { min-height: 38px; padding: 6px 9px; }
@media (min-width: 768px) {
  .cete_shell[data-cete-compact=true] .cete_sidebar .cete_item { min-height: 30px; padding-block: 3px; }
}
@media (hover: hover) {
  .cete_sidebar .cete_item:hover {
    --cete-item-bg: color-mix(in srgb, var(--cete-fg) 5.5%, var(--cete-rail));
    background: var(--cete-item-bg);
  }
}
.cete_sidebar .cete_item[data-selected=true] {
  --cete-item-bg: var(--cete-session-selected);
  background: var(--cete-item-bg);
}
/* When its open session is listed below, only that session is highlighted. */
.cete_sidebar .cete_tree_node:has(.cete_tree_session[aria-current=true]) > .cete_item[data-selected=true]:not(:hover) {
  --cete-item-bg: var(--cete-rail);
  background: transparent; box-shadow: none;
}
.cete_sidebar .cete_item[data-dragging=true] { opacity: 0.42; }
.cete_sidebar .cete_item[data-drop=before]::after,
.cete_sidebar .cete_item[data-drop=after]::after {
  content: '';
  position: absolute;
  left: 6px;
  right: 6px;
  height: 2px;
  border-radius: 2px;
  background: var(--cete-brand, var(--cete-accent));
  pointer-events: none;
  z-index: 3;
}
.cete_sidebar .cete_item[data-drop=before]::after { top: -1px; }
.cete_sidebar .cete_item[data-drop=after]::after { bottom: -1px; }
.cete_sidebar .cete_item[data-selected=true] .cete_item_name { font-weight: 550; }
.cete_sidebar .cete_item_name { font-weight: 450; line-height: 1.25; }
.cete_sidebar .cete_item[data-channel=true] .cete_item_name { font-size: 13px; }
@media (hover:hover) {
  .cete_sidebar :is(.cete_recent_bar, .cete_section_head) .cete_icon_btn,
  .cete_sidebar .cete_item .cete_agent_mark { opacity: 0; transition: opacity .14s ease; }
  .cete_sidebar :is(.cete_sessions_recent,.cete_section):is(:hover,:focus-visible,:has(:focus-visible)) :is(.cete_section_head,.cete_recent_bar) .cete_icon_btn,
  .cete_sidebar .cete_section_head .cete_icon_btn[aria-pressed=true],
  .cete_sidebar .cete_item:is(:hover,:focus-visible,:has(:focus-visible)) .cete_agent_mark { opacity: 1; }
}
@media (max-height: 520px) {
  .cete_sessions_recent { margin-bottom: 5px; }
  .cete_sidebar .cete_section + .cete_section { margin-top: 5px; }
}
.cete_recent_head, .cete_session_row, .cete_session_placeholder, .cete_channels_head, .cete_session_select, .cete_session_hit, .cete_session_excerpt button {
  border: 0; display: flex; gap: 7px; align-items: center; font: inherit; font-size: 13px;
  text-align: left; background: transparent; color: var(--cete-fg); border-radius: 8px;
  width: 100%; padding: 7px 9px; min-width: 0; cursor: pointer;
}
.cete_recent_head span, .cete_session_row small, .cete_session_select svg, .cete_sessions_browser svg { flex: none; }
.cete_recent_head { flex: 1; font-size: 12px; font-weight: 450; color: var(--cete-fg-3); padding: 7px 8px; gap: 5px; }
.cete_recent_head small { font-size: inherit; color: var(--cete-fg-4); }
.cete_session_row small { margin-left: auto; font-size: 11px; color: var(--cete-fg-3); }
.cete_sessions_recent svg, .cete_channels_head svg { flex: none; }
.cete_recent_head small, .cete_session_row:not([data-global=true]) > span, .cete_session_select strong, .cete_channels_head span:not(.cete_av),
.cete_session_hit > *, .cete_session_excerpt span, .cete_session_filters .cete_segment_opt {
  min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.cete_session_row, .cete_session_placeholder { min-height: 34px; line-height: 1.4; gap: 11px; padding-inline: 11px; font-size: 13.5px; }
.cete_session_row[data-global=true] {
  height: 46px;
  min-height: 46px;
  padding: 5px 9px;
  gap: 9px;
  align-items: center;
}
.cete_shell[data-cete-compact=true] .cete_session_row[data-global=true] {
  height: 40px;
  min-height: 40px;
  padding: 3px 8px;
}
.cete_session_row[data-global=true] .cete_av { flex: none; }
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
  font-size: 13px;
  font-weight: 500;
}
.cete_session_row[aria-current=true] .cete_session_row_title { font-weight: 600; }
.cete_session_row_top small {
  margin-left: auto;
  flex: none;
  font-size: 10.5px;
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
  font-size: 11px !important;
  line-height: 1.25;
  font-style: normal;
  font-weight: 400;
  color: var(--cete-fg-3);
}
.cete_session_placeholder { visibility: hidden; }
.cete_recent_head:hover { color: var(--cete-fg); }
.cete_session_row svg { color: var(--cete-fg-3); }
.cete_session_row[aria-current=true] {
  background: var(--cete-session-selected); color: var(--cete-accent); font-weight: 550;
  box-shadow: 0 1px 2px #00000008;
}
.cete_session_row[aria-current=true] svg, .cete_session_select > svg:first-child,
.cete_session_result button[aria-pressed=true] { color: var(--cete-accent); }
.cete_session_row:not([aria-current=true]):hover, .cete_session_select:hover, .cete_channels_head:hover,
.cete_session_result:hover, .cete_session_excerpt button:hover { background: var(--cete-hover); }
.cete_channels_head { gap: 10px; font-size: 13.5px; font-weight: 550; padding: 6px 10px; }
.cete_channels_head > span:nth-child(2) { flex: 1; }
.cete_channels_head > svg { color: var(--cete-fg-3); }
.cete_item[data-channel=true] { margin-left: 18px; min-height: 33px; padding: 4px 8px; border-radius: 8px; gap: 8px; }
.cete_item[data-channel=true]::before {
  content: ''; position: absolute; top: 0; bottom: 0; left: -6px; width: 1px;
  background: color-mix(in srgb, var(--cete-fg-3) 19%, transparent);
}
.cete_tree_node { display: flex; flex-direction: column; }
.cete_tree_toggle {
  flex: none;
  align-self: center;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 1px;
  height: 18px;
  padding: 0 3px 0 5px;
  border: none;
  border-radius: 5px;
  background: color-mix(in srgb, var(--cete-fg) 5.5%, transparent);
  color: var(--cete-fg-3);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
  font-size: 11px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}
.cete_tree_toggle > span {
  display: inline-flex;
  align-items: center;
  line-height: 1;
  transform: translateY(-0.5px);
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
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 1px 0 4px 20px;
  padding-left: 8px;
}
.cete_tree_sessions[data-channel=true] {
  margin-left: 28px;
}
.cete_tree_sessions::before {
  content: '';
  position: absolute;
  top: 2px;
  bottom: 4px;
  left: 0;
  width: 1px;
  background: color-mix(in srgb, var(--cete-fg-3) 20%, transparent);
}
.cete_tree_session {
  min-height: 28px;
  padding: 4px 8px;
  gap: 7px;
  font-size: 12.5px;
  border-radius: 7px;
}
.cete_shell[data-cete-compact=true] .cete_tree_session {
  min-height: 25px;
  padding: 2px 7px;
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
  font-size: 11.5px;
  text-align: left;
  padding: 3px 8px;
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
  font-size: 11.5px;
  color: var(--cete-fg-3);
  border-bottom: 1px solid var(--cete-line);
}
.cete_tree_filter_bar .cete_text_action {
  padding: 2px 6px;
  font-size: 11.5px;
}
.cete_channel_prefix { font-size: 17px; width: 15px; text-align: center; color: var(--cete-fg-3); }
.cete_item[data-channel=true][data-selected=true] :is(.cete_channel_prefix, .cete_item_name) { color: var(--cete-accent); }
.cete_item .cete_item_tail {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: none;
}
.cete_item .cete_item_tail .cete_item_actions {
  position: absolute;
  right: -2px;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  gap: 0;
  opacity: 0;
  pointer-events: none;
  background: transparent;
  transition: opacity .12s ease;
}
.cete_item:is(:hover,:focus-visible,:has(:focus-visible)) .cete_item_meta {
  -webkit-mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 58px), transparent calc(100% - 36px));
  mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 58px), transparent calc(100% - 36px));
}
.cete_item:is(:hover,:focus-visible,:has(:focus-visible)) .cete_item_tail .cete_item_actions {
  opacity: 1;
  pointer-events: auto;
}
.cete_item:is(:hover,:focus-visible,:has(:focus-visible)) .cete_item_tail :is(.cete_unread,.cete_item_time) {
  opacity: 0;
}
.cete_item_tail .cete_item_actions .cete_icon_btn {
  position: static;
  opacity: 1;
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
.cete_session_modes { display: grid; gap: 9px; justify-items: center; margin: 4px 0 10px; }
.cete_session_modes small, .cete_group_form small { color: var(--cete-fg-3); font-size: 12px; }
.cete_compose_scope { min-inline-size: 0; margin: 0; padding: 0; border: 0; }
.cete_compose_scope:disabled { opacity: .7; pointer-events: none; }
.cete_modal.cete_sessions_browser { width: min(560px, 100%); }
.cete_modal.cete_session_search { width: min(610px, 100%); height: min(380px, 100%); }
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
.cete_session_result { border-radius: 9px; gap: 1px; padding: 3px 4px; }
.cete_session_result[data-current=true] { background: var(--cete-active); }
.cete_session_hit { flex-direction: column; align-items: flex-start; flex: 1; gap: 3px; }
.cete_session_hit > * { max-width: 100%; }
.cete_session_hit small { font-size: 11px; color: var(--cete-fg-3); }
.cete_session_excerpt { max-height: 180px; overflow-y: auto; margin: 8px 0; }
.cete_session_excerpt button[aria-pressed=true] { background: var(--cete-active); color: var(--cete-accent); }
.cete_sessions_browser .cete_modal_body > .cete_segment { margin-bottom: 12px; }
.cete_session_excerpt svg { flex: none; }
.cete_sessions_browser textarea.cete_input { display: block; margin: 8px 0; min-height: 110px; resize: vertical; }
.cete_modal.cete_group_form { display: flex; flex-direction: column; gap: 12px; padding: 20px; width: min(360px, 100%); }
.cete_group_form > div { display: flex; gap: 6px; }
.cete_session_row em, .cete_session_placeholder em {
  display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-top: 2px;
  font-size: 12px; font-style: normal; font-weight: 400; color: var(--cete-fg-3);
}
.cete_sidebar .cete_recent_bar .cete_icon_btn.cete_list_trigger,
.cete_sidebar .cete_brand_actions .cete_icon_btn.cete_list_trigger { opacity: 1; color: var(--cete-fg-3); }
.cete_sidebar .cete_recent_bar .cete_list_trigger:is([aria-expanded=true],[data-filtered=true]),
.cete_sidebar .cete_brand_actions .cete_list_trigger:is([aria-expanded=true],[data-filtered=true]) {
  background: var(--cete-active); color: var(--cete-fg);
}
.cete_list_menu {
  position: fixed; inset: auto; margin: 0; box-sizing: border-box; width: min(290px, 100vw - 16px);
  max-height: calc(100dvh - 16px); padding: 8px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin;
  background: var(--cete-surface); color: var(--cete-fg); border: 1px solid var(--cete-line);
  border-radius: 14px; box-shadow: var(--cete-picker-shadow); font-size: 13px;
}
.cete_list_menu hr { border: 0; border-top: 1px solid var(--cete-line); margin: 5px 0; }
.cete_list_menu button, .cete_list_menu > div {
  display: flex; align-items: center; gap: 8px; padding: 0 7px; border-radius: 8px; min-height: 34px;
}
.cete_list_menu button { background: transparent; color: inherit; font: inherit; border: none; cursor: pointer; }
.cete_list_menu > button { width: 100%; }
.cete_list_menu > button svg:last-child { margin-left: auto; }
.cete_list_menu > :is(div, button) > svg { color: var(--cete-fg-3); }
.cete_list_menu > :is(div:not(.cete_list_tabs), button):hover { background: var(--cete-hover); }
.cete_list_menu > div:has(select) { cursor: pointer; }
.cete_list_menu .cete_setting_choice { min-width: 0; flex: 1; flex-wrap: nowrap; cursor: pointer; }
.cete_list_menu .cete_setting_choice span { flex: none; }
.cete_shell .cete_list_menu .cete_setting_choice select.cete_input {
  border: 0; background: transparent; color: var(--cete-fg-3); font: inherit; width: auto;
  padding: 4px 1px; min-width: 0; min-height: 28px; height: auto; text-align: right; text-align-last: right;
}
.cete_list_menu .cete_setting_choice option { text-align: left; text-align-last: auto; }
.cete_list_menu .cete_list_tabs { margin-bottom: 8px; padding: 3px; gap: 2px; border-radius: 16px; background: var(--cete-subtle); }
.cete_list_tabs button { flex: 1; gap: 5px; min-height: 27px; border-radius: 14px; justify-content: center; color: var(--cete-fg-3); }
.cete_list_tabs button:hover { color: var(--cete-fg); }
.cete_list_tabs { position: relative; isolation: isolate; }
.cete_list_tabs::before {
  content: ""; position: absolute; z-index: -1; pointer-events: none;
  inset: 3px auto 3px 3px; width: calc(50% - 4px); border-radius: 14px;
  background: var(--cete-session-selected); box-shadow: 0 1px 4px #0002;
}
.cete_list_tabs:has(button:last-child[aria-pressed=true])::before { transform: translateX(calc(100% + 2px)); }
.cete_list_tabs button[aria-pressed=true] { color: var(--cete-fg); font-weight: 550; }
@media (prefers-reduced-motion: no-preference) {
  .cete_list_tabs::before { transition: transform .21s cubic-bezier(.2,.78,.22,1); }
  .cete_list_menu:popover-open { animation: cete_select_in .14s ease-out; }
}
@media (hover:none) {
  .cete_item .cete_item_tail :is(.cete_item_new,.cete_item_group,.cete_item_edit) { opacity: 1; }
  .cete_item .cete_item_tail { min-width: 50px; }
  .cete_item[data-channel=true] .cete_item_tail { min-width: 76px; }
  .cete_item_time { display: none; }
  .cete_item_tail .cete_unread { position: absolute; top: 1px; right: -4px; }
}
@media (max-width: 640px) {
  .cete_sessions_browser .cete_modal_body { padding: 9px; }
  .cete_session_filters { padding: 9px; }
}
`
