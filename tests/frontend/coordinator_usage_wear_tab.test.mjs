/**
 * VendGuard - CoordinatorUsageWearSubTab Test Suite
 *
 * Certifica la consola de Coordinación del mantenimiento por desgaste real
 * (Módulo 40; RF-02.1, RF-04.2, RF-05.3, RF-07.1, RF-07.2, RNF-03, Q6, QA-2,
 * QA-4, QA-5; Art. III.1, V.1 y V.4):
 *   1. KPIs y perímetro de filtros.
 *   2. Ficha de máquina e historial inmutable.
 *   3. Lectura manual, anulación `VOIDED`, reseteo, emisión y cancelación.
 *   4. CRUD de reglas por modelo con baja lógica y reactivación.
 *   5. Exportación CSV y montaje dentro de la pestaña Preventivo.
 *   6. Rutas canónicas del cliente API.
 *   7. Sistema de diseño y contención responsive.
 *
 * Dogma Vanilla: Node.js ESM nativo, sin dependencias externas.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const storageMock = (() => {
  let store = {};
  return {
    getItem: (key) => store[key] || null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; }
  };
})();
globalThis.localStorage = storageMock;
globalThis.window = { location: { search: '', href: 'http://localhost/' } };

import { api } from '../../public/assets/js/api.js';
import { CoordinatorUsageWearSubTab } from '../../public/assets/js/components/CoordinatorUsageWearSubTab.js';
import { CoordinatorDashboardView } from '../../public/assets/js/views/CoordinatorDashboardView.js';

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.error(`  [FAIL] ${description}`);
    if (details) console.error(`         Motivo: ${details}`);
    failures++;
  }
}

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - CoordinatorUsageWearSubTab');
console.log('======================================================================\n');

const machineSummary = {
  machine_id: 1,
  machine_code: 'VEND-MAD-0001',
  machine_model: 'Necta Korinto',
  machine_model_key: 'necta_korinto',
  location_id: 5,
  location_name: 'Sede Central · Hall principal',
  zone_id: 9,
  zone_name: 'Zona Norte',
  sanitary_status: 'OK',
  components: [
    {
      rule_id: 11,
      component_code: 'COFFEE_GROUP',
      component_name: 'Grupo de café',
      spare_part_id: 7,
      cycle_limit: 50000,
      warning_threshold_pct: 90,
      max_interval_days: 180,
      exact_cycles_since_reset: 46200,
      provisional_estimated_cycles: 100,
      effective_cycles: 46300,
      warning_cycles: 45000,
      wear_pct: 92.6,
      days_since_reset: 125,
      calendar_due: false,
      stage: 'WARNING_90',
      wear_alert_stage: 'WARNING_90',
      stage_label: 'Aviso al 90 %',
      last_reset_at: '2026-07-28 08:00:00+00',
      last_reset_source: 'INITIAL_BASELINE',
      has_exact_cycle_source: true
    }
  ],
  open_order: {
    id: 77,
    order_code: 'UWM-2026-0077',
    status: 'SCHEDULED',
    scheduled_date: '2026-12-02',
    due_date: '2026-12-04',
    assigned_technician_id: null
  }
};

const historyActiveManual = {
  id: 901,
  reading_code: 'USR-2026-0901',
  machine_id: 1,
  machine_code_snapshot: 'VEND-MAD-0001',
  source: 'MANUAL_COORDINATOR',
  source_label: 'Lectura manual de Coordinación',
  status: 'ACTIVE',
  status_label: 'Vigente',
  counter_value: 46300,
  delta_cycles: 100,
  delta_source: 'PREVIOUS_READING',
  delta_source_label: 'Lectura anterior',
  is_counter_reset: false,
  captured_at: '2026-11-25 10:15:00+00',
  recorded_by_name_snapshot: 'Carla Coordinadora',
  source_dex_voided: false
};

const historyActiveDex = {
  ...historyActiveManual,
  id: 900,
  reading_code: 'USR-2026-0900',
  source: 'DEX_AUDIT',
  source_label: 'Volcado .dex',
  status: 'ACTIVE',
  counter_value: 46200,
  delta_cycles: 50
};

const historyVoidedManual = {
  ...historyActiveManual,
  id: 899,
  reading_code: 'USR-2026-0899',
  status: 'VOIDED',
  status_label: 'Anulada',
  counter_value: 44000,
  delta_cycles: 0,
  void_reason: 'Lectura duplicada durante la revisión manual del turno de mañana.',
  voided_at: '2026-11-24 11:00:00+00'
};

const machineDetail = {
  ...machineSummary,
  history: [historyActiveManual, historyActiveDex, historyVoidedManual],
  history_pagination: { total: 3, page: 1, per_page: 20 }
};

const ruleFixture = {
  id: 11,
  machine_model: 'Necta Korinto',
  machine_model_key: 'necta_korinto',
  component_code: 'COFFEE_GROUP',
  component_name: 'Grupo de café',
  cycle_limit: 50000,
  warning_threshold_pct: 90,
  warning_cycle_threshold: 45000,
  max_interval_days: 180,
  spare_part_id: 7,
  spare_part_reference_cost: 125.5,
  notes: 'Sustituir juntas al alcanzar el umbral.',
  is_active: true,
  is_obsolete: false,
  created_at: '2026-07-28 08:00:00+00',
  updated_at: '2026-07-28 08:00:00+00',
  deleted_at: null
};

const calls = [];
const realCoordinatorApi = { ...api.coordinator };

function buildVm() {
  const vm = { ...CoordinatorUsageWearSubTab.data(), ...CoordinatorUsageWearSubTab.methods };
  for (const [name, getter] of Object.entries(CoordinatorUsageWearSubTab.computed || {})) {
    Object.defineProperty(vm, name, { get: getter, configurable: true });
  }
  return vm;
}

async function run() {
  api.coordinator.getUsageWearOverview = async (params) => {
    calls.push({ method: 'getUsageWearOverview', params });
    return {
      data: {
        kpis: {
          monitored_machines: 3,
          warning_components: 2,
          critical_components: 1,
          no_cycle_source_machines: 1,
          open_usage_wear_orders: 1
        },
        items: [machineSummary]
      }
    };
  };
  api.coordinator.getWearRules = async (params) => {
    calls.push({ method: 'getWearRules', params });
    return { data: { items: [ruleFixture], total: 1, page: 1, per_page: 25 } };
  };
  api.coordinator.getMachineUsageWear = async (machineId, pagination) => {
    calls.push({ method: 'getMachineUsageWear', machineId, pagination });
    return { data: machineDetail };
  };
  api.coordinator.recordUsageReading = async (machineId, payload) => {
    calls.push({ method: 'recordUsageReading', machineId, payload });
    return { data: { reading: { ...historyActiveManual, id: 902 }, idempotent_replay: false } };
  };
  api.coordinator.voidUsageReading = async (readingId, reason) => {
    calls.push({ method: 'voidUsageReading', readingId, reason });
    return { data: { reading: { ...historyActiveManual, status: 'VOIDED', void_reason: reason } } };
  };
  api.coordinator.resetMachineWear = async (machineId, ruleId, reason) => {
    calls.push({ method: 'resetMachineWear', machineId, ruleId, reason });
    return { data: { order_cancelled: false, item_resolved: false } };
  };
  api.coordinator.triggerUsageWearOrder = async (machineId) => {
    calls.push({ method: 'triggerUsageWearOrder', machineId });
    return { data: { action: 'APPENDED', machine_id: machineId, appended: 1 } };
  };
  api.coordinator.cancelUsageWearOrder = async (orderId, reason) => {
    calls.push({ method: 'cancelUsageWearOrder', orderId, reason });
    return { data: { id: orderId, status: 'CANCELLED' } };
  };
  api.coordinator.createWearRule = async (payload) => {
    calls.push({ method: 'createWearRule', payload });
    return { data: { rule: { ...ruleFixture, id: 12, component_code: payload.component_code } } };
  };
  api.coordinator.updateWearRule = async (ruleId, payload) => {
    calls.push({ method: 'updateWearRule', ruleId, payload });
    return { data: { rule: { ...ruleFixture, id: ruleId, ...payload } } };
  };
  api.coordinator.exportUsageWearCsv = async (params) => {
    calls.push({ method: 'exportUsageWearCsv', params });
    return true;
  };
  api.coordinator.getZones = async () => {
    calls.push({ method: 'getZones' });
    return { data: { zones: [{ id: 9, code: 'ZONA-N', name: 'Zona Norte' }] } };
  };
  api.coordinator.getLocations = async () => {
    calls.push({ method: 'getLocations' });
    return { data: [{ id: 5, name: 'Sede Central', site_code: 'MAD-01' }] };
  };
  api.coordinator.getMachines = async () => {
    calls.push({ method: 'getMachines' });
    return { data: { machines: [{ id: 1, machine_code: 'VEND-MAD-0001', location_name: 'Sede Central', site_code: 'MAD-01' }] } };
  };

  const vm = buildVm();

  // ─────────────────────────────────────────────────────────────────────
  // 1. KPIs y perímetro
  // ─────────────────────────────────────────────────────────────────────
  console.log('--- 1. KPIs y perímetro de filtros ---');

  await vm.loadOverview();
  const overviewCall = calls.filter((call) => call.method === 'getUsageWearOverview').at(-1);
  assert(
    '1.1 La carga inicial no envía filtros vacíos',
    overviewCall && Object.keys(overviewCall.params).length === 0
  );
  assert(
    '1.2 Publica los cinco KPIs del parque',
    vm.safeKpis.monitored_machines === 3
      && vm.safeKpis.warning_components === 2
      && vm.safeKpis.critical_components === 1
      && vm.safeKpis.no_cycle_source_machines === 1
      && vm.safeKpis.open_usage_wear_orders === 1
  );
  assert(
    '1.3 La máquina llega con componentes y orden abierta',
    vm.items.length === 1
      && vm.items[0].components.length === 1
      && vm.openOrderFor(vm.items[0])?.order_code === 'UWM-2026-0077'
  );

  vm.filters.zone_id = 9;
  vm.filters.location_id = 5;
  vm.filters.machine_model_key = 'necta_korinto';
  vm.filters.wear_alert_stage = 'WARNING_90';
  vm.filters.no_cycle_source = true;
  vm.filters.q = 'korinto';
  await vm.loadOverview();
  const filteredCall = calls.filter((call) => call.method === 'getUsageWearOverview').at(-1);
  assert(
    '1.4 El perímetro viaja completo y no_cycle_source se serializa como 1',
    filteredCall?.params?.zone_id === 9
      && filteredCall?.params?.location_id === 5
      && filteredCall?.params?.machine_model_key === 'necta_korinto'
      && filteredCall?.params?.wear_alert_stage === 'WARNING_90'
      && filteredCall?.params?.no_cycle_source === '1'
      && filteredCall?.params?.q === 'korinto'
  );
  assert('1.5 El botón de limpiar solo se activa con perímetro', vm.hasActiveFilters === true);
  vm.resetFilters();
  assert(
    '1.6 Limpiar restaura el perímetro vacío',
    vm.filters.no_cycle_source === false
      && vm.filters.wear_alert_stage === ''
      && vm.hasActiveFilters === false
  );

  await vm.loadCatalogs();
  assert(
    '1.7 Zonas, sedes y máquinas alimentan los selectores',
    vm.zoneOptions.length === 1
      && vm.zoneOptions[0].id === 9
      && vm.locationOptions[0].id === 5
      && vm.machineOptions[0].id === 1
  );
  assert(
    '1.8 Las etapas y la sanidad se traducen a insignias y la tabla usa la más grave',
    vm.stageBadge('CRITICAL_100').label === 'Crítico al 100 %'
      && vm.stageBadge('NO_CYCLE_SOURCE').label === 'Sin fuente de ciclos'
      && vm.machineHighestStage({ components: [{ stage: 'OK' }, { stage: 'CRITICAL_100' }] }) === 'CRITICAL_100'
      && vm.machineHighestStage({ components: [{ stage: 'WARNING_90' }, { stage: 'DEFERRED_MANUAL_ONLY' }] }) === 'DEFERRED_MANUAL_ONLY'
  );

  const searchCallsBefore = calls.filter((call) => call.method === 'getUsageWearOverview').length;
  vm.filters.q = 'zzzz';
  vm.searchDebounceMs = 5;
  vm.scheduleSearch();
  await new Promise((resolve) => setTimeout(resolve, 30));
  const reactiveSearchCall = calls.filter((call) => call.method === 'getUsageWearOverview').at(-1);
  assert(
    '1.9 Escribir en el buscador dispara el filtro sin Enter ni cambio de foco',
    calls.filter((call) => call.method === 'getUsageWearOverview').length === searchCallsBefore + 1
      && reactiveSearchCall?.params?.q === 'zzzz'
  );
  vm.filters.q = '';
  vm.searchDebounceMs = 300;
  vm.cancelScheduledSearch();

  // ─────────────────────────────────────────────────────────────────────
  // 2. Reglas por modelo
  // ─────────────────────────────────────────────────────────────────────
  console.log('\n--- 2. CRUD de reglas por modelo ---');

  await vm.loadRules();
  const rulesCall = calls.filter((call) => call.method === 'getWearRules').at(-1);
  assert(
    '2.1 Las reglas se piden paginadas y quedan disponibles',
    rulesCall?.params?.page === 1
      && rulesCall?.params?.per_page === 25
      && vm.rules.length === 1
      && vm.rulesTotal === 1
  );

  vm.openRuleCreate();
  assert(
    '2.2 El alta parte con umbral 90 y sin modelo',
    vm.showRuleModal === true
      && vm.ruleForm.id === null
      && vm.ruleForm.warning_threshold_pct === 90
      && vm.ruleForm.machine_model === ''
  );
  await vm.submitRule();
  assert(
    '2.3 Un alta incompleta no llega al servidor',
    calls.filter((call) => call.method === 'createWearRule').length === 0
      && vm.ruleFormError !== ''
  );

  vm.ruleForm.machine_model = 'Necta Korinto';
  vm.ruleForm.component_code = 'filter';
  vm.ruleForm.component_name = 'Filtro antical';
  vm.ruleForm.cycle_limit = 30000;
  vm.ruleForm.max_interval_days = 365;
  vm.ruleForm.spare_part_id = '';
  vm.ruleForm.notes = 'Cambiar en cada mantenimiento de grupo.';
  await vm.submitRule();
  const createCall = calls.filter((call) => call.method === 'createWearRule').at(-1);
  assert(
    '2.4 El alta envía modelo, componente, límite, umbral y días',
    createCall?.payload?.machine_model === 'Necta Korinto'
      && createCall?.payload?.component_code === 'FILTER'
      && createCall?.payload?.cycle_limit === 30000
      && createCall?.payload?.warning_threshold_pct === 90
      && createCall?.payload?.max_interval_days === 365
      && vm.showRuleModal === false
  );

  vm.openRuleEdit(ruleFixture);
  assert(
    '2.5 La edición precarga la regla y conserva su id',
    vm.ruleForm.id === 11
      && vm.ruleForm.machine_model === 'Necta Korinto'
      && vm.ruleForm.cycle_limit === 50000
  );
  vm.ruleForm.cycle_limit = 52000;
  await vm.submitRule();
  const updateCall = calls.filter((call) => call.method === 'updateWearRule').at(-1);
  assert(
    '2.6 La edición actualiza la regla existente',
    updateCall?.ruleId === 11 && updateCall?.payload?.cycle_limit === 52000
  );

  const toggleBefore = calls.filter((call) => call.method === 'updateWearRule').length;
  await vm.toggleRule(ruleFixture);
  await vm.toggleRule({ ...ruleFixture, is_active: false });
  const toggleCalls = calls.filter((call) => call.method === 'updateWearRule').slice(toggleBefore);
  assert(
    '2.7 La baja es lógica y la reactivación usa el mismo PUT',
    toggleCalls.length === 2
      && toggleCalls[0]?.payload?.is_active === false
      && toggleCalls[1]?.payload?.is_active === true
  );

  // ─────────────────────────────────────────────────────────────────────
  // 3. Ficha, historial y acciones auditadas
  // ─────────────────────────────────────────────────────────────────────
  console.log('\n--- 3. Ficha de máquina e historial inmutable ---');

  await vm.openDetail(machineSummary);
  const detailCall = calls.filter((call) => call.method === 'getMachineUsageWear').at(-1);
  assert(
    '3.1 La ficha se pide por máquina y abre el modal',
    detailCall?.machineId === 1
      && detailCall?.pagination?.page === 1
      && vm.showDetailModal === true
      && vm.isLoadingDetail === false
  );
  assert(
    '3.2 La ficha conserva componentes, orden abierta e historial',
    vm.detail?.components?.length === 1
      && vm.detail?.open_order?.id === 77
      && vm.detail?.history?.length === 3
      && vm.historyTotal === 3
  );
  assert(
    '3.3 La emisión manual solo se ofrece con un componente en alerta',
    vm.canTriggerManual === true
      && CoordinatorUsageWearSubTab.template.includes('data-testid="usage-wear-trigger"')
  );
  assert(
    '3.4 Solo las lecturas MANUAL_* ACTIVE son anulables',
    vm.isManualActiveReading(historyActiveManual) === true
      && vm.isManualActiveReading(historyActiveDex) === false
      && vm.isManualActiveReading(historyVoidedManual) === false
  );

  vm.openVoid(historyActiveManual);
  vm.reasonText = 'Duplicado';
  assert('3.5 Un motivo corto no es válido', vm.reasonIsValid === false);
  vm.reasonText = 'Duplicado confirmado';
  assert('3.6 Un motivo sin tres bloques no es válido', vm.reasonBlocks < 3 && vm.reasonIsValid === false);
  const validVoidReason = 'Lectura duplicada detectada en la revisión del turno; se conserva la original y se anula esta captura.';
  vm.reasonText = validVoidReason;
  await vm.submitReason();
  const voidCall = calls.filter((call) => call.method === 'voidUsageReading').at(-1);
  assert(
    '3.7 La anulación es lógica y envía el motivo recortado',
    voidCall?.readingId === 901
      && voidCall?.reason === validVoidReason.trim()
      && vm.showReasonModal === false
      && vm.successMessage.includes('anulada')
  );

  vm.openReset(machineSummary.components[0]);
  vm.reasonText = 'Reseteo tras sustituir el grupo de café y validar el contador con el técnico de zona.';
  await vm.submitReason();
  const resetCall = calls.filter((call) => call.method === 'resetMachineWear').at(-1);
  assert(
    '3.8 El reseteo manual usa máquina, regla y motivo auditado',
    resetCall?.machineId === 1
      && resetCall?.ruleId === 11
      && resetCall?.reason.includes('sustituir el grupo')
  );

  vm.openCancel(machineSummary.open_order);
  assert('3.9 Una orden programada se puede cancelar', vm.canCancelOrder(machineSummary.open_order) === true);
  vm.reasonText = 'Cancelación manual acordada con el cliente porque la máquina se traslada de sede esta semana.';
  await vm.submitReason();
  const cancelCall = calls.filter((call) => call.method === 'cancelUsageWearOrder').at(-1);
  assert(
    '3.10 La cancelación lógica exige y envía el motivo',
    cancelCall?.orderId === 77
      && cancelCall?.reason.includes('traslada de sede')
  );

  await vm.triggerManual();
  const triggerCall = calls.filter((call) => call.method === 'triggerUsageWearOrder').at(-1);
  assert(
    '3.11 La emisión manual se pide para la máquina abierta',
    triggerCall?.machineId === 1 && vm.successMessage.includes('Añadidos 1')
  );

  // ─────────────────────────────────────────────────────────────────────
  // 4. Lectura manual de Coordinación
  // ─────────────────────────────────────────────────────────────────────
  console.log('\n--- 4. Lectura manual de Coordinación ---');

  vm.openReading();
  assert(
    '4.1 La lectura parte de la máquina abierta y una captura local',
    vm.showReadingModal === true
      && vm.readingForm.machine_id === 1
      && typeof vm.readingForm.captured_at === 'string'
      && vm.readingForm.captured_at.includes('T')
  );
  await vm.submitReading();
  assert(
    '4.2 Un contador vacío no llega al servidor',
    calls.filter((call) => call.method === 'recordUsageReading').length === 0
      && vm.readingError !== ''
  );

  vm.readingForm.counter_value = 1200;
  vm.readingForm.is_counter_reset = true;
  vm.readingForm.counter_reset_notes = 'Corto';
  await vm.submitReading();
  assert(
    '4.3 Un reseteo sin motivo reforzado queda bloqueado',
    calls.filter((call) => call.method === 'recordUsageReading').length === 0
      && vm.readingError.includes('20')
  );

  vm.readingForm.counter_value = 46320;
  vm.readingForm.is_counter_reset = false;
  vm.readingForm.counter_reset_notes = '';
  vm.readingForm.notes = 'Contador leído durante la revisión de la consola.';
  vm.readingForm.captured_at = '2026-11-25T10:15';
  await vm.submitReading();
  const readingCall = calls.filter((call) => call.method === 'recordUsageReading').at(-1);
  assert(
    '4.4 La lectura envía contador, captura, notas e idempotencia',
    readingCall?.machineId === 1
      && readingCall?.payload?.counter_value === 46320
      && readingCall?.payload?.captured_at === '2026-11-25T10:15'
      && readingCall?.payload?.notes === 'Contador leído durante la revisión de la consola.'
      && typeof readingCall?.payload?.client_mutation_id === 'string'
      && vm.showReadingModal === false
  );

  // ─────────────────────────────────────────────────────────────────────
  // 5. CSV, montaje y rutas canónicas
  // ─────────────────────────────────────────────────────────────────────
  console.log('\n--- 5. CSV, montaje y rutas canónicas ---');

  vm.filters.zone_id = 9;
  vm.filters.wear_alert_stage = 'CRITICAL_100';
  await vm.exportCsv();
  const exportCall = calls.filter((call) => call.method === 'exportUsageWearCsv').at(-1);
  assert(
    '5.1 El CSV hereda el perímetro filtrado',
    exportCall?.params?.zone_id === 9
      && exportCall?.params?.wear_alert_stage === 'CRITICAL_100'
  );

  assert(
    '5.2 La pestaña Preventivo registra la sub-vista y su botón',
    CoordinatorDashboardView.components.CoordinatorUsageWearSubTab === CoordinatorUsageWearSubTab
      && CoordinatorDashboardView.template.includes('data-testid="subtab-preventive-usage-wear"')
      && CoordinatorDashboardView.template.includes("activePreventiveSubTab === 'usage-wear'")
      && CoordinatorDashboardView.template.includes('<CoordinatorUsageWearSubTab')
  );

  Object.assign(api.coordinator, realCoordinatorApi);
  const paths = [];
  const originalRequest = api.request;
  const originalDownloadFile = api.downloadFile;
  api.request = async (path, options = {}) => {
    paths.push({ method: options.method || 'GET', path });
    return { data: {} };
  };
  api.downloadFile = async (endpoint, filename, params = {}) => {
    paths.push({ method: 'DOWNLOAD', path: endpoint, filename, params });
    return true;
  };

  await api.coordinator.getWearRules({ is_active: true });
  await api.coordinator.createWearRule({ component_code: 'FILTER' });
  await api.coordinator.updateWearRule(11, { cycle_limit: 52000 });
  await api.coordinator.getUsageWearOverview({ zone_id: 9 });
  await api.coordinator.getMachineUsageWear(1, { page: 1 });
  await api.coordinator.recordUsageReading(1, { counter_value: 46320 });
  await api.coordinator.voidUsageReading(901, 'motivo');
  await api.coordinator.resetMachineWear(1, 11, 'motivo');
  await api.coordinator.triggerUsageWearOrder(1);
  await api.coordinator.cancelUsageWearOrder(77, 'motivo');
  await api.coordinator.exportUsageWearCsv({ zone_id: 9 });

  api.request = originalRequest;
  api.downloadFile = originalDownloadFile;

  assert(
    '5.3 Las rutas de reglas y overview usan los paths canónicos',
    paths.some((entry) => entry.method === 'GET' && entry.path.startsWith('/coordinator/wear-rules?'))
      && paths.some((entry) => entry.method === 'POST' && entry.path === '/coordinator/wear-rules')
      && paths.some((entry) => entry.method === 'PUT' && entry.path === '/coordinator/wear-rules/11')
      && paths.some((entry) => entry.method === 'GET' && entry.path.startsWith('/coordinator/usage-wear/overview?'))
  );
  assert(
    '5.4 Las rutas de ficha, lectura y acciones canónicas están cableadas',
    paths.some((entry) => entry.method === 'GET' && entry.path.startsWith('/coordinator/machines/1/usage-wear?'))
      && paths.some((entry) => entry.method === 'POST' && entry.path === '/coordinator/machines/1/usage-readings')
      && paths.some((entry) => entry.method === 'POST' && entry.path === '/coordinator/usage-readings/901/void')
      && paths.some((entry) => entry.method === 'POST' && entry.path === '/coordinator/machines/1/wear/11/reset')
      && paths.some((entry) => entry.method === 'POST' && entry.path === '/coordinator/machines/1/usage-wear/trigger')
      && paths.some((entry) => entry.method === 'POST' && entry.path === '/coordinator/usage-wear/orders/77/cancel')
      && paths.some((entry) => entry.method === 'DOWNLOAD' && entry.path === '/coordinator/usage-wear/export-csv' && entry.filename === 'usage-wear.csv')
  );

  // ─────────────────────────────────────────────────────────────────────
  // 6. Diseño y responsive
  // ─────────────────────────────────────────────────────────────────────
  console.log('\n--- 6. Sistema de diseño y responsive ---');

  const source = readFileSync(
    fileURLToPath(new URL('../../public/assets/js/components/CoordinatorUsageWearSubTab.js', import.meta.url)),
    'utf8'
  );
  assert(
    '6.1 Usa tokens de diseño y no colores hexadecimales',
    !/#[0-9a-fA-F]{3,6}\b/.test(source) && (source.match(/var\(--/g) || []).length >= 20
  );
  assert(
    '6.2 Las tablas anchas viven en contenedores con scroll propio',
    CoordinatorUsageWearSubTab.template.includes('data-testid="usage-wear-machines-wrapper"')
      && CoordinatorUsageWearSubTab.template.includes('data-testid="usage-wear-components-wrapper"')
      && CoordinatorUsageWearSubTab.template.includes('data-testid="usage-wear-history-wrapper"')
      && CoordinatorUsageWearSubTab.template.includes('data-testid="usage-wear-rules-wrapper"')
      && (source.match(/overflow-x: auto/g) || []).length >= 4
  );
  assert(
    '6.3 KPIs y formularios usan rejillas auto-ajustables',
    (source.match(/repeat\(auto-fit, minmax\(1[45]0px, 1fr\)\)/g) || []).length >= 3
  );
  assert(
    '6.4 No introduce dependencias externas',
    !/from\s+['"](?!\.\.?\/)/.test(source) && !source.includes('axios') && !source.includes('lodash')
  );
  assert(
    '6.5 La ficha expone las acciones y el historial con testids estables',
    CoordinatorUsageWearSubTab.template.includes('data-testid="usage-wear-detail-body"')
      && CoordinatorUsageWearSubTab.template.includes('data-testid="usage-wear-reading-open"')
      && CoordinatorUsageWearSubTab.template.includes('data-testid="usage-wear-cancel"')
      && CoordinatorUsageWearSubTab.template.includes('data-testid="usage-wear-reason-confirm"')
      && CoordinatorUsageWearSubTab.template.includes("data-testid=\"'usage-wear-void-' + reading.id\"")
  );

  const stylesSource = readFileSync(
    fileURLToPath(new URL('../../public/assets/css/styles.css', import.meta.url)),
    'utf8'
  );
  const tableRule = stylesSource.match(/\.vg-table\s*\{([^}]*)\}/);
  const tableCellRule = stylesSource.match(/\.vg-table th,\s*\.vg-table td\s*\{([^}]*)\}/);
  assert(
    '6.6 La tabla compartida ocupa el ancho y sus celdas tienen padding',
    /width:\s*100%/.test(tableRule?.[1] || '')
      && /padding:\s*10px 12px/.test(tableCellRule?.[1] || '')
  );
  assert(
    '6.7 El buscador escucha la escritura y mantiene Enter/change como aplicación inmediata',
    source.includes('@input="scheduleSearch"')
      && source.includes('@keyup.enter="applySearch"')
      && source.includes('@change="applySearch"')
  );

  console.log('\n======================================================================');
  console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
  console.log(failures === 0 ? ' RESULTADO: 100% EN VERDE.' : ' RESULTADO: FALLOS EN LA CONSOLA DE DESGASTE.');
  console.log('======================================================================\n');

  if (failures > 0) process.exitCode = 1;
}

try {
  await run();
} catch (error) {
  console.error(`\n[FATAL] ${error?.stack || error}`);
  process.exitCode = 1;
} finally {
  Object.assign(api.coordinator, realCoordinatorApi);
}
