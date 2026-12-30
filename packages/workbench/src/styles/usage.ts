export const usageStyles = `
.cete_usage {
  container: usage / inline-size;
  min-width: 0;
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  color: var(--cete-fg);
}
.cete_usage :is(p, small) { color: var(--cete-fg-3); line-height: 1.55; margin: 0; }
.cete_usage_mono { font-family: var(--cete-mono); }

.cete_usage > * + * { margin-top: 32px; }
.cete_usage > .cete_usage_toolbar + * { margin-top: 20px; }
.cete_usage > .cete_usage_part + .cete_usage_toolbar { margin-top: 16px; }
.cete_usage_part > h3 { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.4; }
.cete_usage_part > h3 + p { margin-top: 4px; }
/* One account per row: who it is on the left, what is left on the right. */
.cete_subscriptions { margin-top: 12px; border: 1px solid var(--cete-line); border-radius: 8px; background: var(--cete-surface-raised); container-type: inline-size; }
.cete_subscription { display: grid; grid-template-columns: 168px minmax(0, 1fr); gap: 12px 24px; align-items: center; padding: 16px; }
.cete_subscription + .cete_subscription { border-top: 1px solid var(--cete-line); }
.cete_subscription > header { display: flex; align-items: center; gap: 12px; min-width: 0; }
.cete_subscription > header > strong { font-size: 14px; font-weight: 600; }
.cete_subscription > header > .cete_provider_mark { width: 28px; height: 28px; border: 0; background: none; }
.cete_subscription > header > .cete_provider_mark img { width: 24px; height: 24px; }
.cete_subscription > p { margin: 0; }
.cete_subscription > div > p:last-child { margin: 12px 0 0; }
.cete_subscription p > .cete_usage_link { margin-inline-start: 4px; }
.cete_subscription .cete_quota_groups section { grid-template-columns: repeat(auto-fit, minmax(max(160px, 34%), 1fr)); gap: 12px 24px; }
.cete_subscription .cete_quota_groups h5 { grid-column: 1 / -1; }
@container (max-width: 520px) { .cete_subscription { grid-template-columns: minmax(0, 1fr); } }
.cete_usage_toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.cete_usage_toolbar .cete_filter_pill { display: inline-flex; align-items: center; gap: 6px; }

/* Four numbers on the page itself. A frame around each would only add lines. */
.cete_usage_totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-inline: 0; margin-bottom: 0; padding: 8px 0; }
.cete_usage_totals > div { display: grid; gap: 2px; align-content: start; min-width: 0; padding-inline: 20px; }
.cete_usage_totals > div:first-child { padding-left: 0; }
.cete_usage_totals > div + div { border-left: 1px solid var(--cete-line); }
.cete_usage_totals dt, .cete_usage_totals dd { margin: 0; color: var(--cete-fg-3); font-size: 12px; line-height: 18px; }
.cete_usage_totals .cete_usage_kpi_val { color: var(--cete-fg); font-size: 24px; font-weight: 600; line-height: 32px; letter-spacing: -.02em; }

.cete_usage_box > small { display: block; margin-top: 10px; font-size: 12px; }
.cete_usage_box > .cete_text_action { margin: 8px 0 0; }
.cete_usage_head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; margin-bottom: 8px; }
.cete_usage_head strong { font-size: 16px; font-weight: 600; }

/* ── Days as bars ──────────────────────────────────────────────────────────── */
.cete_usage_chart { display: grid; grid-template: 72px 72px 26px / auto minmax(0, 1fr); column-gap: 12px; }
.cete_usage_chart > span { grid-column: 1; justify-self: end; align-self: start; margin-top: -8px; color: var(--cete-fg-4); font-size: 11px; line-height: 16px; }
.cete_usage_chart > div {
  grid-area: 1 / 2 / -1 / 3; display: flex; min-width: 0;
  background: repeating-linear-gradient(to bottom, var(--cete-line) 0 1px, transparent 1px 72px) 0 0 / 100% 145px no-repeat;
}
.cete_usage_chart button {
  position: relative; flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; padding: 0; border: 0; background: none; font: inherit; cursor: pointer;
}
.cete_usage_chart button:disabled { cursor: default; }
.cete_usage_chart i { display: flex; align-items: flex-end; justify-content: center; height: 144px; padding-inline: 2px; }
.cete_usage_chart i > span { display: flex; flex-direction: column-reverse; gap: 2px; width: 100%; max-width: 22px; border-radius: 3px 3px 0 0; overflow: hidden; }
.cete_usage_chart b { flex: 1 1 0; }
.cete_usage_chart div:has(button:enabled:hover) button:not(:hover) i { opacity: .55; }
.cete_usage_legend { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 14px; min-width: 0; color: var(--cete-fg-3); font-size: 12px; }
.cete_usage_legend > span { display: inline-flex; align-items: center; gap: 6px; }
.cete_usage_legend i { width: 10px; height: 10px; border-radius: 3px; }
.cete_usage [data-series='1'] { background: var(--cete-series-1); }
.cete_usage [data-series='2'] { background: var(--cete-series-2); }
.cete_usage [data-series='3'] { background: var(--cete-series-3); }
.cete_usage [data-series='4'] { background: var(--cete-series-4); }
.cete_usage [data-series='5'] { background: var(--cete-series-5); }
.cete_usage [data-series='other'] { background: color-mix(in srgb, var(--cete-fg-4) 55%, var(--cete-surface)); }
.cete_usage_chart small { height: 26px; padding-top: 8px; box-sizing: border-box; color: var(--cete-fg-4); font-size: 11px; line-height: 16px; white-space: nowrap; display: flex; justify-content: center; }

/* ── A year of days ────────────────────────────────────────────────────────── */
.cete_year_scroll { overflow-x: auto; padding: 2px; scrollbar-width: none; }
.cete_year { display: grid; grid-template-columns: 18px repeat(53, minmax(0, 1fr)); grid-template-rows: 18px; min-width: 700px; gap: 3px; }
.cete_year button { display: block; width: 100%; aspect-ratio: 1; padding: 0; border: 0; cursor: pointer; }
:is(.cete_year button, .cete_year_legend i) { border-radius: 3px; background: var(--cete-subtle); }
:is(.cete_year, .cete_year_legend) [data-level='1'] { background: color-mix(in srgb, var(--cete-wave) 26%, var(--cete-surface)); }
:is(.cete_year, .cete_year_legend) [data-level='2'] { background: color-mix(in srgb, var(--cete-wave) 50%, var(--cete-surface)); }
:is(.cete_year, .cete_year_legend) [data-level='3'] { background: color-mix(in srgb, var(--cete-wave) 78%, var(--cete-surface)); }
:is(.cete_year, .cete_year_legend) [data-level='4'] { background: var(--cete-wave-deep); }
.cete_year span { align-self: center; color: var(--cete-fg-4); font-size: 11px; line-height: 1; white-space: nowrap; pointer-events: none; }
.cete_year button:is(:hover, :focus-visible, [aria-pressed=true]) { outline: 2px solid var(--cete-fg-2); outline-offset: 1px; }
.cete_year_legend { display: flex; align-items: center; gap: 3px; color: var(--cete-fg-4); font-size: 11px; }
.cete_year_legend i { width: 11px; height: 11px; }
.cete_year_legend i:first-of-type { margin-left: 4px; }
.cete_year_legend i:last-of-type { margin-right: 4px; }

/* ── Where it went ─────────────────────────────────────────────────────────── */
.cete_usage table { width: 100%; border-collapse: collapse; text-align: right; }
.cete_usage :is(th, td) { padding: 0 0 0 20px; white-space: nowrap; }
.cete_usage th { height: 30px; color: var(--cete-fg-3); font-size: 12px; font-weight: 400; }
.cete_usage td { height: 44px; border-top: 1px solid var(--cete-line); }
.cete_usage :is(th, td):first-child { width: 100%; max-width: 0; padding: 0; text-align: left; }
.cete_usage_entity { display: flex; align-items: center; gap: 10px; }
.cete_usage_lead { display: grid; place-items: center; flex: none; width: 24px; height: 24px; color: var(--cete-fg-3); }
.cete_usage_lead img { width: 18px; height: 18px; object-fit: contain; }
.cete_usage_name, .cete_usage_session { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_usage_name small { margin-left: 8px; font-size: 12px; }
.cete_usage_session { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.cete_usage_session:enabled:hover { color: var(--cete-accent); }
.cete_usage_session:disabled { color: var(--cete-fg-3); cursor: default; }
.cete_usage_share { display: flex; align-items: center; gap: 10px; flex: none; width: 150px; justify-content: flex-end; color: var(--cete-fg-3); font-size: 12px; }
.cete_usage_share i { flex: 1; height: 6px; border-radius: 999px; overflow: hidden; background: var(--cete-subtle); }
.cete_usage_share b { display: block; height: 100%; min-width: 3px; border-radius: 999px; background: var(--cete-wave); }

/* ── Budgets and prices ────────────────────────────────────────────────────── */
/* Rows like the other settings. */
.cete_usage_more { border-bottom: 1px solid var(--cete-line); }
.cete_usage_more details { border-top: 1px solid var(--cete-line); }
.cete_usage_summary { display: flex; align-items: center; gap: 10px; height: 52px; list-style: none; cursor: pointer; user-select: none; }
.cete_usage_summary::-webkit-details-marker { display: none; }
.cete_usage_summary strong { flex: 1; font-size: 14px; font-weight: 500; }
.cete_usage_summary small { font-size: 12px; }
.cete_usage_chev { flex: none; color: var(--cete-fg-3); transition: transform var(--cete-move) var(--cete-ease); }
.cete_usage_more details[open] .cete_usage_chev { transform: rotate(90deg); }
.cete_usage_details_body { display: flex; flex-direction: column; gap: 14px; padding: 2px 0 20px; }
.cete_usage_desc { font-size: 12px; }

.cete_usage_limits {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cete_usage_limit {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface-raised);
}
.cete_usage_limit[data-selected='true'] {
  background: var(--cete-selected);
}
.cete_usage_limit_target {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-weight: 500;
  padding: 2px 4px;
  border-radius: 6px;
  cursor: pointer;
  min-width: 0;
}
@media (hover: hover) {
  .cete_usage_limit_target:hover { background: var(--cete-hover); }
}
.cete_usage_limit_name { overflow-wrap: anywhere; text-align: left; }
.cete_usage_limit_right {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}
.cete_usage_progress {
  width: 92px;
  height: 6px;
  appearance: none;
  -webkit-appearance: none;
  border: none;
  border-radius: 999px;
  overflow: hidden;
  background: color-mix(in srgb, var(--cete-fg) 10%, transparent);
  accent-color: var(--cete-accent);
}
.cete_usage_progress::-webkit-progress-bar {
  background: color-mix(in srgb, var(--cete-fg) 10%, transparent);
  border-radius: 999px;
}
.cete_usage_progress::-webkit-progress-value {
  background: var(--cete-wave-deep);
  border-radius: 999px;
}
.cete_usage_progress[data-level='warn']::-webkit-progress-value {
  background: var(--cete-amber);
}
.cete_usage_progress[data-level='warn'] { accent-color: var(--cete-amber); }
.cete_usage_progress[data-level='over']::-webkit-progress-value,
.cete_usage_progress[data-warn='true']::-webkit-progress-value {
  background: var(--cete-err);
}
.cete_usage_progress[data-level='over'],
.cete_usage_progress[data-warn='true'] { accent-color: var(--cete-err); }
.cete_usage_limit_amount {
  font-size: 13px;
  font-weight: 600;
  color: var(--cete-fg);
}

.cete_usage_model_picks {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cete_usage_model_pick {
  font-family: var(--cete-mono);
  font-size: 12px;
  max-width: 100%;
  overflow-wrap: anywhere;
  text-align: left;
}
.cete_usage_form {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  align-items: end;
}
/* In a window of its own the button shares the row with the fields. */
.cete_usage_form[data-compact] { grid-template-columns: repeat(3, minmax(0, 1fr)) auto; }
.cete_usage_form[data-compact] .cete_usage_form_actions { grid-column: auto; }
.cete_usage_form_actions {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 2px;
}
.cete_usage_check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  color: var(--cete-fg-2);
  cursor: pointer;
}
.cete_usage .cete_input { width: 100%; min-width: 0; box-sizing: border-box; }
.cete_usage .cete_btn { white-space: normal; height: auto; min-height: 32px; max-width: 100%; overflow-wrap: anywhere; }

@container usage (max-width: 620px) {
  .cete_usage_totals { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 14px; }
  .cete_usage_totals > div:nth-child(odd) { padding-left: 2px; border: 0; }
  .cete_usage_form, .cete_usage_form[data-compact] { grid-template-columns: minmax(0, 1fr); }
  .cete_usage :is(th, td) { padding-left: 12px; }
  .cete_usage_share { width: auto; }
  .cete_usage_share i { display: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .cete_usage_chart i > span { transform-origin: bottom; animation: cete_usage_rise var(--cete-move) ease-out; }
  @keyframes cete_usage_rise { from { transform: scaleY(.12); opacity: .3; } }
}
`
