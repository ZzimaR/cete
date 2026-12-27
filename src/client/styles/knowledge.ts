export const knowledgeStyles = `
.cete_save_memory { width: min(560px, 100%); max-height: calc(100dvh - 48px); }
.cete_save_memory .cete_modal_title, .cete_save_memory summary {
  display: flex; align-items: center; gap: 8px;
}
.cete_save_memory .cete_modal_title svg { color: var(--cete-accent); }
.cete_save_memory .cete_modal_body { gap: 12px; }
.cete_save_memory details { border-top: 1px solid var(--cete-line); font-size: 13px; }
.cete_save_memory summary { list-style: none; cursor: pointer; padding-top: 12px; }
.cete_save_memory summary::-webkit-details-marker { display: none; }
.cete_save_memory summary:hover { color: var(--cete-accent); }
.cete_save_memory details[open] summary svg { transform: rotate(90deg); }
.cete_save_memory details .cete_field_grid { margin: 12px 0 8px; }
.cete_save_memory details textarea { min-height: 68px; }
.cete_save_memory .cete_modal_foot > span { margin-right: auto; overflow-wrap: anywhere; }
.cete_save_memory .cete_modal_foot .cete_btn { flex-shrink: 0; }
@media (max-width: 540px) {
  .cete_save_memory .cete_modal_head { padding: 12px 14px; }
  .cete_save_memory .cete_modal_body { padding: 4px 14px 14px; gap: 10px; }
  .cete_save_memory .cete_field_grid { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .cete_save_memory details textarea { min-height: 58px; }
  .cete_save_memory .cete_modal_foot button { min-height: 38px; }
  .cete_save_memory .cete_modal_foot { flex-wrap: wrap; justify-content: flex-end; padding: 12px; }
  .cete_save_memory .cete_modal_error { width: 100%; }
}
.cete_organization { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.cete_finding[data-kind=conflict] .cete_lesson_source,
.cete_group_checks[data-challenged=true] strong { color: light-dark(#a05a09, #ffbe6a); }
.cete_conflicting_notes { display: grid; gap: 6px; min-width: 0; }
.cete_conflicting_notes > div {
  padding: 9px 12px; border-radius: 10px; font-size: 14px; color: var(--cete-fg-2);
  background: var(--cete-hover); white-space: pre-wrap; line-height: 1.55;
}
.cete_finding_footer, .cete_group_checks {
  display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 10px;
  font-size: 13px; min-width: 0;
}
.cete_group_checks strong { color: var(--cete-done); font-weight: 550; }
.cete_finding_footer { border-top: 1px solid var(--cete-line); padding-top: 12px; }
.cete_finding_footer .cete_memory_actions { margin-inline-start: auto; align-items: center; }
.cete_consolidation :is(.cete_finding_footer,.cete_group_checks) details { min-width: 0; padding: 0; border: 0; }
.cete_consolidation :is(.cete_finding_footer,.cete_group_checks) details[open] { flex-basis: 100%; }
.cete_group_checks .cete_memory_link { text-align: start; white-space: normal; max-width: 100%; }
.cete_finding :is(.cete_memory_content, .cete_conflicting_notes > div, .cete_hint) { text-wrap: pretty; }
.cete_finding .cete_input { min-width: 0; width: 100%; }
.cete_cfg_card.cete_consolidation { min-width: 0; gap: 14px; overflow-wrap: anywhere; }
.cete_consolidation :is(summary, .cete_memory_link) { font-size: 13px; }
.cete_consolidation summary { cursor: pointer; color: var(--cete-accent); }
.cete_consolidation details { padding-top: 10px; border-top: 1px solid var(--cete-line); }
.cete_consolidation details[open] > summary { margin-bottom: 8px; }
.cete_consolidation details .cete_memory_card { margin-top: 10px; }
.cete_consolidation > .cete_memory_actions { justify-content: flex-end; gap: 8px; }
.cete_source_choices { display: grid; gap: 6px; max-height: min(40vh, 350px); overflow: auto; }
.cete_source_choices label {
  display: flex; align-items: start; gap: 10px; padding: 10px; cursor: pointer;
  border-radius: 10px; background: var(--cete-hover); font-size: 14px; line-height: 1.5;
}
.cete_source_choices input { margin: 5px 0 0; accent-color: var(--cete-accent); flex: none; }
.cete_source_choices label > span { display: grid; min-width: 0; gap: 8px; }
.cete_source_choices label[data-selected=true] { background: color-mix(in srgb, var(--cete-accent) 8%, transparent); }
.cete_source_choices .cete_rule { gap: 4px; }
.cete_rule, .cete_rule_editor { display: grid; min-width: 0; gap: 10px; overflow-wrap: anywhere; }
.cete_rule_row { display: grid; grid-template-columns: 5.2em minmax(0, 1fr); gap: 8px; align-items: baseline; }
.cete_rule_row > span:first-child { color: var(--cete-fg-3); font-size: 12px; font-weight: 500; }
.cete_rule_row[data-exception] > span:first-child { color: var(--cete-accent); }
.cete_rule_row strong { font-weight: 550; }
.cete_rule_row svg { display: inline-block; margin-inline: 8px; vertical-align: -2px; color: var(--cete-fg-3); }
.cete_rule_editor { container-type: inline-size; }
.cete_rule_editor .cete_memory_link { font-size: 13px; justify-self: start; color: var(--cete-accent); }
.cete_rule_inputs { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) auto; gap: 10px; align-items: end; }
.cete_rule_inputs .cete_field, .cete_rule_inputs input { min-width: 0; width: 100%; }
.cete_rule_inputs .cete_icon_btn { align-self: end; }
@container (max-width: 400px) {
  .cete_rule_inputs { grid-template-columns: minmax(0, 1fr) auto; }
  .cete_rule_inputs .cete_field:nth-child(2) { grid-area: 2 / 1 / 3 / 3; }
}
@media (max-width: 540px) {
  .cete_rule_row { grid-template-columns: minmax(0, 1fr); gap: 2px; }
}
.cete_lifetime { font-size: 12px; color: var(--cete-fg-2); }
.cete_lifetime[data-expired=true] { color: light-dark(#97580a, #ffbe6a); }
.cete_memory_meta, .cete_memory_links, .cete_version_head, .cete_support {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--cete-fg-3);
}
.cete_support { display: inline-flex; gap: 4px; color: var(--cete-done); font-weight: 500; }
.cete_memory_entry .cete_support, .cete_memory_entry .cete_lifetime { margin-inline-start: 8px; }
.cete_memory_conflict { color: light-dark(#97580a, #ffbe6a); }
.cete_memory_links { gap: 4px 10px; margin-inline-start: -6px; }
.cete_memory_close { margin-inline-start: auto; }
.cete_memory_link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border: none;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  color: var(--cete-fg-2);
  font: inherit;
}
.cete_memory_link:is(:hover,:focus-visible) { background: var(--cete-hover); color: var(--cete-accent); }
.cete_memory_link[aria-expanded=true] svg { transform: rotate(180deg); }
.cete_version_list {
  list-style: none;
  margin: 0;
  padding: 14px 0 2px 6px;
  border-top: 1px solid var(--cete-line);
}
.cete_version_row {
  padding: 0 0 16px 17px;
  position: relative;
  border-inline-start: 1px solid var(--cete-line-strong);
  color: var(--cete-fg-2);
  font-size: 14px;
  line-height: 1.6;
}
.cete_version_row:last-child { padding-bottom: 0; }
.cete_version_row::before {
  content: "";
  position: absolute;
  top: 9px;
  left: -4px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--cete-accent) 58%, var(--cete-surface));
  box-shadow: 0 0 0 3px var(--cete-surface);
}
.cete_version_row > div:last-child { white-space: pre-wrap; }
.cete_version_head { justify-content: space-between; margin-bottom: 4px; }
.cete_version_head button { color: var(--cete-accent); }
.cete_memory_center .cete_center_editor input { min-width: 0; max-width: 100%; }
.cete_memory_center .cete_center_editor { scroll-margin-block-start: 12px; }
/* ─── Memory Center & Skill Center ─── */
.cete_memory_center .cete_center_list { min-width: 0; gap: 28px; }
/* One row to find things: search, whose memory, filter, and a menu for the rest. */
.cete_memory_bar { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cete_memory_search {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px; border-radius: 10px;
  background: var(--cete-surface); border: 1px solid var(--cete-line-strong); color: var(--cete-fg-3); transition: border-color var(--cete-fast);
}
.cete_memory_search:focus-within { border-color: color-mix(in srgb, var(--cete-brand) 55%, var(--cete-line-strong)); }
.cete_memory_search svg { flex: none; }
.cete_shell .cete_memory_search input {
  flex: 1; min-width: 0; padding: 0; border: 0; outline: none; background: transparent; color: var(--cete-fg); font: inherit; font-size: 13px;
}
.cete_memory_bar > .cete_select { flex: none; width: 176px; }
.cete_memory_bar > .cete_select .cete_select_menu { max-height: min(60dvh, 420px); }
.cete_memory_bar .cete_select_trigger { height: 36px; background: var(--cete-surface); }
.cete_memory_filter { height: 36px; }
.cete_memory_filter { flex: none; gap: 6px; white-space: nowrap; }
.cete_memory_filter[data-filtered] { color: var(--cete-accent); }
.cete_memory_menu { width: 36px; height: 36px; }
.cete_memory_filters { display: flex; flex-wrap: wrap; gap: 8px; }
.cete_memory_filters button {
  display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 9px 0 11px; border: 0; border-radius: 999px;
  background: var(--cete-accent-soft); color: var(--cete-accent); font: inherit; font-size: 13px; cursor: pointer;
}
.cete_memory_waiting {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 14px; border: 0; border-radius: 10px;
  background: color-mix(in srgb, var(--cete-amber) 10%, transparent); color: var(--cete-fg); font: inherit; font-size: 14px; text-align: start; cursor: pointer;
}
.cete_memory_waiting svg { flex: none; color: var(--cete-fg-3); }
.cete_memory_none { display: grid; justify-items: start; gap: 6px; padding-block: 12px; }
.cete_memory_none .cete_memory_link { font-size: 13px; color: var(--cete-accent); margin-inline-start: -6px; }
.cete_memory_place { min-width: 0; }
.cete_place { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; margin: 0 0 4px; font-size: 13px; font-weight: 400; line-height: 1.6; color: var(--cete-fg-3); min-width: 0; overflow-wrap: anywhere; }
.cete_place strong { font-size: 14px; font-weight: 600; color: var(--cete-fg); min-width: 0; }
.cete_place button { display: inline-flex; align-items: center; gap: 8px; min-width: 0; padding: 0; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.cete_place button:is(:hover, :focus-visible) strong { text-decoration: underline; text-underline-offset: 3px; }
.cete_place > strong::before { content: '·'; margin-inline-end: 8px; color: var(--cete-fg-3); }
.cete_place > svg + strong::before { content: none; }
/* A memory reads as one line. Its actions take the place of the date while you point at it. */
.cete_memory_card {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 16px; min-width: 0; padding: 11px 0;
  border-top: 1px solid var(--cete-line); overflow-wrap: anywhere;
}
.cete_place + .cete_memory_card { border-top: 0; }
.cete_memory_main { display: grid; gap: 4px; min-width: 0; justify-items: start; }
.cete_memory_main > * { max-width: 100%; }
.cete_memory_main > .cete_mem_suggest_diff { width: 100%; }
.cete_memory_main > .cete_memory_actions { margin-top: 6px; }
.cete_memory_card .cete_memory_content { font-weight: 400; line-height: 1.7; }
.cete_memory_content del { color: var(--cete-fg-3); text-decoration-color: var(--cete-fg-3); }
.cete_memory_now { font-size: 13px; line-height: 1.6; color: var(--cete-fg-2); padding-inline-start: 10px; border-inline-start: 2px solid var(--cete-line-strong); }
.cete_memory_notes { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 12px; font-size: 12px; line-height: 1.6; color: var(--cete-fg-3); }
.cete_memory_notes > span { display: inline-flex; align-items: center; gap: 4px; }
.cete_memory_side { position: relative; display: flex; align-items: flex-start; justify-content: flex-end; min-width: 28px; }
.cete_memory_side time { font-size: 12px; line-height: 24px; color: var(--cete-fg-3); white-space: nowrap; }
.cete_memory_tools { display: flex; align-items: center; gap: 2px; margin-block: -2px; }
.cete_memory_panel {
  grid-column: 1 / -1; display: grid; gap: 8px; min-width: 0; margin-top: 10px; padding: 12px 14px; border-radius: 10px; background: var(--cete-hover);
}
.cete_memory_panel .cete_decision_share { padding: 0; background: none; }
.cete_memory_panel .cete_version_row::before { box-shadow: none; }
.cete_memory_panel > .cete_memory_close { justify-self: end; font-size: 12px; }
@media (hover: hover) and (min-width: 541px) {
  .cete_menu_touch { display: none !important; }
  .cete_memory_side { min-width: 122px; }
  .cete_memory_tools { position: absolute; inset-block-start: 0; inset-inline-end: 0; opacity: 0; transition: opacity var(--cete-fast); }
  .cete_memory_side time { transition: opacity var(--cete-fast); }
  .cete_memory_card:is(:hover, :focus-within, [data-open]) > .cete_memory_side .cete_memory_tools { opacity: 1; }
  .cete_memory_card:is(:hover, :focus-within, [data-open]) > .cete_memory_side time { opacity: 0; }
}
@media (hover: none), (max-width: 540px) {
  .cete_memory_tools > .cete_icon_btn:not(.cete_memory_more) { display: none; }
  .cete_memory_tools { margin-block: -8px; }
  .cete_memory_tools .cete_memory_more { width: 40px; height: 40px; }
  .cete_memory_card { gap: 0 8px; }
  .cete_memory_side { flex-wrap: nowrap; gap: 2px; }
}
.cete_menu {
  position: fixed; inset: auto; margin: 0; box-sizing: border-box; min-width: 168px; max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 16px); padding: 5px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin;
  background: var(--cete-surface); color: var(--cete-fg); border: 1px solid var(--cete-line);
  border-radius: 16px; box-shadow: var(--cete-picker-shadow); font-size: 13px;
}
.cete_menu button {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 34px; padding: 0 10px; border: 0; border-radius: 10px;
  background: transparent; color: inherit; font: inherit; text-align: start; cursor: pointer;
}
.cete_menu button:is(:hover, :focus-visible) { background: var(--cete-hover); outline: none; }
.cete_menu button > svg { flex: none; color: var(--cete-fg-3); }
.cete_menu button > span { flex: 1; min-width: 0; }
.cete_menu button small { margin-inline-start: 8px; font-size: 12px; color: var(--cete-fg-3); font-variant-numeric: tabular-nums; }
.cete_menu button[aria-checked=true] { font-weight: 550; }
.cete_menu [role=group] + [role=group] { margin-top: 5px; padding-top: 5px; border-top: 1px solid var(--cete-line); }
.cete_menu_title { display: block; padding: 6px 10px 3px; font-size: 12px; color: var(--cete-fg-3); }
.cete_memory_fixed { margin-top: 14px; border-top: 1px solid var(--cete-line); font-size: 13px; color: var(--cete-fg-2); }
.cete_memory_fixed > summary { padding-block: 12px; cursor: pointer; }
.cete_memory_fixed > div { display: grid; gap: 6px; }
.cete_lesson_help {
  display: flex; align-items: flex-start; gap: 8px;
  font-size: 13px; line-height: 1.55; color: var(--cete-fg-2);
}
.cete_lesson_help svg { margin-top: 2px; flex: none; color: var(--cete-accent); }
.cete_lesson_source {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 12px; font-weight: 600;
  color: var(--cete-accent);
}
.cete_lesson_source[data-kind="rework"] { color: var(--cete-done); }
.cete_lesson_source[data-kind="review"] { color: light-dark(#a05a09, #ffbe6a); }
.cete_lesson_bound { color: var(--cete-fg-2); font-size: 12px; }
.cete_memory_entry span .cete_chip { white-space: normal; max-width: 100%; overflow-wrap: anywhere; }
.cete_mem_suggest_title .cete_memory_scope_chip { cursor: default; }
@media (max-width: 540px) {
  .cete_memory_center .cete_field_grid { grid-template-columns: minmax(0, 1fr); }
}
.cete_center_view {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 24px 32px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  container: knowledge / inline-size;
  max-width: var(--cete-page-width);
  width: 100%;
  margin: 0 auto;
  box-sizing: border-box;
}
.cete_center_toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.cete_center_filters {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 220px;
  max-width: 420px;
}
.cete_center_editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cete_center_checks {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}
.cete_center_list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cete_decision_share {
  display: grid;
  grid-template-columns: minmax(0,1fr);
  gap: 9px;
  padding: 12px;
  border-radius: 10px;
  background: var(--cete-hover);
}
.cete_decision_share > .cete_btn { justify-self: end; }
.cete_decision_share .cete_memory_meta { justify-content: space-between; }
.cete_decision_share .cete_textarea { width: 100%; resize: vertical; }

.cete_memory_card_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.cete_memory_badges {
  min-width: 0;
  max-width: 100%;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.cete_memory_actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.cete_memory_content {
  font-size: 14px;
  font-weight: 500;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}
.cete_skill_grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
  gap: 12px;
}
.cete_skill_card { display: flex; flex-direction: column; justify-content: space-between; }
.cete_memory_scope_chip > span:last-child { overflow: hidden; text-overflow: ellipsis; }
.cete_memory_scope_chip:is(:hover, :focus-visible) > span:last-child { text-decoration: underline; text-underline-offset: 2px; }
.cete_memory_scope_chip {
  font-family: inherit;
  cursor: pointer;
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px 0 3px;
  border-radius: 6px;
  border: 1px solid var(--cete-line);
  background: var(--cete-subtle);
  color: var(--cete-fg);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}
.cete_memory_scope_chip[data-tone='room'] {
  border-color: color-mix(in srgb, var(--cete-done) 28%, var(--cete-line));
  background: color-mix(in srgb, var(--cete-done) 10%, transparent);
}
.cete_skill_bind_avatars {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 2px 8px 2px 3px;
  border-radius: 999px;
  background: var(--cete-subtle);
  border: 1px solid var(--cete-line);
}
.cete_skill_bind_count {
  font-size: 11px;
  color: var(--cete-fg-2);
  font-weight: 500;
  white-space: nowrap;
}

/* ─── Bot Editor Skill Bindings ─── */
.cete_skill_bind_list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_skill_bind_row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cete_skill_bind_row .cete_member_pick {
  flex: 1;
}
.cete_skill_mode_select {
  height: 30px;
  padding: 0 8px;
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  background: var(--dsw-alias-bg-base, transparent);
  color: inherit;
  font: inherit;
  font-size: 12px;
}

/* ─── Composer /skill Tag Chip ─── */
.cete_skill_tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 14%, transparent);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}

.cete_use_hint, .cete_use_label {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--cete-fg-2);
  overflow-wrap: anywhere;
}
.cete_use_label {
  gap: 3px;
  border-radius: 6px;
  padding: 1px 6px;
  font-weight: 500;
  color: var(--cete-done);
  background: color-mix(in srgb, currentColor 8%, transparent);
}
.cete_use_label[data-action=verify] { color: light-dark(#895009, #ffd084); }
.cete_use_label[data-action=ask] { color: var(--cete-sky); }
.cete_feedback_health {
  display: flex; flex-wrap: wrap; gap: 4px 12px; margin-block: 4px 8px;
  font-size: 13px; color: var(--cete-fg); overflow-wrap: anywhere;
}
.cete_feedback_health strong { font-weight: 600; color: var(--cete-amber); }
.cete_judgment_history {
  padding: 8px 12px; border-radius: 10px; font-size: 12px; line-height: 1.55;
  color: var(--cete-fg-2); background: color-mix(in srgb, var(--cete-accent) 5%, transparent);
}
.cete_judgment_title, .cete_judgment_counts {
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px 14px;
}
.cete_judgment_counts { justify-content: flex-start; margin-block: 4px; }
.cete_judgment_counts span:last-child { color: var(--cete-fg-3); margin-left: auto; }
.cete_judgment_note, .cete_judgment_title > span {
  display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--cete-fg-2);
}
.cete_judgment_title > span { font-weight: 600; color: var(--cete-fg); }
.cete_judgment_note svg { flex-shrink: 0; }
.cete_use_gap { padding-block: 3px; }
.cete_use_record { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 12px; min-width: 0; line-height: 1.7; color: var(--cete-fg-2); overflow-wrap: anywhere; }
.cete_use_record > span:first-child { min-width: 0; }
.cete_use_from { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0 10px; min-width: 0; font-size: 12px; color: var(--cete-fg-3); }
.cete_use_from .cete_icon_btn { width: 26px; height: 26px; margin-inline-start: -6px; }
.cete_use_from .cete_memory_link { padding-block: 2px; }

/* ─── What a reply drew on, one quiet line under it ─── */
.cete_trace_wrap { min-width: 0; max-width: 100%; display: flex; flex-direction: column; gap: 6px; }
.cete_trace_wrap[data-open='true'] { width: 100%; }
.cete_trace_toggle {
  align-self: flex-start; display: inline-flex; align-items: center; flex-wrap: wrap; gap: 2px 8px; max-width: 100%;
  margin-inline-start: -6px; padding: 3px 6px; border: 0; border-radius: 10px; background: transparent;
  color: var(--cete-fg-3); font: inherit; font-size: 13px; text-align: start; overflow-wrap: anywhere; cursor: pointer;
  transition: color var(--cete-fast), background var(--cete-fast);
}
.cete_trace_toggle:is(:hover, :focus-visible, [aria-expanded=true]) { color: var(--cete-fg); }
.cete_trace_toggle:hover { background: var(--cete-hover); }
.cete_trace_toggle > svg { flex: none; }
.cete_trace_chev { transition: transform var(--cete-fast) ease; }
.cete_trace_wrap[data-open='true'] .cete_trace_chev { transform: rotate(180deg); }
.cete_trace_panel {
  display: grid; gap: 6px; min-width: 0; margin: 2px 0 6px 6px; padding-inline-start: 14px;
  border-inline-start: 2px solid var(--cete-line-strong); font-size: 14px;
}
.cete_trace_item { display: flex; align-items: baseline; gap: 6px; line-height: 1.45; }
.cete_trace_manage { display: flex; flex-wrap: wrap; gap: 4px 16px; }
@media (max-width: 540px) {
  .cete_trace_wrap .cete_trace_toggle { min-height: 38px; }
  .cete_use_from .cete_icon_btn { width: 38px; height: 38px; }
}
.cete_link_btn {
  border: none;
  background: none;
  padding: 0;
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.cete_link_btn:hover {
  text-decoration: underline;
}

/* ─── Inline Memory Suggestion Cards (inside chat thread) ─── */
.cete_mem_suggest_list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 4px 0 12px;
  max-width: 540px;
}
.cete_mem_suggest {
  overflow-wrap: anywhere;
  min-width: 0;
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.22));
  background: var(--dsw-alias-bg-secondary, rgba(128, 128, 128, 0.06));
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
}
.cete_mem_suggest_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cete_mem_suggest_title .cete_chip { white-space: normal; max-width: 100%; }
.cete_mem_suggest_title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--dsw-alias-label-secondary, #9ca3af);
}
.cete_mem_suggest_title strong {
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 600;
}
.cete_mem_suggest_body {
  line-height: 1.5;
  white-space: pre-wrap;
  color: var(--dsw-alias-label-primary, inherit);
}
.cete_mem_suggest_diff {
  container-type: inline-size;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  line-height: 1.6;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.cete_mem_suggest_diff > div { border-inline-start: 2px solid var(--cete-line-strong); padding-inline-start: 10px; }
.cete_mem_suggest_diff > div > span { font-size: 12px; color: var(--cete-fg-3); }
.cete_mem_suggest_diff > div > div { white-space: pre-wrap; }
@container (min-width: 390px) {
  .cete_mem_suggest_diff > div { display: grid; grid-template-columns: 5em minmax(0, 1fr); gap: 8px; align-items: baseline; }
}
.cete_mem_diff_old { color: var(--cete-fg-2); }
.cete_mem_suggest_diff .cete_mem_diff_new { border-color: var(--cete-accent); font-weight: 500; }
.cete_mem_suggest_diff .cete_mem_diff_new > span { color: var(--cete-accent); }
.cete_mem_suggest_acts {
  flex-wrap: wrap;
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 2px;
}
.cete_mem_suggest_acts .cete_btn {
  height: 28px;
  padding: 0 11px;
  font-size: 12px;
}
.cete_center_toolbar .cete_segment {
  max-width: 100%;
  flex-wrap: wrap;
}
.cete_center_toolbar .cete_segment_opt { height: auto; min-height: 28px; justify-content: center; }
.cete_center_view .cete_hint { margin: 0; }
.cete_templates { margin-top: 4px; }
.cete_templates .cete_skill_card { padding: 16px; }
.cete_templates .cete_skill_card_desc { margin: 0; }
.cete_templates > summary {
  display: flex; align-items: center; gap: 6px; min-height: 32px; margin-bottom: 8px;
  font-size: 14px; font-weight: 600; list-style: none; cursor: pointer;
}
.cete_templates > summary::-webkit-details-marker { display: none; }
.cete_templates > summary:hover svg { color: var(--cete-fg); }
.cete_templates > summary svg { color: var(--cete-fg-3); transition: transform var(--cete-fast) ease; }
.cete_templates[open] > summary svg { transform: rotate(90deg); }
.cete_templates strong small { margin-inline-start: 8px; color: var(--cete-fg-3); font-size: 12px; font-weight: 450; }
.cete_templates .cete_icon_btn { border: 1px solid var(--cete-line-strong); }
.cete_templates .cete_icon_btn:disabled { border-color: transparent; color: var(--cete-ok); opacity: 1; }
@media (max-width: 767px) {
  .cete_center_view { padding: 14px; }
  .cete_center_toolbar .cete_segment_opt { min-height: 36px; }
}
@container knowledge (max-width: 530px) {
  .cete_center_toolbar .cete_segment { display: grid; width: 100%; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .cete_center_toolbar .cete_segment_opt { padding: 5px 3px; overflow-wrap: anywhere; }
  .cete_memory_bar { flex-wrap: wrap; }
  .cete_memory_search { flex-basis: 100%; }
  .cete_memory_bar > .cete_select { flex: 1; width: auto; min-width: 0; }
  .cete_center_filters { max-width: none; min-width: 0; flex-basis: 100%; }
}

/* A first memory starts with an audience and a sentence. */
.cete_saved_note {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
  min-width: 0;
  color: var(--cete-fg-3);
  font-size: 13px;
}
.cete_saved_note { max-width: var(--cete-content-width); color: var(--cete-accent); overflow-wrap: anywhere; }
.cete_composer_wrap .cete_saved_note { margin: 0 auto 10px; }
.cete_memory_start { width: min(100%, 630px); margin: 22px auto; overflow-wrap: anywhere; }
.cete_memory_start > strong { font-size: 16px; font-weight: 600; }
.cete_memory_start > .cete_hint { margin: 6px 0 16px; line-height: 1.65; }
.cete_example_list button {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) 16px;
  gap: 12px;
  align-items: center;
  width: 100%;
  padding: 14px 10px;
  text-align: start;
  font: inherit;
  color: var(--cete-fg-3);
  background: transparent;
  border: none;
  border-top: 1px solid var(--cete-line);
  cursor: pointer;
  transition: background var(--cete-fast);
}
.cete_example_list button:hover { background: var(--cete-hover); }
.cete_example_list b { display: block; font-weight: 600; margin-bottom: 4px; color: var(--cete-fg); }
.cete_example_list span span { font-size: 13px; line-height: 1.6; }
.cete_audience { font-size: 13px; color: var(--cete-accent); line-height: 1.6; overflow-wrap: anywhere; }
.cete_memory_options { color: var(--cete-fg-2); font-size: 13px; min-width: 0; }
.cete_memory_options > summary { cursor: pointer; padding-block: 6px; }
.cete_memory_options > * + * { margin-top: 10px; }
.cete_memory_center .cete_center_editor { flex: none; border: 1px solid var(--cete-line); }
@container knowledge (max-width: 470px) {
  .cete_memory_start { margin-block: 6px; }
  .cete_memory_center .cete_center_editor .cete_field_grid { grid-template-columns: minmax(0,1fr); }
}

.cete_memory_center[data-editing=true] > :is(.cete_memory_bar, .cete_memory_filters, .cete_memory_waiting, .cete_center_list, .cete_lesson_help, .cete_memory_fixed) {
  display: none;
}

.cete_memory_center[data-empty=true] > .cete_memory_bar { display: none; }
`
