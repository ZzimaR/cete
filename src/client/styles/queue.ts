export const queueStyles = `
.cete_waiting {
  font-size: 12px;
  padding: 6px 10px;
  color: var(--cete-fg-2);
  overflow-wrap: anywhere;
}
.cete_queue_bar {
  max-height: min(18vh, 152px);
  overflow-y: auto;
  margin: 0 auto 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_queue_item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 4px 5px 4px 12px;
  border-radius: 12px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  font-size: 13px;
  animation: cete_in 0.18s ease-out both;
}
.cete_queue_lead {
  display: grid;
  flex: none;
  place-items: center;
  color: var(--cete-fg-3);
}
.cete_queue_text {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--cete-fg-2);
}
.cete_queue_input {
  flex: 1;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--cete-accent-ring);
  background: var(--cete-surface);
  color: var(--cete-fg);
  font-size: 13px;
  outline: none;
}
.cete_queue_actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}
.cete_queue_action_btn {
  position: relative;
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--cete-fg-3);
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.cete_queue_action_btn[data-tooltip]::after {
  content: attr(data-tooltip);
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%) translateY(2px);
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-3, #1f2430);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
  color: var(--dsw-alias-label-primary, #f3f4f6);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.28);
  transition: opacity 0.14s ease 0.12s, transform 0.14s ease 0.12s;
  z-index: 30;
}
.cete_queue_action_btn[data-tooltip]:hover:not(:disabled)::after,
.cete_queue_action_btn[data-tooltip]:focus-visible::after {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}
.cete_queue_action_btn:hover:not(:disabled) {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_queue_action_btn:disabled {
  cursor: default;
  opacity: 0.45;
}
.cete_dm_sub {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 0.5px dashed var(--cete-line);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_dm_sub_label {
  font-size: 11px;
  font-weight: 600;
  color: var(--cete-fg-3);
}
.cete_err_actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  flex-wrap: wrap;
}
.cete_err_action_btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, currentColor 28%, transparent);
  background: transparent;
  color: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s ease;
}
.cete_err_action_btn:hover:not(:disabled) {
  background: color-mix(in srgb, currentColor 12%, transparent);
}
.cete_err_action_btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.cete_butler_grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  width: 100%;
  max-width: 640px;
  margin-top: 8px;
}
.cete_butler_card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  color: var(--cete-fg);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, transform 0.12s ease;
}
.cete_butler_card:hover:not(:disabled) {
  border-color: var(--cete-accent-ring);
  background: var(--cete-hover);
  transform: translateY(-1px);
}
.cete_butler_card_title {
  font-size: 13px;
  font-weight: 600;
}
.cete_butler_card_desc {
  font-size: 12px;
  color: var(--cete-fg-3);
  line-height: 1.45;
}
.cete_compact_bar {
  margin: 12px 0;
  border-radius: 12px;
  border: 1px dashed var(--cete-line-strong);
  background: color-mix(in srgb, var(--cete-surface) 75%, transparent);
  overflow: hidden;
}
.cete_compact_head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}
.cete_compact_head:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_compact_toggle {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--cete-accent);
}
.cete_compact_body {
  padding: 0 14px 12px;
  border-top: 0.5px solid var(--cete-line);
  font-size: 12.5px;
  color: var(--cete-fg-2);
}
.cete_segment_4 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  width: 100%;
}
.cete_segment_4 .cete_segment_opt { height: auto; min-height: 32px; justify-content: center; padding: 3px 6px; }
@media (max-width: 560px) {
  .cete_segment_4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.cete_workspace_actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.cete_workspace_actions .cete_input { flex: 1; min-width: 120px; }
.cete_history_excerpt { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
.cete_relay_handoff { animation: cete_handoff 240ms ease-out both; }
@keyframes cete_handoff {
  from { opacity: 0.35; transform: translateX(8px); }
  to { opacity: 1; transform: translateX(0); }
}
@media (prefers-reduced-motion: reduce) {
  .cete_relay_handoff { animation: none; }
  .cete_shell * { scroll-behavior: auto !important; }
}

@media (prefers-reduced-motion: reduce) {
  .cete_shell *,
  .cete_backdrop * {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}
`
