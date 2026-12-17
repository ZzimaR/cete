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
  color: #fff;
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
  padding: 14px 16px;
  background: var(--cete-surface);
  border: 1px solid var(--cete-line);
  border-radius: 14px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  overflow-wrap: anywhere;
  flex: none;
  transition: border-color 160ms, box-shadow 160ms;
}
.cete_tasks_panel :is(article:hover,article:focus-within) { border-color: var(--cete-line-strong); }
.cete_tasks_panel article:focus-within { box-shadow: 0 0 0 2px var(--cete-accent-soft); }
.cete_inbox_card_head,.cete_task_card_head,.cete_inbox_card_meta,.cete_task_card_meta,
.cete_inbox_card_actions,.cete_result_missing,.cete_timeline_meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}
.cete_inbox_card_meta,.cete_task_card_meta { flex: 1; }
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
.cete_timeline_meta { padding-top: 8px; border-top: 1px solid var(--cete-line); }
.cete_timeline_meta code { margin-left: auto; }
.cete_result_focus { border-radius: 10px; outline: 2px solid var(--cete-accent-ring); outline-offset: 5px; background: var(--cete-accent-soft); }
.cete_result_missing { padding: 8px 16px; background: var(--cete-subtle); font-size: 13px; }
@container tasks (max-width: 570px) {
  .cete_task_create { display: grid; grid-template-columns: minmax(0,1fr) auto; }
  .cete_task_create > input { grid-row: 1; grid-column: 1/-1; }
  .cete_tasks_head_actions { margin-left: auto; }
  .cete_task_filters { flex-wrap: wrap; }
  .cete_inbox_card,.cete_task_card { padding: 10px 12px; }
  .cete_inbox_card_actions { gap: 5px; }
  .cete_tasks_list .cete_timeline_toggle { flex-basis: 100%; }
  .cete_tasks_list .cete_timeline li > :first-child { display: block; }
  .cete_tasks_list .cete_inbox_card_actions { justify-content: flex-end; }
}
@media (max-width: 767px) {
  .cete_tasks_panel { padding: 8px 10px; gap: 6px; overflow-y: auto; }
  .cete_tasks_panel :is(button, select, input) { min-height: 44px; min-width: 44px; }
  .cete_tasks_list { flex: 1 0 175px; overscroll-behavior: auto; }
  .cete_tasks_body { min-height: 340px; }
}
`
