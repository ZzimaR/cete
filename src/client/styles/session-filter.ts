export const sessionFilterStyles = `
.cete_session_search { container: session-search / inline-size; }
.cete_session_search .cete_modal_head { gap: 8px; }
.cete_session_search .cete_modal_head > :is(.cete_segment, .cete_icon_btn) { flex: none; }
.cete_session_search select.cete_session_scope {
  margin-inline-start: auto;
  width: min(42%, 155px);
  min-width: 0;
  text-overflow: ellipsis;
}
.cete_session_search .cete_session_filters { flex-wrap: nowrap; padding-inline: 22px; }
.cete_session_search .cete_session_filters > input { flex: 1; min-width: 0; }
.cete_session_search .cete_session_filters > button { flex: none; }
.cete_session_search .cete_session_hit {
  display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: 10px;
}
.cete_switch { display: grid; padding-bottom: 6px; }
.cete_switch h3 { margin: 10px 8px 4px; font-size: 12px; font-weight: 500; color: var(--cete-fg-3); }
.cete_switch h3:first-child { margin-top: 0; }
.cete_session_search .cete_switch .cete_session_hit { grid-template-columns: auto minmax(0, 1fr) auto; padding: 8px 12px; }
.cete_switch .cete_session_hit:hover { background: var(--cete-hover); }
.cete_switch kbd { grid-column: 3; grid-row: 1 / span 2; }
.cete_switch kbd, .cete_guide_keys kbd {
  padding: 2px 7px; border-radius: 6px; background: var(--cete-subtle); color: var(--cete-fg-2);
  font-family: inherit; font-size: 11.5px; font-variant-numeric: tabular-nums;
}
.cete_guide_keys { margin: 0; }
.cete_guide_keys > div { display: flex; justify-content: space-between; gap: 16px; padding: 9px 2px; font-size: 13.5px; }
.cete_guide_keys > div + div { border-top: 1px solid var(--cete-line); }
.cete_guide_keys dd { margin: 0; color: var(--cete-fg-3); }
.cete_session_hit > .cete_av { grid-row: span 2; }
.cete_session_hit > :is(strong,small) { grid-column: 2; }
@container session-search (max-width: 460px) {
  .cete_session_search .cete_modal_head { flex-wrap: wrap; padding: 10px 10px 0; }
  .cete_session_search .cete_segment_opt { padding-inline: 8px; }
  .cete_session_search select.cete_session_scope { order: 3; width: 100%; max-width: 100%; }
  .cete_session_search :is(.cete_session_filters, .cete_modal_body) { padding: 10px; }
}
`
