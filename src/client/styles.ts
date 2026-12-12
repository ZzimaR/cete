const STYLE_PLUGIN_ID = 'dsh-cete'
const STYLE_CSS_ID = 'dsh-cete/styles.css'

export const CETE_CSS = `
/* ── Tokens ─────────────────────────────────────────────────────────────────── */
.cete_shell, .cete_cfg_shell {
  --cete-accent: var(--dsw-alias-state-business-primary, #4d6bfe);
  --cete-accent-soft: color-mix(in srgb, var(--cete-accent) 12%, transparent);
  --cete-accent-ring: color-mix(in srgb, var(--cete-accent) 38%, transparent);
  --cete-fg: var(--dsw-alias-label-primary, #0f1115);
  --cete-fg-2: var(--dsw-alias-label-secondary, #4b5563);
  --cete-fg-3: var(--dsw-alias-label-tertiary, #6b7280);
  --cete-fg-4: var(--dsw-alias-label-caption, #9ca3af);
  --cete-line: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  --cete-line-strong: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  --cete-hover: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05));
  --cete-active: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, 0.09));
  --cete-surface: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1, #ffffff));
  --cete-subtle: color-mix(in srgb, var(--cete-fg) 4%, transparent);
  --cete-mono: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  --cete-ok: var(--dsw-alias-state-success-primary, #16a34a);
  --cete-err: var(--dsw-alias-state-error-primary, #dc2626);
  --cete-done: var(--dsw-alias-state-done-primary, #7c3aed);
  --cete-sidebar-w: 268px;
  --cete-content-width: 760px;
  --cete-r-sm: 8px;
  --cete-surface-2: color-mix(in srgb, var(--cete-fg) 4%, var(--cete-surface));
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

.cete_shell *,
.cete_backdrop * {
  box-sizing: border-box;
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
    var(--cete-av-bg, #0891b2);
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

/* ── Sidebar ────────────────────────────────────────────────────────────────── */
.cete_sidebar {
  width: var(--cete-sidebar-w);
  flex: none;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-layer-1, #f7f8fa));
  border-right: 0.5px solid var(--cete-line);
  transition: margin-left 0.2s ease, opacity 0.2s ease;
}
.cete_shell[data-sidebar='false'] .cete_sidebar {
  margin-left: calc(-1 * var(--cete-sidebar-w));
  opacity: 0;
  pointer-events: none;
}

.cete_brand {
  height: max(52px, var(--dsh-frame-top-clearance, 52px));
  padding: 0 12px 0 max(14px, var(--dsh-frame-leading-clearance, 14px));
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.cete_brand_logo { display: inline-flex; }
.cete_brand_name {
  font-weight: 650;
  font-size: 15px;
  letter-spacing: -0.01em;
}
.cete_new_btn {
  margin: 2px 10px 8px;
  height: 34px;
  padding: 0 10px;
  border-radius: 10px;
  border: 0.5px solid var(--cete-line-strong);
  background: var(--dsw-alias-button-elevated-fill, var(--cete-surface));
  color: var(--cete-fg);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  flex: none;
  transition: background 0.12s ease, border-color 0.12s ease;
}
@media (hover: hover) {
  .cete_new_btn:hover { background: var(--cete-hover); }
}

.cete_search {
  margin: 0 10px 6px;
  height: 30px;
  padding: 0 4px 0 9px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--cete-fg-4);
  background: var(--cete-subtle);
  flex: none;
  transition: box-shadow 0.12s ease, background 0.12s ease;
}
.cete_search:focus-within {
  background: var(--dsw-alias-bg-base, #fff);
  box-shadow: inset 0 0 0 1px var(--cete-accent-ring);
}
.cete_search input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 12.5px;
}
.cete_search input::placeholder { color: var(--cete-fg-4); }

.cete_sidebar_scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 6px 12px;
}

.cete_section + .cete_section { margin-top: 10px; }
.cete_section_head {
  height: 28px;
  padding: 0 4px 0 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.cete_section_head .cete_icon_btn { width: 22px; height: 22px; opacity: 0; }
.cete_section:hover .cete_section_head .cete_icon_btn,
.cete_section_head .cete_icon_btn:focus-visible { opacity: 1; }
.cete_section_toggle {
  border: none;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 11.5px;
  font-weight: 550;
  cursor: pointer;
}
.cete_section_toggle:hover { color: var(--cete-fg); }
.cete_section_count {
  font-weight: 450;
  color: var(--cete-fg-4);
  font-variant-numeric: tabular-nums;
}
.cete_section_list { display: flex; flex-direction: column; gap: 1px; }
.cete_section_empty { padding: 6px 10px 4px; font-size: 12px; color: var(--cete-fg-4); }

.cete_item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 8px;
  border-radius: 10px;
  cursor: pointer;
  outline: none;
  transition: background 0.12s ease;
}
@media (hover: hover) {
  .cete_item:hover { background: var(--cete-hover); }
}
.cete_item[data-selected='true'] { background: var(--cete-active); }
.cete_item_meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.cete_item_name {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--cete-fg);
  min-width: 0;
}
.cete_item_name > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_item[data-selected='true'] .cete_item_name { font-weight: 600; }
.cete_agent_mark {
  display: inline-flex;
  flex: none;
  color: var(--cete-fg-4);
}
.cete_item[data-selected='true'] .cete_agent_mark { color: var(--cete-fg-3); }
.cete_item_sub {
  font-size: 11.5px;
  color: var(--cete-fg-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_item_sub[data-live='true'] { color: var(--cete-accent); }
.cete_item_tail {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 26px;
  height: 24px;
  position: relative;
}
.cete_item_time { font-size: 11px; color: var(--cete-fg-4); font-variant-numeric: tabular-nums; }
.cete_unread {
  width: 8px;
  height: 8px;
  margin-right: 6px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--cete-accent);
  box-shadow: 0 0 0 3px var(--cete-accent-soft);
}
.cete_item_edit {
  position: absolute;
  right: -2px;
  top: -2px;
  width: 26px;
  height: 26px;
  opacity: 0;
}
@media (hover: hover) {
  .cete_item:hover .cete_item_time,
  .cete_item:hover .cete_unread { opacity: 0; }
  .cete_item:hover .cete_item_edit { opacity: 1; }
}
.cete_item_edit:focus-visible { opacity: 1; }

.cete_sidebar_foot {
  flex: none;
  min-height: 48px;
  padding: 8px 8px 8px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border-top: 0.5px solid var(--cete-line);
}
.cete_foot_model_row {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.cete_foot_model_info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.cete_foot_label {
  font-size: 10px;
  line-height: 1.2;
  color: var(--cete-fg-4);
  letter-spacing: 0.01em;
}
.cete_status_dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  corner-shape: round;
  flex: none;
  background: var(--cete-fg-4);
}
.cete_status_dot[data-ok='true'] {
  background: var(--cete-ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--cete-ok) 18%, transparent);
}
.cete_foot_text {
  min-width: 0;
  font-size: 11.5px;
  line-height: 1.3;
  color: var(--cete-fg-2);
  font-family: var(--cete-mono);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_foot_actions {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.cete_foot_settings_btn {
  height: 28px;
  padding: 0 9px;
  border-radius: 8px;
  border: 0.5px solid var(--cete-line-strong);
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
@media (hover: hover) {
  .cete_foot_settings_btn:hover {
    background: var(--cete-hover);
    color: var(--cete-fg);
  }
}
.cete_foot_settings_btn:focus-visible,
.cete_activity_open_btn:focus-visible,
.cete_segment_opt:focus-visible {
  outline: 2px solid var(--cete-accent-ring);
  outline-offset: 1px;
}

/* ── Main column ────────────────────────────────────────────────────────────── */
.cete_main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
}

.cete_header {
  height: max(52px, var(--dsh-frame-top-clearance, 52px));
  padding: 0 14px 0 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: none;
}
.cete_shell[data-sidebar='false'] .cete_header {
  padding-left: max(12px, var(--dsh-frame-leading-clearance, 12px));
}
.cete_header_left { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cete_header_title {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.cete_header_meta { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cete_header_meta > * { flex: none; }
.cete_header_more { position: relative; }
.cete_header_more > summary { list-style: none; cursor: pointer; font-size: 20px; }
.cete_header_more > summary::-webkit-details-marker { display: none; }
.cete_header_more > .cete_pop_menu { left: auto; right: 0; min-width: 120px; }
.cete_header_actions { display: flex; align-items: center; gap: 2px; flex: none; }
.cete_member_stack { display: flex; align-items: center; margin-right: 6px; }
.cete_member_stack_item {
  display: inline-flex;
  border-radius: 8px;
  box-shadow: 0 0 0 2px var(--dsw-alias-bg-base, #fff);
}
.cete_member_stack_item + .cete_member_stack_item { margin-left: -6px; }

.cete_banner {
  margin: 0 auto 8px;
  width: min(var(--cete-content-width), calc(100% - 32px));
  padding: 8px 8px 8px 12px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--cete-err);
  background: color-mix(in srgb, var(--cete-err) 9%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--cete-err) 20%, transparent);
  flex: none;
}
.cete_banner > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cete_banner .cete_icon_btn { color: inherit; }

.cete_scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-anchor: none;
  padding: 8px 24px 24px;
}
.cete_thread {
  max-width: var(--cete-content-width);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 26px;
  padding-top: 8px;
}

/* ── Empty / hero ───────────────────────────────────────────────────────────── */
.cete_hero {
  margin: max(40px, 9vh) auto 0;
  max-width: 520px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
}
.cete_hero > .cete_av { margin-bottom: 6px; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08), inset 0 -4px 0 rgba(0,0,0,0.16), 0 10px 30px -12px var(--cete-av-bg, #334155); }
.cete_hero_title { font-size: 20px; font-weight: 650; letter-spacing: -0.015em; }
.cete_hero_desc { font-size: 13px; line-height: 1.6; color: var(--cete-fg-3); max-width: 420px; }
.cete_hero_members { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 2px; }
.cete_hero_member {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px 3px 3px;
  border-radius: 8px;
  font-size: 12px;
  color: var(--cete-fg-2);
  background: var(--cete-subtle);
}
.cete_suggest {
  margin-top: 18px;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_suggest_item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 14px;
  border-radius: 12px;
  border: 0.5px solid var(--cete-line);
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.cete_suggest_item svg { color: var(--cete-accent); flex: none; }
@media (hover: hover) {
  .cete_suggest_item:hover:not(:disabled) { background: var(--cete-hover); color: var(--cete-fg); border-color: var(--cete-line-strong); }
}
.cete_suggest_item:disabled { opacity: 0.5; cursor: not-allowed; }

/* ── Turns ──────────────────────────────────────────────────────────────────── */
.cete_turn { display: flex; flex-direction: column; min-width: 0; animation: cete_in 0.22s ease-out both; }
@keyframes cete_in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: none; }
}
.cete_turn[data-role='user'] { align-items: flex-end; }

.cete_user_bubble {
  max-width: min(78%, 620px);
  padding: 10px 14px;
  border-radius: 16px 16px 6px 16px;
  background: var(--dsw-specific-bubble, color-mix(in srgb, var(--cete-fg) 6%, transparent));
  color: var(--cete-fg);
  line-height: 1.6;
}
.cete_user_text { white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_user_bubble .cete_att_list:first-child { margin-top: 0; }

.cete_turn_head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  min-width: 0;
}
.cete_turn_name { font-size: 13px; font-weight: 600; color: var(--cete-fg); }
.cete_turn_time { font-size: 11.5px; color: var(--cete-fg-4); font-variant-numeric: tabular-nums; }
.cete_turn_body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.cete_turn_body > .cete_md,
.cete_streaming { padding-left: 1px; }
.cete_streaming > .cete_md { display: inline; }
.cete_streaming > .cete_md > p:last-child { display: inline; }
.cete_caret {
  display: inline-block;
  width: 7px;
  height: 14px;
  margin-left: 2px;
  vertical-align: -2px;
  background: var(--cete-accent);
  border-radius: 1px;
  animation: cete_caret 1s steps(1) infinite;
}
@keyframes cete_caret { 50% { opacity: 0; } }

.cete_permission_notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  border-inline-start: 3px solid var(--cete-err);
  background: color-mix(in srgb, var(--cete-err) 6%, transparent);
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.cete_permission_notice > span { flex: 1 1 280px; min-width: 0; }
.cete_permission_notice strong { display: block; }
.cete_err_line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--cete-err);
  background: color-mix(in srgb, var(--cete-err) 8%, transparent);
  align-self: flex-start;
}
.cete_err_line > svg { flex: none; }
.cete_err_action_btn svg { flex: none; }

.cete_msg_actions {
  display: flex;
  align-items: center;
  gap: 0;
  margin: 6px 0 0 -6px;
  opacity: 0.55;
  transition: opacity 0.15s ease;
}
.cete_turn:hover .cete_msg_actions,
.cete_msg_actions:focus-within { opacity: 1; }
.cete_msg_actions .cete_icon_btn { width: 26px; height: 26px; }
.cete_msg_meta {
  margin-left: 8px;
  font-size: 11px;
  color: var(--cete-fg-4);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Thinking block */
.cete_think { align-self: stretch; min-width: 0; }
.cete_think_head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 8px 0 6px;
  margin-left: -6px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--cete-fg-3);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  max-width: 100%;
}
@media (hover: hover) {
  .cete_think_head:hover { background: var(--cete-hover); color: var(--cete-fg-2); }
}
.cete_think[data-live='true'] .cete_think_head > svg:first-child { color: var(--cete-accent); animation: cete_ring 1.2s ease-in-out infinite; }
.cete_think_timer { font-size: 11.5px; color: var(--cete-fg-4); font-variant-numeric: tabular-nums; }
.cete_think_chev { transition: transform 0.15s ease; transform: rotate(-90deg); opacity: 0.7; }
.cete_think[data-open='true'] .cete_think_chev { transform: none; }
.cete_think_body {
  margin: 6px 0 2px 1px;
  padding: 2px 0 2px 14px;
  border-left: 2px solid var(--cete-line-strong);
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--cete-fg-3);
  white-space: pre-wrap;
  max-height: 260px;
  overflow-y: auto;
}
.cete_think_body[data-live='true'] {
  max-height: 150px;
  -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 36px);
  mask-image: linear-gradient(180deg, transparent 0, #000 36px);
}

/* Tool steps */
.cete_steps {
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  border: 0.5px solid var(--cete-line);
  overflow: hidden;
  background: color-mix(in srgb, var(--cete-fg) 1.5%, transparent);
}
.cete_step + .cete_step { border-top: 0.5px solid var(--cete-line); }
.cete_step_head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 34px;
  padding: 0 12px 0 10px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
@media (hover: hover) {
  .cete_step_head:hover { background: var(--cete-hover); }
}
.cete_step_icon {
  width: 18px;
  height: 18px;
  border-radius: 6px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--cete-ok);
  background: color-mix(in srgb, var(--cete-ok) 13%, transparent);
}
.cete_step[data-status='running'] .cete_step_icon { color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_step[data-status='running'] .cete_step_icon .cete_spinner { width: 10px; height: 10px; }
.cete_step[data-status='error'] .cete_step_icon { color: var(--cete-err); background: color-mix(in srgb, var(--cete-err) 12%, transparent); }
.cete_step_name { font-family: var(--cete-mono); font-size: 12px; font-weight: 550; color: var(--cete-fg); flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_step_args {
  flex: 1;
  min-width: 0;
  font-family: var(--cete-mono);
  font-size: 11.5px;
  color: var(--cete-fg-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_step_dur { font-size: 11px; color: var(--cete-fg-4); font-variant-numeric: tabular-nums; flex: none; }
.cete_step_body {
  padding: 4px 12px 12px 37px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cete_step_label { font-size: 10.5px; font-weight: 600; letter-spacing: 0.04em; color: var(--cete-fg-4); margin-top: 4px; }
.cete_step_body pre {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-markdown-code-block, rgba(128, 128, 128, 0.07));
  font-family: var(--cete-mono);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--cete-fg-2);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 220px;
  overflow-y: auto;
}

/* Diving indicator */
.cete_diving {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  height: 26px;
}
.cete_bubbles {
  position: relative;
  width: 18px;
  height: 18px;
  flex: none;
}
.cete_bubbles i {
  position: absolute;
  bottom: 0;
  width: 5px;
  height: 5px;
  border-radius: 1px;
  background: var(--cete-accent);
  opacity: 0;
  animation: cete_bubble 1.5s steps(6, end) infinite;
}
.cete_bubbles i:nth-child(1) { left: 0; }
.cete_bubbles i:nth-child(2) { left: 7px; width: 4px; height: 4px; animation-delay: 0.5s; }
.cete_bubbles i:nth-child(3) { left: 13px; width: 3px; height: 3px; animation-delay: 1s; }
@keyframes cete_bubble {
  0% { transform: translateY(0); opacity: 0; }
  15% { opacity: 1; }
  100% { transform: translateY(-16px); opacity: 0; }
}

/* Attachments */
.cete_att_list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.cete_att_chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 260px;
  height: 28px;
  padding: 0 6px 0 9px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-base, #fff);
  box-shadow: inset 0 0 0 1px var(--cete-line-strong);
  color: var(--cete-fg-2);
  font-size: 12px;
  text-decoration: none;
}
.cete_att_chip > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_att_img {
  max-width: 240px;
  max-height: 180px;
  border-radius: 10px;
  display: block;
  cursor: zoom-in;
  box-shadow: inset 0 0 0 1px var(--cete-line);
}

/* ── Jump to bottom ─────────────────────────────────────────────────────────── */
.cete_jump {
  position: absolute;
  left: 50%;
  bottom: 132px;
  transform: translateX(-50%);
  width: 32px;
  height: 32px;
  border-radius: 50%;
  corner-shape: round;
  border: 0.5px solid var(--cete-line-strong);
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 6px 18px -6px rgba(0, 0, 0, 0.25);
  z-index: 3;
}

/* ── Composer ───────────────────────────────────────────────────────────────── */
.cete_composer_wrap {
  flex: none;
  padding: 4px 24px 18px;
  position: relative;
}
.cete_composer_wrap::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: -24px;
  height: 24px;
  background: linear-gradient(180deg, transparent, var(--dsw-alias-bg-base, #fff));
  pointer-events: none;
}
.cete_composer {
  position: relative;
  max-width: var(--cete-content-width);
  margin: 0 auto;
  padding: 10px 10px 8px 14px;
  border-radius: 18px;
  border: 0.5px solid var(--cete-line-strong);
  background: var(--cete-surface);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04), 0 8px 24px -16px rgba(0, 0, 0, 0.22);
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.cete_composer:focus-within {
  border-color: var(--cete-accent-ring);
  box-shadow: 0 0 0 3px var(--cete-accent-soft), 0 8px 24px -16px rgba(0, 0, 0, 0.22);
}
.cete_composer[data-drag='true'] {
  border-style: dashed;
  border-color: var(--cete-accent);
  background: color-mix(in srgb, var(--cete-accent) 5%, var(--cete-surface));
}
.cete_composer > .cete_att_list { margin: 0 0 4px; }
.cete_composer_input {
  width: 100%;
  min-height: 24px;
  max-height: 220px;
  padding: 2px 0;
  border: none;
  outline: none;
  resize: none;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 14px;
  line-height: 1.6;
}
.cete_composer_input::placeholder { color: var(--cete-fg-4); }
.cete_composer_foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-left: -6px; }
.cete_composer_tools { display: flex; align-items: center; gap: 2px; min-width: 0; }
.cete_tools_toggle {
  border-radius: 50%;
  background: var(--cete-hover);
  color: var(--cete-fg-2);
}
.cete_tools_toggle[aria-expanded='true'] { color: var(--cete-accent); background: var(--cete-accent-soft); }
.cete_pop_anchor .cete_tools_menu {
  top: auto;
  bottom: calc(100% + 8px);
  width: min(248px, 76vw);
  max-height: 52vh;
  overflow-y: auto;
}
.cete_tools_menu .cete_pop_opt_desc { padding-left: 20px; }
.cete_tools_heading {
  border-top: 1px solid var(--cete-line);
  margin-top: 4px;
  padding: 9px 10px 4px;
  font-size: 11px;
  color: var(--cete-fg-3);
}
.cete_dispatch_tag {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  border: none;
  margin-left: 6px;
  border-radius: 14px;
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
  padding: 5px 9px;
  font-size: 12px;
  cursor: pointer;
}
.cete_composer_hint {
  margin-left: 6px;
  font-size: 11px;
  color: var(--cete-fg-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.cete_composer:focus-within .cete_composer_hint { opacity: 1; }
.cete_send {
  width: 32px;
  height: 32px;
  flex: none;
  border: none;
  border-radius: 50%;
  corner-shape: round;
  background: var(--cete-accent);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: opacity 0.12s ease, transform 0.12s ease, background 0.12s ease;
}
@media (hover: hover) {
  .cete_send:hover:not(:disabled) { transform: translateY(-1px); }
}
.cete_send:disabled { background: color-mix(in srgb, var(--cete-fg) 14%, transparent); color: var(--dsw-alias-bg-base, #fff); cursor: not-allowed; }
.cete_send[data-stop='true'] { background: var(--cete-fg); color: var(--dsw-alias-bg-base, #fff); }

.cete_mention_pop {
  position: absolute;
  left: 8px;
  bottom: calc(100% + 8px);
  min-width: 240px;
  max-width: 360px;
  padding: 4px;
  border-radius: 12px;
  border: 0.5px solid var(--cete-line-strong);
  background: var(--dsw-alias-bg-layer-1, #fff);
  box-shadow: 0 12px 32px -8px rgba(0, 0, 0, 0.28);
  z-index: 10;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.cete_mention_opt {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 8px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.cete_mention_opt[data-active='true'] { background: var(--cete-active); }
.cete_mention_desc { flex: 1; min-width: 0; font-size: 11.5px; color: var(--cete-fg-4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ── Buttons, inputs & badges (shared with modal / config page) ────────────── */
.cete_btn {
  height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--dsw-alias-button-elevated-fill, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, border-color 0.12s ease, opacity 0.12s ease;
}
@media (hover: hover) {
  .cete_btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06)); }
}
.cete_btn:disabled { opacity: 0.45; cursor: not-allowed; }
.cete_btn_primary {
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  border-color: transparent;
  color: #ffffff;
}
@media (hover: hover) {
  .cete_btn_primary:hover:not(:disabled) { filter: brightness(1.08); }
}
.cete_btn_danger {
  color: var(--dsw-alias-state-error-primary, #dc2626);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 30%, transparent);
}
@media (hover: hover) {
  .cete_btn_danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger, rgba(239, 68, 68, 0.08)); }
}
.cete_btn_ghost { border-color: transparent; background: transparent; }

.cete_badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  background: var(--dsw-alias-markdown-tag, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-secondary, #4b5563);
  white-space: nowrap;
  flex: none;
}
.cete_badge[data-tone='agent'] { background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 14%, transparent); color: var(--dsw-alias-state-success-primary, #15803d); }
.cete_badge[data-tone='room'] { background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 14%, transparent); color: var(--dsw-alias-state-done-primary, #7c3aed); }
.cete_badge[data-tone='model'] { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 12%, transparent); color: var(--dsw-alias-state-business-primary, #4176e6); }
.cete_badge[data-tone='error'] { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 12%, transparent); color: var(--dsw-alias-state-error-primary, #dc2626); }

.cete_dot_pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--dsw-alias-state-business-primary, #4176e6);
  display: inline-block;
  animation: cete_pulse 1.2s ease-in-out infinite;
}
@keyframes cete_pulse {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.1); }
}

.cete_topbar_sub { font-size: 12px; color: var(--dsw-alias-label-tertiary, #6b7280); }

.cete_input,
.cete_textarea {
  width: 100%;
  box-sizing: border-box;
  border-radius: 9px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--dsw-alias-bg-base, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.cete_input { height: 34px; padding: 0 10px; }
.cete_textarea { min-height: 96px; padding: 9px 10px; line-height: 1.55; resize: vertical; }
.cete_input:focus,
.cete_textarea:focus {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 55%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 12%, transparent);
}
.cete_input::placeholder,
.cete_textarea::placeholder { color: var(--dsw-alias-label-caption, #9ca3af); }
select.cete_input { padding-right: 28px; }

.cete_field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cete_label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary, #4b5563); }
.cete_label_icon { display: inline-flex; align-items: center; gap: 5px; }
.cete_hint { font-size: 11.5px; color: var(--dsw-alias-label-caption, #9ca3af); line-height: 1.5; }
.cete_field_grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
.cete_member_row { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }

/* Custom sleek model dropdown */
.cete_select { position: relative; width: 100%; }
.cete_select_trigger {
  width: 100%;
  height: 36px;
  padding: 0 10px 0 11px;
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--dsw-alias-bg-base, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  outline: none;
  text-align: left;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.12s ease;
}
@media (hover: hover) {
  .cete_select_trigger:hover {
    border-color: var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.22));
    background: color-mix(in srgb, var(--dsw-alias-label-primary, #000) 2%, var(--dsw-alias-bg-base, transparent));
  }
}
.cete_select[data-open='true'] .cete_select_trigger,
.cete_select_trigger:focus-visible {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 55%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 12%, transparent);
}
.cete_select_val {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  overflow: hidden;
}
.cete_select_name {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_select_tag {
  flex: none;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #000) 5.5%, transparent);
  color: var(--dsw-alias-label-tertiary, #6b7280);
  white-space: nowrap;
}
.cete_select_dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
  background: var(--dsw-alias-label-caption, #9ca3af);
}
.cete_select_dot[data-ok='true'] {
  background: var(--dsw-alias-state-success-primary, #16a34a);
  box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 18%, transparent);
}
.cete_select_chev {
  flex: none;
  display: inline-flex;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  transition: transform 0.16s ease;
}
.cete_select[data-open='true'] .cete_select_chev { transform: rotate(180deg); color: var(--dsw-alias-label-primary, inherit); }
.cete_select_menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 50;
  max-height: 260px;
  overflow-y: auto;
  padding: 5px;
  border-radius: 12px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  box-shadow: 0 16px 40px -10px rgba(0, 0, 0, 0.24), 0 2px 8px rgba(0, 0, 0, 0.06);
  display: flex;
  flex-direction: column;
  gap: 2px;
  animation: cete_pop 0.14s cubic-bezier(0.2, 0.9, 0.3, 1.1) both;
}
.cete_select_sep {
  height: 0.5px;
  margin: 3px 6px;
  background: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  flex: none;
}
.cete_select_opt {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.1s ease;
}
.cete_select_opt[data-focused='true'] {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05));
}
.cete_select_opt[data-active='true'] {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 10%, transparent);
}
.cete_select_opt[data-unavailable='true'] { opacity: 0.65; }
.cete_select_opt_main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cete_select_opt_row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.cete_select_opt_title {
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_select_opt[data-active='true'] .cete_select_opt_title {
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font-weight: 600;
}
.cete_select_opt_sub {
  font-size: 11.5px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_select_pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 11%, transparent);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.cete_select_warn {
  flex: none;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 10%, transparent);
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.cete_select_check {
  flex: none;
  display: inline-flex;
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}

/* ── Modal ──────────────────────────────────────────────────────────────────── */
.cete_backdrop {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.36));
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  animation: cete_fade 0.15s ease-out both;
  color: var(--dsw-alias-label-primary, #0f1115);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
}
@keyframes cete_fade { from { opacity: 0; } to { opacity: 1; } }
.cete_lightbox_img {
  max-width: 92vw;
  max-height: 88vh;
  border-radius: 12px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.4);
}

.cete_modal {
  width: min(640px, calc(100vw - 32px));
  max-width: calc(100vw - 32px);
  max-height: calc(100vh - 48px);
  border-radius: 20px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  box-shadow: 0 30px 80px -20px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: cete_pop 0.18s cubic-bezier(0.2, 0.9, 0.3, 1.2) both;
}
@keyframes cete_pop { from { opacity: 0; transform: translateY(6px) scale(0.98); } to { opacity: 1; transform: none; } }
.cete_modal_head {
  padding: 18px 18px 14px 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.cete_modal_title_wrap { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.cete_modal_title { font-weight: 650; font-size: 16px; letter-spacing: -0.01em; }
.cete_modal_sub { font-size: 12px; color: var(--dsw-alias-label-tertiary, #6b7280); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cete_modal_head, .cete_modal_foot { flex-shrink: 0; }
.cete_modal_body > * { flex-shrink: 0; }
.cete_modal_body {
  flex: 1 1 auto;
  min-height: 0;
  padding: 4px 22px 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.cete_modal_foot {
  padding: 12px 18px 12px 22px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cete_modal_error {
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 12.5px;
  color: var(--dsw-alias-state-error-primary, #dc2626);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 9%, transparent);
}
.cete_divider { height: 0.5px; background: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08)); margin: 2px 0; }

.cete_segment {
  display: inline-flex;
  padding: 3px;
  gap: 2px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #000) 5%, transparent);
  align-self: flex-start;
}
.cete_segment_wrap { flex-wrap: wrap; max-width: 100%; }
.cete_segment_opt {
  height: 28px;
  padding: 0 12px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.cete_segment_opt[data-active='true'] {
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, inherit);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 0 0 0.5px var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
}
.cete_segment_opt:disabled { opacity: 0.45; cursor: not-allowed; }

.cete_av_grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px 8px;
}
@media (max-width: 520px) {
  .cete_av_grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
.cete_av_pick {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 6px 2px 5px;
  border: none;
  border-radius: 12px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
@media (hover: hover) {
  .cete_av_pick:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); color: var(--dsw-alias-label-primary, inherit); }
}
.cete_av_pick[data-active='true'] {
  color: var(--dsw-alias-label-primary, inherit);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 10%, transparent);
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 55%, transparent);
}

.cete_swatch_row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.cete_swatch {
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 7px;
  border: none;
  cursor: pointer;
  box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.18);
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}
.cete_swatch[data-active='true'] {
  transform: scale(1.08);
  box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.18), 0 0 0 2px var(--dsw-alias-bg-layer-1, #fff), 0 0 0 3.5px var(--dsw-alias-label-primary, #0f1115);
}

.cete_member_list {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}
.cete_member_pick {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 9px;
  border-radius: 11px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  min-width: 0;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.cete_member_pick > span:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_member_pick[data-active='true'] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 55%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 8%, transparent);
}
.cete_check {
  width: 16px;
  height: 16px;
  border-radius: 5px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.25));
}
.cete_role_cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.cete_role_card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.1));
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #fff) 2%, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, transform 0.12s ease;
}
.cete_role_card:hover {
  border-color: var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.2));
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #fff) 4.5%, transparent);
}
.cete_role_card[data-active='true'] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 65%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 11%, transparent);
}
.cete_role_card_text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.cete_role_card_title {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
}
.cete_role_card_desc {
  font-size: 11.5px;
  color: var(--dsw-alias-label-tertiary, #8b95a5);
  line-height: 1.35;
}
.cete_role_card_check {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
  border: 1.5px solid var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.24));
  transition: background 0.14s ease, border-color 0.14s ease;
}
.cete_role_card[data-active='true'] .cete_role_card_check {
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  border-color: transparent;
}
.cete_member_pick[data-active='true'] .cete_check { background: var(--dsw-alias-state-business-primary, #4d6bfe); box-shadow: none; }

.cete_details > summary {
  list-style: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  user-select: none;
}
.cete_details > summary::-webkit-details-marker { display: none; }
.cete_details > summary svg { transition: transform 0.15s ease; }
.cete_details[open] > summary svg { transform: rotate(90deg); }
.cete_details_body { margin-top: 12px; display: flex; flex-direction: column; gap: 14px; }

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

/* ── Plugin Config Surface (plugins.bundle.config) ──────────────────────────── */
.cete_cfg_wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.cete_cfg_card {
  border-radius: var(--dsw-radius-lg, 16px);
  border: 0.5px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12)));
  background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2, transparent));
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cete_cfg_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.cete_cfg_row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 6px 0;
}

/* ── Chat Tool Card (tool.call.toolview) ────────────────────────────────────── */
.cete_tool_card {
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-card-fill, rgba(128, 128, 128, 0.04));
  margin: 4px 0;
  overflow: hidden;
  font-size: 13px;
}

.cete_tool_head {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  padding: 8px 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  text-align: left;
  font: inherit;
}

@media (hover: hover) {
  .cete_tool_head:hover {
    background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
  }
}

.cete_tool_title {
  font-weight: 500;
  white-space: nowrap;
}

.cete_tool_summary {
  flex: 1;
  min-width: 0;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12.5px;
}

.cete_tool_body {
  padding: 10px 12px;
  border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  background: var(--dsw-alias-bg-base, transparent);
  max-height: 300px;
  overflow-y: auto;
  font-size: 12.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* ── Collaboration: Mode switcher, Roster popover, Relay ribbon & DM cards ──── */
.cete_pop_anchor {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.cete_mode_pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--cete-accent) 26%, var(--cete-line));
  background: color-mix(in srgb, var(--cete-accent) 8%, transparent);
  color: var(--cete-accent);
  font: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
}
.cete_mode_pill[data-mode='roundtable'] {
  border-color: color-mix(in srgb, var(--cete-done) 30%, var(--cete-line));
  background: color-mix(in srgb, var(--cete-done) 10%, transparent);
  color: var(--cete-done);
}
.cete_mode_pill[data-mode='once'] {
  border-color: var(--cete-line);
  background: var(--cete-subtle);
  color: var(--cete-fg-2);
}
@media (hover: hover) {
  .cete_mode_pill:hover:not(:disabled) {
    filter: brightness(0.96);
  }
}
.cete_mode_pill:disabled { opacity: 0.5; cursor: not-allowed; }

.cete_pop_menu {
  position: absolute;
  top: calc(100% + 6px);
  z-index: 60;
  background: var(--cete-surface);
  border: 1px solid var(--cete-line-strong);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.06);
  padding: 6px;
  animation: cete_fade 0.12s ease both;
}
.cete_pop_menu {
  left: 0;
  width: 232px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cete_pop_opt {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--cete-fg);
  cursor: pointer;
  text-align: left;
  font: inherit;
  transition: background 0.12s ease;
}
@media (hover: hover) {
  .cete_pop_opt:hover { background: var(--cete-hover); }
}
.cete_pop_opt[data-active='true'] {
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
}
.cete_pop_opt_title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
}
.cete_pop_opt_desc {
  font-size: 11px;
  color: var(--cete-fg-3);
  line-height: 1.4;
}

.cete_member_count {
  font-variant-numeric: tabular-nums;
  color: var(--cete-fg-3);
}

.cete_roster_pop_row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 8px;
  border-radius: 8px;
  transition: background 0.12s ease;
}
@media (hover: hover) {
  .cete_roster_pop_row:hover { background: var(--cete-hover); }
}
.cete_roster_pop_info {
  flex: 1;
  min-width: 0;
}
.cete_roster_pop_name {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--cete-fg);
}
.cete_roster_pop_desc {
  font-size: 11px;
  color: var(--cete-fg-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_roster_pop_acts {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.cete_mini_btn {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
.cete_proj_btn {
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
@media (hover: hover) {
  .cete_proj_btn:hover:not(:disabled) {
    background: var(--cete-hover);
    color: var(--cete-fg);
  }
}
.cete_proj_btn:disabled { opacity: 0.45; cursor: not-allowed; }
.cete_proj_drawer_sec_acts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}
.cete_proj_cwd_form {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
@media (hover: hover) {
  .cete_mini_btn:hover {
    background: var(--cete-accent-soft);
    border-color: var(--cete-accent-ring);
    color: var(--cete-accent);
  }
}

/* Live Pod Relay Ribbon */
.cete_relay_ribbon {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 16px;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--cete-accent) 9%, var(--cete-surface)) 0%,
    color-mix(in srgb, var(--cete-done) 7%, var(--cete-surface)) 100%
  );
  border-bottom: 1px solid color-mix(in srgb, var(--cete-accent) 18%, var(--cete-line));
  font-size: 12px;
  animation: cete_fade 0.16s ease both;
  flex: none;
}
.cete_relay_chain {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
}
.cete_relay_pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--cete-accent);
  box-shadow: 0 0 0 3px var(--cete-accent-soft);
  animation: cete_ring 1.4s ease-in-out infinite;
  flex: none;
}
.cete_relay_active {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--cete-fg);
  white-space: nowrap;
}
.cete_relay_phase {
  color: var(--cete-fg-3);
  font-size: 11.5px;
}
.cete_relay_sep {
  color: var(--cete-fg-4);
  flex: none;
}
.cete_relay_queue {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
}
.cete_relay_next_label {
  font-size: 11px;
  color: var(--cete-fg-4);
  white-space: nowrap;
}
.cete_relay_queued_chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px 2px 3px;
  border-radius: 999px;
  background: var(--cete-surface);
  border: 1px solid var(--cete-line);
  font-size: 11px;
  color: var(--cete-fg-2);
  white-space: nowrap;
}
.cete_relay_more {
  font-size: 11px;
  color: var(--cete-fg-3);
}
.cete_relay_meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.cete_relay_counter {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--cete-fg-3);
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--cete-subtle);
}
.cete_relay_stop {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--cete-err) 30%, transparent);
  background: color-mix(in srgb, var(--cete-err) 10%, transparent);
  color: var(--cete-err);
  font: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

/* Inline handoff badges & mention pills */
.cete_turn[data-relay='true'] {
  padding-left: 12px;
  border-left: 2px solid color-mix(in srgb, var(--cete-accent) 28%, transparent);
}
.cete_handoff_pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 19px;
  padding: 0 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--cete-accent) 10%, transparent);
  color: var(--cete-accent);
  font-size: 10.5px;
  font-weight: 500;
  white-space: nowrap;
}
.cete_mentions_bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}
.cete_mentions_label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--cete-fg-4);
}
.cete_mention_pill {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--cete-pill-c, var(--cete-accent)) 30%, transparent);
  background: color-mix(in srgb, var(--cete-pill-c, var(--cete-accent)) 10%, transparent);
  color: var(--cete-pill-c, var(--cete-accent));
  font: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.1s ease, filter 0.12s ease;
}
@media (hover: hover) {
  .cete_mention_pill:hover { filter: brightness(0.92); transform: translateY(-0.5px); }
}

/* Dedicated DM Tool Step & Incoming Teammate DM Card */
.cete_dm_step {
  border-color: color-mix(in srgb, var(--cete-done) 26%, var(--cete-line)) !important;
  background: color-mix(in srgb, var(--cete-done) 5%, var(--cete-surface)) !important;
}
.cete_dm_icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--cete-done) 14%, transparent);
  color: var(--cete-done);
  flex: none;
}
.cete_dm_title {
  font-weight: 600;
  font-size: 12px;
  color: var(--cete-done);
  white-space: nowrap;
}
.cete_dm_body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_dm_quote,
.cete_dm_reply {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.cete_dm_quote {
  background: var(--cete-subtle);
  color: var(--cete-fg-2);
}
.cete_dm_reply {
  background: color-mix(in srgb, var(--cete-done) 8%, var(--cete-surface));
  border: 1px solid color-mix(in srgb, var(--cete-done) 18%, transparent);
  color: var(--cete-fg);
}

.cete_dm_incoming {
  display: flex;
  justify-content: flex-start;
}
.cete_dm_in_card {
  width: 100%;
  max-width: 640px;
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--cete-done) 24%, var(--cete-line));
  background: color-mix(in srgb, var(--cete-done) 5%, var(--cete-surface));
  padding: 10px 13px;
}
.cete_dm_in_head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--cete-done);
  margin-bottom: 6px;
}
.cete_dm_in_from {
  color: var(--cete-fg-2);
}
.cete_dm_in_from strong {
  color: var(--cete-fg);
  font-weight: 600;
}
.cete_dm_jump {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 10.5px;
  cursor: pointer;
}
@media (hover: hover) {
  .cete_dm_jump:hover { border-color: var(--cete-done); color: var(--cete-done); }
}
.cete_dm_in_text {
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--cete-fg);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* Interactive hero member chips */
.cete_hero_member_card {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  overflow: hidden;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
@media (hover: hover) {
  .cete_hero_member_card:hover {
    border-color: var(--cete-line-strong);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
  }
}
.cete_hero_member_btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px 4px 5px;
  border: none;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.cete_hero_dm_btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 28px;
  border: none;
  border-left: 1px solid var(--cete-line);
  background: transparent;
  color: var(--cete-fg-3);
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
@media (hover: hover) {
  .cete_hero_dm_btn:hover {
    background: var(--cete-accent-soft);
    color: var(--cete-accent);
  }
}

/* ── Settings modal & Bot Thread Tabs / Team Activity ───────────────────────── */
.cete_settings_modal {
  width: min(960px, calc(100vw - 40px));
  max-width: calc(100vw - 40px);
  height: min(720px, calc(100vh - 56px));
  max-height: calc(100vh - 40px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
}
.cete_cfg_shell {
  display: flex;
  flex: 1;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.cete_cfg_nav {
  width: 204px;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 18px 12px 14px;
  border-right: 1px solid var(--cete-line);
  background: var(--cete-subtle);
}
.cete_cfg_nav_title {
  font-size: 12px;
  font-weight: 600;
  color: var(--cete-fg-3);
  padding: 2px 10px 8px;
  letter-spacing: 0.02em;
}
.cete_cfg_nav_list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cete_cfg_nav_item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--cete-fg-3);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.cete_cfg_nav_item:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_cfg_nav_item[data-active='true'] {
  background: color-mix(in srgb, var(--cete-accent) 17%, var(--cete-surface));
  color: var(--cete-accent);
  font-weight: 650;
  box-shadow: inset 3px 0 0 var(--cete-accent);
}
.cete_cfg_nav_item:focus-visible {
  outline: 2px solid var(--cete-accent);
  outline-offset: 2px;
}
.cete_cfg_nav_foot {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--cete-line);
}
.cete_cfg_main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.cete_cfg_main_head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  box-sizing: border-box;
  min-height: 84px;
  padding: 20px 24px 14px;
  flex: none;
}
.cete_cfg_main_title {
  font-size: 18px;
  font-weight: 600;
  line-height: 1.3;
}
.cete_cfg_main_sub {
  font-size: 12.5px;
  color: var(--cete-fg-3);
  margin-top: 3px;
}
.cete_cfg_main_body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 24px 24px;
  scrollbar-gutter: stable;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.cete_thread_tabs {
  flex: none;
  padding: 0 14px 8px;
  display: flex;
  align-items: center;
  border-bottom: 0.5px solid var(--cete-line);
}
.cete_tab_count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--cete-subtle);
  color: var(--cete-fg-3);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.cete_segment_opt[data-active='true'] .cete_tab_count {
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
}

.cete_activity_wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.cete_activity_bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 0.5px solid var(--cete-line);
  background: var(--cete-subtle);
}
.cete_activity_note {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--cete-fg-2);
}
.cete_activity_list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.cete_activity_card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px 15px;
  border-radius: 14px;
  border: 0.5px solid var(--cete-line);
  background: var(--cete-surface);
  transition: border-color 0.14s ease;
}
@media (hover: hover) {
  .cete_activity_card:hover {
    border-color: var(--cete-line-strong);
  }
}
.cete_activity_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.cete_activity_room {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex-wrap: wrap;
}
.cete_activity_room_name {
  font-size: 13px;
  font-weight: 600;
  color: var(--cete-fg);
}
.cete_activity_open_btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 0.5px solid var(--cete-line-strong);
  background: transparent;
  color: var(--cete-fg-2);
  font: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
@media (hover: hover) {
  .cete_activity_open_btn:hover {
    background: var(--cete-accent-soft);
    border-color: var(--cete-accent-ring);
    color: var(--cete-accent);
  }
}
.cete_activity_body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.cete_activity_meta {
  font-size: 11px;
  color: var(--cete-fg-4);
  font-variant-numeric: tabular-nums;
}
.cete_activity_more {
  text-align: center;
  padding: 6px 10px;
  font-size: 12px;
  color: var(--cete-fg-3);
}
.cete_activity_empty {
  margin-top: max(24px, 5vh);
}

/* ── Reduced motion ─────────────────────────────────────────────────────────── */
.cete_workspace_nav {
  display: flex;
  align-items: center;
  gap: 2px;
  margin: 0 10px 6px;
  padding: 2px;
  border-radius: 9px;
  background: var(--cete-subtle);
}
.cete_workspace_nav :is(button, summary) {
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--cete-fg-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease, transform 0.1s ease;
}
.cete_workspace_nav :is(button, summary):hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_workspace_nav button[data-active='true'] {
  background: var(--cete-surface);
  color: var(--cete-accent);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}
.cete_workspace_nav :is(button, summary):focus-visible {
  outline: 2px solid var(--cete-accent-ring);
  outline-offset: 1px;
}
.cete_workspace_nav > button:first-child {
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
  justify-content: flex-start;
  gap: 5px;
  padding-inline: 7px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
}
.cete_workspace_nav > button:first-child > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_workspace_more {
  position: relative;
  flex: 0 0 28px;
}
.cete_workspace_more summary { display: flex; list-style: none; }
.cete_workspace_more summary::-webkit-details-marker { display: none; }
.cete_workspace_more[open] summary { background: var(--cete-hover); color: var(--cete-fg); }
.cete_workspace_more > .cete_pop_menu { left: auto; right: 0; width: 144px; }
.cete_workspace_more .cete_pop_menu button {
  justify-content: flex-start;
  gap: 8px;
  padding-inline: 8px;
  font: inherit;
  font-size: 13px;
}
.cete_workspace_modal .cete_modal_head { padding-bottom: 18px; }
.cete_workspace_modal .cete_modal_body { padding-top: 10px; scrollbar-gutter: stable; }
.cete_workspace_result {
  border: 1px solid var(--cete-line);
  border-radius: 8px;
  padding: 6px 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  display: grid;
  gap: 4px;
  width: 100%;
  overflow-wrap: anywhere;
}
button.cete_workspace_result { cursor: pointer; }
button.cete_workspace_result:hover { background: color-mix(in srgb, var(--cete-fg) 8%, transparent); }
.cete_confirm_modal { width: min(400px, calc(100vw - 28px)); }
.cete_confirm_msg { margin: 0; font-size: 13.5px; line-height: 1.6; color: var(--cete-fg-2); }
.cete_confirm_foot { justify-content: flex-end; gap: 8px; }
.cete_btn:active:not(:disabled),
.cete_icon_btn:active:not(:disabled),
.cete_new_btn:active:not(:disabled),
.cete_send:active:not(:disabled),
.cete_workspace_nav button:active:not(:disabled) {
  transform: scale(0.97);
}
.cete_collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 0.18s ease, opacity 0.15s ease;
}
.cete_collapse[data-open='true'] {
  grid-template-rows: 1fr;
  opacity: 1;
}
.cete_collapse_inner {
  overflow: hidden;
  min-height: 0;
}
.cete_user_actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 4px;
  opacity: 0;
  transition: opacity 0.14s ease;
}
.cete_turn:hover .cete_user_actions,
.cete_user_actions:focus-within {
  opacity: 0.85;
}
.cete_user_actions .cete_icon_btn { width: 24px; height: 24px; }
.cete_edit_inline { display: flex; flex-direction: column; gap: 8px; min-width: 240px; }
.cete_edit_inline_acts { display: flex; justify-content: flex-end; gap: 6px; }
.cete_md_task { list-style: none; display: flex; align-items: flex-start; gap: 6px; margin-left: -16px; }
.cete_md_task > input[type='checkbox'] { margin-top: 4px; accent-color: var(--cete-accent); pointer-events: none; }
.cete_live_stage { border-color: var(--cete-accent-ring); }
.cete_cfg_tabs_bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.cete_card_title { font-weight: 600; font-size: 14px; }
.cete_skill_form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  background: var(--cete-subtle);
  border: 1px solid var(--cete-line);
}
.cete_skill_grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 10px;
}
.cete_storage_grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}
.cete_skill_card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  transition: border-color 0.14s ease, transform 0.14s ease;
}
.cete_skill_card:hover { border-color: var(--cete-line-strong); }
.cete_skill_card_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.cete_skill_card_name { font-weight: 600; font-size: 13px; }
.cete_skill_card_desc { font-size: 12px; line-height: 1.5; color: var(--cete-fg-3); flex: 1; }
.cete_skill_card_foot { display: flex; justify-content: flex-end; align-items: center; margin-top: 2px; }
.cete_skill_installed_list { display: flex; flex-direction: column; gap: 8px; }
.cete_skill_row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 9px;
  border: 1px solid var(--cete-line);
}
.cete_skill_row_info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.cete_confirm_check { margin-top: 10px; font-size: 12.5px; color: var(--cete-fg-2); }
.cete_composer_right { display: inline-flex; align-items: center; gap: 6px; }
.cete_composer_wrap > :is(.cete_queue_bar, .cete_bg_tasks_bar, .cete_composer, .cete_waiting) {
  max-width: var(--cete-content-width);
  margin-inline: auto;
  box-sizing: border-box;
}
.cete_waiting {
  font-size: 12px;
  padding: 6px 10px;
  color: var(--cete-fg-2);
  overflow-wrap: anywhere;
}
.cete_queue_bar {
  max-height: min(18vh, 152px);
  overflow-y: auto;
  margin: 0 auto 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_queue_item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 4px 5px 4px 12px;
  border-radius: 12px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  font-size: 13px;
  animation: cete_in 0.18s ease-out both;
}
.cete_queue_lead {
  display: grid;
  flex: none;
  place-items: center;
  color: var(--cete-fg-3);
}
.cete_queue_text {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--cete-fg-2);
}
.cete_queue_input {
  flex: 1;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--cete-accent-ring);
  background: var(--cete-surface);
  color: var(--cete-fg);
  font-size: 13px;
  outline: none;
}
.cete_queue_actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}
.cete_queue_action_btn {
  position: relative;
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--cete-fg-3);
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.cete_queue_action_btn[data-tooltip]::after {
  content: attr(data-tooltip);
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%) translateY(2px);
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-3, #1f2430);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
  color: var(--dsw-alias-label-primary, #f3f4f6);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.28);
  transition: opacity 0.14s ease 0.12s, transform 0.14s ease 0.12s;
  z-index: 30;
}
.cete_queue_action_btn[data-tooltip]:hover:not(:disabled)::after,
.cete_queue_action_btn[data-tooltip]:focus-visible::after {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}
.cete_queue_action_btn:hover:not(:disabled) {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_queue_action_btn:disabled {
  cursor: default;
  opacity: 0.45;
}
.cete_dm_sub {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 0.5px dashed var(--cete-line);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_dm_sub_label {
  font-size: 11px;
  font-weight: 600;
  color: var(--cete-fg-3);
}
.cete_err_actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  flex-wrap: wrap;
}
.cete_err_action_btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, currentColor 28%, transparent);
  background: transparent;
  color: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s ease;
}
.cete_err_action_btn:hover:not(:disabled) {
  background: color-mix(in srgb, currentColor 12%, transparent);
}
.cete_err_action_btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.cete_butler_grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  width: 100%;
  max-width: 640px;
  margin-top: 8px;
}
.cete_butler_card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  color: var(--cete-fg);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, transform 0.12s ease;
}
.cete_butler_card:hover:not(:disabled) {
  border-color: var(--cete-accent-ring);
  background: var(--cete-hover);
  transform: translateY(-1px);
}
.cete_butler_card_title {
  font-size: 13px;
  font-weight: 600;
}
.cete_butler_card_desc {
  font-size: 12px;
  color: var(--cete-fg-3);
  line-height: 1.45;
}
.cete_compact_bar {
  margin: 12px 0;
  border-radius: 12px;
  border: 1px dashed var(--cete-line-strong);
  background: color-mix(in srgb, var(--cete-surface) 75%, transparent);
  overflow: hidden;
}
.cete_compact_head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}
.cete_compact_head:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_compact_toggle {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--cete-accent);
}
.cete_compact_body {
  padding: 0 14px 12px;
  border-top: 0.5px solid var(--cete-line);
  font-size: 12.5px;
  color: var(--cete-fg-2);
}
.cete_segment_4 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  width: 100%;
}
.cete_workspace_actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.cete_workspace_actions .cete_input { flex: 1; min-width: 120px; }
.cete_history_excerpt { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
.cete_relay_handoff { animation: cete_handoff 240ms ease-out both; }
@keyframes cete_handoff {
  from { opacity: 0.35; transform: translateX(8px); }
  to { opacity: 1; transform: translateX(0); }
}
@media (prefers-reduced-motion: reduce) {
  .cete_relay_handoff { animation: none; }
}

@media (prefers-reduced-motion: reduce) {
  .cete_shell *,
  .cete_backdrop * {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}

/* ── Narrow layout ──────────────────────────────────────────────────────────── */
@media (max-width: 767px) {
  .cete_header {
    height: auto;
    min-height: max(52px, var(--dsh-frame-top-clearance, 52px));
    padding-top: 8px;
    padding-bottom: 8px;
    align-items: flex-start;
  }
  .cete_header_left { flex: 1; flex-wrap: wrap; gap: 4px 8px; }
  .cete_header_title { flex: 1; line-height: 28px; }
  .cete_header_meta { flex: 0 0 100%; flex-wrap: wrap; gap: 4px; }
  .cete_header_meta > .cete_chip[data-tone='model'] { display: none; }
  .cete_header_actions .cete_member_stack { display: none; }
  .cete_header .cete_mode_pill { white-space: nowrap; }
  .cete_header_more > .cete_pop_menu { width: max-content; }
  .cete_sidebar {
    position: absolute;
    top: 0;
    left: 0;
    bottom: 0;
    z-index: 40;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
  }
  .cete_scrim {
    position: absolute;
    inset: 0;
    z-index: 39;
    background: rgba(0, 0, 0, 0.36);
    animation: cete_fade 0.16s ease both;
  }
  .cete_scroll { padding: 8px 14px 20px; }
  .cete_composer_wrap { padding: 4px 12px 12px; }
  .cete_thread_tabs { padding: 0 12px 8px; }
  .cete_activity_bar { flex-direction: column; align-items: flex-start; }
  .cete_settings_modal { width: calc(100vw - 16px); height: min(86vh, 640px); }
  .cete_cfg_shell { flex-direction: column; min-height: 0; }
  .cete_cfg_nav { width: 100%; flex-direction: row; align-items: center; border-right: none; border-bottom: 1px solid var(--cete-line); padding: 10px 12px; overflow-x: auto; }
  .cete_cfg_nav_title, .cete_cfg_nav_foot { display: none; }
  .cete_cfg_nav_list { flex-direction: row; gap: 4px; }
  .cete_cfg_nav_item { width: auto; white-space: nowrap; }
  .cete_cfg_nav_item[data-active='true'] { box-shadow: inset 0 -3px 0 var(--cete-accent); }
  .cete_field_grid,
  .cete_role_cards,
  .cete_member_list { grid-template-columns: 1fr; }
  .cete_user_bubble { max-width: 88%; }
}

/* ── Inline Bot/Room Mention Chips in Markdown ── */
.cete_md_bot_chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 8px 1px 3px;
  margin: 0 2px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--cete-chip-c, var(--cete-accent)) 28%, var(--cete-line-strong));
  background: color-mix(in srgb, var(--cete-chip-c, var(--cete-accent)) 9%, var(--cete-surface-2));
  color: var(--cete-fg);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.5;
  vertical-align: -2px;
  font-family: inherit;
  text-decoration: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, transform 0.14s ease, box-shadow 0.14s ease;
}
.cete_md_bot_chip_compact {
  padding: 0 6px 0 2px;
  gap: 4px;
  font-size: 11.5px;
  line-height: 1.45;
  vertical-align: -1px;
}
.cete_md_bot_chip_btn {
  cursor: pointer;
}
.cete_md_bot_chip_btn:focus-visible {
  outline: 2px solid var(--cete-chip-c, var(--cete-accent));
  outline-offset: 2px;
}
.cete_md_bot_chip_btn::after {
  content: '↗';
  font-size: .85em;
  opacity: .65;
}
.cete_md_bot_chip_btn:hover {
  background: color-mix(in srgb, var(--cete-chip-c, var(--cete-accent)) 18%, var(--cete-surface-2));
  border-color: color-mix(in srgb, var(--cete-chip-c, var(--cete-accent)) 55%, var(--cete-line-strong));
  color: var(--cete-chip-c, var(--cete-accent));
  transform: translateY(-0.5px);
  box-shadow: 0 1px 4px color-mix(in srgb, var(--cete-chip-c, var(--cete-accent)) 18%, transparent);
}
.cete_md_bot_avatar {
  flex-shrink: 0;
  border-radius: 50% !important;
}
.cete_md_bot_name {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_dm_title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: nowrap;
}
.cete_dm_subcount {
  color: var(--cete-fg-4);
  font-weight: 400;
}

/* ── Custom Dropdown (CeteSelect) ── */
.cete_select {
  position: relative;
  width: 100%;
}
.cete_select_compact {
  width: auto;
  min-width: 112px;
}
.cete_inline_select_field {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.cete_select_trigger {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding: 7px 10px;
  border-radius: var(--cete-r-sm, 9px);
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface-2);
  color: var(--cete-fg);
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}
.cete_select_trigger:hover:not(:disabled) {
  border-color: var(--cete-fg-3);
  background: var(--cete-hover);
}
.cete_select[data-open="true"] .cete_select_trigger {
  border-color: var(--cete-accent);
  box-shadow: 0 0 0 2px var(--cete-accent-soft);
}
.cete_select_trigger:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.cete_select_value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_select_chevron {
  display: inline-flex;
  color: var(--cete-fg-3);
  transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
  flex-shrink: 0;
}
.cete_select[data-open="true"] .cete_select_chevron {
  transform: rotate(180deg);
  color: var(--cete-accent);
}
.cete_select_menu {
  position: absolute;
  top: calc(100% + 5px);
  left: 0;
  right: 0;
  min-width: 180px;
  max-height: 240px;
  overflow-y: auto;
  padding: 4px;
  border-radius: var(--cete-r-md, 12px);
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18);
  z-index: 60;
  display: flex;
  flex-direction: column;
  gap: 2px;
  animation: cete_select_in 0.14s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}
@keyframes cete_select_in {
  from { opacity: 0; transform: translateY(-4px) scale(0.99); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
.cete_select_option {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border: none;
  border-radius: var(--cete-r-sm, 8px);
  background: transparent;
  color: var(--cete-fg);
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.cete_select_option:hover:not(:disabled) {
  background: var(--cete-hover);
}
.cete_select_option[data-selected="true"] {
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
  font-weight: 500;
}
.cete_select_option:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.cete_select_option_main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.cete_select_option_label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_select_option_hint {
  font-size: 11px;
  color: var(--cete-fg-3);
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--cete-surface-2);
  flex-shrink: 0;
}

/* ── Smooth Collapsible Section (SmoothCollapse) ── */
.cete_disclosure {
  border-top: 1px solid var(--cete-line);
  padding-top: 6px;
}
.cete_disclosure.cete_cfg_card {
  border-top: 1px solid var(--cete-line);
  padding: 10px 14px;
}
.cete_collapse_trigger {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 2px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: color 0.14s ease;
}
.cete_collapse_trigger:hover {
  color: var(--cete-fg);
}
.cete_collapse_chevron {
  display: inline-flex;
  color: var(--cete-fg-3);
  transition: transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), color 0.14s ease;
  flex-shrink: 0;
}
.cete_disclosure[data-open="true"] .cete_collapse_chevron {
  transform: rotate(90deg);
  color: var(--cete-accent);
}
.cete_collapse_region {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.18s ease;
}
.cete_disclosure[data-open="true"] .cete_collapse_region {
  grid-template-rows: 1fr;
  opacity: 1;
}
.cete_collapse_body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 10px 0 4px;
}

/* ── Tabbed BotEditorModal ── */
.cete_editor_modal {
  width: min(680px, calc(100vw - 48px));
  height: min(660px, calc(100dvh - 48px));
  max-height: calc(100dvh - 48px);
}
.cete_editor_modal .cete_modal_head {
  padding: 22px 22px 20px;
}
.cete_editor_modal .cete_modal_title_wrap { gap: 4px; }
.cete_editor_modal .cete_modal_body {
  padding: 18px 22px 22px;
  scrollbar-gutter: stable;
}
.cete_editor_modal .cete_prompt_panel {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
}
.cete_prompt_panel > .cete_segment { flex: none; }
.cete_prompt_panel .cete_prompt_input,
.cete_prompt_preview {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 14px 16px;
}
.cete_prompt_panel .cete_prompt_input {
  resize: none;
  font-family: var(--cete-mono);
}
.cete_prompt_preview {
  background: var(--cete-subtle);
  border: 1px solid var(--cete-line);
  border-radius: 10px;
}
.cete_prompt_preview:focus-visible {
  outline: 2px solid var(--cete-accent);
  outline-offset: -2px;
}
.cete_editor_modal .cete_modal_foot { padding: 14px 22px; }
.cete_modal_tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-inline: 22px;
  border-bottom: 1px solid var(--cete-line);
  overflow-x: auto;
  flex-shrink: 0;
}
.cete_modal_tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 8px;
  border: none;
  background: transparent;
  color: var(--cete-fg-2);
  white-space: nowrap;
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: color 0.15s ease;
}
.cete_modal_tab:hover {
  color: var(--cete-fg);
}
.cete_modal_tab[data-active="true"] {
  color: var(--cete-accent);
}
.cete_modal_tab[data-active="true"]::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--cete-accent);
}
.cete_modal_tab_badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--cete-accent-soft);
  color: var(--cete-accent);
  font-size: 11px;
  font-weight: 600;
}

@media (max-width: 767px) {
  .cete_editor_backdrop { padding: 12px; }
  .cete_editor_modal {
    width: 100%;
    max-width: none;
    height: min(660px, calc(100dvh - 24px));
    max-height: calc(100dvh - 24px);
  }
  .cete_editor_modal .cete_modal_head { padding: 16px; }
  .cete_editor_modal .cete_modal_body { padding: 16px; }
  .cete_editor_modal .cete_modal_foot { padding-inline: 16px; }
  .cete_modal_tabs { margin-inline: 16px; gap: 2px; }
  .cete_cfg_main_head { min-height: 92px; padding-inline: 16px; }
  .cete_cfg_main_body { padding-inline: 16px; }
}

/* ── Project Channel Split & Slide-over Drawer ── */
.cete_main_split {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.cete_main_chat_col {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.cete_proj_drawer_toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--cete-line-strong);
  background: var(--cete-surface-2);
  color: var(--cete-fg-2);
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
.cete_proj_drawer_toggle:hover {
  background: var(--cete-hover);
  color: var(--cete-fg);
}
.cete_proj_drawer_toggle[data-active="true"] {
  background: var(--cete-accent-soft);
  border-color: var(--cete-accent-ring);
  color: var(--cete-accent);
}
.cete_proj_drawer {
  width: 310px;
  flex-shrink: 0;
  border-left: 1px solid var(--cete-line);
  background: var(--cete-surface);
  display: flex;
  flex-direction: column;
  min-height: 0;
  animation: cete_fade 0.16s ease both;
}
.cete_proj_drawer_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid var(--cete-line);
  flex-shrink: 0;
}
.cete_proj_drawer_title {
  font-size: 13px;
  font-weight: 600;
  color: var(--cete-fg);
}
.cete_proj_drawer_head_acts {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cete_proj_drawer_body {
  flex: 1;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.cete_proj_drawer_sec {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cete_proj_drawer_sec_head {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--cete-fg-2);
}
.cete_proj_drawer_row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cete_proj_drawer_path {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--cete-r-sm);
  background: var(--cete-surface-2);
  border: 1px solid var(--cete-line);
  font-size: 11.5px;
  min-width: 0;
}
.cete_proj_drawer_path code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--cete-fg-2);
}
.cete_proj_file_list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 200px;
  overflow-y: auto;
}
.cete_proj_file_item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 6px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--cete-fg);
}
.cete_proj_file_item:hover {
  background: var(--cete-hover);
}
.cete_proj_file_name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cete_proj_file_size {
  font-size: 11px;
  color: var(--cete-fg-3);
  flex-shrink: 0;
}
.cete_proj_member_list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
@media (max-width: 900px) {
  .cete_proj_drawer {
    position: absolute;
    right: 0;
    top: 48px;
    bottom: 0;
    z-index: 30;
    box-shadow: -8px 0 24px rgba(0, 0, 0, 0.16);
  }
}

/* ─── Memory Center & Skill Center ─── */
.cete_center_view {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 24px 32px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 980px;
  width: 100%;
  margin: 0 auto;
  box-sizing: border-box;
}
.cete_center_head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}
.cete_center_title {
  margin: 0 0 4px;
  font-size: 18px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.cete_center_actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cete_center_toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.cete_center_filters {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 220px;
  max-width: 420px;
}
.cete_center_editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cete_center_checks {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}
.cete_center_list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cete_memory_card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cete_memory_card_head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.cete_memory_badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.cete_memory_actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.cete_memory_content {
  font-size: 13.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}
.cete_skill_grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}
.cete_skill_card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

/* ─── Bot Editor Skill Bindings ─── */
.cete_skill_bind_list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_skill_bind_row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cete_skill_bind_row .cete_member_pick {
  flex: 1;
}
.cete_skill_mode_select {
  height: 30px;
  padding: 0 8px;
  border-radius: 8px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  background: var(--dsw-alias-bg-base, transparent);
  color: inherit;
  font: inherit;
  font-size: 12px;
}

/* ─── Composer /skill Tag Chip ─── */
.cete_skill_tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 14%, transparent);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}

/* ─── Context Trace Bar under Bot Replies ─── */
.cete_trace_wrap {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_trace_toggle {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 3px 9px;
  border-radius: 8px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.1));
  background: transparent;
  color: var(--dsw-alias-label-secondary, #6b7280);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.cete_trace_toggle:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.04));
}
.cete_trace_pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.cete_trace_chev {
  transition: transform 0.15s ease;
}
.cete_trace_wrap[data-open='true'] .cete_trace_chev {
  transform: rotate(180deg);
}
.cete_trace_panel {
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-bg-secondary, rgba(128, 128, 128, 0.05));
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 12.5px;
}
.cete_trace_section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_trace_sec_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
}
.cete_trace_item {
  display: flex;
  align-items: baseline;
  gap: 6px;
  line-height: 1.45;
}
.cete_link_btn {
  border: none;
  background: none;
  padding: 0;
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.cete_link_btn:hover {
  text-decoration: underline;
}

/* ─── Inline Memory Suggestion Cards (inside chat thread) ─── */
.cete_mem_suggest_list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 4px 0 12px;
  max-width: 540px;
}
.cete_mem_suggest {
  border-radius: 12px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.22));
  background: var(--dsw-alias-bg-secondary, rgba(128, 128, 128, 0.06));
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
}
.cete_mem_suggest_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cete_mem_suggest_title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--dsw-alias-label-secondary, #9ca3af);
}
.cete_mem_suggest_title strong {
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 600;
}
.cete_mem_suggest_body {
  line-height: 1.5;
  white-space: pre-wrap;
  color: var(--dsw-alias-label-primary, inherit);
}
.cete_mem_suggest_diff {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12.5px;
  padding: 6px 9px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-base, rgba(0, 0, 0, 0.12));
}
.cete_mem_diff_old {
  color: var(--dsw-alias-label-tertiary, #6b7280);
  text-decoration: line-through;
}
.cete_mem_diff_new {
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 500;
}
.cete_mem_suggest_acts {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 2px;
}
.cete_mem_suggest_acts .cete_btn {
  height: 28px;
  padding: 0 11px;
  font-size: 12px;
}

/* ── Tasks & Persistent Inbox Panel (Phase 4 & 5) ── */
.cete_btn_sm {
  height: 27px;
  padding: 0 10px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 500;
}
.cete_icon_btn_sm {
  width: 27px;
  height: 27px;
  border-radius: 7px;
}
.cete_nav_inbox_btn {
  position: relative;
}
.cete_nav_badge {
  position: absolute;
  top: 0;
  right: 0;
  min-width: 14px;
  height: 14px;
  padding: 0 3.5px;
  border-radius: 999px;
  background: var(--cete-accent);
  color: #fff;
  font-size: 9.5px;
  font-weight: 600;
  line-height: 14px;
  text-align: center;
  pointer-events: none;
  box-shadow: 0 0 0 1.5px var(--cete-subtle);
}
.cete_nav_badge_run {
  background: var(--cete-done, #2b8a3e);
}
.cete_tasks_panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 16px 20px;
  gap: 12px;
  overflow: hidden;
}
.cete_tasks_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.cete_tasks_head_actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.cete_tasks_badge {
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--cete-accent);
  color: #fff;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 16px;
}
.cete_tasks_badge_run {
  background: var(--cete-done, #2b8a3e);
}
.cete_tasks_err {
  padding: 8px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, #e03131 12%, transparent);
  color: #e03131;
  font-size: 12.5px;
}
.cete_tasks_body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cete_task_create {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.cete_task_select {
  height: 32px;
  padding: 0 10px;
  border-radius: 9px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--cete-surface-2);
  color: var(--cete-fg);
  font: inherit;
  font-size: 12.5px;
  max-width: 100%;
}
.cete_task_input {
  flex: 1 1 200px;
  min-width: 0;
  height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.13));
  background: var(--cete-surface);
  color: var(--cete-fg);
  font: inherit;
  font-size: 12.5px;
  outline: none;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.cete_task_input:focus {
  border-color: var(--cete-accent);
  box-shadow: 0 0 0 2px var(--cete-accent-soft);
}
@media (max-width: 640px) {
  .cete_tasks_panel { padding: 12px; }
  .cete_task_select,
  .cete_task_create .cete_btn_primary { width: 100%; }
}
.cete_task_filters {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cete_filter_pill {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--cete-line);
  background: transparent;
  color: var(--cete-fg-3);
  font-size: 12px;
  cursor: pointer;
}
.cete_filter_pill[data-active='true'] {
  background: var(--cete-accent-soft);
  border-color: var(--cete-accent-ring);
  color: var(--cete-accent);
  font-weight: 500;
}
.cete_tasks_list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-right: 2px;
}
.cete_tasks_empty {
  padding: 32px 16px;
  text-align: center;
  color: var(--cete-fg-4);
  font-size: 13px;
}
.cete_inbox_card,
.cete_task_card {
  border: 1px solid var(--cete-line);
  border-radius: 12px;
  background: var(--cete-surface-2);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cete_inbox_card[data-unread='true'] {
  border-color: var(--cete-accent-ring);
  background: color-mix(in srgb, var(--cete-accent) 5%, var(--cete-surface-2));
}
.cete_inbox_card_head,
.cete_task_card_head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.cete_inbox_card_meta,
.cete_task_card_meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.cete_inbox_card_actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.cete_inbox_dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--cete-accent);
  flex-shrink: 0;
}
.cete_inbox_title {
  font-size: 13px;
  color: var(--cete-fg);
}
.cete_inbox_time {
  font-size: 11.5px;
  color: var(--cete-fg-4);
}
.cete_inbox_body,
.cete_task_result {
  font-size: 13px;
  color: var(--cete-fg-2);
  padding-top: 4px;
  border-top: 1px solid var(--cete-line);
}
.cete_task_status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 500;
  background: var(--cete-surface);
  border: 1px solid var(--cete-line-strong);
}
.cete_task_status[data-status='running'],
.cete_task_status[data-status='pending'] {
  color: var(--cete-accent);
  border-color: var(--cete-accent-ring);
}
.cete_task_status[data-status='completed'] {
  color: var(--cete-done, #2b8a3e);
  border-color: color-mix(in srgb, var(--cete-done, #2b8a3e) 40%, var(--cete-line));
}
.cete_task_status[data-status='failed'] {
  color: #e03131;
  border-color: color-mix(in srgb, #e03131 40%, var(--cete-line));
}
.cete_task_mode {
  font-size: 11px;
  color: var(--cete-fg-4);
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--cete-surface);
}
.cete_task_who {
  font-size: 12px;
  color: var(--cete-fg-2);
  font-weight: 500;
}
.cete_task_arrow {
  color: var(--cete-fg-4);
  font-size: 11.5px;
}
.cete_task_obj {
  font-size: 13px;
  color: var(--cete-fg);
  line-height: 1.5;
}
.cete_consult_list {
  max-height: 46%;
  overflow-y: auto;
  padding: 10px 16px;
}
.cete_consult {
  max-width: var(--cete-content-width);
  margin: 0 auto;
  border: 1px solid var(--cete-line-strong);
  border-radius: 16px;
  background: var(--cete-surface);
  box-shadow: 0 2px 6px rgba(0,0,0,.04);
  padding: 12px 16px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--cete-fg-2);
  overflow-wrap: anywhere;
  container-type: inline-size;
}
.cete_consult + .cete_consult { margin-top: 8px; }
.cete_consult_head, .cete_consult_actions, .cete_consult_footer, .cete_consult_now {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cete_consult_head strong { color: var(--cete-fg); font-size: 14px; font-weight: 600; }
.cete_consult_time { color: var(--cete-fg-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.cete_consult_goal { margin: 7px 0 11px; font-size: 13px; white-space: pre-wrap; }
.cete_consult_goal[data-expanded='false'], .cete_consult_now > span:last-child {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.cete_consult_now { min-width: 0; color: var(--cete-fg-3); margin-left: 4px; }
.cete_consult .cete_spinner { flex: none; color: var(--cete-accent); }
.cete_consult button:where([type='button']) {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--cete-line-strong);
  border-radius: 9px;
  color: var(--cete-fg);
  background: var(--cete-surface-2);
  box-shadow: 0 1px 2px rgba(0,0,0,.035);
  font: inherit;
  font-weight: 500;
  cursor: pointer;
  transition: background .15s, transform .12s;
}
.cete_consult button:where([type='button']):focus-visible { outline: 2px solid var(--cete-accent); outline-offset: 2px; }
.cete_consult button:where([type='button']):hover:not(:disabled) { background: color-mix(in srgb, var(--cete-fg) 9%, var(--cete-surface)); }
.cete_consult button:where([type='button']):active:not(:disabled) { transform: scale(.97); }
.cete_consult button:where([type='button']):disabled { opacity: .5; cursor: default; }
.cete_consult_head button, .cete_consult_actions button:last-child, .cete_consult_footer button:first-of-type { margin-left: auto; }
.cete_consult_actions button[aria-expanded] { margin-left: 0; padding-left: 7px; }
.cete_consult_actions button[aria-expanded='true'] { background: var(--cete-active); box-shadow: none; }
.cete_consult_detail { margin-top: 10px; padding: 2px 2px 0; }
.cete_consult_step {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  align-items: center;
  gap: 9px;
  padding: 4px 0;
  font-size: 13px;
}
.cete_consult_step > span:first-child {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
}
.cete_consult_step[data-status='done'] > span:first-child {
  color: var(--cete-ok);
  background: color-mix(in srgb, var(--cete-ok) 13%, transparent);
}
.cete_consult_step[data-status='error'] { color: var(--cete-err); }
.cete_consult_step[data-status='running'] { color: var(--cete-fg); }
.cete_consult_step code {
  display: inline-block;
  margin-left: 8px;
  vertical-align: middle;
  font: 11px var(--cete-mono);
  color: var(--cete-fg-3);
  background: var(--cete-subtle);
  border-radius: 5px;
  padding: 2px 6px;
  max-width: 100%;
}
.cete_consult_preview {
  margin-top: 8px;
  padding-left: 10px;
  border-left: 2px solid var(--cete-line-strong);
  white-space: pre-wrap;
}
.cete_consult_preview span { color: var(--cete-fg-3); margin-right: 10px; }
.cete_consult form {
  margin-top: 12px;
  background: var(--cete-surface-2);
  border: 1px solid var(--cete-line-strong);
  border-radius: 12px;
  padding: 9px 10px 8px;
}
.cete_consult form:focus-within { border-color: var(--cete-accent-ring); }
.cete_consult textarea {
  display: block;
  width: 100%;
  field-sizing: content;
  min-height: 26px;
  max-height: 90px;
  resize: none;
  border: 0;
  outline: 0;
  background: transparent;
  padding: 1px 2px;
  color: var(--cete-fg);
  font: inherit;
  font-size: 13px;
}
.cete_consult_footer { margin-top: 6px; color: var(--cete-fg-3); }
.cete_consult_footer button[type='button'] { background: var(--cete-surface); }
.cete_consult_footer .cete_spinner { color: inherit; }
.cete_consult [role='status'] { margin-top: 8px; }
@container (max-width: 420px) {
  .cete_consult_time { font-size: 11px; }
  .cete_consult_head { gap: 5px; flex-wrap: wrap; }
  .cete_consult_actions { flex-wrap: wrap; }
  .cete_consult_now { order: 1; width: 100%; }
  .cete_consult_footer { flex-wrap: wrap; }
  .cete_consult_footer > span { font-size: 11px; }
  .cete_consult button { min-height: 32px; }
}
.cete_bg_tasks_bar {
  margin-bottom: 8px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface-2, rgba(127, 127, 127, 0.06));
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cete_bg_tasks_head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--cete-fg-2);
}
.cete_bg_tasks_title {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  text-align: left;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.cete_bg_tasks_list {
  display: flex;
  flex-direction: column;
  max-height: min(24vh, 220px);
  overflow-y: auto;
  gap: 4px;
}
.cete_bg_task_chip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: var(--cete-r-sm);
  font-size: 12px;
  background: var(--cete-surface);
  color: var(--cete-fg);
  overflow-wrap: anywhere;
}
.cete_bg_objective, .cete_bg_task_chip strong {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 30%;
}
.cete_bg_objective { flex: 1; min-width: 48px; max-width: none; }
.cete_task_status[data-status="paused"] { opacity: 0.8; }
.cete_bg_task_next {
  color: var(--cete-fg-3);
  font-size: 11.5px;
}
.cete_bg_task_steer {
  border: none;
  background: transparent;
  color: var(--cete-accent, #2563eb);
  cursor: pointer;
  padding: 0 3px;
  font-size: 11.5px;
  font-weight: 500;
}
.cete_bg_task_steer:hover {
  text-decoration: underline;
}
.cete_bg_steer_form {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cete_bg_steer_input {
  flex: 1;
  min-width: 0;
  padding: 5px 8px;
  border-radius: 6px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface, transparent);
  color: var(--cete-fg);
  font-size: 12px;
}
.cete_bg_task_cancel {
  border: none;
  background: transparent;
  color: var(--cete-fg-3);
  cursor: pointer;
  padding: 0 2px;
  font-size: 13px;
  line-height: 1;
}
.cete_bg_task_cancel:hover {
  color: var(--cete-danger, #dc2626);
}
`

export function ensureCeteStyles(): void {
  if (typeof document === 'undefined') return
  const existing = document.querySelector<HTMLStyleElement>(`style[data-plugin-css=${JSON.stringify(STYLE_CSS_ID)}]`)
  if (existing) {
    // Refresh after a plugin hot-reload so stale rules never linger.
    if (existing.textContent !== CETE_CSS) existing.textContent = CETE_CSS
    return
  }
  const el = document.createElement('style')
  el.dataset.plugin = STYLE_PLUGIN_ID
  el.dataset.pluginCss = STYLE_CSS_ID
  el.textContent = CETE_CSS
  document.head.appendChild(el)
}
