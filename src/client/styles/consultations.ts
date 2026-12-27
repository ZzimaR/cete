export const consultationsStyles = `
.cete_consult_list {
  max-height: 46%;
  overflow-y: auto;
  padding: 10px 16px;
}
.cete_consult {
  max-width: var(--cete-content-width);
  margin: 0 auto;
  border: 1px solid var(--cete-line-strong);
  border-radius: 16px;
  background: var(--cete-surface);
  box-shadow: 0 2px 6px rgba(0,0,0,.04);
  padding: 12px 16px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--cete-fg-2);
  overflow-wrap: anywhere;
  container-type: inline-size;
}
.cete_consult + .cete_consult { margin-top: 8px; }
.cete_consult_head, .cete_consult_actions, .cete_consult_footer, .cete_consult_now {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cete_consult_head strong { color: var(--cete-fg); font-size: 14px; font-weight: 600; }
.cete_consult_time { color: var(--cete-fg-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.cete_consult_goal { margin: 7px 0 11px; font-size: 13px; white-space: pre-wrap; }
.cete_consult_goal[data-expanded='false'], .cete_consult_now > span:last-child {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.cete_consult_now { min-width: 0; color: var(--cete-fg-3); margin-left: 4px; }
.cete_consult .cete_spinner { flex: none; color: var(--cete-accent); }
.cete_consult button:where([type='button']:not(.cete_md_bot_chip)) {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--cete-line-strong);
  border-radius: 10px;
  color: var(--cete-fg);
  background: var(--cete-surface-2);
  box-shadow: 0 1px 2px rgba(0,0,0,.035);
  font: inherit;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--cete-fast), transform var(--cete-fast);
}
.cete_consult button:where([type='button']):focus-visible { outline: 2px solid var(--cete-accent); outline-offset: 2px; }
.cete_consult button:where([type='button']):hover:not(:disabled) { background: color-mix(in srgb, var(--cete-fg) 9%, var(--cete-surface)); }
.cete_consult button:where([type='button']):active:not(:disabled) { transform: scale(.97); }
.cete_consult button:where([type='button']):disabled { opacity: .5; cursor: default; }
.cete_consult_head > button, .cete_consult_actions button:last-child, .cete_consult_footer button:first-of-type { margin-left: auto; }
.cete_consult_actions button[aria-expanded] { margin-left: 0; padding-left: 7px; }
.cete_consult_actions button[aria-expanded='true'] { background: var(--cete-active); box-shadow: none; }
.cete_consult_detail { margin-top: 10px; padding: 2px 2px 0; }
.cete_consult_step {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  align-items: center;
  gap: 9px;
  padding: 4px 0;
  font-size: 13px;
}
.cete_consult_step > span:first-child {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
}
.cete_consult_step[data-status='done'] > span:first-child {
  color: var(--cete-ok);
  background: color-mix(in srgb, var(--cete-ok) 13%, transparent);
}
.cete_consult_step[data-status='error'] { color: var(--cete-err); }
.cete_consult_step[data-status='running'] { color: var(--cete-fg); }
.cete_consult_step code {
  display: inline-block;
  margin-left: 8px;
  vertical-align: middle;
  font: 11px var(--cete-mono);
  color: var(--cete-fg-3);
  background: var(--cete-subtle);
  border-radius: 6px;
  padding: 2px 6px;
  max-width: 100%;
}
.cete_consult_preview {
  margin-top: 8px;
  padding-left: 10px;
  border-left: 2px solid var(--cete-line-strong);
  white-space: pre-wrap;
}
.cete_consult_preview span { color: var(--cete-fg-3); margin-right: 10px; }
.cete_consult form {
  margin-top: 12px;
  background: var(--cete-surface-2);
  border: 1px solid var(--cete-line-strong);
  border-radius: 10px;
  padding: 9px 10px 8px;
}
.cete_consult form:focus-within { border-color: var(--cete-accent-ring); }
.cete_consult textarea {
  display: block;
  width: 100%;
  field-sizing: content;
  min-height: 26px;
  max-height: 90px;
  resize: none;
  border: 0;
  outline: 0;
  background: transparent;
  padding: 1px 2px;
  color: var(--cete-fg);
  font: inherit;
  font-size: 13px;
}
.cete_consult_footer { margin-top: 6px; color: var(--cete-fg-3); }
.cete_consult_footer button[type='button'] { background: var(--cete-surface); }
.cete_consult_footer .cete_spinner { color: inherit; }
.cete_consult [role='status'] { margin-top: 8px; }
@container (max-width: 420px) {
  .cete_consult_time { font-size: 11px; }
  .cete_consult_head { gap: 5px; flex-wrap: wrap; }
  .cete_consult_actions { flex-wrap: wrap; }
  .cete_consult_now { order: 1; width: 100%; }
  .cete_consult_footer { flex-wrap: wrap; }
  .cete_consult_footer > span { font-size: 11px; }
  .cete_consult button { min-height: 32px; }
}
`
