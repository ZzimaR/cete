export const pageStyles = `
/* ── Full pages: one title bar, content centered below it ───────────────────── */
.cete_page { position: relative; flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.cete_page_chrome { flex: none; display: flex; flex-direction: column; }
.cete_page_title_wrap { display: flex; flex-direction: column; min-width: 0; }
.cete_page_title {
  display: flex; align-items: center; gap: 9px; margin: 0; min-width: 0;
  font-size: 16px; font-weight: 600; letter-spacing: -.005em; white-space: nowrap; overflow: hidden;
}
.cete_page_subtitle { font-size: 12px; color: var(--cete-fg-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_page_subbar { padding: 0 24px; border-bottom: 1px solid var(--cete-line); background: var(--cete-canvas); }
.cete_page_subbar .cete_line_tabs { border-bottom: 0; margin-bottom: -1px; }
.cete_page_title svg { flex: none; color: var(--cete-fg-3); }
.cete_page_head { container: page-head / inline-size; }
.cete_page_actions { display: flex; align-items: center; gap: 8px; flex: none; }
.cete_page > .cete_tasks_panel { padding-top: 18px; }
.cete_page .cete_tasks_schedules { overflow-y: auto; scrollbar-gutter: stable; padding-bottom: 24px; gap: 12px; }
.cete_page .cete_tasks_schedules > :not(dialog) { flex: none; margin-block: 0; }
.cete_tasks_schedules .cete_schedule_add { align-self: flex-start; }
.cete_schedule_editor { container: schedule / inline-size; }
@container schedule (min-width: 370px) {
  .cete_schedule_editor .cete_field_grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container schedule (max-width: 460px) {
  .cete_schedule_editor .cete_modal_body { gap: 12px; padding-inline: 16px; }
  .cete_schedule_editor .cete_textarea { min-height: 72px; }
}
@container page-head (max-width: 460px) {
  .cete_page_actions { gap: 6px; }
  .cete_page_actions > .cete_btn { padding-inline: 8px; }
  .cete_page_title > svg, .cete_page_actions > .cete_btn > svg { display: none; }
}

/* ── Agent home page ───────────────────────────────────────────────────────── */
.cete_page_title > span { overflow: hidden; text-overflow: ellipsis; }
.cete_page_head .cete_header_left { gap: 10px; }
.cete_agent_page { container: agent-page / inline-size; }
.cete_agent_page .cete_agent_row:focus-visible { outline-offset: -2px; }
.cete_agent_tabs { gap: 10px; margin: 0; padding-inline: max(28px, calc((100% - 780px) / 2)); scrollbar-width: none; }
.cete_agent_tabs .cete_line_tab { padding: 10px 6px 12px; font-size: 14px; }
.cete_agent_scroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-gutter: stable both-edges; padding: 26px 28px 72px; }
.cete_agent_page .cete_set_body { gap: 30px; }
.cete_agent_about { margin: 0 0 -10px; color: var(--cete-fg-2); font-size: 14px; line-height: 1.6; overflow-wrap: anywhere; }
.cete_agent_now { display: flex; align-items: center; gap: 10px; min-height: 56px; font-size: 14px; }
.cete_agent_now i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--cete-fg-4); }
.cete_agent_now[data-busy=true] i { background: var(--cete-ok); }
.cete_agent_now[data-failed=true] i { background: var(--cete-err); }
.cete_agent_now strong { font-weight: 600; }
.cete_agent_now > span { margin-left: auto; color: var(--cete-fg-3); font-size: 13px; }
.cete_agent_need { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 8px 0; font-size: 14px; }
.cete_agent_need > svg { flex: none; color: var(--cete-amber); }
.cete_agent_need > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cete_agent_approval { padding: 14px 0; }
.cete_agent_approval .cete_approval { max-width: none; margin: 0; }
.cete_agent_row {
  display: flex; align-items: center; gap: 14px; min-height: 56px; padding-block: 9px;
  border: 0; background: transparent; color: inherit; font: inherit; font-size: 14px; text-align: start; cursor: pointer; transition: background var(--cete-fast);
}
.cete_agent_row:is(:hover, :focus-visible) { background: var(--cete-hover); }
.cete_agent_row > svg { flex: none; color: var(--cete-fg-3); }
.cete_agent_row > span { display: grid; gap: 2px; flex: 1; min-width: 0; }
.cete_agent_row :is(strong, small, em) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_agent_row strong { font-weight: 500; }
.cete_agent_row small { font-size: 12px; color: var(--cete-fg-3); }
.cete_agent_row small[data-tone=error] { color: var(--cete-err); }
.cete_agent_row small[data-tone=busy] { color: var(--cete-ok); }
.cete_agent_row em { flex: 0 1 auto; min-width: 0; font-style: normal; font-size: 13px; color: var(--cete-fg-3); }
.cete_agent_row time { flex: none; font-size: 12px; color: var(--cete-fg-3); font-variant-numeric: tabular-nums; }
.cete_agent_rooms { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 9px 0; font-size: 14px; }
.cete_agent_delta ins { color: var(--cete-ok); text-decoration: none; }
.cete_agent_delta del { color: var(--cete-err); text-decoration: none; }
.cete_agent_rooms > span { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.cete_agent_rooms button {
  display: inline-flex; align-items: center; gap: 6px; max-width: 200px; padding: 4px 10px 4px 5px; border: 1px solid var(--cete-line-strong); border-radius: 999px;
  background: none; color: var(--cete-fg-2); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.cete_agent_rooms button:hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_agent_page .cete_set_block { gap: 20px; }
.cete_agent_page .cete_prompt_panel { display: flex; flex-direction: column; gap: 12px; }
.cete_agent_page .cete_prompt_panel :is(.cete_prompt_input, .cete_prompt_preview) { min-height: 220px; max-height: 52dvh; field-sizing: content; }
.cete_agent_delete { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.cete_agent_schedule { display: grid; gap: 14px; }
.cete_agent_schedule > * { margin-block: 0; }
.cete_agent_page .cete_schedule_add { justify-self: start; }
.cete_agent_save {
  position: absolute; z-index: 4; left: 50%; bottom: 20px; transform: translateX(-50%);
  display: flex; align-items: center; gap: 8px; max-width: calc(100% - 24px); padding: 8px 8px 8px 18px;
  background: var(--cete-surface-overlay); border: 1px solid var(--cete-line-strong); border-radius: 12px; box-shadow: var(--cete-shadow-overlay); font-size: 13px;
  animation: cete_float_in var(--cete-fast) var(--cete-ease) both;
}
@keyframes cete_float_in { from { opacity: 0; translate: 0 6px; } }
.cete_agent_save > span { margin-right: 14px; min-width: 0; overflow-wrap: anywhere; }
.cete_agent_save > span[data-error=true] { color: var(--cete-err); }
.cete_agent_save .cete_btn { flex: none; }
@container agent-page (max-width: 560px) {
  .cete_agent_tabs { padding-inline: 12px; gap: 4px; }
  .cete_agent_tabs .cete_line_tab { font-size: 13px; }
  .cete_agent_scroll { padding: 18px 12px 84px; }
  .cete_agent_row em { max-width: 48%; }
  .cete_agent_now { flex-wrap: wrap; padding-block: 12px; }
}
`
