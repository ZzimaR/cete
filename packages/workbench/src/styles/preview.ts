export const previewStyles = `
.cete_inspect { container: inspect / size; flex: 1; min-width: 0; display: flex; position: relative; }
.cete_file_preview {
  display: flex; flex-direction: column; position: relative; flex: none;
  width: clamp(360px, var(--preview-width), calc(100% - 390px)); min-width: 0; min-height: 0;
  background: var(--cete-canvas); border-left: 1px solid var(--cete-line);
  container: preview / inline-size;
}
.cete_inspector_content:not([hidden]) { display: contents; }
.cete_inspector_tabs { flex: 1; }
.cete_file_preview > .cete_preview_bar { flex: none; }
/* Every section starts with the same quiet row, and headings inside it look like those in the sidebar. */
.cete_inspector_bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 34px; margin-bottom: 8px; }
.cete_inspector_heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-block: 18px 6px; color: var(--cete-fg-3); font-size: 12px; }
.cete_inspector_heading strong { font-weight: 500; }
.cete_side_question small { color: var(--cete-fg-3); font-size: 12px; flex: none; }
:is(.cete_side_body, .cete_work) > .cete_empty { padding-top: 18vh; }
.cete_side_body > .cete_inspector_heading:first-child, .cete_work > .cete_inspector_heading { margin-top: 0; }
.cete_empty > svg { color: var(--cete-fg-4); }
.cete_review_files { border: 1px solid var(--cete-line); border-radius: 10px; overflow: hidden; background: var(--cete-surface); }
.cete_review_file + .cete_review_file { border-top: 1px solid var(--cete-line); }
.cete_review_file .cete_change_entry { height: 36px; padding-inline: 12px; gap: 8px; border-radius: 0; font-size: 13px; }
.cete_review_file .cete_change_entry > svg { color: var(--cete-fg-4); }
.cete_review_file .cete_change_entry[aria-expanded=true] { background: var(--cete-subtle); }
.cete_review_file > .cete_spinner { margin: 12px; }
.cete_review_file > .cete_notice { margin: 8px; }
.cete_review_file .cete_diff { padding-block: 4px; border-top: 1px solid var(--cete-line); font-family: var(--cete-mono); font-size: 12px; }
.cete_diff_note { min-height: 9px; padding: 2px 12px; color: var(--cete-fg-3); }
.cete_diff_note:empty { margin-block: 4px; padding: 0; min-height: 0; border-top: 1px dashed var(--cete-line-strong); }
.cete_console_entry { border: 1px solid var(--cete-line); border-radius: 10px; overflow: hidden; background: var(--cete-surface); font-size: 12px; }
.cete_console_entry + .cete_console_entry { margin-top: 10px; }
.cete_console_entry header { display: flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 6px 0 12px; }
.cete_console_entry header > :is(svg, .cete_spinner) { flex: none; }
.cete_console_entry header[data-state=done] > svg { color: var(--cete-ok); }
.cete_console_entry header[data-state=failed] > :is(svg, small) { color: var(--cete-err); }
.cete_console_entry code { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-family: var(--cete-mono); color: var(--cete-fg); }
.cete_console_entry small { flex: none; padding-right: 6px; font-size: 12px; }
.cete_console_entry pre {
  max-height: 260px; margin: 0; padding: 10px 12px; overflow: auto; border-top: 1px solid var(--cete-line); background: var(--cete-subtle);
  color: var(--cete-fg-2); font-family: var(--cete-mono); line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere;
}
.cete_side_question { display: flex; flex-direction: column; gap: 10px; min-height: 100%; font-size: 14px; line-height: 1.6; }
.cete_side_question > article { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding-bottom: 8px; }
.cete_side_question > article > p { align-self: flex-end; margin: 0; background: var(--cete-hover); padding: 9px 12px; border-radius: 10px; white-space: pre-wrap; }
.cete_side_question > form {
  position: sticky; bottom: -16px; display: flex; flex-direction: column; gap: 8px;
  margin: auto 0 -16px; padding-block: 8px 16px; background: var(--cete-canvas);
}
.cete_side_ask {
  display: flex; align-items: flex-end; gap: 8px; padding: 6px 6px 6px 14px;
  border: 1px solid var(--cete-line-strong); border-radius: 16px; background: var(--cete-surface);
}
.cete_side_ask:focus-within { border-color: var(--cete-accent-ring); }
.cete_side_ask textarea {
  flex: 1; min-width: 0; max-height: 160px; padding: 5px 0; border: 0; background: none; color: inherit; font: inherit; line-height: 22px;
  resize: none; field-sizing: content;
}
.cete_shell .cete_side_ask textarea:focus-visible { outline: none; }
.cete_side_ask .cete_send { width: 32px; height: 32px; }
.cete_file_preview .cete_document_tabs { height: 42px; flex: none; }
.cete_preview_grip {
  position: absolute; z-index: 2; left: -4px; inset-block: 0; width: 8px;
  cursor: col-resize; touch-action: none;
}
.cete_preview_grip::after {
  content: ''; position: absolute; left: 3px; width: 2px; height: 100%; transition: background var(--cete-fast);
}
.cete_preview_grip:is(:hover, :active, :focus-visible)::after { background: var(--cete-accent-ring); }
.cete_preview_bar {
  display: flex; align-items: center; gap: 4px; padding: 0 10px;
  height: max(52px, var(--dsh-frame-top-clearance, 52px)); border-bottom: 1px solid var(--cete-line);
}
.cete_preview_tabs {
  display: flex; align-items: center; gap: 3px; flex: 1; min-width: 0;
  overflow-x: auto; padding-block: 4px;
}
.cete_preview_tabs > div {
  display: flex; align-items: center; flex: 0 0 auto; min-width: 0; max-width: min(224px, 100%);
  padding: 0 4px; color: var(--cete-fg-3); border-radius: 10px;
}
.cete_preview_tabs > div:hover { background: var(--cete-hover); }
.cete_preview_tabs > div[data-selected=true] { background: var(--cete-subtle); color: var(--cete-fg); }
.cete_preview_tabs [role=tab] {
  display: flex; gap: 7px; align-items: center; min-width: 0; height: 32px; padding: 0 6px;
  background: none; border: 0; font: inherit; font-size: 13px; color: inherit; cursor: pointer;
}
.cete_preview_tabs [role=tab] svg { flex: none; }
.cete_preview_tabs [role=tab] bdi { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_preview_tabs .cete_icon_btn { width: 22px; height: 22px; }
.cete_shell .cete_preview_tabs button:focus-visible { outline-offset: -2px; border-radius: 6px; }
.cete_preview_pane:not([hidden]) { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.cete_preview_pane[hidden] { display: none; }
.cete_web_tools { display: flex; align-items: center; gap: 5px; padding: 8px 12px; border-bottom: 1px solid var(--cete-line); }
.cete_web_tools label {
  display: flex; gap: 7px; flex: 1; min-width: 0; padding: 0 11px; align-items: center;
  background: var(--cete-subtle); color: var(--cete-fg-3); border-radius: 16px;
}
.cete_web_tools label:focus-within { box-shadow: 0 0 0 1px var(--cete-accent-ring); }
.cete_web_tools input { flex: 1; min-width: 0; height: 32px; font-size: 13px; color: var(--cete-fg); border: none; background: none; }
.cete_shell .cete_web_tools input:focus-visible { outline: none; }
.cete_web_frame { flex: 1; min-height: 0; position: relative; }
.cete_web_frame[aria-busy=true]::before { content: ''; position: absolute; inset-inline: 0; height: 2px; background: var(--cete-accent); }
.cete_web_frame iframe { display: block; width: 100%; height: 100%; border: none; background: var(--cete-canvas); color-scheme: inherit; }
.cete_file_preview footer a { color: var(--cete-accent); text-decoration: none; }
.cete_file_preview footer a:hover { text-decoration: underline; }
@container preview (max-width: 439px) {
  .cete_preview_bar { padding-inline: 6px; gap: 2px; }
  .cete_preview_tabs [role=tab] { height: 36px; }
  .cete_preview_tabs .cete_icon_btn { width: 28px; height: 28px; }
}
@media (prefers-reduced-motion: no-preference) {
  .cete_file_preview { animation: cete_preview_in var(--cete-fast) ease-out; }
  @keyframes cete_preview_in { from { opacity: 0; transform: translateX(5px); } }
}
.cete_file_notice { padding: 24px 16px; line-height: 1.65; color: var(--cete-fg-2); }
.cete_file_tools, .cete_file_preview footer {
  display: flex; align-items: center; gap: 2px; padding: 5px 12px; flex-wrap: wrap;
  color: var(--cete-fg-3); font-size: 12px;
}
.cete_file_tools { border-bottom: 1px solid var(--cete-line); }
.cete_file_tools > :first-child, .cete_file_preview footer span:first-child { margin-right: auto; }
.cete_file_tools > span { margin-left: 4px; }
.cete_file_tools button {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 0 7px; min-width: 28px; min-height: 28px; cursor: pointer;
  font: inherit; color: inherit; background: transparent; border: none; border-radius: 6px;
}
.cete_file_tools button:hover { background: var(--cete-hover); color: var(--cete-fg); }
.cete_file_tools button[aria-pressed=true] { background: var(--cete-subtle); color: var(--cete-fg); }
.cete_file_modes { display: flex; gap: 3px; }
.cete_file_preview footer { border-top: 1px solid var(--cete-line); gap: 14px; padding: 8px 16px; }
.cete_file_doc, .cete_file_source {
  min-height: 0; margin: 0; overflow: auto; flex: 1; user-select: text; overscroll-behavior: contain;
}
.cete_file_source {
  --gutter: calc(var(--digits) * 1ch + 32px);
  padding: 14px 12px 24px 14px;
  font-family: var(--cete-mono);
  font-size: 13px;
  line-height: 1.72;
  tab-size: 2;
  white-space: pre;
}
.cete_file_source:has(.cete_source_line) {
  padding-left: calc(var(--gutter) + 14px);
  background: linear-gradient(var(--cete-line), var(--cete-line)) calc(var(--gutter) - 1px) 0 / 1px 100% no-repeat local;
}
.cete_file_source[data-wrap=true] { white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_source_line::before {
  content: attr(data-number); display: inline-block; vertical-align: top; text-align: right;
  box-sizing: border-box; width: var(--gutter); margin-left: calc(-14px - var(--gutter)); margin-right: 14px;
  padding-right: 12px; color: var(--cete-fg-4); user-select: none;
}
.cete_source_line:hover::before { color: var(--cete-accent); }
.cete_file_doc { padding: 22px clamp(16px, 3cqw, 36px); font-size: 14px; line-height: 1.75; overflow-wrap: anywhere; }
.cete_file_doc > .cete_md { max-width: 780px; margin: auto; }
.cete_file_doc .cete_md h1 { font-size: 1.6em; padding-bottom: 12px; border-bottom: 1px solid var(--cete-line); }
.cete_file_doc .cete_md h2 { font-size: 1.22em; margin: 24px 0 12px; }
.cete_file_doc .cete_md :is(ul,ol) { padding-left: 22px; }
.cete_file_preview[data-wide=true] { position: absolute; inset: 0; width: 100%; z-index: 31; }
.cete_file_preview[data-wide=true] .cete_preview_grip { display: none; }
@container inspect (width > 790px) {
  .cete_main:has(+ .cete_file_preview[data-wide=true]) { visibility: hidden; }
}
.cete_inspect { --cete-inspector-height: 43cqh; }
.cete_inspect:has(> .cete_proj_drawer:not([data-view=overview])) { --cete-inspector-height: max(43cqh, min(68cqh, 100cqh - 235px)); }
@container inspect (max-width: 790px) {
  .cete_main:has(+ .cete_file_preview) { margin-top: var(--cete-inspector-height); }
  .cete_file_preview .cete_preview_grip { display: none; }
  .cete_file_preview, .cete_file_preview[data-wide=true] { position: absolute; inset: 0 0 auto; height: var(--cete-inspector-height); width: 100%; border-bottom: 1px solid var(--cete-line); z-index: 31; }
  .cete_file_preview .cete_file_expand { display: none; }
  .cete_file_tools button, .cete_file_preview > header button { min-height: 34px; }
  .cete_file_source { --gutter: calc(var(--digits) * 1ch + 20px); font-size: 13px; }
  .cete_source_line::before { padding-right: 8px; }
}
`
