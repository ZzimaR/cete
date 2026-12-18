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
.cete_header_cwd_pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  max-width: 190px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface-2);
  color: var(--cete-fg-2);
  font-family: var(--cete-mono);
  font-size: 11.5px;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
.cete_header_cwd_pill > span:nth-child(2) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_header_cwd_pill svg {
  flex: none;
  color: var(--cete-accent);
}
@media (hover: hover) {
  .cete_header_cwd_pill:hover {
    background: var(--cete-hover);
    color: var(--cete-fg);
    border-color: var(--cete-fg-3);
  }
}
.cete_header_cwd_pill[data-active='true'] {
  background: var(--cete-accent-soft);
  border-color: var(--cete-accent-ring);
  color: var(--cete-accent);
}
.cete_header_cwd_extra {
  font-size: 10.5px;
  color: var(--cete-fg-3);
  flex: none;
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
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_proj_file_name > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_proj_file_ico {
  display: inline-flex;
  align-items: center;
  color: var(--cete-fg-3);
  flex: none;
}
.cete_proj_file_ico[data-dir='true'] { color: var(--cete-accent); }
.cete_proj_memo_title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.cete_proj_dirty_badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  background: color-mix(in srgb, #f59e0b 16%, transparent);
  color: color-mix(in srgb, #f59e0b 78%, var(--cete-fg));
}
.cete_proj_dirty_dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #f59e0b;
}
.cete_perm_pill {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid transparent;
  font: inherit;
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  background: var(--cete-subtle);
  color: var(--cete-fg-3);
  transition: filter 0.12s ease, border-color 0.12s ease;
}
.cete_perm_pill[data-tone='ok'] {
  background: color-mix(in srgb, var(--cete-ok) 14%, transparent);
  color: var(--cete-ok);
}
.cete_perm_pill[data-tone='warn'] {
  background: color-mix(in srgb, #f59e0b 15%, transparent);
  color: color-mix(in srgb, #f59e0b 78%, var(--cete-fg));
}
.cete_perm_pill[data-tone='err'] {
  background: color-mix(in srgb, var(--cete-err) 14%, transparent);
  color: var(--cete-err);
}
@media (hover: hover) {
  .cete_perm_pill:hover {
    border-color: currentColor;
    filter: brightness(1.06);
  }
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
