# Plan de Implementación Técnica: Rediseño «Estudio Cálido» del Portal de Sede B2B (`46-ui-redesign-estudio-calido-site-portal`)

**Módulo:** `46-ui-redesign-estudio-calido-site-portal` (Oleada 2 · Portal de Sede B2B `LocationPortalView`)
**Versión:** 1.4 (Alineado con `spec.md` v1.4: `D1`–`D5`, `C1`–`C6`, `Q1`–`Q8`, `QA-1`–`QA-15`)<br>
**Estado:** Plan Técnico v1.4 · Puerta SDD Fase 2 superada · Listo para Ejecución SDD (Fases 3–4)<br>
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)
**Especificación Funcional:** [`specs/46-ui-redesign-estudio-calido-site-portal/spec.md`](./spec.md) (`v1.4`) · [`specs/functional/ui_redesign_estudio_calido_site_portal_spec.md`](../functional/ui_redesign_estudio_calido_site_portal_spec.md)
**Contrato Técnico:** [`specs/technical/ui_redesign_estudio_calido_site_portal_contract.md`](../technical/ui_redesign_estudio_calido_site_portal_contract.md) (`v1.4`)

---

## 1. Arquitectura Frontend y Estructura de Ficheros

La ejecución sigue el **Enfoque A** en una única oleada sobre la rama `re-design-site-portal` dividida en **3 bloques secuenciales** (`T-M46-01` a `T-M46-09`), empleando exclusivamente **CSS nativo mediante Custom Properties**, **Vue 3 Options API sobre ES Modules** (continuidad arquitectónica heredada de M01–M45 ratificada por el Product Owner, `QA-9`) e **iconografía SVG lineal nativa** (`VgIcon.js`), con **cero dependencias externas**, **cero cambios en backend PHP (`src/`)** y **cero migraciones DDL** (**61 tablas**, **67 tipos `ENUM`**, **38 migraciones** intactas).

```mermaid
flowchart TD
    subgraph B1 ["Bloque 1 · Fundación, Cáscara, Tarjetas y PWA (T-M46-01..03)"]
        VG["VgIcon.js (59 -> 61) + IncidentStatusPermissions.js\n(MACHINE_TYPE_VG_ICONS + vgIcon; conserva .icon)"]
        SW["public/sw.js (v42 -> v43)\n+ OfflinePwaAssetsAndUiGuardTest + suites congeladas"]
        SH["App.js + AppNavbar.js + styles.css\n(Barra única, >=44px <=640px, tabs 360px, @media print certs)"]
        LP["LocationPortalView.js + MachineCard.js\n(State A, cabecera única, Q4/Q5/Q8, Art. II, 0 hex/emoji)"]
    end

    subgraph B2 ["Bloque 2 · Pestañas y Modales con Hex + Ratchet <= 531 (T-M46-04..05)"]
        SN["SiteSanitaryStatusTab + SanitaryCertificateModal\n+ SiteGlobalCertificateModal (Escape, Reintentar, E2)"]
        MD["IncidentReportModal + ImagePreview (Art. V.5)\n+ ReopenTicketModal + Ratchet <= 531 + auditoria §6"]
    end

    subgraph B3 ["Bloque 3 · 0-Hex, Guardas, Chromium y Cierre (T-M46-06..09)"]
        ZH["LocationRefundsTab + LocationServiceHistoryTab\n+ SiteMonthlySlaReportModal + SatisfactionSurveyModal"]
        GD["LocationPortalZeroEmojiGuardTest (12 excl.)\n+ docs/design.md (Oleada 2)"]
        QA["SitePortalEstudioCalidoLayoutBrowserTest (4 viewports + E1..E4)\n+ php tests/run_all.php + SHA-256 + traceability-matrix.md"]
    end

    VG --> SH
    SW --> SH
    SH --> LP
    B1 --> B2
    SN --> MD
    B2 --> B3
    ZH --> GD
    GD --> QA
```

---

### 1.1. Inventario de Ficheros a Crear y Modificar

#### Bloque 1 — Fundación `VgIcon`/`IncidentStatusPermissions`/`sw.js`, Cáscara Consolidada, `LocationPortalView` y `MachineCard` (`T-M46-01`..`T-M46-03`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/assets/js/components/VgIcon.js` | **Modificar** | Mantener los 59 iconos de M44–M45 y añadir `coffee` y `cup-soda` al final (`61` iconos totales, `Q2`, `QA-1`). |
| `public/assets/js/utils/IncidentStatusPermissions.js` | **Modificar** | Añadir `MACHINE_TYPE_VG_ICONS` y `vgIcon` en `INCIDENT_CATEGORIES`, manteniendo intactos `MACHINE_TYPE_ICONS` e `INCIDENT_CATEGORIES.icon` hasta Oleadas 3–5 (`C4`). |
| `public/sw.js` | **Modificar** | Elevar `CACHE_NAME` a `'vendguard-app-shell-v43'` (`QA-2`). |
| `public/assets/js/App.js` | **Modificar** | Añadir `isSiteAuthenticated()`, ocultar `.vg-profile-bar` en sesión de Sede autenticada, propagar `currentView`/`showCredentialsGuide` a `AppNavbar` y restablecer `showCredentialsGuide = false` en `handleLogout()`/`switchView()` (`Q1`, `QA-12`). |
| `public/assets/js/components/AppNavbar.js` | **Modificar** | Suprimir la píldora duplicada `SEDE-BCN-01` en sesión de Sede, alojar `profile-credentials-toggle` y `profile-view-select`, sustituir `height: 32px` inline por `.vg-navbar__action-btn` y compactar *Ayuda* + *Credenciales demo* a solo icono `>= 44 px` en `<= 640 px` (`Q1`, `Q6`, `QA-3`, `QA-13`). |
| `public/assets/css/styles.css` | **Modificar** | Añadir `.vg-navbar__action-btn`, `.vg-navbar__compact-label`, `@media print` para `.vg-cert-printable-container` (`QA-11`), `.vg-machine-card*`, `.vg-csat-star--active` (`QA-12`), ajustar `.vg-location-portal-header__actions` móvil (`QA-3`) y retirar override `display: grid` de `.vg-location-portal-tabs` en `<= 640 px` (`QA-4`). |
| `public/assets/js/views/LocationPortalView.js` | **Modificar** | `51` hex / `10` emojis → `0`: State A editorial, cabecera única sin `btn-role-guide-location`, 4 pestañas `.vg-btn.vg-btn-tab` subrayadas, banner inline `Q4`/`E1`, `.vg-empty-state` con `btn-clear-machines-filter` (`Q8`) y deep link `E3`. |
| `public/assets/js/components/MachineCard.js` | **Modificar** | `31` hex / `7` emojis → `0`: 3 zonas, `cardBorderColor` determinista sin fallbacks hex (`QA-7`, `QA-8`, `QA-13`), corrección falsa alarma `isPerishable`, prioridad Art. II `Q5` (`v-else-if="!isSanitaryQuarantine"` + secundario compacto) y preservación de marcadores `QA-8`. |

#### Bloque 2 — Pestañas y Modales con Deuda Hex (`+ ImagePreview.js`) + Rebaja del Trinquete (`T-M46-04`..`T-M46-05`)

| Grupo / Tarea | Ficheros | Cambio Principal |
| :--- | :--- | :--- |
| **`T-M46-04` · Control Higiénico y Certificados (3)** | `SiteSanitaryStatusTab.js` (`92` hex, `17` em), `SanitaryCertificateModal.js` (`53` hex, `4` em), `SiteGlobalCertificateModal.js` (`55` hex, `7` em). | `0` hex / `0` emojis; KPIs `tabular-nums`, `SEASONAL_PAUSE`/`DESCONOCIDO` neutros (`QA-12`), tabla 7 cols en `.vg-table-wrap`, `vgIcon`, error inline `Q4`/`E1`, `btn-clear-sanitary-filter` (`Q8`), `Escape` + *Reintentar* + guarda `E2` (`Q7`, `QA-15`), preservando `id="printable-sanitary-cert"` / `id="printable-global-cert"` y `window.print()` (`QA-6`, `QA-11`). |
| **`T-M46-05` · Reporte, Previsualización, Reapertura y Ratchet (3)** | `IncidentReportModal.js` (`49` hex, `5` em), `ImagePreview.js` (`17` hex, `0` em, `QA-10`), `ReopenTicketModal.js` (`24` hex, `2` em). | `0` hex / `0` emojis; `.vg-modal-section`, `.vg-btn`, consumo `vgIcon`, preservación Art. V.5 (`5 MB` y formatos seguros); rebaja de `CEILING` en `DesignTokenDebtRatchetTest.mjs` de `903` a **`<= 531`** + actualización `specs/technical/auditoria_arquitectura_triage.md` §6 (`QA-10`). |

#### Bloque 3 — 4 Superficies ya en `0` Hex, Guardas, Certificación Chromium y Cierre (`T-M46-06`..`T-M46-09`)

* **`T-M46-06` (4 archivos ya en `0` hex):** `LocationRefundsTab.js` (`3` emojis → `0`, error inline `Q4`, teclado PIN intacto), `LocationServiceHistoryTab.js` (`3` emojis → `0`, primitivas M45), `SiteMonthlySlaReportModal.js` (`3` emojis → `0`, `data-testid="report-print"` y `service-sheet.css` intactos `QA-6`), `SatisfactionSurveyModal.js` (`1` `★` → `<VgIcon name="star">` con `.vg-csat-star--active` + `.vg-textarea`, `QA-12`).
* **Pruebas y documentación nuevas (`T-M46-07`..`T-M46-09`):** `tests/unit/LocationPortalZeroEmojiGuardTest.mjs`, `tests/frontend/site_portal_estudio_calido_layout_harness.html`, `tests/Support/SitePortalEstudioCalidoLayoutBrowserRunner.mjs`, `tests/integration/SitePortalEstudioCalidoLayoutBrowserTest.php`, `specs/46-ui-redesign-estudio-calido-site-portal/traceability-matrix.md`.
* **Pruebas y documentación actualizadas:** `VgIconTest.mjs`, `IncidentStatusPermissionsUtilTest.mjs`, `OfflinePwaAssetsAndUiGuardTest.mjs` + 9 suites congeladas de versión SW (`batch_recall_modals.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `restocker_route_view.test.mjs`, `restocking_bi_tab.test.mjs`, `site_service_history_tab.test.mjs`, `unit_economics_bi_tab.test.mjs`, `eva_dts_offline_queue.test.mjs`, `N8nChatScopeTest.mjs`, `usage_wear_offline_queue.test.mjs`), `LocationPortalViewTest.php` / `.mjs`, `LocationPortalPendingInfoBannerTest.mjs`, `MachineCardSanitaryQuarantineTest.mjs`, `SiteSanitaryComponentsTest.mjs`, `DesignTokenDebtRatchetTest.mjs`, `specs/technical/auditoria_arquitectura_triage.md`, `ReopenTicketModalTest.mjs`, `LocationRefundsTabTest.mjs`, `docs/design.md`, `tests/integration/UnitEconomicsBiConstitutionalTest.php` (SHA-256 de `LocationPortalView.js`), `README.md` y `docs/features_pendientes.md` (`DocMetricsGuard`).

---

### 1.2. Ficheros Explícitamente Intactos (`Non-Goals`, Art. IV, Art. VI)

- **`src/*` y `database/*`:** `0` cambios en backend PHP, endpoints REST ni SQL (`61` tablas, `67` `ENUM`, `38` migraciones intactas).
- **Hojas `@media print` dedicadas:** `public/assets/css/service-sheet.css`, `public/assets/css/qr-print.css` y `public/assets/css/metrics-print.css` intactas en blanco técnico.
- **Guía estática A4 y *polling*:** `public/docs/guia_rapida_por_rol_a4.html` sin modificaciones; sin *polling* automático en Portal de Sede (`Q8`).
- **Compartidos ya limpios en Sede (`0` hex / `0` emojis):** `ServiceSheetModal.js`, `IncidentCommentThreadModal.js`, `ModalDialog.js`, `IncidentBadge.js`, `QrRefundRequestBlock.js`, `OpportunisticContext.js`, `DateTimeFormat.js`.
- **Vistas reservadas a Oleadas 3–5 y exclusión transitiva (`QA-14`):** `TechnicianRouteView.js`, `TechnicianMetricsView.js`, `TechnicianPreventiveRouteTab.js`, `TechnicianVanStockPanel.js`, `RestockerRouteView.js`, `QrReportView.js`, `PublicRefundTrackingView.js` y `PendingInfoPauseModal.js`.
- **Suite intacta:** `tests/integration/SiteServiceHistoryLayoutBrowserTest.php` permanece intacta (`Q3`).

---

## 2. Restricciones Globales y Decisiones de Implementación Clave

1. **Continuidad Options API ESM (`QA-9`) y cero dependencias externas (Art. IV):** Todo código nuevo o migrado se escribe en Vanilla JS ES Module y Vue 3 Options API sin librerías externas, sin CDN y sin literales hexadecimales nuevos (`0` hex en los 12 archivos exclusivos).
2. **Cáscara única consolidada sin conflictos CSS (`Q1`, `Q6`, `QA-3`, `QA-12`, `QA-13`):** `App.js` oculta `.vg-profile-bar` en sesión de Sede autenticada y cierra `showCredentialsGuide` en `handleLogout()` y `switchView()`; `AppNavbar.js` migra el `height: 32px` inline a `.vg-navbar__action-btn` para que `@media (max-width: 640px)` aplique `min-width: 44px; min-height: 44px;` en *Ayuda* y *Credenciales demo* manteniendo las clases vigiladas por `MobileShellLayoutGuardTest.mjs`.
3. **Prioridad sanitaria Art. II y determinismo de `MachineCard.js` (`Q5`, `QA-7`, `QA-8`, `QA-13`):** `cardBorderColor` devuelve un único token puro por estado (`'var(--color-urgency-critical)'` en cuarentena/bloqueo 72 h/`CRITICAL`; `'var(--color-warning-text)'` en `PENDING_INFO`; `'var(--color-info-border)'` en avería ordinaria; `'var(--color-success-border)'` en garantía 48 h; `'var(--color-hairline)'` en operativa). `v-else-if="!isSanitaryQuarantine"` suprime la píldora verde *Operativa* bajo cuarentena sin avería, y el expediente secundario se compacta cuando coexiste con cuarentena, preservando los marcadores y el aislamiento Art. V.4.
4. **Impresión A4 real sobre el mismo DOM (`QA-6`, `QA-11`):** `styles.css` añade `@media print` para `.vg-cert-printable-container` siguiendo el patrón `.vg-picking-sheet` para imprimir `#printable-sanitary-cert` y `#printable-global-cert` en blanco técnico A4 sin tocar `service-sheet.css`, `qr-print.css` ni `metrics-print.css`.
5. **Resiliencia ante errores, carrera y estados vacíos (`Q4`, `Q7`, `Q8`, `E1`, `E2`):** Banners inline `--color-error-*` preservando listados y filtros activos al fallar recargas (`Q4`, `E1`); cierre con `Escape`, *Reintentar* y guarda de secuencia/cierre ante respuestas tardías en los dos certificados (`Q7`, `E2`); `.vg-empty-state` accionable cuando `total > 0` (`Q8`).
6. **Contratos de cierre constitucional (`DocMetricsGuard` y SHA-256):** En `T-M46-09`, tras modificar `LocationPortalView.js`, se actualiza su huella SHA-256 normalizada (LF) en `UnitEconomicsBiConstitutionalTest.php` junto con las cifras verificadas de `README.md` y `docs/features_pendientes.md`.

---

## 3. Focos de Revisión (*Review Focus*)

1. **Cáscara móvil y `MobileShellLayoutGuardTest.mjs` (`T-M46-02`):** Verificar que `AppNavbar.js` mantiene `.vg-navbar__inner`, `.vg-navbar__actions`, `.vg-navbar__session` (rama `user`) y `<span>Salir</span>`, que *Ayuda* / *Credenciales demo* alcanzan `>= 44 × 44 px` en `<= 640 px`, y que `.vg-location-portal-tabs` permanece en fila única desplazable sin overflow a `360 px` (`QA-3`, `QA-4`, `QA-13`).
2. **Contratos sanitarios de `MachineCard.js` (`T-M46-03`):** Confirmar `cardBorderColor === 'var(--color-urgency-critical)'` bajo cuarentena, ausencia de píldora *Operativa* bajo cuarentena sin avería, coexistencia compacta con `PENDING_INFO`/avería, ausencia de rojo en `isPerishable` sana y preservación exacta de `MachineCardSanitaryQuarantineTest.mjs` L174 y L198–224 (`Q5`, `QA-8`).
3. **Impresión A4 real de certificados y `service-sheet.css` (`T-M46-04`, `T-M46-08`):** Confirmar que `.vg-cert-printable-container` pasa a `visibility: visible` y papel blanco A4 en `@media print` ocultando los botones de cierre/impresión, sin romper `.vg-picking-sheet` ni `service-sheet.css` (`QA-6`, `QA-11`).
4. **Precisión de `LocationPortalZeroEmojiGuardTest.mjs` (`T-M46-07`):** Incluir auto-pruebas sintéticas (rechazo de `\p{Extended_Pictographic}|★|✕|✓|✗|✘` en templates/strings, aceptación de `×`/`—`/`·`/`•`/`€` y comentarios con `↔`, detección de `.icon` / `MACHINE_TYPE_ICONS` de `IncidentStatusPermissions.js`), cubriendo los **12 archivos exclusivos** (con `ImagePreview.js`, excluyendo `PendingInfoPauseModal.js`, `QA-10`, `QA-14`).
5. **Cobertura Chromium 4 viewports + `E1`–`E4` (`T-M46-08`):** Verificar State A, 4 pestañas, deep link `?site=&ticket=`, error con filtro vacío (`E1`), teclado `refund-pin-modal` en `360 × 800 px`, aviso de archivo `> 5 MB` Art. V.5 (`E4`) y cierre `Escape` en certificados (`E2`) con `0` errores JS, `0` overflow y `0` emojis en `innerText`.
