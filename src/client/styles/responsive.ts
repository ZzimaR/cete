export const responsiveStyles = `
/* ── Narrow layout ──────────────────────────────────────────────────────────── */
@container conversation (max-width: 690px) {
  .cete_header {
    height: auto;
    min-height: max(52px, var(--dsh-frame-top-clearance, 52px));
    padding-top: 8px;
    padding-bottom: 8px;
    align-items: flex-start;
  }
  .cete_header { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 5px 8px; }
  .cete_header_left { display: contents; }
  .cete_header_title { line-height: 28px; }
  .cete_header_actions { grid-area: 1 / 3; }
  .cete_header_meta { grid-column: 1 / -1; flex-wrap: wrap; gap: 5px; }
  .cete_header .cete_mode_pill, .cete_header .cete_header_cwd_pill { min-height: 28px; }
  .cete_header_meta > .cete_chip[data-tone='model'] { display: none; }
  .cete_header_actions .cete_member_stack { display: none; }
  .cete_header .cete_mode_pill { white-space: nowrap; }
  .cete_header_more > .cete_pop_menu { width: max-content; }
}
@container conversation (min-width: 540px) and (max-width: 690px) {
  .cete_main:has(+ .cete_file_preview) .cete_header {
    display: flex; height: max(58px, var(--dsh-frame-top-clearance, 58px)); align-items: center;
  }
  .cete_main:has(+ .cete_file_preview) .cete_header_left { display: flex; }
  .cete_main:has(+ .cete_file_preview) .cete_header_meta { flex: none; flex-wrap: nowrap; }
  .cete_main:has(+ .cete_file_preview) .cete_header_meta > :is(.cete_header_cwd_pill, .cete_chip[data-tone=room]) { display: none; }
}
.cete_shell[data-narrow=true] .cete_sidebar {
  position: absolute;
  top: 0;
  left: 0;
  bottom: 0;
  z-index: 40;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
}
.cete_scrim {
  position: absolute;
  inset: 0;
  z-index: 39;
  background: rgba(0, 0, 0, 0.36);
  animation: cete_fade 0.16s ease both;
}
@media (max-width: 767px) {
  .cete_shell .cete_msg_actions .cete_icon_btn,
  .cete_shell .cete_user_actions .cete_icon_btn { width: 44px; height: 44px; }
  .cete_shell .cete_user_actions { opacity: 1; }
  .cete_shell .cete_process > summary { min-height: 44px; }
  .cete_shell .cete_reply_footer { gap: 0; }
  .cete_shell .cete_msg_actions { max-width: 100%; flex-wrap: wrap; }
  .cete_shell .cete_task_input { font-size: 16px; }
  .cete_shell .cete_composer_input { font-size: 16px; }
  .cete_scroll { padding: 8px 14px 20px; }
  .cete_composer_wrap { padding: 4px 12px 12px; }
  .cete_thread_tabs { padding: 0 12px 8px; }
  .cete_activity_bar { flex-direction: column; align-items: flex-start; }
  .cete_settings_modal { width: calc(100vw - 16px); height: min(86vh, 640px); }
  .cete_cfg_shell { flex-direction: column; min-height: 0; }
  .cete_cfg_nav { width: 100%; flex-direction: row; align-items: center; border-right: none; border-bottom: 1px solid var(--cete-line); padding: 10px 12px; overflow-x: auto; }
  .cete_cfg_nav_title, .cete_cfg_nav_foot { display: none; }
  .cete_cfg_nav_list { flex-direction: row; gap: 4px; flex: 1; }
  .cete_cfg_nav_item { width: auto; flex: 1; justify-content: center; white-space: nowrap; gap: 4px; padding: 8px 4px; }
  .cete_cfg_nav_item .cete_nav_check { margin: 0; }
  .cete_cfg_nav_item .cete_nav_check:empty { display: none; }
  .cete_settings_modal .cete_cfg_nav_item > svg { display: none; }
  .cete_cfg_save { flex-wrap: wrap; }
  .cete_cfg_save .cete_btn_primary { margin-inline-start: auto; }
  .cete_field_grid,
  .cete_role_cards,
  .cete_member_list { grid-template-columns: 1fr; }
  .cete_user_bubble { max-width: 88%; }
}

@keyframes cete_panel_in {
  from { transform: translateX(10px); opacity: 0; }
  to { transform: none; opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) *,
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) *::before,
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) *::after {
    transition-duration: 0s !important;
    animation-duration: .01ms !important;
    animation-iteration-count: 1 !important;
    scroll-behavior: auto !important;
  }
}
`
