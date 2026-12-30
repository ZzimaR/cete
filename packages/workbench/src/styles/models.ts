export const modelStyles = `
/* ── Choosing a model: providers on the left, their models on the right ─────── */
.cete_popover.cete_model_browser { width: min(456px, 100vw - 16px); padding: 0; }
.cete_popover.cete_model_browser:popover-open { display: flex; flex-direction: column; max-height: min(560px, 100dvh - 16px); overflow: visible; }
.cete_model_browser > :not(.cete_model_columns) { flex: none; }
.cete_model_columns { position: relative; display: grid; grid-template-columns: 52px minmax(0, 1fr); min-height: 0; }
.cete_model_rail {
  contain: size; display: flex; flex-direction: column; align-items: center; min-height: 0; padding-bottom: 8px;
  border-inline-end: 1px solid var(--cete-line);
}
.cete_model_rail > .cete_icon_btn { width: 36px; height: 36px; margin-top: 8px; }
.cete_rail_tab .cete_provider_mark { width: 22px; height: 22px; font-size: 12px; border-radius: 6px; }
:is(.cete_rail_tab, .cete_model_group, .cete_plan_in_use) .cete_provider_mark[data-logo] { border: 0; background: none; }
.cete_rail_tab .cete_provider_mark img { width: 19px; height: 19px; }
.cete_model_main { display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 8px 8px 0; }
.cete_model_browser .cete_model_search { flex: none; height: 36px; margin: 0; }
.cete_model_list { position: relative; min-height: 60px; margin-inline-end: -4px; padding: 4px 4px 8px 0; overflow-y: auto; overscroll-behavior: contain; }
.cete_model_list > .cete_empty { height: 100%; align-content: center; padding-block: 0; }
.cete_model_group header, .cete_model_option { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cete_model_group header { min-height: 32px; padding: 8px 8px 0; }
.cete_model_group strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 12px; font-weight: 500; color: var(--cete-fg-3); }
.cete_model_group .cete_provider_mark, .cete_plan_in_use .cete_provider_mark { width: 18px; height: 18px; font-size: 11px; border-radius: 6px; }
:is(.cete_model_group, .cete_plan_in_use) .cete_provider_mark img { width: 16px; height: 16px; }
.cete_popover .cete_model_group[role=group] { margin: 0; padding: 0; border: 0; }

.cete_menu_row.cete_model_row { gap: 0; min-height: 38px; padding: 0; cursor: default; }
.cete_model_row:is(:hover, :focus-within) { background: var(--cete-hover); }
.cete_model_row[data-on] { background: var(--cete-selected); }
.cete_model_row > button { height: 38px; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.cete_model_row > button:focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: -2px; border-radius: 10px; }
.cete_model_row > button:disabled { cursor: default; }
.cete_model_option { flex: 1; padding: 0 8px; text-align: start; }
.cete_model_option > i { flex: 0 0 18px; display: grid; place-items: center; color: var(--cete-accent); }
.cete_model_option > :is(span, small) { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_model_option > span { font-size: 14px; }
.cete_model_row[data-on] .cete_model_option > span { font-weight: 600; }
.cete_model_option > small { font-size: 12px; font-weight: 400; color: var(--cete-fg-3); }
.cete_model_option:disabled { opacity: .55; }
.cete_fast_mark { flex: none; color: var(--cete-amber); }
.cete_model_star { flex: none; display: grid; place-items: center; width: 28px; padding: 0; color: var(--cete-fg-3); }
.cete_model_star:hover { color: var(--cete-fg); }
.cete_model_star[aria-pressed=true] { color: var(--cete-amber); }
.cete_model_star[aria-pressed=true] svg { fill: currentColor; }
/* The width is fixed, so the name beside it stays put while the strength changes. */
.cete_model_level {
  flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 6px; width: 88px; padding: 0 8px; touch-action: none; user-select: none;
  color: var(--cete-fg-3); font-size: 12px;
}
.cete_model_row > .cete_model_level { font-size: 12px; font-weight: 400; }
.cete_model_level svg { width: 15px; height: 15px; }
.cete_model_level > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_model_level:is(:hover, :focus-visible) { color: var(--cete-fg); }
@media (hover: hover) {
  .cete_model_row:not(:hover, :focus-within) :is(.cete_model_star, .cete_model_level:not([data-on])) { opacity: 0; }
}

/* ── What is left of a plan ─────────────────────────────────────────────────── */
.cete_usage_link {
  display: inline-flex; align-items: center; gap: 4px; min-width: 0; margin-inline-start: auto; padding: 0; border: 0; background: none;
  color: var(--cete-fg-2); font: inherit; font-size: 12px; font-variant-numeric: tabular-nums; text-decoration: none; white-space: nowrap; cursor: pointer;
}
.cete_usage_link:hover { color: var(--cete-fg); text-decoration: underline; }
.cete_plan_in_use {
  display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 16px; border-top: 1px solid var(--cete-line); font-size: 12px; color: var(--cete-fg-2);
}
/* A glass per plan, below a line of its own. The providers above scroll, the glasses always stay in full view. */
.cete_plan_gauges { flex: none; width: 36px; margin-top: auto; padding-top: 8px; border-top: 1px solid var(--cete-line); }
.cete_plan_gauge {
  display: grid; justify-items: center; gap: 2px; width: 44px; margin-inline: -4px; padding: 4px 0; border: 0; border-radius: 10px; background: none;
  color: var(--cete-fg-2); font: inherit; cursor: default;
}
.cete_plan_gauge:is(:hover, :focus-visible) { background: var(--cete-hover); }
.cete_plan_gauge:focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: -2px; }
.cete_plan_gauge small { font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; }
.cete_plan_glass {
  --water: var(--cete-wave);
  position: relative; flex: none; display: grid; place-items: center; box-sizing: border-box; width: 28px; height: 28px; overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--water) 60%, var(--cete-line-strong)); border-radius: 50%; color: var(--cete-fg);
}
.cete_plan_glass[data-level=low] { --water: var(--cete-amber); }
.cete_plan_glass[data-level=out] { --water: var(--cete-err); }
.cete_plan_glass[data-level=unknown] { border: 1px dashed var(--cete-line-strong); color: var(--cete-fg-3); }
.cete_plan_glass img { position: relative; width: 16px; height: 16px; }
.cete_plan_glass svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; transform: translateY(calc((1 - var(--left)) * 100%)); }
.cete_plan_glass path { fill: color-mix(in srgb, var(--water) 28%, transparent); }
.cete_plan_glass:is([data-level=low], [data-level=out]) path { fill: color-mix(in srgb, var(--water) 44%, transparent); }
.cete_plan_detail {
  position: absolute; bottom: 8px; inset-inline: 56px 8px; z-index: 2; max-height: min(400px, 56dvh); overflow-y: auto; padding: 16px;
  border: 1px solid var(--cete-line); border-radius: 10px; background: var(--cete-surface); box-shadow: var(--cete-picker-shadow);
}
.cete_plan_detail > strong { display: block; margin-bottom: 12px; font-size: 13px; font-weight: 600; }
.cete_plan_detail > p { margin: 12px 0 0; font-size: 12px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_quota_meter { flex: 1; min-width: 24px; height: 6px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--cete-fg) 10%, transparent); }
.cete_quota_meter i { display: block; height: 100%; border-radius: inherit; background: var(--cete-wave); }
.cete_quota_meter[data-level=low] i { background: var(--cete-amber); }
.cete_quota_meter[data-level=out] i { background: var(--cete-err); }
.cete_quota_empty { margin: 0; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); }
.cete_quota_groups { display: grid; gap: 16px; }
.cete_quota_groups section { display: grid; gap: 12px; }
.cete_quota_groups h5 { margin: 0; font-size: 12px; font-weight: 500; color: var(--cete-fg-3); }
/* The name and what is left share a line. The bar gets the full width, and the reset time follows it. */
.cete_quota_window { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 12px; font-size: 13px; font-variant-numeric: tabular-nums; }
.cete_quota_window > span:first-child { overflow-wrap: anywhere; }
.cete_quota_window > b { font-weight: 600; }
.cete_quota_window > :is(.cete_quota_meter, small) { grid-column: 1 / -1; }
.cete_quota_window > small { font-size: 12px; color: var(--cete-fg-3); }

/* ── Reasoning strength ─────────────────────────────────────────────────────── */
.cete_popover.cete_effort_menu { width: min(320px, 100vw - 16px); padding: 12px; }
.cete_effort_head { display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 24px; padding: 0 4px; font-size: 13px; color: var(--cete-fg-2); }
.cete_effort_head strong { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 600; color: var(--cete-fg); white-space: nowrap; }
.cete_effort_track { position: relative; height: 40px; margin-top: 4px; }
.cete_effort_track input {
  position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0;
  cursor: pointer; touch-action: none; direction: ltr;
}
.cete_effort_track input:disabled { cursor: default; }
.cete_effort_track[data-drag=true] input { cursor: ew-resize; }
.cete_effort_rail { position: absolute; inset: 11px 14px; pointer-events: none; }
.cete_effort_rail::before {
  content: ''; position: absolute; inset: 0 -10px; border-radius: 10px;
  background: color-mix(in srgb, var(--cete-fg) 9%, transparent);
}
.cete_effort_water {
  position: absolute; inset: 0 auto 0 -10px; overflow: hidden; padding-left: 10px;
  box-sizing: content-box; border-radius: 10px 0 0 10px; background: var(--cete-wave-pale);
}
.cete_effort_water svg { position: absolute; left: 0; top: 0; max-width: none; }
.cete_effort_water path:first-child { fill: var(--cete-wave); }
.cete_effort_water path:last-child { fill: var(--cete-wave-deep); }
.cete_effort_rail i, .cete_effort_rail span {
  position: absolute; top: 50%; transform: translate(-50%, -50%); border-radius: 50%;
}
.cete_effort_rail i { width: 4px; height: 4px; background: var(--cete-line-strong); }
.cete_effort_rail i[data-filled=true] { background: #ffffffb0; }
.cete_effort_rail span {
  width: 24px; height: 24px; background: #fff; border: 1px solid #0001;
  box-shadow: 0 1px 3px #12182633, 0 3px 9px #10162512;
}
.cete_effort_track[data-drag=true] span { transform: translate(-50%, -50%) scale(1.08); }
.cete_effort_track:has(input:focus-visible) span { outline: 2px solid var(--cete-accent-ring); outline-offset: 1px; }
/* Every name sits under its own stop. */
.cete_effort_stops { position: relative; height: 24px; margin-inline: 14px; }
.cete_effort_stops button {
  position: absolute; top: 0; transform: translateX(-50%); height: 24px; padding: 0 4px; border: 0; border-radius: 6px; background: none;
  color: var(--cete-fg-3); font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer;
}
.cete_effort_stops button:hover:enabled { color: var(--cete-fg); }
.cete_effort_stops button[aria-pressed=true] { color: var(--cete-fg); font-weight: 600; }
.cete_effort_reset { margin-top: 8px; padding-inline: 4px; }
.cete_effort_menu .cete_menu_row.cete_effort_reset:enabled:is(:hover, :focus-visible) { background: none; }
.cete_effort_menu .cete_effort_reset:enabled:hover small { color: var(--cete-fg); }
.cete_popover.cete_effort_menu::before { display: none; }
.cete_effort_speed { display: flex; align-items: center; gap: 12px; margin-top: 8px; padding: 12px 4px 4px; border-top: 1px solid var(--cete-line); cursor: pointer; }
.cete_effort_speed:first-child { margin: 0; padding: 4px; border: 0; }
.cete_effort_speed > svg { flex: none; color: var(--cete-fg-3); }
.cete_effort_speed:has(:checked) > svg { color: var(--cete-amber); }
.cete_effort_speed > span { flex: 1; min-width: 0; font-size: 13px; line-height: 1.4; }
.cete_effort_speed small { display: block; margin-top: 2px; font-size: 12px; color: var(--cete-fg-3); }
@media (prefers-reduced-motion: no-preference) {
  .cete_model_row:not([data-on]):is(:hover, :focus-within) { background: none; }
  .cete_effort_track:not([data-drag=true]) :is(.cete_effort_rail span, .cete_effort_water) { transition: left var(--cete-move) var(--cete-ease), width var(--cete-move) var(--cete-ease), transform var(--cete-fast); }
  .cete_model_row :is(.cete_model_star, .cete_model_level) { transition: opacity var(--cete-fast), color var(--cete-fast); }
  .cete_plan_glass svg { transition: transform var(--cete-slow) var(--cete-ease); animation: cete-fill var(--cete-slow) var(--cete-ease) backwards; }
  :is(.cete_shell, .cete_cfg_shell):not([data-cete-still=true]) .cete_plan_glass path { animation: cete-drift 2.4s linear infinite; }
  :is(.cete_shell, .cete_cfg_shell):not([data-cete-still=true]) .cete_plan_glass path:last-child { animation-direction: reverse; animation-duration: 3.2s; }
  .cete_quota_meter i { transition: width var(--cete-slow) var(--cete-ease); }
  .cete_shell:not([data-cete-still=true]) .cete_effort_menu:popover-open .cete_effort_water path {
    animation: cete-current 1.4s linear infinite;
  }
  .cete_shell:not([data-cete-still=true]) .cete_effort_menu:popover-open .cete_effort_water path:last-child {
    animation-direction: reverse; animation-duration: 1.95s;
  }
  .cete_shell:not([data-cete-still=true]) .cete_effort_head .cete_depth g { animation: cete-ripple var(--cete-slow) backwards; }
}
@keyframes cete-fill { from { transform: translateY(100%); } }
@keyframes cete-drift { to { transform: translateX(14px); } }
@keyframes cete-current { to { transform: translateX(-40px); } }
@media (forced-colors: active) {
  .cete_effort_rail { display: none; }
  .cete_effort_track input { opacity: 1; }
}
`
