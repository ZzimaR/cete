export const settingsStyles = `
.cete_extensions { display: grid; gap: 22px; padding: 0; margin: 0; border: 0; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.cete_extensions .cete_set_copy strong { display: flex; align-items: center; gap: 8px; overflow-wrap: anywhere; }
.cete_extensions .cete_set_copy > span { white-space: pre-wrap; }
/* The first tab starts on the same line as the headings. */
.cete_extensions .cete_line_tab:first-child { padding-left: 0; }
.cete_extensions .cete_line_tab:first-child::after { left: 0; }
.cete_extension_actions { display: flex; justify-content: flex-end; gap: 8px; padding-block: 12px; }
.cete_extension_actions[data-center] { justify-content: center; flex-wrap: wrap; }
.cete_plugin_grid { display: grid; grid-auto-rows: 1fr; grid-template-columns: repeat(auto-fill, minmax(min(296px, 100%), 1fr)); gap: 12px; }
.cete_set_card > .cete_plugin_grid { border: 0; padding-top: 4px; }
.cete_plugin_card {
  display: flex; align-items: flex-start; gap: 12px; min-width: 0; min-height: 88px; padding: 16px;
  font: inherit; color: var(--cete-fg); text-align: start; cursor: pointer;
  border: 1px solid var(--cete-line); border-radius: 8px; background: var(--cete-surface-raised);
  transition: border-color var(--cete-fast) ease, background var(--cete-fast) ease;
}
.cete_plugin_copy { flex: 1; min-width: 0; }
.cete_plugin_copy strong {
  display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 14px; font-weight: 600; line-height: 1.4;
}
.cete_plugin_card:focus-visible { outline: 2px solid var(--cete-focus); outline-offset: 1px; }
.cete_plugin_copy > span { display: block; margin-top: 4px; font-size: 13px; line-height: 1.5; color: var(--cete-fg-3); overflow-wrap: anywhere; }
.cete_plugin_card small { display: block; margin-top: 8px; font-size: 12px; color: var(--cete-fg-3); }
@media (hover: hover) { .cete_plugin_card:hover { border-color: var(--cete-line-strong); background: var(--cete-hover); } }
.cete_plugin_control { flex: none; display: flex; align-items: center; gap: 8px; min-height: 32px; }
.cete_plugin_split { display: flex; flex-wrap: wrap-reverse; gap: 16px; align-items: start; }
.cete_plugin_split > div { flex: 1 1 300px; display: grid; gap: 24px; min-width: 0; }
.cete_plugin_split > section { flex: 1 1 220px; }
.cete_plugin_views { display: flex; gap: 8px; flex-wrap: wrap; }
.cete_plugin_view { display: block; width: 100%; min-height: min(50vh, 420px); border: 0; -webkit-app-region: no-drag; }
.cete_plugin_surface { position: relative; display: grid; gap: 16px; min-width: 0; }
.cete_plugin_surface > button { justify-self: end; }
.cete_plugin_surface[data-slot=panel] { width: min(360px, 100%); margin-inline-start: auto; padding-inline-start: 16px; border-inline-start: 1px solid var(--cete-line); }
.cete_plugin_surface[data-slot=panel] .cete_plugin_view { min-height: 180px; }
.cete_plugin_dialog { width: min(520px, 90vw); -webkit-app-region: no-drag; }
.cete_plugin_detail { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; }
.cete_plugin_detail > .cete_text_action { justify-self: start; margin-block: -8px; }
.cete_plugin_detail > header { display: flex; align-items: center; flex-wrap: wrap; gap: 12px 16px; }
.cete_plugin_detail > header > .cete_provider_mark { width: 48px; height: 48px; font-size: 16px; }
.cete_plugin_detail > header > .cete_provider_mark svg { width: 24px; height: 24px; }
.cete_plugin_detail > header > div { flex: 1 1 240px; min-width: 0; }
.cete_plugin_detail h3 { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.4; }
.cete_plugin_detail > header p { margin: 4px 0 0; font-size: 13px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_plugin_detail > dl {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(132px, 1fr)); gap: 12px 24px; margin: 0; padding-block: 16px; border-block: 1px solid var(--cete-line);
}
.cete_plugin_detail dt { font-size: 12px; color: var(--cete-fg-3); }
.cete_plugin_detail dd { margin: 4px 0 0; font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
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
   Structured ADS-inspired layout: grouped rail + raised card containers. */
.cete_cfg_shell { background: var(--cete-canvas); color: var(--cete-fg); height: 100%; font-size: 14px; }
.cete_cfg_shell * { box-sizing: border-box; }
.cete_shell[data-page=settings] > :is(.cete_sidebar, .cete_sidebar_resize) { display: none; }
.cete_cfg_shell { container: settings / inline-size; }
.cete_set_layout { flex: 1; min-height: 0; display: grid; grid-template-columns: clamp(228px, 24cqi, 268px) minmax(0, 1fr); }

.cete_set_nav {
  display: flex; flex-direction: column; gap: 10px; min-width: 0; min-height: 0; overflow-y: auto; padding: 0 12px 16px;
  background: var(--cete-surface-sunken); border-right: 1px solid var(--cete-line);
}
.cete_set_top { flex: none; display: flex; align-items: center; min-height: 52px; margin-bottom: -6px; padding-left: max(0px, var(--cete-frame-leading, 0px) - 12px); }
.cete_set_back, .cete_set_search, .cete_set_tabs button {
  display: flex; flex: none; align-items: center; gap: 10px; height: 34px; padding: 0 10px; border: 1px solid transparent; border-radius: 6px;
  background: transparent; color: var(--cete-fg-2); font: inherit; font-size: 13px; font-weight: 500; text-align: start; white-space: nowrap;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease, border-color var(--cete-fast) ease;
}
:is(.cete_set_back, .cete_set_search, .cete_set_tabs button) > svg { flex: none; color: var(--cete-fg-3); }
.cete_set_back, .cete_set_tabs button { cursor: pointer; }
:is(.cete_set_back, .cete_set_tabs button):hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_set_search { border-color: var(--cete-control-line); background: var(--cete-surface-raised); box-shadow: var(--cete-control-shadow); }
.cete_set_search:focus-within { border-color: var(--cete-focus); box-shadow: 0 0 0 2px color-mix(in srgb, var(--cete-focus) 16%, transparent); }
.cete_cfg_shell .cete_set_search input {
  flex: 1; min-width: 0; padding: 0; border: 0; outline: none; background: transparent; color: var(--cete-fg); font: inherit; font-weight: 400;
}
.cete_set_search input::placeholder { color: var(--cete-fg-4); }
.cete_set_hits { display: grid; gap: 2px; padding: 4px; border: 1px solid var(--cete-line); border-radius: 8px; background: var(--cete-surface-raised); }
.cete_set_hit {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border: 0; border-radius: 6px;
  background: transparent; color: var(--cete-fg); font: inherit; font-size: 13px; text-align: start; cursor: pointer;
}
.cete_set_hit:hover { background: var(--cete-hover); }
.cete_set_hit > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_set_hit > small { flex: none; font-size: 12px; color: var(--cete-fg-3); }
.cete_set_tabs { display: grid; gap: 2px; }
.cete_set_group_label {
  padding: 14px 10px 4px; font-size: 12px; font-weight: 600; letter-spacing: 0.02em; color: var(--cete-fg-3); user-select: none;
}
.cete_set_group_label:first-child { padding-top: 4px; }
.cete_set_tabs button { position: relative; }
.cete_set_tabs button[aria-selected=true] { background: var(--cete-selected-rail); color: var(--cete-accent); font-weight: 600; }
@media (prefers-reduced-motion: no-preference) {
  .cete_set_body { animation: cete_in var(--cete-fast) var(--cete-ease) both; }
}
.cete_set_tabs button[aria-selected=true] > svg { color: var(--cete-brand); }
.cete_cfg_shell :is(.cete_set_back, .cete_set_tabs button):focus-visible { outline: 2px solid var(--cete-focus); outline-offset: -2px; }

.cete_set_scroll { min-width: 0; min-height: 0; overflow-y: auto; scroll-padding-top: 72px; scrollbar-gutter: stable both-edges; padding: 0 32px 80px; }
/* The window buttons sit above the bar, so it starts below them. */
.cete_cfg_shell .cete_set_scroll::-webkit-scrollbar-track { margin-top: 52px; }
.cete_set_body { display: grid; gap: 32px; min-width: 0; max-width: 760px; margin: 0 auto; }
.cete_set_head {
  position: sticky; top: 0; z-index: 3; display: flex; align-items: center; gap: 14px; min-height: 64px; margin: 0 -12px -12px; padding: 24px 12px 12px;
  background: var(--cete-canvas); border-bottom: 1px solid var(--cete-line);
}
.cete_set_head h2 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -.015em; line-height: 1.3; }
.cete_set_head > .cete_btn { margin-inline-start: auto; }
.cete_set_group { min-width: 0; }
.cete_set_group_head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 28px; margin-bottom: 8px; }
.cete_set_group_head > .cete_text_action { margin: 0 -8px 0 auto; }
.cete_set_group h3 { margin: 0; font-size: 14px; font-weight: 600; letter-spacing: -.005em; line-height: 1.4; color: var(--cete-fg); }
.cete_coda_saved { margin: 4px auto 12px; text-align: center; font-size: 12px; color: var(--cete-fg-3); }
.cete_set_note { max-width: 620px; margin: -4px 0 10px; font-size: 13px; line-height: 1.55; color: var(--cete-fg-3); }
.cete_set_card {
  --card-inset: 16px;
  background: var(--cete-surface-raised); border: 1px solid var(--cete-line); border-radius: 10px; padding: 0 var(--card-inset);
}
.cete_set_card:has(> .cete_plugin_grid, > .cete_providers, > .cete_provider_empty) {
  background: transparent; border: 0; border-radius: 0; padding: 0;
}
.cete_set_card > * + * { border-top: 1px solid var(--cete-line); }
.cete_set_card:has(> .cete_plugin_grid, > .cete_providers) > * + * { border-top: 0; }
.cete_set_row { display: flex; align-items: center; justify-content: space-between; gap: 12px 28px; min-height: 56px; padding: 14px 0; border-radius: 6px; transition: background var(--cete-move) ease; }
/* Extend row backgrounds to the card edge without moving the content or clipping controls. */
.cete_set_card > :is(.cete_set_row, .cete_agent_row) {
  width: stretch; margin-inline: calc(-1 * var(--card-inset)); padding-inline: var(--card-inset); border-radius: 0;
}
.cete_set_card > :is(.cete_set_row, .cete_agent_row):first-child { border-top-left-radius: inherit; border-top-right-radius: inherit; }
.cete_set_card > :is(.cete_set_row, .cete_agent_row):last-child { border-bottom-left-radius: inherit; border-bottom-right-radius: inherit; }
.cete_set_row[data-flash=true] { background: var(--cete-brand-soft); }
.cete_set_group[data-flash=true] { background: var(--cete-brand-soft); border-radius: 8px; }
.cete_set_copy { display: grid; gap: 3px; min-width: 0; flex: 1 1 240px; }
.cete_set_copy label { cursor: pointer; }
.cete_set_copy strong { font-size: 14px; font-weight: 500; line-height: 1.45; }
.cete_set_copy > span { max-width: 520px; font-size: 13px; line-height: 1.55; text-wrap: pretty; color: var(--cete-fg-3); overflow-wrap: anywhere; }
.cete_set_copy > em { font-style: normal; font-size: 13px; color: var(--cete-err); }
.cete_set_control { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; flex: 0 1 auto; min-width: 0; }
/* Buttons, lists, fields and short choices share one height, corner and outline, so a column of them reads as one set. */
:is(.cete_set_control, .cete_set_group_head) .cete_btn, .cete_set_control :is(select.cete_input, .cete_set_field .cete_input), .cete_usage_head select.cete_input { height: 32px; border-radius: 6px; font-size: 13px; }
.cete_cfg_shell :is(.cete_set_control :is(select, .cete_set_field input), .cete_usage_head select).cete_input { background: var(--cete-surface-raised); }
.cete_sidebar_options { width: min(420px, 100%); }
/* Rows follow the pointer while one is dragged, and the list is saved when it is let go. */
.cete_order_row {
  display: flex; align-items: center; gap: 12px; min-height: 40px; padding-inline-end: 4px; transform: translateY(var(--shift, 0px));
  font-size: 14px;
}
.cete_order_row > svg { flex: none; color: var(--cete-fg-3); }
.cete_order_row > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_order_row[data-off] > :is(svg, span) { color: var(--cete-fg-4); }
.cete_order_row .cete_icon_btn { margin-inline-end: -4px; cursor: grab; touch-action: none; }
.cete_order_row[data-drag] { position: relative; z-index: 1; border-color: transparent; border-radius: 8px; background: var(--cete-surface-overlay); box-shadow: var(--cete-shadow-overlay); }
.cete_order_row[data-drag] .cete_icon_btn { cursor: grabbing; }
.cete_cfg_shell :is(.cete_set_control, .cete_usage_head) select.cete_input:hover:enabled { background: var(--cete-hover); }
.cete_set_slider { width: 190px; accent-color: var(--cete-brand-fill, var(--cete-brand)); cursor: pointer; }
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
.cete_cfg_shell .cete_set_control .cete_set_field input.cete_input:focus { border-color: var(--cete-focus); box-shadow: 0 0 0 2px color-mix(in srgb, var(--cete-focus) 16%, transparent); }
.cete_cfg_shell .cete_set_control .cete_set_field input.cete_input[aria-invalid=true] { border-color: var(--cete-err); }
.cete_set_value { font-size: 13px; color: var(--cete-fg-2); text-align: end; overflow-wrap: anywhere; }
.cete_storage_chart { container: storage / inline-size; display: flex; align-items: center; gap: 16px; padding: 16px 0; font-variant-numeric: tabular-nums; }
.cete_storage_ring { width: 36%; flex: none; position: relative; display: grid; place-items: center; }
.cete_storage_ring > svg { width: min(100%, 208px); }
.cete_storage_ring circle { transition: stroke-width var(--cete-fast) ease, opacity var(--cete-fast) ease; }
.cete_storage_ring > div { position: absolute; inset: 0; margin: auto; width: min(64%, 132px); display: grid; align-content: center; gap: 4px; text-align: center; pointer-events: none; }
.cete_storage_ring strong { font-size: 24px; letter-spacing: -.03em; }
.cete_storage_ring span, .cete_storage_sizes dd span { font-size: 12px; color: var(--cete-fg-3); }
.cete_storage_sizes { flex: 1; min-width: 0; margin: 0; font-size: 13px; }
.cete_storage_sizes > div { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px; border-radius: 6px; }
.cete_storage_sizes > div[data-active=true] { background: var(--cete-hover); }
.cete_storage_sizes dt { display: flex; align-items: center; gap: 10px; }
.cete_storage_sizes dt span { display: flex; }
.cete_storage_sizes dd { display: grid; grid-template-columns: auto 82px; align-items: center; text-align: right; margin: 0; font-weight: 550; white-space: nowrap; }
.cete_storage_sizes dd span { font-weight: 400; }
@container storage (max-width: 590px) {
  .cete_storage_ring strong { font-size: 20px; }
  .cete_storage_sizes dd { grid-template-columns: auto 74px; }
}
@container settings (max-width: 860px) {
  .cete_storage_chart { flex-direction: column; gap: 8px; }
  .cete_storage_ring { width: 184px; }
  .cete_storage_sizes { width: 100%; }
}
code.cete_set_value, .cete_set_copy code { font-family: var(--cete-mono); font-size: 12px; }
.cete_licenses { margin: 0; font: 12px/1.6 var(--cete-mono); color: var(--cete-fg-2); white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_set_block { display: grid; gap: 14px; padding: 18px 0; min-width: 0; }

.cete_set_toggle { cursor: pointer; }
.cete_set_switch {
  flex: none; appearance: none; width: 38px; height: 22px; margin: 0; border-radius: 999px; corner-shape: round; cursor: pointer;
  background: color-mix(in srgb, var(--cete-fg) 32%, var(--cete-surface)); transition: background var(--cete-move) var(--cete-ease);
}
.cete_set_switch::before {
  content: ''; display: block; width: 16px; height: 16px; margin: 3px; border-radius: 999px; corner-shape: round; background: #fff;
  box-shadow: 0 1px 2px #0003; transition: transform var(--cete-move) var(--cete-ease), width var(--cete-fast) ease, background-color var(--cete-fast) ease;
}
.cete_set_switch:checked { background: var(--cete-brand-fill, var(--cete-brand)); }
.cete_set_switch:checked::before { transform: translateX(16px); background: var(--cete-canvas); }
/* While it is held, the thumb leans towards the side it is about to move to. */
@media (prefers-reduced-motion: no-preference) {
  .cete_set_switch:not([data-cete-still=true] *):active:enabled::before { width: 20px; }
  .cete_set_switch:not([data-cete-still=true] *):checked:active:enabled::before { transform: translateX(12px); }
}
:is(.cete_cfg_shell, .cete_sidebar_options) .cete_set_switch:focus-visible { outline: 2px solid var(--cete-focus); outline-offset: 2px; }
.cete_set_toggle:has(input:disabled), .cete_set_toggle input:disabled { cursor: default; }
.cete_set_switch:disabled { opacity: .5; }

.cete_set_radio { display: flex; align-items: flex-start; gap: 12px; padding: 13px 0; cursor: pointer; }
.cete_set_radio:has(input:disabled) { cursor: default; }
.cete_set_radio input { flex: none; width: 17px; height: 17px; margin: 2px 0 0; accent-color: var(--cete-brand-fill, var(--cete-brand)); cursor: inherit; }
.cete_cfg_shell .cete_set_radio input:focus-visible { outline: 2px solid var(--cete-focus); outline-offset: 2px; }
.cete_set_radios { padding-block: 5px; }
.cete_set_more > summary {
  display: flex; align-items: center; gap: 6px; width: fit-content; min-height: 48px; padding-inline-end: 8px; font-size: 13px; color: var(--cete-fg-2); list-style: none; cursor: pointer;
}
.cete_set_more > summary::-webkit-details-marker { display: none; }
.cete_set_more > summary:hover { color: var(--cete-fg); }
.cete_set_more > summary svg { flex: none; color: var(--cete-fg-3); transition: transform var(--cete-move) var(--cete-ease); }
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
  .cete_set_nav { display: grid; grid-template-columns: auto minmax(0, 260px); justify-content: space-between; gap: 4px 12px; overflow: visible; padding-bottom: 8px; border: 0; border-bottom: 1px solid var(--cete-line); }
  .cete_set_top { margin-bottom: 0; }
  .cete_set_search { align-self: center; }
  .cete_set_nav > :is(.cete_set_tabs, .cete_set_hits, .cete_hint) { grid-column: 1 / -1; }
  .cete_set_scroll { padding: 0 20px 56px; }
  .cete_cfg_shell .cete_set_scroll::-webkit-scrollbar-track { margin-top: 0; }
  .cete_set_head { top: 0; min-height: 0; padding-block: 16px 10px; }
  .cete_set_tabs { display: flex; overflow-x: auto; scrollbar-width: none; margin-inline: -4px; padding: 4px; }
  .cete_set_group_label { display: none; }
  .cete_set_tabs button { gap: 8px; }
}
@container settings (max-width: 560px) {
  .cete_set_scroll { padding-inline: 12px; }
  .cete_set_tabs button svg { display: none; }
  .cete_set_row:not(.cete_set_toggle) { flex-direction: column; align-items: stretch; }
  .cete_set_row:not(.cete_set_toggle) .cete_set_copy { flex: none; }
  .cete_set_control, .cete_set_row[data-stacked] .cete_set_control { justify-content: flex-start; flex-wrap: wrap; }
  .cete_set_field, .cete_set_field:not([data-number]) .cete_input { width: 100%; }
  .cete_set_value { text-align: start; }
  .cete_cfg_shell :is(input, select).cete_input, .cete_cfg_shell .cete_set_search input { font-size: 16px; }
}
`
