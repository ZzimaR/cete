export const settingsStyles = `
/* ── Settings ─────────────────────────────────────────────────────────────────
   The section list and the cards are centered together, so the page stays balanced at every width. */
.cete_cfg_shell { background: var(--cete-canvas); color: var(--cete-fg); height: 100%; font-size: 14px; }
.cete_cfg_shell * { box-sizing: border-box; }
.cete_cfg_shell .cete_page_head { color: var(--cete-fg); }
.cete_set_scroll {
  flex: 1; min-height: 0; overflow-y: auto; scrollbar-gutter: stable both-edges; container: settings / inline-size;
}
.cete_set_layout {
  display: grid; grid-template-columns: 184px minmax(0, 780px); justify-content: center; align-items: start;
  gap: 48px; padding: 34px 32px 72px;
}
.cete_set_nav { position: sticky; top: 34px; display: grid; gap: 14px; min-width: 0; }
.cete_set_search {
  display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px; border-radius: 999px;
  background: var(--cete-surface); border: 1px solid var(--cete-line); color: var(--cete-fg-3); transition: border-color .14s;
}
.cete_set_search:focus-within { border-color: color-mix(in srgb, var(--cete-brand) 55%, var(--cete-line-strong)); }
.cete_set_search svg { flex: none; }
.cete_cfg_shell .cete_set_search input {
  flex: 1; min-width: 0; padding: 0; border: 0; outline: none; background: transparent; color: var(--cete-fg); font: inherit; font-size: 13px;
}
.cete_set_search input::placeholder { color: var(--cete-fg-4); }
.cete_set_tabs { display: grid; gap: 3px; }
.cete_set_tabs button {
  display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 14px; border: 0; border-radius: 12px;
  background: transparent; color: var(--cete-fg-2); font: inherit; font-size: 14px; text-align: start; white-space: nowrap; cursor: pointer;
  transition: background .14s, color .14s;
}
.cete_set_tabs button svg { flex: none; color: var(--cete-fg-3); }
.cete_set_tabs button:hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_set_tabs button[aria-selected=true] {
  background: var(--cete-session-selected); color: var(--cete-fg); font-weight: 600;
  box-shadow: 0 1px 2px light-dark(#1918150d, #00000033), 0 0 0 .5px var(--cete-line);
}
.cete_set_tabs button[aria-selected=true] svg { color: var(--cete-fg); }

.cete_set_body { display: grid; gap: 36px; min-width: 0; }
.cete_set_group { min-width: 0; }
.cete_set_group_head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 28px; margin-bottom: 10px; }
.cete_set_group h3 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -.01em; line-height: 1.4; }
.cete_set_note { margin: -6px 0 12px; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); }
.cete_set_card {
  background: var(--cete-surface); border: 1px solid var(--cete-line); border-radius: 16px; padding: 0 20px;
}
.cete_set_card > * + * { border-top: 1px solid var(--cete-line); }
.cete_set_row { display: flex; align-items: center; justify-content: space-between; gap: 12px 28px; min-height: 64px; padding: 15px 0; }
.cete_set_copy { display: grid; gap: 4px; min-width: 0; flex: 1 1 240px; }
.cete_set_copy strong { font-size: 14px; font-weight: 500; line-height: 1.45; }
.cete_set_copy > span { max-width: 62ch; font-size: 12.5px; line-height: 1.55; color: var(--cete-fg-3); overflow-wrap: anywhere; }
.cete_set_copy > em { font-style: normal; font-size: 12.5px; color: var(--cete-err); }
.cete_set_control { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; flex: 0 1 auto; min-width: 0; }
.cete_set_control .cete_btn { white-space: nowrap; }
.cete_set_control > select.cete_input { width: auto; min-width: 190px; max-width: 100%; height: 36px; }
.cete_set_row[data-stacked] { flex-direction: column; align-items: stretch; }
.cete_set_row[data-stacked] .cete_set_copy { flex: none; }
.cete_set_row[data-stacked] .cete_set_control { justify-content: flex-start; flex-wrap: nowrap; }
.cete_set_row[data-stacked] .cete_set_field { flex: 1; }
.cete_set_row[data-stacked] .cete_set_field .cete_input { width: 100%; }
.cete_set_field { position: relative; display: flex; align-items: center; min-width: 0; }
.cete_set_field .cete_input { width: 240px; max-width: 100%; height: 36px; }
.cete_set_field[data-number] .cete_input { width: 116px; padding-right: 44px; font-variant-numeric: tabular-nums; }
.cete_set_field[data-number] > span { position: absolute; right: 12px; font-size: 12.5px; color: var(--cete-fg-3); pointer-events: none; }
.cete_set_field .cete_input[aria-invalid=true] { border-color: var(--cete-err); }
.cete_set_value { font-size: 13px; color: var(--cete-fg-2); text-align: end; overflow-wrap: anywhere; }
.cete_set_value[data-ok]::before {
  content: ''; display: inline-block; width: 7px; height: 7px; margin: 0 8px 1px 0; border-radius: 50%; background: var(--cete-ok);
}
.cete_set_value[data-ok=false]::before { background: var(--cete-amber); }
code.cete_set_value { font-family: var(--cete-mono); font-size: 12px; }
.cete_set_block { display: grid; gap: 14px; padding: 18px 0; min-width: 0; }

.cete_set_toggle { cursor: pointer; }
.cete_set_toggle input {
  flex: none; appearance: none; width: 40px; height: 23px; margin: 0; border-radius: 999px; cursor: pointer;
  background: light-dark(#c3c1ba, #5a5955); transition: background .16s;
}
.cete_set_toggle input::before {
  content: ''; display: block; width: 17px; height: 17px; margin: 3px; border-radius: 50%; background: #fff;
  box-shadow: 0 1px 2px #0003; transition: transform .16s;
}
.cete_set_toggle input:checked { background: var(--cete-brand); }
.cete_set_toggle input:checked::before { transform: translateX(17px); }
.cete_cfg_shell .cete_set_toggle input:focus-visible { outline: 2px solid var(--cete-accent); outline-offset: 2px; }
.cete_set_toggle:has(input:disabled), .cete_set_toggle input:disabled { cursor: default; }
.cete_set_toggle input:disabled { opacity: .5; }

.cete_set_segments { display: flex; padding: 3px; gap: 2px; border-radius: 999px; background: var(--cete-subtle); }
.cete_set_segments label { position: relative; cursor: pointer; }
.cete_set_segments input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: inherit; }
.cete_set_segments span {
  display: block; padding: 5px 15px; border-radius: 999px; font-size: 13px; line-height: 20px; white-space: nowrap; color: var(--cete-fg-3);
  transition: background .14s, color .14s;
}
.cete_set_segments label:hover span { color: var(--cete-fg); }
.cete_set_segments input:checked + span {
  background: var(--cete-session-selected); color: var(--cete-fg); font-weight: 550; box-shadow: 0 1px 3px #0000001c;
}
.cete_set_segments input:focus-visible + span { outline: 2px solid var(--cete-accent); outline-offset: 1px; }

.cete_look_preview { display: flex; align-items: center; gap: 14px; padding: 18px 0; font-size: var(--cete-reading-size, 14px); line-height: 1.6; overflow-wrap: anywhere; }
.cete_look_preview strong { font-size: 13px; }
.cete_set_status { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--cete-fg-4); }
.cete_set_status[data-state=true] { color: var(--cete-ok); }
.cete_set_status[data-state=false] { color: var(--cete-err); }
.cete_key_setup { display: flex; gap: 8px; align-items: center; min-width: 0; }
.cete_key_setup .cete_input { width: 220px; min-width: 0; height: 36px; }
.cete_setting_choice { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }

@media (forced-colors: active) {
  .cete_set_toggle input { appearance: auto; }
  .cete_set_toggle input::before { display: none; }
  .cete_set_segments input:checked + span { outline: 2px solid; }
}
@container settings (max-width: 860px) {
  .cete_set_layout { grid-template-columns: minmax(0, 780px); gap: 24px; padding: 20px 20px 56px; }
  .cete_set_nav { position: static; gap: 12px; }
  .cete_set_tabs { display: flex; overflow-x: auto; scrollbar-width: none; margin-inline: -4px; padding: 4px; }
  .cete_set_tabs button { height: 36px; padding: 0 13px; gap: 8px; }
}
@container settings (max-width: 560px) {
  .cete_set_layout { padding-inline: 12px; }
  .cete_set_card { padding-inline: 16px; }
  .cete_set_tabs button svg { display: none; }
  .cete_set_row:not(.cete_set_toggle) { flex-direction: column; align-items: stretch; }
  .cete_set_row:not(.cete_set_toggle) .cete_set_copy { flex: none; }
  .cete_set_control, .cete_set_row[data-stacked] .cete_set_control { justify-content: flex-start; flex-wrap: wrap; }
  .cete_set_field, .cete_set_field:not([data-number]) .cete_input, .cete_set_control > select.cete_input { width: 100%; }
  .cete_set_value { text-align: start; }
  .cete_cfg_shell :is(input, select).cete_input, .cete_cfg_shell .cete_set_search input { font-size: 16px; }
}
`
