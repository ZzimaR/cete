export const collaborationStyles = `
/* ── Collaboration: Mode switcher, Roster popover, Relay ribbon & DM cards ──── */
.cete_member_count {
  font-variant-numeric: tabular-nums;
  color: var(--cete-fg-3);
}

.cete_roster_pop_row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 8px;
  border-radius: 10px;
  transition: background var(--cete-fast) ease;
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
  font-size: 13px;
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
.cete_studio_report { padding: 12px 0; line-height: 1.6; overflow-wrap: anywhere; }
.cete_studio_report > summary { font-weight: 600; font-size: 14px; cursor: pointer; }
.cete_studio_report[open] > summary { margin-bottom: 16px; }
.cete_studio_plan { list-style: none; margin: 0; padding: 0; }
.cete_studio_plan li { display: flex; gap: 12px; align-items: center; min-height: 44px; border-top: 1px solid var(--cete-line); color: var(--cete-fg-2); font-size: 14px; }
.cete_studio_plan li > span { width: 20px; text-align: center; font-variant-numeric: tabular-nums; }
.cete_studio_plan li[aria-current=step] { font-weight: 600; color: var(--cete-fg); }
.cete_studio_plan small { margin-inline-start: auto; font-size: 12px; font-weight: 400; text-align: end; }
.cete_studio_guidance {
  display: grid; gap: 6px; padding: 10px 16px; flex: none; font-size: 13px;
  color: var(--cete-fg-2); background: var(--cete-surface); border-bottom: 1px solid var(--cete-line);
}
.cete_studio_guidance textarea { resize: none; min-height: 0; max-height: 80px; }
.cete_studio_progress {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  padding: 8px 16px;
  border-bottom: 1px solid var(--cete-line);
  background: var(--cete-surface);
}
.cete_studio_subject {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
  gap: 4px 12px;
}
.cete_studio_subject > :is(strong, select) {
  flex: 1 1 180px;
  min-width: 0;
  max-width: 100%;
  font-size: 13px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.cete_studio_subject > span {
  color: var(--cete-fg-2);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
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
  animation: cete_fade var(--cete-fast) ease both;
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
@container conversation (max-width: 640px) {
  .cete_relay_ribbon { flex-wrap: wrap; gap: 4px; padding: 6px 12px; }
  .cete_relay_meta { margin-left: auto; }
  .cete_relay_active { flex-wrap: wrap; }
}

/* Inline handoff badges & mention pills */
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
  font-size: 11px;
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
  transition: transform var(--cete-fast) ease, filter var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_mention_pill:hover { filter: brightness(0.92); transform: translateY(-0.5px); }
}

/* Dedicated DM Tool Step & Incoming Teammate DM Card */
.cete_dm_step > .cete_step_head {
  position: relative;
  isolation: isolate;
  height: auto;
  min-height: 30px;
}
.cete_dm_toggle { flex: none; font: inherit; color: inherit; padding: 0; border: none; background: none; cursor: pointer; }
.cete_dm_title {
  min-width: 0;
  font-weight: 500;
  font-size: 13px;
  color: var(--cete-fg-2);
  white-space: nowrap;
}
.cete_dm_title > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.cete_step_body.cete_dm_body {
  padding: 6px 4px 10px 20px;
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
  border-radius: 6px;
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
  .cete_step_body.cete_dm_body { padding: 6px 0 4px; }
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
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--cete-done) 24%, var(--cete-line));
  background: color-mix(in srgb, var(--cete-done) 5%, var(--cete-surface));
  padding: 10px 13px;
}
.cete_dm_in_head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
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
  font-size: 11px;
  cursor: pointer;
}
@media (hover: hover) {
  .cete_dm_jump:hover { border-color: var(--cete-done); color: var(--cete-done); }
}
.cete_dm_in_text {
  font-size: 14px;
  line-height: 1.55;
  color: var(--cete-fg);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* Interactive hero member chips */
.cete_hero_member_card {
  display: inline-flex;
  max-width: min(260px, 100%);
  align-items: center;
  border-radius: 999px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  overflow: hidden;
  transition: border-color var(--cete-fast) ease, box-shadow var(--cete-fast) ease, transform var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_hero_member_card:hover {
    border-color: var(--cete-line-strong);
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.06);
    transform: translateY(-1px);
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
.cete_hero_member_role {
  display: inline-flex;
  align-items: center;
  color: var(--cete-ok);
  flex: none;
}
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
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_hero_dm_btn:hover {
    background: var(--cete-accent-soft);
    color: var(--cete-accent);
  }
}
`
