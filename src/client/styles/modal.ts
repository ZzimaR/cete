export const modalStyles = `
/* ── Modal ──────────────────────────────────────────────────────────────────── */
/* DSH can reserve another panel beside Cete. Fixed overlays belong to our shell. */
.cete_shell { contain: layout; }
.cete_shell .cete_backdrop { padding: clamp(8px, 2vw, 24px); }
/* The backdrop now holds only the enlarged picture. Windows use the dialog element, see Dialog.tsx. */
.cete_shell .cete_backdrop > .cete_lightbox_img { max-width: 100%; max-height: 100%; }
.cete_backdrop {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.36));
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  animation: cete_fade var(--cete-fast) ease-out both;
  color: var(--dsw-alias-label-primary, #0f1115);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
}
@keyframes cete_fade { from { opacity: 0; } to { opacity: 1; } }
.cete_lightbox_img {
  max-width: 92vw;
  max-height: 88vh;
  border-radius: 10px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.4);
}

.cete_modal {
  width: min(640px, calc(100vw - 32px));
  max-width: calc(100vw - 32px);
  max-height: calc(100vh - 48px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  margin: auto;
  padding: 0;
  height: fit-content;
  color: var(--cete-fg);
  animation: cete_pop var(--cete-move) cubic-bezier(0.2, 0.9, 0.3, 1.2) both;
}
.cete_modal:not([open]) { display: none; }
/* A form fills its window like the parts it holds. */
.cete_modal > form:not(.cete_modal_body) { display: contents; }
/* Every dialog has the same surface and the same dimmed page behind it. */
.cete_modal {
  border-radius: 16px;
  border: 1px solid var(--cete-line);
  background: var(--cete-surface);
  box-shadow: 0 24px 64px -18px #0000005c;
}
.cete_modal::backdrop { background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.36)); animation: cete_fade var(--cete-fast) ease-out both; }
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
  font-size: 13px;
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
  border-radius: 10px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease, scale var(--cete-fast) ease;
}
.cete_segment_opt:hover:not(:disabled) { color: var(--cete-fg); }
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
  border-radius: 10px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  transition: background var(--cete-fast) ease, color var(--cete-fast) ease;
}
@media (hover: hover) {
  .cete_av_pick:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)); color: var(--dsw-alias-label-primary, inherit); }
}
.cete_av_pick[data-active='true'] {
  color: var(--cete-accent);
  font-weight: 600;
  background: var(--cete-accent-soft);
}
.cete_av_pick > svg {
  position: absolute;
  top: 4px;
  right: max(3px, calc(50% - 25px));
  width: 16px;
  height: 16px;
  padding: 2px;
  border-radius: 50%;
  background: var(--cete-accent);
  color: var(--cete-on-accent);
}

.cete_av_upload { display: grid; place-items: center; width: 38px; height: 38px; border: 1px dashed var(--cete-line-strong); border-radius: 50%; corner-shape: round; }
.cete_photo_dialog { width: min(340px, 100%); }
.cete_photo_dialog .cete_modal_body { align-items: center; }
.cete_photo_stage {
  position: relative; width: 240px; height: 240px; overflow: hidden; border-radius: 10px; background: var(--cete-subtle);
  cursor: grab; touch-action: none; user-select: none;
}
.cete_photo_stage:active { cursor: grabbing; }
.cete_photo_stage:focus-visible { outline: 2px solid var(--cete-accent-ring); outline-offset: 2px; }
.cete_photo_stage > img { position: absolute; top: 50%; left: 50%; max-width: none; opacity: 0; pointer-events: none; }
.cete_photo_stage[data-ready] > img { opacity: 1; transition: opacity var(--cete-move) ease; }
/* The part outside the round frame stays visible, but dimmed. */
.cete_photo_stage::after {
  content: ''; position: absolute; inset: 0; border-radius: 50%; corner-shape: round; pointer-events: none;
  box-shadow: 0 0 0 200px color-mix(in srgb, var(--cete-surface) 62%, transparent), inset 0 0 0 1.5px #ffffffb3;
}
.cete_photo_zoom { display: flex; align-items: center; gap: 10px; width: 240px; color: var(--cete-fg-3); }
.cete_photo_zoom > input { flex: 1; min-width: 0; accent-color: var(--cete-accent); }
.cete_photo_foot > :first-child { margin-inline: -10px auto; }
.cete_photo_error { margin: 0; padding: 28px 0; font-size: 13px; line-height: 1.6; color: var(--cete-fg-2); }

.cete_swatch_row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding-block: 5px; }
.cete_swatch {
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 6px;
  border: none;
  cursor: pointer;
  box-shadow: inset 0 0 0 1px var(--cete-line-strong);
  transition: box-shadow var(--cete-fast) ease;
}
.cete_swatch[data-active='true'] {
  box-shadow: 0 0 0 2px var(--cete-surface), 0 0 0 4px var(--cete-accent);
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
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  min-width: 0;
  transition: background var(--cete-fast) ease, border-color var(--cete-fast) ease;
}
.cete_member_pick > span:nth-child(2) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cete_member_pick[data-active='true'] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 55%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 8%, transparent);
}
.cete_check {
  width: 16px;
  height: 16px;
  border-radius: 6px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 11px;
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
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.1));
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #fff) 2%, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--cete-fast) ease, background var(--cete-fast) ease, transform var(--cete-fast) ease;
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
  font-size: 12px;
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
  color: var(--cete-on-accent, #fff);
  border: 1.5px solid var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.24));
  transition: background var(--cete-fast) ease, border-color var(--cete-fast) ease;
}
.cete_role_card[data-active='true'] .cete_role_card_check {
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  border-color: transparent;
}
.cete_member_pick[data-active='true'] .cete_check { color: var(--cete-on-accent); background: var(--dsw-alias-state-business-primary, #4d6bfe); box-shadow: none; }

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
.cete_details > summary svg { transition: transform var(--cete-fast) ease; }
.cete_details[open] > summary svg { transform: rotate(90deg); }
.cete_details_body { margin-top: 12px; display: flex; flex-direction: column; gap: 14px; }
`
