export const collaborationStyles = `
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
.cete_mode_pill:disabled { opacity: 0.85; cursor: not-allowed; }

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
  text-wrap: balance;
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
  background: color-mix(in srgb, var(--cete-accent) 5%, var(--cete-surface));
  border-bottom: 1px solid color-mix(in srgb, var(--cete-accent) 18%, var(--cete-line));
  font-size: 12px;
  animation: cete_fade 0.16s ease both;
  flex: none;
}
.cete_relay_ribbon[data-waiting=true] .cete_relay_pulse {
  background: var(--cete-fg-3);
  animation: none;
  box-shadow: none;
}
@media (prefers-reduced-motion: reduce) {
  .cete_relay_ribbon .cete_relay_pulse, .cete_relay_ribbon { animation: none; }
}
.cete_relay_chain {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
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
  overflow-wrap: anywhere;
  min-width: 0;
}
.cete_relay_phase {
  color: var(--cete-fg-3);
  font-size: 12px;
}
.cete_relay_sep {
  color: var(--cete-fg-4);
  flex: none;
}
.cete_relay_queue {
  display: inline-flex;
  flex-wrap: wrap;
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
  min-height: 28px;
  padding: 0 8px;
  border-radius: var(--cete-r-sm);
  border: 1px solid color-mix(in srgb, var(--cete-err) 30%, transparent);
  background: color-mix(in srgb, var(--cete-err) 10%, transparent);
  color: var(--cete-err);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.cete_relay_stop:disabled { cursor: wait; opacity: 0.7; }
@container conversation (max-width: 640px) {
  .cete_relay_ribbon { flex-wrap: wrap; gap: 4px; padding: 6px 12px; }
  .cete_relay_meta { margin-left: auto; }
  .cete_relay_active { flex-wrap: wrap; }
}

/* Inline handoff badges & mention pills */
.cete_turn[data-relay='true'] {
  padding-left: 12px;
  border-left: 2px solid color-mix(in srgb, var(--cete-accent) 28%, transparent);
}
.cete_handoff_pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 21px;
  max-width: 100%;
  padding: 4px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--cete-accent) 10%, transparent);
  color: var(--cete-accent);
  font-size: 10.5px;
  font-weight: 500;
  white-space: nowrap;
}
.cete_handoff_pill > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cete_handoff_pill > span:has(> .cete_md_bot_chip) {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  overflow: visible;
}
.cete_handoff_pill .cete_md_bot_chip { margin: 0; }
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
.cete_steps:has(> :only-child > .cete_dm_step:only-child) {
  border: 0;
  background: transparent;
}
.cete_dm_step > .cete_step_head {
  position: relative;
  isolation: isolate;
  height: auto;
  min-height: 38px;
  padding: 5px 10px;
  gap: 8px;
  border-radius: 8px;
}
.cete_dm_toggle { flex: none; font: inherit; color: inherit; padding: 0; border: none; background: none; cursor: pointer; }
.cete_dm_icon { display: inline-flex; color: var(--cete-fg-3); flex: none; }
.cete_dm_step[data-status='error'] .cete_dm_icon { color: var(--cete-err); }
.cete_dm_title {
  min-width: 0;
  font-weight: 500;
  font-size: 13px;
  color: var(--cete-fg-2);
  white-space: nowrap;
}
.cete_dm_title > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cete_step_body.cete_dm_body {
  padding: 6px 10px 10px;
  gap: 16px;
}
.cete_dm_turn {
  min-width: 0;
  font-size: 14px;
  line-height: 1.65;
  color: var(--cete-fg);
  overflow-wrap: anywhere;
}
.cete_dm_speaker {
  display: flex;
  align-items: center;
  font-weight: 600;
  margin-bottom: 4px;
}
.cete_dm_speaker > .cete_md_bot_chip {
  border: none;
  border-radius: 5px;
  background: transparent;
  padding: 0;
  margin: 0;
  font: inherit;
}
.cete_dm_speaker > .cete_md_bot_chip::before,
.cete_dm_speaker > .cete_md_bot_chip::after { display: none; }
.cete_dm_speaker .cete_md_bot_avatar { margin-inline-end: 8px; }
.cete_dm_speaker .cete_md_bot_name { max-width: none; }
.cete_dm_speaker:has(.cete_md_bot_avatar) + * { padding-inline-start: 30px; }
.cete_dm_quote { white-space: pre-wrap; overflow-wrap: anywhere; }
.cete_dm_reply > .cete_md > :last-child { margin-bottom: 0; }
.cete_dm_body > .cete_dm_sub { margin-top: 0; }
@media (max-width: 600px) {
  .cete_dm_step > .cete_step_head { padding-inline: 2px; gap: 6px; }
  .cete_step_body.cete_dm_body { padding: 6px 2px 4px; }
  .cete_dm_speaker:has(.cete_md_bot_avatar) + * { padding-inline-start: 0; }
  .cete_dm_speaker { margin-bottom: 6px; }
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
  max-width: calc(50% - 3px);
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
  min-width: 0;
  align-items: center;
  gap: 6px;
  padding: 6px 10px 6px 7px;
  border: none;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.cete_hero_member_btn > span:last-child { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cete_hero_member_card button:focus-visible { outline-offset: -2px; }
.cete_hero_dm_btn {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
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
`
