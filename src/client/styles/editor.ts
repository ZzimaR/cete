export const editorStyles = `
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
.cete_wizard .cete_textarea { min-height: 62px; resize: vertical; line-height: 1.6; }
.cete_wizard .cete_segment_opt { flex: 1; }
.cete_wizard_cards, .cete_wizard_row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.cete_wizard_cards button {
  display: flex; flex-direction: column; gap: 5px; text-align: left;
  border: 1px solid var(--cete-line); border-radius: 12px; padding: 13px;
  color: var(--cete-fg); background: var(--cete-subtle); cursor: pointer; font: inherit;
}
.cete_wizard_cards button:hover { border-color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_wizard_cards strong { font-size: 14px; }
.cete_wizard_cards span { font-size: 12px; line-height: 1.55; color: var(--cete-fg-2); }
@media (max-width: 520px) {
  .cete_wizard_cards, .cete_wizard_row { grid-template-columns: minmax(0, 1fr); }
}
`
