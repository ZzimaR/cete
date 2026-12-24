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
}
.cete_memory_switch[aria-checked=true] { background: var(--cete-accent); }
.cete_memory_switch[aria-checked=true]::after { transform: translateX(16px); }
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
}
.cete_modal_tab[data-active="true"]::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--cete-accent);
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
.cete_wizard .cete_textarea { min-height: 62px; resize: vertical; line-height: 1.6; }
.cete_wizard .cete_segment_opt { flex: 1; }
.cete_wizard .cete_modal_sub { white-space: normal; }
.cete_wizard_members {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 8px;
}
.cete_wizard_members button {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: start; align-items: baseline;
  gap: 4px 8px; text-align: start; padding: 10px 12px; border: 1px solid var(--cete-line);
  border-radius: 10px; font: inherit; color: var(--cete-fg); background: transparent; cursor: pointer;
}
.cete_wizard_members button:is(:focus-visible, :hover, [aria-pressed=true]) { border-color: var(--cete-accent); }
.cete_wizard_members button[aria-pressed=true] { background: var(--cete-accent-soft); }
.cete_wizard_members strong { font-size: 13px; overflow-wrap: anywhere; }
.cete_wizard_members button[aria-pressed=true] strong { color: var(--cete-accent); }
.cete_wizard_members span, .cete_wizard_members small { font-size: 12px; color: var(--cete-fg-2); }
.cete_wizard_members small { grid-column: 1 / -1; overflow-wrap: anywhere; line-height: 1.5; }
.cete_wizard_cards, .cete_wizard_row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.cete_wizard_cards button {
  display: flex; flex-direction: column; gap: 5px; text-align: left;
  border: 1px solid var(--cete-line); border-radius: 12px; padding: 13px;
  color: var(--cete-fg); background: var(--cete-subtle); cursor: pointer; font: inherit;
}
.cete_wizard_cards button:hover { border-color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_wizard_cards strong { font-size: 14px; }
.cete_wizard_cards span { font-size: 12px; line-height: 1.55; color: var(--cete-fg-2); }
.cete_wizard_cards .cete_wizard_team {
  display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap;
  gap: 2px 8px; width: 100%; color: var(--cete-fg);
}
.cete_wizard_team span { color: var(--cete-accent); }
@media (max-width: 520px) {
  .cete_wizard_cards, .cete_wizard_row { grid-template-columns: minmax(0, 1fr); }
}
.cete_editor_modal[data-compact=true] { height: auto; min-height: min(420px, calc(100dvh - 48px)); }
`
