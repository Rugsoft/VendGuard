/**
 * VendGuard - Shared preventive maintenance label helpers (utils/PreventiveLabels.js)
 *
 * Single source of truth in the browser for the Spanish labels and badge colours of the
 * preventive maintenance module (Módulo 05): order status, order type, inspection verdict,
 * checklist item status, machine sanitary status, validity traffic light and certificate
 * status.
 *
 * The coordinator orders tray and the preventive order detail modal both consume these
 * maps, so a label can never diverge between the table row and the ficha. The detail
 * contract already publishes server-computed `*_label` fields (API-First, Dualismo
 * Lingüístico); the helpers here are the localised fallbacks for the rows that only carry
 * the technical code, plus the visual palette of the design system.
 *
 * Dogma Vanilla: native ESM, pure functions, frozen data, no dependencies.
 */

/** Order lifecycle statuses, mirroring the `preventive_orders.status` enum (English keys). */
export const PREVENTIVE_ORDER_STATUSES = Object.freeze({
  PENDING_ASSIGNMENT: 'PENDING_ASSIGNMENT',
  SCHEDULED: 'SCHEDULED',
  IN_INSPECTION: 'IN_INSPECTION',
  COMPLETED: 'COMPLETED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED'
});

/** Inspection verdicts, mirroring `preventive_orders.result` (RF-PREV-04). */
export const PREVENTIVE_RESULTS = Object.freeze({
  CONFORME: 'CONFORME',
  CONFORME_CON_OBSERVACIONES: 'CONFORME_CON_OBSERVACIONES',
  NO_CONFORME: 'NO_CONFORME',
  NO_EVALUABLE_POR_CAUSA_EXTERNA: 'NO_EVALUABLE_POR_CAUSA_EXTERNA'
});

/** Checklist item statuses, mirroring `preventive_order_items.status` (RF-PREV-03). */
export const PREVENTIVE_ITEM_STATUSES = Object.freeze({
  PASS: 'PASS',
  WARN: 'WARN',
  FAIL: 'FAIL',
  NOT_APPLICABLE: 'NOT_APPLICABLE'
});

/** Sanitary traffic light of the machine, mirroring `machines.sanitary_status` (EARS 6.1). */
export const MACHINE_SANITARY_STATUSES = Object.freeze({
  OK: 'OK',
  ATTENTION_REQUIRED: 'ATTENTION_REQUIRED',
  EXPIRED: 'EXPIRED',
  QUARANTINE: 'QUARANTINE',
  SEASONAL_PAUSE: 'SEASONAL_PAUSE'
});

const STATUS_BADGES = Object.freeze({
  PENDING_ASSIGNMENT: { label: 'Pendiente Asignación', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', icon: '⏳', vgIcon: 'clock' },
  SCHEDULED: { label: 'Programada', bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', icon: '📅', vgIcon: 'calendar' },
  IN_INSPECTION: { label: 'En Inspección', bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', icon: '🔍', vgIcon: 'search' },
  COMPLETED: { label: 'Completada', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', icon: '✅', vgIcon: 'check-circle' },
  EXPIRED: { label: 'Vencida', bg: 'var(--color-error-bg)', color: 'var(--color-error-text)', icon: '🔴', vgIcon: 'alert-triangle' },
  CANCELLED: { label: 'Cancelada', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', icon: '✕', vgIcon: 'x' }
});

const RESULT_BADGES = Object.freeze({
  CONFORME: { label: 'Conforme', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', vgIcon: 'check-circle' },
  CONFORME_CON_OBSERVACIONES: { label: 'Con Obs.', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', vgIcon: 'alert-triangle' },
  NO_CONFORME: { label: 'No Conforme', bg: 'var(--color-error-bg)', color: 'var(--color-error-text)', vgIcon: 'ban' },
  NO_EVALUABLE_POR_CAUSA_EXTERNA: { label: 'No Evaluable', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', vgIcon: 'info' }
});

const ORDER_TYPE_LABELS = Object.freeze({
  ROUTINE: 'Ordinaria',
  REINSPECTION: 'Reinspección',
  MANUAL_EXTRA: 'Extraordinaria',
  USAGE_WEAR: 'Desgaste por uso'
});

const ITEM_STATUS_BADGES = Object.freeze({
  PASS: { label: 'Conforme', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', icon: '✅', vgIcon: 'check-circle' },
  WARN: { label: 'Con observaciones', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', icon: '⚠️', vgIcon: 'alert-triangle' },
  FAIL: { label: 'No conforme', bg: 'var(--color-error-bg)', color: 'var(--color-error-text)', icon: '⛔', vgIcon: 'ban' },
  NOT_APPLICABLE: { label: 'No aplicable', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', icon: '—', vgIcon: null }
});

const SANITARY_STATUS_BADGES = Object.freeze({
  OK: { label: 'Operativa y vigente', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', icon: '🟢', vgIcon: 'check-circle' },
  ATTENTION_REQUIRED: { label: 'Requiere atención', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', icon: '🟡', vgIcon: 'alert-triangle' },
  EXPIRED: { label: 'Inspección vencida', bg: 'var(--color-error-bg)', color: 'var(--color-error-text)', icon: '🔴', vgIcon: 'alert-triangle' },
  QUARANTINE: { label: 'Cuarentena sanitaria', bg: 'var(--color-error-bg)', color: 'var(--color-error)', icon: '🚫', vgIcon: 'ban' },
  SEASONAL_PAUSE: { label: 'Pausa estacional', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', icon: '🌙', vgIcon: 'pause-circle' }
});

/** Etapas de desgaste, espejo de `WearAlertStage` (Módulo 40, D4). */
const WEAR_STAGE_BADGES = Object.freeze({
  OK: { label: 'Sin alerta', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', icon: '✅', vgIcon: 'check-circle' },
  WARNING_90: { label: 'Aviso al 90 %', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', icon: '🟡', vgIcon: 'alert-triangle' },
  CRITICAL_100: { label: 'Crítico al 100 %', bg: 'var(--color-error-bg)', color: 'var(--color-error-text)', icon: '🔴', vgIcon: 'alert-triangle' },
  CALENDAR_DUE: { label: 'Vencimiento por calendario', bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', icon: '📅', vgIcon: 'calendar' },
  DEFERRED_WAIT_100: { label: 'Diferido hasta el 100 %', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', icon: '⏳', vgIcon: 'clock' },
  DEFERRED_MANUAL_ONLY: { label: 'Diferido a gestión manual', bg: 'var(--color-error-bg)', color: 'var(--color-error)', icon: '🛑', vgIcon: 'ban' },
  NO_CYCLE_SOURCE: { label: 'Sin fuente de ciclos', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', icon: '❓', vgIcon: 'info' }
});

/** Dictámenes de los ítems `USAGE_WEAR`, espejo de `UsageWearItemOutcome`. */
const WEAR_ITEM_OUTCOME_BADGES = Object.freeze({
  PENDING: { label: 'Pendiente', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', icon: '⏳', vgIcon: 'clock' },
  SERVICED_OR_REPLACED: { label: 'Intervenido o sustituido', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', icon: '✅', vgIcon: 'check-circle' },
  DEFERRED: { label: 'Diferido', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', icon: '🕒', vgIcon: 'clock' },
  RESOLVED_EXTERNALLY: { label: 'Resuelto externamente', bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', icon: '📊', vgIcon: 'bar-chart' }
});

/** Puertas de entrada de una lectura, espejo de `UsageReadingSource`. */
const USAGE_READING_SOURCE_BADGES = Object.freeze({
  DEX_AUDIT: { label: 'Volcado .dex', bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', icon: '📄', vgIcon: 'file-text' },
  MANUAL_RESTOCKER: { label: 'Lectura manual del Reponedor', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', icon: '📦', vgIcon: 'package' },
  MANUAL_TECHNICIAN: { label: 'Lectura manual del Técnico', bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', icon: '🔧', vgIcon: 'wrench' },
  MANUAL_COORDINATOR: { label: 'Lectura manual de Coordinación', bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', icon: '📊', vgIcon: 'bar-chart' },
  RESTOCK_ESTIMATED: { label: 'Estimación por reposición M34', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', icon: '🧮', vgIcon: 'bar-chart' }
});

/** Origen del último reseteo, espejo de `WearResetSource`. */
const WEAR_RESET_SOURCE_BADGES = Object.freeze({
  USAGE_WEAR_ORDER: { label: 'Cierre de orden USAGE_WEAR', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', icon: '🛠️', vgIcon: 'wrench' },
  COORDINATOR_MANUAL_RESET: { label: 'Reseteo manual de Coordinación', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', icon: '📊', vgIcon: 'bar-chart' },
  INITIAL_BASELINE: { label: 'Línea base inicial', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', icon: '🏁', vgIcon: 'check-circle' }
});

const VALIDITY_BADGES = Object.freeze({
  VIGENTE: { label: 'Vigente', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', icon: '🟢', vgIcon: 'check-circle' },
  PROXIMA_A_VENCER: { label: 'Próxima a vencer', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', icon: '🟡', vgIcon: 'alert-triangle' },
  VENCIDA: { label: 'Vencida', bg: 'var(--color-error-bg)', color: 'var(--color-error-text)', icon: '🔴', vgIcon: 'alert-triangle' },
  CUARENTENA: { label: 'Cuarentena sanitaria', bg: 'var(--color-error-bg)', color: 'var(--color-error)', icon: '🚫', vgIcon: 'ban' },
  PAUSA_ESTACIONAL: { label: 'Pausa estacional', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', icon: '🌙', vgIcon: 'pause-circle' },
  CERRADA: { label: 'Inspección cerrada', bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', icon: '🔒', vgIcon: 'lock' }
});

const CERTIFICATE_STATUS_BADGES = Object.freeze({
  VALID: { label: 'Vigente', bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', vgIcon: 'check-circle' },
  SUSPENDED: { label: 'Suspendido cautelarmente', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', vgIcon: 'alert-triangle' },
  REVOKED: { label: 'Revocado', bg: 'var(--color-error-bg)', color: 'var(--color-error-text)', vgIcon: 'ban' }
});

const FALLBACK_BADGE = Object.freeze({ label: 'Desconocido', bg: 'var(--color-neutral-bg)', color: 'var(--color-ink-muted)', icon: '•', vgIcon: null });

/**
 * Resolves a badge descriptor for any of the module maps, falling back to the code
 * itself so an unmapped value is still visible instead of disappearing from the UI.
 */
function resolveBadge(map, value) {
  if (value === null || value === undefined || value === '') {
    return { ...FALLBACK_BADGE, label: 'Sin definir' };
  }
  return map[value] || { ...FALLBACK_BADGE, label: String(value) };
}

/** Badge of an order status (tray row and detail header). */
export function getOrderStatusBadge(status) {
  return resolveBadge(STATUS_BADGES, status);
}

/** Badge of an inspection verdict. Returns `null` when the order has no verdict yet. */
export function getOrderResultBadge(result) {
  if (!result) {
    return null;
  }
  return resolveBadge(RESULT_BADGES, result);
}

/** Spanish label of the order type. */
export function getOrderTypeLabel(orderType) {
  if (!orderType) {
    return 'Ordinaria';
  }
  return ORDER_TYPE_LABELS[orderType] || String(orderType);
}

/** Badge of a checklist item status. */
export function getChecklistItemBadge(status) {
  return resolveBadge(ITEM_STATUS_BADGES, status);
}

/** Badge of the machine sanitary traffic light. */
export function getSanitaryStatusBadge(status) {
  return resolveBadge(SANITARY_STATUS_BADGES, status);
}

/** Badge of the derived sanitary validity traffic light of the order. */
export function getValidityBadge(state) {
  return resolveBadge(VALIDITY_BADGES, state);
}

/** Badge of a sanitary certificate status. */
export function getCertificateStatusBadge(status) {
  return resolveBadge(CERTIFICATE_STATUS_BADGES, status);
}

/** Badge of a wear alert stage (`WARNING_90`, `CRITICAL_100`...). */
export function getWearAlertStageBadge(stage) {
  return resolveBadge(WEAR_STAGE_BADGES, stage);
}

/** Badge of a `USAGE_WEAR` item outcome. */
export function getWearItemOutcomeBadge(outcome) {
  return resolveBadge(WEAR_ITEM_OUTCOME_BADGES, outcome);
}

/** Badge of the source that produced a usage reading. */
export function getUsageReadingSourceBadge(source) {
  return resolveBadge(USAGE_READING_SOURCE_BADGES, source);
}

/** Badge of the origin of the last wear reset. */
export function getWearResetSourceBadge(source) {
  return resolveBadge(WEAR_RESET_SOURCE_BADGES, source);
}

export default {
  PREVENTIVE_ORDER_STATUSES,
  PREVENTIVE_RESULTS,
  PREVENTIVE_ITEM_STATUSES,
  MACHINE_SANITARY_STATUSES,
  getOrderStatusBadge,
  getOrderResultBadge,
  getOrderTypeLabel,
  getChecklistItemBadge,
  getSanitaryStatusBadge,
  getValidityBadge,
  getCertificateStatusBadge,
  getWearAlertStageBadge,
  getWearItemOutcomeBadge,
  getUsageReadingSourceBadge,
  getWearResetSourceBadge
};
