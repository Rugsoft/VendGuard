# ESPECIFICACIÓN FUNCIONAL: CONSOLIDACIÓN «ESTUDIO CÁLIDO», DEUDA CROMÁTICA CERO Y AUDITORÍA TRANSVERSAL FINAL (OLEADA 6)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)  
**Módulo:** 50 · Consolidación Transversal «Estudio Cálido», Deuda Hex Cero y Auditoría Final WCAG 2.1 AA (Oleada 6)  
**Documento Canónico:** [`specs/50-ui-redesign-estudio-calido-polish-audit/spec.md`](../50-ui-redesign-estudio-calido-polish-audit/spec.md) (espejo funcional en `specs/functional/ui_redesign_estudio_calido_polish_audit_spec.md`)  
**Contrato Técnico Asociado:** [`specs/technical/ui_redesign_estudio_calido_polish_audit_contract.md`](../technical/ui_redesign_estudio_calido_polish_audit_contract.md)  
**Rama de Trabajo:** `re-design-polish-audit` (creada desde `new-design`)  
**Versión:** 1.1 · Aprobada por el Product Owner (2026-12-22 · Puerta SDD Fase 2 superada — Diagnóstico en vivo Chromium + Auditoría QA Preventiva `QA-1`–`QA-12`)  
**Fecha:** Diciembre 2026  
**Origen:** Hoja de ruta [`docs/roadmap_rediseno_estudio_calido.md`](../../docs/roadmap_rediseno_estudio_calido.md) (`O6`) y auditoría diagnóstica previa en vivo (`impeccable audit` + `ui-taste` sobre Chromium headless en las 7 superficies · **Enfoque B** aprobado por el Product Owner: auditoría diagnóstica read-only previa → especificación cerrada al 100 %)

**Alineación Constitucional:**
- **Art. I (Supremacía SDD e inadmisibilidad de código simulado):** Ninguna línea de código productivo (`src/`, `public/`) ni de prueba (`tests/`) será creada o modificada hasta que el Product Owner apruebe formalmente esta especificación y su contrato técnico (Puerta SDD Fase 2). No se introducen *mocks*, stubs ni atajos en rutas reales.
- **Art. II (Precaución y prioridad sanitaria absoluta):** Las alertas de rotura de cadena de frío, cuarentenas sanitarias y brechas SLA críticas conservan máxima prominencia visual en el carmesí contenido de alto contraste de «Estudio Cálido» (`--color-error-text: #8c2d27` sobre `--color-error-bg: #fceceb`, borde `--color-error-border: #c95b54`, contraste `>= 4,5:1` texto / `>= 3:1` borde), incluido el fallback crítico de error de carga en `public/index.html`.
- **Art. III (Inviolabilidad de datos, baja lógica y auditabilidad):** Cero cambios en el modelo de datos, cero borrados físicos y preservación íntegra de toda la trazabilidad histórica y de custodia.
- **Art. IV (Minimalismo tecnológico y cero bloatware):** **Cero dependencias externas, cero librerías de iconos por CDN, cero paso de compilación (*bundler*) y cero migraciones DDL** (se mantienen intactas las **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones**). Todo se ejecuta en CSS nativo (`design-tokens.css` y `styles.css`), Vue 3 Options API ESM (*continuidad `K1` con M01–M49 sin enmendar `constitution.md` en esta rama*, Art. VII), el catálogo existente `VgIcon.js` (**66 iconos congelados, `0` iconos nuevos**) y salto de caché PWA de `vendguard-app-shell-v49` a `vendguard-app-shell-v50`.
- **Art. V (Integridad inviolable de las reglas de negocio):** Se preservan intactas las 6 reglas operativas (cierre justificado, detección preventiva de duplicados, asignación única, privacidad estricta y arqueo ciego sin importes Art. V.4, seguridad de adjuntos `5 MB` y formatos permitidos Art. V.5, y ventana de reapertura de `48 h` Art. V.6).
- **Art. VI (Delimitación sagrada del alcance — Anti-Feature Creep):** Esta Oleada 6 (`M50`) se circunscribe estrictamente al cierre técnico de deuda cromática, emojis globales en UI compartida, higiene CSS/cáscara, accesibilidad transversal WCAG 2.1 AA y auditoría final pre-merge `new-design → main`. **No** añade funcionalidades de Fase 2/3, **no** incluye Modo Oscuro, **no** rediseña estructuralmente M44–M49, **no** altera las 3 hojas de impresión A4 dedicadas (`qr-print.css`, `metrics-print.css`, `service-sheet.css`) y **no** modifica backend PHP (`src/`).
- **Art. VII (Cláusula de enmienda constitucional):** Esta especificación respeta íntegramente todos los artículos vigentes de `constitution.md`.

---

## 1. Contexto y Objetivo

### 1.1. Diagnóstico Real del Repositorio y Línea Base Chromium

Tras integrar en `new-design` las oleadas **M44–M49** (PR #37 cerrado), se ejecutó una auditoría diagnóstica combinada (análisis estático del repositorio + inspección en vivo con **Chromium headless** en `1440 × 900 px` y `360 × 800 px`, navegación por `Tab`, `prefers-reduced-motion: reduce` y `@media print`) sobre las **7 superficies** de VendGuard (`Login`, `Portal de Sede`, `Coordinación + subpestañas`, `Técnico`, `Reponedor`, `QR Público` y `Tracking Público`):

| # | Dimensión | Puntuación Base | Hallazgo Principal Verificado |
| :--- | :--- | :---: | :--- |
| 1 | **Accessibility** | **2 / 4** | Borde `.form-control`/`.form-select` en `--color-hairline` (`~1,25:1 < 3:1` WCAG 1.4.11); 4 filtros sin `aria-label`; doble `<main>` anidado en vistas públicas; salto `h2 → h4` en Sede; ausencia de `<h1>` en 5 superficies; `0` reglas `:focus-visible` globales en `design-tokens.css` |
| 2 | **Performance** | **4 / 4** | `0` errores JS/consola, `0` desbordamiento horizontal en las 7 superficies y ambos viewports, cero dependencias externas; solo resta poda de CSS muerto |
| 3 | **Theming** | **2 / 4** | `124` literales hex fuera de `:root` en `design-tokens.css` (`~240` usos vivos en JS); `#2560ff` heredado de Docker en `OperationalZoneManagementTab.js`; rojos Tailwind en fallback de error de `public/index.html` |
| 4 | **Responsive Design** | **3 / 4** | `overflowPx: 0` en todas las superficies; en `360 × 800 px`, `#site-code-input` y `#access-code-input` miden `278 × 36 px` con `15 px` y `select[data-testid="profile-view-select"]` usa `12–14 px` (`< 16 px` auto-zoom iOS) |
| 5 | **Implementation Integrity** | **3 / 4** | Emojis vivos en código compartido fuera de las 5 guardas por rol (`ConnectionStateBanner.js` y `OfflineStorage.js`); 4 botones de perfil en `app.js` con geometría en línea; flash toast sin `role="status"` ni `.vg-btn-close`; `body` mantiene fondo crema `rgb(248, 247, 245)` en `@media print` |
| **Total** | | **14 / 20** | **Good** *(Objetivo tras M50: **19–20 / 20 · Excellent**)* |

**Inventario estático exacto verificado en `new-design`:**

| Área | Evidencia Verificada en Código |
| :--- | :--- |
| **Deuda hex en JS** | `1` literal restante (`DesignTokenDebtRatchetTest.mjs`, `CEILING = 1`): `DEFAULT_ZONE_COLOR = '#2560ff'` en `public/assets/js/components/OperationalZoneManagementTab.js` (L61). |
| **Deuda hex en CSS** | `0` hex en `public/assets/css/styles.css`. **`124` literales hex fuera de `:root`** en `public/assets/css/design-tokens.css` (principalmente §8–§12, L929–L1381: `.bg-light`, `.bg-white`, `.bg-secondary`, `.bg-success*`, `.bg-danger*`, `.bg-warning*`, `.bg-info*`, `.bg-dark`, `.border-*-subtle`, `.alert-*`, `.form-control.is-invalid`, `.invalid-feedback`, `.modal-header.bg-danger`, `.modal-footer`, `.table-hover`, `.table-light`), con `~240` usos activos en plantillas JS. |
| **Deuda hex en HTML** | Fallback de error de arranque en `public/index.html` (L39–L41): `#fff5f5`, `#feb2b2`, `#9b2c2c`, `#fee2e2`. |
| **CSS muerto candidato** | Hasta `48` clases en `design-tokens.css` (p. ej., utilidades Bootstrap sin uso y `.qr-*` heredadas pre-M49) y `13` custom properties no consumidas en CSS/prod, más `6` clases en `styles.css` (`vg-technician-tabs`, `vg-bottom-sheet-backdrop`, `vg-bottom-sheet__header`, `vg-taxonomy-chip--warning`, `vg-kpi-card--active`, `vg-restock-stop-card--recall`). *Protección expresa:* las variantes dinámicas `vg-public-timeline__node--complete/current/rejected` y los símbolos asertados por tests **no** son CSS muerto (ver `C3` y `QA-4`). |
| **Emojis compartidos** | `ConnectionStateBanner.js` L151 (`⚠️`, `✅`) y `OfflineStorage.js` L267–L270 (`⚠️`, `🔒`). Cuatro archivos ejecutables sin cobertura en las 5 guardas por rol: `app.js`, `ConnectionStateBanner.js`, `IncidentBadge.js` y `BatchRecallExecutionModal.js`. |
| **Controles sin nombre accesible** | `CoordinatorDashboardView.js`: 3 `<select>` de filtro en Triaje (L2952 `select-status-filter`, L2967 selector de urgencia, L2979 `select-dispatch-level-filter`). `CoordinatorFleetTab.js`: buscador `<input type="text" class="vg-input">` (L248). |
| **Landmarks y encabezados** | Doble `<main>` anidado en `QrReportView` y `PublicRefundTrackingView` (`app.js` L402 + `<main class="vg-public-main">`). Salto `h2 → h4` en Portal de Sede (`LocationPortalView.js` L567 + `MachineCard.js` L275). Ausencia de `<h1>` en Login, Portal de Sede, Técnico, QR y Tracking (`PublicRefundTrackingView` solo usa `<h1>` en error). |
| **Foco y movimiento** | `0` reglas `:focus-visible` globales en `design-tokens.css`. `@media (prefers-reduced-motion: reduce)` fragmentado en 5 bloques que omiten Login, Portal de Sede, modales generales y `.spinner-border`. |
| **Cáscara global `app.js`** | L324–L363: 4 botones de selector de perfil con estilos inline de geometría (`height`, `font-size`, `padding`, `border-radius`, `display`, `gap`). L388–L398: flash toast sin `role="status"`/`role="alert"` y botón de cierre inline en lugar de `.vg-btn-close`. |

### 1.2. El Objetivo (Qué)

Cerrar integralmente la transformación visual **«Estudio Cálido»** de VendGuard eliminando la deuda cromática residual en CSS/JS/HTML, erradicando los emojis compartidos con una guarda global, resolviendo los defectos WCAG 2.1 AA y de ergonomía móvil detectados en Chromium, podando únicamente el CSS muerto verificado y certificando transversalmente las 7 superficies antes del Pull Request final **`new-design` → `main`**.

---

### 1.3. Resumen de Decisiones de Diseño (`D1`–`D6`)

| Clave | Decisión Aprobada | Regla Operativa Concreta |
| :--- | :--- | :--- |
| **`D1`** | **Deuda Cromática Cero en CSS, JS y HTML** | Re-mapear en `design-tokens.css` las clases utilitarias/Bootstrap activas (`.bg-*`, `.alert-*`, `.border-*-subtle`, `.is-invalid`, `.invalid-feedback`, `.modal-header.bg-*`, `.modal-footer`, `.table-hover`, `.table-light`) a tokens `var(--color-*)` de «Estudio Cálido» (declarando `--color-text-inverse: #ffffff` en `:root` y retirando fallbacks hex redundantes fuera de `:root`), evitando reescribir `~240` llamadas en JS. Cambiar `DEFAULT_ZONE_COLOR` en `OperationalZoneManagementTab.js` de `#2560ff` a `#3e5673`. Migrar el fallback de error de `public/index.html` a tokens carmesí de «Estudio Cálido» (`#fceceb`, `#c95b54`, `#8c2d27`, `#f2efe9`). Ampliar `DesignTokenDebtRatchetTest.mjs` para auditar JS (`<= 1`, solo `DEFAULT_ZONE_COLOR = '#3e5673'`), CSS (`0` hex fuera de `:root` en `design-tokens.css` y `styles.css`) y ausencia de rojos Tailwind en `public/index.html`. |
| **`D2`** | **Accesibilidad Transversal WCAG 2.1 AA** | (1) Subir borde de `.form-control` y `.form-select` a `var(--color-ink-muted)` (`>= 3:1` WCAG 1.4.11) y añadir Grupo 9 en `WcagContrastTest.mjs`. (2) Añadir `aria-label` descriptivos en los 3 `<select>` de filtro de `CoordinatorDashboardView.js`, el buscador de `CoordinatorFleetTab.js` y cualquier filtro equivalente sin etiqueta detectado al recorrer las subpestañas. (3) Eliminar el doble `<main>` cambiando el contenedor de `app.js` L402 a `<div>` cuando `currentView === 'qr' \|\| currentView === 'tracking'`, manteniendo `<main class="vg-public-main">` dentro de las vistas públicas (`QA-3`). (4) Garantizar un `<h1>` semántico por superficie sin alterar su estética visual (Login, Portal de Sede, Técnico, QR y Tracking) y corregir el salto `h2 → h4` en Portal de Sede (`MachineCard.js` pasa a `<h3>` preservando tamaño y peso). (5) Incorporar regla `:focus-visible` global en `design-tokens.css` (`outline: 2px solid var(--color-primary); outline-offset: 2px;`). (6) Consolidar `@media (prefers-reduced-motion: reduce)` cubriendo `.spinner-border`, modales, drawers, skeletons y transiciones globales sin suprimir el feedback de estado (`C4`). |
| **`D3`** | **Ergonomía Táctil Móvil (`360 × 800 px`)** | En `@media (max-width: 767px)`, garantizar `font-size: 16px` y `min-height: 44px` en `#site-code-input`, `#access-code-input` y `select[data-testid="profile-view-select"]` para cumplir ergonomía táctil y evitar auto-zoom en iOS, preservando la geometría de escritorio. |
| **`D4`** | **Cero Emojis Globales en la Capa UI** | Migrar `ConnectionStateBanner.js` L151 (`⚠️`/`✅`) a `<VgIcon name="alert-triangle" />` y `<VgIcon name="check-circle" />` (`aria-hidden="true"`, preservando regiones vivas y `pointer-events: none` en `idle`). Retirar `⚠️`/`🔒` de los avisos de `OfflineStorage.js` L267–L270 manteniendo intacta la redacción operativa. Crear `tests/unit/GlobalUiZeroEmojiGuardTest.mjs` cubriendo `app.js`, todas las vistas, todos los componentes y `OfflineStorage.js` (conservando el `©` legal y dejando fuera las tablas `.icon`/`MACHINE_TYPE_ICONS` legadas no consumidas en `PreventiveLabels.js` e `IncidentStatusPermissions.js`). |
| **`D5`** | **Poda de CSS Muerto, Limpieza de `app.js` y `@media print`** | Retirar únicamente las clases y custom properties confirmadas como muertas tras verificación contra plantillas dinámicas (`:class`), comentarios y suites de prueba (`C3`, `QA-4`). En `app.js`, reemplazar los 4 estilos inline de los botones de perfil por la clase `.vg-profile-tab-btn` en `styles.css` (sin prefijo `.btn*`, `QA-5`) y dotar al flash toast de `role="status"` / `role="alert"` y `.vg-btn-close`. En `styles.css`, añadir `body { background: var(--color-surface-card) !important; }` bajo `@media print` sin tocar `qr-print.css`, `metrics-print.css` ni `service-sheet.css`. |
| **`D6`** | **PWA `v50`, Certificación Chromium Transversal y Cierre** | Actualizar `public/sw.js` de `vendguard-app-shell-v49` a `vendguard-app-shell-v50` junto con las 10 suites que fijan la cadena (`QA-1`). Sincronizar `specs/technical/auditoria_arquitectura_triage.md` §6 (`QA-8`), `docs/design.md` (cierre Oleada 6) y `docs/roadmap_rediseno_estudio_calido.md`. Incorporar `tests/integration/EstudioCalidoFinalAuditBrowserTest.php` + runner para certificar las 7 superficies en `1440 × 900` y `360 × 800`, foco por teclado, `prefers-reduced-motion` y `@media print` (puntuación objetivo `19–20/20`). Cerrar con `php tests/run_all.php` y `DocMetricsGuard` al `100 %`. |

---

### 1.4. Casos Límite Contemplados (`C1`–`C6`)

| Clave | Escenario Límite | Comportamiento Exigido |
| :--- | :--- | :--- |
| **`C1`** | **`<input type="color">` en `OperationalZoneManagementTab.js` y datos históricos en BD** | El selector nativo `<input type="color">` requiere `#RRGGBB` literal (no acepta `var(--...)`) y las zonas existentes en BD pueden almacenar cualquier `color_hex` de usuario (incluido `#2560ff` en datos históricos/fixtures). Solo se actualiza `DEFAULT_ZONE_COLOR` a `'#3e5673'`; las zonas guardadas siguen pintando su color de dato. |
| **`C2`** | **Vistas públicas dentro de `app.js` frente a arneses aislados** | En producción, `app.js` envuelve la vista activa en `<main>`. En vistas públicas (`qr` / `tracking`), `app.js` L402 renderiza `<div>` y las vistas mantienen su propio `<main class="vg-public-main">` (`QA-3`), logrando exactamente `1` `<main>` en cualquier modo de montaje. |
| **`C3`** | **Poda de CSS muerto frente a clases dinámicas y pruebas** | Queda prohibido podar: `.qr-card`, `.qr-card-center`, `.qr-spinner` (consumidas por `QrLabelModal.js` / `QrBatchPrintView.js`); las variantes BEM dinámicas `vg-public-timeline__node--complete`, `--current`, `--rejected` (vinculadas por expresión `:class` en `PublicRefundTrackingView.js`); las 6 clases de `styles.css` referenciadas por tests (`chat-window-wrapper`, `chat-window-toggle`, `vg-sidebar-item--active`, `vg-bottom-sheet`, `vg-bottom-sheet__body`, `vg-bottom-sheet__footer`); y cualquier clase/variable asertada por `DesignTokensTest.php`. |
| **`C4`** | **`prefers-reduced-motion: reduce` sin pérdida de feedback** | Las animaciones continuas/decorativas (`.spinner-border`, skeletons, pulso QR) y las transiciones de movimiento (modales, drawers, shell) se neutralizan bajo `prefers-reduced-motion: reduce`. Los estados de carga y error permanecen completamente visibles y comprensibles por texto, borde y contraste. |
| **`C5`** | **`ConnectionStateBanner.js` en las 5 vistas (incluidas públicas)** | Al sustituir `⚠️`/`✅` por `<VgIcon name="alert-triangle" />` y `<VgIcon name="check-circle" />` (`aria-hidden="true"`), el banner mantiene intacta su raíz viva (`role="status"` / `role="alert"`), `pointer-events: none` en `idle`, y objetivos táctiles `>= 44 px` en el botón *Reintentar*. |
| **`C6`** | **Impresión A4 dedicada vs impresión general de página** | La regla `@media print { body { background: var(--color-surface-card) !important; } }` en `styles.css` corrige el fondo crema general observado en Chromium sin alterar márgenes, saltos de página ni reglas propias de `qr-print.css`, `metrics-print.css` o `service-sheet.css`. |

---

### 1.5. Auditoría QA Preventiva (`QA-1`–`QA-12`)

Verificada directamente contra el código y las suites vigentes en `new-design`:

| Clave | Evidencia Verificada en el Repositorio | Resolución Obligatoria en M50 |
| :--- | :--- | :--- |
| **`QA-1`** | `public/sw.js` (L25) y **10** suites de test fijan literalmente `'vendguard-app-shell-v49'`: `tests/frontend/batch_recall_modals.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `restocker_route_view.test.mjs`, `restocking_bi_tab.test.mjs`, `site_service_history_tab.test.mjs`, `unit_economics_bi_tab.test.mjs`, `tests/unit/eva_dts_offline_queue.test.mjs`, `N8nChatScopeTest.mjs`, `OfflinePwaAssetsAndUiGuardTest.mjs` y `usage_wear_offline_queue.test.mjs`. | Al subir `public/sw.js` a `'vendguard-app-shell-v50'`, actualizar las 10 suites en la misma tarea PWA. |
| **`QA-2`** | `tests/unit/OperationalZoneManagementTabTest.mjs` (L324) aserta `DEFAULT_ZONE_COLOR === '#2560ff'`. Los fixtures de datos de usuario (L80, L170, L402, L432) usan `#2560ff` como color de una zona de ejemplo. | Actualizar L324 a `'#3e5673'` y ajustar únicamente las aserciones ligadas al valor por defecto de alta (L402/L432 si dependen de `DEFAULT_ZONE_COLOR`). Los fixtures de zonas persistidas se mantienen como datos `#RRGGBB` válidos. |
| **`QA-3`** | `PublicViewsEstudioCalidoLayoutBrowserRunner.mjs`, `PublicRefundTrackingViewTest.mjs` y `QrReportViewTest.mjs` referencian `<main class="vg-public-main">` dentro de las vistas públicas. | Resolver el doble `<main>` en `app.js` L402 (`<component :is="isPublicView ? 'div' : 'main'">` o `div` / `main` condicional), dejando intacto `<main class="vg-public-main">` en ambas vistas públicas. |
| **`QA-4`** | `tests/unit/DesignTokensTest.php` aserta la presencia de `--color-*`, `--radius-*`, `--color-chart-*`, `.vg-public-*`, `.qr-card` y `.qr-spinner`. | Ningún token ni selector verificado por `DesignTokensTest.php` puede eliminarse durante la poda de CSS muerto. |
| **`QA-5`** | `tests/unit/LegacyButtonPaletteRetirementTest.mjs` veta cualquier selector CSS o clase que coincida con `/\.(qr-)?btn(?:-[A-Za-z0-9_-]+)?/`. | La clase de los botones de perfil en `app.js` se llamará `.vg-profile-tab-btn` (sin prefijo `.btn*` ni `.qr-btn*`). |
| **`QA-6`** | `tests/unit/MobileShellLayoutGuardTest.mjs` verifica `.vg-profile-tabs`, `.vg-profile-bar__inner`, `.vg-profile-guide` y `select[data-testid="profile-view-select"]` en `app.js` y `styles.css`. | Preservar intactos esos selectores y atributos al retirar estilos inline y elevar el selector móvil a `16px` / `44px`. |
| **`QA-7`** | `tests/unit/CoordinatorLoginShellGuardTest.mjs` y `CoordinatorTriageLayoutGuardTest.mjs` vigilan la estructura y `data-testid` de `CoordinatorDashboardView.js`. | Añadir únicamente atributos `aria-label` a los 3 selects de filtro (L2952, L2967, L2979) sin cambiar `data-testid`, orden ni jerarquía DOM. |
| **`QA-8`** | `tests/unit/DesignTokenDebtRatchetTest.mjs` (L162–L166) exige coincidencia exacta entre `CEILING` y la cifra congelada en `specs/technical/auditoria_arquitectura_triage.md` §6. | Mantener sincronía exacta (`CEILING = 1` en JS, documentando explícitamente que el único literal permitido es la constante de dato `DEFAULT_ZONE_COLOR = '#3e5673'`, y añadiendo aserciones para `0` hex fuera de `:root` en CSS y fallback limpio en `index.html`). |
| **`QA-9`** | `tests/unit/ConnectionStateBannerTest.mjs` y las suites `OfflineStorage*Test.mjs` tienen `0` aserciones sobre emojis literales; `VgIcon.js` ya incluye `alert-triangle` y `check-circle`. | Sustituir `stateIcon` en `ConnectionStateBanner.js` por `stateIconName` + `<VgIcon>` sin añadir iconos nuevos ni tocar `VgIconTest.mjs`. |
| **`QA-10`** | `tests/unit/WcagContrastTest.mjs` actualmente cubre grupos 1–8 pero no evalúa el borde de `.form-control`/`.form-select` ni `:focus-visible`. | Añadir Grupo 9 validando borde de `.form-control`/`.form-select` `>= 3,0:1` contra `--color-surface-card` y `--color-canvas`, y presencia de `:focus-visible` global en `design-tokens.css`. |
| **`QA-11`** | `tests/Support/DocMetricsGuard.php` valida cifras de suites y aserciones en la documentación oficial. | Sincronizar únicamente tras la ejecución final completa de `php tests/run_all.php` en el cierre de M50. |
| **`QA-12`** | Los arneses `site_portal`, `technician_mobile` y `restocker_mobile` importan `'/assets/js/App.js'` con mayúscula inicial (funciona en Windows, sensible a mayúsculas en Linux/CI). | El nuevo `EstudioCalidoFinalAuditBrowserRunner.mjs` y los 3 arneses afectados usarán `'/assets/js/app.js'` en minúscula exacta para portabilidad Linux/CI. |

---

## 2. Usuarios, Roles e Impacto por Superficie

| Superficie / Rol | Impacto en Oleada 6 (Módulo 50) | Preservación Funcional |
| :--- | :--- | :--- |
| **Cáscara Global y Acceso (`app.js`, `index.html`, `ConnectionStateBanner.js`, `OfflineStorage.js`)** | Fallback de error en carmesí Estudio Cálido, 4 botones de perfil sin estilos inline, flash toast accesible con `.vg-btn-close`, único `<main>`, emojis retirados de banner de red y avisos offline, inputs Login `16px`/`44px` en `360px`. | Flujos de login, logout, guardia offline y selector de perfil demo intactos. |
| **Coordinación y Subpestañas (`CoordinatorDashboardView.js`, `CoordinatorFleetTab.js`, `OperationalZoneManagementTab.js`)** | `aria-label` en filtros sin etiqueta, `DEFAULT_ZONE_COLOR` alineado a `#3e5673`, clases `.form-control`/`.form-select`/`.alert-*`/`.bg-*` re-mapeadas a tokens «Estudio Cálido» por herencia CSS. | Lógica de triaje, filtros KPI 1:1, `Chart.js`, zonas operativas y guardas M44/M45 intactas. |
| **Portal de Sede B2B (`LocationPortalView.js`, `MachineCard.js`)** | Encabezado principal semántico `<h1>` y fin del salto `h2 → h4` (`MachineCard` → `<h3>`), sin cambio visual; `:focus-visible` y `prefers-reduced-motion` heredados. | Privacidad Art. V.4, 4 pestañas, certificados y modales A4 intactos. |
| **Técnico de Ruta Móvil (`TechnicianRouteView.js`)** | Encabezado principal semántico `<h1>` sin cambio visual; herencia limpia de tokens, `:focus-visible` y `prefers-reduced-motion`. | `OfflineStorage`, `OfflineSyncManager`, hojas móviles `92dvh` y objetivos táctiles `>= 44 px` intactos. |
| **Reponedor Móvil (`RestockerRouteView.js`)** | Verificación transversal en Chromium (`1440×900` y `360×800`), herencia de `:focus-visible`, `prefers-reduced-motion` y cero emojis globales. | Arqueo ciego sin importes (Art. V.4), DEX, L1 y `CoordinatorButtonVariantsGuardTest` intactos. |
| **Vistas Públicas (`QrReportView.js`, `PublicRefundTrackingView.js`)** | Eliminación del doble `<main>`, `<h1>` semántico por superficie activa sin alterar jerarquía visual, `0` emojis y verificación transversal. | Art. II, Art. V.2/V.4/V.5/V.6, PIN, rectificación y timeline intactos. |
| **Impresión A4 (`styles.css` `@media print`)** | `body` en fondo blanco técnico al imprimir; las 3 hojas A4 dedicadas (`qr-print.css`, `metrics-print.css`, `service-sheet.css`) permanecen sin cambios. | Salidas PDF/papel A4 intactas. |

---

## 3. Requisitos Funcionales y No Funcionales (EARS)

### RF-01 · Deuda Cromática Cero en CSS, JS y HTML
- **EARS-01.1:** **CUANDO** se renderice cualquier clase utilitaria/Bootstrap heredada activa en `design-tokens.css` (`.bg-*`, `.alert-*`, `.border-*-subtle`, `.is-invalid`, `.invalid-feedback`, `.modal-header.bg-*`, `.modal-footer`, `.table-hover`, `.table-light`), el sistema **DEBERÁ** resolver el `100 %` de sus colores mediante tokens `var(--color-*)` de «Estudio Cálido», sin ningún literal hex fuera de `:root`.
- **EARS-01.2:** **CUANDO** un coordinador abra el formulario de alta de una nueva zona operativa en `OperationalZoneManagementTab.js`, el sistema **DEBERÁ** precargar `DEFAULT_ZONE_COLOR = '#3e5673'` (azul pizarra «Estudio Cálido») en lugar de `'#2560ff'`, permitiendo al usuario elegir cualquier otro color `#RRGGBB`.
- **EARS-01.3:** **CUANDO** ocurra un error crítico de carga de scripts antes del montaje de Vue (`public/index.html`), el sistema **DEBERÁ** mostrar el aviso usando la paleta carmesí «Estudio Cálido» (`#fceceb`, `#c95b54`, `#8c2d27`, `#f2efe9`) en lugar de rojos Tailwind heredados.
- **EARS-01.4:** **CUANDO** se ejecute `DesignTokenDebtRatchetTest.mjs`, el sistema **DEBERÁ** fallar si: (a) el conteo hex en `public/assets/js/` supera `1` o ese único literal no corresponde a `DEFAULT_ZONE_COLOR = '#3e5673'`; (b) existe cualquier literal hex fuera de `:root` en `design-tokens.css` o `styles.css`; o (c) reaparecen los rojos Tailwind (`#fff5f5`, `#feb2b2`, `#9b2c2c`, `#fee2e2`) en `public/index.html`.

### RF-02 · Accesibilidad Transversal WCAG 2.1 AA
- **EARS-02.1:** **CUANDO** se muestre cualquier control `.form-control` o `.form-select` habilitado, el sistema **DEBERÁ** presentar un borde con contraste `>= 3,0:1` (`var(--color-ink-muted)`) frente al fondo del contenedor, certificado por `WcagContrastTest.mjs`.
- **EARS-02.2:** **CUANDO** un lector de pantalla recorra los filtros de `CoordinatorDashboardView.js` (estado, urgencia, nivel de despacho) o el buscador de `CoordinatorFleetTab.js`, el sistema **DEBERÁ** exponer un nombre accesible claro mediante `aria-label`.
- **EARS-02.3:** **CUANDO** se cargue cualquier vista de la aplicación dentro de `app.js` (incluidas QR y Tracking), el DOM **DEBERÁ** contener exactamente `1` landmark `<main>` (sin anidamiento).
- **EARS-02.4:** **CUANDO** se muestre cada una de las 7 superficies principales (Login, Portal de Sede, Coordinación, Técnico, Reponedor, QR Público y Tracking Público), el DOM **DEBERÁ** exponer un `<h1>` semántico visible y no presentar saltos de nivel de encabezado (p. ej., `h2 → h4` en Portal de Sede).
- **EARS-02.5:** **CUANDO** un usuario navegue mediante teclado (`Tab`), todo elemento interactivo enfocado **DEBERÁ** mostrar un indicador de foco visible mediante la regla global `:focus-visible` en `design-tokens.css` (`outline: 2px solid var(--color-primary); outline-offset: 2px;`).
- **EARS-02.6:** **MIENTRAS** el sistema operativo indique `prefers-reduced-motion: reduce`, el CSS consolidado **DEBERÁ** neutralizar las animaciones y transiciones decorativas (`.spinner-border`, skeletons, drawers, modales y shell) sin ocultar indicadores funcionales de estado.

### RF-03 · Ergonomía Móvil en Login y Selector de Perfil (`360 × 800 px`)
- **EARS-03.1:** **CUANDO** el ancho de pantalla sea `<= 767 px`, los campos `#site-code-input` y `#access-code-input` del acceso de Sede **DEBERÁN** renderizarse con `font-size: 16px` y `min-height: 44px`.
- **EARS-03.2:** **CUANDO** el ancho de pantalla sea `<= 767 px`, el selector `select[data-testid="profile-view-select"]` de `app.js` **DEBERÁ** renderizarse con `font-size: 16px` y `min-height: 44px`.

### RF-04 · Cero Emojis UI Globales y Limpieza de Cáscara / CSS Muerto
- **EARS-04.1:** **CUANDO** `ConnectionStateBanner.js` muestre estado `disconnected` o `reconnected`, **DEBERÁ** renderizar `<VgIcon name="alert-triangle" />` o `<VgIcon name="check-circle" />` (`aria-hidden="true"`) en lugar de `⚠️` o `✅`, conservando intactas las regiones vivas y el evento `vendguard:network-status`.
- **EARS-04.2:** **CUANDO** `OfflineStorage.js` genere avisos de antigüedad o caducidad de la copia de ruta, **DEBERÁ** devolver texto claro sin los emojis `⚠️` ni `🔒`.
- **EARS-04.3:** **CUANDO** se ejecute `GlobalUiZeroEmojiGuardTest.mjs`, el sistema **DEBERÁ** verificar `0` emojis `\p{Extended_Pictographic}` y `0` glifos `[★✕✓✗✘]` (excluyendo únicamente el `©` legal U+00A9) en `app.js`, todas las vistas, todos los componentes y `OfflineStorage.js`.
- **EARS-04.4:** **CUANDO** se renderice `app.js`, los 4 botones del selector de perfil **DEBERÁN** usar la clase CSS `.vg-profile-tab-btn` sin estilos inline de geometría, y el flash toast **DEBERÁ** exponer `role="status"` (o `role="alert"` si `type === 'error'`) junto al botón `.vg-btn-close`.
- **EARS-04.5:** **CUANDO** se pode CSS muerto en `design-tokens.css` y `styles.css`, el sistema **DEBERÁ** eliminar exclusivamente clases y variables no consumidas ni en código productivo (incluidas expresiones `:class` dinámicas y comentarios activos) ni en pruebas (`C3`, `QA-4`).

### RF-05 · Certificación Transversal Final, PWA `v50` y Cierre Documental
- **EARS-05.1:** **CUANDO** un cliente PWA actualice la aplicación, `public/sw.js` **DEBERÁ** publicar `CACHE_NAME = 'vendguard-app-shell-v50'`, con las 10 suites de prueba sincronizadas (`QA-1`).
- **EARS-05.2:** **CUANDO** se imprima cualquier superficie general (`@media print`), `document.body` **DEBERÁ** mostrar fondo blanco (`var(--color-surface-card)` / `#ffffff`), sin modificar `qr-print.css`, `metrics-print.css` ni `service-sheet.css`.
- **EARS-05.3:** **CUANDO** se ejecute `EstudioCalidoFinalAuditBrowserTest.php`, el sistema **DEBERÁ** certificar en Chromium headless las 7 superficies en `1440 × 900` y `360 × 800`: `0` errores JS, `0` desbordamiento horizontal, `0` contrastes de texto `< 4,5:1`, `0` bordes de control activos `< 3,0:1`, `1` `<main>`, `<h1>` presente sin saltos de encabezado, `0` controles sin nombre accesible, `0` emojis visibles (excepto `©`), foco visible por `Tab`, `prefers-reduced-motion` sin animaciones continuas y `body` blanco en `@media print`.
- **EARS-05.4:** **CUANDO** se cierre la oleada, `docs/design.md`, `docs/roadmap_rediseno_estudio_calido.md`, `specs/technical/auditoria_arquitectura_triage.md` §6 y `DocMetricsGuard` **DEBERÁN** reflejar con exactitud los resultados verificados de la batería global `php tests/run_all.php`.

### Requisitos No Funcionales (`RNF-01`–`RNF-05`)
- **RNF-01 (Accesibilidad):** Cumplimiento verificable de WCAG 2.1 AA en contraste de texto (`>= 4,5:1`), componentes UI (`>= 3,0:1`), foco visible, landmarks, encabezados y movimiento reducido.
- **RNF-02 (No regresión):** `100 %` de las suites unitarias, de integración y guardas de M01–M49 en verde; cero cambios de comportamiento de negocio o privacidad Art. V.4.
- **RNF-03 (Minimalismo y cero DDL):** `0` dependencias nuevas, `0` iconos nuevos en `VgIcon.js`, `0` cambios en `src/` o migraciones.
- **RNF-04 (Rendimiento visual):** `overflowPx === 0` en todos los viewports y reducción neta de tamaño de `design-tokens.css` y `styles.css` tras la poda.
- **RNF-05 (Portabilidad CI):** Importaciones con mayúsculas/minúsculas exactas (`/assets/js/app.js`) en el arnés transversal y los 3 arneses heredados afectados (`QA-12`).

---

## 4. Non-Goals (Exclusiones Explícitas)

Quedan **fuera de alcance** de este Módulo 50:
1. **Modo Oscuro** u otro tema alternativo (permanece como evaluación futura separada solo si el Product Owner lo solicita).
2. **Eliminación de tablas `.icon` / `MACHINE_TYPE_ICONS` legadas** en `PreventiveLabels.js` e `IncidentStatusPermissions.js` (`0` usos en producción, pero asertadas por suites históricas de M05/M01–M44).
3. **Modificación de las 3 hojas de impresión A4 dedicadas** (`qr-print.css`, `metrics-print.css`, `service-sheet.css`).
4. **Aumento a `44 px` de botones secundarios `vg-btn-sm`** en la consola desktop-first de Coordinación cuando se abre en `360 px` (preserva la densidad y guardas de M44).
5. **Rediseño estructural o visual** de pantallas ya cerradas en M44–M49 (esta oleada solo aplica correcciones técnicas, de accesibilidad, consistencia y poda).
6. **Cambios en backend PHP (`src/`), API REST, base de datos o DDL** (incluye no migrar valores `color_hex` ya guardados por usuarios en `operational_zones`).
7. **Creación o merge del PR final `new-design → main`** (permanece como decisión manual del Product Owner una vez aprobada y fusionada `re-design-polish-audit → new-design`).

---

## 5. Criterios de Aceptación y Puerta SDD Fase 2

| ID | Criterio de Aceptación Verificable | Evidencia Requerida |
| :--- | :--- | :--- |
| **CA-01** | `0` hex fuera de `:root` en `design-tokens.css` y `styles.css`; `<= 1` hex en JS (solo `DEFAULT_ZONE_COLOR = '#3e5673'`); fallback `index.html` en carmesí Estudio Cálido | `DesignTokenDebtRatchetTest.mjs` + `DesignTokensTest.php` |
| **CA-02** | Bordes `.form-control`/`.form-select` `>= 3,0:1` y `:focus-visible` global activo | `WcagContrastTest.mjs` (Grupo 9) + Chromium |
| **CA-03** | `0` controles sin `aria-label` en las 7 superficies, `1` `<main>` por vista, `<h1>` presente sin saltos de encabezado | `EstudioCalidoFinalAuditBrowserTest.php` |
| **CA-04** | `#site-code-input`, `#access-code-input` y `select[data-testid="profile-view-select"]` con `font-size: 16px` y `min-height: 44px` en `360 × 800 px` | `EstudioCalidoFinalAuditBrowserTest.php` |
| **CA-05** | `0` emojis UI ejecutables en `app.js`, vistas, componentes y `OfflineStorage.js` (excepto `©` legal) | `GlobalUiZeroEmojiGuardTest.mjs` |
| **CA-06** | `4` botones de perfil en `app.js` sin estilos inline; flash toast accesible; CSS muerto podado sin romper pruebas ni clases dinámicas | `LegacyButtonPaletteRetirementTest.mjs`, `MobileShellLayoutGuardTest.mjs`, `FrontendTemplateCompileTest.mjs` |
| **CA-07** | `public/sw.js` en `vendguard-app-shell-v50` y las 10 suites actualizadas; `body` blanco en `@media print` | `OfflinePwaAssetsAndUiGuardTest.mjs` + Chromium |
| **CA-08** | Batería global y puntuación de auditoría transversal objetivo (`19–20/20`) en verde | `php tests/run_all.php`, `DocMetricsGuard.php` e informe final Chromium |

> **Puerta SDD Fase 2 (Gate Constitucional · Art. I):** Especificación (v1.1) y contrato técnico (v1.1) aprobados expresamente por el Product Owner el 2026-12-22. Planificación habilitada en `plan.md`, `tasks.md` y `odd/tasks/ui-redesign-estudio-calido-polish-audit.md`.
