export const menuStyles = `
/* ── Menus: one surface and one row ── */
.cete_popover {
  position: fixed; inset: auto; margin: 0; box-sizing: border-box; min-width: 168px; max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 16px); overflow: auto; overscroll-behavior: contain;
  font-size: 13px;
}
.cete_shell .cete_popover::-webkit-scrollbar-track { margin-block: 10px; }
.cete_popover[data-ready=false] { opacity: 0; }
:is(.cete_shell, .cete_cfg_shell) {
  --cete-picker-shadow: 0 1px 2px light-dark(#1018200d, #00000066), 0 6px 16px -4px light-dark(#1018201a, #00000066),
    0 20px 44px -12px light-dark(#10182033, #000000b3);
}
/* The rows have a 10px radius, so the corners stay parallel. */
.cete_popover, .cete_mention_pop {
  padding: 6px; border: 1px solid var(--cete-line); border-radius: 16px;
  background: var(--cete-surface); color: var(--cete-fg); box-shadow: var(--cete-picker-shadow);
}
.cete_menu_row {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 34px; box-sizing: border-box; padding: 6px 10px; border: 0;
  border-radius: 10px; background: transparent; color: inherit; font: inherit; line-height: 1.45; text-align: start; cursor: pointer;
}
.cete_menu_row:enabled:is(:hover, :focus-visible) { background: var(--cete-hover); outline: none; }
.cete_menu_row:disabled { opacity: .5; cursor: default; }
.cete_menu_row > :is(svg, img) { flex: none; color: var(--cete-fg-3); }
.cete_menu_row > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cete_menu_row b { display: block; font-weight: inherit; }
.cete_menu_row em { display: block; text-wrap: balance; font-style: normal; font-weight: 400; font-size: 12px; color: var(--cete-fg-3); }
.cete_menu_row small { margin-inline-start: 8px; font-size: 12px; font-weight: 400; color: var(--cete-fg-3); font-variant-numeric: tabular-nums; }
.cete_menu_row:is([aria-checked=true], [aria-pressed=true], [aria-selected=true]) { font-weight: 550; }
.cete_menu_title { display: block; padding: 6px 10px 3px; font-size: 12px; color: var(--cete-fg-3); }
.cete_menu_title:has(.cete_provider_mark) { display: flex; align-items: center; gap: 8px; }
.cete_menu_title .cete_provider_mark { width: 18px; height: 18px; font-size: 11px; border-radius: 6px; }
.cete_menu_title .cete_provider_mark[data-logo] { border: 0; background: none; }
.cete_menu_title .cete_provider_mark img { width: 16px; height: 16px; }
.cete_menu { max-width: min(340px, calc(100vw - 16px)); }
.cete_popover [role=group] + [role=group] { margin-top: 5px; padding-top: 5px; border-top: 1px solid var(--cete-line); }
.cete_model_options { max-height: min(420px, 60dvh); }
.cete_model_options .cete_model_search { position: sticky; top: 0; z-index: 1; margin-bottom: 4px; background: var(--cete-surface); box-shadow: inset 0 0 0 1px var(--cete-line); }
.cete_model_select { display: flex; align-items: center; gap: 8px; width: 100%; text-align: start; cursor: pointer; }
.cete_model_select > :is(span, small) { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_model_select > small { flex: 1; font-size: 12px; color: var(--cete-fg-3); }
.cete_model_select > svg { flex: none; color: var(--cete-fg-3); }
@media (pointer: coarse) { .cete_menu_row { min-height: 44px; } }
@media (prefers-reduced-motion: no-preference) {
  /* Menus only fade. Growing by a few percent redraws every letter and picture at sizes in between, which looks like a twitch. */
  .cete_popover[data-ready=true], .cete_mention_pop { animation: cete_fade var(--cete-fast) ease-out; }
  /* One highlight glides from row to row. */
  :is(.cete_popover, [data-glide])::before {
    content: ""; position: absolute; pointer-events: none; z-index: -1;
    inset: 0 6px auto; height: var(--row-height, 0px); transform: translateY(var(--row-top, 0px));
    background: var(--cete-hover); border-radius: 10px; opacity: 0; transition: opacity var(--cete-fast);
  }
  [data-glide]::before { inset-inline: 0 4px; }
  :is(.cete_popover:has(.cete_menu_row:enabled:is(:hover, :focus-visible)), [data-glide]:has(.cete_menu_row:is(:hover, :focus-within)))::before {
    opacity: 1; transition: opacity var(--cete-fast), transform var(--cete-move) var(--cete-ease), height var(--cete-move) ease;
  }
  .cete_popover .cete_menu_row:enabled:is(:hover, :focus-visible) { background: transparent; }
}
`
