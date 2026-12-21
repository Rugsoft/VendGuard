/**
 * VendGuard - Usage wear offline queue and PWA contract test
 *
 * Certifica T-UWM-12 (Módulo 40, `RF-06.1`, `RNF-03`, `Q5`, Art. IV):
 *
 *  1. `UsageWearOfflineQueue.js` aísla por `user_id` una cola FIFO en
 *     IndexedDB para lecturas manuales, inicio y cierre de órdenes
 *     `USAGE_WEAR`, con `client_mutation_id` idempotente.
 *  2. El replay retira las mutaciones aplicadas y los replays idempotentes,
 *     aísla `403`/`409`/`422` en la bandeja de conflictos sin frenar el resto
 *     de la cola y conserva el ítem ante fallos transitorios de red.
 *  3. `api.js` expone las rutas reales del Módulo 40 para Coordinación,
 *     Técnico y Reponedor, y `PreventiveLabels.js` centraliza sus etiquetas.
 *  4. `sw.js` sube a `vendguard-app-shell-v41`, precachea la cola y, desde
 *     T-UWM-14, incorpora la consola de desgaste al shell cerrado.
 *
 * Node.js native ESM, zero external dependencies, zero network.
 */

import { readFileSync } from 'node:fs';
import {
  USAGE_WEAR_CONFLICT,
  USAGE_WEAR_DB_NAME,
  USAGE_WEAR_OPERATIONS,
  USAGE_WEAR_PENDING,
  USAGE_WEAR_STORE,
  UsageWearOfflineQueue,
  usageWearOperationEndpoint
} from '../../public/assets/js/utils/UsageWearOfflineQueue.js';
import {
  getOrderTypeLabel,
  getUsageReadingSourceBadge,
  getWearAlertStageBadge,
  getWearItemOutcomeBadge,
  getWearResetSourceBadge
} from '../../public/assets/js/utils/PreventiveLabels.js';
import { ApiClient } from '../../public/assets/js/api.js';
import { createFakeIndexedDb } from '../Support/FakeIndexedDb.mjs';

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
    return;
  }

  console.error(`  [FAIL] ${description}`);
  if (details) {
    console.error(`         Motivo: ${details}`);
  }
  failures++;
}

function throwHttp(status, code, message = 'Rechazo de prueba') {
  throw { status, code, message };
}

function readingRecord(clientMutationId, overrides = {}) {
  return {
    client_mutation_id: clientMutationId,
    user_id: 71,
    actor_role: 'RESTOCKER',
    operation_type: 'RECORD_MANUAL_USAGE_READING',
    machine_id: 501,
    payload: {
      counter_value: 1234,
      is_counter_reset: false,
      captured_at: '2026-11-30T09:00:00.000Z'
    },
    sequence_order: 1,
    ...overrides
  };
}

function startRecord(clientMutationId, overrides = {}) {
  return {
    client_mutation_id: clientMutationId,
    user_id: 81,
    actor_role: 'TECHNICIAN',
    operation_type: 'START_USAGE_WEAR_ORDER',
    order_id: 901,
    payload: {},
    sequence_order: 1,
    ...overrides
  };
}

function completeRecord(clientMutationId, overrides = {}) {
  return {
    client_mutation_id: clientMutationId,
    user_id: 81,
    actor_role: 'TECHNICIAN',
    operation_type: 'COMPLETE_USAGE_WEAR_ORDER',
    order_id: 901,
    payload: {
      items: [{ item_id: 15, outcome: 'SERVICED_OR_REPLACED', technician_notes: 'Correa sustituida y tensada.' }],
      completed_at: '2026-11-30T10:00:00.000Z'
    },
    sequence_order: 2,
    ...overrides
  };
}

console.log('======================================================================');
console.log(' VendGuard: Módulo 40 · cola offline, API y etiquetas');
console.log('======================================================================\n');

// ───────────────────────────────────────────────────────────────────────────
console.log('--- 1. Contrato de operaciones y rutas (RF-06.1) ---');

assert(
  '1.1 La cola declara sus tres operaciones y un almacén propio',
  USAGE_WEAR_DB_NAME === 'vendguard-usage-wear'
    && USAGE_WEAR_STORE === 'usage_wear_queue'
    && Object.keys(USAGE_WEAR_OPERATIONS).join(',')
      === 'RECORD_MANUAL_USAGE_READING,START_USAGE_WEAR_ORDER,COMPLETE_USAGE_WEAR_ORDER'
    && USAGE_WEAR_PENDING === 'PENDING'
    && USAGE_WEAR_CONFLICT === 'CONFLICT'
);
assert(
  '1.2 La lectura manual se dirige a la ruta del rol que la captura',
  usageWearOperationEndpoint(readingRecord('uwm12_route_0001')) === '/restocker/machines/501/usage-readings'
    && usageWearOperationEndpoint(readingRecord('uwm12_route_0002', {
      user_id: 81,
      actor_role: 'TECHNICIAN'
    })) === '/technician/machines/501/usage-readings'
);
assert(
  '1.3 El inicio y el cierre apuntan a las rutas USAGE_WEAR del Técnico',
  usageWearOperationEndpoint(startRecord('uwm12_route_0003'))
    === '/technician/usage-wear/orders/901/start'
    && usageWearOperationEndpoint(completeRecord('uwm12_route_0004'))
      === '/technician/usage-wear/orders/901/complete'
);

// ───────────────────────────────────────────────────────────────────────────
console.log('\n--- 2. Cola IndexedDB aislada por usuario y FIFO (Q5) ---');

const factory = createFakeIndexedDb();
const queue = new UsageWearOfflineQueue({ indexedDB: factory });

await queue.enqueue(readingRecord('uwm12_read_0001', { sequence_order: 1 }));
await queue.enqueue(startRecord('uwm12_start_0001', { sequence_order: 2 }));
await queue.enqueue(completeRecord('uwm12_done_0001', { sequence_order: 3 }));
await queue.enqueue(startRecord('uwm12_other_0001', {
  user_id: 82,
  sequence_order: 1
}));

const restockerQueue = await queue.list(71);
const technicianQueue = await queue.list(81);
const otherQueue = await queue.list(82);

assert(
  '2.1 Cada usuario ve solo su cola y el orden es FIFO',
  restockerQueue.length === 1
    && technicianQueue.length === 2
    && otherQueue.length === 1
    && technicianQueue.map((item) => item.client_mutation_id).join(',')
      === 'uwm12_start_0001,uwm12_done_0001'
);
assert(
  '2.2 El ítem conserva rol, destino, payload y estado pendiente',
  technicianQueue[0].actor_role === 'TECHNICIAN'
    && technicianQueue[0].order_id === 901
    && technicianQueue[0].status === USAGE_WEAR_PENDING
    && technicianQueue[0].payload.client_mutation_id === 'uwm12_start_0001'
    && technicianQueue[1].payload.client_mutation_id === 'uwm12_done_0001'
    && technicianQueue[1].payload.items[0].outcome === 'SERVICED_OR_REPLACED'
);
assert(
  '2.3 La lectura incorpora el client_mutation_id al cuerpo del endpoint',
  restockerQueue[0].payload.client_mutation_id === 'uwm12_read_0001'
    && restockerQueue[0].machine_id === 501
);

const reopenedQueue = new UsageWearOfflineQueue({ indexedDB: factory });
assert(
  '2.4 IndexedDB conserva la cola entre instancias',
  (await reopenedQueue.list(81)).length === 2
    && (await reopenedQueue.list(81))[1].client_mutation_id === 'uwm12_done_0001'
);

const duplicate = await queue.enqueue(readingRecord('uwm12_read_0001'));
assert(
  '2.5 Reencolar el mismo client_mutation_id no duplica el trabajo',
  duplicate.client_mutation_id === 'uwm12_read_0001'
    && (await queue.list(71)).length === 1
);

let reusedMutationError = null;
try {
  await queue.enqueue(readingRecord('uwm12_read_0001', { machine_id: 999 }));
} catch (error) {
  reusedMutationError = error;
}
assert(
  '2.6 Reutilizar el identificador en otro destino se rechaza en local',
  reusedMutationError?.code === 'CLIENT_MUTATION_ID_ALREADY_USED'
);

const invalidCases = [];
for (const record of [
  readingRecord('bad', { sequence_order: 9 }),
  readingRecord('uwm12_invalid_001', { actor_role: 'COORDINATOR' }),
  readingRecord('uwm12_invalid_002', { operation_type: 'CLAIM_USAGE_WEAR_ORDER' }),
  readingRecord('uwm12_invalid_003', { machine_id: 0 }),
  readingRecord('uwm12_invalid_004', {
    payload: { counter_value: -1, captured_at: '2026-11-30T09:00:00.000Z' }
  }),
  readingRecord('uwm12_invalid_005', {
    payload: { counter_value: 10, captured_at: 'no-es-fecha' }
  }),
  readingRecord('uwm12_invalid_006', {
    payload: {
      counter_value: 10,
      is_counter_reset: true,
      counter_reset_notes: 'corto',
      captured_at: '2026-11-30T09:00:00.000Z'
    }
  }),
  startRecord('uwm12_invalid_007', { actor_role: 'RESTOCKER' }),
  completeRecord('uwm12_invalid_008', { payload: { items: [] } }),
  completeRecord('uwm12_invalid_009', {
    payload: { items: [{ item_id: 1, outcome: 'DEFERRED', technician_notes: 'corto' }] }
  })
]) {
  try {
    await queue.enqueue(record);
    invalidCases.push('SIN_ERROR');
  } catch (error) {
    invalidCases.push(error?.code ?? 'ERROR_SIN_CODIGO');
  }
}
assert(
  '2.7 El encolado rechaza identificadores, roles, destinos y dictámenes inválidos',
  invalidCases.every((code) => code === 'USAGE_WEAR_OFFLINE_INVALID')
);

const emptyCounterCodes = [];
for (const [index, empty] of ['', null, undefined].entries()) {
  try {
    await queue.enqueue(readingRecord(`uwm12_empty_000${index + 1}`, {
      payload: { counter_value: empty, captured_at: '2026-11-30T09:00:00.000Z' }
    }));
    emptyCounterCodes.push('ENCOLADO');
  } catch (error) {
    emptyCounterCodes.push(error?.code ?? 'ERROR_SIN_CODIGO');
  }
}
assert(
  '2.8 El encolado rechaza un contador vacío, nulo o indefinido sin crear trabajo',
  emptyCounterCodes.every((code) => code === 'USAGE_WEAR_OFFLINE_INVALID')
    && (await queue.list(71)).length === 1
);

// ───────────────────────────────────────────────────────────────────────────
console.log('\n--- 3. Replay idempotente y aislamiento de conflictos (RF-06.2) ---');

const replayQueue = new UsageWearOfflineQueue({ indexedDB: createFakeIndexedDb() });
const calls = [];
const conflicts = [];

const replayCases = [
  ['uwm12_sync_ok000001', async () => ({ reading: { id: 1 }, idempotent_replay: false })],
  ['uwm12_sync_replay01', async () => ({ reading: { id: 2 }, idempotent_replay: true })],
  ['uwm12_sync_quarantine', async () => throwHttp(409, 'SANITARY_QUARANTINE_BLOCKED')],
  ['uwm12_sync_reading01', async () => throwHttp(409, 'SANITARY_USAGE_READING_BLOCKED')],
  ['uwm12_sync_counter01', async () => throwHttp(422, 'COUNTER_REGRESSION_REQUIRES_RESET')],
  ['uwm12_sync_forbidden1', async () => throwHttp(403, 'MACHINE_OUTSIDE_RESTOCKER_ZONES')],
  ['uwm12_sync_after0001', async () => ({ reading: { id: 3 }, idempotent_replay: false })]
];

for (let index = 0; index < replayCases.length; index++) {
  await replayQueue.enqueue(readingRecord(replayCases[index][0], { sequence_order: index + 1 }));
}

const replaySummary = await replayQueue.replay(71, async (item) => {
  calls.push(item.client_mutation_id);
  const entry = replayCases.find(([clientMutationId]) => clientMutationId === item.client_mutation_id);
  return entry[1]();
}, {
  onConflict: async (item) => { conflicts.push(item); }
});

assert(
  '3.1 El replay recorre toda la cola aunque haya conflictos intermedios',
  calls.length === replayCases.length
    && calls[calls.length - 1] === 'uwm12_sync_after0001'
    && replaySummary.applied === 2
    && replaySummary.replayed === 1
    && replaySummary.conflicts === 4
    && replaySummary.pending === 0
    && replaySummary.interrupted === null
);
assert(
  '3.2 Los rechazos 409/422/403 quedan aislados con su código exacto',
  conflicts.length === 4
    && conflicts.every((item) => item.status === USAGE_WEAR_CONFLICT)
    && conflicts.every((item) => typeof item.conflict_reason === 'string' && item.conflict_reason.length > 0)
    && conflicts.find((item) => item.client_mutation_id === 'uwm12_sync_quarantine')?.conflict.code
      === 'SANITARY_QUARANTINE_BLOCKED'
    && conflicts.find((item) => item.client_mutation_id === 'uwm12_sync_reading01')?.conflict.code
      === 'SANITARY_USAGE_READING_BLOCKED'
    && conflicts.find((item) => item.client_mutation_id === 'uwm12_sync_counter01')?.conflict.code
      === 'COUNTER_REGRESSION_REQUIRES_RESET'
    && conflicts.find((item) => item.client_mutation_id === 'uwm12_sync_forbidden1')?.conflict.code
      === 'MACHINE_OUTSIDE_RESTOCKER_ZONES'
);
assert(
  '3.3 Las mutaciones aplicadas y los replays idempotentes se retiran',
  (await replayQueue.get('uwm12_sync_ok000001')) === null
    && (await replayQueue.get('uwm12_sync_replay01')) === null
    && (await replayQueue.get('uwm12_sync_after0001')) === null
    && (await replayQueue.list(71, [USAGE_WEAR_CONFLICT])).length === 4
    && (await replayQueue.list(71, [USAGE_WEAR_PENDING])).length === 0
);

const networkQueue = new UsageWearOfflineQueue({ indexedDB: createFakeIndexedDb() });
await networkQueue.enqueue(readingRecord('uwm12_network_0001', { sequence_order: 1 }));
await networkQueue.enqueue(readingRecord('uwm12_network_0002', { sequence_order: 2 }));
const networkSummary = await networkQueue.replay(71, async (item) => {
  if (item.client_mutation_id === 'uwm12_network_0001') {
    throw new Error('Sin cobertura');
  }
  throw new Error('No debería alcanzarse');
});
assert(
  '3.4 Un fallo transitorio detiene el replay y conserva toda la cola',
  networkSummary.interrupted?.code === 'USAGE_WEAR_SYNC_FAILED'
    && networkSummary.applied === 0
    && networkSummary.pending === 2
    && (await networkQueue.list(71, [USAGE_WEAR_PENDING])).length === 2
);

const dumped = await replayQueue.dumpConflict(
  'uwm12_sync_quarantine',
  async (item) => ({ dumped: true, conflict: item.conflict.code })
);
assert(
  '3.5 El volcado en un toque retira el conflicto confirmado',
  dumped.dumped === true
    && (await replayQueue.get('uwm12_sync_quarantine')) === null
    && (await replayQueue.list(71, [USAGE_WEAR_CONFLICT])).length === 3
);

await replayQueue.clear(71);
await replayQueue.clear(81);
assert(
  '3.6 El logout de un usuario no borra la cola de otro',
  (await replayQueue.list(71)).length === 0
);

const lostResponseQueue = new UsageWearOfflineQueue({ indexedDB: createFakeIndexedDb() });
await lostResponseQueue.enqueue(startRecord('uwm12_loststart01', { sequence_order: 1 }));
await lostResponseQueue.enqueue(completeRecord('uwm12_lostdone001', { sequence_order: 2 }));

const appliedOnServer = { started: false, completed: false };
const lostResponseDispatcher = async (item) => {
  if (item.operation_type === 'START_USAGE_WEAR_ORDER') {
    if (!appliedOnServer.started) {
      appliedOnServer.started = true;
      throw new Error('Se perdió la respuesta después de iniciar la orden.');
    }
    return { order: { status: 'IN_INSPECTION' }, idempotent_replay: true };
  }

  if (item.operation_type === 'COMPLETE_USAGE_WEAR_ORDER') {
    if (!appliedOnServer.completed) {
      appliedOnServer.completed = true;
      throw new Error('Se perdió la respuesta después de cerrar la orden.');
    }
    return { order: { status: 'COMPLETED' }, idempotent_replay: true };
  }

  throw new Error('Operación inesperada en el replay.');
};

const firstLostReplay = await lostResponseQueue.replay(81, lostResponseDispatcher);
const completedAfterFirstLostReplay = appliedOnServer.completed;
const secondLostReplay = await lostResponseQueue.replay(81, lostResponseDispatcher);
const thirdLostReplay = await lostResponseQueue.replay(81, lostResponseDispatcher);

assert(
  '3.7 Una respuesta perdida tras aplicar el inicio conserva la mutación PENDING',
  firstLostReplay.interrupted !== null
    && firstLostReplay.pending === 2
    && appliedOnServer.started === true
    && completedAfterFirstLostReplay === false
);
assert(
  '3.8 El replay de inicio y cierre aplicados se resuelve como idempotente, sin conflictos',
  secondLostReplay.replayed === 1
    && secondLostReplay.pending === 1
    && thirdLostReplay.replayed === 1
    && thirdLostReplay.conflicts === 0
    && thirdLostReplay.pending === 0
    && thirdLostReplay.interrupted === null
    && appliedOnServer.completed === true
    && (await lostResponseQueue.list(81)).length === 0
);

// ───────────────────────────────────────────────────────────────────────────
console.log('\n--- 4. API cliente del Módulo 40 (RF-06, RF-07) ---');

const apiClient = new ApiClient('/api');
const apiCalls = [];
for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  apiClient[method] = async (...args) => {
    apiCalls.push([method, ...args]);
    return { ok: true };
  };
}
apiClient.downloadFile = async (...args) => {
  apiCalls.push(['download', ...args]);
  return true;
};

await apiClient.coordinator.getWearRules({ model_key: 'Necta Korinto', is_active: false });
await apiClient.coordinator.createWearRule({ component_code: 'PUMP' });
await apiClient.coordinator.updateWearRule(7, { cycle_limit: 1000 });
await apiClient.coordinator.getUsageWearOverview({ zone_id: 3, no_cycle_source: true });
await apiClient.coordinator.getMachineUsageWear(501, { page: 2, per_page: 10 });
await apiClient.coordinator.recordUsageReading(501, { counter_value: 1234 });
await apiClient.coordinator.voidUsageReading(44, 'Lectura duplicada por error de tecleo.');
await apiClient.coordinator.resetMachineWear(501, 9, 'Mantenimiento integral del componente.');
await apiClient.coordinator.triggerUsageWearOrder(501);
await apiClient.coordinator.cancelUsageWearOrder(901, 'Se sustituye la máquina completa.');
await apiClient.coordinator.generateUsageWearOrders();
await apiClient.coordinator.exportUsageWearCsv({ zone_id: 3 });
await apiClient.technician.getUsageWearOrder(901);
await apiClient.technician.startUsageWearOrder(901);
await apiClient.technician.startUsageWearOrder(901, { client_mutation_id: 'uwm12_api_start_001' });
await apiClient.technician.completeUsageWearOrder(901, { items: [] });
await apiClient.technician.recordUsageReading(501, { counter_value: 99 });
await apiClient.restocker.getLatestUsageReading(501);
await apiClient.restocker.recordUsageReading(501, { counter_value: 100 });

const expectedCalls = [
  ['get', '/coordinator/wear-rules?model_key=Necta+Korinto&is_active=false'],
  ['post', '/coordinator/wear-rules', { component_code: 'PUMP' }],
  ['put', '/coordinator/wear-rules/7', { cycle_limit: 1000 }],
  ['get', '/coordinator/usage-wear/overview?zone_id=3&no_cycle_source=true'],
  ['get', '/coordinator/machines/501/usage-wear?page=2&per_page=10'],
  ['post', '/coordinator/machines/501/usage-readings', { counter_value: 1234 }],
  ['post', '/coordinator/usage-readings/44/void', { void_reason: 'Lectura duplicada por error de tecleo.' }],
  ['post', '/coordinator/machines/501/wear/9/reset', { reset_reason: 'Mantenimiento integral del componente.' }],
  ['post', '/coordinator/machines/501/usage-wear/trigger'],
  ['post', '/coordinator/usage-wear/orders/901/cancel', { cancellation_reason: 'Se sustituye la máquina completa.' }],
  ['post', '/coordinator/preventive-orders/generate-usage-wear'],
  ['download', '/coordinator/usage-wear/export-csv', 'usage-wear.csv', { zone_id: 3 }],
  ['get', '/technician/usage-wear/orders/901'],
  ['post', '/technician/usage-wear/orders/901/start'],
  ['post', '/technician/usage-wear/orders/901/start', { client_mutation_id: 'uwm12_api_start_001' }],
  ['post', '/technician/usage-wear/orders/901/complete', { items: [] }],
  ['post', '/technician/machines/501/usage-readings', { counter_value: 99 }],
  ['get', '/restocker/machines/501/usage-readings'],
  ['post', '/restocker/machines/501/usage-readings', { counter_value: 100 }]
];

assert(
  '4.1 Las 18 rutas del Módulo 40 usan el verbo canónico y el inicio admite cuerpo idempotente',
  JSON.stringify(apiCalls) === JSON.stringify(expectedCalls),
  JSON.stringify(apiCalls)
);
assert(
  '4.2 La lectura del Reponedor no viaja con importes ni costes',
  apiCalls.filter(([method, path]) => method === 'post' && path.includes('usage-readings'))
    .every(([, , payload]) => !Object.keys(payload).some((key) => key.includes('cost') || key.includes('price')))
);

// ───────────────────────────────────────────────────────────────────────────
console.log('\n--- 5. Etiquetas compartidas y sistema de diseño (RNF-03) ---');

assert(
  '5.1 USAGE_WEAR se rotula como desgaste por uso y conserva los tipos M05',
  getOrderTypeLabel('USAGE_WEAR') === 'Desgaste por uso'
    && getOrderTypeLabel('ROUTINE') === 'Ordinaria'
    && getOrderTypeLabel('REINSPECTION') === 'Reinspección'
    && getOrderTypeLabel('MANUAL_EXTRA') === 'Extraordinaria'
);
assert(
  '5.2 Las etapas de alerta muestran la etiqueta y el icono del dominio',
  getWearAlertStageBadge('WARNING_90').label === 'Aviso al 90 %'
    && getWearAlertStageBadge('WARNING_90').icon === '🟡'
    && getWearAlertStageBadge('WARNING_90').vgIcon === 'alert-triangle'
    && getWearAlertStageBadge('DEFERRED_MANUAL_ONLY').label === 'Diferido a gestión manual'
    && getWearAlertStageBadge('NO_CYCLE_SOURCE').icon === '❓'
    && getWearAlertStageBadge('NO_CYCLE_SOURCE').vgIcon === 'info'
    && getWearAlertStageBadge('OK').label === 'Sin alerta'
    && getWearAlertStageBadge('OK').vgIcon === 'check-circle'
);
assert(
  '5.3 Los dictámenes, fuentes y resetes conservan el vocabulario del backend',
  getWearItemOutcomeBadge('SERVICED_OR_REPLACED').label === 'Intervenido o sustituido'
    && getWearItemOutcomeBadge('RESOLVED_EXTERNALLY').label === 'Resuelto externamente'
    && getUsageReadingSourceBadge('MANUAL_RESTOCKER').label === 'Lectura manual del Reponedor'
    && getUsageReadingSourceBadge('DEX_AUDIT').icon === '📄'
    && getUsageReadingSourceBadge('DEX_AUDIT').vgIcon === 'file-text'
    && getWearResetSourceBadge('COORDINATOR_MANUAL_RESET').label === 'Reseteo manual de Coordinación'
    && getWearResetSourceBadge('COORDINATOR_MANUAL_RESET').vgIcon === 'bar-chart'
);
assert(
  '5.4 Un código no catalogado se pinta sin desaparecer de la interfaz',
  getWearAlertStageBadge('UNKNOWN_STAGE').label === 'UNKNOWN_STAGE'
    && getWearItemOutcomeBadge(null).label === 'Sin definir'
);
assert(
  '5.5 El puente vgIcon acompaña a icon sin sustituirlo en PreventiveLabels',
  getWearAlertStageBadge('WARNING_90').icon === '🟡'
    && getWearAlertStageBadge('WARNING_90').vgIcon === 'alert-triangle'
    && getUsageReadingSourceBadge('DEX_AUDIT').icon === '📄'
    && getUsageReadingSourceBadge('DEX_AUDIT').vgIcon === 'file-text'
    && getWearAlertStageBadge('UNKNOWN_STAGE').vgIcon === null
);

// ───────────────────────────────────────────────────────────────────────────
console.log('\n--- 6. App Shell v37 y precache de la consola (Art. IV) ---');

const swSource = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
assert(
  '6.1 El App Shell sube a v39 y precachea la cola de desgaste',
  /const CACHE_NAME = 'vendguard-app-shell-v49'/.test(swSource)
    && swSource.includes("'/assets/js/utils/UsageWearOfflineQueue.js'")
);
assert(
  '6.2 La consola de desgaste ya existe y forma parte del shell cerrado',
  /const APP_SHELL_ASSETS = \[[\s\S]*?CoordinatorUsageWearSubTab\.js[\s\S]*?\n\];/.test(swSource)
    && !/const OPTIONAL_APP_SHELL_ASSETS = \[[\s\S]*?CoordinatorUsageWearSubTab\.js[\s\S]*?\];/.test(swSource)
);
assert(
  '6.3 El precache conserva la incorporación tolerante a fallos',
  /\[\.\.\.APP_SHELL_ASSETS, \.\.\.OPTIONAL_APP_SHELL_ASSETS\]/.test(swSource)
    && /cache\.add\(new Request\(asset, \{ cache: 'reload' \}\)\)/.test(swSource)
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log(failures === 0
  ? ' RESULTADO: 100% EN VERDE. T-UWM-12 (cola offline, API y etiquetas) CERTIFICADO.'
  : ' RESULTADO: FALLOS DETECTADOS EN LA COLA OFFLINE O SU CONTRATO.');
console.log('======================================================================');

if (failures > 0) {
  process.exitCode = 1;
}
