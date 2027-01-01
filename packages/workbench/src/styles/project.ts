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
.cete_room_settings {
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
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease, border-color var(--cete-fast) ease;
}
.cete_room_settings:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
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
  background: none;
  color: var(--cete-fg-2);
  font-family: var(--cete-mono);
  font-size: 12px;
  cursor: pointer;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease, border-color var(--cete-fast) ease;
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
  background: none;
  border-color: var(--cete-accent-ring);
  color: var(--cete-fg);
}
.cete_header_cwd_extra {
  font-size: 11px;
  color: var(--cete-fg-3);
  flex: none;
}
.cete_proj_drawer:not([data-view=overview]) { container-name: room-work preview; container-type: size; }
.cete_product_toggle, .cete_flow_action {
  color: var(--cete-fg-2); background: none; border: 0; cursor: pointer; font: inherit; text-align: left;
}
.cete_product_head:has(.cete_product_toggle:hover) { background: var(--cete-hover); }
.cete_work .cete_product_meta small:first-child {
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.cete_product_head strong, .cete_flow_map strong {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
  line-height: 1.4; overflow-wrap: anywhere; text-wrap: balance;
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
.cete_work > .cete_inspector_heading { margin-bottom: 0; }
.cete_work > .cete_inspector_heading strong { color: var(--cete-fg-2); font-size: 13px; font-weight: 550; }
.cete_work [role=alert] { color: var(--cete-err); }
.cete_work .cete_timeline { padding: 12px 2px 0; background: transparent; border: 0; border-radius: 0; }
.cete_work .cete_timeline_events > li > :first-child { min-width: 0; font-size: 12px; }
.cete_work .cete_timeline_events > li > time { min-width: 44px; }
.cete_work .cete_timeline_events > li { color: var(--cete-fg-2); }
.cete_work .cete_timeline_events > li:last-child { color: var(--cete-fg); }
.cete_work .cete_timeline > .cete_timeline_events { margin-left: 4px; }
.cete_work .cete_timeline_events > li .cete_md_bot_chip:not(:hover) { background: transparent; }
.cete_work .cete_timeline_events > li .cete_md_bot_chip_btn::before, .cete_work .cete_timeline_events > li .cete_md_bot_chip_btn::after { width: 1px; }
.cete_work .cete_work_text > summary {
  display: flex; gap: 5px; align-items: center; min-height: 24px; cursor: pointer; color: var(--cete-fg-2); list-style: none;
}
.cete_work_text > summary:hover { color: var(--cete-accent); }
.cete_work_text[open] > summary svg { transform: rotate(90deg); }
.cete_work_text[open] > summary { margin-bottom: 8px; }
.cete_inspect_task { display: grid; gap: 8px; grid-template-columns: minmax(0,1fr); }
.cete_work > .cete_inspect_task { border-top: 1px solid var(--cete-line); padding-top: 12px; }
.cete_inspect:has(> .cete_proj_drawer[data-view=flow] .cete_work .cete_question) .cete_bg_tasks_bar .cete_questions:has(> :only-child) { display: none; }
.cete_inspect_task .cete_question { border-color: var(--cete-line); border-radius: 10px; padding: 12px; gap: 10px; line-height: 1.55; }
.cete_inspect_task .cete_question_meta { flex-wrap: wrap; }
.cete_inspect_task .cete_question_text { text-wrap: balance; }
.cete_inspect_task .cete_question_reply .cete_btn { min-height: 36px; }
.cete_inspect_task .cete_question_reply .cete_btn:disabled { opacity: 1; color: var(--cete-fg-3); background: var(--cete-subtle); }
.cete_inspect_task .cete_question_options button { flex: 1 1 auto; }
.cete_work_actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.cete_work_actions > :is(.cete_md_bot_chip,.cete_missing_member) { margin-right: auto; max-width: 44%; }
.cete_work_actions > .cete_md_bot_chip:not(:hover) { background: transparent; }
.cete_work_actions > .cete_md_bot_chip { font-size: 13px; font-weight: 550; }
.cete_work_actions:empty { display: none; }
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
:is(.cete_product_toggle, .cete_flow_action, .cete_dm_toggle):active::after { background: var(--cete-hover); }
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
.cete_product_body .cete_reviews { padding: 0; border: 0; }
.cete_product_body .cete_review_team { margin: 3px 0 10px; }
.cete_flow_select { font: inherit; color: inherit; background: var(--cete-surface); border: 1px solid var(--cete-line); padding: 7px; border-radius: 6px; width: 100%; }
.cete_flow_count { margin-left: auto; min-width: 0; font-size: 12px; color: var(--cete-fg-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cete_flow_count div { display: flex; gap: 3px; width: clamp(40px, 18cqi, 96px); min-width: 0; }
.cete_flow_count i { height: 4px; flex: 1; border-radius: 6px; background: var(--tone,var(--cete-line-strong)); }
.cete_work :is(i,.cete_flow_node)[data-status=completed] { --tone: var(--cete-ok); }
.cete_work .cete_flow_node[data-status=running] { --tone: var(--cete-brand); }
.cete_work :is(i,.cete_flow_node)[data-status=paused] { --tone: var(--cete-amber); }
.cete_work :is(i,.cete_flow_node)[data-status=failed] { --tone: var(--cete-err); }
.cete_flow_scroll { position: relative; overflow: auto; padding: 12px 0; max-height: 48vh; border-radius: 10px; background: var(--cete-subtle); }
.cete_flow_map { position: relative; }
.cete_flow_map > svg { position: absolute; inset: 0; width: 100%; height: 100%; color: var(--cete-fg-4); }
.cete_flow_node {
  position: absolute; transform: translateX(-50%); border-radius: 8px; background: var(--cete-surface); max-width: 268px;
  padding: 8px 9px; border: 1px solid var(--cete-line);
  display: grid; grid-template-columns: minmax(0,1fr); grid-template-rows: auto 1fr 18px; align-items: center;
  transition: background var(--cete-fast), border-color var(--cete-fast);
}
.cete_flow_node:has(.cete_flow_action:hover) { border-color: var(--cete-line-strong); }
.cete_flow_node:has(.cete_flow_action[aria-pressed=true]) {
  background: color-mix(in srgb,var(--cete-accent) 6%,var(--cete-surface));
  border-color: color-mix(in srgb,var(--cete-accent) 42%,var(--cete-line));
}
.cete_flow_action { color: var(--cete-fg); }
.cete_flow_node[data-common] { grid-template-rows: auto 18px; align-content: space-between; }
.cete_flow_people { display: flex; align-items: center; gap: 4px; min-width: 0; }
.cete_flow_people .cete_md_bot_chip:not(:hover) { background: transparent; }
.cete_flow_people .cete_md_bot_chip { font-size: 13px; font-weight: 550; }
.cete_flow_people .cete_md_bot_chip_btn::before, .cete_flow_people .cete_md_bot_chip_btn::after { width: 1px; }
.cete_flow_people > svg { flex: none; }
.cete_flow_people[data-stacked=true] { display: grid; grid-template-columns: 12px minmax(0,1fr); justify-items: start; }
.cete_flow_people[data-stacked=true] > :first-child { grid-column: 1 / -1; }
.cete_flow_people .cete_missing_member { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; max-width: 100%; }
.cete_flow_map small { display: flex; gap: 6px; align-items: center; color: var(--cete-fg-3); font-size: 12px; white-space: nowrap; }
.cete_flow_map small span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cete_flow_map small > svg, .cete_flow_map small .cete_spinner { flex: none; color: var(--tone,var(--cete-fg-3)); }
.cete_flow_map small[data-state=working] { color: var(--cete-brand); }
.cete_flow_map small:is([data-state=approval],[data-state=attention]) { --tone: var(--cete-amber); color: var(--tone); }
.cete_focus_heading { font-weight: 550; font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; text-wrap: pretty; }
.cete_focus_heading[title] { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.cete_flow_scroll[data-sequence] { background: transparent; padding: 0; }
.cete_flow_scroll[data-sequence] .cete_flow_node {
  grid-template: 1fr / 20px minmax(72px,38%) minmax(0,1fr);
  column-gap: 8px; padding: 0 12px; border: 0; max-width: none; background: transparent;
}
.cete_flow_scroll[data-sequence] .cete_flow_node:has(.cete_flow_action:hover) { background: var(--cete-hover); }
.cete_flow_scroll[data-sequence] .cete_flow_node:has(.cete_flow_action[aria-pressed=true]) { background: var(--cete-selected); }
.cete_flow_scroll[data-sequence] small { justify-content: flex-end; }
.cete_flow_scroll[data-sequence] .cete_md_bot_chip { max-width: 100%; }
.cete_flow_step {
  position: relative; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%;
  color: var(--tone,var(--cete-fg-3)); border: 1px solid var(--tone,var(--cete-line-strong));
  font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums;
}
.cete_flow_node:has(small:is([data-state=approval],[data-state=attention])) { --tone: var(--cete-amber); }
.cete_flow_node:is([data-status=running],[data-status=completed]) .cete_flow_step {
  background: color-mix(in srgb,var(--tone) 9%,transparent);
}
.cete_flow_node:not(:last-child) .cete_flow_step::after {
  content: ''; position: absolute; top: calc(100% + 4px); height: 24px; border-left: 1px solid var(--cete-line-strong);
}
@container room-work (max-height: 700px) {
  .cete_proj_drawer_body.cete_work { gap: 8px; padding-block: 8px; }
  .cete_flow_scroll:not([data-sequence]) { padding-block: 8px; }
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
.cete_room_people,.cete_room_subject { display: flex; gap: 5px; align-items: center; flex-wrap: wrap; }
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
  .cete_room_subject svg { transition: transform var(--cete-fast) ease; }
}
.cete_room_subject[aria-expanded=true] svg { transform: rotate(180deg); }
.cete_room_row .cete_timeline { padding: 10px; }
.cete_room_row .cete_timeline_events > li > :first-child { display: block; }
.cete_room_row > .cete_btn { justify-self: start; }
.cete_proj_drawer_sec {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cete_proj_drawer_sec > p.cete_hint { margin: 0; line-height: 1.6; }
.cete_proj_drawer_sec > .cete_textarea { line-height: 1.6; }
.cete_proj_drawer_sec .cete_proj_drawer_sec_acts { max-width: 100%; }
.cete_proj_drawer_sec .cete_roster_pop_row { padding-inline: 0; }
.cete_proj_drawer_sec .cete_roster_pop_name { flex-wrap: wrap; overflow-wrap: anywhere; }
.cete_proj_drawer_sec .cete_roster_pop_name > span { min-width: 0; }
.cete_proj_drawer_sec .cete_roster_pop_desc { font-size: 12px; margin-top: 2px; }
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
  flex: 1;
  min-width: 0;
}
.cete_proj_file_list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  max-height: 280px;
  overflow-y: auto;
}
.cete_tree_node { display: flex; flex-direction: column; }
.cete_tree_chev { color: var(--cete-fg-4); flex: none; margin-inline: 1px -2px; }
.cete_tree_status { font-size: 12px; line-height: 28px; color: var(--cete-fg-4); padding-left: calc(25px + var(--depth) * 16px); }
button.cete_tree_status { padding-block: 0; border: 0; background: none; font-family: inherit; text-align: left; cursor: pointer; }
button.cete_tree_status:hover { color: var(--cete-fg); }
.cete_file_icon { flex: none; display: block; }
.cete_file_label { display: inline-flex; align-items: center; gap: 7px; flex: 1; min-width: 0; }
.cete_file_label > bdi { flex: 0 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_file_label > small { flex: 1 9 0; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--cete-fg-4); font-size: 12px; font-weight: 400; }
.cete_proj_file_item {
  display: flex;
  align-items: center;
  flex: none;
  gap: 8px;
  height: 28px;
  padding-right: 8px;
  border-radius: 6px;
  font-size: 13px;
  color: var(--cete-fg);
  /* A guide line under the arrow of every open folder above. The hover color covers it. */
  background: repeating-linear-gradient(to right, transparent 0 11px, var(--cete-line) 11px 12px, transparent 12px 16px) 0 0 / calc(var(--depth) * 16px) 100% no-repeat;
}
.cete_proj_file_item:hover { background-color: var(--cete-hover); }
.cete_proj_file_name {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1;
  min-width: 0;
  height: 100%;
  /* Files line up with the icons of folders beside them, which have an arrow first. */
  padding-left: calc(23px + var(--depth) * 16px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
button.cete_proj_file_name { padding-block: 0; padding-right: 0; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.cete_proj_file_name:has(.cete_tree_chev) { padding-left: calc(5px + var(--depth) * 16px); }
span.cete_proj_file_name { color: var(--cete-fg-3); }
.cete_shell button.cete_proj_file_name:focus-visible { outline-offset: -2px; }
.cete_proj_file_name > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_proj_memo_title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.cete_perm_pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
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
  transition: filter var(--cete-fast) ease, border-color var(--cete-fast) ease;
}
.cete_perm_pill[data-tone='ok'] {
  background: color-mix(in srgb, var(--cete-ok) 14%, transparent);
  color: var(--cete-ok);
}
.cete_perm_pill[data-tone='warn'] {
  background: color-mix(in srgb, var(--cete-amber) 14%, transparent);
  color: var(--cete-amber);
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
.cete_proj_member_list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
@media (max-width: 767px) {
  .cete_proj_drawer :is(.cete_btn_sm,.cete_icon_btn,.cete_segment_opt,.cete_perm_pill) { min-height: 34px; }
  .cete_proj_drawer .cete_icon_btn { min-width: 34px; }
  .cete_proj_drawer .cete_line_tab { min-height: 42px; }
}
`
