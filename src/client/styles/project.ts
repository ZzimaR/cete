export const projectStyles = `
/* ── Project Channel Split & Slide-over Drawer ── */
.cete_main_split {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.cete_main_chat_col {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.cete_proj_drawer_toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface-2);
  color: var(--cete-fg-2);
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
.cete_proj_drawer_toggle:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_proj_drawer_toggle[data-active="true"] {
  background: var(--cete-accent-soft);
  border-color: var(--cete-accent-ring);
  color: var(--cete-accent);
}
.cete_proj_drawer {
  width: 310px;
  flex-shrink: 0;
  border-left: 1px solid var(--cete-line);
  background: var(--cete-surface);
  display: flex;
  flex-direction: column;
  min-height: 0;
  animation: cete_fade 0.16s ease both;
}
.cete_proj_drawer_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid var(--cete-line);
  flex-shrink: 0;
}
.cete_proj_drawer_title {
  font-size: 13px;
  font-weight: 600;
  color: var(--cete-fg);
}
.cete_proj_drawer_head_acts {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cete_proj_drawer_body {
  flex: 1;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.cete_proj_drawer_sec {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cete_proj_drawer_sec_head {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--cete-fg-2);
}
.cete_proj_drawer_row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cete_proj_dir_tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.cete_proj_dir_tab {
  max-width: 100%;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface-2);
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_proj_dir_tab:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_proj_dir_tab[data-active="true"] {
  background: var(--cete-accent-soft);
  border-color: var(--cete-accent-ring);
  color: var(--cete-accent);
  font-weight: 500;
}
.cete_proj_drawer_path {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--cete-r-sm);
  background: var(--cete-surface-2);
  border: 1px solid var(--cete-line);
  font-size: 11.5px;
  min-width: 0;
}
.cete_proj_drawer_path code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--cete-fg-2);
}
.cete_proj_file_list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 200px;
  overflow-y: auto;
}
.cete_proj_file_item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 6px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--cete-fg);
}
.cete_proj_file_item:hover {
  background: var(--cete-hover);
}
.cete_proj_file_name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_proj_file_size {
  font-size: 11px;
  color: var(--cete-fg-3);
  flex-shrink: 0;
}
.cete_proj_member_list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
@media (max-width: 900px) {
  .cete_proj_drawer {
    position: absolute;
    right: 0;
    top: 48px;
    bottom: 0;
    z-index: 30;
    box-shadow: -8px 0 24px rgba(0, 0, 0, 0.16);
  }
}
`
