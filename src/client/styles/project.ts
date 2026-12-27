export const projectStyles = `
/* ── Project Channel Split & Slide-over Drawer ── */
.cete_main_split {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.cete_main_chat_col {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.cete_proj_drawer_toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--cete-fg-2);
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
.cete_proj_drawer_toggle:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_proj_drawer_toggle[data-active="true"] {
  background: var(--cete-accent-soft);
  border-color: transparent;
  color: var(--cete-accent);
}
.cete_header_cwd_pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  max-width: 190px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface-2);
  color: var(--cete-fg-2);
  font-family: var(--cete-mono);
  font-size: 12px;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
.cete_header_cwd_pill > span:nth-child(2) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_header_cwd_pill svg {
  flex: none;
  color: var(--cete-accent);
}
@media (hover: hover) {
  .cete_header_cwd_pill:hover {
    background: var(--cete-hover);
    color: var(--cete-fg);
    border-color: var(--cete-fg-3);
  }
}
.cete_header_cwd_pill[data-active='true'] {
  background: var(--cete-accent-soft);
  border-color: transparent;
  color: var(--cete-accent);
}
.cete_header_cwd_extra {
  font-size: 11px;
  color: var(--cete-fg-3);
  flex: none;
}
.cete_proj_drawer {
  position: relative;
  width: min(var(--cete-right-panel-w, 390px), 100%);
  flex-shrink: 0;
  border-left: 1px solid var(--cete-line);
  background: var(--cete-surface);
  display: flex;
  flex-direction: column;
  min-height: 0;
  animation: cete_panel_in 0.18s ease-out both;
}
.cete_proj_drawer_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid var(--cete-line);
  flex-shrink: 0;
}
.cete_proj_drawer_title {
  font-size: 13px;
  font-weight: 600;
  color: var(--cete-fg);
}
.cete_proj_drawer_head_acts {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cete_proj_drawer:not([data-view=overview]) { container: room-work / size; }
.cete_panel_tabs { display: flex; padding: 0 14px; border-bottom: 1px solid var(--cete-line); }
.cete_panel_tabs button, .cete_patrol > button, .cete_patrol_item > button, .cete_product_toggle, .cete_flow_action {
  color: var(--cete-fg-2); background: none; border: 0; cursor: pointer; font: inherit; text-align: left;
}
.cete_panel_tabs button {
  display: flex; align-items: center; gap: 6px; justify-content: center; flex: 1; padding: 10px 2px;
  font-size: 13px; margin-bottom: -1px; border-bottom: 2px solid transparent;
}
.cete_panel_tabs button[aria-pressed=true] {
  color: var(--cete-accent);
  font-weight: 650;
  border-bottom-color: var(--cete-accent);
}
.cete_panel_tabs button:hover, .cete_patrol > button:hover, .cete_patrol_item > button:hover, .cete_product_head:has(.cete_product_toggle:hover) { background: var(--cete-hover); }
.cete_patrol {
  flex: none; border: 1px solid var(--cete-line-strong); margin: 0 10px 8px; border-radius: 10px;
  background: var(--cete-surface); overflow: hidden;
}
.cete_patrol > button, .cete_patrol_item > button { width: 100%; font-size: 12px; padding: 10px 12px; line-height: 1.45; }
.cete_shell .cete_patrol > button:focus-visible, .cete_shell .cete_patrol_item > button:focus-visible { outline-offset: -3px; }
.cete_patrol > button {
  display: flex; gap: 6px; align-items: center; color: var(--cete-fg); font-size: 13px; font-weight: 600;
  background: color-mix(in srgb,var(--cete-accent) 5%,transparent);
}
.cete_patrol > button svg:first-child { color: var(--cete-accent); }
.cete_patrol > button span {
  margin-left: auto; font-weight: 500; font-size: 12px; color: var(--cete-accent);
  border-radius: 6px; padding: 2px 6px; background: var(--cete-accent-soft);
}
.cete_patrol > div { max-height: min(28vh,240px); overflow: auto; }
.cete_patrol_item { border-top: 1px solid var(--cete-line); }
.cete_patrol_item > button { display: grid; grid-template-columns: minmax(0,1fr); gap: 5px; padding-top: 6px; }
.cete_patrol_team, .cete_patrol_reason { display: flex; align-items: center; gap: 4px 8px; color: var(--cete-fg-3); }
.cete_patrol_team { padding: 10px 12px 2px; font-size: 12px; gap: 6px; }
.cete_patrol_team .cete_md_bot_chip { max-width: 56%; }
.cete_patrol_team > span, .cete_work .cete_product_meta small:first-child {
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.cete_patrol strong, .cete_product_head strong, .cete_flow_map strong, .cete_work .cete_delivery_files button span {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
  line-height: 1.4; overflow-wrap: anywhere; text-wrap: balance;
}
.cete_patrol strong { color: var(--cete-fg); font-size: 13px; font-weight: 600; }
.cete_patrol_reason { flex-wrap: wrap; }
.cete_patrol_reason em { display: inline-flex; gap: 6px; align-items: center; font-style: normal; color: var(--cete-accent); }
.cete_patrol_reason em::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.cete_patrol button:is([data-reason=verification],[data-reason=interrupted],[data-reason=file_conflict],[data-reason=missing]) em {
  color: color-mix(in srgb,var(--cete-err) 80%,var(--cete-fg));
}
.cete_findings { display: grid; gap: 10px; margin: 12px 0; }
.cete_findings > div { display: flex; gap: 7px; align-items: flex-start; line-height: 1.5; overflow-wrap: anywhere; }
.cete_findings > div > span { flex: none; width: 18px; height: 18px; border-radius: 50%; color: var(--cete-err);
  display: grid; place-items: center; background: color-mix(in srgb,currentColor 11%,transparent); }
.cete_findings > div[data-state=pass] > span { color: var(--cete-ok); }
.cete_findings > div[data-state=unverified] > span { color: var(--cete-fg-3); }
.cete_findings p { color: var(--cete-fg-2); margin: 3px 0 0; font-size: 12px; white-space: pre-wrap; }
.cete_findings strong { font-weight: 550; }
.cete_proj_drawer_body.cete_work { gap: 12px; font-size: 13px; color: var(--cete-fg); overflow-wrap: anywhere; }
.cete_work > * { flex: none; min-width: 0; }
.cete_work .cete_proj_drawer_sec_head { font-size: 14px; color: var(--cete-fg); }
.cete_work .cete_delivery_files button span { text-wrap: wrap; }
.cete_work [role=alert] { color: var(--cete-err); }
.cete_work .cete_timeline { padding: 11px; }
.cete_work .cete_timeline li > :first-child { min-width: 0; }
.cete_work .cete_work_text > summary {
  display: flex; gap: 5px; align-items: center; min-height: 24px; cursor: pointer; color: var(--cete-fg-2); list-style: none;
}
.cete_work_text > summary:hover { color: var(--cete-accent); }
.cete_work_text[open] > summary svg { transform: rotate(90deg); }
.cete_work_text[open] > summary { margin-bottom: 8px; }
.cete_inspect_task { display: grid; gap: 10px; grid-template-columns: minmax(0,1fr); }
.cete_main_split:has(.cete_proj_drawer[data-view=flow] .cete_work .cete_question) .cete_bg_tasks_bar .cete_questions:has(> :only-child) { display: none; }
.cete_inspect_task .cete_question { border-color: var(--cete-line); border-radius: 10px; padding: 12px; gap: 10px; line-height: 1.55; }
.cete_inspect_task .cete_question_meta { flex-wrap: wrap; }
.cete_inspect_task .cete_question_text { text-wrap: balance; }
.cete_inspect_task .cete_question_reply .cete_btn { min-height: 36px; }
.cete_inspect_task .cete_question_reply .cete_btn:disabled { opacity: 1; color: var(--cete-fg-3); background: var(--cete-subtle); }
.cete_inspect_task .cete_question_options button { flex: 1 1 auto; }
.cete_work_actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.cete_work_actions:empty { display: none; }
.cete_work .cete_text_action { display: inline-flex; align-items: center; gap: 4px; text-decoration: none; }
.cete_work .cete_bg_steer_form { flex-wrap: wrap; margin: 0; }
.cete_work .cete_steer_recipient, .cete_work .cete_bg_steer_input { flex-basis: 100%; }
.cete_product { border: 1px solid var(--cete-line); border-radius: 10px; overflow: hidden; scroll-margin-block: 12px; }
.cete_product[data-open=true] { border-color: var(--cete-line-strong); }
.cete_product[data-open=true] .cete_product_head:not(:has(.cete_product_toggle:hover)) { background: color-mix(in srgb,var(--cete-accent) 4%,transparent); }
.cete_product_head { position: relative; isolation: isolate; padding: 12px; display: grid; gap: 9px; grid-template-columns: minmax(0,1fr); }
.cete_product_head > span, .cete_product_toggle, .cete_flow_count { display: flex; align-items: center; gap: 8px; }
.cete_product_toggle > svg { flex: none; }
.cete_product_toggle > svg:first-child { color: var(--cete-accent); }
/* The primary action covers the card. Conversation links stay above it as separate tab stops. */
.cete_product_toggle, .cete_flow_action { padding: 0; min-width: 0; }
:is(.cete_product_toggle, .cete_flow_action, .cete_dm_toggle)::after { content: ''; position: absolute; inset: 0; border-radius: 10px; }
.cete_shell :is(.cete_product_toggle, .cete_flow_action, .cete_dm_toggle):focus-visible { outline: none; }
:is(.cete_product_toggle, .cete_flow_action, .cete_dm_toggle):focus-visible::after { outline: 2px solid var(--cete-accent); outline-offset: -2px; }
:is(.cete_product_head, .cete_flow_node, .cete_dm_title) .cete_md_bot_chip { position: relative; z-index: 1; }
.cete_product_head strong { color: var(--cete-fg); font-size: 14px; flex: 1; }
.cete_product_head small, .cete_product_meta { color: var(--cete-fg-3); font-size: 12px; }
.cete_product_meta > :first-child { flex: 1; min-width: 0; }
.cete_product_meta time, .cete_product_owner small { white-space: nowrap; }
.cete_product_owner { flex-wrap: wrap; }
.cete_product_head .cete_task_status { margin-left: auto; line-height: 1.5; }
.cete_product_body { display: grid; grid-template-columns: minmax(0,1fr); padding: 10px 12px 12px; gap: 9px; border-top: 1px solid var(--cete-line); }
.cete_work_actions .cete_text_action {
  margin: 0; font-size: 12px; flex: 1 0 auto; max-width: 100%; justify-content: center; padding: 4px;
  border-radius: 6px; background: var(--cete-subtle); color: var(--cete-fg-2); font-weight: 500;
}
.cete_work_actions .cete_text_action:hover { color: var(--cete-accent); background: var(--cete-accent-soft); text-decoration: none; }
.cete_product_body .cete_reviews { padding: 0; border: 0; }
.cete_product_body .cete_review_team { margin: 3px 0 10px; }
.cete_flow_select { font: inherit; color: inherit; background: var(--cete-surface); border: 1px solid var(--cete-line-strong); padding: 7px; border-radius: 10px; width: 100%; }
.cete_flow_count { font-size: 12px; color: var(--cete-fg-3); font-variant-numeric: tabular-nums; }
.cete_flow_count div { display: flex; gap: 3px; flex: 1; }
.cete_flow_count i { height: 4px; flex: 1; border-radius: 6px; background: var(--tone,var(--cete-line-strong)); }
.cete_work :is(i,.cete_flow_node)[data-status=completed] { --tone: var(--cete-ok); }
.cete_work :is(i,.cete_flow_node)[data-status=running] { --tone: var(--cete-accent); }
.cete_work :is(i,.cete_flow_node)[data-status=paused] { --tone: var(--cete-done); }
.cete_work :is(i,.cete_flow_node)[data-status=failed] { --tone: var(--cete-err); }
.cete_flow_scroll { position: relative; overflow: auto; padding: 14px 0; max-height: 48vh; border: 1px solid var(--cete-line); border-radius: 10px;
  background: radial-gradient(var(--cete-line) .85px,transparent 1px) center/14px 14px var(--cete-subtle); }
.cete_flow_map { position: relative; }
.cete_flow_map > svg { position: absolute; inset: 0; width: 100%; height: 100%; color: color-mix(in srgb,var(--cete-accent) 45%,var(--cete-fg-4)); }
.cete_flow_node {
  position: absolute; transform: translateX(-50%); border-radius: 10px; background: var(--cete-surface); max-width: 268px;
  padding: 8px 9px; border: 1px solid var(--cete-line-strong);
  display: grid; grid-template-columns: minmax(0,1fr); grid-template-rows: auto 1fr 18px; align-items: center;
  box-shadow: 0 2px 4px #00000006;
}
.cete_flow_node:has(.cete_flow_action:is(:hover,[aria-pressed=true])) {
  border-color: var(--cete-accent); box-shadow: 0 0 0 3px var(--cete-accent-soft);
}
.cete_flow_action { color: var(--cete-fg); }
.cete_flow_people { display: flex; align-items: center; gap: 4px; }
.cete_flow_people > svg { flex: none; }
.cete_flow_people[data-stacked=true] { display: grid; grid-template-columns: 12px minmax(0,1fr); justify-items: start; }
.cete_flow_people[data-stacked=true] > :first-child { grid-column: 1 / -1; }
.cete_flow_people .cete_missing_member { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; max-width: 100%; }
.cete_flow_map small { display: flex; gap: 6px; align-items: center; color: var(--cete-fg-2); font-size: 12px; white-space: nowrap; }
.cete_flow_map small span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cete_flow_map small::before { content:''; flex: none; border-radius: 50%; width: 6px; height: 6px; background: var(--tone,var(--cete-fg-4)); }
.cete_focus_heading { font-weight: 600; font-size: 14px; line-height: 1.5; }
@container room-work (max-height: 700px) {
  .cete_proj_drawer_body.cete_work { gap: 8px; padding-block: 8px; }
  .cete_proj_drawer_head { padding-block: 7px; }
  .cete_flow_scroll { padding-block: 9px; }
  .cete_inspect_task .cete_question { gap: 8px; padding: 10px; }
}
.cete_proj_drawer_body {
  flex: 1;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.cete_room_tasks { flex: none; min-width: 0; }
.cete_room_filters,.cete_room_people,.cete_room_subject { display: flex; gap: 5px; align-items: center; flex-wrap: wrap; }
.cete_room_filters { background: var(--cete-subtle); padding: 3px; gap: 2px; border-radius: 10px; }
.cete_room_filters .cete_filter_pill { flex: 1; justify-content: center; padding: 5px 2px; font: inherit; font-size: 12px; border: 0; border-radius: 6px; color: var(--cete-fg-2); background: transparent; }
.cete_room_filters .cete_filter_pill[data-active=true] { color: var(--cete-accent); background: var(--cete-surface); box-shadow: 0 1px 4px #0001; font-weight: 600; }
.cete_room_filters button:disabled { opacity: .6; cursor: default; }
.cete_room_checks, .cete_room_checks span { display: flex; align-items: center; min-width: 0; gap: 5px; }
.cete_room_checks { gap: 14px; flex-wrap: wrap; font-size: 12px; color: var(--cete-fg-3); }
.cete_room_checks[data-expanded=false] { flex-wrap: nowrap; }
.cete_room_checks[data-expanded=false] span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cete_room_checks[data-expanded=false] span + span { flex: none; max-width: 65%; }
.cete_room_checks[data-expanded=false] svg { vertical-align: -2px; margin-right: 5px; }
.cete_room_result summary { cursor: pointer; color: var(--cete-fg-2); }
.cete_room_row .cete_review_team { display: none; }
.cete_room_checks svg { flex: none; }
.cete_room_checks strong { font-weight: 500; }
.cete_room_list { max-height: 38vh; overflow: auto; font-size: 13px; }
.cete_room_row { display: grid; grid-template-columns: minmax(0,1fr); gap: 6px; padding: 11px 1px; overflow-wrap: anywhere; }
.cete_room_row .cete_hint { color: var(--cete-fg-2); line-height: 1.6; }
.cete_room_row + .cete_room_row { border-top: 1px solid var(--cete-line); }
.cete_room_row .cete_task_status { margin-left: auto; font-size: 12px; border-radius: 6px; padding: 2px 6px; }
.cete_room_people { color: var(--cete-fg-3); }
.cete_room_people .cete_md_bot_name { max-width: 68px; }
.cete_room_subject { text-align: left; color: var(--cete-fg); cursor: pointer; flex-wrap: nowrap; padding: 0; border: 0; background: none; font: inherit; font-weight: 600; line-height: 1.55; }
.cete_room_subject:hover { color: var(--cete-accent); }
.cete_room_subject span { flex: 1; min-width: 0; white-space: pre-line; }
.cete_room_subject[aria-expanded=false] span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (prefers-reduced-motion: no-preference) {
  .cete_room_subject svg { transition: transform .15s ease; }
}
.cete_room_subject[aria-expanded=true] svg { transform: rotate(180deg); }
.cete_room_row .cete_timeline { padding: 10px; }
.cete_room_row .cete_timeline li > :first-child { display: block; }
.cete_room_row .cete_proj_btn { justify-self: start; }
.cete_proj_drawer_sec {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cete_proj_drawer_sec > p.cete_hint { margin: 0; line-height: 1.6; }
.cete_proj_drawer_sec > .cete_textarea { line-height: 1.6; }
.cete_proj_drawer_sec .cete_proj_drawer_sec_acts { max-width: 100%; }
.cete_proj_drawer_sec :is(.cete_proj_btn,.cete_mini_btn) {
  background: transparent;
  border-color: transparent;
  color: var(--cete-fg-2);
}
.cete_proj_drawer_sec .cete_proj_btn { padding-inline: 6px; }
.cete_proj_drawer_sec .cete_roster_pop_row { padding-inline: 0; }
.cete_proj_drawer_sec .cete_roster_pop_name { flex-wrap: wrap; overflow-wrap: anywhere; }
.cete_proj_drawer_sec .cete_roster_pop_name > span { min-width: 0; }
.cete_proj_drawer_sec .cete_roster_pop_desc { font-size: 12px; margin-top: 2px; }
.cete_proj_drawer_sec :is(.cete_proj_btn,.cete_mini_btn):hover:not(:disabled) {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_proj_drawer_sec_head {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--cete-fg-2);
}
.cete_proj_drawer_row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cete_proj_dir_tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.cete_proj_dir_tab {
  max-width: 100%;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface-2);
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_proj_dir_tab:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_proj_dir_tab[data-active="true"] {
  background: var(--cete-accent-soft);
  border-color: transparent;
  color: var(--cete-accent);
  font-weight: 500;
}
.cete_proj_drawer_path {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 10px;
  background: var(--cete-surface-2);
  border: 1px solid var(--cete-line);
  font-size: 12px;
  min-width: 0;
}
.cete_proj_drawer_path code {
  font-family: var(--cete-mono);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  user-select: text;
  color: var(--cete-fg-2);
}
.cete_proj_file_list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 260px;
  overflow-y: auto;
}
.cete_tree_node { display: flex; flex-direction: column; }
.cete_tree_dir_btn { width: 100%; text-align: left; }
.cete_tree_chev { color: var(--cete-fg-4); flex: none; margin-right: -2px; }
.cete_tree_status { font-size: 12px; color: var(--cete-fg-4); padding: 3px 6px; }
.cete_proj_file_item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 6px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--cete-fg);
}
.cete_proj_file_item:hover {
  background: var(--cete-hover);
}
.cete_proj_file_name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
button.cete_proj_file_name { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
button.cete_proj_file_name:hover { color: var(--cete-accent); text-decoration: underline; }
.cete_proj_file_name > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_proj_file_ico {
  display: inline-flex;
  align-items: center;
  color: var(--cete-fg-3);
  flex: none;
}
.cete_proj_file_ico[data-dir='true'] { color: var(--cete-accent); }
.cete_proj_memo_title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.cete_proj_dirty_badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  background: color-mix(in srgb, var(--cete-amber) 10%, transparent);
  color: var(--cete-amber);
}
.cete_proj_dirty_dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.cete_perm_pill {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid transparent;
  font: inherit;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  background: var(--cete-subtle);
  color: var(--cete-fg-3);
  transition: filter 0.12s ease, border-color 0.12s ease;
}
.cete_perm_pill[data-tone='ok'] {
  background: color-mix(in srgb, var(--cete-ok) 14%, transparent);
  color: var(--cete-ok);
}
.cete_perm_pill[data-tone='warn'] {
  background: color-mix(in srgb, #f59e0b 15%, transparent);
  color: color-mix(in srgb, #f59e0b 78%, var(--cete-fg));
}
.cete_perm_pill[data-tone='err'] {
  background: color-mix(in srgb, var(--cete-err) 14%, transparent);
  color: var(--cete-err);
}
@media (hover: hover) {
  .cete_perm_pill:hover {
    border-color: currentColor;
    filter: brightness(1.06);
  }
}
.cete_proj_file_size {
  font-size: 11px;
  color: var(--cete-fg-3);
  flex-shrink: 0;
}
.cete_proj_member_list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_main[data-drawer-suspended=true] .cete_proj_drawer { display: none; }
@container conversation (max-width: 790px) {
  .cete_proj_drawer {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    width: min(390px, 100%);
    z-index: 30;
    box-shadow: -8px 0 24px rgba(0, 0, 0, 0.16);
  }
  .cete_proj_drawer .cete_right_resize { display: none; }
}
@media (max-width: 767px) {
  .cete_proj_drawer :is(.cete_proj_btn,.cete_mini_btn,.cete_proj_dir_tab,.cete_perm_pill) { min-height: 34px; }
  .cete_proj_drawer .cete_mini_btn { min-width: 34px; }
  .cete_proj_drawer .cete_panel_tabs button { min-height: 42px; }
}
`
