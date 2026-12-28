export const foundationStyles = `
/* ── Tokens ─────────────────────────────────────────────────────────────────── */
.cete_shell, .cete_cfg_shell, .cete_tool_card {
  /* Inherit the host's active color scheme, including manual theme changes.
     Scope the compatibility colors to Cete and its nested controls. */
  --cete-canvas: light-dark(#fafcfd, #171c22);
  --cete-rail: light-dark(#edf2f6, #11161b);
  --cete-surface: light-dark(#ffffff, #20272f);
  --cete-surface-2: light-dark(#f0f4f8, #28313b);
  --cete-session-selected: light-dark(#ffffff, #2c3641);
  --cete-accent: light-dark(#17324f, #e6eef6);
  --cete-on-accent: light-dark(#ffffff, #12181f);
  --cete-accent-soft: color-mix(in srgb, var(--cete-accent) 7%, transparent);
  --cete-accent-ring: color-mix(in srgb, var(--cete-accent) 55%, transparent);
  --cete-fg: light-dark(#16212c, #e8edf2);
  --cete-fg-2: light-dark(#354453, #ccd5de);
  --cete-fg-3: light-dark(#4d5c6b, #a1aebb);
  --cete-fg-4: light-dark(#5e6c7a, #91a0ad);
  --cete-line: light-dark(#17324f17, #dcebfa18);
  --cete-line-strong: light-dark(#17324f2e, #dcebfa30);
  --cete-hover: light-dark(#17324f0b, #dcebfa12);
  --cete-active: var(--cete-accent-soft);
  --cete-subtle: color-mix(in srgb, var(--cete-fg) 5%, transparent);
  --cete-peach: light-dark(#c25e1e, #f4a261);
  --cete-sky: light-dark(#2563eb, #60a5fa);
  --cete-amber: light-dark(#b45309, #f5bd5c);
  --cete-brand: light-dark(#2e5be8, #709bff);
  --cete-tip: light-dark(#17222d, #303b47);
  --cete-brand-soft: color-mix(in srgb, var(--cete-brand) 11%, transparent);
  --dsw-alias-bg-base: var(--cete-canvas);
  --dsw-specific-sidebar-fill: var(--cete-rail);
  --dsw-specific-bubble: color-mix(in srgb, var(--cete-accent) 9%, var(--cete-surface));
  --dsw-alias-bg-layer-1: var(--cete-surface);
  --dsw-alias-bg-layer-2: var(--cete-surface);
  --dsw-alias-bg-layer-3: var(--cete-surface-2);
  --dsw-alias-bg-secondary: var(--cete-rail);
  --dsw-alias-button-elevated-fill: var(--cete-surface);
  --dsw-alias-interactive-bg-hover: var(--cete-hover);
  --dsw-alias-label-primary: var(--cete-fg);
  --dsw-alias-label-secondary: var(--cete-fg-2);
  --dsw-alias-label-tertiary: var(--cete-fg-3);
  --dsw-alias-label-caption: var(--cete-fg-4);
  /* Code and tables sit on the same paper as the text around them. */
  --dsw-alias-markdown-code-block: color-mix(in srgb, var(--cete-fg) 3%, transparent);
  --dsw-alias-markdown-inline-code: color-mix(in srgb, var(--cete-fg) 7%, transparent);
  --dsw-alias-markdown-tag: color-mix(in srgb, var(--cete-fg) 7%, transparent);
  --dsw-alias-border-l1: var(--cete-line);
  --dsw-alias-border-l2: var(--cete-line);
  --dsw-alias-border-l3: var(--cete-line-strong);
  --dsw-alias-border-l4: var(--cete-line-strong);
  --dsw-alias-state-business-primary: var(--cete-accent);
  --dsw-alias-state-success-primary: light-dark(#157a49, #52d191);
  --dsw-alias-state-error-primary: light-dark(#c8233c, #ff8f9f);
  --dsw-alias-state-done-primary: light-dark(#4f46e5, #a5b4fc);
  --cete-mono: var(--ds-font-family-code, 'Cascadia Mono', 'JetBrains Mono', 'SFMono-Regular', Consolas, 'Microsoft YaHei UI', 'PingFang SC', monospace);
  --cete-ok: var(--dsw-alias-state-success-primary, #157a49);
  --cete-err: var(--dsw-alias-state-error-primary, #dc2626);
  --cete-done: var(--dsw-alias-state-done-primary, #4f46e5);
  /* Motion: color changes, things that move or open, and small one-off gestures. */
  --cete-fast: .14s;
  --cete-move: .2s;
  --cete-slow: .36s;
  --cete-ease: cubic-bezier(.2, .8, .2, 1);
  --cete-sidebar-w: 258px;
  --cete-content-width: 760px;
  --cete-page-width: 920px;
  accent-color: var(--cete-accent);
}

/* The warm palette replaces only the neutrals. Everything derived from them follows. */
:is(.cete_shell, .cete_cfg_shell, .cete_tool_card)[data-cete-palette=warm] {
  --cete-canvas: light-dark(#f9f8f5, #1f1f1e);
  --cete-rail: light-dark(#f1f0ec, #191918);
  --cete-surface: light-dark(#ffffff, #282826);
  --cete-surface-2: light-dark(#f3f2ee, #30302e);
  --cete-session-selected: light-dark(#ffffff, #343431);
  --cete-accent: light-dark(#1d1d1c, #f5f4ef);
  --cete-on-accent: light-dark(#ffffff, #1b1b1a);
  --cete-fg: light-dark(#1d1d1c, #f0efe9);
  --cete-fg-2: light-dark(#3d3d3a, #d4d3cd);
  --cete-fg-3: light-dark(#575652, #a8a7a2);
  --cete-fg-4: light-dark(#6c6b67, #9f9e98);
  --cete-line: light-dark(#1d1d1a14, #f4f3ed18);
  --cete-line-strong: light-dark(#1d1d1a29, #f4f3ed30);
  --cete-hover: light-dark(#1d1d1a0a, #f4f3ed12);
  --cete-tip: light-dark(#20201f, #353532);
}

.cete_shell {
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--cete-fg);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', sans-serif);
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

.cete_shell :is(button, a, summary, [tabindex], select):focus-visible,
.cete_cfg_shell :is(button, select):focus-visible {
  outline: 2px solid var(--cete-accent);
  outline-offset: 2px;
}
.cete_shell :is(input, textarea),
.cete_cfg_shell :is(input, textarea) {
  color-scheme: inherit;
  background-clip: padding-box;
}
.cete_shell :is(input, textarea):focus-visible,
.cete_cfg_shell :is(input, textarea):focus-visible {
  outline: none;
}
.cete_shell :is(input, textarea):-webkit-autofill,
.cete_cfg_shell :is(input, textarea):-webkit-autofill {
  -webkit-box-shadow: 0 0 0 1000px var(--cete-surface) inset;
  -webkit-text-fill-color: var(--cete-fg);
}
.cete_shell ::-webkit-scrollbar { width: 8px; height: 8px; }
.cete_shell ::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-scrollbar-bg-l2, rgba(128, 128, 128, 0.25));
  border-radius: 10px;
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
  border-radius: 10px;
  background: transparent;
  color: var(--cete-fg-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font: inherit;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease, opacity var(--cete-fast) ease, scale var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_icon_btn:hover:not(:disabled) { background: var(--cete-hover); color: var(--cete-fg); }
}
.cete_icon_btn:disabled { opacity: 0.35; cursor: not-allowed; }
.cete_icon_btn[data-active='true'],
.cete_icon_btn[data-active='true']:hover:not(:disabled) { color: var(--cete-accent); }
.cete_icon_btn_xs { width: 18px; height: 18px; border-radius: 6px; }
.cete_icon_btn:focus-visible,
.cete_item:focus-visible,
.cete_btn:focus-visible,
.cete_send:focus-visible,
.cete_try button:focus-visible {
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
  font-style: normal;
  font-weight: 500;
  white-space: nowrap;
  flex: none;
  background: var(--cete-subtle);
  color: var(--cete-fg-3);
}
.cete_chip[data-tone='agent'] { background: color-mix(in srgb, var(--cete-ok) 13%, transparent); color: var(--cete-ok); }
.cete_chip[data-tone='warn'] { background: color-mix(in srgb, var(--cete-amber) 14%, transparent); color: var(--cete-amber); }
.cete_chip[data-tone='error'] { background: color-mix(in srgb, var(--cete-err) 12%, transparent); color: var(--cete-err); }
.cete_chip[data-tone='room'] { background: color-mix(in srgb, var(--cete-done) 13%, transparent); color: var(--cete-done); }
.cete_chip[data-tone='model'] {
  background: transparent;
  color: var(--cete-fg-3);
  box-shadow: inset 0 0 0 1px var(--cete-line);
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: var(--cete-mono);
  font-size: 11px;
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
  isolation: isolate;
  /* Creatures have no colour behind them, so their effects and dark bodies follow the theme. */
  --cete-spout: light-dark(#5679a6, #b1bfff);
  --cete-foam: light-dark(#7292b4, #f2efff);
  --cete-spark: light-dark(#b06d18, #ffe680);
  --cete-tentacle: light-dark(#a26ccd, #e9b8ff);
  --cete-tusk: light-dark(#d49a3a, #ffe7ad);
  --cete-orca: light-dark(#1e2638, #52648f);
  --cete-orca-fin: light-dark(#3f65a4, #7f9ad0);
}
.cete_av[data-disc] { corner-shape: round; background: light-dark(#0000000d, #ffffff14); }
.cete_av[data-letter] {
  overflow: hidden;
  background: var(--cete-av-bg, #334155);
  box-shadow: inset 0 0 0 1px light-dark(#2222200a, #ffffff12);
}
.cete_av[data-photo] { corner-shape: round; background: var(--cete-subtle); }
.cete_av[data-photo] > img { width: 100%; height: 100%; border-radius: 50%; corner-shape: round; object-fit: cover; box-shadow: 0 0 0 1px light-dark(#2222200f, #ffffff1a); }
.cete_av[data-contrast='light'] .cete_av_letter { color: #111; text-shadow: none; }
.cete_logo_svg {
  display: block;
  flex: none;
  border-radius: 6px;
  transition: filter var(--cete-move) ease, transform var(--cete-move) ease;
}
.cete_logo_svg[data-active='true'] {
  filter: drop-shadow(0 0 6px color-mix(in srgb, #38bdf8 55%, transparent));
  animation: cete_ring 1.6s ease-in-out infinite;
}
@keyframes cete_ring {
  0%, 100% { filter: brightness(1); }
  50% { filter: brightness(1.12); }
}
/* The letter is a picture, not part of the name next to it. */
.cete_av_letter::before { content: attr(data-text); }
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
  border-radius: 999px;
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
