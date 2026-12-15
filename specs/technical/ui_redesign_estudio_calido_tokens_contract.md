# CONTRATO TÉCNICO: TOKENS «ESTUDIO CÁLIDO», CATÁLOGO SVG Y ARQUITECTURA DE COORDINACIÓN (MÓDULO 44)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)  
**Módulo:** 44 · Rediseño del Sistema Visual «Estudio Cálido» y Arquitectura Operativa de Coordinación (Oleada 1)  
**Especificación Funcional:** [`specs/44-ui-redesign-estudio-calido-coordinator/spec.md`](../44-ui-redesign-estudio-calido-coordinator/spec.md)  
**Versión:** 1.2 · Actualizado con Resoluciones de Ambigüedad (`Q1`–`Q6`) y Auditoría QA (`QA-1`–`QA-4`)  
**Estado:** Contrato Técnico v1.2 aprobado por el Product Owner el 2026-12-15 · Puerta de Aprobación SDD Fase 2 superada  
**Fecha:** Diciembre 2026

---

## 1. Contrato de Tokens CSS (`public/assets/css/design-tokens.css`)

Todos los componentes nuevos y actualizados deben consumir estas variables CSS. Se prohíbe introducir valores hexadecimales literales en las plantillas `.js` (controlado por `DesignTokenDebtRatchetTest.mjs`).

### 1.1. Paleta Base «Estudio Cálido» (Superficies, Tintas, Acciones y Pasteles)

| Token CSS | Valor Anterior (Docker) | Valor Nuevo («Estudio Cálido») | Rol Semántico y Contraste WCAG 2.1 AA |
| :--- | :--- | :--- | :--- |
| `--color-canvas` | `#f9fafb` | `#f8f7f5` | Lienzo principal de la aplicación (blanco cálido suave) |
| `--color-sidebar` | *(nuevo)* | `#f5f1ec` | Fondo de la barra lateral lino/piedra |
| `--color-sidebar-active` | *(nuevo)* | `#ede4dd` | Fondo del ítem activo en la barra lateral |
| `--color-surface-card` | `#ffffff` | `#ffffff` | Superficie de tarjetas, modales y barra superior |
| `--color-surface-1` | `#efefef` | `#f2efe9` | Superficie secundaria neutra (cajas resumen, cabeceras de tabla) |
| `--color-surface-2` | `#e5f2fc` | `#ebf0f6` | Superficie destacada en azul niebla suave |
| `--color-hairline` | `#c8cfda` | `#e8e4de` | Borde hairline principal de tarjetas, tabla y separadores |
| `--color-hairline-soft` | `#a9b4c6` | `#d5cfc7` | Borde de hover y controles secundarios |
| `--color-border-card` | `#c8cfda` | `#e8e4de` | Alias de borde de tarjeta |
| `--color-ink` | `#000000` | `#1f242d` | Tinta carbón para titulares y cifras KPI (`> 14:1` sobre blanco) |
| `--color-slate` | `#2c333f` | `#1f242d` | Tinta principal de cuerpo y etiquetas |
| `--color-ink-slate` | `#2c333f` | `#1f242d` | Alias heredado de tinta principal |
| `--color-ink-secondary` | `#434c5f` | `#525b6b` | Texto secundario (`6,07:1` sobre `#f5f1ec`) |
| `--color-ink-muted` | `#6c7e9d` | `#5e6776` | Metadatos y encabezados de grupo (`5,06:1` sobre `#f5f1ec`) |
| `--color-primary` | `#2560ff` | `#3e5673` | Voltaje interactivo principal: azul pizarra profundo (`7,54:1` con `#ffffff`) |
| `--color-primary-hover` | `#0d4df2` | `#31455e` | Estado hover de acciones primarias (`> 9,5:1` con `#ffffff`) |
| `--color-primary-dark` | `#003db5` | `#28384d` | Borde definido del botón primario |
| `--color-primary-subtle` | `#e5f2fc` | `#ebf0f6` | Anillo de foco suave y tinte sutil interactivo |

### 1.2. Paleta Pastel Empolvada (KPIs, Badges, Gráficas) y Salvaguarda Sanitaria (Art. II)

| Familia / Rol | Fondo Pastel | Borde Suave | Tinta / Texto Accesible | Contraste Texto/Fondo | Uso Principal |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Salvia** (`--color-success*`) | `#eaf1ea` | `#c2d6c4` | `#35523d` | `7,28:1` | Estado `RESOLVED`, OK sanitario, cumplimiento SLA |
| **Azul Niebla** (`--color-info*`) | `#ebf0f6` | `#c6d3e3` | `#364f6b` | `7,22:1` | KPI `Avisos Activos`, estado `IN_PROGRESS` / `ASSIGNED`, info |
| **Lavanda Grisácea** (`--color-pastel-lavender*`) | `#f0edf5` | `#d6cfe6` | `#4e4366` | `7,89:1` | KPI `Sin Asignar`, estado `REGISTERED` |
| **Arena Cálida** (`--color-warning*`) | `#f7efe2` | `#e3cca8` | `#785525` | `5,89:1` | KPI `Pend. Repuesto`, pausa contractual `PENDING_INFO`, espera > 72 h |
| **Rosa Arcilla / Carmesí Frío** (`--color-error*`) | `#fceceb` | `#c95b54` | `#8c2d27` | `6,7:1` | Alerta crítica SLA / cadena de frío (Art. II), urgencia `CRITICAL` |
| **Botón Peligro / Crítico** (`vg-btn-danger`) | `#9e2f29` | `#7d221d` | `#ffffff` | `6,77:1` | Acción destructiva o cancelación supervisada |
| **Urgencia Media** (`--color-urgency-medium*`) | `#ebf0f6` | `#c6d3e3` | `#364f6b` | `7,22:1` | Urgencia `MEDIUM` |
| **Urgencia Alta** (`--color-urgency-high*`) | `#f7efe2` | `#e3cca8` | `#785525` | `5,89:1` | Urgencia `HIGH` |
| **Urgencia Baja** (`--color-urgency-low*`) | `#eaf1ea` | `#c2d6c4` | `#35523d` | `7,28:1` | Urgencia `LOW` |

### 1.3. Radios, Tipografía, Sombras y Geometría de Controles

* **Tipografía:** `--font-display: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;` y `--font-body: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;`. Números tabulares mediante `font-variant-numeric: tabular-nums` en `.vg-kpi-value`, tiempos SLA y códigos de ticket.
* **Radios:**
  * `--radius-card: 12px` (tarjetas KPI, tarjetas de tabla, paneles y modales).
  * `--radius-interactive: 8px` (botones `.vg-btn`, inputs `.vg-input`, selectores `.vg-select`, ítems de barra lateral).
  * `--radius-badge: 6px` (insignias `.vg-badge` y píldoras de estado; en `.vg-badge` se admite transición progresiva desde `--radius-interactive` o `--radius-badge` manteniendo consistencia en `DesignTokensTest.php`).
* **Sombras:**
  * `--shadow-card: 0 1px 2px rgba(31, 36, 45, 0.04);`
  * `--shadow-card-hover: 0 4px 12px rgba(31, 36, 45, 0.06);`
  * `--shadow-modal: 0 16px 36px rgba(31, 36, 45, 0.14);`
* **Escalera `.vg-btn` (preservada por `CoordinatorButtonVariantsGuardTest.mjs`):**
  * Se mantienen intactos `--control-height-sm: 30px`, `--control-height-md: 36px`, `--control-height-lg: 40px`, `--control-padding-*`, `--control-font-*`, `--control-gap-*`, y todas las variantes declaradas en `DECLARED_VARIANTS` (`vg-btn-primary`, `vg-btn-secondary`, `vg-btn-danger`, `vg-btn-neutral`, `vg-btn-info-soft`, `vg-btn-success-soft`, `vg-btn-danger-soft`, `vg-btn-primary-outline`, `vg-btn-warning-soft`, `vg-btn-ghost`, `vg-btn-ghost-danger`, `vg-btn-ghost-success`, `vg-btn-ghost-muted`, `vg-btn-icon`, `vg-btn-tab`, `vg-btn-tab-active`, `vg-chip`, `vg-chip-danger`).
  * **Migración de paletas de badges y tokens ámbar en JS (`QA-1`):**
    * `public/assets/js/utils/IncidentStatusPermissions.js`: `AMBER_TECHNICAL_TOKENS`, `BADGE_URGENCY_PALETTE` y `BADGE_STATUS_PALETTE` abandonan sus literales hexadecimales Docker y consumen `var(--color-*)` de «Estudio Cálido» (`--color-warning-*`, `--color-error-*`, `--color-info-*`, `--color-success-*`, `--color-pastel-lavender-*`, `--color-surface-1`, `--color-hairline*`).
    * `public/assets/js/components/IncidentBadge.js`: los *fallbacks* de valores desconocidos usan `var(--color-surface-1)`, `var(--color-ink-secondary)` y `var(--color-hairline)`.
  * **Botones de icono, sidebar, KPIs y acciones destructivas en fila (`Q5`, `QA-4a`):**
    * Todo `<button>` dentro de `Coordinator*.js` —incluidos los ítems de barra lateral (`.vg-btn.vg-sidebar-item`) y las tarjetas KPI (`.vg-btn.vg-kpi-card`)— **DEBE** llevar la clase base `.vg-btn` y declarar toda su geometría y color en `styles.css` / `design-tokens.css` (cero estilos inline de caja o hex, preservando `CoordinatorButtonVariantsGuardTest.mjs`).
    * Iconos compactos (`.vg-btn.vg-btn-sm.vg-btn-icon`): altura/anchura `30px` (`--control-height-sm`), relleno `0`, sin texto libre que pueda partirse, con `aria-label` y `title` obligatorios. Aplica a **Etiqueta QR** (`btn-print-qr`, `.vg-btn-ghost`) y **Descartar** (`.vg-btn-ghost.vg-btn-ghost-danger`, `aria-label="Descartar incidencia"`, `title="Descartar incidencia (baja lógica)"`).
    * Botón de hilo (`btn-row-comments`): lleva icono SVG + contador (`row-comments-count`), usa `.vg-btn.vg-btn-sm.vg-btn-ghost.vg-row-comments-badge` para respetar `flex-shrink: 0` y `white-space: nowrap`.
    * **Cancelar inactividad** (`btn-row-cancel-inactivity`, solo cuando `inc.is_prolonged_inactivity` > 72 h): conserva etiqueta de texto compacta visible (`.vg-btn.vg-btn-sm.vg-btn-danger`) acompañada de icono SVG.

---

## 2. Arquitectura de Clases de la Cáscara de Coordinación (`public/assets/css/styles.css`)

| Clase CSS | Función | Regla Responsiva / Contrato |
| :--- | :--- | :--- |
| `.vg-coord-shell` | Contenedor flex/grid principal del Coordinador autenticado (`min-height: 100vh`) | Escritorio (`>= 1024px`): sidebar + área principal en columna |
| `.vg-sidebar` | Barra lateral izquierda lino cálido (`#f5f1ec`), borde derecho `1px solid var(--color-hairline)` | `240px` expandida; `.vg-sidebar--collapsed`: `68px` (oculta textos, muestra `title`/`aria-label`); `< 1024px`: cajón fijo `transform: translateX(...)` con `.vg-sidebar--mobile-open` |
| `.vg-sidebar-backdrop` | Fondo atenuado al abrir el cajón en `< 1024px` | Cierra el cajón al pulsar o con tecla `Escape` |
| `.vg-topbar` | Cabecera única (`56px`, `#ffffff`, borde inferior `1px solid var(--color-hairline)`) | Contiene botón menú móvil (`< 1024px` con retorno de foco `QA-4d`), migas de pan, ubicación **única** de buscador (`filterSearch`), *Etiquetas A4* (`btn-batch-print`) y *Actualizar* en `incidents` (`QA-2`), píldora SLA, Centro de Notificaciones y control compacto discreto de perfiles demo (`profile-view-select`, `profile-credentials-toggle`, `Q1`) |
| `.vg-kpi-grid` / `.vg-btn.vg-kpi-card` | Rejilla de 4 columnas iguales (`grid-template-columns: repeat(4, minmax(0, 1fr))`) con `<button type="button" class="vg-btn vg-kpi-card">` (`QA-4a`) | Pasa a 2 columnas en `< 1024px` y 1–2 columnas limpias en `< 640px`; filtro rápido excluyente 1:1 (`totalActive`, `criticalFood`, `unassigned`, `pendingParts`, `Q2`); queda `disabled` neutro en `0` si no está activo, y si cae a `0` estando activo mantiene el filtro con estado vacío + `btn-clear-kpi-empty` (`QA-3`) |
| `.vg-polling-status` | Indicador de sondeo 60 s y degradación inline ante error de red (`Q4`, `QA-4c`) | Muestra `lastUpdated`; ante error en carga inicial, sondeo o `refreshIncidentRow` (cuando `navigator.onLine !== false`), mantiene filas previas si existen y renderiza `polling-error-notice` + `btn-retry-polling`, coordinándose con `<ConnectionStateBanner />` offline |
| `.vg-triage-table-card` | Tarjeta contenedora de tabla (preservada) | Mantiene `overflow: hidden; padding: 0; max-width: 100%` y `@media (min-width: 900px) { padding-right: 88px; }` para la burbuja de chat |
| `.vg-triage-table-scroll` | Contenedor de scroll horizontal (preservado) | `width: 100%; max-width: 100%; overflow-x: auto; overscroll-behavior-x: contain;` |
| `.vg-triage-actions` | Columna de acciones adherida (preservada) | `position: sticky; right: 0; z-index: 1; width: 240px; background-color: inherit;` (ajustable si el ancho compacto permite `<= 240px`, manteniendo el contrato o actualizando explícitamente la guarda solo si varía `width`) |

---

## 3. Catálogo de Iconografía SVG Lineal (`public/assets/js/components/VgIcon.js`)

Reglas del componente:
* `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">`
* Tamaños por prop `size`: `sm` (`15px`), `md` (`18px`), `lg` (`20px`).
* Cero dependencias externas, cero emojis en plantillas de Coordinación.

| Nombre (`name`) | Reemplaza al Emoji | Uso en Coordinación |
| :--- | :--- | :--- |
| `alert-triangle` | `🚨`, `⚠️` | Triaje y Avisos (sidebar), banner SLA, banner espera > 72h, badge crítico |
| `map` | `🗺️` | Mapa Territorial, Zonas Operativas |
| `rotate-ccw` | `💶` (reembolso) | Reintegros |
| `shield-check` | `🛡️` | Mantenimiento Preventivo y Sanitario, Auditoría |
| `layout-grid` | `🍫` | Catálogo y Planogramas |
| `truck` | `🚚`, `🧰` | Órdenes de Carga y Rutas, Stock Furgonetas |
| `wrench` | `🔧`, `🛠️` | Repuestos, Catálogo y Taller, SAT N2 |
| `bar-chart` | `📊`, `📈` | Métricas y BI, Analítica Repuestos |
| `trending-up` | `🔍` | Pareto Causas Raíz |
| `building` | `🏢`, `🎰` | Parque de Sedes y Máquinas, Administración |
| `calendar-off` | `🏖️` | Gestión de Ausencias |
| `bell` | `🔔` | Centro de Notificaciones |
| `book-open` | `📖` | Guía rápida por rol |
| `log-out` | *(existente)* | Cerrar sesión |
| `search` | *(nuevo)* | Buscador de cabecera / filtros |
| `message-square` | `💬` | Botón de hilo de comentarios en fila |
| `eye` | `🔍` | Botón *Ver detalle* en fila |
| `qr-code` | `🏷️` | Botón *Etiqueta QR* en fila y *Etiquetas de Sede A4* |
| `play` | `▶️` | Botón *Reanudar* pausa contractual |
| `slash` / `x-circle` | `🚫` | Cancelar por inactividad / Descartar incidencia |
| `pause-circle` | `⏸️` | Indicador `SLA Pausado` |
| `shopping-bag` | `🛒` | Despacho Nivel 1 · Reponedor |
| `user` | `👤`, `🧑‍🔧` | Técnico asignado / Perfil de usuario |
| `panel-left-close` / `menu` | *(nuevo)* | Colapsar sidebar en escritorio / abrir drawer en móvil |

---

## 4. Mapeo Completo de Navegación y Preservación de `data-testid`

Todas las 14 entradas actuales de `CoordinatorDashboardView.js` quedan consolidadas en **1 ancla fija + 6 grupos operativos** (13 vistas únicas; `Pareto Causas Raíz` deja de duplicarse en `CoordinatorMetricsView.js`):

| Bloque en Sidebar | Etiqueta Visible | `activeTab` | `data-testid` Preservado | Subpestañas / Notas |
| :--- | :--- | :--- | :--- | :--- |
| **Ancla Fija Superior** | `Triaje y Avisos` | `'incidents'` | `tab-incidents` | Siempre visible arriba incluso colapsada; muestra insignia de `slaBreachedIncidents.length` |
| **1. Operaciones** | `Mapa Territorial` | `'mapa-territorial'` | `tab-mapa-territorial` | Carga territorial bajo demanda |
| **1. Operaciones** | `Reintegros` | `'refunds'` | `tab-refunds` | Bandeja de reintegros |
| **2. Preventivo y Calidad** | `Preventivo y Sanitario` | `'preventive'` | `tab-preventive` | Mantiene sus 6 subpestañas (`subtab-preventive-*`) + badge `subtab-preventive-sweep-badge` |
| **3. Producto y Reposición** | `Planogramas` | `'planogram'` | `tab-planogram` | `CoordinatorPlanogramTab` |
| **3. Producto y Reposición** | `Cargas y Rutas` | `'product-loading'` | `tab-product-loading` | Incluye planificador de rutas y auditorías DEX |
| **4. Repuestos y Taller** | `Catálogo y Taller` | `'repuestos'` | `tab-repuestos` | Mantiene sus subpestañas (`subtab-spare-parts-*`, taller + badge, guías, enlace a stock) |
| **4. Repuestos y Taller** | `Stock Furgonetas` | `'stock-furgonetas'` | `tab-stock-furgonetas` | `CoordinatorVanStockTab` |
| **5. Analítica y Control** | `Métricas y BI` | `'metrics'` | `tab-metrics` | Mantiene 7 subpestañas (`kpis`, `breakdown`, `audit`, `csat`, `work-hours`, `restocking-bi`, `unit-economics-bi`); **retira `tab-cause-pareto`** |
| **5. Analítica y Control** | `Analítica Repuestos` | `'analitica-repuestos'` | `tab-analitica-repuestos` | `CoordinatorSparePartsAnalyticsTab` |
| **5. Analítica y Control** | `Pareto Causas Raíz` | `'pareto-causas'` | `tab-pareto-causas` | **Ubicación única canónica** (`CoordinatorRootCauseParetoTab`) |
| **6. Parque y Organización** | `Parque de Máquinas` | `'fleet'` | `tab-fleet` | `CoordinatorFleetTab` |
| **6. Parque y Organización** | `Administración` | `'admin'` | `tab-admin` | Mantiene sus 4 subpestañas (`subtab-locations`, `subtab-zones`, `subtab-machines`, `subtab-users`) |
| **6. Parque y Organización** | `Ausencias` | `'absences'` | `tab-absences` | `CoordinatorAbsencesTab` |

**Contrato de integración desacoplada `app.js` ↔ `CoordinatorDashboardView.js` (`QA-4b`, `QA-4d`):**
* `app.js` oculta `<AppNavbar />` y `.vg-profile-bar` únicamente cuando `currentView === 'coordinator' && isCoordinatorAuthenticated` (reactivo sobre `store.isCoordinator && store.state.user !== null`), pasa las props `:current-view="currentView"` y `:show-credentials-guide="showCredentialsGuide"` a `<CoordinatorDashboardView>`, y escucha `@switch-view="switchView"`, `@toggle-credentials="showCredentialsGuide = !showCredentialsGuide"` y `@logout="handleLogout"`.
* Cuando `currentView === 'coordinator' && !isCoordinatorAuthenticated`, `app.js` mantiene visibles la cabecera de acceso y el conmutador de perfil, mientras el `<footer>` actualiza su texto a `Sistema de Diseño «Estudio Cálido»` (`QA-1`).
* En el cajón móvil (`< 1024px`), al pulsar una entrada de `.vg-sidebar` se cierra el cajón y se enfoca el título principal de la sección; al cerrarlo con `Escape` o el botón de cierre, el foco regresa al botón de apertura en `.vg-topbar` (`QA-4d`).

**Selectores `data-testid` obligatorios preservados y nuevos contratos en *Triaje y Avisos* y cabecera:**
* **Preservados:** `profile-view-select`, `profile-credentials-toggle`, `open-notification-center`, `notification-failure-badge`, `btn-role-guide-coordinator`, `link-role-guide-login-coordinator`, `prolonged-inactivity-banner`, `filter-prolonged-inactivity`, `pause-action-error`, `select-status-filter`, `select-dispatch-level-filter`, `toggle-paused-filter`, `btn-batch-print`, `row-sla-paused-badge`, `row-prolonged-inactivity-badge`, `row-sla-tier`, `row-dispatch-level`, `row-van-stock-readiness`, `btn-row-comments`, `row-comments-count`, `btn-view-detail`, `btn-print-qr`, `btn-row-resume-pause`, `btn-row-cancel-inactivity`.
* **Nuevos contratos M44:** `kpi-filter-active`, `kpi-filter-critical-food`, `kpi-filter-unassigned`, `kpi-filter-pending-parts` (`Q2`), `btn-clear-kpi-empty` (`QA-3`), `polling-error-notice`, `btn-retry-polling` (`Q4`), `btn-row-discard` (icono SVG de *Descartar*, `Q5`).

---

## 5. Matriz de Impacto en Documentación, PWA y Pruebas de Guardia

| Artefacto / Prueba | Acción Requerida en Fases 3–4 | Motivo Técnico Exacto |
| :--- | :--- | :--- |
| `docs/design.md` | **Actualizar** | Reemplazar el sistema Docker (`#2560ff`, `4px/8px`) por el sistema «Estudio Cálido» manteniendo la documentación de la escalera `.vg-btn` |
| `AGENTS.md` (§4) y `public/assets/js/app.js` (footer) | **Actualizar (`QA-1`)** | Alinear las referencias a la paleta Docker (`#2560ff`, `4px/8px`) con «Estudio Cálido» |
| `public/index.html` & `public/manifest.webmanifest` | **Actualizar** | Actualizar `theme-color` (`#3e5673`), `background_color` (`#f8f7f5`) y el favicon SVG inline de `#2560ff` a `#3e5673` |
| `public/sw.js` | **Actualizar** | Incrementar `CACHE_NAME` a `'vendguard-app-shell-v41'` y añadir `/assets/js/components/VgIcon.js` a `APP_SHELL_ASSETS` |
| `tests/unit/DesignTokensTest.php` & `tests/unit/ConstitutionalAuditTest.php` | **Actualizar aserciones de valor (`QA-1`)** | Validaban `#2560ff`, `#f9fafb`, `#2c333f`, `4px`, `8px`; deben validar los nuevos tokens de «Estudio Cálido» (`#3e5673`, `#f8f7f5`, `#1f242d`, `8px`, `12px`) |
| `tests/unit/UIComponentsTest.mjs` & `tests/unit/UIComponentsTest.php` | **Actualizar aserción `#2560ff` (`QA-1`)** | Validaban `#2560ff` en `AppNavbar.js`; deben validar `var(--color-primary` / `#3e5673` según la refactorización de tokens |
| `tests/unit/CoordinatorTriageCommentsBadgeTest.mjs` | **Actualizar aserción `'💬'` (`QA-1`)** | Validaba el emoji `'💬'` en `btn-row-comments`; debe validar `<VgIcon name="message-square"` junto a `row-comments-count` |
| `tests/unit/QrCoordinatorComponentsTest.mjs` & `tests/unit/QrCoordinatorComponentsTest.php` | **Actualizar aserciones de emoji (`QA-1`)** | Validaban literalmente `'🏷️ Imprimir QR'` y `'📄 Etiquetas de Sede (A4)'`; deben validar `btn-print-qr`, `btn-batch-print` y sus etiquetas limpias sin emoji |
| `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` | **Actualizar aserción 1.5** | Actualmente comprueba `manifest?.theme_color === '#2560ff' && manifest?.background_color === '#f9fafb'`; debe comprobar `#3e5673` y `#f8f7f5` |
| `tests/unit/CoordinatorLoginShellGuardTest.mjs` | **Actualizar aserción 1.5** | Actualmente exige `authenticatedBranch.includes('vg-action-group')`; debe comprobar la clase raíz de la nueva cáscara autenticada (`vg-coord-shell`) manteniendo intactas las aserciones `1.1–1.4` y `1.6` |
| `tests/unit/CoordinatorTriageLayoutGuardTest.mjs` | **Preservar intacto** | Exige `.vg-card.vg-triage-table-card`, `.vg-triage-table-scroll`, `.vg-triage-table`, `.vg-triage-actions` (`position: sticky; right: 0; width: 240px; background-color: inherit`) y `@media (min-width: 900px) .vg-triage-table-card { padding-right: 88px; }` |
| `tests/unit/CoordinatorButtonVariantsGuardTest.mjs` | **Preservar intacto** | Todos los `<button>` de `Coordinator*.js` (incluidos sidebar y KPIs, `QA-4a`) usan `.vg-btn` + variantes de tamaño/tono, sin estilos de geometría ni hex inline |
| `tests/unit/CoordinatorActionsWrapGuardTest.mjs` | **Preservar intacto** | Todos los grupos horizontales con `>= 2` botones fuera de modales mantienen `vg-action-group` o `vg-row-actions` (`flex-wrap: wrap`) |
| `tests/unit/LegacyButtonPaletteRetirementTest.mjs` | **Preservar intacto** | Prohibición permanente de clases `.btn`, `.btn-primary`, `.qr-btn-*`, etc. |
| `tests/unit/DesignTokenDebtRatchetTest.mjs` | **Bajar `CEILING`** | Reducir `CEILING` por debajo de `2179` tras sustituir literales hex en `CoordinatorDashboardView.js`, `CoordinatorMetricsView.js`, `IncidentStatusPermissions.js`, `IncidentBadge.js`, `AppNavbar.js` y `app.js` por tokens CSS |

> **Fronteras de Alcance (`Q3`, `Q6`):** Quedan explícitamente intactos en M44 los 32 subcomponentes internos (`Coordinator*Tab.js`, `Admin*Tab.js`, modales —heredan CSS pasivamente; su limpieza de emojis y la adaptación de `Chart.js` pasan a **M45**—) y las tres hojas de impresión A4 (`public/assets/css/qr-print.css`, `public/assets/css/metrics-print.css`, `public/assets/css/service-sheet.css`), que conservan el blanco técnico optimizado para papel.
