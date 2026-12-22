# Plan de Implementación Técnica: Consolidación «Estudio Cálido», Deuda Hex Cero y Auditoría Final (`50-ui-redesign-estudio-calido-polish-audit`)

**Módulo:** `50-ui-redesign-estudio-calido-polish-audit` (Oleada 6 · Deuda Hex Cero, Accesibilidad Transversal WCAG 2.1 AA y Auditoría Final)  
**Rama de Trabajo:** `re-design-polish-audit` (creada desde `new-design`)  
**Versión:** 1.1 (Alineado con `spec.md` v1.1 y contrato técnico v1.1: `D1`–`D6`, `C1`–`C6`, `QA-1`–`QA-12`)  
**Estado:** Plan Técnico v1.1 · Aprobado (`0/7` tareas completadas · listo para ejecución TDD)  
**Fecha:** Diciembre 2026  
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)  
**Especificación Funcional:** [`specs/50-ui-redesign-estudio-calido-polish-audit/spec.md`](./spec.md) (`v1.1`) · [`specs/functional/ui_redesign_estudio_calido_polish_audit_spec.md`](../functional/ui_redesign_estudio_calido_polish_audit_spec.md)  
**Contrato Técnico:** [`specs/technical/ui_redesign_estudio_calido_polish_audit_contract.md`](../technical/ui_redesign_estudio_calido_polish_audit_contract.md) (`v1.1`)  

---

## 1. Objetivo y Estrategia de Implementación

La ejecución cierra la transformación integral **«Estudio Cálido»** sobre la rama `re-design-polish-audit`, dividida en **3 bloques secuenciales** (`T-M50-01` a `T-M50-07`). Toda la implementación utiliza **CSS nativo mediante Custom Properties**, **Vue 3 Options API sobre ES Modules** (continuidad `K1` con M01–M49) y el catálogo existente `VgIcon.js` (**66 iconos congelados, `0` adiciones**), con **cero dependencias externas**, **cero cambios en backend PHP (`src/`)**, **cero cambios en las 3 hojas A4 dedicadas** (`qr-print.css`, `metrics-print.css`, `service-sheet.css`) y **cero migraciones DDL** (**61 tablas**, **67 tipos `ENUM`**, **38 migraciones** intactas).

```mermaid
flowchart TD
    subgraph B1 ["Bloque 1 · PWA v50, Deuda Cromática Cero CSS/HTML y Poda Segura (T-M50-01..03)"]
        SW["public/sw.js (v49 -> v50)\n+ 10 suites SW congeladas (QA-1)"]
        CSS["design-tokens.css + styles.css\n124->0 hex, --color-text-inverse,\nborde >= 3:1, :focus-visible,\nreduced-motion, 16px/44px, @media print"]
        PRUNE["Poda CSS muerto (C3, QA-4)\n+ DEFAULT_ZONE_COLOR #3e5673 (QA-2)\n+ fallback carmesí index.html"]
    end

    subgraph B2 ["Bloque 2 · Cero Emojis Globales, Cáscara app.js y Semántica WCAG en Vistas (T-M50-04..05)"]
        SHARED["ConnectionStateBanner (<VgIcon>)\nOfflineStorage (sin emojis)\napp.js (único main, .vg-profile-tab-btn, toast)"]
        VIEWS["aria-label en 4 filtros\nh1 semántico por superficie\nMachineCard h4 -> h3"]
    end

    subgraph B3 ["Bloque 3 · Guardas Globales, Certificación Chromium Transversal y Cierre (T-M50-06..07)"]
        GD["GlobalUiZeroEmojiGuardTest.mjs\nDesignTokenDebtRatchetTest ampliado\ntriage §6, docs/design.md, roadmap"]
        CR["3 arneses App.js -> app.js (QA-12)\nEstudioCalidoFinalAuditBrowserTest\nrun_all + DocMetricsGuard + matriz"]
    end

    SW --> CSS --> PRUNE
    B1 --> B2
    SHARED --> VIEWS
    B2 --> B3
    GD --> CR
```

---

## 2. Inventario Exacto de Ficheros a Modificar y Crear

### 2.1. Infraestructura Compartida (`public/sw.js`, `public/index.html`, `public/assets/css/*`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/sw.js` | **Modificar** | Elevar `CACHE_NAME` de `'vendguard-app-shell-v49'` a `'vendguard-app-shell-v50'` (`QA-1`). |
| `public/index.html` | **Modificar** | Migrar fallback de error de arranque (L39–L41) desde rojos Tailwind (`#fff5f5`, `#feb2b2`, `#9b2c2c`, `#fee2e2`) a paleta carmesí «Estudio Cálido» (`#fceceb`, `#c95b54`, `#8c2d27`, `#f2efe9`). |
| `public/assets/css/design-tokens.css` | **Modificar** | Añadir `--color-text-inverse: #ffffff` en `:root`; re-mapear los `124` hex fuera de `:root` (§8–§12) a tokens `var(--color-*)` y limpiar fallbacks hex redundantes; fijar borde `var(--color-ink-muted)` (`>= 3:1`) en `.form-control`/`.form-select`; añadir regla global `:focus-visible`; consolidar `@media (prefers-reduced-motion: reduce)`; podar clases y custom properties confirmadas muertas respetando `C3` y `QA-4`. |
| `public/assets/css/styles.css` | **Modificar** | Añadir `.vg-profile-tab-btn` (sin prefijo `.btn*`, `QA-5`), ergonomía móvil `16px`/`44px` para `#site-code-input`, `#access-code-input` y `.vg-profile-tabs__select` en `<= 767px`, `@media print { body { background: var(--color-surface-card) !important; } }` y podar clases confirmadas muertas respetando `C3`. |

### 2.2. Código JavaScript de Cáscara, Utilidades y Vistas

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/assets/js/components/OperationalZoneManagementTab.js` | **Modificar** | Cambiar `DEFAULT_ZONE_COLOR` (L61) de `'#2560ff'` a `'#3e5673'` (`C1`, `QA-2`). |
| `public/assets/js/components/ConnectionStateBanner.js` | **Modificar** | Sustituir `stateIcon` (`⚠️`/`✅`, L151) por `stateIconName` (`'alert-triangle'`/`'check-circle'`) con `<VgIcon aria-hidden="true" />`, preservando regiones vivas y `pointer-events: none` en `idle` (`C5`, `QA-9`). |
| `public/assets/js/utils/OfflineStorage.js` | **Modificar** | Retirar emojis `⚠️ ` y `🔒 ` de los avisos L267 y L270 conservando redacción operativa y umbrales `4 h` / `12 h`. |
| `public/assets/js/app.js` | **Modificar** | En L324–L363 usar `.vg-profile-tab-btn` sin estilos inline; en L388–L398 añadir `:role` dinámico y `.vg-btn-close` al flash toast; en L402 renderizar `div` para rutas públicas (`qr`/`tracking`) y `main` en el resto (`C2`, `QA-3`, `QA-6`). |
| `public/assets/js/views/CoordinatorDashboardView.js` | **Modificar** | Añadir `aria-label` a los 3 selects de filtro en Triaje (L2952, L2967, L2979) sin alterar `data-testid` ni estructura (`QA-7`). |
| `public/assets/js/components/CoordinatorFleetTab.js` | **Modificar** | Añadir `aria-label` al buscador `<input type="text">` (L248) y revisar filtros equivalentes en subpestañas. |
| `public/assets/js/views/LocationPortalView.js` + `public/assets/js/components/MachineCard.js` | **Modificar** | Promover encabezados de login y nombre de sede a `<h1>` manteniendo estética actual; cambiar `<h4>` de `MachineCard.js` (L275) a `<h3>` (fin salto `h2 → h4`). |
| `public/assets/js/views/TechnicianRouteView.js` | **Modificar** | Promover encabezado principal de la ruta (L4401) a `<h1>` conservando estilo visual actual. |
| `public/assets/js/views/QrReportView.js` | **Modificar** | Promover el título principal de cada rama exclusiva (`CONFIRMATION`, `LOAD_ERROR`, `NOT_FOUND`, `CAN_REPORT`) a `<h1>` preservando clase/tipografía y `<main class="vg-public-main">` (`QA-3`). |
| `public/assets/js/views/PublicRefundTrackingView.js` | **Modificar** | Garantizar un único `<h1>` visible en seguimiento activo (acción principal o `refund.status_label`), manteniendo `<h2>` en secciones secundarias y `<main class="vg-public-main">` (`QA-3`). |

### 2.3. Pruebas y Documentación Nuevas / Actualizadas

- **Pruebas nuevas:**
  - `tests/unit/GlobalUiZeroEmojiGuardTest.mjs`
  - `tests/Support/EstudioCalidoFinalAuditBrowserRunner.mjs`
  - `tests/integration/EstudioCalidoFinalAuditBrowserTest.php`
- **Pruebas actualizadas:**
  - `10` suites SW (`QA-1`): `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`, `tests/unit/eva_dts_offline_queue.test.mjs`, `tests/unit/N8nChatScopeTest.mjs`, `tests/unit/usage_wear_offline_queue.test.mjs`, `tests/frontend/batch_recall_modals.test.mjs`, `tests/frontend/coordinator_product_loading_tab.test.mjs`, `tests/frontend/restocker_route_view.test.mjs`, `tests/frontend/restocking_bi_tab.test.mjs`, `tests/frontend/site_service_history_tab.test.mjs`, `tests/frontend/unit_economics_bi_tab.test.mjs`.
  - `tests/unit/WcagContrastTest.mjs` (Grupo 9 nuevo, `QA-10`).
  - `tests/unit/DesignTokensTest.php` (verificar `--color-text-inverse`, `:focus-visible`, borde `.form-control`/`.form-select` y símbolos protegidos, `QA-4`).
  - `tests/unit/OperationalZoneManagementTabTest.mjs` (`DEFAULT_ZONE_COLOR === '#3e5673'`, `QA-2`).
  - `tests/unit/ConnectionStateBannerTest.mjs` y `tests/unit/OfflineStorageAndSyncManagerTest.mjs` (verificar `<VgIcon>` y ausencia de emojis).
  - `tests/unit/MobileShellLayoutGuardTest.mjs` (verificar `.vg-profile-tab-btn` y controles móviles `16px`/`44px`, `QA-6`).
  - Suites de vistas afectadas si asertan etiquetas `<h2`/`<h4` (`LocationPortalViewTest.mjs`, `QrReportViewTest.mjs`, `PublicRefundTrackingViewTest.mjs`, `TechnicianRouteViewTest.mjs`).
  - `tests/unit/DesignTokenDebtRatchetTest.mjs` (JS `<= 1` solo `DEFAULT_ZONE_COLOR = '#3e5673'`, CSS `0` hex fuera de `:root`, `index.html` sin rojos Tailwind, `QA-8`).
  - `3` arneses con `import('/assets/js/App.js')` → `'/assets/js/app.js'` (`QA-12`): `site_portal_estudio_calido_layout_harness.html`, `technician_mobile_estudio_calido_layout_harness.html`, `restocker_mobile_estudio_calido_layout_harness.html`.
  - Verificar huella congelada de `QrReportView.js` en `tests/integration/UnitEconomicsBiConstitutionalTest.php` y recuento `new_engine` (`110 → 111`) en `tests/unit/NewEngineChannelDocumentationTest.php` (`QA-11`).
- **Documentación:**
  - `specs/technical/auditoria_arquitectura_triage.md` §6 (`QA-8`)
  - `docs/design.md` (cierre Oleada 6 · M50)
  - `docs/roadmap_rediseno_estudio_calido.md` (estado Oleada 6)
  - `README.md`, `docs/features_pendientes.md`, `deploy/local/postgres/README.md` (`DocMetricsGuard`, `QA-11`)
  - `specs/50-ui-redesign-estudio-calido-polish-audit/traceability-matrix.md`

---

## 3. Exclusiones Explícitas (`Non-Goals`, Art. IV, Art. VI)

- **Modo Oscuro** u otro tema alternativo.
- **Tablas heredadas `.icon` / `MACHINE_TYPE_ICONS`** en `PreventiveLabels.js` e `IncidentStatusPermissions.js` (0 usos en producción, asertadas por pruebas históricas).
- **Hojas A4 dedicadas** (`qr-print.css`, `metrics-print.css`, `service-sheet.css`).
- **Botones secundarios `vg-btn-sm` de Coordinación** en `360 px` (se preserva densidad desktop-first y guardas de M44).
- **Rediseño estructural o visual** de superficies ya cerradas en M44–M49.
- **Backend PHP (`src/`), API REST, base de datos o DDL** (incluye no migrar valores `color_hex` ya guardados en `operational_zones`).
- **PR final `new-design → main`** (permanece como decisión manual del Product Owner).

---

## 4. Restricciones Globales y Focos de Revisión (*Review Focus*)

1. **Retirada de paleta `.btn*`/`.qr-btn*` (`QA-5`):** `LegacyButtonPaletteRetirementTest.mjs` prohíbe cualquier selector que coincida con `/\.(qr-)?btn(?:-[A-Za-z0-9_-]+)?/`. La nueva clase de los botones de perfil en `app.js` es `.vg-profile-tab-btn`.
2. **Poda CSS segura (`C3`, `QA-4`):** antes de borrar cualquier selector o custom property, re-verificar que no aparezca en plantillas dinámicas (`:class`), comentarios activos ni pruebas. Protegidos sin excepción: `.qr-card`, `.qr-card-center`, `.qr-spinner`, `vg-public-timeline__node--*`, las 6 clases usadas solo por tests (`chat-window-wrapper`, `chat-window-toggle`, `vg-sidebar-item--active`, `vg-bottom-sheet`, `vg-bottom-sheet__body`, `vg-bottom-sheet__footer`) y todos los símbolos validados por `DesignTokensTest.php`.
3. **Único `<main>` sin romper vistas públicas (`QA-3`):** el cambio vive exclusivamente en `app.js` L402; `<main class="vg-public-main">` permanece intacto en `QrReportView.js` y `PublicRefundTrackingView.js`.
4. **Contraste WCAG 1.4.11 y `:focus-visible` (`QA-10`):** `.form-control` y `.form-select` usan borde `var(--color-ink-muted)` (`>= 3,0:1`); `:focus-visible` global convive con halos de foco existentes.
5. **Huella congelada y sincronía documental (`QA-11`):** al editar `QrReportView.js`, recalcular y actualizar su huella SHA-256 en `UnitEconomicsBiConstitutionalTest.php`; al crear `EstudioCalidoFinalAuditBrowserTest.php`, sincronizar el canal `new_engine` (`110 → 111`) en `README.md`, `deploy/local/postgres/README.md`, `docs/features_pendientes.md` y métricas globales tras `php tests/run_all.php`.
