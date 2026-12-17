/**
 * VendGuard - LocationServiceHistoryTab (LocationServiceHistoryTab.js)
 *
 * Pestaña «Histórico y Albaranes» del Portal de Sede (Módulo 43: RF-01,
 * RF-02, RF-04.2, RF-05, RF-06.2, D5, Q2, Q3, Q5, Q6, QA-1, QA-3, QA-4,
 * Art. II, Art. V.4, docs/design.md).
 *
 * Qué resuelve:
 * 1. Un único selector de mes `YYYY-MM` que gobierna el resumen y el listado.
 * 2. Cinco KPI del mes, con guion cuando no hay denominador y sin inventar 0 %.
 * 3. El banner sanitario del Art. II cuando el mes acumula algún incumplimiento
 *    de cadena de frío.
 * 4. El conmutador «Incluir todos los meses»: cambia solo la tabla a
 *    `month=all`; el resumen del mes elegido sigue visible arriba (Q5).
 * 5. Filtros de máquina (con «(Baja)»), estado, dictamen SLA y búsqueda.
 * 6. Una guarda de secuencia que descarta respuestas viejas (QA-4).
 * 7. El albarán A4 del expediente (`audience="site"`) y el informe mensual A4.
 *
 * La pestaña no calcula SLA ni decide qué campos son públicos: pinta lo que el
 * servidor ya proyectó por lista blanca. No muestra costes, piezas internas,
 * causa raíz, custodia, zonas ni PII (Art. V.4).
 *
 * Dogma Vanilla: Vue 3 Options API vía ES Modules nativos, sin dependencias.
 * Dualismo Lingüístico: código en inglés, interfaz y mensajes en castellano.
 */

import { api } from '../api.js';
import { formatDateTime as formatDateTimeShared } from '../utils/DateTimeFormat.js';
import { ServiceSheetModal } from './ServiceSheetModal.js';
import { SiteMonthlySlaReportModal } from './SiteMonthlySlaReportModal.js';
import { VgIcon } from './VgIcon.js';

const PER_PAGE = 20;

const STATUS_LABELS = Object.freeze({
  RESOLVED: 'Resuelta',
  CLOSED: 'Cerrada',
  CANCELLED: 'Cancelada'
});

const SLA_LABELS = Object.freeze({
  COMPLIANT: 'Cumplido',
  BREACHED: 'Incumplido',
  NOT_APPLICABLE: 'No aplica'
});

const MONTH_NAMES = Object.freeze([
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
]);

/** Mes actual en `Europe/Madrid`, sin depender del huso del navegador. */
function currentMonth() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit'
  }).format(new Date()).slice(0, 7);
}

/** Etiqueta legible de `YYYY-MM` sin cruzar husos horarios. */
function monthLabel(month) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!match) {
    return String(month || '');
  }
  const index = Number(match[2]) - 1;
  return `${MONTH_NAMES[index] || match[2]} de ${match[1]}`;
}

export const LocationServiceHistoryTab = {
  name: 'LocationServiceHistoryTab',
  components: {
    VgIcon,
    ServiceSheetModal,
    SiteMonthlySlaReportModal
  },
  data() {
    const month = currentMonth();
    return {
      filters: {
        month,
        machine_id: '',
        status: '',
        sla_outcome: '',
        q: '',
        page: 1,
        per_page: PER_PAGE
      },
      includeAllMonths: false,
      loading: false,
      error: '',
      items: [],
      total: 0,
      totalPages: 0,
      summary: {},
      availableMachines: [],
      availableMonths: [],
      requestSequence: 0,
      showReportModal: false,
      report: null,
      reportLoading: false,
      reportError: '',
      showSheetModal: false,
      selectedSheetIncidentId: null,
      statusOptions: Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
      slaOptions: Object.entries(SLA_LABELS).map(([value, label]) => ({ value, label }))
    };
  },
  computed: {
    /** Total de páginas que declara el servidor. */
    pageCount() {
      return Math.max(0, Number(this.totalPages) || 0);
    },
    /** Máquinas del filtro, con la baja lógica rotulada. */
    machineOptions() {
      return (this.availableMachines || []).map((machine) => {
        // El backend publica `is_active` en `available_filters.machines`; se
        // acepta `machine_is_active` para no romper una proyección antigua.
        const isActive = machine.is_active ?? machine.machine_is_active;
        return {
          value: Number(machine.id),
          label: `${machine.code || 'Máquina'} · ${machine.model || 'Modelo estándar'}${isActive === false ? ' (Baja)' : ''}`
        };
      });
    },
    /** Meses del selector: el actual y los que ya tienen actividad. */
    monthOptions() {
      // `available_months` llega como `[{ value, label }]`; se acepta también
      // una lista de cadenas para no romper una respuesta antigua.
      const serverMonths = (this.availableMonths || [])
        .map((entry) => (typeof entry === 'string' ? entry : entry?.value))
        .filter((value) => typeof value === 'string' && /^\d{4}-\d{2}$/.test(value));
      const values = new Set([this.filters.month, ...serverMonths]);
      return Array.from(values)
        .filter((value) => /^\d{4}-\d{2}$/.test(String(value)))
        .sort()
        .reverse()
        .map((value) => ({ value, label: monthLabel(value) }));
    },
    /** El Art. II manda: un solo incumplimiento térmico enciende el aviso. */
    hasColdChainAlert() {
      return this.summary?.has_cold_chain_alert === true;
    },
    /** Cinco KPI del mes, en el orden del contrato visual. */
    summaryCards() {
      const summary = this.summary || {};
      return [
        {
          key: 'resolved',
          label: 'Actuaciones',
          value: this.formatInteger(summary.resolved_total),
          hint: `${this.formatInteger(summary.cancelled_total)} canceladas · No computan`
        },
        {
          key: 'sla',
          label: 'Cumplimiento SLA',
          value: this.formatPercent(summary.sla_compliance_pct),
          hint: `${this.formatInteger(summary.sla_breached_count)} incumplidas`
        },
        {
          key: 'mttr',
          label: 'MTTR neto',
          value: this.formatDuration(summary.avg_net_mttr_seconds),
          hint: 'Tiempo medio de resolución'
        },
        {
          key: 'cold',
          label: 'Cadena de frío',
          value: this.formatPercent(summary.cold_chain_compliance_pct),
          hint: `${this.formatInteger(summary.cold_chain_breached_count)} de ${this.formatInteger(summary.cold_chain_total)} con incumplimiento`
        },
        {
          key: 'sheets',
          label: 'Albaranes',
          value: this.formatInteger(summary.signed_sheets_count),
          hint: `${this.formatInteger(summary.attested_absence_sheets_count)} ausencias declaradas`
        }
      ];
    }
  },
  mounted() {
    this.loadHistory();
  },
  methods: {
    /**
     * Carga listado y resumen del mes seleccionado.
     *
     * La secuencia descarta la respuesta que llegue tarde: un cambio rápido de
     * mes o de página no puede pintar datos de una petición anterior (QA-4).
     */
    async loadHistory(withSummary = true) {
      const sequence = ++this.requestSequence;
      this.loading = true;
      this.error = '';

      try {
        const data = await api.site.getServiceHistory(this.historyParams());
        if (sequence !== this.requestSequence) {
          return;
        }
        const payload = data?.data || data || {};
        this.items = Array.isArray(payload.items) ? payload.items : [];
        this.total = Number(payload.pagination?.total) || 0;
        this.totalPages = Number(payload.pagination?.total_pages) || 0;
        this.availableMachines = payload.available_filters?.machines || [];
        this.availableMonths = payload.available_filters?.available_months || [];

        if (withSummary === true) {
          const summaryResponse = await api.site.getMonthlySlaSummary(this.filters.month);
          if (sequence !== this.requestSequence) {
            return;
          }
          const summaryPayload = summaryResponse?.data || summaryResponse || {};
          this.summary = summaryPayload.summary || {};
        }
      } catch (err) {
        if (sequence !== this.requestSequence) {
          return;
        }
        this.error = err?.message || 'No se pudo cargar el histórico de la sede.';
        this.items = [];
        this.total = 0;
        this.totalPages = 0;
      } finally {
        if (sequence === this.requestSequence) {
          this.loading = false;
        }
      }
    },

    /** Parámetros REST sin campos vacíos y con `month=all` cuando toca. */
    historyParams() {
      const params = {
        month: this.includeAllMonths ? 'all' : this.filters.month,
        page: this.filters.page,
        per_page: this.filters.per_page
      };
      if (this.filters.machine_id !== '' && this.filters.machine_id !== null) {
        params.machine_id = this.filters.machine_id;
      }
      if (this.filters.status) {
        params.status = this.filters.status;
      }
      if (this.filters.sla_outcome) {
        params.sla_outcome = this.filters.sla_outcome;
      }
      const query = String(this.filters.q || '').trim();
      if (query !== '') {
        params.q = query;
      }
      return params;
    },

    /** Aplica los filtros elegidos y vuelve a la primera página. */
    applyFilters() {
      this.filters.page = 1;
      return this.loadHistory();
    },

    /** Limpia los filtros sin perder el mes elegido. */
    resetFilters() {
      this.filters.machine_id = '';
      this.filters.status = '';
      this.filters.sla_outcome = '';
      this.filters.q = '';
      this.filters.page = 1;
      this.includeAllMonths = false;
      return this.loadHistory();
    },

    /**
     * Conmutador «Incluir todos los meses». Solo cambia la tabla; el resumen
     * sigue siendo el del mes elegido, de modo que la lectura sanitaria no se
     * diluye al ampliar la ventana (Q5).
     */
    setIncludeAllMonths(value) {
      this.includeAllMonths = Boolean(value);
      this.filters.page = 1;
      return this.loadHistory();
    },

    async nextPage() {
      if (this.filters.page >= this.pageCount) {
        return;
      }
      this.filters.page += 1;
      await this.loadHistory(false);
    },

    async previousPage() {
      if (this.filters.page <= 1) {
        return;
      }
      this.filters.page -= 1;
      await this.loadHistory(false);
    },

    /** Abre el albarán solo cuando el contrato lo permite (`can_open_service_sheet`). */
    openServiceSheet(row) {
      if (!row?.can_open_service_sheet) {
        return;
      }
      this.selectedSheetIncidentId = Number(row.incident_id) || null;
      this.showSheetModal = true;
    },

    /** Pide el informe A4 del mes y abre su modal. */
    async openReport() {
      this.reportLoading = true;
      this.reportError = '';
      try {
        const response = await api.site.getMonthlySlaReport(this.filters.month);
        this.report = response?.data || response || null;
        this.showReportModal = true;
      } catch (err) {
        this.reportError = err?.message || 'No se pudo cargar el informe mensual de SLA.';
      } finally {
        this.reportLoading = false;
      }
    },

    statusLabel(row) {
      return row?.status_label || STATUS_LABELS[row?.status] || row?.status || '—';
    },

    dispatchLabel(row) {
      return row?.is_level1_restocker ? 'Reposición L1' : 'SAT L2';
    },

    cancellationNotice(row) {
      return row?.cancellation_notice || '';
    },

    slaLabel(outcome) {
      return SLA_LABELS[outcome] || 'No aplica';
    },

    formatInteger(value) {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? new Intl.NumberFormat('es-ES').format(parsed) : '—';
    },

    formatPercent(value) {
      const parsed = Number(value);
      if (value === null || value === undefined || !Number.isFinite(parsed)) {
        return '—';
      }
      return `${parsed.toFixed(2).replace('.', ',')} %`;
    },

    /** Duración legible; null no se convierte en cero. */
    formatDuration(seconds) {
      if (seconds === null || seconds === undefined) {
        return '—';
      }
      const total = Math.max(0, Math.round(Number(seconds)));
      if (!Number.isFinite(total)) {
        return '—';
      }
      const hours = Math.floor(total / 3600);
      const minutes = Math.round((total % 3600) / 60);
      if (hours > 0 && minutes > 0) {
        return `${hours} h ${minutes} min`;
      }
      if (hours > 0) {
        return `${hours} h`;
      }
      return `${minutes} min`;
    },

    /** Fecha legible; la utilidad compartida normaliza el offset corto de PostgreSQL. */
    formatDateTime(value) {
      return formatDateTimeShared(value);
    }
  },
  template: `
    <section class="vg-sla-history" data-testid="location-service-history-tab">
      <div class="vg-sla-history__header vg-subtab-header">
        <div>
          <h3 class="vg-sla-history__title vg-subtab-title">
            <VgIcon name="clock" size="md" />
            <span>Histórico de actuaciones y SLA</span>
          </h3>
          <p class="vg-sla-history__hint vg-subtab-subtitle">Lectura mensual del servicio técnico en esta sede. Sin costes ni datos internos.</p>
        </div>
        <div class="vg-sla-history__actions vg-subtab-actions">
          <label class="vg-sla-history__field">
            <span>Mes</span>
            <select
              v-model="filters.month"
              class="vg-sla-history__control"
              data-testid="history-month-select"
              @change="applyFilters"
            >
              <option v-for="option in monthOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </label>
          <button
            type="button"
            class="vg-btn vg-btn-primary"
            data-testid="btn-monthly-sla-report"
            :disabled="reportLoading"
            @click="openReport"
          >
            <VgIcon name="printer" size="sm" />
            <span>Informe Mensual SLA (A4)</span>
          </button>
        </div>
      </div>

      <div v-if="error" class="vg-sla-history__alert vg-sla-history__alert--error" role="alert" data-testid="history-error">
        <span style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="alert-triangle" size="sm" /> {{ error }}</span>
        <button type="button" class="vg-btn vg-btn-secondary" @click="loadHistory()">
          <VgIcon name="refresh-cw" size="sm" />
          <span>Reintentar</span>
        </button>
      </div>
      <div v-if="reportError" class="vg-sla-history__alert vg-sla-history__alert--error" role="alert" data-testid="history-report-error">
        {{ reportError }}
      </div>

      <div v-if="hasColdChainAlert" class="vg-sla-history__alert vg-sla-history__alert--sanitary" role="alert" data-testid="history-cold-chain-banner">
        <strong style="display: inline-flex; align-items: center; gap: 6px;">
          <VgIcon name="thermometer" size="sm" />
          <span>Alerta sanitaria Art. II</span>
        </strong>
        <span>Hay {{ formatInteger(summary.cold_chain_breached_count) }} actuación(es) de cadena de frío fuera del techo de 240 min. Prioridad sanitaria.</span>
      </div>

      <div class="vg-sla-history__kpis" data-testid="history-kpi-cards">
        <article v-for="card in summaryCards" :key="card.key" class="vg-sla-history__kpi" :data-testid="'history-kpi-' + card.key">
          <span class="vg-sla-history__kpi-label">{{ card.label }}</span>
          <strong class="vg-sla-history__kpi-value vg-num">{{ card.value }}</strong>
          <span class="vg-sla-history__kpi-hint">{{ card.hint }}</span>
        </article>
      </div>

      <div class="vg-sla-history__filters">
        <label class="vg-sla-history__field">
          <span>Máquina</span>
          <select v-model="filters.machine_id" class="vg-sla-history__control" data-testid="history-filter-machine">
            <option value="">Todas</option>
            <option v-for="machine in machineOptions" :key="machine.value" :value="machine.value">{{ machine.label }}</option>
          </select>
        </label>
        <label class="vg-sla-history__field">
          <span>Estado</span>
          <select v-model="filters.status" class="vg-sla-history__control" data-testid="history-filter-status">
            <option value="">Todos</option>
            <option v-for="option in statusOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </label>
        <label class="vg-sla-history__field">
          <span>Dictamen SLA</span>
          <select v-model="filters.sla_outcome" class="vg-sla-history__control" data-testid="history-filter-sla">
            <option value="">Todos</option>
            <option v-for="option in slaOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </label>
        <label class="vg-sla-history__field vg-sla-history__field--grow">
          <span>Buscar</span>
          <input v-model="filters.q" type="search" class="vg-sla-history__control" data-testid="history-filter-q" placeholder="Ticket, máquina o diagnóstico" @keyup.enter="applyFilters" />
        </label>
        <button type="button" class="vg-btn vg-btn-primary" data-testid="history-apply-filters" @click="applyFilters">Aplicar</button>
        <button type="button" class="vg-btn vg-btn-secondary" data-testid="history-reset-filters" @click="resetFilters">Limpiar</button>
      </div>

      <label class="vg-sla-history__toggle">
        <input
          type="checkbox"
          :checked="includeAllMonths"
          data-testid="history-all-months"
          @change="setIncludeAllMonths($event.target.checked)"
        />
        <span>Incluir todos los meses</span>
      </label>

      <div v-if="loading" class="vg-empty-state vg-sla-history__empty" role="status" data-testid="history-loading">
        <div class="vg-empty-state__icon">
          <VgIcon name="refresh-cw" size="md" />
        </div>
        <p class="vg-empty-state__desc">Cargando histórico…</p>
      </div>
      <div v-else-if="items.length === 0" class="vg-empty-state vg-sla-history__empty" data-testid="history-empty">
        <div class="vg-empty-state__icon">
          <VgIcon name="clipboard" size="md" />
        </div>
        <p class="vg-empty-state__title">Sin actuaciones</p>
        <p class="vg-empty-state__desc">No hay actuaciones con los filtros elegidos.</p>
      </div>

      <div v-else class="vg-sla-history__table-wrap vg-table-wrap">
        <table class="vg-sla-history__table vg-table" data-testid="history-table">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Máquina</th>
              <th>Estado</th>
              <th>SLA</th>
              <th>Actividad</th>
              <th>Albarán</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in items" :key="row.incident_id">
              <td>
                <strong>{{ row.ticket_code }}</strong>
                <span class="vg-sla-history__sub">{{ dispatchLabel(row) }}</span>
              </td>
              <td>
                {{ row.machine_code }}
                <span v-if="row.machine_is_active === false" class="vg-sla-history__badge vg-sla-history__badge--muted">Baja</span>
              </td>
              <td>
                <span class="vg-sla-history__badge" :class="row.status === 'CANCELLED' ? 'vg-sla-history__badge--muted' : 'vg-sla-history__badge--info'">
                  {{ statusLabel(row) }}
                </span>
                <span v-if="row.is_level1_restocker" class="vg-sla-history__badge vg-sla-history__badge--muted">Reposición L1</span>
                <span v-if="cancellationNotice(row)" class="vg-sla-history__sub">{{ cancellationNotice(row) }}</span>
              </td>
              <td>
                <span class="vg-sla-history__badge" :class="row.sla_outcome === 'BREACHED' ? 'vg-sla-history__badge--danger' : 'vg-sla-history__badge--ok'">
                  {{ slaLabel(row.sla_outcome) }}
                </span>
                <span v-if="row.effective_sla_target_minutes" class="vg-sla-history__sub">Techo: {{ row.effective_sla_target_minutes }} min</span>
                <span v-if="row.is_cold_chain_risk" class="vg-sla-history__badge vg-sla-history__badge--danger">Frío</span>
              </td>
              <td>{{ formatDateTime(row.effective_activity_at) }}</td>
              <td>
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary"
                  data-testid="btn-service-sheet"
                  :disabled="!row.can_open_service_sheet"
                  @click="openServiceSheet(row)"
                >
                  <VgIcon name="file-text" size="sm" />
                  <span>Albarán A4</span>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="pageCount > 1" class="vg-sla-history__pagination" data-testid="history-pagination">
        <button type="button" class="vg-btn vg-btn-secondary" data-testid="history-prev-page" :disabled="filters.page <= 1" @click="previousPage">Anterior</button>
        <span>Página {{ filters.page }} de {{ pageCount }} · {{ formatInteger(total) }} actuaciones</span>
        <button type="button" class="vg-btn vg-btn-secondary" data-testid="history-next-page" :disabled="filters.page >= pageCount" @click="nextPage">Siguiente</button>
      </div>

      <ServiceSheetModal
        v-model="showSheetModal"
        :incident-id="selectedSheetIncidentId"
        audience="site"
      />
      <SiteMonthlySlaReportModal v-model="showReportModal" :report="report" />
    </section>
  `
};

export default LocationServiceHistoryTab;
