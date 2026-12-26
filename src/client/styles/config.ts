export const configStyles = `
.cete_shell[data-cete-theme="light"], .cete_cfg_shell[data-cete-theme="light"] { color-scheme: light; }
.cete_shell[data-cete-theme="dark"], .cete_cfg_shell[data-cete-theme="dark"] { color-scheme: dark; }
.cete_shell[data-cete-font=small], .cete_cfg_shell[data-cete-font=small] { --cete-reading-size: 13px; }
.cete_shell[data-cete-font=large], .cete_cfg_shell[data-cete-font=large] { --cete-reading-size: 17px; }
.cete_shell:not([data-cete-font=default]) :is(.cete_user_text, .cete_turn_body) { font-size: var(--cete-reading-size); }
@media (min-width: 768px) {
  .cete_shell:not([data-cete-font=default]) .cete_composer_input { font-size: var(--cete-reading-size); }
  .cete_shell[data-cete-compact=true] .cete_item { padding-block: 3px; }
}
.cete_look_preview {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  border-radius: 12px;
  background: linear-gradient(110deg, var(--cete-accent-soft), var(--cete-rail));
  font-size: var(--cete-reading-size, 14px);
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.cete_look_preview strong { font-size: 13px; }
.cete_cfg_shell :is(.cete_cfg_card, .cete_cfg_nav, .cete_cfg_main_head, .cete_key_setup, .cete_setting_choice) { box-sizing: border-box; }
.cete_cfg_shell .cete_cfg_nav { overflow-y: auto; }
.cete_cfg_shell .cete_cfg_nav_item[data-active=true] {
  background: var(--cete-session-selected);
  color: var(--cete-fg);
  box-shadow: 0 1px 2px light-dark(#1918150d, #00000033), 0 0 0 0.5px var(--cete-line);
}
.cete_cfg_shell .cete_cfg_nav_item > svg { flex-shrink: 0; }
.cete_cfg_search {
  display: flex; align-items: center; gap: 7px; padding: 7px 10px;
  border: 1px solid var(--cete-line); border-radius: 10px; color: var(--cete-fg-3);
  background: var(--cete-surface); margin-bottom: 6px;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.cete_cfg_search:focus-within {
  border-color: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 55%, var(--cete-line-strong));
  box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 14%, transparent);
}
.cete_cfg_shell .cete_cfg_search input {
  flex: 1; min-width: 0; background: transparent !important; font: inherit; font-size: 13px; outline: none;
  border: 0; padding: 0; color: var(--cete-fg); line-height: 1.5;
}
.cete_cfg_shell .cete_cfg_search input:focus,
.cete_cfg_shell .cete_cfg_search input:focus-visible { outline: none; box-shadow: none; }
.cete_cfg_shell .cete_cfg_search input::placeholder { color: var(--cete-fg-3); }
.cete_cfg_shell .cete_cfg_main_body :is(.cete_member_row, .cete_setting_choice) { min-height: 32px; white-space: normal; }
.cete_setting_choice { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 13px; }
.cete_setting_choice .cete_input { width: min(100%, 180px); margin-left: auto; }
.cete_key_setup { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.cete_key_setup .cete_input { flex: 1 1 160px; min-width: 0; }
.cete_cfg_shell .cete_cfg_main_body > .cete_cfg_card { min-width: 0; flex: none; }
@media (max-width: 767px) {
  .cete_cfg_shell .cete_cfg_nav { flex-direction: column; align-items: stretch; overflow: visible; padding: 8px 12px 0; }
  .cete_cfg_shell .cete_cfg_nav_list { min-width: 0; flex: none; flex-wrap: wrap; max-height: 22vh; overflow-y: auto; padding: 3px 0 6px; }
  .cete_cfg_shell .cete_cfg_nav_item { flex: none; padding: 7px 8px; }
  .cete_cfg_shell .cete_cfg_nav_item .cete_nav_check { display: none; }
  .cete_cfg_search { margin-bottom: 0; }
  .cete_cfg_shell .cete_cfg_search input { font-size: 16px; }
  .cete_cfg_main_sub { overflow-wrap: anywhere; }
}
@media (prefers-reduced-motion: no-preference) {
  .cete_cfg_shell .cete_cfg_main_body { animation: cete-settings-open .16s ease-out; }
  .cete_cfg_nav_item:is(:hover, :focus-visible) > svg,
  .cete_item:is(:hover, :focus-visible) .cete_px,
  .cete_av_pick:is(:hover, :focus-visible) .cete_px { animation: cete-fin .34s ease-out; }
  .cete_tools_toggle > svg { transition: transform .18s ease-out; }
  .cete_tools_toggle[aria-expanded=true] > svg { transform: rotate(45deg); }
}
@keyframes cete-settings-open { from { transform: translateY(3px); } }
@keyframes cete-fin { 40% { transform: rotate(-8deg) translateY(-1px); } 75% { transform: rotate(3deg); } }
:is(.cete_shell, .cete_cfg_shell)[data-cete-still=true] *,
:is(.cete_shell, .cete_cfg_shell)[data-cete-still=true] *::before,
:is(.cete_shell, .cete_cfg_shell)[data-cete-still=true] *::after {
  animation-duration: .01ms !important; animation-iteration-count: 1 !important;
  transition-duration: 0s !important; scroll-behavior: auto !important;
}
/* ── Plugin Config Surface (plugins.bundle.config) ──────────────────────────── */
.cete_preview_actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.cete_preview_image {
  display: block;
  width: 100%;
  height: auto;
  margin: 0 auto;
  border-radius: 14px;
  box-shadow: 0 0 0 1px var(--dsw-alias-border-l2, #8884);
}

.cete_cfg_wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.cete_cfg_card {
  border-radius: 10px;
  border: 0.5px solid var(--cete-line);
  background: var(--cete-surface);
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cete_cfg_card .cete_badge {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
.cete_backup_review {
  background: var(--cete-accent-soft);
  border-radius: 10px;
  padding: 12px 14px;
  display: grid;
  gap: 7px;
  font-size: 13px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.cete_backup_review span { color: var(--cete-fg-2); }
.cete_cfg_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.cete_cfg_row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 6px 0;
}

/* ── Custom Multi-Provider Grid & Model Chips ───────────────────────────────── */
.cete_provider_grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
  gap: 8px;
}
.cete_provider_chip {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 38px;
  padding: 6px 11px;
  border-radius: 10px;
  border: 1px solid var(--cete-line);
  background: var(--cete-rail);
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 13px;
  font-weight: 450;
  text-align: left;
  cursor: pointer;
  transition: background .14s ease, border-color .14s ease, color .14s ease, box-shadow .14s ease;
}
.cete_provider_chip:hover:not(:disabled) {
  background: var(--cete-hover);
  color: var(--cete-fg);
  border-color: var(--cete-line-strong);
}
.cete_provider_chip[data-viewed="true"] {
  background: var(--cete-surface);
  color: var(--cete-fg);
  font-weight: 560;
  border-color: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 55%, var(--cete-line-strong));
  box-shadow: 0 1px 3px light-dark(#1918150f, #00000038), 0 0 0 2px color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 11%, transparent);
}
.cete_provider_chip_name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_provider_dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
  background: color-mix(in srgb, var(--cete-fg-3) 45%, transparent);
}
.cete_provider_dot[data-ready="true"] {
  background: var(--cete-ok, #16a34a);
}
.cete_provider_badge {
  flex: none;
  font-size: 10.5px;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 12%, transparent);
  color: var(--cete-brand, var(--cete-accent));
  font-weight: 550;
}
.cete_provider_check {
  flex: none;
  color: var(--cete-brand, var(--cete-accent));
}
.cete_provider_endpoint_row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 12px;
  border-radius: 9px;
  background: var(--cete-rail);
  border: 0.5px solid var(--cete-line);
}
.cete_endpoint_url {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  color: var(--cete-fg-2);
  overflow-wrap: anywhere;
}
.cete_provider_inline_acts {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.cete_custom_provider_form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 12px;
  background: var(--cete-rail);
  border: 1px solid var(--cete-line);
}
.cete_custom_provider_title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--cete-fg);
}
.cete_custom_provider_fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
}
@media (max-width: 600px) {
  .cete_custom_provider_fields { grid-template-columns: 1fr; }
}
.cete_fetched_models {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cete_model_chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 150px;
  overflow-y: auto;
  padding: 2px 0;
}
.cete_model_chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  cursor: pointer;
  transition: background .14s ease, border-color .14s ease, color .14s ease;
}
.cete_model_chip:hover:not(:disabled) {
  background: var(--cete-hover);
  color: var(--cete-fg);
  border-color: var(--cete-line-strong);
}
.cete_model_chip[data-active="true"] {
  background: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 12%, var(--cete-surface));
  color: var(--cete-brand, var(--cete-accent));
  border-color: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 45%, var(--cete-line));
  font-weight: 600;
}

/* ── Chat Tool Card (tool.call.toolview) ────────────────────────────────────── */
.cete_tool_card {
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--cete-rail);
  margin: 4px 0;
  overflow: hidden;
  font-size: 13px;
}

.cete_tool_head {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  padding: 8px 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  text-align: left;
  font: inherit;
}

@media (hover: hover) {
  .cete_tool_head:hover {
    background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
  }
}

.cete_tool_title {
  font-weight: 500;
  white-space: nowrap;
}

.cete_tool_summary {
  flex: 1;
  min-width: 0;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12.5px;
}

.cete_tool_body {
  padding: 10px 12px;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  background: var(--dsw-alias-bg-base, transparent);
  max-height: 300px;
  overflow-y: auto;
  font-size: 12.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
`
