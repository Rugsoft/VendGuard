/**
 * VendGuard - LocationPortalView & MachineCard Test Suite (T-34)
 * 
 * Verifies:
 * 1. Location Responsible logs in with the two site credentials, site code (SEDE-BCN-01)
 *    plus the centre access code issued by coordination (RF-01, hallazgo S-4).
 * 2. Visualizes machines in 8px radius cards (--radius-card, RNF-06).
 * 3. Clearly distinguishes between operational machines and those with active incidents (RF-02).
 * 4. Informs user that duplicate tickets are blocked on machines with open incidents (RF-02).
 * 5. Provides reopen action for machines under 48h warranty.
 * 6. Filters machines by status (All, Active Incident, Operational).
 * 7. Integrates the Refunds Desk tab for PIN-protected cash handovers (T-REF-17).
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

import { readFileSync } from 'node:fs';
import { api } from '../../public/assets/js/api.js';
import { store, clearSession, setSiteSession } from '../../public/assets/js/store.js';
import { MachineCard } from '../../public/assets/js/components/MachineCard.js';
import { IncidentReportModal } from '../../public/assets/js/components/IncidentReportModal.js';
import { SatisfactionSurveyModal } from '../../public/assets/js/components/SatisfactionSurveyModal.js';
import { LocationPortalView } from '../../public/assets/js/views/LocationPortalView.js';

const stylesSource = readFileSync(new URL('../../public/assets/css/styles.css', import.meta.url), 'utf8');
const portalSource = readFileSync(new URL('../../public/assets/js/views/LocationPortalView.js', import.meta.url), 'utf8');
const machineCardSource = readFileSync(new URL('../../public/assets/js/components/MachineCard.js', import.meta.url), 'utf8');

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
console.log(' VendGuard: Frontend Test Suite - LocationPortalView (T-34)');
console.log('======================================================================\n');

// Mock data fixtures
const mockMachines = [
  {
    id: 1,
    code: 'VEND-0101',
    model: 'Sanden Vendo G-Drink',
    machine_type: 'PERISHABLE_FOOD',
    floor_wing: 'Planta Baja - Urgencias',
    notes: 'Máquina de sándwiches y lácteos frescos',
    active_incident: null // Operational
  },
  {
    id: 2,
    code: 'VEND-0102',
    model: 'Necta Canto Touch',
    machine_type: 'HOT_DRINKS',
    floor_wing: 'Planta 1 - Sala de Espera',
    notes: 'Café en grano y solubles',
    active_incident: {
      id: 101,
      ticket_code: 'INC-2026-0042',
      status: 'EN_CURSO',
      urgency: 'HIGH',
      category: 'PAYMENT_SYSTEM',
      created_at: '2026-09-22 10:00:00'
    } // Active incident
  },
  {
    id: 3,
    code: 'VEND-0103',
    model: 'Fas Fast 1050',
    machine_type: 'SNACKS',
    floor_wing: 'Planta 2 - Cafetería de Personal',
    notes: 'Snacks y frutos secos',
    active_incident: {
      id: 99,
      ticket_code: 'INC-2026-0035',
      status: 'RESUELTA',
      urgency: 'MEDIUM',
      category: 'PRODUCT_JAM',
      created_at: '2026-09-21 15:00:00',
      resolved_at: '2026-09-22 08:00:00'
    } // Under warranty (<48h)
  }
];

// ---------------------------------------------------------------------
// TEST GROUP 1: Site Code Authentication Workflow
// ---------------------------------------------------------------------
console.log('--- Group 1: Site Code Authentication Flow (RF-01) ---');

clearSession();
assert('1.1 Initial view starts unauthenticated', store.isSiteSession === false);

// Mock api.auth.siteLogin (two credentials since S-4: site code + centre access code)
let lastSiteLoginArgs = null;
api.auth.siteLogin = async (code, accessCode) => {
  lastSiteLoginArgs = { code, accessCode };
  if (code === 'SEDE-BCN-01' && accessCode === 'K7M4P-2QX9R') {
    return {
      token: 'site_token_bcn_test',
      location: {
        id: 1,
        site_code: 'SEDE-BCN-01',
        name: 'Hospital del Mar - Edificio Central',
        address: 'Passeig Marítim 25, Barcelona',
        contact_name: 'Laura Sanitaria'
      }
    };
  }
  const err = new Error('Código o clave no reconocidos.');
  err.status = 401;
  throw err;
};

// Test unauthenticated template
assert('1.2 Unauthenticated template renders site code input', LocationPortalView.template.includes('id="site-code-input"'));
assert('1.3 Unauthenticated template renders the centre access code input (S-4)', LocationPortalView.template.includes('id="access-code-input"') && LocationPortalView.template.includes('SEDE-BCN-01'));

// Simulate login call
const viewInstance = {
  siteCodeInput: 'SEDE-BCN-01',
  accessCodeInput: 'K7M4P-2QX9R',
  loginError: '',
  isLoggingIn: false,
  loadMachines: async () => {},
  ...LocationPortalView.methods
};

await viewInstance.handleSiteLogin();

assert('1.4 handleSiteLogin() authenticates and updates store session', store.isSiteSession === true);
assert('1.5 store.state.location matches logged in site', store.state.location?.site_code === 'SEDE-BCN-01');
assert('1.6 siteCodeInput is cleared upon success', viewInstance.siteCodeInput === '');
assert('1.6.1 Both credentials reach the API (site code + access code)', lastSiteLoginArgs?.code === 'SEDE-BCN-01' && lastSiteLoginArgs?.accessCode === 'K7M4P-2QX9R');
assert('1.6.2 The access code is cleared from memory after a successful login', viewInstance.accessCodeInput === '');

// Missing centre key must fail before any request
const missingKeyInstance = {
  siteCodeInput: 'SEDE-BCN-01',
  accessCodeInput: '   ',
  loginError: '',
  isLoggingIn: false,
  loadMachines: async () => {},
  ...LocationPortalView.methods
};
lastSiteLoginArgs = null;
await missingKeyInstance.handleSiteLogin();
assert('1.7 Without the centre key the login is rejected locally and no request is sent', missingKeyInstance.loginError !== '' && lastSiteLoginArgs === null);

// A wrong key keeps the user unauthenticated and shows the generic error
clearSession();
const wrongKeyInstance = {
  siteCodeInput: 'SEDE-BCN-01',
  accessCodeInput: 'XXXXX-XXXXX',
  loginError: '',
  isLoggingIn: false,
  loadMachines: async () => {},
  ...LocationPortalView.methods
};
await wrongKeyInstance.handleSiteLogin();
assert('1.8 A rejected credential pair leaves the portal unauthenticated with an error', store.isSiteSession === false && wrongKeyInstance.loginError !== '');

// H-50-QA-11: failed login moves focus to the error alert
let loginErrorFocusCalls = 0;
const wrongKeyFocusInstance = {
  siteCodeInput: 'SEDE-BCN-01',
  accessCodeInput: 'XXXXX-XXXXX',
  loginError: '',
  isLoggingIn: false,
  loadMachines: async () => {},
  $refs: { siteLoginError: { focus: () => { loginErrorFocusCalls += 1; } } },
  $nextTick: (callback) => { callback(); return Promise.resolve(); },
  ...LocationPortalView.methods
};
await wrongKeyFocusInstance.handleSiteLogin();
assert('1.9 H-50-QA-11 failed site login focuses the error alert',
  loginErrorFocusCalls === 1 && wrongKeyFocusInstance.loginError !== '',
  `focus calls: ${loginErrorFocusCalls}`);
assert('1.10 H-50-QA-11 error alert is a programmatic focus target',
  /<div\b[^>]*v-if="loginError"[^>]*ref="siteLoginError"[^>]*tabindex="-1"[^>]*role="alert"/s.test(LocationPortalView.template));

// ---------------------------------------------------------------------
// TEST GROUP 2: MachineCard Rendering & 8px Card Radius
// ---------------------------------------------------------------------
console.log('\n--- Group 2: MachineCard 8px Container Radius and Styles (RNF-06) ---');

assert('2.1 MachineCard uses .vg-machine-card with the 12px card radius token',
  MachineCard.template.includes('vg-machine-card')
    && /\.vg-machine-card\s*\{[^}]*border-radius:\s*var\(--radius-card\)/s.test(stylesSource));
assert('2.2 MachineCard uses .vg-card container class', MachineCard.template.includes('class="vg-card vg-machine-card"'));

// Helper to evaluate MachineCard computed properties
function evalMachine(machine) {
  const instance = {
    machine,
    get activeIncident() { return MachineCard.computed.activeIncident.call(this); },
    get hasActiveIncident() { return MachineCard.computed.hasActiveIncident.call(this); },
    get isUnderWarranty() { return MachineCard.computed.isUnderWarranty.call(this); },
    get typeInfo() { return MachineCard.computed.typeInfo.call(this); },
    get cardBorderColor() { return MachineCard.computed.cardBorderColor.call(this); }
  };
  return {
    hasActiveIncident: instance.hasActiveIncident,
    isUnderWarranty: instance.isUnderWarranty,
    typeInfo: instance.typeInfo,
    cardBorderColor: instance.cardBorderColor
  };
}

// 2.3: Operational machine
const opCard = evalMachine(mockMachines[0]);
assert('2.3 Operational machine: hasActiveIncident is false', opCard.hasActiveIncident === false);
assert('2.4 Operational machine: isUnderWarranty is false', opCard.isUnderWarranty === false);
assert('2.5 Perishable food machine identified', opCard.typeInfo.isPerishable === true);

// 2.6: Active Incident machine
const activeCard = evalMachine(mockMachines[1]);
assert('2.6 Active incident machine: hasActiveIncident is true', activeCard.hasActiveIncident === true);
assert('2.7 Active incident machine: isUnderWarranty is false', activeCard.isUnderWarranty === false);
assert('2.8 Active incident machine card border uses the info token', activeCard.cardBorderColor === 'var(--color-info-border)');

// 2.9: Machine under warranty (<48h)
const warrantyCard = evalMachine(mockMachines[2]);
assert('2.9 Machine under warranty: hasActiveIncident is true', warrantyCard.hasActiveIncident === true);
assert('2.10 Machine under warranty: isUnderWarranty is true', warrantyCard.isUnderWarranty === true);
assert('2.11 Warranty machine card border uses the success token', warrantyCard.cardBorderColor === 'var(--color-success-border)');

// ---------------------------------------------------------------------
// TEST GROUP 3: Strict Prevention of Duplicates in UI (RF-02)
// ---------------------------------------------------------------------
console.log('\n--- Group 3: Prevention of Duplicates & Contextual Actions (RF-02) ---');

// Check MachineCard template conditional buttons
assert('3.1 Operational machine displays "Reportar avería" primary button', MachineCard.template.includes('Reportar avería') && MachineCard.template.includes('vg-btn-primary'));
// Módulo 10 (T-COM-14): el botón genérico de comentarios se sustituye por la
// insignia de conversación que abre el hilo del expediente (plan.md §4.2.A).
assert('3.2 Machine with active incident blocks new report and displays the "Conversación" comments badge',
  MachineCard.template.includes('vg-conversation-badge') && MachineCard.template.includes('Conversación'));
assert('3.3 Machine with active incident explains duplicate block', MachineCard.template.includes('No es posible abrir un nuevo ticket para esta máquina'));
assert('3.4 Machine under warranty provides "Reabrir incidencia" button', MachineCard.template.includes('Reabrir incidencia'));

// Check button events
let emittedCardEvents = [];
const mockCardInstance = {
  machine: mockMachines[0],
  $emit: (evt, val) => { emittedCardEvents.push({ evt, val }); }
};

MachineCard.methods.handleReportClick.call(mockCardInstance);
assert('3.5 Clicking report button emits "report" event with machine data', emittedCardEvents.some(e => e.evt === 'report' && e.val.id === 1));

emittedCardEvents = [];
mockCardInstance.machine = mockMachines[1];
MachineCard.methods.handleOpenComments.call(mockCardInstance);
assert('3.6 Clicking the comments badge emits "open-comments" event with machine data', emittedCardEvents.some(e => e.evt === 'open-comments' && e.val.id === 2));

emittedCardEvents = [];
mockCardInstance.machine = mockMachines[2];
MachineCard.methods.handleReopenClick.call(mockCardInstance);
assert('3.7 Clicking reopen button emits "reopen" event with machine data', emittedCardEvents.some(e => e.evt === 'reopen' && e.val.id === 3));

// ---------------------------------------------------------------------
// TEST GROUP 4: LocationPortalView Filtering and Grid
// ---------------------------------------------------------------------
console.log('\n--- Group 4: LocationPortalView Filtering & Responsive Grid ---');

const portalInstance = {
  machines: mockMachines,
  activeFilter: 'all',
  ...LocationPortalView.computed
};

// 4.1: Filter 'all'
let filtered = LocationPortalView.computed.filteredMachines.call(portalInstance);
assert('4.1 Filter "all" returns all 3 machines', filtered.length === 3);
assert('4.2 totalCount is 3', LocationPortalView.computed.totalCount.call(portalInstance) === 3);

// 4.2: Filter 'incident'
portalInstance.activeFilter = 'incident';
filtered = LocationPortalView.computed.filteredMachines.call(portalInstance);
assert('4.2 Filter "incident" returns 2 machines with active or warranty incident', filtered.length === 2);
assert('4.3 incidentCount is 2', LocationPortalView.computed.incidentCount.call(portalInstance) === 2);

// 4.3: Filter 'operational'
portalInstance.activeFilter = 'operational';
filtered = LocationPortalView.computed.filteredMachines.call(portalInstance);
assert('4.4 Filter "operational" returns 1 machine', filtered.length === 1 && filtered[0].id === 1);
assert('4.5 operationalCount is 1', LocationPortalView.computed.operationalCount.call(portalInstance) === 1);

// 4.6: Responsive grid template verification
assert('4.6 Template defines responsive CSS grid with minmax(280px, 1fr)', LocationPortalView.template.includes('repeat(auto-fill, minmax(280px, 1fr))'));
assert('4.7 Template renders MachineCard components with event listeners', LocationPortalView.template.includes('<MachineCard') && LocationPortalView.template.includes('@report="onReport"'));

// ---------------------------------------------------------------------
// TEST GROUP 5: Refunds Desk Tab Integration (RF-REF-06, T-REF-17)
// ---------------------------------------------------------------------
console.log('\n--- Group 5: Refunds Desk Tab Integration (RF-REF-06) ---');

assert('5.1 Portal registers the LocationRefundsTab component', Boolean(LocationPortalView.components.LocationRefundsTab));
assert('5.2 Portal exposes the "Reintegros" section tab',
  LocationPortalView.template.includes("setPortalTab('refunds')") && LocationPortalView.template.includes('Reintegros'));
assert('5.3 The refunds section renders the anonymized refunds component',
  LocationPortalView.template.includes("activePortalTab === 'refunds'") && LocationPortalView.template.includes('<LocationRefundsTab'));

const tabState = { activePortalTab: 'machines' };
LocationPortalView.methods.setPortalTab.call(tabState, 'refunds');
assert('5.4 setPortalTab("refunds") activates the refunds section', tabState.activePortalTab === 'refunds');

assert('5.5 The portal tab bar is a single-line scroll strip with clean labels',
  LocationPortalView.template.includes('class="vg-location-portal-tabs"')
    && LocationPortalView.template.includes('Máquinas e Incidencias')
    && LocationPortalView.template.includes('Control Higiénico y Certificados')
    && LocationPortalView.template.includes('Reintegros')
    && LocationPortalView.template.includes('Histórico y Albaranes')
    && /\.vg-location-portal-tabs\s*\{[^}]*overflow-x:\s*auto/s.test(stylesSource));
assert('5.6 Portal tab buttons keep their intrinsic width and one-line labels',
  /\.vg-location-portal-tabs \.vg-btn\s*\{[^}]*flex:\s*0 0 auto[^}]*white-space:\s*nowrap/s.test(stylesSource));

// ---------------------------------------------------------------------
// TEST GROUP 6: Optional Informant Mailbox on the Report Form (RF-02.2)
// ---------------------------------------------------------------------
console.log('\n--- Group 6: Optional Informant Mailbox (RF-02.2, RF-02.3) ---');

assert('6.1 The portal mounts the report form that carries the optional mailbox field',
  Boolean(LocationPortalView.components.IncidentReportModal) &&
  LocationPortalView.template.includes('<IncidentReportModal') &&
  IncidentReportModal.template.includes('Correo electrónico para notificaciones (opcional)'));
assert('6.2 The portal hands its own official mailbox to the form for the copy notice',
  LocationPortalView.template.includes(':official-contact-email="(location && location.contact_email) || \'\'"'));
assert('6.3 The report form keeps the mailbox optional and validates it before sending',
  IncidentReportModal.props.officialContactEmail.type === String &&
  IncidentReportModal.template.includes('data-testid="reporter-email-input"') &&
  IncidentReportModal.template.includes('data-testid="reporter-email-error"'));

// ---------------------------------------------------------------------
// TEST GROUP 7: Deep link from the tracking email (?site=...&ticket=...)
// ---------------------------------------------------------------------
console.log('\n--- Group 7: Deep Link del Correo de Seguimiento (Portal de Sede) ---');

assert('7.1 The portal declares the initial site code prop',
  LocationPortalView.props.initialSiteCode.type === String &&
  LocationPortalView.props.initialSiteCode.default === '');
assert('7.2 The portal declares the initial ticket code prop',
  LocationPortalView.props.initialTicketCode.type === String &&
  LocationPortalView.props.initialTicketCode.default === '');

const prefillState = { initialSiteCode: 'sede-bcn-02', siteCodeInput: '' };
LocationPortalView.created.call(prefillState);
assert('7.3 created() pre-fills the site code in upper case', prefillState.siteCodeInput === 'SEDE-BCN-02');

const noDeepLinkState = { initialSiteCode: '', siteCodeInput: '' };
LocationPortalView.created.call(noDeepLinkState);
assert('7.4 Without a deep link the field stays empty', noDeepLinkState.siteCodeInput === '');

let openedTickets = [];
const deepLinkState = {
  machines: mockMachines,
  initialTicketCode: 'INC-2026-0042',
  deepLinkHandled: false,
  onOpenComments: (machine) => { openedTickets.push(machine.id); }
};
LocationPortalView.methods.openDeepLinkedIncident.call(deepLinkState);
assert('7.5 The cited ticket opens its conversation thread once authenticated',
  openedTickets.length === 1 && openedTickets[0] === 2 && deepLinkState.deepLinkHandled === true);

LocationPortalView.methods.openDeepLinkedIncident.call(deepLinkState);
assert('7.6 Closing the thread does not reopen it on the next list refresh', openedTickets.length === 1);

const unknownTicketState = {
  machines: mockMachines,
  initialTicketCode: 'INC-1999-000001',
  deepLinkHandled: false,
  onOpenComments: () => { openedTickets.push('unexpected'); }
};
LocationPortalView.methods.openDeepLinkedIncident.call(unknownTicketState);
assert('7.7 An unknown ticket opens nothing and keeps the flag untouched',
  unknownTicketState.deepLinkHandled === false && openedTickets.length === 1);
assert('7.8 The machine list triggers the deep link resolution after loading',
  LocationPortalView.methods.loadMachines.toString().includes('openDeepLinkedIncident'));

// ---------------------------------------------------------------------
// TEST GROUP 8: Post-resolution satisfaction survey (RF-05.1–05.5, R3)
// ---------------------------------------------------------------------
console.log('\n--- Group 8: Post-resolution satisfaction survey (RF-05.1–05.5) ---');

const pendingEpisode = {
  incident_id: 42,
  ticket_code: 'INC-2026-0042',
  machine_code: 'VEND-0101',
  machine_model: 'Sanden Vendo G-Drink',
  resolved_at: '2026-07-01T09:30:00+00:00'
};

const secondPendingEpisode = {
  incident_id: 43,
  ticket_code: 'INC-2026-0043',
  machine_code: 'VEND-0102',
  machine_model: 'Necta Canto Touch',
  resolved_at: '2026-07-02T11:00:00+00:00'
};

/**
 * Fake `this` for the survey slice with the real methods wired together.
 */
function createSurveyState(overrides = {}) {
  const state = {
    isAuthenticated: true,
    pendingSurveys: [],
    pendingSurveyTotal: 0,
    isLoadingSurveys: false,
    showSurveyModal: false,
    ...overrides
  };

  for (const name of ['loadPendingSurveys', 'openSurveyModal', 'closeSurveyModal', 'onSurveySubmitted']) {
    state[name] = LocationPortalView.methods[name].bind(state);
  }

  return state;
}

async function withPendingSurveys(stub, run) {
  const original = api.satisfaction.getPending;
  api.satisfaction.getPending = stub;
  try {
    return await run();
  } finally {
    api.satisfaction.getPending = original;
  }
}

assert('8.1 Portal registers the SatisfactionSurveyModal component',
  LocationPortalView.components.SatisfactionSurveyModal === SatisfactionSurveyModal);

const portalData = LocationPortalView.data();
assert('8.2 Portal state starts with no pending surveys and the modal closed',
  Array.isArray(portalData.pendingSurveys) && portalData.pendingSurveys.length === 0
    && portalData.pendingSurveyTotal === 0 && portalData.showSurveyModal === false
    && portalData.isLoadingSurveys === false);

assert('8.3 Notice reads "Tiene 3 servicios por valorar"',
  LocationPortalView.computed.surveyNotice.call({ pendingSurveyTotal: 3 }) === 'Tiene 3 servicios por valorar');
assert('8.4 The notice uses the singular for a single service',
  LocationPortalView.computed.surveyNotice.call({ pendingSurveyTotal: 1 }) === 'Tiene 1 servicio por valorar');
assert('8.5 No notice when nothing is pending',
  LocationPortalView.computed.surveyNotice.call({ pendingSurveyTotal: 0 }) === '');
assert('8.6 The notice shows the real total above the 20 episode cap',
  LocationPortalView.computed.surveyNotice.call({ pendingSurveyTotal: 25 }) === 'Tiene 25 servicios por valorar');

// 8.7: the first load populates the notice but does not interrupt the portal
let surveyState = createSurveyState();
await withPendingSurveys(async () => ({
  items: [pendingEpisode, secondPendingEpisode],
  pending_total: 25
}), async () => {
  await surveyState.loadPendingSurveys();
});

assert('8.7 The pending list and the real total are stored',
  surveyState.pendingSurveys.length === 2 && surveyState.pendingSurveyTotal === 25);
assert('8.8 The first authenticated load leaves the modal closed',
  surveyState.showSurveyModal === false);
assert('8.9 The loading flag is released', surveyState.isLoadingSurveys === false);

// 8.10: R3 — closing it does not reopen on a later list refresh
surveyState.closeSurveyModal();
assert('8.10 Closing hides the modal', surveyState.showSurveyModal === false);

await withPendingSurveys(async () => ({
  items: [pendingEpisode, secondPendingEpisode],
  pending_total: 25
}), async () => {
  await surveyState.loadPendingSurveys();
});

assert('8.11 A later refresh does not reopen the modal',
  surveyState.showSurveyModal === false && surveyState.pendingSurveyTotal === 25);

surveyState.openSurveyModal();
assert('8.12 The persistent notice reopens it on demand', surveyState.showSurveyModal === true);

// 8.13: submitting one valuation advances the list and the total
surveyState = createSurveyState({ showSurveyModal: true });
let pendingCalls = 0;
await withPendingSurveys(async () => {
  pendingCalls++;
  return pendingCalls === 1
    ? { items: [pendingEpisode, secondPendingEpisode], pending_total: 2 }
    : { items: [secondPendingEpisode], pending_total: 1 };
}, async () => {
  await surveyState.loadPendingSurveys();
  await surveyState.onSurveySubmitted({ incidentId: 42, alreadySubmitted: false });
});

assert('8.13 The submitted episode leaves the local list',
  surveyState.pendingSurveys.length === 1 && surveyState.pendingSurveys[0].incident_id === 43);
assert('8.14 The total is refreshed from the server', surveyState.pendingSurveyTotal === 1);
assert('8.15 The modal stays open for the next episode', surveyState.showSurveyModal === true);

// 8.16: the last valuation leaves the modal in its empty state
surveyState = createSurveyState({ showSurveyModal: true });
await withPendingSurveys(async () => ({ items: [], pending_total: 0 }), async () => {
  await surveyState.onSurveySubmitted({ incidentId: 42, alreadySubmitted: false });
});

assert('8.16 An empty pending list leaves no notice',
  surveyState.pendingSurveys.length === 0 && surveyState.pendingSurveyTotal === 0
    && LocationPortalView.computed.surveyNotice.call(surveyState) === '');

// 8.17: a failing survey fetch never breaks the portal
surveyState = createSurveyState({ pendingSurveyTotal: 4 });
let surveyThrew = false;
await withPendingSurveys(async () => { throw new Error('500'); }, async () => {
  try {
    await surveyState.loadPendingSurveys();
  } catch (error) {
    surveyThrew = true;
  }
});

assert('8.17 A survey fetch failure is swallowed', surveyThrew === false);
assert('8.18 A survey fetch failure clears the stale notice',
  surveyState.pendingSurveys.length === 0 && surveyState.pendingSurveyTotal === 0 && surveyState.showSurveyModal === false);

// 8.19: unauthenticated portal does not call the API
surveyState = createSurveyState({ isAuthenticated: false });
let unauthCalls = 0;
await withPendingSurveys(async () => { unauthCalls++; return { items: [], pending_total: 0 }; }, async () => {
  await surveyState.loadPendingSurveys();
});
assert('8.19 No pending fetch without an authenticated site', unauthCalls === 0);

// 8.20: template wiring
assert('8.20 The persistent notice lives in the machines tab',
  LocationPortalView.template.includes('data-testid="location-portal-survey-notice"')
    && LocationPortalView.template.includes('{{ surveyNotice }}'));
assert('8.21 The notice reopens the modal through its button',
  LocationPortalView.template.includes('@click="openSurveyModal"'));
assert('8.22 The modal receives the episodes, the loading flag and both listeners',
  LocationPortalView.template.includes('<SatisfactionSurveyModal')
    && LocationPortalView.template.includes(':episodes="pendingSurveys"')
    && LocationPortalView.template.includes(':loading="isLoadingSurveys"')
    && LocationPortalView.template.includes('@submitted="onSurveySubmitted"')
    && LocationPortalView.template.includes('@closed="closeSurveyModal"'));
assert('8.23 mounted() looks up the pending surveys of an authenticated site',
  LocationPortalView.mounted.toString().includes('loadPendingSurveys'));
assert('8.24 A new site login loads the pending list without opening the modal',
  LocationPortalView.methods.handleSiteLogin.toString().includes('loadPendingSurveys')
    && !LocationPortalView.methods.handleSiteLogin.toString().includes('autoOpen'));
assert('8.25 A valuation refreshes the pending list',
  LocationPortalView.methods.onSurveySubmitted.toString().includes('loadPendingSurveys'));
assert('8.26 Pending loads never open the survey automatically',
  !LocationPortalView.methods.loadPendingSurveys.toString().includes('autoOpen')
    && !LocationPortalView.methods.loadPendingSurveys.toString().includes('showSurveyModal = true'));
assert('8.27 Mounting the portal does not pass an auto-open option',
  !LocationPortalView.mounted.toString().includes('autoOpen'));

// ---------------------------------------------------------------------
// TEST GROUP 9: «Estudio Cálido» editorial site portal & cards (T-M46-03)
// ---------------------------------------------------------------------
console.log('\n--- Group 9: Estudio Cálido migration (T-M46-03) ---');

const hexLiteral = /#[0-9a-fA-F]{3,8}\b/;
const emojiLiteral = /\p{Extended_Pictographic}|★|✕|✓|✗|✘/u;
const portalTemplate = LocationPortalView.template;
const cardTemplate = MachineCard.template;

assert('9.1 LocationPortalView has zero hex colors and zero emojis',
  !hexLiteral.test(portalSource) && !emojiLiteral.test(portalSource));
assert('9.2 MachineCard has zero hex colors and zero emojis',
  !hexLiteral.test(machineCardSource) && !emojiLiteral.test(machineCardSource));
assert('9.3 Both components register VgIcon and render line icons',
  Boolean(LocationPortalView.components.VgIcon)
    && Boolean(MachineCard.components.VgIcon)
    && portalTemplate.includes('<VgIcon')
    && cardTemplate.includes('<VgIcon'));

assert('9.4 State A login keeps the guide link with VgIcon book-open',
  portalTemplate.includes('data-testid="link-role-guide-login-sede"')
    && portalTemplate.includes('<VgIcon name="book-open"')
    && portalTemplate.includes('guia_rapida_por_rol_a4.html#guia-sede'));

assert('9.5 Single header drops btn-role-guide-location and keeps iconized status action',
  !portalTemplate.includes('btn-role-guide-location')
    && portalTemplate.includes('data-testid="location-portal-sla-tier"')
    && portalTemplate.includes('<VgIcon name="map-pin"')
    && portalTemplate.includes('<VgIcon name="refresh-cw"')
    && portalTemplate.includes('Actualizar estado'));

assert('9.6 Four section tabs use vg-btn-tab with active class and VgIcon',
  portalTemplate.includes('class="vg-btn vg-btn-tab"')
    && portalTemplate.includes("'vg-btn-tab-active': activePortalTab === 'machines'")
    && portalTemplate.includes("'vg-btn-tab-active': activePortalTab === 'sanitary'")
    && portalTemplate.includes("'vg-btn-tab-active': activePortalTab === 'refunds'")
    && portalTemplate.includes("'vg-btn-tab-active': activePortalTab === 'history'")
    && portalTemplate.includes('<VgIcon name="clipboard"')
    && portalTemplate.includes('<VgIcon name="shield-check"')
    && portalTemplate.includes('<VgIcon name="coins"')
    && portalTemplate.includes('<VgIcon name="clock"'));

assert('9.7 Q4/E1 refresh error is inline with loaded machines and full only when the park is empty',
  /v-if="machinesError && machines\.length > 0"/.test(portalTemplate)
    && /v-else-if="machinesError && machines\.length === 0"/.test(portalTemplate)
    && portalTemplate.includes('data-testid="location-portal-inline-error"')
    && portalTemplate.includes('role="alert"')
    && /data-testid="location-portal-inline-error"[\s\S]{0,900}@click="loadMachines"/.test(portalTemplate));

assert('9.8 Q8 empty state uses .vg-empty-state and offers clear filter only when machines exist',
  /class="vg-empty-state"/.test(portalTemplate)
    && /v-if="totalCount > 0"[\s\S]{0,500}data-testid="btn-clear-machines-filter"/.test(portalTemplate)
    && /data-testid="btn-clear-machines-filter"[^>]*@click="setFilter\('all'\)"/.test(portalTemplate));

const filterState = { activeFilter: 'incident' };
LocationPortalView.methods.setFilter.call(filterState, 'all');
assert('9.9 Clear machines filter returns to all machines', filterState.activeFilter === 'all');

const previousGetMachines = api.locations.getMachines;
let failedRequests = 0;
api.locations.getMachines = async () => {
  failedRequests++;
  throw new Error('Sin conexión con la sede');
};
setSiteSession(
  { id: 1, site_code: 'SEDE-BCN-01', name: 'Hospital del Mar - Edificio Central', address: 'Passeig Marítim 25, Barcelona' },
  'site_token_bcn_test'
);
const inlineErrorState = {
  location: store.state.location,
  machines: mockMachines.slice(),
  activeFilter: 'incident',
  isLoadingMachines: false,
  machinesError: ''
};
for (const [name, fn] of Object.entries(LocationPortalView.methods)) {
  if (typeof fn === 'function') {
    inlineErrorState[name] = fn.bind(inlineErrorState);
  }
}
await inlineErrorState.loadMachines();
assert('9.10 Q4/E1 failed refresh keeps loaded machines and active filter with inline error',
  failedRequests === 1
    && inlineErrorState.machines.length === mockMachines.length
    && inlineErrorState.activeFilter === 'incident'
    && inlineErrorState.machinesError === 'Sin conexión con la sede'
    && inlineErrorState.isLoadingMachines === false,
  `requests=${failedRequests}, machines=${inlineErrorState.machines.length}, error=${inlineErrorState.machinesError}`);
api.locations.getMachines = previousGetMachines;
clearSession();

function buildContractCard(machine) {
  const instance = { machine };
  for (const key of ['activeIncident', 'hasActiveIncident', 'isUnderWarranty', 'isPendingInfo', 'isCriticalUrgencyActive', 'isSanitaryQuarantine', 'isBlockedNoAccess', 'typeInfo', 'cardBorderColor', 'accentClass']) {
    if (MachineCard.computed[key]) {
      Object.defineProperty(instance, key, { get: () => MachineCard.computed[key].call(instance) });
    }
  }
  return instance;
}

assert('9.11 MachineCard cardBorderColor is deterministic and token-only per state',
  buildContractCard(mockMachines[0]).cardBorderColor === 'var(--color-hairline)'
    && buildContractCard(mockMachines[1]).cardBorderColor === 'var(--color-info-border)'
    && buildContractCard({ id: 90, code: 'VEND-0090', active_incident: { id: 900, status: 'IN_PROGRESS', urgency: 'CRITICAL' } }).cardBorderColor === 'var(--color-urgency-critical)'
    && buildContractCard({ id: 91, code: 'VEND-0091', active_incident: { id: 901, status: 'PENDING_INFO' } }).cardBorderColor === 'var(--color-warning-text)'
    && buildContractCard(mockMachines[2]).cardBorderColor === 'var(--color-success-border)'
    && buildContractCard({ id: 92, code: 'VEND-0092', is_blocked_no_access: true, active_incident: null }).cardBorderColor === 'var(--color-urgency-critical)'
    && buildContractCard({ id: 93, code: 'VEND-0093', sanitary_status: 'QUARANTINE', active_incident: null }).cardBorderColor === 'var(--color-urgency-critical)');

assert('9.12 MachineCard binds its lateral accent class by state',
  buildContractCard(mockMachines[0]).accentClass === ''
    && buildContractCard(mockMachines[1]).accentClass === 'vg-machine-card--accent-info'
    && buildContractCard({ id: 94, code: 'VEND-0094', active_incident: { id: 902, status: 'IN_PROGRESS', urgency: 'CRITICAL' } }).accentClass === 'vg-machine-card--accent-critical'
    && buildContractCard({ id: 95, code: 'VEND-0095', active_incident: { id: 903, status: 'PENDING_INFO' } }).accentClass === 'vg-machine-card--accent-warning'
    && buildContractCard(mockMachines[2]).accentClass === 'vg-machine-card--accent-success'
    && buildContractCard({ id: 96, code: 'VEND-0096', sanitary_status: 'QUARANTINE', active_incident: null }).accentClass === 'vg-machine-card--accent-critical');

assert('9.13 MachineCard typeInfo maps to VG icon names and neutral fallback',
  opCard.typeInfo.vgIcon === 'snowflake'
    && buildContractCard({ id: 97, code: 'VEND-0097', machine_type: 'HOT_DRINKS' }).typeInfo.vgIcon === 'coffee'
    && buildContractCard({ id: 98, code: 'VEND-0098', machine_type: 'UNKNOWN' }).typeInfo.vgIcon === 'layout-grid'
    && machineCardSource.includes('MACHINE_TYPE_VG_ICONS'));

assert('9.14 MachineCard template uses VgIcon markers and preserves contract testids',
  cardTemplate.includes('<VgIcon :name="typeInfo.vgIcon"')
    && cardTemplate.includes('<VgIcon name="map-pin"')
    && cardTemplate.includes('<VgIcon name="thermometer"')
    && cardTemplate.includes('<VgIcon name="pause-circle"')
    && cardTemplate.includes('<VgIcon name="message-square"')
    && cardTemplate.includes('<VgIcon name="building"')
    && cardTemplate.includes('<VgIcon name="ban"')
    && cardTemplate.includes('<VgIcon name="file-text"')
    && cardTemplate.includes('<VgIcon name="rotate-ccw"')
    && cardTemplate.includes('v-else-if="!isSanitaryQuarantine"')
    && cardTemplate.includes('machine-card-sanitary-quarantine-banner')
    && cardTemplate.includes('machine-card-pending-info-banner')
    && cardTemplate.includes('machine-card-blocked-banner')
    && cardTemplate.includes('machine-card-opportunistic-notice')
    && cardTemplate.includes('btn-machine-previous-sheet')
    && cardTemplate.includes('machine-card-comments-badge')
    && cardTemplate.includes('machine-card-comments-count'));

assert('9.15 LocationPortalView promueve el login y el nombre de sede a <h1> (M50, RF-02.4)',
  /<h1 style="font-family: var\(--font-display\); font-size: 22px; font-weight: 700; color: var\(--color-ink\); margin: 0;">\s*Portal del Responsable\s*<\/h1>/.test(LocationPortalView.template) &&
  LocationPortalView.template.includes('<h1 class="vg-location-portal-header__name" style="font-family: var(--font-display); font-size: 20px; font-weight: 700; color: var(--color-ink); margin: 0;">') &&
  !LocationPortalView.template.includes('<h2 style="font-family: var(--font-display); font-size: 22px; font-weight: 700; color: var(--color-ink); margin: 0;">') &&
  !LocationPortalView.template.includes('<h2 class="vg-location-portal-header__name"'));

assert('9.16 MachineCard usa <h3> para el código de máquina y elimina el salto h2 → h4 (M50, RF-02.4)',
  cardTemplate.includes('<h3') &&
  cardTemplate.includes('</h3>') &&
  !cardTemplate.includes('<h4') &&
  !cardTemplate.includes('</h4>'));

// Summary
console.log('\n======================================================================');
console.log(` Total Assertions: ${assertions} | Passed: ${assertions - failures} | Failed: ${failures}`);

if (failures === 0) {
  console.log(' RESULT: 100% IN GREEN. CONDITION T-34 FULFILLED SUCCESSFULLY.');
  console.log('======================================================================\n');
  process.exit(0);
} else {
  console.error(` RESULT: FAILED IN ${failures} ASSERTIONS.`);
  console.log('======================================================================\n');
  process.exit(1);
}
