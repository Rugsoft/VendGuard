/**
 * VendGuard - Frontend Test Suite (coordinator_estudio_calido_shell.test.mjs)
 *
 * Certifica T-EC-05 / T-EC-06 del Módulo 44 (Oleada 1):
 *   - Cáscara de Coordinación con ancla fija y 6 grupos operativos, y Pareto deduplicado.
 *   - 4 KPIs `.vg-btn.vg-kpi-card` excluyentes 1:1 con `metrics()` y caída a 0.
 *   - Barra de filtros dentro de `vg-triage-table-card` y aviso inline de sondeo
 *     (`polling-error-notice` + `btn-retry-polling`) coordinado con `navigator.onLine`.
 *   - Acciones de fila con SVG compacto (`btn-row-discard`, `btn-row-cancel-inactivity`,
 *     `btn-row-comments`, `btn-print-qr`, `btn-view-detail`, `btn-row-resume-pause`).
 *   - Superficie de Triaje sin emojis ni literales hex.
 *
 * Dogma Vanilla: Node.js ESM nativo, sin dependencias externas ni red.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const DASHBOARD_PATH = resolve(ROOT, 'public/assets/js/views/CoordinatorDashboardView.js');
const METRICS_VIEW_PATH = resolve(ROOT, 'public/assets/js/views/CoordinatorMetricsView.js');

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear()
};
globalThis.document = {
  body: { style: { overflow: '' } },
  createElement: () => ({ innerHTML: '', textContent: '', children: [{ getAttribute: () => '' }], style: {} }),
  querySelector: () => null,
  addEventListener: () => {},
  removeEventListener: () => {}
};

const { api } = await import('../../public/assets/js/api.js');
const { CoordinatorDashboardView } = await import('../../public/assets/js/views/CoordinatorDashboardView.js');

const source = readFileSync(DASHBOARD_PATH, 'utf8');
const metricsSource = readFileSync(METRICS_VIEW_PATH, 'utf8');
const template = String(CoordinatorDashboardView.template || '');

const triageStart = source.indexOf('<!-- CONTENIDO PESTAÑA 1: TRIAJE Y AVISOS -->');
const triageEnd = source.indexOf('<!-- CONTENIDO PESTAÑA 2: PARQUE', triageStart);
const triageSource = triageStart >= 0 && triageEnd > triageStart
  ? source.slice(triageStart, triageEnd)
  : '';

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.error(`  [FAIL] ${description}`);
    if (details) {
      console.error(`         Motivo: ${details}`);
    }
    failures++;
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function buildDashboardInstance(overrides = {}) {
  const instance = {
    ...CoordinatorDashboardView.data(),
    incidents: [],
    $emit: () => {},
    $refs: {},
    $nextTick: (fn) => fn(),
    ...overrides
  };

  for (const [name, fn] of Object.entries(CoordinatorDashboardView.methods || {})) {
    instance[name] = fn.bind(instance);
  }
  for (const [name, fn] of Object.entries(CoordinatorDashboardView.computed || {})) {
    Object.defineProperty(instance, name, { get: () => fn.call(instance), configurable: true });
  }

  return instance;
}

function buttonTagByTestId(testId) {
  const tags = template.match(/<button\b(?:"[^"]*"|'[^']*'|[^>"'])*>/g) || [];
  return tags.find((tag) => tag.includes(`data-testid="${testId}"`)) || '';
}

function buttonBlockByTestId(testId) {
  const idx = template.indexOf(`data-testid="${testId}"`);
  if (idx === -1) return '';
  const open = template.lastIndexOf('<button', idx);
  const close = template.indexOf('</button>', idx);
  return open !== -1 && close !== -1 ? template.slice(open, close + '</button>'.length) : '';
}

function idsOf(rows) {
  return rows.map((row) => row.id).join(',');
}

const kpiIncidents = [
  {
    id: 1, ticket_code: 'INC-K1', machine_code: 'VEND-K1', location_name: 'Sede A', location_site_code: 'SEDE-A',
    status: 'REGISTERED', urgency: 'CRITICAL', machine_type: 'PERISHABLE_FOOD',
    assigned_technician_id: null, waiting_minutes: 75, sla_breached: true
  },
  {
    id: 2, ticket_code: 'INC-K2', machine_code: 'VEND-K2', location_name: 'Sede A', location_site_code: 'SEDE-A',
    status: 'PENDING_PARTS', urgency: 'HIGH', machine_type: 'PERISHABLE_FOOD',
    assigned_technician_id: null, waiting_minutes: 20, sla_breached: false
  },
  {
    id: 3, ticket_code: 'INC-K3', machine_code: 'VEND-K3', location_name: 'Sede B', location_site_code: 'SEDE-B',
    status: 'ASSIGNED', urgency: 'MEDIUM', machine_type: 'SNACKS',
    assigned_technician_id: 9, waiting_minutes: 10, sla_breached: false
  },
  {
    id: 4, ticket_code: 'INC-K4', machine_code: 'VEND-K4', location_name: 'Sede B', location_site_code: 'SEDE-B',
    status: 'CLOSED', urgency: 'CRITICAL', machine_type: 'PERISHABLE_FOOD',
    assigned_technician_id: null, waiting_minutes: 90, sla_breached: true
  },
  {
    id: 5, ticket_code: 'INC-K5', machine_code: 'VEND-K5', location_name: 'Sede C', location_site_code: 'SEDE-C',
    status: 'PENDING_PARTS', urgency: 'CRITICAL', machine_type: 'HOT_DRINKS',
    assigned_technician_id: 8, waiting_minutes: 15, sla_breached: false
  }
];

async function runTests() {
  // ─── 1. Cáscara: 6 grupos, ancla fija y Pareto deduplicado ──────────────────
  console.log('--- 1. Cáscara de Coordinación (T-EC-05) ---');

  const sidebarLabels = [
    'Operaciones', 'Preventivo y Calidad', 'Producto y Reposición',
    'Repuestos y Taller', 'Analítica y Control', 'Parque y Organización'
  ];
  const groupLabelCount = (template.match(/class="vg-sidebar__group-label"/g) || []).length;
  assert('1.1 La sidebar declara exactamente 6 grupos operativos',
    groupLabelCount === 6 && sidebarLabels.every((label) => template.includes(`>${label}</span>`)),
    `grupos=${groupLabelCount}`);

  const anchorPos = template.indexOf('data-testid="tab-incidents"');
  const firstGroupPos = template.indexOf('class="vg-sidebar__group-label"');
  assert('1.2 «Triaje y Avisos» es el ancla fija anterior a los 6 grupos',
    anchorPos !== -1 && firstGroupPos !== -1 && anchorPos < firstGroupPos
      && template.includes('class="vg-btn vg-sidebar-item"') && template.includes('tab-incidents'),
    `ancla=${anchorPos}, primerGrupo=${firstGroupPos}`);

  assert('1.3 CoordinatorMetricsView no duplica Pareto Causas Raíz',
    !metricsSource.includes('CoordinatorRootCauseParetoTab')
      && !metricsSource.includes('tab-cause-pareto')
      && !metricsSource.includes('cause-pareto'));

  // ─── 2. KPIs 1:1 y estado vacío ──────────────────────────────────────────────
  console.log('\n--- 2. KPIs 1:1, exclusión y caída a 0 ---');

  const kpiSpec = [
    ['kpi-filter-active', 'totalActive', 'vg-kpi-card--info', 'Avisos Activos'],
    ['kpi-filter-critical-food', 'criticalFood', 'vg-kpi-card--critical', 'Críticas de Frío'],
    ['kpi-filter-unassigned', 'unassigned', 'vg-kpi-card--lavender', 'Sin Asignar'],
    ['kpi-filter-pending-parts', 'pendingParts', 'vg-kpi-card--warning', 'Pend. Repuesto']
  ];
  for (const [testId, key, variant, label] of kpiSpec) {
    const tag = buttonTagByTestId(testId);
    assert(`2.${kpiSpec.findIndex((entry) => entry[0] === testId) + 1} Tarjeta ${label} usa .vg-btn.vg-kpi-card ${variant} con aria-pressed y disabled`,
      tag !== ''
        && tag.includes('type="button"')
        && tag.includes('vg-btn')
        && tag.includes('vg-kpi-card')
        && tag.includes(variant)
        && tag.includes(`:aria-pressed="isKpiFilterActive('${key}') ? 'true' : 'false'"`)
        && tag.includes(`:disabled="isKpiCardDisabled('${key}')"`)
        && tag.includes(`@click="toggleKpiFilter('${key}')"`)
        && template.includes(`<span class="vg-kpi-card__label">${label}</span>`)
        && template.includes(`<span class="vg-kpi-card__value">{{ metrics.${key} }}</span>`),
      tag.slice(0, 240));
  }
  assert('2.5 El grid KPI sustituye las tarjetas antiguas y no contiene emojis ni hex',
    template.includes('class="vg-kpi-grid"')
      && !triageSource.includes('Críticas de Frío (Comida)')
      && !triageSource.includes('Pendientes Repuesto'));

  const kpiView = buildDashboardInstance({ incidents: clone(kpiIncidents) });
  assert('2.6 metrics() devuelve 4/1/2/2 para el fixture de control',
    kpiView.metrics.totalActive === 4 && kpiView.metrics.criticalFood === 1
      && kpiView.metrics.unassigned === 2 && kpiView.metrics.pendingParts === 2,
    JSON.stringify(kpiView.metrics));

  const expectedByKey = {
    totalActive: '1,2,3,5',
    criticalFood: '1',
    unassigned: '1,2',
    pendingParts: '2,5'
  };

  for (const [, key] of kpiSpec) {
    kpiView.activeKpiFilter = '';
    kpiView.toggleKpiFilter(key);
    assert(`2.7 Filtro KPI ${key} es 1:1 con metrics() (${expectedByKey[key]})`,
      kpiView.activeKpiFilter === key
        && kpiView.isKpiFilterActive(key) === true
        && idsOf(kpiView.filteredIncidents) === expectedByKey[key]
        && kpiView.filteredIncidents.length === kpiView.metrics[key]
        && kpiView.isKpiCardDisabled(key) === false,
      `active=${kpiView.activeKpiFilter} ids=${idsOf(kpiView.filteredIncidents)}`);
  }

  kpiView.activeKpiFilter = '';
  kpiView.filterStatus = 'REGISTERED';
  kpiView.filterUrgency = 'CRITICAL';
  kpiView.filterDispatchLevel = 'L1_RESTOCKER';
  kpiView.filterSearch = 'VEND-K1';
  kpiView.filterSlaOnly = true;
  kpiView.filterPausedOnly = true;
  kpiView.toggleKpiFilter('unassigned');
  assert('2.8 Activar un KPI limpia los filtros manuales y excluye el resto',
    kpiView.filterStatus === '' && kpiView.filterUrgency === ''
      && kpiView.filterDispatchLevel === '' && kpiView.filterSearch === ''
      && kpiView.filterSlaOnly === false && kpiView.filterPausedOnly === false
      && idsOf(kpiView.filteredIncidents) === '1,2',
    JSON.stringify({ status: kpiView.filterStatus, ids: idsOf(kpiView.filteredIncidents) }));

  kpiView.toggleKpiFilter('unassigned');
  assert('2.9 Pulsar de nuevo el KPI activo lo desactiva y restaura toda la cola',
    kpiView.activeKpiFilter === '' && kpiView.filteredIncidents.length === kpiIncidents.length);

  const zeroIncident = {
    id: 3, ticket_code: 'INC-K3', status: 'ASSIGNED', urgency: 'MEDIUM',
    machine_type: 'SNACKS', assigned_technician_id: 9
  };
  const zeroView = buildDashboardInstance({ incidents: clone([zeroIncident]) });
  assert('2.10 Un KPI con contador 0 en reposo queda disabled y no se activa al pulsarlo',
    zeroView.isKpiCardDisabled('criticalFood') === true
      && zeroView.isKpiCardDisabled('unassigned') === true
      && zeroView.isKpiCardDisabled('pendingParts') === true
      && zeroView.isKpiCardDisabled('totalActive') === false
      && (zeroView.toggleKpiFilter('criticalFood'), zeroView.activeKpiFilter === ''),
    JSON.stringify({ critical: zeroView.isKpiCardDisabled('criticalFood'), active: zeroView.activeKpiFilter }));

  const fallingView = buildDashboardInstance({ incidents: clone([kpiIncidents[0]]) });
  fallingView.toggleKpiFilter('criticalFood');
  fallingView.incidents = clone([zeroIncident]);
  assert('2.11 Si un KPI activo cae a 0 permanece activo y habilitado con la tabla vacía',
    fallingView.metrics.criticalFood === 0
      && fallingView.isKpiFilterActive('criticalFood') === true
      && fallingView.isKpiCardDisabled('criticalFood') === false
      && fallingView.filteredIncidents.length === 0,
    JSON.stringify({ active: fallingView.activeKpiFilter, count: fallingView.metrics.criticalFood }));

  assert('2.12 El estado vacío ofrece btn-clear-kpi-empty «Ver todos los avisos»',
    template.includes('data-testid="btn-clear-kpi-empty"')
      && template.includes('Ver todos los avisos')
      && template.includes('@click="clearKpiFilter"')
      && template.includes('No hay incidencias activas en {{ activeKpiFilterLabel }}')
      && template.includes('filteredIncidents.length === 0 && activeKpiFilter'));

  fallingView.clearKpiFilter();
  assert('2.13 «Ver todos los avisos» desactiva el KPI y muestra la cola activa',
    fallingView.activeKpiFilter === '' && idsOf(fallingView.filteredIncidents) === '3');

  const manualView = buildDashboardInstance({ incidents: clone(kpiIncidents) });
  manualView.toggleKpiFilter('totalActive');
  manualView.onManualFilterChange();
  assert('2.14 Cambiar un filtro manual desactiva el KPI activo',
    manualView.activeKpiFilter === '');
  manualView.toggleKpiFilter('totalActive');
  manualView.clearFilters();
  assert('2.15 clearFilters también limpia el filtro KPI',
    manualView.activeKpiFilter === '' && manualView.filterSlaOnly === false && manualView.filterPausedOnly === false);
  manualView.toggleKpiFilter('totalActive');
  manualView.filterBySlaBreach();
  assert('2.16 El acceso rápido SLA desactiva el KPI y activa su filtro manual',
    manualView.activeKpiFilter === '' && manualView.filterSlaOnly === true);
  manualView.toggleKpiFilter('totalActive');
  manualView.showPausedIncidents();
  assert('2.17 El acceso rápido de pausa desactiva el KPI y activa el filtro de pausa',
    manualView.activeKpiFilter === '' && manualView.filterPausedOnly === true);
  manualView.toggleKpiFilter('totalActive');
  let dispatchReloads = [];
  manualView.loadIncidents = async (silent) => { dispatchReloads.push(silent); };
  manualView.onDispatchLevelFilterChange();
  assert('2.18 Cambiar el nivel operativo desactiva el KPI y recarga la bandeja',
    manualView.activeKpiFilter === '' && dispatchReloads.length === 1 && dispatchReloads[0] === true);

  assert('2.19 dispatchLevelLabel devuelve etiquetas limpias sin emoji',
    /Reponedor N1/.test(manualView.dispatchLevelLabel({ dispatch_level: 'L1_RESTOCKER' }))
      && /SAT N2/.test(manualView.dispatchLevelLabel({ dispatch_level: 'L2_SAT' }))
      && !/\p{Extended_Pictographic}/u.test(manualView.dispatchLevelLabel({ dispatch_level: 'L1_RESTOCKER' }))
      && !/\p{Extended_Pictographic}/u.test(manualView.dispatchLevelLabel({ dispatch_level: 'L2_SAT' })));

  // ─── 3. Barra interna, acciones SVG y limpieza de Triaje ────────────────────
  console.log('\n--- 3. Tabla aireada, acciones SVG y cero emojis/hex ---');

  const cardStart = triageSource.indexOf('class="vg-card vg-triage-table-card"');
  const scrollStart = triageSource.indexOf('class="vg-triage-table-scroll"');
  const cardTop = cardStart >= 0 && scrollStart > cardStart ? triageSource.slice(cardStart, scrollStart) : '';

  assert('3.1 La barra interna de vg-triage-table-card contiene los 3 selectores, 2 toggles, Limpiar filtros y sondeo 60s',
    cardTop.includes('data-testid="select-status-filter"')
      && cardTop.includes('v-model="filterUrgency"')
      && cardTop.includes('data-testid="select-dispatch-level-filter"')
      && cardTop.includes('v-model="filterSlaOnly"')
      && cardTop.includes('data-testid="toggle-paused-filter"')
      && cardTop.includes('@click="clearFilters"')
      && cardTop.includes('Limpiar filtros')
      && cardTop.includes('Sondeo activo (60s)')
      && cardTop.includes('Nivel 1 · Reponedor')
      && cardTop.includes('Nivel 2 · SAT'),
    `cardStart=${cardStart}, scrollStart=${scrollStart}`);

  assert('3.2 El selector de estado, urgencia y toggles notifican el cambio manual',
    cardTop.includes('data-testid="select-status-filter"') && /select-status-filter[^>]*@change="onManualFilterChange"/.test(triageSource)
      && /v-model="filterUrgency"[^>]*@change="onManualFilterChange"/.test(triageSource)
      && /v-model="filterSlaOnly"[^>]*@change="onManualFilterChange"/.test(triageSource)
      && /v-model="filterPausedOnly"[^>]*@change="onManualFilterChange"/.test(triageSource));

  assert('3.3 El filtro de búsqueda no se duplica dentro de la tarjeta de triaje y desactiva el KPI activo',
    !triageSource.includes('v-model="filterSearch"')
      && /v-model="filterSearch"[^>]*@input="onManualFilterChange"/.test(template));

  assert('3.4 El aviso de sondeo vive dentro de la tarjeta con aviso único, hora y Reintentar',
    cardTop.includes('data-testid="polling-error-notice"')
      && cardTop.includes('data-testid="btn-retry-polling"')
      && cardTop.includes('@click="retryPolling"')
      && cardTop.includes('Reintentar')
      && cardTop.includes('Última actualización correcta: {{ lastUpdatedLabel }}')
      && (template.match(/data-testid="polling-error-notice"/g) || []).length === 1
      && template.includes('v-if="showPollingError"')
      && source.includes('navigator.onLine !== false'));

  const discardBlock = buttonBlockByTestId('btn-row-discard');
  assert('3.5 btn-row-discard es icono SVG compacto danger-ghost con aria-label y title',
    discardBlock !== ''
      && discardBlock.includes('vg-btn vg-btn-sm vg-btn-icon vg-btn-ghost vg-btn-ghost-danger')
      && discardBlock.includes('<VgIcon name="x-circle"')
      && discardBlock.includes('aria-label="Descartar incidencia"')
      && discardBlock.includes('title="Descartar incidencia (baja lógica)"')
      && discardBlock.includes('v-if="canQuickCancel(inc)"')
      && discardBlock.includes('@click="openCancelModal(inc)"')
      && !discardBlock.includes('🚫'),
    discardBlock.replace(/\s+/g, ' ').slice(0, 260));

  const cancelInactivityBlock = buttonBlockByTestId('btn-row-cancel-inactivity');
  assert('3.6 btn-row-cancel-inactivity conserva texto compacto visible con icono SVG',
    cancelInactivityBlock !== ''
      && cancelInactivityBlock.includes('vg-btn vg-btn-sm vg-btn-danger')
      && cancelInactivityBlock.includes('<VgIcon name="slash"')
      && cancelInactivityBlock.includes('Cancelar inactividad')
      && !cancelInactivityBlock.includes('btn-icon')
      && !cancelInactivityBlock.includes('🚫')
      && cancelInactivityBlock.includes('v-if="inc.is_prolonged_inactivity"'),
    cancelInactivityBlock.replace(/\s+/g, ' ').slice(0, 260));

  const commentsBlock = buttonBlockByTestId('btn-row-comments');
  assert('3.7 btn-row-comments usa VgIcon message-square, contador y clase ghost de insignia',
    commentsBlock.includes('vg-btn vg-btn-sm vg-btn-ghost vg-row-comments-badge')
      && commentsBlock.includes('<VgIcon name="message-square"')
      && commentsBlock.includes('data-testid="row-comments-count"')
      && commentsBlock.includes('{{ commentCountOf(inc) }}')
      && !commentsBlock.includes('💬'));

  const qrBlock = buttonBlockByTestId('btn-print-qr');
  assert('3.8 btn-print-qr es icono compacto ghost con VgIcon qr-code, aria-label y title',
    qrBlock.includes('vg-btn vg-btn-sm vg-btn-icon vg-btn-ghost')
      && qrBlock.includes('<VgIcon name="qr-code"')
      && qrBlock.includes('aria-label="Imprimir etiqueta QR"')
      && qrBlock.includes('title="Previsualizar, personalizar e imprimir etiqueta con código QR"')
      && qrBlock.includes('@click="openQrLabelModal(inc)"')
      && !qrBlock.includes('🏷'));

  const detailBlock = buttonBlockByTestId('btn-view-detail');
  const resumeBlock = buttonBlockByTestId('btn-row-resume-pause');
  assert('3.9 Ver detalle y Reanudar usan VgIcon eye/play sin emojis',
    detailBlock.includes('<VgIcon name="eye"') && detailBlock.includes('Ver detalle')
      && !detailBlock.includes('🔍')
      && resumeBlock.includes('<VgIcon name="play"') && resumeBlock.includes('Reanudar')
      && !resumeBlock.includes('▶'));

  assert('3.10 Banners y badges de fila usan VgIcon y tokens (sin animación agresiva)',
    triageSource.includes('<VgIcon name="alert-triangle"')
      && triageSource.includes('<VgIcon name="pause-circle"')
      && triageSource.includes('<VgIcon name="user"')
      && triageSource.includes('SLA Pausado (+{{ inc.total_pending_info_minutes ?? 0 }} min desc.)')
      && triageSource.includes('En espera prolongada de cliente (> 72 h hábiles)')
      && !triageSource.includes('animation: vg-pulse')
      && !triageSource.includes('🚨') && !triageSource.includes('⚠️') && !triageSource.includes('⏸️'));

  assert('3.11 La fila aplica borde izquierdo carmesí por SLA/inactividad y ámbar por pausa con tokens',
    triageSource.includes("borderLeft: (inc.is_prolonged_inactivity || inc.sla_breached)")
      && triageSource.includes("'4px solid var(--color-error)'")
      && triageSource.includes("'4px solid var(--color-warning)'")
      && triageSource.includes("backgroundColor: inc.sla_breached ? 'var(--color-error-bg)' : 'var(--color-surface-card)'"));

  assert('3.12 Superficie de Triaje con 0 emojis y 0 literales hex',
    triageSource !== '' && !/\p{Extended_Pictographic}/u.test(triageSource)
      && !/#[0-9a-fA-F]{3,8}\b/.test(triageSource),
    `hex=${(triageSource.match(/#[0-9a-fA-F]{3,8}\b/g) || []).join(',')} emoji=${(triageSource.match(/\p{Extended_Pictographic}/gu) || []).join(',')}`);

  assert('3.13 El clic del banner de espera prolongada usa el método que limpia el KPI',
    template.includes('@click="showPausedIncidents"')
      && template.includes('data-testid="filter-prolonged-inactivity"'));

  const ticketCellStart = triageSource.indexOf('<!-- 1. Ticket & SLA -->');
  const ticketCellEnd = triageSource.indexOf('<!-- 2. Sede -->', ticketCellStart);
  const ticketCellBlock = ticketCellStart >= 0 && ticketCellEnd > ticketCellStart
    ? triageSource.slice(ticketCellStart, ticketCellEnd)
    : '';
  const pausedBadgeAt = template.indexOf('data-testid="row-sla-paused-badge"');
  const pausedBadgeOpen = pausedBadgeAt >= 0 ? template.lastIndexOf('<div', pausedBadgeAt) : -1;
  const pausedBadgeEnd = pausedBadgeAt >= 0 ? template.indexOf('>', pausedBadgeAt) : -1;
  const pausedBadgeTag = pausedBadgeOpen >= 0 && pausedBadgeEnd > pausedBadgeOpen
    ? template.slice(pausedBadgeOpen, pausedBadgeEnd + 1)
    : '';
  const hasTicketTabular = /<div style="[^"]*font-family: monospace;[^"]*font-variant-numeric: tabular-nums;[^"]*">\s*\{\{ inc\.ticket_code \}\}/.test(ticketCellBlock);
  const hasPausedTabular = pausedBadgeTag.includes("fontVariantNumeric: 'tabular-nums'");
  const hasSlaBrokenTabular = /v-if="inc\.sla_breached"[\s\S]{0,280}?font-variant-numeric: tabular-nums;[\s\S]{0,100}?SLA ROTO/.test(ticketCellBlock);
  const hasWaitTabular = /v-else[\s\S]{0,180}?font-variant-numeric: tabular-nums;[\s\S]{0,100}?Espera:/.test(ticketCellBlock);
  const hasProlongedTabular = /data-testid="row-prolonged-inactivity-badge"[\s\S]{0,300}?font-variant-numeric: tabular-nums;/.test(ticketCellBlock);
  const hasTargetTabular = /v-if="inc\.sla_target_minutes"[\s\S]{0,180}?font-variant-numeric: tabular-nums;[\s\S]{0,80}?Objetivo/.test(triageSource);
  assert('3.14 Ticket y tiempos SLA de fila usan font-variant-numeric: tabular-nums',
    hasTicketTabular && hasPausedTabular && hasSlaBrokenTabular && hasWaitTabular && hasProlongedTabular && hasTargetTabular,
    `ticket=${hasTicketTabular} paused=${hasPausedTabular} slaRoto=${hasSlaBrokenTabular} espera=${hasWaitTabular} prolongada=${hasProlongedTabular} objetivo=${hasTargetTabular}`);

  // ─── 4. Error inline de sondeo/refresco y coordinación offline ───────────────
  console.log('\n--- 4. Recuperación inline de sondeo y refresco ---');

  const originalGetIncidents = api.coordinator.getIncidents;
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setOnline = (online) => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: online },
      configurable: true,
      writable: true
    });
  };

  try {
    setOnline(true);

    const pollView = buildDashboardInstance({ incidents: clone(kpiIncidents) });
    pollView.lastUpdated = new Date(2026, 11, 15, 10, 30, 0);
    api.coordinator.getIncidents = async () => { throw new Error('Sondeo caído'); };
    await pollView.loadIncidents(true);
    assert('4.1 Un fallo de sondeo conserva filas/KPIs y muestra el aviso con la hora previa',
      pollView.incidents.length === kpiIncidents.length
        && pollView.metrics.totalActive === 4
        && pollView.incidentsError.includes('Sondeo caído')
        && pollView.showPollingError === true
        && pollView.lastUpdatedLabel === '10:30',
      `error=${pollView.incidentsError} show=${pollView.showPollingError} hora=${pollView.lastUpdatedLabel}`);

    const initialView = buildDashboardInstance({ incidents: [] });
    api.coordinator.getIncidents = async () => { throw new Error('Carga inicial caída'); };
    await initialView.loadIncidents(false);
    assert('4.2 Un fallo de carga inicial sin filas deja isLoading=false, aviso visible y reintento',
      initialView.isLoading === false
        && initialView.incidents.length === 0
        && initialView.incidentsError.includes('Carga inicial caída')
        && initialView.showPollingError === true
        && initialView.lastUpdatedLabel === 'Sin actualización previa');

    api.coordinator.getIncidents = async () => clone([kpiIncidents[2]]);
    await pollView.loadIncidents(true);
    assert('4.3 Una recarga exitosa retira el aviso inline y actualiza lastUpdated',
      pollView.incidentsError === ''
        && pollView.showPollingError === false
        && pollView.incidents.length === 1
        && pollView.lastUpdated instanceof Date
        && pollView.lastUpdatedLabel !== 'Sin actualización previa');

    const refreshView = buildDashboardInstance({ incidents: clone(kpiIncidents) });
    api.coordinator.getIncidents = async () => { throw new Error('Refresco caído'); };
    await refreshView.refreshIncidentRow(1);
    assert('4.4 Un fallo de refreshIncidentRow conserva la fila y enciende el aviso inline',
      refreshView.incidents.length === kpiIncidents.length
        && refreshView.incidentsError.includes('Refresco caído')
        && refreshView.showPollingError === true);

    api.coordinator.getIncidents = async () => [{ ...kpiIncidents[0], status: 'IN_PROGRESS' }];
    await refreshView.refreshIncidentRow(1);
    assert('4.5 Un refreshIncidentRow exitoso sustituye la fila y retira el aviso',
      refreshView.incidents.find((row) => row.id === 1).status === 'IN_PROGRESS'
        && refreshView.incidentsError === ''
        && refreshView.showPollingError === false);

    const retryView = buildDashboardInstance({ incidents: clone(kpiIncidents) });
    const retryCalls = [];
    retryView.loadIncidents = async (silent) => { retryCalls.push(silent); };
    await retryView.retryPolling();
    assert('4.6 Reintentar relanza loadIncidents(false)',
      retryCalls.length === 1 && retryCalls[0] === false);

    setOnline(false);
    const offlineView = buildDashboardInstance({ incidents: clone(kpiIncidents) });
    api.coordinator.getIncidents = async () => { throw new Error('Sin red'); };
    await offlineView.loadIncidents(true);
    assert('4.7 Sin conexión el fallo no duplica el aviso inline (ConnectionStateBanner gobierna offline)',
      offlineView.incidents.length === kpiIncidents.length
        && offlineView.incidentsError.includes('Sin red')
        && offlineView.showPollingError === false
        && !template.includes('<ConnectionStateBanner'));

    setOnline(true);
    assert('4.8 Al volver la conexión el aviso inline reaparece con el error almacenado',
      offlineView.showPollingError === true);
  } finally {
    api.coordinator.getIncidents = originalGetIncidents;
    if (navigatorDescriptor) {
      Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
    } else {
      delete globalThis.navigator;
    }
  }
}

runTests()
  .catch((error) => {
    console.error('Error fatal en ejecución de tests:', error);
    failures++;
  })
  .finally(() => {
    console.log('\n======================================================================');
    console.log(` Aserciones: ${assertions} | Fallos: ${failures}`);
    if (failures === 0) {
      console.log(' RESULTADO: 100% EN VERDE. SUPERFICIE TRIAJE Y AVISOS T-EC-06 VERIFICADA.');
    } else {
      console.error(` RESULTADO: FALLAN ${failures} ASERCIONES.`);
    }
    console.log('======================================================================\n');
    if (failures > 0) {
      process.exit(1);
    }
  });
