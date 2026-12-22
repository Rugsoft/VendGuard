# CONTRATO TÉCNICO: CONSOLIDACIÓN «ESTUDIO CÁLIDO», DEUDA CROMÁTICA CERO Y AUDITORÍA TRANSVERSAL FINAL (MÓDULO 50)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)  
**Módulo:** 50 · Consolidación Transversal «Estudio Cálido», Deuda Hex Cero y Auditoría Final WCAG 2.1 AA (Oleada 6)  
**Especificación Funcional:** [`specs/50-ui-redesign-estudio-calido-polish-audit/spec.md`](../50-ui-redesign-estudio-calido-polish-audit/spec.md)  
**Versión:** 1.1 · Aprobada por el Product Owner (2026-12-22 · Puerta SDD Fase 2 superada)  
**Fecha:** Diciembre 2026

---

## 1. Mapa de Migración Cromática CSS (`public/assets/css/design-tokens.css`)

`styles.css` ya declara `0` literales hexadecimales. En `design-tokens.css` existen **`124` literales hex fuera de `:root`** (principalmente en utilidades heredadas §8–§12, L929–L1381, con `~240` referencias vivas en componentes JS). Para lograr **`0` hex fuera de `:root`** sin reescribir `~240` llamadas en JS:

1. **Token inverso en `:root`:** declarar `--color-text-inverse: #ffffff;` dentro de `:root` para que ningún selector fuera de `:root` declare `#ffffff`.
2. **Fallbacks redundantes:** sustituir `var(--color-..., #hex)` fuera de `:root` por `var(--color-...)` limpio, dado que `:root` es la fuente única de verdad en el mismo archivo.
3. **Re-mapeo semántico de clases utilitarias y Bootstrap activas:**

| Selectores en `design-tokens.css` | Re-mapeo a Tokens «Estudio Cálido» |
| :--- | :--- |
| `.bg-light`, `.table-hover tbody tr:hover`, `.modal-footer` | `background-color: var(--color-canvas)` / `var(--color-surface-1)` |
| `.bg-white`, botones/inputs/modales/tarjetas con `#ffffff` | `background-color: var(--color-surface-card)` |
| `.text-white`, `.modal-header.bg-primary`, `.modal-header.bg-secondary`, `.modal-header.bg-danger` (texto) | `color: var(--color-text-inverse)` |
| `.bg-secondary`, `.form-control:disabled`, `.form-select:disabled`, `.input-group-text`, `.table-light` | `background-color: var(--color-surface-1)` |
| `.bg-success`, `.bg-success-subtle`, `.border-success-subtle`, `.alert-success` | `var(--color-success-bg)`, `var(--color-success-text)`, `var(--color-success-border)` |
| `.bg-danger`, `.bg-danger-subtle`, `.border-danger-subtle`, `.alert-danger` | `var(--color-error-bg)`, `var(--color-error-text)`, `var(--color-error-border)` |
| `.form-control.is-invalid`, `.form-select.is-invalid`, `.invalid-feedback` | `var(--color-error-border)` / `var(--color-error-text)` (sin `#dc2626`) |
| `.modal-header.bg-danger` (fondo) | `background-color: var(--color-danger); color: var(--color-text-inverse);` |
| `.bg-warning`, `.bg-warning-subtle`, `.border-warning-subtle`, `.alert-warning` | `var(--color-warning-bg)`, `var(--color-warning-text)`, `var(--color-warning-border)` |
| `.bg-info`, `.bg-info-subtle`, `.border-primary-subtle`, `.alert-info` | `var(--color-info-bg)`, `var(--color-info-text)`, `var(--color-info-border)` |
| `.bg-dark`, `.modal-header.bg-secondary` (fondo) | `background-color: var(--color-ink); color: var(--color-text-inverse);` |
| `.form-control`, `.form-select` (borde en reposo) | `border: 1px solid var(--color-ink-muted);` (`>= 3,0:1` WCAG 1.4.11) |

*(Las sombras `rgba(...)` existentes permanecen fuera de la regla de literales hexadecimales, usando los tokens `--shadow-*` de `:root` siempre que aplique.)*

---

## 2. Reglas Transversales WCAG 2.1 AA en CSS

### 2.1. Indicador Global de Foco (`design-tokens.css`)
```css
:is(button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])):focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
```
Se valida que conviva sin recortes visuales con los halos de foco existentes de `.vg-input:focus`, `.form-control:focus`, `.vg-btn:focus-visible` y `.vg-public-radio-option:focus-within`.

### 2.2. Consolidación de `prefers-reduced-motion: reduce` (`design-tokens.css`)
Unificar en un bloque global (manteniendo cualquier especificidad necesaria de `styles.css` si procede) que neutralice animaciones decorativas y transiciones de desplazamiento sin ocultar estados:
```css
@media (prefers-reduced-motion: reduce) {
  .spinner-border,
  .qr-indicator-pulse,
  .vg-public-skeleton-line,
  .vg-public-spinner,
  .vg-skeleton-card,
  .vg-skeleton-line {
    animation: none !important;
  }

  .modal,
  .modal-content,
  .vg-coord-shell,
  .vg-coord-shell *,
  .vg-sidebar,
  .vg-sidebar-backdrop,
  .vg-topbar,
  .vg-kpi-card,
  .vg-sidebar-item,
  .vg-bottom-sheet,
  .vg-modal-sheet-mobile,
  .vg-tech-bottom-nav,
  .vg-restock-modal-sheet,
  .vg-restock-bottom-nav,
  .vg-public-details summary::after {
    transition: none !important;
    scroll-behavior: auto !important;
  }
}
```

### 2.3. Ergonomía Táctil Móvil (`styles.css`)
```css
@media (max-width: 767px) {
  #site-code-input,
  #access-code-input,
  .vg-profile-tabs__select {
    font-size: 16px;
    min-height: 44px;
  }
}
```

### 2.4. Botones de Selector de Perfil (`styles.css`, sin prefijo `.btn*` — `QA-5`)
```css
.vg-profile-tab-btn {
  height: 32px;
  font-size: 13px;
  padding: 0 12px;
  border-radius: var(--radius-interactive);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
```

### 2.5. Fondo Blanco General en `@media print` (`styles.css`)
```css
@media print {
  body {
    background: var(--color-surface-card) !important;
  }
}
```
Las tres hojas A4 dedicadas (`qr-print.css`, `metrics-print.css`, `service-sheet.css`) **no se modifican**.

---

## 3. Inventario de Poda de CSS Muerto y Exclusiones Protegidas

### 3.1. Candidatos a Poda (re-verificar en Fase 4 antes de borrar)
- **`public/assets/css/styles.css` (`6` clases candidatas sin uso en prod ni tests):**
  - Verificadas sin referencia en `public/`: `vg-technician-tabs`, `vg-bottom-sheet-backdrop`, `vg-bottom-sheet__header`.
  - Modificadores estáticos sin coincidencia literal (confirmar antes de borrar que no se construyan por interpolación `:class`): `vg-taxonomy-chip--warning`, `vg-kpi-card--active`, `vg-restock-stop-card--recall`.
- **`public/assets/css/design-tokens.css` (utilidades heredadas y `.qr-*` pre-M49):**
  - Utilidades sin uso: `d-none`, `flex-nowrap`, `flex-row`, `align-items-end`, `align-items-stretch`, `justify-content-end`, `justify-content-start`, `gap-4`, `m-0`, `mt-0`, `mt-4`, `me-3`, `p-2`, `py-1`, `px-2`, `px-4`, `fw-normal`, `text-decoration-none`, `fs-1`, `fs-2`, `fs-3`, `card-header`, `form-control-sm`, `bg-warning-subtle`, `border-warning-subtle`, `border-success-subtle`, `modal-sm`.
  - `.qr-*` obsoletas pre-M49: `qr-header`, `qr-logo-container`, `qr-brand-name`, `qr-badge-public`, `qr-content-wrapper`, `qr-chip-header`, `qr-chip-label`, `qr-chip-lock`, `qr-chip-main`, `qr-machine-code`, `qr-chip-sub`, `qr-health-alert-banner`, `qr-health-icon`, `qr-health-text`, `qr-confirmation-icon`, `qr-status-indicator-badge`, `qr-footer`.
  - Custom properties sin referencia en CSS, prod ni `DesignTokensTest.php` (`13`): `--color-border-card`, `--color-warning-dark`, `--color-urgency-critical-border`, `--font-size-display-xl`, `--font-line-height-display-xl`, `--font-size-display-lg`, `--font-line-height-display-lg`, `--font-line-height-display-md`, `--font-line-height-display-sm`, `--font-line-height-heading-lg`, `--font-line-height-body-lg`, `--font-line-height-label-md`, `--spacing-2xl`. *(Nota: la documentación de la escala en `docs/design.md` se mantendrá coherente si se retiran o se documentan como reservados solo los tokens conservados.)*

### 3.2. Exclusiones **PROHIBIDAS** de Podar (`C3`, `QA-4`)
- **Consumo compartido fuera de vistas públicas:** `.qr-card`, `.qr-card-center`, `.qr-spinner` (`QrLabelModal.js`, `QrBatchPrintView.js`, `DesignTokensTest.php`).
- **Modificadores BEM dinámicos (`:class` en Vue):** `vg-public-timeline__node--complete`, `vg-public-timeline__node--current`, `vg-public-timeline__node--rejected`, `vg-public-timeline__node--pending`, `vg-public-timeline__node--skipped`.
- **Referencias en prod o tests:** `route-map-modal` (verificar aparición en `public/` antes de tocar), `chat-window-wrapper`, `chat-window-toggle`, `vg-sidebar-item--active`, `vg-bottom-sheet`, `vg-bottom-sheet__body`, `vg-bottom-sheet__footer`, `text-start`, `rounded`, `qr-indicator-pulse`, `route-map-backdrop`.
- **Cualquier token o selector validado por `tests/unit/DesignTokensTest.php`.**

---

## 4. Contrato de Cambios por Archivo JS / HTML

| Archivo | Cambio Exacto | Contratos Preservados |
| :--- | :--- | :--- |
| `public/assets/js/components/OperationalZoneManagementTab.js` (L61) | `export const DEFAULT_ZONE_COLOR = '#3e5673';` | `<input type="color">` sigue aceptando `#RRGGBB` y zonas existentes conservan su `color_hex` |
| `public/index.html` (L39–L41) | Fallback error de carga: fondo `#fceceb`, borde `#c95b54`, texto `#8c2d27`, bloque técnico `#f2efe9` | Mismo mensaje, botón recargar y `window.addEventListener('error', ...)` |
| `public/assets/js/components/ConnectionStateBanner.js` (L151) | Importar `VgIcon`; sustituir `stateIcon` (`⚠️`/`✅`) por `stateIconName` (`'alert-triangle'` / `'check-circle'`) renderizado con `<VgIcon :name="stateIconName" size="sm" />` (`aria-hidden="true"`) | `CONNECTION_STATUS_EVENT`, `role="status"`/`role="alert"`, `pointer-events: none` en `idle`, botón *Reintentar* `>= 44 px` |
| `public/assets/js/utils/OfflineStorage.js` (L267, L270) | Retirar prefijos `⚠️ ` y `🔒 ` de los mensajes de copia antigua/caducada | Mismo texto operativo, semántica y umbrales `4 h` / `12 h` |
| `public/assets/js/app.js` (L324–L402) | (a) Sustituir estilos inline de los 4 botones de perfil por `vg-profile-tab-btn`. (b) Añadir `:role="flashMessage.type === 'error' ? 'alert' : 'status'"` al flash toast y usar `.vg-btn-close` en el botón de cierre. (c) En L402, usar `<component :is="(currentView === 'qr' || currentView === 'tracking') ? 'div' : 'main'" ...>` para evitar doble `<main>` (`QA-3`) | `.vg-profile-tabs`, `.vg-profile-bar__inner`, `.vg-profile-guide`, `select[data-testid="profile-view-select"]` (`QA-6`) |
| `public/assets/js/views/CoordinatorDashboardView.js` (L2952, L2967, L2979) | Añadir `aria-label="Filtrar por estado"`, `aria-label="Filtrar por urgencia"` y `aria-label="Filtrar por nivel de despacho"` | Todos los `data-testid`, `v-model`, `@change` y estructura (`QA-7`) |
| `public/assets/js/components/CoordinatorFleetTab.js` (L248) | Añadir `aria-label="Buscar máquina por código, modelo o planta"` al `<input type="text">` | `v-model="searchQuery"`, placeholder y filtros existentes |
| `public/assets/js/views/LocationPortalView.js` (L464, L567) y `MachineCard.js` (L275) | Promover encabezado de login y nombre de sede a `<h1>` (manteniendo tamaño/peso visual actual); cambiar `<h4>` de `MachineCard.js` a `<h3>` (elimina salto `h2 → h4`) | Estética, clases y `data-testid` intactos |
| `public/assets/js/views/TechnicianRouteView.js` (L4401) | Promover encabezado principal de la ruta a `<h1>` (conservando estilo visual actual) | Estética y contratos móviles M47 intactos |
| `public/assets/js/views/QrReportView.js` (L609, L713, L731, L923) | Promover el título principal de cada rama exclusiva (`CONFIRMATION`, `LOAD_ERROR`, `NOT_FOUND`, `CAN_REPORT`) a `<h1>` preservando clase/tipografía `.qr-title-display` / `.qr-card-title` | `<main class="vg-public-main">`, `data-testid` y pruebas M49 intactas (`QA-3`) |
| `public/assets/js/views/PublicRefundTrackingView.js` (L365, L380, L403) | Garantizar un único `<h1>` visible en la rama de seguimiento activa (p. ej. el titular de la acción principal si existe, o el estado `refund.status_label` en caso contrario), manteniendo `<h2>` para el resto de secciones | `<main class="vg-public-main">`, `data-testid` y jerarquía «Acción Primero» intactos |

---

## 5. Contrato de Guardas Automáticas, PWA `v50` y Suite Chromium Transversal

### 5.1. `tests/unit/DesignTokenDebtRatchetTest.mjs`
- Mantiene `CEILING = 1` en `public/assets/js/`, añadiendo verificación explícita de que el único literal encontrado sea `DEFAULT_ZONE_COLOR = '#3e5673'` en `OperationalZoneManagementTab.js`.
- Añade comprobación CSS: **`0` literales hex fuera de `:root`** en `public/assets/css/design-tokens.css` y `public/assets/css/styles.css` (ignorando comentarios).
- Añade comprobación HTML: ausencia de `#fff5f5`, `#feb2b2`, `#9b2c2c` y `#fee2e2` en `public/index.html`.
- Mantiene sincronía exacta con `specs/technical/auditoria_arquitectura_triage.md` §6 (`QA-8`).

### 5.2. `tests/unit/GlobalUiZeroEmojiGuardTest.mjs` (nueva)
- Escanea recursivamente `public/assets/js/app.js`, `public/assets/js/views/*.js`, `public/assets/js/components/*.js` (excluyendo `vendor/`) y `public/assets/js/utils/OfflineStorage.js`.
- Ignora comentarios de bloque/línea y excluye únicamente el símbolo legal `©` (`U+00A9`).
- Falla ante cualquier coincidencia con `/[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}★✕✓✗✘]/u`.
- No escanea las tablas heredadas `.icon` / `MACHINE_TYPE_ICONS` de `PreventiveLabels.js` ni `IncidentStatusPermissions.js` (Non-Goal §4.2).

### 5.3. `tests/unit/WcagContrastTest.mjs` (Grupo 9 nuevo)
- Verifica que `.form-control` y `.form-select` declaren borde `var(--color-ink-muted)` (o token resuelto con contraste `>= 3,0:1` contra `--color-surface-card` y `--color-canvas`).
- Verifica la presencia de una regla `:focus-visible` global en `design-tokens.css`.

### 5.4. Actualización de Service Worker (`v49 → v50`)
- `public/sw.js` (L25): `const CACHE_NAME = 'vendguard-app-shell-v50';`.
- Actualizar la referencia esperada en las 10 suites (`QA-1`):
  1. `tests/frontend/batch_recall_modals.test.mjs`
  2. `tests/frontend/coordinator_product_loading_tab.test.mjs`
  3. `tests/frontend/restocker_route_view.test.mjs`
  4. `tests/frontend/restocking_bi_tab.test.mjs`
  5. `tests/frontend/site_service_history_tab.test.mjs`
  6. `tests/frontend/unit_economics_bi_tab.test.mjs`
  7. `tests/unit/eva_dts_offline_queue.test.mjs`
  8. `tests/unit/N8nChatScopeTest.mjs`
  9. `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`
  10. `tests/unit/usage_wear_offline_queue.test.mjs`

### 5.5. Portabilidad CI de Arneses (`QA-12`)
Normalizar `import('/assets/js/App.js')` → `import('/assets/js/app.js')` en:
- `tests/frontend/site_portal_estudio_calido_layout_harness.html`
- `tests/frontend/technician_mobile_estudio_calido_layout_harness.html`
- `tests/frontend/restocker_mobile_estudio_calido_layout_harness.html`

### 5.6. Suite Transversal Chromium (`tests/integration/EstudioCalidoFinalAuditBrowserTest.php` + runner)
- Reutiliza el patrón `VENDGUARD_TEST_CATEGORY = 'new_engine'` (código de salida `2` si no hay navegador o Node `WebSocket`).
- Recorre las **7 superficies** (`Login`, `SitePortal-Auth`, `Coordinator`, `Technician-Auth`, `Restocker-Auth`, `Public-QR`, `Public-Tracking`) en `1440 × 900` y `360 × 800`, verificando:
  - `overflowPx === 0`, `consoleErrors.length === 0`.
  - `lowTextContrast.length === 0`, `lowBorderContrast.length === 0`.
  - `mainCount === 1`, `hasH1 === true`, `skippedHeadings.length === 0`, `unnamedControls.length === 0`.
  - `emojis` vacío (salvo `©` legal).
  - `Tab` focus visible en los controles iniciales en escritorio.
  - `prefers-reduced-motion: reduce` sin animaciones continuas.
  - En `360 × 800`, `#site-code-input`, `#access-code-input` y `select[data-testid="profile-view-select"]` con `font-size >= 16px` y `height >= 44px`.
  - `@media print` con `getComputedStyle(document.body).backgroundColor === 'rgb(255, 255, 255)'`.
