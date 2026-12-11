/**
 * VendGuard - Frontend Test Suite (coordinator_batch_recall_tab.test.mjs)
 *
 * Certifica la consola de Coordinación de la retirada sanitaria de lotes
 * (Módulo 41, T-BRC-14): 4 KPIs globales inmunes al filtro, asistente
 * preview + activación, tabla filtrable, detalle con ejecución unificada,
 * depuración M33 (Q2=A), cierre, anulación, Informe A4 y CSV BOM.
 *
 * Dogma Vanilla: runner ES Module puro sin dependencias externas.
 */

const storageMock = new Map();
globalThis.localStorage = {
  getItem: (k) => storageMock.get(k) ?? null,
  setItem: (k, v) => storageMock.set(k, String(v)),
  removeItem: (k) => storageMock.delete(k),
  clear: () => storageMock.clear()
};
globalThis.sessionStorage = { ...globalThis.localStorage };

import { readFileSync } from 'node:fs';
import { api } from '../../public/assets/js/api.js';
import { CoordinatorBatchRecallSubTab } from '../../public/assets/js/components/CoordinatorBatchRecallSubTab.js';

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - M41 Coordinator Console (T-BRC-14)');
console.log('======================================================================\n');

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.log(`  [FAIL] ${description}`);
    if (details) console.log(`         ${details}`);
    failures++;
  }
}

function buildVm(component, overrides = {}) {
  const events = [];
  const vm = {
    ...component.data(),
    ...component.methods,
    $emit: (event, payload) => events.push({ event, payload })
  };
  for (const [name, getter] of Object.entries(component.computed || {})) {
    Object.defineProperty(vm, name, { get: getter, configurable: true });
  }
  for (const [name, value] of Object.entries(overrides)) {
    Object.defineProperty(vm, name, { value, writable: true, configurable: true, enumerable: true });
  }
  vm.events = events;
  return vm;
}

const readPublic = (path) => readFileSync(new URL(`../../public${path}`, import.meta.url), 'utf8');
const componentSource = readPublic('/assets/js/components/CoordinatorBatchRecallSubTab.js');
const dashboardSource = readPublic('/assets/js/views/CoordinatorDashboardView.js');
const swSource = readPublic('/sw.js');

const CAMPAIGNS = [
  {
    id: 5,
    recall_code: 'RET-2026-9005',
    product_sku_snapshot: 'YOG-001',
    product_name_snapshot: 'Yogur natural',
    batch_code: 'LOTE-2026-11A',
    status: 'ACTIVE',
    status_label: 'Activa',
    pending_targets_total: 3,
    created_at: '2026-12-09 09:00:00+00'
  },
  {
    id: 4,
    recall_code: 'RET-2026-9004',
    product_sku_snapshot: 'LAC-002',
    product_name_snapshot: 'Leche entera',
    batch_code: 'LOTE-2026-10B',
    status: 'CLOSED',
    status_label: 'Cerrada',
    pending_targets_total: 0,
    created_at: '2026-12-01 09:00:00+00'
  }
];

const KPIS = {
  active_campaigns: 1,
  quarantined_machines: 2,
  pending_van_targets: 1,
  total_estimated_loss_eur: 87.5
};

const DETAIL = {
  campaign: {
    id: 5,
    recall_code: 'RET-2026-9005',
    product_name_snapshot: 'Yogur natural',
    product_sku_snapshot: 'YOG-001',
    batch_code: 'LOTE-2026-11A',
    status: 'ACTIVE',
    status_label: 'Activa',
    alert_reason: 'Alerta de proveedor por listeria en el lote afectado.'
  },
  machine_targets: [
    {
      id: 51,
      campaign_id: 5,
      machine_id: 7,
      machine_code_snapshot: 'VEND-0701',
      location_name_snapshot: 'Hospital del Mar',
      target_origin_label: 'Carril directo',
      estimated_affected_units: 5,
      discarded_units_count: 0,
      status: 'PENDING',
      status_label: 'Pendiente',
      quarantine_applied_by_recall: true,
      estimated_loss_eur: 12.5
    }
  ],
  van_targets: [
    {
      id: 61,
      campaign_id: 5,
      target_type: 'LOADING_ORDER_ITEM',
      target_type_label: 'Línea de orden M33',
      restocker_name_snapshot: 'Marta Reponedora',
      loading_order_code_snapshot: 'PLO-2026-0061',
      detected_qty: 4,
      withdrawn_units_count: 0,
      status: 'PENDING',
      status_label: 'Pendiente',
      estimated_loss_eur: 10
    }
  ],
  counts: { machine_targets: 1, van_targets: 1 }
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. Estructura, KPIs y montaje
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'La consola publica los cuatro KPIs globales y el testid raíz',
  componentSource.includes('data-testid="coordinator-batch-recall-subtab"')
    && ['batch-recall-kpi-active', 'batch-recall-kpi-machines', 'batch-recall-kpi-vans', 'batch-recall-kpi-loss']
      .every((testid) => componentSource.includes(`testid: '${testid}'`))
);
assert(
  'La consola registra los modales de ejecución e informe y la tabla filtrable',
  componentSource.includes('BatchRecallExecutionModal')
    && componentSource.includes('BatchRecallReportModal')
    && componentSource.includes('data-testid="batch-recall-table"')
    && componentSource.includes('data-testid="batch-recall-filter-status"')
    && componentSource.includes('data-testid="batch-recall-apply-filters"')
);
const statusOptionsSource = componentSource.match(/const STATUS_OPTIONS = \[([\s\S]*?)\];/)?.[1] ?? '';
const statusLabels = [...statusOptionsSource.matchAll(/label: '([^']+)'/g)].map((match) => match[1]);
assert(
  'El filtro de estado usa etiquetas cortas que caben en su control compacto',
  statusLabels.length === 4 && statusLabels.every((label) => label.length <= 10),
  JSON.stringify(statusLabels)
);
assert(
  'Incluye preview, activación, depuración Q2=A, cierre, anulación y CSV',
  componentSource.includes('getBatchRecallPreview')
    && componentSource.includes('createBatchRecall')
    && componentSource.includes('purgeBatchRecallOrderItem')
    && componentSource.includes('closeBatchRecall')
    && componentSource.includes('cancelBatchRecall')
    && componentSource.includes('exportBatchRecallCsv')
);
assert(
  'La consola no introduce literales hexadecimales',
  !/#[0-9a-fA-F]{3,8}\b/.test(componentSource)
);
assert(
  'Coordinación monta la sub-pestaña y el Service Worker la precachea',
  dashboardSource.includes('CoordinatorBatchRecallSubTab')
    && dashboardSource.includes('data-testid="subtab-preventive-batch-recall"')
    && dashboardSource.includes("activePreventiveSubTab === 'batch-recall'")
    && swSource.includes("'/assets/js/components/CoordinatorBatchRecallSubTab.js'")
);

const vm = buildVm(CoordinatorBatchRecallSubTab, {});
assert(
  'El estado inicial declara los cuatro KPIs a cero y el formulario de preview',
  vm.kpiCards.length === 4
    && vm.kpiCards[3].value.includes('0,00')
    && vm.canPreview === false
    && vm.canActivate === false
);
assert(
  'El KPI de furgonetas nombra también las líneas de orden M33',
  vm.kpiCards[2].label === 'Furgonetas / órdenes pendientes',
  vm.kpiCards[2].label
);

const originalList = api.coordinator.getBatchRecalls;
const originalProducts = api.coordinator.getProducts;
const originalUsers = api.coordinator.getUsers;

api.coordinator.getBatchRecalls = async (params = {}) => ({
  data: {
    campaigns: params.status === 'ACTIVE' ? [CAMPAIGNS[0]] : CAMPAIGNS,
    kpis: KPIS,
    limit: 50,
    offset: 0
  }
});
api.coordinator.getProducts = async () => ({
  data: { products: [{ id: 1, sku: 'YOG-001', name: 'Yogur natural' }] }
});
api.coordinator.getUsers = async () => ({
  data: {
    users: [
      { id: 44, name: 'Marta Reponedora', role: 'RESTOCKER', is_active: true },
      { id: 45, name: 'Técnico SAT', role: 'TECHNICIAN', is_active: true },
      { id: 9, name: 'Carla Coordinadora', role: 'COORDINATOR', is_active: true }
    ]
  }
});

await vm.loadAll();
assert(
  'La carga inicial trae campañas, KPIs globales, productos y ejecutores',
  vm.campaigns.length === 2
    && vm.kpis.active_campaigns === 1
    && vm.kpis.quarantined_machines === 2
    && vm.products.length === 1
    && vm.executorOptions.length === 2
);

vm.filters.status = 'ACTIVE';
await vm.loadCampaigns();
assert(
  'Filtrar la tabla no altera los KPIs globales',
  vm.campaigns.length === 1
    && vm.kpis.active_campaigns === 1
    && vm.kpis.pending_van_targets === 1
    && vm.kpis.total_estimated_loss_eur === 87.5
);
vm.filters.status = '';

// ─────────────────────────────────────────────────────────────────────────────
// 2. Preview y activación
// ─────────────────────────────────────────────────────────────────────────────
const originalPreview = api.coordinator.getBatchRecallPreview;
const originalCreate = api.coordinator.createBatchRecall;

api.coordinator.getBatchRecallPreview = async (params) => ({
  data: {
    product: { id: 1, sku: 'YOG-001', name: 'Yogur natural' },
    batch_code: params.batch_code,
    already_active: false,
    machines: [{ machine_id: 7, machine_code: 'VEND-0701' }],
    van_stocks: [{ van_stock_id: 3 }],
    loading_order_items: [{ order_item_id: 8 }],
    summary: {
      machines_direct: 1,
      machines_mixed: 0,
      machines_total: 1,
      van_stocks_total: 1,
      loading_order_items_total: 1,
      estimated_machine_units: 5,
      estimated_van_units: 4,
      estimated_order_units: 2
    }
  }
});

vm.previewForm.product_id = '1';
vm.previewForm.batch_code = 'lote-2026-11a';
assert('El preview exige producto y lote', vm.canPreview === true);

await vm.previewRecall();
assert(
  'El preview agrupa los tres radares sin mutar la campaña',
  vm.previewSummary.machines_total === 1
    && vm.previewSummary.van_stocks_total === 1
    && vm.previewSummary.loading_order_items_total === 1
    && vm.previewAlreadyActive === false
);

vm.activationForm.alert_reason = 'Alerta de proveedor por listeria en el lote afectado.';
assert(
  'La activación exige un motivo sanitario real de 20 a 1.000 caracteres',
  vm.alertReasonValid === true
    && vm.canActivate === true
    && vm.alertReasonLength > 20
);
vm.activationForm.alert_reason = 'corto';
assert('Un motivo corto bloquea la activación', vm.canActivate === false && vm.alertReasonValid === false);
vm.activationForm.alert_reason = 'Alerta de proveedor por listeria en el lote afectado.';

let activationPayload = null;
api.coordinator.createBatchRecall = async (payload) => {
  activationPayload = payload;
  return {
    data: {
      campaign: { recall_code: 'RET-2026-9005' },
      counts: { machine_targets: 1, van_targets: 1 }
    }
  };
};
await vm.activateRecall();
assert(
  'La activación envía producto, lote y motivo, y limpia el asistente',
  activationPayload?.product_id === 1
    && activationPayload?.batch_code === 'LOTE-2026-11A'
    && activationPayload?.alert_reason === 'Alerta de proveedor por listeria en el lote afectado.'
    && activationPayload?.supplier_reference === null
    && vm.successMessage.includes('RET-2026-9005')
    && vm.preview === null,
  JSON.stringify({ activationPayload, successMessage: vm.successMessage, preview: vm.preview, canActivate: vm.canActivate })
);
api.coordinator.getBatchRecallPreview = originalPreview;
api.coordinator.createBatchRecall = originalCreate;

// ─────────────────────────────────────────────────────────────────────────────
// 3. Detalle, ejecución y depuración Q2=A
// ─────────────────────────────────────────────────────────────────────────────
const originalDetail = api.coordinator.getBatchRecall;
api.coordinator.getBatchRecall = async () => ({ data: DETAIL });

await vm.openDetail(CAMPAIGNS[0]);
assert(
  'El detalle carga objetivos de máquina y de orden M33',
  vm.showDetailModal === true
    && vm.detailCampaign?.recall_code === 'RET-2026-9005'
    && vm.machineTargets.length === 1
    && vm.vanTargets.length === 1
    && vm.selectedExecutorId === '44'
);
assert(
  'El detalle calcula pendientes y bloquea el cierre con objetivos abiertos',
  vm.pendingMachineTargets.length === 1
    && vm.pendingVanTargets.length === 1
    && vm.pendingDetailTargets === 2
    && vm.purgeableTargets.length === 1
    && vm.detailEstimatedLoss.includes('22,50')
    && vm.detailCanClose === false
    && vm.closeBlockedReason.includes('2 objetivos pendientes')
    && vm.detailCanCancel === true
);
vm.openClose();
assert(
  'El cierre no se abre mientras haya objetivos pendientes',
  vm.showCloseModal === false
    && componentSource.includes(':disabled="!detailCanClose"')
    && componentSource.includes('data-testid="batch-recall-close-blocked"')
);

vm.openMachineExecution(DETAIL.machine_targets[0]);
assert(
  'La ejecución unificada usa el ejecutor designado y las campañas de la máquina',
  vm.showExecutionModal === true
    && vm.executionMachine?.id === 7
    && vm.executionTargets.length === 1
    && vm.executionTargets[0].recall_code === 'RET-2026-9005'
    && vm.executionTargets[0].quarantine_applied_by_recall === true
);
vm.showExecutionModal = false;

const vanStockTarget = {
  ...DETAIL.van_targets[0],
  id: 62,
  target_type: 'VAN_STOCK',
  target_type_label: 'Stock de furgoneta',
  restocker_id: 44,
  loading_order_code_snapshot: null,
  detected_qty: 6
};
const detailBeforeVan = vm.detail;
vm.detail = { ...DETAIL, machine_targets: [], van_targets: [vanStockTarget] };
assert(
  'El detalle ofrece a Coordinación retirar el stock de una furgoneta',
  vm.canExecuteVan(vanStockTarget) === true
    && componentSource.includes('batch-recall-execute-van-')
    && componentSource.includes('Retirar furgoneta')
    && componentSource.includes('La retirada de furgoneta la ejecuta el reponedor titular')
    && componentSource.includes(':mode="executionMode"')
    && componentSource.includes(':target="executionVanTarget"')
    && componentSource.includes(':photo-uploader="uploadEvidencePhoto"')
    && componentSource.includes('uploadBatchRecallEvidence')
);
vm.openVanExecution(vanStockTarget);
assert(
  'La retirada de furgoneta abre el modal van con el reponedor titular como ejecutor',
  vm.showExecutionModal === true
    && vm.executionMode === 'van'
    && vm.executionVanTarget?.id === 62
    && vm.executionVanTarget?.campaign?.recall_code === 'RET-2026-9005'
    && vm.executionVanTarget?.campaign?.batch_code === 'LOTE-2026-11A'
    && vm.executionExecutorId === '44'
    && vm.executionMachine === null
    && vm.executionTargets.length === 0
);
vm.showExecutionModal = false;
vm.executionMode = 'machine';
vm.executionVanTarget = null;
vm.executionExecutorId = '';
vm.detail = detailBeforeVan;

const originalEvidenceUpload = api.coordinator.uploadBatchRecallEvidence;
let evidenceUpload = null;
api.coordinator.uploadBatchRecallEvidence = async (file, name) => {
  evidenceUpload = { file, name };
  return { data: { photo_evidence_url: '/uploads/evidencia-coordinacion.png' } };
};
const evidenceResponse = await vm.uploadEvidencePhoto({ name: 'evidencia.png' }, 'evidencia.png');
assert(
  'Coordinación sube la evidencia por su propio canal antes de ejecutar la retirada',
  evidenceUpload?.file?.name === 'evidencia.png'
    && evidenceUpload?.name === 'evidencia.png'
    && evidenceResponse.data.photo_evidence_url === '/uploads/evidencia-coordinacion.png'
);
api.coordinator.uploadBatchRecallEvidence = originalEvidenceUpload;

const originalPurge = api.coordinator.purgeBatchRecallOrderItem;
let purgePayload = null;
api.coordinator.purgeBatchRecallOrderItem = async (targetId, payload) => {
  purgePayload = { targetId, payload };
  return { data: { order_cancelled: true } };
};
vm.openPurge(DETAIL.van_targets[0]);
vm.purgeReason = 'Línea bloqueada por retirada sanitaria del lote y depurada antes del despacho.';
assert('La depuración exige un motivo real', vm.purgeReasonValid === true);
await vm.submitPurge();
assert(
  'La depuración envía el target y el motivo Q2=A',
  purgePayload?.targetId === 61
    && purgePayload?.payload.purge_reason.includes('retirada sanitaria')
    && vm.showPurgeModal === false
    && vm.successMessage.includes('orden de carga cancelada'),
  JSON.stringify({ purgePayload, successMessage: vm.successMessage, purgeError: vm.purgeError, showPurgeModal: vm.showPurgeModal })
);
api.coordinator.purgeBatchRecallOrderItem = originalPurge;

// ─────────────────────────────────────────────────────────────────────────────
// 4. Cierre, anulación, informe y CSV
// ─────────────────────────────────────────────────────────────────────────────
const originalClose = api.coordinator.closeBatchRecall;
const originalCancel = api.coordinator.cancelBatchRecall;
const originalExport = api.coordinator.exportBatchRecallCsv;

let closePayload = null;
api.coordinator.closeBatchRecall = async (campaignId, payload) => {
  closePayload = { campaignId, payload };
  return { data: {} };
};
const resolvedDetail = {
  ...DETAIL,
  machine_targets: [{ ...DETAIL.machine_targets[0], status: 'RESOLVED' }],
  van_targets: [{ ...DETAIL.van_targets[0], status: 'RESOLVED' }]
};
api.coordinator.getBatchRecall = async () => ({ data: resolvedDetail });
await vm.openDetail(CAMPAIGNS[0]);
assert(
  'El cierre se habilita cuando todos los objetivos están resueltos',
  vm.pendingDetailTargets === 0
    && vm.detailCanClose === true
    && vm.closeBlockedReason === ''
);
vm.openClose();
vm.closeNotes = 'Cierre tras verificar todas las máquinas y furgonetas afectadas.';
await vm.closeCampaign();
assert(
  'El cierre transporta las notas y refresca la consola',
  closePayload?.campaignId === 5
    && closePayload?.payload.closure_notes.includes('verificar')
    && vm.showCloseModal === false
);

let cancelPayload = null;
api.coordinator.cancelBatchRecall = async (campaignId, payload) => {
  cancelPayload = { campaignId, payload };
  return { data: {} };
};
api.coordinator.getBatchRecall = async () => ({ data: DETAIL });
await vm.openDetail(CAMPAIGNS[0]);
vm.openCancel();
vm.cancelReason = 'corto';
assert('Una anulación sin motivo real no se envía', vm.cancelReasonValid === false);
vm.cancelReason = 'Falsa alarma confirmada por el proveedor y el lote queda liberado.';
await vm.cancelCampaign();
assert(
  'La anulación por falsa alarma exige motivo y envía la campaña',
  cancelPayload?.campaignId === 5
    && cancelPayload?.payload.cancel_reason.includes('Falsa alarma')
    && vm.showCancelModal === false,
  JSON.stringify({ cancelPayload, cancelError: vm.cancelError, showCancelModal: vm.showCancelModal })
);

let exportedId = null;
api.coordinator.exportBatchRecallCsv = async (campaignId) => { exportedId = campaignId; return true; };
await vm.exportCsv(CAMPAIGNS[0]);
assert('El CSV se descarga para la campaña seleccionada', exportedId === 5);

vm.openReport(CAMPAIGNS[0]);
assert(
  'El Informe A4 se abre con la campaña seleccionada',
  vm.showReportModal === true && vm.reportCampaignId === 5
);

api.coordinator.getBatchRecalls = originalList;
api.coordinator.getProducts = originalProducts;
api.coordinator.getUsers = originalUsers;
api.coordinator.getBatchRecall = originalDetail;
api.coordinator.closeBatchRecall = originalClose;
api.coordinator.cancelBatchRecall = originalCancel;
api.coordinator.exportBatchRecallCsv = originalExport;

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log('======================================================================');

process.exit(failures > 0 ? 1 : 0);
