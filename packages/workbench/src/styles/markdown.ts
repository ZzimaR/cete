export const markdownStyles = `
/* ── Markdown inside Bot Messages ───────────────────────────────────────────── */
.cete_md { min-width: 0; max-width: 100%; overflow-wrap: anywhere; word-break: normal; white-space: normal; line-height: 1.65; }
.cete_md p { margin: 0 0 .65em; }
.cete_md :is(h1,h2,h3,h4) { margin: 1.1em 0 .4em; font-weight: 600; line-height: 1.4; letter-spacing: -0.01em; text-wrap: pretty; }
.cete_md h1 { font-size: 1.38em; }
.cete_md h2 { font-size: 1.18em; }
.cete_md h3 { font-size: 1.05em; }
.cete_md h4 { font-size: 1em; color: var(--cete-fg-2); }
.cete_md > :first-child { margin-top: 0; }
.cete_md > :last-child { margin-bottom: 0; }
.cete_md ul, .cete_md ol { margin: 6px 0; padding-left: 20px; }
.cete_md li > ul, .cete_md li > ol { margin: 3px 0 0; }
.cete_md li + li { margin-top: 3px; }
.cete_md li::marker { color: var(--cete-fg-3); }
.cete_md_task { list-style: none; position: relative; }
.cete_md_task > input[type=checkbox] {
  position: absolute;
  left: -20px;
  top: calc(.5lh - 7px);
  margin: 0;
  font: inherit;
  width: 14px;
  height: 14px;
  accent-color: var(--cete-accent);
  pointer-events: none;
}
.cete_md a, button.cete_md_ref {
  color: var(--cete-brand);
  text-decoration: underline 1px color-mix(in srgb, currentColor 35%, transparent);
  text-underline-offset: .2em;
}
:is(.cete_md a, button.cete_md_ref):is(:hover, :focus-visible) { text-decoration-color: currentColor; }
.cete_md del { color: var(--cete-fg-3); }
.cete_md hr { border: 0; border-top: 1px solid var(--cete-line); margin: 14px 0; }
button.cete_md_ref {
  background: none;
  border: 0;
  padding: 0;
  font: inherit;
  text-align: start;
  overflow-wrap: anywhere;
  max-width: 100%;
  margin-inline-end: 0.15em;
  cursor: pointer;
}
.cete_md_table {
  width: fit-content;
  min-width: min(260px, 100%);
  max-width: 100%;
  margin: 12px 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  border-radius: 8px;
  border: 1px solid var(--cete-line);
}
.cete_md_table table { border-collapse: collapse; width: 100%; font-size: 0.94em; font-variant-numeric: tabular-nums; }
.cete_md_table th, .cete_md_table td {
  padding: 7px 12px;
  text-align: left;
  min-width: 6em;
  max-width: 34em;
  overflow-wrap: break-word;
  border-bottom: 1px solid var(--cete-line);
  vertical-align: top;
}
.cete_md_table th {
  font-weight: 600;
  color: var(--cete-fg-2);
  background: var(--cete-surface-sunken);
  white-space: normal;
}
.cete_md_table tr:last-child td { border-bottom: 0; }
.cete_md blockquote {
  margin: .75em 0;
  padding: 2px 0 2px 12px;
  border-left: 3px solid color-mix(in srgb, var(--cete-brand) 35%, var(--cete-line));
  color: var(--cete-fg-2);
}
.cete_md code {
  font-family: var(--cete-mono);
  font-size: 0.9em;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--cete-fg) 7%, transparent);
}
.cete_code_block {
  margin: 8px 0;
  border-radius: 8px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface-sunken);
  overflow: hidden;
}
.cete_code_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2px;
  padding: 4px 6px 4px 12px;
  font-size: 12px;
  color: var(--cete-fg-3);
  border-bottom: 1px solid var(--cete-line);
}
.cete_code_head > span { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-family: var(--cete-mono); color: var(--cete-fg-2); }
.cete_code_head .cete_icon_btn { width: 28px; height: 28px; border-radius: 6px; }
.cete_code_head .cete_icon_btn[aria-pressed=false] { opacity: .55; }
.cete_code_pre {
  margin: 0;
  padding: 12px 14px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  white-space: pre;
  tab-size: 4;
  font-family: var(--cete-mono);
  font-size: 0.92em;
  line-height: 1.55;
}
.cete_code_pre[data-wrap=true] { white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_md .cete_code_pre code {
  font-size: inherit;
  white-space: inherit;
  padding: 0;
  background: transparent;
}
.cete_shell :is(.cete_file_source, .cete_code_pre) :is(.hljs-keyword, .hljs-selector-tag, .hljs-tag, .hljs-meta) { color: var(--cete-code-keyword); }
.cete_shell :is(.cete_file_source, .cete_code_pre) :is(.hljs-name, .hljs-attr, .hljs-property, .hljs-variable, .hljs-selector-class, .hljs-attribute, .hljs-symbol) { color: var(--cete-code-name); }
.cete_shell :is(.cete_file_source, .cete_code_pre) :is(.hljs-string, .hljs-regexp) { color: var(--cete-code-string); }
.cete_shell :is(.cete_file_source, .cete_code_pre) .hljs-addition { color: var(--cete-ok); }
.cete_shell :is(.cete_file_source, .cete_code_pre) .hljs-deletion { color: var(--cete-err); }
.cete_shell :is(.cete_file_source, .cete_code_pre) :is(.hljs-number, .hljs-literal, .hljs-type, .hljs-title.class_, .hljs-built_in) { color: var(--cete-code-number); }
.cete_shell :is(.cete_file_source, .cete_code_pre) :is(.hljs-title, .hljs-function, .hljs-section) { color: var(--cete-code-title); }
.cete_shell :is(.cete_file_source, .cete_code_pre) :is(.hljs-comment, .hljs-quote) { color: var(--cete-fg-3); }

/* Formulas are native MathML in the reader's own math font. */
.cete_md math { font-family: var(--cete-font-math); font-size: 1.08em; line-height: normal; text-indent: 0; }
.cete_md math * { border-color: currentColor; }
.cete_formula, .cete_inline_formula { max-width: 100%; padding: 2px 0; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; }
.cete_formula { display: block; margin: 12px 0; }
.cete_inline_formula { display: inline-block; vertical-align: middle; }
.cete_formula math { display: block math; width: max-content; min-width: 100%; font-size: 1.15em; }
.cete_md :is(.tml-right) { text-align: right; }
.cete_md :is(.tml-left) { text-align: left; }
.cete_md menclose { position: relative; padding: .5ex 0; }

.cete_diagram { position: relative; margin: 10px 0; border: 1px solid var(--cete-line); border-radius: 8px; background: var(--cete-surface-raised); overflow: hidden; }
.cete_diagram_tools { position: absolute; top: 6px; right: 6px; z-index: 1; display: flex; gap: 2px; border-radius: 6px; background: var(--cete-surface-raised); }
.cete_diagram:has(.cete_diagram_image) .cete_diagram_tools { opacity: 0; transition: opacity var(--cete-fast); }
.cete_diagram:is(:hover, :focus-within) .cete_diagram_tools { opacity: 1; }
@media (hover: none) { .cete_diagram .cete_diagram_tools { opacity: 1; } }
.cete_diagram_image { display: flex; width: 100%; overflow-x: auto; padding: 20px 16px; border: 0; background: none; cursor: zoom-in; }
.cete_diagram_image img { display: block; max-width: 100%; max-height: 520px; width: auto; height: auto; margin: auto; object-fit: contain; }
.cete_diagram_image:focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: -3px; border-radius: 10px; }
.cete_diagram_wait { display: grid; place-items: center; min-height: 160px; font-size: 13px; color: var(--cete-fg-3); }
.cete_diagram_note { margin: -2px 0 10px; font-size: 12px; color: var(--cete-fg-3); }
.cete_diagram_large { width: fit-content; min-width: min(560px, 100%); }
.cete_diagram_large > div { overflow: auto; padding: 44px 28px 28px; }
.cete_diagram_large img { display: block; height: auto; margin: auto; }
.cete_diagram_large > .cete_icon_btn { position: absolute; top: 10px; right: 10px; }
`
