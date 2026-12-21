/**
 * VendGuard - RestockerRouteView (RestockerRouteView.js)
 *
 * Vista móvil dedicada al Cargador / Reponedor de Ruta (`RESTOCKER`), Módulos 31,
 * 33 y 34 (`D1`, `RF-02` a `RF-05.1`, `D3`, `D4`, `C3`, `C4`, Art. II, Art. V.4).
 *
 * Responsabilidades:
 * 1. Autenticación exclusiva de `RESTOCKER`: cualquier otro rol se rechaza y la
 *    sesión se descarta, de modo que esta vista no abre la consola SAT.
 * 2. Cabecera con el nombre del operario, su `operator_code` y las insignias de
 *    sus zonas asignadas (`Titular` / `Suplente`).
 * 3. Barra de jornada completa (`Iniciar Turno`, `Pausa para Comer`, `Reanudar`,
 *    `Cerrar Turno`) con cierre directo, sin modal de relevo de averías SAT.
 * 4. Contador diario en vivo y autoconsulta de solo lectura «Mis Horas», que
 *    no envía ningún identificador ajeno: el backend resuelve el `user_id` del
 *    token (Art. V.4).
 * 5. Estado de la ruta de abastecimiento con las paradas que asigna
 *    coordinación, sin inventar ninguna.
 * 6. Ciclo móvil de la orden de carga: recepción en un toque, liquidación por
 *    lote al cierre, stock FEFO con semáforo y comprobante de la última orden
 *    liquidada (`C4`), siempre sin costes internos (Art. V.4).
 * 7. Asistente de visita in situ: control térmico con aborto automático, retirada
 *    y carga FEFO, checklist adaptativo, evidencia fotográfica y cola offline
 *    IndexedDB aislada por `restocker_id` con sincronización FIFO (`C3`, `D4`).
 *
 * Dogma Vanilla: Vue 3 Options API en ES Module nativo, sin bundler ni
 * dependencias externas. El diseño sigue `docs/design.md` con tokens CSS.
 */

import { api } from '../api.js';
import { store } from '../store.js';
import { VgIcon } from './VgIcon.js';
import {
  RestockVisitOfflineQueue,
  RESTOCK_VISIT_CONFLICT,
  RESTOCK_VISIT_PENDING
} from '../utils/RestockVisitOfflineQueue.js';
import {
  CashCollectionOfflineQueue,
  CASH_COLLECTION_CONFLICT,
  CASH_COLLECTION_PENDING
} from '../utils/CashCollectionOfflineQueue.js';
import {
  RestockerIncidentOfflineQueue,
  RESTOCKER_INCIDENT_CONFLICT,
  RESTOCKER_INCIDENT_PENDING,
  RESTOCKER_INCIDENT_OPERATIONS
} from '../utils/RestockerIncidentOfflineQueue.js';
import {
  RestockRouteOverrideOfflineQueue,
  RESTOCK_ROUTE_OVERRIDE_CONFLICT,
  RESTOCK_ROUTE_OVERRIDE_PENDING
} from '../utils/RestockRouteOverrideOfflineQueue.js';
import { RestockerRouteMapModal } from './RestockerRouteMapModal.js';
import { BatchRecallExecutionModal } from './BatchRecallExecutionModal.js';
import { SanitarySpoilageOfficialActModal } from './SanitarySpoilageOfficialActModal.js';
import { LEVEL1_ISSUE_TYPES } from '../utils/IncidentStatusPermissions.js';
import {
  DexAuditOfflineQueue,
  DEX_AUDIT_CONFLICT,
  DEX_AUDIT_PENDING
} from '../utils/DexAuditOfflineQueue.js';
import {
  UsageWearOfflineQueue,
  USAGE_WEAR_PENDING,
  USAGE_WEAR_CONFLICT
} from '../utils/UsageWearOfflineQueue.js';
import { previewDexFile, readDexFileText, DEX_PREVIEW_ROLES } from '../utils/EvaDtsClientPreview.js';
import { formatDateTime } from '../utils/DateTimeFormat.js';
import { shiftClockMethods } from '../utils/ShiftClock.js';

const HYGIENE_ITEMS = [
  { key: 'coffee_grounds_emptied', label: 'Cajón de posos vaciado', scope: 'hot' },
  { key: 'liquid_waste_bucket_cleaned', label: 'Cubo de residuos líquidos limpio', scope: 'hot' },
  { key: 'mixers_and_ducts_rinsed', label: 'Batidores y conductos enjuagados', scope: 'hot' },
  { key: 'dispensing_tray_and_glass_cleaned', label: 'Bandeja de erogación y cristal limpios', scope: 'all' },
  { key: 'cabin_spills_checked', label: 'Derrames de cabina revisados', scope: 'cold' }
];

const THERMAL_CEILINGS = Object.freeze({
  PERISHABLE_FOOD: 4,
  COMBO: 4,
  COLD_DRINKS: 8
});

const HOT_MACHINE_TYPES = new Set(['HOT_DRINKS', 'COMBO']);

const CASH_RECEIPT_FIELDS = Object.freeze([
  'collection_code',
  'collected_at',
  'location_code',
  'location_name',
  'machine_code',
  'restocker_name',
  'receptionist_name',
  'reception_cash_delivered_eur',
  'linked_refund_request_id'
]);

const CASH_COLLECTION_PUBLIC_FIELDS = Object.freeze([
  'id',
  'collection_code',
  'restock_visit_id',
  'machine_id',
  'machine_code',
  'bag_seal_code',
  'sales_counter_reading',
  'change_tubes_loaded_eur',
  'is_counter_reset',
  'counter_reset_notes',
  'reception_cash_delivered_eur',
  'receptionist_name',
  'linked_refund_request_id',
  'has_reception_receipt',
  'status',
  'status_label',
  'collected_at',
  'created_at'
]);

const blankCashForm = () => ({
  client_mutation_id: '',
  bag_seal_code: '',
  sales_counter_reading: '',
  change_tubes_loaded_eur: 0,
  is_counter_reset: false,
  counter_reset_notes: '',
  reception_cash_delivered_eur: 0,
  receptionist_name: '',
  linked_refund_request_id: null,
  route_notes: '',
  collected_at: '',
  dex_audit_id: null
});

const blankCashRouteSummary = () => ({
  total_collections_count: 0,
  total_change_tubes_loaded_eur: 0,
  total_reception_cash_delivered_eur: 0,
  pending_vault_bags_count: 0,
  last_collected_at: null
});

const blankVisitForm = () => ({
  client_mutation_id: '',
  started_at: '',
  cabin_temp_celsius: '',
  precautionary_seal_applied: false,
  photo_evidence_url: '',
  internal_notes: '',
  hygiene_checklist: {},
  items: [],
  dex_audit_id: null
});

const ROUTE_BLOCKS = Object.freeze([
  { key: 'FEFO_SANITARY', order: 1, label: 'Riesgo sanitario FEFO' },
  { key: 'DEMAND_L1_STOCKOUT', order: 2, label: 'Demanda L1 / stockout' },
  { key: 'SCHEDULED_CADENCE', order: 3, label: 'Cadencia programada' }
]);

const ROUTE_TIME_WINDOW_LABELS = Object.freeze({
  MORNING: 'Mañana',
  MIDDAY: 'Mediodía',
  AFTERNOON: 'Tarde',
  ANY: 'Cualquier franja'
});

const ROUTE_TRIGGER_LABELS = Object.freeze({
  BATCH_RECALL_ALERT: 'Retirada de lote',
  FEFO_ALERT: 'FEFO',
  L1_INCIDENT: 'Aviso L1',
  EMPTY_SLOT: 'qty=0',
  SCHEDULED: 'Cadencia',
  INCOMING_REASSIGNMENT: 'Desvío entrante'
});

const ROUTE_SKIP_REASON_LABELS = Object.freeze({
  LOCATION_CLOSED: 'Local cerrado',
  NO_KEY_OR_ACCESS: 'Sin llave o acceso',
  LOCAL_HOLIDAY: 'Festivo local',
  FLEET_CAPACITY_SHORTAGE: 'Falta de capacidad de flota',
  OTHER_OPERATIONAL: 'Otra causa operativa'
});

const blankRouteSkipForm = () => ({
  service_date: '',
  skip_reason_code: 'LOCATION_CLOSED',
  reason_text: '',
  client_mutation_id: ''
});

const blankUsageReadingForm = () => ({
  counter_value: '',
  is_counter_reset: false,
  counter_reset_notes: ''
});

const reconcileDraftSnapshot = (form) => JSON.stringify({
  notes: String(form?.notes ?? ''),
  items: (Array.isArray(form?.items) ? form.items : []).map((item) => ({
    product_id: Number(item?.product_id || 0),
    restocked_in_machines_qty: Number(item?.restocked_in_machines_qty || 0),
    withdrawn_spoilage_qty: Number(item?.withdrawn_spoilage_qty || 0),
    counted_return_qty: Number(item?.counted_return_qty || 0)
  }))
});

const routeTodayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());

const createClientMutationId = () => {
  try {
    if (typeof globalThis !== 'undefined' && typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
  } catch (error) {
    // El identificador de respaldo sigue siendo válido sin Web Crypto.
  }

  return `MRV-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const hygieneItemRequired = (item, machineType) => {
  if (item.scope === 'all') return true;
  const isHot = HOT_MACHINE_TYPES.has(String(machineType || ''));
  return item.scope === 'hot' ? isHot : !isHot;
};

const hygieneDefaults = (machineType) => {
  const defaults = {};
  for (const item of HYGIENE_ITEMS) {
    defaults[item.key] = hygieneItemRequired(item, machineType) ? false : null;
  }
  return defaults;
};

export const RestockerRouteView = {
  name: 'RestockerRouteView',
  components: { VgIcon, RestockerRouteMapModal, BatchRecallExecutionModal, SanitarySpoilageOfficialActModal },
  data() {
    return {
      // Autenticación (RF-04.1)
      loginEmail: '',
      loginPassword: '',
      isLoggingIn: false,
      loginError: '',

      // Shell móvil Estudio Cálido (M48, T-M48-03, D1, D3)
      activeSection: 'route',
      activeSheet: null,
      routeBlockFilter: 'all',
      moreSheetContext: { machine: null, stop: null },
      isSyncingAllOffline: false,
      offlineSyncMessage: '',
      offlineSyncError: '',

      // Perfil, zonas y ruta base (RF-04.1, D1)
      restocker: null,
      zones: { primary_zone: null, backup_zones: [] },
      routeStops: [],
      routePlan: null,

      // Retirada sanitaria de lotes (Módulo 41, T-BRC-13, Q1, QA-1, QA-6).
      batchRecallPending: { machines: [], van_targets: [], total: 0 },
      batchRecallLoading: false,
      batchRecallError: '',
      showBatchRecallModal: false,
      batchRecallMode: 'machine',
      batchRecallMachine: null,
      batchRecallTargets: [],
      batchRecallVanTarget: null,
      batchRecallResult: null,
      showRecallOfficialActModal: false,
      recallOfficialActRecordId: null,
      routeServiceDate: '',
      routeSnapshotRestored: false,
      showRouteMapModal: false,
      showSkipRouteModal: false,
      skipRouteTrigger: null,
      skipRouteKeydownHandler: null,
      skipRouteMachine: null,
      skipRouteStop: null,
      skipRouteForm: blankRouteSkipForm(),
      skipRouteError: '',
      skipRouteSuccess: '',
      isSkippingRoute: false,
      pendingRouteOverrides: [],
      routeOverrideQueueSequence: 0,
      isSyncingRouteOverrides: false,
      routeOverrideSyncMessage: '',
      routeOverrideSyncError: '',
      routeOverrideQueue: null,
      machines: [],
      isLoading: false,
      loadError: '',

      // Avisos de Nivel 1 y Coincidencia en Sede (Módulo 36, T-RSS-11)
      assignedL1Incidents: [],
      l1TaxonomyCatalog: [],
      siteCoincidence: {},
      showL1ResolveModal: false,
      l1ResolveIncident: null,
      l1ResolveForm: { root_cause_id: '', standard_solution_id: '', diagnosis: '', action: '', client_mutation_id: '' },
      l1ResolveBaseline: { root_cause_id: '', standard_solution_id: '' },
      l1ResolveError: '',
      l1ResolveSuccess: '',
      isResolvingL1: false,
      showEscalateModal: false,
      escalateMachine: null,
      escalateIncident: null,
      escalateForm: { category: 'ELECTRICAL_OFF', workshop_internal_note: '', photo_evidence_url: '', client_mutation_id: '', dex_audit_id: null },
      escalateBaseline: { category: 'ELECTRICAL_OFF', workshop_internal_note: '' },
      escalatePhotoFile: null,
      escalatePhotoName: '',
      escalateError: '',
      escalateSuccess: '',
      isEscalating: false,
      pendingIncidentMutations: [],
      incidentQueueSequence: 0,
      isSyncingIncidents: false,
      incidentSyncMessage: '',
      incidentSyncError: '',

      // Auditorías EVA-DTS `.dex` online/offline (Módulo 39, T-DEX-12)
      showDexModal: false,
      dexTrigger: null,
      dexMachine: null,
      dexFromVisit: false,
      dexFile: null,
      dexFileName: '',
      dexRawPayload: '',
      dexPreview: null,
      dexHistory: [],
      dexLoading: false,
      dexSubmitting: false,
      dexError: '',
      dexSuccess: '',
      dexThermalAudit: null,
      dexSuggestedEscalation: null,
      dexQueue: null,
      pendingDexMutations: [],
      dexQueueSequence: 0,
      isSyncingDex: false,
      dexSyncMessage: '',
      dexSyncError: '',
      pendingDexPrefillByMachine: {},
      cashSalesCounterTouched: false,

      // Lectura manual de ciclos USAGE_WEAR (Módulo 40, T-UWM-13).
      usageWearQueue: null,
      pendingUsageWearMutations: [],
      usageWearQueueSequence: 0,
      isSyncingUsageWear: false,
      usageWearSyncMessage: '',
      usageWearSyncError: '',
      showUsageReadingModal: false,
      usageReadingMachine: null,
      usageReadingLatest: null,
      usageReadingLoading: false,
      usageReadingSubmitting: false,
      usageReadingError: '',
      usageReadingSuccess: '',
      usageReadingForm: blankUsageReadingForm(),

      // Consulta de solo lectura del planograma (T-PLN-13, D2, QA 2, Art. V.4)
      showPlanogramModal: false,
      selectedMachine: null,
      planogram: null,
      planogramLoading: false,
      planogramError: '',

      // Visita in situ, historial y cola offline (Módulo 34, T-RVF-12)
      showVisitModal: false,
      visitMachine: null,
      visitPlanogram: null,
      visitLoading: false,
      visitError: '',
      visitSuccess: '',
      visitSubmitting: false,
      visitForm: blankVisitForm(),
      visitSlotFilter: 'all',
      visitInitialBatchCodes: {},
      visitPhotoFile: null,
      visitPhotoName: '',
      visitPhotoPreviewUrl: '',
      recentVisits: [],
      pendingVisitMutations: [],
      visitQueueSequence: 0,
      isSyncingVisits: false,
      visitSyncMessage: '',
      visitSyncError: '',

      // Recaudación, cambio y conserjería (Módulo 35, T-CCV-11, D1–D4)
      showCashModal: false,
      cashContext: 'INDEPENDENT',
      cashMachine: null,
      cashForm: blankCashForm(),
      cashError: '',
      cashSuccess: '',
      cashSubmitting: false,
      visitCashEnabled: false,
      visitCashForm: blankCashForm(),
      pendingReceptionRefunds: [],
      recentCashCollections: [],
      cashRouteSummary: blankCashRouteSummary(),
      pendingCashMutations: [],
      cashQueueSequence: 0,
      isSyncingCash: false,
      cashSyncMessage: '',
      cashSyncError: '',
      showCashReceiptModal: false,
      cashReceipt: {},
      cashReceiptLoading: false,
      cashReceiptError: '',

      // Órdenes de carga de producto y stock por lote (Módulo 33, T-PLD-12)
      activeLoadingOrder: null,
      lastReconciledOrder: null,
      vanProductStocks: [],
      vanStockKpis: {
        total_lots: 0,
        total_units: 0,
        usable_units: 0,
        expired_lots: 0,
        expiring_soon_lots: 0
      },
      hasExpiredVanLots: false,
      isConfirmingLoading: false,
      loadingActionError: '',
      loadingActionMessage: '',
      showReconcileLoadingModal: false,
      reconcileLoadingForm: { notes: '', items: [] },
      reconcileLoadingBaseline: null,
      reconcileLoadingError: '',
      isReconcilingLoading: false,

      // Jornada (RF-04.2)
      shiftStatus: 'OFF_SHIFT',
      activeShiftId: null,
      todaySummary: null,
      // Reloj local del contador diario (RF-04.3): se ancla en cada respuesta
      // del ciclo de jornada y avanza sin esperar otra petición.
      shiftClockAnchorAt: 0,
      shiftClockNow: 0,
      isShiftLoading: false,
      shiftError: '',
      feedbackMessage: '',

      // «Mis Horas» (RF-04.3)
      showMyHoursModal: false,
      myHoursLoading: false,
      myHoursError: '',
      myHours: {
        month: '',
        from_date: '',
        to_date: '',
        summary: {},
        sessions: []
      }
    };
  },
  computed: {
    currentUser() {
      return store.state.user;
    },
    isAuthenticated() {
      return Boolean(store.state.user && store.state.user.role === 'RESTOCKER');
    },
    operatorCode() {
      return this.restocker?.operator_code || this.currentUser?.operator_code || '—';
    },
    primaryZone() {
      return this.zones?.primary_zone || null;
    },
    backupZones() {
      return Array.isArray(this.zones?.backup_zones) ? this.zones.backup_zones : [];
    },
    hasZones() {
      return Boolean(this.primaryZone) || this.backupZones.length > 0;
    },
    planogramSlots() {
      return Array.isArray(this.planogram?.slots) ? this.planogram.slots : [];
    },
    planogramSummary() {
      return this.planogram?.summary || {
        active_slots_count: 0,
        stockout_slots_count: 0,
        low_stock_slots_count: 0,
        fill_rate_percent: 0
      };
    },
    shiftStatusLabel() {
      if (this.shiftStatus === 'ON_SHIFT') return 'En turno';
      if (this.shiftStatus === 'MEAL_BREAK') return 'Pausa comida';
      return 'Fuera de turno';
    },
    /** Resumen vivo del día: base del servidor más el tramo abierto desde la última respuesta. */
    liveTodaySummary() {
      return this.buildLiveTodaySummary(this.shiftClockNow || Date.now());
    },
    /** Contador efectivo del día que ve el reponedor en la barra de jornada. */
    todayEffectiveFormatted() {
      return this.liveTodaySummary.effective_formatted;
    },
    /** Pausa de comida acumulada del día, también en vivo durante MEAL_BREAK. */
    todayMealFormatted() {
      return this.liveTodaySummary.meal_break_formatted;
    },
    myHoursSummary() {
      return this.myHours?.summary || {};
    },
    myHoursSessions() {
      return Array.isArray(this.myHours?.sessions) ? this.myHours.sessions : [];
    },
    myHoursIsEmpty() {
      return this.myHoursSessions.length === 0;
    },
    myHoursMonthLabel() {
      const month = this.myHours?.month;
      if (!month || !/^\d{4}-\d{2}$/.test(String(month))) return 'Mes en curso';
      const names = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
      const [year, monthNumber] = String(month).split('-');
      const name = names[Number(monthNumber) - 1] || '';
      return name ? `${name} de ${year}` : 'Mes en curso';
    },
    activeLoadingOrderData() {
      return this.activeLoadingOrder?.order || null;
    },
    activeLoadingOrderItems() {
      return Array.isArray(this.activeLoadingOrder?.items) ? this.activeLoadingOrder.items : [];
    },
    activeLoadingOrderVisibleItems() {
      return this.activeLoadingOrderItems.filter((item) => item.is_active !== false);
    },
    activeLoadingOrderStatus() {
      return this.activeLoadingOrderData?.status || '';
    },
    activeLoadingOrderIsDispatched() {
      return this.activeLoadingOrderStatus === 'DISPATCHED';
    },
    activeLoadingOrderIsConfirmed() {
      return this.activeLoadingOrderStatus === 'CONFIRMED_BY_RESTOCKER';
    },
    lastReconciledOrderData() {
      return this.lastReconciledOrder?.order || null;
    },
    lastReconciledOrderItems() {
      return Array.isArray(this.lastReconciledOrder?.items) ? this.lastReconciledOrder.items : [];
    },
    lastReconciledVisibleItems() {
      return this.lastReconciledOrderItems.filter((item) => item.is_active !== false);
    },
    vanStockLots() {
      return [...this.vanProductStocks].sort((left, right) => {
        const leftDate = left?.expiration_date ? String(left.expiration_date) : null;
        const rightDate = right?.expiration_date ? String(right.expiration_date) : null;
        if (leftDate === null && rightDate === null) return String(left?.product_sku || '').localeCompare(String(right?.product_sku || ''));
        if (leftDate === null) return 1;
        if (rightDate === null) return -1;
        return leftDate.localeCompare(rightDate) || String(left?.product_sku || '').localeCompare(String(right?.product_sku || ''));
      });
    },
    reconcileLoadingHasDiscrepancy() {
      return this.reconcileLoadingForm.items.some((item) => this.reconcileLoadingDiscrepancy(item) !== 0);
    },
    navigatorOnline() {
      return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    },
    visitRestockerId() {
      return Number(this.restocker?.id ?? this.currentUser?.id ?? 0) || null;
    },
    visitThermalCeiling() {
      return THERMAL_CEILINGS[String(this.visitMachine?.machine_type || '')] ?? null;
    },
    visitTemperatureRequired() {
      return this.visitThermalCeiling !== null;
    },
    visitCabinTemperature() {
      const raw = this.visitForm?.cabin_temp_celsius;
      if (raw === '' || raw === null || raw === undefined) return null;
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    },
    visitThermalBreach() {
      return this.visitThermalCeiling !== null
        && this.visitCabinTemperature !== null
        && this.visitCabinTemperature > this.visitThermalCeiling;
    },
    visitMode() {
      return this.visitThermalBreach ? 'ABORTED_THERMAL_BREACH' : 'COMPLETED';
    },
    visitIsThermalAbort() {
      return this.visitMode === 'ABORTED_THERMAL_BREACH';
    },
    visitInputsLocked() {
      return this.visitIsThermalAbort;
    },
    visitHygieneItems() {
      const checklist = this.visitForm?.hygiene_checklist || {};
      return HYGIENE_ITEMS.map((item) => ({
        ...item,
        required: hygieneItemRequired(item, this.visitMachine?.machine_type),
        value: checklist[item.key] ?? null
      }));
    },
    visitHygieneMissing() {
      return this.visitHygieneItems.filter((item) => item.required && item.value !== true);
    },
    visitTotalAdded() {
      return (this.visitForm?.items || []).reduce((total, item) => total + Number(item.qty_added || 0), 0);
    },
    visitTotalWithdrawn() {
      return (this.visitForm?.items || []).reduce(
        (total, item) => total + Number(item.qty_withdrawn_expired || 0) + Number(item.qty_withdrawn_damaged || 0),
        0
      );
    },
    visitHasWithdrawals() {
      return this.visitTotalWithdrawn > 0;
    },
    visitPhotoReady() {
      return Boolean(this.visitPhotoFile || this.visitForm?.photo_evidence_url);
    },
    visitNeedsEvidence() {
      return this.visitIsThermalAbort || this.visitHasWithdrawals;
    },
    pendingVisitCount() {
      return this.pendingVisitMutations.filter((item) => item.status === RESTOCK_VISIT_PENDING).length;
    },
    pendingIncidentCount() {
      return this.pendingIncidentMutations.filter((item) => item.status === RESTOCKER_INCIDENT_PENDING).length;
    },
    conflictIncidentCount() {
      return this.pendingIncidentMutations.filter((item) => item.status === RESTOCKER_INCIDENT_CONFLICT).length;
    },
    /**
     * Causas compatibles con la categoría y el motivo L1 del aviso (H-36-08).
     *
     * El catálogo completo nunca llega al desplegable: se descartan las causas
     * de otra categoría y, cuando el ticket trae un motivo L1, se reduce a la
     * pareja semilla de ese motivo. Un ticket histórico sin motivo conserva las
     * alternativas de su categoría, pero la primera ya es coherente.
     */
    l1ResolveCauseOptions() {
      const category = String(this.l1ResolveIncident?.category || '').trim().toUpperCase();
      if (!category) return [];

      const causes = (Array.isArray(this.l1TaxonomyCatalog) ? this.l1TaxonomyCatalog : [])
        .filter((cause) => cause
          && cause.is_active !== false
          && String(cause.category || '').trim().toUpperCase() === category);
      if (causes.length === 0) return [];

      const issueType = String(this.l1ResolveIncident?.level1_issue_type || '').trim().toUpperCase();
      const definition = LEVEL1_ISSUE_TYPES.find((row) => row.value === issueType);
      if (!definition) return causes;

      const seeded = causes.filter((cause) => String(cause.code || '').toUpperCase() === definition.rootCauseCode);
      return seeded.length > 0 ? seeded : causes;
    },
    l1ResolveSolutions() {
      const cause = this.l1ResolveCauseOptions.find(
        (row) => Number(row.id) === Number(this.l1ResolveForm.root_cause_id)
      );
      return Array.isArray(cause?.solutions) ? cause.solutions : [];
    },
    conflictVisitCount() {
      return this.pendingVisitMutations.filter((item) => item.status === RESTOCK_VISIT_CONFLICT).length;
    },
    cashRestockerId() {
      return this.visitRestockerId;
    },
    pendingCashCount() {
      return this.pendingCashMutations.filter((item) => item.status === CASH_COLLECTION_PENDING).length;
    },
    conflictCashCount() {
      return this.pendingCashMutations.filter((item) => item.status === CASH_COLLECTION_CONFLICT).length;
    },
    cashContextIsVisit() {
      return this.cashContext === 'VISIT';
    },
    cashModalMachine() {
      return this.cashMachine || this.visitMachine || null;
    },
    cashMachineHasReception() {
      return this.cashModalMachine?.has_physical_reception === true;
    },
    cashPendingRefunds() {
      return this.machinePendingRefunds(this.cashModalMachine);
    },
    cashSelectedRefund() {
      const id = Number(this.cashForm?.linked_refund_request_id || 0);
      if (id < 1) return null;
      return this.cashPendingRefunds.find((refund) => Number(refund.id) === id) || null;
    },
    cashDeliveryAmount() {
      const value = Number(this.cashForm?.reception_cash_delivered_eur || 0);
      return Number.isFinite(value) ? value : 0;
    },
    visitCashConfigured() {
      return this.visitCashEnabled && String(this.visitCashForm?.bag_seal_code || '').trim() !== '';
    },

    // ── Módulo 37 · Hoja de ruta efectiva por bloques (T-RRP-12) ────────
    routePlanStops() {
      return Array.isArray(this.routePlan?.stops) ? this.routePlan.stops : [];
    },
    routePlanSummary() {
      return {
        pending_stops_count: 0,
        pending_machines_count: 0,
        completed_machines_count: 0,
        skipped_machines_count: 0,
        blocked_machines_count: 0,
        fefo_alerts_count: 0,
        total_distance_km: null,
        unmapped_stops_count: 0,
        ...(this.routePlan?.summary || {})
      };
    },
    routeBlocks() {
      return ROUTE_BLOCKS.map((block) => ({
        ...block,
        stops: this.routePlanStops.filter((stop) => String(stop.priority_block || 'SCHEDULED_CADENCE') === block.key)
      }));
    },
    routePlanCompleted() {
      return Array.isArray(this.routePlan?.completed_stops) ? this.routePlan.completed_stops : [];
    },
    routePlanSkipped() {
      return Array.isArray(this.routePlan?.skipped_stops) ? this.routePlan.skipped_stops : [];
    },
    routePlanBlocked() {
      return Array.isArray(this.routePlan?.blocked_stops) ? this.routePlan.blocked_stops : [];
    },
    routePlanHasAny() {
      return this.routePlanStops.length > 0
        || this.routePlanCompleted.length > 0
        || this.routePlanSkipped.length > 0
        || this.routePlanBlocked.length > 0;
    },
    pendingBatchRecallMachines() {
      return Array.isArray(this.batchRecallPending?.machines) ? this.batchRecallPending.machines : [];
    },
    pendingBatchRecallVanTargets() {
      return Array.isArray(this.batchRecallPending?.van_targets) ? this.batchRecallPending.van_targets : [];
    },
    hasPendingBatchRecalls() {
      return this.pendingBatchRecallMachines.length > 0 || this.pendingBatchRecallVanTargets.length > 0;
    },
    routePlanOriginLabel() {
      const origin = this.routePlan?.origin;
      if (!origin) return 'Sin origen';
      if (origin.source === 'GPS') return 'GPS móvil';
      return origin.address || 'Base Central';
    },
    routePlanDistanceLabel() {
      const distance = this.routePlanSummary.total_distance_km;
      return this.formatDistanceKm(distance);
    },
    pendingRouteOverrideCount() {
      return this.pendingRouteOverrides.filter((item) => item.status === RESTOCK_ROUTE_OVERRIDE_PENDING).length;
    },
    routeOverrideConflictCount() {
      return this.pendingRouteOverrides.filter((item) => item.status === RESTOCK_ROUTE_OVERRIDE_CONFLICT).length;
    },
    skipReasonOptions() {
      return Object.entries(ROUTE_SKIP_REASON_LABELS).map(([value, label]) => ({ value, label }));
    },
    skipRouteFefoWarning() {
      const stop = this.skipRouteStop;
      if (!stop || !this.routeStopHasFefo(stop)) return null;

      const affected = (Array.isArray(stop.machines) ? stop.machines : [])
        .filter((machine) => this.routeMachineHasFefo(machine));
      const dates = affected
        .map((machine) => machine.earliest_fefo_expiration_date || stop.earliest_fefo_expiration_date || null)
        .filter(Boolean)
        .sort();
      const machineCodes = [...new Set(affected.map((machine) => machine.machine_code).filter(Boolean))];
      const hasExpiredBatch = affected.some((machine) => machine.has_expired_cold_batch === true);

      return {
        title: hasExpiredBatch ? 'Perecedero caducado' : 'Alerta FEFO activa',
        message: hasExpiredBatch
          ? 'Esta parada tiene género refrigerado ya caducado. La omisión encolará una alerta sanitaria crítica y la máquina quedará marcada como EXPIRED hasta la retirada.'
          : 'Esta parada tiene género refrigerado con caducidad próxima o vencida. La omisión encolará una alerta sanitaria crítica para Coordinación.',
        has_expired_batch: hasExpiredBatch,
        earliest_fefo_expiration_date: dates[0] || null,
        machine_codes: machineCodes,
        machine_codes_label: machineCodes.join(', ')
      };
    },
    filteredRouteBlocks() {
      const blocks = this.routeBlocks;
      if (this.routeBlockFilter === 'fefo') return blocks.filter((block) => block.key === 'FEFO_SANITARY');
      if (this.routeBlockFilter === 'l1') return blocks.filter((block) => block.key === 'DEMAND_L1_STOCKOUT');
      if (this.routeBlockFilter === 'cadence') return blocks.filter((block) => block.key === 'SCHEDULED_CADENCE');
      return blocks;
    },
    filteredRouteStopsCount() {
      return this.filteredRouteBlocks.reduce((total, block) => total + (block.stops?.length || 0), 0);
    },
    pendingDexCount() {
      return (this.pendingDexMutations || []).filter((item) => item.status === DEX_AUDIT_PENDING).length;
    },
    conflictDexCount() {
      return (this.pendingDexMutations || []).filter((item) => item.status === DEX_AUDIT_CONFLICT).length;
    },
    pendingUsageWearCount() {
      return (this.pendingUsageWearMutations || []).filter((item) => item.status === USAGE_WEAR_PENDING).length;
    },
    conflictUsageWearCount() {
      return (this.pendingUsageWearMutations || []).filter((item) => item.status === USAGE_WEAR_CONFLICT).length;
    },
    moreSheetMachineBlocked() {
      const machine = this.moreSheetContext?.machine;
      return Boolean(machine) && !this.machineCanRestock(machine);
    },
    offlineQueueRows() {
      return [
        { key: 'visits', label: 'Visitas', pending: this.pendingVisitCount, conflicts: this.conflictVisitCount, message: this.visitSyncMessage, error: this.visitSyncError },
        { key: 'cash', label: 'Recaudaciones', pending: this.pendingCashCount, conflicts: this.conflictCashCount, message: this.cashSyncMessage, error: this.cashSyncError },
        { key: 'incidents', label: 'Avisos L1', pending: this.pendingIncidentCount, conflicts: this.conflictIncidentCount, message: this.incidentSyncMessage, error: this.incidentSyncError },
        { key: 'route_overrides', label: 'Omisiones de ruta', pending: this.pendingRouteOverrideCount, conflicts: this.routeOverrideConflictCount, message: this.routeOverrideSyncMessage, error: this.routeOverrideSyncError },
        { key: 'dex', label: 'Auditorías .dex', pending: this.pendingDexCount, conflicts: this.conflictDexCount, message: this.dexSyncMessage, error: this.dexSyncError },
        { key: 'usage_wear', label: 'Contadores de ciclos', pending: this.pendingUsageWearCount, conflicts: this.conflictUsageWearCount, message: this.usageWearSyncMessage, error: this.usageWearSyncError }
      ];
    },
    totalOfflineCount() {
      return this.offlineQueueRows.reduce((total, row) => total + row.pending + row.conflicts, 0);
    },
    visitSlotAlertsCount() {
      const items = Array.isArray(this.visitForm?.items) ? this.visitForm.items : [];
      return items.filter((item) => this.visitItemHasAlert(item)).length;
    },
    visitVisibleItems() {
      const items = Array.isArray(this.visitForm?.items) ? this.visitForm.items : [];
      if (this.visitSlotFilter === 'alerts') {
        return items.filter((item) => this.visitItemHasAlert(item));
      }
      return items;
    },
    isVisitDirty() {
      const form = this.visitForm || {};
      const hygiene = Object.values(form.hygiene_checklist || {}).some((value) => value === true);
      const itemsMoved = (Array.isArray(form.items) ? form.items : []).some((item) => (
        Number(item?.qty_added || 0) > 0
        || this.visitItemWithdrawn(item) > 0
        || String(item?.loaded_batch_code || '') !== String(this.visitInitialBatchCodes?.[item?.slot_code] ?? '')
      ));
      return String(form.cabin_temp_celsius ?? '').trim() !== ''
        || form.precautionary_seal_applied === true
        || Boolean(this.visitPhotoFile || form.photo_evidence_url)
        || String(form.internal_notes || '').trim() !== ''
        || hygiene
        || this.visitCashEnabled === true
        || itemsMoved;
    },
    isCashDirty() {
      const form = this.cashForm || {};
      return String(form.bag_seal_code || '').trim() !== ''
        || String(form.sales_counter_reading ?? '').trim() !== ''
        || Number(form.change_tubes_loaded_eur || 0) > 0
        || form.is_counter_reset === true
        || String(form.counter_reset_notes || '').trim() !== ''
        || Number(form.reception_cash_delivered_eur || 0) > 0
        || String(form.receptionist_name || '').trim() !== ''
        || String(form.route_notes || '').trim() !== '';
    },
    isReconcileDirty() {
      if (this.reconcileLoadingBaseline === null || this.reconcileLoadingBaseline === undefined) {
        return false;
      }
      return reconcileDraftSnapshot(this.reconcileLoadingForm) !== this.reconcileLoadingBaseline;
    },
    isL1ResolveDirty() {
      const form = this.l1ResolveForm || {};
      const base = this.l1ResolveBaseline || { root_cause_id: '', standard_solution_id: '' };
      return String(form.diagnosis || '').trim() !== ''
        || String(form.action || '').trim() !== ''
        || String(form.root_cause_id ?? '') !== String(base.root_cause_id ?? '')
        || String(form.standard_solution_id ?? '') !== String(base.standard_solution_id ?? '');
    },
    isEscalateDirty() {
      const form = this.escalateForm || {};
      const base = this.escalateBaseline || { category: 'ELECTRICAL_OFF', workshop_internal_note: '' };
      return String(form.workshop_internal_note || '').trim() !== String(base.workshop_internal_note || '').trim()
        || String(form.category || 'ELECTRICAL_OFF') !== String(base.category || 'ELECTRICAL_OFF')
        || Boolean(this.escalatePhotoFile || form.photo_evidence_url);
    },
    isSkipRouteDirty() {
      const form = this.skipRouteForm || {};
      return String(form.reason_text || '').trim() !== ''
        || String(form.skip_reason_code || 'LOCATION_CLOSED') !== 'LOCATION_CLOSED';
    },
    isDexDirty() {
      return Boolean(this.dexFile || this.dexPreview);
    },
    isUsageReadingDirty() {
      const form = this.usageReadingForm || {};
      return String(form.counter_value ?? '').trim() !== ''
        || form.is_counter_reset === true
        || String(form.counter_reset_notes || '').trim() !== '';
    }
  },
  mounted() {
    if (this.isAuthenticated) {
      this.loadMyRoute();
      this.loadShiftStatus();
      this.loadPendingBatchRecalls();
      this.loadPendingVisitQueue();
      this.loadPendingCashQueue();
      this.loadPendingIncidentQueue();
      this.loadPendingDexQueue();
      this.loadPendingUsageWearQueue();
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.visitOnlineHandler = () => {
        if (!this.navigatorOnline) return;
        // Las omisiones de ruta se drenan después de las visitas M34: una
        // visita completada puede convertir la omisión en un 409 definitivo.
        this.syncPendingVisits().then(() => this.syncPendingRouteOverrides());
        this.syncPendingCashCollections();
        this.syncPendingIncidentMutations();
        this.syncPendingDexAudits();
        this.syncPendingUsageWear();
      };
      window.addEventListener('online', this.visitOnlineHandler);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this.modalKeydownHandler = (event) => this.handleModalKeydown(event);
      document.addEventListener('keydown', this.modalKeydownHandler);
    }
  },
  beforeUnmount() {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function' && this.visitOnlineHandler) {
      window.removeEventListener('online', this.visitOnlineHandler);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function' && this.modalKeydownHandler) {
      document.removeEventListener('keydown', this.modalKeydownHandler);
    }
    this.stopShiftClock();
  },
  methods: {
    formatDateTime,
    ...shiftClockMethods,

    /** Navegación de una mano y hojas contextuales (M48, T-M48-03, D1, D3). */
    selectSection(section) {
      if (['route', 'van', 'l1', 'more'].includes(section)) {
        this.activeSection = section;
      }
    },
    setRouteBlockFilter(filter) {
      if (['all', 'fefo', 'l1', 'cadence'].includes(filter)) {
        this.routeBlockFilter = filter;
      }
    },
    resetRouteBlockFilter() {
      this.routeBlockFilter = 'all';
    },
    openSheet(sheet) {
      if (['more', 'shift', 'offline'].includes(sheet)) {
        this.activeSheet = sheet;
      }
    },
    closeSheet() {
      this.activeSheet = null;
      this.moreSheetContext = { machine: null, stop: null };
    },
    handleModalKeydown(event) {
      if (!event || event.key == null) return;
      if (event.key === 'Escape') {
        this.handleModalEscape(event);
        return;
      }
      if (event.key === 'Tab' && this.showDexModal) {
        this.trapDexFocus(event);
      }
    },
    handleModalEscape(event) {
      const layers = [
        { visible: () => this.showDexModal, blocked: () => this.isSkippingRoute === true || this.isDexDirty === true, close: () => this.closeDexModal() },
        { visible: () => this.showEscalateModal, blocked: () => this.isEscalating === true || this.isEscalateDirty === true, close: () => this.closeEscalateModal() },
        { visible: () => this.showCashReceiptModal, blocked: () => false, close: () => this.closeCashReceipt() },
        { visible: () => this.showCashModal, blocked: () => this.cashSubmitting === true || this.isCashDirty === true, close: () => this.cancelCashModal() },
        { visible: () => this.showSkipRouteModal, blocked: () => this.isSkippingRoute === true || this.isSkipRouteDirty === true, close: () => this.closeSkipRouteModal() },
        { visible: () => this.showL1ResolveModal, blocked: () => this.isResolvingL1 === true || this.isL1ResolveDirty === true, close: () => this.closeL1ResolveModal() },
        { visible: () => this.showReconcileLoadingModal, blocked: () => this.isReconcilingLoading === true || this.isReconcileDirty === true, close: () => this.closeReconcileLoadingModal() },
        { visible: () => this.showUsageReadingModal, blocked: () => this.usageReadingSubmitting === true || this.isUsageReadingDirty === true, close: () => this.closeUsageReading() },
        { visible: () => this.showVisitModal, blocked: () => this.visitSubmitting === true || this.isVisitDirty === true, close: () => this.closeVisitAssistant() },
        { visible: () => this.showPlanogramModal, blocked: () => false, close: () => this.closePlanogram() },
        { visible: () => this.showMyHoursModal, blocked: () => false, close: () => this.closeMyHours() },
        { visible: () => this.activeSheet !== null && this.activeSheet !== undefined && this.activeSheet !== '', blocked: () => false, close: () => this.closeSheet() }
      ];
      const top = layers.find((layer) => layer.visible());
      if (!top) return false;
      if (typeof event?.preventDefault === 'function') event.preventDefault();
      if (top.blocked()) return true;
      top.close();
      return true;
    },
    visitItemHasAlert(item) {
      if (!item) return false;
      const status = String(item.slot_expiry_status ?? 'OK');
      return status !== 'OK' || Number(item.qty_before || 0) === 0;
    },
    setVisitSlotFilter(filter) {
      if (filter === 'all' || filter === 'alerts') {
        this.visitSlotFilter = filter;
      }
    },
    handleVisitBackdrop() {
      if (this.isVisitDirty) return;
      this.closeVisitAssistant();
    },
    handleCashBackdrop() {
      if (this.isCashDirty) return;
      this.cancelCashModal();
    },
    handleReconcileBackdrop() {
      if (this.isReconcileDirty) return;
      this.closeReconcileLoadingModal();
    },
    handleL1ResolveBackdrop() {
      if (this.isL1ResolveDirty) return;
      this.closeL1ResolveModal();
    },
    handleEscalateBackdrop() {
      if (this.isEscalateDirty) return;
      this.closeEscalateModal();
    },
    handleSkipRouteBackdrop() {
      if (this.isSkipRouteDirty) return;
      this.closeSkipRouteModal();
    },
    handleDexBackdrop() {
      if (this.isDexDirty) return;
      this.closeDexModal();
    },
    handleUsageBackdrop() {
      if (this.isUsageReadingDirty) return;
      this.closeUsageReading();
    },
    openMoreSheet(machine, stop = null) {
      this.moreSheetContext = { machine: machine || null, stop: stop || null };
      this.activeSheet = 'more';
    },
    routeStopNavigationUrl(stop) {
      if (!this.routeStopHasGps(stop)) return '';
      if (stop?.navigation_url) return String(stop.navigation_url);
      return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(stop.latitude)},${encodeURIComponent(stop.longitude)}`;
    },
    openStopNavigation(stop) {
      const url = this.routeStopNavigationUrl(stop);
      if (!url || typeof window === 'undefined' || typeof window.open !== 'function') return;
      window.open(url, '_blank', 'noopener');
    },
    async syncAllOffline() {
      if (this.isSyncingAllOffline) return;
      this.isSyncingAllOffline = true;
      this.offlineSyncMessage = '';
      this.offlineSyncError = '';
      const steps = [
        { label: 'Visitas', run: () => this.syncPendingVisits() },
        { label: 'Omisiones de ruta', run: () => this.syncPendingRouteOverrides() },
        { label: 'Recaudaciones', run: () => this.syncPendingCashCollections() },
        { label: 'Avisos L1', run: () => this.syncPendingIncidentMutations() },
        { label: 'Auditorías .dex', run: () => this.syncPendingDexAudits() },
        { label: 'Contadores de ciclos', run: () => this.syncPendingUsageWear() }
      ];
      const failed = [];
      try {
        for (const step of steps) {
          try {
            await step.run();
          } catch (error) {
            failed.push(step.label);
          }
        }
        const remaining = this.totalOfflineCount;
        this.offlineSyncMessage = remaining === 0
          ? 'Sincronización completada. No quedan elementos locales pendientes.'
          : `Sincronización completada. Quedan ${remaining} elemento(s) pendientes o en conflicto.`;
        if (failed.length > 0) {
          this.offlineSyncError = `No se pudieron drenar: ${failed.join(', ')}.`;
        }
      } finally {
        this.isSyncingAllOffline = false;
      }
    },

    /**
     * Acceso del reponedor (RF-04.1). El rol se comprueba en el cliente y el
     * servidor vuelve a imponerlo en cada petición: esta vista no es la frontera
     * de seguridad, solo evita montar una consola que el token no autoriza.
     */
    async handleLogin() {
      if (!this.loginEmail.trim() || !this.loginPassword.trim()) {
        this.loginError = 'Por favor, introduce correo electrónico y contraseña.';
        return;
      }

      this.loginError = '';
      this.isLoggingIn = true;
      try {
        const response = await api.auth.internalLogin(this.loginEmail.trim(), this.loginPassword);
        if (response?.user?.role !== 'RESTOCKER') {
          store.clearSession();
          this.loginError = 'Acceso denegado: esta vista es exclusiva de Cargadores / Reponedores de Ruta.';
          return;
        }

        store.setInternalSession(response.user, response.token, response.chat_token);
        this.loginEmail = '';
        this.loginPassword = '';
        await this.loadMyRoute();
        await this.loadShiftStatus();
        await this.loadPendingBatchRecalls();
      } catch (err) {
        this.loginError = err?.message || 'Credenciales incorrectas o usuario reponedor inactivo.';
      } finally {
        this.isLoggingIn = false;
      }
    },

    /** Bootstrap móvil: perfil, zonas, turno y estado base de la ruta (D1). */
    async loadMyRoute() {
      this.isLoading = true;
      this.loadError = '';
      try {
        const response = await api.get('/restocker/my-route');
        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        this.restocker = data.restocker || null;
        this.zones = {
          primary_zone: data.zones?.primary_zone || null,
          backup_zones: Array.isArray(data.zones?.backup_zones) ? data.zones.backup_zones : []
        };
        this.routeStops = Array.isArray(data.route_stops) ? data.route_stops : [];
        this.routePlan = data.route_plan && typeof data.route_plan === 'object' ? data.route_plan : null;
        this.routeServiceDate = String(data.service_date || this.routeToday()).slice(0, 10);
        this.routeSnapshotRestored = false;
        this.machines = Array.isArray(data.machines) ? data.machines : [];
        this.assignedL1Incidents = Array.isArray(data.assigned_l1_incidents) ? data.assigned_l1_incidents : [];
        this.l1TaxonomyCatalog = Array.isArray(data.l1_taxonomy_catalog) ? data.l1_taxonomy_catalog : [];
        this.siteCoincidence = data.site_coincidence && typeof data.site_coincidence === 'object'
          ? data.site_coincidence
          : {};
        this.activeLoadingOrder = data.active_loading_order || null;
        this.lastReconciledOrder = data.last_reconciled_order || null;
        this.vanProductStocks = Array.isArray(data.van_product_stocks) ? data.van_product_stocks : [];
        this.recentVisits = Array.isArray(data.recent_visits) ? data.recent_visits.slice(0, 5) : [];
        this.pendingReceptionRefunds = Array.isArray(data.pending_reception_refunds)
          ? data.pending_reception_refunds
          : [];
        this.recentCashCollections = (Array.isArray(data.recent_cash_collections)
          ? data.recent_cash_collections
          : []).map((row) => this.sanitizeCashCollection(row)).filter(Boolean);
        this.cashRouteSummary = data.cash_route_summary && typeof data.cash_route_summary === 'object'
          ? { ...blankCashRouteSummary(), ...data.cash_route_summary }
          : blankCashRouteSummary();
        this.vanStockKpis = data.van_stock_kpis && typeof data.van_stock_kpis === 'object'
          ? data.van_stock_kpis
          : this.vanStockKpis;
        this.hasExpiredVanLots = data.has_expired_van_lots === true
          || Number(this.vanStockKpis.expired_lots || 0) > 0;
        this.applyShiftResponse(data.shift || {}, 'OFF_SHIFT');
        await this.loadPendingVisitQueue();
        await this.loadPendingCashQueue();
        await this.loadPendingRouteOverrides();
        if (this.routePlan) {
          await this.persistRouteSnapshot();
        }
      } catch (err) {
        const offline = this.isNetworkFailure(err);
        const snapshot = await this.restoreRouteSnapshot();
        if (snapshot) {
          this.routePlan = snapshot.route_plan;
          this.routeServiceDate = String(snapshot.service_date || '').slice(0, 10);
          this.routeSnapshotRestored = true;
          this.loadError = offline
            ? 'Sin conexión: mostrando la última ruta guardada para hoy.'
            : 'No se pudo actualizar la ruta. Mostrando la copia guardada de hoy.';
        } else {
          this.loadError = err?.message || 'No se pudo cargar tu ruta de reposición.';
        }
      } finally {
        this.isLoading = false;
      }
    },

    /** Fecha civil de la ruta en la zona operativa de VendGuard. */
    routeToday() {
      return routeTodayIso();
    },

    ensureRouteOverrideQueue() {
      if (!this.routeOverrideQueue) {
        this.routeOverrideQueue = new RestockRouteOverrideOfflineQueue();
      }
      return this.routeOverrideQueue;
    },

    async loadPendingRouteOverrides() {
      const restockerId = this.visitRestockerId;
      if (!restockerId) {
        this.pendingRouteOverrides = [];
        return;
      }
      try {
        this.pendingRouteOverrides = await this.ensureRouteOverrideQueue().list(restockerId);
      } catch (error) {
        this.pendingRouteOverrides = [];
        this.routeOverrideSyncError = error?.message || 'No se pudo leer la cola local de omisiones.';
      }
    },

    async persistRouteSnapshot() {
      const restockerId = this.visitRestockerId;
      if (!restockerId || !this.routePlan) return;
      try {
        await this.ensureRouteOverrideQueue().saveSnapshot(
          restockerId,
          this.routeServiceDate || this.routeToday(),
          this.routePlan
        );
      } catch (error) {
        this.routeOverrideSyncError = error?.message || 'No se pudo guardar la copia local de la ruta.';
      }
    },

    async restoreRouteSnapshot() {
      const restockerId = this.visitRestockerId;
      if (!restockerId) return null;
      try {
        return await this.ensureRouteOverrideQueue().loadSnapshot(restockerId, this.routeToday());
      } catch (error) {
        return null;
      }
    },

    routeMachineHasFefo(machine) {
      return machine?.has_fefo_alert === true || machine?.has_expired_cold_batch === true;
    },

    routeStopHasFefo(stop) {
      return (stop?.machines || []).some((machine) => this.routeMachineHasFefo(machine));
    },

    routeMachineHasL1(machine) {
      return Boolean(machine?.active_l1_incident)
        || (machine?.triggers || []).includes('L1_INCIDENT');
    },

    routeMachineHasEmptySlots(machine) {
      return Number(machine?.empty_slots_count || 0) > 0;
    },

    routeMachineIsReassigned(machine) {
      return machine?.is_temporary_reassignment === true
        || (machine?.triggers || []).includes('INCOMING_REASSIGNMENT');
    },

    routeMachineBadges(machine) {
      const triggers = [...new Set(
        (Array.isArray(machine?.triggers) ? machine.triggers : [])
          .map((value) => String(value || '').toUpperCase())
          .filter(Boolean)
      )];
      const hasFefo = this.routeMachineHasFefo(machine) || triggers.includes('FEFO_ALERT');
      const hasL1 = this.routeMachineHasL1(machine);
      const hasEmpty = this.routeMachineHasEmptySlots(machine) || triggers.includes('EMPTY_SLOT');
      const isReassigned = this.routeMachineIsReassigned(machine);
      const emptyCount = Number(machine?.empty_slots_count || 0);
      const badges = [];
      if (hasFefo) {
        badges.push({ key: 'fefo', label: 'FEFO', badgeClass: 'vg-badge vg-badge-danger' });
      }
      if (machine?.has_expired_cold_batch) {
        badges.push({ key: 'expired', label: 'Lote vencido', badgeClass: 'vg-badge vg-badge-danger' });
      }
      if (hasL1) {
        badges.push({ key: 'l1', label: 'L1', badgeClass: 'vg-badge vg-badge-warning' });
      }
      if (hasEmpty) {
        badges.push({
          key: 'empty',
          label: emptyCount > 0 ? `qty=0 · ${emptyCount}` : 'qty=0',
          badgeClass: 'vg-badge vg-badge-warning'
        });
      }
      if (isReassigned) {
        badges.push({ key: 'reassigned', label: 'Desvío entrante', badgeClass: 'vg-badge vg-badge-info' });
      }
      const representedByBadge = new Set([
        'FEFO_ALERT', 'L1_INCIDENT', 'EMPTY_SLOT', 'INCOMING_REASSIGNMENT'
      ]);
      triggers.forEach((trigger) => {
        if (representedByBadge.has(trigger)) return;
        badges.push({
          key: 'trigger-' + trigger,
          label: this.routeTriggerLabel(trigger),
          badgeClass: 'vg-badge vg-badge-neutral'
        });
      });
      return badges;
    },

    routeStopHasGps(stop) {
      return stop?.has_valid_coordinates !== false
        && Number.isFinite(Number(stop?.latitude))
        && Number.isFinite(Number(stop?.longitude));
    },

    routeTimeWindowLabel(value) {
      return ROUTE_TIME_WINDOW_LABELS[String(value || '').toUpperCase()] || 'Sin franja';
    },

    routeTriggerLabel(value) {
      return ROUTE_TRIGGER_LABELS[String(value || '').toUpperCase()] || String(value || '—');
    },

    routeBlockLabel(key) {
      const block = ROUTE_BLOCKS.find((row) => row.key === key);
      return block ? `Bloque ${block.order} · ${block.label}` : 'Bloque · Cadencia programada';
    },

    routeBlockBadgeClass(key) {
      if (key === 'FEFO_SANITARY') return 'vg-badge vg-badge-danger';
      if (key === 'DEMAND_L1_STOCKOUT') return 'vg-badge vg-badge-warning';
      return 'vg-badge vg-badge-neutral';
    },

    routeFormatDate(value) {
      if (!value) return '';
      return this.formatShiftDate(String(value).slice(0, 10));
    },

    routeMachineAsMachine(machine, stop) {
      return {
        id: machine?.machine_id,
        code: machine?.machine_code,
        machine_code: machine?.machine_code,
        model: machine?.model || machine?.machine_model || null,
        machine_type: machine?.machine_type,
        location_id: stop?.location_id,
        location_name: stop?.location_name,
        address: stop?.address,
        zone_name: null,
        sanitary_status: 'OK',
        can_restock: true,
        ...machine
      };
    },

    visitMachineContextLabel() {
      const machine = this.visitMachine;
      if (!machine) return '';
      const machineModel = machine.model || this.machineTypeLabel(machine.machine_type);
      return [machineModel, machine.location_name, machine.zone_name]
        .map((part) => String(part || '').trim())
        .filter(Boolean)
        .join(' · ');
    },

    openRouteMap() {
      if (!this.routePlan) return;
      this.showRouteMapModal = true;
    },

    // ── Módulo 41 · Retirada sanitaria de lotes (T-BRC-13) ──────────────
    async loadPendingBatchRecalls() {
      if (typeof api.restocker?.getPendingBatchRecalls !== 'function') return;
      this.batchRecallLoading = true;
      this.batchRecallError = '';
      try {
        const response = await api.restocker.getPendingBatchRecalls();
        const data = response?.data && typeof response.data === 'object'
          ? response.data
          : (response || {});
        this.batchRecallPending = {
          machines: Array.isArray(data.machines) ? data.machines : [],
          van_targets: Array.isArray(data.van_targets) ? data.van_targets : [],
          total: Number(data.total || 0)
        };
      } catch (error) {
        this.batchRecallError = error?.message || 'No se pudieron cargar las retiradas sanitarias pendientes.';
      } finally {
        this.batchRecallLoading = false;
      }
    },
    batchRecallTargetsForMachine(machineId) {
      const id = Number(machineId);
      return this.pendingBatchRecallMachines.filter((target) => Number(target.machine_id) === id);
    },
    batchRecallRequiresTechnician(machineId) {
      const targets = this.batchRecallTargetsForMachine(machineId);
      return targets.length > 0
        && !targets.some((target) => target.quarantine_applied_by_recall === true);
    },
    batchRecallCampaignsLabel(machineId) {
      const codes = this.batchRecallTargetsForMachine(machineId)
        .map((target) => target.campaign?.recall_code)
        .filter(Boolean);
      return [...new Set(codes)].join(' · ');
    },
    openBatchRecallMachine(machine, stop = null) {
      const machineId = Number(machine?.machine_id ?? machine?.id ?? 0);
      const targets = this.batchRecallTargetsForMachine(machineId);
      if (machineId < 1 || targets.length === 0) return;

      this.batchRecallMode = 'machine';
      this.batchRecallMachine = this.routeMachineAsMachine(machine, stop);
      this.batchRecallTargets = targets.map((target) => ({
        id: target.id,
        campaign_id: target.campaign_id,
        recall_code: target.campaign?.recall_code || '',
        batch_code: target.campaign?.batch_code || '',
        product_name: target.campaign?.product_name_snapshot || '',
        estimated_affected_units: target.estimated_affected_units,
        quarantine_applied_by_recall: target.quarantine_applied_by_recall === true,
        status: target.status
      }));
      this.batchRecallVanTarget = null;
      this.batchRecallResult = null;
      this.showBatchRecallModal = true;
    },
    openBatchRecallVan(target) {
      if (!target?.id) return;
      this.batchRecallMode = 'van';
      this.batchRecallVanTarget = target;
      this.batchRecallMachine = null;
      this.batchRecallTargets = [];
      this.batchRecallResult = null;
      this.showBatchRecallModal = true;
    },
    handleBatchRecallCompleted(result) {
      this.batchRecallResult = result || null;
      this.showBatchRecallModal = false;
      const recordId = Number(result?.spoilage_record?.id ?? 0);
      if (recordId > 0) {
        this.recallOfficialActRecordId = recordId;
      }
      this.loadPendingBatchRecalls();
    },
    openRecallOfficialAct(recordId) {
      const id = Number(recordId ?? this.recallOfficialActRecordId ?? 0);
      if (id < 1) return;
      this.recallOfficialActRecordId = id;
      this.showRecallOfficialActModal = true;
    },

    openSkipRouteModal(machine, stop, event = null) {
      this.closeSheet();
      if (!machine?.machine_id || !stop) return;
      const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
      this.skipRouteTrigger = event?.currentTarget || activeElement || null;
      this.skipRouteMachine = machine;
      this.skipRouteStop = stop;
      this.skipRouteForm = {
        ...blankRouteSkipForm(),
        service_date: this.routeServiceDate || this.routeToday(),
        client_mutation_id: createClientMutationId()
      };
      this.skipRouteError = '';
      this.skipRouteSuccess = '';
      this.showSkipRouteModal = true;

      const focusFirstControl = () => this.focusSkipRouteClose();
      if (typeof this.$nextTick === 'function') this.$nextTick(focusFirstControl);
      else focusFirstControl();
    },

    focusSkipRouteClose() {
      const closeButton = this.$refs?.skipRouteCloseButton;
      if (closeButton && typeof closeButton.focus === 'function') closeButton.focus();
    },

    restoreSkipRouteFocus() {
      const trigger = this.skipRouteTrigger;
      this.skipRouteTrigger = null;
      if (!trigger || typeof trigger.focus !== 'function') return;

      const focusTrigger = () => {
        if (trigger.isConnected === false) return;
        trigger.focus();
      };
      if (typeof this.$nextTick === 'function') this.$nextTick(focusTrigger);
      else focusTrigger();
    },

    handleSkipRouteKeydown(event) {
      if (!this.showSkipRouteModal || event?.key !== 'Escape') return;
      this.handleModalEscape(event);
    },

    resetSkipRouteDraft() {
      this.skipRouteForm = blankRouteSkipForm();
    },

    closeSkipRouteModal() {
      if (this.isSkippingRoute) return;
      this.showSkipRouteModal = false;
      this.skipRouteMachine = null;
      this.skipRouteStop = null;
      this.skipRouteError = '';
      this.skipRouteSuccess = '';
      this.resetSkipRouteDraft();
      this.restoreSkipRouteFocus();
    },

    routeReasonText() {
      return String(this.skipRouteForm?.reason_text || '').replace(/\s+/g, ' ').trim();
    },

    routeReasonBlockCount() {
      const text = this.routeReasonText();
      return text === '' ? 0 : text.split(' ').filter(Boolean).length;
    },

    validateSkipRoute() {
      this.skipRouteError = '';
      const reason = this.routeReasonText();
      if (!this.skipRouteMachine?.machine_id) {
        this.skipRouteError = 'Selecciona una máquina de la ruta antes de omitir la parada.';
        return false;
      }
      if (reason.length < 20) {
        this.skipRouteError = `El motivo debe tener al menos 20 caracteres reales (llevas ${reason.length}).`;
        return false;
      }
      if (reason.length > 500) {
        this.skipRouteError = `El motivo no puede superar 500 caracteres reales (llevas ${reason.length}).`;
        return false;
      }
      if (this.routeReasonBlockCount() < 3) {
        this.skipRouteError = 'El motivo debe contener al menos 3 bloques de texto para quedar auditado.';
        return false;
      }
      return true;
    },

    buildSkipRoutePayload() {
      return {
        service_date: this.routeServiceDate || this.routeToday(),
        skip_reason_code: this.skipRouteForm.skip_reason_code,
        reason_text: this.routeReasonText(),
        client_mutation_id: this.skipRouteForm.client_mutation_id,
        client_occurred_at: new Date().toISOString()
      };
    },

    async submitSkipRoute() {
      if (this.isSkippingRoute || !this.validateSkipRoute()) return;
      const machine = this.skipRouteMachine;
      const stop = this.skipRouteStop;
      const payload = this.buildSkipRoutePayload();
      this.isSkippingRoute = true;
      try {
        if (!this.navigatorOnline) {
          await this.queueOfflineRouteSkip(machine, stop, payload);
          return;
        }
        await api.restocker.skipRestockStop(machine.machine_id, payload);
        this.resetSkipRouteDraft();
        this.showSkipRouteModal = false;
        this.skipRouteSuccess = 'Parada omitida hoy y registrada para auditoría.';
        this.restoreSkipRouteFocus();
        await this.loadMyRoute();
      } catch (error) {
        if (this.isNetworkFailure(error)) {
          await this.queueOfflineRouteSkip(machine, stop, payload);
        } else {
          this.skipRouteError = error?.message || 'No se pudo omitir la parada.';
        }
      } finally {
        this.isSkippingRoute = false;
      }
    },

    async queueOfflineRouteSkip(machine, stop, payload) {
      const restockerId = this.visitRestockerId;
      if (!restockerId) {
        throw new Error('Inicia sesión como reponedor para guardar la omisión.');
      }
      this.routeOverrideQueueSequence += 1;
      await this.ensureRouteOverrideQueue().enqueue({
        client_mutation_id: payload.client_mutation_id,
        restocker_id: restockerId,
        machine_id: machine.machine_id,
        machine_code: machine.machine_code,
        payload,
        created_at: payload.client_occurred_at,
        sequence_order: Date.now() + this.routeOverrideQueueSequence
      });
      await this.loadPendingRouteOverrides();
      await this.applyOptimisticRouteSkip(machine, stop);
      this.resetSkipRouteDraft();
      this.showSkipRouteModal = false;
      this.skipRouteSuccess = 'Omisión guardada en la cola offline. Se sincronizará al recuperar cobertura.';
      this.restoreSkipRouteFocus();
    },

    async applyOptimisticRouteSkip(machine, stop) {
      if (!this.routePlan) return;
      const machineId = Number(machine.machine_id);
      const stops = this.routePlanStops
        .map((row) => ({
          ...row,
          machines: (row.machines || []).filter((item) => Number(item.machine_id) !== machineId)
        }))
        .filter((row) => row.machines.length > 0);
      const alreadySkipped = this.routePlanSkipped.some((row) => Number(row.machine_id) === machineId);
      const skipped = alreadySkipped
        ? this.routePlanSkipped
        : [
            ...this.routePlanSkipped,
            {
              machine_id: machineId,
              machine_code: machine.machine_code,
              location_id: stop.location_id,
              location_name: stop.location_name,
              skip_reason_label: ROUTE_SKIP_REASON_LABELS[this.skipRouteForm.skip_reason_code] || 'Omisión operativa',
              had_active_fefo_alert: this.routeMachineHasFefo(machine)
            }
          ];
      const pendingMachines = stops.reduce((total, row) => total + (row.machines?.length || 0), 0);
      this.routePlan = {
        ...this.routePlan,
        stops,
        skipped_stops: skipped,
        summary: {
          ...this.routePlanSummary,
          pending_stops_count: stops.length,
          pending_machines_count: pendingMachines,
          skipped_machines_count: skipped.length
        }
      };
      await this.persistRouteSnapshot();
    },

    async syncPendingRouteOverrides() {
      const restockerId = this.visitRestockerId;
      if (!restockerId) {
        this.routeOverrideSyncError = 'Inicia sesión como reponedor para sincronizar omisiones.';
        return;
      }
      if (!this.navigatorOnline) {
        this.routeOverrideSyncError = 'Sin conexión. Las omisiones seguirán guardadas en la cola offline.';
        return;
      }
      if (this.isSyncingRouteOverrides) return;

      this.isSyncingRouteOverrides = true;
      this.routeOverrideSyncError = '';
      this.routeOverrideSyncMessage = '';
      let synced = 0;
      let conflicts = 0;
      try {
        const queue = this.ensureRouteOverrideQueue();
        const pending = await queue.list(restockerId, [RESTOCK_ROUTE_OVERRIDE_PENDING]);
        for (const item of pending) {
          try {
            await api.restocker.skipRestockStop(item.machine_id, item.payload);
            await queue.remove(item.client_mutation_id);
            synced += 1;
          } catch (error) {
            if (this.isRetryableSyncFailure(error)) {
              this.routeOverrideSyncError = this.syncRetryMessage(error, 'omisiones de ruta');
              break;
            }
            try {
              await api.restocker.dumpRestockOverrideConflict({
                machine_id: item.machine_id,
                client_mutation_id: item.client_mutation_id,
                http_status: Number(error?.status || 409),
                error_code: String(error?.code || 'RESTOCK_OVERRIDE_REJECTED'),
                message: String(error?.message || 'La omisión offline fue rechazada por el servidor.'),
                client_occurred_at: item.payload?.client_occurred_at || item.created_at,
                override_id: error?.details?.override_id ?? null
              });
              await queue.remove(item.client_mutation_id);
              conflicts += 1;
            } catch (dumpError) {
              await queue.markConflict(
                item.client_mutation_id,
                error?.message || 'La omisión offline fue rechazada por el servidor.'
              );
              conflicts += 1;
            }
          }
        }

        await this.loadPendingRouteOverrides();
        if (synced > 0) await this.loadMyRoute();
        if (synced > 0 || conflicts > 0) {
          this.routeOverrideSyncMessage = `${synced} omisión(es) sincronizada(s).${conflicts > 0 ? ` ${conflicts} conflicto(s) archivado(s) en auditoría.` : ''}`;
        } else if (!this.routeOverrideSyncError) {
          this.routeOverrideSyncMessage = 'No hay omisiones de ruta pendientes de sincronizar.';
        }
      } catch (error) {
        this.routeOverrideSyncError = error?.message || 'No se pudo sincronizar la cola offline de omisiones.';
      } finally {
        this.isSyncingRouteOverrides = false;
      }
    },

    async archiveRouteOverrideConflict(item) {
      if (!item?.client_mutation_id || this.isSyncingRouteOverrides) return;
      this.isSyncingRouteOverrides = true;
      this.routeOverrideSyncError = '';
      this.routeOverrideSyncMessage = '';
      try {
        await api.restocker.dumpRestockOverrideConflict({
          machine_id: item.machine_id,
          client_mutation_id: item.client_mutation_id,
          http_status: 409,
          error_code: 'RESTOCK_ROUTE_OVERRIDE_CONFLICT',
          message: item.conflict_reason || 'La omisión offline ya no puede aplicarse.',
          client_occurred_at: item.payload?.client_occurred_at || item.created_at,
          override_id: null
        });
        await this.ensureRouteOverrideQueue().remove(item.client_mutation_id);
        await this.loadPendingRouteOverrides();
        this.routeOverrideSyncMessage = 'Conflicto archivado en auditoría. La cola local queda limpia.';
      } catch (error) {
        this.routeOverrideSyncError = error?.message || 'No se pudo archivar el conflicto de la omisión.';
      } finally {
        this.isSyncingRouteOverrides = false;
      }
    },

    routeOverrideIsConflict(item) {
      return item?.status === RESTOCK_ROUTE_OVERRIDE_CONFLICT;
    },

    routeOverrideStatusLabel(item) {
      return this.routeOverrideIsConflict(item) ? 'Conflicto' : 'Pendiente';
    },

    /**
     * Aplica la respuesta del ciclo de jornada. El bootstrap entrega
     * `today_effective_seconds`; las transiciones entregan `today_summary`.
     */
    applyShiftResponse(response, fallbackStatus) {
      const data = response && typeof response === 'object' && response.data && typeof response.data === 'object'
        ? response.data
        : response;
      this.shiftStatus = data?.status || fallbackStatus;
      if (data?.active_shift_id) {
        this.activeShiftId = data.active_shift_id;
      }
      let receivedAt = null;
      if (data?.today_summary && typeof data.today_summary === 'object') {
        receivedAt = Date.now();
        this.todaySummary = data.today_summary;
      } else if (typeof data?.today_effective_seconds === 'number') {
        receivedAt = Date.now();
        const seconds = Math.max(0, data.today_effective_seconds);
        this.todaySummary = {
          ...(this.todaySummary || {}),
          effective_seconds: seconds,
          effective_formatted: this.formatDuration(seconds)
        };
      }
      if (receivedAt !== null) {
        this.anchorShiftClock(receivedAt);
      }
      this.startShiftClock();
      return data;
    },

    async loadShiftStatus() {
      try {
        const response = await api.get('/technician/shift/status');
        this.applyShiftResponse(response, 'OFF_SHIFT');
      } catch (err) {
        this.shiftError = err?.message || 'No se pudo consultar tu jornada.';
      }
    },

    async startShift() {
      await this.runShiftAction('/technician/shift/start', 'ON_SHIFT', 'No se pudo iniciar el turno.', true);
    },

    async pauseMealShift() {
      await this.runShiftAction('/technician/shift/pause-meal', 'MEAL_BREAK', 'No se pudo pausar para comer.');
    },

    async resumeMealShift() {
      await this.runShiftAction('/technician/shift/resume', 'ON_SHIFT', 'No se pudo reanudar el turno.');
    },

    /**
     * Cierre directo (RF-04.2, D1): sin relevo de averías ni traspaso de
     * tickets SAT. Desde `MEAL_BREAK` el servidor cierra igualmente la jornada.
     */
    async closeShift() {
      this.isShiftLoading = true;
      this.shiftError = '';
      this.feedbackMessage = '';
      try {
        const response = await api.post('/technician/shift/close', {});
        this.applyShiftResponse(response, 'OFF_SHIFT');
        this.activeShiftId = null;
        this.feedbackMessage = 'Jornada cerrada. Tu ruta de reposición queda fuera de turno.';
        await this.loadMyRoute();
      } catch (err) {
        this.shiftError = err?.message || 'No se pudo cerrar el turno.';
      } finally {
        this.isShiftLoading = false;
      }
    },

    async runShiftAction(url, fallbackStatus, errorMessage, refreshRoute = false) {
      this.isShiftLoading = true;
      this.shiftError = '';
      this.feedbackMessage = '';
      try {
        const response = await api.post(url);
        this.applyShiftResponse(response, fallbackStatus);
        if (refreshRoute) {
          await this.loadMyRoute();
        }
      } catch (err) {
        this.shiftError = err?.message || errorMessage;
      } finally {
        this.isShiftLoading = false;
      }
    },

    /** Autoconsulta de solo lectura, sin identificador de compañero (Art. V.4). */
    openMyHours() {
      this.closeSheet();
      this.showMyHoursModal = true;
      this.myHoursError = '';
      this.myHours = { month: '', from_date: '', to_date: '', summary: {}, sessions: [] };
      return this.loadMyHours();
    },

    closeMyHours() {
      this.showMyHoursModal = false;
    },

    async loadMyHours() {
      this.myHoursLoading = true;
      this.myHoursError = '';
      try {
        const response = await api.technicianShift.getMyHours();
        const data = response && (response.summary || response.sessions || response.month)
          ? response
          : (response?.data && typeof response.data === 'object' ? response.data : {});
        this.myHours = {
          month: data.month || '',
          from_date: data.from_date || '',
          to_date: data.to_date || '',
          summary: data.summary && typeof data.summary === 'object' ? data.summary : {},
          sessions: Array.isArray(data.sessions) ? data.sessions : []
        };
      } catch (err) {
        this.myHoursError = err?.message || 'No se pudieron cargar tus horas.';
      } finally {
        this.myHoursLoading = false;
      }
    },

    formatDuration(seconds) {
      const total = Math.max(0, Number(seconds) || 0);
      const hours = Math.floor(total / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`;
    },

    formatDistanceKm(value) {
      if (value === null || value === undefined || value === '') return 'Sin GPS';
      return `${new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Number(value))} km`;
    },

    pluralizeCount(count, singular, plural) {
      const total = Number(count) || 0;
      return `${total} ${total === 1 ? singular : plural}`;
    },

    formatShiftDate(value) {
      if (!value) return '—';
      const plain = String(value).slice(0, 10).split('-');
      if (plain.length === 3) {
        return `${plain[2]}/${plain[1]}/${plain[0]}`;
      }
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '—';
      return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
    },

    hasShiftOriginalMarks(session) {
      return Boolean(
        session?.is_adjusted
        || session?.original_started_at
        || session?.original_closed_at
        || session?.original_meal_break_seconds
      );
    },

    zoneRoleLabel(zone) {
      return zone?.role_in_zone === 'PRIMARY' ? 'Titular' : 'Suplente';
    },

    machineTypeLabel(type) {
      const labels = {
        HOT_DRINKS: 'Bebidas calientes',
        COLD_DRINKS: 'Bebidas frías',
        SNACKS: 'Snacks',
        PERISHABLE_FOOD: 'Perecederos',
        COMBO: 'Mixta'
      };
      return labels[type] || type || '—';
    },

    sanitaryStatusLabel(status) {
      const labels = {
        OK: 'Operativa y vigente',
        ATTENTION_REQUIRED: 'Requiere atención',
        EXPIRED: 'Inspección vencida',
        QUARANTINE: 'Cuarentena sanitaria',
        SEASONAL_PAUSE: 'Pausa estacional'
      };
      return labels[status] || 'Sin estado sanitario';
    },

    sanitaryStatusStyle(status) {
      if (status === 'OK') {
        return { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' };
      }
      if (status === 'ATTENTION_REQUIRED') {
        return { backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' };
      }
      if (status === 'EXPIRED' || status === 'QUARANTINE') {
        return { backgroundColor: 'var(--color-error-bg)', color: 'var(--color-error-text)' };
      }
      return { backgroundColor: 'var(--color-surface-1)', color: 'var(--color-ink-muted)' };
    },

    categoryLabel(category) {
      const labels = {
        COLD_DRINK: 'Bebida fría',
        SNACK: 'Snack',
        PERISHABLE_FOOD: 'Perecedero',
        HOT_BEVERAGE_INGREDIENT: 'Ingrediente',
        CUP_STIRRER_CONSUMABLE: 'Consumible'
      };
      return labels[category] || category || '—';
    },

    unitTypeLabel(unitType) {
      const labels = { UNIT: 'Unidad', GRAMS: 'Gramos', SLEEVE: 'Tira' };
      return labels[unitType] || unitType || '—';
    },

    machineHasAlert(machine) {
      return Number(machine?.stockout_slots_count || 0) > 0
        || Number(machine?.low_stock_slots_count || 0) > 0;
    },

    stockStatusLabel(status) {
      const labels = { STOCKOUT: 'Agotado', LOW_STOCK: 'Bajo umbral', OK: 'Abastecido' };
      return labels[status] || status || '—';
    },

    stockStatusStyle(status) {
      if (status === 'STOCKOUT') {
        return {
          backgroundColor: 'var(--color-error-bg)',
          color: 'var(--color-error-text)'
        };
      }
      if (status === 'LOW_STOCK') {
        return {
          backgroundColor: 'var(--color-warning-bg)',
          color: 'var(--color-warning-text)'
        };
      }
      return {
        backgroundColor: 'var(--color-success-bg)',
        color: 'var(--color-success-text)'
      };
    },

    stockStatusColor(status) {
      if (status === 'STOCKOUT') return 'var(--color-error)';
      if (status === 'LOW_STOCK') return 'var(--color-warning)';
      return 'var(--color-success)';
    },

    slotFillPercent(slot) {
      if (slot?.fill_rate_percent !== undefined && slot?.fill_rate_percent !== null) {
        return Math.max(0, Math.min(100, Math.round(Number(slot.fill_rate_percent))));
      }
      const capacity = Number(slot?.max_capacity);
      if (!Number.isFinite(capacity) || capacity <= 0) return 0;
      return Math.max(0, Math.min(100, Math.round((Number(slot.current_estimated_qty) / capacity) * 100)));
    },

    formatPrice(value) {
      const number = Number(value);
      return Number.isFinite(number) ? `${number.toFixed(2)} €` : '—';
    },

    openPlanogram(machine) {
      this.closeSheet();
      if (!machine?.id) return;
      this.selectedMachine = machine;
      this.planogram = null;
      this.planogramError = '';
      this.showPlanogramModal = true;
      return this.loadPlanogram(machine.id);
    },

    closePlanogram() {
      this.showPlanogramModal = false;
      this.selectedMachine = null;
      this.planogram = null;
      this.planogramError = '';
    },

    async loadPlanogram(machineId) {
      this.planogramLoading = true;
      this.planogramError = '';
      try {
        const response = await api.restocker.getMachinePlanogram(machineId);
        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        this.planogram = data?.machine ? data : null;
        if (!this.planogram) {
          this.planogramError = 'No se pudo leer el planograma de esta máquina.';
        }
      } catch (err) {
        this.planogramError = err?.message || 'No se pudo cargar el planograma. Comprueba que la máquina sigue en tus zonas.';
      } finally {
        this.planogramLoading = false;
      }
    },

    machineCanRestock(machine) {
      if (!machine) return false;
      if (machine.can_restock === false) return false;
      if (machine.is_blocked_no_access === true) return false;
      return String(machine.sanitary_status || '') !== 'QUARANTINE';
    },

    machineRestockBlockReason(machine) {
      const sanitaryStatus = String(machine?.sanitary_status || '');
      if (sanitaryStatus === 'QUARANTINE') {
        return 'Máquina en cuarentena sanitaria: no se puede iniciar una visita de reposición.';
      }
      if (machine?.is_blocked_no_access === true) {
        return 'Máquina fuera de servicio (acceso bloqueado): no se puede iniciar una visita de reposición.';
      }
      if (machine?.is_seasonal_pause === true) {
        return 'Máquina en pausa estacional: no admite visitas de reposición.';
      }

      return 'Esta máquina no admite una visita de reposición ahora mismo.';
    },

    machineStockStatus(machine) {
      if (Number(machine?.stockout_slots_count || 0) > 0) return 'STOCKOUT';
      if (Number(machine?.low_stock_slots_count || 0) > 0) return 'LOW_STOCK';
      return 'OK';
    },

    visitStatusLabel(status) {
      const labels = {
        COMPLETED: 'Completada',
        ABORTED_THERMAL_BREACH: 'Abortada por temperatura',
        PENDING: 'Pendiente de sincronizar'
      };
      return labels[status] || status || '—';
    },

    visitStatusStyle(status) {
      if (status === 'ABORTED_THERMAL_BREACH') {
        return { backgroundColor: 'var(--color-error-bg)', color: 'var(--color-error-text)' };
      }
      if (status === 'PENDING') {
        return { backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' };
      }
      return { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' };
    },

    visitBatchLabel(batch) {
      const expiry = batch?.expiration_date ? ` · cad. ${this.formatShiftDate(batch.expiration_date)}` : '';
      return `${batch?.batch_code || 'SIN-LOTE'}${expiry} · ${Number(batch?.quantity_available || 0)} uds.`;
    },

    visitSelectedBatch(item) {
      if (!item) return null;
      return (item.available_van_batches || []).find(
        (batch) => String(batch.batch_code) === String(item.loaded_batch_code)
      ) || null;
    },

    visitItemWithdrawn(item) {
      return Number(item?.qty_withdrawn_expired || 0) + Number(item?.qty_withdrawn_damaged || 0);
    },

    visitItemMustWithdrawBeforeLoading(item) {
      if (!item) return false;
      const requiresFefo = item.fefo_withdrawal_required === true
        || item.slot_expiry_status === 'EXPIRED'
        || item.slot_expiry_status === 'EXPIRING_SOON';
      return requiresFefo && this.visitItemWithdrawn(item) < Number(item.qty_before || 0);
    },

    visitItemNeedsWithdrawal(item) {
      if (!item) return false;
      if (item.slot_expiry_status === 'EXPIRED') {
        return this.visitItemWithdrawn(item) < Number(item.qty_before || 0);
      }
      return Number(item.qty_added || 0) > 0 && this.visitItemMustWithdrawBeforeLoading(item);
    },

    visitItemQtyAfter(item) {
      return Number(item?.qty_before || 0) - this.visitItemWithdrawn(item) + Number(item?.qty_added || 0);
    },

    visitItemMaxAddable(item) {
      if (!item || this.visitInputsLocked || this.visitItemMustWithdrawBeforeLoading(item)) return 0;
      const batch = this.visitSelectedBatch(item);
      const space = Number(item.max_capacity || 0) - this.visitItemQtyAfter(item);
      return Math.max(0, Math.min(space, Number(batch?.quantity_available || 0)));
    },

    withdrawVisitRemainder(item) {
      if (!item || this.visitInputsLocked) return;
      item.qty_withdrawn_expired = Math.max(0, Number(item.qty_before || 0));
      item.qty_withdrawn_damaged = 0;
      item.qty_added = 0;
      this.visitError = '';
    },

    fillVisitItem(item) {
      if (!item || this.visitInputsLocked) return;
      if (this.visitItemMustWithdrawBeforeLoading(item)) {
        this.visitError = `Carril ${item.slot_code}: retira primero el remanente FEFO antes de cargar.`;
        return;
      }
      const maxAddable = this.visitItemMaxAddable(item);
      if (maxAddable <= 0) {
        this.visitError = `Carril ${item.slot_code}: no hay hueco o lote de furgoneta disponible.`;
        return;
      }
      item.qty_added = maxAddable;
      this.visitError = '';
    },

    markHygieneComplete() {
      for (const entry of this.visitHygieneItems) {
        this.visitForm.hygiene_checklist[entry.key] = entry.required ? true : null;
      }
    },

    initializeVisitItems(slots) {
      return (Array.isArray(slots) ? slots : []).map((slot) => {
        const expiryStatus = String(slot.slot_expiry_status || 'OK');
        const batches = Array.isArray(slot.available_van_batches)
          ? slot.available_van_batches.map((batch) => ({
            product_id: Number(batch.product_id ?? slot.product_id),
            batch_code: String(batch.batch_code || ''),
            expiration_date: batch.expiration_date || null,
            quantity_available: Number(batch.quantity_available || 0)
          })).filter((batch) => batch.batch_code !== '' && batch.quantity_available > 0)
          : [];
        const recommended = batches.some(
          (batch) => String(batch.batch_code) === String(slot.fefo_recommended_batch_code)
        ) ? String(slot.fefo_recommended_batch_code) : (batches[0]?.batch_code || '');

        return {
          slot_id: slot.id ?? null,
          slot_code: String(slot.slot_code || ''),
          product_id: Number(slot.product_id || 0),
          product_sku: slot.product_sku || null,
          product_name: slot.product_name || 'Producto sin nombre',
          qty_before: Number(slot.current_estimated_qty || 0),
          max_capacity: Number(slot.max_capacity || 0),
          min_threshold: Number(slot.min_threshold || 0),
          slot_expiry_status: expiryStatus,
          current_batch_code: slot.current_batch_code || null,
          current_expiration_date: slot.current_expiration_date || null,
          fefo_withdrawal_required: slot.fefo_withdrawal_required === true
            || expiryStatus === 'EXPIRED'
            || expiryStatus === 'EXPIRING_SOON',
          available_van_batches: batches,
          loaded_batch_code: recommended,
          qty_withdrawn_expired: 0,
          qty_withdrawn_damaged: 0,
          qty_added: 0
        };
      });
    },

    async     openVisitAssistant(machine) {
      if (!machine?.id) return;
      if (!this.machineCanRestock(machine)) {
        this.loadingActionError = this.machineRestockBlockReason(machine);
        return;
      }

      this.visitMachine = machine;
      this.visitPlanogram = null;
      this.visitSlotFilter = 'all';
      this.visitInitialBatchCodes = {};
      this.visitError = '';
      this.visitSuccess = '';
      this.loadingActionError = '';
      this.showVisitModal = true;
      this.visitForm = blankVisitForm();
      this.visitForm.client_mutation_id = createClientMutationId();
      this.visitForm.started_at = new Date().toISOString();
      this.visitForm.hygiene_checklist = hygieneDefaults(machine.machine_type);
      this.visitCashEnabled = false;
      this.visitCashForm = blankCashForm();
      this.cashContext = 'INDEPENDENT';
      this.cashMachine = null;
      this.showCashModal = false;
      this.cashError = '';
      this.cashSuccess = '';
      this.clearVisitPhoto();
      await this.loadVisitPlanogram(machine.id);
    },

    resetVisitDraft() {
      this.visitForm = blankVisitForm();
      this.visitInitialBatchCodes = {};
      this.visitSlotFilter = 'all';
      this.visitCashEnabled = false;
      this.visitCashForm = blankCashForm();
    },

    closeVisitAssistant() {
      this.showVisitModal = false;
      this.visitMachine = null;
      this.visitPlanogram = null;
      this.visitError = '';
      this.visitLoading = false;
      this.visitSubmitting = false;
      this.showCashModal = false;
      this.cashContext = 'INDEPENDENT';
      this.cashMachine = null;
      this.clearVisitPhoto();
      this.resetVisitDraft();
    },

    async loadVisitPlanogram(machineId) {
      this.visitLoading = true;
      this.visitError = '';
      try {
        const response = await api.restocker.getMachinePlanogram(machineId);
        const data = this.normalizeApiData(response);
        this.visitPlanogram = data?.machine ? JSON.parse(JSON.stringify(data)) : null;
        if (!this.visitPlanogram) {
          this.visitError = 'No se pudo leer el planograma para preparar la visita.';
          return;
        }
        this.visitForm.items = this.initializeVisitItems(this.visitPlanogram.slots);
        this.visitInitialBatchCodes = Object.fromEntries(
          this.visitForm.items.map((item) => [item.slot_code, String(item.loaded_batch_code || '')])
        );
      } catch (error) {
        this.visitError = error?.message || 'No se pudo cargar el planograma para la visita.';
      } finally {
        this.visitLoading = false;
      }
    },

    normalizeApiData(response) {
      return response?.data && typeof response.data === 'object' ? response.data : (response || {});
    },

    realLength(value) {
      return String(value ?? '').trim().length;
    },

    handleVisitPhoto(event) {
      const file = event?.target?.files?.[0];
      if (!file) return;

      this.visitError = '';
      const size = Number(file.size || 0);
      if (size > 5 * 1024 * 1024) {
        this.visitError = 'La fotografía no puede superar 5 MB (Art. V.5).';
        this.visitPhotoFile = null;
        this.visitPhotoName = '';
        this.visitPhotoPreviewUrl = '';
        if (event.target) event.target.value = '';
        return;
      }

      const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      const mime = String(file.type || '').toLowerCase();
      if (mime !== '' && !allowed.includes(mime)) {
        this.visitError = 'La evidencia debe ser una imagen JPG, PNG o WebP (Art. V.5).';
        this.visitPhotoFile = null;
        this.visitPhotoName = '';
        this.visitPhotoPreviewUrl = '';
        if (event.target) event.target.value = '';
        return;
      }

      this.clearVisitPhoto();
      this.visitPhotoFile = file;
      this.visitPhotoName = String(file.name || 'visit-evidence');
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined' && file instanceof Blob) {
        this.visitPhotoPreviewUrl = URL.createObjectURL(file);
      }
    },

    clearVisitPhoto() {
      if (this.visitPhotoPreviewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(this.visitPhotoPreviewUrl);
      }
      this.visitPhotoPreviewUrl = '';
      this.visitPhotoFile = null;
      this.visitPhotoName = '';
      if (this.visitForm) this.visitForm.photo_evidence_url = '';
    },

    isNetworkFailure(error) {
      return !this.navigatorOnline
        || error?.status === 0
        || error?.code === 'NETWORK_ERROR'
        || error?.code === 'REQUEST_TIMEOUT';
    },

    /**
     * Fallo que conserva la captura en `PENDING` (`RF-05`, `C4`, `D4`).
     *
     * Un 401 o un 403 de la puerta de sesión (`FORBIDDEN`/`FORBIDDEN_ROLE`)
     * no invalida el dato: la sesión caducó mientras el operario estaba sin
     * cobertura y volverá a estar vigente al iniciar sesión. Un 5xx es una
     * avería transitoria del servidor. Los 403 de negocio —máquina fuera de
     * zona, rol sobre la operación o visita ajena— y los 409/422 siguen siendo
     * irreversibles para esa captura y se archivan como `CONFLICT`.
     */
    isRetryableSyncFailure(error) {
      if (this.isNetworkFailure(error)) return true;
      const status = Number(error?.status);
      if (status === 401) return true;
      if (status === 403) {
        const code = String(error?.code || '');
        return code === 'FORBIDDEN' || code === 'FORBIDDEN_ROLE';
      }
      return status >= 500 && status <= 599;
    },

    /** Motivo visible del reintento; nunca consume la entrada de la cola. */
    syncRetryMessage(error, noun) {
      const status = Number(error?.status);
      if (status === 401 || status === 403) {
        return `La sesión ha caducado: las ${noun} siguen en la cola. Vuelve a iniciar sesión para sincronizarlas.`;
      }
      if (status >= 500) {
        return `El servidor no está disponible ahora mismo: las ${noun} siguen en la cola y se reintentarán más tarde.`;
      }
      return `Se perdió la conexión durante la sincronización. La cola conserva las ${noun} restantes.`;
    },

    validateVisit() {
      this.visitError = '';
      if (!this.visitMachine?.id) {
        this.visitError = 'No hay una máquina seleccionada para la visita.';
        return false;
      }
      if (!this.visitPlanogram || this.visitLoading) {
        this.visitError = 'Espera a que cargue el planograma de la máquina.';
        return false;
      }

      const temperature = this.visitCabinTemperature;
      if (this.visitTemperatureRequired && temperature === null) {
        this.visitError = 'Registra la temperatura de cabina antes de continuar (Art. II).';
        return false;
      }
      if (temperature !== null && (temperature < -5 || temperature > 35)) {
        this.visitError = 'La temperatura de cabina debe estar entre -5 °C y 35 °C.';
        return false;
      }

      if (this.visitIsThermalAbort) {
        if (this.visitTotalAdded > 0 || this.visitTotalWithdrawn > 0) {
          this.visitError = 'El aborto térmico no puede cargar ni retirar existencias.';
          return false;
        }
        if (this.visitForm.precautionary_seal_applied !== true) {
          this.visitError = 'Confirma el precinto de seguridad antes de abortar la visita (Art. II).';
          return false;
        }
        if (!this.visitPhotoReady) {
          this.visitError = 'El aborto térmico exige una fotografía de evidencia (Art. II).';
          return false;
        }
        if (this.realLength(this.visitForm.internal_notes) < 20) {
          this.visitError = 'El aborto térmico exige una justificación de al menos 20 caracteres reales.';
          return false;
        }
        return true;
      }

      if (this.visitHygieneMissing.length > 0) {
        this.visitError = `Completa el checklist de higiene: falta ${this.visitHygieneMissing.map((item) => item.label).join(', ')}.`;
        return false;
      }

      if (this.visitHasWithdrawals && !this.visitPhotoReady) {
        this.visitError = 'Toda retirada FEFO exige fotografía de evidencia (Art. II).';
        return false;
      }
      if (this.visitHasWithdrawals && this.realLength(this.visitForm.internal_notes) < 20) {
        this.visitError = 'Toda retirada FEFO exige una justificación de al menos 20 caracteres reales.';
        return false;
      }

      for (const item of this.visitForm.items) {
        if (this.visitItemNeedsWithdrawal(item)) {
          this.visitError = `Carril ${item.slot_code}: retira el remanente FEFO antes de cargar.`;
          return false;
        }

        const after = this.visitItemQtyAfter(item);
        if (after < 0 || after > Number(item.max_capacity || 0)) {
          this.visitError = `Carril ${item.slot_code}: la cantidad final no cabe en el carril.`;
          return false;
        }

        if (Number(item.qty_added || 0) > 0) {
          if (!item.loaded_batch_code) {
            this.visitError = `Carril ${item.slot_code}: selecciona un lote de la furgoneta.`;
            return false;
          }
          const batch = this.visitSelectedBatch(item);
          if (!batch || Number(batch.quantity_available || 0) < Number(item.qty_added || 0)) {
            this.visitError = `Carril ${item.slot_code}: el lote seleccionado no tiene saldo suficiente.`;
            return false;
          }
        }
      }

      if (this.visitCashEnabled) {
        const cash = this.validateCashForm(this.visitCashForm, this.visitMachine, true);
        if (!cash.ok) {
          this.visitError = cash.error;
          return false;
        }
      }

      return true;
    },

    buildVisitPayload() {
      const items = this.visitIsThermalAbort ? [] : this.visitForm.items.map((item) => ({
        slot_code: item.slot_code,
        qty_withdrawn_expired: Number(item.qty_withdrawn_expired || 0),
        qty_withdrawn_damaged: Number(item.qty_withdrawn_damaged || 0),
        qty_added: Number(item.qty_added || 0),
        loaded_batch_code: item.loaded_batch_code || null
      }));

      const payload = {
        client_mutation_id: this.visitForm.client_mutation_id,
        status: this.visitMode,
        started_at: this.visitForm.started_at,
        completed_at: new Date().toISOString(),
        cabin_temp_celsius: this.visitCabinTemperature,
        precautionary_seal_applied: this.visitForm.precautionary_seal_applied === true,
        photo_evidence_url: this.visitForm.photo_evidence_url || null,
        internal_notes: String(this.visitForm.internal_notes || '').trim() || null,
        hygiene_checklist: { ...this.visitForm.hygiene_checklist },
        items
      };

      // Art. II.2: el bloque de efectivo jamás viaja dentro de un aborto térmico.
      if (this.visitCashEnabled && !this.visitIsThermalAbort) {
        payload.cash_collection = this.buildCashCollectionPayload(this.visitCashForm);
      }
      if (Number(this.visitForm.dex_audit_id || 0) > 0) {
        payload.dex_audit_id = Number(this.visitForm.dex_audit_id);
      }

      return payload;
    },

    extractPhotoEvidenceUrl(response) {
      const url = response?.photo_evidence_url
        ?? response?.data?.photo_evidence_url
        ?? response?.url
        ?? null;
      return typeof url === 'string' ? url : '';
    },

    ensureVisitQueue() {
      if (!this.visitQueue) {
        this.visitQueue = new RestockVisitOfflineQueue();
      }
      return this.visitQueue;
    },

    ensureIncidentQueue() {
      if (!this.incidentQueue) {
        this.incidentQueue = new RestockerIncidentOfflineQueue();
      }
      return this.incidentQueue;
    },

    async loadPendingIncidentQueue() {
      const restockerId = this.visitRestockerId;
      if (!restockerId) {
        this.pendingIncidentMutations = [];
        return;
      }
      try {
        this.pendingIncidentMutations = await this.ensureIncidentQueue().list(restockerId);
      } catch (error) {
        this.pendingIncidentMutations = [];
        this.incidentSyncError = error?.message || 'No se pudo leer la cola offline de avisos L1.';
      }
    },

    l1IssueLabel(type) {
      const labels = {
        STOCKOUT_EMPTY_SLOT: 'Producto agotado / Carril vacío',
        MISSING_CONSUMABLES: 'Sin vasos / azúcar / paletinas',
        EMPTY_CHANGE_TUBES: 'No devuelve cambio (tubos vacíos)',
        MINOR_SPIRAL_JAM: 'Atasco leve en espiral'
      };
      return labels[type] || type || 'Aviso de Nivel 1';
    },

    l1StatusLabel(status) {
      const labels = { ASSIGNED: 'Pendiente', IN_PROGRESS: 'En curso', PENDING_INFO: 'En espera de sede', REOPENED: 'Reabierta' };
      return labels[status] || status || 'Pendiente';
    },

    siteCoincidenceForLocation(locationId) {
      const key = String(locationId ?? '');
      const topRows = this.siteCoincidence?.[key] ?? this.siteCoincidence?.[locationId];
      if (Array.isArray(topRows) && topRows.length > 0) {
        return topRows;
      }
      const planRows = this.routePlan?.site_coincidence?.[key] ?? this.routePlan?.site_coincidence?.[locationId];
      if (Array.isArray(planRows) && planRows.length > 0) {
        return planRows;
      }
      const matchingStop = this.routePlanStops.find((stop) => String(stop?.location_id ?? '') === key);
      return Array.isArray(matchingStop?.site_coincidence) ? matchingStop.site_coincidence : [];
    },

    siteCoincidenceLabel(entry) {
      const name = entry?.name || 'Compañero';
      const code = String(entry?.operator_code ?? '').trim();
      return code ? `${name} (${code})` : name;
    },

    siteCoincidenceSummary(locationId) {
      return this.siteCoincidenceForLocation(locationId)
        .map((entry) => `${this.siteCoincidenceLabel(entry)}${entry.activity_summary ? ` · ${entry.activity_summary}` : ''}`)
        .join(' · ');
    },

    machineHasActiveL1(machine) {
      return Boolean(machine?.active_l1_incident)
        || this.assignedL1Incidents.some((incident) => Number(incident.machine_id) === Number(machine?.id));
    },

    machineHasActiveSat(machine) {
      return machine?.has_active_sat_incident === true;
    },

    scrollToL1Incidents() {
      this.activeSection = 'l1';
      if (typeof document === 'undefined') return;
      document.getElementById('restocker-l1-incidents')?.scrollIntoView({ behavior: 'smooth' });
    },

    charCount(value) {
      // Espeja `RestockerSatSynergyValidator::normalizeText()`: recorta extremos
      // y colapsa espacios internos antes de contar caracteres reales.
      const normalized = String(value ?? '').trim().replace(/\s+/gu, ' ');
      return Array.from(normalized).length;
    },

    async startL1(incident) {
      const restockerId = this.visitRestockerId;
      if (!restockerId || !incident) return;
      const mutationId = createClientMutationId();
      const payload = { client_mutation_id: mutationId };
      try {
        if (!this.navigatorOnline) {
          await this.enqueueIncidentOperation(RESTOCKER_INCIDENT_OPERATIONS.START_L1, incident, payload);
          incident.status = 'IN_PROGRESS';
          this.incidentSyncMessage = 'Intervención L1 guardada en la cola offline.';
          await this.loadPendingIncidentQueue();
          return;
        }
        await api.restocker.startL1Incident(incident.id, payload);
        this.incidentSyncMessage = 'Intervención de Nivel 1 iniciada.';
        await this.loadMyRoute();
      } catch (error) {
        this.incidentSyncError = error?.message || 'No se pudo iniciar el aviso de Nivel 1.';
      }
    },

    openL1Resolve(incident) {
      this.l1ResolveIncident = incident;
      const firstCause = this.l1ResolveCauseOptions[0] || null;
      const firstSolution = Array.isArray(firstCause?.solutions) ? firstCause.solutions[0] : null;
      this.l1ResolveForm = {
        root_cause_id: firstCause?.id ?? '',
        standard_solution_id: firstSolution?.id ?? '',
        diagnosis: '',
        action: '',
        client_mutation_id: createClientMutationId()
      };
      this.l1ResolveBaseline = {
        root_cause_id: this.l1ResolveForm.root_cause_id,
        standard_solution_id: this.l1ResolveForm.standard_solution_id
      };
      this.l1ResolveError = '';
      this.l1ResolveSuccess = '';
      this.showL1ResolveModal = true;
    },

    resetL1ResolveDraft() {
      this.l1ResolveForm = { root_cause_id: '', standard_solution_id: '', diagnosis: '', action: '', client_mutation_id: '' };
      this.l1ResolveBaseline = { root_cause_id: '', standard_solution_id: '' };
    },

    closeL1ResolveModal() {
      this.showL1ResolveModal = false;
      this.l1ResolveIncident = null;
      this.l1ResolveError = '';
      this.resetL1ResolveDraft();
    },

    onL1RootCauseChange() {
      const first = this.l1ResolveSolutions[0] || null;
      this.l1ResolveForm.standard_solution_id = first?.id ?? '';
    },

    /**
     * Traduce un fallo de resolución L1 a un mensaje accionable y seguro.
     *
     * Solo consume `code`, `message` y `details.field` del error del API; no
     * lee el payload crudo ni la traza. Los 500 usan un texto fijo para no
     * filtrar SQL al operario (O-36-02).
     */
    l1ResolutionErrorMessage(error) {
      const code = String(error?.code ?? '').trim();
      const field = String(error?.details?.field ?? '').trim();
      const safeMessages = {
        SANITARY_L1_RESOLUTION_BLOCKED: 'La máquina está en cuarentena sanitaria: restituye la cadena de frío y emite el acta antes de resolver el aviso.',
        L1_PENDING_PARTS_FORBIDDEN: 'Un aviso de Nivel 1 no puede quedar pendiente de repuestos: escala la avería al SAT.',
        MISSING_ROOT_CAUSE_TAXONOMY: 'Selecciona la causa raíz y la solución estandarizada antes de resolver.',
        ROOT_CAUSE_NOT_FOUND: 'La causa raíz o la solución ya no existe en el catálogo: recarga la ruta y elige una entrada vigente.',
        INCOMPATIBLE_STANDARD_SOLUTION: 'La solución elegida no pertenece a la causa raíz: selecciona la pareja correcta del catálogo.',
        INACTIVE_ROOT_CAUSE_TAXONOMY: 'La causa raíz o la solución está desactivada: elige una entrada vigente del catálogo.',
        INVALID_RESOLUTION: 'La taxonomía de resolución no es válida: revisa la causa, la solución y los textos.',
        INCIDENT_NOT_ASSIGNED_TO_RESTOCKER: 'Este aviso no está asignado a tu ruta: actualiza la ruta e inténtalo de nuevo.',
        MACHINE_OUTSIDE_RESTOCKER_ZONES: 'La máquina está fuera de tus zonas asignadas: no puedes resolver este aviso.',
        INTERNAL_SERVER_ERROR: 'No se pudo completar la operación por un fallo del servidor. Conserva lo escrito y reintenta; si persiste, avisa a coordinación.'
      };

      let message = '';
      if (code === 'RESOLUTION_TEXT_TOO_SHORT') {
        const labels = {
          resolution_diagnosis: 'Diagnóstico',
          resolution_action: 'Acción ejecutada'
        };
        message = `Revisa «${labels[field] || 'Diagnóstico y acción'}»: debe contener al menos 20 caracteres reales (Art. V.1).`;
      } else if (safeMessages[code]) {
        message = safeMessages[code];
      } else {
        message = String(error?.message ?? '').trim() || 'No se pudo resolver el aviso de Nivel 1.';
      }

      return code === '' ? message : `${message} (código: ${code})`;
    },

    async submitL1Resolution() {
      const incident = this.l1ResolveIncident;
      const restockerId = this.visitRestockerId;
      if (!incident || !restockerId || this.isResolvingL1) return;
      if (this.charCount(this.l1ResolveForm.diagnosis) < 20 || this.charCount(this.l1ResolveForm.action) < 20) {
        this.l1ResolveError = 'El diagnóstico y la acción deben contener al menos 20 caracteres reales (Art. V.1).';
        return;
      }
      if (this.l1ResolveCauseOptions.length === 0) {
        this.l1ResolveError = 'No hay una causa raíz activa compatible con la categoría y el motivo del aviso.';
        return;
      }
      if (!this.l1ResolveForm.root_cause_id || !this.l1ResolveForm.standard_solution_id) {
        this.l1ResolveError = 'Selecciona la causa raíz y la solución estandarizada de Nivel 1.';
        return;
      }

      this.isResolvingL1 = true;
      this.l1ResolveError = '';
      const machine = this.machines.find((row) => Number(row.id) === Number(incident.machine_id)) || {};
      const payload = {
        machine_id: Number(incident.machine_id),
        sanitary_status: machine.sanitary_status ?? null,
        root_cause_id: Number(this.l1ResolveForm.root_cause_id),
        standard_solution_id: Number(this.l1ResolveForm.standard_solution_id),
        diagnosis: String(this.l1ResolveForm.diagnosis).trim(),
        action: String(this.l1ResolveForm.action).trim(),
        client_mutation_id: this.l1ResolveForm.client_mutation_id
      };
      try {
        if (!this.navigatorOnline) {
          await this.enqueueIncidentOperation(RESTOCKER_INCIDENT_OPERATIONS.RESOLVE_L1, incident, payload);
          this.l1ResolveSuccess = 'Resolución L1 guardada en la cola offline.';
          this.resetL1ResolveDraft();
          this.showL1ResolveModal = false;
          this.incidentSyncMessage = 'Resolución L1 pendiente de sincronizar.';
          await this.loadPendingIncidentQueue();
          return;
        }
        await api.restocker.resolveL1Incident(incident.id, payload);
        this.l1ResolveSuccess = 'Nivel 1 resuelto y custodia cerrada.';
        this.resetL1ResolveDraft();
        this.showL1ResolveModal = false;
        await this.loadMyRoute();
      } catch (error) {
        this.l1ResolveError = this.l1ResolutionErrorMessage(error);
      } finally {
        this.isResolvingL1 = false;
      }
    },

    openEscalate(machine, incident = null, options = {}) {
      this.closeSheet();
      this.escalateMachine = machine;
      this.escalateIncident = incident;
      this.escalateForm = {
        category: options.category || incident?.category || 'ELECTRICAL_OFF',
        workshop_internal_note: options.internalNote || '',
        photo_evidence_url: '',
        client_mutation_id: createClientMutationId(),
        dex_audit_id: Number(options.dexAuditId || 0) || null
      };
      this.escalatePhotoFile = null;
      this.escalatePhotoName = '';
      this.escalateBaseline = {
        category: this.escalateForm.category,
        workshop_internal_note: this.escalateForm.workshop_internal_note
      };
      this.escalateError = '';
      this.escalateSuccess = '';
      this.showEscalateModal = true;
    },

    resetEscalateDraft() {
      this.escalateForm = { category: 'ELECTRICAL_OFF', workshop_internal_note: '', photo_evidence_url: '', client_mutation_id: '', dex_audit_id: null };
      this.escalateBaseline = { category: 'ELECTRICAL_OFF', workshop_internal_note: '' };
      this.escalatePhotoFile = null;
      this.escalatePhotoName = '';
    },

    closeEscalateModal() {
      this.showEscalateModal = false;
      this.escalateMachine = null;
      this.escalateIncident = null;
      this.escalateError = '';
      this.resetEscalateDraft();
    },

    onEscalatePhotoChange(event) {
      const file = event?.target?.files?.[0] ?? null;
      if (file && Number(file.size) > 5 * 1024 * 1024) {
        this.escalatePhotoFile = null;
        this.escalatePhotoName = '';
        this.escalateError = 'La fotografía no puede superar los 5 MB (Art. V.5).';
        return;
      }
      this.escalatePhotoFile = file;
      this.escalatePhotoName = file?.name || '';
      this.escalateError = '';
    },

    async submitEscalation() {
      const machine = this.escalateMachine;
      const restockerId = this.visitRestockerId;
      if (!machine || !restockerId || this.isEscalating) return;
      if (this.charCount(this.escalateForm.workshop_internal_note) < 20) {
        this.escalateError = 'La Nota Interna de Taller debe contener al menos 20 caracteres reales (Art. V.1).';
        return;
      }
      if (!this.escalatePhotoFile && !this.escalateForm.photo_evidence_url) {
        this.escalateError = 'Adjunta una fotografía de evidencia de hasta 5 MB (Art. V.5).';
        return;
      }

      this.isEscalating = true;
      this.escalateError = '';
      const payload = {
        category: this.escalateForm.category,
        workshop_internal_note: String(this.escalateForm.workshop_internal_note).trim(),
        client_mutation_id: this.escalateForm.client_mutation_id
      };
      if (Number(this.escalateForm.dex_audit_id || 0) > 0) {
        payload.dex_audit_id = Number(this.escalateForm.dex_audit_id);
      }
      try {
        if (!this.navigatorOnline) {
          await this.enqueueIncidentOperation(
            RESTOCKER_INCIDENT_OPERATIONS.ESCALATE_TO_SAT,
            { id: this.escalateIncident?.id ?? null, machine_id: machine.id, machine_code: machine.code },
            payload,
            this.escalatePhotoFile
          );
          this.escalateSuccess = 'Escalado guardado en la cola offline.';
          this.resetEscalateDraft();
          this.showEscalateModal = false;
          this.incidentSyncMessage = 'Escalado al SAT pendiente de sincronizar.';
          await this.loadPendingIncidentQueue();
          return;
        }

        let photoPath = this.escalateForm.photo_evidence_url;
        if (this.escalatePhotoFile) {
          const uploaded = await api.restocker.uploadIncidentPhoto(this.escalatePhotoFile, this.escalatePhotoName);
          photoPath = this.extractPhotoEvidenceUrl(uploaded);
          if (!photoPath) throw new Error('La fotografía no devolvió una URL válida.');
        }
        await api.restocker.escalateMachineToSat(machine.id, {
          ...payload,
          photo_path: photoPath,
          photo_size_bytes: Number(this.escalatePhotoFile?.size || 0),
          photo_mime_type: String(this.escalatePhotoFile?.type || '')
        });
        this.escalateSuccess = 'Avería escalada al SAT.';
        this.resetEscalateDraft();
        this.showEscalateModal = false;
        await this.loadMyRoute();
      } catch (error) {
        this.escalateError = error?.message || 'No se pudo escalar la avería al SAT.';
      } finally {
        this.isEscalating = false;
      }
    },

    async enqueueIncidentOperation(operation, incident, payload, photo = null) {
      const restockerId = this.visitRestockerId;
      if (!restockerId) throw new Error('Inicia sesión como reponedor para guardar la operación.');
      const sequence = Date.now() * 1000 + (Number(this.incidentQueueSequence || 0) % 1000);
      this.incidentQueueSequence = (Number(this.incidentQueueSequence || 0) + 1) % 1000;
      return this.ensureIncidentQueue().enqueue({
        client_mutation_id: payload.client_mutation_id,
        restocker_id: restockerId,
        operation_type: operation,
        incident_id: incident?.id ?? null,
        machine_id: incident?.machine_id ?? incident?.id,
        machine_code: incident?.machine_code ?? null,
        payload,
        photo,
        photo_name: this.escalatePhotoName || null,
        sequence_order: sequence
      });
    },

    async syncPendingIncidentMutations() {
      const restockerId = this.visitRestockerId;
      if (!restockerId) return;
      if (!this.navigatorOnline) {
        this.incidentSyncError = 'Sin conexión. Las operaciones L1 siguen en la cola offline.';
        return;
      }
      if (this.isSyncingIncidents) return;

      this.isSyncingIncidents = true;
      this.incidentSyncError = '';
      this.incidentSyncMessage = '';
      let synced = 0;
      let conflicts = 0;
      try {
        const queue = this.ensureIncidentQueue();
        const pending = await queue.list(restockerId, [RESTOCKER_INCIDENT_PENDING]);
        for (const item of pending) {
          try {
            const payload = { ...item.payload };
            if (item.operation_type === RESTOCKER_INCIDENT_OPERATIONS.START_L1) {
              await api.restocker.startL1Incident(item.incident_id, payload);
            } else if (item.operation_type === RESTOCKER_INCIDENT_OPERATIONS.RESOLVE_L1) {
              await api.restocker.resolveL1Incident(item.incident_id, payload);
            } else if (item.operation_type === RESTOCKER_INCIDENT_OPERATIONS.ESCALATE_TO_SAT) {
              if (item.photo) {
                const uploaded = await api.restocker.uploadIncidentPhoto(item.photo, item.photo_name);
                const photoPath = this.extractPhotoEvidenceUrl(uploaded);
                if (!photoPath) throw new Error('La fotografía del escalado no devolvió una URL válida.');
                payload.photo_path = photoPath;
                payload.photo_size_bytes = Number(item.photo.size || 0);
                payload.photo_mime_type = String(item.photo.type || '');
              }
              await api.restocker.escalateMachineToSat(item.machine_id, payload);
            }
            await queue.remove(item.client_mutation_id);
            synced += 1;
          } catch (error) {
            if (this.isRetryableSyncFailure(error)) {
              this.incidentSyncError = this.syncRetryMessage(error, 'avisos L1');
              break;
            }
            await queue.markConflict(
              item.client_mutation_id,
              error?.message || 'La operación L1 offline fue rechazada por el servidor.'
            );
            conflicts += 1;
          }
        }

        await this.loadPendingIncidentQueue();
        if (synced > 0) await this.loadMyRoute();
        if (synced > 0 || conflicts > 0) {
          this.incidentSyncMessage = `${synced} operación(es) L1 sincronizada(s).${conflicts > 0 ? ` ${conflicts} conflicto(s) pendientes de archivar.` : ''}`;
        } else if (!this.incidentSyncError) {
          this.incidentSyncMessage = 'No hay operaciones L1 pendientes de sincronizar.';
        }
      } catch (error) {
        this.incidentSyncError = error?.message || 'No se pudo sincronizar la cola offline de avisos L1.';
      } finally {
        this.isSyncingIncidents = false;
      }
    },

    async archiveIncidentConflict(item) {
      if (!item?.client_mutation_id || this.isSyncingIncidents) return;
      this.isSyncingIncidents = true;
      try {
        const stopType = item.operation_type === RESTOCKER_INCIDENT_OPERATIONS.ESCALATE_TO_SAT && !item.incident_id
          ? 'MACHINE'
          : 'INCIDENT';
        const stopId = Number(item.incident_id || item.machine_id || 0);
        const reason = item.conflict_reason || 'La operación L1 offline ya no puede aplicarse.';
        await api.restocker.dumpIncidentConflict({
          stop_type: stopType,
          stop_id: stopId,
          operation_type: item.operation_type,
          machine_id: item.machine_id,
          incident_id: item.incident_id || null,
          client_mutation_id: item.client_mutation_id,
          client_occurred_at: item.payload?.client_occurred_at || item.created_at || new Date().toISOString(),
          reason,
          conflict: {
            operation_type: item.operation_type,
            stop_type: stopType,
            stop_id: stopId,
            reason,
            http_status: 409
          }
        });
        await this.ensureIncidentQueue().remove(item.client_mutation_id);
        await this.loadPendingIncidentQueue();
        this.incidentSyncMessage = 'Conflicto L1 archivado en auditoría.';
      } catch (error) {
        this.incidentSyncError = error?.message || 'No se pudo archivar el conflicto L1.';
      } finally {
        this.isSyncingIncidents = false;
      }
    },

    async loadPendingVisitQueue() {
      const restockerId = this.visitRestockerId;
      if (!restockerId) {
        this.pendingVisitMutations = [];
        return;
      }

      try {
        this.pendingVisitMutations = await this.ensureVisitQueue().list(restockerId);
      } catch (error) {
        this.pendingVisitMutations = [];
        this.visitSyncError = error?.message || 'No se pudo leer la cola offline de visitas.';
      }
    },

    async submitVisit() {
      if (this.visitSubmitting || !this.validateVisit()) return;

      const payload = this.buildVisitPayload();
      let photo = this.visitPhotoFile;
      this.visitSubmitting = true;
      this.visitSuccess = '';
      try {
        if (!this.navigatorOnline) {
          await this.queueOfflineVisit(payload, photo);
          return;
        }

        if (photo) {
          const uploaded = await api.restocker.uploadVisitPhoto(photo, this.visitPhotoName);
          const photoUrl = this.extractPhotoEvidenceUrl(uploaded);
          if (!photoUrl) {
            throw new Error('La subida de la fotografía no devolvió una URL de evidencia.');
          }
          payload.photo_evidence_url = photoUrl;
          this.visitForm.photo_evidence_url = photoUrl;
          photo = null;
        }

        const saved = await api.restocker.createRestockVisit(this.visitMachine.id, payload);
        const savedVisit = saved?.visit || saved;
        if (savedVisit && typeof savedVisit === 'object') {
          this.recentVisits = [savedVisit, ...this.recentVisits].slice(0, 5);
          if (savedVisit.cash_collection_summary) {
            await this.applyCashCollectionResult(savedVisit.cash_collection_summary);
          }
        }
        this.clearVisitPhoto();
        this.resetVisitDraft();
        this.showVisitModal = false;
        this.visitSuccess = `Visita registrada en ${this.visitMachine.code || 'la máquina'}.`;
        this.loadingActionMessage = this.visitSuccess;
        await this.loadMyRoute();
      } catch (error) {
        if (this.isNetworkFailure(error)) {
          await this.queueOfflineVisit(payload, photo);
        } else {
          this.visitError = error?.message || 'No se pudo registrar la visita de reposición.';
        }
      } finally {
        this.visitSubmitting = false;
      }
    },

    async queueOfflineVisit(payload, photo = null) {
      const machine = this.visitMachine;
      const restockerId = this.visitRestockerId;
      if (!machine?.id || !restockerId) {
        this.visitError = 'No se pudo identificar la máquina o el reponedor para guardar la visita offline.';
        return;
      }

      try {
        const sequence = Date.now() * 1000 + (Number(this.visitQueueSequence || 0) % 1000);
        this.visitQueueSequence = (Number(this.visitQueueSequence || 0) + 1) % 1000;
        await this.ensureVisitQueue().enqueue({
          client_mutation_id: payload.client_mutation_id,
          restocker_id: restockerId,
          machine_id: machine.id,
          machine_code: machine.code || null,
          payload,
          photo,
          photo_name: this.visitPhotoName || photo?.name || null,
          created_at: payload.completed_at,
          sequence_order: sequence
        });
        this.applyOptimisticVisit(machine, payload);
        await this.loadPendingVisitQueue();
        this.clearVisitPhoto();
        this.resetVisitDraft();
        this.showVisitModal = false;
        this.visitSuccess = 'Visita guardada en la cola offline. Se sincronizará al recuperar conexión.';
        this.loadingActionMessage = this.visitSuccess;
      } catch (error) {
        this.visitError = error?.message || 'No se pudo guardar la visita en la cola offline.';
      }
    },

    applyOptimisticVisit(machine, payload) {
      const items = this.visitForm.items || [];
      for (const item of items) {
        const added = Number(item.qty_added || 0);
        const withdrawn = this.visitItemWithdrawn(item);
        if (added > 0) {
          const stock = this.vanProductStocks.find(
            (row) => Number(row.product_id) === Number(item.product_id)
              && String(row.batch_code || 'SIN-LOTE') === String(item.loaded_batch_code || 'SIN-LOTE')
          );
          if (stock) {
            stock.quantity_available = Math.max(0, Number(stock.quantity_available || 0) - added);
            if (stock.usable_quantity !== undefined) {
              stock.usable_quantity = Math.max(0, Number(stock.usable_quantity || 0) - added);
            }
          }
        }

        const slot = this.visitPlanogram?.slots?.find(
          (row) => String(row.slot_code) === String(item.slot_code)
        );
        if (slot) {
          slot.current_estimated_qty = Math.max(0, Number(slot.current_estimated_qty || 0) - withdrawn + added);
          if (withdrawn >= Number(item.qty_before || 0)) {
            slot.fefo_withdrawal_required = false;
            slot.slot_expiry_status = 'OK';
            slot.current_batch_code = item.loaded_batch_code || null;
            slot.current_expiration_date = this.visitSelectedBatch(item)?.expiration_date || null;
          }
          slot.stock_status = slot.current_estimated_qty <= 0
            ? 'STOCKOUT'
            : (slot.current_estimated_qty <= Number(slot.min_threshold || 0) ? 'LOW_STOCK' : 'OK');
        }
      }

      const routeMachine = this.machines.find((row) => Number(row.id) === Number(machine.id));
      if (routeMachine && this.visitPlanogram?.slots) {
        const slots = this.visitPlanogram.slots.filter((slot) => slot.is_active !== false);
        const capacity = slots.reduce((total, slot) => total + Number(slot.max_capacity || 0), 0);
        const estimated = slots.reduce((total, slot) => total + Number(slot.current_estimated_qty || 0), 0);
        routeMachine.stockout_slots_count = slots.filter((slot) => Number(slot.current_estimated_qty || 0) <= 0).length;
        routeMachine.low_stock_slots_count = slots.filter((slot) => {
          const qty = Number(slot.current_estimated_qty || 0);
          return qty > 0 && qty <= Number(slot.min_threshold || 0);
        }).length;
        routeMachine.ok_slots_count = slots.filter((slot) => Number(slot.current_estimated_qty || 0) > Number(slot.min_threshold || 0)).length;
        routeMachine.total_capacity = capacity;
        routeMachine.total_estimated_qty = estimated;
        routeMachine.fill_rate_percent = capacity > 0 ? Math.round((estimated / capacity) * 10000) / 100 : 0;
        routeMachine.expired_slots_count = slots.filter((slot) => Number(slot.current_estimated_qty || 0) > 0 && slot.slot_expiry_status === 'EXPIRED').length;
        routeMachine.expiring_soon_slots_count = slots.filter((slot) => Number(slot.current_estimated_qty || 0) > 0 && slot.slot_expiry_status === 'EXPIRING_SOON').length;
        routeMachine.pending_visit_sync = true;
        this.visitMachine = routeMachine;
      }

      const localVisit = {
        id: `offline-${payload.client_mutation_id}`,
        visit_code: 'PENDIENTE',
        machine_id: machine.id,
        machine_code: machine.code || null,
        machine_location_name: machine.location_name || null,
        status: payload.status,
        completed_at: payload.completed_at,
        cabin_temp_celsius: payload.cabin_temp_celsius,
        units_added: items.reduce((total, item) => total + Number(item.qty_added || 0), 0),
        units_withdrawn: items.reduce((total, item) => total + this.visitItemWithdrawn(item), 0),
        is_offline_pending: true,
        cash_collection_pending: Boolean(payload.cash_collection)
      };
      this.recentVisits = [localVisit, ...this.recentVisits.filter((visit) => visit.id !== localVisit.id)].slice(0, 5);
    },

    async syncPendingVisits() {
      const restockerId = this.visitRestockerId;
      if (!restockerId) {
        this.visitSyncError = 'Inicia sesión como reponedor para sincronizar visitas.';
        return;
      }
      if (!this.navigatorOnline) {
        this.visitSyncError = 'Sin conexión. Las visitas seguirán guardadas en la cola offline.';
        return;
      }
      if (this.isSyncingVisits) return;

      this.isSyncingVisits = true;
      this.visitSyncError = '';
      this.visitSyncMessage = '';
      let synced = 0;
      let conflicts = 0;
      try {
        const queue = this.ensureVisitQueue();
        const pending = await queue.list(restockerId, [RESTOCK_VISIT_PENDING]);
        for (const item of pending) {
          try {
            const payload = { ...item.payload };
            if (item.photo) {
              const uploaded = await api.restocker.uploadVisitPhoto(item.photo, item.photo_name);
              const photoUrl = this.extractPhotoEvidenceUrl(uploaded);
              if (!photoUrl) throw new Error('La fotografía de la visita no devolvió una URL válida.');
              payload.photo_evidence_url = photoUrl;
            }
            await api.restocker.createRestockVisit(item.machine_id, payload);
            await queue.remove(item.client_mutation_id);
            synced += 1;
          } catch (error) {
            if (this.isRetryableSyncFailure(error)) {
              this.visitSyncError = this.syncRetryMessage(error, 'visitas');
              break;
            }
            await queue.markConflict(
              item.client_mutation_id,
              error?.message || 'La visita offline fue rechazada por el servidor.'
            );
            conflicts += 1;
          }
        }

        await this.loadPendingVisitQueue();
        if (synced > 0) await this.loadMyRoute();
        // El drenaje de omisiones va después de M34: una visita recién
        // sincronizada puede invalidar la omisión y forzar su volcado.
        await this.syncPendingRouteOverrides();
        if (synced > 0 || conflicts > 0) {
          this.visitSyncMessage = `${synced} visita(s) sincronizada(s).${conflicts > 0 ? ` ${conflicts} conflicto(s) pendientes de archivar.` : ''}`;
        } else if (!this.visitSyncError) {
          this.visitSyncMessage = 'No hay visitas pendientes de sincronizar.';
        }
      } catch (error) {
        this.visitSyncError = error?.message || 'No se pudo sincronizar la cola offline de visitas.';
      } finally {
        this.isSyncingVisits = false;
      }
    },

    async archiveVisitConflict(item) {
      if (!item?.client_mutation_id || this.isSyncingVisits) return;
      this.isSyncingVisits = true;
      this.visitSyncError = '';
      this.visitSyncMessage = '';
      try {
        await api.restocker.dumpVisitConflict({
          machine_id: item.machine_id,
          client_mutation_id: item.client_mutation_id,
          reason: item.conflict_reason || 'La visita offline ya no puede aplicarse.'
        });
        await this.ensureVisitQueue().remove(item.client_mutation_id);
        await this.loadPendingVisitQueue();
        this.visitSyncMessage = 'Conflicto archivado en auditoría. La cola local queda limpia.';
      } catch (error) {
        this.visitSyncError = error?.message || 'No se pudo archivar el conflicto offline.';
      } finally {
        this.isSyncingVisits = false;
      }
    },

    expiryStatusLabel(status) {
      const labels = { EXPIRED: 'Lote caducado', EXPIRING_SOON: 'Caducidad próxima ≤ 48 h', OK: 'Vigente' };
      return labels[status] || status || 'Sin estado';
    },

    expiryStatusStyle(status) {
      if (status === 'EXPIRED') {
        return { backgroundColor: 'var(--color-error-bg)', color: 'var(--color-error-text)' };
      }
      if (status === 'EXPIRING_SOON') {
        return { backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' };
      }
      return { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' };
    },

    async refreshVanStock() {
      try {
        const data = this.normalizeApiData(await api.restocker.getVanStocks());
        this.vanProductStocks = Array.isArray(data.stocks) ? data.stocks : [];
        this.vanStockKpis = data.kpis && typeof data.kpis === 'object' ? data.kpis : this.vanStockKpis;
        this.hasExpiredVanLots = data.has_expired_lots === true
          || Number(this.vanStockKpis.expired_lots || 0) > 0;
      } catch (error) {
        this.loadingActionError = error?.message || 'No se pudo refrescar el stock de la furgoneta.';
      }
    },

    /** Recepción atómica en un toque de la orden propia despachada (D3). */
    async confirmActiveLoadingOrder() {
      const order = this.activeLoadingOrderData;
      if (!order?.id || !this.activeLoadingOrderIsDispatched) return;

      this.isConfirmingLoading = true;
      this.loadingActionError = '';
      this.loadingActionMessage = '';
      try {
        const detail = this.normalizeApiData(await api.restocker.confirmLoadingOrder(order.id));
        if (detail?.order) {
          this.activeLoadingOrder = detail;
        } else {
          await this.loadMyRoute();
        }
        this.loadingActionMessage = `Recepción confirmada: ${order.order_code} ya está en tu furgoneta.`;
        await this.refreshVanStock();
      } catch (error) {
        this.loadingActionError = error?.message || 'No se pudo confirmar la recepción de la orden.';
      } finally {
        this.isConfirmingLoading = false;
      }
    },

    currentLoadingLotBalance(item) {
      const batch = item?.batch_code || 'SIN-LOTE';
      const stock = this.vanProductStocks.find(
        (row) => Number(row.product_id) === Number(item?.product_id)
          && String(row.batch_code || 'SIN-LOTE') === String(batch)
      );
      return Number(stock?.quantity_available ?? item?.van_stock_before_reconcile ?? 0);
    },

    /** Abre el cuadre con el saldo real por lote de la furgoneta (QA 4). */
    async     serializeReconcileDraft() {
      return reconcileDraftSnapshot(this.reconcileLoadingForm);
    },

    async openReconcileLoadingModal() {
      const order = this.activeLoadingOrderData;
      if (!order?.id || !this.activeLoadingOrderIsConfirmed) return;

      this.reconcileLoadingError = '';
      await this.refreshVanStock();
      this.reconcileLoadingForm = {
        notes: order.reconciliation_notes || '',
        items: this.activeLoadingOrderItems
          .filter((item) => item.is_active !== false && Number(item.dispatched_qty || 0) > 0)
          .map((item) => {
            const balance = this.currentLoadingLotBalance(item);
            const suggestedRestocked = Math.max(0, Number(item.suggested_restocked_in_machines_qty || 0));
            const suggestedWithdrawn = Math.max(0, Number(item.suggested_withdrawn_spoilage_qty || 0));
            return {
              product_id: item.product_id,
              product_sku: item.product_sku,
              product_name: item.product_name,
              batch_code: item.batch_code || 'SIN-LOTE',
              expiration_date: item.expiration_date,
              dispatched_qty: Number(item.dispatched_qty),
              van_stock_before_reconcile: balance,
              restocked_in_machines_qty: suggestedRestocked,
              withdrawn_spoilage_qty: suggestedWithdrawn,
              counted_return_qty: Math.max(0, balance - suggestedRestocked - suggestedWithdrawn)
            };
          })
      };
      this.reconcileLoadingBaseline = reconcileDraftSnapshot(this.reconcileLoadingForm);
      this.showReconcileLoadingModal = true;
    },

    closeReconcileLoadingModal() {
      this.showReconcileLoadingModal = false;
      this.reconcileLoadingError = '';
      this.reconcileLoadingBaseline = null;
    },

    reconcileLoadingExpected(item) {
      return Number(item.van_stock_before_reconcile || 0)
        - Number(item.restocked_in_machines_qty || 0)
        - Number(item.withdrawn_spoilage_qty || 0);
    },

    reconcileLoadingDiscrepancy(item) {
      return Number(item.counted_return_qty || 0) - this.reconcileLoadingExpected(item);
    },

    validateLoadingReconciliation() {
      this.reconcileLoadingError = '';
      if (this.reconcileLoadingForm.items.length === 0) {
        this.reconcileLoadingError = 'No hay líneas despachadas que liquidar.';
        return false;
      }

      const invalid = this.reconcileLoadingForm.items.find(
        (item) => Number(item.restocked_in_machines_qty || 0) < 0
          || Number(item.withdrawn_spoilage_qty || 0) < 0
          || Number(item.counted_return_qty || 0) < 0
          || Number(item.restocked_in_machines_qty || 0) + Number(item.withdrawn_spoilage_qty || 0)
            > Number(item.van_stock_before_reconcile || 0)
      );
      if (invalid) {
        this.reconcileLoadingError = `El cuadre de ${invalid.product_name} excede el saldo del lote o contiene negativos.`;
        return false;
      }

      if (this.reconcileLoadingHasDiscrepancy && this.realLength(this.reconcileLoadingForm.notes) < 20) {
        this.reconcileLoadingError = 'El descuadre exige una justificación de al menos 20 caracteres reales (Art. V.1).';
        return false;
      }

      return true;
    },

    async submitLoadingReconciliation() {
      const order = this.activeLoadingOrderData;
      if (!order?.id || !this.validateLoadingReconciliation()) return;

      this.isReconcilingLoading = true;
      this.loadingActionError = '';
      this.loadingActionMessage = '';
      try {
        const detail = this.normalizeApiData(await api.restocker.reconcileLoadingOrder(order.id, {
          reconciliation_notes: this.reconcileLoadingForm.notes,
          items: this.reconcileLoadingForm.items.map((item) => ({
            product_id: Number(item.product_id),
            restocked_in_machines_qty: Number(item.restocked_in_machines_qty || 0),
            withdrawn_spoilage_qty: Number(item.withdrawn_spoilage_qty || 0),
            counted_return_qty: Number(item.counted_return_qty || 0)
          }))
        }));

        if (detail?.order) {
          this.lastReconciledOrder = detail;
          this.activeLoadingOrder = null;
        } else {
          await this.loadMyRoute();
        }
        this.reconcileLoadingBaseline = null;
        this.showReconcileLoadingModal = false;
        this.loadingActionMessage = `Cierre liquidado: ${order.order_code}. El stock de tu furgoneta queda cuadrado.`;
        await this.refreshVanStock();
      } catch (error) {
        this.reconcileLoadingError = error?.message || 'No se pudo liquidar el cierre de la orden.';
      } finally {
        this.isReconcilingLoading = false;
      }
    },

    // ─────────────────────────────────────────────────────────────────────
    // Recaudación, cambio y conserjería (Módulo 35, T-CCV-11)
    // ─────────────────────────────────────────────────────────────────────

    machinePendingRefunds(machine) {
      return Array.isArray(machine?.pending_reception_refunds)
        ? machine.pending_reception_refunds
        : [];
    },

    machinePendingRefundsCount(machine) {
      const explicit = Number(machine?.pending_reception_refunds_count);
      if (Number.isFinite(explicit) && explicit >= 0) return explicit;
      return this.machinePendingRefunds(machine).length;
    },

    sanitizeCashCollection(row) {
      if (!row || typeof row !== 'object') return null;
      const clean = {};
      for (const key of CASH_COLLECTION_PUBLIC_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(row, key)) clean[key] = row[key];
      }
      if (!clean.id && !clean.collection_code) return null;
      return clean;
    },

    sanitizeCashReceipt(row) {
      const clean = {};
      for (const key of CASH_RECEIPT_FIELDS) {
        clean[key] = row && Object.prototype.hasOwnProperty.call(row, key) ? row[key] : null;
      }
      return clean;
    },

    openCashCollection(machine, context = 'INDEPENDENT') {
      this.closeSheet();
      const target = machine || this.visitMachine;
      if (!target?.id) return;
      if (!this.machineCanRestock(target)) {
        this.loadingActionError = this.machineRestockBlockReason(target);
        return;
      }

      this.cashContext = context === 'VISIT' ? 'VISIT' : 'INDEPENDENT';
      this.cashMachine = target;
      this.cashError = '';
      this.cashSuccess = '';
      this.cashSalesCounterTouched = false;

      if (this.cashContext === 'VISIT' && String(this.visitCashForm?.bag_seal_code || '').trim() !== '') {
        this.cashForm = { ...this.visitCashForm };
      } else {
        this.cashForm = blankCashForm();
        this.cashForm.client_mutation_id = createClientMutationId();
        this.cashForm.collected_at = new Date().toISOString();
      }
      if (!this.cashForm.client_mutation_id) this.cashForm.client_mutation_id = createClientMutationId();
      if (!this.cashForm.collected_at) this.cashForm.collected_at = new Date().toISOString();

      const prefill = this.pendingDexPrefillByMachine?.[Number(target.id)];
      if (prefill && Number.isFinite(Number(prefill.value))
        && String(this.cashForm.sales_counter_reading ?? '') === '') {
        this.cashForm.sales_counter_reading = Number(prefill.value);
        this.cashForm.dex_audit_id = Number(prefill.dex_audit_id || 0) || null;
      }
      this.showCashModal = true;
    },

    onVisitCashToggle() {
      if (!this.visitCashEnabled) {
        this.visitCashForm = blankCashForm();
        if (this.cashContextIsVisit) this.showCashModal = false;
        return;
      }
      this.openCashCollection(this.visitMachine, 'VISIT');
    },

    selectCashRefund(refund) {
      const id = Number(refund?.id || 0);
      if (id < 1) return;
      if (Number(this.cashForm.linked_refund_request_id || 0) === id) {
        this.cashForm.linked_refund_request_id = null;
        this.cashForm.reception_cash_delivered_eur = 0;
        this.cashForm.receptionist_name = '';
        return;
      }
      this.cashForm.linked_refund_request_id = id;
      this.cashForm.reception_cash_delivered_eur = Number(refund.claimed_amount || 0);
    },

    buildCashCollectionPayload(form) {
      const reset = form?.is_counter_reset === true;
      const reception = Number(form?.reception_cash_delivered_eur || 0);
      const refundId = Number(form?.linked_refund_request_id || 0) || null;
      return {
        client_mutation_id: form?.client_mutation_id || createClientMutationId(),
        bag_seal_code: String(form?.bag_seal_code || '').trim().toUpperCase(),
        sales_counter_reading: Number(form?.sales_counter_reading),
        change_tubes_loaded_eur: Number(form?.change_tubes_loaded_eur || 0),
        is_counter_reset: reset,
        counter_reset_notes: reset ? String(form?.counter_reset_notes || '').trim() : null,
        reception_cash_delivered_eur: reception,
        receptionist_name: reception > 0 ? String(form?.receptionist_name || '').trim() : null,
        linked_refund_request_id: refundId,
        route_notes: String(form?.route_notes || '').trim() || null,
        collected_at: form?.collected_at || new Date().toISOString(),
        dex_audit_id: Number(form?.dex_audit_id || 0) || null
      };
    },

    validateCashForm(form, machine, forVisit = false) {
      if (forVisit && this.visitIsThermalAbort) {
        return { ok: false, error: 'El aborto térmico no admite recaudación ni carga de cambio (Art. II.2).', payload: null };
      }
      if (!machine?.id) {
        return { ok: false, error: 'No hay una máquina seleccionada para la recaudación.', payload: null };
      }

      const seal = String(form?.bag_seal_code || '').trim().toUpperCase();
      if (!/^[A-Z0-9_-]{6,40}$/.test(seal) || !/[0-9]{3,}/.test(seal)) {
        return {
          ok: false,
          error: 'El precinto debe tener 6–40 caracteres A–Z, 0–9, guion o guion bajo y al menos 3 dígitos (C1).',
          payload: null
        };
      }

      const reset = form?.is_counter_reset === true;
      const notes = String(form?.counter_reset_notes || '').trim();
      if (reset) {
        const blocks = notes.match(/[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ]+/g) || [];
        if (notes.length < 20 || blocks.length < 3) {
          return {
            ok: false,
            error: 'El reseteo del contador exige una nota de al menos 20 caracteres reales y 3 bloques alfanuméricos (Art. V.1).',
            payload: null
          };
        }
      }

      if (form?.sales_counter_reading === '' || form?.sales_counter_reading === null || form?.sales_counter_reading === undefined) {
        return { ok: false, error: 'Registra la lectura actual del contador de ventas.', payload: null };
      }
      const sales = Number(form.sales_counter_reading);
      if (!Number.isFinite(sales) || sales < 0 || sales > 9999999.99) {
        return { ok: false, error: 'La lectura del contador debe estar entre 0,00 € y 9.999.999,99 € (C3).', payload: null };
      }

      const change = Number(form?.change_tubes_loaded_eur || 0);
      if (!Number.isFinite(change) || change < 0 || change > 500) {
        return { ok: false, error: 'La carga de tubos de cambio debe estar entre 0,00 € y 500,00 € (C3).', payload: null };
      }

      const delivery = Number(form?.reception_cash_delivered_eur || 0);
      if (!Number.isFinite(delivery) || delivery < 0 || delivery > 10) {
        return { ok: false, error: 'La entrega en conserjería no puede superar 10,00 € (D3, QA 2).', payload: null };
      }

      const refundId = Number(form?.linked_refund_request_id || 0) || null;
      if (refundId !== null) {
        const refund = this.machinePendingRefunds(machine).find(
          (row) => Number(row.id) === refundId
        );
        if (!refund) {
          return { ok: false, error: 'El reintegro seleccionado ya no está pendiente en esta máquina.', payload: null };
        }
        if (Math.abs(Number(refund.claimed_amount || 0) - delivery) > 0.001) {
          return { ok: false, error: 'La entrega debe coincidir exactamente con el importe reclamado del reintegro.', payload: null };
        }
      }

      if (delivery > 0) {
        if (machine.has_physical_reception !== true) {
          return { ok: false, error: 'Esta sede no tiene conserjería física para entregar efectivo (D3).', payload: null };
        }
        const receptionist = String(form?.receptionist_name || '').trim();
        if (receptionist.length < 3 || receptionist.length > 120) {
          return { ok: false, error: 'Indica el nombre del conserje (3–120 caracteres) que recibe el efectivo (D3).', payload: null };
        }
      }

      return { ok: true, error: '', payload: this.buildCashCollectionPayload({ ...form, bag_seal_code: seal }) };
    },

    async saveCashFromModal() {
      if (this.cashSubmitting) return;
      const result = this.validateCashForm(this.cashForm, this.cashModalMachine, this.cashContextIsVisit);
      if (!result.ok) {
        this.cashError = result.error;
        return;
      }

      this.cashError = '';
      if (this.cashContextIsVisit) {
        this.visitCashForm = { ...this.cashForm, bag_seal_code: result.payload.bag_seal_code };
        this.visitCashEnabled = true;
        this.cashSuccess = 'Recaudación preparada para registrarse de forma atómica con la visita.';
        this.loadingActionMessage = this.cashSuccess;
        this.showCashModal = false;
        this.resetCashDraft();
        return;
      }

      await this.submitIndependentCashCollection(result.payload);
    },

    resetCashDraft() {
      const mutationId = this.cashForm?.client_mutation_id || '';
      const collectedAt = this.cashForm?.collected_at || new Date().toISOString();
      this.cashForm = blankCashForm();
      this.cashForm.client_mutation_id = mutationId || createClientMutationId();
      this.cashForm.collected_at = collectedAt;
      this.cashSalesCounterTouched = false;
    },

    cancelCashModal() {
      if (this.cashContextIsVisit && String(this.visitCashForm?.bag_seal_code || '').trim() === '') {
        this.visitCashEnabled = false;
      }
      this.showCashModal = false;
      this.cashError = '';
      this.resetCashDraft();
    },

    async submitIndependentCashCollection(payload) {
      if (!this.cashModalMachine?.id) return;
      this.cashSubmitting = true;
      this.cashError = '';
      this.cashSuccess = '';
      try {
        if (!this.navigatorOnline) {
          await this.queueOfflineCashCollection(payload);
          return;
        }

        const response = await api.restocker.createCashCollection(this.cashModalMachine.id, payload);
        const collection = this.normalizeApiData(response);
        await this.applyCashCollectionResult(collection);
        this.cashSuccess = `Recaudación ${collection.collection_code || ''} registrada en bolsa precintada.`;
        this.loadingActionMessage = this.cashSuccess;
        this.showCashModal = false;
        this.resetCashDraft();
      } catch (error) {
        if (this.isNetworkFailure(error)) {
          await this.queueOfflineCashCollection(payload);
        } else {
          this.cashError = error?.message || 'No se pudo registrar la recaudación en ruta.';
        }
      } finally {
        this.cashSubmitting = false;
      }
    },

    async queueOfflineCashCollection(payload) {
      const machine = this.cashModalMachine;
      const restockerId = this.cashRestockerId;
      if (!machine?.id || !restockerId) {
        this.cashError = 'No se pudo identificar la máquina o el reponedor para guardar la recaudación offline.';
        return;
      }

      try {
        const sequence = Date.now() * 1000 + (Number(this.cashQueueSequence || 0) % 1000);
        this.cashQueueSequence = (Number(this.cashQueueSequence || 0) + 1) % 1000;
        await this.ensureCashQueue().enqueue({
          client_mutation_id: payload.client_mutation_id,
          restocker_id: restockerId,
          machine_id: machine.id,
          machine_code: machine.code || null,
          payload,
          created_at: payload.collected_at,
          sequence_order: sequence
        });
        this.applyOptimisticCash(machine, payload);
        await this.loadPendingCashQueue();
        this.showCashModal = false;
        this.resetCashDraft();
        this.cashSuccess = 'Recaudación guardada en la cola offline. Se sincronizará al recuperar conexión.';
        this.loadingActionMessage = this.cashSuccess;
      } catch (error) {
        this.cashError = error?.message || 'No se pudo guardar la recaudación en la cola offline.';
      }
    },

    applyOptimisticCash(machine, payload) {
      machine.has_prior_cash_collection = true;
      const refundId = Number(payload?.linked_refund_request_id || 0);
      if (refundId > 0) {
        machine.pending_reception_refunds = this.machinePendingRefunds(machine).filter(
          (row) => Number(row.id) !== refundId
        );
        machine.pending_reception_refunds_count = machine.pending_reception_refunds.length;
        this.pendingReceptionRefunds = this.pendingReceptionRefunds.filter(
          (row) => Number(row.id) !== refundId
        );
      }

      const summary = this.cashRouteSummary;
      this.cashRouteSummary = {
        ...summary,
        total_collections_count: Number(summary.total_collections_count || 0) + 1,
        total_change_tubes_loaded_eur: Math.round((Number(summary.total_change_tubes_loaded_eur || 0) + Number(payload.change_tubes_loaded_eur || 0)) * 100) / 100,
        total_reception_cash_delivered_eur: Math.round((Number(summary.total_reception_cash_delivered_eur || 0) + Number(payload.reception_cash_delivered_eur || 0)) * 100) / 100,
        pending_vault_bags_count: Number(summary.pending_vault_bags_count || 0) + 1,
        last_collected_at: payload.collected_at || new Date().toISOString()
      };

      const local = {
        id: `offline-${payload.client_mutation_id}`,
        collection_code: 'PENDIENTE',
        machine_id: machine.id,
        machine_code: machine.code || null,
        bag_seal_code: payload.bag_seal_code,
        sales_counter_reading: payload.sales_counter_reading,
        change_tubes_loaded_eur: payload.change_tubes_loaded_eur,
        reception_cash_delivered_eur: payload.reception_cash_delivered_eur,
        receptionist_name: payload.receptionist_name,
        linked_refund_request_id: payload.linked_refund_request_id,
        has_reception_receipt: Number(payload.reception_cash_delivered_eur || 0) > 0,
        status: 'PENDING_SYNC',
        status_label: 'Pendiente de sincronizar',
        collected_at: payload.collected_at,
        is_offline_pending: true
      };
      this.recentCashCollections = [local, ...this.recentCashCollections].slice(0, 20);
    },

    async applyCashCollectionResult(collection, options = {}) {
      const clean = this.sanitizeCashCollection(collection);
      if (!clean) return;

      this.recentCashCollections = [
        clean,
        ...this.recentCashCollections.filter(
          (row) => String(row.id) !== String(clean.id)
            && String(row.collection_code || '') !== String(clean.collection_code || '')
        )
      ].slice(0, 20);

      const machineId = Number(clean.machine_id || 0);
      const machine = this.machines.find((row) => Number(row.id) === machineId);
      if (machine) {
        machine.has_prior_cash_collection = true;
        const refundId = Number(clean.linked_refund_request_id || 0);
        if (refundId > 0) {
          machine.pending_reception_refunds = this.machinePendingRefunds(machine).filter(
            (row) => Number(row.id) !== refundId
          );
          machine.pending_reception_refunds_count = machine.pending_reception_refunds.length;
        }
      }
      const refundId = Number(clean.linked_refund_request_id || 0);
      if (refundId > 0) {
        this.pendingReceptionRefunds = this.pendingReceptionRefunds.filter(
          (row) => Number(row.id) !== refundId
        );
      }

      const summary = this.cashRouteSummary;
      this.cashRouteSummary = {
        ...summary,
        total_collections_count: Number(summary.total_collections_count || 0) + 1,
        total_change_tubes_loaded_eur: Math.round((Number(summary.total_change_tubes_loaded_eur || 0) + Number(clean.change_tubes_loaded_eur || 0)) * 100) / 100,
        total_reception_cash_delivered_eur: Math.round((Number(summary.total_reception_cash_delivered_eur || 0) + Number(clean.reception_cash_delivered_eur || 0)) * 100) / 100,
        pending_vault_bags_count: Number(summary.pending_vault_bags_count || 0) + 1,
        last_collected_at: clean.collected_at || new Date().toISOString()
      };

      const hasReceipt = clean.has_reception_receipt === true
        || Number(clean.reception_cash_delivered_eur || 0) > 0;
      if (options.openReceipt !== false && hasReceipt && clean.id) {
        await this.openCashReceipt(clean);
      }
    },

    async openCashReceipt(collection) {
      const id = Number(collection?.id || 0);
      if (id < 1) return;
      this.showCashReceiptModal = true;
      this.cashReceipt = {};
      this.cashReceiptLoading = true;
      this.cashReceiptError = '';
      try {
        const response = await api.restocker.getCashCollectionReceptionReceipt(id);
        this.cashReceipt = this.sanitizeCashReceipt(this.normalizeApiData(response));
      } catch (error) {
        this.cashReceiptError = error?.message || 'No se pudo recuperar el recibo de conserjería.';
      } finally {
        this.cashReceiptLoading = false;
      }
    },

    closeCashReceipt() {
      this.showCashReceiptModal = false;
      this.cashReceipt = {};
      this.cashReceiptError = '';
    },

    printCashReceipt() {
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
      }
    },

    // ─────────────────────────────────────────────────────────────────────
    // Auditorías EVA-DTS `.dex` online/offline (Módulo 39, T-DEX-12)
    // ─────────────────────────────────────────────────────────────────────

    async openDexModal(machine, options = {}) {
      this.closeSheet();
      const target = machine || null;
      if (!target?.id) return;

      this.dexMachine = target;
      this.dexFromVisit = options.fromVisit === true;
      this.resetDexDraft();
      this.dexHistory = [];
      this.dexError = '';
      this.dexSuccess = '';
      this.dexThermalAudit = null;
      this.dexSuggestedEscalation = null;
      const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
      this.dexTrigger = options.trigger || activeElement || null;
      this.showDexModal = true;

      const focusInitial = () => this.focusDexClose();
      if (typeof this.$nextTick === 'function') this.$nextTick(focusInitial);
      else focusInitial();

      await Promise.all([
        this.loadDexHistory(target.id),
        this.loadPendingDexQueue()
      ]);
    },

    focusDexClose() {
      const closeButton = this.$refs?.dexCloseButton;
      if (closeButton && typeof closeButton.focus === 'function') closeButton.focus();
    },

    restoreDexFocus() {
      const trigger = this.dexTrigger;
      this.dexTrigger = null;
      if (!trigger || typeof trigger.focus !== 'function') return;

      const focusTrigger = () => {
        if (trigger.isConnected === false) return;
        trigger.focus();
      };
      if (typeof this.$nextTick === 'function') this.$nextTick(focusTrigger);
      else focusTrigger();
    },

    dexFocusableElements() {
      const dialog = this.$refs?.dexDialog;
      if (!dialog || typeof dialog.querySelectorAll !== 'function') return [];
      const selector = [
        'a[href]',
        'button:not([disabled])',
        'input:not([disabled]):not([type="hidden"])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        '[tabindex]:not([tabindex="-1"])'
      ].join(', ');
      return Array.from(dialog.querySelectorAll(selector))
        .filter((element) => element && typeof element.focus === 'function')
        .filter((element) => !element.hidden && (typeof element.getClientRects !== 'function' || element.getClientRects().length > 0));
    },

    trapDexFocus(event) {
      const dialog = this.$refs?.dexDialog;
      if (!dialog) return;
      const focusable = this.dexFocusableElements();
      if (focusable.length === 0) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        if (typeof dialog.focus === 'function') dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const inside = !!(active && typeof dialog.contains === 'function' && dialog.contains(active));
      if (event.shiftKey && (!inside || active === first || active === dialog)) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || active === last || active === dialog)) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        first.focus();
      }
    },

    handleDexKeydown(event) {
      if (!this.showDexModal || event?.key == null) return;
      if (event.key === 'Escape') {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        this.handleModalEscape(event);
        return;
      }
      if (event.key === 'Tab') this.trapDexFocus(event);
    },

    resetDexDraft() {
      this.dexFile = null;
      this.dexFileName = '';
      this.dexRawPayload = '';
      this.dexPreview = null;
    },

    closeDexModal() {
      this.showDexModal = false;
      this.dexMachine = null;
      this.dexFromVisit = false;
      this.resetDexDraft();
      this.dexError = '';
      this.dexSuccess = '';
      this.restoreDexFocus();
    },

    async handleDexFile(event) {
      const file = event?.target?.files?.[0] ?? null;
      this.dexError = '';
      this.dexSuccess = '';
      this.dexPreview = null;
      this.dexFileName = file?.name || '';
      this.dexFile = file;
      if (!file) return;

      try {
        const preview = await previewDexFile(file, { role: DEX_PREVIEW_ROLES.RESTOCKER });
        if (!preview?.ok) {
          this.dexError = preview?.errors?.[0]?.message || 'El fichero .dex no supera el pre-filtro.';
          this.dexFile = null;
          return;
        }
        this.dexPreview = preview;
      } catch (error) {
        this.dexFile = null;
        this.dexError = error?.message || 'No se pudo leer el fichero .dex.';
      }
    },

    buildDexImportPayload(clientMutationId, rawPayload) {
      return {
        raw_payload: rawPayload,
        original_filename: this.dexFileName || 'volcado.dex',
        captured_at: new Date().toISOString(),
        client_mutation_id: clientMutationId
      };
    },

    async submitDexAudit() {
      if (!this.dexMachine?.id || !this.dexFile || this.dexSubmitting) return;
      if (!this.dexPreview?.ok) {
        this.dexError = 'Selecciona un volcado .dex válido antes de importarlo.';
        return;
      }
      const restockerId = Number(this.visitRestockerId || 0);
      if (!(restockerId > 0)) {
        this.dexError = 'Inicia sesión como reponedor para importar auditorías .dex.';
        return;
      }

      this.dexSubmitting = true;
      this.dexError = '';
      this.dexSuccess = '';
      const clientMutationId = createClientMutationId();
      const machineId = Number(this.dexMachine.id);
      let queuedPayload = null;

      try {
        const rawPayload = await readDexFileText(this.dexFile);
        const preview = await previewDexFile(this.dexFile, { role: DEX_PREVIEW_ROLES.RESTOCKER });
        if (!preview?.ok) {
          this.dexError = preview?.errors?.[0]?.message || 'El fichero .dex no supera el pre-filtro.';
          return;
        }
        const payload = this.buildDexImportPayload(clientMutationId, rawPayload);
        queuedPayload = {
          client_mutation_id: clientMutationId,
          machine_id: machineId,
          machine_code: this.dexMachine.code || this.dexMachine.machine_code || null,
          captured_at: payload.captured_at,
          raw_payload: rawPayload,
          original_filename: payload.original_filename
        };

        if (!this.navigatorOnline) {
          await this.enqueueDexAudit(queuedPayload);
          this.dexSuccess = 'Volcado .dex guardado en el dispositivo: pendiente de sincronizar.';
          await this.loadPendingDexQueue();
          this.resetDexDraft();
          return;
        }

        const response = await api.restocker.importDexAudit(machineId, payload);
        const data = this.normalizeApiData(response);
        this.applyDexImportResult(data, machineId);
      } catch (error) {
        if (queuedPayload && this.isRetryableSyncFailure(error)) {
          await this.enqueueDexAudit(queuedPayload);
          this.dexSuccess = 'Sin conexión con el servidor: el volcado .dex queda en la cola local.';
          await this.loadPendingDexQueue();
          this.resetDexDraft();
        } else {
          this.dexError = error?.message || 'No se pudo importar el volcado .dex.';
        }
      } finally {
        this.dexSubmitting = false;
      }
    },

    applyDexImportResult(data, machineId) {
      const audit = data?.audit || data || {};
      const auditId = Number(audit.id || 0);
      this.dexThermalAudit = null;
      this.dexSuggestedEscalation = null;
      if (auditId > 0 && this.dexFromVisit) {
        this.visitForm.dex_audit_id = auditId;
      }

      if (data?.has_thermal_alert === true || audit.has_thermal_alert === true) {
        this.dexThermalAudit = audit;
        this.dexSuggestedEscalation = data?.suggested_escalation_payload || null;
      }

      const prefill = Number(data?.prefill_sales_counter_reading_eur);
      if (Number.isFinite(prefill) && prefill >= 0) {
        this.applyDexPrefill(machineId, prefill, audit);
      }

      this.dexSuccess = data?.idempotent_replay === true
        ? 'Volcado ya registrado: replay idempotente confirmado.'
        : 'Auditoría .dex importada correctamente.';
      this.resetDexDraft();
      this.loadDexHistory(machineId);
    },

    applyDexPrefill(machineId, value, audit) {
      const id = Number(machineId);
      if (!(id > 0) || !Number.isFinite(Number(value))) return;

      this.pendingDexPrefillByMachine = {
        ...this.pendingDexPrefillByMachine,
        [id]: {
          value: Number(value),
          dex_audit_id: Number(audit?.id || 0) || null,
          audit_code: audit?.audit_code || null
        }
      };

      if (this.showCashModal && Number(this.cashMachine?.id) === id && this.cashSalesCounterTouched !== true) {
        this.cashForm.sales_counter_reading = Number(value);
        this.cashForm.dex_audit_id = Number(audit?.id || 0) || null;
      }
      if (this.visitCashForm && Number(this.visitMachine?.id) === id
        && String(this.visitCashForm.sales_counter_reading ?? '') === '') {
        this.visitCashForm.sales_counter_reading = Number(value);
        this.visitCashForm.dex_audit_id = Number(audit?.id || 0) || null;
      }
    },

    async loadDexHistory(machineId) {
      const id = Number(machineId);
      if (!(id > 0)) return;
      if (!this.navigatorOnline) return;

      this.dexLoading = true;
      try {
        const response = await api.restocker.getDexAudits(id);
        const data = this.normalizeApiData(response);
        this.dexHistory = Array.isArray(data?.audits) ? data.audits : [];
      } catch (error) {
        if (!this.isRetryableSyncFailure(error)) {
          this.dexError = error?.message || 'No se pudo cargar el historial .dex.';
        }
      } finally {
        this.dexLoading = false;
      }
    },

    dexAuditUnits(audit) {
      const value = Number(audit?.va1_total_vend_units);
      return Number.isFinite(value) ? value : 0;
    },

    dexAuditDeltaUnits(audit) {
      const raw = audit?.delta_vend_units;
      if (raw === null || raw === undefined || raw === '') return null;
      const value = Number(raw);
      return Number.isFinite(value) ? value : null;
    },

    dexAuditDeltaLabel(audit) {
      const units = this.dexAuditDeltaUnits(audit);
      return units === null ? '—' : `${units} u`;
    },

    dexAuditHasThermal(audit) {
      return audit?.has_thermal_alert === true;
    },

    dexThermalCodes(audit) {
      return (Array.isArray(audit?.events) ? audit.events : [])
        .filter((event) => ['CRITICAL', 'WARNING'].includes(String(event?.severity || '').toUpperCase()))
        .map((event) => String(event?.event_code || ''))
        .filter((code) => code !== '');
    },

    dexSuggestedFor(audit) {
      const codes = this.dexThermalCodes(audit);
      return {
        breakdown_category: 'TEMPERATURE_COLD',
        internal_note: `[DEX ${audit?.audit_code || 'SIN-CÓDIGO'}] Códigos EA1/EA2: ${codes.join(', ') || 'ALERTA_TERMICA'}`
      };
    },

    openDexEscalation(audit) {
      const target = audit || this.dexThermalAudit;
      if (!target || !this.dexMachine) return;
      const suggestion = this.dexSuggestedEscalation || this.dexSuggestedFor(target);
      this.showDexModal = false;
      this.resetDexDraft();
      this.openEscalate(this.dexMachine, null, {
        category: suggestion?.breakdown_category || 'TEMPERATURE_COLD',
        internalNote: suggestion?.internal_note || this.dexSuggestedFor(target).internal_note,
        dexAuditId: target.id
      });
    },

    ensureDexQueue() {
      if (!this.dexQueue) {
        this.dexQueue = new DexAuditOfflineQueue();
      }
      return this.dexQueue;
    },

    ensureUsageWearQueue() {
      if (!this.usageWearQueue) {
        this.usageWearQueue = new UsageWearOfflineQueue();
      }
      return this.usageWearQueue;
    },

    async loadPendingUsageWearQueue() {
      const restockerId = Number(this.visitRestockerId || 0);
      if (!(restockerId > 0)) {
        this.pendingUsageWearMutations = [];
        return;
      }
      try {
        this.pendingUsageWearMutations = await this.ensureUsageWearQueue().list(restockerId);
      } catch (error) {
        this.pendingUsageWearMutations = [];
        this.usageWearSyncError = error?.message || 'No se pudo leer la cola offline de contadores.';
      }
    },

    usageWearMachinePending(machine) {
      const machineId = Number(machine?.id ?? machine?.machine_id ?? 0);
      if (!(machineId > 0)) return false;
      return (this.pendingUsageWearMutations || []).some(
        (item) => item.operation_type === 'RECORD_MANUAL_USAGE_READING'
          && Number(item.machine_id) === machineId
          && item.status === USAGE_WEAR_PENDING
      );
    },

    async enqueueUsageWearReading(payload) {
      const restockerId = Number(this.visitRestockerId || 0);
      if (!(restockerId > 0) || !this.usageReadingMachine?.id) {
        throw new Error('Inicia sesión como reponedor para guardar la lectura del contador.');
      }
      const sequence = Date.now() * 1000 + (Number(this.usageWearQueueSequence || 0) % 1000);
      this.usageWearQueueSequence = (Number(this.usageWearQueueSequence || 0) + 1) % 1000;

      return this.ensureUsageWearQueue().enqueue({
        client_mutation_id: payload.client_mutation_id,
        user_id: restockerId,
        actor_role: 'RESTOCKER',
        operation_type: 'RECORD_MANUAL_USAGE_READING',
        machine_id: this.usageReadingMachine.id,
        payload,
        created_at: new Date().toISOString(),
        sequence_order: sequence
      });
    },

    async syncPendingUsageWear() {
      const restockerId = Number(this.visitRestockerId || 0);
      if (!(restockerId > 0) || this.isSyncingUsageWear) return;
      if (!this.navigatorOnline) {
        this.usageWearSyncError = 'Sin conexión. Las lecturas de contador seguirán guardadas en la cola offline.';
        return;
      }

      this.isSyncingUsageWear = true;
      this.usageWearSyncError = '';
      try {
        const summary = await this.ensureUsageWearQueue().replay(
          restockerId,
          (item) => {
            if (item.operation_type !== 'RECORD_MANUAL_USAGE_READING') {
              return Promise.reject(new Error('Operación de desgaste no permitida en la cola del reponedor.'));
            }
            return api.restocker.recordUsageReading(item.machine_id, item.payload);
          },
          {
            onConflict: (conflicted) => {
              this.usageWearSyncError = conflicted?.conflict?.message
                || 'Una lectura de contador ha quedado en conflicto.';
            }
          }
        );
        this.pendingUsageWearMutations = await this.ensureUsageWearQueue().list(restockerId);
        if (summary.applied + summary.replayed > 0) {
          this.usageWearSyncMessage = `Contadores sincronizados: ${summary.applied} aplicado(s) y `
            + `${summary.replayed} replay(s) idempotente(s).`;
          await this.loadMyRoute();
        }
        if (summary.interrupted) {
          this.usageWearSyncError = summary.interrupted.message
            || 'Sin conexión: las lecturas de contador siguen en la cola.';
        }
      } catch (error) {
        this.usageWearSyncError = error?.message || 'No se pudo sincronizar la cola de contadores.';
      } finally {
        this.isSyncingUsageWear = false;
      }
    },

    openUsageReading(machine) {
      this.closeSheet();
      if (!machine?.id) return;
      this.usageReadingMachine = machine;
      this.usageReadingLatest = null;
      this.usageReadingForm = blankUsageReadingForm();
      this.usageReadingError = '';
      this.usageReadingSuccess = '';
      this.showUsageReadingModal = true;
      return this.loadLatestUsageReading(machine);
    },

    async loadLatestUsageReading(machine) {
      if (!this.navigatorOnline || !machine?.id) return;
      this.usageReadingLoading = true;
      try {
        const response = await api.restocker.getLatestUsageReading(machine.id);
        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        this.usageReadingLatest = data?.has_reading === true || data?.reading
          ? data
          : null;
      } catch (error) {
        this.usageReadingError = error?.message || 'No se pudo leer el último contador de la máquina.';
      } finally {
        this.usageReadingLoading = false;
      }
    },

    closeUsageReading() {
      this.showUsageReadingModal = false;
      this.usageReadingMachine = null;
      this.usageReadingLatest = null;
      this.usageReadingForm = blankUsageReadingForm();
      this.usageReadingError = '';
      this.usageReadingSuccess = '';
    },

    validateUsageReading() {
      const raw = this.usageReadingForm?.counter_value;
      if (raw === '' || raw === null || raw === undefined) {
        return { error: 'Introduce el contador global en unidades.' };
      }
      const counter = Number(raw);
      if (!Number.isInteger(counter) || counter < 0 || counter > 999999999) {
        return { error: 'El contador debe ser un número entero entre 0 y 999999999 unidades.' };
      }
      const isReset = this.usageReadingForm?.is_counter_reset === true;
      const notes = String(this.usageReadingForm?.counter_reset_notes || '').trim();
      if (isReset && notes.length < 20) {
        return { error: 'El motivo del reseteo debe tener al menos 20 caracteres.' };
      }

      return {
        payload: {
          counter_value: counter,
          is_counter_reset: isReset,
          counter_reset_notes: notes === '' ? null : notes,
          captured_at: new Date().toISOString(),
          client_mutation_id: createClientMutationId()
        }
      };
    },

    async submitUsageReading() {
      if (!this.usageReadingMachine?.id) return;
      this.usageReadingError = '';
      this.usageReadingSuccess = '';
      const validation = this.validateUsageReading();
      if (validation.error) {
        this.usageReadingError = validation.error;
        return;
      }

      this.usageReadingSubmitting = true;
      try {
        if (!this.navigatorOnline) {
          await this.enqueueUsageWearReading(validation.payload);
          await this.loadPendingUsageWearQueue();
          this.usageReadingForm = blankUsageReadingForm();
          this.usageReadingSuccess = 'Lectura de contador guardada en la cola offline. Se enviará al recuperar cobertura.';
          return;
        }

        let response;
        try {
          response = await api.restocker.recordUsageReading(
            this.usageReadingMachine.id,
            validation.payload
          );
        } catch (error) {
          if (!this.isNetworkFailure(error)) throw error;
          await this.enqueueUsageWearReading(validation.payload);
          await this.loadPendingUsageWearQueue();
          this.usageReadingForm = blankUsageReadingForm();
          this.usageReadingSuccess = 'Lectura de contador guardada en la cola offline. Se enviará al recuperar cobertura.';
          return;
        }

        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        this.usageReadingLatest = data?.reading
          ? { has_reading: true, counter_value: data.reading.counter_value, reading: data.reading }
          : this.usageReadingLatest;
        this.usageReadingForm = blankUsageReadingForm();
        this.usageReadingSuccess = data?.idempotent_replay === true
          ? 'Lectura ya registrada: replay idempotente confirmado.'
          : 'Lectura manual de contador registrada en unidades.';
      } catch (error) {
        this.usageReadingError = error?.message || 'No se pudo registrar la lectura del contador.';
      } finally {
        this.usageReadingSubmitting = false;
      }
    },

    async loadPendingDexQueue() {
      const restockerId = Number(this.visitRestockerId || 0);
      if (!(restockerId > 0)) {
        this.pendingDexMutations = [];
        return;
      }
      try {
        this.pendingDexMutations = await this.ensureDexQueue().list(restockerId);
      } catch (error) {
        this.pendingDexMutations = [];
        this.dexSyncError = error?.message || 'No se pudo leer la cola offline de auditorías .dex.';
      }
    },

    async enqueueDexAudit(record) {
      const restockerId = Number(this.visitRestockerId || 0);
      if (!(restockerId > 0)) {
        throw new Error('Inicia sesión como reponedor para guardar la auditoría .dex.');
      }
      const sequence = Date.now() * 1000 + (Number(this.dexQueueSequence || 0) % 1000);
      this.dexQueueSequence = (Number(this.dexQueueSequence || 0) + 1) % 1000;
      return this.ensureDexQueue().enqueue({
        actor_id: restockerId,
        actor_role: DEX_PREVIEW_ROLES.RESTOCKER,
        sequence_order: sequence,
        ...record
      });
    },

    async syncPendingDexAudits() {
      const restockerId = Number(this.visitRestockerId || 0);
      if (!(restockerId > 0)) return;
      if (!this.navigatorOnline) {
        this.dexSyncError = 'Sin conexión. Las auditorías .dex seguirán guardadas en la cola offline.';
        return;
      }
      if (this.isSyncingDex) return;

      this.isSyncingDex = true;
      this.dexSyncError = '';
      this.dexSyncMessage = '';
      try {
        const summary = await this.ensureDexQueue().replay(restockerId, (item) => api.restocker.importDexAudit(
          item.machine_id,
          {
            raw_payload: item.raw_payload,
            original_filename: item.original_filename,
            captured_at: item.captured_at,
            client_mutation_id: item.client_mutation_id,
            ...item.local_links
          }
        ), {
          onNotice: (notice) => {
            this.dexSyncMessage = notice.message;
          }
        });

        const parts = [];
        if (summary.applied > 0) parts.push(`${summary.applied} importada(s)`);
        if (summary.replayed > 0) parts.push(`${summary.replayed} replay(s)`);
        if (summary.duplicates > 0) parts.push(`${summary.duplicates} duplicada(s)`);
        if (summary.conflicts > 0) parts.push(`${summary.conflicts} conflicto(s)`);
        if (summary.interrupted) {
          this.dexSyncError = this.syncRetryMessage(summary.interrupted, 'auditorías .dex');
        }
        if (parts.length > 0) {
          this.dexSyncMessage = `${parts.join(', ')}.`;
        } else if (!this.dexSyncError) {
          this.dexSyncMessage = 'No hay auditorías .dex pendientes de sincronizar.';
        }
        await this.loadPendingDexQueue();
        if (this.dexMachine?.id) {
          await this.loadDexHistory(this.dexMachine.id);
        }
      } catch (error) {
        this.dexSyncError = error?.message || 'No se pudo sincronizar la cola offline de auditorías .dex.';
      } finally {
        this.isSyncingDex = false;
      }
    },

    async archiveDexConflict(item) {
      if (!item?.client_mutation_id || this.isSyncingDex) return;
      this.isSyncingDex = true;
      this.dexSyncError = '';
      this.dexSyncMessage = '';
      try {
        await this.ensureDexQueue().dumpConflict(item.client_mutation_id, (queued) => (
          api.restocker.dumpDexAuditConflict({
            machine_id: queued.machine_id,
            client_mutation_id: queued.client_mutation_id,
            reason: queued.conflict_reason || queued.conflict?.message || 'El volcado .dex offline ya no puede aplicarse.',
            original_filename: queued.original_filename || null,
            captured_at: queued.captured_at || null,
            error_code: queued.conflict?.code || null,
            http_status: Number(queued.conflict?.http_status || 0)
          })
        ));
        await this.loadPendingDexQueue();
        this.dexSyncMessage = 'Conflicto .dex archivado en auditoría. La cola local queda limpia.';
      } catch (error) {
        this.dexSyncError = error?.message || 'No se pudo archivar el conflicto .dex.';
      } finally {
        this.isSyncingDex = false;
      }
    },

    ensureCashQueue() {
      if (!this.cashQueue) {
        this.cashQueue = new CashCollectionOfflineQueue();
      }
      return this.cashQueue;
    },

    async loadPendingCashQueue() {
      const restockerId = this.cashRestockerId;
      if (!restockerId) {
        this.pendingCashMutations = [];
        return;
      }

      try {
        this.pendingCashMutations = await this.ensureCashQueue().list(restockerId);
      } catch (error) {
        this.pendingCashMutations = [];
        this.cashSyncError = error?.message || 'No se pudo leer la cola offline de recaudaciones.';
      }
    },

    async syncPendingCashCollections() {
      const restockerId = this.cashRestockerId;
      if (!restockerId) {
        this.cashSyncError = 'Inicia sesión como reponedor para sincronizar recaudaciones.';
        return;
      }
      if (!this.navigatorOnline) {
        this.cashSyncError = 'Sin conexión. Las recaudaciones seguirán guardadas en la cola offline.';
        return;
      }
      if (this.isSyncingCash) return;

      this.isSyncingCash = true;
      this.cashSyncError = '';
      this.cashSyncMessage = '';
      let synced = 0;
      let conflicts = 0;
      try {
        const queue = this.ensureCashQueue();
        const pending = await queue.list(restockerId, [CASH_COLLECTION_PENDING]);
        for (const item of pending) {
          try {
            const response = await api.restocker.createCashCollection(item.machine_id, item.payload);
            await this.applyCashCollectionResult(this.normalizeApiData(response), { openReceipt: false });
            await queue.remove(item.client_mutation_id);
            synced += 1;
          } catch (error) {
            if (this.isRetryableSyncFailure(error)) {
              this.cashSyncError = this.syncRetryMessage(error, 'recaudaciones');
              break;
            }
            await queue.markConflict(
              item.client_mutation_id,
              error?.message || 'La recaudación offline fue rechazada por el servidor.'
            );
            conflicts += 1;
          }
        }

        await this.loadPendingCashQueue();
        if (synced > 0 || conflicts > 0) {
          this.cashSyncMessage = `${synced} recaudación(es) sincronizada(s).${conflicts > 0 ? ` ${conflicts} conflicto(s) pendientes de archivar.` : ''}`;
        } else if (!this.cashSyncError) {
          this.cashSyncMessage = 'No hay recaudaciones pendientes de sincronizar.';
        }
      } catch (error) {
        this.cashSyncError = error?.message || 'No se pudo sincronizar la cola offline de recaudaciones.';
      } finally {
        this.isSyncingCash = false;
      }
    },

    async archiveCashConflict(item) {
      if (!item?.client_mutation_id || this.isSyncingCash) return;
      this.isSyncingCash = true;
      this.cashSyncError = '';
      this.cashSyncMessage = '';
      try {
        await api.restocker.dumpCashCollectionConflict({
          machine_id: item.machine_id,
          client_mutation_id: item.client_mutation_id,
          bag_seal_code: item.payload?.bag_seal_code || null,
          reason: item.conflict_reason || 'La recaudación offline ya no puede aplicarse.',
          offline_created_at: item.created_at
        });
        await this.ensureCashQueue().remove(item.client_mutation_id);
        await this.loadPendingCashQueue();
        this.cashSyncMessage = 'Conflicto de recaudación archivado en auditoría. La cola local queda limpia.';
      } catch (error) {
        this.cashSyncError = error?.message || 'No se pudo archivar el conflicto de recaudación.';
      } finally {
        this.isSyncingCash = false;
      }
    },

    cashStatusLabel(collection) {
      if (collection?.status_label) return collection.status_label;
      const labels = {
        SEALED_IN_ROUTE: 'Precintada en ruta',
        DELIVERED_TO_VAULT: 'Entregada en cámara',
        PROCESSED_IN_VAULT: 'Arqueada en caja',
        PENDING_SYNC: 'Pendiente de sincronizar'
      };
      return labels[collection?.status] || collection?.status || 'Sin estado';
    },

    cashStatusStyle(status) {
      if (status === 'PROCESSED_IN_VAULT' || status === 'RECONCILED_OK') {
        return { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' };
      }
      if (status === 'DELIVERED_TO_VAULT') {
        return { backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info-text)' };
      }
      if (status === 'PENDING_SYNC') {
        return { backgroundColor: 'var(--color-surface-1)', color: 'var(--color-ink-muted)' };
      }
      return { backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' };
    },

    async handleLogout() {
      const restockerId = this.visitRestockerId;
      if (restockerId) {
        let pendingDex = [];
        try {
          pendingDex = await this.ensureDexQueue().list(restockerId, [DEX_AUDIT_PENDING]);
        } catch (error) {
          // Sin IndexedDB no se puede certificar la cola; el cierre sigue.
        }
        if (pendingDex.length > 0) {
          this.loadingActionError = `No puedes cerrar sesión: ${pendingDex.length} importación(es) `
            + '.dex sin sincronizar. Sincronízalas antes de salir.';
          return;
        }
        let pendingUsageWear = [];
        try {
          pendingUsageWear = await this.ensureUsageWearQueue().list(restockerId, [USAGE_WEAR_PENDING]);
        } catch (error) {
          // La cola de contadores tampoco puede impedir certificar el cierre.
        }
        if (pendingUsageWear.length > 0) {
          this.loadingActionError = `No puedes cerrar sesión: ${pendingUsageWear.length} lectura(s) `
            + 'de desgaste sin sincronizar. Envíalas antes de salir.';
          return;
        }
        try {
          const queue = this.ensureRouteOverrideQueue();
          const remaining = await queue.list(restockerId);
          for (const item of remaining) {
            try {
              await api.restocker.dumpRestockOverrideConflict({
                machine_id: item.machine_id,
                client_mutation_id: item.client_mutation_id,
                http_status: 409,
                error_code: item.status === RESTOCK_ROUTE_OVERRIDE_CONFLICT
                  ? 'RESTOCK_ROUTE_OVERRIDE_CONFLICT'
                  : 'ACCOUNT_DEACTIVATED_DUMP',
                message: item.conflict_reason || 'Volcado automático por baja o cierre de sesión del reponedor.',
                client_occurred_at: item.payload?.client_occurred_at || item.created_at,
                override_id: null
              });
            } catch (dumpError) {
              // El volcado automático no bloquea el cierre de sesión ni la limpieza local.
            }
          }
          await queue.clear(restockerId);
        } catch (error) {
          // La sesión se cierra igualmente: la limpieza local es best-effort.
        }
        try {
          // PR25-07: se purga todo, incluidos los conflictos ya rechazados;
          // estos no bloquean porque pueden no ser volcables (p. ej. fuera de zona).
          await this.ensureDexQueue().clear(restockerId);
          this.pendingDexMutations = [];
          this.dexSyncMessage = '';
          this.dexSyncError = '';
          await this.ensureUsageWearQueue().clear(restockerId);
          this.pendingUsageWearMutations = [];
          this.usageWearSyncMessage = '';
          this.usageWearSyncError = '';
        } catch (error) {
          // La sesión se cierra igualmente.
        }
      }
      store.clearSession();
      this.restocker = null;
      this.zones = { primary_zone: null, backup_zones: [] };
      this.routeStops = [];
      this.routePlan = null;
      this.routeServiceDate = '';
      this.routeSnapshotRestored = false;
      this.showRouteMapModal = false;
      this.showSkipRouteModal = false;
      this.skipRouteTrigger = null;
      this.skipRouteMachine = null;
      this.skipRouteStop = null;
      this.skipRouteForm = blankRouteSkipForm();
      this.skipRouteError = '';
      this.skipRouteSuccess = '';
      this.pendingRouteOverrides = [];
      this.routeOverrideSyncMessage = '';
      this.routeOverrideSyncError = '';
      this.machines = [];
      this.activeLoadingOrder = null;
      this.lastReconciledOrder = null;
      this.vanProductStocks = [];
      this.vanStockKpis = { total_lots: 0, total_units: 0, usable_units: 0, expired_lots: 0, expiring_soon_lots: 0 };
      this.hasExpiredVanLots = false;
      this.loadingActionError = '';
      this.loadingActionMessage = '';
      this.showReconcileLoadingModal = false;
      this.showPlanogramModal = false;
      this.selectedMachine = null;
      this.planogram = null;
      this.showVisitModal = false;
      this.visitMachine = null;
      this.visitPlanogram = null;
      this.recentVisits = [];
      this.pendingVisitMutations = [];
      this.visitSyncMessage = '';
      this.visitSyncError = '';
      this.showCashModal = false;
      this.cashMachine = null;
      this.cashForm = blankCashForm();
      this.visitCashEnabled = false;
      this.visitCashForm = blankCashForm();
      this.pendingReceptionRefunds = [];
      this.recentCashCollections = [];
      this.cashRouteSummary = blankCashRouteSummary();
      this.pendingCashMutations = [];
      this.cashSyncMessage = '';
      this.cashSyncError = '';
      this.showCashReceiptModal = false;
      this.cashReceipt = {};
      this.clearVisitPhoto();
      this.stopShiftClock();
      this.shiftStatus = 'OFF_SHIFT';
      this.todaySummary = null;
      this.shiftClockAnchorAt = 0;
      this.shiftClockNow = 0;
    }
  },
  template: `
    <div
      data-testid="restocker-route-view"
      class="vg-restock-shell"
    >
      <!-- Acceso exclusivo del reponedor (RF-04.1) · State A editorial -->
      <section
        v-if="!isAuthenticated"
        data-testid="restocker-login"
        class="vg-card"
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 20px; margin: 24px auto 0; width: 100%; box-sizing: border-box;"
      >
        <div style="display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; margin-bottom: 16px;">
          <span style="display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: var(--radius-card); background-color: var(--color-primary); color: var(--color-surface-card);">
            <VgIcon name="truck" size="lg" />
          </span>
          <h1 style="font-family: var(--font-display); font-size: 22px; margin: 0;">Ruta de Reposición</h1>
          <p style="font-size: 13px; color: var(--color-ink-muted); margin: 0;">
            Acceso exclusivo para Cargadores / Reponedores de Ruta.
          </p>
        </div>

        <label for="restocker-login-email" style="display: block; font-size: 12px; font-weight: 600; margin-bottom: 4px;">Correo electrónico</label>
        <input
          id="restocker-login-email"
          v-model="loginEmail"
          type="email"
          autocomplete="username"
          class="vg-input"
          data-testid="restocker-login-email"
          style="width: 100%; box-sizing: border-box; min-height: 44px; margin-bottom: 10px;"
        />
        <label for="restocker-login-password" style="display: block; font-size: 12px; font-weight: 600; margin-bottom: 4px;">Contraseña</label>
        <input
          id="restocker-login-password"
          v-model="loginPassword"
          type="password"
          autocomplete="current-password"
          class="vg-input"
          data-testid="restocker-login-password"
          style="width: 100%; box-sizing: border-box; min-height: 44px; margin-bottom: 12px;"
        />

        <div
          v-if="loginError"
          data-testid="restocker-login-error"
          role="alert"
          style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); padding: 8px 10px; margin-bottom: 10px;"
        >
          {{ loginError }}
        </div>

        <button
          type="button"
          class="vg-btn vg-btn-lg vg-btn-primary w-100"
          data-testid="btn-restocker-login"
          :disabled="isLoggingIn"
          @click="handleLogin"
        >
          {{ isLoggingIn ? 'Entrando…' : 'Entrar a mi ruta' }}
        </button>
      </section>

      <template v-else>
        <!-- Cabecera compacta ~62 px (RF-04.1, D1, QA-9) -->
        <header
          data-testid="restocker-header"
          class="vg-restock-header"
        >
          <div class="vg-restock-header__identity">
            <h1 class="vg-restock-header__name">
              {{ restocker?.name || currentUser?.name || 'Reponedor' }}
            </h1>
            <span class="vg-restock-header__code-line">
              <span class="vg-restock-header__code-label">Código</span>
              <strong class="vg-restock-header__code" data-testid="restocker-operator-code">{{ operatorCode }}</strong>
            </span>
          </div>
          <div class="vg-restock-header__actions">
            <button
              v-if="shiftStatus === 'OFF_SHIFT'"
              type="button"
              class="vg-btn vg-btn-primary"
              data-testid="btn-restock-shift-pill"
              :disabled="isShiftLoading"
              @click="startShift"
            >
              <VgIcon name="play" size="sm" />
              <span>Iniciar turno</span>
            </button>
            <button
              v-else
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-restock-shift-pill"
              :aria-label="'Abrir turno · ' + shiftStatusLabel"
              @click="openSheet('shift')"
            >
              <VgIcon name="clock" size="sm" />
              <span style="font-variant-numeric: tabular-nums;">{{ todayEffectiveFormatted }}</span>
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-restock-offline-pill"
              :aria-label="totalOfflineCount > 0 ? 'Ver colas offline (' + totalOfflineCount + ')' : 'Ver colas offline'"
              @click="openSheet('offline')"
            >
              <VgIcon :name="!navigatorOnline ? 'wifi-off' : (totalOfflineCount > 0 ? 'refresh-cw' : 'wifi')" size="sm" />
              <span v-if="totalOfflineCount > 0" style="font-variant-numeric: tabular-nums;">{{ totalOfflineCount }}</span>
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-refresh-restocker-route"
              aria-label="Actualizar ruta"
              :disabled="isLoading"
              @click="loadMyRoute"
            >
              <VgIcon name="refresh-cw" size="sm" />
            </button>
          </div>
        </header>

        <!-- Sheet Turno (QA-2: restocker-shift-bar entre cabecera y banner; 0 px cerrado) -->
        <div
          v-if="activeSheet === 'shift'"
          data-testid="restock-shift-sheet"
          class="vg-restock-modal-backdrop vg-restock-z-sheet"
          @click.self="closeSheet"
        >
          <section
            class="vg-restock-modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="restock-shift-sheet-title"
          >
            <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
              <div style="min-width: 0;">
                <h2 id="restock-shift-sheet-title" style="font-family: var(--font-display); font-size: 18px; font-weight: 500; margin: 0;">Turno y zonas</h2>
                <p style="font-size: 12px; color: var(--color-ink-muted); margin: 2px 0 0 0;">{{ shiftStatusLabel }} · reloj local en vivo</p>
              </div>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-close-shift-sheet" @click="closeSheet">Cerrar</button>
            </div>
            <div class="vg-restock-modal-sheet__body">
              <section data-testid="restocker-shift-bar" style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px 14px;">
                <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                  <div style="display: flex; align-items: center; gap: 8px;">
                    <span
                      style="width: 10px; height: 10px; border-radius: 50%; display: inline-block;"
                      :style="{
                        backgroundColor: shiftStatus === 'ON_SHIFT'
                          ? 'var(--color-success)'
                          : (shiftStatus === 'MEAL_BREAK' ? 'var(--color-warning)' : 'var(--color-ink-muted)')
                      }"
                    ></span>
                    <span style="font-size: 13px; font-weight: 600;">{{ shiftStatusLabel }}</span>
                  </div>
                  <div style="display: flex; flex-wrap: wrap; gap: 6px;">
                    <button
                      v-if="shiftStatus === 'OFF_SHIFT'"
                      type="button"
                      class="vg-btn vg-btn-primary"
                      data-testid="btn-start-shift"
                      :disabled="isShiftLoading"
                      @click="startShift"
                    >
                      Iniciar Turno
                    </button>
                    <template v-else-if="shiftStatus === 'ON_SHIFT'">
                      <button type="button" class="vg-btn vg-btn-secondary" data-testid="btn-pause-meal" :disabled="isShiftLoading" @click="pauseMealShift">Pausa para Comer</button>
                      <button type="button" class="vg-btn vg-btn-danger" data-testid="btn-close-shift" :disabled="isShiftLoading" @click="closeShift">Cerrar Turno</button>
                    </template>
                    <template v-else-if="shiftStatus === 'MEAL_BREAK'">
                      <button type="button" class="vg-btn vg-btn-primary" data-testid="btn-resume-shift" :disabled="isShiftLoading" @click="resumeMealShift">Reanudar Turno</button>
                      <button type="button" class="vg-btn vg-btn-danger" data-testid="btn-close-shift" :disabled="isShiftLoading" @click="closeShift">Cerrar Turno</button>
                    </template>
                  </div>
                </div>

                <div
                  data-testid="restocker-today-summary"
                  style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding-top: 10px; margin-top: 10px; border-top: 1px solid var(--color-hairline);"
                >
                  <span style="font-size: 12px; color: var(--color-ink-muted);">
                    Hoy:
                    <strong style="font-family: var(--font-display); font-size: 14px; font-weight: 500; color: var(--color-slate); font-variant-numeric: tabular-nums;">{{ todayEffectiveFormatted }}</strong>
                    efectivas ·
                    <strong style="font-family: var(--font-display); font-size: 14px; font-weight: 500; color: var(--color-slate); font-variant-numeric: tabular-nums;">{{ todayMealFormatted }}</strong>
                    de comida
                  </span>
                  <button
                    type="button"
                    class="vg-btn vg-btn-ghost vg-btn-sm"
                    data-testid="btn-open-my-hours"
                    @click="openMyHours"
                  >
                    Mis Horas
                  </button>
                </div>
              </section>

              <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px;">
                <span
                  v-if="primaryZone"
                  data-testid="zone-badge-primary"
                  style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; font-size: 11px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-primary-subtle);"
                >
                  <span style="width: 8px; height: 8px; border-radius: 50%; display: inline-block;" :style="{ backgroundColor: primaryZone.color_hex || 'var(--color-primary)' }"></span>
                  <strong>Titular</strong> · {{ primaryZone.name }}
                </span>
                <span
                  v-for="zone in backupZones"
                  :key="zone.id"
                  data-testid="zone-badge-backup"
                  style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; font-size: 11px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card);"
                >
                  <span style="width: 8px; height: 8px; border-radius: 50%; display: inline-block;" :style="{ backgroundColor: zone.color_hex || 'var(--color-ink-muted)' }"></span>
                  <strong>Suplente</strong> · {{ zone.name }}
                </span>
                <span v-if="!hasZones" style="font-size: 11px; color: var(--color-ink-muted);">
                  Sin zonas asignadas todavía.
                </span>
              </div>
            </div>
          </section>
        </div>

        <!-- Avisos de turno y carga siempre visibles arriba (QA-15) -->
        <div
          v-if="shiftError"
          data-testid="restocker-shift-error"
          role="alert"
          style="font-size: 12px; color: var(--color-error-text); background: var(--color-error-bg); border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); padding: 8px 10px;"
        >
          {{ shiftError }}
        </div>
        <div
          v-if="feedbackMessage"
          data-testid="restocker-shift-feedback"
          role="status"
          style="font-size: 12px; color: var(--color-success-text); background: var(--color-success-bg); border-radius: var(--radius-interactive); padding: 8px 10px;"
        >
          {{ feedbackMessage }}
        </div>
        <div
          v-if="loadingActionMessage"
          data-testid="restocker-loading-feedback"
          role="status"
          style="font-size: 12px; color: var(--color-success-text); background: var(--color-success-bg); border-radius: var(--radius-interactive); padding: 8px 10px;"
        >
          {{ loadingActionMessage }}
        </div>
        <div
          v-if="loadingActionError"
          data-testid="restocker-loading-error"
          role="alert"
          style="font-size: 12px; color: var(--color-error-text); background: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px;"
        >
          {{ loadingActionError }}
        </div>

        <!-- H-41-UI-05: alerta sanitaria en cabeza, antes de stock y orden de carga -->
        <!-- Retirada sanitaria de lotes (Módulo 41, T-BRC-13, QA-1, QA-6) -->
        <section
          v-if="hasPendingBatchRecalls || batchRecallResult"
          data-testid="restocker-batch-recall-banner"
          style="background-color: var(--color-error-bg); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px 10px; min-width: 0;"
        >
          <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 6px;">
            <div style="min-width: 0; flex: 1 1 180px;">
              <h2 style="font-family: var(--font-display); font-size: 15px; margin: 0 0 2px 0; color: var(--color-error-text);">Retiradas sanitarias pendientes</h2>
              <p style="font-size: 12px; color: var(--color-error-text); margin: 0;">
                {{ pluralizeCount(pendingBatchRecallMachines.length, 'máquina', 'máquinas') }} y {{ pluralizeCount(pendingBatchRecallVanTargets.length, 'objetivo', 'objetivos') }} de furgoneta.
              </p>
            </div>
            <button
              type="button"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              data-testid="btn-refresh-batch-recalls"
              :disabled="batchRecallLoading"
              @click="loadPendingBatchRecalls"
            >Actualizar</button>
          </div>
          <p v-if="batchRecallError" data-testid="restocker-batch-recall-error" style="font-size: 11px; color: var(--color-error-text); margin: 6px 0 0 0;">{{ batchRecallError }}</p>

          <div v-if="pendingBatchRecallVanTargets.length > 0" style="margin-top: 6px;">
            <strong style="font-size: 12px; color: var(--color-error-text);">Furgoneta</strong>
            <article
              v-for="target in pendingBatchRecallVanTargets"
              :key="'van-recall-' + target.id"
              data-testid="restocker-batch-recall-van"
              :data-target-id="target.id"
              style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 4px; padding: 4px 8px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); min-width: 0;"
            >
              <div style="font-size: 11px; min-width: 0;">
                <strong>{{ target.campaign?.recall_code || 'Campaña' }}</strong>
                <span style="display: block; color: var(--color-ink-muted);">Lote {{ target.campaign?.batch_code || '—' }} · {{ target.detected_qty }} ud. detectadas</span>
              </div>
              <button
                type="button"
                class="vg-btn vg-btn-ghost-danger vg-btn-sm"
                data-testid="btn-route-batch-recall-van"
                :data-target-id="target.id"
                @click="openBatchRecallVan(target)"
              >Retirar</button>
            </article>
          </div>

          <div
            v-if="batchRecallResult?.spoilage_record"
            data-testid="restocker-batch-recall-result"
            style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-top: 8px; padding: 6px 8px; border-radius: var(--radius-interactive); background-color: var(--color-surface-card); font-size: 11px;"
          >
            <span>Retirada registrada · <strong>{{ batchRecallResult.spoilage_record.record_code }}</strong></span>
            <button
              type="button"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              data-testid="btn-open-batch-recall-act"
              @click="openRecallOfficialAct(batchRecallResult.spoilage_record.id)"
            >Ver Acta A4</button>
          </div>

          <p v-if="pendingBatchRecallMachines.length > 0" style="font-size: 11px; color: var(--color-error-text); margin: 4px 0 0 0;">
            Las máquinas afectadas muestran la acción «Ejecutar Retirada de Lote» en el Bloque 1.
          </p>
        </section>

        <!-- Alerta compacta Art. II transversal de lotes caducados (K3) -->
        <div
          v-if="hasExpiredVanLots && activeSection !== 'van'"
          data-testid="restocker-route-expired-van-alert"
          role="alert"
          style="display: flex; flex-wrap: nowrap; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); border-radius: var(--radius-card); padding: 8px 10px;"
        >
          <span style="min-width: 0; flex: 1 1 auto;"><strong>Lotes caducados en la furgoneta.</strong> Retíralos antes de continuar la ruta (Art. II).</span>
          <button type="button" class="vg-btn vg-btn-danger vg-btn-sm" data-testid="btn-go-to-van-expired" @click="selectSection('van')">Ir a Furgoneta</button>
        </div>

        <!-- 4 pestañas de una mano (D1, D4): Furgoneta antes que Ruta por QA-2 -->
        <div data-testid="restocker-tab-panels" style="display: flex; flex-direction: column; gap: 8px;">
          <!-- Pestaña Furgoneta -->
          <section
            v-show="activeSection === 'van'"
            data-testid="restocker-tab-panel-van"
            aria-label="Furgoneta"
            style="display: flex; flex-direction: column; gap: 12px;"
          >
        <!-- Orden de carga activa: recepción 1-Tap y liquidación (Módulo 33, D3, D4, C4) -->
        <section
          v-if="activeLoadingOrderData"
          data-testid="restocker-active-loading-order"
          style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 14px; margin-top: 12px;"
        >
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div>
              <h2 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; margin: 0 0 4px 0;">Orden de carga</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
                <strong class="vg-num" style="color: var(--color-slate);">{{ activeLoadingOrderData.order_code }}</strong>
                · {{ activeLoadingOrderData.demand_mode_label }} · {{ activeLoadingOrderData.safety_buffer_pct }} % colchón
              </p>
            </div>
            <span
              style="font-size: 10px; font-weight: 600; padding: 3px 7px; border-radius: var(--radius-interactive); white-space: nowrap;"
              :style="activeLoadingOrderIsDispatched ? { backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info-text)' } : { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }"
            >{{ activeLoadingOrderData.status_label }}</span>
          </div>

          <div
            v-if="activeLoadingOrderIsDispatched"
            data-testid="restocker-loading-confirm-banner"
            style="margin-top: 12px; padding: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); background-color: var(--color-primary-subtle);"
          >
            <strong style="display: block; font-size: 13px; color: var(--color-slate);">Mercancía despachada desde almacén</strong>
            <p style="font-size: 12px; color: var(--color-ink-muted); margin: 4px 0 0 0;">
              Salida de cámara:
              <strong class="vg-num" style="color: var(--color-slate);">{{ activeLoadingOrderData.cold_chamber_exit_temp_celsius ?? '—' }} °C</strong>
              · Revisa los lotes y confirma en un toque.
            </p>
            <button
              type="button"
              class="vg-btn vg-btn-lg vg-btn-primary w-100 mt-2"
              data-testid="btn-confirm-loading-order"
              :disabled="isConfirmingLoading"
              @click="confirmActiveLoadingOrder"
            >
              {{ isConfirmingLoading ? 'Confirmando recepción…' : 'Confirmar Recepción en Furgoneta (1 Toque)' }}
            </button>
          </div>

          <div
            v-else-if="activeLoadingOrderIsConfirmed"
            data-testid="restocker-loading-reconcile-card"
            style="margin-top: 12px; padding: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); background-color: var(--color-success-bg);"
          >
            <strong style="display: block; font-size: 13px; color: var(--color-success-text);">Orden recibida en tu furgoneta</strong>
            <p style="font-size: 12px; color: var(--color-ink-muted); margin: 4px 0 0 0;">
              Al terminar el recorrido, declara abastecidas, mermas y retorno físico.
            </p>
            <button
              type="button"
              class="vg-btn vg-btn-lg vg-btn-primary w-100 mt-2"
              data-testid="btn-open-reconcile-loading"
              @click="openReconcileLoadingModal"
            >
              Liquidar Cierre de Furgoneta
            </button>
          </div>

          <p v-else style="font-size: 12px; color: var(--color-ink-muted); margin: 10px 0 0 0;">
            Orden en preparación en almacén. Todavía no requiere recepción.
          </p>

          <ul style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 8px;">
            <li
              v-for="item in activeLoadingOrderVisibleItems"
              :key="item.product_id"
              data-testid="restocker-loading-item"
              style="border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 8px 10px;"
            >
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                <div style="min-width: 0;">
                  <strong class="vg-num" style="display: block; font-size: 12px; font-family: var(--font-display); font-weight: 500;">{{ item.product_sku }}</strong>
                  <span style="display: block; font-size: 11px; color: var(--color-ink-muted);">{{ item.product_name }}</span>
                </div>
                <span class="vg-num" style="font-size: 11px; font-weight: 600; white-space: nowrap;">
                  {{ item.dispatched_qty ?? item.requested_qty }} uds.
                </span>
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 6px; font-size: 10px; color: var(--color-ink-muted); margin-top: 5px;">
                <span v-if="item.requires_cold_chain" style="padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);">Frío</span>
                <span class="vg-num">Lote {{ item.batch_code || '—' }}</span>
                <span class="vg-num">Caduca {{ item.expiration_date || '—' }}</span>
                <span>{{ item.reason_label }}</span>
              </div>
            </li>
          </ul>
        </section>

        <!-- Stock de la furgoneta por lote y semáforo FEFO (Módulo 33, D4, Art. V.4) -->
        <section
          data-testid="restocker-van-stock"
          style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 14px; margin-top: 12px;"
        >
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div>
              <h2 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; margin: 0 0 4px 0;">Mi Stock en Furgoneta (Por Lote / FEFO)</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">Rotación por caducidad más próxima primero.</p>
            </div>
            <span class="vg-num" style="font-size: 10px; padding: 3px 7px; border-radius: var(--radius-interactive); background-color: var(--color-surface-1); color: var(--color-slate); white-space: nowrap;">
              {{ vanStockKpis.total_units || 0 }} uds.
            </span>
          </div>

          <div
            v-if="hasExpiredVanLots"
            data-testid="restocker-van-stock-expired-alert"
            style="margin-top: 10px; padding: 8px 10px; border-radius: var(--radius-interactive); background-color: var(--color-error-bg); color: var(--color-error-text); font-size: 12px;"
          >
            Hay lotes caducados en la furgoneta. Retíralos antes de continuar la ruta (Art. II).
          </div>

          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px;">
            <span class="vg-num" style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-surface-1); color: var(--color-slate);">{{ vanStockKpis.total_lots || 0 }} lotes</span>
            <span class="vg-num" style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-success-bg); color: var(--color-success-text);">{{ vanStockKpis.usable_units || 0 }} uds. útiles</span>
            <span class="vg-num" style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text);">{{ vanStockKpis.expiring_soon_lots || 0 }} próximos ≤ 48 h</span>
          </div>

          <p v-if="vanStockLots.length === 0" style="font-size: 13px; color: var(--color-ink-muted); margin: 12px 0 0 0;">
            Todavía no hay producto cargado en tu furgoneta.
          </p>
          <ul v-else style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 8px;">
            <li
              v-for="lot in vanStockLots"
              :key="lot.id"
              data-testid="restocker-van-stock-lot"
              :data-batch-code="lot.batch_code"
              style="border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 8px 10px;"
            >
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                <div style="min-width: 0;">
                  <strong class="vg-num" style="display: block; font-size: 12px; font-family: var(--font-display); font-weight: 500;">{{ lot.product_sku }}</strong>
                  <span style="display: block; font-size: 11px; color: var(--color-ink-muted);">{{ lot.product_name }}</span>
                </div>
                <strong class="vg-num" style="font-size: 13px; white-space: nowrap;">{{ lot.quantity_available }} uds.</strong>
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 10px; color: var(--color-ink-muted); margin-top: 5px;">
                <span
                  data-testid="restocker-van-stock-expiry"
                  :data-expiry-status="lot.expiry_status"
                  :style="expiryStatusStyle(lot.expiry_status)"
                  style="padding: 2px 6px; border-radius: var(--radius-interactive); font-weight: 600;"
                >{{ lot.expiry_status_label || expiryStatusLabel(lot.expiry_status) }}</span>
                <span class="vg-num">Lote {{ lot.batch_code }}</span>
                <span class="vg-num">Caduca {{ lot.expiration_date || '—' }}</span>
                <span v-if="lot.requires_cold_chain">Frío</span>
              </div>
            </li>
          </ul>
        </section>

        <!-- Comprobante C4: última orden liquidada, solo lectura -->
        <section
          v-if="lastReconciledOrderData"
          data-testid="restocker-last-reconciled-order"
          style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 14px; margin-top: 12px;"
        >
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div>
              <h2 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; margin: 0 0 4px 0;">Última orden liquidada</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
                {{ lastReconciledOrderData.order_code }} · {{ formatShiftDate(lastReconciledOrderData.reconciled_at) }}
              </p>
            </div>
            <span style="font-size: 10px; font-weight: 600; padding: 3px 7px; border-radius: var(--radius-interactive); background-color: var(--color-success-bg); color: var(--color-success-text); white-space: nowrap;">Solo lectura</span>
          </div>
          <ul style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 8px;">
            <li
              v-for="item in lastReconciledVisibleItems"
              :key="item.product_id"
              data-testid="restocker-last-reconciled-item"
              style="border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 8px 10px;"
            >
              <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px;">
                <span><strong>{{ item.product_sku }}</strong> · {{ item.product_name }}</span>
                <span style="white-space: nowrap;">{{ item.counted_return_qty ?? 0 }} retorno</span>
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 6px; font-size: 10px; color: var(--color-ink-muted); margin-top: 4px;">
                <span>Lote {{ item.batch_code || '—' }}</span>
                <span>{{ item.restocked_in_machines_qty ?? 0 }} abastecidas</span>
                <span>{{ item.withdrawn_spoilage_qty ?? 0 }} mermas</span>
                <span :style="{ color: Number(item.discrepancy_qty || 0) === 0 ? 'var(--color-success-text)' : 'var(--color-error-text)' }">
                  Descuadre {{ item.discrepancy_qty ?? 0 }}
                </span>
              </div>
            </li>
          </ul>
          <p v-if="lastReconciledOrderData.reconciliation_notes" style="font-size: 11px; color: var(--color-ink-muted); margin: 10px 0 0 0;">
            Nota de cierre: {{ lastReconciledOrderData.reconciliation_notes }}
          </p>
        </section>

          </section>

          <!-- Pestaña Ruta -->
          <section
            v-show="activeSection === 'route'"
            data-testid="restocker-tab-panel-route"
            aria-label="Ruta"
            style="display: flex; flex-direction: column; gap: 12px;"
          >
        <!-- Hoja de ruta efectiva por bloques (Módulo 37, T-RRP-12) -->
        <section
          data-testid="restocker-route-base"
          style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px; min-width: 0;"
        >
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div style="min-width: 0;">
              <h2 style="font-family: var(--font-display); font-size: 16px; margin: 0 0 4px 0;">Ruta de abastecimiento</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
                Bloques priorizados por el optimizador · {{ routePlanOriginLabel }} · {{ routePlanDistanceLabel }}
              </p>
            </div>
          </div>

          <div
            v-if="activeLoadingOrderIsDispatched"
            data-testid="restocker-route-dispatched-order-alert"
            role="status"
            style="margin-top: 8px; padding: 8px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); background-color: var(--color-primary-subtle);"
          >
            <strong style="display: block; font-size: 13px; color: var(--color-slate);">
              Orden de carga despachada · {{ activeLoadingOrderData?.order_code || '—' }}
            </strong>
            <p style="font-size: 12px; color: var(--color-ink-muted); margin: 3px 0 6px 0;">
              Salida de cámara:
              <strong style="color: var(--color-slate);">{{ activeLoadingOrderData?.cold_chamber_exit_temp_celsius ?? '—' }} °C</strong>
              · Revisa los lotes y confirma la recepción en Furgoneta.
            </p>
            <button
              type="button"
              class="vg-btn vg-btn-primary w-100"
              data-testid="btn-review-loading-order"
              @click="selectSection('van')"
            >Revisar y confirmar carga</button>
          </div>

          <!-- Tira rápida de filtros y mapa (Q6) -->
          <div class="vg-restock-filter-strip" style="margin-top: 8px;" role="group" aria-label="Filtrar bloques de ruta">
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-open-restocker-route-map"
              :disabled="!routePlan"
              @click="openRouteMap"
            ><VgIcon name="map" size="sm" /> Mapa</button>
            <button
              type="button"
              class="vg-btn"
              :class="routeBlockFilter === 'all' ? 'vg-btn-primary' : 'vg-btn-ghost'"
              :aria-pressed="routeBlockFilter === 'all' ? 'true' : 'false'"
              data-testid="btn-route-filter-all"
              @click="setRouteBlockFilter('all')"
            >Todas</button>
            <button
              type="button"
              class="vg-btn"
              :class="routeBlockFilter === 'fefo' ? 'vg-btn-primary' : 'vg-btn-ghost'"
              :aria-pressed="routeBlockFilter === 'fefo' ? 'true' : 'false'"
              data-testid="btn-route-filter-fefo"
              @click="setRouteBlockFilter('fefo')"
            >FEFO</button>
            <button
              type="button"
              class="vg-btn"
              :class="routeBlockFilter === 'l1' ? 'vg-btn-primary' : 'vg-btn-ghost'"
              :aria-pressed="routeBlockFilter === 'l1' ? 'true' : 'false'"
              data-testid="btn-route-filter-l1"
              @click="setRouteBlockFilter('l1')"
            >L1</button>
            <button
              type="button"
              class="vg-btn"
              :class="routeBlockFilter === 'cadence' ? 'vg-btn-primary' : 'vg-btn-ghost'"
              :aria-pressed="routeBlockFilter === 'cadence' ? 'true' : 'false'"
              data-testid="btn-route-filter-cadence"
              @click="setRouteBlockFilter('cadence')"
            >Cadencia</button>
          </div>

          <div v-if="isLoading && !routePlan && !routeSnapshotRestored" style="display: grid; gap: 8px; margin-top: 10px;" role="status" aria-label="Sincronizando paradas y zonas de abastecimiento">
            <div class="vg-skeleton-card"></div>
            <div class="vg-skeleton-card"></div>
            <span style="font-size: 13px; color: var(--color-ink-muted);">Sincronizando paradas y zonas de abastecimiento…</span>
          </div>

          <template v-else>
            <div
              v-if="loadError"
              data-testid="restocker-route-error"
              role="alert"
              style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; font-size: 13px; color: var(--color-error-text); background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;"
            >
              <span>{{ loadError }}</span>
              <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" data-testid="btn-retry-route" :disabled="isLoading" @click="loadMyRoute">Reintentar</button>
            </div>
            <div
              v-if="routeSnapshotRestored"
              data-testid="restocker-route-snapshot-notice"
              style="font-size: 11px; background-color: var(--color-warning-bg); color: var(--color-warning-text); border-radius: var(--radius-interactive); padding: 6px 8px; margin-top: 10px;"
            >
              Estás viendo la copia local de la ruta de hoy. Se actualizará al recuperar cobertura.
            </div>

            <template v-if="routePlanHasAny">
              <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px;">
                <span class="vg-badge vg-badge-neutral vg-num" data-testid="route-summary-stops">{{ routePlanSummary.pending_stops_count }} paradas</span>
                <span class="vg-badge vg-badge-neutral vg-num">{{ routePlanSummary.pending_machines_count }} máquinas</span>
                <span v-if="routePlanSummary.fefo_alerts_count > 0" class="vg-badge vg-badge-danger vg-num">{{ routePlanSummary.fefo_alerts_count }} FEFO</span>
                <span v-if="routePlanSummary.unmapped_stops_count > 0" class="vg-badge vg-badge-warning vg-num">{{ routePlanSummary.unmapped_stops_count }} sin GPS</span>
                <span class="vg-badge vg-badge-neutral vg-num">{{ routePlanDistanceLabel }}</span>
              </div>

              <div
                v-if="routeBlockFilter !== 'all' && filteredRouteStopsCount === 0"
                data-testid="restocker-route-filter-empty"
                class="vg-empty-state"
                style="margin-top: 12px;"
              >
                <div class="vg-empty-state__title">Sin paradas en este filtro</div>
                <p class="vg-empty-state__desc">Hay paradas en otros bloques de tu ruta de hoy.</p>
                <button type="button" class="vg-btn vg-btn-primary vg-empty-state__action" data-testid="btn-show-all-stops" @click="resetRouteBlockFilter">Ver todas las paradas</button>
              </div>

              <template v-else>
                <div
                  v-for="block in filteredRouteBlocks"
                  :key="block.key"
                  data-testid="restocker-route-block"
                  :data-block="block.key"
                  style="margin-top: 8px; min-width: 0;"
                >
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px;">
                <h3 style="font-family: var(--font-display); font-size: 13px; font-weight: 600; margin: 0; min-width: 0;">{{ routeBlockLabel(block.key) }}</h3>
                <span class="vg-num" :class="routeBlockBadgeClass(block.key)">{{ block.stops.length }}</span>
              </div>
              <p v-if="block.stops.length === 0" style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">Sin paradas en este bloque.</p>

              <article
                v-for="stop in block.stops"
                :key="'route-stop-' + stop.stop_order"
                class="vg-restock-stop-card"
                :class="{ 'vg-restock-stop-card--fefo': routeStopHasFefo(stop) }"
                data-testid="restocker-route-stop"
                :data-stop-order="stop.stop_order"
                style="margin-bottom: 7px;"
              >
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                  <div style="min-width: 0;">
                    <strong style="display: block; font-family: var(--font-display); font-size: 13px; font-weight: 600;">{{ stop.location_name }}</strong>
                    <span style="display: block; font-size: 11px; color: var(--color-ink-muted); overflow-wrap: anywhere;">{{ stop.address }}</span>
                  </div>
                  <div style="display: flex; align-items: center; gap: 6px; flex: 0 0 auto;">
                    <span class="vg-badge vg-badge-neutral vg-num" style="white-space: nowrap;">{{ formatDistanceKm(stop.distance_km) }}</span>
                    <button
                      v-if="routeStopHasGps(stop)"
                      type="button"
                      class="vg-btn vg-btn-secondary"
                      data-testid="btn-route-stop-gps"
                      :aria-label="'Abrir GPS de ' + (stop.location_name || 'la parada')"
                      @click="openStopNavigation(stop)"
                    >
                      <VgIcon name="navigation" size="sm" />
                    </button>
                  </div>
                </div>

                <div style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px;">
                  <span v-if="routeStopHasFefo(stop)" class="vg-badge vg-badge-danger">FEFO {{ routeFormatDate(stop.earliest_fefo_expiration_date) }}</span>
                  <span v-if="!routeStopHasGps(stop)" class="vg-badge vg-badge-warning">Sin GPS</span>
                  <span class="vg-badge vg-badge-neutral">Franja {{ routeTimeWindowLabel(stop.preferred_time_window) }}</span>
                  <span v-if="stop.sla_tier === 'CRITICAL_INFRASTRUCTURE_24_7'" class="vg-badge vg-badge-warning">SLA 24/7</span>
                </div>

                <div
                  v-if="siteCoincidenceForLocation(stop.location_id).length > 0"
                  data-testid="restocker-route-stop-coincidence"
                  style="font-size: 11px; background-color: var(--color-info-bg); color: var(--color-info-text); border-radius: var(--radius-interactive); padding: 6px 8px; margin-top: 6px;"
                >
                  <div style="font-weight: 600; margin-bottom: 2px;">Coincidencia en Sede</div>
                  <div
                    v-for="entry in siteCoincidenceForLocation(stop.location_id)"
                    :key="'stop-coinc-' + stop.location_id + '-' + (entry.user_id || entry.operator_code || entry.name)"
                    style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px;"
                  >
                    <span>{{ siteCoincidenceLabel(entry) }}</span>
                    <span v-if="entry.activity_summary">· {{ entry.activity_summary }}</span>
                  </div>
                </div>

                <div style="display: grid; gap: 6px; margin-top: 7px;">
                  <div
                    v-for="machine in stop.machines"
                    :key="'route-machine-' + machine.machine_id"
                    class="vg-restock-machine-row"
                    :class="{ 'vg-restock-machine-row--fefo': routeMachineHasFefo(machine) }"
                    data-testid="restocker-route-machine"
                    :data-machine-id="machine.machine_id"
                    style="background-color: var(--color-surface-1);"
                  >
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
                      <strong style="font-size: 12px; overflow-wrap: anywhere;">{{ machine.machine_code }}</strong>
                      <span style="font-size: 10px; color: var(--color-ink-muted); white-space: nowrap;">{{ machineTypeLabel(machine.machine_type) }}</span>
                    </div>
                    <div style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px;">
                      <span
                        v-for="badge in routeMachineBadges(machine)"
                        :key="'machine-badge-' + machine.machine_id + '-' + badge.key"
                        :class="badge.badgeClass"
                      >{{ badge.label }}</span>
                    </div>
                    <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px;">
                      <button
                        type="button"
                        class="vg-btn vg-btn-primary vg-restock-cta-primary"
                        data-testid="btn-route-start-visit"
                        :data-machine-id="machine.machine_id"
                        @click="openVisitAssistant(routeMachineAsMachine(machine, stop))"
                      >Visitar</button>
                      <button
                        type="button"
                        class="vg-btn vg-btn-secondary vg-restock-more-btn"
                        data-testid="btn-route-stop-more"
                        :data-machine-id="machine.machine_id"
                        :aria-label="'Más acciones para ' + machine.machine_code"
                        @click="openMoreSheet(routeMachineAsMachine(machine, stop), stop, $event)"
                      >
                        <VgIcon name="more-horizontal" size="sm" />
                        <span>Más</span>
                      </button>
                      <template v-if="batchRecallTargetsForMachine(machine.machine_id).length > 0">
                        <div
                          v-if="batchRecallRequiresTechnician(machine.machine_id)"
                          data-testid="batch-recall-prior-quarantine-warning"
                          style="flex-basis: 100%; font-size: 11px; color: var(--color-warning-text); background-color: var(--color-warning-bg); border-radius: var(--radius-interactive); padding: 5px 7px;"
                        >
                          Cuarentena previa ajena a la campaña (QA-1): la retirada la ejecuta el Técnico SAT.
                        </div>
                        <button
                          type="button"
                          class="vg-btn vg-btn-ghost-danger vg-btn-sm"
                          data-testid="btn-route-execute-batch-recall"
                          :data-machine-id="machine.machine_id"
                          :disabled="batchRecallRequiresTechnician(machine.machine_id)"
                          @click="openBatchRecallMachine(machine, stop)"
                        >Ejecutar Retirada de Lote</button>
                        <span style="font-size: 10px; color: var(--color-ink-muted); align-self: center;">{{ batchRecallCampaignsLabel(machine.machine_id) }}</span>
                      </template>
                    </div>
                  </div>
                </div>
              </article>
            </div>
              </template>

            <div
              v-if="pendingRouteOverrides.length > 0"
              data-testid="restocker-route-overrides-queue"
              style="margin-top: 12px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 8px 10px; min-width: 0;"
            >
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
                <strong style="font-size: 12px;">Omisiones pendientes ({{ pendingRouteOverrideCount }})</strong>
                <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" data-testid="btn-sync-route-overrides" :disabled="isSyncingRouteOverrides" @click="syncPendingRouteOverrides">Sincronizar</button>
              </div>
              <p v-if="routeOverrideConflictCount > 0" style="font-size: 11px; color: var(--color-warning-text); margin: 4px 0 0 0;">{{ routeOverrideConflictCount }} conflicto(s) esperan archivo en auditoría.</p>
              <ul style="margin: 6px 0 0 0; padding: 0; list-style: none; display: grid; gap: 5px;">
                <li v-for="item in pendingRouteOverrides" :key="item.client_mutation_id" style="font-size: 11px; min-width: 0;">
                  <span style="font-weight: 600;">{{ item.machine_code || ('Máquina #' + item.machine_id) }}</span>
                  · {{ routeOverrideStatusLabel(item) }}
                  <button v-if="routeOverrideIsConflict(item)" type="button" class="vg-btn vg-btn-secondary vg-btn-sm" @click="archiveRouteOverrideConflict(item)">Archivar</button>
                </li>
              </ul>
            </div>

            <p v-if="routeOverrideSyncMessage" style="font-size: 11px; color: var(--color-success-text); margin: 8px 0 0 0;">{{ routeOverrideSyncMessage }}</p>
            <p v-if="routeOverrideSyncError" style="font-size: 11px; color: var(--color-warning-text); margin: 8px 0 0 0;">{{ routeOverrideSyncError }}</p>

            <details data-testid="restocker-route-completed" style="margin-top: 12px; border-top: 1px solid var(--color-hairline); padding-top: 8px;">
              <summary style="font-size: 12px; font-weight: 600; cursor: pointer;">Completadas hoy ({{ routePlanCompleted.length }})</summary>
              <ul style="margin: 6px 0 0 0; padding-left: 18px; font-size: 11px; color: var(--color-ink-muted);">
                <li v-for="stop in routePlanCompleted" :key="'completed-' + stop.machine_id">{{ stop.machine_code }} · {{ stop.location_name }}</li>
                <li v-if="routePlanCompleted.length === 0">Sin paradas completadas todavía.</li>
              </ul>
            </details>

            <details data-testid="restocker-route-skipped" style="margin-top: 8px; border-top: 1px solid var(--color-hairline); padding-top: 8px;">
              <summary style="font-size: 12px; font-weight: 600; cursor: pointer;">Omitidas hoy ({{ routePlanSkipped.length }})</summary>
              <ul style="margin: 6px 0 0 0; padding-left: 18px; font-size: 11px; color: var(--color-ink-muted);">
                <li v-for="stop in routePlanSkipped" :key="'skipped-' + stop.machine_id">{{ stop.machine_code }} · {{ stop.location_name }}<template v-if="stop.skip_reason_label"> · {{ stop.skip_reason_label }}</template></li>
                <li v-if="routePlanSkipped.length === 0">Sin paradas omitidas.</li>
              </ul>
            </details>

            <details data-testid="restocker-route-blocked" style="margin-top: 8px; border-top: 1px solid var(--color-hairline); padding-top: 8px;">
              <summary style="font-size: 12px; font-weight: 600; cursor: pointer;">Bloqueadas ({{ routePlanBlocked.length }})</summary>
              <ul style="margin: 6px 0 0 0; padding-left: 18px; font-size: 11px; color: var(--color-ink-muted);">
                <li v-for="stop in routePlanBlocked" :key="'blocked-' + stop.machine_id">{{ stop.machine_code }} · {{ stop.location_name }}<template v-if="stop.block_reason_label"> · {{ stop.block_reason_label }}</template></li>
                <li v-if="routePlanBlocked.length === 0">Sin paradas bloqueadas.</li>
              </ul>
            </details>
              </template>
            <p v-else data-testid="restocker-route-empty" style="font-size: 13px; color: var(--color-ink-muted); margin: 10px 0 0 0;">
              Sin paradas asignadas por ahora. Las órdenes de carga y las visitas a máquinas
              aparecerán aquí cuando coordinación las asigne.
            </p>
          </template>
        </section>
          </section>

        <!-- Pestaña L1 / Máquinas: L1 arriba por orden CSS, máquinas antes en el DOM (QA-13) -->
        <div
          v-show="activeSection === 'l1'"
          data-testid="restocker-tab-panel-l1"
          aria-label="L1 y máquinas"
          style="display: flex; flex-direction: column; gap: 12px;"
        >
        <!-- Máquinas de las zonas vivas y planograma de solo lectura (T-PLN-13, D2, QA 2, Art. V.4) -->
        <section
          data-testid="restocker-machines"
          style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 14px; min-width: 0;"
        >
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div>
              <h2 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; margin: 0 0 4px 0;">Máquinas de mis zonas</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
                Consulta de solo lectura. La configuración la define Coordinación.
              </p>
            </div>
            <span
              v-if="machines.length > 0"
              data-testid="restocker-machines-count"
              style="font-size: 11px; padding: 3px 8px; border-radius: var(--radius-interactive); background-color: var(--color-primary-subtle); color: var(--color-primary); white-space: nowrap;"
            >{{ machines.length }} en zona</span>
          </div>

          <p v-if="isLoading" style="display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--color-ink-muted); margin: 12px 0 0 0;">
            <span class="spinner-border spinner-border-sm" role="status" style="width: 14px; height: 14px; border-width: 2px;"></span>
            <span>Cargando las máquinas de tus zonas…</span>
          </p>
          <p v-else-if="loadError" style="font-size: 13px; color: var(--color-urgency-critical); margin: 12px 0 0 0;">
            {{ loadError }}
          </p>
          <p v-else-if="machines.length === 0" data-testid="restocker-machines-empty" style="font-size: 13px; color: var(--color-ink-muted); margin: 12px 0 0 0;">
            No hay máquinas activas en tus zonas operativas vivas.
          </p>

          <ul v-else style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 10px;">
            <li
              v-for="machine in machines"
              :key="machine.id"
              class="vg-restock-machine-row"
              data-testid="restocker-machine-card"
              :data-machine-id="machine.id"
            >
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                <div style="min-width: 0;">
                  <strong class="vg-num" style="display: block; font-family: var(--font-display); font-size: 14px; font-weight: 500;">{{ machine.code }}</strong>
                  <span style="display: block; font-size: 12px; color: var(--color-slate);">{{ machine.model }} · {{ machineTypeLabel(machine.machine_type) }}</span>
                  <span style="display: block; font-size: 11px; color: var(--color-ink-muted); margin-top: 2px;">
                    {{ machine.location_name }}<template v-if="machine.zone_name"> · {{ machine.zone_name }}</template>
                  </span>
                </div>
                <span
                  v-if="machineHasAlert(machine)"
                  data-testid="restocker-machine-alert"
                  style="font-size: 10px; font-weight: 600; padding: 3px 7px; border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text); white-space: nowrap;"
                >Reponer</span>
                <span
                  v-else
                  style="font-size: 10px; font-weight: 600; padding: 3px 7px; border-radius: var(--radius-interactive); background-color: var(--color-success-bg); color: var(--color-success-text); white-space: nowrap;"
                >Al día</span>
              </div>

              <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px;">
                <span
                  data-testid="restocker-machine-sanitary-status"
                  :data-sanitary-status="machine.sanitary_status || 'UNKNOWN'"
                  :style="sanitaryStatusStyle(machine.sanitary_status)"
                  style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive);"
                >Sanidad · {{ sanitaryStatusLabel(machine.sanitary_status) }}</span>
                <span style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-surface-1); color: var(--color-slate);">{{ machine.active_slots_count }} carriles</span>
                <span style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-error-bg); color: var(--color-error-text);">{{ machine.stockout_slots_count }} agotados</span>
                <span style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text);">{{ machine.low_stock_slots_count }} bajo umbral</span>
                <span style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);">{{ Number(machine.fill_rate_percent || 0).toFixed(0) }} % llenado</span>
                <span
                  data-testid="restocker-machine-stock-status"
                  :data-stock-status="machineStockStatus(machine)"
                  :style="stockStatusStyle(machineStockStatus(machine))"
                  style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive);"
                >{{ stockStatusLabel(machineStockStatus(machine)) }}</span>
                <span
                  v-if="Number(machine.expired_slots_count || 0) > 0"
                  data-testid="restocker-machine-expired-slots"
                  style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-error-bg); color: var(--color-error-text);"
                >{{ machine.expired_slots_count }} lote(s) caducado(s)</span>
                <span
                  v-if="Number(machine.expiring_soon_slots_count || 0) > 0"
                  data-testid="restocker-machine-expiring-slots"
                  style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text);"
                >{{ machine.expiring_soon_slots_count }} caducidad(es) próxima(s)</span>
                <span
                  v-if="machine.pending_visit_sync"
                  data-testid="restocker-machine-pending-visit"
                  style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text);"
                >Visita pendiente</span>
                <span
                  v-if="machine.pending_usage_reading_sync || usageWearMachinePending(machine)"
                  data-testid="restocker-machine-pending-usage"
                  style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);"
                >Contador pendiente</span>
                <span
                  v-if="machinePendingRefundsCount(machine) > 0"
                  data-testid="restocker-machine-pending-refunds"
                  :data-pending-refunds-count="machinePendingRefundsCount(machine)"
                  style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);"
                >{{ machinePendingRefundsCount(machine) }} reintegro(s)</span>
              </div>

              <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px;">
                <button
                  type="button"
                  class="vg-btn vg-btn-primary vg-restock-cta-primary"
                  data-testid="btn-start-visit"
                  :data-machine-id="machine.id"
                  :disabled="!machineCanRestock(machine)"
                  :title="machineCanRestock(machine) ? 'Abrir el asistente de visita in situ' : machineRestockBlockReason(machine)"
                  @click="openVisitAssistant(machine)"
                >
                  Visitar
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary vg-restock-more-btn"
                  data-testid="btn-machine-more"
                  :data-machine-id="machine.id"
                  :aria-label="'Más acciones para ' + (machine.code || 'la máquina')"
                  @click="openMoreSheet(machine, null, $event)"
                >
                  <VgIcon name="more-horizontal" size="sm" />
                  <span>Más</span>
                </button>
                <button
                  v-if="machineHasActiveL1(machine)"
                  type="button"
                  class="vg-btn vg-btn-secondary"
                  data-testid="btn-open-l1-incidents"
                  @click="scrollToL1Incidents"
                >
                  Atender aviso Nivel 1
                </button>
              </div>
              <div
                v-if="siteCoincidenceForLocation(machine.location_id).length > 0"
                data-testid="restocker-site-coincidence"
                style="font-size: 11px; background-color: var(--color-info-bg); color: var(--color-info-text); border-radius: var(--radius-interactive); padding: 6px 8px; margin-top: 8px;"
              >
                <div style="font-weight: 600; margin-bottom: 2px;">Coincidencia en Sede</div>
                <div
                  v-for="entry in siteCoincidenceForLocation(machine.location_id)"
                  :key="entry.user_id || entry.operator_code || entry.name"
                  style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px;"
                >
                  <span>{{ siteCoincidenceLabel(entry) }}</span>
                  <span v-if="entry.activity_summary">· {{ entry.activity_summary }}</span>
                  <a
                    v-if="entry.phone"
                    :href="'tel:' + entry.phone"
                    style="color: inherit; font-weight: 600; text-decoration: underline;"
                  >{{ entry.phone }}</a>
                </div>
              </div>
              <div v-if="machineHasActiveL1(machine) || machineHasActiveSat(machine)" style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px;">
                <span v-if="machineHasActiveL1(machine)" data-testid="restocker-machine-l1-badge" style="font-size: 10px; font-weight: 600; padding: 3px 7px; border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text);">Aviso Nivel 1</span>
                <span v-if="machineHasActiveSat(machine)" data-testid="restocker-machine-sat-badge" style="font-size: 10px; font-weight: 600; padding: 3px 7px; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);">SAT en curso</span>
              </div>

              <p
                v-if="!machineCanRestock(machine)"
                data-testid="restocker-machine-block-reason"
                style="font-size: 11px; color: var(--color-warning-text); background-color: var(--color-warning-bg); border-radius: var(--radius-interactive); padding: 6px 8px; margin: 6px 0 0 0;"
              >
                {{ machineRestockBlockReason(machine) }}
              </p>
            </li>
          </ul>
        </section>

        <!-- Bandeja de Avisos de Nivel 1 y cola offline (Módulo 36, RF-03.1–03.2, C2) -->
        <section
          id="restocker-l1-incidents"
          data-testid="restocker-l1-incidents"
          style="order: -1; background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 14px; margin-top: 12px; min-width: 0;"
        >
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div>
              <h2 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; margin: 0 0 4px 0;">Avisos de Nivel 1</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
                Resuelve in situ los avisos leves de tu zona o escálalos al SAT.
              </p>
            </div>
            <button
              v-if="pendingIncidentMutations.length > 0"
              type="button"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              data-testid="btn-sync-l1-incidents"
              :disabled="isSyncingIncidents"
              @click="syncPendingIncidentMutations"
            >
              Sincronizar ({{ pendingIncidentCount }})
            </button>
          </div>

          <div v-if="incidentSyncError" data-testid="restocker-l1-sync-error" style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;">{{ incidentSyncError }}</div>
          <div v-if="incidentSyncMessage" data-testid="restocker-l1-sync-message" style="font-size: 12px; color: var(--color-success-text); background-color: var(--color-success-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;">{{ incidentSyncMessage }}</div>

          <p v-if="assignedL1Incidents.length === 0" data-testid="restocker-l1-empty" style="font-size: 13px; color: var(--color-ink-muted); margin: 12px 0 0 0;">
            No tienes avisos de Nivel 1 asignados.
          </p>
          <ul v-else style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 10px;">
            <li
              v-for="incident in assignedL1Incidents"
              :key="incident.id"
              data-testid="restocker-l1-incident-card"
              :data-incident-id="incident.id"
              style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px 12px;"
            >
              <div style="display: flex; justify-content: space-between; gap: 8px;">
                <strong style="font-family: var(--font-display); font-size: 14px;">#{{ incident.ticket_code }}</strong>
                <span data-testid="restocker-l1-status" style="font-size: 10px; font-weight: 600; padding: 3px 7px; border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text);">{{ l1StatusLabel(incident.status) }}</span>
              </div>
              <div style="font-size: 12px; color: var(--color-slate); margin-top: 3px;">
                {{ l1IssueLabel(incident.level1_issue_type) }} · {{ incident.machine_code }} · {{ incident.location_name }}
              </div>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 4px 0 0 0;">{{ incident.description }}</p>
              <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px;">
                <button
                  v-if="incident.status === 'ASSIGNED' || incident.status === 'REOPENED'"
                  type="button"
                  class="vg-btn vg-btn-primary vg-btn-sm"
                  data-testid="btn-start-l1-incident"
                  @click="startL1(incident)"
                >Iniciar Nivel 1</button>
                <button
                  v-if="incident.status === 'IN_PROGRESS'"
                  type="button"
                  class="vg-btn vg-btn-primary vg-btn-sm"
                  data-testid="btn-resolve-l1-incident"
                  @click="openL1Resolve(incident)"
                >Resolver en 1 toque</button>
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary vg-btn-sm"
                  data-testid="btn-escalate-l1-incident"
                  @click="openEscalate(machines.find((row) => Number(row.id) === Number(incident.machine_id)) || { id: incident.machine_id, code: incident.machine_code }, incident)"
                >Escalar Avería al SAT</button>
              </div>
            </li>
          </ul>

          <div v-if="pendingIncidentMutations.length > 0" data-testid="restocker-offline-incident-queue" style="margin-top: 10px; padding: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); background-color: var(--color-warning-bg);">
            <strong style="display: block; font-size: 12px; color: var(--color-warning-text);">Cola offline de avisos L1 · {{ pendingIncidentCount }} pendiente(s) · {{ conflictIncidentCount }} conflicto(s)</strong>
            <ul style="margin: 8px 0 0 0; padding: 0; list-style: none; display: grid; gap: 6px;">
              <li v-for="item in pendingIncidentMutations" :key="item.client_mutation_id" data-testid="restocker-offline-incident-item" style="font-size: 11px; color: var(--color-slate);">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 6px;">
                  <span><strong>{{ item.machine_code || ('Máquina #' + item.machine_id) }}</strong> · {{ item.operation_type }} · {{ item.status === 'CONFLICT' ? 'Conflicto' : 'Pendiente' }}</span>
                  <button v-if="item.status === 'CONFLICT'" type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-archive-l1-conflict" :disabled="isSyncingIncidents" @click="archiveIncidentConflict(item)">Archivar</button>
                </div>
              </li>
            </ul>
          </div>
        </section>
        </div>

        <!-- Pestaña Más -->
        <div
          v-show="activeSection === 'more'"
          data-testid="restocker-tab-panel-more"
          aria-label="Más"
          style="display: flex; flex-direction: column; gap: 12px;"
        >
          <!-- Centro offline unificado y accesos rápidos -->
          <section data-testid="restocker-more-hub" style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 14px;">
            <h2 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; margin: 0 0 4px 0;">Más</h2>
            <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">Colas offline, jornada, zonas y guía rápida de campo.</p>
            <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px;">
              <button type="button" class="vg-btn vg-btn-primary" data-testid="btn-open-offline-sheet" @click="openSheet('offline')">
                <VgIcon name="wifi-off" size="sm" />
                <span>Sincronización sin conexión</span>
                <span v-if="totalOfflineCount > 0" class="vg-badge vg-badge-warning">{{ totalOfflineCount }}</span>
              </button>
              <button
                v-if="activeSheet !== 'shift'"
                type="button"
                class="vg-btn vg-btn-secondary"
                data-testid="btn-open-my-hours"
                @click="openMyHours"
              >
                <VgIcon name="clock" size="sm" />
                <span>Mis Horas</span>
              </button>
              <button type="button" class="vg-btn vg-btn-secondary" data-testid="btn-open-shift-sheet-from-more" @click="openSheet('shift')">
                <VgIcon name="clock" size="sm" />
                <span>Turno y zonas</span>
              </button>
              <a href="/docs/guia_rapida_por_rol_a4.html" target="_blank" rel="noopener" class="vg-btn vg-btn-secondary" data-testid="link-restocker-quick-guide">
                <VgIcon name="book-open" size="sm" />
                <span>Guía rápida A4</span>
              </a>
            </div>
            <div v-if="activeSheet !== 'shift'" style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px;">
              <span
                v-if="primaryZone"
                data-testid="zone-badge-primary"
                style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; font-size: 11px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-primary-subtle);"
              >
                <span style="width: 8px; height: 8px; border-radius: 50%; display: inline-block;" :style="{ backgroundColor: primaryZone.color_hex || 'var(--color-primary)' }"></span>
                <strong>Titular</strong> · {{ primaryZone.name }}
              </span>
              <span
                v-for="zone in backupZones"
                :key="'more-zone-' + zone.id"
                data-testid="zone-badge-backup"
                style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; font-size: 11px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card);"
              >
                <span style="width: 8px; height: 8px; border-radius: 50%; display: inline-block;" :style="{ backgroundColor: zone.color_hex || 'var(--color-ink-muted)' }"></span>
                <strong>Suplente</strong> · {{ zone.name }}
              </span>
              <span v-if="!hasZones" style="font-size: 11px; color: var(--color-ink-muted);">Sin zonas asignadas todavía.</span>
            </div>
          </section>

          <!-- Historial reciente y cola offline de visitas (Módulo 34, RF-05.1, C3, D4) -->
          <section
            data-testid="restocker-recent-visits"
            style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 14px;"
          >
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div>
              <h2 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; margin: 0 0 4px 0;">Mis Visitas de Reposición Recientes</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
                Últimas cinco visitas registradas en tus zonas.
              </p>
            </div>
            <button
              v-if="pendingVisitMutations.length > 0"
              type="button"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              data-testid="btn-sync-visits"
              :disabled="isSyncingVisits"
              @click="syncPendingVisits"
            >
              {{ isSyncingVisits ? 'Sincronizando…' : 'Sincronizar Visitas Pendientes' }}
            </button>
          </div>

          <div
            v-if="visitSyncMessage"
            data-testid="restocker-visit-sync-message"
            style="font-size: 12px; color: var(--color-success-text); background-color: var(--color-success-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;"
          >
            {{ visitSyncMessage }}
          </div>
          <div
            v-if="visitSyncError"
            data-testid="restocker-visit-sync-error"
            style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;"
          >
            {{ visitSyncError }}
          </div>

          <div
            v-if="pendingVisitMutations.length > 0"
            data-testid="restocker-offline-visit-queue"
            style="margin-top: 10px; padding: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); background-color: var(--color-warning-bg);"
          >
            <strong style="display: block; font-size: 12px; color: var(--color-warning-text);">
              Cola offline de visitas · {{ pendingVisitCount }} pendiente(s) · {{ conflictVisitCount }} conflicto(s)
            </strong>
            <ul style="margin: 8px 0 0 0; padding: 0; list-style: none; display: grid; gap: 6px;">
              <li
                v-for="item in pendingVisitMutations"
                :key="item.client_mutation_id"
                data-testid="restocker-offline-visit-item"
                style="font-size: 11px; color: var(--color-slate);"
              >
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 6px;">
                  <span>
                    <strong>{{ item.machine_code || ('Máquina #' + item.machine_id) }}</strong>
                    · {{ item.status === 'CONFLICT' ? 'Conflicto' : 'Pendiente' }}
                    · {{ item.payload?.status === 'ABORTED_THERMAL_BREACH' ? 'Aborto térmico' : 'Visita completada' }}
                  </span>
                  <button
                    v-if="item.status === 'CONFLICT'"
                    type="button"
                    class="vg-btn vg-btn-ghost vg-btn-sm"
                    data-testid="btn-archive-visit-conflict"
                    :disabled="isSyncingVisits"
                    @click="archiveVisitConflict(item)"
                  >
                    Archivar Conflicto Offline en Auditoría
                  </button>
                </div>
                <span v-if="item.conflict_reason" style="display: block; color: var(--color-error-text); margin-top: 2px;">
                  {{ item.conflict_reason }}
                </span>
              </li>
            </ul>
          </div>

          <p v-if="recentVisits.length === 0" data-testid="restocker-recent-visits-empty" style="font-size: 13px; color: var(--color-ink-muted); margin: 12px 0 0 0;">
            Todavía no hay visitas registradas.
          </p>
          <ul v-else style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 8px;">
            <li
              v-for="visit in recentVisits"
              :key="visit.id || visit.visit_code"
              data-testid="restocker-recent-visit-item"
              style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px 10px;"
            >
              <div class="vg-restock-visit-item__head">
                <div class="vg-restock-visit-item__body">
                  <strong class="vg-restock-visit-item__title">
                    {{ visit.machine_code || 'Máquina' }} · {{ visit.visit_code || 'Visita' }}
                  </strong>
                  <span class="vg-restock-visit-item__meta">
                    {{ visit.location_name || visit.machine_location_name || '—' }} · {{ formatShiftDate(visit.completed_at || visit.created_at) }}
                  </span>
                </div>
                <span
                  :style="visitStatusStyle(visit.status)"
                  class="vg-restock-visit-item__status"
                >{{ visit.status_label || visitStatusLabel(visit.status) }}</span>
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 8px; font-size: 11px; color: var(--color-ink-muted); margin-top: 5px;">
                <span>{{ visit.cabin_temp_celsius ?? '—' }} °C</span>
                <span>+{{ visit.units_added ?? 0 }} uds. cargadas</span>
                <span>−{{ visit.units_withdrawn ?? 0 }} uds. retiradas</span>
                <span v-if="visit.cash_collection_pending" data-testid="restocker-visit-cash-pending">Recaudación pendiente</span>
              </div>
            </li>
          </ul>
        </section>

        <!-- Historial de bolsas y cola offline de recaudaciones (T-CCV-11, C2, C4, Art. V.4) -->
        <section
          data-testid="restocker-cash-history"
          style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 14px; margin-top: 12px;"
        >
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div>
              <h2 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; margin: 0 0 4px 0;">Mis Bolsas Precintadas y Cambios de Ruta</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
                Arqueo Ciego: solo consta lo que declaraste en ruta. La cámara concilia en privado.
              </p>
            </div>
            <button
              v-if="pendingCashMutations.length > 0"
              type="button"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              data-testid="btn-sync-cash-collections"
              :disabled="isSyncingCash"
              @click="syncPendingCashCollections"
            >
              {{ isSyncingCash ? 'Sincronizando…' : 'Sincronizar Recaudaciones' }}
            </button>
          </div>

          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 10px;">
            <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
              <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Recaudaciones</span>
              <strong data-testid="cash-summary-total" style="font-family: var(--font-display); font-size: 15px;">{{ Number(cashRouteSummary.total_collections_count || 0) }}</strong>
            </div>
            <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
              <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Pendientes de cámara</span>
              <strong data-testid="cash-summary-pending-vault" style="font-family: var(--font-display); font-size: 15px; color: var(--color-warning-text);">{{ Number(cashRouteSummary.pending_vault_bags_count || 0) }}</strong>
            </div>
            <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
              <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Cambio cargado</span>
              <strong style="font-family: var(--font-display); font-size: 15px; color: var(--color-info-text);">{{ formatPrice(cashRouteSummary.total_change_tubes_loaded_eur) }}</strong>
            </div>
            <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
              <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Entregado en conserjería</span>
              <strong style="font-family: var(--font-display); font-size: 15px; color: var(--color-success-text);">{{ formatPrice(cashRouteSummary.total_reception_cash_delivered_eur) }}</strong>
            </div>
          </div>

          <div
            v-if="cashSyncMessage"
            data-testid="restocker-cash-sync-message"
            style="font-size: 12px; color: var(--color-success-text); background-color: var(--color-success-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;"
          >
            {{ cashSyncMessage }}
          </div>
          <div
            v-if="cashSyncError"
            data-testid="restocker-cash-sync-error"
            style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;"
          >
            {{ cashSyncError }}
          </div>

          <div
            v-if="pendingCashMutations.length > 0"
            data-testid="restocker-offline-cash-queue"
            style="margin-top: 10px; padding: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); background-color: var(--color-warning-bg);"
          >
            <strong style="display: block; font-size: 12px; color: var(--color-warning-text);">
              Cola offline de recaudaciones · {{ pendingCashCount }} pendiente(s) · {{ conflictCashCount }} conflicto(s)
            </strong>
            <ul style="margin: 8px 0 0 0; padding: 0; list-style: none; display: grid; gap: 6px;">
              <li
                v-for="item in pendingCashMutations"
                :key="item.client_mutation_id"
                data-testid="restocker-offline-cash-item"
                style="font-size: 11px; color: var(--color-slate);"
              >
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 6px;">
                  <span>
                    <strong>{{ item.machine_code || ('Máquina #' + item.machine_id) }}</strong>
                    · {{ item.status === 'CONFLICT' ? 'Conflicto' : 'Pendiente' }}
                    · {{ item.payload?.bag_seal_code || 'Sin precinto' }}
                  </span>
                  <button
                    v-if="item.status === 'CONFLICT'"
                    type="button"
                    class="vg-btn vg-btn-ghost vg-btn-sm"
                    data-testid="btn-archive-cash-conflict"
                    :disabled="isSyncingCash"
                    @click="archiveCashConflict(item)"
                  >
                    Archivar Conflicto en Auditoría
                  </button>
                </div>
                <span v-if="item.conflict_reason" style="display: block; color: var(--color-error-text); margin-top: 2px;">
                  {{ item.conflict_reason }}
                </span>
              </li>
            </ul>
          </div>

          <p v-if="recentCashCollections.length === 0" data-testid="restocker-cash-history-empty" style="font-size: 13px; color: var(--color-ink-muted); margin: 12px 0 0 0;">
            Todavía no has precintado ninguna bolsa ni cargado cambio en ruta.
          </p>
          <ul v-else style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 8px;">
            <li
              v-for="collection in recentCashCollections"
              :key="collection.id || collection.collection_code"
              data-testid="restocker-cash-collection-item"
              :data-collection-id="collection.id"
              style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px 10px;"
            >
              <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                <div style="min-width: 0;">
                  <strong style="display: block; font-size: 12px; font-family: var(--font-display); font-weight: 500;">
                    {{ collection.collection_code || 'Recaudación' }} · {{ collection.machine_code || 'Máquina' }}
                  </strong>
                  <span style="display: block; font-size: 11px; color: var(--color-ink-muted);">
                    {{ formatShiftDate(collection.collected_at || collection.created_at) }} · precinto {{ collection.bag_seal_code || '—' }}
                  </span>
                </div>
                <span
                  :style="cashStatusStyle(collection.status)"
                  style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive); white-space: nowrap;"
                >{{ cashStatusLabel(collection) }}</span>
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 8px; font-size: 11px; color: var(--color-ink-muted); margin-top: 5px;">
                <span>Contador {{ formatPrice(collection.sales_counter_reading) }}</span>
                <span>Cambio {{ formatPrice(collection.change_tubes_loaded_eur) }}</span>
                <span v-if="Number(collection.reception_cash_delivered_eur || 0) > 0">Conserjería {{ formatPrice(collection.reception_cash_delivered_eur) }}</span>
              </div>
              <button
                v-if="collection.has_reception_receipt && collection.id && !collection.is_offline_pending"
                type="button"
                class="vg-btn vg-btn-ghost vg-btn-sm mt-1"
                data-testid="btn-open-cash-receipt"
                @click="openCashReceipt(collection)"
              >
                Ver Recibo de Conserjería
              </button>
            </li>
          </ul>
        </section>
        </div>
        </div>

        <!-- Barra inferior fija de 4 destinos (D1, QA-8): vg-btn + vg-restock-bottom-nav__item -->
        <nav data-testid="restocker-bottom-nav" class="vg-restock-bottom-nav" aria-label="Navegación principal del reponedor">
          <button
            type="button"
            class="vg-btn vg-btn-ghost vg-restock-bottom-nav__item"
            :class="{ 'vg-restock-bottom-nav__item--active': activeSection === 'route' }"
            data-testid="restocker-tab-route"
            :aria-current="activeSection === 'route' ? 'page' : null"
            @click="selectSection('route')"
          >
            <VgIcon name="map" size="md" />
            <span>Ruta</span>
            <span v-if="routePlanSummary.pending_stops_count > 0" class="vg-badge vg-badge-neutral vg-num">{{ routePlanSummary.pending_stops_count }}</span>
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-ghost vg-restock-bottom-nav__item"
            :class="{ 'vg-restock-bottom-nav__item--active': activeSection === 'van' }"
            data-testid="restocker-tab-van"
            :aria-current="activeSection === 'van' ? 'page' : null"
            @click="selectSection('van')"
          >
            <VgIcon name="truck" size="md" />
            <span>Furgoneta</span>
            <span v-if="activeLoadingOrderIsDispatched || hasExpiredVanLots" class="vg-badge vg-badge-warning" aria-label="Requiere atención">!</span>
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-ghost vg-restock-bottom-nav__item"
            :class="{ 'vg-restock-bottom-nav__item--active': activeSection === 'l1' }"
            data-testid="restocker-tab-l1"
            :aria-current="activeSection === 'l1' ? 'page' : null"
            @click="selectSection('l1')"
          >
            <VgIcon name="alert-triangle" size="md" />
            <span>L1 / Máq.</span>
            <span v-if="assignedL1Incidents.length > 0" class="vg-badge vg-badge-warning vg-num">{{ assignedL1Incidents.length }}</span>
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-ghost vg-restock-bottom-nav__item"
            :class="{ 'vg-restock-bottom-nav__item--active': activeSection === 'more' }"
            data-testid="restocker-tab-more"
            :aria-current="activeSection === 'more' ? 'page' : null"
            @click="selectSection('more')"
          >
            <VgIcon name="menu" size="md" />
            <span>Más</span>
          </button>
        </nav>

        <!-- Sheet contextual ••• Más único (z-index 80, QA-13, QA-10) -->
        <div
          v-if="activeSheet === 'more'"
          data-testid="restock-stop-more-sheet"
          class="vg-restock-modal-backdrop vg-restock-z-sheet"
          @click.self="closeSheet"
        >
          <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restock-more-sheet-title">
            <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
              <div style="min-width: 0;">
                <h2 id="restock-more-sheet-title" style="font-family: var(--font-display); font-size: 18px; font-weight: 500; margin: 0;">Acciones de la máquina</h2>
                <p style="font-size: 12px; color: var(--color-ink-muted); margin: 2px 0 0 0;">
                  {{ moreSheetContext.machine?.code || moreSheetContext.machine?.machine_code || 'Máquina' }}<template v-if="moreSheetContext.stop?.location_name"> · {{ moreSheetContext.stop.location_name }}</template>
                </p>
              </div>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-close-more-sheet" @click="closeSheet">Cerrar</button>
            </div>
            <div class="vg-restock-modal-sheet__body" style="display: flex; flex-direction: column; gap: 8px;">
              <button
                type="button"
                class="vg-btn vg-btn-secondary vg-restock-sheet-action"
                :data-testid="moreSheetContext.stop ? 'btn-route-open-dex' : 'btn-open-dex-audit'"
                @click="openDexModal(moreSheetContext.machine)"
              >
                <VgIcon name="file-text" size="sm" />
                <span>Auditoría EVA-DTS (.dex)</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-secondary vg-restock-sheet-action"
                data-testid="btn-open-planogram"
                @click="openPlanogram(moreSheetContext.machine)"
              >
                <VgIcon name="book-open" size="sm" />
                <span>Ver planograma</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-secondary vg-restock-sheet-action"
                data-testid="btn-quick-cash-collection"
                :disabled="moreSheetMachineBlocked"
                @click="openCashCollection(moreSheetContext.machine)"
              >
                <VgIcon name="coins" size="sm" />
                <span>Recaudar / cargar cambio</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-secondary vg-restock-sheet-action"
                data-testid="btn-usage-reading"
                @click="openUsageReading(moreSheetContext.machine)"
              >
                <VgIcon name="clipboard" size="sm" />
                <span>Lectura contador de ciclos</span>
              </button>
              <button
                v-if="moreSheetContext.stop"
                type="button"
                class="vg-btn vg-btn-secondary vg-restock-sheet-action"
                data-testid="btn-route-skip-stop"
                @click="openSkipRouteModal(moreSheetContext.machine, moreSheetContext.stop, $event)"
              >
                <VgIcon name="alert-triangle" size="sm" />
                <span>Omitir parada hoy</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-secondary vg-restock-sheet-action"
                data-testid="btn-escalate-machine-to-sat"
                @click="openEscalate(moreSheetContext.machine)"
              >
                <VgIcon name="alert-triangle" size="sm" />
                <span>Escalar avería al SAT</span>
              </button>
            </div>
          </section>
        </div>

        <!-- Sheet Offline unificado de las 6 colas (Q1, z-index 80) -->
        <div
          v-if="activeSheet === 'offline'"
          data-testid="restock-offline-sheet"
          class="vg-restock-modal-backdrop vg-restock-z-sheet"
          @click.self="closeSheet"
        >
          <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restock-offline-sheet-title">
            <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
              <div style="min-width: 0;">
                <h2 id="restock-offline-sheet-title" style="font-family: var(--font-display); font-size: 18px; font-weight: 500; margin: 0;">Sincronización sin conexión</h2>
                <p style="font-size: 12px; color: var(--color-ink-muted); margin: 2px 0 0 0;">Resumen de las 6 colas locales · {{ totalOfflineCount }} elemento(s) pendientes o en conflicto.</p>
              </div>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-close-offline-sheet" @click="closeSheet">Cerrar</button>
            </div>
            <div class="vg-restock-modal-sheet__body">
              <ul style="margin: 0; padding: 0; list-style: none; display: grid; gap: 8px;">
                <li v-for="row in offlineQueueRows" :key="'offline-row-' + row.key" :data-testid="'offline-queue-row-' + row.key" style="border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 8px 10px;">
                  <div style="display: flex; justify-content: space-between; gap: 8px; align-items: baseline;">
                    <strong style="font-family: var(--font-display); font-size: 13px; font-weight: 500;">{{ row.label }}</strong>
                    <span style="font-size: 11px; color: var(--color-ink-muted); font-variant-numeric: tabular-nums;">
                      {{ row.pending }} pendiente(s) · {{ row.conflicts }} conflicto(s)
                    </span>
                  </div>
                  <p v-if="row.error" style="font-size: 11px; color: var(--color-error-text); margin: 4px 0 0 0;">{{ row.error }}</p>
                  <p v-else-if="row.message" style="font-size: 11px; color: var(--color-success-text); margin: 4px 0 0 0;">{{ row.message }}</p>
                </li>
              </ul>
              <p v-if="offlineSyncMessage" data-testid="offline-sync-all-message" style="font-size: 12px; color: var(--color-success-text); background-color: var(--color-success-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin: 10px 0 0 0;">{{ offlineSyncMessage }}</p>
              <p v-if="offlineSyncError" data-testid="offline-sync-all-error" role="alert" style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin: 10px 0 0 0;">{{ offlineSyncError }}</p>
              <p style="font-size: 11px; color: var(--color-ink-muted); margin: 10px 0 0 0;">
                Los conflictos se archivan en auditoría desde su pestaña; ninguna cola descarta datos automáticamente.
              </p>
            </div>
            <div class="vg-restock-modal-sheet__footer">
              <button
                type="button"
                class="vg-btn vg-btn-primary vg-btn-lg w-100"
                data-testid="btn-sync-all-offline"
                :disabled="isSyncingAllOffline"
                @click="syncAllOffline"
              >{{ isSyncingAllOffline ? 'Sincronizando…' : 'Sincronizar todo' }}</button>
            </div>
          </section>
        </div>

        <!-- Modal de planograma en solo lectura (T-PLN-13, D2, QA 2, Art. V.4) -->
        <div
          v-if="showPlanogramModal"
          data-testid="modal-restocker-planogram"
          class="vg-restock-modal-backdrop vg-restock-z-base"
          @click.self="closePlanogram"
        >
          <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restocker-planogram-title">
            <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
              <div style="min-width: 0;">
                <h2 id="restocker-planogram-title" style="font-family: var(--font-display); font-size: 18px; font-weight: 500; margin: 0;">
                  {{ selectedMachine?.code || 'Planograma' }}
                </h2>
                <p style="font-size: 12px; color: var(--color-ink-muted); margin: 2px 0 0 0;">
                  {{ selectedMachine?.model }} · {{ selectedMachine?.location_name }}<template v-if="selectedMachine?.zone_name"> · {{ selectedMachine.zone_name }}</template>
                </p>
              </div>
              <button
                type="button"
                class="vg-btn vg-btn-ghost vg-btn-sm"
                data-testid="btn-close-planogram"
                @click="closePlanogram"
              >
                Cerrar
              </button>
            </div>
            <div class="vg-restock-modal-sheet__body" style="font-family: var(--font-body);">
            <p
              style="display: inline-flex; align-items: center; gap: 6px; margin: 10px 0 0 0; padding: 4px 8px; font-size: 10px; font-weight: 600; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);"
            >
              Solo lectura · sin coste interno
            </p>

            <p v-if="planogramLoading" style="font-size: 13px; color: var(--color-ink-muted); margin-top: 12px;">
              Cargando el planograma…
            </p>
            <div
              v-else-if="planogramError"
              data-testid="restocker-planogram-error"
              style="font-size: 12px; color: var(--color-urgency-critical); background-color: var(--color-urgency-critical-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 12px;"
            >
              {{ planogramError }}
            </div>

            <template v-else-if="planogram">
              <div data-testid="restocker-planogram-summary" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 12px;">
                <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
                  <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Carriles</span>
                  <strong style="font-family: var(--font-display); font-size: 16px; font-weight: 500;">{{ planogramSummary.active_slots_count }}</strong>
                </div>
                <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
                  <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Llenado</span>
                  <strong style="font-family: var(--font-display); font-size: 16px; font-weight: 500; color: var(--color-primary);">{{ Number(planogramSummary.fill_rate_percent || 0).toFixed(1) }} %</strong>
                </div>
                <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
                  <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Agotados</span>
                  <strong style="font-family: var(--font-display); font-size: 16px; font-weight: 500; color: var(--color-error-text);">{{ planogramSummary.stockout_slots_count }}</strong>
                </div>
                <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
                  <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Bajo umbral</span>
                  <strong style="font-family: var(--font-display); font-size: 16px; font-weight: 500; color: var(--color-warning-text);">{{ planogramSummary.low_stock_slots_count }}</strong>
                </div>
              </div>

              <p v-if="planogramSlots.length === 0" style="font-size: 13px; color: var(--color-ink-muted); margin-top: 12px;">
                Esta máquina no tiene carriles activos.
              </p>

              <ul v-else style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 8px;">
                <li
                  v-for="slot in planogramSlots"
                  :key="slot.id || slot.slot_code"
                  data-testid="restocker-planogram-slot"
                  :data-slot-code="slot.slot_code"
                  style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px;"
                >
                  <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                    <div style="min-width: 0;">
                      <strong style="display: block; font-family: var(--font-display); font-size: 13px; font-weight: 500;">{{ slot.slot_code }} · {{ slot.product_name }}</strong>
                      <span style="display: block; font-size: 11px; color: var(--color-ink-muted);">{{ slot.product_sku }}</span>
                    </div>
                    <span
                      style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive); white-space: nowrap;"
                      :style="stockStatusStyle(slot.stock_status)"
                    >{{ stockStatusLabel(slot.stock_status) }}</span>
                  </div>

                  <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px;">
                    <span style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-surface-1); color: var(--color-slate);">{{ categoryLabel(slot.product_category) }} · {{ unitTypeLabel(slot.product_unit_type) }}</span>
                    <span v-if="slot.requires_cold_chain" style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);">Frío</span>
                    <span v-if="slot.product_is_active === false" style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-error-bg); color: var(--color-error-text);">Producto dado de baja (Sustituir)</span>
                  </div>

                  <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 11px; margin-top: 8px;">
                    <span>{{ slot.current_estimated_qty }} / {{ slot.max_capacity }} uds.</span>
                    <span style="color: var(--color-ink-muted);">Umbral {{ slot.min_threshold }}</span>
                  </div>
                  <div style="height: 6px; background-color: var(--color-surface-1); border-radius: var(--radius-interactive); overflow: hidden; margin-top: 4px;">
                    <div :style="{ width: slotFillPercent(slot) + '%', height: '100%', backgroundColor: stockStatusColor(slot.stock_status) }"></div>
                  </div>

                  <div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; font-size: 11px; margin-top: 6px; color: var(--color-ink-muted);">
                    <span v-if="Number(slot.restock_needed_qty || 0) > 0">Reponer {{ slot.restock_needed_qty }} uds.</span>
                    <span v-else>Sin reposición pendiente</span>
                    <span>PVP {{ formatPrice(slot.sale_price_eur) }}</span>
                  </div>
                </li>
              </ul>
            </template>
            </div>
            <div class="vg-restock-modal-sheet__footer">
              <button type="button" class="vg-btn vg-btn-secondary w-100" @click="closePlanogram">Cerrar</button>
            </div>
          </section>
        </div>

        <!-- Modal rápido de recaudación, cambio y conserjería (T-CCV-11, D1, D3) -->
        <div
          v-if="showCashModal"
          data-testid="modal-cash-collection"
          class="vg-restock-modal-backdrop vg-restock-z-cash"
          @click.self="handleCashBackdrop"
        >
          <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restocker-cash-title">
            <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
              <div style="min-width: 0;">
                <h2 id="restocker-cash-title" style="font-family: var(--font-display); font-size: 18px; font-weight: 500; margin: 0;">
                  {{ cashContextIsVisit ? 'Recaudación integrada en la visita' : 'Recaudación / Cambio en ruta' }}
                </h2>
                <p style="font-size: 12px; color: var(--color-ink-muted); margin: 2px 0 0 0;">
                  {{ cashModalMachine?.code || 'Máquina' }} · {{ cashModalMachine?.location_name || '—' }}
                </p>
              </div>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-close-cash" @click="cancelCashModal">
                Cerrar
              </button>
            </div>
            <div class="vg-restock-modal-sheet__body">
            <div
              v-if="cashError"
              data-testid="restocker-cash-error"
              style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;"
            >
              {{ cashError }}
            </div>

            <p style="font-size: 10px; color: var(--color-ink-muted); margin: 10px 0 0 0;">
              Arqueo Ciego: declara la lectura del contador y el cambio cargado. El esperado de caja, la lectura anterior y el arqueo de cámara no se muestran al reponedor (C2, Art. V.4).
            </p>

            <label style="display: block; font-size: 11px; font-weight: 600; color: var(--color-slate); margin-top: 12px;">
              Precinto de la bolsa · obligatorio
            </label>
            <input
              v-model="cashForm.bag_seal_code"
              type="text"
              maxlength="40"
              placeholder="BAG-XXXX-0000"
              class="vg-input"
              data-testid="cash-bag-seal"
              style="margin-top: 4px; text-transform: uppercase;"
            />
            <p style="font-size: 10px; color: var(--color-ink-muted); margin: 4px 0 0 0;">
              6–40 caracteres A–Z, 0–9, guion o guion bajo, con al menos 3 dígitos. El precinto es global e irrepetible (C1).
            </p>

            <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 10px;">
              <label style="display: block; font-size: 11px; color: var(--color-slate);">
                Lectura del contador (€)
                <input
                  v-model.number="cashForm.sales_counter_reading"
                  type="number"
                  @input="cashSalesCounterTouched = true"
                  step="0.01"
                  min="0"
                  max="9999999.99"
                  class="vg-input"
                  data-testid="cash-counter-reading"
                  style="margin-top: 3px;"
                />
              </label>
              <label style="display: block; font-size: 11px; color: var(--color-slate);">
                Tubos de cambio (€)
                <input
                  v-model.number="cashForm.change_tubes_loaded_eur"
                  type="number"
                  step="0.01"
                  min="0"
                  max="500"
                  class="vg-input"
                  data-testid="cash-change-tubes"
                  style="margin-top: 3px;"
                />
              </label>
            </div>

            <label style="display: flex; align-items: flex-start; gap: 8px; font-size: 12px; margin-top: 10px;">
              <input v-model="cashForm.is_counter_reset" type="checkbox" data-testid="cash-counter-reset" style="margin-top: 2px;" />
              <span>La máquina se ha reseteado y la lectura vuelve a cero.</span>
            </label>
            <label v-if="cashForm.is_counter_reset" style="display: block; font-size: 11px; color: var(--color-slate); margin-top: 8px;">
              Justificación del reseteo · mín. 20 caracteres y 3 bloques
              <textarea
                v-model="cashForm.counter_reset_notes"
                rows="2"
                maxlength="500"
                class="vg-textarea"
                data-testid="cash-reset-notes"
                style="margin-top: 3px;"
              ></textarea>
            </label>

            <div
              v-if="cashMachineHasReception"
              style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px; margin-top: 12px;"
            >
              <strong style="display: block; font-size: 12px; color: var(--color-slate);">Entrega en conserjería · máximo 10,00 €</strong>
              <p style="font-size: 10px; color: var(--color-ink-muted); margin: 4px 0 0 0;">
                Selecciona un reintegro EN_MANO_SEDE para igualar importe y reclamante, o declara una entrega manual con el nombre del conserje.
              </p>
              <div v-if="cashPendingRefunds.length > 0" style="display: grid; gap: 6px; margin-top: 8px;">
                <button
                  v-for="refund in cashPendingRefunds"
                  :key="refund.id"
                  type="button"
                  class="vg-btn vg-btn-sm"
                  :class="Number(cashForm.linked_refund_request_id) === Number(refund.id) ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  data-testid="cash-refund-option"
                  :data-refund-id="refund.id"
                  @click="selectCashRefund(refund)"
                >
                  Reintegro #{{ refund.id }} · {{ formatPrice(refund.claimed_amount) }} · 1 toque
                </button>
              </div>
              <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 8px;">
                <label style="display: block; font-size: 11px; color: var(--color-slate);">
                  Efectivo entregado (€)
                  <input
                    v-model.number="cashForm.reception_cash_delivered_eur"
                    type="number"
                    step="0.01"
                    min="0"
                    max="10"
                    class="vg-input"
                    data-testid="cash-reception-amount"
                    style="margin-top: 3px;"
                  />
                </label>
                <label style="display: block; font-size: 11px; color: var(--color-slate);">
                  Nombre del conserje
                  <input
                    v-model="cashForm.receptionist_name"
                    type="text"
                    maxlength="120"
                    class="vg-input"
                    data-testid="cash-receptionist-name"
                    style="margin-top: 3px;"
                  />
                </label>
              </div>
              <p v-if="cashSelectedRefund" data-testid="cash-refund-locked" style="font-size: 10px; color: var(--color-success-text); margin: 6px 0 0 0;">
                Importe bloqueado al reclamado del expediente #{{ cashSelectedRefund.id }} ({{ formatPrice(cashSelectedRefund.claimed_amount) }}).
              </p>
            </div>
            <p v-else style="font-size: 11px; color: var(--color-warning-text); background-color: var(--color-warning-bg); border-radius: var(--radius-interactive); padding: 7px 8px; margin-top: 12px;">
              Esta sede no tiene conserjería física: la bolsa y el cambio se registran, pero no puede entregarse efectivo aquí (D3).
            </p>

            <label style="display: block; font-size: 11px; color: var(--color-slate); margin-top: 10px;">
              Notas de ruta · opcionales
              <textarea
                v-model="cashForm.route_notes"
                rows="2"
                maxlength="500"
                class="vg-textarea"
                data-testid="cash-route-notes"
                style="margin-top: 3px;"
              ></textarea>
            </label>

            <p style="font-size: 10px; color: var(--color-ink-muted); margin: 10px 0 0 0;">
              Sin conexión, la recaudación se guarda en una cola IndexedDB FIFO y se sincroniza al recuperar cobertura (D4, C4).
            </p>

            </div>
            <div class="vg-restock-modal-sheet__footer">
              <div style="display: flex; gap: 8px;">
                <button type="button" class="vg-btn vg-btn-lg vg-btn-secondary flex-grow-1" @click="cancelCashModal">
                  Cancelar
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-lg vg-btn-primary flex-grow-1"
                  data-testid="btn-save-cash-collection"
                  :disabled="cashSubmitting"
                  @click="saveCashFromModal"
                >
                  {{ cashSubmitting ? 'Registrando…' : (cashContextIsVisit ? 'Añadir a la visita' : 'Registrar recaudación') }}
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- Recibo opaco de conserjería: exactamente nueve campos (QA 2, Art. V.4) -->
        <div
          v-if="showCashReceiptModal"
          data-testid="cash-reception-receipt-modal"
          class="vg-restock-modal-backdrop vg-restock-z-receipt"
          @click.self="closeCashReceipt"
        >
          <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="cash-receipt-title">
            <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
              <div>
                <h2 id="cash-receipt-title" style="font-family: var(--font-display); font-size: 18px; font-weight: 500; margin: 0;">Recibo de Conserjería</h2>
                <p style="font-size: 12px; color: var(--color-ink-muted); margin: 2px 0 0 0;">
                  Entrega de efectivo en sede · sin datos de la bolsa ni PIN del reclamante.
                </p>
              </div>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-close-cash-receipt" @click="closeCashReceipt">
                Cerrar
              </button>
            </div>
            <div class="vg-restock-modal-sheet__body">
            <p v-if="cashReceiptLoading" style="font-size: 13px; color: var(--color-ink-muted); margin-top: 12px;">Cargando el recibo…</p>
            <p v-if="cashReceiptError" data-testid="restocker-cash-receipt-error" style="font-size: 12px; color: var(--color-error-text); margin-top: 12px;">{{ cashReceiptError }}</p>
            <div v-if="!cashReceiptLoading && !cashReceiptError" style="margin-top: 12px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px;">
              <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 4px 0;">
                <span style="color: var(--color-ink-muted);">Recaudación</span><strong>{{ cashReceipt.collection_code || '—' }}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 4px 0;">
                <span style="color: var(--color-ink-muted);">Fecha</span><strong>{{ formatShiftDate(cashReceipt.collected_at) }}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 4px 0;">
                <span style="color: var(--color-ink-muted);">Sede</span><strong>{{ cashReceipt.location_code }} · {{ cashReceipt.location_name }}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 4px 0;">
                <span style="color: var(--color-ink-muted);">Máquina</span><strong>{{ cashReceipt.machine_code || '—' }}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 4px 0;">
                <span style="color: var(--color-ink-muted);">Reponedor</span><strong>{{ cashReceipt.restocker_name || '—' }}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 4px 0;">
                <span style="color: var(--color-ink-muted);">Conserje</span><strong>{{ cashReceipt.receptionist_name || '—' }}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 4px 0;">
                <span style="color: var(--color-ink-muted);">Efectivo entregado</span><strong style="color: var(--color-success-text);">{{ formatPrice(cashReceipt.reception_cash_delivered_eur) }}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 4px 0;">
                <span style="color: var(--color-ink-muted);">Expediente</span><strong>#{{ cashReceipt.linked_refund_request_id || '—' }}</strong>
              </div>
            </div>
            </div>
            <div class="vg-restock-modal-sheet__footer">
              <button
                type="button"
                class="vg-btn vg-btn-primary vg-btn-lg w-100"
                data-testid="btn-print-cash-receipt"
                @click="printCashReceipt"
              >
                Imprimir recibo
              </button>
            </div>
          </section>
        </div>

        <!-- Asistente de visita in situ (Módulo 34, RF-02 a RF-05.1, Art. II) -->
        <div
          v-if="showVisitModal"
          data-testid="modal-restock-visit"
          class="vg-restock-modal-backdrop vg-restock-z-base"
          @click.self="handleVisitBackdrop"
        >
          <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restocker-visit-title">
            <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
              <div style="min-width: 0;">
                <h2 id="restocker-visit-title" style="font-family: var(--font-display); font-size: 18px; font-weight: 500; margin: 0;">
                  Visita in situ · {{ visitMachine?.code || 'Máquina' }}
                </h2>
                <p data-testid="visit-machine-context" style="font-size: 12px; color: var(--color-ink-muted); margin: 2px 0 0 0;">
                  {{ visitMachineContextLabel() }}
                </p>
                <span v-if="visitForm.dex_audit_id" data-testid="visit-dex-linked" style="font-size: 11px; color: var(--color-success-text);">
                  DEX #{{ visitForm.dex_audit_id }} vinculado a esta visita
                </span>
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end;">
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary vg-btn-sm"
                  data-testid="btn-open-dex-from-visit"
                  @click="openDexModal(visitMachine, { fromVisit: true })"
                >
                  Importar .dex
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-ghost vg-btn-sm"
                  data-testid="btn-close-visit"
                  @click="closeVisitAssistant"
                >
                  Cerrar
                </button>
              </div>
            </div>
            <div class="vg-restock-modal-sheet__body">

            <p v-if="visitLoading" style="font-size: 13px; color: var(--color-ink-muted); margin-top: 12px;">
              Cargando carriles y lotes de la furgoneta…
            </p>
            <div
              v-if="visitError"
              data-testid="restocker-visit-error"
              style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 12px;"
            >
              {{ visitError }}
            </div>

            <template v-if="visitPlanogram && !visitLoading">
              <!-- Control térmico y aborto automático (Art. II) -->
              <div
                style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px; margin-top: 12px;"
              >
                <label style="display: block; font-size: 11px; font-weight: 600; color: var(--color-slate);">
                  Temperatura de cabina (°C) {{ visitTemperatureRequired ? '· obligatoria' : '· opcional' }}
                </label>
                <input
                  v-model.number="visitForm.cabin_temp_celsius"
                  type="number"
                  step="0.1"
                  min="-5"
                  max="35"
                  class="vg-input"
                  data-testid="visit-cabin-temperature"
                  style="margin-top: 4px;"
                />
                <p v-if="visitThermalCeiling !== null" style="font-size: 10px; color: var(--color-ink-muted); margin: 4px 0 0 0;">
                  Techo sanitario para {{ machineTypeLabel(visitMachine?.machine_type) }}: ≤ {{ visitThermalCeiling }} °C.
                </p>
                <div
                  v-if="visitThermalBreach"
                  data-testid="visit-thermal-breach"
                  style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 8px;"
                >
                  <strong>Aborto por rotura térmica (Art. II)</strong> · La cabina supera el techo sanitario. La carga y la retirada quedan bloqueadas. Precinta la máquina, fotografía la evidencia y justifica el aborto.
                </div>
              </div>

              <template v-if="visitIsThermalAbort">
                <label style="display: flex; align-items: flex-start; gap: 8px; font-size: 12px; margin-top: 12px;">
                  <input v-model="visitForm.precautionary_seal_applied" type="checkbox" data-testid="visit-precautionary-seal" style="margin-top: 2px;" />
                  <span>Precinto de seguridad aplicado en la máquina (obligatorio en aborto térmico).</span>
                </label>
              </template>

              <!-- Carriles y movimientos FEFO (RF-03, RF-03.1, RF-05) -->
              <template v-else>
                <div data-testid="visit-slot-filters" style="display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 0 0;">
                  <button type="button" class="vg-btn vg-btn-sm" :class="visitSlotFilter === 'all' ? 'vg-btn-primary' : 'vg-btn-secondary'" data-testid="btn-visit-filter-all" @click="setVisitSlotFilter('all')">Todos</button>
                  <button v-if="visitSlotAlertsCount > 0" type="button" class="vg-btn vg-btn-sm" :class="visitSlotFilter === 'alerts' ? 'vg-btn-primary' : 'vg-btn-secondary'" data-testid="btn-visit-filter-alerts" @click="setVisitSlotFilter('alerts')">Con alerta / vacíos ({{ visitSlotAlertsCount }})</button>
                </div>
                <div v-if="visitForm.items.length > 0 && visitVisibleItems.length === 0" data-testid="visit-slot-filter-empty" class="vg-empty-state" style="margin-top: 12px;">
                  <p class="vg-empty-state__text" style="font-size: 12px; margin: 0 0 8px 0;">No hay carriles con alerta o vacíos.</p>
                  <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" data-testid="btn-visit-filter-all-empty" @click="setVisitSlotFilter('all')">Ver todos los carriles</button>
                </div>
                <p v-if="visitForm.items.length === 0" style="font-size: 13px; color: var(--color-ink-muted); margin-top: 12px;">
                  Esta máquina no tiene carriles activos para reponer.
                </p>
                <ul v-else-if="visitVisibleItems.length > 0" style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 8px;">
                  <li
                    v-for="item in visitVisibleItems"
                    :key="item.slot_code"
                    data-testid="visit-slot"
                    :data-slot-code="item.slot_code"
                    style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px;"
                  >
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                      <div style="min-width: 0;">
                        <strong style="display: block; font-size: 12px; font-family: var(--font-display); font-weight: 500;">{{ item.slot_code }} · {{ item.product_name }}</strong>
                        <span style="display: block; font-size: 11px; color: var(--color-ink-muted);">
                          {{ item.qty_before }} / {{ item.max_capacity }} uds. · lote {{ item.current_batch_code || '—' }}
                          <template v-if="item.current_expiration_date"> · cad. {{ formatShiftDate(item.current_expiration_date) }}</template>
                        </span>
                      </div>
                      <span
                        v-if="item.slot_expiry_status !== 'OK'"
                        data-testid="visit-slot-fefo-badge"
                        :style="expiryStatusStyle(item.slot_expiry_status)"
                        style="font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-interactive); white-space: nowrap;"
                      >{{ expiryStatusLabel(item.slot_expiry_status) }}</span>
                    </div>

                    <div
                      v-if="visitItemMustWithdrawBeforeLoading(item)"
                      data-testid="visit-fefo-warning"
                      style="font-size: 11px; color: var(--color-warning-text); background-color: var(--color-warning-bg); border-radius: var(--radius-interactive); padding: 7px 8px; margin-top: 7px;"
                    >
                      <span style="display: block;">FEFO: retira todo el remanente de este carril antes de cargar el lote nuevo.</span>
                      <button
                        type="button"
                        class="vg-btn vg-btn-secondary vg-btn-sm mt-1"
                        data-testid="btn-withdraw-fefo"
                        @click="withdrawVisitRemainder(item)"
                      >
                        Retirar remanente {{ item.slot_expiry_status === 'EXPIRED' ? 'caducado' : 'próximo a caducar' }} ({{ item.qty_before }} uds.)
                      </button>
                    </div>

                    <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-top: 8px;">
                      <label style="display: block; font-size: 10px; color: var(--color-ink-muted);">
                        Retirar caducado
                        <input v-model.number="item.qty_withdrawn_expired" type="number" min="0" max="9999" class="vg-input" data-testid="visit-withdraw-expired" style="margin-top: 3px;" />
                      </label>
                      <label style="display: block; font-size: 10px; color: var(--color-ink-muted);">
                        Retirar dañado
                        <input v-model.number="item.qty_withdrawn_damaged" type="number" min="0" max="9999" class="vg-input" data-testid="visit-withdraw-damaged" style="margin-top: 3px;" />
                      </label>
                      <label style="display: block; font-size: 10px; color: var(--color-ink-muted);">
                        Cargar
                        <input
                          v-model.number="item.qty_added"
                          type="number"
                          min="0"
                          :max="visitItemMaxAddable(item)"
                          :disabled="visitItemMustWithdrawBeforeLoading(item)"
                          class="vg-input"
                          data-testid="visit-add-qty"
                          style="margin-top: 3px;"
                        />
                      </label>
                    </div>

                    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px;">
                      <select
                        v-model="item.loaded_batch_code"
                        class="vg-select"
                        data-testid="visit-batch-select"
                        style="flex: 1 1 180px; min-width: 0;"
                      >
                        <option value="">Selecciona lote FEFO</option>
                        <option v-for="batch in item.available_van_batches" :key="batch.batch_code" :value="batch.batch_code">
                          {{ visitBatchLabel(batch) }}
                        </option>
                      </select>
                      <button
                        type="button"
                        class="vg-btn vg-btn-secondary vg-btn-sm"
                        data-testid="btn-fill-slot"
                        :disabled="visitInputsLocked || visitItemMustWithdrawBeforeLoading(item) || visitItemMaxAddable(item) <= 0"
                        @click="fillVisitItem(item)"
                      >
                        Llenar al máximo ({{ visitItemMaxAddable(item) }})
                      </button>
                    </div>

                    <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--color-ink-muted); margin-top: 6px;">
                      <span>Quedarán {{ visitItemQtyAfter(item) }} uds.</span>
                      <span v-if="visitItemWithdrawn(item) > 0" style="color: var(--color-warning-text);">Retiradas {{ visitItemWithdrawn(item) }} uds.</span>
                    </div>
                  </li>
                </ul>

                <!-- Checklist adaptativo (RF-02, Art. II) -->
                <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px; margin-top: 12px;">
                  <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                    <strong style="font-size: 12px; color: var(--color-slate);">Checklist de higiene</strong>
                    <button type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-complete-hygiene" @click="markHygieneComplete">
                      Marcar completo
                    </button>
                  </div>
                  <label
                    v-for="entry in visitHygieneItems"
                    v-show="entry.required"
                    :key="entry.key"
                    style="display: flex; align-items: flex-start; gap: 8px; font-size: 12px; margin-top: 8px;"
                  >
                    <input v-model="visitForm.hygiene_checklist[entry.key]" type="checkbox" :data-testid="'visit-hygiene-' + entry.key" style="margin-top: 2px;" />
                    <span>{{ entry.label }}</span>
                  </label>
                  <p v-if="visitHygieneMissing.length > 0" style="font-size: 10px; color: var(--color-warning-text); margin: 7px 0 0 0;">
                    Faltan {{ visitHygieneMissing.length }} comprobaciones obligatorias.
                  </p>
                </div>

                <!-- Recaudación integrada opcional, jamás en aborto térmico (T-CCV-11, D1, Art. II.2) -->
                <div
                  v-if="!visitIsThermalAbort"
                  data-testid="visit-cash-block"
                  style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px; margin-top: 12px;"
                >
                  <label style="display: flex; align-items: flex-start; gap: 8px; font-size: 12px;">
                    <input
                      v-model="visitCashEnabled"
                      type="checkbox"
                      data-testid="visit-cash-enabled"
                      style="margin-top: 2px;"
                      @change="onVisitCashToggle"
                    />
                    <span>Recaudar Hucha / Cargar Cambio / Conserjería (opcional)</span>
                  </label>
                  <p style="font-size: 10px; color: var(--color-ink-muted); margin: 5px 0 0 0;">
                    Se registrará de forma atómica dentro de esta visita. El esperado de caja y el arqueo de la cámara quedan ocultos.
                  </p>
                  <div
                    v-if="visitCashConfigured"
                    data-testid="visit-cash-summary"
                    style="font-size: 11px; background-color: var(--color-surface-1); border-radius: var(--radius-interactive); padding: 8px; margin-top: 8px;"
                  >
                    <strong style="display: block;">Precinto {{ visitCashForm.bag_seal_code }}</strong>
                    <span>Cambio {{ formatPrice(visitCashForm.change_tubes_loaded_eur) }} · Contador {{ formatPrice(visitCashForm.sales_counter_reading) }}</span>
                    <span v-if="Number(visitCashForm.reception_cash_delivered_eur || 0) > 0" style="display: block; color: var(--color-success-text); margin-top: 2px;">
                      Conserjería {{ formatPrice(visitCashForm.reception_cash_delivered_eur) }} · {{ visitCashForm.receptionist_name }}
                    </span>
                    <button
                      type="button"
                      class="vg-btn vg-btn-ghost vg-btn-sm mt-1"
                      data-testid="btn-edit-visit-cash"
                      @click="openCashCollection(visitMachine, 'VISIT')"
                    >
                      Editar recaudación
                    </button>
                  </div>
                  <button
                    v-else-if="visitCashEnabled"
                    type="button"
                    class="vg-btn vg-btn-secondary vg-btn-sm mt-2"
                    data-testid="btn-configure-visit-cash"
                    @click="openCashCollection(visitMachine, 'VISIT')"
                  >
                    Configurar recaudación
                  </button>
                </div>
              </template>

              <!-- Evidencia común: foto y notas (Art. II, Art. V.5) -->
              <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px; margin-top: 12px;">
                <strong style="display: block; font-size: 12px; color: var(--color-slate);">Evidencia de la visita</strong>
                <p style="font-size: 10px; color: var(--color-ink-muted); margin: 4px 0 0 0;">
                  JPG, PNG o WebP · máximo 5 MB. Obligatoria en aborto térmico o si retiras existencias.
                </p>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  class="vg-input"
                  data-testid="visit-photo-input"
                  style="display: block; margin-top: 7px;"
                  @change="handleVisitPhoto"
                />
                <div v-if="visitPhotoPreviewUrl" style="margin-top: 7px;">
                  <img :src="visitPhotoPreviewUrl" alt="Evidencia de la visita" style="max-width: 100%; max-height: 150px; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline);" />
                  <button type="button" class="vg-btn vg-btn-ghost vg-btn-sm ms-1" data-testid="btn-clear-visit-photo" @click="clearVisitPhoto">
                    Quitar foto
                  </button>
                </div>
                <label style="display: block; font-size: 11px; font-weight: 600; color: var(--color-slate); margin-top: 9px;">
                  Notas internas {{ visitNeedsEvidence ? '· obligatorias (≥ 20 caracteres)' : '· opcionales' }}
                </label>
                <textarea
                  v-model="visitForm.internal_notes"
                  rows="3"
                  maxlength="500"
                  class="vg-textarea"
                  data-testid="visit-notes"
                  style="margin-top: 4px;"
                ></textarea>
                <div style="font-size: 10px; color: var(--color-ink-muted); margin-top: 3px;">
                  {{ realLength(visitForm.internal_notes) }} caracteres reales.
                </div>
              </div>

              <button
                type="button"
                class="vg-btn vg-btn-secondary w-100 mt-3"
                data-testid="btn-escalate-from-visit"
                :data-machine-id="visitMachine?.id"
                @click="openEscalate(visitMachine, visitMachine?.active_l1_incident || null)"
              >
                Escalar Avería al SAT
              </button>
            </template>
            </div>
            <div class="vg-restock-modal-sheet__footer">
              <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 10px;">
                <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 6px 8px;">
                  <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Cargadas</span>
                  <strong class="vg-num" style="font-family: var(--font-display); font-size: 15px; color: var(--color-success-text);">{{ visitTotalAdded }} uds.</strong>
                </div>
                <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 6px 8px;">
                  <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Retiradas</span>
                  <strong class="vg-num" style="font-family: var(--font-display); font-size: 15px; color: var(--color-warning-text);">{{ visitTotalWithdrawn }} uds.</strong>
                </div>
              </div>
              <div style="display: flex; gap: 8px;">
                <button type="button" class="vg-btn vg-btn-lg vg-btn-secondary flex-grow-1" @click="closeVisitAssistant">
                  Cancelar
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-lg vg-btn-primary flex-grow-1"
                  data-testid="btn-submit-visit"
                  :disabled="visitSubmitting"
                  @click="submitVisit"
                >
                  {{ visitSubmitting ? 'Registrando…' : (visitIsThermalAbort ? 'Abortar visita y precintar' : 'Registrar visita') }}
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- Modal de liquidación al cierre (Módulo 33, D3, QA 4, Art. V.1) -->
        <div
          v-if="showReconcileLoadingModal"
          data-testid="modal-reconcile-loading"
          class="vg-restock-modal-backdrop vg-restock-z-base"
          @click.self="handleReconcileBackdrop"
        >
          <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restocker-reconcile-title">
            <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
              <div>
                <h2 id="restocker-reconcile-title" style="font-family: var(--font-display); font-size: 18px; font-weight: 500; margin: 0;">Liquidar cierre de furgoneta</h2>
                <p style="font-size: 12px; color: var(--color-ink-muted); margin: 2px 0 0 0;">
                  {{ activeLoadingOrderData?.order_code || 'Orden en ruta' }} · declara el cuadre por lote.
                </p>
              </div>
              <button
                type="button"
                class="vg-btn vg-btn-ghost vg-btn-sm"
                data-testid="btn-close-reconcile-loading"
                @click="closeReconcileLoadingModal"
              >
                Cerrar
              </button>
            </div>
            <div class="vg-restock-modal-sheet__body">
            <div
              v-if="reconcileLoadingError"
              data-testid="restocker-reconcile-error"
              style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 12px;"
            >
              {{ reconcileLoadingError }}
            </div>

            <p style="font-size: 11px; color: var(--color-ink-muted); margin: 10px 0 0 0;">
              Retorno esperado = saldo del lote − abastecidas − mermas. Si el conteo físico no coincide, explica el descuadre.
            </p>
            <p
              data-testid="restocker-c4-prefill"
              style="font-size: 11px; color: var(--color-info-text); background-color: var(--color-info-bg); border-radius: var(--radius-interactive); padding: 7px 9px; margin: 8px 0 0 0;"
            >
              Abastecidas y mermas vienen precargadas desde tus visitas in situ (C4), sin costes.
            </p>

            <ul style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 10px;">
              <li
                v-for="item in reconcileLoadingForm.items"
                :key="item.product_id"
                data-testid="restocker-reconcile-line"
                style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px;"
              >
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                  <div style="min-width: 0;">
                    <strong class="vg-num" style="display: block; font-size: 12px; font-family: var(--font-display); font-weight: 500;">{{ item.product_sku }}</strong>
                    <span style="display: block; font-size: 11px; color: var(--color-ink-muted);">{{ item.product_name }} · Lote {{ item.batch_code }}</span>
                  </div>
                  <span style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-surface-1); color: var(--color-slate); white-space: nowrap;">
                    Saldo {{ item.van_stock_before_reconcile }}
                  </span>
                </div>

                <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 9px;">
                  <label style="display: block; font-size: 10px; color: var(--color-ink-muted);">
                    Abastecidas
                    <input v-model.number="item.restocked_in_machines_qty" type="number" min="0" max="99999" class="vg-input" data-testid="reconcile-restocked" style="margin-top: 3px;" />
                  </label>
                  <label style="display: block; font-size: 10px; color: var(--color-ink-muted);">
                    Mermas
                    <input v-model.number="item.withdrawn_spoilage_qty" type="number" min="0" max="99999" class="vg-input" data-testid="reconcile-spoilage" style="margin-top: 3px;" />
                  </label>
                  <label style="display: block; font-size: 10px; color: var(--color-ink-muted);">
                    Retorno contado
                    <input v-model.number="item.counted_return_qty" type="number" min="0" max="99999" class="vg-input" data-testid="reconcile-counted" style="margin-top: 3px;" />
                  </label>
                </div>

                <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 11px; margin-top: 8px;">
                  <span style="color: var(--color-ink-muted);">Esperado: {{ reconcileLoadingExpected(item) }} uds.</span>
                  <strong :style="{ color: reconcileLoadingDiscrepancy(item) === 0 ? 'var(--color-success-text)' : 'var(--color-error-text)' }">
                    Descuadre: {{ reconcileLoadingDiscrepancy(item) }}
                  </strong>
                </div>
              </li>
            </ul>

            <label style="display: block; font-size: 11px; font-weight: 600; color: var(--color-slate); margin-top: 12px;">
              Justificación del descuadre {{ reconcileLoadingHasDiscrepancy ? '(obligatoria, ≥ 20 caracteres)' : '(opcional)' }}
            </label>
            <textarea
              v-model="reconcileLoadingForm.notes"
              rows="3"
              maxlength="500"
              class="vg-textarea"
              data-testid="reconcile-loading-notes"
              style="margin-top: 4px;"
            ></textarea>
            <div style="font-size: 10px; color: var(--color-ink-muted); margin-top: 3px;">
              {{ realLength(reconcileLoadingForm.notes) }} caracteres reales.
            </div>

            </div>
            <div class="vg-restock-modal-sheet__footer">
              <div style="display: flex; gap: 8px;">
                <button
                  type="button"
                  class="vg-btn vg-btn-lg vg-btn-secondary flex-grow-1"
                  @click="closeReconcileLoadingModal"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-lg vg-btn-primary flex-grow-1"
                  data-testid="btn-submit-reconcile-loading"
                  :disabled="isReconcilingLoading"
                  @click="submitLoadingReconciliation"
                >
                  {{ isReconcilingLoading ? 'Liquidando…' : 'Liquidar cierre' }}
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- Modal de solo lectura «Mis Horas» (RF-04.3, Art. V.4) -->
        <div
          v-if="showMyHoursModal"
          data-testid="modal-my-hours"
          class="vg-restock-modal-backdrop vg-restock-z-base"
          @click.self="closeMyHours"
        >
          <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restocker-my-hours-title">
            <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
              <div>
                <h2 id="restocker-my-hours-title" style="font-family: var(--font-display); font-size: 18px; margin: 0;">Mis Horas</h2>
                <p style="font-size: 12px; color: var(--color-ink-muted); margin: 2px 0 0 0;">{{ myHoursMonthLabel }}</p>
              </div>
              <button
                type="button"
                class="vg-btn vg-btn-ghost vg-btn-sm"
                data-testid="btn-close-my-hours"
                @click="closeMyHours"
              >
                Cerrar
              </button>
            </div>
            <div class="vg-restock-modal-sheet__body">
            <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 12px;">
              <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
                <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Brutas</span>
                <strong style="font-family: var(--font-display); font-size: 15px;">{{ myHoursSummary.gross_formatted || '00h 00m' }}</strong>
              </div>
              <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
                <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Comida</span>
                <strong style="font-family: var(--font-display); font-size: 15px;">{{ myHoursSummary.meal_break_formatted || '00h 00m' }}</strong>
              </div>
              <div style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px;">
                <span style="display: block; font-size: 10px; color: var(--color-ink-muted); text-transform: uppercase;">Efectivas</span>
                <strong style="font-family: var(--font-display); font-size: 15px; color: var(--color-primary);">{{ myHoursSummary.effective_formatted || '00h 00m' }}</strong>
              </div>
            </div>

            <p v-if="myHoursLoading" style="font-size: 13px; color: var(--color-ink-muted); margin-top: 12px;">Cargando tus horas…</p>
            <p v-else-if="myHoursError" style="font-size: 13px; color: var(--color-urgency-critical); margin-top: 12px;">{{ myHoursError }}</p>
            <p v-else-if="myHoursIsEmpty" style="font-size: 13px; color: var(--color-ink-muted); margin-top: 12px;">
              Todavía no hay sesiones cerradas este mes.
            </p>

            <ul v-else style="margin: 12px 0 0 0; padding: 0; list-style: none; display: grid; gap: 8px;">
              <li
                v-for="session in myHoursSessions"
                :key="session.id"
                style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px 10px;"
              >
                <div style="display: flex; justify-content: space-between; gap: 8px; font-size: 12px;">
                  <strong>{{ formatShiftDate(session.shift_date) }}</strong>
                  <span style="font-family: var(--font-display);">{{ session.effective_formatted }}</span>
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px;">
                  <span v-if="session.is_force_closed" style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background: var(--color-warning-bg); color: var(--color-warning);">Cierre forzado</span>
                  <span v-if="session.is_adjusted" style="font-size: 10px; padding: 2px 6px; border-radius: var(--radius-interactive); background: var(--color-info-bg); color: var(--color-info);">Ajustado por Coordinación</span>
                  <span v-if="hasShiftOriginalMarks(session)" style="font-size: 10px; color: var(--color-ink-muted);">Marcas originales del primer fichaje</span>
                </div>
              </li>
            </ul>
            </div>
            <div class="vg-restock-modal-sheet__footer">
              <button type="button" class="vg-btn vg-btn-secondary w-100" @click="closeMyHours">Cerrar</button>
            </div>
          </section>
        </div>
      </template>

      <!-- MODAL L1: resolución in situ con taxonomía y textos mínimos (RF-03.2) -->
      <div
        v-if="showL1ResolveModal"
        data-testid="restocker-l1-resolve-modal"
        class="vg-restock-modal-backdrop vg-restock-z-base"
        @click.self="handleL1ResolveBackdrop"
      >
        <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restocker-l1-resolve-title">
          <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div style="min-width: 0;">
              <h2 id="restocker-l1-resolve-title" style="font-family: var(--font-display); font-size: 17px; margin: 0 0 4px 0;">Resolver Nivel 1</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">#{{ l1ResolveIncident?.ticket_code }} · Diagnóstico y acción de al menos 20 caracteres.</p>
            </div>
            <button type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-close-l1-resolve" :disabled="isResolvingL1" @click="closeL1ResolveModal">Cerrar</button>
          </div>
          <div class="vg-restock-modal-sheet__body">
            <label style="display: block; font-size: 12px; font-weight: 600; margin-bottom: 4px;">Causa raíz</label>
            <select v-model="l1ResolveForm.root_cause_id" class="vg-select" data-testid="l1-root-cause" @change="onL1RootCauseChange">
              <option v-for="cause in l1ResolveCauseOptions" :key="cause.id" :value="cause.id">{{ cause.name }}</option>
            </select>
            <p v-if="l1ResolveCauseOptions.length === 0" role="alert" style="font-size: 12px; color: var(--color-error-text); margin: 6px 0 0 0;">
              No hay causas raíz activas compatibles con esta categoría.
            </p>
            <label style="display: block; font-size: 12px; font-weight: 600; margin: 10px 0 4px 0;">Solución estandarizada</label>
            <select v-model="l1ResolveForm.standard_solution_id" class="vg-select" data-testid="l1-standard-solution">
              <option v-for="solution in l1ResolveSolutions" :key="solution.id" :value="solution.id">{{ solution.name }}</option>
            </select>
            <label style="display: block; font-size: 12px; font-weight: 600; margin: 10px 0 4px 0;">Diagnóstico ({{ charCount(l1ResolveForm.diagnosis) }}/20)</label>
            <textarea v-model="l1ResolveForm.diagnosis" class="vg-textarea" rows="3" data-testid="l1-diagnosis" placeholder="Qué has encontrado al abrir la máquina…"></textarea>
            <label style="display: block; font-size: 12px; font-weight: 600; margin: 10px 0 4px 0;">Acción ejecutada ({{ charCount(l1ResolveForm.action) }}/20)</label>
            <textarea v-model="l1ResolveForm.action" class="vg-textarea" rows="3" data-testid="l1-action" placeholder="Qué has reparado o repuesto in situ…"></textarea>
            <p v-if="l1ResolveError" role="alert" style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); padding: 8px; border-radius: var(--radius-interactive); margin-top: 10px;">{{ l1ResolveError }}</p>
          </div>
          <div class="vg-restock-modal-sheet__footer">
            <div style="display: flex; gap: 8px;">
              <button type="button" class="vg-btn vg-btn-secondary flex-grow-1" :disabled="isResolvingL1" @click="closeL1ResolveModal">Cancelar</button>
              <button type="button" class="vg-btn vg-btn-primary flex-grow-1" data-testid="btn-submit-l1-resolution" :disabled="isResolvingL1 || l1ResolveCauseOptions.length === 0" @click="submitL1Resolution">Confirmar resolución</button>
            </div>
          </div>
        </section>
      </div>

      <!-- MODAL ESCALADO: nota interna y foto obligatorias (RF-04.1, Art. V.1/V.5) -->
      <div
        v-if="showEscalateModal"
        data-testid="restocker-escalate-modal"
        class="vg-restock-modal-backdrop vg-restock-z-escalate"
        @click.self="handleEscalateBackdrop"
      >
        <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restocker-escalate-title">
          <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div style="min-width: 0;">
              <h2 id="restocker-escalate-title" style="font-family: var(--font-display); font-size: 17px; margin: 0 0 4px 0;">Escalar Avería al SAT</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">{{ escalateMachine?.code || 'Máquina' }} · La nota y la foto viajan al SAT como nota interna.</p>
            </div>
            <button type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-close-escalate" :disabled="isEscalating" @click="closeEscalateModal">Cerrar</button>
          </div>
          <div class="vg-restock-modal-sheet__body">
            <label style="display: block; font-size: 12px; font-weight: 600; margin-bottom: 4px;">Categoría técnica</label>
            <select v-model="escalateForm.category" class="vg-select" data-testid="escalate-category">
              <option value="ELECTRICAL_OFF">Máquina apagada / Sin corriente</option>
              <option value="TEMPERATURE_COLD">Temperatura / Pérdida de frío</option>
              <option value="PAYMENT_SYSTEM">Sistema de pago / Monedero</option>
              <option value="PRODUCT_JAM">Atasco de producto en espiral</option>
              <option value="OTHER">Otras averías</option>
            </select>
            <label style="display: block; font-size: 12px; font-weight: 600; margin: 10px 0 4px 0;">Nota Interna de Taller ({{ charCount(escalateForm.workshop_internal_note) }}/20)</label>
            <textarea v-model="escalateForm.workshop_internal_note" class="vg-textarea" rows="3" data-testid="escalate-internal-note" placeholder="Describe el fallo electromecánico observado…"></textarea>
            <label style="display: block; font-size: 12px; font-weight: 600; margin: 10px 0 4px 0;">Fotografía de evidencia (máx. 5 MB)</label>
            <input type="file" accept="image/jpeg,image/png,image/webp" class="vg-input" data-testid="escalate-photo" @change="onEscalatePhotoChange" />
            <p v-if="escalatePhotoName" style="font-size: 11px; color: var(--color-ink-muted); margin: 4px 0 0 0;">{{ escalatePhotoName }}</p>
            <p v-if="escalateError" role="alert" style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); padding: 8px; border-radius: var(--radius-interactive); margin-top: 10px;">{{ escalateError }}</p>
          </div>
          <div class="vg-restock-modal-sheet__footer">
            <div style="display: flex; gap: 8px;">
              <button type="button" class="vg-btn vg-btn-secondary flex-grow-1" :disabled="isEscalating" @click="closeEscalateModal">Cancelar</button>
              <button type="button" class="vg-btn vg-btn-primary flex-grow-1" data-testid="btn-submit-escalation" :disabled="isEscalating" @click="submitEscalation">Escalar al SAT</button>
            </div>
          </div>
        </section>
      </div>

      <!-- MODAL OMISIÓN: motivo real de 20..500 caracteres y cola offline (M37, RF-05.1) -->
      <div
        v-if="showSkipRouteModal"
        data-testid="restocker-route-skip-modal"
        class="vg-restock-modal-backdrop vg-restock-z-base"
        @click.self="handleSkipRouteBackdrop"
      >
        <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="route-skip-modal-title" tabindex="-1">
          <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div style="min-width: 0;">
              <h2 id="route-skip-modal-title" style="font-family: var(--font-display); font-size: 17px; margin: 0 0 4px 0;">Omitir parada hoy</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
                {{ skipRouteMachine?.machine_code || 'Máquina' }} · {{ skipRouteStop?.location_name || 'Sede' }}
              </p>
            </div>
            <button ref="skipRouteCloseButton" type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-close-route-skip" :disabled="isSkippingRoute" @click="closeSkipRouteModal">Cerrar</button>
          </div>
          <div class="vg-restock-modal-sheet__body">
          <div
            v-if="skipRouteFefoWarning"
            role="alert"
            data-testid="route-skip-fefo-warning"
            style="margin-top: 14px; padding: 10px 12px; background-color: var(--color-error-bg); color: var(--color-error-text); border-left: 4px solid var(--color-error-text); border-radius: var(--radius-interactive);"
          >
            <strong style="display: block; font-size: 12px;">{{ skipRouteFefoWarning.title }}</strong>
            <span style="display: block; font-size: 12px; margin-top: 2px;">{{ skipRouteFefoWarning.message }}</span>
            <span v-if="skipRouteFefoWarning.earliest_fefo_expiration_date" style="display: block; font-size: 11px; margin-top: 4px;">
              Caducidad: {{ routeFormatDate(skipRouteFefoWarning.earliest_fefo_expiration_date) }}
            </span>
            <span v-if="skipRouteFefoWarning.machine_codes.length" style="display: block; font-size: 11px; margin-top: 2px;">
              Máquinas afectadas: {{ skipRouteFefoWarning.machine_codes_label }}
            </span>
          </div>

          <label style="display: block; font-size: 12px; font-weight: 600; margin: 14px 0 4px 0;">Causa de la omisión</label>
          <select v-model="skipRouteForm.skip_reason_code" class="vg-select" data-testid="route-skip-reason-code">
            <option v-for="option in skipReasonOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>

          <label style="display: block; font-size: 12px; font-weight: 600; margin: 12px 0 4px 0;">
            Motivo operativo ({{ realLength(skipRouteForm.reason_text) }}/500 · {{ routeReasonBlockCount() }} bloques)
          </label>
          <textarea
            v-model="skipRouteForm.reason_text"
            class="vg-textarea"
            rows="4"
            maxlength="500"
            data-testid="route-skip-reason"
            placeholder="Explica qué impide reponer hoy: acceso, cierre, festivo o capacidad de flota…"
          ></textarea>
          <p style="font-size: 11px; color: var(--color-ink-muted); margin: 4px 0 0 0;">
            Mínimo 20 caracteres reales y 3 bloques de texto. La omisión queda auditada y no cuenta como visita completada.
          </p>

          <p v-if="skipRouteError" role="alert" data-testid="route-skip-error" style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); padding: 8px; border-radius: var(--radius-interactive); margin-top: 10px;">{{ skipRouteError }}</p>
          <p v-if="skipRouteSuccess" data-testid="route-skip-success" style="font-size: 12px; color: var(--color-success-text); background-color: var(--color-success-bg); padding: 8px; border-radius: var(--radius-interactive); margin-top: 10px;">{{ skipRouteSuccess }}</p>

          </div>
          <div class="vg-restock-modal-sheet__footer">
            <div style="display: flex; gap: 8px;">
              <button type="button" class="vg-btn vg-btn-secondary flex-grow-1" :disabled="isSkippingRoute" @click="closeSkipRouteModal">Cancelar</button>
              <button type="button" class="vg-btn vg-btn-primary flex-grow-1" data-testid="btn-confirm-route-skip" :disabled="isSkippingRoute" @click="submitSkipRoute">
                {{ isSkippingRoute ? 'Guardando…' : 'Confirmar omisión' }}
              </button>
            </div>
          </div>
        </section>
      </div>

      <!-- MODAL AUDITORÍA EVA-DTS: prefill M35, historial en unidades y escalado M36 (Módulo 39, T-DEX-12) -->
      <div
        v-if="showDexModal"
        data-testid="restocker-dex-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="restocker-dex-title"
        tabindex="-1"
        ref="dexDialog"
        class="vg-restock-modal-backdrop vg-restock-z-dex"
        @click.self="handleDexBackdrop"
      >
        <section class="vg-restock-modal-sheet">
          <div class="vg-restock-modal-sheet__header" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div>
              <h2 id="restocker-dex-title" style="font-family: var(--font-display); font-size: 17px; margin: 0 0 4px 0;">Auditoría EVA-DTS</h2>
              <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
                {{ dexMachine?.code || dexMachine?.machine_code || 'Máquina' }} · volcado .dex
              </p>
            </div>
            <button ref="dexCloseButton" type="button" class="vg-btn vg-btn-ghost vg-btn-sm" data-testid="btn-close-dex" @click="closeDexModal">Cerrar</button>
          </div>
          <div class="vg-restock-modal-sheet__body">
          <p v-if="dexError" role="alert" data-testid="restocker-dex-error" style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;">{{ dexError }}</p>
          <p v-if="dexSuccess" data-testid="restocker-dex-success" style="font-size: 12px; color: var(--color-success-text); background-color: var(--color-success-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;">{{ dexSuccess }}</p>

          <label style="display: block; font-size: 12px; font-weight: 600; margin: 14px 0 4px 0;">Volcado EVA-DTS (.dex, máx. 1 MB)</label>
          <div class="vg-file-field">
            <input
              id="restocker-dex-file-input"
              type="file"
              accept=".dex,text/plain"
              class="visually-hidden"
              data-testid="restocker-dex-file"
              aria-label="Volcado EVA-DTS (.dex, máx. 1 MB)"
              @change="handleDexFile"
            />
            <label
              for="restocker-dex-file-input"
              class="vg-btn vg-btn-secondary vg-file-trigger"
              data-testid="restocker-dex-file-trigger"
              style="display: inline-flex; cursor: pointer;"
            >Seleccionar archivo .dex</label>
          </div>
          <p style="font-size: 11px; color: var(--color-ink-muted); margin: 4px 0 0 0;">{{ dexFileName || 'Ningún archivo seleccionado' }}</p>

          <div v-if="dexPreview" data-testid="restocker-dex-preview" style="margin-top: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 9px 10px; font-size: 12px;">
            <div style="display: flex; justify-content: space-between; gap: 8px;">
              <span>Unidades vendidas (VA1)</span>
              <strong>{{ dexPreview.va1_total_vend_units ?? '—' }}</strong>
            </div>
            <div style="display: flex; justify-content: space-between; gap: 8px; margin-top: 4px;">
              <span>Pre-relleno M35 (VA1)</span>
              <strong data-testid="restocker-dex-prefill">{{ dexPreview.va1_total_sales_eur !== null && dexPreview.va1_total_sales_eur !== undefined ? formatPrice(dexPreview.va1_total_sales_eur) : '—' }}</strong>
            </div>
            <div style="display: flex; justify-content: space-between; gap: 8px; margin-top: 4px;">
              <span>Eventos EA1/EA2</span>
              <strong>{{ dexPreview.events?.length || 0 }}</strong>
            </div>
            <p style="font-size: 10px; color: var(--color-ink-muted); margin: 5px 0 0 0;">Solo unidades y pre-relleno; nunca CA3 ni importes por carril (Art. V.4).</p>
          </div>

          <div v-if="dexThermalAudit" data-testid="restocker-dex-thermal-banner" style="margin-top: 10px; border-left: 3px solid var(--color-error-text); background-color: var(--color-error-bg); color: var(--color-error-text); border-radius: var(--radius-interactive); padding: 9px 10px; font-size: 12px;">
            <strong style="display: block;">Alerta térmica · {{ dexThermalAudit.audit_code || 'DEX' }}</strong>
            <span>El volcado registra una rotura de frío. Escala al SAT con la nota interna y los códigos detectados.</span>
            <div style="margin-top: 7px;">
              <button type="button" class="vg-btn vg-btn-primary vg-btn-sm" data-testid="restocker-dex-escalate" @click="openDexEscalation(dexThermalAudit)">Escalar al SAT en un toque</button>
            </div>
          </div>

          <div style="margin-top: 16px;">
            <h3 style="font-family: var(--font-display); font-size: 13px; margin: 0 0 6px 0;">Historial de auditorías</h3>
            <p v-if="dexLoading" style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">Cargando historial…</p>
            <p v-else-if="dexHistory.length === 0" data-testid="restocker-dex-history-empty" style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">Sin auditorías .dex registradas en esta máquina.</p>
            <ul v-else data-testid="restocker-dex-history" style="list-style: none; padding: 0; margin: 0; display: grid; gap: 6px;">
              <li v-for="audit in dexHistory" :key="audit.id" style="border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 7px 8px; font-size: 12px;">
                <div style="display: flex; justify-content: space-between; gap: 6px;">
                  <strong>{{ audit.audit_code || ('DEX #' + audit.id) }}</strong>
                  <span style="color: var(--color-ink-muted);">{{ formatDateTime(audit.captured_at) }}</span>
                </div>
                <div style="margin-top: 3px; color: var(--color-slate);">
                  VA1 {{ dexAuditUnits(audit) }} u · Δ {{ dexAuditDeltaLabel(audit) }} · {{ audit.delta_source || '—' }}
                </div>
                <div v-if="dexAuditHasThermal(audit)" style="margin-top: 5px;">
                  <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" data-testid="restocker-dex-history-escalate" @click="openDexEscalation(audit)">Escalar alerta térmica</button>
                </div>
              </li>
            </ul>
          </div>

          <div v-if="pendingDexMutations.length" data-testid="restocker-dex-queue" style="margin-top: 14px;">
            <h3 style="font-family: var(--font-display); font-size: 13px; margin: 0 0 6px 0;">Cola offline .dex</h3>
            <div v-for="item in pendingDexMutations" :key="item.client_mutation_id" style="border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 7px 8px; margin-bottom: 6px; font-size: 11px;">
              <div style="display: flex; justify-content: space-between; gap: 6px;">
                <strong>{{ item.original_filename || 'volcado.dex' }}</strong>
                <span>{{ item.status }}</span>
              </div>
              <div v-if="item.conflict_reason" style="color: var(--color-error-text); margin-top: 3px;">{{ item.conflict_reason }}</div>
              <div v-if="item.status === 'CONFLICT'" style="margin-top: 5px;">
                <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" @click="archiveDexConflict(item)">Archivar conflicto</button>
              </div>
            </div>
            <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" data-testid="btn-sync-dex" :disabled="isSyncingDex" @click="syncPendingDexAudits">{{ isSyncingDex ? 'Sincronizando…' : 'Sincronizar .dex pendientes' }}</button>
          </div>
          <p v-if="dexSyncMessage" style="font-size: 11px; color: var(--color-success-text); margin-top: 8px;">{{ dexSyncMessage }}</p>
          <p v-if="dexSyncError" style="font-size: 11px; color: var(--color-error-text); margin-top: 8px;">{{ dexSyncError }}</p>
          </div>
          <div class="vg-restock-modal-sheet__footer">
            <button type="button" class="vg-btn vg-btn-primary vg-btn-lg w-100" data-testid="btn-import-dex" :disabled="!dexFile || !dexPreview || dexSubmitting" @click="submitDexAudit">
              {{ dexSubmitting ? 'Importando…' : (navigatorOnline ? 'Importar y vincular .dex' : 'Guardar .dex sin conexión') }}
            </button>
          </div>
        </section>
      </div>

      <!-- Lectura manual del contador global (Módulo 40, RF-06, T-UWM-13) -->
      <div
        v-if="showUsageReadingModal"
        data-testid="modal-restocker-usage-reading"
        class="vg-restock-modal-backdrop vg-restock-z-base"
        @click.self="handleUsageBackdrop"
      >
        <section class="vg-restock-modal-sheet" role="dialog" aria-modal="true" aria-labelledby="restocker-usage-reading-title">
          <div class="vg-restock-modal-sheet__header" style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;">
            <div style="min-width: 0;">
              <h2 id="restocker-usage-reading-title" style="margin: 0; font-family: var(--font-display); font-size: 18px; font-weight: 500; color: var(--color-ink);">
                Contador de uso
              </h2>
              <p style="margin: 2px 0 0 0; font-size: 12px; color: var(--color-ink-muted);">
                {{ usageReadingMachine?.code || 'Máquina' }} · {{ usageReadingMachine?.model }}<template v-if="usageReadingMachine?.location_name"> · {{ usageReadingMachine.location_name }}</template>
              </p>
            </div>
            <button
              type="button"
              class="vg-btn vg-btn-ghost vg-btn-sm"
              data-testid="btn-close-usage-reading"
              @click="closeUsageReading"
            >Cerrar</button>
          </div>
          <div class="vg-restock-modal-sheet__body">
          <p style="margin: 10px 0 0 0; padding: 7px 9px; font-size: 11px; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);">
            Captura opcional del contador global en unidades, sin importes. La lectura exacta prevalece sobre la estimación de la visita.
          </p>

          <div data-testid="restocker-usage-reading-last" style="margin-top: 10px; padding: 9px 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); font-size: 12px; color: var(--color-slate);">
            <div v-if="usageReadingLoading">Consultando el último contador…</div>
            <div v-else-if="usageReadingLatest?.has_reading">
              Último contador: <strong>{{ usageReadingLatest.counter_value }} unidades</strong>
              <span v-if="usageReadingLatest.reading?.captured_at" style="color: var(--color-ink-muted);"> · {{ formatDateTime(usageReadingLatest.reading.captured_at) }}</span>
            </div>
            <div v-else>Sin lectura previa en esta máquina.</div>
          </div>

          <div style="display: flex; flex-direction: column; gap: 10px; margin-top: 12px;">
            <label style="display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 600; color: var(--color-slate);">
              Contador global (unidades)
              <input
                v-model="usageReadingForm.counter_value"
                type="number"
                inputmode="numeric"
                min="0"
                max="999999999"
                step="1"
                class="vg-input"
                data-testid="input-usage-counter"
                style="min-height: 44px;"
              />
            </label>

            <label style="display: flex; align-items: center; gap: 8px; min-height: 44px; font-size: 12px; color: var(--color-slate);">
              <input v-model="usageReadingForm.is_counter_reset" type="checkbox" />
              El contador se ha reiniciado
            </label>

            <label
              v-if="usageReadingForm.is_counter_reset"
              style="display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 600; color: var(--color-slate);"
            >
              Motivo del reseteo (20–500 caracteres)
              <textarea
                v-model="usageReadingForm.counter_reset_notes"
                rows="2"
                maxlength="500"
                class="vg-textarea"
                data-testid="input-usage-reset-notes"
                style="min-height: 44px; resize: vertical;"
              ></textarea>
            </label>

            <p v-if="usageReadingError" data-testid="restocker-usage-reading-error" style="margin: 0; font-size: 12px; color: var(--color-error-text);">{{ usageReadingError }}</p>
            <p v-if="usageReadingSuccess" data-testid="restocker-usage-reading-success" style="margin: 0; font-size: 12px; color: var(--color-success-text);">{{ usageReadingSuccess }}</p>
            <p v-if="usageWearSyncMessage" style="margin: 0; font-size: 11px; color: var(--color-success-text);">{{ usageWearSyncMessage }}</p>
            <p v-if="usageWearSyncError" style="margin: 0; font-size: 11px; color: var(--color-error-text);">{{ usageWearSyncError }}</p>
          </div>
          </div>
          <div class="vg-restock-modal-sheet__footer">
            <button
              type="button"
              class="vg-btn vg-btn-primary vg-btn-lg w-100"
              data-testid="btn-submit-usage-reading"
              :disabled="usageReadingSubmitting"
              @click="submitUsageReading"
            >{{ usageReadingSubmitting ? 'Guardando…' : 'Guardar lectura de contador' }}</button>
          </div>
        </section>
      </div>

      <BatchRecallExecutionModal
        v-model="showBatchRecallModal"
        :mode="batchRecallMode"
        :machine="batchRecallMachine"
        :targets="batchRecallTargets"
        :target="batchRecallVanTarget"
        user-role="RESTOCKER"
        @completed="handleBatchRecallCompleted"
      />

      <SanitarySpoilageOfficialActModal
        v-model="showRecallOfficialActModal"
        :record-id="recallOfficialActRecordId"
      />

      <RestockerRouteMapModal
        v-model="showRouteMapModal"
        :route-plan="routePlan"
        :service-date="routeServiceDate"
      />
    </div>
  `
};

export default RestockerRouteView;
