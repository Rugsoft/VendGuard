/**
 * VendGuard - Frontend Test Suite (site_service_history_tab.test.mjs)
 *
 * Certifica la pestaña «Histórico y Albaranes» del Portal de Sede (Módulo 43):
 *   1. Mes `YYYY-MM`, carga de listado y resumen, y filtros canónicos.
 *   2. Cinco KPI, banner sanitario Art. II, etiquetas L1 y CANCELLED.
 *   3. Conmutador `month=all` sin perder el resumen del mes.
 *   4. Guarda contra respuestas viejas (QA-4) y paginación real.
 *   5. Albarán A4 con `audience="site"` y botón de hoja previa en la tarjeta.
 *   6. Informe mensual A4 con avisos de perfiles mixtos y truncado a 200.
 *   7. Integración en `LocationPortalView`, pines del Service Worker v40 y
 *      coordinación de impresión sin literales hexadecimales.
 *
 * Dogma Vanilla: Node.js ESM nativo, sin dependencias externas ni red.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear()
};

globalThis.document = { documentElement: {} };
let printCalls = 0;
globalThis.window = {
  location: { search: '', href: 'http://localhost/' },
  print: () => { printCalls++; },
  getComputedStyle: () => ({ getPropertyValue: () => '' })
};

import { api } from '../../public/assets/js/api.js';
import { LocationServiceHistoryTab } from '../../public/assets/js/components/LocationServiceHistoryTab.js';
import { SiteMonthlySlaReportModal } from '../../public/assets/js/components/SiteMonthlySlaReportModal.js';
import { ServiceSheetModal } from '../../public/assets/js/components/ServiceSheetModal.js';
import { MachineCard } from '../../public/assets/js/components/MachineCard.js';
import { LocationPortalView } from '../../public/assets/js/views/LocationPortalView.js';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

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

function read(relative) {
  return readFileSync(fileURLToPath(new URL(`../../${relative}`, import.meta.url)), 'utf8');
}

const historyTabSource = read('public/assets/js/components/LocationServiceHistoryTab.js');
const reportModalSource = read('public/assets/js/components/SiteMonthlySlaReportModal.js');
const portalSource = read('public/assets/js/views/LocationPortalView.js');
const machineCardSource = read('public/assets/js/components/MachineCard.js');
const serviceSheetSource = read('public/assets/js/components/ServiceSheetModal.js');
const satisfactionSurveySource = read('public/assets/js/components/SatisfactionSurveyModal.js');
const swSource = read('public/sw.js');
const cssSource = read('public/assets/css/service-sheet.css');

function buildHistory() {
  const item = (overrides) => ({
    incident_id: 1,
    ticket_code: 'INC-SHV-0001',
    machine_id: 11,
    machine_code: 'SEDE-A1',
    machine_model: 'VendMax 500',
    machine_type: 'PERISHABLE_FOOD',
    machine_is_active: true,
    category: 'TEMPERATURE_COLD',
    category_label: 'Cadena de frío',
    urgency: 'CRITICAL',
    status: 'RESOLVED',
    status_label: 'Resuelta',
    in_warranty_window: true,
    dispatch_level: 'L2_SAT',
    is_level1_restocker: false,
    description: 'Avería de temperatura en el módulo de frío.',
    resolution_diagnosis: 'Termostato descalibrado.',
    resolution_action: 'Calibración y prueba de estabilidad térmica.',
    cancellation_notice: null,
    technician_alias: 'Servicio Técnico Oficial · Operador #07',
    sla_tier: 'STANDARD',
    sla_tier_label: 'Estándar',
    is_cold_chain_risk: true,
    effective_sla_target_minutes: 240,
    net_resolution_seconds: 5400,
    pending_info_seconds: 0,
    sla_outcome: 'BREACHED',
    created_at: '2026-12-03 08:00:00+01',
    resolved_at: '2026-12-03 09:30:00+01',
    closed_at: null,
    cancelled_at: null,
    effective_activity_at: '2026-12-03 09:30:00+01',
    can_open_service_sheet: true,
    has_current_service_sheet: true,
    service_sheet_signed: true,
    service_sheet_absent: false,
    service_sheets_count: 1,
    ...overrides
  });

  return {
    filters: { month: '2026-12', machine_id: null, status: null, sla_outcome: null, q: null, page: 1, per_page: 20 },
    available_filters: {
      machines: [
        { id: 11, code: 'SEDE-A1', model: 'VendMax 500', is_active: true },
        { id: 12, code: 'SEDE-B2', model: 'SnackPro', is_active: false }
      ],
      available_months: [
        { value: '2026-12', label: 'Diciembre 2026' },
        { value: '2026-11', label: 'Noviembre 2026' }
      ],
      statuses: ['RESOLVED', 'CLOSED', 'CANCELLED'],
      sla_outcomes: ['COMPLIANT', 'BREACHED', 'NOT_APPLICABLE']
    },
    pagination: { page: 1, per_page: 20, total: 21, total_pages: 2 },
    items: [
      item({}),
      item({
        incident_id: 2,
        ticket_code: 'INC-SHV-0002',
        machine_id: 12,
        machine_code: 'SEDE-B2',
        machine_type: 'SNACKS',
        machine_is_active: false,
        category: 'OTHER',
        urgency: 'LOW',
        status: 'CANCELLED',
        status_label: 'Cancelada',
        dispatch_level: 'L1_RESTOCKER',
        is_level1_restocker: true,
        cancellation_notice: 'Actuación cancelada · No computa en SLA',
        technician_alias: 'Servicio de Reposición · Operador #03',
        is_cold_chain_risk: false,
        effective_sla_target_minutes: null,
        net_resolution_seconds: null,
        sla_outcome: 'NOT_APPLICABLE',
        resolved_at: null,
        cancelled_at: '2026-12-04 10:00:00+01',
        effective_activity_at: '2026-12-04 10:00:00+01',
        can_open_service_sheet: false,
        has_current_service_sheet: false,
        service_sheet_signed: null,
        service_sheets_count: 0
      })
    ]
  };
}

function buildSummary() {
  return {
    month: '2026-12',
    month_label: 'diciembre de 2026',
    location: { id: 1, site_code: 'SEDE-01', name: 'Sede Uno', address: 'Calle Uno 1', sla_tier: 'STANDARD', sla_tier_label: 'Estándar' },
    summary: {
      resolved_total: 12,
      cancelled_total: 1,
      sla_compliant_count: 9,
      sla_breached_count: 3,
      sla_compliance_pct: 75,
      avg_net_mttr_seconds: 5400,
      cold_chain_total: 4,
      cold_chain_compliant_count: 3,
      cold_chain_breached_count: 1,
      cold_chain_compliance_pct: 75,
      has_cold_chain_alert: true,
      sat_resolved_total: 12,
      signed_sheets_count: 8,
      attested_absence_sheets_count: 2,
      mixed_sla_tiers_in_month: true
    }
  };
}

function buildReport() {
  const summary = buildSummary();
  return {
    generated_at: '2026-12-13 10:00:00+01',
    month: '2026-12',
    month_label: 'diciembre de 2026',
    location: summary.location,
    ...summary.summary,
    summary: summary.summary,
    by_machine: [
      {
        machine_id: 11,
        machine_code: 'SEDE-A1',
        machine_model: 'VendMax 500',
        machine_type: 'PERISHABLE_FOOD',
        machine_is_active: true,
        resolved_count: 4,
        compliant_count: 3,
        breached_count: 1,
        compliance_pct: 75,
        avg_net_mttr_seconds: 5400,
        cold_chain_breached_count: 1
      }
    ],
    interventions_limit: 200,
    interventions_total: 201,
    interventions_truncated: true,
    interventions: [
      {
        incident_id: 2,
        ticket_code: 'INC-SHV-0002',
        machine_code: 'SEDE-B2',
        status: 'CANCELLED',
        status_label: 'Cancelada',
        dispatch_level: 'L1_RESTOCKER',
        is_level1_restocker: true,
        technician_alias: 'Servicio de Reposición · Operador #03',
        effective_activity_at: '2026-12-04 10:00:00+01',
        resolved_at: null,
        cancelled_at: '2026-12-04 10:00:00+01',
        effective_sla_target_minutes: null,
        net_resolution_seconds: null,
        sla_outcome: 'NOT_APPLICABLE',
        cancellation_notice: 'Actuación cancelada · No computa en SLA'
      }
    ]
  };
}

const calls = [];
const realApi = {
  getServiceHistory: api.site.getServiceHistory,
  getMonthlySlaSummary: api.site.getMonthlySlaSummary,
  getMonthlySlaReport: api.site.getMonthlySlaReport
};

function installApi({ history = buildHistory(), summary = buildSummary(), report = buildReport() } = {}) {
  calls.length = 0;
  api.site.getServiceHistory = async (params) => {
    calls.push({ method: 'history', params });
    return { success: true, data: history };
  };
  api.site.getMonthlySlaSummary = async (month) => {
    calls.push({ method: 'summary', month });
    return { success: true, data: summary };
  };
  api.site.getMonthlySlaReport = async (month) => {
    calls.push({ method: 'report', month });
    return { success: true, data: report };
  };
}

function restoreApi() {
  api.site.getServiceHistory = realApi.getServiceHistory;
  api.site.getMonthlySlaSummary = realApi.getMonthlySlaSummary;
  api.site.getMonthlySlaReport = realApi.getMonthlySlaReport;
}

function buildInstance() {
  const instance = { ...LocationServiceHistoryTab.data() };
  Object.assign(instance, LocationServiceHistoryTab.methods);

  for (const [key, getter] of Object.entries(LocationServiceHistoryTab.computed)) {
    Object.defineProperty(instance, key, { configurable: true, get: getter });
  }

  instance.$nextTick = async () => {};
  return instance;
}

async function runTests() {
  console.log('======================================================================');
  console.log(' VendGuard: Frontend Test Suite - SiteServiceHistoryTab');
  console.log('======================================================================\n');

  // ───────────────────────────────────────────────────────────────────────
  // 1. Mes, carga, resumen y filtros
  // ───────────────────────────────────────────────────────────────────────
  console.log('--- 1. Mes, carga y filtros canónicos ---');

  installApi();
  const component = buildInstance();

  assert(
    '1.1 El mes por defecto es YYYY-MM y la página arranca en 1 con 20 filas',
    /^\d{4}-\d{2}$/.test(component.filters.month)
      && component.filters.page === 1
      && component.filters.per_page === 20
  );

  await component.loadHistory();

  assert(
    '1.2 La carga pide listado y resumen del mismo mes',
    calls.length === 2
      && calls[0].method === 'history'
      && calls[0].params.month === component.filters.month
      && calls[0].params.page === 1
      && calls[0].params.per_page === 20
      && calls[1].method === 'summary'
      && calls[1].month === component.filters.month
  );
  assert('1.3 El listado guarda filas, paginación y catálogos', component.items.length === 2 && component.total === 21 && component.pageCount === 2);
  assert('1.4 El resumen alimenta las cinco KPI', component.summary.resolved_total === 12 && component.summaryCards.length === 5);

  calls.length = 0;
  component.filters.q = '';
  component.filters.machine_id = '';
  component.filters.status = '';
  component.filters.sla_outcome = '';
  await component.applyFilters();

  assert(
    '1.5 Los filtros vacíos no viajan y Aplicar vuelve a la página 1',
    calls[0]?.params
      && !('q' in calls[0].params)
      && !('machine_id' in calls[0].params)
      && !('status' in calls[0].params)
      && !('sla_outcome' in calls[0].params)
      && calls[0].params.page === 1
  );
  assert(
    '1.6 El selector de máquinas distingue las bajas lógicas',
    component.machineOptions.some((option) => option.value === 12 && option.label.includes('(Baja)'))
  );
  assert(
    '1.6b El selector de mes consume available_months del backend',
    component.monthOptions.length === 2
      && component.monthOptions.some((option) => option.value === '2026-11')
  );

  calls.length = 0;
  component.filters.machine_id = 12;
  component.filters.status = 'CANCELLED';
  component.filters.sla_outcome = 'NOT_APPLICABLE';
  component.filters.q = '  SEDE-B2  ';
  await component.applyFilters();

  assert(
    '1.7 Los filtros elegidos viajan normalizados',
    calls[0]?.params.machine_id === 12
      && calls[0].params.status === 'CANCELLED'
      && calls[0].params.sla_outcome === 'NOT_APPLICABLE'
      && calls[0].params.q === 'SEDE-B2'
  );

  // ───────────────────────────────────────────────────────────────────────
  // 2. KPI, alerta sanitaria y etiquetas
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 2. KPI, alerta sanitaria y etiquetas ---');

  assert(
    '2.1 Las cinco KPI publican actuaciones, SLA, MTTR, frío y albaranes',
    component.summaryCards.map((card) => card.key).join(',') === 'resolved,sla,mttr,cold,sheets'
  );
  assert(
    '2.2 El cumplimiento y el MTTR se formatean en castellano',
    component.summaryCards.find((card) => card.key === 'sla').value === '75,00 %'
      && component.summaryCards.find((card) => card.key === 'mttr').value === '1 h 30 min'
  );
  assert(
    '2.3 Un porcentaje sin denominador se declara con raya',
    (() => {
      const empty = buildInstance();
      empty.summary = { ...buildSummary().summary, sla_compliance_pct: null, cold_chain_compliance_pct: null, avg_net_mttr_seconds: null };
      return empty.summaryCards.find((card) => card.key === 'sla').value === '—'
        && empty.summaryCards.find((card) => card.key === 'mttr').value === '—';
    })()
  );
  assert(
    '2.4 El banner sanitario solo se enciende con incumplimiento de frío (Art. II)',
    component.hasColdChainAlert === true
      && LocationServiceHistoryTab.template.includes('data-testid="history-cold-chain-banner"')
      && (() => {
        const clean = buildInstance();
        clean.summary = { ...buildSummary().summary, cold_chain_breached_count: 0, has_cold_chain_alert: false };
        return clean.hasColdChainAlert === false;
      })()
  );
  assert(
    '2.5 Las filas L1 y canceladas se rotulan sin motivo interno',
    component.dispatchLabel(component.items[1]) === 'Reposición L1'
      && component.statusLabel(component.items[1]) === 'Cancelada'
      && component.cancellationNotice(component.items[1]).includes('No computa en SLA')
  );
  assert(
    '2.6 La actividad con offset corto +00 usa el formateador compartido',
    (() => {
      const formatted = LocationServiceHistoryTab.methods.formatDateTime.call({}, '2026-12-14 08:26:53+00');
      return formatted !== '—' && !formatted.includes('+00') && !formatted.includes('2026-');
    })()
  );

  // ───────────────────────────────────────────────────────────────────────
  // 3. Conmutador de todos los meses, guarda de respuestas y paginación
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 3. Mes completo, respuestas viejas y paginación ---');

  const beforeAllMonths = component.summary.resolved_total;
  calls.length = 0;
  await component.setIncludeAllMonths(true);

  assert(
    '3.1 «Incluir todos los meses» pide month=all y conserva el resumen del mes',
    calls[0]?.params.month === 'all'
      && component.includeAllMonths === true
      && component.summary.resolved_total === beforeAllMonths
  );

  calls.length = 0;
  await component.setIncludeAllMonths(false);
  assert('3.2 Al desactivar el conmutador vuelve al mes elegido', calls[0]?.params.month === component.filters.month);

  const realHistory = api.site.getServiceHistory;
  let resolveSlow;
  let resolveFast;
  const racing = buildInstance();

  try {
    api.site.getServiceHistory = (params) => new Promise((resolve) => {
      const data = buildHistory();
      if (params.page === 1) {
        resolveSlow = () => resolve({ success: true, data: { ...data, items: [data.items[0]] } });
        return;
      }
      resolveFast = () => resolve({ success: true, data: { ...data, pagination: { ...data.pagination, page: 2, total_pages: 3 }, items: [data.items[1]] } });
    });

    const first = racing.loadHistory();
    racing.filters.page = 2;
    const second = racing.loadHistory();
    resolveFast();
    await second;
    resolveSlow();
    await first;
  } finally {
    api.site.getServiceHistory = realHistory;
  }

  assert(
    '3.3 Una respuesta vieja no pisa la página nueva (QA-4)',
    racing.items[0].ticket_code === 'INC-SHV-0002'
      && racing.loading === false
      && racing.filters.page === 2
  );

  const paged = buildInstance();
  paged.items = buildHistory().items;
  paged.total = 21;
  paged.totalPages = 2;
  calls.length = 0;
  installApi();
  await paged.nextPage();
  assert('3.4 La paginación avanza y retrocede dentro del total', paged.filters.page === 2 && calls[0].params.page === 2);
  await paged.previousPage();
  assert('3.5 La página anterior vuelve a la 1', paged.filters.page === 1 && calls[1].params.page === 1);

  // ───────────────────────────────────────────────────────────────────────
  // 4. Albarán A4 y hoja previa
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 4. Albarán A4 y hoja previa ---');

  component.openServiceSheet(component.items[0]);
  assert(
    '4.1 El botón del albarán solo abre expedientes con hoja disponible',
    component.showSheetModal === true && component.selectedSheetIncidentId === 1
  );
  assert(
    '4.2 El albarán del portal se monta con audience="site"',
    LocationServiceHistoryTab.template.includes('audience="site"')
      && LocationServiceHistoryTab.template.includes(':incident-id="selectedSheetIncidentId"')
      && LocationServiceHistoryTab.template.includes(':disabled="!row.can_open_service_sheet"')
  );
  assert(
    '4.3 El modal de servicio resuelve el cliente de sede',
    ServiceSheetModal.methods.clientFor('site') === api.site
  );
  assert(
    '4.4 La tarjeta ofrece «Albarán anterior» solo con hoja previa (QA-1)',
    MachineCard.template.includes('data-testid="btn-machine-previous-sheet"')
      && MachineCard.template.includes('v-if="hasPreviousServiceSheet"')
      && MachineCard.emits.includes('previous-sheet')
      && MachineCard.computed.hasPreviousServiceSheet.call({
        activeIncident: { has_previous_service_sheet: true }
      }) === true
  );

  // ───────────────────────────────────────────────────────────────────────
  // 5. Informe mensual A4, avisos e impresión
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 5. Informe mensual A4 ---');

  calls.length = 0;
  installApi();
  await component.openReport();

  assert(
    '5.1 El informe se pide para el mes del resumen y se abre el modal',
    calls[0]?.method === 'report'
      && calls[0].month === component.filters.month
      && component.report?.interventions_total === 201
      && component.showReportModal === true
  );
  assert(
    '5.2 El modal declara perfiles mixtos y truncado a 200',
    SiteMonthlySlaReportModal.template.includes('data-testid="report-mixed-tier-warning"')
      && SiteMonthlySlaReportModal.template.includes('data-testid="report-truncated-warning"')
      && SiteMonthlySlaReportModal.computed.hasMixedTiers.call(buildReport()) === true
      && SiteMonthlySlaReportModal.computed.isTruncated.call(buildReport()) === true
  );
  assert(
    '5.3 El informe publica las tablas por máquina y de intervenciones',
    SiteMonthlySlaReportModal.template.includes('data-testid="report-by-machine-table"')
      && SiteMonthlySlaReportModal.template.includes('data-testid="report-interventions-table"')
      && SiteMonthlySlaReportModal.template.includes('data-testid="report-print"')
  );

  printCalls = 0;
  SiteMonthlySlaReportModal.methods.print.call({});
  assert('5.4 Imprimir delega en window.print()', printCalls === 1);

  // ───────────────────────────────────────────────────────────────────────
  // 6. Integración, PWA y sistema de diseño
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 6. Integración, PWA y diseño ---');

  assert(
    '6.1 LocationPortalView registra la cuarta pestaña y su componente',
    LocationPortalView.components?.LocationServiceHistoryTab === LocationServiceHistoryTab
      && LocationPortalView.template.includes('data-testid="location-portal-tab-history"')
      && LocationPortalView.template.includes('Histórico y Albaranes')
      && LocationPortalView.template.includes('<VgIcon name="clock"')
      && LocationPortalView.template.includes('<LocationServiceHistoryTab />')
  );
  assert(
    '6.2 El portal abre el albarán desde la tarjeta con audience="site"',
    portalSource.includes('onPreviousServiceSheet')
      && portalSource.includes('previous-sheet="onPreviousServiceSheet"')
      && LocationPortalView.components?.ServiceSheetModal === ServiceSheetModal
  );
  assert(
    '6.3 El Service Worker precachea los dos componentes y sube a v40',
    swSource.includes('/assets/js/components/LocationServiceHistoryTab.js')
      && swSource.includes('/assets/js/components/SiteMonthlySlaReportModal.js')
      && /const CACHE_NAME = 'vendguard-app-shell-v50'/.test(swSource)
  );
  assert(
    '6.4 La impresión A4 cubre el informe y no deja páginas en blanco',
    cssSource.includes('.vg-sla-report__paper')
      && cssSource.includes('@media print')
      && cssSource.includes('.vg-sla-report__paper * {')
      && /\.vg-modal-backdrop:has\(:is\(\.vg-service-sheet__paper, \.vg-sla-report__paper\)\)/.test(cssSource)
  );
  assert(
    '6.5 Los componentes nuevos no introducen literales hexadecimales',
    !/#[0-9a-fA-F]{3,8}\b/.test(historyTabSource)
      && !/#[0-9a-fA-F]{3,8}\b/.test(reportModalSource)
  );
  assert(
    '6.6 Los marcadores data-testid del contrato están presentes',
    [
      'location-service-history-tab',
      'history-month-select',
      'history-kpi-cards',
      'history-cold-chain-banner',
      'history-all-months',
      'btn-monthly-sla-report',
      'history-filter-machine',
      'history-filter-status',
      'history-filter-sla',
      'history-filter-q',
      'history-apply-filters',
      'history-table',
      'history-pagination',
      'site-monthly-sla-report-modal',
      'btn-machine-previous-sheet'
    ].every((testId) => historyTabSource.includes(`data-testid="${testId}"`)
      || reportModalSource.includes(`data-testid="${testId}"`)
      || machineCardSource.includes(`data-testid="${testId}"`))
  );
  assert(
    '6.7 El albarán conserva el selector de visitas históricas',
    serviceSheetSource.includes('data-testid="service-sheet-selector"')
      && serviceSheetSource.includes('history.length > 1')
  );
  assert(
    '6.8 Histórico e informe usan <VgIcon> y quedan en 0 emojis ejecutables',
    Boolean(LocationServiceHistoryTab.components?.VgIcon)
      && Boolean(SiteMonthlySlaReportModal.components?.VgIcon)
      && historyTabSource.includes('<VgIcon name="printer"')
      && historyTabSource.includes('<VgIcon name="file-text"')
      && historyTabSource.includes('<VgIcon name="thermometer"')
      && reportModalSource.includes('<VgIcon name="printer"')
      && reportModalSource.includes('<VgIcon name="alert-triangle"')
      && !/\p{Extended_Pictographic}|★|✕|✓|✗|✘/u.test(historyTabSource)
      && !/\p{Extended_Pictographic}|★|✕|✓|✗|✘/u.test(reportModalSource)
  );
  assert(
    '6.9 Histórico e informe adoptan primitivas M45 preservando A4 y window.print()',
    historyTabSource.includes('vg-subtab-header')
      && historyTabSource.includes('vg-table-wrap')
      && historyTabSource.includes('vg-table')
      && historyTabSource.includes('vg-num')
      && historyTabSource.includes('vg-empty-state')
      && reportModalSource.includes('vg-inline-note')
      && reportModalSource.includes('Imprimir / guardar como PDF')
      && reportModalSource.includes('window.print()')
      && !/#[0-9a-fA-F]{3,8}\b/.test(historyTabSource)
      && !/#[0-9a-fA-F]{3,8}\b/.test(reportModalSource)
  );
  assert(
    '6.10 El informe conserva data-testid="report-print" y la hoja A4 de service-sheet.css',
    SiteMonthlySlaReportModal.template.includes('data-testid="report-print"')
      && SiteMonthlySlaReportModal.template.includes('vg-sla-report__paper')
      && cssSource.includes('.vg-sla-report__paper')
  );
  assert(
    '6.11 La encuesta CSAT usa VgIcon star activo y .vg-textarea (QA-12)',
    satisfactionSurveySource.includes('<VgIcon name="star" size="sm"')
      && satisfactionSurveySource.includes('vg-csat-star--active')
      && satisfactionSurveySource.includes('value <= rating')
      && satisfactionSurveySource.includes('class="vg-textarea"')
      && !/\p{Extended_Pictographic}|★/u.test(satisfactionSurveySource)
  );
  assert(
    '6.12 H-50-QA-04: el título «Histórico de actuaciones y SLA» usa <h2> y elimina el salto H1 → H3',
    historyTabSource.includes('<h2 class="vg-sla-history__title vg-subtab-title">')
      && !historyTabSource.includes('<h3 class="vg-sla-history__title')
  );

  console.log('\n======================================================================');
  if (failures === 0) {
    console.log(` RESULTADO: ¡TODAS LAS PRUEBAS PASARON (${assertions} aserciones, 0 fallos)!`);
    console.log(' PESTAÑA DE HISTÓRICO Y ALBARANES VERIFICADA.');
  } else {
    console.error(` RESULTADO: ${failures} PRUEBA(S) FALLIDA(S) de ${assertions} evaluadas.`);
  }
  console.log('======================================================================\n');

  if (failures > 0) {
    process.exit(1);
  }
}

runTests()
  .catch((error) => {
    console.error('Error fatal en ejecución de tests:', error);
    process.exit(1);
  })
  .finally(() => {
    restoreApi();
  });
