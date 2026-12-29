export const utilityStyles = `
.cete_utility_actions { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
.cete_import_list { overflow-y: auto; max-height: 38vh; flex-shrink: 0; }
.cete_modal.cete_sessions_browser .cete_modal_body .cete_import_list label { display: flex; align-items: center; gap: 12px; cursor: pointer; padding: 10px; border-radius: 10px; }
.cete_import_list label:hover { background: var(--cete-hover); }
.cete_import_list label:has(:checked) { background: var(--cete-active); }
.cete_import_list input { width: 16px; height: 16px; flex: none; accent-color: var(--cete-accent); }
.cete_import_list span { min-width: 0; overflow-wrap: anywhere; }
.cete_import_list small { display: block; color: var(--cete-fg-3); margin-top: 4px; }
.cete_order_row { display: flex; align-items: center; gap: 6px; }
.cete_order_row .cete_set_row { flex: 1; min-width: 0; }
.cete_order_row + .cete_order_row { border-top: 1px solid var(--cete-line); }
.cete_guide > :is(.cete_guide_grid, .cete_guide_keys, .cete_utility_actions, .cete_notice, .cete_input, .cete_handbook) { margin-top: 20px; }
.cete_handbook { font-size: 14px; line-height: 1.75; overflow-wrap: anywhere; }
.cete_handbook pre, .cete_handbook table { overflow: auto; display: block; }
.cete_handbook a { color: var(--cete-accent); }
.cete_modal.cete_capture { width: min(920px, 96vw); }
.cete_capture .cete_modal_body { align-items: center; gap: 12px; }
.cete_crop { position: relative; touch-action: none; user-select: none; cursor: crosshair; overflow: hidden; max-width: 100%; }
.cete_crop img { display: block; max-height: 58vh; max-width: 100%; pointer-events: none; }
.cete_crop i { position: absolute; outline: 2px solid var(--cete-accent); box-shadow: 0 0 0 100vmax var(--cete-scrim); pointer-events: none; }
`
