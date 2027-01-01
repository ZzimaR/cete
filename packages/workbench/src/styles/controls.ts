export const controlsStyles = `
/* ── Buttons, inputs & badges (shared with modal / config page) ────────────── */
.cete_btn {
  height: 32px;
  padding: 0 12px;
  border-radius: 6px;
  border: 1px solid var(--cete-control-line);
  box-shadow: var(--cete-control-shadow);
  background: var(--cete-surface-raised);
  color: var(--cete-fg);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  text-decoration: none;
  white-space: nowrap;
  transition: background-color var(--cete-fast) ease, border-color var(--cete-fast) ease, color var(--cete-fast) ease, opacity var(--cete-fast) ease, box-shadow var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_btn:hover:not(:disabled, .cete_btn_primary, .cete_btn_danger, .cete_btn_warning, .cete_btn_subtle, .cete_btn_ghost) {
    border-color: color-mix(in srgb, var(--cete-border-input) 55%, transparent);
    background: var(--cete-surface-2);
  }
}
.cete_btn:disabled { opacity: 0.45; cursor: not-allowed; }
.cete_btn_primary {
  background: var(--cete-accent);
  border-color: transparent;
  color: var(--cete-on-accent);
  font-weight: 600;
  box-shadow: inset 0 1px 0 #ffffff1a, var(--cete-control-shadow);
}
@media (hover: hover) {
  .cete_btn_primary:hover:not(:disabled) { background: color-mix(in srgb, var(--cete-accent) 86%, var(--cete-on-accent)); }
}
.cete_btn_subtle {
  box-shadow: none;
  border-color: transparent;
  background: transparent;
  color: var(--cete-fg-2);
}
@media (hover: hover) {
  .cete_btn_subtle:hover:not(:disabled) { background: var(--cete-hover); color: var(--cete-fg); }
}
.cete_btn_warning {
  color: var(--cete-amber);
  border-color: color-mix(in srgb, var(--cete-amber) 45%, transparent);
  background: color-mix(in srgb, var(--cete-amber) 7%, transparent);
}
@media (hover: hover) {
  .cete_btn_warning:hover:not(:disabled) { background: color-mix(in srgb, var(--cete-amber) 14%, transparent); }
}
.cete_btn_danger {
  color: var(--cete-err);
  border-color: color-mix(in srgb, var(--cete-err) 40%, transparent);
  background: color-mix(in srgb, var(--cete-err) 6%, transparent);
}
@media (hover: hover) {
  .cete_btn_danger:hover:not(:disabled) { background: color-mix(in srgb, var(--cete-err) 13%, transparent); }
}
.cete_btn_ghost { border-color: transparent; background: transparent; box-shadow: none; }
.cete_btn_ghost:hover:enabled { background: var(--cete-hover); }
/* Press into the surface without moving the label or its hit area. */
:where(.cete_shell, .cete_cfg_shell) :is(button, [role=button]):active:not(:disabled, [aria-disabled=true], :has(:is(button, [role=button]):active)) {
  box-shadow: inset 0 0 0 100px var(--cete-hover);
  transition-duration: 0s;
}

@keyframes cete_pulse {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.1); }
}

.cete_input,
.cete_textarea {
  width: 100%;
  box-sizing: border-box;
  border-radius: 6px;
  border: 1px solid var(--cete-border-input);
  background: var(--cete-surface-raised);
  color: var(--cete-fg);
  font: inherit;
  font-size: 13px;
  outline: none;
  transition: border-color var(--cete-fast) ease, box-shadow var(--cete-fast) ease;
}
.cete_input { height: 32px; padding: 0 10px; }
.cete_textarea { min-height: 96px; padding: 8px 10px; line-height: 1.55; resize: vertical; }
.cete_input:focus,
.cete_textarea:focus {
  border-color: var(--cete-focus);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--cete-focus) 18%, transparent);
}
.cete_input::placeholder,
.cete_textarea::placeholder { color: var(--cete-fg-4); }
.cete_secret_wrap { position: relative; display: flex; align-items: center; width: 100%; min-width: 0; }
.cete_secret_wrap > .cete_input { padding-right: 34px; }
.cete_secret_wrap > .cete_icon_btn { position: absolute; right: 3px; width: 26px; height: 26px; }
select.cete_input { padding-right: 28px; }
:is(.cete_shell, .cete_cfg_shell) :is(input.cete_input,textarea.cete_input,.cete_textarea):focus {
  border-color: var(--cete-focus);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--cete-focus) 18%, transparent);
  outline: none;
}

.cete_field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cete_label { font-size: 12px; font-weight: 600; color: var(--cete-fg-2); }
.cete_label_icon { display: inline-flex; align-items: center; gap: 6px; }
.cete_hint { font-size: 13px; color: var(--cete-fg-3); line-height: 1.55; }
.cete_field_grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
.cete_member_row { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }

.cete_btn_sm { height: 28px; padding: 0 10px; font-size: 12px; }
/* A quiet action inside text or under a list. */
.cete_text_action {
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  min-height: 28px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  border: none;
  border-radius: 6px;
  /* The label lines up with the text around it, and the hover shape reaches past it. */
  padding: 0 8px;
  margin: 0 auto 0 -8px;
  background: transparent;
  color: var(--cete-brand);
  text-decoration: none;
  transition: background var(--cete-fast) ease;
}
.cete_text_action:hover:not(:disabled) { background: var(--cete-hover); }
.cete_text_action:disabled { opacity: 0.45; cursor: not-allowed; }
.cete_text_action svg { transition: transform var(--cete-fast) ease; }
.cete_text_action[aria-expanded=true] svg { transform: rotate(180deg); }
`
