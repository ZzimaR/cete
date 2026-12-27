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
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.5;
  vertical-align: baseline;
  font-family: inherit;
  text-decoration: none;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}
.cete_md_bot_chip_compact {
  padding: 2px 8px;
  font-size: 12px;
  line-height: 1.45;
}
.cete_md_bot_chip_btn {
  --chip-tone: var(--cete-chip-c, var(--cete-accent));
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
  background: color-mix(in srgb, var(--chip-tone) 40%, #111827);
  color: white;
  font: 600 12px/1 sans-serif;
  pointer-events: none;
  opacity: var(--chip-jump-opacity, 0);
  transition: opacity 120ms ease;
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

/* ── Custom Dropdown (CeteSelect) ── */
.cete_select {
  position: relative;
  width: 100%;
}
.cete_select_compact {
  width: auto;
  min-width: 112px;
}
.cete_inline_select_field {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.cete_select_trigger {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding: 7px 10px;
  border-radius: var(--cete-r-sm, 9px);
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface-2);
  color: var(--cete-fg);
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}
.cete_select_trigger:hover:not(:disabled) {
  border-color: var(--cete-fg-3);
  background: var(--cete-hover);
}
.cete_select[data-open="true"] .cete_select_trigger {
  border-color: var(--cete-accent-ring);
}
.cete_select_trigger:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.cete_select_value {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
}
.cete_select_value_text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_select_leading {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.cete_select_chevron {
  display: inline-flex;
  color: var(--cete-fg-3);
  transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
  flex-shrink: 0;
}
.cete_select[data-open="true"] .cete_select_chevron {
  transform: rotate(180deg);
  color: var(--cete-accent);
}
.cete_select_menu {
  position: absolute;
  top: calc(100% + 5px);
  left: 0;
  right: 0;
  min-width: 180px;
  max-height: 240px;
  overflow-y: auto;
  padding: 4px;
  border-radius: var(--cete-r-md, 12px);
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface);
  box-shadow: var(--cete-picker-shadow);
  z-index: 60;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
/* Keep native select semantics and top-layer placement, including inside dialogs. */
:is(.cete_shell, .cete_cfg_shell, .cete_tool_card) {
  --cete-picker-shadow: 0 2px 6px #1514110a, 0 12px 34px -8px #15141133;
}
:is(.cete_shell, .cete_cfg_shell) :is(select, .cete_select_trigger):focus-visible {
  outline: 1px solid var(--cete-accent-ring); outline-offset: -1px; box-shadow: none;
}
@supports (appearance: base-select) and selector(::picker(select)) {
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select,
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select::picker(select) { appearance: base-select; }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select {
    align-items: center; cursor: pointer; min-width: 0; gap: 8px; text-overflow: ellipsis;
  }
  :is(.cete_shell, .cete_cfg_shell) select.cete_input { padding-inline: 10px 12px; border-radius: 9px; }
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
    box-sizing: border-box; margin-block: 5px; padding: 4px;
    min-width: max(anchor-size(width), 144px); max-width: min(420px, 94vw); max-height: min(330px, 46dvh);
    overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--cete-line-strong) transparent;
    color: var(--cete-fg); background: var(--cete-surface); border: 1px solid var(--cete-line);
    border-radius: 12px; box-shadow: var(--cete-picker-shadow); font: inherit;
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select optgroup {
    padding: 6px 0 0; border-top: 1px solid var(--cete-line); margin-top: 4px;
    font-size: 11.5px; font-weight: 500; color: var(--cete-fg-3);
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option {
    display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 8px;
    background: transparent; color: var(--cete-fg); cursor: pointer; font-size: 13px; font-weight: 400;
    line-height: 1.45; white-space: normal; overflow-wrap: anywhere;
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option::checkmark {
    order: 1; margin-left: auto; content: ""; flex: none; width: 5px; height: 10px;
    border: solid currentColor; border-width: 0 1.6px 1.6px 0; transform: translate(-2px,-1px) rotate(45deg);
  }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option:checked { font-weight: 550; }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option:disabled { color: var(--cete-fg-4); cursor: default; }
  :is(.cete_shell, .cete_cfg_shell, .cete_tool_card) select option:is(:hover,:focus-visible):enabled {
    outline: 0; background: var(--cete-accent-soft);
  }
  @media (prefers-reduced-motion: no-preference) {
    :is(.cete_shell, .cete_cfg_shell):not([data-cete-still=true]) select::picker-icon { transition: transform .16s; }
    :is(.cete_shell, .cete_cfg_shell):not([data-cete-still=true]) select:open::picker(select) { animation: cete_select_in .13s ease-out; }
  }
}
@media (prefers-reduced-motion: no-preference) {
  .cete_select_menu { animation: cete_select_in .14s ease-out; }
}
@keyframes cete_select_in {
  from { opacity: 0; transform: translateY(-4px) scale(0.99); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
.cete_select_option {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border: none;
  border-radius: var(--cete-r-sm, 8px);
  background: transparent;
  color: var(--cete-fg);
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.cete_select_option:hover:not(:disabled) {
  background: var(--cete-hover);
}
.cete_select_option[data-selected="true"] {
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
  font-weight: 500;
}
.cete_select_option:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.cete_select_option_main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}
.cete_select_option_body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}
.cete_select_option_row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.cete_select_option_label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_select_option_sub {
  font-size: 11px;
  color: var(--cete-fg-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_select_option_hint {
  font-size: 11px;
  color: var(--cete-fg-3);
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--cete-surface-2);
  flex-shrink: 0;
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
  transition: color 0.14s ease;
}
.cete_collapse_trigger:hover {
  color: var(--cete-fg);
}
.cete_collapse_chevron {
  display: inline-flex;
  color: var(--cete-fg-3);
  transition: transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), color 0.14s ease;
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
  transition: grid-template-rows 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.18s ease;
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
  border-radius: 9px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--dsw-alias-bg-base, transparent);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  cursor: text;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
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
  border-radius: 4px;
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
  font-size: 12.5px;
  outline: none;
  padding: 0 2px;
}
.cete_tag_field::placeholder { color: var(--dsw-alias-label-caption, #9ca3af); }

.cete_av_stack {
  display: inline-flex;
  align-items: center;
}
.cete_av_stack > * + * {
  margin-left: -6px;
}
.cete_av_stack > * {
  box-shadow: 0 0 0 2px var(--cete-surface), inset 0 0 0 1px rgba(255, 255, 255, 0.12);
  transition: transform 0.14s ease;
}
@media (hover: hover) {
  .cete_av_stack > *:hover {
    transform: translateY(-2px);
    z-index: 4;
  }
}
`
