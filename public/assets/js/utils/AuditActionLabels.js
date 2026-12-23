/**
 * VendGuard - Shared audit catalogue (utils/AuditActionLabels.js)
 *
 * Single source of truth in the browser for the Spanish label, badge tone and dropdown
 * group of every `audit_log.action` value the backend can write, plus the Spanish label of
 * every `audit_log.entity_type`.
 *
 * The coordinator's audit viewer (AuditLogViewer.js) consumes this module for both the row
 * badge and the filter options, so badge and filter can no longer diverge from each other
 * (they used to be two hand-kept lists). And tests/unit/AuditActionCatalogTest.php holds the
 * module to the vocabulary the backend really writes - the literals passed to
 * `AuditLogger::log*Event()` plus the values the seeders insert into `audit_log` - so a
 * phantom option, a filter that can never match a row, breaks the suite instead of silently
 * returning nothing (RF-05, EARS 5.3/5.5).
 *
 * Entries labelled "(registro de demo)" are written only by database/DemoMetricsSeeder.php:
 * the application still does not audit ticket creation, intervention start nor automatic
 * closing, and those seeded rows are labelled rather than hidden from the coordinator.
 *
 * Dogma Vanilla: native ESM, pure functions, frozen data, no dependencies.
 */

/** Dropdown groups of the action filter, in display order. */
export const AUDIT_ACTION_GROUPS = Object.freeze({
  ticket: 'Incidencias y Tickets',
  machine: 'Parque de Máquinas',
  location: 'Sedes Clientes',
  zone: 'Zonificación Operativa',
  user: 'Usuarios Internos',
  preventive: 'Mantenimiento Preventivo',
  sanitary: 'Sanidad Alimentaria',
  refund: 'Reintegros y Efectivo',
  spare_parts: 'Repuestos',
  guides: 'Guías de Diagnóstico',
  taxonomy: 'Taxonomía de Causas',
  restock: 'Órdenes de Carga',
  notification: 'Centro de Notificaciones'
});

/** Badge palette of the design system, keyed by semantic tone. */
const TONES = Object.freeze({
  neutral: { bg: 'var(--color-neutral-bg)', color: 'var(--color-slate)', border: 'var(--color-neutral-border)' },
  success: { bg: 'var(--color-success-bg)', color: 'var(--color-success-text)', border: 'var(--color-success-border)' },
  danger: { bg: 'var(--color-error-bg)', color: 'var(--color-error-text)', border: 'var(--color-error-border)' },
  warning: { bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', border: 'var(--color-warning-border)' },
  info: { bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', border: 'var(--color-info-border)' },
  primary: { bg: 'var(--color-primary-subtle)', color: 'var(--color-primary)', border: 'var(--color-primary)' },
  purple: { bg: 'var(--color-pastel-lavender-bg)', color: 'var(--color-pastel-lavender-text)', border: 'var(--color-pastel-lavender-border)' }
});

/** Canonical Spanish label of every `audit_log.entity_type`. */
export const AUDIT_ENTITY_LABELS = Object.freeze({
  TICKET: 'Avería / Ticket',
  MACHINE: 'Máquina Vending',
  LOCATION: 'Sede Cliente',
  USER: 'Usuario Interno',
  PREVENTIVE_ORDER: 'Orden Preventiva',
  SANITARY_CERTIFICATE: 'Certificado Sanitario',
  REFUND_REQUEST: 'Expediente de Reintegro',
  UNCLAIMED_CASH_FINDING: 'Efectivo No Reclamado',
  NOTIFICATION_OUTBOX: 'Notificación Saliente',
  NOTIFICATION_CHANNEL_SETTING: 'Canal de Notificaciones',
  // Entidades del Módulo 17 (Resolución QA 11): el catálogo no puede quedarse
  // corto respecto al enumerado `audit_entity_type` o el filtro del visor
  // perdería filas reales del historial territorial.
  OPERATIONAL_ZONE: 'Zona Operativa',
  TECHNICIAN_ZONE: 'Cuadrante Técnico',
  // Entidad del Módulo 18: el saldo de la furgoneta se audita con tipo propio, y
  // el visor necesita su etiqueta o el filtro perdería esas filas del historial.
  TECHNICIAN_VAN_STOCK: 'Stock de Furgoneta',
  // Entidad del Módulo 23: cada transición de la orden de carga se audita con
  // tipo propio, y el catálogo del visor debe cubrir el enumerado completo.
  VAN_RESTOCK_ORDER: 'Orden de Carga de Furgoneta',
  // Entidad del Módulo 25: el catálogo maestro y su exportación Pareto se
  // auditan con tipo propio para que el filtro del visor no pierda esas filas.
  ROOT_CAUSE_TAXONOMY: 'Taxonomía de Causas Raíz',
  // Entidad del Módulo 27: la bandeja de taller tiene espacio de identificadores
  // propio y el enumerado `audit_entity_type` ya la incluye; sin etiqueta el
  // filtro del visor perdería las filas del ciclo de reacondicionamiento.
  WORKSHOP_REPAIR_ITEM: 'Expediente de Taller',
  // Entidad del Módulo 28: el catálogo de guías rápidas se audita con tipo
  // propio y el visor necesita su etiqueta para no perder esas filas.
  MACHINE_TROUBLESHOOTING_GUIDE: 'Guía de Diagnóstico',
  // Entidad del Módulo 29: el alta del acta, la lectura del documento oficial
  // y el ajuste financiero se auditan bajo el tipo propio del registro APPCC.
  SANITARY_SPOILAGE_RECORD: 'Acta de Merma APPCC',
  // Entidad del Módulo 31: el cuadrante de carga se audita con tipo propio y el
  // filtro del visor necesita su etiqueta o perdería las filas del cuadrante.
  RESTOCKER_ZONE: 'Cuadrante de Carga',
  // Entidades del Módulo 32: el catálogo comercial y la matriz de carriles se
  // auditan con tipo propio; sin etiqueta, el filtro del visor perdería esas
  // filas del historial de planogramas y productos.
  VENDING_PRODUCT: 'Producto Comercial',
  MACHINE_PLANOGRAM: 'Planograma por Máquina',
  // Entidades del Módulo 33: el stock por lote de la furgoneta y el ciclo de
  // órdenes de carga se auditan con tipo propio; el filtro del visor debe
  // cubrir el enumerado completo para no perder esas filas.
  RESTOCKER_VAN_STOCK: 'Stock de Producto en Furgoneta',
  PRODUCT_LOADING_ORDER: 'Orden de Carga de Producto',
  // Entidad del Módulo 34: la visita in situ se audita con tipo propio y el
  // filtro del visor debe cubrir el enumerado completo (`Art. III.3`).
  MACHINE_RESTOCK_VISIT: 'Visita de Reposición In Situ',
  // Entidad del Módulo 35: la recaudación y su arqueo se auditan con tipo
  // propio y el filtro del visor debe cubrir el enumerado completo.
  MACHINE_CASH_COLLECTION: 'Recaudación de Efectivo',
  // Entidades del Módulo 37: la agenda periódica y la excepción diaria se
  // auditan con tipo propio y el filtro del visor debe cubrir el enumerado
  // completo (`Art. III.3`).
  MACHINE_RESTOCK_SCHEDULE: 'Agenda de Reposición Periódica',
  RESTOCK_ROUTE_DAILY_OVERRIDE: 'Excepción Diaria de Ruta',
  // Entidad del Módulo 39: el alta del volcado `.dex`, su vinculación y su
  // anulación se auditan con tipo propio; sin etiqueta el filtro del visor
  // perdería las filas del contrato inmutable (`Art. III.3`).
  MACHINE_DEX_AUDIT: 'Volcado EVA-DTS (.dex)',
  // Entidades del Módulo 40: la regla, la lectura y el estado de desgaste
  // tienen espacio de identificadores propio; sin etiqueta el filtro del visor
  // perdería esas filas del historial preventivo (`Art. III.3`).
  WEAR_COMPONENT_RULE: 'Regla de Desgaste por Componente',
  MACHINE_USAGE_READING: 'Lectura de Ciclos',
  MACHINE_COMPONENT_WEAR: 'Estado de Desgaste del Componente',
  // Entidades del Módulo 41: la campaña de retirada, su objetivo en máquina y
  // su objetivo en furgoneta u orden se auditan con tipo propio; sin etiqueta
  // el filtro del visor perdería esas filas sanitarias (`Art. III.3`).
  BATCH_RECALL_CAMPAIGN: 'Retirada Sanitaria de Lote',
  BATCH_RECALL_MACHINE_TARGET: 'Objetivo de Retirada en Máquina',
  BATCH_RECALL_VAN_TARGET: 'Objetivo de Retirada en Furgoneta'
});

/**
 * Every action the backend can persist into `audit_log`.
 * Kept to one entry per line: the drift guard parses this array.
 */
export const AUDIT_ACTION_CATALOG = Object.freeze([
  { code: 'INCIDENT_ASSIGNED', label: 'Asignación de Técnico', tone: 'purple', group: 'ticket' },
  { code: 'INCIDENT_REASSIGNED', label: 'Reasignación de Técnico', tone: 'purple', group: 'ticket' },
  { code: 'INCIDENT_ASSIGNMENT_SUGGESTION_OVERRIDDEN', label: 'Descarte de Sugerencia Sanitaria', tone: 'danger', group: 'ticket' },
  { code: 'INCIDENT_CANCELLED', label: 'Cancelación de Avería', tone: 'danger', group: 'ticket' },
  { code: 'INCIDENT_COMMENT_ADDED', label: 'Comentario en el Hilo', tone: 'info', group: 'ticket' },
  { code: 'REOPEN_TICKET', label: 'Reapertura de Ticket', tone: 'warning', group: 'ticket' },
  { code: 'INCIDENT_CREATED_OPPORTUNISTIC', label: 'Avería Oportunista In Situ Creada', tone: 'primary', group: 'ticket' },
  { code: 'INCIDENT_ASSUMED_OPPORTUNISTIC', label: 'Avería Oportunista In Situ Asumida', tone: 'primary', group: 'ticket' },
  { code: 'INCIDENT_TAKEOVER_OPPORTUNISTIC', label: 'Traspaso Oportunista In Situ', tone: 'warning', group: 'ticket' },
  { code: 'INCIDENT_REOPENED_IN_SITU', label: 'Reapertura In Situ en Garantía', tone: 'warning', group: 'ticket' },
  { code: 'INCIDENT_CHRONIC_REPLACED', label: 'Avería Crónica Sustituida por Sucesor Limpio', tone: 'danger', group: 'ticket' },
  { code: 'RESOLVE_INCIDENT', label: 'Resolución de Avería', tone: 'success', group: 'ticket' },
  { code: 'VIEW_SERVICE_SHEET', label: 'Consulta del Albarán de Servicio', tone: 'info', group: 'ticket' },
  { code: 'SUBMIT_SATISFACTION_SURVEY', label: 'Valoración de Satisfacción', tone: 'primary', group: 'ticket' },
  { code: 'SHIFT_HANDOVER_REASSIGNMENT', label: 'Traspaso de Avería por Relevo de Turno', tone: 'purple', group: 'ticket' },
  { code: 'SANITARY_SHIFT_CLOSE_FAILSAFE', label: 'Protocolo Sanitario Art. II en Cierre de Turno', tone: 'danger', group: 'ticket' },
  { code: 'PAUSE_PENDING_PARTS', label: 'Pausa por Repuestos', tone: 'warning', group: 'ticket' },
  { code: 'PREVENTIVE_TRIGGERED_INCIDENT', label: 'Aviso Abierto por Preventivo', tone: 'primary', group: 'ticket' },
  { code: 'URGENCY_ESCALATED_CRITICAL_BY_PREVENTIVE', label: 'Urgencia Elevada por Preventivo', tone: 'danger', group: 'ticket' },
  { code: 'TICKET_CREATED', label: 'Ticket Creado (registro de demo)', tone: 'neutral', group: 'ticket' },
  { code: 'INTERVENTION_STARTED', label: 'Inicio de Intervención (registro de demo)', tone: 'info', group: 'ticket' },
  { code: 'TICKET_RESOLVED', label: 'Ticket Resuelto (registro de demo)', tone: 'success', group: 'ticket' },
  { code: 'TICKET_AUTO_CLOSED', label: 'Cierre Automático (registro de demo)', tone: 'neutral', group: 'ticket' },
  { code: 'TECHNICIAN_ASSIGNED', label: 'Técnico Asignado (registro de demo)', tone: 'purple', group: 'ticket' },
  { code: 'MACHINE_CREATED', label: 'Alta de Máquina', tone: 'success', group: 'machine' },
  { code: 'MACHINE_UPDATED', label: 'Modificación de Máquina', tone: 'neutral', group: 'machine' },
  { code: 'MACHINE_TRANSFERRED', label: 'Traslado de Máquina', tone: 'info', group: 'machine' },
  { code: 'MACHINE_DEACTIVATED', label: 'Baja de Máquina', tone: 'danger', group: 'machine' },
  { code: 'MACHINE_REACTIVATED', label: 'Reactivación de Máquina', tone: 'success', group: 'machine' },
  { code: 'MACHINE_BLOCKED_NO_ACCESS', label: 'Máquina Bloqueada por Falta de Acceso', tone: 'danger', group: 'machine' },
  { code: 'MACHINE_UNBLOCKED_BY_ACCESS_CONFIRMATION', label: 'Máquina Desbloqueada por Confirmación de Acceso', tone: 'success', group: 'machine' },
  { code: 'MACHINE_UNBLOCKED_BY_ONSITE_RESOLUTION', label: 'Máquina Desbloqueada por Resolución In Situ', tone: 'success', group: 'machine' },
  { code: 'LOCATION_CREATED', label: 'Alta de Sede', tone: 'success', group: 'location' },
  { code: 'LOCATION_UPDATED', label: 'Modificación de Sede', tone: 'neutral', group: 'location' },
  { code: 'LOCATION_DEACTIVATED', label: 'Baja de Sede', tone: 'danger', group: 'location' },
  { code: 'LOCATION_REACTIVATED', label: 'Reactivación de Sede', tone: 'success', group: 'location' },
  { code: 'LOCATION_ACCESS_CODE_ISSUED', label: 'Emisión de Clave de Centro', tone: 'success', group: 'location' },
  { code: 'LOCATION_ACCESS_CODE_REISSUED', label: 'Reemisión de Clave de Centro', tone: 'warning', group: 'location' },
  { code: 'LOCATION_ZONE_REASSIGNED', label: 'Sede Recolocada por Traslado de Código Postal', tone: 'info', group: 'location' },
  { code: 'LOCATION_ZONE_MANUAL_OVERRIDE', label: 'Zona de Sede Forzada a Mano', tone: 'warning', group: 'location' },
  { code: 'VIEW_SITE_SLA_REPORT', label: 'Consulta del Informe Mensual de SLA', tone: 'info', group: 'location' },
  { code: 'ZONE_CREATED', label: 'Alta de Zona Operativa', tone: 'success', group: 'zone' },
  { code: 'ZONE_UPDATED', label: 'Modificación de Zona Operativa', tone: 'neutral', group: 'zone' },
  { code: 'ZONE_DEACTIVATED', label: 'Desactivación de Zona Operativa', tone: 'danger', group: 'zone' },
  { code: 'ZONE_POSTAL_CODE_TRANSFERRED', label: 'Traslado de Códigos Postales', tone: 'info', group: 'zone' },
  { code: 'TECHNICIAN_ZONE_ASSIGNED', label: 'Técnico Vinculado al Cuadrante', tone: 'purple', group: 'zone' },
  { code: 'TECHNICIAN_ZONE_REMOVED', label: 'Técnico Retirado del Cuadrante', tone: 'warning', group: 'zone' },
  { code: 'TECHNICIAN_ZONE_PRIMARY_DEMOTED', label: 'Titularidad Degradada a Suplencia', tone: 'danger', group: 'zone' },
  { code: 'RESTOCKER_ZONE_ASSIGNED', label: 'Reponedor Vinculado al Cuadrante de Carga', tone: 'purple', group: 'zone' },
  { code: 'RESTOCKER_ZONE_PRIMARY_DEMOTED', label: 'Titularidad de Carga Degradada a Suplencia', tone: 'danger', group: 'zone' },
  { code: 'RESTOCKER_ZONE_REMOVED', label: 'Reponedor Retirado del Cuadrante de Carga', tone: 'warning', group: 'zone' },
  { code: 'USER_CREATED', label: 'Alta de Usuario', tone: 'success', group: 'user' },
  { code: 'USER_UPDATED', label: 'Modificación de Usuario', tone: 'neutral', group: 'user' },
  { code: 'USER_DEACTIVATED', label: 'Baja de Usuario', tone: 'danger', group: 'user' },
  { code: 'USER_REACTIVATED', label: 'Reactivación de Usuario', tone: 'success', group: 'user' },
  { code: 'USER_PASSWORD_RESET', label: 'Restablecimiento de Contraseña', tone: 'warning', group: 'user' },
  { code: 'USER_ON_CALL_UPDATED', label: 'Cambio de Guardia del Técnico', tone: 'purple', group: 'user' },
  { code: 'CREATE_TECHNICIAN_ABSENCE', label: 'Alta de Ausencia de Técnico', tone: 'primary', group: 'user' },
  { code: 'CANCEL_TECHNICIAN_ABSENCE', label: 'Anulación de Ausencia de Técnico', tone: 'warning', group: 'user' },
  { code: 'START_TECHNICIAN_SHIFT', label: 'Inicio de Turno de Técnico', tone: 'success', group: 'user' },
  { code: 'ABSENCE_OVERRIDE_BY_SHIFT_START', label: 'Inicio de Turno con Ausencia Activa', tone: 'warning', group: 'user' },
  { code: 'PAUSE_TECHNICIAN_SHIFT_MEAL', label: 'Pausa de Comida de Turno', tone: 'info', group: 'user' },
  { code: 'RESUME_TECHNICIAN_SHIFT', label: 'Reanudación de Turno tras Comida', tone: 'info', group: 'user' },
  { code: 'CLOSE_TECHNICIAN_SHIFT', label: 'Cierre Regular de Turno', tone: 'neutral', group: 'user' },
  { code: 'FORCE_CLOSE_TECHNICIAN_SHIFT', label: 'Cierre Forzado de Turno por Coordinación', tone: 'danger', group: 'user' },
  { code: 'FORCE_CLOSE_SHIFT', label: 'Cierre Automático de Turno por Baja de Cuenta', tone: 'danger', group: 'user' },
  { code: 'ADJUST_TECHNICIAN_SHIFT', label: 'Rectificación Horaria de Turno', tone: 'warning', group: 'user' },
  { code: 'CREATE_PREVENTIVE_ORDER', label: 'Alta de Orden Preventiva', tone: 'primary', group: 'preventive' },
  { code: 'ASSIGN_PREVENTIVE_ORDER', label: 'Asignación de Orden Preventiva', tone: 'purple', group: 'preventive' },
  { code: 'START_PREVENTIVE_INSPECTION', label: 'Inicio de Inspección Preventiva', tone: 'info', group: 'preventive' },
  { code: 'EVALUATE_PREVENTIVE_CHECKLIST', label: 'Evaluación de Checklist Preventivo', tone: 'success', group: 'preventive' },
  { code: 'CLAIM_PREVENTIVE_ORDER', label: 'Reclamación de Orden Preventiva', tone: 'warning', group: 'preventive' },
  { code: 'CANCEL_PREVENTIVE_ORDER', label: 'Cancelación de Orden Preventiva', tone: 'danger', group: 'preventive' },
  { code: 'REINSPECTION_COMPLETED', label: 'Reinspección Completada', tone: 'success', group: 'preventive' },
  { code: 'PREVENTIVE_REPLACED_PARTS', label: 'Repuestos Sustituidos en Preventivo', tone: 'info', group: 'preventive' },
  { code: 'UPDATE_MACHINE_PREVENTIVE_CONFIG', label: 'Configuración Preventiva de Máquina', tone: 'neutral', group: 'preventive' },
  { code: 'UPDATE_PREVENTIVE_TYPE_SETTINGS', label: 'Ajustes de Tipo Preventivo', tone: 'neutral', group: 'preventive' },
  { code: 'SET_SEASONAL_PAUSE', label: 'Pausa Estacional Activada', tone: 'warning', group: 'preventive' },
  { code: 'RESUME_SEASONAL_PAUSE', label: 'Pausa Estacional Finalizada', tone: 'success', group: 'preventive' },
  { code: 'ISSUE_SANITARY_CERTIFICATE', label: 'Emisión de Certificado Sanitario', tone: 'success', group: 'sanitary' },
  { code: 'SUSPEND_SANITARY_CERTIFICATE', label: 'Suspensión de Certificado Sanitario', tone: 'danger', group: 'sanitary' },
  { code: 'SANITARY_QUARANTINE_AUTO_TRIGGERED', label: 'Cuarentena Sanitaria Automática', tone: 'danger', group: 'sanitary' },
  { code: 'SANITARY_QUARANTINE_REPORT_SAFEGUARDED', label: 'Parte Técnico Salvaguardado por Cuarentena', tone: 'warning', group: 'sanitary' },
  { code: 'COLD_CHAIN_ROUTE_POSTPONED_CONFIRMED', label: 'Postergación de Parada Crítica Confirmada', tone: 'danger', group: 'sanitary' },
  // Módulo 29: el registro APPCC deja un evento por alta, lectura del acta
  // oficial, ajuste económico y exportación del libro de mermas.
  { code: 'CREATE_SPOILAGE_RECORD_AND_LIFT_QUARANTINE', label: 'Acta de Merma y Levantamiento de Cuarentena', tone: 'success', group: 'sanitary' },
  { code: 'VIEW_SANITARY_SPOILAGE_ACT', label: 'Consulta del Acta Oficial de Merma', tone: 'info', group: 'sanitary' },
  { code: 'ADJUST_SPOILAGE_MERCHANDISE_LOSS', label: 'Ajuste del Coste de Merma', tone: 'warning', group: 'sanitary' },
  { code: 'EXPORT_SPOILAGE_RECORDS_CSV', label: 'Exportación CSV de Actas de Merma', tone: 'neutral', group: 'sanitary' },
  // Módulo 41: el ciclo de vida de la retirada sanitaria de lote, su ejecución
  // en máquina y furgoneta, la depuración de líneas M33 y sus dos documentos
  // (A4 y CSV) dejan eventos propios que el visor debe etiquetar y ofrecer como
  // filtro; sin ellos el historial mostraba códigos crudos y el filtro de
  // auditoría perdía las filas del expediente sanitario (Art. III.3).
  { code: 'ACTIVATE_BATCH_RECALL', label: 'Activación de Retirada Sanitaria de Lote', tone: 'danger', group: 'sanitary' },
  { code: 'CLOSE_BATCH_RECALL', label: 'Cierre de Campaña de Retirada', tone: 'success', group: 'sanitary' },
  { code: 'CANCEL_BATCH_RECALL', label: 'Anulación de Retirada por Falsa Alarma', tone: 'warning', group: 'sanitary' },
  { code: 'VIEW_BATCH_RECALL', label: 'Consulta de Campaña de Retirada', tone: 'info', group: 'sanitary' },
  { code: 'VIEW_BATCH_RECALL_REPORT', label: 'Consulta del Informe Consolidado A4', tone: 'info', group: 'sanitary' },
  { code: 'EXPORT_BATCH_RECALL_CSV', label: 'Exportación CSV de Retiradas Sanitarias', tone: 'neutral', group: 'sanitary' },
  { code: 'EXECUTE_BATCH_RECALL_MACHINE', label: 'Retirada Sanitaria en Máquina', tone: 'danger', group: 'sanitary' },
  { code: 'EXECUTE_BATCH_RECALL_VAN_STOCK', label: 'Retirada Sanitaria en Furgoneta', tone: 'warning', group: 'sanitary' },
  { code: 'PURGE_BATCH_RECALL_ORDER_ITEM', label: 'Depuración de Línea Retirada en Orden M33', tone: 'warning', group: 'sanitary' },
  { code: 'REFUND_CASE_CREATED', label: 'Alta de Expediente de Reintegro', tone: 'primary', group: 'refund' },
  { code: 'REFUND_CONTACT_RECTIFIED', label: 'Contacto del Reintegro Rectificado', tone: 'warning', group: 'refund' },
  { code: 'REFUND_INSPECTED', label: 'Inspección de Reintegro', tone: 'info', group: 'refund' },
  { code: 'REFUND_APPROVED', label: 'Reintegro Aprobado', tone: 'success', group: 'refund' },
  { code: 'REFUND_REJECTED', label: 'Reintegro Rechazado', tone: 'danger', group: 'refund' },
  { code: 'REFUND_PICKUP_PIN_REJECTED', label: 'PIN de Recogida Rechazado', tone: 'danger', group: 'refund' },
  { code: 'REFUND_DELIVERED_IN_HAND', label: 'Reintegro Entregado en Mano', tone: 'success', group: 'refund' },
  { code: 'REFUND_PAID_DIGITAL', label: 'Reintegro Pagado en Digital', tone: 'success', group: 'refund' },
  { code: 'UNCLAIMED_CASH_RECORDED', label: 'Efectivo No Reclamado Registrado', tone: 'warning', group: 'refund' },
  { code: 'REFUND_DETACHED_BY_INACTIVITY', label: 'Reintegro Desvinculado por Inactividad', tone: 'warning', group: 'refund' },
  { code: 'EXPORT_SPARE_PARTS_CSV', label: 'Exportación CSV de Repuestos', tone: 'neutral', group: 'spare_parts' },
  { code: 'VAN_STOCK_ADJUSTED', label: 'Ajuste de Stock de Furgoneta', tone: 'primary', group: 'spare_parts' },
  // Módulo 27: cada unidad abierta desde una extracción con destino taller deja
  // su propio evento; sin etiqueta el visor mostraría el código crudo.
  { code: 'WORKSHOP_ITEM_CREATED_FROM_EXTRACTION', label: 'Unidad Abierta desde Extracción', tone: 'primary', group: 'spare_parts' },
  // Ciclo de taller (Módulo 27): cada transición de la bandeja deja su evento.
  { code: 'WORKSHOP_ITEM_RECEIVED', label: 'Recepción de Unidad en Taller', tone: 'info', group: 'spare_parts' },
  { code: 'WORKSHOP_ITEM_BENCH_STARTED', label: 'Inicio de Banco de Pruebas', tone: 'info', group: 'spare_parts' },
  { code: 'WORKSHOP_ITEM_REFURBISHED_TO_CENTRAL', label: 'Reacondicionada a Almacén Central', tone: 'success', group: 'spare_parts' },
  { code: 'WORKSHOP_ITEM_REFURBISHED_TO_VAN', label: 'Reacondicionada a Furgoneta', tone: 'success', group: 'spare_parts' },
  { code: 'WORKSHOP_ITEM_SCRAPPED_IN_BENCH', label: 'Baja Irreparable en Banco', tone: 'danger', group: 'spare_parts' },
  { code: 'WORKSHOP_ITEM_SCRAPPED_UNRECEIVED', label: 'Baja por Extravío sin Recepción', tone: 'danger', group: 'spare_parts' },
  { code: 'EXPORT_WORKSHOP_ITEMS_CSV', label: 'Exportación de Bandeja de Taller (CSV)', tone: 'info', group: 'spare_parts' },
  // Módulo 25: el catálogo maestro se audita con entidad propia
  // (`ROOT_CAUSE_TAXONOMY`) y estas cuatro acciones son las que escribe el
  // servicio; sin etiqueta el visor mostraría el código crudo.
  { code: 'CREATE_ROOT_CAUSE', label: 'Alta de Causa Raíz', tone: 'success', group: 'taxonomy' },
  { code: 'UPDATE_ROOT_CAUSE', label: 'Modificación de Causa Raíz', tone: 'neutral', group: 'taxonomy' },
  { code: 'REACTIVATE_ROOT_CAUSE', label: 'Reactivación de Causa Raíz', tone: 'success', group: 'taxonomy' },
  { code: 'DEACTIVATE_ROOT_CAUSE', label: 'Desactivación de Causa Raíz', tone: 'danger', group: 'taxonomy' },
  { code: 'CREATE_STANDARD_SOLUTION', label: 'Alta de Solución Estandarizada', tone: 'success', group: 'taxonomy' },
  { code: 'UPDATE_STANDARD_SOLUTION', label: 'Modificación de Solución Estandarizada', tone: 'neutral', group: 'taxonomy' },
  // Exportación del informe Pareto 80/20: la escribe el mismo módulo y el
  // visor debe etiquetarla en lugar de mostrar el código crudo.
  { code: 'EXPORT_ROOT_CAUSE_PARETO_CSV', label: 'Exportación CSV del Pareto de Causas Raíz', tone: 'neutral', group: 'taxonomy' },
  { code: 'CREATE_VAN_RESTOCK_ORDER', label: 'Alta de Orden de Carga', tone: 'primary', group: 'restock' },
  { code: 'UPDATE_VAN_RESTOCK_ORDER', label: 'Edición de Orden de Carga', tone: 'neutral', group: 'restock' },
  { code: 'DISPATCH_VAN_RESTOCK_ORDER', label: 'Expedición de Orden de Carga', tone: 'info', group: 'restock' },
  { code: 'CONFIRM_VAN_RESTOCK_ORDER', label: 'Recepción de Carga Confirmada', tone: 'success', group: 'restock' },
  { code: 'CANCEL_VAN_RESTOCK_ORDER', label: 'Cancelación de Orden de Carga', tone: 'danger', group: 'restock' },
  // Módulo 33: las órdenes de carga y sus movimientos de stock se auditan con
  // acciones propias; sin etiqueta el visor mostraba el código crudo y el
  // filtro no permitía localizarlas.
  { code: 'PRODUCT_LOADING_ORDER_CREATED', label: 'Alta de Orden de Carga de Producto', tone: 'primary', group: 'restock' },
  { code: 'PRODUCT_LOADING_ORDER_UPDATED', label: 'Edición de Orden de Carga de Producto', tone: 'neutral', group: 'restock' },
  { code: 'PRODUCT_LOADING_ORDER_DISPATCHED', label: 'Despacho de Orden de Carga de Producto', tone: 'info', group: 'restock' },
  { code: 'PRODUCT_LOADING_ORDER_CONFIRMED', label: 'Recepción de Orden de Carga de Producto', tone: 'success', group: 'restock' },
  { code: 'PRODUCT_LOADING_ORDER_RECONCILED', label: 'Liquidación de Orden de Carga de Producto', tone: 'success', group: 'restock' },
  { code: 'PRODUCT_LOADING_ORDER_CANCELLED', label: 'Cancelación de Orden de Carga de Producto', tone: 'danger', group: 'restock' },
  { code: 'RESTOCKER_VAN_STOCK_RECEIVED', label: 'Recepción de Lote en Furgoneta', tone: 'success', group: 'restock' },
  { code: 'RESTOCKER_VAN_STOCK_ADJUSTED', label: 'Ajuste Manual de Lote en Furgoneta', tone: 'warning', group: 'restock' },
  { code: 'RESTOCKER_VAN_STOCK_RECONCILED', label: 'Liquidación de Stock de Furgoneta', tone: 'info', group: 'restock' },
  { code: 'RESTOCK_VISIT_COMPLETED', label: 'Visita de Reposición Completada', tone: 'success', group: 'restock' },
  // Módulo 38: la descarga del cuadro de mando de reposición se audita con
  // `entity_id = 0` bajo `MACHINE_RESTOCK_VISIT`; sin etiqueta el visor
  // mostraría el código crudo (`QA-1`, Art. III.3).
  { code: 'EXPORT_RESTOCKING_BI_CSV', label: 'Exportación CSV de Métricas de Carga y Reposición', tone: 'neutral', group: 'restock' },
  // Módulo 42: la descarga del cuadro de rentabilidad se audita con
  // `entity_id = 0` bajo `MACHINE_CASH_COLLECTION`; sin etiqueta el visor
  // mostraría el código crudo (`QA-2`, Art. III.3).
  { code: 'EXPORT_UNIT_ECONOMICS_BI_CSV', label: 'Exportación CSV de Rentabilidad y Explotación', tone: 'neutral', group: 'restock' },
  // Módulo 37: la revocación automática del desvío por cierre de turno, ausencia
  // o baja del receptor se audita con acción propia (`QA-3`, `C1`).
  { code: 'RESTOCK_ROUTE_REASSIGNMENT_AUTO_REVOKED', label: 'Revocación Automática de Desvío de Ruta', tone: 'warning', group: 'restock' },
  // Módulo 37: agendas versionadas y excepciones diarias. Sin estas entradas el
  // visor mostraba el código crudo y su filtro no podía localizar las filas
  // persistidas por el planificador (Art. III.3).
  { code: 'UPSERT_RESTOCK_SCHEDULE', label: 'Alta o Edición de Agenda de Reposición', tone: 'primary', group: 'restock' },
  { code: 'BULK_RESTOCK_SCHEDULE', label: 'Alta Masiva de Agendas de Reposición', tone: 'info', group: 'restock' },
  { code: 'DEACTIVATE_RESTOCK_SCHEDULE', label: 'Baja de Agenda de Reposición', tone: 'warning', group: 'restock' },
  { code: 'SKIP_RESTOCK_STOP', label: 'Omisión de Parada de Ruta', tone: 'warning', group: 'restock' },
  { code: 'REASSIGN_RESTOCK_STOP', label: 'Desvío de Parada de Ruta', tone: 'purple', group: 'restock' },
  { code: 'REVOKE_RESTOCK_ROUTE_OVERRIDE', label: 'Revocación de Excepción de Ruta', tone: 'danger', group: 'restock' },
  { code: 'DUMP_RESTOCK_OVERRIDE_CONFLICT', label: 'Volcado de Conflicto Offline de Ruta', tone: 'warning', group: 'restock' },
  { code: 'RESTOCK_VISIT_ABORTED_THERMAL_BREACH', label: 'Visita Abortada por Rotura de Cadena de Frío', tone: 'danger', group: 'sanitary' },
  { code: 'OFFLINE_RESTOCK_VISIT_CONFLICT_DUMP', label: 'Conflicto Offline Archivado en Auditoría', tone: 'warning', group: 'restock' },
  { code: 'OFFLINE_CASH_COLLECTION_CONFLICT_DUMP', label: 'Conflicto Offline de Recaudación Archivado', tone: 'warning', group: 'restock' },
  // Módulo 39: la anulación del volcado y el volcado de un conflicto Offline de
  // auditoría `.dex` se escriben bajo la entidad propia y necesitan etiqueta y
  // filtro, o el visor los mostraría como códigos crudos (Art. III.3).
  { code: 'DEX_AUDIT_IMPORTED', label: 'Volcado EVA-DTS Importado', tone: 'success', group: 'restock' },
  { code: 'DEX_AUDIT_LINKED', label: 'Volcado EVA-DTS Vinculado', tone: 'info', group: 'restock' },
  { code: 'DEX_AUDIT_VOIDED', label: 'Volcado EVA-DTS Anulado', tone: 'danger', group: 'restock' },
  { code: 'EXPORT_DEX_AUDITS_CSV', label: 'Exportación CSV de Auditorías EVA-DTS', tone: 'neutral', group: 'restock' },
  { code: 'OFFLINE_DEX_AUDIT_CONFLICT_DUMP', label: 'Conflicto Offline de Auditoría EVA-DTS Archivado', tone: 'warning', group: 'restock' },
  // Módulo 35: el ciclo de vida de la bolsa precintada se audita con tres acciones
  // propias. Sin catálogo, el visor mostraba el código crudo y el filtro no permitía
  // localizar el sellado, la recepción en cámara ni el arqueo terminal (Art. III.3).
  { code: 'CASH_COLLECTION_SEALED', label: 'Recaudación Sellada en Ruta', tone: 'primary', group: 'restock' },
  { code: 'CASH_COLLECTION_DELIVERED_TO_VAULT', label: 'Bolsa Precintada Recibida en Caja Central', tone: 'info', group: 'restock' },
  { code: 'CASH_COLLECTION_RECONCILED', label: 'Arqueo Ciego de Caja Central', tone: 'success', group: 'restock' },
  { code: 'NOTIFICATION_MANUAL_RETRY', label: 'Reintento Manual de Notificación', tone: 'warning', group: 'notification' },
  { code: 'NOTIFICATION_MANUAL_CANCEL', label: 'Cancelación Manual de Notificación', tone: 'danger', group: 'notification' },
  { code: 'NOTIFICATION_PERMANENT_FAILURE', label: 'Fallo Definitivo de Notificación', tone: 'danger', group: 'notification' },
  { code: 'NOTIFICATION_WEBHOOK_UPDATED', label: 'Canal de Emergencias Actualizado', tone: 'info', group: 'notification' },
  { code: 'NOTIFICATION_WEBHOOK_TESTED', label: 'Conexión del Canal de Emergencias Probada', tone: 'neutral', group: 'notification' },
  // Módulo 24: el servidor archiva el trabajo sin conexión como nota interna y
  // registra el hecho; sin estas dos etiquetas el visor mostraría el código crudo.
  { code: 'OFFLINE_CONFLICT_DUMPED', label: 'Volcado Offline de Conflicto en Expediente', tone: 'warning', group: 'ticket' },
  { code: 'OFFLINE_DEACTIVATED_ACCOUNT_DUMP', label: 'Volcado Offline por Baja de Cuenta', tone: 'danger', group: 'ticket' },
  // Módulo 24: `recordAppliedMutation()` escribe en `audit_log` el código de la
  // operación encolada, no el hecho de dominio. Esa segunda fila es la que
  // acredita la procedencia offline (`client_mutation_id`, desfase de reloj y
  // Δt), así que se nombra por la operación y no se pliega sobre el evento de
  // dominio que el propio flujo ya registró.
  { code: 'START_INCIDENT', label: 'Inicio de Intervención Offline', tone: 'primary', group: 'ticket' },
  { code: 'RESUME_INCIDENT_PENDING_INFO', label: 'Reanudación Offline tras Pausa por Información', tone: 'info', group: 'ticket' },
  { code: 'PAUSE_INCIDENT_PARTS', label: 'Pausa Offline por Repuestos', tone: 'warning', group: 'ticket' },
  { code: 'PAUSE_INCIDENT_PENDING_INFO', label: 'Pausa Offline por Falta de Información', tone: 'warning', group: 'ticket' },
  { code: 'ADD_INCIDENT_COMMENT', label: 'Comentario Offline en el Hilo', tone: 'info', group: 'ticket' },
  { code: 'START_PREVENTIVE', label: 'Inicio Offline de Inspección Preventiva', tone: 'primary', group: 'preventive' },
  { code: 'COMPLETE_PREVENTIVE', label: 'Cierre Offline de Inspección Preventiva', tone: 'success', group: 'preventive' },
  { code: 'REINSPECT_PREVENTIVE', label: 'Reinspección Offline tras Subsanación', tone: 'info', group: 'preventive' },
  // Módulo 28: el ciclo de vida del catálogo de guías deja un evento por alta,
  // edición, baja y reactivación; sin etiqueta el visor mostraría el código crudo.
  { code: 'CREATE_TROUBLESHOOTING_GUIDE', label: 'Alta de Guía de Diagnóstico', tone: 'success', group: 'guides' },
  { code: 'UPDATE_TROUBLESHOOTING_GUIDE', label: 'Modificación de Guía de Diagnóstico', tone: 'neutral', group: 'guides' },
  { code: 'ACTIVATE_TROUBLESHOOTING_GUIDE', label: 'Reactivación de Guía de Diagnóstico', tone: 'success', group: 'guides' },
  { code: 'DEACTIVATE_TROUBLESHOOTING_GUIDE', label: 'Desactivación de Guía de Diagnóstico', tone: 'danger', group: 'guides' },
  // Módulo 36: sinergia operativa reponedor y SAT (`dispatch_level`, Nivel 1 y escalado).
  { code: 'START_L1_INCIDENT', label: 'Inicio de Intervención Nivel 1', tone: 'info', group: 'ticket' },
  { code: 'RESOLVE_L1_INCIDENT', label: 'Resolución de Avería Nivel 1', tone: 'success', group: 'ticket' },
  { code: 'DISPATCH_LEVEL_CHANGE', label: 'Cambio de Nivel Operativo (L1/L2)', tone: 'purple', group: 'ticket' },
  { code: 'ESCALATE_INCIDENT_TO_SAT', label: 'Escalado de Avería al SAT', tone: 'warning', group: 'ticket' },
  { code: 'QR_AUTO_ESCALATED_TO_SAT', label: 'Auto-Escalado QR a Nivel 2 SAT', tone: 'danger', group: 'ticket' },
  { code: 'OFFLINE_RESTOCKER_INCIDENT_CONFLICT_DUMP', label: 'Conflicto Offline de Nivel 1 Archivado', tone: 'warning', group: 'ticket' },
  { code: 'L1_HANDOVER_RESTOCKER_SHIFT_HANDOVER', label: 'Relevo de Aviso L1 por Cierre de Turno', tone: 'purple', group: 'ticket' },
  { code: 'L1_HANDOVER_ABSENCE_COVERAGE_REASSIGN', label: 'Relevo de Aviso L1 por Ausencia', tone: 'purple', group: 'ticket' },
  // Módulo 40: reglas, lecturas de ciclos, estados de desgaste y órdenes
  // `USAGE_WEAR` se auditan con acciones propias; sin etiqueta el visor mostraría
  // el código crudo y el filtro no podría localizar el historial preventivo
  // (`Art. III.3`).
  { code: 'WEAR_RULE_CREATED', label: 'Alta de Regla de Desgaste', tone: 'success', group: 'preventive' },
  { code: 'WEAR_RULE_UPDATED', label: 'Modificación de Regla de Desgaste', tone: 'neutral', group: 'preventive' },
  { code: 'WEAR_RULE_DEACTIVATED', label: 'Baja de Regla de Desgaste', tone: 'danger', group: 'preventive' },
  { code: 'WEAR_RULE_REACTIVATED', label: 'Reactivación de Regla de Desgaste', tone: 'success', group: 'preventive' },
  { code: 'USAGE_READING_RECORDED', label: 'Lectura de Ciclos Registrada', tone: 'primary', group: 'preventive' },
  { code: 'USAGE_READING_VOIDED', label: 'Lectura de Ciclos Anulada', tone: 'danger', group: 'preventive' },
  { code: 'WEAR_STATE_RESET_BY_ORDER', label: 'Desgaste Reiniciado por Cierre de Orden', tone: 'success', group: 'preventive' },
  { code: 'WEAR_STATE_MANUAL_RESET', label: 'Reseteo Manual de Desgaste', tone: 'warning', group: 'preventive' },
  { code: 'WEAR_STATE_CANCELLED_DEFERRED', label: 'Desgaste Diferido por Cancelación de Orden', tone: 'warning', group: 'preventive' },
  { code: 'USAGE_WEAR_ORDER_CREATED', label: 'Alta de Orden de Desgaste', tone: 'primary', group: 'preventive' },
  { code: 'USAGE_WEAR_ITEMS_APPENDED', label: 'Componentes Anexados a Orden de Desgaste', tone: 'info', group: 'preventive' },
  { code: 'WEAR_STATE_DEFERRED_BY_ORDER', label: 'Desgaste Diferido por Cierre de Orden', tone: 'warning', group: 'preventive' },
  { code: 'USAGE_WEAR_ORDER_CLAIMED', label: 'Orden de Desgaste Reclamada', tone: 'purple', group: 'preventive' },
  { code: 'USAGE_WEAR_ORDER_STARTED', label: 'Inicio de Orden de Desgaste', tone: 'info', group: 'preventive' },
  { code: 'USAGE_WEAR_ORDER_COMPLETED', label: 'Cierre de Orden de Desgaste', tone: 'success', group: 'preventive' },
  { code: 'USAGE_WEAR_ORDER_CANCELLED', label: 'Cancelación de Orden de Desgaste', tone: 'danger', group: 'preventive' },
  { code: 'USAGE_WEAR_ORDER_RESOLVED_EXTERNALLY', label: 'Orden de Desgaste Resuelta Externamente', tone: 'info', group: 'preventive' },
  { code: 'USAGE_WEAR_ITEM_RESOLVED_EXTERNALLY', label: 'Componente Resuelto Externamente', tone: 'info', group: 'preventive' },
  { code: 'USAGE_WEAR_CSV_EXPORTED', label: 'Exportación CSV de Desgaste y Ciclos', tone: 'neutral', group: 'preventive' },
]);

const CATALOG_BY_CODE = Object.freeze(
  AUDIT_ACTION_CATALOG.reduce((index, entry) => {
    index[entry.code] = entry;
    return index;
  }, {})
);

const FALLBACK_TONE = TONES.neutral;

/**
 * Spanish label of an action code. An unmapped code is shown as-is instead of
 * disappearing, so an unforeseen value stays visible to the coordinator.
 */
export function getAuditActionLabel(action) {
  if (!action) {
    return 'Sin acción';
  }
  const entry = CATALOG_BY_CODE[action];
  return entry ? entry.label : String(action);
}

/** Badge descriptor (label plus palette) of an action code. */
export function getAuditActionBadge(action) {
  const entry = CATALOG_BY_CODE[action];
  const tone = entry ? (TONES[entry.tone] || FALLBACK_TONE) : FALLBACK_TONE;
  return { label: getAuditActionLabel(action), ...tone };
}

/** Grouped catalogue of the action filter, in display order. */
export function getAuditActionGroups() {
  return Object.keys(AUDIT_ACTION_GROUPS)
    .map((key) => ({
      key,
      label: AUDIT_ACTION_GROUPS[key],
      actions: AUDIT_ACTION_CATALOG.filter((entry) => entry.group === key)
    }))
    .filter((group) => group.actions.length > 0);
}

/** Spanish label of an entity type of `audit_log`. */
export function getAuditEntityLabel(entityType) {
  if (!entityType) {
    return 'Entidad desconocida';
  }
  return AUDIT_ENTITY_LABELS[entityType] || String(entityType);
}

export default {
  AUDIT_ACTION_GROUPS,
  AUDIT_ACTION_CATALOG,
  AUDIT_ENTITY_LABELS,
  getAuditActionLabel,
  getAuditActionBadge,
  getAuditActionGroups,
  getAuditEntityLabel
};
