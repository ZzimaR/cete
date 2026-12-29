export const tabStyles = `
/* ── Tabs and short choices ── */
.cete_segment {
  display: inline-flex; flex-wrap: wrap; align-self: flex-start; gap: 2px; min-width: 0; max-width: 100%; box-sizing: border-box; padding: 3px;
  border-radius: 10px; background: var(--cete-subtle);
}
.cete_segment_opt {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 0; min-height: 28px; padding: 3px 12px; border: 0; border-radius: 6px;
  background: transparent; color: var(--cete-fg-3); font: inherit; font-size: 13px; cursor: pointer;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_segment_opt > span:not(.cete_count) { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cete_segment_opt:hover:enabled { color: var(--cete-fg); }
.cete_segment_opt[data-active=true] {
  background: light-dark(var(--cete-surface), color-mix(in srgb, var(--cete-fg) 17%, var(--cete-surface))); color: var(--cete-fg); font-weight: 600;
  box-shadow: 0 1px 3px #0000001c;
}
.cete_segment_opt:disabled { opacity: .45; cursor: not-allowed; }
.cete_segment[data-fill] { display: flex; align-self: stretch; }
.cete_segment[data-fill] .cete_segment_opt { flex: 1; padding-inline: 6px; }
.cete_segment_4 { display: grid !important; grid-template-columns: repeat(4, minmax(0, 1fr)); }
@media (max-width: 560px) { .cete_segment_4 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.cete_line_tabs { display: flex; flex-shrink: 0; align-items: center; gap: 6px; border-bottom: 1px solid var(--cete-line); overflow-x: auto; scrollbar-width: none; }
.cete_line_tab {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 10px 8px; border: 0; background: transparent;
  color: var(--cete-fg-2); font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer; transition: color var(--cete-fast) ease;
}
.cete_line_tab:hover { color: var(--cete-fg); }
.cete_line_tab[data-active=true] { color: var(--cete-fg); font-weight: 600; }
.cete_line_tab[data-active=true]::after {
  content: ""; position: absolute; inset: auto 6px 0; height: 2px; border-radius: 999px; background: var(--cete-accent);
}
.cete_line_tabs[data-fill] .cete_line_tab { flex: 1; }
@property --cete-fade-start { syntax: '<length>'; inherits: false; initial-value: 0px; }
@property --cete-fade-end { syntax: '<length>'; inherits: false; initial-value: 0px; }
.cete_bar_tabs {
  display: flex; align-items: center; min-width: 0; overflow-x: auto; scrollbar-width: none; scroll-padding-inline: 28px;
  mask-image: linear-gradient(90deg, transparent, #000 var(--cete-fade-start) calc(100% - var(--cete-fade-end)), transparent);
}
/* A side fades only while more tabs wait behind it. Without overflow the timeline is inactive and nothing fades. */
@supports (animation-timeline: scroll(self inline)) {
  .cete_bar_tabs { animation: cete-tab-fade linear both; animation-timeline: scroll(self inline); }
}
@keyframes cete-tab-fade {
  0% { --cete-fade-start: 0px; --cete-fade-end: 28px; }
  20% { --cete-fade-start: 28px; }
  80% { --cete-fade-end: 28px; }
  100% { --cete-fade-start: 28px; --cete-fade-end: 0px; }
}
.cete_bar_tab {
  flex: none; height: 28px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; color: var(--cete-fg-3);
  font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer; transition: background var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_bar_tab:hover { color: var(--cete-fg); background: var(--cete-hover); }
.cete_bar_tab[data-active=true] { color: var(--cete-fg); background: var(--cete-subtle); font-weight: 550; }
.cete_shell :is(.cete_line_tab, .cete_segment_opt, .cete_bar_tab):focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: -2px; }
.cete_count {
  display: inline-flex; align-items: center; justify-content: center; flex: none; box-sizing: border-box; min-width: 17px; height: 17px; padding: 0 5px; border-radius: 999px;
  background: var(--cete-accent-soft); color: var(--cete-accent); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums;
}
.cete_empty { display: grid; justify-items: center; gap: 12px; padding: 26px 16px; text-align: center; color: var(--cete-fg-3); font-size: 13px; line-height: 1.6; }
.cete_empty[data-fill] { margin: auto; }
.cete_empty > strong { color: var(--cete-fg-2); font-size: 14px; }
@media (forced-colors: active) { :is(.cete_segment_opt, .cete_line_tab, .cete_bar_tab)[data-active=true] { outline: 2px solid; } }
`
