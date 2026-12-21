/**
 * VendGuard - Frontend Test Suite (restocker_route_view.test.mjs)
 *
 * Certifica la vista móvil del Cargador / Reponedor de Ruta (T-RES-12 y
 * T-PLN-13 · D1, D2, RF-04.1 a RF-04.3, RF-05.2, QA 2, Art. V.4, RNF-03):
 * - Acceso exclusivo de `RESTOCKER`: otro rol se rechaza y la sesión se descarta.
 * - Cabecera con nombre, `operator_code` e insignias Titular / Suplente.
 * - Ciclo completo de jornada y cierre directo sin modal de relevo SAT.
 * - Contador diario en vivo y «⏱️ Mis Horas» de solo lectura, sin id ajeno.
 * - Estado base de ruta sin paradas inventadas.
 * - Listado de máquinas de las zonas vivas con resumen de stock y modal de
 *   planograma de solo lectura, sin coste ni margen (T-PLN-13, QA 2, Art. V.4).
 * - Enrutamiento de sesión del Shell Vue 3 hacia `restocker`.
 * - Fidelidad al sistema de diseño: tokens CSS, cero colores literales.
 *
 * Dogma Vanilla: runner ES Module puro sin dependencias externas.
 */

// Mock storage
const storageMock = new Map();
globalThis.localStorage = {
  getItem: (k) => storageMock.get(k) ?? null,
  setItem: (k, v) => storageMock.set(k, String(v)),
  removeItem: (k) => storageMock.delete(k),
  clear: () => storageMock.clear()
};
globalThis.sessionStorage = { ...globalThis.localStorage };

import { readFileSync } from 'node:fs';
import { api, ApiError } from '../../public/assets/js/api.js';
import { store } from '../../public/assets/js/store.js';
import { RestockerRouteView } from '../../public/assets/js/components/RestockerRouteView.js';
import { RestockVisitOfflineQueue } from '../../public/assets/js/utils/RestockVisitOfflineQueue.js';
import { CashCollectionOfflineQueue } from '../../public/assets/js/utils/CashCollectionOfflineQueue.js';
import {
  RestockerIncidentOfflineQueue,
  RESTOCKER_INCIDENT_PENDING,
  RESTOCKER_INCIDENT_CONFLICT,
  RESTOCKER_INCIDENT_OPERATIONS
} from '../../public/assets/js/utils/RestockerIncidentOfflineQueue.js';
import {
  UsageWearOfflineQueue,
  USAGE_WEAR_PENDING
} from '../../public/assets/js/utils/UsageWearOfflineQueue.js';
import { createFakeIndexedDb } from '../Support/FakeIndexedDb.mjs';

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - RestockerRouteView (T-RES-12 / T-PLN-13)');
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

function buildVm(overrides = {}) {
  const vm = {
    ...RestockerRouteView.data(),
    ...RestockerRouteView.methods,
    ...overrides
  };
  for (const [name, getter] of Object.entries(RestockerRouteView.computed)) {
    Object.defineProperty(vm, name, { get: getter, configurable: true });
  }
  return vm;
}

const viewSource = readFileSync(
  new URL('../../public/assets/js/components/RestockerRouteView.js', import.meta.url),
  'utf8'
);
const appSource = readFileSync(new URL('../../public/assets/js/app.js', import.meta.url), 'utf8');
const cssSource = readFileSync(new URL('../../public/assets/css/styles.css', import.meta.url), 'utf8');
const storeSource = readFileSync(new URL('../../public/assets/js/store.js', import.meta.url), 'utf8');
const apiSource = readFileSync(new URL('../../public/assets/js/api.js', import.meta.url), 'utf8');

// ─────────────────────────────────────────────────────────────────────────────
// 1. Estado inicial y perfil
// ─────────────────────────────────────────────────────────────────────────────
const vm = buildVm();
assert('data() arranca fuera de turno', vm.shiftStatus === 'OFF_SHIFT');
assert('data() no inventa zonas al arrancar', vm.zones.primary_zone === null && vm.zones.backup_zones.length === 0);
assert('data() arranca sin paradas de ruta', Array.isArray(vm.routeStops) && vm.routeStops.length === 0);
assert('data() arranca con «Mis Horas» cerrado', vm.showMyHoursModal === false);
assert('data() no expone estado de relevo SAT', !('showShiftHandoverModal' in vm) && !('handoverMode' in vm));

store.state.user = { id: 12, name: 'Lucía Gómez', role: 'RESTOCKER' };
assert('isAuthenticated exige el rol RESTOCKER', vm.isAuthenticated === true);
store.state.user = { id: 3, name: 'Jordi Ruta', role: 'TECHNICIAN' };
assert('isAuthenticated rechaza a un técnico SAT', vm.isAuthenticated === false);
store.state.user = null;

// ─────────────────────────────────────────────────────────────────────────────
// 2. Bootstrap de ruta y cabecera de zonas (RF-04.1)
// ─────────────────────────────────────────────────────────────────────────────
const originalGet = api.get;
const originalPost = api.post;
let requestedUrls = [];

const bootstrapPayload = {
  data: {
    restocker: {
      id: 12,
      name: 'Lucía Gómez',
      email: 'lucia.restocker@vendguard.local',
      operator_code: 'REP-01',
      role: 'RESTOCKER'
    },
    zones: {
      primary_zone: { id: 1, code: 'ZONA-BCN-NORTE', name: 'Barcelona Litoral y Norte', role_in_zone: 'PRIMARY' },
      backup_zones: [{ id: 2, code: 'ZONA-BCN-CENTRO', name: 'Barcelona Distrito Centro', role_in_zone: 'BACKUP' }]
    },
    shift: { status: 'MEAL_BREAK', active_shift_id: 45, today_effective_seconds: 7200 },
    machines: [
      {
        id: 7,
        code: 'VEND-0701',
        model: 'Jofemar Vision',
        machine_type: 'COMBO',
        location_id: 1,
        location_name: 'Hospital del Mar',
        site_code: 'HOSP-MAR',
        zone_id: 1,
        zone_code: 'ZONA-BCN-NORTE',
        zone_name: 'Barcelona Litoral y Norte',
        sanitary_status: 'OK',
        active_slots_count: 6,
        stockout_slots_count: 1,
        low_stock_slots_count: 2,
        ok_slots_count: 3,
        inactive_product_slots_count: 1,
        total_capacity: 60,
        total_estimated_qty: 38,
        fill_rate_percent: 63.33
      },
      {
        id: 8,
        code: 'VEND-0801',
        model: 'Necta Korinto',
        machine_type: 'HOT_DRINKS',
        location_id: 2,
        location_name: 'Torre Glòries',
        site_code: 'TORRE-GLO',
        zone_id: 2,
        zone_code: 'ZONA-BCN-CENTRO',
        zone_name: 'Barcelona Distrito Centro',
        sanitary_status: 'OK',
        active_slots_count: 4,
        stockout_slots_count: 0,
        low_stock_slots_count: 0,
        ok_slots_count: 4,
        inactive_product_slots_count: 0,
        total_capacity: 40,
        total_estimated_qty: 36,
        fill_rate_percent: 90
      }
    ],
    site_coincidence: {
      1: [{
        user_id: 7,
        name: 'Marta Técnica Ruta BCN',
        operator_code: 'OP-02',
        role: 'TECHNICIAN',
        shift_status: 'ON_SHIFT',
        activity_summary: '1 avería SAT activa en esta sede'
      }]
    },
    route_stops: [],
    recent_visits: [
      {
        id: 31,
        visit_code: 'MRV-2026-0031',
        machine_id: 7,
        machine_code: 'VEND-0701',
        location_name: 'Hospital del Mar',
        status: 'COMPLETED',
        status_label: 'Completada',
        completed_at: '2026-11-13T09:15:00+00:00',
        cabin_temp_celsius: 3.8,
        units_added: 12,
        units_withdrawn: 2
      }
    ]
  }
};

api.get = async (url) => {
  requestedUrls.push(url);
  if (url === '/restocker/my-route') {
    return bootstrapPayload;
  }
  if (url === '/technician/shift/status') {
    return { status: 'ON_SHIFT', today_summary: { effective_formatted: '02h 30m', meal_break_formatted: '00h 15m' } };
  }
  throw new Error('URL inesperada: ' + url);
};

const routeVm = buildVm();
await routeVm.loadMyRoute();
assert('loadMyRoute() consulta el bootstrap propio del reponedor', requestedUrls[0] === '/restocker/my-route');
assert('loadMyRoute() publica el perfil y el código de operario', routeVm.restocker.name === 'Lucía Gómez' && routeVm.operatorCode === 'REP-01');
assert('loadMyRoute() publica la zona titular y la suplente', routeVm.primaryZone.id === 1 && routeVm.backupZones.length === 1);
assert('zoneRoleLabel() distingue Titular y Suplente', routeVm.zoneRoleLabel(routeVm.primaryZone) === 'Titular' && routeVm.zoneRoleLabel(routeVm.backupZones[0]) === 'Suplente');
assert('loadMyRoute() aplica el estado de turno del bootstrap', routeVm.shiftStatus === 'MEAL_BREAK' && routeVm.activeShiftId === 45);
assert('El contador diario formatea los segundos efectivos', routeVm.todayEffectiveFormatted === '02h 00m', routeVm.todayEffectiveFormatted);
assert('El estado base de ruta queda vacío sin paradas inventadas', routeVm.routeStops.length === 0);
assert('loadMyRoute() publica las dos máquinas de sus zonas', routeVm.machines.length === 2 && routeVm.machines[0].code === 'VEND-0701');
assert(
  'loadMyRoute() recibe location_id y la coincidencia indexada por sede',
  routeVm.machines.every((machine) => Number.isInteger(machine.location_id) && machine.location_id > 0)
    && routeVm.siteCoincidenceForLocation(routeVm.machines[0].location_id).length === 1
    && routeVm.siteCoincidenceSummary(routeVm.machines[0].location_id).includes('Marta Técnica Ruta BCN (OP-02)')
    && routeVm.siteCoincidenceForLocation(routeVm.machines[1].location_id).length === 0
);
assert('loadMyRoute() publica el historial reciente de visitas', routeVm.recentVisits.length === 1 && routeVm.recentVisits[0].visit_code === 'MRV-2026-0031');
assert('machineHasAlert() distingue la máquina con alertas', routeVm.machineHasAlert(routeVm.machines[0]) === true && routeVm.machineHasAlert(routeVm.machines[1]) === false);
assert('machineTypeLabel() traduce las tipologías', routeVm.machineTypeLabel('COMBO') === 'Mixta' && routeVm.machineTypeLabel('HOT_DRINKS') === 'Bebidas calientes');

requestedUrls = [];
await routeVm.loadShiftStatus();
assert('loadShiftStatus() consulta la ruta compartida del turno', requestedUrls[0] === '/technician/shift/status');
assert('loadShiftStatus() refresca el contador con today_summary', routeVm.todayEffectiveFormatted === '02h 30m');

// ─────────────────────────────────────────────────────────────────────────────
// 2 bis. Contador diario en vivo (RF-04.3)
// ─────────────────────────────────────────────────────────────────────────────
const liveSummary = {
  date: '2026-10-25',
  sessions_count: 1,
  gross_seconds: 14400,
  gross_formatted: '04h 00m',
  meal_break_seconds: 1800,
  meal_break_formatted: '00h 30m',
  effective_seconds: 12600,
  effective_formatted: '03h 30m'
};

const originalDateNow = Date.now;
let fakeNow = 1760000000000;
Date.now = () => fakeNow;
const liveVm = buildVm();
try {
  liveVm.applyShiftResponse({ status: 'ON_SHIFT', today_summary: liveSummary }, 'OFF_SHIFT');
  assert(
    'El contador en vivo del reponedor parte del acumulado del servidor',
    liveVm.todayEffectiveFormatted === '03h 30m' && liveVm.todayMealFormatted === '00h 30m',
    `${liveVm.todayEffectiveFormatted} · ${liveVm.todayMealFormatted}`
  );

  fakeNow += 65 * 1000;
  liveVm.tickShiftClock();
  assert(
    'El contador del reponedor suma los minutos trabajados sin nueva petición',
    liveVm.todayEffectiveFormatted === '03h 31m',
    liveVm.todayEffectiveFormatted
  );
  assert(
    'En turno la pausa de comida del reponedor permanece congelada',
    liveVm.todayMealFormatted === '00h 30m',
    liveVm.todayMealFormatted
  );

  liveVm.applyShiftResponse({ status: 'MEAL_BREAK', today_summary: liveSummary }, 'ON_SHIFT');
  fakeNow += 65 * 1000;
  liveVm.tickShiftClock();
  assert(
    'En pausa de comida el tiempo efectivo del reponedor se congela',
    liveVm.todayEffectiveFormatted === '03h 30m',
    liveVm.todayEffectiveFormatted
  );
  assert(
    'En pausa de comida el contador de comida del reponedor avanza en vivo',
    liveVm.todayMealFormatted === '00h 31m',
    liveVm.todayMealFormatted
  );

  liveVm.applyShiftResponse({ status: 'OFF_SHIFT', today_summary: liveSummary }, 'OFF_SHIFT');
  fakeNow += 120 * 1000;
  liveVm.tickShiftClock();
  assert(
    'Fuera de turno el contador del reponedor no avanza',
    liveVm.todayEffectiveFormatted === '03h 30m' && liveVm.todayMealFormatted === '00h 30m',
    `${liveVm.todayEffectiveFormatted} · ${liveVm.todayMealFormatted}`
  );
} finally {
  liveVm.stopShiftClock();
  Date.now = originalDateNow;
}

const originalSetTimeout = globalThis.setTimeout;
const originalClearTimeout = globalThis.clearTimeout;
let timeoutCallback = null;
let timeoutMs = null;
let clearedTimer = null;
globalThis.setTimeout = (callback, ms) => {
  timeoutCallback = callback;
  timeoutMs = ms;
  return 777;
};
globalThis.clearTimeout = (id) => {
  clearedTimer = id;
};
Date.now = () => 1760000000000;
try {
  const timerVm = buildVm();
  timerVm.applyShiftResponse({ status: 'ON_SHIFT', today_summary: liveSummary }, 'OFF_SHIFT');
  assert(
    'El contador del reponedor programa una actualización al cambiar el minuto, sin intervalo de un segundo',
    typeof timeoutCallback === 'function' && timeoutMs === 60000
      && !viewSource.includes('setInterval(() => this.tickShiftClock()'),
    `callback=${typeof timeoutCallback} ms=${timeoutMs}`
  );

  Date.now = () => 1760000060000;
  timeoutCallback();
  assert(
    'Al cambiar el minuto el reloj del reponedor actualiza el contador y reprograma el siguiente',
    timerVm.todayEffectiveFormatted === '03h 31m'
      && typeof timeoutCallback === 'function' && timeoutMs === 60000,
    `${timerVm.todayEffectiveFormatted} · ms=${timeoutMs}`
  );

  const offsetVm = buildVm();
  offsetVm.applyShiftResponse(
    {
      status: 'ON_SHIFT',
      today_summary: { ...liveSummary, effective_seconds: 12630, effective_formatted: '03h 30m' }
    },
    'OFF_SHIFT'
  );
  assert(
    'El reloj del reponedor espera solo hasta el próximo minuto visible (30 s si el acumulado va a mitad de minuto)',
    timeoutMs === 30000,
    `ms=${timeoutMs}`
  );

  timerVm.stopShiftClock();
  assert('stopShiftClock limpia el temporizador del turno del reponedor', clearedTimer === 777);

  const unmountVm = buildVm();
  unmountVm._shiftClock = 888;
  RestockerRouteView.beforeUnmount.call(unmountVm);
  assert(
    'beforeUnmount limpia el temporizador del turno del reponedor',
    clearedTimer === 888 && unmountVm._shiftClock === null
  );
} finally {
  Date.now = originalDateNow;
  globalThis.setTimeout = originalSetTimeout;
  globalThis.clearTimeout = originalClearTimeout;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Ciclo de jornada y cierre directo (RF-04.2, D1)
// ─────────────────────────────────────────────────────────────────────────────
const posts = [];
api.post = async (url, body) => {
  posts.push({ url, body });
  if (url === '/technician/shift/start') {
    return { status: 'ON_SHIFT', today_summary: { effective_formatted: '00h 05m', meal_break_formatted: '00h 00m' } };
  }
  if (url === '/technician/shift/pause-meal') {
    return { status: 'MEAL_BREAK', today_summary: { effective_formatted: '02h 00m', meal_break_formatted: '00h 10m' } };
  }
  if (url === '/technician/shift/resume') {
    return { status: 'ON_SHIFT', today_summary: { effective_formatted: '02h 10m', meal_break_formatted: '00h 10m' } };
  }
  if (url === '/technician/shift/close') {
    return { data: { status: 'OFF_SHIFT', today_summary: { effective_formatted: '02h 20m', meal_break_formatted: '00h 10m' } } };
  }
  throw new Error('URL inesperada: ' + url);
};

const shiftVm = buildVm({ loadMyRoute: async () => {} });
await shiftVm.startShift();
assert('Iniciar Turno llama al endpoint compartido', posts[0].url === '/technician/shift/start' && shiftVm.shiftStatus === 'ON_SHIFT');
await shiftVm.pauseMealShift();
assert('Pausa para Comer deja el turno en MEAL_BREAK', posts[1].url === '/technician/shift/pause-meal' && shiftVm.shiftStatus === 'MEAL_BREAK');
await shiftVm.resumeMealShift();
assert('Reanudar Turno vuelve a ON_SHIFT', posts[2].url === '/technician/shift/resume' && shiftVm.shiftStatus === 'ON_SHIFT');

shiftVm.shiftStatus = 'MEAL_BREAK';
await shiftVm.closeShift();
const closeCall = posts[posts.length - 1];
assert('Cerrar Turno desde MEAL_BREAK cierra directamente', closeCall.url === '/technician/shift/close' && shiftVm.shiftStatus === 'OFF_SHIFT');
assert('El cierre directo no envía relevo, receptor ni tickets SAT', closeCall.body && Object.keys(closeCall.body).length === 0);
assert('El cierre directo limpia el identificador de turno', shiftVm.activeShiftId === null);
assert('El cierre directo deja un acuse al reponedor', shiftVm.feedbackMessage.includes('Jornada cerrada'));

// ─────────────────────────────────────────────────────────────────────────────
// 3b. H-37-08: la ruta móvil se recarga al iniciar y cerrar turno
// ─────────────────────────────────────────────────────────────────────────────
const reloadOriginalGet = api.get;
const reloadOriginalPost = api.post;
let routeReloadRequests = 0;
let reloadShiftStatus = 'OFF_SHIFT';

api.get = async (url) => {
  if (url !== '/restocker/my-route') throw new Error('URL inesperada: ' + url);
  routeReloadRequests++;
  return {
    data: {
      restocker: bootstrapPayload.data.restocker,
      zones: bootstrapPayload.data.zones,
      shift: { status: reloadShiftStatus },
      route_stops: [],
      route_plan: null
    }
  };
};
api.post = async (url) => {
  if (url === '/technician/shift/start') {
    reloadShiftStatus = 'ON_SHIFT';
  } else if (url === '/technician/shift/close') {
    reloadShiftStatus = 'OFF_SHIFT';
  } else {
    throw new Error('URL inesperada: ' + url);
  }
  return { data: { status: reloadShiftStatus } };
};

const reloadVm = buildVm({
  loadPendingVisitQueue: async () => {},
  loadPendingCashQueue: async () => {},
  loadPendingRouteOverrides: async () => {},
  persistRouteSnapshot: async () => {}
});
await reloadVm.startShift();
assert(
  'H-37-08: Iniciar Turno recarga /api/restocker/my-route tras el éxito',
  routeReloadRequests === 1 && reloadVm.shiftStatus === 'ON_SHIFT'
);
await reloadVm.closeShift();
assert(
  'H-37-08: Cerrar Turno recarga /api/restocker/my-route y deja OFF_SHIFT',
  routeReloadRequests === 2
    && reloadVm.shiftStatus === 'OFF_SHIFT'
    && reloadVm.feedbackMessage.includes('Jornada cerrada')
);
api.get = reloadOriginalGet;
api.post = reloadOriginalPost;

// ─────────────────────────────────────────────────────────────────────────────
// 4. «⏱️ Mis Horas» de solo lectura y aislamiento (RF-04.3, Art. V.4)
// ─────────────────────────────────────────────────────────────────────────────
const originalMyHours = api.technicianShift.getMyHours;
let myHoursArgs = null;
api.technicianShift.getMyHours = async (...args) => {
  myHoursArgs = args;
  return {
    data: {
      month: '2026-11',
      from_date: '2026-11-01',
      to_date: '2026-11-30',
      summary: { total_sessions: 2, gross_formatted: '16h 00m', meal_break_formatted: '01h 00m', effective_formatted: '15h 00m' },
      sessions: [
        {
          id: 45,
          shift_date: '2026-11-11',
          effective_formatted: '07h 30m',
          is_force_closed: true,
          is_adjusted: true,
          original_closed_at: '2026-11-11T17:30:00+01:00'
        }
      ]
    }
  };
};

const hoursVm = buildVm();
await hoursVm.openMyHours();
assert('openMyHours() abre el panel y carga la autoconsulta', hoursVm.showMyHoursModal === true);
assert('getMyHours() se invoca sin ningún identificador ajeno (Art. V.4)', Array.isArray(myHoursArgs) && myHoursArgs.length === 0);
assert('La autoconsulta publica el mes y su resumen', hoursVm.myHours.month === '2026-11' && hoursVm.myHoursSummary.effective_formatted === '15h 00m');
assert('myHoursMonthLabel() pinta el mes en castellano', hoursVm.myHoursMonthLabel === 'Noviembre de 2026', hoursVm.myHoursMonthLabel);
assert('Las sesiones propias se conservan sin duplicar', hoursVm.myHoursSessions.length === 1 && hoursVm.myHoursIsEmpty === false);
assert('hasShiftOriginalMarks() reconoce las marcas originales', hoursVm.hasShiftOriginalMarks(hoursVm.myHoursSessions[0]) === true);
hoursVm.closeMyHours();
assert('closeMyHours() cierra el panel sin borrar los datos', hoursVm.showMyHoursModal === false && hoursVm.myHoursSessions.length === 1);
api.technicianShift.getMyHours = originalMyHours;

// ─────────────────────────────────────────────────────────────────────────────
// 5. Acceso exclusivo del rol (RF-04.1)
// ─────────────────────────────────────────────────────────────────────────────
const originalLogin = api.auth.internalLogin;
api.auth.internalLogin = async () => ({
  user: { id: 3, name: 'Jordi Ruta', role: 'TECHNICIAN' },
  token: 'auth_token_tecnico'
});
const deniedVm = buildVm({ loginEmail: 'jordi@vendguard.internal', loginPassword: 'Password123!' });
await deniedVm.handleLogin();
assert('Un técnico SAT no entra en la vista de reposición', deniedVm.loginError.includes('exclusiva de Cargadores'));
assert('Un rol ajeno no deja sesión abierta', store.state.token === null);

api.auth.internalLogin = async () => ({
  user: { id: 12, name: 'Lucía Gómez', role: 'RESTOCKER', operator_code: 'REP-01' },
  token: 'auth_token_rep01'
});
requestedUrls = [];
const allowedVm = buildVm({ loginEmail: 'lucia@vendguard.local', loginPassword: 'Password123!' });
await allowedVm.handleLogin();
assert('El reponedor entra con su propia cuenta', allowedVm.loginError === '' && store.state.user.role === 'RESTOCKER');
assert('Tras el acceso se cargan ruta y jornada propias', requestedUrls.includes('/restocker/my-route') && requestedUrls.includes('/technician/shift/status'));
assert('El getter del store reconoce la sesión de reposición', store.isRestocker === true && store.isCoordinator === false && store.isTechnician === false);
store.clearSession();
api.auth.internalLogin = originalLogin;

// ─────────────────────────────────────────────────────────────────────────────
// 6. Enrutamiento del Shell Vue 3 (D1)
// ─────────────────────────────────────────────────────────────────────────────
assert('El Shell importa RestockerRouteView', appSource.includes("import { RestockerRouteView } from './components/RestockerRouteView.js'"));
assert('El Shell registra el componente', /components:\s*\{[\s\S]*RestockerRouteView/.test(appSource));
assert('La restauración de sesión enruta RESTOCKER a restocker', /role === 'RESTOCKER'[\s\S]{0,80}currentView = 'restocker'/.test(appSource));
assert('sessionView() reconoce la vista de reposición', /role === 'RESTOCKER'[\s\S]{0,80}return 'restocker'/.test(appSource));
assert('La plantilla monta RestockerRouteView para su vista', appSource.includes('currentView === \'restocker\'') && appSource.includes('<RestockerRouteView'));
assert('El store expone isRestocker', storeSource.includes('get isRestocker()'));
assert('El service worker precachea la vista del reponedor', readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8').includes('/assets/js/components/RestockerRouteView.js'));

// ─────────────────────────────────────────────────────────────────────────────
// 7. Interfaz y sistema de diseño (RF-04.1 a RF-04.3, RNF-03)
// ─────────────────────────────────────────────────────────────────────────────
assert('La cabecera publica nombre y código de operario', viewSource.includes('data-testid="restocker-header"') && viewSource.includes('data-testid="restocker-operator-code"'));
assert('Las insignias de zona existen', viewSource.includes('data-testid="zone-badge-primary"') && viewSource.includes('data-testid="zone-badge-backup"'));
assert('La barra de jornada tiene los cuatro controles', viewSource.includes('data-testid="btn-start-shift"') && viewSource.includes('data-testid="btn-pause-meal"') && viewSource.includes('data-testid="btn-resume-shift"') && viewSource.includes('data-testid="btn-close-shift"'));
const templateBlock = viewSource.slice(viewSource.indexOf('template:'));
assert(
  'La plantilla no contiene modal de relevo ni campos de traspaso',
  !/handover|target_technician_id|relevo de averías/i.test(templateBlock)
);
assert('La vista no consume la ruta SAT', !viewSource.includes('/technician/my-route') && !viewSource.includes('/coordinator/'));
assert('El estado base de ruta está presente con el copy vigente', viewSource.includes('data-testid="restocker-route-base"') && viewSource.includes('aparecerán aquí cuando coordinación las asigne') && !viewSource.includes('Features 24, 26 y 27'));
assert('«Mis Horas» es un modal de solo lectura con sus insignias', viewSource.includes('data-testid="modal-my-hours"') && viewSource.includes('Cierre forzado') && viewSource.includes('Ajustado por Coordinación'));
assert('El contador diario y su acceso están en la barra', viewSource.includes('data-testid="restocker-today-summary"') && viewSource.includes('data-testid="btn-open-my-hours"'));
assert(
  'El contador diario del reponedor usa el resumen vivo con reloj local',
  viewSource.includes('todayEffectiveFormatted') &&
    viewSource.includes('todayMealFormatted') &&
    viewSource.includes('liveTodaySummary') &&
    viewSource.includes('this.stopShiftClock()')
);

const styleBlocks = templateBlock;
assert(
  'La vista no contiene colores hexadecimales literales',
  !/#[0-9a-fA-F]{3,8}\b/.test(styleBlocks),
  (styleBlocks.match(/#[0-9a-fA-F]{3,8}\b/g) || []).slice(0, 5).join(', ')
);
assert(
  'La vista usa tipografía dual y paleta de tokens',
  styleBlocks.includes('var(--font-display)') &&
    styleBlocks.includes('var(--font-body)') &&
    styleBlocks.includes('var(--color-slate)') &&
    styleBlocks.includes('var(--color-ink-muted)')
);
assert(
  'Los bordes son conservadores: 4px interactivo y 8px tarjeta',
  styleBlocks.includes('var(--radius-interactive)') && styleBlocks.includes('var(--radius-card)')
);
assert(
  'El diseño es mobile-first con shell .vg-restock-shell sin anchos fijos de escritorio',
  styleBlocks.includes('vg-restock-shell') && !styleBlocks.includes('min-width: 1024px')
);

// ─────────────────────────────────────────────────────────────────────────────
// 8. Máquinas de zona y planograma de solo lectura (T-PLN-13, D2, QA 2, Art. V.4)
// ─────────────────────────────────────────────────────────────────────────────
const originalRestockerPlanogram = api.restocker.getMachinePlanogram;
let loadedPlanogramMachineId = null;

const restockerPlanogramPayload = {
  data: {
    machine: {
      id: 7,
      code: 'VEND-0701',
      model: 'Jofemar Vision',
      machine_type: 'COMBO',
      location_name: 'Hospital del Mar',
      zone_name: 'Barcelona Litoral y Norte',
      sanitary_status: 'OK'
    },
    summary: {
      active_slots_count: 2,
      stockout_slots_count: 1,
      low_stock_slots_count: 1,
      ok_slots_count: 0,
      inactive_product_slots_count: 1,
      total_capacity: 20,
      total_estimated_qty: 3,
      fill_rate_percent: 15
    },
    slots: [
      {
        id: 101,
        slot_code: '11',
        product_id: 1,
        product_sku: 'SAND-JAMON',
        product_name: 'Sándwich mixto',
        product_category: 'PERISHABLE_FOOD',
        product_unit_type: 'UNIT',
        requires_cold_chain: true,
        product_is_active: true,
        sale_price_eur: 2.4,
        max_capacity: 10,
        current_estimated_qty: 0,
        min_threshold: 3,
        restock_needed_qty: 10,
        stock_status: 'STOCKOUT',
        stock_status_label: 'Agotado',
        is_active: true,
        fill_rate_percent: 0
      },
      {
        id: 102,
        slot_code: '12',
        product_id: 2,
        product_sku: 'SNACK-PATATAS',
        product_name: 'Patatas saladas',
        product_category: 'SNACK',
        product_unit_type: 'UNIT',
        requires_cold_chain: false,
        product_is_active: false,
        sale_price_eur: 1.2,
        max_capacity: 10,
        current_estimated_qty: 3,
        min_threshold: 3,
        restock_needed_qty: 7,
        stock_status: 'LOW_STOCK',
        stock_status_label: 'Bajo umbral',
        is_active: true,
        fill_rate_percent: 30
      }
    ]
  }
};

api.restocker.getMachinePlanogram = async (machineId) => {
  loadedPlanogramMachineId = machineId;
  return restockerPlanogramPayload;
};

assert('El cliente API expone el planograma territorial del reponedor', typeof api.restocker.getMachinePlanogram === 'function');
assert('El endpoint del cliente es el planograma /restocker/machines/{id}/planogram', apiSource.includes('/restocker/machines/${encodeURIComponent(machineId)}/planogram'));

await routeVm.openPlanogram(routeVm.machines[0]);
assert('Abrir el planograma fija la máquina y el modal', routeVm.showPlanogramModal === true && routeVm.selectedMachine.id === 7);
assert('El modal carga el planograma de la máquina elegida', loadedPlanogramMachineId === 7 && routeVm.planogram.machine.code === 'VEND-0701');
assert('El resumen publica carriles, agotados, bajo umbral y llenado', routeVm.planogramSummary.active_slots_count === 2 && routeVm.planogramSummary.stockout_slots_count === 1 && routeVm.planogramSummary.low_stock_slots_count === 1 && routeVm.planogramSummary.fill_rate_percent === 15);
assert('La parrilla conserva los dos carriles activos', routeVm.planogramSlots.length === 2 && routeVm.planogramSlots[0].slot_code === '11');
assert('Los carriles leídos no incluyen coste ni margen', !('unit_cost_eur' in routeVm.planogramSlots[0]) && !('unit_margin_eur' in routeVm.planogramSlots[0]));
assert('El semáforo traduce los estados del carril', routeVm.stockStatusLabel('STOCKOUT') === 'Agotado' && routeVm.stockStatusLabel('LOW_STOCK') === 'Bajo umbral' && routeVm.stockStatusLabel('OK') === 'Abastecido');
assert('categoryLabel() y unitTypeLabel() traducen la referencia', routeVm.categoryLabel('PERISHABLE_FOOD') === 'Perecedero' && routeVm.unitTypeLabel('UNIT') === 'Unidad');
assert('slotFillPercent() respeta el porcentaje del servidor', routeVm.slotFillPercent(routeVm.planogramSlots[1]) === 30);
assert('formatPrice() publica el PVP sin coste interno', routeVm.formatPrice(routeVm.planogramSlots[0].sale_price_eur) === '2.40 €');
assert('El modal identifica el producto dado de baja para sustituirlo', routeVm.planogramSlots[1].product_is_active === false);
assert('La insignia de baja usa el copy canónico', viewSource.includes('Producto dado de baja (Sustituir)'));
assert('La vista usa el lenguaje visual Estudio Cálido sin emojis', !/[\p{Extended_Pictographic}★✕✓✗✘]/u.test(viewSource));

routeVm.closePlanogram();
assert('Cerrar el modal limpia selección y planograma', routeVm.showPlanogramModal === false && routeVm.selectedMachine === null && routeVm.planogram === null);

api.restocker.getMachinePlanogram = async () => {
  throw new Error('MACHINE_OUTSIDE_RESTOCKER_ZONES');
};
await routeVm.openPlanogram(routeVm.machines[0]);
assert('Un 403 del servidor se declara sin cerrar el modal', routeVm.showPlanogramModal === true && routeVm.planogramError.includes('MACHINE_OUTSIDE_RESTOCKER_ZONES'));
assert('El fallo de lectura no deja cargando el modal', routeVm.planogramLoading === false);
routeVm.closePlanogram();
api.restocker.getMachinePlanogram = originalRestockerPlanogram;

const planogramModalSource = viewSource.slice(
  viewSource.indexOf('data-testid="modal-restocker-planogram"'),
  viewSource.indexOf('data-testid="modal-my-hours"')
);
assert('La vista declara el listado de máquinas de zona', viewSource.includes('data-testid="restocker-machines"') && viewSource.includes('data-testid="restocker-machine-card"'));
assert('La tarjeta muestra resumen de agotados y bajo umbral', viewSource.includes('machine.stockout_slots_count') && viewSource.includes('machine.low_stock_slots_count'));
assert(
  'La tarjeta publica el estado sanitario y traduce sus valores',
  viewSource.includes('data-testid="restocker-machine-sanitary-status"')
    && viewSource.includes('machine.sanitary_status')
    && routeVm.sanitaryStatusLabel('OK') === 'Operativa y vigente'
    && routeVm.sanitaryStatusLabel('ATTENTION_REQUIRED') === 'Requiere atención'
    && routeVm.sanitaryStatusLabel('QUARANTINE') === 'Cuarentena sanitaria'
    && routeVm.sanitaryStatusLabel(null) === 'Sin estado sanitario'
);
assert(
  'La insignia sanitaria usa exclusivamente tokens semánticos',
  routeVm.sanitaryStatusStyle('OK').backgroundColor === 'var(--color-success-bg)'
    && routeVm.sanitaryStatusStyle('ATTENTION_REQUIRED').color === 'var(--color-warning-text)'
    && routeVm.sanitaryStatusStyle('EXPIRED').backgroundColor === 'var(--color-error-bg)'
    && routeVm.sanitaryStatusStyle('QUARANTINE').color === 'var(--color-error-text)'
    && routeVm.sanitaryStatusStyle('SEASONAL_PAUSE').backgroundColor === 'var(--color-surface-1)'
);
assert('La tarjeta abre el planograma desde ••• Más con su acción', viewSource.includes('data-testid="btn-open-planogram"') && viewSource.includes('@click="openPlanogram(moreSheetContext.machine)"'));
assert('El modal de planograma y sus carriles existen', viewSource.includes('data-testid="modal-restocker-planogram"') && viewSource.includes('data-testid="restocker-planogram-slot"'));
assert('El modal se declara de solo lectura', planogramModalSource.includes('Solo lectura') && !/savePlanogram|deactivatePlanogram|applyPlanogram|clonePlanogram/.test(planogramModalSource));
assert('La vista no declara campos económicos internos', !viewSource.includes('unit_cost_eur') && !viewSource.includes('unit_margin_eur') && !viewSource.includes('margin_eur'));
assert('La vista usa el endpoint segregado del reponedor', viewSource.includes('api.restocker.getMachinePlanogram'));

// ─────────────────────────────────────────────────────────────────────────────
// 9. Recepción 1-Tap, liquidación, stock FEFO y comprobante C4 (T-PLD-12)
// ─────────────────────────────────────────────────────────────────────────────
const dispatchedLoadingDetail = {
  order: {
    id: 501,
    order_code: 'PLO-2026-0501',
    status: 'DISPATCHED',
    status_label: 'Despachada',
    demand_mode_label: 'Solo alertas',
    safety_buffer_pct: 10,
    cold_chamber_exit_temp_celsius: 3.5,
    restocker_name: 'Lucía Gómez',
    reconciled_at: null,
    reconciliation_notes: null
  },
  items: [
    {
      product_id: 1,
      product_sku: 'SAND-MIXTO-01',
      product_name: 'Sándwich mixto',
      requires_cold_chain: true,
      reason_label: 'Rotura de stock',
      requested_qty: 5,
      dispatched_qty: 5,
      batch_code: 'LOTE-SW-01',
      expiration_date: '2026-11-16',
      is_active: true
    },
    {
      product_id: 2,
      product_sku: 'AGUA-50-01',
      product_name: 'Agua mineral 50 cl',
      requires_cold_chain: false,
      reason_label: 'Bajo umbral',
      requested_qty: 3,
      dispatched_qty: 3,
      batch_code: 'SIN-LOTE',
      expiration_date: null,
      is_active: true
    },
    {
      product_id: 99,
      product_sku: 'RETIRADO-01',
      product_name: 'Línea retirada',
      requires_cold_chain: false,
      reason_label: 'Manual',
      requested_qty: 1,
      dispatched_qty: 0,
      batch_code: null,
      expiration_date: null,
      is_active: false
    }
  ]
};

const confirmedLoadingDetail = {
  order: {
    ...dispatchedLoadingDetail.order,
    status: 'CONFIRMED_BY_RESTOCKER',
    status_label: 'Recibida en Furgoneta',
    confirmed_at: '2026-11-13T08:10:00+00:00'
  },
  items: [dispatchedLoadingDetail.items[0]]
};
confirmedLoadingDetail.items[0] = {
  ...confirmedLoadingDetail.items[0],
  suggested_restocked_in_machines_qty: 2,
  suggested_withdrawn_spoilage_qty: 1
};

const reconciledLoadingDetail = {
  order: {
    ...confirmedLoadingDetail.order,
    status: 'RECONCILED_AT_CLOSE',
    status_label: 'Liquidada al Cierre',
    reconciled_at: '2026-11-13T18:20:00+00:00',
    reconciliation_notes: 'Diferencia detectada en el recuento físico del cierre.'
  },
  items: [
    {
      ...confirmedLoadingDetail.items[0],
      van_stock_before_reconcile: 5,
      restocked_in_machines_qty: 3,
      withdrawn_spoilage_qty: 1,
      expected_return_qty: 1,
      counted_return_qty: 0,
      discrepancy_qty: -1,
      has_reconcile_data: true,
      has_discrepancy: true
    }
  ]
};

const vanStockPayload = {
  data: {
    kpis: {
      total_lots: 2,
      total_units: 7,
      usable_units: 5,
      expired_lots: 1,
      expiring_soon_lots: 1,
      affected_restockers_count: 1
    },
    has_expired_lots: true,
    stocks: [
      {
        id: 91,
        restocker_id: 12,
        product_id: 1,
        product_sku: 'SAND-MIXTO-01',
        product_name: 'Sándwich mixto',
        product_category: 'PERISHABLE_FOOD',
        product_unit_type: 'UNIT',
        requires_cold_chain: true,
        batch_code: 'LOTE-SW-01',
        expiration_date: '2026-11-16',
        quantity_available: 5,
        usable_quantity: 5,
        expiry_status: 'EXPIRING_SOON',
        expiry_status_label: 'Caducidad próxima ≤ 48 h',
        expiry_status_icon: '🟡',
        is_expired: false
      },
      {
        id: 92,
        restocker_id: 12,
        product_id: 3,
        product_sku: 'YOGUR-01',
        product_name: 'Yogur natural',
        product_category: 'PERISHABLE_FOOD',
        product_unit_type: 'UNIT',
        requires_cold_chain: true,
        batch_code: 'LOTE-VIEJO',
        expiration_date: '2026-11-10',
        quantity_available: 2,
        usable_quantity: 0,
        expiry_status: 'EXPIRED',
        expiry_status_label: 'Caducado',
        expiry_status_icon: '🔴',
        is_expired: true
      }
    ]
  }
};

const originalBootstrapGet = api.get;
api.get = async (url) => {
  if (url !== '/restocker/my-route') throw new Error('URL inesperada: ' + url);
  return {
    data: {
      ...bootstrapPayload.data,
      active_loading_order: dispatchedLoadingDetail,
      last_reconciled_order: reconciledLoadingDetail,
      van_product_stocks: vanStockPayload.data.stocks,
      van_stock_kpis: vanStockPayload.data.kpis,
      has_expired_van_lots: true
    }
  };
};
const loadingVm = buildVm();
await loadingVm.loadMyRoute();
api.get = originalBootstrapGet;

assert('El bootstrap móvil publica la orden de carga activa', loadingVm.activeLoadingOrderData.id === 501 && loadingVm.activeLoadingOrderStatus === 'DISPATCHED');
assert('El bootstrap móvil publica el stock FEFO y sus KPIs', loadingVm.vanProductStocks.length === 2 && loadingVm.vanStockKpis.total_lots === 2);
assert('El bootstrap móvil publica la última orden liquidada (C4)', loadingVm.lastReconciledOrderData.order_code === 'PLO-2026-0501' && loadingVm.lastReconciledOrderItems.length === 1);
assert('El bootstrap móvil alerta de lotes caducados', loadingVm.hasExpiredVanLots === true);
assert('activeLoadingOrderVisibleItems() omite las líneas retiradas', loadingVm.activeLoadingOrderVisibleItems.length === 2);
assert('vanStockLots() ordena FEFO con el lote caducado primero', loadingVm.vanStockLots[0].batch_code === 'LOTE-VIEJO' && loadingVm.vanStockLots[1].batch_code === 'LOTE-SW-01');
assert(
  'El semáforo FEFO usa tokens y etiquetas canónicas',
  loadingVm.expiryStatusLabel('EXPIRED') === 'Lote caducado'
    && loadingVm.expiryStatusLabel('EXPIRING_SOON') === 'Caducidad próxima ≤ 48 h'
    && loadingVm.expiryStatusStyle('EXPIRED').backgroundColor === 'var(--color-error-bg)'
);

const loadingConfirmCalls = [];
const originalConfirmLoadingOrder = api.restocker.confirmLoadingOrder;
const originalRestockerVanStocks = api.restocker.getVanStocks;
api.restocker.confirmLoadingOrder = async (orderId) => {
  loadingConfirmCalls.push({ method: 'confirmLoadingOrder', orderId });
  return { data: confirmedLoadingDetail };
};
api.restocker.getVanStocks = async () => {
  loadingConfirmCalls.push({ method: 'getVanStocks' });
  return vanStockPayload;
};

await loadingVm.confirmActiveLoadingOrder();
assert('La recepción 1-Tap confirma la orden propia', loadingConfirmCalls.some((call) => call.method === 'confirmLoadingOrder' && call.orderId === 501));
assert('Tras confirmar, la orden pasa a recibida en furgoneta', loadingVm.activeLoadingOrderStatus === 'CONFIRMED_BY_RESTOCKER' && loadingVm.loadingActionMessage.includes('Recepción confirmada'));
assert('La confirmación refresca el stock por lote', loadingConfirmCalls.some((call) => call.method === 'getVanStocks') && loadingVm.vanProductStocks.length === 2);

loadingVm.activeLoadingOrder = confirmedLoadingDetail;
await loadingVm.openReconcileLoadingModal();
assert('Abrir la liquidación carga el saldo real por lote', loadingVm.showReconcileLoadingModal === true && loadingVm.reconcileLoadingForm.items.length === 1);
const reconciliationLine = loadingVm.reconcileLoadingForm.items[0];
assert('El saldo del lote coincide con el stock de la furgoneta', reconciliationLine.van_stock_before_reconcile === 5);
assert(
  'La liquidación C4 precarga abastecidas y mermas desde las visitas, sin costes',
  reconciliationLine.restocked_in_machines_qty === 2
    && reconciliationLine.withdrawn_spoilage_qty === 1
    && reconciliationLine.counted_return_qty === 2
    && !('unit_cost_eur' in reconciliationLine)
);
reconciliationLine.restocked_in_machines_qty = 3;
reconciliationLine.withdrawn_spoilage_qty = 1;
reconciliationLine.counted_return_qty = 0;
assert('El cálculo en vivo marca el descuadre −1', loadingVm.reconcileLoadingExpected(reconciliationLine) === 1 && loadingVm.reconcileLoadingDiscrepancy(reconciliationLine) === -1);
assert('Un descuadre sin justificación no se liquida', loadingVm.validateLoadingReconciliation() === false && loadingVm.reconcileLoadingError.includes('20'));
loadingVm.reconcileLoadingForm.notes = 'Diferencia detectada en el recuento físico del cierre.';
assert('Una justificación de 20+ caracteres desbloquea el cuadre', loadingVm.validateLoadingReconciliation() === true);

const reconcileLoadingCalls = [];
const originalReconcileLoadingOrder = api.restocker.reconcileLoadingOrder;
api.restocker.reconcileLoadingOrder = async (orderId, payload) => {
  reconcileLoadingCalls.push({ orderId, payload });
  return { data: reconciledLoadingDetail };
};
await loadingVm.submitLoadingReconciliation();
assert('La liquidación envía el cuadre y la justificación', reconcileLoadingCalls.length === 1 && reconcileLoadingCalls[0].orderId === 501 && reconcileLoadingCalls[0].payload.items[0].counted_return_qty === 0 && reconcileLoadingCalls[0].payload.reconciliation_notes.length >= 20);
assert('Tras liquidar, la orden activa desaparece y queda el comprobante C4', loadingVm.activeLoadingOrder === null && loadingVm.lastReconciledOrderData.status === 'RECONCILED_AT_CLOSE');
assert('La liquidación refresca el stock de la furgoneta', loadingVm.loadingActionMessage.includes('Cierre liquidado') && loadingVm.vanProductStocks.length === 2);
assert('QA-15: isReconcileDirty vuelve a false tras liquidar el cierre', loadingVm.isReconcileDirty === false);

api.restocker.confirmLoadingOrder = originalConfirmLoadingOrder;
api.restocker.getVanStocks = originalRestockerVanStocks;
api.restocker.reconcileLoadingOrder = originalReconcileLoadingOrder;

assert('El API móvil expone stock, confirmación y liquidación', typeof api.restocker.getVanStocks === 'function' && typeof api.restocker.confirmLoadingOrder === 'function' && typeof api.restocker.reconcileLoadingOrder === 'function');
assert('Los endpoints móviles son los del contrato', apiSource.includes('/restocker/van-stocks') && apiSource.includes('/restocker/product-loading-orders/${encodeURIComponent(orderId)}/confirm') && apiSource.includes('/restocker/product-loading-orders/${encodeURIComponent(orderId)}/reconcile'));
assert('La vista publica el banner, la tarjeta de liquidación y el stock FEFO', viewSource.includes('data-testid="restocker-loading-confirm-banner"') && viewSource.includes('data-testid="restocker-loading-reconcile-card"') && viewSource.includes('data-testid="restocker-van-stock"'));
assert('El botón de recepción usa el copy canónico 1-Tap', viewSource.includes('Confirmar Recepción en Furgoneta (1 Toque)'));
assert('El botón de liquidación usa el copy canónico de cierre', viewSource.includes('Liquidar Cierre de Furgoneta'));
assert('El comprobante C4 es de solo lectura', viewSource.includes('data-testid="restocker-last-reconciled-order"') && viewSource.includes('Solo lectura'));
assert('La vista declara las tres entradas del cuadre por línea', viewSource.includes('data-testid="reconcile-restocked"') && viewSource.includes('data-testid="reconcile-spoilage"') && viewSource.includes('data-testid="reconcile-counted"'));
assert('La vista móvil no declara campos económicos internos', !viewSource.includes('unit_cost_eur') && !viewSource.includes('unit_margin_eur'));

// ─────────────────────────────────────────────────────────────────────────────
// 10. Visita in situ, FEFO, evidencia y cola offline (T-RVF-12, D4, C3, Art. II)
// ─────────────────────────────────────────────────────────────────────────────
const queueSource = readFileSync(
  new URL('../../public/assets/js/utils/RestockVisitOfflineQueue.js', import.meta.url),
  'utf8'
);
const visitModalSource = viewSource.slice(
  viewSource.indexOf('data-testid="modal-restock-visit"'),
  viewSource.indexOf('data-testid="modal-reconcile-loading"')
);
const originalVisitPlanogram = api.restocker.getMachinePlanogram;
const originalCreateRestockVisit = api.restocker.createRestockVisit;
const originalUploadVisitPhoto = api.restocker.uploadVisitPhoto;
const originalDumpVisitConflict = api.restocker.dumpVisitConflict;
const originalGetVisits = api.restocker.getVisits;

const visitPlanogramPayload = {
  data: {
    machine: {
      id: 7,
      code: 'VEND-0701',
      model: 'Jofemar Vision',
      machine_type: 'COMBO',
      location_name: 'Hospital del Mar',
      zone_name: 'Barcelona Litoral y Norte',
      sanitary_status: 'OK'
    },
    summary: { active_slots_count: 3, stockout_slots_count: 1, low_stock_slots_count: 1, ok_slots_count: 1, total_capacity: 27, total_estimated_qty: 6, fill_rate_percent: 22.22 },
    slots: [
      {
        id: 201,
        slot_code: '21',
        product_id: 1,
        product_sku: 'SAND-MIXTO-01',
        product_name: 'Sándwich mixto',
        product_category: 'PERISHABLE_FOOD',
        product_unit_type: 'UNIT',
        max_capacity: 10,
        current_estimated_qty: 2,
        min_threshold: 2,
        is_active: true,
        slot_expiry_status: 'EXPIRED',
        current_batch_code: 'LOTE-VIEJO',
        current_expiration_date: '2026-11-10',
        fefo_withdrawal_required: true,
        available_van_batches: [
          { product_id: 1, batch_code: 'LOTE-NEW1', expiration_date: '2026-11-20', quantity_available: 8 }
        ],
        fefo_recommended_batch_code: 'LOTE-NEW1'
      },
      {
        id: 202,
        slot_code: '22',
        product_id: 2,
        product_sku: 'YOGUR-01',
        product_name: 'Yogur natural',
        product_category: 'PERISHABLE_FOOD',
        product_unit_type: 'UNIT',
        max_capacity: 12,
        current_estimated_qty: 4,
        min_threshold: 3,
        is_active: true,
        slot_expiry_status: 'EXPIRING_SOON',
        current_batch_code: 'LOTE-OLD2',
        current_expiration_date: '2026-11-15',
        fefo_withdrawal_required: true,
        available_van_batches: [
          { product_id: 2, batch_code: 'LOTE-NEW2', expiration_date: '2026-11-22', quantity_available: 6 }
        ],
        fefo_recommended_batch_code: 'LOTE-NEW2'
      },
      {
        id: 203,
        slot_code: '23',
        product_id: 3,
        product_sku: 'AGUA-50-01',
        product_name: 'Agua mineral 50 cl',
        product_category: 'COLD_DRINK',
        product_unit_type: 'UNIT',
        max_capacity: 5,
        current_estimated_qty: 0,
        min_threshold: 1,
        is_active: true,
        slot_expiry_status: 'OK',
        current_batch_code: null,
        current_expiration_date: null,
        fefo_withdrawal_required: false,
        available_van_batches: [
          { product_id: 3, batch_code: 'LOTE-AGUA', expiration_date: '2027-01-10', quantity_available: 3 }
        ],
        fefo_recommended_batch_code: 'LOTE-AGUA'
      }
    ]
  }
};

const visitMachine = {
  id: 7,
  code: 'VEND-0701',
  model: 'Jofemar Vision',
  machine_type: 'COMBO',
  location_name: 'Hospital del Mar',
  zone_name: 'Barcelona Litoral y Norte',
  sanitary_status: 'OK',
  can_restock: true,
  active_slots_count: 3,
  stockout_slots_count: 1,
  low_stock_slots_count: 1,
  ok_slots_count: 1,
  total_capacity: 27,
  total_estimated_qty: 6,
  fill_rate_percent: 22.22,
  expired_slots_count: 1,
  expiring_soon_slots_count: 1
};
const blockedVisitMachine = {
  id: 8,
  code: 'VEND-0801',
  model: 'Necta Korinto',
  machine_type: 'COLD_DRINKS',
  location_name: 'Torre Glòries',
  sanitary_status: 'QUARANTINE',
  can_restock: false,
  expired_slots_count: 0,
  expiring_soon_slots_count: 0
};
const visitStocks = [
  { product_id: 1, batch_code: 'LOTE-NEW1', quantity_available: 8, usable_quantity: 8 },
  { product_id: 2, batch_code: 'LOTE-NEW2', quantity_available: 6, usable_quantity: 6 },
  { product_id: 3, batch_code: 'LOTE-AGUA', quantity_available: 3, usable_quantity: 3 }
];

let loadedVisitMachineId = null;
api.restocker.getMachinePlanogram = async (machineId) => {
  loadedVisitMachineId = machineId;
  return visitPlanogramPayload;
};
const visitVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  machines: JSON.parse(JSON.stringify([visitMachine, blockedVisitMachine])),
  vanProductStocks: JSON.parse(JSON.stringify(visitStocks)),
  visitQueue: new RestockVisitOfflineQueue({ indexedDB: createFakeIndexedDb() })
});

assert('machineCanRestock() permite una máquina operativa', visitVm.machineCanRestock(visitVm.machines[0]) === true);
assert(
  'machineCanRestock() bloquea cuarentena y fuera de servicio',
  visitVm.machineCanRestock({ ...visitMachine, sanitary_status: 'QUARANTINE', can_restock: true }) === false
    && visitVm.machineCanRestock({ ...visitMachine, is_blocked_no_access: true }) === false
);
assert(
  'machineRestockBlockReason() explica el bloqueo sanitario',
  visitVm.machineRestockBlockReason(visitVm.machines[1]).includes('cuarentena')
    && visitVm.machineRestockBlockReason({ ...visitMachine, is_blocked_no_access: true }).includes('fuera de servicio')
);
assert('machineStockStatus() resume el estado de la tarjeta', visitVm.machineStockStatus(visitVm.machines[0]) === 'STOCKOUT' && visitVm.machineStockStatus({ stockout_slots_count: 0, low_stock_slots_count: 0 }) === 'OK');
assert('La vista pinta las insignias FEFO de la tarjeta', viewSource.includes('data-testid="restocker-machine-expired-slots"') && viewSource.includes('data-testid="restocker-machine-expiring-slots"'));
assert('El botón de visita se deshabilita con aviso explícito', viewSource.includes('data-testid="btn-start-visit"') && viewSource.includes(':disabled="!machineCanRestock(machine)"') && viewSource.includes('data-testid="restocker-machine-block-reason"'));

await visitVm.openVisitAssistant(visitVm.machines[0]);
assert('La visita carga el planograma de la máquina elegida', loadedVisitMachineId === 7 && visitVm.showVisitModal === true && visitVm.visitPlanogram.slots.length === 3);
assert(
  'El asistente de visita ofrece el escalado al SAT con la máquina y su aviso L1',
  visitModalSource.includes('data-testid="btn-escalate-from-visit"')
    && visitModalSource.includes('@click="openEscalate(visitMachine, visitMachine?.active_l1_incident || null)"')
    && visitModalSource.includes('Escalar Avería al SAT')
);
const visitEscalationIncident = { id: 501, machine_id: 7, status: 'ASSIGNED' };
const visitEscalationMachine = { ...visitVm.visitMachine, active_l1_incident: visitEscalationIncident };
visitVm.openEscalate(visitEscalationMachine, visitEscalationMachine.active_l1_incident);
assert(
  'El escalado desde la visita abre el modal con la máquina y la incidencia abiertas',
  visitVm.showEscalateModal === true
    && visitVm.showVisitModal === true
    && visitVm.escalateMachine === visitEscalationMachine
    && visitVm.escalateIncident === visitEscalationIncident
);
visitVm.showEscalateModal = false;
assert('La visita inicializa un ítem por carril y un client_mutation_id', visitVm.visitForm.items.length === 3 && visitVm.visitForm.client_mutation_id.length > 8 && visitVm.visitForm.started_at.length > 10);
assert('La visita preselecciona el lote FEFO recomendado', visitVm.visitForm.items[0].loaded_batch_code === 'LOTE-NEW1' && visitVm.visitForm.items[1].loaded_batch_code === 'LOTE-NEW2');
assert('El checklist inicial adapta los cinco bloques al tipo de máquina', visitVm.visitHygieneItems.length === 5 && visitVm.visitHygieneMissing.length === 4 && visitVm.visitForm.hygiene_checklist.cabin_spills_checked === null);

visitVm.visitForm.cabin_temp_celsius = 4.1;
assert('El techo térmico de COMBO es 4 °C', visitVm.visitThermalCeiling === 4);
assert('Superar el techo activa ABORTED_THERMAL_BREACH', visitVm.visitThermalBreach === true && visitVm.visitMode === 'ABORTED_THERMAL_BREACH' && visitVm.visitInputsLocked === true);
visitVm.visitForm.cabin_temp_celsius = 4;
assert('El umbral exacto de 4 °C no aborta la visita', visitVm.visitThermalBreach === false && visitVm.visitMode === 'COMPLETED');
visitVm.visitMachine.machine_type = 'COLD_DRINKS';
visitVm.visitForm.cabin_temp_celsius = 8.1;
assert('El techo térmico de frío es 8 °C', visitVm.visitThermalCeiling === 8 && visitVm.visitThermalBreach === true);
visitVm.visitForm.cabin_temp_celsius = 8;
assert('El umbral exacto de 8 °C no aborta la visita', visitVm.visitThermalBreach === false);
visitVm.visitMachine.machine_type = 'HOT_DRINKS';
visitVm.visitForm.cabin_temp_celsius = 45;
assert('Las máquinas sin techo térmico no abortan por temperatura', visitVm.visitThermalCeiling === null && visitVm.visitThermalBreach === false);
visitVm.visitMachine.machine_type = 'COMBO';
visitVm.visitForm.cabin_temp_celsius = 3.5;

const expiredVisitItem = visitVm.visitForm.items[0];
assert('Un carril caducado exige retirada FEFO antes de cargar', visitVm.visitItemMustWithdrawBeforeLoading(expiredVisitItem) === true && visitVm.visitItemMaxAddable(expiredVisitItem) === 0);
visitVm.fillVisitItem(expiredVisitItem);
assert('No se puede llenar un carril FEFO sin retirar el remanente', expiredVisitItem.qty_added === 0 && visitVm.visitError.includes('FEFO'));
visitVm.withdrawVisitRemainder(expiredVisitItem);
assert('La retirada FEFO descuenta todo el remanente caducado', expiredVisitItem.qty_withdrawn_expired === 2 && visitVm.visitItemMustWithdrawBeforeLoading(expiredVisitItem) === false);
visitVm.fillVisitItem(expiredVisitItem);
assert('Llenar al máximo respeta hueco y stock de furgoneta', expiredVisitItem.qty_added === 8 && visitVm.visitItemQtyAfter(expiredVisitItem) === 8);

const expiringVisitItem = visitVm.visitForm.items[1];
visitVm.fillVisitItem(expiringVisitItem);
assert('Un carril próximo a caducar también exige retirada previa', expiringVisitItem.qty_added === 0 && visitVm.visitItemMustWithdrawBeforeLoading(expiringVisitItem) === true);
visitVm.withdrawVisitRemainder(expiringVisitItem);
visitVm.fillVisitItem(expiringVisitItem);
assert('El carril próximo a caducar se llena tras la retirada FEFO', expiringVisitItem.qty_withdrawn_expired === 4 && expiringVisitItem.qty_added === 6);
const healthyVisitItem = visitVm.visitForm.items[2];
visitVm.fillVisitItem(healthyVisitItem);
assert('El carril sano se llena con el stock FEFO disponible', healthyVisitItem.qty_added === 3 && visitVm.visitTotalAdded === 17 && visitVm.visitTotalWithdrawn === 6);

visitVm.markHygieneComplete();
assert('Marcar el checklist cubre las cuatro comprobaciones de COMBO', visitVm.visitHygieneMissing.length === 0);
const visitPayload = visitVm.buildVisitPayload();
assert('El payload de visita envía movimientos, lote y checklist sin costes', visitPayload.items.length === 3 && visitPayload.items[0].loaded_batch_code === 'LOTE-NEW1' && visitPayload.hygiene_checklist.coffee_grounds_emptied === true && !('unit_cost_eur' in visitPayload) && !('cost' in visitPayload));

visitVm.visitMachine.machine_type = 'COLD_DRINKS';
visitVm.markHygieneComplete();
assert('El checklist de frío queda en dos comprobaciones y anula las de café', visitVm.visitHygieneItems.filter((entry) => entry.required).length === 2 && visitVm.visitForm.hygiene_checklist.coffee_grounds_emptied === null && visitVm.visitForm.hygiene_checklist.cabin_spills_checked === true);
visitVm.visitMachine.machine_type = 'COMBO';
visitVm.markHygieneComplete();

visitVm.handleVisitPhoto({ target: { files: [{ name: 'grande.jpg', size: 5 * 1024 * 1024 + 1, type: 'image/jpeg' }], value: 'x' } });
assert('La evidencia rechaza fotografías de más de 5 MB', visitVm.visitPhotoFile === null && visitVm.visitError.includes('5 MB'));
visitVm.handleVisitPhoto({ target: { files: [{ name: 'evidencia.pdf', size: 1000, type: 'application/pdf' }], value: 'x' } });
assert('La evidencia rechaza formatos que no son imagen', visitVm.visitPhotoFile === null && visitVm.visitError.includes('JPG'));
const evidenceFile = { name: 'evidencia.jpg', size: 1024, type: 'image/jpeg' };
visitVm.handleVisitPhoto({ target: { files: [evidenceFile], value: '' } });
assert('La evidencia válida queda adjunta a la visita', visitVm.visitPhotoFile === evidenceFile && visitVm.visitPhotoName === 'evidencia.jpg' && visitVm.visitPhotoReady === true);
assert('Una visita con retiradas exige foto y notas de 20 caracteres', visitVm.validateVisit() === false && visitVm.visitError.includes('justificación'));
visitVm.visitForm.internal_notes = 'Retirada FEFO justificada por caducidad y control sanitario.';
assert('La visita completa supera la validación', visitVm.validateVisit() === true);
assert('La validación no confunde el techo térmico exacto con un aborto', visitVm.visitMode === 'COMPLETED');

visitVm.visitForm.cabin_temp_celsius = 4.1;
assert('El aborto térmico bloquea los movimientos ya declarados', visitVm.validateVisit() === false && visitVm.visitError.includes('no puede cargar'));
for (const item of visitVm.visitForm.items) {
  item.qty_withdrawn_expired = 0;
  item.qty_withdrawn_damaged = 0;
  item.qty_added = 0;
}
assert('El aborto térmico exige precinto de seguridad', visitVm.validateVisit() === false && visitVm.visitError.includes('precinto'));
visitVm.visitForm.precautionary_seal_applied = true;
assert('El aborto con precinto, foto y notas es válido', visitVm.validateVisit() === true);
const abortPayload = visitVm.buildVisitPayload();
assert('El aborto térmico envía estado y cero movimientos', abortPayload.status === 'ABORTED_THERMAL_BREACH' && abortPayload.items.length === 0);

const onlineGet = api.get;
const onlineCreate = api.restocker.createRestockVisit;
const onlineUpload = api.restocker.uploadVisitPhoto;
const uploadCalls = [];
const onlineCreateCalls = [];
api.get = async (url) => {
  if (url === '/restocker/my-route') return bootstrapPayload;
  throw new Error('URL inesperada: ' + url);
};
api.restocker.uploadVisitPhoto = async (photo, name) => {
  uploadCalls.push({ photo, name });
  return { photo_evidence_url: '/uploads/visits/evidencia.jpg' };
};
api.restocker.createRestockVisit = async (machineId, payload) => {
  onlineCreateCalls.push({ machineId, payload });
  return { id: 88, visit_code: 'MRV-2026-0088', status: 'COMPLETED', machine_code: 'VEND-0701' };
};
const onlineVisitVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  machines: JSON.parse(JSON.stringify([visitMachine])),
  vanProductStocks: JSON.parse(JSON.stringify(visitStocks)),
  visitQueue: new RestockVisitOfflineQueue({ indexedDB: createFakeIndexedDb() })
});
await onlineVisitVm.openVisitAssistant(onlineVisitVm.machines[0]);
onlineVisitVm.visitForm.cabin_temp_celsius = 3.5;
onlineVisitVm.markHygieneComplete();
onlineVisitVm.withdrawVisitRemainder(onlineVisitVm.visitForm.items[0]);
onlineVisitVm.visitForm.internal_notes = 'Evidencia de retirada FEFO para el cierre.';
onlineVisitVm.visitPhotoFile = { name: 'evidencia.jpg', size: 1024, type: 'image/jpeg' };
onlineVisitVm.visitPhotoName = 'evidencia.jpg';
await onlineVisitVm.submitVisit();
assert('La visita online sube la foto antes del alta idempotente', uploadCalls.length === 1 && uploadCalls[0].name === 'evidencia.jpg' && onlineCreateCalls.length === 1 && onlineCreateCalls[0].machineId === 7);
assert('La visita online envía la URL de evidencia y cierra el asistente', onlineCreateCalls[0].payload.photo_evidence_url === '/uploads/visits/evidencia.jpg' && onlineVisitVm.showVisitModal === false && onlineVisitVm.loadingActionMessage.includes('Visita registrada'));
assert('QA-15: isVisitDirty vuelve a false tras registrar la visita', onlineVisitVm.isVisitDirty === false);
api.get = onlineGet;
api.restocker.createRestockVisit = onlineCreate;
api.restocker.uploadVisitPhoto = onlineUpload;

visitVm.visitForm.cabin_temp_celsius = 3.5;
const offlineVisitVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  machines: JSON.parse(JSON.stringify([visitMachine])),
  vanProductStocks: JSON.parse(JSON.stringify(visitStocks)),
  visitQueue: new RestockVisitOfflineQueue({ indexedDB: createFakeIndexedDb() })
});
await offlineVisitVm.openVisitAssistant(offlineVisitVm.machines[0]);
offlineVisitVm.visitForm.cabin_temp_celsius = 3.5;
offlineVisitVm.markHygieneComplete();
offlineVisitVm.withdrawVisitRemainder(offlineVisitVm.visitForm.items[0]);
offlineVisitVm.fillVisitItem(offlineVisitVm.visitForm.items[0]);
const offlinePayload = offlineVisitVm.buildVisitPayload();
await offlineVisitVm.queueOfflineVisit(offlinePayload, null);
assert('La visita se guarda en la cola offline y cierra el asistente', offlineVisitVm.showVisitModal === false && offlineVisitVm.pendingVisitMutations.length === 1);
assert('La cola offline aísla la visita por restocker_id', (await offlineVisitVm.visitQueue.list(12)).length === 1 && (await offlineVisitVm.visitQueue.list(13)).length === 0);
assert('La visita offline descuenta preventivamente el stock de furgoneta', offlineVisitVm.vanProductStocks.find((row) => row.batch_code === 'LOTE-NEW1').quantity_available === 0);
assert('La visita offline refleja el carril y el historial local', offlineVisitVm.machines[0].expired_slots_count === 0 && offlineVisitVm.recentVisits[0].is_offline_pending === true);

const queue = offlineVisitVm.visitQueue;
await queue.clear(12);
const queueRecord = (id, sequence) => ({
  client_mutation_id: id,
  restocker_id: 12,
  machine_id: 7,
  payload: { client_mutation_id: id, status: 'COMPLETED', items: [] },
  created_at: '2026-11-14T08:00:00+00:00',
  sequence_order: sequence
});
await queue.enqueue(queueRecord('visit-2', 2));
await queue.enqueue(queueRecord('visit-1', 1));
await queue.enqueue({ ...queueRecord('visit-other', 3), restocker_id: 13 });
assert('La cola FIFO ordena por secuencia y no mezcla reponedores', (await queue.list(12)).map((item) => item.client_mutation_id).join(',') === 'visit-1,visit-2' && (await queue.list(13)).length === 1);
await queue.markConflict('visit-1', 'OFFLINE_VISIT_CONFLICT');
assert('Marcar conflicto conserva la visita con su motivo', (await queue.list(12, ['CONFLICT']))[0].conflict_reason === 'OFFLINE_VISIT_CONFLICT');
await queue.remove('visit-2');
assert('Eliminar de la cola no toca otras visitas', (await queue.list(12)).length === 1);
await queue.clear(12);
assert('Vaciar la cola respeta el aislamiento del reponedor', (await queue.list(12)).length === 0 && (await queue.list(13)).length === 1);
const memoryQueue = new RestockVisitOfflineQueue({ indexedDB: null });
await memoryQueue.enqueue(queueRecord('memory-visit', 1));
assert('La cola degrada a memoria en Node sin IndexedDB', memoryQueue.isMemoryBacked() === true && (await memoryQueue.list(12)).length === 1);

const syncQueue = new RestockVisitOfflineQueue({ indexedDB: createFakeIndexedDb() });
await syncQueue.enqueue(queueRecord('sync-1', 1));
await syncQueue.enqueue(queueRecord('sync-2', 2));
const syncVm = buildVm({ restocker: bootstrapPayload.data.restocker, visitQueue: syncQueue });
const syncCalls = [];
api.restocker.createRestockVisit = async (machineId, payload) => {
  syncCalls.push({ machineId, payload });
  if (payload.client_mutation_id === 'sync-2') {
    const error = new Error('OFFLINE_VISIT_CONFLICT');
    error.status = 409;
    error.code = 'OFFLINE_VISIT_CONFLICT';
    throw error;
  }
  return { id: 77, visit_code: 'MRV-2026-0077', status: 'COMPLETED' };
};
const syncGet = api.get;
api.get = async (url) => {
  if (url === '/restocker/my-route') return bootstrapPayload;
  throw new Error('URL inesperada: ' + url);
};
await syncVm.syncPendingVisits();
assert('La sincronización FIFO respeta el orden de la cola', syncCalls.length === 2 && syncCalls[0].payload.client_mutation_id === 'sync-1' && syncCalls[1].payload.client_mutation_id === 'sync-2');
assert('Un 409 se conserva como conflicto y no se reintenta en bucle', (await syncQueue.list(12)).length === 1 && (await syncQueue.list(12, ['CONFLICT']))[0].client_mutation_id === 'sync-2');
assert('La sincronización informa de visitas y conflictos', syncVm.visitSyncMessage.includes('1 visita(s) sincronizada(s)') && syncVm.visitSyncMessage.includes('1 conflicto(s)'));

const dumpCalls = [];
api.restocker.dumpVisitConflict = async (payload) => {
  dumpCalls.push(payload);
  return { status: 'ARCHIVED' };
};
const conflictedVisit = (await syncQueue.list(12, ['CONFLICT']))[0];
await syncVm.archiveVisitConflict(conflictedVisit);
assert('Archivar el conflicto llama a auditoría con su mutación', dumpCalls.length === 1 && dumpCalls[0].machine_id === 7 && dumpCalls[0].client_mutation_id === 'sync-2');
assert('Archivar el conflicto vacía la cola local', (await syncQueue.list(12)).length === 0 && syncVm.visitSyncMessage.includes('auditoría'));

assert('El cliente API expone las cuatro operaciones de visita', typeof api.restocker.getVisits === 'function' && typeof api.restocker.createRestockVisit === 'function' && typeof api.restocker.uploadVisitPhoto === 'function' && typeof api.restocker.dumpVisitConflict === 'function');
assert('Los endpoints de visita son los del contrato móvil', apiSource.includes('/restocker/visits') && apiSource.includes('/restocker/machines/${encodeURIComponent(machineId)}/visits') && apiSource.includes('/restocker/visits/photo') && apiSource.includes('/restocker/visits/conflict-dump'));
assert('La vista declara el asistente, historial y cola offline', viewSource.includes('data-testid="modal-restock-visit"') && viewSource.includes('data-testid="restocker-recent-visits"') && viewSource.includes('data-testid="restocker-offline-visit-queue"'));
assert('La cola ofrece sincronización y archivado del conflicto', viewSource.includes('data-testid="btn-sync-visits"') && viewSource.includes('data-testid="btn-archive-visit-conflict"') && viewSource.includes('Archivar Conflicto Offline en Auditoría'));
assert('La vista pre-rellena la liquidación desde C4 sin costes', viewSource.includes('data-testid="restocker-c4-prefill"') && viewSource.includes('suggested_restocked_in_machines_qty') && viewSource.includes('suggested_withdrawn_spoilage_qty'));
assert('La cola offline usa IndexedDB, clave idempotente e índice por reponedor', queueSource.includes('indexedDB') && queueSource.includes('client_mutation_id') && queueSource.includes('by_restocker'));
assert('La vista exige foto de 5 MB y techo térmico explícito', viewSource.includes('5 * 1024 * 1024') && viewSource.includes('PERISHABLE_FOOD: 4') && viewSource.includes('COLD_DRINKS: 8'));
assert('El modal de visita no publica costes ni márgenes', !/unit_cost|unit_margin|margin_eur|coste interno/i.test(visitModalSource));
assert('El service worker precachea la cola offline de visitas', readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8').includes('/assets/js/utils/RestockVisitOfflineQueue.js'));

// ─────────────────────────────────────────────────────────────────────────────
// 11. Recaudación, cambio y conserjería (T-CCV-11, D1–D4, C1–C4, QA 2)
// ─────────────────────────────────────────────────────────────────────────────
const cashQueueSource = readFileSync(
  new URL('../../public/assets/js/utils/CashCollectionOfflineQueue.js', import.meta.url),
  'utf8'
);
const cashHistorySource = viewSource.slice(
  viewSource.indexOf('data-testid="restocker-cash-history"'),
  viewSource.indexOf('data-testid="modal-restocker-planogram"')
);
const cashModalSource = viewSource.slice(
  viewSource.indexOf('data-testid="modal-cash-collection"'),
  viewSource.indexOf('data-testid="cash-reception-receipt-modal"')
);
const cashReceiptSource = viewSource.slice(
  viewSource.indexOf('data-testid="cash-reception-receipt-modal"'),
  viewSource.indexOf('data-testid="modal-restock-visit"')
);

const originalCreateCashCollection = api.restocker.createCashCollection;
const originalCashReceipt = api.restocker.getCashCollectionReceptionReceipt;
const originalDumpCashConflict = api.restocker.dumpCashCollectionConflict;
const originalCashGet = api.get;

const cashRefund = {
  id: 501,
  machine_id: 7,
  machine_code: 'VEND-0701',
  claimed_amount: 4.5,
  created_at: '2026-11-14T08:00:00+00:00'
};
const cashCollectionRow = {
  id: 901,
  collection_code: 'MCC-2026-0901',
  restock_visit_id: null,
  machine_id: 7,
  machine_code: 'VEND-0701',
  bag_seal_code: 'BAG-CCV11-0001',
  sales_counter_reading: 120,
  change_tubes_loaded_eur: 10,
  is_counter_reset: false,
  counter_reset_notes: null,
  reception_cash_delivered_eur: 2.5,
  receptionist_name: 'Conserje Recepción',
  linked_refund_request_id: null,
  has_reception_receipt: true,
  status: 'SEALED_IN_ROUTE',
  status_label: 'Precintada en ruta',
  collected_at: '2026-11-14T09:00:00+00:00',
  created_at: '2026-11-14T09:00:00+00:00',
  previous_sales_counter_reading: 80,
  expected_cashbox_eur: 40,
  vault_counted_eur: 40,
  discrepancy_eur: 0,
  discrepancy_justification: 'Dato privado que jamás debe llegar al reponedor.'
};
const cashBootstrap = JSON.parse(JSON.stringify(bootstrapPayload));
cashBootstrap.data.machines[0].has_physical_reception = true;
cashBootstrap.data.machines[0].has_prior_cash_collection = false;
cashBootstrap.data.machines[0].pending_reception_refunds = [cashRefund];
cashBootstrap.data.machines[0].pending_reception_refunds_count = 1;
cashBootstrap.data.pending_reception_refunds = [cashRefund];
cashBootstrap.data.recent_cash_collections = [cashCollectionRow];
cashBootstrap.data.cash_route_summary = {
  total_collections_count: 1,
  total_change_tubes_loaded_eur: 10,
  total_reception_cash_delivered_eur: 2.5,
  pending_vault_bags_count: 1,
  last_collected_at: '2026-11-14T09:00:00+00:00'
};

api.get = async (url) => {
  if (url === '/restocker/my-route') return cashBootstrap;
  throw new Error('URL inesperada: ' + url);
};
const cashRouteVm = buildVm({
  visitQueue: new RestockVisitOfflineQueue({ indexedDB: createFakeIndexedDb() }),
  cashQueue: new CashCollectionOfflineQueue({ indexedDB: createFakeIndexedDb() })
});
await cashRouteVm.loadMyRoute();

assert(
  'El bootstrap móvil publica resumen, historial y reintegros de conserjería',
  cashRouteVm.cashRouteSummary.total_collections_count === 1
    && cashRouteVm.recentCashCollections.length === 1
    && cashRouteVm.pendingReceptionRefunds.length === 1
    && cashRouteVm.machinePendingRefundsCount(cashRouteVm.machines[0]) === 1
    && cashRouteVm.machinePendingRefundsCount(cashRouteVm.machines[1]) === 0
);
assert(
  'El historial descarta las cinco claves privadas del Arqueo Ciego',
  cashRouteVm.recentCashCollections.length === 1
    && !('previous_sales_counter_reading' in cashRouteVm.recentCashCollections[0])
    && !('expected_cashbox_eur' in cashRouteVm.recentCashCollections[0])
    && !('vault_counted_eur' in cashRouteVm.recentCashCollections[0])
    && !('discrepancy_eur' in cashRouteVm.recentCashCollections[0])
    && !('discrepancy_justification' in cashRouteVm.recentCashCollections[0])
);
assert(
  'La tarjeta de máquina anuncia la recaudación rápida y sus reintegros',
  viewSource.includes('data-testid="btn-quick-cash-collection"')
    && viewSource.includes('data-testid="restocker-machine-pending-refunds"')
    && viewSource.includes(':data-pending-refunds-count="machinePendingRefundsCount(machine)"')
);

cashRouteVm.openCashCollection(cashRouteVm.machines[0]);
assert(
  'El modal rápido abre una captura independiente con mutación propia',
  cashRouteVm.showCashModal === true
    && cashRouteVm.cashContext === 'INDEPENDENT'
    && cashRouteVm.cashForm.client_mutation_id.length > 8
    && cashRouteVm.cashForm.collected_at.length > 10
);

cashRouteVm.cashForm.bag_seal_code = 'BAG';
let cashValidation = cashRouteVm.validateCashForm(cashRouteVm.cashForm, cashRouteVm.cashModalMachine);
assert(
  'El precinto exige patrón, longitud y al menos tres dígitos (C1)',
  cashValidation.ok === false && cashValidation.error.includes('precinto')
);

cashRouteVm.cashForm.bag_seal_code = 'bag-ccv11-0002';
cashRouteVm.cashForm.sales_counter_reading = 120;
cashRouteVm.cashForm.change_tubes_loaded_eur = 10;
cashRouteVm.selectCashRefund(cashRefund);
assert(
  'Seleccionar un reintegro en un toque fija importe y expediente',
  cashRouteVm.cashForm.linked_refund_request_id === 501
    && cashRouteVm.cashForm.reception_cash_delivered_eur === 4.5
    && cashRouteVm.cashSelectedRefund?.claimed_amount === 4.5
);

cashRouteVm.cashForm.receptionist_name = '';
cashValidation = cashRouteVm.validateCashForm(cashRouteVm.cashForm, cashRouteVm.cashModalMachine);
assert(
  'La entrega en conserjería exige el nombre del conserje (D3)',
  cashValidation.ok === false && cashValidation.error.includes('conserje')
);

cashRouteVm.cashForm.receptionist_name = 'Conserje Recepción';
cashValidation = cashRouteVm.validateCashForm(cashRouteVm.cashForm, cashRouteVm.cashModalMachine);
assert(
  'La recaudación válida normaliza el precinto y respeta el Arqueo Ciego',
  cashValidation.ok === true
    && cashValidation.payload.bag_seal_code === 'BAG-CCV11-0002'
    && cashValidation.payload.linked_refund_request_id === 501
    && cashValidation.payload.reception_cash_delivered_eur === 4.5
    && !('expected_cashbox_eur' in cashValidation.payload)
    && !('previous_sales_counter_reading' in cashValidation.payload)
);

const overLimit = cashRouteVm.validateCashForm({
  ...cashRouteVm.cashForm,
  linked_refund_request_id: null,
  reception_cash_delivered_eur: 10.01
}, cashRouteVm.cashModalMachine);
assert(
  'La entrega en conserjería nunca supera 10,00 € (D3, QA 2)',
  overLimit.ok === false && overLimit.error.includes('10,00')
);
const shortReset = cashRouteVm.validateCashForm({
  ...cashRouteVm.cashForm,
  is_counter_reset: true,
  counter_reset_notes: 'corto'
}, cashRouteVm.cashModalMachine);
assert(
  'El reseteo exige nota real con tres bloques alfanuméricos (C3, Art. V.1)',
  shortReset.ok === false && shortReset.error.includes('20 caracteres')
);
const validReset = cashRouteVm.validateCashForm({
  ...cashRouteVm.cashForm,
  is_counter_reset: true,
  counter_reset_notes: 'Reseteo autorizado tras sustituir la placa del contador.'
}, cashRouteVm.cashModalMachine);
assert('Una nota de reseteo suficiente valida la captura', validReset.ok === true);

const cashCreateCalls = [];
const cashReceiptCalls = [];
api.restocker.createCashCollection = async (machineId, payload) => {
  cashCreateCalls.push({ machineId, payload });
  return {
    data: {
      ...cashCollectionRow,
      id: 902,
      collection_code: 'MCC-2026-0902',
      machine_id: 7,
      bag_seal_code: payload.bag_seal_code,
      change_tubes_loaded_eur: payload.change_tubes_loaded_eur,
      reception_cash_delivered_eur: payload.reception_cash_delivered_eur,
      receptionist_name: payload.receptionist_name,
      linked_refund_request_id: payload.linked_refund_request_id,
      has_reception_receipt: true
    }
  };
};
api.restocker.getCashCollectionReceptionReceipt = async (collectionId) => {
  cashReceiptCalls.push(collectionId);
  return {
    data: {
      collection_code: 'MCC-2026-0902',
      collected_at: '2026-11-14T10:00:00+00:00',
      location_code: 'HOSP-MAR',
      location_name: 'Hospital del Mar',
      machine_code: 'VEND-0701',
      restocker_name: 'Lucía Gómez',
      receptionist_name: 'Conserje Recepción',
      reception_cash_delivered_eur: 4.5,
      linked_refund_request_id: 501,
      bag_seal_code: 'BAG-CCV11-0002',
      pickup_pin: '1234',
      expected_cashbox_eur: 9999
    }
  };
};

await cashRouteVm.saveCashFromModal();
assert(
  'La captura online llama al endpoint independiente con la mutación',
  cashCreateCalls.length === 1
    && cashCreateCalls[0].machineId === 7
    && cashCreateCalls[0].payload.client_mutation_id === cashRouteVm.cashForm.client_mutation_id
    && cashCreateCalls[0].payload.linked_refund_request_id === 501
);
assert(
  'El alta exitosa retira el reintegro y abre el recibo de conserjería',
  cashRouteVm.showCashModal === false
    && cashRouteVm.machinePendingRefundsCount(cashRouteVm.machines[0]) === 0
    && cashReceiptCalls.length === 1
    && cashReceiptCalls[0] === 902
    && cashRouteVm.showCashReceiptModal === true
);
assert('QA-15: isCashDirty vuelve a false tras guardar la recaudación', cashRouteVm.isCashDirty === false);
assert(
  'El recibo proyecta exactamente nueve campos y descarta bolsa, PIN y arqueo',
  Object.keys(cashRouteVm.cashReceipt).length === 9
    && cashRouteVm.cashReceipt.reception_cash_delivered_eur === 4.5
    && !('bag_seal_code' in cashRouteVm.cashReceipt)
    && !('pickup_pin' in cashRouteVm.cashReceipt)
    && !('expected_cashbox_eur' in cashRouteVm.cashReceipt)
);
assert(
  'El historial y el resumen reflejan la recaudación recién precintada',
  cashRouteVm.recentCashCollections[0].id === 902
    && cashRouteVm.cashRouteSummary.total_collections_count === 2
    && cashRouteVm.cashRouteSummary.total_reception_cash_delivered_eur === 7
);
cashRouteVm.closeCashReceipt();

api.restocker.createCashCollection = async () => {
  const error = new Error('Sin cobertura');
  error.status = 0;
  error.code = 'NETWORK_ERROR';
  throw error;
};
cashRouteVm.openCashCollection(cashRouteVm.machines[0]);
cashRouteVm.cashForm.bag_seal_code = 'BAG-CCV11-0003';
cashRouteVm.cashForm.sales_counter_reading = 130;
cashRouteVm.cashForm.change_tubes_loaded_eur = 5;
await cashRouteVm.saveCashFromModal();
assert(
  'Sin red, la recaudación cae en la cola offline y cierra el modal',
  cashRouteVm.showCashModal === false
    && cashRouteVm.pendingCashMutations.length === 1
    && cashRouteVm.pendingCashMutations[0].status === 'PENDING'
);
assert(
  'La cola IndexedDB aísla la recaudación por restocker_id',
  (await cashRouteVm.cashQueue.list(12)).length === 1
    && (await cashRouteVm.cashQueue.list(13)).length === 0
);
assert(
  'La captura offline se refleja de inmediato en el historial local',
  cashRouteVm.recentCashCollections[0].status === 'PENDING_SYNC'
    && cashRouteVm.recentCashCollections[0].bag_seal_code === 'BAG-CCV11-0003'
);

const cashQueue = new CashCollectionOfflineQueue({ indexedDB: createFakeIndexedDb() });
const cashQueueRecord = (id, sequence) => ({
  client_mutation_id: id,
  restocker_id: 12,
  machine_id: 7,
  payload: {
    client_mutation_id: id,
    bag_seal_code: 'BAG-' + id.toUpperCase() + '-0001',
    sales_counter_reading: 140,
    change_tubes_loaded_eur: 0,
    reception_cash_delivered_eur: 0
  },
  created_at: '2026-11-14T11:00:00+00:00',
  sequence_order: sequence
});
await cashQueue.clear(12);
await cashQueue.enqueue(cashQueueRecord('cash-2', 2));
await cashQueue.enqueue(cashQueueRecord('cash-1', 1));
await cashQueue.enqueue({ ...cashQueueRecord('cash-other', 3), restocker_id: 13 });
assert(
  'La cola FIFO ordena por secuencia y no mezcla reponedores',
  (await cashQueue.list(12)).map((item) => item.client_mutation_id).join(',') === 'cash-1,cash-2'
    && (await cashQueue.list(13)).length === 1
);
await cashQueue.markConflict('cash-1', 'OFFLINE_CASH_COLLECTION_CONFLICT');
assert(
  'Marcar conflicto conserva la recaudación con su motivo',
  (await cashQueue.list(12, ['CONFLICT']))[0].conflict_reason === 'OFFLINE_CASH_COLLECTION_CONFLICT'
);
await cashQueue.remove('cash-2');
await cashQueue.clear(12);
assert(
  'Vaciar la cola respeta el aislamiento del reponedor',
  (await cashQueue.list(12)).length === 0 && (await cashQueue.list(13)).length === 1
);
const memoryCashQueue = new CashCollectionOfflineQueue({ indexedDB: null });
await memoryCashQueue.enqueue(cashQueueRecord('memory-cash', 1));
assert(
  'La cola de recaudaciones degrada a memoria sin IndexedDB',
  memoryCashQueue.isMemoryBacked() === true && (await memoryCashQueue.list(12)).length === 1
);

const syncCashQueue = new CashCollectionOfflineQueue({ indexedDB: createFakeIndexedDb() });
await syncCashQueue.enqueue(cashQueueRecord('sync-cash-1', 1));
await syncCashQueue.enqueue(cashQueueRecord('sync-cash-2', 2));
const syncCashVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  cashQueue: syncCashQueue
});
const syncCashCalls = [];
api.restocker.createCashCollection = async (machineId, payload) => {
  syncCashCalls.push({ machineId, payload });
  if (payload.client_mutation_id === 'sync-cash-2') {
    const error = new Error('OFFLINE_CASH_COLLECTION_CONFLICT');
    error.status = 409;
    error.code = 'OFFLINE_CASH_COLLECTION_CONFLICT';
    throw error;
  }
  return {
    data: {
      ...cashCollectionRow,
      id: 903,
      collection_code: 'MCC-2026-0903',
      bag_seal_code: payload.bag_seal_code,
      reception_cash_delivered_eur: 0,
      receptionist_name: null,
      has_reception_receipt: false
    }
  };
};
await syncCashVm.syncPendingCashCollections();
assert(
  'La sincronización FIFO respeta el orden de la cola de recaudaciones',
  syncCashCalls.length === 2
    && syncCashCalls[0].payload.client_mutation_id === 'sync-cash-1'
    && syncCashCalls[1].payload.client_mutation_id === 'sync-cash-2'
);
assert(
  'Un 409 de recaudación se conserva como conflicto sin bucle',
  (await syncCashQueue.list(12)).length === 1
    && (await syncCashQueue.list(12, ['CONFLICT']))[0].client_mutation_id === 'sync-cash-2'
    && syncCashVm.cashSyncMessage.includes('1 recaudación(es) sincronizada(s)')
    && syncCashVm.cashSyncMessage.includes('1 conflicto(s)')
);

// PR-05 · Un fallo de sesión o del servidor no invalida la captura: sigue PENDING.
const retryCashQueue = new CashCollectionOfflineQueue({ indexedDB: createFakeIndexedDb() });
await retryCashQueue.enqueue(cashQueueRecord('retry-cash-1', 1));
await retryCashQueue.enqueue(cashQueueRecord('retry-cash-2', 2));
const retryCashVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  cashQueue: retryCashQueue
});
const retryCashCalls = [];
const sessionExpired = new Error('Sesión caducada');
sessionExpired.status = 401;
sessionExpired.code = 'UNAUTHORIZED';
api.restocker.createCashCollection = async (machineId, payload) => {
  retryCashCalls.push(payload.client_mutation_id);
  throw sessionExpired;
};
await retryCashVm.syncPendingCashCollections();
assert(
  'Un 401 de sesión conserva la recaudación en PENDING y no la marca como conflicto',
  retryCashCalls.length === 1
    && (await retryCashQueue.list(12, ['PENDING'])).length === 2
    && (await retryCashQueue.list(12, ['CONFLICT'])).length === 0
    && retryCashVm.cashSyncError.includes('sesión')
);

const transientServerError = new Error('Fallo interno transitorio');
transientServerError.status = 500;
transientServerError.code = 'INTERNAL_SERVER_ERROR';
api.restocker.createCashCollection = async (machineId, payload) => {
  retryCashCalls.push(payload.client_mutation_id);
  throw transientServerError;
};
await retryCashVm.syncPendingCashCollections();
assert(
  'Un 500 transitorio conserva la recaudación en PENDING sin consumir la cola',
  retryCashCalls.length === 2
    && (await retryCashQueue.list(12, ['PENDING'])).length === 2
    && (await retryCashQueue.list(12, ['CONFLICT'])).length === 0
    && retryCashVm.cashSyncError.includes('servidor')
);

const businessForbidden = new Error('Máquina fuera de las zonas del reponedor');
businessForbidden.status = 403;
businessForbidden.code = 'MACHINE_OUTSIDE_RESTOCKER_ZONES';
api.restocker.createCashCollection = async (machineId, payload) => {
  retryCashCalls.push(payload.client_mutation_id);
  throw businessForbidden;
};
await retryCashVm.syncPendingCashCollections();
assert(
  'Un 403 de negocio sí se archiva como conflicto irreversible',
  (await retryCashQueue.list(12, ['CONFLICT'])).length === 2
    && (await retryCashQueue.list(12, ['PENDING'])).length === 0
    && retryCashVm.cashSyncMessage.includes('2 conflicto(s)')
);

const retryVisitQueue = new RestockVisitOfflineQueue({ indexedDB: createFakeIndexedDb() });
await retryVisitQueue.enqueue(queueRecord('retry-visit-1', 1));
const retryVisitVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  visitQueue: retryVisitQueue
});
const forbiddenVisit = new Error('Sesión sin permiso');
forbiddenVisit.status = 403;
forbiddenVisit.code = 'FORBIDDEN';
api.restocker.createRestockVisit = async () => {
  throw forbiddenVisit;
};
await retryVisitVm.syncPendingVisits();
assert(
  'Un 403 de sesión conserva la visita en PENDING y no la marca como conflicto',
  (await retryVisitQueue.list(12, ['PENDING'])).length === 1
    && (await retryVisitQueue.list(12, ['CONFLICT'])).length === 0
    && retryVisitVm.visitSyncError.includes('sesión')
);

const dumpCashCalls = [];
api.restocker.dumpCashCollectionConflict = async (payload) => {
  dumpCashCalls.push(payload);
  return { logged: true, action: 'OFFLINE_CASH_COLLECTION_CONFLICT_DUMP' };
};
const conflictedCash = (await syncCashQueue.list(12, ['CONFLICT']))[0];
await syncCashVm.archiveCashConflict(conflictedCash);
assert(
  'Archivar el conflicto de recaudación llama a auditoría con su precinto',
  dumpCashCalls.length === 1
    && dumpCashCalls[0].machine_id === 7
    && dumpCashCalls[0].client_mutation_id === 'sync-cash-2'
    && dumpCashCalls[0].bag_seal_code === 'BAG-SYNC-CASH-2-0001'
    && (await syncCashQueue.list(12)).length === 0
);

api.restocker.getMachinePlanogram = async () => visitPlanogramPayload;
const cashVisitVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  machines: JSON.parse(JSON.stringify([{
    ...visitMachine,
    has_physical_reception: true,
    pending_reception_refunds: [cashRefund],
    pending_reception_refunds_count: 1
  }])),
  vanProductStocks: JSON.parse(JSON.stringify(visitStocks)),
  visitQueue: new RestockVisitOfflineQueue({ indexedDB: createFakeIndexedDb() }),
  cashQueue: new CashCollectionOfflineQueue({ indexedDB: createFakeIndexedDb() })
});
await cashVisitVm.openVisitAssistant(cashVisitVm.machines[0]);
cashVisitVm.visitForm.cabin_temp_celsius = 3.5;
cashVisitVm.markHygieneComplete();
cashVisitVm.visitCashEnabled = true;
cashVisitVm.onVisitCashToggle();
assert(
  'El bloque de la visita abre la misma captura en contexto atómico',
  cashVisitVm.showCashModal === true && cashVisitVm.cashContext === 'VISIT'
);
cashVisitVm.cashForm.bag_seal_code = 'BAG-CCV11-0004';
cashVisitVm.cashForm.sales_counter_reading = 150;
cashVisitVm.cashForm.change_tubes_loaded_eur = 8;
cashVisitVm.cashForm.reception_cash_delivered_eur = 4.5;
cashVisitVm.cashForm.receptionist_name = 'Conserje Visita';
await cashVisitVm.saveCashFromModal();
assert(
  'Guardar el bloque prepara la recaudación sin enviarla por separado',
  cashVisitVm.showCashModal === false
    && cashVisitVm.visitCashConfigured === true
    && cashVisitVm.visitCashForm.bag_seal_code === 'BAG-CCV11-0004'
);
const integratedVisitPayload = cashVisitVm.buildVisitPayload();
assert(
  'El payload de la visita incorpora la recaudación integral (D1)',
  integratedVisitPayload.cash_collection?.bag_seal_code === 'BAG-CCV11-0004'
    && integratedVisitPayload.cash_collection.reception_cash_delivered_eur === 4.5
    && integratedVisitPayload.cash_collection.receptionist_name === 'Conserje Visita'
    && !('expected_cashbox_eur' in integratedVisitPayload.cash_collection)
);

cashVisitVm.visitForm.cabin_temp_celsius = 4.1;
const thermalVisitPayload = cashVisitVm.buildVisitPayload();
const thermalCashValidation = cashVisitVm.validateCashForm(
  cashVisitVm.visitCashForm,
  cashVisitVm.visitMachine,
  true
);
assert(
  'El aborto térmico excluye y bloquea cualquier recaudación (Art. II.2)',
  thermalVisitPayload.status === 'ABORTED_THERMAL_BREACH'
    && !('cash_collection' in thermalVisitPayload)
    && thermalCashValidation.ok === false
    && thermalCashValidation.error.includes('Art. II.2')
);
assert(
  'El bloque de efectivo queda oculto cuando la visita aborta por temperatura',
  viewSource.includes('data-testid="visit-cash-block"')
    && /v-if="!visitIsThermalAbort"[\s\S]{0,80}data-testid="visit-cash-block"/.test(viewSource)
);

assert(
  'El cliente API expone las cuatro operaciones móviles de recaudación',
  typeof api.restocker.createCashCollection === 'function'
    && typeof api.restocker.getCashCollections === 'function'
    && typeof api.restocker.getCashCollectionReceptionReceipt === 'function'
    && typeof api.restocker.dumpCashCollectionConflict === 'function'
);
assert(
  'Las rutas móviles son las del contrato de recaudación',
  apiSource.includes('/restocker/machines/${encodeURIComponent(machineId)}/cash-collections')
    && apiSource.includes('cash-collections${q ? `?${q}`')
    && apiSource.includes('/restocker/cash-collections/${encodeURIComponent(collectionId)}/reception-receipt')
    && apiSource.includes('/restocker/cash-collections/conflict-dump')
);
assert(
  'El modal rápido declara precinto, contador, cambio, conserjería y cola offline',
  cashModalSource.includes('data-testid="cash-bag-seal"')
    && cashModalSource.includes('data-testid="cash-counter-reading"')
    && cashModalSource.includes('data-testid="cash-change-tubes"')
    && cashModalSource.includes('data-testid="cash-refund-option"')
    && cashModalSource.includes('data-testid="cash-reception-amount"')
    && cashModalSource.includes('data-testid="cash-receptionist-name"')
    && cashModalSource.includes('cola IndexedDB FIFO')
);
assert(
  'El historial usa el copy canónico y no publica las cinco claves privadas',
  cashHistorySource.includes('Mis Bolsas Precintadas y Cambios de Ruta')
    && !cashHistorySource.includes('expected_cashbox_eur')
    && !cashHistorySource.includes('previous_sales_counter_reading')
    && !cashHistorySource.includes('vault_counted_eur')
    && !cashHistorySource.includes('discrepancy_eur')
    && !cashHistorySource.includes('discrepancy_justification')
);
assert(
  'El recibo muestra los nueve campos sin bolsa, PIN ni arqueo',
  cashReceiptSource.includes('data-testid="cash-reception-receipt-modal"')
    && cashReceiptSource.includes('linked_refund_request_id')
    && !cashReceiptSource.includes('bag_seal_code')
    && !cashReceiptSource.includes('pickup_pin')
    && !cashReceiptSource.includes('expected_cashbox_eur')
);
assert(
  'La cola de recaudaciones usa IndexedDB, clave idempotente e índice por reponedor',
  cashQueueSource.includes('indexedDB')
    && cashQueueSource.includes('client_mutation_id')
    && cashQueueSource.includes('by_restocker')
    && cashQueueSource.includes('vendguard-cash-collections')
);
assert(
  'El Service Worker precachea la cola de recaudaciones y sube la versión',
  readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
    .includes('/assets/js/utils/CashCollectionOfflineQueue.js')
    && readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
      .includes('vendguard-app-shell-v48')
);
assert(
  'La vista completa no expone ninguna de las cinco claves del Arqueo Ciego',
  !viewSource.includes('previous_sales_counter_reading')
    && !viewSource.includes('expected_cashbox_eur')
    && !viewSource.includes('vault_counted_eur')
    && !viewSource.includes('discrepancy_eur')
    && !viewSource.includes('discrepancy_justification')
);

// ─────────────────────────────────────────────────────────────────────────────
// T-RSS-11 · Avisos L1, escalado y cola offline del reponedor (Módulo 36)
// ─────────────────────────────────────────────────────────────────────────────
const incidentVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
assert(
  'data() arranca la bandeja L1, la taxonomía y la coincidencia sin inventar datos',
  Array.isArray(incidentVm.assignedL1Incidents) && incidentVm.assignedL1Incidents.length === 0
    && Array.isArray(incidentVm.l1TaxonomyCatalog) && incidentVm.l1TaxonomyCatalog.length === 0
    && typeof incidentVm.siteCoincidence === 'object'
);
assert(
  'La vista rotula la taxonomía L1 y su estado',
  incidentVm.l1IssueLabel('STOCKOUT_EMPTY_SLOT').includes('Carril vacío')
    && incidentVm.l1IssueLabel('MISSING_CONSUMABLES').includes('vasos')
    && incidentVm.l1StatusLabel('IN_PROGRESS') === 'En curso'
);
incidentVm.siteCoincidence = {
  4: [{
    user_id: 7,
    name: 'Jordi SAT',
    operator_code: 'SAT-07',
    phone: '+34 600 123 456',
    activity_summary: '1 avería SAT activa en esta sede'
  }]
};
assert(
  'La Coincidencia en Sede muestra el código y el enlace tel: sin user_id',
  incidentVm.siteCoincidenceForLocation(4).length === 1
    && incidentVm.siteCoincidenceSummary(4).includes('Jordi SAT (SAT-07)')
    && !incidentVm.siteCoincidenceSummary(4).includes('user_id')
    && viewSource.includes('v-for="entry in siteCoincidenceForLocation(machine.location_id)"')
    && viewSource.includes('{{ siteCoincidenceLabel(entry) }}')
    && viewSource.includes("'tel:' + entry.phone")
    && viewSource.includes('entry.operator_code')
);
assert(
  'La máquina distingue aviso L1 y SAT abierto',
  incidentVm.machineHasActiveL1({ id: 1, active_l1_incident: { level1_issue_type: 'STOCKOUT_EMPTY_SLOT' } }) === true
    && incidentVm.machineHasActiveSat({ id: 1, has_active_sat_incident: true }) === true
    && incidentVm.machineHasActiveL1({ id: 2 }) === false
);

assert(
  'La vista incorpora bandeja, badge, banner y botón de escalado L1',
  viewSource.includes('data-testid="restocker-l1-incidents"')
    && viewSource.includes('data-testid="restocker-machine-l1-badge"')
    && viewSource.includes('data-testid="restocker-site-coincidence"')
    && viewSource.includes('Escalar Avería al SAT')
);
assert(
  'El modal de resolución exige taxonomía y 20 caracteres en diagnóstico y acción',
  viewSource.includes('data-testid="restocker-l1-resolve-modal"')
    && viewSource.includes('data-testid="l1-root-cause"')
    && viewSource.includes('data-testid="l1-standard-solution"')
    && viewSource.includes('data-testid="l1-diagnosis"')
    && viewSource.includes('data-testid="l1-action"')
);

const l1TaxonomyFixture = [
  {
    id: 31,
    code: 'RC-L1-STOCKOUT',
    category: 'PRODUCT_JAM',
    name: 'Agotamiento de producto en carril de selección',
    is_active: true,
    solutions: [{ id: 41, name: 'Reposición de producto en carril', is_active: true }]
  },
  {
    id: 32,
    code: 'RC-L1-CONSUMABLES',
    category: 'OTHER',
    name: 'Falta de vasos, azúcar o paletinas en dispensador',
    is_active: true,
    solutions: [{ id: 42, name: 'Reposición de consumibles', is_active: true }]
  },
  {
    id: 33,
    code: 'RC-L1-SPIRAL-RELEASE',
    category: 'PRODUCT_JAM',
    name: 'Envase mal posicionado o trabado leve en boca de espiral',
    is_active: true,
    solutions: [{ id: 43, name: 'Liberación manual de envase en espiral', is_active: true }]
  },
  {
    id: 34,
    code: 'RC-L1-EMPTY-TUBES',
    category: 'PAYMENT_SYSTEM',
    name: 'Tubos de cambio del monedero sin moneda fraccionaria',
    is_active: true,
    solutions: [{ id: 44, name: 'Recarga de tubos de cambio', is_active: true }]
  }
];

const taxonomyVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
taxonomyVm.l1TaxonomyCatalog = l1TaxonomyFixture;
taxonomyVm.openL1Resolve({
  id: 503,
  machine_id: 7,
  category: 'PRODUCT_JAM',
  level1_issue_type: 'MINOR_SPIRAL_JAM',
  status: 'IN_PROGRESS'
});
assert(
  'La resolución filtra la causa por categoría y motivo L1 sin preseleccionar otra categoría',
  taxonomyVm.l1ResolveCauseOptions.length === 1
    && Number(taxonomyVm.l1ResolveForm.root_cause_id) === 33
    && Number(taxonomyVm.l1ResolveForm.standard_solution_id) === 43
    && !taxonomyVm.l1ResolveCauseOptions.some((cause) => Number(cause.id) === 32)
);

const legacyTaxonomyVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
legacyTaxonomyVm.l1TaxonomyCatalog = l1TaxonomyFixture;
legacyTaxonomyVm.openL1Resolve({ id: 504, machine_id: 8, category: 'PRODUCT_JAM', status: 'IN_PROGRESS' });
assert(
  'Sin motivo L1 la resolución conserva solo las causas de la categoría',
  legacyTaxonomyVm.l1ResolveCauseOptions.length === 2
    && legacyTaxonomyVm.l1ResolveCauseOptions.every((cause) => cause.category === 'PRODUCT_JAM')
    && Number(legacyTaxonomyVm.l1ResolveForm.root_cause_id) === 31
);
assert(
  'El desplegable de causa usa la lista filtrada, no el catálogo completo',
  viewSource.includes('v-for="cause in l1ResolveCauseOptions"')
    && !viewSource.includes('v-for="cause in l1TaxonomyCatalog"')
);
assert(
  'El modal de escalado exige nota interna y foto de hasta 5 MB',
  viewSource.includes('data-testid="restocker-escalate-modal"')
    && viewSource.includes('máx. 5 MB')
    && viewSource.includes('workshop_internal_note')
    && viewSource.includes('uploadIncidentPhoto')
);

assert(
  'El cliente de escalado usa la ruta contractual upload-photo',
  apiSource.includes("upload('/restocker/incidents/upload-photo'")
);

assert(
  'El Service Worker precachea la cola L1 y sube la versión',
  readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
    .includes('/assets/js/utils/RestockerIncidentOfflineQueue.js')
    && readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
      .includes('vendguard-app-shell-v48')
);
assert(
  'El cliente API expone inicio, resolución, escalado y volcado de conflicto L1',
  typeof api.restocker.startL1Incident === 'function'
    && typeof api.restocker.resolveL1Incident === 'function'
    && typeof api.restocker.escalateMachineToSat === 'function'
    && typeof api.restocker.dumpIncidentConflict === 'function'
);

const incidentQueue = new RestockerIncidentOfflineQueue();
const queuedStart = await incidentQueue.enqueue({
  client_mutation_id: 't-rss11-start-1',
  restocker_id: 12,
  operation_type: RESTOCKER_INCIDENT_OPERATIONS.START_L1,
  incident_id: 501,
  machine_id: 7,
  machine_code: 'VEND-0701',
  payload: { client_mutation_id: 't-rss11-start-1' }
});
assert(
  'La cola L1 usa memoria cuando no hay IndexedDB y preserva la operación',
  incidentQueue.isMemoryBacked() === true
    && queuedStart.status === RESTOCKER_INCIDENT_PENDING
    && queuedStart.operation_type === 'START_L1_INCIDENT'
);
const listedQueue = await incidentQueue.list(12);
assert('La cola L1 se aísla por restocker_id', listedQueue.length === 1 && listedQueue[0].incident_id === 501);
incidentQueue.enqueue({
  client_mutation_id: 't-rss11-start-1',
  restocker_id: 12,
  operation_type: RESTOCKER_INCIDENT_OPERATIONS.START_L1,
  incident_id: 501,
  machine_id: 7,
  payload: { client_mutation_id: 't-rss11-start-1' }
});
assert('La cola L1 es idempotente por client_mutation_id', (await incidentQueue.list(12)).length === 1);
await incidentQueue.markConflict('t-rss11-start-1', 'Ticket ya resuelto por otro operario.');
const conflictedQueue = await incidentQueue.list(12, [RESTOCKER_INCIDENT_CONFLICT]);
assert(
  'La cola L1 conserva el motivo de un conflicto irresoluble',
  conflictedQueue.length === 1 && conflictedQueue[0].conflict_reason.includes('otro operario')
);
await incidentQueue.clear(12);
assert('La cola L1 se vacía al cerrar la sesión del reponedor', (await incidentQueue.list(12)).length === 0);

const originalStartL1 = api.restocker.startL1Incident;
const originalResolveL1 = api.restocker.resolveL1Incident;
const originalEscalateMachine = api.restocker.escalateMachineToSat;
const originalUploadIncidentPhoto = api.restocker.uploadIncidentPhoto;
let startCalled = 0;
let resolvePayload = null;
let escalatedPayload = null;
let uploadedIncidentPhoto = 0;
api.restocker.startL1Incident = async () => { startCalled++; return {}; };
api.restocker.resolveL1Incident = async (_id, payload) => { resolvePayload = payload; return {}; };
api.restocker.escalateMachineToSat = async (_id, payload) => { escalatedPayload = payload; return {}; };
api.restocker.uploadIncidentPhoto = async () => {
  uploadedIncidentPhoto++;
  return { photo_evidence_url: '/uploads/incidents/t-rss11.png' };
};

const offlineVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
Object.defineProperty(offlineVm, 'navigatorOnline', { get: () => false });
const offlineIncident = { id: 501, machine_id: 7, machine_code: 'VEND-0701', status: 'ASSIGNED' };
await offlineVm.startL1(offlineIncident);
assert(
  'Sin conexión el inicio L1 se encola y no golpea la API',
  startCalled === 0 && offlineIncident.status === 'IN_PROGRESS'
    && (await offlineVm.ensureIncidentQueue().list(12)).length === 1
);
assert(
  'El primer aviso offline queda pendiente de sincronizar',
  offlineVm.incidentSyncMessage.includes('cola offline')
);
await offlineVm.ensureIncidentQueue().clear(12);

const resolveVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
resolveVm.assignedL1Incidents = [{
  id: 501,
  machine_id: 7,
  machine_code: 'VEND-0701',
  status: 'IN_PROGRESS',
  category: 'PRODUCT_JAM',
  level1_issue_type: 'STOCKOUT_EMPTY_SLOT'
}];
resolveVm.loadMyRoute = async () => {};
resolveVm.l1TaxonomyCatalog = l1TaxonomyFixture;
resolveVm.openL1Resolve(resolveVm.assignedL1Incidents[0]);
resolveVm.l1ResolveForm.diagnosis = 'Carril sin producto y muelle correcto';
resolveVm.l1ResolveForm.action = 'Repongo producto y verifico la entrega completa';
await resolveVm.submitL1Resolution();
assert(
  'La resolución online viaja con máquina, taxonomía y textos',
  resolvePayload?.machine_id === 7 && resolvePayload?.root_cause_id === 31
    && resolvePayload?.standard_solution_id === 41
    && resolvePayload?.diagnosis.includes('Carril sin producto')
    && resolvePayload?.action.includes('Repongo producto')
);
assert('QA-15: isL1ResolveDirty vuelve a false tras resolver el aviso', resolveVm.isL1ResolveDirty === false);

const shortResolveVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
shortResolveVm.assignedL1Incidents = [{ id: 502, machine_id: 8, status: 'IN_PROGRESS' }];
shortResolveVm.openL1Resolve(shortResolveVm.assignedL1Incidents[0]);
shortResolveVm.l1ResolveForm.diagnosis = 'Corto';
shortResolveVm.l1ResolveForm.action = 'Corto';
await shortResolveVm.submitL1Resolution();
assert(
  'La resolución L1 bloquea textos de menos de 20 caracteres reales (Art. V.1)',
  shortResolveVm.l1ResolveError.includes('20 caracteres')
);

const buildRejectedResolveVm = (incidentId) => {
  const vm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
  vm.assignedL1Incidents = [{
    id: incidentId,
    machine_id: 7,
    status: 'IN_PROGRESS',
    category: 'PRODUCT_JAM',
    level1_issue_type: 'STOCKOUT_EMPTY_SLOT'
  }];
  vm.loadMyRoute = async () => {};
  vm.l1TaxonomyCatalog = l1TaxonomyFixture;
  vm.openL1Resolve(vm.assignedL1Incidents[0]);
  vm.l1ResolveForm.diagnosis = 'Carril sin producto y muelle correcto';
  vm.l1ResolveForm.action = 'Repongo producto y verifico la entrega completa';
  return vm;
};

api.restocker.resolveL1Incident = async () => {
  throw new ApiError(
    422,
    'RESOLUTION_TEXT_TOO_SHORT',
    'El campo «resolution_diagnosis» debe contener al menos 20 caracteres reales; se recibieron 3 (Art. V.1).',
    { field: 'resolution_diagnosis' }
  );
};
const validationResolveVm = buildRejectedResolveVm(503);
try {
  await validationResolveVm.submitL1Resolution();
} finally {
  api.restocker.resolveL1Incident = originalResolveL1;
}
assert(
  'O-36-02: el 422 de textos se traduce a un campo útil y conserva el código',
  validationResolveVm.l1ResolveError.includes('Diagnóstico')
    && validationResolveVm.l1ResolveError.includes('20 caracteres')
    && validationResolveVm.l1ResolveError.includes('RESOLUTION_TEXT_TOO_SHORT')
    && !validationResolveVm.l1ResolveError.includes('resolution_diagnosis')
);

api.restocker.resolveL1Incident = async () => {
  throw new ApiError(
    500,
    'INTERNAL_SERVER_ERROR',
    'No se pudo completar la operación de Nivel 1.',
    null,
    { sql: 'SQLSTATE[23514] check violation' }
  );
};
const serverErrorVm = buildRejectedResolveVm(504);
try {
  await serverErrorVm.submitL1Resolution();
} finally {
  api.restocker.resolveL1Incident = originalResolveL1;
}
assert(
  'O-36-02: un 500 conserva un mensaje seguro y el código, sin filtrar SQL',
  serverErrorVm.l1ResolveError.includes('fallo del servidor')
    && serverErrorVm.l1ResolveError.includes('INTERNAL_SERVER_ERROR')
    && !serverErrorVm.l1ResolveError.includes('SQLSTATE')
);

const whitespaceResolveVm = buildRejectedResolveVm(505);
whitespaceResolveVm.l1ResolveForm.diagnosis = 'Espiral' + ' '.repeat(50) + 'OK';
let whitespaceResolveApiCalls = 0;
api.restocker.resolveL1Incident = async () => {
  whitespaceResolveApiCalls++;
  return {};
};
try {
  await whitespaceResolveVm.submitL1Resolution();
} finally {
  api.restocker.resolveL1Incident = originalResolveL1;
}
assert(
  'O-36-02: el contador L1 colapsa espacios internos y bloquea el envío',
  whitespaceResolveVm.charCount(whitespaceResolveVm.l1ResolveForm.diagnosis) === 10
    && whitespaceResolveVm.l1ResolveError.includes('20 caracteres')
    && whitespaceResolveApiCalls === 0
);

const escalateVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
escalateVm.loadMyRoute = async () => {};
const escalationMachine = { id: 7, code: 'VEND-0701', location_id: 4 };
escalateVm.openEscalate(escalationMachine);
escalateVm.escalateForm.workshop_internal_note = 'Electroválvula con fuga en el grupo de café';
await escalateVm.submitEscalation();
assert(
  'El escalado exige fotografía de evidencia (Art. V.5)',
  escalateVm.escalateError.includes('fotografía')
);
escalateVm.escalatePhotoFile = new Blob(['evidence'], { type: 'image/png' });
escalateVm.escalatePhotoName = 'fuga.png';
await escalateVm.submitEscalation();
assert(
  'El escalado online sube la foto y sella tamaño y MIME reales',
  uploadedIncidentPhoto === 1 && escalatedPayload?.photo_path === '/uploads/incidents/t-rss11.png'
    && escalatedPayload?.photo_mime_type === 'image/png'
    && Number(escalatedPayload?.photo_size_bytes) === 8
    && escalatedPayload?.workshop_internal_note.includes('Electroválvula')
);
assert('QA-15: isEscalateDirty vuelve a false tras escalar al SAT', escalateVm.isEscalateDirty === false);

const incidentSyncVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
incidentSyncVm.incidentSyncError = '';
incidentSyncVm.loadMyRoute = async () => {};
await incidentSyncVm.ensureIncidentQueue().enqueue({
  client_mutation_id: 't-rss11-escalate-sync',
  restocker_id: 12,
  operation_type: RESTOCKER_INCIDENT_OPERATIONS.ESCALATE_TO_SAT,
  machine_id: 7,
  machine_code: 'VEND-0701',
  payload: { workshop_internal_note: 'Electroválvula con fuga en el grupo de café' },
  photo: new Blob(['evidence'], { type: 'image/png' }),
  photo_name: 'fuga.png'
});
await incidentSyncVm.syncPendingIncidentMutations();
assert(
  'La sincronización L1 reenvía el escalado con su foto y vacía la cola',
  uploadedIncidentPhoto === 2
    && escalatedPayload?.photo_path === '/uploads/incidents/t-rss11.png'
    && (await incidentSyncVm.ensureIncidentQueue().list(12)).length === 0
);

// P1.8: archivar un conflicto L1 envía stop_type, stop_id y operation_type reales en el raíz.
const originalDumpIncidentConflict = api.restocker.dumpIncidentConflict;
let dumpedIncidentPayload = null;
api.restocker.dumpIncidentConflict = async (payload) => {
  dumpedIncidentPayload = payload;
  return { ok: true, outcome_status: 'CONFLICT_DUMPED' };
};
const conflictVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
await conflictVm.ensureIncidentQueue().enqueue({
  client_mutation_id: 't-rss11-conflict-payload',
  restocker_id: 12,
  operation_type: RESTOCKER_INCIDENT_OPERATIONS.START_L1,
  incident_id: 509,
  machine_id: 7,
  machine_code: 'VEND-0701',
  payload: { client_occurred_at: '2026-11-20T10:00:00Z' }
});
await conflictVm.ensureIncidentQueue().markConflict('t-rss11-conflict-payload', 'Ya estaba iniciado');
const [queuedConflictItem] = await conflictVm.ensureIncidentQueue().list(12, ['CONFLICT']);
try {
  await conflictVm.archiveIncidentConflict(queuedConflictItem);
} finally {
  api.restocker.dumpIncidentConflict = originalDumpIncidentConflict;
}
assert(
  'P1.8: archiveIncidentConflict envía stop_type, stop_id y operation_type en nivel raíz',
  dumpedIncidentPayload?.stop_type === 'INCIDENT'
    && dumpedIncidentPayload?.stop_id === 509
    && dumpedIncidentPayload?.operation_type === RESTOCKER_INCIDENT_OPERATIONS.START_L1
    && (await conflictVm.ensureIncidentQueue().list(12)).length === 0,
  JSON.stringify(dumpedIncidentPayload)
);

api.restocker.startL1Incident = originalStartL1;
api.restocker.resolveL1Incident = originalResolveL1;
api.restocker.escalateMachineToSat = originalEscalateMachine;
api.restocker.uploadIncidentPhoto = originalUploadIncidentPhoto;

// ─────────────────────────────────────────────────────────────────────────────
// 19. Auditorías EVA-DTS .dex (Módulo 39, T-DEX-12 · RF-03.2, RF-04.3, RF-05.2)
// ─────────────────────────────────────────────────────────────────────────────
const dexRaw = 'DXS*COMM-DEX12*VA*DEX 6.0\nID4*2\nVA1*2550*41\nEA2*EG01*1*1*0*1\nDXE*FIN';
const dexFile = {
  name: 'volcado.dex',
  size: new TextEncoder().encode(dexRaw).length,
  type: 'text/plain',
  text: async () => dexRaw,
  arrayBuffer: async () => new TextEncoder().encode(dexRaw).buffer
};
assert(
  'api.restocker publica import/list/dump de .dex',
  typeof api.restocker.importDexAudit === 'function'
    && typeof api.restocker.getDexAudits === 'function'
    && typeof api.restocker.dumpDexAuditConflict === 'function'
);

const originalDexImport = api.restocker.importDexAudit;
const originalDexList = api.restocker.getDexAudits;
let dexImportPayload = null;
api.restocker.getDexAudits = async () => ({ data: { audits: [] } });
api.restocker.importDexAudit = async (machineId, payload) => {
  dexImportPayload = { machineId, payload };
  return {
    data: {
      audit: {
        id: 901,
        audit_code: 'DEX-901',
        has_thermal_alert: true,
        va1_total_vend_units: 41,
        delta_vend_units: 41,
        events: [{ event_code: 'EG01', severity: 'CRITICAL', event_category: 'TEMPERATURE' }]
      },
      has_thermal_alert: true,
      thermal_alert_enqueued: true,
      prefill_sales_counter_reading_eur: 25.5,
      suggested_escalation_payload: {
        action: 'ESCALATE_TO_SAT',
        breakdown_category: 'TEMPERATURE_COLD',
        internal_note: '[DEX DEX-901] Códigos EA1/EA2: EG01',
        dex_audit_id: 901,
        is_internal: true
      }
    }
  };
};

assert(
  'El selector .dex es un disparador legible y anuncia el estado vacío',
  viewSource.includes('data-testid="restocker-dex-file-trigger"')
    && viewSource.includes('for="restocker-dex-file-input"')
    && viewSource.includes("'Ningún archivo seleccionado'")
    && /id="restocker-dex-file-input"[\s\S]{0,220}class="visually-hidden"/.test(viewSource)
);

const dexVm = buildVm({ restocker: { id: 12, name: 'Lucía Gómez', role: 'RESTOCKER' } });
dexVm.visitMachine = { id: 7, code: 'VEND-0701', machine_type: 'COMBO' };
dexVm.visitForm = { ...dexVm.visitForm, dex_audit_id: null, items: [] };
await dexVm.openDexModal({ id: 7, code: 'VEND-0701' }, { fromVisit: true });
assert('openDexModal abre el modal y carga el historial', dexVm.showDexModal === true && dexVm.dexHistory.length === 0);

const baselineDexAudit = {
  id: 900,
  audit_code: 'DEX-900',
  va1_total_vend_units: 118,
  delta_vend_units: null,
  delta_source: 'INITIAL_BASELINE'
};
assert(
  'Un volcado base sin delta se pinta como — y no como 0',
  dexVm.dexAuditDeltaUnits(baselineDexAudit) === null
    && dexVm.dexAuditDeltaLabel(baselineDexAudit) === '—'
    && dexVm.dexAuditDeltaLabel({ delta_vend_units: 41 }) === '41 u'
    && RestockerRouteView.template.includes('dexAuditDeltaLabel(audit)')
);

const formattedDexCapturedAt = dexVm.formatDateTime('2026-11-25 13:06:05+00');
assert(
  'La fecha del historial .dex se localiza y no expone la zona UTC',
  /^\d{2}\/\d{2}\/\d{2}, \d{2}:\d{2}$/.test(formattedDexCapturedAt)
    && !formattedDexCapturedAt.includes('+00')
    && dexVm.formatDateTime(null) === '—'
    && RestockerRouteView.template.includes('formatDateTime(audit.captured_at)')
);

const dexModalTag = (RestockerRouteView.template.split('data-testid="restocker-dex-modal"')[1] || '').split('>')[0];
assert(
  'El panel .dex se anuncia como diálogo modal con título propio',
  dexModalTag.includes('role="dialog"')
    && dexModalTag.includes('aria-modal="true"')
    && dexModalTag.includes('aria-labelledby="restocker-dex-title"')
    && RestockerRouteView.template.includes('id="restocker-dex-title"')
);
await dexVm.handleDexFile({ target: { files: [dexFile] } });
assert(
  'El pre-filtro muestra unidades y el pre-relleno VA1 del Reponedor',
  dexVm.dexPreview?.ok === true && dexVm.dexPreview.va1_total_vend_units === 41 && dexVm.dexPreview.va1_total_sales_eur === 25.5
);
await dexVm.submitDexAudit();
assert(
  'La importación online envía raw, nombre, captura y client_mutation_id',
  dexImportPayload?.machineId === 7
    && dexImportPayload.payload.raw_payload === dexRaw
    && dexImportPayload.payload.original_filename === 'volcado.dex'
    && /^[A-Za-z0-9_.:-]{8,64}$/.test(dexImportPayload.payload.client_mutation_id)
    && Boolean(dexImportPayload.payload.captured_at)
);
assert('QA-15: isDexDirty vuelve a false tras importar el volcado .dex', dexVm.isDexDirty === false);
assert(
  'La visita abierta recibe el dex_audit_id devuelto por el servidor',
  dexVm.visitForm.dex_audit_id === 901 && dexVm.dexSuggestedEscalation?.dex_audit_id === 901
);
assert(
  'El prefill M35 queda pendiente y enlazado al audit 901',
  dexVm.pendingDexPrefillByMachine[7]?.value === 25.5
    && dexVm.pendingDexPrefillByMachine[7]?.dex_audit_id === 901
);
assert(
  'La alerta térmica activa el banner y la sugerencia M36',
  dexVm.dexThermalAudit?.id === 901
    && dexVm.dexSuggestedEscalation?.breakdown_category === 'TEMPERATURE_COLD'
);
const linkedVisitPayload = dexVm.buildVisitPayload();
assert('buildVisitPayload adjunta dex_audit_id a M34', linkedVisitPayload.dex_audit_id === 901);

const cashVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
cashVm.availableMachines = [];
cashVm.machines = [{ id: 7, code: 'VEND-0701', machine_type: 'COMBO', sanitary_status: 'OK' }];
cashVm.pendingDexPrefillByMachine = { 7: { value: 25.5, dex_audit_id: 901, audit_code: 'DEX-901' } };
cashVm.openCashCollection({ id: 7, code: 'VEND-0701', machine_type: 'COMBO', sanitary_status: 'OK' });
assert(
  'M35 recibe el pre-relleno VA1 y el vínculo dex_audit_id',
  cashVm.cashForm.sales_counter_reading === 25.5 && cashVm.cashForm.dex_audit_id === 901
);
assert(
  'buildCashCollectionPayload conserva el vínculo .dex',
  cashVm.buildCashCollectionPayload(cashVm.cashForm).dex_audit_id === 901
);
cashVm.cashSalesCounterTouched = true;
cashVm.applyDexPrefill(7, 99.99, { id: 902 });
assert(
  'Una lectura escrita por el operario no se sobrescribe con otro .dex',
  cashVm.cashForm.sales_counter_reading === 25.5 && cashVm.pendingDexPrefillByMachine[7].value === 99.99
);

dexVm.openDexEscalation(dexVm.dexThermalAudit);
assert(
  'El escalado M36 en un toque hereda categoría, nota interna y dex_audit_id',
  dexVm.showEscalateModal === true
    && dexVm.escalateForm.category === 'TEMPERATURE_COLD'
    && dexVm.escalateForm.workshop_internal_note.includes('EG01')
    && dexVm.escalateForm.dex_audit_id === 901
);

// Cola offline: el .dex se guarda y se reproduce con el mismo client_mutation_id.
const offlineDexVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
Object.defineProperty(offlineDexVm, 'navigatorOnline', { value: false, configurable: true });
offlineDexVm.dexMachine = { id: 7, code: 'VEND-0701' };
offlineDexVm.dexFile = dexFile;
offlineDexVm.dexFileName = 'volcado.dex';
offlineDexVm.dexPreview = { ok: true, va1_total_vend_units: 41, va1_total_sales_eur: 25.5, events: [] };
await offlineDexVm.submitDexAudit();
const pendingDex = await offlineDexVm.ensureDexQueue().list(12);
assert(
  'Sin cobertura el .dex se encola con actor, máquina y payload crudo',
  pendingDex.length === 1
    && pendingDex[0].machine_id === 7
    && pendingDex[0].raw_payload === dexRaw
    && pendingDex[0].status === 'PENDING'
);
let replayedDexPayload = null;
api.restocker.importDexAudit = async (machineId, payload) => {
  replayedDexPayload = { machineId, payload };
  return { data: { audit: { id: 902 }, idempotent_replay: false } };
};
Object.defineProperty(offlineDexVm, 'navigatorOnline', { value: true, configurable: true });
offlineDexVm.loadDexHistory = async () => {};
await offlineDexVm.syncPendingDexAudits();
assert(
  'El replay FIFO reenvía el mismo client_mutation_id y vacía la cola',
  replayedDexPayload?.payload.client_mutation_id === pendingDex[0].client_mutation_id
    && replayedDexPayload?.machineId === 7
    && (await offlineDexVm.ensureDexQueue().list(12)).length === 0
);

const conflictDexVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
await conflictDexVm.enqueueDexAudit({
  client_mutation_id: 'dex12-conflict-0001',
  machine_id: 7,
  machine_code: 'VEND-0701',
  captured_at: new Date().toISOString(),
  raw_payload: dexRaw,
  original_filename: 'volcado.dex'
});
await conflictDexVm.ensureDexQueue().markConflict('dex12-conflict-0001', {
  code: 'DEX_DUPLICATE_HASH',
  message: 'Duplicado',
  http_status: 409
});
const [dexConflict] = await conflictDexVm.ensureDexQueue().list(12, ['CONFLICT']);
let dumpedDexPayload = null;
const originalDexDump = api.restocker.dumpDexAuditConflict;
api.restocker.dumpDexAuditConflict = async (payload) => {
  dumpedDexPayload = payload;
  return { ok: true, outcome_status: 'CONFLICT_DUMPED' };
};
await conflictDexVm.archiveDexConflict(dexConflict);
assert(
  'El conflicto .dex se archiva con máquina y motivo, sin borrar la evidencia',
  dumpedDexPayload?.machine_id === 7
    && dumpedDexPayload?.reason === 'Duplicado'
    && (await conflictDexVm.ensureDexQueue().list(12)).length === 0
);
let dexCloseFocused = false;
let dexTriggerFocused = false;
dexVm.$refs = {
  dexCloseButton: { focus() { dexCloseFocused = true; } },
  dexDialog: { querySelectorAll: () => [], contains: () => false, focus() {} }
};
await dexVm.openDexModal(
  { id: 7, code: 'VEND-0701' },
  { trigger: { focus() { dexTriggerFocused = true; }, isConnected: true } }
);
assert(
  'El panel .dex mueve el foco al botón de cierre al abrirse',
  dexVm.showDexModal === true && dexCloseFocused === true
);

let escapePrevented = false;
dexVm.handleDexKeydown({ key: 'Escape', preventDefault() { escapePrevented = true; } });
assert(
  'Escape cierra el diálogo .dex y devuelve el foco al disparador',
  dexVm.showDexModal === false && dexTriggerFocused === true && escapePrevented === true
);

let firstDexControlFocused = false;
let tabPrevented = false;
dexVm.showDexModal = true;
dexVm.$refs.dexDialog = {
  querySelectorAll: () => [
    { focus() { firstDexControlFocused = true; } },
    { focus() {} }
  ],
  contains: () => false,
  focus() {}
};
dexVm.handleDexKeydown({ key: 'Tab', shiftKey: false, preventDefault() { tabPrevented = true; } });
assert(
  'Tab queda atrapado dentro del diálogo .dex',
  tabPrevented === true && firstDexControlFocused === true
);
dexVm.showDexModal = false;

// ─────────────────────────────────────────────────────────────────────────────
// 17. Lectura manual USAGE_WEAR y Offline M24 (Módulo 40, T-UWM-13)
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'La tarjeta ofrece captura de contador en unidades (T-UWM-13)',
  viewSource.includes('data-testid="btn-usage-reading"')
    && viewSource.includes('data-testid="modal-restocker-usage-reading"')
    && viewSource.includes('data-testid="input-usage-counter"')
    && viewSource.includes('data-testid="input-usage-reset-notes"')
    && viewSource.includes('data-testid="btn-submit-usage-reading"')
    && viewSource.includes('sin importes')
);

const originalLatestUsageReading = api.restocker.getLatestUsageReading;
const originalRecordUsageReading = api.restocker.recordUsageReading;
const usageMachine = {
  id: 7,
  code: 'VEND-0701',
  model: 'Necta Korinto',
  location_name: 'Hospital del Mar',
  zone_name: 'Zona A'
};
let latestReadingMachineId = null;
api.restocker.getLatestUsageReading = async (machineId) => {
  latestReadingMachineId = machineId;
  return {
    data: {
      machine_id: machineId,
      machine_code: 'VEND-0701',
      has_reading: true,
      counter_value: 1480,
      reading: { id: 9, counter_value: 1480, captured_at: '2026-11-29T09:00:00+00:00' }
    }
  };
};
const usageVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' }, navigatorOnline: true });
await usageVm.openUsageReading(usageMachine);
assert(
  'El modal carga el último contador de la máquina',
  latestReadingMachineId === 7
    && usageVm.showUsageReadingModal === true
    && usageVm.usageReadingLatest?.counter_value === 1480
    && usageVm.usageReadingForm.counter_value === ''
);

let recordedUsage = null;
api.restocker.recordUsageReading = async (machineId, payload) => {
  recordedUsage = { machineId, payload };
  return {
    data: {
      reading: { id: 10, counter_value: payload.counter_value },
      idempotent_replay: false,
      state_updates: 1
    }
  };
};
usageVm.usageReadingForm.counter_value = '1502';
await usageVm.submitUsageReading();
assert(
  'La lectura online envía unidades y mutación idempotente',
  recordedUsage?.machineId === 7
    && recordedUsage?.payload.counter_value === 1502
    && recordedUsage?.payload.is_counter_reset === false
    && /^[A-Za-z0-9_.:-]{8,64}$/.test(recordedUsage?.payload.client_mutation_id || '')
);
assert('QA-15: isUsageReadingDirty vuelve a false tras guardar la lectura', usageVm.isUsageReadingDirty === false);

usageVm.usageReadingForm.counter_value = '12';
usageVm.usageReadingForm.is_counter_reset = true;
usageVm.usageReadingForm.counter_reset_notes = 'corto';
recordedUsage = null;
await usageVm.submitUsageReading();
assert(
  'Un reseteo sin motivo de 20 caracteres no se envía',
  recordedUsage === null && usageVm.usageReadingError.includes('20')
);

const restockerUsageQueue = new UsageWearOfflineQueue({ indexedDB: createFakeIndexedDb() });
const offlineUsageVm = buildVm({
  restocker: { id: 12, role: 'RESTOCKER' },
  usageWearQueue: restockerUsageQueue
});
Object.defineProperty(offlineUsageVm, 'navigatorOnline', {
  value: false,
  writable: true,
  configurable: true
});
await offlineUsageVm.openUsageReading(usageMachine);
offlineUsageVm.usageReadingForm.counter_value = '1510';
offlineUsageVm.usageReadingForm.is_counter_reset = true;
offlineUsageVm.usageReadingForm.counter_reset_notes = 'Contador sustituido tras avería del display';
await offlineUsageVm.submitUsageReading();
const queuedUsage = await restockerUsageQueue.list(12, [USAGE_WEAR_PENDING]);
assert(
  'Sin cobertura la lectura y su reseteo quedan en la cola del reponedor',
  queuedUsage.length === 1
    && queuedUsage[0].operation_type === 'RECORD_MANUAL_USAGE_READING'
    && queuedUsage[0].actor_role === 'RESTOCKER'
    && queuedUsage[0].machine_id === 7
    && queuedUsage[0].payload.is_counter_reset === true
);

let replayedUsage = null;
api.restocker.recordUsageReading = async (machineId, payload) => {
  replayedUsage = { machineId, payload };
  return { data: { reading: { id: 11 }, idempotent_replay: false } };
};
offlineUsageVm.navigatorOnline = true;
offlineUsageVm.loadMyRoute = async () => {};
await offlineUsageVm.syncPendingUsageWear();
assert(
  'El replay FIFO reenvía el contador y vacía la cola',
  replayedUsage?.machineId === 7
    && replayedUsage?.payload.client_mutation_id === queuedUsage[0].client_mutation_id
    && (await restockerUsageQueue.list(12)).length === 0
);

await restockerUsageQueue.enqueue({
  client_mutation_id: 'uwm13-restocker-logout-0001',
  user_id: 12,
  actor_role: 'RESTOCKER',
  operation_type: 'RECORD_MANUAL_USAGE_READING',
  machine_id: 7,
  payload: {
    counter_value: 1511,
    captured_at: new Date().toISOString(),
    client_mutation_id: 'uwm13-restocker-logout-0001'
  },
  sequence_order: 1
});
store.state.user = { id: 12, name: 'Lucía Gómez', role: 'RESTOCKER' };
store.state.token = 'token-test';
offlineUsageVm.restocker = { id: 12, role: 'RESTOCKER' };
offlineUsageVm.loadMyRoute = async () => {};
await offlineUsageVm.handleLogout();
assert(
  'El logout del reponedor se bloquea con lecturas de desgaste pendientes',
  store.state.user?.id === 12
    && offlineUsageVm.loadingActionError.includes('desgaste')
    && (await restockerUsageQueue.list(12, [USAGE_WEAR_PENDING])).length === 1
);

api.restocker.getLatestUsageReading = originalLatestUsageReading;
api.restocker.recordUsageReading = originalRecordUsageReading;

api.restocker.dumpDexAuditConflict = originalDexDump;
api.restocker.importDexAudit = originalDexImport;
api.restocker.getDexAudits = originalDexList;

api.restocker.createCashCollection = originalCreateCashCollection;
api.restocker.getCashCollectionReceptionReceipt = originalCashReceipt;
api.restocker.dumpCashCollectionConflict = originalDumpCashConflict;
api.get = originalCashGet;

api.restocker.getMachinePlanogram = originalVisitPlanogram;
api.restocker.createRestockVisit = originalCreateRestockVisit;
api.restocker.uploadVisitPhoto = originalUploadVisitPhoto;
api.restocker.dumpVisitConflict = originalDumpVisitConflict;
api.restocker.getVisits = originalGetVisits;
api.get = syncGet;

api.get = originalGet;
api.post = originalPost;

// ─────────────────────────────────────────────────────────────────────────────
// H-41-UI-10 · Copy y formato de la ruta
// ─────────────────────────────────────────────────────────────────────────────
const routeCopyVm = buildVm({ routePlan: { summary: { total_distance_km: 0 } } });
assert(
  'H-41-UI-10: la distancia de ruta se muestra como «0,0 km»',
  routeCopyVm.routePlanDistanceLabel === '0,0 km',
  routeCopyVm.routePlanDistanceLabel
);
assert(
  'H-41-UI-10: el banner del Reponedor pluraliza máquinas y objetivos',
  typeof routeCopyVm.pluralizeCount === 'function'
    && routeCopyVm.pluralizeCount(1, 'máquina', 'máquinas') === '1 máquina'
    && routeCopyVm.pluralizeCount(2, 'máquina', 'máquinas') === '2 máquinas'
    && routeCopyVm.pluralizeCount(0, 'objetivo', 'objetivos') === '0 objetivos'
);
assert(
  'H-41-UI-10: la vista no conserva el «(s)» manual ni el punto decimal de la ruta',
  !viewSource.includes('máquina(s)')
    && !viewSource.includes('objetivo(s)')
    && !viewSource.includes('Number(distance).toFixed(1)')
    && !viewSource.includes('Number(stop.distance_km).toFixed(1)')
);

// ─────────────────────────────────────────────────────────────────────────────
// 20. Shell móvil «Estudio Cálido» M48 · T-M48-03
// ─────────────────────────────────────────────────────────────────────────────
const shellBlock = viewSource.slice(viewSource.indexOf('template:'));
assert(
  'M48 shell: la vista usa .vg-restock-shell y las clases del sistema móvil',
  shellBlock.includes('vg-restock-shell')
    && [
      'vg-restock-header', 'vg-restock-bottom-nav', 'vg-restock-filter-strip',
      'vg-restock-stop-card', 'vg-restock-machine-row', 'vg-restock-cta-primary',
      'vg-restock-more-btn', 'vg-restock-sheet-action'
    ].every((className) => shellBlock.includes(className))
    && Boolean(RestockerRouteView.components?.VgIcon)
);
assert(
  'M48 navegación: data() arranca en Ruta con las 4 pestañas y filtros',
  vm.activeSection === 'route' && vm.activeSheet === null && vm.routeBlockFilter === 'all'
    && ['restocker-tab-route', 'restocker-tab-van', 'restocker-tab-l1', 'restocker-tab-more'].every((id) => shellBlock.includes(`data-testid="${id}"`))
    && shellBlock.includes("v-show=\"activeSection === 'route'\"")
    && shellBlock.includes("v-show=\"activeSection === 'van'\"")
    && shellBlock.includes("v-show=\"activeSection === 'l1'\"")
    && shellBlock.includes("v-show=\"activeSection === 'more'\"")
);
const headerIndex = shellBlock.indexOf('data-testid="restocker-header"');
const shiftSheetIndex = shellBlock.indexOf('data-testid="restock-shift-sheet"');
const shiftBarIndex = shellBlock.indexOf('data-testid="restocker-shift-bar"');
const todaySummaryIndex = shellBlock.indexOf('data-testid="restocker-today-summary"');
const shiftErrorIndex = shellBlock.indexOf('data-testid="restocker-shift-error"');
const shiftFeedbackIndex = shellBlock.indexOf('data-testid="restocker-shift-feedback"');
const loadingFeedbackIndex = shellBlock.indexOf('data-testid="restocker-loading-feedback"');
const loadingErrorIndex = shellBlock.indexOf('data-testid="restocker-loading-error"');
const recallBannerIndex = shellBlock.indexOf('data-testid="restocker-batch-recall-banner"');
const expiredVanIndex = shellBlock.indexOf('data-testid="restocker-route-expired-van-alert"');
const tabPanelsIndex = shellBlock.indexOf('data-testid="restocker-tab-panels"');
assert(
  'M48 cabecera: píldoras de turno, offline unificado y refresco',
  shellBlock.includes('data-testid="btn-restock-shift-pill"')
    && shellBlock.includes('data-testid="btn-restock-offline-pill"')
    && shellBlock.includes('data-testid="btn-refresh-restocker-route"')
    && shellBlock.includes('aria-label="Actualizar ruta"')
    && shellBlock.includes('@click="loadMyRoute"')
    && shellBlock.includes('Iniciar turno')
);
assert(
  'QA-2/QA-15: turno en sheet entre cabecera y banner; avisos y Art. II arriba de las pestañas',
  headerIndex >= 0 && shiftSheetIndex > headerIndex && shiftBarIndex > shiftSheetIndex
    && todaySummaryIndex > shiftBarIndex && todaySummaryIndex < shiftErrorIndex
    && ['btn-start-shift', 'btn-pause-meal', 'btn-resume-shift', 'btn-close-shift'].every((id) => {
      const index = shellBlock.indexOf(`data-testid="${id}"`);
      return index > shiftSheetIndex && index < shiftErrorIndex;
    })
    && shellBlock.indexOf('data-testid="btn-open-my-hours"') > shiftSheetIndex
    && shiftErrorIndex > shiftBarIndex && shiftFeedbackIndex > shiftErrorIndex
    && loadingFeedbackIndex > shiftFeedbackIndex && loadingErrorIndex > loadingFeedbackIndex
    && recallBannerIndex > loadingErrorIndex && expiredVanIndex > recallBannerIndex
    && tabPanelsIndex > expiredVanIndex
    && shellBlock.includes("hasExpiredVanLots && activeSection !== 'van'")
    && shellBlock.split('data-testid="restocker-batch-recall-banner"').length === 2
);
const dispatchedVm = buildVm({
  activeLoadingOrder: {
    order: { id: 501, status: 'DISPATCHED', order_code: 'PLO-2026-0501', cold_chamber_exit_temp_celsius: 3.5 }
  }
});
assert(
  'Q2: la orden DISPATCHED muestra aviso en Ruta y CTA hacia Furgoneta',
  dispatchedVm.activeLoadingOrderIsDispatched === true
    && shellBlock.includes('data-testid="restocker-route-dispatched-order-alert"')
    && shellBlock.includes('Revisar y confirmar carga')
    && shellBlock.includes('data-testid="btn-review-loading-order"')
    && shellBlock.split('data-testid="btn-confirm-loading-order"').length === 2
);
dispatchedVm.selectSection('van');
assert('Q2: el CTA conduce a Furgoneta y el selector rechaza destinos inválidos', dispatchedVm.activeSection === 'van');
dispatchedVm.selectSection('otra');
assert('Q2: el selector conserva la pestaña válida ante un destino desconocido', dispatchedVm.activeSection === 'van');
const filterVm = buildVm({
  routePlan: {
    stops: [
      { stop_order: 1, priority_block: 'FEFO_SANITARY', location_name: 'Sede FEFO', machines: [] },
      { stop_order: 2, priority_block: 'SCHEDULED_CADENCE', location_name: 'Sede Cadencia', machines: [] }
    ],
    summary: { pending_stops_count: 2 }
  }
});
assert('Q6: routeBlockFilter arranca en Todas y filtra bloques sin alterar el orden', filterVm.routeBlockFilter === 'all' && filterVm.filteredRouteStopsCount === 2);
filterVm.setRouteBlockFilter('fefo');
assert(
  'Q6: el filtro FEFO deja solo el bloque sanitario',
  filterVm.filteredRouteBlocks.length === 1
    && filterVm.filteredRouteBlocks[0].key === 'FEFO_SANITARY'
    && filterVm.filteredRouteStopsCount === 1
);
filterVm.setRouteBlockFilter('l1');
assert(
  'Q6: un filtro vacío ofrece estado vacío y vuelta a Todas',
  filterVm.filteredRouteStopsCount === 0
    && shellBlock.includes('vg-empty-state')
    && shellBlock.includes('Ver todas las paradas')
    && shellBlock.includes('data-testid="btn-route-filter-all"')
    && shellBlock.includes('data-testid="btn-route-filter-fefo"')
    && shellBlock.includes('data-testid="btn-route-filter-l1"')
    && shellBlock.includes('data-testid="btn-route-filter-cadence"')
);
filterVm.resetRouteBlockFilter();
assert('Q6: Ver todas las paradas restablece el filtro', filterVm.routeBlockFilter === 'all' && filterVm.filteredRouteStopsCount === 2);
const refreshVm = buildVm({
  activeSection: 'van',
  routeBlockFilter: 'fefo',
  restocker: { id: 12, role: 'RESTOCKER' }
});
refreshVm.loadPendingVisitQueue = async () => {};
refreshVm.loadPendingCashQueue = async () => {};
refreshVm.loadPendingRouteOverrides = async () => {};
refreshVm.persistRouteSnapshot = async () => {};
const refreshGet = api.get;
api.get = async () => ({
  data: {
    ...bootstrapPayload.data,
    route_plan: {
      stops: [{ stop_order: 1, priority_block: 'FEFO_SANITARY', location_name: 'Sede FEFO', machines: [] }],
      summary: { pending_stops_count: 1 }
    }
  }
});
await refreshVm.loadMyRoute();
assert(
  'Q6: el refresco preserva pestaña, filtro y paradas visibles',
  refreshVm.activeSection === 'van' && refreshVm.routeBlockFilter === 'fefo'
    && refreshVm.routePlan?.stops?.length === 1
);
api.get = async () => { throw new Error('Fallo de servidor'); };
refreshVm.restoreRouteSnapshot = async () => null;
await refreshVm.loadMyRoute();
api.get = refreshGet;
assert(
  'Q6: un error de servidor conserva la ruta y ofrece Reintentar',
  refreshVm.activeSection === 'van' && refreshVm.routeBlockFilter === 'fefo'
    && refreshVm.routePlan?.stops?.length === 1
    && refreshVm.loadError.includes('Fallo de servidor')
    && shellBlock.includes('vg-skeleton-card')
    && shellBlock.includes('Reintentar')
    && shellBlock.includes('!routePlan && !routeSnapshotRestored')
);
const moreVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
moreVm.loadPlanogram = async () => {};
const sheetMachine = {
  id: 7, code: 'VEND-0701', machine_code: 'VEND-0701', machine_id: 7,
  machine_type: 'COMBO', sanitary_status: 'QUARANTINE', can_restock: true,
  location_id: 1, location_name: 'Hospital del Mar'
};
moreVm.openMoreSheet(sheetMachine, { stop_order: 1, location_name: 'Hospital del Mar' });
assert(
  'QA-13: ••• Más guarda máquina y parada en un único sheet',
  moreVm.activeSheet === 'more' && moreVm.moreSheetContext.machine === sheetMachine
    && moreVm.moreSheetContext.stop.stop_order === 1
    && shellBlock.includes('data-testid="restock-stop-more-sheet"')
    && shellBlock.includes(":data-testid=\"moreSheetContext.stop ? 'btn-route-open-dex' : 'btn-open-dex-audit'\"")
);
await moreVm.openPlanogram(moreVm.moreSheetContext.machine);
assert(
  'QA-10: Planograma en ••• Más cierra el sheet y abre la consulta',
  moreVm.activeSheet === null && moreVm.showPlanogramModal === true
    && shellBlock.includes('data-testid="btn-open-planogram"')
    && shellBlock.includes('@click="openPlanogram(moreSheetContext.machine)"')
    && shellBlock.includes('data-testid="btn-quick-cash-collection"')
    && shellBlock.includes('data-testid="btn-usage-reading"')
    && shellBlock.includes('data-testid="btn-route-skip-stop"')
    && shellBlock.includes('data-testid="btn-escalate-machine-to-sat"')
    && shellBlock.includes('v-if="moreSheetContext.stop"')
);
moreVm.openMoreSheet(sheetMachine);
assert('QA-13: una máquina en cuarentena mantiene Planograma, .dex y SAT habilitados', moreVm.moreSheetMachineBlocked === true);
moreVm.closeSheet();
assert(
  'M48 sheets: cerrar limpia contexto y deja activeSheet en null',
  moreVm.activeSheet === null && moreVm.moreSheetContext.machine === null && moreVm.moreSheetContext.stop === null
);
const offlineRowsVm = buildVm({
  pendingVisitMutations: [{ status: 'PENDING', client_mutation_id: 'v1' }, { status: 'CONFLICT', client_mutation_id: 'v2' }],
  pendingCashMutations: [{ status: 'PENDING', client_mutation_id: 'c1' }],
  pendingIncidentMutations: [{ status: 'PENDING', client_mutation_id: 'i1' }, { status: 'CONFLICT', client_mutation_id: 'i2' }],
  pendingRouteOverrides: [{ status: 'PENDING', client_mutation_id: 'r1' }],
  pendingDexMutations: [{ status: 'PENDING', client_mutation_id: 'd1' }, { status: 'CONFLICT', client_mutation_id: 'd2' }],
  pendingUsageWearMutations: [{ status: 'PENDING', client_mutation_id: 'u1' }]
});
assert(
  'Q1: el contador offline unifica las 6 colas',
  offlineRowsVm.offlineQueueRows.length === 6 && offlineRowsVm.totalOfflineCount === 9
    && offlineRowsVm.pendingVisitCount === 1 && offlineRowsVm.conflictVisitCount === 1
    && offlineRowsVm.pendingDexCount === 1 && offlineRowsVm.conflictDexCount === 1
    && offlineRowsVm.pendingUsageWearCount === 1
);
assert(
  'Q1: la píldora offline y el sheet existen con Sincronizar todo',
  shellBlock.includes('data-testid="btn-restock-offline-pill"')
    && shellBlock.includes('data-testid="restock-offline-sheet"')
    && shellBlock.includes('data-testid="btn-sync-all-offline"')
    && shellBlock.includes('Sincronizar todo')
);
const syncAllVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
syncAllVm.activeSheet = 'offline';
const syncAllCalls = [];
syncAllVm.syncPendingVisits = async () => { syncAllCalls.push('visits'); throw new Error('visitas caídas'); };
syncAllVm.syncPendingRouteOverrides = async () => { syncAllCalls.push('route_overrides'); };
syncAllVm.syncPendingCashCollections = async () => { syncAllCalls.push('cash'); throw new Error('409 conflicto'); };
syncAllVm.syncPendingIncidentMutations = async () => { syncAllCalls.push('incidents'); };
syncAllVm.syncPendingDexAudits = async () => { syncAllCalls.push('dex'); };
syncAllVm.syncPendingUsageWear = async () => { syncAllCalls.push('usage_wear'); };
await syncAllVm.syncAllOffline();
assert(
  'Q1: Sincronizar todo drena visits → route_overrides y las 4 colas aunque fallen',
  syncAllCalls.join(',') === 'visits,route_overrides,cash,incidents,dex,usage_wear'
    && syncAllVm.activeSheet === 'offline' && syncAllVm.isSyncingAllOffline === false
    && syncAllVm.offlineSyncMessage.includes('Sincronización completada')
    && syncAllVm.offlineSyncError.includes('Visitas')
    && syncAllVm.offlineSyncError.includes('Recaudaciones')
);
const gpsVm = buildVm();
const gpsStop = { has_valid_coordinates: true, latitude: 41.3851, longitude: 2.1734, location_name: 'Hospital del Mar' };
assert(
  'M48 parada: GPS directo de 44 px solo con coordenadas válidas',
  shellBlock.includes('data-testid="btn-route-stop-gps"')
    && shellBlock.includes('v-if="routeStopHasGps(stop)"')
    && gpsVm.routeStopNavigationUrl(gpsStop).startsWith('https://www.google.com/maps/dir/?api=1&destination=41.3851')
    && gpsVm.routeStopNavigationUrl({ has_valid_coordinates: false }) === ''
);
assert(
  'M48 tarjetas: Visitar 48 px, ••• Más 44 px y Art. II siempre visible en Ruta',
  shellBlock.includes('data-testid="btn-route-start-visit"')
    && shellBlock.includes('vg-restock-cta-primary')
    && shellBlock.includes('data-testid="btn-route-stop-more"')
    && shellBlock.includes('vg-restock-more-btn')
    && shellBlock.indexOf('data-testid="btn-route-execute-batch-recall"') > 0
);
assert(
  'M48 L1 / Máquinas: L1 arriba por orden CSS y máquinas con Visitar y Más',
  shellBlock.indexOf('data-testid="restocker-machines"') < shellBlock.indexOf('data-testid="restocker-l1-incidents"')
    && shellBlock.includes('id="restocker-l1-incidents"')
    && shellBlock.includes('order: -1')
    && shellBlock.includes('data-testid="btn-machine-more"')
    && shellBlock.includes('@click="scrollToL1Incidents"')
);
const scrollVm = buildVm();
scrollVm.activeSection = 'route';
scrollVm.scrollToL1Incidents();
assert('M48 L1 / Máquinas: Atender aviso cambia a la pestaña L1', scrollVm.activeSection === 'l1');
assert(
  'QA-14: el orden fuente de los modales y secciones se preserva',
  shellBlock.indexOf('data-testid="restocker-cash-history"') < shellBlock.indexOf('data-testid="modal-restocker-planogram"')
    && shellBlock.indexOf('data-testid="modal-restocker-planogram"') < shellBlock.indexOf('data-testid="modal-my-hours"')
    && shellBlock.indexOf('data-testid="modal-cash-collection"') < shellBlock.indexOf('data-testid="cash-reception-receipt-modal"')
    && shellBlock.indexOf('data-testid="cash-reception-receipt-modal"') < shellBlock.indexOf('data-testid="modal-restock-visit"')
    && shellBlock.indexOf('data-testid="modal-restock-visit"') < shellBlock.indexOf('data-testid="modal-reconcile-loading"')
);

// ─────────────────────────────────────────────────────────────────────────────
// 21. Hojas móviles 92dvh, pila Escape LIFO, Visita Opción A e is*Dirty (M48 · T-M48-04)
// ─────────────────────────────────────────────────────────────────────────────
const modalIds = [
  'modal-restocker-planogram',
  'modal-cash-collection',
  'cash-reception-receipt-modal',
  'modal-restock-visit',
  'modal-reconcile-loading',
  'modal-my-hours',
  'restocker-l1-resolve-modal',
  'restocker-escalate-modal',
  'restocker-route-skip-modal',
  'restocker-dex-modal',
  'modal-restocker-usage-reading'
];
const modalBlocks = {};
modalIds.forEach((id, index) => {
  const start = shellBlock.indexOf(`data-testid="${id}"`);
  const end = index + 1 < modalIds.length
    ? shellBlock.indexOf(`data-testid="${modalIds[index + 1]}"`)
    : shellBlock.indexOf('<BatchRecallExecutionModal');
  modalBlocks[id] = start >= 0 && end > start ? shellBlock.slice(start, end) : '';
});
const modalZClass = {
  'modal-restocker-planogram': 'vg-restock-z-base',
  'modal-cash-collection': 'vg-restock-z-cash',
  'cash-reception-receipt-modal': 'vg-restock-z-receipt',
  'modal-restock-visit': 'vg-restock-z-base',
  'modal-reconcile-loading': 'vg-restock-z-base',
  'modal-my-hours': 'vg-restock-z-base',
  'restocker-l1-resolve-modal': 'vg-restock-z-base',
  'restocker-escalate-modal': 'vg-restock-z-escalate',
  'restocker-route-skip-modal': 'vg-restock-z-base',
  'restocker-dex-modal': 'vg-restock-z-dex',
  'modal-restocker-usage-reading': 'vg-restock-z-base'
};
assert(
  'M48 hojas: los 11 modales usan .vg-restock-modal-sheet con cabecera, cuerpo y pie',
  modalIds.every((id) => {
    const block = modalBlocks[id];
    return block.includes('vg-restock-modal-backdrop')
      && block.includes('vg-restock-modal-sheet')
      && block.includes('vg-restock-modal-sheet__header')
      && block.includes('vg-restock-modal-sheet__body')
      && block.includes('vg-restock-modal-sheet__footer');
  })
);
assert(
  'M48 hojas: escala z-index 90/95/96/97/98 por clase y sin geometría fija de escritorio',
  modalIds.every((id) => modalBlocks[id].includes(modalZClass[id]))
    && !modalIds.some((id) => modalBlocks[id].includes('max-width: 480px') || modalBlocks[id].includes('max-height: 92vh'))
);
const backdropHandlers = {
  'modal-restock-visit': 'handleVisitBackdrop',
  'modal-cash-collection': 'handleCashBackdrop',
  'modal-reconcile-loading': 'handleReconcileBackdrop',
  'restocker-l1-resolve-modal': 'handleL1ResolveBackdrop',
  'restocker-escalate-modal': 'handleEscalateBackdrop',
  'restocker-route-skip-modal': 'handleSkipRouteBackdrop',
  'restocker-dex-modal': 'handleDexBackdrop',
  'modal-restocker-usage-reading': 'handleUsageBackdrop'
};
assert(
  'Q5: los 8 formularios conectan su backdrop a un guardia de borrador',
  Object.entries(backdropHandlers).every(([id, handler]) => modalBlocks[id].includes(`@click.self="${handler}"`))
);

const originalDirtyPlanogram = api.restocker.getMachinePlanogram;
api.restocker.getMachinePlanogram = async () => visitPlanogramPayload;
const optionVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  machines: JSON.parse(JSON.stringify([visitMachine])),
  vanProductStocks: JSON.parse(JSON.stringify(visitStocks))
});
await optionVm.openVisitAssistant(optionVm.machines[0]);
assert(
  'Q3: la visita arranca en Todos con los 3 carriles y el chip de alertas/vacíos',
  optionVm.visitSlotFilter === 'all' && optionVm.visitSlotAlertsCount === 3
    && optionVm.visitVisibleItems.length === 3
    && visitModalSource.includes('visitVisibleItems')
    && visitModalSource.includes('Con alerta / vacíos (')
    && visitModalSource.includes('data-testid="btn-visit-filter-alerts"')
    && visitModalSource.includes('data-testid="btn-visit-filter-all"')
);
optionVm.visitForm.items[0].qty_added = 2;
optionVm.setVisitSlotFilter('alerts');
assert(
  'Q3: filtrar por alertas/vacíos conserva las cantidades editadas',
  optionVm.visitSlotFilter === 'alerts'
    && optionVm.visitVisibleItems.length === 3
    && optionVm.visitVisibleItems[0].qty_added === 2
);
const noAlertData = RestockerRouteView.data();
const emptyFilterVm = buildVm({
  visitSlotFilter: 'all',
  visitForm: {
    ...noAlertData.visitForm,
    items: [{
      slot_code: '99', slot_expiry_status: 'OK', qty_before: 5,
      qty_added: 0, qty_withdrawn_expired: 0, qty_withdrawn_damaged: 0,
      loaded_batch_code: 'LOTE-X'
    }]
  },
  visitInitialBatchCodes: { 99: 'LOTE-X' }
});
emptyFilterVm.setVisitSlotFilter('alerts');
assert(
  'Q3: un filtro sin carriles ofrece volver a Todos en un toque',
  emptyFilterVm.visitSlotAlertsCount === 0
    && emptyFilterVm.visitVisibleItems.length === 0
    && visitModalSource.includes('data-testid="visit-slot-filter-empty"')
    && visitModalSource.includes("@click=\"setVisitSlotFilter('all')\"")
);
optionVm.setVisitSlotFilter('alerts');
await optionVm.openVisitAssistant(optionVm.machines[0]);
assert('Q3: reabrir la visita reinicia siempre el filtro a Todos', optionVm.visitSlotFilter === 'all');
assert(
  'QA-10: banner térmico con copy humano y CTA de pie pegado',
  visitModalSource.includes('Aborto por rotura térmica (Art. II)')
    && !/>\s*ABORTED_THERMAL_BREACH\s*</.test(visitModalSource)
    && visitModalSource.includes('vg-restock-modal-sheet__footer')
    && visitModalSource.includes('Cargadas')
    && visitModalSource.includes('Retiradas')
    && visitModalSource.includes('data-testid="btn-submit-visit"')
);
optionVm.visitForm.cabin_temp_celsius = 4.1;
assert(
  'QA-10: el modo térmico sigue enviando ABORTED_THERMAL_BREACH',
  optionVm.visitThermalBreach === true
    && optionVm.visitMode === 'ABORTED_THERMAL_BREACH'
    && optionVm.buildVisitPayload().status === 'ABORTED_THERMAL_BREACH'
);

const visitDirtyVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  machines: JSON.parse(JSON.stringify([visitMachine])),
  vanProductStocks: JSON.parse(JSON.stringify(visitStocks))
});
await visitDirtyVm.openVisitAssistant(visitDirtyVm.machines[0]);
assert('Q5: isVisitDirty arranca limpio al abrir la visita', visitDirtyVm.isVisitDirty === false);
visitDirtyVm.visitForm.cabin_temp_celsius = 3.5;
assert('Q5: isVisitDirty detecta la temperatura', visitDirtyVm.isVisitDirty === true);
visitDirtyVm.visitForm.cabin_temp_celsius = '';
visitDirtyVm.visitForm.precautionary_seal_applied = true;
assert('Q5: isVisitDirty detecta el precinto', visitDirtyVm.isVisitDirty === true);
visitDirtyVm.visitForm.precautionary_seal_applied = false;
visitDirtyVm.visitPhotoFile = { name: 'foto.jpg', size: 10 };
assert('Q5: isVisitDirty detecta la fotografía', visitDirtyVm.isVisitDirty === true);
visitDirtyVm.visitPhotoFile = null; visitDirtyVm.visitPhotoName = ''; visitDirtyVm.visitPhotoPreviewUrl = '';
visitDirtyVm.visitForm.internal_notes = 'Nota de borrador';
assert('Q5: isVisitDirty detecta las notas', visitDirtyVm.isVisitDirty === true);
visitDirtyVm.visitForm.internal_notes = '';
visitDirtyVm.markHygieneComplete();
assert('Q5: isVisitDirty detecta el checklist de higiene', visitDirtyVm.isVisitDirty === true);
Object.keys(visitDirtyVm.visitForm.hygiene_checklist).forEach((key) => { visitDirtyVm.visitForm.hygiene_checklist[key] = false; });
visitDirtyVm.visitCashEnabled = true;
assert('Q5: isVisitDirty detecta la recaudación integrada', visitDirtyVm.isVisitDirty === true);
visitDirtyVm.visitCashEnabled = false;
visitDirtyVm.visitForm.items[0].qty_added = 1;
assert('Q5: isVisitDirty detecta movimientos de carril', visitDirtyVm.isVisitDirty === true);
visitDirtyVm.visitForm.items[0].qty_added = 0;
visitDirtyVm.visitForm.items[0].loaded_batch_code = 'LOTE-OTRO';
assert('Q5: isVisitDirty detecta cambio de lote', visitDirtyVm.isVisitDirty === true);
visitDirtyVm.visitForm.items[0].loaded_batch_code = 'LOTE-NEW1';
assert('Q5: isVisitDirty vuelve a false al limpiar el borrador', visitDirtyVm.isVisitDirty === false);

const cashDirtyVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  machines: JSON.parse(JSON.stringify([{ ...visitMachine, has_physical_reception: true }]))
});
cashDirtyVm.openCashCollection(cashDirtyVm.machines[0]);
assert('Q5: isCashDirty arranca limpio al abrir la recaudación', cashDirtyVm.isCashDirty === false);
cashDirtyVm.cashForm.bag_seal_code = 'BAG-1234-5678';
assert('Q5: isCashDirty detecta el precinto', cashDirtyVm.isCashDirty === true);
cashDirtyVm.cashForm.bag_seal_code = '';
cashDirtyVm.cashForm.sales_counter_reading = 120;
assert('Q5: isCashDirty detecta el contador', cashDirtyVm.isCashDirty === true);
cashDirtyVm.cashForm.sales_counter_reading = '';
cashDirtyVm.cashForm.change_tubes_loaded_eur = 5;
assert('Q5: isCashDirty detecta los tubos de cambio', cashDirtyVm.isCashDirty === true);
cashDirtyVm.cashForm.change_tubes_loaded_eur = 0;
cashDirtyVm.cashForm.is_counter_reset = true;
assert('Q5: isCashDirty detecta el reseteo', cashDirtyVm.isCashDirty === true);
cashDirtyVm.cashForm.is_counter_reset = false;
cashDirtyVm.cashForm.reception_cash_delivered_eur = 2;
assert('Q5: isCashDirty detecta la entrega en conserjería', cashDirtyVm.isCashDirty === true);
cashDirtyVm.cashForm.reception_cash_delivered_eur = 0;
cashDirtyVm.cashForm.receptionist_name = 'Ana';
assert('Q5: isCashDirty detecta el conserje', cashDirtyVm.isCashDirty === true);
cashDirtyVm.cashForm.receptionist_name = '';
cashDirtyVm.cashForm.route_notes = 'Nota';
assert('Q5: isCashDirty detecta las notas en su propio formulario', cashDirtyVm.isCashDirty === true);
cashDirtyVm.cashForm.route_notes = '';
assert('Q5: isCashDirty vuelve a false al limpiar la recaudación', cashDirtyVm.isCashDirty === false);

const reconcileDirtyVm = buildVm({
  restocker: { id: 12, role: 'RESTOCKER' },
  activeLoadingOrder: {
    order: { id: 501, order_code: 'PLO-2026-0501', status: 'CONFIRMED_BY_RESTOCKER' },
    items: [{ product_id: 1, product_sku: 'SKU-1', product_name: 'Producto', batch_code: 'LOTE-1', dispatched_qty: 5, is_active: true }]
  },
  vanProductStocks: [{ product_id: 1, batch_code: 'LOTE-1', quantity_available: 5 }]
});
reconcileDirtyVm.refreshVanStock = async () => {};
await reconcileDirtyVm.openReconcileLoadingModal();
assert('Q5: isReconcileDirty arranca limpio con la precarga', reconcileDirtyVm.isReconcileDirty === false);
reconcileDirtyVm.reconcileLoadingForm.notes = 'Cambio de nota';
assert('Q5: isReconcileDirty detecta las notas', reconcileDirtyVm.isReconcileDirty === true);
reconcileDirtyVm.reconcileLoadingForm.notes = '';
reconcileDirtyVm.reconcileLoadingForm.items[0].counted_return_qty = 4;
assert('Q5: isReconcileDirty detecta cambios en las líneas', reconcileDirtyVm.isReconcileDirty === true);
reconcileDirtyVm.reconcileLoadingForm.items[0].counted_return_qty = 5;
assert('Q5: isReconcileDirty vuelve a false al restaurar la precarga', reconcileDirtyVm.isReconcileDirty === false);

const l1DirtyVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' }, l1TaxonomyCatalog: l1TaxonomyFixture });
l1DirtyVm.openL1Resolve({ id: 503, machine_id: 7, category: 'PRODUCT_JAM', level1_issue_type: 'MINOR_SPIRAL_JAM', status: 'IN_PROGRESS' });
assert('Q5: isL1ResolveDirty arranca limpio con taxonomía preseleccionada', l1DirtyVm.isL1ResolveDirty === false);
l1DirtyVm.l1ResolveForm.diagnosis = 'Diagnóstico inicial';
assert('Q5: isL1ResolveDirty detecta el diagnóstico', l1DirtyVm.isL1ResolveDirty === true);
l1DirtyVm.l1ResolveForm.diagnosis = '';
l1DirtyVm.l1ResolveForm.action = 'Acción ejecutada';
assert('Q5: isL1ResolveDirty detecta la acción', l1DirtyVm.isL1ResolveDirty === true);
l1DirtyVm.l1ResolveForm.action = '';
l1DirtyVm.l1ResolveForm.root_cause_id = 31;
assert('Q5: isL1ResolveDirty detecta el cambio de causa', l1DirtyVm.isL1ResolveDirty === true);
l1DirtyVm.l1ResolveForm.root_cause_id = 33;
assert('Q5: isL1ResolveDirty vuelve a false al restaurar la taxonomía', l1DirtyVm.isL1ResolveDirty === false);

const escalateDirtyVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
escalateDirtyVm.openEscalate({ id: 7, code: 'VEND-0701' });
assert('Q5: isEscalateDirty arranca limpio', escalateDirtyVm.isEscalateDirty === false);
escalateDirtyVm.escalateForm.workshop_internal_note = 'Nota interna de taller';
assert('Q5: isEscalateDirty detecta la nota interna', escalateDirtyVm.isEscalateDirty === true);
escalateDirtyVm.escalateForm.workshop_internal_note = '';
escalateDirtyVm.escalateForm.category = 'OTHER';
assert('Q5: isEscalateDirty detecta la categoría', escalateDirtyVm.isEscalateDirty === true);
escalateDirtyVm.escalateForm.category = 'ELECTRICAL_OFF';
escalateDirtyVm.escalatePhotoFile = { name: 'averia.png', size: 10 };
assert('Q5: isEscalateDirty detecta la fotografía', escalateDirtyVm.isEscalateDirty === true);
escalateDirtyVm.escalatePhotoFile = null; escalateDirtyVm.escalatePhotoName = '';
escalateDirtyVm.openEscalate({ id: 7, code: 'VEND-0701' }, null, { category: 'TEMPERATURE_COLD', internalNote: '[DEX DEX-901] Códigos EA1/EA2: EG01' });
assert('Q5: isEscalateDirty respeta la nota precargada como valor inicial', escalateDirtyVm.isEscalateDirty === false);

const skipDirtyVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' }, routeServiceDate: '2026-11-21' });
skipDirtyVm.routeToday = () => '2026-11-21';
const dirtySkipMachine = { machine_id: 7, machine_code: 'VEND-0701' };
const dirtySkipStop = { location_id: 1, location_name: 'Hospital del Mar', machines: [dirtySkipMachine] };
skipDirtyVm.openSkipRouteModal(dirtySkipMachine, dirtySkipStop);
assert('Q5: isSkipRouteDirty arranca limpio', skipDirtyVm.isSkipRouteDirty === false);
skipDirtyVm.skipRouteForm.reason_text = 'Motivo';
assert('Q5: isSkipRouteDirty detecta el motivo', skipDirtyVm.isSkipRouteDirty === true);
skipDirtyVm.skipRouteForm.reason_text = '';
skipDirtyVm.skipRouteForm.skip_reason_code = 'OTHER_OPERATIONAL';
assert('Q5: isSkipRouteDirty detecta el cambio de causa', skipDirtyVm.isSkipRouteDirty === true);
skipDirtyVm.skipRouteForm.skip_reason_code = 'LOCATION_CLOSED';
assert('Q5: isSkipRouteDirty vuelve a false al restaurar la causa', skipDirtyVm.isSkipRouteDirty === false);

const dexDirtyVm = buildVm();
assert('Q5: isDexDirty arranca limpio', dexDirtyVm.isDexDirty === false);
dexDirtyVm.dexPreview = { ok: true };
assert('Q5: isDexDirty detecta la previsualización .dex', dexDirtyVm.isDexDirty === true);
dexDirtyVm.dexPreview = null;
dexDirtyVm.dexFile = { name: 'volcado.dex' };
assert('Q5: isDexDirty detecta el archivo .dex', dexDirtyVm.isDexDirty === true);
dexDirtyVm.dexFile = null;
assert('Q5: isDexDirty vuelve a false sin borrador .dex', dexDirtyVm.isDexDirty === false);

const usageDirtyVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
usageDirtyVm.loadLatestUsageReading = async () => {};
usageDirtyVm.openUsageReading({ id: 7, code: 'VEND-0701' });
assert('Q5: isUsageReadingDirty arranca limpio', usageDirtyVm.isUsageReadingDirty === false);
usageDirtyVm.usageReadingForm.counter_value = '1502';
assert('Q5: isUsageReadingDirty detecta el contador', usageDirtyVm.isUsageReadingDirty === true);
usageDirtyVm.usageReadingForm.counter_value = '';
usageDirtyVm.usageReadingForm.is_counter_reset = true;
assert('Q5: isUsageReadingDirty detecta el reseteo', usageDirtyVm.isUsageReadingDirty === true);
usageDirtyVm.usageReadingForm.is_counter_reset = false;
usageDirtyVm.usageReadingForm.counter_reset_notes = 'Motivo';
assert('Q5: isUsageReadingDirty detecta las notas de reseteo', usageDirtyVm.isUsageReadingDirty === true);
usageDirtyVm.usageReadingForm.counter_reset_notes = '';
assert('Q5: isUsageReadingDirty vuelve a false al limpiar el contador', usageDirtyVm.isUsageReadingDirty === false);

skipDirtyVm.skipRouteForm.reason_text = 'Borrador';
skipDirtyVm.handleSkipRouteBackdrop();
const skipBackdropBlocked = skipDirtyVm.showSkipRouteModal === true;
skipDirtyVm.skipRouteForm.reason_text = '';
skipDirtyVm.handleSkipRouteBackdrop();
assert('Q5: el backdrop de Omitir parada bloquea sucio y cierra limpio', skipBackdropBlocked && skipDirtyVm.showSkipRouteModal === false);
visitDirtyVm.visitForm.internal_notes = 'Borrador';
visitDirtyVm.handleVisitBackdrop();
const visitBackdropBlocked = visitDirtyVm.showVisitModal === true;
visitDirtyVm.visitForm.internal_notes = '';
visitDirtyVm.handleVisitBackdrop();
assert('Q5: el backdrop de Visita bloquea sucio y cierra limpio', visitBackdropBlocked && visitDirtyVm.showVisitModal === false);
cashDirtyVm.cashForm.route_notes = 'Borrador';
cashDirtyVm.handleCashBackdrop();
const cashBackdropBlocked = cashDirtyVm.showCashModal === true;
cashDirtyVm.cashForm.route_notes = '';
cashDirtyVm.handleCashBackdrop();
assert('Q5: el backdrop de Recaudación bloquea sucio y cierra limpio', cashBackdropBlocked && cashDirtyVm.showCashModal === false);
reconcileDirtyVm.reconcileLoadingForm.notes = 'Borrador';
reconcileDirtyVm.handleReconcileBackdrop();
const reconcileBackdropBlocked = reconcileDirtyVm.showReconcileLoadingModal === true;
reconcileDirtyVm.reconcileLoadingForm.notes = '';
reconcileDirtyVm.handleReconcileBackdrop();
assert('Q5: el backdrop de Liquidación bloquea sucio y cierra limpio', reconcileBackdropBlocked && reconcileDirtyVm.showReconcileLoadingModal === false);
l1DirtyVm.l1ResolveForm.diagnosis = 'Borrador';
l1DirtyVm.handleL1ResolveBackdrop();
const l1BackdropBlocked = l1DirtyVm.showL1ResolveModal === true;
l1DirtyVm.l1ResolveForm.diagnosis = '';
l1DirtyVm.handleL1ResolveBackdrop();
assert('Q5: el backdrop de Resolver L1 bloquea sucio y cierra limpio', l1BackdropBlocked && l1DirtyVm.showL1ResolveModal === false);
escalateDirtyVm.openEscalate({ id: 7, code: 'VEND-0701' });
escalateDirtyVm.escalateForm.workshop_internal_note = 'Borrador';
escalateDirtyVm.handleEscalateBackdrop();
const escalateBackdropBlocked = escalateDirtyVm.showEscalateModal === true;
escalateDirtyVm.escalateForm.workshop_internal_note = '';
escalateDirtyVm.handleEscalateBackdrop();
assert('Q5: el backdrop de Escalar SAT bloquea sucio y cierra limpio', escalateBackdropBlocked && escalateDirtyVm.showEscalateModal === false);
dexDirtyVm.showDexModal = true;
dexDirtyVm.dexFile = { name: 'volcado.dex' };
dexDirtyVm.handleDexBackdrop();
const dexBackdropBlocked = dexDirtyVm.showDexModal === true;
dexDirtyVm.dexFile = null;
dexDirtyVm.handleDexBackdrop();
assert('Q5: el backdrop de .dex bloquea sucio y cierra limpio', dexBackdropBlocked && dexDirtyVm.showDexModal === false);
usageDirtyVm.usageReadingForm.counter_value = '12';
usageDirtyVm.handleUsageBackdrop();
const usageBackdropBlocked = usageDirtyVm.showUsageReadingModal === true;
usageDirtyVm.usageReadingForm.counter_value = '';
usageDirtyVm.handleUsageBackdrop();
assert('Q5: el backdrop de Contador bloquea sucio y cierra limpio', usageBackdropBlocked && usageDirtyVm.showUsageReadingModal === false);

assert(
  'Q5: Cerrar/Cancelar cierran en 1 toque sin window.confirm y las consultas cierran inmediato',
  modalBlocks['modal-restock-visit'].includes('@click="closeVisitAssistant"')
    && modalBlocks['modal-cash-collection'].includes('@click="cancelCashModal"')
    && modalBlocks['modal-reconcile-loading'].includes('@click="closeReconcileLoadingModal"')
    && modalBlocks['restocker-l1-resolve-modal'].includes('@click="closeL1ResolveModal"')
    && modalBlocks['restocker-escalate-modal'].includes('@click="closeEscalateModal"')
    && modalBlocks['restocker-route-skip-modal'].includes('@click="closeSkipRouteModal"')
    && modalBlocks['restocker-dex-modal'].includes('@click="closeDexModal"')
    && modalBlocks['modal-restocker-usage-reading'].includes('@click="closeUsageReading"')
    && modalBlocks['modal-restocker-planogram'].includes('@click="closePlanogram"')
    && modalBlocks['cash-reception-receipt-modal'].includes('@click="closeCashReceipt"')
    && modalBlocks['modal-my-hours'].includes('@click="closeMyHours"')
    && !viewSource.includes('window.confirm')
);
const forcedCloseVm = buildVm({
  restocker: bootstrapPayload.data.restocker,
  machines: JSON.parse(JSON.stringify([visitMachine])),
  vanProductStocks: JSON.parse(JSON.stringify(visitStocks))
});
await forcedCloseVm.openVisitAssistant(forcedCloseVm.machines[0]);
forcedCloseVm.visitForm.internal_notes = 'Borrador sin guardar';
forcedCloseVm.closeVisitAssistant();
assert('Q5: Cerrar explícito cierra en 1 toque aunque el borrador esté sucio', forcedCloseVm.showVisitModal === false && forcedCloseVm.isVisitDirty === false);

const stackVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' } });
stackVm.showVisitModal = true;
stackVm.visitForm.cabin_temp_celsius = 3.5;
stackVm.showCashModal = true;
stackVm.cashForm.bag_seal_code = 'BAG-1234-5678';
let stackEscPrevented = false;
stackVm.handleModalKeydown({ key: 'Escape', preventDefault() { stackEscPrevented = true; } });
assert(
  'QA-12/Q5: Escape LIFO bloquea la hoja superior sucia sin cerrar Visita',
  stackVm.showCashModal === true && stackVm.showVisitModal === true && stackEscPrevented === true
);
stackVm.cashForm.bag_seal_code = '';
stackVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
assert('QA-12: Escape cierra solo la hoja superior limpia y conserva Visita', stackVm.showCashModal === false && stackVm.showVisitModal === true);
stackVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
assert('Q5: Escape bloquea Visita con borrador sucio', stackVm.showVisitModal === true);
stackVm.visitForm.cabin_temp_celsius = '';
stackVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
assert('QA-12: Escape cierra Visita limpia tras la hoja anidada', stackVm.showVisitModal === false);
stackVm.showVisitModal = true;
stackVm.showEscalateModal = true;
stackVm.escalateForm.workshop_internal_note = 'Nota sucia';
stackVm.showDexModal = true;
stackVm.dexFile = { name: 'volcado.dex' };
stackVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
assert('QA-12: Escape LIFO respeta .dex (98) sobre Escalar SAT (97)', stackVm.showDexModal === true && stackVm.showEscalateModal === true);
stackVm.dexFile = null;
stackVm.dexPreview = null;
stackVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
assert('QA-12: Escape cierra .dex limpio y deja Escalar SAT visible', stackVm.showDexModal === false && stackVm.showEscalateModal === true);
stackVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
assert('Q5: Escape bloquea Escalar SAT con nota sucia', stackVm.showEscalateModal === true);
stackVm.escalateForm.workshop_internal_note = '';
stackVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
assert('QA-12: Escape cierra Escalar SAT limpio', stackVm.showEscalateModal === false);

const consultVm = buildVm();
consultVm.showPlanogramModal = true;
consultVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
consultVm.showCashReceiptModal = true;
consultVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
consultVm.showMyHoursModal = true;
consultVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
consultVm.activeSheet = 'more';
consultVm.moreSheetContext = { machine: {}, stop: null };
consultVm.handleModalKeydown({ key: 'Escape', preventDefault() {} });
assert(
  'QA-12: las consultas y el bottom sheet cierran de inmediato con Escape',
  consultVm.showPlanogramModal === false
    && consultVm.showCashReceiptModal === false
    && consultVm.showMyHoursModal === false
    && consultVm.activeSheet === null
    && consultVm.moreSheetContext.machine === null
);

const skipSuccessVm = buildVm({ restocker: { id: 12, role: 'RESTOCKER' }, routeServiceDate: '2026-11-21' });
skipSuccessVm.routeToday = () => '2026-11-21';
skipSuccessVm.loadMyRoute = async () => {};
skipSuccessVm.openSkipRouteModal(dirtySkipMachine, dirtySkipStop);
skipSuccessVm.skipRouteForm.reason_text = 'La conserjería permanece cerrada con persiana metálica bajada y sin personal de acceso.';
const originalSkipRestockStop = api.restocker.skipRestockStop;
api.restocker.skipRestockStop = async () => ({ ok: true });
try {
  await skipSuccessVm.submitSkipRoute();
} finally {
  api.restocker.skipRestockStop = originalSkipRestockStop;
}
assert('QA-15: isSkipRouteDirty vuelve a false tras omitir la parada', skipSuccessVm.showSkipRouteModal === false && skipSuccessVm.isSkipRouteDirty === false);
api.restocker.getMachinePlanogram = originalDirtyPlanogram;

// ─────────────────────────────────────────────────────────────────────────────
// H-48-UI-01..09 · Regresiones de la revisión visual M48
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'H-48-UI-01: la cabecera separa nombre y línea de código con clases sin recorte',
  shellBlock.includes('vg-restock-header__name')
    && shellBlock.includes('vg-restock-header__code-line')
    && shellBlock.includes('vg-restock-header__code-label')
    && shellBlock.includes('vg-restock-header__code')
    && /\.vg-restock-header__name\s*\{[^}]*text-overflow:\s*ellipsis/.test(cssSource)
    && /\.vg-restock-header__code\s*\{[^}]*flex:\s*0 0 auto/.test(cssSource)
    && /\.vg-restock-header__actions \.vg-btn-primary\s*\{[^}]*padding-left:\s*6px[^}]*padding-right:\s*6px/.test(cssSource)
);
assert(
  'H-48-UI-02/H-48-UI-09: filtros envuelven sin scrollbar y exponen aria-pressed',
  shellBlock.includes('role="group"')
    && shellBlock.includes('aria-label="Filtrar bloques de ruta"')
    && ['all', 'fefo', 'l1', 'cadence'].every((key) => shellBlock.includes(`:aria-pressed="routeBlockFilter === '${key}' ? 'true' : 'false'"`))
    && /\.vg-restock-filter-strip\s*\{[^}]*flex-wrap:\s*wrap/.test(cssSource)
    && /\.vg-restock-filter-strip\s*\{[^}]*overflow:\s*visible/.test(cssSource)
    && !/\.vg-restock-filter-strip\s*\{[^}]*overflow-x:\s*auto/.test(cssSource)
);
assert(
  'H-48-UI-03: la tarjeta de visita reciente envuelve el badge sin comprimir el título',
  shellBlock.includes('vg-restock-visit-item__head')
    && shellBlock.includes('vg-restock-visit-item__body')
    && shellBlock.includes('vg-restock-visit-item__title')
    && shellBlock.includes('vg-restock-visit-item__meta')
    && shellBlock.includes('vg-restock-visit-item__status')
    && /\.vg-restock-visit-item__head\s*\{[^}]*flex-wrap:\s*wrap/.test(cssSource)
    && /\.vg-restock-visit-item__status\s*\{[^}]*max-width:\s*100%[^}]*white-space:\s*normal/.test(cssSource)
);
const badgeRegressionVm = buildVm();
const reassignedBadgeMachine = {
  machine_id: 9,
  machine_code: 'VEND-0801',
  triggers: ['FEFO_ALERT', 'EMPTY_SLOT', 'INCOMING_REASSIGNMENT', 'SCHEDULED', 'FEFO_ALERT'],
  has_fefo_alert: true,
  has_expired_cold_batch: true,
  empty_slots_count: 1,
  is_temporary_reassignment: true
};
const reassignedBadgeLabels = badgeRegressionVm.routeMachineBadges(reassignedBadgeMachine).map((badge) => badge.label);
assert(
  'H-48-UI-04: routeMachineBadges consolida FEFO, qty=0, Desvío entrante y Cadencia sin duplicados',
  reassignedBadgeLabels.join('|') === 'FEFO|Lote vencido|qty=0 · 1|Desvío entrante|Cadencia'
    && new Set(reassignedBadgeLabels).size === reassignedBadgeLabels.length,
  reassignedBadgeLabels.join('|')
);
assert(
  'H-48-UI-04: el trigger de desvío sin flag explícito no duplica el badge',
  badgeRegressionVm.routeMachineIsReassigned({ triggers: ['INCOMING_REASSIGNMENT'] }) === true
    && badgeRegressionVm.routeMachineBadges({ machine_id: 10, triggers: ['INCOMING_REASSIGNMENT'] }).map((badge) => badge.label).join('|') === 'Desvío entrante'
    && shellBlock.includes('v-for="badge in routeMachineBadges(machine)"')
    && !shellBlock.includes('v-for="trigger in machine.triggers"')
);
assert(
  'H-48-UI-05: selector de perfil y credenciales demo alcanzan 44 px en móvil sin estilo fijo',
  /\.vg-profile-tabs__select\s*\{[^}]*height:\s*44px[^}]*min-height:\s*44px/.test(cssSource)
    && /\.vg-profile-bar__credentials \.vg-btn\s*\{[^}]*height:\s*44px[^}]*min-height:\s*44px/.test(cssSource)
    && appSource.includes('vg-profile-bar__credentials-btn')
    && !appSource.includes('style="height: 28px; font-size: 11px; padding: 0 8px;"')
);
const visitContextVm = buildVm();
const routeMachineWithModel = visitContextVm.routeMachineAsMachine(
  { machine_id: 7, machine_code: 'VEND-0701', machine_model: 'Jofemar Vision', machine_type: 'COLD_DRINKS', triggers: ['SCHEDULED'] },
  { location_id: 1, location_name: 'Hospital del Mar', address: 'Passeig Marítim 25' }
);
visitContextVm.visitMachine = { ...routeMachineWithModel };
const contextWithModel = visitContextVm.visitMachineContextLabel();
visitContextVm.visitMachine = { machine_type: 'COMBO', location_name: 'Hospital del Mar', zone_name: 'Barcelona Norte' };
const contextWithoutModel = visitContextVm.visitMachineContextLabel();
assert(
  'H-48-UI-06: el contexto de Visita incluye el modelo de la parada y nunca abre con punto huérfano',
  routeMachineWithModel.model === 'Jofemar Vision'
    && contextWithModel === 'Jofemar Vision · Hospital del Mar'
    && contextWithoutModel === 'Mixta · Hospital del Mar · Barcelona Norte'
    && shellBlock.includes('data-testid="visit-machine-context"')
    && shellBlock.includes('visitMachineContextLabel()')
    && !shellBlock.includes('{{ visitMachine?.model }} · {{ visitMachine?.location_name }}')
);
assert(
  'H-48-UI-07: el pie del Reponedor autenticado reserva el alto de la barra fija',
  appSource.includes("'vg-app-footer--restocker': currentView === 'restocker' && isRestockerAuthenticated")
    && /\.vg-app-footer--technician,\s*\n\s*\.vg-app-footer--restocker\s*\{[^}]*calc\(12px \+ 56px \+ env\(safe-area-inset-bottom, 0px\)\)/.test(cssSource)
);
assert(
  'H-48-UI-08: formatDistanceKm usa es-ES y redondea 14.45 como la tarjeta de Ruta',
  badgeRegressionVm.formatDistanceKm(14.45) === '14,5 km'
    && badgeRegressionVm.formatDistanceKm(27.7) === '27,7 km'
    && badgeRegressionVm.formatDistanceKm(null) === 'Sin GPS'
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log('======================================================================');

if (failures > 0) {
  process.exit(1);
}
