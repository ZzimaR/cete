export const tabStyles = `
/* ── Tabs and short choices ── */
.cete_segment {
  display: inline-flex; flex-wrap: wrap; align-self: flex-start; gap: 2px; min-width: 0; max-width: 100%; box-sizing: border-box; padding: 3px;
  border-radius: 8px; background: var(--cete-subtle);
}
.cete_segment_opt {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 0; min-height: 28px; padding: 3px 12px; border: 0; border-radius: 6px;
  background: transparent; color: var(--cete-fg-3); font: inherit; font-size: 13px; font-weight: 500; cursor: pointer;
  transition: color var(--cete-fast) ease, background var(--cete-fast) ease, box-shadow var(--cete-fast) ease;
}
.cete_segment_opt > span:not(.cete_count) { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cete_segment_opt:hover:enabled { color: var(--cete-fg); }
.cete_segment_opt[data-active=true] {
  background: light-dark(var(--cete-surface-raised), color-mix(in srgb, var(--cete-fg) 17%, var(--cete-surface-raised))); color: var(--cete-fg); font-weight: 600;
  box-shadow: var(--cete-shadow-raised);
}
.cete_segment_opt:disabled { opacity: .45; cursor: not-allowed; }
.cete_segment[data-fill] { display: flex; align-self: stretch; }
.cete_segment[data-fill] .cete_segment_opt { flex: 1; padding-inline: 6px; }
.cete_segment_4 { display: grid !important; grid-template-columns: repeat(4, minmax(0, 1fr)); }
@media (max-width: 560px) { .cete_segment_4 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.cete_line_tabs { display: flex; flex-shrink: 0; align-items: center; gap: 6px; border-bottom: 1px solid var(--cete-line); overflow-x: auto; scrollbar-width: none; }
.cete_line_tab {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 10px 8px; border: 0; background: transparent;
  color: var(--cete-fg-2); font: inherit; font-size: 13px; font-weight: 500; white-space: nowrap; cursor: pointer; transition: color var(--cete-fast) ease;
}
.cete_line_tab:hover { color: var(--cete-fg); }
.cete_line_tab[data-active=true] { color: var(--cete-brand); font-weight: 600; }
.cete_line_tab[data-active=true]::after {
  content: ""; position: absolute; inset: auto 6px 0; height: 2px; border-radius: 999px; background: var(--cete-brand);
}
@media (prefers-reduced-motion: no-preference) {
  .cete_line_tab[data-active=true]::after { animation: cete_tab_bar var(--cete-fast) var(--cete-ease) both; }
  @keyframes cete_tab_bar { from { transform: scaleX(0.35); opacity: 0; } }
}
.cete_line_tabs[data-fill] .cete_line_tab { flex: 1; }
/* A long rail scrolls. It fades where more follows, and a slim bar keeps to the edge without moving the icons. */
.cete_rail_tabs {
  align-self: stretch; display: flex; flex-direction: column; align-items: center; gap: 4px; min-height: 0; padding-block: 8px;
  overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable both-edges;
  mask-image: linear-gradient(transparent, #000 var(--cete-fade-start), #000 calc(100% - var(--cete-fade-end)), transparent);
}
.cete_shell .cete_rail_tabs::-webkit-scrollbar { width: 4px; }
.cete_shell .cete_rail_tabs::-webkit-scrollbar-thumb { border: 0; }
/* Follows the scroll position. A list that fits has no position, and so no fade. */
@property --cete-fade-start { syntax: '<length>'; inherits: false; initial-value: 0px; }
@property --cete-fade-end { syntax: '<length>'; inherits: false; initial-value: 0px; }
.cete_rail_tabs { animation: cete_edges linear both; animation-timeline: scroll(self); }
@keyframes cete_edges {
  from { --cete-fade-start: 0px; --cete-fade-end: 32px; }
  15% { --cete-fade-start: 32px; }
  85% { --cete-fade-end: 32px; }
  to { --cete-fade-start: 32px; --cete-fade-end: 0px; }
}
.cete_rail_tab {
  position: relative; display: grid; place-items: center; flex: none; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 6px;
  background: transparent; color: var(--cete-fg-3); cursor: pointer; transition: background var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_rail_tab:hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_rail_tab[data-active=true] { background: var(--cete-selected); color: var(--cete-fg); }
.cete_rail_tab > .cete_count { position: absolute; top: 2px; right: 2px; min-width: 16px; height: 16px; padding: 0 4px; font-size: 11px; }
.cete_shell :is(.cete_line_tab, .cete_segment_opt, .cete_rail_tab):focus-visible { outline: 2px solid var(--cete-focus); outline-offset: -2px; }
.cete_count {
  display: inline-flex; align-items: center; justify-content: center; flex: none; box-sizing: border-box; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px;
  background: var(--cete-subtle); color: var(--cete-fg-2); font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums;
}
.cete_empty { display: grid; justify-items: center; gap: 12px; padding: 26px 16px; text-align: center; color: var(--cete-fg-3); font-size: 13px; line-height: 1.6; }
.cete_empty[data-fill] { margin: auto; }
.cete_empty > strong { color: var(--cete-fg-2); font-size: 14px; }
@media (forced-colors: active) { :is(.cete_segment_opt, .cete_line_tab, .cete_rail_tab)[data-active=true] { outline: 2px solid; } }
`
