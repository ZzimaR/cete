export const providerStyles = `
/* ── Model providers ────────────────────────────────────────────────────────── */
/* The connections on the left, the open one on the right. Both are part of the page, so only the page scrolls. */
.cete_set_card > .cete_providers { --row: 50px; display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 24px; padding-top: 16px; }
/* The list stays in view beside long models. One that is taller than the window stops at its last row instead of its first. */
.cete_providers > nav { position: sticky; top: min(72px, calc(100dvh - var(--providers) * var(--row) - 24px)); align-self: start; display: grid; margin-inline-start: -8px; }
.cete_provider_row {
  display: flex; align-items: center; gap: 12px; width: 100%; height: var(--row); padding: 0 8px; border: 0; border-radius: 8px;
  background: none; color: var(--cete-fg); font: inherit; text-align: start; cursor: pointer;
}
.cete_provider_row[aria-current] { background: var(--cete-selected); }
.cete_provider_mark {
  flex: none; display: grid; place-items: center; box-sizing: border-box; width: 32px; height: 32px; border: 1px solid var(--cete-line); border-radius: 8px;
  background: var(--cete-surface-raised); color: var(--cete-fg-2); font-size: 14px; font-weight: 600; line-height: 1;
}
.cete_provider_mark img { width: 20px; height: 20px; object-fit: contain; }
/* A logo with a version for dark backgrounds is drawn twice, and the theme shows one of them. */
img[data-dark], [data-cete-theme=dark] img[data-swap] { display: none; }
[data-cete-theme=dark] img[data-dark] { display: block; }
@media (prefers-color-scheme: dark) {
  [data-cete-theme=system] img[data-swap] { display: none; }
  [data-cete-theme=system] img[data-dark] { display: block; }
}
${['series-1', 'series-2', 'series-3', 'brand', 'series-5'].map((tone, index) => `.cete_provider_mark[data-tone="${index + 1}"] { border-color: transparent; background: color-mix(in srgb, var(--cete-${tone}) 12%, var(--cete-surface)); color: color-mix(in srgb, var(--cete-${tone}) 62%, var(--cete-fg)); }`).join('\n')}
.cete_provider_panel { min-width: 0; padding-inline-start: 24px; border-inline-start: 1px solid var(--cete-line); }
.cete_provider_panel > header { display: flex; align-items: center; gap: 12px; padding-block: 4px 12px; }
.cete_provider_panel > header > .cete_provider_mark { width: 40px; height: 40px; font-size: 16px; }
.cete_provider_panel > header > .cete_provider_mark img { width: 24px; height: 24px; }
.cete_provider_panel > header > div { flex: 1; min-width: 0; }
.cete_provider_panel > header strong { display: block; font-size: 16px; font-weight: 600; line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_provider_panel > header small { display: block; font-size: 12px; line-height: 1.5; color: var(--cete-fg-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@container settings (max-width: 680px) {
  .cete_set_card > .cete_providers { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .cete_providers > nav { position: relative; top: 0; display: flex; gap: 4px; margin: 0; padding-bottom: 8px; overflow-x: auto; border-bottom: 1px solid var(--cete-line); }
  .cete_provider_row { flex: none; width: auto; max-width: 200px; }
  .cete_provider_panel { padding: 0; border: 0; }
}
.cete_provider_row > span:not(.cete_provider_mark) { flex: 1; min-width: 0; }
.cete_provider_row strong, .cete_provider_tile strong {
  display: block; font-size: 14px; font-weight: 500; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cete_provider_row small, .cete_provider_tile small { display: block; font-size: 12px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_provider_list em {
  flex: none; padding: 0 8px; border-radius: 999px; background: var(--cete-subtle); color: var(--cete-fg-2); font-size: 11px; font-style: normal; font-weight: 400; line-height: 18px;
}
.cete_provider_empty { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px 20px; padding: 18px 0; }
.cete_provider_empty > span { flex: 1 1 260px; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); }

.cete_provider_dialog { width: min(520px, 100%); }
.cete_provider_dialog .cete_modal_head { gap: 8px; }
.cete_provider_dialog .cete_modal_title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_provider_group h4 { margin: 0 0 8px; font-size: 12px; font-weight: 500; color: var(--cete-fg-3); }
.cete_provider_group > div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.cete_provider_tile {
  display: flex; align-items: center; gap: 11px; min-width: 0; min-height: 52px; padding: 9px 12px; border: 1px solid var(--cete-line); border-radius: 8px;
  background: var(--cete-surface-raised); color: var(--cete-fg); font: inherit; text-align: start; cursor: pointer;
  transition: background var(--cete-fast), border-color var(--cete-fast);
}
.cete_provider_tile > span:not(.cete_provider_mark) { flex: 1; min-width: 0; }
.cete_provider_tile > svg { flex: none; color: var(--cete-ok); }
@media (hover: hover) {
  .cete_provider_tile:hover { background: var(--cete-hover); border-color: var(--cete-line-strong); }
  .cete_provider_row:not([aria-current]):hover { background: var(--cete-hover); }
  .cete_provider_add:hover, .cete_model_entry:hover { background: var(--cete-hover); }
}
.cete_cfg_shell :is(.cete_provider_tile, .cete_provider_row, .cete_provider_add, .cete_model_entry > button):focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: -1px; }

.cete_provider_form .cete_provider_actions a:hover { text-decoration: underline; }
/* Offering the plan, waiting for the browser and the first use share one centered column. */
.cete_plan_intro { display: grid; justify-items: center; gap: 8px; padding-block: 16px 8px; text-align: center; }
.cete_plan_intro > .cete_provider_mark { width: 48px; height: 48px; margin-bottom: 8px; border: 0; background: none; }
.cete_plan_intro > .cete_provider_mark img { width: 44px; height: 44px; }
.cete_plan_intro > strong { font-size: 16px; font-weight: 600; line-height: 1.4; }
.cete_plan_intro > p { max-width: 360px; margin: 0; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); text-wrap: balance; }
.cete_plan_intro > small { font-size: 12px; color: var(--cete-fg-3); }
.cete_plan_intro > :is(.cete_btn, .cete_plan_waiting) { margin-block: 12px 4px; }
.cete_plan_intro > .cete_notice { justify-self: stretch; margin-top: 8px; text-align: start; }
.cete_plan_intro > .cete_usage_link { margin-inline-start: 0; }
.cete_modal_body.cete_plan_intro { padding-block: 32px 24px; }
.cete_provider_panel > .cete_plan_intro { padding-block: 32px; }
[data-plan-sign-in] { --cete-accent: var(--cete-fg); --cete-on-accent: var(--cete-surface); }
[data-plan-sign-in] img { width: 18px; height: 18px; }
.cete_plan_waiting { display: flex; align-items: center; gap: 8px; min-height: 34px; font-size: 13px; color: var(--cete-fg-2); }
.cete_plan_waiting .cete_btn { margin-inline-start: 4px; }

.cete_accounts { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: 4px; padding-bottom: 12px; border-top: 1px solid var(--cete-line); }
.cete_accounts > :not(button) { justify-self: stretch; min-width: 0; }
.cete_accounts ul { display: grid; margin: 0; padding: 0; list-style: none; }
.cete_account { display: flex; align-items: center; gap: 8px; min-height: 52px; }
.cete_account > i {
  flex: none; display: grid; place-items: center; width: 28px; height: 28px; margin-inline-end: 4px; border-radius: 50%;
  background: var(--cete-subtle); color: var(--cete-fg-2); font-size: 12px; font-style: normal; font-weight: 600;
}
.cete_account > span { flex: 1; min-width: 0; }
.cete_account strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 500; }
.cete_accounts li small { display: block; margin-top: 2px; font-size: 12px; line-height: 1.5; color: var(--cete-fg-3); }
.cete_account[data-on] small { color: var(--cete-ok); }
.cete_provider_form { display: grid; gap: 16px; }
.cete_provider_form .cete_label { display: flex; justify-content: space-between; gap: 12px; }
.cete_provider_form :is(.cete_label, .cete_provider_actions) a {
  display: inline-flex; align-items: center; gap: 4px; font-weight: 400; color: var(--cete-accent); text-decoration: none;
}
.cete_provider_form .cete_label a:hover { text-decoration: underline; }
.cete_provider_form .cete_input { height: 38px; }
.cete_provider_form .cete_notice { margin-top: -6px; }
.cete_provider_actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.cete_provider_actions small { font-size: 12px; color: var(--cete-fg-3); overflow-wrap: anywhere; }

/* The bar stays below the title of the page while the models scroll. */
.cete_provider_bar {
  position: sticky; top: 56px; z-index: 2; display: flex; align-items: center; gap: 8px; min-height: 52px; border-top: 1px solid var(--cete-line);
  background: var(--cete-canvas); font-size: 12px; font-variant-numeric: tabular-nums; color: var(--cete-fg-3);
}
.cete_provider_bar strong { font-size: 14px; font-weight: 600; color: var(--cete-fg); }
.cete_provider_bar .cete_model_search { flex: 0 1 240px; min-width: 0; height: 32px; margin-inline-start: auto; }
.cete_provider_bar .cete_icon_btn { flex: none; }
.cete_provider_bar > span + .cete_icon_btn { margin-inline-start: auto; }
.cete_model_search {
  display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px; border: 1px solid var(--cete-border-input); border-radius: 6px; background: var(--cete-surface-raised); color: var(--cete-fg-3);
}
.cete_model_search svg { flex: none; }
.cete_model_search input {
  flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--cete-fg); font: inherit; font-size: 13px;
}
.cete_model_search:focus-within { border-color: var(--cete-focus); box-shadow: 0 0 0 2px color-mix(in srgb, var(--cete-focus) 16%, transparent); }
.cete_model_menu .cete_model_search { margin-bottom: 4px; }
.cete_provider_list { margin-inline: -8px; }
.cete_provider_list h4 { margin: 0; padding: 12px 8px 4px; font-size: 12px; font-weight: 600; color: var(--cete-fg-3); }
/* A name, two facts and the way to its settings are one button. The switch beside it only offers the model. */
.cete_model_entry { display: flex; align-items: center; gap: 12px; padding-inline-end: 8px; border-radius: 8px; }
.cete_provider_add, .cete_model_entry > button {
  display: flex; align-items: center; gap: 8px; box-sizing: border-box; width: 100%; min-width: 0; min-height: 44px; padding: 8px; border: 0; border-radius: 8px;
  background: none; color: var(--cete-fg); font: inherit; font-size: 14px; text-align: start; cursor: pointer;
}
.cete_provider_add { color: var(--cete-brand); }
.cete_provider_add > span { min-width: 0; overflow-wrap: anywhere; }
.cete_model_entry strong { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; font-weight: 500; line-height: 1.45; }
.cete_model_entry strong > span { min-width: 0; overflow-wrap: anywhere; }
.cete_model_entry > button > span, .cete_model_columns_head > span { flex: 0 0 68px; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--cete-fg-3); }
.cete_model_entry > button > svg { flex: none; color: var(--cete-fg-3); }
.cete_model_entry > button:hover > svg { color: var(--cete-fg); }
.cete_model_entry[data-off] > button { color: var(--cete-fg-3); }
/* Its cells stand above those of the rows: what follows the last one is the icon, the switch and the gaps between them. */
.cete_model_columns_head { display: flex; justify-content: flex-end; gap: 8px; padding: 4px 82px 4px 0; font-size: 12px; color: var(--cete-fg-3); }
.cete_provider_list p { margin: 0; padding: 12px 8px; font-size: 13px; color: var(--cete-fg-3); }
@container settings (max-width: 480px) { .cete_model_columns_head, .cete_model_entry > button > span { display: none; } }

/* ── Settings of one model ──────────────────────────────────────────────────── */
.cete_model_tuning { width: min(680px, calc(100vw - 32px)); }
.cete_model_tuning .cete_modal_head { gap: 12px; }
.cete_model_tuning .cete_modal_title { flex: 1; min-width: 0; }
.cete_model_tuning .cete_modal_title > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_model_tuning .cete_modal_title small { margin-top: 2px; font-size: 12px; font-weight: 400; letter-spacing: 0; color: var(--cete-fg-3); }
.cete_model_tuning .cete_modal_body { gap: 0; }
.cete_model_tuning .cete_modal_body > p { margin: 0 0 12px; font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); }
.cete_model_tuning .cete_modal_body > * + .cete_set_row, .cete_tuning_columns + .cete_set_row { border-top: 1px solid var(--cete-line); }
.cete_tuning_columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 32px; padding-block: 4px; border-top: 1px solid var(--cete-line); }
.cete_tuning_columns:first-child { border: 0; }
.cete_model_tuning .cete_set_row[data-stacked] { justify-content: flex-start; gap: 8px; padding-block: 12px; }
/* The control sits right below its name, and the explanation follows, so controls of two columns stay in line. */
.cete_tuning_columns .cete_set_row { display: grid; grid-template: auto 32px 1fr / minmax(0, 1fr); }
.cete_tuning_columns .cete_set_copy { display: contents; }
.cete_tuning_columns .cete_set_copy > :is(span, em) { grid-row: 3; }
.cete_tuning_columns .cete_set_copy > em ~ span, .cete_tuning_columns .cete_set_copy:has(> em) > span { display: none; }
.cete_tuning_columns .cete_set_control { grid-row: 2; }
.cete_tuning_columns .cete_set_control > select.cete_input { width: 100%; max-width: none; }
.cete_model_tuning .cete_set_field[data-number] > span { right: 12px; }
.cete_model_tuning .cete_segment[data-fill] { flex: 1; }
.cete_model_tuning .cete_usage_form { flex: 1; }
.cete_model_tuning .cete_usage_form .cete_input { height: 32px; border-radius: 10px; font-size: 13px; }
.cete_model_tuning .cete_text_action { margin-inline-start: -7px; }
.cete_model_tuning .cete_text_action:disabled { opacity: .45; }
.cete_tuning_default { font-size: 13px; line-height: 32px; color: var(--cete-fg-3); }
@container settings (max-width: 560px) { .cete_tuning_columns { grid-template-columns: minmax(0, 1fr); } }

.cete_provider_note { margin: 0; font-size: 13px; line-height: 20px; color: var(--cete-fg-3); }
.cete_provider_models > .cete_provider_note:not(:empty) { padding-bottom: 8px; }
@media (max-width: 480px) {
  .cete_provider_group > div { grid-template-columns: 1fr; }
  .cete_provider_dialog input:not([type=checkbox]) { font-size: 16px; }
}

`
