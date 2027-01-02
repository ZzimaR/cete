export const previewStyles = `
.cete_inspect { container: inspect / size; flex: 1; min-width: 0; display: flex; position: relative; }
.cete_file_preview {
  display: flex; flex-direction: column; position: relative; flex: none;
  width: clamp(360px, var(--preview-width), calc(100% - 390px)); min-width: 0; min-height: 0;
  background: var(--cete-canvas); border-left: 1px solid var(--cete-line);
  container: preview / inline-size;
}
.cete_file_preview[hidden] { display: none; }
.cete_inspector_content:not([hidden]) { display: contents; }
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
  height: 52px; border-bottom: 1px solid var(--cete-line);
}
.cete_preview_tabs {
  display: flex; align-items: center; gap: 2px; flex: 0 1 auto; min-width: 0;
  overflow-x: auto; scrollbar-width: none; padding-block: 4px;
}
.cete_preview_tabs > div {
  position: relative; display: flex; align-items: center; flex: 0 0 auto; min-width: 0; max-width: 100%;
  color: var(--cete-fg-3); border-radius: 6px; transition: background var(--cete-fast) ease, color var(--cete-fast) ease;
}
.cete_preview_tabs > div:hover { background: var(--cete-hover); color: var(--cete-fg-2); }
.cete_preview_tabs > div[data-selected=true] { background: var(--cete-selected); color: var(--cete-fg); }
.cete_preview_tabs [role=tab] {
  display: flex; gap: 6px; align-items: center; min-width: 0; max-width: 200px; height: 30px; padding: 0 26px 0 9px;
  background: none; border: 0; border-radius: inherit; font: inherit; font-size: 13px; color: inherit; cursor: pointer;
}
.cete_preview_tabs [role=tab] svg { flex: none; }
.cete_preview_tabs [role=tab] bdi { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_preview_tabs .cete_icon_btn { position: absolute; right: 4px; width: 18px; height: 18px; border-radius: 6px; opacity: 0; }
.cete_preview_tabs > :is(:hover, :focus-within, [data-selected=true]) .cete_icon_btn { opacity: 1; }
.cete_shell .cete_preview_tabs button:focus-visible { outline-offset: -2px; }
.cete_panel_title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-inline: 8px; color: var(--cete-fg); font-size: 14px; font-weight: 600; }
.cete_panel_space { flex: 1; min-width: 12px; }
.cete_panel_body { flex: 1; display: flex; flex-direction: column; min-height: 0; }
/* What the panel can show. */
.cete_panel_list {
  flex: 1; display: flex; flex-direction: column; min-height: 0; overflow-y: auto;
  padding: clamp(12px, 9cqh, 72px) max(16px, (100cqw - 440px) / 2) 32px;
}
.cete_panel_list button {
  display: flex; align-items: center; gap: 14px; flex: none; min-height: 54px; padding: 6px 12px; border: 0; border-radius: 10px;
  background: none; color: var(--cete-fg-3); font: inherit; text-align: start; cursor: pointer; transition: background var(--cete-fast) ease;
}
.cete_panel_list button:hover { background: var(--cete-hover); }
.cete_panel_list button:hover > svg { color: var(--cete-fg); }
.cete_panel_list button > span:not(.cete_count) { flex: 1; display: grid; gap: 1px; min-width: 0; }
.cete_panel_list strong { color: var(--cete-fg); font-size: 14px; font-weight: 500; }
.cete_panel_list small { font-size: 12px; }
.cete_terminal {
  flex: 1; min-height: 0; margin: 10px 4px 10px 14px; font-family: 'Cascadia Mono', Consolas, Menlo, 'DejaVu Sans Mono', 'Microsoft YaHei UI', monospace;
}
.cete_page_bar { display: flex; align-items: center; gap: 2px; padding: 6px 10px; border-bottom: 1px solid var(--cete-line); }
.cete_page_bar .cete_input { flex: 1; height: 30px; margin-inline: 6px; border-radius: 6px; }
.cete_page { position: relative; flex: 1; display: flex; min-height: 0; }
.cete_page > webview { flex: 1; background: white; }
.cete_page .cete_empty strong { max-width: 100%; overflow-wrap: anywhere; }
.cete_page_failed { position: absolute; inset: 0; display: grid; align-content: center; justify-items: center; background: var(--cete-canvas); overflow-wrap: anywhere; }
.cete_preview_pane:not([hidden]) { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.cete_preview_pane[hidden] { display: none; }
.cete_file_preview footer a { color: var(--cete-accent); text-decoration: none; }
.cete_file_preview footer a:hover { text-decoration: underline; }
@container preview (max-width: 439px) {
  .cete_preview_bar { padding-inline: 6px; gap: 2px; }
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
.cete_file_tools button[aria-pressed=true] { background: var(--cete-selected); color: var(--cete-fg); }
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
.cete_main:has(+ .cete_file_preview:not([hidden])[data-wide=true]) { visibility: hidden; }
/* Too narrow for two columns, so the panel takes the place of the conversation until it is closed. */
@container inspect (max-width: 790px) {
  .cete_main:has(+ .cete_file_preview:not([hidden])) { visibility: hidden; }
  .cete_file_preview .cete_preview_grip { display: none; }
  .cete_file_preview, .cete_file_preview[data-wide=true] { position: absolute; inset: 0; width: 100%; border-left: 0; z-index: 31; }
  .cete_file_preview .cete_file_expand { display: none; }
  .cete_file_tools button, .cete_file_preview > header button { min-height: 34px; }
  .cete_file_source { --gutter: calc(var(--digits) * 1ch + 20px); font-size: 13px; }
  .cete_source_line::before { padding-right: 8px; }
}

/* ── Sandboxed MCP App Slots (inline chat card & SidePanel tab) ── */
.cete_sandbox_app {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--cete-line);
  border-radius: 8px;
  background: var(--cete-surface-raised);
  overflow: hidden;
  box-shadow: var(--cete-shadow-raised);
}
.cete_sandbox_app[data-mode=inline] { margin-top: 8px; }
.cete_sandbox_app[data-mode=panel] { flex: 1; min-height: 0; border: none; border-radius: 0; box-shadow: none; background: var(--cete-canvas); }
.cete_sandbox_head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--cete-line);
  background: var(--cete-surface-2);
  color: var(--cete-fg-2);
  font-size: 13px;
}
.cete_sandbox_title {
  color: var(--cete-fg);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_sandbox_body {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.cete_sandbox_body > .cete_hint { padding: 14px; }
.cete_sandbox_frame {
  width: 100%;
  border: none;
  display: block;
  background: transparent;
}
.cete_sandbox_app[data-mode=panel] .cete_sandbox_frame { flex: 1; height: 100%; min-height: 240px; }
.cete_sandbox_args {
  margin: 4px 0 0;
  padding: 6px 8px;
  max-height: 120px;
  overflow: auto;
  border-radius: 6px;
  background: var(--cete-surface-2);
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
`
