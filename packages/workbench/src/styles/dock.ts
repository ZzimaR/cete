export const dockStyles = `
dialog.cete_wizard {
  margin: auto; padding: 0; width: min(650px, calc(100vw - 16px)); color: var(--cete-fg);
}
dialog.cete_wizard:not([open]) { display: none; }
.cete_wizard .cete_modal_head { gap: 12px; padding-block: 18px; }
.cete_wizard .cete_modal_title { font-size: 16px; }
.cete_wizard .cete_dock_close, .cete_wizard :where(.cete_dock_filters,.cete_wizard_cards,.cete_dock_tabs) button {
  font: inherit; color: inherit; background: transparent; padding: 0; border: none;
  cursor: pointer; display: flex; align-items: center;
}
.cete_wizard button.cete_dock_close { width: 30px; height: 30px; justify-content: center; border-radius: 10px; color: var(--cete-fg-3); }
.cete_wizard button.cete_dock_close:hover { background: var(--cete-hover); }
dialog.cete_wizard[data-browse=true] {
  display: grid; width: min(862px, calc(100vw - 16px)); height: min(654px, calc(100dvh - 40px));
  container-type: inline-size; font-size: 14px; line-height: 1.5;
  grid-template-columns: 192px minmax(0,1fr); grid-template-rows: 68px minmax(0,1fr) auto;
}
.cete_dock_rail {
  grid-area: 1/1/4/2; background: var(--cete-canvas); border-right: 1px solid var(--cete-line);
  display: flex; flex-direction: column; min-height: 0; overflow: hidden;
}
.cete_dock_rail #cete-wizard-title {
  font-size: 16px; font-weight: 650; letter-spacing: -.025em; display: flex; align-items: center; gap: 9px;
  min-height: 68px; padding-inline: 22px;
}
.cete_dock_filters { padding: 8px 12px; display: grid; gap: 3px; overflow-y: auto; }
.cete_wizard .cete_dock_filters button { padding: 8px 10px; gap: 10px; border-radius: 6px; color: var(--cete-fg-2); text-align: left; font-size: 13px; }
.cete_wizard .cete_dock_filters button:hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_wizard .cete_dock_filters button[aria-pressed=true] { background: var(--cete-selected-rail); color: var(--cete-fg); font-weight: 600; }
.cete_dock_filters svg { flex: none; }
.cete_pier { position: relative; margin-top: auto; width: 100%; flex: 0 0 auto; aspect-ratio: 96 / 72; color: var(--cete-fg); }
.cete_pier > svg { display: block; width: 100%; height: 100%; }
.cete_pier_water { opacity: .05; }
.cete_pier_posts { opacity: .3; }
.cete_pier_deck { opacity: .5; }
.cete_pier_lamp { color: var(--cete-lamp); }
.cete_pier_ripple { opacity: .18; }
.cete_pier > span { position: absolute; display: grid; }
.cete_pier > span:nth-of-type(1) { left: 60%; top: 52%; }
.cete_pier > span:nth-of-type(2) { left: 30%; top: 64%; }
.cete_pier > span:nth-of-type(3) { left: 76%; top: 73%; }
.cete_pier > span:nth-of-type(4) { left: 7%; top: 77%; }
/* The whale has more air around it than the other icons. */
.cete_workspace_nav button.cete_dock_btn svg { width: 18px; height: 18px; margin-inline: calc((var(--cete-row-lead) - 18px) / 2); }
.cete_dock_mobile_filter { display: none; }
.cete_dock_tabs, .cete_dock_search, .cete_dock_close { grid-area: 1/2; }
.cete_dock_tabs { display: flex; align-items: stretch; justify-self: start; gap: 22px; margin-left: 24px; }
.cete_wizard .cete_dock_tabs button { color: var(--cete-fg-3); position: relative; font-size: 14px; }
.cete_wizard .cete_dock_tabs button:hover { color: var(--cete-fg); }
.cete_wizard .cete_dock_tabs button[aria-pressed=true] { color: var(--cete-fg); font-weight: 650; }
.cete_dock_tabs button[aria-pressed=true]::after {
  content: ''; position: absolute; inset: auto 0 0; height: 2px; background: currentColor; border-radius: 999px;
}
.cete_dock_close { justify-self: end; align-self: center; }
[data-browse=true] > .cete_dock_close { margin-right: 15px; }
.cete_dock_search {
  display: flex; justify-self: end; align-self: center; margin-right: 58px; width: min(215px, 32%); height: 32px;
  border-radius: 6px; padding: 0 10px; border: 1px solid var(--cete-border-input); background: var(--cete-surface-raised); align-items: center; gap: 7px;
  color: var(--cete-fg-3); box-sizing: border-box;
}
.cete_dock_search:focus-within, .cete_dock_generate:focus-within { border-color: var(--cete-focus); box-shadow: 0 0 0 2px color-mix(in srgb, var(--cete-focus) 16%, transparent); }
.cete_dock_search input, .cete_dock_generate textarea {
  color: var(--cete-fg); background: transparent; outline: none; border: 0; font: inherit; min-width: 0; padding: 0; flex: 1;
}
.cete_shell .cete_dock_search input:focus-visible, .cete_shell .cete_dock_generate textarea:focus-visible { outline: none; }
.cete_shell .cete_wizard .cete_input:focus-visible, .cete_shell .cete_wizard .cete_textarea:focus-visible { outline: 1px solid var(--cete-accent-ring); outline-offset: 0; }
.cete_wizard .cete_role_fields textarea, .cete_wizard .cete_modal_body > label textarea { min-height: 96px; max-height: 32dvh; field-sizing: content; }
.cete_dock_search input { font-size: 13px; }
.cete_team_example { display: grid; gap: 6px; padding: 12px; border-radius: 10px; background: var(--cete-subtle); }
.cete_team_example label { display: flex; align-items: center; cursor: pointer; }
.cete_team_example input { margin: 0; accent-color: var(--cete-accent); }
.cete_team_example small { color: var(--cete-fg-3); }
.cete_dock_search input::placeholder, .cete_dock_generate textarea::placeholder { color: var(--cete-fg-4); opacity: 1; }
.cete_dock_list { grid-area: 2/2; border-top: 1px solid var(--cete-line); overflow-y: auto; overscroll-behavior: contain; min-height: 0; }
.cete_wizard_cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(276px, 100%), 1fr)); gap: 10px; padding: 14px 16px; }
.cete_wizard .cete_wizard_cards button {
  width: 100%; text-align: left; gap: 12px; min-height: 76px; padding: 12px 14px;
  border: 1px solid var(--cete-line); border-radius: 8px; background: var(--cete-surface-raised); line-height: 1.45;
  transition: border-color var(--cete-fast) ease, background var(--cete-fast) ease, box-shadow var(--cete-fast) ease;
}
.cete_wizard .cete_wizard_cards button:is(:hover,:focus-visible) {
  background: var(--cete-hover); border-color: var(--cete-line-strong); box-shadow: var(--cete-shadow-raised);
}
.cete_dock_copy { display: grid; gap: 3px; flex: 1; min-width: 0; }
.cete_dock_copy > strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; font-size: 14px; }
.cete_dock_copy strong i { margin-left: 6px; font-style: normal; font-weight: 400; font-size: 12px; color: var(--cete-fg-3); }
.cete_dock_copy > span {
  font-size: 12px; color: var(--cete-fg-3); line-height: 1.45;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.cete_wizard_cards small {
  flex: none; padding: 2px 7px; border-radius: 4px; background: var(--cete-subtle);
  color: var(--cete-fg-2); font-size: 11px; font-weight: 500;
}
.cete_wizard_cards button > svg { flex: none; color: var(--cete-fg-4); }
.cete_dock_pair { display: grid; width: 40px; height: 42px; flex: none; }
.cete_dock_pair > * { grid-area: 1/1; }
.cete_dock_pair > :last-child { align-self: end; justify-self: end; }
.cete_studio_symbol {
  flex: none; width: 40px; height: 40px; display: grid; place-items: center;
  background: var(--cete-subtle); color: var(--cete-fg-2); border-radius: 10px;
}
.cete_studio_form > * { flex: none; }
.cete_studio_form summary { font-size: 13px; line-height: 1.6; color: var(--cete-fg-2); cursor: pointer; }
.cete_studio_form dl { font-size: 13px; line-height: 1.6; display: grid; gap: 8px; }
.cete_studio_form dt { font-weight: 600; }
.cete_studio_form dd { margin: 0; color: var(--cete-fg-2); }
.cete_studio_source { margin: 0; padding: 12px 14px; display: grid; gap: 10px; min-width: 0; border: 1px solid var(--cete-line); border-radius: 10px; }
.cete_studio_source legend { padding: 0 6px; font-size: 13px; font-weight: 600; }
.cete_studio_form input[type=file] { width: 100%; font-size: 13px; }
.cete_studio_form label[hidden] { display: none; }
.cete_studio_form .cete_text_action { display: inline-flex; align-self: flex-start; align-items: center; gap: 5px; margin: 0; }
.cete_studio_controls { display: flex; justify-content: space-between; }
.cete_studio_columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.cete_studio_foot { flex-wrap: wrap; justify-content: flex-end; }
.cete_studio_foot > div { display: flex; gap: 8px; }
.cete_studio_foot small { flex: 1 1 260px; font-size: 12px; color: var(--cete-fg-2); line-height: 1.6; }
.cete_dock_empty { min-height: 80%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--cete-fg-3); }
.cete_dock_footer { grid-area: 3/2; display: grid; min-width: 0; gap: 10px; padding: 14px 20px 19px; border-top: 1px solid var(--cete-line); }
.cete_dock_origin { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; min-width: 0; }
.cete_dock_reuse { justify-self: start; max-width: 100%; color: var(--cete-fg-2); background: none; font: inherit; font-size: 13px; border: none; }
.cete_dock_generate {
  display: flex; align-items: center; gap: 12px; color: var(--cete-fg-3); min-height: 54px; padding: 9px 10px 9px 16px;
  border-radius: 16px; border: 1px solid var(--cete-line-strong); box-sizing: border-box; box-shadow: 0 2px 5px #00000005;
  background: var(--cete-surface);
}
.cete_dock_generate textarea { resize: none; field-sizing: content; line-height: 22px; max-height: 88px; min-height: 22px; }
.cete_dock_generate button {
  display: flex; align-items: center; gap: 5px; justify-content: center; border: none; cursor: pointer;
  font: inherit; font-size: 13px; font-weight: 550; min-height: 32px; padding: 0 10px 0 13px; border-radius: 10px;
  color: var(--cete-on-accent); background: var(--cete-accent);
}
.cete_dock_generate button:disabled { cursor: default; background: var(--cete-subtle); color: var(--cete-fg-3); }
.cete_dock_generate button:enabled:hover { opacity: .84; }
.cete_hire { display: grid; gap: 18px; }
.cete_hire dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 12px 20px; margin: 0; font-size: 14px; line-height: 1.6; }
.cete_hire dt { color: var(--cete-fg-3); font-size: 13px; line-height: 22px; }
.cete_hire dd { margin: 0; overflow-wrap: anywhere; }
.cete_hire dd small { display: block; font-size: 12px; color: var(--cete-fg-3); }
.cete_hire ul { list-style: none; margin: 0; padding: 0; border: 1px solid var(--cete-line); border-radius: 10px; }
.cete_hire li { display: flex; align-items: center; gap: 12px; padding: 10px 14px; font-size: 14px; }
.cete_hire li + li { border-top: 1px solid var(--cete-line); }
.cete_hire li > span:nth-child(2) { display: grid; flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cete_hire li strong { font-weight: 600; }
.cete_hire li small { font-size: 12px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_hire li em { flex: none; font-style: normal; font-size: 12px; color: var(--cete-fg-3); }
@media (prefers-reduced-motion:no-preference) {
  .cete_dock_btn:is(:hover,:focus-visible) .cete_spout, .cete_dock_rail:hover .cete_spout { transform-origin: 10px 6px; animation: cete-spout var(--cete-slow) ease-out; }
  .cete_dock_btn:is(:hover,:focus-visible) > svg, .cete_wizard_cards button:hover > .cete_av { animation: cete-swim var(--cete-slow) ease-in-out; }
  .cete_pier > span { animation: cete-pier-swim 6s ease-in-out infinite alternate; }
  .cete_pier > span:nth-of-type(2n) { animation-duration: 8s; animation-direction: alternate-reverse; }
  .cete_wizard_cards button > svg { transition: transform var(--cete-fast); }
  .cete_wizard_cards button:hover > svg { transform: translateX(3px); }
}
@keyframes cete-spout { 0% { transform: scale(.3); opacity: 0; } 40% { transform: translateY(-1px) scale(1.12); } }
@keyframes cete-swim { 35% { transform: translate(-2px,-2px) rotate(7deg); } 70% { transform: translateX(1px) rotate(-4deg); } }
@keyframes cete-pier-swim { from { transform: translate(-5px, 1px); } to { transform: translate(6px, -2px); } }
@container (max-width: 682px) {
  .cete_dock_rail { grid-area: 1/1/2/3; background: transparent; border: none; }
  .cete_dock_rail #cete-wizard-title { min-height: 68px; padding-left: 16px; font-size: 16px; }
  .cete_dock_filters, .cete_pier { display: none; }
  .cete_dock_tabs { grid-area: 1/1/2/3; margin: 0 54px 0 0; justify-self: end; gap: 15px; z-index: 1;
    align-self: center; height: 36px; }
  .cete_dock_tabs button[aria-pressed=true]::after { inset-inline: 12%; }
  .cete_dock_search { grid-area: 2/1/3/3; width: auto; align-self: start; justify-self: stretch; margin: 0 143px 0 14px; }
  .cete_dock_mobile_filter { display: flex; grid-area: 2/1/3/3; justify-self: end; align-self: start; margin-right: 14px; }
  .cete_dock_mobile_filter select { width: 120px; height: 34px; border: 1px solid var(--cete-line); border-radius: 10px; padding-inline: 6px; background: var(--cete-surface); color: var(--cete-fg); font: inherit; font-size: 13px; }
  .cete_dock_close { z-index: 1; }
  .cete_dock_list { grid-area: 2/1/3/3; margin-top: 45px; }
  .cete_dock_footer { grid-area: 3/1/4/3; padding: 12px; }
  .cete_wizard_cards { padding: 5px; }
  .cete_wizard .cete_wizard_cards button { padding-inline: 9px; gap: 11px; }
  .cete_wizard_cards small { display: none; }
}
@container (max-width: 394px) {
  .cete_dock_rail #cete-wizard-title { font-size: 14px; padding-left: 12px; }
  .cete_dock_rail #cete-wizard-title svg, .cete_dock_generate button span, .cete_dock_generate > svg { display: none; }
  .cete_wizard .cete_dock_tabs button { font-size: 13px; }
  .cete_dock_tabs { gap: 10px; margin-right: 42px; }
  [data-browse=true] > .cete_dock_close { margin-right: 6px; }
  .cete_dock_generate button { width: 32px; padding: 0; border-radius: 50%; }
}
`
