export const pageStyles = `
/* ── Full pages: one title bar, content centered below it ───────────────────── */
.cete_page { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.cete_page_title {
  display: flex; align-items: center; gap: 9px; margin: 0; min-width: 0;
  font-size: 15px; font-weight: 620; letter-spacing: -.005em; white-space: nowrap; overflow: hidden;
}
.cete_page_title svg { flex: none; color: var(--cete-fg-3); }
.cete_page_head { container: page-head / inline-size; }
.cete_page_actions { display: flex; align-items: center; gap: 8px; flex: none; }
.cete_page > .cete_tasks_panel { padding-top: 18px; }
.cete_page .cete_tasks_schedules { overflow-y: auto; scrollbar-gutter: stable; padding-bottom: 24px; gap: 12px; }
.cete_page .cete_tasks_schedules > * { flex: none; margin-block: 0; }
.cete_usage { container: none; }
@container page-head (max-width: 460px) {
  .cete_page_actions { gap: 6px; }
  .cete_page_actions > .cete_btn { padding-inline: 8px; }
  .cete_page_title > svg, .cete_page_actions > .cete_btn > svg { display: none; }
}
`
