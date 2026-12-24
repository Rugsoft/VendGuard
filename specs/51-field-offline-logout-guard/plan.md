# Guardia de Cierre de Sesión Offline para Roles de Campo (`Q4`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extender la guardia de cierre de sesión offline de `AppNavbar.js` para proteger las 6 colas del Reponedor (`RESTOCKER`) y las 2 colas compartidas (`DexAudit`, `UsageWear`) del Técnico (`TECHNICIAN`), con actualización reactiva en vivo y limpieza completa en salidas limpias.

**Architecture:** Se introduce un agregador acíclico `public/assets/js/utils/FieldOfflineQueueGuard.js` con carga dinámica perezosa de los adaptadores `IndexedDB` por rol y un emisor seguro `emitOfflineQueueChange()`. Las 6 colas existentes despachan `vendguard:offline-queue-change` tras sus mutaciones públicas, `AppNavbar.js` mantiene `handleLogout()` síncrono con guarda anti-carrera generacional, y `public/sw.js` precachea el nuevo módulo subiendo a `vendguard-app-shell-v51`.

**Tech Stack:** Vanilla JavaScript (ES Modules), Vue 3 Options API ESM, IndexedDB nativo, Node.js test runner nativo (`node tests/...mjs`), Service Worker nativo.

**Spec:** [spec.md](./spec.md) · [field_offline_logout_guard_contract.md](../technical/field_offline_logout_guard_contract.md)

## Global Constraints

- Cero DDL, cero backend PHP (`src/`) y cero dependencias externas (Art. IV).
- Cero literales hexadecimales nuevos (`DesignTokenDebtRatchetTest.mjs` `CEILING = 1`) y cero emojis UI nuevos (`GlobalUiZeroEmojiGuardTest.mjs`).
- Sin botón ni flujo de «descartar y salir igualmente» (Art. III).
- Sin modificar el selector de perfil demo (`switchView` en `public/assets/js/app.js`).
- Commits siguiendo Conventional Commits, sin `Co-Authored-By:` ni atribución de IA (`.githooks/commit-msg`).
- Compatibilidad total y síncrona con `tests/unit/OfflineStorageAndSyncManagerTest.mjs` (§7.1–7.5).
- `tests/unit/GlobalUiZeroEmojiGuardTest.mjs` (comprobación histórica de `vendguard-app-shell-v50` en `docs/design.md`) no debe modificarse.

## Review Focus

1. **Login posterior al montaje de `AppNavbar` sin recargar página:** si el usuario entra como `RESTOCKER` o `TECHNICIAN` cuando `AppNavbar` ya está montado, `watch` de `fieldSessionKey` debe disparar `refreshOfflineQueue()` de inmediato (test en Task 3).
2. **Fallo o rechazo parcial de `IndexedDB` en una sola cola:** si una cola concreta rechaza su `list()`, `Promise.allSettled` debe degradar solo esa cola a `0` y conservar el recuento del resto para no deshabilitar la guardia (test en Task 1).
3. **Ejecución de las 6 colas en Node.js sin `window`/`CustomEvent`:** `emitOfflineQueueChange()` debe ser inocuo cuando `globalThis.dispatchEvent` o `globalThis.CustomEvent` no existen (tests en Task 1 y Task 2).
4. **Compatibilidad síncrona con `OfflineStorageAndSyncManagerTest.mjs` §7.1–7.5:** un mock mínimo que solo define `isTechnicianSession` y `offlineStorage.clearTechnician` (sin `fieldQueueGuard`) debe seguir bloqueando y limpiando igual (test en Task 3).
5. **Lectura asíncrona obsoleta tras cambio de sesión o logout:** una promesa anterior de `refreshOfflineQueue()` que resuelve tarde no debe pisar `offlineQueue` de la sesión actual (test en Task 3).

---

### Task 1: Agregador `FieldOfflineQueueGuard.js` y emisor `emitOfflineQueueChange`

**Files:**
- Create: `public/assets/js/utils/FieldOfflineQueueGuard.js`
- Test: `tests/unit/FieldOfflineQueueGuardTest.mjs`

**Interfaces:**
- Consumes: `OFFLINE_QUEUE_EVENT` desde `public/assets/js/utils/OfflineSyncManager.js`.
- Produces:
  - `export const FIELD_OFFLINE_QUEUE_EVENT` (`'vendguard:offline-queue-change'`)
  - `export function emitOfflineQueueChange(detail = {})`
  - `export function createDefaultFieldQueueAdapters()`
  - `export class FieldOfflineQueueGuard { constructor({ adapters } = {}); async summarize(role, userId); async clearForRole(role, userId); }`

- [ ] **Step 1: Write the failing test** (`tests/unit/FieldOfflineQueueGuardTest.mjs`)

Cubrir:
- `FIELD_OFFLINE_QUEUE_EVENT === 'vendguard:offline-queue-change'`.
- `emitOfflineQueueChange({ queue: 'dex_audit', action: 'enqueue' })` despacha `CustomEvent` cuando existe en `globalThis`, y no lanza cuando `globalThis.CustomEvent` es `undefined`.
- `summarize('RESTOCKER', 7)` agrega `PENDING`, `SYNCING` y `CONFLICT` en 6 adaptadores simulados.
- `summarize('TECHNICIAN', 2)` agrega únicamente los 3 adaptadores de `TECHNICIAN`.
- `summarize('COORDINATOR', 1)`, `summarize('RESTOCKER', 0)` y `summarize('', 5)` devuelven `{ pending: 0, syncing: 0, conflicts: 0, total: 0 }` sin llamar a ningún adaptador.
- **Review Focus #2:** si un adaptador rechaza con `Error('IDB unavailable')`, el resto sigue sumando correctamente.
- `clearForRole('RESTOCKER', 7)` invoca `clear(7)` en las 6 colas incluso si una rechaza.
- `createDefaultFieldQueueAdapters()` declara exactamente 3 adaptadores para `TECHNICIAN` y 6 para `RESTOCKER` sin importar estáticamente las 6 colas en el nivel superior del módulo.

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/unit/FieldOfflineQueueGuardTest.mjs`  
Expected: FAIL (`ERR_MODULE_NOT_FOUND` para `FieldOfflineQueueGuard.js`).

- [ ] **Step 3: Implement `public/assets/js/utils/FieldOfflineQueueGuard.js`**

Implementar las 4 exportaciones con importación estática únicamente de `OFFLINE_QUEUE_EVENT` desde `./OfflineSyncManager.js`, y carga dinámica perezosa (`await import(...)`) dentro de los adaptadores devueltos por `createDefaultFieldQueueAdapters()`. Normalizar `role` a mayúsculas, validar entero positivo para `userId`, usar `Promise.allSettled` en `summarize()` y `clearForRole()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node tests/unit/FieldOfflineQueueGuardTest.mjs`  
Expected: PASS (0 fallos).

- [ ] **Step 5: Commit**

```bash
git add public/assets/js/utils/FieldOfflineQueueGuard.js tests/unit/FieldOfflineQueueGuardTest.mjs
git commit -m "feat(offline): add FieldOfflineQueueGuard aggregator for field roles"
```

---

### Task 2: Emisión de `OFFLINE_QUEUE_EVENT` en las 6 colas offline

**Files:**
- Modify: `public/assets/js/utils/RestockVisitOfflineQueue.js`
- Modify: `public/assets/js/utils/CashCollectionOfflineQueue.js`
- Modify: `public/assets/js/utils/RestockerIncidentOfflineQueue.js`
- Modify: `public/assets/js/utils/RestockRouteOverrideOfflineQueue.js`
- Modify: `public/assets/js/utils/DexAuditOfflineQueue.js`
- Modify: `public/assets/js/utils/UsageWearOfflineQueue.js`
- Test: `tests/unit/FieldOfflineQueueEventEmissionTest.mjs`

**Interfaces:**
- Consumes: `emitOfflineQueueChange` desde `public/assets/js/utils/FieldOfflineQueueGuard.js`.
- Produces: emisión única de `vendguard:offline-queue-change` con `{ queue, action }` tras `enqueue`, `remove`, `markConflict` y `clear` en las 6 colas.

- [ ] **Step 1: Write the failing test** (`tests/unit/FieldOfflineQueueEventEmissionTest.mjs`)

Usando adaptadores en memoria (`indexedDB: null`) y un receptor temporal de `globalThis.dispatchEvent` + `globalThis.CustomEvent`:
- Para cada una de las 6 colas, ejecutar `enqueue` → `markConflict` → `remove` → `clear` y verificar exactamente 4 eventos con `{ queue, action }` correspondiente y sin duplicados en `DexAuditOfflineQueue` / `UsageWearOfflineQueue`.
- **Review Focus #3:** deshabilitar temporalmente `globalThis.CustomEvent` y ejecutar `enqueue` y `clear` en al menos una cola verificando que no lanza excepción.

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/unit/FieldOfflineQueueEventEmissionTest.mjs`  
Expected: FAIL (0 eventos emitidos).

- [ ] **Step 3: Add `emitOfflineQueueChange` calls to the 6 queue files**

Importar `{ emitOfflineQueueChange }` de `./FieldOfflineQueueGuard.js` en las 6 colas e invocarlo al finalizar correctamente cada uno de los 4 métodos públicos (`enqueue`, `remove`, `markConflict`, `clear`), evitando emitir dentro del helper interno `put()` de `DexAuditOfflineQueue.js` y `UsageWearOfflineQueue.js`.

- [ ] **Step 4: Run verification tests**

Run: `node tests/unit/FieldOfflineQueueEventEmissionTest.mjs && node tests/unit/eva_dts_offline_queue.test.mjs && node tests/unit/usage_wear_offline_queue.test.mjs`  
(En PowerShell 5.1 encadenar con `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`).  
Expected: PASS (0 fallos). Nota: las suites `eva_dts_offline_queue` y `usage_wear_offline_queue` todavía esperan `v50` en `sw.js` hasta Task 4, así que siguen verdes en este paso.

- [ ] **Step 5: Commit**

```bash
git add public/assets/js/utils/RestockVisitOfflineQueue.js public/assets/js/utils/CashCollectionOfflineQueue.js public/assets/js/utils/RestockerIncidentOfflineQueue.js public/assets/js/utils/RestockRouteOverrideOfflineQueue.js public/assets/js/utils/DexAuditOfflineQueue.js public/assets/js/utils/UsageWearOfflineQueue.js tests/unit/FieldOfflineQueueEventEmissionTest.mjs
git commit -m "feat(offline): emit queue change events from restocker and shared queues"
```

---

### Task 3: Integración de la guardia en `AppNavbar.js`

**Files:**
- Modify: `public/assets/js/components/AppNavbar.js`
- Test: `tests/unit/AppNavbarFieldLogoutGuardTest.mjs`

**Interfaces:**
- Consumes: `FieldOfflineQueueGuard` desde `public/assets/js/utils/FieldOfflineQueueGuard.js`.
- Produces: badge y bloqueo reactivos en `AppNavbar.js` para `RESTOCKER` y `TECHNICIAN`, limpieza por rol en salida limpia, y `watch` sobre `fieldSessionKey`.

- [ ] **Step 1: Write the failing test** (`tests/unit/AppNavbarFieldLogoutGuardTest.mjs`)

Cubrir invocando métodos/computed/watch de `AppNavbar`:
- `RESTOCKER` con `total = 2` (`pending = 1, conflicts = 1`): `handleLogout()` mantiene `store.isAuthenticated === true`, emite `logout-blocked` con `{ total: 2, pending: 1, conflicts: 1 }` y fija `logoutBlockedMessage` sin botón de descarte.
- `RESTOCKER` con `total = 0`: `handleLogout()` cierra sesión, emite `logout` y llama `fieldQueueGuard.clearForRole('RESTOCKER', 7)`.
- `TECHNICIAN` con `total = 1`: bloquea salida y emite `logout-blocked`.
- `TECHNICIAN` con `total = 0`: cierra sesión y llama `fieldQueueGuard.clearForRole('TECHNICIAN', 2)`.
- **Review Focus #1:** el watcher `AppNavbar.watch.fieldSessionKey` limpia `logoutBlockedMessage` y llama `refreshOfflineQueue()`.
- **Review Focus #4:** un mock mínimo estilo M24 sin `fieldQueueGuard` sigue usando `offlineStorage.clearTechnician(userId)`.
- **Review Focus #5:** si una primera llamada a `refreshOfflineQueue()` resuelve después de una segunda (o tras cambio a `COORDINATOR`), el resultado obsoleto no sobrescribe `offlineQueue`.
- El template muestra `data-testid="navbar-offline-queue-badge"` para `isTechnicianSession || isRestockerSession`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node tests/unit/AppNavbarFieldLogoutGuardTest.mjs`  
Expected: FAIL (`RESTOCKER` no está bloqueado y no existe `fieldSessionKey`).

- [ ] **Step 3: Update `public/assets/js/components/AppNavbar.js`**

Aplicar los cambios exactos de §4 del contrato técnico: import de `FieldOfflineQueueGuard`, `fieldQueueGuard` y `offlineRefreshGeneration` en `data()`, `fieldSessionKey` en `computed`, `watch.fieldSessionKey`, `refreshOfflineQueue()` con guarda generacional, `handleLogout()` unificado síncrono con fallback M24 y visibilidad del badge para ambos roles de campo.

- [ ] **Step 4: Run verification tests**

Run:
- `node tests/unit/AppNavbarFieldLogoutGuardTest.mjs`
- `node tests/unit/OfflineStorageAndSyncManagerTest.mjs`
Expected: PASS (ambas suites en verde, incluyendo §7.1–7.5 intactos).

- [ ] **Step 5: Commit**

```bash
git add public/assets/js/components/AppNavbar.js tests/unit/AppNavbarFieldLogoutGuardTest.mjs
git commit -m "feat(navbar): guard logout across all field offline queues"
```

---

### Task 4: Service Worker `v51`, sincronización de suites y verificación global

**Files:**
- Modify: `public/sw.js`
- Modify: las 10 suites listadas en §5 de `field_offline_logout_guard_contract.md`:
  - `tests/frontend/batch_recall_modals.test.mjs`
  - `tests/frontend/coordinator_product_loading_tab.test.mjs`
  - `tests/frontend/restocker_route_view.test.mjs`
  - `tests/frontend/restocking_bi_tab.test.mjs`
  - `tests/frontend/site_service_history_tab.test.mjs`
  - `tests/frontend/unit_economics_bi_tab.test.mjs`
  - `tests/unit/eva_dts_offline_queue.test.mjs`
  - `tests/unit/N8nChatScopeTest.mjs`
  - `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`
  - `tests/unit/usage_wear_offline_queue.test.mjs`

**Interfaces:**
- Consumes: `public/assets/js/utils/FieldOfflineQueueGuard.js` (Task 1).
- Produces: App Shell `vendguard-app-shell-v51` con el nuevo módulo precacheado y las 10 suites alineadas.

- [ ] **Step 1: Update `public/sw.js`**

Subir `CACHE_NAME` a `'vendguard-app-shell-v51'` y añadir `'/assets/js/utils/FieldOfflineQueueGuard.js'` en `APP_SHELL_ASSETS` (junto al resto de utilidades).

- [ ] **Step 2: Run the SW guard to confirm mismatch on old suites**

Run: `node tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`  
Expected: FAIL por esperar `vendguard-app-shell-v50`.

- [ ] **Step 3: Sync the 10 SW suites to `vendguard-app-shell-v51`**

Reemplazar únicamente la aserción `vendguard-app-shell-v50` → `vendguard-app-shell-v51` en las 10 suites enumeradas. **No tocar `tests/unit/GlobalUiZeroEmojiGuardTest.mjs`.**

- [ ] **Step 4: Run all SW, design, emoji and full suite checks**

Run:
- `node tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`
- `node tests/unit/DesignTokenDebtRatchetTest.mjs`
- `node tests/unit/GlobalUiZeroEmojiGuardTest.mjs`
- Las 9 suites SW restantes.
- `php tests/run_all.php` (si `DocMetricsGuard` reporta las 3 nuevas suites y sus aserciones, actualizar README y `docs/features_pendientes.md` en el cierre).
Expected: PASS (0 fallos).

- [ ] **Step 5: Commit**

```bash
git add public/sw.js tests/frontend/batch_recall_modals.test.mjs tests/frontend/coordinator_product_loading_tab.test.mjs tests/frontend/restocker_route_view.test.mjs tests/frontend/restocking_bi_tab.test.mjs tests/frontend/site_service_history_tab.test.mjs tests/frontend/unit_economics_bi_tab.test.mjs tests/unit/eva_dts_offline_queue.test.mjs tests/unit/N8nChatScopeTest.mjs tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs tests/unit/usage_wear_offline_queue.test.mjs
git commit -m "chore(pwa): precache FieldOfflineQueueGuard in app shell v51"
```

---

## Self-Review Checklist

- **Cobertura spec ↔ tareas:** `EARS-51.1` → Tasks 1, 2, 3; `EARS-51.2` → Task 3; `EARS-51.3` → Tasks 1, 3; `EARS-51.4` → Tasks 1, 3; `EARS-51.5` → Task 3; `EARS-51.6` → Task 4.
- **Consistencia de firmas:** `FIELD_OFFLINE_QUEUE_EVENT`, `emitOfflineQueueChange`, `createDefaultFieldQueueAdapters`, `FieldOfflineQueueGuard.summarize(role, userId)` y `clearForRole(role, userId)` coinciden entre contrato y tareas.
- **Review Focus completo:** los 5 modos de fallo están mapeados a pruebas explícitas en Tasks 1, 2 y 3.
- **Proporción:** plan conciso, sin volcar implementaciones completas que el contrato ya determina.
