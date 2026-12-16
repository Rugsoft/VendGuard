# Plan de Implementación Técnica: Paridad «Estudio Cálido» en Subcomponentes de Coordinación y Gráficas `Chart.js` (`45-ui-redesign-estudio-calido-coordinator-subtabs`)

**Módulo:** `45-ui-redesign-estudio-calido-coordinator-subtabs` (Oleada 1b · Paridad Visual en Subcomponentes Internos, Modales y Gráficas `Chart.js`)  
**Versión:** 1.2 (Alineado con `spec.md` v1.2: `D1`–`D5`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-9`)<br>
**Estado:** Plan Técnico v1.2 · Puerta SDD Fase 2 superada · Listo para Ejecución SDD (Fases 3–4)<br>
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)  
**Especificación Funcional:** [`specs/45-ui-redesign-estudio-calido-coordinator-subtabs/spec.md`](./spec.md) (`v1.2`) · [`specs/functional/ui_redesign_estudio_calido_coordinator_subtabs_spec.md`](../functional/ui_redesign_estudio_calido_coordinator_subtabs_spec.md)  
**Contrato Técnico:** [`specs/technical/ui_redesign_estudio_calido_subtabs_contract.md`](../technical/ui_redesign_estudio_calido_subtabs_contract.md) (`v1.2`)

---

## 1. Arquitectura Frontend y Estructura de Ficheros

La ejecución sigue el **Enfoque A** en una única oleada sobre la rama `re-design-coordinator-subtabs` dividida en **3 bloques secuenciales** (`T-M45-01` a `T-M45-10`), empleando exclusivamente **CSS nativo mediante Custom Properties**, **Vue 3 Options API sobre ES Modules** (continuidad arquitectónica heredada de M01–M44, `QA-5`) e **iconografía SVG lineal nativa** (`VgIcon.js`), con **cero dependencias externas**, **cero cambios en backend PHP (`src/`)** y **cero migraciones DDL** (**61 tablas**, **67 tipos `ENUM`**, **38 migraciones** intactas).

```mermaid
flowchart TD
    subgraph B1 ["Bloque 1 · Fundación, Chart.js y Mapa (T-M45-01..04)"]
        DT["design-tokens.css + styles.css + docs/design.md\n(--color-chart-* WCAG >= 3:1 + primitivas .vg-table/.vg-empty-state)"]
        CT["utils/ChartTheme.js + sw.js (v42)\n(Fuente única CSS, markRaw, try/catch -> chartUnavailable)"]
        VI["components/VgIcon.js (26 -> 59 iconos)\n(Catálogo consolidado 1.5px sin emojis)"]
        CH["5 Gráficas Chart.js + Mapa Territorial\n(Pareto, Restocking BI, Unit Economics BI, TerritorialMap)"]
    end

    subgraph B2 ["Bloque 2 · Deuda Hex, Compartidos y Utils (T-M45-05..07)"]
        UT["utils/ (AuditActionLabels, SuggestionFormat, PreventiveLabels vgIcon)"]
        SH["7 Compartidos (IncidentCommentThread, ModalDialog,\nSanitarySpoilage*, ServiceSheet, Troubleshooting, QrBatchPrint)"]
        HX["15 Exclusivos con Hex\n(IncidentDetail, SpareParts*, Preventive*, AuditLog, Metric*, ExecutiveReport, Fleet, Zones, QrLabel, DashboardView)"]
        RT["DesignTokenDebtRatchetTest (<= 903) + auditoria_arquitectura_triage.md §6"]
    end

    subgraph B3 ["Bloque 3 · Barrido 0-Hex, Guardas y Certificación (T-M45-08..10)"]
        ZH["22 Subcomponentes ya en 0 Hex\n(Admin*, Planogram, ProductLoading, VanStock, WorkHours, Refunds, MetricsView ★, etc.)"]
        GD["CoordinatorZeroEmojiGuardTest + WcagContrastTest + VgIconTest"]
        QA["Chromium 4 Viewports + impeccable detect.mjs\n+ php tests/run_all.php + traceability-matrix.md"]
    end

    DT --> CT
    CT --> CH
    VI --> CH
    B1 --> B2
    UT --> HX
    SH --> HX
    HX --> RT
    B2 --> B3
    ZH --> GD
    GD --> QA
```

---

### 1.1. Inventario de Ficheros a Crear y Modificar

#### Bloque 1 — Fundación CSS/Docs, `ChartTheme.js`, `VgIcon.js`, Gráficas y Mapa (`T-M45-01`..`T-M45-04`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/assets/css/design-tokens.css` | **Modificar** | Declarar los 7 tokens `--color-chart-*` (`slate #4d6889`, `sage #557a61`, `ochre #a67432`, `lavender #6f628c`, `crimson #a83c35`, `neutral #858d99`, `line #2f3947`) verificados `>= 3,0:1` sobre `#ffffff` y `#f8f7f5`. |
| `public/assets/css/styles.css` | **Modificar** | Añadir primitivas compartidas de paridad (`.vg-subtab-header`, `.vg-subtab-title`, `.vg-subtab-subtitle`, `.vg-subtab-actions`, `.vg-table-wrap`, `.vg-table`, `.vg-num`, `.vg-empty-state`, `.vg-inline-note`, `.vg-modal-section`), manteniendo `.vg-action-group`/`.vg-row-actions` (`QA-3`) y sin tocar `.vg-triage-*`. |
| `docs/design.md` | **Modificar** | Documentar los 7 tokens `--color-chart-*` y las primitivas CSS de paridad (`Q6`). |
| `public/assets/js/utils/ChartTheme.js` | **Crear** | Helper ESM puro (`resolveCssToken`, `getChartThemeTokens`, `buildChartTooltipOptions`, `buildChartAxisOptions`, `buildChartLegendOptions`, `destroyChartSafe`) con cero colores duplicados en JS (`Q3`). |
| `public/sw.js` | **Modificar** | Subir `CACHE_NAME` a `'vendguard-app-shell-v42'` y añadir `'/assets/js/utils/ChartTheme.js'` a `APP_SHELL_ASSETS`. |
| `public/assets/js/components/VgIcon.js` | **Modificar** | Mantener los 26 iconos de M44 y añadir los 33 iconos semánticos consolidados del contrato §3 (59 en total, `viewBox="0 0 24 24"`, `stroke-width="1.5"`, `aria-hidden="true"`, cero hex/emojis). |
| `public/assets/js/components/CoordinatorRootCauseParetoTab.js` | **Modificar** | Consumir `ChartTheme.js`, aplicar `--color-chart-*` + `markRaw()` + `try/catch`/`chartUnavailable` (`Q3`), radio barra `6px`, `<VgIcon>` (10 emojis → 0). |
| `public/assets/js/components/CoordinatorRestockingBiTab.js` | **Modificar** | Consumir `ChartTheme.js` en sus 2 gráficas, `markRaw()`, `try/catch`/`chartUnavailable` (`Q3`), radio barra `6px`, `<VgIcon>` (11 emojis → 0). |
| `public/assets/js/components/CoordinatorUnitEconomicsBiTab.js` | **Modificar** | Consumir `ChartTheme.js` en sus 2 gráficas, `markRaw()`, `try/catch`/`chartUnavailable` (`Q3`), radio barra `6px`, `<VgIcon>` (14 emojis → 0). |
| `public/assets/js/components/CoordinatorTerritorialMapTab.js` | **Modificar** | Migrar los 8 hex Docker en `MARKER_COLORS` y leyenda a tokens CSS `--color-chart-*` y los 7 emojis a `<VgIcon>` / texto limpio. |

#### Bloque 2 — Utilidades, 7 Componentes Compartidos y 15 Archivos Exclusivos con Hex (`T-M45-05`..`T-M45-07`)

| Grupo / Tarea | Ficheros | Cambio Principal |
| :--- | :--- | :--- |
| **`T-M45-05` · `utils/` (3)** | `AuditActionLabels.js` (`TONES` 21 hex → `var(--color-*)`, comentario L357 limpio), `SuggestionFormat.js` (7 emojis → texto limpio + helper de icono opcional), `PreventiveLabels.js` (añade `vgIcon`, conserva `.icon` para Oleadas 2–3, `Q5`). | Cero hex en `utils/`; puente seguro sin romper Sede/Técnico. |
| **`T-M45-05` · Compartidos (7)** | `IncidentCommentThreadModal.js` (45 hex, 3 emojis), `ModalDialog.js` (9 hex fallback), `SanitarySpoilageLiftModal.js` (8 emojis), `SanitarySpoilageOfficialActModal.js` (2 emojis), `ServiceSheetModal.js` (2 emojis), `TroubleshootingGuideAccordion.js` (5 emojis), `QrBatchPrintView.js` (2 emojis). | `<VgIcon>` + tokens en chrome de pantalla; preservación intacta de `@media print` A4 y flujos Sede/Técnico (`Q1`, `C4`, `C5`). |
| **`T-M45-06` · Preventivo, Flota, Zonas, QR (7)** | `CoordinatorPreventiveDashboard.js` (66 hex, 24 em), `CoordinatorPreventiveOrdersTab.js` (81 hex, 27 em, usa `vgIcon`), `CoordinatorPreventiveOrderDetailModal.js` (104 hex, 16 em, usa `vgIcon`), `CoordinatorPreventiveSettingsModal.js` (66 hex, 17 em), `CoordinatorFleetTab.js` (28 hex, 17 em), `OperationalZoneManagementTab.js` (2 hex → mantiene **1** `DEFAULT_ZONE_COLOR = '#2560ff'` `QA-6`, 18 em), `QrLabelModal.js` (2 hex → popup usa CSS `white` `QA-7`, 4 em). | Cero hex legacy (salvo `DEFAULT_ZONE_COLOR = '#2560ff'`), `<VgIcon>`, `.vg-table` / `.vg-empty-state` sobre legacy/inline (`Q2`). |
| **`T-M45-07` · Detalle, Repuestos, Métricas, Auditoría, Dashboard (8)** | `CoordinatorIncidentDetailModal.js` (176 hex, 37 em), `CoordinatorSparePartsAnalyticsTab.js` (131 hex, 19 em), `CoordinatorSparePartsTab.js` (116 hex, 16 em), `AuditLogViewer.js` (80 hex, 7 em), `MetricBreakdownTable.js` (76 hex, 7 em, `.vg-btn` `QA-9`), `MetricCards.js` (60 hex, 7 em, `trend` → `vgIcon` `QA-8`), `ExecutiveReportModal.js` (42 hex, 5 em, `.vg-btn` `QA-9`, blanco A4 `metrics-print.css` `QA-7`), `CoordinatorDashboardView.js` (44 hex, 11 em en login/modales). | Cero hex en los 8 archivos; baja `CEILING <= 903` en `DesignTokenDebtRatchetTest.mjs` + actualización `auditoria_arquitectura_triage.md` §6. |

#### Bloque 3 — 22 Subcomponentes ya en `0` Hex, Guardas y Certificación (`T-M45-08`..`T-M45-10`)

* **`T-M45-08` (22 archivos):** `AdminLocationsTab.js`, `AdminMachinesTab.js`, `AdminUsersTab.js`, `AssignSuggestionPanel.js`, `BatchRecallReportModal.js`, `CoordinatorAbsencesTab.js`, `CoordinatorBatchRecallSubTab.js`, `CoordinatorDexAuditsSubTab.js`, `CoordinatorNotificationCenterModal.js` (`statusMetaOf` → `vgIcon`, `QA-8`), `CoordinatorPlanogramTab.js`, `CoordinatorProductLoadingTab.js`, `CoordinatorRefundsTab.js`, `CoordinatorRestockRoutePlannerSubTab.js`, `CoordinatorRootCauseCatalogModal.js`, `CoordinatorSanitarySpoilageTab.js`, `CoordinatorSanitarySweepPanel.js`, `CoordinatorTroubleshootingGuidesTab.js`, `CoordinatorUsageWearSubTab.js` (usa `vgIcon`), `CoordinatorVanStockTab.js`, `CoordinatorWorkHoursTab.js`, `CoordinatorWorkshopTrayTab.js`, `CoordinatorMetricsView.js` (`★` L457 → `<VgIcon name="star" size="sm" />`).
* **Pruebas nuevas (`T-M45-02`, `T-M45-08`):** `tests/unit/ChartThemeTest.mjs`, `tests/unit/CoordinatorZeroEmojiGuardTest.mjs`.
* **Pruebas y documentos actualizados:** `DesignTokensTest.php`, `WcagContrastTest.mjs`, `VgIconTest.mjs`, `OfflinePwaAssetsAndUiGuardTest.mjs`, `DesignTokenDebtRatchetTest.mjs`, `specs/technical/auditoria_arquitectura_triage.md` (§6), `CoordinatorTerritorialMapTabTest.mjs`, `AuditActionCatalogTest.php`, `AuditLogViewerTest.mjs`, `CoordinatorDashboardAssignPanelTest.mjs` (y suites afectadas del canal Coordinación/PWA), `CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`, `coordinator_estudio_calido_layout_harness.html`, `CoordinatorEstudioCalidoLayoutBrowserTest.php`, `RestockingBiConstitutionalTest.php`, `UnitEconomicsBiConstitutionalTest.php`, `README.md`, `docs/features_pendientes.md` y `specs/45-ui-redesign-estudio-calido-coordinator-subtabs/traceability-matrix.md`.

---

### 1.2. Ficheros Explícitamente Intactos (`Non-Goals`, Art. IV, Art. VI)

- **`src/*` y `database/*`:** 0 cambios en backend PHP, endpoints REST ni SQL (`OperationalZone::DEFAULT_COLOR_HEX = '#2560ff'`, 61 tablas, 67 `ENUM`, 38 migraciones intactas).
- **Hojas `@media print` A4:** `public/assets/css/qr-print.css`, `public/assets/css/metrics-print.css`, `public/assets/css/service-sheet.css` intactas en blanco técnico.
- **Vistas exclusivas de Oleadas 2–5:** `LocationPortalView.js`, `MachineCard.js`, `LocationServiceHistoryTab.js`, `LocationRefundsTab.js`, `SiteSanitaryStatusTab.js`, `SiteGlobalCertificateModal.js`, `SiteMonthlySlaReportModal.js`, `TechnicianRouteView.js`, `TechnicianMetricsView.js`, `TechnicianPreventiveRouteTab.js`, `TechnicianVanStockPanel.js`, `RestockerRouteView.js`, `QrReportView.js`, `PublicRefundTrackingView.js`.
- **Archivos sin deuda en el grafo (8):** `BatchRecallExecutionModal.js`, `IncidentBadge.js`, `DateTimeFormat.js`, `EvaDtsClientPreview.js`, `IncidentStatusPermissions.js` (mantiene `MACHINE_TYPE_ICONS` e `INCIDENT_CATEGORIES.icon` para Oleadas 2–5), `MapZoomPan.js`, `Mercator.js`, `OpportunisticContext.js`.
- **Suite intacta:** `OperationalZoneManagementTabTest.mjs` permanece intacto (`QA-6`).

---

## 2. Restricciones Globales y Decisiones de Implementación Clave

1. **Continuidad Options API ESM (`QA-5`) y cero dependencias externas (Art. IV):** Todo código nuevo o migrado se escribe en Vanilla JS ES Module y Vue 3 Options API sin librerías externas, sin CDN y sin literales hexadecimales nuevos (`ChartTheme.js` tampoco declara colores de respaldo en JS, `Q3`).
2. **Única excepción hex y popup autónomo (`QA-6`, `QA-7`):** `DEFAULT_ZONE_COLOR = '#2560ff'` en `OperationalZoneManagementTab.js` es la única excepción hex permitida en los 60 archivos. El popup `window.open` de `QrLabelModal.js` L240 usa `background-color: white;` para mantener blanco autónomo sin cargar `design-tokens.css`. `ExecutiveReportModal.js` sustituye sus 42 hex por `var(--color-*)` preservando blanco A4 bajo `metrics-print.css`.
3. **Disciplina de botones y primitivas CSS (`Q2`, `QA-3`, `QA-9`):** Las primitivas `.vg-subtab-header`, `.vg-table-wrap`/`.vg-table`, `.vg-num`, `.vg-empty-state`, `.vg-inline-note` y `.vg-modal-section` sustituyen estilos inline legacy respetando clases modernas M38–M42 (`.vg-taxonomy-*`, etc.). Todos los `<button>` —incluidos los de archivos sin prefijo `Coordinator*` como `MetricBreakdownTable.js`, `ExecutiveReportModal.js`, `AuditLogViewer.js`, `Admin*Tab.js`, `OperationalZoneManagementTab.js`, `QrLabelModal.js` e `IncidentCommentThreadModal.js`— visten variantes `.vg-btn`, y los grupos de `>= 2` botones fuera de modales mantienen `.vg-action-group` / `.vg-row-actions`.
4. **Regla estricta de cero emojis y puente `PreventiveLabels.js` (`Q4`, `Q5`, `QA-8`):** `CoordinatorZeroEmojiGuardTest.mjs` elimina comentarios JS (`//`, `/* ... */`) antes de escanear plantillas y cadenas ejecutables de los 49 componentes/vistas + `SuggestionFormat.js`, prohibiendo `\p{Extended_Pictographic}`, `★` (`U+2605`), `✕` (`U+2715`), `✓` (`U+2713`), `✗` (`U+2717`) y `✘` (`U+2718`), y permitiendo signos tipográficos estándar (`×`, `—`, `·`, `•`, `€`). `CoordinatorNotificationCenterModal.js` (`statusMetaOf`) y `MetricCards.js` (`trend`) migran a `vgIcon`; y la guarda verifica que los importadores de `PreventiveLabels.js` en Coordinación nunca consuman `.icon`.
5. **Degradación y ciclo de vida `Chart.js` (`Q3`, `C3`):** Las 3 vistas con `Chart.js` usan `markRaw()`, limpian instancias vía `destroyChartSafe()` (`stop()` + `destroy()`), abortan si el componente se desmontó tras `await`, y envuelven `new Chart(...)` en `try/catch` activando `chartUnavailable = true` (con la tabla de datos visible debajo).
6. **Contratos de cierre constitucional (`DocMetricsGuard` y SHA-256):** En `T-M45-10`, si `CoordinatorDashboardView.js` cambia su huella SHA-256 normalizada (LF), se actualizan `RestockingBiConstitutionalTest.php` y `UnitEconomicsBiConstitutionalTest.php` junto con las cifras de `README.md` y `docs/features_pendientes.md`.

---

## 3. Focos de Revisión (*Review Focus*)

1. **Impresión A4 aislada (`QrLabelModal.js` y `ExecutiveReportModal.js`):** Verificar que `QrLabelModal.js` abre un documento autónomo válido con `background-color: white;` y que `ExecutiveReportModal.js` imprime blanco técnico A4 bajo `metrics-print.css` sin teñirse con `--color-canvas` (`#f8f7f5`), verificado en `T-M45-06`, `T-M45-07` y `T-M45-09`.
2. **Compatibilidad en Sede y Técnico (`PreventiveLabels.js` y 7 compartidos):** Confirmar que `.icon` sigue presente e intacto en `PreventiveLabels.js` y que `LocationPortalViewTest.mjs`, `TechnicianRouteViewTest.mjs`, `ServiceSheetModalTest.mjs` y `TroubleshootingGuideUiContractTest.mjs` pasan al 100 % tras `T-M45-05`.
3. **Resiliencia de `Chart.js` sin navegador, en error de canvas o cambio rápido:** Confirmar en `T-M45-02` / `T-M45-04` / `T-M45-09` que ausencia de `window.Chart` o excepción en `new Chart(...)` deja `chartUnavailable === true` con tabla visible, y que alternar rápidamente entre pestañas en Chromium no lanza `TypeError`.
4. **Precisión de `CoordinatorZeroEmojiGuardTest.mjs`:** Incluir muestras sintéticas (auto-test dentro de la guarda) que validen rechazo de `\p{Extended_Pictographic}`, `★`, `✕`, `✓`, `✗`, `✘` en templates/strings, aceptación de `×` en `.vg-btn-close` y comentarios con `↔`, y detección de `.icon` en un consumidor simulado de `PreventiveLabels.js` (`T-M45-08`).
5. **Integridad de botones y wrapping tras refactorizar tablas/cabeceras:** Ejecutar `CoordinatorButtonVariantsGuardTest.mjs`, `CoordinatorActionsWrapGuardTest.mjs`, `LegacyButtonPaletteRetirementTest.mjs` y `FrontendTemplateCompileTest.mjs` en cada bloque (`T-M45-04`..`T-M45-08`) para detectar cualquier botón sin `.vg-btn` o celda con `white-space: nowrap` sobre múltiples botones.
