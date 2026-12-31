export const deliveryStyles = `

.cete_folder_switch > span { overflow: hidden; text-overflow: ellipsis; max-width: 15ch; }
.cete_model_menu:has(.cete_project_choices) { width: min(320px, 100vw - 16px); max-height: min(70dvh, 440px); }
.cete_model_menu:has(.cete_project_choices .cete_folders_box) { width: min(480px, 100vw - 16px); }
.cete_project_choices .cete_field { padding: 6px 10px; }
.cete_project_choices small, .cete_changes small {
  display: block; font-size: 12px; line-height: 1.55; color: var(--cete-fg-3); font-weight: 400;
}
.cete_project_choices small { margin: 2px 0 0; }
.cete_project_choices > small, .cete_changes > small { padding: 6px 10px; }
.cete_project_choice { display: flex; align-items: center; }
.cete_project_choice > button + button { width: 34px; }
.cete_project_choices textarea { width: 100%; margin-block: 6px; }
.cete_room_perm_list {
  display: grid; gap: 6px; margin-top: 4px; padding: 8px 6px 4px;
  border-top: 1px solid var(--cete-line);
}
.cete_room_perm_head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-inline: 4px;
  font-size: 12px; font-weight: 500; color: var(--cete-fg-3);
}
.cete_room_perm_row {
  display: flex; align-items: center; gap: 8px; padding: 4px; border-radius: 6px; min-width: 0;
}
.cete_room_perm_who {
  display: inline-flex; align-items: center; gap: 6px; flex: 1; min-width: 0;
  font-size: 13px; color: var(--cete-fg);
}
.cete_room_perm_who > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_member_perm_select {
  flex: none; max-width: 120px; height: 28px; padding: 0 6px; border-radius: 6px;
  border: 1px solid var(--cete-border-input); background: var(--cete-surface);
  color: var(--cete-fg); font: inherit; font-size: 12px; cursor: pointer;
}
.cete_changes { border: 1px solid var(--cete-line); border-radius: 10px; overflow: hidden; background: var(--cete-surface); margin-block: 8px 4px; padding-bottom: 4px; font-size: 13px; }
.cete_changes header, .cete_change_entry { display: flex; align-items: center; gap: 8px; min-height: 34px; box-sizing: border-box; padding: 0 12px; }
.cete_changes header { padding: 6px 6px 6px 12px; margin-bottom: 4px; border-bottom: 1px solid var(--cete-line); flex-wrap: wrap; }
.cete_changes strong { font-weight: 600; }
.cete_changes header button { margin-left: auto; }
.cete_change_entry { background: transparent; color: inherit; width: 100%; border: 0; font: inherit; cursor: pointer; text-align: left; }
.cete_change_entry:hover { background: var(--cete-hover); }
.cete_counts { font-variant-numeric: tabular-nums; white-space: nowrap; }
.cete_changes > .cete_text_action { margin-left: 10px; }
:is(.cete_counts,.cete_diff) [data-kind=add] { color: var(--cete-ok); }
:is(.cete_counts,.cete_diff) [data-kind=delete] { color: var(--cete-err); }
.cete_file_source.cete_diff { padding: 8px 0 20px; }
.cete_diff_row {
  display: grid;
  grid-template-columns: 3.2em 3.2em minmax(0, 1fr);
  align-items: start;
  padding-right: 12px;
  line-height: 1.65;
}
.cete_diff_row[data-kind=add], .cete_diff_row[data-kind=delete] {
  background: color-mix(in srgb, currentColor 9%, transparent);
}
.cete_diff_no {
  padding-right: 8px;
  text-align: right;
  font-size: 12px;
  color: var(--cete-fg-4);
  user-select: none;
  font-variant-numeric: tabular-nums;
}
.cete_diff_code {
  min-width: 0;
  padding-left: 1.6em;
  text-indent: -1.6em;
  white-space: pre;
}
.cete_diff_row[data-kind=context] .cete_diff_code {
  color: var(--cete-fg);
}
.cete_diff[data-wrap=true] .cete_diff_code {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.cete_diff_fold {
  display: block;
  width: 100%;
  margin: 4px 0;
  padding: 5px 14px;
  border: 0;
  border-block: 1px dashed var(--cete-line);
  background: var(--cete-subtle);
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.cete_diff_fold:hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_change_footer { flex-wrap: wrap; }
.cete_raster { display: block; max-width: 100%; margin: auto; }
.cete_csv table { border-collapse: collapse; font-size: 13px; }
.cete_csv td { padding: 5px 10px; border: 1px solid var(--cete-line); min-width: 64px; white-space: pre-wrap; }
.cete_csv tr:first-child { background: var(--cete-subtle); font-weight: 600; }
@container (max-width: 760px) {
  .cete_folder_switch > span { max-width: 16ch; }
  .cete_composer_tools:has(.cete_shortcut:not(.cete_quick_tool), .cete_dispatch_tag) .cete_project_access:not(.cete_folder_switch) > span { display: none; }
}
@container (min-width: 460px) and (max-width: 580px) {
  .cete_project_access.cete_folder_switch { width: auto; }
  .cete_project_access.cete_folder_switch > span { display: block; max-width: 9ch; }
}
@container (max-width: 580px) {
  .cete_folder_switch > svg:last-child { display: none; }
}
`
