/**
 * VendGuard - AdminLocationsTab Test Suite (AdminLocationsTabTest.mjs)
 * 
 * Valida la funcionalidad reactiva y contratos del componente AdminLocationsTab (RF-01, RNF-05).
 * 
 * Hecho cuando:
 * 1. Renderiza y gestiona la tabla de sedes con filtros de estado ('active', 'inactive', 'all').
 * 2. Aplica filtro de búsqueda en tiempo real (código, nombre, dirección y contacto).
 * 3. Valida en cliente el código de sede (3-32 chars, uppercase) y teléfono español (9 dígitos).
 * 4. Gestiona coordenadas geográficas con validación en cliente y envía ambas al guardar alta y edición mediante PUT.
 * 4.1 Exige el código postal de cinco dígitos en el alta y la edición de sede (Módulo 17, RF-03.1, QA 7).
 * 5. Geocodifica la dirección mediante el servicio abierto estándar y exige confirmación de la previsualización (RF-MAP-01).
 * 6. Gestiona el modal de alta invocando a la API y reseteando errores.
 * 7. Gestiona el modal de edición preservando el código inmutable en modo solo lectura.
 * 8. Diálogo de confirmación de baja alerta interactivamente y bloquea si la sede tiene máquinas activas (EARS 1.4).
 * 9. Permite confirmar baja lógica si no tiene máquinas y soporta reactivación fluida.
 * 
 * Dogma Vanilla: Node.js nativo con módulos ESM y cero dependencias externas.
 */

// Mock de entorno navegador para Node.js ESM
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
  location: { search: '', href: 'http://localhost/' }
};

import fs from 'node:fs';
import { api } from '../../public/assets/js/api.js';
import { AdminLocationsTab } from '../../public/assets/js/components/AdminLocationsTab.js';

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
console.log(' VendGuard: Frontend Test Suite - AdminLocationsTab (T-ADM-13)');
console.log('======================================================================\n');

// Fixtures de prueba
const mockLocations = [
  {
    id: 1,
    latitude: 41.385312,
    longitude: 2.193245,
    site_code: 'SEDE-BCN-01',
    name: 'Hospital del Mar - Edificio Central',
    address: 'Passeig Marítim 25, Barcelona',
    postal_code: '08003',
    contact_name: 'Laura Sanitaria',
    contact_phone: '600111222',
    contact_email: 'recepcion.hospitalmar@cliente.es',
    is_active: true,
    active_machines_count: 2,
    total_machines_count: 2,
    zone_id: 1,
    is_manual_override: false
  },
  {
    id: 2,
    latitude: 41.403629,
    longitude: 2.189512,
    site_code: 'SEDE-BCN-02',
    name: 'Torre Glòries - Planta 4 Oficinas',
    address: 'Avinguda Diagonal 211, Barcelona',
    postal_code: '08018',
    contact_name: 'Marc Recepción',
    contact_phone: '600333444',
    contact_email: 'recepcion.glorias@cliente.es',
    is_active: true,
    active_machines_count: 0,
    total_machines_count: 1,
    zone_id: null,
    is_manual_override: false
  },
  {
    id: 3,
    site_code: 'SEDE-OLD-01',
    name: 'Antigua Central Retirada',
    address: 'Calle Pasada 99',
    postal_code: '08001',
    contact_name: 'Antiguo Contacto',
    contact_phone: '677000111',
    contact_email: 'recepcion.antigua@cliente.es',
    is_active: false,
    active_machines_count: 0,
    total_machines_count: 0,
    zone_id: 2,
    is_manual_override: true
  }
];

// Instanciar componente como un objeto reactivo vanilla
function createComponentInstance() {
  const comp = Object.assign({}, AdminLocationsTab);
  const data = comp.data();
  const instance = Object.assign(data, comp.methods);

  // Enlazar computed properties como getters dinámicos
  for (const [key, getter] of Object.entries(comp.computed || {})) {
    Object.defineProperty(instance, key, {
      get: () => getter.call(instance),
      configurable: true
    });
  }

  return instance;
}

// =========================================================================
// BLOQUE 1: Estado Inicial y Validaciones
// =========================================================================
console.log('--- BLOQUE 1: Estado Inicial y Validaciones de Entrada ---');

const tab = createComponentInstance();

assert('1.1 Inicializa con lista de sedes vacía', Array.isArray(tab.locations) && tab.locations.length === 0);
assert('1.2 Filtro inicial de estado es "all"', tab.filterStatus === 'all');
assert('1.3 Modales cerrados por defecto', !tab.showCreateModal && !tab.showEditModal && !tab.showDeactivateModal);

// Validaciones de código de sede
assert('1.4 validateSiteCode rechaza código vacío', tab.validateSiteCode('') !== null);
assert('1.5 validateSiteCode rechaza código demasiado corto (< 3 chars)', tab.validateSiteCode('AB') !== null);
assert('1.6 validateSiteCode rechaza caracteres especiales inválidos', tab.validateSiteCode('SEDE BCN*01') !== null);
assert('1.7 validateSiteCode acepta código alfanumérico válido con guiones', tab.validateSiteCode('SEDE-MAD-01') === null);

// Validaciones de teléfono
assert('1.8 validatePhone acepta null o vacío (campo opcional)', tab.validatePhone('') === null);
assert('1.9 validatePhone rechaza teléfono con menos de 9 dígitos', tab.validatePhone('6001122') !== null);
assert('1.10 validatePhone rechaza teléfono que no comience por 6, 7, 8 o 9', tab.validatePhone('500112233') !== null);
assert('1.11 validatePhone acepta teléfono español válido de 9 dígitos', tab.validatePhone('600112233') === null);
// Correo oficial de la Sede (RF-02.1): obligatorio y con formato válido
assert('1.12 validateEmail rechaza el correo oficial vacío', tab.validateEmail('') !== null);
assert('1.12.1 validateEmail rechaza un correo sin dominio o sin arroba', tab.validateEmail('recepcion.sede') !== null && tab.validateEmail('recepcion@') !== null);
assert('1.12.2 validateEmail acepta el buzón institucional de la sede', tab.validateEmail('recepcion.hospital@cliente.es') === null);

// Código postal de la sede (Módulo 17, RF-03.1, QA 7): obligatorio y de cinco dígitos.
assert('1.12.3 validatePostalCode rechaza el código postal vacío', tab.validatePostalCode('') !== null);
assert('1.12.4 validatePostalCode rechaza cuatro dígitos y letras',
  tab.validatePostalCode('0800') !== null && tab.validatePostalCode('0800A') !== null);
assert('1.12.5 validatePostalCode acepta cinco dígitos', tab.validatePostalCode('08005') === null);

assert('1.13 validateCoordinates exige ambos valores', tab.validateCoordinates('', 2.17) !== null);
assert('1.14 validateCoordinates rechaza ubicaciones fuera de territorio', tab.validateCoordinates(20, 2.17) !== null);
assert('1.15 validateCoordinates acepta una ubicación dentro de territorio', tab.validateCoordinates(41.385312, 2.193245) === null);

// =========================================================================
// BLOQUE 2: Carga de Datos y Filtros Reactivos
// =========================================================================
console.log('\n--- BLOQUE 2: Carga de Datos y Filtros Reactivos ---');

// Mockear llamada a API
api.admin = api.admin || {};
api.admin.getLocations = async (params = {}) => {
  return { success: true, data: mockLocations };
};

await tab.loadLocations();
assert('2.1 loadLocations puebla la lista de sedes desde la API', tab.locations.length === 3);

// Filtro por estado 'active'
tab.filterStatus = 'active';
const activeList = tab.filteredLocations;
assert('2.2 filteredLocations filtra solo sedes activas', activeList.length === 2 && activeList.every(l => l.is_active));

// Filtro por estado 'inactive'
tab.filterStatus = 'inactive';
const inactiveList = tab.filteredLocations;
assert('2.3 filteredLocations filtra solo sedes inactivas', inactiveList.length === 1 && !inactiveList[0].is_active);

// Filtro por búsqueda de texto
tab.filterStatus = 'all';
tab.searchQuery = 'Glòries';
const searchList = tab.filteredLocations;
assert('2.4 filteredLocations filtra por texto de búsqueda', searchList.length === 1 && searchList[0].site_code === 'SEDE-BCN-02');
tab.searchQuery = '';

// =========================================================================
// BLOQUE 3: Modal de Alta de Nueva Sede
// =========================================================================
console.log('\n--- BLOQUE 3: Modal de Alta de Nueva Sede ---');

tab.openCreateModal();
assert('3.1 openCreateModal abre el modal de alta', tab.showCreateModal === true);
assert('3.2 createForm inicializado en blanco', tab.createForm.site_code === '' && tab.createForm.name === '');

// Intento de envío con campos vacíos
await tab.submitCreate();
assert('3.3 submitCreate bloquea envío si faltan campos obligatorios', tab.createErrors.site_code !== undefined && tab.createErrors.name !== undefined);
assert('3.3.1 submitCreate bloquea el alta si la sede no tiene correo oficial (RF-02.1)', tab.createErrors.contact_email !== undefined);
assert('3.3.3 submitCreate bloquea el alta sin código postal (RF-03.1, QA 7)', tab.createErrors.postal_code !== undefined);

// Envío válido mockeado
let apiCreateCalled = false;
let createdPayload = null;
api.admin.createLocation = async (payload) => {
  apiCreateCalled = true;
  createdPayload = payload;
  return { success: true, data: { id: 4, ...payload, is_active: true } };
};

tab.createForm.site_code = 'SEDE-VAL-01';
tab.createForm.name = 'Hospital La Fe';
tab.createForm.address = 'Avinguda de Fernando Abril Martorell 106, Valencia';
tab.createForm.postal_code = '46020';
tab.createForm.contact_name = 'Vicente Sanitario';
tab.createForm.contact_phone = '600778899';
tab.createForm.latitude = '39.4812';
tab.createForm.longitude = '-0.3401';

// Correo mal formado: se rechaza antes de llamar a la API.
tab.createForm.contact_email = 'recepcion.lafe@';
await tab.submitCreate();
assert('3.3.2 Un correo oficial mal formado no llega a la API', apiCreateCalled === false && tab.createErrors.contact_email !== undefined);

tab.createForm.contact_email = 'Recepcion.LaFe@Cliente.ES';
await tab.submitCreate();
assert('3.4 submitCreate invoca a api.admin.createLocation', apiCreateCalled === true);
assert('3.5.2 Alta envía el correo oficial de la sede normalizado en minúsculas', createdPayload.contact_email === 'recepcion.lafe@cliente.es');
assert('3.5 Payload enviado en mayúsculas y limpio', createdPayload.site_code === 'SEDE-VAL-01' && createdPayload.name === 'Hospital La Fe');
assert('3.5.1 Alta envía ambas coordenadas numéricas', createdPayload.latitude === 39.4812 && createdPayload.longitude === -0.3401);
assert('3.5.3 Alta envía el código postal que resuelve la zona heredada', createdPayload.postal_code === '46020');
assert('3.6 Modal de alta se cierra tras éxito', tab.showCreateModal === false);

// =========================================================================
// BLOQUE 3B: Geocodificación Asistida de la Dirección (RF-MAP-01)
// =========================================================================
console.log('\n--- BLOQUE 3B: Geocodificación Asistida (RF-MAP-01) ---');

let geocodeRequests = [];
let geocodeResponseQueue = [];
globalThis.fetch = async (url) => {
  geocodeRequests.push(url);
  const nextResponse = geocodeResponseQueue.shift();
  return {
    ok: true,
    json: async () => nextResponse
  };
};

const BARCELONA_GEOCODING_RESULT = [{
  display_name: 'Passeig Marítim 25, 08003 Barcelona, España',
  lat: '41.385312',
  lon: '2.193245'
}];

// Modal de alta: flujo completo sugerir -> confirmar
const createTab = createComponentInstance();
createTab.openCreateModal();
assert('3B.1 El alta se abre sin sugerencia pendiente', createTab.createSuggestion === null);

await createTab.geocodeAddress('create');
assert('3B.2 Sin dirección no se invoca al servicio de geocodificación', geocodeRequests.length === 0);
assert('3B.3 Sin dirección se informa al coordinador en castellano', (createTab.createErrors.geocode || '').includes('geocodificar'));

createTab.createForm.address = 'Passeig Marítim 25, 08003 Barcelona';
geocodeResponseQueue = [BARCELONA_GEOCODING_RESULT];
await createTab.geocodeAddress('create');
assert('3B.4 El botón consulta el servicio abierto estándar con la dirección', geocodeRequests.length === 1 && geocodeRequests[0].includes('nominatim.openstreetmap.org'));
assert('3B.5 La dirección viaja correctamente en la consulta', geocodeRequests[0].includes(encodeURIComponent('Passeig Marítim 25, 08003 Barcelona')));
assert('3B.6 El servicio abierto propone la previsualización de coordenadas', createTab.createSuggestion !== null && createTab.createSuggestion.latitude === 41.385312 && createTab.createSuggestion.longitude === 2.193245);
assert('3B.7 La previsualización incluye la etiqueta descriptiva del resultado', (createTab.createSuggestion.label || '').includes('Barcelona'));

assert('3B.8 Confirmar requiere pulsar "Usar coordenadas" antes de guardar', createTab.createForm.latitude === '' && createTab.createForm.longitude === '');
createTab.applyGeocodeSuggestion('create');
assert('3B.9 "Usar coordenadas" rellena el formulario con la sugerencia', createTab.createForm.latitude === '41.385312' && createTab.createForm.longitude === '2.193245');
assert('3B.10 La sugerencia se consume tras confirmarla', createTab.createSuggestion === null);

// Descartar una nueva sugerencia no altera los campos ya confirmados
createTab.createForm.address = 'Passeig Marítim 25, 08003 Barcelona';
geocodeResponseQueue = [BARCELONA_GEOCODING_RESULT];
await createTab.geocodeAddress('create');
createTab.createForm.latitude = '41.4';
createTab.dismissGeocodeSuggestion('create');
assert('3B.11 Descartar la sugerencia no altera los campos del formulario', createTab.createSuggestion === null && createTab.createForm.latitude === '41.4');

// Resultado fuera de territorio: se rechaza sin previsualización
const outOfTerritoryTab = createComponentInstance();
outOfTerritoryTab.openCreateModal();
outOfTerritoryTab.createForm.address = 'Avenida de la Playa 1';
geocodeResponseQueue = [[{ display_name: 'Somewhere else', lat: '20.5', lon: '2.1' }]];
await outOfTerritoryTab.geocodeAddress('create');
assert('3B.12 Una sugerencia fuera de territorio se rechaza sin previsualizar', outOfTerritoryTab.createSuggestion === null);
assert('3B.13 Se avisa en castellano cuando el resultado queda fuera del territorio operativo', (outOfTerritoryTab.createErrors.geocode || '').includes('territorio operativo'));

// Resultado vacío del servicio: se avisa sin romper el flujo
const emptyResultTab = createComponentInstance();
emptyResultTab.openCreateModal();
emptyResultTab.createForm.address = 'Calle Inexistente 999';
geocodeResponseQueue = [[]];
await emptyResultTab.geocodeAddress('create');
assert('3B.14 Un resultado vacío no genera previsualización', emptyResultTab.createSuggestion === null);
assert('3B.15 Un resultado vacío se informa en castellano', (emptyResultTab.createErrors.geocode || '').includes('geocodificar'));

// Modal de edición: mismo flujo asistido
const editTab = createComponentInstance();
editTab.openEditModal(mockLocations[0]);
editTab.editForm.address = 'Passeig Marítim 25, 08003 Barcelona';
geocodeResponseQueue = [BARCELONA_GEOCODING_RESULT];
await editTab.geocodeAddress('edit');
assert('3B.16 La edición geocodifica su propia dirección y propone previsualización', editTab.editSuggestion !== null && editTab.editSuggestion.latitude === 41.385312);
editTab.applyGeocodeSuggestion('edit');
assert('3B.17 La edición confirma la sugerencia en el formulario', editTab.editForm.latitude === '41.385312' && editTab.editForm.longitude === '2.193245');

// =========================================================================
// BLOQUE 4: Modal de Edición de Sede
// =========================================================================
console.log('\n--- BLOQUE 4: Modal de Edición de Sede ---');

const locToEdit = mockLocations[0];
tab.openEditModal(locToEdit);
assert('4.1 openEditModal abre el modal de edición', tab.showEditModal === true);
assert('4.2 editForm contiene los datos de la sede seleccionada', tab.editForm.site_code === 'SEDE-BCN-01' && tab.editForm.name === locToEdit.name);
assert('4.2.1 editForm conserva latitud y longitud de la sede', tab.editForm.latitude === locToEdit.latitude && tab.editForm.longitude === locToEdit.longitude);
assert('4.2.3 editForm precarga el código postal vigente de la sede', tab.editForm.postal_code === '08003');

let apiUpdateCalled = false;
let updatedPayload = null;
let updateHttpMethod = '';
let updateEndpoint = '';
api.put = async (endpoint, payload) => {
  apiUpdateCalled = true;
  updatedPayload = payload;
  updateHttpMethod = 'PUT';
  updateEndpoint = endpoint;
  return { id: tab.editForm.id, ...payload };
};

assert('4.2.2 editForm precarga el correo oficial vigente de la sede', tab.editForm.contact_email === locToEdit.contact_email);

tab.editForm.name = 'Hospital del Mar - Sede Renovada';
tab.editForm.contact_phone = '699112233';
tab.editForm.contact_email = 'Recepcion.Nueva@Cliente.ES';
tab.editForm.latitude = '41.4';
tab.editForm.longitude = '2.2';
tab.editForm.postal_code = '08007';
await tab.submitEdit();

assert('4.3 submitEdit invoca a api.admin.updateLocation', apiUpdateCalled === true);
assert('4.3.1 Edición utiliza PUT para satisfacer el contrato aprobado', updateHttpMethod === 'PUT');
assert('4.3.2 PUT actualiza la ruta de la sede correspondiente', updateEndpoint === `/coordinator/locations/${locToEdit.id}`);
assert('4.4 Datos descriptivos actualizados enviados a la API', updatedPayload.name === 'Hospital del Mar - Sede Renovada' && updatedPayload.contact_phone === '699112233');
assert('4.4.2 La edición envía el correo oficial corregido y normalizado', updatedPayload.contact_email === 'recepcion.nueva@cliente.es');
assert('4.4.1 Edición envía ambas coordenadas numéricas', updatedPayload.latitude === 41.4 && updatedPayload.longitude === 2.2);
assert('4.4.3 La edición envía el código postal corregido', updatedPayload.postal_code === '08007');
assert('4.5 Modal de edición se cierra tras éxito', tab.showEditModal === false);

// =========================================================================
// BLOQUE 5: Diálogo de Confirmación de Baja y Alerta Interactiva (EARS 1.4)
// =========================================================================
console.log('\n--- BLOQUE 5: Diálogo de Confirmación de Baja (EARS 1.4) ---');

// Caso A: Sede con máquinas activas asociadas (SEDE-BCN-01 tiene 2 máquinas)
const locWithMachines = mockLocations[0];
tab.openDeactivateModal(locWithMachines);

assert('5.1 openDeactivateModal abre el diálogo de confirmación', tab.showDeactivateModal === true);
assert('5.2 Sede con máquinas activas genera advertencia interactiva', tab.deactivateWarning.includes('máquina(s) operativa(s) activa(s)'));
assert('5.3 canConfirmDeactivate es false cuando tiene máquinas activas', tab.canConfirmDeactivate === false);

// Intentar confirmar baja cuando canConfirmDeactivate es false no debe llamar a la API
let apiDeactivateCalled = false;
api.admin.deactivateLocation = async (id) => {
  apiDeactivateCalled = true;
  return { success: true, data: { id, is_active: false } };
};

await tab.confirmDeactivate();
assert('5.4 confirmDeactivate rechaza la llamada si canConfirmDeactivate es false', apiDeactivateCalled === false);
tab.closeDeactivateModal();

// Caso B: Sede sin máquinas activas (SEDE-BCN-02 tiene 0 máquinas activas)
const locEmpty = mockLocations[1];
tab.openDeactivateModal(locEmpty);

assert('5.5 Sede sin máquinas activas no genera advertencia bloqueante', tab.deactivateWarning === '');
assert('5.6 canConfirmDeactivate es true para sede sin máquinas activas', tab.canConfirmDeactivate === true);

await tab.confirmDeactivate();
assert('5.7 confirmDeactivate invoca a api.admin.deactivateLocation para sede limpia', apiDeactivateCalled === true);
assert('5.8 Modal de baja se cierra tras éxito', tab.showDeactivateModal === false);

// =========================================================================
// BLOQUE 6: Reactivación y Plantilla Template
// =========================================================================
console.log('\n--- BLOQUE 6: Reactivación y Plantilla Template ---');

let apiReactivateCalled = false;
api.admin.reactivateLocation = async (id) => {
  apiReactivateCalled = true;
  return { success: true, data: { id, is_active: true } };
};

const inactiveLoc = mockLocations[2]; // SEDE-OLD-01 (is_active = false)
await tab.reactivateLocation(inactiveLoc);
assert('6.1 reactivateLocation invoca a api.admin.reactivateLocation', apiReactivateCalled === true);

// Verificación de template HTML
const tmpl = AdminLocationsTab.template;
assert('6.2 Template contiene tabla semántica de sedes', tmpl.includes('<table') && tmpl.includes('Código') && tmpl.includes('Máquinas'));
assert('6.3 Template contiene selector de estado active/inactive/all', tmpl.includes('filterStatus') && tmpl.includes('Todas las Sedes'));
assert('6.4 Template contiene input de búsqueda', tmpl.includes('searchQuery'));
assert('6.5 Template contiene modal de alta con código inmutable', tmpl.includes('showCreateModal') && tmpl.includes('site_code'));
assert('6.6 Template contiene modal de edición', tmpl.includes('showEditModal'));
assert('6.6.1 Template contiene inputs numéricos requeridos de latitud y longitud',
  (tmpl.match(/type="number" step="any"/g) || []).length === 4
    && tmpl.includes('v-model="createForm.latitude"')
    && tmpl.includes('v-model="createForm.longitude"')
    && tmpl.includes('v-model="editForm.latitude"')
    && tmpl.includes('v-model="editForm.longitude"'));
assert('6.7 Template contiene modal de confirmación de baja con advertencia interactiva', tmpl.includes('showDeactivateModal') && tmpl.includes('canConfirmDeactivate'));
assert('6.8 Template contiene el botón "Geocodificar dirección" en alta y edición',
  (tmpl.match(/Geocodificar dirección/g) || []).length === 2
    && tmpl.includes('<VgIcon name="map-pin"')
    && tmpl.includes("geocodeAddress('create')")
    && tmpl.includes("geocodeAddress('edit')"));
assert('6.8.1 Los formularios de alta y edición piden el correo oficial obligatorio (RF-02.1)',
  (tmpl.match(/Correo oficial de la sede <span class="text-danger">\*<\/span>/g) || []).length === 2
    && tmpl.includes('v-model="createForm.contact_email"')
    && tmpl.includes('v-model="editForm.contact_email"')
    && tmpl.includes('createErrors.contact_email')
    && tmpl.includes('editErrors.contact_email')
    && tmpl.includes('data-testid="create-contact-email"')
    && tmpl.includes('data-testid="edit-contact-email"'));
assert('6.8.2 Los formularios de alta y edición piden el código postal obligatorio (QA 7)',
  (tmpl.match(/Código Postal <span class="text-danger">\*<\/span>/g) || []).length === 2
    && tmpl.includes('v-model="createForm.postal_code"')
    && tmpl.includes('v-model="editForm.postal_code"')
    && tmpl.includes('createErrors.postal_code')
    && tmpl.includes('editErrors.postal_code')
    && tmpl.includes('data-testid="create-postal-code"')
    && tmpl.includes('data-testid="edit-postal-code"'));
assert('6.9 Template contiene la previsualización de confirmación de coordenadas',
  tmpl.includes('createSuggestion') && tmpl.includes('editSuggestion')
    && tmpl.includes('applyGeocodeSuggestion(\'create\')') && tmpl.includes('applyGeocodeSuggestion(\'edit\')')
    && tmpl.includes('dismissGeocodeSuggestion')
    && tmpl.includes('Usar coordenadas') && tmpl.includes('Descartar'));

// =========================================================================
// BLOQUE 7: Zona operativa visible y excepción manual (Módulo 17, T-ZONE-14)
// =========================================================================
console.log('\n--- BLOQUE 7: Zona operativa visible y excepción manual ---');

// Catálogo territorial: dos zonas vivas y una retirada que no debe ofrecerse.
api.coordinator.getZones = async () => ({
  success: true,
  data: {
    unassigned_locations_count: 1,
    zones: [
      { id: 1, code: 'ZONA-BCN-NORTE', name: 'Barcelona Litoral y Norte', color_hex: '#2560ff', is_active: true },
      { id: 2, code: 'ZONA-BCN-SUR', name: 'Barcelona Sur y Poniente', color_hex: '#10b981', is_active: true },
      { id: 3, code: 'ZONA-RETIRADA', name: 'Zona Retirada', color_hex: '#dc2626', is_active: false },
    ]
  }
});

await tab.loadZones();
assert('7.1 loadZones puebla el catálogo y descarta las zonas inactivas',
  tab.zones.length === 2 && tab.zones.every(zone => zone.is_active !== false) && tab.zonesError === '');

assert('7.2 locationZone resuelve la demarcación por identificador', tab.locationZone(tab.locations[0])?.id === 1);
assert('7.3 locationZone devuelve null cuando la sede no tiene zona', tab.locationZone(tab.locations[1]) === null);
assert('7.4 La etiqueta territorial nombra la zona o declara su ausencia',
  tab.locationZoneLabel(tab.locations[0]) === 'Barcelona Litoral y Norte'
    && tab.locationZoneLabel(tab.locations[1]) === 'Sin Zona Asignada');
assert('7.5 El color corporativo sale del catálogo y no de un literal',
  tab.locationZoneColor(tab.locations[0]) === '#2560ff' && tab.locationZoneColor(tab.locations[1]) === null);

// Plantilla: la tabla publica la demarcación y la insignia de ausencia (RF-03.4).
assert('7.6 La tabla declara la columna de zona y sus dos insignias',
  tmpl.includes('Zona operativa')
    && tmpl.includes('data-testid="location-zone-badge"')
    && tmpl.includes('data-testid="location-zone-unassigned"')
    && tmpl.includes('Sin Zona Asignada')
    && tmpl.includes('data-testid="location-zone-forced"')
    && tmpl.includes('colspan="7"'));

// Plantilla: el modal permite forzar la zona o restablecer la herencia (RF-03.2).
assert('7.7 La edición ofrece heredar, forzar una zona o dejarla sin zona',
  tmpl.includes('data-testid="edit-zone-selection"')
    && tmpl.includes('Heredar del código postal (automática)')
    && tmpl.includes('Sin zona (forzada)')
    && tmpl.includes('v-for="zone in zones"'));

assert('7.8 openEditModal precarga la herencia automática en una sede sin excepción',
  (tab.openEditModal(tab.locations[0]), tab.editForm.zone_selection === ''
    && tab.editOriginalZone.is_manual_override === false && tab.editOriginalZone.zone_id === 1));

assert('7.9 openEditModal precarga la zona forzada de una sede con excepción',
  (tab.openEditModal(tab.locations[2]), tab.editForm.zone_selection === '2'
    && tab.editOriginalZone.is_manual_override === true));

// Despacho de la excepción manual: solo viaja cuando el coordinador la cambia.
let zoneOverrideCalls = [];
let zoneOverrideFailure = null;
api.coordinator.overrideLocationZone = async (locationId, zoneId, manualOverride) => {
  zoneOverrideCalls.push({ locationId, zoneId, manualOverride });
  if (zoneOverrideFailure) {
    throw new Error(zoneOverrideFailure);
  }
  return { success: true, data: { location_id: locationId, zone_id: zoneId, is_manual_override: manualOverride } };
};
api.put = async (endpoint, payload) => ({ success: true, data: { id: tab.editForm.id, ...payload } });

const fillEditForm = () => {
  tab.editForm.name = 'Hospital del Mar';
  tab.editForm.address = 'Passeig Marítim 25, Barcelona';
  tab.editForm.postal_code = '08003';
  tab.editForm.contact_name = 'Laura Sanitaria';
  tab.editForm.contact_phone = '600111222';
  tab.editForm.contact_email = 'recepcion.hospitalmar@cliente.es';
  tab.editForm.latitude = '41.385';
  tab.editForm.longitude = '2.193';
};

zoneOverrideCalls = [];
tab.openEditModal(tab.locations[0]);
fillEditForm();
await tab.submitEdit();
assert('7.10 Guardar sin tocar la zona no dispara ninguna excepción manual',
  zoneOverrideCalls.length === 0 && tab.showEditModal === false);

zoneOverrideCalls = [];
tab.openEditModal(tab.locations[0]);
fillEditForm();
tab.editForm.zone_selection = '2';
await tab.submitEdit();
assert('7.11 Forzar una zona envía la excepción con su identificador',
  zoneOverrideCalls.length === 1
    && zoneOverrideCalls[0].locationId === 1
    && zoneOverrideCalls[0].zoneId === 2
    && zoneOverrideCalls[0].manualOverride === true);

zoneOverrideCalls = [];
tab.openEditModal(tab.locations[1]);
fillEditForm();
tab.editForm.zone_selection = 'none';
await tab.submitEdit();
assert('7.12 «Sin zona (forzada)» fuerza la excepción sin demarcación',
  zoneOverrideCalls.length === 1
    && zoneOverrideCalls[0].zoneId === null
    && zoneOverrideCalls[0].manualOverride === true);

zoneOverrideCalls = [];
tab.openEditModal(tab.locations[2]);
fillEditForm();
tab.editForm.zone_selection = '';
await tab.submitEdit();
assert('7.13 «Heredar» restablece la herencia por código postal',
  zoneOverrideCalls.length === 1
    && zoneOverrideCalls[0].zoneId === null
    && zoneOverrideCalls[0].manualOverride === false);

zoneOverrideFailure = 'el catálogo territorial no responde';
zoneOverrideCalls = [];
tab.openEditModal(tab.locations[0]);
fillEditForm();
tab.editForm.zone_selection = '2';
await tab.submitEdit();
assert('7.14 Un fallo del override deja el modal abierto y declara lo que sí se guardó',
  tab.showEditModal === true
    && typeof tab.editErrors.general === 'string'
    && tab.editErrors.general.includes('se guardaron')
    && tab.editErrors.general.includes('no se pudo aplicar'));
zoneOverrideFailure = null;

const adminLocationsStyles = fs.readFileSync(
  new URL('../../public/assets/css/styles.css', import.meta.url),
  'utf8'
);
assert('7.15 La tabla de sedes muestra nombre, dirección y contacto completos sin truncado',
  !tmpl.includes('vg-admin-locations-table__truncate')
    && tmpl.includes('vg-admin-locations-table__text')
    && adminLocationsStyles.includes('.vg-admin-locations-table__text')
    && adminLocationsStyles.includes('overflow-wrap: anywhere;'));

assert('7.16 H-50-QA-04: la cabecera «Gestión y Catálogo de Sedes» usa <h2> y conserva las clases visuales .h5',
  tmpl.includes('<h2 class="h5 mb-1 text-primary fw-bold"><VgIcon name="building" /> Gestión y Catálogo de Sedes</h2>')
    && !tmpl.includes('<h3 class="h5 mb-1 text-primary fw-bold"><VgIcon name="building" /> Gestión y Catálogo de Sedes</h3>'));

assert('7.17 H-50-QA-09: el buscador de sedes y el filtro de estado exponen nombre accesible',
  /<input[\s\S]{0,260}?id="admin-location-search"[\s\S]{0,260}?aria-label="Buscar sede o dirección"/.test(tmpl)
    && /<label[^>]*for="admin-locations-status-filter"[^>]*>Estado:<\/label>/.test(tmpl)
    && /<select[^>]*id="admin-locations-status-filter"/.test(tmpl));

const adminLocationsFilterBlock = tmpl.slice(
  tmpl.indexOf('vg-admin-locations-filters'),
  tmpl.indexOf('<!-- Tabla de Sedes -->')
);
const adminDashboardSource = fs.readFileSync(
  new URL('../../public/assets/js/views/CoordinatorDashboardView.js', import.meta.url),
  'utf8'
);
const adminSubtabBlock = adminDashboardSource.slice(
  adminDashboardSource.indexOf('data-testid="admin-panel-container"'),
  adminDashboardSource.indexOf('<AdminLocationsTab')
);
assert('7.18 H-50-QA-10: los filtros de sedes usan primitivas vg sin Bootstrap heredado',
  adminLocationsFilterBlock.includes('vg-admin-locations-filters">')
    && adminLocationsFilterBlock.includes('vg-admin-locations-filters__row')
    && adminLocationsFilterBlock.includes('class="vg-input vg-admin-locations-filters__input"')
    && adminLocationsFilterBlock.includes('class="vg-select"')
    && !adminLocationsFilterBlock.includes('form-control')
    && !adminLocationsFilterBlock.includes('form-select')
    && !adminLocationsFilterBlock.includes('input-group')
    && adminLocationsStyles.includes('.vg-admin-locations-filters__row'));
assert('7.19 H-50-QA-10: la subbarra de Administración comparte el layout de subpestañas',
  adminSubtabBlock.includes('vg-subtabs-card vg-admin-subtabs')
    && adminSubtabBlock.includes('padding: 10px 16px')
    && adminSubtabBlock.includes('class="vg-subtabs-bar"')
    && !adminSubtabBlock.includes('card-body py-2 px-3'));

// =========================================================================
// RESUMEN FINAL
// =========================================================================
console.log('\n======================================================================');
if (failures === 0) {
  console.log(` RESULTADO: ¡TODAS LAS PRUEBAS FRONTEND PASARON EXITOSAMENTE (${assertions} aserciones)!`);
  console.log(' CONDICIÓN T-ADM-13 CUMPLIDA.');
  process.exit(0);
} else {
  console.error(` RESULTADO: ${failures} fallos detectados de ${assertions} aserciones.`);
  process.exit(1);
}
