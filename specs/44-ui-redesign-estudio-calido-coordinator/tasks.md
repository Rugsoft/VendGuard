# Plan de Tareas de Implementación (`tasks.md`): Rediseño del Sistema Visual «Estudio Cálido» y Arquitectura Operativa de Coordinación (`44-ui-redesign-estudio-calido-coordinator`)

**Módulo:** `44-ui-redesign-estudio-calido-coordinator` (Oleada 1 · Sistema Base «Estudio Cálido» + Coordinación)  
**Versión:** 1.2 (Alineado con `spec.md` v1.2, `plan.md` v1.2 y contrato técnico v1.2: `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-4`)<br>
**Estado:** v1.2 · Puerta SDD Fase 2 superada · En ejecución (`4/8` tareas)<br>
**Metodología:** SDD (Specification-Driven Development) · TDD · Guardas de Diseño, Accesibilidad WCAG AA y Deuda Cromática  
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    T1["T-EC-01: Tokens CSS,\nBadges & Docs"] --> T2["T-EC-02: Catálogo\nSVG VgIcon.js"]
    T2 --> T3["T-EC-03: Layout CSS\n& PWA v41"]
    T3 --> T4["T-EC-04: App Shell\n& AppNavbar"]
    T4 --> T5["T-EC-05: Cáscara Sidebar\n+ Topbar + Pareto Único"]
    T5 --> T6["T-EC-06: Superficie Triaje\nHíbrida & Trinquete"]
    T6 --> T7["T-EC-07: Chromium\n4 Viewports"]
    T7 --> T8["T-EC-08: Batería Global\n& Trazabilidad"]
```

| Fase / Tarea | Descripción Resumida | Tiempo Estimado |
| :--- | :--- | :--- |
| **`T-EC-01`** | Tokens CSS «Estudio Cálido» (`design-tokens.css`), migración `IncidentStatusPermissions.js` & `IncidentBadge.js`, actualización `docs/design.md` & `AGENTS.md` §4, y suites `DesignTokensTest.php` + `ConstitutionalAuditTest.php` | ~45 min |
| **`T-EC-02`** | Catálogo nativo de iconos SVG lineales `public/assets/js/components/VgIcon.js` (`1.5px`, `24×24`, cero dependencias) + suite unitaria `tests/unit/VgIconTest.mjs` | ~30 min |
| **`T-EC-03`** | Reglas CSS estructurales en `public/assets/css/styles.css` (sidebar, rail, cajón `< 1024px`, topbar, KPIs, sondeo, preservando `.vg-triage-*`), actualización `index.html`, `manifest.webmanifest`, `sw.js` (`v41`) y `OfflinePwaAssetsAndUiGuardTest.mjs` | ~45 min |
| **`T-EC-04`** | Desacoplamiento `app.js` ↔ `CoordinatorDashboardView.js` (`Q1`, `QA-4b`, footer), limpieza de tokens en `AppNavbar.js` y actualización `UIComponentsTest.mjs` + `UIComponentsTest.php` | ~35 min |
| **`T-EC-05`** | Cáscara unificada de Coordinación en `CoordinatorDashboardView.js` (sidebar colapsable con `Triaje y Avisos` fijo + 6 grupos + cajón móvil con foco `QA-4d` + `.vg-topbar` con controles únicos `QA-2` + sub-barras sin emojis), retirada de `tab-cause-pareto` en `CoordinatorMetricsView.js` (`C3`, `Q3`) y `CoordinatorLoginShellGuardTest.mjs` | ~65 min |
| **`T-EC-06`** | Superficie *Triaje y Avisos* híbrida (Propuesta 1 + iconos de fila Propuesta 3): banners sanitarios, 4 KPIs excluyentes 1:1 (`btn-clear-kpi-empty` en caída a `0`), errores inline de carga/sondeo (`polling-error-notice`, `btn-retry-polling`), acciones SVG (`btn-row-discard`, `btn-row-comments`, `btn-print-qr`, `btn-row-cancel-inactivity`), actualización de guardas y reducción de `CEILING` en `DesignTokenDebtRatchetTest.mjs` + suite `coordinator_estudio_calido_shell.test.mjs` | ~75 min |
| **`T-EC-07`** | Certificación visual y responsiva en Chromium headless real (`1440×900`, `1280×720`, `768×1024`, `360×800`) mediante `CoordinatorEstudioCalidoLayoutBrowserTest.php`, runner y harness | ~50 min |
| **`T-EC-08`** | Ejecución completa de la batería global (`php tests/run_all.php`), verificación 0 DDL / 0 dependencias y matriz de trazabilidad `traceability-matrix.md` | ~30 min |

---

## Detalle de Tareas

- [x] **T-EC-01 · Tokens CSS «Estudio Cálido», migración de paletas de badges en JS y actualización normativa (`design-tokens.css`, `IncidentStatusPermissions.js`, `IncidentBadge.js`, `docs/design.md`, `AGENTS.md`)**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RNF-01`, `D2`, `C4`, `QA-1`, `Art. II`, `Art. IV`.
  - **Ficheros:**
    - Modificar: `public/assets/css/design-tokens.css`, `public/assets/js/utils/IncidentStatusPermissions.js`, `public/assets/js/components/IncidentBadge.js`, `docs/design.md`, `AGENTS.md` (§4).
    - Test (modificar): `tests/unit/DesignTokensTest.php`, `tests/unit/ConstitutionalAuditTest.php`.
  - **Interfaces:**
    - Produce: tokens CSS canónicos `--color-canvas: #f8f7f5`, `--color-sidebar: #f5f1ec`, `--color-sidebar-active: #ede4dd`, `--color-hairline: #e8e4de`, `--color-ink: #1f242d`, `--color-slate: #1f242d`, `--color-ink-muted: #5e6776`, `--color-primary: #3e5673`, `--color-primary-hover: #31455e`, `--color-primary-dark: #28384d`, parejas pastel (`--color-success*`, `--color-info*`, `--color-pastel-lavender*`, `--color-warning*`, `--color-error*`), `--radius-card: 12px`, `--radius-interactive: 8px`, `--radius-badge: 6px`; `AMBER_TECHNICAL_TOKENS`, `BADGE_URGENCY_PALETTE` y `BADGE_STATUS_PALETTE` consumiendo `var(--color-*)`.
  - **Alcance TDD:**
    - Primero en rojo: actualizar `DesignTokensTest.php` y `ConstitutionalAuditTest.php` para exigir los nuevos tokens «Estudio Cálido» y ratios/radios `8px`/`12px`.
    - Implementar la paleta en `design-tokens.css`, migrar `IncidentStatusPermissions.js` e `IncidentBadge.js` a tokens CSS y actualizar `docs/design.md` + `AGENTS.md` §4 conservando la escalera `.vg-btn`.
    - Verificar que `IncidentStatusPermissionsTest.mjs` (y su homólogo PHP si aplica), `DesignTokensTest.php` y `ConstitutionalAuditTest.php` pasen al 100 % y que el conteo de hex en `DesignTokenDebtRatchetTest.mjs` baje respecto a `2179`.
  - **Verificación prevista:** `php tests/unit/DesignTokensTest.php`, `php tests/unit/ConstitutionalAuditTest.php`, `node --test tests/unit/IncidentStatusPermissionsTest.mjs`, `node tests/unit/DesignTokenDebtRatchetTest.mjs`.
  - **Cierre (2026-12-15):** `design-tokens.css` define los tokens «Estudio Cálido» (`#3e5673`/`#31455e`/`#28384d`, lienzo `#f8f7f5`, sidebar `#f5f1ec`/`#ede4dd`, tintas `#1f242d`/`#525b6b`/`#5e6776`, hairlines `#e8e4de`/`#d5cfc7`, parejas pastel salvia/azul niebla/lavanda/arena/carmesí Art. II, botón peligro `#9e2f29`/`#7d221d`, radios `12px`/`8px`/`6px` y sombras); `AMBER_TECHNICAL_TOKENS`, `BADGE_URGENCY_PALETTE` y `BADGE_STATUS_PALETTE` en `IncidentStatusPermissions.js` y los fallbacks + radio `--radius-badge` de `IncidentBadge.js` consumen exclusivamente `var(--color-*)` (0 literales hex en ambos JS); `docs/design.md` y `AGENTS.md` §4 actualizados a «Estudio Cálido». `DesignTokensTest.php` **27/27**, `ConstitutionalAuditTest.php` **46/46**, `IncidentStatusPermissionsUtilTest.mjs` **49/49**, `UIComponentsTest.mjs` **45/45**, `UIComponentsTest.php` **18/18**, `WcagContrastTest.mjs` **15/15 sin excepciones**, `LocationPortalPendingInfoBannerTest.mjs` **20/20**, `CoordinatorDashboardViewTest.mjs` **143/143**, `CoordinatorIncidentDetailModalTest.mjs` **192/192**; `DesignTokenDebtRatchetTest.mjs` **3/3 con 2.135 literales hex (techo 2.179, −42)**; guardas `CoordinatorButtonVariantsGuardTest` **23/23**, `CoordinatorActionsWrapGuardTest` **7/7**, `CoordinatorTriageLayoutGuardTest` **exit 0**, `LegacyButtonPaletteRetirementTest` **18/18**, `CoordinatorTriageCommentsBadgeTest` **41/41**, `OfflinePwaAssetsAndUiGuardTest` **45/45**, `CoordinatorLoginShellGuardTest` **exit 0** y `RefundsModuleClosureTest.php` **60/60**; `php -l` y `node --check` limpios; `git diff --check` sin hallazgos; **0 DDL**.

- [x] **T-EC-02 · Catálogo nativo de iconos SVG lineales `VgIcon.js` + suite `VgIconTest.mjs`**
  - **Requisitos:** `RF-01.3`, `RNF-02`, `D2`, `Art. IV`.
  - **Ficheros:**
    - Crear: `public/assets/js/components/VgIcon.js`.
    - Test (crear): `tests/unit/VgIconTest.mjs`.
  - **Interfaces:**
    - Produce: componente Vue 3 ESM `VgIcon` con props `{ name: String (required), size: 'sm' | 'md' | 'lg' ('md') }` que renderiza `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` para los 25+ nombres catalogados en §3 del contrato técnico.
  - **Alcance TDD:**
    - Primero en rojo: `VgIconTest.mjs` verifica que cada nombre del catálogo existe, genera SVG válido con `viewBox="0 0 24 24"`, `stroke-width="1.5"`, `aria-hidden="true"`, tamaños `15`/`18`/`20`, cero dependencias externas y cero emojis en el archivo.
    - Implementar `VgIcon.js` en Vanilla ES Module sin literales hexadecimales.
  - **Verificación prevista:** `node --check public/assets/js/components/VgIcon.js` y `node --test tests/unit/VgIconTest.mjs`.
  - **Cierre (2026-12-15):** creado `public/assets/js/components/VgIcon.js` como componente Vue 3 ESM autocontenido (sin imports, sin hex, sin emojis y sin `v-html`) con `VG_ICON_PATHS` de **26 iconos** del §3 del contrato (`alert-triangle`, `map`, `rotate-ccw`, `shield-check`, `layout-grid`, `truck`, `wrench`, `bar-chart`, `trending-up`, `building`, `calendar-off`, `bell`, `book-open`, `log-out`, `search`, `message-square`, `eye`, `qr-code`, `play`, `slash`, `x-circle`, `pause-circle`, `shopping-bag`, `user`, `panel-left-close`, `menu`), SVG `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="1.5"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `aria-hidden="true"`, tamaños `sm` 15 / `md` 18 / `lg` 20 px, exports `VgIcon`, `VG_ICON_PATHS`, `VG_ICON_NAMES` y `VG_ICON_SIZES`, y fallback neutro para nombre/tamaño desconocidos. `tests/unit/VgIconTest.mjs` **26/26 aserciones · exit 0** (RED previo confirmado por ausencia del módulo); `node --check` limpio en ambos ficheros; guardas `DesignTokenDebtRatchetTest` **3/3** (2.135 hex, techo 2.179), `FrontendTemplateCompileTest` **15/15** (91 plantillas / 6.371 expresiones, 0 fallos), `CoordinatorButtonVariantsGuardTest` **23/23**, `CoordinatorActionsWrapGuardTest` **7/7**, `CoordinatorTriageLayoutGuardTest` **exit 0**, `LegacyButtonPaletteRetirementTest` **18/18** (110 plantillas), `UIComponentsTest.mjs` **45/45**, `UIComponentsTest.php` **18/18**, `OfflinePwaAssetsAndUiGuardTest` **45/45**, `CoordinatorLoginShellGuardTest` **exit 0**, `DesignTokensTest.php` **27/27** y `ConstitutionalAuditTest.php` **46/46**; `git diff --check` sin hallazgos; **0 DDL**, **0 dependencias** y **0 emojis**.

- [x] **T-EC-03 · Estilos de cáscara/sidebar/topbar/KPIs en `styles.css`, actualización PWA (`v41`) y guarda PWA**
  - **Requisitos:** `RF-02`, `RF-03`, `RF-05`, `RF-06.2`, `C1`, `C5`, `C6`, `D6`, `QA-4a`, `QA-4d`.
  - **Ficheros:**
    - Modificar: `public/assets/css/styles.css`, `public/index.html`, `public/manifest.webmanifest`, `public/sw.js`.
    - Test (modificar): `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`.
  - **Interfaces:**
    - Produce: clases `.vg-coord-shell`, `.vg-sidebar`, `.vg-sidebar--collapsed`, `.vg-sidebar--mobile-open`, `.vg-sidebar-backdrop`, `.vg-sidebar-item`, `.vg-topbar`, `.vg-kpi-grid`, `.vg-kpi-card`, `.vg-kpi-card--active`, `.vg-polling-status`, `:focus-visible`, `@media (prefers-reduced-motion: reduce)`; `CACHE_NAME = 'vendguard-app-shell-v41'` con `/assets/js/components/VgIcon.js` en `APP_SHELL_ASSETS`; `theme-color` `#3e5673` y `background_color` `#f8f7f5`.
  - **Alcance TDD:**
    - Primero en rojo: actualizar aserción 1.5 de `OfflinePwaAssetsAndUiGuardTest.mjs` (`#3e5673`, `#f8f7f5`) y validar precaché de `VgIcon.js`.
    - Añadir las reglas estructurales en `styles.css` sin alterar `.vg-triage-table-card`, `.vg-triage-table-scroll`, `.vg-triage-table`, `.vg-triage-actions` (`width: 240px`, `position: sticky`, `right: 0`, `background-color: inherit`) ni `@media (min-width: 900px) .vg-triage-table-card { padding-right: 88px; }`.
    - Verificar `CoordinatorTriageLayoutGuardTest.mjs` y `OfflinePwaAssetsAndUiGuardTest.mjs` en verde.
  - **Verificación prevista:** `node tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` y `node tests/unit/CoordinatorTriageLayoutGuardTest.mjs`.
  - **Cierre (2026-12-15):** añadidas en `public/assets/css/styles.css` las reglas estructurales de la cáscara de Coordinación (`.vg-coord-shell`, `.vg-sidebar` 240px ↔ `.vg-sidebar--collapsed` 68px en escritorio y cajón `translateX` < 1024px con `.vg-sidebar--mobile-open` y `.vg-sidebar-backdrop`, `.vg-btn.vg-sidebar-item`, `.vg-topbar` 56px, `.vg-kpi-grid` 4→2→1 columnas y `.vg-btn.vg-kpi-card` con tonos pastel y estado activo, `.vg-polling-status`, foco `:focus-visible` y `@media (prefers-reduced-motion: reduce)`), sin literales hex y preservando intacto el contrato `.vg-triage-table-*`; `public/sw.js` sube a `vendguard-app-shell-v41` y precachea `/assets/js/components/VgIcon.js`; `public/manifest.webmanifest` usa `#3e5673`/`#f8f7f5` e `public/index.html` actualiza `theme-color`, favicon y pantalla de carga «Estudio Cálido» (sin `#2560ff`). Guarda PWA `OfflinePwaAssetsAndUiGuardTest.mjs` **47/47** (3 fallos RED previos); `CoordinatorTriageLayoutGuardTest` **6/6**; `DesignTokenDebtRatchetTest` **3/3** (2.135 hex, techo 2.179); `CoordinatorButtonVariantsGuardTest` **23/23**; `CoordinatorActionsWrapGuardTest` **7/7**; `LegacyButtonPaletteRetirementTest` **18/18**; `FrontendTemplateCompileTest` **15/15** (91 plantillas / 6.371 expresiones); `MobileShellLayoutGuardTest` **16/16**; `N8nChatScopeTest` **exit 0**; `UIComponentsTest.mjs` **45/45**; `UIComponentsTest.php` **18/18**; `LocationPortalViewTest` **80/80**; `TechnicianRouteViewTest` **184/184**; `SanitarySpoilageFrontendTest` **74/74**; `TroubleshootingGuideUiContractTest` **17/17**; `TroubleshootingGuideCoverageUiTest` **18/18**; `CoordinatorTriageCommentsBadgeTest` **41/41**; suites congeladas actualizadas a `v41`: `batch_recall_modals` **25/25**, `coordinator_product_loading_tab` **80/80**, `restocking_bi_tab` **55/55**, `site_service_history_tab` **34/34**, `restocker_route_view` **279/279**, `unit_economics_bi_tab` **49/49**, `eva_dts_offline_queue` **26/26**, `usage_wear_offline_queue` **28/28**; `node --check` limpio en `sw.js` y la guarda; manifiesto JSON válido; CSS con 0 hex y llaves equilibradas; `git diff --check` sin hallazgos; **0 DDL**.

- [x] **T-EC-04 · Desacoplamiento de cáscara en `app.js` y limpieza cromática de `AppNavbar.js`**
  - **Requisitos:** `RF-01.3`, `RF-02.2`, `Q1`, `QA-1`, `QA-4b`.
  - **Ficheros:**
    - Modificar: `public/assets/js/app.js`, `public/assets/js/components/AppNavbar.js`.
    - Test (modificar): `tests/unit/UIComponentsTest.mjs`, `tests/unit/UIComponentsTest.php`.
  - **Interfaces:**
    - Produce: en `app.js`, `computed.isCoordinatorAuthenticated`, ocultación condicional de `<AppNavbar />` y `.vg-profile-bar` en Coordinador autenticado, paso de props `:current-view="currentView"` y `:show-credentials-guide="showCredentialsGuide"` y escucha de `@switch-view`, `@toggle-credentials` y `@logout` en `<CoordinatorDashboardView>`, además de actualizar el texto del `<footer>` a «Estudio Cálido»; en `AppNavbar.js`, reemplazo de literales hexadecimales por `var(--color-*)` y reemplazo del emoji de ayuda por `<VgIcon>`.
  - **Alcance TDD:**
    - Primero en rojo: actualizar la aserción de `#2560ff` en `UIComponentsTest.mjs` y `UIComponentsTest.php` para exigir tokens CSS / `#3e5673` en `AppNavbar.js`.
    - Aplicar cambios en `app.js` y `AppNavbar.js`, manteniendo intactos `profile-view-select`, `profile-credentials-toggle`, `navbar-btn-role-guide`, `navbar-offline-queue-badge` y `navbar-offline-logout-blocked`.
  - **Verificación prevista:** `node tests/unit/UIComponentsTest.mjs`, `php tests/unit/UIComponentsTest.php`, `node --check public/assets/js/app.js`, `node --check public/assets/js/components/AppNavbar.js`.
  - **Cierre (2026-12-15):** `public/assets/js/app.js` añade `computed.isCoordinatorAuthenticated` (reactivo sobre `store.isCoordinator && store.state.user !== null`), oculta `<AppNavbar />` y `.vg-profile-bar` solo con `currentView === 'coordinator' && isCoordinatorAuthenticated` (preservando las guardas públicas QR/seguimiento y `profile-view-select`/`profile-credentials-toggle`), pasa `:current-view`, `:show-credentials-guide` y escucha `@switch-view`, `@toggle-credentials`, `@logout` en `<CoordinatorDashboardView>`, y sustituye los literales hex, emojis de la barra de perfiles/guía y el texto Docker del `<footer>` por tokens CSS, `<VgIcon>` y Sistema de Diseño «Estudio Cálido»; `public/assets/js/components/AppNavbar.js` elimina todos los literales hex y emojis de cabecera, consume `var(--color-*)` y `<VgIcon>` (`book-open`, `log-out`, `alert-triangle`) manteniendo `navbar-btn-role-guide`, `navbar-offline-queue-badge`, `navbar-offline-logout-blocked` y la guardia offline. Actualizada también la aserción de ocultación de `QrReportViewTest.mjs` (6.7/6.8) al contrato `QA-4b`. **Evidencia:** RED previo en `UIComponentsTest.mjs` (3.3, 4.1, 4.2 y ausencia de `isCoordinatorAuthenticated`), `UIComponentsTest.php` 15/21 y `QrReportViewTest.mjs` 2 fallos/48; GREEN `UIComponentsTest.mjs` **54/54**, `UIComponentsTest.php` **21/21**, `QrReportViewTest.mjs` **48/48**, `node --check` limpio en ambos JS y `php -l` limpio; 0 hex y 0 emojis en `app.js`/`AppNavbar.js`; `DesignTokenDebtRatchetTest` **3/3** con **2.097 literales hex en 41 JS** (techo 2.179, −38); `FrontendTemplateCompileTest` exit 0; `MobileShellLayoutGuardTest` **16/16**; `OfflinePwaAssetsAndUiGuardTest` **47/47**; `ConnectionStateBannerTest` **53/53**; `PublicRefundTrackingViewTest` **18/18**; `CoordinatorLoginShellGuardTest` **6/6**; `PreventiveTabsTest` **60/60**; `CoordinatorRefundsTabTest` **80/80**; `TechnicianDeepLinkTest` **17/17**; `OfflineStorageAndSyncManagerTest` **93/93**; `CoordinatorTriageLayoutGuardTest` **6/6**; `CoordinatorTriageCommentsBadgeTest` **41/41**; `CoordinatorActionsWrapGuardTest` **7/7**; `LegacyButtonPaletteRetirementTest` y `CoordinatorButtonVariantsGuardTest` exit 0; `git diff --check` sin hallazgos; **0 DDL**.

- [ ] **T-EC-05 · Cáscara unificada de Coordinación (Sidebar colapsable, Topbar único y deduplicación Pareto)**
  - **Requisitos:** `RF-02`, `RF-04`, `RF-05.1`, `RF-06.2`, `D3`, `D6`, `C1`, `C3`, `Q1`, `Q3`, `QA-2`, `QA-4a`, `QA-4b`, `QA-4d`.
  - **Ficheros:**
    - Modificar: `public/assets/js/views/CoordinatorDashboardView.js`, `public/assets/js/views/CoordinatorMetricsView.js`.
    - Test (modificar): `tests/unit/CoordinatorLoginShellGuardTest.mjs`.
  - **Interfaces:**
    - Consume: `VgIcon`, props `currentView` y `showCredentialsGuide` de `app.js`.
    - Produce: rama no autenticada intacta (`v-if="!isAuthenticated"`, `id="coord-email"`); rama autenticada `.vg-coord-shell` con sidebar colapsable (`sidebarCollapsed`, `mobileDrawerOpen`, gestión `Escape` + retorno de foco `QA-4d`), ancla fija `tab-incidents` + 6 grupos operativos cubriendo las 13 vistas únicas, pie de sidebar con usuario + `btn-role-guide-coordinator` + logout; `.vg-topbar` (`56px`) con migas de pan, ubicación única de `filterSearch`, `btn-batch-print` y *Actualizar* en `incidents` (`QA-2`), píldora SLA, `open-notification-center` y control compacto demo (`profile-view-select`, `profile-credentials-toggle`, `Q1`) + guía desplegable de credenciales cuando `showCredentialsGuide` sea activo; sub-barras de `Preventivo`, `Administración`, `Repuestos` y `CoordinatorMetricsView.js` sin emojis y **sin `tab-cause-pareto` duplicada**.
  - **Alcance TDD:**
    - Primero en rojo: actualizar aserción 1.5 de `CoordinatorLoginShellGuardTest.mjs` para exigir `.vg-coord-shell` en `authenticatedBranch` manteniendo intactas `1.1–1.4` y `1.6`.
    - Implementar la cáscara manteniendo `.vg-btn` en todos los `<button>` de sidebar/topbar/sub-barras (`CoordinatorButtonVariantsGuardTest.mjs`) y `vg-action-group` en todos los grupos multi-botón (`CoordinatorActionsWrapGuardTest.mjs`).
  - **Verificación prevista:** `node tests/unit/CoordinatorLoginShellGuardTest.mjs`, `node tests/unit/CoordinatorButtonVariantsGuardTest.mjs`, `node tests/unit/CoordinatorActionsWrapGuardTest.mjs`, `node tests/unit/LegacyButtonPaletteRetirementTest.mjs`.

- [ ] **T-EC-06 · Superficie «Triaje y Avisos» híbrida, KPIs 1:1, sondeo con recuperación inline y trinquete**
  - **Requisitos:** `RF-03`, `RF-06`, `D4`, `C2`, `Q2`, `Q4`, `Q5`, `QA-1`, `QA-2`, `QA-3`, `QA-4a`, `QA-4c`.
  - **Ficheros:**
    - Modificar: `public/assets/js/views/CoordinatorDashboardView.js`.
    - Test (modificar): `tests/unit/CoordinatorTriageCommentsBadgeTest.mjs`, `tests/unit/QrCoordinatorComponentsTest.mjs`, `tests/unit/QrCoordinatorComponentsTest.php`, `tests/unit/DesignTokenDebtRatchetTest.mjs`.
    - Test (crear): `tests/frontend/coordinator_estudio_calido_shell.test.mjs`.
  - **Interfaces:**
    - Produce: 4 tarjetas KPI `.vg-btn.vg-kpi-card` (`kpi-filter-active`, `kpi-filter-critical-food`, `kpi-filter-unassigned`, `kpi-filter-pending-parts`) con estado `aria-pressed`, filtro excluyente 1:1 sincronizado con `metrics()` y botón `btn-clear-kpi-empty` cuando un KPI activo cae a `0` (`QA-3`); aviso inline de fallo de carga/sondeo/refresco (`polling-error-notice`, `btn-retry-polling`) coordinado con `navigator.onLine` (`Q4`, `QA-4c`); tabla aireada sin emojis con acciones `Asignar`/`Reanudar`, `btn-view-detail`, iconos SVG `btn-row-comments` (`row-comments-count`), `btn-print-qr`, `btn-row-discard` (`.vg-btn-icon.vg-btn-ghost.vg-btn-ghost-danger`) y `btn-row-cancel-inactivity` con texto compacto visible (`Q5`).
  - **Alcance TDD:**
    - Primero en rojo: actualizar `CoordinatorTriageCommentsBadgeTest.mjs` y `QrCoordinatorComponentsTest.*` (`QA-1`), y escribir `coordinator_estudio_calido_shell.test.mjs` cubriendo sidebar en 6 grupos + ancla fija, ausencia de `tab-cause-pareto` en `CoordinatorMetricsView`, filtro KPI 1:1 y caída a `0`, error inline `polling-error-notice` + `btn-retry-polling` (y no duplicación offline), `btn-row-discard` SVG y `btn-row-cancel-inactivity` con texto.
    - Implementar la nueva superficie *Triaje y Avisos*, verificar que el conteo real de hex en JS baja significativamente de `2179` y fijar el nuevo `CEILING` exacto en `DesignTokenDebtRatchetTest.mjs`.
  - **Verificación prevista:** `node --test tests/frontend/coordinator_estudio_calido_shell.test.mjs`, `node tests/unit/CoordinatorTriageCommentsBadgeTest.mjs`, `node tests/unit/QrCoordinatorComponentsTest.mjs`, `php tests/unit/QrCoordinatorComponentsTest.php`, `node tests/unit/DesignTokenDebtRatchetTest.mjs`, `node tests/unit/CoordinatorButtonVariantsGuardTest.mjs`, `node tests/unit/CoordinatorActionsWrapGuardTest.mjs`.

- [ ] **T-EC-07 · Verificación visual y responsiva en Chromium real (`1440×900`, `1280×720`, `768×1024`, `360×800`)**
  - **Requisitos:** `RF-05`, `RNF-01`, `RNF-03`, `RNF-04`, `RNF-05`, `C1`, `C5`, `D6`, `Q6`, `QA-4d`.
  - **Ficheros:**
    - Crear: `tests/integration/CoordinatorEstudioCalidoLayoutBrowserTest.php`, `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`, `tests/frontend/coordinator_estudio_calido_layout_harness.html`.
  - **Alcance TDD:**
    - Montar `CoordinatorDashboardView` real con `design-tokens.css` y `styles.css` de producción en Chromium headless: verificar en los 4 viewports `scrollWidth <= clientWidth`, colapso de sidebar (`240px` ↔ `68px`), cajón móvil (`< 1024px`) con cierre por `Escape` y retorno de foco al disparador, filtro KPI 1:1 y estado vacío `btn-clear-kpi-empty`, banner sanitario Art. II en carmesí de alto contraste, aviso inline `polling-error-notice`, margen derecho `88px` para chat en `>= 900px`, hojas `@media print` A4 intactas sin fondo crema, y cero errores de consola.
  - **Verificación prevista:** `php tests/integration/CoordinatorEstudioCalidoLayoutBrowserTest.php`.

- [ ] **T-EC-08 · Batería global completa, auditoría 0 DDL / 0 dependencias y trazabilidad de cierre**
  - **Requisitos:** `RNF-02`, `RNF-06`, `Art. I`–`Art. VII`, §8 (*Definition of Done*).
  - **Ficheros:**
    - Crear: `specs/44-ui-redesign-estudio-calido-coordinator/traceability-matrix.md`.
    - Modificar (cierre): `specs/44-ui-redesign-estudio-calido-coordinator/tasks.md` (marcar tareas y evidencias observadas).
  - **Alcance de Verificación:**
    - Ejecutar la batería completa (`php tests/run_all.php`), confirmar **0 migraciones DDL** (61 tablas / 67 `ENUM` / 38 migraciones intactas), **0 dependencias externas**, `php -l` y `node --check` limpios en todos los ficheros tocados, `git diff --check` sin hallazgos y documentar la matriz `RF/RNF/D/C/Q/QA ↔ Código ↔ Test` en `traceability-matrix.md`.
  - **Verificación prevista:** `php tests/run_all.php` y `git diff --check`.
