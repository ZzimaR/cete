export const controlsStyles = `
/* ── Buttons, inputs & badges (shared with modal / config page) ────────────── */
.cete_btn {
  height: 34px;
  padding: 0 14px;
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  background: var(--dsw-alias-button-elevated-fill, transparent);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: background var(--cete-fast) ease, border-color var(--cete-fast) ease, opacity var(--cete-fast) ease, scale var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_btn:hover:not(:disabled, .cete_btn_primary) { background: var(--dsw-alias-interactive-bg-hover); }
}
.cete_btn:disabled { opacity: 0.45; cursor: not-allowed; }
.cete_btn_primary {
  background: var(--cete-accent);
  border-color: transparent;
  color: var(--cete-on-accent);
  font-weight: 650;
}
@media (hover: hover) {
  .cete_btn_primary:hover:not(:disabled) { background: color-mix(in srgb, var(--cete-accent) 86%, var(--cete-on-accent)); }
}
.cete_btn_danger {
  color: var(--cete-err);
  border-color: color-mix(in srgb, var(--cete-err) 30%, transparent);
}
@media (hover: hover) {
  .cete_btn_danger:hover:not(:disabled) { background: color-mix(in srgb, var(--cete-err) 8%, transparent); }
}
.cete_btn_ghost { border-color: transparent; background: transparent; }


.cete_dot_pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--cete-accent);
  display: inline-block;
  animation: cete_pulse 1.2s ease-in-out infinite;
}
@keyframes cete_pulse {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.1); }
}

.cete_input,
.cete_textarea {
  width: 100%;
  box-sizing: border-box;
  border-radius: 10px;
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  outline: none;
  transition: border-color var(--cete-fast) ease, box-shadow var(--cete-fast) ease;
}
.cete_input { height: 34px; padding: 0 10px; }
.cete_textarea { min-height: 96px; padding: 9px 10px; line-height: 1.55; resize: vertical; }
.cete_input:focus,
.cete_textarea:focus {
  border-color: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 55%, var(--cete-line-strong));
  box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 14%, transparent);
}
.cete_input::placeholder,
.cete_textarea::placeholder { color: var(--dsw-alias-label-caption); }
select.cete_input { padding-right: 28px; }
:is(.cete_shell, .cete_cfg_shell) :is(input.cete_input,textarea.cete_input,.cete_textarea):focus {
  border-color: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 55%, var(--cete-line-strong));
  box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 14%, transparent);
  outline: none;
}

.cete_field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cete_label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.cete_label_icon { display: inline-flex; align-items: center; gap: 5px; }
.cete_hint { font-size: 13px; color: var(--cete-fg-3); line-height: 1.6; }
.cete_field_grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
.cete_member_row { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }

.cete_btn_sm { height: 27px; padding: 0 10px; border-radius: 6px; font-size: 12px; font-weight: 500; }
`
