# Plan de Tareas de Implementación (`tasks.md`): Rediseño Mobile-First «Estudio Cálido» del Reponedor de Ruta (`48-ui-redesign-estudio-calido-restocker-mobile`)

**Módulo:** `48-ui-redesign-estudio-calido-restocker-mobile` (Oleada 4 · Shell 4 destinos + Visita In Situ Opción A en 3 Bloques)
**Versión:** 1.2 (Alineado con `spec.md` v1.2, `plan.md` v1.2 y contrato técnico v1.2: `D1`–`D6`, `C1`–`C7`, `Q1`–`Q6`, `QA-1`–`QA-15`, `K1`–`K3`)<br>
**Estado:** v1.2 · Puerta SDD Fase 2 superada (2026-12-20) · En ejecución (`6/8` tareas)<br>
**Metodología:** SDD (Specification-Driven Development) · TDD · Guardas de Diseño, WCAG AA y Variantes de Botón
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    T1["T-M48-01: sw.js (v48)\n+ 10 suites SW"] --> T2["T-M48-02: app.js, AppNavbar\ny styles.css (.vg-restock-*)"]
    T2 --> T3["T-M48-03: RestockerRouteView\nShell, 4 tabs, sheets y Q1/Q2/Q6"]
    T3 --> T4["T-M48-04: 11 modales 92dvh,\nVisita Opción A, LIFO e is*Dirty"]
    T4 --> T5["T-M48-05: RestockerRouteMapModal\n(0 emojis, --color-chart-*)"]
    T5 --> T6["T-M48-06: ZeroEmojiGuard,\ndesign.md y pendiente Q4"]
    T6 --> T7["T-M48-07: Chromium 4 viewports\n+ runners QA-5, QA-6, QA-7"]
    T7 --> T8["T-M48-08: run_all, DocMetrics\ny traceability-matrix.md"]
```

| Tarea | Bloque | Descripción Resumida | Estado |
| :--- | :---: | :--- | :---: |
| **`T-M48-01`** | B1 | `public/sw.js` (`v47` → `v48`) + `OfflinePwaAssetsAndUiGuardTest.mjs` y las 9 suites SW congeladas (`QA-1`) | ✅ Completada |
| **`T-M48-02`** | B1 | Shell global consolidado: `app.js` (`isRestockerAuthenticated`), `AppNavbar.js` (`isRestockerSession`, `.vg-navbar--restocker-session`, `roleLabel: 'Reponedor'`) y `styles.css` (`.vg-restock-*`, escala `z-index` `60/80/90/95–98`, `@media print` recibo, compactación `360 px`, `0` hex) | ✅ Completada |
| **`T-M48-03`** | B1 | Shell de `RestockerRouteView.js`: State A editorial, cabecera `~62 px` `nowrap`, `restocker-shift-bar` dentro de `restock-shift-sheet` (`QA-2`), avisos turno/carga arriba (`QA-15`), Art. II transversal sobre pestañas (`K3`), aviso `DISPATCHED` → `Furgoneta` (`Q2`), 4 pestañas, tira de filtros (`Q6`), refresco no destructivo, tarjetas podadas (`GPS`/`Visitar`/`••• Más`), sheets excluyentes (`••• Más` `QA-13`, `Turno`, `Offline` tolerante `Q1`) y `CoordinatorButtonVariantsGuardTest.mjs` 100 % verde (`QA-8`) | ✅ Completada |
| **`T-M48-04`** | B2 | Los 11 modales inline de `RestockerRouteView.js` a hojas móviles `.vg-restock-modal-sheet` (`92dvh`, escala `z-index` `90/95–98`, pila `Escape` LIFO, inputs `>= 16 px`, pie pegado `48 px`), Visita Opción A (`visitSlotFilter` `Q3`, copy humano térmico preservando `'ABORTED_THERMAL_BREACH'`), `is*Dirty` en los 8 formularios (`Q5`, `QA-15`), cierre inmediato en los 3 de consulta y `@media print` recibo 9 campos | ✅ Completada |
| **`T-M48-05`** | B2 | `RestockerRouteMapModal.js`: `3` emojis UI → `0` (`<VgIcon name="map" />`, `<VgIcon name="navigation" />`, conservando `©` OSM y `QA-4`), colores `--color-chart-*` y geometría móvil `92dvh` | ✅ Completada |
| **`T-M48-06`** | B3 | Nueva guarda `tests/unit/RestockerMobileZeroEmojiGuardTest.mjs` (`RestockerRouteView.js` + `RestockerRouteMapModal.js`), actualización de `docs/design.md` (Oleada 4 · M48) y registro del pendiente `Q4` en `docs/features_pendientes.md` | ✅ Completada |
| **`T-M48-07`** | B3 | Certificación Chromium en 4 viewports (`restocker_mobile_estudio_calido_layout_harness.html`, `RestockerMobileEstudioCalidoLayoutBrowserRunner.mjs`, `RestockerMobileEstudioCalidoLayoutBrowserTest.php`) + alineación y ejecución de `CashCollectionLayoutBrowserRunner.mjs` (`QA-5`), `RestockerSatLayoutBrowserRunner.mjs` (`QA-6`) y `RestockRoutePlannerLayoutBrowserRunner.mjs` (`QA-7`) | ⏳ Pendiente |
| **`T-M48-08`** | B3 | Batería global `php tests/run_all.php` al `100 %`, sincronización `DocMetricsGuard` (`README.md`, `docs/features_pendientes.md`, `deploy/local/postgres/README.md`, `NewEngineChannelDocumentationTest.php`) y `specs/48-ui-redesign-estudio-calido-restocker-mobile/traceability-matrix.md` | ⏳ Pendiente |

---

## Detalle de Tareas

- [x] **T-M48-01 · Service Worker `public/sw.js` (`v47` → `v48`) y 10 suites congeladas de versión SW**
  - **Requisitos:** `RF-06.2`, `D6`, `QA-1`.
  - **Ficheros:**
    - Modificar: `public/sw.js`.
    - Test (modificar): `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` (L156), `tests/unit/eva_dts_offline_queue.test.mjs` (L203), `tests/unit/N8nChatScopeTest.mjs` (L308), `tests/unit/usage_wear_offline_queue.test.mjs` (L526), `tests/frontend/batch_recall_modals.test.mjs` (L129), `tests/frontend/coordinator_product_loading_tab.test.mjs` (L1148), `tests/frontend/restocker_route_view.test.mjs` (L1893, L2046), `tests/frontend/restocking_bi_tab.test.mjs` (L849), `tests/frontend/site_service_history_tab.test.mjs` (L551), `tests/frontend/unit_economics_bi_tab.test.mjs` (L883).
  - **Interfaces / Contratos:**
    - `CACHE_NAME` pasa de `'vendguard-app-shell-v47'` a `'vendguard-app-shell-v48'`.
  - **TDD (RED → GREEN):**
    - RED: actualizar a `v48` las 10 suites y observar el fallo con `sw.js` aún en `v47`.
    - GREEN: subir `CACHE_NAME` en `public/sw.js` a `'vendguard-app-shell-v48'`.
  - **Comando de verificación:**
    `node --test tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs tests/unit/eva_dts_offline_queue.test.mjs tests/unit/N8nChatScopeTest.mjs tests/unit/usage_wear_offline_queue.test.mjs tests/frontend/batch_recall_modals.test.mjs tests/frontend/coordinator_product_loading_tab.test.mjs tests/frontend/restocker_route_view.test.mjs tests/frontend/restocking_bi_tab.test.mjs tests/frontend/site_service_history_tab.test.mjs tests/frontend/unit_economics_bi_tab.test.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — solo bump de versión SW alineado en todas las suites).
  - **Cierre (2026-12-21):** RED observado antes de editar producción: `node --test` exit `1` con las 10 suites SW en fallo al exigir `vendguard-app-shell-v48` frente a `public/sw.js` aún en `v47` (`OfflinePwaAssetsAndUiGuardTest`, `eva_dts_offline_queue`, `N8nChatScopeTest`, `usage_wear_offline_queue`, `batch_recall_modals`, `coordinator_product_loading_tab`, `restocker_route_view` con 2 fallos, `restocking_bi_tab`, `site_service_history_tab`, `unit_economics_bi_tab`). GREEN: `public/sw.js` eleva `CACHE_NAME` a `'vendguard-app-shell-v48'`; `OfflinePwaAssetsAndUiGuardTest.mjs` §2.3b y las 9 suites congeladas actualizadas a `v48` pasan `10/10` (exit `0`). Evidencia: `node --check` en `public/sw.js` y las 10 suites limpio; `git diff --check` limpio; guardas transversales `CoordinatorButtonVariantsGuardTest.mjs`, `MobileShellLayoutGuardTest.mjs`, `DesignTokenDebtRatchetTest.mjs` y `FrontendTemplateCompileTest.mjs` en verde (exit `0`); 0 referencias residuales a `v47`; 0 cambios en `src/`, `database/`, colas offline, `ModalDialog.js`, `VgIcon.js` ni documentos protegidos.

- [x] **T-M48-02 · Cáscara global consolidada (`app.js`, `AppNavbar.js`) y primitivas CSS `.vg-restock-*` (`styles.css`)**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RF-01.3`, `RNF-01`, `RNF-03`, `RNF-05`, `D1`, `C7`, `Q4`, `QA-3`, `QA-9`, `QA-12`, `QA-15`.
  - **Ficheros:**
    - Modificar: `public/assets/js/app.js`, `public/assets/js/components/AppNavbar.js`, `public/assets/css/styles.css`.
    - Test (modificar / verificar): `tests/unit/UIComponentsTest.mjs`, `tests/unit/MobileShellLayoutGuardTest.mjs`, `tests/unit/WcagContrastTest.mjs`, `tests/unit/LegacyButtonPaletteRetirementTest.mjs`, `tests/unit/DesignTokenDebtRatchetTest.mjs`, `tests/unit/FrontendTemplateCompileTest.mjs`, `tests/unit/DesignTokensTest.php`.
  - **Interfaces / Contratos:**
    - `app.js`: añade `isRestockerAuthenticated` y oculta `.vg-profile-bar` cuando `currentView === 'restocker' && isRestockerAuthenticated` (State A intacto).
    - `AppNavbar.js`: añade `isRestockerSession`, clase `'vg-navbar--restocker-session': isRestockerSession`, `roleLabel` `'Reponedor'` para `RESTOCKER`, incluye `isRestockerSession` en el selector compacto y preserva `.vg-navbar__session` en `v-else-if="user"` (`QA-9`). Sin bloqueo de logout sobre las 6 colas (`Q4`).
    - `styles.css`: añade `.vg-navbar--restocker-session` (`<= 640 px` en paridad con `.vg-navbar--technician-session`), `.vg-restock-shell`, `.vg-restock-header` (`flex-wrap: nowrap`), `.vg-restock-bottom-nav` (`z-index: 60`, fija `< 768 px` y superior `>= 768 px` hasta `720 px`), `.vg-restock-filter-strip`, `.vg-restock-stop-card`, `.vg-restock-machine-row`, `.vg-restock-cta-primary` (`48 px`), `.vg-restock-more-btn` (`44 px`), `.vg-restock-sheet-action` (`48 px`), `.vg-restock-modal-sheet` (`92dvh`, escala `z-index` `80/90/95–98`), inputs `16 px` en `< 768 px`, y `@media print` para imprimir íntegro `cash-reception-receipt-modal` sin barra inferior (`0` hex nuevos).
  - **TDD (RED → GREEN):**
    - RED: añadir pruebas en `UIComponentsTest.mjs` para `isRestockerAuthenticated`, `isRestockerSession`, `.vg-navbar--restocker-session` y `roleLabel: 'Reponedor'`; observar fallo antes de editar producción.
    - GREEN: implementar cambios en `app.js`, `AppNavbar.js` y `styles.css`.
  - **Comando de verificación:**
    `node --test tests/unit/UIComponentsTest.mjs tests/unit/MobileShellLayoutGuardTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs tests/unit/WcagContrastTest.mjs tests/unit/DesignTokenDebtRatchetTest.mjs tests/unit/FrontendTemplateCompileTest.mjs` y `php tests/unit/DesignTokensTest.php`
  - **Riesgo estimado:** Medio (`Risk: item 3` — `app.js` y `AppNavbar.js` son compartidos por Coordinador, Sede y Técnico; exige verificar invariantes de los 3 canales vecinos).
  - **Cierre (2026-12-21):** RED observado antes de editar producción: `node --test` exit `1` con `UIComponentsTest.mjs` 73/80 (fallos 6.1–6.4 y 6.6–6.8) y el resto de guardas en verde. GREEN: `app.js` añade `isRestockerAuthenticated` y oculta `.vg-profile-bar` cuando `currentView === 'restocker' && isRestockerAuthenticated` (State A intacto); `AppNavbar.js` añade `isRestockerSession`, clase `'vg-navbar--restocker-session'`, `roleLabel: 'Reponedor'`, incluye `isRestockerSession` en el selector compacto, preserva `.vg-navbar__session` bajo `v-else-if="user"` y no bloquea `Salir` sobre las colas del Reponedor (`Q4`); `styles.css` añade el bloque M48 (`.vg-restock-shell`, `.vg-restock-header` `nowrap`, `.vg-restock-bottom-nav` `z-index: 60`, `.vg-restock-filter-strip`, `.vg-restock-stop-card`, `.vg-restock-machine-row`, `.vg-restock-cta-primary` `48 px`, `.vg-restock-more-btn` `44 px`, `.vg-restock-sheet-action` `48 px`, `.vg-restock-modal-sheet` `92dvh` con escala `80/90/95–98`, inputs `16 px` en `< 768 px`, `@media print` del recibo sin barra inferior y compactación `.vg-navbar--restocker-session` a `<= 640 px`, `0` hex nuevos); se actualiza la aserción 4.5 de `UIComponentsTest.mjs` a la condición extendida. Evidencia: comando oficial `node --test` exit `0` (`UIComponentsTest.mjs` **80/80**, `MobileShellLayoutGuardTest.mjs` **21/21**, `LegacyButtonPaletteRetirementTest.mjs`, `WcagContrastTest.mjs`, `DesignTokenDebtRatchetTest.mjs` y `FrontendTemplateCompileTest.mjs` en verde); `php tests/unit/DesignTokensTest.php` **34/34** (exit `0`); `node --check` en `app.js`, `AppNavbar.js` y `UIComponentsTest.mjs` limpio; `git diff --check` limpio; `CoordinatorButtonVariantsGuardTest.mjs` en verde (exit `0`); regresión de canales vecinos en verde (`CoordinatorLoginShellGuardTest.mjs`, `coordinator_estudio_calido_shell.test.mjs`, `technician_and_coordinator_synergy.test.mjs`, `technician_route_view.test.mjs`, `site_service_history_tab.test.mjs`); 0 cambios en `src/`, `database/`, colas offline, `ModalDialog.js`, `VgIcon.js` ni documentos protegidos.

- [x] **T-M48-03 · Shell principal de `RestockerRouteView.js`: cabecera `~62 px`, Art. II transversal, 4 pestañas, tarjetas podadas y *bottom sheets***
  - **Requisitos:** `RF-01`, `RF-02`, `RF-03.1`, `RF-03.2`, `RF-04`, `D1`–`D4`, `C1`–`C5`, `Q1`, `Q2`, `Q6`, `K3`, `QA-2`, `QA-3`, `QA-8`, `QA-9`, `QA-10`, `QA-12`, `QA-13`, `QA-14`, `QA-15`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/RestockerRouteView.js`.
    - Test (modificar / verificar): `tests/frontend/restocker_route_view.test.mjs`, `tests/frontend/restocker_route_planner_view.test.mjs`, `tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs`, `tests/unit/CoordinatorButtonVariantsGuardTest.mjs`, `tests/unit/MobileShellLayoutGuardTest.mjs`.
  - **Interfaces / Contratos:**
    - Cabecera `.vg-restock-header` (`~62 px`, `flex-wrap: nowrap`) con `restocker-operator-code`, píldora Turno (`Iniciar turno` `44 px` en `OFF_SHIFT` o reloj vivo → `restock-shift-sheet`), píldora Offline unificada (`[☁ N]` → `restock-offline-sheet`) y `Actualizar` (`44 × 44 px`, `aria-label="Actualizar ruta"`).
    - `restocker-shift-bar` y `restocker-today-summary` alojados dentro de `restock-shift-sheet` entre `restocker-header` y `restocker-batch-recall-banner` en el `<template>` (`QA-2`); banners de error/feedback de turno y carga siempre visibles arriba (`QA-15`).
    - `restocker-batch-recall-banner` (única instancia) y `restocker-route-expired-van-alert` (cuando `hasExpiredVanLots && activeSection !== 'van'`) **por encima del contenedor de las 4 pestañas** (`K3`).
    - Pestaña `Furgoneta` (`v-show="activeSection === 'van'"`), `Ruta` (`activeSection === 'route'`, aviso `DISPATCHED` → `Revisar y confirmar carga` `Q2`, tira rápida y `routeBlockFilter` `Q6`, refresco no destructivo, `GPS` `44 px`, `Visitar` `48 px`, `Ejecutar Retirada de Lote` siempre visible, `••• Más` `44 px`), `L1 / Máquinas` (`v-show="activeSection === 'l1'"`, L1 arriba vía CSS, `btn-open-l1-incidents` → `#restocker-l1-incidents`, máquinas bloqueadas conservan `Planograma`/`.dex`/`Escalar al SAT`), `Más` (`v-show="activeSection === 'more'"`, visitas recientes + bolsas/recibo opaco 9 campos + acceso offline + `Mis Horas` + zonas + guía A4).
    - `restock-stop-more-sheet` único con `:data-testid="moreSheetContext.stop ? 'btn-route-open-dex' : 'btn-open-dex-audit'"` (`QA-13`); `restock-offline-sheet` con `Sincronizar todo` tolerante a fallos parciales (`visits → route_overrides` + 4 colas independientes, dejando sheet abierto con resumen por cola, `Q1`).
    - Todos los `<button>` llevan `vg-btn` y cero geometría/color inline (`QA-8`).
  - **TDD (RED → GREEN):**
    - RED: alinear `L569` (`max-width: 480px` → `.vg-restock-shell`) en `restocker_route_view.test.mjs` y `L615` en `restocker_route_planner_view.test.mjs`, y añadir aserciones para `activeSection` (4 pestañas), Art. II transversal (`K3`), `Q1`, `Q2`, `Q6`, `QA-13` y `btn-open-planogram` en `••• Más` (`QA-10`); observar fallo.
    - GREEN: implementar el shell, navegación, tarjetas podadas y *bottom sheets* en `RestockerRouteView.js`.
  - **Comando de verificación:**
    `node --test tests/frontend/restocker_route_view.test.mjs tests/frontend/restocker_route_planner_view.test.mjs tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs tests/unit/CoordinatorButtonVariantsGuardTest.mjs tests/unit/MobileShellLayoutGuardTest.mjs tests/unit/FrontendTemplateCompileTest.mjs`
  - **Riesgo estimado:** Alto (`Risk: item 2, item 3` — concentración de guardas Art. II, Art. V.4, 6 colas offline y `CoordinatorButtonVariantsGuardTest.mjs`; verificación rigurosa al cerrar).
  - **Cierre (2026-12-21):** RED observado antes de reescribir la plantilla: `node --test` exit `1` con `restocker_route_view.test.mjs` 302/317 (15 fallos: `.vg-restock-shell`, 4 pestañas, cabecera y sheets, `QA-2`/`QA-15`, `Q2`, `Q6` vacío/error, `QA-13`, `QA-10`, `Q1`, GPS, tarjetas y L1) y `restocker_route_planner_view.test.mjs` 5.11 (1 fallo). GREEN: `RestockerRouteView.js` adopta el shell `.vg-restock-shell` con State A editorial; cabecera `.vg-restock-header` (`flex-wrap: nowrap`, `btn-restock-shift-pill`, `btn-restock-offline-pill` con `totalOfflineCount`, `btn-refresh-restocker-route` con `aria-label="Actualizar ruta"`); `restock-shift-sheet` (`v-if="activeSheet === 'shift'"`) con `restocker-shift-bar`, `restocker-today-summary`, 4 botones de jornada, `Mis Horas` y zonas entre cabecera y banner (`QA-2`); avisos de turno y carga fuera del sheet (`QA-15`); `restocker-batch-recall-banner` única y `restocker-route-expired-van-alert` (`hasExpiredVanLots && activeSection !== 'van'`) por encima de las 4 pestañas (`K3`); `activeSection` (`route|van|l1|more`) con `v-show` y `Furgoneta` antes de `Ruta` (`QA-2`); `Ruta` con aviso `DISPATCHED` → `Revisar y confirmar carga` (`selectSection('van')`, único `btn-confirm-loading-order`, `Q2`), tira `.vg-restock-filter-strip` con `routeBlockFilter` (`all|fefo|l1|cadence`), `.vg-empty-state` + `Ver todas las paradas`, refresco no destructivo (skeletons solo en carga inicial, banner con `Reintentar`), GPS `44 px` vía `routeStopNavigationUrl`, tarjetas `.vg-restock-stop-card`, filas `.vg-restock-machine-row` con `Visitar` (`vg-restock-cta-primary`), `Ejecutar Retirada de Lote` siempre visible y `••• Más` (`btn-route-stop-more`); `L1 / Máquinas` con L1 arriba vía `order: -1`, `btn-open-l1-incidents`/`scrollToL1Incidents` y máquinas con `Visitar` + `btn-machine-more` conservando `restocker-machine-pending-refunds`; `Más` con `restocker-recent-visits`, `restocker-cash-history`, acceso al centro offline, `Mis Horas`, zonas y guía A4; `restock-stop-more-sheet` único con `:data-testid="moreSheetContext.stop ? 'btn-route-open-dex' : 'btn-open-dex-audit'"`, `btn-open-planogram` (`openPlanogram(moreSheetContext.machine)`), `btn-quick-cash-collection`, `btn-usage-reading`, `btn-route-skip-stop` y `btn-escalate-machine-to-sat`; `restock-offline-sheet` con las 6 colas y `syncAllOffline()` (`btn-sync-all-offline`, orden `visits → route_overrides → cash → incidents → dex → usage_wear`, tolerante a fallos parciales, sheet abierto, `Q1`); barra inferior `.vg-restock-bottom-nav` con 4 `vg-btn` y badges; orden fuente de modales `QA-14` intacto. Tests alineados: `restocker_route_view.test.mjs` L569/L701 + sección 20 M48 y `restocker_route_planner_view.test.mjs` 5.11. Evidencia: comando oficial `node --test` exit `0` (`restocker_route_view.test.mjs` **317/317**, `restocker_route_planner_view.test.mjs` **23/23**, `restocker_and_technician_batch_recall_ui.test.mjs` **54/54**, `CoordinatorButtonVariantsGuardTest.mjs` **23/23** con 567 botones, `MobileShellLayoutGuardTest.mjs` **21/21**, `FrontendTemplateCompileTest.mjs` **15/15** con 91 plantillas y 6688 expresiones); guardas transversales en verde (`DesignTokenDebtRatchetTest.mjs` **3/3** con `CEILING <= 48`, `WcagContrastTest.mjs` **37/37**, `LegacyButtonPaletteRetirementTest.mjs` **18/18** con 112 plantillas y 5 hojas, `OfflinePwaAssetsAndUiGuardTest.mjs` **50/50**, `VgIconTest.mjs` **30/30**); canales vecinos en verde (`technician_route_view.test.mjs` **28/28**, `CoordinatorLoginShellGuardTest.mjs`, `coordinator_estudio_calido_shell.test.mjs` **47/47**); plantilla con etiquetas balanceadas; `node --check` en `RestockerRouteView.js` y tests limpio; `git diff --check` limpio; 0 cambios en `src/`, `database/`, colas offline, `ModalDialog.js`, `VgIcon.js`, `styles.css`, hojas A4, `public/docs/*.html`, vistas M49 ni `constitution.md`.

- [x] **T-M48-04 · 11 modales inline a hojas móviles `92dvh`, pila `Escape` LIFO, Visita Opción A e `is*Dirty`**
  - **Requisitos:** `RF-03.3`, `RF-04.3`, `RNF-03`, `RNF-04`, `D3`, `C6`, `C7`, `Q3`, `Q5`, `QA-10`, `QA-12`, `QA-14`, `QA-15`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/RestockerRouteView.js`.
    - Test (modificar / verificar): `tests/frontend/restocker_route_view.test.mjs`, `tests/frontend/restocker_route_planner_view.test.mjs`, `tests/unit/CoordinatorButtonVariantsGuardTest.mjs`.
  - **Interfaces / Contratos:**
    - 11 modales inline migrados a `.vg-restock-modal-sheet` (`92dvh`, cabecera fija, cuerpo `overscroll-behavior: contain`, pie pegado con `env(safe-area-inset-bottom)`, inputs `>= 16 px`, CTA `>= 48 px`).
    - Escala `z-index`: `90` (hojas base) < `95` (Recaudación) < `96` (Recibo 9 campos) < `97` (Escalar SAT) < `98` (`.dex`).
    - Gestor único `Escape` en pila LIFO que cierra solo la hoja superior respetando su propio `!is*Dirty` sin afectar a `modal-restock-visit` debajo.
    - Asistente de Visita Opción A: `visitSlotFilter` arranca en `'all'` (`Todos`), chip `Con alerta / vacíos (N)` cuando `N > 0` con vuelta a `Todos` si queda vacío (`Q3`), copy visible *«Aborto por rotura térmica (Art. II)»* preservando `'ABORTED_THERMAL_BREACH'` en lógica/payload (`QA-10`), pie pegado `Cargadas / Retiradas` + CTA `48 px`.
    - 8 formularios con computed `is*Dirty` exacto (tabla §2.4 contrato v1.2), backdrop/`Escape` bloqueados con `is*Dirty === true`, `Cerrar`/`Cancelar` cierran en 1 toque (`Q5`) y reseteo a `false` antes de cerrar tras envío exitoso (`QA-15`).
    - 3 hojas de consulta (`Planograma`, `Recibo 9 campos`, `Mis Horas`) cierre inmediato y orden fuente `QA-14` intacto.
  - **TDD (RED → GREEN):**
    - RED: añadir pruebas en `restocker_route_view.test.mjs` para `visitSlotFilter` (`Q3`), copy humano térmico + enum `'ABORTED_THERMAL_BREACH'`, cada `is*Dirty` (`Q5`, `QA-15`) y pila `Escape` LIFO con modal anidado sobre Visita; observar fallo.
    - GREEN: migrar las 11 hojas inline en `RestockerRouteView.js`.
  - **Comando de verificación:**
    `node --test tests/frontend/restocker_route_view.test.mjs tests/frontend/restocker_route_planner_view.test.mjs tests/unit/CoordinatorButtonVariantsGuardTest.mjs tests/unit/FrontendTemplateCompileTest.mjs`
  - **Riesgo estimado:** Alto (`Risk: item 2, item 3` — flujos críticos de aborto térmico Art. II, recaudación ciega y recibo opaco Art. V.4).
  - **Cierre (2026-12-21):** RED observado antes de editar producción: `node --test` oficial exit `1` con 7 fallos `QA-15` de reseteo `is*Dirty`, 2 fallos de hojas/z-index, 1 fallo de backdrops `Q5` y `TypeError: optionVm.setVisitSlotFilter is not a function` en `Q3`. GREEN: `RestockerRouteView.js` migra los 11 modales a `.vg-restock-modal-sheet` con backdrop `vg-restock-modal-backdrop`, clases `vg-restock-z-base/cash/receipt/escalate/dex`, cabecera/cuerpo/pie pegado, inputs `vg-input`/`vg-select`/`vg-textarea` sin `font-size` inline; único `keydown` → pila LIFO `handleModalEscape` (bloqueo por `is*Dirty`, sin cerrar hojas inferiores); Visita Opción A con `visitSlotFilter` (`Todos`/`Con alerta / vacíos (N)`), copy «Aborto por rotura térmica (Art. II)» y enum `'ABORTED_THERMAL_BREACH'`; 8 `is*Dirty` con reseteo en éxito/cierre y 3 consultas con cierre inmediato; orden `QA-14` intacto. Evidencia: comando oficial `node --test` exit `0` (`restocker_route_view.test.mjs` **399/399**, `restocker_route_planner_view.test.mjs` **54/54**, `CoordinatorButtonVariantsGuardTest.mjs` **23/23** con **574** botones, `FrontendTemplateCompileTest.mjs` **15/15** con **91** plantillas); guardas y canales vecinos `node --test` **9/9** en verde (`MobileShellLayoutGuardTest`, `DesignTokenDebtRatchetTest`, `WcagContrastTest`, `LegacyButtonPaletteRetirementTest`, `OfflinePwaAssetsAndUiGuardTest`, `VgIconTest`, `technician_route_view.test.mjs`, `CoordinatorLoginShellGuardTest`, `coordinator_estudio_calido_shell.test.mjs`); `node --check` en `RestockerRouteView.js` y `restocker_route_view.test.mjs` limpio; `git diff --check` limpio; 0 cambios en `src/`, `database/`, colas offline, `ModalDialog.js`, `VgIcon.js`, hojas A4, `public/docs/*.html`, vistas M49 ni `styles.css`.

- [x] **T-M48-05 · Limpieza de `RestockerRouteMapModal.js` (`3` emojis UI → `0`, tokens `--color-chart-*`, hoja `92dvh`)**
  - **Requisitos:** `RF-05.1`, `RF-05.2`, `D5`, `QA-4`, `QA-11`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/RestockerRouteMapModal.js`.
    - Test (modificar / verificar): `tests/frontend/restocker_route_planner_view.test.mjs`, `tests/unit/VgIconTest.mjs`, `tests/unit/DesignTokenDebtRatchetTest.mjs`.
  - **Interfaces / Contratos:**
    - Sustituir `🗺️` (L300), `🚗` (L389) y `🧭` (L430) por `<VgIcon name="map" size="sm" />` y `<VgIcon name="navigation" size="sm" />`, preservando `©` legal OSM, `vg-btn-ghost vg-btn-ghost-inverse`, `ref="routeMapCloseButton"`, `ref="routeMapDialog"` y `tabindex="-1"` (`QA-4`).
    - Marcadores y leyenda usando `--color-chart-crimson`, `--color-chart-ochre`, `--color-chart-slate` y `--color-chart-sage`.
    - Geometría móvil `92dvh` y cierre inmediato (consulta).
  - **TDD (RED → GREEN):**
    - RED: añadir comprobación en `restocker_route_planner_view.test.mjs` de `0` emojis UI (`🗺️`, `🚗`, `🧭`), presencia de `<VgIcon>` y tokens `--color-chart-*`; observar fallo.
    - GREEN: actualizar `RestockerRouteMapModal.js`.
  - **Comando de verificación:**
    `node --test tests/frontend/restocker_route_planner_view.test.mjs tests/unit/VgIconTest.mjs tests/unit/DesignTokenDebtRatchetTest.mjs tests/unit/FrontendTemplateCompileTest.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — reemplazo visual sin cambios de proyección Mercator ni URLs GPS).
  - **Cierre (2026-12-21):** RED observado antes de editar producción: `node --test` oficial exit `1` con 3 fallos en `restocker_route_planner_view.test.mjs` (57 aserciones: `5.13b` emojis/VgIcon/©, `5.13c` tokens `--color-chart-*`, `5.13d` hoja móvil `92dvh`) y `VgIconTest.mjs` (30/30), `DesignTokenDebtRatchetTest.mjs` (3/3, contador 48) y `FrontendTemplateCompileTest.mjs` (15/15) en verde. GREEN: `RestockerRouteMapModal.js` registra `VgIcon`, sustituye `🗺️`/`🚗`/`🧭` por `<VgIcon name="map" size="sm" />` y `<VgIcon name="navigation" size="sm" />` conservando `©` legal OSM y `QA-4` (`vg-btn-ghost vg-btn-ghost-inverse`, `ref="routeMapCloseButton"`, `ref="routeMapDialog"`, `tabindex="-1"`), alinea `stopColor` y leyenda con `--color-chart-crimson/ochre/slate/sage` y migra a backdrop `vg-restock-modal-backdrop vg-restock-z-base` + hoja `vg-restock-modal-sheet` (`92dvh`, cierre inmediato) con cabecera/cuerpo `vg-restock-modal-sheet__header/body`. Evidencia: comando oficial `node --test` exit `0` (`restocker_route_planner_view.test.mjs` **57/57**, `VgIconTest.mjs` **30/30** con **66** iconos, `DesignTokenDebtRatchetTest.mjs` **3/3** techo **48**, `FrontendTemplateCompileTest.mjs` **15/15** con **91** plantillas); guardas `node --test` exit `0` (`CoordinatorButtonVariantsGuardTest.mjs` **23/23** con **574** botones, `MobileShellLayoutGuardTest.mjs` **21/21**); `node --check` en ambos ficheros y `git diff --check` limpios; 0 cambios en `src/`, `database/`, colas offline, `ModalDialog.js`, `VgIcon.js`, hojas A4, `public/docs/*.html`, vistas M49 ni `styles.css`.

- [x] **T-M48-06 · Guarda `RestockerMobileZeroEmojiGuardTest.mjs`, `docs/design.md` (Oleada 4) y pendiente `Q4` en `docs/features_pendientes.md`**
  - **Requisitos:** `RF-06.1`, `RF-06.2`, `D6`, `Q4`, `QA-11`.
  - **Ficheros:**
    - Crear: `tests/unit/RestockerMobileZeroEmojiGuardTest.mjs`.
    - Modificar: `docs/design.md`, `docs/features_pendientes.md`.
  - **Interfaces / Contratos:**
    - `RestockerMobileZeroEmojiGuardTest.mjs` audita `RestockerRouteView.js` y `RestockerRouteMapModal.js` (`0` emojis UI excluyendo `©` legal OSM y comentarios JS, `0` literales hex, con auto-pruebas sintéticas) y verifica que `docs/design.md` documente la Oleada 4 / M48.
    - `docs/features_pendientes.md` registra explícitamente la guardia de cierre de sesión (`Salir`) en `AppNavbar.js` sobre las 6 colas offline del Reponedor (`Q4`).
  - **TDD (RED → GREEN):**
    - RED: crear la guarda antes de actualizar `docs/design.md` y confirmar el fallo documental.
    - GREEN: actualizar `docs/design.md` y `docs/features_pendientes.md`.
  - **Comando de verificación:**
    `node --test tests/unit/RestockerMobileZeroEmojiGuardTest.mjs tests/unit/DesignTokenDebtRatchetTest.mjs tests/unit/WcagContrastTest.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — nueva guarda unitaria y documentación).
  - **Cierre (2026-12-21):** RED observado antes de actualizar la documentación: comando oficial `node --test` exit `1` (`RestockerMobileZeroEmojiGuardTest.mjs` 18/20 con fallos `2.2` en `docs/design.md` y `2.4` en `docs/features_pendientes.md`; `DesignTokenDebtRatchetTest.mjs` 3/3 y `WcagContrastTest.mjs` 37/37 en verde). GREEN: `tests/unit/RestockerMobileZeroEmojiGuardTest.mjs` audita los 2 archivos activos (`RestockerRouteView.js` y `RestockerRouteMapModal.js`) con 0 emojis UI ejecutables (excluidos `©` legal OSM y comentarios JS), 0 literales hex, 11 auto-pruebas sintéticas y verificación documental; `docs/design.md` documenta la Oleada 4 (M48) y `docs/features_pendientes.md` registra el pendiente `Q4` (guardia de `Salir` en `AppNavbar.js` sobre las 6 colas offline del Reponedor). Evidencia: comando oficial `node --test` exit `0` (`RestockerMobileZeroEmojiGuardTest.mjs` **20/20**, `DesignTokenDebtRatchetTest.mjs` **3/3** techo **48**, `WcagContrastTest.mjs` **37/37**); guardas `node --test` exit `0` (`CoordinatorButtonVariantsGuardTest.mjs`, `MobileShellLayoutGuardTest.mjs` **21/21**, `FrontendTemplateCompileTest.mjs` **15/15**); `node --check` en la guarda y `git diff --check` limpios; 0 cambios en `src/`, `database/`, colas offline, `ModalDialog.js`, `VgIcon.js`, hojas A4, `public/docs/*.html`, vistas M49 ni `styles.css`.

- [ ] **T-M48-07 · Certificación Chromium en 4 viewports y alineación de runners existentes (`QA-5`, `QA-6`, `QA-7`)**
  - **Requisitos:** `RF-06.2`, `RNF-03`, `D6`, `QA-5`, `QA-6`, `QA-7`.
  - **Ficheros:**
    - Crear: `tests/frontend/restocker_mobile_estudio_calido_layout_harness.html`, `tests/Support/RestockerMobileEstudioCalidoLayoutBrowserRunner.mjs`, `tests/integration/RestockerMobileEstudioCalidoLayoutBrowserTest.php`.
    - Modificar: `tests/Support/CashCollectionLayoutBrowserRunner.mjs` (`QA-5`: pulsar `restocker-tab-more`), `tests/Support/RestockerSatLayoutBrowserRunner.mjs` (`QA-6`: pulsar `restocker-tab-l1`), `tests/Support/RestockRoutePlannerLayoutBrowserRunner.mjs` (`QA-7`: validar `btn-route-start-visit` + `btn-route-stop-more` y `btn-route-skip-stop` en `••• Más`).
  - **Interfaces / Contratos:**
    - La nueva suite Chromium verifica `360×800`, `768×1024`, `1280×720` y `1440×900` sobre: State A, `Ruta` (con primera parada visible sin scroll inicial en `360×800`, banners Art. II transversales), `Furgoneta`, `L1 / Máquinas`, `Más`, sheets `••• Más` / `Turno` / `Offline`, hoja `Visita` Opción A (con filtro `Q3` y banner térmico), modal anidado sobre Visita con `Escape` LIFO, `Mapa` (`0` emojis UI), `0` errores JS, `0` overflow horizontal y objetivos táctiles `>= 44 px`.
  - **TDD (RED → GREEN):**
    - RED: ejecutar los 3 runners existentes antes de alinearlos y correr la nueva suite Chromium observando cualquier defecto visual/táctil real.
    - GREEN: corregir cualquier ajuste de layout necesario y alinear los 3 runners.
  - **Comando de verificación:**
    `php tests/integration/RestockerMobileEstudioCalidoLayoutBrowserTest.php` y los 3 tests browser (`CashCollectionLayoutBrowserTest.php`, `RestockerSatLayoutBrowserTest.php`, `RestockRoutePlannerLayoutBrowserTest.php`).
  - **Riesgo estimado:** Medio (`Risk: item 6` — única prueba E2E de layout real multi-viewport para detectar solapes, overflow y `z-index`).

- [ ] **T-M48-08 · Batería global `php tests/run_all.php`, sincronización `DocMetricsGuard` y `traceability-matrix.md`**
  - **Requisitos:** `RNF-06`, `D6`, `§8 DoD`.
  - **Ficheros:**
    - Crear: `specs/48-ui-redesign-estudio-calido-restocker-mobile/traceability-matrix.md`.
    - Modificar (según métricas finales observadas): `README.md`, `docs/features_pendientes.md`, `deploy/local/postgres/README.md`, `specs/48-ui-redesign-estudio-calido-restocker-mobile/plan.md`, `specs/48-ui-redesign-estudio-calido-restocker-mobile/tasks.md`, `odd/tasks/ui-redesign-estudio-calido-restocker-mobile.md`.
  - **Comando de verificación:**
    `php tests/run_all.php` y `php tests/unit/NewEngineChannelDocumentationTest.php`
  - **Riesgo estimado:** Bajo (`Risk: none` — cierre y verificación global).
