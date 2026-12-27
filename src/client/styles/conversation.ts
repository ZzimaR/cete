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
  height: max(52px, var(--dsh-frame-top-clearance, 52px));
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
:root[data-cete-desktop='true']:not([data-cete-mac='true']) .cete_preview_bar {
  padding-right: 148px;
}
:root[data-cete-desktop='true'][data-cete-mac='true'] .cete_shell {
  --dsh-frame-leading-clearance: 78px;
}
.cete_shell[data-sidebar='false'] .cete_header {
  padding-left: max(12px, var(--dsh-frame-leading-clearance, 12px));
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
.cete_header_more .cete_pop_menu hr { border: none; border-top: 1px solid var(--cete-line); margin: 4px; }
.cete_header_more .cete_pop_menu .cete_pop_opt { padding: 9px 11px; font-size: 13px; flex-direction: row; align-items: center; gap: 10px; }
.cete_header_more .cete_pop_menu .cete_pop_opt svg { color: var(--cete-fg-3); }
.cete_header_more .cete_pop_menu { width: max-content; max-height: min(440px, 72vh); overflow: auto; }
.cete_header .cete_mode_pill[data-mode] {
  min-height: 28px; background: transparent; color: var(--cete-fg-2); border: 0;
  white-space: nowrap; font-size: 12px; gap: 5px; padding: 0 7px;
}
.cete_header .cete_mode_pill[data-mode]:hover { background: var(--cete-hover); }
.cete_header_actions .cete_activity_toggle { position: relative; }
.cete_activity_toggle > svg { transform: scaleX(-1); }
.cete_archived_notice { display:flex; align-items:center; justify-content:center; gap:14px; padding:14px; }
.cete_header_actions .cete_activity_toggle[aria-expanded=true] { color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_header_actions .cete_tab_count { position: absolute; right: -4px; top: -3px; color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_title_form { display: flex; min-width: 0; align-items: center; }
.cete_title_form input { width: min(36cqw, 360px); border-radius: 8px; background: var(--cete-surface);
  border: 1px solid var(--cete-accent); color: var(--cete-fg); font: inherit; padding: 6px 9px; }
.cete_panel_glyph { display: none; }
.cete_header_more { position: relative; }
.cete_header_more > summary { list-style: none; cursor: pointer; font-size: 20px; }
.cete_header_more > summary::-webkit-details-marker { display: none; }
.cete_header_more > .cete_pop_menu { left: auto; right: 0; min-width: 174px; }
.cete_header_actions { display: flex; align-items: center; gap: 2px; flex: none; }
.cete_member_stack { display: flex; align-items: center; margin-right: 6px; }
.cete_member_stack_item {
  display: inline-flex;
  border-radius: 8px;
  box-shadow: 0 0 0 2px var(--dsw-alias-bg-base, #fff);
}
.cete_member_stack_item + .cete_member_stack_item { margin-left: -6px; }

.cete_banner {
  margin: 0 auto 8px;
  width: min(var(--cete-content-width), calc(100% - 32px));
  padding: 8px 8px 8px 12px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--cete-err);
  background: color-mix(in srgb, var(--cete-err) 9%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--cete-err) 20%, transparent);
  flex: none;
}
.cete_banner > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cete_banner .cete_icon_btn { color: inherit; }

.cete_scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-anchor: none;
  /* With the 8px gutters, the thread keeps the same edges as the composer whether or not it scrolls. */
  scrollbar-gutter: stable both-edges;
  padding: 8px 16px 24px;
}
.cete_thread {
  max-width: var(--cete-content-width);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-top: 12px;
}

.cete_guide_link {
  margin-left: auto; display: inline-flex; align-items: center; gap: 5px; padding: 5px 8px;
  font: inherit; font-size: 12px; color: var(--cete-fg-2); cursor: pointer;
  background: transparent; border: none; border-radius: 8px; -webkit-app-region: no-drag;
}
.cete_guide_link:hover { background: var(--cete-hover); color: var(--cete-accent); }
.cete_guide { max-width: 660px; margin: 22px auto; }
.cete_guide h3 { display: flex; align-items: center; gap: 7px; }
.cete_guide_room { margin: 18px 0 0; width: 100%; overflow-wrap: anywhere; }
.cete_guide h3 { font-size: 14px; margin: 24px 0 10px; overflow-wrap: anywhere; }
.cete_guide_grid, .cete_guide .cete_starters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr)); gap: 8px; margin: 0; }
.cete_starters { margin-top: 12px; width: min(100%, 420px); display: flex; flex-direction: column; gap: 7px; }
.cete_guide .cete_starters { width: 100%; }
.cete_starters > small { grid-column: 1 / -1; font-size: 12px; color: var(--cete-fg-3); margin-top: 4px; }
.cete_starter {
  display: flex; align-items: center; gap: 12px; padding: 11px 14px; border: 1px solid var(--cete-line);
  border-radius: 13px; font: inherit; text-align: left; background: var(--cete-surface);
  color: var(--cete-fg); cursor: pointer; transition: border-color .16s ease, background .16s ease, transform .18s ease, box-shadow .18s ease;
}
.cete_starter:not(:disabled):hover {
  border-color: color-mix(in srgb,var(--cete-brand, var(--cete-accent)) 36%,var(--cete-line-strong));
  background: color-mix(in srgb,var(--cete-brand, var(--cete-accent)) 3%,var(--cete-surface));
  transform: translateY(-2px);
  box-shadow: 0 8px 20px -10px rgba(0, 0, 0, 0.14);
}
.cete_starter:not(:disabled):hover > svg { transform: translateX(2px); color: var(--cete-accent); }
.cete_starter:disabled { cursor: default; opacity: .66; }
.cete_starter > svg { margin-left: auto; color: var(--cete-fg-3); flex: none; transition: transform .16s ease, color .16s ease; }
.cete_starter b { font-size: 14px; font-weight: 600; }
.cete_starter small { display: block; color: var(--cete-fg-3); font-size: 12px; margin-top: 3px; }
.cete_guide_icon { display: grid; place-items: center; flex: none; width: 33px; height: 33px; border-radius: 10px; color: var(--cete-accent); background: color-mix(in srgb,currentColor 10%,transparent); }
.cete_starter[data-mode=parallel] .cete_guide_icon { color: var(--cete-peach); }
.cete_starter[data-mode=review] .cete_guide_icon { color: var(--cete-accent); }
@media (max-height: 800px), (max-width: 767px) {
  .cete_thread .cete_hero { margin-top: 8px; }
  .cete_starter { padding: 8px 10px; }
}
/* ── Empty / hero ───────────────────────────────────────────────────────────── */
.cete_tide {
  position: relative; width: 100%; height: 124px; color: var(--cete-accent);
  display: grid; place-items: center; isolation: isolate;
  background: radial-gradient(ellipse closest-side, var(--cete-accent-soft), transparent);
}
.cete_tide > svg {
  position: absolute; width: 100%; max-height: 100%; pointer-events: none;
  mask-image: linear-gradient(90deg, transparent, black 18% 82%, transparent);
}
.cete_tide > .cete_av {
  box-shadow: 0 0 0 6px var(--cete-canvas), 0 0 0 7px color-mix(in srgb, var(--cete-av-bg, var(--cete-brand)) 40%, var(--cete-line-strong)),
    0 12px 35px -10px color-mix(in srgb, var(--cete-av-bg, #334155) 55%, transparent);
  transition: transform .28s cubic-bezier(.2, .8, .2, 1), box-shadow .28s ease;
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .cete_tide:hover > .cete_av { transform: translateY(-3px) scale(1.03); }
}
@media (prefers-reduced-motion: no-preference) {
  .cete_tide_wave {
    animation: cete-tide-swell calc(6.5s + var(--i, 0) * 0.7s) ease-in-out infinite alternate;
    animation-delay: calc(var(--i, 0) * -0.55s);
  }
  .cete_tide_fish {
    animation: cete-fish-swim calc(5.2s + var(--i, 0) * 0.85s) ease-in-out infinite;
    animation-delay: calc(var(--i, 0) * -1.1s);
  }
  .cete_tide_fish[data-dir='left'] {
    animation-name: cete-fish-swim-left;
  }
  .cete_tide_spark {
    transform-box: fill-box;
    transform-origin: center;
    animation: cete-spark-twinkle calc(3.2s + var(--i, 0) * 0.9s) ease-in-out infinite;
    animation-delay: calc(var(--i, 0) * -1.4s);
  }
  .cete_tide_bubble {
    animation: cete-bubble-rise calc(4.2s + var(--i, 0) * 0.65s) ease-in-out infinite;
    animation-delay: calc(var(--i, 0) * -0.8s);
  }
}
@keyframes cete-tide-swell {
  0% { transform: translateY(-2.5px); }
  100% { transform: translateY(2.5px); }
}
@keyframes cete-fish-swim {
  0%, 100% { transform: translate(0, 0); }
  25% { transform: translate(7px, -2.5px); }
  50% { transform: translate(12px, 1px); }
  75% { transform: translate(5px, 2.5px); }
}
@keyframes cete-fish-swim-left {
  0%, 100% { transform: translate(0, 0); }
  25% { transform: translate(-7px, 2.5px); }
  50% { transform: translate(-12px, -1px); }
  75% { transform: translate(-5px, -2.5px); }
}
@keyframes cete-spark-twinkle {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.15); }
}
@keyframes cete-bubble-rise {
  0%, 100% { transform: translateY(2px); opacity: 0.3; }
  50% { transform: translateY(-5px); opacity: 0.82; }
}
.cete_hero {
  width: 100%;
  margin: clamp(14px, 10vh, 105px) auto 0;
  max-width: 604px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
}
.cete_hero > .cete_av { margin-bottom: 6px; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08), inset 0 -4px 0 rgba(0,0,0,0.16), 0 10px 30px -12px var(--cete-av-bg, #334155); }
.cete_hero .cete_welcome_actions + .cete_text_action { align-self: center; margin: 2px auto 0; }
.cete_connect {
  width: 100%; display: grid; gap: 14px; padding: 18px; margin-top: 14px; text-align: start;
  border: 1px solid color-mix(in srgb, var(--cete-brand) 45%, var(--cete-line)); border-radius: 16px; background: var(--cete-surface);
}
.cete_connect header { display: flex; align-items: center; gap: 12px; }
.cete_connect header > div { flex: 1; min-width: 0; }
.cete_connect header b { font-size: 15px; font-weight: 600; }
.cete_connect header small { display: block; margin-top: 3px; font-size: 13px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_connect .cete_btn { flex: none; }
.cete_connect_form { display: grid; gap: 10px; }
.cete_connect_form small, .cete_connect_reason { font-size: 12.5px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_connect_form small .cete_text_action { margin-inline-start: 6px; }
.cete_connect_fields { display: flex; flex-wrap: wrap; gap: 8px; }
.cete_connect_fields .cete_input { height: 38px; }
.cete_connect_fields select { flex: 0 1 170px; min-width: 0; }
.cete_connect_fields input { flex: 1 1 200px; min-width: 0; }
.cete_connect_fields .cete_btn { height: 38px; }
.cete_connect_problem .cete_text_action { min-height: 0; }
.cete_connect_problem { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 13px; line-height: 1.5; color: var(--cete-err); }
.cete_connect_dialog { width: min(560px, 100%); }
.cete_connect_dialog .cete_hint { margin: 0 0 14px; }
.cete_start_path { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; width: min(420px, 100%); }
.cete_start_path label { width: 100%; text-align: left; font-size: 13px; }
.cete_start_path input { margin-top: 8px; width: 100%; }
.cete_hero_title { font-size: clamp(21px, 4cqi, 26px); font-weight: 680; letter-spacing: -.025em; overflow-wrap: anywhere; }
.cete_hero .cete_starters { width: 100%; gap: 12px; margin-top: 18px; }
.cete_hero .cete_starter { border-radius: 16px; padding: 14px; }
.cete_hero .cete_guide_icon { width: 37px; height: 37px; border-radius: 12px; }
.cete_hero .cete_starter[data-mode=chat] .cete_guide_icon { color: var(--cete-sky); }
.cete_hero .cete_starters > small { font-size: 12px; }
@container conversation (min-width: 610px) {
  .cete_hero .cete_starters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .cete_hero .cete_starter {
    display: grid; grid-template-columns: 1fr auto; gap: 15px 6px;
    align-content: start; position: relative; padding: 17px;
    box-shadow: 0 6px 16px -10px #020a1926;
  }
  .cete_hero .cete_starter > svg { grid-area: 1 / 2; }
  .cete_hero .cete_starter > span:nth-child(2) { grid-column: 1 / -1; line-height: 1.55; }
  .cete_hero .cete_starter b { font-size: 15px; }
}
@media (max-height: 760px), (max-width: 767px) {
  .cete_tide { height: 88px; }
  .cete_hero .cete_starters { gap: 7px; margin-top: 6px; }
  .cete_hero .cete_starter { padding: 10px 12px; gap: 9px; }
}
/* Connecting a model comes first, so its card and the starters share the first screen. */
@media (max-height: 940px) {
  .cete_hero:has(.cete_connect) { margin-top: clamp(0px, 100vh - 815px, 60px); gap: 8px; }
  .cete_hero:has(.cete_connect) .cete_tide { height: 84px; }
  .cete_hero:has(.cete_connect) .cete_connect { margin-top: 8px; }
}
/* Reserve space for all three actions above the composer on short screens. */
@media (max-height: 750px) {
  @container conversation (width < 610px) {
    .cete_hero:has(.cete_hero_members) { gap: 6px; margin-top: 0; }
    .cete_hero:has(.cete_hero_members) .cete_tide { display: none; }
    .cete_hero .cete_starter { padding: 7px 12px; }
  }
}
@media (max-height: 590px) {
  .cete_tide { display: none; }
}
.cete_hero_desc { text-wrap: balance; overflow-wrap: anywhere; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); max-width: 420px; }
.cete_hero_members { display: flex; max-width: 100%; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 2px; }
.cete_hero_member {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px 3px 3px;
  border-radius: 8px;
  font-size: 12px;
  color: var(--cete-fg-2);
  background: var(--cete-subtle);
}
.cete_suggest {
  margin-top: 19px;
  width: fit-content; max-width: 100%;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.cete_suggest_item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 14px;
  border-radius: 12px;
  border: 0;
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.cete_suggest_item svg { color: var(--cete-accent); flex: none; }
.cete_suggest_item::after { content: '↗'; color: var(--cete-fg-3); margin-left: auto; opacity: 0; }
.cete_suggest_item:is(:hover,:focus-visible):not(:disabled)::after { opacity: 1; }
.cete_suggest:has(:disabled) { display: none; }
@media (hover: hover) {
  .cete_suggest_item:hover:not(:disabled) { background: var(--cete-hover); color: var(--cete-fg); border-color: var(--cete-line-strong); }
}
.cete_suggest_item:disabled { opacity: 0.5; cursor: not-allowed; }

/* ── Turns ──────────────────────────────────────────────────────────────────── */
.cete_turn { display: flex; flex-direction: column; min-width: 0; animation: cete_in 0.22s ease-out both; }
@keyframes cete_in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: none; }
}
.cete_turn[data-role='user'] { align-items: flex-end; }

.cete_user_bubble {
  max-width: min(78%, 620px);
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--dsw-specific-bubble, color-mix(in srgb, var(--cete-fg) 6%, transparent));
  color: var(--cete-fg);
  line-height: 1.6;
}
.cete_user_text { white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_quote_card {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: min(74%, 440px);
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
  transition: background .14s ease, border-color .14s ease, color .14s ease;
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
.cete_quote_card_sep {
  flex: none;
  color: var(--cete-fg-3);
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
  border-radius: 14px;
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
  border-radius: 14px;
  transition: border-color .16s;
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
.cete_edit_inline_acts .cete_btn { border: none; border-radius: 9px; font-weight: 500; min-height: 30px; }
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
.cete_turn[data-role='bot'][data-room='true'] {
  background: var(--cete-surface);
  border: 1px solid var(--cete-line);
  border-radius: 16px;
  padding: 14px 18px 12px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.025);
  transition: border-color .16s ease;
}
.cete_turn[data-role='bot'][data-room='true']:hover {
  border-color: var(--cete-line-strong);
}
.cete_turn[data-role='bot'][data-room='true'][data-live='true'] {
  border-color: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 36%, var(--cete-line));
}
.cete_turn[data-role='bot'][data-room='true'] .cete_turn_head {
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid color-mix(in srgb, var(--cete-line) 70%, transparent);
}
.cete_turn[data-role='bot'][data-room='true'] .cete_turn_time {
  margin-left: auto;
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
.cete_turn_body > .cete_md,
.cete_streaming { padding-left: 1px; }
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
  border-radius: 1px;
  animation: cete_caret 1s steps(1) infinite;
}
.cete_streaming > .cete_md:not(:has(> p:last-child)) + .cete_caret { display: none; }
@keyframes cete_caret { 50% { opacity: 0; } }

.cete_permission_notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  border-inline-start: 3px solid var(--cete-err);
  background: color-mix(in srgb, var(--cete-err) 6%, transparent);
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.cete_permission_notice > span { flex: 1 1 280px; min-width: 0; }
.cete_permission_notice strong { display: block; }

.cete_reply_footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 8px;
}
.cete_turn > .cete_process { margin-bottom: 10px; }
.cete_turn:has(> .cete_process:not([open])) .cete_reply_footer > .cete_msg_meta { display: none; }
.cete_reply_preference { cursor: pointer; }
.cete_reply_preference input { accent-color: var(--cete-accent); width: 17px; height: 17px; }
.cete_pref_hint { font-size: 13px; color: var(--cete-fg-3); line-height: 1.6; }
.cete_process { min-width: 0; max-width: 100%; }
.cete_process[open] { width: 100%; }
.cete_process > summary {
  display: inline-flex;
  max-width: 100%;
  line-height: 1.5;
  overflow-wrap: anywhere;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  cursor: pointer;
  color: var(--cete-fg-3);
  font-size: 12px;
  list-style: none;
}
.cete_process > summary > svg { flex: none; }
.cete_process > summary > span, .cete_steps_toggle_label { min-width: 0; word-break: keep-all; overflow-wrap: anywhere; }
.cete_process > summary::-webkit-details-marker { display: none; }
.cete_process > summary:hover, .cete_process[open] > summary { color: var(--cete-fg-2); }
.cete_process:not([open]) summary > svg:last-child { transform: rotate(-90deg); }
.cete_process_body {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
  margin: 4px 0 6px 6px;
  padding: 1px 0 1px 15px;
  border-inline-start: 1px solid var(--cete-line);
}
.cete_process_body .cete_think_body { border: 0; padding: 0 0 4px 19px; }
.cete_process_body > .cete_think_body { padding-left: 0; }
.cete_process_body .cete_step_head { padding-inline: 0 4px; gap: 6px; }
.cete_process_body .cete_step_icon { width: 14px; }
.cete_process_body .cete_steps { min-height: 0; }
.cete_process_body .cete_steps > div { max-height: min(48vh, 480px); overflow-y: auto; }
.cete_msg_actions,
.cete_msg_actions:focus-within { opacity: 1; }
.cete_msg_actions .cete_icon_btn { width: 26px; height: 26px; }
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

/* Thinking block */
.cete_think { align-self: stretch; min-width: 0; }
.cete_think_head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 8px 0 6px;
  margin-left: -6px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  max-width: 100%;
}
@media (hover: hover) {
  .cete_think_head:hover { background: var(--cete-hover); color: var(--cete-fg-2); }
}
.cete_diving > svg, .cete_think_head > svg:first-child { color: var(--cete-fg-3); }
.cete_think_timer { font-size: 11.5px; color: var(--cete-fg-4); font-variant-numeric: tabular-nums; }
.cete_think_chev { transition: transform 0.15s ease; transform: rotate(-90deg); opacity: 0.7; }
.cete_think[data-open='true'] .cete_think_chev { transform: none; }
.cete_think_body {
  overflow-wrap: anywhere;
  margin: 6px 0 2px 1px;
  padding: 2px 0 2px 14px;
  border-left: 2px solid var(--cete-line-strong);
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--cete-fg-3);
  white-space: pre-wrap;
  max-height: 260px;
  overflow-y: auto;
}
.cete_think_body[data-live='true'] {
  max-height: 150px;
}

/* Tool steps */
.cete_steps {
  display: flex;
  flex-direction: column;
  min-width: 0;
  max-width: 100%;
}
.cete_steps_toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 5px 12px 5px 10px;
  flex-wrap: wrap;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
@media (hover: hover) {
  .cete_steps_toggle:hover { background: var(--cete-hover); color: var(--cete-fg-2); }
}
.cete_steps_toggle_label { color: var(--cete-fg-3); flex: 0 1 auto; min-width: 0; line-height: 1.45; }
.cete_steps_toggle > svg { flex: none; }
.cete_steps_toggle { flex-wrap: nowrap; }
.cete_steps_scroll {
  max-height: 280px;
  overflow-y: auto;
}
.cete_step_head { border-radius: 6px; }
.cete_step_head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 34px;
  padding: 0 12px 0 10px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
@media (hover: hover) {
  .cete_step_head:hover { background: var(--cete-hover); }
}
.cete_step_icon {
  width: 18px;
  height: 18px;
  border-radius: 6px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--cete-fg-3);
}
.cete_step[data-status='error'] .cete_step_dur { color: var(--cete-err); }
.cete_step .cete_step_name.cete_shimmer { color: transparent; font-family: inherit; }
@media (prefers-reduced-motion: reduce), (forced-colors: active) {
  .cete_shell .cete_shimmer, .cete_step .cete_step_name.cete_shimmer {
    animation: none;
    color: var(--cete-fg-2);
    -webkit-text-fill-color: currentColor;
    background: none;
  }
}
.cete_step[data-status='error'] .cete_step_icon { color: var(--cete-err); background: color-mix(in srgb, var(--cete-err) 12%, transparent); }
.cete_step_head > svg { flex: none; color: var(--cete-fg-3); }
.cete_step_name { font-size: 12.5px; color: var(--cete-fg-3); flex: none; max-width: 42%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_step_args {
  min-width: 0;
  font-size: 12.5px;
  color: var(--cete-fg-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_step_dur { font-size: 11.5px; color: var(--cete-fg-4); font-variant-numeric: tabular-nums; flex: none; }
.cete_step[data-status=done] button.cete_step_head[aria-expanded=false]:not(:hover):not(:focus-visible) .cete_step_dur { display: none; }
.cete_step_body {
  min-width: 0;
  padding: 2px 6px 10px 20px;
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
  border-radius: 11px;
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
  border-radius: 8px;
  background: var(--dsw-alias-bg-base, #fff);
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
  box-shadow: 0 6px 18px -6px rgba(0, 0, 0, 0.25);
  z-index: 3;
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
  border-radius: 8px;
  cursor: pointer;
}
.cete_profile { width: min(360px, 92vw); padding: 0; background: var(--cete-surface); border: 1px solid var(--cete-line); color: var(--cete-fg); border-radius: 14px; }
.cete_profile::backdrop { background: #08090635; }
.cete_profile > div { padding: 18px; }
.cete_profile header { display: flex; align-items: center; gap: 10px; overflow-wrap: anywhere; }
.cete_profile header strong { flex: 1; font-size: 16px; }
.cete_profile p { font-size: 13px; line-height: 1.6; color: var(--cete-fg-2); overflow-wrap: anywhere; }
.cete_profile .cete_workspace_actions { justify-content: flex-start; margin-top: 16px; gap: 7px; flex-wrap: wrap; }
.cete_profile .cete_btn { padding-inline: 9px; }
@container conversation (min-width: 460px) {
  .cete_turn[data-role=bot]:not([data-room=true]):has(> .cete_turn_head > :is(.cete_profile_trigger, .cete_av)) { padding-inline-start: 40px; }
  .cete_turn[data-role=bot]:not([data-room=true]) > .cete_turn_head > :is(.cete_profile_trigger, .cete_av) { position: absolute; inset-inline-start: -40px; top: 0; }
}
@container conversation (max-width: 440px) {
  .cete_shell .cete_edit_inline textarea.cete_textarea { font-size: 16px; }
  .cete_think_head { min-height: 36px; }
  .cete_process_body { padding-left: 10px; margin-left: 4px; }
  .cete_steps_toggle { min-height: 38px; gap: 4px 6px; }
  .cete_step > button.cete_step_head { gap: 6px; padding-inline: 8px; min-height: 40px; }
  .cete_step > button.cete_step_head[aria-expanded=true] { height: auto; padding-block: 6px; }
  .cete_step_head[aria-expanded=true] .cete_step_args { display: none; }
  .cete_step_head[aria-expanded=true] .cete_step_name { white-space: normal; overflow-wrap: anywhere; max-width: none; flex: 1; }
  .cete_step_body { padding: 2px 0 8px; }

  .cete_header_actions .cete_member_count { display: none; }
  .cete_header { padding-inline: 7px; }
  .cete_header_left > .cete_icon_btn { flex: none; }
}

.cete_msg_actions .cete_remember_btn {
  width: auto;
  gap: 4px;
  padding: 0 6px;
  font-size: 12px;
}
@media (hover: hover) and (pointer: fine) {
  .cete_turn:not(:last-child):not(:hover):not(:focus-within) .cete_msg_actions { opacity: 0; }
}
@media (max-width: 767px) {
  .cete_remember_btn span { display: none; }
}

.cete_jump:has(span) { width: auto; gap: 5px; padding: 0 12px; border-radius: 18px; color: var(--cete-accent); }
`
