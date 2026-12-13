export const backgroundTasksStyles = `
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
.cete_composer_wrap:has(.cete_bg_steer_form) > .cete_composer { display: none; }
.cete_steer_recipient {
  flex: 0 0 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--cete-accent);
  font-size: 13px;
}
.cete_bg_steer_form {
  display: flex;
  flex-wrap: wrap;
  padding: 12px;
  background: var(--cete-surface);
  border: 1px solid var(--cete-accent-ring);
  border-radius: 12px;
  align-items: center;
  gap: 6px;
}
.cete_bg_steer_input {
  flex: 1 1 100%;
  min-width: 0;
  padding: 6px 0;
  border: none;
  background: transparent;
  color: var(--cete-fg);
  font: inherit;
  font-size: 15px;
}
.cete_bg_steer_input:focus { outline: none; }
.cete_bg_steer_form:focus-within { box-shadow: 0 0 0 3px var(--cete-accent-soft); }
.cete_bg_steer_form { justify-content: flex-end; }
.cete_bg_tasks_bar:has(.cete_bg_steer_form) { background: transparent; border: 0; padding: 0; }
.cete_bg_steer_form [role="alert"] { flex-basis: 100%; font-size: 13px; color: var(--cete-err); }
@media (max-width: 767px) {
  .cete_bg_steer_input { flex-basis: 100%; font-size: 16px; }
  .cete_shell :is(.cete_send, .cete_relay_stop, .cete_tools_toggle, .cete_bg_steer_form button, .cete_bg_task_chip button) {
    min-height: 44px;
    min-width: 44px;
  }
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
