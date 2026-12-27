export const composerStyles = `
/* ── Composer ───────────────────────────────────────────────────────────────── */
.cete_composer_wrap {
  flex: none;
  padding: 4px 24px 6px;
  position: relative;
}
.cete_composer_wrap:has(.cete_bg_steer_form) .cete_telemetry { display: none; }
.cete_default_mark {
  margin-inline-start: 4px; padding: 1px 6px; border-radius: 6px; background: var(--cete-subtle); color: var(--cete-fg-3);
  font-size: 11px; font-style: normal; font-weight: 500;
}
.cete_telemetry {
  position: relative; max-width: var(--cete-content-width); margin-inline: auto; container-type: inline-size;
  color: var(--cete-fg-3); font-size: 12px; font-variant-numeric: tabular-nums;
  display: flex; align-items: center; gap: clamp(4px, 1.5vw, 12px); min-height: 30px; padding: 3px 9px 0 3px; white-space: nowrap;
}
.cete_telemetry > span, .cete_meter span { display: inline-flex; gap: 5px; align-items: center; }
.cete_telemetry .cete_meter_space { flex: 1; }
.cete_meter {
  display: flex; align-items: center; padding: 4px 6px; min-height: 24px;
  border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; font: inherit;
}
.cete_meter span[data-pressure=true] { color: var(--cete-amber); }
.cete_meter:is(:hover,[aria-expanded=true]) { color: var(--cete-accent); background: var(--cete-hover); }
.cete_meter_card {
  position: absolute; z-index: 18; left: 0; bottom: calc(100% + 2px); width: min(100%, 300px); white-space: normal;
  padding: 16px; box-sizing: border-box; max-height: min(580px, 75dvh); overflow-y: auto; overscroll-behavior: contain;
  background: var(--cete-surface); border: 1px solid var(--cete-line); border-radius: 16px;
  box-shadow: 0 2px 5px #19181508, 0 10px 30px -10px #19181530;
  display: grid; gap: 12px; color: var(--cete-fg-2); font-size: 13px; line-height: 1.5;
}
.cete_meter_card :is(header,footer,li) { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.cete_meter_card strong { color: var(--cete-fg); font-size: 14px; font-weight: 600; }
.cete_meter_card header > span { color: var(--cete-fg-3); font-size: 12px; }
.cete_meter_card header[data-pressure=true] :is(strong,span) { color: var(--cete-amber); }
.cete_meter_card p { color: var(--cete-fg-3); font-size: 12px; line-height: 1.55; margin: 0; }
.cete_meter_bar { display: flex; height: 6px; gap: 2px; overflow: hidden; border-radius: 6px; background: var(--cete-line); }
.cete_meter_bar i { min-width: 2px; }
.cete_meter_card ul { display: grid; gap: 7px; margin: 0; padding: 0; list-style: none; }
.cete_meter_card li { justify-content: flex-start; }
.cete_meter_card li > i { width: 8px; height: 8px; border-radius: 50%; background: var(--cete-line-strong); }
.cete_meter_card li > b { margin-inline-start: auto; color: var(--cete-fg-2); font-weight: 450; font-variant-numeric: tabular-nums; }
/* One ink in three strengths. The labels carry the meaning. */
.cete_meter_card i[data-band="0"] { background: var(--cete-fg); }
.cete_meter_card i[data-band="1"] { background: color-mix(in srgb, var(--cete-fg) 60%, var(--cete-surface)); }
.cete_meter_card i[data-band="2"] { background: color-mix(in srgb, var(--cete-fg) 34%, var(--cete-surface)); }
.cete_meter_card > .cete_btn { justify-content: center; width: 100%; }
.cete_meter_card footer { color: var(--cete-fg-3); font-size: 12px; }
.cete_meter_card footer button { display: inline-flex; align-items: center; gap: 2px; }
@media (prefers-reduced-motion: no-preference) {
  .cete_meter_card { animation: cete-meter-open var(--cete-fast) ease-out; }
  .cete_meter { transition: color var(--cete-fast), background var(--cete-fast); }
}
@keyframes cete-meter-open { from { opacity: .2; transform: translateY(4px); } }
@container (max-width: 570px) {
  .cete_telemetry:has(.cete_meter_cache) .cete_meter_draft { display: none; }
}
@container (max-width: 450px) {
  .cete_telemetry .cete_meter_cache, .cete_telemetry .cete_meter_draft:not(:nth-last-child(2)) { display: none; }
}
@container (max-width: 350px) {
  .cete_telemetry .cete_meter_space ~ span:not(:last-child) { display: none; }
}
@container (max-width: 240px) {
  .cete_telemetry > span { display: none; }
}
.cete_composer_wrap::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: -24px;
  height: 24px;
  background: linear-gradient(180deg, transparent, var(--dsw-alias-bg-base, #fff));
  pointer-events: none;
}
.cete_composer {
  container-type: inline-size;
  position: relative;
  max-width: var(--cete-content-width);
  margin: 0 auto;
  padding: 14px 12px 11px 18px;
  border-radius: 16px;
  border: 1px solid color-mix(in srgb, var(--cete-fg) 14%, transparent);
  background: var(--cete-surface);
  box-shadow: 0 2px 5px #19181505, 0 8px 24px -12px #19181518;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color var(--cete-move) ease, box-shadow var(--cete-move) ease;
}
.cete_composer:focus-within {
  border-color: var(--cete-accent-ring);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--cete-accent) 6%, transparent),
    0 8px 30px -10px #1716131a;
}
.cete_composer[data-drag='true'] {
  border-style: dashed;
  border-color: var(--cete-accent);
  background: color-mix(in srgb, var(--cete-accent) 5%, var(--cete-surface));
}
.cete_composer > .cete_att_list { margin: 0 0 4px; }
.cete_quote_row { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
/* A name and about a dozen characters. The title holds the whole passage. */
.cete_reply_bar {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: min(100%, 230px);
  height: 29px;
  padding: 0 6px 0 10px;
  border-radius: 999px;
  background: var(--cete-rail);
  border: 1px solid var(--cete-line);
  color: var(--cete-fg-2);
  font-size: 13px;
  line-height: 1;
  min-width: 0;
}
.cete_reply_bar_icon {
  flex: none;
  color: var(--cete-fg-2);
  display: inline-flex;
  align-items: center;
}
.cete_reply_bar_who {
  flex: none;
  font-weight: 550;
  color: var(--cete-fg);
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_reply_bar_text {
  flex: 1;
  min-width: 0;
  color: var(--cete-fg-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_reply_bar_close {
  flex: none;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--cete-fg-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_reply_bar_close:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_queue_quote {
  color: var(--cete-fg-3);
  font-weight: 500;
}
.cete_composer_input {
  width: 100%;
  min-height: 24px;
  max-height: 220px;
  padding: 2px 0;
  border: none;
  outline: none;
  resize: none;
  background-color: transparent !important;
  color: var(--cete-fg);
  font: inherit;
  font-size: 14px;
  line-height: 1.6;
}
.cete_shell .cete_composer_input:focus-visible { outline: none; }
.cete_composer_input::placeholder { color: color-mix(in srgb, var(--cete-fg-3) 92%, var(--cete-surface)); }
.cete_composer_foot { display: flex; align-items: center; gap: 6px; margin-left: -6px; min-height: 36px; }
.cete_composer_tools { display: flex; align-items: center; gap: 4px; min-width: 0; }
.cete_composer_foot:has(.cete_model_picker) .cete_composer_tools { flex: none; }
.cete_composer_tools > .cete_pop_anchor { flex: none; display: inline-flex; align-items: center; gap: 4px; }
.cete_composer_tools:has(.cete_dispatch_tag) { flex-wrap: wrap; row-gap: 4px; }
.cete_composer_foot > .cete_composer_right { margin-inline-start: auto; flex: none; }
.cete_composer_foot:has(.cete_model_picker) > .cete_composer_right { margin-inline-start: 2px; }
.cete_composer_foot:has(:is(.cete_project_access,.cete_dispatch_tag,.cete_shortcut,.cete_stop_run)) .cete_composer_hint { display: none; }
.cete_model_picker {
  margin-inline-start: auto; display: inline-flex; align-items: center; min-width: 0;
  border-radius: 16px; border: 1px solid transparent;
}
.cete_model_picker:is(:hover,:focus-within), .cete_composer_foot:has(.cete_model_menu:popover-open) .cete_model_picker {
  border-color: var(--cete-line);
}
.cete_model_picker button, .cete_project_access {
  display: inline-flex; align-items: center; flex: none; gap: 5px; padding: 0 8px;
  height: 30px; border: 0; border-radius: 16px;
  background: transparent; color: var(--cete-fg); cursor: pointer; white-space: nowrap;
  font: inherit; font-size: 13px; line-height: 1.4;
}
.cete_project_access { color: var(--cete-fg-2); }
.cete_model_picker .cete_model_edit { flex: 0 1 auto; min-width: 0; padding-right: 5px; }
.cete_model_edit > :is(svg,img) { flex: none; }
.cete_model_edit > svg:last-child { opacity: .72; }
.cete_model_picker button:hover, .cete_project_access:hover,
.cete_composer_foot:has(.cete_model_menu:popover-open .cete_effort_track) .cete_effort_picker,
.cete_composer_foot:has(.cete_model_menu:popover-open .cete_model_settings) .cete_model_edit {
  background: var(--cete-hover);
}
.cete_model_name, .cete_effort_picker span, .cete_model_menu button span {
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.cete_model_name { max-width: 29ch; }
.cete_effort_picker span { max-width: 9ch; }
.cete_model_picker .cete_effort_picker { gap: 4px; min-width: 58px; justify-content: center; padding-inline: 6px 9px; }
.cete_model_picker .cete_effort_picker svg { width: 16px; height: 16px; }
.cete_model_menu {
  position: fixed; inset: auto; margin: 0; box-sizing: border-box; width: min(248px, 100vw - 16px);
  padding: 6px; max-height: calc(100dvh - 16px); overflow-y: auto; overscroll-behavior: contain;
  border: 1px solid var(--cete-line); border-radius: 16px; box-shadow: var(--cete-picker-shadow);
  background: var(--cete-surface); color: var(--cete-fg); font-size: 13px;
}
.cete_model_menu[data-ready=false] { opacity: 0; }
.cete_model_heading { padding: 6px 10px 7px; color: var(--cete-fg-3); font-size: 12px; }
.cete_model_menu button {
  display: flex; align-items: center; gap: 9px; width: 100%; min-height: 34px; padding: 5px 10px;
  background: transparent; color: inherit; font: inherit; border: 0; border-radius: 10px; cursor: pointer;
}
.cete_model_menu > button span { text-align: left; flex: 1; }
/* Long lists scroll. The link to all settings stays in view. */
.cete_model_list { max-height: min(320px, 50dvh); overflow-y: auto; overscroll-behavior: contain; }
.cete_model_list button > span { flex: 1; text-align: left; }
:is(.cete_model_list, .cete_effort_reset) small { margin-inline-start: 8px; color: var(--cete-fg-3); font-size: 12px; font-weight: 450; }
.cete_model_menu button:is(:hover,:focus-visible) { background: var(--cete-hover); }
.cete_model_menu button[aria-pressed=true] { font-weight: 600; }
.cete_model_menu .cete_model_settings { margin-top: 6px; position: relative; }
.cete_model_settings::before {
  content: ''; position: absolute; top: -3px; inset-inline: 6px; height: 1px; background: var(--cete-line);
}
.cete_model_menu:has(.cete_effort_track) {
  width: min(280px, 100vw - 16px); padding: 12px 14px 10px;
}
.cete_model_menu:has(.cete_effort_track) .cete_model_heading {
  float: left; padding: 0 3px; line-height: 22px;
}
.cete_effort_value {
  display: flex; justify-content: flex-end; align-items: center; height: 22px; gap: 6px; padding-right: 3px;
}
.cete_effort_value strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.cete_effort_track { position: relative; height: 38px; margin-top: 6px; }
.cete_effort_track input {
  position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0;
  cursor: grab; touch-action: none; direction: ltr;
}
.cete_effort_track input:disabled { cursor: default; }
.cete_effort_track[data-drag=true] input { cursor: grabbing; }
.cete_effort_rail { position: absolute; inset: 10px 14px; pointer-events: none; }
.cete_effort_rail::before {
  content: ''; position: absolute; inset: 0 -10px; border-radius: 10px;
  background: color-mix(in srgb, var(--cete-fg) 12%, transparent);
}
.cete_effort_water {
  position: absolute; inset: 0 auto 0 -10px; overflow: hidden; padding-left: 10px;
  box-sizing: content-box; border-radius: 10px 0 0 10px; background: light-dark(#9ec4ed, #42639b);
}
.cete_effort_water svg { position: absolute; left: 0; top: 0; max-width: none; }
.cete_effort_water path:first-child { fill: light-dark(#477fc7, #699eec); }
.cete_effort_water path:last-child { fill: light-dark(#285aa4, #93bbff); }
.cete_effort_rail i, .cete_effort_rail span {
  position: absolute; top: 50%; transform: translate(-50%, -50%); border-radius: 50%;
}
.cete_effort_rail i { width: 4px; height: 4px; background: var(--cete-line-strong); }
.cete_effort_rail i[data-filled=true] { background: #ffffffb0; }
.cete_effort_rail span {
  width: 26px; height: 26px; background: #fff; border: 1px solid #0001;
  box-shadow: 0 1px 3px #12182633, 0 3px 9px #10162512;
}
.cete_effort_track[data-drag=true] span { transform: translate(-50%, -50%) scale(1.07); }
.cete_effort_track:has(input:focus-visible) span { outline: 2px solid var(--cete-accent-ring); outline-offset: 1px; }
.cete_effort_hint { text-align: center; font-size: 11px; color: var(--cete-fg-3); }
.cete_effort_reset { margin-top: 4px; }
@media (prefers-reduced-motion: no-preference) {
  .cete_shell:not([data-cete-still=true]) .cete_model_menu:popover-open .cete_effort_water path {
    animation: cete-current 1.4s linear infinite;
  }
  .cete_shell:not([data-cete-still=true]) .cete_model_menu:popover-open .cete_effort_water path:last-child {
    animation-direction: reverse; animation-duration: 1.95s;
  }
  .cete_shell:not([data-cete-still=true]) .cete_effort_value .cete_depth g { animation: cete-ripple var(--cete-slow) backwards; }
}
@keyframes cete-current { to { transform: translateX(-40px); } }
@media (forced-colors: active) {
  .cete_effort_rail { display: none; }
  .cete_effort_track input { opacity: 1; }
}
.cete_model_menu [role=alert] { padding: 5px 10px; color: var(--cete-err); }
.cete_depth { flex: none; color: currentColor; overflow: visible; }
.cete_segment_opt .cete_depth { width: 15px; height: 15px; }
@media (prefers-reduced-motion: no-preference) {
  .cete_model_picker { transition: border-color var(--cete-fast); }
  .cete_model_picker button, .cete_project_access, .cete_model_menu button { transition: color var(--cete-fast), background var(--cete-fast); }
  .cete_depth :is(g,path) { transform-origin: center; transform-box: fill-box; }
  .cete_effort_picker .cete_depth g { animation: cete-ripple var(--cete-slow) backwards; }
  :is(.cete_model_menu button,.cete_segment_opt,.cete_model_picker):is(:hover,:focus-visible,:focus-within) .cete_depth path {
    animation: cete-tide var(--cete-slow) both;
  }
}
.cete_shell[data-cete-still=true] .cete_depth :is(g,path) { animation: none; }
@keyframes cete-ripple {
  from { transform: translateY(2px) scaleX(.65); opacity: 0; }
  68% { transform: translateY(-.55px); }
}
@keyframes cete-tide {
  35% { transform: translateY(-1.6px) scaleX(.9); }
  72% { transform: translateY(.35px); }
}
@container (max-width: 580px) {
  .cete_project_access > span, .cete_composer_hint { display: none; }
  .cete_project_access { width: 30px; justify-content: center; padding: 0; }
}
@container (max-width: 460px) {
  .cete_composer_foot { gap: 3px; }
  .cete_composer_foot:has(.cete_stop_run, .cete_dispatch_tag) { flex-wrap: wrap; }
  .cete_composer_foot > .cete_composer_right { max-width: 100%; flex-wrap: wrap; justify-content: flex-end; }
  .cete_provider_name { display: none; }
  .cete_model_picker button { padding-inline: 5px; gap: 3px; }
}
@container (max-width: 360px) {
  .cete_model_picker .cete_effort_picker { min-width: 32px; padding-inline: 6px; }
  .cete_effort_picker:has(svg) span { display: none; }
}
@container (max-width: 295px) {
  .cete_model_picker .cete_model_edit > svg:last-child { display: none; }
}
@container (max-width: 245px) {
  .cete_composer_foot { flex-wrap: wrap; }
  .cete_model_picker .cete_model_name { display: none; }
}
.cete_composer .cete_tools_toggle {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  color: var(--cete-fg);
}
.cete_tools_toggle[aria-expanded='true'] { color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_pop_anchor .cete_tools_menu {
  top: auto;
  bottom: calc(100% + 8px);
  width: min(248px, 76vw);
  max-height: 52vh;
  overflow-y: auto;
}
.cete_tools_menu .cete_pop_opt_desc { padding-left: 20px; }
.cete_tools_heading:first-child { border-top: none; margin-top: 0; }
.cete_tools_heading {
  border-top: 1px solid var(--cete-line);
  margin-top: 4px;
  padding: 9px 10px 4px;
  font-size: 11px;
  color: var(--cete-fg-3);
}
.cete_review_roles {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 12px;
  color: var(--cete-fg-3);
  overflow-wrap: anywhere;
}
.cete_review_roles .cete_review_partner { width: auto; min-width: 0; max-width: min(100%, 230px); font-size: 12px; padding-block: 3px; }
.cete_review_pair, .cete_review_pair > span, .cete_check_action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.cete_review_pair { flex: 1 1 auto; gap: 10px; color: var(--cete-fg-2); font-size: 13px; }
.cete_review_pair > span { white-space: nowrap; }
.cete_review_pair .cete_md_bot_chip { margin: 0; }
.cete_review_pair > svg { flex: none; color: var(--cete-fg-3); }
.cete_check_action, .cete_check_help summary {
  line-height: 20px;
  padding: 4px 7px;
  color: var(--cete-fg-2);
  border-radius: 6px;
  cursor: pointer;
}
.cete_check_action { border: 1px solid var(--cete-line); background: var(--cete-surface); font-size: 12px; }
.cete_check_action:hover, .cete_check_help summary:hover { background: var(--cete-accent-soft); color: var(--cete-accent); }
.cete_check_help summary { width: fit-content; }
.cete_check_help[open] { flex-basis: 100%; line-height: 1.6; }
.cete_check_help p { margin: 4px 7px; }
@container (max-width: 530px) {
  .cete_review_pair { flex-basis: 100%; }
  .cete_check_action { gap: 4px; padding-inline: 6px; }
  .cete_check_help { margin-left: auto; }
}
.cete_review_roles .cete_text_action { display: inline-flex; gap: 4px; align-items: center; flex-wrap: wrap; margin: 0; }
.cete_dispatch_tag {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  border: none;
  margin-left: 6px;
  border-radius: 16px;
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
  padding: 5px 9px;
  font-size: 12px;
  cursor: pointer;
}
.cete_composer_hint {
  margin-left: 6px;
  font-size: 11px;
  color: var(--cete-fg-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0;
  transition: opacity var(--cete-fast) ease;
}
.cete_composer:focus-within .cete_composer_hint { opacity: 1; }
.cete_send {
  width: 36px;
  height: 36px;
  flex: none;
  border: none;
  border-radius: 50%;
  background: var(--cete-accent);
  color: var(--cete-on-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: opacity var(--cete-fast) ease, transform var(--cete-fast) ease, background var(--cete-fast) ease, scale var(--cete-fast) ease;
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .cete_send:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 4px 12px var(--cete-accent-soft); }
}
.cete_send.cete_stop_run { border-radius: 50%; color: var(--cete-canvas); background: var(--cete-fg); }
.cete_send:disabled { background: color-mix(in srgb, var(--cete-fg-2) 11%, transparent); color: var(--cete-fg-3); cursor: not-allowed; }
.cete_send[data-queue='true'] {
  width: auto;
  border-radius: 10px;
  padding: 0 14px;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}
.cete_send[data-queue='true']:disabled { background: var(--cete-subtle); color: var(--cete-fg-3); }
.cete_shortcut {
  display: inline-flex;
  flex: none;
  align-items: center;
  height: 30px;
  gap: 5px;
  padding: 0 9px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}
.cete_shortcut svg { flex: none; }
.cete_shortcut:hover { background: var(--cete-hover); color: var(--cete-accent); }
.cete_quick_tool { width: 30px; height: 30px; justify-content: center; padding: 0; }

@container (max-width: 540px) {
  .cete_composer_hint { display: none; }
  .cete_composer_tools { flex-wrap: wrap; row-gap: 4px; }
  .cete_dispatch_tag { margin-left: 3px; padding-inline: 7px; gap: 4px; white-space: nowrap; }
}
@container (max-width: 380px) {
  .cete_composer_tools .cete_shortcut:not(.cete_quick_tool) { display: none; }
}
@container (max-width: 290px) {
  .cete_dispatch_tag > svg:first-child { display: none; }
}


.cete_mention_pop {
  position: absolute;
  left: 8px;
  bottom: calc(100% + 8px);
  min-width: 240px;
  max-width: 360px;
  padding: 4px;
  border-radius: 10px;
  border: 0.5px solid var(--cete-line-strong);
  background: var(--dsw-alias-bg-layer-1, #fff);
  box-shadow: 0 12px 32px -8px rgba(0, 0, 0, 0.28);
  z-index: 10;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.cete_mention_opt {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 8px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.cete_mention_opt[data-active='true'] { background: var(--cete-active); }
.cete_mention_desc { flex: 1; min-width: 0; font-size: 12px; color: var(--cete-fg-4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`
