# CONTRATO TÉCNICO: GUARDIA DE CIERRE DE SESIÓN OFFLINE PARA ROLES DE CAMPO (`Q4`)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)  
**Módulo:** 51 · Guardia de Cierre de Sesión Offline para Roles de Campo (`Q4`)  
**Especificación Funcional:** [spec.md](../51-field-offline-logout-guard/spec.md)  
**Estado:** Aprobada por el Product Owner (2026-12-24 · Puerta SDD Fase 2 superada)  
**Fecha:** 2026-12-24  

---

## 1. Arquitectura y Grafo de Importaciones (Acíclico)

Para evitar ciclos ESM entre el agregador y las 6 colas offline:

```text
*OfflineQueue.js  ──► FieldOfflineQueueGuard.js (importa emitOfflineQueueChange)
                           │
                           ├── importación estática: OFFLINE_QUEUE_EVENT de ./OfflineSyncManager.js
                           └── importación dinámica perezosa dentro de createDefaultFieldQueueAdapters():
                                 OfflineStorage, RestockVisitOfflineQueue, CashCollectionOfflineQueue,
                                 RestockerIncidentOfflineQueue, RestockRouteOverrideOfflineQueue,
                                 DexAuditOfflineQueue, UsageWearOfflineQueue
```

Ventajas:
- Grafo estático estrictamente acíclico.
- Sesiones `COORDINATOR` y Sede no cargan ni abren las 6 bases `IndexedDB`.

---

## 2. Contrato de `public/assets/js/utils/FieldOfflineQueueGuard.js`

### 2.1 Exportaciones exactas

- **`FIELD_OFFLINE_QUEUE_EVENT`**: alias directo de `OFFLINE_QUEUE_EVENT` (`'vendguard:offline-queue-change'`), importado de `./OfflineSyncManager.js`.
- **`emitOfflineQueueChange(detail = {})`**:
  - Comprueba `typeof globalThis !== 'undefined' && typeof globalThis.dispatchEvent === 'function' && typeof globalThis.CustomEvent === 'function'`.
  - Si se cumple, despacha `globalThis.dispatchEvent(new globalThis.CustomEvent(OFFLINE_QUEUE_EVENT, { detail }))`.
  - En Node.js o entornos sin `CustomEvent`, retorna sin lanzar excepciones.
- **`createDefaultFieldQueueAdapters()`**:
  - Devuelve un objeto `{ TECHNICIAN: [...], RESTOCKER: [...] }` donde cada adaptador expone:
    - `name`: cadena identificadora (`'offline_storage'`, `'restock_visit'`, `'cash_collection'`, `'restocker_incident'`, `'restock_route_override'`, `'dex_audit'`, `'usage_wear'`).
    - `list(userId)`: promesa que resuelve el array de mutaciones del usuario (usando carga dinámica perezosa del módulo correspondiente).
    - `clear(userId)`: promesa que invoca `clearTechnician(userId)` para `OfflineStorage` y `clear(userId)` para las 6 colas restantes (incluyendo `route_snapshots` en `RestockRouteOverrideOfflineQueue`).
  - Asignación exacta por rol:
    - `TECHNICIAN`: `OfflineStorage`, `DexAuditOfflineQueue`, `UsageWearOfflineQueue`.
    - `RESTOCKER`: `RestockVisitOfflineQueue`, `CashCollectionOfflineQueue`, `RestockerIncidentOfflineQueue`, `RestockRouteOverrideOfflineQueue`, `DexAuditOfflineQueue`, `UsageWearOfflineQueue`.
- **`class FieldOfflineQueueGuard`**:
  - `constructor({ adapters } = {})`: usa `adapters` si se inyecta (pruebas deterministas) o `createDefaultFieldQueueAdapters()` por defecto.
  - `async summarize(role, userId)`:
    - Normaliza `role` con `String(role || '').trim().toUpperCase()`.
    - Si no existe lista de adaptadores para `role` o `!(Number.isInteger(Number(userId)) && Number(userId) > 0)`, devuelve `{ pending: 0, syncing: 0, conflicts: 0, total: 0 }`.
    - Ejecuta `Promise.allSettled(list.map((adapter) => adapter.list(Number(userId))))`.
    - Ignora resultados rechazados o no-array (degradación a `0` por cola).
    - Suma cada elemento de las listas resueltas:
      - `status === 'PENDING'` → `pending++`
      - `status === 'SYNCING'` → `syncing++`
      - `status === 'CONFLICT'` → `conflicts++`
      - `total = items_contados` (equivalente a `pending + syncing + conflicts` si solo existen esos estados, o `items.length` acumulado sobre cada cola resuelta, conservando el contrato de M24).
  - `async clearForRole(role, userId)`:
    - Normaliza `role` y valida `userId` positivo entero; si no aplica, retorna de inmediato.
    - Ejecuta `Promise.allSettled(list.map((adapter) => adapter.clear(Number(userId))))`.
    - Nunca lanza excepciones.

---

## 3. Emisión de Eventos en las 6 Colas Offline

Cada una de las 6 utilidades importa `{ emitOfflineQueueChange }` de `./FieldOfflineQueueGuard.js` y lo invoca **una sola vez tras completar exitosamente** cada mutación pública:

| Archivo | `queue` | Métodos que emiten |
| :--- | :--- | :--- |
| `public/assets/js/utils/RestockVisitOfflineQueue.js` | `'restock_visit'` | `enqueue`, `remove`, `markConflict`, `clear` |
| `public/assets/js/utils/CashCollectionOfflineQueue.js` | `'cash_collection'` | `enqueue`, `remove`, `markConflict`, `clear` |
| `public/assets/js/utils/RestockerIncidentOfflineQueue.js` | `'restocker_incident'` | `enqueue`, `remove`, `markConflict`, `clear` |
| `public/assets/js/utils/RestockRouteOverrideOfflineQueue.js` | `'restock_route_override'` | `enqueue`, `remove`, `markConflict`, `clear` |
| `public/assets/js/utils/DexAuditOfflineQueue.js` | `'dex_audit'` | `enqueue`, `remove`, `markConflict`, `clear` |
| `public/assets/js/utils/UsageWearOfflineQueue.js` | `'usage_wear'` | `enqueue`, `remove`, `markConflict`, `clear` |

Formato del `detail`: `{ queue: '<clave>', action: 'enqueue' | 'remove' | 'markConflict' | 'clear' }`.

Nota sobre `DexAuditOfflineQueue.js` y `UsageWearOfflineQueue.js`: `enqueue` y `markConflict` delegan internamente en `put()`. No se debe emitir dentro de `put()` si además se emite en `enqueue`/`markConflict`, para evitar doble evento por operación; emitir únicamente en los 4 métodos públicos (`enqueue`, `remove`, `markConflict`, `clear`).

---

## 4. Integración en `public/assets/js/components/AppNavbar.js`

- **Imports:** añadir `import { FieldOfflineQueueGuard } from '../utils/FieldOfflineQueueGuard.js';`.
- **`data()`:** añadir:
  - `fieldQueueGuard: new FieldOfflineQueueGuard()`
  - `offlineRefreshGeneration: 0`
- **`computed`:**
  - Conservar `isTechnicianSession`, `isRestockerSession`, `isFieldSession` y `pendingOfflineCount`.
  - Añadir `fieldSessionKey()`: devuelve `` `${this.user.role}:${this.user.id}` `` cuando `this.isFieldSession` y `Number(this.user?.id) > 0`; en caso contrario `''`.
- **`watch`:**
  - `fieldSessionKey()`: limpia `this.logoutBlockedMessage = ''` e invoca `this.refreshOfflineQueue()`.
- **`methods.refreshOfflineQueue()`:**
  - Incrementa `const generation = ++this.offlineRefreshGeneration;` (tolerando mocks donde no exista, con `(this.offlineRefreshGeneration || 0) + 1`).
  - Determina `role` y `userId` (`this.user?.role`, `Number(this.user?.id ?? 0)`).
  - Si no es sesión de campo (`!(this.isTechnicianSession || this.isRestockerSession)`) o `!(userId > 0)`, fija `offlineQueue = { pending: 0, syncing: 0, conflicts: 0, total: 0 }` y `logoutBlockedMessage = ''`, y retorna.
  - Si `this.fieldQueueGuard` existe, invoca `await this.fieldQueueGuard.summarize(role, userId)`.
  - Si `generation !== this.offlineRefreshGeneration`, descarta el resultado (anti-carrera).
  - Asigna `this.offlineQueue = summary`; si `summary.total === 0`, limpia `this.logoutBlockedMessage = ''`.
  - Envuelve en `try/catch` para no romper la UI ante un entorno sin `IndexedDB`.
- **`methods.handleLogout()` (síncrono):**
  - `const total = Math.max(0, Number(this.offlineQueue?.total) || 0);`
  - `const isField = Boolean(this.isFieldSession || this.isTechnicianSession || this.isRestockerSession);`
  - Si `isField && total > 0`:
    - Calcula `pending` y `conflicts`.
    - Fija `this.logoutBlockedMessage` con el mismo texto informativo existente (sin ofrecer descarte):
      `` `No puedes cerrar sesión: ${total} operación(es) sin sincronizar (${pending} pendiente(s), ${conflicts} en conflicto). Sincroniza y vuelca los conflictos desde tu ruta antes de salir.` ``
    - Emite `this.$emit('logout-blocked', { total, pending, conflicts })` y retorna sin cerrar sesión.
  - Si `total === 0` (salida limpia):
    - Si `userId > 0`:
      - Si `this.fieldQueueGuard && typeof this.fieldQueueGuard.clearForRole === 'function'`, invoca `Promise.resolve(this.fieldQueueGuard.clearForRole(role, userId)).catch(() => {})`.
      - Else si `this.offlineStorage && typeof this.offlineStorage.clearTechnician === 'function'`, invoca `Promise.resolve(this.offlineStorage.clearTechnician(userId)).catch(() => {})` (compatibilidad directa con mocks históricos de M24).
    - Ejecuta `store.clearSession(); this.$emit('logout');`.
- **Template:**
  - El badge `data-testid="navbar-offline-queue-badge"` cambia su guarda de:
    `v-if="isTechnicianSession && pendingOfflineCount > 0"`
    a:
    `v-if="(isTechnicianSession || isRestockerSession) && pendingOfflineCount > 0"`.
  - Cero literales hex, cero emojis nuevos (`<VgIcon>` existente).

---

## 5. Service Worker (`public/sw.js`) y Suites Vinculadas

- Añadir `'/assets/js/utils/FieldOfflineQueueGuard.js'` en `APP_SHELL_ASSETS` (orden alfabético junto a las demás utilidades).
- Elevar `CACHE_NAME` de `'vendguard-app-shell-v50'` a `'vendguard-app-shell-v51'`.
- Actualizar la referencia `vendguard-app-shell-v50` → `vendguard-app-shell-v51` en las **10 suites SW vigentes**:
  1. `tests/frontend/batch_recall_modals.test.mjs`
  2. `tests/frontend/coordinator_product_loading_tab.test.mjs`
  3. `tests/frontend/restocker_route_view.test.mjs`
  4. `tests/frontend/restocking_bi_tab.test.mjs`
  5. `tests/frontend/site_service_history_tab.test.mjs`
  6. `tests/frontend/unit_economics_bi_tab.test.mjs`
  7. `tests/unit/eva_dts_offline_queue.test.mjs`
  8. `tests/unit/N8nChatScopeTest.mjs`
  9. `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`
  10. `tests/unit/usage_wear_offline_queue.test.mjs`

> **Nota explícita:** `tests/unit/GlobalUiZeroEmojiGuardTest.mjs` (línea ~411) verifica el **registro histórico de cierre de la Oleada 6 (M50)** dentro de `docs/design.md` (`Ámbito por oleadas`), donde debe seguir constando `vendguard-app-shell-v50`. **NO debe modificarse.**

---

## 6. Descubrimiento de Pruebas (`tests/run_all.php`)

`tests/run_all.php` descubre automáticamente todos los ficheros `tests/unit/*.mjs` y `tests/frontend/*.mjs` mediante `glob()`, por lo que las nuevas suites (`FieldOfflineQueueGuardTest.mjs`, `FieldOfflineQueueEventEmissionTest.mjs`, `AppNavbarFieldLogoutGuardTest.mjs`) se integran sin tocar `tests/run_all.php`.

Si tras añadir suites se ejecuta `php tests/run_all.php`, deberá sincronizarse el contador documental que audita `DocMetricsGuard` (README y `docs/features_pendientes.md`) con el total real resultante.
