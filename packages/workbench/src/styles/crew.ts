export const crewStyles = `
.cete_crew_receipt {
  display: flex; flex-wrap: wrap; gap: 2px 8px; align-items: center;
  color: var(--cete-fg-3); font-size: 13px; min-height: 30px;
}
.cete_crew_receipt strong { font-weight: 550; color: var(--cete-fg); }
.cete_crew_receipt > svg { color: var(--cete-brand); }
.cete_crew_receipt .cete_text_action { margin: 0; font-size: 12px; white-space: nowrap; }
.cete_turn[data-role=bot] + .cete_contributions { margin-top: -12px; }
.cete_contributions > summary, .cete_contribution > summary {
  display: flex; gap: 8px; align-items: center; width: fit-content; max-width: 100%; box-sizing: border-box;
  padding: 6px 8px; color: var(--cete-fg-2); font-size: 13px; line-height: 1.5; border-radius: 6px;
  list-style: none; cursor: pointer;
}
.cete_contributions > summary { margin-inline-start: -8px; }
.cete_contributions > summary:hover, .cete_contribution > summary:hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_contributions > summary > svg, .cete_contribution > summary > svg { flex: none; color: var(--cete-fg-3); }
.cete_contributions[open] > summary > svg, .cete_contribution[open] > summary > svg { transform: rotate(180deg); }
.cete_contributors { display: inline-flex; flex: none; }
.cete_contributors .cete_av + .cete_av { margin-inline-start: -4px; box-shadow: 0 0 0 1px var(--cete-surface); }
.cete_contributions > summary > [title], .cete_contribution > summary > strong {
  min-width: 0; white-space: nowrap; text-overflow: ellipsis; overflow: hidden;
}
.cete_contributions > div { margin: 4px 0 0 10px; padding-left: 8px; border-left: 1px solid var(--cete-line); }
.cete_contributions .cete_contribution.cete_turn[data-role=bot] { display: block; margin-bottom: 0; }
.cete_contribution > summary { width: 100%; }
.cete_contribution > summary > strong { color: var(--cete-fg); font-weight: 500; }
.cete_contributions[data-single=true] .cete_contribution > summary { display: none; }
.cete_contribution_body { padding: 4px 8px 0; }
.cete_turn_body .cete_delivery_doc {
  width: min(100%, 400px); height: auto; padding: 10px 12px; gap: 12px;
  justify-content: flex-start; text-align: start; border-radius: 8px;
}
.cete_delivery_doc > svg { flex: none; color: var(--cete-fg-3); }
.cete_delivery_doc > svg:last-child { margin-left: auto; }
.cete_delivery_doc > span { min-width: 0; }
.cete_delivery_doc strong { display: block; overflow: hidden; text-overflow: ellipsis; font-size: 14px; font-weight: 550; }
.cete_delivery_doc small { display: block; font-size: 12px; white-space: normal; color: var(--cete-fg-3); font-weight: 400; }
.cete_delivery_doc + .cete_delivery_inline { margin-top: -6px; }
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
`
