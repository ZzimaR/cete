export const responsiveStyles = `
/* ── Narrow layout ──────────────────────────────────────────────────────────── */
@container conversation (max-width: 850px) {
  .cete_header_meta .cete_header_cwd_pill, .cete_header_actions .cete_member_stack,
  .cete_header_actions .cete_member_count, .cete_header_left .cete_session_clean span { display: none; }
  .cete_header .cete_header_left { gap: 3px; }
}
@container conversation (max-width: 640px) {
  .cete_header { padding-inline: 6px; gap: 2px; }
  .cete_header .cete_session_select { padding-inline: 3px; gap: 5px; }
  .cete_header_actions .cete_panel_name, .cete_header_actions .cete_header_wizard span { display: none; }
  .cete_header_actions .cete_panel_glyph { display: flex; }
  .cete_header .cete_mode_pill > span, .cete_header .cete_mode_pill > svg:last-child { display: none; }
  .cete_header .cete_mode_pill > svg { width: 16px; height: 16px; }
  .cete_header .cete_header_meta .cete_pop_menu { left: auto; right: -70px; max-width: min(250px, 72cqw); }
}
@container conversation (max-width: 450px) {
  .cete_header .cete_session_select[data-named=true] :is(.cete_crumb, .cete_header_title) { display: none; }
  .cete_header .cete_header_actions { gap: 0; }
  .cete_header .cete_header_actions :is(.cete_btn, .cete_icon_btn, .cete_proj_drawer_toggle) { width: 29px; min-width: 29px; padding-inline: 0; justify-content: center; }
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
