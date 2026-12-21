export const configStyles = `
/* ── Plugin Config Surface (plugins.bundle.config) ──────────────────────────── */
.cete_preview_actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.cete_preview_image {
  display: block;
  width: 100%;
  height: auto;
  margin: 0 auto;
  border-radius: 14px;
  box-shadow: 0 0 0 1px var(--dsw-alias-border-l2, #8884);
}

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

.cete_cfg_card .cete_badge {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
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
`
