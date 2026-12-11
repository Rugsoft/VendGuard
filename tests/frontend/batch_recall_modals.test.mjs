/**
 * VendGuard - Frontend Test Suite (batch_recall_modals.test.mjs)
 *
 * Certifica la capa frontend de la retirada sanitaria de lotes (Módulo 41,
 * T-BRC-12): contrato `api.*` de las 15 rutas, retirada unificada en máquina
 * (`campaign_allocations[]`, Q1=A), retirada `VAN_STOCK`, aviso expreso
 * Art. V.4 junto a `sanitary_notes` (QA-2), bloqueo sin conexión (C3),
 * validación de foto ≤ 5 MB (Art. V.5), Informe Consolidado A4 imprimible
 * sin importes y bump del Service Worker a `vendguard-app-shell-v38`.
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
import { BatchRecallExecutionModal } from '../../public/assets/js/components/BatchRecallExecutionModal.js';
import { BatchRecallReportModal } from '../../public/assets/js/components/BatchRecallReportModal.js';

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - M41 Batch Recall Modals (T-BRC-12)');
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
const apiSource = readPublic('/assets/js/api.js');
const swSource = readPublic('/sw.js');
const executionSource = readPublic('/assets/js/components/BatchRecallExecutionModal.js');
const reportSource = readPublic('/assets/js/components/BatchRecallReportModal.js');
const stylesSource = readPublic('/assets/css/styles.css');

const machine = { id: 7, code: 'VEND-0701', machine_type: 'COMBO', location_name: 'Hospital del Mar' };
const machineTargets = [
  {
    id: 11,
    campaign_id: 1,
    recall_code: 'RET-2026-9001',
    batch_code: 'LOTE-2026-11A',
    product_name: 'Yogur natural',
    estimated_affected_units: 5,
    quarantine_applied_by_recall: true,
    status: 'PENDING'
  },
  {
    id: 12,
    campaign_id: 2,
    recall_code: 'RET-2026-9002',
    batch_code: 'LOTE-2026-11B',
    product_name: 'Yogur natural',
    estimated_affected_units: 3,
    quarantine_applied_by_recall: true,
    status: 'PENDING'
  }
];

const uploader = async () => ({ data: { photo_evidence_url: '/uploads/evidence-batch-recall.jpg' } });
const validNotes = 'Retirada completa con guantes y doble bolsa sanitaria precintada.';

// ─────────────────────────────────────────────────────────────────────────────
// 1. Contrato api.* y Service Worker v38
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'api.coordinator publica las 12 rutas de campañas del Módulo 41',
  typeof api.coordinator.getBatchRecallPreview === 'function'
    && typeof api.coordinator.getBatchRecalls === 'function'
    && typeof api.coordinator.getBatchRecall === 'function'
    && typeof api.coordinator.createBatchRecall === 'function'
    && typeof api.coordinator.closeBatchRecall === 'function'
    && typeof api.coordinator.cancelBatchRecall === 'function'
    && typeof api.coordinator.getBatchRecallReport === 'function'
    && typeof api.coordinator.exportBatchRecallCsv === 'function'
    && typeof api.coordinator.executeBatchRecallMachine === 'function'
    && typeof api.coordinator.executeBatchRecallVanTarget === 'function'
    && typeof api.coordinator.purgeBatchRecallOrderItem === 'function'
    && typeof api.coordinator.uploadBatchRecallEvidence === 'function'
    && apiSource.includes('/coordinator/batch-recalls/preview')
    && apiSource.includes('/coordinator/batch-recalls/export-csv')
    && apiSource.includes('/coordinator/batch-recalls/evidence-photo')
);
assert(
  'api.restocker y api.technician publican las rutas móviles de retirada',
  typeof api.restocker.getPendingBatchRecalls === 'function'
    && typeof api.restocker.executeBatchRecallMachine === 'function'
    && typeof api.restocker.executeBatchRecallVanTarget === 'function'
    && typeof api.technician.executeBatchRecallMachine === 'function'
    && apiSource.includes('/restocker/batch-recalls/pending')
    && apiSource.includes('/technician/batch-recalls/machines/')
);
assert(
  'El Service Worker sube a v38 y precachea los dos modales nuevos',
  /const CACHE_NAME = 'vendguard-app-shell-v38'/.test(swSource)
    && swSource.includes("'/assets/js/components/BatchRecallExecutionModal.js'")
    && swSource.includes("'/assets/js/components/BatchRecallReportModal.js'")
);

// ─────────────────────────────────────────────────────────────────────────────
// 2. Retirada unificada en máquina (Q1=A, QA-2, C3, Art. V.5)
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'El modal declara allocationes multi-campaña, aviso QA-2 y bloqueo sin conexión',
  executionSource.includes('campaign_allocations')
    && executionSource.includes('data-testid="batch-recall-privacy-notice"')
    && executionSource.includes('se imprimirán en el Acta Oficial A4')
    && executionSource.includes('Sin conexión')
    && executionSource.includes('5 * 1024 * 1024')
);
assert(
  'El modal no pide ni muestra importes económicos',
  !executionSource.includes('unit_cost')
    && !executionSource.includes('estimated_loss')
    && !executionSource.includes('estimated_merchandise_loss')
);

const machineVm = buildVm(BatchRecallExecutionModal, {
  mode: 'machine',
  machine,
  targets: machineTargets,
  userRole: 'RESTOCKER',
  photoUploader: uploader
});
machineVm.isOnline = true;
machineVm.allocations = { 1: '5', 2: '3' };
machineVm.cabinTempInput = '7,5';
machineVm.restoredTempInput = '3,5';
machineVm.disposalMethod = 'ON_SITE_ORGANIC_SEALED';
machineVm.sanitaryNotes = validNotes;
machineVm.photoFile = { size: 1024, type: 'image/jpeg', name: 'evidencia.jpg' };

assert(
  'La retirada multi-campaña valida el reparto y la foto',
  machineVm.validateBeforeSubmit() === ''
    && machineVm.allocationRows.length === 2
    && machineVm.allocationTotal === 8
);

machineVm.isOnline = false;
assert(
  'C3: sin conexión el envío se bloquea con un motivo explícito',
  machineVm.validateBeforeSubmit().includes('Sin conexión')
    && machineVm.validateBeforeSubmit().includes('C3')
);
machineVm.isOnline = true;

machineVm.handlePhotoChange({
  target: {
    files: [{ size: 6 * 1024 * 1024, type: 'image/jpeg', name: 'demasiado-grande.jpg' }],
    value: ''
  }
});
assert(
  'Art. V.5: una foto de más de 5 MB se rechaza en el cliente',
  machineVm.photoError.includes('5 MB') && machineVm.photoFile === null
);
machineVm.photoFile = { size: 1024, type: 'image/jpeg', name: 'evidencia.jpg' };

const originalMachineExecute = api.restocker.executeBatchRecallMachine;
let machinePayload = null;
api.restocker.executeBatchRecallMachine = async (machineId, payload) => {
  machinePayload = { machineId, payload };
  return { data: { targets: [{ status: 'RESOLVED' }], spoilage_record: { record_code: 'ACTA-MERMA-2026-9101' } } };
};
machineVm.loadPending = async () => {};
await machineVm.submit();

assert(
  'La retirada envía todas las campañas con sus unidades y la evidencia subida',
  machinePayload?.machineId === 7
    && machinePayload?.payload.campaign_allocations.length === 2
    && machinePayload?.payload.campaign_allocations[0].campaign_id === 1
    && machinePayload?.payload.campaign_allocations[1].units === 3
    && machinePayload?.payload.evidence_photo_url === '/uploads/evidence-batch-recall.jpg'
    && machinePayload?.payload.sanitary_notes === validNotes
    && machinePayload?.payload.empty_machine_confirmed === false
);
assert(
  'El resultado emite `completed` con el acta emitida',
  machineVm.result?.spoilage_record?.record_code === 'ACTA-MERMA-2026-9101'
    && machineVm.events.some((entry) => entry.event === 'completed')
);
api.restocker.executeBatchRecallMachine = originalMachineExecute;

const coordinatorVm = buildVm(BatchRecallExecutionModal, {
  mode: 'machine',
  machine,
  targets: [machineTargets[0]],
  userRole: 'COORDINATOR',
  executorUserId: 44,
  photoUploader: uploader
});
coordinatorVm.isOnline = true;
coordinatorVm.allocations = { 1: '0' };
coordinatorVm.emptyMachineConfirmed = true;
coordinatorVm.cabinTempInput = '7,5';
coordinatorVm.restoredTempInput = '3,5';
coordinatorVm.disposalMethod = 'NOT_APPLICABLE_EMPTY';
coordinatorVm.sanitaryNotes = validNotes;
coordinatorVm.photoFile = { size: 1024, type: 'image/jpeg', name: 'vacia.jpg' };
let coordinatorPayload = null;
const originalCoordinatorExecute = api.coordinator.executeBatchRecallMachine;
api.coordinator.executeBatchRecallMachine = async (machineId, payload) => {
  coordinatorPayload = { machineId, payload };
  return { data: { targets: [{ status: 'RESOLVED' }] } };
};
coordinatorVm.loadPending = async () => {};
await coordinatorVm.submit();
assert(
  'Coordinación designa al ejecutor y confirma la máquina vacía',
  coordinatorPayload?.payload.executor_user_id === 44
    && coordinatorPayload?.payload.empty_machine_confirmed === true
    && coordinatorPayload?.payload.campaign_allocations[0].units === 0
    && coordinatorPayload?.payload.disposal_method === 'NOT_APPLICABLE_EMPTY'
);
api.coordinator.executeBatchRecallMachine = originalCoordinatorExecute;

// ─────────────────────────────────────────────────────────────────────────────
// 3. Retirada VAN_STOCK y notas QA-2
// ─────────────────────────────────────────────────────────────────────────────
const vanVm = buildVm(BatchRecallExecutionModal, {
  mode: 'van',
  target: {
    id: 21,
    campaign_id: 1,
    recall_code: 'RET-2026-9001',
    batch_code: 'LOTE-2026-11A',
    target_type: 'VAN_STOCK',
    detected_qty: 4,
    restocker_name: 'Reponedor de prueba'
  },
  userRole: 'RESTOCKER',
  photoUploader: uploader
});
const nestedVanVm = buildVm(BatchRecallExecutionModal, {
  mode: 'van',
  target: {
    id: 22,
    campaign: {
      recall_code: 'RET-2026-9002',
      batch_code: 'L-SAND-2602'
    },
    target_type: 'VAN_STOCK',
    detected_qty: 12,
    restocker_name: 'Reponedor de prueba'
  },
  userRole: 'RESTOCKER',
  photoUploader: uploader
});
assert(
  'El modal de furgoneta resuelve campaña y lote anidados',
  nestedVanVm.modalSubtitle === 'RET-2026-9002 · lote L-SAND-2602'
    && nestedVanVm.vanRecallCode === 'RET-2026-9002'
    && nestedVanVm.vanBatchLabel === 'lote L-SAND-2602'
    && vanVm.modalSubtitle === 'RET-2026-9001 · lote LOTE-2026-11A'
);
assert(
  'La plantilla de furgoneta usa los campos normalizados',
  executionSource.includes('Furgoneta · {{ vanRecallCode }}')
    && executionSource.includes('del {{ vanBatchLabel }}')
);
vanVm.isOnline = true;
vanVm.withdrawnUnitsInput = '0';
vanVm.emptyStockConfirmed = false;
vanVm.sanitaryNotes = validNotes;
vanVm.photoFile = { size: 1024, type: 'image/png', name: 'furgoneta.png' };
assert(
  'Una furgoneta vacía exige la confirmación expresa',
  vanVm.validateBeforeSubmit().includes('Confirma')
);

vanVm.emptyStockConfirmed = true;
const originalVanExecute = api.restocker.executeBatchRecallVanTarget;
let vanPayload = null;
api.restocker.executeBatchRecallVanTarget = async (targetId, payload) => {
  vanPayload = { targetId, payload };
  return { data: { target: { status: 'RESOLVED' } } };
};
vanVm.loadPending = async () => {};
await vanVm.submit();
assert(
  'La retirada VAN_STOCK envía unidades, método vacío y evidencia',
  vanPayload?.targetId === 21
    && vanPayload?.payload.withdrawn_units_count === 0
    && vanPayload?.payload.empty_stock_confirmed === true
    && vanPayload?.payload.disposal_method === 'NOT_APPLICABLE_EMPTY'
    && vanPayload?.payload.evidence_photo_url === '/uploads/evidence-batch-recall.jpg'
);
api.restocker.executeBatchRecallVanTarget = originalVanExecute;

const coordinatorVanVm = buildVm(BatchRecallExecutionModal, {
  mode: 'van',
  target: {
    id: 23,
    campaign_id: 5,
    recall_code: 'RET-2026-9005',
    batch_code: 'LOTE-2026-11A',
    target_type: 'VAN_STOCK',
    restocker_id: 44,
    restocker_name_snapshot: 'Marta Reponedora',
    detected_qty: 6
  },
  userRole: 'COORDINATOR',
  executorUserId: 44,
  photoUploader: uploader
});
coordinatorVanVm.isOnline = true;
coordinatorVanVm.withdrawnUnitsInput = '1';
coordinatorVanVm.sanitaryNotes = validNotes;
coordinatorVanVm.photoFile = { size: 1024, type: 'image/png', name: 'furgoneta-coordinacion.png' };
const originalCoordinatorVanExecute = api.coordinator.executeBatchRecallVanTarget;
let coordinatorVanPayload = null;
api.coordinator.executeBatchRecallVanTarget = async (targetId, payload) => {
  coordinatorVanPayload = { targetId, payload };
  return { data: { target: { status: 'RESOLVED' } } };
};
coordinatorVanVm.loadPending = async () => {};
await coordinatorVanVm.submit();
assert(
  'Coordinación ejecuta la furgoneta con el reponedor titular como executor_user_id',
  coordinatorVanPayload?.targetId === 23
    && coordinatorVanPayload?.payload.executor_user_id === 44
    && coordinatorVanPayload?.payload.evidence_photo_url === '/uploads/evidence-batch-recall.jpg'
    && coordinatorVanVm.result?.target?.status === 'RESOLVED'
);
assert(
  'La plantilla de furgoneta identifica al ejecutor titular',
  executionSource.includes('data-testid="batch-recall-van-executor"')
    && executionSource.includes('Ejecutor: {{ target.restocker_name_snapshot }}')
);
api.coordinator.executeBatchRecallVanTarget = originalCoordinatorVanExecute;

assert(
  'El aviso QA-2 aparece junto a las notas sanitarias en ambos modos',
  executionSource.includes('data-testid="batch-recall-privacy-notice"')
    && executionSource.includes('No incluya importes económicos, teléfonos personales ni notas internas')
);

// ─────────────────────────────────────────────────────────────────────────────
// 4. Informe Consolidado A4 imprimible sin importes
// ─────────────────────────────────────────────────────────────────────────────
const originalReport = api.coordinator.getBatchRecallReport;
api.coordinator.getBatchRecallReport = async (campaignId) => ({
  data: {
    campaign: {
      document_title: 'INFORME CONSOLIDADO DE RETIRADA SANITARIA DE LOTE',
      recall_code: 'RET-2026-9005',
      status_label: 'Activa',
      batch_code: 'LOTE-2026-11A'
    },
    summary: { machines_total: 1, van_targets_total: 1, discarded_units: 5 },
    machines: [{ machine_code: 'VEND-0701', location_name: 'Hospital del Mar', status_label: 'Resuelta' }],
    vans: [{ target_type_label: 'Furgoneta', restocker_name: 'Reponedor de prueba', status_label: 'Resuelta' }]
  }
});
const reportVm = buildVm(BatchRecallReportModal, { campaignId: 5 });
await reportVm.load();
assert(
  'El Informe A4 carga el documento consolidado del servidor',
  reportVm.reportData?.campaign?.document_title === 'INFORME CONSOLIDADO DE RETIRADA SANITARIA DE LOTE'
    && reportVm.reportData?.campaign?.recall_code === 'RET-2026-9005'
    && reportVm.reportData?.machines?.length === 1
);
let printed = false;
globalThis.window = { print: () => { printed = true; } };
reportVm.print();
assert(
  'El botón de impresión invoca window.print()',
  printed === true
);
assert(
  'El Informe A4 etiqueta furgonetas y órdenes y no declara campos económicos',
  !reportSource.includes('unit_cost')
    && !reportSource.includes('estimated_loss')
    && !reportSource.includes('Pérdida Económica')
    && reportSource.includes('<th>Furgonetas / órdenes</th>')
    && reportSource.includes('Furgonetas y órdenes afectadas')
    && reportSource.includes('Sin furgonetas ni órdenes en esta campaña.')
    && reportSource.includes('window.print')
    && reportSource.includes('data-testid="batch-recall-report-print"')
);
api.coordinator.getBatchRecallReport = originalReport;

// ─────────────────────────────────────────────────────────────────────────────
// 5. Estructura de plantilla y accesibilidad móvil
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'El modal de ejecución declara plantilla Vue y un único botón de envío',
  typeof BatchRecallExecutionModal.template === 'string'
    && BatchRecallExecutionModal.template.includes('data-testid="batch-recall-execution-modal"')
    && BatchRecallExecutionModal.template.includes('data-testid="batch-recall-submit"')
);
assert(
  'El campo de notas apila etiqueta y textarea a ancho completo',
  /\.batch-recall-field\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s.test(stylesSource)
    && /\.batch-recall-field textarea\s*\{[^}]*width:\s*100%/s.test(stylesSource)
);
assert(
  'El Informe declara una hoja A4 imprimible',
  typeof BatchRecallReportModal.template === 'string'
    && BatchRecallReportModal.template.includes('data-testid="batch-recall-report-sheet"')
    && reportSource.includes('@media print')
);
assert(
  'El Informe A4 adapta resumen, códigos y tablas al ancho móvil',
  reportSource.includes('data-testid="batch-recall-report-summary"')
    && reportSource.includes('data-label="Máquinas"')
    && reportSource.includes('vg-batch-recall-code')
    && reportSource.includes('vg-batch-recall-scroll-hint')
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log('======================================================================');

process.exit(failures > 0 ? 1 : 0);
