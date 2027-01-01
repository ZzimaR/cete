export const sidebarStyles = `
/* ── Sidebar ────────────────────────────────────────────────────────────────── */
/* Every row has the same two columns: a mark centered in the lead, then text. Center a mark of width W
   with margin-inline: calc((var(--cete-row-lead) - W) / 2). A heading starts where the marks below it do, so it
   reads as one level up. test/ui/sidebar.mjs in the desktop app measures the result. */
.cete_sidebar {
  --cete-row-h: 34px;
  --cete-row-x: 16px;
  --cete-row-pad: 8px;
  --cete-row-lead: 26px;
  --cete-row-gap: 8px;
  width: calc(var(--cete-sidebar-w) + var(--cete-rail-w, 0px));
  flex: none;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--cete-rail);
  border-right: 0.5px solid var(--cete-line);
  transition: margin-left var(--cete-move) ease, opacity var(--cete-move) ease, visibility var(--cete-move);
}
.cete_shell[data-sidebar='false'] .cete_sidebar {
  margin-left: calc(-1 * (var(--cete-sidebar-w) + var(--cete-rail-w, 0px)));
  opacity: 0;
  pointer-events: none;
  visibility: hidden;
}

.cete_sidebar_resize {
  position: absolute; z-index: 4; inset-block: 0; left: calc(var(--cete-sidebar-w) + var(--cete-rail-w, 0px) - 2px); width: 8px;
  cursor: col-resize; touch-action: none; user-select: none;
}
.cete_shell[data-sidebar='false'] .cete_sidebar_resize { display: none; }
.cete_shell .cete_sidebar_resize:focus-visible { outline: none; }
.cete_sidebar_resize::after {
  content: ''; position: absolute; inset: 4px auto 4px 1px; width: 2px; border-radius: 999px;
  background: var(--cete-fg-3); opacity: 0; transition: opacity var(--cete-fast);
}
.cete_sidebar_resize:is(:hover,:active,:focus-visible)::after { opacity: .6; }
.cete_shell:has(.cete_sidebar_resize:active) { cursor: col-resize; user-select: none; }

/* Keep the window controls in place when the sidebar opens or closes. */
.cete_sidebar_top {
  height: 52px;
  padding: 0 var(--cete-row-x) 0 max(24px, var(--cete-frame-leading, 24px));
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
}
.cete_sidebar_top > strong { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 600; }
.cete_sidebar_top > div { display: inline-flex; flex: 1; align-items: center; justify-content: flex-end; margin-inline-start: 6px; }
.cete_sidebar_top .cete_sidebar_collapse_btn:first-child { margin-inline-end: auto; }
.cete_sidebar_top .cete_icon_btn { height: 26px; width: 26px; }
.cete_sidebar_top .cete_icon_btn:not(:hover,:focus-visible,[aria-expanded=true],[data-filtered=true]) { color: var(--cete-fg-3); }
:root[data-cete-mac=true] .cete_sidebar_top > strong { display: none; }
@media (hover: hover) {
  .cete_sidebar_top:not(:hover,:focus-within) .cete_icon_btn:not(.cete_sidebar_collapse_btn,.cete_list_trigger) { opacity: 0; }
}

.cete_sidebar_scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 9px 12px;
}

.cete_section + .cete_section { margin-top: 8px; }
.cete_section_head {
  height: 32px;
  padding: 0 4px 0 var(--cete-row-pad);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.cete_section_acts {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.cete_pin_mark {
  display: inline-flex;
  flex: none;
  margin-right: 6px;
  color: var(--cete-brand, var(--cete-accent));
  opacity: 0.72;
}
.cete_section_head .cete_icon_btn { width: 26px; height: 26px; opacity: .7; }
.cete_section:hover .cete_section_head .cete_icon_btn,
.cete_section_head .cete_icon_btn:focus-visible { opacity: 1; }
.cete_section_toggle {
  min-width: 0;
  border: none;
  background: transparent;
  padding: 0;
  min-height: 24px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
:is(.cete_section_toggle, .cete_recent_head) > svg { flex: none; }
.cete_section_toggle > span:first-of-type { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_section_toggle:hover { color: var(--cete-fg); }
.cete_section_count {
  font-weight: 450;
  color: var(--cete-fg-4);
  font-variant-numeric: tabular-nums;
}
.cete_section_list { display: flex; flex-direction: column; gap: 1px; }
.cete_section_empty { padding: 6px 10px 4px var(--cete-row-pad); font-size: 12px; color: var(--cete-fg-4); }

.cete_item {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--cete-row-gap);
  min-height: var(--cete-row-h);
  padding: 3px var(--cete-row-pad);
  border-radius: 8px;
  cursor: pointer;
  outline: none;
  transition: background var(--cete-fast) ease;
}
.cete_item:has(.cete_item_sub) { padding-block: 5px; }
@media (hover: hover) {
  .cete_item:hover { background: var(--cete-hover); }
}
.cete_item[data-selected='true'] { background: var(--cete-selected-rail); }
.cete_item_meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.cete_item_name {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 14px;
  font-weight: 450;
  line-height: 1.25;
  color: var(--cete-fg);
  min-width: 0;
}
.cete_item_name > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_agent_mark {
  display: inline-flex;
  flex: none;
  color: var(--cete-fg-4);
}
.cete_item[data-selected='true'] .cete_agent_mark { color: var(--cete-fg-3); }
.cete_item_sub {
  font-size: 12px;
  color: var(--cete-fg-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_item_sub[data-live='true'] { color: var(--cete-brand); }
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
  width: 7px;
  height: 7px;
  margin-right: 6px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--cete-accent);
  flex: none;
}

.cete_unread[data-count] {
  display: inline-flex; align-items: center; justify-content: center;
  width: auto; min-width: 18px; height: 18px; padding: 0 4px; margin: 0;
  border-radius: 999px; background: var(--cete-brand); color: var(--cete-canvas);
  font-size: 11px; font-style: normal; font-weight: 600; font-variant-numeric: tabular-nums;
}

.cete_sidebar_foot {
  flex: none;
  min-height: 52px;
  display: flex;
  align-items: center;
  gap: 4px;
  position: relative;
  padding: 6px var(--cete-row-x);
  border-top: 1px solid var(--cete-line);
}
.cete_viewer_wrap { flex: 1; min-width: 0; }
.cete_viewer {
  display: flex;
  align-items: center;
  gap: var(--cete-row-gap);
  min-width: 0;
  flex: 1;
  color: var(--cete-fg);
  background: none;
  border: none;
  padding: 5px var(--cete-row-pad);
  border-radius: 8px;
  font: inherit;
  text-align: start;
  transition: background var(--cete-fast) ease;
}
button.cete_viewer { cursor: pointer; width: 100%; }
button.cete_viewer:hover { background: var(--cete-hover); }
.cete_viewer_avatar {
  display: block;
  width: 36px;
  height: 36px;
  flex: none;
  border-radius: 50%;
  corner-shape: round;
  overflow: hidden;
}
.cete_viewer_avatar > * { display: block; width: 100%; height: 100%; object-fit: cover; }
.cete_viewer .cete_viewer_avatar { width: var(--cete-row-lead); height: var(--cete-row-lead); }
.cete_viewer_copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
  gap: 1px;
}
.cete_viewer bdi { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 14px; font-weight: 450; line-height: 1.25; }
.cete_viewer > svg { color: var(--cete-fg-3); flex: none; }
.cete_viewer[aria-expanded=true] > svg { transform: rotate(180deg); }
.cete_viewer_warning {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 11px;
  line-height: 1.25;
  color: var(--cete-amber);
}
.cete_viewer_warning > i { width: 6px; height: 6px; border-radius: 50%; flex: none; background: currentColor; }
.cete_viewer_warning > span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_viewer_options > small { display: block; padding: 6px 10px; font-size: 12px; color: var(--cete-fg-3); }
.cete_viewer_options form { display: flex; align-items: center; gap: 4px; }
.cete_viewer_options :is(form, .cete_viewer_portraits) button { display: flex; justify-content: center; padding: 6px; border: 0; border-radius: 10px; background: none; color: inherit; cursor: pointer; }
.cete_viewer_options :is(form, .cete_viewer_portraits) button:hover { background: var(--cete-hover); }
.cete_viewer_options kbd { margin-inline-start: auto; font: inherit; font-size: 12px; color: var(--cete-fg-3); }
.cete_viewer_portraits { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 2px 6px 8px; }
.cete_viewer_portraits button[aria-pressed=true] .cete_viewer_avatar { box-shadow: 0 0 0 2px var(--cete-surface), 0 0 0 4px var(--cete-accent); }
.cete_viewer_upload { display: grid; place-items: center; width: 36px; height: 36px; border: 1px dashed var(--cete-line-strong); border-radius: 50%; corner-shape: round; color: var(--cete-fg-3); }
.cete_viewer_options input { min-width: 0; }
@media (prefers-reduced-motion: no-preference) {
  .cete_viewer > svg { transition: transform var(--cete-move) ease; }
}
.cete_viewer:focus-visible,
.cete_segment_opt:focus-visible {
  outline: 2px solid var(--cete-accent-ring);
  outline-offset: 1px;
}
`
