export const providerStyles = `
/* ── Model providers ────────────────────────────────────────────────────────── */
/* The list of connections on the left, the open one on the right. */
.cete_set_card > .cete_providers {
  display: grid; grid-template-columns: 216px minmax(0, 1fr); height: clamp(380px, calc(100dvh - 452px), 620px);
  border: 1px solid var(--cete-line); border-radius: 16px; background: var(--cete-surface); overflow: hidden;
}
.cete_providers > nav { display: flex; flex-direction: column; min-height: 0; padding: 10px; border-inline-end: 1px solid var(--cete-line); }
.cete_providers > nav > div { flex: 1; min-height: 0; overflow-y: auto; }
.cete_providers > nav > .cete_btn { flex: none; justify-content: center; height: 36px; margin-top: 10px; }
.cete_provider_row {
  display: flex; align-items: center; gap: 11px; width: 100%; padding: 8px; border: 0; border-radius: 10px;
  background: none; color: var(--cete-fg); font: inherit; text-align: start; cursor: pointer;
}
.cete_provider_row + .cete_provider_row { margin-top: 2px; }
.cete_provider_row[aria-current] { background: color-mix(in srgb, var(--cete-fg) 10%, var(--cete-surface)); }
.cete_provider_mark {
  flex: none; display: grid; place-items: center; box-sizing: border-box; width: 32px; height: 32px; border: 1px solid var(--cete-line); border-radius: 10px;
  background: var(--cete-surface); color: var(--cete-fg-2); font-size: 14px; font-weight: 600; line-height: 1;
}
.cete_provider_mark img { width: 20px; height: 20px; object-fit: contain; }
.cete_provider_mark img[data-dark], [data-cete-theme=dark] .cete_provider_mark img[data-swap] { display: none; }
[data-cete-theme=dark] .cete_provider_mark img[data-dark] { display: block; }
${[1, 2, 3, 4, 5].map(tone => `.cete_provider_mark[data-tone="${tone}"] { border-color: transparent; background: color-mix(in srgb, var(--cete-series-${tone}) 16%, var(--cete-surface)); color: color-mix(in srgb, var(--cete-series-${tone}) 62%, var(--cete-fg)); }`).join('\n')}
.cete_provider_panel { display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 0 18px; overflow-y: auto; }
.cete_provider_panel > header { flex: none; display: flex; align-items: center; gap: 12px; padding: 14px 0; border-bottom: 1px solid var(--cete-line); }
.cete_provider_panel > header > .cete_provider_mark { width: 40px; height: 40px; font-size: 16px; }
.cete_provider_panel > header > .cete_provider_mark img { width: 25px; height: 25px; }
.cete_provider_panel > header > div { flex: 1; min-width: 0; }
.cete_provider_panel > header strong { display: block; font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_provider_panel > header small { display: block; margin-top: 2px; font-size: 12px; color: var(--cete-fg-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_provider_panel > .cete_provider_form { padding-block: 14px; }
@container settings (max-width: 680px) {
  .cete_set_card > .cete_providers { grid-template-columns: minmax(0, 1fr); height: auto; }
  .cete_providers > nav { border-inline-end: 0; border-bottom: 1px solid var(--cete-line); }
  .cete_provider_panel .cete_provider_list { max-height: 420px; }
}
.cete_provider_row > span:not(.cete_provider_mark) { flex: 1; min-width: 0; }
.cete_provider_row strong, .cete_provider_tile strong {
  display: block; font-size: 14px; font-weight: 500; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cete_provider_row small, .cete_provider_tile small { display: block; font-size: 12px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_provider_list em {
  flex: none; padding: 2px 9px; border-radius: 999px; background: var(--cete-subtle); color: var(--cete-fg-2); font-size: 12px; font-style: normal;
}
.cete_provider_empty { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px 20px; padding: 18px 0; }
.cete_provider_empty > span { flex: 1 1 260px; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); }

.cete_provider_dialog { width: min(520px, 100%); }
.cete_provider_dialog .cete_modal_head { gap: 8px; }
.cete_provider_dialog .cete_modal_title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_provider_group h4 { margin: 0 0 8px; font-size: 12px; font-weight: 500; color: var(--cete-fg-3); }
.cete_provider_group > div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.cete_provider_tile {
  display: flex; align-items: center; gap: 11px; min-width: 0; min-height: 52px; padding: 9px 12px; border: 1px solid var(--cete-line); border-radius: 10px;
  background: none; color: var(--cete-fg); font: inherit; text-align: start; cursor: pointer;
  transition: background var(--cete-fast), border-color var(--cete-fast);
}
.cete_provider_tile > span:not(.cete_provider_mark) { flex: 1; min-width: 0; }
.cete_provider_tile > svg { flex: none; color: var(--cete-ok); }
@media (hover: hover) {
  .cete_provider_tile:hover { background: var(--cete-hover); border-color: var(--cete-line-strong); }
  .cete_provider_row:not([aria-current]):hover { background: var(--cete-hover); }
  .cete_provider_list :is(label, button):hover { background: var(--cete-hover); }
}
.cete_cfg_shell :is(.cete_provider_tile, .cete_provider_row, .cete_provider_add):focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: -1px; }

.cete_provider_form .cete_provider_actions a:hover { text-decoration: underline; }
.cete_account { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px 0; }
.cete_account + .cete_account { border-top: 1px solid var(--cete-line); }
.cete_account > span { flex: 1 1 150px; overflow-wrap: anywhere; }
.cete_account small { display: block; color: var(--cete-fg-3); margin-top: 4px; }
.cete_provider_form { display: grid; gap: 16px; }
.cete_provider_form .cete_label { display: flex; justify-content: space-between; gap: 12px; }
.cete_provider_form :is(.cete_label, .cete_provider_actions) a {
  display: inline-flex; align-items: center; gap: 4px; font-weight: 400; color: var(--cete-accent); text-decoration: none;
}
.cete_provider_form .cete_label a:hover { text-decoration: underline; }
.cete_provider_form .cete_input { height: 38px; }
.cete_provider_form .cete_notice { margin-top: -6px; }
.cete_provider_actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.cete_provider_actions small { font-size: 12px; color: var(--cete-fg-3); overflow-wrap: anywhere; }

.cete_provider_models { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.cete_provider_models > .cete_model_search { flex: none; }
.cete_provider_bar { flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 0 8px; font-size: 12px; color: var(--cete-fg-3); }
.cete_provider_bar strong { font-size: 13px; font-weight: 600; color: var(--cete-fg); }
.cete_provider_bar .cete_icon_btn { margin-inline-start: auto; }
.cete_model_search {
  display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 11px; border-radius: 10px; background: var(--cete-subtle); color: var(--cete-fg-3);
}
.cete_model_search svg { flex: none; }
.cete_model_search input {
  flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--cete-fg); font: inherit; font-size: 13px;
}
.cete_model_search:focus-within { box-shadow: inset 0 0 0 1px var(--cete-accent-ring); }
.cete_model_menu .cete_model_search { margin-bottom: 4px; }
.cete_provider_list { flex: 1; min-height: 0; margin-inline: -8px; padding-block: 4px 10px; overflow-y: auto; scrollbar-gutter: stable; }
.cete_provider_list h4 { margin: 0; padding: 12px 8px 4px; font-size: 12px; font-weight: 500; color: var(--cete-fg-3); }
.cete_provider_list :is(label, button) {
  display: flex; align-items: center; gap: 11px; box-sizing: border-box; width: 100%; min-height: 36px; padding: 6px 8px; border: 0; border-radius: 10px;
  background: none; color: var(--cete-fg); font: inherit; font-size: 13px; text-align: start; cursor: pointer;
}
.cete_provider_list :is(label, button) > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cete_provider_list label:has(input:disabled) { cursor: default; }
.cete_provider_list label[data-off] { color: var(--cete-fg-3); }
.cete_provider_list .cete_provider_add { color: var(--cete-brand); }
.cete_provider_list p { margin: 0; padding: 12px 8px; font-size: 13px; color: var(--cete-fg-3); }
.cete_provider_note { margin: 0; font-size: 13px; line-height: 20px; color: var(--cete-fg-3); }
.cete_provider_models > .cete_provider_note:not(:empty) { padding-top: 8px; }
@media (max-width: 480px) {
  .cete_provider_group > div { grid-template-columns: 1fr; }
  .cete_provider_dialog input:not([type=checkbox]) { font-size: 16px; }
}

.cete_model_chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 150px;
  overflow-y: auto;
  padding: 2px 0;
}
.cete_model_chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  cursor: pointer;
  transition: background var(--cete-fast) ease, border-color var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_model_chip:hover:not(:disabled) {
  background: var(--cete-hover);
  color: var(--cete-fg);
  border-color: var(--cete-line-strong);
}
.cete_model_chip[data-active="true"] {
  background: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 12%, var(--cete-surface));
  color: var(--cete-brand, var(--cete-accent));
  border-color: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 45%, var(--cete-line));
  font-weight: 600;
}
`
