export const taskStyles = `
.cete_tasks_panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  width: min(100%, 920px);
  margin: 0 auto;
  padding: 16px 24px;
  container: tasks / inline-size;
  gap: 12px;
  overflow: hidden;
}
.cete_tasks_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.cete_tasks_head_actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.cete_tasks_badge {
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--cete-accent);
  color: var(--cete-on-accent);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 16px;
}
.cete_tasks_badge_run {
  background: var(--cete-done, #2b8a3e);
}
.cete_tasks_err {
  padding: 8px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--cete-err) 12%, transparent);
  color: color-mix(in srgb, var(--cete-err) 60%, var(--cete-fg));
  font-size: 12.5px;
}
.cete_tasks_body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cete_task_inspect { display: inline-flex; align-items: center; gap: 4px; }
.cete_task_create {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.cete_task_select {
  height: 32px;
  padding: 0 10px;
  border-radius: 9px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--cete-surface-2);
  color: var(--cete-fg);
  font: inherit;
  font-size: 12.5px;
  max-width: 100%;
}
.cete_task_input {
  flex: 1 1 200px;
  min-width: 0;
  height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--cete-surface);
  color: var(--cete-fg);
  font: inherit;
  font-size: 12.5px;
  outline: none;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.cete_task_input::placeholder { color: var(--cete-fg-3); }
.cete_task_input:focus {
  border-color: var(--cete-accent);
  box-shadow: 0 0 0 2px var(--cete-accent-soft);
}
.cete_task_filters {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cete_task_filters .cete_filter_pill {
  border-color: transparent;
  border-radius: 7px;
  min-height: 30px;
  font: inherit;
  font-size: 12px;
}
.cete_task_filters .cete_filter_pill[data-active=true] { font-weight: 600; border-color: transparent; }
.cete_task_filters .cete_filter_pill:hover:not([data-active=true]) { background: var(--cete-hover); color: var(--cete-fg); }
.cete_filter_pill {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--cete-line);
  background: transparent;
  color: var(--cete-fg-3);
  font-size: 12px;
  cursor: pointer;
}
.cete_filter_pill[data-active='true'] {
  background: var(--cete-accent-soft);
  border-color: var(--cete-accent-ring);
  color: var(--cete-accent);
  font-weight: 500;
}
.cete_tasks_list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 3px 5px 18px 3px;
  overscroll-behavior: contain;
}
.cete_tasks_empty {
  padding: 32px 16px;
  text-align: center;
  color: var(--cete-fg-3);
  font-size: 13px;
  display: grid; justify-items: center; gap: 14px;
}
.cete_inbox_card, .cete_task_card {
  padding: 14px 12px;
  background: transparent;
  border: 0;
  border-top: 1px solid var(--cete-line);
  border-radius: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
  overflow-wrap: anywhere;
  flex: none;
  transition: border-color 160ms;
}
.cete_tasks_panel :is(article:hover,article:focus-within) { border-color: var(--cete-line-strong); }
.cete_inbox_card_head,.cete_task_card_head,.cete_inbox_card_meta,.cete_task_card_meta,
.cete_inbox_card_actions,.cete_result_missing,.cete_timeline_meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}
.cete_inbox_card_meta,.cete_task_card_meta { flex: 1; }
.cete_task_dependencies { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.cete_inbox_card_actions { padding-top: 3px; }
.cete_inbox_dot { animation: cete_notice_in 260ms ease-out; width: 7px; height: 7px; border-radius: 50%; background: var(--cete-accent); }
.cete_task_obj,.cete_inbox_title { font-size: 15px; font-weight: 600; line-height: 1.5; }
.cete_inbox_card[data-unread=false] .cete_inbox_title { font-weight: 500; color: var(--cete-fg-2); }
.cete_inbox_time { margin-left: auto; }
.cete_inbox_time,.cete_task_note,.cete_timeline_meta { font-size: 12px; color: var(--cete-fg-3); }
.cete_inbox_preview,.cete_live_preview {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 14px;
  line-height: 1.65;
  color: var(--cete-fg-2);
}
.cete_task_result,.cete_inbox_body { min-width: 0; font-size: 15px; line-height: 1.65; }
.cete_text_action {
  font: inherit;
  font-size: 13px;
  min-height: 30px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  border: none;
  padding: 0;
  margin-right: auto;
  background: transparent;
  color: var(--cete-accent);
}
.cete_text_action:hover { text-decoration: underline; }
.cete_text_action svg { transition: transform 160ms ease; }
.cete_text_action[aria-expanded=true] svg { transform: rotate(180deg); }
@keyframes cete_notice_in {
  from { transform: scale(0.65); box-shadow: 0 0 0 5px var(--cete-accent-soft); }
  to { transform: scale(1); box-shadow: 0 0 0 0 transparent; }
}
.cete_task_group { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); }
.cete_task_group h3 { margin: 6px 0 0; color: var(--cete-fg-2); font-size: 13px; font-weight: 600; }
.cete_task_group h3 span { margin-left: 4px; font-weight: 500; color: var(--cete-fg-3); }
.cete_task_status { font-size: 12px; display: inline-flex; gap: 6px; align-items: center;
  padding: 2px 8px; border-radius: 8px; background: var(--cete-subtle); color: var(--cete-fg-2); }
.cete_task_status[data-status=running] { color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_task_status[data-status=completed] { color: color-mix(in srgb, var(--cete-ok) 72%, var(--cete-fg)); background: color-mix(in srgb, var(--cete-ok) 10%, transparent); }
.cete_task_status[data-status=failed] { color: color-mix(in srgb, var(--cete-err) 60%, var(--cete-fg)); background: color-mix(in srgb, var(--cete-err) 10%, transparent); }
.cete_task_status[data-status=paused] { color: var(--cete-done); background: color-mix(in srgb, var(--cete-done) 9%, transparent); }
.cete_timeline,.cete_inbox_body { animation: cete_in 180ms ease-out; }
.cete_timeline { background: var(--cete-subtle); padding: 12px 16px; border-radius: 10px; font-size: 13px; }
.cete_timeline ol { list-style: none; padding: 0; margin: 0; }
.cete_timeline li { position: relative; padding: 0 0 12px 18px; line-height: 20px; }
.cete_timeline li::before { content: ""; position: absolute; left: 0; top: 7px; width: 7px; height: 7px; border-radius: 50%; background: var(--cete-fg-4); }
.cete_timeline li:not(:last-child)::after { content: ""; position: absolute; inset: 16px auto -5px 3px; border-left: 1px solid var(--cete-line-strong); }
.cete_timeline li[data-status=running]::before { background: var(--cete-accent); box-shadow: 0 0 0 4px var(--cete-accent-soft); }
.cete_timeline li:is([data-status=completed],[data-status=done])::before { background: var(--cete-ok); }
.cete_timeline li:is([data-status=error],[data-status=failed])::before { background: var(--cete-err); }
.cete_timeline li > :first-child { display: inline-block; min-width: 98px; margin-right: 8px; color: var(--cete-fg-3); font-variant-numeric: tabular-nums; }
.cete_review_passed {
  display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 550; line-height: 1.5;
  padding: 2px 8px; border-radius: 7px; background: color-mix(in srgb,var(--cete-ok) 10%,var(--cete-surface));
  color: color-mix(in srgb,var(--cete-ok) 66%,var(--cete-fg));
}
.cete_review_receipt { min-width: 0; scroll-margin-block: 12px 32px; }
.cete_receipt_bar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 12px;
  color: var(--cete-fg-3); font-size: 13px;
}
.cete_receipt_bar > span { min-width: 0; overflow-wrap: anywhere; }
.cete_receipt_bar .cete_text_action { margin: 0; flex: none; max-width: 100%; padding-inline: 4px; font-weight: 500; }
.cete_receipt_bar .cete_md_bot_chip { vertical-align: middle; margin-left: 0; }
.cete_review_receipt .cete_timeline { margin-top: 8px; }
.cete_review_request { margin-top: 8px; font-size: 13px; }
.cete_review_request summary { cursor: pointer; }
.cete_review_request > div { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 12em; overflow: auto; margin-top: 6px; }
.cete_reviews, .cete_room_tasks { font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif); font-size: 13px; color: var(--cete-fg); }
.cete_reviews { padding: 16px 18px 12px; border: 1px solid var(--cete-line); background: var(--cete-surface); overflow-wrap: anywhere; line-height: 1.6; }
.cete_review_team, .cete_review_heading, .cete_review_summary, .cete_review_summary span, .cete_reviews summary { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cete_task_card .cete_review_team { display: none; }
.cete_review_team { color: var(--cete-fg-3); margin-bottom: 16px; }
.cete_reviews :is(.cete_review_team,.cete_review_heading) time { margin-left: auto; font-size: 12px; color: var(--cete-fg-3); font-variant-numeric: tabular-nums; }
:is(.cete_review_team,.cete_room_people,.cete_flow_people,.cete_product_owner,.cete_patrol_team,
    .cete_question_meta,.cete_task_card_meta,.cete_inbox_card_meta,.cete_bg_task_chip,.cete_review_roles,
    .cete_task_dependencies,.cete_turn_head) > .cete_md_bot_chip { margin: 0; }
.cete_review_entry { position: relative; margin-left: 10px; padding: 0 0 14px 17px; }
.cete_review_entry::before { content: ''; position: absolute; left: -4px; top: 6px; width: 8px; height: 8px; border-radius: 50%; background: var(--cete-done); }
.cete_review_entry[data-outcome=accepted]::before { background: var(--cete-ok); }
.cete_review_entry:is([data-outcome=returned],[data-outcome=paused])::before { background: #df9131; }
.cete_review_entry[data-outcome=refresh]::before { background: var(--cete-accent); }
.cete_review_entry[data-outcome=refresh] .cete_review_heading span { color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_review_entry:has(+ .cete_review_entry)::after { content: ''; position: absolute; inset: 18px auto -2px 0; border-left: 1px solid var(--cete-line-strong); }
.cete_review_heading { gap: 10px; }
.cete_review_heading b { font-size: 14px; font-weight: 650; }
.cete_review_heading span { color: var(--cete-fg-2); font-size: 12px; padding: 1px 7px; background: var(--cete-subtle); border-radius: 6px; font-weight: 550; }
.cete_review_entry:is([data-outcome=returned],[data-outcome=paused]) .cete_review_heading span { color: color-mix(in srgb,#d68516 70%,var(--cete-fg)); background: #df91311a; }
.cete_review_entry[data-outcome=accepted] .cete_review_heading span { background: color-mix(in srgb,var(--cete-ok) 10%,transparent); color: color-mix(in srgb,var(--cete-ok) 68%,var(--cete-fg)); }
.cete_review_summary, .cete_review_excerpt { margin: 4px 0; color: var(--cete-fg-2); }
.cete_review_summary { gap: 16px; }
.cete_review_excerpt { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.cete_review_entry:has(> details[open]) .cete_review_excerpt { display: none; }
.cete_reviews summary { width: fit-content; cursor: pointer; list-style: none; color: var(--cete-fg-3); font-size: 12px; gap: 3px; padding: 2px 0; }
.cete_reviews summary:hover { color: var(--cete-accent); }
.cete_reviews details[open] > summary svg { transform: rotate(90deg); }
.cete_review_full { margin: 6px 0; overflow-wrap: anywhere; white-space: pre-wrap; line-height: 1.75; }
.cete_review_entry code { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
.cete_review_plan { margin-bottom: 14px; }
.cete_review_plan > summary { font-size: 13px; color: var(--cete-fg-2); font-weight: 600; gap: 5px; }
.cete_review_plan[open] { background: var(--cete-subtle); border-radius: 10px; padding: 10px 13px; }
.cete_reviews .cete_delivery_files, .cete_delivery_files details[open] { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.cete_delivery_files button { font: inherit; font-weight: 500; background: var(--cete-accent-soft); color: var(--cete-accent); display: inline-flex; align-items: center; gap: 5px; border: 0; border-radius: 6px; padding: 3px 8px; cursor: pointer; min-width: 0; max-width: 100%; text-align: left; overflow-wrap: anywhere; }
.cete_delivery_files button:hover { text-decoration: underline; }
.cete_delivery_files button svg { flex: none; }
.cete_review_plan dt { align-self: start; line-height: 25px; }
.cete_inspect { container: inspect / inline-size; flex: 1; min-width: 0; display: flex; position: relative; }
.cete_file_preview {
  display: flex; flex-direction: column; width: 48%; min-width: 0; min-height: 0;
  background: var(--cete-surface); border-left: 1px solid var(--cete-line);
}
.cete_file_preview > header {
  display: flex; align-items: center; gap: 8px; padding: 8px 12px 8px 16px; min-height: 52px;
  border-bottom: 1px solid var(--cete-line);
}
.cete_file_kind {
  display: grid; place-items: center; height: 22px; min-width: 22px; padding: 0 4px;
  border-radius: 5px; background: #3269b9; color: white; font: 700 11px/1 var(--cete-mono);
}
.cete_file_kind:is([data-lang=js],[data-lang=jsx],[data-lang=mjs],[data-lang=cjs]) { background: #f5d74b; color: #372b08; }
.cete_file_kind[data-lang=md] { background: var(--cete-fg-2); color: var(--cete-surface); }
.cete_file_preview header strong { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 14px; font-weight: 600; }
.cete_file_notice { padding: 24px 16px; line-height: 1.65; color: var(--cete-fg-2); }
.cete_file_tools, .cete_file_preview footer {
  display: flex; align-items: center; gap: 8px; padding: 6px 12px; flex-wrap: wrap;
  color: var(--cete-fg-3); font-size: 12px; background: var(--cete-subtle);
}
.cete_file_tools { border-bottom: 1px solid var(--cete-line); }
.cete_file_tools > :first-child, .cete_file_preview footer span:first-child { margin-right: auto; }
.cete_file_tools > span { margin-left: 4px; }
.cete_file_tools button {
  display: inline-flex; align-items: center; gap: 5px; padding: 0 8px; min-height: 28px; cursor: pointer;
  font: inherit; color: inherit; background: transparent; border: none; border-radius: 6px;
}
.cete_file_tools button:hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_file_tools button[aria-pressed=true] { background: var(--cete-accent-soft); color: var(--cete-accent); }
.cete_file_modes { display: flex; gap: 3px; }
.cete_file_preview footer { border-top: 1px solid var(--cete-line); gap: 14px; padding: 8px 16px; }
.cete_file_doc, .cete_file_source {
  min-height: 0; margin: 0; overflow: auto; flex: 1; user-select: text; overscroll-behavior: contain;
}
.cete_file_source {
  --gutter: calc(var(--digits) * 1ch + 32px);
  padding: 14px 12px 24px 14px;
  font: 13.5px/1.72 Consolas, 'SFMono-Regular', monospace; tab-size: 2; white-space: pre;
}
.cete_file_source:has(.cete_source_line) {
  padding-left: calc(var(--gutter) + 14px);
  background: linear-gradient(var(--cete-line), var(--cete-line)) calc(var(--gutter) - 1px) 0 / 1px 100% no-repeat local;
}
.cete_file_source[data-wrap=true] { white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_source_line::before {
  content: attr(data-number); display: inline-block; vertical-align: top; text-align: right;
  box-sizing: border-box; width: var(--gutter); margin-left: calc(-14px - var(--gutter)); margin-right: 14px;
  padding-right: 12px; color: var(--cete-fg-4); user-select: none;
}
.cete_source_line:hover::before { color: var(--cete-accent); }
.cete_file_doc { padding: 22px clamp(16px, 3cqw, 36px); font-size: 14px; line-height: 1.75; overflow-wrap: anywhere; }
.cete_file_doc > .cete_md { max-width: 780px; margin: auto; }
.cete_file_doc .cete_md h1 { font-size: 1.6em; padding-bottom: 12px; border-bottom: 1px solid var(--cete-line); }
.cete_file_doc .cete_md h2 { font-size: 1.22em; margin: 24px 0 12px; }
.cete_file_doc .cete_md :is(ul,ol) { padding-left: 22px; }
.cete_file_preview:has(> header[data-wide=true]) { position: absolute; inset: 0; width: 100%; z-index: 31; }
@container inspect (max-width: 790px) {
  .cete_file_preview { position: absolute; inset: 0; width: 100%; z-index: 31; }
  .cete_file_preview .cete_file_expand { display: none; }
  .cete_file_tools button, .cete_file_preview > header button { min-height: 34px; }
  .cete_file_source { --gutter: calc(var(--digits) * 1ch + 20px); font-size: 13px; }
  .cete_source_line::before { padding-right: 8px; }
}
.cete_review_plan dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 7px 12px; margin: 10px 0 2px; font-size: 13px; }
.cete_review_plan dt { color: var(--cete-fg-3); }
.cete_review_plan dd { margin: 0; }
.cete_review_plan code { display: block; font: inherit; font-weight: 500; line-height: 25px; overflow-wrap: anywhere; }
.cete_review_history { border-top: 1px solid var(--cete-line); padding-top: 8px; }
.cete_review_history ol { margin-top: 12px; }
.cete_timeline_meta { padding-top: 8px; border-top: 1px solid var(--cete-line); }
.cete_timeline_meta code { margin-left: auto; }
/* Paint outside the normal text column so the temporary highlight never
   changes line breaks or shifts the scroll anchor when it disappears. */
.cete_scroll:has(.cete_turn:last-child .cete_review_receipt) { padding-bottom: 36px; }
.cete_turn[data-role=bot] { scroll-margin-block: 12px 36px; }
.cete_shell .cete_turn[data-role=bot]:focus-visible { outline-offset: 7px; border-radius: 7px; }
.cete_turn.cete_result_focus { position: relative; isolation: isolate; }
.cete_shell .cete_turn[data-role=bot].cete_result_focus:focus-visible { outline: none; }
.cete_turn.cete_result_focus::before {
  content: ''; position: absolute; inset: -10px -14px; border-radius: 14px;
  background: color-mix(in srgb,var(--cete-accent) 6%,transparent);
  border: 1px solid var(--cete-accent-ring); pointer-events: none; z-index: -1;
}
@media (max-width: 767px) {
  .cete_turn.cete_result_focus::before { inset-inline: -9px; }
  .cete_reviews { padding: 12px; }
  .cete_review_receipt .cete_review_team { margin-bottom: 8px; }
  .cete_review_receipt .cete_review_entry { padding-bottom: 8px; }
  .cete_review_receipt .cete_findings { margin-block: 9px; gap: 8px; }
  .cete_receipt_bar .cete_text_action { min-height: 36px; }
}
.cete_result_missing { padding: 8px 16px; background: var(--cete-subtle); font-size: 13px; }
@container tasks (max-width: 570px) {
  .cete_task_create { display: grid; grid-template-columns: minmax(0,1fr) auto; }
  .cete_task_create > input, .cete_task_create > button[type=submit] { grid-column: 1/-1; }
  .cete_task_create > input { grid-row: 1; }
  .cete_tasks_head_actions { margin-left: auto; }
  .cete_task_filters { flex-wrap: wrap; }
  .cete_inbox_card,.cete_task_card { padding: 10px 12px; }
  .cete_inbox_card_actions { gap: 5px; }
  .cete_tasks_list .cete_timeline li > :first-child { display: block; }
  .cete_tasks_list .cete_inbox_card_actions { justify-content: flex-end; }
}
@media (max-width: 767px) {
  .cete_tasks_panel { padding: 8px 10px; gap: 6px; overflow-y: auto; }
  .cete_tasks_panel :is(button:not(.cete_md_bot_chip), select, input:not([type=checkbox])) { min-height: 44px; min-width: 44px; }
  .cete_task_inspect { min-height: 44px; }
  .cete_task_inspect input { width: 16px; height: 16px; }
  .cete_tasks_list { flex: 1 0 175px; overscroll-behavior: auto; }
  .cete_tasks_body { min-height: 340px; }
}
:is(.cete_inbox_card,.cete_task_card) > .cete_question { border: none; padding: 0; background: transparent; }
:is(.cete_inbox_card,.cete_task_card) .cete_question_text { font-size: 14px; }
@container tasks (max-width: 375px) {
  .cete_tasks_head { gap: 4px; }
  .cete_task_card_meta { gap: 4px; }
  .cete_task_card_meta .cete_task_status { padding-inline: 5px; }
  .cete_tasks_head .cete_segment_opt { padding-inline: 7px; gap: 3px; }
  .cete_tasks_head .cete_segment_opt svg { display: none; }
  .cete_tasks_head .cete_tasks_badge { margin-left: 0; }
  .cete_tasks_head_actions { gap: 2px; }
}
.cete_reviews[data-compact=true] .cete_review_entry { margin: 0; padding: 0 0 8px; }
.cete_reviews[data-compact=true] .cete_review_entry::before { display: none; }
.cete_reviews[data-compact=true] .cete_review_summary { margin-top: 0; }
`
