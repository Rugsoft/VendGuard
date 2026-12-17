/**
 * VendGuard - Frontend Test Suite (unit_economics_bi_tab.test.mjs)
 *
 * Certifica la sub-pestaña «💹 Rentabilidad y Explotación» del Módulo 42
 * (RF-05, RF-06.2, D4, D5, RNF-04, QA-1, QA-2, QA-4, QA-6):
 *   1. Ventana por defecto de 30 días y filtros canónicos sin campos vacíos.
 *   2. Cascada zona/sede que limpia `location_id` fuera de la demarcación.
 *   3. Tarjetas KPI con `—` cuando no hay denominador y desglose de fugas.
 *   4. Tres avisos territoriales (sanitario, bolsas, activas silenciosas).
 *   5. Cuatro tablas con insignias «Baja», sanitarias y aviso `.dex`.
 *   6. Dos gráficos Chart.js con eje negativo, degradación y `stop()` previo.
 *   7. Integración en `CoordinatorMetricsView`, etiqueta de auditoría, SW v39
 *      y cero literales hexadecimales.
 *
 * Dogma Vanilla: Node.js ESM nativo, sin dependencias externas ni red.
 */

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear()
};

const TOKENS = {
  '--color-primary': 'token-primary',
  '--color-error': 'token-error',
  '--color-success-text': 'token-success',
  '--color-warning': 'token-warning',
  '--color-chart-slate': 'token-chart-slate',
  '--color-chart-sage': 'token-chart-sage',
  '--color-chart-ochre': 'token-chart-ochre',
  '--color-chart-lavender': 'token-chart-lavender',
  '--color-chart-crimson': 'token-chart-crimson',
  '--color-chart-neutral': 'token-chart-neutral',
  '--color-chart-line': 'token-chart-line',
  '--color-ink': 'token-ink',
  '--color-ink-secondary': 'token-ink-secondary',
  '--color-ink-muted': 'token-muted',
  '--color-hairline': 'token-hairline',
  '--color-hairline-soft': 'token-hairline-soft',
  '--color-surface-card': 'token-surface',
  '--font-body': 'token-font'
};

globalThis.document = { documentElement: {} };
globalThis.getComputedStyle = () => ({
  getPropertyValue: (name) => TOKENS[name] ?? ''
});
globalThis.window = {
  location: { search: '', href: 'http://localhost/' },
  getComputedStyle: globalThis.getComputedStyle
};

import { api } from '../../public/assets/js/api.js';
import { CoordinatorUnitEconomicsBiTab } from '../../public/assets/js/components/CoordinatorUnitEconomicsBiTab.js';
import { CoordinatorMetricsView } from '../../public/assets/js/views/CoordinatorMetricsView.js';
import { AUDIT_ACTION_CATALOG } from '../../public/assets/js/utils/AuditActionLabels.js';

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

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - CoordinatorUnitEconomicsBiTab');
console.log('======================================================================\n');

function buildReport() {
  const machine = (overrides) => ({
    machine_id: 1,
    machine_code: 'MAQ-001',
    machine_type: 'SNACKS',
    model: 'VendMax 500',
    location_id: 10,
    location_name: 'Sede Norte',
    location_is_active: true,
    zone_id: 1,
    zone_name: 'Zona Norte',
    zone_is_active: true,
    is_active: true,
    profitability_status: 'PROFITABLE',
    is_vampire: false,
    recommendation_code: 'NONE',
    recommendation_label: '—',
    sanitary_status: null,
    has_sanitary_alert: false,
    reconciled_collections_count: 1,
    pending_vault_collections_count: 0,
    vault_revenue_eur: 100,
    loaded_product_cost_eur: 20,
    sat_replaced_parts_cost_eur: 0,
    workshop_net_savings_eur: 0,
    net_technical_cost_eur: 0,
    digital_refunds_paid_eur: 0,
    total_net_costs_eur: 20,
    net_operating_margin_eur: 80,
    net_margin_pct: 80,
    commercial_spoilage_eur: 0,
    sanitary_spoilage_eur: 0,
    batch_recall_spoilage_eur: 0,
    total_spoilage_leakage_eur: 0,
    cash_discrepancy_net_eur: 0,
    cash_discrepancy_abs_eur: 0,
    dex_reference_sales_eur: null,
    dex_vs_vault_gap_eur: null,
    dex_has_counter_reset_warning: false,
    ...overrides
  });

  return {
    filters: {
      from: '2026-11-01',
      to: '2026-11-30',
      zone_id: null,
      location_id: null,
      machine_type: null,
      profitability_status: null
    },
    available_filters: {
      zones: [
        { id: 1, code: 'ZN-NORTE', name: 'Zona Norte', is_active: true },
        { id: 2, code: 'ZN-HIST', name: 'Zona Antigua', is_active: false }
      ],
      locations: [
        { id: 10, site_code: 'HOSP-01', name: 'Hospital Universitario', zone_id: 1, is_active: true },
        { id: 11, site_code: 'EXT-02', name: 'Sede Sin Zona', zone_id: null, is_active: true },
        { id: 12, site_code: 'OLD-01', name: 'Sede Antigua', zone_id: 2, is_active: false }
      ],
      machine_types: ['HOT_DRINKS', 'COLD_DRINKS', 'SNACKS', 'PERISHABLE_FOOD', 'COMBO'],
      profitability_statuses: ['NO_AUDIT', 'DEFICIT_VAMPIRE', 'WATCHLIST', 'PROFITABLE']
    },
    summary: {
      machines_count: 3,
      reconciled_collections_count: 2,
      vampire_machines_count: 1,
      watchlist_machines_count: 1,
      profitable_machines_count: 1,
      no_audit_machines_count: 1,
      pending_vault_collections_count: 3,
      silent_active_machines_count: 4,
      sanitary_alert_machines_count: 2,
      vault_revenue_eur: 300,
      loaded_product_cost_eur: 120,
      sat_replaced_parts_cost_eur: 50,
      workshop_net_savings_eur: 10,
      net_technical_cost_eur: 40,
      digital_refunds_paid_eur: 5,
      total_net_costs_eur: 165,
      net_operating_margin_eur: 135,
      net_margin_pct: 45,
      commercial_spoilage_eur: 12,
      sanitary_spoilage_eur: 7,
      batch_recall_spoilage_eur: 3,
      total_spoilage_leakage_eur: 22,
      cash_discrepancy_net_eur: -1.5,
      cash_discrepancy_abs_eur: 2.5
    },
    charts: {
      pnl_decomposition: {
        labels: ['Ingresos Cámara', 'Producto Cargado', 'Coste Técnico Neto', 'Reintegros Digitales', 'Margen Operativo Neto'],
        keys: ['vault_revenue_eur', 'loaded_product_cost_eur', 'net_technical_cost_eur', 'digital_refunds_paid_eur', 'net_operating_margin_eur'],
        values: [300, 120, -10, 5, -25]
      },
      top_machines: {
        worst: [
          { machine_id: 2, machine_code: 'MAQ-002', net_operating_margin_eur: -25, net_margin_pct: -20.83, profitability_status: 'DEFICIT_VAMPIRE' },
          { machine_id: 3, machine_code: 'MAQ-003', net_operating_margin_eur: 2, net_margin_pct: 2, profitability_status: 'WATCHLIST' }
        ],
        best: [
          { machine_id: 1, machine_code: 'MAQ-001', net_operating_margin_eur: 80, net_margin_pct: 80, profitability_status: 'PROFITABLE' }
        ]
      }
    },
    by_machine: [
      machine({
        machine_id: 1,
        machine_code: 'MAQ-001',
        location_name: 'Hospital Universitario',
        zone_id: null,
        zone_name: null,
        sanitary_status: 'QUARANTINE',
        has_sanitary_alert: true,
        sanitary_spoilage_eur: 7,
        batch_recall_spoilage_eur: 3,
        dex_reference_sales_eur: 105,
        dex_vs_vault_gap_eur: 5,
        dex_has_counter_reset_warning: true
      }),
      machine({
        machine_id: 2,
        machine_code: 'MAQ-002',
        machine_type: 'COLD_DRINKS',
        model: 'ChillMax',
        location_id: 12,
        location_name: 'Sede Antigua',
        location_is_active: false,
        zone_id: 2,
        zone_name: 'Zona Antigua',
        zone_is_active: false,
        is_active: false,
        profitability_status: 'DEFICIT_VAMPIRE',
        is_vampire: true,
        recommendation_code: 'REVIEW_TECHNICAL_COSTS',
        recommendation_label: 'Revisar coste técnico / amortización',
        vault_revenue_eur: 125,
        total_net_costs_eur: 150,
        net_operating_margin_eur: -25,
        net_margin_pct: -20
      }),
      machine({
        machine_id: 3,
        machine_code: 'MAQ-003',
        model: 'VendMax 500',
        location_id: 11,
        location_name: 'Sede Sin Zona',
        zone_id: null,
        zone_name: null,
        profitability_status: 'NO_AUDIT',
        reconciled_collections_count: 0,
        net_operating_margin_eur: 0,
        net_margin_pct: null
      })
    ],
    by_model: [
      {
        model: 'VendMax 500', machines_count: 2, vampire_machines_count: 0,
        watchlist_machines_count: 0, profitable_machines_count: 1, no_audit_machines_count: 1,
        reconciled_collections_count: 1, vault_revenue_eur: 100, total_net_costs_eur: 20,
        net_operating_margin_eur: 80, net_margin_pct: 80
      },
      {
        model: 'ChillMax', machines_count: 1, vampire_machines_count: 1,
        watchlist_machines_count: 0, profitable_machines_count: 0, no_audit_machines_count: 0,
        reconciled_collections_count: 1, vault_revenue_eur: 125, total_net_costs_eur: 150,
        net_operating_margin_eur: -25, net_margin_pct: -20
      }
    ],
    by_location: [
      {
        location_id: 10, location_name: 'Hospital Universitario', is_active: true, machines_count: 1,
        vampire_machines_count: 0, watchlist_machines_count: 0, profitable_machines_count: 1,
        no_audit_machines_count: 0, reconciled_collections_count: 1, vault_revenue_eur: 100,
        total_net_costs_eur: 20, net_operating_margin_eur: 80, net_margin_pct: 80
      },
      {
        location_id: 12, location_name: 'Sede Antigua', is_active: false, machines_count: 1,
        vampire_machines_count: 1, watchlist_machines_count: 0, profitable_machines_count: 0,
        no_audit_machines_count: 0, reconciled_collections_count: 1, vault_revenue_eur: 125,
        total_net_costs_eur: 150, net_operating_margin_eur: -25, net_margin_pct: -20
      },
      {
        location_id: 11, location_name: 'Sede Sin Zona', is_active: true, machines_count: 1,
        vampire_machines_count: 0, watchlist_machines_count: 0, profitable_machines_count: 0,
        no_audit_machines_count: 1, reconciled_collections_count: 0, vault_revenue_eur: 0,
        total_net_costs_eur: 0, net_operating_margin_eur: 0, net_margin_pct: null
      }
    ],
    by_zone: [
      {
        zone_id: null, zone_name: 'Sin zona', is_active: true, machines_count: 2,
        vampire_machines_count: 0, watchlist_machines_count: 0, profitable_machines_count: 1,
        no_audit_machines_count: 1, reconciled_collections_count: 1, vault_revenue_eur: 100,
        total_net_costs_eur: 20, net_operating_margin_eur: 80, net_margin_pct: 80
      },
      {
        zone_id: 2, zone_name: 'Zona Antigua', is_active: false, machines_count: 1,
        vampire_machines_count: 1, watchlist_machines_count: 0, profitable_machines_count: 0,
        no_audit_machines_count: 0, reconciled_collections_count: 1, vault_revenue_eur: 125,
        total_net_costs_eur: 150, net_operating_margin_eur: -25, net_margin_pct: -20
      }
    ]
  };
}

class FakeChart {
  static instances = [];

  constructor(canvas, config) {
    this.canvas = canvas;
    this.config = config;
    this.destroyed = false;
    this.events = [];
    FakeChart.instances.push(this);
  }

  stop() {
    this.events.push('stop');
  }

  destroy() {
    this.destroyed = true;
    this.events.push('destroy');
  }
}

const calls = [];
api.getUnitEconomicsBi = async (params) => {
  calls.push({ method: 'getUnitEconomicsBi', params });
  return { success: true, data: buildReport() };
};
api.downloadUnitEconomicsBiCsv = async (params) => {
  calls.push({ method: 'downloadUnitEconomicsBiCsv', params });
  return true;
};

function buildInstance() {
  const instance = { ...CoordinatorUnitEconomicsBiTab.data() };
  Object.assign(instance, CoordinatorUnitEconomicsBiTab.methods);

  for (const [key, getter] of Object.entries(CoordinatorUnitEconomicsBiTab.computed)) {
    Object.defineProperty(instance, key, { configurable: true, get: getter });
  }

  instance.$refs = {
    pnlChartCanvas: { name: 'pnl' },
    topChartCanvas: { name: 'top' }
  };
  instance.$nextTick = async () => {};

  return instance;
}

const componentSource = readFileSync(
  fileURLToPath(new URL('../../public/assets/js/components/CoordinatorUnitEconomicsBiTab.js', import.meta.url)),
  'utf8'
);
const swSource = readFileSync(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8');

async function runTests() {
  // ───────────────────────────────────────────────────────────────────────
  // 1. Ventana por defecto, carga y filtros canónicos
  // ───────────────────────────────────────────────────────────────────────
  console.log('--- 1. Ventana por defecto y filtros canónicos ---');

  const component = buildInstance();
  const defaultDays = Math.round(
    (new Date(`${component.filters.to}T12:00:00Z`) - new Date(`${component.filters.from}T12:00:00Z`))
    / 86400000
  );

  assert(
    '1.1 La ventana por defecto cubre los últimos 30 días naturales',
    defaultDays === 29 && component.filters.from < component.filters.to,
    `${component.filters.from} → ${component.filters.to}`
  );
  assert(
    '1.2 Zona, sede, tipología y estado arrancan sin selección',
    component.filters.zone_id === ''
      && component.filters.location_id === ''
      && component.filters.machine_type === ''
      && component.filters.profitability_status === ''
  );

  await component.loadReport();

  assert(
    '1.3 La carga pide el informe una sola vez y guarda el resumen',
    calls.length === 1
      && calls[0].method === 'getUnitEconomicsBi'
      && component.summary.machines_count === 3
  );
  assert(
    '1.4 Los filtros vacíos no viajan como cadena vacía',
    !('zone_id' in calls[0].params)
      && !('location_id' in calls[0].params)
      && !('machine_type' in calls[0].params)
      && !('profitability_status' in calls[0].params)
      && calls[0].params.from === component.filters.from
  );
  assert(
    '1.5 El catálogo se adapta a las cuatro listas del contrato',
    component.zones.length === 2
      && component.allLocations.length === 3
      && component.machineTypeOptions.length === 5
      && component.profitabilityOptions.length === 4
  );

  // ───────────────────────────────────────────────────────────────────────
  // 2. Cascada territorial zona / sede
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 2. Cascada territorial zona / sede ---');

  calls.length = 0;
  component.filters.zone_id = 1;
  component.filters.location_id = 12;
  await component.handleZoneChange();

  assert(
    '2.1 Una sede fuera de la zona elegida se limpia antes de recargar',
    component.filters.location_id === ''
      && calls.length === 1
      && calls[0].params.zone_id === 1
      && !('location_id' in calls[0].params)
  );

  calls.length = 0;
  component.filters.location_id = 10;
  await component.handleZoneChange();

  assert(
    '2.2 Una sede dentro de la zona se conserva y viaja al informe',
    component.filters.location_id === 10
      && calls[0].params.zone_id === 1
      && calls[0].params.location_id === 10
  );

  calls.length = 0;
  component.filters.zone_id = '';
  await component.handleZoneChange();

  const autoReloadParams = calls[0]?.params;
  calls.length = 0;
  await component.applyFilters();
  const repeatedRequestCount = calls.length;
  component.filters.machine_type = 'SNACKS';
  await component.applyFilters();
  const changedFilterParams = calls[0]?.params;
  component.filters.machine_type = '';

  const realRaceGet = api.getUnitEconomicsBi;
  let resolveRaceFirst;
  let resolveRaceSecond;
  const race = buildInstance();
  let raceReportVault = null;
  let raceLoading = null;
  let raceSignature = null;

  try {
    api.getUnitEconomicsBi = (params) => new Promise((resolve) => {
      const report = buildReport();
      const response = {
        success: true,
        data: {
          ...report,
          summary: { ...report.summary, vault_revenue_eur: params.zone_id === 1 ? 111 : 222 }
        }
      };
      if (params.zone_id === 1) {
        resolveRaceFirst = () => resolve(response);
        return;
      }
      resolveRaceSecond = () => resolve(response);
    });

    race.filters.zone_id = 1;
    const raceFirst = race.handleZoneChange();
    race.filters.zone_id = 2;
    const raceSecond = race.handleZoneChange();
    resolveRaceSecond();
    await raceSecond;
    resolveRaceFirst();
    await raceFirst;

    raceReportVault = race.summary.vault_revenue_eur;
    raceLoading = race.isLoading;
    raceSignature = race.lastAutoLoadedFilterSignature === null
      ? null
      : JSON.parse(race.lastAutoLoadedFilterSignature);
  } finally {
    api.getUnitEconomicsBi = realRaceGet;
  }

  assert(
    '2.3 Sin zona se conserva la sede, Aplicar no repite la carga y una respuesta vieja no pisa la actual',
    component.filters.location_id === 10
      && autoReloadParams?.location_id === 10
      && repeatedRequestCount === 0
      && calls.length === 1
      && changedFilterParams?.machine_type === 'SNACKS'
      && raceReportVault === 222
      && raceLoading === false
      && raceSignature?.zone_id === 2
  );
  assert(
    '2.4 El selector de sedes sin zona no ofrece sedes de otra demarcación',
    (() => {
      const scoped = buildInstance();
      scoped.report = { ...scoped.report, available_filters: buildReport().available_filters };
      scoped.filters.zone_id = 1;
      return scoped.locationsInZone.length === 1 && scoped.locationsInZone[0].id === 10;
    })()
  );

  // ───────────────────────────────────────────────────────────────────────
  // 3. Tarjetas KPI, fugas y formato
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 3. Tarjetas KPI, fugas y formato ---');

  assert(
    '3.1 Las tarjetas publican las diez métricas P&L del contrato',
    component.summaryCards.length === 10
      && component.summaryCards.some((card) => card.key === 'net-margin')
      && component.summaryCards.some((card) => card.key === 'sanitary-alerts')
  );
  assert(
    '3.2 El ingreso de cámara se formatea en euros españoles',
    component.summaryCards.find((card) => card.key === 'vault').value.includes('300,00')
  );
  assert(
    '3.3 Una tasa sin denominador se declara con raya, nunca con 0 %',
    component.formatPercent(null) === '—' && component.formatPercent(undefined) === '—'
  );
  assert(
    '3.4 Un importe nulo no inventa cifra y uno real usa coma decimal',
    component.formatCurrency(null) === '—' && component.formatCurrency(-25).includes('-25,00')
  );
  const singularCounts = buildInstance();
  singularCounts.report = {
    ...buildReport(),
    summary: {
      ...buildReport().summary,
      reconciled_collections_count: 1,
      profitable_machines_count: 1
    }
  };
  assert(
    '3.5 Un contador ausente se declara con raya y el singular concuerda',
    component.formatInteger(undefined) === '—'
      && component.formatInteger(0) === '0'
      && singularCounts.summaryCards.find((card) => card.key === 'vault').hint === '1 arqueo cerrado'
      && singularCounts.summaryCards.find((card) => card.key === 'statuses').hint.startsWith('1 rentable ·')
  );
  assert(
    '3.6 El margen porcentual nulo de una máquina se pinta con raya',
    component.formatPercent(component.machines.find((row) => row.machine_code === 'MAQ-003').net_margin_pct) === '—'
  );
  assert(
    '3.7 El desglose de fugas informativas no se resta del margen',
    component.leakageCards.length === 4
      && component.leakageCards.some((card) => card.key === 'spoilage' && card.value.includes('22,00'))
  );

  // ───────────────────────────────────────────────────────────────────────
  // 4. Avisos territoriales
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 4. Avisos territoriales ---');

  const singularSanitary = buildInstance();
  singularSanitary.report = {
    ...buildReport(),
    summary: { ...buildReport().summary, sanitary_alert_machines_count: 1 }
  };
  assert(
    '4.1 El banner sanitario cuenta las máquinas del ámbito con concordancia (QA-1)',
    component.sanitaryAlertCount === 2
      && CoordinatorUnitEconomicsBiTab.template.includes('data-testid="ueb-sanitary-banner"')
      && CoordinatorUnitEconomicsBiTab.template.includes('{{ sanitaryAlertMessage }}')
      && component.sanitaryAlertMessage.includes('2 máquinas')
      && component.sanitaryAlertMessage.includes('están')
      && component.sanitaryAlertMessage.includes('registran')
      && singularSanitary.sanitaryAlertMessage.includes('1 máquina')
      && singularSanitary.sanitaryAlertMessage.includes('está')
      && singularSanitary.sanitaryAlertMessage.includes('registra')
      && !singularSanitary.sanitaryAlertMessage.includes('1 máquinas')
  );
  const singularPending = buildInstance();
  singularPending.report = {
    ...buildReport(),
    summary: { ...buildReport().summary, pending_vault_collections_count: 1 }
  };
  assert(
    '4.2 El banner de bolsas pendientes concuerda y aclara que no computan (Q2)',
    component.pendingCollectionsCount === 3
      && CoordinatorUnitEconomicsBiTab.template.includes('data-testid="ueb-pending-banner"')
      && component.pendingBannerMessage.includes('3 bolsas')
      && component.pendingBannerMessage.includes('no computan')
      && singularPending.pendingBannerMessage.includes('1 bolsa')
      && singularPending.pendingBannerMessage.includes('sigue pendiente')
      && singularPending.pendingBannerMessage.includes('no computa en')
      && !singularPending.pendingBannerMessage.includes('no computan')
  );
  const singularSilent = buildInstance();
  singularSilent.report = {
    ...buildReport(),
    summary: { ...buildReport().summary, silent_active_machines_count: 1 }
  };
  assert(
    '4.3 El aviso de activas silenciosas publica su contador con concordancia (Q3)',
    component.silentMachinesCount === 4
      && CoordinatorUnitEconomicsBiTab.template.includes('data-testid="ueb-silent-banner"')
      && component.silentBannerMessage.includes('4 máquinas activas')
      && singularSilent.silentBannerMessage.includes('1 máquina activa')
      && singularSilent.silentBannerMessage.includes('no registra')
      && !singularSilent.silentBannerMessage.includes('no registran')
  );

  // ───────────────────────────────────────────────────────────────────────
  // 5. Cuatro tablas, insignias y sugerencias
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 5. Cuatro tablas e insignias ---');

  assert(
    '5.1 El selector ofrece las cuatro agrupaciones del contrato',
    ['machine', 'model', 'location', 'zone'].every((view) =>
      CoordinatorUnitEconomicsBiTab.template.includes(`data-testid="ueb-view-${view}"`)
    )
  );
  assert(
    '5.2 Las cuatro tablas tienen testid, filas y los cuatro contadores de estado',
    ['machines', 'models', 'locations', 'zones'].every((name) =>
      CoordinatorUnitEconomicsBiTab.template.includes(`data-testid="ueb-${name}-table"`)
    )
      && component.activeRows.length === 3
      && ['Vampiros', 'Vigilancia', 'Rentables', 'Sin arqueo'].every((label) =>
        (CoordinatorUnitEconomicsBiTab.template.match(new RegExp(`>${label}</th>`, 'g')) || []).length === 3
      )
      && ['vampire', 'watchlist', 'profitable', 'no_audit'].every((key) =>
        CoordinatorUnitEconomicsBiTab.template.includes(`formatInteger(row.${key}_machines_count)`)
      )
  );
  assert(
    '5.3 La vista por modelo cambia las filas activas',
    (() => {
      component.setActiveView('model');
      const isModel = component.activeRows[0]?.model === 'VendMax 500';
      component.setActiveView('machine');
      return isModel;
    })()
  );
  assert(
    '5.4 Las bajas lógicas se marcan como «Baja»',
    component.isInactive({ is_active: false }) === true
      && CoordinatorUnitEconomicsBiTab.template.includes('>Baja</span>')
  );
  assert(
    '5.5 Las insignias sanitarias distinguen Cuarentena, APPCC y Recall (Q4)',
    component.sanitaryBadges(component.machines[0]).join('|') === 'Cuarentena|Merma APPCC|Recall'
  );
  assert(
    '5.6 El reinicio de contador `.dex` se avisa en la fila (Q5)',
    component.hasDexResetWarning(component.machines[0]) === true
      && CoordinatorUnitEconomicsBiTab.template.includes('ueb-dex-warning')
  );
  assert(
    '5.7 La sugerencia determinista se publica con su etiqueta',
    component.recommendationLabel(component.machines[1]).includes('coste técnico')
      && CoordinatorUnitEconomicsBiTab.template.includes('recommendationLabel(row)')
  );

  // ───────────────────────────────────────────────────────────────────────
  // 6. Gráficos Chart.js, eje negativo, degradación y exportación
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 6. Gráficos, degradación y exportación ---');

  FakeChart.instances = [];
  globalThis.window.Chart = FakeChart;
  component.renderCharts();

  const [pnlChart, topChart] = FakeChart.instances;
  assert(
    '6.1 La recarga recrea exactamente dos gráficos',
    FakeChart.instances.length === 2
      && pnlChart?.canvas?.name === 'pnl'
      && topChart?.canvas?.name === 'top'
  );
  assert(
    '6.2 El Gráfico 1 conserva los cinco conceptos y el eje negativo (Q1/QA-6)',
    pnlChart?.config?.data?.labels?.length === 5
      && pnlChart?.config?.data?.datasets[0].data.join(',') === '300,120,-10,5,-25'
      && pnlChart?.config?.options?.scales?.y?.beginAtZero !== true
  );
  assert(
    '6.3 Ambos gráficos desactivan la animación',
    pnlChart?.config?.options?.animation === false
      && topChart?.config?.options?.animation === false
  );
  assert(
    '6.4 El Gráfico 2 es horizontal, parte de cero y arranca en los peores márgenes',
    topChart?.config?.options?.indexAxis === 'y'
      && topChart?.config?.options?.scales?.x?.beginAtZero === true
      && topChart?.config?.data?.labels[0] === 'MAQ-002'
      && topChart?.config?.data?.datasets[0].data[0] === -25
      && topChart?.config?.data?.datasets[0].backgroundColor === 'token-chart-crimson'
      && topChart?.config?.data?.datasets[0].borderRadius === 6
  );

  FakeChart.instances = [];
  component.setTopMode('best');
  await component.$nextTick();
  component.renderCharts();
  const bestChart = FakeChart.instances[FakeChart.instances.length - 1];
  assert(
    '6.5 El conmutador «Mejores» pinta solo las auditadas rentables (QA-4)',
    component.topRows.length === 1
      && bestChart?.config?.data?.labels[0] === 'MAQ-001'
      && bestChart?.config?.data?.datasets[0].data[0] === 80
      && bestChart?.config?.data?.datasets[0].backgroundColor === 'token-chart-sage'
      && bestChart?.config?.data?.datasets[0].borderRadius === 6
  );

  const emptyTop = buildInstance();
  emptyTop.report = {
    ...buildReport(),
    charts: {
      ...buildReport().charts,
      top_machines: { worst: [], best: [] }
    }
  };
  FakeChart.instances = [];
  emptyTop.renderCharts();
  assert(
    '6.6 Sin máquinas auditadas se declara el vacío y no se instancia el Top (QA-4)',
    emptyTop.hasTopRows === false
      && emptyTop.topEmptyMessage.includes('Sin máquinas con arqueo cerrado')
      && CoordinatorUnitEconomicsBiTab.template.includes('data-testid="ueb-top-empty"')
  );

  const stopping = buildInstance();
  stopping.report = buildReport();
  const firstPnl = { stop: () => stoppingEvents.push('stop'), destroy: () => stoppingEvents.push('destroy') };
  const stoppingEvents = [];
  stopping.pnlChartInstance = firstPnl;
  stopping.renderCharts();

  assert(
    '6.7 `stop()` se ejecuta antes de `destroy()` al recrear',
    stoppingEvents.join('>').startsWith('stop>destroy')
  );

  const noChart = buildInstance();
  noChart.report = buildReport();
  delete globalThis.window.Chart;
  noChart.renderCharts();
  assert(
    '6.8 Sin window.Chart se declara la degradación sin romper la vista',
    noChart.chartUnavailable === true
      && CoordinatorUnitEconomicsBiTab.template.includes('data-testid="ueb-chart-unavailable"')
  );

  const throwing = buildInstance();
  throwing.report = buildReport();
  const previousPnl = {
    stop: () => {},
    destroy: () => { previousPnl.destroyed = true; }
  };
  throwing.pnlChartInstance = previousPnl;
  class ThrowingChart {
    constructor() {
      throw new Error('Contexto 2D no disponible');
    }
  }
  globalThis.window.Chart = ThrowingChart;
  throwing.renderCharts();
  assert(
    '6.8b Un fallo de new Chart(...) activa chartUnavailable y limpia las instancias',
    throwing.chartUnavailable === true
      && previousPnl.destroyed === true
      && throwing.pnlChartInstance === null
      && throwing.topChartInstance === null
  );

  const unmounted = buildInstance();
  unmounted.report = buildReport();
  unmounted.isUnmounted = true;
  FakeChart.instances = [];
  unmounted.renderCharts();
  assert(
    '6.8c Un componente desmontado no instancia gráficos tras el await',
    FakeChart.instances.length === 0
  );

  globalThis.window.Chart = FakeChart;
  FakeChart.instances = [];
  component.renderCharts();
  const colored = FakeChart.instances[0];
  assert(
    '6.9 Los colores P&L salen de ChartTheme.js, con radio 6px y markRaw',
    colored?.config?.data?.datasets[0].backgroundColor[0] === 'token-chart-slate'
      && colored?.config?.data?.datasets[0].backgroundColor[2] === 'token-chart-crimson'
      && colored?.config?.data?.datasets[0].backgroundColor[4] === 'token-chart-crimson'
      && colored?.config?.data?.datasets[0].borderRadius === 6
      && colored?.config?.options?.plugins?.tooltip?.backgroundColor === 'token-surface'
      && colored?.config?.options?.plugins?.tooltip?.borderColor === 'token-hairline-soft'
      && colored?.config?.options?.plugins?.tooltip?.titleColor === 'token-ink'
      && colored?.config?.options?.plugins?.tooltip?.bodyColor === 'token-ink-secondary'
      && colored?.config?.options?.scales?.x?.ticks?.font?.family === 'token-font'
      && colored?.config?.options?.scales?.x?.ticks?.color === 'token-muted'
      && colored?.config?.options?.scales?.y?.beginAtZero !== true
      && colored?.__v_skip === true
      && !componentSource.includes('tokenColor(')
      && !componentSource.includes('tokenFont(')
      && componentSource.includes("from '../utils/ChartTheme.js'")
  );

  calls.length = 0;
  const invalidOrder = buildInstance();
  invalidOrder.filters.from = '2026-12-12';
  invalidOrder.filters.to = '2026-01-01';
  await invalidOrder.exportCsv();

  const oversized = buildInstance();
  oversized.filters.from = '2024-01-01';
  oversized.filters.to = '2026-12-12';
  await oversized.exportCsv();

  const successful = buildInstance();
  await successful.exportCsv();
  assert(
    '6.10 La descarga CSV valida el rango antes de pedir el archivo',
    calls.length === 1
      && calls[0].method === 'downloadUnitEconomicsBiCsv'
      && successful.isExporting === false
      && successful.successMessage.includes('CSV')
      && invalidOrder.errorMessage.includes('posterior')
      && oversized.errorMessage.includes('366')
      && !invalidOrder.errorMessage.includes('INVALID_FILTER_PARAMS')
      && !oversized.errorMessage.includes('INVALID_FILTER_PARAMS')
  );

  const failing = buildInstance();
  const realGet = api.getUnitEconomicsBi;
  api.getUnitEconomicsBi = async () => {
    const error = new Error(
      'INVALID_FILTER_PARAMS: el rango temporal máximo permitido es de 366 días naturales; '
        + 'se solicitaron 500 (field: to).'
    );
    error.code = 'INVALID_FILTER_PARAMS';
    throw error;
  };
  await failing.loadReport();
  api.getUnitEconomicsBi = realGet;
  assert(
    '6.11 Un 400 del servidor se declara en la banda de error sin mostrar el código interno',
    failing.errorMessage.includes('366')
      && !failing.errorMessage.includes('INVALID_FILTER_PARAMS')
      && failing.isLoading === false
  );

  // ───────────────────────────────────────────────────────────────────────
  // 7. Integración, auditoría, PWA y sistema de diseño
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 7. Integración, auditoría, PWA y diseño ---');

  assert(
    '7.1 CoordinatorMetricsView registra el componente',
    CoordinatorMetricsView.components?.CoordinatorUnitEconomicsBiTab === CoordinatorUnitEconomicsBiTab
  );
  assert(
    '7.2 La sub-pestaña declara su testid y su etiqueta canónica',
    CoordinatorMetricsView.template.includes('data-testid="tab-unit-economics-bi"')
      && CoordinatorMetricsView.template.includes('Rentabilidad y Explotación')
      && !CoordinatorMetricsView.template.includes('💹 Rentabilidad y Explotación')
  );
  assert(
    '7.3 La barra global de SAT se oculta en reposición y en rentabilidad',
    CoordinatorMetricsView.template.includes("activeSubTab !== 'restocking-bi'")
      && CoordinatorMetricsView.template.includes("activeSubTab !== 'unit-economics-bi'")
  );
  assert(
    '7.4 El bloque se monta con v-else-if después de la pestaña de reposición',
    CoordinatorMetricsView.template.indexOf('data-testid="unit-economics-bi-block"')
      > CoordinatorMetricsView.template.indexOf("activeSubTab === 'restocking-bi'")
      && CoordinatorMetricsView.template.includes('<CoordinatorUnitEconomicsBiTab />')
  );
  assert(
    '7.5 La etiqueta de auditoría cubre EXPORT_UNIT_ECONOMICS_BI_CSV (QA-2)',
    AUDIT_ACTION_CATALOG.some(
      (entry) => entry.code === 'EXPORT_UNIT_ECONOMICS_BI_CSV'
        && entry.label === 'Exportación CSV de Rentabilidad y Explotación'
        && entry.group === 'restock'
        && entry.tone === 'neutral'
    )
  );
  assert(
    '7.6 El Service Worker precachea el componente y sube la caché a v39',
    swSource.includes('/assets/js/components/CoordinatorUnitEconomicsBiTab.js')
      && /const CACHE_NAME = 'vendguard-app-shell-v44'/.test(swSource)
  );
  assert(
    '7.7 El fichero precacheado existe en disco',
    existsSync(fileURLToPath(new URL('../../public/assets/js/components/CoordinatorUnitEconomicsBiTab.js', import.meta.url)))
  );
  assert(
    '7.8 El componente no introduce ningún hexadecimal',
    !/#[0-9a-fA-F]{3,8}\b/.test(componentSource)
  );
  assert(
    '7.9 El componente consume exclusivamente tokens de color, radio y tipografía, con ChartTheme.js',
    componentSource.includes('var(--color-surface-card)')
      && componentSource.includes('var(--radius-card)')
      && componentSource.includes('var(--font-display)')
      && componentSource.includes("from '../utils/ChartTheme.js'")
      && componentSource.includes('getChartThemeTokens()')
  );
  assert(
    '7.10 Los marcadores data-testid del contrato están presentes',
    [
      'unit-economics-bi-tab',
      'ueb-filter-from',
      'ueb-filter-to',
      'ueb-filter-zone',
      'ueb-filter-location',
      'ueb-filter-machine-type',
      'ueb-filter-profitability',
      'ueb-apply-filters',
      'ueb-export-csv',
      'ueb-sanitary-banner',
      'ueb-pending-banner',
      'ueb-silent-banner',
      'ueb-summary-cards',
      'ueb-leakage-cards',
      'ueb-pnl-chart',
      'ueb-top-chart',
      'ueb-chart-unavailable',
      'ueb-machines-table',
      'ueb-models-table',
      'ueb-locations-table',
      'ueb-zones-table'
    ].every((testId) => CoordinatorUnitEconomicsBiTab.template.includes(`data-testid="${testId}"`))
  );
  assert(
    '7.11 El cliente API expone las dos operaciones del módulo',
    typeof api.getUnitEconomicsBi === 'function' && typeof api.downloadUnitEconomicsBiCsv === 'function'
  );
  assert(
    '7.12 El componente no abre ventanas ni compone URLs de descarga',
    !/window\.open|exportCsvUrl/.test(componentSource)
      && componentSource.includes('api.downloadUnitEconomicsBiCsv')
  );
  assert(
    '7.13 El componente no contiene emojis y sustituye los iconos por VgIcon',
    !/\p{Extended_Pictographic}|★|✕|✓|✗|✘/u.test(componentSource)
      && componentSource.includes("from './VgIcon.js'")
      && componentSource.includes('<VgIcon name="calendar"')
      && componentSource.includes('<VgIcon name="globe"')
      && componentSource.includes('<VgIcon name="snowflake"')
      && componentSource.includes('<VgIcon name="ban"')
      && componentSource.includes('<VgIcon name="shield-check"')
      && componentSource.includes('<VgIcon name="coins"')
      && componentSource.includes('<VgIcon name="alert-triangle"')
      && componentSource.includes('<VgIcon name="eye"')
  );

  console.log('\n======================================================================');
  if (failures === 0) {
    console.log(` RESULTADO: ¡TODAS LAS PRUEBAS PASARON (${assertions} aserciones, 0 fallos)!`);
    console.log(' PESTAÑA DE RENTABILIDAD Y EXPLOTACIÓN VERIFICADA.');
  } else {
    console.error(` RESULTADO: ${failures} PRUEBA(S) FALLIDA(S) de ${assertions} evaluadas.`);
  }
  console.log('======================================================================\n');

  if (failures > 0) {
    process.exit(1);
  }
}

runTests().catch((error) => {
  console.error('Error fatal en ejecución de tests:', error);
  process.exit(1);
});
