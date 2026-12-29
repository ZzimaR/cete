export const configStyles = `
.cete_shell[data-cete-theme="light"], .cete_cfg_shell[data-cete-theme="light"] { color-scheme: light; }
.cete_shell[data-cete-theme="dark"], .cete_cfg_shell[data-cete-theme="dark"] { color-scheme: dark; }
.cete_shell[data-cete-font=small], .cete_cfg_shell[data-cete-font=small] { --cete-reading-size: 13px; }
.cete_shell[data-cete-font=large], .cete_cfg_shell[data-cete-font=large] { --cete-reading-size: 17px; }
.cete_shell:not([data-cete-font=default]) :is(.cete_user_text, .cete_turn_body) { font-size: var(--cete-reading-size); }
@media (min-width: 768px) {
  .cete_shell:not([data-cete-font=default]) .cete_composer_input { font-size: var(--cete-reading-size); }
}
@media (prefers-reduced-motion: no-preference) {
  .cete_item:is(:hover, :focus-visible) .cete_px,
  .cete_av_pick:is(:hover, :focus-visible) .cete_px { animation: cete-fin var(--cete-slow) ease-out; }
  .cete_tools_toggle > svg { transition: transform var(--cete-move) ease-out; }
  .cete_tools_toggle[aria-expanded=true] > svg { transform: rotate(45deg); }
}
@keyframes cete-fin { 40% { transform: rotate(-8deg) translateY(-1px); } 75% { transform: rotate(3deg); } }
:is(.cete_shell, .cete_cfg_shell)[data-cete-still=true] *,
:is(.cete_shell, .cete_cfg_shell)[data-cete-still=true] *::before,
:is(.cete_shell, .cete_cfg_shell)[data-cete-still=true] *::after {
  animation-duration: .01ms !important; animation-iteration-count: 1 !important;
  transition-duration: 0s !important; scroll-behavior: auto !important;
}
/* ── Plugin Config Surface (plugins.bundle.config) ──────────────────────────── */

.cete_cfg_card {
  border-radius: 10px;
  border: 0.5px solid var(--cete-line);
  background: var(--cete-surface);
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cete_backup_review {
  background: var(--cete-accent-soft);
  border-radius: 10px;
  padding: 12px 14px;
  display: grid;
  gap: 7px;
  font-size: 13px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.cete_backup_review span { color: var(--cete-fg-2); }
.cete_cfg_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

/* ── Chat Tool Card (tool.call.toolview) ────────────────────────────────────── */

@media (hover: hover) {
}

`
