# Plan de Tareas de Implementación (`tasks.md`): Paridad «Estudio Cálido» en Subcomponentes de Coordinación y Gráficas `Chart.js` (`45-ui-redesign-estudio-calido-coordinator-subtabs`)

**Módulo:** `45-ui-redesign-estudio-calido-coordinator-subtabs` (Oleada 1b · Enfoque A en 3 Bloques)  
**Versión:** 1.2 (Alineado con `spec.md` v1.2, `plan.md` v1.2 y contrato técnico v1.2: `D1`–`D5`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-9`)<br>
**Estado:** v1.2 · Puerta SDD Fase 2 superada · En ejecución (`5/10` tareas)<br>
**Metodología:** SDD (Specification-Driven Development) · TDD · Guardas de Diseño, WCAG AA / 1.4.11 y Deuda Cromática  
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    T1["T-M45-01: Tokens Chart,\nPrimitivas CSS y docs/design.md"] --> T2["T-M45-02: ChartTheme.js\ny PWA sw.js v42"]
    T2 --> T3["T-M45-03: Ampliación\nVgIcon.js (59 iconos)"]
    T3 --> T4["T-M45-04: 5 Gráficas Chart.js\ny Mapa Territorial"]
    T4 --> T5["T-M45-05: Utils y 7\nComponentes Compartidos"]
    T5 --> T6["T-M45-06: Hex Preventivo,\nFlota, Zonas y QR"]
    T6 --> T7["T-M45-07: Hex Detalle, Repuestos,\nMétricas, Auditoría y Ratchet <= 903"]
    T7 --> T8["T-M45-08: 22 Subcomponentes 0-Hex\ny Guarda Cero Emojis"]
    T8 --> T9["T-M45-09: Chromium 4 Viewports\ny detector impeccable"]
    T9 --> T10["T-M45-10: Batería Global,\nSHA-256 y Trazabilidad"]
```

| Tarea | Bloque | Descripción Resumida | Estado |
| :--- | :---: | :--- | :---: |
| **`T-M45-01`** | B1 | Tokens `--color-chart-*` (`design-tokens.css`), primitivas CSS de paridad (`styles.css`), `docs/design.md`, `DesignTokensTest.php` y Grupo 7 de `WcagContrastTest.mjs` | ✅ Completada |
| **`T-M45-02`** | B1 | Helper `public/assets/js/utils/ChartTheme.js`, `public/sw.js` → `v42`, suite `ChartThemeTest.mjs` y actualización de `OfflinePwaAssetsAndUiGuardTest.mjs` (+ suites congeladas `v41`→`v42`) | ✅ Completada |
| **`T-M45-03`** | B1 | Ampliación consolidada de `VgIcon.js` (26 → 59 iconos lineales `1.5px`) y actualización de `tests/unit/VgIconTest.mjs` | ✅ Completada |
| **`T-M45-04`** | B1 | Migración de 5 gráficas `Chart.js` (`Pareto`, `RestockingBI`, `UnitEconomicsBI`) a `ChartTheme.js` + `markRaw()` + `try/catch` + `<VgIcon>`, y migración de `CoordinatorTerritorialMapTab.js` + `CoordinatorTerritorialMapTabTest.mjs` | ✅ Completada |
| **`T-M45-05`** | B2 | `utils/` (`AuditActionLabels`, `SuggestionFormat`, `PreventiveLabels` con puente `vgIcon`) + 7 compartidos (`IncidentCommentThreadModal`, `ModalDialog`, `SanitarySpoilage*`, `ServiceSheetModal`, `TroubleshootingGuideAccordion`, `QrBatchPrintView`) + sus tests y tonos AA en `WcagContrastTest.mjs` | ✅ Completada |
| **`T-M45-06`** | B2 | 7 componentes con hex: `CoordinatorPreventive*` (4), `CoordinatorFleetTab`, `OperationalZoneManagementTab` (`DEFAULT_ZONE_COLOR = '#2560ff'`) y `QrLabelModal` (popup `white`) + alineación de suites | ⏳ Pendiente |
| **`T-M45-07`** | B2 | 8 archivos con hex: `CoordinatorIncidentDetailModal`, `CoordinatorSparePartsAnalyticsTab`, `CoordinatorSparePartsTab`, `AuditLogViewer`, `MetricBreakdownTable` (`.vg-btn`), `MetricCards` (`trend` → `vgIcon`), `ExecutiveReportModal` (`.vg-btn`, blanco A4), `CoordinatorDashboardView` + `DesignTokenDebtRatchetTest.mjs` (`<= 903`) y `auditoria_arquitectura_triage.md` §6 | ⏳ Pendiente |
| **`T-M45-08`** | B3 | Barrido de emojis y paridad en 22 archivos ya en `0` hex (`Admin*`, `Coordinator*`, `AssignSuggestionPanel`, `BatchRecallReportModal`, `CoordinatorMetricsView` `★`) + creación de `CoordinatorZeroEmojiGuardTest.mjs` + alineación de suites | ⏳ Pendiente |
| **`T-M45-09`** | B3 | Ampliación Chromium 4 viewports (`CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`, harness, `CoordinatorEstudioCalidoLayoutBrowserTest.php`) cubriendo 3 pestañas `Chart.js`, 5 superficies clave e impresión A4 + pasada `impeccable` `detect.mjs` | ⏳ Pendiente |
| **`T-M45-10`** | B3 | Batería global `php tests/run_all.php`, actualización SHA-256 (`RestockingBiConstitutionalTest.php`, `UnitEconomicsBiConstitutionalTest.php`) y `DocMetricsGuard`, auditoría 0 DDL / 0 deps y `traceability-matrix.md` | ⏳ Pendiente |

---

## Detalle de Tareas

- [x] **T-M45-01 · Tokens `--color-chart-*`, primitivas CSS de paridad y sincronización de `docs/design.md`**
  - **Requisitos:** `RF-01.1`, `RF-04.1`, `RF-06.2`, `RF-06.3`, `RNF-01`, `D2`, `D4`, `Q2`, `Q6`, `QA-3`.
  - **Ficheros:**
    - Modificar: `public/assets/css/design-tokens.css`, `public/assets/css/styles.css`, `docs/design.md`.
    - Test (modificar): `tests/unit/DesignTokensTest.php`, `tests/unit/WcagContrastTest.mjs`.
  - **Interfaces:**
    - Produce en `design-tokens.css`: `--color-chart-slate: #4d6889`, `--color-chart-sage: #557a61`, `--color-chart-ochre: #a67432`, `--color-chart-lavender: #6f628c`, `--color-chart-crimson: #a83c35`, `--color-chart-neutral: #858d99`, `--color-chart-line: #2f3947`.
    - Produce en `styles.css`: `.vg-subtab-header`, `.vg-subtab-title`, `.vg-subtab-subtitle`, `.vg-subtab-actions`, `.vg-table-wrap`, `.vg-table`, `.vg-num`, `.vg-empty-state`, `.vg-empty-state__icon`, `.vg-empty-state__title`, `.vg-empty-state__desc`, `.vg-empty-state__action`, `.vg-inline-note`, `.vg-modal-section`.
  - **Alcance TDD:**
    - RED: añadir a `DesignTokensTest.php` la exigencia de los 7 `--color-chart-*` y añadir a `WcagContrastTest.mjs` el Grupo 7 exigiendo `>= 3,0:1` frente a `#ffffff` y `#f8f7f5` para todos ellos; confirmar fallo antes de editar CSS.
    - GREEN: implementar tokens en `design-tokens.css`, primitivas en `styles.css` (con `0` hex y preservando `.vg-triage-*` y `vg-action-group`) y documentarlos en `docs/design.md`.
  - **Verificación:** `php tests/unit/DesignTokensTest.php`, `node tests/unit/WcagContrastTest.mjs`, `node tests/unit/CoordinatorTriageLayoutGuardTest.mjs`.
  - **Cierre (2026-12-16):** RED observado antes de tocar CSS: `DesignTokensTest.php` 27/34 (7 fallos, tokens `--color-chart-*` ausentes) y `WcagContrastTest.mjs` 21/36 (15 fallos: 7.1 y 14 contrastes). GREEN: `design-tokens.css` declara en `:root` los 7 tokens `--color-chart-*` (`#4d6889`, `#557a61`, `#a67432`, `#6f628c`, `#a83c35`, `#858d99`, `#2f3947`); `styles.css` añade las primitivas `.vg-subtab-header`, `.vg-subtab-title`, `.vg-subtab-subtitle`, `.vg-subtab-actions`, `.vg-table-wrap`, `.vg-num`, `.vg-empty-state` (+ `__icon`, `__title`, `__desc`, `__action`), `.vg-inline-note` y `.vg-modal-section` (bloque nuevo con 0 hex) y alinea `.vg-table` (cabecera `--color-surface-1`, hover `--color-canvas`, sin rejillas verticales, preservando `padding: 10px 10px` y `.vg-triage-*` / `.vg-action-group`); `docs/design.md` documenta la paleta de gráficas y las primitivas. Evidencia: `DesignTokensTest.php` **34/34**, `WcagContrastTest.mjs` **36/36** (Grupo 7 >= 3:1 frente a `#ffffff` y `#f8f7f5`), `CoordinatorTriageLayoutGuardTest.mjs` **6/6**, `DesignTokenDebtRatchetTest.mjs` **3/3 (2.059 hex, techo 2.059)**, `CoordinatorButtonVariantsGuardTest` **23/23 (541 botones)**, `CoordinatorActionsWrapGuardTest` **7/7**, `LegacyButtonPaletteRetirementTest` **18/18 (110 plantillas, 5 hojas)**, `FrontendTemplateCompileTest` **15/15 (91 plantillas, 6.464 expresiones)** y `coordinator_usage_wear_tab.test.mjs` **42/42**; `git diff --check` limpio; 0 cambios en `src/` y `database/`, 0 DDL, 0 dependencias y 0 archivos JS tocados.

- [x] **T-M45-02 · Helper `ChartTheme.js`, precaché PWA `v42` y suite `ChartThemeTest.mjs`**
  - **Requisitos:** `RF-01.2`, `RF-06.1`, `RF-06.3`, `RNF-02`, `D2`, `C3`, `C6`, `Q3`.
  - **Ficheros:**
    - Crear: `public/assets/js/utils/ChartTheme.js`.
    - Modificar: `public/sw.js` (`CACHE_NAME = 'vendguard-app-shell-v42'`, añadir `'/assets/js/utils/ChartTheme.js'` a `APP_SHELL_ASSETS`).
    - Test (crear): `tests/unit/ChartThemeTest.mjs`.
    - Test (modificar): `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` (y las suites que congelan `vendguard-app-shell-v41` → `v42`).
  - **Interfaces:**
    - Exporta: `resolveCssToken`, `getChartThemeTokens`, `buildChartTooltipOptions`, `buildChartAxisOptions`, `buildChartLegendOptions`, `destroyChartSafe` (`Q3`: cero hex ni colores duplicados en JS).
  - **Alcance TDD:**
    - RED: escribir `ChartThemeTest.mjs` (certifica las 6 funciones, ausencia de hex/`rgb(`, comportamiento seguro en Node sin `window`/`document` y teardown `stop()`/`destroy()` seguro) y actualizar `OfflinePwaAssetsAndUiGuardTest.mjs` a `v42` + precaché de `ChartTheme.js`.
    - GREEN: implementar `ChartTheme.js` y actualizar `public/sw.js` (y suites congeladas de versión SW).
  - **Verificación:** `node --check public/assets/js/utils/ChartTheme.js`, `node tests/unit/ChartThemeTest.mjs`, `node tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`, `node tests/unit/DesignTokenDebtRatchetTest.mjs`.
  - **Cierre (2026-12-16):** RED observado: `ChartThemeTest.mjs` fallaba por ausencia de `public/assets/js/utils/ChartTheme.js`; `OfflinePwaAssetsAndUiGuardTest.mjs` 46/47 (fallo 2.3b) y las 9 suites congeladas marcaban `[FAIL]` en su aserción de versión del SW (`v41`). GREEN: creado `ChartTheme.js` (ESM puro, 6 exports: `resolveCssToken`, `getChartThemeTokens`, `buildChartTooltipOptions`, `buildChartAxisOptions`, `buildChartLegendOptions`, `destroyChartSafe`; 0 hex, 0 `rgb(`, 0 imports, lectura vía `getComputedStyle` y degradación segura en Node/SSR); `public/sw.js` sube a `vendguard-app-shell-v42` y precachea `/assets/js/utils/ChartTheme.js`; actualizadas a `v42` las suites congeladas (`batch_recall_modals`, `coordinator_product_loading_tab`, `restocker_route_view`, `restocking_bi_tab`, `site_service_history_tab`, `unit_economics_bi_tab`, `eva_dts_offline_queue`, `N8nChatScopeTest`, `usage_wear_offline_queue`) y `OfflinePwaAssetsAndUiGuardTest` (47/47). Evidencia: `ChartThemeTest.mjs` **26/26**; `OfflinePwaAssetsAndUiGuardTest.mjs` **47/47**; `DesignTokenDebtRatchetTest.mjs` **3/3** (2.059 hex, techo 2.059); suites congeladas **25/25, 80/80, 279/279, 55/55, 34/34, 49/49, 26/26, 38/38, 28/28**; guardas `CoordinatorButtonVariantsGuardTest` **23/23 (541 botones)**, `CoordinatorActionsWrapGuardTest` **7/7**, `LegacyButtonPaletteRetirementTest` **18/18 (111 plantillas, 5 hojas)**, `FrontendTemplateCompileTest` **15/15 (91 plantillas, 6.464 expresiones)**; `node --check` en `ChartTheme.js`, `sw.js` y suites tocadas limpio; `git diff --check` limpio; 0 cambios en `src/` y `database/`, 0 DDL, 0 dependencias.

- [x] **T-M45-03 · Ampliación consolidada de `VgIcon.js` (26 → 59 iconos) y `VgIconTest.mjs`**
  - **Requisitos:** `RF-02.1`, `RF-06.2`, `RNF-02`, `D3`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/VgIcon.js`.
    - Test (modificar): `tests/unit/VgIconTest.mjs`.
  - **Interfaces:**
    - Conserva intactos los 26 nombres M44 y suma los 33 nuevos del contrato §3 (`check-circle`, `check`, `x`, `plus`, `pencil`, `trash`, `refresh-cw`, `download`, `upload`, `printer`, `clipboard`, `file-text`, `package`, `snowflake`, `thermometer`, `map-pin`, `calendar`, `clock`, `lock`, `key`, `settings`, `filter`, `users`, `mail`, `phone`, `star`, `info`, `ban`, `zap`, `coins`, `globe`, `camera`, `warehouse`).
  - **Alcance TDD:**
    - RED: ampliar `REQUIRED_ICON_NAMES` en `VgIconTest.mjs` con los 59 nombres del contrato §3 y confirmar fallo.
    - GREEN: añadir las definiciones de `<path>` en `VG_ICON_PATHS` (`24×24`, `stroke-width="1.5"`, cero imports, cero hex, cero emojis).
  - **Verificación:** `node --check public/assets/js/components/VgIcon.js`, `node tests/unit/VgIconTest.mjs`, `node tests/unit/DesignTokenDebtRatchetTest.mjs`.
  - **Cierre (2026-12-16):** RED observado antes de tocar `VgIcon.js`: `VgIconTest.mjs` 26/28 (fallos 2.1 y 2.1c; `catalog=26`, faltan los 33 iconos M45) con `2.1b` en verde. GREEN: `VgIcon.js` conserva los 26 nombres M44 en cabeza y añade los 33 iconos del contrato §3 (59 en total; `viewBox="0 0 24 24"`, `stroke="currentColor"`, `stroke-width="1.5"`, `aria-hidden="true"`, 0 imports, 0 hex, 0 emojis); `VgIconTest.mjs` divide `M44_ICON_NAMES` (26) y `M45_ICON_NAMES` (33) con aserciones 2.1 (catálogo exacto de 59), 2.1b (orden de cabeza M44) y 2.1c (33 semánticos). Evidencia: `VgIconTest.mjs` **28/28**, `DesignTokenDebtRatchetTest.mjs` **3/3** (2.059 hex, techo 2.059), `CoordinatorButtonVariantsGuardTest` **23/23 (541 botones)**, `CoordinatorActionsWrapGuardTest` **7/7**, `LegacyButtonPaletteRetirementTest` **18/18 (111 plantillas, 5 hojas)**, `FrontendTemplateCompileTest` **15/15 (91 plantillas, 6.464 expresiones)**; `node --check` en `VgIcon.js` y `VgIconTest.mjs` limpio; `git diff --check` limpio; 0 cambios en `src/` y `database/`, 0 DDL, 0 dependencias.

- [x] **T-M45-04 · Migración de las 5 gráficas `Chart.js` y del Mapa Territorial**
  - **Requisitos:** `RF-01.2`, `RF-01.3`, `RF-02.2`, `RNF-01`, `RNF-03`, `D2`, `C3`, `Q3`, `QA-1`, `QA-9`, `Art. II`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/CoordinatorRootCauseParetoTab.js`, `public/assets/js/components/CoordinatorRestockingBiTab.js`, `public/assets/js/components/CoordinatorUnitEconomicsBiTab.js`, `public/assets/js/components/CoordinatorTerritorialMapTab.js`.
    - Test (modificar): `tests/unit/CoordinatorTerritorialMapTabTest.mjs` (L32, L171–173, L383) y aserciones de emoji/Chart en `tests/frontend/{restocking_bi_tab.test.mjs,unit_economics_bi_tab.test.mjs}` o `RootCauseTaxonomyFrontendAndPwaTest.mjs` si aplican.
  - **Alcance TDD:**
    - RED: actualizar `CoordinatorTerritorialMapTabTest.mjs` para esperar tokens `--color-chart-*` en `MARKER_COLORS` y leyenda, y añadir tests en las suites de BI/Pareto para `try/catch` → `chartUnavailable = true` ante fallo de `new Chart(...)` (`Q3`) y uso de `--color-chart-*`.
    - GREEN: migrar las 5 gráficas a `ChartTheme.js` (`markRaw()`, `destroyChartSafe()`, radio barra `6px`, `try/catch`, eliminación de `tokenColor`/`tokenFont` duplicados), migrar `CoordinatorTerritorialMapTab.js` (8 hex → tokens, 7 emojis → `<VgIcon>`/texto limpio) y sustituir los 35 emojis en las 3 pestañas de gráficas por `<VgIcon>`.
  - **Verificación:** `node tests/unit/CoordinatorTerritorialMapTabTest.mjs`, `node tests/frontend/restocking_bi_tab.test.mjs`, `node tests/frontend/unit_economics_bi_tab.test.mjs`, `node tests/unit/RootCauseTaxonomyFrontendAndPwaTest.mjs`, `node tests/unit/CoordinatorButtonVariantsGuardTest.mjs`, `node tests/unit/FrontendTemplateCompileTest.mjs`.
  - **Cierre (2026-12-16):** RED observado antes de tocar componentes: `CoordinatorTerritorialMapTabTest.mjs` 7 fallos de 119 (tokens `--color-chart-*`, `<VgIcon>` y cero emojis/hex); `restocking_bi_tab.test.mjs` 4 fallos + excepción en `new Chart(...)` sin `try/catch`; `unit_economics_bi_tab.test.mjs` 2 fallos + excepción en `new Chart(...)`; `RootCauseTaxonomyFrontendAndPwaTest.mjs` fallos 4.6 y 4.7 + excepción en `new Chart(...)`. GREEN: las 3 vistas `Chart.js` consumen `utils/ChartTheme.js` (`getChartThemeTokens`, `buildChartTooltipOptions`, `buildChartAxisOptions`, `buildChartLegendOptions` en Pareto y `destroyChartSafe`), eliminan `tokenColor`/`tokenFont` duplicados, aplican `markRaw()` a las 5 instancias `Chart`, radio de barra `6px`, degradación `try/catch` → `chartUnavailable = true` con limpieza de instancias y guardia `isUnmounted` tras `await`; `CoordinatorTerritorialMapTab.js` migra los 8 hex Docker a `var(--color-chart-*)` en `MARKER_COLORS` y leyenda y los 7 emojis a `<VgIcon>`/texto limpio (`MT`, `&copy;`); las 3 pestañas de gráficas quedan con 0 emojis y 0 hex y con `<VgIcon>` registrado. Evidencia: `CoordinatorTerritorialMapTabTest.mjs` **119/119**, `restocking_bi_tab.test.mjs` **58/58**, `unit_economics_bi_tab.test.mjs` **52/52**, `RootCauseTaxonomyFrontendAndPwaTest.mjs` **33/33**, `DesignTokenDebtRatchetTest.mjs` **3/3** (2.059 hex, techo 2.059), `CoordinatorButtonVariantsGuardTest` **23/23 (541 botones)**, `CoordinatorActionsWrapGuardTest` **7/7**, `LegacyButtonPaletteRetirementTest` **18/18 (111 plantillas, 5 hojas)**, `FrontendTemplateCompileTest` **15/15 (91 plantillas, 6.464 expresiones)**; `node --check` limpio en los 4 componentes y las 4 suites tocadas; `git diff --check` limpio; 0 cambios en `src/` y `database/`, 0 DDL y 0 dependencias.

- [x] **T-M45-05 · Utilidades (`utils/`) y 7 componentes compartidos**
  - **Requisitos:** `RF-02.2`, `RF-02.3`, `RF-03.1`, `RF-04.2`, `RF-05.1`, `RF-06.2`, `C4`, `C5`, `Q1`, `Q5`, `QA-1`, `QA-2`, `QA-3`, `QA-9`.
  - **Ficheros:**
    - Modificar `utils/`: `public/assets/js/utils/AuditActionLabels.js` (21 hex → `var(--color-*)`, limpiar L357), `public/assets/js/utils/SuggestionFormat.js` (7 emojis → texto limpio + helper `suggestionBadgeIcon` opcional), `public/assets/js/utils/PreventiveLabels.js` (añadir `vgIcon` conservando `.icon` para Oleadas 2–3, `Q5`).
    - Modificar compartidos (7): `IncidentCommentThreadModal.js` (45 hex, 3 em), `ModalDialog.js` (9 hex en fallbacks `var(...)`), `SanitarySpoilageLiftModal.js` (8 em), `SanitarySpoilageOfficialActModal.js` (2 em), `ServiceSheetModal.js` (2 em), `TroubleshootingGuideAccordion.js` (5 em), `QrBatchPrintView.js` (2 em).
    - Test (modificar): `tests/unit/AuditActionCatalogTest.php`, `tests/unit/AuditLogViewerTest.mjs`, `tests/unit/WcagContrastTest.mjs` (sumar 7 tonos de `AuditActionLabels.js` `TONES` con `>= 4,5:1`), `tests/unit/CoordinatorDashboardAssignPanelTest.mjs` (9 emojis en `suggestionBadgeLabel()`), y suites afectadas de compartidos (`QrCoordinatorComponentsTest.*`, `SanitarySpoilageFrontendTest.mjs`, etc.).
  - **Alcance TDD:**
    - RED: actualizar `AuditActionCatalogTest.php`, `AuditLogViewerTest.mjs`, `WcagContrastTest.mjs` y `CoordinatorDashboardAssignPanelTest.mjs` para exigir `var(--color-*)`, contraste AA de `TONES` y etiquetas sin emojis.
    - GREEN: migrar los 3 `utils/` y los 7 compartidos preservando `@media print` A4, props/emits, canales `COORDINATOR`/`SITE`/`TECHNICIAN`, Art. V.4 y suites de Sede/Técnico (`LocationPortalViewTest`, `TechnicianRouteViewTest`, `ServiceSheetModalTest`, `TroubleshootingGuideUiContractTest`).
  - **Verificación:** `php tests/unit/AuditActionCatalogTest.php`, `node tests/unit/AuditLogViewerTest.mjs`, `node tests/unit/WcagContrastTest.mjs`, `node tests/unit/CoordinatorDashboardAssignPanelTest.mjs`, `node tests/unit/ServiceSheetModalTest.mjs`, `node tests/unit/TroubleshootingGuideUiContractTest.mjs`, `node tests/unit/LocationPortalViewTest.mjs`, `node tests/unit/TechnicianRouteViewTest.mjs`.
  - **Cierre (2026-12-16):** RED observado antes de tocar producción: `AuditActionCatalogTest.php` 27/29 (fallos 5.3 y 5.4), `AuditLogViewerTest.mjs` 29/33 (4 fallos), `WcagContrastTest.mjs` 35/37 (fallos 2.5 y 3.1), `CoordinatorDashboardAssignPanelTest.mjs` sin export `suggestionBadgeIcon`, `usage_wear_offline_queue.test.mjs` 26/29 (fallos 5.2, 5.3 y 5.5), `IncidentCommentThreadModalTest.mjs` 51/60 (9 fallos), `IncidentCommentThreadModalViewerTest.mjs` 34/42 (8 fallos), `IncidentCommentThreadModalFormTest.mjs` 47/50 (3 fallos), `IncidentCommentThreadModalScaffoldTest.mjs` 47/51 (4 fallos), `ServiceSheetModalTest.mjs` 29/30 (1 fallo), `SanitarySpoilageFrontendTest.mjs` 74/76 (2 fallos), `QrCoordinatorComponentsTest.mjs` 24/25 (1 fallo), `QrCoordinatorComponentsTest.php` 11/15 (4 fallos), `TroubleshootingGuideAccordionTest.mjs` 49/52 (3 fallos), `UIComponentsTest.mjs` 53/55 (2 fallos) y `UIComponentsTest.php` 16/22 (6 fallos). GREEN: `AuditActionLabels.js` migra `TONES` (21 valores) a `var(--color-*)` y limpia L357; `SuggestionFormat.js` deja 7 etiquetas sin emojis y exporta `suggestionBadgeIcon`; `PreventiveLabels.js` añade `vgIcon` a todos los descriptores conservando `.icon`; `IncidentCommentThreadModal.js` migra 45 hex a tokens sin fallbacks, registra `<VgIcon>` y sustituye 6 emojis y los SVG inline de candado/refresh/cámara/foto; `ModalDialog.js` elimina los 9 hex de fallbacks; `SanitarySpoilageLiftModal.js` (8), `SanitarySpoilageOfficialActModal.js` (2), `ServiceSheetModal.js` (2), `TroubleshootingGuideAccordion.js` (5) y `QrBatchPrintView.js` (2) registran `<VgIcon>` y quedan sin emojis, preservando `@media print` A4, `v-html` del QR y props/emits/canales. Evidencia: `AuditActionCatalogTest.php` **29/29**, `AuditLogViewerTest.mjs` **33/33**, `WcagContrastTest.mjs` **37/37** (7 tonos de auditoría >= 4,5:1), `CoordinatorDashboardAssignPanelTest.mjs` **36/36**, `usage_wear_offline_queue.test.mjs` **29/29**, `IncidentCommentThreadModalTest.mjs` **60/60**, `IncidentCommentThreadModalViewerTest.mjs` **42/42**, `IncidentCommentThreadModalFormTest.mjs` **50/50**, `IncidentCommentThreadModalScaffoldTest.mjs` **51/51**, `IncidentCommentThreadModalSealedGuardTest.mjs` **32/32**, `ServiceSheetModalTest.mjs` **30/30**, `SanitarySpoilageFrontendTest.mjs` **76/76**, `QrCoordinatorComponentsTest.mjs` **25/25**, `QrCoordinatorComponentsTest.php` **15/15**, `TroubleshootingGuideAccordionTest.mjs` **52/52**, `TroubleshootingGuideUiContractTest.mjs` **17/17**, `TroubleshootingGuideSurfacesGuardTest.mjs` **18/18**, `UIComponentsTest.mjs` **55/55**, `UIComponentsTest.php` **22/22**, `LocationPortalViewTest.mjs` **80/80**, `TechnicianRouteViewTest.mjs` **184/184**, `FrontendTemplateCompileTest.mjs` **15/15 (91 plantillas, 6.464 expresiones)**, `DesignTokenDebtRatchetTest.mjs` **3/3 (1.976 hex, techo 2.059)**, `CoordinatorButtonVariantsGuardTest` **23/23 (541 botones)**, `CoordinatorActionsWrapGuardTest` **7/7**, `LegacyButtonPaletteRetirementTest` **18/18 (111 plantillas, 5 hojas)**; `node --check` y `php -l` limpios; `git diff --check` limpio; 0 cambios en `src/` y `database/`, 0 DDL y 0 dependencias.

- [ ] **T-M45-06 · Erradicación de hex y emojis en Preventivo, Flota, Zonas y Etiquetas QR (7 archivos)**
  - **Requisitos:** `RF-02.2`, `RF-02.3`, `RF-03.1`, `RF-04.2`, `RF-05.1`, `C2`, `Q2`, `QA-3`, `QA-6`, `QA-7`, `QA-9`.
  - **Ficheros:**
    - Modificar: `CoordinatorPreventiveDashboard.js`, `CoordinatorPreventiveOrdersTab.js`, `CoordinatorPreventiveOrderDetailModal.js`, `CoordinatorPreventiveSettingsModal.js`, `CoordinatorFleetTab.js`, `OperationalZoneManagementTab.js` (mantiene **1** hex `DEFAULT_ZONE_COLOR = '#2560ff'`, elimina `#ffffff` L1184), `QrLabelModal.js` (popup `printWindow` usa `background-color: white;`, elimina `#2c333f` L355).
    - Test (modificar solo si aseveran emojis/hex legacy): `CoordinatorFleetTabTest.mjs`, `CoordinatorPreventiveComponentsTest.mjs`, `CoordinatorPreventiveOrderDetailModalTest.mjs`, `CoordinatorPreventiveSettingsModalTest.mjs`, `QrCoordinatorComponentsTest.*`. (`OperationalZoneManagementTabTest.mjs` permanece intacto.)
  - **Alcance TDD:**
    - RED: verificar y actualizar aserciones literales de emoji/hex legacy en las suites de Preventivo/Flota/QR si existen.
    - GREEN: migrar los 7 componentes a tokens `var(--color-*)`, primitivas `.vg-subtab-header`/`.vg-table`/`.vg-empty-state`/`.vg-modal-section` sobre legacy/inline (`Q2`), `<VgIcon>` (usando `vgIcon` de `PreventiveLabels.js` en `CoordinatorPreventiveOrdersTab` y `CoordinatorPreventiveOrderDetailModal`, `Q5`), y botones `.vg-btn` (`QA-3`, `QA-9`).
  - **Verificación:** suites de Preventivo, Flota, `OperationalZoneManagementTabTest.mjs`, `QrCoordinatorComponentsTest.*`, `CoordinatorButtonVariantsGuardTest.mjs`, `CoordinatorActionsWrapGuardTest.mjs`, `FrontendTemplateCompileTest.mjs`.

- [ ] **T-M45-07 · Erradicación de hex y emojis en Detalle de Avería, Repuestos, Métricas, Auditoría, Dashboard y reducción del trinquete (`<= 903`)**
  - **Requisitos:** `RF-02.2`, `RF-03.1`, `RF-03.2`, `RF-04.2`, `RF-05.1`, `Q2`, `QA-3`, `QA-7`, `QA-8`, `QA-9`.
  - **Ficheros:**
    - Modificar (8): `CoordinatorIncidentDetailModal.js` (176 hex, 37 em), `CoordinatorSparePartsAnalyticsTab.js` (131 hex, 19 em), `CoordinatorSparePartsTab.js` (116 hex, 16 em), `AuditLogViewer.js` (80 hex, 7 em), `MetricBreakdownTable.js` (76 hex, 7 em, botones a `.vg-btn`), `MetricCards.js` (60 hex, 7 em, `trend` → `vgIcon`), `ExecutiveReportModal.js` (42 hex, 5 em, botón a `.vg-btn`, blanco A4 en `metrics-print.css`), `CoordinatorDashboardView.js` (44 hex, 11 em residuales en login/modales/strings/`<option>`).
    - Modificar (trinquete): `tests/unit/DesignTokenDebtRatchetTest.mjs` (`CEILING <= 903`), `specs/technical/auditoria_arquitectura_triage.md` (§6).
    - Test (alinear si aseveran emojis/hex): `CoordinatorIncidentDetailModalTest.mjs`, `CoordinatorSparePartsAnalyticsTabTest.mjs`, `CoordinatorSparePartsTabTest.mjs`, `MetricCardsTest.mjs`, `CoordinatorDashboardViewTest.mjs`, etc.
  - **Alcance TDD:**
    - RED: ajustar expectativas de emoji/hex legacy en suites afectadas y fijar `CEILING` objetivo (`<= 903`) en `DesignTokenDebtRatchetTest.mjs`.
    - GREEN: migrar los 8 archivos aplicando `var(--color-*)`, primitivas `.vg-table`/`.vg-empty-state`/`.vg-inline-note`, `.vg-btn` en `MetricBreakdownTable` y `ExecutiveReportModal`, `<VgIcon>` en plantillas y texto limpio en `<option>`/`title`/strings JS; actualizar `auditoria_arquitectura_triage.md` §6 con el nuevo tramo cerrado.
  - **Verificación:** `node tests/unit/DesignTokenDebtRatchetTest.mjs` (`total <= 903`), `CoordinatorButtonVariantsGuardTest.mjs`, `CoordinatorActionsWrapGuardTest.mjs`, `LegacyButtonPaletteRetirementTest.mjs`, `FrontendTemplateCompileTest.mjs`, suites de Detalle/Repuestos/Métricas/Auditoría/Dashboard.

- [ ] **T-M45-08 · Barrido de emojis y paridad visual en los 22 archivos ya en `0` hex + `CoordinatorZeroEmojiGuardTest.mjs`**
  - **Requisitos:** `RF-02.2`, `RF-04.2`, `RF-06.1`, `RF-06.2`, `Q2`, `Q4`, `Q5`, `QA-2`, `QA-3`, `QA-8`, `QA-9`.
  - **Ficheros:**
    - Modificar (22): `AdminLocationsTab.js`, `AdminMachinesTab.js`, `AdminUsersTab.js`, `AssignSuggestionPanel.js`, `BatchRecallReportModal.js`, `CoordinatorAbsencesTab.js`, `CoordinatorBatchRecallSubTab.js`, `CoordinatorDexAuditsSubTab.js`, `CoordinatorNotificationCenterModal.js` (`statusMetaOf` → `vgIcon`), `CoordinatorPlanogramTab.js`, `CoordinatorProductLoadingTab.js`, `CoordinatorRefundsTab.js`, `CoordinatorRestockRoutePlannerSubTab.js`, `CoordinatorRootCauseCatalogModal.js`, `CoordinatorSanitarySpoilageTab.js`, `CoordinatorSanitarySweepPanel.js`, `CoordinatorTroubleshootingGuidesTab.js`, `CoordinatorUsageWearSubTab.js` (usa `vgIcon`), `CoordinatorVanStockTab.js`, `CoordinatorWorkHoursTab.js`, `CoordinatorWorkshopTrayTab.js`, `CoordinatorMetricsView.js` (`★` L457 → `<VgIcon name="star" size="sm" />`).
    - Test (crear): `tests/unit/CoordinatorZeroEmojiGuardTest.mjs` (regla `Q4`/`Q5`/`QA-8` + muestras sintéticas de auto-prueba).
    - Test (alinear si aseveran emojis): `AdminTabsTest.mjs`, `CoordinatorAbsencesTabTest.mjs`, `CoordinatorNotificationCenterModalTest.mjs`, `CoordinatorRefundsTabTest.mjs`, `CoordinatorSanitarySweepPanelTest.mjs`, `CoordinatorVanStockTabTest.mjs`, `CoordinatorWorkHoursTabTest.mjs`, `coordinator_batch_recall_tab.test.mjs`, `coordinator_dex_audits_tab.test.mjs`, `coordinator_planogram_tab.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `coordinator_restock_route_planner.test.mjs`, `coordinator_usage_wear_tab.test.mjs`, etc.
  - **Alcance TDD:**
    - RED: crear `CoordinatorZeroEmojiGuardTest.mjs` (validando los 49 archivos del alcance + `SuggestionFormat.js`, prohibiendo `\p{Extended_Pictographic}|★|✕|✓|✗|✘` fuera de comentarios JS y verificando no-consumo de `.icon` en importadores de `PreventiveLabels.js`); confirmar fallo antes del barrido.
    - GREEN: completar los 22 archivos aplicando `<VgIcon>`, texto limpio en `<option>`/`title`/strings JS y primitivas CSS sobre legacy/inline (`Q2`), manteniendo `0` hex y `0` emojis; alinear suites afectadas.
  - **Verificación:** `node tests/unit/CoordinatorZeroEmojiGuardTest.mjs`, `node tests/unit/DesignTokenDebtRatchetTest.mjs`, `node tests/unit/CoordinatorButtonVariantsGuardTest.mjs`, `node tests/unit/CoordinatorActionsWrapGuardTest.mjs`, `node tests/unit/FrontendTemplateCompileTest.mjs`, y todas las suites unitarias/frontend de los 22 subcomponentes.

- [ ] **T-M45-09 · Ampliación de certificación Chromium en 4 viewports y detector mecánico `impeccable`**
  - **Requisitos:** `RF-05.1`, `RF-05.2`, `RF-06.3`, `RNF-01`, `RNF-03`, `RNF-05`, `Q6`, `QA-4`.
  - **Ficheros:**
    - Modificar: `tests/frontend/coordinator_estudio_calido_layout_harness.html`, `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`, `tests/integration/CoordinatorEstudioCalidoLayoutBrowserTest.php`.
  - **Alcance TDD:**
    - RED: ampliar el runner para navegar en los 4 viewports (`1440×900`, `1280×720`, `768×1024`, `360×800`) por las 3 pestañas `Chart.js` (render de `<canvas>` > 0 + cambio rápido sin excepciones), `Mapa Territorial`, `Analítica Repuestos`, `Auditoría`, `Preventivo` y apertura de `CoordinatorIncidentDetailModal`, más comprobación `@media print` en `ExecutiveReportModal`, `0` overflow horizontal y `0` emojis (`\p{Extended_Pictographic}|★|✕|✓|✗|✘`) en `innerText` del DOM.
    - GREEN: corregir cualquier desajuste visual o de overflow detectado y ejecutar `node C:\Users\Friki\.agents\skills\impeccable\scripts\detect.mjs --json` sobre los archivos modificados.
  - **Verificación:** `php tests/integration/CoordinatorEstudioCalidoLayoutBrowserTest.php` (exit 0) y `detect.mjs --json`.

- [ ] **T-M45-10 · Batería global, auditoría 0 DDL / 0 deps, huellas SHA-256 y matriz de trazabilidad**
  - **Requisitos:** `RNF-02`, `RNF-04`, `RNF-06`, `DoD 1`–`DoD 5`, `Art. I`–`Art. VII`.
  - **Ficheros:**
    - Crear: `specs/45-ui-redesign-estudio-calido-coordinator-subtabs/traceability-matrix.md`.
    - Modificar (si aplica tras cambios en vistas/conteos): `tests/integration/RestockingBiConstitutionalTest.php`, `tests/integration/UnitEconomicsBiConstitutionalTest.php`, `README.md`, `docs/features_pendientes.md`.
  - **Alcance:**
    - Sincronizar huellas SHA-256 si cambió `CoordinatorDashboardView.js` y cifras de `DocMetricsGuard`.
    - Ejecutar la batería completa `php tests/run_all.php` (unitarias PHP/JS, integración PostgreSQL y E2E).
    - Verificar `0` cambios en `src/` y `database/`, `0` dependencias nuevas, `php -l` / `node --check` limpios, `git diff --check` sin incidencias y redactar `traceability-matrix.md` antes de abrir PR contra `new-design`.
  - **Verificación:** `php tests/run_all.php` (exit 0, 0 fallos, `DocMetricsGuard` COHERENTES).
