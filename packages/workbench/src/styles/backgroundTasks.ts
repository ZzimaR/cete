export const backgroundTasksStyles = `
.cete_questions {
  overflow-y: auto;
  max-height: min(30vh, 280px);
}
.cete_question {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  padding: 10px;
  border-radius: 10px;
  background: var(--cete-surface);
  border: 1px solid var(--cete-line);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.cete_question + .cete_question { margin-top: 6px; }
.cete_question_meta, .cete_question_options, .cete_question_reply { display: flex; align-items: center; gap: 6px; }
.cete_question_meta strong { color: var(--cete-accent); white-space: nowrap; }
.cete_question_meta > span:last-child { color: var(--cete-fg-3); white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.cete_question_text { white-space: pre-wrap; line-height: 1.5; }
.cete_question_options { flex-wrap: wrap; }
.cete_question_options .cete_btn { white-space: normal; height: auto; max-width: 100%; padding-block: 6px; overflow-wrap: anywhere; }
.cete_question_policy {
  display: flex; align-items: flex-start; gap: 7px; color: var(--cete-fg-2);
  cursor: pointer; line-height: 1.55; font-size: 12px;
}
.cete_question_policy input { margin: 3px 0 0; accent-color: var(--cete-accent); flex-shrink: 0; }
.cete_question_policy small { display: block; font-size: 12px; color: var(--cete-fg-3); }
.cete_question_reply input {
  flex: 1; min-width: 0; font: inherit; color: inherit;
  background: transparent; padding: 7px; border: 1px solid var(--cete-line); border-radius: 10px;
}
.cete_question [role=alert] { color: var(--cete-err); }
.cete_bg_tasks_bar {
  margin-bottom: 6px;
  padding-inline: 4px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cete_bg_tasks_head {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--cete-fg-2);
  font-variant-numeric: tabular-nums;
}
.cete_bg_tasks_head > .cete_text_action { display: inline-flex; align-items: center; gap: 6px; margin: 0; flex: none; }
.cete_bg_tasks_head > .cete_spinner, .cete_bg_tasks_title .cete_spinner { color: var(--cete-brand); }
.cete_bg_tasks_head > .cete_spinner { margin-right: 4px; }
.cete_bg_tasks_head > .cete_icon_btn { color: var(--cete-fg-3); }
.cete_bg_command {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cete_bg_tasks_title {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  margin-right: auto;
  min-width: 0;
  background: transparent;
  border: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  text-align: left;
}
.cete_bg_tasks_title:hover { color: var(--cete-fg); background: var(--cete-hover); }
.cete_bg_tasks_title > svg { flex: none; color: var(--cete-fg-3); }
.cete_bg_tasks_title > span:not(.cete_spinner) {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.cete_bg_tasks_list {
  display: flex;
  flex-direction: column;
  max-height: min(24vh, 220px);
  overflow-y: auto;
  gap: 0;
  border-block: 1px solid var(--cete-line);
}
.cete_bg_task_chip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 4px;
  font-size: 12px;
  color: var(--cete-fg-2);
  overflow-wrap: anywhere;
}
.cete_bg_task_chip + .cete_bg_task_chip { border-top: 1px solid var(--cete-line); }
.cete_bg_objective, .cete_bg_task_chip strong {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 30%;
}
.cete_bg_objective { flex: 1; min-width: 48px; max-width: none; }

.cete_bg_task_next {
  color: var(--cete-fg-3);
  font-size: 12px;
}
.cete_composer_wrap:has(.cete_bg_steer_form) > :is(.cete_composer, .cete_compose_scope) { display: none; }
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
  border-radius: 10px;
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
  font-size: 14px;
}
.cete_bg_steer_input:focus { outline: none; }
.cete_bg_steer_form:focus-within { box-shadow: 0 0 0 3px var(--cete-accent-soft); }
.cete_bg_steer_form { justify-content: flex-end; }
.cete_bg_tasks_bar:has(.cete_bg_steer_form) { padding: 0; }
.cete_bg_steer_form > small { flex-basis: 100%; font-size: 13px; color: var(--cete-fg-2); }
.cete_bg_steer_form [role="alert"] { flex-basis: 100%; font-size: 13px; color: var(--cete-err); }
@media (max-width: 767px) {
  .cete_bg_steer_input { flex-basis: 100%; font-size: 16px; }
  .cete_shell :is(.cete_send, .cete_tools_toggle, .cete_bg_steer_form > button, .cete_bg_task_chip > button:not(.cete_md_bot_chip)) {
    min-height: 44px;
    min-width: 44px;
  }
}
`
