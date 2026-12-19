/**
 * VendGuard - TechnicianMachineHistoryModal Test Suite (TechnicianMachineHistoryModalTest.mjs)
 *
 * Validates the reactive behavior and contracts of the read-only machine incident
 * history modal for the field technician (RF-07 / EARS H.1-H.6,
 * specs/technical/technician_machine_history_contracts.md).
 *
 * Hecho cuando:
 * 1. Fetches the machine history when the dialog opens and unwraps the envelope payload.
 * 2. Renders the incident list newest-first with the contract fields (EARS H.1, H.2).
 * 3. Shows the empty state when the machine has no (non-cancelled) incidents.
 * 4. Renders inline errors for 403 NOT_ASSIGNED_TO_TECHNICIAN and 404 MACHINE_NOT_FOUND
 *    with a retry action (EARS H.3, H.4).
 * 5. Resets its state when the dialog closes and stays strictly read-only (EARS H.5).
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network in tests.
 */

const storageMock = (() => {
  let store = {};
  return {
    getItem: (key) => store[key] || null,
    setItem: (key, val) => { store[key] = String(val); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; }
  };
})();
globalThis.localStorage = storageMock;
globalThis.window = {
  location: { search: '', href: 'http://localhost/' },
  open: null
};

import { readFileSync } from 'node:fs';
import { api, ApiError } from '../../public/assets/js/api.js';
import { TechnicianMachineHistoryModal } from '../../public/assets/js/components/TechnicianMachineHistoryModal.js';
import { ModalDialog } from '../../public/assets/js/components/ModalDialog.js';
import { VgIcon } from '../../public/assets/js/components/VgIcon.js';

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

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - TechnicianMachineHistoryModal');
console.log('======================================================================\n');

// ─── 1. Estructura del componente ────────────────────────────────────────────
console.log('--- Grupo 1: Estructura del componente ---');

assert('1.1 El componente exporta name, props y template',
  TechnicianMachineHistoryModal?.name === 'TechnicianMachineHistoryModal'
    && typeof TechnicianMachineHistoryModal?.template === 'string'
    && typeof TechnicianMachineHistoryModal?.props === 'object');

assert('1.2 Declara la prop machine (objeto) y modelValue (booleano)',
  TechnicianMachineHistoryModal.props.machine?.type === Object
    && TechnicianMachineHistoryModal.props.modelValue?.type === Boolean);

assert('1.3 Se apoya en ModalDialog e IncidentBadge (Dogma Vanilla, sin dependencias nuevas)',
  TechnicianMachineHistoryModal.components?.ModalDialog === ModalDialog
    && typeof TechnicianMachineHistoryModal.components?.IncidentBadge === 'object');

assert('1.4 La plantilla es de solo lectura: sin acciones de mutación de averías',
  !TechnicianMachineHistoryModal.template.includes('startIntervention')
    && !TechnicianMachineHistoryModal.template.includes('resolveIncident')
    && !TechnicianMachineHistoryModal.template.includes('pauseIntervention'));

// ─── 2. Carga del historial al abrir (EARS H.1, H.2) ────────────────────────
console.log('\n--- Grupo 2: Carga del historial al abrir (EARS H.1, H.2) ---');

const HISTORY_FIXTURE = {
  machine: { id: 12, code: 'VM-012', model: 'Necta Koro' },
  history: [
    {
      id: 3401, ticket_code: 'INC-2026-0341', status: 'REOPENED', urgency: 'HIGH',
      category: 'PAYMENT_SYSTEM', description: 'No expende producto', technician_name: 'Marc Puig',
      created_at: '2026-10-05 08:00:00', resolved_at: null, closed_at: null, reopen_count: 2,
      root_cause: null, standard_solution: null
    },
    {
      id: 3200, ticket_code: 'INC-2026-0320', status: 'CLOSED', urgency: 'MEDIUM',
      category: 'PRODUCT_JAM', description: 'Atasco de producto', technician_name: 'Jordi Ruta',
      created_at: '2026-09-10 09:00:00', resolved_at: '2026-09-10 11:00:00', closed_at: '2026-09-12 11:00:01',
      reopen_count: 1,
      root_cause: {
        id: 5, code: 'RC-PAY-001', category: 'PAYMENT_SYSTEM',
        category_label: 'Sistema de Pago / Monedero', name: 'Moneda doblada en el selector multimoneda'
      },
      standard_solution: {
        id: 9, code: 'SOL-PAY-001A', name: 'Apertura de canal y limpieza óptica'
      }
    }
  ]
};

let fetchCalls = [];
let historyResponse = HISTORY_FIXTURE;
let historyFailure = null;

api.technician.getMachineHistory = async (machineId) => {
  fetchCalls.push(machineId);
  if (historyFailure) {
    throw historyFailure;
  }
  return historyResponse;
};

const buildInstance = () => {
  const instance = Object.create(TechnicianMachineHistoryModal);
  Object.assign(instance, {
    isLoading: false,
    errorMessage: '',
    errorCode: '',
    machineInfo: null,
    history: [],
    details: {},
    detailLoading: {},
    detailErrors: {},
    spoilageCode: '',
    spoilageMachine: null,
    spoilageRecords: [],
    spoilageLoading: false,
    spoilageError: '',
    spoilageSearched: false,
    machine: { id: 12, code: 'VM-012', model: 'Necta Koro' },
    modelValue: false,
    $emit: () => {}
  });
  // Vue setup emulation: bind methods and expose computeds as getters.
  for (const [methodName, methodFn] of Object.entries(TechnicianMachineHistoryModal.methods || {})) {
    instance[methodName] = methodFn.bind(instance);
  }
  for (const [computedName, computedFn] of Object.entries(TechnicianMachineHistoryModal.computed || {})) {
    Object.defineProperty(instance, computedName, { get: () => computedFn.call(instance) });
  }
  return instance;
};

const modal = buildInstance();
await modal.fetchHistory();

assert('2.1 Solicita el historial de la máquina indicada', fetchCalls.length === 1 && fetchCalls[0] === 12);
assert('2.2 Almacena el bloque machine y el historial desempaquetado',
  modal.machineInfo?.id === 12 && modal.machineInfo?.code === 'VM-012'
    && Array.isArray(modal.history) && modal.history.length === 2);
assert('2.3 Sin errores tras una carga correcta', modal.errorMessage === '' && modal.errorCode === '' && modal.isLoading === false);
assert('2.4 El subtítulo combina código y modelo de la máquina',
  modal.machineSubtitle === 'VM-012 · Necta Koro');
assert('2.5 La clasificación congelada se pinta con código, categoría y solución (EARS 04.1)',
  modal.taxonomyLabel(modal.history[1]).includes('[RC-PAY-001]')
    && modal.taxonomyLabel(modal.history[1]).includes('Sistema de Pago / Monedero')
    && modal.taxonomyLabel(modal.history[1]).includes('[SOL-PAY-001A]'));
assert('2.6 Una avería sin clasificar no inventa etiqueta (EARS 04.1)',
  modal.taxonomyLabel(modal.history[0]) === '');
assert('2.7 La plantilla publica la insignia con un testid estable y tokens del sistema',
  TechnicianMachineHistoryModal.template.includes("machine-history-taxonomy-")
    && TechnicianMachineHistoryModal.template.includes('var(--color-hairline)')
    && TechnicianMachineHistoryModal.template.includes('var(--radius-interactive'));

// ─── 3. Estado vacío ─────────────────────────────────────────────────────────
console.log('\n--- Grupo 3: Estado vacío ---');

historyResponse = { machine: { id: 12, code: 'VM-012' }, history: [] };
const emptyModal = buildInstance();
await emptyModal.fetchHistory();
assert('3.1 Una máquina sin averías (no canceladas) carga un historial vacío',
  emptyModal.history.length === 0 && emptyModal.errorMessage === '');

historyResponse = HISTORY_FIXTURE;

// ─── 4. Errores en línea (EARS H.3, H.4) ────────────────────────────────────
console.log('\n--- Grupo 4: Errores en línea (EARS H.3, H.4) ---');

// The real ApiError from api.js: instanceof must match the component's check.
const forbiddenModal = buildInstance();
historyFailure = new ApiError(403, 'NOT_ASSIGNED_TO_TECHNICIAN', 'Not assigned.');
await forbiddenModal.fetchHistory();
assert('4.1 403 NOT_ASSIGNED_TO_TECHNICIAN muestra el mensaje de no asignación',
  forbiddenModal.errorCode === 'NOT_ASSIGNED_TO_TECHNICIAN'
    && forbiddenModal.errorMessage.includes('no tiene ninguna avería activa asignada a tu ruta'));

const notFoundModal = buildInstance();
historyFailure = new ApiError(404, 'MACHINE_NOT_FOUND', 'Missing machine.');
await notFoundModal.fetchHistory();
assert('4.2 404 MACHINE_NOT_FOUND muestra el mensaje de máquina inexistente',
  notFoundModal.errorCode === 'MACHINE_NOT_FOUND'
    && notFoundModal.errorMessage.includes('no existe o ha sido dada de baja'));

const unexpectedModal = buildInstance();
historyFailure = new ApiError(500, 'INTERNAL_ERROR', 'Boom.');
await unexpectedModal.fetchHistory();
assert('4.3 Error inesperado muestra mensaje genérico sin romper la vista',
  unexpectedModal.errorMessage !== '' && unexpectedModal.errorCode === 'INTERNAL_ERROR');

historyFailure = null;

// ─── 5. Ciclo de vida y solo lectura (EARS H.5) ─────────────────────────────
console.log('\n--- Grupo 5: Ciclo de vida y solo lectura (EARS H.5) ---');

fetchCalls = [];

const lifecycleModal = buildInstance();
lifecycleModal.machineInfo = { id: 12 };
lifecycleModal.history = HISTORY_FIXTURE.history;
lifecycleModal.resetState();
assert('5.1 resetState limpia historial, errores y máquina',
  lifecycleModal.history.length === 0 && lifecycleModal.machineInfo === null
    && lifecycleModal.errorMessage === '' && lifecycleModal.errorCode === '');

assert('5.2 Sin abrir de nuevo el diálogo no se dispara ninguna carga adicional',
  fetchCalls.length === 0);

const watcher = TechnicianMachineHistoryModal.watch?.modelValue;
assert('5.3 El watcher de modelValue está declarado', typeof watcher?.handler === 'function');

// ─── 6. Detalle ampliado del expediente (T-TAXONOMY-18, EARS 04.1) ──────────
console.log('\n--- Grupo 6: Detalle ampliado del expediente (T-TAXONOMY-18) ---');

let detailCalls = [];
let detailFailure = null;
const DETAIL_FIXTURE = {
  incident: {
    id: 3200, ticket_code: 'INC-2026-0320', status: 'CLOSED', urgency: 'MEDIUM',
    category: 'PRODUCT_JAM', description: 'Atasco de producto', reopen_count: 1
  },
  machine: { id: 12, code: 'VM-012', model: 'Necta Koro' },
  resolution: {
    diagnosis: 'Moneda doblada bloqueando el selector.',
    corrective_action: 'Apertura de canal, retirada del objeto y prueba de expendido.',
    root_cause: {
      code: 'RC-PAY-001', category: 'PAYMENT_SYSTEM',
      category_label: 'Sistema de Pago / Monedero', name: 'Moneda doblada en el selector multimoneda'
    },
    standard_solution: { code: 'SOL-PAY-001A', name: 'Apertura de canal y limpieza óptica' }
  },
  previous_classifications: [
    {
      root_cause: {
        code: 'RC-ELE-001', category: 'ELECTRICAL_OFF',
        category_label: 'Máquina apagada / Sin corriente', name: 'Fallo de placa controladora'
      },
      standard_solution: { code: 'SOL-ELE-001A', name: 'Sustitución de placa y prueba de arranque' },
      preserved_at: '2026-09-11 09:30:00'
    }
  ]
};

api.technician.getIncidentDetail = async (incidentId) => {
  detailCalls.push(incidentId);
  if (detailFailure) {
    throw detailFailure;
  }
  return DETAIL_FIXTURE;
};

const detailModal = buildInstance();
await detailModal.toggleDetail({ id: 3200 });
assert('6.1 Abrir el detalle consulta el endpoint del expediente una sola vez',
  detailCalls.length === 1 && detailCalls[0] === 3200);
assert('6.2 El detalle cargado conserva resolución y cierres anteriores',
  detailModal.details[3200]?.resolution?.diagnosis === 'Moneda doblada bloqueando el selector.'
    && detailModal.details[3200]?.previous_classifications?.length === 1);
assert('6.3 Cerrar el detalle lo oculta sin repetir la llamada',
  await (async () => {
    await detailModal.toggleDetail({ id: 3200 });
    return detailModal.details[3200] === undefined && detailCalls.length === 1;
  })());
assert('6.4 La etiqueta del cierre anterior reutiliza código, categoría y solución',
  detailModal.previousClassificationLabel(DETAIL_FIXTURE.previous_classifications[0])
    === '[RC-ELE-001] Fallo de placa controladora (Máquina apagada / Sin corriente) → [SOL-ELE-001A] Sustitución de placa y prueba de arranque');

const detailErrorModal = buildInstance();
detailFailure = new ApiError(403, 'NOT_ASSIGNED_TO_TECHNICIAN', 'Not assigned.');
await detailErrorModal.toggleDetail({ id: 3200 });
assert('6.5 Un 403 en el detalle se declara en su propio expediente sin romper la lista',
  detailErrorModal.detailErrors[3200] === 'Not assigned.'
    && detailErrorModal.details[3200] === undefined
    && detailErrorModal.detailLoading[3200] === false
    && detailErrorModal.history.length === 0);
detailFailure = null;

assert('6.6 La plantilla publica el conmutador y el panel con testids y tokens del sistema',
  TechnicianMachineHistoryModal.template.includes("btn-machine-history-detail-")
    && TechnicianMachineHistoryModal.template.includes("machine-history-detail-")
    && TechnicianMachineHistoryModal.template.includes('var(--color-hairline)')
    && TechnicianMachineHistoryModal.template.includes('var(--radius-interactive'));
assert('6.7 El detalle no publica costes, reintegros ni datos de sede (Art. V.4)',
  !TechnicianMachineHistoryModal.template.includes('parts_cost')
    && !TechnicianMachineHistoryModal.template.includes('refund')
    && !TechnicianMachineHistoryModal.template.includes('iban')
    && !TechnicianMachineHistoryModal.template.includes('phone'));

// ---------------------------------------------------------------------
// 7. BÚSQUEDA DIRECTA DE ACTAS APPCC (QA 3.1)
// ---------------------------------------------------------------------
console.log('\n--- Grupo 7: Búsqueda directa de actas APPCC por código (QA 3.1) ---');

let spoilageLookupCalls = [];
api.technician.getMachineSanitarySpoilageRecordsByCode = async (code) => {
  spoilageLookupCalls.push(code);
  return {
    machine_code: 'VEND-0101',
    machine_type: 'REFRIGERATED',
    records: [{
      id: 77,
      record_code: 'ACTA-MERMA-2026-0077',
      created_at: '2026-11-06 10:00:00',
      discarded_units_count: 0,
      certificate_code: 'CERT-2026-0077'
    }]
  };
};

const lookupModal = buildInstance();
lookupModal.spoilageCode = ' vend-0101 ';
await lookupModal.fetchSpoilageActs();
assert('7.1 La búsqueda normaliza el código y carga las actas públicas',
  spoilageLookupCalls.length === 1
    && spoilageLookupCalls[0] === 'VEND-0101'
    && lookupModal.spoilageMachine?.machine_code === 'VEND-0101'
    && lookupModal.spoilageRecords.length === 1
    && lookupModal.spoilageError === '');

let emittedAct = null;
lookupModal.$emit = (event, payload) => { emittedAct = { event, payload }; };
lookupModal.openSpoilageAct(lookupModal.spoilageRecords[0]);
assert('7.2 El botón del acta emite el identificador para abrir el A4',
  emittedAct?.event === 'open-official-act' && emittedAct?.payload === 77);

assert('7.3 La plantilla publica el buscador por código sin importes económicos',
  TechnicianMachineHistoryModal.template.includes('machine-spoilage-code')
    && TechnicianMachineHistoryModal.template.includes('btn-search-machine-spoilage')
    && TechnicianMachineHistoryModal.template.includes('btn-machine-spoilage-act-')
    && TechnicianMachineHistoryModal.template.includes('Art. V.4')
    && !TechnicianMachineHistoryModal.template.includes('estimated_merchandise_loss_eur')
    && !TechnicianMachineHistoryModal.template.includes('loss_adjustment_reason'));

// ---------------------------------------------------------------------
// 8. M47 T-M47-05: HOJA DE CONSULTA Q4, TOKENS Y CERO DEUDA
// ---------------------------------------------------------------------
console.log('\n--- Grupo 8: M47 T-M47-05 (hoja de consulta Q4, tokens y VgIcon) ---');

const historySource = readFileSync(
  new URL('../../public/assets/js/components/TechnicianMachineHistoryModal.js', import.meta.url),
  'utf8'
);
const historyTemplate = TechnicianMachineHistoryModal.template;

assert('8.1 TechnicianMachineHistoryModal.js queda en 0 hex y 0 emojis',
  (historySource.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length === 0 &&
  (historySource.match(/[\p{Extended_Pictographic}★✕✓✗✘]/gu) || []).length === 0);
assert('8.2 El modal registra VgIcon y usa iconos lineales',
  TechnicianMachineHistoryModal.components?.VgIcon === VgIcon &&
  historyTemplate.includes('<VgIcon') &&
  historyTemplate.includes(':mobile-sheet="true"'));
assert('8.3 Hoja de consulta Q4: cierre inmediato sin guarda de borrador sucio',
  historyTemplate.includes('<ModalDialog') &&
  !historyTemplate.includes('!isDirty'));
assert('8.4 Usa .vg-modal-section y conserva testids operativos',
  historyTemplate.includes('vg-modal-section') &&
  historyTemplate.includes('data-testid="machine-spoilage-lookup"') &&
  historyTemplate.includes('data-testid="machine-spoilage-code"') &&
  historyTemplate.includes('data-testid="btn-search-machine-spoilage"') &&
  historyTemplate.includes('data-testid="machine-history-error"') &&
  historyTemplate.includes('data-testid="btn-retry-machine-history"') &&
  historyTemplate.includes('data-testid="btn-close-machine-history"') &&
  historyTemplate.includes("btn-machine-history-detail-"));
assert('8.5 Estados de error en tokens semánticos y footer táctil >= 44px',
  historyTemplate.includes('var(--color-error-bg)') &&
  historyTemplate.includes('var(--color-error-border)') &&
  historyTemplate.includes('var(--color-error-text)') &&
  historyTemplate.includes('min-height: 44px'));

const spoilageTypeLabel = TechnicianMachineHistoryModal.computed.spoilageMachineLabel.call({
  spoilageMachine: { machine_code: 'VEND-0101', machine_type: 'PERISHABLE_FOOD' }
});
const formattedSpoilageDate = TechnicianMachineHistoryModal.methods.formatDateTime('2026-09-14 08:40:00+00');
assert('8.6 Las actas traducen el tipo de máquina y formatean la fecha (H-47-UI-09)',
  spoilageTypeLabel === 'VEND-0101 · Comida Perecedera' &&
  !formattedSpoilageDate.includes('+00') &&
  /\d{1,2}\/\d{1,2}\/\d{2}/.test(formattedSpoilageDate),
  JSON.stringify({ spoilageTypeLabel, formattedSpoilageDate }));

// ---------------------------------------------------------------------
// SUMMARY
// ---------------------------------------------------------------------
console.log('\n======================================================================');
console.log(` Total Assertions: ${assertions} | Passed: ${assertions - failures} | Failed: ${failures}`);

if (failures === 0) {
  console.log(' RESULT: 100% IN GREEN. MACHINE HISTORY MODAL (EARS H.1-H.6) FULFILLED.');
  console.log('======================================================================\n');
  process.exit(0);
} else {
  console.log(' RESULT: FAILURES DETECTED IN TEST SUITE.');
  console.log('======================================================================\n');
  process.exit(1);
}
