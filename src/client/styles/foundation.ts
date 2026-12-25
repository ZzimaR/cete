export const foundationStyles = `
/* ── Tokens ─────────────────────────────────────────────────────────────────── */
.cete_shell, .cete_cfg_shell {
  /* Inherit the host's active color scheme, including manual theme changes.
     Scope the compatibility colors to Cete and its nested controls. */
  --cete-canvas: light-dark(#faf9fc, #17171b);
  --cete-rail: light-dark(#f2f1f6, #1e1e24);
  --cete-surface: light-dark(#ffffff, #24242b);
  --cete-surface-2: light-dark(#f2f1f7, #303038);
  --cete-accent: light-dark(#6446bc, #c5b5ff);
  --cete-on-accent: light-dark(#ffffff, #24193f);
  --cete-accent-soft: color-mix(in srgb, var(--cete-accent) 11%, transparent);
  --cete-accent-ring: color-mix(in srgb, var(--cete-accent) 52%, transparent);
  --cete-fg: light-dark(#242232, #f2f1f6);
  --cete-fg-2: light-dark(#545266, #cbc9d6);
  --cete-fg-3: light-dark(#686479, #aeabbc);
  --cete-fg-4: light-dark(#706d80, #a7a4b5);
  --cete-line: light-dark(#23164119, #d5d2ff20);
  --cete-line-strong: light-dark(#23164135, #d5d2ff38);
  --cete-hover: light-dark(#2516410d, #dfd6ff13);
  --cete-active: var(--cete-accent-soft);
  --cete-subtle: color-mix(in srgb, var(--cete-fg) 5%, transparent);
  --cete-peach: light-dark(#99502a, #f4bc92);
  --cete-sky: light-dark(#475bb1, #a3b4ff);
  --cete-amber: light-dark(#9c5906, #ffc889);
  --dsw-alias-bg-base: var(--cete-canvas);
  --dsw-specific-sidebar-fill: var(--cete-rail);
  --dsw-specific-bubble: color-mix(in srgb, var(--cete-accent) 11%, var(--cete-surface));
  --dsw-alias-bg-layer-1: var(--cete-surface);
  --dsw-alias-bg-layer-2: var(--cete-surface);
  --dsw-alias-bg-layer-3: var(--cete-surface-2);
  --dsw-alias-bg-secondary: var(--cete-rail);
  --dsw-alias-button-elevated-fill: var(--cete-surface-2);
  --dsw-alias-interactive-bg-hover: var(--cete-hover);
  --dsw-alias-label-primary: var(--cete-fg);
  --dsw-alias-label-secondary: var(--cete-fg-2);
  --dsw-alias-label-tertiary: var(--cete-fg-3);
  --dsw-alias-label-caption: var(--cete-fg-4);
  --dsw-alias-border-l2: var(--cete-line);
  --dsw-alias-border-l3: var(--cete-line-strong);
  --dsw-alias-state-business-primary: var(--cete-accent);
  --dsw-alias-state-success-primary: light-dark(#3757ab, #a1baff);
  --dsw-alias-state-error-primary: light-dark(#bd3046, #ff92a2);
  --dsw-alias-state-done-primary: var(--cete-peach);
  --cete-mono: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  --cete-ok: var(--dsw-alias-state-success-primary, #3757ab);
  --cete-err: var(--dsw-alias-state-error-primary, #dc2626);
  --cete-done: var(--dsw-alias-state-done-primary, #7c3aed);
  --cete-sidebar-w: 276px;
  --cete-content-width: 760px;
  --cete-r-sm: 8px;
  accent-color: var(--cete-accent);
}

.cete_shell {
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--cete-fg);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  font-size: var(--dsh-content-font-size, 14px);
  overflow: hidden;
  position: relative;
  -webkit-font-smoothing: antialiased;
}

.cete_shell :is(button, input, textarea, select) { font-family: inherit; }
.cete_shell *,
.cete_backdrop * {
  box-sizing: border-box;
}

.cete_shell :is(button, a, summary, [tabindex], input, select, textarea):focus-visible,
.cete_cfg_shell :is(button, input, select, textarea):focus-visible {
  outline: 2px solid var(--cete-accent);
  outline-offset: 2px;
}
.cete_shell ::-webkit-scrollbar { width: 8px; height: 8px; }
.cete_shell ::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-scrollbar-bg-l2, rgba(128, 128, 128, 0.25));
  border-radius: 8px;
  border: 2px solid transparent;
  background-clip: padding-box;
}
.cete_shell ::-webkit-scrollbar-thumb:hover { background-color: var(--dsw-alias-scrollbar-hover-l2, rgba(128, 128, 128, 0.4)); }
.cete_shell ::-webkit-scrollbar-track { background: transparent; }

/* ── Generic controls ───────────────────────────────────────────────────────── */
.cete_icon_btn {
  width: 28px;
  height: 28px;
  flex: none;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--cete-fg-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font: inherit;
  transition: background 0.12s ease, color 0.12s ease, opacity 0.12s ease;
}
@media (hover: hover) {
  .cete_icon_btn:hover:not(:disabled) { background: var(--cete-hover); color: var(--cete-fg); }
}
.cete_icon_btn:disabled { opacity: 0.35; cursor: not-allowed; }
.cete_icon_btn[data-active='true'],
.cete_icon_btn[data-active='true']:hover:not(:disabled) { color: var(--cete-accent); }
.cete_icon_btn_xs { width: 18px; height: 18px; border-radius: 5px; }
.cete_icon_btn:focus-visible,
.cete_item:focus-visible,
.cete_btn:focus-visible,
.cete_send:focus-visible,
.cete_suggest_item:focus-visible {
  outline: 2px solid var(--cete-accent-ring);
  outline-offset: 1px;
}

.cete_chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  flex: none;
  background: var(--cete-subtle);
  color: var(--cete-fg-3);
}
.cete_chip[data-tone='agent'] { background: color-mix(in srgb, var(--cete-ok) 13%, transparent); color: var(--cete-ok); }
.cete_chip[data-tone='room'] { background: color-mix(in srgb, var(--cete-done) 13%, transparent); color: var(--cete-done); }
.cete_chip[data-tone='model'] {
  background: transparent;
  color: var(--cete-fg-3);
  box-shadow: inset 0 0 0 1px var(--cete-line);
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: var(--cete-mono);
  font-size: 10.5px;
}

.cete_spinner {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  corner-shape: round;
  border: 1.6px solid color-mix(in srgb, currentColor 25%, transparent);
  border-top-color: currentColor;
  display: inline-block;
  animation: cete_spin 0.7s linear infinite;
  flex: none;
}
@keyframes cete_spin { to { transform: rotate(360deg); } }

.cete_shimmer {
  background: linear-gradient(
    90deg,
    var(--cete-fg-3) 0%,
    var(--cete-fg-3) 38%,
    var(--cete-fg) 50%,
    var(--cete-fg-3) 62%,
    var(--cete-fg-3) 100%
  );
  background-size: 250% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  animation: cete_shimmer 1.8s linear infinite;
}
@keyframes cete_shimmer {
  from { background-position: 100% 0; }
  to { background-position: -150% 0; }
}

/* ── Pixel avatars ──────────────────────────────────────────────────────────── */
.cete_av {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  corner-shape: round;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0) 52%),
    var(--cete-av-bg, #334155);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.07),
    inset 0 -2px 0 rgba(0, 0, 0, 0.16);
  isolation: isolate;
}
.cete_av[data-plain='true'] { box-shadow: none; background: transparent; }
.cete_av[data-plain='true']::after { display: none; }
.cete_av[data-contrast='lift'] {
  background:
    radial-gradient(circle at 50% 44%, rgba(56, 189, 248, 0.56) 0%, rgba(14, 116, 144, 0.36) 60%, rgba(15, 23, 42, 0.12) 100%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.04) 55%),
    var(--cete-av-bg, #5857b4);
  box-shadow:
    inset 0 0 0 1px rgba(186, 230, 253, 0.28),
    inset 0 -2px 0 rgba(0, 0, 0, 0.16);
}
.cete_av[data-contrast='lift'] .cete_px {
  filter: drop-shadow(0 0 1px rgba(224, 242, 254, 0.65));
}
.cete_logo_svg {
  display: block;
  flex: none;
  border-radius: 7px;
  transition: filter 0.2s ease, transform 0.2s ease;
}
.cete_logo_svg[data-active='true'] {
  filter: drop-shadow(0 0 6px color-mix(in srgb, #38bdf8 55%, transparent));
  animation: cete_ring 1.6s ease-in-out infinite;
}
.cete_av::after {
  /* faint pixel-grid "water" texture */
  content: '';
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(255, 255, 255, 0.10) 0.6px, transparent 0.7px);
  background-size: 4px 4px;
  pointer-events: none;
  z-index: -1;
}
@keyframes cete_ring {
  0%, 100% { filter: brightness(1); }
  50% { filter: brightness(1.12); }
}
.cete_av_letter {
  color: #fff;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1;
  text-shadow: 0 1px 0 rgba(0, 0, 0, 0.18);
}

.cete_av_status {
  position: absolute;
  right: 2px;
  bottom: 2px;
  display: block;
  width: clamp(8px, 31%, 14px);
  aspect-ratio: 1;
  border-radius: 2px;
  color: #d4f6ff;
  background: #142440;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.46);
}
.cete_av_status svg { display: block; width: 100%; height: 100%; }
.cete_av[data-state='working'] .cete_av_status { color: #d3ffc8; }
.cete_px {
  display: block;
  overflow: visible;
  image-rendering: pixelated;
  shape-rendering: crispEdges;
}
`
