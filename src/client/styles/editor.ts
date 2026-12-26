export const editorStyles = `

.cete_editor_memory {
  display: grid;
  grid-template-columns: minmax(0,1fr);
  gap: 14px;
  font-size: 13px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.cete_editor_memory .cete_textarea { min-height: 72px; resize: vertical; }
.cete_editor_modal .cete_editor_memory .cete_hint { font-size: 12px; line-height: 1.5; color: var(--cete-fg-2); }
.cete_memory_control, .cete_memory_line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.cete_memory_line label, .cete_editor_memory strong { font-size: 14px; font-weight: 600; }
.cete_memory_control {
  padding: 11px 14px;
  border-radius: 12px;
  background: var(--cete-subtle);
}
.cete_memory_control .cete_hint, .cete_memory_records > .cete_hint { margin-top: 3px; }
.cete_memory_switch {
  flex: none;
  border: 0;
  border-radius: 20px;
  width: 38px;
  height: 22px;
  padding: 3px;
  background: var(--cete-fg-3);
  cursor: pointer;
}
.cete_memory_switch:focus-visible { outline: 2px solid var(--cete-accent); outline-offset: 3px; }
.cete_memory_switch::after {
  display: block;
  content: '';
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: white;
  transition: transform .16s ease, background .16s ease;
}
.cete_memory_switch[aria-checked=true] { background: var(--cete-accent); }
.cete_memory_switch[aria-checked=true]::after { transform: translateX(16px); background: var(--cete-on-accent); }
.cete_memory_records { border-top: 1px solid var(--cete-line); padding-top: 16px; }
.cete_memory_entry { display: flex; align-items: flex-start; gap: 10px; margin-top: 12px; }
.cete_memory_entry > span:first-child { flex: none; color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_memory_entry > span:last-child { white-space: pre-wrap; }
.cete_memory_entry span .cete_chip { margin-left: 6px; }
.cete_editor_memory .cete_mem_suggest_list { margin: 8px 0 18px; max-width: none; }
.cete_tab_short { display: none; }
@media (max-width: 540px) {
  .cete_tab_short { display: inline; }
  .cete_tab_full { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
  .cete_editor_modal .cete_modal_tabs { flex-wrap: wrap; }
  .cete_editor_modal .cete_modal_tab { gap: 3px; padding: 7px 5px; font-size: 12px; }
  .cete_memory_control { padding: 10px; }
}

/* ── Tabbed BotEditorModal ── */
.cete_editor_modal {
  width: min(680px, calc(100vw - 48px));
  height: min(660px, calc(100dvh - 48px));
  max-height: calc(100dvh - 48px);
}
.cete_editor_modal .cete_modal_head {
  padding: 22px 22px 20px;
}
.cete_editor_modal .cete_modal_title_wrap { gap: 4px; }
.cete_editor_modal .cete_modal_body {
  padding: 18px 22px 22px;
  scrollbar-gutter: stable;
}
.cete_editor_modal .cete_prompt_panel {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
}
.cete_prompt_panel > .cete_segment { flex: none; }
.cete_prompt_panel .cete_prompt_input,
.cete_prompt_preview {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 14px 16px;
}
.cete_prompt_panel .cete_prompt_input {
  resize: none;
  font-family: var(--cete-mono);
}
.cete_prompt_preview {
  background: var(--cete-subtle);
  border: 1px solid var(--cete-line);
  border-radius: 10px;
}
.cete_prompt_preview:focus-visible {
  outline: 2px solid var(--cete-accent);
  outline-offset: -2px;
}
.cete_editor_modal .cete_modal_foot { padding: 14px 22px; }
.cete_modal_tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-inline: 22px;
  border-bottom: 1px solid var(--cete-line);
  overflow-x: auto;
  flex-shrink: 0;
}
.cete_modal_tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 8px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  white-space: nowrap;
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: color 0.15s ease;
}
.cete_modal_tab:hover {
  color: var(--cete-fg);
}
.cete_modal_tab[data-active="true"] {
  color: var(--cete-accent);
  font-weight: 650;
}
.cete_modal_tab_badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
  font-size: 11px;
  font-weight: 600;
}

@media (max-width: 767px) {
  .cete_editor_backdrop { padding: 12px; }
  .cete_editor_modal {
    width: 100%;
    max-width: none;
    height: min(660px, calc(100dvh - 24px));
    max-height: calc(100dvh - 24px);
  }
  .cete_editor_modal .cete_modal_head { padding: 16px; }
  .cete_editor_modal .cete_modal_body { padding: 16px; }
  .cete_editor_modal .cete_modal_foot { padding-inline: 16px; }
  .cete_modal_tabs { margin-inline: 16px; gap: 2px; }
  .cete_cfg_main_head { min-height: 92px; padding-inline: 16px; }
  .cete_cfg_main_body { padding-inline: 16px; }
}

.cete_template_picker { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.cete_template_picker .cete_input { width: auto; }
.cete_template_picker .cete_btn { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.cete_wizard .cete_modal_body { gap: 12px; }
.cete_wizard label { display: grid; gap: 6px; font-size: 13px; min-width: 0; }

/* ── Unified workspace folder list ── */
.cete_folders_box {
  border: 1px solid var(--cete-line-strong);
  border-radius: 12px;
  overflow: hidden;
  background: var(--cete-surface);
}
.cete_folders_list {
  display: flex;
  flex-direction: column;
}
.cete_folder_row {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 42px;
  padding: 8px 10px 8px 12px;
  border-bottom: 1px solid var(--cete-line);
  transition: background 0.12s ease;
}
.cete_folder_row:last-child { border-bottom: none; }
@media (hover: hover) {
  .cete_folder_row:hover { background: var(--cete-hover); }
}
.cete_folder_row[data-inherited='true'] {
  background: color-mix(in srgb, var(--cete-fg) 2%, transparent);
}
.cete_folder_icon {
  flex: none;
  color: var(--cete-fg-2);
  display: inline-flex;
  align-items: center;
}
.cete_folder_row[data-muted='true'] .cete_folder_icon { color: var(--cete-fg-4); }
.cete_folder_path {
  flex: 1;
  min-width: 0;
  font-family: var(--cete-mono);
  font-size: 12.5px;
  color: var(--cete-fg);
  overflow-wrap: anywhere;
}
.cete_folder_row[data-muted='true'] .cete_folder_path {
  font-family: inherit;
  color: var(--cete-fg-3);
}
.cete_folder_meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.cete_folder_policy {
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  border: 1px solid var(--cete-line-strong);
  border-radius: 7px;
  font: inherit;
  font-size: 12px;
  min-height: 28px;
  padding: 2px 4px;
  max-width: 132px;
}
.cete_folder_policy[data-writable=true] { color: var(--cete-accent); border-color: var(--cete-accent-ring); }
.cete_folder_row:has(.cete_folder_policy, small) { flex-wrap: wrap; }
.cete_folder_row:has(.cete_folder_policy, small) .cete_folder_path { flex-basis: 120px; }
.cete_folder_row:has(.cete_folder_policy, small) .cete_folder_meta { margin-left: auto; max-width: 100%; flex-wrap: wrap; }
.cete_folder_primary_chip {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 550;
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
  white-space: nowrap;
}
.cete_folder_room_chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 7px 0 3px;
  border-radius: 7px;
  font-size: 11px;
  font-weight: 500;
  background: var(--cete-subtle);
  border: 1px solid var(--cete-line);
  color: var(--cete-fg-2);
  max-width: 190px;
}
.cete_folder_room_chip span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_folder_help summary { cursor: pointer; }
.cete_folder_help[open] {
  color: var(--cete-fg-2);
  font-size: 12px;
  padding: 8px 10px;
  border-inline-start: 3px solid var(--cete-accent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--cete-accent) 6%, transparent);
}
.cete_folder_help[open] summary { color: var(--cete-fg); font-weight: 600; margin-bottom: 4px; }
.cete_folder_help button { margin-top: 6px; }
.cete_folder_promote {
  border: none;
  background: transparent;
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 11.5px;
  padding: 2px 7px;
  border-radius: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease;
}
@media (hover: hover) {
  .cete_folder_promote:hover {
    background: var(--cete-accent-soft);
    color: var(--cete-accent);
  }
}
.cete_folders_footer {
  border-top: 1px solid var(--cete-line);
  background: var(--cete-subtle);
}
.cete_folders_add_btn {
  width: 100%;
  height: 38px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
@media (hover: hover) {
  .cete_folders_add_btn:hover {
    background: var(--cete-hover);
    color: var(--cete-fg);
  }
}
.cete_folders_add_row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 8px;
}
.cete_folders_add_row .cete_input {
  height: 30px;
  font-family: var(--cete-mono);
  font-size: 12.5px;
}
.cete_folders_add_row .cete_btn {
  height: 30px;
  padding: 0 11px;
  font-size: 12.5px;
}

/* ── Permission cards & tool toggle chips ── */
.cete_field_head_row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.cete_perm_default_btn {
  font-size: 11.5px;
  padding: 2px 9px;
}
.cete_perm_grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.cete_perm_card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 11px;
  border-radius: 10px;
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface);
  color: var(--cete-fg);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease;
}
@media (hover: hover) {
  .cete_perm_card:hover:not(:disabled) {
    border-color: var(--cete-fg-3);
    background: var(--cete-hover);
  }
}
.cete_perm_card[data-active='true'] {
  border-color: var(--cete-accent);
  background: color-mix(in srgb, var(--cete-accent) 9%, var(--cete-surface));
  box-shadow: 0 0 0 2px var(--cete-accent-soft);
}
.cete_perm_card[data-active='true'][data-danger='true'] {
  border-color: var(--cete-err);
  background: color-mix(in srgb, var(--cete-err) 9%, var(--cete-surface));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--cete-err) 18%, transparent);
}
.cete_perm_card:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.cete_perm_card_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.cete_perm_card_title {
  font-size: 13px;
  font-weight: 600;
  color: var(--cete-fg);
}
.cete_perm_card_desc {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--cete-fg-3);
}
.cete_tool_chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cete_tool_chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
@media (hover: hover) {
  .cete_tool_chip:hover {
    border-color: var(--cete-fg-3);
    color: var(--cete-fg);
  }
}
.cete_tool_chip[data-denied='true'] {
  border-color: color-mix(in srgb, var(--cete-err) 45%, transparent);
  background: color-mix(in srgb, var(--cete-err) 11%, var(--cete-surface));
  color: var(--cete-err);
  text-decoration: line-through;
}
.cete_folders_compact .cete_folder_row {
  min-height: 36px;
  padding: 6px 8px 6px 10px;
}
.cete_folders_compact .cete_folders_add_btn {
  height: 34px;
  font-size: 12px;
}
@media (max-width: 560px) {
  .cete_perm_grid { grid-template-columns: minmax(0, 1fr); }
}
dialog.cete_wizard {
  margin: auto; padding: 0; color: var(--cete-fg); width: min(684px, calc(100vw - 32px));
  max-height: calc(100dvh - 36px); border: 1px solid var(--cete-line-strong);
  box-shadow: 0 26px 80px -22px #020e2470;
}
dialog.cete_wizard:not([open]) { display: none; }
.cete_wizard::backdrop { background: light-dark(#211c3545, #09090eb0); backdrop-filter: blur(5px); }
.cete_wizard .cete_modal_head { gap: 12px; padding-block: 20px; }
.cete_wizard .cete_modal_title { font-size: 18px; }
.cete_wizard .cete_modal_head .cete_guide_icon { width: 42px; height: 42px; border-radius: 14px; }
.cete_wizard .cete_segment { align-self: stretch; padding: 4px; background: var(--cete-canvas); border: 1px solid var(--cete-line); }
.cete_wizard .cete_segment_opt { justify-content: center; height: 34px; font-weight: 600; }
.cete_wizard .cete_segment_opt[data-active=true] { color: var(--cete-accent); background: var(--cete-surface-2); }
.cete_wizard_generate {
  display: flex; gap: 12px; padding: 10px 12px; border-radius: 13px; align-items: center;
  background: var(--cete-canvas); border: 1px solid var(--cete-line-strong);
}
.cete_wizard_generate:focus-within { border-color: var(--cete-accent); box-shadow: 0 0 0 3px var(--cete-accent-soft); }
.cete_wizard .cete_wizard_generate .cete_textarea {
  outline: none; min-height: 44px; flex: 1; min-width: 0; padding: 0;
  background: transparent; border: none; box-shadow: none;
}
.cete_wizard_templates, .cete_wizard_section {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
}
.cete_market_search {
  display: flex; flex: 1; min-width: 130px; gap: 8px; align-items: center; height: 36px;
  border: 1px solid var(--cete-line); border-radius: 9px; padding-inline: 10px; color: var(--cete-fg-3);
}
.cete_market_search:focus-within { border-color: var(--cete-accent-ring); }
.cete_market_search input {
  flex: 1; min-width: 0; width: 100%; background: transparent; border: none;
  color: var(--cete-fg); font: inherit; font-size: 13px; outline: none;
}
.cete_market_empty { margin: 14px auto; }
.cete_wizard_cards:not(:empty) + .cete_market_empty { display: none; }
.cete_market_plan {
  margin: 0; padding: 12px 14px; color: var(--cete-fg-2); background: var(--cete-subtle);
  font-size: 13px; line-height: 1.65; border-radius: 10px; overflow-wrap: anywhere;
}
.cete_wizard_section { font-size: 14px; font-weight: 650; margin-top: 8px; }
.cete_wizard_section .cete_input { width: auto; max-width: 55%; font-size: 12px; font-weight: 500; height: 32px; }
.cete_wizard_templates .cete_input { width: auto; max-width: 55%; font-size: 12px; }
.cete_wizard .cete_modal_foot { background: var(--cete-canvas); }
.cete_wizard .cete_textarea { min-height: 62px; resize: vertical; line-height: 1.6; }
.cete_wizard .cete_segment_opt { flex: 1; }
.cete_wizard .cete_modal_sub { white-space: normal; }
.cete_wizard #cete-creation-mode { overflow-wrap: anywhere; font-size: 13px; }
.cete_wizard_members { border-block: 1px solid var(--cete-line); }
.cete_wizard_members > div + div { border-top: 1px solid var(--cete-line); }
.cete_role_toggle, .cete_agreement summary {
  display: flex; gap: 12px; width: 100%; align-items: center; text-align: start;
  padding: 14px 8px; color: var(--cete-fg); font: inherit; font-size: 14px;
  border: none; border-radius: 10px; cursor: pointer; background: none;
}
.cete_role_toggle {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto;
  row-gap: 4px;
}
.cete_role_toggle:hover, .cete_agreement summary:hover { background: var(--cete-hover); }
.cete_role_toggle[aria-expanded=true] { background: var(--cete-accent-soft); }
.cete_role_initial {
  grid-row: 1 / 3;
  display: grid; place-items: center; flex: none; width: 36px; height: 36px;
  border-radius: 12px; color: var(--cete-accent); background: color-mix(in srgb, currentColor 12%, transparent);
}
.cete_wizard_members > div:nth-child(3n + 2) .cete_role_initial { color: var(--cete-peach); }
.cete_wizard_members > div:nth-child(3n) .cete_role_initial { color: var(--cete-sky); }
.cete_role_toggle strong { font-weight: 600; overflow-wrap: anywhere; }
.cete_role_toggle small { grid-area: 2 / 2 / 3 / 4; text-wrap: pretty; line-height: 1.55; font-size: 13px; color: var(--cete-fg-2); overflow-wrap: anywhere; }
.cete_role_toggle svg, .cete_agreement svg, .cete_role_mode { flex: none; color: var(--cete-fg-3); }
.cete_role_toggle > svg { grid-area: 1 / 4 / 3 / 5; }
.cete_role_mode { grid-area: 1 / 3; font-size: 12px; }
.cete_role_fields { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 16px 8px; }
.cete_agreement summary { padding-block: 10px; }
.cete_agreement summary > span {
  flex: 1; min-width: 0; white-space: nowrap; text-overflow: ellipsis;
  overflow: hidden; font-size: 13px; color: var(--cete-fg-3);
}
.cete_agreement[open] summary > svg:last-child { transform: rotate(90deg); }
.cete_wizard_cards, .cete_wizard_row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.cete_wizard_cards button {
  display: flex; flex-direction: column; gap: 4px; text-align: left;
  border: 1px solid var(--cete-line); border-radius: 12px; padding: 10px 12px;
  color: var(--cete-fg); background: var(--cete-canvas); cursor: pointer; font: inherit; min-width: 0;
  overflow-wrap: anywhere; transition: background .14s ease, border-color .14s ease;
}
.cete_wizard_cards button:hover { border-color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_wizard_cards strong { font-size: 14px; font-weight: 600; }
.cete_wizard_cards button small { color: var(--cete-fg-3); margin-top: auto; padding-top: 2px; font-size: 12px; line-height: 1.5; }
.cete_wizard_cards button .cete_av { flex: none; }
.cete_wizard_cards button .cete_wizard_team .cete_av > * { margin: 0; }
.cete_wizard_cards button .cete_wizard_team > span:last-child { font-size: 11px; }
.cete_wizard_cards span { font-size: 13px; line-height: 1.55; color: var(--cete-fg-2); }
.cete_wizard_cards .cete_wizard_team {
  display: flex; align-items: center; flex-wrap: wrap;
  gap: 5px 8px; width: 100%; color: var(--cete-fg); margin-bottom: 3px;
}
.cete_wizard_team > span:last-child { margin-inline-start: auto; font-size: 12px; color: var(--cete-fg-3); }
.cete_wizard_team .cete_guide_icon { color: var(--cete-accent); width: 32px; height: 32px; }
.cete_wizard_cards [data-icon=search] .cete_guide_icon { color: var(--cete-amber); }
.cete_wizard_cards [data-icon=layers] .cete_guide_icon { color: var(--cete-sky); }
.cete_wizard_cards [data-icon=brain] .cete_guide_icon { color: var(--cete-peach); }
.cete_wizard_cards [data-icon=edit] .cete_guide_icon { color: var(--cete-err); }
.cete_wizard_cards [data-icon] { background: var(--cete-canvas); border-radius: 14px; }
.cete_wizard_cards [data-icon]:first-child:nth-last-child(odd) {
  grid-column: 1 / -1;
}
.cete_wizard_cards [data-icon]:hover { background: var(--cete-accent-soft); }
@media (max-width: 520px) {
  dialog.cete_wizard { width: calc(100vw - 16px); max-width: none; max-height: calc(100dvh - 16px); }
  .cete_role_toggle, .cete_agreement summary { padding-inline: 2px; column-gap: 7px; }
  .cete_role_initial { width: 28px; height: 28px; border-radius: 9px; }
  .cete_role_fields { padding-inline: 2px; }
  .cete_wizard .cete_modal_head, .cete_wizard .cete_modal_foot { padding: 12px 14px; }
  .cete_wizard .cete_modal_body { padding: 4px 14px 15px; }
  .cete_wizard_generate { flex-direction: column; align-items: stretch; gap: 6px; }
  .cete_wizard .cete_wizard_generate .cete_textarea { flex: none; }
  .cete_wizard_templates .cete_input { width: 100%; max-width: 100%; }
  .cete_wizard_cards, .cete_wizard_row { grid-template-columns: minmax(0, 1fr); }
}
.cete_editor_modal[data-compact=true] { height: auto; min-height: min(420px, calc(100dvh - 48px)); }

.cete_member_list .cete_member_pick {
  border-color: transparent;
  text-align: start;
  border-radius: 8px;
}
.cete_member_list .cete_member_pick:hover { background: var(--cete-hover); }
.cete_member_list .cete_member_pick small {
  display: block;
  text-overflow: ellipsis;
  overflow: hidden;
  margin-top: 2px;
  font-size: 12px;
  color: var(--cete-fg-3);
  font-weight: 400;
}
`
