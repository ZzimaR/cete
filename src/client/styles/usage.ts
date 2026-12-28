export const usageStyles = `
.cete_usage_scroll {
  min-height: 0;
  overflow: auto;
  padding: 2px 6px 28px;
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  color: var(--cete-fg);
}
.cete_usage_scroll > * + * { margin-top: 14px; }
.cete_usage_scroll :is(p, small) { color: var(--cete-fg-3); line-height: 1.55; margin: 0; }
.cete_usage_mono { font-family: var(--cete-mono); }
.cete_usage_muted { color: var(--cete-fg-4); }

/* ── Top toolbar & segmented range control ─────────────────────────────────── */
.cete_usage_toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.cete_usage_seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 10px;
  background: var(--cete-subtle);
  border: 1px solid var(--cete-line);
  max-width: 100%;
  flex-wrap: wrap;
}
.cete_usage_seg_btn {
  border: none;
  border-radius: 6px;
  padding: 5px 12px;
  background: transparent;
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease, box-shadow var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_usage_seg_btn:hover:not(:disabled):not([data-active='true']) {
    color: var(--cete-fg);
    background: var(--cete-hover);
  }
}
.cete_usage_seg_btn[data-active='true'] {
  background: var(--cete-surface);
  color: var(--cete-fg);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12), inset 0 0 0 1px var(--cete-line);
}
.cete_usage_toolbar_meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.cete_usage_loading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--cete-fg-3);
}

/* ── KPI grid ──────────────────────────────────────────────────────────────── */
.cete_usage_grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
.cete_usage_kpi {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 15px;
  border-radius: 16px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  min-width: 0;
  overflow-wrap: anywhere;
  transition: border-color var(--cete-fast) ease;
}
.cete_usage_kpi:hover { border-color: var(--cete-line-strong); }
.cete_usage_kpi_accent {
  background: var(--cete-accent-soft);
  border-color: color-mix(in srgb, var(--cete-accent) 28%, var(--cete-line));
}
.cete_usage_kpi_accent .cete_usage_kpi_val { color: var(--cete-accent); }
.cete_usage_kpi[data-tone='ok'] .cete_usage_kpi_val { color: var(--cete-ok); }
.cete_usage_kpi_label {
  font-size: 12px;
  color: var(--cete-fg-3);
  font-weight: 500;
}
.cete_usage_kpi_val {
  display: block;
  font-size: 24px;
  font-weight: 650;
  letter-spacing: -0.03em;
  line-height: 1.25;
  margin-top: 2px;
}
.cete_usage_kpi_sub {
  font-size: 12px;
  color: var(--cete-fg-4);
  margin-top: 2px;
}

/* ── Cards & token color legend ────────────────────────────────────────────── */
.cete_usage_box {
  border: 1px solid var(--cete-line);
  border-radius: 16px;
  padding: 16px;
  background: var(--cete-surface);
  overflow-wrap: anywhere;
}
.cete_usage_box > * + * { margin-top: 12px; }
.cete_usage_box_head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.cete_usage_section_title {
  font-size: 13px;
  font-weight: 600;
  color: var(--cete-fg);
}
.cete_usage_day_readout {
  font-size: 12px;
  color: var(--cete-fg-3);
}

.cete_usage i[data-kind] { display: block; background: var(--cete-accent); }
.cete_usage i[data-kind='cached'] { background: color-mix(in srgb, var(--cete-fg) 64%, var(--cete-surface)); }
.cete_usage i[data-kind='output'] { background: color-mix(in srgb, var(--cete-fg) 37%, var(--cete-surface)); }

.cete_usage_mix {
  display: flex;
  height: 7px;
  border-radius: 999px;
  overflow: hidden;
  gap: 2px;
  background: var(--cete-subtle);
}
.cete_usage_mix i {
  height: 100%;
  min-width: 3px;
  border-radius: 999px;
}

.cete_usage_legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
}
.cete_usage_legend_item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.cete_usage_legend_item i,
.cete_usage_rate_label i {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex: none;
}
.cete_usage_legend_name { color: var(--cete-fg-3); }
.cete_usage_legend_num { font-weight: 600; color: var(--cete-fg); }

/* ── Daily chart ───────────────────────────────────────────────────────────── */
.cete_usage_chart {
  height: 120px;
  padding-top: 8px;
  display: flex;
  gap: 4px;
  align-items: flex-end;
  justify-content: space-around;
  border-bottom: 1px solid var(--cete-line);
  background: repeating-linear-gradient(to top, transparent 0 28px, color-mix(in srgb, var(--cete-line) 70%, transparent) 28px 29px);
}
.cete_usage_bar_col {
  display: flex;
  flex: 1;
  align-items: flex-end;
  justify-content: center;
  height: 100%;
  max-width: 38px;
  padding: 0 2px;
  border-radius: 6px 6px 0 0;
  cursor: pointer;
  transition: background var(--cete-fast) ease;
}
.cete_usage_bar_col:is(:hover, :focus, [data-active='true']) {
  background: var(--cete-hover);
  outline: none;
}
.cete_usage_bar_stack {
  width: 100%;
  max-width: 24px;
  display: flex;
  flex-direction: column-reverse;
  border-radius: 6px 6px 0 0;
  overflow: hidden;
  transform-origin: bottom;
  transition: filter var(--cete-fast) ease;
}
.cete_usage_bar_col:is(:hover, :focus, [data-active='true']) .cete_usage_bar_stack {
  filter: brightness(1.12);
}
.cete_usage_axis {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px !important;
}
.cete_usage_notice {
  padding: 8px 11px;
  border-radius: 10px;
  background: var(--cete-subtle);
  border: 1px solid var(--cete-line);
  font-size: 12px;
  color: var(--cete-fg-3);
  line-height: 1.5;
}
.cete_usage_empty_text { font-size: 13px; }

/* ── Breakdown tabs & rich table ───────────────────────────────────────────── */
.cete_usage_breakdown { padding: 14px 16px 10px; }
.cete_usage_tabs {
  display: flex;
  flex-wrap: wrap;
  padding-block: 3px;
  align-items: center;
  gap: 6px;
}
.cete_usage_tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  transition: background var(--cete-fast) ease, border-color var(--cete-fast) ease, color var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_usage_tab:hover:not([data-active='true']) {
    background: var(--cete-hover);
    color: var(--cete-fg);
  }
}
.cete_usage_tab_count {
  font-size: 11px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--cete-subtle);
  color: var(--cete-fg-4);
  line-height: 16px;
}
.cete_usage_tab[data-active='true'] .cete_usage_tab_count {
  background: color-mix(in srgb, var(--cete-accent) 18%, transparent);
  color: var(--cete-accent);
}

.cete_usage_table {
  overflow-x: auto;
  max-height: 360px;
  margin-top: 12px;
}
.cete_usage table {
  width: 100%;
  text-align: right;
  border-collapse: separate;
  border-spacing: 0;
}
.cete_usage thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--cete-surface);
  color: var(--cete-fg-3);
  font-size: 12px;
  font-weight: 500;
  padding: 8px 10px;
  border-bottom: 1px solid var(--cete-line);
  white-space: nowrap;
}
.cete_usage tbody td {
  padding: 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--cete-line) 75%, transparent);
  vertical-align: middle;
}
.cete_usage tbody tr:last-child td { border-bottom: none; }
@media (hover: hover) {
  .cete_usage tbody tr:hover td { background: var(--cete-hover); }
  .cete_usage tbody tr:hover td:first-child { border-radius: 10px 0 0 10px; }
  .cete_usage tbody tr:hover td:last-child { border-radius: 0 10px 10px 0; }
}
.cete_usage :is(td, th):first-child {
  text-align: left;
  padding-left: 8px;
}
.cete_usage :is(td, th):last-child { padding-right: 8px; }

.cete_usage_entity {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.cete_usage_entity_body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cete_usage_entity_title {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.cete_usage_entity_name {
  font-weight: 550;
  color: var(--cete-fg);
  overflow-wrap: anywhere;
}
.cete_usage_badge_icon {
  width: 28px;
  height: 28px;
  border-radius: 10px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--cete-subtle);
  color: var(--cete-fg-2);
  border: 1px solid var(--cete-line);
}
.cete_usage_badge_sm {
  width: 22px;
  height: 22px;
  border-radius: 6px;
}
.cete_usage_badge_icon[data-tone='model'],
.cete_usage_badge_icon[data-tone='global'] {
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
  border-color: transparent;
}
.cete_usage_badge_icon[data-tone='room'] {
  background: color-mix(in srgb, var(--cete-done) 14%, transparent);
  color: var(--cete-done);
  border-color: transparent;
}
.cete_usage_badge_icon[data-tone='bot'],
.cete_usage_badge_icon[data-tone='kind'] {
  background: color-mix(in srgb, var(--cete-ok) 13%, transparent);
  color: var(--cete-ok);
  border-color: transparent;
}
.cete_usage_badge_icon[data-tone='budget'] {
  background: color-mix(in srgb, var(--cete-done) 12%, transparent);
  color: var(--cete-done);
  border-color: transparent;
}

.cete_usage_row_meter {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cete_usage_row_track {
  flex: 1;
  max-width: 180px;
  min-width: 40px;
  height: 5px;
  border-radius: 999px;
  background: var(--cete-subtle);
  overflow: hidden;
  display: flex;
}
.cete_usage_row_fill {
  display: flex;
  height: 100%;
  border-radius: 999px;
  overflow: hidden;
}
.cete_usage_row_fill i { height: 100%; }
.cete_usage_row_share {
  font-size: 11px;
  color: var(--cete-fg-4);
  white-space: nowrap;
}
.cete_usage_num_cell { white-space: nowrap; }
.cete_usage_cell_main {
  display: block;
  font-weight: 500;
  color: var(--cete-fg);
}
.cete_usage_cell_sub {
  display: block;
  font-size: 11px;
  color: var(--cete-fg-4);
  margin-top: 1px;
}
.cete_usage_empty {
  padding: 26px 12px;
  text-align: center;
  color: var(--cete-fg-3);
  font-size: 13px;
}

/* ── Collapsible cards (Budgets & Model prices) ────────────────────────────── */
.cete_usage_details { padding: 0; }
.cete_usage_summary {
  list-style: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 13px 16px;
  border-radius: 16px;
  font-weight: 600;
  font-size: 13px;
  user-select: none;
  transition: background var(--cete-fast) ease;
}
.cete_usage_details[open] .cete_usage_summary { border-radius: 16px 16px 0 0; }
.cete_usage_summary::-webkit-details-marker { display: none; }
@media (hover: hover) {
  .cete_usage_summary:hover { background: var(--cete-hover); }
}
.cete_usage_summary_left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}
.cete_usage_chev {
  flex: none;
  color: var(--cete-fg-3);
  transition: transform var(--cete-fast) ease;
}
.cete_usage_details[open] .cete_usage_chev { transform: rotate(180deg); }
.cete_usage_details_body {
  padding: 0 16px 16px;
  margin-top: 0 !important;
  border-top: 1px solid var(--cete-line);
  padding-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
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
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--cete-line);
  background: var(--cete-subtle);
}
.cete_usage_limit[data-selected='true'] {
  border-color: var(--cete-accent-ring);
  background: var(--cete-accent-soft);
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
  background: var(--cete-accent);
  border-radius: 999px;
}
.cete_usage_progress[data-warn='true']::-webkit-progress-value {
  background: var(--cete-err);
}
.cete_usage_progress[data-warn='true'] { accent-color: var(--cete-err); }
.cete_usage_limit_amount {
  font-size: 13px;
  font-weight: 550;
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
.cete_usage_rate_label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.cete_usage_form {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  align-items: end;
}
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

@container tasks (max-width: 620px) {
  .cete_usage_grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cete_usage_kpi_val { font-size: 16px; }
  .cete_usage_form { grid-template-columns: minmax(0, 1fr); }
  .cete_usage_scroll { padding-inline: 0; font-size: 12px; }
  .cete_usage_box { padding: 12px; }
  .cete_usage_details { padding: 0; }
  .cete_usage_summary { padding: 11px 12px; }
  .cete_usage_details_body { padding: 12px; }
  .cete_usage thead th,
  .cete_usage tbody td { padding: 8px 6px; }
  .cete_usage_row_track { max-width: 96px; }
}
@media (prefers-reduced-motion: no-preference) {
  .cete_usage_bar_stack { animation: cete_usage_rise var(--cete-move) ease-out; }
  @keyframes cete_usage_rise { from { transform: scaleY(0.12); opacity: 0.3; } }
}
@container tasks (max-width: 620px) {
  .cete_usage_tabs { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); }
  .cete_usage_tabs .cete_usage_tab {
    grid-column: span 3;
    flex-wrap: wrap;
    justify-content: center;
    gap: 3px;
    padding: 5px 3px;
    border-radius: 10px;
    overflow-wrap: anywhere;
  }
  .cete_usage_tab:nth-child(n+5) { grid-column: span 4; }
}
`
