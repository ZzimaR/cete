export const attentionStyles = `
/* ── Requests and failures that need the user ── */
.cete_need { display: grid; place-items: center; width: 20px; height: 20px; flex: none; }
.cete_need:is([data-need=approval],[data-need=task]) { color: var(--cete-amber); }
.cete_need[data-need=failed] { color: var(--cete-err); }
.cete_item_sub:is([data-need=approval],[data-need=task]) { color: var(--cete-amber); font-weight: 500; }
.cete_item_sub[data-need=failed] { color: var(--cete-err); font-weight: 500; }
.cete_workspace_nav .cete_nav_badge_need { background: var(--cete-amber); color: var(--cete-canvas); }
/* One-pixel eyes barely show the slumped pose, so the creature loses its color too. */
.cete_av[data-state=failed] { filter: saturate(0.3); }

.cete_approval {
  display: flex; flex-direction: column; gap: 8px;
  box-sizing: border-box; width: 100%; max-width: var(--cete-content-width); margin: 0 auto 8px; padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--cete-amber) 45%, var(--cete-line));
  border-left: 3px solid var(--cete-amber);
  border-radius: 8px; background: var(--cete-surface-raised);
  box-shadow: var(--cete-shadow-raised);
  font-size: 13px; line-height: 1.5;
  animation: cete_in var(--cete-move) var(--cete-ease) both;
}
.cete_approval[data-risk='high'] {
  border-color: color-mix(in srgb, var(--cete-err) 45%, var(--cete-line));
  border-left-color: var(--cete-err);
}
.cete_approval[data-risk='low'] {
  border-color: color-mix(in srgb, var(--cete-brand) 38%, var(--cete-line));
  border-left-color: var(--cete-brand);
}
.cete_approval > header { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cete_approval > header > strong { flex: 1; min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.cete_approval > header > .cete_text_action { flex: none; max-width: 45%; }
.cete_approval > p { margin: 0; color: var(--cete-fg-2); overflow-wrap: anywhere; }
.cete_approval_meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-size: 12px; color: var(--cete-fg-3); }
.cete_approval_meta > code:first-child { font-family: var(--cete-mono); padding: 1px 6px; border-radius: 4px; background: var(--cete-subtle); color: var(--cete-fg-2); }
.cete_approval_path { color: var(--cete-fg-2); font-family: var(--cete-mono); font-size: 12px; overflow-wrap: anywhere; }
.cete_approval > pre {
  margin: 0; padding: 8px 10px; max-height: min(32vh, 260px); overflow: auto;
  border: 1px solid var(--cete-line); border-radius: 6px; background: var(--cete-surface-sunken);
  font: 12px/1.55 var(--cete-mono, ui-monospace, monospace); white-space: pre-wrap; overflow-wrap: anywhere;
}
.cete_approval > pre > span { display: block; padding-inline: 4px; margin-inline: -4px; border-radius: 2px; }
.cete_approval > pre > [data-kind=add] { color: var(--cete-ok); background: color-mix(in srgb, var(--cete-ok) 10%, transparent); }
.cete_approval > pre > [data-kind=delete] { color: var(--cete-err); background: color-mix(in srgb, var(--cete-err) 10%, transparent); }
.cete_approval > pre > [data-kind=range] { color: var(--cete-fg-3); }
.cete_approval > footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 2px; }
.cete_approval > footer > small { margin-right: auto; color: var(--cete-fg-3); font-size: 12px; }

.cete_ending {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 4px 10px;
  width: 100%; box-sizing: border-box; padding: 8px 8px 8px 12px;
  border-radius: 10px; font-size: 13px; line-height: 1.5;
  color: var(--cete-fg-2); background: var(--cete-subtle);
}
.cete_ending[data-tone=error] { color: var(--cete-err); background: color-mix(in srgb, var(--cete-err) 8%, transparent); }
.cete_ending > div { min-width: 0; overflow-wrap: anywhere; }
.cete_ending summary { width: fit-content; cursor: pointer; font-size: 12px; color: var(--cete-fg-3); }
.cete_ending code { display: block; padding: 4px 0; font-size: 12px; color: var(--cete-fg-2); white-space: pre-wrap; }
.cete_ending_actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }


.cete_needs { flex: 0 1 auto; max-height: 60%; overflow-y: auto; padding: 12px 16px 4px; }
.cete_needs h3 { margin: 0 0 8px; font-size: 13px; font-weight: 600; color: var(--cete-fg-2); }
.cete_needs h3 span { margin-left: 4px; font-weight: 500; color: var(--cete-fg-3); }
.cete_needs .cete_approval { max-width: none; }
.cete_need_row {
  display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 8px 4px 12px; margin-bottom: 8px;
  border: 1px solid var(--cete-line); border-radius: 10px; background: var(--cete-surface); font-size: 13px;
}
.cete_need_row > svg { flex: none; color: var(--cete-err); }
.cete_need_row > span:not([class]) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_need_row > small { flex: none; color: var(--cete-fg-3); }
.cete_need_task {
  display: grid; gap: 4px; padding: 6px 8px 10px 12px; margin-bottom: 8px;
  border: 1px solid var(--cete-line); border-radius: 10px; background: var(--cete-surface); font-size: 13px;
}
.cete_need_task > header { display: flex; align-items: center; gap: 8px; }
.cete_need_task > header > svg { flex: none; color: var(--cete-amber); }
.cete_need_task > header > strong { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_need_team { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding-left: 23px; color: var(--cete-fg-3); font-size: 12px; }
.cete_need_team em { font-style: normal; color: var(--cete-amber); }
.cete_need_task:is([data-reason=verification],[data-reason=interrupted],[data-reason=file_conflict],[data-reason=missing]) :is(header > svg, em) { color: var(--cete-err); }
.cete_need_task > .cete_question { margin: 6px 4px 0 23px; }

@media (max-width: 767px) {
  .cete_ending { grid-template-columns: auto minmax(0, 1fr); }
  .cete_ending_actions { grid-column: 2; justify-content: flex-start; }
}
@media (pointer: coarse) {
  .cete_approval > footer .cete_btn, .cete_ending_actions .cete_btn { min-height: 44px; }
}
`
