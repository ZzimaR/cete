export const activityStyles = `
/* ── Full-Screen Settings Surface & Bot Thread Tabs / Team Activity ─────────── */
.cete_settings_backdrop {
  position: absolute;
  inset: 0;
  z-index: 60;
  padding: 0;
  background: var(--cete-canvas);
  display: flex;
}
.cete_settings_modal {
  width: 100%;
  max-width: none;
  height: 100%;
  max-height: none;
  border-radius: 0;
  border: none;
  box-shadow: none;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  animation: cete_fade 0.14s ease-out both;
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
  width: 236px;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 12px 16px;
  border-right: 1px solid var(--cete-line);
  background: var(--cete-rail);
}
.cete_cfg_nav_top {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: max(0px, calc(var(--dsh-frame-top-clearance, 0px) - 12px));
}
.cete_cfg_back_btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 10px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 13px;
  font-weight: 550;
  cursor: pointer;
  align-self: flex-start;
  transition: background 0.12s ease, color 0.12s ease;
}
.cete_cfg_back_btn:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_cfg_nav_title {
  font-size: 12px;
  font-weight: 600;
  color: var(--cete-fg-3);
  padding: 2px 10px 4px;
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
  gap: 10px;
  width: 100%;
  padding: 8px 12px;
  border-radius: 10px;
  border: none;
  background: transparent;
  color: var(--cete-fg);
  font-size: 13.5px;
  font-weight: 450;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease, box-shadow 0.14s ease;
}
.cete_cfg_nav_item > svg {
  color: var(--cete-fg-2);
  transition: color 0.12s ease;
}
.cete_cfg_nav_item:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_cfg_nav_item[data-active='true'] {
  background: var(--cete-session-selected);
  color: var(--cete-fg);
  font-weight: 600;
  box-shadow: 0 1px 2px light-dark(#1918150d, #00000033), 0 0 0 0.5px var(--cete-line);
}
.cete_cfg_nav_item[data-active='true'] > svg {
  color: var(--cete-fg);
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
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  box-sizing: border-box;
  width: 100%;
  min-height: 68px;
  padding: 16px 32px 14px;
  border-bottom: 1px solid var(--cete-line);
  flex: none;
}
:root[data-cete-desktop='true']:not([data-cete-mac='true']) .cete_settings_modal .cete_cfg_main_head {
  padding-right: 152px;
}
.cete_cfg_main_head_left {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.cete_cfg_inline_back {
  align-self: flex-start;
  height: 26px;
  padding: 0 8px 0 4px;
  margin-left: -4px;
  margin-bottom: 2px;
  font-size: 12.5px;
  color: var(--cete-fg-3);
}
.cete_cfg_inline_back:hover { color: var(--cete-fg); }
.cete_cfg_main_title {
  font-size: 19px;
  font-weight: 650;
  line-height: 1.3;
}
.cete_cfg_main_sub {
  font-size: 12.5px;
  color: var(--cete-fg-3);
  margin-top: 2px;
}
.cete_cfg_main_body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 32px 36px;
  scrollbar-gutter: stable;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.cete_cfg_main_body:not([data-wide-tool='true']) > * {
  width: 100%;
  max-width: 760px;
}
.cete_cfg_inline_tool {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  width: 100%;
  max-width: 980px;
}
.cete_cfg_inline_tool .cete_usage {
  height: auto;
  min-width: 0;
  max-width: 100%;
  overflow: visible;
}
.cete_cfg_inline_tool .cete_usage_head { display: none; }
.cete_cfg_inline_tool .cete_usage_scroll { padding: 0; min-width: 0; max-width: 100%; overflow: visible; }
.cete_cfg_inline_tool .cete_scroll { padding: 0; overflow: visible; }
.cete_cfg_inline_tool .cete_guide { margin: 0; max-width: 820px; }
.cete_cfg_inline_tool .cete_guide > header { display: none; }

/* ── Unified Styled Floating Tooltip ── */
.cete_tooltip {
  position: fixed;
  z-index: 12000;
  pointer-events: none;
  max-width: 260px;
  padding: 5px 10px;
  border-radius: 8px;
  background: light-dark(#20201f, #353532);
  color: #f6f5f0;
  border: 1px solid light-dark(rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.14));
  box-shadow: 0 8px 24px -6px rgba(0, 0, 0, 0.32), 0 2px 6px rgba(0, 0, 0, 0.14);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.45;
  white-space: pre-line;
  overflow-wrap: anywhere;
  animation: cete-tip-in 0.12s cubic-bezier(0.2, 0.8, 0.2, 1) both;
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
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.cete_conversation_panel {
  position: relative; width: min(var(--cete-right-panel-w, clamp(302px, 36cqw, 460px)), 100%); display: flex; flex-direction: column;
  flex-shrink: 0; min-height: 0; background: var(--cete-canvas); border-left: 1px solid var(--cete-line);
  animation: cete_panel_in .18s ease-out both;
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
  border-radius: 2px;
  background: var(--cete-brand, var(--cete-fg-3));
  opacity: 0;
  transition: opacity .15s;
}
.cete_right_resize:is(:hover, :active, :focus-visible)::after { opacity: .65; }
.cete_shell:has(.cete_right_resize:active) { cursor: col-resize; user-select: none; }
.cete_side_head { display: flex; gap: 13px; align-items: center; padding: 0 12px 0 20px; height: 44px; border-bottom: 1px solid var(--cete-line); }
.cete_side_head button[aria-pressed] {
  position: relative; cursor: pointer; padding: 11px 2px; color: var(--cete-fg-3); font: inherit; font-size: 13px; background: none; border: none;
}
.cete_side_head button[aria-pressed=true] { color: var(--cete-fg); font-weight: 620; }
.cete_side_head button[aria-pressed=true]::after {
  content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 2px; background: var(--cete-accent);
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
  background: light-dark(#868581,#74736f);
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
