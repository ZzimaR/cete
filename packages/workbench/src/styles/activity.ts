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
  background: var(--cete-tip);
  color: #fff;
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


.cete_side_body { min-height: 0; flex: 1; padding: 6px 18px 20px; overflow: auto; overflow-wrap: anywhere; }
.cete_side_body .cete_activity_bar { border: none; padding: 0; background: none; }
.cete_side_body .cete_activity_bar button { flex: none; border: none; background: transparent; }
.cete_side_body .cete_activity_note { font-size: 12px; color: var(--cete-fg-3); }
.cete_side_body .cete_activity_empty { margin-top: 14vh; gap: 7px; padding: 0; }
.cete_side_body .cete_activity_empty > svg { color: var(--cete-fg-3); margin-bottom: 4px; }
.cete_side_body .cete_activity_empty .cete_hero_title { font-size: 16px; }
.cete_side_body .cete_activity_card { box-shadow: none; padding: 12px 0; background: none; border: none; border-radius: 0; border-bottom: 1px solid var(--cete-line); }
.cete_side_files > div:first-child { display: flex; align-items: center; gap: 9px; font-size: 13px; padding: 7px 0; justify-content: space-between; border-bottom: 1px solid var(--cete-line); margin-bottom: 8px; }
.cete_side_files :is(button, span) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_side_files .cete_text_action { padding: 0; display: flex; gap: 6px; align-items: center; }
.cete_side_files svg { flex: none; }
/* The panel scrolls by itself. */
.cete_side_files > .cete_proj_file_list { max-height: none; }
.cete_side_files p { margin: 18px 0; color: var(--cete-fg-3); font-size: 13px; }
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
