/**
 * VendGuard - CoordinatorDashboardView (CoordinatorDashboardView.js)
 * 
 * Central Triage & Supervision Dashboard for Coordinators (RF-05, RF-06, RF-11, T-37).
 * 
 * Features:
 * 1. Global table of incidents with combined filters (status, urgency, SLA breaches, search).
 * 2. 24/7 SLA monitoring banner with flashing visual alert when critical incidents exceed 60m (RF-11).
 * 3. 60-second polling mechanism keeping the queue fresh without manual page reloads (plan.md).
 * 4. AssignTechnician modal with mandatory justification for urgency overrides (RF-05 / EARS 5.3).
 * 5. CancelIncident modal enforcing mandatory discard reason (RF-06 / EARS 6.1, Soft Delete).
 * 6. Internal login form if unauthenticated or missing coordinator role (RF-04).
 * 7. Refunds inbox tab with double approval, digital settlement and motivated rejection (T-REF-18).
 * 8. Per-row "Ver detalle" trigger selecting the incident for the integral detail modal,
 *    kept independent from the preexisting assign/cancel quick actions (RF-01, T-IDM-14).
 * 9. Reactive mount of the integral detail modal over that trigger, refreshing the
 *    corresponding triage row in place on incident-updated (RF-01/RF-07/RF-08, T-IDM-15).
 * 10. Contractual pause of the site wait (Módulo 11, RF-03.2 / RF-04.2 / RF-04.3): frozen
 *    SLA badge and quick filter in the row, urgent notice beyond 72 business hours, and the
 *    two supervised coordinator actions (resume the intervention, cancel by inactivity).
 */

import { api } from '../api.js';
import { store } from '../store.js';
import {
  AMBER_TECHNICAL_TOKENS,
  canQuickAssign,
  canQuickCancel,
  isActiveStatus,
  isCriticalUrgency,
  isPendingAssignment,
  isPendingInfoStatus,
  isTerminalStatus,
  LEVEL1_ISSUE_TYPES,
  normalizeIncidentStatus,
  normalizeUrgency
} from '../utils/IncidentStatusPermissions.js';
import { IncidentBadge } from '../components/IncidentBadge.js';
import { VgIcon } from '../components/VgIcon.js';
import { ModalDialog } from '../components/ModalDialog.js';
import { QrLabelModal } from '../components/QrLabelModal.js';
import { QrBatchPrintView } from './QrBatchPrintView.js';
import { CoordinatorFleetTab } from '../components/CoordinatorFleetTab.js';
import { CoordinatorPlanogramTab } from '../components/CoordinatorPlanogramTab.js';
import { CoordinatorProductLoadingTab } from '../components/CoordinatorProductLoadingTab.js';
import { CoordinatorMetricsView } from './CoordinatorMetricsView.js';
import { AdminLocationsTab } from '../components/AdminLocationsTab.js';
import { AdminMachinesTab } from '../components/AdminMachinesTab.js';
import { AdminUsersTab } from '../components/AdminUsersTab.js';
import { OperationalZoneManagementTab } from '../components/OperationalZoneManagementTab.js';
import { CoordinatorPreventiveDashboard } from '../components/CoordinatorPreventiveDashboard.js';
import { CoordinatorPreventiveOrdersTab } from '../components/CoordinatorPreventiveOrdersTab.js';
import { CoordinatorUsageWearSubTab } from '../components/CoordinatorUsageWearSubTab.js';
import { CoordinatorPreventiveSettingsModal } from '../components/CoordinatorPreventiveSettingsModal.js';
import { CoordinatorSanitarySweepPanel } from '../components/CoordinatorSanitarySweepPanel.js';
import { CoordinatorSanitarySpoilageTab } from '../components/CoordinatorSanitarySpoilageTab.js';
import { CoordinatorBatchRecallSubTab } from '../components/CoordinatorBatchRecallSubTab.js';
import { CoordinatorSparePartsTab } from '../components/CoordinatorSparePartsTab.js';
import { CoordinatorSparePartsAnalyticsTab } from '../components/CoordinatorSparePartsAnalyticsTab.js';
import { CoordinatorTroubleshootingGuidesTab } from '../components/CoordinatorTroubleshootingGuidesTab.js';
import { CoordinatorRootCauseParetoTab } from '../components/CoordinatorRootCauseParetoTab.js';
import { CoordinatorVanStockTab } from '../components/CoordinatorVanStockTab.js';
import { CoordinatorWorkshopTrayTab } from '../components/CoordinatorWorkshopTrayTab.js';
import { CoordinatorAbsencesTab } from '../components/CoordinatorAbsencesTab.js';
import { CoordinatorTerritorialMapTab } from '../components/CoordinatorTerritorialMapTab.js';
import { CoordinatorRefundsTab } from '../components/CoordinatorRefundsTab.js';
import { CoordinatorIncidentDetailModal } from '../components/CoordinatorIncidentDetailModal.js?v=26';
import { CoordinatorNotificationCenterModal } from '../components/CoordinatorNotificationCenterModal.js';
import { IncidentCommentThreadModal } from '../components/IncidentCommentThreadModal.js';
import { AssignSuggestionPanel } from '../components/AssignSuggestionPanel.js';
import {
  suggestionBadgeLabel,
  suggestionBreakdown,
  suggestionDistance
} from '../utils/SuggestionFormat.js';
import { opportunisticModeLabel as resolveOpportunisticModeLabel } from '../utils/OpportunisticContext.js';

const COORD_SIDEBAR_STORAGE_KEY = 'vendguard.coord.sidebarCollapsed';
const COORD_ACTIVE_TAB_LABELS = {
  incidents: 'Triaje y Avisos',
  'mapa-territorial': 'Mapa Territorial',
  refunds: 'Reintegros',
  preventive: 'Preventivo y Sanitario',
  planogram: 'Planogramas',
  'product-loading': 'Cargas y Rutas',
  repuestos: 'Catálogo y Taller',
  'stock-furgonetas': 'Stock Furgonetas',
  metrics: 'Métricas y BI',
  'analitica-repuestos': 'Analítica Repuestos',
  'pareto-causas': 'Pareto Causas Raíz',
  fleet: 'Parque de Máquinas',
  admin: 'Administración',
  absences: 'Ausencias'
};

function readCoordSidebarCollapsed() {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(COORD_SIDEBAR_STORAGE_KEY) === 'true';
    }
  } catch (error) {
    // Almacenamiento no disponible en entornos privados o pruebas aisladas.
  }
  return false;
}

const KPI_FILTER_KEYS = ['totalActive', 'criticalFood', 'unassigned', 'pendingParts'];

/**
 * Predicado único de los 4 KPIs de Triaje (QA-3). `metrics()` y
 * `filteredIncidents` comparten exactamente esta regla para que el filtro rápido
 * y el contador nunca diverjan (1:1): activo + cada criterio específico.
 */
function matchesKpiFilter(incident, filterKey) {
  if (!incident || !isActiveStatus(incident.status)) {
    return false;
  }
  if (filterKey === 'totalActive') {
    return true;
  }
  if (filterKey === 'criticalFood') {
    return isCriticalUrgency(incident.urgency) && incident.machine_type === 'PERISHABLE_FOOD';
  }
  if (filterKey === 'unassigned') {
    return !incident.assigned_technician_id;
  }
  if (filterKey === 'pendingParts') {
    return normalizeIncidentStatus(incident.status) === 'PENDING_PARTS';
  }
  return false;
}

// Status classification is delegated to the shared module utils/IncidentStatusPermissions.js
// (frontend mirror of the PHP lifecycle rules): no literal status lists live in this view.

export const CoordinatorDashboardView = {
  name: 'CoordinatorDashboardView',
  components: {
    IncidentBadge,
    VgIcon,
    ModalDialog,
    QrLabelModal,
    QrBatchPrintView,
    CoordinatorFleetTab,
    CoordinatorPlanogramTab,
    CoordinatorProductLoadingTab,
    CoordinatorMetricsView,
    AdminLocationsTab,
    AdminMachinesTab,
    AdminUsersTab,
    OperationalZoneManagementTab,
    CoordinatorPreventiveDashboard,
    CoordinatorPreventiveOrdersTab,
    CoordinatorUsageWearSubTab,
    CoordinatorPreventiveSettingsModal,
    CoordinatorSanitarySweepPanel,
    CoordinatorSanitarySpoilageTab,
    CoordinatorBatchRecallSubTab,
    CoordinatorSparePartsTab,
    CoordinatorSparePartsAnalyticsTab,
    CoordinatorTroubleshootingGuidesTab,
    CoordinatorRootCauseParetoTab,
    CoordinatorVanStockTab,
    CoordinatorWorkshopTrayTab,
    CoordinatorAbsencesTab,
    CoordinatorTerritorialMapTab,
    CoordinatorRefundsTab,
    CoordinatorIncidentDetailModal,
    CoordinatorNotificationCenterModal,
    IncidentCommentThreadModal,
    AssignSuggestionPanel
  },
  props: {
    currentView: {
      type: String,
      default: 'coordinator'
    },
    showCredentialsGuide: {
      type: Boolean,
      default: false
    }
  },
  emits: ['assigned', 'cancelled', 'refresh', 'switch-view', 'toggle-credentials', 'logout'],
  data() {
    return {
      // Navigation Tabs (RF-FLEET-01, RF-03, RF-05, RF-PREV-02, RF-REP-01, RF-REP-09)
      activeTab: 'incidents', // 'incidents' | 'fleet' | 'planogram' | 'product-loading' | 'mapa-territorial' | 'preventive' | 'repuestos' | 'analitica-repuestos' | 'pareto-causas' | 'stock-furgonetas' | 'refunds' | 'admin' | 'metrics' | 'absences'
      sidebarCollapsed: readCoordSidebarCollapsed(),
      mobileDrawerOpen: false,
      activeAdminSubTab: 'locations', // 'locations' | 'zones' | 'machines' | 'users'
      sparePartsSubTab: 'catalog', // 'catalog' | 'workshop' | 'guides'
      workshopActiveUnits: null, // badge de la sub-pestaña de taller (QA 2)
      activePreventiveSubTab: 'dashboard', // 'dashboard' | 'orders' | 'spoilage' | 'batch-recall' | 'sweep' | 'usage-wear'
      showPreventiveSettingsModal: false,

      // Login Form
      loginEmail: '',
      loginPassword: '',
      loginError: '',
      isLoggingIn: false,

      // Incidents Data & Polling
      incidents: [],
      isLoading: false,
      incidentsError: '',
      pollingTimer: null,
      lastUpdated: null,

      // Filters
      filterStatus: '',
      filterUrgency: '',
      filterDispatchLevel: '',
      filterSearch: '',
      filterSlaOnly: false,
      // Tarjeta KPI activa como filtro rápido excluyente (QA-3): '' | 'totalActive' |
      // 'criticalFood' | 'unassigned' | 'pendingParts'.
      activeKpiFilter: '',

      // Available technicians (loaded from GET /api/coordinator/users?role=TECHNICIAN
      // before the first assignment; no hardcoded seed list so personnel changes are
      // reflected immediately and EARS 3.9 keeps deactivated staff out of triage).
      technicians: [],
      techniciansLoaded: false,
      techniciansErrorMessage: '',
      isLoadingTechnicians: false,

      // Assign Modal State
      showAssignModal: false,
      selectedIncident: null,
      assignTechnicianId: 2,
      // Selector de nivel operativo del Triaje (RF-05.3): el despacho L1 usa la
      // sugerencia de reponedores de la zona; L2 conserva la asignación SAT.
      assignDispatchLevel: 'L2_SAT',
      // Motivo L1 del despacho manual: si el ticket nació sin taxonomía, el
      // coordinador debe elegir una pareja coherente antes de conmutar (H-36-07).
      assignLevel1IssueType: '',
      assignRestockerId: null,
      restockerSuggestions: [],
      isLoadingRestockers: false,
      restockersError: '',
      assignUrgencyOverride: '',
      assignUrgencyReason: '',
      isAssigning: false,
      assignError: '',

      // Asignación asistida por zona (Módulo 17, RF-04 / RF-05): el ranking llega del
      // endpoint de sugerencias y es la única fuente del destacado y de la salvaguarda
      // sanitaria. `assignTechnicianChosenByUser` impide que una respuesta tardía pise
      // la elección manual del coordinador.
      assignmentSuggestions: null,
      isLoadingSuggestions: false,
      suggestionsError: '',
      assignTechnicianChosenByUser: false,
      // Art. V.1: justificación del descarte sanitario, independiente del motivo de
      // reasignación que ya viaja desde la ficha integral (RF-07.3).
      assignOverrideJustification: '',

      // Bulk assignment modal state (reached from the territorial map, RF-MAP-09):
      // one technician + optional urgency reclassification applied to every active
      // incident of the chosen site (unassigned ones plus assigned ones on sites
      // worked by several technicians, enabling one-click consolidated reassignment)
      // in a single confirmation.
      showBulkAssignModal: false,
      bulkAssignSite: null,
      bulkAssignIncidents: [],
      bulkAssignTechnicianId: 2,
      bulkAssignUrgencyOverride: '',
      bulkAssignUrgencyReason: '',
      // Justification for the incidents of the batch that already have an active owner:
      // the backend only accepts a reassignment with >= 10 real characters (RF-07.3).
      bulkAssignReassignmentReason: '',
      // Asignación asistida aplicada al lote (RF-MAP-09, RF-04.1): la sugerencia se
      // calcula sobre la incidencia más prioritaria del lote y preselecciona el
      // técnico común; el coordinador puede elegir otro sin bloqueo (RF-04.3).
      bulkAssignSuggestions: null,
      bulkAssignSuggestionIncidentId: null,
      isLoadingBulkSuggestions: false,
      bulkSuggestionsError: '',
      bulkAssignTechnicianChosenByUser: false,
      // Art. V.1: justificación del descarte sanitario dentro del lote, independiente
      // del motivo de reasignación (RF-05.2).
      bulkAssignOverrideJustification: '',
      bulkAssignError: '',
      isBulkAssigning: false,

      // Cancel Modal State
      showCancelModal: false,
      cancelReason: '',
      isCancelling: false,
      cancelError: '',

      // Contractual pause of the site wait (Módulo 11, RF-03.2 / RF-04.2 / RF-04.3): quick
      // filter of the frozen clock, formal supervised cancellation and one-click resume.
      filterPausedOnly: false,
      showInactivityModal: false,
      inactivityIncident: null,
      inactivityReason: '',
      isCancellingInactivity: false,
      inactivityError: '',
      resumingPauseIncidentId: null,
      pauseActionError: '',

      // Incident Detail State (RF-01, T-IDM-14): the row trigger records the incident
      // chosen for the integral detail modal, mounted by T-IDM-15.
      showDetailModal: false,
      selectedDetailIncident: null,

      // Conversation Thread State (Módulo 10, RF-01.1, RF-02.3): fila de triaje y
      // ficha de detalle comparten el mismo hilo con canal 'COORDINATOR'.
      showCommentsModal: false,
      selectedCommentIncident: null,

      // Superficie operativa del barrido sanitario (Módulo 11: T-PAUSE-41, RF-07). La
      // vista es la ÚNICA que pide el payload y lo pasa al panel: sin dos verdades ni dos
      // consultas por pantalla. Sobrevive al refresco al entrar en la sub-pestaña.
      sweepVisibility: null,
      isLoadingSweepVisibility: false,
      sweepVisibilityError: '',

      // QR Label & Batch Print State (T-QR-14)
      showQrLabelModal: false,
      selectedQrMachine: null,
      showQrBatchView: false,
      selectedBatchLocationId: 1,
      selectedBatchLocationName: 'Hospital del Mar - Edificio Central',

      // Centro de Notificaciones (Módulo 14, RF-06.3). El contador vive aquí y no
      // dentro del modal porque la insignia tiene que verse con el modal cerrado:
      // un fallo definitivo es una alerta de supervisión, no un detalle de pantalla.
      showNotificationModal: false,
      notificationSummary: {
        in_queue_count: 0,
        failed_permanent_count: 0,
        has_permanent_failures_alert: false
      }
    };
  },
  computed: {
    /** Motivos L1 compatibles con la categoría del expediente abierto (QA-AMB-01). */
    assignLevel1IssueTypeOptions() {
      const category = this.selectedIncident?.category;
      return LEVEL1_ISSUE_TYPES.filter((issueType) => issueType.category === category);
    },
    isAuthenticated() {
      return store.isCoordinator && store.state.user !== null;
    },
    currentUser() {
      return store.state.user;
    },
    activeTabLabel() {
      return COORD_ACTIVE_TAB_LABELS[this.activeTab] || COORD_ACTIVE_TAB_LABELS.incidents;
    },

    /** Identificador (ID primario o código de ticket) de la incidencia abierta en el detalle (T-IDM-15). */
    detailIncidentId() {
      const selected = this.selectedDetailIncident;
      if (!selected) {
        return null;
      }
      return selected.id ?? selected.ticket_code ?? null;
    },

    slaBreachedIncidents() {
      return this.incidents.filter(inc => {
        const isCritical = isCriticalUrgency(inc.urgency);
        const isPending = isPendingAssignment(inc);
        const minutes = Number(inc.waiting_minutes ?? inc.sla_minutes_elapsed ?? 0);
        return inc.sla_breached === true || (isCritical && isPending && minutes > 60);
      });
    },

    /**
     * Expedientes con el reloj contractual congelado por espera de sede (RF-03.2, RF-03.1).
     * El listado publica la marca real de cada fila (`is_sla_paused`) y el estado canónico
     * sirve de red de seguridad, para que una pausa recién abierta nunca desaparezca.
     */
    pausedIncidents() {
      return this.incidents.filter(inc => this.isPausedRow(inc));
    },

    /**
     * Espera prolongada de cliente: más de 72 horas hábiles sin respuesta ni acceso
     * (RF-04.2). Enciende el aviso urgente de la bandeja y la acción directa de
     * cancelación supervisada (RF-04.3).
     */
    prolongedInactivityIncidents() {
      return this.incidents.filter(inc => inc.is_prolonged_inactivity === true);
    },

    /** Tokens ámbar técnicos compartidos con la tarjeta de sede y la ruta del técnico. */
    pausedTokens() {
      return AMBER_TECHNICAL_TOKENS;
    },

    /** Etiqueta visible del KPI activo para el estado vacío y lectores de pantalla. */
    activeKpiFilterLabel() {
      const labels = {
        totalActive: 'Avisos Activos',
        criticalFood: 'Críticas de Frío',
        unassigned: 'Sin Asignar',
        pendingParts: 'Pend. Repuesto'
      };
      return labels[this.activeKpiFilter] || '';
    },

    /**
     * Aviso inline de fallo de carga/sondeo/refresco. Si el navegador está sin
     * conexión, el banner global de conexión gobierna el estado y este
     * aviso no se duplica (Q4, QA-4c).
     */
    showPollingError() {
      return Boolean(this.incidentsError) && this.isBrowserOnline();
    },

    /** Hora de la última recarga exitosa que acompaña al aviso inline. */
    lastUpdatedLabel() {
      if (!this.lastUpdated) {
        return 'Sin actualización previa';
      }
      const date = this.lastUpdated instanceof Date ? this.lastUpdated : new Date(this.lastUpdated);
      if (Number.isNaN(date.getTime())) {
        return 'Sin actualización previa';
      }
      const hh = String(date.getHours()).padStart(2, '0');
      const mm = String(date.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    },

    /** Caracteres reales (puntos de código Unicode) del motivo de cancelación por inactividad. */
    inactivityReasonLength() {
      return Array.from(String(this.inactivityReason || '').trim()).length;
    },

    /** La cancelación formal exige un motivo justificado de al menos 20 caracteres (Art. V.1). */
    isInactivityReasonValid() {
      return this.inactivityReasonLength >= 20;
    },
    /** Reponedor #1 recomendado de la zona para el despacho L1 (RF-02.1.1). */
    recommendedRestocker() {
      return Array.isArray(this.restockerSuggestions) && this.restockerSuggestions.length > 0
        ? this.restockerSuggestions[0]
        : null;
    },

    filteredIncidents() {
      return this.incidents.filter(inc => {
        // Filtro rápido KPI excluyente e idéntico a metrics() (QA-3).
        if (this.activeKpiFilter) {
          return matchesKpiFilter(inc, this.activeKpiFilter);
        }

        // Quick filter of the contractual pause (Módulo 11, plan §4.4).
        if (this.filterPausedOnly && !this.isPausedRow(inc)) {
          return false;
        }

        // Status filter (supports both canonical English and localized Spanish)
        if (this.filterStatus) {
          const filterNorm = normalizeIncidentStatus(this.filterStatus);
          const incStatusNorm = normalizeIncidentStatus(inc.status);
          if (filterNorm && incStatusNorm !== filterNorm) {
            return false;
          }
        }

        // Urgency filter
        if (this.filterUrgency && normalizeUrgency(inc.urgency) !== normalizeUrgency(this.filterUrgency)) {
          return false;
        }

        // Nivel operativo (RF-05.3): ALL no filtra; L1 y L2 se comparan tal cual.
        if (this.filterDispatchLevel && inc.dispatch_level !== this.filterDispatchLevel) {
          return false;
        }

        // SLA breach only filter
        if (this.filterSlaOnly) {
          const isBreached = inc.sla_breached === true || (
            isCriticalUrgency(inc.urgency) &&
            Number(inc.waiting_minutes ?? 0) > 60 &&
            !inc.assigned_technician_id
          );
          if (!isBreached) return false;
        }

        // Text search (ticket code, machine code, site code or location name). The
        // incidents API serializes the site code as `location_site_code` (Incident.php),
        // with a legacy `site_code` fallback for older payloads.
        if (this.filterSearch.trim()) {
          const q = this.filterSearch.trim().toLowerCase();
          const matchCode = String(inc.ticket_code || '').toLowerCase().includes(q);
          const matchMachine = String(inc.machine_code || '').toLowerCase().includes(q);
          const matchSite = String(inc.location_site_code || inc.site_code || '').toLowerCase().includes(q);
          const matchLocation = String(inc.location_name || '').toLowerCase().includes(q);
          if (!matchCode && !matchMachine && !matchSite && !matchLocation) {
            return false;
          }
        }

        return true;
      });
    },
    metrics() {
      const active = this.incidents.filter(i => isActiveStatus(i.status));
      const criticalFood = active.filter(i => isCriticalUrgency(i.urgency) && i.machine_type === 'PERISHABLE_FOOD');
      const unassigned = active.filter(i => !i.assigned_technician_id);
      const pendingParts = active.filter(i => normalizeIncidentStatus(i.status) === 'PENDING_PARTS');

      return {
        totalActive: active.length,
        criticalFood: criticalFood.length,
        unassigned: unassigned.length,
        pendingParts: pendingParts.length
      };
    },

    /**
     * Escalated sanitary sweep follow-ups (Módulo 11: T-PAUSE-41). Drives the badge of the
     * preventive sub-tab: the count comes from the backend decision (`requires_attention`),
     * never from a rule re-derived in the browser.
     */
    sweepEscalationCount() {
      if (this.sweepVisibility?.escalation?.requires_attention !== true) {
        return 0;
      }

      return Number(this.sweepVisibility?.escalation?.escalated_contentions || 0) || 1;
    },
    sweepOpenContentionCount() {
      return Number(this.sweepVisibility?.escalation?.open_contentions || 0);
    },

    /**
     * Fallos definitivos de la bandeja de salida (RF-06.2, RF-06.3). La cifra la
     * decide el servidor en el resumen del listado; el panel sólo la pinta.
     */
    permanentNotificationFailures() {
      return Number(this.notificationSummary?.failed_permanent_count || 0);
    },
    hasPermanentNotificationFailures() {
      return this.permanentNotificationFailures > 0;
    },

    // --- Asignación asistida (Módulo 17, RF-04 / RF-05 / RF-06) ---

    /** Ranking explicado devuelto por el endpoint; vacío si aún no llegó o falló. */
    rankedTechnicians() {
      const ranked = this.assignmentSuggestions?.ranked_technicians;
      return Array.isArray(ranked) ? ranked : [];
    },

    /**
     * Cruce informativo de stock del ranking unitario (Módulo 23, RF-06, D2).
     *
     * Es una lectura pura de `van_stock_match`: no entra en la puntuación, no
     * reordena el ranking y no toca el escalado sanitario. Se publica aparte del
     * panel compartido para que la insignia viaje con su etiqueta completa.
     */
    vanStockMatchRows() {
      return this.rankedTechnicians
        .filter((technician) => technician?.van_stock_match)
        .map((technician) => ({
          technicianId: technician.technician_id,
          name: technician.name || 'Técnico sin nombre',
          label: technician.van_stock_match.label
            || (technician.van_stock_match.status === 'NOT_APPLICABLE'
              ? 'Sin repuestos catalogados para este modelo/categoría'
              : 'Sin stock compatible'),
          badge: technician.van_stock_match.badge || null,
          status: technician.van_stock_match.status || 'NOT_APPLICABLE',
          chipClass: this.vanStockMatchChipClass(technician.van_stock_match.badge)
        }));
    },

    /** El mismo cruce sobre el expediente de referencia del lote territorial. */
    bulkVanStockMatchRows() {
      const ranked = this.bulkAssignSuggestions?.ranked_technicians;
      if (!Array.isArray(ranked)) {
        return [];
      }

      return ranked
        .filter((technician) => technician?.van_stock_match)
        .map((technician) => ({
          technicianId: technician.technician_id,
          name: technician.name || 'Técnico sin nombre',
          label: technician.van_stock_match.label
            || (technician.van_stock_match.status === 'NOT_APPLICABLE'
              ? 'Sin repuestos catalogados para este modelo/categoría'
              : 'Sin stock compatible'),
          badge: technician.van_stock_match.badge || null,
          status: technician.van_stock_match.status || 'NOT_APPLICABLE',
          chipClass: this.vanStockMatchChipClass(technician.van_stock_match.badge)
        }));
    },

    /**
     * Primer puesto del ranking: el técnico destacado con la insignia «Sugerido por Zona».
     * Se toma de la lista ordenada y no de `recommendation.top_technician_id` para que la
     * identidad contable recomendación y primer puesto se cumpla por construcción.
     */
    suggestedTechnician() {
      return this.rankedTechnicians[0] || null;
    },

    suggestedTechnicianId() {
      return this.suggestedTechnician ? Number(this.suggestedTechnician.technician_id) : null;
    },

    /** Escalado sanitario activo: la avería es de frío y la guardia 24/7 va delante (Art. II). */
    isColdChainSuggestion() {
      const recommendation = this.assignmentSuggestions?.recommendation;
      return Boolean(this.assignmentSuggestions?.incident?.is_cold_chain_risk)
        && Boolean(recommendation?.is_cold_chain_escalation);
    },

    /**
     * ¿El primer puesto es un técnico de guardia?
     *
     * La salvaguarda del servidor (`ColdChainOverridePolicy`) solo exige justificar
     * el descarte cuando el **sugerido** está de guardia; si encabeza el ranking un
     * titular libre, descartarlo no compromete la cadena de frío. El cliente espeja
     * esa condición para no pedir un texto que el servidor no reclamaría (H-5).
     */
    suggestedTechnicianIsOnCall() {
      return this.suggestedTechnician?.is_on_call === true;
    },

    /** La misma condición sobre el primer puesto del lote del mapa. */
    bulkSuggestedTechnicianIsOnCall() {
      const first = this.bulkAssignSuggestions?.ranked_technicians?.[0];
      return first?.is_on_call === true;
    },

    /** Banner de emergencia sanitaria del plan §4.1. */
    hasSanitarySuggestionBanner() {
      return this.isColdChainSuggestion;
    },

    /** La zona de la sede no tiene cuadrante propio: se ordena por proximidad y carga (RF-06.1). */
    isUnattendedZone() {
      return Boolean(this.assignmentSuggestions?.recommendation?.unattended_zone);
    },

    /** ¿El técnico elegido es el recomendado? */
    assignIsSuggestedTechnician() {
      return this.assignTechnicianId !== null
        && this.assignTechnicianId !== ''
        && Number(this.assignTechnicianId) === this.suggestedTechnicianId;
    },

    /**
     * Art. V.1: descartar la recomendación sanitaria exige justificación de 20 caracteres
     * reales. Fuera del escalado de frío no se pide nada adicional (RF-05.2).
     */
    assignRequiresOverrideJustification() {
      return this.isColdChainSuggestion
        && this.suggestedTechnicianId !== null
        && this.suggestedTechnicianIsOnCall
        && !this.assignIsSuggestedTechnician;
    },

    /** Caracteres reales (puntos de código Unicode), no unidades UTF-16. */
    assignOverrideJustificationLength() {
      return Array.from(String(this.assignOverrideJustification || '').trim()).length;
    },

    assignOverrideJustificationValid() {
      return !this.assignRequiresOverrideJustification || this.assignOverrideJustificationLength >= 20;
    },

    // --- Salvaguarda sanitaria aplicada al lote del mapa (RF-05.2 / Art. V.1) ---

    /** Primer puesto del ranking del lote. */
    bulkSuggestedTechnicianId() {
      const first = this.bulkAssignSuggestions?.ranked_technicians?.[0];
      return first ? Number(first.technician_id) : null;
    },

    /** Escalado sanitario activo en el expediente de referencia del lote (Art. II). */
    bulkIsColdChainSuggestion() {
      return Boolean(this.bulkAssignSuggestions?.incident?.is_cold_chain_risk)
        && Boolean(this.bulkAssignSuggestions?.recommendation?.is_cold_chain_escalation);
    },

    /**
     * Descartar la recomendación sanitaria del lote exige la misma justificación de
     * 20 caracteres reales que el despacho unitario (Art. V.1, RF-05.2).
     */
    bulkRequiresOverrideJustification() {
      return this.bulkIsColdChainSuggestion
        && this.bulkSuggestedTechnicianId !== null
        && this.bulkSuggestedTechnicianIsOnCall
        && this.bulkAssignTechnicianId !== null
        && this.bulkAssignTechnicianId !== ''
        && Number(this.bulkAssignTechnicianId) !== this.bulkSuggestedTechnicianId;
    },

    /** Caracteres reales (puntos de código Unicode) de la justificación del lote. */
    bulkAssignOverrideJustificationLength() {
      return Array.from(String(this.bulkAssignOverrideJustification || '').trim()).length;
    },

    bulkAssignOverrideJustificationValid() {
      return !this.bulkRequiresOverrideJustification || this.bulkAssignOverrideJustificationLength >= 20;
    },

    /**
     * Expediente que gobierna la sugerencia del lote (hallazgo H-8).
     *
     * El motor puntúa por expediente, así que un lote multi-aviso necesita una
     * referencia única. Se elige por rango de urgencia real (crítica primero) y, a
     * igualdad, por antigüedad: la misma regla de triaje del servidor, en lugar de
     * confiar en que la bandeja llegue ordenada.
     */
    bulkSuggestionReferenceIncident() {
      const rank = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
      return [...this.bulkAssignIncidents].sort((left, right) => {
        const byUrgency = (rank[right.urgency] || 0) - (rank[left.urgency] || 0);
        if (byUrgency !== 0) {
          return byUrgency;
        }
        return (Number(left.id) || 0) - (Number(right.id) || 0);
      })[0] || null;
    },

    /** Checklist del expediente de referencia del lote (coincide con el panel). */
    bulkSuggestionIncident() {
      return this.bulkAssignIncidents.find(inc => Number(inc.id) === Number(this.bulkAssignSuggestionIncidentId)) || null;
    },

    /**
     * Nota de ámbito del panel asistido del lote (RF-MAP-09 / hallazgo H-8).
     *
     * Dice sobre qué expediente se calculó el ranking **y** a cuántos avisos se
     * aplicará el técnico elegido: el coordinador no debe deducir si la sugerencia
     * cubre un ticket o la sede entera.
     */
    bulkAssignSuggestionCaption() {
      const incident = this.bulkSuggestionIncident;
      if (!incident || !(this.bulkAssignSuggestions || this.isLoadingBulkSuggestions)) {
        return '';
      }
      const total = this.bulkAssignIncidents.length;
      const scope = total > 1
        ? ` El técnico elegido se aplicará a los ${total} avisos de la sede.`
        : '';
      return `Sugerencia calculada sobre #${incident.ticket_code}, la incidencia más prioritaria del lote.${scope}`;
    }
  },
  mounted() {
    if (this.isAuthenticated) {
      this.loadIncidents();
      this.loadTechnicians();
      // El latido del barrido sanitario se pide al montar, no al abrir la sub-pestaña: el
      // distintivo de escalado tiene que verse ANTES de entrar a mirar (RF-07.3).
      this.loadSanitarySweepVisibility();
      // La insignia de fallos definitivos también: un envío perdido se supervisa desde
      // la barra de pestañas, sin abrir el centro de notificaciones (RF-06.2).
      this.loadNotificationSummary();
      this.startPolling();
    }
  },
  beforeUnmount() {
    this.stopPolling();
    if (typeof this.teardownSidebarEscapeListener === 'function') {
      this.teardownSidebarEscapeListener();
    }
    if (typeof this.unlockDrawerBodyScroll === 'function') {
      this.unlockDrawerBodyScroll();
    }
  },
  methods: {
    teardownSidebarEscapeListener() {
      if (this._sidebarEscapeHandler && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('keydown', this._sidebarEscapeHandler);
      }
      this._sidebarEscapeHandler = null;
    },
    toggleSidebar() {
      this.sidebarCollapsed = !this.sidebarCollapsed;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(COORD_SIDEBAR_STORAGE_KEY, this.sidebarCollapsed ? 'true' : 'false');
        }
      } catch (error) {
        // La preferencia visual no debe romper la navegación si el almacenamiento falla.
      }
    },
    /** Blocks page scroll behind the mobile drawer (H-47-UI-12). */
    lockDrawerBodyScroll() {
      if (typeof document === 'undefined' || !document.body) return;
      if (this._drawerBodyOverflow === undefined) {
        this._drawerBodyOverflow = document.body.style.overflow;
      }
      document.body.style.overflow = 'hidden';
    },
    unlockDrawerBodyScroll() {
      if (typeof document === 'undefined' || !document.body) return;
      if (this._drawerBodyOverflow !== undefined) {
        document.body.style.overflow = this._drawerBodyOverflow;
        this._drawerBodyOverflow = undefined;
      }
    },
    /** Opens the drawer at the top of the navigation list (H-47-UI-12). */
    resetDrawerScroll() {
      const reset = () => {
        const drawer = this.$refs && this.$refs.sidebarDrawer;
        const nav = this.$refs && this.$refs.sidebarNav;
        if (drawer) drawer.scrollTop = 0;
        if (nav) nav.scrollTop = 0;
      };
      if (typeof this.$nextTick === 'function') {
        this.$nextTick(reset);
      } else {
        reset();
      }
    },
    /** Focusables visibles del cajón, en orden de tabulación (H-50-QA-08). */
    getDrawerFocusableElements() {
      const drawer = this.$refs && this.$refs.sidebarDrawer;
      if (!drawer || typeof drawer.querySelectorAll !== 'function') return [];
      const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      return Array.from(drawer.querySelectorAll(selector)).filter((element) => {
        if (!element || element.hidden) return false;
        if (typeof element.getClientRects === 'function' && element.getClientRects().length === 0) return false;
        return true;
      });
    },
    focusDrawerPanel() {
      const drawer = this.$refs && this.$refs.sidebarDrawer;
      if (!drawer || typeof drawer.focus !== 'function') return;
      try {
        drawer.focus({ preventScroll: true });
      } catch (error) {
        drawer.focus();
      }
    },
    openMobileDrawer() {
      this.mobileDrawerOpen = true;
      this.lockDrawerBodyScroll();
      this.resetDrawerScroll();
      const focusPanel = () => this.focusDrawerPanel();
      if (typeof this.$nextTick === 'function') {
        this.$nextTick(focusPanel);
      } else {
        focusPanel();
      }
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        if (!this._sidebarEscapeHandler) {
          this._sidebarEscapeHandler = (event) => {
            if (this.mobileDrawerOpen) {
              this.handleSidebarKeydown(event);
            }
          };
        }
        window.removeEventListener('keydown', this._sidebarEscapeHandler);
        window.addEventListener('keydown', this._sidebarEscapeHandler);
      }
    },
    handleSidebarKeydown(event) {
      if (!event || !this.mobileDrawerOpen) return;
      if (event.key === 'Escape') {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        this.closeMobileDrawer({ restoreFocus: true });
        return;
      }
      if (event.key !== 'Tab') return;
      const drawer = this.$refs && this.$refs.sidebarDrawer;
      const focusables = this.getDrawerFocusableElements();
      if (!drawer || focusables.length === 0) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        this.focusDrawerPanel();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const focusInside = active && (active === drawer || drawer.contains(active));
      const moveFocus = (target) => {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        if (target && typeof target.focus === 'function') target.focus();
      };
      if (!focusInside) {
        moveFocus(event.shiftKey ? last : first);
        return;
      }
      if (active === drawer) {
        moveFocus(event.shiftKey ? last : first);
        return;
      }
      if (event.shiftKey && active === first) {
        moveFocus(last);
      } else if (!event.shiftKey && active === last) {
        moveFocus(first);
      }
    },
    closeMobileDrawer(options = {}) {
      const restoreFocus = typeof options === 'boolean'
        ? options
        : !(options && options.restoreFocus === false);
      this.mobileDrawerOpen = false;
      this.unlockDrawerBodyScroll();
      this.teardownSidebarEscapeListener();
      if (restoreFocus) {
        const trigger = this.$refs && this.$refs.mobileMenuTrigger;
        if (trigger && typeof trigger.focus === 'function') trigger.focus();
      }
    },
    selectSidebarTab(tab) {
      this.activeTab = tab;
      if (this.mobileDrawerOpen) {
        this.closeMobileDrawer({ restoreFocus: false });
      }
      const heading = this.$refs && this.$refs.mainHeading;
      if (heading && typeof heading.focus === 'function') heading.focus();
    },
    handleLogout() {
      this.mobileDrawerOpen = false;
      this.unlockDrawerBodyScroll();
      this.teardownSidebarEscapeListener();
      if (typeof this.$emit === 'function') this.$emit('logout');
    },
    /**
     * Etiqueta de la modalidad oportunista de una fila (Módulo 16, RF-06.4), o vacío
     * cuando el expediente nació por el canal ordinario.
     *
     * @param {Object} incident Fila de la bandeja de triaje.
     * @returns {string}
     */
    opportunisticModeLabel(incident) {
      return resolveOpportunisticModeLabel(incident) || '';
    },

    startPolling() {
      this.stopPolling();
      // 60s periodic polling for 24/7 SLA updates (RF-11 / plan.md)
      this.pollingTimer = setInterval(() => {
        if (this.isAuthenticated) {
          this.loadIncidents(true);
          // El recuento de fallos definitivos viaja en el mismo latido de 60 s: si la
          // cola se atasca entre dos visitas al panel, la insignia se enciende sola.
          this.loadNotificationSummary();
        }
      }, 60000);
    },
    stopPolling() {
      if (this.pollingTimer) {
        clearInterval(this.pollingTimer);
        this.pollingTimer = null;
      }
    },

    /** Conectividad del navegador; en entornos sin `navigator` se asume online. */
    isBrowserOnline() {
      return typeof navigator === 'undefined' || navigator.onLine !== false;
    },

    /** Reintento manual del sondeo/carga desde el aviso inline (Q4, QA-4c). */
    retryPolling() {
      return this.loadIncidents(false);
    },

    /**
     * Refresca el resumen que alimenta la insignia del Centro de Notificaciones
     * (RF-06.2, RF-06.3).
     *
     * Se pide una sola fila: los contadores viajan en el sobre del listado y el modal
     * vuelve a pedir la página completa al abrirse, así que el panel no duplica trabajo.
     * Un fallo de red **no** escribe un cero: un cero falso apagaría la alerta de un
     * fallo definitivo real, así que se conserva la última cifra conocida y el sondeo
     * reintenta en el siguiente latido.
     */
    async loadNotificationSummary() {
      try {
        const data = await api.notifications.getOutbox({ limit: 1, offset: 0 });
        this.applyNotificationSummary(data?.summary);
      } catch (error) {
        // Supervisión auxiliar: la bandeja de triaje ya informa de sus propios fallos.
      }
    },

    /**
     * Vuelca el resumen recibido (del listado o del propio modal) en la insignia.
     * @param {Object|null} summary
     */
    applyNotificationSummary(summary) {
      if (!summary || typeof summary !== 'object') {
        return;
      }
      this.notificationSummary = {
        in_queue_count: Number(summary.in_queue_count || 0),
        failed_permanent_count: Number(summary.failed_permanent_count || 0),
        has_permanent_failures_alert: summary.has_permanent_failures_alert === true
      };
    },

    openNotificationCenter() {
      this.showNotificationModal = true;
    },

    /**
     * El modal publica su resumen tras cargar la bandeja y tras cada reintento o
     * cancelación: reintentar un envío apaga la insignia sin esperar al sondeo.
     * @param {Object|null} summary
     */
    handleNotificationOutboxUpdated(summary) {
      this.applyNotificationSummary(summary);
    },

    /**
     * Internal Login (RF-04)
     */
    async handleInternalLogin() {
      if (!this.loginEmail.trim() || !this.loginPassword.trim()) {
        this.loginError = 'Por favor, introduzca correo electrónico y contraseña.';
        return;
      }

      this.loginError = '';
      this.isLoggingIn = true;
      store.setLoading(true);

      try {
        const response = await api.auth.internalLogin(this.loginEmail.trim(), this.loginPassword);
        if (response?.user?.role !== 'COORDINATOR') {
          store.clearSession();
          this.loginError = 'Acceso denegado: se requieren permisos de Coordinador del Servicio.';
          return;
        }

        store.setInternalSession(response.user, response.token, response.chat_token);
        this.loginPassword = '';
        await this.loadIncidents();
        this.loadTechnicians();
        this.loadSanitarySweepVisibility();
        this.loadNotificationSummary();
        this.startPolling();
      } catch (err) {
        this.loginError = err.message || 'Credenciales incorrectas o usuario inactivo.';
      } finally {
        this.isLoggingIn = false;
        store.setLoading(false);
      }
    },

    /**
     * Loads incidents queue with SLA indicators
     */
    async loadIncidents(isSilent = false) {
      if (!isSilent) {
        this.isLoading = true;
        store.setLoading(true);
      }
      try {
        const filters = this.filterDispatchLevel ? { dispatch_level: this.filterDispatchLevel } : {};
        const data = await api.coordinator.getIncidents(filters);
        this.incidents = Array.isArray(data) ? data : [];
        this.incidentsError = '';
        this.lastUpdated = new Date();
        this.$emit('refresh', this.incidents);
      } catch (err) {
        this.incidentsError = err?.message || 'Error al cargar la bandeja de averías.';
      } finally {
        if (!isSilent) {
          this.isLoading = false;
          store.setLoading(false);
        }
      }
    },

    /**
     * Reads the sanitary sweep visibility surface (Módulo 11: T-PAUSE-41, RF-07).
     *
     * Single source of truth of the panel: the payload feeds both the escalation badge of
     * the sub-tab and the panel itself, so the coordinator can see that something needs
     * attention without opening the sub-tab. A read failure never breaks the triage queue:
     * it is reported inside the panel (and the sanitary safeguard is unaffected either
     * way, which the backend states in its own message).
     */
    async loadSanitarySweepVisibility() {
      this.isLoadingSweepVisibility = true;
      this.sweepVisibilityError = '';

      try {
        const response = await api.coordinator.getSanitarySweepContention();
        this.sweepVisibility = response?.data || response || null;
      } catch (err) {
        this.sweepVisibilityError = err.message || 'Error al leer la superficie del barrido sanitario.';
      } finally {
        this.isLoadingSweepVisibility = false;
      }
    },

    /**
     * Starts the technical assignment flow for an unassigned site chosen on the
     * territorial triage map (RF-MAP-09): switches to the triage tab filtered by
     * the site so the coordinator can assign its incidents one by one.
     */
    handleTerritorialAssign(payload) {
      // Reached from a territorial-map card: open the bulk assignment modal directly
      // over that site's pending incidents (RF-MAP-09) instead of redirecting the
      // coordinator to a pre-filtered triage list.
      this.ensureTechniciansLoaded();
      const locationId = payload && payload.locationId !== undefined && payload.locationId !== null
        ? Number(payload.locationId)
        : null;
      const siteCode = payload && payload.siteCode ? String(payload.siteCode) : '';
      const pending = this.incidents.filter(inc => {
        const site = String(inc.location_site_code || inc.site_code || '').toUpperCase();
        const matchesSite = locationId !== null ? Number(inc.location_id) === locationId : (siteCode ? site === siteCode.toUpperCase() : false);
        // Active tickets only: unassigned ones start the flow, assigned ones on sites
        // worked by several technicians are included so the coordinator can consolidate
        // the whole building under a single active owner in one click (T-MAP-15).
        return matchesSite && !isTerminalStatus(inc.status);
      });

      // H-47-UI-01: una sede solo con preventivo no tiene expedientes que asignar
      // aquí; se abre su flujo propio en lugar de un modal de lote vacío.
      if (pending.length === 0) {
        this.closeBulkAssignModal();
        this.openPreventiveFromMap(payload);
        return;
      }

      // Un solo expediente pendiente: el lote nada aporta sobre el panel asistido
      // completo (sugerido + ranking + reclasificación auditada por ticket), así que
      // se abre directamente (RF-04.1 / RF-MAP-09).
      if (pending.length === 1) {
        this.closeBulkAssignModal();
        this.openAssignModal(pending[0]);
        return;
      }

      this.bulkAssignSite = {
        locationId,
        siteCode,
        name: (pending[0] && pending[0].location_name) || siteCode
      };
      this.bulkAssignIncidents = pending;
      this.bulkAssignTechnicianId = this.technicians[0]?.id || null;
      this.bulkAssignUrgencyOverride = '';
      this.bulkAssignUrgencyReason = '';
      this.bulkAssignReassignmentReason = '';
      this.bulkAssignSuggestions = null;
      // El lote se ordena por urgencia para que la sugerencia se calcule sobre el
      // expediente que de verdad manda (H-8), no sobre la primera fila de la bandeja.
      this.bulkAssignSuggestionIncidentId = this.bulkSuggestionReferenceIncident?.id ?? null;
      this.bulkSuggestionsError = '';
      this.bulkAssignTechnicianChosenByUser = false;
      this.bulkAssignOverrideJustification = '';
      this.bulkAssignError = '';
      this.showBulkAssignModal = true;
      // La sugerencia territorial llega en paralelo y preselecciona al sugerido del
      // primer expediente del lote; si falla, el despacho manual sigue operativo (RF-06.3).
      this.loadBulkAssignSuggestions();
    },

    /**
     * Opens the preventive orders tab from a preventive-only map site
     * (H-47-UI-01): preventive orders are assigned from their own tab
     * (RF-PREV-02), not from the incident bulk assignment dialog.
     */
    openPreventiveFromMap() {
      this.activePreventiveSubTab = 'orders';
      this.selectSidebarTab('preventive');
    },

    closeBulkAssignModal() {
      this.showBulkAssignModal = false;
      this.bulkAssignSite = null;
      this.bulkAssignIncidents = [];
      this.bulkAssignReassignmentReason = '';
      this.bulkAssignSuggestions = null;
      this.bulkAssignSuggestionIncidentId = null;
      this.isLoadingBulkSuggestions = false;
      this.bulkSuggestionsError = '';
    },

    /**
     * Carga el ranking explicado del lote del mapa (RF-04.1, RF-MAP-09).
     *
     * El motor puntúa por expediente, así que en un lote multi-aviso la sugerencia se
     * calcula sobre la incidencia más prioritaria (la primera de la bandeja del
     * servidor). Un fallo se declara en el panel y nunca bloquea el despacho manual.
     */
    async loadBulkAssignSuggestions() {
      const incidentId = this.bulkAssignSuggestionIncidentId;
      if (incidentId === null || incidentId === undefined || incidentId === '') {
        return;
      }

      this.isLoadingBulkSuggestions = true;
      this.bulkSuggestionsError = '';

      try {
        const suggestions = await api.coordinator.getSuggestedTechnicians(incidentId);

        // La respuesta puede llegar después de cerrar o cambiar de sede: no se pinta
        // un ranking de otro lote.
        if (!this.showBulkAssignModal || Number(this.bulkAssignSuggestionIncidentId) !== Number(incidentId)) {
          return;
        }

        this.bulkAssignSuggestions = suggestions || null;
        this.applyBulkSuggestionPreselection();
      } catch (err) {
        if (Number(this.bulkAssignSuggestionIncidentId) === Number(incidentId)) {
          this.bulkSuggestionsError = err?.message
            || 'No se pudo cargar la sugerencia territorial. Puede asignar manualmente.';
        }
      } finally {
        this.isLoadingBulkSuggestions = false;
      }
    },

    /**
     * Preselecciona al técnico sugerido del lote salvo que el coordinador ya hubiera
     * elegido otro manualmente (espejo de `loadAssignmentSuggestions`, RF-04.2).
     */
    applyBulkSuggestionPreselection() {
      if (this.bulkAssignTechnicianChosenByUser) {
        return;
      }
      const suggestedId = Number(this.bulkAssignSuggestions?.ranked_technicians?.[0]?.technician_id) || null;
      if (suggestedId !== null) {
        this.bulkAssignTechnicianId = suggestedId;
      }
    },

    /** Marca la elección manual del lote para que la sugerencia tardía no la pise. */
    onBulkAssignTechnicianChange() {
      this.bulkAssignTechnicianChosenByUser = true;
    },

    /** Aplica un puesto del ranking del lote al técnico común (RF-04.3). */
    applyBulkSuggestedTechnician(candidate) {
      if (!candidate) {
        return;
      }
      this.bulkAssignTechnicianId = candidate.technician_id;
      this.bulkAssignTechnicianChosenByUser = true;
    },

    /**
     * Refreshes the territorial map in place when its tab is mounted (RF-MAP-09):
     * markers and site cards react immediately after a bulk assignment without the
     * manual "Actualizar" click, and the current zoom/pan view is preserved.
     */
    refreshTerritorialMap() {
      const mapTab = this.$refs && this.$refs.territorialMap;
      if (mapTab && typeof mapTab.loadTerritorialData === 'function') {
        return mapTab.loadTerritorialData(true);
      }
      return null;
    },

    /**
     * Incidents of the batch that already have an active owner: those are the ones the
     * backend treats as a reassignment and only accepts with a justified reason (RF-07.3).
     */
    bulkAssignReassignmentTargets(incidents = this.bulkAssignIncidents) {
      return (incidents || []).filter(incident => incident
        && incident.assigned_technician_id !== null
        && incident.assigned_technician_id !== undefined);
    },

    /** True when the confirmation carries a consolidated reassignment over the site. */
    hasAssignedIncidents(incidents = this.bulkAssignIncidents) {
      return this.bulkAssignReassignmentTargets(incidents).length > 0;
    },

    /** Real characters (Unicode code points) typed in the reassignment reason (RF-07.3). */
    bulkAssignReassignmentReasonLength() {
      return Array.from(String(this.bulkAssignReassignmentReason || '').trim()).length;
    },

    /**
     * State-aware copy of the bulk dialogue (RF-MAP-09): a batch that already carries owned
     * incidents is a consolidation/reassignment, while a batch without owners keeps the plain
     * initial-assignment wording. An incident with an active owner is never labelled "pending".
     */
    bulkAssignModalTitle() {
      return this.hasAssignedIncidents()
        ? 'Reasignar / Consolidar Sede en un Único Técnico'
        : 'Asignar Técnico a la Sede';
    },

    /** Entradilla del lote: cuenta las incidencias y cuántas cambian de responsable (RF-MAP-09). */
    bulkAssignSubtitle() {
      const siteName = (this.bulkAssignSite && (this.bulkAssignSite.name || this.bulkAssignSite.siteCode)) || '';
      const total = this.bulkAssignIncidents.length;
      if (this.hasAssignedIncidents()) {
        return `${siteName} · ${total} incidencia(s) · ${this.bulkAssignReassignmentTargets().length} ya asignada(s)`;
      }
      return `${siteName} · ${total} incidencia(s) pendiente(s)`;
    },

    /** Rótulo del botón de confirmación según la naturaleza real del lote (RF-MAP-09). */
    bulkAssignSubmitLabel() {
      const total = this.bulkAssignIncidents.length;
      return this.hasAssignedIncidents()
        ? `Reasignar ${total} incidencia(s)`
        : `Asignar ${total} incidencia(s)`;
    },

    /**
     * Distintivo por fila de las incidencias que ya tienen responsable activo: el coordinador
     * ve de quién es cada ticket antes de consolidar el edificio entero (RF-MAP-09).
     */
    incidentOwnerLabel(incident) {
      if (!incident || incident.assigned_technician_id === null || incident.assigned_technician_id === undefined) {
        return '';
      }
      const ownerName = incident.assigned_technician && incident.assigned_technician.name
        ? incident.assigned_technician.name
        : 'otro técnico';
      return `Ya asignada: ${ownerName}`;
    },

    /** Nombre del técnico elegido para el lote, usado por las alertas de consolidación. */
    bulkAssignTechnicianName() {
      const chosen = (this.technicians || []).find(t => Number(t.id) === Number(this.bulkAssignTechnicianId));
      return chosen && chosen.name ? chosen.name : 'el técnico seleccionado';
    },

    /**
     * Bulk assignment: one technician (+ optional audited urgency reclassification)
     * applied to every pending incident of the site chosen on the territorial map.
     * Incidents with an active owner are reassignments and therefore send the mandatory
     * justified reason (RF-07.3, one reason for the whole consolidated batch).
     * Failure-safe: the loop keeps assigning after a per-incident error and reports
     * a partial result instead of leaving the rest unassigned silently.
     */
    async submitBulkAssignment() {
      if (!this.bulkAssignIncidents.length) return;

      // Guard: no bulk assignment without a chosen active technician (EARS 5.5).
      if (!this.bulkAssignTechnicianId) {
        this.bulkAssignError = 'Selecciona un técnico de ruta activo antes de confirmar la asignación.';
        return;
      }

      // Validate: if urgency is reclassified, reason is mandatory (EARS 5.3)
      if (this.bulkAssignUrgencyOverride && !this.bulkAssignUrgencyReason.trim()) {
        this.bulkAssignError = 'Es obligatorio indicar el motivo justificado de la reclasificación de urgencia (EARS 5.3).';
        return;
      }

      // Validate the consolidated reassignment of the whole batch up front: incidents with
      // an active owner can only change hands with a justified reason of >= 10 real
      // characters, so a mixed confirmation must never fail incident by incident (RF-07.3).
      const reassignmentTargets = this.bulkAssignReassignmentTargets();
      const reassignmentReason = String(this.bulkAssignReassignmentReason || '').trim();
      if (reassignmentTargets.length > 0) {
        if (reassignmentReason === '') {
          this.bulkAssignError = `El lote incluye ${reassignmentTargets.length} incidencia(s) ya asignada(s): indica el motivo justificado de la reasignación antes de confirmar (RF-07.3).`;
          return;
        }
        if (this.bulkAssignReassignmentReasonLength() < 10) {
          this.bulkAssignError = 'El motivo de la reasignación debe contener al menos 10 caracteres.';
          return;
        }
      }

      // Art. V.1 / RF-05.2: descartar la recomendación sanitaria del expediente de
      // referencia del lote exige la misma justificación de 20 caracteres reales.
      if (this.bulkRequiresOverrideJustification && !this.bulkAssignOverrideJustificationValid) {
        this.bulkAssignError = 'Justificación obligatoria de descarte sanitario: al menos 20 caracteres reales (Art. V.1, RF-05.2).';
        return;
      }

      this.bulkAssignError = '';
      this.isBulkAssigning = true;
      store.setLoading(true);

      const assigned = [];
      const failed = [];
      try {
        for (const incident of this.bulkAssignIncidents) {
          const isReassignment = reassignmentTargets.includes(incident);
          try {
            await api.coordinator.assignTechnician(
              incident.id,
              this.bulkAssignTechnicianId,
              this.bulkAssignUrgencyOverride || null,
              this.bulkAssignUrgencyReason.trim() || null,
              isReassignment ? reassignmentReason : null,
              this.bulkRequiresOverrideJustification ? this.bulkAssignOverrideJustification.trim() : null
            );
            assigned.push(incident.ticket_code);
          } catch (err) {
            failed.push({ ticket: incident.ticket_code, message: err.message || 'Error desconocido' });
          }
        }

        // El reporte respeta la naturaleza del lote: una consolidación nunca se comunica como
        // una asignación inicial (RF-MAP-09).
        const isConsolidationBatch = this.hasAssignedIncidents();
        if (failed.length === 0) {
          store.addAlert(
            isConsolidationBatch
              ? `Sede ${this.bulkAssignSite.siteCode}: consolidada en ${this.bulkAssignTechnicianName()} — ${assigned.length} incidencia(s) reasignada(s) correctamente.`
              : `Sede ${this.bulkAssignSite.siteCode}: ${assigned.length} incidencia(s) asignada(s) correctamente.`,
            'success',
            5000
          );
        } else if (assigned.length === 0) {
          this.bulkAssignError = failed.map(f => `#${f.ticket}: ${f.message}`).join(' · ');
        } else {
          store.addAlert(
            isConsolidationBatch
              ? `Consolidación parcial en ${this.bulkAssignSite.siteCode}: ${assigned.length} correcta(s), ${failed.length} con error.`
              : `Asignación parcial en ${this.bulkAssignSite.siteCode}: ${assigned.length} correcta(s), ${failed.length} con error.`,
            'warning',
            7000
          );
          this.bulkAssignError = failed.map(f => `#${f.ticket}: ${f.message}`).join(' · ');
        }

        this.$emit('bulk-assigned', { site: this.bulkAssignSite, assigned, failed });
        await this.loadIncidents();
        if (assigned.length > 0) {
          this.refreshTerritorialMap();
        }
        if (failed.length === 0) {
          this.closeBulkAssignModal();
        } else {
          // Keep the modal open listing what failed; the remaining (already-assigned)
          // incidents are removed from the pending list after the reload.
          this.bulkAssignIncidents = this.incidents.filter(inc => failed.some(f => f.ticket === inc.ticket_code));
        }
      } finally {
        this.isBulkAssigning = false;
        store.setLoading(false);
      }
    },

    // --- Per-Row Quick Action Gating (EARS 5.5 / EARS 6.4) ---

    /**
     * Quick "Asignar" action is only offered for statuses that accept an initial
     * assignment (EARS 5.5). Delegates to the shared module
     * utils/IncidentStatusPermissions.js (frontend mirror of the PHP state-machine
     * guard): reassignment stays exclusive to the integral detail modal (RF-07.3).
     */
    canQuickAssign(incident) {
      return canQuickAssign(incident);
    },

    /**
     * Quick "Descartar" action is only offered for active tickets (EARS 6.4).
     * Delegates to the shared module; unknown or empty statuses fail safe by hiding
     * the destructive action.
     */
    canQuickCancel(incident) {
      return canQuickCancel(incident);
    },

    // --- Modal Triggers ---

    /**
     * Loads the real active route technicians from the users endpoint, mirroring the
     * integral detail modal (single source of truth, no hardcoded seed list):
     * `GET /api/coordinator/users?status=active&role=TECHNICIAN` (EARS 3.9 keeps
     * deactivated staff out of triage selection).
     */
    async loadTechnicians() {
      if (this.isLoadingTechnicians) return;
      this.isLoadingTechnicians = true;
      this.techniciansErrorMessage = '';
      try {
        const response = await api.coordinator.getUsers({ status: 'active', role: 'TECHNICIAN' });
        const list = Array.isArray(response) ? response : (Array.isArray(response?.data) ? response.data : []);
        this.technicians = list;
        this.techniciansLoaded = true;
      } catch (err) {
        this.techniciansErrorMessage = err?.message || 'No se pudieron cargar los técnicos activos.';
      } finally {
        this.isLoadingTechnicians = false;
      }
    },

    /**
     * Refreshes the technician roster right before the assignment modal opens: any
     * personnel change (new hires, logical deletions) is reflected without waiting
     * for a page reload. A previous failed load is retried transparently.
     */
    ensureTechniciansLoaded() {
      if (!this.techniciansLoaded || this.techniciansErrorMessage) {
        this.loadTechnicians();
      }
    },

    openAssignModal(incident) {
      this.selectedIncident = incident;
      // Un expediente L1 puede estar custodiado por un reponedor. Ese id no es
      // un técnico SAT válido para el selector: se ignora y se ofrece la lista
      // de técnicos activos (D1, QA-CON-01).
      const assignedId = Number(incident.assigned_technician_id || 0);
      const assignedTechnician = this.technicians.find((tech) => Number(tech.id) === assignedId);
      this.assignTechnicianId = incident.dispatch_level === 'L1_RESTOCKER'
        ? (assignedTechnician?.id ?? this.technicians[0]?.id ?? null)
        : (incident.assigned_technician_id || (this.technicians[0]?.id || null));
      this.assignDispatchLevel = incident.dispatch_level === 'L1_RESTOCKER' ? 'L1_RESTOCKER' : 'L2_SAT';
      this.assignLevel1IssueType = incident.level1_issue_type || '';
      this.assignRestockerId = null;
      this.restockerSuggestions = [];
      this.restockersError = '';
      this.assignUrgencyOverride = '';
      this.assignUrgencyReason = '';
      this.assignError = '';
      this.assignTechnicianChosenByUser = false;
      this.assignOverrideJustification = '';
      this.assignmentSuggestions = null;
      this.suggestionsError = '';
      this.ensureTechniciansLoaded();
      this.showAssignModal = true;
      // El ranking llega del servidor en paralelo: la apertura del panel no espera a la
      // sugerencia y, si falla, el coordinador conserva el despacho manual (RF-06.3).
      this.loadAssignmentSuggestions(incident.id);
      if (this.assignDispatchLevel === 'L1_RESTOCKER') {
        this.loadAssignRestockerSuggestions(incident.id);
      }
    },

    closeAssignModal() {
      this.showAssignModal = false;
      this.selectedIncident = null;
      this.assignmentSuggestions = null;
      this.isLoadingSuggestions = false;
      this.suggestionsError = '';
      this.assignOverrideJustification = '';
      this.assignTechnicianChosenByUser = false;
      this.assignDispatchLevel = 'L2_SAT';
      this.assignLevel1IssueType = '';
      this.assignRestockerId = null;
      this.restockerSuggestions = [];
      this.isLoadingRestockers = false;
      this.restockersError = '';
    },

    /** Al conmutar a L1 se carga el escalafón de reponedores de la zona. */
    onAssignDispatchLevelChange() {
      if (this.assignDispatchLevel !== 'L1_RESTOCKER') {
        this.assignRestockerId = null;
        this.restockerSuggestions = [];
        this.restockersError = '';
        return;
      }
      this.loadAssignRestockerSuggestions(this.selectedIncident?.id);
    },

    /**
     * Carga los reponedores de la zona del expediente y preselecciona al
     * `#1 RECOMENDADO` (RF-02.1.1). Un fallo no bloquea el despacho manual.
     */
    async loadAssignRestockerSuggestions(incidentId) {
      if (incidentId === null || incidentId === undefined || incidentId === '') {
        return;
      }
      this.isLoadingRestockers = true;
      this.restockersError = '';
      try {
        const suggestions = await api.coordinator.getSuggestedRestockers(incidentId);
        this.restockerSuggestions = Array.isArray(suggestions) ? suggestions : [];
        if (this.recommendedRestocker && this.assignRestockerId === null) {
          this.assignRestockerId = this.recommendedRestocker.user_id;
        }
      } catch (err) {
        this.restockerSuggestions = [];
        this.restockersError = err?.message
          || 'No se pudo cargar la sugerencia de reponedores. Puede elegir uno manualmente.';
      } finally {
        this.isLoadingRestockers = false;
      }
    },

    applySuggestedRestocker(restocker) {
      if (restocker?.user_id !== undefined) {
        this.assignRestockerId = Number(restocker.user_id);
      }
    },

    /**
     * Carga el ranking explicado de la incidencia abierta (RF-04.1).
     *
     * No bloquea la asignación: un fallo se declara en el panel y el desplegable manual
     * sigue operativo. El técnico sugerido se preselecciona solo si el coordinador no
     * había elegido a nadie y la avería aún no tenía responsable.
     */
    async loadAssignmentSuggestions(incidentId) {
      if (incidentId === null || incidentId === undefined || incidentId === '') {
        return;
      }

      this.isLoadingSuggestions = true;
      this.suggestionsError = '';

      try {
        const suggestions = await api.coordinator.getSuggestedTechnicians(incidentId);

        // La respuesta puede llegar después de cerrar o cambiar de expediente: no se
        // pinta un ranking de otra avería.
        if (!this.showAssignModal || Number(this.selectedIncident?.id) !== Number(incidentId)) {
          return;
        }

        this.assignmentSuggestions = suggestions || null;

        if (!this.assignTechnicianChosenByUser
          && !this.selectedIncident?.assigned_technician_id
          && this.suggestedTechnicianId !== null) {
          this.assignTechnicianId = this.suggestedTechnicianId;
        }
      } catch (err) {
        if (Number(this.selectedIncident?.id) === Number(incidentId)) {
          this.suggestionsError = err?.message
            || 'No se pudo cargar la sugerencia territorial. Puede asignar manualmente.';
        }
      } finally {
        this.isLoadingSuggestions = false;
      }
    },

    /** Marca la elección manual para que una respuesta tardía no la pise. */
    onAssignTechnicianChange() {
      this.assignTechnicianChosenByUser = true;
    },

    /** Rótulo en castellano de las insignias del motor (contrato §3.6). */
    suggestionBadgeLabel(badge) {
      return suggestionBadgeLabel(badge);
    },

    /**
     * Tono de lectura del cruce de stock (Módulo 23): compatible en verde,
     * parcial en ámbar y sin stock en rojo. El ámbar es una ficha de lectura,
     * nunca un botón (CoordinatorButtonVariantsGuardTest).
     */
    vanStockMatchChipClass(badge) {
      switch (String(badge || '')) {
        case 'STOCK_COMPATIBLE':
          return 'vg-chip vg-chip-success';
        case 'STOCK_PARCIAL':
          return 'vg-chip vg-chip-warning';
        case 'SIN_STOCK_COMPATIBLE':
          return 'vg-chip vg-chip-danger';
        default:
          return 'vg-chip';
      }
    },

    /** Tono del chip de disponibilidad en las tarjetas de avería activa (QA 3). */
    vanStockReadinessChipClass(status) {
      return String(status || '') === 'SHARED_IN_VAN'
        ? 'vg-chip vg-chip-warning'
        : 'vg-chip vg-chip-success';
    },

    /** Desglose legible de la puntuación del sugerido (RF-04.3). */
    suggestionBreakdown(suggestion) {
      return suggestionBreakdown(suggestion);
    },

    /** Distancia de referencia del técnico, ya calculada por el servidor (RF-06.2). */
    suggestionDistance(suggestion) {
      return suggestionDistance(suggestion);
    },

    /** Selecciona un puesto del ranking sin confirmar el despacho. */
    applySuggestedTechnician(suggestion) {
      if (!suggestion) {
        return;
      }
      this.assignTechnicianId = suggestion.technician_id;
      this.assignTechnicianChosenByUser = true;
    },

    /**
     * Despacho en un clic del técnico recomendado (RNF-02): abre el modal y confirma.
     * No exige justificación porque no está descartando la recomendación sanitaria.
     */
    async assignSuggestedTechnician() {
      if (!this.selectedIncident || this.suggestedTechnicianId === null) {
        return;
      }

      if (this.selectedIncident.dispatch_level === 'L1_RESTOCKER') {
        this.assignDispatchLevel = 'L2_SAT';
        this.assignTechnicianId = this.suggestedTechnicianId;
        this.assignTechnicianChosenByUser = false;
        await this.performLevel2Dispatch();
        return;
      }

      this.assignTechnicianId = this.suggestedTechnicianId;
      this.assignTechnicianChosenByUser = false;
      await this.performAssignment(this.suggestedTechnicianId);
    },

    openCancelModal(incident) {
      this.selectedIncident = incident;
      this.cancelReason = '';
      this.cancelError = '';
      this.showCancelModal = true;
    },

    closeCancelModal() {
      this.showCancelModal = false;
      this.selectedIncident = null;
    },

    /**
     * ¿La fila tiene el reloj contractual congelado por espera de sede (RF-03.2)?
     *
     * @param {Object} incident Fila de la bandeja de triaje.
     * @returns {boolean} True si el SLA está pausado o el expediente espera a la sede.
     */
    isPausedRow(incident) {
      return incident?.is_sla_paused === true || isPendingInfoStatus(incident?.status);
    },

    /**
     * Abre la cancelación formal supervisada del expediente en espera prolongada
     * (RF-04.3, Art. V.1): la máquina saldrá del parque bloqueada por falta de acceso y el
     * reintegro vinculado se desvinculará para pago central, así que el motivo es
     * obligatorio y se escribe en el propio panel.
     *
     * @param {Object} incident Fila de la bandeja de triaje.
     */
    openInactivityModal(incident) {
      this.inactivityIncident = incident;
      this.inactivityReason = '';
      this.inactivityError = '';
      this.showInactivityModal = true;
    },

    closeInactivityModal() {
      this.showInactivityModal = false;
      this.inactivityIncident = null;
      this.inactivityReason = '';
      this.inactivityError = '';
    },

    /**
     * Ejecuta la cancelación por inactividad de sede (RF-04.3 a RF-04.5, Art. V.1) y
     * refresca en sitio la fila afectada con la verdad del servidor.
     */
    async submitInactivityCancellation() {
      const incidentId = this.inactivityIncident?.id;
      if (incidentId === undefined || incidentId === null) {
        return;
      }

      if (!this.isInactivityReasonValid) {
        this.inactivityError = 'El motivo de la cancelación debe contener al menos 20 caracteres reales (Art. V.1).';
        return;
      }

      const ticketCode = this.inactivityIncident.ticket_code;
      this.inactivityError = '';
      this.isCancellingInactivity = true;

      try {
        await api.coordinator.cancelIncidentInactivity(incidentId, String(this.inactivityReason).trim());
        store.addAlert(
          `Expediente #${ticketCode} cancelado por inactividad de sede: la máquina queda fuera de servicio hasta confirmar acceso (Art. V.1).`,
          'warning',
          6000
        );
        this.closeInactivityModal();
        await this.refreshIncidentRow(incidentId);
      } catch (err) {
        this.inactivityError = err.message || 'No se pudo ejecutar la cancelación por inactividad.';
      } finally {
        this.isCancellingInactivity = false;
      }
    },

    /**
     * Reanuda la avería pausada directamente desde la fila (RF-06.2): la parada vuelve a la
     * operación activa y el servicio del módulo 11 descuenta los minutos de espera del
     * vencimiento contractual. La confirmación previa evita reanudar por un clic accidental
     * en una tabla densa.
     *
     * @param {Object} incident Fila de la bandeja de triaje.
     * @returns {Promise<void>}
     */
    async resumePausedIncident(incident) {
      const incidentId = incident?.id;
      if (incidentId === undefined || incidentId === null) {
        return;
      }

      const confirmFn = typeof globalThis.confirm === 'function' ? globalThis.confirm : null;
      if (confirmFn !== null && confirmFn(
        '¿Reanudar la intervención? El expediente vuelve a la ruta del técnico y el reloj contractual dejará de estar congelado.'
      ) !== true) {
        return;
      }

      this.pauseActionError = '';
      this.resumingPauseIncidentId = incidentId;

      try {
        // El destino ASSIGNED devuelve el aviso a la ruta del técnico sin afirmar que ya
        // está delante de la máquina (RF-02.1 / RF-06.3).
        await api.coordinator.resumeIncidentPendingInfo(incidentId, 'ASSIGNED', null);
        store.addAlert(
          `Incidencia #${incident.ticket_code} reanudada: vuelve a la ruta del técnico asignado.`,
          'success',
          5000
        );
        await this.refreshIncidentRow(incidentId);
      } catch (err) {
        this.pauseActionError = err.message || 'No se pudo reanudar la incidencia.';
      } finally {
        this.resumingPauseIncidentId = null;
      }
    },

    /**
     * Selecciona la incidencia y solicita la apertura de la ficha de detalle integral
     * (RF-01.1, T-IDM-14). El modal de detalle se monta sobre este estado (T-IDM-15) y
     * permanece independiente de los modales de asignación y descarte de la fila (RF-01.2).
     */
    openDetailModal(incident) {
      this.selectedDetailIncident = incident;
      this.showDetailModal = true;
    },

    /**
     * Contador total de mensajes de una avería para la insignia de conversación de la
     * fila de triaje (RF-01.1). El coordinador contabiliza públicos y notas internas de
     * taller, porque su canal tiene acceso legítimo a ambos (RF-02.3).
     *
     * @param {Object} incident Fila de la bandeja de triaje.
     * @returns {number} Entero no negativo; 0 si el expediente aún no tiene hilo.
     */
    commentCountOf(incident) {
      const parsed = Number.parseInt(incident?.comments_count, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    },

    /**
     * Abre el hilo de conversación de una avería con el canal 'COORDINATOR' (RF-01.2):
     * admite tanto la insignia de la fila de triaje como el disparador de la ficha de
     * detalle, que reutiliza la fila ya seleccionada en la bandeja.
     *
     * @param {Object|null} incident Fila de triaje o expediente mínimo con `id`.
     */
    openCommentsModal(incident) {
      const target = incident || this.selectedDetailIncident;
      if (!target || (target.id === undefined && target.ticket_code === undefined)) {
        return;
      }

      // Si el disparador viene de una fila de la bandeja, se rehidrata la fila real para
      // que el contador sincronizado apunte al mismo objeto reactivo de la tabla.
      const knownRow = this.incidents.find(inc => Number(inc.id) === Number(target.id));
      this.selectedCommentIncident = knownRow || target;
      this.showCommentsModal = true;
    },

    /**
     * Disparador del hilo desde la ficha de detalle integral (RF-01.1): el modal de
     * detalle sólo conoce su expediente, así que se abre el hilo sobre la fila que la
     * bandeja tiene seleccionada.
     */
    onDetailOpenComments() {
      this.openCommentsModal(this.selectedDetailIncident);
    },

    /**
     * Cierra el hilo de conversación y libera la selección.
     *
     * El modal del hilo libera el bloqueo de scroll del fondo al cerrarse, pero la ficha
     * de detalle puede seguir abierta debajo: se restablece el bloqueo para que el cuerpo
     * no se desplace por detrás de un modal aún visible (RNF-06).
     */
    closeCommentsModal() {
      this.showCommentsModal = false;
      this.selectedCommentIncident = null;

      if (this.showDetailModal && typeof document !== 'undefined') {
        // El modal del hilo libera el bloqueo de scroll en su propio watcher de cierre,
        // que se ejecuta DESPUÉS de este manejador: con la ficha de detalle todavía
        // abierta hay que reimponer el bloqueo una vez drenado ese ciclo.
        const relockBackground = () => {
          document.body.style.overflow = 'hidden';
        };

        if (typeof this.$nextTick === 'function') {
          this.$nextTick(relockBackground);
        } else {
          relockBackground();
        }
      }
    },

    /**
     * Sincroniza los contadores tras publicar un mensaje en el hilo (RF-03.4):
     * (1) la insignia de la fila de triaje adopta el total exacto devuelto por el
     * servidor (o incrementa una unidad si no llegara), y (2) si la ficha de detalle
     * sigue abierta debajo, se recarga para que su bitácora y su disparador muestren el
     * mensaje recién publicado.
     *
     * @param {Object|null} threadDto DTO del hilo emitido por el modal.
     */
    async onCommentAdded(threadDto) {
      const incidentId = this.selectedCommentIncident?.id;

      if (incidentId !== undefined && incidentId !== null) {
        const row = this.incidents.find(inc => Number(inc.id) === Number(incidentId));
        if (row) {
          const reportedTotal = Number.parseInt(threadDto?.pagination?.total_comments, 10);
          row.comments_count = Number.isFinite(reportedTotal)
            ? reportedTotal
            : this.commentCountOf(row) + 1;
        }
      }

      if (this.showDetailModal) {
        const detailModal = this.$refs?.detailModalRef;
        if (detailModal && typeof detailModal.fetchDetail === 'function') {
          await detailModal.fetchDetail();
        }
      }
    },

    /**
     * Cierra la ficha de detalle integral y libera la selección (T-IDM-15). El modal ya
     * reinició sus borradores antes de emitir `close` (T-IDM-13), de modo que aquí solo
     * queda desmontar el estado de la bandeja sin residuos.
     */
    closeDetailModal() {
      this.showDetailModal = false;
      this.selectedDetailIncident = null;
    },

    /**
     * Abre la ficha integral de la avería correctiva vinculada a una orden preventiva
     * (RF-PD-07.2): reutiliza el modal de detalle de incidencias ya montado en esta vista,
     * sin duplicar la ficha correctiva. La orden solo conoce el ID del ticket, así que se
     * rehidrata la fila desde la bandeja cargada cuando está presente y, si no lo está
     * (por filtros o paginación), el modal acepta igualmente el identificador directo.
     */
    openIncidentDetailFromPreventive(incidentId) {
      if (incidentId === null || incidentId === undefined || incidentId === '') {
        return;
      }

      const knownIncident = this.incidents.find(
        (incident) => Number(incident.id) === Number(incidentId)
      );

      this.selectedDetailIncident = knownIncident || { id: Number(incidentId) };
      this.showDetailModal = true;
    },

    /**
     * Refresca en caliente la fila de la bandeja correspondiente a la incidencia abierta
     * en el modal de detalle (T-IDM-15, RF-07.3/RF-07.4): vuelve a pedir el listado al
     * servidor y sustituye únicamente la fila afectada mediante splice reactivo, sin
     * recargar la página completa ni disparar el spinner de carga. El payload del modal
     * ({ reason: 'assign' | 'cancel' | 'comment' }) no hace falta para localizar la fila:
     * la bandeja ya conoce la incidencia abierta en `selectedDetailIncident`.
     */
    async handleIncidentUpdated() {
      const incidentId = this.selectedDetailIncident?.id;
      if (incidentId === undefined || incidentId === null) {
        await this.loadIncidents(true);
        return;
      }
      await this.refreshIncidentRow(incidentId);
    },

    /**
     * Refreshes a single triage row in place with the server truth (T-IDM-15,
     * EARS 5.6/6.5): re-requests the listing and substitutes only the affected row via
     * reactive splice, without a full page reload or the loading spinner. Shared by the
     * detail-modal `incident-updated` handler and by the stale-state defense of the row
     * quick actions (a backend rejection re-syncs the row while the panel keeps showing
     * the rejection reason).
     */
    async refreshIncidentRow(incidentId) {
      try {
        const data = await api.coordinator.getIncidents();
        const freshRows = Array.isArray(data) ? data : [];
        const rowIndex = this.incidents.findIndex(inc => Number(inc.id) === Number(incidentId));
        const freshRow = freshRows.find(inc => Number(inc.id) === Number(incidentId));

        if (rowIndex !== -1 && freshRow) {
          // Sustitución en sitio: Vue 3 repinta únicamente la fila afectada.
          this.incidents.splice(rowIndex, 1, freshRow);
          this.lastUpdated = new Date();
          this.incidentsError = '';
        } else {
          // El ticket salió del alcance del listado del coordinador: sincroniza el
          // conjunto en silencio, siempre sin recargar la página completa.
          await this.loadIncidents(true);
        }
      } catch (refreshError) {
        // Fallo de refresco: la tabla conserva sus filas/KPIs y el aviso inline
        // ofrece reintento; el sondeo de 60 s seguirá sincronizando la bandeja.
        this.incidentsError = refreshError?.message || 'No se pudo actualizar la incidencia.';
      }
    },

    // --- Actions ---

    /**
     * Assigns technician with optional urgency override (RF-05 / EARS 5.1, 5.3)
     */
    async submitAssignment() {
      if (!this.selectedIncident) return;
      if (this.assignDispatchLevel === 'L1_RESTOCKER') {
        await this.performLevel1Dispatch();
        return;
      }
      // El expediente nació en L1: la conmutación a L2 debe viajar por el
      // endpoint de nivel, que valida rol/categoría y reabre la custodia SAT.
      // Usar `assignTechnician()` dejaba el ticket en L1 (PR22-02).
      if (this.selectedIncident.dispatch_level === 'L1_RESTOCKER') {
        await this.performLevel2Dispatch();
        return;
      }
      await this.performAssignment(this.assignTechnicianId);
    },

    /**
     * Despacho L1 en un clic (RF-05.2.2/RF-05.3): conmuta el nivel y asigna al
     * reponedor elegido, con el #1 recomendado preseleccionado.
     */
    async performLevel1Dispatch() {
      if (!this.selectedIncident || !this.assignRestockerId) {
        this.assignError = 'Selecciona un reponedor de zona antes de confirmar el despacho de Nivel 1.';
        return;
      }
      if (!this.assignLevel1IssueType) {
        this.assignError = 'Selecciona el motivo de Nivel 1 del expediente antes de confirmar el despacho.';
        return;
      }

      this.assignError = '';
      this.isAssigning = true;
      store.setLoading(true);
      try {
        const result = await api.coordinator.changeDispatchLevel(
          this.selectedIncident.id,
          'L1_RESTOCKER',
          this.assignRestockerId,
          this.assignLevel1IssueType
        );
        store.addAlert(
          `Incidencia #${this.selectedIncident.ticket_code} despachada al reponedor de zona.`,
          'success',
          5000
        );
        this.$emit('assigned', result);
        this.closeAssignModal();
        await this.loadIncidents();
      } catch (err) {
        this.assignError = err.message || 'Error al despachar el aviso de Nivel 1.';
      } finally {
        this.isAssigning = false;
        store.setLoading(false);
      }
    },

    /**
     * Conmutación L1→L2 desde el modal de Triaje. Usa el endpoint dedicado de
     * nivel para que el expediente cambie de nivel, estado y custodio en una
     * sola transacción (D1, D2.3, QA-CON-01).
     */
    async performLevel2Dispatch() {
      if (!this.selectedIncident || !this.assignTechnicianId) {
        this.assignError = 'Selecciona un técnico SAT antes de conmutar el expediente a Nivel 2.';
        return;
      }
      if (this.assignUrgencyOverride && !this.assignUrgencyReason.trim()) {
        this.assignError = 'Es obligatorio indicar el motivo justificado de la reclasificación de urgencia (EARS 5.3).';
        return;
      }

      this.assignError = '';
      this.isAssigning = true;
      store.setLoading(true);
      try {
        const result = await api.coordinator.changeDispatchLevel(
          this.selectedIncident.id,
          'L2_SAT',
          this.assignTechnicianId,
          '',
          this.assignUrgencyOverride || null,
          this.assignUrgencyReason.trim() || null
        );
        store.addAlert(
          `Incidencia #${this.selectedIncident.ticket_code} conmutada a Nivel 2 SAT.`,
          'success',
          5000
        );
        this.$emit('assigned', result);
        this.closeAssignModal();
        await this.loadIncidents();
        this.refreshTerritorialMap();
      } catch (err) {
        this.assignError = err.message || 'Error al conmutar la incidencia a Nivel 2 SAT.';
        if (this.selectedIncident?.id !== undefined && this.selectedIncident?.id !== null) {
          await this.refreshIncidentRow(this.selectedIncident.id);
        }
      } finally {
        this.isAssigning = false;
        store.setLoading(false);
      }
    },

    /**
     * Confirmación única del panel, tanto del sugerido como del técnico elegido a mano.
     *
     * `override_justification` viaja como sexto argumento y solo cuando la salvaguarda
     * sanitaria lo exige; el `reassignment_reason` del flujo de reasignación no se toca
     * (RF-05.2, Resolución QA 8).
     */
    async performAssignment(technicianId) {
      if (!this.selectedIncident) return;

      // Guard: no assignment is sent without a chosen active technician (EARS 5.5,
      // API contract requires technician_id of an active route technician).
      if (!technicianId) {
        this.assignError = 'Selecciona un técnico de ruta activo antes de confirmar la asignación.';
        return;
      }

      // Validate: if urgency is changed, reason is mandatory (EARS 5.3)
      if (this.assignUrgencyOverride && !this.assignUrgencyReason.trim()) {
        this.assignError = 'Es obligatorio indicar el motivo justificado de la reclasificación de urgencia (EARS 5.3).';
        return;
      }

      // Art. V.1: descartar la recomendación de frío exige 20 caracteres reales. El
      // bloqueo es de cliente para no gastar una petición que el servidor rechazará.
      if (!this.assignOverrideJustificationValid) {
        this.assignError = 'La justificación del descarte sanitario debe contener al menos 20 caracteres reales (Art. V.1).';
        return;
      }

      this.assignError = '';
      this.isAssigning = true;
      store.setLoading(true);

      try {
        const overrideJustification = this.assignRequiresOverrideJustification
          ? String(this.assignOverrideJustification).trim()
          : null;

        const result = await api.coordinator.assignTechnician(
          this.selectedIncident.id,
          technicianId,
          this.assignUrgencyOverride || null,
          this.assignUrgencyReason.trim() || null,
          null,
          overrideJustification
        );

        store.addAlert(
          `Incidencia #${this.selectedIncident.ticket_code} asignada correctamente.`,
          'success',
          5000
        );

        this.$emit('assigned', result);
        this.closeAssignModal();
        await this.loadIncidents();
        // El modal asistido también se abre desde el mapa territorial (lote de una
        // sola incidencia): repinta los marcadores sin click manual extra (RF-MAP-09).
        this.refreshTerritorialMap();
      } catch (err) {
        // La salvaguarda constitucional también vive en el servidor: su rechazo se pinta
        // junto al campo que lo provoca en lugar de como un error genérico (Art. V.1).
        this.assignError = err.code === 'COLD_CHAIN_OVERRIDE_JUSTIFICATION_REQUIRED'
          ? (err.message || 'El descarte de la recomendación sanitaria exige una justificación de al menos 20 caracteres.')
          : (err.message || 'Error al asignar la incidencia.');
        // Stale-row defense (EARS 5.6): the backend rejected the operation because the
        // real state no longer allows it. Re-sync the affected row with the server truth
        // while the panel stays open showing the rejection reason.
        if (this.selectedIncident?.id !== undefined && this.selectedIncident?.id !== null) {
          await this.refreshIncidentRow(this.selectedIncident.id);
        }
      } finally {
        this.isAssigning = false;
        store.setLoading(false);
      }
    },

    /**
     * Cancels an incident with mandatory reason (RF-06 / EARS 6.1, Soft Delete)
     */
    async submitCancellation() {
      if (!this.selectedIncident) return;

      if (!this.cancelReason.trim()) {
        this.cancelError = 'Debe indicar obligatoriamente el motivo del descarte o cancelación (EARS 6.1).';
        return;
      }

      this.cancelError = '';
      this.isCancelling = true;
      store.setLoading(true);

      try {
        const result = await api.coordinator.cancelIncident(
          this.selectedIncident.id,
          this.cancelReason.trim()
        );

        store.addAlert(
          `Incidencia #${this.selectedIncident.ticket_code} descartada correctamente (Borrado Lógico).`,
          'info',
          5000
        );

        this.$emit('cancelled', result);
        this.closeCancelModal();
        await this.loadIncidents();
      } catch (err) {
        this.cancelError = err.message || 'Error al descartar la incidencia.';
        // Stale-row defense (EARS 6.5): the backend rejected the discard because the
        // real state no longer allows it. Re-sync the affected row with the server truth
        // while the panel stays open showing the rejection reason.
        if (this.selectedIncident?.id !== undefined && this.selectedIncident?.id !== null) {
          await this.refreshIncidentRow(this.selectedIncident.id);
        }
      } finally {
        this.isCancelling = false;
        store.setLoading(false);
      }
    },

    filterBySlaBreach() {
      this.activeKpiFilter = '';
      this.filterSlaOnly = true;
    },

    /** Acceso rápido de espera de sede: excluyente con el KPI activo. */
    showPausedIncidents() {
      this.activeKpiFilter = '';
      this.filterPausedOnly = true;
    },

    /** El filtro de nivel se resuelve en servidor; el cambio recarga la bandeja. */
    onDispatchLevelFilterChange() {
      this.activeKpiFilter = '';
      this.loadIncidents(true);
    },

    /** Cambiar cualquier filtro manual desactiva la tarjeta KPI activa (QA-3). */
    onManualFilterChange() {
      this.activeKpiFilter = '';
    },

    /** Estado del filtro rápido KPI. */
    isKpiFilterActive(filterKey) {
      return this.activeKpiFilter === filterKey;
    },

    /** Un KPI en reposo con contador 0 queda deshabilitado; uno activo sigue habilitado. */
    isKpiCardDisabled(filterKey) {
      if (this.isKpiFilterActive(filterKey)) {
        return false;
      }
      const count = Number(this.metrics?.[filterKey] ?? 0);
      return count === 0;
    },

    /** Activa/desactiva el KPI excluyente y limpia los filtros manuales al activarlo. */
    toggleKpiFilter(filterKey) {
      if (!KPI_FILTER_KEYS.includes(filterKey)) {
        return;
      }
      if (this.activeKpiFilter === filterKey) {
        this.activeKpiFilter = '';
        return;
      }
      if (this.isKpiCardDisabled(filterKey)) {
        return;
      }
      this.filterStatus = '';
      this.filterUrgency = '';
      this.filterDispatchLevel = '';
      this.filterSearch = '';
      this.filterSlaOnly = false;
      this.filterPausedOnly = false;
      this.activeKpiFilter = filterKey;
    },

    /** Desactiva el KPI activo desde el estado vacío «Ver todos los avisos». */
    clearKpiFilter() {
      this.activeKpiFilter = '';
    },

    clearFilters() {
      this.filterStatus = '';
      this.filterUrgency = '';
      this.filterDispatchLevel = '';
      this.filterSearch = '';
      this.filterSlaOnly = false;
      this.filterPausedOnly = false;
      this.activeKpiFilter = '';
    },

    /** Etiqueta visible del nivel operativo en la fila de triaje. */
    dispatchLevelLabel(incident) {
      return incident?.dispatch_level === 'L1_RESTOCKER'
        ? 'Reponedor N1'
        : 'SAT N2';
    },

    /**
     * Gestión de Etiquetas QR individuales y en lote (RF-01, RF-02 / T-QR-14)
     */
    openQrLabelModal(incidentOrMachine) {
      this.selectedQrMachine = {
        id: incidentOrMachine.machine_id || incidentOrMachine.id,
        code: incidentOrMachine.machine_code || incidentOrMachine.code,
        model: incidentOrMachine.machine_model || incidentOrMachine.model,
        machine_type: incidentOrMachine.machine_type,
        floor_wing: incidentOrMachine.floor_wing
      };
      this.showQrLabelModal = true;
    },

    closeQrLabelModal() {
      this.showQrLabelModal = false;
      this.selectedQrMachine = null;
    },

    openQrBatchPrint(locationId = 1, locationName = 'Hospital del Mar - Edificio Central') {
      this.selectedBatchLocationId = locationId;
      this.selectedBatchLocationName = locationName;
      this.showQrBatchView = true;
    },

    closeQrBatchPrint() {
      this.showQrBatchView = false;
    }
  },
  template: `
    <div
      class="vg-coordinator-dashboard"
      :style="{
        maxWidth: isAuthenticated && !showQrBatchView ? 'none' : '1300px',
        margin: '0 auto',
        padding: isAuthenticated && !showQrBatchView ? '0' : '24px 16px'
      }"
    >
      <!-- =================================================================== -->
      <!-- STATE A: UNAUTHENTICATED COORDINATOR LOGIN                          -->
      <!-- =================================================================== -->
      <div
        v-if="!isAuthenticated"
        class="vg-coord-login"
        style="max-width: 440px; margin: 40px auto; background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); padding: 32px 24px; box-shadow: var(--shadow-card, 0 1px 3px rgba(0, 0, 0, 0.04));"
      >
        <div style="text-align: center; margin-bottom: 24px;">
          <div
            style="width: 48px; height: 48px; border-radius: var(--radius-interactive, 4px); background-color: var(--color-primary); display: inline-flex; align-items: center; justify-content: center; color: var(--color-surface-card); font-size: 24px; font-weight: 700; margin-bottom: 12px; font-family: var(--font-display, 'DM Sans', sans-serif);"
          >
            V
          </div>
          <h1 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 22px; font-weight: 700; color: var(--color-ink); margin: 0;">
            Panel de Coordinación
          </h1>
          <p style="font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-muted); margin-top: 6px;">
            Identifícate con tus credenciales de operador para supervisar el parque de vending.
          </p>
          <div style="margin-top: 10px;">
            <a
              href="/docs/guia_rapida_por_rol_a4.html#guia-coordinacion"
              target="_blank"
              rel="noopener"
              class="vg-btn vg-btn-secondary"
              style="height: 28px; font-size: 12px; padding: 0 10px; display: inline-flex; align-items: center; gap: 5px; text-decoration: none; border-radius: var(--radius-interactive, 4px);"
              title="Abrir guía rápida de Coordinación (A4 imprimible)"
              aria-label="Guía rápida de Coordinación"
              data-testid="link-role-guide-login-coordinator"
            >
              <VgIcon name="book-open" size="sm" /> <span>Guía rápida de coordinación</span>
            </a>
          </div>
        </div>

        <form @submit.prevent="handleInternalLogin">
          <div style="margin-bottom: 16px;">
            <label for="coord-email" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Correo electrónico
            </label>
            <input
              id="coord-email"
              v-model="loginEmail"
              type="email"
              class="vg-input"
              placeholder="coordinacion@vendguard.internal"
              required
              :disabled="isLoggingIn"
            />
          </div>

          <div style="margin-bottom: 16px;">
            <label for="coord-password" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Contraseña
            </label>
            <input
              id="coord-password"
              v-model="loginPassword"
              type="password"
              class="vg-input"
              required
              :disabled="isLoggingIn"
            />
          </div>

          <div
            v-if="loginError"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px 12px; border-radius: var(--radius-interactive, 4px); font-size: 13px; margin-bottom: 16px;"
            role="alert"
          >
            {{ loginError }}
          </div>

          <button
            type="submit"
            class="vg-btn vg-btn-lg vg-btn-primary w-100 vg-coord-login__submit"
            :disabled="isLoggingIn"
          >
            <span v-if="!isLoggingIn">Entrar al panel de triaje</span>
            <span v-else>Verificando credenciales...</span>
          </button>
        </form>
      </div>

      <!-- =================================================================== -->
      <!-- STATE B: AUTHENTICATED COORDINATOR TRIAGE DASHBOARD                 -->
      <!-- =================================================================== -->
      <!-- Sin sesión de coordinador este bloque no se monta: el login es la   -->
      <!-- única superficie visible y no se apilan pestañas, filtros ni tabla. -->
      <!-- Vista de Impresión en Lote A4 de Sede (EARS 2.2 / T-QR-14) -->
      <QrBatchPrintView
        v-if="isAuthenticated && showQrBatchView"
        :location-id="selectedBatchLocationId"
        :location-name="selectedBatchLocationName"
        @close="closeQrBatchPrint"
      />

      <div v-else-if="isAuthenticated" class="vg-coord-shell">
        <div
          v-if="mobileDrawerOpen"
          class="vg-sidebar-backdrop"
          aria-hidden="true"
          @click="closeMobileDrawer"
        ></div>

        <aside
          id="coord-sidebar"
          ref="sidebarDrawer"
          class="vg-sidebar"
          :class="{ 'vg-sidebar--collapsed': sidebarCollapsed, 'vg-sidebar--mobile-open': mobileDrawerOpen }"
          aria-label="Navegación de Coordinación"
          tabindex="-1"
        >
          <div class="vg-sidebar__brand">
            <span class="vg-sidebar__brand-mark" aria-hidden="true">V</span>
            <span class="vg-sidebar__brand-text">VendGuard · Coordinación</span>
            <button
              type="button"
              class="vg-btn vg-btn-ghost vg-topbar__menu-trigger"
              aria-label="Cerrar menú de navegación"
              @click="closeMobileDrawer"
            >
              <VgIcon name="x-circle" size="sm" />
            </button>
          </div>

          <div class="vg-sidebar__nav-wrap">
            <nav class="vg-sidebar__nav" ref="sidebarNav" aria-label="Vistas de Coordinación">
            <div class="vg-sidebar__group">
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'incidents' }"
                :aria-current="activeTab === 'incidents' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Triaje y Avisos' : null"
                :title="sidebarCollapsed ? 'Triaje y Avisos' : null"
                @click="selectSidebarTab('incidents')"
                data-testid="tab-incidents"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="alert-triangle" size="sm" /></span>
                <span class="vg-sidebar-item__label">Triaje y Avisos</span>
                <span v-if="slaBreachedIncidents.length > 0" class="vg-sidebar-item__badge">{{ slaBreachedIncidents.length }}</span>
              </button>
            </div>

            <div class="vg-sidebar__group" role="group" aria-label="Operaciones">
              <span class="vg-sidebar__group-label">Operaciones</span>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'mapa-territorial' }"
                :aria-current="activeTab === 'mapa-territorial' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Mapa Territorial' : null"
                :title="sidebarCollapsed ? 'Mapa Territorial' : null"
                @click="selectSidebarTab('mapa-territorial')"
                data-testid="tab-mapa-territorial"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="map" size="sm" /></span>
                <span class="vg-sidebar-item__label">Mapa Territorial</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'refunds' }"
                :aria-current="activeTab === 'refunds' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Reintegros' : null"
                :title="sidebarCollapsed ? 'Reintegros' : null"
                @click="selectSidebarTab('refunds')"
                data-testid="tab-refunds"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="rotate-ccw" size="sm" /></span>
                <span class="vg-sidebar-item__label">Reintegros</span>
              </button>
            </div>

            <div class="vg-sidebar__group" role="group" aria-label="Preventivo y Calidad">
              <span class="vg-sidebar__group-label">Preventivo y Calidad</span>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'preventive' }"
                :aria-current="activeTab === 'preventive' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Preventivo y Sanitario' : null"
                :title="sidebarCollapsed ? 'Preventivo y Sanitario' : null"
                @click="selectSidebarTab('preventive')"
                data-testid="tab-preventive"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="shield-check" size="sm" /></span>
                <span class="vg-sidebar-item__label">Preventivo y Sanitario</span>
              </button>
            </div>

            <div class="vg-sidebar__group" role="group" aria-label="Producto y Reposición">
              <span class="vg-sidebar__group-label">Producto y Reposición</span>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'planogram' }"
                :aria-current="activeTab === 'planogram' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Planogramas' : null"
                :title="sidebarCollapsed ? 'Planogramas' : null"
                @click="selectSidebarTab('planogram')"
                data-testid="tab-planogram"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="layout-grid" size="sm" /></span>
                <span class="vg-sidebar-item__label">Planogramas</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'product-loading' }"
                :aria-current="activeTab === 'product-loading' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Cargas y Rutas' : null"
                :title="sidebarCollapsed ? 'Cargas y Rutas' : null"
                @click="selectSidebarTab('product-loading')"
                data-testid="tab-product-loading"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="truck" size="sm" /></span>
                <span class="vg-sidebar-item__label">Cargas y Rutas</span>
              </button>
            </div>

            <div class="vg-sidebar__group" role="group" aria-label="Repuestos y Taller">
              <span class="vg-sidebar__group-label">Repuestos y Taller</span>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'repuestos' }"
                :aria-current="activeTab === 'repuestos' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Catálogo y Taller' : null"
                :title="sidebarCollapsed ? 'Catálogo y Taller' : null"
                @click="selectSidebarTab('repuestos')"
                data-testid="tab-repuestos"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="wrench" size="sm" /></span>
                <span class="vg-sidebar-item__label">Catálogo y Taller</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'stock-furgonetas' }"
                :aria-current="activeTab === 'stock-furgonetas' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Stock Furgonetas' : null"
                :title="sidebarCollapsed ? 'Stock Furgonetas' : null"
                @click="selectSidebarTab('stock-furgonetas')"
                data-testid="tab-stock-furgonetas"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="truck" size="sm" /></span>
                <span class="vg-sidebar-item__label">Stock Furgonetas</span>
              </button>
            </div>

            <div class="vg-sidebar__group" role="group" aria-label="Analítica y Control">
              <span class="vg-sidebar__group-label">Analítica y Control</span>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'metrics' }"
                :aria-current="activeTab === 'metrics' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Métricas y BI' : null"
                :title="sidebarCollapsed ? 'Métricas y BI' : null"
                @click="selectSidebarTab('metrics')"
                data-testid="tab-metrics"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="bar-chart" size="sm" /></span>
                <span class="vg-sidebar-item__label">Métricas y BI</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'analitica-repuestos' }"
                :aria-current="activeTab === 'analitica-repuestos' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Analítica Repuestos' : null"
                :title="sidebarCollapsed ? 'Analítica Repuestos' : null"
                @click="selectSidebarTab('analitica-repuestos')"
                data-testid="tab-analitica-repuestos"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="bar-chart" size="sm" /></span>
                <span class="vg-sidebar-item__label">Analítica Repuestos</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'pareto-causas' }"
                :aria-current="activeTab === 'pareto-causas' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Pareto Causas Raíz' : null"
                :title="sidebarCollapsed ? 'Pareto Causas Raíz' : null"
                @click="selectSidebarTab('pareto-causas')"
                data-testid="tab-pareto-causas"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="trending-up" size="sm" /></span>
                <span class="vg-sidebar-item__label">Pareto Causas Raíz</span>
              </button>
            </div>

            <div class="vg-sidebar__group" role="group" aria-label="Parque y Organización">
              <span class="vg-sidebar__group-label">Parque y Organización</span>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'fleet' }"
                :aria-current="activeTab === 'fleet' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Parque de Máquinas' : null"
                :title="sidebarCollapsed ? 'Parque de Máquinas' : null"
                @click="selectSidebarTab('fleet')"
                data-testid="tab-fleet"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="building" size="sm" /></span>
                <span class="vg-sidebar-item__label">Parque de Máquinas</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'admin' }"
                :aria-current="activeTab === 'admin' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Administración' : null"
                :title="sidebarCollapsed ? 'Administración' : null"
                @click="selectSidebarTab('admin')"
                data-testid="tab-admin"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="building" size="sm" /></span>
                <span class="vg-sidebar-item__label">Administración</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-sidebar-item"
                :class="{ 'is-active': activeTab === 'absences' }"
                :aria-current="activeTab === 'absences' ? 'page' : null"
                :aria-label="sidebarCollapsed ? 'Ausencias' : null"
                :title="sidebarCollapsed ? 'Ausencias' : null"
                @click="selectSidebarTab('absences')"
                data-testid="tab-absences"
              >
                <span class="vg-sidebar-item__icon"><VgIcon name="calendar-off" size="sm" /></span>
                <span class="vg-sidebar-item__label">Ausencias</span>
              </button>
            </div>
            </nav>
          </div>

          <div class="vg-sidebar__footer">
            <div class="vg-sidebar__footer-text">
              <div class="vg-sidebar__footer-name">{{ currentUser?.name || currentUser?.email || 'Coordinador' }}</div>
              <div>Coordinación</div>
            </div>
            <a
              href="/docs/guia_rapida_por_rol_a4.html#guia-coordinacion"
              target="_blank"
              rel="noopener"
              class="vg-btn vg-btn-secondary"
              style="text-decoration: none;"
              title="Abrir guía rápida de Coordinación (A4 imprimible)"
              aria-label="Abrir guía rápida de coordinación en formato A4"
              data-testid="btn-role-guide-coordinator"
            >
              <VgIcon name="book-open" size="sm" />
              <span class="vg-sidebar__footer-label">Guía rápida</span>
            </a>
            <button
              type="button"
              class="vg-btn vg-btn-ghost"
              @click="toggleSidebar"
              :aria-label="sidebarCollapsed ? 'Expandir barra lateral' : 'Colapsar barra lateral'"
              :aria-pressed="sidebarCollapsed ? 'true' : 'false'"
              title="Colapsar o expandir la barra lateral"
            >
              <VgIcon name="panel-left-close" size="sm" />
              <span class="vg-sidebar__footer-label">{{ sidebarCollapsed ? 'Expandir menú' : 'Colapsar menú' }}</span>
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-ghost-danger"
              @click="handleLogout"
              aria-label="Cerrar sesión"
              title="Cerrar la sesión de Coordinación"
            >
              <VgIcon name="log-out" size="sm" />
              <span class="vg-sidebar__footer-label">Cerrar sesión</span>
            </button>
          </div>
        </aside>

        <div class="vg-coord-main">
          <header class="vg-topbar">
            <button
              type="button"
              class="vg-btn vg-btn-ghost vg-topbar__menu-trigger"
              ref="mobileMenuTrigger"
              aria-controls="coord-sidebar"
              :aria-expanded="mobileDrawerOpen ? 'true' : 'false'"
              aria-label="Abrir menú de navegación"
              @click="openMobileDrawer"
            >
              <VgIcon name="menu" size="md" />
            </button>
            <nav class="vg-topbar__breadcrumbs" aria-label="Migas de pan">
              <span>Panel principal</span>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{{ activeTabLabel }}</span>
            </nav>
            <div v-if="activeTab === 'incidents'" class="vg-topbar__search">
              <input
                v-model="filterSearch"
                type="search"
                class="vg-input"
                placeholder="Buscar ticket, máquina o sede..."
                aria-label="Buscar incidencias por ticket, máquina o sede"
                @input="onManualFilterChange"
              />
            </div>
            <div class="vg-topbar__actions">
              <template v-if="activeTab === 'incidents'">
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary vg-btn-sm"
                  @click="openQrBatchPrint(1, 'Hospital del Mar - Edificio Central')"
                  title="Emitir cuadrícula de etiquetas A4 para la sede"
                  data-testid="btn-batch-print"
                >
                  <VgIcon name="qr-code" size="sm" />
                  <span>Etiquetas de Sede (A4)</span>
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary vg-btn-sm"
                  :disabled="isLoading"
                  @click="() => loadIncidents(false)"
                  title="Actualizar las incidencias ahora"
                  data-testid="btn-refresh-incidents"
                >
                  <VgIcon name="rotate-ccw" size="sm" />
                  <span>Actualizar</span>
                </button>
              </template>
              <button
                v-if="slaBreachedIncidents.length > 0"
                type="button"
                class="vg-btn vg-btn-danger-soft vg-btn-sm vg-topbar__sla-pill"
                @click="selectSidebarTab('incidents'); filterBySlaBreach()"
                :title="'Ver en Triaje las ' + slaBreachedIncidents.length + ' incidencia(s) en riesgo SLA'"
              >
                <VgIcon name="alert-triangle" size="sm" />
                <span>SLA {{ slaBreachedIncidents.length }}</span>
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-secondary vg-btn-sm"
                @click="openNotificationCenter"
                data-testid="open-notification-center"
                :title="hasPermanentNotificationFailures
                  ? permanentNotificationFailures + ' notificación(es) en fallo definitivo: revise la bandeja de salida'
                  : 'Bandeja de salida y canal corporativo de emergencias'"
              >
                <VgIcon name="bell" size="sm" />
                <span>Notificaciones</span>
                <span
                  v-if="hasPermanentNotificationFailures"
                  class="vg-badge"
                  data-testid="notification-failure-badge"
                  :style="{
                    backgroundColor: 'var(--color-error-text)',
                    color: 'var(--color-surface-card)'
                  }"
                >
                  {{ permanentNotificationFailures }}
                </span>
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-ghost vg-btn-sm"
                data-testid="profile-credentials-toggle"
                :aria-expanded="showCredentialsGuide ? 'true' : 'false'"
                aria-controls="coord-credentials-guide"
                @click="$emit('toggle-credentials')"
                :aria-label="showCredentialsGuide ? 'Ocultar credenciales demo' : 'Ver credenciales demo'"
                title="Mostrar u ocultar las credenciales de demostración"
              >
                {{ showCredentialsGuide ? 'Ocultar claves' : 'Credenciales' }}
              </button>
              <select
                class="vg-select vg-topbar__profile-select"
                :value="currentView"
                aria-label="Cambiar de perfil de demostración"
                data-testid="profile-view-select"
                @change="$emit('switch-view', $event.target.value)"
              >
                <option value="portal">Responsable Sede</option>
                <option value="coordinator">Coordinador</option>
                <option value="technician">Técnico Móvil</option>
                <option value="restocker">Reponedor</option>
              </select>
            </div>
            <p class="vg-topbar__scroll-hint" data-testid="topbar-actions-scroll-hint">
              Desliza horizontalmente para ver más acciones →
            </p>
          </header>

          <div
            v-if="showCredentialsGuide"
            id="coord-credentials-guide"
            class="vg-profile-guide"
            style="margin: var(--spacing-md) var(--spacing-base) 0; padding: var(--spacing-md); background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); display: flex; flex-wrap: wrap; gap: var(--spacing-md); font-size: var(--font-size-body-sm); color: var(--color-ink-secondary);"
          >
            <span><strong>Responsable Sede:</strong> Código <code>SEDE-BCN-01</code> o <code>SEDE-BCN-02</code></span>
            <span><strong>Coordinador:</strong> <code>coordinacion@vendguard.internal</code> / <code>Password123!</code></span>
            <span><strong>Técnico de Ruta:</strong> <code>jordi.ruta@vendguard.internal</code> / <code>Password123!</code></span>
            <span><strong>Reponedor:</strong> <code>lucia.repostaje@vendguard.internal</code> / <code>Password123!</code></span>
          </div>

          <div class="vg-coord-content">
            <h1 ref="mainHeading" tabindex="-1" style="margin: 0 0 var(--spacing-md); font-family: var(--font-display); font-size: var(--font-size-heading-md, 24px); font-weight: 700; color: var(--color-ink); outline: none;">
              {{ activeTabLabel }}
            </h1>

        <!-- CONTENIDO PESTAÑA 1: TRIAJE Y AVISOS -->
        <div v-if="activeTab === 'incidents'">
          <!-- 1. Flashing SLA Breaches Alert Banner (RF-11 / EARS 11.1) -->
          <div
            v-if="slaBreachedIncidents.length > 0"
          class="vg-sla-alert-banner"
          style="background-color: var(--color-error-bg); border: 2px solid var(--color-error-border); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 20px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; box-shadow: var(--shadow-card);"
        >
          <div style="display: flex; align-items: center; gap: 12px;">
            <span style="display: inline-flex; align-items: center; color: var(--color-error);" aria-hidden="true">
              <VgIcon name="alert-triangle" size="lg" />
            </span>
            <div>
              <strong style="color: var(--color-error-text); font-size: 16px; font-family: var(--font-display, 'DM Sans', sans-serif); display: block;">
                ¡ALERTA CRÍTICA DE SLA!: {{ slaBreachedIncidents.length }} incidencia(s) superan 60 min de espera
              </strong>
              <span style="color: var(--color-error-text); font-size: 13px; font-family: var(--font-body, Inter, sans-serif);">
                Averías críticas de frío sin técnico asignado que ponen en riesgo la seguridad alimentaria (Art. II Constitución).
              </span>
            </div>
          </div>

          <button
            type="button"
            class="vg-btn vg-btn-danger"
            @click="filterBySlaBreach"
          >
            Ver incidencias en riesgo SLA
          </button>
        </div>

        <!-- 1.b Urgent notice of prolonged client wait (RF-04.2 / RF-04.3, Art. V.1) -->
        <div
          v-if="prolongedInactivityIncidents.length > 0"
          class="vg-pause-alert-banner"
          data-testid="prolonged-inactivity-banner"
          :style="{ backgroundColor: pausedTokens.bg, border: '2px solid ' + pausedTokens.border, borderRadius: 'var(--radius-card, 8px)', padding: '16px 20px', marginBottom: '20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }"
        >
          <div style="display: flex; align-items: center; gap: 12px;">
            <span style="display: inline-flex; align-items: center; color: var(--color-warning-text);" aria-hidden="true">
              <VgIcon name="alert-triangle" size="lg" />
            </span>
            <div>
              <strong :style="{ color: pausedTokens.color, fontSize: '16px', fontFamily: 'var(--font-display, \\'DM Sans\\', sans-serif)', display: 'block' }">
                ESPERA PROLONGADA DE CLIENTE: {{ prolongedInactivityIncidents.length }} expediente(s) superan 72 h hábiles sin respuesta de sede
              </strong>
              <span :style="{ color: pausedTokens.color, fontSize: '13px', fontFamily: 'var(--font-body, Inter, sans-serif)' }">
                La decisión de cancelar sigue siendo humana y justificada (RF-04.3): revisa cada caso antes de bloquear la máquina por falta de acceso.
              </span>
            </div>
          </div>

          <!-- El mando que abre la cola de cautela viste el tono de aviso del sistema.
               Antes se pintaba ámbar a mano con el token de estado del banner, de modo que
               el mismo ámbar tenía dos definiciones en la misma tarjeta. -->
          <button
            type="button"
            class="vg-btn vg-btn-warning-soft"
            data-testid="filter-prolonged-inactivity"
            @click="showPausedIncidents"
          >
            Ver avisos en espera de sede
          </button>
        </div>

        <!-- 1.c Row action failure (resume rejected by the server) -->
        <div
          v-if="pauseActionError"
          role="alert"
          data-testid="pause-action-error"
          style="background-color: var(--color-error-bg); border: 1px solid var(--color-error); color: var(--color-error-text); padding: 10px 14px; border-radius: var(--radius-interactive, 4px); font-size: 13px; margin-bottom: 20px;"
        >
          {{ pauseActionError }}
        </div>

        <!-- 2. Franja de 4 KPIs interactivos (D4, Q2, QA-3, QA-4a) -->
        <div class="vg-kpi-grid" data-testid="triage-kpi-grid">
          <button
            type="button"
            class="vg-btn vg-kpi-card vg-kpi-card--info"
            data-testid="kpi-filter-active"
            :aria-pressed="isKpiFilterActive('totalActive') ? 'true' : 'false'"
            :disabled="isKpiCardDisabled('totalActive')"
            @click="toggleKpiFilter('totalActive')"
          >
            <span class="vg-kpi-card__label">Avisos Activos</span>
            <span class="vg-kpi-card__value">{{ metrics.totalActive }}</span>
            <span class="vg-kpi-card__meta">Cola en curso</span>
          </button>

          <button
            type="button"
            class="vg-btn vg-kpi-card vg-kpi-card--critical"
            data-testid="kpi-filter-critical-food"
            :aria-pressed="isKpiFilterActive('criticalFood') ? 'true' : 'false'"
            :disabled="isKpiCardDisabled('criticalFood')"
            @click="toggleKpiFilter('criticalFood')"
          >
            <span class="vg-kpi-card__label">Críticas de Frío</span>
            <span class="vg-kpi-card__value">{{ metrics.criticalFood }}</span>
            <span class="vg-kpi-card__meta">Cadena de frío</span>
          </button>

          <button
            type="button"
            class="vg-btn vg-kpi-card vg-kpi-card--lavender"
            data-testid="kpi-filter-unassigned"
            :aria-pressed="isKpiFilterActive('unassigned') ? 'true' : 'false'"
            :disabled="isKpiCardDisabled('unassigned')"
            @click="toggleKpiFilter('unassigned')"
          >
            <span class="vg-kpi-card__label">Sin Asignar</span>
            <span class="vg-kpi-card__value">{{ metrics.unassigned }}</span>
            <span class="vg-kpi-card__meta">Sin técnico</span>
          </button>

          <button
            type="button"
            class="vg-btn vg-kpi-card vg-kpi-card--warning"
            data-testid="kpi-filter-pending-parts"
            :aria-pressed="isKpiFilterActive('pendingParts') ? 'true' : 'false'"
            :disabled="isKpiCardDisabled('pendingParts')"
            @click="toggleKpiFilter('pendingParts')"
          >
            <span class="vg-kpi-card__label">Pend. Repuesto</span>
            <span class="vg-kpi-card__value">{{ metrics.pendingParts }}</span>
            <span class="vg-kpi-card__meta">Pieza pendiente</span>
          </button>
        </div>

        <!-- 3. Bandeja de triaje con barra de filtros interna y sondeo recuperable (Q4, QA-4c) -->
        <div class="vg-card vg-triage-table-card">
          <div
            class="vg-action-group"
            data-testid="triage-filter-bar"
            style="padding: 14px 16px; border-bottom: 1px solid var(--color-hairline); align-items: center; justify-content: space-between;"
          >
          <!-- Controls -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 12px; flex: 1 1 auto;">
            <!-- Status filter -->
            <select v-model="filterStatus" class="vg-select" style="max-width: 170px; height: 36px;" data-testid="select-status-filter" aria-label="Filtrar por estado" @change="onManualFilterChange">
              <option value="">Todos los estados</option>
              <option value="REGISTERED">Registrada</option>
              <option value="ASSIGNED">Asignada</option>
              <option value="IN_PROGRESS">En curso</option>
              <option value="PENDING_PARTS">Pend. Repuesto</option>
              <option value="PENDING_INFO">Pend. Información (Sede)</option>
              <option value="RESOLVED">Resuelta</option>
              <option value="REOPENED">Reabierta</option>
              <option value="CLOSED">Cerrada</option>
              <option value="CANCELLED">Cancelada</option>
            </select>

            <!-- Urgency filter -->
            <select v-model="filterUrgency" class="vg-select" style="max-width: 160px; height: 36px;" aria-label="Filtrar por urgencia" @change="onManualFilterChange">
              <option value="">Todas las urgencias</option>
              <option value="CRITICAL">Crítica</option>
              <option value="HIGH">Alta</option>
              <option value="MEDIUM">Media</option>
              <option value="LOW">Baja</option>
            </select>

            <!-- Nivel operativo (Módulo 36, RF-05.3) -->
            <select
              v-model="filterDispatchLevel"
              class="vg-select"
              style="max-width: 180px; height: 36px;"
              aria-label="Filtrar por nivel de despacho"
              data-testid="select-dispatch-level-filter"
              @change="onDispatchLevelFilterChange"
            >
              <option value="">Todos los niveles</option>
              <option value="L1_RESTOCKER">Nivel 1 · Reponedor</option>
              <option value="L2_SAT">Nivel 2 · SAT</option>
            </select>

            <!-- Only SLA Breach Toggle -->
            <label style="display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--color-error-text); cursor: pointer;">
              <input type="checkbox" v-model="filterSlaOnly" @change="onManualFilterChange" />
              Solo alerta SLA (>60m)
            </label>

            <!-- Quick filter of the contractual pause (Módulo 11, plan §4.4) -->
            <label
              :style="{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: '600', color: pausedTokens.color, cursor: 'pointer' }"
            >
              <input type="checkbox" v-model="filterPausedOnly" data-testid="toggle-paused-filter" @change="onManualFilterChange" />
              <VgIcon name="pause-circle" size="sm" /> En espera de sede ({{ pausedIncidents.length }})
            </label>

            <button
              v-if="filterStatus || filterUrgency || filterDispatchLevel || filterSearch || filterSlaOnly || filterPausedOnly || activeKpiFilter"
              type="button"
              class="vg-btn vg-btn-sm vg-btn-secondary"
              @click="clearFilters"
            >
              Limpiar filtros
            </button>
          </div>

            <!-- Polling status + aviso inline de recuperación (Q4, QA-4c) -->
            <div class="vg-polling-status" :class="{ 'vg-polling-status--error': showPollingError }">
              <span>Sondeo activo (60s)</span>
            </div>

            <div
              v-if="showPollingError"
              class="vg-polling-error"
              data-testid="polling-error-notice"
              role="alert"
              style="flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 8px 12px; border-radius: var(--radius-interactive, 4px); font-size: 12px;"
            >
              <VgIcon name="alert-triangle" size="sm" />
              <span>{{ incidentsError }} · Última actualización correcta: {{ lastUpdatedLabel }}</span>
              <button
                type="button"
                class="vg-btn vg-btn-sm vg-btn-secondary"
                data-testid="btn-retry-polling"
                @click="retryPolling"
              >
                Reintentar
              </button>
            </div>
          </div>
          <div class="vg-triage-table-scroll">
            <table class="vg-triage-table" style="width: 100%; border-collapse: collapse; text-align: left; font-family: var(--font-body, Inter, sans-serif); font-size: 13px;">
              <thead>
                <tr style="background-color: var(--color-canvas); border-bottom: 1px solid var(--color-hairline); color: var(--color-ink-muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.03em;">
                  <th style="padding: 12px 16px;">Ticket / SLA</th>
                  <th style="padding: 12px 16px;">Sede / Ubicación</th>
                  <th style="padding: 12px 16px;">Máquina</th>
                  <th style="padding: 12px 16px;">Urgencia</th>
                  <th style="padding: 12px 16px;">Estado</th>
                  <th style="padding: 12px 16px;">Técnico Asignado</th>
                  <th class="vg-triage-actions" style="padding: 12px 16px; text-align: right;">Acciones</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoading && incidents.length === 0">
                  <td colspan="7" style="text-align: center; padding: 32px; color: var(--color-ink-muted);">
                    Cargando averías del parque...
                  </td>
                </tr>
                <tr v-else-if="filteredIncidents.length === 0 && activeKpiFilter">
                  <td colspan="7" style="text-align: center; padding: 32px; color: var(--color-ink-muted);">
                    <div style="font-weight: 600; margin-bottom: 10px;">No hay incidencias activas en {{ activeKpiFilterLabel }}.</div>
                    <button
                      type="button"
                      class="vg-btn vg-btn-sm vg-btn-primary"
                      data-testid="btn-clear-kpi-empty"
                      @click="clearKpiFilter"
                    >
                      Ver todos los avisos
                    </button>
                  </td>
                </tr>
                <tr v-else-if="filteredIncidents.length === 0 && !incidents.length && showPollingError">
                  <td colspan="7" style="text-align: center; padding: 32px; color: var(--color-ink-muted);">
                    No se pudo cargar la bandeja de averías. Usa «Reintentar» para volver a intentarlo.
                  </td>
                </tr>
                <tr v-else-if="filteredIncidents.length === 0">
                  <td colspan="7" style="text-align: center; padding: 32px; color: var(--color-ink-muted);">
                    No se han encontrado averías con los filtros actuales.
                  </td>
                </tr>
                <tr
                  v-for="inc in filteredIncidents"
                  :key="inc.id"
                  :style="{
                    borderBottom: '1px solid var(--color-hairline)',
                    backgroundColor: inc.sla_breached ? 'var(--color-error-bg)' : 'var(--color-surface-card)',
                    // La inactividad prolongada o la brecha SLA marcan el borde carmesí; una pausa viva, el ámbar técnico.
                    borderLeft: (inc.is_prolonged_inactivity || inc.sla_breached)
                      ? '4px solid var(--color-error)'
                      : (inc.is_sla_paused ? '4px solid var(--color-warning)' : 'none'),
                    transition: 'background-color 0.15s ease'
                  }"
                  class="vg-incident-row"
                  :data-incident-id="inc.id"
                  :data-sla-breached="inc.sla_breached ? 'true' : 'false'"
                  :data-sla-paused="inc.is_sla_paused ? 'true' : 'false'"
                  :data-prolonged-inactivity="inc.is_prolonged_inactivity ? 'true' : 'false'"
                >
                  <!-- 1. Ticket & SLA -->
                  <td style="padding: 14px 16px; vertical-align: top;">
                    <div style="font-weight: 700; color: var(--color-ink); font-family: monospace; font-variant-numeric: tabular-nums; font-size: 13px; white-space: nowrap;">
                      {{ inc.ticket_code }}
                    </div>
                    <!-- 1.a Frozen contractual clock (RF-03.2): the badge and the discounted
                         minutes travel together so the coordinator sees the pause at a glance. -->
                    <div
                      v-if="inc.is_sla_paused"
                      data-testid="row-sla-paused-badge"
                      :style="{ marginTop: '4px', display: 'inline-flex', alignItems: 'center', gap: '4px', backgroundColor: pausedTokens.bg, color: pausedTokens.color, border: '1px solid ' + pausedTokens.border, fontSize: '11px', fontWeight: '700', fontVariantNumeric: 'tabular-nums', padding: '1px 6px', borderRadius: 'var(--radius-interactive, 4px)' }"
                    >
                      <VgIcon name="pause-circle" size="sm" /> SLA Pausado (+{{ inc.total_pending_info_minutes ?? 0 }} min desc.)
                    </div>
                    <div
                      v-if="inc.is_prolonged_inactivity"
                      data-testid="row-prolonged-inactivity-badge"
                      style="display: inline-flex; align-items: center; gap: 4px; margin-top: 4px; font-size: 11px; font-weight: 700; color: var(--color-error-text); font-variant-numeric: tabular-nums;"
                    >
                      <VgIcon name="alert-triangle" size="sm" /> En espera prolongada de cliente (> 72 h hábiles)
                    </div>
                    <div style="margin-top: 4px; display: flex; align-items: center; gap: 4px;">
                      <span
                        v-if="inc.sla_breached"
                        style="background-color: var(--color-error); color: var(--color-surface-card); font-size: 11px; font-weight: 700; padding: 1px 6px; border-radius: var(--radius-badge, 6px); font-variant-numeric: tabular-nums;"
                      >
                        SLA ROTO ({{ inc.waiting_minutes ?? inc.sla_minutes_elapsed }}m)
                      </span>
                      <span
                        v-else
                        style="font-size: 11px; color: var(--color-ink-muted); font-variant-numeric: tabular-nums;"
                      >
                        Espera: {{ inc.waiting_minutes ?? inc.sla_minutes_elapsed ?? 0 }}m
                      </span>
                    </div>
                  </td>

                  <!-- 2. Sede -->
                  <td style="padding: 14px 16px; vertical-align: top;">
                    <div style="font-weight: 600; color: var(--color-slate);">
                      {{ inc.location_name || inc.location_site_code || inc.site_code }}
                    </div>
                    <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 2px;">
                      {{ inc.floor_wing || 'Ubicación no especificada' }}
                    </div>
                    <div v-if="inc.sla_tier_label" class="mt-1" data-testid="row-sla-tier" style="display: flex; align-items: center; gap: 4px; flex-wrap: wrap;">
                      <span class="vg-chip">{{ inc.sla_tier_label }}</span>
                      <span v-if="inc.sla_target_minutes" style="font-size: 11px; color: var(--color-ink-muted); font-variant-numeric: tabular-nums;">
                        Objetivo {{ inc.sla_target_minutes / 60 }} h
                      </span>
                    </div>
                  </td>

                  <!-- 3. Máquina -->
                  <td style="padding: 14px 16px; vertical-align: top;">
                    <div style="font-weight: 600; color: var(--color-ink);">
                      {{ inc.machine_code }}
                    </div>
                    <div style="font-size: 12px; color: var(--color-ink-muted);">
                      {{ inc.machine_model || 'Vending' }}
                    </div>
                  </td>

                  <!-- 4. Urgencia -->
                  <td style="padding: 14px 16px; vertical-align: top;">
                    <IncidentBadge :value="inc.urgency" type="urgency" size="sm" />
                  </td>

                  <!-- 5. Estado · con la trazabilidad oportunista del Módulo 16 (RF-06.4) -->
                  <td style="padding: 14px 16px; vertical-align: top;">
                    <div style="display: flex; flex-direction: column; gap: 4px; align-items: flex-start;">
                      <IncidentBadge :value="inc.status" type="status" size="sm" />
                      <span
                        data-testid="row-dispatch-level"
                        style="display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; color: var(--color-slate);"
                      >
                        <VgIcon :name="inc.dispatch_level === 'L1_RESTOCKER' ? 'shopping-bag' : 'wrench'" size="sm" />
                        {{ dispatchLevelLabel(inc) }}
                        <template v-if="inc.level1_issue_type">· {{ inc.level1_issue_type }}</template>
                      </span>
                      <IncidentBadge
                        v-if="opportunisticModeLabel(inc)"
                        :value="inc.opportunistic_mode"
                        type="opportunistic"
                        size="sm"
                      />
                      <!-- Disponibilidad del repuesto en la furgoneta del técnico asignado (QA 3). -->
                      <span
                        v-if="inc.van_stock_readiness?.badge_label"
                        data-testid="row-van-stock-readiness"
                        :class="vanStockReadinessChipClass(inc.van_stock_readiness.status)"
                      >
                        {{ inc.van_stock_readiness.badge_label }}
                      </span>
                    </div>
                  </td>

                  <!-- 6. Técnico -->
                  <td style="padding: 14px 16px; vertical-align: top;">
                    <div v-if="inc.assigned_technician?.name || inc.technician_name" style="display: inline-flex; align-items: center; gap: 4px; font-weight: 500; color: var(--color-slate);">
                      <VgIcon name="user" size="sm" /> {{ inc.assigned_technician?.name || inc.technician_name }}
                    </div>
                    <span v-else style="font-size: 12px; color: var(--color-error); font-weight: 600;">
                      Sin asignar
                    </span>
                  </td>

                  <!-- 7. Acciones -->
                  <!-- El grupo envuelve sus botones y cada uno conserva su ancho natural en
                       una línea (clase vg-row-actions). Con la pausa de sede viva la fila
                       suma «Reanudar» y la etiqueta de «Imprimir QR» se partía dentro del
                       botón, saliéndose por debajo del borde. -->
                  <td class="vg-triage-actions" style="padding: 14px 16px; vertical-align: top; text-align: right;">
                    <div class="vg-row-actions">

                      <!-- Conversation Thread Badge with the total message count (RF-01.1) -->
                      <button
                        type="button"
                        class="vg-btn vg-btn-sm vg-btn-ghost vg-row-comments-badge"
                        @click.stop="openCommentsModal(inc)"
                        :title="'Abrir el hilo de conversación del expediente (' + commentCountOf(inc) + ' mensajes)'"
                        data-testid="btn-row-comments"
                      >
                        <VgIcon name="message-square" size="sm" />
                        <span data-testid="row-comments-count">{{ commentCountOf(inc) }}</span>
                      </button>

                      <!-- View Detail Button (RF-01.1 / T-IDM-14) -->
                      <button
                        type="button"
                        class="vg-btn vg-btn-sm vg-btn-secondary"
                        @click.stop="openDetailModal(inc)"
                        title="Ver el detalle integral de la incidencia"
                        data-testid="btn-view-detail"
                      >
                        <VgIcon name="eye" size="sm" /> Ver detalle
                      </button>

                      <!-- Imprimir Etiqueta QR Button (RF-01 / T-QR-14) -->
                      <button
                        type="button"
                        class="vg-btn vg-btn-sm vg-btn-icon vg-btn-ghost"
                        @click="openQrLabelModal(inc)"
                        title="Previsualizar, personalizar e imprimir etiqueta con código QR"
                        aria-label="Imprimir etiqueta QR"
                        data-testid="btn-print-qr"
                      >
                        <VgIcon name="qr-code" size="sm" />
                      </button>

                      <!-- Assign Button: visible only in assignable states (EARS 5.5) -->
                      <button
                        v-if="canQuickAssign(inc)"
                        type="button"
                        class="vg-btn vg-btn-sm vg-btn-primary"
                        @click="openAssignModal(inc)"
                        title="Asignar o reclasificar técnico"
                      >
                        Asignar
                      </button>

                      <!-- Resume the paused intervention in one click (RF-06.2) -->
                      <button
                        v-if="inc.is_sla_paused"
                        type="button"
                        class="vg-btn vg-btn-sm vg-btn-primary"
                        :disabled="resumingPauseIncidentId === inc.id"
                        @click.stop="resumePausedIncident(inc)"
                        title="Reanudar la intervención y descongelar el reloj contractual"
                        data-testid="btn-row-resume-pause"
                      >
                        <VgIcon name="play" size="sm" /> Reanudar
                      </button>

                      <!-- Supervised cancellation of the prolonged client wait (RF-04.3, Art. V.1) -->
                      <button
                        v-if="inc.is_prolonged_inactivity"
                        type="button"
                        class="vg-btn vg-btn-sm vg-btn-danger"
                        @click.stop="openInactivityModal(inc)"
                        title="Cancelar la avería por inactividad de sede (máquina fuera de servicio hasta confirmar acceso)"
                        data-testid="btn-row-cancel-inactivity"
                      >
                        <VgIcon name="slash" size="sm" /> Cancelar inactividad
                      </button>

                      <!-- Cancel / Discard Button: visible only in active states (EARS 6.4) -->
                      <button
                        v-if="canQuickCancel(inc)"
                        type="button"
                        class="vg-btn vg-btn-sm vg-btn-icon vg-btn-ghost vg-btn-ghost-danger"
                        @click="openCancelModal(inc)"
                        aria-label="Descartar incidencia"
                        title="Descartar incidencia (baja lógica)"
                        data-testid="btn-row-discard"
                      >
                        <VgIcon name="x-circle" size="sm" />
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- CONTENIDO PESTAÑA 2: PARQUE DE SEDES Y MÁQUINAS (RF-FLEET-01, RF-FLEET-02, RF-FLEET-03) -->
      <CoordinatorFleetTab
        v-else-if="activeTab === 'fleet'"
        @open-qr="openQrLabelModal($event)"
        @open-batch-print="openQrBatchPrint($event.locationId, $event.locationName)"
      />

      <!-- CONTENIDO PESTAÑA: CATÁLOGO MAESTRO Y PLANOGRAMA (Módulo 32, RF-05.1, D1, D2) -->
      <CoordinatorPlanogramTab v-else-if="activeTab === 'planogram'" />

      <!-- CONTENIDO PESTAÑA: ÓRDENES DE CARGA DE PRODUCTO Y STOCK POR LOTE (Módulo 33, RF-03.2, RF-05.1) -->
      <CoordinatorProductLoadingTab
        v-else-if="activeTab === 'product-loading'"
        @open-incident-detail="openIncidentDetailFromPreventive"
      />

      <!-- CONTENIDO PESTAÑA: MANTENIMIENTO PREVENTIVO Y SANITARIO (RF-PREV-02, RF-PREV-06) -->
      <div v-else-if="activeTab === 'preventive'" class="vg-preventive-management-container" data-testid="preventive-panel-container">
        <!-- Sub-barra de navegación con subpestañas operativas -->
        <div class="card mb-4 shadow-sm vg-subtabs-card" style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); background-color: var(--color-surface-card); padding: 10px 16px; margin-bottom: 20px;">
          <div class="vg-subtabs-bar" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
            <div class="vg-action-group vg-subtabs-label-wrap" style="gap: 12px;">
              <span class="vg-subtabs-label" style="font-size: 12px; font-weight: 700; color: var(--color-ink-muted); text-transform: uppercase;">Módulo Preventivo:</span>
              <div class="vg-action-group vg-subtabs-scroll" style="gap: 6px;">
                <button
                  type="button"
                  class="vg-btn"
                  :class="activePreventiveSubTab === 'dashboard' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activePreventiveSubTab = 'dashboard'"
                  data-testid="subtab-preventive-dashboard"
                >
                  <VgIcon name="bar-chart" size="sm" /> Semáforos e Indicadores
                </button>
                <button
                  type="button"
                  class="vg-btn"
                  :class="activePreventiveSubTab === 'orders' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activePreventiveSubTab = 'orders'"
                  data-testid="subtab-preventive-orders"
                >
                  <VgIcon name="layout-grid" size="sm" /> Listado de Órdenes
                </button>
                <button
                  type="button"
                  class="vg-btn"
                  :class="activePreventiveSubTab === 'spoilage' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activePreventiveSubTab = 'spoilage'"
                  data-testid="subtab-preventive-spoilage"
                >
                  <VgIcon name="shield-check" size="sm" /> Actas de Merma APPCC
                </button>
                <button
                  type="button"
                  class="vg-btn"
                  :class="activePreventiveSubTab === 'batch-recall' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activePreventiveSubTab = 'batch-recall'"
                  data-testid="subtab-preventive-batch-recall"
                >
                  <VgIcon name="alert-triangle" size="sm" /> Retiradas Sanitarias de Lotes
                </button>
                <button
                  type="button"
                  class="vg-btn"
                  :class="activePreventiveSubTab === 'usage-wear' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activePreventiveSubTab = 'usage-wear'"
                  data-testid="subtab-preventive-usage-wear"
                >
                  <VgIcon name="wrench" size="sm" /> Desgaste y Ciclos
                </button>
                <!-- Superficie operativa del barrido sanitario (T-PAUSE-41, RF-07): el distintivo
                     de escalado se ve sin entrar a la sub-pestaña, igual que la insignia de SLA
                     del triaje. -->
                <button
                  type="button"
                  class="vg-btn"
                  :class="activePreventiveSubTab === 'sweep' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activePreventiveSubTab = 'sweep'"
                  data-testid="subtab-preventive-sweep"
                >
                  <VgIcon name="shield-check" size="sm" /> Barrido Sanitario
                  <span
                    v-if="sweepEscalationCount > 0"
                    data-testid="subtab-preventive-sweep-badge"
                    style="background-color: var(--color-error); color: var(--color-surface-card); font-size: 11px; padding: 1px 6px; border-radius: 10px;"
                  >
                    {{ sweepEscalationCount }}
                  </span>
                </button>
              </div>
            </div>
            <div class="vg-subtabs-note" style="font-size: 12px; color: var(--color-ink-muted);">
              <span><VgIcon name="shield-check" size="sm" /> M1: Periodicidad higiénico-sanitaria y salvaguarda alimentaria (Art. II)</span>
            </div>
          </div>
        </div>

        <!-- Subpestaña 1: Semáforos y Panel Preventivo (RF-PREV-06) -->
        <CoordinatorPreventiveDashboard
          v-if="activePreventiveSubTab === 'dashboard'"
          @view-orders="activePreventiveSubTab = 'orders'"
          @open-settings="showPreventiveSettingsModal = true"
          @refresh="loadIncidents(true)"
        />

        <!-- Subpestaña 2: Listado y Asignación de Órdenes (RF-PREV-02) -->
        <CoordinatorPreventiveOrdersTab
          v-else-if="activePreventiveSubTab === 'orders'"
          @order-assigned="loadIncidents(true)"
          @order-cancelled="loadIncidents(true)"
          @open-incident-detail="openIncidentDetailFromPreventive"
        />

        <!-- Subpestaña 3: Actas de Merma y Cuarentena Sanitaria (Módulo 29, T-SPOILAGE-13).
             La pestaña consulta su propio panel: KPIs globales, cuarentenas activas y libro
             registro filtrable. Reutiliza los modales de alta y de Acta Oficial de T-12. -->
        <CoordinatorSanitarySpoilageTab
          v-else-if="activePreventiveSubTab === 'spoilage'"
        />

        <!-- Sub-pestaña de Retirada Sanitaria Transversal de Lotes (Módulo 41, T-BRC-14).
             Consola exclusiva de Coordinación: KPIs globales, doble radar, activación,
             ejecución, depuración M33, cierre/anulación, A4 y CSV BOM. -->
        <CoordinatorBatchRecallSubTab
          v-else-if="activePreventiveSubTab === 'batch-recall'"
        />

        <!-- Subpestaña 4: Superficie Operativa del Barrido Sanitario (T-PAUSE-41, RF-07).
             Presentación pura: la vista es la única que consulta y el panel solo pinta y
             pide recarga. Abrir la ficha reutiliza el modal de detalle ya montado. -->
        <CoordinatorSanitarySweepPanel
          v-else-if="activePreventiveSubTab === 'sweep'"
          :visibility="sweepVisibility"
          :is-loading="isLoadingSweepVisibility"
          :error-message="sweepVisibilityError"
          @refresh="loadSanitarySweepVisibility"
          @open-incident-detail="openIncidentDetailFromPreventive"
        />

        <!-- Subpestaña 5: Consola de Desgaste y Ciclos por Uso (Módulo 40, T-UWM-14).
             Gobierno exclusivo de Coordinación: reglas, lecturas, reseteo, emisión
             manual y cancelación lógica, siempre desacoplados del ciclo sanitario. -->
        <CoordinatorUsageWearSubTab
          v-else-if="activePreventiveSubTab === 'usage-wear'"
        />
      </div>

      <!-- CONTENIDO PESTAÑA 3: ADMINISTRACIÓN INTEGRAL (RF-01, RF-02, RF-03, RF-05) -->
      <div v-else-if="activeTab === 'admin'" class="vg-admin-management-container" data-testid="admin-panel-container">
        <!-- Sub-barra de navegación con subpestañas operativas (EARS 5.1) -->
        <div class="vg-subtabs-card vg-admin-subtabs" style="border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); background-color: var(--color-surface-card); padding: 10px 16px; margin-bottom: 20px;">
          <div class="vg-subtabs-bar" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
            <div class="vg-action-group vg-subtabs-label-wrap" style="gap: 12px;">
              <span class="vg-subtabs-label" style="font-size: 12px; font-weight: 700; color: var(--color-ink-muted); text-transform: uppercase; letter-spacing: 0.05em;">Submódulos:</span>
              <div class="vg-action-group vg-subtabs-scroll" role="group" aria-label="Submódulos de Administración" style="gap: 6px;">
                <button
                  type="button"
                  class="vg-btn"
                  :class="activeAdminSubTab === 'locations' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activeAdminSubTab = 'locations'"
                  data-testid="subtab-locations"
                >
                  <VgIcon name="building" size="sm" /> Sedes
                </button>
                <button
                  type="button"
                  class="vg-btn"
                  :class="activeAdminSubTab === 'zones' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activeAdminSubTab = 'zones'"
                  data-testid="subtab-zones"
                >
                  <VgIcon name="map" size="sm" /> Zonas Operativas
                </button>
                <button
                  type="button"
                  class="vg-btn"
                  :class="activeAdminSubTab === 'machines' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activeAdminSubTab = 'machines'"
                  data-testid="subtab-machines"
                >
                  <VgIcon name="building" size="sm" /> Parque de Máquinas
                </button>
                <button
                  type="button"
                  class="vg-btn"
                  :class="activeAdminSubTab === 'users' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                  @click="activeAdminSubTab = 'users'"
                  data-testid="subtab-users"
                >
                  <VgIcon name="user" size="sm" /> Personal Interno
                </button>
              </div>
            </div>
            <div class="text-muted small vg-subtabs-note" style="font-size: 12px; color: var(--color-ink-muted);">
              <span><VgIcon name="shield-check" size="sm" /> Gestión centralizada con trazabilidad inmutable (Art. III)</span>
            </div>
          </div>
        </div>

        <!-- Subpestaña 1: Sedes Clientes (RF-01) -->
        <AdminLocationsTab v-if="activeAdminSubTab === 'locations'" />

        <!-- Subpestaña 2: Zonificación Operativa y Cuadrantes (Módulo 17, RF-01 a RF-03) -->
        <OperationalZoneManagementTab v-else-if="activeAdminSubTab === 'zones'" />

        <!-- Subpestaña 3: Catálogo de Máquinas (RF-02) -->
        <AdminMachinesTab v-else-if="activeAdminSubTab === 'machines'" />

        <!-- Subpestaña 4: Directorio de Personal (RF-03) -->
        <AdminUsersTab v-else-if="activeAdminSubTab === 'users'" />
      </div>

      <!-- CONTENIDO PESTAÑA: REPUESTOS · Catálogo Maestro y Bandeja de Taller
           (Módulo 06 y Módulo 27). La sub-pestaña de taller publica el total de
           unidades activas (pendientes + en taller/banco) para el badge. -->
      <div v-else-if="activeTab === 'repuestos'">
        <div class="vg-action-group vg-subtabs-scroll" role="tablist" aria-label="Vistas de repuestos" style="margin-bottom: 12px;">
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            :class="{ 'vg-btn-tab-active': sparePartsSubTab === 'catalog' }"
            data-testid="subtab-spare-parts-catalog"
            @click="sparePartsSubTab = 'catalog'"
          >
            <VgIcon name="wrench" size="sm" /> Catálogo Maestro
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            :class="{ 'vg-btn-tab-active': sparePartsSubTab === 'workshop' }"
            data-testid="subtab-spare-parts-workshop"
            @click="sparePartsSubTab = 'workshop'"
          >
            <VgIcon name="wrench" size="sm" /> Bandeja de Taller
            <span
              v-if="workshopActiveUnits !== null"
              class="vg-chip"
              data-testid="subtab-spare-parts-workshop-badge"
            >{{ workshopActiveUnits }}</span>
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            :class="{ 'vg-btn-tab-active': sparePartsSubTab === 'guides' }"
            data-testid="subtab-spare-parts-guides"
            @click="sparePartsSubTab = 'guides'"
          >
            <VgIcon name="book-open" size="sm" /> Guías de Diagnóstico
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            data-testid="subtab-spare-parts-van-stock"
            @click="activeTab = 'stock-furgonetas'"
          >
            <VgIcon name="truck" size="sm" /> Stock en Furgonetas
          </button>
        </div>

        <CoordinatorSparePartsTab
          v-if="sparePartsSubTab === 'catalog'"
          @open-analytics="activeTab = 'analitica-repuestos'"
        />
        <CoordinatorWorkshopTrayTab
          v-else-if="sparePartsSubTab === 'workshop'"
          :active="sparePartsSubTab === 'workshop'"
          @summary-changed="workshopActiveUnits = $event"
        />
        <CoordinatorTroubleshootingGuidesTab
          v-else
          data-testid="subtab-guides-panel"
        />
      </div>

      <!-- CONTENIDO PESTAÑA: ANALÍTICA Y PREDICCIÓN DE REPUESTOS (RF-REP-09 / T-SPARE-15, T-SPARE-17) -->
      <CoordinatorSparePartsAnalyticsTab
        v-else-if="activeTab === 'analitica-repuestos'"
        @open-catalog="activeTab = 'repuestos'"
      />

      <!-- CONTENIDO PESTAÑA: PARETO 80/20 DE CAUSAS RAÍZ Y GARANTÍAS (Módulo 25, RF-05, D5) -->
      <CoordinatorRootCauseParetoTab
        v-else-if="activeTab === 'pareto-causas'"
      />

      <!-- CONTENIDO PESTAÑA: STOCK DE LAS FURGONETAS (Módulo 18, RF-03, RF-04.2) -->
      <CoordinatorVanStockTab
        v-else-if="activeTab === 'stock-furgonetas'"
      />

      <!-- CONTENIDO PESTAÑA: REINTEGROS Y LIQUIDACIÓN DIGITAL (RF-REF-03, RF-REF-07, RF-REF-08 / T-REF-18) -->
      <CoordinatorRefundsTab
        v-else-if="activeTab === 'refunds'"
      />

      <!-- CONTENIDO PESTAÑA: GESTIÓN DE AUSENCIAS (Módulo 21, RF-01, RF-02) -->
      <CoordinatorAbsencesTab
        v-else-if="activeTab === 'absences'"
      />

      <!-- CONTENIDO PESTAÑA: MAPA TERRITORIAL DE TRIAJE (RF-MAP-09 / T-MAP-16) -->
      <CoordinatorTerritorialMapTab
        v-else-if="activeTab === 'mapa-territorial'"
        ref="territorialMap"
        :current-user="currentUser"
        @assign-incidents="handleTerritorialAssign"
        @open-preventive="openPreventiveFromMap"
      />

      <!-- CONTENIDO PESTAÑA 4: MÉTRICAS Y AUDITORÍA (RF-01, RF-02, RF-03, RF-05, RF-06) -->
      <CoordinatorMetricsView
        v-else-if="activeTab === 'metrics'"
      />
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- MODAL 1: ASSIGN TECHNICIAN & RECLASSIFY (RF-05)                     -->
      <!-- =================================================================== -->
      <ModalDialog
        v-model="showAssignModal"
        title="Asignar Técnico de Ruta"
        :subtitle="selectedIncident ? ('Ticket #' + selectedIncident.ticket_code + ' · Máquina ' + selectedIncident.machine_code) : ''"
        size="md"
        @close="closeAssignModal"
      >
        <form v-if="selectedIncident" @submit.prevent="submitAssignment">
          <!-- Asignación asistida por zona (Módulo 17, RF-04 / RF-05 / RF-06):
               el bloque sugerido + ranking territorial es un componente compartido
               con la ficha de detalle y el lote del mapa territorial. -->
          <AssignSuggestionPanel
            :suggestions="assignmentSuggestions"
            :is-loading="isLoadingSuggestions"
            :error="suggestionsError"
            :selected-technician-id="assignTechnicianId"
            :busy="isAssigning"
            @select="applySuggestedTechnician"
            @dispatch="assignSuggestedTechnician"
          />

          <!-- Cruce informativo con la furgoneta (Módulo 23, RF-06, D2): la
               insignia dice si el técnico lleva la pieza, pero no modifica ni
               la puntuación ni el escalado sanitario del recomendador. -->
          <section
            v-if="vanStockMatchRows.length > 0"
            data-testid="coord-assign-van-stock-match"
            class="vg-alert vg-alert-info"
            style="margin-bottom: 16px;"
          >
            <div style="font-family: var(--font-body); font-size: var(--font-size-caption); font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--color-info-text);
            ">
              <VgIcon name="package" size="sm" /> Cruce con la furgoneta · informativo
            </div>
            <ul style="list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px;">
              <li
                v-for="row in vanStockMatchRows"
                :key="'van-match-' + row.technicianId"
                :data-testid="'coord-van-stock-match-' + row.technicianId"
                style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px;"
              >
                <span style="font-family: var(--font-body); font-size: var(--font-size-body-sm); color: var(--color-ink);">{{ row.name }}</span>
                <span :class="row.chipClass">{{ row.label }}</span>
              </li>
            </ul>
            <p style="margin: 6px 0 0; font-family: var(--font-body); font-size: var(--font-size-caption); color: var(--color-ink-secondary);">
              El cruce de stock es solo una lectura: no altera la puntuación territorial ni el escalado sanitario (Art. II).
            </p>
          </section>

          <!-- Selector de nivel operativo (RF-05.3, Módulo 36) -->
          <div style="margin-bottom: 16px;">
            <label for="assign-dispatch-level" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Nivel operativo del despacho
            </label>
            <select
              id="assign-dispatch-level"
              v-model="assignDispatchLevel"
              class="vg-select"
              :disabled="isAssigning"
              data-testid="assign-dispatch-level-select"
              @change="onAssignDispatchLevelChange"
            >
              <option value="L2_SAT">Nivel 2 · Técnico SAT</option>
              <option value="L1_RESTOCKER">Nivel 1 · Reponedor de zona</option>
            </select>
          </div>

          <!-- Motivo L1 del despacho manual (H-36-07, QA-AMB-01) -->
          <div
            v-if="assignDispatchLevel === 'L1_RESTOCKER' && assignLevel1IssueTypeOptions.length > 0"
            style="margin-bottom: 16px;"
            data-testid="assign-level1-issue-type-block"
          >
            <label for="assign-level1-issue-type" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Motivo de Nivel 1 <span style="color: var(--color-urgency-critical);">*</span>
            </label>
            <select
              id="assign-level1-issue-type"
              v-model="assignLevel1IssueType"
              class="vg-select"
              :disabled="isAssigning"
              data-testid="assign-level1-issue-type-select"
            >
              <option value="">Selecciona un motivo coherente con la categoría</option>
              <option v-for="issueType in assignLevel1IssueTypeOptions" :key="issueType.value" :value="issueType.value">
                {{ issueType.label }}
              </option>
            </select>
            <p style="margin: 6px 0 0; font-size: 12px; color: var(--color-ink-muted);">
              El motivo queda sellado en el expediente y permite el 1-Tap del reponedor.
            </p>
          </div>

          <!-- Reponedor #1 RECOMENDADO (Módulo 36, RF-02.1.1) -->
          <section
            v-if="assignDispatchLevel === 'L1_RESTOCKER'"
            data-testid="assign-restocker-suggestions"
            style="margin-bottom: 16px;"
          >
            <div v-if="isLoadingRestockers" style="font-size: 12px; color: var(--color-ink-muted);">
              Cargando reponedores de la zona...
            </div>
            <div v-else-if="recommendedRestocker" class="vg-alert vg-alert-info">
              <div style="font-size: 12px; font-weight: 700; text-transform: uppercase;">
                <VgIcon name="star" size="sm" /> #1 RECOMENDADO
              </div>
              <div style="margin-top: 4px; font-size: 14px; font-weight: 700;">
                {{ recommendedRestocker.name }}
                <span style="font-size: 12px; font-weight: 500;">
                  · {{ recommendedRestocker.operator_code }} ·
                  {{ recommendedRestocker.active_l1_incidents_count }} aviso(s) L1
                </span>
              </div>
              <button
                type="button"
                class="vg-btn vg-btn-sm vg-btn-primary"
                data-testid="btn-apply-recommended-restocker"
                @click="applySuggestedRestocker(recommendedRestocker)"
              >
                Despachar al #1 recomendado
              </button>
            </div>
            <p v-else-if="restockersError" style="font-size: 12px; color: var(--color-error-text);" role="alert">
              {{ restockersError }}
            </p>
            <p v-else style="font-size: 12px; color: var(--color-ink-muted);">
              No hay reponedores en turno para la zona de esta sede.
            </p>
            <select
              v-if="restockerSuggestions.length > 0"
              v-model="assignRestockerId"
              class="vg-select"
              style="margin-top: 8px;"
              data-testid="assign-restocker-select"
              :disabled="isAssigning"
            >
              <option v-for="restocker in restockerSuggestions" :key="restocker.user_id" :value="restocker.user_id">
                {{ restocker.name }} ({{ restocker.operator_code }}) · {{ restocker.active_l1_incidents_count }} L1
              </option>
            </select>
          </section>

          <!-- Technician Selector -->
          <div style="margin-bottom: 16px;">
            <label for="assign-tech-select" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Seleccionar Técnico de Campo <span style="color: var(--color-error-text);">*</span>
            </label>
            <select
              v-if="assignDispatchLevel === 'L2_SAT'"
              id="assign-tech-select"
              v-model="assignTechnicianId"
              class="vg-select"
              :required="assignDispatchLevel === 'L2_SAT'"
              :disabled="isAssigning"
              data-testid="assign-technician-select"
              @change="onAssignTechnicianChange"
            >
              <option v-if="isLoadingTechnicians" value="" disabled>Cargando técnicos activos...</option>
              <option v-else-if="technicians.length === 0" value="" disabled>
                {{ techniciansErrorMessage || 'No hay técnicos de ruta activos disponibles.' }}
              </option>
              <option v-for="t in technicians" :key="t.id" :value="t.id">
                {{ t.name }} ({{ t.email }})
              </option>
            </select>
            <p v-if="techniciansErrorMessage && technicians.length > 0" style="margin: 6px 0 0; font-size: 12px; color: var(--color-error-text);" role="alert">
              {{ techniciansErrorMessage }}
            </p>
          </div>

          <!-- Urgency Reclassification (Optional / Audit trail required) -->
          <div style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive, 4px); padding: 14px; margin-bottom: 16px;">
            <label style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Reclasificar nivel de urgencia <span style="font-size: 11px; color: var(--color-ink-muted);">(Opcional)</span>
            </label>
            <div style="display: flex; gap: 8px; margin-bottom: 10px;">
              <select v-model="assignUrgencyOverride" class="vg-select" :disabled="isAssigning">
                <option value="">Mantener urgencia actual ({{ selectedIncident.urgency }})</option>
                <option value="CRITICAL">Cambiar a CRÍTICA</option>
                <option value="HIGH">Cambiar a ALTA</option>
                <option value="MEDIUM">Cambiar a MEDIA</option>
                <option value="LOW">Cambiar a BAJA</option>
              </select>
            </div>

            <!-- Mandatory Justification if override is set (EARS 5.3) -->
            <div v-if="assignUrgencyOverride">
              <label for="assign-urgency-reason" style="display: block; font-size: 12px; font-weight: 600; color: var(--color-error-text); margin-bottom: 4px;">
                Motivo justificado del cambio de urgencia <span style="color: var(--color-error-text);">* (Obligatorio en auditoría)</span>
              </label>
              <textarea
                id="assign-urgency-reason"
                v-model="assignUrgencyReason"
                class="vg-textarea"
                rows="2"
                placeholder="Ej: Máquina vacía de perecederos tras fin de semana, se degrada a MEDIA..."
                required
                :disabled="isAssigning"
              ></textarea>
            </div>
          </div>

          <!-- Justificación del descarte sanitario (Art. V.1, RF-05.2): aparece solo
               cuando el coordinador elige a alguien distinto del recomendado. -->
          <div
            v-if="assignRequiresOverrideJustification"
            data-testid="assign-override-block"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); padding: 12px 14px; margin-bottom: 16px;"
          >
            <label for="assign-override-justification" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-error-text); margin-bottom: 6px;">
              Justificación obligatoria de descarte sanitario (mínimo 20 caracteres) <span style="color: var(--color-error);">*</span>
            </label>
            <textarea
              id="assign-override-justification"
              v-model="assignOverrideJustification"
              class="vg-textarea"
              :class="{'is-invalid': !assignOverrideJustificationValid}"
              rows="3"
              maxlength="500"
              placeholder="Explique por qué se descarta al técnico sugerido para esta avería de frío…"
              :disabled="isAssigning"
              data-testid="assign-override-justification"
            ></textarea>
            <div class="d-flex justify-content-between align-items-start mt-1">
              <small style="font-size: 11px; color: var(--color-error-text);">
                El descarte queda auditado (Art. III.3).
              </small>
              <small class="font-monospace" style="font-size: 11px; color: var(--color-error-text);" data-testid="assign-override-counter">
                {{ assignOverrideJustificationLength }}/20
              </small>
            </div>
            <small
              v-if="assignOverrideJustificationLength > 0 && !assignOverrideJustificationValid"
              style="font-size: 11px; color: var(--color-error-text);"
              data-testid="assign-override-missing"
            >
              Faltan {{ 20 - assignOverrideJustificationLength }} caracteres para poder confirmar.
            </small>
          </div>

          <!-- Error Alert -->
          <div
            v-if="assignError"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px; border-radius: var(--radius-interactive, 4px); font-size: 13px; margin-bottom: 16px;"
            role="alert"
          >
            {{ assignError }}
          </div>

          <!-- Actions -->
          <div style="display: flex; justify-content: flex-end; gap: 10px; border-top: 1px solid var(--color-hairline); padding-top: 16px;">
            <button type="button" class="vg-btn vg-btn-secondary" @click="closeAssignModal" :disabled="isAssigning">
              Cancelar
            </button>
            <button
              type="submit"
              class="vg-btn vg-btn-primary"
              :disabled="isAssigning || (assignDispatchLevel === 'L1_RESTOCKER' ? (!assignRestockerId || !assignLevel1IssueType) : !assignTechnicianId) || !assignOverrideJustificationValid"
              data-testid="assign-submit"
            >
              <span v-if="!isAssigning">{{ assignDispatchLevel === 'L1_RESTOCKER' ? 'Despachar al Reponedor' : 'Confirmar Asignación' }}</span>
              <span v-else>Guardando...</span>
            </button>
          </div>
        </form>
      </ModalDialog>

      <!-- =================================================================== -->
      <!-- MODAL 1B: BULK SITE ASSIGNMENT (reached from the territorial map,  -->
      <!-- RF-MAP-09): one technician + optional audited urgency applied to   -->
      <!-- every pending incident of the chosen site.                         -->
      <!-- =================================================================== -->
      <ModalDialog
        v-model="showBulkAssignModal"
        :title="bulkAssignModalTitle()"
        :subtitle="bulkAssignSubtitle()"
        size="md"
        @close="closeBulkAssignModal"
      >
        <form v-if="bulkAssignSite" @submit.prevent="submitBulkAssignment" data-testid="bulk-assign-form">
          <!-- Pending incidents summary -->
          <div style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive, 4px); padding: 12px 14px; margin-bottom: 16px;">
            <div style="font-size: 12px; font-weight: 700; color: var(--color-slate); text-transform: uppercase; margin-bottom: 8px;">
              Incidencias activas de {{ bulkAssignSite.siteCode }}<span v-if="hasAssignedIncidents()" data-testid="bulk-assign-batch-note">: se cambiará el responsable de las marcadas</span>
            </div>
            <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: var(--color-ink);">
              <li v-for="inc in bulkAssignIncidents" :key="inc.id" style="margin-bottom: 4px;">
                <strong>#{{ inc.ticket_code }}</strong> · {{ inc.machine_code }} · {{ inc.category_label || inc.category }}
                <IncidentBadge :value="inc.urgency" type="urgency" size="sm" />
                <span
                  v-if="incidentOwnerLabel(inc)"
                  data-testid="bulk-assign-row-owner"
                  style="margin-left: 6px; font-size: 11px; font-weight: 600; color: var(--color-ink-muted); border: 1px solid var(--color-hairline); border-radius: 4px; padding: 1px 6px;"
                >{{ incidentOwnerLabel(inc) }}</span>
              </li>
            </ul>
          </div>

          <!-- Asignación asistida aplicada al lote (RF-04.1 / RF-MAP-09):
               sugerencia calculada sobre la incidencia más prioritaria del lote. -->
          <AssignSuggestionPanel
            :suggestions="bulkAssignSuggestions"
            :is-loading="isLoadingBulkSuggestions"
            :error="bulkSuggestionsError"
            :selected-technician-id="bulkAssignTechnicianId"
            :busy="isBulkAssigning"
            :caption="bulkAssignSuggestionCaption"
            @select="applyBulkSuggestedTechnician"
          />

          <!-- El mismo cruce informativo del lote, sin tocar la puntuación (D2). -->
          <section
            v-if="bulkVanStockMatchRows.length > 0"
            data-testid="coord-bulk-van-stock-match"
            class="vg-alert vg-alert-info"
            style="margin-bottom: 16px;"
          >
            <div style="font-family: var(--font-body); font-size: var(--font-size-caption); font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--color-info-text);">
              <VgIcon name="package" size="sm" /> Cruce con la furgoneta · informativo
            </div>
            <ul style="list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px;">
              <li
                v-for="row in bulkVanStockMatchRows"
                :key="'bulk-van-match-' + row.technicianId"
                :data-testid="'coord-bulk-van-stock-match-' + row.technicianId"
                style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px;"
              >
                <span style="font-family: var(--font-body); font-size: var(--font-size-body-sm); color: var(--color-ink);">{{ row.name }}</span>
                <span :class="row.chipClass">{{ row.label }}</span>
              </li>
            </ul>
          </section>

          <!-- Technician Selector -->
          <div style="margin-bottom: 16px;">
            <label for="bulk-assign-tech-select" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Técnico de Campo responsable <span style="color: var(--color-error-text);">*</span>
            </label>
            <select
              id="bulk-assign-tech-select"
              v-model="bulkAssignTechnicianId"
              class="vg-select"
              required
              :disabled="isBulkAssigning"
              data-testid="bulk-assign-tech-select"
              @change="onBulkAssignTechnicianChange"
            >
              <option v-if="isLoadingTechnicians" value="" disabled>Cargando técnicos activos...</option>
              <option v-else-if="technicians.length === 0" value="" disabled>
                {{ techniciansErrorMessage || 'No hay técnicos de ruta activos disponibles.' }}
              </option>
              <option v-for="t in technicians" :key="t.id" :value="t.id">
                {{ t.name }} ({{ t.email }})
              </option>
            </select>
            <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 4px;">
              El mismo técnico quedará como único responsable activo de todas las incidencias listadas (Art. II: un responsable activo por incidencia).<span v-if="hasAssignedIncidents()"> Para las incidencias ya asignadas, el cambio de responsable exige motivo justificado (RF-07.3).</span>
            </div>
          </div>

          <!-- Reassignment Reason (mandatory as soon as the batch carries assigned incidents, RF-07.3) -->
          <div v-if="hasAssignedIncidents()" style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive, 4px); padding: 14px; margin-bottom: 16px;">
            <label for="bulk-assign-reassignment-reason" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Motivo de la reasignación <span style="color: var(--color-error-text);">* (Obligatorio para las incidencias ya asignadas)</span>
            </label>
            <textarea
              id="bulk-assign-reassignment-reason"
              v-model="bulkAssignReassignmentReason"
              class="vg-textarea"
              rows="2"
              placeholder="Ej: Consolidación de la sede en un único técnico para resolver las averías en una sola visita..."
              required
              :disabled="isBulkAssigning"
              data-testid="bulk-assign-reassignment-reason"
            ></textarea>
            <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 4px;">
              El cambio de responsable exige al menos 10 caracteres reales y queda registrado en el historial inmutable de cada incidencia (RF-07.3).
            </div>
          </div>

          <!-- Justificación del descarte sanitario aplicado al lote (Art. V.1, RF-05.2) -->
          <div
            v-if="bulkRequiresOverrideJustification"
            data-testid="bulk-assign-override-block"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); padding: 12px 14px; margin-bottom: 16px;"
          >
            <label for="bulk-assign-override-justification" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-error-text); margin-bottom: 6px;">
              Justificación obligatoria de descarte sanitario (mínimo 20 caracteres) <span style="color: var(--color-error);">*</span>
            </label>
            <textarea
              id="bulk-assign-override-justification"
              v-model="bulkAssignOverrideJustification"
              class="vg-textarea"
              rows="2"
              placeholder="Ej: El titular de zona está próximo y ya conocía esta sede..."
              required
              :disabled="isBulkAssigning"
              data-testid="bulk-assign-override-justification"
            ></textarea>
          </div>

          <!-- Urgency Reclassification (Optional / Audit trail required) -->
          <div style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive, 4px); padding: 14px; margin-bottom: 16px;">
            <label for="bulk-assign-urgency" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 6px;">
              Reclasificar urgencia del lote <span style="font-size: 11px; color: var(--color-ink-muted);">(Opcional, afecta a todas)</span>
            </label>
            <select id="bulk-assign-urgency" v-model="bulkAssignUrgencyOverride" class="vg-select" :disabled="isBulkAssigning" data-testid="bulk-assign-urgency">
              <option value="">Mantener la urgencia actual de cada incidencia</option>
              <option value="CRITICAL">Cambiar todo a CRÍTICA</option>
              <option value="HIGH">Cambiar todo a ALTA</option>
              <option value="MEDIUM">Cambiar todo a MEDIA</option>
              <option value="LOW">Cambiar todo a BAJA</option>
            </select>

            <!-- Mandatory Justification if override is set (EARS 5.3) -->
            <div v-if="bulkAssignUrgencyOverride" style="margin-top: 10px;">
              <label for="bulk-assign-urgency-reason" style="display: block; font-size: 12px; font-weight: 600; color: var(--color-error-text); margin-bottom: 4px;">
                Motivo justificado del cambio <span style="color: var(--color-error-text);">* (Obligatorio en auditoría)</span>
              </label>
              <textarea
                id="bulk-assign-urgency-reason"
                v-model="bulkAssignUrgencyReason"
                class="vg-textarea"
                rows="2"
                placeholder="Ej: Corte de refrigeración general de la sede, todas las máquinas de frío se degradan a CRÍTICA..."
                required
                :disabled="isBulkAssigning"
              ></textarea>
            </div>
          </div>

          <!-- Error Alert -->
          <div
            v-if="bulkAssignError"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px; border-radius: var(--radius-interactive, 4px); font-size: 13px; margin-bottom: 16px;"
            role="alert"
            data-testid="bulk-assign-error"
          >
            {{ bulkAssignError }}
          </div>

          <!-- Actions -->
          <div style="display: flex; justify-content: flex-end; gap: 10px; border-top: 1px solid var(--color-hairline); padding-top: 16px;">
            <button type="button" class="vg-btn vg-btn-secondary" @click="closeBulkAssignModal" :disabled="isBulkAssigning">
              Cancelar
            </button>
            <button type="submit" class="vg-btn vg-btn-primary" :disabled="isBulkAssigning || !bulkAssignTechnicianId || bulkAssignIncidents.length === 0" data-testid="bulk-assign-submit">
              <span v-if="!isBulkAssigning">{{ bulkAssignSubmitLabel() }}</span>
              <span v-else>Guardando...</span>
            </button>
          </div>
        </form>
      </ModalDialog>

      <!-- =================================================================== -->
      <!-- MODAL 2: CANCEL / DISCARD INCIDENT (RF-06)                         -->
      <!-- =================================================================== -->
      <ModalDialog
        v-model="showCancelModal"
        title="Descartar Incidencia"
        :subtitle="selectedIncident ? ('Ticket #' + selectedIncident.ticket_code + ' · Máquina ' + selectedIncident.machine_code) : ''"
        size="md"
        @close="closeCancelModal"
      >
        <form v-if="selectedIncident" @submit.prevent="submitCancellation">
          <p style="font-size: 13px; color: var(--color-slate); margin-bottom: 14px; line-height: 1.4;">
            Conforme a la Constitución (Art. III) y la norma RF-06, la incidencia pasará a estado <strong>CANCELADA</strong> conservando íntegro su historial en base de datos (borrado lógico).
          </p>

          <div style="margin-bottom: 16px;">
            <label for="cancel-reason-input" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 4px;">
              Motivo obligatorio del descarte <span style="color: var(--color-error-text);">*</span>
            </label>
            <textarea
              id="cancel-reason-input"
              v-model="cancelReason"
              class="vg-textarea"
              rows="3"
              placeholder="Ej: Falsa alarma reportada por error del informador / Máquina ya desenchufada por traslado..."
              required
              :disabled="isCancelling"
            ></textarea>
          </div>

          <!-- Error Alert -->
          <div
            v-if="cancelError"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px; border-radius: var(--radius-interactive, 4px); font-size: 13px; margin-bottom: 16px;"
            role="alert"
          >
            {{ cancelError }}
          </div>

          <!-- Actions -->
          <div style="display: flex; justify-content: flex-end; gap: 10px; border-top: 1px solid var(--color-hairline); padding-top: 16px;">
            <button type="button" class="vg-btn vg-btn-secondary" @click="closeCancelModal" :disabled="isCancelling">
              Volver
            </button>
            <button
              type="submit"
              class="vg-btn vg-btn-danger"
              :disabled="isCancelling || !cancelReason.trim()"
            >
              <span v-if="!isCancelling">Confirmar Descarte (Soft Delete)</span>
              <span v-else>Descartando...</span>
            </button>
          </div>
        </form>
      </ModalDialog>

      <!-- =================================================================== -->
      <!-- MODAL 2.b: SUPERVISED CANCELLATION BY SITE INACTIVITY (Módulo 11)   -->
      <!-- RF-04.3 a RF-04.5 / Art. V.1: holds the machine out of service       -->
      <!-- instead of painting it green, and detaches the linked refund so the  -->
      <!-- consumer still gets paid.                                           -->
      <!-- =================================================================== -->
      <ModalDialog
        v-model="showInactivityModal"
        title="Cancelar por inactividad de sede"
        :subtitle="inactivityIncident ? ('Ticket #' + inactivityIncident.ticket_code + ' · Máquina ' + inactivityIncident.machine_code) : ''"
        size="md"
        @close="closeInactivityModal"
      >
        <form v-if="inactivityIncident" @submit.prevent="submitInactivityCancellation" data-testid="inactivity-form">
          <p style="font-size: 13px; color: var(--color-slate); margin-bottom: 14px; line-height: 1.4;">
            Protocolo de cierre formal tras <strong>más de 72 horas hábiles</strong> de espera de cliente (RF-04.3): el expediente pasa a <strong>CANCELADA</strong>, la máquina queda <strong>bloqueada por falta de acceso</strong> (nunca vuelve sola a «Operativa», Art. V.1) y el reintegro vinculado se desvincula de la avería para su liquidación central (RF-04.5).
          </p>

          <div style="margin-bottom: 16px;">
            <label for="inactivity-reason-input" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-slate); margin-bottom: 4px;">
              Motivo justificado de la cancelación <span style="color: var(--color-error-text);">*</span>
            </label>
            <textarea
              id="inactivity-reason-input"
              v-model="inactivityReason"
              class="vg-textarea"
              data-testid="inactivity-reason"
              rows="3"
              placeholder="Ej: Tres semanas con la sede cerrada; sin respuesta a los avisos ni acceso facilitado para reparar el fallo..."
              :disabled="isCancellingInactivity"
            ></textarea>
            <span
              data-testid="inactivity-counter"
              :style="{ fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: '12px', fontWeight: '600', color: isInactivityReasonValid ? 'var(--color-success-text)' : 'var(--color-ink-muted)' }"
            >
              {{ inactivityReasonLength }} / 20 caracteres
            </span>
          </div>

          <!-- Error Alert -->
          <div
            v-if="inactivityError"
            data-testid="inactivity-error"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error); color: var(--color-error-text); padding: 10px; border-radius: var(--radius-interactive, 4px); font-size: 13px; margin-bottom: 16px;"
            role="alert"
          >
            {{ inactivityError }}
          </div>

          <!-- Actions -->
          <div style="display: flex; justify-content: flex-end; gap: 10px; border-top: 1px solid var(--color-hairline); padding-top: 16px;">
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="inactivity-dismiss"
              @click="closeInactivityModal"
              :disabled="isCancellingInactivity"
            >
              Volver
            </button>
            <button
              type="submit"
              class="vg-btn vg-btn-danger"
              data-testid="inactivity-confirm"
              :disabled="isCancellingInactivity || !isInactivityReasonValid"
            >
              <span v-if="!isCancellingInactivity">Confirmar Cancelación por Inactividad</span>
              <span v-else>Cancelando...</span>
            </button>
          </div>
        </form>
      </ModalDialog>

      <!-- =================================================================== -->
      <!-- MODAL 3: QR LABEL PREVIEW & PRINT (RF-01, RF-02 / T-QR-14)          -->
      <!-- =================================================================== -->
      <QrLabelModal
        v-model="showQrLabelModal"
        :machine="selectedQrMachine"
        :machine-id="selectedQrMachine?.id"
        @close="closeQrLabelModal"
      />

      <!-- =================================================================== -->
      <!-- MODAL 4: PREVENTIVE SETTINGS & SEASONAL PAUSE (RF-PREV-01 / T-PREV-19) -->
      <!-- =================================================================== -->
      <CoordinatorPreventiveSettingsModal
        v-model="showPreventiveSettingsModal"
        @settings-updated="loadIncidents(true)"
        @pause-updated="loadIncidents(true)"
      />

      <!-- =================================================================== -->
      <!-- MODAL 4b: CENTRO DE NOTIFICACIONES (Módulo 14, RF-06.3 a RF-06.5)   -->
      <!-- =================================================================== -->
      <CoordinatorNotificationCenterModal
        v-model="showNotificationModal"
        @outbox-updated="handleNotificationOutboxUpdated"
      />

      <!-- =================================================================== -->
      <!-- MODAL 5: INTEGRAL INCIDENT DETAIL (RF-01, RF-07, RF-08 / T-IDM-15)  -->
      <!-- =================================================================== -->
      <CoordinatorIncidentDetailModal
        ref="detailModalRef"
        :is-open="showDetailModal"
        :incident-id="detailIncidentId"
        :comment-thread-open="showCommentsModal"
        @close="closeDetailModal"
        @incident-updated="handleIncidentUpdated"
        @open-comments="onDetailOpenComments"
      />

      <!-- =================================================================== -->
      <!-- MODAL 6: HILO DE CONVERSACIÓN (RF-01.1, RF-02.3 / T-COM-16)          -->
      <!-- Se monta DESPUÉS de la ficha de detalle para que su capa quede por    -->
      <!-- encima cuando el disparador parte del propio detalle.                 -->
      <!-- =================================================================== -->
      <IncidentCommentThreadModal
        :is-open="showCommentsModal"
        :incident-id="selectedCommentIncident?.id ?? selectedCommentIncident?.ticket_code ?? null"
        :ticket-code="selectedCommentIncident?.ticket_code ?? null"
        role="COORDINATOR"
        @close="closeCommentsModal"
        @comment-added="onCommentAdded"
      />
    </div>
  `
};

export default CoordinatorDashboardView;
