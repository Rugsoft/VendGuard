# Plan de Tareas de Implementación (`tasks.md`): Rediseño Mobile-First «Estudio Cálido» del Técnico de Ruta (`47-ui-redesign-estudio-calido-technician-mobile`)

**Módulo:** `47-ui-redesign-estudio-calido-technician-mobile` (Oleada 3 · Enfoque A + Híbrido «En curso ahora» en 3 Bloques)
**Versión:** 1.2 (Alineado con `spec.md` v1.2, `plan.md` v1.2 y contrato técnico v1.2: `D1`–`D6`, `C1`–`C7`, `Q1`–`Q6`, `QA-1`–`QA-16`, `K1`–`K3`)<br>
**Estado:** v1.2 · Puerta SDD Fase 2 superada · En ejecución (`4/10` tareas)<br>
**Metodología:** SDD (Specification-Driven Development) · TDD · Guardas de Diseño, WCAG AA y Deuda Cromática
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    T1["T-M47-01: VgIcon (66)\ny sw.js (v46) + 10 suites SW"] --> T2["T-M47-02: App, AppNavbar,\nModalDialog y styles.css"]
    T2 --> T3["T-M47-03: TechnicianRouteView\ny OfflineSyncTrayModal"]
    T3 --> T4["T-M47-04: Bloque 2a\nPreventivo, Checklist, Reinspección"]
    T4 --> T5["T-M47-05: Bloque 2b\nRepuestos, Métricas, Historial"]
    T5 --> T6["T-M47-06: Bloque 2c\nMapa SVG y Ratchet <= 48"]
    T6 --> T7["T-M47-07: Bloque 3a\n7 archivos 0-hex sin emojis"]
    T7 --> T8["T-M47-08: Bloque 3b\nZeroEmojiGuard y design.md"]
    T8 --> T9["T-M47-09: Bloque 3c\nChromium 4 Viewports + SAT"]
    T9 --> T10["T-M47-10: Bloque 3d\nrun_all, DocMetrics y Trazabilidad"]
```

| Tarea | Bloque | Descripción Resumida | Estado |
| :--- | :---: | :--- | :---: |
| **`T-M47-01`** | B1 | Ampliación `VgIcon.js` (`61` → `66`: `navigation`, `more-horizontal`, `square`, `wifi`, `wifi-off`), `public/sw.js` (`v45` → `v46`), `VgIconTest.mjs`, `OfflinePwaAssetsAndUiGuardTest.mjs` §2.3b y las 9 suites congeladas de versión SW | ✅ Completada |
| **`T-M47-02`** | B1 | Shell global móvil: `App.js` (`isTechnicianAuthenticated`), `AppNavbar.js` (`Q1`, `QA-15` compacto `360 px` con badge de cola), `ModalDialog.js` (`mobileSheet`, `closeOnEscape`, `QA-9`) y `styles.css` (shell una mano, barra inferior fija `< 768 px` / superior `>= 768 px`, «En curso ahora», tarjeta podada, hojas `92dvh`, inputs `>= 16 px`, `scroll-margin`) | ✅ Completada |
| **`T-M47-03`** | B1 | Núcleo Técnico (`0` hex / `0` emojis): `TechnicianRouteView.js` (`87/63` → `0/0`) y `OfflineSyncTrayModal.js` (`0/7` → `0/0`, tira `44 px` `Q3`, sanitización `QA-8`, guardas L462–469 `QA-12`, §5.4 `QA-2`) + alineación de `TechnicianRouteViewTest.mjs`, `TechnicianMyHoursModalTest.mjs`, `TechnicianStopCommentsBadgeTest.mjs`, `technician_and_coordinator_synergy.test.mjs`, `OpportunisticFrontendIntegrationTest.mjs` | ✅ Completada |
| **`T-M47-04`** | B2 | Bloque 2a (`187` hex / `59` emojis → `0/0`): `TechnicianPreventiveRouteTab.js` (`77/34`), `TechnicianChecklistModal.js` (`72/17`), `TechnicianReinspectionModal.js` (`38/8`) + `OpportunisticFrontendIntegrationTest.mjs` L309 y suites preventivas/checklist | ✅ Completada |
| **`T-M47-05`** | B2 | Bloque 2b (`199` hex / `23` emojis → `0/0`): `TechnicianSparePartsPauseModal.js` (`70/6`), `TechnicianResolutionPartsBlock.js` (`68/8`), `TechnicianMetricsView.js` (`49/5`, + `Q2` + `tabular-nums`), `TechnicianMachineHistoryModal.js` (`12/4`) + `TechnicianSparePartsModalsTest.mjs` L202 y suites asociadas | ⬜ Pendiente |
| **`T-M47-06`** | B2 | Bloque 2c (`10` hex / `6` emojis → `0/0`) y Trinquete: `TechnicianRouteMapModal.js` (Mercator + SVG con `--color-chart-*` vía `getComputedStyle`, `QA-6`), `TechnicianRouteMapModalTest.mjs` (L252–256, L432–434), `DesignTokenDebtRatchetTest.mjs` (`CEILING: 531 → <= 48`) y `auditoria_arquitectura_triage.md` §6 | ⬜ Pendiente |
| **`T-M47-07`** | B3 | Bloque 3a (`26` emojis → `0` en los 7 archivos ya en `0` hex): `TechnicianVanStockPanel.js` (`+ @summary-updated` `QA-7` + `Q2`), `PendingInfoPauseModal.js` (`+ vgIcon` en `PAUSE_REASON_CATEGORIES` `QA-5` + hoja `92dvh`), `TechnicianServiceSheetBlock.js`, `TechnicianOpportunisticModal.js`, `TechnicianSanitaryQuarantineListModal.js`, `TechnicianResolutionRefundBlock.js`, `TechnicianSanitaryResolutionBlock.js` + suites asociadas | ⬜ Pendiente |
| **`T-M47-08`** | B3 | Bloque 3b: creación de `tests/unit/TechnicianMobileZeroEmojiGuardTest.mjs` (17 archivos activos + auto-pruebas sintéticas) y actualización de `docs/design.md` (cierre Oleada 3 · M47) | ⬜ Pendiente |
| **`T-M47-09`** | B3 | Bloque 3c: certificación Chromium en 4 viewports (`360×800`, `768×1024`, `1280×720`, `1440×900`) mediante `technician_mobile_estudio_calido_layout_harness.html`, `TechnicianMobileEstudioCalidoLayoutBrowserRunner.mjs` y `TechnicianMobileEstudioCalidoLayoutBrowserTest.php` + no regresión de `RestockerSatLayoutBrowserTest.php` (`QA-16`) | ⬜ Pendiente |
| **`T-M47-10`** | B3 | Bloque 3d: batería global `php tests/run_all.php` al `100 %`, sincronización documental `DocMetricsGuard` (`README.md`, `docs/features_pendientes.md`, `deploy/local/postgres/README.md`, `NewEngineChannelDocumentationTest.php`) y `traceability-matrix.md` | ⬜ Pendiente |

---

## Detalle de Tareas

- [x] **T-M47-01 · Ampliación de `VgIcon.js` (`61` → `66`) y Service Worker `public/sw.js` (`v45` → `v46`)**
  - **Requisitos:** `RF-04.2`, `RF-05.1`, `RF-06.2`, `D5`, `D6`, `QA-1`, `QA-2`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/VgIcon.js`, `public/sw.js`.
    - Test (modificar): `tests/unit/VgIconTest.mjs`, `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` (§2.3b `v46`), y las 9 suites congeladas de versión SW: `tests/frontend/batch_recall_modals.test.mjs`, `tests/frontend/coordinator_product_loading_tab.test.mjs`, `tests/frontend/restocker_route_view.test.mjs`, `tests/frontend/restocking_bi_tab.test.mjs`, `tests/frontend/site_service_history_tab.test.mjs`, `tests/frontend/unit_economics_bi_tab.test.mjs`, `tests/unit/eva_dts_offline_queue.test.mjs`, `tests/unit/N8nChatScopeTest.mjs`, `tests/unit/usage_wear_offline_queue.test.mjs`.
  - **Interfaces / Contratos:**
    - `VgIcon.js` conserva en orden los 61 iconos de M44–M46 y añade al final `navigation`, `more-horizontal`, `square`, `wifi` y `wifi-off` (`66` en total, SVG `24×24`, `stroke="currentColor"`, `0` hex).
    - `public/sw.js` actualiza `CACHE_NAME` a `'vendguard-app-shell-v46'`.
  - **TDD (RED → GREEN):**
    - RED: añadir `M47_ICON_NAMES` y longitud `66` en `VgIconTest.mjs`, y elevar a `v46` en `OfflinePwaAssetsAndUiGuardTest.mjs` + las 9 suites congeladas; observar el fallo antes de editar producción.
    - GREEN: implementar los 5 iconos en `VgIcon.js` y `v46` en `public/sw.js`.
  - **Comando de verificación:**
    `node --test tests/unit/VgIconTest.mjs tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs tests/frontend/batch_recall_modals.test.mjs tests/frontend/coordinator_product_loading_tab.test.mjs tests/frontend/restocker_route_view.test.mjs tests/frontend/restocking_bi_tab.test.mjs tests/frontend/site_service_history_tab.test.mjs tests/frontend/unit_economics_bi_tab.test.mjs tests/unit/eva_dts_offline_queue.test.mjs tests/unit/N8nChatScopeTest.mjs tests/unit/usage_wear_offline_queue.test.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — solo adición al final de `VG_ICON_PATHS` y bump de versión SW alineado en todas las suites).
  - **Cierre (2026-12-18):** RED observado antes de editar producción: `node --test` exit `1` con fallos en `VgIconTest.mjs` 27/30 (2.1 `catalog=61`, 2.1d y 2.1e), `OfflinePwaAssetsAndUiGuardTest.mjs` 46/47 (2.3b esperaba `vendguard-app-shell-v45`) y las 9 suites congeladas (1 fallo en `batch_recall_modals`, `coordinator_product_loading_tab`, `restocking_bi_tab`, `site_service_history_tab`, `unit_economics_bi_tab`, `eva_dts_offline_queue`, `N8nChatScopeTest`, `usage_wear_offline_queue`; 2 fallos en `restocker_route_view`). GREEN: `VgIcon.js` conserva en orden los 61 iconos M44–M46 y añade al final `navigation`, `more-horizontal`, `square`, `wifi` y `wifi-off` (`66` iconos, SVG `24×24`, `stroke="currentColor"`, `0` hex, `0` emojis); `public/sw.js` eleva `CACHE_NAME` a `'vendguard-app-shell-v46'`; `VgIconTest.mjs` añade `M47_ICON_NAMES` y aserciones 2.1/2.1d/2.1e (66 nombres), `OfflinePwaAssetsAndUiGuardTest.mjs` §2.3b y las 9 suites congeladas pasan a `v46`. Evidencia: `VgIconTest.mjs` **30/30**; `OfflinePwaAssetsAndUiGuardTest.mjs` **47/47**; suites congeladas **25/25, 82/82, 279/279, 58/58, 38/38, 52/52, 26/26, 38/38, 29/29**; `node --check` en `VgIcon.js` y `sw.js` limpio; `git diff --check` limpio; 0 cambios en `src/`, `database/`, `OfflineStorage.js` y `OfflineSyncManager.js`; 0 dependencias.

- [x] **T-M47-02 · Shell global móvil (`App.js`, `AppNavbar.js`, `ModalDialog.js`) y CSS mobile-first «Estudio Cálido» (`styles.css`)**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RF-01.3`, `RF-02`, `RF-03.3`, `RNF-01`, `RNF-03`, `RNF-05`, `D1`, `C2`, `C7`, `Q1`, `Q4`, `QA-3`, `QA-4`, `QA-9`, `QA-13`, `QA-15`.
  - **Ficheros:**
    - Modificar: `public/assets/js/App.js`, `public/assets/js/components/AppNavbar.js`, `public/assets/js/components/ModalDialog.js`, `public/assets/css/styles.css`.
    - Test (modificar / verificar): `tests/unit/UIComponentsTest.mjs`, `tests/unit/MobileShellLayoutGuardTest.mjs`, `tests/unit/DesignTokensTest.php`.
  - **Interfaces / Contratos:**
    - `App.js`: añade `isTechnicianAuthenticated`, oculta `.vg-profile-bar` cuando `currentView === 'technician' && isTechnicianAuthenticated` (manteniendo State A), pasa `:current-view` / `:show-credentials-guide` + `@switch-view` / `@toggle-credentials` a `AppNavbar`, y restablece `showCredentialsGuide = false` en `handleLogout()` y `switchView()`.
    - `AppNavbar.js`: conserva intacta `.vg-navbar__session` en `v-else-if="user"` (`MobileShellLayoutGuardTest.mjs` §1.2/§1.15), renderiza selector de perfil y credenciales para `isTechnicianSession`, compacta *Ayuda* y *Credenciales demo* a solo icono `>= 44 px` en `<= 640 px`, hace flexible `profile-view-select` (`min-width: 0; flex: 1 1 0`) y reserva espacio para `Salir` + `navbar-offline-queue-badge` sin overflow en `360 px` (`QA-15`).
    - `ModalDialog.js`: añade 2 props opt-in retrocompatibles: `mobileSheet: { type: Boolean, default: false }` y `closeOnEscape: { type: Boolean, default: true }` (`QA-9`).
    - `styles.css`: define `.vg-tech-shell`, `.vg-tech-bottom-nav` fija `< 768 px` (`56 px + env(safe-area-inset-bottom)`) que pasa a barra superior `>= 768 px` (máx. `720 px`), `.vg-tech-filter-strip`, `.vg-tech-active-section`, `.vg-route-card*` (barra rápida `44×44 px`, CTA `48 px`, `scroll-margin-top: 84px; scroll-margin-bottom: 92px`), `.vg-bottom-sheet*`, `.vg-modal-sheet-mobile` (`92dvh`, cabecera fija, cuerpo `overscroll-behavior: contain`, pie pegado con `safe-area-inset-bottom`), `.vg-skeleton*`, inputs `>= 16 px` en `< 768 px` y `touch-action: manipulation` (`0` hex nuevos).
  - **TDD (RED → GREEN):**
    - RED: añadir pruebas en `UIComponentsTest.mjs` para `isTechnicianAuthenticated`, compactación navbar `360 px` y props `mobileSheet` / `closeOnEscape` de `ModalDialog.js`; confirmar fallo antes de editar producción.
    - GREEN: implementar cambios en `App.js`, `AppNavbar.js`, `ModalDialog.js` y `styles.css`.
  - **Comando de verificación:**
    `node --test tests/unit/UIComponentsTest.mjs tests/unit/MobileShellLayoutGuardTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs tests/unit/WcagContrastTest.mjs tests/unit/DesignTokenDebtRatchetTest.mjs tests/unit/FrontendTemplateCompileTest.mjs` y `php tests/unit/DesignTokensTest.php`
  - **Riesgo estimado:** Medio (`Risk: item 3` — `App.js`, `AppNavbar.js` y `ModalDialog.js` son compartidos por Sede y Coordinador; exige verificar invariantes de ambos canales y props opt-in retrocompatibles).
  - **Cierre (2026-12-18):** RED observado antes de editar producción: `node --test` exit `1` con `UIComponentsTest.mjs` 61/71 (10 fallos nuevos: 5.1, 5.2, 5.4–5.11) y el resto de guardas base en verde (`MobileShellLayoutGuardTest.mjs` 21/21, `LegacyButtonPaletteRetirementTest.mjs` 18/18, `WcagContrastTest.mjs` 37/37, `DesignTokenDebtRatchetTest.mjs` 3/3, `FrontendTemplateCompileTest.mjs` 15/15). GREEN: `App.js` añade `isTechnicianAuthenticated` (`Boolean(store.state.user && store.state.user.role === 'TECHNICIAN' && store.state.token)`) y oculta `.vg-profile-bar` cuando `currentView === 'technician' && isTechnicianAuthenticated` manteniendo State A y las guardas de Coordinador/Sede; `AppNavbar.js` añade la clase `vg-navbar--technician-session`, amplía los controles compactos (`profile-view-select` + `profile-credentials-toggle`) a `(isSiteSession && location) || isTechnicianSession` con `data-site-code` seguro y conserva `.vg-navbar__session` bajo `v-else-if="user"`; `ModalDialog.js` añade las props opt-in `mobileSheet` (`false`) y `closeOnEscape` (`true`), bloquea `Escape` cuando `closeOnEscape === false`, marca `vg-modal-sheet-mobile`/`vg-modal-backdrop--sheet` y aplica `maxHeight: mobileSheet ? '92dvh' : '90vh'` con clases `vg-modal__header`/`vg-modal__body`/`vg-modal__footer`; `styles.css` añade el bloque M47 (`0` hex nuevos) con `.vg-tech-shell`, `.vg-tech-bottom-nav` (fija `< 768 px` de `56 px + env(safe-area-inset-bottom, 0px)` y barra superior estática `>= 768 px` de hasta `720 px`), `.vg-tech-filter-strip`, `.vg-tech-active-section`, `.vg-route-card*` (`44×44 px` en barra rápida, CTA `48 px`, `scroll-margin-top: 84px; scroll-margin-bottom: 92px`), `.vg-bottom-sheet*`, `.vg-modal-sheet-mobile` (`92dvh`, `overscroll-behavior: contain`, pie con `safe-area-inset-bottom`, CTA `48 px`), `.vg-skeleton*`, inputs `16 px` en móvil, `touch-action: manipulation`, supresión de movimiento en `prefers-reduced-motion: reduce` y compactación del navbar técnico a `360 px` (`>= 44 px` solo icono, selector flexible `min-width: 0; flex: 1 1 0`, `Salir` + badge sin desbordamiento); `UIComponentsTest.mjs` alinea 4.5 a la nueva condición y añade el grupo 5 (5.1–5.11). Evidencia: `UIComponentsTest.mjs` **71/71**; `MobileShellLayoutGuardTest.mjs` **21/21**; `LegacyButtonPaletteRetirementTest.mjs` **18/18**; `WcagContrastTest.mjs` **37/37**; `DesignTokenDebtRatchetTest.mjs` **3/3**; `FrontendTemplateCompileTest.mjs` **15/15 (91 plantillas / 6.513 expresiones)**; `DesignTokensTest.php` **34/34**; regresiones de canales vecinos: `UIComponentsTest.php` **22/22**, `ConnectionStateBannerTest.mjs` **53/53**, `CoordinatorLoginShellGuardTest.mjs` **18/18**, `CoordinatorButtonVariantsGuardTest.mjs` verde, `CoordinatorZeroEmojiGuardTest.mjs` **15/15**, `LocationPortalZeroEmojiGuardTest.mjs` **14/14**, `OfflinePwaAssetsAndUiGuardTest.mjs` **47/47** y `QrReportViewTest.mjs` **48/48**; `node --check` en `App.js`, `AppNavbar.js`, `ModalDialog.js` y `UIComponentsTest.mjs` limpio; `git diff --check` limpio; 0 cambios en `src/`, `database/`, `OfflineStorage.js`, `OfflineSyncManager.js`, hojas A4 y vistas M48–M49; 0 dependencias.

- [x] **T-M47-03 · Rediseño nuclear de `TechnicianRouteView.js` (`87/63 → 0/0`) y `OfflineSyncTrayModal.js` (`0/7 → 0/0`)**
  - **Requisitos:** `RF-01`–`RF-04`, `RNF-01`–`RNF-05`, `D1`–`D4`, `C1`–`C7`, `Q2`–`Q6`, `QA-2`, `QA-3`, `QA-4`, `QA-5`, `QA-7`, `QA-8`, `QA-9`, `QA-10`, `QA-11`, `QA-12`, `QA-13`, `QA-14`, `K1`–`K3`.
  - **Ficheros:**
    - Modificar: `public/assets/js/views/TechnicianRouteView.js`, `public/assets/js/components/OfflineSyncTrayModal.js`.
    - Test (modificar / verificar): `tests/unit/TechnicianRouteViewTest.mjs` (L250–253, L295–305, L1158, L1831 + nuevas pruebas), `tests/unit/TechnicianMyHoursModalTest.mjs` (L207–215), `tests/unit/TechnicianStopCommentsBadgeTest.mjs` (L136), `tests/frontend/technician_and_coordinator_synergy.test.mjs` (L327, L336), `tests/unit/OpportunisticFrontendIntegrationTest.mjs` (L242), `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` (§5.4, preservando L462–469), `tests/unit/TechnicianRouteViewTest.php`, `tests/unit/TechnicianShiftViewTest.mjs`, `tests/unit/TechnicianDeepLinkTest.mjs`, `tests/frontend/technician_route_view.test.mjs`.
  - **Interfaces / Contratos:**
    - `TechnicianRouteView.js`: State A editorial; cabecera compacta `.vg-tech-route-header` (`~56–64 px`, píldora de turno / `Iniciar turno`, píldora red, botón `Actualizar`); barra inferior de 4 destinos (`route`, `preventive`, `van` lazy + badge `offlineSnapshot?.van_stock?.active_dispatched_order` + `@summary-updated`, `more` con `Metrics`, `Mis Horas`, `Cuarentenas`, `Actas APPCC`, `btn-quick-guide`); bloque `tech-active-stops-section` («En curso ahora») + `tech-pending-critical-banner` encima (deduplicado con `tech-cold-chain-route-warning`, salto en 1 toque); refresco no destructivo (`Q2`); deep link forzando `'route'` + limpiando filtro si oculta el ticket (`QA-13`); tarjeta podada en 3 zonas (`GPS`, `Llamar`, `Chat`, `••• Más` + `Resolver avería` / `Pausar`); sheets `tech-stop-more-sheet`, `tech-pause-choice-sheet` y `tech-shift-sheet` con unicidad de `btn-pause-no-access` / `btn-resume-pending-info` (`QA-14`); puertas Art. II (`btn-spoilage-lift`, `btn-technician-batch-recall`) nunca ocultas; protección de borrador sucio (`mobileSheet`, `:close-on-backdrop="!isDirty"`, `:close-on-escape="!isDirty"`).
    - `OfflineSyncTrayModal.js`: tira compacta de `44 px` en estado sano mostrando `connectionLabel` (texto limpio + `<VgIcon>`, sin `🟢/🟠/🔵`) y `ageLabel` (`tabular-nums`), expansión automática en `OFFLINE` / `> 4h` / `> 12h` / cola / conflictos, saneado de `'⚠️ '` / `'🔒 '` desde `OfflineStorage.js` (`QA-8`), preservación de `>= 3` `min-height: 44px` y `border: 1px solid var(--color-hairline)` (`QA-12`).
  - **TDD (RED → GREEN):**
    - RED: actualizar aserciones literales legacy en las suites afectadas (sin relajar reglas funcionales ni Art. V.4) y añadir pruebas para «En curso ahora», `tech-pending-critical-banner`, tira `44 px` offline, refresco no destructivo `Q2`, deep link `QA-13` y unicidad `QA-14`; observar fallo antes de editar producción.
    - GREEN: implementar el rediseño de `TechnicianRouteView.js` y `OfflineSyncTrayModal.js` con `0` hex y `0` emojis.
  - **Comando de verificación:**
    `node --test tests/unit/TechnicianRouteViewTest.mjs tests/unit/TechnicianMyHoursModalTest.mjs tests/unit/TechnicianStopCommentsBadgeTest.mjs tests/frontend/technician_and_coordinator_synergy.test.mjs tests/unit/OpportunisticFrontendIntegrationTest.mjs tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs tests/unit/TechnicianShiftViewTest.mjs tests/unit/TechnicianDeepLinkTest.mjs tests/frontend/technician_route_view.test.mjs` y `php tests/unit/TechnicianRouteViewTest.php`
  - **Riesgo estimado:** Alto (`Risk: item 2, item 3` — superficie de guardas sanitarias Art. II, cola offline/sincronización y preservación de contratos de las 31 suites; verificación independiente requerida al cerrar).
  - **Cierre (2026-12-18):** RED observado antes de editar producción (`node --test` exit `1`): `OfflinePwaAssetsAndUiGuardTest.mjs` 46/50 (5.4, 5.6, 5.7, 5.8), `TechnicianDeepLinkTest.mjs` 17/18 (4.6), `TechnicianStopCommentsBadgeTest.mjs` 28/31 (1.2, 1.4, 1.8), `TechnicianRouteViewTest.mjs` (2.1, 2.10, 2.12, 11.1, 20.1, 20.2, 23.1–23.3 y aborto en 23.4 por `vanBadgeCount` inexistente) y `TechnicianRouteViewTest.php` 7/10 (2.1, 3.1, 3.2); en verde desde RED: `TechnicianMyHoursModalTest.mjs` 35/35, `TechnicianShiftViewTest.mjs` 43/43, `technician_and_coordinator_synergy.test.mjs` 23/23, `OpportunisticFrontendIntegrationTest.mjs` 72/72 y `technician_route_view.test.mjs` 25/25. GREEN: `TechnicianRouteView.js` queda en `0` hex / `0` emojis con shell `.vg-tech-shell`, cabecera compacta `.vg-tech-route-header` (identidad, turno `btn-shift-pill`, red `btn-open-offline-tray`, `Actualizar`), barra inferior/superior `.vg-tech-bottom-nav` de 4 destinos (`route`, `preventive`, `van` lazy + `vanBadgeCount` desde snapshot local y `@summary-updated`, `more` con `Metrics`, `Mis Horas`, `Cuarentenas`, `Actas APPCC` y guía rápida), filtros `.vg-tech-filter-strip`, listas «En curso ahora» (`tech-active-stops-section`) conservando orden de dominio, banner crítico Art. II `tech-pending-critical-banner` con salto `scrollToPendingCriticalStop`, refresco no destructivo `Q2` con `btn-retry-route`/`Reintentar`, deep link `QA-13`, tarjeta podada en 3 zonas (barra rápida `GPS`/`Llamar`/`Chat (N)`/`Más` con objetivos `>= 44 px` y CTA `48 px`), sheets excluyentes `tech-stop-more-sheet`, `tech-pause-choice-sheet` y `tech-shift-sheet` (`QA-14`), puertas sanitarias `btn-spoilage-lift`/`btn-technician-batch-recall` siempre en la tarjeta y hojas de formulario con `:mobile-sheet="true"` y bloqueo de cierre por borrador sucio (`resolveDraftIsDirty`, `offlinePauseDraftIsDirty`, `offlineCommentDraftIsDirty`, `offlineChecklistDraftIsDirty`); `OfflineSyncTrayModal.js` queda en `0` hex / `0` emojis con tira compacta `44 px` (`isCompactState`), `<VgIcon>`, saneado de prefijos emoji (`QA-8`), `min-height: 44px` y `border: 1px solid var(--color-hairline)`. Evidencia GREEN: `TechnicianRouteViewTest.mjs` **198/198**, `OfflinePwaAssetsAndUiGuardTest.mjs` **50/50**, `TechnicianMyHoursModalTest.mjs` **35/35**, `TechnicianStopCommentsBadgeTest.mjs` **31/31**, `technician_and_coordinator_synergy.test.mjs` **23/23**, `OpportunisticFrontendIntegrationTest.mjs` **72/72**, `TechnicianShiftViewTest.mjs` **43/43**, `TechnicianDeepLinkTest.mjs` **18/18**, `technician_route_view.test.mjs` **25/25**, `TechnicianRouteViewTest.php` **10/10**; vecinos (`Risk: item 2, item 3`): `UIComponentsTest.mjs` **71/71**, `FrontendTemplateCompileTest.mjs` **15/15**, `DesignTokenDebtRatchetTest.mjs` **3/3**, `LegacyButtonPaletteRetirementTest.mjs` **18/18** y 13 suites técnicas/vecinas adicionales en verde (17/17 suites); `node --check` limpio en ambos archivos, `git diff --check` limpio, `0` cambios en `src/`, `database/`, `constitution.md`, `OfflineStorage.js`, `OfflineSyncManager.js` ni `public/docs/`; `0` dependencias.

- [x] **T-M47-04 · Bloque 2a: `TechnicianPreventiveRouteTab.js`, `TechnicianChecklistModal.js` y `TechnicianReinspectionModal.js` (`187` hex / `59` emojis → `0/0`)**
  - **Requisitos:** `RF-03.3`, `RF-05.2`, `RNF-01`, `RNF-04`, `D3`, `D5`, `QA-9`, `QA-11`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/TechnicianPreventiveRouteTab.js` (`77/34`), `public/assets/js/components/TechnicianChecklistModal.js` (`72/17`), `public/assets/js/components/TechnicianReinspectionModal.js` (`38/8`).
    - Test (modificar / verificar): `tests/unit/TechnicianPreventiveRouteTabTest.mjs`, `tests/unit/TechnicianChecklistAndReinspectionTest.mjs`, `tests/unit/OpportunisticFrontendIntegrationTest.mjs` (L309), `tests/frontend/technician_usage_wear_ui.test.mjs`, `tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs`.
  - **Interfaces / Contratos:**
    - Eliminación completa de hex y emojis mediante `<VgIcon>` y tokens «Estudio Cálido»; `TechnicianChecklistModal` y `TechnicianReinspectionModal` usan `:mobile-sheet="true"`, pie pegado `48 px`, inputs `>= 16 px` y protección de borrador sucio (`!isDirty`); preservación de `offline-preventive-seal-block` Art. II en `TechnicianPreventiveRouteTab.js`.
  - **TDD (RED → GREEN):**
    - RED: actualizar `OpportunisticFrontendIntegrationTest.mjs` L309 y añadir pruebas de `0` hex / `0` emojis + hoja móvil / protección `!isDirty` en `TechnicianPreventiveRouteTabTest.mjs` y `TechnicianChecklistAndReinspectionTest.mjs`; observar fallo.
    - GREEN: migrar los 3 archivos a `0` hex / `0` emojis.
  - **Comando de verificación:**
    `node --test tests/unit/TechnicianPreventiveRouteTabTest.mjs tests/unit/TechnicianChecklistAndReinspectionTest.mjs tests/unit/OpportunisticFrontendIntegrationTest.mjs tests/frontend/technician_usage_wear_ui.test.mjs tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs`
  - **Riesgo estimado:** Alto (`Risk: item 2, item 3` — preserva guardas sanitarias de checklist y precinto preventivo offline Art. II).
  - **Cierre (2026-12-18):** RED observado antes de editar producción (`node --test` exit `1`): `OpportunisticFrontendIntegrationTest.mjs` 71/72 (fallo 4.1a aún con `➕ Otra máquina en esta sede`); `TechnicianChecklistAndReinspectionTest.mjs` con fallos 4.1 (hex/emojis) y 4.2 (sin `ModalDialog` móvil, `VgIcon`, `!isDirty` ni CTA `48 px`) y aborto en 4.3 por `computed.isDirty` inexistente; `TechnicianPreventiveRouteTabTest.mjs` con fallos 6.1 (hex/emojis), 6.2 (`VgIcon`/tokens/testids), 6.3 (chips de estado con hex/emojis), 6.4 (modal `USAGE_WEAR` fuera de `ModalDialog`) y aborto en 6.5 por `computed.usageWearDraftIsDirty` inexistente; en verde desde RED `technician_usage_wear_ui.test.mjs` (23 aserciones) y `restocker_and_technician_batch_recall_ui.test.mjs` (25 aserciones). GREEN: `TechnicianPreventiveRouteTab.js`, `TechnicianChecklistModal.js` y `TechnicianReinspectionModal.js` quedan en `0` hex / `0` emojis; Checklist y Reinspección se montan sobre `<ModalDialog :mobile-sheet="true">` con pie pegado (`min-height: 48px`), inputs `>= 16 px`, `<VgIcon>`, tokens «Estudio Cálido» y bloqueo de borrador sucio (`!isDirty` en backdrop, Escape y botón de cierre, con computed `isDirty`); PreventiveRouteTab registra `<VgIcon>` y `<ModalDialog>`, limpia `getStatusChip` a tokens e iconos lineales (`calendar`, `alert-triangle`, etc.), migra el modal `USAGE_WEAR` a hoja móvil con `usageWearDraftIsDirty`, conserva flujo offline `UsageWearOfflineQueue` y testids, y `TechnicianRouteView.js` preserva `offline-preventive-seal-block` y `offlineChecklistSealRequired` (sin cambios en la vista); `OpportunisticFrontendIntegrationTest.mjs` 4.1a valida texto limpio sin `➕`. Evidencia: `TechnicianPreventiveRouteTabTest.mjs` **28/28 aserciones**; `TechnicianChecklistAndReinspectionTest.mjs` **37/37 aserciones**; `OpportunisticFrontendIntegrationTest.mjs` **72/72**; `technician_usage_wear_ui.test.mjs` **23/23**; `restocker_and_technician_batch_recall_ui.test.mjs` **25/25**; vecinos (`Risk: item 2, item 3`): 12 suites verdes (`UIComponentsTest` 12/12, `FrontendTemplateCompileTest`, `DesignTokenDebtRatchetTest`, `LegacyButtonPaletteRetirementTest`, `TechnicianRouteViewTest`, `OfflinePwaAssetsAndUiGuardTest`, `TechnicianShiftViewTest`, `TechnicianMyHoursModalTest`, `PreventiveTabsTest`, `CoordinatorPreventiveComponentsTest`, `TechnicianOpportunisticModalTest`, `TechnicianSparePartsModalsTest`); `node --check` de los 3 archivos y `git diff --check` limpios; `0` cambios en `src/`, `database/`, `constitution.md`, `OfflineStorage.js`, `OfflineSyncManager.js`, hojas `@media print` ni `public/docs/`; `0` dependencias.

- [ ] **T-M47-05 · Bloque 2b: `TechnicianSparePartsPauseModal.js`, `TechnicianResolutionPartsBlock.js`, `TechnicianMetricsView.js` y `TechnicianMachineHistoryModal.js` (`199` hex / `23` emojis → `0/0`)**
  - **Requisitos:** `RF-02`, `RF-03.3`, `RF-05.2`, `RNF-01`, `RNF-04`, `D3`, `D5`, `Q2`, `Q4`, `QA-9`, `QA-11`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/TechnicianSparePartsPauseModal.js` (`70/6`), `public/assets/js/components/TechnicianResolutionPartsBlock.js` (`68/8`), `public/assets/js/views/TechnicianMetricsView.js` (`49/5`), `public/assets/js/components/TechnicianMachineHistoryModal.js` (`12/4`).
    - Test (modificar / verificar): `tests/unit/TechnicianSparePartsModalsTest.mjs` (L202), `tests/unit/TechnicianMachineHistoryModalTest.mjs`.
  - **Interfaces / Contratos:**
    - `TechnicianSparePartsPauseModal.js`: hoja móvil `92dvh` con protección de borrador sucio (`!isDirty`), inputs `>= 16 px`, `0` hex / `0` emojis.
    - `TechnicianResolutionPartsBlock.js`: tokens «Estudio Cálido», `.vg-btn` `>= 44 px`, `0` hex / `0` emojis.
    - `TechnicianMetricsView.js`: KPIs `tabular-nums`, selector de periodo `.vg-btn`, refresco no destructivo (`Q2`), estricto aislamiento por `technician_id` Art. V.4, `0` hex / `0` emojis.
    - `TechnicianMachineHistoryModal.js`: hoja de consulta de cierre inmediato (`Q4`), `.vg-modal-section`, `<VgIcon>`, `0` hex / `0` emojis.
  - **TDD (RED → GREEN):**
    - RED: alinear `TechnicianSparePartsModalsTest.mjs` L202 y añadir guardas `0` hex / `0` emojis + `Q2`/`Q4` en las suites de este bloque; observar fallo.
    - GREEN: migrar los 4 archivos a `0` hex / `0` emojis.
  - **Comando de verificación:**
    `node --test tests/unit/TechnicianSparePartsModalsTest.mjs tests/unit/TechnicianMachineHistoryModalTest.mjs tests/unit/FrontendTemplateCompileTest.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — migración de tokens, iconos y hojas de UI sobre contratos existentes).

- [ ] **T-M47-06 · Bloque 2c: `TechnicianRouteMapModal.js` (`10/6 → 0/0`) y rebaja de `DesignTokenDebtRatchetTest.mjs` (`531 → <= 48`)**
  - **Requisitos:** `RF-05.2`, `D5`, `QA-6`, `QA-11`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/TechnicianRouteMapModal.js` (`10/6`), `specs/technical/auditoria_arquitectura_triage.md` (§6).
    - Test (modificar): `tests/unit/TechnicianRouteMapModalTest.mjs` (L252–256, L432–434), `tests/unit/DesignTokenDebtRatchetTest.mjs` (`CEILING <= 48`).
  - **Interfaces / Contratos:**
    - `TechnicianRouteMapModal.js`: mantiene proyección Mercator + SVG nativo; resuelve los 5 colores de parada dinámicamente desde CSS Custom Properties (`--color-chart-ochre`, `--color-chart-crimson`, `--color-chart-slate`, `--color-chart-sage`, `--color-chart-neutral`) vía `getComputedStyle` (`QA-6`), elimina sus 10 hex y 6 emojis y usa hoja de consulta de cierre inmediato (`Q4`).
    - `DesignTokenDebtRatchetTest.mjs`: rebaja `CEILING` de `531` a **`<= 48`** y `auditoria_arquitectura_triage.md` §6 registra el nuevo hito.
  - **TDD (RED → GREEN):**
    - RED: fijar el nuevo `CEILING` en `DesignTokenDebtRatchetTest.mjs` y actualizar `TechnicianRouteMapModalTest.mjs` (L252–256 y L432–434); observar fallo antes de editar el modal.
    - GREEN: migrar `TechnicianRouteMapModal.js` y actualizar `auditoria_arquitectura_triage.md` §6.
  - **Comando de verificación:**
    `node --test tests/unit/TechnicianRouteMapModalTest.mjs tests/unit/DesignTokenDebtRatchetTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — migración acotada al mapa SVG y trinquete global).

- [ ] **T-M47-07 · Bloque 3a: Cero emojis y ergonomía en los 7 archivos ya sin hex (`26` emojis → `0`)**
  - **Requisitos:** `RF-01.3`, `RF-03.3`, `RF-05.1`, `RF-05.2`, `C1`, `Q2`, `Q4`, `Q5`, `QA-5`, `QA-7`, `QA-9`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/TechnicianVanStockPanel.js` (`0/8`), `public/assets/js/components/PendingInfoPauseModal.js` (`0/6`), `public/assets/js/components/TechnicianServiceSheetBlock.js` (`0/4`), `public/assets/js/components/TechnicianOpportunisticModal.js` (`0/3`), `public/assets/js/components/TechnicianSanitaryQuarantineListModal.js` (`0/3`), `public/assets/js/components/TechnicianResolutionRefundBlock.js` (`0/1`), `public/assets/js/components/TechnicianSanitaryResolutionBlock.js` (`0/1`).
    - Test (modificar / verificar): `tests/unit/TechnicianVanStockPanelTest.mjs`, `tests/unit/PendingInfoPauseModalTest.mjs`, `tests/unit/TechnicianServiceSheetBlockTest.mjs`, `tests/unit/TechnicianOpportunisticModalTest.mjs`, `tests/unit/TechnicianResolutionRefundBlockTest.mjs`, `tests/unit/TechnicianSanitaryResolutionBlockTest.mjs`.
  - **Interfaces / Contratos:**
    - `TechnicianVanStockPanel.js`: `0` emojis, KPIs `tabular-nums`, refresco no destructivo (`Q2`) y emisión `@summary-updated` con `{ pending_workshop_deliveries_count }` al cargar o confirmar recepción (`QA-7`).
    - `PendingInfoPauseModal.js`: añade `vgIcon` (`'building'`, `'map-pin'`, `'zap'`, `'key'`) en `PAUSE_REASON_CATEGORIES`, renderiza botones `>= 44 px` con `<VgIcon>` sin emojis (`QA-5`) y usa hoja móvil `92dvh` con protección de borrador sucio (`Q4`/`QA-9`).
    - `TechnicianOpportunisticModal.js`: hoja móvil `92dvh` con protección de borrador sucio (`Q4`/`QA-9`) y preservación Art. V.2 y Art. V.5 (`<= 5 MB`).
    - `TechnicianSanitaryQuarantineListModal.js`: hoja de consulta de cierre inmediato (`Q4`) con alertas carmesí Art. II.
    - `TechnicianServiceSheetBlock.js`, `TechnicianResolutionRefundBlock.js`, `TechnicianSanitaryResolutionBlock.js`: `0` emojis, `<VgIcon>`.
  - **TDD (RED → GREEN):**
    - RED: añadir aserciones para `PAUSE_REASON_CATEGORIES.vgIcon` en `PendingInfoPauseModalTest.mjs`, `@summary-updated` y `Q2` en `TechnicianVanStockPanelTest.mjs` y `0` emojis en el resto de suites del bloque; observar fallo.
    - GREEN: actualizar los 7 archivos con `0` hex y `0` emojis.
  - **Comando de verificación:**
    `node --test tests/unit/TechnicianVanStockPanelTest.mjs tests/unit/PendingInfoPauseModalTest.mjs tests/unit/TechnicianServiceSheetBlockTest.mjs tests/unit/TechnicianOpportunisticModalTest.mjs tests/unit/TechnicianResolutionRefundBlockTest.mjs tests/unit/TechnicianSanitaryResolutionBlockTest.mjs`
  - **Riesgo estimado:** Medio (`Risk: item 3` — `PendingInfoPauseModal.js` exporta `PAUSE_REASON_CATEGORIES` y sus contratos son compartidos por tests de ruta y pausa; mantener propiedad `icon` en el objeto hasta M48).

- [ ] **T-M47-08 · Bloque 3b: Guardia automatizado `TechnicianMobileZeroEmojiGuardTest.mjs` y `docs/design.md` (Oleada 3)**
  - **Requisitos:** `RF-06.1`, `RF-06.2`, `D6`, `C1`.
  - **Ficheros:**
    - Crear: `tests/unit/TechnicianMobileZeroEmojiGuardTest.mjs`.
    - Modificar: `docs/design.md`.
  - **Interfaces / Contratos:**
    - `TechnicianMobileZeroEmojiGuardTest.mjs` (siguiendo el patrón de `SitePortalZeroEmojiGuardTest.mjs` y `CoordinatorZeroEmojiGuardTest.mjs`): verifica `0` emojis ejecutables (`\p{Extended_Pictographic}|★|✕|✓|✗|✘`) y `0` hex en los **17 archivos activos** del canal Técnico e incluye auto-pruebas sintéticas de detección.
    - `docs/design.md` documenta la Oleada 3 (`M47`): shell de una mano, barra inferior fija `< 768 px`, «En curso ahora», tira offline `44 px` y hojas `92dvh`.
  - **TDD (RED → GREEN):**
    - RED: crear el guardia con comprobación de documentación en `docs/design.md` y observar fallo inicial antes de actualizar `docs/design.md` (o confirmar que detecta emojis sintéticos).
    - GREEN: actualizar `docs/design.md` y dejar el guardia en verde.
  - **Comando de verificación:**
    `node --test tests/unit/TechnicianMobileZeroEmojiGuardTest.mjs tests/unit/DesignTokenDebtRatchetTest.mjs tests/unit/WcagContrastTest.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none`).

- [ ] **T-M47-09 · Bloque 3c: Certificación visual Chromium (4 viewports) y no regresión `RestockerSatLayoutBrowserTest.php`**
  - **Requisitos:** `RF-06.2`, `RNF-01`, `RNF-03`, `RNF-05`, `D6`, `Q1`–`Q6`, `QA-8`, `QA-10`, `QA-13`, `QA-14`, `QA-15`, `QA-16`.
  - **Ficheros:**
    - Crear: `tests/frontend/technician_mobile_estudio_calido_layout_harness.html`, `tests/Support/TechnicianMobileEstudioCalidoLayoutBrowserRunner.mjs`, `tests/integration/TechnicianMobileEstudioCalidoLayoutBrowserTest.php`.
    - Verificar intacto: `tests/integration/RestockerSatLayoutBrowserTest.php` (`tests/Support/RestockerSatLayoutBrowserRunner.mjs`).
  - **Interfaces / Contratos:**
    - Certifica en Chromium real sobre `360×800`, `768×1024`, `1280×720` y `1440×900`: State A; State B con `.vg-profile-bar` oculta y `navbar-offline-queue-badge` a `360 px` sin overflow (`QA-15`); cabecera compacta y barra inferior `< 768 px` vs superior `>= 768 px`; primera parada visible en el primer viewport de `360×800`; `tech-pending-critical-banner` sobre «En curso ahora»; objetivos táctiles `>= 44×44 px` y `48 px`; sheets `••• Más`, `Pausar` y `Turno` con unicidad `btn-pause-no-access` (`QA-14`); hojas formulario `92dvh` con protección de borrador sucio; `Furgoneta` bajo demanda; tira offline `44 px` y copias `> 4 h` / `> 12 h` con `0` emojis en `innerText` (`QA-8`); deep link `?tech=1&ticket=...` (`QA-13`); y `0` errores JS.
  - **TDD (RED → GREEN):**
    - RED: crear la suite Chromium y ejecutarla contra el arnés real para detectar cualquier defecto de layout/overflow/contraste/foco en móvil, tablet o escritorio.
    - GREEN: corregir cualquier hallazgo detectado en los componentes o CSS M47 y dejar `TechnicianMobileEstudioCalidoLayoutBrowserTest.php` y `RestockerSatLayoutBrowserTest.php` al `100 %`.
  - **Comando de verificación:**
    `php tests/integration/TechnicianMobileEstudioCalidoLayoutBrowserTest.php` y `php tests/integration/RestockerSatLayoutBrowserTest.php`
  - **Riesgo estimado:** Bajo (`Risk: none` — suite de verificación e integración de arnés aislado).

- [ ] **T-M47-10 · Bloque 3d: Batería global (`php tests/run_all.php`), `DocMetricsGuard` y matriz de trazabilidad**
  - **Requisitos:** `RF-06.2`, `RNF-06`, `D6`, `Art. I`–`Art. VII`.
  - **Ficheros:**
    - Crear: `specs/47-ui-redesign-estudio-calido-technician-mobile/traceability-matrix.md`.
    - Modificar: `README.md`, `docs/features_pendientes.md`, `deploy/local/postgres/README.md`, `odd/tasks/ui-redesign-estudio-calido-technician-mobile.md`.
    - Verificar: `tests/unit/NewEngineChannelDocumentationTest.php` y `DocMetricsGuard`.
  - **Interfaces / Contratos:**
    - Recopila los conteos finales exactos observados tras ejecutar `php tests/run_all.php` y actualiza la frase/insignia canónica y el conteo `new_engine` para que `DocMetricsGuard` y `NewEngineChannelDocumentationTest.php` pasen al `100 %`, cerrando la matriz de trazabilidad con auditoría de `0` cambios en `src/`, `database/`, `OfflineStorage.js`, `OfflineSyncManager.js` y hojas A4.
  - **TDD (RED → GREEN):**
    - RED: ejecutar `php tests/run_all.php` para observar cualquier desfase de métricas en `DocMetricsGuard` / `NewEngineChannelDocumentationTest.php` tras añadir las 2 suites nuevas de M47.
    - GREEN: sincronizar documentación y `traceability-matrix.md`, volver a ejecutar `php tests/run_all.php` y verificar salida `exit 0` al `100 %`.
  - **Comando de verificación:**
    `php tests/run_all.php` y `php tests/unit/NewEngineChannelDocumentationTest.php`
  - **Riesgo estimado:** Bajo (`Risk: none` — cierre documental y verificación completa del sistema).
