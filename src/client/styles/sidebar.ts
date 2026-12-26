export const sidebarStyles = `
/* ── Sidebar ────────────────────────────────────────────────────────────────── */
.cete_sidebar {
  width: var(--cete-sidebar-w);
  flex: none;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-1, #f7f8fa));
  border-right: 0.5px solid var(--cete-line);
  transition: margin-left 0.2s ease, opacity 0.2s ease, visibility 0.2s;
}
.cete_shell[data-sidebar='false'] .cete_sidebar {
  margin-left: calc(-1 * var(--cete-sidebar-w));
  opacity: 0;
  pointer-events: none;
  visibility: hidden;
}

.cete_sidebar_resize {
  position: absolute; z-index: 4; inset-block: 0; left: calc(var(--cete-sidebar-w) - 2px); width: 8px;
  cursor: col-resize; touch-action: none; user-select: none;
}
.cete_shell[data-sidebar='false'] .cete_sidebar_resize { display: none; }
.cete_shell .cete_sidebar_resize:focus-visible { outline: none; }
.cete_sidebar_resize::after {
  content: ''; position: absolute; inset: 4px auto 4px 1px; width: 2px; border-radius: 2px;
  background: var(--cete-fg-3); opacity: 0; transition: opacity .15s;
}
.cete_sidebar_resize:is(:hover,:active,:focus-visible)::after { opacity: .6; }
.cete_shell:has(.cete_sidebar_resize:active) { cursor: col-resize; user-select: none; }

.cete_brand {
  height: max(52px, var(--dsh-frame-top-clearance, 52px));
  padding: 0 12px 0 max(14px, var(--dsh-frame-leading-clearance, 14px));
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.cete_brand_logo { display: inline-flex; }
.cete_brand_name {
  font-weight: 720;
  font-size: 19px;
  letter-spacing: -0.01em;
}
.cete_create_row {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px;
  padding: 5px 12px 10px;
}
.cete_new_btn, .cete_team_btn {
  min-height: 34px; padding: 5px; gap: 4px;
  display: flex; align-items: center; justify-content: center;
  font: inherit; font-size: 13px; font-weight: 600; line-height: 1.3;
  border-radius: 8px; border: 1px solid var(--cete-line-strong);
  color: var(--cete-fg); background: var(--cete-surface); cursor: pointer;
  transition: background .15s, border-color .15s;
}
.cete_create_row svg { flex: none; }
.cete_team_btn {
  color: var(--cete-accent); background: var(--cete-accent-soft); border-color: transparent;
}
@media (hover:hover) {
  .cete_new_btn:hover { border-color: var(--cete-accent-ring); }
  .cete_team_btn:hover { background: color-mix(in srgb,var(--cete-accent) 91%,var(--cete-on-accent)); }
}

.cete_search {
  margin: 0 12px 8px;
  height: 34px;
  padding: 0 4px 0 9px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--cete-fg-4);
  background: var(--cete-subtle);
  flex: none;
  transition: box-shadow 0.12s ease, background 0.12s ease;
}
.cete_search:focus-within {
  background: var(--dsw-alias-bg-base, #fff);
  box-shadow: inset 0 0 0 1px var(--cete-accent-ring);
}
.cete_search input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 12.5px;
}
.cete_search input::placeholder { color: var(--cete-fg-4); }

.cete_sidebar_scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 9px 12px;
}

.cete_section + .cete_section { margin-top: 10px; }
.cete_section_head {
  height: 34px;
  padding: 0 4px 0 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.cete_section_head .cete_icon_btn { width: 26px; height: 26px; opacity: .7; }
.cete_section:hover .cete_section_head .cete_icon_btn,
.cete_section_head .cete_icon_btn:focus-visible { opacity: 1; }
.cete_section_toggle {
  border: none;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 11.5px;
  font-weight: 550;
  cursor: pointer;
}
.cete_section_toggle:hover { color: var(--cete-fg); }
.cete_section_count {
  font-weight: 450;
  color: var(--cete-fg-4);
  font-variant-numeric: tabular-nums;
}
.cete_section_list { display: flex; flex-direction: column; gap: 1px; }
.cete_section_empty { padding: 6px 10px 4px; font-size: 12px; color: var(--cete-fg-4); }

.cete_item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 9px;
  border-radius: 10px;
  cursor: pointer;
  outline: none;
  transition: background 0.12s ease;
}
@media (hover: hover) {
  .cete_item:hover { background: var(--cete-hover); }
}
.cete_item[data-selected='true'] {
  background: var(--cete-active);

}
.cete_item[data-live='true'] .cete_av { box-shadow: 0 0 0 2px var(--cete-accent-soft); }
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .cete_brand_logo:hover .cete_logo_svg { transform: translateY(-1px) rotate(-5deg); }
  .cete_item .cete_av { transition: transform 160ms ease; }
  .cete_item:hover .cete_av { transform: translateY(-1px); }
}
.cete_item_meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.cete_item_name {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--cete-fg);
  min-width: 0;
}
.cete_item_name > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_item[data-selected='true'] .cete_item_name { font-weight: 650; color: var(--cete-fg); }
.cete_agent_mark {
  display: inline-flex;
  flex: none;
  color: var(--cete-fg-4);
}
.cete_item[data-selected='true'] .cete_agent_mark { color: var(--cete-fg-3); }
.cete_item_sub {
  font-size: 11.5px;
  color: var(--cete-fg-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_item_sub[data-live='true'] { color: var(--cete-accent); }
.cete_item_tail {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 26px;
  height: 24px;
  position: relative;
}
.cete_item_time { font-size: 11px; color: var(--cete-fg-4); font-variant-numeric: tabular-nums; }
.cete_unread {
  width: 8px;
  height: 8px;
  margin-right: 6px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--cete-accent);
  flex: none;
}
.cete_item_edit {
  position: absolute;
  right: -2px;
  top: -2px;
  width: 26px;
  height: 26px;
  opacity: 0;
}
@media (hover: hover) {
  .cete_item:hover .cete_item_time,
  .cete_item:hover .cete_unread { opacity: 0; }
  .cete_item:hover .cete_item_edit { opacity: 1; }
}
.cete_item_edit:focus-visible { opacity: 1; }

.cete_sidebar_foot {
  flex: none;
  min-height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  position: relative;
  padding: 8px 12px;
}
.cete_viewer_wrap { flex: 1; min-width: 0; }
.cete_viewer {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex: 1;
  color: var(--cete-fg);
  background: none;
  border: none;
  padding: 4px;
  border-radius: 8px;
  font: inherit;
  text-align: start;
}
button.cete_viewer { cursor: pointer; width: 100%; }
button.cete_viewer:hover { background: var(--cete-hover); }
.cete_viewer_avatar {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: 50%;
  overflow: hidden;
  background: var(--cete-active);
  color: var(--cete-accent);
  font-weight: 600;
}
.cete_viewer_avatar img { width: 100%; height: 100%; object-fit: cover; }
.cete_viewer bdi { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 13px; font-weight: 550; }
.cete_viewer > svg { color: var(--cete-fg-3); flex: none; }
.cete_viewer[aria-expanded=true] > svg { transform: rotate(180deg); }
.cete_viewer_options {
  position: absolute;
  inset: auto 12px calc(100% - 4px);
  z-index: 12;
  padding: 6px;
  border-radius: 12px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  box-shadow: var(--cete-picker-shadow);
  animation: cete_fade .13s ease;
}
.cete_viewer_options small { display: block; padding: 6px 10px; color: var(--cete-fg-3); }
.cete_viewer_options button, .cete_viewer_options form {
  display: flex;
  align-items: center;
  gap: 10px;
}
.cete_viewer_options button {
  padding: 9px 10px;
  color: var(--cete-fg);
  background: none;
  border: 0;
  border-radius: 7px;
  cursor: pointer;
  font-size: 13px;
}
.cete_viewer_options > button { width: 100%; }
.cete_viewer_options button:hover { background: var(--cete-hover); }
.cete_viewer_options input { min-width: 0; }
.cete_viewer_options form { gap: 4px; }
.cete_foot_actions {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.cete_foot_settings_btn {
  height: 36px;
  padding: 0 9px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
@media (prefers-reduced-motion: no-preference) {
  .cete_viewer > svg, .cete_viewer_avatar, .cete_foot_settings_btn svg { transition: transform .24s ease; }
  .cete_foot_settings_btn:is(:hover,:focus-visible) svg { transform: rotate(32deg); }
  .cete_viewer:is(:hover,:focus-visible) .cete_viewer_avatar { transform: translateY(-1px) scale(1.04); }
  .cete_tracking::before {
    content: ""; position: absolute; pointer-events: none; z-index: -1;
    inset: 0 6px auto; height: var(--row-height, 0px); transform: translateY(var(--row-top, 0px));
    background: var(--cete-accent-soft); border-radius: 8px; opacity: 0;
    transition: opacity .12s;
  }
  .cete_tracking:has(> button:enabled:is(:hover,:focus-visible))::before {
    opacity: 1;
    transition: opacity .12s, transform .18s cubic-bezier(.2,.8,.25,1), height .18s ease;
  }
  .cete_shell .cete_tracking > button:enabled:is(:hover,:focus-visible) { background: transparent; }
}
@media (hover: hover) {
  .cete_foot_settings_btn:hover {
    background: var(--cete-hover);
    color: var(--cete-fg);
  }
}
.cete_foot_settings_btn:focus-visible,
.cete_activity_open_btn:focus-visible,
.cete_segment_opt:focus-visible {
  outline: 2px solid var(--cete-accent-ring);
  outline-offset: 1px;
}
`
