# CONTRATO TÉCNICO: REDISEÑO MOBILE-FIRST «ESTUDIO CÁLIDO» DEL REPONEDOR DE RUTA (MÓDULO 48)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)
**Módulo:** 48 · Rediseño Editorial Mobile-First «Estudio Cálido» del Reponedor de Ruta (Oleada 4)
**Especificación Funcional:** [`specs/48-ui-redesign-estudio-calido-restocker-mobile/spec.md`](../48-ui-redesign-estudio-calido-restocker-mobile/spec.md)
**Versión:** 1.2 · Cierre Integral de Desambiguación (`Q1`–`Q6`) y Auditoría QA Profunda (`QA-1`–`QA-15`, `K1`–`K3`) — Aprobada por el Product Owner (2026-12-20 · Puerta SDD Fase 2 superada)
**Fecha:** Diciembre 2026

---

## 1. Contrato del Shell Móvil de Una Mano, Cabecera Compacta, Barra Inferior y Adaptación `>= 768 px`

### 1.0. Consolidación de Cáscara Global (`app.js` + `AppNavbar.js`, `QA-12`)
* **State A (Reponedor no autenticado):** `app.js` mantiene visibles `AppNavbar.js` y `.vg-profile-bar` para alternar entre los 4 perfiles demo.
* **State B (Reponedor autenticado):** `app.js` incorpora `isRestockerAuthenticated` (`Boolean(store.state.user && store.state.user.role === 'RESTOCKER' && store.state.token)`) y oculta `.vg-profile-bar` cuando `currentView === 'restocker' && isRestockerAuthenticated`, reutilizando la propagación de `currentView`, `showCredentialsGuide`, `@switch-view` y `@toggle-credentials` ya establecida en M46/M47.
* **`AppNavbar.js`:**
  * Incorpora `isRestockerSession` (`Boolean(store.state.user && store.state.user.role === 'RESTOCKER')`), añade la clase `'vg-navbar--restocker-session': isRestockerSession` al `<header>` y corrige `roleLabel` para devolver `'Reponedor'` en lugar del literal crudo `'RESTOCKER'`.
  * Añade `isRestockerSession` a la condición del selector compacto (`(isSiteSession && location) || isTechnicianSession || isRestockerSession`).
  * `styles.css` replica bajo `.vg-navbar--restocker-session` las mismas reglas de compactación a `<= 640 px` que `.vg-navbar--technician-session` (L4935–4976: *Credenciales demo* y *Ayuda* a solo icono `>= 44 px`, `profile-view-select` con `min-width: 0; flex: 1 1 0;`, `0` overflow a `360 px`).
  * Conserva intacta la rama `v-else-if="user"` con `.vg-navbar__session` para cumplir `MobileShellLayoutGuardTest.mjs` §1.2 y §1.15 (`QA-9`).
  * **Guardia de cierre de sesión (`Q4`):** `AppNavbar.js` **no** añade lectura ni bloqueo de `Salir` sobre las 6 colas offline del Reponedor en M48 (*Non-Goal* explícito; queda registrada como mejora pendiente en `docs/features_pendientes.md`).
  * `quickGuideUrl` para `RESTOCKER` apunta a `/docs/guia_rapida_por_rol_a4.html` (sin modificar el HTML estático, *Non-Goal #4*).

### 1.1. Estado de Navegación (`activeSection`), Login State A y Jerarquía DOM
* **`activeSection` en `RestockerRouteView.js`:** admite `'route' | 'van' | 'l1' | 'more'` (arranca en `'route'`).
* **Login State A (`!isAuthenticated`):** contenedor centrado dentro de `.vg-restock-shell`, tarjeta editorial `--color-surface-card`, borde `1px solid var(--color-hairline)`, radio `--radius-card` (`12px`), emblema `--color-primary` (`#3e5673`) con `<VgIcon name="truck" size="lg" />`, campos `.vg-input` `>= 16px` en móvil (`height >= 44px`), error inline con `--color-error-*` y botón `.vg-btn.vg-btn-lg.vg-btn-primary.w-100` (`>= 48px`).
* **Estado B autenticado — Jerarquía DOM en `<template>` (respetando `QA-2` / `H-41-UI-05` y `K3`):**
  1. **Cabecera compacta (`.vg-restock-header`, `data-testid="restocker-header"`, `~62px`, `flex-wrap: nowrap`):**
     * Identidad: nombre truncado con elipsis (`min-width: 0`) + `data-testid="restocker-operator-code"` (`tabular-nums`, `QA-9`).
     * Acciones (`flex: 0 0 auto`, `gap: 6px`, botones `vg-btn` `>= 44×44px` via CSS):
       * **Turno (`data-testid="btn-restock-shift-pill"`):** si `shiftStatus === 'OFF_SHIFT'`, CTA directo `Iniciar turno`; si `ON_SHIFT` o `MEAL_BREAK`, píldora compacta con indicador semántico + `todayEffectiveFormatted` (`tabular-nums`) que abre `restock-shift-sheet`.
       * **Offline unificado (`data-testid="btn-restock-offline-pill"`):** `<VgIcon>` (`wifi` / `wifi-off` / `refresh-cw`) + contador total `tabular-nums` de las 6 colas cuando `totalOfflineCount > 0`; abre `restock-offline-sheet`.
       * **Actualizar (`data-testid="btn-refresh-restocker-route"`, `aria-label="Actualizar ruta"`):** `<VgIcon name="refresh-cw" size="sm" />`, invoca `loadMyRoute()`.
  2. **Sheet `Turno` (`data-testid="restock-shift-sheet"`, `z-index: 80`, posicionado aquí en `<template>` por `QA-2`):**
     * Contiene `<section data-testid="restocker-shift-bar">`, `restocker-today-summary`, los 4 botones de jornada (`btn-start-shift`, `btn-pause-meal`, `btn-resume-shift`, `btn-close-shift`), `Mis Horas` (`btn-open-my-hours`) y zonas asignadas (`zone-badge-primary`, `zone-badge-backup`). Cuando `activeSheet !== 'shift'`, no se renderiza (`0 px`), cumpliendo a la vez la cabecera `~62 px` y el orden fuente `restocker-header` < `restocker-shift-bar` < `restocker-batch-recall-banner` (`QA-2`, `restocker_route_view.test.mjs` L532/L541). *(Alternativa segura si una suite de montaje busca el nodo siempre en DOM: `v-show="activeSheet === 'shift'"` con el backdrop oculto, ocupando igualmente `0 px`.)*
  3. **Banners de estado y alertas sanitarias Art. II transversales (por encima de las 4 pestañas, `K3`, `QA-15`):**
     * `restocker-shift-error`, `restocker-shift-feedback`, `restocker-loading-feedback` y `restocker-loading-error` visibles arriba aunque `restock-shift-sheet` esté cerrado (`QA-15`).
     * `restocker-batch-recall-banner` (única ocurrencia en el `<template>`, `QA-2`): visible en las 4 pestañas cuando `hasPendingBatchRecalls || batchRecallResult`, con `btn-route-batch-recall-van` y `btn-open-batch-recall-act` accesibles en un toque.
     * `restocker-route-expired-van-alert`: aviso compacto carmesí visible cuando `hasExpiredVanLots && activeSection !== 'van'`, con botón `Ir a Furgoneta`.
  4. **Pestaña `Furgoneta` (`v-show="activeSection === 'van'"`, antes de `Ruta` en `<template>` por `QA-2`):**
     * `restocker-active-loading-order` (despachada → `btn-confirm-loading-order` 1-toque; confirmada → `btn-open-reconcile-loading`).
     * `restocker-van-stock` con `restocker-van-stock-expired-alert`, KPIs `tabular-nums` y listado de lotes FEFO sin costes económicos (Art. V.4).
     * `restocker-last-reconciled-order` en solo lectura.
  5. **Pestaña `Ruta` (`v-show="activeSection === 'route'"`):**
     * Aviso informativo (`data-testid="restocker-route-dispatched-order-alert"`) cuando `activeLoadingOrderIsDispatched` es verdadero, mostrando código de orden y temperatura de salida de cámara; su CTA **`Revisar y confirmar carga`** cambia a `activeSection = 'van'` (`Furgoneta`) para revisar los lotes antes de pulsar el único botón `btn-confirm-loading-order` (`Q2`).
     * Tira rápida `.vg-restock-filter-strip` (`min-height: 44px`, `overflow-x: auto`): `btn-open-restocker-route-map` (`<VgIcon name="map" size="sm" />` + `Mapa`) y chips de filtro `Todas`, `FEFO`, `L1`, `Cadencia` (`routeBlockFilter` arranca en `'all'`). Si un filtro activo devuelve `0` paradas existiendo paradas en otros bloques, muestra `.vg-empty-state` con botón **`Ver todas las paradas`** (`Q6`).
     * **Refresco no destructivo (`Q6`):** *skeletons* (`.vg-skeleton-card`) únicamente cuando `isLoading && !routePlan && !routeSnapshotRestored`. En refrescos posteriores (`loadMyRoute()`) se preservan `activeSection`, `routeBlockFilter` y las paradas visibles; un error de servidor (no offline) pinta un banner inline `--color-error-*` con `Reintentar`.
     * `restocker-route-base`: los 3 bloques (`FEFO_SANITARY`, `DEMAND_L1_STOCKOUT`, `SCHEDULED_CADENCE`) filtrados según `routeBlockFilter` (`'all'` muestra los 3 bloques completos; `'fefo' | 'l1' | 'cadence'` filtran sin alterar el orden de dominio devuelto por backend).
     * Acordeones `<details>` de `Completadas hoy`, `Omitidas` y `Bloqueadas` al pie de la ruta.
  6. **Pestaña `L1 / Máquinas` (`v-show="activeSection === 'l1'"`):**
     * `restocker-machines` con las tarjetas de máquina del parque de sus zonas usando el mismo patrón `Visitar` (`48px`, `:disabled="!machineCanRestock(machine)"` + `restocker-machine-block-reason`, `QA-14`) + `••• Más` (`44px`), preservando `restocker-machine-pending-refunds` y `:data-pending-refunds-count` (`QA-14`), y con `btn-open-l1-incidents` desplazando con `scrollIntoView` hacia `#restocker-l1-incidents` (`QA-13`).
     * `#restocker-l1-incidents` (`restocker-l1-incidents`) presentado visualmente **arriba** mediante orden CSS (`display: flex; flex-direction: column-reverse;` o orden visual flex `order: -1`) para mantener a la vez la prioridad visual de L1 arriba y el orden fuente `restocker-machines` < `restocker-l1-incidents` si alguna prueba dependiera de él.
  7. **Pestaña `Más` (`v-show="activeSection === 'more'"`):**
     * `restocker-recent-visits` (últimas 5 visitas, conservando `restocker-offline-visit-queue`, `btn-sync-visits`, `btn-archive-visit-conflict` y `'Archivar Conflicto Offline en Auditoría'` por `QA-14`).
     * `restocker-cash-history` (bolsas precintadas + acceso al recibo opaco de 9 campos `CASH_RECEIPT_FIELDS`, Art. V.4).
     * Acceso directo a `restock-offline-sheet` con resumen numérico de las 6 colas.
     * Acceso a `Mis Horas` (`btn-open-my-hours`), resumen de zonas asignadas (`zone-badge-primary`, `zone-badge-backup`) y enlace a la guía rápida A4.
  8. **Barra de navegación inferior fija en `< 768 px` (`.vg-restock-bottom-nav`, `min-height: 56px + env(safe-area-inset-bottom)`, `z-index: 60`):**
     * 4 botones `.vg-btn.vg-btn-ghost.vg-restock-bottom-nav__item` (cumpliendo `CoordinatorButtonVariantsGuardTest.mjs`, `QA-8`):
       1. `Ruta` (`data-testid="restocker-tab-route"`, `<VgIcon name="map" size="md" />` + `routePlanSummary.pending_stops_count` `tabular-nums`).
       2. `Furgoneta` (`data-testid="restocker-tab-van"`, `<VgIcon name="truck" size="md" />`, badge si `activeLoadingOrderIsDispatched || hasExpiredVanLots`).
       3. `L1 / Máq.` (`data-testid="restocker-tab-l1"`, `<VgIcon name="alert-triangle" size="md" />` + badge con `assignedL1Incidents.length`).
       4. `Más` (`data-testid="restocker-tab-more"`, `<VgIcon name="menu" size="md" />`).
  9. **Adaptación Tablet y Desktop (`@media (min-width: 768px)`):**
     * `.vg-restock-shell` pasa de `max-width: 500px` a `max-width: 720px` centrado y `padding-bottom: 24px`.
     * `.vg-restock-bottom-nav` deja de ser `position: fixed; bottom: 0` y se renderiza como barra superior de pestañas `.vg-btn-tab` / `.vg-btn-tab-active` encima del contenido (`QA-3`).

*Orden fuente de modales (`QA-14`):* Se preserva estrictamente en `<template>`: `restocker-cash-history` < `modal-restocker-planogram` < `modal-my-hours` y `modal-cash-collection` < `cash-reception-receipt-modal` < `modal-restock-visit` < `modal-reconcile-loading`.

---

## 2. Contrato de Tarjetas Podadas, Centro Offline Unificado, Pila LIFO y Visita In Situ (Opción A)

### 2.1. Anatomía de Parada y Máquina (`.vg-restock-stop-card` / `.vg-restock-machine-row`)
* **Cabecera de parada:** nombre de sede (`DM Sans`, `min-width: 0`), dirección (`overflow-wrap: anywhere`), badge de distancia (`tabular-nums`), badges (`FEFO`, `Sin GPS`, `Franja`, `SLA 24/7`) y botón directo **GPS** (`>= 44×44px`, `<VgIcon name="navigation" size="sm" />`) visible cuando `routeStopHasGps(stop)` es verdadero (construye/reutiliza `stop.navigation_url` o URL de Google Maps por coordenadas). Bloque de `restocker-route-stop-coincidence` si hay técnico SAT en sede.
* **Fila de máquina (en `Ruta` y en `L1 / Máquinas`):**
  * Identidad: `machine_code` + tipo de máquina + badges (`FEFO`, `Lote vencido`, `L1`, `qty=0`, `Desvío`, `triggers`, `sanitary_status`).
  * Barra primaria (`min-height: 48px`, `gap: 8px`): CTA dominante `.vg-btn.vg-btn-primary.vg-restock-cta-primary` **`Visitar`** (`data-testid="btn-route-start-visit"` en Ruta / `data-testid="btn-start-visit"` en Parque con `:disabled="!machineCanRestock(machine)"`) + botón secundario `.vg-btn.vg-btn-secondary.vg-btn-icon.vg-restock-more-btn` **`••• Más`** (`data-testid="btn-route-stop-more"` en Ruta / `data-testid="btn-machine-more"` en Parque, `>= 44×44px`, `<VgIcon name="more-horizontal" size="sm" />`).
  * **Puerta sanitaria Art. II:** cuando `batchRecallTargetsForMachine(machine.machine_id).length > 0`, el aviso `batch-recall-prior-quarantine-warning` (si aplica) y el botón `btn-route-execute-batch-recall` (`vg-btn-ghost-danger`) permanecen **siempre visibles en la tarjeta**, jamás escondidos en `••• Más`.

### 2.2. Bottom Sheets Contextuales (`restock-stop-more-sheet`, `restock-shift-sheet`, `restock-offline-sheet`)
* **Unicidad:** se mantiene una sola propiedad `activeSheet` (`null | 'more' | 'shift' | 'offline'`) en `z-index: 80` para garantizar como máximo un sheet contextual visible a la vez.
* **`restock-stop-more-sheet` (`QA-13`):** recibe `moreSheetContext = { machine, stop }`. Lista vertical de botones `.vg-btn.vg-btn-secondary.vg-restock-sheet-action` (`min-height: 48px`):
  * `Auditoría EVA-DTS (.dex)` (`:data-testid="moreSheetContext.stop ? 'btn-route-open-dex' : 'btn-open-dex-audit'"`).
  * `Ver planograma` (`data-testid="btn-open-planogram"`, `@click="openPlanogram(moreSheetContext.machine)"`, `QA-10`).
  * `Recaudar / cargar cambio` (`data-testid="btn-quick-cash-collection"`).
  * `Lectura contador de ciclos` (`data-testid="btn-usage-reading"`).
  * `Omitir parada hoy` (`data-testid="btn-route-skip-stop"`, solo cuando `moreSheetContext.stop` existe).
  * `Escalar avería al SAT` (`data-testid="btn-escalate-machine-to-sat"`).
  * *Máquinas bloqueadas (`!machineCanRestock(machine)`):* `Planograma`, `.dex` y `Escalar al SAT` permanecen siempre habilitados.
* **`restock-shift-sheet`:** aloja `restocker-shift-bar`, `restocker-today-summary`, reloj vivo `tabular-nums`, botones de jornada (`btn-start-shift`, `btn-pause-meal`, `btn-resume-shift`, `btn-close-shift`), `Mis Horas` (`btn-open-my-hours`) y zonas asignadas (`zone-badge-primary`, `zone-badge-backup`).
* **`restock-offline-sheet`:** agrega sin tocar ningún módulo JS de cola:
  1. `RestockVisitOfflineQueue` (`pendingVisitCount`, `conflictVisitCount`, `syncPendingVisits`, `archiveVisitConflict`).
  2. `CashCollectionOfflineQueue` (`pendingCashCount`, `conflictCashCount`, `syncPendingCashCollections`, `archiveCashConflict`).
  3. `RestockerIncidentOfflineQueue` (`pendingIncidentCount`, `conflictIncidentCount`, `syncPendingIncidentMutations`, `archiveIncidentConflict`).
  4. `RestockRouteOverrideOfflineQueue` (`pendingRouteOverrideCount`, `routeOverrideConflictCount`, `syncPendingRouteOverrides`, `archiveRouteOverrideConflict`).
  5. `DexAuditOfflineQueue` (`pendingDexMutations`, `syncPendingDexAudits`).
  6. `UsageWearOfflineQueue` (`pendingUsageWearMutations`, `syncPendingUsageWear`).
  * Expone un botón primario **`Sincronizar todo`** (`data-testid="btn-sync-all-offline"`) con **drenaje tolerante a fallos parciales (`Q1`)**: ejecuta secuencialmente `visits → route_overrides` (respetando la precedencia existente) y continúa drenando las 4 colas independientes (`cash`, `incidents`, `dex`, `usage_wear`) aunque alguna falle o devuelva `409 Conflict`. Al finalizar, `restock-offline-sheet` permanece abierto mostrando el resumen por cola (sincronizadas, pendientes y conflictos listos para archivar) sin perder ningún dato.

### 2.3. Asistente de Visita In Situ — Opción A (`modal-restock-visit`)
* Geometría inline `.vg-restock-modal-sheet` (`92dvh`, `z-index: 90`), cabecera fija, cuerpo `overflow-y: auto; overscroll-behavior: contain`, pie pegado (`padding-bottom: calc(14px + env(safe-area-inset-bottom, 0px))`).
* **Cabecera fija:** título `Visita in situ · {{ visitMachine?.code }}`, subtítulo de modelo/sede, botón `Cerrar` (`btn-close-visit`) y acceso compacto `Importar .dex` (`btn-open-dex-from-visit`).
* **Bloque térmico Art. II (siempre arriba):** input `>= 16px` (`visit-cabin-temperature`) con techo sanitario visible. Cuando `visitThermalBreach` es verdadero, el banner `visit-thermal-breach` muestra copy humano (**«Aborto por rotura térmica (Art. II)»**, manteniendo `'ABORTED_THERMAL_BREACH'` en `visitMode` y payload JSON, `QA-10`), bloquea carga/retirada, oculta recaudación opcional (Art. II.2) y destaca el checkbox `visit-precautionary-seal`.
* **Filtro rápido de carriles (`visitSlotFilter`: `'all' | 'alerts'`, `Q3`):** arranca siempre en **`'all'` (`Todos`)** para mostrar todos los carriles al abrir. Cuando existan carriles con alerta FEFO o `qty_before === 0` (`N > 0`), muestra el chip **`Con alerta / vacíos (N)`** como atajo para filtrar sin perder los valores editados en `visitForm.items`; si tras operar el filtro queda en `0` carriles, ofrece un botón en 1 toque para volver a **`Todos`**.
* **Pie pegado:** resumen compacto `Cargadas` / `Retiradas` (`tabular-nums`) + fila de acción con `Cancelar` y CTA dominante `48px` (`data-testid="btn-submit-visit"`: *«Registrar visita»* o *«Abortar visita y precintar»*).

### 2.4. Escala `z-index`, Pila `Escape` LIFO y Clasificación de las 12 Hojas Móviles (`Q5`, `QA-12`, `QA-15`)

* **Escala `z-index` jerárquica (sin colisiones en hojas anidadas sobre Visita):**
  * `60`: Barra inferior fija `.vg-restock-bottom-nav`.
  * `80`: *Bottom sheets* contextuales (`restock-stop-more-sheet`, `restock-shift-sheet`, `restock-offline-sheet`).
  * `90`: Hojas base (`modal-restock-visit`, `modal-restocker-planogram`, `modal-reconcile-loading`, `restocker-l1-resolve-modal`, `restocker-route-skip-modal`, `modal-restocker-usage-reading`, `modal-my-hours`).
  * `95`: `modal-cash-collection` (anidable sobre Visita).
  * `96`: `cash-reception-receipt-modal` (recibo opaco 9 campos; `@media print` libre).
  * `97`: `restocker-escalate-modal` (anidable sobre Visita).
  * `98`: `restocker-dex-modal` (anidable sobre Visita).
* **Gestor único `Escape` en pila LIFO:** evalúa la hoja visible de mayor `z-index` (`dex` → `escalate` → `cashReceipt` → `cash` → `skipRoute` → `l1Resolve` → `reconcile` → `usageReading` → `visit` → `planogram` → `myHours` → `activeSheet`) y cierra **únicamente esa hoja** respetando su propio `!is*Dirty`, sin afectar a `modal-restock-visit` si permanece abierta debajo.
* **Política de cierre en los 8 formularios (`Q5`, `QA-15`):** tocar el backdrop o pulsar `Escape` queda bloqueado mientras el `is*Dirty` correspondiente sea `true`; pulsar explícitamente **`Cerrar`** o **`Cancelar`** cierra en 1 toque sin confirmación adicional ni `window.confirm()` (paridad exacta con M47 `Q4`/`QA-9`). Todo `is*Dirty` vuelve a `false` antes de cerrar tras un envío exitoso.

| Hoja / Modal | `data-testid` / Archivo | `z-index` | Tipo | Criterio `is*Dirty` / Comportamiento de Cierre (`Q5`, `QA-15`) |
| :--- | :--- | :---: | :--- | :--- |
| Planograma solo lectura | `modal-restocker-planogram` | `90` | Consulta | Cierre inmediato (backdrop / `Escape` / botón) |
| Recibo de Conserjería (9 campos, Art. V.4) | `cash-reception-receipt-modal` | `96` | Consulta | Cierre inmediato; `@media print` sin barra inferior ni recorte |
| Mis Horas | `modal-my-hours` | `90` | Consulta | Cierre inmediato |
| Mapa de mi ruta | `RestockerRouteMapModal.js` | `92` | Consulta | Cierre inmediato (conserva su propio trap/Escape `QA-4`) |
| Visita in situ (Opción A) | `modal-restock-visit` | `90` | Formulario | `isVisitDirty`: temp, precinto, foto, notas, higiene, `visitCashEnabled`, o algún carril con `qty_added/withdrawn > 0` o lote cambiado |
| Recaudación / cambio / conserjería | `modal-cash-collection` | `95` | Formulario | `isCashDirty`: precinto, contador, tubos > 0, reset, entrega > 0, conserje o notas |
| Liquidar cierre de furgoneta | `modal-reconcile-loading` | `90` | Formulario | `isReconcileDirty`: notas o cualquier línea distinta del valor inicial precargado |
| Resolver aviso L1 | `restocker-l1-resolve-modal` | `90` | Formulario | `isL1ResolveDirty`: causa, solución, diagnóstico o acción no vacíos |
| Escalar avería al SAT | `restocker-escalate-modal` | `97` | Formulario | `isEscalateDirty`: nota interna, foto o categoría cambiada respecto al valor inicial |
| Omitir parada hoy | `restocker-route-skip-modal` | `90` | Formulario | `isSkipRouteDirty`: `reason_text` no vacío o motivo distinto de `'LOCATION_CLOSED'` |
| Auditoría EVA-DTS `.dex` | `restocker-dex-modal` | `98` | Formulario | `isDexDirty`: `Boolean(dexFile || dexPreview)` |
| Lectura manual contador ciclos | `modal-restocker-usage-reading` | `90` | Formulario | `isUsageReadingDirty`: `counter_value !== ''`, `is_counter_reset` o `counter_reset_notes` no vacío |

---

## 3. Iconografía (`VgIcon.js` `66` sin cambios) y Limpieza de `RestockerRouteMapModal.js`

* `VgIcon.js` no sufre modificaciones: se reutilizan los **66 iconos** ya existentes (`map`, `navigation`, `truck`, `alert-triangle`, `menu`, `more-horizontal`, `refresh-cw`, `wifi`, `wifi-off`, `clock`, `play`, `pause-circle`, `square`, `shield-check`, `package`, `coins`, `clipboard`, `file-text`, `camera`, `check-circle`, `info`, `lock`, `book-open`, `x`, `plus`).
* **Mapeo de los 3 emojis UI en `RestockerRouteMapModal.js` (`QA-4`):**
  * L300: `🗺️ Mapa de mi ruta` → `<VgIcon name="map" size="sm" /> Mapa de mi ruta`
  * L389: `🚗 Abrir ruta completa en Google Maps` → `<VgIcon name="navigation" size="sm" /> Abrir ruta completa en Google Maps`
  * L430: `🧭 Navegar con GPS` → `<VgIcon name="navigation" size="sm" /> Navegar con GPS`
  * L365: se conserva el símbolo legal `©` de atribución OpenStreetMap (excluido explícitamente del patrón de emojis UI en `RestockerMobileZeroEmojiGuardTest.mjs`).
* **Tokens de color de parada en `RestockerRouteMapModal.js`:**
  * `has_fefo_alert` → `var(--color-chart-crimson)`
  * `active_l1_incident` → `var(--color-chart-ochre)`
  * `is_temporary_reassignment` → `var(--color-chart-slate)`
  * Cadencia ordinaria → `var(--color-chart-sage)`
* **Contratos preservados:** `vg-btn-ghost vg-btn-ghost-inverse`, `ref="routeMapCloseButton"`, `ref="routeMapDialog"`, `tabindex="-1"`, trap de foco y `Escape` (`restocker_route_planner_view.test.mjs` L620–623).

---

## 4. Primitivas CSS Reutilizadas y Clases Nuevas en `public/assets/css/styles.css`

* **Reutilización directa:** `.vg-card`, `.vg-btn*`, `.vg-input`, `.vg-select`, `.vg-textarea`, `.vg-alert*`, `.vg-badge*`, `.vg-empty-state*`, `.vg-modal-sheet-mobile`, `.vg-bottom-sheet*`, `.vg-skeleton*`.
* **Clases nuevas para Reponedor (con prefijo `.vg-restock-*`):**
  * `.vg-navbar--restocker-session`: replica las reglas de compactación `<= 640 px` de `.vg-navbar--technician-session` (L4935–4976) garantizando `0` overflow a `360 px` (`QA-12`).
  * `.vg-restock-shell`: `max-width: 500px; margin: 0 auto; padding: 0 12px calc(80px + env(safe-area-inset-bottom, 0px));` (en `@media (min-width: 768px)`: `max-width: 720px; padding-bottom: 24px;`).
  * `.vg-restock-header`: fila `flex-wrap: nowrap; align-items: center; justify-content: space-between; gap: 8px; min-height: 56px; padding: 8px 10px;` con identidad truncada (`min-width: 0`) y acciones `flex: 0 0 auto`.
  * `.vg-restock-bottom-nav`: barra fija inferior `< 768px` (`position: fixed; left: 0; right: 0; bottom: 0; z-index: 60; min-height: 56px; padding-bottom: env(safe-area-inset-bottom, 0px); background: var(--color-surface-card); border-top: 1px solid var(--color-hairline); display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));`). En `@media (min-width: 768px)` pasa a barra superior estática integrada con `.vg-btn-tab` / `.vg-btn-tab-active`.
  * `.vg-restock-filter-strip`: fila flex desplazable horizontal con `min-height: 44px; gap: 8px; touch-action: manipulation;`.
  * `.vg-restock-stop-card` / `.vg-restock-machine-row`: tarjetas `--radius-card` / `--radius-interactive`, borde hairline y acento lateral carmesí para paradas con alerta FEFO/retirada Art. II.
  * `.vg-restock-cta-primary` (`min-height: 48px; flex: 1 1 auto;`) y `.vg-restock-more-btn` (`min-width: 44px; min-height: 44px;`).
  * `.vg-restock-sheet-action` (`min-height: 48px; width: 100%; justify-content: flex-start;`).
  * `.vg-restock-modal-sheet` (`92dvh`, cabecera fija, cuerpo `overflow-y: auto; overscroll-behavior: contain;`, pie pegado con `safe-area-inset-bottom`) + modificadores de `z-index` (`.vg-restock-z-sheet: 80`, `.vg-restock-z-base: 90`, `.vg-restock-z-cash: 95`, `.vg-restock-z-receipt: 96`, `.vg-restock-z-escalate: 97`, `.vg-restock-z-dex: 98`).
  * Inputs móviles en `.vg-restock-shell` y `.vg-restock-modal-sheet` (`@media (max-width: 767px)`): `font-size: 16px` en `input`, `select`, `textarea` (evita auto-zoom en iOS Safari).
  * `@media print` (`QA-15`): oculta `.vg-restock-bottom-nav` y libera `position: static; max-height: none; overflow: visible;` en `[data-testid="cash-reception-receipt-modal"]` y su panel interno para imprimir íntegros los 9 campos.
  * **Compatibilidad `CoordinatorButtonVariantsGuardTest.mjs` (`QA-8`):** ningún `<button>` dentro de `RestockerRouteView.js` declara altura, ancho, relleno, borde, radio, fondo, color ni display en `style` o `:style`; toda la caja visual vive en estas clases de `styles.css`.

---

## 5. Inventario Exacto de Archivos por Bloques de Implementación

### 5.1. Bloque 1 — Caché SW, Cáscara Global, CSS Móvil y Shell de `RestockerRouteView.js`
| Archivo | Hex Iniciales | Emojis Iniciales | Meta M48 |
| :--- | :---: | :---: | :--- |
| `public/sw.js` | — | — | `CACHE_NAME = 'vendguard-app-shell-v48'` (`QA-1`, + 10 suites SW congeladas) |
| `public/assets/js/app.js` | 0 | 0 | Añadir `isRestockerAuthenticated` para ocultar `.vg-profile-bar` en sesión `RESTOCKER` autenticada |
| `public/assets/js/components/AppNavbar.js` | 0 | 0 | Añadir `isRestockerSession`, clase `.vg-navbar--restocker-session`, traducir `roleLabel` a `'Reponedor'` y compactar a `360px` preservando `.vg-navbar__session` (`QA-9`, `QA-12`) |
| `public/assets/css/styles.css` | — | — | Primitivas `.vg-restock-*`, `.vg-navbar--restocker-session`, barra inferior (`z-index: 60`), escala `z-index` (`80/90/95–98`), hojas `92dvh`, inputs `>= 16px`, `@media print` recibo y media query `>= 768px` (`0` hex nuevos) |
| `public/assets/js/components/RestockerRouteView.js` | 0 | 0 | Cabecera `~62px`, `restocker-shift-bar` en `restock-shift-sheet`, Art. II transversal sobre pestañas (`K3`), avisos turno/carga arriba (`QA-15`), 4 pestañas, aviso `DISPATCHED` → `Furgoneta` (`Q2`), tira de filtros (`Q6`), refresco no destructivo, tarjetas podadas y *bottom sheets* (`••• Más`, `Turno`, `Offline` unificado `Q1`) |

### 5.2. Bloque 2 — Hojas Móviles `92dvh`, Visita In Situ (Opción A) y `RestockerRouteMapModal.js`
| Archivo | Hex Iniciales | Emojis Iniciales | Meta M48 |
| :--- | :---: | :---: | :--- |
| `public/assets/js/components/RestockerRouteView.js` (modales) | 0 | 0 | Migrar los 11 modales inline a `.vg-restock-modal-sheet` (`92dvh`, escala `z-index` `90/95–98`, pila `Escape` LIFO), pie pegado, inputs `>= 16px`, Visita Opción A (`visitSlotFilter` `Q3`, copy humano térmico preservando `'ABORTED_THERMAL_BREACH'`), `is*Dirty` en los 8 formularios (`Q5`, `QA-15`) |
| `public/assets/js/components/RestockerRouteMapModal.js` | 0 | 3 UI (`🗺️`, `🚗`, `🧭`) | `0` emojis UI (`<VgIcon>`), colores `--color-chart-*`, hoja móvil `92dvh`, preservando `QA-4` |

### 5.3. Bloque 3 — Guardas, Actualización de Tests/Runners, Documentación y Certificación Chromium
* Nueva guarda `tests/unit/RestockerMobileZeroEmojiGuardTest.mjs`.
* Actualización de suites afectadas (`QA-1`, `QA-3`, `QA-5`, `QA-6`, `QA-7`, `QA-10`, `QA-14`).
* Actualización de `docs/design.md` (sección Oleada 4 / M48).
* Actualización de `docs/features_pendientes.md` registrando la guardia de cierre de sesión (`Salir`) en `AppNavbar.js` sobre las 6 colas del Reponedor como mejora pendiente de backlog (`Q4`).
* Nueva suite Chromium `tests/frontend/restocker_mobile_estudio_calido_layout_harness.html` + `tests/Support/RestockerMobileEstudioCalidoLayoutBrowserRunner.mjs` + `tests/integration/RestockerMobileEstudioCalidoLayoutBrowserTest.php` (`360×800`, `768×1024`, `1280×720`, `1440×900`).
* Ejecución de `php tests/run_all.php` al `100 %` en verde y creación de `specs/48-ui-redesign-estudio-calido-restocker-mobile/traceability-matrix.md`.

### 5.4. Componentes Compartidos ya Limpios (2 archivos — solo verificación de integración)
`BatchRecallExecutionModal.js` (`0` hex, `0` emojis) y `SanitarySpoilageOfficialActModal.js` (`0` hex, `0` emojis).

---

## 6. Matriz de Guardas, Pruebas Existentes Afectadas (`QA-1`–`QA-15`) y Certificación Chromium

| Suite / Artefacto | Acción en M48 | Motivo / Referencia |
| :--- | :--- | :--- |
| `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` + **9 suites congeladas SW** (`eva_dts_offline_queue`, `N8nChatScopeTest`, `usage_wear_offline_queue`, `batch_recall_modals`, `coordinator_product_loading_tab`, `restocker_route_view`, `restocking_bi_tab`, `site_service_history_tab`, `unit_economics_bi_tab`) | **Actualizar** en `T-M48-01` | `vendguard-app-shell-v47` → `v48` (`QA-1`). |
| `tests/unit/UIComponentsTest.mjs` | **Actualizar** en `T-M48-02` | `isRestockerAuthenticated`, `isRestockerSession`, `.vg-navbar--restocker-session` y `roleLabel: 'Reponedor'` (`QA-12`). |
| `tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs` | **Mantener en verde** | `restocker-header` < `restocker-shift-bar` (en `restock-shift-sheet`) < `restocker-batch-recall-banner` < `restocker-active-loading-order`/`van-stock`/`last-reconciled-order` (`QA-2`, `K3`). |
| `tests/frontend/restocker_route_view.test.mjs` | **Actualizar** en `T-M48-03`/`04` | Alinear L569 (`max-width: 480px` → `.vg-restock-shell`, `QA-3`), verificar `btn-open-planogram` en `••• Más` (`QA-10`), preservar `QA-14` (L558–565, L1103, L1316–1317, L1425–1427, orden modales), mantener `'ABORTED_THERMAL_BREACH'` y añadir pruebas de 4 pestañas, centro offline `Q1`, `Q2`, `Q3`, `Q5`, `Q6`, `is*Dirty` y pila `Escape` LIFO. |
| `tests/frontend/restocker_route_planner_view.test.mjs` | **Actualizar** en `T-M48-03`/`05` | Alinear L615 (`max-width: 480px` → `.vg-restock-shell`, `QA-3`) y mantener en verde L609–611 (`skipRouteCloseButton`/keydown) y L620–623 de `RestockerRouteMapModal.js` (`QA-4`). |
| `tests/Support/CashCollectionLayoutBrowserRunner.mjs` | **Actualizar** en `T-M48-07` | Pulsar `restocker-tab-more` antes de medir `restocker-cash-history` (`QA-5`). |
| `tests/Support/RestockerSatLayoutBrowserRunner.mjs` | **Actualizar** en `T-M48-07` | Pulsar `restocker-tab-l1` antes de medir `restocker-l1-incident-card` (`QA-6`). |
| `tests/Support/RestockRoutePlannerLayoutBrowserRunner.mjs` | **Actualizar** en `T-M48-07` | Validar `btn-route-start-visit` + `btn-route-stop-more` visibles en las 4 máquinas y `btn-route-skip-stop` dentro de `••• Más` (`QA-7`). |
| `tests/unit/CoordinatorButtonVariantsGuardTest.mjs` | **Mantener en verde** | Audita `RestockerRouteView.js`: todos los `<button>` con `vg-btn` y cero geometría/color inline (`QA-8`). |
| `tests/unit/MobileShellLayoutGuardTest.mjs` | **Mantener en verde** | `restocker-operator-code`, único `Salir`, `.vg-navbar__session` en rama interna (`QA-9`). |
| `tests/unit/VgIconTest.mjs` y `tests/unit/DesignTokenDebtRatchetTest.mjs` | **Mantener en verde** | `66` iconos sin cambios y `CEILING <= 48` (`QA-11`). |
| `tests/unit/RestockerMobileZeroEmojiGuardTest.mjs` | **Crear** en `T-M48-06` | Certificar `0` emojis UI ejecutables y `0` literales hex en `RestockerRouteView.js` y `RestockerRouteMapModal.js` (`QA-11`). |
| `tests/Support/RestockerMobileEstudioCalidoLayoutBrowserRunner.mjs` + `tests/integration/RestockerMobileEstudioCalidoLayoutBrowserTest.php` | **Crear** en `T-M48-07` | Certificación Chromium real en `360×800`, `768×1024`, `1280×720` y `1440×900` (State A, `Ruta`, `Furgoneta`, `L1 / Máquinas`, `Más`, banners Art. II transversales, sheets `••• Más` / `Turno` / `Offline`, hoja `Visita` Opción A, modal anidado sobre Visita con `Escape` LIFO y `Mapa`), verificando `0` errores JS, `0` overflow horizontal, `0` emojis UI en DOM visible, objetivos `>= 44 px` y primera parada visible sin scroll inicial en `360×800`. |
| `php tests/run_all.php` | **Ejecutar al cierre** | Batería completa al `100 %` en verde. |
