import { defaultTheme, themeNames, themeVariables } from '../themes/index.ts'

/* Colors come from the theme. Everything derived from them follows. */
const otherThemes = themeNames.filter(name => name !== defaultTheme).map(name =>
  `:is(.cete_shell, .cete_cfg_shell)[data-cete-palette=${name}] { ${themeVariables(name)} }`).join('\n')

export const foundationStyles = `
/* ── Tokens ─────────────────────────────────────────────────────────────────── */
.cete_shell, .cete_cfg_shell {
  ${themeVariables(defaultTheme)}
  /* 4-level elevation surface aliases (sunken < default < raised < overlay). */
  --cete-surface-sunken: var(--cete-rail);
  --cete-surface-default: var(--cete-canvas);
  --cete-surface-raised: var(--cete-surface);
  --cete-surface-overlay: var(--cete-overlay);
  --cete-border: var(--cete-line);
  --cete-focus: var(--cete-brand);
  --cete-accent-soft: color-mix(in srgb, var(--cete-accent) 7%, transparent);
  --cete-accent-ring: color-mix(in srgb, var(--cete-brand) 65%, transparent);
  --cete-active: var(--cete-accent-soft);
  --cete-subtle: color-mix(in srgb, var(--cete-fg) 5%, transparent);
  --cete-brand-soft: color-mix(in srgb, var(--cete-brand) 11%, transparent);
  --cete-font: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', sans-serif;
  --cete-mono: 'JetBrains Mono', 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Microsoft YaHei UI', 'PingFang SC', monospace;
  --cete-font-math: "Cambria Math", "STIX Two Math", "Latin Modern Math", "Noto Sans Math", math;
  --cete-scrim: #0000005c;
  /* The line around buttons and fields. */
  --cete-outline: inset 0 0 0 1px var(--cete-border-input);
  /* The plate under a chosen row, without a line. It stands out from what lies behind it: a gray one on a page,
     a bright one on the tinted sidebar. Hover stays weaker than both. */
  --cete-selected: light-dark(color-mix(in srgb, var(--cete-fg) 8%, transparent), color-mix(in srgb, var(--cete-fg) 10%, transparent));
  --cete-selected-rail: light-dark(var(--cete-surface), var(--cete-surface-2));
  /* Paired elevation shadows across light and dark modes. */
  --cete-shadow-raised: 0 1px 2px light-dark(#10182012, #00000059), 0 0 0 1px var(--cete-line);
  --cete-shadow-overlay: 0 1px 2px light-dark(#1018200f, #00000066), 0 8px 20px -4px light-dark(#10182022, #00000080), 0 16px 36px -12px light-dark(#1018201f, #00000099);
  --cete-shadow-modal: 0 20px 56px -14px light-dark(#10182038, #000000b3);
  --cete-shadow-card: var(--cete-shadow-raised);
  --cete-picker-shadow: var(--cete-shadow-overlay);
  /* Crisp enterprise radius and 8px-base spacing tokens. */
  --cete-radius-xs: 2px;
  --cete-radius-sm: 4px;
  --cete-radius-md: 6px;
  --cete-radius-lg: 8px;
  --cete-radius-xl: 12px;
  --cete-radius-full: 999px;
  --cete-space-050: 4px;
  --cete-space-075: 6px;
  --cete-space-100: 8px;
  --cete-space-150: 12px;
  --cete-space-200: 16px;
  --cete-space-250: 20px;
  --cete-space-300: 24px;
  --cete-space-400: 32px;
  /* Motion: color changes, things that move or open, and small one-off gestures. */
  --cete-fast: .14s;
  --cete-move: .2s;
  --cete-slow: .36s;
  --cete-ease: cubic-bezier(.2, .8, .2, 1);
  --cete-sidebar-w: 258px;
  --cete-content-width: 760px;
  /* Messages sit this far inside the message box on both sides. The text in the box starts on the same line. */
  --cete-content-inset: 16px;
  --cete-page-width: 920px;
  accent-color: var(--cete-brand);
}

${otherThemes}

.cete_shell {
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  background: var(--cete-canvas);
  color: var(--cete-fg);
  font-family: var(--cete-font);
  font-size: 14px;
  overflow: hidden;
  position: relative;
  -webkit-font-smoothing: antialiased;
}

.cete_shell :is(button, input, textarea, select) { font-family: inherit; }
/* The system's monospace font has serifs on Chinese Windows. */
:where(.cete_shell, .cete_cfg_shell, .cete_backdrop) :where(code, pre, kbd) { font-family: var(--cete-mono); }
.cete_shell *,
.cete_backdrop * {
  box-sizing: border-box;
}

.cete_shell :is(button, a, summary, [tabindex], select, input[type=checkbox], input[type=radio], input[type=range]):focus-visible,
.cete_cfg_shell :is(button, a, summary, [tabindex], select, input[type=checkbox], input[type=radio], input[type=range]):focus-visible {
  outline: 2px solid var(--cete-focus);
  outline-offset: 2px;
}
.cete_shell :is(input, textarea),
.cete_cfg_shell :is(input, textarea) {
  color-scheme: inherit;
  caret-color: var(--cete-fg);
  background-clip: padding-box;
}
.cete_shell[data-cete-theme="light"] :is(input, textarea),
.cete_cfg_shell[data-cete-theme="light"] :is(input, textarea) {
  color-scheme: light;
}
.cete_shell[data-cete-theme="dark"] :is(input, textarea),
.cete_cfg_shell[data-cete-theme="dark"] :is(input, textarea) {
  color-scheme: dark;
}
/* Only text inputs that paint their own focus ring suppress the default outline. */
.cete_shell :is(input.cete_input, textarea.cete_textarea, .cete_composer_input, .cete_tag_field):focus-visible,
.cete_cfg_shell :is(input.cete_input, textarea.cete_textarea, .cete_tag_field):focus-visible {
  outline: none;
}
.cete_shell :is(input, textarea):-webkit-autofill,
.cete_cfg_shell :is(input, textarea):-webkit-autofill {
  -webkit-box-shadow: 0 0 0 1000px var(--cete-surface) inset;
  -webkit-text-fill-color: var(--cete-fg);
}
/* One scrollbar everywhere: thin, round and without arrows. Setting scrollbar-width or scrollbar-color brings the system's back. */
:is(.cete_shell, .cete_cfg_shell) ::-webkit-scrollbar { width: 8px; height: 8px; }
:is(.cete_shell, .cete_cfg_shell) ::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--cete-fg) 18%, transparent);
  border-radius: 10px;
  border: 2px solid transparent;
  background-clip: padding-box;
}
:is(.cete_shell, .cete_cfg_shell) ::-webkit-scrollbar-thumb:hover { background-color: color-mix(in srgb, var(--cete-fg) 34%, transparent); }
:is(.cete_shell, .cete_cfg_shell) ::-webkit-scrollbar-track { background: transparent; }

/* ── Generic controls ───────────────────────────────────────────────────────── */
.cete_icon_btn {
  width: 28px;
  height: 28px;
  flex: none;
  padding: 0;
  border: none;
  border-radius: 6px;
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
.cete_icon_btn[data-active='true']:hover:not(:disabled) { color: var(--cete-brand); }
.cete_icon_btn_xs { width: 18px; height: 18px; border-radius: 4px; }
.cete_icon_btn:focus-visible,
.cete_item:focus-visible,
.cete_btn:focus-visible,
.cete_send:focus-visible,
.cete_try button:focus-visible {
  outline: 2px solid var(--cete-focus);
  outline-offset: 2px;
}

.cete_sr_only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.cete_chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: 4px;
  font-size: 12px;
  font-style: normal;
  font-weight: 500;
  white-space: nowrap;
  flex: none;
  background: var(--cete-subtle);
  color: var(--cete-fg-2);
}
.cete_chip[data-tone='agent'], .cete_chip[data-tone='success'] { background: color-mix(in srgb, var(--cete-ok) 13%, transparent); color: var(--cete-ok); }
.cete_chip[data-tone='info'] { background: color-mix(in srgb, var(--cete-brand) 12%, transparent); color: var(--cete-brand); }
.cete_chip[data-tone='warn'], .cete_chip[data-tone='warning'] { background: color-mix(in srgb, var(--cete-amber) 14%, transparent); color: var(--cete-amber); }
.cete_chip[data-tone='error'], .cete_chip[data-tone='danger'] { background: color-mix(in srgb, var(--cete-err) 12%, transparent); color: var(--cete-err); }
.cete_chip[data-tone='room'], .cete_chip[data-tone='discovery'] { background: color-mix(in srgb, var(--cete-done) 13%, transparent); color: var(--cete-done); }
.cete_chip[data-tone='model'] {
  background: transparent;
  color: var(--cete-fg-3);
  box-shadow: inset 0 0 0 1px var(--cete-line-strong);
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: var(--cete-mono);
  font-size: 12px;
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
.cete_av[data-state='failed'] .cete_av_status { color: #ffd2cc; background: #5a1616; }
.cete_px {
  display: block;
  overflow: visible;
  image-rendering: pixelated;
  shape-rendering: crispEdges;
}
`
