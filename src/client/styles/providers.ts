export const providerStyles = `
/* ── Model providers ────────────────────────────────────────────────────────── */
.cete_provider_mark {
  display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 10px;
  background: var(--cete-subtle); color: var(--cete-fg-2); font-size: 14px; font-weight: 600;
}
.cete_provider_row {
  display: flex; align-items: center; gap: 12px; width: calc(100% + 20px); margin-inline: -10px; padding: 12px 10px;
  border: 0; background: none; color: var(--cete-fg); font: inherit; text-align: start; cursor: pointer;
}
.cete_provider_row + .cete_provider_row { border-top: 1px solid var(--cete-line); }
.cete_provider_row > span:nth-child(2) { flex: 1; min-width: 0; }
.cete_provider_row strong, .cete_provider_tile strong {
  display: block; font-size: 14px; font-weight: 500; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cete_provider_row small, .cete_provider_tile small { display: block; font-size: 12px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_provider_row > svg { flex: none; color: var(--cete-fg-4); transition: transform var(--cete-fast); }
.cete_provider_row em, .cete_provider_list em {
  flex: none; padding: 2px 9px; border-radius: 999px; background: var(--cete-subtle); color: var(--cete-fg-2); font-size: 12px; font-style: normal;
}
.cete_provider_empty { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px 20px; padding: 18px 0; }
.cete_provider_empty > span { flex: 1 1 260px; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); }

.cete_provider_dialog { width: min(520px, 100%); height: fit-content; margin: auto; padding: 0; color: var(--cete-fg); }
.cete_provider_dialog:not([open]) { display: none; }
.cete_provider_dialog .cete_modal_head { gap: 8px; }
.cete_provider_dialog .cete_modal_title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_provider_group h4 { margin: 0 0 8px; font-size: 12px; font-weight: 500; color: var(--cete-fg-3); }
.cete_provider_group > div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.cete_provider_tile {
  display: flex; align-items: center; gap: 11px; min-width: 0; min-height: 52px; padding: 9px 12px; border: 1px solid var(--cete-line); border-radius: 10px;
  background: none; color: var(--cete-fg); font: inherit; text-align: start; cursor: pointer;
  transition: background var(--cete-fast), border-color var(--cete-fast);
}
.cete_provider_tile > span:nth-child(2) { flex: 1; min-width: 0; }
.cete_provider_tile > svg { flex: none; color: var(--cete-ok); }
@media (hover: hover) {
  .cete_provider_tile:hover { background: var(--cete-hover); border-color: var(--cete-line-strong); }
  .cete_provider_row:hover strong { color: var(--cete-brand); }
  .cete_provider_row:hover > svg { transform: translateX(2px); }
  .cete_provider_list :is(label, button):hover { background: var(--cete-hover); }
}
.cete_cfg_shell :is(.cete_provider_tile, .cete_provider_row, .cete_provider_add):focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: -1px; }

.cete_provider_form { display: grid; gap: 16px; }
.cete_provider_form .cete_label { display: flex; justify-content: space-between; gap: 12px; }
.cete_provider_form .cete_label a {
  display: inline-flex; align-items: center; gap: 4px; font-weight: 400; color: var(--cete-brand); text-decoration: none;
}
.cete_provider_form .cete_label a:hover { text-decoration: underline; }
.cete_provider_form .cete_input { height: 38px; }
.cete_provider_form .cete_connect_problem { margin-top: -6px; }
.cete_provider_actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.cete_provider_actions small { font-size: 12px; color: var(--cete-fg-3); overflow-wrap: anywhere; }

.cete_provider_models { display: grid; gap: 10px; }
.cete_provider_bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 13px; color: var(--cete-fg-3); }
.cete_provider_bar .cete_text_action { margin: 0 0 0 auto; display: inline-flex; align-items: center; gap: 5px; }
.cete_model_search {
  display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 11px; border-radius: 10px; background: var(--cete-subtle); color: var(--cete-fg-3);
}
.cete_model_search svg { flex: none; }
.cete_model_search input {
  flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--cete-fg); font: inherit; font-size: 13px;
}
.cete_model_search:focus-within { box-shadow: inset 0 0 0 1px var(--cete-accent-ring); }
.cete_model_menu .cete_model_search { margin-bottom: 4px; }
.cete_select_menu .cete_model_search { position: sticky; top: 0; z-index: 1; flex: none; background: var(--cete-surface-2); }
.cete_select_menu .cete_model_heading { padding-top: 8px; }
.cete_model_empty { margin: 0; padding: 14px 10px; font-size: 13px; text-align: center; color: var(--cete-fg-3); }
.cete_provider_list { max-height: min(320px, 42dvh); margin-inline: -8px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--cete-line-strong) transparent; }
.cete_provider_list :is(label, button) {
  display: flex; align-items: center; gap: 11px; box-sizing: border-box; width: 100%; min-height: 36px; padding: 6px 8px; border: 0; border-radius: 10px;
  background: none; color: var(--cete-fg); font: inherit; font-size: 13px; text-align: start; cursor: pointer;
}
.cete_provider_list :is(label, button) > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cete_provider_list input { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--cete-brand); cursor: inherit; }
.cete_provider_list label:has(input:disabled) { cursor: default; }
.cete_provider_list label[data-off] { color: var(--cete-fg-3); }
.cete_provider_list .cete_provider_add { color: var(--cete-brand); }
.cete_provider_list p { margin: 0; padding: 12px 8px; font-size: 13px; color: var(--cete-fg-3); }
.cete_provider_note { margin: 0; min-height: 20px; font-size: 13px; line-height: 20px; color: var(--cete-fg-3); }
.cete_provider_foot, .cete_provider_leave {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-inline: -22px; padding: 14px 22px 0; border-top: 1px solid var(--cete-line);
}
.cete_provider_foot > span { flex: 1 1 120px; min-width: 0; font-size: 12px; color: var(--cete-fg-3); overflow-wrap: anywhere; }
.cete_provider_leave p { flex: 1 1 240px; margin: 0; font-size: 13px; line-height: 1.6; color: var(--cete-fg-2); }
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
