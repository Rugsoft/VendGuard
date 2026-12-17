# Plan de Tareas de Implementación (`tasks.md`): Rediseño «Estudio Cálido» del Portal de Sede B2B (`46-ui-redesign-estudio-calido-site-portal`)

**Módulo:** `46-ui-redesign-estudio-calido-site-portal` (Oleada 2 · Enfoque A en 3 Bloques)
**Versión:** 1.4 (Alineado con `spec.md` v1.4, `plan.md` v1.4 y contrato técnico v1.4: `D1`–`D5`, `C1`–`C6`, `Q1`–`Q8`, `QA-1`–`QA-15`)<br>
**Estado:** v1.4 · Puerta SDD Fase 2 superada · En ejecución (`3/9` tareas)<br>
**Metodología:** SDD (Specification-Driven Development) · TDD · Guardas de Diseño, WCAG AA y Deuda Cromática
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    T1["T-M46-01: VgIcon (61),\nIncidentStatusPermissions y sw v43"] --> T2["T-M46-02: App.js, AppNavbar.js\ny styles.css (cáscara + print certs)"]
    T2 --> T3["T-M46-03: LocationPortalView\ny MachineCard (Art. II + Q4/Q5/Q8)"]
    T3 --> T4["T-M46-04: SiteSanitaryStatusTab\ny 2 Certificados (Escape/Reintentar)"]
    T4 --> T5["T-M46-05: IncidentReportModal,\nImagePreview, Reopen y Ratchet <= 531"]
    T5 --> T6["T-M46-06: 4 Superficies 0-Hex\n(Refunds, History, SLA, CSAT)"]
    T6 --> T7["T-M46-07: Guarda Cero Emojis (12)\ny docs/design.md"]
    T7 --> T8["T-M46-08: Certificación Chromium\n4 Viewports + E1..E4"]
    T8 --> T9["T-M46-09: Batería Global,\nSHA-256 y Trazabilidad"]
```

| Tarea | Bloque | Descripción Resumida | Estado |
| :--- | :---: | :--- | :---: |
| **`T-M46-01`** | B1 | `VgIcon.js` (`59` → `61`: `coffee`, `cup-soda`), puente `IncidentStatusPermissions.js` (`MACHINE_TYPE_VG_ICONS` + `vgIcon`), `public/sw.js` → `v43` y suites `VgIconTest.mjs`, `IncidentStatusPermissionsUtilTest.mjs`, `OfflinePwaAssetsAndUiGuardTest.mjs` + suites congeladas | ✅ Completada |
| **`T-M46-02`** | B1 | Cáscara consolidada `App.js` + `AppNavbar.js` (`isSiteAuthenticated`, sin píldora duplicada, `.vg-navbar__action-btn` `>= 44 px` en `<= 640 px`, cierre de credenciales) y reglas `styles.css` (`.vg-location-portal-*`, tira `360 px`, `.vg-machine-card*`, `.vg-csat-star--active`, `@media print` `.vg-cert-printable-container`) | ✅ Completada |
| **`T-M46-03`** | B1 | Rediseño editorial `LocationPortalView.js` (`51` hex, `10` em → `0`; State A, cabecera única, 4 pestañas subrayadas, error inline `Q4`/`E1`, `btn-clear-machines-filter` `Q8`, deep link `E3`) y `MachineCard.js` (`31` hex, `7` em → `0`; 3 zonas, `cardBorderColor` determinista, corrección `isPerishable`, prioridad Art. II `Q5`) + alineación de suites | ✅ Completada |
| **`T-M46-04`** | B2 | Migración `SiteSanitaryStatusTab.js` (`92` hex, `17` em → `0`; primitivas M45, tabla 7 cols `.vg-table-wrap`, `SEASONAL_PAUSE`/`DESCONOCIDO` neutros, error inline `Q4`/`E1`, `btn-clear-sanitary-filter` `Q8`), `SanitaryCertificateModal.js` (`53` hex, `4` em → `0`) y `SiteGlobalCertificateModal.js` (`55` hex, `7` em → `0`, `Escape` + *Reintentar* + guarda `E2`, A4 intacto) + `SiteSanitaryComponentsTest.mjs` | ⏳ Pendiente |
| **`T-M46-05`** | B2 | Migración `IncidentReportModal.js` (`49` hex, `5` em → `0`), `ImagePreview.js` (`17` hex → `0`, Art. V.5, `QA-10`) y `ReopenTicketModal.js` (`24` hex, `2` em → `0`) + rebaja `CEILING <= 531` en `DesignTokenDebtRatchetTest.mjs` + `auditoria_arquitectura_triage.md` §6 + `ReopenTicketModalTest.mjs` | ⏳ Pendiente |
| **`T-M46-06`** | B3 | Barrido `0` emojis y paridad M45 en las 4 superficies ya en `0` hex: `LocationRefundsTab.js` (`3` em → `0`, error inline `Q4`), `LocationServiceHistoryTab.js` (`3` em → `0`), `SiteMonthlySlaReportModal.js` (`3` em → `0`) y `SatisfactionSurveyModal.js` (`1` `★` → `<VgIcon name="star">` relleno + `.vg-textarea`, `QA-12`) + alineación de suites | ⏳ Pendiente |
| **`T-M46-07`** | B3 | Creación de `tests/unit/LocationPortalZeroEmojiGuardTest.mjs` (12 archivos exclusivos, auto-pruebas sintéticas, no-consumo `.icon`/`MACHINE_TYPE_ICONS`, exclusión `PendingInfoPauseModal.js`) y actualización de `docs/design.md` (cierre Oleada 2) | ⏳ Pendiente |
| **`T-M46-08`** | B3 | Suite Chromium dedicada en 4 viewports (`site_portal_estudio_calido_layout_harness.html`, `SitePortalEstudioCalidoLayoutBrowserRunner.mjs`, `SitePortalEstudioCalidoLayoutBrowserTest.php`) cubriendo State A, 4 pestañas, modales, `@media print` `.vg-cert-printable-container` y `E1`–`E4` | ⏳ Pendiente |
| **`T-M46-09`** | B3 | Batería global `php tests/run_all.php`, actualización SHA-256 (`UnitEconomicsBiConstitutionalTest.php`), `DocMetricsGuard` (`README.md`, `docs/features_pendientes.md`), auditoría `0` DDL / `0` deps / `0` cambios `src/`, y `traceability-matrix.md` | ⏳ Pendiente |

---

## Detalle de Tareas

- [x] **T-M46-01 · Ampliación de `VgIcon.js` (`59` → `61`), puente `IncidentStatusPermissions.js` y PWA `sw.js` `v43`**
  - **Requisitos:** `RF-04.1`, `RF-06.1`, `RF-06.2`, `RNF-02`, `D4`, `C4`, `Q2`, `QA-1`, `QA-2`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/VgIcon.js`, `public/assets/js/utils/IncidentStatusPermissions.js`, `public/sw.js`.
    - Test (modificar): `tests/unit/VgIconTest.mjs`, `tests/unit/IncidentStatusPermissionsUtilTest.mjs`, `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` y las 9 suites congeladas de versión SW (`batch_recall_modals.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `restocker_route_view.test.mjs`, `restocking_bi_tab.test.mjs`, `site_service_history_tab.test.mjs`, `unit_economics_bi_tab.test.mjs`, `eva_dts_offline_queue.test.mjs`, `N8nChatScopeTest.mjs`, `usage_wear_offline_queue.test.mjs`).
  - **Interfaces:**
    - `VgIcon.js` conserva los 59 nombres M44–M45 en cabeza y añade `coffee` y `cup-soda` al final (`61` iconos).
    - `IncidentStatusPermissions.js` exporta `MACHINE_TYPE_VG_ICONS` (`HOT_DRINKS: 'coffee'`, `COLD_DRINKS: 'cup-soda'`, `SNACKS: 'package'`, `PERISHABLE_FOOD: 'snowflake'`, `COMBO: 'layout-grid'`) y añade `vgIcon` en `INCIDENT_CATEGORIES`, manteniendo intactos `MACHINE_TYPE_ICONS` e `INCIDENT_CATEGORIES.icon`.
    - `public/sw.js` eleva `CACHE_NAME` a `'vendguard-app-shell-v43'`.
  - **Alcance TDD:**
    - RED: actualizar `VgIconTest.mjs` (`M46_ICON_NAMES`, longitud `61`), añadir aserciones en `IncidentStatusPermissionsUtilTest.mjs` para `MACHINE_TYPE_VG_ICONS` y `vgIcon`, y actualizar `OfflinePwaAssetsAndUiGuardTest.mjs` (2.3b `v43`) + las 9 suites congeladas a `v43`; observar fallo antes de editar producción.
    - GREEN: implementar los 2 iconos en `VgIcon.js`, el puente en `IncidentStatusPermissions.js` y `v43` en `public/sw.js`.
  - **Verificación:** `node tests/unit/VgIconTest.mjs`, `node tests/unit/IncidentStatusPermissionsUtilTest.mjs`, `node tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`, `node --check public/assets/js/components/VgIcon.js public/assets/js/utils/IncidentStatusPermissions.js public/sw.js`, y las 9 suites congeladas.
  - **Cierre (2026-12-17):** RED observado antes de tocar producción: `VgIconTest.mjs` 27/29 (fallos 2.1 y 2.1d; `catalog=59`, faltan `coffee` y `cup-soda`), `IncidentStatusPermissionsUtilTest.mjs` aborta con `SyntaxError` por export ausente `MACHINE_TYPE_VG_ICONS` y `OfflinePwaAssetsAndUiGuardTest.mjs` 46/47 (fallo 2.3b, esperaba `vendguard-app-shell-v43`). GREEN: `VgIcon.js` conserva los 59 iconos M44–M45 en cabeza y añade `coffee` y `cup-soda` al final (`61` iconos, trazados SVG `24×24` válidos y distintos, 0 imports, 0 hex, 0 emojis); `IncidentStatusPermissions.js` añade `MACHINE_TYPE_VG_ICONS` (`Object.freeze`: `HOT_DRINKS: 'coffee'`, `COLD_DRINKS: 'cup-soda'`, `SNACKS: 'package'`, `PERISHABLE_FOOD: 'snowflake'`, `COMBO: 'layout-grid'`) y `vgIcon` en las 5 entradas de `INCIDENT_CATEGORIES` (`TEMPERATURE_COLD: 'snowflake'`, `PAYMENT_SYSTEM: 'coins'`, `PRODUCT_JAM: 'alert-triangle'`, `ELECTRICAL_OFF: 'zap'`, `OTHER: 'pencil'`), preservando intactos `MACHINE_TYPE_ICONS` e `.icon`; `public/sw.js` eleva `CACHE_NAME` a `'vendguard-app-shell-v43'`; `VgIconTest.mjs` añade `M46_ICON_NAMES` y aserciones 2.1 (61 nombres) y 2.1d (cola M46 en orden), `IncidentStatusPermissionsUtilTest.mjs` añade 7.6–7.8 y `OfflinePwaAssetsAndUiGuardTest.mjs` (2.3b) junto a las 9 suites congeladas pasan a `v43`. Evidencia: `VgIconTest.mjs` **29/29**; `IncidentStatusPermissionsUtilTest.mjs` **52/52**; `OfflinePwaAssetsAndUiGuardTest.mjs` **47/47**; suites congeladas **25/25, 82/82, 279/279, 58/58, 34/34, 52/52, 26/26, 38/38, 29/29**; `DesignTokenDebtRatchetTest.mjs` **3/3**; `LegacyButtonPaletteRetirementTest.mjs` **18/18 (111 plantillas, 5 hojas)**; `FrontendTemplateCompileTest.mjs` **15/15 (91 plantillas, 6.483 expresiones)**; `MobileShellLayoutGuardTest.mjs` **16/16**; `node --check` en `VgIcon.js`, `IncidentStatusPermissions.js` y `sw.js` limpio; `git diff --check` limpio; 0 cambios en `src/` y `database/`, 0 DDL y 0 dependencias.

- [x] **T-M46-02 · Cáscara consolidada (`App.js`, `AppNavbar.js`) y reglas CSS del Portal de Sede (`styles.css`)**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RF-01.3`, `RF-05.1`, `RNF-01`, `RNF-03`, `RNF-05`, `D1`, `C2`, `Q1`, `Q6`, `QA-3`, `QA-4`, `QA-11`, `QA-12`, `QA-13`.
  - **Ficheros:**
    - Modificar: `public/assets/js/App.js`, `public/assets/js/components/AppNavbar.js`, `public/assets/css/styles.css`.
  - **Interfaces:**
    - `App.js`: añade `isSiteAuthenticated()`, oculta `.vg-profile-bar` cuando `currentView === 'portal' && isSiteAuthenticated`, pasa `:current-view="currentView"` y `:show-credentials-guide="showCredentialsGuide"` + `@switch-view` / `@toggle-credentials` a `AppNavbar`, despliega `.vg-profile-guide` bajo `AppNavbar` y pone `this.showCredentialsGuide = false` en `handleLogout()` y `switchView()`.
    - `AppNavbar.js`: oculta su píldora redundante `SEDE-BCN-01` cuando `isSiteSession`, aloja `profile-credentials-toggle` y `profile-view-select`, sustituye `height: 32px` inline por `.vg-navbar__action-btn` y envuelve los textos de *Ayuda* y *Credenciales demo* en `.vg-navbar__compact-label` manteniendo `aria-label`, `title` y clases vigiladas por `MobileShellLayoutGuardTest.mjs`.
    - `styles.css`: añade `.vg-navbar__action-btn`, `.vg-navbar__compact-label` (`>= 44 × 44 px` en `<= 640 px`), ajuste móvil de `.vg-location-portal-header__actions`, retira el `display: grid` de `.vg-location-portal-tabs` en `<= 640 px` (manteniendo fila única desplazable y `.vg-location-portal-tabs .vg-btn`), añade `.vg-machine-card*`, `.vg-machine-secondary-compact`, `.vg-csat-star--active` y el bloque `@media print` para `.vg-cert-printable-container` (patrón `.vg-picking-sheet`).
  - **Alcance TDD:**
    - RED: verificar que `MobileShellLayoutGuardTest.mjs` y `LegacyButtonPaletteRetirementTest.mjs` sirven de guarda base antes y después de la edición, y comprobar la ausencia de `@media print` para `.vg-cert-printable-container`.
    - GREEN: implementar cambios en `App.js`, `AppNavbar.js` y `styles.css` con `0` hex y `0` emojis.
  - **Verificación:** `node tests/unit/MobileShellLayoutGuardTest.mjs`, `node tests/unit/LegacyButtonPaletteRetirementTest.mjs`, `node tests/unit/WcagContrastTest.mjs`, `node tests/unit/DesignTokenDebtRatchetTest.mjs`, `node tests/unit/FrontendTemplateCompileTest.mjs`.
  - **Cierre (2026-12-17):** RED observado antes de editar producción: guardas base en verde (`MobileShellLayoutGuardTest.mjs` 16/16, `LegacyButtonPaletteRetirementTest.mjs` 18/18, `WcagContrastTest.mjs` 37/37, `DesignTokenDebtRatchetTest.mjs` 3/3, `FrontendTemplateCompileTest.mjs` 15/15, `QrReportViewTest.mjs` 48/48, `UIComponentsTest.mjs` 55/55); comprobación de brecha confirmó ausencia de `isSiteAuthenticated`, props de `AppNavbar`, `.vg-navbar__action-btn`, `.vg-navbar__compact-label`, `@media print` de `.vg-cert-printable-container`, `.vg-machine-card--accent-critical` y `.vg-csat-star--active`; nuevas aserciones 4.5–4.14 de `UIComponentsTest.mjs` en rojo (fallo 4.5 y `TypeError` por `App.computed.isSiteAuthenticated` ausente). GREEN: `App.js` añade `isSiteAuthenticated()` (`Boolean(store.isSiteSession && store.state.location !== null)`), pasa `:current-view`, `:show-credentials-guide` y eventos `@switch-view` / `@toggle-credentials` a `AppNavbar`, oculta `.vg-profile-bar` con `...(HIDE_CHROME_CONDITION) && !(currentView === 'portal' && isSiteAuthenticated)`, despliega `.vg-profile-guide` bajo `AppNavbar` y restablece `showCredentialsGuide = false` en `switchView()` y `handleLogout()`; `AppNavbar.js` declara props `currentView`/`showCredentialsGuide` y eventos `switch-view`/`toggle-credentials`, suprime la píldora duplicada `SEDE-BCN-01` + nombre en sesión de Sede alojando `profile-view-select` y `profile-credentials-toggle` (`key`) compactos, migra `height: 32px` inline de *Ayuda* y *Salir* a `.vg-navbar__action-btn`, envuelve textos de *Ayuda* y *Credenciales demo* en `.vg-navbar__compact-label` conservando `aria-label`, `title` y `<span>Salir</span>`; `styles.css` añade `.vg-navbar__action-btn`, `.vg-navbar__compact-label` (44×44 px y ocultación visual en `<= 640 px` de sesión de Sede), cabecera móvil en fila única flex, retira el `display: grid` de `.vg-location-portal-tabs` en `<= 640 px`, añade `.vg-machine-card*` con acentos laterales de `3px`, `.vg-machine-secondary-compact`, `.vg-csat-star--active` y el bloque `@media print` de `.vg-cert-printable-container` replicando `.vg-picking-sheet`. Evidencia: `MobileShellLayoutGuardTest.mjs` **16/16**; `LegacyButtonPaletteRetirementTest.mjs` **18/18 (111 plantillas, 5 hojas)**; `WcagContrastTest.mjs` **37/37**; `DesignTokenDebtRatchetTest.mjs` **3/3**; `FrontendTemplateCompileTest.mjs` **15/15 (91 plantillas, 6.491 expresiones)**; `UIComponentsTest.mjs` **60/60**; `UIComponentsTest.php` **22/22**; `QrReportViewTest.mjs` **48/48**; `CoordinatorLoginShellGuardTest.mjs` **18/18**; `OfflinePwaAssetsAndUiGuardTest.mjs` **47/47**; `TechnicianDeepLinkTest.mjs` **17/17**; `LocationPortalPendingInfoBannerTest.mjs` **20/20**; `ConnectionStateBannerTest.mjs` en verde; `node --check` en `App.js`, `AppNavbar.js` y `UIComponentsTest.mjs` limpio; `git diff --check` limpio; 0 hex nuevos en CSS; 0 cambios en `src/` y `database/`, 0 DDL y 0 dependencias.

- [x] **T-M46-03 · Rediseño editorial de `LocationPortalView.js` y `MachineCard.js` (`0` hex / `0` emojis)**
  - **Requisitos:** `RF-01`, `RF-02`, `RF-04.2`, `RF-05.2`, `RNF-01`, `RNF-03`, `RNF-04`, `D1`, `D2`, `C1`, `C5`, `C6`, `Q4`, `Q5`, `Q8`, `QA-4`, `QA-5`, `QA-7`, `QA-8`, `QA-13`, `QA-15`.
  - **Ficheros:**
    - Modificar: `public/assets/js/views/LocationPortalView.js`, `public/assets/js/components/MachineCard.js`.
    - Test (modificar): `tests/unit/LocationPortalViewTest.php`, `tests/unit/LocationPortalViewTest.mjs`, `tests/unit/LocationPortalPendingInfoBannerTest.mjs`, `tests/unit/MachineCardSanitaryQuarantineTest.mjs`.
  - **Interfaces:**
    - `LocationPortalView.js`: registra `<VgIcon>`, elimina los `51` hex y `10` emojis, aplica State A editorial, cabecera única sin `btn-role-guide-location`, 4 pestañas `.vg-btn.vg-btn-tab` subrayadas, banner inline `Q4`/`E1` preservando máquinas y filtros activos, `.vg-empty-state` con `btn-clear-machines-filter` (`Q8`) y continuidad de `openDeepLinkedIncident()` (`E3`).
    - `MachineCard.js`: registra `<VgIcon>`, elimina los `31` hex y `7` emojis, estructura en 3 zonas, `cardBorderColor` determinista sin fallbacks hex (`'var(--color-urgency-critical)'` en cuarentena/bloqueo 72 h/`CRITICAL`, `'var(--color-warning-text)'` en `PENDING_INFO`, `'var(--color-info-border)'` en avería ordinaria, `'var(--color-success-border)'` en garantía 48 h, `'var(--color-hairline)'` en operativa), `typeInfo` con `MACHINE_TYPE_VG_ICONS` sin rojo en perecederas sanas, `v-else-if="!isSanitaryQuarantine"` suprimiendo píldora *Operativa* bajo cuarentena + bloque secundario compacto (`Q5`), y preservación exacta de marcadores y aislamiento Art. V.4 (`QA-8`).
  - **Alcance TDD:**
    - RED: actualizar `LocationPortalViewTest.php`, `LocationPortalViewTest.mjs`, `LocationPortalPendingInfoBannerTest.mjs` y `MachineCardSanitaryQuarantineTest.mjs` (solo aserciones visuales legacy + nuevas pruebas `Q4`, `Q5`, `Q8`, `E1`, preservando L174 y L198–224 en cuarentena); confirmar fallo antes de editar los componentes.
    - GREEN: migrar `LocationPortalView.js` y `MachineCard.js` cumpliendo todos los criterios.
  - **Verificación:** `php tests/unit/LocationPortalViewTest.php`, `node tests/unit/LocationPortalViewTest.mjs`, `node tests/unit/LocationPortalPendingInfoBannerTest.mjs`, `node tests/unit/MachineCardSanitaryQuarantineTest.mjs`, `node tests/unit/MachineCardCommentsBadgeTest.mjs`, `node tests/unit/TieredSlaFrontendTest.mjs`, `node tests/unit/OpportunisticFrontendIntegrationTest.mjs`, `node tests/unit/FrontendTemplateCompileTest.mjs`.
  - **Cierre (2026-12-17):** RED observado antes de editar producción: `LocationPortalViewTest.mjs` exit 1 con 14 fallos, `MachineCardSanitaryQuarantineTest.mjs` 6 fallos, `LocationPortalPendingInfoBannerTest.mjs` 5 fallos, `MachineCardCommentsBadgeTest.mjs` 2 fallos, `site_service_history_tab.test.mjs` 1 fallo y `LocationPortalViewTest.php` 18 fallos; brecha medida: `LocationPortalView.js` 51 hex / 10 emojis y `MachineCard.js` 31 hex / 7 emojis. GREEN: `LocationPortalView.js` registra `VgIcon` y queda en 0 hex / 0 emojis, State A con tarjeta editorial `.vg-card` y enlace `link-role-guide-login-sede` con `book-open`, cabecera única sin `btn-role-guide-location` con `map-pin` y `refresh-cw`, 4 pestañas `.vg-btn.vg-btn-tab` subrayadas con `clipboard`/`shield-check`/`coins`/`clock`, banner inline `location-portal-inline-error` (`Q4`/`E1`) que conserva máquinas y filtro activo frente al bloque completo solo con parque vacío, `.vg-empty-state` con `btn-clear-machines-filter` (`Q8`) solo si `totalCount > 0`, y `openDeepLinkedIncident()` intacto; `MachineCard.js` registra `VgIcon`, queda en 0 hex / 0 emojis y 0 `.icon`, estructura en 3 zonas, `cardBorderColor` determinista con tokens puros (`urgency-critical` en cuarentena/bloqueo 72 h/`CRITICAL`, `warning-text` en `PENDING_INFO`, `info-border` en avería ordinaria, `success-border` en garantía 48 h, `hairline` en operativa), `accentClass` con acentos laterales, `typeInfo.vgIcon` desde `MACHINE_TYPE_VG_ICONS` con chip neutro/lavanda sin rojo en perecederas sanas, `v-else-if="!isSanitaryQuarantine"` en la rama operativa y `vg-machine-secondary-compact` cuando cuarentena coexiste con incidencia (`Q5`), preservando marcadores, `data-testid` y aislamiento Art. V.4/V.5; `styles.css` solo reubica el bloque `.vg-machine-card*`/`.vg-csat-star*` de T-M46-02 fuera de la sección «Módulo 30 · Contrato SLA» (sin reglas nuevas ni hex nuevos) para mantener verde `TieredSlaFrontendTest.mjs` 7.3; actualización de aserciones visuales legacy en `LocationPortalViewTest.php/.mjs`, `LocationPortalPendingInfoBannerTest.mjs`, `MachineCardSanitaryQuarantineTest.mjs`, `MachineCardCommentsBadgeTest.mjs`, `site_service_history_tab.test.mjs` y huella protegida de `LocationPortalView.js` en `UnitEconomicsBiConstitutionalTest.php` (`718774db…`). Evidencia: `LocationPortalViewTest.php` **15/15** (incluye `LocationPortalViewTest.mjs` **94/94**); `LocationPortalViewTest.mjs` **94/94**; `LocationPortalPendingInfoBannerTest.mjs` **24/24**; `MachineCardSanitaryQuarantineTest.mjs` **30/30**; `MachineCardCommentsBadgeTest.mjs` **35/35**; `TieredSlaFrontendTest.mjs` **47/47**; `OpportunisticFrontendIntegrationTest.mjs` **72/72**; `FrontendTemplateCompileTest.mjs` **15/15 (91 plantillas, 6.498 expresiones)**; `site_service_history_tab.test.mjs` **34/34**; `DesignTokenDebtRatchetTest.mjs` **3/3 (contador 821, techo 903)**; `LegacyButtonPaletteRetirementTest.mjs` **18/18 (111 plantillas, 5 hojas)**; `UIComponentsTest.mjs` **60/60**; `WcagContrastTest.mjs` **37/37**; `IncidentStatusPermissionsUtilTest.mjs` **52/52**; `PreventiveTabsTest.mjs` **60/60**; `LocationPortalAccessConfirmationAndSealedNoticeTest.mjs` **26/26**; `ReopenTicketModalTest.mjs` **16/16**; `OfflinePwaAssetsAndUiGuardTest.mjs` **47/47**; `node --check` en `LocationPortalView.js`, `MachineCard.js` y las 5 suites `.mjs` tocadas limpio; `php -l` en `LocationPortalViewTest.php` y `UnitEconomicsBiConstitutionalTest.php` limpio; `git diff --check` limpio; 0 cambios en `src/` y `database/`, 0 DDL y 0 dependencias.

- [ ] **T-M46-04 · Migración de `SiteSanitaryStatusTab.js`, `SanitaryCertificateModal.js` y `SiteGlobalCertificateModal.js`**
  - **Requisitos:** `RF-03.1`, `RF-03.3`, `RF-04.2`, `RF-05.1`, `RF-05.2`, `RNF-01`, `RNF-04`, `D3`, `C1`, `C3`, `Q4`, `Q7`, `Q8`, `QA-5`, `QA-6`, `QA-11`, `QA-12`, `QA-15`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/SiteSanitaryStatusTab.js`, `public/assets/js/components/SanitaryCertificateModal.js`, `public/assets/js/components/SiteGlobalCertificateModal.js`.
    - Test (modificar): `tests/unit/SiteSanitaryComponentsTest.mjs`.
  - **Interfaces:**
    - `SiteSanitaryStatusTab.js`: `92` hex / `17` emojis → `0`; `.vg-subtab-header`, KPIs `tabular-nums` con hairline, dictamen global salvia/carmesí en sentence case, `getSemaphoreMeta` con `vgIcon` (tono neutro para `SEASONAL_PAUSE` y `DESCONOCIDO`, `QA-12`), tabla de 7 columnas completa en `.vg-table-wrap`, aviso error inline `Q4`/`E1` y `.vg-empty-state` con `btn-clear-sanitary-filter` (`Q8`).
    - `SanitaryCertificateModal.js` y `SiteGlobalCertificateModal.js`: `53`+`55` hex / `4`+`7` emojis → `0`; cierre por `Escape` (limpieza de listener), botón *Reintentar* en error, guarda `E2` contra respuestas tardías (`Q7`, `QA-15`), preservando `id="printable-sanitary-cert"`, `id="printable-global-cert"`, `.vg-cert-printable-container`, `window.print()`, textos A4 (`QA-6`, `QA-11`) y Art. V.4.
  - **Alcance TDD:**
    - RED: actualizar `SiteSanitaryComponentsTest.mjs` (L231, L233, L340 para esperar `vgIcon` y tokens, más casos `Q4`, `Q7`, `Q8`, `E2` preservando L286–292 y L346–353) y confirmar fallo.
    - GREEN: migrar los 3 componentes con `0` hex y `0` emojis.
  - **Verificación:** `node tests/unit/SiteSanitaryComponentsTest.mjs`, `node tests/unit/PreventiveTabsTest.mjs`, `node tests/unit/FrontendTemplateCompileTest.mjs`, `node tests/unit/LegacyButtonPaletteRetirementTest.mjs`.

- [ ] **T-M46-05 · Migración de `IncidentReportModal.js`, `ImagePreview.js` y `ReopenTicketModal.js` + Trinquete `<= 531`**
  - **Requisitos:** `RF-03.3`, `RF-04.2`, `RF-05.2`, `RNF-04`, `D3`, `D4`, `C1`, `QA-5`, `QA-10`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/IncidentReportModal.js`, `public/assets/js/components/ImagePreview.js`, `public/assets/js/components/ReopenTicketModal.js`, `specs/technical/auditoria_arquitectura_triage.md` (§6).
    - Test (modificar): `tests/unit/DesignTokenDebtRatchetTest.mjs` (`CEILING = 531`), `tests/unit/ReopenTicketModalTest.mjs` (y verificación de `LocationPortalAccessConfirmationAndSealedNoticeTest.mjs`, `RootCauseTaxonomyFrontendAndPwaTest.mjs`).
  - **Interfaces:**
    - `IncidentReportModal.js` (`49` hex, `5` emojis → `0`) consume `vgIcon` de `INCIDENT_CATEGORIES`, usa `.vg-modal-section`, `.vg-inline-note`, `.vg-btn`, `<VgIcon>` y preserva Art. V.5 + envío de buzón oficial.
    - `ImagePreview.js` (`17` hex → `0`) migra a tokens «Estudio Cálido» y `.vg-btn` preservando previsualización y validaciones `5 MB` / formatos seguros (`QA-10`).
    - `ReopenTicketModal.js` (`24` hex, `2` emojis → `0`) migra a `.vg-modal-section`, `.vg-btn` y `<VgIcon>`, preservando la ventana de 48 h.
    - `DesignTokenDebtRatchetTest.mjs`: rebaja `CEILING` de `903` a **`<= 531`**.
  - **Alcance TDD:**
    - RED: fijar `CEILING = 531` en `DesignTokenDebtRatchetTest.mjs` (observar fallo `> 531`) y verificar aserciones en `ReopenTicketModalTest.mjs`.
    - GREEN: migrar `IncidentReportModal.js`, `ImagePreview.js` y `ReopenTicketModal.js`, confirmar `0` hex en los 12 archivos exclusivos y `DesignTokenDebtRatchetTest.mjs` en verde (`<= 531`), actualizando `auditoria_arquitectura_triage.md` §6.
  - **Verificación:** `node tests/unit/DesignTokenDebtRatchetTest.mjs`, `node tests/unit/ReopenTicketModalTest.mjs`, `node tests/unit/LocationPortalAccessConfirmationAndSealedNoticeTest.mjs`, `node tests/unit/RootCauseTaxonomyFrontendAndPwaTest.mjs`, `node tests/unit/FrontendTemplateCompileTest.mjs`.

- [ ] **T-M46-06 · Barrido de emojis y paridad M45 en las 4 superficies ya en `0` hex**
  - **Requisitos:** `RF-03.2`, `RF-03.3`, `RF-04.2`, `RF-05.1`, `RF-05.2`, `RNF-01`, `RNF-04`, `D3`, `C1`, `C3`, `Q4`, `QA-5`, `QA-6`, `QA-12`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/LocationRefundsTab.js` (`3` em → `0`), `public/assets/js/components/LocationServiceHistoryTab.js` (`3` em → `0`), `public/assets/js/components/SiteMonthlySlaReportModal.js` (`3` em → `0`), `public/assets/js/components/SatisfactionSurveyModal.js` (`1` `★` → `0`).
    - Test (modificar): `tests/unit/LocationRefundsTabTest.mjs`, `tests/frontend/site_service_history_tab.test.mjs`.
  - **Interfaces:**
    - `LocationRefundsTab.js`: primitivas M45, `<VgIcon>`, error inline `Q4` preservando reintegros visibles, teclado PIN intacto.
    - `LocationServiceHistoryTab.js` y `SiteMonthlySlaReportModal.js`: `<VgIcon>`, primitivas M45, `data-testid="report-print"`, `window.print()` y `service-sheet.css` intactos.
    - `SatisfactionSurveyModal.js`: `<VgIcon name="star" size="sm" />` con clase `.vg-csat-star--active` para `value <= rating`, y `<textarea>` con clase `.vg-textarea` (`QA-12`).
  - **Alcance TDD:**
    - RED: actualizar `site_service_history_tab.test.mjs` L536 y comprobar si `LocationRefundsTabTest.mjs` espera emojis; añadir comprobación `Q4` en `LocationRefundsTabTest.mjs`.
    - GREEN: migrar los 4 componentes dejando `0` emojis ejecutables y `0` hex.
  - **Verificación:** `node tests/unit/LocationRefundsTabTest.mjs`, `node tests/frontend/site_service_history_tab.test.mjs`, `node tests/unit/FrontendTemplateCompileTest.mjs`, `node tests/unit/WcagContrastTest.mjs`.

- [ ] **T-M46-07 · Guarda automática `LocationPortalZeroEmojiGuardTest.mjs` y sincronización de `docs/design.md`**
  - **Requisitos:** `RF-06.1`, `RF-06.2`, `D4`, `D5`, `C1`, `C4`, `QA-10`, `QA-14`.
  - **Ficheros:**
    - Crear: `tests/unit/LocationPortalZeroEmojiGuardTest.mjs`.
    - Modificar: `docs/design.md` (sección *Ámbito por oleadas* documentando el cierre de M46, `QA-11` y `CEILING <= 531`).
  - **Interfaces:**
    - `LocationPortalZeroEmojiGuardTest.mjs`: escanea los **12 archivos exclusivos** del Portal de Sede (excluyendo comentarios JS y excluyendo explícitamente `PendingInfoPauseModal.js`, `QA-14`), prohíbe `\p{Extended_Pictographic}|★|✕|✓|✗|✘`, prohíbe consumir `.icon` o `MACHINE_TYPE_ICONS` de `IncidentStatusPermissions.js`, e incluye auto-pruebas sintéticas de precisión.
  - **Alcance TDD:**
    - RED: ejecutar la nueva guarda verificando su comportamiento y auto-pruebas sintéticas.
    - GREEN: confirmar `0` glifos en los 12 archivos y actualizar `docs/design.md`.
  - **Verificación:** `node tests/unit/LocationPortalZeroEmojiGuardTest.mjs`, `node tests/unit/CoordinatorZeroEmojiGuardTest.mjs`, `node tests/unit/DesignTokenDebtRatchetTest.mjs`.

- [ ] **T-M46-08 · Certificación visual Chromium multi-viewport para M46 (`4 viewports` + `E1`–`E4`)**
  - **Requisitos:** `RF-05.1`, `RF-06.2`, `RNF-01`, `RNF-03`, `RNF-05`, `D5`, `Q3`, `QA-3`, `QA-4`, `QA-6`, `QA-11`, `QA-15`.
  - **Ficheros:**
    - Crear: `tests/frontend/site_portal_estudio_calido_layout_harness.html`, `tests/Support/SitePortalEstudioCalidoLayoutBrowserRunner.mjs`, `tests/integration/SitePortalEstudioCalidoLayoutBrowserTest.php`.
  - **Interfaces:**
    - Harness local sin red externa que monta `App` / `LocationPortalView` con datos locales de Sede, cubriendo: Login State A, State B autenticado (barra superior consolidada con botones compactos `>= 44 px` bajo `640 px`, cabecera única, 4 pestañas en una fila desplazable a `360 px`), las 4 pestañas (incluyendo tabla de 7 cols de Control Higiénico en `.vg-table-wrap`), apertura/cierre `Escape` de certificado + verificación `@media print` de `.vg-cert-printable-container`, error `Q4 + Q8` (`E1`), deep link `?site=...&ticket=...` (`E3`), modal `refund-pin-modal` en `360 × 800 px` y aviso error archivo `> 5 MB` Art. V.5 (`E4`) en `1440×900`, `1280×720`, `768×1024` y `360×800`.
    - Mantiene intacta `tests/integration/SiteServiceHistoryLayoutBrowserTest.php` (`Q3`).
  - **Alcance TDD:**
    - RED/GREEN: escribir harness, runner y wrapper PHP; si Chromium detecta cualquier overflow, error de consola, objetivo táctil `< 44 px` o emoji en `innerText`, corregir en el mismo ciclo hasta pasar al 100 %.
  - **Verificación:** `php tests/integration/SitePortalEstudioCalidoLayoutBrowserTest.php`, `php tests/integration/SiteServiceHistoryLayoutBrowserTest.php`.

- [ ] **T-M46-09 · Batería global, huellas SHA-256, `DocMetricsGuard` y matriz de trazabilidad**
  - **Requisitos:** `RF-05`, `RF-06.2`, `RNF-02`, `RNF-04`, `RNF-06`, `DoD 1`–`DoD 5`, `Art. I`–`Art. VII`.
  - **Ficheros:**
    - Crear: `specs/46-ui-redesign-estudio-calido-site-portal/traceability-matrix.md`.
    - Modificar (si aplica tras los cambios en `LocationPortalView.js` y nuevas suites): `tests/integration/UnitEconomicsBiConstitutionalTest.php`, `README.md`, `docs/features_pendientes.md`.
  - **Alcance TDD:**
    - RED: ejecutar `php tests/run_all.php` detectando eventuales desajustes de huella SHA-256 o `DocMetricsGuard`.
    - GREEN: sincronizar SHA-256 de `LocationPortalView.js` y cifras de suites en `README.md` / `docs/features_pendientes.md`, verificar `0` cambios en `src/` y `database/`, `0` DDL, `0` dependencias externas, y entregar `traceability-matrix.md` + re-ejecutar `php tests/run_all.php` al 100 % en verde.
  - **Verificación:** `php tests/run_all.php`, `node --check`, `php -l`, `git diff --check`, `git diff --stat new-design..HEAD`.
