export const settingsStyles = `
.cete_extensions { display: grid; gap: 22px; padding: 0; margin: 0; border: 0; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.cete_extensions .cete_set_copy strong { display: flex; align-items: center; gap: 8px; overflow-wrap: anywhere; }
.cete_extensions .cete_set_copy > span { white-space: pre-wrap; }
/* The first tab starts on the same line as the headings. */
.cete_extensions .cete_line_tab:first-child { padding-left: 0; }
.cete_extensions .cete_line_tab:first-child::after { left: 0; }
.cete_extension_actions { display: flex; justify-content: flex-end; gap: 8px; padding-block: 12px; }
.cete_extension_actions[data-center] { justify-content: center; flex-wrap: wrap; }
.cete_service_form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding-block: 18px; }
.cete_service_form > :is(.cete_segment,button) { justify-self: start; max-width: 100%; }
.cete_service_form label { display: grid; gap: 6px; font-size: 13px; }
.cete_service_form label > span { display: flex; align-items: center; gap: 8px; }
.cete_service_form .cete_input { min-width: 0; width: 100%; }
.cete_service_form .cete_textarea { min-height: 0; field-sizing: content; max-height: 220px; }
.cete_service_env { display: grid; gap: 8px; min-width: 0; margin: 0; padding: 0; border: 0; font-size: 13px; }
.cete_service_env legend { padding: 0; margin-bottom: 6px; }
.cete_service_env > div { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) auto; gap: 8px; align-items: center; }
.cete_service_env > button { justify-self: start; }
.cete_service_output { max-height: 180px; margin: 8px 0 0; overflow: auto; font-family: var(--cete-mono); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_service_form small { font-size: 12px; margin-top: -10px; color: var(--cete-fg-3); }

/* ── Settings ─────────────────────────────────────────────────────────────────
   One surface: groups are told apart by their heading, space and hairlines instead of boxes. */
.cete_cfg_shell { background: var(--cete-canvas); color: var(--cete-fg); height: 100%; font-size: 14px; }
.cete_cfg_shell * { box-sizing: border-box; }
.cete_shell[data-page=settings] > :is(.cete_sidebar, .cete_sidebar_resize) { display: none; }
.cete_cfg_shell { container: settings / inline-size; }
.cete_cfg_shell > .cete_set_scroll { flex: 1; padding-top: 20px; }
.cete_set_layout { flex: 1; min-height: 0; display: grid; grid-template-columns: clamp(220px, 24cqi, 268px) minmax(0, 1fr); }
/* Settings answer at once. Nothing here slides, fades or shrinks under the pointer. */
.cete_set_layout, .cete_set_layout *, .cete_set_layout *::before, .cete_set_layout *::after,
.cete_set_layout select::picker(select), .cete_set_layout select::picker-icon { transition: none !important; }
.cete_set_layout :is(button, [role=button]):active { scale: none !important; }
.cete_set_layout select:open::picker(select) { animation: none !important; }

.cete_set_nav {
  display: flex; flex-direction: column; gap: 12px; min-width: 0; min-height: 0; overflow-y: auto; padding: 0 12px 16px;
  background: var(--cete-rail); border-right: .5px solid var(--cete-line);
}
.cete_set_top { flex: none; display: flex; align-items: center; min-height: 52px; margin-bottom: -8px; padding-left: max(0px, var(--cete-frame-leading, 0px) - 12px); }
/* The way back, the search field and the sections are one column of equal boxes, so icons, words and edges line up. */
.cete_set_back, .cete_set_search, .cete_set_tabs button {
  display: flex; flex: none; align-items: center; gap: 10px; height: 36px; padding: 0 11px; border: 1px solid transparent; border-radius: 10px;
  background: transparent; color: var(--cete-fg-2); font: inherit; font-size: 14px; text-align: start; white-space: nowrap;
}
:is(.cete_set_back, .cete_set_search, .cete_set_tabs button) > svg { flex: none; color: var(--cete-fg-3); }
.cete_set_back, .cete_set_tabs button { cursor: pointer; }
:is(.cete_set_back, .cete_set_tabs button):hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_set_search { border-color: var(--cete-line); background: var(--cete-surface); }
.cete_set_search:focus-within { border-color: var(--cete-accent-ring); }
.cete_cfg_shell .cete_set_search input {
  flex: 1; min-width: 0; padding: 0; border: 0; outline: none; background: transparent; color: var(--cete-fg); font: inherit;
}
.cete_set_search input::placeholder { color: var(--cete-fg-4); }
.cete_set_tabs { display: grid; gap: 2px; }
.cete_set_tabs button[aria-selected=true] { border-color: var(--cete-line); background: var(--cete-session-selected); color: var(--cete-fg); font-weight: 600; }
.cete_set_tabs button[aria-selected=true] > svg { color: var(--cete-fg); }
.cete_cfg_shell :is(.cete_set_back, .cete_set_tabs button):focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: -2px; }
/* A hairline between sections about different things. */
.cete_set_tabs button[data-lead] { position: relative; margin-top: 16px; }
.cete_set_tabs button[data-lead]::before { content: ''; position: absolute; inset: -10px 10px auto; border-top: 1px solid var(--cete-line); pointer-events: none; }

.cete_set_scroll { min-width: 0; min-height: 0; overflow-y: auto; scroll-padding-top: 72px; scrollbar-gutter: stable both-edges; padding: 0 32px 80px; }
.cete_set_body { display: grid; gap: 44px; min-width: 0; max-width: 760px; margin: 0 auto; }
/* The title keeps a slim bar at the top while its section scrolls. The state sits beside it, clear of the window buttons. */
.cete_set_head {
  position: sticky; top: -36px; z-index: 3; display: flex; align-items: center; gap: 14px; min-height: 92px; margin: 0 -12px -28px; padding: 42px 12px 10px;
  background: var(--cete-canvas);
}
.cete_set_head::after {
  content: ''; position: absolute; inset: 100% 0 auto; height: 12px; background: linear-gradient(var(--cete-canvas), transparent); pointer-events: none;
}
.cete_set_head h2 { margin: 0; font-size: 24px; font-weight: 640; letter-spacing: -.02em; line-height: 1.3; }
.cete_set_head > .cete_btn { margin-inline-start: auto; }
.cete_set_group { min-width: 0; }
.cete_set_group_head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; margin-bottom: 8px; }
.cete_set_group h3 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -.01em; line-height: 1.4; }
.cete_set_note { max-width: 600px; margin: -6px 0 14px; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); }
.cete_set_card > * { border-top: 1px solid var(--cete-line); }
.cete_set_row { display: flex; align-items: center; justify-content: space-between; gap: 12px 32px; min-height: 60px; padding: 13px 0; }
.cete_set_copy { display: grid; gap: 3px; min-width: 0; flex: 1 1 240px; }
.cete_set_copy strong { font-size: 14px; font-weight: 500; line-height: 1.45; }
.cete_set_copy > span { max-width: 520px; font-size: 13px; line-height: 1.55; text-wrap: pretty; color: var(--cete-fg-3); overflow-wrap: anywhere; }
.cete_set_copy > em { font-style: normal; font-size: 13px; color: var(--cete-err); }
.cete_set_control { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; flex: 0 1 auto; min-width: 0; }
/* Buttons, lists, fields and short choices share one height, corner and fill, so a column of them reads as one set. */
:is(.cete_set_control, .cete_set_group_head) .cete_btn, .cete_set_control :is(select.cete_input, .cete_set_field .cete_input), .cete_usage_head select.cete_input { height: 32px; border-radius: 10px; font-size: 13px; }
:is(.cete_set_control, .cete_set_group_head) .cete_btn:not(.cete_btn_primary), .cete_cfg_shell :is(.cete_set_control :is(select, .cete_set_field input), .cete_usage_head select).cete_input {
  border: 1px solid transparent; background: var(--cete-fill);
}
:is(.cete_cfg_shell, .cete_sidebar_options) { --cete-fill: color-mix(in srgb, var(--cete-fg) 6%, transparent); --cete-fill-hover: color-mix(in srgb, var(--cete-fg) 11%, transparent); }
.cete_sidebar_options { width: min(460px, 100%); }
.cete_set_row.cete_order_row { min-height: 44px; padding-block: 6px; gap: 12px; }
.cete_order_row .cete_set_control { flex: none; flex-wrap: nowrap; }
:is(.cete_set_control, .cete_set_group_head) .cete_btn:not(.cete_btn_primary):hover:enabled, .cete_cfg_shell :is(.cete_set_control, .cete_usage_head) select.cete_input:hover:enabled { background: var(--cete-fill-hover); }
.cete_set_control .cete_segment { padding: 2px; background: var(--cete-fill); }
.cete_set_slider { width: 190px; accent-color: var(--cete-brand); cursor: pointer; }
.cete_set_slider + output { min-width: 40px; text-align: end; font-variant-numeric: tabular-nums; }
.cete_set_control > select.cete_input { width: auto; min-width: 64px; max-width: min(100%, 320px); field-sizing: content; font-weight: 500; }
.cete_set_row[data-stacked] { flex-direction: column; align-items: stretch; }
.cete_set_row[data-stacked] .cete_set_copy { flex: none; }
.cete_set_row[data-stacked] .cete_set_control { justify-content: flex-start; flex-wrap: nowrap; }
.cete_set_row[data-stacked] .cete_set_field { flex: 1; }
.cete_set_row[data-stacked] .cete_set_field .cete_input { width: 100%; }
.cete_set_field { position: relative; display: flex; align-items: center; min-width: 0; }
.cete_set_field .cete_input { width: 240px; max-width: 100%; }
.cete_set_field[data-number] .cete_input { width: 104px; padding-right: 42px; font-variant-numeric: tabular-nums; }
.cete_set_field[data-number] > span { position: absolute; right: 12px; font-size: 13px; color: var(--cete-fg-3); pointer-events: none; }
.cete_cfg_shell .cete_set_control .cete_set_field input.cete_input:focus { border-color: var(--cete-accent-ring); box-shadow: none; }
.cete_cfg_shell .cete_set_control .cete_set_field input.cete_input[aria-invalid=true] { border-color: var(--cete-err); }
.cete_set_value { font-size: 13px; color: var(--cete-fg-2); text-align: end; overflow-wrap: anywhere; }
code.cete_set_value, .cete_set_copy code { font-family: var(--cete-mono); font-size: 12px; }
.cete_licenses { margin: 0; font: 12px/1.6 var(--cete-mono); color: var(--cete-fg-2); white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_set_block { display: grid; gap: 14px; padding: 18px 0; min-width: 0; }

.cete_set_toggle { cursor: pointer; }
.cete_set_switch {
  flex: none; appearance: none; width: 38px; height: 22px; margin: 0; border-radius: 999px; corner-shape: round; cursor: pointer;
  background: color-mix(in srgb, var(--cete-fg) 24%, var(--cete-surface));
}
.cete_set_switch::before {
  content: ''; display: block; width: 16px; height: 16px; margin: 3px; border-radius: 50%; corner-shape: round; background: #fff;
  box-shadow: 0 1px 2px #0003;
}
.cete_set_switch:checked { background: var(--cete-brand); }
.cete_set_switch:checked::before { transform: translateX(16px); }
:is(.cete_cfg_shell, .cete_sidebar_options) .cete_set_switch:focus-visible { outline: 2px solid var(--cete-accent); outline-offset: 2px; }
.cete_set_toggle:has(input:disabled), .cete_set_toggle input:disabled { cursor: default; }
.cete_set_switch:disabled { opacity: .5; }

.cete_set_radio { display: flex; align-items: flex-start; gap: 12px; padding: 13px 0; cursor: pointer; }
.cete_set_radio:has(input:disabled) { cursor: default; }
.cete_set_radio input { flex: none; width: 17px; height: 17px; margin: 2px 0 0; accent-color: var(--cete-brand); cursor: inherit; }
.cete_cfg_shell .cete_set_radio input:focus-visible { outline: 2px solid var(--cete-accent); outline-offset: 2px; }
.cete_set_radios { padding-block: 5px; }
.cete_set_more > summary {
  display: flex; align-items: center; gap: 6px; width: fit-content; min-height: 48px; padding-inline-end: 8px; font-size: 13px; color: var(--cete-fg-2); list-style: none; cursor: pointer;
}
.cete_set_more > summary::-webkit-details-marker { display: none; }
.cete_set_more > summary:hover { color: var(--cete-fg); }
.cete_set_more > summary svg { flex: none; color: var(--cete-fg-3); }
.cete_set_more[open] > summary svg { transform: rotate(90deg); }
.cete_set_more > .cete_set_row { border-top: 1px solid var(--cete-line); }
.cete_look_preview { display: flex; align-items: center; gap: 14px; padding: 18px 0; font-size: var(--cete-reading-size, 14px); line-height: 1.6; overflow-wrap: anywhere; }
.cete_look_preview strong { font-size: 13px; }
.cete_set_status { display: inline-flex; align-items: center; gap: 6px; padding-top: 4px; font-size: 13px; color: var(--cete-fg-4); }
.cete_set_status[data-state=true] { color: var(--cete-ok); }
.cete_set_status[data-state=false] { color: var(--cete-err); }
.cete_setting_choice { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }

@media (forced-colors: active) {
  .cete_set_switch { appearance: auto; }
  .cete_set_switch::before { display: none; }
}
@container settings (max-width: 760px) {
  .cete_set_layout { grid-template: auto minmax(0, 1fr) / minmax(0, 1fr); }
  .cete_set_nav { display: grid; grid-template-columns: auto minmax(0, 260px); justify-content: space-between; gap: 4px 12px; overflow: visible; padding-bottom: 8px; border: 0; border-bottom: .5px solid var(--cete-line); }
  .cete_set_top { margin-bottom: 0; }
  .cete_set_search { align-self: center; }
  .cete_set_nav > :is(.cete_set_tabs, .cete_hint) { grid-column: 1 / -1; }
  .cete_set_scroll { padding: 0 20px 56px; }
  .cete_set_head { top: 0; min-height: 0; padding-block: 18px 10px; }
  .cete_set_tabs { display: flex; overflow-x: auto; scrollbar-width: none; margin-inline: -4px; padding: 4px; }
  .cete_set_tabs button { gap: 8px; }
  .cete_set_tabs button[data-lead] { margin: 0; }
  .cete_set_tabs button[data-lead]::before { display: none; }
}
@container settings (max-width: 560px) {
  .cete_set_scroll { padding-inline: 12px; }
  .cete_set_tabs button svg { display: none; }
  .cete_set_row:not(.cete_set_toggle, .cete_order_row) { flex-direction: column; align-items: stretch; }
  .cete_set_row:not(.cete_set_toggle, .cete_order_row) .cete_set_copy { flex: none; }
  .cete_set_control, .cete_set_row[data-stacked] .cete_set_control { justify-content: flex-start; flex-wrap: wrap; }
  .cete_set_field, .cete_set_field:not([data-number]) .cete_input { width: 100%; }
  .cete_set_value { text-align: start; }
  .cete_cfg_shell :is(input, select).cete_input, .cete_cfg_shell .cete_set_search input { font-size: 16px; }
}
`
