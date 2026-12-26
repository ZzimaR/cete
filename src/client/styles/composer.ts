export const composerStyles = `
/* ── Composer ───────────────────────────────────────────────────────────────── */
.cete_composer_wrap {
  flex: none;
  padding: 4px 24px 6px;
  position: relative;
}
.cete_composer_wrap:has(.cete_bg_steer_form) .cete_telemetry { display: none; }
.cete_telemetry {
  position: relative; max-width: var(--cete-content-width); margin-inline: auto; container-type: inline-size;
  color: var(--cete-fg-3); font-size: 11.5px; font-variant-numeric: tabular-nums;
  display: flex; align-items: center; gap: clamp(4px, 1.5vw, 12px); min-height: 30px; padding: 3px 9px 0 3px; white-space: nowrap;
}
.cete_telemetry > span, .cete_meter span { display: inline-flex; gap: 5px; align-items: center; }
.cete_telemetry .cete_meter_space { flex: 1; }
.cete_meter {
  display: flex; align-items: center; padding: 4px 6px; min-height: 24px;
  border: 0; border-radius: 7px; background: transparent; color: inherit; cursor: pointer; font: inherit;
}
.cete_meter span[data-pressure=true] { color: var(--cete-amber); }
.cete_meter:is(:hover,[aria-expanded=true]) { color: var(--cete-accent); background: var(--cete-hover); }
.cete_meter_card {
  position: absolute; z-index: 18; left: 0; bottom: calc(100% + 2px); width: min(100%, 320px); white-space: normal;
  padding: 14px 16px; box-sizing: border-box; max-height: min(580px, 75dvh); overflow-y: auto; overscroll-behavior: contain;
  background: var(--cete-surface); border: 1px solid var(--cete-line); border-radius: 16px;
  box-shadow: 0 2px 5px #19181508, 0 10px 30px -10px #19181530;
  display: grid; gap: 6px; color: var(--cete-fg-2); font-size: 12px; line-height: 1.5;
}
.cete_meter_card strong { color: var(--cete-fg); font-size: 14px; margin-bottom: 2px; white-space: nowrap; }
.cete_meter_card strong small { color: var(--cete-fg-3); font-weight: 450; overflow: hidden; text-overflow: ellipsis; }
.cete_meter_card :is(h4,strong), .cete_meter_card > div, .cete_meter_parts > div { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.cete_meter_card > .cete_meter_parts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(137px, 100%), 1fr)); gap: 4px 16px; }
.cete_meter_card h4 { border-top: 1px solid var(--cete-line); padding-top: 10px; margin: 5px 0 0; font: inherit; font-weight: 600; }
.cete_meter_card b { color: var(--cete-fg); font-weight: 550; font-variant-numeric: tabular-nums; }
.cete_meter_card p { color: var(--cete-fg-3); font-size: 11.5px; line-height: 1.55; margin: 0; }
.cete_meter_card > .cete_meter_bands, .cete_meter_card > .cete_meter_line {
  height: 6px; gap: 2px; overflow: hidden; border-radius: 6px; background: var(--cete-subtle);
}
.cete_meter_card > div > i { height: 100%; background: var(--cete-accent); }
.cete_meter_card span > i { display: inline-block; height: 7px; width: 7px; border-radius: 50%; margin-right: 7px; }
.cete_meter_card i[data-band="0"] { background: var(--cete-accent); }
.cete_meter_card i[data-band="1"] { background: light-dark(#555450, #bebdb8); }
.cete_meter_card i[data-band="2"] { background: light-dark(#81807b, #93928d); }
.cete_meter_card i[data-band="3"] { background: light-dark(#adaca7, #6e6d69); }
.cete_meter_live i { width: 4px; height: 4px; background: var(--cete-accent); border-radius: 50%; }
@media (prefers-reduced-motion: no-preference) {
  .cete_meter_card { animation: cete-meter-open .16s ease-out; }
  .cete_meter { transition: color .16s, background .16s; }
  .cete_meter_live i { animation: cete-pulse-dot 1.2s ease-in-out infinite alternate; }
  .cete_meter_live i:nth-child(2) { animation-delay: .18s; }
  .cete_meter_live i:last-child { animation-delay: .36s; }
}
@keyframes cete-meter-open { from { opacity: .2; transform: translateY(4px); } }
@keyframes cete-pulse-dot { 0%, 30% { opacity: .45; } 75%, 100% { transform: translateY(-2px); } }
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
  border-radius: 20px;
  border: 1px solid color-mix(in srgb, var(--cete-fg) 14%, transparent);
  background: var(--cete-surface);
  box-shadow: 0 2px 5px #19181505, 0 8px 24px -12px #19181518;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color .2s ease, box-shadow .25s ease;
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
.cete_composer_input {
  width: 100%;
  min-height: 24px;
  max-height: 220px;
  padding: 2px 0;
  border: none;
  outline: none;
  resize: none;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 15px;
  line-height: 1.6;
}
.cete_shell .cete_composer_input:focus-visible { outline: none; }
.cete_composer_input::placeholder { color: color-mix(in srgb, var(--cete-fg-3) 92%, var(--cete-surface)); }
.cete_composer_foot { display: flex; align-items: center; gap: 6px; margin-left: -6px; }
.cete_composer_tools { display: flex; align-items: center; gap: 2px; min-width: 0; }
.cete_composer_tools > .cete_pop_anchor { flex: none; }
.cete_composer_tools:has(.cete_dispatch_tag) { flex-wrap: wrap; row-gap: 4px; }
.cete_composer_foot > .cete_composer_right { margin-inline-start: auto; flex: none; }
.cete_composer_foot :is(.cete_model_picker, .cete_model_edit) + .cete_composer_right { margin-inline-start: 2px; }
.cete_model_picker, .cete_model_picker label, .cete_model_edit { display: inline-flex; align-items: center; min-width: 0; }
.cete_model_picker, .cete_model_edit { margin-inline-start: auto; }
.cete_model_picker { gap: 3px; flex: none; }
.cete_model_picker label, .cete_model_edit, .cete_key_shortcut {
  position: relative; gap: 5px; padding: 5px 7px; min-height: 31px;
  border: none; border-radius: 9px; background: transparent; color: var(--cete-fg-2);
  font: inherit; font-size: 12.5px; font-weight: 500; line-height: 1.4; cursor: pointer; white-space: nowrap;
}
.cete_key_shortcut { display: inline-flex; align-items: center; color: var(--cete-accent); }
.cete_model_picker label svg:last-of-type, .cete_model_edit svg:last-of-type { opacity: .65; }
.cete_composer_foot:has(:is(.cete_key_shortcut,.cete_dispatch_tag,.cete_shortcut,.cete_stop_run)) .cete_composer_hint { display: none; }
.cete_model_picker label:is(:hover,:focus-within), :is(.cete_key_shortcut, .cete_model_edit):is(:hover,:focus-visible) {
  color: var(--cete-accent); background: var(--cete-hover);
}
.cete_model_picker label:has(:focus-visible):not(:has(:open)) { outline: 1px solid var(--cete-accent-ring); }
.cete_model_picker label:has(:disabled) { opacity: .6; }
.cete_model_picker select { position: absolute; inset: 0; opacity: 0; width: 100%; height: 100%; cursor: pointer; }
.cete_model_edit span { max-width: 22ch; text-overflow: ellipsis; white-space: nowrap; overflow: hidden; }
.cete_model_picker svg, .cete_model_edit svg { flex: none; }
.cete_depth { flex: none; color: currentColor; overflow: visible; }
.cete_segment_opt .cete_depth { width: 15px; height: 15px; }
@media (prefers-reduced-motion: no-preference) {
  .cete_model_picker label, .cete_key_shortcut { transition: color .18s, background .18s; }
  .cete_depth :is(g,path) { transform-origin: center; transform-box: fill-box; }
  .cete_effort_picker .cete_depth g { animation: cete-ripple .34s backwards; }
  :is(.cete_effort_picker,.cete_segment_opt,.cete_model_edit):is(:hover,:focus-visible,:focus-within) .cete_depth path {
    animation: cete-tide .5s both;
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
  .cete_model_picker label { padding-inline: 4px; gap: 3px; }
  .cete_model_edit span { max-width: 16ch; }
  .cete_provider_name, .cete_composer_foot .cete_composer_hint { display: none; }
}
@container (max-width: 445px) {
  .cete_composer_foot { gap: 3px; }
  .cete_key_shortcut span, .cete_model_picker label svg:last-of-type { display: none; }
  .cete_composer_foot:has(.cete_stop_run, .cete_dispatch_tag) { flex-wrap: wrap; }
  .cete_composer_foot > .cete_composer_right { max-width: 100%; flex-wrap: wrap; justify-content: flex-end; }
  .cete_key_shortcut { padding-inline: 6px; }
  .cete_composer_foot:has(.cete_stop_run) .cete_model_picker label:not([data-short]) > span { display: none; }
}
@container (max-width: 345px) {
  .cete_model_picker label.cete_effort_picker > span { display: none; }
  .cete_effort_picker[data-short]::before { content: attr(data-short); }
  .cete_model_edit:has(.cete_depth) span:first-of-type, .cete_model_picker .cete_model_edit span { max-width: 10ch; }
  .cete_model_picker label { min-height: 36px; min-width: 28px; justify-content: center; }
}
@container (max-width: 270px) {
  .cete_model_picker label > span, .cete_model_picker .cete_model_edit span { display: none; }
}
.cete_composer .cete_tools_toggle {
  border-radius: 50%;
  background: var(--cete-subtle);
  color: var(--cete-fg-2);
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
.cete_review_roles .cete_review_partner { width: auto; min-width: 0; max-width: min(100%, 250px); font-size: 12px; padding-block: 3px; }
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
  border-radius: 7px;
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
  border-radius: 14px;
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
  transition: opacity 0.15s ease;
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
  transition: opacity 0.12s ease, transform 0.12s ease, background 0.12s ease;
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
  gap: 5px;
  padding: 6px 9px;
  border: 0;
  border-radius: var(--cete-r-sm);
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.cete_shortcut:hover { background: var(--cete-hover); color: var(--cete-accent); }
.cete_quick_tool { width: 30px; height: 30px; justify-content: center; font-size: 16px; padding: 0; }

@container (max-width: 540px) {
  .cete_composer_hint, .cete_shortcut { display: none; }
  .cete_composer_tools { flex-wrap: wrap; row-gap: 4px; }
  .cete_dispatch_tag { margin-left: 3px; padding-inline: 7px; gap: 4px; white-space: nowrap; }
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
  border-radius: 12px;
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
  border-radius: 8px;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.cete_mention_opt[data-active='true'] { background: var(--cete-active); }
.cete_mention_desc { flex: 1; min-width: 0; font-size: 11.5px; color: var(--cete-fg-4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`
