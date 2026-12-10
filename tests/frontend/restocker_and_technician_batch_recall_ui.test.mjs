/**
 * VendGuard - Frontend Test Suite (restocker_and_technician_batch_recall_ui.test.mjs)
 *
 * Certifica la integración móvil de la retirada sanitaria de lotes (Módulo 41,
 * T-BRC-13): banner VAN_STOCK, acción del Bloque 1, aviso QA-1, Acta A4 QA-6,
 * respaldo SAT con campaña única, badge `recalled_in_route_qty` (QA-3) y
 * origen `BATCH_RECALL` en el libro M29.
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
import { RestockerRouteView } from '../../public/assets/js/components/RestockerRouteView.js';
import { TechnicianRouteView } from '../../public/assets/js/views/TechnicianRouteView.js';
import { CoordinatorProductLoadingTab } from '../../public/assets/js/components/CoordinatorProductLoadingTab.js';
import { CoordinatorSanitarySpoilageTab } from '../../public/assets/js/components/CoordinatorSanitarySpoilageTab.js';
import { BatchRecallExecutionModal } from '../../public/assets/js/components/BatchRecallExecutionModal.js';

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - M41 Mobile Batch Recall UI (T-BRC-13)');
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
const restockerSource = readPublic('/assets/js/components/RestockerRouteView.js');
const technicianSource = readPublic('/assets/js/views/TechnicianRouteView.js');
const loadingSource = readPublic('/assets/js/components/CoordinatorProductLoadingTab.js');
const spoilageSource = readPublic('/assets/js/components/CoordinatorSanitarySpoilageTab.js');

// ─────────────────────────────────────────────────────────────────────────────
// 1. Reponedor: banner VAN_STOCK y acción del Bloque 1
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'El reponedor carga las retiradas pendientes y registra los modales del módulo',
  restockerSource.includes('BatchRecallExecutionModal')
    && restockerSource.includes('SanitarySpoilageOfficialActModal')
    && restockerSource.includes('getPendingBatchRecalls')
    && restockerSource.includes('data-testid="restocker-batch-recall-banner"')
);
assert(
  'El banner ofrece la retirada de furgoneta en un toque',
  restockerSource.includes('data-testid="btn-route-batch-recall-van"')
    && restockerSource.includes('data-testid="restocker-batch-recall-result"')
);

const headerPosition = restockerSource.indexOf('data-testid="restocker-header"');
const shiftPosition = restockerSource.indexOf('data-testid="restocker-shift-bar"');
const bannerPosition = restockerSource.indexOf('data-testid="restocker-batch-recall-banner"');
const activeOrderPosition = restockerSource.indexOf('data-testid="restocker-active-loading-order"');
const stockPosition = restockerSource.indexOf('data-testid="restocker-van-stock"');
const lastOrderPosition = restockerSource.indexOf('data-testid="restocker-last-reconciled-order"');
assert(
  'H-41-UI-05: el banner sanitario va después del turno y antes de la orden y el stock',
  headerPosition >= 0
    && shiftPosition > headerPosition
    && bannerPosition > shiftPosition
    && activeOrderPosition > bannerPosition
    && stockPosition > bannerPosition
    && lastOrderPosition > bannerPosition
    && restockerSource.split('data-testid="restocker-batch-recall-banner"').length === 2
);
assert(
  'El Bloque 1 publica la acción de retirada y entiende el disparador BATCH_RECALL_ALERT',
  restockerSource.includes('data-testid="btn-route-execute-batch-recall"')
    && restockerSource.includes('BATCH_RECALL_ALERT')
    && restockerSource.includes('Retirada de lote')
);
assert(
  'QA-1: la cuarentena previa ajena bloquea al reponedor y señala al Técnico SAT',
  restockerSource.includes('data-testid="batch-recall-prior-quarantine-warning"')
    && restockerSource.includes('Cuarentena previa ajena')
    && restockerSource.includes('Técnico SAT')
);
assert(
  'QA-6: el resultado permite abrir el Acta A4 sin importes',
  restockerSource.includes('data-testid="btn-open-batch-recall-act"')
    && restockerSource.includes('Ver Acta A4')
    && !restockerSource.includes('estimated_loss')
);

const restockerVm = buildVm(RestockerRouteView, {
  batchRecallPending: {
    total: 3,
    machines: [
      {
        id: 11,
        campaign_id: 1,
        machine_id: 7,
        machine_code_snapshot: 'VEND-0701',
        location_name_snapshot: 'Hospital del Mar',
        estimated_affected_units: 5,
        quarantine_applied_by_recall: true,
        campaign: {
          id: 1,
          recall_code: 'RET-2026-9001',
          batch_code: 'LOTE-A',
          product_name_snapshot: 'Yogur natural'
        }
      },
      {
        id: 12,
        campaign_id: 2,
        machine_id: 7,
        machine_code_snapshot: 'VEND-0701',
        location_name_snapshot: 'Hospital del Mar',
        estimated_affected_units: 3,
        quarantine_applied_by_recall: false,
        campaign: {
          id: 2,
          recall_code: 'RET-2026-9002',
          batch_code: 'LOTE-B',
          product_name_snapshot: 'Yogur natural'
        }
      }
    ],
    van_targets: [
      {
        id: 21,
        campaign_id: 1,
        target_type: 'VAN_STOCK',
        detected_qty: 4,
        restocker_name: 'Reponedor de prueba',
        campaign: {
          id: 1,
          recall_code: 'RET-2026-9001',
          batch_code: 'LOTE-A',
          product_name_snapshot: 'Yogur natural'
        }
      }
    ]
  }
});

assert(
  'El reponedor agrupa los objetivos por máquina y campaña',
  restockerVm.pendingBatchRecallMachines.length === 2
    && restockerVm.pendingBatchRecallVanTargets.length === 1
    && restockerVm.hasPendingBatchRecalls === true
    && restockerVm.batchRecallTargetsForMachine(7).length === 2
);
assert(
  'QA-1 solo exige Técnico cuando ninguna cuarentena nace de la campaña',
  restockerVm.batchRecallRequiresTechnician(7) === false
);
restockerVm.batchRecallPending.machines[0].quarantine_applied_by_recall = false;
restockerVm.batchRecallPending.machines[1].quarantine_applied_by_recall = false;
assert(
  'QA-1 bloquea la retirada cuando toda la cuarentena es previa y ajena',
  restockerVm.batchRecallRequiresTechnician(7) === true
);
restockerVm.batchRecallPending.machines[0].quarantine_applied_by_recall = true;

restockerVm.openBatchRecallMachine(
  { machine_id: 7, machine_code: 'VEND-0701', machine_type: 'COMBO' },
  { location_id: 3, location_name: 'Hospital del Mar', address: 'Carrer del Mar 1' }
);
assert(
  'La acción del Bloque 1 abre el modal con las campañas de la máquina',
  restockerVm.showBatchRecallModal === true
    && restockerVm.batchRecallMode === 'machine'
    && restockerVm.batchRecallMachine?.id === 7
    && restockerVm.batchRecallTargets.length === 2
    && restockerVm.batchRecallTargets[0].recall_code === 'RET-2026-9001'
    && restockerVm.batchRecallTargets[1].batch_code === 'LOTE-B'
);

restockerVm.openBatchRecallVan(restockerVm.pendingBatchRecallVanTargets[0]);
assert(
  'El banner abre la retirada VAN_STOCK con su objetivo',
  restockerVm.batchRecallMode === 'van'
    && restockerVm.batchRecallVanTarget?.id === 21
    && restockerVm.showBatchRecallModal === true
);

let reloadedAfterRecall = 0;
restockerVm.loadPendingBatchRecalls = async () => { reloadedAfterRecall++; };
restockerVm.handleBatchRecallCompleted({
  spoilage_record: { id: 91, record_code: 'ACTA-MERMA-2026-9101' }
});
assert(
  'La retirada completada cierra el modal y conserva el acta para imprimir',
  restockerVm.showBatchRecallModal === false
    && restockerVm.batchRecallResult?.spoilage_record?.id === 91
    && restockerVm.recallOfficialActRecordId === 91
    && reloadedAfterRecall === 1
);
restockerVm.openRecallOfficialAct(91);
assert(
  'El botón del Acta abre el modal oficial A4 del M29',
  restockerVm.showRecallOfficialActModal === true
);

// ─────────────────────────────────────────────────────────────────────────────
// 2. Técnico SAT: respaldo en línea de campaña única
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'El técnico registra el modal de respaldo y publica su acción',
  technicianSource.includes('BatchRecallExecutionModal')
    && technicianSource.includes('data-testid="btn-technician-batch-recall"')
    && technicianSource.includes('allow-single-campaign-fallback')
    && technicianSource.includes('user-role="TECHNICIAN"')
    && technicianSource.includes('photo-reference')
);
assert(
  'El respaldo explica QA-1 y la resolución de campaña única',
  technicianSource.includes('Respaldo SAT')
    && technicianSource.includes('cuarentena por retirada de lote')
    && technicianSource.includes('campaña única')
);

const technicianVm = buildVm(TechnicianRouteView, {});
technicianVm.openBatchRecallBackup({
  id: 31,
  ticket_code: 'INC-2026-0031',
  machine: { id: 7, code: 'VEND-0701', machine_type: 'COMBO' },
  machine_id: 7,
  photo_path: '/uploads/incidents/evidencia-inc-31.jpg',
  sanitary_resolution_required: true
});
assert(
  'La acción del técnico abre el modal con la máquina y la evidencia del aviso',
  technicianVm.showBatchRecallBackupModal === true
    && technicianVm.batchRecallMachine?.id === 7
    && technicianVm.batchRecallMachine?.machine_type === 'COMBO'
    && technicianVm.batchRecallPhotoReference === '/uploads/incidents/evidencia-inc-31.jpg'
);
technicianVm.handleBatchRecallBackupCompleted({
  spoilage_record: { id: 92, record_code: 'ACTA-MERMA-2026-9102' }
});
assert(
  'El respaldo SAT cierra el modal y anuncia el acta emitida',
  technicianVm.showBatchRecallBackupModal === false
    && technicianVm.feedbackMessage.includes('ACTA-MERMA-2026-9102')
);

// ─────────────────────────────────────────────────────────────────────────────
// 3. Modal: respaldo de campaña única sin allocations
// ─────────────────────────────────────────────────────────────────────────────
const fallbackVm = buildVm(BatchRecallExecutionModal, {
  mode: 'machine',
  machine: { id: 7, code: 'VEND-0701', machine_type: 'COMBO' },
  targets: [],
  userRole: 'TECHNICIAN',
  allowSingleCampaignFallback: true,
  photoReference: '/uploads/incidents/evidencia-inc-31.jpg'
});
fallbackVm.isOnline = true;
fallbackVm.discardedUnitsInput = '4';
fallbackVm.cabinTempInput = '7,5';
fallbackVm.restoredTempInput = '3,5';
fallbackVm.disposalMethod = 'ON_SITE_ORGANIC_SEALED';
fallbackVm.sanitaryNotes = 'Retirada completa con doble bolsa y precinto sanitario.';
assert(
  'El respaldo de campaña única cuenta la campaña y valida unidades, notas y evidencia',
  fallbackVm.pendingCampaignCount === 1
    && fallbackVm.modalSubtitle.includes('1 campaña pendiente')
    && fallbackVm.modalSubtitle.includes('la resolverá el servidor')
    && !fallbackVm.modalSubtitle.includes('0 campaña')
    && fallbackVm.validateBeforeSubmit() === ''
    && fallbackVm.effectiveTotal === 4
    && fallbackVm.hasPhotoEvidence === true
);

let fallbackPayload = null;
const originalTechnicianExecute = api.technician.executeBatchRecallMachine;
api.technician.executeBatchRecallMachine = async (machineId, payload) => {
  fallbackPayload = { machineId, payload };
  return { data: { spoilage_record: { id: 93, record_code: 'ACTA-MERMA-2026-9103' } } };
};
await fallbackVm.submit();
assert(
  'El respaldo envía `discarded_units_count` y delega la campaña al servidor',
  fallbackPayload?.machineId === 7
    && fallbackPayload?.payload.discarded_units_count === 4
    && fallbackPayload?.payload.campaign_allocations === undefined
    && fallbackPayload?.payload.evidence_photo_url === '/uploads/incidents/evidencia-inc-31.jpg'
    && fallbackPayload?.payload.executor_user_id === undefined
);
api.technician.executeBatchRecallMachine = originalTechnicianExecute;

const noFallbackVm = buildVm(BatchRecallExecutionModal, {
  mode: 'machine',
  machine: { id: 7, code: 'VEND-0701', machine_type: 'COMBO' },
  targets: [],
  userRole: 'TECHNICIAN'
});
noFallbackVm.isOnline = true;
assert(
  'Sin respaldo habilitado el modal sigue exigiendo campañas explícitas',
  noFallbackVm.validateBeforeSubmit().includes('No hay campañas pendientes')
);

// ─────────────────────────────────────────────────────────────────────────────
// 4. Coordinación: QA-3 y origen BATCH_RECALL en M29
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'La liquidación M33 transporta `recalled_in_route_qty` y pinta su insignia',
  loadingSource.includes('recalled_in_route_qty')
    && loadingSource.includes('data-testid="product-loading-recalled-in-route"')
);
const loadingVm = buildVm(CoordinatorProductLoadingTab, {});
const reconcileItem = {
  product_id: 1,
  product_sku: 'YOG-001',
  product_name: 'Yogur natural',
  batch_code: 'LOTE-A',
  dispatched_qty: 10,
  van_stock_before_reconcile: 10,
  restocked_in_machines_qty: 0,
  withdrawn_spoilage_qty: 0,
  counted_return_qty: 10,
  recalled_in_route_qty: 4
};
assert(
  'El badge QA-3 no altera el cuadre del lote',
  loadingVm.reconcileExpected(reconcileItem) === 10
    && loadingVm.reconcileDiscrepancy(reconcileItem) === 0
);

const spoilageVm = buildVm(CoordinatorSanitarySpoilageTab, {});
assert(
  'El filtro de origen M29 incluye la retirada sanitaria de lote',
  spoilageVm.originOptions.some((option) => option.value === 'BATCH_RECALL')
    && spoilageVm.originLabel('BATCH_RECALL').includes('Retirada sanitaria')
    && spoilageSource.includes('BATCH_RECALL')
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log('======================================================================');

process.exit(failures > 0 ? 1 : 0);
