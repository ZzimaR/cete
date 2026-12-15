export const markdownStyles = `
/* ── Markdown inside Bot Messages ───────────────────────────────────────────── */
.cete_md p { margin: 0 0 8px; }
.cete_md p:last-child { margin-bottom: 0; }
.cete_md h1, .cete_md h2, .cete_md h3 { margin: 12px 0 6px; font-weight: 600; line-height: 1.35; }
.cete_md h1 { font-size: 1.18em; }
.cete_md h2 { font-size: 1.08em; }
.cete_md h3, .cete_md h4 { font-size: 1em; }
.cete_md h4 { color: var(--dsw-alias-label-secondary, #4b5563); }
.cete_md > :first-child { margin-top: 0; }
.cete_md ul, .cete_md ol { margin: 6px 0; padding-left: 20px; }
.cete_md li > ul, .cete_md li > ol { margin: 3px 0 0; }
.cete_md li + li { margin-top: 3px; }
.cete_md li::marker { color: var(--dsw-alias-label-tertiary, #6b7280); }
.cete_md a { color: var(--dsw-alias-state-business-primary, #4176e6); text-decoration: none; }
.cete_md a:hover { text-decoration: underline; }
.cete_md del { color: var(--dsw-alias-label-tertiary, #6b7280); }
.cete_md hr { border: 0; border-top: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12)); margin: 14px 0; }
.cete_md_ref {
  color: var(--dsw-alias-state-business-primary, #4176e6);
  border-bottom: 1px dashed currentColor;
  cursor: help;
}
.cete_md_table {
  margin: 8px 0;
  overflow-x: auto;
  border-radius: var(--dsw-radius-md, 10px);
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12));
}
.cete_md_table table { border-collapse: collapse; width: 100%; font-size: 0.94em; }
.cete_md_table th, .cete_md_table td {
  padding: 7px 12px;
  text-align: left;
  overflow-wrap: normal;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  vertical-align: top;
}
.cete_md_table th {
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, #4b5563);
  background: var(--dsw-alias-markdown-code-block, rgba(128, 128, 128, 0.06));
  white-space: normal;
}
.cete_md_table tr:last-child td { border-bottom: 0; }
.cete_md blockquote {
  margin: 8px 0;
  padding: 4px 12px;
  border-left: 2px solid var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.2));
  color: var(--dsw-alias-label-secondary, #4b5563);
}
.cete_md code {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, monospace);
  font-size: 0.9em;
  padding: 1px 5px;
  border-radius: var(--dsw-radius-xs, 4px);
  background: var(--dsw-alias-markdown-inline-code, rgba(128, 128, 128, 0.12));
}
.cete_code_block {
  margin: 8px 0;
  border-radius: var(--dsw-radius-md, 10px);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  background: var(--dsw-alias-markdown-code-block, rgba(128, 128, 128, 0.06));
  overflow: hidden;
}
.cete_code_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 10px;
  font-size: 11.5px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.05));
}
.cete_code_copy {
  height: 22px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-xs, 4px);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.cete_code_copy:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12)); color: var(--dsw-alias-label-primary, #111); }
.cete_code_pre {
  margin: 0;
  padding: 10px 12px;
  overflow-x: auto;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, monospace);
  font-size: var(--dsh-code-font-size, 12.5px);
  line-height: 1.55;
}
.cete_code_pre code {
  padding: 0;
  background: transparent;
}
`
