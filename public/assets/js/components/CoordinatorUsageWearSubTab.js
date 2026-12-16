/**
 * VendGuard - CoordinatorUsageWearSubTab
 *
 * Consola de Coordinación del mantenimiento preventivo por desgaste real
 * (Módulo 40; RF-02.1, RF-04.2, RF-05.3, RF-07.1, RF-07.2, RNF-03, Q6,
 * QA-2, QA-4, QA-5; Art. III.1, V.1 y V.4).
 *
 * Superficie:
 *   1. Cinco KPIs reactivos al perímetro filtrado.
 *   2. Filtros por zona, sede, modelo, etapa, sin fuente de ciclos y búsqueda.
 *   3. CRUD de reglas por modelo con baja lógica y reactivación.
 *   4. Ficha de máquina con componentes, orden abierta e historial inmutable.
 *   5. Lectura manual de Coordinación, anulación `VOIDED` de `MANUAL_*`,
 *      reseteo auditado, emisión manual y cancelación lógica.
 *   6. Exportación CSV UTF-8 BOM del mismo perímetro.
 *
 * El componente no reimplementa las reglas del servidor: los motivos de
 * 20..500 caracteres con tres bloques alfanuméricos, la elegibilidad de la
 * emisión manual, la primacía sanitaria y la inmutabilidad se validan también
 * en backend. Aquí solo se anticipan las comprobaciones obvias.
 *
 * Dogma Vanilla: Vue 3 Options API vía ES Modules nativos, cero dependencias.
 * Dualismo Lingüístico: código en inglés, textos de interfaz en castellano.
 */

import { api } from '../api.js';
import { formatDateTime } from '../utils/DateTimeFormat.js';
import {
  getSanitaryStatusBadge,
  getUsageReadingSourceBadge,
  getWearAlertStageBadge,
  getWearResetSourceBadge
} from '../utils/PreventiveLabels.js';
import { ModalDialog } from './ModalDialog.js';
import { VgIcon } from './VgIcon.js';

const unwrap = (response) => (response && response.data !== undefined ? response.data : response);

const extractList = (payload, keys = []) => {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
};

const ALERT_STAGES = Object.freeze([
  'WARNING_90',
  'CRITICAL_100',
  'CALENDAR_DUE',
  'DEFERRED_WAIT_100',
  'DEFERRED_MANUAL_ONLY'
]);

const STAGE_OPTIONS = Object.freeze([
  { value: '', label: 'Todas las etapas' },
  { value: 'WARNING_90', label: 'Aviso al 90 %' },
  { value: 'CRITICAL_100', label: 'Crítico al 100 %' },
  { value: 'CALENDAR_DUE', label: 'Vencimiento por calendario' },
  { value: 'DEFERRED_WAIT_100', label: 'Diferido hasta el 100 %' },
  { value: 'DEFERRED_MANUAL_ONLY', label: 'Diferido a gestión manual' },
  { value: 'NO_CYCLE_SOURCE', label: 'Sin fuente de ciclos' },
  { value: 'OK', label: 'Sin alerta' }
]);

const CANCELABLE_STATUSES = Object.freeze(['PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED']);

const STAGE_PRIORITY = Object.freeze({
  DEFERRED_MANUAL_ONLY: 6,
  CRITICAL_100: 5,
  CALENDAR_DUE: 4,
  WARNING_90: 3,
  DEFERRED_WAIT_100: 2,
  NO_CYCLE_SOURCE: 1,
  OK: 0
});

const emptyKpis = () => ({
  monitored_machines: 0,
  warning_components: 0,
  critical_components: 0,
  no_cycle_source_machines: 0,
  open_usage_wear_orders: 0
});

const emptyFilters = () => ({
  zone_id: '',
  location_id: '',
  machine_model_key: '',
  wear_alert_stage: '',
  no_cycle_source: false,
  q: ''
});

const emptyRuleForm = () => ({
  id: null,
  machine_model: '',
  component_code: '',
  component_name: '',
  cycle_limit: 10000,
  warning_threshold_pct: 90,
  max_interval_days: '',
  spare_part_id: '',
  notes: ''
});

const emptyReadingForm = () => ({
  machine_id: null,
  counter_value: '',
  captured_at: localDateTimeValue(),
  is_counter_reset: false,
  counter_reset_notes: '',
  notes: ''
});

const integer = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  const numeric = Number(value);
  return Number.isFinite(numeric) ? new Intl.NumberFormat('es-ES').format(numeric) : '—';
};

const decimal = (value, decimals = 1) => {
  if (value === null || value === undefined || value === '') return '—';
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '—';
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(numeric);
};

const reasonBlockCount = (reason) => {
  const blocks = String(reason ?? '').match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/g);
  return Array.isArray(blocks) ? blocks.length : 0;
};

const isReasonValid = (reason) => {
  const length = String(reason ?? '').trim().length;
  return length >= 20 && length <= 500 && reasonBlockCount(reason) >= 3;
};

const newMutationId = () => {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `usage-wear-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

const localDateTimeValue = () => {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
};

export const CoordinatorUsageWearSubTab = {
  name: 'CoordinatorUsageWearSubTab',
  components: { ModalDialog, VgIcon },
  data() {
    return {
      items: [],
      kpis: emptyKpis(),
      filters: emptyFilters(),
      zones: [],
      locations: [],
      machines: [],
      isLoading: false,
      loadError: '',
      successMessage: '',
      requestSequence: 0,
      searchDebounceMs: 300,
      searchTimer: null,

      rules: [],
      rulesTotal: 0,
      rulesPage: 1,
      rulesPerPage: 25,
      isLoadingRules: false,
      rulesError: '',
      ruleBusyId: null,

      showRuleModal: false,
      ruleForm: emptyRuleForm(),
      ruleFormError: '',
      isSavingRule: false,

      showDetailModal: false,
      selectedMachine: null,
      detail: null,
      isLoadingDetail: false,
      detailError: '',
      detailRequestSequence: 0,
      historyPage: 1,
      historyPerPage: 20,
      historyTotal: 0,
      isLoadingHistory: false,

      showReadingModal: false,
      readingForm: emptyReadingForm(),
      readingError: '',
      isSavingReading: false,

      showReasonModal: false,
      reasonKind: '',
      reasonTarget: null,
      reasonMachineId: null,
      reasonText: '',
      reasonError: '',
      isSavingReason: false,

      isTriggering: false,
      triggerError: ''
    };
  },
  computed: {
    safeKpis() {
      return { ...emptyKpis(), ...(this.kpis || {}) };
    },
    stageOptions() {
      return STAGE_OPTIONS;
    },
    zoneOptions() {
      return this.zones
        .map((zone) => ({ id: Number(zone.id), label: zone.name || zone.code || `#${zone.id}` }))
        .filter((zone) => Number.isFinite(zone.id) && zone.id > 0);
    },
    locationOptions() {
      return this.locations
        .map((location) => ({
          id: Number(location.id),
          label: `${location.name || location.site_code || `#${location.id}`}${location.site_code ? ` (${location.site_code})` : ''}`
        }))
        .filter((location) => Number.isFinite(location.id) && location.id > 0);
    },
    machineOptions() {
      const byId = new Map();
      for (const machine of [...this.machines, ...this.items]) {
        const id = Number(machine.id ?? machine.machine_id);
        if (!Number.isFinite(id) || id <= 0) continue;
        byId.set(id, {
          id,
          label: `${machine.machine_code || machine.code || `#${id}`}${machine.location_name ? ` · ${machine.location_name}` : ''}`
        });
      }
      return [...byId.values()];
    },
    modelOptions() {
      const byKey = new Map();
      for (const machine of [...this.machines, ...this.items]) {
        const key = machine.machine_model_key || '';
        if (key === '') continue;
        byKey.set(key, machine.machine_model || key);
      }
      return [...byKey.entries()].map(([value, label]) => ({ value, label }));
    },
    hasActiveFilters() {
      return Boolean(
        this.filters.zone_id
        || this.filters.location_id
        || this.filters.machine_model_key
        || this.filters.wear_alert_stage
        || this.filters.no_cycle_source
        || this.filters.q
      );
    },
    selectedMachineId() {
      return Number(this.detail?.machine_id || this.selectedMachine?.machine_id || 0);
    },
    detailHistory() {
      return Array.isArray(this.detail?.history) ? this.detail.history : [];
    },
    historyHasMore() {
      return this.detailHistory.length < this.historyTotal;
    },
    canTriggerManual() {
      const components = Array.isArray(this.detail?.components) ? this.detail.components : [];
      return components.some((component) => ALERT_STAGES.includes(component.stage || component.wear_alert_stage));
    },
    openDetailOrder() {
      return this.detail?.open_order || null;
    },
    canCancelOpenOrder() {
      return this.canCancelOrder(this.openDetailOrder);
    },
    reasonLength() {
      return String(this.reasonText ?? '').trim().length;
    },
    reasonBlocks() {
      return reasonBlockCount(this.reasonText);
    },
    reasonIsValid() {
      return isReasonValid(this.reasonText);
    },
    reasonTitle() {
      if (this.reasonKind === 'RESET_WEAR') return 'Reseteo manual auditado';
      if (this.reasonKind === 'CANCEL_ORDER') return 'Cancelar orden USAGE_WEAR';
      return 'Anular lectura manual';
    },
    reasonSubtitle() {
      if (this.reasonKind === 'RESET_WEAR') return 'El contador vuelve a cero y queda registrado en la auditoría.';
      if (this.reasonKind === 'CANCEL_ORDER') return 'La orden se cancela lógicamente y sus componentes quedan diferidos a gestión manual.';
      return 'La lectura se conserva y solo cambia a VOIDED; no se borra ningún dato.';
    },
    reasonConfirmLabel() {
      if (this.reasonKind === 'RESET_WEAR') return 'Aplicar reseteo';
      if (this.reasonKind === 'CANCEL_ORDER') return 'Cancelar orden';
      return 'Anular lectura';
    },
    reasonTargetLabel() {
      if (this.reasonKind === 'RESET_WEAR') return this.reasonTarget?.component_name || this.reasonTarget?.component_code || 'Componente';
      if (this.reasonKind === 'CANCEL_ORDER') return this.reasonTarget?.order_code || `Orden #${this.reasonTarget?.id ?? ''}`;
      return this.reasonTarget?.reading_code || `Lectura #${this.reasonTarget?.id ?? ''}`;
    },
    ruleModalTitle() {
      return this.ruleForm.id === null ? 'Nueva regla de desgaste' : 'Editar regla de desgaste';
    }
  },
  mounted() {
    this.loadOverview();
    this.loadCatalogs();
    this.loadRules();
  },
  beforeUnmount() {
    this.cancelScheduledSearch();
  },
  methods: {
    formatDateTime,
    integer,
    decimal,
    reasonBlockCount,
    isReasonValid,
    pluralUnit(count, singular, plural) {
      return Number(count) === 1 ? singular : plural;
    },
    stageBadge(stage) {
      return getWearAlertStageBadge(stage);
    },
    sourceBadge(source) {
      return getUsageReadingSourceBadge(source);
    },
    sanitaryBadge(status) {
      return getSanitaryStatusBadge(status);
    },
    resetSourceBadge(source) {
      return getWearResetSourceBadge(source);
    },
    badgeStyle(badge) {
      return {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '2px 7px',
        borderRadius: '4px',
        background: badge?.bg || 'var(--color-canvas)',
        color: badge?.color || 'var(--color-ink-slate)',
        fontSize: 'var(--font-size-caption)',
        fontWeight: '600',
        whiteSpace: 'nowrap'
      };
    },
    isAlertStage(stage) {
      return ALERT_STAGES.includes(stage);
    },
    openOrderFor(machine) {
      return machine?.open_order || null;
    },
    canCancelOrder(order) {
      return Boolean(order && CANCELABLE_STATUSES.includes(order.status));
    },
    isManualActiveReading(reading) {
      return Boolean(
        reading
        && reading.status === 'ACTIVE'
        && String(reading.source || '').startsWith('MANUAL_')
      );
    },
    machineAlertCount(machine) {
      return (Array.isArray(machine?.components) ? machine.components : [])
        .filter((component) => this.isAlertStage(component.stage || component.wear_alert_stage)).length;
    },
    machineCriticalCount(machine) {
      return (Array.isArray(machine?.components) ? machine.components : [])
        .filter((component) => ['CRITICAL_100', 'DEFERRED_MANUAL_ONLY'].includes(component.stage || component.wear_alert_stage)).length;
    },
    machineMaxWear(machine) {
      const values = (Array.isArray(machine?.components) ? machine.components : [])
        .map((component) => Number(component.wear_pct))
        .filter((value) => Number.isFinite(value));
      return values.length > 0 ? Math.max(...values) : null;
    },
    machineHighestStage(machine) {
      const components = Array.isArray(machine?.components) ? machine.components : [];
      if (components.length === 0) return null;
      return components.reduce((highest, component) => {
        const stage = component.stage || component.wear_alert_stage || 'OK';
        return (STAGE_PRIORITY[stage] ?? 0) > (STAGE_PRIORITY[highest] ?? 0) ? stage : highest;
      }, 'OK');
    },
    buildFilterParams() {
      const params = {};
      for (const field of ['zone_id', 'location_id', 'machine_model_key', 'wear_alert_stage', 'q']) {
        const value = this.filters[field];
        if (value !== '' && value !== null && value !== undefined) {
          params[field] = value;
        }
      }
      if (this.filters.no_cycle_source) {
        params.no_cycle_source = '1';
      }
      return params;
    },
    cancelScheduledSearch() {
      if (this.searchTimer !== null) {
        clearTimeout(this.searchTimer);
        this.searchTimer = null;
      }
    },
    scheduleSearch() {
      this.cancelScheduledSearch();
      this.searchTimer = setTimeout(() => {
        this.searchTimer = null;
        this.loadOverview();
      }, this.searchDebounceMs);
    },
    applySearch() {
      if (this.searchTimer !== null) {
        this.loadOverview();
      }
    },
    async loadOverview() {
      this.cancelScheduledSearch();
      const sequence = ++this.requestSequence;
      this.isLoading = true;
      this.loadError = '';
      try {
        const payload = unwrap(await api.coordinator.getUsageWearOverview(this.buildFilterParams()));
        if (sequence !== this.requestSequence) return;
        this.items = extractList(payload, ['items']);
        this.kpis = { ...emptyKpis(), ...(payload?.kpis || {}) };
      } catch (error) {
        if (sequence !== this.requestSequence) return;
        this.loadError = error?.message || 'No se pudo cargar la consola de desgaste.';
      } finally {
        if (sequence === this.requestSequence) {
          this.isLoading = false;
        }
      }
    },
    async loadCatalogs() {
      const [machinesResult, zonesResult, locationsResult] = await Promise.allSettled([
        api.coordinator.getMachines(),
        api.coordinator.getZones(),
        api.coordinator.getLocations()
      ]);
      if (machinesResult.status === 'fulfilled') {
        this.machines = extractList(unwrap(machinesResult.value), ['machines', 'data']);
      }
      if (zonesResult.status === 'fulfilled') {
        this.zones = extractList(unwrap(zonesResult.value), ['zones']);
      }
      if (locationsResult.status === 'fulfilled') {
        const payload = unwrap(locationsResult.value);
        this.locations = Array.isArray(payload) ? payload : extractList(payload, ['locations', 'data']);
      }
    },
    resetFilters() {
      this.filters = emptyFilters();
      this.loadOverview();
    },
    async exportCsv() {
      this.loadError = '';
      try {
        await api.coordinator.exportUsageWearCsv(this.buildFilterParams());
      } catch (error) {
        this.loadError = error?.message || 'No se pudo exportar el CSV de desgaste.';
      }
    },
    async loadRules(page = 1) {
      this.isLoadingRules = true;
      this.rulesError = '';
      this.rulesPage = page;
      try {
        const payload = unwrap(await api.coordinator.getWearRules({
          page,
          per_page: this.rulesPerPage
        }));
        this.rules = extractList(payload, ['items']);
        this.rulesTotal = Number(payload?.total ?? this.rules.length);
      } catch (error) {
        this.rulesError = error?.message || 'No se pudieron cargar las reglas de desgaste.';
      } finally {
        this.isLoadingRules = false;
      }
    },
    openRuleCreate() {
      this.ruleForm = emptyRuleForm();
      this.ruleFormError = '';
      this.showRuleModal = true;
    },
    openRuleEdit(rule) {
      this.ruleForm = {
        id: Number(rule.id),
        machine_model: rule.machine_model || '',
        component_code: rule.component_code || '',
        component_name: rule.component_name || '',
        cycle_limit: Number(rule.cycle_limit ?? 0),
        warning_threshold_pct: Number(rule.warning_threshold_pct ?? 90),
        max_interval_days: rule.max_interval_days === null || rule.max_interval_days === undefined ? '' : Number(rule.max_interval_days),
        spare_part_id: rule.spare_part_id === null || rule.spare_part_id === undefined ? '' : Number(rule.spare_part_id),
        notes: rule.notes || ''
      };
      this.ruleFormError = '';
      this.showRuleModal = true;
    },
    closeRuleModal() {
      this.showRuleModal = false;
      this.ruleForm = emptyRuleForm();
      this.ruleFormError = '';
    },
    validateRuleForm() {
      if (String(this.ruleForm.machine_model || '').trim() === '') return 'Indica el modelo de máquina.';
      if (String(this.ruleForm.component_code || '').trim() === '') return 'Indica el código del componente.';
      if (String(this.ruleForm.component_name || '').trim() === '') return 'Indica el nombre visible del componente.';
      if (!Number.isInteger(Number(this.ruleForm.cycle_limit)) || Number(this.ruleForm.cycle_limit) <= 0) {
        return 'El límite de ciclos debe ser un entero mayor que cero.';
      }
      if (!Number.isInteger(Number(this.ruleForm.warning_threshold_pct))
        || Number(this.ruleForm.warning_threshold_pct) < 1
        || Number(this.ruleForm.warning_threshold_pct) > 100) {
        return 'El umbral de aviso debe estar entre 1 y 100.';
      }
      if (this.ruleForm.max_interval_days !== ''
        && (!Number.isInteger(Number(this.ruleForm.max_interval_days)) || Number(this.ruleForm.max_interval_days) <= 0)) {
        return 'El techo de días debe ser un entero mayor que cero o quedar vacío.';
      }
      if (this.ruleForm.spare_part_id !== ''
        && (!Number.isInteger(Number(this.ruleForm.spare_part_id)) || Number(this.ruleForm.spare_part_id) <= 0)) {
        return 'El repuesto debe ser un identificador válido o quedar vacío.';
      }
      return '';
    },
    async submitRule() {
      this.ruleFormError = this.validateRuleForm();
      if (this.ruleFormError !== '') return;

      const payload = {
        machine_model: String(this.ruleForm.machine_model).trim(),
        component_code: String(this.ruleForm.component_code).trim().toUpperCase(),
        component_name: String(this.ruleForm.component_name).trim(),
        cycle_limit: Number(this.ruleForm.cycle_limit),
        warning_threshold_pct: Number(this.ruleForm.warning_threshold_pct),
        max_interval_days: this.ruleForm.max_interval_days === '' ? null : Number(this.ruleForm.max_interval_days),
        spare_part_id: this.ruleForm.spare_part_id === '' ? null : Number(this.ruleForm.spare_part_id),
        notes: String(this.ruleForm.notes || '').trim() || null
      };

      this.isSavingRule = true;
      try {
        if (this.ruleForm.id === null) {
          const result = unwrap(await api.coordinator.createWearRule(payload));
          this.successMessage = `Regla ${result?.rule?.component_code || payload.component_code} creada y evaluada.`;
        } else {
          const result = unwrap(await api.coordinator.updateWearRule(this.ruleForm.id, payload));
          this.successMessage = `Regla ${result?.rule?.component_code || payload.component_code} actualizada y reevaluada.`;
        }
        this.closeRuleModal();
        await this.loadRules();
        await this.loadOverview();
      } catch (error) {
        this.ruleFormError = error?.message || 'No se pudo guardar la regla de desgaste.';
      } finally {
        this.isSavingRule = false;
      }
    },
    async toggleRule(rule) {
      if (!rule?.id || this.ruleBusyId !== null) return;
      this.ruleBusyId = Number(rule.id);
      this.rulesError = '';
      try {
        await api.coordinator.updateWearRule(Number(rule.id), { is_active: !rule.is_active });
        this.successMessage = rule.is_active
          ? `Regla ${rule.component_code} dada de baja lógica; sus estados históricos se conservan.`
          : `Regla ${rule.component_code} reactivada y reevaluada.`;
        await this.loadRules(this.rulesPage);
        await this.loadOverview();
      } catch (error) {
        this.rulesError = error?.message || 'No se pudo cambiar el estado de la regla.';
      } finally {
        this.ruleBusyId = null;
      }
    },
    async openDetail(machine) {
      const machineId = Number(machine?.machine_id ?? machine?.id);
      if (!Number.isFinite(machineId) || machineId <= 0) return;
      this.selectedMachine = machine;
      this.detail = null;
      this.detailError = '';
      this.showDetailModal = true;
      this.historyPage = 1;
      await this.loadDetail(machineId, 1, false);
    },
    closeDetail() {
      this.detailRequestSequence += 1;
      this.showDetailModal = false;
      this.detail = null;
      this.selectedMachine = null;
      this.detailError = '';
      this.isLoadingDetail = false;
    },
    async loadDetail(machineId, page = 1, append = false) {
      const sequence = ++this.detailRequestSequence;
      this.isLoadingDetail = !append;
      if (append) this.isLoadingHistory = true;
      this.detailError = '';
      try {
        const payload = unwrap(await api.coordinator.getMachineUsageWear(machineId, {
          page,
          per_page: this.historyPerPage
        }));
        if (sequence !== this.detailRequestSequence) return;
        if (append && this.detail !== null) {
          this.detail = {
            ...payload,
            history: [...(this.detail.history || []), ...(payload?.history || [])]
          };
        } else {
          this.detail = payload;
        }
        this.historyPage = page;
        this.historyTotal = Number(payload?.history_pagination?.total ?? payload?.history?.length ?? 0);
      } catch (error) {
        if (sequence !== this.detailRequestSequence) return;
        this.detailError = error?.message || 'No se pudo cargar la ficha de desgaste.';
      } finally {
        if (sequence === this.detailRequestSequence) {
          this.isLoadingDetail = false;
          this.isLoadingHistory = false;
        }
      }
    },
    async loadMoreHistory() {
      if (!this.historyHasMore || this.isLoadingHistory || this.selectedMachineId <= 0) return;
      await this.loadDetail(this.selectedMachineId, this.historyPage + 1, true);
    },
    openReading() {
      const machineId = this.selectedMachineId;
      if (machineId <= 0) return;
      this.readingForm = { ...emptyReadingForm(), machine_id: machineId };
      this.readingError = '';
      this.showDetailModal = false;
      this.showReadingModal = true;
    },
    closeReading() {
      this.showReadingModal = false;
      this.readingForm = emptyReadingForm();
      this.readingError = '';
    },
    async submitReading() {
      this.readingError = '';
      const counter = Number(this.readingForm.counter_value);
      if (this.readingForm.counter_value === '' || !Number.isInteger(counter) || counter < 0) {
        this.readingError = 'El contador debe ser un entero igual o mayor que cero.';
        return;
      }
      if (!this.readingForm.captured_at) {
        this.readingError = 'Indica la fecha y hora de la captura.';
        return;
      }
      if (this.readingForm.is_counter_reset && !isReasonValid(this.readingForm.counter_reset_notes)) {
        this.readingError = 'El reseteo exige un motivo de 20 a 500 caracteres y al menos 3 bloques alfanuméricos.';
        return;
      }

      const payload = {
        counter_value: counter,
        captured_at: this.readingForm.captured_at,
        is_counter_reset: Boolean(this.readingForm.is_counter_reset),
        client_mutation_id: newMutationId()
      };
      if (this.readingForm.is_counter_reset) {
        payload.counter_reset_notes = String(this.readingForm.counter_reset_notes).trim();
      }
      if (String(this.readingForm.notes || '').trim() !== '') {
        payload.notes = String(this.readingForm.notes).trim();
      }

      this.isSavingReading = true;
      try {
        const result = unwrap(await api.coordinator.recordUsageReading(this.readingForm.machine_id, payload));
        const reading = result?.reading;
        this.successMessage = `Lectura ${reading?.reading_code || ''} registrada${result?.idempotent_replay ? ' (replay idempotente)' : ''}.`;
        const machineId = this.readingForm.machine_id;
        this.closeReading();
        await this.loadOverview();
        if (this.detail?.machine_id === machineId) {
          await this.loadDetail(machineId, 1, false);
        }
      } catch (error) {
        this.readingError = error?.message || 'No se pudo registrar la lectura manual.';
      } finally {
        this.isSavingReading = false;
      }
    },
    openVoid(reading) {
      if (!this.isManualActiveReading(reading)) return;
      this.reasonKind = 'VOID_READING';
      this.reasonTarget = reading;
      this.reasonMachineId = Number(reading.machine_id || this.selectedMachineId || 0);
      this.reasonText = '';
      this.reasonError = '';
      this.showDetailModal = false;
      this.showReasonModal = true;
    },
    openReset(component) {
      if (!component?.rule_id) return;
      this.reasonKind = 'RESET_WEAR';
      this.reasonTarget = component;
      this.reasonMachineId = this.selectedMachineId;
      this.reasonText = '';
      this.reasonError = '';
      this.showDetailModal = false;
      this.showReasonModal = true;
    },
    openCancel(order) {
      if (!this.canCancelOrder(order)) return;
      this.reasonKind = 'CANCEL_ORDER';
      this.reasonTarget = order;
      this.reasonMachineId = this.selectedMachineId;
      this.reasonText = '';
      this.reasonError = '';
      this.showDetailModal = false;
      this.showReasonModal = true;
    },
    closeReason() {
      this.showReasonModal = false;
      this.reasonKind = '';
      this.reasonTarget = null;
      this.reasonMachineId = null;
      this.reasonText = '';
      this.reasonError = '';
    },
    async submitReason() {
      this.reasonError = '';
      if (!this.reasonIsValid) {
        this.reasonError = 'El motivo debe tener entre 20 y 500 caracteres y al menos 3 bloques alfanuméricos.';
        return;
      }

      const reason = this.reasonText.trim();
      const kind = this.reasonKind;
      const target = this.reasonTarget;
      const machineId = this.reasonMachineId;
      this.isSavingReason = true;
      try {
        if (kind === 'VOID_READING') {
          await api.coordinator.voidUsageReading(target.id, reason);
          this.successMessage = `Lectura ${target.reading_code || ''} anulada lógicamente; el registro original se conserva.`;
        } else if (kind === 'RESET_WEAR') {
          await api.coordinator.resetMachineWear(this.reasonMachineId, target.rule_id, reason);
          this.successMessage = `Reseteo de ${target.component_name || target.component_code} aplicado y auditado.`;
        } else if (kind === 'CANCEL_ORDER') {
          await api.coordinator.cancelUsageWearOrder(target.id, reason);
          this.successMessage = `Orden ${target.order_code || ''} cancelada lógicamente; sus componentes quedan diferidos.`;
        }
        this.closeReason();
        await this.loadOverview();
        if (this.detail !== null && machineId !== null) {
          await this.loadDetail(machineId, 1, false);
        }
      } catch (error) {
        this.reasonError = error?.message || 'No se pudo aplicar la acción auditada.';
      } finally {
        this.isSavingReason = false;
      }
    },
    async triggerManual() {
      this.triggerError = '';
      if (!this.canTriggerManual || this.selectedMachineId <= 0) {
        this.triggerError = 'No hay componentes en etapa de alerta para emitir una orden manual.';
        return;
      }

      this.isTriggering = true;
      try {
        const result = unwrap(await api.coordinator.triggerUsageWearOrder(this.selectedMachineId));
        const action = result?.action || '';
        if (action === 'APPENDED') {
          this.successMessage = `Añadidos ${integer(result?.appended)} componente(s) a la orden ${result?.preventive_order_id ? `#${result.preventive_order_id}` : 'abierta'}.`;
        } else if (action === 'CREATED') {
          this.successMessage = `Orden ${result?.order_code || `#${result?.preventive_order_id || ''}`} emitida manualmente y notificada a Coordinación.`;
        } else if (action === 'ALREADY_COVERED') {
          this.successMessage = 'Los componentes en alerta ya están cubiertos por la orden abierta.';
        } else {
          this.successMessage = `Evaluación manual completada (${action || 'sin cambios'}).`;
        }
        await this.loadOverview();
        if (this.selectedMachineId > 0) {
          await this.loadDetail(this.selectedMachineId, 1, false);
        }
      } catch (error) {
        this.triggerError = error?.message || 'No se pudo emitir la orden manual.';
      } finally {
        this.isTriggering = false;
      }
    }
  },
  template: `
    <div class="vg-stack" data-testid="coordinator-usage-wear-subtab">
      <div class="vg-action-group" style="flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 10px;">
        <div>
          <h3 style="margin: 0; font-family: var(--font-display); font-size: var(--font-size-heading-md); color: var(--color-ink-slate);">
            <VgIcon name="settings" /> Desgaste y Ciclos por Uso
          </h3>
          <p style="margin: 4px 0 0; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
            Mantenimiento mecánico desacoplado del ciclo sanitario M05 · sin costes para campo · Art. V.4.
          </p>
        </div>
        <div class="vg-action-group" style="gap: 6px; flex-wrap: wrap;">
          <button type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-refresh" :disabled="isLoading" @click="loadOverview">
            <VgIcon v-if="!isLoading" name="refresh-cw" size="sm" /> {{ isLoading ? 'Cargando…' : 'Actualizar' }}
          </button>
          <button type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-export-csv" @click="exportCsv">
            <VgIcon name="download" size="sm" /> Exportar CSV
          </button>
        </div>
      </div>

      <div v-if="loadError" class="vg-alert vg-alert-error" role="alert" data-testid="usage-wear-load-error"><VgIcon name="alert-triangle" size="sm" /> {{ loadError }}</div>
      <div v-if="successMessage" class="vg-alert vg-alert-success" role="status" data-testid="usage-wear-success"><VgIcon name="check-circle" size="sm" /> {{ successMessage }}</div>

      <div data-testid="usage-wear-kpis" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px;">
        <div class="vg-card" style="padding: 14px;">
          <div class="vg-label"><VgIcon name="warehouse" size="sm" /> Máquinas monitorizadas</div>
          <div data-testid="usage-wear-kpi-monitored" style="font-family: var(--font-display); font-size: var(--font-size-display-sm); color: var(--color-primary);">{{ integer(safeKpis.monitored_machines) }}</div>
        </div>
        <div class="vg-card" style="padding: 14px;">
          <div class="vg-label"><VgIcon name="alert-triangle" size="sm" /> Componentes en aviso</div>
          <div data-testid="usage-wear-kpi-warning" style="font-family: var(--font-display); font-size: var(--font-size-display-sm); color: var(--color-warning-text);">{{ integer(safeKpis.warning_components) }}</div>
        </div>
        <div class="vg-card" style="padding: 14px;">
          <div class="vg-label"><VgIcon name="alert-triangle" size="sm" /> Componentes críticos</div>
          <div data-testid="usage-wear-kpi-critical" style="font-family: var(--font-display); font-size: var(--font-size-display-sm); color: var(--color-error-text);">{{ integer(safeKpis.critical_components) }}</div>
        </div>
        <div class="vg-card" style="padding: 14px;">
          <div class="vg-label"><VgIcon name="info" size="sm" /> Máquinas sin fuente</div>
          <div data-testid="usage-wear-kpi-no-source" style="font-family: var(--font-display); font-size: var(--font-size-display-sm); color: var(--color-ink-slate);">{{ integer(safeKpis.no_cycle_source_machines) }}</div>
        </div>
        <div class="vg-card" style="padding: 14px;">
          <div class="vg-label"><VgIcon name="clipboard" size="sm" /> Órdenes abiertas</div>
          <div data-testid="usage-wear-kpi-open-orders" style="font-family: var(--font-display); font-size: var(--font-size-display-sm); color: var(--color-primary);">{{ integer(safeKpis.open_usage_wear_orders) }}</div>
        </div>
      </div>

      <div class="vg-card" style="padding: 14px;">
        <div class="vg-label" style="margin-bottom: 10px;">Perímetro del parque</div>
        <div class="vg-usage-wear-filters" data-testid="usage-wear-filters" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px;">
          <div>
            <label class="vg-label" for="usage-wear-filter-zone">Zona</label>
            <select id="usage-wear-filter-zone" v-model="filters.zone_id" class="vg-input" data-testid="usage-wear-filter-zone" @change="loadOverview">
              <option value="">Todas</option>
              <option v-for="zone in zoneOptions" :key="zone.id" :value="zone.id">{{ zone.label }}</option>
            </select>
          </div>
          <div>
            <label class="vg-label" for="usage-wear-filter-location">Sede</label>
            <select id="usage-wear-filter-location" v-model="filters.location_id" class="vg-input" data-testid="usage-wear-filter-location" @change="loadOverview">
              <option value="">Todas</option>
              <option v-for="location in locationOptions" :key="location.id" :value="location.id">{{ location.label }}</option>
            </select>
          </div>
          <div>
            <label class="vg-label" for="usage-wear-filter-model">Modelo</label>
            <select id="usage-wear-filter-model" v-model="filters.machine_model_key" class="vg-input" data-testid="usage-wear-filter-model" @change="loadOverview">
              <option value="">Todos</option>
              <option v-for="model in modelOptions" :key="model.value" :value="model.value">{{ model.label }}</option>
            </select>
          </div>
          <div>
            <label class="vg-label" for="usage-wear-filter-stage">Etapa</label>
            <select id="usage-wear-filter-stage" v-model="filters.wear_alert_stage" class="vg-input" data-testid="usage-wear-filter-stage" @change="loadOverview">
              <option v-for="stage in stageOptions" :key="stage.value" :value="stage.value">{{ stage.label }}</option>
            </select>
          </div>
          <div class="vg-usage-wear-filters__search">
            <label class="vg-label" for="usage-wear-filter-q">Buscar</label>
            <input id="usage-wear-filter-q" v-model="filters.q" class="vg-input" type="search" placeholder="Código o componente" data-testid="usage-wear-filter-q" @input="scheduleSearch" @keyup.enter="applySearch" @change="applySearch">
          </div>
          <label class="vg-label" style="display: flex; align-items: center; gap: 8px; padding-top: 18px; text-transform: none;">
            <input v-model="filters.no_cycle_source" type="checkbox" data-testid="usage-wear-filter-no-source" @change="loadOverview">
            Solo sin fuente de ciclos
          </label>
        </div>
        <div class="vg-action-group" style="margin-top: 10px; gap: 8px;">
          <button type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-reset-filters" :disabled="!hasActiveFilters" @click="resetFilters">Limpiar filtros</button>
          <span v-if="hasActiveFilters" style="font-size: var(--font-size-caption); color: var(--color-ink-muted); align-self: center;">Los KPIs y el CSV respetan este perímetro.</span>
        </div>
      </div>

      <p class="vg-usage-wear-mobile-hint">En móvil se muestran máquina, etapa y acción. Abre «Ficha» para el detalle completo.</p>
      <div class="vg-card" style="padding: 0; max-width: 100%; overflow-x: auto;" data-testid="usage-wear-machines-wrapper">
        <table class="vg-table vg-usage-wear-machines-table" data-testid="usage-wear-machines-table" style="min-width: 1000px;">
          <thead>
            <tr>
              <th>Máquina / Sede</th>
              <th>Modelo</th>
              <th>Zona</th>
              <th>Componentes</th>
              <th>Etapa máxima</th>
              <th>Desgaste</th>
              <th>Sanidad</th>
              <th>Orden abierta</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="machine in items" :key="machine.machine_id" :data-testid="'usage-wear-machine-row-' + machine.machine_id">
              <td>
                <strong>{{ machine.machine_code }}</strong>
                <div style="font-size: var(--font-size-caption); color: var(--color-ink-muted);">{{ machine.location_name || '—' }}</div>
              </td>
              <td>{{ machine.machine_model || '—' }}</td>
              <td>{{ machine.zone_name || '—' }}</td>
              <td>
                {{ integer(machine.components?.length || 0) }}
                <div v-if="machineAlertCount(machine) > 0" style="font-size: var(--font-size-caption); color: var(--color-warning-text);">{{ integer(machineAlertCount(machine)) }} en alerta</div>
              </td>
              <td>
                <span
                  v-if="machineHighestStage(machine)"
                  :style="badgeStyle(stageBadge(machineHighestStage(machine)))"
                >
                  <VgIcon v-if="stageBadge(machineHighestStage(machine)).vgIcon" :name="stageBadge(machineHighestStage(machine)).vgIcon" size="sm" />
                  {{ stageBadge(machineHighestStage(machine)).label }}
                </span>
                <span v-else>—</span>
              </td>
              <td>{{ machineMaxWear(machine) === null ? '—' : decimal(machineMaxWear(machine)) + ' %' }}</td>
              <td>
                <span :style="badgeStyle(sanitaryBadge(machine.sanitary_status))">
                  <VgIcon v-if="sanitaryBadge(machine.sanitary_status).vgIcon" :name="sanitaryBadge(machine.sanitary_status).vgIcon" size="sm" />
                  {{ sanitaryBadge(machine.sanitary_status).label }}
                </span>
              </td>
              <td>
                <template v-if="openOrderFor(machine)">
                  <strong style="font-family: monospace;">{{ openOrderFor(machine).order_code }}</strong>
                  <div style="font-size: var(--font-size-caption); color: var(--color-ink-muted);">{{ openOrderFor(machine).status }}</div>
                </template>
                <span v-else>—</span>
              </td>
              <td>
                <button type="button" class="vg-btn vg-btn-secondary" :data-testid="'usage-wear-machine-detail-' + machine.machine_id" @click="openDetail(machine)">Ficha</button>
              </td>
            </tr>
            <tr v-if="!isLoading && items.length === 0">
              <td colspan="9" style="text-align: center; padding: 28px; color: var(--color-ink-muted);" data-testid="usage-wear-empty">
                No hay máquinas que coincidan con el perímetro.
              </td>
            </tr>
            <tr v-if="isLoading && items.length === 0">
              <td colspan="9" style="text-align: center; padding: 28px; color: var(--color-ink-muted);">Cargando el parque…</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="vg-card" style="padding: 14px;">
        <div class="vg-action-group" style="justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap;">
          <div>
            <div class="vg-label">Catálogo de reglas por modelo</div>
            <p style="margin: 4px 0 0; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
              La baja es lógica; editar una regla activa reevalúa sus máquinas.
            </p>
          </div>
          <button type="button" class="vg-btn vg-btn-primary" data-testid="usage-wear-rule-create" @click="openRuleCreate"><VgIcon name="plus" size="sm" /> Nueva regla</button>
        </div>
        <div v-if="rulesError" class="vg-alert vg-alert-error" role="alert" style="margin-top: 10px;" data-testid="usage-wear-rules-error"><VgIcon name="alert-triangle" size="sm" /> {{ rulesError }}</div>
        <div style="overflow-x: auto; max-width: 100%; margin-top: 10px; border: 1px solid var(--color-hairline);" data-testid="usage-wear-rules-wrapper">
          <table class="vg-table" style="min-width: 940px;">
            <thead>
              <tr>
                <th>Modelo</th>
                <th>Componente</th>
                <th>Límite</th>
                <th>Aviso</th>
                <th>Días</th>
                <th>Repuesto</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="rule in rules" :key="rule.id" :data-testid="'usage-wear-rule-row-' + rule.id">
                <td><strong>{{ rule.machine_model }}</strong></td>
                <td>{{ rule.component_code }}<div style="font-size: var(--font-size-caption); color: var(--color-ink-muted);">{{ rule.component_name }}</div></td>
                <td>{{ integer(rule.cycle_limit) }}</td>
                <td>{{ integer(rule.warning_threshold_pct) }} %</td>
                <td>{{ rule.max_interval_days ? integer(rule.max_interval_days) : '—' }}</td>
                <td>{{ rule.spare_part_id ? '#' + rule.spare_part_id : '—' }}</td>
                <td>{{ rule.is_active ? 'Activa' : 'Dada de baja' }}</td>
                <td>
                  <div class="vg-action-group" style="gap: 4px; flex-wrap: nowrap;">
                    <button type="button" class="vg-btn vg-btn-secondary" :data-testid="'usage-wear-rule-edit-' + rule.id" :disabled="!rule.is_active" @click="openRuleEdit(rule)">Editar</button>
                    <button type="button" class="vg-btn vg-btn-secondary" :data-testid="'usage-wear-rule-toggle-' + rule.id" :disabled="ruleBusyId === rule.id" @click="toggleRule(rule)">{{ rule.is_active ? 'Baja' : 'Reactivar' }}</button>
                  </div>
                </td>
              </tr>
              <tr v-if="!isLoadingRules && rules.length === 0">
                <td colspan="8" style="text-align: center; padding: 24px; color: var(--color-ink-muted);">Sin reglas configuradas.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div style="margin-top: 8px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">{{ integer(rules.length) }} de {{ integer(rulesTotal) }} reglas</div>
      </div>

      <ModalDialog
        :model-value="showDetailModal"
        size="xl"
        title="Ficha de desgaste de la máquina"
        subtitle="Coordinación · datos operativos sin exposición externa"
        @update:model-value="showDetailModal = $event"
        @close="closeDetail"
      >
        <div v-if="isLoadingDetail" style="padding: 16px; color: var(--color-ink-muted);">Cargando ficha…</div>
        <div v-else-if="detailError" class="vg-alert vg-alert-error" role="alert" data-testid="usage-wear-detail-error"><VgIcon name="alert-triangle" size="sm" /> {{ detailError }}</div>
        <div v-else-if="detail" data-testid="usage-wear-detail-body">
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px;">
            <div class="vg-card" style="padding: 10px;"><div class="vg-label">Máquina</div><strong>{{ detail.machine_code }}</strong></div>
            <div class="vg-card" style="padding: 10px;"><div class="vg-label">Modelo</div>{{ detail.machine_model }}</div>
            <div class="vg-card" style="padding: 10px;"><div class="vg-label">Sede / zona</div>{{ detail.location_name || '—' }} · {{ detail.zone_name || '—' }}</div>
            <div class="vg-card" style="padding: 10px;"><div class="vg-label">Sanidad</div>{{ sanitaryBadge(detail.sanitary_status).label }}</div>
          </div>

          <div v-if="triggerError" class="vg-alert vg-alert-error" role="alert" style="margin-bottom: 10px;" data-testid="usage-wear-trigger-error"><VgIcon name="alert-triangle" size="sm" /> {{ triggerError }}</div>
          <div class="vg-action-group" style="gap: 8px; flex-wrap: wrap; margin-bottom: 14px;">
            <button type="button" class="vg-btn vg-btn-primary" data-testid="usage-wear-reading-open" @click="openReading"><VgIcon name="wrench" size="sm" /> Lectura manual</button>
            <button type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-trigger" :disabled="!canTriggerManual || isTriggering" @click="triggerManual">
              <VgIcon v-if="!isTriggering" name="settings" size="sm" /> {{ isTriggering ? 'Emitiendo…' : 'Emitir orden manual' }}
            </button>
            <button v-if="canCancelOpenOrder" type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-cancel" @click="openCancel(openDetailOrder)"><VgIcon name="x" size="sm" /> Cancelar orden</button>
          </div>
          <div v-if="!canTriggerManual" class="vg-alert vg-alert-warning" role="status" style="margin-bottom: 12px;">La emisión manual solo está disponible con algún componente en etapa de alerta.</div>

          <div class="vg-label" style="margin-bottom: 6px;">Componentes ({{ detail.components?.length || 0 }})</div>
          <div style="overflow-x: auto; max-width: 100%; border: 1px solid var(--color-hairline); margin-bottom: 16px;" data-testid="usage-wear-components-wrapper">
            <table class="vg-table" style="min-width: 1040px;">
              <thead>
                <tr>
                  <th>Componente</th>
                  <th>Ciclos exactos</th>
                  <th>Provisional</th>
                  <th>Efectivos / límite</th>
                  <th>%</th>
                  <th>Días</th>
                  <th>Etapa</th>
                  <th>Último reseteo</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="component in (detail.components || [])" :key="component.rule_id">
                  <td><strong>{{ component.component_name }}</strong><div style="font-family: monospace; font-size: var(--font-size-caption);">{{ component.component_code }}</div></td>
                  <td>{{ integer(component.exact_cycles_since_reset) }}</td>
                  <td>{{ integer(component.provisional_estimated_cycles) }}</td>
                  <td>{{ integer(component.effective_cycles) }} / {{ integer(component.cycle_limit) }}</td>
                  <td>{{ decimal(component.wear_pct) }} %</td>
                  <td>{{ integer(component.days_since_reset) }}</td>
                  <td><span :style="badgeStyle(stageBadge(component.stage || component.wear_alert_stage))">{{ stageBadge(component.stage || component.wear_alert_stage).label }}</span></td>
                  <td style="font-size: var(--font-size-caption);">{{ formatDateTime(component.last_reset_at) }}<div>{{ resetSourceBadge(component.last_reset_source).label }}</div></td>
                  <td><button type="button" class="vg-btn vg-btn-secondary" :data-testid="'usage-wear-reset-' + component.rule_id" @click="openReset(component)">Resetear</button></td>
                </tr>
                <tr v-if="(detail.components || []).length === 0"><td colspan="9" style="text-align: center; color: var(--color-ink-muted);">Sin componentes monitorizados.</td></tr>
              </tbody>
            </table>
          </div>

          <div v-if="openDetailOrder" class="vg-card" style="padding: 12px; margin-bottom: 16px;">
            <div class="vg-label">Orden USAGE_WEAR abierta</div>
            <strong style="font-family: monospace;">{{ openDetailOrder.order_code }}</strong>
            <span style="margin-left: 8px;">{{ openDetailOrder.status }}</span>
            <div style="font-size: var(--font-size-caption); color: var(--color-ink-muted);">Programada {{ formatDateTime(openDetailOrder.scheduled_date) }} · vence {{ formatDateTime(openDetailOrder.due_date) }}</div>
          </div>

          <div class="vg-label" style="margin-bottom: 6px;">Historial inmutable de lecturas ({{ integer(historyTotal) }})</div>
          <div style="overflow-x: auto; max-width: 100%; border: 1px solid var(--color-hairline);" data-testid="usage-wear-history-wrapper">
            <table class="vg-table" style="min-width: 1020px;">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Fuente</th>
                  <th>Estado</th>
                  <th>Contador</th>
                  <th>Delta</th>
                  <th>Captura</th>
                  <th>Registrada por</th>
                  <th>Avisos</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="reading in detailHistory" :key="reading.id" :data-testid="'usage-wear-reading-row-' + reading.id">
                  <td style="font-family: monospace;">{{ reading.reading_code }}</td>
                  <td>{{ sourceBadge(reading.source).label }}</td>
                  <td>{{ reading.status === 'VOIDED' ? 'Anulada' : 'Vigente' }}</td>
                  <td>{{ integer(reading.counter_value) }}</td>
                  <td>{{ integer(reading.delta_cycles) }}</td>
                  <td>{{ formatDateTime(reading.captured_at) }}</td>
                  <td>{{ reading.recorded_by_name_snapshot || '—' }}</td>
                  <td>
                    <span v-if="reading.source_dex_voided" style="color: var(--color-warning-text);">.dex anulado</span>
                    <span v-else-if="reading.delta_source === 'UNAVAILABLE'" style="color: var(--color-warning-text);">Sin delta</span>
                    <span v-else>—</span>
                  </td>
                  <td>
                    <button
                      v-if="isManualActiveReading(reading)"
                      type="button"
                      class="vg-btn vg-btn-secondary"
                      :data-testid="'usage-wear-void-' + reading.id"
                      @click="openVoid(reading)"
                    >Anular (VOIDED)</button>
                    <span v-else>—</span>
                  </td>
                </tr>
                <tr v-if="detailHistory.length === 0"><td colspan="9" style="text-align: center; color: var(--color-ink-muted);">Sin lecturas registradas.</td></tr>
              </tbody>
            </table>
          </div>
          <div v-if="historyHasMore" style="margin-top: 8px;">
            <button type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-history-more" :disabled="isLoadingHistory" @click="loadMoreHistory">{{ isLoadingHistory ? 'Cargando…' : 'Cargar más lecturas' }}</button>
          </div>
        </div>
        <template #footer>
          <button type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-detail-close" @click="closeDetail">Cerrar</button>
        </template>
      </ModalDialog>

      <ModalDialog
        :model-value="showReadingModal"
        size="md"
        title="Lectura manual de Coordinación"
        subtitle="Contador global de servicios en unidades enteras."
        @update:model-value="showReadingModal = $event"
        @close="closeReading"
      >
        <div data-testid="usage-wear-reading-form">
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px;">
            <div>
              <label class="vg-label" for="usage-wear-reading-counter">Contador (unidades)</label>
              <input id="usage-wear-reading-counter" v-model="readingForm.counter_value" class="vg-input" type="number" min="0" step="1" data-testid="usage-wear-reading-counter">
            </div>
            <div>
              <label class="vg-label" for="usage-wear-reading-captured">Captura</label>
              <input id="usage-wear-reading-captured" v-model="readingForm.captured_at" class="vg-input" type="datetime-local" data-testid="usage-wear-reading-captured">
            </div>
          </div>
          <label class="vg-label" style="display: flex; align-items: center; gap: 8px; margin-top: 12px; text-transform: none;">
            <input v-model="readingForm.is_counter_reset" type="checkbox" data-testid="usage-wear-reading-reset">
            El contador reinició a cero
          </label>
          <div v-if="readingForm.is_counter_reset" style="margin-top: 8px;">
            <label class="vg-label" for="usage-wear-reading-reset-notes">Motivo del reseteo (20–500, mínimo 3 bloques)</label>
            <textarea id="usage-wear-reading-reset-notes" v-model="readingForm.counter_reset_notes" class="vg-input" rows="4" maxlength="500" data-testid="usage-wear-reading-reset-notes" style="width: 100%; resize: vertical;"></textarea>
          </div>
          <div style="margin-top: 10px;">
            <label class="vg-label" for="usage-wear-reading-notes">Notas de la lectura (opcional)</label>
            <textarea id="usage-wear-reading-notes" v-model="readingForm.notes" class="vg-input" rows="3" maxlength="500" data-testid="usage-wear-reading-notes" style="width: 100%; resize: vertical;"></textarea>
          </div>
          <div v-if="readingError" class="vg-alert vg-alert-error" role="alert" style="margin-top: 10px;" data-testid="usage-wear-reading-error"><VgIcon name="alert-triangle" size="sm" /> {{ readingError }}</div>
        </div>
        <template #footer>
          <button type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-reading-cancel" @click="closeReading">Cancelar</button>
          <button type="button" class="vg-btn vg-btn-primary" data-testid="usage-wear-reading-submit" :disabled="isSavingReading" @click="submitReading">{{ isSavingReading ? 'Guardando…' : 'Registrar lectura' }}</button>
        </template>
      </ModalDialog>

      <ModalDialog
        :model-value="showReasonModal"
        size="md"
        :title="reasonTitle"
        :subtitle="reasonSubtitle"
        @update:model-value="showReasonModal = $event"
        @close="closeReason"
      >
        <div data-testid="usage-wear-reason-body">
          <p style="margin-top: 0;">Acción sobre <strong>{{ reasonTargetLabel }}</strong>.</p>
          <label class="vg-label" for="usage-wear-reason">Motivo (20–500 caracteres, mínimo 3 bloques alfanuméricos)</label>
          <textarea id="usage-wear-reason" v-model="reasonText" class="vg-input" rows="5" maxlength="500" data-testid="usage-wear-reason" placeholder="Explica la causa real y la evidencia que respalda la acción…" style="width: 100%; resize: vertical;"></textarea>
          <div style="display: flex; justify-content: space-between; gap: 8px; margin-top: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
            <span>{{ reasonLength }} / 500 caracteres · {{ reasonBlocks }} {{ pluralUnit(reasonBlocks, 'bloque', 'bloques') }}</span>
            <span v-if="reasonLength > 0 && !reasonIsValid">Aún no cumple el mínimo.</span>
          </div>
          <div v-if="reasonError" class="vg-alert vg-alert-error" role="alert" style="margin-top: 10px;" data-testid="usage-wear-reason-error"><VgIcon name="alert-triangle" size="sm" /> {{ reasonError }}</div>
        </div>
        <template #footer>
          <button type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-reason-cancel" @click="closeReason">Cancelar</button>
          <button type="button" class="vg-btn vg-btn-primary" data-testid="usage-wear-reason-confirm" :disabled="isSavingReason || !reasonIsValid" @click="submitReason">{{ isSavingReason ? 'Aplicando…' : reasonConfirmLabel }}</button>
        </template>
      </ModalDialog>

      <ModalDialog
        :model-value="showRuleModal"
        size="md"
        :title="ruleModalTitle"
        subtitle="La pareja modelo + componente es única entre reglas activas."
        @update:model-value="showRuleModal = $event"
        @close="closeRuleModal"
      >
        <div data-testid="usage-wear-rule-form">
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px;">
            <div>
              <label class="vg-label" for="usage-wear-rule-model">Modelo</label>
              <input id="usage-wear-rule-model" v-model="ruleForm.machine_model" class="vg-input" type="text" data-testid="usage-wear-rule-model">
            </div>
            <div>
              <label class="vg-label" for="usage-wear-rule-code">Código</label>
              <input id="usage-wear-rule-code" v-model="ruleForm.component_code" class="vg-input" type="text" placeholder="COFFEE_GROUP" data-testid="usage-wear-rule-code">
            </div>
            <div>
              <label class="vg-label" for="usage-wear-rule-name">Nombre</label>
              <input id="usage-wear-rule-name" v-model="ruleForm.component_name" class="vg-input" type="text" data-testid="usage-wear-rule-name">
            </div>
            <div>
              <label class="vg-label" for="usage-wear-rule-limit">Límite de ciclos</label>
              <input id="usage-wear-rule-limit" v-model="ruleForm.cycle_limit" class="vg-input" type="number" min="1" step="1" data-testid="usage-wear-rule-limit">
            </div>
            <div>
              <label class="vg-label" for="usage-wear-rule-threshold">Umbral (%)</label>
              <input id="usage-wear-rule-threshold" v-model="ruleForm.warning_threshold_pct" class="vg-input" type="number" min="1" max="100" step="1" data-testid="usage-wear-rule-threshold">
            </div>
            <div>
              <label class="vg-label" for="usage-wear-rule-days">Días (opcional)</label>
              <input id="usage-wear-rule-days" v-model="ruleForm.max_interval_days" class="vg-input" type="number" min="1" step="1" data-testid="usage-wear-rule-days">
            </div>
            <div>
              <label class="vg-label" for="usage-wear-rule-spare">Repuesto M06 (opcional)</label>
              <input id="usage-wear-rule-spare" v-model="ruleForm.spare_part_id" class="vg-input" type="number" min="1" step="1" data-testid="usage-wear-rule-spare">
            </div>
            <div>
              <label class="vg-label" for="usage-wear-rule-notes">Notas</label>
              <input id="usage-wear-rule-notes" v-model="ruleForm.notes" class="vg-input" type="text" maxlength="500" data-testid="usage-wear-rule-notes">
            </div>
          </div>
          <div v-if="ruleFormError" class="vg-alert vg-alert-error" role="alert" style="margin-top: 10px;" data-testid="usage-wear-rule-error"><VgIcon name="alert-triangle" size="sm" /> {{ ruleFormError }}</div>
        </div>
        <template #footer>
          <button type="button" class="vg-btn vg-btn-secondary" data-testid="usage-wear-rule-cancel" @click="closeRuleModal">Cancelar</button>
          <button type="button" class="vg-btn vg-btn-primary" data-testid="usage-wear-rule-submit" :disabled="isSavingRule" @click="submitRule">{{ isSavingRule ? 'Guardando…' : 'Guardar regla' }}</button>
        </template>
      </ModalDialog>
    </div>
  `
};

export default CoordinatorUsageWearSubTab;
