# ESPECIFICACIÓN FUNCIONAL: GUARDIA DE CIERRE DE SESIÓN OFFLINE PARA ROLES DE CAMPO (`Q4`)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)  
**Módulo:** 51 · Guardia de Cierre de Sesión Offline para Roles de Campo (`Q4` · Fase A post-M50)  
**Documento Espejo:** `specs/functional/field_offline_logout_guard_spec.md` (canónico en [spec.md](../51-field-offline-logout-guard/spec.md))  
**Contrato Técnico Asociado:** [field_offline_logout_guard_contract.md](../technical/field_offline_logout_guard_contract.md)  
**Plan de Implementación:** [plan.md](../51-field-offline-logout-guard/plan.md)  
**Estado:** Aprobada por el Product Owner (2026-12-24 · Puerta SDD Fase 2 superada)  
**Fecha:** 2026-12-24  
**Origen:** Pendiente `Q4` del cierre de M48 en [features_pendientes.md](../../docs/features_pendientes.md) y Fase A de [roadmap_post_m50_pendientes.md](../../docs/roadmap_post_m50_pendientes.md).

**Alineación Constitucional:**
- **Art. I (Supremacía SDD):** ninguna línea de código productivo (`public/`) ni de prueba (`tests/`) se modifica antes de aprobar esta especificación y su contrato técnico (Puerta SDD Fase 2). Cero simulaciones en rutas reales.
- **Art. II (Precaución y prioridad sanitaria):** preserva sin cambios los avisos, precintos y retenciones sanitarias existentes en las colas locales de campo.
- **Art. III (Inviolabilidad de datos y trazabilidad):** prohíbe descartar operaciones offline pendientes o en conflicto al cerrar sesión; la guardia bloquea la salida hasta sincronizar o volcar conflictos desde la ruta.
- **Art. IV (Minimalismo tecnológico):** cero DDL, cero backend PHP (`src/`), cero dependencias externas, cero literales hex y cero emojis UI. Todo se implementa en JavaScript ES Modules nativo sobre Vue 3.
- **Art. V (Reglas de negocio y privacidad):** al cerrar sesión con la bandeja vacía (`total === 0`), se limpia la copia local del operario en todas las colas de su rol (incluidos los `route_snapshots` del Reponedor) para proteger dispositivos compartidos (Art. V.4).
- **Art. VI (Anti-feature creep):** alcance estrictamente acotado a la guardia de cierre de sesión offline en `AppNavbar.js` y la emisión de eventos en las 6 colas existentes. El asistente de chat n8n (`H-50-QA-01`) se trata en una iteración independiente.
- **Art. VII (Enmienda constitucional):** esta especificación respeta íntegramente `constitution.md`.

---

## 1. Contexto y Problema

En el Módulo 24 (`24-offline-pwa`), `AppNavbar.js` incorporó una guardia de cierre de sesión (`Salir`) para el Técnico de Ruta (`TECHNICIAN`) que vigila únicamente `OfflineStorage` (`vendguard_offline_v1`): muestra un distintivo con el recuento de operaciones vivas, bloquea el cierre si hay pendientes o conflictos, y limpia la copia local cuando la bandeja está vacía.

Sin embargo, el Reponedor (`RESTOCKER`) opera hoy con **6 colas offline** aisladas por `restocker_id` en bases `IndexedDB` separadas sin ninguna protección al pulsar `Salir`:
1. `RestockVisitOfflineQueue` (M34)
2. `CashCollectionOfflineQueue` (M35)
3. `RestockerIncidentOfflineQueue` (M36)
4. `RestockRouteOverrideOfflineQueue` (M37, incluye `route_snapshots`)
5. `DexAuditOfflineQueue` (M39, compartida con `TECHNICIAN`)
6. `UsageWearOfflineQueue` (M40, compartida con `TECHNICIAN`)

Además, ninguna de las 6 colas emite hoy el evento nativo `vendguard:offline-queue-change` (`OFFLINE_QUEUE_EVENT`), y el Técnico tampoco tiene protegidas sus mutaciones en `DexAuditOfflineQueue` ni `UsageWearOfflineQueue`.

---

## 2. Alcance Aprobado (Opción B + Enfoque 1)

| Rol | Colas vigiladas y limpiadas en cierre limpio | Comportamiento |
| :--- | :--- | :--- |
| **`RESTOCKER`** | Las 6 colas offline del Reponedor (`RestockVisit`, `CashCollection`, `RestockerIncident`, `RestockRouteOverride`, `DexAudit`, `UsageWear`). | Badge reactivo en vivo, bloqueo de `Salir` con `total > 0` y limpieza por `userId` (incluidos `route_snapshots`) con `total === 0`. |
| **`TECHNICIAN`** | `OfflineStorage` (M24) + `DexAuditOfflineQueue` (M39) + `UsageWearOfflineQueue` (M40). | Misma guardia unificada preservando compatibilidad síncrona con las pruebas M24 existentes. |
| **`COORDINATOR`** | Ninguna. | Sin bloqueo ni consultas `IndexedDB`. |
| **Responsable de Sede** | Ninguna. | Sin bloqueo ni consultas `IndexedDB`. |

Enfoque de implementación seleccionado: **agregador `FieldOfflineQueueGuard.js` + emisión de `OFFLINE_QUEUE_EVENT` desde las 6 colas**, manteniendo `handleLogout()` síncrono en `AppNavbar.js`.

---

## 3. Requisitos Funcionales (EARS)

- **`EARS-51.1` (Badge reactivo en vivo):** Mientras la sesión activa pertenezca a `TECHNICIAN` o `RESTOCKER` y exista al menos una operación en estado `PENDING`, `SYNCING` o `CONFLICT` en cualquiera de las colas correspondientes a su rol, `AppNavbar` deberá mostrar junto al botón `Salir` el badge (`data-testid="navbar-offline-queue-badge"`) con el total acumulado, actualizado en vivo al recibir el evento nativo `vendguard:offline-queue-change` (`OFFLINE_QUEUE_EVENT`), al montar el componente, al cambiar la sesión activa de campo sin recargar página y ante eventos `online`/`offline`.
- **`EARS-51.2` (Bloqueo de salida sin descarte):** Si un operario de campo (`TECHNICIAN` o `RESTOCKER`) pulsa `Salir` con `total > 0`, `AppNavbar` deberá impedir el cierre de sesión, conservar `store.state.token`, emitir `logout-blocked` con `{ total, pending, conflicts }` y mostrar la alerta `role="alert"` (`data-testid="navbar-offline-logout-blocked"`) con el desglose exacto de pendientes y conflictos, sin ofrecer ningún botón para descartar operaciones ni forzar la salida (Art. III).
- **`EARS-51.3` (Limpieza de copia local en salida limpia):** Si un operario de campo pulsa `Salir` con `total === 0`, `AppNavbar` deberá cerrar la sesión inmediatamente e invocar en segundo plano (sin bloquear la transición de cierre) la limpieza aislada por usuario (`clear(userId)` / `clearTechnician(userId)`) sobre todas las colas de su rol —incluidos los `route_snapshots` de `RestockRouteOverrideOfflineQueue`— para dejar el dispositivo compartido limpio (Art. V.4).
- **`EARS-51.4` (Resiliencia ante fallo parcial y anti-carrera):** Si una cola individual falla al abrir o leer `IndexedDB`, el agregador deberá degradar únicamente esa cola a `0` (`Promise.allSettled`) sin impedir la lectura ni el bloqueo aportado por el resto de colas. Asimismo, toda lectura asíncrona obsoleta tras un cambio de usuario o cierre de sesión no deberá sobrescribir el estado vigente de `AppNavbar`.
- **`EARS-51.5` (Compatibilidad M24):** `AppNavbar.methods.handleLogout()` deberá conservar ejecución síncrona y compatibilidad total con las pruebas unitarias existentes de `OfflineStorageAndSyncManagerTest.mjs` (§7.1–7.5).
- **`EARS-51.6` (App Shell PWA):** El nuevo módulo `public/assets/js/utils/FieldOfflineQueueGuard.js` deberá registrarse en `APP_SHELL_ASSETS` dentro de `public/sw.js`, elevando la versión de caché de `vendguard-app-shell-v50` a `vendguard-app-shell-v51`, y sincronizando las 10 suites de verificación de Service Worker vigentes.

---

## 4. Exclusiones Explícitas (Non-Goals)

- No modificar backend PHP (`src/`), rutas REST ni esquema de base de datos (0 DDL).
- No alterar esquemas `IndexedDB`, contratos de almacenamiento ni lógica de `replay` / `dumpConflict` de las 6 colas existentes.
- No añadir un botón de «descartar y salir igualmente» (prohibido por Art. III).
- No interceptar ni alterar el selector de perfil de demostración (`switchView` en `public/assets/js/app.js`).
- No abordar el asistente de chat n8n (`H-50-QA-01`), que tendrá su propia iteración independiente dentro de la Fase A.

---

## 5. Criterios de Aceptación

| ID | Requisito | Criterio verificable |
| :--- | :--- | :--- |
| **CA-01** | `EARS-51.1` | `FieldOfflineQueueGuard.summarize()` suma correctamente `PENDING`, `SYNCING` y `CONFLICT` para `TECHNICIAN` (3 fuentes) y `RESTOCKER` (6 fuentes), y devuelve ceros para `COORDINATOR`, sede o `userId` inválido. |
| **CA-02** | `EARS-51.1` | Las 6 colas despachan `vendguard:offline-queue-change` tras completar `enqueue`, `remove`, `markConflict` y `clear`, sin lanzar errores en entornos sin `CustomEvent` (Node.js). |
| **CA-03** | `EARS-51.1` | Iniciar sesión como `TECHNICIAN` o `RESTOCKER` tras el montaje de `AppNavbar` dispara el refresco inmediato de colas sin recargar la página. |
| **CA-04** | `EARS-51.2` | Pulsar `Salir` con `total > 0` en `RESTOCKER` o `TECHNICIAN` mantiene la sesión abierta, emite `logout-blocked` con `{ total, pending, conflicts }` y muestra la alerta sin acción de descarte. |
| **CA-05** | `EARS-51.3` | Pulsar `Salir` con `total === 0` cierra la sesión al instante e invoca la limpieza por `userId` en todas las colas del rol (incluyendo `route_snapshots` del Reponedor). |
| **CA-06** | `EARS-51.4` | Un rechazo en una cola concreta no bloquea el recuento del resto, y una promesa obsoleta resuelta tras cambiar de sesión o cerrar sesión es descartada. |
| **CA-07** | `EARS-51.5` | `OfflineStorageAndSyncManagerTest.mjs` (§7.1–7.5) pasa íntegro sin modificar sus mocks históricos. |
| **CA-08** | `EARS-51.6` | `public/sw.js` precachea `FieldOfflineQueueGuard.js` con `vendguard-app-shell-v51` y las 10 suites SW vigentes pasan en verde, junto con las guardas de tokens y emojis. |
