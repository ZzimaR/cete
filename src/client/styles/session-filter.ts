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
.cete_session_hit > .cete_av { grid-row: span 2; }
.cete_session_hit > :is(strong,small) { grid-column: 2; }
@container session-search (max-width: 460px) {
  .cete_session_search .cete_modal_head { flex-wrap: wrap; padding: 10px 10px 0; }
  .cete_session_search .cete_segment_opt { padding-inline: 8px; }
  .cete_session_search select.cete_session_scope { order: 3; width: 100%; max-width: 100%; }
  .cete_session_search :is(.cete_session_filters, .cete_modal_body) { padding: 10px; }
}
`
