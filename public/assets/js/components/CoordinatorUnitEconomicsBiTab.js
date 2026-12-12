/**
 * VendGuard - CoordinatorUnitEconomicsBiTab (CoordinatorUnitEconomicsBiTab.js)
 *
 * Sub-pestaña «💹 Rentabilidad y Explotación» del Cuadro de Mando (Módulo 42:
 * RF-05, RF-06.2, D4, D5, RNF-04, QA-1, QA-2, QA-4, QA-6, `docs/design.md`).
 *
 * La pestaña presenta el informe que ya calcula el motor BI del servidor: no
 * reimplementa la cuenta de explotación ni el semáforo. Aquí solo se filtran
 * fechas, zona, sede, tipología y estado, se pintan los tres avisos
 * territoriales, las tarjetas KPI, el desglose informativo de fugas, los dos
 * gráficos y las cuatro agrupaciones, y se ofrece la descarga CSV auditada.
 *
 * Reglas visuales:
 *   - Cero literales cromáticos: Chart.js resuelve cada trazo leyendo los
 *     tokens CSS computados (`getComputedStyle`).
 *   - Sin `window.Chart` el componente degrada a un aviso: las tarjetas y las
 *     tablas siguen disponibles (D5).
 *   - Filtros en cascada: cambiar de zona limpia la sede que ya no pertenece a
 *     la nueva demarcación antes de recargar el informe. Esa recarga automática
 *     ya deja los filtros aplicados: «Aplicar filtros» no repite la misma firma.
 *   - El Gráfico 1 no fuerza el eje a cero: `Coste Técnico Neto` y `Margen`
 *     admiten valores negativos (Q1, QA-6). El Gráfico 2 excluye `NO_AUDIT`
 *     porque el motor ya entrega solo máquinas con arqueo cerrado (QA-4).
 *
 * Dogma Vanilla: Vue 3 Options API vía ES Modules nativos, sin dependencias.
 * Dualismo Lingüístico: código en inglés, interfaz y mensajes en castellano.
 */

import { api } from '../api.js';

const EMPTY_FILTERS = () => ({
  from: '',
  to: '',
  zone_id: '',
  location_id: '',
  machine_type: '',
  profitability_status: ''
});

const EMPTY_REPORT = () => ({
  filters: {},
  available_filters: {
    zones: [],
    locations: [],
    machine_types: [],
    profitability_statuses: []
  },
  summary: {},
  charts: {
    pnl_decomposition: { labels: [], keys: [], values: [] },
    top_machines: { worst: [], best: [] }
  },
  by_machine: [],
  by_model: [],
  by_location: [],
  by_zone: []
});

const TOP_EMPTY_MESSAGE = 'Sin máquinas con arqueo cerrado en el filtro activo';

/** Techo del contrato REST para el rango civil inclusivo. */
const MAX_INCLUSIVE_DAYS = 366;

const MACHINE_TYPE_LABELS = Object.freeze({
  HOT_DRINKS: 'Bebidas calientes',
  COLD_DRINKS: 'Bebidas frías',
  SNACKS: 'Snacks',
  PERISHABLE_FOOD: 'Comida perecedera',
  COMBO: 'Combinada'
});

const STATUS_LABELS = Object.freeze({
  NO_AUDIT: 'Sin arqueo',
  DEFICIT_VAMPIRE: 'Vampiro (déficit)',
  WATCHLIST: 'Vigilancia',
  PROFITABLE: 'Rentable'
});

function todayInMadrid() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
}

/** Desplaza una fecha ISO en días naturales sin cruzar husos horarios. */
function shiftIsoDate(isoDate, days) {
  const noonUtc = new Date(`${isoDate}T12:00:00Z`);
  noonUtc.setUTCDate(noonUtc.getUTCDate() + days);
  return noonUtc.toISOString().slice(0, 10);
}

/**
 * Días naturales inclusivos entre dos fechas ISO, o `null` si alguna no es una
 * fecha civil real. Se ancla a medianoche UTC para no contar horas de más en
 * los cambios de hora de Madrid.
 */
function inclusiveCivilDays(from, to) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(from) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(to)) {
    return null;
  }

  const fromDate = new Date(`${from}T00:00:00Z`);
  const toDate = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
    return null;
  }

  if (fromDate.toISOString().slice(0, 10) !== from || toDate.toISOString().slice(0, 10) !== to) {
    return null;
  }

  return Math.round((toDate.getTime() - fromDate.getTime()) / 86400000) + 1;
}

/** Ventana por defecto del contrato: últimos 30 días naturales en Madrid. */
function defaultDateRange() {
  const to = todayInMadrid();
  return { from: shiftIsoDate(to, -29), to };
}

function emptyReport() {
  return EMPTY_REPORT();
}

function unwrap(response) {
  return response && response.data !== undefined ? response.data : response;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function numeric(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export const CoordinatorUnitEconomicsBiTab = {
  name: 'CoordinatorUnitEconomicsBiTab',
  data() {
    const range = defaultDateRange();

    return {
      filters: {
        ...EMPTY_FILTERS(),
        from: range.from,
        to: range.to
      },
      report: emptyReport(),
      activeView: 'machine',
      topMode: 'worst',
      isLoading: false,
      isExporting: false,
      errorMessage: '',
      successMessage: '',
      lastAutoLoadedFilterSignature: null,
      reportRequestSequence: 0,
      chartUnavailable: false,
      pnlChartInstance: null,
      topChartInstance: null
    };
  },
  computed: {
    summary() {
      return this.report?.summary || {};
    },
    charts() {
      return this.report?.charts || emptyReport().charts;
    },
    pnl() {
      return this.charts?.pnl_decomposition || emptyReport().charts.pnl_decomposition;
    },
    machines() {
      return asArray(this.report?.by_machine);
    },
    models() {
      return asArray(this.report?.by_model);
    },
    locations() {
      return asArray(this.report?.by_location);
    },
    zonesReport() {
      return asArray(this.report?.by_zone);
    },
    activeRows() {
      if (this.activeView === 'model') {
        return this.models;
      }
      if (this.activeView === 'location') {
        return this.locations;
      }
      if (this.activeView === 'zone') {
        return this.zonesReport;
      }

      return this.machines;
    },
    zones() {
      return asArray(this.report?.available_filters?.zones);
    },
    allLocations() {
      return asArray(this.report?.available_filters?.locations);
    },
    machineTypeOptions() {
      return asArray(this.report?.available_filters?.machine_types);
    },
    profitabilityOptions() {
      return asArray(this.report?.available_filters?.profitability_statuses);
    },
    /** Sedes acotadas a la zona vigente; sin zona, el catálogo completo. */
    locationsInZone() {
      if (this.filters.zone_id === '' || this.filters.zone_id === null) {
        return this.allLocations;
      }

      return this.allLocations.filter(
        (location) => String(location?.zone_id ?? '') === String(this.filters.zone_id)
      );
    },
    isBusy() {
      return this.isLoading || this.isExporting;
    },
    sanitaryAlertCount() {
      return numeric(this.summary.sanitary_alert_machines_count) ?? 0;
    },
    pendingCollectionsCount() {
      return numeric(this.summary.pending_vault_collections_count) ?? 0;
    },
    silentMachinesCount() {
      return numeric(this.summary.silent_active_machines_count) ?? 0;
    },
    hasWarnings() {
      return this.sanitaryAlertCount > 0
        || this.pendingCollectionsCount > 0
        || this.silentMachinesCount > 0;
    },
    /** Texto del aviso sanitario con concordancia singular/plural. */
    sanitaryAlertMessage() {
      const count = this.sanitaryAlertCount;
      const amount = this.formatInteger(count);

      return count === 1
        ? `${amount} máquina del ámbito territorial está en cuarentena vigente o registra merma M29/M41 en el periodo.`
        : `${amount} máquinas del ámbito territorial están en cuarentena vigente o registran merma M29/M41 en el periodo.`;
    },
    /** Texto del aviso de bolsas con concordancia singular/plural. */
    pendingBannerMessage() {
      const count = this.pendingCollectionsCount;
      const amount = this.formatInteger(count);

      return count === 1
        ? `${amount} bolsa M35 del ámbito territorial sigue pendiente; no computa en los ingresos hasta ser conciliada.`
        : `${amount} bolsas M35 del ámbito territorial siguen pendientes; no computan en los ingresos hasta ser conciliadas.`;
    },
    /** Texto del aviso de máquinas silenciosas con concordancia. */
    silentBannerMessage() {
      const count = this.silentMachinesCount;
      const amount = this.formatInteger(count);

      return count === 1
        ? `${amount} máquina activa sin pausa estacional no registra actividad en el periodo.`
        : `${amount} máquinas activas sin pausa estacional no registran actividad en el periodo.`;
    },
    summaryCards() {
      const summary = this.summary;

      return [
        {
          key: 'vault',
          label: 'Ingresos de cámara',
          value: this.formatCurrency(summary.vault_revenue_eur),
          hint: `${this.formatInteger(summary.reconciled_collections_count)} ${this.pluralize(summary.reconciled_collections_count, 'arqueo cerrado', 'arqueos cerrados')}`
        },
        {
          key: 'loaded',
          label: 'Producto cargado',
          value: this.formatCurrency(summary.loaded_product_cost_eur),
          hint: 'Coste de reposición en visitas completadas'
        },
        {
          key: 'technical',
          label: 'Coste técnico neto',
          value: this.formatCurrency(summary.net_technical_cost_eur),
          hint: 'SAT menos ahorro de taller, sin suelo en cero'
        },
        {
          key: 'refunds',
          label: 'Reintegros digitales',
          value: this.formatCurrency(summary.digital_refunds_paid_eur),
          hint: 'Pagos digitales devengados en el periodo'
        },
        {
          key: 'net-margin',
          label: 'Margen operativo neto',
          value: this.formatCurrency(summary.net_operating_margin_eur),
          hint: 'Ingresos menos costes netos'
        },
        {
          key: 'net-margin-pct',
          label: 'Margen neto',
          value: this.formatPercent(summary.net_margin_pct),
          hint: 'Sin ingresos no hay tasa: se muestra «—»'
        },
        {
          key: 'machines',
          label: 'Máquinas con actividad',
          value: this.formatInteger(summary.machines_count),
          hint: 'Incluye bajas lógicas con movimientos'
        },
        {
          key: 'statuses',
          label: 'Vampiros / vigilancia',
          value: `${this.formatInteger(summary.vampire_machines_count)} / ${this.formatInteger(summary.watchlist_machines_count)}`,
          hint: `${this.formatInteger(summary.profitable_machines_count)} ${this.pluralize(summary.profitable_machines_count, 'rentable', 'rentables')} · ${this.formatInteger(summary.no_audit_machines_count)} sin arqueo`
        },
        {
          key: 'sanitary-alerts',
          label: 'Alerta sanitaria',
          value: this.formatInteger(summary.sanitary_alert_machines_count),
          hint: 'Cuarentena vigente o merma M29/M41 en el ámbito'
        },
        {
          key: 'cash-discrepancy',
          label: 'Descuadre de caja',
          value: this.formatCurrency(summary.cash_discrepancy_abs_eur),
          hint: `Neto: ${this.formatCurrency(summary.cash_discrepancy_net_eur)}`
        }
      ];
    },
    leakageCards() {
      const summary = this.summary;

      return [
        {
          key: 'commercial',
          label: 'Merma comercial',
          value: this.formatCurrency(summary.commercial_spoilage_eur),
          hint: 'FEFO y dañado en ruta (M34)'
        },
        {
          key: 'sanitary',
          label: 'Merma sanitaria APPCC',
          value: this.formatCurrency(summary.sanitary_spoilage_eur),
          hint: 'Actas sanitarias (M29)'
        },
        {
          key: 'batch-recall',
          label: 'Retirada de lote',
          value: this.formatCurrency(summary.batch_recall_spoilage_eur),
          hint: 'Recall transversal (M41)'
        },
        {
          key: 'spoilage',
          label: 'Fuga informativa total',
          value: this.formatCurrency(summary.total_spoilage_leakage_eur),
          hint: 'Se publica, no se vuelve a restar del margen'
        }
      ];
    },
    pnlRows() {
      const labels = asArray(this.pnl?.labels);
      const values = asArray(this.pnl?.values);

      return labels.map((label, index) => ({
        label,
        value: numeric(values[index]) ?? 0
      }));
    },
    hasPnlSeries() {
      return this.pnlRows.some((row) => row.value !== 0);
    },
    topRows() {
      const source = this.topMode === 'best' ? this.charts?.top_machines?.best : this.charts?.top_machines?.worst;
      return asArray(source);
    },
    hasTopRows() {
      return this.topRows.length > 0;
    },
    topEmptyMessage() {
      return TOP_EMPTY_MESSAGE;
    },
    hasRows() {
      return this.machines.length > 0
        || this.models.length > 0
        || this.locations.length > 0
        || this.zonesReport.length > 0;
    }
  },
  mounted() {
    this.loadReport();
  },
  beforeUnmount() {
    this.destroyCharts();
  },
  methods: {
    /** Parámetros canónicos: solo viajan los filtros con valor. */
    buildFilterParams() {
      const params = {
        from: this.filters.from,
        to: this.filters.to,
        zone_id: this.filters.zone_id,
        location_id: this.filters.location_id,
        machine_type: this.filters.machine_type,
        profitability_status: this.filters.profitability_status
      };

      return Object.fromEntries(
        Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined)
      );
    },

    validateDateRange() {
      if (!this.filters.from || !this.filters.to) {
        this.errorMessage = 'Indique la fecha inicial y la fecha final del informe.';
        this.successMessage = '';
        return false;
      }

      if (this.filters.from > this.filters.to) {
        this.errorMessage = 'La fecha inicial no puede ser posterior a la fecha final.';
        this.successMessage = '';
        return false;
      }

      const days = inclusiveCivilDays(this.filters.from, this.filters.to);
      if (days === null) {
        this.errorMessage = 'Indique fechas válidas para el informe.';
        this.successMessage = '';
        return false;
      }

      if (days > MAX_INCLUSIVE_DAYS) {
        this.errorMessage = `El rango de fechas no puede superar los ${MAX_INCLUSIVE_DAYS} días naturales.`;
        this.successMessage = '';
        return false;
      }

      return true;
    },

    /** Traduce el error del servidor a un mensaje para la persona usuaria. */
    friendlyErrorMessage(error, fallback) {
      const raw = String(error?.message || '').trim();
      const invalidFilter = error?.code === 'INVALID_FILTER_PARAMS'
        || raw.startsWith('INVALID_FILTER_PARAMS');

      if (invalidFilter) {
        if (raw.includes('366')) {
          return `El rango de fechas no puede superar los ${MAX_INCLUSIVE_DAYS} días naturales.`;
        }
        if (raw.includes('posterior')) {
          return 'La fecha inicial no puede ser posterior a la fecha final.';
        }
        return 'Los filtros del informe no son válidos. Revisa las fechas y vuelve a intentarlo.';
      }

      return raw || fallback;
    },

    async loadReport() {
      if (!this.validateDateRange()) {
        return false;
      }

      const requestId = ++this.reportRequestSequence;
      this.isLoading = true;
      this.errorMessage = '';
      this.successMessage = '';

      try {
        const payload = unwrap(await api.getUnitEconomicsBi(this.buildFilterParams()));
        if (requestId !== this.reportRequestSequence) {
          return false;
        }
        const base = emptyReport();
        this.report = {
          filters: payload?.filters || {},
          available_filters: {
            zones: asArray(payload?.available_filters?.zones),
            locations: asArray(payload?.available_filters?.locations),
            machine_types: asArray(payload?.available_filters?.machine_types),
            profitability_statuses: asArray(payload?.available_filters?.profitability_statuses)
          },
          summary: { ...base.summary, ...(payload?.summary || {}) },
          charts: {
            pnl_decomposition: {
              ...base.charts.pnl_decomposition,
              ...(payload?.charts?.pnl_decomposition || {})
            },
            top_machines: {
              worst: asArray(payload?.charts?.top_machines?.worst),
              best: asArray(payload?.charts?.top_machines?.best)
            }
          },
          by_machine: asArray(payload?.by_machine),
          by_model: asArray(payload?.by_model),
          by_location: asArray(payload?.by_location),
          by_zone: asArray(payload?.by_zone)
        };

        if (typeof this.$nextTick === 'function') {
          await this.$nextTick();
        }
        if (requestId !== this.reportRequestSequence) {
          return false;
        }
        this.renderCharts();
        return true;
      } catch (error) {
        if (requestId !== this.reportRequestSequence) {
          return false;
        }
        this.errorMessage = this.friendlyErrorMessage(
          error,
          'No se pudo cargar la cuenta de explotación por máquina y sede.'
        );
        return false;
      } finally {
        if (requestId === this.reportRequestSequence) {
          this.isLoading = false;
        }
      }
    },

    applyFilters() {
      const signature = JSON.stringify(this.buildFilterParams());

      // La recarga automática de zona ya dejó estos filtros cargados.
      if (signature === this.lastAutoLoadedFilterSignature) {
        this.lastAutoLoadedFilterSignature = null;
        return;
      }

      this.lastAutoLoadedFilterSignature = null;
      return this.loadReport();
    },

    /**
     * Cascada territorial: la sede elegida solo puede pertenecer a la zona
     * vigente. Si deja de pertenecer, se limpia antes de recargar.
     */
    async handleZoneChange() {
      if (this.filters.location_id !== '' && this.filters.location_id !== null) {
        const belongsToZone = this.locationsInZone.some(
          (location) => String(location.id) === String(this.filters.location_id)
        );

        if (!belongsToZone) {
          this.filters.location_id = '';
        }
      }

      const signature = JSON.stringify(this.buildFilterParams());
      const applied = await this.loadReport();

      if (applied && this.errorMessage === '') {
        this.lastAutoLoadedFilterSignature = signature;
      }
    },

    setActiveView(view) {
      this.activeView = view;
    },

    async setTopMode(mode) {
      if (this.topMode === mode) {
        return;
      }

      this.topMode = mode;
      if (typeof this.$nextTick === 'function') {
        await this.$nextTick();
      }
      this.renderCharts();
    },

    async exportCsv() {
      if (!this.validateDateRange()) {
        return;
      }

      this.isExporting = true;
      this.errorMessage = '';
      this.successMessage = '';

      try {
        await api.downloadUnitEconomicsBiCsv(this.buildFilterParams());
        this.successMessage = 'El CSV de rentabilidad y explotación se ha descargado con UTF-8 BOM.';
      } catch (error) {
        this.errorMessage = this.friendlyErrorMessage(
          error,
          'No se pudo descargar el CSV de rentabilidad y explotación.'
        );
      } finally {
        this.isExporting = false;
      }
    },

    // ---------------------------------------------------------------------
    // Formato
    // ---------------------------------------------------------------------

    formatInteger(value) {
      const number = numeric(value);
      return number === null ? '—' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 }).format(number);
    },

    /** Concordancia de un contador: singular solo cuando vale exactamente 1. */
    pluralize(count, singular, plural) {
      return (numeric(count) ?? 0) === 1 ? singular : plural;
    },

    formatPercent(value) {
      const number = numeric(value);
      return number === null
        ? '—'
        : `${new Intl.NumberFormat('es-ES', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        }).format(number)} %`;
    },

    formatCurrency(value) {
      const number = numeric(value);
      return number === null
        ? '—'
        : new Intl.NumberFormat('es-ES', {
          style: 'currency',
          currency: 'EUR',
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        }).format(number);
    },

    // ---------------------------------------------------------------------
    // Etiquetas e insignias
    // ---------------------------------------------------------------------

    zoneLabel(zone) {
      const code = zone?.code || `#${zone?.id}`;
      const name = zone?.name || 'Zona sin nombre';
      return zone?.is_active === false ? `${code} · ${name} (Baja)` : `${code} · ${name}`;
    },

    locationLabel(location) {
      const code = location?.site_code || `#${location?.id}`;
      const name = location?.name || 'Sede sin nombre';
      const suffix = location?.is_active === false ? ' (Baja)' : '';
      return `${code} · ${name}${suffix}`;
    },

    machineTypeLabel(type) {
      return MACHINE_TYPE_LABELS[type] || type || 'Todas';
    },

    statusLabel(status) {
      return STATUS_LABELS[status] || status || 'Sin estado';
    },

    statusTone(status) {
      if (status === 'DEFICIT_VAMPIRE') {
        return 'var(--color-error-text)';
      }
      if (status === 'WATCHLIST') {
        return 'var(--color-warning-text)';
      }
      if (status === 'PROFITABLE') {
        return 'var(--color-success-text)';
      }

      return 'var(--color-ink-muted)';
    },

    isInactive(entity) {
      return entity?.is_active === false;
    },

    sanitaryBadges(row) {
      const badges = [];

      if (row?.sanitary_status === 'QUARANTINE') {
        badges.push('Cuarentena');
      }
      if ((numeric(row?.sanitary_spoilage_eur) ?? 0) > 0) {
        badges.push('Merma APPCC');
      }
      if ((numeric(row?.batch_recall_spoilage_eur) ?? 0) > 0) {
        badges.push('Recall');
      }

      return badges;
    },

    hasDexResetWarning(row) {
      return row?.dex_has_counter_reset_warning === true;
    },

    recommendationLabel(row) {
      return row?.recommendation_label || '—';
    },

    activeLabel(row) {
      return this.isInactive(row) ? 'Baja' : 'Activa';
    },

    // ---------------------------------------------------------------------
    // Gráficos
    // ---------------------------------------------------------------------

    tokenColor(tokenName) {
      if (typeof window === 'undefined' || typeof document === 'undefined' || !document.documentElement) {
        return '';
      }

      if (typeof window.getComputedStyle !== 'function') {
        return '';
      }

      return window.getComputedStyle(document.documentElement)
        .getPropertyValue(tokenName)
        .trim();
    },

    tokenFont() {
      return this.tokenColor('--font-body') || 'sans-serif';
    },

    destroyCharts() {
      // `stop()` cancela la animación viva antes de destruir: sin él, un frame
      // ya encolado intenta dibujar sobre un contexto nulo al recrear el
      // gráfico en el mismo canvas.
      for (const key of ['pnlChartInstance', 'topChartInstance']) {
        const chart = this[key];
        if (!chart) {
          continue;
        }

        if (typeof chart.stop === 'function') {
          chart.stop();
        }
        chart.destroy();
        this[key] = null;
      }
    },

    renderCharts() {
      this.destroyCharts();

      const ChartConstructor = typeof window !== 'undefined' ? window.Chart : null;
      const pnlCanvas = this.$refs?.pnlChartCanvas;
      const topCanvas = this.$refs?.topChartCanvas;
      const hasPnl = this.hasPnlSeries;
      const hasTop = this.hasTopRows;

      if (typeof ChartConstructor !== 'function') {
        this.chartUnavailable = Boolean(hasPnl || hasTop);
        return;
      }

      this.chartUnavailable = false;

      if (hasPnl && pnlCanvas) {
        this.pnlChartInstance = new ChartConstructor(pnlCanvas, this.buildPnlChartConfig());
      }

      if (hasTop && topCanvas) {
        this.topChartInstance = new ChartConstructor(topCanvas, this.buildTopChartConfig());
      }
    },

    buildPnlChartConfig() {
      const fontFamily = this.tokenFont();
      const muted = this.tokenColor('--color-ink-muted');
      const grid = this.tokenColor('--color-hairline');
      const surface = this.tokenColor('--color-surface-card');
      const primary = this.tokenColor('--color-primary');
      const error = this.tokenColor('--color-error');

      const colors = this.pnlRows.map((row) => (row.value < 0 ? error : primary));

      return {
        type: 'bar',
        data: {
          labels: this.pnlRows.map((row) => row.label),
          datasets: [
            {
              label: 'P&L del periodo (€)',
              data: this.pnlRows.map((row) => row.value),
              backgroundColor: colors,
              borderColor: colors,
              borderWidth: 1,
              borderRadius: 4,
              maxBarThickness: 76
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: surface,
              titleColor: muted,
              bodyColor: muted,
              borderColor: grid,
              borderWidth: 1,
              callbacks: {
                label: (context) => `${context.dataset.label}: ${this.formatCurrency(context.raw)}`
              }
            }
          },
          scales: {
            x: {
              ticks: { color: muted, font: { family: fontFamily, size: 12 } },
              grid: { display: false }
            },
            y: {
              // Sin `beginAtZero`: el coste técnico y el margen admiten negativos (Q1).
              beginAtZero: false,
              ticks: {
                color: muted,
                font: { family: fontFamily, size: 12 },
                callback: (value) => this.formatCurrency(value)
              },
              grid: { color: grid }
            }
          }
        }
      };
    },

    buildTopChartConfig() {
      const fontFamily = this.tokenFont();
      const muted = this.tokenColor('--color-ink-muted');
      const grid = this.tokenColor('--color-hairline');
      const surface = this.tokenColor('--color-surface-card');
      const barColor = this.topMode === 'best'
        ? this.tokenColor('--color-success-text')
        : this.tokenColor('--color-error');

      return {
        type: 'bar',
        data: {
          labels: this.topRows.map((row) => row.machine_code),
          datasets: [
            {
              label: 'Margen operativo neto (€)',
              data: this.topRows.map((row) => numeric(row.net_operating_margin_eur) ?? 0),
              backgroundColor: barColor,
              borderColor: barColor,
              borderWidth: 1,
              borderRadius: 4,
              maxBarThickness: 28
            }
          ]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: surface,
              titleColor: muted,
              bodyColor: muted,
              borderColor: grid,
              borderWidth: 1,
              callbacks: {
                label: (context) => {
                  const row = this.topRows[context.dataIndex] || {};
                  return `${this.formatCurrency(context.raw)} · ${this.formatPercent(row.net_margin_pct)}`;
                }
              }
            }
          },
          scales: {
            x: {
              // El cero es la referencia del margen: sin él, una máquina de
              // 149,50 € parece casi igual a otra de 214,50 €. Los márgenes
              // negativos siguen visibles por debajo de cero.
              beginAtZero: true,
              ticks: {
                color: muted,
                font: { family: fontFamily, size: 12 },
                callback: (value) => this.formatCurrency(value)
              },
              grid: { color: grid }
            },
            y: {
              ticks: { color: muted, font: { family: fontFamily, size: 12 }, autoSkip: false },
              grid: { display: false }
            }
          }
        }
      };
    }
  },
  template: `
    <div class="vg-unit-economics-bi" data-testid="unit-economics-bi-tab" style="display: flex; flex-direction: column; gap: 20px;">
      <!-- Barra de filtros propia: la barra global de SAT se oculta en esta pestaña. -->
      <div
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 20px; display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 16px;"
      >
        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: var(--color-ink-secondary);">
          <span>📅 Desde</span>
          <input
            type="date"
            v-model="filters.from"
            data-testid="ueb-filter-from"
            style="min-height: 44px; padding: 6px 10px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); color: var(--color-ink);"
          />
        </label>

        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: var(--color-ink-secondary);">
          <span>📅 Hasta</span>
          <input
            type="date"
            v-model="filters.to"
            data-testid="ueb-filter-to"
            style="min-height: 44px; padding: 6px 10px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); color: var(--color-ink);"
          />
        </label>

        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: var(--color-ink-secondary);">
          <span>🗺️ Zona</span>
          <select
            v-model="filters.zone_id"
            data-testid="ueb-filter-zone"
            @change="handleZoneChange"
            style="min-height: 44px; max-width: 220px; padding: 6px 10px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); color: var(--color-ink);"
          >
            <option value="">Todas las zonas</option>
            <option v-for="zone in zones" :key="zone.id" :value="zone.id">{{ zoneLabel(zone) }}</option>
          </select>
        </label>

        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: var(--color-ink-secondary);">
          <span>🏢 Sede</span>
          <select
            v-model="filters.location_id"
            data-testid="ueb-filter-location"
            style="min-height: 44px; max-width: 240px; padding: 6px 10px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); color: var(--color-ink);"
          >
            <option value="">Todas las sedes</option>
            <option v-for="location in locationsInZone" :key="location.id" :value="location.id">
              {{ locationLabel(location) }}
            </option>
          </select>
        </label>

        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: var(--color-ink-secondary);">
          <span>🧊 Tipología</span>
          <select
            v-model="filters.machine_type"
            data-testid="ueb-filter-machine-type"
            style="min-height: 44px; max-width: 220px; padding: 6px 10px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); color: var(--color-ink);"
          >
            <option value="">Todas las tipologías</option>
            <option v-for="type in machineTypeOptions" :key="type" :value="type">{{ machineTypeLabel(type) }}</option>
          </select>
        </label>

        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: var(--color-ink-secondary);">
          <span>🚦 Estado</span>
          <select
            v-model="filters.profitability_status"
            data-testid="ueb-filter-profitability"
            style="min-height: 44px; max-width: 200px; padding: 6px 10px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); color: var(--color-ink);"
          >
            <option value="">Todos los estados</option>
            <option v-for="status in profitabilityOptions" :key="status" :value="status">{{ statusLabel(status) }}</option>
          </select>
        </label>

        <button
          type="button"
          class="vg-btn vg-btn-primary"
          data-testid="ueb-apply-filters"
          :disabled="isBusy"
          @click="applyFilters"
        >
          <span v-if="isLoading">⏳ Calculando…</span>
          <span v-else>🔎 Aplicar filtros</span>
        </button>

        <button
          type="button"
          class="vg-btn vg-btn-secondary"
          data-testid="ueb-export-csv"
          :disabled="isBusy"
          @click="exportCsv"
          title="Descarga autenticada del CSV de cinco secciones con UTF-8 BOM"
        >
          <span>📥 Exportar CSV</span>
        </button>
      </div>

      <p style="margin: 0; font-size: 12px; color: var(--color-ink-muted);">
        Ventana máxima de 366 días naturales · Zona horaria Europe/Madrid · Solo Coordinación
      </p>

      <div
        v-if="errorMessage"
        role="alert"
        data-testid="ueb-error"
        style="padding: 12px 16px; background-color: var(--color-error-bg); color: var(--color-error-text); border-radius: var(--radius-card); font-size: 13px;"
      >
        {{ errorMessage }}
      </div>

      <div
        v-if="successMessage"
        data-testid="ueb-success"
        style="padding: 12px 16px; background-color: var(--color-success-bg); color: var(--color-success-text); border-radius: var(--radius-card); font-size: 13px;"
      >
        {{ successMessage }}
      </div>

      <div
        v-if="isLoading"
        role="status"
        data-testid="ueb-loading"
        style="padding: 12px 16px; background-color: var(--color-primary-subtle); color: var(--color-info-text); border-radius: var(--radius-card); font-size: 13px;"
      >
        Calculando la cuenta de explotación y el margen real del parque…
      </div>

      <!-- Avisos territoriales: inmunes al filtro de estado (Q2, Q3, QA-1). -->
      <div
        v-if="sanitaryAlertCount > 0"
        role="alert"
        data-testid="ueb-sanitary-banner"
        style="padding: 12px 16px; background-color: var(--color-error-bg); color: var(--color-error-text); border: 1px solid var(--color-error-border); border-radius: var(--radius-card); font-size: 13px;"
      >
        <strong>🛡️ Alerta sanitaria:</strong> {{ sanitaryAlertMessage }}
      </div>

      <div
        v-if="pendingCollectionsCount > 0"
        data-testid="ueb-pending-banner"
        style="padding: 12px 16px; background-color: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning-border); border-radius: var(--radius-card); font-size: 13px;"
      >
        <strong>💰 Bolsas pendientes de arqueo:</strong> {{ pendingBannerMessage }}
      </div>

      <div
        v-if="silentMachinesCount > 0"
        data-testid="ueb-silent-banner"
        style="padding: 12px 16px; background-color: var(--color-primary-subtle); color: var(--color-info-text); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); font-size: 13px;"
      >
        <strong>🕵️ Activas sin movimientos:</strong> {{ silentBannerMessage }}
      </div>

      <!-- Tarjetas KPI del P&L -->
      <section
        data-testid="ueb-summary-cards"
        aria-label="Indicadores de rentabilidad y explotación"
        style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px;"
      >
        <article
          v-for="card in summaryCards"
          :key="card.key"
          :data-testid="'ueb-kpi-' + card.key"
          style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; min-width: 0;"
        >
          <span style="font-size: 12px; font-weight: 600; color: var(--color-ink-muted);">{{ card.label }}</span>
          <strong style="font-family: var(--font-display); font-size: 24px; font-weight: 700; color: var(--color-slate); overflow-wrap: anywhere;">
            {{ card.value }}
          </strong>
          <span style="font-size: 11px; color: var(--color-ink-muted); overflow-wrap: anywhere;">{{ card.hint }}</span>
        </article>
      </section>

      <!-- Fugas informativas: se publican, nunca se restan otra vez. -->
      <section
        data-testid="ueb-leakage-cards"
        aria-label="Fugas informativas del periodo"
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 20px;"
      >
        <h3 style="margin: 0 0 4px; font-family: var(--font-display); font-size: 16px; color: var(--color-slate);">
          Fugas informativas del periodo
        </h3>
        <p style="margin: 0 0 12px; font-size: 12px; color: var(--color-ink-muted);">
          Mermas y descuadres quedan fuera de la resta del margen para no incurrir en doble descuento.
        </p>
        <div data-testid="ueb-leakage-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px;">
          <div
            v-for="card in leakageCards"
            :key="card.key"
            :data-testid="'ueb-leakage-' + card.key"
            style="padding: 10px 12px; border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-card); min-width: 0;"
          >
            <div style="font-size: 11px; color: var(--color-ink-muted);">{{ card.label }}</div>
            <strong style="font-family: var(--font-display); font-size: 18px; color: var(--color-slate);">{{ card.value }}</strong>
            <div style="font-size: 11px; color: var(--color-ink-muted);">{{ card.hint }}</div>
          </div>
        </div>
      </section>

      <p
        v-if="chartUnavailable"
        role="alert"
        data-testid="ueb-chart-unavailable"
        style="margin: 0; padding: 10px 12px; background-color: var(--color-warning-bg); color: var(--color-warning-text); border-radius: var(--radius-interactive); font-size: 12px;"
      >
        No se pudo cargar el motor local de gráficos. Las tarjetas y las tablas siguen disponibles.
      </p>

      <!-- Gráfico 1: descomposición P&L con eje negativo -->
      <section
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 20px;"
      >
        <h3 style="margin: 0 0 4px; font-family: var(--font-display); font-size: 18px; color: var(--color-slate);">
          Descomposición P&L del Periodo
        </h3>
        <p style="margin: 0 0 12px; font-size: 12px; color: var(--color-ink-muted);">
          Ingresos de cámara frente a costes netos y margen operativo. El eje admite importes negativos.
        </p>

        <div v-if="hasPnlSeries" data-testid="ueb-pnl-chart" style="position: relative; width: 100%; height: 280px;">
          <canvas ref="pnlChartCanvas" role="img" aria-label="Descomposición del P&L del periodo" style="width: 100%; height: 100%;"></canvas>
        </div>
        <p v-else data-testid="ueb-pnl-empty" style="margin: 0; font-size: 13px; color: var(--color-ink-muted);">
          Sin movimientos económicos en el periodo filtrado. Las tasas sin denominador se muestran como «—».
        </p>
      </section>

      <!-- Gráfico 2: Top 10 de máquinas auditadas -->
      <section
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 20px;"
      >
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px;">
          <div>
            <h3 style="margin: 0; font-family: var(--font-display); font-size: 18px; color: var(--color-slate);">
              Top 10 Máquinas por Margen Neto (€)
            </h3>
            <p style="margin: 4px 0 0; font-size: 12px; color: var(--color-ink-muted);">
              Solo máquinas con arqueo cerrado; las que no tienen arqueo quedan fuera del ranking.
            </p>
          </div>
          <div class="vg-action-group" style="gap: 6px;">
            <button
              type="button"
              class="vg-btn vg-btn-tab vg-btn-sm"
              :class="{ 'vg-btn-tab-active': topMode === 'worst' }"
              data-testid="ueb-top-worst"
              @click="setTopMode('worst')"
            >
              Peores (déficit)
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-tab vg-btn-sm"
              :class="{ 'vg-btn-tab-active': topMode === 'best' }"
              data-testid="ueb-top-best"
              @click="setTopMode('best')"
            >
              Mejores (rentables)
            </button>
          </div>
        </div>

        <div v-if="hasTopRows" data-testid="ueb-top-chart" style="position: relative; width: 100%; height: 300px;">
          <canvas ref="topChartCanvas" role="img" aria-label="Top 10 de máquinas por margen neto" style="width: 100%; height: 100%;"></canvas>
        </div>
        <p v-else data-testid="ueb-top-empty" style="margin: 0; font-size: 13px; color: var(--color-ink-muted);">
          {{ topEmptyMessage }}
        </p>
      </section>

      <!-- Selector de las cuatro agrupaciones -->
      <section
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 20px; min-width: 0;"
      >
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px;">
          <div>
            <h3 style="margin: 0; font-family: var(--font-display); font-size: 18px; color: var(--color-slate);">
              Cuenta de explotación
            </h3>
            <p style="margin: 4px 0 0; font-size: 12px; color: var(--color-ink-muted);">
              Máquina, modelo, sede y zona territorial comparten las mismas cifras que el CSV.
            </p>
          </div>
          <div class="vg-action-group" style="gap: 6px;">
            <button type="button" class="vg-btn vg-btn-tab vg-btn-sm" :class="{ 'vg-btn-tab-active': activeView === 'machine' }" data-testid="ueb-view-machine" @click="setActiveView('machine')">Por Máquina</button>
            <button type="button" class="vg-btn vg-btn-tab vg-btn-sm" :class="{ 'vg-btn-tab-active': activeView === 'model' }" data-testid="ueb-view-model" @click="setActiveView('model')">Por Modelo</button>
            <button type="button" class="vg-btn vg-btn-tab vg-btn-sm" :class="{ 'vg-btn-tab-active': activeView === 'location' }" data-testid="ueb-view-location" @click="setActiveView('location')">Por Sede</button>
            <button type="button" class="vg-btn vg-btn-tab vg-btn-sm" :class="{ 'vg-btn-tab-active': activeView === 'zone' }" data-testid="ueb-view-zone" @click="setActiveView('zone')">Por Zona</button>
          </div>
        </div>

        <p v-if="!hasRows && !isLoading" data-testid="ueb-empty" style="margin: 0; font-size: 13px; color: var(--color-ink-muted);">
          Sin actividad económica en el periodo filtrado. Las tasas sin denominador se muestran como «—».
        </p>

        <div v-if="activeView === 'machine'" style="overflow-x: auto; max-width: 100%;">
          <table class="vg-ueb-table" data-testid="ueb-machines-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <thead>
              <tr>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Máquina</th>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Sede · Zona</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Ingreso</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Margen</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Margen %</th>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Estado</th>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Insignias</th>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Sugerencia</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in machines" :key="row.machine_id">
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); color: var(--color-slate);">
                  <strong>{{ row.machine_code }}</strong>
                  <span style="display: block; font-size: 11px; color: var(--color-ink-muted);">{{ machineTypeLabel(row.machine_type) }}</span>
                </td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); color: var(--color-slate);">
                  {{ row.location_name || 'Sede sin nombre' }} · {{ row.zone_name || 'Sin zona' }}
                </td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatCurrency(row.vault_revenue_eur) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatCurrency(row.net_operating_margin_eur) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatPercent(row.net_margin_pct) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline);">
                  <span :style="{ color: statusTone(row.profitability_status), fontWeight: 600 }">{{ statusLabel(row.profitability_status) }}</span>
                </td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline);">
                  <span
                    v-if="isInactive(row)"
                    style="display: inline-block; margin: 2px 4px 2px 0; padding: 2px 8px; border-radius: var(--radius-interactive); background-color: var(--color-neutral-bg); color: var(--color-slate); font-size: 11px; font-weight: 600;"
                  >Baja</span>
                  <span
                    v-for="badge in sanitaryBadges(row)"
                    :key="badge"
                    style="display: inline-block; margin: 2px 4px 2px 0; padding: 2px 8px; border-radius: var(--radius-interactive); background-color: var(--color-error-bg); color: var(--color-error-text); font-size: 11px; font-weight: 600;"
                  >{{ badge }}</span>
                  <span
                    v-if="hasDexResetWarning(row)"
                    data-testid="ueb-dex-warning"
                    style="display: inline-block; margin: 2px 0; padding: 2px 8px; border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text); font-size: 11px; font-weight: 600;"
                  >⚠️ .dex con reinicio</span>
                </td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); color: var(--color-slate);">{{ recommendationLabel(row) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else-if="activeView === 'model'" style="overflow-x: auto; max-width: 100%;">
          <table class="vg-ueb-table" data-testid="ueb-models-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <thead>
              <tr>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Modelo</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Máquinas</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Ingreso</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Margen</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Margen %</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Vampiros</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Vigilancia</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Rentables</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Sin arqueo</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in models" :key="row.model">
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); color: var(--color-slate);"><strong>{{ row.model }}</strong></td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatCurrency(row.vault_revenue_eur) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatCurrency(row.net_operating_margin_eur) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatPercent(row.net_margin_pct) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.vampire_machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.watchlist_machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.profitable_machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.no_audit_machines_count) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else-if="activeView === 'location'" style="overflow-x: auto; max-width: 100%;">
          <table class="vg-ueb-table" data-testid="ueb-locations-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <thead>
              <tr>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Sede</th>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Estado</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Máquinas</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Ingreso</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Margen</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Margen %</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Vampiros</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Vigilancia</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Rentables</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Sin arqueo</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in locations" :key="row.location_id">
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); color: var(--color-slate);"><strong>{{ row.location_name || 'Sede sin nombre' }}</strong></td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline);">
                  <span
                    v-if="isInactive(row)"
                    style="display: inline-block; padding: 2px 8px; border-radius: var(--radius-interactive); background-color: var(--color-neutral-bg); color: var(--color-slate); font-size: 11px; font-weight: 600;"
                  >Baja</span>
                  <span v-else style="font-size: 11px; color: var(--color-ink-muted);">Activa</span>
                </td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatCurrency(row.vault_revenue_eur) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatCurrency(row.net_operating_margin_eur) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatPercent(row.net_margin_pct) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.vampire_machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.watchlist_machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.profitable_machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.no_audit_machines_count) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else style="overflow-x: auto; max-width: 100%;">
          <table class="vg-ueb-table" data-testid="ueb-zones-table" style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <thead>
              <tr>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Zona territorial</th>
                <th style="text-align: left; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Estado</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Máquinas</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Ingreso</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Margen</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Margen %</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Vampiros</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Vigilancia</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Rentables</th>
                <th style="text-align: right; padding: 6px 8px; color: var(--color-ink-muted); border-bottom: 1px solid var(--color-hairline);">Sin arqueo</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in zonesReport" :key="String(row.zone_id)">
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); color: var(--color-slate);"><strong>{{ row.zone_name || 'Sin zona' }}</strong></td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline);">
                  <span
                    v-if="isInactive(row)"
                    style="display: inline-block; padding: 2px 8px; border-radius: var(--radius-interactive); background-color: var(--color-neutral-bg); color: var(--color-slate); font-size: 11px; font-weight: 600;"
                  >Baja</span>
                  <span v-else style="font-size: 11px; color: var(--color-ink-muted);">Activa</span>
                </td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatCurrency(row.vault_revenue_eur) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatCurrency(row.net_operating_margin_eur) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatPercent(row.net_margin_pct) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.vampire_machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.watchlist_machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.profitable_machines_count) }}</td>
                <td style="padding: 6px 8px; border-bottom: 1px solid var(--color-hairline); text-align: right;">{{ formatInteger(row.no_audit_machines_count) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `
};

export default CoordinatorUnitEconomicsBiTab;
