export const activityStyles = `
/* ── Settings modal & Bot Thread Tabs / Team Activity ───────────────────────── */
.cete_settings_modal {
  width: min(960px, calc(100vw - 40px));
  max-width: calc(100vw - 40px);
  height: min(720px, calc(100vh - 56px));
  max-height: calc(100vh - 40px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
}
.cete_cfg_shell {
  display: flex;
  flex: 1;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.cete_cfg_nav {
  width: 204px;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 18px 12px 14px;
  border-right: 1px solid var(--cete-line);
  background: var(--cete-subtle);
}
.cete_cfg_nav_title {
  font-size: 12px;
  font-weight: 600;
  color: var(--cete-fg-3);
  padding: 2px 10px 8px;
  letter-spacing: 0.02em;
}
.cete_cfg_nav_list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cete_cfg_nav_item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--cete-fg-3);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.cete_cfg_nav_item:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_cfg_nav_item[data-active='true'] {
  color: var(--cete-fg);
  font-weight: 650;
}
.cete_cfg_nav_item .cete_nav_check {
  color: var(--cete-accent);
  margin-inline-start: auto;
  display: inline-flex;
}
.cete_cfg_nav_item:focus-visible {
  outline: 2px solid var(--cete-accent);
  outline-offset: 2px;
}
.cete_cfg_nav_foot {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--cete-line);
}
.cete_cfg_main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.cete_cfg_main_head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  box-sizing: border-box;
  min-height: 84px;
  padding: 20px 24px 14px;
  flex: none;
}
.cete_cfg_main_title {
  font-size: 18px;
  font-weight: 600;
  line-height: 1.3;
}
.cete_cfg_main_sub {
  font-size: 12.5px;
  color: var(--cete-fg-3);
  margin-top: 3px;
}
.cete_cfg_main_body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 24px 24px;
  scrollbar-gutter: stable;
  display: flex;
  flex-direction: column;
  gap: 14px;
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
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.cete_conversation_panel {
  position: relative; width: clamp(302px, 36cqw, 460px); display: flex; flex-direction: column;
  min-height: 0; background: var(--cete-canvas); border-left: 1px solid var(--cete-line);
  animation: cete_panel_in .18s ease-out both;
}
.cete_side_head { display: flex; gap: 13px; align-items: center; padding: 11px 12px 9px 20px; }
.cete_side_head button[aria-pressed] {
  cursor: pointer; padding: 5px 0; color: var(--cete-fg-3); font: inherit; font-size: 13px; background: none; border: none;
}
.cete_side_head button[aria-pressed=true] { color: var(--cete-fg); font-weight: 620; }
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
  .cete_conversation_panel { position: absolute; z-index: 10; inset: 0 0 0 auto; width: min(100%, 365px); box-shadow: -9px 0 24px #102b280c; }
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
  border-radius: 12px;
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
  border-radius: 14px;
  border: 0.5px solid var(--cete-line);
  background: var(--cete-surface);
  transition: border-color 0.14s ease;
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
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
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
.cete_cfg_save {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px clamp(16px, 3vw, 24px);
  border-top: 1px solid var(--cete-line);
  color: var(--cete-fg-3);
  font-size: 13px;
}
.cete_cfg_save button { flex: none; }

.cete_cfg_shell { background: var(--cete-canvas); color: var(--cete-fg); }
.cete_cfg_shell .cete_cfg_nav { background: var(--cete-rail); }
.cete_cfg_main_body > .cete_cfg_card { padding: 4px 0 16px; background: transparent; border: 0; border-radius: 0; }
.cete_cfg_main_body > .cete_cfg_card + .cete_cfg_card { padding-top: 18px; border-top: 1px solid var(--cete-line); }
.cete_cfg_main_body .cete_card_title { font-size: 14px; font-weight: 620; }
.cete_cfg_main_body .cete_card_title:not(:first-child) { margin-top: 6px; border-top: 1px solid var(--cete-line); padding-top: 18px; }
.cete_cfg_main_body .cete_member_row { justify-content: space-between; gap: 16px; padding: 0; }
.cete_cfg_main_body .cete_member_row input[type=checkbox] {
  order: 1;
  flex: none;
  appearance: none;
  background: light-dark(#838781,#747570);
  border: none;
  border-radius: 20px;
  width: 34px;
  height: 20px;
  margin: 0;
  cursor: pointer;
  transition: background-color .16s;
}
.cete_cfg_main_body .cete_member_row input[type=checkbox]::before {
  content: '';
  display: block;
  border-radius: 50%;
  margin: 3px;
  width: 14px;
  height: 14px;
  background: white;
  transition: transform .16s;
}
.cete_cfg_main_body .cete_member_row input:checked { background: var(--cete-accent); }
.cete_cfg_main_body .cete_member_row input:checked::before { transform: translateX(14px); background: var(--cete-on-accent); }
@media (forced-colors: active) {
  .cete_cfg_main_body .cete_member_row input[type=checkbox] { appearance: auto; }
  .cete_cfg_main_body .cete_member_row input[type=checkbox]::before { display: none; }
}
`
