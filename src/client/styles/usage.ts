export const usageStyles = `
.cete_usage_scroll { min-height:0; overflow:auto; padding:2px 6px 28px; font-variant-numeric:tabular-nums; font-size:13px; color:var(--cete-fg); }
.cete_usage_scroll > * + *, .cete_usage_box > * + * { margin-top:14px; }
.cete_usage_scroll :is(p,small) { color:var(--cete-fg-3); line-height:1.6; }
.cete_usage_grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; }
.cete_usage_grid > div,.cete_usage_box { border:1px solid var(--cete-line); border-radius:13px; padding:14px; overflow-wrap:anywhere; }
.cete_usage_grid > div:first-child { background:var(--cete-accent-soft); border-color:transparent; color:var(--cete-accent); }
.cete_usage_grid strong { display:block; font-size:20px; letter-spacing:-.03em; margin-top:6px; }
.cete_usage_line,.cete_usage_limit,.cete_usage form { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.cete_usage form { align-items:end; }
.cete_usage form label { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
.cete_usage form label:has(input[type=number]) { flex:1 1 125px; min-width:0; }
.cete_usage form select { flex:1 1 130px; min-width:0; }
.cete_usage .cete_input { width:100%; min-width:0; box-sizing:border-box; }
.cete_usage .cete_btn { white-space:normal; height:auto; min-height:30px; max-width:100%; overflow-wrap:anywhere; }
.cete_usage summary { cursor:pointer; font-weight:600; }
.cete_usage progress { accent-color:var(--cete-accent); height:8px; }
.cete_usage i { display:block; background:var(--cete-accent); }
.cete_usage i[data-kind=cached] { background:var(--cete-ok); }
.cete_usage i[data-kind=output] { background:var(--cete-done); }
.cete_usage_line i { display:inline-block; height:8px; width:8px; border-radius:3px; margin-right:5px; }
.cete_usage_chart { height:112px; display:flex; gap:4px; align-items:end; justify-content:space-around; border-bottom:1px solid var(--cete-line); background:repeating-linear-gradient(to top, transparent 0 27px,var(--cete-line) 27px 28px); }
.cete_usage_chart > div { display:flex; flex:1; flex-direction:column-reverse; height:100%; max-width:42px; transform-origin:bottom; }
.cete_usage_chart > div:is(:hover,:focus) { background:var(--cete-hover); }
.cete_usage_table { overflow:auto; max-height:320px; }
.cete_usage table { width:100%; text-align:right; border-collapse:collapse; }
.cete_usage :is(td,th) { padding:9px 6px; border-bottom:1px solid var(--cete-line); }
.cete_usage th { position:sticky; top:0; background:var(--cete-surface); color:var(--cete-fg-3); }
.cete_usage :is(td,th):first-child { text-align:left; overflow-wrap:anywhere; }
.cete_usage [role=alert] { color:var(--cete-err); }
@container tasks (max-width:620px) {
  .cete_usage_grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .cete_usage_grid strong { font-size:16px; }
  .cete_usage_scroll { padding-inline:0; font-size:12px; }
}
@media (prefers-reduced-motion:no-preference) {
  .cete_usage_chart > div { animation:cete_usage_rise .24s ease-out; }
  @keyframes cete_usage_rise { from { transform:scaleY(.1); opacity:.3; } }
}
`
