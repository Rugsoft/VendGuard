/**
 * VendGuard - CoordinatorDashboardView Test Suite (T-37)
 * 
 * Verifies:
 * 1. Global table of incidents with combined filtering (status, urgency, search, SLA).
 * 2. 24/7 SLA monitoring: detects SLA breaches (> 60m for CRITICAL unassigned) (RF-11).
 * 3. 60-second polling mechanism updates without manual reload.
 * 4. Assign modal enforces mandatory reason on urgency overrides (RF-05 / EARS 5.3).
 * 5. Cancel modal enforces mandatory reason for logical soft delete (RF-06 / EARS 6.1).
 * 6. Per-row "Ver detalle" trigger with inspection icon, kept independent from the
 *    preexisting assign/cancel quick actions (RF-01 / T-IDM-14).
 * 7. Reactive mount of the integral incident detail modal over that trigger, refreshing
 *    the corresponding triage row in place on incident-updated (RF-01/RF-07/RF-08, T-IDM-15).
 * 8. Per-row quick action gating by incident status (EARS 5.5 / EARS 6.4) plus the
 *    stale-state defense that re-syncs the affected row after a backend rejection
 *    (EARS 5.6 / EARS 6.5).
 * 9. State-aware copy of the consolidated site batch: a mixed batch is titled, counted,
 *    chipped and confirmed as a reassignment/consolidation while a batch without owners
 *    keeps the plain assignment wording (RF-MAP-09, T-MAP-23).
 */

// Mock localStorage for headless Node environment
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

import fs from 'node:fs';
import { api } from '../../public/assets/js/api.js';
import { store, clearSession, setInternalSession } from '../../public/assets/js/store.js';
import { CoordinatorDashboardView } from '../../public/assets/js/views/CoordinatorDashboardView.js';

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.error(`  [FAIL] ${description}`);
    if (details) {
      console.error(`         Reason: ${details}`);
    }
    failures++;
  }
}

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - CoordinatorDashboardView (T-37, T-IDM-14, T-IDM-15)');
console.log('======================================================================\n');

// Mock incident fixtures
const mockIncidents = [
  {
    id: 1,
    ticket_code: 'INC-2026-0001',
    machine_id: 1,
    location_id: 1,
    machine_code: 'VEND-0101',
    machine_model: 'Sanden Vendo G-Drink',
    machine_type: 'PERISHABLE_FOOD',
    location_site_code: 'SEDE-BCN-01',
    location_name: 'Hospital del Mar',
    floor_wing: 'Planta Baja',
    category: 'TEMPERATURE_COLD',
    description: 'Pérdida de frío en cuba de sándwiches',
    urgency: 'CRITICAL',
    status: 'REGISTRADA',
    assigned_technician_id: null,
    waiting_minutes: 75,
    sla_breached: true
  },
  {
    id: 2,
    ticket_code: 'INC-2026-0002',
    machine_id: 2,
    location_id: 1,
    machine_code: 'VEND-0102',
    machine_model: 'Necta Canto',
    machine_type: 'HOT_DRINKS',
    location_site_code: 'SEDE-BCN-01',
    location_name: 'Hospital del Mar',
    floor_wing: 'Planta 1',
    category: 'PAYMENT_SYSTEM',
    description: 'Fallo en billetero',
    urgency: 'HIGH',
    status: 'REGISTRADA',
    assigned_technician_id: null,
    waiting_minutes: 20,
    sla_breached: false
  },
  {
    id: 3,
    ticket_code: 'INC-2026-0003',
    machine_id: 3,
    location_id: 3,
    machine_code: 'VEND-0103',
    machine_model: 'Fas Fast',
    machine_type: 'SNACKS',
    location_site_code: 'SEDE-MAD-01',
    location_name: 'Campus Central',
    floor_wing: 'Cafetería',
    category: 'PRODUCT_JAM',
    description: 'Atasco en espiral 12',
    urgency: 'MEDIUM',
    status: 'ASIGNADA',
    assigned_technician_id: 2,
    technician_name: 'Jordi Técnico Ruta BCN',
    waiting_minutes: 40,
    sla_breached: false
  }
];

// Helper to create reactive/computed view instance
function createDashboardInstance(initialData = {}) {
  let emits = [];
  const instance = {
    loginEmail: '',
    loginPassword: '',
    loginError: '',
    isLoggingIn: false,
    incidents: [...mockIncidents],
    isLoading: false,
    incidentsError: '',
    pollingTimer: null,
    lastUpdated: null,
    filterStatus: '',
    filterUrgency: '',
    filterSearch: '',
    filterSlaOnly: false,
    technicians: [{ id: 2, name: 'Jordi Técnico' }],
    showAssignModal: false,
    selectedIncident: null,
    assignTechnicianId: 2,
    assignUrgencyOverride: '',
    assignUrgencyReason: '',
    isAssigning: false,
    assignError: '',
    // Módulo 17: estado del recomendador y de la justificación de descarte sanitario.
    assignmentSuggestions: null,
    isLoadingSuggestions: false,
    suggestionsError: '',
    assignTechnicianChosenByUser: false,
    assignOverrideJustification: '',
    showBulkAssignModal: false,
    bulkAssignSite: null,
    bulkAssignIncidents: [],
    bulkAssignTechnicianId: 2,
    bulkAssignUrgencyOverride: '',
    bulkAssignUrgencyReason: '',
    bulkAssignReassignmentReason: '',
    // Módulo 17 / RF-MAP-09: estado de la sugerencia territorial aplicada al lote.
    bulkAssignSuggestions: null,
    bulkAssignSuggestionIncidentId: null,
    isLoadingBulkSuggestions: false,
    bulkSuggestionsError: '',
    bulkAssignTechnicianChosenByUser: false,
    bulkAssignOverrideJustification: '',
    bulkAssignError: '',
    isBulkAssigning: false,
    showCancelModal: false,
    cancelReason: '',
    isCancelling: false,
    cancelError: '',
    showDetailModal: false,
    selectedDetailIncident: null,
    ...initialData,
    $emit: (evt, val) => { emits.push({ evt, val }); },
    getEmits: () => emits
  };

  Object.defineProperty(instance, 'isAuthenticated', {
    get: () => CoordinatorDashboardView.computed.isAuthenticated.call(instance)
  });
  Object.defineProperty(instance, 'slaBreachedIncidents', {
    get: () => CoordinatorDashboardView.computed.slaBreachedIncidents.call(instance)
  });
  Object.defineProperty(instance, 'filteredIncidents', {
    get: () => CoordinatorDashboardView.computed.filteredIncidents.call(instance)
  });
  Object.defineProperty(instance, 'metrics', {
    get: () => CoordinatorDashboardView.computed.metrics.call(instance)
  });
  Object.defineProperty(instance, 'detailIncidentId', {
    get: () => CoordinatorDashboardView.computed.detailIncidentId.call(instance)
  });
  // Contractual pause of the site wait (Módulo 11, T-PAUSE-19): the methods read the same
  // computed getters Vue would expose, so the harness mirrors them as well.
  for (const name of [
    'pausedIncidents',
    'prolongedInactivityIncidents',
    'pausedTokens',
    'inactivityReasonLength',
    'isInactivityReasonValid',
    'permanentNotificationFailures',
    'hasPermanentNotificationFailures',
    // Asignación asistida por zona (Módulo 17, T-ZONE-12): los métodos leen estos
    // getters, así que el arnés los expone igual que lo haría Vue.
    'rankedTechnicians',
    'suggestedTechnician',
    'suggestedTechnicianId',
    'isColdChainSuggestion',
    'suggestedTechnicianIsOnCall',
    'hasSanitarySuggestionBanner',
    'isUnattendedZone',
    'assignIsSuggestedTechnician',
    'assignRequiresOverrideJustification',
    'assignOverrideJustificationLength',
    'assignOverrideJustificationValid',
    // Lote del mapa territorial (RF-MAP-09): sugerencia aplicada y salvaguarda sanitaria.
    'bulkSuggestedTechnicianId',
    'bulkIsColdChainSuggestion',
    'bulkSuggestedTechnicianIsOnCall',
    'bulkRequiresOverrideJustification',
    'bulkAssignOverrideJustificationLength',
    'bulkAssignOverrideJustificationValid',
    'bulkSuggestionIncident',
    'bulkAssignSuggestionCaption',
    'bulkSuggestionReferenceIncident'
  ]) {
    Object.defineProperty(instance, name, {
      get: () => CoordinatorDashboardView.computed[name].call(instance),
      configurable: true
    });
  }

  if (CoordinatorDashboardView.methods) {
    for (const [name, fn] of Object.entries(CoordinatorDashboardView.methods)) {
      instance[name] = fn.bind(instance);
    }
  }

  return instance;
}

// ---------------------------------------------------------------------
// TEST GROUP 1: Coordinator Authentication (RF-04)
// ---------------------------------------------------------------------
console.log('--- Group 1: Coordinator Authentication Flow ---');

clearSession();
const unauthDash = createDashboardInstance();
assert('1.1 Initial view starts unauthenticated', unauthDash.isAuthenticated === false);

// Authenticate coordinator
setInternalSession(
  { id: 1, name: 'Carles Coordinador', email: 'coord@vendguard.internal', role: 'COORDINATOR' },
  'auth_token_coord'
);
const authDash = createDashboardInstance();
assert('1.2 Successfully authenticates coordinator role', authDash.isAuthenticated === true);

// ---------------------------------------------------------------------
// TEST GROUP 2: SLA Monitoring & 60s Polling (RF-11 / T-37)
// ---------------------------------------------------------------------
console.log('\n--- Group 2: SLA 24/7 Monitoring & 60s Polling ---');

assert('2.1 slaBreachedIncidents detects incident with >60m wait', authDash.slaBreachedIncidents.length === 1 && authDash.slaBreachedIncidents[0].ticket_code === 'INC-2026-0001');
assert('2.2 Template includes SLA alert banner', CoordinatorDashboardView.template.includes('vg-sla-alert-banner'));

// Polling interval check
let pollingTriggered = false;
authDash.loadIncidents = async () => { pollingTriggered = true; };

CoordinatorDashboardView.methods.startPolling.call(authDash);
assert('2.3 startPolling initiates timer', authDash.pollingTimer !== null);

CoordinatorDashboardView.methods.stopPolling.call(authDash);
assert('2.4 stopPolling clears timer', authDash.pollingTimer === null);

// ---------------------------------------------------------------------
// TEST GROUP 3: Table Filtering & Operational Metrics
// ---------------------------------------------------------------------
console.log('\n--- Group 3: Metrics Summary & Combined Filtering ---');

assert('3.1 Metrics calculates totalActive = 3', authDash.metrics.totalActive === 3);
assert('3.2 Metrics calculates criticalFood = 1', authDash.metrics.criticalFood === 1);
assert('3.3 Metrics calculates unassigned = 2', authDash.metrics.unassigned === 2);

// Filter by status 'ASIGNADA' (legacy Spanish key)
authDash.filterStatus = 'ASIGNADA';
assert('3.4 Filter by status ASIGNADA returns 1 incident', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].ticket_code === 'INC-2026-0003');

// Filter by status 'ASSIGNED' (canonical English key from database)
authDash.filterStatus = 'ASSIGNED';
assert('3.4a Filter by status ASSIGNED returns 1 incident', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].ticket_code === 'INC-2026-0003');

// Filter by status 'REGISTERED' (canonical English key)
authDash.filterStatus = 'REGISTERED';
assert('3.4b Filter by status REGISTERED returns 2 incidents', authDash.filteredIncidents.length === 2);

// Filter by status on incident list containing English DB statuses
authDash.incidents = [
  { id: 10, ticket_code: 'INC-EN-01', status: 'IN_PROGRESS' },
  { id: 11, ticket_code: 'INC-EN-02', status: 'RESOLVED' }
];
authDash.filterStatus = 'IN_PROGRESS';
assert('3.4c Filter by status IN_PROGRESS on DB incidents returns 1 match', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].ticket_code === 'INC-EN-01');
authDash.filterStatus = 'EN_CURSO';
assert('3.4d Filter by status EN_CURSO on DB incidents matches IN_PROGRESS', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].ticket_code === 'INC-EN-01');
authDash.filterStatus = 'RESOLVED';
assert('3.4e Filter by status RESOLVED on DB incidents returns 1 match', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].ticket_code === 'INC-EN-02');
authDash.filterStatus = 'RESUELTA';
assert('3.4f Filter by status RESUELTA on DB incidents matches RESOLVED', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].ticket_code === 'INC-EN-02');

// Restore original mock incidents
authDash.incidents = [...mockIncidents];

// Filter by urgency 'CRITICAL'
authDash.filterStatus = '';
authDash.filterUrgency = 'CRITICAL';
assert('3.5 Filter by urgency CRITICAL returns 1 incident', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].ticket_code === 'INC-2026-0001');

// Filter by SLA Only
authDash.filterUrgency = '';
authDash.filterSlaOnly = true;
assert('3.6 Filter by SLA Only returns 1 breached incident', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].ticket_code === 'INC-2026-0001');

// Text search
authDash.filterSlaOnly = false;
authDash.filterSearch = 'VEND-0102';
assert('3.7 Search by machine code returns matching machine', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].machine_code === 'VEND-0102');

// Site-code search: the incidents API serializes it as location_site_code (Incident.php).
// Regression: the filter used to read inc.site_code, a field the API never sends, so
// searching or arriving from a territorial-map card returned zero rows.
authDash.filterSearch = 'sede-bcn-01';
assert('3.8 Search by site code (case-insensitive) returns every incident of the site', authDash.filteredIncidents.length === 2 && authDash.filteredIncidents.every(i => i.location_site_code === 'SEDE-BCN-01'));
authDash.filterSearch = 'SEDE-MAD';
assert('3.9 Search by site code prefix returns only that site', authDash.filteredIncidents.length === 1 && authDash.filteredIncidents[0].location_site_code === 'SEDE-MAD-01');
authDash.filterSearch = 'Hospital del Mar';
assert('3.10 Search by location name keeps working', authDash.filteredIncidents.length === 2);
authDash.filterSearch = '';

// ---------------------------------------------------------------------
// TEST GROUP 4: Assign Modal & Urgency Override Validation (RF-05 / EARS 5.3)
// ---------------------------------------------------------------------
console.log('\n--- Group 4: Assign Modal & Reclassification Audit (RF-05) ---');

let lastAssignCall = null;
api.coordinator.assignTechnician = async (id, techId, urgency, reason) => {
  lastAssignCall = { id, techId, urgency, reason };
  return { id, technician_id: techId, urgency };
};

const assignModalInstance = createDashboardInstance({
  selectedIncident: mockIncidents[0],
  assignTechnicianId: 2,
  assignUrgencyOverride: 'HIGH',
  assignUrgencyReason: '' // Missing mandatory reason
});

// Attempt assignment without mandatory justification
await CoordinatorDashboardView.methods.submitAssignment.call(assignModalInstance);
assert('4.1 Reclassifying urgency without reason is blocked (EARS 5.3)', assignModalInstance.assignError.includes('obligatorio'));
assert('4.2 No API call was dispatched without reason', lastAssignCall === null);

// Provide mandatory reason
assignModalInstance.assignUrgencyReason = 'Máquina de sándwiches vacía de producto perecedero';
await CoordinatorDashboardView.methods.submitAssignment.call(assignModalInstance);

assert('4.3 With reason, api.coordinator.assignTechnician is called', lastAssignCall?.id === 1 && lastAssignCall?.techId === 2);
assert('4.4 Passed urgency HIGH to API', lastAssignCall?.urgency === 'HIGH');
assert('4.5 Passed justification reason to API', lastAssignCall?.reason.includes('vacía de producto'));
assert('4.6 submitAssignment emits "assigned" event', assignModalInstance.getEmits().some(e => e.evt === 'assigned'));

// ---------------------------------------------------------------------
// TEST GROUP 5: Cancel Modal & Reason Validation (RF-06 / EARS 6.1)
// ---------------------------------------------------------------------
console.log('\n--- Group 5: Cancel Modal & Mandatory Reason (RF-06) ---');

let lastCancelCall = null;
api.coordinator.cancelIncident = async (id, reason) => {
  lastCancelCall = { id, reason };
  return { id, status: 'CANCELADA', cancellation_reason: reason };
};

const cancelModalInstance = createDashboardInstance({
  selectedIncident: mockIncidents[1],
  cancelReason: '' // Missing reason
});

// Attempt cancel without reason
await CoordinatorDashboardView.methods.submitCancellation.call(cancelModalInstance);
assert('5.1 Discard without reason is blocked (EARS 6.1)', cancelModalInstance.cancelError.includes('obligatoriamente'));
assert('5.2 No cancel API call was dispatched without reason', lastCancelCall === null);

// Provide reason
cancelModalInstance.cancelReason = 'Falsa alarma reportada por el cliente';
await CoordinatorDashboardView.methods.submitCancellation.call(cancelModalInstance);

assert('5.3 With reason, api.coordinator.cancelIncident is called', lastCancelCall?.id === 2);
assert('5.4 Passed cancellation reason to API', lastCancelCall?.reason === 'Falsa alarma reportada por el cliente');
assert('5.5 submitCancellation emits "cancelled" event', cancelModalInstance.getEmits().some(e => e.evt === 'cancelled'));

// ---------------------------------------------------------------------
// TEST GROUP 6: Territorial Map Tab Integration (RF-MAP-09 / T-MAP-16)
// ---------------------------------------------------------------------
console.log('\n--- Group 6: Territorial Map Tab Integration ---');

assert('6.1 View registers CoordinatorTerritorialMapTab component',
  CoordinatorDashboardView.components?.CoordinatorTerritorialMapTab !== undefined);

assert('6.2 Sidebar contains the "Mapa Territorial" button without emoji',
  CoordinatorDashboardView.template.includes('data-testid="tab-mapa-territorial"') &&
  CoordinatorDashboardView.template.includes('Mapa Territorial') &&
  !CoordinatorDashboardView.template.includes('🗺️ Mapa Territorial') &&
  CoordinatorDashboardView.template.includes("selectSidebarTab('mapa-territorial')"));

assert('6.3 Territorial map content mounts conditionally on the active tab',
  CoordinatorDashboardView.template.includes("v-else-if=\"activeTab === 'mapa-territorial'\"") &&
  CoordinatorDashboardView.template.includes('<CoordinatorTerritorialMapTab'));

assert('6.4 Tab is accessible from the triage dashboard with seamless switching',
  CoordinatorDashboardView.template.includes("@click=\"selectSidebarTab('incidents')\"") &&
  CoordinatorDashboardView.template.includes("@click=\"selectSidebarTab('mapa-territorial')\""));

// Alternative tab switching keeps the map mounted only while active
const mapTabView = createDashboardInstance();
mapTabView.activeTab = 'mapa-territorial';
assert('6.5 Map tab becomes the active tab on click simulation', mapTabView.activeTab === 'mapa-territorial');
mapTabView.activeTab = 'incidents';
assert('6.6 Switching back to triage restores the incidents tab without residue', mapTabView.activeTab === 'incidents');

// Assignment flow started from the territorial map (RF-MAP-09): the bulk assignment
// modal opens directly over the site pending incidents (no triage-list redirect).
// H-47-UI-01: a site without pending incidents derives to the preventive flow instead
// of opening an empty bulk modal with a disabled CTA.
const assignFlowView = createDashboardInstance();
assignFlowView.activeTab = 'mapa-territorial';
CoordinatorDashboardView.methods.handleTerritorialAssign.call(assignFlowView, { locationId: 9, siteCode: 'SEDE-BCN-03' });
assert('6.7 A site without pending incidents derives to the preventive flow', assignFlowView.showBulkAssignModal === false && assignFlowView.activeTab === 'preventive' && assignFlowView.activePreventiveSubTab === 'orders');
assert('6.8 A site without pending incidents never opens an empty bulk modal', assignFlowView.bulkAssignIncidents.length === 0 && assignFlowView.showBulkAssignModal === false);

// End-to-end: arriving from a map card must open the bulk modal over that site's
// pending incidents (user-reported regression).
const mapSearchView = createDashboardInstance();
mapSearchView.activeTab = 'mapa-territorial';
CoordinatorDashboardView.methods.handleTerritorialAssign.call(mapSearchView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
assert('6.10 A map-card assignment opens the bulk modal over that site pending incidents',
  mapSearchView.showBulkAssignModal === true && mapSearchView.bulkAssignIncidents.length === 2
    && mapSearchView.bulkAssignIncidents.every(i => (i.location_site_code || i.site_code) === 'SEDE-BCN-01'));

// ---------------------------------------------------------------------
// Assisted suggestions inside the map flow (RF-04.1 / RF-MAP-09)
// ---------------------------------------------------------------------
let bulkSuggestionCalls = [];
let nextBulkSuggestions = null;
api.coordinator.getSuggestedTechnicians = async (incidentId) => {
  bulkSuggestionCalls.push(incidentId);
  if (nextBulkSuggestions === 'error') {
    nextBulkSuggestions = null;
    throw new Error('El recomendador no responde.');
  }
  return nextBulkSuggestions;
};

const bulkSuggestionsFixture = () => ({
  incident: { id: 1, ticket_code: 'INC-2026-0001', priority: 'CRITICAL', is_cold_chain_risk: true },
  recommendation: { top_technician_id: 2, is_cold_chain_escalation: true, unattended_zone: false, explanation: '' },
  ranked_technicians: [
    { technician_id: 2, name: 'Tecnico Dos', is_on_call: true, zone_affinity_label: 'Titular de zona', total_score: 80, badges: ['RECOMENDADO', 'GUARDIA_24_7'], score_breakdown: {}, current_status: { distance_km: 1.0 } },
    { technician_id: 1, name: 'Tecnico Uno', is_on_call: false, zone_affinity_label: 'Titular de zona', total_score: 40, badges: [], score_breakdown: {}, current_status: { distance_km: 2.0 } }
  ]
});

nextBulkSuggestions = bulkSuggestionsFixture();
bulkSuggestionCalls = [];
const assistedBulkView = createDashboardInstance();
CoordinatorDashboardView.methods.handleTerritorialAssign.call(assistedBulkView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
await new Promise((resolve) => setTimeout(resolve, 0));
assert('6.11 The map batch loads the territorial ranking of its most prioritary incident and preselects the suggested technician',
  bulkSuggestionCalls.length === 1 && bulkSuggestionCalls[0] === mockIncidents[0].id &&
  assistedBulkView.bulkAssignSuggestions !== null && assistedBulkView.bulkAssignTechnicianId === 2 &&
  assistedBulkView.bulkAssignSuggestionCaption.includes('más prioritaria'));

// A failing recommender is declared without breaking the bulk dispatch (RF-06.3).
nextBulkSuggestions = 'error';
bulkSuggestionCalls = [];
const failedBulkView = createDashboardInstance();
CoordinatorDashboardView.methods.handleTerritorialAssign.call(failedBulkView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
await new Promise((resolve) => setTimeout(resolve, 0));
assert('6.12 A failing recommender is declared and the manual selection stays usable',
  failedBulkView.bulkSuggestionsError.includes('no responde') &&
  failedBulkView.bulkAssignSuggestions === null && failedBulkView.bulkAssignTechnicianId === 2);

// A single pending incident bypasses the batch: the full assisted modal opens (RF-04.1).
const singleSiteView = createDashboardInstance();
singleSiteView.incidents = [{
  id: 91,
  ticket_code: 'INC-2026-0091',
  machine_code: 'VEND-0909',
  location_id: 9,
  location_site_code: 'SEDE-GIR-01',
  location_name: 'Clínica Girona',
  status: 'REGISTRADA',
  assigned_technician_id: null
}];
CoordinatorDashboardView.methods.handleTerritorialAssign.call(singleSiteView, { locationId: 9, siteCode: 'SEDE-GIR-01' });
assert('6.13 A site with one pending incident opens the assisted modal instead of the batch one',
  singleSiteView.showAssignModal === true && singleSiteView.showBulkAssignModal === false &&
  singleSiteView.selectedIncident?.id === 91);

// ---------------------------------------------------------------------
// TEST GROUP 7: Bulk Site Assignment Modal (RF-MAP-09)
// ---------------------------------------------------------------------
console.log('\n--- Group 7: Bulk Site Assignment Modal (RF-MAP-09) ---');

const bulkView = createDashboardInstance();
CoordinatorDashboardView.methods.handleTerritorialAssign.call(bulkView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
assert('7.1 Map card opens the bulk modal over the site pending incidents',
  bulkView.showBulkAssignModal === true && bulkView.bulkAssignSite.siteCode === 'SEDE-BCN-01'
    && bulkView.bulkAssignIncidents.length === 2
    && bulkView.bulkAssignIncidents.every(i => i.location_site_code === 'SEDE-BCN-01'));
assert('7.2 Site name is derived from the incidents and the first technician comes preselected',
  bulkView.bulkAssignSite.name === 'Hospital del Mar' && bulkView.bulkAssignTechnicianId === 2);
assert('7.3 Closed or resolved incidents of the site never enter the bulk list',
  bulkView.bulkAssignIncidents.every(i => !['CERRADA', 'CLOSED', 'CANCELADA', 'CANCELLED', 'RESUELTA', 'RESOLVED'].includes(String(i.status || '').toUpperCase())));

// EARS 5.3: reclassifying urgency without a justified reason is blocked
bulkView.bulkAssignUrgencyOverride = 'HIGH';
await CoordinatorDashboardView.methods.submitBulkAssignment.call(bulkView);
assert('7.4 Bulk urgency reclassification without reason is blocked (EARS 5.3)',
  bulkView.bulkAssignError.includes('obligatorio') && bulkView.isBulkAssigning === false);

// Successful bulk assignment: one API call per pending incident
const bulkCalls = [];
api.coordinator.assignTechnician = async (id, techId, urgency, reason) => {
  bulkCalls.push({ id, techId, urgency, reason });
  return { id, technician_id: techId };
};
bulkView.bulkAssignUrgencyReason = 'Corte de refrigeración general de la sede';
await CoordinatorDashboardView.methods.submitBulkAssignment.call(bulkView);
assert('7.5 Confirming dispatches one assignment per pending incident and closes the modal',
  bulkCalls.length === 2 && bulkCalls.every(c => c.techId === 2) && bulkCalls.every(c => c.reason.includes('refrigeración'))
    && bulkView.showBulkAssignModal === false
    && bulkView.getEmits().some(e => e.evt === 'bulk-assigned'));

// Partial failure: modal stays open listing the failed tickets for retry
const partialView = createDashboardInstance();
CoordinatorDashboardView.methods.handleTerritorialAssign.call(partialView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
let partialCalls = 0;
api.coordinator.assignTechnician = async (id) => {
  partialCalls++;
  if (id === mockIncidents[1].id) {
    throw new Error('La incidencia ya fue cerrada por otro operario.');
  }
  return { id };
};
await CoordinatorDashboardView.methods.submitBulkAssignment.call(partialView);
assert('7.6 A per-incident failure keeps the modal open with the failed tickets for retry',
  partialView.showBulkAssignModal === true && partialCalls === 2
    && partialView.bulkAssignError.includes('ya fue cerrada')
    && partialView.bulkAssignIncidents.length === 1
    && partialView.bulkAssignIncidents[0].id === mockIncidents[1].id);

assert('7.7 Submit stays disabled without pending incidents or technician (template contract)',
  CoordinatorDashboardView.template.includes('isBulkAssigning || !bulkAssignTechnicianId || bulkAssignIncidents.length === 0')
    && CoordinatorDashboardView.template.includes('data-testid="bulk-assign-form"'));

// Art. V.1 / RF-05.2: descartar la recomendación sanitaria del lote exige la misma
// justificación de 20 caracteres reales que el despacho unitario.
nextBulkSuggestions = bulkSuggestionsFixture();
bulkSuggestionCalls = [];
const overriddenBulkView = createDashboardInstance();
CoordinatorDashboardView.methods.handleTerritorialAssign.call(overriddenBulkView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
await new Promise((resolve) => setTimeout(resolve, 0));
overriddenBulkView.bulkAssignReassignmentReason = 'Consolidación justificada de la sede completa';
overriddenBulkView.bulkAssignTechnicianId = 1;
await CoordinatorDashboardView.methods.submitBulkAssignment.call(overriddenBulkView);
assert('7.8 Bulk sanitation override without justification is blocked (Art. V.1, RF-05.2)',
  overriddenBulkView.bulkAssignError.includes('20 caracteres') && overriddenBulkView.isBulkAssigning === false);

overriddenBulkView.bulkAssignOverrideJustification = 'Descarte justificado: el sustituto está próximo a la sede';
api.coordinator.assignTechnician = async (id, techId, urgency, urgencyReason, reason, override) => {
  bulkSuggestionCalls.push({ id, techId, override });
  return { id, technician_id: techId };
};
await CoordinatorDashboardView.methods.submitBulkAssignment.call(overriddenBulkView);
assert('7.9 A justified bulk dispatch travels with override_justification to every incident',
  bulkSuggestionCalls.filter(c => typeof c === 'object').length === 2 &&
  bulkSuggestionCalls.every(c => typeof c !== 'object' || c.techId === 1) &&
  overriddenBulkView.showBulkAssignModal === false);

// H-5: el cliente espeja la condición del servidor. Si el ranking lo encabeza un
// titular libre, descartarlo no exige justificación aunque la avería sea de frío.
const freeTopFixture = bulkSuggestionsFixture();
freeTopFixture.ranked_technicians[0] = { ...freeTopFixture.ranked_technicians[0], is_on_call: false, badges: ['RECOMENDADO'] };
nextBulkSuggestions = freeTopFixture;
const freeTopBulkView = createDashboardInstance();
CoordinatorDashboardView.methods.handleTerritorialAssign.call(freeTopBulkView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
await new Promise((resolve) => setTimeout(resolve, 0));
freeTopBulkView.bulkAssignTechnicianId = 1;
assert('7.10 Un primer puesto sin guardia no exige justificación de descarte (H-5)',
  freeTopBulkView.bulkIsColdChainSuggestion === true &&
  freeTopBulkView.bulkSuggestedTechnicianIsOnCall === false &&
  freeTopBulkView.bulkRequiresOverrideJustification === false);

const freeTopAssignView = createDashboardInstance();
freeTopAssignView.selectedIncident = { id: 1, ticket_code: 'INC-2026-0001' };
freeTopAssignView.assignmentSuggestions = freeTopFixture;
freeTopAssignView.assignTechnicianId = 1;
assert('7.11 El mismo espejo se aplica al panel de despacho unitario (H-5)',
  freeTopAssignView.isColdChainSuggestion === true &&
  freeTopAssignView.suggestedTechnicianIsOnCall === false &&
  freeTopAssignView.assignRequiresOverrideJustification === false);

// H-8: la sugerencia del lote se calcula sobre el expediente de mayor urgencia y
// el panel declara a cuántos avisos alcanza el técnico elegido.
const priorityBatchView = createDashboardInstance();
priorityBatchView.incidents = [
  { ...mockIncidents[1], urgency: 'MEDIUM', status: 'REGISTRADA', assigned_technician_id: null },
  { ...mockIncidents[0], urgency: 'CRITICAL', status: 'REGISTRADA', assigned_technician_id: null }
];
CoordinatorDashboardView.methods.handleTerritorialAssign.call(priorityBatchView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
assert('7.12 El lote sugiere sobre la incidencia crítica aunque no encabece la bandeja (H-8)',
  Number(priorityBatchView.bulkAssignSuggestionIncidentId) === Number(mockIncidents[0].id)
    && priorityBatchView.bulkAssignIncidents.length === 2);
priorityBatchView.bulkAssignSuggestions = bulkSuggestionsFixture();
assert('7.13 El rótulo declara la referencia y el alcance del despacho (H-8)',
  priorityBatchView.bulkAssignSuggestionCaption.includes('#INC-2026-0001')
    && priorityBatchView.bulkAssignSuggestionCaption.includes('2 avisos de la sede'));
nextBulkSuggestions = bulkSuggestionsFixture();
// Restore a neutral recommender for the following groups: these harnesses set the
// chosen technician programmatically and would race the async preselection.
nextBulkSuggestions = null;
bulkSuggestionCalls = [];

// Template passes the coordinator context to the map tab
assert('6.9 Map tab receives the coordinator user context',
  CoordinatorDashboardView.template.includes(':current-user="currentUser"') &&
  CoordinatorDashboardView.template.includes('@assign-incidents="handleTerritorialAssign"'));

// ---------------------------------------------------------------------
// TEST GROUP 8: Refunds Inbox Tab Integration (RF-REF-03, RF-REF-07, RF-REF-08 / T-REF-18)
// ---------------------------------------------------------------------
console.log('\n--- Group 8: Refunds Inbox Tab Integration ---');

assert('8.1 View registers CoordinatorRefundsTab component',
  CoordinatorDashboardView.components?.CoordinatorRefundsTab !== undefined);

assert('8.2 Sidebar contains the "Reintegros" button without emoji',
  CoordinatorDashboardView.template.includes('data-testid="tab-refunds"') &&
  CoordinatorDashboardView.template.includes('Reintegros') &&
  !CoordinatorDashboardView.template.includes('💶 Reintegros') &&
  CoordinatorDashboardView.template.includes("selectSidebarTab('refunds')"));

assert('8.3 Refunds inbox mounts conditionally on the active tab',
  CoordinatorDashboardView.template.includes("v-else-if=\"activeTab === 'refunds'\"") &&
  CoordinatorDashboardView.template.includes('<CoordinatorRefundsTab'));

assert('8.4 The triage tab stays the default landing section',
  CoordinatorDashboardView.data().activeTab === 'incidents');

// ---------------------------------------------------------------------
// TEST GROUP 9: Incident Detail Trigger Button (RF-01 / T-IDM-14)
// ---------------------------------------------------------------------
console.log('\n--- Group 9: Incident Detail Trigger Button (RF-01 / T-IDM-14) ---');

// The trigger is rendered inside the v-for row, so the slice between the row opening
// tag and its first closing </tr> proves every triage row carries it in the actions cell.
const triageTemplate = CoordinatorDashboardView.template;
const triageRowStart = triageTemplate.indexOf('v-for="inc in filteredIncidents"');
const triageRowEnd = triageTemplate.indexOf('</tr>', triageRowStart);
const triageRowBlock = triageTemplate.slice(triageRowStart, triageRowEnd);

assert('9.1 Every triage row renders the "Ver detalle" trigger with the eye SVG icon (RF-01.1)',
  triageRowStart !== -1 && triageRowEnd > triageRowStart &&
  triageRowBlock.includes('data-testid="btn-view-detail"') &&
  triageRowBlock.includes('<VgIcon name="eye"') &&
  triageRowBlock.includes('Ver detalle') &&
  !triageRowBlock.includes('🔍'));

assert('9.2 The trigger sits in the actions column beside the intact quick actions (RF-01.1, RF-01.2)',
  triageRowBlock.includes('<!-- 7. Acciones -->') &&
  triageRowBlock.indexOf('<!-- 7. Acciones -->') < triageRowBlock.indexOf('btn-view-detail') &&
  triageRowBlock.includes('@click.stop="openDetailModal(inc)"') &&
  triageRowBlock.includes('@click="openQrLabelModal(inc)"') &&
  triageRowBlock.includes('@click="openAssignModal(inc)"') &&
  triageRowBlock.includes('@click="openCancelModal(inc)"'));

const detailTriggerView = createDashboardInstance();
CoordinatorDashboardView.methods.openDetailModal.call(detailTriggerView, mockIncidents[0]);
assert('9.3 The trigger records the chosen incident and flips only the detail state (RF-01.1)',
  detailTriggerView.selectedDetailIncident === mockIncidents[0] &&
  detailTriggerView.showDetailModal === true &&
  detailTriggerView.showAssignModal === false &&
  detailTriggerView.showCancelModal === false);

const independentActionsView = createDashboardInstance();
CoordinatorDashboardView.methods.openDetailModal.call(independentActionsView, mockIncidents[2]);
CoordinatorDashboardView.methods.openAssignModal.call(independentActionsView, mockIncidents[0]);
CoordinatorDashboardView.methods.openCancelModal.call(independentActionsView, mockIncidents[1]);
assert('9.4 Quick assign/discard keep their own lifecycle without disturbing the detail selection (RF-01.2)',
  independentActionsView.selectedIncident === mockIncidents[1] &&
  independentActionsView.showAssignModal === true && independentActionsView.showCancelModal === true &&
  independentActionsView.selectedDetailIncident === mockIncidents[2] &&
  independentActionsView.showDetailModal === true);

// ---------------------------------------------------------------------
// TEST GROUP 10: Reactive Detail Modal Mount & Row Refresh (RF-01/RF-07/RF-08 / T-IDM-15)
// ---------------------------------------------------------------------
console.log('\n--- Group 10: Reactive Detail Modal Mount & Row Refresh (T-IDM-15) ---');

assert('10.1 View registers CoordinatorIncidentDetailModal and mounts it with reactive bindings',
  CoordinatorDashboardView.components?.CoordinatorIncidentDetailModal !== undefined &&
  CoordinatorDashboardView.template.includes('<CoordinatorIncidentDetailModal') &&
  CoordinatorDashboardView.template.includes(':is-open="showDetailModal"') &&
  CoordinatorDashboardView.template.includes(':incident-id="detailIncidentId"') &&
  CoordinatorDashboardView.template.includes('@close="closeDetailModal"') &&
  CoordinatorDashboardView.template.includes('@incident-updated="handleIncidentUpdated"'));

const mountView = createDashboardInstance();
CoordinatorDashboardView.methods.openDetailModal.call(mountView, mockIncidents[0]);
assert('10.2 Pressing "Ver detalle" reactively opens the modal over the chosen incident (RF-01.1)',
  mountView.showDetailModal === true &&
  mountView.detailIncidentId === mockIncidents[0].id);

CoordinatorDashboardView.methods.closeDetailModal.call(mountView);
assert('10.3 Closing the modal clears the selection without residue',
  mountView.showDetailModal === false && mountView.detailIncidentId === null &&
  mountView.selectedDetailIncident === null);

// incident-updated refreshes ONLY the corresponding row, in place, without a page reload.
// The modal payload carries just the reason, so the view locates the row through the
// incident currently open in the modal (selectedDetailIncident).
const refreshedRow = { ...mockIncidents[0], status: 'CANCELADA', urgency: 'LOW' };
const freshServerList = [refreshedRow, mockIncidents[1], mockIncidents[2]];
let incidentListCalls = 0;
api.coordinator.getIncidents = async () => { incidentListCalls++; return freshServerList; };

const rowRefreshView = createDashboardInstance();
CoordinatorDashboardView.methods.openDetailModal.call(rowRefreshView, mockIncidents[0]);
const untouchedSecondRow = rowRefreshView.incidents[1];
const untouchedThirdRow = rowRefreshView.incidents[2];
await CoordinatorDashboardView.methods.handleIncidentUpdated.call(rowRefreshView, { reason: 'cancel' });
assert('10.4 incident-updated replaces only the corresponding row in place without a reload (RF-07.4)',
  incidentListCalls === 1 &&
  rowRefreshView.incidents.length === 3 &&
  rowRefreshView.incidents[0] === refreshedRow &&
  rowRefreshView.incidents[0].status === 'CANCELADA' &&
  rowRefreshView.incidents[1] === untouchedSecondRow &&
  rowRefreshView.incidents[2] === untouchedThirdRow &&
  rowRefreshView.isLoading === false);

// A ticket that left the coordinator list degrades to a silent full sync
api.coordinator.getIncidents = async () => [mockIncidents[1], mockIncidents[2]];
const vanishedView = createDashboardInstance();
CoordinatorDashboardView.methods.openDetailModal.call(vanishedView, mockIncidents[0]);
await CoordinatorDashboardView.methods.handleIncidentUpdated.call(vanishedView, { reason: 'cancel' });
assert('10.5 A vanished ticket falls back to a silent full sync without a page reload',
  vanishedView.incidents.length === 2 && vanishedView.isLoading === false);

// A failing background refresh keeps the table intact and never breaks the flow
api.coordinator.getIncidents = async () => { throw new Error('Red caída'); };
const failingRefreshView = createDashboardInstance();
CoordinatorDashboardView.methods.openDetailModal.call(failingRefreshView, mockIncidents[1]);
let refreshThrew = false;
try {
  await CoordinatorDashboardView.methods.handleIncidentUpdated.call(failingRefreshView, { reason: 'assign' });
} catch (refreshFailure) {
  refreshThrew = true;
}
assert('10.6 A failed row refresh keeps the table intact and degrades gracefully',
  refreshThrew === false &&
  failingRefreshView.incidents.length === 3 &&
  failingRefreshView.incidents[1].id === mockIncidents[1].id);

// ---------------------------------------------------------------------
// TEST GROUP 11: Per-Row Quick Action Gating by Status (EARS 5.5 / EARS 6.4)
// ---------------------------------------------------------------------
console.log('\n--- Group 11: Quick Action Gating by Status (EARS 5.5 / EARS 6.4) ---');

const gatingMethods = CoordinatorDashboardView.methods;
const mkStatusIncident = (status) => ({ id: 99, ticket_code: 'INC-2026-GATE', status });

assert('11.1 "Asignar" visible in REGISTRADA (EARS 5.5)',
  gatingMethods.canQuickAssign(mkStatusIncident('REGISTRADA')) === true);
assert('11.2 "Asignar" visible in canonical REGISTERED',
  gatingMethods.canQuickAssign(mkStatusIncident('REGISTERED')) === true);
assert('11.3 "Asignar" visible in REABIERTA/REOPENED (re-entry after warranty)',
  gatingMethods.canQuickAssign(mkStatusIncident('REABIERTA')) === true &&
  gatingMethods.canQuickAssign(mkStatusIncident('REOPENED')) === true);
assert('11.4 "Asignar" hidden in states with an active owner (reassignment stays in the detail modal, RF-07.3)',
  ['ASIGNADA', 'ASSIGNED', 'EN_CURSO', 'IN_PROGRESS', 'PENDIENTE_REPUESTO', 'PENDING_PARTS']
    .every(s => gatingMethods.canQuickAssign(mkStatusIncident(s)) === false));
assert('11.5 "Asignar" hidden in terminal states',
  ['RESUELTA', 'RESOLVED', 'CERRADA', 'CLOSED', 'CANCELADA', 'CANCELLED']
    .every(s => gatingMethods.canQuickAssign(mkStatusIncident(s)) === false));
assert('11.6 "Asignar" hidden without status (fail-safe)',
  gatingMethods.canQuickAssign(mkStatusIncident('')) === false);

assert('11.7 "Descartar" visible in every active status (EARS 6.4)',
  ['REGISTRADA', 'REGISTERED', 'REABIERTA', 'REOPENED', 'ASIGNADA', 'ASSIGNED', 'EN_CURSO', 'IN_PROGRESS', 'PENDIENTE_REPUESTO', 'PENDING_PARTS']
    .every(s => gatingMethods.canQuickCancel(mkStatusIncident(s)) === true));
assert('11.8 "Descartar" hidden in RESUELTA/CERRADA/CANCELADA (both languages)',
  ['RESUELTA', 'RESOLVED', 'CERRADA', 'CLOSED', 'CANCELADA', 'CANCELLED']
    .every(s => gatingMethods.canQuickCancel(mkStatusIncident(s)) === false));
assert('11.9 "Descartar" hidden without status (fail-safe)',
  gatingMethods.canQuickCancel(mkStatusIncident('')) === false);

assert('11.10 Row template gates "Asignar" with v-if (EARS 5.5)',
  triageRowBlock.includes('v-if="canQuickAssign(inc)"') &&
  triageRowBlock.includes('@click="openAssignModal(inc)"'));
assert('11.11 Row template gates "Descartar" with v-if (EARS 6.4)',
  triageRowBlock.includes('v-if="canQuickCancel(inc)"') &&
  triageRowBlock.includes('@click="openCancelModal(inc)"'));

// ---------------------------------------------------------------------
// TEST GROUP 12: Stale-State Defense on Quick Actions (EARS 5.6 / EARS 6.5)
// ---------------------------------------------------------------------
console.log('\n--- Group 12: Stale-State Defense on Quick Actions (EARS 5.6 / EARS 6.5) ---');

// The tray says REGISTRADA but the server already cancelled the ticket (another
// operator won the race). The 422 rejection must surface in the panel AND the
// affected row must be re-synced in place with the server truth.
api.coordinator.assignTechnician = async () => {
  throw new Error('Solo se pueden asignar incidencias en estado REGISTERED o REOPENED, o reasignar las que están en ASSIGNED, IN_PROGRESS o PENDING_PARTS. Estado actual: CANCELLED.');
};
api.coordinator.getIncidents = async () => [{ ...mockIncidents[0], status: 'CANCELLED' }];

const staleAssignView = createDashboardInstance({ selectedIncident: mockIncidents[0] });
await CoordinatorDashboardView.methods.submitAssignment.call(staleAssignView);
assert('12.1 A stale assignment surfaces the backend rejection in the panel (EARS 5.6)',
  staleAssignView.assignError.includes('REGISTERED'));
assert('12.2 The rejected row is re-synced in place with the server state (EARS 5.6)',
  staleAssignView.incidents[0].status === 'CANCELLED' &&
  staleAssignView.incidents.length === 3);

api.coordinator.cancelIncident = async () => {
  throw new Error('No se puede cancelar una incidencia en estado CLOSED.');
};
api.coordinator.getIncidents = async () => [{ ...mockIncidents[0], status: 'CLOSED' }];

const staleCancelView = createDashboardInstance({
  selectedIncident: mockIncidents[0],
  cancelReason: 'Motivo de descarte de prueba'
});
await CoordinatorDashboardView.methods.submitCancellation.call(staleCancelView);
assert('12.3 A stale discard surfaces the backend rejection in the panel (EARS 6.5)',
  staleCancelView.cancelError.includes('CLOSED'));
assert('12.4 The rejected row is re-synced in place with the server state (EARS 6.5)',
  staleCancelView.incidents[0].status === 'CLOSED' &&
  staleCancelView.incidents.length === 3);

// ---------------------------------------------------------------------
// TEST GROUP 13: Real Technician Roster from the Users Endpoint (EARS 3.9)
// ---------------------------------------------------------------------
console.log('\n--- Group 13: Real Technician Roster from the Users Endpoint (EARS 3.9) ---');

// 13.1 The view no longer ships a hardcoded seed list: the module must not define
// DEFAULT_TECHNICIANS nor any parallel technician vocabulary (regression for the
// defect where the tray only offered Jordi/Marta while the detail modal offered all).
const source = (await import('node:fs')).readFileSync(
  new URL('../../public/assets/js/views/CoordinatorDashboardView.js', import.meta.url), 'utf8'
);
assert('13.1 The view ships no hardcoded technician roster',
  !/DEFAULT_TECHNICIANS/.test(source) && !/marta\.ruta@vendguard\.internal/.test(source));

let rosterQuery = null;
let rosterCallCount = 0;
api.coordinator.getUsers = async (params) => {
  rosterCallCount++;
  rosterQuery = params;
  return [
    { id: 2, name: 'Jordi Técnico Ruta BCN', email: 'jordi.ruta@vendguard.internal' },
    { id: 3, name: 'Marta Técnica Ruta BCN', email: 'marta.ruta@vendguard.internal' },
    { id: 4, name: 'Carlos Técnico Ruta Sud', email: 'carlos.ruta@vendguard.internal' }
  ];
};

const rosterView = createDashboardInstance({ technicians: [], techniciansLoaded: false, techniciansErrorMessage: '', isLoadingTechnicians: false });
await rosterView.loadTechnicians();
assert('13.2 Active route technicians come from the users endpoint with active filter',
  rosterCallCount === 1 && rosterQuery && rosterQuery.status === 'active' && rosterQuery.role === 'TECHNICIAN');
assert('13.3 The full real roster (beyond the old Jordi/Marta pair) populates the tray',
  rosterView.technicians.length === 3 && rosterView.techniciansLoaded === true && rosterView.isLoadingTechnicians === false);

const realRosterView = createDashboardInstance({
  technicians: [
    { id: 2, name: 'Jordi Técnico Ruta BCN', email: 'jordi.ruta@vendguard.internal' },
    { id: 3, name: 'Marta Técnica Ruta BCN', email: 'marta.ruta@vendguard.internal' },
    { id: 4, name: 'Carlos Técnico Ruta Sud', email: 'carlos.ruta@vendguard.internal' }
  ],
  techniciansLoaded: true,
  techniciansErrorMessage: '',
  isLoadingTechnicians: false
});
realRosterView.openAssignModal(mockIncidents[0]);
assert('13.4 Opening the assign modal exposes the full real roster (3 technicians)',
  realRosterView.technicians.length === 3 && realRosterView.showAssignModal === true);
assert('13.5 Without a prior assignee the modal preselects the first real technician, not a hardcoded id',
  realRosterView.assignTechnicianId === 2
  && realRosterView.technicians[0].id === 2
  && realRosterView.technicians.some((t) => t.id === 4));

// 13.6 Submit guard: without a chosen technician nothing is sent to the API
const guardView = createDashboardInstance({
  selectedIncident: mockIncidents[0],
  assignTechnicianId: null,
  technicians: []
});
let guardAssignCalled = false;
api.coordinator.assignTechnician = async () => { guardAssignCalled = true; return {}; };
await guardView.submitAssignment();
assert('13.6 Submit without technician is blocked with a local error and no API call',
  guardAssignCalled === false && guardView.assignError.includes('técnico'));

// 13.7 A failed roster load is retried when the modal reopens (no permanent dead list)
let rosterFailures = 0;
api.coordinator.getUsers = async () => {
  rosterFailures++;
  if (rosterFailures === 1) throw new Error('Acceso denegado');
  return [{ id: 4, name: 'Carlos Técnico Ruta Sud', email: 'carlos.ruta@vendguard.internal' }];
};
const retryView = createDashboardInstance({ technicians: [], techniciansLoaded: false, techniciansErrorMessage: '', isLoadingTechnicians: false });
await retryView.loadTechnicians();
assert('13.7a First failed load records the error without marking the roster as loaded',
  retryView.techniciansErrorMessage.includes('Acceso denegado') && retryView.techniciansLoaded === false && retryView.isLoadingTechnicians === false);
retryView.techniciansErrorMessage = '';
retryView.ensureTechniciansLoaded();
await retryView.loadTechnicians();
assert('13.7b The modal reopens re-request the roster and recover to a populated list',
  retryView.technicians.length === 1 && retryView.techniciansLoaded === true && retryView.techniciansErrorMessage === '');

// ---------------------------------------------------------------------
// TEST GROUP 14: Consolidated Reassignment Over a Mixed Batch (RF-MAP-09 + RF-07.3)
// ---------------------------------------------------------------------
console.log('\n--- Group 14: Consolidated Reassignment Over a Mixed Batch ---');

// A site that still keeps one unassigned ticket while another is already owned reaches the
// bulk modal with a mixed batch: the orphan ticket is an initial assignment while the owned
// one can only change hands with a justified reason of >= 10 real characters (RF-07.3).
const mixedAssignedIncident = {
  ...mockIncidents[0],
  id: 90,
  ticket_code: 'INC-2026-0090',
  machine_code: 'VEND-0190',
  status: 'ASIGNADA',
  assigned_technician_id: 2,
  assigned_technician: { id: 2, name: 'Jordi Técnico' }
};
const mixedOrphanIncident = {
  ...mockIncidents[1],
  id: 91,
  ticket_code: 'INC-2026-0091',
  assigned_technician_id: null,
  assigned_technician: null
};
const mixedRoster = [{ id: 2, name: 'Jordi Técnico' }, { id: 4, name: 'Marta Técnica' }];

// The batch flow reloads the triage list after confirming: declare the server picture so the
// partial-failure retry list is deterministic (the rejected ticket stays untouched).
api.coordinator.getIncidents = async () => [
  { ...mixedAssignedIncident, status: 'ASIGNADA' },
  { ...mixedOrphanIncident, status: 'ASIGNADA' }
];

const mixedView = createDashboardInstance({
  incidents: [...mockIncidents, mixedAssignedIncident, mixedOrphanIncident],
  technicians: mixedRoster
});
CoordinatorDashboardView.methods.handleTerritorialAssign.call(mixedView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
mixedView.bulkAssignTechnicianId = 4; // consolidation onto a different owner

assert('14.1 A mixed batch is detected as a consolidated reassignment',
  mixedView.bulkAssignIncidents.length === 4 && mixedView.bulkAssignReassignmentTargets().length === 1
    && mixedView.hasAssignedIncidents() === true
    && mixedView.hasAssignedIncidents([mixedOrphanIncident]) === false);

const pureBatchView = createDashboardInstance();
CoordinatorDashboardView.methods.handleTerritorialAssign.call(pureBatchView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
assert('14.2 A batch without owners stays a plain assignment and needs no reason',
  pureBatchView.hasAssignedIncidents() === false && pureBatchView.bulkAssignReassignmentTargets().length === 0);

// Fail fast: not a single incident of the batch is dispatched until the batch-level reason is valid.
let mixedCalls = [];
api.coordinator.assignTechnician = async (id, techId, urgency, urgencyReason, reassignmentReason) => {
  mixedCalls.push({ id, techId, urgency, urgencyReason, reassignmentReason });
  return { id, technician_id: techId };
};
await CoordinatorDashboardView.methods.submitBulkAssignment.call(mixedView);
assert('14.3 Confirming a mixed batch without a reason is blocked before any API call',
  mixedView.bulkAssignError.includes('ya asignada(s)') && mixedView.isBulkAssigning === false
    && mixedCalls.length === 0 && mixedView.showBulkAssignModal === true);

mixedView.bulkAssignReassignmentReason = 'Corto';
await CoordinatorDashboardView.methods.submitBulkAssignment.call(mixedView);
assert('14.4 A reason under 10 real characters is rejected with the RF-07.3 contract',
  mixedView.bulkAssignError.includes('al menos 10 caracteres') && mixedCalls.length === 0);

// Boundary: exactly 10 real characters satisfies the rule and dispatches the batch.
mixedView.bulkAssignReassignmentReason = 'Consolidar';
await CoordinatorDashboardView.methods.submitBulkAssignment.call(mixedView);
assert('14.5 A valid reason dispatches one assignment per incident onto the chosen technician',
  mixedCalls.length === 4 && mixedCalls.every(c => c.techId === 4));

const assignedCall = mixedCalls.find(c => c.id === mixedAssignedIncident.id);
const orphanCalls = mixedCalls.filter(c => c.id !== mixedAssignedIncident.id);
assert('14.6 Only the incident with an active owner carries the reassignment reason (RF-07.3)',
  assignedCall.reassignmentReason === 'Consolidar'
    && orphanCalls.length === 3 && orphanCalls.every(c => !c.reassignmentReason));

assert('14.7 A fully successful consolidation closes the modal and clears the typed reason',
  mixedView.showBulkAssignModal === false && mixedView.bulkAssignReassignmentReason === ''
    && mixedView.getEmits().some(e => e.evt === 'bulk-assigned'));

// Partial failure on the reassigned row: the modal stays open and keeps the typed reason so
// the coordinator can retry the consolidation without retyping the justification.
const mixedRetryView = createDashboardInstance({
  incidents: [...mockIncidents, mixedAssignedIncident, mixedOrphanIncident],
  technicians: mixedRoster
});
CoordinatorDashboardView.methods.handleTerritorialAssign.call(mixedRetryView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
mixedRetryView.bulkAssignTechnicianId = 4;
mixedRetryView.bulkAssignReassignmentReason = 'Consolidación de la sede';
let retryCalls = 0;
api.coordinator.assignTechnician = async (id) => {
  retryCalls++;
  if (id === mixedAssignedIncident.id) {
    throw new Error('El técnico indicado ya es el responsable activo de esta incidencia.');
  }
  return { id };
};
await CoordinatorDashboardView.methods.submitBulkAssignment.call(mixedRetryView);
assert('14.8 A reassignment rejected by the backend keeps the modal open with the reason for retry',
  mixedRetryView.showBulkAssignModal === true && retryCalls === 4
    && mixedRetryView.bulkAssignReassignmentReason === 'Consolidación de la sede'
    && mixedRetryView.bulkAssignError.includes('ya es el responsable activo')
    && mixedRetryView.bulkAssignIncidents.length === 1
    && mixedRetryView.bulkAssignIncidents[0].id === mixedAssignedIncident.id);

assert('14.9 Template: the reassignment reason is only offered for mixed batches (RF-07.3)',
  CoordinatorDashboardView.template.includes('v-if="hasAssignedIncidents()"')
    && CoordinatorDashboardView.template.includes('v-model="bulkAssignReassignmentReason"')
    && CoordinatorDashboardView.template.includes('data-testid="bulk-assign-reassignment-reason"'));

// Contract-faithful backend emulation (CoordinatorController::assignTechnician): rejects any
// reassignment without a justified reason of >= 10 real characters and any consolidation onto
// the current owner. This is the regression that used to fail while the 5th argument was missing.
const contractView = createDashboardInstance({
  incidents: [...mockIncidents, mixedAssignedIncident, mixedOrphanIncident],
  technicians: mixedRoster
});
CoordinatorDashboardView.methods.handleTerritorialAssign.call(contractView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
contractView.bulkAssignTechnicianId = 4;
contractView.bulkAssignReassignmentReason = 'Consolidación de la sede';
const ownerById = new Map(contractView.bulkAssignIncidents.map(inc => [inc.id, inc.assigned_technician_id]));
const contractRejections = [];
api.coordinator.assignTechnician = async (id, techId, urgency, urgencyReason, reassignmentReason) => {
  const currentOwner = ownerById.get(id);
  if (currentOwner !== null && currentOwner !== undefined) {
    if (currentOwner === techId) {
      contractRejections.push(`${id}:TECHNICIAN_ALREADY_ASSIGNED`);
    } else if (!reassignmentReason || Array.from(String(reassignmentReason).trim()).length < 10) {
      contractRejections.push(`${id}:MISSING_REASSIGNMENT_REASON`);
    }
  }
  return { id, technician_id: techId };
};
await CoordinatorDashboardView.methods.submitBulkAssignment.call(contractView);
assert('14.10 A contract-faithful backend accepts the whole consolidation with no 422 rejections',
  contractRejections.length === 0 && contractView.showBulkAssignModal === false
    && contractView.bulkAssignError === '' && contractView.getEmits().some(e => e.evt === 'bulk-assigned'));

// ---------------------------------------------------------------------
// TEST GROUP 15: State-Aware Copy of the Consolidated Site Batch (RF-MAP-09, T-MAP-23)
// ---------------------------------------------------------------------
console.log('\n--- Group 15: State-Aware Copy of the Consolidated Site Batch ---');

const copyView = createDashboardInstance({
  incidents: [...mockIncidents, mixedAssignedIncident, mixedOrphanIncident],
  technicians: mixedRoster
});
CoordinatorDashboardView.methods.handleTerritorialAssign.call(copyView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
copyView.bulkAssignTechnicianId = 4;

assert('15.1 A mixed batch titles the dialogue as a consolidation, never as a first assignment',
  copyView.bulkAssignModalTitle() === 'Reasignar / Consolidar Sede en un Único Técnico'
    && copyView.bulkAssignSubmitLabel() === `Reasignar ${copyView.bulkAssignIncidents.length} incidencia(s)`);

assert('15.2 The entradilla counts the already assigned incidents of the batch',
  copyView.bulkAssignSubtitle().includes(`${copyView.bulkAssignIncidents.length} incidencia(s)`)
    && copyView.bulkAssignSubtitle().includes('1 ya asignada(s)'),
  copyView.bulkAssignSubtitle());

assert('15.3 Every already owned row carries its responsible as a per-row chip',
  copyView.incidentOwnerLabel(mixedAssignedIncident) === 'Ya asignada: Jordi Técnico'
    && copyView.incidentOwnerLabel(mixedOrphanIncident) === ''
    && copyView.incidentOwnerLabel({ assigned_technician_id: 9, assigned_technician: null }) === 'Ya asignada: otro técnico');

const cleanCopyView = createDashboardInstance();
CoordinatorDashboardView.methods.handleTerritorialAssign.call(cleanCopyView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
assert('15.4 A batch without owners keeps the assignment copy and its pending wording',
  cleanCopyView.bulkAssignModalTitle() === 'Asignar Técnico a la Sede'
    && cleanCopyView.bulkAssignSubmitLabel() === `Asignar ${cleanCopyView.bulkAssignIncidents.length} incidencia(s)`
    && cleanCopyView.bulkAssignSubtitle().includes('pendiente(s)'),
  cleanCopyView.bulkAssignSubtitle());

assert('15.5 Template: title, subtitle and button bind the state-aware copy and the row chip',
  CoordinatorDashboardView.template.includes(':title="bulkAssignModalTitle()"')
    && CoordinatorDashboardView.template.includes(':subtitle="bulkAssignSubtitle()"')
    && CoordinatorDashboardView.template.includes('{{ bulkAssignSubmitLabel() }}')
    && CoordinatorDashboardView.template.includes('data-testid="bulk-assign-row-owner"')
    && CoordinatorDashboardView.template.includes('data-testid="bulk-assign-batch-note"'));

// The alert wording follows the nature of the batch: a consolidation is never reported as
// a plain assignment (RF-MAP-09). The roster is pinned so the chosen owner has a stable name.
api.coordinator.getUsers = async () => mixedRoster;
const copyAlerts = [];
const originalAddAlert = store.addAlert;
store.addAlert = (message) => { copyAlerts.push(String(message)); };

api.coordinator.assignTechnician = async (id) => ({ id });
const alertView = createDashboardInstance({
  incidents: [...mockIncidents, mixedAssignedIncident, mixedOrphanIncident],
  technicians: mixedRoster
});
CoordinatorDashboardView.methods.handleTerritorialAssign.call(alertView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
alertView.bulkAssignTechnicianId = 4;
alertView.bulkAssignReassignmentReason = 'Consolidación de la sede';
await CoordinatorDashboardView.methods.submitBulkAssignment.call(alertView);
assert('15.6 A fully successful consolidation reports the site as consolidated in the chosen technician',
  copyAlerts.length === 1 && copyAlerts[0].includes('consolidada en Marta Técnica')
    && copyAlerts[0].includes('reasignada(s) correctamente'),
  copyAlerts.join(' | '));

copyAlerts.length = 0;
const partialCopyView = createDashboardInstance({
  incidents: [...mockIncidents, mixedAssignedIncident, mixedOrphanIncident],
  technicians: mixedRoster
});
CoordinatorDashboardView.methods.handleTerritorialAssign.call(partialCopyView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
partialCopyView.bulkAssignTechnicianId = 4;
partialCopyView.bulkAssignReassignmentReason = 'Consolidación de la sede';
api.coordinator.assignTechnician = async (id) => {
  if (id === mixedAssignedIncident.id) {
    throw new Error('El técnico indicado ya es el responsable activo de esta incidencia.');
  }
  return { id };
};
await CoordinatorDashboardView.methods.submitBulkAssignment.call(partialCopyView);
assert('15.7 A rejected row reports the result as a partial consolidation, not as an assignment',
  copyAlerts.length === 1 && copyAlerts[0].includes('Consolidación parcial en SEDE-BCN-01'),
  copyAlerts.join(' | '));

copyAlerts.length = 0;
api.coordinator.assignTechnician = async (id) => ({ id });
const cleanAlertView = createDashboardInstance();
CoordinatorDashboardView.methods.handleTerritorialAssign.call(cleanAlertView, { locationId: 1, siteCode: 'SEDE-BCN-01' });
cleanAlertView.bulkAssignTechnicianId = 2;
await CoordinatorDashboardView.methods.submitBulkAssignment.call(cleanAlertView);
assert('15.8 A clean batch keeps the assignment wording in its success alert',
  copyAlerts.length === 1 && copyAlerts[0].includes('asignada(s) correctamente')
    && !copyAlerts[0].includes('consolidada'),
  copyAlerts.join(' | '));

store.addAlert = originalAddAlert;

// ---------------------------------------------------------------------
// TEST GROUP 16: Contractual pause of the site wait (Módulo 11, T-PAUSE-19)
// Frozen SLA badge and filter, urgent notice beyond 72 business hours and
// the two supervised coordinator actions (RF-03.2, RF-04.2, RF-04.3, RF-06.2).
// ---------------------------------------------------------------------
console.log('\n--- Group 16: Frozen SLA, prolonged wait and supervised pause actions ---');

const dashboardTemplate = CoordinatorDashboardView.template;
const pausedApiRow = {
  id: 91,
  ticket_code: 'INC-2026-0091',
  machine_id: 7,
  machine_code: 'VEND-0701',
  machine_model: 'Sanden Vendo G-Drink',
  location_name: 'Hospital del Mar',
  location_site_code: 'SEDE-BCN-01',
  urgency: 'HIGH',
  status: 'PENDING_INFO',
  assigned_technician_id: 2,
  technician_name: 'Jordi Cruz',
  waiting_minutes: 90,
  sla_breached: false,
  is_sla_paused: true,
  total_pending_info_minutes: 145,
  is_prolonged_inactivity: false,
  paused_at: '2026-10-07 09:00:00',
  comments_count: 2
};
const prolongedApiRow = {
  ...pausedApiRow,
  id: 92,
  ticket_code: 'INC-2026-0092',
  total_pending_info_minutes: 2890,
  is_prolonged_inactivity: true
};
const runningRow = {
  ...pausedApiRow,
  id: 93,
  ticket_code: 'INC-2026-0093',
  status: 'IN_PROGRESS',
  is_sla_paused: false,
  total_pending_info_minutes: 0,
  paused_at: null
};

const pauseView = createDashboardInstance({ incidents: [pausedApiRow, prolongedApiRow, runningRow] });

assert('16.1 isPausedRow trusts the API flag and falls back to the canonical PENDING_INFO state',
  CoordinatorDashboardView.methods.isPausedRow.call(pauseView, pausedApiRow) === true &&
  CoordinatorDashboardView.methods.isPausedRow.call(pauseView, runningRow) === false &&
  CoordinatorDashboardView.methods.isPausedRow.call(pauseView, { id: 94, status: 'PENDING_INFO' }) === true &&
  CoordinatorDashboardView.methods.isPausedRow.call(pauseView, null) === false);

assert('16.2 pausedIncidents groups the frozen clock without touching the running rows',
  CoordinatorDashboardView.computed.pausedIncidents.call(pauseView).map((row) => row.id).join(',') === '91,92');

assert('16.3 prolongedInactivityIncidents selects only the wait beyond 72 business hours (RF-04.2)',
  CoordinatorDashboardView.computed.prolongedInactivityIncidents.call(pauseView).map((row) => row.id).join(',') === '92');

const pausedFilterView = createDashboardInstance({
  incidents: [pausedApiRow, runningRow],
  filterPausedOnly: true
});
assert('16.4 The quick pause filter narrows the tray to the frozen rows',
  CoordinatorDashboardView.computed.filteredIncidents.call(pausedFilterView).map((row) => row.id).join(',') === '91');

CoordinatorDashboardView.methods.clearFilters.call(pausedFilterView);
assert('16.5 Clearing the filters also releases the pause filter',
  pausedFilterView.filterPausedOnly === false);

const pausedPalette = CoordinatorDashboardView.computed.pausedTokens.call(pauseView);
assert('16.6 The frozen clock badge paints with the shared amber technical tokens wired to Estudio Cálido CSS tokens (zero new colors)',
  pausedPalette.bg === 'var(--color-warning-bg)' && pausedPalette.color === 'var(--color-warning-text)' && pausedPalette.border === 'var(--color-warning-text)' &&
  !dashboardTemplate.includes('vg-pause-alert-banner" style="background-color: #'),
  JSON.stringify(pausedPalette));

assert('16.7 Template: the row carries the paused-circle SVG SLA Pausado badge with the discounted minutes (RF-03.2)',
  dashboardTemplate.includes('data-testid="row-sla-paused-badge"') &&
  dashboardTemplate.includes('<VgIcon name="pause-circle"') &&
  dashboardTemplate.includes('SLA Pausado (+{{ inc.total_pending_info_minutes ?? 0 }} min desc.)') &&
  !dashboardTemplate.includes('⏸️ SLA Pausado') &&
  dashboardTemplate.includes('v-if="inc.is_sla_paused"'));

assert('16.8 Template: the prolonged wait adds its own badge and the row data attribute',
  dashboardTemplate.includes('data-testid="row-prolonged-inactivity-badge"') &&
  dashboardTemplate.includes('En espera prolongada de cliente (> 72 h hábiles)') &&
  dashboardTemplate.includes(':data-prolonged-inactivity="inc.is_prolonged_inactivity ? \'true\' : \'false\'"'));

assert('16.9 Template: the urgent notice counts the prolonged waits and offers the quick filter',
  dashboardTemplate.includes('data-testid="prolonged-inactivity-banner"') &&
  dashboardTemplate.includes('ESPERA PROLONGADA DE CLIENTE: {{ prolongedInactivityIncidents.length }}') &&
  dashboardTemplate.includes('@click="showPausedIncidents"'));

assert('16.10 Template: the row offers the two supervised actions with SVG icons and clean copy (RF-06.2, RF-04.3)',
  dashboardTemplate.includes('data-testid="btn-row-resume-pause"') &&
  dashboardTemplate.includes('data-testid="btn-row-cancel-inactivity"') &&
  dashboardTemplate.includes('<VgIcon name="slash"') &&
  dashboardTemplate.includes('Cancelar inactividad') &&
  !dashboardTemplate.includes('🚫 Cancelar por inactividad de sede'));

assert('16.11 Template: the inactivity cancellation is a supervised form with its own counter (Art. V.1)',
  dashboardTemplate.includes('data-testid="inactivity-form"') &&
  dashboardTemplate.includes('data-testid="inactivity-reason"') &&
  dashboardTemplate.includes('{{ inactivityReasonLength }} / 20 caracteres') &&
  dashboardTemplate.includes(':disabled="isCancellingInactivity || !isInactivityReasonValid"') &&
  dashboardTemplate.includes('Confirmar Cancelación por Inactividad'));

const reasonView = createDashboardInstance({ inactivityReason: 'A'.repeat(19) });
const shortReasonInvalid = CoordinatorDashboardView.computed.isInactivityReasonValid.call(reasonView) === false;
reasonView.inactivityReason = 'A'.repeat(20);
assert('16.12 The cancellation reason turns valid exactly at 20 real characters',
  shortReasonInvalid &&
  CoordinatorDashboardView.computed.isInactivityReasonValid.call(reasonView) === true &&
  CoordinatorDashboardView.computed.inactivityReasonLength.call(reasonView) === 20);

let inactivityApiCalls = 0;
let lastInactivityCall = null;
api.coordinator.cancelIncidentInactivity = async (incidentId, reason) => {
  inactivityApiCalls++;
  lastInactivityCall = { incidentId, reason };
  return { id: incidentId };
};

const shortReasonView = createDashboardInstance({ incidents: [pausedApiRow] });
shortReasonView.showInactivityModal = true;
shortReasonView.inactivityIncident = pausedApiRow;
shortReasonView.inactivityReason = 'Sin respuesta';
shortReasonView.refreshIncidentRow = async () => {};
await CoordinatorDashboardView.methods.submitInactivityCancellation.call(shortReasonView);
assert('16.13 A reason under 20 characters never reaches the API and the panel keeps the warning',
  inactivityApiCalls === 0 && shortReasonView.showInactivityModal === true &&
  shortReasonView.inactivityError.includes('20 caracteres'));

let refreshedPauseRows = [];
const inactivityView = createDashboardInstance({ incidents: [prolongedApiRow] });
inactivityView.showInactivityModal = true;
inactivityView.inactivityIncident = prolongedApiRow;
inactivityView.inactivityReason = '  Cierre formal tras 72 horas hábiles sin respuesta de sede ni acceso facilitado.  ';
inactivityView.refreshIncidentRow = async (incidentId) => { refreshedPauseRows.push(incidentId); };
await CoordinatorDashboardView.methods.submitInactivityCancellation.call(inactivityView);
assert('16.14 The supervised cancellation sends the trimmed reason and re-syncs the affected row (RF-04.3)',
  inactivityApiCalls === 1 && lastInactivityCall.incidentId === 92 &&
  lastInactivityCall.reason === 'Cierre formal tras 72 horas hábiles sin respuesta de sede ni acceso facilitado.' &&
  refreshedPauseRows.join(',') === '92' &&
  inactivityView.showInactivityModal === false && inactivityView.inactivityReason === '');

api.coordinator.cancelIncidentInactivity = async () => {
  throw new Error('El expediente no está en pausa por falta de información.');
};
const rejectedInactivityView = createDashboardInstance({ incidents: [prolongedApiRow] });
rejectedInactivityView.showInactivityModal = true;
rejectedInactivityView.inactivityIncident = prolongedApiRow;
rejectedInactivityView.inactivityReason = 'Cierre formal tras 72 horas hábiles sin respuesta de sede ni acceso facilitado.';
rejectedInactivityView.refreshIncidentRow = async () => {};
await CoordinatorDashboardView.methods.submitInactivityCancellation.call(rejectedInactivityView);
assert('16.15 A rejected cancellation keeps the panel open with the server message',
  rejectedInactivityView.showInactivityModal === true &&
  rejectedInactivityView.inactivityError.includes('no está en pausa') &&
  rejectedInactivityView.inactivityReason.length > 20);

let resumeCalls = [];
api.coordinator.resumeIncidentPendingInfo = async (incidentId, targetStatus, resumeNote) => {
  resumeCalls.push({ incidentId, targetStatus, resumeNote });
  return { incident_id: incidentId, status: targetStatus };
};
const resumeView = createDashboardInstance({ incidents: [pausedApiRow] });
resumeView.refreshIncidentRow = async () => {};
await CoordinatorDashboardView.methods.resumePausedIncident.call(resumeView, pausedApiRow);
assert('16.16 Resuming from the row returns the file to the technician route as ASSIGNED (RF-06.2)',
  resumeCalls.length === 1 && resumeCalls[0].incidentId === 91 &&
  resumeCalls[0].targetStatus === 'ASSIGNED' && resumeCalls[0].resumeNote === null);

globalThis.confirm = () => false;
await CoordinatorDashboardView.methods.resumePausedIncident.call(resumeView, pausedApiRow);
assert('16.17 A refused confirmation leaves the frozen clock untouched (no request, no error)',
  resumeCalls.length === 1 && resumeView.pauseActionError === '');
delete globalThis.confirm;

api.coordinator.resumeIncidentPendingInfo = async () => {
  throw new Error('La incidencia no tiene una pausa abierta.');
};
await CoordinatorDashboardView.methods.resumePausedIncident.call(resumeView, pausedApiRow);
assert('16.18 A rejected resume surfaces the server reason without losing the row',
  resumeView.pauseActionError.includes('pausa abierta') &&
  resumeView.resumingPauseIncidentId === null &&
  dashboardTemplate.includes('data-testid="pause-action-error"'));

// Defecto reportado el 2026-10-11: con la pausa de sede viva la fila suma «▶️ Reanudar»
// y la etiqueta de «🏷️ Imprimir QR» se partía en dos líneas dentro de un botón de 30 px
// fijos, saliéndose por debajo del borde. La celda de acciones era un inline-flex sin
// envoltura, así que la compresión la sufrían los botones. El grupo envuelve ahora sus
// controles y cada botón conserva su ancho natural en una sola línea.
//
// El contrato de la clase compartida —`flex-wrap: wrap` en el grupo y `white-space:
// nowrap` con `flex-shrink: 0` en sus botones— se certifica en la guarda transversal
// (`CoordinatorActionsWrapGuardTest.mjs`), que además audita los grupos de todo el panel
// y se prueba a sí misma con una sonda sintética. Aquí queda la mitad que le toca a esta
// vista: que su celda de acciones use la clase en lugar del grupo sin envoltura.
assert('16.19 The action cell wraps instead of squeezing its buttons (RNF-03)',
  dashboardTemplate.includes('<div class="vg-row-actions">') &&
  !dashboardTemplate.includes('<div style="display: inline-flex; gap: 8px;">'),
  'La celda de acciones volvió a ser un grupo sin envoltura: los botones se comprimen y la etiqueta se parte.');

// ---------------------------------------------------------------------
// TEST GROUP 17: Notification Center Alert & Outbox Badge (Módulo 14)
// ---------------------------------------------------------------------
console.log('\n--- Group 17: Notification Center Alert & Outbox Badge (RF-06.2, RF-06.3) ---');

// El resumen que alimenta la insignia se pide al montar y en cada latido de 60 s.
const outboxCalls = [];
api.notifications.getOutbox = async (filters = {}) => {
  outboxCalls.push({ ...filters });
  return {
    summary: {
      in_queue_count: 3,
      pending_count: 2,
      processing_count: 0,
      pending_retry_count: 1,
      sent_last_24h_count: 12,
      failed_permanent_count: 4,
      cancelled_obsolete_count: 0,
      has_permanent_failures_alert: true,
      active_on_call_technicians_count: 1
    },
    items: [],
    pagination: { total: 7, limit: 1, offset: 0 }
  };
};

const notificationView = createDashboardInstance();
await CoordinatorDashboardView.methods.loadNotificationSummary.call(notificationView);
assert('17.1 The badge summary is requested with a single row, not the whole page',
  outboxCalls.length === 1 && outboxCalls[0].limit === 1 && outboxCalls[0].offset === 0);
assert('17.2 The permanent failures counter comes from the server summary',
  notificationView.permanentNotificationFailures === 4 && notificationView.hasPermanentNotificationFailures === true);

// Un fallo de red no puede apagar la alerta escribiendo un cero falso.
api.notifications.getOutbox = async () => {
  throw new Error('Bandeja inaccesible');
};
await CoordinatorDashboardView.methods.loadNotificationSummary.call(notificationView);
assert('17.3 A failed read keeps the last known alert instead of faking zero',
  notificationView.permanentNotificationFailures === 4 && notificationView.hasPermanentNotificationFailures === true);

// El modal publica su resumen tras cada acción: reintentar apaga la insignia sin sondeo.
CoordinatorDashboardView.methods.handleNotificationOutboxUpdated.call(notificationView, {
  in_queue_count: 2,
  failed_permanent_count: 0,
  has_permanent_failures_alert: false
});
assert('17.4 Retrying from the modal clears the badge immediately',
  notificationView.permanentNotificationFailures === 0 && notificationView.hasPermanentNotificationFailures === false);

const closedCenterView = createDashboardInstance();
assert('17.5 The notification center starts closed', closedCenterView.showNotificationModal !== true);
CoordinatorDashboardView.methods.openNotificationCenter.call(closedCenterView);
assert('17.6 The «Notificaciones» button opens the center', closedCenterView.showNotificationModal === true);

// El latido de 60 s refresca también el recuento de fallos definitivos.
let pollCallback = null;
const originalSetInterval = globalThis.setInterval;
const originalClearInterval = globalThis.clearInterval;
globalThis.setInterval = (fn) => { pollCallback = fn; return 4242; };
globalThis.clearInterval = () => {};
const pollingView = createDashboardInstance();
let incidentTicks = 0;
let summaryTicks = 0;
pollingView.loadIncidents = async () => { incidentTicks++; };
pollingView.loadNotificationSummary = async () => { summaryTicks++; };
CoordinatorDashboardView.methods.startPolling.call(pollingView);
if (typeof pollCallback === 'function') pollCallback();
CoordinatorDashboardView.methods.stopPolling.call(pollingView);
globalThis.setInterval = originalSetInterval;
globalThis.clearInterval = originalClearInterval;
assert('17.7 The 60-second heartbeat refreshes both triage and the outbox badge',
  incidentTicks === 1 && summaryTicks === 1);

assert('17.8 The topbar exposes the button with its red badge, tooltip and test id',
  dashboardTemplate.includes('data-testid="open-notification-center"') &&
  dashboardTemplate.includes('Notificaciones') &&
  !dashboardTemplate.includes('🔔 Notificaciones') &&
  dashboardTemplate.includes('data-testid="notification-failure-badge"') &&
  dashboardTemplate.includes('v-if="hasPermanentNotificationFailures"'));
assert('17.9 The dashboard mounts the center and forwards its outbox updates',
  CoordinatorDashboardView.components.CoordinatorNotificationCenterModal !== undefined &&
  dashboardTemplate.includes('<CoordinatorNotificationCenterModal') &&
  dashboardTemplate.includes('v-model="showNotificationModal"') &&
  dashboardTemplate.includes('@outbox-updated="handleNotificationOutboxUpdated"'));
assert('17.10 The badge shows up only when there are permanent failures',
  dashboardTemplate.includes('v-if="hasPermanentNotificationFailures"') &&
  !dashboardTemplate.includes('v-if="permanentNotificationFailures"'));

// ---------------------------------------------------------------------
// 18. T-M45-07 · Paridad Estudio Cálido en CoordinatorDashboardView
// ---------------------------------------------------------------------
console.log('\n--- 18. T-M45-07 · Tokens, VgIcon y texto limpio ---');

const dashboardSource = fs.readFileSync(new URL('../../public/assets/js/views/CoordinatorDashboardView.js', import.meta.url), 'utf8');
const emojiPattern = /[\p{Extended_Pictographic}★✕✓✗✘]/u;

assert('18.1 CoordinatorDashboardView queda sin literales hex ni emojis',
  !/#[0-9a-fA-F]{3,8}\b/.test(dashboardSource) && !emojiPattern.test(dashboardSource));
assert('18.2 La guía rápida y el cruce de furgoneta usan VgIcon',
  dashboardTemplate.includes('<VgIcon name="book-open"') &&
  dashboardTemplate.includes('<VgIcon name="package"'));
assert('18.3 El recomendado L1 usa VgIcon star y texto limpio',
  dashboardTemplate.includes('<VgIcon name="star"') &&
  dashboardTemplate.includes('#1 RECOMENDADO') &&
  !dashboardTemplate.includes('⭐'));
assert('18.4 Los niveles operativos de despacho no llevan emojis en <option>',
  dashboardTemplate.includes('<option value="L2_SAT">Nivel 2 · Técnico SAT</option>') &&
  dashboardTemplate.includes('<option value="L1_RESTOCKER">Nivel 1 · Reponedor de zona</option>'));
assert('18.5 El cruce de stock sin catálogo usa texto limpio',
  !dashboardSource.includes('ℹ️') &&
  dashboardSource.includes('Sin repuestos catalogados para este modelo/categoría'));

// Summary
console.log('\n======================================================================');
console.log(` Total Assertions: ${assertions} | Passed: ${assertions - failures} | Failed: ${failures}`);

if (failures === 0) {
  console.log(' RESULT: 100% IN GREEN. CONDITIONS T-37, T-IDM-14, T-IDM-15 AND TRAY GATING (EARS 5.5/6.4) FULFILLED SUCCESSFULLY.');
  console.log('======================================================================\n');
  process.exit(0);
} else {
  console.error(` RESULT: FAILED IN ${failures} ASSERTIONS.`);
  console.log('======================================================================\n');
  process.exit(1);
}
