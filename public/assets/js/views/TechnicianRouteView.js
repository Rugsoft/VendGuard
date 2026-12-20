/**
 * VendGuard - TechnicianRouteView (TechnicianRouteView.js)
 * 
 * Vertical Smartphone View for Field Route Technicians (RF-07, RF-08, RNF-01, T-38).
 * 
 * Features:
 * 1. Mobile-first vertical smartphone layout optimized for one-hand operation (RNF-01).
 * 2. Assigned route task list with clear urgency indicators and machine/location details (RF-07).
 * 3. Intervention controls: "Iniciar intervención" (starts / resumes work in EN_CURSO).
 * 4. Suspension modal: "Pausar por repuesto" requiring missing spare part description (EARS 7.2).
 * 5. Resolution modal: "Resolver Avería" enforcing strictly >= 20 chars for diagnosis AND action (RF-08 / EARS 8.1, 8.2).
 * 6. Quick telephone link (tel:) for immediate on-site coordinator or concierge contact.
 * 7. Mobile authentication screen for field technicians (RF-04).
 * 8. Native link to the printable A4 spare parts quick guide (public/docs asset, RF-REP-03, RF-REP-04).
 * 9. Paused stop (Módulo 11): "En espera de sede" banner, in-situ resume, and the
 *    RF-05.6 notice when the site already answered during the pause.
 */

import { api } from '../api.js';
import { store } from '../store.js';
import { formatDateTime } from '../utils/DateTimeFormat.js';
import { VgIcon } from '../components/VgIcon.js';
import { IncidentBadge } from '../components/IncidentBadge.js';
import { ModalDialog } from '../components/ModalDialog.js';
import {
  INCIDENT_STATUSES,
  URGENCY_LEVELS,
  URGENCY_RANKS,
  isCriticalUrgency,
  isPendingInfoStatus,
  normalizeIncidentStatus,
  normalizeUrgency,
  AMBER_TECHNICAL_TOKENS
} from '../utils/IncidentStatusPermissions.js';
import { TechnicianMetricsView } from './TechnicianMetricsView.js';
import { TechnicianPreventiveRouteTab } from '../components/TechnicianPreventiveRouteTab.js';
import { TechnicianChecklistModal } from '../components/TechnicianChecklistModal.js';
import { TechnicianReinspectionModal } from '../components/TechnicianReinspectionModal.js';
import { SanitarySpoilageLiftModal } from '../components/SanitarySpoilageLiftModal.js';
import { SanitarySpoilageOfficialActModal } from '../components/SanitarySpoilageOfficialActModal.js';
import { BatchRecallExecutionModal } from '../components/BatchRecallExecutionModal.js';
import { TechnicianSparePartsPauseModal } from '../components/TechnicianSparePartsPauseModal.js';
import { TechnicianResolutionPartsBlock } from '../components/TechnicianResolutionPartsBlock.js';
import { TechnicianResolutionRefundBlock } from '../components/TechnicianResolutionRefundBlock.js';
import { TechnicianSanitaryResolutionBlock } from '../components/TechnicianSanitaryResolutionBlock.js';
import { TechnicianServiceSheetBlock } from '../components/TechnicianServiceSheetBlock.js';
import { ServiceSheetModal } from '../components/ServiceSheetModal.js';
import { TechnicianRouteMapModal } from '../components/TechnicianRouteMapModal.js';
import { TechnicianMachineHistoryModal } from '../components/TechnicianMachineHistoryModal.js';
import { TechnicianSanitaryQuarantineListModal } from '../components/TechnicianSanitaryQuarantineListModal.js';
import { IncidentCommentThreadModal } from '../components/IncidentCommentThreadModal.js';
import { PendingInfoPauseModal, PAUSE_REASON_CATEGORIES } from '../components/PendingInfoPauseModal.js';
import { TechnicianOpportunisticModal } from '../components/TechnicianOpportunisticModal.js';
import { TechnicianVanStockPanel } from '../components/TechnicianVanStockPanel.js';
import {
  graceRemainingMinutes,
  graceWindowLocations,
  groupColocatedStops,
  normalizeRouteEnvelope,
  opportunisticModeLabel as resolveOpportunisticModeLabel,
  summarizePendingCriticalStops
} from '../utils/OpportunisticContext.js';
import { OfflineSyncTrayModal } from '../components/OfflineSyncTrayModal.js';
import { TroubleshootingGuideAccordion } from '../components/TroubleshootingGuideAccordion.js';
import { describeStopSlaContract, getOfflineTroubleshootingGuidesByModel } from '../utils/OfflineStorage.js';
import {
  MUTATION_STATUS,
  OFFLINE_MESSAGES,
  OfflineStorage,
  PERISHABLE_MACHINE_TYPES,
  SNAPSHOT_VALIDITY,
  evaluateOfflineShift,
  evaluateSnapshotValidity,
  requiresSanitarySeal
} from '../utils/OfflineStorage.js';
import { OFFLINE_QUEUE_EVENT, OfflineSyncManager } from '../utils/OfflineSyncManager.js';
import {
  DexAuditOfflineQueue,
  DEX_AUDIT_CONFLICT,
  DEX_AUDIT_PENDING
} from '../utils/DexAuditOfflineQueue.js';
import {
  UsageWearOfflineQueue,
  USAGE_WEAR_PENDING
} from '../utils/UsageWearOfflineQueue.js';
import { previewDexFile, readDexFileText, DEX_PREVIEW_ROLES } from '../utils/EvaDtsClientPreview.js';

/** Identificador idempotente del alta `.dex` (Módulo 39, C5). */
function createDexClientMutationId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `dex-${crypto.randomUUID()}`;
  }
  return `dex-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const TechnicianRouteView = {
  name: 'TechnicianRouteView',
  props: {
    /**
     * Ticket citado por un enlace entrante (Módulo 15, RF-TG-08): el aviso de
     * Telegram abre `/?tech=1&ticket=INC-…` y la vista resalta esa parada en
     * cuanto la ruta está cargada. Opcional: entrar sin enlace es lo normal.
     */
    initialTicketCode: { type: String, default: '' }
  },
  components: {
    VgIcon,
    IncidentBadge,
    TroubleshootingGuideAccordion,
    ModalDialog,
    TechnicianMetricsView,
    TechnicianPreventiveRouteTab,
    TechnicianChecklistModal,
    TechnicianReinspectionModal,
    SanitarySpoilageLiftModal,
    SanitarySpoilageOfficialActModal,
    BatchRecallExecutionModal,
    TechnicianSparePartsPauseModal,
    TechnicianResolutionPartsBlock,
    TechnicianResolutionRefundBlock,
    TechnicianSanitaryResolutionBlock,
    TechnicianServiceSheetBlock,
    ServiceSheetModal,
    TechnicianRouteMapModal,
    TechnicianMachineHistoryModal,
    TechnicianSanitaryQuarantineListModal,
    IncidentCommentThreadModal,
    PendingInfoPauseModal,
    TechnicianOpportunisticModal,
    TechnicianVanStockPanel,
    OfflineSyncTrayModal
  },
  data() {
    return {
      activeSection: 'route', // 'route' | 'preventive' | 'van' | 'more' (compatibilidad con 'metrics')
      showMetricsInMore: false,
      activeStopSheet: null, // null | 'more' | 'pause'
      sheetIncident: null,
      showShiftSheet: false,
      vanSummary: { loaded: false, activeOrder: false, pendingDeliveries: 0 },
      showPreventiveChecklistModal: false,
      showPreventiveReinspectionModal: false,
      selectedPreventiveOrder: null,
      incidents: [],
      isLoading: false,
      errorMessage: '',
      feedbackMessage: '',
      filterStatus: 'ALL', // 'ALL', 'ASSIGNED', 'IN_PROGRESS', 'PENDING_PARTS'

      // Authentication form (RF-04)
      loginEmail: '',
      loginPassword: '',
      isLoggingIn: false,
      loginError: '',

      // Action loading states
      actionInProgressId: null,

      // Enlace entrante del aviso de asignación (Módulo 15, RF-TG-08): se aplica
      // una sola vez, cuando la ruta ya está cargada, y se marca como consumido
      // para que un refresco no vuelva a desplazar la pantalla del técnico.
      deepLinkHandled: false,
      deepLinkNotice: '',
      highlightedIncidentId: null,

      // Modal 1: Pause intervention for missing spare parts (RF-07 / EARS 7.2)
      showPauseModal: false,
      selectedIncident: null,
      pauseReason: '',
      isPausing: false,
      pauseError: '',

      // Modal 2: Strict closure / resolution documentation (RF-08 / EARS 8.1, 8.2)
      showResolveModal: false,
      resolveDiagnosis: '',
      resolveAction: '',
      resolvePartsData: { replaced_parts_declared: false, replaced_parts: [] },
      resolveRefundData: { isValid: true },
      resolveSanitaryData: { isValid: false },
      // Conformidad del responsable de sede (Módulo 19, RF-01, RF-02): bloque obligatorio
      // del cierre correctivo. `null` mientras ninguna de las dos vías esté completa.
      resolveServiceSheetData: { isValid: false },
      showServiceSheetModal: false,
      serviceSheetIncidentId: null,

      // Módulo 29: Acta de Merma APPCC y reapertura sanitaria (RF-01 a RF-05).
      // La acción aparece cuando la ruta publica la puerta sanitaria del cierre;
      // el modal confirma contra el servidor el estado real de cuarentena y la
      // ausencia de averías abiertas antes de habilitar el levantamiento (C1).
      showSpoilageLiftModal: false,
      spoilageMachine: null,
      spoilageIncidentId: null,
      showSpoilageOfficialActModal: false,
      spoilageOfficialActRecordId: null,
      // Módulo 41: respaldo SAT de la retirada sanitaria de lotes (T-BRC-13).
      // La campaña la resuelve el servidor cuando solo hay una pendiente; con
      // varias, el modal devuelve el rechazo y la retirada la ejecuta el Reponedor.
      showBatchRecallBackupModal: false,
      batchRecallMachine: null,
      batchRecallIncident: null,
      batchRecallPhotoReference: '',
      // Declaraciones sanitarias del cierre (RF-03.5.2, Art. II): la puerta se abre
      // cuando la ruta publica `sanitary_resolution_required` o cuando el servidor
      // la exige al intentar cerrar (el reloj biológico pudo vencer entre medias).
      sanitaryResolutionRequired: false,
      refundRequests: [],
      hasPendingRefundVerdict: false,
      isLoadingRefundInspection: false,
      refundInspectionFailed: false,
      refundInspectionRequestId: 0,
      isResolving: false,
      resolveError: '',

      // Clasificación del cierre (Módulo 25 · RF-02, EARS 02.1-02.4): catálogo
      // activo recibido del servidor o de la copia local, selección obligatoria
      // y conmutador de categorías. La selección nunca escribe en los textos
      // libres de diagnóstico ni de acción (D2, Art. V.1).
      rootCauseCatalog: [],
      isLoadingRootCauseCatalog: false,
      rootCauseCatalogError: '',
      selectedRootCauseId: null,
      selectedStandardSolutionId: null,
      showAllRootCauseCategories: false,

      // Módulo 28: guías de diagnóstico por parada, resueltas desde la copia
      // local (D3) y rellenadas al hidratar la ruta. La clave es el id de la avería.
      troubleshootingGuidesByIncident: {},
      // Averías cuyo intento de resolución ya terminó, aunque no exista guía:
      // permite declarar el vacío de EARS 01.2.3 sin parpadear durante la carga.
      troubleshootingGuidesLoaded: {},

      // Interactive route map (RF-MAP-07, RF-MAP-08)
      showRouteMapModal: false,

      // Machine incident history modal (RF-07 / EARS H.1-H.6, specs/technical/technician_machine_history_contracts.md)
      showMachineHistoryModal: false,
      historyMachine: null,
      showSanitaryQuarantineListModal: false,

      // Modal 5: Hilo de conversación de la parada (Módulo 10, RF-01.1, RF-02.3)
      showCommentsModal: false,
      selectedCommentIncident: null,

      // Modal 6: Pausa por bloqueo de sede / falta de acceso (Módulo 11, T-PAUSE-18, RF-01.1)
      showPendingInfoPauseModal: false,
      pendingInfoIncident: null,
      isResumingPendingInfo: false,
      pendingInfoResumeError: '',

      // Módulo 16: sedes habilitadas, aviso sanitario y modal de intervención in situ.
      // El contexto viaja en la misma petición de ruta (`include_opportunistic_context=1`)
      // para no duplicar viajes al motor desde el móvil del técnico (RNF-02).
      enabledLocations: [],
      pendingCriticalStops: [],
      showOpportunisticModal: false,
      opportunisticLocation: null,
      opportunisticDexContext: null,

      // Auditorías EVA-DTS `.dex` online/offline (Módulo 39, T-DEX-12)
      showDexModal: false,
      dexIncident: null,
      dexMachine: null,
      dexFile: null,
      dexFileName: '',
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

      // Módulo 40: cola Offline compartida con la pestaña de desgaste.
      usageWearQueue: null,

      // Módulo 21: Control de Turno y Relevo de Fin de Jornada (RF-03, RF-05)
      shiftStatus: 'OFF_SHIFT',
      isShiftLoading: false,
      shiftError: '',
      showShiftHandoverModal: false,
      handoverMode: 'CLOSE_ONLY',
      selectedHandoverTicketIds: [],
      targetHandoverTechId: '',
      handoverNotes: '',
      closeReason: '',
      isSubmittingHandover: false,
      handoverError: '',
      handoverTargets: [],
      availableReceptors: [],

      // Módulo 22: contador del día y autoconsulta «Mis Horas» (RF-07, D4, Art. V.4)
      todaySummary: null,
      // Reloj local del contador diario (RF-07.1): se ancla en cada respuesta
      // del ciclo de jornada y avanza sin esperar otra petición.
      shiftClockAnchorAt: 0,
      shiftClockNow: 0,
      showMyHoursModal: false,
      myHoursLoading: false,
      myHoursError: '',
      myHours: {
        month: '',
        from_date: '',
        to_date: '',
        summary: {},
        sessions: []
      },

      // ───────────────────────────────────────────────────────────────────
      // Módulo 24 · Modo sin conexión (RF-02 a RF-06)
      //
      // La copia local de ruta y la bandeja viven en `IndexedDB` aisladas por
      // `technician_id` (Art. V.4). La vista solo lee el estado ya calculado por
      // `OfflineStorage` / `OfflineSyncManager`: la política de vigencia (4 h / 12 h),
      // la cuota fotográfica y el encadenamiento temporal no se reimplementan aquí.
      // ───────────────────────────────────────────────────────────────────
      offlineStorage: null,
      offlineManager: null,
      // Modo de exclusión realmente disponible (`R2`): Web Locks, arriendo en
      // almacenamiento compartido o solo la pestaña. La bandeja lo advierte.
      offlineLockMode: 'web-locks',
      offlineSnapshot: null,
      offlineValidity: { status: SNAPSHOT_VALIDITY.MISSING, canEnqueueNewActions: false, ageMinutes: null },
      offlineQueue: { pending: 0, syncing: 0, conflicts: 0, total: 0, photoCount: 0, photoBytes: 0 },
      offlineQueueItems: [],
      offlineSyncProgress: { current: 0, total: 0 },
      isOfflineMode: false,
      isSyncingOffline: false,
      offlineNotice: '',
      showOfflineTray: false,
      offlineReauthOwner: null,
      offlineDumpInProgressId: '',

      // Pausa sin conexión: formulario propio de la vista porque los modales
      // enriquecidos de repuesto y bloqueo de sede exigen red para completarse.
      showOfflinePauseModal: false,
      offlinePauseIncident: null,
      offlinePauseOperation: 'PAUSE_INCIDENT_PARTS',
      offlinePauseCategory: '',
      offlinePauseReason: '',
      offlinePauseError: '',
      isOfflinePausing: false,
      sanitarySealConfirmed: false,

      // Comentario in situ sin conexión (RF-03.1.5, D3, QA 3).
      showOfflineCommentModal: false,
      offlineCommentIncident: null,
      offlineCommentText: '',
      offlineCommentInternal: true,
      offlineCommentPhoto: null,
      offlineCommentPhotoError: '',
      offlineCommentError: '',
      isOfflineCommenting: false,

      // Checklist preventivo sin conexión (RF-03.1.4, EARS 03.4).
      showOfflineChecklistModal: false,
      offlineChecklistOrder: null,
      offlineChecklistOperation: 'COMPLETE_PREVENTIVE',
      offlineChecklistItems: [],
      offlineChecklistTemperature: '',
      offlineChecklistGeneralNotes: '',
      offlineChecklistReinspectionNotes: '',
      offlineChecklistError: '',
      offlineChecklistSealConfirmed: false,
      isOfflineChecklistSubmitting: false,
      offlinePreventiveSelection: ''
    };
  },
  computed: {
    /**
     * Checks if current authenticated user has the TECHNICIAN role (RF-04).
     * @returns {boolean}
     */
    isAuthenticated() {
      const user = store.state.user;
      return Boolean(user && user.role === 'TECHNICIAN' && store.state.token);
    },

    /**
     * Returns current user information.
     */
    currentUser() {
      return store.state.user || null;
    },

    /**
     * Metrics summary for route header chips.
     */
    /** Resumen vivo del día: base del servidor más el tramo abierto desde la última respuesta. */
    liveTodaySummary() {
      return this.buildLiveTodaySummary(this.shiftClockNow || Date.now());
    },

    /** Contador efectivo del día que ve el técnico en la cabecera y en «Turno y jornada». */
    todayEffectiveFormatted() {
      return this.liveTodaySummary.effective_formatted;
    },

    /** Pausa de comida acumulada del día, también en vivo durante MEAL_BREAK. */
    todayMealBreakFormatted() {
      return this.liveTodaySummary.meal_break_formatted;
    },

    /** Totales del mes propio que publica `GET /api/technician/shift/my-hours` (RF-07.2). */
    myHoursSummary() {
      return this.myHours?.summary || {};
    },

    /** Sesiones propias del mes, en orden cronológico; nunca las de otro compañero (Art. V.4). */
    myHoursSessions() {
      return Array.isArray(this.myHours?.sessions) ? this.myHours.sessions : [];
    },

    myHoursIsEmpty() {
      return this.myHoursSessions.length === 0;
    },

    /**
     * Estado de conexión que pinta la bandeja (`RF-02.2`).
     *
     * Se deriva del estado del motor y del navegador: una sincronización en curso
     * manda sobre la etiqueta de red para que el técnico vea el progreso real.
     *
     * @returns {string} `ONLINE` | `OFFLINE` | `SYNCING`
     */
    offlineConnectionStatus() {
      if (this.isSyncingOffline) {
        return 'SYNCING';
      }

      return this.isOfflineMode ? 'OFFLINE' : 'ONLINE';
    },

    /** Paradas con una resolución esperando en la cola (`QA 4`). */
    pendingResolutionStops() {
      return this.offlineQueueItems.filter(
        (item) => item?.operation_type === 'RESOLVE_INCIDENT'
      );
    },

    /** ¿Hay que avisar de que el Albarán A4 aún no puede imprimirse? (`QA 4`). */
    hasPendingServiceSheets() {
      return this.pendingResolutionStops.length > 0;
    },

    /** ¿La copia local admite nuevas acciones? (`RF-02.4`, `D6`). */
    canRegisterOfflineActions() {
      return this.offlineValidity?.canEnqueueNewActions === true;
    },

    /** Catálogo de causas de pausa por bloqueo de sede, expuesto a la plantilla. */
    pauseReasonCategories() {
      return PAUSE_REASON_CATEGORIES;
    },

    /** Órdenes preventivas ya asignadas que la copia local permite inspeccionar. */
    offlinePreventiveOrders() {
      const orders = this.offlineSnapshot?.preventive_orders;

      return Array.isArray(orders)
        ? orders.filter((order) => ['SCHEDULED', 'IN_INSPECTION', 'REINSPECTION_PENDING'].includes(
          String(order?.status ?? '')
        ))
        : [];
    },

    /** ¿El checklist local es una reinspección sanitaria? */
    offlineChecklistIsReinspection() {
      return this.offlineChecklistOperation === 'REINSPECT_PREVENTIVE';
    },

    /** Tipo de máquina de la orden preventiva en curso. */
    offlineChecklistMachineType() {
      return String(this.offlineChecklistOrder?.machine_type ?? '').toUpperCase();
    },

    /** ¿La inspección preventiva exige precinto físico in situ? (`EARS 03.4`). */
    offlineChecklistSealRequired() {
      if (this.offlineChecklistIsReinspection) {
        return false;
      }

      return requiresSanitarySeal(
        'COMPLETE_PREVENTIVE',
        { items: this.offlineChecklistItems.map((item) => ({ status: item.status })) },
        this.offlineChecklistMachineType
      );
    },

    /** «Octubre de 2026» a partir del `month` del contrato §5.6. */
    myHoursMonthLabel() {
      const month = this.myHours?.month;
      if (!month || !/^\d{4}-\d{2}$/.test(String(month))) {
        return 'Mes en curso';
      }
      const [year, monthNumber] = String(month).split('-').map(Number);
      const names = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
      const name = names[monthNumber - 1] || '';
      return `${name.charAt(0).toUpperCase()}${name.slice(1)} de ${year}`;
    },

    routeMetrics() {
      const total = this.incidents.length;
      let assigned = 0;
      let inProgress = 0;
      let pendingParts = 0;
      let pendingInfo = 0;
      let critical = 0;

      for (const inc of this.incidents) {
        const status = normalizeIncidentStatus(inc.status);
        if (status === INCIDENT_STATUSES.ASSIGNED) assigned++;
        if (status === INCIDENT_STATUSES.IN_PROGRESS) inProgress++;
        if (status === INCIDENT_STATUSES.PENDING_PARTS) pendingParts++;
        // Paradas pausadas por bloqueo de sede (Módulo 11, RF-05.5): siguen en la
        // ruta del día, pero contabilizadas aparte de las intervenciones activas.
        if (status === INCIDENT_STATUSES.PENDING_INFO) pendingInfo++;
        if (isCriticalUrgency(inc.urgency)) critical++;
      }

      return { total, assigned, inProgress, pendingParts, pendingInfo, critical };
    },

    /**
     * Tokens ámbar técnicos (RNF-04) ya declarados en el módulo compartido, de modo
     * que la insignia y el banner de la parada pausada no añaden un solo color
     * hexadecimal nuevo al trinquete de deuda de tokens.
     */
    pendingInfoTokens() {
      return AMBER_TECHNICAL_TOKENS;
    },

    /**
     * Sedes que solo siguen habilitadas por la ventana de gracia de 30 minutos
     * (RF-01.2): son las que ganan la tarjeta temporal «Sede recién visitada».
     */
    recentLocations() {
      return graceWindowLocations(this.enabledLocations);
    },

    /**
     * Resumen del aviso sanitario de otra sede (RF-03.1): cuántas paradas críticas o
     * de cadena de frío esperan y cuál es el SLA más próximo.
     */
    pendingCriticalSummary() {
      return summarizePendingCriticalStops(this.pendingCriticalStops);
    },

    /**
     * Sede sobre la que se abre el catálogo oportunista. Con la tarjeta temporal se
     * usa su sede; desde una parada activa, la del expediente.
     */
    canOpenOpportunistic() {
      return this.enabledLocations.length > 0;
    },

    /**
     * Módulo 21: Detecta si existe alguna avería en curso que bloquee el cierre de turno (RF-04).
     */
    hasInProgressIncidents() {
      const list = this.assignedIncidents || this.incidents || [];
      return list.some(inc => normalizeIncidentStatus(inc.status) === INCIDENT_STATUSES.IN_PROGRESS);
    },

    /**
     * Módulo 21: Averías elegibles para relevo de fin de turno (ASSIGNED, PENDING_PARTS, PENDING_INFO) (RF-05).
     */
    eligibleHandoverIncidents() {
      const list = this.assignedIncidents || this.incidents || [];
      const eligibleStatuses = [
        INCIDENT_STATUSES.ASSIGNED,
        INCIDENT_STATUSES.PENDING_PARTS,
        INCIDENT_STATUSES.PENDING_INFO,
      ];
      return list.filter(inc => eligibleStatuses.includes(normalizeIncidentStatus(inc.status)));
    },

    /**
     * Nombre del receptor elegido, para el texto del botón de confirmación.
     */
    selectedHandoverTargetName() {
      const target = this.handoverTargets.find(
        tech => String(tech.id) === String(this.targetHandoverTechId)
      );
      return target ? target.name : '';
    },

    /**
     * Filtered and sorted route list.
     * Orders CRITICAL first, then by operational status (IN_PROGRESS first).
     */
    filteredIncidents() {
      // RF-02.1: las intervenciones en curso de una misma sede se leen como una sola
      // parada física ordenada por criticidad. La agrupación no descarta filas: cada
      // máquina conserva sus botones individuales de pausa y resolución.
      let list = groupColocatedStops([...this.incidents]);

      if (this.filterStatus !== 'ALL') {
        const filterNorm = normalizeIncidentStatus(this.filterStatus);
        list = list.filter(inc => normalizeIncidentStatus(inc.status) === filterNorm);
      }

      const statusOrder = {
        [INCIDENT_STATUSES.IN_PROGRESS]: 1,
        [INCIDENT_STATUSES.ASSIGNED]: 2,
        [INCIDENT_STATUSES.PENDING_PARTS]: 3,
        [INCIDENT_STATUSES.PENDING_INFO]: 4
      };

      // Las paradas ya llegan agrupadas por sede y ordenadas internamente por
      // criticidad (groupColocatedStops). El orden global conserva esa secuencia de
      // grupo y aplica después la prioridad de estado y urgencia entre grupos, de
      // modo que los hermanos de una misma sede no se separan.
      const groupRank = new Map();
      list.forEach((incident) => {
        const locationId = Number(incident?.location?.id ?? incident?.location_id ?? 0);
        if (!groupRank.has(locationId)) {
          groupRank.set(locationId, groupRank.size);
        }
      });

      return list.sort((a, b) => {
        const pausedA = isPendingInfoStatus(a.status) ? 1 : 0;
        const pausedB = isPendingInfoStatus(b.status) ? 1 : 0;
        if (pausedA !== pausedB) return pausedA - pausedB;

        const locationA = Number(a?.location?.id ?? a?.location_id ?? 0);
        const locationB = Number(b?.location?.id ?? b?.location_id ?? 0);
        if (locationA !== locationB) {
          const rankA = groupRank.get(locationA) ?? 99;
          const rankB = groupRank.get(locationB) ?? 99;
          if (rankA !== rankB) return rankA - rankB;
        }

        const uA = URGENCY_RANKS[normalizeUrgency(a.urgency)] || 99;
        const uB = URGENCY_RANKS[normalizeUrgency(b.urgency)] || 99;
        if (uA !== uB) return uA - uB;

        const sA = statusOrder[normalizeIncidentStatus(a.status)] || 99;
        const sB = statusOrder[normalizeIncidentStatus(b.status)] || 99;
        return sA - sB;
      });
    },

    /** Sección efectiva: el acceso legado 'metrics' se resuelve dentro de 'more'. */
    resolvedActiveSection() {
      if (this.activeSection === 'metrics') return 'more';
      return ['route', 'preventive', 'van', 'more'].includes(this.activeSection)
        ? this.activeSection
        : 'route';
    },
    metricsPanelVisible() {
      return this.showMetricsInMore === true || this.activeSection === 'metrics';
    },
    /** Paradas IN_PROGRESS separadas en la capa de presentación (`Q6`). */
    activeInProgressIncidents() {
      return this.filteredIncidents.filter(
        (incident) => normalizeIncidentStatus(incident?.status) === INCIDENT_STATUSES.IN_PROGRESS
      );
    },
    /** Resto de paradas filtradas sin colapsar el orden de dominio. */
    remainingFilteredIncidents() {
      return this.filteredIncidents.filter(
        (incident) => normalizeIncidentStatus(incident?.status) !== INCIDENT_STATUSES.IN_PROGRESS
      );
    },
    /** Lista de presentación: «En curso ahora» arriba y el resto debajo. */
    presentedRouteIncidents() {
      return [...this.activeInProgressIncidents, ...this.remainingFilteredIncidents];
    },
    /** Guardia sanitaria Art. II en ruta: CRITICAL o perecedera aún ASSIGNED (`QA-10`, `K3`). */
    pendingCriticalRouteStops() {
      return this.remainingFilteredIncidents.filter((incident) => this.isPendingCriticalStop(incident));
    },
    /** Badge de Furgoneta (`Q5`, `QA-7`): snapshot local + resumen vivo del panel. */
    vanBadgeCount() {
      const summary = this.vanSummary || {};
      const snapshotOrder = this.offlineSnapshot?.van_stock?.active_dispatched_order;
      const hasActive = summary.loaded ? summary.activeOrder === true : Boolean(snapshotOrder);
      const pending = Number(summary.pendingDeliveries) || 0;
      return (hasActive ? 1 : 0) + pending;
    },
    /** Borrador sucio de Resolver avería (`QA-9`): bloquea backdrop y Escape. */
    resolveDraftIsDirty() {
      const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
      const parts = this.resolvePartsData || {};
      const replaced = Array.isArray(parts.replaced_parts) && parts.replaced_parts.length > 0;
      return hasText(this.resolveDiagnosis)
        || hasText(this.resolveAction)
        || Number(this.selectedRootCauseId ?? 0) > 0
        || Number(this.selectedStandardSolutionId ?? 0) > 0
        || parts.replaced_parts_declared === true
        || replaced;
    },
    offlinePauseDraftIsDirty() {
      const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
      return hasText(this.offlinePauseReason)
        || hasText(this.offlinePauseCategory)
        || this.sanitarySealConfirmed === true;
    },
    offlineCommentDraftIsDirty() {
      const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
      return hasText(this.offlineCommentText)
        || Boolean(this.offlineCommentPhoto)
        || this.offlineCommentInternal === false;
    },
    offlineChecklistDraftIsDirty() {
      const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
      const items = Array.isArray(this.offlineChecklistItems) ? this.offlineChecklistItems : [];
      return items.some((item) => hasText(item?.status) || hasText(item?.observations))
        || hasText(this.offlineChecklistTemperature)
        || hasText(this.offlineChecklistGeneralNotes)
        || hasText(this.offlineChecklistReinspectionNotes)
        || this.offlineChecklistSealConfirmed === true;
    },
    /** Borrador sucio de `.dex` con archivo seleccionado (`Q4`, `EARS-03.3`). */
    dexDraftIsDirty() {
      const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
      return Boolean(this.dexFile)
        || Boolean(this.dexPreview)
        || hasText(this.dexFileName);
    },
    /** Borrador sucio del relevo de turno (`Q4`, `EARS-03.3`). */
    handoverDraftIsDirty() {
      const hasTarget = this.targetHandoverTechId !== null
        && this.targetHandoverTechId !== undefined
        && String(this.targetHandoverTechId).trim() !== '';
      return this.handoverMode === 'TRANSFER'
        || (Array.isArray(this.selectedHandoverTicketIds) && this.selectedHandoverTicketIds.length > 0)
        || hasTarget
        || (typeof this.handoverNotes === 'string' && this.handoverNotes.trim().length > 0);
    },

    // ─── Resolution Validation Helpers (RF-08 / EARS 8.1, 8.2) ───────────────
    diagnosisLength() {
      return this.resolveDiagnosis ? this.resolveDiagnosis.trim().length : 0;
    },
    actionLength() {
      return this.resolveAction ? this.resolveAction.trim().length : 0;
    },
    isDiagnosisValid() {
      return this.diagnosisLength >= 20;
    },
    isActionValid() {
      return this.actionLength >= 20;
    },

    /**
     * Causas visibles en el selector (D3, `EARS 02.3`).
     *
     * Sin el conmutador se muestran primero las de la categoría de la avería y
     * después las transversales `OTHER`; con el conmutador se abre el catálogo
     * completo. La causa ya elegida se conserva visible para que apagar el
     * conmutador no borre una selección válida por sorpresa.
     */
    availableRootCauses() {
      const normalize = (value) => String(value ?? '').trim().toUpperCase();
      const causes = Array.isArray(this.rootCauseCatalog)
        ? this.rootCauseCatalog.filter((cause) => cause && cause.is_active !== false)
        : [];
      const preferredCategory = normalize(this.selectedIncident?.category);
      const selectedId = Number(this.selectedRootCauseId ?? 0);
      const selectedCause = causes.find((cause) => Number(cause?.id) === selectedId) ?? null;
      const visible = this.showAllRootCauseCategories || preferredCategory === ''
        ? [...causes]
        : causes.filter((cause) => {
            const category = normalize(cause?.category);
            return category === preferredCategory || category === 'OTHER';
          });

      if (selectedCause !== null && !visible.some((cause) => Number(cause?.id) === selectedId)) {
        visible.push(selectedCause);
      }

      return visible.sort((left, right) => {
        const rank = (cause) => {
          const category = normalize(cause?.category);
          if (category === preferredCategory) return 0;
          if (category === 'OTHER') return 1;
          return 2;
        };
        const rankDiff = rank(left) - rank(right);
        if (rankDiff !== 0) return rankDiff;

        return String(left?.code ?? '').localeCompare(String(right?.code ?? ''));
      });
    },

    /** Causa seleccionada en el formulario de resolución. */
    selectedRootCause() {
      const selectedId = Number(this.selectedRootCauseId ?? 0);

      return (Array.isArray(this.rootCauseCatalog) ? this.rootCauseCatalog : [])
        .find((cause) => Number(cause?.id) === selectedId) ?? null;
    },

    /** Soluciones activas de la causa elegida, con la predeterminada primero (`EARS 02.4`). */
    availableStandardSolutions() {
      const solutions = Array.isArray(this.selectedRootCause?.solutions)
        ? this.selectedRootCause.solutions.filter((solution) => solution && solution.is_active !== false)
        : [];

      return solutions.sort((left, right) => {
        const defaultDiff = Number(right?.is_default === true) - Number(left?.is_default === true);
        if (defaultDiff !== 0) return defaultDiff;

        return String(left?.code ?? '').localeCompare(String(right?.code ?? ''));
      });
    },

    /** Solución seleccionada, para el resumen del formulario. */
    selectedStandardSolution() {
      const selectionId = Number(this.selectedStandardSolutionId ?? 0);

      return this.availableStandardSolutions
        .find((solution) => Number(solution?.id) === selectionId) ?? null;
    },

    /** La pareja causa/solución es obligatoria y debe pertenecer a la misma rama. */
    isTaxonomySelectionValid() {
      const rootCauseId = Number(this.selectedRootCauseId ?? 0);
      const solutionId = Number(this.selectedStandardSolutionId ?? 0);
      if (!Number.isInteger(rootCauseId) || rootCauseId < 1
        || !Number.isInteger(solutionId) || solutionId < 1) {
        return false;
      }

      return this.availableStandardSolutions.some((solution) => Number(solution?.id) === solutionId);
    },

    canResolve() {
      return this.isDiagnosisValid
        && this.isActionValid
        && this.isTaxonomySelectionValid
        && this.resolveRefundData.isValid
        && (!this.sanitaryResolutionRequired || this.resolveSanitaryData.isValid);
    },

    /**
     * Full-day Google Maps navigation with waypoints for the ordered route (RF-MAP-08).
     */
    fullRouteNavigationUrl() {
      const stops = [];
      for (const inc of this.incidents) {
        const lat = Number(inc.location?.latitude);
        const lng = Number(inc.location?.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          continue;
        }
        stops.push(`${lat},${lng}`);
      }
      if (stops.length === 0) {
        return '';
      }
      const params = new URLSearchParams();
      params.set('api', '1');
      params.set('destination', stops[stops.length - 1]);
      if (stops.length > 1) {
        // Raw pipe is encoded as %7C by URLSearchParams, matching the Maps contract.
        params.set('waypoints', stops.slice(0, -1).join('|'));
      }
      params.set('travelmode', 'driving');
      return `https://www.google.com/maps/dir/?${params.toString()}`;
    }
  },
  mounted() {
    // El motor local arranca antes de la primera petición: si la ruta cae por
    // falta de cobertura, la copia ya está disponible para hidratar la pantalla.
    this.initializeOfflineMode().then(() => {
      // Cola heredada de la sesión anterior con cobertura disponible: se envía
      // sin esperar a que el técnico pulse nada (`EARS 04.1`).
      if (this.isAuthenticated && this.offlineQueue.total > 0 && !this.isBrowserOffline()) {
        this.syncOfflineQueue({ silent: true });
      }
    });

    // El reloj de antigüedad debe avanzar solo: una pestaña abierta toda la
    // mañana sin cobertura tiene que cruzar el aviso de 4 h y el bloqueo de
    // 12 h sin que el técnico toque nada (`EARS 02.2` a `EARS 02.4`).
    if (typeof setInterval === 'function') {
      this._offlineClock = setInterval(() => this.refreshOfflineState(), 60 * 1000);
      this.startShiftClock();
    }

    if (this.isAuthenticated) {
      this.loadRoute().then(() => this.applyDeepLink());
      this.loadShiftStatus();
      this.loadPendingDexQueue();
    }
  },
  beforeUnmount() {
    this.detachOfflineListeners();

    if (this._offlineClock) {
      clearInterval(this._offlineClock);
      this._offlineClock = null;
    }
    this.stopShiftClock();
  },
  methods: {
    formatDateTime,
    /**
     * Aplica la respuesta del ciclo de jornada: estado y acumulado del día.
     *
     * `today_summary` viaja de forma aditiva en `status`, `start`, `pause-meal` y
     * `resume`, así que el contador se refresca sin una segunda petición (RF-07.1).
     */
    applyShiftResponse(response, fallbackStatus) {
      const data = response && typeof response === 'object' && response.data && typeof response.data === 'object'
        ? response.data
        : response;
      this.shiftStatus = data?.status || fallbackStatus;
      if (data?.today_summary && typeof data.today_summary === 'object') {
        const receivedAt = Date.now();
        this.todaySummary = data.today_summary;
        this.shiftClockAnchorAt = receivedAt;
        this.shiftClockNow = receivedAt;
      }
      this.startShiftClock();
      return data;
    },

    /** Cálculo en vivo para un instante dado, compartido por el reloj y los tests. */
    buildLiveTodaySummary(now) {
      const base = this.todaySummary && typeof this.todaySummary === 'object' ? this.todaySummary : null;
      if (!base) {
        return {
          gross_formatted: '00h 00m',
          meal_break_formatted: '00h 00m',
          effective_formatted: '00h 00m'
        };
      }

      const grossSeconds = Number(base.gross_seconds);
      const mealSeconds = Number(base.meal_break_seconds);
      const effectiveSeconds = Number(base.effective_seconds);
      const hasSeconds = Number.isFinite(grossSeconds)
        && Number.isFinite(mealSeconds)
        && Number.isFinite(effectiveSeconds);

      if (!hasSeconds) {
        return {
          ...base,
          effective_formatted: base.effective_formatted || '00h 00m',
          meal_break_formatted: base.meal_break_formatted || '00h 00m'
        };
      }

      const delta = this.liveShiftElapsedSeconds(now);
      const isMealBreak = this.shiftStatus === 'MEAL_BREAK';
      const isOnShift = this.shiftStatus === 'ON_SHIFT';
      const gross = Math.max(0, grossSeconds) + (isOnShift || isMealBreak ? delta : 0);
      const meal = Math.max(0, mealSeconds) + (isMealBreak ? delta : 0);
      const effective = Math.max(0, effectiveSeconds) + (isOnShift ? delta : 0);

      return {
        ...base,
        gross_seconds: gross,
        gross_formatted: this.formatShiftDuration(gross),
        meal_break_seconds: meal,
        meal_break_formatted: this.formatShiftDuration(meal),
        effective_seconds: effective,
        effective_formatted: this.formatShiftDuration(effective)
      };
    },

    /** Segundos transcurridos desde la última respuesta con el turno abierto. */
    liveShiftElapsedSeconds(now = this.shiftClockNow) {
      if (this.shiftStatus !== 'ON_SHIFT' && this.shiftStatus !== 'MEAL_BREAK') {
        return 0;
      }

      const anchor = Number(this.shiftClockAnchorAt);
      const reference = Number(now);
      if (!Number.isFinite(anchor) || !Number.isFinite(reference) || anchor <= 0) {
        return 0;
      }

      return Math.max(0, Math.floor((reference - anchor) / 1000));
    },

    /**
     * Milisegundos hasta que cambia el minuto visible del contador activo.
     * Devuelve null si el turno no está abierto o no hay segundos de base.
     */
    msUntilShiftMinuteChange(now = Date.now()) {
      if (this.shiftStatus !== 'ON_SHIFT' && this.shiftStatus !== 'MEAL_BREAK') {
        return null;
      }

      const base = this.todaySummary;
      if (!base || typeof base !== 'object') {
        return null;
      }

      const anchor = Number(this.shiftClockAnchorAt);
      const reference = Number(now);
      if (!Number.isFinite(anchor) || !Number.isFinite(reference) || anchor <= 0) {
        return null;
      }

      const activeBase = Number(
        this.shiftStatus === 'ON_SHIFT' ? base.effective_seconds : base.meal_break_seconds
      );
      if (!Number.isFinite(activeBase)) {
        return null;
      }

      const safeBase = Math.max(0, activeBase);
      const elapsedMs = Math.max(0, reference - anchor);
      const elapsedSeconds = Math.floor(elapsedMs / 1000);
      const nextMinuteSeconds = (Math.floor((safeBase + elapsedSeconds) / 60) + 1) * 60;
      const targetElapsedMs = (nextMinuteSeconds - safeBase) * 1000;

      return Math.max(100, targetElapsedMs - elapsedMs);
    },

    /** Programa el próximo refresco del contador justo al cambiar el minuto mostrado. */
    scheduleNextShiftClockTick() {
      if (typeof setTimeout !== 'function') {
        return;
      }

      const delay = this.msUntilShiftMinuteChange(Date.now());
      if (delay === null) {
        return;
      }

      const timer = setTimeout(() => {
        this._shiftClock = null;
        const nextNow = Date.now();
        const previous = this.buildLiveTodaySummary(this.shiftClockNow || nextNow);
        const current = this.buildLiveTodaySummary(nextNow);
        if (
          previous.effective_formatted !== current.effective_formatted
          || previous.meal_break_formatted !== current.meal_break_formatted
        ) {
          this.tickShiftClock(nextNow);
        }
        this.scheduleNextShiftClockTick();
      }, delay);
      if (timer && typeof timer.unref === 'function') {
        timer.unref();
      }
      this._shiftClock = timer;
    },

    /** Arranca el reloj liviano que refresca el contador cuando cambia el minuto. */
    startShiftClock() {
      this.stopShiftClock();
      this.scheduleNextShiftClockTick();
    },

    /** Libera el temporizador del contador al desmontar la vista. */
    stopShiftClock() {
      if (this._shiftClock && typeof clearTimeout === 'function') {
        clearTimeout(this._shiftClock);
      }
      this._shiftClock = null;
    },

    /** Actualiza el instante de referencia local del contador. */
    tickShiftClock(now = Date.now()) {
      const numericNow = Number(now);
      if (Number.isFinite(numericNow)) {
        this.shiftClockNow = numericNow;
      }
    },

    async loadShiftStatus() {
      // Con el navegador sin red no se espera al plazo de la petición: la copia
      // local del turno se aplica de inmediato para que la parada asignada se
      // pueda iniciar en el sótano (`EARS 03.1`).
      if (this.isOfflineMode || this.isBrowserOffline()) {
        const restored = await this.restoreOfflineShiftStatus();
        if (restored) {
          this.offlineNotice = 'Sin cobertura: tu turno se ha restaurado desde la copia local del dispositivo.';
        }
        return;
      }

      try {
        const res = await api.get('/technician/shift/status');
        this.applyShiftResponse(res, 'OFF_SHIFT');
        await this.persistOfflineShiftStatus();
      } catch (err) {
        console.error('Error al cargar estado de turno:', err);
        // Sin servidor la pantalla no puede quedarse «Fuera de turno»: el
        // técnico sigue trabajando y la copia local acredita su turno durante
        // la vigencia de 12 h del paquete (`EARS 03.1`, `EARS 06.2`).
        const restored = await this.restoreOfflineShiftStatus();
        if (restored) {
          this.offlineNotice = 'Sin conexión con el servidor: tu turno se ha restaurado '
            + 'desde la copia local del dispositivo.';
        }
      }
    },

    async startShift() {
      if (!this.guardOnlineOnly('Iniciar turno')) {
        this.shiftError = 'Iniciar turno requiere conexión en vivo con el servidor.';
        return;
      }

      this.isShiftLoading = true;
      this.shiftError = '';
      try {
        const res = await api.post('/technician/shift/start');
        this.applyShiftResponse(res, 'ON_SHIFT');
        await this.persistOfflineShiftStatus();
        // O-36-01: site coincidence depends on the open shift, so refresh the
        // route in the same cycle instead of waiting for a manual reload.
        await this.loadRoute();
      } catch (err) {
        this.shiftError = err?.message || 'No se pudo iniciar el turno.';
      } finally {
        this.isShiftLoading = false;
      }
    },

    async pauseMealShift() {
      // EARS 06.2 / QA 5: la pausa de comida exige la cola vacía o volcada.
      if (!(await this.ensureOfflineQueueReadyForShift())) {
        return;
      }

      this.isShiftLoading = true;
      this.shiftError = '';
      try {
        const res = await api.post('/technician/shift/pause-meal');
        this.applyShiftResponse(res, 'MEAL_BREAK');
        await this.persistOfflineShiftStatus();
      } catch (err) {
        this.shiftError = err?.message || 'No se pudo pausar para comida.';
      } finally {
        this.isShiftLoading = false;
      }
    },

    async resumeMealShift() {
      if (!this.guardOnlineOnly('Reanudar turno')) {
        this.shiftError = 'Reanudar turno requiere conexión en vivo con el servidor.';
        return;
      }

      this.isShiftLoading = true;
      this.shiftError = '';
      try {
        const res = await api.post('/technician/shift/resume');
        this.applyShiftResponse(res, 'ON_SHIFT');
        await this.persistOfflineShiftStatus();
      } catch (err) {
        this.shiftError = err?.message || 'No se pudo reanudar el turno.';
      } finally {
        this.isShiftLoading = false;
      }
    },

    /** Abre la autoconsulta de solo lectura y reinicia su estado de error (RF-07.2). */
    openMyHours() {
      this.showMyHoursModal = true;
      this.myHoursError = '';
      this.myHours = { month: '', from_date: '', to_date: '', summary: {}, sessions: [] };
      return this.loadMyHours();
    },

    closeMyHours() {
      this.showMyHoursModal = false;
    },

    /**
     * Carga el resumen mensual propio. Sin parámetro de técnico: el backend lo
     * resuelve desde el token y jamás acepta un id ajeno (Art. V.4, RF-08.1).
     */
    async loadMyHours() {
      this.myHoursLoading = true;
      this.myHoursError = '';
      try {
        const res = await api.technicianShift.getMyHours();
        const data = res && (res.summary || res.sessions || res.month)
          ? res
          : (res?.data && typeof res.data === 'object' ? res.data : {});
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

    formatShiftDateTime(value) {
      if (!value) return '—';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '—';
      return `${this.formatShiftDate(value)} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    },

    formatShiftDuration(seconds) {
      const total = Math.max(0, Math.round(Number(seconds) || 0));
      return `${String(Math.floor(total / 3600)).padStart(2, '0')}h ${String(Math.floor((total % 3600) / 60)).padStart(2, '0')}m`;
    },

    /** Un turno ajustado conserva visibles las marcas del primer fichaje (Art. III.3). */
    hasShiftOriginalMarks(session) {
      if (!session) return false;
      return (
        session.is_adjusted === true ||
        (session.original_meal_break_seconds !== null && session.original_meal_break_seconds !== undefined) ||
        Boolean(session.original_closed_at)
      );
    },

    async openShiftHandoverModal() {
      // El cierre de turno solo puede evaluar el estado real de las paradas
      // (`EARS 06.2`): primero se envía la cola y se exige volcar conflictos.
      if (!(await this.ensureOfflineQueueReadyForShift())) {
        return;
      }

      this.showShiftHandoverModal = true;
      this.handoverMode = 'CLOSE_ONLY';
      this.handoverError = '';
      this.handoverNotes = '';
      this.closeReason = '';
      this.targetHandoverTechId = '';
      this.selectedHandoverTicketIds = [];
      // En modo cierre no se consulta la lista de compañeros: el modo seguro
      // no debe depender de una lectura que puede fallar.
    },

    /**
     * Cambia entre cierre sin relevo y traspaso explícito.
     *
     * La lista de receptores se carga solo al entrar en TRASFER; abrir el modal
     * en modo cierre no genera tráfico ni preselecciona averías.
     */
    async setHandoverMode(mode) {
      if (!['CLOSE_ONLY', 'TRANSFER'].includes(mode)) {
        return;
      }

      this.handoverMode = mode;
      this.handoverError = '';

      if (mode === 'CLOSE_ONLY') {
        this.targetHandoverTechId = '';
        this.selectedHandoverTicketIds = [];
        return;
      }

      if (this.eligibleHandoverIncidents.length === 0) {
        this.handoverError = 'No tienes averías pendientes para traspasar. Puedes cerrar sin relevo.';
        return;
      }

      if (this.handoverTargets.length === 0) {
        await this.loadHandoverTargets();
      }
    },

    async loadHandoverTargets() {
      try {
        // Endpoint propio del técnico: el cuadrante de Coordinación exige rol
        // COORDINATOR y devolvía 403 desde el móvil (A6).
        const res = await api.get('/technician/handover-targets');
        const raw = res?.data || res || [];
        const list = Array.isArray(raw) ? raw : [];
        const myId = Number(this.currentUser?.id);

        this.handoverTargets = list
          .filter(t => Number(t.id) !== myId && t.is_active !== false)
          .map(t => {
            const availability = t.availability || 'AVAILABLE';
            const canReceive = t.is_available_for_handover !== undefined
              ? Boolean(t.is_available_for_handover)
              : availability === 'AVAILABLE';

            return {
              ...t,
              availability,
              availability_label: t.availability_label || availability,
              is_available_for_handover: canReceive,
            };
          });

        this.availableReceptors = this.handoverTargets.filter(t => t.is_available_for_handover);
      } catch (e) {
        this.handoverTargets = [];
        this.availableReceptors = [];
        this.handoverError = 'No se pudieron cargar los compañeros disponibles para el relevo.';
      }
    },

    selectAllHandoverIncidents() {
      this.selectedHandoverTicketIds = this.eligibleHandoverIncidents.map(i => i.id);
    },

    clearHandoverSelection() {
      this.selectedHandoverTicketIds = [];
    },

    /**
     * Etiqueta de máquina del listado de relevo. La ruta publica `machine.code`
     * anidado; el modal antiguo solo miraba `machine_code` y siempre caía a
     * "Máquina #undefined" (A6).
     */
    handoverMachineLabel(incident) {
      const code = incident?.machine?.code || incident?.machine_code;
      if (code) {
        return code;
      }
      const machineId = incident?.machine?.id || incident?.machine_id;
      return machineId ? `Máquina #${machineId}` : 'Máquina sin identificar';
    },

    closeShiftHandoverModal() {
      this.showShiftHandoverModal = false;
      this.handoverError = '';
    },

    async submitShiftHandover() {
      if (!this.guardOnlineOnly('Cerrar turno y relevo')) {
        this.handoverError = 'Cerrar turno requiere conexión en vivo con el servidor.';
        return;
      }

      if (this.hasInProgressIncidents) {
        this.handoverError = 'No es posible cerrar turno con averías en curso. Debe resolver la intervención o pausarla.';
        return;
      }

      const isTransfer = this.handoverMode === 'TRANSFER';

      if (isTransfer) {
        if (this.selectedHandoverTicketIds.length === 0) {
          this.handoverError = 'Selecciona al menos una avería para traspasar o cambia a cierre sin relevo.';
          return;
        }
        if (!this.targetHandoverTechId) {
          this.handoverError = 'Debe seleccionar un técnico receptor para las averías traspasadas.';
          return;
        }
        const target = this.handoverTargets.find(
          tech => String(tech.id) === String(this.targetHandoverTechId)
        );
        if (target && target.is_available_for_handover === false) {
          this.handoverError = 'El técnico seleccionado no está disponible para recibir el relevo.';
          return;
        }
        if (this.handoverNotes.trim().length < 10) {
          this.handoverError = 'La nota de traspaso debe tener al menos 10 caracteres.';
          return;
        }
      }

      this.isSubmittingHandover = true;
      this.handoverError = '';
      try {
        const payload = isTransfer
          ? {
              target_technician_id: Number(this.targetHandoverTechId),
              incident_ids: this.selectedHandoverTicketIds,
              handover_notes: this.handoverNotes,
              close_reason: this.closeReason || 'Fin de jornada con relevo',
            }
          : {
              target_technician_id: null,
              incident_ids: [],
              handover_notes: '',
              close_reason: 'Fin de jornada sin relevo',
            };

        await api.post('/technician/shift/close-handover', payload);
        this.showShiftHandoverModal = false;
        this.shiftStatus = 'OFF_SHIFT';
        await this.persistOfflineShiftStatus();
        await this.loadRoute();
        // El cierre también consolida el acumulado del día en el contador (RF-07.1).
        await this.loadShiftStatus();
      } catch (err) {
        if (err?.code === 'CONCURRENT_ROUTE_MODIFICATION' || err?.status === 409) {
          this.handoverError = 'La ruta ha cambiado concurrentemente. Se ha actualizado la lista de incidencias.';
          await this.loadRoute();
        } else if (err?.code === 'TARGET_TECHNICIAN_UNAVAILABLE') {
          this.handoverError = err?.message || 'El técnico seleccionado no está disponible para recibir el relevo.';
          this.targetHandoverTechId = '';
          this.handoverTargets = [];
          await this.loadHandoverTargets();
        } else {
          this.handoverError = err?.message || 'Error al cerrar el turno.';
        }
      } finally {
        this.isSubmittingHandover = false;
      }
    },
    /**
     * One-tap Google Maps driving navigation to the exact stop coordinates (RF-MAP-08).
     */
    navigateToStopLocation(incident) {
      const lat = Number(incident.location?.latitude);
      const lng = Number(incident.location?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return;
      }
      const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
      if (typeof window !== 'undefined' && window.open) {
        window.open(url, '_blank', 'noopener');
      }
    },

    // =======================================================================
    // Módulo 24 · Modo sin conexión (RF-02 a RF-06)
    // =======================================================================

    /** ¿El navegador declara estar sin red? (`API` disponible fuera del navegador → `false`). */
    isBrowserOffline() {
      return typeof navigator !== 'undefined' && navigator.onLine === false;
    },

    /** ¿El fallo es de transporte (caída o plazo agotado), no una respuesta del servidor? */
    isNetworkFailure(error) {
      const status = Number(error?.status ?? -1);
      const code = String(error?.code ?? '');

      return status === 0 || code === 'NETWORK_ERROR' || code === 'REQUEST_TIMEOUT';
    },

    /** Identificador del técnico autenticado: dueño único de su copia local (Art. V.4). */
    offlineTechnicianId() {
      return Number(this.currentUser?.id ?? 0);
    },

    /**
     * Enciende el motor local y se suscribe a los cambios de red y de bandeja.
     *
     * Se ejecuta en `mounted()` antes de la primera carga de ruta para que la
     * hidratación desde `IndexedDB` no dependa del orden de las peticiones.
     */
    initializeOfflineMode() {
      if (this.offlineStorage === null) {
        this.offlineStorage = new OfflineStorage();
      }

      if (this.offlineManager === null) {
        this.offlineManager = new OfflineSyncManager({ storage: this.offlineStorage });
      }

      this.offlineLockMode = this.offlineManager.lockMode;

      this.isOfflineMode = this.isBrowserOffline();
      this.attachOfflineListeners();

      const ready = this.purgeLocalSessions().then(() => this.refreshOfflineState());
      if (this.isBrowserOffline()) {
        return ready.then(() => this.restoreOfflineShiftStatus());
      }

      return ready;
    },

    /**
     * Purga del dispositivo los restos de sesiones que ya no son de este turno
     * (`M3`, `Art. V.4`).
     *
     * Un móvil de ruta se comparte: la copia de otro técnico —ruta, contactos y
     * evidencias— solo puede quedarse si aún tiene trabajo pendiente, y entonces
     * el acceso la protege con el titular de la cola (`EARS 06.3`). Las copias
     * caducadas sin nada que enviar se retiran igual.
     *
     * @returns {Promise<void>}
     */
    async purgeLocalSessions() {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0) || this.offlineStorage === null) {
        return;
      }

      try {
        await this.offlineStorage.purgeForeignTechnicians(technicianId);
        await this.offlineStorage.purgeExpiredSessions();
      } catch (error) {
        // Un fallo de purga no puede impedir cargar la ruta de la sesión viva.
      }
    },

    /**
     * Anota el turno observado junto a la copia local (`EARS 03.1`).
     *
     * Se guarda después de cada respuesta del ciclo de jornada y tras cada
     * carga online: así la recarga sin red encuentra el último estado conocido
     * del titular, no el valor por defecto de la vista.
     *
     * @returns {Promise<Object|null>}
     */
    async persistOfflineShiftStatus() {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0) || !this.offlineStorage) {
        return null;
      }

      try {
        const snapshot = await this.offlineStorage.saveShiftStatus(technicianId, this.shiftStatus);
        if (snapshot !== null) {
          this.offlineSnapshot = snapshot;
        }

        return snapshot;
      } catch (error) {
        // Un fallo de `IndexedDB` no puede tumbar la jornada online.
        return null;
      }
    },

    /**
     * Restaura el turno desde la copia local si sigue vigente (`EARS 03.1`).
     *
     * Ni una copia caducada (> 12 h) ni un registro de turno más antiguo que el
     * paquete reabren la puerta: en ese caso se conserva `OFF_SHIFT`, que es el
     * fallo seguro y el que ya aplicaba la vista.
     *
     * @returns {Promise<boolean>} `true` si se restauró un turno operativo.
     */
    async restoreOfflineShiftStatus() {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0) || !this.offlineStorage) {
        return false;
      }

      try {
        // Se lee siempre por la clave del técnico autenticado: una copia en
        // memoria de otra cuenta —o desactualizada por otra pestaña— no puede
        // prestar su turno (`Art. V.4`).
        const snapshot = await this.offlineStorage.getSnapshot(technicianId);
        const state = evaluateOfflineShift(snapshot, Date.now());
        if (!state.restorable) {
          return false;
        }

        this.offlineSnapshot = snapshot;
        this.shiftStatus = state.status;

        return state.status !== 'OFF_SHIFT';
      } catch (error) {
        return false;
      }
    },

    /** Registra los eventos nativos `online` / `offline` y el aviso de la cola. */
    attachOfflineListeners() {
      if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
        return;
      }

      if (this._offlineHandlers) {
        return;
      }

      this._offlineHandlers = {
        online: () => this.handleConnectivityChange(true),
        offline: () => this.handleConnectivityChange(false),
        queue: (event) => this.handleOfflineQueueEvent(event)
      };

      window.addEventListener('online', this._offlineHandlers.online);
      window.addEventListener('offline', this._offlineHandlers.offline);
      window.addEventListener(OFFLINE_QUEUE_EVENT, this._offlineHandlers.queue);
    },

    /** Retira los listeners al desmontar la vista (sin fugas entre sesiones). */
    detachOfflineListeners() {
      if (typeof window === 'undefined' || typeof window.removeEventListener !== 'function') {
        return;
      }

      const handlers = this._offlineHandlers;
      if (!handlers) {
        return;
      }

      window.removeEventListener('online', handlers.online);
      window.removeEventListener('offline', handlers.offline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, handlers.queue);
      this._offlineHandlers = null;
    },

    /** Relee vigencia, cola y conflictos del técnico autenticado. */
    async refreshOfflineState() {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0) || this.offlineStorage === null) {
        return;
      }

      try {
        // Los envíos huérfanos vuelven a la cola antes de contar: si una pestaña
        // murió a mitad de un envío, el elemento quedó en `SYNCING` y la bandeja
        // lo mostraría como «enviándose» para siempre, sin forma de sincronizarlo
        // ni de cerrar sesión (`EARS 06.1`, `RF-04.1`).
        await this.offlineStorage.recoverInterruptedMutations(technicianId);

        const snapshot = await this.offlineStorage.getSnapshot(technicianId);
        this.offlineSnapshot = snapshot;
        this.offlineValidity = evaluateSnapshotValidity(snapshot, Date.now());

        const items = await this.offlineStorage.listMutations(technicianId);
        const count = (status) => items.filter((item) => item?.status === status).length;
        const withPhoto = items.filter((item) => item?.photo_attachment);

        this.offlineQueueItems = items;
        this.offlineQueue = {
          pending: count(MUTATION_STATUS.PENDING),
          syncing: count(MUTATION_STATUS.SYNCING),
          conflicts: count(MUTATION_STATUS.CONFLICT),
          total: items.length,
          photoCount: withPhoto.length,
          photoBytes: withPhoto.reduce(
            (sum, item) => sum + Number(item.photo_attachment?.size ?? 0),
            0
          )
        };
      } catch (error) {
        // Sin `IndexedDB` legible la ruta online sigue funcionando: el modo local
        // no puede tumbar la pantalla que lo contiene.
      }
    },

    /**
     * Guarda la copia local desde el paquete de bootstrap del servidor (`EARS 02.1`).
     *
     * Un fallo aquí no rompe la carga de ruta: la ruta ya está pintada y lo único
     * que se pierde es la posibilidad de trabajar sin cobertura en este viaje.
     */
    async refreshOfflineSnapshotFromServer() {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0) || this.offlineManager === null) {
        return null;
      }

      try {
        const result = await this.offlineManager.refreshSnapshot(technicianId);
        this.offlineSnapshot = result.snapshot;
        this.offlineValidity = result.validity;

        return result.snapshot;
      } catch (error) {
        return null;
      }
    },

    /** ¿La parada fue abierta o escalada por un reponedor in situ? (RF-04.1). */
    wasEscalatedByRestocker(incident) {
      return Boolean(incident?.escalated_from_restocker_id)
        || Boolean(incident?.escalated_to_sat_at);
    },

    /** Nota Interna de Taller con la que se escaló la parada (RF-05.2.2). */
    workshopInternalNote(incident) {
      const note = incident?.workshop_internal_note;
      return typeof note === 'string' ? note.trim() : '';
    },

    /** Foto del escalado: la de la nota interna o, en su defecto, la del expediente. */
    workshopInternalPhoto(incident) {
      const photo = incident?.workshop_internal_photo_path || incident?.photo_path;
      return typeof photo === 'string' ? photo.trim() : '';
    },

    /** ¿La parada trae contexto interno que destacar en la tarjeta? */
    hasWorkshopInternalContext(incident) {
      return this.workshopInternalNote(incident) !== ''
        || this.workshopInternalPhoto(incident) !== '';
    },

    /** Reponedores en turno de la misma sede que publica el servidor (D4). */
    siteCoincidenceFor(incident) {
      return Array.isArray(incident?.site_coincidence) ? incident.site_coincidence : [];
    },

    /** Etiqueta legible de un compañero: nombre y código de operador, sin `user_id`. */
    siteCoincidenceLabel(entry) {
      const name = entry?.name || 'Compañero';
      const code = String(entry?.operator_code ?? '').trim();
      return code ? `${name} (${code})` : name;
    },

    /** Resumen legible de la coincidencia en sede, sin exponer identificadores internos. */
    siteCoincidenceSummary(incident) {
      return this.siteCoincidenceFor(incident)
        .map((entry) => `${this.siteCoincidenceLabel(entry)}${entry.activity_summary ? ` · ${entry.activity_summary}` : ''}`)
        .join(' · ');
    },

    /** Normaliza una parada del paquete local a la forma que pinta la tarjeta. */
    normalizeOfflineStop(stop) {
      const machine = stop?.machine && typeof stop.machine === 'object' ? { ...stop.machine } : {};
      const pendingInfo = stop?.pending_info && typeof stop.pending_info === 'object'
        ? stop.pending_info
        : {};

      return {
        ...stop,
        id: Number(stop?.id ?? stop?.incident_id ?? 0),
        comments_count: Number(stop?.comments_count ?? 0),
        site_response_since_pause: stop?.site_response_since_pause === true,
        sla_tier_label: stop?.sla_tier_label ?? stop?.sla_tier_snapshot ?? stop?.sla_tier ?? null,
        sla_due_at: stop?.sla_due_at ?? stop?.sla_target_at ?? null,
        critical_reason: stop?.critical_reason ?? null,
        pending_info_reason_category: stop?.pending_info_reason_category ?? pendingInfo.category ?? null,
        pending_info_reason_text: stop?.pending_info_reason_text ?? pendingInfo.reason ?? null,
        machine
      };
    },

    /**
     * Contrato SLA visible de una parada (Módulo 30, RF-07.4).
     *
     * Si la parada no trae motivo crítico propio, hereda el de su tarea más
     * restrictiva; la fecha límite se toma de la parada o, en su defecto, de la
     * tarea con el vencimiento más próximo (EARS 03.3).
     */
    slaContractFor(incident) {
      const contract = describeStopSlaContract(incident);
      const tasks = Array.isArray(incident?.tasks) ? incident.tasks : [];
      const candidates = [contract.due_at, ...tasks.map((task) => describeStopSlaContract(task).due_at)]
        .filter((value) => typeof value === 'string' && value !== '');
      const earliest = candidates.sort((a, b) => {
        const timeA = Date.parse(a);
        const timeB = Date.parse(b);
        return (Number.isFinite(timeA) ? timeA : Number.MAX_SAFE_INTEGER)
          - (Number.isFinite(timeB) ? timeB : Number.MAX_SAFE_INTEGER);
      })[0] ?? null;

      let reason = contract.critical_reason;
      let reasonLabel = contract.critical_reason_label;
      if (reason === null) {
        for (const task of tasks) {
          const taskContract = describeStopSlaContract(task);
          if (taskContract.critical_reason !== null) {
            reason = taskContract.critical_reason;
            reasonLabel = taskContract.critical_reason_label;
            break;
          }
        }
      }

      return {
        tier_label: contract.tier_label,
        due_at: earliest,
        critical_reason: reason,
        critical_reason_label: reasonLabel
      };
    },

    /** Hora límite efectiva en formato corto de ruta móvil. */
    formatSlaDeadline(value) {
      const date = new Date(String(value ?? ''));
      if (Number.isNaN(date.getTime())) {
        return '';
      }
      return date.toLocaleString('es-ES', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    },

    /** Clase visual del motivo crítico: sanitario rojo, contractual ámbar. */
    slaCriticalReasonClass(incident) {
      return this.slaContractFor(incident).critical_reason === 'COLD_CHAIN'
        ? 'vg-sla-reason-badge--cold'
        : 'vg-sla-reason-badge--contractual';
    },

    /**
     * Hidrata la pantalla desde la copia local cuando no hay red (`RF-02.1`).
     *
     * @returns {Promise<boolean>} `true` si había copia local del técnico.
     */
    /**
     * Resuelve las guías de cada parada desde la copia local (`D3`), con la API
     * como respaldo cuando hay red y aún no existe paquete descargado.
     *
     * La guía es una ayuda operativa: un fallo de lectura no bloquea la parada.
     */
    async loadTroubleshootingGuidesForRoute(snapshot = null) {
      const source = snapshot ?? this.offlineSnapshot;
      const resolved = {};
      const loaded = {};

      for (const incident of this.incidents) {
        const model = String(incident?.machine?.model ?? incident?.machine_model ?? '').trim();
        if (model === '') {
          continue;
        }

        const category = String(incident?.category ?? '').trim() || null;
        const machineType = incident?.machine?.machine_type ?? incident?.machine_type_snapshot ?? null;

        try {
          if (source && Array.isArray(source.troubleshooting_guides) && source.troubleshooting_guides.length > 0) {
            resolved[incident.id] = getOfflineTroubleshootingGuidesByModel(
              source,
              model,
              category,
              machineType
            );
            loaded[incident.id] = true;
          } else if (!this.isOfflineMode && !this.isBrowserOffline()) {
            resolved[incident.id] = await api.getTroubleshootingGuidesByModel(
              model,
              category,
              machineType,
              incident?.machine?.id ?? incident?.machine_id ?? null
            );
            loaded[incident.id] = true;
          }
        } catch (error) {
          // Silencio deliberado: la ruta sigue operativa sin guía.
        }
      }

      this.troubleshootingGuidesByIncident = resolved;
      this.troubleshootingGuidesLoaded = loaded;
    },

    /** Guías ya resueltas de una parada. */
    troubleshootingGuidesFor(incident) {
      return this.troubleshootingGuidesByIncident?.[incident?.id]?.guides ?? [];
    },

    /** ¿Terminó la resolución de guías de esta parada? (EARS 01.2.3) */
    hasTroubleshootingGuidesLoaded(incident) {
      return this.troubleshootingGuidesLoaded?.[incident?.id] === true;
    },

    /** Aviso sanitario a nivel de máquina que publica el servidor o la copia. */
    troubleshootingGuideWarningFor(incident) {
      return this.troubleshootingGuidesByIncident?.[incident?.id]?.sanitary_cold_warning_for_machine === true;
    },

    /**
     * Aplica en un toque la causa sugerida: abre la resolución si hace falta,
     * abre el catálogo completo cuando la causa es de otra categoría (`QA 4`) y
     * deja intactos diagnóstico y acción (`Art. V.1`, `D2`).
     */
    async applyGuideRootCause(incident, payload = {}) {
      const rootCause = payload?.rootCause ?? null;
      const rootCauseId = Number(rootCause?.id ?? 0);
      if (!(rootCauseId > 0) || !incident) {
        return;
      }

      const sameIncident = this.showResolveModal
        && Number(this.selectedIncident?.id ?? 0) === Number(incident.id);
      if (!sameIncident) {
        await this.openResolveModal(incident);
      }

      const causeCategory = String(rootCause?.category ?? '').trim().toUpperCase();
      const incidentCategory = String(incident?.category ?? '').trim().toUpperCase();
      if (causeCategory !== '' && incidentCategory !== '' && causeCategory !== incidentCategory) {
        this.showAllRootCauseCategories = true;
      }

      const cause = (Array.isArray(this.rootCauseCatalog) ? this.rootCauseCatalog : [])
        .find((entry) => Number(entry?.id) === rootCauseId);
      if (!cause) {
        this.rootCauseCatalogError = 'La causa sugerida por la guía ya no está activa en el catálogo maestro.';
        return;
      }

      this.selectedRootCauseId = rootCauseId;
      this.selectedStandardSolutionId = null;

      const preferredId = Number(rootCause?.default_solution?.id ?? 0);
      const solutions = this.availableStandardSolutions;
      const preferred = solutions.find((solution) => Number(solution?.id) === preferredId)
        ?? solutions.find((solution) => solution?.is_default === true)
        ?? solutions[0]
        ?? null;
      this.selectedStandardSolutionId = preferred ? Number(preferred.id) : null;
    },

    async hydrateOfflineRoute() {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0) || this.offlineStorage === null) {
        return false;
      }

      try {
        const snapshot = this.offlineSnapshot ?? (await this.offlineStorage.getSnapshot(technicianId));
        this.offlineValidity = evaluateSnapshotValidity(snapshot, Date.now());

        if (snapshot === null) {
          return false;
        }

        this.offlineSnapshot = snapshot;
        const envelope = snapshot.route_envelope ?? {};
        this.incidents = Array.isArray(envelope.stops)
          ? envelope.stops.map((stop) => this.normalizeOfflineStop(stop))
          : [];
        this.enabledLocations = Array.isArray(envelope.enabled_locations)
          ? envelope.enabled_locations
          : [];
        this.pendingCriticalStops = Array.isArray(envelope.pending_critical_stops_other_locations)
          ? envelope.pending_critical_stops_other_locations
          : [];

        // Módulo 28: misma copia recién leída, sin segundo viaje a IndexedDB.
        await this.loadTroubleshootingGuidesForRoute(snapshot);

        return true;
      } catch (error) {
        return false;
      }
    },

    /**
     * Encola una acción de parada con sus metadatos de sincronización (`D1`, `D5`).
     *
     * @param {Object} request
     * @returns {Promise<Object>} Mutación persistida en la bandeja local
     */
    async enqueueOfflineAction(request) {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0) || this.offlineManager === null) {
        throw new Error('No se pudo identificar tu cuenta para guardar el trabajo sin conexión.');
      }

      const incident = request?.incident ?? null;
      let machineType = String(
        incident?.machine?.machine_type ?? incident?.machine?.type ?? ''
      ).toUpperCase();

      // La ruta online no publica el tipo de máquina; la copia local sí. Sin este
      // respaldo, una caída de red justo al pausar una máquina perecedera perdería
      // la puerta del precinto y el servidor rechazaría la pausa al sincronizar.
      if (machineType === '') {
        const localStop = (this.offlineSnapshot?.route_envelope?.stops ?? []).find(
          (stop) => Number(stop?.id ?? stop?.incident_id) === Number(incident?.id)
        );
        machineType = String(localStop?.machine?.machine_type ?? '').toUpperCase();
      }

      const mutation = await this.offlineManager.enqueue({
        technicianId,
        technicianEmail: this.currentUser?.email ?? null,
        stopType: request.stopType,
        stopId: request.stopId,
        operationType: request.operationType,
        payload: request.payload ?? {},
        photoFile: request.photoFile ?? null,
        sanitarySealConfirmed: request.sanitarySealConfirmed === true,
        ticketOrOrderCode: incident?.ticket_code ?? request.ticketOrOrderCode ?? null,
        machineId: incident?.machine?.id ?? incident?.machine_id ?? null,
        machineCode: incident?.machine?.code ?? null,
        machineType: machineType === '' ? null : machineType
      });

      await this.refreshOfflineState();

      return mutation;
    },

    /**
     * Procesa la cola completa en FIFO y resume el resultado para el técnico
     * (`EARS 04.1`, `RF-05`).
     *
     * @param {{silent?: boolean}} [options={}]
     * @returns {Promise<{applied: number, conflicts: number, pending: number, interrupted: (string|null)}>}
     */
    async syncOfflineQueue(options = {}) {
      const silent = options?.silent === true;
      const technicianId = this.offlineTechnicianId();

      if (this.isSyncingOffline) {
        return { applied: 0, conflicts: 0, pending: this.offlineQueue.total, interrupted: 'already_running' };
      }

      if (!(technicianId > 0) || this.offlineManager === null) {
        return { applied: 0, conflicts: 0, pending: 0, interrupted: 'unavailable' };
      }

      if (this.isBrowserOffline()) {
        this.isOfflineMode = true;
        if (!silent) {
          this.offlineNotice = 'Sin cobertura: la cola queda guardada y se enviará automáticamente al recuperar la conexión.';
        }
        return { applied: 0, conflicts: 0, pending: this.offlineQueue.total, interrupted: 'offline' };
      }

      if (this.offlineQueue.total === 0) {
        await this.refreshOfflineState();
      }

      const pendingBefore = Math.max(1, this.offlineQueue.pending + this.offlineQueue.syncing);
      // Resoluciones que esperan sello: al confirmarse el envío se habilita de
      // inmediato el Albarán oficial A4 de la primera (`QA 4`, `EARS 03.2.2`).
      const pendingResolutionIds = this.offlineQueueItems
        .filter((item) => item?.operation_type === 'RESOLVE_INCIDENT')
        .map((item) => Number(item?.stop_id))
        .filter((id) => id > 0);
      this.isSyncingOffline = true;
      this.offlineSyncProgress = { current: 0, total: pendingBefore };

      try {
        const summary = await this.offlineManager.processOutboxQueue(technicianId);
        this.offlineSyncProgress = {
          current: Math.min(pendingBefore, summary.applied + summary.conflicts),
          total: pendingBefore
        };
        await this.refreshOfflineState();

        if (summary.conflicts > 0) {
          this.offlineNotice = `Hay ${summary.conflicts} intervención(es) en conflicto. `
            + 'Debes volcarlas al expediente antes de cerrar sesión o turno.';
          this.showOfflineTray = true;
        } else if (!silent && summary.applied > 0) {
          this.feedbackMessage = `Se han sincronizado ${summary.applied} intervención(es) con el servidor.`;
        }

        if (summary.applied > 0 && summary.conflicts === 0 && pendingResolutionIds.length > 0) {
          this.serviceSheetIncidentId = pendingResolutionIds[0];
        }

        if (summary.interrupted === 'reauth_required') {
          await this.handleReauthRequired({ technicianId });
        } else if (summary.interrupted === 'account_deactivated') {
          // EARS 06.4 / QA 5: el volcado ya archivó el trabajo como constancia de
          // auditoría; el dispositivo se libera cerrando la sesión de esa cuenta.
          this.offlineNotice = 'Tu cuenta ha sido desactivada. El trabajo pendiente se ha volcado '
            + 'como constancia de auditoría y la sesión se cierra para liberar el dispositivo.';
          store.clearSession();
        } else if (summary.interrupted === 'network') {
          this.isOfflineMode = true;
        }

        return summary;
      } catch (error) {
        if (!silent) {
          this.offlineNotice = error?.message || 'No se pudo completar la sincronización. La cola sigue guardada.';
        }

        return { applied: 0, conflicts: 0, pending: this.offlineQueue.total, interrupted: 'error' };
      } finally {
        this.isSyncingOffline = false;
      }
    },

    /** Reacciona a la recuperación o pérdida de red. */
    async handleConnectivityChange(isOnline) {
      this.isOfflineMode = !isOnline;

      if (!isOnline) {
        if (this.incidents.length === 0) {
          await this.hydrateOfflineRoute();
        }
        await this.refreshOfflineState();
        await this.restoreOfflineShiftStatus();
        this.offlineNotice = 'Estás sin conexión: tu ruta se muestra desde la copia local del dispositivo.';
        return;
      }

      this.offlineNotice = '';
      const summary = await this.syncOfflineQueue({ silent: true });
      this.syncPendingDexAudits();

      if (summary?.interrupted !== 'reauth_required') {
        await this.loadRoute();
        // Al volver la cobertura manda el servidor: el turno restaurado desde
        // la copia se contrasta y, si ya no está abierto, la puerta se cierra.
        await this.loadShiftStatus();
      }
    },

    /** Lee los eventos del motor de cola y mantiene la bandeja al día. */
    handleOfflineQueueEvent(event) {
      const detail = event?.detail ?? {};

      if (detail.type === 'reauth_required') {
        this.handleReauthRequired(detail);
      } else if (detail.type === 'queue_recovered') {
        const recovered = Array.isArray(detail.mutations) ? detail.mutations.length : 0;
        this.offlineNotice = `Se ${recovered === 1 ? 'ha' : 'han'} recuperado ${recovered} `
          + 'envío(s) que quedaron a medias en este dispositivo. La cola los reenviará al servidor.';
      } else if (detail.type === 'conflict') {
        this.offlineNotice = 'Una operación ha quedado en conflicto: vuelca el trabajo al expediente desde la bandeja.';
      } else if (detail.type === 'account_dump_completed') {
        this.offlineNotice = 'Tu cuenta ya no está activa: el trabajo pendiente se ha volcado como constancia de auditoría.';
      } else if (detail.type === 'account_dump_failed') {
        this.errorMessage = 'No se pudo volcar la cola de la cuenta desactivada. Conserva el dispositivo encendido y con cobertura.';
      }

      return this.refreshOfflineState();
    },

    /**
     * Conserva la identidad del titular de la cola cuando la sesión cadua al
     * sincronizar (`EARS 06.3`, `D4`).
     */
    async handleReauthRequired(detail = {}) {
      const technicianId = Number(detail?.technicianId ?? this.offlineTechnicianId() ?? 0);
      const snapshot = technicianId > 0 && this.offlineStorage !== null
        ? await this.offlineStorage.getSnapshot(technicianId)
        : null;

      this.offlineReauthOwner = {
        technician_id: technicianId,
        technician_name: snapshot?.technician_name ?? this.currentUser?.name ?? null,
        technician_email: snapshot?.technician_email ?? this.currentUser?.email ?? null
      };
      this.offlineNotice = 'Tu sesión ha caducado. La cola sigue intacta en el dispositivo: '
        + 'vuelve a identificarte con la misma cuenta para sincronizarla.';
      this.showOfflineTray = true;
    },

    /** Abre el formulario de acceso desde la bandeja (re-autenticación, `EARS 06.3`). */
    requestOfflineReauth() {
      this.showOfflineTray = false;
      this.loginError = this.offlineReauthOwner?.technician_email
        ? `Identifícate como ${this.offlineReauthOwner.technician_email} para sincronizar su trabajo pendiente.`
        : 'Vuelve a identificarte con la misma cuenta para sincronizar el trabajo pendiente.';

      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },

    /** Volcado de 1 toque de una transición en conflicto (`RF-05.3`, `QA 1`). */
    async dumpOfflineConflict(clientMutationId) {
      if (this.offlineManager === null || !clientMutationId) {
        return;
      }

      this.offlineDumpInProgressId = String(clientMutationId);
      this.offlineNotice = '';

      try {
        await this.offlineManager.dumpConflict(clientMutationId);
        this.feedbackMessage = 'Trabajo volcado al expediente como Nota Interna de Taller. Conflicto cerrado.';
      } catch (error) {
        this.errorMessage = error?.message || 'No se pudo volcar el conflicto al expediente. Inténtalo de nuevo.';
      } finally {
        this.offlineDumpInProgressId = '';
        await this.refreshOfflineState();
      }
    },

    /** Estado local de una parada: `''`, `PENDING` o `CONFLICT`. */
    offlineStopState(incident) {
      const stopId = Number(incident?.id ?? 0);
      const items = this.offlineQueueItems.filter(
        (item) => item?.stop_type === 'INCIDENT' && Number(item?.stop_id) === stopId
      );

      if (items.some((item) => item?.status === MUTATION_STATUS.CONFLICT)) {
        return 'CONFLICT';
      }

      return items.length > 0 ? 'PENDING' : '';
    },

    /** Etiqueta de la insignia «Pendiente de sincronizar» (`EARS 03.3.2`). */
    offlineStopBadgeLabel(incident) {
      const state = this.offlineStopState(incident);
      if (state === 'CONFLICT') return 'Conflicto sin volcar';
      if (state === 'PENDING') return 'Pendiente de sincronizar';

      return '';
    },

    /** Tono de esa insignia: semántica de aviso o de error, nunca un color nuevo. */
    offlineStopBadgeStyle(incident) {
      if (this.offlineStopState(incident) === 'CONFLICT') {
        return {
          backgroundColor: 'var(--color-error-bg)',
          borderColor: 'var(--color-error-border)',
          color: 'var(--color-error-text)'
        };
      }

      return {
        backgroundColor: 'var(--color-warning-bg)',
        borderColor: 'var(--color-warning-border)',
        color: 'var(--color-warning-text)'
      };
    },

    /** Tipo de máquina del paquete local (necesario para la puerta sanitaria). */
    offlineMachineType(incident) {
      return String(incident?.machine?.machine_type ?? incident?.machine?.type ?? '').toUpperCase();
    },

    /** ¿La operación que se va a encolar exige precinto físico in situ? (`EARS 03.4`). */
    offlineSealRequiredForPause() {
      return requiresSanitarySeal(
        this.offlinePauseOperation,
        {},
        this.offlineMachineType(this.offlinePauseIncident)
      );
    },

    /** Bloquea las operaciones que exigen red en vivo (`RF-03.2`, `D1`). */
    guardOnlineOnly(operationLabel) {
      if (!this.isOfflineMode && !this.isBrowserOffline()) {
        return true;
      }

      this.errorMessage = `${operationLabel} requiere conexión en vivo con el servidor. `
        + 'Recupera cobertura para completarla; el trabajo ya guardado en la bandeja no se pierde.';

      return false;
    },

    /**
     * Sincronización previa obligatoria antes de pausar o cerrar turno
     * (`EARS 06.2`, `QA 5`).
     *
     * @returns {Promise<boolean>} `true` si la jornada puede cambiar de estado.
     */
    async ensureOfflineQueueReadyForShift() {
      if (this.isOfflineMode || this.isBrowserOffline()) {
        this.shiftError = 'Los cambios de turno requieren conexión en vivo con el servidor.';
        return false;
      }

      await this.refreshOfflineState();

      if (this.offlineQueue.total === 0) {
        return true;
      }

      const summary = await this.syncOfflineQueue({ silent: true });
      await this.refreshOfflineState();

      if (summary?.interrupted === 'reauth_required' || this.offlineQueue.conflicts > 0) {
        this.shiftError = 'Antes de pausar o cerrar turno debes volcar al expediente las intervenciones en conflicto.';
        this.showOfflineTray = true;
        return false;
      }

      if (this.offlineQueue.total > 0) {
        this.shiftError = 'No se han podido sincronizar todas las intervenciones pendientes. Reintenta cuando recuperes cobertura.';
        this.showOfflineTray = true;
        return false;
      }

      return true;
    },

    /** Abre la pausa simplificada sin conexión (repuesto o falta de acceso). */
    openOfflinePauseModal(incident, operationType) {
      this.offlinePauseIncident = incident;
      this.offlinePauseOperation = operationType;
      this.offlinePauseCategory = '';
      this.offlinePauseReason = '';
      this.offlinePauseError = '';
      this.sanitarySealConfirmed = false;
      this.showOfflinePauseModal = true;
      this.selectedIncident = incident;
    },

    closeOfflinePauseModal() {
      this.showOfflinePauseModal = false;
      this.offlinePauseIncident = null;
      this.offlinePauseError = '';
      this.offlinePauseReason = '';
      this.sanitarySealConfirmed = false;
    },

    /** Valida y encola la pausa sin conexión (`RF-03.1.2`, `EARS 03.4`). */
    async submitOfflinePause() {
      const incident = this.offlinePauseIncident;
      const reason = this.offlinePauseReason.trim();
      const isPendingInfo = this.offlinePauseOperation === 'PAUSE_INCIDENT_PENDING_INFO';
      const minimum = isPendingInfo ? 20 : 10;

      if (isPendingInfo && !this.offlinePauseCategory) {
        this.offlinePauseError = 'Selecciona la causa tipificada de la falta de acceso o información.';
        return;
      }

      if (reason.length < minimum) {
        this.offlinePauseError = `La justificación debe tener al menos ${minimum} caracteres reales para quedar trazada (Art. V.1).`;
        return;
      }

      if (this.offlineSealRequiredForPause() && this.sanitarySealConfirmed !== true) {
        this.offlinePauseError = OFFLINE_MESSAGES.SANITARY_SEAL_REQUIRED;
        return;
      }

      if (!this.canRegisterOfflineActions) {
        this.offlinePauseError = this.offlineValidity?.errorMessage
          || 'La copia local de la ruta ha caducado: conéctate para actualizarla.';
        return;
      }

      this.isOfflinePausing = true;
      this.offlinePauseError = '';

      const payload = isPendingInfo
        ? { reason_category: this.offlinePauseCategory, reason_text: reason }
        : { pending_parts_reason: reason };

      try {
        await this.enqueueOfflineAction({
          incident,
          stopType: 'INCIDENT',
          stopId: incident.id,
          operationType: this.offlinePauseOperation,
          payload,
          sanitarySealConfirmed: this.sanitarySealConfirmed === true
        });

        incident.status = isPendingInfo ? INCIDENT_STATUSES.PENDING_INFO : INCIDENT_STATUSES.PENDING_PARTS;
        if (!isPendingInfo) {
          incident.pending_parts_reason = reason;
        }

        this.feedbackMessage = 'Pausa guardada en el dispositivo: pendiente de sincronizar.';
        this.closeOfflinePauseModal();
      } catch (error) {
        this.offlinePauseError = error?.message || 'No se pudo guardar la pausa sin conexión.';
      } finally {
        this.isOfflinePausing = false;
      }
    },

    /** Abre el comentario in situ sin conexión (`RF-03.1.5`). */
    openOfflineCommentModal(incident) {
      this.offlineCommentIncident = incident;
      this.offlineCommentText = '';
      this.offlineCommentInternal = true;
      this.offlineCommentPhoto = null;
      this.offlineCommentPhotoError = '';
      this.offlineCommentError = '';
      this.showOfflineCommentModal = true;
    },

    closeOfflineCommentModal() {
      this.showOfflineCommentModal = false;
      this.offlineCommentIncident = null;
      this.offlineCommentText = '';
      this.offlineCommentPhoto = null;
      this.offlineCommentPhotoError = '';
      this.offlineCommentError = '';
    },

    /** Captura la evidencia fotográfica del selector nativo (sin red). */
    handleOfflineCommentPhoto(event) {
      const file = event?.target?.files?.[0] ?? null;
      this.offlineCommentPhoto = file;
      this.offlineCommentPhotoError = '';
    },

    /** Encola el comentario con su cuota fotográfica (`D3`, `QA 3`). */
    async submitOfflineComment() {
      const incident = this.offlineCommentIncident;
      const text = this.offlineCommentText.trim();

      if (text.length < 3) {
        this.offlineCommentError = 'Escribe el comentario antes de guardarlo en la bandeja.';
        return;
      }

      if (!this.canRegisterOfflineActions) {
        this.offlineCommentError = this.offlineValidity?.errorMessage
          || 'La copia local de la ruta ha caducado: conéctate para actualizarla.';
        return;
      }

      this.isOfflineCommenting = true;
      this.offlineCommentError = '';

      try {
        await this.enqueueOfflineAction({
          incident,
          stopType: 'INCIDENT',
          stopId: incident.id,
          operationType: 'ADD_INCIDENT_COMMENT',
          payload: {
            comment_text: text,
            is_internal: this.offlineCommentInternal === true
          },
          photoFile: this.offlineCommentPhoto
        });

        if (incident) {
          incident.comments_count = this.commentCountOf(incident) + 1;
        }

        this.feedbackMessage = 'Comentario guardado en el dispositivo: pendiente de sincronizar.';
        this.closeOfflineCommentModal();
      } catch (error) {
        this.offlineCommentError = error?.message || 'No se pudo guardar el comentario sin conexión.';
      } finally {
        this.isOfflineCommenting = false;
      }
    },

    /**
     * Loads assigned route incidents from backend (RF-07).
     *
     * Con red guarda además la copia local de la jornada (`EARS 02.1`). Si la
     * petición cae por falta de cobertura, la vista se hidrata desde esa copia
     * en lugar de quedarse en blanco (`EARS 01.2`, `EARS 02.4`).
     */
    async loadRoute() {
      this.isLoading = true;
      this.errorMessage = '';
      try {
        // Módulo 16: el contexto oportunista viaja en la misma petición (RF-01.2). El
        // normalizador acepta el array histórico y el envoltorio, de modo que esta
        // vista sigue funcionando contra un backend sin la extensión.
        const response = await api.technician.getMyRoute({ includeOpportunisticContext: true });
        const envelope = normalizeRouteEnvelope(response);
        this.incidents = envelope.stops;
        this.enabledLocations = envelope.enabledLocations;
        this.pendingCriticalStops = envelope.pendingCriticalStops;
        this.isOfflineMode = false;
        this.offlineNotice = '';

        // La copia local se guarda con el paquete completo (preventivas, catálogo
        // y furgoneta): la ruta sola no basta para trabajar en el sótano.
        await this.refreshOfflineSnapshotFromServer();

        // Módulo 28: las guías se resuelven después de refrescar la copia para que
        // el cruce de furgoneta use el saldo vigente (D3).
        await this.loadTroubleshootingGuidesForRoute();
      } catch (err) {
        if (this.isNetworkFailure(err)) {
          this.isOfflineMode = true;
          const hydrated = await this.hydrateOfflineRoute();
          await this.restoreOfflineShiftStatus();

          if (hydrated) {
            this.offlineNotice = 'Estás sin conexión: tu ruta se muestra desde la copia local del dispositivo. '
              + 'Los cambios se enviarán al recuperar cobertura.';
          } else {
            this.errorMessage = 'No hay conexión ni copia local de tu ruta en este dispositivo. '
              + 'Conéctate una vez para descargarla.';
          }
        } else {
          this.errorMessage = err?.message || 'No se pudo sincronizar la ruta de averías. Comprueba tu conexión.';
        }
      } finally {
        this.isLoading = false;
      }
    },

    // ─────────────────────────────────────────────────────────────────────
    // Auditorías EVA-DTS `.dex` online/offline (Módulo 39, T-DEX-12)
    // ─────────────────────────────────────────────────────────────────────

    async openDexModal(incident) {
      if (typeof this.closeStopSheet === 'function') this.closeStopSheet();
      const machine = incident?.machine || null;
      if (!machine?.id) return;

      this.dexIncident = incident;
      this.dexMachine = machine;
      this.dexFile = null;
      this.dexFileName = '';
      this.dexPreview = null;
      this.dexHistory = [];
      this.dexError = '';
      this.dexSuccess = '';
      this.dexThermalAudit = null;
      this.dexSuggestedEscalation = null;
      this.showDexModal = true;

      await Promise.all([
        this.loadDexHistory(machine.id),
        this.loadPendingDexQueue()
      ]);
    },

    closeDexModal() {
      this.showDexModal = false;
      this.dexIncident = null;
      this.dexMachine = null;
      this.dexFile = null;
      this.dexFileName = '';
      this.dexPreview = null;
      this.dexError = '';
      this.dexSuccess = '';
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
        const preview = await previewDexFile(file, { role: DEX_PREVIEW_ROLES.TECHNICIAN });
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

    async submitDexAudit() {
      if (!this.dexMachine?.id || !this.dexFile || this.dexSubmitting) return;
      if (!this.dexPreview?.ok) {
        this.dexError = 'Selecciona un volcado .dex válido antes de importarlo.';
        return;
      }
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0)) {
        this.dexError = 'Inicia sesión como técnico para importar auditorías .dex.';
        return;
      }

      this.dexSubmitting = true;
      this.dexError = '';
      this.dexSuccess = '';
      const clientMutationId = createDexClientMutationId();
      const machineId = Number(this.dexMachine.id);
      let queuedPayload = null;

      try {
        const rawPayload = await readDexFileText(this.dexFile);
        const preview = await previewDexFile(this.dexFile, { role: DEX_PREVIEW_ROLES.TECHNICIAN });
        if (!preview?.ok) {
          this.dexError = preview?.errors?.[0]?.message || 'El fichero .dex no supera el pre-filtro.';
          return;
        }
        const payload = {
          raw_payload: rawPayload,
          original_filename: this.dexFileName || 'volcado.dex',
          captured_at: new Date().toISOString(),
          client_mutation_id: clientMutationId
        };
        queuedPayload = {
          client_mutation_id: clientMutationId,
          machine_id: machineId,
          machine_code: this.dexMachine.code || this.dexMachine.machine_code || null,
          captured_at: payload.captured_at,
          raw_payload: rawPayload,
          original_filename: payload.original_filename
        };

        if (this.isBrowserOffline()) {
          await this.enqueueDexAudit(queuedPayload);
          this.dexSuccess = 'Volcado .dex guardado en el dispositivo: pendiente de sincronizar.';
          await this.loadPendingDexQueue();
          return;
        }

        const response = await api.technician.importDexAudit(machineId, payload);
        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        this.applyDexImportResult(data, machineId);
      } catch (error) {
        if (queuedPayload && this.isRetryableDexFailure(error)) {
          await this.enqueueDexAudit(queuedPayload);
          this.dexSuccess = 'Sin conexión con el servidor: el volcado .dex queda en la cola local.';
          await this.loadPendingDexQueue();
        } else {
          this.dexError = error?.message || 'No se pudo importar el volcado .dex.';
        }
      } finally {
        this.dexSubmitting = false;
      }
    },

    isRetryableDexFailure(error) {
      const status = Number(error?.status ?? -1);
      const code = String(error?.code || '');
      return status === 0 || status === 401 || status >= 500 || code === 'NETWORK_ERROR' || code === 'REQUEST_TIMEOUT';
    },

    applyDexImportResult(data, machineId) {
      const audit = data?.audit || data || {};
      this.dexThermalAudit = null;
      this.dexSuggestedEscalation = null;
      if (data?.has_thermal_alert === true || audit.has_thermal_alert === true) {
        this.dexThermalAudit = audit;
        this.dexSuggestedEscalation = data?.suggested_escalation_payload || null;
      }
      this.dexSuccess = data?.idempotent_replay === true
        ? 'Volcado ya registrado: replay idempotente confirmado.'
        : 'Auditoría .dex importada correctamente.';
      this.loadDexHistory(machineId);
    },

    async loadDexHistory(machineId) {
      const id = Number(machineId);
      if (!(id > 0)) return;
      if (this.isBrowserOffline()) return;

      this.dexLoading = true;
      try {
        const response = await api.technician.getDexAudits(id);
        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        this.dexHistory = Array.isArray(data?.audits) ? data.audits : [];
      } catch (error) {
        if (!this.isRetryableDexFailure(error)) {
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

    async attachDexInternalNote(audit) {
      const target = audit || this.dexThermalAudit;
      const incidentId = Number(this.dexIncident?.id || 0);
      if (!(incidentId > 0) || !target) return;
      if (this.isBrowserOffline()) {
        this.dexError = 'La nota interna exige conexión para quedar en el hilo del ticket.';
        return;
      }

      const suggestion = this.dexSuggestedEscalation || this.dexSuggestedFor(target);
      this.dexSubmitting = true;
      this.dexError = '';
      this.dexSuccess = '';
      try {
        await api.technician.addComment(incidentId, {
          comment_text: suggestion?.internal_note || this.dexSuggestedFor(target).internal_note,
          is_internal: true
        });
        this.dexSuccess = 'Nota interna del .dex añadida al ticket activo.';
      } catch (error) {
        this.dexError = error?.message || 'No se pudo añadir la nota interna al ticket.';
      } finally {
        this.dexSubmitting = false;
      }
    },

    openDexOpportunistic(audit) {
      const target = audit || this.dexThermalAudit;
      if (!target || !this.dexIncident?.machine?.id) return;
      const suggestion = this.dexSuggestedEscalation || this.dexSuggestedFor(target);
      const locationId = Number(this.dexIncident?.location?.id ?? this.dexIncident?.location_id ?? 0);
      if (!(locationId > 0)) {
        this.dexError = 'La parada no tiene una sede habilitada para el alta oportunista.';
        return;
      }

      this.opportunisticDexContext = {
        machine_id: Number(this.dexIncident.machine.id),
        dex_audit_id: Number(target.id || 0) || null,
        breakdown_category: suggestion?.breakdown_category || 'TEMPERATURE_COLD',
        internal_note: suggestion?.internal_note || this.dexSuggestedFor(target).internal_note
      };
      this.showDexModal = false;
      this._dexOpeningOpportunistic = true;
      this.openOpportunisticModal({
        location_id: locationId,
        location: this.dexIncident.location
      });
    },

    ensureDexQueue() {
      if (!this.dexQueue) {
        this.dexQueue = new DexAuditOfflineQueue();
      }
      return this.dexQueue;
    },

    /** Cola USAGE_WEAR del técnico; se comparte con `TechnicianPreventiveRouteTab` si existe. */
    ensureUsageWearQueue() {
      if (!this.usageWearQueue) {
        this.usageWearQueue = new UsageWearOfflineQueue();
      }
      return this.usageWearQueue;
    },

    async loadPendingDexQueue() {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0)) {
        this.pendingDexMutations = [];
        return;
      }
      try {
        this.pendingDexMutations = await this.ensureDexQueue().list(technicianId);
      } catch (error) {
        this.pendingDexMutations = [];
        this.dexSyncError = error?.message || 'No se pudo leer la cola offline de auditorías .dex.';
      }
    },

    async enqueueDexAudit(record) {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0)) {
        throw new Error('Inicia sesión como técnico para guardar la auditoría .dex.');
      }
      const sequence = Date.now() * 1000 + (Number(this.dexQueueSequence || 0) % 1000);
      this.dexQueueSequence = (Number(this.dexQueueSequence || 0) + 1) % 1000;
      return this.ensureDexQueue().enqueue({
        actor_id: technicianId,
        actor_role: DEX_PREVIEW_ROLES.TECHNICIAN,
        sequence_order: sequence,
        ...record
      });
    },

    async syncPendingDexAudits() {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0)) return;
      if (this.isBrowserOffline()) {
        this.dexSyncError = 'Sin conexión. Las auditorías .dex seguirán guardadas en la cola offline.';
        return;
      }
      if (this.isSyncingDex) return;

      this.isSyncingDex = true;
      this.dexSyncError = '';
      this.dexSyncMessage = '';
      try {
        const summary = await this.ensureDexQueue().replay(technicianId, (item) => api.technician.importDexAudit(
          item.machine_id,
          {
            raw_payload: item.raw_payload,
            original_filename: item.original_filename,
            captured_at: item.captured_at,
            client_mutation_id: item.client_mutation_id,
            ...item.local_links
          }
        ));

        const parts = [];
        if (summary.applied > 0) parts.push(`${summary.applied} importada(s)`);
        if (summary.replayed > 0) parts.push(`${summary.replayed} replay(s)`);
        if (summary.duplicates > 0) parts.push(`${summary.duplicates} duplicada(s)`);
        if (summary.conflicts > 0) parts.push(`${summary.conflicts} conflicto(s)`);
        if (summary.interrupted) {
          this.dexSyncError = 'La sincronización .dex se interrumpió; los volcados siguen en la cola local.';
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
          api.technician.dumpDexAuditConflict({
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

    /**
     * Abre el catálogo oportunista de una sede (toque 1 del flujo, RNF-02).
     *
     * @param {{location_id?: number, location?: Object}|null} source Sede habilitada o parada de la ruta.
     */
    openOpportunisticModal(source = null) {
      if (typeof this.closeStopSheet === 'function') this.closeStopSheet();
      // Reclamar una máquina fuera de la ruta exige verificar la titularidad en
      // vivo (`RF-03.2`, `D1`, Art. V.3).
      if (!this.guardOnlineOnly('Registrar una avería oportunista')) {
        return;
      }
      if (this._dexOpeningOpportunistic !== true) {
        this.opportunisticDexContext = null;
      }
      this._dexOpeningOpportunistic = false;

      const locationId = Number(
        source?.location_id ?? source?.location?.id ?? this.enabledLocations[0]?.location_id ?? 0
      );

      if (!(locationId > 0)) {
        return;
      }

      this.opportunisticLocation = this.enabledLocations.find(
        (location) => Number(location.location_id) === locationId
      ) || {
        location_id: locationId,
        location_name: source?.location?.name ?? source?.location_name ?? 'la sede actual'
      };
      this.showOpportunisticModal = true;
    },

    /**
     * Cierra el modal y refresca la ruta: el alta o la asunción cambian la hoja y la
     * ventana de gracia de la sede (RF-01.2).
     */
    async handleOpportunisticClosed() {
      this.showOpportunisticModal = false;
      this.opportunisticDexContext = null;
      await this.loadRoute();
    },

    /**
     * Texto de la tarjeta temporal «Sede recién visitada» (RF-01.2).
     *
     * @param {Object} location Sede habilitada por ventana de gracia.
     * @returns {string}
     */
    graceWindowLabel(location) {
      const minutes = graceRemainingMinutes(location);
      if (minutes <= 0) {
        return 'Sede recién visitada · ventana de gracia agotada';
      }

      return `Sede recién visitada · disponible ${minutes} min más`;
    },

    /**
     * Aplica el enlace entrante de una asignación (Módulo 15, RF-TG-08).
     *
     * Reglas: se aplica una sola vez; compara el ticket sin distinguir
     * mayúsculas; si la parada ya no está en la ruta avisa con un mensaje
     * explícito en lugar de dejar al técnico mirando una lista vacía; y el
     * desplazamiento y el resalte son opcionales para que la lógica se pueda
     * certificar sin navegador.
     */
    /** Sección activa: normaliza 'metrics' dentro de 'more' (`Q1`). */
    selectSection(section) {
      if (section === 'metrics') {
        this.activeSection = 'more';
        this.showMetricsInMore = true;
        this.scrollMetricsPanelIntoView();
        return;
      }
      this.showMetricsInMore = false;
      this.activeSection = ['route', 'preventive', 'van', 'more'].includes(section) ? section : 'route';
    },

    /** Expands «Mis Métricas» and brings the panel into view (H-47-UI-10). */
    toggleMetricsInMore() {
      this.showMetricsInMore = !this.showMetricsInMore;
      if (this.showMetricsInMore) {
        this.scrollMetricsPanelIntoView();
      }
    },

    scrollMetricsPanelIntoView() {
      const scroll = () => {
        const panel = this.$refs && this.$refs.metricsPanel;
        if (panel && typeof panel.scrollIntoView === 'function') {
          panel.scrollIntoView({ block: 'start' });
        }
      };
      if (typeof this.$nextTick === 'function') {
        this.$nextTick(scroll);
      } else {
        scroll();
      }
    },

    /** Hoja contextual «Más» de la parada; cierra la de pausa (`QA-14`). */
    openStopMoreSheet(incident) {
      if (!incident) return;
      this.showShiftSheet = false;
      this.sheetIncident = incident;
      this.activeStopSheet = 'more';
    },

    /** Hoja unificada «Pausar»; cierra la de Más (`QA-14`). */
    openStopPauseSheet(incident) {
      if (!incident) return;
      this.showShiftSheet = false;
      this.sheetIncident = incident;
      this.activeStopSheet = 'pause';
    },

    closeStopSheet() {
      this.activeStopSheet = null;
      this.sheetIncident = null;
    },

    openShiftSheet() {
      this.closeStopSheet();
      this.showShiftSheet = true;
    },

    closeShiftSheet() {
      this.showShiftSheet = false;
    },

    /** Resumen emitido por `TechnicianVanStockPanel` (`QA-7`). */
    handleVanSummaryUpdated(summary = {}) {
      const hasActiveKey = Object.prototype.hasOwnProperty.call(summary, 'active_dispatched_order')
        || Object.prototype.hasOwnProperty.call(summary, 'has_active_order');
      this.vanSummary = {
        loaded: hasActiveKey,
        activeOrder: Boolean(summary.active_dispatched_order ?? summary.has_active_order),
        pendingDeliveries: Number(
          summary.pending_workshop_deliveries_count ?? summary.pendingWorkshopDeliveriesCount
        ) || 0
      };
    },

    /** ¿Parada CRITICAL o de cadena de frío aún pendiente de iniciar? (`QA-10`). */
    isPendingCriticalStop(incident) {
      const status = normalizeIncidentStatus(incident?.status);
      if (status !== INCIDENT_STATUSES.ASSIGNED) return false;
      if (isCriticalUrgency(incident?.urgency)) return true;
      if (String(incident?.category ?? '').toUpperCase() === 'TEMPERATURE_COLD') return true;
      const machineType = String(
        incident?.machine?.machine_type ?? incident?.machine_type_snapshot ?? ''
      ).toUpperCase();
      return PERISHABLE_MACHINE_TYPES.includes(machineType);
    },

    /** Acento crítico de tarjeta para urgencia CRITICAL o cadena de frío. */
    isCriticalCard(incident) {
      if (isCriticalUrgency(incident?.urgency)) return true;
      if (String(incident?.category ?? '').toUpperCase() === 'TEMPERATURE_COLD') return true;
      const machineType = String(
        incident?.machine?.machine_type ?? incident?.machine_type_snapshot ?? ''
      ).toUpperCase();
      return PERISHABLE_MACHINE_TYPES.includes(machineType);
    },

    /** Salto de un toque a la primera parada crítica pendiente (`QA-10`). */
    scrollToPendingCriticalStop() {
      const stops = Array.isArray(this.pendingCriticalRouteStops) ? this.pendingCriticalRouteStops : [];
      const target = stops[0];
      if (!target) return;
      if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
      const element = document.getElementById(`technician-stop-${target.id}`);
      if (element && typeof element.scrollIntoView === 'function') {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },

    applyDeepLink() {
      if (this.deepLinkHandled) return;

      const ticket = String(this.initialTicketCode || '').trim();
      this.deepLinkHandled = true;
      if (ticket === '') return;

      const target = this.incidents.find(
        inc => String(inc?.ticket_code || '').toUpperCase() === ticket.toUpperCase()
      );

      if (!target) {
        this.deepLinkNotice = `El expediente ${ticket} ya no está en tu ruta. Puede haberse resuelto, cancelado o reasignado.`;
        return;
      }

      this.deepLinkNotice = '';
      // QA-13: la parada enlazada siempre aterriza en Ruta y sin filtro que la oculte.
      this.activeSection = 'route';
      this.showMetricsInMore = false;
      if (typeof this.filterStatus === 'string' && this.filterStatus !== 'ALL') {
        const visible = Array.isArray(this.filteredIncidents) ? this.filteredIncidents : this.incidents;
        if (!visible.some((inc) => String(inc?.id) === String(target.id))) {
          this.filterStatus = 'ALL';
        }
      }
      this.highlightedIncidentId = target.id;

      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
        this.$nextTick(() => {
          const element = document.getElementById(`technician-stop-${target.id}`);
          if (element && typeof element.scrollIntoView === 'function') {
            element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        });
      }

      // El resalte es una pista, no un estado: se apaga solo para que la tarjeta
      // vuelva a leerse como las demás.
      const timer = setTimeout(() => {
        this.highlightedIncidentId = null;
      }, 2500);
      if (timer && typeof timer.unref === 'function') timer.unref();
    },

    /**
     * Technician login handler (RF-04).
     */
    async handleInternalLogin() {
      // El acceso inicial exige red en vivo (`D1`); sin ella solo cabe reutilizar
      // una sesión ya restaurada en el dispositivo.
      if (this.isBrowserOffline()) {
        this.loginError = 'Necesitas conexión a la red para identificarte. La sesión ya abierta sigue funcionando sin cobertura.';
        return;
      }

      if (!this.loginEmail.trim() || !this.loginPassword.trim()) {
        this.loginError = 'Por favor, introduce correo electrónico y contraseña.';
        return;
      }

      this.loginError = '';
      this.isLoggingIn = true;

      try {
        const response = await api.auth.internalLogin(this.loginEmail.trim(), this.loginPassword);
        if (response?.user?.role !== 'TECHNICIAN') {
          store.clearSession();
          this.loginError = 'Acceso denegado: Esta vista es exclusiva para Técnicos de Campo.';
          return;
        }

        // EARS 06.3 y Art. V.4: la cola pendiente pertenece a UN técnico. Si el
        // dispositivo guarda trabajo de otro operario, no se mezcla ni se envía
        // con credenciales ajenas: se nombra al titular que debe entrar.
        const queueOwnerId = Number(this.offlineReauthOwner?.technician_id ?? 0);
        if (queueOwnerId > 0 && Number(response.user.id) !== queueOwnerId) {
          const ownerEmail = this.offlineReauthOwner?.technician_email
            || this.offlineReauthOwner?.technician_name
            || 'el técnico titular de la cola';
          store.clearSession();
          this.loginError = `Este dispositivo tiene trabajo sin sincronizar de ${ownerEmail}. `
            + 'Identifícate con esa misma cuenta para enviarlo antes de cambiar de usuario.';
          return;
        }

        store.setInternalSession(response.user, response.token, response.chat_token);
        this.loginEmail = '';
        this.loginPassword = '';
        this.offlineReauthOwner = null;
        // La sesión anterior deja de ser la del dispositivo en este instante
        // (`M3`): lo suyo se purga si ya no tiene trabajo pendiente.
        await this.purgeLocalSessions();
        await this.loadRoute();
        // El turno activo del servidor se hidrata ya en el acceso: si la
        // cobertura cae después, la copia local puede restaurarlo sin esperar
        // a una recarga (`EARS 03.1`).
        await this.loadShiftStatus();

        if (this.offlineQueue.total > 0) {
          await this.syncOfflineQueue({ silent: false });
        }
        // El enlace del mensaje ya estaba en la URL: se aplica después del
        // acceso, que es el único momento en que la ruta es visible.
        this.applyDeepLink();
      } catch (err) {
        this.loginError = err?.message || 'Credenciales incorrectas o usuario técnico inactivo.';
      } finally {
        this.isLoggingIn = false;
      }
    },

    /**
     * Cierra la sesión del técnico sin dejar trabajo atrapado (`EARS 06.1`, `EARS 06.5`).
     *
     * Con acciones pendientes o en conflicto la salida se bloquea y se abre la
     * bandeja con el recuento exacto. Sin cola se borra la copia local del técnico
     * —paradas, catálogos y bandeja— y el dispositivo queda limpio para otro turno
     * (Art. V.4).
     */
    async handleLogout() {
      await this.refreshOfflineState();

      const technicianId = this.offlineTechnicianId();
      let pendingDex = 0;
      let pendingUsageWear = 0;
      if (technicianId > 0) {
        try {
          // Solo los PENDING bloquean: un CONFLICT ya rechazado puede no ser
          // volcable (p. ej. fuera de zona) y no debe atrapar al técnico.
          pendingDex = (await this.ensureDexQueue().list(technicianId, [DEX_AUDIT_PENDING])).length;
        } catch (error) {
          // Sin IndexedDB no se puede certificar la cola; el cierre sigue.
        }
        try {
          pendingUsageWear = (await this.ensureUsageWearQueue().list(
            technicianId,
            [USAGE_WEAR_PENDING]
          )).length;
        } catch (error) {
          // La cola de desgaste tampoco puede impedir certificar el cierre.
        }
      }

      if (this.offlineQueue.total > 0 || pendingDex > 0 || pendingUsageWear > 0) {
        const pending = this.offlineQueue.pending + this.offlineQueue.syncing;
        this.errorMessage = `No puedes cerrar sesión: ${this.offlineQueue.total + pendingDex + pendingUsageWear} operación(es) `
          + `sin sincronizar (${pending} pendiente(s), ${this.offlineQueue.conflicts} en conflicto, ${pendingDex} .dex sin enviar, ${pendingUsageWear} de desgaste sin enviar). `
          + 'Sincroniza y vuelca los conflictos antes de salir.';
        this.showOfflineTray = true;
        return;
      }

      try {
        if (technicianId > 0 && this.offlineStorage !== null) {
          await this.offlineStorage.clearTechnician(technicianId);
        }
      } catch (error) {
        // La sesión se cierra igualmente: sin la cuenta, la copia local no sirve.
      }

      try {
        if (technicianId > 0) {
          // PR25-07: se purga todo, incluidos los conflictos ya rechazados;
          // estos no bloquean porque pueden no ser volcables.
          await this.ensureDexQueue().clear(technicianId);
          await this.ensureUsageWearQueue().clear(technicianId);
          this.pendingDexMutations = [];
          this.dexSyncError = '';
        }
      } catch (error) {
        // La sesión se cierra igualmente: la limpieza local es best-effort.
      }

      store.clearSession();
      this.offlineSnapshot = null;
      this.offlineQueueItems = [];
      this.offlineQueue = { pending: 0, syncing: 0, conflicts: 0, total: 0, photoCount: 0, photoBytes: 0 };
      this.incidents = [];
      this.feedbackMessage = '';
      this.errorMessage = '';
      this.offlineNotice = '';
      this.showOfflineTray = false;
    },

    isAssigned(incident) {
      return normalizeIncidentStatus(incident?.status) === INCIDENT_STATUSES.ASSIGNED;
    },
    isInProgress(incident) {
      return normalizeIncidentStatus(incident?.status) === INCIDENT_STATUSES.IN_PROGRESS;
    },
    isPendingParts(incident) {
      return normalizeIncidentStatus(incident?.status) === INCIDENT_STATUSES.PENDING_PARTS;
    },
    cardBorderLeft(incident) {
      // La parada pausada lleva el filo ámbar técnico (RNF-04): se lee como "en
      // espera de la sede", no como una avería crítica pendiente de intervención.
      if (isPendingInfoStatus(incident?.status)) return '3px solid var(--color-warning)';
      const urg = normalizeUrgency(incident?.urgency);
      if (urg === URGENCY_LEVELS.CRITICAL) return '3px solid var(--color-urgency-critical)';
      if (urg === URGENCY_LEVELS.HIGH) return '3px solid var(--color-warning)';
      return '3px solid var(--color-hairline)';
    },

    /**
     * Etiqueta de trazabilidad oportunista de la tarjeta (Módulo 16, RF-06.4).
     *
     * El puente es obligatorio: la plantilla compilada resuelve las llamadas
     * contra la instancia (`_ctx`), no contra el ámbito del módulo. Importar el
     * helper sin exponerlo aquí dejaba la vista en blanco con «is not a
     * function» en cuanto había una avería que pintar.
     *
     * @param {Object} incident
     * @returns {string|null}
     */
    opportunisticModeLabel(incident) {
      return resolveOpportunisticModeLabel(incident);
    },

    /**
     * Tono del chip de disponibilidad del repuesto en la furgoneta (Módulo 23, QA 3).
     *
     * `READY_IN_VAN` afirma cobertura completa; `SHARED_IN_VAN` avisa de que el
     * saldo se comparte con otras averías del mismo técnico. Es una lectura: el
     * técnico no cambia nada al pulsarla porque no es un control.
     */
    vanStockReadinessChipClass(status) {
      return String(status || '') === 'SHARED_IN_VAN'
        ? 'vg-chip vg-chip-warning'
        : 'vg-chip vg-chip-success';
    },

    /**
     * Starts or resumes intervention on an incident (RF-07 / EARS 7.1, 7.3).
     * @param {Object} incident
     */
    async startIntervention(incident) {
      if (this.actionInProgressId) return;

      // La recarga sin red puede terminar antes que la consulta de turno: si la
      // vista aún no sabe nada, la copia local decide antes de bloquear la
      // parada asignada (`EARS 03.1`).
      if (this.shiftStatus === 'OFF_SHIFT') {
        await this.restoreOfflineShiftStatus();
      }

      if (this.shiftStatus !== 'ON_SHIFT') {
        const msg = this.shiftStatus === 'MEAL_BREAK'
          ? 'No puedes iniciar una intervención mientras estás en pausa de comida. Reanuda tu turno primero.'
          : 'Debes iniciar tu turno antes de comenzar una intervención.';
        this.errorMessage = msg;
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }

      this.actionInProgressId = incident.id;
      this.feedbackMessage = '';
      this.errorMessage = '';

      // Sin cobertura la acción se guarda con su instante real y se refleja al
      // instante en la parada local (`EARS 03.1`, `EARS 03.3.2`).
      if (this.isOfflineMode || this.isBrowserOffline()) {
        await this.queueStartOffline(incident);
        this.actionInProgressId = null;
        return;
      }

      try {
        const res = await api.technician.startIncident(incident.id);
        const startedAt = res?.data?.started_at || new Date().toISOString();

        // Update local object immediately for smooth responsive mobile UX
        incident.status = INCIDENT_STATUSES.IN_PROGRESS;
        incident.started_at = startedAt;

        this.feedbackMessage = 'Intervención iniciada en máquina ' + (incident.machine?.code || incident.ticket_code) + '.';
        this.$emit('started', { incidentId: incident.id, startedAt });
      } catch (err) {
        // Una caída de red en el umbral de la máquina no pierde la pulsación:
        // se convierte en la primera operación de la cadena local (`QA 4`).
        if (this.isNetworkFailure(err)) {
          await this.queueStartOffline(incident);
        } else {
          this.errorMessage = err?.message || 'Error al iniciar la intervención. Revisa el estado de la máquina.';
        }
      } finally {
        this.actionInProgressId = null;
      }
    },

    /** Encola el inicio/reanudación de una intervención (`D1`, `D5`). */
    async queueStartOffline(incident) {
      try {
        await this.enqueueOfflineAction({
          incident,
          stopType: 'INCIDENT',
          stopId: incident.id,
          operationType: 'START_INCIDENT',
          payload: {}
        });

        const startedAt = new Date().toISOString();
        incident.status = INCIDENT_STATUSES.IN_PROGRESS;
        incident.started_at = startedAt;
        this.feedbackMessage = 'Intervención iniciada sin conexión: pendiente de sincronizar.';
        this.$emit('started', { incidentId: incident.id, startedAt, offline: true });
      } catch (error) {
        this.errorMessage = error?.message || 'No se pudo guardar el inicio de la intervención sin conexión.';
      }
    },

    /**
     * Opens the read-only machine incident history modal (RF-07 / EARS H.1).
     * @param {Object} incident Route incident carrying the machine payload.
     */
    openMachineHistoryModal(incident) {
      if (typeof this.closeStopSheet === 'function') this.closeStopSheet();
      if (!incident?.machine?.id) return;
      this.historyMachine = incident.machine;
      this.showMachineHistoryModal = true;
    },

    /**
     * Abre el buscador de actas APPCC sin depender de una parada de la ruta.
     * El modal permite localizar cualquier máquina por su código (QA 3.1).
     */
    openSpoilageActsLookup() {
      this.historyMachine = null;
      this.showMachineHistoryModal = true;
    },

    closeMachineHistoryModal() {
      this.showMachineHistoryModal = false;
      this.historyMachine = null;
    },

    /**
     * Abre el listado transversal de cuarentenas activas. Cualquier técnico
     * activo puede localizar una máquina ajena a su ruta y certificar su
     * reapertura (C2), sin recibir actas ni importes.
     */
    openSanitaryQuarantineList() {
      this.showSanitaryQuarantineListModal = true;
    },

    closeSanitaryQuarantineList() {
      this.showSanitaryQuarantineListModal = false;
    },

    /**
     * Convierte una cuarentena del listado en la máquina del modal APPCC. El
     * modal vuelve a verificar estado y averías abiertas antes de habilitar el
     * envío, por lo que el listado no sustituye las guardas del servidor.
     *
     * @param {Object} machine Entrada de `/api/sanitary-quarantines/active`.
     */
    openSpoilageLiftFromQuarantine(machine) {
      const machineId = Number(machine?.machine_id ?? machine?.id ?? 0);
      if (!(machineId > 0) || machine?.has_open_incident === true) {
        this.errorMessage = 'No se pudo identificar una cuarentena levantable.';
        return;
      }

      this.showSanitaryQuarantineListModal = false;
      this.spoilageMachine = {
        id: machineId,
        code: String(machine.machine_code || machine.code || ''),
        model: String(machine.machine_model || machine.model || ''),
        machine_type: String(machine.machine_type || ''),
        location_name: String(machine.location_name || '')
      };
      this.spoilageIncidentId = machine.open_incident_id ?? null;
      this.showSpoilageLiftModal = true;
    },

    /**
     * Abre el Acta de Merma APPCC de la parada (Módulo 29, RF-01, C1).
     *
     * La ruta no publica `sanitary_status`, solo la puerta sanitaria del cierre;
     * por eso el modal confirma en el servidor si la máquina sigue en cuarentena
     * y si conserva alguna avería abierta antes de habilitar el levantamiento.
     * @param {Object} incident Parada de la ruta.
     */
    openSpoilageLiftModal(incident) {
      const machineId = Number(incident?.machine?.id ?? incident?.machine_id ?? 0);
      if (!(machineId > 0)) {
        this.errorMessage = 'No se pudo identificar la máquina para tramitar el acta de merma.';
        return;
      }

      this.spoilageMachine = {
        ...(incident.machine || {}),
        id: machineId,
        machine_type: incident?.machine?.machine_type || incident?.machine_type_snapshot || ''
      };
      this.spoilageIncidentId = incident?.id ?? null;
      this.showSpoilageLiftModal = true;
    },

    closeSpoilageLiftModal() {
      this.showSpoilageLiftModal = false;
      this.spoilageMachine = null;
      this.spoilageIncidentId = null;
    },

    /**
     * El acta ya está emitida: la ruta se recarga para retirar la cuarentena de
     * la parada y se conserva el acuse en el aviso de la vista.
     */
    handleSpoilageLifted(result) {
      const record = result?.spoilage_record || {};
      this.feedbackMessage = record.record_code
        ? `Acta ${record.record_code} emitida: cuarentena levantada y máquina restituida a servicio.`
        : 'Acta de merma emitida: cuarentena levantada y máquina restituida a servicio.';
      this.loadRoute();
    },

    /** Abre el Acta Oficial A4 sin importes (QA 3, Art. V.4). */
    openSpoilageOfficialAct(recordId) {
      const id = Number(recordId);
      if (!(id > 0)) {
        return;
      }
      this.showSpoilageLiftModal = false;
      this.showMachineHistoryModal = false;
      this.spoilageOfficialActRecordId = id;
      this.showSpoilageOfficialActModal = true;
    },

    closeSpoilageOfficialAct() {
      this.showSpoilageOfficialActModal = false;
      this.spoilageOfficialActRecordId = null;
    },

    /** Abre el respaldo SAT de retirada de lote sobre la máquina de la parada. */
    openBatchRecallBackup(incident) {
      const machineId = Number(incident?.machine?.id ?? incident?.machine_id ?? 0);
      if (!(machineId > 0)) return;

      this.batchRecallIncident = incident || null;
      this.batchRecallMachine = {
        id: machineId,
        code: incident?.machine?.code || incident?.machine_code || '',
        machine_code: incident?.machine?.code || incident?.machine_code || '',
        machine_type: incident?.machine?.machine_type || incident?.machine_type || 'COMBO',
        location_name: incident?.location?.name || incident?.location_name || ''
      };
      // La ruta ya trae la evidencia del aviso: se referencia sin pedir otra foto.
      this.batchRecallPhotoReference = String(incident?.photo_path || '').trim();
      this.showBatchRecallBackupModal = true;
    },

    handleBatchRecallBackupCompleted(result) {
      const recordCode = String(result?.spoilage_record?.record_code || '').trim();
      this.feedbackMessage = recordCode
        ? `Retirada de lote registrada. Acta APPCC ${recordCode}.`
        : 'Retirada de lote registrada.';
      this.showBatchRecallBackupModal = false;
      this.batchRecallIncident = null;
      this.batchRecallMachine = null;
      this.batchRecallPhotoReference = '';
      this.loadRoute();
    },

    /**
     * Contador total de mensajes de una parada para la insignia de conversación
     * (RF-01.1). El técnico contabiliza públicos y notas internas de taller.
     *
     * @param {Object} incident Parada de la ruta.
     * @returns {number} Entero no negativo; 0 si la parada aún no tiene hilo.
     */
    commentCountOf(incident) {
      const parsed = Number.parseInt(incident?.comments_count, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    },

    /**
     * Abre el hilo de conversación de la parada pulsada (RF-01.2). El modal se
     * monta con el canal 'TECHNICIAN': muestra notas internas con distintivo
     * ámbar y publica en modo 'Nota Interna de Taller' por defecto (RF-02.3,
     * RF-03.3).
     *
     * @param {Object} incident Parada de la ruta.
     */
    openCommentsModal(incident) {
      if (!incident) return;

      // El hilo online requiere red; sin cobertura se publica la nota in situ
      // con la misma garantía de cola y cuota fotográfica (`RF-03.1.5`, `D3`).
      if (this.isOfflineMode || this.isBrowserOffline()) {
        this.openOfflineCommentModal(incident);
        return;
      }

      this.selectedCommentIncident = incident;
      this.showCommentsModal = true;
    },

    closeCommentsModal() {
      this.showCommentsModal = false;
      this.selectedCommentIncident = null;
    },

    /**
     * Refresco inmediato del contador de la parada tras publicar un mensaje
     * (RF-03.4): usa el total exacto del hilo devuelto por el servidor y, si no
     * llegara, incrementa el valor actual en una unidad sin recargar la ruta.
     *
     * @param {Object|null} threadDto DTO del hilo emitido por el modal.
     */
    onCommentAdded(threadDto) {
      const incidentId = this.selectedCommentIncident?.id ?? null;
      if (incidentId === null) return;

      const target = this.incidents.find(inc => inc.id === incidentId);
      if (!target) return;

      const reportedTotal = Number.parseInt(threadDto?.pagination?.total_comments, 10);
      target.comments_count = Number.isFinite(reportedTotal)
        ? reportedTotal
        : this.commentCountOf(target) + 1;
    },

    /**
     * Opens the Pause Modal for missing replacement parts (RF-07 / EARS 7.2).
     * @param {Object} incident
     */
    openPauseModal(incident) {
      if (typeof this.closeStopSheet === 'function') this.closeStopSheet();
      // Sin red el modal estructurado de repuestos no puede consultar el catálogo
      // ni confirmar piezas: se usa el formulario local equivalente (`RF-03.1.2`).
      if (this.isOfflineMode || this.isBrowserOffline()) {
        this.openOfflinePauseModal(incident, 'PAUSE_INCIDENT_PARTS');
        return;
      }

      this.selectedIncident = incident;
      this.pauseReason = incident.pending_parts_reason || '';
      this.pauseError = '';
      this.showPauseModal = true;
    },

    closePauseModal() {
      this.showPauseModal = false;
      this.selectedIncident = null;
      this.pauseReason = '';
      this.pauseError = '';
    },

    /**
     * Handler invoked when TechnicianSparePartsPauseModal completes structured pause (RF-REP-03, RF-REP-04).
     * @param {Object} event
     */
    handleIncidentPaused(event) {
      if (this.selectedIncident) {
        this.selectedIncident.status = INCIDENT_STATUSES.PENDING_PARTS;
        this.selectedIncident.pending_parts_reason = event?.payload?.is_out_of_catalog
          ? event?.payload?.custom_part_description
          : 'Repuestos solicitados de catálogo';
      }
      this.feedbackMessage = 'Avería pausada en espera de repuesto.';
      this.$emit('paused', event);
      this.closePauseModal();
      this.loadRoute();
    },

    /**
     * True si la parada está pausada esperando información de la sede (RF-05.5).
     * @param {Object} incident
     * @returns {boolean}
     */
    isPendingInfo(incident) {
      return isPendingInfoStatus(incident?.status);
    },

    /**
     * True si la sede ya respondió dentro de la pausa vigente (RF-05.6).
     *
     * La marca llega derivada en `site_response_since_pause`: es `true` cuando existe
     * un comentario público de la sede posterior al inicio de la pausa. El mensaje
     * informa —nunca despausa: la pausa sólo la cierra el propio técnico con la
     * reanudación in situ o el coordinador desde central (enmienda del Product Owner,
     * 2026-10-11).
     * @param {Object} incident
     * @returns {boolean}
     */
    hasSiteResponseSincePause(incident) {
      return incident?.site_response_since_pause === true
        || incident?.site_response_since_pause === 1
        || incident?.site_response_since_pause === '1';
    },

    /**
     * True si la parada admite la pausa por bloqueo imputable a la sede (RF-01.1):
     * sólo desde asignada, en curso o pendiente de repuesto. Un expediente terminal
     * o una pausa ya viva (doble pausa) nunca ofrecen el botón.
     * @param {Object} incident
     * @returns {boolean}
     */
    canPausePendingInfo(incident) {
      const status = normalizeIncidentStatus(incident?.status);
      return status === INCIDENT_STATUSES.ASSIGNED
        || status === INCIDENT_STATUSES.IN_PROGRESS
        || status === INCIDENT_STATUSES.PENDING_PARTS;
    },

    /**
     * Abre el modal de pausa por falta de acceso (RF-01.2, RF-01.3, RNF-03).
     * @param {Object} incident Parada de la ruta.
     */
    openPendingInfoPauseModal(incident) {
      if (!incident) return;
      if (typeof this.closeStopSheet === 'function') this.closeStopSheet();

      // Sin red se usa el formulario local con la misma causa tipificada y el
      // umbral de 20 caracteres reales del Art. V.1 (`RF-03.1.2`).
      if (this.isOfflineMode || this.isBrowserOffline()) {
        this.openOfflinePauseModal(incident, 'PAUSE_INCIDENT_PENDING_INFO');
        return;
      }

      this.pendingInfoIncident = incident;
      this.pendingInfoResumeError = '';
      this.showPendingInfoPauseModal = true;
    },

    closePendingInfoPauseModal() {
      this.showPendingInfoPauseModal = false;
      this.pendingInfoIncident = null;
    },

    /**
     * Confirma la pausa declarada por el técnico (RF-01.4, RF-05.5): la parada pasa a
     * "En espera de sede" con su insignia ámbar y su contador de tiempo pausado, se
     * desprioriza en la lista y deja de bloquear el resto de visitas del día. El
     * estado se reconcilia en segundo plano contra la API para leer el acumulado
     * exacto en segundos (RNF-01).
     * @param {Object} event Evento emitido por PendingInfoPauseModal.
     */
    handlePendingInfoPaused(event) {
      const incidentId = event?.incidentId ?? this.pendingInfoIncident?.id ?? null;
      const pauseData = event?.pauseData || {};
      const target = this.incidents.find((inc) => inc.id === incidentId);

      if (target) {
        target.status = INCIDENT_STATUSES.PENDING_INFO;
        target.paused_at = pauseData.paused_at || new Date().toISOString();

        const accumulatedMinutes = Number.parseInt(pauseData.accumulated_pause_minutes, 10);
        if (Number.isFinite(accumulatedMinutes) && accumulatedMinutes >= 0) {
          target.total_pending_info_seconds = accumulatedMinutes * 60;
        }

        target.pending_info_reason_category = pauseData.reason_category || target.pending_info_reason_category || null;
        target.pending_info_reason_category_label = pauseData.reason_category_label
          || target.pending_info_reason_category_label
          || null;
        target.pending_info_reason_text = pauseData.reason_text || target.pending_info_reason_text || null;
      }

      this.feedbackMessage = 'Parada pausada en espera de sede: reloj de SLA congelado y ruta desbloqueada.';
      this.$emit('pending-info-paused', event);
      this.closePendingInfoPauseModal();
      this.loadRoute();
    },

    /**
     * Reanuda la intervención in situ con un solo toque (RF-02.2, RF-02.3): devuelve la
     * parada a "En curso" y el servidor reactiva el reloj contractual con el
     * desplazamiento comercial de los minutos pausados.
     * @param {Object} incident Parada pausada.
     */
    async resumePendingInfoIntervention(incident) {
      if (!incident?.id || this.isResumingPendingInfo) return;

      // Misma puerta que el inicio: la copia local puede acreditar el turno
      // cuando la recarga sin red llega antes que la consulta al servidor.
      if (this.shiftStatus === 'OFF_SHIFT') {
        await this.restoreOfflineShiftStatus();
      }

      if (this.shiftStatus !== 'ON_SHIFT') {
        const msg = this.shiftStatus === 'MEAL_BREAK'
          ? 'No puedes reanudar una intervención mientras estás en pausa de comida. Reanuda tu turno primero.'
          : 'Debes iniciar tu turno antes de reanudar una intervención.';
        this.errorMessage = msg;
        this.pendingInfoResumeError = msg;
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }

      this.isResumingPendingInfo = true;
      this.pendingInfoResumeError = '';
      this.errorMessage = '';

      if (this.isOfflineMode || this.isBrowserOffline()) {
        await this.queueResumeOffline(incident);
        this.isResumingPendingInfo = false;
        return;
      }

      try {
        const payload = await api.technician.resumeIncidentPendingInfo(
          incident.id,
          INCIDENT_STATUSES.IN_PROGRESS
        ) || {};

        incident.status = INCIDENT_STATUSES.IN_PROGRESS;
        incident.paused_at = null;
        if (!incident.started_at) {
          incident.started_at = new Date().toISOString();
        }

        this.feedbackMessage = 'Intervención reanudada in situ. Reloj contractual de SLA reactivado.';
        this.$emit('pending-info-resumed', {
          incidentId: incident.id,
          status: payload.status || INCIDENT_STATUSES.IN_PROGRESS
        });
      } catch (err) {
        if (this.isNetworkFailure(err)) {
          await this.queueResumeOffline(incident);
        } else {
          this.pendingInfoResumeError = err?.message || 'No se pudo reanudar la intervención. Inténtalo de nuevo.';
        }
      } finally {
        this.isResumingPendingInfo = false;
      }
    },

    /** Encola la reanudación de una pausa por bloqueo de sede (`D1`, `QA 4`). */
    async queueResumeOffline(incident) {
      try {
        await this.enqueueOfflineAction({
          incident,
          stopType: 'INCIDENT',
          stopId: incident.id,
          operationType: 'RESUME_INCIDENT_PENDING_INFO',
          payload: {}
        });

        incident.status = INCIDENT_STATUSES.IN_PROGRESS;
        incident.paused_at = null;
        if (!incident.started_at) {
          incident.started_at = new Date().toISOString();
        }

        this.feedbackMessage = 'Intervención reanudada sin conexión: pendiente de sincronizar.';
        this.$emit('pending-info-resumed', {
          incidentId: incident.id,
          status: INCIDENT_STATUSES.IN_PROGRESS,
          offline: true
        });
      } catch (error) {
        this.pendingInfoResumeError = error?.message || 'No se pudo guardar la reanudación sin conexión.';
      }
    },

    /**
     * Minutos transcurridos de la pausa viva (RF-05.5, RNF-01): la interfaz redondea
     * al minuto lo que la base de datos guarda al segundo, y cae al acumulado cuando
     * el intervalo ya se cerró.
     * @param {Object} incident
     * @returns {number}
     */
    pendingInfoElapsedMinutes(incident) {
      const pausedAt = incident?.paused_at ? new Date(incident.paused_at) : null;
      if (pausedAt && Number.isFinite(pausedAt.getTime())) {
        const diffMs = Date.now() - pausedAt.getTime();
        return diffMs > 0 ? Math.floor(diffMs / 60000) : 0;
      }

      const accumulatedSeconds = Number.parseInt(incident?.total_pending_info_seconds, 10);
      return Number.isFinite(accumulatedSeconds) && accumulatedSeconds > 0
        ? Math.floor(accumulatedSeconds / 60)
        : 0;
    },

    /**
     * Etiqueta del contador de tiempo pausado de la insignia (RF-05.5).
     * @param {Object} incident
     * @returns {string}
     */
    pendingInfoElapsedLabel(incident) {
      const minutes = this.pendingInfoElapsedMinutes(incident);
      if (minutes <= 0) return 'Pausada hace menos de 1 min';
      if (minutes < 60) return `Pausada hace ${minutes} min`;

      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return rest === 0 ? `Pausada hace ${hours} h` : `Pausada hace ${hours} h ${rest} min`;
    },

    /**
     * Causa tipificada de la pausa (RF-01.2), con el catálogo del modal como respaldo
     * si el servidor no envió la etiqueta.
     * @param {Object} incident
     * @returns {string}
     */
    pendingInfoReasonLabel(incident) {
      const direct = incident?.pending_info_reason_category_label;
      if (typeof direct === 'string' && direct.trim() !== '') {
        return direct;
      }

      const raw = incident?.pending_info_reason_category;
      const found = raw ? PAUSE_REASON_CATEGORIES.find((cat) => cat.value === raw) : null;
      return found ? found.label : 'Información pendiente de la sede';
    },

    /**
     * Justificación íntegra declarada por el técnico al pausar (RF-01.4).
     * @param {Object} incident
     * @returns {string}
     */
    pendingInfoReasonText(incident) {
      return incident?.pending_info_reason_text || '';
    },

    /**
     * Submits the pause reason to the API (RF-07 / EARS 7.2) - Backwards compatible method.
     */
    async submitPause() {
      const reason = this.pauseReason.trim();
      if (!reason) {
        this.pauseError = 'Debes describir la pieza o repuesto necesario para pausar la avería.';
        return;
      }

      this.isPausing = true;
      this.pauseError = '';

      try {
        await api.technician.pauseIncident(this.selectedIncident.id, reason);

        // Update local state
        this.selectedIncident.status = INCIDENT_STATUSES.PENDING_PARTS;
        this.selectedIncident.pending_parts_reason = reason;

        this.feedbackMessage = 'Avería pausada en espera de repuesto: "' + reason + '".';
        this.$emit('paused', { incidentId: this.selectedIncident.id, reason });
        this.closePauseModal();
      } catch (err) {
        this.pauseError = err?.message || 'Error al pausar la intervención. Inténtalo de nuevo.';
      } finally {
        this.isPausing = false;
      }
    },

    /**
     * Catálogo de clasificación desde la copia local (`RF-03.2`, `EARS 03.2`).
     *
     * Es el camino normal sin cobertura y el respaldo cuando la consulta online
     * falla. No se filtra por vigencia de la copia: la clasificación es un dato
     * de catálogo sin importes y el servidor vuelve a validar la pareja al
     * sincronizar; la caducidad ya bloquea el encolado cuando corresponde.
     *
     * @returns {Promise<Array<Object>>}
     */
    async loadCachedRootCauseTaxonomy() {
      const technicianId = this.offlineTechnicianId();
      if (!(technicianId > 0) || this.offlineStorage === null) {
        return [];
      }

      try {
        const snapshot = this.offlineSnapshot ?? (await this.offlineStorage.getSnapshot(technicianId));
        this.offlineSnapshot = snapshot ?? this.offlineSnapshot;

        return Array.isArray(snapshot?.root_cause_taxonomy) ? snapshot.root_cause_taxonomy : [];
      } catch (error) {
        return [];
      }
    },

    /**
     * Carga el catálogo activo para el selector de resolución correctiva.
     *
     * Online se pide al endpoint filtrado por categoría; si la red falla o no
     * devuelve causas utilizables, se recurre a la copia local. Sin catálogo no
     * se inventan causas ni se desbloquea el cierre (`D1`, `D3`).
     *
     * @param {Object} incident
     */
    async loadRootCauseTaxonomy(incident) {
      this.isLoadingRootCauseCatalog = true;
      this.rootCauseCatalogError = '';
      this.rootCauseCatalog = [];
      this.selectedRootCauseId = null;
      this.selectedStandardSolutionId = null;

      try {
        if (!this.isOfflineMode && !this.isBrowserOffline()) {
          try {
            const response = await api.getTechnicianRootCauses(incident?.category ?? null);
            const items = Array.isArray(response?.items)
              ? response.items
              : (Array.isArray(response?.data?.items) ? response.data.items : []);

            if (items.length > 0) {
              this.rootCauseCatalog = items;
              return;
            }
          } catch (error) {
            // Se cae a la copia local: el catálogo offline sigue siendo válido
            // para clasificar y el servidor decidirá al sincronizar.
          }
        }

        const cached = await this.loadCachedRootCauseTaxonomy();
        if (cached.length > 0) {
          this.rootCauseCatalog = cached;
          return;
        }

        this.rootCauseCatalogError = 'No se pudo cargar el catálogo de causas raíz. '
          + 'Recupera cobertura y vuelve a abrir la resolución.';
      } finally {
        this.isLoadingRootCauseCatalog = false;
      }
    },

    /**
     * Una pulsación en la causa preselecciona su solución predeterminada activa
     * (`EARS 02.4`). No toca diagnóstico ni acción: esos textos los escribe el
     * técnico y siguen su propio contador de 20 caracteres (`D2`).
     */
    handleRootCauseSelection(event) {
      const raw = event?.target?.value ?? '';
      this.selectedRootCauseId = raw === '' ? null : Number(raw);
      this.selectedStandardSolutionId = null;

      const solutions = this.availableStandardSolutions;
      const preferred = solutions.find((solution) => solution.is_default === true) ?? solutions[0] ?? null;

      this.selectedStandardSolutionId = preferred ? Number(preferred.id) : null;
    },

    /** Cambia la solución dentro de las alternativas activas de la causa elegida. */
    handleStandardSolutionSelection(event) {
      const raw = event?.target?.value ?? '';
      this.selectedStandardSolutionId = raw === '' ? null : Number(raw);
    },

    /** Texto de una opción de causa para el selector táctil. */
    formatRootCauseOption(cause) {
      const code = String(cause?.code ?? '');
      const name = String(cause?.name ?? '');
      const category = String(cause?.category_label ?? cause?.category ?? '');

      return `${code ? `[${code}] ` : ''}${name}${category ? ` — ${category}` : ''}`;
    },

    /** Texto de una opción de solución, marcando la predeterminada. */
    formatStandardSolutionOption(solution) {
      const code = String(solution?.code ?? '');
      const name = String(solution?.name ?? '');
      const suffix = solution?.is_default === true ? ' · Predeterminada' : '';

      return `${code ? `[${code}] ` : ''}${name}${suffix}`;
    },

    /**
     * Opens the Resolve Modal with strict justification and spare parts block (RF-08 / EARS 8.1, 8.2 / RF-REP-05).
     * @param {Object} incident
     */
    async openResolveModal(incident) {
      this.selectedIncident = incident;
      this.resolveDiagnosis = '';
      this.resolveAction = '';
      this.resolvePartsData = { replaced_parts_declared: false, replaced_parts: [] };
      this.resolveRefundData = { isValid: true };
      this.resolveSanitaryData = { isValid: false };
      this.resolveServiceSheetData = { isValid: false };
      this.sanitaryResolutionRequired = Boolean(incident?.sanitary_resolution_required);
      this.refundRequests = [];
      this.hasPendingRefundVerdict = false;
      this.refundInspectionFailed = false;
      this.refundInspectionRequestId++;
      this.isLoadingRefundInspection = true;
      this.resolveError = '';
      this.rootCauseCatalog = [];
      this.rootCauseCatalogError = '';
      this.selectedRootCauseId = null;
      this.selectedStandardSolutionId = null;
      this.showAllRootCauseCategories = false;
      this.showResolveModal = true;
      await Promise.all([
        this.loadRootCauseTaxonomy(incident),
        this.loadRefundInspection(incident)
      ]);
    },

    closeResolveModal() {
      this.showResolveModal = false;
      this.selectedIncident = null;
      this.resolveDiagnosis = '';
      this.resolveAction = '';
      this.resolvePartsData = { replaced_parts_declared: false, replaced_parts: [] };
      this.resolveRefundData = { isValid: true };
      this.resolveSanitaryData = { isValid: false };
      this.resolveServiceSheetData = { isValid: false };
      this.sanitaryResolutionRequired = false;
      this.refundRequests = [];
      this.hasPendingRefundVerdict = false;
      this.refundInspectionFailed = false;
      this.refundInspectionRequestId++;
      this.isLoadingRefundInspection = false;
      this.resolveError = '';
      this.rootCauseCatalog = [];
      this.rootCauseCatalogError = '';
      this.selectedRootCauseId = null;
      this.selectedStandardSolutionId = null;
      this.showAllRootCauseCategories = false;
    },

    /**
     * Loads privacy-safe refund claims before the technician can resolve an incident (T-REF-16).
     * A failed lookup blocks resolution rather than assuming there is no pending claim.
     * @param {Object} incident
     */
    async loadRefundInspection(incident) {
      const incidentId = incident?.id;
      if (!incidentId) {
        this.isLoadingRefundInspection = false;
        this.refundInspectionFailed = true;
        this.hasPendingRefundVerdict = true;
        this.resolveRefundData = { isValid: false };
        this.resolveError = 'No se pudo identificar la incidencia para consultar sus reclamaciones de saldo.';
        return;
      }

      // Sin red no se puede consultar el sub-bloque de reintegro. El cierre offline
      // se admite sin veredicto y el servidor resolverá la colisión parcial al
      // sincronizar, anexando el dictamen como Nota Interna (`EARS 05.2`, `QA 2`).
      if (this.isOfflineMode || this.isBrowserOffline()) {
        this.refundRequests = [];
        this.hasPendingRefundVerdict = false;
        this.refundInspectionFailed = false;
        this.resolveRefundData = { isValid: true };
        this.isLoadingRefundInspection = false;
        return;
      }

      const requestId = this.refundInspectionRequestId;
      this.refundInspectionFailed = false;
      this.isLoadingRefundInspection = true;
      try {
        const response = await api.technician.getRefundInspection(incidentId);
        if (requestId !== this.refundInspectionRequestId || !this.showResolveModal || this.selectedIncident?.id !== incidentId) return;
        const data = response?.data || response || {};
        if (!Array.isArray(data.requests) || typeof data.has_pending_verdict !== 'boolean') {
          throw new Error('La respuesta de reclamaciones no tiene el formato esperado.');
        }
        this.refundRequests = data.requests;
        this.hasPendingRefundVerdict = data.has_pending_verdict;
        this.refundInspectionFailed = false;
        const hasPendingRequest = data.requests.some((request) => request.status === 'PENDING_INSPECTION');
        this.resolveRefundData = { isValid: !data.has_pending_verdict && !hasPendingRequest };
      } catch (err) {
        if (requestId !== this.refundInspectionRequestId || !this.showResolveModal || this.selectedIncident?.id !== incidentId) return;
        this.refundRequests = [];
        this.hasPendingRefundVerdict = true;
        this.refundInspectionFailed = true;
        this.resolveRefundData = { isValid: false };
        this.resolveError = err?.message || 'No se pudieron consultar las reclamaciones de saldo. Inténtalo de nuevo.';
      } finally {
        if (requestId === this.refundInspectionRequestId) this.isLoadingRefundInspection = false;
      }
    },

    /**
     * Captures the validity and optional inspection payload from the refund block.
     * @param {Object} event
     */
    handleRefundInspectionChange(event) {
      this.resolveRefundData = event && typeof event === 'object' ? event : { isValid: false };
    },

    /**
     * Captura la validez del bloque de declaraciones sanitarias (RF-03.5.2, Art. II).
     * @param {Object} payload
     */
    handleSanitaryChange(payload) {
      this.resolveSanitaryData = payload && typeof payload === 'object' ? payload : { isValid: false };
    },

    /**
     * Submits technical resolution to API (RF-08 / EARS 8.1, 8.2, 8.3 / Art. V.1 / RF-REP-05, RF-REP-06).
     */
    async submitResolve() {
      const diag = this.resolveDiagnosis.trim();
      const act = this.resolveAction.trim();

      // Client-side strict validation (EARS 8.2 / ResolutionValidator)
      if (diag.length < 20 || act.length < 20) {
        this.resolveError = 'Tanto el diagnóstico como la acción correctiva deben contener al menos 20 caracteres descriptivos cada uno.';
        return;
      }

      // La clasificación es una puerta independiente del Art. V.1: no rellena
      // ni acorta los textos y su ausencia no se compensa con un diagnóstico
      // largo (`D2`, `QA 3`).
      if (!this.isTaxonomySelectionValid) {
        this.resolveError = this.rootCauseCatalogError
          || 'Selecciona una causa raíz y su solución estandarizada para cerrar la avería.';
        return;
      }

      const rootCauseId = Number(this.selectedRootCauseId);
      const standardSolutionId = Number(this.selectedStandardSolutionId);

      if (this.isLoadingRefundInspection) {
        this.resolveError = 'Espera a que termine la consulta de reclamaciones de saldo antes de resolver.';
        return;
      }
      if (this.refundInspectionFailed) {
        this.resolveError = 'No se pudo verificar si hay reclamaciones de saldo; vuelve a abrir la resolución para intentarlo de nuevo.';
        return;
      }

      let partsVal = null;
      if (this.$refs?.resolutionPartsBlockRef && typeof this.$refs.resolutionPartsBlockRef.validate === 'function') {
        partsVal = this.$refs.resolutionPartsBlockRef.validate();
        if (!partsVal.isValid) {
          this.resolveError = partsVal.error || 'Debe completar la declaración de repuestos sustituidos.';
          return;
        }
      }

      let refundPayload = {};
      if (this.$refs?.resolutionRefundBlockRef && typeof this.$refs.resolutionRefundBlockRef.validate === 'function') {
        const refundVal = this.$refs.resolutionRefundBlockRef.validate();
        if (!refundVal.isValid) {
          this.resolveError = refundVal.error || 'Debe completar el dictamen de saldo antes de resolver.';
          return;
        }
        refundPayload = refundVal.payload || {};
      } else if (this.hasPendingRefundVerdict || !this.resolveRefundData?.isValid) {
        this.resolveError = 'No se ha podido verificar o completar el dictamen obligatorio de saldo.';
        return;
      }

      // Bloqueo sanitario del cierre (RF-03.5.2, Art. II): si la máquina está en
      // cuarentena o el reloj biológico venció, las tres declaraciones son
      // obligatorias. El servidor vuelve a exigirlas: esta validación es la
      // ergonomía de campo, no la puerta de seguridad.
      let sanitaryPayload = {};
      if (this.sanitaryResolutionRequired) {
        const sanitaryVal = this.$refs?.resolutionSanitaryBlockRef?.validate?.();
        if (!sanitaryVal || !sanitaryVal.isValid) {
          this.resolveError = sanitaryVal?.error || 'No se pudo verificar el bloque de declaraciones sanitarias; vuelve a abrir la resolución para intentarlo de nuevo.';
          return;
        }
        sanitaryPayload = sanitaryVal.payload || {};
      }

      // Conformidad del responsable de sede (Módulo 19, RF-01.4, RF-02.1, RD-02): en la
      // interfaz la firma o la atestación de ausencia son obligatorias, y es el bloque
      // quien decide si el trazo tiene tinta. El servidor revalida el bloque completo.
      const serviceSheetVal = this.$refs?.resolutionServiceSheetBlockRef?.validate?.();
      if (!serviceSheetVal || !serviceSheetVal.isValid) {
        this.resolveError = serviceSheetVal?.error || 'No se pudo verificar el bloque de conformidad del responsable; vuelve a abrir la resolución para intentarlo de nuevo.';
        return;
      }
      const serviceSheetPayload = serviceSheetVal.payload || null;

      this.isResolving = true;
      this.resolveError = '';

      const hasParts = Boolean(this.resolvePartsData?.replaced_parts_declared);
      const replacedParts = hasParts ? (this.resolvePartsData?.replaced_parts || []) : [];
      const payload = {
        diagnosis: diag,
        action_taken: act,
        root_cause_id: rootCauseId,
        standard_solution_id: standardSolutionId,
        ...refundPayload,
        ...sanitaryPayload
      };
      if (hasParts) {
        payload.replaced_parts_declared = true;
        payload.replaced_parts = replacedParts;
      }
      if (serviceSheetPayload) {
        payload.service_sheet = serviceSheetPayload;
      }

      // Sin cobertura la resolución viaja entera a la bandeja: diagnóstico, acción,
      // piezas, reintegro y firma. El Albarán A4 solo se habilita cuando el servidor
      // confirma el cierre (`EARS 03.2.2`, `QA 4`).
      if (this.isOfflineMode || this.isBrowserOffline()) {
        await this.queueResolutionOffline({ incident: this.selectedIncident, payload, diag, act, hasParts, replacedParts });
        this.isResolving = false;
        return;
      }

      try {
        const hasRefundPayload = Object.keys(refundPayload).length > 0;
        const hasSanitaryPayload = Object.keys(sanitaryPayload).length > 0;
        const res = hasParts || hasRefundPayload || hasSanitaryPayload || serviceSheetPayload !== null
          ? await api.technician.resolveIncident(this.selectedIncident.id, payload)
          : await api.technician.resolveIncident(this.selectedIncident.id, diag, act);
        const resolvedAt = res?.data?.resolved_at || new Date().toISOString();

        this.feedbackMessage = '¡Avería resuelta con éxito! Se ha activado la ventana de garantía de 48 horas.';
        this.$emit('resolved', {
          incidentId: this.selectedIncident.id,
          diagnosis: diag,
          action: act,
          resolvedAt,
          replaced_parts_declared: hasParts,
          replaced_parts: replacedParts,
          service_sheet: res?.data?.service_sheet || null,
          ...refundPayload
        });

        const solvedId = this.selectedIncident.id;
        // El albarán se imprime justo después de cerrar: se recuerda el expediente porque
        // la avería sale de la ruta en el acto (RF-05.4).
        this.serviceSheetIncidentId = solvedId;
        this.closeResolveModal();

        // Remove from active route
        this.incidents = this.incidents.filter(inc => inc.id !== solvedId);
      } catch (err) {
        // Caída de red en el último segundo: el parte íntegro se guarda en la
        // bandeja en lugar de perderse o quedar a medias.
        if (this.isNetworkFailure(err)) {
          await this.queueResolutionOffline({ incident: this.selectedIncident, payload, diag, act, hasParts, replacedParts });
          return;
        }
        // El reloj biológico pudo vencer entre la carga de la ruta y el intento de
        // cierre: el servidor exige las declaraciones y la puerta se abre en el acto
        // para que el técnico pueda completarlas sin reabrir el modal.
        //
        // Y si la cuarentena fue sobrevenida —la declaró la central mientras él trabajaba
        // sin cobertura— el código es SANITARY_QUARANTINE_OVERTAKEN y la puerta debe abrirse
        // igual: el servidor ya guardó su parte a resguardo, así que lo único que le falta
        // para cerrar es el protocolo sanitario que el formulario ni siquiera mostraba
        // (RF-10.1/EARS-10.2, Art. II). El informe redactado sigue en memoria: nada se borra.
        if (err?.code === 'SANITARY_CHECKLIST_REQUIRED' || err?.code === 'SANITARY_QUARANTINE_OVERTAKEN') {
          this.sanitaryResolutionRequired = true;
        }
        this.resolveError = err?.message || 'No se pudo resolver la incidencia. Comprueba los requisitos de validación.';
      } finally {
        this.isResolving = false;
      }
    },

    /**
     * Guarda la resolución completa en la bandeja local (`EARS 05.3`, `QA 4`).
     *
     * El aviso del Albarán se muestra en positivo mientras el envío está pendiente:
     * el documento oficial solo existe cuando el servidor sella la resolución.
     */
    async queueResolutionOffline({ incident, payload, diag, act, hasParts, replacedParts }) {
      try {
        await this.enqueueOfflineAction({
          incident,
          stopType: 'INCIDENT',
          stopId: incident.id,
          operationType: 'RESOLVE_INCIDENT',
          payload
        });

        const resolvedAt = new Date().toISOString();
        incident.status = INCIDENT_STATUSES.RESOLVED;
        this.feedbackMessage = 'Resolución guardada sin conexión. '
          + 'Albarán oficial A4 disponible al sincronizar con el servidor.';
        this.$emit('resolved', {
          incidentId: incident.id,
          diagnosis: diag,
          action: act,
          resolvedAt,
          replaced_parts_declared: hasParts,
          replaced_parts: replacedParts,
          service_sheet: null,
          offline: true
        });

        this.closeResolveModal();
        this.incidents = this.incidents.filter(inc => inc.id !== incident.id);
      } catch (error) {
        this.resolveError = error?.message || 'No se pudo guardar la resolución sin conexión.';
      }
    },

    /**
     * Formats an ISO datetime string for mobile display.
     * @param {string} isoString
     * @returns {string}
     */
    formatTime(isoString) {
      if (!isoString) return '';
      try {
        const d = new Date(isoString);
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      } catch (e) {
        return isoString;
      }
    },

    /**
     * Emits event and opens the preventive checklist or reinspection modal (RF-PREV-03, RF-PREV-08)
     */
    handleOpenPreventiveChecklist(order) {
      this.selectedPreventiveOrder = order;

      // Sin cobertura, el checklist se cumplimenta contra la copia local y se
      // encola con su operación real (`RF-03.1.4`, `EARS 03.1`).
      if (this.isOfflineMode || this.isBrowserOffline()) {
        this.openOfflineChecklistModal(order);
        this.$emit('open-preventive-checklist', order);
        return;
      }

      if (order?.order_type === 'REINSPECTION' || order?.status === 'REINSPECTION_PENDING') {
        this.showPreventiveReinspectionModal = true;
      } else {
        this.showPreventiveChecklistModal = true;
      }
      this.$emit('open-preventive-checklist', order);
    },

    /** Abre el checklist de la orden elegida en el selector local (`RF-03.1.4`). */
    openSelectedOfflineChecklist() {
      const selectedId = Number(this.offlinePreventiveSelection);
      const order = this.offlinePreventiveOrders.find((candidate) => Number(candidate.id) === selectedId);

      if (!order) {
        this.errorMessage = 'Selecciona una orden preventiva asignada de tu copia local.';
        return;
      }

      this.openOfflineChecklistModal(order);
    },

    /** Abre el checklist preventivo de la copia local (`RF-03.1.4`). */
    openOfflineChecklistModal(order) {
      const isReinspection = order?.order_type === 'REINSPECTION'
        || order?.status === 'REINSPECTION_PENDING';
      const checklists = this.offlineSnapshot?.preventive_checklists_by_order ?? {};
      const entry = checklists[String(order?.id ?? '')] ?? checklists[order?.id] ?? null;
      const items = Array.isArray(entry?.items) ? entry.items : [];

      if (!isReinspection && items.length === 0) {
        this.errorMessage = 'La copia local de la ruta no contiene el checklist de esta orden. '
          + 'Conéctate para descargarlo antes de inspeccionarla sin cobertura.';
        return;
      }

      this.offlineChecklistOrder = order;
      this.offlineChecklistOperation = isReinspection ? 'REINSPECT_PREVENTIVE' : 'COMPLETE_PREVENTIVE';
      this.offlineChecklistItems = items.map((item) => ({
        item_code: String(item?.item_code ?? ''),
        title: String(item?.item_description ?? item?.item_code ?? 'Punto de verificación'),
        is_critical: item?.is_critical === true,
        status: '',
        observations: ''
      }));
      this.offlineChecklistTemperature = '';
      this.offlineChecklistGeneralNotes = '';
      this.offlineChecklistReinspectionNotes = '';
      this.offlineChecklistError = '';
      this.offlineChecklistSealConfirmed = false;
      this.showOfflineChecklistModal = true;
    },

    closeOfflineChecklistModal() {
      this.showOfflineChecklistModal = false;
      this.offlineChecklistOrder = null;
      this.offlineChecklistItems = [];
      this.offlineChecklistError = '';
    },

    /** Valida y encola la inspección preventiva sin cobertura (`D1`, `QA 1`). */
    async submitOfflineChecklist() {
      const order = this.offlineChecklistOrder;
      if (!order?.id) {
        return;
      }

      const temperatureRaw = String(this.offlineChecklistTemperature ?? '').trim();
      const temperature = temperatureRaw === '' ? null : Number(temperatureRaw);

      if (temperatureRaw !== '' && !Number.isFinite(temperature)) {
        this.offlineChecklistError = 'La temperatura debe ser un número en grados Celsius.';
        return;
      }

      if (!this.canRegisterOfflineActions) {
        this.offlineChecklistError = this.offlineValidity?.errorMessage
          || 'La copia local de la ruta ha caducado: conéctate para actualizarla.';
        return;
      }

      let payload = {
        temperature_measured: temperature,
        general_notes: this.offlineChecklistGeneralNotes.trim() || undefined
      };

      if (this.offlineChecklistIsReinspection) {
        const notes = this.offlineChecklistReinspectionNotes.trim();
        if (notes.length < 10) {
          this.offlineChecklistError = 'Detalla la comprobación técnica realizada (mínimo 10 caracteres).';
          return;
        }

        const machineType = this.offlineChecklistMachineType;
        if (PERISHABLE_MACHINE_TYPES.includes(machineType) && Number.isFinite(temperature) && temperature > 4.0) {
          this.offlineChecklistError = 'No se puede declarar conforme una reinspección de perecederos por encima de 4,0 °C (Art. II).';
          return;
        }

        payload = {
          temperature_measured: temperature,
          notes,
          items: [{
            item_code: 'THERMAL_STABILITY',
            status: Number.isFinite(temperature) && temperature > 4.0 ? 'FAIL' : 'PASS',
            observations: Number.isFinite(temperature)
              ? `Comprobación térmica in situ sin conexión: ${temperature} °C.`
              : 'Comprobación térmica in situ sin conexión.'
          }]
        };
      } else {
        // Todo punto debe quedar respondido; un desfavorable exige su justificación
        // y, en perecederos, el precinto físico (Art. II, `QA 1`).
        for (const item of this.offlineChecklistItems) {
          if (!['PASS', 'WARN', 'FAIL'].includes(String(item.status ?? ''))) {
            this.offlineChecklistError = `Debes responder el punto «${item.title}».`;
            return;
          }

          if (['WARN', 'FAIL'].includes(String(item.status)) && String(item.observations ?? '').trim() === '') {
            this.offlineChecklistError = `Justifica el resultado desfavorable de «${item.title}».`;
            return;
          }
        }

        if (this.offlineChecklistSealRequired && this.offlineChecklistSealConfirmed !== true) {
          this.offlineChecklistError = OFFLINE_MESSAGES.SANITARY_SEAL_REQUIRED;
          return;
        }

        payload = {
          temperature_measured: temperature,
          general_notes: this.offlineChecklistGeneralNotes.trim() || undefined,
          items: this.offlineChecklistItems.map((item) => ({
            item_code: item.item_code,
            status: item.status,
            observations: String(item.observations ?? '').trim() || null
          }))
        };
      }

      this.isOfflineChecklistSubmitting = true;
      this.offlineChecklistError = '';

      const machineRef = {
        ticket_code: order.order_code ?? null,
        machine: {
          id: order.machine_id ?? null,
          code: order.machine_code ?? null,
          machine_type: order.machine_type ?? null
        }
      };

      try {
        // Completar exige que la orden esté formalmente en inspección: si el
        // técnico no llegó a pulsar «Iniciar» con cobertura, el arranque entra
        // delante en la misma cadena FIFO (`RF-03.1.4`, `QA 4`).
        if (!this.offlineChecklistIsReinspection && String(order.status ?? '') !== 'IN_INSPECTION') {
          await this.enqueueOfflineAction({
            stopType: 'PREVENTIVE_ORDER',
            stopId: order.id,
            operationType: 'START_PREVENTIVE',
            payload: {},
            ticketOrOrderCode: order.order_code ?? null,
            incident: machineRef
          });
        }

        await this.enqueueOfflineAction({
          stopType: 'PREVENTIVE_ORDER',
          stopId: order.id,
          operationType: this.offlineChecklistOperation,
          payload,
          ticketOrOrderCode: order.order_code ?? null,
          incident: machineRef,
          sanitarySealConfirmed: this.offlineChecklistSealConfirmed === true
        });

        order.status = 'COMPLETED';
        this.feedbackMessage = 'Inspección preventiva guardada sin conexión: pendiente de sincronizar.';
        this.closeOfflineChecklistModal();
      } catch (error) {
        this.offlineChecklistError = error?.message || 'No se pudo guardar la inspección sin conexión.';
      } finally {
        this.isOfflineChecklistSubmitting = false;
      }
    }
  },
  template: `
    <div class="vg-tech-shell vg-technician-route">
      
      <!-- =================================================================== -->
      <!-- STATE A: FIELD TECHNICIAN MOBILE LOGIN (RF-04)                      -->
      <!-- =================================================================== -->
      <div
        v-if="!isAuthenticated"
        class="vg-card"
        data-testid="technician-login-card"
        style="margin: 30px auto; background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 24px 18px; box-shadow: var(--shadow-card);"
      >
        <div style="text-align: center; margin-bottom: 20px;">
          <div
            style="width: 48px; height: 48px; border-radius: 50%; background-color: var(--color-primary-subtle); color: var(--color-primary); display: inline-flex; align-items: center; justify-content: center; margin-bottom: 10px;"
          >
            <VgIcon name="wrench" size="lg" />
          </div>
          <h2 style="font-family: var(--font-display); font-size: 20px; font-weight: 700; color: var(--color-ink); margin: 0;">
            Mi Ruta Técnica
          </h2>
          <p style="font-size: 13px; color: var(--color-ink-muted); margin-top: 6px; line-height: 1.4;">
            Acceso de campo para gestión y resolución in situ de máquinas de vending.
          </p>
          <div style="margin-top: 10px;">
            <a
              href="/docs/guia_rapida_por_rol_a4.html#guia-tecnico"
              target="_blank"
              rel="noopener"
              class="vg-btn vg-btn-secondary"
              style="min-height: 44px; font-size: 12px; padding: 0 12px; display: inline-flex; align-items: center; gap: 6px; text-decoration: none;"
              title="Abrir guía rápida del Técnico de Campo (A4 imprimible)"
              aria-label="Guía rápida del Técnico de Campo"
              data-testid="link-role-guide-login-technician"
            >
              <VgIcon name="book-open" size="sm" />
              <span>Guía rápida del técnico</span>
            </a>
          </div>
        </div>

        <form @submit.prevent="handleInternalLogin">
          <div style="margin-bottom: 14px;">
            <label for="tech-email" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Correo Técnico
            </label>
            <input
              id="tech-email"
              v-model="loginEmail"
              type="email"
              class="vg-input"
              placeholder="jordi.ruta@vendguard.internal"
              required
              :disabled="isLoggingIn"
              style="height: 44px;"
            />
          </div>

          <div style="margin-bottom: 16px;">
            <label for="tech-password" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Contraseña
            </label>
            <input
              id="tech-password"
              v-model="loginPassword"
              type="password"
              class="vg-input"
              required
              :disabled="isLoggingIn"
              style="height: 44px;"
            />
          </div>

          <div
            v-if="loginError"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px 12px; border-radius: var(--radius-interactive); font-size: 13px; margin-bottom: 16px;"
            role="alert"
          >
            {{ loginError }}
          </div>

          <button
            type="submit"
            class="vg-btn vg-btn-primary vg-btn-lg"
            style="width: 100%; min-height: 48px; font-size: 15px; font-weight: 600;"
            :disabled="isLoggingIn"
          >
            <span v-if="!isLoggingIn">Acceder a Mi Ruta</span>
            <span v-else>Comprobando acceso...</span>
          </button>
        </form>
      </div>

      <!-- =================================================================== -->
      <!-- STATE B: AUTHENTICATED MOBILE ROUTE INTERFACE (RNF-01 / RF-07)       -->
      <!-- =================================================================== -->
      <div v-else style="display: flex; flex-direction: column; gap: 12px;">
        <!-- Cabecera compacta del técnico (M47) -->
        <div
          class="vg-tech-route-header"
          style="display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 56px; background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px; box-shadow: var(--shadow-card); position: sticky; top: 0; z-index: 40;"
        >
          <div class="vg-tech-route-identity" style="display: flex; align-items: center; gap: 6px; min-width: 0;">
            <div
              style="width: 36px; height: 36px; border-radius: 50%; background-color: var(--color-primary-subtle); color: var(--color-primary); display: flex; align-items: center; justify-content: center; flex: 0 0 auto;"
            >
              <VgIcon name="wrench" size="md" />
            </div>
            <div style="min-width: 0;">
              <div style="display: flex; align-items: baseline; gap: 6px; min-width: 0; font-weight: 700; font-size: 14px; color: var(--color-slate); line-height: 1.2;">
                <span
                  data-testid="technician-route-name"
                  style="min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"
                >
                  {{ currentUser?.name || 'Técnico de Ruta' }}
                </span>
                <span
                  data-testid="technician-route-status"
                  style="flex: 0 0 auto; font-size: 11px; font-weight: 400; color: var(--color-ink-muted); white-space: nowrap; font-variant-numeric: tabular-nums;"
                >
                  {{ routeMetrics.total }} avería(s)
                </span>
              </div>
            </div>
          </div>

          <div class="vg-tech-route-actions" style="display: flex; gap: 6px; align-items: center; justify-content: flex-end; flex-wrap: wrap;">
            <a
              href="/docs/guia_rapida_por_rol_a4.html#guia-tecnico"
              target="_blank"
              rel="noopener"
              class="vg-btn vg-btn-secondary"
              style="height: 44px; padding: 0 10px; display: inline-flex; align-items: center; text-decoration: none;"
              title="Guía rápida del Técnico de Campo (A4 imprimible): flujo de ruta, intervenciones y diagnóstico"
              aria-label="Abrir guía rápida del técnico en formato A4"
              data-testid="btn-role-guide-technician"
            >
              <VgIcon name="book-open" size="sm" />
            </a>
            <button
              v-if="shiftStatus === 'OFF_SHIFT'"
              type="button"
              class="vg-btn vg-btn-primary"
              data-testid="btn-shift-pill"
              style="min-height: 44px; padding: 0 12px; font-size: 12px; font-weight: 600;"
              :disabled="isShiftLoading"
              @click="startShift"
            >
              Iniciar turno
            </button>
            <button
              v-else
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-shift-pill"
              style="min-height: 44px; padding: 0 12px; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px;"
              :disabled="isShiftLoading"
              :aria-label="shiftStatus === 'MEAL_BREAK' ? 'Pausa comida' : ('En turno · ' + todayEffectiveFormatted)"
              @click="openShiftSheet"
            >
              <VgIcon :name="shiftStatus === 'MEAL_BREAK' ? 'coffee' : 'clock'" size="sm" />
              <span v-if="shiftStatus === 'MEAL_BREAK'">Pausa comida</span>
              <template v-else>
                <span class="vg-tech-shift-pill__label">En turno</span>
                <span class="vg-tech-shift-pill__sep" aria-hidden="true">·</span>
                <span class="vg-tech-shift-pill__time">{{ todayEffectiveFormatted }}</span>
              </template>
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-open-offline-tray"
              style="min-height: 44px; padding: 0 10px; display: inline-flex; align-items: center; gap: 4px;"
              title="Estado de red y bandeja sin conexión"
              aria-label="Abrir estado de red y bandeja sin conexión"
              @click="showOfflineTray = true"
            >
              <VgIcon :name="offlineConnectionStatus === 'OFFLINE' ? 'wifi-off' : 'wifi'" size="sm" />
              <span v-if="offlineQueue.total > 0" style="font-variant-numeric: tabular-nums;">{{ offlineQueue.total }}</span>
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              style="min-width: 44px; min-height: 44px; padding: 0 10px; display: inline-flex; align-items: center; justify-content: center;"
              title="Actualizar ruta"
              aria-label="Actualizar ruta"
              data-testid="btn-refresh-route"
              @click="loadRoute"
              :disabled="isLoading"
            >
              <VgIcon name="refresh-cw" size="sm" :style="{ transform: isLoading ? 'rotate(180deg)' : 'none', transition: 'transform 0.3s' }" />
            </button>
          </div>
        </div>

        <!-- Barra de estado y bandeja sin conexión (Módulo 24, RF-02.2 a RF-02.4) -->
        <OfflineSyncTrayModal
          :visible="isAuthenticated"
          :open="showOfflineTray"
          :connection-status="offlineConnectionStatus"
          :validity="offlineValidity"
          :queue="offlineQueue"
          :items="offlineQueueItems"
          :progress="offlineSyncProgress"
          :lock-mode="offlineLockMode"
          :reauth-owner="offlineReauthOwner"
          :dumping-mutation-id="offlineDumpInProgressId"
          @update:open="showOfflineTray = $event"
          @sync-now="syncOfflineQueue({ silent: false })"
          @dump-conflict="dumpOfflineConflict"
          @reauth="requestOfflineReauth"
        />

        <div v-if="shiftError" style="color: var(--color-urgency-critical); font-size: 12px; margin-bottom: 10px; padding: 6px 10px; background: var(--color-urgency-critical-bg); border-radius: var(--radius-interactive);">
          {{ shiftError }}
        </div>

        <!-- SECCIÓN MÁS: métricas, horas, cuarentenas, actas y guías A4 -->
        <div v-if="resolvedActiveSection === 'more'" style="display: flex; flex-direction: column; gap: 12px;">
          <div class="vg-card" style="display: flex; flex-direction: column; gap: 10px; padding: 14px;">
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="tech-tab-metrics"
              style="min-height: 48px; justify-content: flex-start; gap: 8px;"
              @click="toggleMetricsInMore"
            >
              <VgIcon name="trending-up" size="sm" />
              <span>Mis Métricas</span>
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-open-my-hours"
              style="min-height: 48px; justify-content: flex-start; gap: 8px;"
              @click="openMyHours"
            >
              <VgIcon name="clock" size="sm" />
              <span>Mis Horas</span>
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-sanitary-quarantines"
              aria-label="Cuarentenas sanitarias activas"
              style="min-height: 48px; justify-content: flex-start; gap: 8px;"
              @click="openSanitaryQuarantineList"
            >
              <VgIcon name="file-text" size="sm" />
              <span>Cuarentenas sanitarias activas</span>
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-spoilage-acts-lookup"
              aria-label="Consultar actas APPCC por código de máquina"
              style="min-height: 48px; justify-content: flex-start; gap: 8px;"
              @click="openSpoilageActsLookup"
            >
              <VgIcon name="clipboard" size="sm" />
              <span>Actas APPCC por máquina</span>
            </button>
            <a
              href="/docs/guia_rapida_taller_repuestos_a4.html"
              target="_blank"
              rel="noopener"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-quick-guide"
              aria-label="Abrir guía rápida de repuestos en formato A4"
              title="Guía rápida de repuestos (A4 imprimible): cuándo pausar, justificar piezas y errores comunes"
              style="min-height: 48px; justify-content: flex-start; gap: 8px; text-decoration: none;"
            >
              <VgIcon name="book-open" size="sm" />
              <span>Guía rápida de repuestos (A4)</span>
            </a>
            <a
              href="/docs/guia_rapida_por_rol_a4.html#guia-tecnico"
              target="_blank"
              rel="noopener"
              class="vg-btn vg-btn-secondary"
              aria-label="Abrir guía rápida del técnico en formato A4"
              title="Guía rápida del Técnico de Campo (A4 imprimible): flujo de ruta, intervenciones y diagnóstico"
              style="min-height: 48px; justify-content: flex-start; gap: 8px; text-decoration: none;"
            >
              <VgIcon name="book-open" size="sm" />
              <span>Guía rápida del técnico (A4)</span>
            </a>
          </div>
          <div v-if="metricsPanelVisible" ref="metricsPanel" class="vg-tech-metrics-panel">
            <TechnicianMetricsView />
          </div>
        </div>

        <!-- SECCIÓN 3: MANTENIMIENTO PREVENTIVO Y VISITA OPORTUNISTA (RF-PREV-02, EARS 2.3) -->
        <div v-if="resolvedActiveSection === 'preventive'">
          <!-- Operaciones online-only del bloque preventivo (RF-03.2, QA 4).
               Sin red se puede trabajar lo ya asignado, pero no reclamar órdenes
               libres: la unicidad de titularidad se verifica en el servidor. -->
          <div
            v-if="isOfflineMode"
            data-testid="offline-preventive-notice"
            role="status"
            style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); color: var(--color-warning-text); border-radius: var(--radius-card); padding: 10px 12px; font-family: var(--font-body); font-size: 12px; line-height: 1.45; margin-bottom: 12px;"
          >
            Sin conexión: solo puedes inspeccionar las órdenes preventivas ya asignadas de tu ruta.
            El reclamo de órdenes libres y la recepción de órdenes de carga requieren conexión en vivo.
          </div>

          <div
            v-if="isOfflineMode && offlinePreventiveOrders.length > 0"
            data-testid="offline-preventive-launcher"
            style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px; margin-bottom: 12px;"
          >
            <label for="offline-preventive-order" style="display: block; font-family: var(--font-body); font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Inspeccionar sin conexión
            </label>
            <select
              id="offline-preventive-order"
              v-model="offlinePreventiveSelection"
              class="vg-select"
              style="min-height: 44px; width: 100%; margin-bottom: 10px;"
            >
              <option value="">Selecciona una orden asignada…</option>
              <option v-for="order in offlinePreventiveOrders" :key="order.id" :value="String(order.id)">
                {{ order.order_code }} · {{ order.machine_code }} ({{ order.status }})
              </option>
            </select>
            <button
              type="button"
              class="vg-btn vg-btn-primary"
              style="width: 100%; min-height: 44px; font-weight: 600;"
              @click="openSelectedOfflineChecklist"
            >
              Abrir checklist sin conexión
            </button>
          </div>

          <TechnicianPreventiveRouteTab
            :enabled-locations="enabledLocations"
            :is-offline="isOfflineMode"
            :current-user-id="currentUser?.id || 0"
            :usage-wear-queue="usageWearQueue"
            @open-checklist="handleOpenPreventiveChecklist($event)"
            @order-claimed="loadRoute"
            @inspection-started="loadRoute"
            @open-opportunistic="openOpportunisticModal($event)"
          />
        </div>

        <!-- SECCIÓN 4: FURGONETA (montaje bajo demanda, Q5) -->
        <div v-if="resolvedActiveSection === 'van'" style="display: flex; flex-direction: column; gap: 12px;">
          <div v-if="isOfflineMode" role="status" style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); color: var(--color-warning-text); border-radius: var(--radius-interactive); padding: 8px 10px; font-family: var(--font-body); font-size: 12px; line-height: 1.4;">
            El saldo visible incluye los descuentos provisionales de tu bandeja. Confirmar la recepción de una orden de carga requiere conexión en vivo.
          </div>
          <div data-testid="tech-van-stock-section" style="padding: 12px; background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card);">
            <TechnicianVanStockPanel :is-offline="isOfflineMode" @summary-updated="handleVanSummaryUpdated" />
          </div>
        </div>

        <!-- SECCIÓN 1: RUTA OPERATIVA DE TRABAJO (RF-07, RF-08) -->
        <div v-if="resolvedActiveSection === 'route'" style="display: flex; flex-direction: column; gap: 12px;">
          <!-- Tira rápida de filtros y navegación (M47, Q6) -->
          <div class="vg-tech-filter-strip">
            <button type="button" class="vg-btn vg-btn-primary" style="min-height: 44px; min-width: 44px; padding: 0 12px; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto;" data-testid="btn-open-route-map" @click="showRouteMapModal = true">
              <VgIcon name="map" size="sm" />
              <span>Ver Mapa de Ruta</span>
            </button>
            <a v-if="fullRouteNavigationUrl" :href="fullRouteNavigationUrl" target="_blank" rel="noopener" class="vg-btn vg-btn-secondary" data-testid="btn-full-route-navigation" aria-label="Navegación GPS del día" style="min-height: 44px; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px; text-decoration: none; flex: 0 0 auto;">
              <VgIcon name="navigation" size="sm" />
              <span>Navegación GPS del día</span>
            </a>
            <button type="button" class="vg-btn" :class="filterStatus === 'ALL' ? 'vg-btn-primary' : 'vg-btn-secondary'" style="min-height: 44px; font-size: 12px; padding: 0 12px; white-space: nowrap; flex: 0 0 auto;" @click="filterStatus = 'ALL'">Todas ({{ routeMetrics.total }})</button>
            <button type="button" class="vg-btn" :class="filterStatus === 'IN_PROGRESS' ? 'vg-btn-primary' : 'vg-btn-secondary'" style="min-height: 44px; font-size: 12px; padding: 0 12px; white-space: nowrap; flex: 0 0 auto;" @click="filterStatus = 'IN_PROGRESS'">En curso ({{ routeMetrics.inProgress }})</button>
            <button type="button" class="vg-btn" :class="filterStatus === 'ASSIGNED' ? 'vg-btn-primary' : 'vg-btn-secondary'" style="min-height: 44px; font-size: 12px; padding: 0 12px; white-space: nowrap; flex: 0 0 auto;" @click="filterStatus = 'ASSIGNED'">Por iniciar ({{ routeMetrics.assigned }})</button>
            <button type="button" class="vg-btn" :class="filterStatus === 'PENDING_PARTS' ? 'vg-btn-primary' : 'vg-btn-secondary'" style="min-height: 44px; font-size: 12px; padding: 0 12px; white-space: nowrap; flex: 0 0 auto;" @click="filterStatus = 'PENDING_PARTS'">Repuestos ({{ routeMetrics.pendingParts }})</button>
            <button type="button" class="vg-btn" :class="filterStatus === 'PENDING_INFO' ? 'vg-btn-primary' : 'vg-btn-secondary'" style="min-height: 44px; font-size: 12px; padding: 0 12px; white-space: nowrap; flex: 0 0 auto;" data-testid="filter-pending-info" @click="filterStatus = 'PENDING_INFO'">En espera ({{ routeMetrics.pendingInfo }})</button>
          </div>

          <!-- Feedback y error con refresco no destructivo (Q2) -->
          <div
            v-if="feedbackMessage"
            data-testid="tech-feedback-banner"
            role="status"
            style="background-color: var(--color-success-bg); border: 1px solid var(--color-success-border); color: var(--color-success-text); padding: 10px 14px; border-radius: var(--radius-interactive); font-size: 13px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;"
          >
            <span style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="check" size="sm" /><span>{{ feedbackMessage }}</span></span>
            <span style="display: inline-flex; align-items: center; gap: 8px;">
              <button
                v-if="serviceSheetIncidentId"
                type="button"
                class="vg-btn vg-btn-success-soft"
                data-testid="btn-open-service-sheet"
                @click="showServiceSheetModal = true"
              >
                <VgIcon name="file-text" size="sm" />
                <span>Ver albarán</span>
              </button>
              <button type="button" aria-label="Cerrar aviso" @click="feedbackMessage = ''" style="background: none; border: none; font-size: 14px; color: var(--color-success-text); cursor: pointer;">×</button>
            </span>
          </div>

          <div
            v-if="errorMessage"
            data-testid="route-error-banner"
            role="alert"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px 14px; border-radius: var(--radius-interactive); font-size: 13px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;"
          >
            <span style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="alert-triangle" size="sm" /><span>{{ errorMessage }}</span></span>
            <span style="display: inline-flex; align-items: center; gap: 8px;">
              <button type="button" class="vg-btn vg-btn-secondary" data-testid="btn-retry-route" style="min-height: 44px;" @click="loadRoute">Reintentar</button>
              <button type="button" aria-label="Cerrar aviso" @click="errorMessage = ''" style="background: none; border: none; font-size: 14px; color: var(--color-error-text); cursor: pointer;">×</button>
            </span>
          </div>

        <!-- Aviso de modo sin conexión y trabajo en cola (Módulo 24, RF-02.2) -->
        <div
          v-if="offlineNotice"
          data-testid="offline-route-notice"
          role="status"
          style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); color: var(--color-warning-text); padding: 10px 14px; border-radius: var(--radius-interactive); font-family: var(--font-body); font-size: 13px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px;"
        >
          <span>{{ offlineNotice }}</span>
          <button type="button" @click="offlineNotice = ''" style="background: none; border: none; font-size: 14px; color: var(--color-warning-text); cursor: pointer;">×</button>
        </div>

        <!-- Albarán A4 diferido mientras la resolución espera en la cola (QA 4) -->
        <div
          v-if="hasPendingServiceSheets"
          data-testid="offline-service-sheet-pending"
          role="status"
          style="background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); color: var(--color-info-text); padding: 10px 14px; border-radius: var(--radius-interactive); font-family: var(--font-body); font-size: 13px; margin-bottom: 12px; line-height: 1.4;"
        >
          Albarán oficial A4 disponible al sincronizar con el servidor.
          <span style="display: block; margin-top: 4px; font-size: 12px;">
            Resolución(es) en cola: {{ pendingResolutionStops.length }}. El documento se sella cuando el servidor confirma el cierre.
          </span>
        </div>

        <!-- Enlace entrante de una asignación (Módulo 15, RF-TG-08): si el
             expediente citado ya no está en la ruta, se dice con claridad en
             lugar de dejar al técnico mirando una lista que no lo contiene. -->
        <div
          v-if="deepLinkNotice"
          style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); color: var(--color-warning-text); padding: 10px 14px; border-radius: var(--radius-interactive); font-size: 13px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between;"
          role="status"
          data-testid="deep-link-notice"
        >
          <span>{{ deepLinkNotice }}</span>
          <button type="button" @click="deepLinkNotice = ''" style="background: none; border: none; font-size: 14px; color: var(--color-warning-text); cursor: pointer;">×</button>
        </div>

        <!-- Aviso sanitario de otra sede (Módulo 16, RF-03.1, Art. II): la decisión de
             quedarse aquí se confirma en el modal; la ruta solo avisa de que existe la
             emergencia para que el técnico no la descubra al abrir el catálogo. -->
        <div
          v-if="pendingCriticalSummary.count > 0"
          class="vg-alert vg-alert-warning"
          data-testid="tech-cold-chain-route-warning"
          role="status"
          style="margin-bottom: 12px; display: flex; flex-direction: column; gap: 4px;"
        >
          <strong style="font-size: 13px;">Prioridad sanitaria en otra sede (Art. II)</strong>
          <span style="font-size: 12px;">
            Tienes {{ pendingCriticalSummary.count }} parada(s) crítica(s) esperando
            <span v-if="pendingCriticalSummary.perishable_count > 0">
              ({{ pendingCriticalSummary.perishable_count }} de comida perecedera)
            </span>.
          </span>
        </div>

        <!-- Tarjeta temporal de sede recién visitada (Módulo 16, RF-01.2): puerta de
             entrada a la intervención oportunista en ≤ 3 toques. -->
        <div
          v-for="recent in recentLocations"
          :key="'recent-location-' + recent.location_id"
          class="vg-card vg-recent-location-card"
          data-testid="tech-recent-location-card"
          style="margin-bottom: 12px; border-left: 4px solid var(--color-primary); display: flex; flex-direction: column; gap: 6px;"
        >
          <strong style="font-family: var(--font-display); font-size: 14px; color: var(--color-ink);">
            Sede recién visitada (30 min) · {{ recent.location_name }}
          </strong>
          <span style="font-size: 12px; color: var(--color-ink-muted);">
            {{ graceWindowLabel(recent) }} por si surge otra avería in situ.
          </span>
          <button
            type="button"
            class="vg-btn vg-btn-primary"
            style="width: 100%; height: 44px; font-size: 14px; font-weight: 600;"
            data-testid="btn-open-recent-location-catalog"
            @click="openOpportunisticModal(recent)"
          >
            Otra máquina en esta sede
          </button>
        </div>

          <!-- Guardia sanitaria Art. II en ruta (QA-10, K3); no duplica las paradas de pendingCriticalStops -->
          <div
            v-if="pendingCriticalRouteStops.length > 0"
            data-testid="tech-pending-critical-banner"
            role="alert"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); border-radius: var(--radius-card); padding: 10px 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;"
          >
            <span style="display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700;">
              <VgIcon name="alert-triangle" size="sm" />
              <span>{{ pendingCriticalRouteStops.length }} parada(s) crítica(s) pendiente(s) en tu ruta</span>
            </span>
            <button type="button" class="vg-btn vg-btn-secondary" style="min-height: 44px; font-weight: 600;" @click="scrollToPendingCriticalStop()">Ir a la parada</button>
          </div>

          <!-- Carga inicial: el skeleton solo sustituye cuando no hay datos previos (Q2) -->
          <div v-if="isLoading && incidents.length === 0" class="vg-skeleton-card" data-testid="route-loading-skeleton" role="status" aria-label="Cargando ruta técnica">
            <div class="vg-skeleton-line" style="width: 45%;"></div>
            <div class="vg-skeleton-line" style="width: 80%;"></div>
            <div class="vg-skeleton-line" style="width: 60%;"></div>
          </div>

          <!-- Estado vacío -->
          <div
            v-else-if="filteredIncidents.length === 0"
            class="vg-empty-state"
            data-testid="tech-route-empty"
            style="background-color: var(--color-surface-card); border: 1px dashed var(--color-hairline); border-radius: var(--radius-card); padding: 36px 16px; text-align: center;"
          >
            <template v-if="routeMetrics.total > 0">
              <h3 style="font-family: var(--font-display); font-size: 16px; font-weight: 700; color: var(--color-slate); margin: 0 0 6px 0;">
                Sin averías con este filtro
              </h3>
              <p style="font-size: 13px; color: var(--color-ink-muted); margin: 0 0 12px 0;">
                Puedes volver a todas las paradas de tu ruta.
              </p>
              <button type="button" class="vg-btn vg-btn-primary" data-testid="btn-clear-tech-filter" style="min-height: 44px;" @click="filterStatus = 'ALL'">Restablecer filtro</button>
            </template>
            <template v-else>
              <div style="margin-bottom: 8px; color: var(--color-ink-muted);"><VgIcon name="check-circle" size="lg" /></div>
              <h3 style="font-family: var(--font-display); font-size: 16px; font-weight: 700; color: var(--color-slate); margin: 0 0 6px 0;">
                ¡Ruta al día!
              </h3>
              <p style="font-size: 13px; color: var(--color-ink-muted); margin: 0;">
                No tienes averías asignadas. Pulsa refrescar para revisar nuevas asignaciones de coordinación.
              </p>
            </template>
          </div>

          <!-- Incident Cards List (Optimized for Vertical Smartphone Viewport) -->
          <div v-else style="display: flex; flex-direction: column; gap: 12px;">
            <template v-for="incident in presentedRouteIncidents" :key="incident.id">
              <div
                v-if="activeInProgressIncidents.length > 0 && incident.id === activeInProgressIncidents[0].id"
                class="vg-tech-active-section"
                data-testid="tech-active-stops-section"
                style="flex-direction: row; align-items: center; justify-content: space-between; margin-bottom: 0; padding: 0 4px;"
              >
                <span style="font-family: var(--font-display); font-size: 13px; font-weight: 600; color: var(--color-slate);">En curso ahora</span>
                <span style="font-family: var(--font-body); font-size: 12px; font-weight: 700; color: var(--color-primary); font-variant-numeric: tabular-nums;">{{ activeInProgressIncidents.length }}</span>
              </div>
              <div
                :id="'technician-stop-' + incident.id"
                class="vg-route-card"
                :class="{ 'vg-route-card--active': isInProgress(incident), 'vg-route-card--critical': isCriticalCard(incident) }"
                :style="{
                  borderLeft: isPendingInfo(incident) ? cardBorderLeft(incident) : undefined,
                  boxShadow: highlightedIncidentId === incident.id
                    ? '0 0 0 2px var(--color-primary)'
                    : 'var(--shadow-card, 0 1px 3px rgba(0, 0, 0, 0.04))',
                  transition: 'box-shadow 220ms ease-out'
                }"
              >
            <!-- Card Header: Ticket & Badges -->
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
              <span style="font-family: monospace; font-size: 13px; font-weight: 700; color: var(--color-slate);">
                #{{ incident.ticket_code }}
              </span>
              <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                <IncidentBadge type="urgency" :value="incident.urgency" />
                <IncidentBadge type="status" :value="incident.status" />
                <!-- Insignia de escalado desde la parada del reponedor (Módulo 36, RF-04.1). -->
                <span
                  v-if="wasEscalatedByRestocker(incident)"
                  data-testid="tech-escalated-by-restocker"
                  style="display: inline-flex; align-items: center; padding: 2px 8px; border: 1px solid var(--color-warning-border); border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text); font-size: 11px; font-weight: 700;"
                >
                  Escalado por Reponedor In Situ
                </span>
                <!-- Insignia de trabajo local pendiente de envío (EARS 03.3.2) -->
                <span
                  v-if="offlineStopBadgeLabel(incident)"
                  data-testid="offline-stop-badge"
                  style="display: inline-flex; align-items: center; padding: 2px 8px; border: 1px solid; border-radius: var(--radius-interactive); font-family: var(--font-body); font-size: 11px; font-weight: 700;"
                  :style="offlineStopBadgeStyle(incident)"
                >
                  {{ offlineStopBadgeLabel(incident) }}
                </span>
                <!-- Trazabilidad oportunista (Módulo 16, RF-06.4). -->
                <IncidentBadge
                  v-if="opportunisticModeLabel(incident)"
                  :value="incident.opportunistic_mode"
                  type="opportunistic"
                  size="sm"
                />
              </div>
            </div>

            <!-- Machine and Location Info -->
            <div style="margin-bottom: 10px;">
              <div style="font-family: var(--font-display); font-size: 15px; font-weight: 700; color: var(--color-ink);">
                {{ incident.machine?.code || 'Máquina' }} · {{ incident.machine?.model || '' }}
              </div>
              <div style="font-size: 12px; color: var(--color-slate); margin-top: 2px;">
                {{ incident.machine?.floor_wing || 'Planta no especificada' }}
              </div>
              <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 2px;">
                {{ incident.location?.name || 'Sede' }} ({{ incident.location?.address || '' }})
              </div>

              <!-- Contrato SLA de la parada (Módulo 30, RF-07.4): visible online y offline,
                   con el motivo crítico sanitario y el contractual nunca confundidos. -->
              <div class="vg-sla-contract-row" data-testid="tech-stop-sla-contract">
                <span class="vg-sla-contract-badge">
                  {{ slaContractFor(incident).tier_label || 'Contrato sin asignar' }}
                </span>
                <span v-if="slaContractFor(incident).due_at" class="vg-sla-contract-deadline" data-testid="tech-stop-sla-deadline">
                  Vence: {{ formatSlaDeadline(slaContractFor(incident).due_at) }}
                </span>
                <span
                  v-if="slaContractFor(incident).critical_reason"
                  class="vg-sla-reason-badge"
                  :class="slaCriticalReasonClass(incident)"
                  data-testid="tech-stop-sla-critical-reason"
                >
                  {{ slaContractFor(incident).critical_reason_label }}
                </span>
              </div>

              <!-- Coincidencia en Sede (Módulo 36, D4): reponedores en turno
                   que ya trabajan esta misma sede. Solo lectura, nunca bloquea. -->
              <div
                v-if="siteCoincidenceFor(incident).length > 0"
                class="vg-alert vg-alert-info"
                data-testid="tech-site-coincidence"
                style="margin-top: 6px; font-size: 12px;"
              >
                <strong>Coincidencia en Sede:</strong>
                <div
                  v-for="entry in siteCoincidenceFor(incident)"
                  :key="entry.user_id || entry.operator_code || entry.name"
                  style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 2px;"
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

              <!-- Disponibilidad del repuesto en la furgoneta (Módulo 23, RF-05.4 / QA 3).
                   El descriptor lo calcula el servidor; la vista solo lo lee. -->
              <div v-if="incident.van_stock_readiness?.badge_label" style="margin-top: 6px;">
                <span
                  data-testid="tech-stop-van-stock-readiness"
                  :class="vanStockReadinessChipClass(incident.van_stock_readiness.status)"
                >
                  {{ incident.van_stock_readiness.badge_label }}
                </span>
              </div>

              <!-- Agrupación de la misma sede (RB-02.1 / RF-02.1): en la primera tarjeta
                   del grupo se anuncia cuántas máquinas del edificio esperan, para que el
                   técnico no las busque como paradas independientes. -->
              <div
                v-if="incident.colocation_count > 1 && incident.colocation_primary"
                class="vg-alert vg-alert-info"
                data-testid="tech-colocated-stops"
                style="margin-top: 6px; font-size: 12px; display: flex; align-items: center; gap: 6px;"
              >
                <VgIcon name="building" size="sm" />
                <span>{{ incident.colocation_count }} intervenciones en curso en esta sede, ordenadas por urgencia y SLA.</span>
              </div>
            </div>

            <!-- Description Box -->
            <div style="background-color: var(--color-canvas); border-radius: var(--radius-interactive); padding: 8px 10px; margin-bottom: 12px; font-size: 13px; color: var(--color-slate); line-height: 1.35;">
              <strong style="font-size: 11px; text-transform: uppercase; color: var(--color-ink-muted); display: block; margin-bottom: 2px;">
                Avería reportada:
              </strong>
              {{ incident.description }}
            </div>

            <!-- Nota Interna de Taller y foto del escalado (Módulo 36, RF-05.2.2).
                 El técnico SAT es el destinatario legítimo de la nota (Art. V.4);
                 se destaca aquí para que no tenga que abrir el hilo del ticket. -->
            <div
              v-if="hasWorkshopInternalContext(incident)"
              data-testid="tech-workshop-internal-note"
              style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); border-left: 3px solid var(--color-warning); color: var(--color-warning-text); border-radius: var(--radius-interactive); padding: 8px 10px; margin-bottom: 12px; font-size: 12px; line-height: 1.35;"
            >
              <strong style="display: block; font-size: 11px; text-transform: uppercase; margin-bottom: 3px;">
                Nota Interna de Taller (Confidencial)
              </strong>
              <p v-if="workshopInternalNote(incident)" style="margin: 0; white-space: pre-line;">
                {{ workshopInternalNote(incident) }}
              </p>
              <div v-if="incident.workshop_internal_note_at" style="margin-top: 3px; font-size: 11px; opacity: 0.85;">
                {{ formatTime(incident.workshop_internal_note_at) }}
                <span v-if="incident.workshop_internal_note_author">· {{ incident.workshop_internal_note_author }}</span>
              </div>
              <a
                v-if="workshopInternalPhoto(incident)"
                :href="workshopInternalPhoto(incident)"
                target="_blank"
                rel="noopener"
                style="display: inline-block; margin-top: 6px;"
              >
                <img
                  :src="workshopInternalPhoto(incident)"
                  data-testid="tech-workshop-internal-photo"
                  alt="Evidencia fotográfica del escalado"
                  style="max-height: 120px; max-width: 100%; border-radius: var(--radius-interactive); border: 1px solid var(--color-warning-border); object-fit: cover;"
                />
              </a>
            </div>

            <!-- Status Context Highlights -->
            <!-- 1. Intervención en curso banner -->
            <div
              v-if="isInProgress(incident)"
              style="background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); color: var(--color-info-text); border-radius: var(--radius-interactive); padding: 6px 10px; font-size: 12px; font-weight: 500; margin-bottom: 12px; display: flex; align-items: center; gap: 6px;"
            >
              <VgIcon name="clock" size="sm" />
              <span>Intervención en curso desde las {{ formatTime(incident.started_at) }}</span>
            </div>

            <!-- 2. Pendiente de repuesto banner -->
            <div
              v-if="isPendingParts(incident)"
              style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); color: var(--color-warning-text); border-radius: var(--radius-interactive); padding: 8px 10px; font-size: 12px; margin-bottom: 12px;"
            >
              <strong>En espera de repuesto:</strong>
              <div style="margin-top: 2px; font-style: italic;">
                "{{ incident.pending_parts_reason }}"
              </div>
            </div>

            <!-- 3. Parada pausada en espera de la sede (Módulo 11, RF-05.5, RNF-04) -->
            <div
              v-if="isPendingInfo(incident)"
              class="vg-pending-info-stop"
              data-testid="tech-stop-pending-info"
              :style="{
                backgroundColor: pendingInfoTokens.bg,
                border: '1px solid ' + pendingInfoTokens.border,
                color: pendingInfoTokens.color,
                borderRadius: 'var(--radius-interactive)',
                padding: '10px 12px',
                fontSize: '12px',
                marginBottom: '12px'
              }"
            >
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                <strong data-testid="tech-stop-pending-info-badge" style="font-size: 13px; font-weight: 700;">
                  En espera de sede
                </strong>
                <span data-testid="tech-stop-pending-info-timer" style="font-size: 12px; font-weight: 600;">
                  {{ pendingInfoElapsedLabel(incident) }}
                </span>
              </div>
              <div style="margin-top: 4px;">
                <strong>Causa:</strong> {{ pendingInfoReasonLabel(incident) }}
              </div>
              <p
                v-if="pendingInfoReasonText(incident)"
                style="margin: 4px 0 0 0; font-style: italic; line-height: 1.35;"
              >
                "{{ pendingInfoReasonText(incident) }}"
              </p>
              <p style="margin: 6px 0 0 0; line-height: 1.35;">
                Parada despriorizada: puede continuar con las siguientes visitas del día sin bloqueo de ruta.
              </p>
              <!-- Aviso de respuesta de la sede (RF-05.6, enmienda E-1): la respuesta
                   esperada ya está en el hilo y la pausa sigue viva hasta que el
                   técnico la cierre in situ (o el coordinador desde central). El aviso
                   lleva incorporada la reanudación de RF-02.2 para que el técnico actúe
                   donde lee: con el aviso visible la barra de acciones no repite el
                   botón (un solo control de reanudación por tarjeta). -->
              <div
                v-if="hasSiteResponseSincePause(incident)"
                data-testid="tech-stop-site-response"
                :style="{
                  marginTop: '8px',
                  paddingTop: '8px',
                  borderTop: '1px dashed ' + pendingInfoTokens.border,
                  lineHeight: 1.35
                }"
              >
                <strong role="status">La sede ha respondido · pendiente de tu reanudación</strong>
                <button
                  type="button"
                  class="vg-btn vg-btn-primary"
                  style="width: 100%; height: 44px; margin-top: 8px; font-size: 14px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 8px;"
                  data-testid="btn-resume-pending-info"
                  :disabled="isResumingPendingInfo"
                  @click="resumePendingInfoIntervention(incident)"
                >
                  <span v-if="!isResumingPendingInfo">Reanudar intervención in situ</span>
                  <span v-else>Reanudando...</span>
                </button>
              </div>
            </div>

            <!-- Módulo 28: guías rápidas de diagnóstico de la parada activa (RF-01, D3).
                 La selección de causa no rellena diagnóstico ni acción (Art. V.1). -->
            <TroubleshootingGuideAccordion
              v-if="(isAssigned(incident) || isInProgress(incident)) && (troubleshootingGuidesFor(incident).length > 0 || troubleshootingGuideWarningFor(incident))"
              :incident-id="incident.id"
              :machine-model="incident.machine?.model || incident.machine_model || ''"
              :breakdown-type="incident.category || ''"
              :machine-type="incident.machine?.machine_type || incident.machine_type_snapshot || ''"
              :guides="troubleshootingGuidesFor(incident)"
              :sanitary-warning="troubleshootingGuideWarningFor(incident)"
              :show-empty="troubleshootingGuidesFor(incident).length > 0"
              :collapsible="true"
              style="margin-bottom: 12px;"
              @apply-root-cause="applyGuideRootCause(incident, $event)"
            />

            <!-- EARS 01.2.3: el modelo sin guía lo declara sin añadir acciones y
                 sin bloquear la parada; sólo tras resolverse la búsqueda. -->
            <p
              v-if="(isAssigned(incident) || isInProgress(incident)) && hasTroubleshootingGuidesLoaded(incident) && troubleshootingGuidesFor(incident).length === 0"
              class="vg-guide-empty-inline"
              data-testid="guide-empty-inline"
            >
              Sin guía de diagnóstico para este modelo todavía.
            </p>

            <!-- Zona 2: Barra única de utilidades táctiles (44 px) -->
            <div class="vg-route-card__quick-bar">
              <button
                v-if="incident.location?.latitude !== null && incident.location?.latitude !== undefined"
                type="button"
                class="vg-btn vg-btn-secondary"
                aria-label="Navegar con GPS"
                title="Navegar con GPS"
                data-testid="btn-navigate-stop"
                @click="navigateToStopLocation(incident)"
              >
                <VgIcon name="navigation" size="sm" />
                <span>GPS</span>
              </button>
              <a
                v-if="incident.location?.contact_phone"
                :href="'tel:' + incident.location.contact_phone"
                class="vg-btn vg-btn-secondary"
                :aria-label="'Llamar a conserjería: ' + incident.location.contact_phone"
                style="text-decoration: none;"
              >
                <VgIcon name="phone" size="sm" />
                <span>Llamar</span>
              </a>
              <button
                type="button"
                class="vg-btn vg-btn-secondary vg-stop-comments-badge"
                style="min-height: 44px; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;"
                data-testid="btn-stop-comments"
                :aria-label="'Conversación de la parada: ' + commentCountOf(incident) + ' mensajes'"
                @click="openCommentsModal(incident)"
              >
                <VgIcon name="message-square" size="sm" />
                <span data-testid="stop-comments-count" style="font-variant-numeric: tabular-nums;">{{ commentCountOf(incident) }}</span>
                <span>mensajes</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-secondary"
                style="min-height: 44px; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;"
                data-testid="btn-stop-more"
                aria-label="Más acciones de la parada"
                @click="openStopMoreSheet(incident)"
              >
                <VgIcon name="more-horizontal" size="sm" />
                <span>Más</span>
              </button>
            </div>

            <!-- Zona 3: Barra primaria de acción y puertas sanitarias Art. II -->
            <div style="border-top: 1px solid var(--color-hairline); padding-top: 10px;">
              <div class="vg-route-card__cta" style="flex-direction: column;">
              <!-- Action Option 0: Reanudación in situ de la pausa con 1 toque (Módulo 11, RF-02.2, RF-02.3).
                   Cuando el aviso RF-05.6 está visible la acción vive dentro del aviso y
                   aquí no se repite: un solo control de reanudación por tarjeta. -->
              <button
                v-if="isPendingInfo(incident) && !hasSiteResponseSincePause(incident)"
                type="button"
                class="vg-btn vg-btn-primary vg-btn-lg"
                style="width: 100%; min-height: 48px; font-size: 15px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 8px;"
                data-testid="btn-resume-pending-info"
                :disabled="isResumingPendingInfo"
                @click="resumePendingInfoIntervention(incident)"
              >
                <span v-if="!isResumingPendingInfo">Reanudar intervención in situ</span>
                <span v-else>Reanudando...</span>
              </button>
              <div
                v-if="isPendingInfo(incident) && pendingInfoResumeError"
                role="alert"
                style="background-color: var(--color-error-bg); border: 1px solid var(--color-error); color: var(--color-error-text); padding: 8px 10px; border-radius: var(--radius-interactive); font-size: 12px; margin-top: 8px;"
              >
                {{ pendingInfoResumeError }}
              </div>

              <!-- Action Option 1: Start Intervention (when ASSIGNED) -->
              <div v-else-if="isAssigned(incident)">
                <button
                  type="button"
                  class="vg-btn vg-btn-primary vg-btn-lg"
                  style="width: 100%; min-height: 48px; font-size: 15px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 8px;"
                  :disabled="actionInProgressId === incident.id"
                  @click="startIntervention(incident)"
                >
                  <span v-if="actionInProgressId !== incident.id">Iniciar intervención</span>
                  <span v-else>Iniciando...</span>
                </button>
                <div v-if="shiftStatus !== 'ON_SHIFT'" style="margin-top: 6px; font-size: 12px; color: var(--color-ink-muted); text-align: center;">
                  Debes iniciar turno arriba para intervenir
                </div>
              </div>

              <!-- Action Option 2: In Progress Controls (when IN_PROGRESS) -->
              <div v-else-if="isInProgress(incident)" style="display: grid; grid-template-columns: 1fr auto; gap: 8px;">
                <button
                  type="button"
                  class="vg-btn vg-btn-primary vg-btn-lg"
                  style="min-height: 48px; font-size: 14px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 6px;"
                  @click="openResolveModal(incident)"
                >
                  Resolver avería
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary vg-btn-lg"
                  data-testid="btn-stop-pause-menu"
                  style="min-height: 48px; font-size: 13px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 6px;"
                  @click="openStopPauseSheet(incident)"
                >
                  Pausar
                </button>
              </div>

              <!-- Action Option 3: Resume from Missing Parts (when PENDING_PARTS) -->
              <div v-else-if="isPendingParts(incident)">
                <button
                  type="button"
                  class="vg-btn vg-btn-primary vg-btn-lg"
                  style="width: 100%; min-height: 48px; font-size: 15px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 8px;"
                  :disabled="actionInProgressId === incident.id"
                  @click="startIntervention(incident)"
                >
                  <span v-if="actionInProgressId !== incident.id">Reanudar intervención</span>
                  <span v-else>Reanudando...</span>
                </button>
                <div v-if="shiftStatus !== 'ON_SHIFT'" style="margin-top: 6px; font-size: 12px; color: var(--color-ink-muted); text-align: center;">
                  Debes iniciar turno arriba para intervenir
                </div>
              </div>
              </div>

              <!-- Módulo 29: Acta de Merma y reapertura sanitaria. La puerta
                   sanitaria de la ruta anuncia cuarentena o reloj vencido; el
                   modal verifica el estado real antes de permitir el alta. -->
              <div v-if="incident.sanitary_resolution_required && (incident.machine?.id || incident.machine_id)" style="margin-top: 8px;">
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary"
                  data-testid="btn-spoilage-lift"
                  @click="openSpoilageLiftModal(incident)"
                >
                  Acta de Merma APPCC y reapertura sanitaria
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary"
                  style="width: 100%; margin-top: 6px;"
                  data-testid="btn-technician-batch-recall"
                  @click="openBatchRecallBackup(incident)"
                >
                  Retirada de lote (respaldo SAT)
                </button>
                <p style="font-size: 11px; color: var(--color-ink-muted); margin: 4px 0 0 0;">
                  Respaldo SAT para máquinas en cuarentena por retirada de lote. El servidor resuelve
                  la campaña única pendiente; con varias campañas, ejecútala desde el Reponedor.
                </p>
              </div>
            </div>
          </div>
            </template>
          </div>
        </div>

        <!-- Barra de navegación inferior fija (< 768 px) / superior (>= 768 px) -->
        <nav class="vg-tech-bottom-nav" aria-label="Navegación principal del técnico">
          <button
            type="button"
            class="vg-tech-bottom-nav__item"
            :class="{ 'vg-tech-bottom-nav__item--active': resolvedActiveSection === 'route' }"
            data-testid="tech-tab-route"
            @click="selectSection('route')"
          >
            <VgIcon name="wrench" size="md" />
            <span>Averías</span>
            <span style="font-variant-numeric: tabular-nums;">{{ routeMetrics.total }}</span>
          </button>
          <button
            type="button"
            class="vg-tech-bottom-nav__item"
            :class="{ 'vg-tech-bottom-nav__item--active': resolvedActiveSection === 'preventive' }"
            data-testid="tech-tab-preventive"
            @click="selectSection('preventive')"
          >
            <VgIcon name="shield-check" size="md" />
            <span>Preventivo</span>
          </button>
          <button
            type="button"
            class="vg-tech-bottom-nav__item"
            :class="{ 'vg-tech-bottom-nav__item--active': resolvedActiveSection === 'van' }"
            data-testid="tech-tab-van"
            @click="selectSection('van')"
          >
            <VgIcon name="truck" size="md" />
            <span>Furgoneta</span>
            <span v-if="vanBadgeCount > 0" data-testid="tech-van-stock-badge" style="font-variant-numeric: tabular-nums;">{{ vanBadgeCount }}</span>
          </button>
          <button
            type="button"
            class="vg-tech-bottom-nav__item"
            :class="{ 'vg-tech-bottom-nav__item--active': resolvedActiveSection === 'more' }"
            data-testid="tech-tab-more"
            @click="selectSection('more')"
          >
            <VgIcon name="menu" size="md" />
            <span>Más</span>
          </button>
        </nav>

        <!-- Hoja contextual: Más acciones de la parada -->
        <ModalDialog
          :model-value="activeStopSheet === 'more'"
          :mobile-sheet="true"
          title="Más acciones de la parada"
          :subtitle="sheetIncident ? ('Ticket ' + sheetIncident.ticket_code) : ''"
          size="md"
          @update:model-value="$event ? null : closeStopSheet()"
          @close="closeStopSheet"
        >
          <div data-testid="tech-stop-more-sheet" style="display: flex; flex-direction: column; gap: 10px;">
            <div v-for="incident in (sheetIncident ? [sheetIncident] : [])" :key="'more-' + incident.id" style="display: flex; flex-direction: column; gap: 10px;">
              <div v-if="incident.machine?.id" style="display: flex; flex-direction: column; gap: 10px;">
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary"
                  style="min-height: 48px; justify-content: flex-start; gap: 8px;"
                  data-testid="btn-machine-history"
                  @click="openMachineHistoryModal(incident)"
                >
                  <VgIcon name="clock" size="sm" />
                  <span>Historial de la máquina</span>
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary"
                  style="min-height: 48px; justify-content: flex-start; gap: 8px;"
                  data-testid="btn-open-dex-audit"
                  @click="openDexModal(incident)"
                >
                  <VgIcon name="file-text" size="sm" />
                  <span>Importar .dex</span>
                </button>
              </div>
              <button
                v-if="(isAssigned(incident) || isInProgress(incident)) && canOpenOpportunistic"
                type="button"
                class="vg-btn vg-btn-secondary"
                style="min-height: 48px; justify-content: flex-start; gap: 8px;"
                data-testid="btn-opportunistic-other-machine"
                @click="openOpportunisticModal(incident)"
              >
                <VgIcon name="plus" size="sm" />
                <span>Otra máquina en esta sede</span>
              </button>
              <button
                v-if="canPausePendingInfo(incident) && !isInProgress(incident)"
                type="button"
                class="vg-btn vg-btn-secondary"
                style="min-height: 48px; justify-content: flex-start; gap: 8px;"
                data-testid="btn-pause-no-access"
                @click="openPendingInfoPauseModal(incident)"
              >
                <VgIcon name="lock" size="sm" />
                <span>Pausar por falta de acceso</span>
              </button>
            </div>
          </div>
          <template #footer>
            <button type="button" class="vg-btn vg-btn-secondary" style="min-height: 48px;" @click="closeStopSheet">Cerrar</button>
          </template>
        </ModalDialog>

        <!-- Hoja contextual: Pausar intervención -->
        <ModalDialog
          :model-value="activeStopSheet === 'pause'"
          :mobile-sheet="true"
          title="Pausar intervención"
          :subtitle="sheetIncident ? ('Ticket ' + sheetIncident.ticket_code) : ''"
          size="md"
          @update:model-value="$event ? null : closeStopSheet()"
          @close="closeStopSheet"
        >
          <div data-testid="tech-pause-choice-sheet" style="display: flex; flex-direction: column; gap: 10px;">
            <div v-for="incident in (sheetIncident ? [sheetIncident] : [])" :key="'pause-' + incident.id" style="display: flex; flex-direction: column; gap: 10px;">
              <button
                type="button"
                class="vg-btn vg-btn-secondary"
                style="min-height: 48px; justify-content: flex-start; gap: 8px;"
                data-testid="btn-pause-parts"
                @click="openPauseModal(incident)"
              >
                <VgIcon name="package" size="md" />
                <span>Falta de repuesto</span>
              </button>
              <button
                v-if="canPausePendingInfo(incident)"
                type="button"
                class="vg-btn vg-btn-secondary"
                style="min-height: 48px; justify-content: flex-start; gap: 8px;"
                data-testid="btn-pause-no-access"
                @click="openPendingInfoPauseModal(incident)"
              >
                <VgIcon name="lock" size="md" />
                <span>Falta de acceso / bloqueo de sede</span>
              </button>
            </div>
          </div>
          <template #footer>
            <button type="button" class="vg-btn vg-btn-secondary" style="min-height: 48px;" @click="closeStopSheet">Cerrar</button>
          </template>
        </ModalDialog>

        <!-- Hoja contextual: Turno y jornada -->
        <ModalDialog
          :model-value="showShiftSheet"
          :mobile-sheet="true"
          title="Turno y jornada"
          subtitle="Control de fichaje y resumen del día"
          size="md"
          @update:model-value="showShiftSheet = $event"
          @close="closeShiftSheet"
        >
          <div data-testid="tech-shift-sheet" style="display: flex; flex-direction: column; gap: 12px;">
            <div data-testid="shift-control-bar" style="display: flex; flex-direction: column; gap: 10px;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span
                  style="width: 10px; height: 10px; border-radius: 50%; display: inline-block;"
                  :style="{
                    backgroundColor: shiftStatus === 'ON_SHIFT' ? 'var(--color-success)' : (shiftStatus === 'MEAL_BREAK' ? 'var(--color-warning)' : 'var(--color-ink-muted)')
                  }"
                ></span>
                <span style="font-size: 13px; font-weight: 600; color: var(--color-slate);">
                  {{ shiftStatus === 'ON_SHIFT' ? 'En turno' : (shiftStatus === 'MEAL_BREAK' ? 'Pausa comida' : 'Fuera de turno') }}
                </span>
              </div>
              <div style="display: flex; flex-direction: column; gap: 8px;">
                <button
                  v-if="shiftStatus === 'OFF_SHIFT'"
                  type="button"
                  class="vg-btn vg-btn-primary"
                  style="min-height: 48px;"
                  :disabled="isShiftLoading"
                  @click="startShift"
                >
                  Iniciar turno
                </button>
                <template v-else-if="shiftStatus === 'ON_SHIFT'">
                  <button
                    type="button"
                    class="vg-btn vg-btn-secondary"
                    style="min-height: 48px; display: inline-flex; align-items: center; gap: 6px;"
                    :disabled="isShiftLoading"
                    @click="pauseMealShift"
                  >
                    <VgIcon name="coffee" size="sm" />
                    <span>Pausa comida</span>
                  </button>
                  <button
                    type="button"
                    class="vg-btn vg-btn-secondary"
                    style="min-height: 48px; color: var(--color-urgency-critical); display: inline-flex; align-items: center; gap: 6px;"
                    :disabled="isShiftLoading"
                    @click="closeShiftSheet(); openShiftHandoverModal()"
                  >
                    <VgIcon name="square" size="sm" />
                    <span>Cerrar turno / Relevo</span>
                  </button>
                </template>
                <template v-else-if="shiftStatus === 'MEAL_BREAK'">
                  <button
                    type="button"
                    class="vg-btn vg-btn-primary"
                    style="min-height: 48px;"
                    :disabled="isShiftLoading"
                    @click="resumeMealShift"
                  >
                    Reanudar
                  </button>
                  <button
                    type="button"
                    class="vg-btn vg-btn-secondary"
                    style="min-height: 48px; color: var(--color-urgency-critical); display: inline-flex; align-items: center; gap: 6px;"
                    :disabled="isShiftLoading"
                    @click="closeShiftSheet(); openShiftHandoverModal()"
                  >
                    <VgIcon name="square" size="sm" />
                    <span>Cerrar turno / Relevo</span>
                  </button>
                </template>
              </div>
            </div>

            <div
              data-testid="shift-today-summary"
              style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding-top: 8px; border-top: 1px solid var(--color-hairline);"
            >
              <span style="font-family: var(--font-body); font-size: 12px; color: var(--color-ink-muted);">
                Hoy:
                <strong style="font-family: var(--font-display); font-size: 14px; font-weight: 500; color: var(--color-slate); font-variant-numeric: tabular-nums;">
                  {{ todayEffectiveFormatted }}
                </strong>
                efectivas ·
                <strong style="font-family: var(--font-display); font-size: 14px; font-weight: 500; color: var(--color-slate); font-variant-numeric: tabular-nums;">
                  {{ todayMealBreakFormatted }}
                </strong>
                de comida
              </span>
            </div>

            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="btn-open-my-hours"
              style="min-height: 48px; justify-content: flex-start; gap: 8px;"
              @click="closeShiftSheet(); openMyHours()"
            >
              <VgIcon name="clock" size="sm" />
              <span>Mis Horas</span>
            </button>
          </div>
          <template #footer>
            <button type="button" class="vg-btn vg-btn-secondary" style="min-height: 48px;" @click="closeShiftSheet">Cerrar</button>
          </template>
        </ModalDialog>
      </div>

      <!-- =================================================================== -->
      <!-- MODAL 0: INTERACTIVE ROUTE MAP (RF-MAP-06, RF-MAP-07, RF-MAP-08) -->
      <!-- =================================================================== -->
      <TechnicianRouteMapModal v-model="showRouteMapModal" />

      <!-- =================================================================== -->
      <!-- MODAL 0-bis: MACHINE INCIDENT HISTORY (read-only, EARS H.1-H.6) -->
      <!-- =================================================================== -->
      <TechnicianMachineHistoryModal
        v-model="showMachineHistoryModal"
        :machine="historyMachine"
        @close="closeMachineHistoryModal"
        @open-official-act="openSpoilageOfficialAct"
      />

      <!-- =================================================================== -->
      <!-- MODAL 0-ter: CUARENTENAS ACTIVAS PARA EL TÉCNICO (C2, C1, C3)       -->
      <!-- =================================================================== -->
      <TechnicianSanitaryQuarantineListModal
        v-model="showSanitaryQuarantineListModal"
        @close="closeSanitaryQuarantineList"
        @lift="openSpoilageLiftFromQuarantine"
      />

      <!-- =================================================================== -->
      <!-- MODAL: HILO DE CONVERSACIÓN DE LA PARADA (Módulo 10, canal TÉCNICO)  -->
      <!-- =================================================================== -->
      <IncidentCommentThreadModal
        :is-open="showCommentsModal"
        :incident-id="selectedCommentIncident?.id ?? null"
        :ticket-code="selectedCommentIncident?.ticket_code ?? null"
        role="TECHNICIAN"
        @close="closeCommentsModal"
        @comment-added="onCommentAdded"
      />

      <!-- =================================================================== -->
      <!-- MODAL 24-A: PAUSA SIN CONEXIÓN (Módulo 24, RF-03.1.2, EARS 03.4)      -->
      <!-- =================================================================== -->
      <ModalDialog
        v-model="showOfflinePauseModal"
        :mobile-sheet="true"
        :close-on-backdrop="!offlinePauseDraftIsDirty"
        :close-on-escape="!offlinePauseDraftIsDirty"
        title="Pausar intervención sin conexión"
        :subtitle="offlinePauseIncident ? ('Ticket ' + offlinePauseIncident.ticket_code + ' · ' + (offlinePauseIncident.machine?.code || '')) : ''"
        size="md"
        @close="closeOfflinePauseModal"
      >
        <form @submit.prevent="submitOfflinePause">
          <div style="background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); border-radius: var(--radius-interactive); padding: 10px 12px; font-family: var(--font-body); font-size: 12px; color: var(--color-info-text); margin-bottom: 14px; line-height: 1.4;">
            La pausa se guarda en el dispositivo con la hora real y se enviará al recuperar cobertura.
            La insignia «Pendiente de sincronizar» quedará visible en la parada.
          </div>

          <div v-if="offlinePauseOperation === 'PAUSE_INCIDENT_PENDING_INFO'" style="margin-bottom: 14px;">
            <label for="offline-pause-category" style="display: block; font-family: var(--font-body); font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Causa tipificada <span style="color: var(--color-error-text);">*</span>
            </label>
            <select
              id="offline-pause-category"
              v-model="offlinePauseCategory"
              class="vg-select"
              :disabled="isOfflinePausing"
              style="min-height: 44px; width: 100%;"
            >
              <option value="">Selecciona el motivo…</option>
              <option v-for="category in pauseReasonCategories" :key="category.value" :value="category.value">
                {{ category.label }}
              </option>
            </select>
          </div>

          <div style="margin-bottom: 14px;">
            <label for="offline-pause-reason" style="display: block; font-family: var(--font-body); font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Justificación de la pausa (mínimo {{ offlinePauseOperation === 'PAUSE_INCIDENT_PENDING_INFO' ? 20 : 10 }} caracteres) <span style="color: var(--color-error-text);">*</span>
            </label>
            <textarea
              id="offline-pause-reason"
              v-model="offlinePauseReason"
              class="vg-textarea"
              rows="3"
              :disabled="isOfflinePausing"
              placeholder="Describe la pieza que falta o el impedimento real encontrado in situ…"
            ></textarea>
          </div>

          <div
            v-if="offlineSealRequiredForPause()"
            data-testid="offline-sanitary-seal-block"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); border-radius: var(--radius-card); padding: 12px; margin-bottom: 14px; line-height: 1.45;"
          >
            <div style="font-family: var(--font-display); font-size: 15px; font-weight: 500; margin-bottom: 6px;">
              Alerta sanitaria crítica (Art. II)
            </div>
            <p style="font-family: var(--font-body); font-size: 13px; margin: 0 0 10px 0;">
              Máquina de alimentos perecederos. La pausa solo se guarda si confirmas el precinto físico in situ.
            </p>
            <label style="display: flex; align-items: flex-start; gap: 10px; min-height: 44px; cursor: pointer; font-family: var(--font-body); font-size: 13px;">
              <input type="checkbox" v-model="sanitarySealConfirmed" style="width: 20px; height: 20px; margin-top: 2px; flex: 0 0 auto;" />
              <span>
                Confirmo que he precintado físicamente la máquina / inhabilitado la venta in situ
                y acudiré a una zona con cobertura al finalizar para transmitir la alerta sanitaria.
              </span>
            </label>
          </div>

          <div
            v-if="offlinePauseError"
            role="alert"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px; border-radius: var(--radius-interactive); font-family: var(--font-body); font-size: 13px; margin-bottom: 14px;"
          >
            {{ offlinePauseError }}
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--color-hairline); padding-top: 14px;">
            <button type="button" class="vg-btn vg-btn-secondary" style="min-height: 44px; padding: 0 14px;" :disabled="isOfflinePausing" @click="closeOfflinePauseModal">
              Cancelar
            </button>
            <button type="submit" class="vg-btn vg-btn-primary" style="min-height: 44px; padding: 0 14px; font-weight: 600;" :disabled="isOfflinePausing">
              {{ isOfflinePausing ? 'Guardando en la bandeja…' : 'Guardar pausa sin conexión' }}
            </button>
          </div>
        </form>
      </ModalDialog>

      <!-- =================================================================== -->
      <!-- MODAL 24-B: COMENTARIO IN SITU SIN CONEXIÓN (RF-03.1.5, D3)          -->
      <!-- =================================================================== -->
      <ModalDialog
        v-model="showOfflineCommentModal"
        :mobile-sheet="true"
        :close-on-backdrop="!offlineCommentDraftIsDirty"
        :close-on-escape="!offlineCommentDraftIsDirty"
        title="Comentario sin conexión"
        :subtitle="offlineCommentIncident ? ('Ticket ' + offlineCommentIncident.ticket_code + ' · ' + (offlineCommentIncident.machine?.code || '')) : ''"
        size="md"
        @close="closeOfflineCommentModal"
      >
        <form @submit.prevent="submitOfflineComment">
          <div style="background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); border-radius: var(--radius-interactive); padding: 10px 12px; font-family: var(--font-body); font-size: 12px; color: var(--color-info-text); margin-bottom: 14px; line-height: 1.4;">
            El mensaje viaja en la bandeja local con la cuota de 5 fotografías o 25 MB.
            La firma digital no consume ese cupo.
          </div>

          <div style="margin-bottom: 14px;">
            <label for="offline-comment-text" style="display: block; font-family: var(--font-body); font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Mensaje o nota de taller <span style="color: var(--color-error-text);">*</span>
            </label>
            <textarea
              id="offline-comment-text"
              v-model="offlineCommentText"
              class="vg-textarea"
              rows="3"
              :disabled="isOfflineCommenting"
              placeholder="Describe lo observado o lo actuado in situ…"
            ></textarea>
          </div>

          <label style="display: flex; align-items: center; gap: 10px; min-height: 44px; margin-bottom: 12px; font-family: var(--font-body); font-size: 13px; color: var(--color-slate); cursor: pointer;">
            <input type="checkbox" v-model="offlineCommentInternal" style="width: 20px; height: 20px;" />
            <span>Nota Interna de Taller (oculta al Portal de Sede, Art. V.4)</span>
          </label>

          <div style="margin-bottom: 14px;">
            <label for="offline-comment-photo" style="display: block; font-family: var(--font-body); font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Evidencia fotográfica (opcional · JPG, PNG o WebP · máx. 5 MB)
            </label>
            <input
              id="offline-comment-photo"
              type="file"
              accept=".jpg,.jpeg,.png,.webp"
              :disabled="isOfflineCommenting"
              style="min-height: 44px; width: 100%; font-family: var(--font-body); font-size: 13px;"
              @change="handleOfflineCommentPhoto"
            />
            <div v-if="offlineCommentPhoto" style="font-family: var(--font-body); font-size: 12px; color: var(--color-ink-muted); margin-top: 4px;">
              Adjunta: {{ offlineCommentPhoto.name }}
            </div>
            <div v-if="offlineCommentPhotoError" style="font-family: var(--font-body); font-size: 12px; color: var(--color-error-text); margin-top: 4px;">
              {{ offlineCommentPhotoError }}
            </div>
          </div>

          <div
            v-if="offlineCommentError"
            role="alert"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px; border-radius: var(--radius-interactive); font-family: var(--font-body); font-size: 13px; margin-bottom: 14px;"
          >
            {{ offlineCommentError }}
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--color-hairline); padding-top: 14px;">
            <button type="button" class="vg-btn vg-btn-secondary" style="min-height: 44px; padding: 0 14px;" :disabled="isOfflineCommenting" @click="closeOfflineCommentModal">
              Cancelar
            </button>
            <button type="submit" class="vg-btn vg-btn-primary" style="min-height: 44px; padding: 0 14px; font-weight: 600;" :disabled="isOfflineCommenting">
              {{ isOfflineCommenting ? 'Guardando en la bandeja…' : 'Guardar comentario sin conexión' }}
            </button>
          </div>
        </form>
      </ModalDialog>

      <!-- =================================================================== -->
      <!-- MODAL 24-C: CHECKLIST PREVENTIVO SIN CONEXIÓN (RF-03.1.4)             -->
      <!-- =================================================================== -->
      <ModalDialog
        v-model="showOfflineChecklistModal"
        :mobile-sheet="true"
        :close-on-backdrop="!offlineChecklistDraftIsDirty"
        :close-on-escape="!offlineChecklistDraftIsDirty"
        :title="offlineChecklistIsReinspection ? 'Reinspección sanitaria sin conexión' : 'Checklist preventivo sin conexión'"
        :subtitle="offlineChecklistOrder ? ((offlineChecklistOrder.order_code || 'Orden') + ' · ' + (offlineChecklistOrder.machine_code || '')) : ''"
        size="md"
        @close="closeOfflineChecklistModal"
      >
        <form @submit.prevent="submitOfflineChecklist">
          <div style="background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); border-radius: var(--radius-interactive); padding: 10px 12px; font-family: var(--font-body); font-size: 12px; color: var(--color-info-text); margin-bottom: 14px; line-height: 1.4;">
            La inspección se guarda con la hora real en la bandeja del dispositivo y se enviará al recuperar cobertura.
          </div>

          <div style="margin-bottom: 14px;">
            <label for="offline-checklist-temperature" style="display: block; font-family: var(--font-body); font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Temperatura medida (°C)
            </label>
            <input
              id="offline-checklist-temperature"
              v-model="offlineChecklistTemperature"
              class="vg-input"
              type="number"
              step="0.1"
              min="-5"
              max="25"
              inputmode="decimal"
              :disabled="isOfflineChecklistSubmitting"
              placeholder="Ej: 3,5"
              style="min-height: 44px;"
            />
          </div>

          <div v-if="!offlineChecklistIsReinspection" style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px;">
            <div
              v-for="item in offlineChecklistItems"
              :key="item.item_code"
              data-testid="offline-checklist-item"
              style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px 12px;"
            >
              <div style="font-family: var(--font-body); font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
                <span v-if="item.is_critical" style="color: var(--color-error-text);">● </span>{{ item.title }}
              </div>
              <select
                v-model="item.status"
                class="vg-select"
                :disabled="isOfflineChecklistSubmitting"
                style="min-height: 44px; width: 100%;"
              >
                <option value="">Sin responder…</option>
                <option value="PASS">Conforme</option>
                <option value="WARN">Aviso</option>
                <option value="FAIL">No conforme</option>
              </select>
              <textarea
                v-if="item.status === 'WARN' || item.status === 'FAIL'"
                v-model="item.observations"
                class="vg-textarea"
                rows="2"
                :disabled="isOfflineChecklistSubmitting"
                placeholder="Justifica el resultado desfavorable…"
                style="margin-top: 8px;"
              ></textarea>
            </div>
          </div>

          <div v-else style="margin-bottom: 14px;">
            <label for="offline-reinspection-notes" style="display: block; font-family: var(--font-body); font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Comprobación técnica realizada <span style="color: var(--color-error-text);">*</span>
            </label>
            <textarea
              id="offline-reinspection-notes"
              v-model="offlineChecklistReinspectionNotes"
              class="vg-textarea"
              rows="3"
              :disabled="isOfflineChecklistSubmitting"
              placeholder="Detalla la verificación térmica y sanitaria efectuada in situ…"
            ></textarea>
          </div>

          <div v-if="!offlineChecklistIsReinspection" style="margin-bottom: 14px;">
            <label for="offline-checklist-notes" style="display: block; font-family: var(--font-body); font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Observaciones generales
            </label>
            <textarea
              id="offline-checklist-notes"
              v-model="offlineChecklistGeneralNotes"
              class="vg-textarea"
              rows="2"
              :disabled="isOfflineChecklistSubmitting"
              placeholder="Anotaciones de la inspección para el expediente…"
            ></textarea>
          </div>

          <div
            v-if="offlineChecklistSealRequired"
            data-testid="offline-preventive-seal-block"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); border-radius: var(--radius-card); padding: 12px; margin-bottom: 14px; line-height: 1.45;"
          >
            <div style="font-family: var(--font-display); font-size: 15px; font-weight: 500; margin-bottom: 6px;">
              Alerta sanitaria crítica (Art. II)
            </div>
            <p style="font-family: var(--font-body); font-size: 13px; margin: 0 0 10px 0;">
              La inspección ha detectado un resultado desfavorable en una máquina de alimentos perecederos.
            </p>
            <label style="display: flex; align-items: flex-start; gap: 10px; min-height: 44px; cursor: pointer; font-family: var(--font-body); font-size: 13px;">
              <input type="checkbox" v-model="offlineChecklistSealConfirmed" style="width: 20px; height: 20px; margin-top: 2px; flex: 0 0 auto;" />
              <span>
                Confirmo que he precintado físicamente la máquina / inhabilitado la venta in situ
                y acudiré a una zona con cobertura al finalizar para transmitir la alerta sanitaria.
              </span>
            </label>
          </div>

          <div
            v-if="offlineChecklistError"
            role="alert"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px; border-radius: var(--radius-interactive); font-family: var(--font-body); font-size: 13px; margin-bottom: 14px;"
          >
            {{ offlineChecklistError }}
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--color-hairline); padding-top: 14px;">
            <button type="button" class="vg-btn vg-btn-secondary" style="min-height: 44px; padding: 0 14px;" :disabled="isOfflineChecklistSubmitting" @click="closeOfflineChecklistModal">
              Cancelar
            </button>
            <button type="submit" class="vg-btn vg-btn-primary" style="min-height: 44px; padding: 0 14px; font-weight: 600;" :disabled="isOfflineChecklistSubmitting">
              {{ isOfflineChecklistSubmitting ? 'Guardando en la bandeja…' : 'Guardar inspección sin conexión' }}
            </button>
          </div>
        </form>
      </ModalDialog>

      <!-- =================================================================== -->
      <!-- MODAL: INTERVENCIÓN OPORTUNISTA IN SITU (Módulo 16, T-OPP-11)          -->
      <!-- =================================================================== -->
      <!-- MODAL AUDITORÍA EVA-DTS: historial en unidades, alerta térmica y M16 (Módulo 39, T-DEX-12) -->
      <ModalDialog
        v-model="showDexModal"
        :mobile-sheet="true"
        :close-on-backdrop="!dexDraftIsDirty"
        :close-on-escape="!dexDraftIsDirty"
        :show-close-button="!dexDraftIsDirty"
        title="Auditoría EVA-DTS"
        :subtitle="(dexMachine?.code || 'Máquina') + ' · volcado .dex de la parada'"
        size="md"
        @close="closeDexModal"
      >
        <div v-if="showDexModal" data-testid="technician-dex-modal">

          <p v-if="dexError" role="alert" data-testid="technician-dex-error" style="font-size: 12px; color: var(--color-error-text); background-color: var(--color-error-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;">{{ dexError }}</p>
          <p v-if="dexSuccess" data-testid="technician-dex-success" style="font-size: 12px; color: var(--color-success-text); background-color: var(--color-success-bg); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 10px;">{{ dexSuccess }}</p>

          <label style="display: block; font-size: 12px; font-weight: 600; margin: 14px 0 4px 0;">Volcado EVA-DTS (.dex, máx. 1 MB)</label>
          <div class="vg-file-field">
            <input
              id="technician-dex-file-input"
              type="file"
              accept=".dex,text/plain"
              class="visually-hidden"
              style="font-size: 16px;"
              data-testid="technician-dex-file"
              aria-label="Volcado EVA-DTS (.dex, máx. 1 MB)"
              @change="handleDexFile"
            />
            <label
              for="technician-dex-file-input"
              class="vg-btn vg-btn-secondary vg-file-trigger"
              data-testid="technician-dex-file-trigger"
              style="display: inline-flex; cursor: pointer;"
            >Seleccionar archivo .dex</label>
          </div>
          <p style="font-size: 11px; color: var(--color-ink-muted); margin: 4px 0 0 0;">{{ dexFileName || 'Ningún archivo seleccionado' }}</p>

          <div v-if="dexPreview" data-testid="technician-dex-preview" style="margin-top: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 9px 10px; font-size: 12px;">
            <div style="display: flex; justify-content: space-between; gap: 8px;">
              <span>Unidades vendidas (VA1)</span>
              <strong>{{ dexPreview.va1_total_vend_units ?? '—' }}</strong>
            </div>
            <div style="display: flex; justify-content: space-between; gap: 8px; margin-top: 4px;">
              <span>Eventos EA1/EA2</span>
              <strong>{{ dexPreview.events?.length || 0 }}</strong>
            </div>
            <p style="font-size: 10px; color: var(--color-ink-muted); margin: 5px 0 0 0;">Solo unidades y códigos; el técnico no recibe importes ni CA3 (Art. V.4).</p>
          </div>

          <div v-if="dexThermalAudit" data-testid="technician-dex-thermal-banner" style="margin-top: 10px; border-left: 3px solid var(--color-error-text); background-color: var(--color-error-bg); color: var(--color-error-text); border-radius: var(--radius-interactive); padding: 9px 10px; font-size: 12px;">
            <strong style="display: block;">Alerta térmica · {{ dexThermalAudit.audit_code || 'DEX' }}</strong>
            <span>La cadena de frío aparece comprometida. Abre el alta oportunista M16 con la nota interna del volcado.</span>
            <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px;">
              <button type="button" class="vg-btn vg-btn-primary vg-btn-sm" data-testid="technician-dex-opportunistic" @click="openDexOpportunistic(dexThermalAudit)">Abrir alta oportunista M16</button>
              <button v-if="dexIncident?.id" type="button" class="vg-btn vg-btn-secondary vg-btn-sm" data-testid="technician-dex-internal-note" :disabled="dexSubmitting" @click="attachDexInternalNote(dexThermalAudit)">Nota interna del ticket</button>
            </div>
          </div>

          <div style="margin-top: 16px;">
            <h3 style="font-family: var(--font-display); font-size: 13px; margin: 0 0 6px 0;">Historial de auditorías</h3>
            <p v-if="dexLoading" style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">Cargando historial…</p>
            <p v-else-if="dexHistory.length === 0" data-testid="technician-dex-history-empty" style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">Sin auditorías .dex registradas en esta máquina.</p>
            <ul v-else data-testid="technician-dex-history" style="list-style: none; padding: 0; margin: 0; display: grid; gap: 6px;">
              <li v-for="audit in dexHistory" :key="audit.id" style="border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 7px 8px; font-size: 12px;">
                <div style="display: flex; justify-content: space-between; gap: 6px;">
                  <strong>{{ audit.audit_code || ('DEX #' + audit.id) }}</strong>
                  <span style="color: var(--color-ink-muted);">{{ formatDateTime(audit.captured_at) }}</span>
                </div>
                <div style="margin-top: 3px; color: var(--color-slate);">
                  VA1 {{ dexAuditUnits(audit) }} u · Δ {{ dexAuditDeltaLabel(audit) }} · {{ audit.delta_source || '—' }}
                </div>
                <div v-if="dexAuditHasThermal(audit)" style="margin-top: 5px;">
                  <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" data-testid="technician-dex-history-opportunistic" @click="openDexOpportunistic(audit)">Alta oportunista M16</button>
                </div>
              </li>
            </ul>
          </div>

          <div v-if="pendingDexMutations.length" data-testid="technician-dex-queue" style="margin-top: 14px;">
            <h3 style="font-family: var(--font-display); font-size: 13px; margin: 0 0 6px 0;">Cola offline .dex</h3>
            <div v-for="item in pendingDexMutations" :key="item.client_mutation_id" style="border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 7px 8px; margin-bottom: 6px; font-size: 11px;">
              <div style="display: flex; justify-content: space-between; gap: 6px;">
                <strong>{{ item.original_filename || 'volcado.dex' }}</strong>
                <span>{{ item.status }}</span>
              </div>
              <div v-if="item.conflict_reason" style="color: var(--color-error-text); margin-top: 3px;">{{ item.conflict_reason }}</div>
              <button v-if="item.status === 'CONFLICT'" type="button" class="vg-btn vg-btn-secondary vg-btn-sm" style="margin-top: 5px;" @click="archiveDexConflict(item)">Archivar conflicto</button>
            </div>
            <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" data-testid="btn-sync-dex" :disabled="isSyncingDex" @click="syncPendingDexAudits">{{ isSyncingDex ? 'Sincronizando…' : 'Sincronizar .dex pendientes' }}</button>
          </div>
          <p v-if="dexSyncMessage" style="font-size: 11px; color: var(--color-success-text); margin-top: 8px;">{{ dexSyncMessage }}</p>
          <p v-if="dexSyncError" style="font-size: 11px; color: var(--color-error-text); margin-top: 8px;">{{ dexSyncError }}</p>
        </div>

        <template #footer>
          <div style="display: flex; justify-content: flex-end; gap: 8px;">
            <button type="button" class="vg-btn vg-btn-secondary" data-testid="btn-close-dex" @click="closeDexModal">
              Cancelar
            </button>
            <button type="button" class="vg-btn vg-btn-primary" data-testid="btn-import-dex" :disabled="!dexFile || !dexPreview || dexSubmitting" @click="submitDexAudit">
              {{ dexSubmitting ? 'Importando…' : (isBrowserOffline() ? 'Guardar .dex sin conexión' : 'Importar .dex') }}
            </button>
          </div>
        </template>
      </ModalDialog>

      <TechnicianOpportunisticModal
        v-model="showOpportunisticModal"
        :location-id="opportunisticLocation?.location_id ?? null"
        :location-name="opportunisticLocation?.location_name ?? ''"
        :dex-audit-context="opportunisticDexContext"
        @created="handleOpportunisticClosed"
        @assumed="handleOpportunisticClosed"
        @close="showOpportunisticModal = false"
      />

      <!-- =================================================================== -->
      <!-- MODAL 6: PAUSA POR FALTA DE ACCESO / BLOQUEO DE SEDE (Módulo 11, T-PAUSE-18) -->
      <!-- =================================================================== -->
      <PendingInfoPauseModal
        :is-open="showPendingInfoPauseModal"
        :incident="pendingInfoIncident"
        role="TECHNICIAN"
        @close="closePendingInfoPauseModal"
        @paused="handlePendingInfoPaused"
      />

      <!-- =================================================================== -->
      <!-- MODAL 1: PAUSE BY REPLACEMENT PART (RF-REP-03, RF-REP-04 / T-SPARE-16, T-SPARE-17) -->
      <!-- =================================================================== -->
      <TechnicianSparePartsPauseModal
        v-model="showPauseModal"
        :incident="selectedIncident"
        @paused="handleIncidentPaused"
        @close="closePauseModal"
      />

      <!-- =================================================================== -->
      <!-- MODAL 2: STRICT RESOLUTION MODAL (RF-08 / EARS 8.1, 8.2 / ART. V.1) -->
      <!-- =================================================================== -->
      <ModalDialog
        v-model="showResolveModal"
        :mobile-sheet="true"
        :close-on-backdrop="!resolveDraftIsDirty"
        :close-on-escape="!resolveDraftIsDirty"
        title="Documentar Resolución Técnica"
        :subtitle="selectedIncident ? ('Ticket #' + selectedIncident.ticket_code + ' · ' + (selectedIncident.machine?.code || '')) : ''"
        size="md"
        @close="closeResolveModal"
      >
        <form v-if="selectedIncident" @submit.prevent="submitResolve">
          <!-- Legal / Constitutional Alert Note -->
          <div style="background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); border-radius: var(--radius-interactive); padding: 10px 12px; font-size: 12px; color: var(--color-info-text); margin-bottom: 14px; line-height: 1.4;">
            <strong>Constitución (Art. V.1) y RF-08:</strong> El cierre de avería exige obligatoriamente un mínimo de <strong>20 caracteres descriptivos</strong> tanto en el diagnóstico como en la solución aplicada para garantizar la trazabilidad de taller.
          </div>

          <!-- Field 1: Diagnosis (>= 20 chars) -->
          <div style="margin-bottom: 14px;">
            <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px;">
              <label for="resolve-diagnosis-text" style="font-size: 13px; font-weight: 600; color: var(--color-slate);">
                1. Diagnóstico real del fallo <span style="color: var(--color-error-text);">*</span>
              </label>
              <span
                style="font-size: 11px; font-weight: 600;"
                :style="{ color: isDiagnosisValid ? 'var(--color-success-text)' : (diagnosisLength > 0 ? 'var(--color-error-text)' : 'var(--color-ink-muted)') }"
              >
                {{ diagnosisLength }} / 20 mín.
                <VgIcon v-if="isDiagnosisValid" name="check" size="sm" />
              </span>
            </div>
            <textarea
              id="resolve-diagnosis-text"
              v-model="resolveDiagnosis"
              class="vg-textarea"
              rows="3"
              placeholder="Ej: Bobina del relé térmico del compresor quemada por pico de tensión..."
              required
              :disabled="isResolving"
              :style="{ borderColor: diagnosisLength > 0 && !isDiagnosisValid ? 'var(--color-error)' : '' }"
            ></textarea>
            <div v-if="diagnosisLength > 0 && !isDiagnosisValid" style="font-size: 11px; color: var(--color-error-text); margin-top: 3px;">
              Faltan {{ 20 - diagnosisLength }} caracteres para alcanzar el mínimo de 20.
            </div>
          </div>

          <!-- Field 2: Corrective Action (>= 20 chars) -->
          <div style="margin-bottom: 14px;">
            <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px;">
              <label for="resolve-action-text" style="font-size: 13px; font-weight: 600; color: var(--color-slate);">
                2. Acción técnica correctiva aplicada <span style="color: var(--color-error-text);">*</span>
              </label>
              <span
                style="font-size: 11px; font-weight: 600;"
                :style="{ color: isActionValid ? 'var(--color-success-text)' : (actionLength > 0 ? 'var(--color-error-text)' : 'var(--color-ink-muted)') }"
              >
                {{ actionLength }} / 20 mín.
                <VgIcon v-if="isActionValid" name="check" size="sm" />
              </span>
            </div>
            <textarea
              id="resolve-action-text"
              v-model="resolveAction"
              class="vg-textarea"
              rows="3"
              placeholder="Ej: Sustituido relé térmico y comprobado ciclo de frío estabilizado a 4 grados..."
              required
              :disabled="isResolving"
              :style="{ borderColor: actionLength > 0 && !isActionValid ? 'var(--color-error)' : '' }"
            ></textarea>
            <div v-if="actionLength > 0 && !isActionValid" style="font-size: 11px; color: var(--color-error-text); margin-top: 3px;">
              Faltan {{ 20 - actionLength }} caracteres para alcanzar el mínimo de 20.
            </div>
          </div>

          <!-- Clasificación estructurada (Módulo 25 · D1-D3, RF-02, QA 3) -->
          <div
            style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px; margin-bottom: 14px; background: var(--color-primary-subtle);"
          >
            <div style="font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 4px;">
              Clasificación estructurada del cierre <span style="color: var(--color-error-text);">*</span>
            </div>
            <p style="margin: 0 0 10px; font-size: 12px; line-height: 1.4; color: var(--color-ink-muted);">
              Obligatoria e independiente del diagnóstico y la acción: no rellena ni sustituye esos textos.
            </p>

            <div v-if="isLoadingRootCauseCatalog" role="status" style="font-size: 13px; color: var(--color-ink-muted);">
              Cargando catálogo de causas raíz...
            </div>
            <div
              v-else-if="rootCauseCatalogError"
              role="alert"
              style="border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); background: var(--color-error-bg); color: var(--color-error-text); padding: 8px 10px; font-size: 12px; margin-bottom: 10px;"
            >
              {{ rootCauseCatalogError }}
            </div>

            <label
              for="resolve-root-cause-select"
              style="display: block; font-size: 12px; font-weight: 600; color: var(--color-slate); margin-bottom: 4px;"
            >
              Causa raíz
            </label>
            <select
              id="resolve-root-cause-select"
              class="vg-select"
              data-testid="resolve-root-cause-select"
              :value="selectedRootCauseId ?? ''"
              :disabled="isResolving || isLoadingRootCauseCatalog || availableRootCauses.length === 0"
              style="width: 100%; min-height: 44px; margin-bottom: 8px;"
              @change="handleRootCauseSelection"
            >
              <option value="">Selecciona una causa raíz</option>
              <option v-for="cause in availableRootCauses" :key="cause.id" :value="cause.id">
                {{ formatRootCauseOption(cause) }}
              </option>
            </select>

            <label
              for="resolve-standard-solution-select"
              style="display: block; font-size: 12px; font-weight: 600; color: var(--color-slate); margin-bottom: 4px;"
            >
              Solución estandarizada
            </label>
            <select
              id="resolve-standard-solution-select"
              class="vg-select"
              data-testid="resolve-standard-solution-select"
              :value="selectedStandardSolutionId ?? ''"
              :disabled="isResolving || availableStandardSolutions.length === 0"
              style="width: 100%; min-height: 44px; margin-bottom: 8px;"
              @change="handleStandardSolutionSelection"
            >
              <option value="">Selecciona una solución</option>
              <option v-for="solution in availableStandardSolutions" :key="solution.id" :value="solution.id">
                {{ formatStandardSolutionOption(solution) }}
              </option>
            </select>

            <label
              style="display: flex; align-items: center; gap: 8px; min-height: 44px; font-size: 13px; color: var(--color-slate); cursor: pointer;"
            >
              <input
                type="checkbox"
                v-model="showAllRootCauseCategories"
                :disabled="isResolving || isLoadingRootCauseCatalog"
                style="width: 18px; height: 18px;"
              >
              Mostrar todas las categorías
            </label>

            <div
              v-if="selectedRootCause && selectedStandardSolution"
              style="font-size: 12px; font-weight: 600; color: var(--color-slate); border-top: 1px solid var(--color-hairline); padding-top: 8px; margin-top: 4px;"
            >
              {{ formatRootCauseOption(selectedRootCause) }} → {{ formatStandardSolutionOption(selectedStandardSolution) }}
            </div>
          </div>

          <!-- Field 3: Spare Parts Declaration (RF-REP-05, RF-REP-06 / T-SPARE-16, T-SPARE-17) -->
          <div v-if="isLoadingRefundInspection" role="status" style="margin-bottom: 14px; padding: 12px; color: var(--color-slate); background: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); font-size: 13px;">
            Consultando reclamaciones de saldo...
          </div>
          <TechnicianResolutionRefundBlock
            v-else
            ref="resolutionRefundBlockRef"
            :refund-requests="refundRequests"
            :requires-verdict="hasPendingRefundVerdict"
            :allow-unclaimed-cash="selectedIncident?.category === 'PAYMENT_SYSTEM'"
            :disabled="isResolving || refundInspectionFailed"
            @change="handleRefundInspectionChange"
          />

          <TechnicianSanitaryResolutionBlock
            v-if="sanitaryResolutionRequired"
            ref="resolutionSanitaryBlockRef"
            :key="'sanitary-' + (selectedIncident?.id || 0)"
            :disabled="isResolving"
            @change="handleSanitaryChange"
          />

          <TechnicianResolutionPartsBlock
            ref="resolutionPartsBlockRef"
            :machine-id="selectedIncident?.machine?.id || selectedIncident?.machine_id || 0"
            :machine-model="selectedIncident?.machine?.model || selectedIncident?.machine_model || ''"
            :incident-id="selectedIncident?.id"
            @change="resolvePartsData = $event"
          />

          <TechnicianServiceSheetBlock
            ref="resolutionServiceSheetBlockRef"
            :key="'service-sheet-' + (selectedIncident?.id || 0)"
            :disabled="isResolving"
            @change="resolveServiceSheetData = $event"
          />

          <!-- Error Alert -->
          <div
            v-if="resolveError"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px; border-radius: var(--radius-interactive); font-size: 13px; margin-bottom: 14px;"
            role="alert"
          >
            {{ resolveError }}
          </div>

          <!-- Actions -->
          <div style="display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--color-hairline); padding-top: 14px;">
            <button type="button" class="vg-btn vg-btn-secondary" @click="closeResolveModal" :disabled="isResolving">
              Cancelar
            </button>
            <button
              type="submit"
              class="vg-btn vg-btn-primary"
              style="background-color: var(--color-success); border-color: var(--color-success);"
              :disabled="isResolving || isLoadingRefundInspection || refundInspectionFailed || !canResolve || !resolveRefundData.isValid"
            >
              <span v-if="!isResolving">Confirmar Resolución (48h Garantía)</span>
              <span v-else>Guardando resolución...</span>
            </button>
          </div>
        </form>
      </ModalDialog>

      <!-- =================================================================== -->
      <!-- MODAL 3: CHECKLIST SANITARIO DIGITAL IN SITU (RF-PREV-03 / T-PREV-21) -->
      <!-- =================================================================== -->
      <TechnicianChecklistModal
        v-model="showPreventiveChecklistModal"
        :order="selectedPreventiveOrder"
        @inspection-completed="loadRoute"
      />

      <!-- =================================================================== -->
      <!-- MODAL 4: REINSPECCIÓN SANITARIA (RF-PREV-04, RF-PREV-08 / T-PREV-21) -->
      <!-- =================================================================== -->
      <TechnicianReinspectionModal
        v-model="showPreventiveReinspectionModal"
        :order="selectedPreventiveOrder"
        @reinspection-completed="loadRoute"
      />

      <!-- =================================================================== -->
      <!-- MODAL 5: ALBARÁN DE SERVICIO A4 (Módulo 19, RF-04, RF-05)          -->
      <!-- =================================================================== -->
      <ServiceSheetModal
        v-model="showServiceSheetModal"
        :incident-id="serviceSheetIncidentId"
        audience="technician"
      />

      <!-- =================================================================== -->
      <!-- MODAL 6: FIN DE JORNADA Y RELEVO DE RUTA (Módulo 21, RF-05)         -->
      <!-- =================================================================== -->
      <ModalDialog
        v-model="showShiftHandoverModal"
        :mobile-sheet="true"
        :close-on-backdrop="!handoverDraftIsDirty"
        :close-on-escape="!handoverDraftIsDirty"
        :show-close-button="!handoverDraftIsDirty"
        title="Fin de Jornada y Relevo de Ruta"
        size="md"
        @close="closeShiftHandoverModal"
      >
        <div v-if="hasInProgressIncidents" style="background-color: var(--color-urgency-critical-bg); border: 1px solid var(--color-hairline); color: var(--color-error-text); padding: 12px; border-radius: var(--radius-interactive); margin-bottom: 14px; font-size: 13px;">
          <strong>Bloqueo de Cierre:</strong> Tienes averías en curso (EN CURSO). Debes resolver la intervención o pausarla por repuesto o falta de acceso antes de poder cerrar la jornada.
        </div>

        <div v-else>
          <div style="display: flex; gap: 8px; margin-bottom: 14px;">
            <button
              type="button"
              class="vg-btn"
              :class="handoverMode === 'CLOSE_ONLY' ? 'vg-btn-primary' : 'vg-btn-secondary'"
              @click="setHandoverMode('CLOSE_ONLY')"
            >
              Cerrar sin relevo
            </button>
            <button
              type="button"
              class="vg-btn"
              :class="handoverMode === 'TRANSFER' ? 'vg-btn-primary' : 'vg-btn-secondary'"
              :disabled="eligibleHandoverIncidents.length === 0"
              @click="setHandoverMode('TRANSFER')"
            >
              Traspasar averías
            </button>
          </div>

          <div
            v-if="handoverMode === 'CLOSE_ONLY'"
            style="background: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 12px; margin-bottom: 14px; font-size: 13px; color: var(--color-slate);"
          >
            <strong>Cerrar sin traspaso.</strong> Las averías ordinarias se retendrán en tu ruta para mañana. Las máquinas de perecederos se derivan automáticamente a la guardia sanitaria o se desasignan con alarma crítica a Coordinación (Art. II).
          </div>

          <div v-else>
            <p style="font-size: 13px; color: var(--color-slate); margin-bottom: 12px;">
              Selecciona explícitamente las averías que deseas traspasar. Las no seleccionadas se retendrán en tu ruta para mañana (salvo máquinas de perecederos, que se derivan automáticamente a la guardia sanitaria según Art. II).
            </p>

            <div v-if="eligibleHandoverIncidents.length > 0" style="margin-bottom: 14px;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px;">
                <label style="display: block; font-size: 12px; font-weight: 700; color: var(--color-slate);">
                  Averías elegibles para traspaso ({{ eligibleHandoverIncidents.length }}):
                </label>
                <button
                  v-if="selectedHandoverTicketIds.length < eligibleHandoverIncidents.length"
                  type="button"
                  class="vg-btn vg-btn-secondary"
                  style="font-size: 11px; padding: 4px 8px;"
                  @click="selectAllHandoverIncidents"
                >
                  Seleccionar todas
                </button>
                <button
                  v-else
                  type="button"
                  class="vg-btn vg-btn-secondary"
                  style="font-size: 11px; padding: 4px 8px;"
                  @click="clearHandoverSelection"
                >
                  Quitar selección
                </button>
              </div>
              <div style="max-height: 140px; overflow-y: auto; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 6px;">
                <div
                  v-for="inc in eligibleHandoverIncidents"
                  :key="inc.id"
                  style="display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 4px 6px; font-size: 12px;"
                >
                  <input
                    type="checkbox"
                    :id="'handover-inc-' + inc.id"
                    :value="inc.id"
                    v-model="selectedHandoverTicketIds"
                  />
                  <label :for="'handover-inc-' + inc.id" style="cursor: pointer; flex: 1;">
                    <strong>{{ inc.ticket_code }}</strong> - {{ handoverMachineLabel(inc) }} ({{ inc.status }})
                  </label>
                </div>
              </div>
            </div>
            <div v-else style="font-size: 13px; color: var(--color-ink-muted); margin-bottom: 14px;">
              No tienes averías pendientes para traspasar.
            </div>

            <div v-if="selectedHandoverTicketIds.length > 0">
              <div style="margin-bottom: 12px;">
                <label for="handover-target-tech" style="display: block; font-size: 12px; font-weight: 700; color: var(--color-slate); margin-bottom: 4px;">
                  Técnico Receptor *
                </label>
                <select
                  id="handover-target-tech"
                  v-model="targetHandoverTechId"
                  class="vg-select"
                  style="width: 100%; min-height: 44px; font-size: 16px;"
                  required
                >
                  <option value="" disabled>Selecciona técnico de relevo...</option>
                  <option
                    v-for="tech in handoverTargets"
                    :key="tech.id"
                    :value="tech.id"
                    :disabled="!tech.is_available_for_handover"
                  >
                    {{ tech.name }} — {{ tech.availability_label }}
                  </option>
                </select>
                <div v-if="handoverTargets.length === 0" style="font-size: 12px; color: var(--color-ink-muted); margin-top: 4px;">
                  No hay compañeros disponibles. Puedes cerrar sin relevo.
                </div>
              </div>

              <div style="margin-bottom: 12px;">
                <label for="handover-notes" style="display: block; font-size: 12px; font-weight: 700; color: var(--color-slate); margin-bottom: 4px;">
                  Nota Interna de Taller (Art. V.4, confidencial) *
                </label>
                <textarea
                  id="handover-notes"
                  v-model="handoverNotes"
                  class="vg-input"
                  rows="3"
                  style="width: 100%; font-size: 16px;"
                  placeholder="Detalles técnicos para el compañero que retoma la ruta (mínimo 10 caracteres)..."
                  required
                ></textarea>
              </div>
            </div>
          </div>

          <div v-if="handoverError" style="color: var(--color-urgency-critical); font-size: 12px; margin-bottom: 12px;">
            {{ handoverError }}
          </div>
        </div>

        <template #footer>
          <div style="display: flex; justify-content: flex-end; gap: 8px;">
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              @click="closeShiftHandoverModal"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-primary"
              :disabled="hasInProgressIncidents || isSubmittingHandover"
              @click="submitShiftHandover"
            >
              <span v-if="!isSubmittingHandover">
                {{ handoverMode === 'CLOSE_ONLY'
                  ? 'Confirmar cierre sin relevo'
                  : 'Traspasar ' + selectedHandoverTicketIds.length + ' avería(s) a ' + (selectedHandoverTargetName || '...') }}
              </span>
              <span v-else>Cerrando...</span>
            </button>
          </div>
        </template>
      </ModalDialog>

      <!-- Módulo 22: autoconsulta de solo lectura de horas propias (RF-07.2, RF-07.3, Art. V.4) -->
      <ModalDialog
        v-model="showMyHoursModal"
        :mobile-sheet="true"
        title="Mis Horas"
        subtitle="Tu resumen del mes en curso. Solo tú puedes ver estas sesiones."
        size="lg"
      >
        <div v-if="showMyHoursModal" data-testid="modal-my-hours" style="display: flex; flex-direction: column; gap: 14px;">
          <p v-if="myHoursLoading" style="font-size: 13px; color: var(--color-ink-muted); margin: 0;">
            Cargando tus horas del mes…
          </p>

          <div v-else-if="myHoursError" role="alert" style="padding: 10px 12px; background-color: var(--color-error-bg); color: var(--color-error-text); border-radius: var(--radius-card); font-size: 13px;">
            <div>{{ myHoursError }}</div>
            <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" style="margin-top: 8px;" @click="loadMyHours">
              Reintentar
            </button>
          </div>

          <template v-else>
            <div>
              <div style="font-family: var(--font-display); font-size: 18px; font-weight: 500; color: var(--color-slate);">
                {{ myHoursMonthLabel }}
              </div>
              <div style="font-size: 12px; color: var(--color-ink-muted);">
                {{ formatShiftDate(myHours.from_date) }} — {{ formatShiftDate(myHours.to_date) }}
              </div>
            </div>

            <div data-testid="my-hours-summary" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px;">
              <div style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px 14px;">
                <div style="font-size: 12px; color: var(--color-ink-muted);">Sesiones</div>
                <div style="font-family: var(--font-display); font-size: 24px; font-weight: 500; color: var(--color-slate);">
                  {{ myHoursSummary.total_sessions || 0 }}
                </div>
              </div>
              <div style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px 14px;">
                <div style="font-size: 12px; color: var(--color-ink-muted);">Horas brutas</div>
                <div style="font-family: var(--font-display); font-size: 24px; font-weight: 500; color: var(--color-slate);">
                  {{ myHoursSummary.gross_formatted || '00h 00m' }}
                </div>
              </div>
              <div style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px 14px;">
                <div style="font-size: 12px; color: var(--color-ink-muted);">Comida</div>
                <div style="font-family: var(--font-display); font-size: 24px; font-weight: 500; color: var(--color-slate);">
                  {{ myHoursSummary.meal_break_formatted || '00h 00m' }}
                </div>
              </div>
              <div style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px 14px;">
                <div style="font-size: 12px; color: var(--color-ink-muted);">Efectivas netas</div>
                <div style="font-family: var(--font-display); font-size: 24px; font-weight: 500; color: var(--color-primary);">
                  {{ myHoursSummary.effective_formatted || '00h 00m' }}
                </div>
              </div>
            </div>

            <div>
              <h4 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; color: var(--color-slate); margin: 0 0 8px;">
                Mis sesiones del mes
              </h4>

              <p v-if="myHoursIsEmpty" data-testid="my-hours-empty" style="font-size: 13px; color: var(--color-ink-muted); margin: 0;">
                Sin sesiones registradas este mes.
              </p>

              <ul v-else data-testid="my-hours-sessions" style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px;">
                <li
                  v-for="session in myHoursSessions"
                  :key="'my-hours-' + session.id"
                  style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px 12px;"
                >
                  <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px;">
                    <strong style="font-family: var(--font-body); font-size: 14px; color: var(--color-slate);">
                      {{ formatShiftDate(session.shift_date) }}
                    </strong>
                    <span style="font-family: var(--font-display); font-size: 14px; color: var(--color-primary);">
                      {{ session.effective_formatted }}
                    </span>
                  </div>

                  <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 2px;">
                    {{ formatTime(session.started_at) }} → {{ session.is_open ? 'En curso' : formatTime(session.closed_at) }}
                    · Bruto {{ session.gross_formatted }}
                    · Comida {{ session.meal_break_formatted }}
                  </div>

                  <div style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px;">
                    <span
                      v-if="session.is_open"
                      style="display: inline-block; padding: 2px 8px; background-color: var(--color-success-bg); color: var(--color-success-text); border: 1px solid var(--color-success); border-radius: var(--radius-interactive); font-size: 12px;"
                    >
                      En curso
                    </span>
                    <span
                      v-if="session.is_anomalous"
                      style="display: inline-block; padding: 2px 8px; background-color: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning-border); border-radius: var(--radius-interactive); font-size: 12px;"
                    >
                      &gt; 12h
                    </span>
                    <span
                      v-if="session.is_force_closed"
                      style="display: inline-block; padding: 2px 8px; background-color: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning-border); border-radius: var(--radius-interactive); font-size: 12px;"
                    >
                      Cierre forzado
                    </span>
                    <span
                      v-if="session.is_adjusted"
                      style="display: inline-block; padding: 2px 8px; background-color: var(--color-info-bg); color: var(--color-info-text); border: 1px solid var(--color-info-border); border-radius: var(--radius-interactive); font-size: 12px;"
                    >
                      Ajustado por Coordinación
                    </span>
                  </div>

                  <div
                    v-if="hasShiftOriginalMarks(session)"
                    style="margin-top: 8px; padding: 8px 10px; background-color: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); font-size: 12px; color: var(--color-ink-muted);"
                  >
                    <div>
                      <strong style="color: var(--color-slate);">Marcas originales del primer fichaje:</strong>
                      entrada {{ formatShiftDateTime(session.original_started_at) }}
                      · salida {{ session.original_closed_at ? formatShiftDateTime(session.original_closed_at) : '—' }}
                      · comida
                      {{ (session.original_meal_break_seconds !== null && session.original_meal_break_seconds !== undefined)
                        ? formatShiftDuration(session.original_meal_break_seconds)
                        : '—' }}
                    </div>
                    <div v-if="session.adjustment_reason" style="margin-top: 4px;">
                      <strong style="color: var(--color-slate);">Motivo del ajuste:</strong> {{ session.adjustment_reason }}
                    </div>
                    <div v-else-if="session.close_reason" style="margin-top: 4px;">
                      <strong style="color: var(--color-slate);">Motivo del cierre:</strong> {{ session.close_reason }}
                    </div>
                  </div>

                  <div
                    v-else-if="session.is_force_closed && session.close_reason"
                    style="margin-top: 8px; font-size: 12px; color: var(--color-ink-muted);"
                  >
                    <strong style="color: var(--color-slate);">Motivo del cierre:</strong> {{ session.close_reason }}
                  </div>
                </li>
              </ul>
            </div>
          </template>
        </div>

        <template #footer>
          <button type="button" class="vg-btn vg-btn-secondary" @click="closeMyHours">Cerrar</button>
        </template>
      </ModalDialog>

      <!-- =================================================================== -->
      <!-- MODAL 29-A: ACTA DE MERMA Y LEVANTAMIENTO DE CUARENTENA (Módulo 29) -->
      <!-- =================================================================== -->
      <SanitarySpoilageLiftModal
        v-model="showSpoilageLiftModal"
        :machine="spoilageMachine"
        :incident-id="spoilageIncidentId"
        :user-role="currentUser?.role || 'TECHNICIAN'"
        @close="closeSpoilageLiftModal"
        @lifted="handleSpoilageLifted"
        @open-official-act="openSpoilageOfficialAct"
      />

      <!-- =================================================================== -->
      <!-- MODAL 29-B: ACTA OFICIAL A4 PARA SANIDAD (Módulo 29, QA 3)          -->
      <!-- =================================================================== -->
      <SanitarySpoilageOfficialActModal
        v-model="showSpoilageOfficialActModal"
        :record-id="spoilageOfficialActRecordId"
        @close="closeSpoilageOfficialAct"
      />

      <!-- =================================================================== -->
      <!-- MODAL 41: RESPALDO SAT DE RETIRADA SANITARIA DE LOTE (T-BRC-13)     -->
      <!-- =================================================================== -->
      <BatchRecallExecutionModal
        v-model="showBatchRecallBackupModal"
        mode="machine"
        :machine="batchRecallMachine"
        :targets="[]"
        user-role="TECHNICIAN"
        :allow-single-campaign-fallback="true"
        :photo-reference="batchRecallPhotoReference"
        @completed="handleBatchRecallBackupCompleted"
      />
    </div>
  `
};

export default TechnicianRouteView;
