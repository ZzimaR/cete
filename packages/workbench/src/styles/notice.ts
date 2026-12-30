/** Drawn by `components/ui/Notice.tsx`. */
export const noticeStyles = `
.cete_notice {
  --cete-tone: var(--cete-brand);
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px 10px;
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--cete-tone) 20%, var(--cete-line));
  border-radius: 10px;
  text-align: start;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.55;
  color: var(--cete-fg-2);
  background: color-mix(in srgb, var(--cete-tone) 4%, var(--cete-surface-raised));
  box-shadow: var(--cete-shadow-raised);
}
.cete_notice[data-tone=success] { --cete-tone: var(--cete-ok); }
.cete_notice[data-tone=warning] { --cete-tone: var(--cete-amber); }
.cete_notice[data-tone=error] { --cete-tone: var(--cete-err); }
.cete_notice_icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  margin-top: 1px;
  border-radius: 6px;
  color: var(--cete-tone);
  background: color-mix(in srgb, var(--cete-tone) 12%, transparent);
}
.cete_notice_text { flex: 1 1 180px; min-width: 0; padding-top: 1px; overflow-wrap: anywhere; }
.cete_notice_text strong { display: block; font-weight: 600; color: var(--cete-fg); }
.cete_notice_actions { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.cete_notice > .cete_icon_btn { flex: none; align-self: flex-start; width: 24px; height: 24px; color: var(--cete-fg-3); }
/* Notices about the whole conversation line up with its messages. */
.cete_notices { display: grid; gap: 8px; flex: none; box-sizing: border-box; width: min(var(--cete-content-width), calc(100% - 64px)); padding-inline: var(--cete-content-inset); margin: 10px auto 0; }
.cete_notices:empty { display: none; }
.cete_composer_wrap > .cete_notice { max-width: var(--cete-content-width); margin: 0 auto 10px; }
@media (prefers-reduced-motion: no-preference) {
  .cete_notice { animation: cete_notice_enter var(--cete-move) ease-out; }
  @keyframes cete_notice_enter { from { opacity: 0; translate: 0 -4px; } }
}
@media (pointer: coarse) {
  .cete_notice :is(.cete_btn, .cete_icon_btn) { min-height: 44px; }
  .cete_notice > .cete_icon_btn { width: 44px; }
}
`
