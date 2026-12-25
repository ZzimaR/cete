export const inboxBadgeStyles = `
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
  color: var(--cete-on-accent);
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
`
