export const controlsStyles = `
/* ── Buttons, inputs & badges (shared with modal / config page) ────────────── */
.cete_btn {
  height: 34px;
  padding: 0 12px;
  border-radius: 6px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--dsw-alias-button-elevated-fill, transparent);
  color: var(--dsw-alias-label-primary, inherit);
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
  .cete_btn:hover:not(:disabled, .cete_btn_primary) { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06)); }
}
.cete_btn:disabled { opacity: 0.45; cursor: not-allowed; }
.cete_btn_primary {
  background: var(--cete-accent);
  border-color: transparent;
  color: var(--cete-on-accent, #fff);
  font-weight: 650;
}
@media (hover: hover) {
  .cete_btn_primary:hover:not(:disabled) { background: color-mix(in srgb, var(--cete-accent) 86%, var(--cete-on-accent)); }
}
.cete_btn_danger {
  color: var(--dsw-alias-state-error-primary, #dc2626);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 30%, transparent);
}
@media (hover: hover) {
  .cete_btn_danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger, rgba(239, 68, 68, 0.08)); }
}
.cete_btn_ghost { border-color: transparent; background: transparent; }

.cete_badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  background: var(--dsw-alias-markdown-tag, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-secondary, #4b5563);
  white-space: nowrap;
  flex: none;
}
.cete_badge[data-tone='agent'] { background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #3757ab) 14%, transparent); color: var(--dsw-alias-state-success-primary, #3757ab); }
.cete_badge[data-tone='room'] { background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 14%, transparent); color: var(--dsw-alias-state-done-primary, #7c3aed); }
.cete_badge[data-tone='model'] { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 12%, transparent); color: var(--dsw-alias-state-business-primary, #4176e6); }
.cete_badge[data-tone='error'] { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 12%, transparent); color: var(--dsw-alias-state-error-primary, #dc2626); }

.cete_dot_pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--dsw-alias-state-business-primary, #4176e6);
  display: inline-block;
  animation: cete_pulse 1.2s ease-in-out infinite;
}
@keyframes cete_pulse {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.1); }
}

.cete_topbar_sub { font-size: 12px; color: var(--dsw-alias-label-tertiary, #6b7280); }

.cete_input,
.cete_textarea {
  width: 100%;
  box-sizing: border-box;
  border-radius: 10px;
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface);
  color: var(--dsw-alias-label-primary, inherit);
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
.cete_textarea::placeholder { color: var(--dsw-alias-label-caption, #9ca3af); }
select.cete_input { padding-right: 28px; }
:is(.cete_shell, .cete_cfg_shell) :is(input.cete_input,textarea.cete_input,.cete_textarea):focus {
  border-color: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 55%, var(--cete-line-strong));
  box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 14%, transparent);
  outline: none;
}

.cete_field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cete_label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary, #4b5563); }
.cete_label_icon { display: inline-flex; align-items: center; gap: 5px; }
.cete_hint { font-size: 13px; color: var(--cete-fg-3, var(--dsw-alias-label-secondary, #616b7b)); line-height: 1.6; }
.cete_field_grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
.cete_member_row { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }

/* Model dropdown value/tag/dot helpers (base .cete_select* rules live in styles/select.ts) */
.cete_select_val {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  overflow: hidden;
}
.cete_select_name {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_select_tag {
  flex: none;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #000) 5.5%, transparent);
  color: var(--dsw-alias-label-tertiary, #6b7280);
  white-space: nowrap;
}
.cete_select_dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
  background: var(--dsw-alias-label-caption, #9ca3af);
}
.cete_select_dot[data-ok='true'] {
  background: var(--dsw-alias-state-success-primary, #3757ab);
  box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--dsw-alias-state-success-primary, #3757ab) 18%, transparent);
}
.cete_select_chev {
  flex: none;
  display: inline-flex;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  transition: transform var(--cete-fast) ease;
}
.cete_select[data-open='true'] .cete_select_chev { transform: rotate(180deg); color: var(--dsw-alias-label-primary, inherit); }
.cete_select_sep {
  height: 0.5px;
  margin: 3px 6px;
  background: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  flex: none;
}
.cete_select_opt {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--cete-fast) ease;
}
.cete_select_opt[data-focused='true'] {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05));
}
.cete_select_opt[data-active='true'] {
  background: color-mix(in srgb, var(--cete-accent) 10%, transparent);
}
.cete_select_opt[data-unavailable='true'] { opacity: 0.65; }
.cete_select_opt_main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cete_select_opt_row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.cete_select_opt_title {
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_select_opt[data-active='true'] .cete_select_opt_title {
  color: var(--cete-accent);
  font-weight: 600;
}
.cete_select_opt_sub {
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_select_pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--cete-accent) 11%, transparent);
  color: var(--cete-accent);
}
.cete_select_warn {
  flex: none;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 10%, transparent);
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.cete_select_check {
  flex: none;
  display: inline-flex;
  color: var(--cete-accent);
}
`
