import { themeNames, themes } from '../themes/index.ts'

export const selectStyles = `
/* ── Inline Bot/Room Mention Chips in Markdown ── */
.cete_md_bot_chip {
  display: inline-flex;
  max-width: calc(100% - 4px);
  min-width: 0;
  /* The name decides the baseline, so it sits on the line of text around it. */
  align-items: baseline;
  padding: 1px 8px;
  margin: 0 2px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: var(--cete-subtle);
  color: var(--cete-fg);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  vertical-align: baseline;
  font-family: inherit;
  text-decoration: none;
  transition: background-color var(--cete-fast) ease, border-color var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_md_bot_chip_compact {
  padding: 2px 8px;
  font-size: 12px;
  line-height: 1.45;
}
.cete_md_bot_chip_btn {
  cursor: pointer;
  padding-inline: 2px;
}
.cete_md_bot_chip_btn:focus-visible {
  --chip-jump-opacity: 1;
  outline: 2px solid var(--cete-accent);
  outline-offset: 2px;
}
/* Shrink the two gutters equally before truncating the name. */
.cete_md_bot_chip_btn::before, .cete_md_bot_chip_btn::after {
  /* A zero-width character gives the gutter a baseline. An empty box would align by its bottom edge. */
  content: '\\200b';
  width: 6px;
  flex: 0 1000000 auto;
  min-width: 0;
}
/* Reuse the avatar footprint so the label never moves or loses text space. */
.cete_md_bot_chip_btn .cete_md_bot_avatar::before {
  content: '↗';
  position: absolute; inset: 0; z-index: 1;
  display: grid; place-items: center;
  border-radius: inherit;
  background: color-mix(in srgb, var(--cete-accent) 40%, #111827);
  color: white;
  font: 600 12px/1 sans-serif;
  pointer-events: none;
  opacity: var(--chip-jump-opacity, 0);
  transition: opacity var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_md_bot_chip_btn:hover {
    --chip-jump-opacity: 1;
    background-color: var(--cete-active);
    border-color: var(--cete-accent-ring);
    color: var(--cete-accent);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cete_md_bot_chip_btn, .cete_md_bot_chip_btn .cete_md_bot_avatar::before { transition: none; }
}
.cete_md_bot_avatar {
  align-self: center;
  flex-shrink: 0;
  margin-inline-end: 5px;
  border-radius: 50% !important;
}
.cete_md_bot_chip_compact .cete_md_bot_avatar { margin-inline-end: 4px; }
.cete_md_bot_name {
  min-width: 0;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_dm_title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: nowrap;
}
.cete_dm_subcount {
  color: var(--cete-fg-4);
  font-weight: 400;
}

/* ── Dropdowns: one native select. The list keeps its semantics and opens above everything, also inside dialogs. ── */
.cete_select { position: relative; display: flex; min-width: 0; width: 100%; }
.cete_select > select.cete_input { flex: 1; width: 100%; height: 36px; }
.cete_select_compact { width: auto; min-width: 112px; }
.cete_select_leading { position: absolute; z-index: 1; left: 10px; top: 0; bottom: 0; display: flex; align-items: center; pointer-events: none; }
:is(.cete_shell, .cete_cfg_shell) .cete_select:has(> .cete_select_leading) > select.cete_input { padding-inline-start: 38px; }
/* A theme's swatch pairs its background with its button color, a little stronger than on the page and the same in light and dark. */
${themeNames.map(name => `[data-swatch=${name}] { --swatch-page: ${themes[name].swatch[0]}; --swatch-button: ${themes[name].swatch[1]}; }`).join('\n')}
.cete_swatch_pick { position: relative; display: flex; min-width: 0; }
.cete_swatch_pick::before, .cete_swatch_pick option::before {
  content: ""; box-sizing: border-box; flex: none; width: 18px; height: 18px; box-shadow: 0 0 0 1px var(--cete-line-strong);
  border-radius: 50%; corner-shape: round; background: linear-gradient(135deg, var(--swatch-page) 50%, var(--swatch-button) 50%);
}
.cete_swatch_pick::before { position: absolute; z-index: 1; left: 10px; top: calc(50% - 9px); pointer-events: none; }
.cete_cfg_shell .cete_swatch_pick select.cete_input { padding-inline-start: 38px; }
:is(.cete_shell, .cete_cfg_shell) :is(select, .cete_model_select):focus-visible {
  outline: 1px solid var(--cete-accent-ring); outline-offset: -1px; box-shadow: none;
}
@supports (appearance: base-select) and selector(::picker(select)) {
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select,
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select::picker(select) { appearance: base-select; }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select {
    align-items: center; cursor: pointer; min-width: 0; gap: 8px; text-overflow: ellipsis;
  }
  :is(.cete_shell, .cete_cfg_shell) select.cete_input { padding-inline: 10px 12px; border-radius: 10px; }
  :is(.cete_shell, .cete_cfg_shell) select:disabled { cursor: not-allowed; opacity: .55; }
  :is(.cete_shell, .cete_cfg_shell) select:focus { box-shadow: none; }
  :is(.cete_shell, .cete_cfg_shell) select:open {
    outline: none; border-color: var(--cete-accent-ring); background: var(--cete-surface);
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select::picker-icon {
    content: ""; flex: none; width: 6px; height: 6px; margin: -3px 2px 0 auto;
    border: solid var(--cete-fg-3); border-width: 0 1.5px 1.5px 0; transform: rotate(45deg);
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select:open::picker-icon { transform: translateY(3px) rotate(225deg); }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select::picker(select) {
    box-sizing: border-box; margin-block: 6px; padding: 6px;
    min-width: max(anchor-size(width), 144px); max-width: min(320px, 94vw); max-height: min(330px, 46dvh);
    overflow: auto; overscroll-behavior: contain;
    color: var(--cete-fg); background: var(--cete-surface); border: 1px solid var(--cete-line);
    border-radius: 16px; box-shadow: var(--cete-picker-shadow); font: inherit;
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select::picker(select)::-webkit-scrollbar { width: 8px; }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select::picker(select)::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--cete-fg) 18%, transparent); background-clip: padding-box; border: 2px solid transparent; border-radius: 10px;
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select::picker(select)::-webkit-scrollbar-thumb:hover { background-color: color-mix(in srgb, var(--cete-fg) 34%, transparent); }
  /* The ends stay clear of the round corners. */
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select::picker(select)::-webkit-scrollbar-track { background: transparent; margin-block: 10px; }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select optgroup {
    padding: 6px 0 0; border-top: 1px solid var(--cete-line); margin-top: 4px;
    font-size: 12px; font-weight: 500; color: var(--cete-fg-3);
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option {
    display: flex; align-items: center; gap: 10px; min-height: 34px; box-sizing: border-box; padding: 6px 10px; border-radius: 10px;
    background: transparent; color: var(--cete-fg); cursor: pointer; font-size: 13px; font-weight: 400;
    line-height: 1.45; white-space: normal; overflow-wrap: anywhere;
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option::checkmark {
    order: 1; margin-left: auto; content: ""; flex: none; width: 5px; height: 10px;
    border: solid currentColor; border-width: 0 1.6px 1.6px 0; transform: translate(-2px,-1px) rotate(45deg);
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option:checked { font-weight: 550; }
  .cete_select option[hidden] { display: none; }
  /* Second line. It is not part of the option's text, so the closed field shows the name alone. */
  .cete_select > select:has(option[data-sub])::picker(select) { min-width: max(anchor-size(width), 240px); }
  .cete_select option[data-sub] { flex-wrap: wrap; row-gap: 0; }
  .cete_select option[data-sub]::after {
    /* As wide as the list, which follows the names and the field. A long line ends in an ellipsis. */
    content: attr(data-sub); order: 2; flex: 1 0 100%; contain: inline-size; box-sizing: border-box; padding-inline-start: 30px; font-size: 12px; font-weight: 400; color: var(--cete-fg-3);
    overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option:disabled { color: var(--cete-fg-4); cursor: default; }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option:is(:hover,:focus-visible):enabled {
    outline: 0; background: var(--cete-hover);
  }
  @media (prefers-reduced-motion: no-preference) {
    :is(.cete_shell, .cete_cfg_shell):not([data-cete-still=true]) select::picker-icon { transition: transform var(--cete-fast); }
    :is(.cete_shell, .cete_cfg_shell):not([data-cete-still=true]) select:open::picker(select) { animation: cete_select_in var(--cete-fast) ease-out; }
  }
}
@keyframes cete_select_in {
  from { opacity: 0; transform: translateY(-4px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

/* ── Smooth Collapsible Section (SmoothCollapse) ── */
.cete_disclosure {
  border-top: 1px solid var(--cete-line);
  padding-top: 6px;
}
.cete_disclosure.cete_cfg_card {
  border-top: 1px solid var(--cete-line);
  padding: 10px 14px;
}
.cete_collapse_trigger {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 2px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: color var(--cete-fast) ease;
}
.cete_collapse_trigger:hover {
  color: var(--cete-fg);
}
.cete_collapse_chevron {
  display: inline-flex;
  color: var(--cete-fg-3);
  transition: transform var(--cete-move) var(--cete-ease), color var(--cete-fast) ease;
  flex-shrink: 0;
}
.cete_disclosure[data-open="true"] .cete_collapse_chevron {
  transform: rotate(90deg);
  color: var(--cete-accent);
}
.cete_collapse_region {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows var(--cete-move) var(--cete-ease), opacity var(--cete-move) ease;
}
.cete_disclosure[data-open="true"] .cete_collapse_region {
  grid-template-rows: 1fr;
  opacity: 1;
}
.cete_collapse_body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 10px 0 4px;
}

/* ── Tag Chips Input & Overlapping Avatar Stack ── */
.cete_tag_input {
  min-height: 36px;
  padding: 4px 8px;
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--dsw-alias-bg-base, transparent);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  cursor: text;
  transition: border-color var(--cete-fast) ease, box-shadow var(--cete-fast) ease;
}
.cete_tag_input:focus-within {
  border-color: color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 60%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--cete-brand, var(--cete-accent)) 12%, transparent);
}
.cete_shell .cete_tag_field:focus-visible,
.cete_cfg_shell .cete_tag_field:focus-visible {
  outline: none;
}
.cete_tag_chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 5px 0 8px;
  border-radius: 6px;
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
  font-size: 12px;
  font-weight: 500;
  max-width: 100%;
}
.cete_tag_chip span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_tag_chip_x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  opacity: 0.72;
  cursor: pointer;
}
.cete_tag_chip_x:hover {
  opacity: 1;
  background: color-mix(in srgb, var(--cete-err) 16%, transparent);
  color: var(--cete-err);
}
.cete_tag_field {
  flex: 1 1 90px;
  min-width: 72px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 13px;
  outline: none;
  padding: 0 2px;
}
.cete_tag_field::placeholder { color: var(--dsw-alias-label-caption, #9ca3af); }

.cete_av_stack {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.cete_av_stack > * {
  transition: transform var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_av_stack > *:hover {
    transform: translateY(-2px);
    z-index: 4;
  }
}
`
