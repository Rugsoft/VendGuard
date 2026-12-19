/**
 * VendGuard - Site Sanitary Components & Certificates Test Suite (T-PREV-22)
 * 
 * Verifies:
 * 1. SiteSanitaryStatusTab: Semaphores, counts, filtering, and quarantine alert (RF-PREV-06).
 * 2. SanitaryCertificateModal: A4 print layout, operator code display, strict privacy without DNI/phone (RF-PREV-07, RNF-03, Art. V.4).
 * 3. SiteGlobalCertificateModal: Consolidated breakdown and CONDICIONADO verdict when machines are in quarantine (RF-PREV-07, EARS 7.2).
 * 4. LocationPortalView integration: Portal section tabs and modal triggers.
 * 
 * Dogma Vanilla: Pure JavaScript ESM (Node.js).
 * Dualismo Lingüístico: Test in English; UI assertions in Spanish.
 */

// Mock browser globals for Node ESM environment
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

let printInvoked = false;
globalThis.window = {
  print: () => { printInvoked = true; }
};
const documentListeners = new Map();
globalThis.document = {
  addEventListener(type, handler) {
    if (!documentListeners.has(type)) documentListeners.set(type, new Set());
    documentListeners.get(type).add(handler);
  },
  removeEventListener(type, handler) {
    documentListeners.get(type)?.delete(handler);
  }
};
function resetDocumentListeners() {
  documentListeners.clear();
}
function countHex(source) {
  return (source.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length;
}
function countEmoji(source) {
  return (source.match(/\p{Extended_Pictographic}|\uFE0F/gu) || []).length;
}

import { readFileSync } from 'node:fs';
import { api } from '../../public/assets/js/api.js';
import { SiteSanitaryStatusTab } from '../../public/assets/js/components/SiteSanitaryStatusTab.js';
import { SanitaryCertificateModal } from '../../public/assets/js/components/SanitaryCertificateModal.js';
import { SiteGlobalCertificateModal } from '../../public/assets/js/components/SiteGlobalCertificateModal.js';
import { LocationPortalView } from '../../public/assets/js/views/LocationPortalView.js';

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
console.log(' VendGuard: Frontend Test Suite - Site Sanitary & Certificates (T-PREV-22)');
console.log('======================================================================\n');

// Mock fixtures
const mockSanitaryStatus = {
  location: {
    site_code: 'SEDE-BCN-01',
    name: 'Hospital del Mar - Edificio Central',
    address: 'Passeig Marítim 25, Barcelona'
  },
  global_status: 'CONDICIONADO',
  has_quarantine_or_expired: true,
  machines: [
    {
      code: 'VEND-0101',
      model: 'Sanden Vendo G-Drink',
      floor_wing: 'Planta Baja - Urgencias',
      machine_type: 'PERISHABLE_FOOD',
      semaphore: 'QUARANTINE',
      last_inspection_date: '2026-09-27T10:30:00Z',
      last_temperature_celsius: 6.8,
      valid_until: null,
      certificate_status: 'SUSPENDED',
      notice: 'En cuarentena por revisión térmica (> 4.0 °C). No apta para consumo.'
    },
    {
      code: 'VEND-0102',
      model: 'Necta Canto Touch',
      floor_wing: 'Planta 1 - Sala Médica',
      machine_type: 'HOT_DRINKS',
      semaphore: 'GREEN',
      last_inspection_date: '2026-09-20T09:00:00Z',
      last_temperature_celsius: null,
      valid_until: '2026-10-20',
      certificate_status: 'VALID',
      notice: null
    },
    {
      code: 'VEND-0103',
      model: 'Fas Fast 1050',
      floor_wing: 'Planta 2 - Cafetería',
      machine_type: 'SNACKS',
      semaphore: 'YELLOW',
      last_inspection_date: '2026-08-30T11:00:00Z',
      last_temperature_celsius: null,
      valid_until: '2026-09-30',
      certificate_status: 'VALID',
      notice: null
    },
    {
      code: 'VEND-0104',
      model: 'Bianchi Vending',
      floor_wing: 'Planta 3 - Descanso',
      machine_type: 'COLD_DRINKS',
      semaphore: 'RED',
      last_inspection_date: '2026-08-15T08:00:00Z',
      last_temperature_celsius: 5.2,
      valid_until: '2026-09-15',
      certificate_status: 'EXPIRED',
      notice: 'Inspección periódica vencida.'
    }
  ]
};

const mockIndividualCertificate = {
  certificate_code: 'CERT-2026-0142',
  status: 'VALID',
  machine: {
    code: 'VEND-0102',
    model: 'Necta Canto Touch',
    serial_number: 'SN-77889900',
    machine_type: 'HOT_DRINKS'
  },
  location: {
    name: 'Hospital del Mar - Edificio Central',
    address: 'Passeig Marítim 25, Barcelona'
  },
  inspector: {
    name: 'Jordi Técnico Oficial',
    operator_code: 'OP-02'
  },
  inspection_date: '2026-09-20T09:00:00Z',
  valid_until: '2026-10-20',
  temperature_measured: null,
  result: 'CONFORME',
  inspected_items: [
    { item: 'Caldera y Circuito Hidráulico', status: 'CONFORME' },
    { item: 'Desinfección de Batidores', status: 'CONFORME' },
    { item: 'Filtro de Purificación', status: 'CONFORME' }
  ]
};

const mockGlobalCertificate = {
  global_certificate_code: 'SEDE-BCN-01-SAN-2026-09',
  location: {
    site_code: 'SEDE-BCN-01',
    name: 'Hospital del Mar - Edificio Central',
    address: 'Passeig Marítim 25, Barcelona'
  },
  issue_date: '2026-09-27T17:15:00Z',
  global_verdict: 'CONDICIONADO',
  verdict_explanation: 'El centro dispone de 1 máquina en cuarentena sanitaria (VEND-0101) sujeta a subsanación técnica obligatoria.',
  machines_breakdown: [
    {
      code: 'VEND-0101',
      machine_type: 'PERISHABLE_FOOD',
      floor_wing: 'Planta Baja - Urgencias',
      verdict: 'NO_CONFORME',
      quarantine: true,
      detail: 'Rotura térmica (6.8 °C). Expediente correctivo activo.'
    },
    {
      code: 'VEND-0102',
      machine_type: 'HOT_DRINKS',
      floor_wing: 'Planta 1 - Sala Médica',
      verdict: 'CONFORME',
      quarantine: false,
      detail: 'Inspección vigente hasta 2026-10-20.'
    }
  ]
};

// ---------------------------------------------------------------------
// TEST GROUP 1: SiteSanitaryStatusTab Component
// ---------------------------------------------------------------------
console.log('--- Group 1: SiteSanitaryStatusTab Semaphores and State (RF-PREV-06) ---');

function createSanitaryTabInstance() {
  const instance = {
    ...SiteSanitaryStatusTab.data(),
    ...SiteSanitaryStatusTab.methods,
    get location() { return SiteSanitaryStatusTab.computed.location.call(this); },
    get globalStatus() { return SiteSanitaryStatusTab.computed.globalStatus.call(this); },
    get hasQuarantineOrExpired() { return SiteSanitaryStatusTab.computed.hasQuarantineOrExpired.call(this); },
    get isConformeConObservaciones() { return SiteSanitaryStatusTab.computed.isConformeConObservaciones.call(this); },
    get machines() { return SiteSanitaryStatusTab.computed.machines.call(this); },
    get counts() { return SiteSanitaryStatusTab.computed.counts.call(this); },
    get filteredMachines() { return SiteSanitaryStatusTab.computed.filteredMachines.call(this); }
  };
  return instance;
}

const tab = createSanitaryTabInstance();

// Mock API call
api.site.getSanitaryStatus = async () => mockSanitaryStatus;

await tab.loadStatus();
assert('1.1 tab loads sanitary status from api.site.getSanitaryStatus', tab.statusData !== null);
assert('1.2 globalStatus is CONDICIONADO', tab.globalStatus === 'CONDICIONADO');
assert('1.3 hasQuarantineOrExpired is true', tab.hasQuarantineOrExpired === true);
assert('1.4 counts.total is 4', tab.counts.total === 4);
assert('1.5 counts.quarantine is 1', tab.counts.quarantine === 1);
assert('1.6 counts.green is 1', tab.counts.green === 1);
assert('1.7 counts.yellow is 1', tab.counts.yellow === 1);
assert('1.8 counts.red is 1', tab.counts.red === 1);

// Test filter 'all'
tab.setFilter('all');
assert('1.9 filteredMachines with "all" returns 4 machines', tab.filteredMachines.length === 4);

// Test filter 'quarantine_expired'
tab.setFilter('quarantine_expired');
assert('1.10 filteredMachines with "quarantine_expired" returns 2 machines (QUARANTINE and RED)', tab.filteredMachines.length === 2);
assert('1.11 filtered machines are VEND-0101 and VEND-0104', tab.filteredMachines.some(m => m.code === 'VEND-0101') && tab.filteredMachines.some(m => m.code === 'VEND-0104'));

// Test filter 'valid'
tab.setFilter('valid');
assert('1.12 filteredMachines with "valid" returns 2 machines (GREEN and YELLOW)', tab.filteredMachines.length === 2);

// Test search query
tab.setFilter('all');
tab.searchQuery = 'canto';
assert('1.13 search query filters matching model', tab.filteredMachines.length === 1 && tab.filteredMachines[0].code === 'VEND-0102');
tab.searchQuery = '';

// Test getSemaphoreBadge / getSemaphoreMeta helpers (M46 QA-12)
const qBadge = tab.getSemaphoreBadge('QUARANTINE');
assert('1.14 QUARANTINE semaphore badge uses ban VgIcon and error tokens', qBadge.vgIcon === 'ban' && qBadge.label.includes('CUARENTENA') && qBadge.bg === 'var(--color-error-bg)');
const gBadge = tab.getSemaphoreBadge('GREEN');
assert('1.15 GREEN semaphore badge uses check-circle VgIcon and VIGENTE label', gBadge.vgIcon === 'check-circle' && gBadge.label === 'VIGENTE' && gBadge.bg === 'var(--color-success-bg)');
const hasSemaphoreMeta = typeof tab.getSemaphoreMeta === 'function';
const pauseMeta = hasSemaphoreMeta ? tab.getSemaphoreMeta('SEASONAL_PAUSE') : {};
const unknownMeta = hasSemaphoreMeta ? tab.getSemaphoreMeta('ESTADO_RARO') : {};
assert('1.15b getSemaphoreMeta maps SEASONAL_PAUSE and unknown semaphores to neutral tokens', hasSemaphoreMeta && pauseMeta.vgIcon === 'pause-circle' && pauseMeta.bg === 'var(--color-surface-1)' && pauseMeta.color === 'var(--color-ink-secondary)' && unknownMeta.vgIcon === 'info' && unknownMeta.bg === 'var(--color-surface-1)' && unknownMeta.color === 'var(--color-ink-secondary)', JSON.stringify({ pauseMeta, unknownMeta }));
const pendingYellowMeta = hasSemaphoreMeta ? tab.getSemaphoreMeta('YELLOW', { certificate_status: null }) : {};
const expiringYellowMeta = hasSemaphoreMeta ? tab.getSemaphoreMeta('YELLOW', { certificate_status: 'VALID' }) : {};
const defaultYellowMeta = hasSemaphoreMeta ? tab.getSemaphoreMeta('YELLOW') : {};
assert('1.15c getSemaphoreMeta labels a YELLOW machine without certificate as INSPECCIÓN PENDIENTE', pendingYellowMeta.label === 'INSPECCIÓN PENDIENTE' && pendingYellowMeta.vgIcon === 'clock' && pendingYellowMeta.bg === 'var(--color-warning-bg)' && pendingYellowMeta.color === 'var(--color-warning-text)', JSON.stringify(pendingYellowMeta));
assert('1.15d getSemaphoreMeta keeps PRÓXIMA A VENCER for a YELLOW machine with certificate or without machine context', expiringYellowMeta.label === 'PRÓXIMA A VENCER' && defaultYellowMeta.label === 'PRÓXIMA A VENCER', JSON.stringify({ expiringYellowMeta, defaultYellowMeta }));

// Test event emissions
let emittedTabEvents = [];
tab.$emit = (evt, val) => { emittedTabEvents.push({ evt, val }); };

tab.onViewCertificate(mockSanitaryStatus.machines[0]);
assert('1.16 onViewCertificate emits "view-certificate" with machine code', emittedTabEvents.some(e => e.evt === 'view-certificate' && e.val === 'VEND-0101'));

tab.onViewGlobalCertificate();
assert('1.17 onViewGlobalCertificate emits "view-global-certificate"', emittedTabEvents.some(e => e.evt === 'view-global-certificate'));

// Q4 / E1: refresh failure preserves loaded list, filter and query
const originalGetSanitaryStatus = api.site.getSanitaryStatus;
let sanitaryApiCalls = 0;
api.site.getSanitaryStatus = async () => {
  sanitaryApiCalls++;
  if (sanitaryApiCalls === 1) return mockSanitaryStatus;
  throw new Error('Fallo de red simulado');
};
const errorTab = createSanitaryTabInstance();
await errorTab.loadStatus();
errorTab.setFilter('valid');
errorTab.searchQuery = 'canto';
await errorTab.loadStatus();
assert('1.18 refresh failure keeps previously loaded machines (Q4)', errorTab.machines.length === 4 && errorTab.statusData !== null);
assert('1.19 refresh failure keeps active filter and search query (Q4/E1)', errorTab.activeFilter === 'valid' && errorTab.searchQuery === 'canto' && errorTab.filteredMachines.length === 1);
assert('1.20 refresh failure exposes error text for inline banner', errorTab.error.includes('Fallo de red simulado'));
assert('1.21 clearFilters resets filter and search to show full list (Q8)', typeof errorTab.clearFilters === 'function' && (errorTab.setFilter('quarantine_expired'), errorTab.searchQuery = 'zzz', errorTab.clearFilters(), errorTab.activeFilter === 'all' && errorTab.searchQuery === '' && errorTab.filteredMachines.length === 4));
const sanitaryTemplate = SiteSanitaryStatusTab.template;
assert('1.22 template has inline error with retry and full error only when list is empty (Q4/E1)', sanitaryTemplate.includes('data-testid="site-sanitary-inline-error"') && sanitaryTemplate.includes('v-if="error && machines.length > 0"') && sanitaryTemplate.includes('v-else-if="error && machines.length === 0"') && sanitaryTemplate.includes('@click="loadStatus"'));
assert('1.23 template has actionable empty state only when site has machines (Q8)', sanitaryTemplate.includes('class="vg-empty-state"') && sanitaryTemplate.includes('data-testid="btn-clear-sanitary-filter"') && sanitaryTemplate.includes('Limpiar filtros') && /v-if="counts\.total\s*>\s*0"/.test(sanitaryTemplate));
assert('1.24 template uses M45 primitives and 7-column vg-table-wrap (D3)', sanitaryTemplate.includes('vg-subtab-header') && sanitaryTemplate.includes('vg-subtab-title') && sanitaryTemplate.includes('vg-subtab-subtitle') && sanitaryTemplate.includes('vg-subtab-actions') && sanitaryTemplate.includes('class="vg-table-wrap"') && sanitaryTemplate.includes('class="vg-table"') && sanitaryTemplate.includes('vg-num') && sanitaryTemplate.includes('Semáforo Sanitario') && sanitaryTemplate.includes('Certificado Oficial'));
assert('1.25 global verdict copy is sentence case (EARS-03.1)', sanitaryTemplate.includes('Dictamen general de sede:') && sanitaryTemplate.includes('condicionado') && !sanitaryTemplate.includes('Dictamen General de Sede: CONDICIONADO'));
assert('1.26 filter label distinguishes vigentes from próximas (M46 fix)', sanitaryTemplate.includes('Vigentes o próximas ({{ counts.green + counts.yellow }})') && !sanitaryTemplate.includes('Vigentes ({{ counts.green + counts.yellow }})') && sanitaryTemplate.includes('data-testid="sanitary-filter-valid"'));
assert('1.27 template renders a warning banner for CONFORME_CON_OBSERVACIONES', sanitaryTemplate.includes('site-sanitary-observations-banner') && sanitaryTemplate.includes('conforme con observaciones') && sanitaryTemplate.includes('isConformeConObservaciones'));
const observationsTab = createSanitaryTabInstance();
observationsTab.statusData = { ...mockSanitaryStatus, global_status: 'CONFORME_CON_OBSERVACIONES', has_quarantine_or_expired: false };
assert('1.28 isConformeConObservaciones is true without quarantine or expired machines', observationsTab.isConformeConObservaciones === true && observationsTab.hasQuarantineOrExpired === false);
observationsTab.statusData = { ...mockSanitaryStatus, global_status: 'CONDICIONADO', has_quarantine_or_expired: true };
assert('1.29 isConformeConObservaciones is false when the site is CONDICIONADO', observationsTab.isConformeConObservaciones === false);
assert('1.30 template passes machine context to the semaphore badge so pending inspections do not read as expiring', sanitaryTemplate.includes('getSemaphoreMeta(mach.semaphore, mach).label') && sanitaryTemplate.includes('getSemaphoreMeta(mach.semaphore, mach).bg') && sanitaryTemplate.includes('getSemaphoreMeta(mach.semaphore, mach).vgIcon') && !sanitaryTemplate.includes('getSemaphoreMeta(mach.semaphore).label'));
api.site.getSanitaryStatus = originalGetSanitaryStatus;

// ---------------------------------------------------------------------
// TEST GROUP 2: SanitaryCertificateModal Component & Art. V.4 Privacy
// ---------------------------------------------------------------------
console.log('\n--- Group 2: SanitaryCertificateModal & Art. V.4 Privacy (RF-PREV-07, RNF-03) ---');

function createCertModalInstance(props = {}) {
  const instance = {
    ...SanitaryCertificateModal.data(),
    ...SanitaryCertificateModal.methods,
    beforeUnmount() { return SanitaryCertificateModal.beforeUnmount.call(this); },
    machineCode: props.machineCode || '',
    certificateData: props.certificateData || null,
    cert: props.certificateData || null,
    modelValue: props.modelValue || false,
    get inspectorOperatorCode() { return SanitaryCertificateModal.computed.inspectorOperatorCode.call(this); },
    get inspectorName() { return SanitaryCertificateModal.computed.inspectorName.call(this); },
    get isConforme() { return SanitaryCertificateModal.computed.isConforme.call(this); },
    get isSuspended() { return SanitaryCertificateModal.computed.isSuspended.call(this); },
    get resultLabel() { return SanitaryCertificateModal.computed.resultLabel.call(this); },
    get hasSecondaryObservations() { return SanitaryCertificateModal.computed.hasSecondaryObservations.call(this); },
    get formattedInspectionDate() { return SanitaryCertificateModal.computed.formattedInspectionDate.call(this); },
    get formattedValidUntil() { return SanitaryCertificateModal.computed.formattedValidUntil.call(this); }
  };
  return instance;
}

const certModal = createCertModalInstance({
  machineCode: 'VEND-0102',
  certificateData: mockIndividualCertificate,
  modelValue: true
});

certModal.initCertificate();

assert('2.1 certModal holds loaded certificate data', certModal.cert !== null);
assert('2.2 inspectorOperatorCode matches official OP-02 (Art. V.4)', certModal.inspectorOperatorCode === 'OP-02');
assert('2.3 inspectorName matches professional name', certModal.inspectorName === 'Jordi Técnico Oficial');
assert('2.4 isConforme is true for CONFORME result', certModal.isConforme === true);
assert('2.5 isSuspended is false for VALID status', certModal.isSuspended === false);
assert('2.5b machineTypeLabel translates HOT_DRINKS to Spanish', certModal.machineTypeLabel('HOT_DRINKS') === 'Café / Calientes' && !certModal.machineTypeLabel('HOT_DRINKS').includes('HOT_DRINKS'));
assert('2.5c itemStatusMeta translates checklist enums without false NO_CONFORME', certModal.itemStatusMeta('NOT_APPLICABLE').label === 'NO APLICABLE' && certModal.itemStatusMeta('OBSERVACIÓN').label === 'OBSERVACIÓN SECUNDARIA' && certModal.itemStatusMeta('NO_CONFORME').label === 'NO CONFORME' && certModal.itemStatusMeta('PASS').label === 'CONFORME');
const observationCertModal = createCertModalInstance({ certificateData: { ...mockIndividualCertificate, result: 'CONFORME_CON_OBSERVACIONES', inspected_items: [{ item: 'Iluminación LED interior', status: 'OBSERVACIÓN' }] } });
assert('2.5d resultLabel translates CONFORME_CON_OBSERVACIONES', observationCertModal.resultLabel === 'CONFORME CON OBSERVACIONES');
assert('2.5e hasSecondaryObservations detects secondary observations', observationCertModal.hasSecondaryObservations === true && certModal.hasSecondaryObservations === false);

// Art. V.4 Privacy Check: Ensure NO personal telephone or DNI is exhibited
const certModalTemplate = SanitaryCertificateModal.template;
assert('2.5f template uses translated machine type, result and item status', certModalTemplate.includes('machineTypeLabel(cert.machine?.machine_type)') && certModalTemplate.includes('{{ resultLabel }}') && certModalTemplate.includes('itemStatusMeta(item.status).label') && certModalTemplate.includes('vg-cert-table--items') && certModalTemplate.includes('vg-cert-modal__body') && certModalTemplate.includes('minmax(min(280px, 100%), 1fr)'));
assert('2.6 Template does NOT contain phone input or label', !certModalTemplate.includes('teléfono personal') && !certModalTemplate.includes('phone'));
assert('2.7 Template displays operator code badge explicitly', certModalTemplate.includes('Código de Operador Oficial (Art. V.4)'));
assert('2.8 Template contains printable container id="printable-sanitary-cert" (RNF-03)', certModalTemplate.includes('id="printable-sanitary-cert"'));
assert('2.9 Template includes print button with A4 label', certModalTemplate.includes('Imprimir / Guardar PDF (A4)'));

// Test printCertificate
printInvoked = false;
certModal.printCertificate();
assert('2.10 printCertificate invokes window.print()', printInvoked === true);

// Test close event
let emittedModalEvents = [];
certModal.$emit = (evt, val) => { emittedModalEvents.push({ evt, val }); };
certModal.close();
assert('2.11 close emits update:modelValue false and close', emittedModalEvents.some(e => e.evt === 'update:modelValue' && e.val === false) && emittedModalEvents.some(e => e.evt === 'close'));

// Test suspended certificate state
const suspendedModal = createCertModalInstance({
  machineCode: 'VEND-0101',
  certificateData: {
    ...mockIndividualCertificate,
    status: 'SUSPENDED',
    result: 'NO_CONFORME'
  }
});
assert('2.12 isSuspended is true for SUSPENDED status (EARS 7.3)', suspendedModal.isSuspended === true);
assert('2.13 isConforme is false for NO_CONFORME', suspendedModal.isConforme === false);

// Q7: Escape listener lifecycle
resetDocumentListeners();
const escapeModal = createCertModalInstance({ machineCode: 'VEND-0102', modelValue: true });
let escapeEvents = [];
escapeModal.$emit = (evt, val) => { escapeEvents.push({ evt, val }); };
if (typeof escapeModal.attachEscapeListener === 'function') {
  escapeModal.attachEscapeListener();
  const handlers = documentListeners.get('keydown');
  assert('2.14 attachEscapeListener registers one keydown handler', handlers instanceof Set && handlers.size === 1);
  let escapePrevented = false;
  for (const handler of [...(handlers || [])]) {
    handler({ key: 'Escape', preventDefault() { escapePrevented = true; } });
  }
  assert('2.15 Escape closes modal and removes keydown listener', escapePrevented && escapeEvents.some(e => e.evt === 'update:modelValue' && e.val === false) && escapeEvents.some(e => e.evt === 'close') && !(documentListeners.get('keydown')?.size));
} else {
  assert('2.14 attachEscapeListener registers one keydown handler', false, 'attachEscapeListener missing');
  assert('2.15 Escape closes modal and removes keydown listener', false, 'attachEscapeListener missing');
}
resetDocumentListeners();
const unmountModal = createCertModalInstance({ modelValue: true });
unmountModal.$emit = () => {};
if (typeof unmountModal.attachEscapeListener === 'function' && typeof unmountModal.beforeUnmount === 'function') {
  unmountModal.attachEscapeListener();
  const wasAttached = documentListeners.get('keydown')?.size === 1;
  unmountModal.beforeUnmount();
  assert('2.16 beforeUnmount removes keydown listener', wasAttached && !(documentListeners.get('keydown')?.size));
} else {
  assert('2.16 beforeUnmount removes keydown listener', false, 'attachEscapeListener/beforeUnmount missing');
}

// Q7: Retry button on load failure
const originalGetMachineCertificate = api.site.getMachineCertificate;
let certAttempts = 0;
api.site.getMachineCertificate = async () => {
  certAttempts++;
  if (certAttempts === 1) throw new Error('Error certificado simulado');
  return mockIndividualCertificate;
};
const retryModal = createCertModalInstance({ machineCode: 'VEND-0102', modelValue: true });
retryModal.$emit = () => {};
await retryModal.initCertificate();
assert('2.17 failed certificate fetch exposes error state', retryModal.error.includes('Error certificado simulado') && retryModal.loading === false);
if (typeof retryModal.retryLoad === 'function') await retryModal.retryLoad(); else await retryModal.initCertificate();
assert('2.18 retryLoad recovers certificate and clears error', retryModal.cert?.certificate_code === 'CERT-2026-0142' && retryModal.error === '' && certAttempts === 2 && typeof retryModal.retryLoad === 'function');
assert('2.19 template renders Reintentar action in error block (Q7)', certModalTemplate.includes('Reintentar') && certModalTemplate.includes('retryLoad') && typeof SanitaryCertificateModal.methods.retryLoad === 'function');

// E2: double-request guard and late response discard after Escape during loading
resetDocumentListeners();
const lateCertResolvers = [];
let lateCertCalls = 0;
api.site.getMachineCertificate = () => {
  lateCertCalls++;
  return new Promise((resolve) => { lateCertResolvers.push(resolve); });
};
const raceModal = createCertModalInstance({ machineCode: 'VEND-0102', modelValue: true });
let raceEvents = [];
raceModal.$emit = (evt, val) => { raceEvents.push({ evt, val }); };
const firstLoad = raceModal.initCertificate();
const secondLoad = raceModal.initCertificate();
assert('2.20 double initCertificate triggers only one API request (E2)', lateCertCalls === 1 && raceModal.loading === true);
if (typeof raceModal.attachEscapeListener === 'function') raceModal.attachEscapeListener();
const raceHandlers = documentListeners.get('keydown');
if (raceHandlers && raceHandlers.size) {
  for (const handler of [...raceHandlers]) handler({ key: 'Escape', preventDefault() {} });
} else {
  raceModal.close();
}
assert('2.21 closing during loading emits close and stops loading (E2)', raceEvents.some(e => e.evt === 'close') && raceModal.loading === false);
for (const resolve of lateCertResolvers) resolve(mockIndividualCertificate);
await Promise.all([firstLoad, secondLoad]);
assert('2.22 late certificate response after close is discarded (E2)', raceModal.cert === null && raceModal.error === '' && raceModal.loading === false);
api.site.getMachineCertificate = originalGetMachineCertificate;
resetDocumentListeners();

// ---------------------------------------------------------------------
// TEST GROUP 3: SiteGlobalCertificateModal Component
// ---------------------------------------------------------------------
console.log('\n--- Group 3: SiteGlobalCertificateModal & CONDICIONADO Verdict (RF-PREV-07, EARS 7.2) ---');

function createGlobalModalInstance(props = {}) {
  const instance = {
    ...SiteGlobalCertificateModal.data(),
    ...SiteGlobalCertificateModal.methods,
    beforeUnmount() { return SiteGlobalCertificateModal.beforeUnmount.call(this); },
    globalData: props.globalData || null,
    report: props.globalData || null,
    modelValue: props.modelValue || false,
    get globalVerdict() { return SiteGlobalCertificateModal.computed.globalVerdict.call(this); },
    get isCondicionado() { return SiteGlobalCertificateModal.computed.isCondicionado.call(this); },
    get verdictBadgeInfo() { return SiteGlobalCertificateModal.computed.verdictBadgeInfo.call(this); },
    get machinesBreakdown() { return SiteGlobalCertificateModal.computed.machinesBreakdown.call(this); },
    get formattedIssueDate() { return SiteGlobalCertificateModal.computed.formattedIssueDate.call(this); }
  };
  return instance;
}

const globalModal = createGlobalModalInstance({
  globalData: mockGlobalCertificate,
  modelValue: true
});

assert('3.1 globalVerdict evaluates to CONDICIONADO', globalModal.globalVerdict === 'CONDICIONADO');
assert('3.2 isCondicionado is true', globalModal.isCondicionado === true);
assert('3.3 verdictBadgeInfo contains CONDICIONADO label and alert-triangle VgIcon with error tokens', globalModal.verdictBadgeInfo.label.includes('CONDICIONADO') && globalModal.verdictBadgeInfo.vgIcon === 'alert-triangle' && globalModal.verdictBadgeInfo.bg === 'var(--color-error-bg)');
assert('3.4 machinesBreakdown has 2 entries', globalModal.machinesBreakdown.length === 2);
assert('3.5 First machine in breakdown has quarantine = true', globalModal.machinesBreakdown[0].quarantine === true);
assert('3.5b machineTypeLabel translates PERISHABLE_FOOD to Spanish', globalModal.machineTypeLabel('PERISHABLE_FOOD') === 'Comida Perecedera' && !globalModal.machineTypeLabel('PERISHABLE_FOOD').includes('PERISHABLE_FOOD'));
const pendingMeta = globalModal.machineVerdictMeta('PENDIENTE_INSPECCION');
const observationsMeta = globalModal.machineVerdictMeta('CONFORME_CON_OBSERVACIONES');
const nonConformMeta = globalModal.machineVerdictMeta('NO_CONFORME');
const conformMeta = globalModal.machineVerdictMeta('CONFORME');
assert('3.5c machineVerdictMeta translates verdict enums and assigns semantic tokens', pendingMeta.label === 'INSPECCIÓN PENDIENTE' && pendingMeta.bg === 'var(--color-warning-bg)' && observationsMeta.label === 'CONFORME CON OBSERVACIONES' && observationsMeta.bg === 'var(--color-warning-bg)' && nonConformMeta.label === 'NO CONFORME' && nonConformMeta.bg === 'var(--color-error-bg)' && conformMeta.label === 'CONFORME' && conformMeta.bg === 'var(--color-success-bg)');
const observationsGlobalModal = createGlobalModalInstance({ globalData: { ...mockGlobalCertificate, global_verdict: 'CONFORME_CON_OBSERVACIONES', has_quarantine_or_expired: false } });
assert('3.5e CONFORME_CON_OBSERVACIONES badge uses warning tokens', observationsGlobalModal.verdictBadgeInfo.label.includes('CONFORME CON OBSERVACIONES') && observationsGlobalModal.verdictBadgeInfo.vgIcon === 'info' && observationsGlobalModal.verdictBadgeInfo.bg === 'var(--color-warning-bg)');

// Template verification
const globalTemplate = SiteGlobalCertificateModal.template;
assert('3.5d global template uses translated machine type and verdict labels', globalTemplate.includes('machineTypeLabel(mach.machine_type)') && globalTemplate.includes('machineVerdictMeta(mach.verdict, mach.quarantine).label') && globalTemplate.includes('data-label="Tipo"') && globalTemplate.includes('vg-cert-table--global') && globalTemplate.includes('vg-cert-modal__body'));
assert('3.5f global template pluralizes audited machines without the (s) suffix', globalTemplate.includes("machinesBreakdown.length === 1 ? 'máquina' : 'máquinas'") && !globalTemplate.includes('máquina(s)'));
assert('3.6 Global modal template has printable container id="printable-global-cert"', globalTemplate.includes('id="printable-global-cert"'));
assert('3.7 Global modal template mentions AUDITORÍA SANITARIA CONSOLIDADA', globalTemplate.includes('AUDITORÍA SANITARIA CONSOLIDADA'));
assert('3.8 Global modal template has A4 print button', globalTemplate.includes('Imprimir Certificado Consolidado (A4)'));

// Test printCertificate
printInvoked = false;
globalModal.printCertificate();
assert('3.9 globalModal printCertificate invokes window.print()', printInvoked === true);

// Test fully conforming global report
const fullyConformModal = createGlobalModalInstance({
  globalData: {
    ...mockGlobalCertificate,
    global_verdict: 'CONFORME',
    has_quarantine_or_expired: false
  }
});
assert('3.10 Conforming global certificate isCondicionado is false', fullyConformModal.isCondicionado === false);
assert('3.11 Conforming global certificate badge label is CONFORME', fullyConformModal.verdictBadgeInfo.label.includes('CONFORME') && !fullyConformModal.verdictBadgeInfo.label.includes('CONDICIONADO'));
assert('3.12 Conforming badge uses check-circle VgIcon and success tokens', fullyConformModal.verdictBadgeInfo.vgIcon === 'check-circle' && fullyConformModal.verdictBadgeInfo.bg === 'var(--color-success-bg)');

// Q7: Escape listener lifecycle in global modal
resetDocumentListeners();
const globalEscapeModal = createGlobalModalInstance({ modelValue: true });
let globalEscapeEvents = [];
globalEscapeModal.$emit = (evt, val) => { globalEscapeEvents.push({ evt, val }); };
if (typeof globalEscapeModal.attachEscapeListener === 'function') {
  globalEscapeModal.attachEscapeListener();
  const globalHandlers = documentListeners.get('keydown');
  assert('3.13 global attachEscapeListener registers one keydown handler', globalHandlers instanceof Set && globalHandlers.size === 1);
  let globalPrevented = false;
  for (const handler of [...(globalHandlers || [])]) {
    handler({ key: 'Escape', preventDefault() { globalPrevented = true; } });
  }
  assert('3.14 Escape closes global modal and removes keydown listener', globalPrevented && globalEscapeEvents.some(e => e.evt === 'update:modelValue' && e.val === false) && globalEscapeEvents.some(e => e.evt === 'close') && !(documentListeners.get('keydown')?.size));
} else {
  assert('3.13 global attachEscapeListener registers one keydown handler', false, 'attachEscapeListener missing');
  assert('3.14 Escape closes global modal and removes keydown listener', false, 'attachEscapeListener missing');
}
resetDocumentListeners();
const globalUnmountModal = createGlobalModalInstance({ modelValue: true });
globalUnmountModal.$emit = () => {};
if (typeof globalUnmountModal.attachEscapeListener === 'function' && typeof globalUnmountModal.beforeUnmount === 'function') {
  globalUnmountModal.attachEscapeListener();
  const globalWasAttached = documentListeners.get('keydown')?.size === 1;
  globalUnmountModal.beforeUnmount();
  assert('3.15 global beforeUnmount removes keydown listener', globalWasAttached && !(documentListeners.get('keydown')?.size));
} else {
  assert('3.15 global beforeUnmount removes keydown listener', false, 'attachEscapeListener/beforeUnmount missing');
}

// Q7: Retry button on global certificate load failure
const originalGetGlobalCertificate = api.site.getGlobalCertificate;
let globalAttempts = 0;
api.site.getGlobalCertificate = async () => {
  globalAttempts++;
  if (globalAttempts === 1) throw new Error('Fallo global simulado');
  return mockGlobalCertificate;
};
const globalRetryModal = createGlobalModalInstance({ modelValue: true });
globalRetryModal.$emit = () => {};
await globalRetryModal.initReport();
assert('3.16 failed global report fetch exposes error state', globalRetryModal.error.includes('Fallo global simulado') && globalRetryModal.loading === false);
if (typeof globalRetryModal.retryLoad === 'function') await globalRetryModal.retryLoad(); else await globalRetryModal.initReport();
assert('3.17 retryLoad recovers global report and clears error', globalRetryModal.report?.global_certificate_code === 'SEDE-BCN-01-SAN-2026-09' && globalRetryModal.error === '' && globalAttempts === 2 && typeof globalRetryModal.retryLoad === 'function');
assert('3.18 global template renders Reintentar action and vg-cert-printable-container (Q7/QA-11)', globalTemplate.includes('Reintentar') && globalTemplate.includes('retryLoad') && globalTemplate.includes('vg-cert-printable-container') && typeof SiteGlobalCertificateModal.methods.retryLoad === 'function');

// E2: double-request guard and late response discard after Escape during loading
resetDocumentListeners();
const lateGlobalResolvers = [];
let lateGlobalCalls = 0;
api.site.getGlobalCertificate = () => {
  lateGlobalCalls++;
  return new Promise((resolve) => { lateGlobalResolvers.push(resolve); });
};
const globalRaceModal = createGlobalModalInstance({ modelValue: true });
let globalRaceEvents = [];
globalRaceModal.$emit = (evt, val) => { globalRaceEvents.push({ evt, val }); };
const firstGlobalLoad = globalRaceModal.initReport();
const secondGlobalLoad = globalRaceModal.initReport();
assert('3.19 double initReport triggers only one API request (E2)', lateGlobalCalls === 1 && globalRaceModal.loading === true);
if (typeof globalRaceModal.attachEscapeListener === 'function') globalRaceModal.attachEscapeListener();
const globalRaceHandlers = documentListeners.get('keydown');
if (globalRaceHandlers && globalRaceHandlers.size) {
  for (const handler of [...globalRaceHandlers]) handler({ key: 'Escape', preventDefault() {} });
} else {
  globalRaceModal.close();
}
assert('3.20 closing global modal during loading emits close and stops loading (E2)', globalRaceEvents.some(e => e.evt === 'close') && globalRaceModal.loading === false);
for (const resolve of lateGlobalResolvers) resolve(mockGlobalCertificate);
await Promise.all([firstGlobalLoad, secondGlobalLoad]);
assert('3.21 late global response after close is discarded (E2)', globalRaceModal.report === null && globalRaceModal.error === '' && globalRaceModal.loading === false);
api.site.getGlobalCertificate = originalGetGlobalCertificate;
resetDocumentListeners();

// ---------------------------------------------------------------------
// TEST GROUP 4: LocationPortalView Integration
// ---------------------------------------------------------------------
console.log('\n--- Group 4: LocationPortalView Tabs & Modal Triggers ---');

const portal = {
  ...LocationPortalView.data(),
  ...LocationPortalView.methods
};

assert('4.1 LocationPortalView initializes with activePortalTab = "machines"', portal.activePortalTab === 'machines');
portal.setPortalTab('sanitary');
assert('4.2 setPortalTab("sanitary") sets activePortalTab = "sanitary"', portal.activePortalTab === 'sanitary');

portal.onViewMachineCertificate('VEND-0101');
assert('4.3 onViewMachineCertificate sets selectedCertMachineCode and opens modal', portal.selectedCertMachineCode === 'VEND-0101' && portal.showSanitaryCertModal === true);

portal.onViewGlobalCertificate();
assert('4.4 onViewGlobalCertificate opens global certificate modal', portal.showGlobalCertModal === true);

const portalTemplate = LocationPortalView.template;
assert('4.5 LocationPortalView template includes "Control Higiénico y Certificados" tab button', portalTemplate.includes('Control Higiénico y Certificados'));
assert('4.6 LocationPortalView template includes SiteSanitaryStatusTab component', portalTemplate.includes('<SiteSanitaryStatusTab'));
assert('4.7 LocationPortalView template includes SanitaryCertificateModal component', portalTemplate.includes('<SanitaryCertificateModal'));
assert('4.8 LocationPortalView template includes SiteGlobalCertificateModal component', portalTemplate.includes('<SiteGlobalCertificateModal'));

// ---------------------------------------------------------------------
// TEST GROUP 5: M46 Estudio Calido Migration Cleanliness (D3, QA-11, QA-12, QA-15)
// ---------------------------------------------------------------------
console.log('\n--- Group 5: M46 Cleanliness, VgIcon and A4 Preservation ---');

const componentFiles = {
  tab: readFileSync(new URL('../../public/assets/js/components/SiteSanitaryStatusTab.js', import.meta.url), 'utf8'),
  cert: readFileSync(new URL('../../public/assets/js/components/SanitaryCertificateModal.js', import.meta.url), 'utf8'),
  global: readFileSync(new URL('../../public/assets/js/components/SiteGlobalCertificateModal.js', import.meta.url), 'utf8')
};
assert('5.1 SiteSanitaryStatusTab source has 0 hex literals', countHex(componentFiles.tab) === 0, `found ${countHex(componentFiles.tab)}`);
assert('5.2 SanitaryCertificateModal source has 0 hex literals', countHex(componentFiles.cert) === 0, `found ${countHex(componentFiles.cert)}`);
assert('5.3 SiteGlobalCertificateModal source has 0 hex literals', countHex(componentFiles.global) === 0, `found ${countHex(componentFiles.global)}`);
assert('5.4 SiteSanitaryStatusTab source has 0 emojis', countEmoji(componentFiles.tab) === 0, `found ${countEmoji(componentFiles.tab)}`);
assert('5.5 SanitaryCertificateModal source has 0 emojis', countEmoji(componentFiles.cert) === 0, `found ${countEmoji(componentFiles.cert)}`);
assert('5.6 SiteGlobalCertificateModal source has 0 emojis', countEmoji(componentFiles.global) === 0, `found ${countEmoji(componentFiles.global)}`);
assert('5.7 All three components register VgIcon and use <VgIcon> tags', Boolean(SiteSanitaryStatusTab.components?.VgIcon && SanitaryCertificateModal.components?.VgIcon && SiteGlobalCertificateModal.components?.VgIcon) && sanitaryTemplate.includes('<VgIcon') && certModalTemplate.includes('<VgIcon') && globalTemplate.includes('<VgIcon'));
assert('5.8 Printable A4 markers and window.print remain intact (QA-6, QA-11)', certModalTemplate.includes('vg-cert-printable-container') && certModalTemplate.includes('no-print') && globalTemplate.includes('vg-cert-printable-container') && globalTemplate.includes('no-print') && typeof SanitaryCertificateModal.methods.printCertificate === 'function' && typeof SiteGlobalCertificateModal.methods.printCertificate === 'function');
assert('5.9 SiteSanitaryStatusTab keeps the official Módulo title contract', componentFiles.tab.includes('Control Higiénico-Sanitario'));

// ---------------------------------------------------------------------
// TEST GROUP 6: H-47-UI-08 · Pending initial inspection without official certificate
// ---------------------------------------------------------------------
console.log('\n--- Group 6: H-47-UI-08 Pending certificate state ---');

const hasOfficialCertificate = SiteSanitaryStatusTab.methods.hasOfficialCertificate;
assert('6.1 A machine pending initial inspection has no official certificate',
  hasOfficialCertificate({ certificate_status: null, valid_until: null }) === false
    && hasOfficialCertificate({ certificate_status: '', valid_until: null }) === false
    && hasOfficialCertificate({}) === false
    && hasOfficialCertificate(null) === false);
assert('6.2 Issued, suspended or legacy valid_until certificates keep the official document',
  hasOfficialCertificate({ certificate_status: 'VALID', valid_until: '2027-01-01' }) === true
    && hasOfficialCertificate({ certificate_status: 'SUSPENDED', valid_until: null }) === true
    && hasOfficialCertificate({ certificate_status: null, valid_until: '2027-01-01' }) === true);
assert('6.3 The table shows an informative Sin certificado note instead of a dead button',
  componentFiles.tab.includes('v-if="hasOfficialCertificate(mach)"')
    && componentFiles.tab.includes('data-testid="sanitary-certificate-pending"')
    && componentFiles.tab.includes('Sin certificado'));

// Summary
console.log('\n======================================================================');
console.log(` Total Assertions: ${assertions} | Passed: ${assertions - failures} | Failed: ${failures}`);

if (failures === 0) {
  console.log(' RESULT: 100% IN GREEN. CONDITION T-PREV-22 FULFILLED SUCCESSFULLY.');
  console.log('======================================================================\n');
  process.exit(0);
} else {
  console.error(` RESULT: FAILED IN ${failures} ASSERTIONS.`);
  console.log('======================================================================\n');
  process.exit(1);
}
