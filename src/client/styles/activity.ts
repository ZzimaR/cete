export const activityStyles = `
/* ── Unified Styled Floating Tooltip ── */
.cete_tooltip {
  position: fixed;
  inset: auto;
  margin: 0;
  pointer-events: none;
  max-width: 260px;
  padding: 5px 10px;
  border-radius: 10px;
  background: light-dark(#20201f, #353532);
  color: #f6f5f0;
  border: 1px solid light-dark(rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.14));
  box-shadow: 0 8px 24px -6px rgba(0, 0, 0, 0.32), 0 2px 6px rgba(0, 0, 0, 0.14);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.45;
  white-space: pre-line;
  overflow-wrap: anywhere;
  animation: cete-tip-in var(--cete-fast) var(--cete-ease) both;
}
.cete_tooltip[data-side='bottom'] {
  animation-name: cete-tip-in-down;
}
@keyframes cete-tip-in {
  from { opacity: 0; transform: translateY(3px) scale(0.97); }
  to { opacity: 1; transform: none; }
}
@keyframes cete-tip-in-down {
  from { opacity: 0; transform: translateY(-3px) scale(0.97); }
  to { opacity: 1; transform: none; }
}

.cete_tab_count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--cete-subtle);
  color: var(--cete-fg-3);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.cete_conversation_panel {
  position: relative; width: min(var(--cete-right-panel-w, clamp(302px, 36cqw, 460px)), 100%); display: flex; flex-direction: column;
  flex-shrink: 0; min-height: 0; background: var(--cete-canvas); border-left: 1px solid var(--cete-line);
  animation: cete_panel_in var(--cete-move) ease-out both;
}
.cete_right_resize {
  position: absolute;
  z-index: 6;
  inset-block: 0;
  left: -4px;
  width: 8px;
  cursor: col-resize;
  touch-action: none;
  user-select: none;
}
.cete_shell .cete_right_resize:focus-visible { outline: none; }
.cete_right_resize::after {
  content: '';
  position: absolute;
  inset: 4px auto 4px 3px;
  width: 2px;
  border-radius: 999px;
  background: var(--cete-brand, var(--cete-fg-3));
  opacity: 0;
  transition: opacity var(--cete-fast);
}
.cete_right_resize:is(:hover, :active, :focus-visible)::after { opacity: .65; }
.cete_shell:has(.cete_right_resize:active) { cursor: col-resize; user-select: none; }
.cete_side_head { display: flex; gap: 13px; align-items: center; padding: 0 12px 0 20px; height: 44px; border-bottom: 1px solid var(--cete-line); }
.cete_side_head button[aria-pressed] {
  position: relative; cursor: pointer; padding: 11px 2px; color: var(--cete-fg-3); font: inherit; font-size: 13px; background: none; border: none;
}
.cete_side_head button[aria-pressed=true] { color: var(--cete-fg); font-weight: 620; }
.cete_side_head button[aria-pressed=true]::after {
  content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 999px; background: var(--cete-accent);
}
.cete_side_head button:last-child { margin-left: auto; }
.cete_side_body { min-height: 0; flex: 1; padding: 6px 18px 20px; overflow: auto; overflow-wrap: anywhere; }
.cete_side_body .cete_activity_bar { border: none; padding: 0; background: none; }
.cete_side_body .cete_activity_bar button { flex: none; border: none; background: transparent; }
.cete_side_body .cete_activity_note { font-size: 12px; color: var(--cete-fg-3); }
.cete_side_body .cete_activity_empty { margin-top: 14vh; gap: 7px; padding: 0; }
.cete_side_body .cete_activity_empty > svg { color: var(--cete-fg-3); margin-bottom: 4px; }
.cete_side_body .cete_activity_empty .cete_hero_title { font-size: 16px; }
.cete_side_body .cete_activity_card { box-shadow: none; padding: 12px 0; background: none; border: none; border-radius: 0; border-bottom: 1px solid var(--cete-line); }
.cete_side_files > div { display: flex; align-items: center; gap: 9px; font-size: 13px; padding: 7px 0; }
.cete_side_files > div:first-child { justify-content: space-between; border-bottom: 1px solid var(--cete-line); margin-bottom: 8px; }
.cete_side_files :is(button, span) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_side_files .cete_text_action { padding: 0; display: flex; gap: 6px; align-items: center; }
.cete_side_files svg { flex: none; }
.cete_side_files p { margin: 18px 0; color: var(--cete-fg-3); font-size: 13px; }
@container conversation (max-width: 770px) {
  .cete_conversation_panel { position: absolute; z-index: 10; inset: 0 0 0 auto; width: min(100%, 365px); box-shadow: -9px 0 24px #1918150c; }
  .cete_conversation_panel .cete_right_resize { display: none; }
}
.cete_activity_wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.cete_activity_bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 0.5px solid var(--cete-line);
  background: var(--cete-subtle);
}
.cete_activity_note {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--cete-fg-2);
}
.cete_activity_list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.cete_activity_card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px 15px;
  border-radius: 16px;
  border: 0.5px solid var(--cete-line);
  background: var(--cete-surface);
  transition: border-color var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_activity_card:hover {
    border-color: var(--cete-line-strong);
  }
}
.cete_activity_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.cete_activity_room {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex-wrap: wrap;
}
.cete_activity_room_name {
  font-size: 13px;
  font-weight: 600;
  color: var(--cete-fg);
}
.cete_activity_open_btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 0.5px solid var(--cete-line-strong);
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease, border-color var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_activity_open_btn:hover {
    background: var(--cete-accent-soft);
    border-color: var(--cete-accent-ring);
    color: var(--cete-accent);
  }
}
.cete_activity_body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.cete_activity_meta {
  font-size: 11px;
  color: var(--cete-fg-4);
  font-variant-numeric: tabular-nums;
}
.cete_activity_more {
  text-align: center;
  padding: 6px 10px;
  font-size: 12px;
  color: var(--cete-fg-3);
}
.cete_activity_empty {
  margin-top: max(24px, 5vh);
}
`
