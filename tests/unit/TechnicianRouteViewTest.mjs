/**
 * VendGuard - Frontend Unit Test Suite (TechnicianRouteViewTest.mjs)
 * 
 * Validates TechnicianRouteView (T-38, RF-07, RF-08, RNF-01):
 * - Mobile vertical smartphone UI layout.
 * - Route task list and operational status counters.
 * - "Iniciar intervención" action (transitions to IN_PROGRESS).
 * - "Pausar por repuesto" modal requiring spare part description (EARS 7.2).
 * - "Resolver avería" modal strictly requiring >= 20 chars per field (EARS 8.1, 8.2).
 * - Pausa por falta de acceso, despriorización de la parada y reanudación in situ
 *   (Módulo 11: T-PAUSE-18, RF-01.1, RF-02.2, RF-02.3, RF-05.5, RNF-03, RNF-04).
 * 
 * Dogma Vanilla: Pure ES Module test runner without external dependencies.
 */

// 1. Mock LocalStorage and SessionStorage in Node environment
const storageMock = new Map();
globalThis.localStorage = {
  getItem: (k) => storageMock.get(k) ?? null,
  setItem: (k, v) => storageMock.set(k, String(v)),
  removeItem: (k) => storageMock.delete(k),
  clear: () => storageMock.clear()
};
globalThis.sessionStorage = { ...globalThis.localStorage };

// 2. Import components and store
import { readFileSync } from 'node:fs';
import { TechnicianRouteView } from '../../public/assets/js/views/TechnicianRouteView.js';
import { api, ApiError } from '../../public/assets/js/api.js';
import { TechnicianResolutionRefundBlock } from '../../public/assets/js/components/TechnicianResolutionRefundBlock.js';
import { store, setInternalSession, clearSession } from '../../public/assets/js/store.js';
import { PendingInfoPauseModal } from '../../public/assets/js/components/PendingInfoPauseModal.js';
import { AMBER_TECHNICAL_TOKENS } from '../../public/assets/js/utils/IncidentStatusPermissions.js';
import { OfflineStorage } from '../../public/assets/js/utils/OfflineStorage.js';

const stylesSource = readFileSync(new URL('../../public/assets/css/styles.css', import.meta.url), 'utf8');

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - TechnicianRouteView (T-38)');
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

// Mock seed route data
const mockRouteIncidents = [
  {
    id: 101,
    ticket_code: 'INC-2026-0101',
    urgency: 'HIGH',
    status: 'ASSIGNED',
    category: 'PAYMENT_SYSTEM',
    description: 'El monedero traga monedas de 1 euro y no da cambio.',
    machine: { id: 1, code: 'VEND-BCN-001', model: 'Vendo ColdDrink 800', floor_wing: 'Planta 1 · Cafetería' },
    location: { id: 1, name: 'Sede Central Barcelona', address: 'Av. Diagonal 123', contact_phone: '933001122' },
    started_at: null,
    pending_parts_reason: null
  },
  {
    id: 102,
    ticket_code: 'INC-2026-0102',
    urgency: 'CRITICAL',
    status: 'IN_PROGRESS',
    category: 'TEMPERATURE_COLD',
    description: 'Máquina de sándwiches a 14ºC con alerta de frío alimentario.',
    machine: { id: 2, code: 'VEND-BCN-002', model: 'Vendo FreshMeal 400', floor_wing: 'Planta Baja · Vestíbulo' },
    location: { id: 1, name: 'Sede Central Barcelona', address: 'Av. Diagonal 123', contact_phone: '933001122' },
    started_at: '2026-09-22T08:30:00Z',
    pending_parts_reason: null
  },
  {
    id: 103,
    ticket_code: 'INC-2026-0103',
    urgency: 'MEDIUM',
    status: 'PENDING_PARTS',
    category: 'MECHANICAL',
    description: 'Espiral 4 atascada sin dispensar bolsas de patatas.',
    machine: { id: 3, code: 'VEND-BCN-003', model: 'Vendo SnackMaster 600', floor_wing: 'Planta 3 · Sala de Descanso' },
    location: { id: 1, name: 'Sede Central Barcelona', address: 'Av. Diagonal 123', contact_phone: '933001122' },
    started_at: '2026-09-22T07:45:00Z',
    pending_parts_reason: 'Motor reductor de espiral 24V roto. Ref. MOT-ESP-24'
  }
];

/**
 * Bloque de conformidad del responsable (Módulo 19, RF-01, RF-02): el cierre correctivo
 * lo exige, así que la instancia de prueba trae una atestación de ausencia válida y cada
 * caso decide si la rompe para probar el bloqueo.
 */
const RESOLUTION_TAXONOMY = [
  {
    id: 1,
    code: 'RC-TEST-01',
    category: 'OTHER',
    category_label: 'Otras causas',
    name: 'Causa raíz de certificación',
    is_active: true,
    solutions: [
      {
        id: 11,
        root_cause_id: 1,
        code: 'SOL-TEST-01A',
        name: 'Solución estandarizada de certificación',
        is_default: true,
        is_active: true
      }
    ]
  }
];

api.technician.getTechnicianRootCauses = async () => ({
  items: JSON.parse(JSON.stringify(RESOLUTION_TAXONOMY))
});

/**
 * Selecciona la pareja obligatoria de taxonomía (Módulo 25, D1/D2) tras abrir
 * el modal, igual que el técnico con un toque sobre la causa.
 */
function selectResolutionTaxonomy(view) {
  view.rootCauseCatalog = JSON.parse(JSON.stringify(RESOLUTION_TAXONOMY));
  view.selectedRootCauseId = null;
  view.selectedStandardSolutionId = null;
  view.handleRootCauseSelection({ target: { value: '1' } });
}

const validServiceSheetRef = () => ({
  validate: () => ({
    isValid: true,
    error: '',
    payload: { absence_reason: 'Sede sin conserjería; llave en la central.' }
  })
});

function createRouteInstance(initialData = {}) {
  const emits = [];
  const instance = {
    ...TechnicianRouteView.data(),
    shiftStatus: 'ON_SHIFT',
    incidents: JSON.parse(JSON.stringify(mockRouteIncidents)),
    ...initialData,
    $refs: {
      resolutionServiceSheetBlockRef: validServiceSheetRef()
    },
    $emit: (evt, val) => { emits.push({ evt, val }); },
    getEmits: () => emits
  };

  // Bind computed properties
  Object.defineProperty(instance, 'isAuthenticated', {
    get: () => TechnicianRouteView.computed.isAuthenticated.call(instance)
  });
  Object.defineProperty(instance, 'currentUser', {
    get: () => TechnicianRouteView.computed.currentUser.call(instance)
  });
  Object.defineProperty(instance, 'routeMetrics', {
    get: () => TechnicianRouteView.computed.routeMetrics.call(instance)
  });
  Object.defineProperty(instance, 'filteredIncidents', {
    get: () => TechnicianRouteView.computed.filteredIncidents.call(instance)
  });
  Object.defineProperty(instance, 'diagnosisLength', {
    get: () => TechnicianRouteView.computed.diagnosisLength.call(instance)
  });
  Object.defineProperty(instance, 'actionLength', {
    get: () => TechnicianRouteView.computed.actionLength.call(instance)
  });
  Object.defineProperty(instance, 'isDiagnosisValid', {
    get: () => TechnicianRouteView.computed.isDiagnosisValid.call(instance)
  });
  Object.defineProperty(instance, 'isActionValid', {
    get: () => TechnicianRouteView.computed.isActionValid.call(instance)
  });
  Object.defineProperty(instance, 'canResolve', {
    get: () => TechnicianRouteView.computed.canResolve.call(instance)
  });
  Object.defineProperty(instance, 'availableRootCauses', {
    get: () => TechnicianRouteView.computed.availableRootCauses.call(instance)
  });
  Object.defineProperty(instance, 'selectedRootCause', {
    get: () => TechnicianRouteView.computed.selectedRootCause.call(instance)
  });
  Object.defineProperty(instance, 'availableStandardSolutions', {
    get: () => TechnicianRouteView.computed.availableStandardSolutions.call(instance)
  });
  Object.defineProperty(instance, 'selectedStandardSolution', {
    get: () => TechnicianRouteView.computed.selectedStandardSolution.call(instance)
  });
  Object.defineProperty(instance, 'isTaxonomySelectionValid', {
    get: () => TechnicianRouteView.computed.isTaxonomySelectionValid.call(instance)
  });

  // Bind methods
  if (TechnicianRouteView.methods) {
    for (const [name, fn] of Object.entries(TechnicianRouteView.methods)) {
      instance[name] = fn.bind(instance);
    }
  }

  return instance;
}

// ---------------------------------------------------------------------
// TEST GROUP 1: Field Technician Authentication & RBAC (RF-04)
// ---------------------------------------------------------------------
console.log('--- Group 1: Field Technician Authentication Flow ---');

clearSession();
const unauthView = createRouteInstance();
assert('1.1 Unauthenticated technician starts in login state', unauthView.isAuthenticated === false);

// Authenticate with TECHNICIAN role
setInternalSession(
  { id: 2, name: 'Jordi Técnico Ruta', email: 'jordi.ruta@vendguard.internal', role: 'TECHNICIAN' },
  'fake_tech_token_123'
);
const authView = createRouteInstance();
assert('1.2 Authenticates user with TECHNICIAN role', authView.isAuthenticated === true);
assert('1.3 CurrentUser returns technician details', authView.currentUser?.name === 'Jordi Técnico Ruta');

// Non-technician role (COORDINATOR) is rejected for route view
setInternalSession(
  { id: 1, name: 'Carles Coordinador', email: 'coord@vendguard.internal', role: 'COORDINATOR' },
  'fake_coord_token'
);
const coordView = createRouteInstance();
assert('1.4 Blocks access if user is COORDINATOR rather than TECHNICIAN', coordView.isAuthenticated === false);

// Restore technician session
setInternalSession(
  { id: 2, name: 'Jordi Técnico Ruta', email: 'jordi.ruta@vendguard.internal', role: 'TECHNICIAN' },
  'fake_tech_token_123'
);

// ---------------------------------------------------------------------
// TEST GROUP 2: Smartphone Vertical Layout & Task List (RNF-01, RF-07)
// ---------------------------------------------------------------------
console.log('\n--- Group 2: Smartphone Vertical Layout & Task List ---');

assert('2.1 El contenedor raíz usa el shell móvil .vg-tech-shell con max-width 500px en móvil',
  TechnicianRouteView.template.includes('class="vg-tech-shell vg-technician-route"') &&
  /\.vg-tech-shell\s*\{[^}]*max-width:\s*500px;/.test(stylesSource)
);

assert('2.2 RouteMetrics accurately summarizes tasks',
  authView.routeMetrics.total === 3 &&
  authView.routeMetrics.assigned === 1 &&
  authView.routeMetrics.inProgress === 1 &&
  authView.routeMetrics.pendingParts === 1 &&
  authView.routeMetrics.critical === 1
);

// Sorted order: CRITICAL (102) first
assert('2.3 Sorts CRITICAL urgency first in route list',
  authView.filteredIncidents[0].ticket_code === 'INC-2026-0102' &&
  authView.filteredIncidents[0].urgency === 'CRITICAL'
);

// Status filtering
authView.filterStatus = 'IN_PROGRESS';
assert('2.4 Filter IN_PROGRESS returns 1 incident', authView.filteredIncidents.length === 1 && authView.filteredIncidents[0].id === 102);

authView.filterStatus = 'PENDING_PARTS';
assert('2.5 Filter PENDING_PARTS returns 1 incident', authView.filteredIncidents.length === 1 && authView.filteredIncidents[0].id === 103);

authView.filterStatus = 'ALL';
assert('2.6 Reset filter ALL returns all 3 incidents', authView.filteredIncidents.length === 3);

// Direct phone link in template (RNF-01)
assert('2.7 Template contains click-to-call link for concierge (tel:)',
  TechnicianRouteView.template.includes("'tel:' + incident.location")
);

// Printable A4 spare parts quick guide native link (RF-REP-03, RF-REP-04)
assert('2.8 Header quick guide link present with aria-label and testid',
  TechnicianRouteView.template.includes('data-testid="btn-quick-guide"') &&
  TechnicianRouteView.template.includes('aria-label="Abrir guía rápida de repuestos en formato A4"')
);
assert('2.9 Quick guide is a native anchor to the printable static asset (Dogma Vanilla, no API route)',
  TechnicianRouteView.template.includes('href="/docs/guia_rapida_taller_repuestos_a4.html"') &&
  TechnicianRouteView.template.includes('target="_blank"') &&
  TechnicianRouteView.template.includes('rel="noopener"')
);

const bottomNavCssBlock = (stylesSource.match(/\.vg-tech-bottom-nav\s*\{[^}]*\}/) || [''])[0];
assert('2.10 La navegación móvil usa la barra inferior .vg-tech-bottom-nav',
  TechnicianRouteView.template.includes('class="vg-tech-bottom-nav"') &&
  /position:\s*fixed;/.test(bottomNavCssBlock) &&
  /min-height:\s*56px;/.test(bottomNavCssBlock) &&
  /grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/.test(bottomNavCssBlock)
);

assert('2.11 La barra inferior pasa a barra superior estática desde 768 px',
  /@media\s*\(min-width:\s*768px\)\s*\{[\s\S]*?\.vg-tech-bottom-nav\s*\{[^}]*position:\s*static;/.test(stylesSource) &&
  /\.vg-tech-shell\s*\{[^}]*max-width:\s*720px;/.test(stylesSource)
);

assert('2.12 Los cuatro destinos declaran sus data-testid y Furgoneta se monta bajo demanda',
  ['tech-tab-route', 'tech-tab-preventive', 'tech-tab-van', 'tech-tab-more']
    .every((id) => TechnicianRouteView.template.includes(`data-testid="${id}"`)) &&
  TechnicianRouteView.template.includes("v-if=\"resolvedActiveSection === 'van'\"")
);

// ---------------------------------------------------------------------
// TEST GROUP 3: "Iniciar intervención" Action (RF-07 / EARS 7.1, 7.3)
// ---------------------------------------------------------------------
console.log('\n--- Group 3: Start / Resume Intervention Action ---');

let startCalledId = null;
api.technician.startIncident = async (id) => {
  startCalledId = id;
  return {
    success: true,
    data: { id, status: 'IN_PROGRESS', started_at: '2026-09-22T09:00:00Z' }
  };
};

const assignedInc = authView.incidents.find(i => i.status === 'ASSIGNED');
assert('3.1 Assigned incident exists in test route', assignedInc !== undefined);

// Bloqueo estricto cuando está OFF_SHIFT (Módulo 21)
authView.shiftStatus = 'OFF_SHIFT';
await authView.startIntervention(assignedInc);
assert('3.1b startIntervention bloqueado si shiftStatus es OFF_SHIFT', authView.errorMessage.includes('Debes iniciar tu turno'));
assert('3.1c No invoca la API si el turno no está iniciado', startCalledId === null);

// Inicio permitido cuando está ON_SHIFT
authView.shiftStatus = 'ON_SHIFT';
authView.errorMessage = '';
await authView.startIntervention(assignedInc);

assert('3.2 startIntervention calls api.technician.startIncident with correct ID', startCalledId === assignedInc.id);
assert('3.3 Incident status transitions to IN_PROGRESS', assignedInc.status === 'IN_PROGRESS');
assert('3.4 Incident started_at is recorded', assignedInc.started_at === '2026-09-22T09:00:00Z');

const startedEmits = authView.getEmits().filter(e => e.evt === 'started');
assert('3.5 Emits "started" event with incident ID', startedEmits.length === 1 && startedEmits[0].val.incidentId === assignedInc.id);

// Resume from PENDING_PARTS
const pausedInc = authView.incidents.find(i => i.status === 'PENDING_PARTS');
await authView.startIntervention(pausedInc);
assert('3.6 Resuming from PENDING_PARTS transitions back to IN_PROGRESS', pausedInc.status === 'IN_PROGRESS');

// ---------------------------------------------------------------------
// TEST GROUP 4: "Pausar por repuesto" Modal (RF-07 / EARS 7.2)
// ---------------------------------------------------------------------
console.log('\n--- Group 4: Pause by Replacement Part Modal ---');

let pauseCalledId = null;
let pauseCalledReason = null;
api.technician.pauseIncident = async (id, reason) => {
  pauseCalledId = id;
  pauseCalledReason = reason;
  return {
    success: true,
    data: { id, status: 'PENDING_PARTS' }
  };
};

authView.openPauseModal(assignedInc);
assert('4.1 openPauseModal opens modal and selects incident',
  authView.showPauseModal === true &&
  authView.selectedIncident?.id === assignedInc.id
);

// Empty reason is blocked
authView.pauseReason = '   ';
await authView.submitPause();
assert('4.2 Blank pause reason is rejected with error',
  authView.pauseError.length > 0 &&
  pauseCalledId === null
);

// Valid reason
const partNote = 'Resistencia térmica blindada 800W para caldera de café. Ref. RES-800W';
authView.pauseReason = partNote;
await authView.submitPause();

assert('4.3 Valid pause calls api.technician.pauseIncident', pauseCalledId === assignedInc.id && pauseCalledReason === partNote);
assert('4.4 Incident status updated to PENDING_PARTS', assignedInc.status === 'PENDING_PARTS');
assert('4.5 Incident stores pending_parts_reason', assignedInc.pending_parts_reason === partNote);
assert('4.6 showPauseModal closed after submission', authView.showPauseModal === false);

const pausedEmits = authView.getEmits().filter(e => e.evt === 'paused');
assert('4.7 Emits "paused" event with reason', pausedEmits.length === 1 && pausedEmits[0].val.reason === partNote);

// ---------------------------------------------------------------------
// TEST GROUP 5: Strict Resolution Modal & 20 Chars / Field (RF-08 / EARS 8.1, 8.2)
// ---------------------------------------------------------------------
console.log('\n--- Group 5: Strict Resolution Modal & 20 Chars per Field ---');

let resolveCalledId = null;
let resolveCalledDiag = null;
let resolveCalledAct = null;
let resolveCalledPayload = null;
api.technician.getRefundInspection = async () => ({
  has_refund_requests: false,
  has_pending_verdict: false,
  requests: []
});
api.technician.resolveIncident = async (id, diag, act) => {
  resolveCalledId = id;
  resolveCalledDiag = diag;
  resolveCalledAct = act;
  resolveCalledPayload = typeof diag === 'object' ? diag : null;
  return {
    success: true,
    data: { id, status: 'RESOLVED', resolved_at: '2026-09-22T10:00:00Z' }
  };
};

const inProgressInc = authView.incidents.find(i => i.id === 102);
await authView.openResolveModal(inProgressInc);

assert('5.1 openResolveModal opens modal and sets incident',
  authView.showResolveModal === true &&
  authView.selectedIncident?.id === 102
);

// Both fields empty => invalid
assert('5.2 Empty fields calculate isDiagnosisValid = false', authView.isDiagnosisValid === false);
assert('5.3 Empty fields calculate isActionValid = false', authView.isActionValid === false);
assert('5.4 canResolve is false', authView.canResolve === false);

// Diagnosis 19 chars (1 under threshold)
authView.resolveDiagnosis = '1234567890123456789'; // 19 chars
authView.resolveAction = 'Sustituido sensor de temperatura NTC calibrado a 4 grados.'; // >20 chars
assert('5.5 Diagnosis with 19 chars fails validation (EARS 8.2)',
  authView.diagnosisLength === 19 &&
  authView.isDiagnosisValid === false &&
  authView.canResolve === false
);

// Action 19 chars (1 under threshold)
authView.resolveDiagnosis = 'Termostato digital descalibrado marcando 14 grados.'; // >20 chars
authView.resolveAction = '1234567890123456789'; // 19 chars
assert('5.6 Action with 19 chars fails validation (EARS 8.2)',
  authView.actionLength === 19 &&
  authView.isActionValid === false &&
  authView.canResolve === false
);

// Submitting when invalid is blocked
await authView.submitResolve();
assert('5.7 submitResolve blocked when fields < 20 chars',
  authView.resolveError.length > 0 &&
  resolveCalledId === null
);

// Valid inputs (both >= 20 characters)
const validDiagnosis = 'Sonda NTC de temperatura descalibrada registrando 14 grados.'; // 60 chars
const validAction = 'Sustitución de sonda NTC y verificación de ciclo a 3.5 grados.'; // 62 chars

authView.resolveDiagnosis = validDiagnosis;
authView.resolveAction = validAction;

assert('5.8 With both fields >= 20 chars, isDiagnosisValid = true', authView.isDiagnosisValid === true);
assert('5.9 With both fields >= 20 chars, isActionValid = true', authView.isActionValid === true);
selectResolutionTaxonomy(authView);
assert('5.10 With both fields >= 20 chars and a taxonomy selection, canResolve = true', authView.canResolve === true);

await authView.submitResolve();

assert('5.11 Dispatches api.technician.resolveIncident with ID 102', resolveCalledId === 102);
assert('5.12 Passed valid diagnosis text',
  resolveCalledPayload?.diagnosis === validDiagnosis, JSON.stringify(resolveCalledPayload));
assert('5.13 Passed valid corrective action text',
  resolveCalledPayload?.action_taken === validAction, JSON.stringify(resolveCalledPayload));
assert('5.13a Every resolution travels with the mandatory conformity of the site responsible',
  resolveCalledPayload?.service_sheet?.absence_reason === 'Sede sin conserjería; llave en la central.',
  JSON.stringify(resolveCalledPayload?.service_sheet));
assert('5.13b Every resolution travels with the selected root cause and standard solution',
  resolveCalledPayload?.root_cause_id === 1
    && resolveCalledPayload?.standard_solution_id === 11,
  JSON.stringify({ root_cause_id: resolveCalledPayload?.root_cause_id, standard_solution_id: resolveCalledPayload?.standard_solution_id }));
assert('5.14 Modal closed upon resolution', authView.showResolveModal === false);
assert('5.15 Resolved incident is removed from active route', authView.incidents.find(i => i.id === 102) === undefined);

const resolvedEmits = authView.getEmits().filter(e => e.evt === 'resolved');
assert('5.16 Emits "resolved" event with diagnosis and action',
  resolvedEmits.length === 1 &&
  resolvedEmits[0].val.incidentId === 102 &&
  resolvedEmits[0].val.diagnosis === validDiagnosis
);

// ---------------------------------------------------------------------
// TEST GROUP 6: Refund verdict integration (T-REF-16)
// ---------------------------------------------------------------------
console.log('\n--- Group 6: Mobile refund verdict integration ---');

assert('6.1 View registers the tactile refund verdict block',
  TechnicianRouteView.components?.TechnicianResolutionRefundBlock === TechnicianResolutionRefundBlock);
assert('6.2 Resolve modal loads technician-safe refund inspection before showing the block',
  TechnicianRouteView.methods.loadRefundInspection.toString().includes('getRefundInspection')
    && TechnicianRouteView.template.includes('ref="resolutionRefundBlockRef"')
    && TechnicianRouteView.template.includes(':refund-requests="refundRequests"')
    && TechnicianRouteView.template.includes('PAYMENT_SYSTEM'));
assert('6.3 Resolve action is disabled during loading, failed lookup, or invalid verdict',
  TechnicianRouteView.template.includes('isLoadingRefundInspection || refundInspectionFailed || !canResolve || !resolveRefundData.isValid'));
assert('6.4 A failed refund inspection request fails closed',
  TechnicianRouteView.methods.loadRefundInspection.toString().includes('this.hasPendingRefundVerdict = true')
    && TechnicianRouteView.methods.loadRefundInspection.toString().includes('this.refundInspectionFailed = true')
    && TechnicianRouteView.methods.loadRefundInspection.toString().includes('this.resolveRefundData = { isValid: false }'));
assert('6.5 Refund API method uses the technician-scoped incident endpoint',
  typeof api.technician.getRefundInspection === 'function');

const refundRouteView = createRouteInstance();
const paymentIncident = { ...mockRouteIncidents[1], category: 'PAYMENT_SYSTEM' };
let inspectionRequestedFor = null;
api.technician.getRefundInspection = async (id) => {
  inspectionRequestedFor = id;
  return {
    has_refund_requests: true,
    has_pending_verdict: true,
    requests: [{
      id: 44,
      claimed_amount: 3,
      product_attempted: 'Café',
      compensation_method: 'EN_MANO_SEDE',
      status: 'PENDING_INSPECTION',
      custody_instruction: 'Depositar en recepción.'
    }]
  };
};
await refundRouteView.openResolveModal(paymentIncident);
assert('6.6 Opening the resolve modal queries refund information for that incident',
  inspectionRequestedFor === paymentIncident.id && refundRouteView.isLoadingRefundInspection === false);
assert('6.7 Pending claim data is loaded and blocks resolution pending a verdict',
  refundRouteView.refundRequests.length === 1
    && refundRouteView.hasPendingRefundVerdict === true
    && refundRouteView.resolveRefundData.isValid === false);
assert('6.7a The block receives only backend-projected request fields',
  refundRouteView.refundRequests.every((request) => !('iban' in request) && !('bizum_phone' in request))
    && TechnicianRouteView.template.includes(':refund-requests="refundRequests"'));
assert('6.8 A pending claim does not submit until the refund block provides a valid verdict',
  refundRouteView.resolveRefundData.isValid === false && refundRouteView.hasPendingRefundVerdict === true);

const receivedPayloads = [];
api.technician.resolveIncident = async (id, payloadOrDiagnosis, actionTaken) => {
  receivedPayloads.push({ id, payloadOrDiagnosis, actionTaken });
  return { data: { id, status: 'RESOLVED', resolved_at: '2026-10-02T10:00:00Z' } };
};
refundRouteView.resolveDiagnosis = 'Fallo de selector con moneda atascada en canal interno.';
refundRouteView.resolveAction = 'Desatascado el selector y probado el pago con monedas.';
selectResolutionTaxonomy(refundRouteView);
refundRouteView.$refs = {
  resolutionServiceSheetBlockRef: validServiceSheetRef(),
  resolutionRefundBlockRef: {
    validate: () => ({
      isValid: true,
      payload: {
        refund_inspection: {
          finding: 'FOUND_PHYSICAL',
          recovered_amount: 3,
          cash_custody_action: 'LEFT_AT_RECEPTION',
          receptionist_name: 'Ana'
        }
      }
    })
  },
  resolutionPartsBlockRef: { validate: () => ({ isValid: true, payload: {} }) }
};
await refundRouteView.submitResolve();
assert('6.9 The resolved request combines technical and refund data in one object payload',
  receivedPayloads.length === 1
    && typeof receivedPayloads[0].payloadOrDiagnosis === 'object'
    && receivedPayloads[0].payloadOrDiagnosis.refund_inspection?.finding === 'FOUND_PHYSICAL'
    && receivedPayloads[0].payloadOrDiagnosis.diagnosis === refundRouteView.getEmits().find((event) => event.evt === 'resolved')?.val.diagnosis);

const unclaimedRouteView = createRouteInstance();
api.technician.getRefundInspection = async () => ({
  has_refund_requests: false,
  has_pending_verdict: false,
  requests: []
});
await unclaimedRouteView.openResolveModal(paymentIncident);
unclaimedRouteView.resolveDiagnosis = 'No hay fallo de cobro y selector se mueve con normalidad.';
unclaimedRouteView.resolveAction = 'Limpieza interna y prueba de venta con moneda válida.';
selectResolutionTaxonomy(unclaimedRouteView);
unclaimedRouteView.$refs = {
  resolutionServiceSheetBlockRef: validServiceSheetRef(),
  resolutionRefundBlockRef: {
    validate: () => ({
      isValid: true,
      payload: { unclaimed_cash_found: { amount: 1.5, notes: 'Canal del monedero' } }
    })
  }
};
await unclaimedRouteView.submitResolve();
assert('6.10 An optional unclaimed-cash finding is merged into the resolution object payload',
  receivedPayloads.length === 2
    && receivedPayloads[1].payloadOrDiagnosis.unclaimed_cash_found?.amount === 1.5);
assert('6.10a Payment incidents with no claims pass an explicit opt-in for the unclaimed-cash control',
  TechnicianRouteView.template.includes(':allow-unclaimed-cash="selectedIncident?.category === \'PAYMENT_SYSTEM\'"'));

const failedLookupView = createRouteInstance();
api.technician.getRefundInspection = async () => { throw new Error('No hay conexión'); };
await failedLookupView.openResolveModal(mockRouteIncidents[1]);
assert('6.11 A failed lookup leaves resolution blocked and shows the lookup error',
  failedLookupView.resolveRefundData.isValid === false
    && failedLookupView.hasPendingRefundVerdict === true
    && failedLookupView.refundInspectionFailed === true
    && failedLookupView.resolveError === 'No hay conexión');
failedLookupView.resolveDiagnosis = 'Monedero sin evidencia de atasco en canal interno.';
failedLookupView.resolveAction = 'Verificado el ciclo de pago con moneda de prueba válida.';
selectResolutionTaxonomy(failedLookupView);
const payloadCountBeforeFailedLookupSubmit = receivedPayloads.length;
await failedLookupView.submitResolve();
assert('6.12 Resolution is refused after an unsuccessful refund lookup, regardless of local block state',
  failedLookupView.resolveError.includes('No se pudo verificar')
    && receivedPayloads.length === payloadCountBeforeFailedLookupSubmit
    && failedLookupView.isResolving === false);

// ---------------------------------------------------------------------
// TEST GROUP 7: Route Map Integration (RF-MAP-07, RF-MAP-08 / T-MAP-14)
// ---------------------------------------------------------------------
console.log('\n--- Group 7: Route Map Integration ---');

// 7.1 The view registers the map modal component (Dogma Vanilla ESM import)
assert('7.1 View registers TechnicianRouteMapModal component',
  TechnicianRouteView.components?.TechnicianRouteMapModal !== undefined);

// 7.2 Prominent "Ver Mapa de Ruta" button opens the modal (RF-MAP-07)
assert('7.2 Template contains the prominent "Ver Mapa de Ruta" button',
  TechnicianRouteView.template.includes('data-testid="btn-open-route-map"') &&
  TechnicianRouteView.template.includes('Ver Mapa de Ruta') &&
  TechnicianRouteView.template.includes('showRouteMapModal = true'));

// 7.3 The modal is bound to the view state
assert('7.3 Template mounts TechnicianRouteMapModal bound to showRouteMapModal',
  TechnicianRouteView.template.includes('<TechnicianRouteMapModal v-model="showRouteMapModal"'));

// 7.4 Full-day Google Maps link with waypoints (RF-MAP-08)
const mapInstance = createRouteInstance();
mapInstance.incidents = JSON.parse(JSON.stringify(mockRouteIncidents));
mapInstance.incidents[0].location.latitude = 41.385312;
mapInstance.incidents[0].location.longitude = 2.193245;
mapInstance.incidents[1].location.latitude = 41.403629;
mapInstance.incidents[1].location.longitude = 2.189512;
mapInstance.incidents[2].location.latitude = 41.392;
mapInstance.incidents[2].location.longitude = 2.164;
Object.defineProperty(mapInstance, 'fullRouteNavigationUrl', {
  get: () => TechnicianRouteView.computed.fullRouteNavigationUrl.call(mapInstance)
});
const fullUrl = mapInstance.fullRouteNavigationUrl;
assert('7.4 Computes the full-day navigation link with origin stops as waypoints',
  fullUrl.startsWith('https://www.google.com/maps/dir/?') &&
  fullUrl.includes('destination=41.392%2C2.164') &&
  fullUrl.includes('waypoints=41.385312%2C2.193245%7C41.403629%2C2.189512'));
assert('7.5 Uses driving travelmode in the universal link', fullUrl.includes('travelmode=driving'));

// 7.6 Incidents without coordinates are excluded without breaking the link
const partialInstance = createRouteInstance();
partialInstance.incidents = [
  { id: 201, urgency: 'LOW', status: 'ASSIGNED', location: { name: 'Sede sin coordenadas', address: 'Calle 1' } },
  { id: 202, urgency: 'LOW', status: 'ASSIGNED', location: { name: 'Sede geográfica', address: 'Calle 2', latitude: 41.4, longitude: 2.2 } }
];
Object.defineProperty(partialInstance, 'fullRouteNavigationUrl', {
  get: () => TechnicianRouteView.computed.fullRouteNavigationUrl.call(partialInstance)
});
assert('7.6 Excludes incidents without coordinates and keeps the valid stop',
  partialInstance.fullRouteNavigationUrl === 'https://www.google.com/maps/dir/?api=1&destination=41.4%2C2.2&travelmode=driving');

// 7.7 No coordinates at all -> no link rendered
const emptyCoordInstance = createRouteInstance();
emptyCoordInstance.incidents = [
  { id: 203, urgency: 'LOW', status: 'ASSIGNED', location: { name: 'Sede sin GPS', address: 'Calle 3' } }
];
Object.defineProperty(emptyCoordInstance, 'fullRouteNavigationUrl', {
  get: () => TechnicianRouteView.computed.fullRouteNavigationUrl.call(emptyCoordInstance)
});
assert('7.7 Returns an empty link when no incident has coordinates',
  emptyCoordInstance.fullRouteNavigationUrl === '');

// 7.8 Link rendered conditionally in template
assert('7.8 Template renders the full-day navigation link conditionally',
  TechnicianRouteView.template.includes('v-if="fullRouteNavigationUrl"') &&
  TechnicianRouteView.template.includes('data-testid="btn-full-route-navigation"'));

// 7.9 One-tap GPS navigation per card (RF-MAP-08)
assert('7.9 Template contains the per-card "Navegar con GPS" button',
  TechnicianRouteView.template.includes('data-testid="btn-navigate-stop"') &&
  TechnicianRouteView.template.includes('Navegar con GPS') &&
  TechnicianRouteView.template.includes('@click="navigateToStopLocation(incident)"'));

let openedUrls = [];
const originalWindowOpen = globalThis.window?.open;
globalThis.window = globalThis.window || {};
globalThis.window.open = (url) => {
  openedUrls.push(url);
  return null;
};

openedUrls = [];
mapInstance.navigateToStopLocation(mapInstance.incidents[0]);
assert('7.10 navigateToStopLocation opens Google Maps with the exact stop coordinates',
  openedUrls.length === 1 &&
  openedUrls[0] === 'https://www.google.com/maps/dir/?api=1&destination=41.385312,2.193245&travelmode=driving');

openedUrls = [];
mapInstance.navigateToStopLocation({ location: { name: 'Sede sin coordenadas' } });
assert('7.11 navigateToStopLocation is a no-op without coordinates', openedUrls.length === 0);

if (originalWindowOpen !== undefined) {
  globalThis.window.open = originalWindowOpen;
}

// 7.12 Coordinates available on the route payload (backend contract extension)
assert('7.12 Template guards the GPS button when latitude is missing',
  TechnicianRouteView.template.includes("incident.location?.latitude !== null && incident.location?.latitude !== undefined"));

// ---------------------------------------------------------------------
// 8. MACHINE INCIDENT HISTORY ACCESS (RF-07 / EARS H.1-H.6,
//    specs/technical/technician_machine_history_contracts.md)
// ---------------------------------------------------------------------
console.log('\n--- Grupo 8: Acceso al historial de la máquina (EARS H.1, H.6) ---');

assert('8.1 Cada avería pendiente ofrece el botón "Historial de la máquina"',
  TechnicianRouteView.template.includes('btn-machine-history')
    && TechnicianRouteView.template.includes('Historial de la máquina'));

assert('8.2 El botón se muestra en cada tarjeta de avería y se guarda si la máquina tiene id',
  TechnicianRouteView.template.includes('v-if="incident.machine?.id"'));

const historyViewInstance = { historyMachine: null, showMachineHistoryModal: false };
TechnicianRouteView.methods.openMachineHistoryModal.call(historyViewInstance, { machine: { id: 12, code: 'VM-012' } });
assert('8.3 openMachineHistoryModal abre el modal con la máquina de la avería',
  historyViewInstance.showMachineHistoryModal === true && historyViewInstance.historyMachine?.id === 12);

const historyMachineBefore = historyViewInstance.historyMachine;
TechnicianRouteView.methods.openMachineHistoryModal.call(historyViewInstance, { machine: null });
assert('8.4 Ignora averías sin máquina y no rompe el estado previo (EARS H.6)',
  historyViewInstance.showMachineHistoryModal === true && historyViewInstance.historyMachine === historyMachineBefore);

TechnicianRouteView.methods.closeMachineHistoryModal.call(historyViewInstance);
assert('8.5 closeMachineHistoryModal cierra y resetea el estado',
  historyViewInstance.showMachineHistoryModal === false && historyViewInstance.historyMachine === null);

assert('8.6 El modal de historial está registrado como componente de la vista',
  typeof TechnicianRouteView.components?.TechnicianMachineHistoryModal === 'object');

assert('8.7 El modal se renderiza una única vez, fuera del bucle de tarjetas (EARS H.6)',
  (TechnicianRouteView.template.match(/<TechnicianMachineHistoryModal/g) || []).length === 1);

const viewData = TechnicianRouteView.data();
assert('8.8 Estado del modal declarado en data() con valores iniciales cerrados',
  viewData.showMachineHistoryModal === false && viewData.historyMachine === null);

const actsViewInstance = { historyMachine: { id: 12 }, showMachineHistoryModal: false };
TechnicianRouteView.methods.openSpoilageActsLookup.call(actsViewInstance);
assert('8.9 La cabecera abre el buscador de actas sin depender de una parada',
  actsViewInstance.showMachineHistoryModal === true && actsViewInstance.historyMachine === null);

const officialActInstance = {
  showSpoilageLiftModal: true,
  showMachineHistoryModal: true,
  showSpoilageOfficialActModal: false,
  spoilageOfficialActRecordId: null
};
TechnicianRouteView.methods.openSpoilageOfficialAct.call(officialActInstance, 77);
assert('8.10 Abrir el A4 desde el historial cierra el modal y fija el acta',
  officialActInstance.showSpoilageLiftModal === false
    && officialActInstance.showMachineHistoryModal === false
    && officialActInstance.showSpoilageOfficialActModal === true
    && officialActInstance.spoilageOfficialActRecordId === 77);

assert('8.11 La cabecera y el historial quedan cableados al buscador de actas',
  TechnicianRouteView.template.includes('data-testid="btn-spoilage-acts-lookup"')
    && TechnicianRouteView.template.includes('@open-official-act="openSpoilageOfficialAct"')
    && TechnicianRouteView.template.includes('Consultar actas APPCC por código de máquina'));

assert('8.12 La vista registra el listado transversal de cuarentenas (C2)',
  typeof TechnicianRouteView.components?.TechnicianSanitaryQuarantineListModal === 'object');

assert('8.13 El listado de cuarentenas se declara cerrado y se abre desde la cabecera',
  viewData.showSanitaryQuarantineListModal === false
    && TechnicianRouteView.template.includes('data-testid="btn-sanitary-quarantines"')
    && TechnicianRouteView.template.includes('@click="openSanitaryQuarantineList"'));

const quarantineListView = { showSanitaryQuarantineListModal: false };
TechnicianRouteView.methods.openSanitaryQuarantineList.call(quarantineListView);
assert('8.14 openSanitaryQuarantineList abre el listado sin depender de una parada',
  quarantineListView.showSanitaryQuarantineListModal === true);

const liftFromQuarantineView = {
  showSanitaryQuarantineListModal: true,
  showSpoilageLiftModal: false,
  spoilageMachine: null,
  spoilageIncidentId: 99,
  errorMessage: ''
};
TechnicianRouteView.methods.openSpoilageLiftFromQuarantine.call(liftFromQuarantineView, {
  machine_id: 31,
  machine_code: 'M-031',
  machine_model: 'VendMax',
  machine_type: 'COMBO',
  location_name: 'Sede Centro',
  has_open_incident: false
});
assert('8.15 Una cuarentena sin avería abre el modal APPCC con su máquina y sin incidencia de ruta',
  liftFromQuarantineView.showSanitaryQuarantineListModal === false
    && liftFromQuarantineView.showSpoilageLiftModal === true
    && liftFromQuarantineView.spoilageMachine?.id === 31
    && liftFromQuarantineView.spoilageMachine?.code === 'M-031'
    && liftFromQuarantineView.spoilageMachine?.machine_type === 'COMBO'
    && liftFromQuarantineView.spoilageIncidentId === null);

const blockedQuarantineView = {
  showSanitaryQuarantineListModal: true,
  showSpoilageLiftModal: false,
  spoilageMachine: null,
  spoilageIncidentId: null,
  errorMessage: ''
};
TechnicianRouteView.methods.openSpoilageLiftFromQuarantine.call(blockedQuarantineView, {
  machine_id: 32,
  machine_code: 'M-032',
  has_open_incident: true
});
assert('8.16 C1 impide abrir el acta desde una cuarentena con avería abierta',
  blockedQuarantineView.showSpoilageLiftModal === false
    && blockedQuarantineView.showSanitaryQuarantineListModal === true
    && blockedQuarantineView.errorMessage.includes('cuarentena levantable'));

assert('8.17 El listado se monta una sola vez y emite el levantamiento al modal existente',
  (TechnicianRouteView.template.match(/<TechnicianSanitaryQuarantineListModal/g) || []).length === 1
    && TechnicianRouteView.template.includes('@lift="openSpoilageLiftFromQuarantine"'));

// ---------------------------------------------------------------------
// GRUPO 9: PAUSA POR FALTA DE ACCESO Y DESPRIORIZACIÓN DE LA PARADA
// (Módulo 11: T-PAUSE-18, RF-01.1, RF-02.2, RF-02.3, RF-05.5, RNF-03, RNF-04)
// ---------------------------------------------------------------------
console.log('\n--- Grupo 9: Pausa por falta de acceso y despriorización de la parada ---');

assert('9.1 La vista registra el modal de pausa por falta de acceso',
  TechnicianRouteView.components?.PendingInfoPauseModal === PendingInfoPauseModal);

assert('9.2 El modal se monta con el estado, la parada y el canal del técnico',
  TechnicianRouteView.template.includes('<PendingInfoPauseModal')
    && TechnicianRouteView.template.includes(':is-open="showPendingInfoPauseModal"')
    && TechnicianRouteView.template.includes(':incident="pendingInfoIncident"')
    && TechnicianRouteView.template.includes('role="TECHNICIAN"')
    && TechnicianRouteView.template.includes('@paused="handlePendingInfoPaused"'));

assert('9.3 El modal se renderiza una única vez, fuera del bucle de tarjetas',
  (TechnicianRouteView.template.match(/<PendingInfoPauseModal/g) || []).length === 1);

const pendingInfoViewData = TechnicianRouteView.data();
assert('9.4 data() declara el modal y los contadores de la pausa cerrados',
  pendingInfoViewData.showPendingInfoPauseModal === false
    && pendingInfoViewData.pendingInfoIncident === null
    && pendingInfoViewData.isResumingPendingInfo === false);

assert('9.5 La parada activa ofrece el botón "Pausar por falta de acceso"',
  TechnicianRouteView.template.includes('data-testid="btn-pause-no-access"')
    && TechnicianRouteView.template.includes('Pausar por falta de acceso')
    && TechnicianRouteView.template.includes('@click="openPendingInfoPauseModal(incident)"'));

const pauseEligibilityView = createRouteInstance();
assert('9.6 La pausa se ofrece desde ASSIGNED, IN_PROGRESS y PENDING_PARTS (RF-01.1)',
  pauseEligibilityView.canPausePendingInfo({ status: 'ASSIGNED' }) === true
    && pauseEligibilityView.canPausePendingInfo({ status: 'IN_PROGRESS' }) === true
    && pauseEligibilityView.canPausePendingInfo({ status: 'PENDING_PARTS' }) === true);

assert('9.7 La pausa se bloquea en estados terminales y en una pausa ya viva',
  pauseEligibilityView.canPausePendingInfo({ status: 'PENDING_INFO' }) === false
    && pauseEligibilityView.canPausePendingInfo({ status: 'RESOLVED' }) === false
    && pauseEligibilityView.canPausePendingInfo({ status: 'CANCELLED' }) === false
    && pauseEligibilityView.canPausePendingInfo(null) === false);

const pausedRouteView = createRouteInstance();
api.technician.getMyRoute = async () => JSON.parse(JSON.stringify(pausedRouteView.incidents));

const stopToPause = pausedRouteView.incidents.find(i => i.id === 102);
pausedRouteView.openPendingInfoPauseModal(stopToPause);
assert('9.8 openPendingInfoPauseModal abre el modal con la parada seleccionada',
  pausedRouteView.showPendingInfoPauseModal === true
    && pausedRouteView.pendingInfoIncident?.id === 102);

let pendingInfoPauseEmit = null;
pausedRouteView.$emit = (evt, val) => { if (evt === 'pending-info-paused') pendingInfoPauseEmit = val; };

pausedRouteView.handlePendingInfoPaused({
  incidentId: 102,
  ticketCode: stopToPause.ticket_code,
  pauseData: {
    incident_id: 102,
    status: 'PENDING_INFO',
    paused_at: '2026-10-10T09:15:00+00:00',
    accumulated_pause_minutes: 0,
    reason_category: 'BUILDING_CLOSED_NO_ACCESS',
    reason_category_label: 'Edificio cerrado / Sin acceso a instalaciones',
    reason_text: 'El edificio de consultas externas está cerrado por festivo local sin conserje.'
  }
});

assert('9.9 Al confirmar la pausa, la parada pasa a PENDING_INFO',
  stopToPause.status === 'PENDING_INFO' && stopToPause.paused_at === '2026-10-10T09:15:00+00:00');

assert('9.10 La parada pausada conserva la causa tipificada y la justificación del técnico',
  stopToPause.pending_info_reason_category === 'BUILDING_CLOSED_NO_ACCESS'
    && stopToPause.pending_info_reason_category_label === 'Edificio cerrado / Sin acceso a instalaciones'
    && stopToPause.pending_info_reason_text.startsWith('El edificio de consultas externas'));

assert('9.11 La pausa se anuncia al contenedor y cierra el modal',
  pendingInfoPauseEmit?.incidentId === 102
    && pausedRouteView.showPendingInfoPauseModal === false
    && pausedRouteView.pendingInfoIncident === null);

assert('9.12 La pausa deja constancia al técnico de que la ruta queda desbloqueada',
  pausedRouteView.feedbackMessage.includes('desbloqueada'));

// Refresco en segundo plano del contador exacto (RNF-01)
await new Promise((resolve) => setTimeout(resolve, 0));

assert('9.13 El contador de paradas en espera separa la pausa de las intervenciones activas',
  pausedRouteView.routeMetrics.pendingInfo === 1
    && pausedRouteView.routeMetrics.total === 3
    && pausedRouteView.routeMetrics.assigned === 1
    && pausedRouteView.routeMetrics.pendingParts === 1);

assert('9.14 La parada pausada se ordena la última aunque su urgencia sea CRÍTICA (RF-05.5)',
  pausedRouteView.filteredIncidents[pausedRouteView.filteredIncidents.length - 1].status === 'PENDING_INFO'
    && pausedRouteView.filteredIncidents[0].status !== 'PENDING_INFO');

pausedRouteView.filterStatus = 'PENDING_INFO';
assert('9.15 El filtro "En espera" aísla las paradas pausadas',
  pausedRouteView.filteredIncidents.length === 1
    && pausedRouteView.filteredIncidents[0].id === 102
    && TechnicianRouteView.template.includes('data-testid="filter-pending-info"'));
pausedRouteView.filterStatus = 'ALL';

// RF-05.5: la siguiente visita programada sigue siendo operable sin bloqueo
const nextStop = pausedRouteView.incidents.find(i => i.status === 'ASSIGNED');
assert('9.16 La siguiente parada programada sigue disponible y se puede iniciar',
  nextStop !== undefined
    && pausedRouteView.filteredIncidents[0].id === nextStop.id);

pausedRouteView.shiftStatus = 'ON_SHIFT';
await pausedRouteView.startIntervention(nextStop);
assert('9.17 Iniciar la siguiente visita funciona con una parada pausada en la ruta',
  nextStop.status === 'IN_PROGRESS'
    && api.technician.startIncident !== undefined);

assert('9.18 La parada pausada no ofrece Iniciar ni Resolver: solo reanudar',
  TechnicianRouteView.template.indexOf('v-if="isPendingInfo(incident)"')
    < TechnicianRouteView.template.indexOf('v-else-if="isAssigned(incident)"')
    && TechnicianRouteView.template.includes('data-testid="btn-resume-pending-info"')
    && TechnicianRouteView.template.includes('Reanudar intervención in situ'));

assert('9.19 La tarjeta muestra la insignia "En espera de sede" con la causa y el contador',
  TechnicianRouteView.template.includes('data-testid="tech-stop-pending-info-badge"')
    && TechnicianRouteView.template.includes('En espera de sede')
    && TechnicianRouteView.template.includes('data-testid="tech-stop-pending-info-timer"')
    && TechnicianRouteView.template.includes('{{ pendingInfoElapsedLabel(incident) }}')
    && TechnicianRouteView.template.includes('{{ pendingInfoReasonLabel(incident) }}'));

const timerView = createRouteInstance();
const tenMinutesAgo = new Date(Date.now() - 10 * 60000).toISOString();
const ninetyMinutesAgo = new Date(Date.now() - 90 * 60000).toISOString();
const timerStop = { paused_at: tenMinutesAgo, total_pending_info_seconds: 0 };
assert('9.20 El contador de pausa se redondea al minuto y salta a horas (RNF-01)',
  timerView.pendingInfoElapsedMinutes(timerStop) === 10
    && timerView.pendingInfoElapsedLabel(timerStop) === 'Pausada hace 10 min'
    && timerView.pendingInfoElapsedLabel({ paused_at: ninetyMinutesAgo }) === 'Pausada hace 1 h 30 min'
    && timerView.pendingInfoElapsedLabel({ paused_at: null, total_pending_info_seconds: 7200 }) === 'Pausada hace 2 h');

assert('9.21 La causa de la pausa usa la etiqueta del servidor con respaldo al catálogo',
  timerView.pendingInfoReasonLabel({ pending_info_reason_category: 'MACHINE_LOCATION_NOT_FOUND' })
    === 'Máquina no localizada en la planta indicada'
    && timerView.pendingInfoReasonLabel({ pending_info_reason_category_label: 'Corte eléctrico ajeno' })
    === 'Corte eléctrico ajeno'
    && timerView.pendingInfoReasonLabel({}) === 'Información pendiente de la sede');

assert('9.22 La insignia ámbar reutiliza los tokens compartidos, sin color nuevo (RNF-04)',
  TechnicianRouteView.computed.pendingInfoTokens.call(timerView) === AMBER_TECHNICAL_TOKENS
    && TechnicianRouteView.template.includes('pendingInfoTokens.bg')
    && TechnicianRouteView.template.includes('pendingInfoTokens.border'));

let resumeCalledId = null;
let resumeCalledTarget = null;
api.technician.resumeIncidentPendingInfo = async (id, targetStatus) => {
  resumeCalledId = id;
  resumeCalledTarget = targetStatus;
  return {
    incident_id: id,
    status: 'IN_PROGRESS',
    paused_at: null,
    is_sla_paused: false,
    accumulated_pause_minutes: 0
  };
};

const resumedEmit = [];
pausedRouteView.$emit = (evt, val) => { resumedEmit.push({ evt, val }); };

await pausedRouteView.resumePendingInfoIntervention(stopToPause);

assert('9.23 Reanudar in situ llama a la API con destino IN_PROGRESS (RF-02.3)',
  resumeCalledId === 102 && resumeCalledTarget === 'IN_PROGRESS');

assert('9.24 La parada vuelve a "En curso" y la pausa viva se cierra',
  stopToPause.status === 'IN_PROGRESS' && stopToPause.paused_at === null);

assert('9.25 La reanudación se anuncia y reactiva el reloj contractual',
  resumedEmit.some(e => e.evt === 'pending-info-resumed' && e.val.incidentId === 102)
    && pausedRouteView.feedbackMessage.includes('SLA reactivado')
    && pausedRouteView.isResumingPendingInfo === false);

const failedResumeView = createRouteInstance();
api.technician.getMyRoute = async () => JSON.parse(JSON.stringify(failedResumeView.incidents));
failedResumeView.$emit = () => {};
failedResumeView.handlePendingInfoPaused({
  incidentId: 101,
  pauseData: { paused_at: '2026-10-10T08:00:00+00:00', reason_category: 'EXTERNAL_POWER_CUT' }
});
api.technician.resumeIncidentPendingInfo = async () => { throw new Error('La sede aún no ha respondido.'); };
const failedStop = failedResumeView.incidents.find(i => i.id === 101);
await failedResumeView.resumePendingInfoIntervention(failedStop);
assert('9.26 Un fallo de reanudación se muestra y mantiene la parada en espera',
  failedStop.status === 'PENDING_INFO'
    && failedResumeView.pendingInfoResumeError === 'La sede aún no ha respondido.'
    && failedResumeView.isResumingPendingInfo === false);

// ---------------------------------------------------------------------
// TEST GROUP 10: Sanitary closure gate on the route (T-PAUSE-25, RF-03.5.2, Art. II)
// ---------------------------------------------------------------------
console.log('\n--- Group 10: Puerta sanitaria del cierre en la vista (RF-03.5.2, Art. II) ---');

assert('10.1 La vista registra el bloque de declaraciones sanitarias como componente',
  Boolean(TechnicianRouteView.components?.TechnicianSanitaryResolutionBlock));

assert('10.2 La plantilla monta el bloque sanitario con su referencia dentro del modal de resolución',
  typeof TechnicianRouteView.template === 'string'
    && TechnicianRouteView.template.includes('TechnicianSanitaryResolutionBlock')
    && TechnicianRouteView.template.includes('resolutionSanitaryBlockRef'));

const sanitaryView = createRouteInstance();
let sanitaryCalledId = null;
let sanitaryCalledPayload = null;
api.technician.getRefundInspection = async () => ({ has_refund_requests: false, has_pending_verdict: false, requests: [] });
api.technician.resolveIncident = async (id, payloadOrDiagnosis, actionTaken) => {
  sanitaryCalledId = id;
  sanitaryCalledPayload = typeof payloadOrDiagnosis === 'object' ? payloadOrDiagnosis : null;
  return { success: true, data: { id, status: 'RESOLVED', resolved_at: '2026-10-10T10:00:00Z' } };
};

const quarantineIncident = {
  ...JSON.parse(JSON.stringify(mockRouteIncidents.find(i => i.id === 102)),),
  sanitary_resolution_required: true
};
await sanitaryView.openResolveModal(quarantineIncident);
assert('10.3 La ruta que publica sanitary_resolution_required abre la puerta sanitaria',
  sanitaryView.sanitaryResolutionRequired === true && sanitaryView.selectedIncident?.id === 102);

sanitaryView.resolveDiagnosis = 'Sonda NTC descalibrada registrando 14 grados en cámara de frescos.';
sanitaryView.resolveAction = 'Sustitución de sonda NTC y verificación del ciclo a 3,5 grados.';
selectResolutionTaxonomy(sanitaryView);
assert('10.4 Con los textos válidos y sin declaraciones sanitarias el cierre sigue bloqueado',
  sanitaryView.isDiagnosisValid === true
    && sanitaryView.isActionValid === true
    && sanitaryView.canResolve === false);

await sanitaryView.submitResolve();
assert('10.5 Sin bloque sanitario válido el cierre se intercepta y no llega a la API',
  sanitaryView.resolveError.length > 0 && sanitaryCalledId === null);

sanitaryView.$refs = {
  resolutionServiceSheetBlockRef: validServiceSheetRef(),
  resolutionSanitaryBlockRef: {
    validate: () => ({
      isValid: true,
      error: '',
      payload: {
        sanitary_declarations: { temperature_c: 3.5, stock_destroyed: true, hygiene_checklist: true }
      }
    })
  }
};
sanitaryView.handleSanitaryChange({
  isValid: true,
  temperature_c: 3.5,
  stock_destroyed: true,
  hygiene_checklist: true
});
assert('10.6 El bloque válido habilita el cierre', sanitaryView.canResolve === true);

await sanitaryView.submitResolve();
assert('10.7 El cierre viaja con las tres declaraciones sanitarias en el payload',
  sanitaryCalledId === 102
    && sanitaryCalledPayload?.sanitary_declarations?.temperature_c === 3.5
    && sanitaryCalledPayload?.sanitary_declarations?.stock_destroyed === true
    && sanitaryCalledPayload?.sanitary_declarations?.hygiene_checklist === true,
  JSON.stringify(sanitaryCalledPayload));

// La vigilancia no es universal: sin la bandera del servidor el cierre sigue siendo el de siempre.
const plainView = createRouteInstance();
sanitaryCalledId = null;
sanitaryCalledPayload = 'sin-llamar';
await plainView.openResolveModal(JSON.parse(JSON.stringify(mockRouteIncidents.find(i => i.id === 101))));
plainView.resolveDiagnosis = 'Monedero con el selector de monedas desgastado y sin retorno de cambio.';
plainView.resolveAction = 'Sustitución del selector de monedas y prueba de ciclo completo de cobro.';
selectResolutionTaxonomy(plainView);
assert('10.8 Sin bandera sanitaria la vista no exige las declaraciones (la vigilancia no es universal)',
  plainView.sanitaryResolutionRequired === false && plainView.canResolve === true);
await plainView.submitResolve();
assert('10.9 El cierre ordinario viaja como objeto con la conformidad y sin bloque sanitario',
  sanitaryCalledId === 101
    && sanitaryCalledPayload !== null
    && sanitaryCalledPayload.sanitary_declarations === undefined
    && sanitaryCalledPayload.service_sheet?.absence_reason !== undefined,
  JSON.stringify(sanitaryCalledPayload));

// ---------------------------------------------------------------------
// TEST GROUP 11: Route filter bar lays out inside the card (RNF-03, design.md)
// ---------------------------------------------------------------------
console.log('\n--- Group 11: Barra de filtros de la ruta (usabilidad móvil, design.md) ---');

// El corte del chip «En espera» (captura 2026-10-11): la fila era un scroll horizontal
// con la barra oculta, de modo que el quinto filtro quedaba fuera de la tarjeta sin
// ninguna señal de que se pudiera desplazar. La fila envuelve ahora sus chips.
assert('11.1 La barra de filtros usa la tira desplazable .vg-tech-filter-strip sin barra oculta',
  TechnicianRouteView.template.includes('class="vg-tech-filter-strip"')
    && /\.vg-tech-filter-strip\s*\{[^}]*overflow-x:\s*auto;[^}]*white-space:\s*nowrap;/.test(stylesSource)
    && !TechnicianRouteView.template.includes('scrollbar-width: none'));

assert('11.2 Ningún chip de la barra usa radio píldora (design.md: chips a 4px por token)',
  !TechnicianRouteView.template.includes('border-radius: 16px')
    && TechnicianRouteView.template.includes('white-space: nowrap'));

assert('11.3 El filtro de pendientes sigue declarado y legible en la barra',
  TechnicianRouteView.template.includes('data-testid="filter-pending-info"')
    && TechnicianRouteView.template.includes('En espera ({{ routeMetrics.pendingInfo }})'));

const desktopFilterStripRule = (stylesSource.match(/@media\s*\(min-width:\s*768px\)\s*\{[\s\S]*?\.vg-tech-shell\s*\{[^}]*max-width:\s*720px;[^}]*\}[\s\S]*?\.vg-tech-filter-strip\s*\{([^}]*)\}/) || ['', ''])[1];
assert('11.4 H-50-QA-06: desde 768 px la tira envuelve los filtros sin scroll horizontal y conserva el gesto en móvil',
  /flex-wrap:\s*wrap;/.test(desktopFilterStripRule)
    && /overflow-x:\s*visible;/.test(desktopFilterStripRule)
    && /white-space:\s*normal;/.test(desktopFilterStripRule)
    && /\.vg-tech-filter-strip\s*\{[^}]*overflow-x:\s*auto;[^}]*white-space:\s*nowrap;/.test(stylesSource));

// ---------------------------------------------------------------------
// TEST GROUP 12: Site answer notice on the paused stop (RF-05.6, amendment E-1)
// ---------------------------------------------------------------------
console.log('\n--- Group 12: Aviso de respuesta de la sede en la parada pausada (RF-05.6) ---');

// El defecto reportado el 2026-10-11: el mensaje de la sede despausaba la avería y la
// devolvía a «En curso». La enmienda E-1 derogó esa transición; la tarjeta pausada avisa
// ahora de que la respuesta ya está en el hilo y deja la reanudación en manos del técnico.
const siteResponseView = createRouteInstance();
assert('12.1 La marca site_response_since_pause reconoce las formas que publica el servidor',
  siteResponseView.hasSiteResponseSincePause({ site_response_since_pause: true }) === true
    && siteResponseView.hasSiteResponseSincePause({ site_response_since_pause: 1 }) === true
    && siteResponseView.hasSiteResponseSincePause({ site_response_since_pause: '1' }) === true
    && siteResponseView.hasSiteResponseSincePause({ site_response_since_pause: false }) === false
    && siteResponseView.hasSiteResponseSincePause({ site_response_since_pause: null }) === false
    && siteResponseView.hasSiteResponseSincePause({ site_response_since_pause: '0' }) === false
    && siteResponseView.hasSiteResponseSincePause({ paused_at: tenMinutesAgo }) === false);

assert('12.2 La tarjeta pausada trae el aviso «La sede ha respondido · pendiente de tu reanudación»',
  TechnicianRouteView.template.includes('data-testid="tech-stop-site-response"')
    && TechnicianRouteView.template.includes('La sede ha respondido · pendiente de tu reanudación')
    && TechnicianRouteView.template.includes('v-if="hasSiteResponseSincePause(incident)"')
    && TechnicianRouteView.template.includes('role="status"'));

assert('12.3 El aviso vive dentro del banner pausado y reutiliza el token ámbar (RNF-04)',
  TechnicianRouteView.template.indexOf('data-testid="tech-stop-site-response"')
    > TechnicianRouteView.template.indexOf('data-testid="tech-stop-pending-info-badge"')
    && TechnicianRouteView.template.indexOf('data-testid="tech-stop-site-response"')
      < TechnicianRouteView.template.indexOf('data-testid="btn-resume-pending-info"')
    && TechnicianRouteView.template.includes("'1px dashed ' + pendingInfoTokens.border"));

assert('12.4 Sin marca del servidor la parada pausada sigue sin prometer reactivación alguna',
  !TechnicianRouteView.template.includes('se reanudará automáticamente')
    && !TechnicianRouteView.template.includes('auto_resumed')
    && !TechnicianRouteView.template.includes('Reactivación automática'));

// ---------------------------------------------------------------------
// TEST GROUP 13: The RF-05.6 notice carries the resume action (RF-02.2)
// ---------------------------------------------------------------------
console.log('\n--- Group 13: La reanudación vive en el propio aviso de respuesta (RF-05.6, RF-02.2) ---');

// Petición del Product Owner del 2026-10-11: leer «✉️ La sede ha respondido» y tener que
// buscar la reanudación en otro punto de la tarjeta obliga a un salto de contexto justo
// cuando el técnico ya tiene la información que esperaba. El aviso incorpora la acción de
// RF-02.2 y, mientras está visible, la barra de acciones no repite el botón: un solo
// control de reanudación por tarjeta.
const noticeStart = TechnicianRouteView.template.indexOf('data-testid="tech-stop-site-response"');
const noticeEnd = TechnicianRouteView.template.indexOf('</div>', noticeStart);
const noticeBlock = noticeStart >= 0 && noticeEnd > noticeStart
  ? TechnicianRouteView.template.slice(noticeStart, noticeEnd)
  : '';

assert('13.1 El aviso RF-05.6 incorpora la acción de reanudación in situ de RF-02.2',
  noticeBlock.includes('data-testid="btn-resume-pending-info"')
    && noticeBlock.includes('@click="resumePendingInfoIntervention(incident)"')
    && noticeBlock.includes('Reanudar intervención in situ')
    && noticeBlock.includes('Reanudando...')
    && noticeBlock.includes(':disabled="isResumingPendingInfo"'),
  'El bloque del aviso no declara el botón de reanudación con su manejador y su estado de carga.');

assert('13.2 Con el aviso visible la barra de acciones no repite el botón de reanudación',
  TechnicianRouteView.template.includes('v-if="isPendingInfo(incident) && !hasSiteResponseSincePause(incident)"')
    && TechnicianRouteView.template.indexOf('v-if="isPendingInfo(incident) && !hasSiteResponseSincePause(incident)"')
      > noticeStart,
  'La tarjeta mostraría dos controles de reanudación a la vez.');

const noticeExitView = createRouteInstance();
const answeredStop = { status: 'PENDING_INFO', paused_at: tenMinutesAgo, site_response_since_pause: true };
const silentStop = { status: 'PENDING_INFO', paused_at: tenMinutesAgo, site_response_since_pause: false };
assert('13.3 La pausa nunca se queda sin salida manual: una rama u otra, nunca ninguna',
  noticeExitView.isPendingInfo(answeredStop) && noticeExitView.hasSiteResponseSincePause(answeredStop)
    && noticeExitView.isPendingInfo(silentStop) && !noticeExitView.hasSiteResponseSincePause(silentStop),
  'Alguna parada pausada caería fuera de las dos ramas de la acción de reanudación.');

const noticeResumeView = createRouteInstance();
noticeResumeView.$emit = () => {};
let noticeResumeApi = null;
api.technician.resumeIncidentPendingInfo = async (id, targetStatus) => {
  noticeResumeApi = { id, targetStatus };
  return { incident_id: id, status: 'IN_PROGRESS', paused_at: null, is_sla_paused: false };
};
const noticeStop = noticeResumeView.incidents.find(i => i.id === 102);
noticeStop.status = 'PENDING_INFO';
noticeStop.paused_at = tenMinutesAgo;
noticeStop.site_response_since_pause = true;
await noticeResumeView.resumePendingInfoIntervention(noticeStop);
assert('13.4 La acción del aviso cierra la pausa en el acto con el mismo destino IN_PROGRESS (RF-02.3)',
  noticeResumeApi !== null && noticeResumeApi.id === 102 && noticeResumeApi.targetStatus === 'IN_PROGRESS'
    && noticeStop.status === 'IN_PROGRESS' && noticeStop.paused_at === null
    && noticeResumeView.feedbackMessage.includes('SLA reactivado'));

assert('13.5 El botón del aviso reutiliza las clases de botón, sin un solo color nuevo (RNF-04)',
  noticeBlock.includes('class="vg-btn vg-btn-primary"')
    && !/#[0-9a-fA-F]{3,8}/.test(noticeBlock),
  'El bloque del aviso introduce un literal de color: debe entrar por token o por clase.');

// ---------------------------------------------------------------------
// TEST GROUP 14: Salvaguarda del parte ante cuarentena sobrevenida (RF-10.1/EARS-10.2, Art. II)
// ---------------------------------------------------------------------
console.log('\n--- Group 14: Cuarentena sobrevenida y salvaguarda del parte (RF-10.1) ---');

// El caso de campo: el técnico abrió el formulario cuando la máquina aún estaba en OK y fue
// la central quien declaró la cuarentena mientras él redactaba. El servidor salvaguarda su
// parte y responde `SANITARY_QUARANTINE_OVERTAKEN`; la vista tiene que abrir el bloque
// sanitario SIN borrar una sola letra de lo ya escrito, porque volver a redactarlo es
// exactamente lo que EARS-10.2 prohíbe.
api.technician.getRefundInspection = async () => ({ has_refund_requests: false, has_pending_verdict: false, requests: [] });

const overtakenView = createRouteInstance();
let overtakenCalls = 0;
let overtakenPayload = null;
api.technician.resolveIncident = async (id, payloadOrDiagnosis) => {
  overtakenCalls++;
  overtakenPayload = typeof payloadOrDiagnosis === 'object' ? payloadOrDiagnosis : null;
  if (overtakenCalls === 1) {
    throw new ApiError(
      422,
      'SANITARY_QUARANTINE_OVERTAKEN',
      'La máquina entró en CUARENTENA sanitaria automática a las 4 h naturales (Art. II): su informe queda salvaguardado.',
      { draft_safeguarded: true }
    );
  }
  return { success: true, data: { id, status: 'RESOLVED', resolved_at: '2026-10-14T10:00:00Z' } };
};

await overtakenView.openResolveModal(JSON.parse(JSON.stringify(mockRouteIncidents.find(i => i.id === 101))));
const overtakenDiagnosis = 'Sonda NTC descalibrada con lectura real de 14 grados en el recinto térmico.';
const overtakenAction = 'Sustitución de la sonda NTC y verificación del ciclo completo de frío a 3,5 grados.';
overtakenView.resolveDiagnosis = overtakenDiagnosis;
overtakenView.resolveAction = overtakenAction;
selectResolutionTaxonomy(overtakenView);

assert('14.1 La parada sin bandera sanitaria abre la resolución por el camino ordinario',
  overtakenView.sanitaryResolutionRequired === false && overtakenView.canResolve === true);

await overtakenView.submitResolve();

assert('14.2 La cuarentena sobrevenida abre la puerta sanitaria con el código nuevo',
  overtakenView.sanitaryResolutionRequired === true,
  'Sin ese camino el técnico vería un error y ningún bloque que completar.');

assert('14.3 El parte redactado sobrevive intacto y el modal sigue abierto',
  overtakenView.resolveDiagnosis === overtakenDiagnosis
    && overtakenView.resolveAction === overtakenAction
    && overtakenView.showResolveModal === true
    && overtakenView.selectedIncident?.id === 101
    && overtakenView.isResolving === false,
  JSON.stringify({
    diagnosis: overtakenView.resolveDiagnosis,
    action: overtakenView.resolveAction,
    modal: overtakenView.showResolveModal
  }));

assert('14.4 El motivo del servidor se muestra tal cual, sin mensaje genérico',
  overtakenView.resolveError.includes('salvaguardado') && overtakenView.resolveError.includes('CUARENTENA'));

// El segundo intento conserva el informe y sólo añade el protocolo: el mismo formulario
// que estaba en pantalla sigue vivo, con sus textos, y ahora viaja completo.
overtakenView.$refs = {
  resolutionServiceSheetBlockRef: validServiceSheetRef(),
  resolutionSanitaryBlockRef: {
    validate: () => ({
      isValid: true,
      error: '',
      payload: {
        sanitary_declarations: { temperature_c: 3.5, stock_destroyed: true, hygiene_checklist: true }
      }
    })
  }
};
overtakenView.handleSanitaryChange({ isValid: true, temperature_c: 3.5, stock_destroyed: true, hygiene_checklist: true });
await overtakenView.submitResolve();

assert('14.5 El reintento viaja con el informe salvaguardado y el protocolo sanitario (EARS-10.2)',
  overtakenPayload?.diagnosis === overtakenDiagnosis
    && overtakenPayload?.action_taken === overtakenAction
    && overtakenPayload?.sanitary_declarations?.temperature_c === 3.5
    && overtakenPayload?.sanitary_declarations?.hygiene_checklist === true,
  JSON.stringify(overtakenPayload));

// Control negativo: un error que no es de la puerta sanitaria no puede pintar el bloque,
// o el técnico rellenaría un protocolo de higienización que nadie le ha pedido.
const unrelatedView = createRouteInstance();
api.technician.resolveIncident = async () => {
  throw new ApiError(422, 'INVALID_STATUS_FOR_RESOLUTION', 'La intervención no está en curso.');
};
await unrelatedView.openResolveModal(JSON.parse(JSON.stringify(mockRouteIncidents.find(i => i.id === 101))));
unrelatedView.resolveDiagnosis = overtakenDiagnosis;
unrelatedView.resolveAction = overtakenAction;
selectResolutionTaxonomy(unrelatedView);
await unrelatedView.submitResolve();

assert('14.6 Un rechazo ajeno a la cuarentena no abre el bloque sanitario (control negativo)',
  unrelatedView.sanitaryResolutionRequired === false
    && unrelatedView.resolveError === 'La intervención no está en curso.');

// ---------------------------------------------------------------------
// TEST GROUP 15: Humo E2E de Renderizado Reactivo con Avería Activa
// ---------------------------------------------------------------------
console.log('\\n--- Group 15: Smoke test de renderizado con avería activa en ruta ---');

// Mock del entorno DOM mínimo requerido por el compilador de Vue para decodificar entidades HTML
globalThis.document = globalThis.document || {};
globalThis.document.createElement = () => {
  let _foo = '';
  return {
    setAttribute: () => {},
    getAttribute: (attr) => attr === 'foo' ? _foo : '',
    set innerHTML(val) {
      const m = val.match(/foo="([^"]*)"/);
      if (m) _foo = m[1].replace(/&quot;/g, '"');
    },
    get textContent() { return ''; },
    children: [{ getAttribute: (attr) => attr === 'foo' ? _foo : '' }]
  };
};

const { compile } = await import('../../public/assets/js/vendor/vue.esm-browser.prod.js');

const smokeIncident = {
  id: 999,
  ticket_code: 'INC-2026-SMOKE',
  urgency: 'HIGH',
  status: 'ASSIGNED',
  category: 'OTHER',
  description: 'Avería activa para comprobación de renderizado completo sin fallos de consola',
  opportunistic_mode: 'NEW',
  machine: { id: 1, code: 'VEND-0102', model: 'Vendo ColdDrink', floor_wing: 'Planta Baja' },
  location: { id: 1, name: 'Sede Central', address: 'Calle Principal 10', contact_phone: '600111222' }
};

const renderFn = compile(TechnicianRouteView.template);

const baseSmokeData = {
  ...TechnicianRouteView.data(),
  ...TechnicianRouteView.methods,
  incidents: [smokeIncident],
  isLoading: false,
  errorMessage: '',
  filterStatus: 'ALL',
  activeSection: 'route',
  isAuthenticated: true,
  currentUser: { id: 2, name: 'Jordi Técnico', role: 'TECHNICIAN' }
};

const smokeProxy = new Proxy(baseSmokeData, {
  has(target, prop) {
    return (prop in target) || (TechnicianRouteView.computed && prop in TechnicianRouteView.computed);
  },
  get(target, prop) {
    if (prop in target) return target[prop];
    if (TechnicianRouteView.computed && prop in TechnicianRouteView.computed) {
      return TechnicianRouteView.computed[prop].call(smokeProxy);
    }
    return undefined;
  }
});

let renderError = null;
let renderedVNode = null;
try {
  renderedVNode = renderFn.call(smokeProxy, smokeProxy, []);
} catch (err) {
  renderError = err;
}

assert(
  '15.1 La plantilla compila y renderiza con éxito la tarjeta de avería activa sin TypeError/ReferenceError',
  renderError === null && typeof renderedVNode === 'object',
  renderError ? renderError.message : ''
);

assert(
  '15.2 El método delegado opportunisticModeLabel está definido en la instancia y retorna la etiqueta canónica',
  typeof smokeProxy.opportunisticModeLabel === 'function'
    && smokeProxy.opportunisticModeLabel(smokeIncident) === 'Oportunista In Situ · Nueva'
);

// Control negativo: certificar que si falta opportunisticModeLabel en methods, el render falla como antes
const buggyMethods = { ...TechnicianRouteView.methods };
delete buggyMethods.opportunisticModeLabel;
const brokenSmokeData = {
  ...baseSmokeData,
  ...buggyMethods
};
delete brokenSmokeData.opportunisticModeLabel;

const brokenProxy = new Proxy(brokenSmokeData, {
  has(target, prop) {
    return (prop in target) || (TechnicianRouteView.computed && prop in TechnicianRouteView.computed);
  },
  get(target, prop) {
    if (prop in target) return target[prop];
    if (TechnicianRouteView.computed && prop in TechnicianRouteView.computed) {
      return TechnicianRouteView.computed[prop].call(brokenProxy);
    }
    return undefined;
  }
});

let brokenError = null;
try {
  renderFn.call(brokenProxy, brokenProxy, []);
} catch (err) {
  brokenError = err;
}

assert(
  '15.3 Control de mordida: si falta opportunisticModeLabel el render falla con ReferenceError / TypeError',
  brokenError !== null && (brokenError.message.includes('opportunisticModeLabel') || brokenError.name === 'ReferenceError')
);

// ---------------------------------------------------------------------
// TEST GROUP 16: Conformidad del responsable de sede (Módulo 19, T-SIGN-06, T-SIGN-07)
// ---------------------------------------------------------------------
console.log('');
console.log('--- Group 16: Service sheet signature and printable sheet ---');

assert('16.1 La vista registra el bloque de firma y el modal del albarán',
  TechnicianRouteView.components?.TechnicianServiceSheetBlock?.name === 'TechnicianServiceSheetBlock'
    && TechnicianRouteView.components?.ServiceSheetModal?.name === 'ServiceSheetModal');

assert('16.2 El modal de resolución monta el bloque con su referencia y recoge su change',
  TechnicianRouteView.template.includes('ref="resolutionServiceSheetBlockRef"')
    && TechnicianRouteView.template.includes('@change="resolveServiceSheetData = $event"')
    && TechnicianRouteView.template.includes(':disabled="isResolving"'));

assert('16.3 El bloque se remonta al cambiar de avería para no arrastrar la firma anterior',
  TechnicianRouteView.template.includes(":key=\"'service-sheet-' + (selectedIncident?.id || 0)\""));

{
  const signingView = createRouteInstance();
  api.technician.getRefundInspection = async () => ({ has_refund_requests: false, has_pending_verdict: false, requests: [] });
  const signedPayloads = [];
  api.technician.resolveIncident = async (id, payloadOrDiagnosis) => {
    signedPayloads.push({ id, payload: payloadOrDiagnosis });
    return { success: true, data: { id, status: 'RESOLVED', resolved_at: '2026-10-22T18:00:00Z' } };
  };
  await signingView.openResolveModal(mockRouteIncidents[1]);
  signingView.resolveDiagnosis = 'Sonda NTC de temperatura descalibrada registrando 14 grados.';
  signingView.resolveAction = 'Sustitución de sonda NTC y verificación de ciclo a 3.5 grados.';
  selectResolutionTaxonomy(signingView);
  signingView.$refs = {
    resolutionServiceSheetBlockRef: {
      validate: () => ({
        isValid: true,
        error: '',
        payload: {
          signer_name: 'María López',
          signer_document: '12345678Z',
          signature_png_base64: 'data:image/png;base64,AAAA'
        }
      })
    }
  };

  await signingView.submitResolve();

  assert('16.4 La firma recogida viaja dentro de service_sheet en el cuerpo del cierre',
    signedPayloads.length === 1
      && signedPayloads[0].payload?.service_sheet?.signer_name === 'María López'
      && signedPayloads[0].payload?.service_sheet?.signer_document === '12345678Z'
      && signedPayloads[0].payload?.service_sheet?.signature_png_base64 === 'data:image/png;base64,AAAA',
    JSON.stringify(signedPayloads[0]?.payload?.service_sheet));

  assert('16.5 Tras cerrar se recuerda el expediente para imprimir el albarán',
    signingView.serviceSheetIncidentId === mockRouteIncidents[1].id
      && TechnicianRouteView.template.includes('data-testid="btn-open-service-sheet"')
      && TechnicianRouteView.template.includes('showServiceSheetModal = true'),
    String(signingView.serviceSheetIncidentId));
}

{
  const blockedView = createRouteInstance();
  api.technician.getRefundInspection = async () => ({ has_refund_requests: false, has_pending_verdict: false, requests: [] });
  let blockedCalls = 0;
  api.technician.resolveIncident = async () => { blockedCalls++; return { success: true, data: {} }; };
  await blockedView.openResolveModal(mockRouteIncidents[1]);
  blockedView.resolveDiagnosis = 'Sonda NTC de temperatura descalibrada registrando 14 grados.';
  blockedView.resolveAction = 'Sustitución de sonda NTC y verificación de ciclo a 3.5 grados.';
  selectResolutionTaxonomy(blockedView);
  blockedView.$refs = {
    resolutionServiceSheetBlockRef: {
      validate: () => ({ isValid: false, field: 'signer_name', error: 'El nombre del firmante debe tener al menos 3 caracteres.' })
    }
  };

  await blockedView.submitResolve();

  assert('16.6 Sin conformidad válida el cierre se bloquea y no sale de la aplicación',
    blockedCalls === 0
      && blockedView.resolveError === 'El nombre del firmante debe tener al menos 3 caracteres.'
      && blockedView.showResolveModal === true,
    JSON.stringify({ calls: blockedCalls, error: blockedView.resolveError }));
}

{
  const missingRefView = createRouteInstance();
  api.technician.getRefundInspection = async () => ({ has_refund_requests: false, has_pending_verdict: false, requests: [] });
  let missingCalls = 0;
  api.technician.resolveIncident = async () => { missingCalls++; return { success: true, data: {} }; };
  await missingRefView.openResolveModal(mockRouteIncidents[1]);
  missingRefView.resolveDiagnosis = 'Sonda NTC de temperatura descalibrada registrando 14 grados.';
  missingRefView.resolveAction = 'Sustitución de sonda NTC y verificación de ciclo a 3.5 grados.';
  selectResolutionTaxonomy(missingRefView);
  missingRefView.$refs = {};

  await missingRefView.submitResolve();

  assert('16.7 Si el bloque no está montado el cierre falla cerrado en vez de olvidar la firma',
    missingCalls === 0 && /conformidad/i.test(missingRefView.resolveError),
    missingRefView.resolveError);
}

assert('16.8 La vista monta el albarán con el expediente cerrado y el rol del técnico',
  TechnicianRouteView.template.includes(':incident-id="serviceSheetIncidentId"')
    && TechnicianRouteView.template.includes('audience="technician"')
    && TechnicianRouteView.template.includes('v-model="showServiceSheetModal"'));

// ---------------------------------------------------------------------
// TEST GROUP 17: Offline shift gate and re-authentication (M24: EARS 06.2, 06.3)
// ---------------------------------------------------------------------
console.log('\n--- Group 17: Shift gate and re-auth with a live offline queue (EARS 06.2, 06.3) ---');

{
  const offlineShiftView = createRouteInstance();
  offlineShiftView.isOfflineMode = true;
  offlineShiftView.shiftError = '';

  const offlineAllowed = await offlineShiftView.ensureOfflineQueueReadyForShift();

  assert(
    '17.1 Sin red la pausa o el cierre de turno se bloquean antes de tocar el servidor (EARS 06.2)',
    offlineAllowed === false && offlineShiftView.shiftError.includes('conexión en vivo')
  );
}

{
  const conflictedShiftView = createRouteInstance();
  conflictedShiftView.isOfflineMode = false;
  conflictedShiftView.shiftError = '';
  conflictedShiftView.offlineQueue = { pending: 1, syncing: 0, conflicts: 0, total: 1, photoCount: 0, photoBytes: 0 };

  let refreshedAfterSync = false;
  conflictedShiftView.refreshOfflineState = async () => {
    if (refreshedAfterSync) {
      conflictedShiftView.offlineQueue = { ...conflictedShiftView.offlineQueue, conflicts: 1 };
    }
  };
  conflictedShiftView.syncOfflineQueue = async () => {
    refreshedAfterSync = true;

    return { applied: 0, conflicts: 1, pending: 1, interrupted: null };
  };

  const conflictedAllowed = await conflictedShiftView.ensureOfflineQueueReadyForShift();

  assert(
    '17.2 Con conflictos vivos el turno no cambia y se exige el volcado en 1 toque (EARS 06.2)',
    conflictedAllowed === false
      && conflictedShiftView.shiftError.includes('volcar')
      && conflictedShiftView.showOfflineTray === true
  );
}

{
  const cleanShiftView = createRouteInstance();
  cleanShiftView.isOfflineMode = false;
  cleanShiftView.offlineQueue = { pending: 0, syncing: 0, conflicts: 0, total: 0, photoCount: 0, photoBytes: 0 };
  cleanShiftView.refreshOfflineState = async () => {};
  cleanShiftView.syncOfflineQueue = async () => ({ applied: 0, conflicts: 0, pending: 0, interrupted: null });

  const cleanAllowed = await cleanShiftView.ensureOfflineQueueReadyForShift();

  assert('17.3 Con la bandeja vacía el turno sí tramita el cambio', cleanAllowed === true);
}

{
  const reauthView = createRouteInstance();
  reauthView.offlineStorage = {
    async getSnapshot(technicianId) {
      return {
        technician_id: technicianId,
        technician_name: 'Jordi Técnico Ruta',
        technician_email: 'jordi.ruta@vendguard.internal'
      };
    }
  };

  await reauthView.handleReauthRequired({ technicianId: 2 });

  assert(
    '17.4 La caducidad de sesión conserva la cola y nombra al titular que debe volver a entrar (EARS 06.3)',
    reauthView.offlineReauthOwner?.technician_id === 2
      && reauthView.offlineReauthOwner?.technician_email === 'jordi.ruta@vendguard.internal'
      && reauthView.offlineNotice.includes('cola sigue intacta')
      && reauthView.showOfflineTray === true
  );

  reauthView.requestOfflineReauth();

  assert(
    '17.5 El formulario de acceso pide explícitamente la misma cuenta de la cola',
    reauthView.showOfflineTray === false
      && reauthView.loginError.includes('jordi.ruta@vendguard.internal')
  );
}

{
  const wrongOwnerView = createRouteInstance();
  wrongOwnerView.offlineReauthOwner = {
    technician_id: 2,
    technician_name: 'Jordi Técnico Ruta',
    technician_email: 'jordi.ruta@vendguard.internal'
  };
  wrongOwnerView.loginEmail = 'otro@vendguard.internal';
  wrongOwnerView.loginPassword = 'clave-ajena';
  wrongOwnerView.offlineQueue = { pending: 1, syncing: 0, conflicts: 0, total: 1, photoCount: 0, photoBytes: 0 };

  api.auth.internalLogin = async () => ({
    user: { id: 9, name: 'Otro Técnico', email: 'otro@vendguard.internal', role: 'TECHNICIAN' },
    token: 'token_otro'
  });
  clearSession();

  await wrongOwnerView.handleInternalLogin();

  assert(
    '17.6 Otra cuenta no puede asumir la cola: se nombra al titular y no se mezcla trabajo (EARS 06.3, Art. V.4)',
    wrongOwnerView.loginError.includes('jordi.ruta@vendguard.internal')
      && wrongOwnerView.offlineQueue.total === 1
      && store.state.token === null
  );
}

// ---------------------------------------------------------------------
// TEST GROUP 18: Online-only guards (M24: EARS 03.2.1)
// ---------------------------------------------------------------------
console.log('\n--- Group 18: Online-only guards (EARS 03.2.1) ---');

const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const originalInternalLogin = api.auth.internalLogin;
const originalPost = api.post;

function restoreNavigator() {
  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', originalNavigatorDescriptor);
  } else {
    delete globalThis.navigator;
  }
}

{
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: false }
  });

  const loginGuardView = createRouteInstance();
  loginGuardView.loginEmail = 'jordi.ruta@vendguard.internal';
  loginGuardView.loginPassword = 'clave-valida';
  loginGuardView.loginError = '';
  let loginCalls = 0;
  api.auth.internalLogin = async () => {
    loginCalls++;
    return { user: { id: 2, role: 'TECHNICIAN' }, token: 'token' };
  };

  await loginGuardView.handleInternalLogin();

  assert(
    '18.1 Sin red el acceso inicial no llama a la API y explica que hace falta conexión',
    loginCalls === 0 && loginGuardView.loginError.includes('conexión a la red')
  );

  restoreNavigator();
  api.auth.internalLogin = originalInternalLogin;
}

{
  const shiftGuardView = createRouteInstance();
  shiftGuardView.isOfflineMode = true;
  let postCalls = 0;
  api.post = async () => {
    postCalls++;
    return { status: 'ON_SHIFT' };
  };

  await shiftGuardView.startShift();
  const startBlocked = postCalls === 0 && shiftGuardView.shiftError.includes('conexión en vivo');

  await shiftGuardView.resumeMealShift();
  const resumeBlocked = postCalls === 0 && shiftGuardView.shiftError.includes('conexión en vivo');

  shiftGuardView.handoverError = '';
  shiftGuardView.isOfflineMode = true;
  await shiftGuardView.submitShiftHandover();
  const handoverBlocked = postCalls === 0 && shiftGuardView.handoverError.includes('conexión en vivo');

  assert(
    '18.2 Iniciar turno sin red se bloquea antes de tocar la API',
    startBlocked
  );
  assert(
    '18.3 Reanudar turno sin red se bloquea antes de tocar la API',
    resumeBlocked
  );
  assert(
    '18.4 Cerrar turno y relevo sin red se bloquea antes de tocar la API',
    handoverBlocked
  );

  api.post = originalPost;
}

{
  const opportunisticGuardView = createRouteInstance();
  opportunisticGuardView.isOfflineMode = true;
  opportunisticGuardView.showOpportunisticModal = false;
  opportunisticGuardView.errorMessage = '';

  opportunisticGuardView.openOpportunisticModal({ location_id: 1 });

  assert(
    '18.5 Registrar una avería oportunista sin red no abre el modal y avisa de la conexión',
    opportunisticGuardView.showOpportunisticModal === false
      && opportunisticGuardView.errorMessage.includes('conexión en vivo')
  );
}

// ---------------------------------------------------------------------
// TEST GROUP 19: Offline resolution enables the deferred A4 service sheet (EARS 03.2.2)
// ---------------------------------------------------------------------
console.log('\n--- Group 19: Deferred A4 service sheet after offline sync (EARS 03.2.2) ---');

{
  // El grupo 17.6 cierra la sesión para probar que otra cuenta no asume la cola;
  // el albarán diferido necesita un técnico autenticado con su copia local.
  setInternalSession(
    { id: 2, name: 'Jordi Técnico Ruta', email: 'jordi.ruta@vendguard.internal', role: 'TECHNICIAN' },
    'fake_tech_token_123'
  );

  const sheetView = createRouteInstance();
  sheetView.serviceSheetIncidentId = null;
  sheetView.isOfflineMode = false;
  sheetView.offlineQueue = { pending: 1, syncing: 0, conflicts: 0, total: 1, photoCount: 0, photoBytes: 0 };
  sheetView.offlineQueueItems = [
    { operation_type: 'RESOLVE_INCIDENT', stop_type: 'INCIDENT', stop_id: 105 }
  ];
  sheetView.refreshOfflineState = async () => {};
  sheetView.offlineManager = {
    processOutboxQueue: async () => ({ applied: 1, conflicts: 0, pending: 0, interrupted: null })
  };

  await sheetView.syncOfflineQueue({ silent: true });

  assert(
    '19.1 Al confirmarse la resolución en cola se habilita el Albarán A4 de esa avería',
    sheetView.serviceSheetIncidentId === 105,
    String(sheetView.serviceSheetIncidentId)
  );
  assert(
    '19.2 El aviso diferido y el binding del albarán siguen presentes en la plantilla',
    TechnicianRouteView.template.includes('data-testid="offline-service-sheet-pending"')
      && TechnicianRouteView.template.includes('Albarán oficial A4 disponible al sincronizar con el servidor')
      && TechnicianRouteView.template.includes(':incident-id="serviceSheetIncidentId"')
  );
}

// ---------------------------------------------------------------------
// TEST GROUP 20: Offline stop badge (M24: EARS 03.3.2)
// ---------------------------------------------------------------------
console.log('\n--- Group 20: Offline stop badge (EARS 03.3.2) ---');

{
  const badgeView = createRouteInstance();
  const badgeIncident = { id: 101 };

  badgeView.offlineQueueItems = [
    { stop_type: 'INCIDENT', stop_id: 101, status: 'PENDING' }
  ];
  const pendingLabel = badgeView.offlineStopBadgeLabel(badgeIncident);

  badgeView.offlineQueueItems = [
    { stop_type: 'INCIDENT', stop_id: 101, status: 'CONFLICT' }
  ];
  const conflictLabel = badgeView.offlineStopBadgeLabel(badgeIncident);

  badgeView.offlineQueueItems = [];
  const emptyLabel = badgeView.offlineStopBadgeLabel(badgeIncident);

  assert('20.1 Una parada con trabajo pendiente muestra «Pendiente de sincronizar»', pendingLabel === 'Pendiente de sincronizar');
  assert('20.2 Una parada con conflicto muestra «Conflicto sin volcar»', conflictLabel === 'Conflicto sin volcar');
  assert('20.3 Una parada sin trabajo local no muestra insignia', emptyLabel === '');
  assert(
    '20.4 La plantilla pinta la insignia solo cuando hay estado local',
    TechnicianRouteView.template.includes('data-testid="offline-stop-badge"')
      && TechnicianRouteView.template.includes('v-if="offlineStopBadgeLabel(incident)"')
      && TechnicianRouteView.template.includes('{{ offlineStopBadgeLabel(incident) }}')
  );
}

// ---------------------------------------------------------------------
// TEST GROUP 21: Automatic queue sync on reconnection (M24: EARS 04.1)
// ---------------------------------------------------------------------
console.log('\n--- Group 21: Automatic queue sync on reconnection (EARS 04.1) ---');

{
  const connectivityView = createRouteInstance();
  connectivityView.isOfflineMode = false;
  connectivityView.offlineQueue = { pending: 1, syncing: 0, conflicts: 0, total: 1, photoCount: 0, photoBytes: 0 };
  connectivityView.refreshOfflineState = async () => {};

  let syncCalls = 0;
  let loadCalls = 0;
  let lastSyncOptions = null;
  connectivityView.syncOfflineQueue = async (options) => {
    syncCalls++;
    lastSyncOptions = options;

    return { applied: 0, conflicts: 0, pending: 1, interrupted: null };
  };
  connectivityView.loadRoute = async () => {
    loadCalls++;
  };
  // El contraste del turno al reconectar tiene su propio grupo (22.3); aquí solo
  // se certifica el disparo de la cola y la recarga de ruta.
  connectivityView.loadShiftStatus = async () => {};

  await connectivityView.handleConnectivityChange(true);
  const onlineTriggered = syncCalls === 1
    && lastSyncOptions?.silent === true
    && loadCalls === 1;

  await connectivityView.handleConnectivityChange(false);
  const offlineDidNotSync = syncCalls === 1;

  assert(
    '21.1 Al recuperar la conexión la cola se sincroniza automáticamente y luego se recarga la ruta',
    onlineTriggered
  );
  assert(
    '21.2 Perder la conexión no dispara una sincronización ni una recarga de ruta',
    offlineDidNotSync && loadCalls === 1
  );
  assert(
    '21.3 El botón «Sincronizar ahora» invoca la misma cola en modo visible',
    TechnicianRouteView.template.includes('@sync-now="syncOfflineQueue({ silent: false })"')
  );
}

// ---------------------------------------------------------------------
// TEST GROUP 22: Active shift restored from the local copy (M24: EARS 03.1)
// ---------------------------------------------------------------------
console.log('\n--- Group 22: Offline shift restoration (EARS 03.1) ---');

const originalGetForShiftTests = api.get;

function shiftBootstrap(technicianId, syncedAt) {
  return {
    technician_id: technicianId,
    technician_name: 'Jordi Técnico Ruta',
    technician_email: 'jordi.ruta@vendguard.internal',
    synced_at: syncedAt,
    route: { stops: [], enabled_locations: [], pending_critical_stops_other_locations: [] },
    preventive_orders: [],
    preventive_checklists_by_order: {},
    spare_parts_catalog_by_machine: {},
    van_stock: { items: [] }
  };
}

{
  const storage = new OfflineStorage({ indexedDB: null });
  await storage.saveSnapshot(shiftBootstrap(2, new Date().toISOString()));
  await storage.saveShiftStatus(2, 'ON_SHIFT');

  const restoredView = createRouteInstance();
  restoredView.offlineStorage = storage;
  restoredView.isOfflineMode = true;
  restoredView.shiftStatus = 'OFF_SHIFT';

  const restored = await restoredView.restoreOfflineShiftStatus();

  assert(
    '22.1 Al recargar sin red el turno activo se restaura desde la copia local',
    restored === true && restoredView.shiftStatus === 'ON_SHIFT'
  );

  let queuedIncidentId = null;
  restoredView.queueStartOffline = async (incident) => {
    queuedIncidentId = incident.id;
    incident.status = 'IN_PROGRESS';
  };
  restoredView.errorMessage = '';
  const assigned = restoredView.incidents.find((incident) => incident.status === 'ASSIGNED');

  await restoredView.startIntervention(assigned);

  assert(
    '22.2 Con el turno restaurado la intervención se encola sin red y sin bloqueo de turno',
    queuedIncidentId === assigned.id && !restoredView.errorMessage.includes('Debes iniciar tu turno')
  );
}

{
  const storage = new OfflineStorage({ indexedDB: null });
  await storage.saveSnapshot(shiftBootstrap(2, new Date().toISOString()));

  const persistView = createRouteInstance();
  persistView.offlineStorage = storage;
  persistView.shiftStatus = 'OFF_SHIFT';
  api.get = async (url) => {
    if (url !== '/technician/shift/status') {
      throw new Error(`URL inesperada: ${url}`);
    }

    return { status: 'ON_SHIFT' };
  };

  await persistView.loadShiftStatus();
  api.get = originalGetForShiftTests;

  const persisted = await storage.getSnapshot(2);
  assert(
    '22.3 La carga online del turno lo deja anotado para la próxima recarga sin red',
    persistView.shiftStatus === 'ON_SHIFT' && persisted?.offline_shift?.status === 'ON_SHIFT'
  );
}

{
  const storage = new OfflineStorage({ indexedDB: null });
  await storage.saveSnapshot(shiftBootstrap(2, new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString()));
  await storage.saveShiftStatus(2, 'ON_SHIFT', Date.now() - 13 * 60 * 60 * 1000);

  const expiredView = createRouteInstance();
  expiredView.offlineStorage = storage;
  expiredView.shiftStatus = 'OFF_SHIFT';

  const restored = await expiredView.restoreOfflineShiftStatus();

  assert(
    '22.4 Una copia caducada no reabre el turno: se conserva el fallo seguro',
    restored === false && expiredView.shiftStatus === 'OFF_SHIFT'
  );
}

{
  const storage = new OfflineStorage({ indexedDB: null });
  await storage.saveSnapshot(shiftBootstrap(2, new Date().toISOString()));
  await storage.saveShiftStatus(2, 'ON_SHIFT');

  const raceView = createRouteInstance();
  raceView.offlineStorage = storage;
  raceView.isOfflineMode = true;
  raceView.shiftStatus = 'OFF_SHIFT';
  let queued = false;
  raceView.queueStartOffline = async (incident) => {
    queued = true;
    incident.status = 'IN_PROGRESS';
  };
  const assigned = raceView.incidents.find((incident) => incident.status === 'ASSIGNED');

  await raceView.startIntervention(assigned);

  assert(
    '22.5 La primera pulsación tras una recarga sin turno cargado también restaura y encola (EARS 03.1)',
    queued === true && raceView.shiftStatus === 'ON_SHIFT'
  );
}

{
  const storage = new OfflineStorage({ indexedDB: null });
  await storage.saveSnapshot(shiftBootstrap(2, new Date().toISOString()));

  const otherAccountView = createRouteInstance();
  otherAccountView.offlineStorage = storage;
  otherAccountView.offlineSnapshot = {
    ...shiftBootstrap(3, new Date().toISOString()),
    offline_shift: { status: 'ON_SHIFT', recorded_at: new Date().toISOString() }
  };
  otherAccountView.shiftStatus = 'OFF_SHIFT';

  const restored = await otherAccountView.restoreOfflineShiftStatus();

  assert(
    '22.6 La copia en memoria de otra cuenta no puede prestar su turno (Art. V.4)',
    restored === false && otherAccountView.shiftStatus === 'OFF_SHIFT'
  );
}

{
  const storage = new OfflineStorage({ indexedDB: null });
  await storage.saveSnapshot(shiftBootstrap(2, new Date().toISOString()));
  await storage.saveShiftStatus(2, 'ON_SHIFT');

  const fallbackView = createRouteInstance();
  fallbackView.offlineStorage = storage;
  fallbackView.shiftStatus = 'OFF_SHIFT';
  fallbackView.offlineNotice = '';
  api.get = async () => {
    throw Object.assign(new Error('Sin respuesta del servidor.'), { status: 0, code: 'NETWORK_ERROR' });
  };
  const originalConsoleError = console.error;
  console.error = () => {};

  await fallbackView.loadShiftStatus();

  console.error = originalConsoleError;
  api.get = originalGetForShiftTests;

  assert(
    '22.7 Si la consulta de turno falla, la vista cae en la copia local en vez de «Fuera de turno»',
    fallbackView.shiftStatus === 'ON_SHIFT' && fallbackView.offlineNotice.includes('copia local')
  );
}

{
  const loginView = createRouteInstance();
  let shiftLoads = 0;
  loginView.loadRoute = async () => {};
  loginView.loadShiftStatus = async () => { shiftLoads++; };
  loginView.loginEmail = 'jordi.ruta@vendguard.internal';
  loginView.loginPassword = 'Password123!';
  const originalLogin = api.auth.internalLogin;
  api.auth.internalLogin = async () => ({
    user: {
      id: 2,
      name: 'Jordi Técnico Ruta',
      email: 'jordi.ruta@vendguard.internal',
      role: 'TECHNICIAN'
    },
    token: 'token_login_shift'
  });

  await loginView.handleInternalLogin();
  api.auth.internalLogin = originalLogin;

  assert(
    '22.8 El acceso nuevo hidrata el turno antes de que pueda caer la cobertura (EARS 03.1)',
    shiftLoads === 1 && store.state.user?.role === 'TECHNICIAN'
  );
}

// ---------------------------------------------------------------------
// TEST GROUP 23: M47 T-M47-03 — shell móvil, En curso ahora, sheets, Q2/QA-13/QA-14
// ---------------------------------------------------------------------
console.log('\n--- Group 23: M47 shell móvil, En curso ahora, sheets y guardas ---');

{
  const routeViewSource = readFileSync(new URL('../../public/assets/js/views/TechnicianRouteView.js', import.meta.url), 'utf8');
  const routeTemplate = TechnicianRouteView.template;

  assert('23.1 La vista no contiene literales hex ni emojis ejecutables',
    !/#[0-9a-fA-F]{3,8}\b/.test(routeViewSource)
      && !/[\p{Extended_Pictographic}★✕✓✗✘]/u.test(routeViewSource));

  assert('23.2 La cabecera compacta conserva identidad, turno, red y Actualizar',
    routeTemplate.includes('class="vg-tech-route-header"')
      && routeTemplate.includes('data-testid="technician-route-name"')
      && routeTemplate.includes('data-testid="technician-route-status"')
      && routeTemplate.includes('data-testid="btn-shift-pill"')
      && routeTemplate.includes('data-testid="btn-open-offline-tray"')
      && routeTemplate.includes('aria-label="Actualizar ruta"')
      && routeTemplate.includes('<VgIcon'));

  assert('23.3 Los enlaces y accesos de consulta viven en Más sin perder sus testid',
    routeTemplate.includes("v-if=\"resolvedActiveSection === 'more'\"")
      && routeTemplate.includes('data-testid="btn-quick-guide"')
      && routeTemplate.includes('data-testid="btn-sanitary-quarantines"')
      && routeTemplate.includes('data-testid="btn-spoilage-acts-lookup"')
      && routeTemplate.includes('data-testid="tech-tab-metrics"')
      && routeTemplate.includes('data-testid="btn-open-my-hours"')
      && routeTemplate.includes('<TechnicianMetricsView'));

  const vanVm = createRouteInstance({
    offlineSnapshot: { van_stock: { active_dispatched_order: { id: 77, order_code: 'CARGA-77' } } }
  });
  assert('23.4 El badge de Furgoneta arranca del snapshot local y suma entregas de taller',
    TechnicianRouteView.computed.vanBadgeCount.call(vanVm) === 1
      && routeTemplate.includes('@summary-updated="handleVanSummaryUpdated"')
      && routeTemplate.includes('data-testid="tech-van-stock-section"'));
  vanVm.handleVanSummaryUpdated({
    active_dispatched_order: { id: 77, order_code: 'CARGA-77' },
    pending_workshop_deliveries_count: 2
  });
  assert('23.4b @summary-updated actualiza el badge con las entregas pendientes',
    TechnicianRouteView.computed.vanBadgeCount.call(vanVm) === 3);

  const layoutVm = Object.assign(
    {},
    TechnicianRouteView.data(),
    TechnicianRouteView.methods,
    {
      filterStatus: 'ALL',
      incidents: [
        { id: 601, ticket_code: 'INC-M47-601', urgency: 'MEDIUM', status: 'ASSIGNED', machine: { id: 11, code: 'M1', model: 'A', floor_wing: 'P1', machine_type: 'DRINK' }, location: { id: 11, name: 'Sede 1', address: 'Calle 1' }, description: 'Avería media' },
        { id: 602, ticket_code: 'INC-M47-602', urgency: 'HIGH', status: 'IN_PROGRESS', machine: { id: 12, code: 'M2', model: 'B', floor_wing: 'P1', machine_type: 'DRINK' }, location: { id: 12, name: 'Sede 2', address: 'Calle 2' }, description: 'Avería en curso', started_at: '2026-12-18T08:00:00Z' },
        { id: 603, ticket_code: 'INC-M47-603', urgency: 'CRITICAL', status: 'ASSIGNED', machine: { id: 13, code: 'M3', model: 'C', floor_wing: 'P1', machine_type: 'PERISHABLE_FOOD' }, location: { id: 13, name: 'Sede 3', address: 'Calle 3' }, description: 'Avería crítica', category: 'TEMPERATURE_COLD' },
        { id: 604, ticket_code: 'INC-M47-604', urgency: 'LOW', status: 'PENDING_PARTS', machine: { id: 14, code: 'M4', model: 'D', floor_wing: 'P1', machine_type: 'DRINK' }, location: { id: 14, name: 'Sede 4', address: 'Calle 4' }, description: 'Avería con repuesto' }
      ]
    }
  );
  for (const name of ['filteredIncidents', 'activeInProgressIncidents', 'remainingFilteredIncidents', 'pendingCriticalRouteStops', 'pendingCriticalSummary', 'presentedRouteIncidents']) {
    Object.defineProperty(layoutVm, name, {
      configurable: true,
      get: () => TechnicianRouteView.computed[name].call(layoutVm)
    });
  }
  assert('23.5 «En curso ahora» separa las paradas IN_PROGRESS y conserva el resto',
    layoutVm.activeInProgressIncidents.length === 1
      && layoutVm.activeInProgressIncidents[0].id === 602
      && layoutVm.remainingFilteredIncidents.length === 3
      && layoutVm.remainingFilteredIncidents.every((incident) => incident.status !== 'IN_PROGRESS')
      && layoutVm.presentedRouteIncidents[0].id === 602);

  assert('23.6 El banner crítico detecta la parada CRITICAL/perecadera pendiente y es accesible',
    layoutVm.pendingCriticalRouteStops.length === 1
      && layoutVm.pendingCriticalRouteStops[0].id === 603
      && routeTemplate.includes('data-testid="tech-active-stops-section"')
      && routeTemplate.includes('data-testid="tech-pending-critical-banner"')
      && routeTemplate.includes('scrollToPendingCriticalStop()')
      && typeof TechnicianRouteView.methods.scrollToPendingCriticalStop === 'function');

  let scrolledTo = null;
  globalThis.document = globalThis.document || {};
  globalThis.document.getElementById = (id) => ({
    scrollIntoView: (options) => { scrolledTo = { id, options }; }
  });
  layoutVm.scrollToPendingCriticalStop();
  assert('23.6b El salto de un toque desplaza a la primera parada crítica pendiente',
    scrolledTo !== null && scrolledTo.id === 'technician-stop-603');

  layoutVm.pendingCriticalStops = [
    { incident_id: 603, ticket_code: 'INC-M47-603', urgency: 'CRITICAL', machine_type: 'PERISHABLE_FOOD', location_id: 13 },
    { incident_id: 699, ticket_code: 'INC-M47-699', urgency: 'CRITICAL', machine_type: 'PERISHABLE_FOOD', location_id: 99 }
  ];
  assert('23.6c H-50-QA-05: el resumen «en otra sede» excluye la parada crítica que ya está en la ruta',
    layoutVm.pendingCriticalSummary.count === 1
      && layoutVm.pendingCriticalSummary.perishable_count === 1
      && layoutVm.pendingCriticalRouteStops.length === 1
      && layoutVm.pendingCriticalRouteStops[0].id === 603);
  layoutVm.pendingCriticalStops = [layoutVm.pendingCriticalStops[0]];
  assert('23.6d H-50-QA-05: si la única pendiente crítica ya está en la ruta, el banner ámbar no se muestra',
    layoutVm.pendingCriticalSummary.count === 0
      && routeTemplate.includes('v-if="pendingCriticalSummary.count > 0"')
      && routeTemplate.includes('data-testid="tech-cold-chain-route-warning"')
      && routeTemplate.includes('data-testid="tech-pending-critical-banner"'));

  const refreshVm = createRouteInstance();
  const originalGetMyRoute = api.technician.getMyRoute;
  api.technician.getMyRoute = async () => {
    throw new ApiError(500, 'INTERNAL_ERROR', 'Fallo del servidor al refrescar la ruta.');
  };
  await refreshVm.loadRoute();
  api.technician.getMyRoute = originalGetMyRoute;
  assert('23.7 Q2 refresco no destructivo: el error de servidor conserva la ruta y ofrece Reintentar',
    refreshVm.incidents.length === 3
      && refreshVm.errorMessage.includes('Fallo del servidor')
      && refreshVm.isLoading === false
      && routeTemplate.includes('v-if="isLoading && incidents.length === 0"')
      && routeTemplate.includes('data-testid="btn-retry-route"')
      && routeTemplate.includes('Reintentar'));

  const deepVm = createRouteInstance({
    initialTicketCode: 'INC-2026-0102',
    activeSection: 'preventive',
    filterStatus: 'ASSIGNED',
    deepLinkHandled: false,
    deepLinkNotice: '',
    highlightedIncidentId: null,
    $nextTick: (fn) => fn()
  });
  await deepVm.applyDeepLink();
  assert('23.8 QA-13 el deep link fuerza Ruta y limpia el filtro que ocultaba el ticket',
    deepVm.activeSection === 'route' && deepVm.filterStatus === 'ALL' && deepVm.highlightedIncidentId === 102);

  const sheetVm = { activeStopSheet: null, sheetIncident: null };
  TechnicianRouteView.methods.openStopMoreSheet.call(sheetVm, { id: 601 });
  const moreOpen = sheetVm.activeStopSheet === 'more';
  TechnicianRouteView.methods.openStopPauseSheet.call(sheetVm, { id: 601 });
  const pauseOpen = sheetVm.activeStopSheet === 'pause' && sheetVm.sheetIncident?.id === 601;
  TechnicianRouteView.methods.closeStopSheet.call(sheetVm);
  assert('23.9 QA-14 los sheets de parada son excluyentes y declaran sus acciones',
    moreOpen && pauseOpen && sheetVm.activeStopSheet === null
      && routeTemplate.includes('data-testid="tech-stop-more-sheet"')
      && routeTemplate.includes('data-testid="tech-pause-choice-sheet"')
      && routeTemplate.includes('data-testid="tech-shift-sheet"')
      && routeTemplate.includes('data-testid="btn-stop-more"')
      && routeTemplate.includes('data-testid="btn-stop-pause-menu"')
      && routeTemplate.includes('data-testid="btn-pause-parts"')
      && routeTemplate.includes("activeStopSheet === 'more'")
      && routeTemplate.includes("activeStopSheet === 'pause'"));

  assert('23.10 Las puertas sanitarias Art. II siguen siempre en la tarjeta, fuera de Más',
    routeTemplate.includes('data-testid="btn-spoilage-lift"')
      && routeTemplate.includes('data-testid="btn-technician-batch-recall"')
      && routeTemplate.indexOf('data-testid="btn-spoilage-lift"') > routeTemplate.indexOf('data-testid="btn-stop-more"')
      && routeTemplate.indexOf('data-testid="btn-spoilage-lift"') < routeTemplate.indexOf('data-testid="tech-stop-more-sheet"'));

  const emptyDraft = TechnicianRouteView.data();
  const dirtyDraft = { ...emptyDraft, resolveDiagnosis: 'Diagnóstico en redacción' };
  assert('23.11 El borrador sucio bloquea backdrop y Escape en las hojas de formulario',
    TechnicianRouteView.computed.resolveDraftIsDirty.call(emptyDraft) === false
      && TechnicianRouteView.computed.resolveDraftIsDirty.call(dirtyDraft) === true
      && routeTemplate.includes(':mobile-sheet="true"')
      && routeTemplate.includes(':close-on-backdrop="!resolveDraftIsDirty"')
      && routeTemplate.includes(':close-on-escape="!resolveDraftIsDirty"')
      && routeTemplate.includes(':close-on-backdrop="!offlinePauseDraftIsDirty"')
      && routeTemplate.includes(':close-on-escape="!offlineCommentDraftIsDirty"'));

  assert('23.12 La tarjeta podada conserva GPS, Llamar, Chat y Más en barra rápida',
    routeTemplate.includes('vg-route-card__quick-bar')
      && routeTemplate.includes('data-testid="btn-navigate-stop"')
      && routeTemplate.includes('data-testid="btn-stop-comments"')
      && routeTemplate.includes("'tel:' + incident.location.contact_phone")
      && routeTemplate.includes('Navegar con GPS'));

  const modalBlockForTitle = (title) => {
    const titleAt = routeTemplate.indexOf(`title="${title}"`);
    if (titleAt < 0) return '';
    const start = routeTemplate.lastIndexOf('<ModalDialog', titleAt);
    const end = routeTemplate.indexOf('</ModalDialog>', titleAt);
    return start >= 0 && end > titleAt
      ? routeTemplate.slice(start, end + '</ModalDialog>'.length)
      : '';
  };
  const dexSheetBlock = modalBlockForTitle('Auditoría EVA-DTS');
  const handoverSheetBlock = modalBlockForTitle('Fin de Jornada y Relevo de Ruta');
  const modalDraftBase = TechnicianRouteView.data();
  const handoverDirtySamples = [
    { handoverMode: 'TRANSFER' },
    { selectedHandoverTicketIds: [10] },
    { targetHandoverTechId: '2' },
    { handoverNotes: 'Nota de traspaso pendiente' }
  ];

  assert('23.13 .dex y Relevo detectan borrador sucio con archivo, modo o selección',
    typeof TechnicianRouteView.computed.dexDraftIsDirty === 'function'
      && typeof TechnicianRouteView.computed.handoverDraftIsDirty === 'function'
      && TechnicianRouteView.computed.dexDraftIsDirty.call(modalDraftBase) === false
      && TechnicianRouteView.computed.dexDraftIsDirty.call({
        ...modalDraftBase,
        dexFile: { name: 'tecnico.dex' },
        dexFileName: 'tecnico.dex'
      }) === true
      && TechnicianRouteView.computed.dexDraftIsDirty.call({
        ...modalDraftBase,
        dexPreview: { ok: true }
      }) === true
      && TechnicianRouteView.computed.handoverDraftIsDirty.call(modalDraftBase) === false
      && handoverDirtySamples.every((sample) => (
        TechnicianRouteView.computed.handoverDraftIsDirty.call({ ...modalDraftBase, ...sample }) === true
      )));

  assert('23.14 .dex y Relevo usan ModalDialog móvil y bloquean backdrop/Escape con borrador sucio',
    dexSheetBlock !== ''
      && handoverSheetBlock !== ''
      && dexSheetBlock.includes(':mobile-sheet="true"')
      && dexSheetBlock.includes(':close-on-backdrop="!dexDraftIsDirty"')
      && dexSheetBlock.includes(':close-on-escape="!dexDraftIsDirty"')
      && dexSheetBlock.includes(':show-close-button="!dexDraftIsDirty"')
      && handoverSheetBlock.includes(':mobile-sheet="true"')
      && handoverSheetBlock.includes(':close-on-backdrop="!handoverDraftIsDirty"')
      && handoverSheetBlock.includes(':close-on-escape="!handoverDraftIsDirty"')
      && handoverSheetBlock.includes(':show-close-button="!handoverDraftIsDirty"')
      && !dexSheetBlock.includes('max-height: 92vh')
      && !dexSheetBlock.includes('@click.self="closeDexModal"')
      && dexSheetBlock.includes('data-testid="technician-dex-modal"'));

  assert('23.15 Las hojas .dex y Relevo llevan CTA en el pie e inputs de 16 px',
    dexSheetBlock.includes('<template #footer>')
      && dexSheetBlock.indexOf('data-testid="btn-close-dex"') > dexSheetBlock.indexOf('<template #footer>')
      && dexSheetBlock.indexOf('data-testid="btn-import-dex"') > dexSheetBlock.indexOf('<template #footer>')
      && /id="technician-dex-file-input"[\s\S]{0,260}font-size:\s*16px/.test(dexSheetBlock)
      && handoverSheetBlock.includes('<template #footer>')
      && /id="handover-target-tech"[\s\S]{0,260}font-size:\s*16px/.test(handoverSheetBlock)
      && /id="handover-notes"[\s\S]{0,220}font-size:\s*16px/.test(handoverSheetBlock)
      && !handoverSheetBlock.includes('height: 38px; font-size: 13px'));

  let metricsScrollOptions = null;
  const metricsVm = createRouteInstance();
  metricsVm.$refs = { metricsPanel: { scrollIntoView: (options) => { metricsScrollOptions = options; } } };
  metricsVm.$nextTick = (callback) => callback();
  metricsVm.showMetricsInMore = false;
  metricsVm.toggleMetricsInMore();
  const metricsToggledAndScrolled = metricsVm.showMetricsInMore === true && metricsScrollOptions && metricsScrollOptions.block === 'start';
  metricsVm.toggleMetricsInMore();
  assert('23.16 «Mis Métricas» despliega el panel y lo trae a la vista (H-47-UI-10)',
    metricsToggledAndScrolled
      && metricsVm.showMetricsInMore === false
      && routeTemplate.includes('ref="metricsPanel"')
      && routeTemplate.includes('@click="toggleMetricsInMore"')
      && stylesSource.includes('scroll-margin-top: 84px'));

  assert('23.17 El login y la cabecera de ruta usan <h1> semántico sin cambio visual (M50, RF-02.4)',
    /<h1 style="font-family: var\(--font-display\); font-size: 20px; font-weight: 700; color: var\(--color-ink\); margin: 0;">\s*Mi Ruta Técnica\s*<\/h1>/.test(routeTemplate)
      && /<h1 style="display: flex; align-items: baseline; gap: 6px; min-width: 0; margin: 0; font-weight: 700; font-size: 14px; color: var\(--color-slate\); line-height: 1.2;">/.test(routeTemplate)
      && routeTemplate.includes('data-testid="technician-route-name"')
      && routeTemplate.includes('data-testid="technician-route-status"'));

  const guideAccordionSource = readFileSync(
    new URL('../../public/assets/js/components/TroubleshootingGuideAccordion.js', import.meta.url),
    'utf8'
  );
  assert('23.18 H-50-QA-04: el técnico usa h1 → h2 (máquina) → h3 (guía) → h4 (secciones) sin saltos',
    /<h2 style="font-family: var\(--font-display\); font-size: 16px; font-weight: 700; color: var\(--color-slate\); margin: 0 0 6px 0;">\s*Sin averías con este filtro\s*<\/h2>/.test(routeTemplate)
      && /<h2 style="font-family: var\(--font-display\); font-size: 16px; font-weight: 700; color: var\(--color-slate\); margin: 0 0 6px 0;">\s*¡Ruta al día!\s*<\/h2>/.test(routeTemplate)
      && guideAccordionSource.includes('<h2 class="vg-guide-accordion__title">')
      && guideAccordionSource.includes('<h3 class="vg-guide-accordion__guide-title">')
      && guideAccordionSource.includes('<h4>Códigos de display</h4>')
      && guideAccordionSource.includes('<h4>Repuestos recomendados</h4>')
      && guideAccordionSource.includes('<h4>Causa raíz sugerida</h4>')
      && !guideAccordionSource.includes('<h3 class="vg-guide-accordion__title">')
      && !guideAccordionSource.includes('<h4 class="vg-guide-accordion__guide-title">')
      && !guideAccordionSource.includes('<h5>')
      && stylesSource.includes('.vg-guide-accordion__codes h4,')
      && stylesSource.includes('.vg-guide-accordion__parts h4,')
      && stylesSource.includes('.vg-guide-accordion__cause h4 {'));
}

// ---------------------------------------------------------------------
// SUMMARY
// ---------------------------------------------------------------------
console.log('\n======================================================================');
console.log(` Total Assertions: ${assertions} | Passed: ${assertions - failures} | Failed: ${failures}`);

if (failures === 0) {
  console.log(' RESULT: 100% IN GREEN. CONDITION T-38 FULFILLED SUCCESSFULLY.');
  console.log('======================================================================\n');
  process.exit(0);
} else {
  console.log(' RESULT: FAILURES DETECTED IN TEST SUITE.');
  console.log('======================================================================\n');
  process.exit(1);
}
