# Plan de Tareas de Implementación (`tasks.md`): Consolidación «Estudio Cálido», Deuda Hex Cero y Auditoría Final (`50-ui-redesign-estudio-calido-polish-audit`)

**Módulo:** `50-ui-redesign-estudio-calido-polish-audit` (Oleada 6 · Deuda Hex Cero, Accesibilidad Transversal WCAG 2.1 AA y Auditoría Final)  
**Versión:** 1.1 (Alineado con `spec.md` v1.1, `plan.md` v1.1 y contrato técnico v1.1: `D1`–`D6`, `C1`–`C6`, `QA-1`–`QA-12`)  
**Estado:** v1.1 · Puerta SDD Fase 2 superada (2026-12-22) · En ejecución (`6/7` tareas completadas)  
**Metodología:** SDD (Specification-Driven Development) · TDD · Guardas de Diseño, WCAG 2.1 AA y Cero Emojis  
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)  

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    T1["T-M50-01: sw.js (v50)\n+ 10 suites SW"] --> T2["T-M50-02: CSS tokens,\n0 hex, WCAG, print"]
    T2 --> T3["T-M50-03: Poda CSS,\nZonas #3e5673, index.html"]
    T3 --> T4["T-M50-04: Banner, Offline,\ncáscara app.js"]
    T4 --> T5["T-M50-05: aria-label,\nh1 y MachineCard h3"]
    T5 --> T6["T-M50-06: GlobalEmojiGuard,\nRatchet, docs cierre"]
    T6 --> T7["T-M50-07: Chromium 7 vistas,\nrun_all, DocMetrics, matriz"]
```

| Tarea | Bloque | Descripción Resumida | Estado |
| :--- | :---: | :--- | :---: |
| **`T-M50-01`** | B1 | `public/sw.js` (`v49` → `v50`) + las 10 suites SW congeladas (`QA-1`) | ✅ Completada |
| **`T-M50-02`** | B1 | Deuda cromática cero CSS (`124 → 0` hex fuera de `:root`, `--color-text-inverse`), borde `.form-control`/`.form-select` `>= 3:1`, `:focus-visible` global, `prefers-reduced-motion` consolidado, `16px`/`44px` móvil Login/perfil, `.vg-profile-tab-btn`, `@media print` `body` blanco + `WcagContrastTest.mjs` Grupo 9 | ✅ Completada |
| **`T-M50-03`** | B1 | Poda segura de CSS muerto (`design-tokens.css` y `styles.css`, `C3`/`QA-4`), `DEFAULT_ZONE_COLOR` `#2560ff → #3e5673` (`QA-2`), y fallback carmesí en `public/index.html` | ✅ Completada |
| **`T-M50-04`** | B2 | Emojis compartidos a cero (`ConnectionStateBanner.js` con `<VgIcon>`, `OfflineStorage.js` sin glifos) + limpieza de `app.js` (único `<main>` en L402, `.vg-profile-tab-btn`, flash toast accesible con `.vg-btn-close`) | ✅ Completada |
| **`T-M50-05`** | B2 | Semántica WCAG en vistas: `aria-label` en 3 filtros de `CoordinatorDashboardView.js` y buscador de `CoordinatorFleetTab.js`, `<h1>` por superficie y fin de `h2 → h4` (`LocationPortalView.js` + `MachineCard.js`, `TechnicianRouteView.js`, `QrReportView.js`, `PublicRefundTrackingView.js`) | ✅ Completada |
| **`T-M50-06`** | B3 | Nueva guarda `GlobalUiZeroEmojiGuardTest.mjs`, endurecimiento `DesignTokenDebtRatchetTest.mjs` (JS + CSS + HTML), sincronía `auditoria_arquitectura_triage.md` §6 (`QA-8`) y cierre Oleada 6 en `docs/design.md` + `docs/roadmap_rediseno_estudio_calido.md` | ✅ Completada |
| **`T-M50-07`** | B3 | Portabilidad `/assets/js/app.js` en 3 arneses (`QA-12`), nueva suite transversal Chromium `EstudioCalidoFinalAuditBrowserTest.php` (7 superficies × 2 viewports, `Tab`, `reduced-motion`, `@media print`), `php tests/run_all.php`, `NewEngineChannelDocumentationTest.php` (`110 → 111`), `DocMetricsGuard` y `traceability-matrix.md` | ⏳ Pendiente |

---

## Detalle de Tareas

- [x] **T-M50-01 · Service Worker `public/sw.js` (`v49` → `v50`) y 10 suites congeladas de versión SW**
  - **Requisitos:** `RF-05.1`, `D6`, `QA-1`.
  - **Ficheros:**
    - Modificar: `public/sw.js`.
    - Test (modificar): `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`, `tests/unit/eva_dts_offline_queue.test.mjs`, `tests/unit/N8nChatScopeTest.mjs`, `tests/unit/usage_wear_offline_queue.test.mjs`, `tests/frontend/batch_recall_modals.test.mjs`, `tests/frontend/coordinator_product_loading_tab.test.mjs`, `tests/frontend/restocker_route_view.test.mjs`, `tests/frontend/restocking_bi_tab.test.mjs`, `tests/frontend/site_service_history_tab.test.mjs`, `tests/frontend/unit_economics_bi_tab.test.mjs`.
  - **Interfaces / Contratos:** `CACHE_NAME` pasa de `'vendguard-app-shell-v49'` a `'vendguard-app-shell-v50'`.
  - **TDD (RED → GREEN):**
    - RED: actualizar a `v50` las 10 suites y observar fallo con `public/sw.js` aún en `v49`.
    - GREEN: subir `CACHE_NAME` en `public/sw.js` a `'vendguard-app-shell-v50'`.
  - **Comando de verificación:**
    `node --test tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs tests/unit/eva_dts_offline_queue.test.mjs tests/unit/N8nChatScopeTest.mjs tests/unit/usage_wear_offline_queue.test.mjs tests/frontend/batch_recall_modals.test.mjs tests/frontend/coordinator_product_loading_tab.test.mjs tests/frontend/restocker_route_view.test.mjs tests/frontend/restocking_bi_tab.test.mjs tests/frontend/site_service_history_tab.test.mjs tests/frontend/unit_economics_bi_tab.test.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — bump de versión SW alineado en todas las suites).
  - **Cierre (2026-12-22):** RED observado antes de editar producción: comando oficial `node --test` exit `1` con las 10 suites SW en fallo al exigir `'vendguard-app-shell-v50'` frente a `public/sw.js` aún en `v49` (`OfflinePwaAssetsAndUiGuardTest`, `eva_dts_offline_queue`, `N8nChatScopeTest`, `usage_wear_offline_queue`, `batch_recall_modals`, `coordinator_product_loading_tab`, `restocker_route_view` ×2, `restocking_bi_tab`, `site_service_history_tab`, `unit_economics_bi_tab`). GREEN: `public/sw.js` (L25) eleva `CACHE_NAME` a `'vendguard-app-shell-v50'` y el comando oficial pasa `10/10` suites en verde (exit `0`): `25/25` (`batch_recall_modals`), `82` (`coordinator_product_loading_tab`), `408/408` (`restocker_route_view`), `58` (`restocking_bi_tab`), `38` (`site_service_history_tab`), `52` (`unit_economics_bi_tab`), `26/26` (`eva_dts_offline_queue`) y `29/29` (`usage_wear_offline_queue`). Evidencia: `node --check` limpio en `public/sw.js` y las 10 suites (`11/11`); `git diff --check` limpio; guardas transversales (`LegacyButtonPaletteRetirementTest.mjs`, `FrontendTemplateCompileTest.mjs`, `WcagContrastTest.mjs`, `DesignTokenDebtRatchetTest.mjs`) en verde (exit `0`); `0` referencias residuales a `vendguard-app-shell-v49` en `public/` y `tests/`; `0` cambios en `src/`, `database/`, `VgIcon.js`, `ConnectionStateBanner.js`, hojas A4 y `constitution.md`; `0` ficheros PHP modificados. **Risk:** none.

- [x] **T-M50-02 · Deuda cromática cero CSS, WCAG 1.4.11, `:focus-visible`, `prefers-reduced-motion`, móvil y `@media print`**
  - **Requisitos:** `RF-01.1`, `RF-02.1`, `RF-02.5`, `RF-02.6`, `RF-03.1`, `RF-03.2`, `RF-04.4`, `RF-05.2`, `D1`–`D3`, `D5`, `C4`, `C6`, `QA-5`, `QA-10`.
  - **Ficheros:**
    - Modificar: `public/assets/css/design-tokens.css`, `public/assets/css/styles.css`.
    - Test (modificar / verificar): `tests/unit/WcagContrastTest.mjs` (Grupo 9), `tests/unit/DesignTokensTest.php`, `tests/unit/LegacyButtonPaletteRetirementTest.mjs`.
  - **Interfaces / Contratos:**
    - `--color-text-inverse: #ffffff` en `:root`.
    - Re-mapear los `124` hex fuera de `:root` en `design-tokens.css` (§8–§12) a `var(--color-*)` y limpiar fallbacks hex redundantes.
    - Borde `var(--color-ink-muted)` (`>= 3:1`) en `.form-control` / `.form-select`.
    - Regla global `:focus-visible` (`outline: 2px solid var(--color-primary); outline-offset: 2px;`).
    - Consolidar `@media (prefers-reduced-motion: reduce)` cubriendo `.spinner-border`, modales, drawers, skeletons y transiciones globales sin ocultar estados.
    - En `styles.css`: `.vg-profile-tab-btn` (sin prefijo `.btn*`), `@media (max-width: 767px)` `16px`/`44px` en `#site-code-input`, `#access-code-input`, `.vg-profile-tabs__select`, y `@media print { body { background: var(--color-surface-card) !important; } }`.
    - No tocar `qr-print.css`, `metrics-print.css` ni `service-sheet.css`.
  - **TDD (RED → GREEN):**
    - RED: añadir Grupo 9 en `WcagContrastTest.mjs` (borde `.form-control`/`.form-select` `>= 3:1` + presencia de `:focus-visible`) y aserciones en `DesignTokensTest.php`; observar fallo.
    - GREEN: aplicar cambios en `design-tokens.css` y `styles.css`.
  - **Comando de verificación:**
    `node --test tests/unit/WcagContrastTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs; php tests/unit/DesignTokensTest.php`
  - **Riesgo estimado:** Alto (`Risk: item 3` — hojas compartidas por toda la aplicación).
  - **Cierre (2026-12-22):** RED observado antes de editar producción: `node --test` exit `1` (Grupo 9 de `WcagContrastTest.mjs`: `9.1` borde `.form-control`/`.form-select` en `--color-hairline` con fallback hex y `9.2` regla global `:focus-visible` ausente; `40/42` aserciones) y `php tests/unit/DesignTokensTest.php` exit `1` (Grupo 8 completa `8.1`–`8.8` en fallo: sin `--color-text-inverse`, `124` hex fuera de `:root`, borde de controles en hairline, sin `:focus-visible`, `prefers-reduced-motion` sin consolidar, sin `.vg-profile-tab-btn`, sin bloque móvil `16px`/`44px` y sin `@media print` blanco; `42/50`). GREEN: `design-tokens.css` declara `--color-text-inverse: #ffffff` en `:root`, re-mapea los `124` hex fuera de `:root` a tokens `var(--color-*)` y limpia fallbacks redundantes (`0` hex fuera de `:root`), fija borde `--color-ink-muted` en `.form-control`/`.form-select`, añade la regla global `:focus-visible` (`outline: 2px solid var(--color-primary); outline-offset: 2px;`) y consolida un único bloque `@media (prefers-reduced-motion: reduce)` (§14) para animaciones y transiciones; `styles.css` añade `.vg-profile-tab-btn`, `@media (max-width: 767px)` con `16px`/`44px` en `#site-code-input`, `#access-code-input` y `.vg-profile-tabs__select`, y `@media print` con `body { background: var(--color-surface-card) !important; }`. Evidencia: comando oficial `node --test tests/unit/WcagContrastTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs` `2/2` suites en verde (`42/42` aserciones, exit `0`) y `php tests/unit/DesignTokensTest.php` `50/50` (exit `0`); `node --check` limpio y `php -l` sin errores; `git diff --check` limpio; guardas transversales (`LegacyButtonPaletteRetirementTest.mjs`, `FrontendTemplateCompileTest.mjs`, `WcagContrastTest.mjs`, `DesignTokenDebtRatchetTest.mjs`) `4/4` en verde (exit `0`); `0` hex fuera de `:root` en `design-tokens.css` y `0` hex en `styles.css`; llaves CSS balanceadas; `0` selectores `.btn*`/`.qr-btn*`; `0` cambios en `src/`, `database/`, `VgIcon.js`, hojas A4, JS y `constitution.md`. **Risk:** item 3.

- [x] **T-M50-03 · Poda segura de CSS muerto, `DEFAULT_ZONE_COLOR` (`#3e5673`) y fallback de `public/index.html`**
  - **Requisitos:** `RF-01.2`, `RF-01.3`, `RF-04.5`, `D1`, `D5`, `C1`, `C3`, `QA-2`, `QA-4`.
  - **Ficheros:**
    - Modificar: `public/assets/css/design-tokens.css`, `public/assets/css/styles.css`, `public/assets/js/components/OperationalZoneManagementTab.js`, `public/index.html`.
    - Test (modificar / verificar): `tests/unit/OperationalZoneManagementTabTest.mjs`, `tests/unit/DesignTokensTest.php`, `tests/unit/LegacyButtonPaletteRetirementTest.mjs`.
  - **Interfaces / Contratos:**
    - Podar exclusivamente clases/custom properties muertas confirmadas tras re-check contra `:class` dinámicos, comentarios activos y tests (preservando `.qr-card`/`.qr-card-center`/`.qr-spinner`, `vg-public-timeline__node--*`, las 6 clases usadas solo por tests y todos los tokens de `DesignTokensTest.php`).
    - `export const DEFAULT_ZONE_COLOR = '#3e5673';` en `OperationalZoneManagementTab.js` (L61).
    - Fallback de error en `public/index.html` (L39–L41) usando `#fceceb`, `#c95b54`, `#8c2d27`, `#f2efe9`.
  - **TDD (RED → GREEN):**
    - RED: actualizar `OperationalZoneManagementTabTest.mjs` L324 (y aserciones ligadas al valor por defecto de alta) a `'#3e5673'`; observar fallo.
    - GREEN: actualizar `OperationalZoneManagementTab.js`, `public/index.html` y podar CSS muerto verificado.
  - **Comando de verificación:**
    `node --test tests/unit/OperationalZoneManagementTabTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs; php tests/unit/DesignTokensTest.php`
  - **Riesgo estimado:** Alto (`Risk: item 3` — poda de hojas globales y contrato `DEFAULT_ZONE_COLOR`).
  - **Cierre (2026-12-22):** RED observado antes de editar producción: comando oficial `node --test tests/unit/OperationalZoneManagementTabTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs` exit `1` (`2.5` en fallo al exigir `DEFAULT_ZONE_COLOR === '#3e5673'` con el JS aún en `'#2560ff'`; `1` fallo de `54` aserciones; `LegacyButtonPaletteRetirementTest` en verde) y `php tests/unit/DesignTokensTest.php` `50/50` (exit `0`). GREEN: `OperationalZoneManagementTab.js` (L61) fija `DEFAULT_ZONE_COLOR = '#3e5673'`; `public/index.html` migra el fallback de error de arranque de `#fff5f5`/`#feb2b2`/`#9b2c2c`/`#fee2e2` a `#fceceb`/`#c95b54`/`#8c2d27`/`#f2efe9`; poda CSS segura en `design-tokens.css` y `styles.css` (`13` custom properties muertas, `27` utilidades/componentes, `17` selectores `.qr-*` obsoletos y `6` clases de `styles.css`, conservando los selectores agrupados vivos `.form-select-sm`, `.vg-kpi-card[aria-pressed="true"]` y `.vg-restock-stop-card--fefo`, y todas las clases protegidas `C3`/`QA-4`). Evidencia: comando oficial `node --test` `2/2` suites en verde (`54/54` aserciones, exit `0`) y `php tests/unit/DesignTokensTest.php` `50/50` (exit `0`); `node --check` limpio en JS/MJS modificados (`php -l` N/A: `0` PHP modificados); `git diff --check` limpio; guardas transversales (`LegacyButtonPaletteRetirementTest.mjs`, `FrontendTemplateCompileTest.mjs`, `WcagContrastTest.mjs`, `DesignTokenDebtRatchetTest.mjs`) `4/4` en verde (exit `0`); `0` residuos de los candidatos podados en CSS; `0` hex en reglas fuera de `:root` en `design-tokens.css` y `0` hex reales en `styles.css`; llaves CSS balanceadas (`380/380` y `938/938`); `0` rojos Tailwind en `public/index.html`; `0` cambios en `src/`, `database/`, `VgIcon.js`, hojas A4 y `constitution.md`. **Risk:** item 3.

- [x] **T-M50-04 · Cero emojis en código compartido y limpieza de cáscara `app.js`**
  - **Requisitos:** `RF-02.3`, `RF-04.1`, `RF-04.2`, `RF-04.4`, `D2`, `D4`, `D5`, `C2`, `C5`, `QA-3`, `QA-5`, `QA-6`, `QA-9`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/ConnectionStateBanner.js`, `public/assets/js/utils/OfflineStorage.js`, `public/assets/js/app.js`.
    - Test (modificar / verificar): `tests/unit/ConnectionStateBannerTest.mjs`, `tests/unit/OfflineStorageAndSyncManagerTest.mjs`, `tests/unit/MobileShellLayoutGuardTest.mjs`, `tests/unit/FrontendTemplateCompileTest.mjs`.
  - **Interfaces / Contratos:**
    - `ConnectionStateBanner.js`: importar `VgIcon`, reemplazar `stateIcon` (`⚠️`/`✅`) por `stateIconName` (`'alert-triangle'`/`'check-circle'`) con `<VgIcon aria-hidden="true" />`, preservando `CONNECTION_STATUS_EVENT`, regiones vivas y `pointer-events: none` en `idle`.
    - `OfflineStorage.js`: retirar `⚠️ ` y `🔒 ` de L267 y L270 conservando mensaje y umbrales.
    - `app.js`: (a) 4 botones de perfil con `vg-profile-tab-btn` sin estilos inline; (b) flash toast con `:role="flashMessage.type === 'error' ? 'alert' : 'status'"` y `.vg-btn-close`; (c) contenedor L402 `<component :is="(currentView === 'qr' || currentView === 'tracking') ? 'div' : 'main'" ...>` preservando `<main class="vg-public-main">` en vistas públicas.
  - **TDD (RED → GREEN):**
    - RED: añadir aserciones en `ConnectionStateBannerTest.mjs` (uso de `VgIcon`, 0 emojis), `OfflineStorageAndSyncManagerTest.mjs` (0 emojis) y `MobileShellLayoutGuardTest.mjs` (`.vg-profile-tab-btn` y único `<main>`); observar fallo.
    - GREEN: implementar cambios en los 3 archivos.
  - **Comando de verificación:**
    `node --test tests/unit/ConnectionStateBannerTest.mjs tests/unit/OfflineStorageAndSyncManagerTest.mjs tests/unit/MobileShellLayoutGuardTest.mjs tests/unit/FrontendTemplateCompileTest.mjs`
  - **Riesgo estimado:** Alto (`Risk: item 2, item 3` — raíz global `app.js` y banner de red compartido por las 5 vistas).
  - **Cierre (2026-12-22):** RED observado antes de editar producción: comando oficial `node --test` exit `1` con `9` fallos nuevos —`ConnectionStateBannerTest.mjs` (7.4 y 8.1–8.4: sin `VgIcon`, `stateIcon` con `⚠️`/`✅`, contenedor `<main>` literal; `52/57`), `MobileShellLayoutGuardTest.mjs` (1.22–1.24: sin `.vg-profile-tab-btn` en los 4 botones, `<main>` literal y flash toast sin `role` ni `.vg-btn-close`; `21/24`) y `OfflineStorageAndSyncManagerTest.mjs` (14.8: emojis en `STALE_WARNING`/`EXPIRED_READONLY`; `93/94`)—; `FrontendTemplateCompileTest.mjs` en verde (`15/15`). GREEN: `ConnectionStateBanner.js` importa el `VgIcon` interno, lo declara en `components`, sustituye `stateIcon` por `stateIconName` (`'alert-triangle'`/`'check-circle'`) y renderiza `<VgIcon :name="stateIconName" size="sm" aria-hidden="true" />`; `OfflineStorage.js` retira los prefijos `⚠️ ` y `🔒 ` de `STALE_WARNING` y `EXPIRED_READONLY` conservando texto y umbrales; `app.js` usa `vg-profile-tab-btn` en los `4` botones de perfil sin estilos inline, añade `:role="flashMessage.type === 'error' ? 'alert' : 'status'"` y `.vg-btn-close` al flash toast, y cambia el contenedor de vistas por `<component :is="(currentView === 'qr' || currentView === 'tracking') ? 'div' : 'main'">` preservando `<main class="vg-public-main">` en las vistas públicas. Evidencia: comando oficial `4/4` suites en verde (exit `0`): `ConnectionStateBannerTest` `57/57`, `OfflineStorageAndSyncManagerTest` `94/94`, `MobileShellLayoutGuardTest` `24/24`, `FrontendTemplateCompileTest` `15/15` (`91` plantillas, `6741` expresiones); `node --check` limpio en los `6` JS/MJS modificados (`php -l` N/A: `0` PHP modificados); `git diff --check` limpio; guardas transversales (`LegacyButtonPaletteRetirementTest.mjs`, `FrontendTemplateCompileTest.mjs`, `WcagContrastTest.mjs`, `DesignTokenDebtRatchetTest.mjs`) `4/4` en verde (exit `0`); `0` emojis en los `3` JS de producción; `0` cambios en `src/`, `database/`, `VgIcon.js`, hojas A4 y `constitution.md`. **Risk:** item 2, item 3.

- [x] **T-M50-05 · Semántica WCAG en vistas: `aria-label` en filtros, `<h1>` por superficie y fin de `h2 → h4`**
  - **Requisitos:** `RF-02.2`, `RF-02.4`, `D2`, `QA-3`, `QA-7`.
  - **Ficheros:**
    - Modificar: `public/assets/js/views/CoordinatorDashboardView.js`, `public/assets/js/components/CoordinatorFleetTab.js`, `public/assets/js/views/LocationPortalView.js`, `public/assets/js/components/MachineCard.js`, `public/assets/js/views/TechnicianRouteView.js`, `public/assets/js/views/QrReportView.js`, `public/assets/js/views/PublicRefundTrackingView.js`.
    - Test (verificar / actualizar si aplica): `tests/unit/CoordinatorLoginShellGuardTest.mjs`, `tests/unit/CoordinatorTriageLayoutGuardTest.mjs`, `tests/unit/CoordinatorFleetTabTest.mjs`, `tests/unit/LocationPortalViewTest.mjs`, `tests/unit/TechnicianRouteViewTest.mjs`, `tests/unit/QrReportViewTest.mjs`, `tests/unit/PublicRefundTrackingViewTest.mjs`, `tests/integration/UnitEconomicsBiConstitutionalTest.php` (huella SHA-256 de `QrReportView.js`).
  - **Interfaces / Contratos:**
    - `aria-label` en los 3 `<select>` de filtro de `CoordinatorDashboardView.js` (L2952, L2967, L2979) y en el buscador de `CoordinatorFleetTab.js` (L248).
    - `<h1>` semántico visible en Login, Portal de Sede, Técnico, QR (`CONFIRMATION`, `LOAD_ERROR`, `NOT_FOUND`, `CAN_REPORT`) y Tracking activo, conservando tamaño/peso visual actual.
    - `MachineCard.js` (L275): `<h4>` → `<h3>` (sin salto `h2 → h4`).
  - **TDD (RED → GREEN):**
    - RED: verificar fallos de `aria-label` / `<h1>` / salto `h2 → h4` antes del ajuste.
    - GREEN: aplicar cambios semánticos mínimos y actualizar huella congelada de `QrReportView.js` si cambia.
  - **Comando de verificación:**
    `node --test tests/unit/CoordinatorLoginShellGuardTest.mjs tests/unit/CoordinatorTriageLayoutGuardTest.mjs tests/unit/CoordinatorFleetTabTest.mjs tests/unit/LocationPortalViewTest.mjs tests/unit/TechnicianRouteViewTest.mjs tests/unit/QrReportViewTest.mjs tests/unit/PublicRefundTrackingViewTest.mjs tests/unit/FrontendTemplateCompileTest.mjs; php tests/integration/UnitEconomicsBiConstitutionalTest.php`
  - **Riesgo estimado:** Medio (`Risk: item 3` — contratos de vistas y huella congelada de `QrReportView.js`).
  - **Cierre (2026-12-22):** RED observado antes de editar producción: comando oficial `node --test` exit `1` con `9` fallos nuevos —`CoordinatorTriageLayoutGuardTest.mjs` (1.7: selects de filtro sin `aria-label`; `6/7`), `CoordinatorFleetTabTest.mjs` (5.7: buscador sin `aria-label`; `28/29`), `LocationPortalViewTest.mjs` (9.15 y 9.16: login/sede aún en `<h2>` y `MachineCard` en `<h4>`; `94/96`), `TechnicianRouteViewTest.mjs` (23.17: login y cabecera sin `<h1>`; `202/203`), `QrReportViewTest.mjs` (7.19e y 7.28: ramas exclusivas aún en `<h2>`; `78/80`), `PublicRefundTrackingViewTest.mjs` (M49.21: sin `<h1>` en pickup/rectificación/estado; `40/41`)— y `CoordinatorLoginShellGuardTest.mjs` (`18/18`) + `FrontendTemplateCompileTest.mjs` (`15/15`) en verde; `php tests/integration/UnitEconomicsBiConstitutionalTest.php` `37/37` (producción aún intacta). GREEN: `CoordinatorDashboardView.js` añade `aria-label` a los `3` `<select>` de filtro (`'Filtrar por estado'`, `'Filtrar por urgencia'`, `'Filtrar por nivel de despacho'`) sin alterar `data-testid`; `CoordinatorFleetTab.js` añade `aria-label="Buscar máquina por código, modelo o planta"` al buscador; `LocationPortalView.js` promueve a `<h1>` el login (`Portal del Responsable`) y el nombre de sede (`.vg-location-portal-header__name`); `MachineCard.js` cambia el código de máquina de `<h4>` a `<h3>` (fin del salto `h2 → h4`); `TechnicianRouteView.js` promueve a `<h1>` el login (`Mi Ruta Técnica`) y la cabecera de ruta autenticada (mismos estilos inline con `margin: 0` y `font-size: 14px`, ramas excluyentes); `QrReportView.js` promueve a `<h1>` el título de las `4` ramas exclusivas (`CONFIRMATION`, `LOAD_ERROR`, `NOT_FOUND`, `CAN_REPORT`) conservando clases y `<main class="vg-public-main">`; `PublicRefundTrackingView.js` usa `<h1>` en pickup, rectificación y en `status_label` cuando la rama activa no muestra acción principal (`v-if="!showPickupPin && !canRectify"` + `<h2 v-else>`), manteniendo `<h2>` en timeline y `<main class="vg-public-main">`. Evidencia: comando oficial completo en verde (exit `0`): `CoordinatorLoginShellGuardTest` `18/18`, `CoordinatorTriageLayoutGuardTest` `7/7`, `CoordinatorFleetTabTest` `29/29`, `LocationPortalViewTest` `96/96`, `TechnicianRouteViewTest` `203/203`, `QrReportViewTest` `80/80`, `PublicRefundTrackingViewTest` `41/41`, `FrontendTemplateCompileTest` `15/15` (`91` plantillas, `6742` expresiones) y `php tests/integration/UnitEconomicsBiConstitutionalTest.php` `37/37` (exit `0`) con huellas SHA-256 normalizadas actualizadas de `CoordinatorDashboardView.js`, `LocationPortalView.js` y `QrReportView.js`; `node --check` limpio en los `13` JS/MJS modificados y `php -l` sin errores; `git diff --check` limpio; guardas transversales `4/4` en verde (exit `0`); `1` `<h1>` visible por rama activa; `MachineCard.js` con `0` `<h4>`; `0` cambios en `src/`, `database/`, `VgIcon.js`, hojas A4, CSS y `constitution.md`. **Risk:** item 3.

- [x] **T-M50-06 · Guarda `GlobalUiZeroEmojiGuardTest.mjs`, trinquete extendido y cierre documental**
  - **Requisitos:** `RF-01.4`, `RF-04.3`, `RF-05.4`, `D1`, `D4`, `D6`, `QA-8`.
  - **Ficheros:**
    - Crear: `tests/unit/GlobalUiZeroEmojiGuardTest.mjs`.
    - Modificar: `tests/unit/DesignTokenDebtRatchetTest.mjs`, `specs/technical/auditoria_arquitectura_triage.md` (§6), `docs/design.md`, `docs/roadmap_rediseno_estudio_calido.md`.
  - **Interfaces / Contratos:**
    - `GlobalUiZeroEmojiGuardTest.mjs` escanea `app.js`, `views/*.js`, `components/*.js` (excluyendo `vendor/`) y `utils/OfflineStorage.js` verificando `0` emojis UI (excluyendo `©` legal).
    - `DesignTokenDebtRatchetTest.mjs` exige JS `<= 1` (solo `DEFAULT_ZONE_COLOR = '#3e5673'`), `0` hex fuera de `:root` en `design-tokens.css` y `styles.css`, y ausencia de rojos Tailwind en `public/index.html`, sincronizado con `auditoria_arquitectura_triage.md` §6.
    - `docs/design.md` y `docs/roadmap_rediseno_estudio_calido.md` documentan cierre Oleada 6 (M50).
  - **TDD (RED → GREEN):**
    - Ejecutar las guardas nuevas/extendidas sobre el estado ya saneado y confirmar que detectan inyecciones sintéticas (auto-test interno).
  - **Comando de verificación:**
    `node --test tests/unit/GlobalUiZeroEmojiGuardTest.mjs tests/unit/DesignTokenDebtRatchetTest.mjs tests/unit/PublicViewsZeroEmojiGuardTest.mjs tests/unit/RestockerMobileZeroEmojiGuardTest.mjs tests/unit/TechnicianMobileZeroEmojiGuardTest.mjs tests/unit/LocationPortalZeroEmojiGuardTest.mjs tests/unit/CoordinatorZeroEmojiGuardTest.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — guardas y documentación).
  - **Cierre (2026-12-22):** RED observado antes de actualizar la documentación: comando oficial `node --test` exit `1` —`DesignTokenDebtRatchetTest.mjs` `8/9` (1.4 en fallo: el acta §6 aún no declaraba `CEILING = 1` ni el cierre M50) y `GlobalUiZeroEmojiGuardTest.mjs` `15/18` (3.1, 3.3 y 3.4 en fallo: `docs/design.md`, `docs/roadmap_rediseno_estudio_calido.md` y §6 sin cierre M50; el escaneo real ya daba `92` archivos y `0` glifos prohibidos y los `9` auto-tests sintéticos en verde)— y las `5` guardas de emojis previas en verde (`Coordinator` `15/15`, `LocationPortal` `14/14`, `PublicViews` `22/22`, `Restocker` `20/20`, `Technician` `16/16`). GREEN: `DesignTokenDebtRatchetTest.mjs` amplía a `9` aserciones (1.3 único literal `DEFAULT_ZONE_COLOR = '#3e5673'` en `OperationalZoneManagementTab.js`; 1.4 sincronía §6; 2.1/2.2 `0` hex fuera de `:root` en `design-tokens.css` y `styles.css` con auto-test 2.3; 3.1 `public/index.html` sin rojos Tailwind con auto-test 3.2); `tests/unit/GlobalUiZeroEmojiGuardTest.mjs` (nueva, `18` aserciones) recorre `app.js`, `utils/OfflineStorage.js`, `views/**` y `components/**` sin `vendor/` (`92` archivos auditados, `0` glifos prohibidos, `©` legal excluido, tablas legadas `PreventiveLabels.js`/`IncidentStatusPermissions.js` fuera del alcance), incluye `9` auto-tests sintéticos de detección y verifica la sincronía documental de cierre M50; `specs/technical/auditoria_arquitectura_triage.md` §6 cierra el hallazgo (`CERRADO (Oleada 6 · M50)`, tramo `Módulo 50 · T-M50-06`, `1` literal JS, `CEILING = 1`, `0` hex fuera de `:root`, `0` rojos Tailwind, `GlobalUiZeroEmojiGuardTest.mjs`; §6.1 y §6.2 sincronizados); `docs/design.md` añade el párrafo de cierre de la Oleada 6 (M50); `docs/roadmap_rediseno_estudio_calido.md` actualiza la ficha de la Oleada 6 (`Implementada en re-design-polish-audit`, `sw.js → v50`, `CEILING = 1`, guardas) —actualizado en disco, no versionado por estar en `.gitignore`—. Evidencia: comando oficial `7/7` suites en verde (exit `0`): `GlobalUiZeroEmojiGuardTest` `18/18`, `DesignTokenDebtRatchetTest` `9/9`, `PublicViewsZeroEmojiGuardTest` `22/22`, `RestockerMobileZeroEmojiGuardTest` `20/20`, `TechnicianMobileZeroEmojiGuardTest` `16/16`, `LocationPortalZeroEmojiGuardTest` `14/14` y `CoordinatorZeroEmojiGuardTest` `15/15`; `node --check` limpio en las `2` suites JS/MJS (`php -l` N/A: `0` PHP modificados); `git diff --check` limpio; guardas transversales `4/4` en verde (exit `0`); `0` cambios en `public/`, `src/`, `database/`, `constitution.md`, hojas A4 o dependencias. **Risk:** none.

- [ ] **T-M50-07 · Portabilidad arneses, auditoría final Chromium (7 superficies), `run_all`, `DocMetricsGuard` y matriz**
  - **Requisitos:** `RF-05.3`, `RF-05.4`, `RNF-01`–`RNF-05`, `D6`, `QA-11`, `QA-12`.
  - **Ficheros:**
    - Crear: `tests/Support/EstudioCalidoFinalAuditBrowserRunner.mjs`, `tests/integration/EstudioCalidoFinalAuditBrowserTest.php`, `specs/50-ui-redesign-estudio-calido-polish-audit/traceability-matrix.md`.
    - Modificar: `tests/frontend/site_portal_estudio_calido_layout_harness.html`, `tests/frontend/technician_mobile_estudio_calido_layout_harness.html`, `tests/frontend/restocker_mobile_estudio_calido_layout_harness.html` (`App.js → app.js`), `README.md`, `docs/features_pendientes.md`, `deploy/local/postgres/README.md`, `specs/50-ui-redesign-estudio-calido-polish-audit/plan.md`, `specs/50-ui-redesign-estudio-calido-polish-audit/tasks.md`.
  - **Interfaces / Contratos:**
    - `EstudioCalidoFinalAuditBrowserTest.php` declara `VENDGUARD_TEST_CATEGORY = 'new_engine'` (código `2` si falta navegador/Node `WebSocket`) y verifica las 7 superficies en `1440×900` y `360×800`: `0` overflow, `0` errores JS, `0` bajo contraste texto/borde, `1` `<main>`, `<h1>` presente sin saltos, `0` controles sin nombre accesible, `0` emojis (excepto `©`), foco visible por `Tab`, `prefers-reduced-motion` limpio, inputs `16px`/`44px` en Login/selector móvil y `body` blanco en `@media print`.
    - Sincronizar `new_engine` (`110 → 111`) y cifras finales de `php tests/run_all.php` en `DocMetricsGuard`.
  - **Comando de verificación:**
    `php tests/integration/EstudioCalidoFinalAuditBrowserTest.php; php tests/unit/NewEngineChannelDocumentationTest.php; php tests/run_all.php`
  - **Riesgo estimado:** Bajo (`Risk: none` — certificación, portabilidad de arneses y cierre documental).
