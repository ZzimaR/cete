export const crewStyles = `
.cete_crew_receipt {
  display: flex; flex-wrap: wrap; gap: 2px 8px; align-items: center;
  color: var(--cete-fg-3); font-size: 13px; min-height: 30px;
}
.cete_crew_receipt strong { font-weight: 550; color: var(--cete-fg); }
.cete_crew_receipt > svg { color: var(--cete-brand); }
.cete_crew_receipt .cete_text_action { margin: 0; font-size: 12px; white-space: nowrap; }
.cete_crew_launch { width: min(496px, calc(100vw - 32px)); }
.cete_crew_launch .cete_textarea { min-height: 80px; }
.cete_crew_hint, .cete_crew_conflict, .cete_crew_identity small {
  color: var(--cete-fg-3); font-size: 12px; line-height: 1.5;
}
.cete_crew_conflict { margin: 0; padding: 0 22px 12px; color: var(--cete-amber); }
.cete_crew_heading, .cete_crew_member, .cete_crew_pick {
  display: flex; align-items: center; min-width: 0;
}
.cete_crew_heading { gap: 12px; padding-bottom: 4px; }
.cete_crew_heading .cete_text_action { margin: 0 -8px 0 auto; }
.cete_crew_heading .cete_label > span {
  margin-inline-start: 8px; font-weight: 400; font-variant-numeric: tabular-nums; color: var(--cete-fg-3);
}
.cete_crew_member { padding-inline-end: 6px; margin-inline: -6px; border-radius: 8px; }
.cete_crew_member:hover { background: var(--cete-hover); }
.cete_crew_pick {
  flex: 1; gap: 12px; border: none; padding: 8px 6px; font: inherit; border-radius: 8px; text-align: start;
  background: transparent; color: var(--cete-fg); cursor: pointer;
}
.cete_crew_identity { display: grid; min-width: 0; line-height: 1.5; }
.cete_crew_identity strong { font-size: 14px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cete_crew_identity small { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere; overflow: hidden; }
.cete_crew_pick[aria-checked=true] .cete_check {
  color: var(--cete-on-accent); background: var(--cete-accent); box-shadow: none;
}
.cete_composer_foot:has(.cete_crew_open) .cete_composer_tools { flex-wrap: wrap; }
.cete_composer_foot:has(.cete_stop_run) .cete_crew_open span { display: none; }
@container (max-width: 420px) {
  .cete_composer_right .cete_crew_open span { display: none; }
}
`
