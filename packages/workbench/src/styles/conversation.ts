export const conversationStyles = `
/* ── Main column ────────────────────────────────────────────────────────────── */
.cete_main {
  container: conversation / inline-size;
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
}

.cete_header {
  height: 52px;
  border-bottom: 1px solid var(--cete-line);
  padding: 0 14px 0 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: none;
}
:root[data-cete-desktop='true'] [data-window-drag] {
  -webkit-app-region: drag;
  user-select: none;
}
:root[data-cete-desktop='true'] [data-window-drag] :is(button, a, input, select, summary, details, [role='button'], [role='tab'], [data-window-drag-controls] *) {
  -webkit-app-region: no-drag;
}
:root[data-cete-desktop='true']:not([data-cete-mac='true']) .cete_inspect:not(:has(> .cete_file_preview)) .cete_header {
  padding-right: 148px;
}
/* Keep all conversation actions reachable below the native window buttons. */
@container conversation (max-width: 450px) {
  :root[data-cete-desktop='true']:not([data-cete-mac='true']) .cete_inspect:not(:has(> .cete_file_preview)) .cete_header:has(> .cete_session_strip) {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    height: 88px;
    padding-right: 10px;
    padding-bottom: 5px;
    & .cete_header_left { height: 51px; padding-right: 138px; }
    & .cete_session_strip { justify-content: flex-end; gap: 6px; }
    & .cete_quick_new { margin-right: auto; }
  }
}
:root[data-cete-desktop='true'][data-cete-mac='true'] .cete_shell {
  --cete-frame-leading: 78px;
}
.cete_shell[data-sidebar='false'] .cete_header {
  padding-left: max(18px, var(--cete-frame-leading, 18px));
}
.cete_header_left { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cete_header_title {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.cete_header_meta { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cete_header_meta > * { flex: none; }
.cete_header_meta { flex: none; }
.cete_header_meta:empty { display: none; }
.cete_header_left > .cete_icon_btn { flex: none; }
.cete_mode_pill {
  display: inline-flex; align-items: center; gap: 5px; min-height: 28px; padding: 0 7px; border: 0; border-radius: 10px;
  background: transparent; color: var(--cete-fg-2); font: inherit; font-size: 12px; font-weight: 500; white-space: nowrap; cursor: pointer;
}
.cete_mode_pill:is(:hover, [aria-expanded=true]):enabled { background: var(--cete-hover); }
.cete_mode_pill:disabled { opacity: .85; cursor: not-allowed; }
.cete_header_actions .cete_activity_toggle { position: relative; }
.cete_activity_toggle > svg { transform: scaleX(-1); }
.cete_archived_notice { display:flex; align-items:center; justify-content:center; gap:14px; padding:14px; }
.cete_header_actions .cete_activity_toggle[aria-expanded=true] { color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_header_actions .cete_count { position: absolute; right: -4px; top: -3px; }
.cete_title_form { display: flex; min-width: 0; align-items: center; }
.cete_title_form input { min-width: 0; width: min(36cqw, 360px); border-radius: 10px; background: var(--cete-surface);
  border: 1px solid var(--cete-accent); color: var(--cete-fg); font: inherit; padding: 6px 9px; }
.cete_panel_glyph { display: none; }
.cete_header_actions { display: flex; align-items: center; gap: 2px; flex: none; }
.cete_member_stack { display: flex; align-items: center; margin-right: 6px; }
.cete_member_stack_item {
  display: inline-flex;
  border-radius: 10px;
  box-shadow: 0 0 0 2px var(--cete-canvas);
}
.cete_member_stack_item + .cete_member_stack_item { margin-left: -6px; }

.cete_scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-anchor: none;
  /* With the 8px gutters, the thread stays centered over the composer whether or not it scrolls. */
  scrollbar-gutter: stable both-edges;
  padding: 8px 24px 24px;
}
.cete_thread {
  max-width: var(--cete-content-width);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  box-sizing: border-box;
  padding: 12px var(--cete-content-inset) 0;
}
.cete_thread:has(> .cete_hero) { min-height: 100%; padding: 0; }

.cete_guide { max-width: 660px; margin: 22px auto; }
.cete_guide[data-wide=true] { max-width: 880px; }
.cete_handbook_layout { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 28px; align-items: start; }
.cete_handbook_toc { position: sticky; top: 12px; display: flex; flex-direction: column; gap: 2px; border-right: 1px solid var(--cete-line); padding-right: 12px; }
.cete_handbook_toc button {
  border: 0; background: transparent; color: var(--cete-fg-2); font: inherit; font-size: 13px; text-align: start;
  padding: 6px 10px; border-radius: 6px; cursor: pointer; transition: background var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_handbook_toc button:hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_handbook_toc button[aria-current=page] { background: var(--cete-selected-rail); color: var(--cete-fg); font-weight: 600; }
.cete_handbook_select { display: none; margin-bottom: 12px; }
@container conversation (max-width: 720px) {
  .cete_handbook_layout { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .cete_handbook_toc { display: none; }
  .cete_handbook_select { display: block; }
}
.cete_search_mark { background: color-mix(in srgb, var(--cete-amber) 24%, transparent); color: inherit; border-radius: 2px; padding: 0 2px; }
.cete_session_date_group { font-size: 12px; font-weight: 600; color: var(--cete-fg-3); padding: 10px 6px 4px; }
.cete_excerpt_sender { flex: none; font-size: 11px; font-weight: 600; color: var(--cete-fg-3); }
.cete_lightbox_dialog { width: auto; max-width: min(92vw, 1120px); background: transparent; border: 0; box-shadow: none; padding: 0; overflow: visible; }
.cete_lightbox_body { position: relative; display: grid; place-items: center; cursor: zoom-out; }
.cete_lightbox_dialog .cete_lightbox_img { max-width: 100%; max-height: calc(100dvh - 80px); object-fit: contain; }
.cete_lightbox_close { position: absolute; top: 8px; right: 8px; background: var(--cete-surface-overlay); color: var(--cete-fg); box-shadow: var(--cete-shadow-overlay); }
.cete_guide h3 { display: flex; align-items: center; gap: 7px; }
.cete_guide_room { margin: 18px 0 0; width: 100%; overflow-wrap: anywhere; }
.cete_guide h3 { font-size: 14px; margin: 24px 0 10px; overflow-wrap: anywhere; }
.cete_guide_grid, .cete_guide .cete_starters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr)); gap: 8px; margin: 0; }
.cete_starters { margin-top: 12px; width: min(100%, 420px); display: flex; flex-direction: column; gap: 7px; }
.cete_guide .cete_starters { width: 100%; }
.cete_starters > small { grid-column: 1 / -1; font-size: 12px; color: var(--cete-fg-3); margin-top: 4px; }
.cete_starter {
  display: flex; align-items: center; gap: 12px; padding: 11px 14px; border: 1px solid var(--cete-line);
  border-radius: 16px; font: inherit; text-align: left; background: var(--cete-surface);
  color: var(--cete-fg); cursor: pointer; transition: border-color var(--cete-fast) ease, background var(--cete-fast) ease, transform var(--cete-move) ease, box-shadow var(--cete-move) ease;
}
.cete_starter:not(:disabled):hover {
  border-color: color-mix(in srgb,var(--cete-brand, var(--cete-accent)) 36%,var(--cete-line-strong));
  background: color-mix(in srgb,var(--cete-brand, var(--cete-accent)) 3%,var(--cete-surface));
  transform: translateY(-2px);
  box-shadow: 0 8px 20px -10px rgba(0, 0, 0, 0.14);
}
.cete_starter:not(:disabled):hover > svg { transform: translateX(2px); color: var(--cete-accent); }
.cete_starter:disabled { cursor: default; opacity: .66; }
.cete_starter > svg { margin-left: auto; color: var(--cete-fg-3); flex: none; transition: transform var(--cete-fast) ease, color var(--cete-fast) ease; }
.cete_starter b { font-size: 14px; font-weight: 600; }
.cete_starter small { display: block; color: var(--cete-fg-3); font-size: 12px; margin-top: 3px; }
.cete_guide_icon { display: grid; place-items: center; flex: none; width: 33px; height: 33px; border-radius: 10px; color: var(--cete-accent); background: color-mix(in srgb,currentColor 10%,transparent); }
.cete_starter[data-mode=parallel] .cete_guide_icon { color: var(--cete-peach); }
.cete_starter[data-mode=review] .cete_guide_icon { color: var(--cete-accent); }
@media (max-height: 800px), (max-width: 767px) {
  .cete_starter { padding: 8px 10px; }
}
/* ── Empty / hero ───────────────────────────────────────────────────────────── */
.cete_tide { position: relative; width: 100%; height: 124px; color: var(--cete-fg-3); display: grid; place-items: center; isolation: isolate; }
.cete_tide > svg {
  position: absolute; width: 100%; max-height: 100%; pointer-events: none;
  mask: linear-gradient(90deg, transparent, black 26% 74%, transparent);
}
@media (prefers-reduced-motion: no-preference) {
  .cete_tide:not([data-calm=true]) .cete_tide_water { animation: cete-tide-drift 16s linear infinite; }
  .cete_tide:not([data-calm=true]) .cete_tide_school { animation: cete-tide-school 14s ease-in-out infinite alternate; }
  .cete_tide:not([data-calm=true]) > .cete_av { animation: cete-tide-float 5s ease-in-out infinite; }
}
@keyframes cete-tide-drift { to { transform: translateX(140px); } }
@keyframes cete-tide-school { to { transform: translate(26px, -3px); } }
@keyframes cete-tide-float { 50% { transform: translateY(3px); } }
.cete_hero {
  width: 100%;
  margin: auto;
  max-width: 604px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
}
/* With starters below, the greeting sits just above them instead of floating halfway up. */
.cete_main:has(.cete_try) .cete_hero { margin-bottom: clamp(0px, 2vh, 16px); }
.cete_hero > .cete_av { margin-bottom: 6px; }
.cete_connect {
  width: 100%; display: grid; gap: 14px; padding: 18px; margin-top: 14px; text-align: start;
  border: 1px solid color-mix(in srgb, var(--cete-brand) 45%, var(--cete-line)); border-radius: 16px; background: var(--cete-surface);
}
.cete_connect header { display: flex; align-items: center; gap: 12px; }
.cete_connect header > div { flex: 1; min-width: 0; }
.cete_connect header b { font-size: 14px; font-weight: 600; }
.cete_connect header small { display: block; margin-top: 3px; font-size: 13px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_connect .cete_btn { flex: none; }
.cete_connect_form { display: grid; gap: 10px; }
.cete_connect_form small { font-size: 13px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_connect_fields { display: flex; flex-wrap: wrap; gap: 8px; }
.cete_connect_fields .cete_input { height: 38px; }
.cete_connect_fields select { flex: 0 1 170px; min-width: 0; }
.cete_connect_fields :is(input, .cete_secret_wrap) { flex: 1 1 200px; min-width: 0; width: auto; }
.cete_connect_fields .cete_secret_wrap > .cete_input { width: 100%; }
.cete_connect_fields .cete_btn { height: 38px; }
.cete_connect_dialog { width: min(560px, 100%); }
.cete_connect_dialog .cete_hint { margin: 0 0 14px; }
.cete_hero_title { font-size: 24px; font-weight: 680; letter-spacing: -.025em; overflow-wrap: anywhere; }
/* Starters fill the message box, so they share its width and left edge. */
.cete_starters { box-sizing: border-box; width: 100%; max-width: var(--cete-content-width); margin: 0 auto 10px; }
.cete_try { display: flex; align-items: flex-end; gap: 8px; font-size: 13px; transition: opacity var(--cete-fast) ease, visibility var(--cete-fast); }
/* Keep the space so the page does not jump when typing starts. */
.cete_try[data-idle=true] { visibility: hidden; opacity: 0; }
.cete_try_rows { flex: 1; min-width: 0; display: grid; justify-items: start; animation: cete_in var(--cete-move) ease-out both; }
.cete_try button {
  display: flex; align-items: center; gap: 12px; min-width: 0; padding: 9px 12px; border: 0; border-radius: 10px;
  color: var(--cete-fg-2); background: none; font: inherit; line-height: 1.4; text-align: left; cursor: pointer;
}
.cete_try button > svg { flex: none; color: var(--cete-fg-3); }
.cete_try button:disabled { cursor: default; opacity: .45; }
.cete_try footer { flex: none; display: flex; }
.cete_try footer button { gap: 6px; padding: 9px 10px; color: var(--cete-fg-3); font-size: 12px; }
@container conversation (width < 460px) {
  .cete_try footer button > span { display: none; }
}
@media (hover: hover) {
  .cete_try button:not(:disabled):hover { color: var(--cete-fg); background: var(--cete-hover); }
}
@media (pointer: coarse) { .cete_try button { min-height: 44px; } }
@media (max-height: 760px), (max-width: 767px) {
  .cete_tide { height: 88px; }
}
/* Two columns leave the welcome art its room on short screens. */
@media (max-height: 760px) {
  @container conversation (width >= 610px) {
    .cete_try_rows { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
}
/* Connecting a model comes first, so its card and the starters share the first screen. */
@media (max-height: 940px) {
  .cete_hero:has(.cete_connect) { gap: 8px; }
  .cete_hero:has(.cete_connect) .cete_tide { height: 84px; }
  .cete_hero:has(.cete_connect) .cete_connect { margin-top: 8px; }
}
/* Reserve space for the starters above the composer on short screens. */
@media (max-height: 750px) {
  @container conversation (width < 610px) {
    .cete_hero:has(.cete_hero_members) { gap: 6px; }
    .cete_hero:has(.cete_hero_members) .cete_tide { display: none; }
    .cete_try_rows button { padding-block: 7px; }
  }
}
@media (max-height: 590px) {
  .cete_tide { display: none; }
}
.cete_hero_desc { text-wrap: balance; overflow-wrap: anywhere; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); max-width: 420px; }
.cete_hero_members { display: flex; max-width: 100%; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 2px; }
/* ── Turns ──────────────────────────────────────────────────────────────────── */
.cete_turn { position: relative; display: flex; flex-direction: column; min-width: 0; animation: cete_in var(--cete-move) ease-out both; }
.cete_turn[data-live='true']::before {
  content: '';
  position: absolute;
  left: -10px;
  top: 4px;
  bottom: 4px;
  width: 2px;
  border-radius: 999px;
  background: linear-gradient(180deg, var(--cete-wave), var(--cete-wave-deep), transparent);
  animation: cete_tide_pulse 2s ease-in-out infinite;
}
@keyframes cete_tide_pulse {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 0.95; }
}
@media (max-width: 767px) {
  .cete_turn[data-live='true']::before { left: -4px; }
}
.cete_earlier_wrap { display: flex; justify-content: center; padding-bottom: 4px; }
@keyframes cete_in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: none; }
}
.cete_turn[data-role='user'] { align-items: flex-end; }
.cete_turn.cete_command_end {
  flex-direction: row; align-items: center; gap: 6px; min-width: 0;
  font-size: 12px; color: var(--cete-fg-3);
}
.cete_command_end code { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_command_end > :not(code) { flex: none; }
.cete_step_report { padding: 8px 12px; font-size: 13px; }

.cete_user_bubble {
  max-width: min(78%, 620px);
  padding: 10px 14px;
  border-radius: 16px;
  background: color-mix(in srgb, var(--cete-accent) 9%, var(--cete-surface));
  color: var(--cete-fg);
  line-height: 1.6;
}
.cete_user_text { white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_selection_quote {
  position: fixed; inset: auto; margin: 0; padding: 7px 12px; gap: 6px; align-items: center;
  border: 1px solid var(--cete-line); border-radius: 10px; background: var(--cete-surface); box-shadow: var(--cete-shadow-card);
  color: var(--cete-fg); font: inherit; font-size: 13px; line-height: 1.3; cursor: pointer;
}
.cete_selection_quote:popover-open { display: inline-flex; animation: cete_in var(--cete-fast) ease-out; }
.cete_selection_quote svg { color: var(--cete-fg-3); }
.cete_selection_quote:hover { background: var(--cete-subtle); }
.cete_selection_quote:focus-visible { outline: 2px solid var(--cete-accent-ring); }
.cete_quote_card {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: min(74%, 320px);
  height: 27px;
  margin-bottom: 5px;
  padding: 0 11px 0 9px;
  border: 1px solid var(--cete-line);
  border-radius: 999px;
  background: var(--cete-rail);
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  text-align: left;
  cursor: pointer;
  transition: background var(--cete-fast) ease, border-color var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_quote_card:hover {
  background: var(--cete-hover);
  border-color: var(--cete-line-strong);
  color: var(--cete-fg);
}
.cete_quote_card_icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  color: var(--cete-fg-3);
}
.cete_quote_card_who {
  flex: none;
  font-weight: 550;
  color: var(--cete-fg-2);
  max-width: 100px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_quote_card_body {
  flex: 1;
  min-width: 0;
  color: var(--cete-fg-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_turn_flash {
  border-radius: 16px;
  animation: cete-msg-flash 1.35s ease-out;
}
@keyframes cete-msg-flash {
  0%, 18% { box-shadow: 0 0 0 2px var(--cete-line-strong); background: var(--cete-hover); }
  100% { box-shadow: 0 0 0 0 transparent; background: transparent; }
}
.cete_turn .cete_user_bubble:has(.cete_edit_inline) {
  width: min(100%, 560px);
  max-width: 100%;
  background: transparent;
  padding: 4px 8px;
  border: 1px solid var(--cete-line-strong);
  border-radius: 16px;
  transition: border-color var(--cete-fast);
}
.cete_turn .cete_user_bubble:has(.cete_edit_inline:focus-within) { border-color: var(--cete-accent-ring); }
.cete_user_bubble .cete_edit_inline { min-width: 0; gap: 4px; }
.cete_shell .cete_edit_inline textarea.cete_textarea {
  min-height: 62px;
  max-height: min(40vh, 360px);
  field-sizing: content;
  border: 0;
  outline: none;
  box-shadow: none;
  background: transparent;
  padding: 8px 5px;
  font-size: 14px;
  line-height: 1.6;
  resize: none;
}
.cete_user_bubble .cete_edit_inline_acts { flex-wrap: wrap; padding-bottom: 4px; }
.cete_edit_inline_acts .cete_btn { border: none; font-weight: 500; min-height: 30px; }
.cete_edit_inline_acts .cete_btn:not(.cete_btn_primary) { color: var(--cete-fg-3); background: transparent; }
.cete_edit_inline_acts .cete_btn:not(.cete_btn_primary):hover { background: var(--cete-hover); }
.cete_user_bubble .cete_att_list:first-child { margin-top: 0; }

.cete_turn_head {
  position: relative;
  padding-inline-end: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 9px;
  min-height: 30px;
  margin-bottom: 6px;
  min-width: 0;
}
.cete_turn_body, .cete_user_text { font-size: max(14px, 1em); }
.cete_turn_body .cete_md { line-height: 1.72; }
.cete_turn_body .cete_md .cete_md_bot_chip { margin-inline: 6px; max-width: calc(100% - 12px); }
.cete_turn_name { overflow-wrap: anywhere; font-size: 14px; font-weight: 600; color: var(--cete-fg); }
.cete_turn_head > .cete_turn_time { margin-left: 0; white-space: nowrap; }
.cete_turn_time { margin-left: auto; font-size: 12px; color: var(--cete-fg-3); font-variant-numeric: tabular-nums; }
.cete_turn_body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.cete_streaming > .cete_md { display: inline; }
.cete_streaming > .cete_md > p:last-child { display: inline; }
/* Block markdown must not push the cursor onto its own empty line. */
.cete_streaming:has(> .cete_caret) > .cete_md > :is(ul,ol):last-child > li:last-child::after,
.cete_caret {
  content: '';
  display: inline-block;
  width: 7px;
  height: 14px;
  margin-left: 2px;
  vertical-align: -2px;
  background: var(--cete-accent);
  border-radius: 999px;
  animation: cete_caret 1s steps(1) infinite;
}
@keyframes cete_caret { 50% { opacity: 0; } }

.cete_reply_footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  min-height: 26px;
  margin-top: 4px;
}
/* The actions under a message wait in the space before the next one, so they add no height of their own. */
.cete_turn[data-role=bot]:has(+ .cete_turn[data-role=bot]) { margin-bottom: -14px; }
.cete_turn[data-role=user]:has(+ .cete_turn) { margin-bottom: -8px; }
.cete_turn > .cete_process { margin-bottom: 8px; }
.cete_turn:has(> .cete_process:not([open])) .cete_reply_footer > .cete_msg_meta > span:nth-child(n+2) { display: none; }
.cete_turn:has(> .cete_process:not([open])) .cete_reply_footer > .cete_msg_meta { opacity: 0.72; }
.cete_turn:hover .cete_reply_footer > .cete_msg_meta { opacity: 1; }
.cete_process { min-width: 0; max-width: 100%; }
/* Working and finished replies share this line, so nothing moves when a reply ends. */
.cete_process_line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  min-width: 0;
  color: var(--cete-fg-3);
  font-size: 13px;
  line-height: 1.5;
  list-style: none;
}
summary.cete_process_line { cursor: pointer; border-radius: 6px; }
.cete_process_line::-webkit-details-marker { display: none; }
.cete_process_line > * { flex: none; }
.cete_process_line > strong { color: var(--cete-fg-2); font-weight: 550; font-variant-numeric: tabular-nums; }
.cete_process_line > strong[data-waiting] { color: var(--cete-amber); }
.cete_process_line > span:not([class]) { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_process_target {
  flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-family: var(--cete-mono); font-size: 12px;
}
/* Pixel art needs more room than a line of text and turns uneven at 125%. Round shapes keep their form. */
.cete_process_line > :is(.cete_bubbles, .cete_swimmer) { overflow: visible; fill: var(--cete-wave); stroke: none; }
.cete_swimmer circle { fill: var(--cete-canvas); }
@media (prefers-reduced-motion: no-preference) {
  .cete_swimmer { animation: cete-swimmer 1.8s ease-in-out infinite; }
  .cete_swimmer path:first-child { transform-origin: 7px 8px; animation: cete-tail .5s ease-in-out infinite alternate; }
  /* The next step takes the place of the last one instead of just replacing its words. */
  .cete_process[data-live] > .cete_process_line > :is(strong, .cete_process_target) { animation: cete_in var(--cete-move) var(--cete-ease) both; }
  .cete_process[data-live] .cete_step { animation: cete_in var(--cete-move) var(--cete-ease) both; }
  .cete_bubbles circle { animation: cete-bubble 2.4s cubic-bezier(.3, 0, .5, 1) infinite both; }
  .cete_bubbles circle:nth-child(2) { animation-delay: -.8s; }
  .cete_bubbles circle:nth-child(3) { animation-delay: -1.6s; }
}
@keyframes cete-swimmer { 50% { transform: translate(1.5px, -.8px); } }
@keyframes cete-tail { from { transform: scaleX(.65); } }
@keyframes cete-bubble {
  from { transform: translateY(5px); opacity: 0; }
  25% { opacity: 1; }
  75% { opacity: .8; }
  to { transform: translateY(-9px); opacity: 0; }
}

/* ── Checklist and plan ─────────────────────────────────────────────────────── */
.cete_plan { border: 1px solid var(--cete-line); border-radius: 16px; background: var(--cete-surface); min-width: 0; }
.cete_todo { margin-bottom: 12px; width: min(100%, 540px); min-width: 0; }
.cete_todo > summary {
  display: flex; align-items: center; gap: 8px; min-height: 34px;
  border-radius: 10px; cursor: pointer; list-style: none; font-size: 13px; color: var(--cete-fg-3);
}
.cete_todo > summary::-webkit-details-marker { display: none; }
.cete_todo > summary > * { flex: none; }
.cete_todo > summary > strong { color: var(--cete-fg); font-weight: 600; }
/* Folded, it is one quiet line like the one above it. */
.cete_todo:not([open]):not(.cete_todo_docked) { width: fit-content; max-width: 100%; }
.cete_todo:not([open]) > summary > strong { color: var(--cete-fg-2); font-weight: 550; }
.cete_todo > summary > .cete_todo_current:empty { display: none; }
.cete_todo[open] > summary > .cete_todo_current:empty { display: block; }
.cete_todo_count { font-variant-numeric: tabular-nums; }
.cete_todo > summary > .cete_todo_current { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_todo[open] .cete_todo_current { visibility: hidden; }
.cete_todo > summary > svg:last-child { color: var(--cete-fg-4); transition: transform var(--cete-fast) ease; }
.cete_todo:not(.cete_todo_docked):not([open]) > summary > svg:last-child { transform: rotate(-90deg); }
.cete_todo > ol { list-style: none; margin: 0; padding: 3px 0; display: grid; gap: 2px; font-size: 14px; line-height: 1.5; }
.cete_todo li { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 10px; padding-block: 4px; color: var(--cete-fg-2); overflow-wrap: anywhere; }
.cete_todo li[data-status=in_progress] { color: var(--cete-fg); font-weight: 550; }
.cete_todo li[data-status=completed] { color: var(--cete-fg-3); }
.cete_todo_mark {
  box-sizing: border-box; width: 17px; height: 17px; margin-top: 2px; border-radius: 50%; corner-shape: round;
  display: grid; place-items: center; border: 1.6px dashed var(--cete-fg-4);
}
[data-status=in_progress] > .cete_todo_mark:not(.cete_spinner) { border-style: solid; border-color: var(--cete-accent); }
[data-status=in_progress] > .cete_spinner { border: 2px solid color-mix(in srgb, var(--cete-accent) 24%, transparent); border-top-color: var(--cete-accent); }
[data-status=completed] > .cete_todo_mark { border: 0; background: var(--cete-accent); color: var(--cete-on-accent); }
/* The same list stays by the composer while a direct reply is in progress. */
.cete_todo_docked {
  width: auto; margin: 0 auto 5px; max-width: var(--cete-content-width); position: relative;
  background: var(--cete-surface-2); border-radius: 10px;
}
.cete_todo_docked > summary { padding: 0 14px; min-height: 38px; gap: 10px; }
.cete_todo_docked > summary:hover { background: var(--cete-hover); }
.cete_todo_docked > summary > :is(.cete_todo_focus, .cete_todo_heading) {
  display: flex; align-items: center; min-width: 0; flex: 1; gap: 10px; font-weight: 550; color: var(--cete-fg-2);
}
.cete_todo_focus strong { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; font-weight: 500; }
.cete_todo_focus .cete_todo_mark { flex: none; margin: 0; height: 16px; width: 16px; }
.cete_todo_docked[open] > summary > .cete_todo_focus,
.cete_todo_docked:not([open]) > summary > .cete_todo_heading { display: none; }
.cete_todo_docked[open] > summary > svg:last-child { transform: rotate(180deg); }
.cete_todo_docked > ol {
  max-height: min(30dvh, 280px); overflow-y: auto; overscroll-behavior: contain;
  padding: 2px 14px 10px; font-size: 13px;
}
.cete_plan > header { display: flex; align-items: flex-start; gap: 9px; padding: 13px 16px; border-bottom: 1px solid var(--cete-line); }
.cete_plan > header > svg { flex: none; margin-top: 3px; color: var(--cete-accent); }
.cete_plan > header > strong { flex: 1; min-width: 0; font-size: 14px; font-weight: 600; line-height: 1.6; color: var(--cete-fg); overflow-wrap: anywhere; }
.cete_plan > header > span { flex: none; font-size: 12px; line-height: 22px; color: var(--cete-fg-3); }
.cete_plan_body { padding: 12px 16px 14px; }
.cete_plan > footer { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; padding: 12px 16px; border-top: 1px solid var(--cete-line); font-size: 13px; color: var(--cete-fg-3); }
.cete_streaming > .cete_plan { margin-top: 10px; }
.cete_process_failed { color: var(--cete-err); }
.cete_process_clock { margin-inline-start: auto; color: var(--cete-fg-4); font-size: 12px; font-variant-numeric: tabular-nums; }
.cete_process_line > svg { color: var(--cete-fg-4); transition: transform var(--cete-fast) ease; }
.cete_process:not([open]) > .cete_process_line > svg:last-child { transform: rotate(-90deg); }
.cete_process[open] > .cete_process_line, summary.cete_process_line:hover { color: var(--cete-fg-2); }
.cete_process_body { display: flex; flex-direction: column; min-width: 0; padding: 2px 0 6px 10px; margin-left: 5px; border-left: 1px solid var(--cete-line); }
.cete_process_body .cete_steps > div { max-height: min(48vh, 480px); overflow-y: auto; }
.cete_msg_actions, .cete_msg_meta { transition: opacity var(--cete-fast) ease; }
.cete_msg_actions .cete_icon_btn { width: 26px; height: 26px; }
@media (hover: hover) {
  .cete_icon_danger:hover:not(:disabled) { color: var(--cete-err); background: color-mix(in srgb, var(--cete-err) 10%, transparent); }
}
.cete_msg_meta {
  display: flex;
  flex-wrap: wrap;
  column-gap: 12px;
  min-width: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--cete-fg-3);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

/* Thinking and tool steps read as one list. */
.cete_think { align-self: stretch; min-width: 0; }
.cete_think_body {
  overflow-wrap: anywhere;
  margin: 2px 0 8px;
  padding: 0 8px 0 20px;
  font-size: 13px;
  line-height: 1.65;
  color: var(--cete-fg-3);
  white-space: pre-wrap;
  max-height: 260px;
  overflow-y: auto;
}
.cete_think_head + .cete_collapse .cete_think_body { margin-top: 0; }
.cete_process_body > .cete_think:only-child .cete_think_body { padding-left: 0; }
.cete_think_body[data-live='true'] { max-height: 150px; }

.cete_steps { display: flex; flex-direction: column; min-width: 0; max-width: 100%; }
.cete_step_head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 4px 0 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
/* A dot for each step. A failed one is a red square, so it also differs in shape. */
.cete_step_icon { width: 12px; height: 12px; flex: none; display: grid; place-items: center; }
.cete_step_icon::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--cete-fg-4); }
.cete_step[data-status='running'] .cete_step_icon::before, .cete_think[data-live='true'] .cete_step_icon::before {
  background: none; box-shadow: 0 0 0 1.5px var(--cete-fg-3);
}
.cete_step[data-waiting] .cete_step_icon::before { background: var(--cete-amber); box-shadow: none; }
.cete_step[data-status='queued'] .cete_step_icon::before { background: none; border: 1.5px dashed var(--cete-fg-4); box-sizing: border-box; width: 7px; height: 7px; }
.cete_step[data-status='declined'] .cete_step_icon::before { background: var(--cete-amber); border-radius: 2px; }
.cete_step[data-status='error'] .cete_step_icon::before { border-radius: 0; background: var(--cete-err); }
.cete_step[data-status='error'] .cete_step_name { color: var(--cete-err); }
.cete_step[data-waiting] .cete_step_dur { color: var(--cete-amber); }
.cete_step_head > svg { transition: transform var(--cete-fast) ease, opacity var(--cete-fast) ease; }
.cete_step_head[aria-expanded=true] > svg, .cete_step_head:has([aria-expanded=true]) > svg { transform: rotate(90deg); }
@media (hover: hover) {
  .cete_step_head:is(:hover, [aria-expanded=true]) .cete_step_name { color: var(--cete-fg); }
  .cete_step_head:not(:hover, :focus-visible, [aria-expanded=true], :has([aria-expanded=true])) > svg { opacity: 0.38; }
}
.cete_step[data-status='error'] .cete_step_dur { color: var(--cete-err); }
@media (prefers-reduced-motion: reduce), (forced-colors: active) {
  .cete_shell .cete_shimmer {
    animation: none;
    color: var(--cete-fg-2);
    -webkit-text-fill-color: currentColor;
    background: none;
  }
}
.cete_step_head > svg { flex: none; color: var(--cete-fg-3); }
.cete_step_name { font-size: 13px; color: var(--cete-fg-2); flex: none; max-width: 42%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_step_args {
  flex: 1;
  min-width: 0;
  font: 12px var(--cete-mono);
  color: var(--cete-fg-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_step_dur { font-size: 12px; color: var(--cete-fg-4); font-variant-numeric: tabular-nums; flex: none; }
.cete_step_body {
  min-width: 0;
  padding: 2px 4px 10px 20px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-wrap: anywhere;
}
.cete_step_body pre {
  margin: 0;
  font: 12px/1.65 var(--cete-mono);
  color: var(--cete-fg-2);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 220px;
  overflow-y: auto;
}
.cete_step_detail {
  border: 1px solid var(--cete-line);
  border-radius: 10px;
  padding: 6px 12px 9px;
  background: color-mix(in srgb, var(--cete-fg) 2%, transparent);
  font-size: 12px;
  color: var(--cete-fg-3);
}
.cete_step_detail > header, .cete_step_detail > footer { display: flex; align-items: center; gap: 5px; }
.cete_step_detail > header { justify-content: space-between; margin-bottom: 4px; }
.cete_step_detail > footer { justify-content: flex-end; margin-top: 5px; }
.cete_step_detail > pre + pre { margin-top: 7px; }
.cete_step_detail .cete_command_line { color: var(--cete-fg-3); }
.cete_step_detail > details { margin: 5px 0; }
.cete_step_detail summary { cursor: pointer; }
.cete_step_detail .cete_icon_btn { width: 25px; height: 25px; }
.cete_step[data-status=error] .cete_step_detail > footer { color: var(--cete-err); }

/* Diving indicator */
.cete_diving {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  height: 26px;
}
/* Attachments */
.cete_att_list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.cete_att_chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 260px;
  height: 28px;
  padding: 0 6px 0 9px;
  border-radius: 10px;
  background: var(--cete-canvas);
  box-shadow: inset 0 0 0 1px var(--cete-line-strong);
  color: var(--cete-fg-2);
  font-size: 12px;
  text-decoration: none;
}
.cete_att_chip > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_att_img {
  max-width: 240px;
  max-height: 180px;
  border-radius: 10px;
  display: block;
  cursor: zoom-in;
  box-shadow: inset 0 0 0 1px var(--cete-line);
}

/* ── Jump to bottom ─────────────────────────────────────────────────────────── */
.cete_jump {
  position: absolute;
  left: 50%;
  bottom: 132px;
  transform: translateX(-50%);
  width: 32px;
  height: 32px;
  border-radius: 50%;
  corner-shape: round;
  border: 0.5px solid var(--cete-line-strong);
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: var(--cete-shadow-overlay);
  z-index: 3;
  animation: cete_float_in var(--cete-fast) var(--cete-ease) both;
}

.cete_header_left > .cete_icon_btn { position: relative; }
.cete_header_left .cete_nav_unread { position: absolute; top: 2px; right: 1px; margin: 0; }
.cete_turn_head > .cete_chip[data-tone=agent] {
  color: var(--cete-fg-3);
  background: transparent;
  border: none;
  padding: 0;
}
.cete_profile_trigger {
  display: inline-flex;
  border: none;
  background: none;
  padding: 0;
  border-radius: 50%;
  cursor: pointer;
  transition: box-shadow var(--cete-fast) ease, scale var(--cete-fast) ease;
}
.cete_profile_trigger:hover { box-shadow: 0 0 0 3px var(--cete-hover); }
.cete_profile { width: min(360px, 100%); }
.cete_profile > div { padding: 18px; }
.cete_profile header { display: flex; align-items: center; gap: 10px; overflow-wrap: anywhere; }
.cete_profile header strong { flex: 1; font-size: 16px; }
.cete_profile p { font-size: 13px; line-height: 1.6; color: var(--cete-fg-2); overflow-wrap: anywhere; }
.cete_profile .cete_workspace_actions { justify-content: flex-start; margin-top: 16px; gap: 7px; flex-wrap: wrap; }
.cete_profile .cete_btn { padding-inline: 9px; }
/* Keep the portrait inside the thread. On narrow screens it shares the name line
   so the reply and file cards can use the full width. */
@media (min-width: 768px) {
  @container conversation (min-width: 460px) {
    .cete_turn:has(> .cete_turn_head > :is(.cete_profile_trigger, .cete_av)) {
      --portrait-column: 40px;
      padding-inline-start: var(--portrait-column);
    }
    .cete_turn_head > :is(.cete_profile_trigger, .cete_av) { position: absolute; inset-inline-start: calc(-1 * var(--portrait-column)); top: -3px; }
    .cete_turn_head:has(> :is(.cete_profile_trigger, .cete_av)) { min-height: 24px; margin-bottom: 3px; }
  }
}
@container conversation (max-width: 440px) {
  .cete_shell .cete_edit_inline textarea.cete_textarea { font-size: 16px; }
  .cete_process_line { min-height: 36px; }
  .cete_step_head { gap: 6px; min-height: 40px; }
  .cete_step_head[aria-expanded=true] { height: auto; padding-block: 6px; }
  .cete_step_head[aria-expanded=true] .cete_step_args { display: none; }
  .cete_step_head[aria-expanded=true] .cete_step_name { white-space: normal; overflow-wrap: anywhere; max-width: none; flex: 1; }
  .cete_step_body { padding: 2px 0 8px; }

  .cete_header_actions .cete_member_count { display: none; }
  .cete_header { padding-inline: 7px; }
  .cete_header_left > .cete_icon_btn { flex: none; }
}

/* With a mouse, the actions wait for the pointer. Touch screens always show them. */
@media (hover: hover) and (pointer: fine) {
  .cete_turn:not(:hover, :focus-within) .cete_msg_actions,
  .cete_turn:not(:hover, :focus-within, :has(> .cete_process)) .cete_msg_meta { opacity: 0; }
}

.cete_jump:has(span) { width: auto; gap: 5px; padding: 0 12px; border-radius: 16px; color: var(--cete-accent); }
`
