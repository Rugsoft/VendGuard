# Plan de Implementación Técnica: Rediseño del Sistema Visual «Estudio Cálido» y Arquitectura Operativa de Coordinación (`44-ui-redesign-estudio-calido-coordinator`)

**Módulo:** `44-ui-redesign-estudio-calido-coordinator` (Oleada 1 · Sistema Base «Estudio Cálido» + Coordinación)  
**Versión:** 1.2 (Alineado con `spec.md` v1.2: `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-4`)<br>
**Estado:** Plan Técnico v1.2 · Puerta SDD Fase 2 superada · Listo para Ejecución SDD (Fases 3–4)<br>
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)  
**Especificación Funcional:** [`specs/44-ui-redesign-estudio-calido-coordinator/spec.md`](./spec.md) (`v1.2`) · [`specs/functional/ui_redesign_estudio_calido_coordinator_spec.md`](../functional/ui_redesign_estudio_calido_coordinator_spec.md)  
**Contrato Técnico:** [`specs/technical/ui_redesign_estudio_calido_tokens_contract.md`](../technical/ui_redesign_estudio_calido_tokens_contract.md) (`v1.2`)

---

## 1. Arquitectura Frontend y Estructura de Ficheros

La solución adopta **CSS nativo mediante Custom Properties**, **Vue 3 (Options API sobre ES Modules sin paso de compilación)** e **iconografía SVG lineal nativa** (`1.5px`, `viewBox="0 0 24 24"`) con **cero dependencias externas**, **cero cambios en backend PHP (`src/`)** y **cero migraciones DDL** (permanecen intactas las **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones** de PostgreSQL/Supabase).

```mermaid
flowchart TD
    subgraph DesignSystem ["Sistema Base · Estudio Cálido (CSS & Normativa)"]
        DT["public/assets/css/design-tokens.css\n(Paleta pastel WCAG AA, #3E5673, #8C2D27 frío, 12px/8px/6px)"]
        ST["public/assets/css/styles.css\n(.vg-coord-shell, .vg-sidebar, .vg-topbar, .vg-kpi-card, preservando .vg-triage-*)"]
        DOC["docs/design.md & AGENTS.md §4\n(Sustitución oficial del sistema Docker por Estudio Cálido)"]
    end

    subgraph SharedPrimitives ["Primitivas Compartidas & Iconografía SVG"]
        VGICON["public/assets/js/components/VgIcon.js\n(Catálogo SVG lineal 1.5px sin emojis ni CDN)"]
        ISP["IncidentStatusPermissions.js & IncidentBadge.js\n(BADGE_URGENCY_PALETTE, BADGE_STATUS_PALETTE, AMBER_TECHNICAL_TOKENS -> var(--color-*))"]
    end

    subgraph AppShell ["Cáscara de Aplicación & Coordinación"]
        APP["public/assets/js/app.js & AppNavbar.js\n(Props/emits desacoplados, oculta barra triple en Coordinador autenticado, footer)"]
        CDV["CoordinatorDashboardView.js\n(Sidebar colapsable + Triaje fijo + 6 grupos + Topbar único + Triaje híbrido P1/P3)"]
        CMV["CoordinatorMetricsView.js\n(Retirada de subpestaña duplicada tab-cause-pareto + iconos SVG)"]
    end

    subgraph PwaAndGuards ["PWA & Batería de Guardas"]
        PWA["index.html · manifest.webmanifest · sw.js (vendguard-app-shell-v41)"]
        GUARDS["DesignTokensTest · ConstitutionalAuditTest · UIComponentsTest · Coordinator*GuardTest\nOfflinePwaAssetsAndUiGuardTest · DesignTokenDebtRatchetTest (<2179) · Chromium 4 viewports"]
    end

    DT --> ST
    DT --> ISP
    VGICON --> CDV
    VGICON --> CMV
    ISP --> CDV
    APP --> CDV
    ST --> CDV
    CDV --> CMV
    CDV --> PWA
    DesignSystem --> GUARDS
    AppShell --> GUARDS
    PwaAndGuards --> GUARDS
```

---

### 1.1. Inventario de Ficheros a Crear y Modificar

#### Normativa Visual y Hojas de Estilo (`docs/`, `AGENTS.md`, `public/assets/css/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/assets/css/design-tokens.css` | **Modificar** | Definir los tokens canónicos «Estudio Cálido» (`--color-canvas: #f8f7f5`, `--color-sidebar: #f5f1ec`, `--color-sidebar-active: #ede4dd`, `--color-surface-card: #ffffff`, `--color-surface-1: #f2efe9`, `--color-surface-2: #ebf0f6`, `--color-hairline: #e8e4de`, `--color-hairline-soft: #d5cfc7`, `--color-ink: #1f242d`, `--color-slate: #1f242d`, `--color-ink-secondary: #525b6b`, `--color-ink-muted: #5e6776`, `--color-primary: #3e5673`, `--color-primary-hover: #31455e`, `--color-primary-dark: #28384d`, `--color-primary-subtle: #ebf0f6`, parejas pastel `salvia`, `azul niebla`, `lavanda`, `arena`, `rosa arcilla/carmesí`, `--radius-card: 12px`, `--radius-interactive: 8px`, `--radius-badge: 6px`), manteniendo intactos los peldaños `--control-*`, variantes `.vg-btn*` y reglas `@media (prefers-reduced-motion: reduce)`. |
| `public/assets/css/styles.css` | **Modificar** | Añadir la maquetación completa de `.vg-coord-shell`, `.vg-sidebar` (expandida `240px`, `.vg-sidebar--collapsed` `68px`, cajón móvil `< 1024px`, `.vg-sidebar-backdrop`), `.vg-btn.vg-sidebar-item`, `.vg-topbar` (`56px`), `.vg-kpi-grid` / `.vg-btn.vg-kpi-card`, `.vg-polling-status` y utilidades de foco `:focus-visible`. **Preservar intacto** el contrato vigilado por `CoordinatorTriageLayoutGuardTest.mjs` (`.vg-triage-table-card`, `.vg-triage-table-scroll`, `.vg-triage-table`, `.vg-triage-actions` sticky `240px` con `background-color: inherit`, y `padding-right: 88px` en `>= 900px`). |
| `docs/design.md` | **Modificar** | Reemplazar el sistema Docker por el sistema «Estudio Cálido» preservando la documentación de la escalera `.vg-btn` y las invariantes de variantes. |
| `AGENTS.md` | **Modificar** | Actualizar exclusivamente las 5 líneas de paleta en §4 (*Sistema de Diseño Visual*) para reflejar `#3e5673`, `#f8f7f5`, `#1f242d`, `#e8e4de` y radios `12px`/`8px`/`6px` (`QA-1`). |

#### Componentes, Utilidades y Vistas Frontend (`public/assets/js/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/assets/js/components/VgIcon.js` | **Crear** | Componente Vue 3 ESM autocontenido (`viewBox="0 0 24 24"`, `stroke="currentColor"`, `stroke-width="1.5"`, `aria-hidden="true"`) con todo el catálogo de iconos SVG lineales definido en §3 del contrato técnico y tamaños `sm` (`15px`), `md` (`18px`), `lg` (`20px`). |
| `public/assets/js/utils/IncidentStatusPermissions.js` | **Modificar** | Migrar `AMBER_TECHNICAL_TOKENS`, `BADGE_URGENCY_PALETTE` y `BADGE_STATUS_PALETTE` a variables CSS `var(--color-*)` de «Estudio Cálido» eliminando sus hexadecimales Docker (`QA-1`). |
| `public/assets/js/components/IncidentBadge.js` | **Modificar** | Sustituir los *fallbacks* hexadecimales por `var(--color-surface-1)`, `var(--color-ink-secondary)` y `var(--color-hairline)` y alinear radio con `--radius-badge` (`QA-1`). |
| `public/assets/js/components/AppNavbar.js` | **Modificar** | Sustituir literales `#2560ff`, `#ede9fe`, `#6d28d9`, `#eaf8f1`, `#065f46`, `#c4b5fd`, `#86efac` y emojis de cabecera por `var(--color-*)` y `<VgIcon>` sin alterar su contrato de guardia de cierre de sesión offline ni sus `data-testid` (`QA-1`). |
| `public/assets/js/app.js` | **Modificar** | Ocultar `<AppNavbar />` y `.vg-profile-bar` únicamente cuando `currentView === 'coordinator' && isCoordinatorAuthenticated` (`QA-4b`), pasar `:current-view="currentView"` y `:show-credentials-guide="showCredentialsGuide"` a `<CoordinatorDashboardView>`, escuchar `@switch-view`, `@toggle-credentials` y `@logout`, y actualizar el texto del `<footer>` al sistema «Estudio Cálido» (`QA-1`). |
| `public/assets/js/views/CoordinatorDashboardView.js` | **Modificar** | Implementar la cáscara `.vg-coord-shell` (sidebar colapsable con `Triaje y Avisos` fijo arriba + 6 grupos operativos, perfil/Ayuda/Salir al pie, cajón móvil `< 1024px` con cierre por `Escape` y manejo de foco `QA-4d`), `.vg-topbar` (`56px`) con ubicación única de búsqueda (`filterSearch`), *Etiquetas A4* (`btn-batch-print`) y *Actualizar* en `incidents` (`QA-2`), píldora SLA, Centro de Notificaciones y conmutador compacto demo (`Q1`), sub-barras de pestañas (`Preventivo`, `Administración`, `Repuestos`) sin emojis (`Q3`), y la nueva superficie *Triaje y Avisos* híbrida (banners sanitarios, 4 KPIs excluyentes 1:1 `.vg-btn.vg-kpi-card` + caída a `0` `btn-clear-kpi-empty`, errores inline `polling-error-notice` + `btn-retry-polling`, tabla aireada y fila con acciones `Asignar`/`Reanudar`, `Detalle` e iconos SVG `btn-row-comments`, `btn-print-qr`, `btn-row-discard`, más `btn-row-cancel-inactivity` compacto > 72 h). |
| `public/assets/js/views/CoordinatorMetricsView.js` | **Modificar** | Retirar la subpestaña duplicada `tab-cause-pareto` y su bloque asociado (`C3`), sustituir emojis en las 7 subpestañas restantes por `<VgIcon>`, y limpiar hexadecimales heredados en favor de tokens CSS. |

#### PWA y Punto de Entrada (`public/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/index.html` | **Modificar** | Actualizar `theme-color` a `#3e5673`, favicon SVG inline a `#3e5673`, y pantalla de carga inicial al lienzo `#f8f7f5` y tinta `#1f242d`. |
| `public/manifest.webmanifest` | **Modificar** | Actualizar `theme_color` a `#3e5673` y `background_color` a `#f8f7f5`. |
| `public/sw.js` | **Modificar** | Incrementar `CACHE_NAME` de `'vendguard-app-shell-v40'` a `'vendguard-app-shell-v41'` y registrar `'/assets/js/components/VgIcon.js'` en `APP_SHELL_ASSETS`. |

#### Batería de Pruebas Unitarias, Guardas y Navegador (`tests/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `tests/unit/DesignTokensTest.php` & `tests/unit/ConstitutionalAuditTest.php` | **Modificar** | Actualizar aserciones de valor Docker (`#2560ff`, `#f9fafb`, `#2c333f`, `4px`, `8px`) a «Estudio Cálido» (`#3e5673`, `#f8f7f5`, `#1f242d`, `8px`, `12px`) (`QA-1`). |
| `tests/unit/VgIconTest.mjs` | **Crear** | Suite unitaria Node ESM que certifica exportación de todos los iconos del catálogo, `viewBox="0 0 24 24"`, `stroke-width="1.5"`, `aria-hidden="true"`, cero dependencias externas y cero emojis. |
| `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` | **Modificar** | Actualizar aserción 1.5 (`#3e5673` y `#f8f7f5`) y validar precaché de `VgIcon.js` en `sw.js` `v41`. |
| `tests/unit/UIComponentsTest.mjs` & `tests/unit/UIComponentsTest.php` | **Modificar** | Actualizar la aserción de `#2560ff` en `AppNavbar.js` para validar consumo de tokens CSS / `#3e5673` (`QA-1`). |
| `tests/unit/CoordinatorLoginShellGuardTest.mjs` | **Modificar** | Actualizar aserción 1.5 para verificar la clase raíz `.vg-coord-shell` en la rama autenticada manteniendo intactas las aserciones `1.1–1.4` y `1.6`. |
| `tests/unit/CoordinatorTriageCommentsBadgeTest.mjs` | **Modificar** | Sustituir la aserción literal `'💬'` por verificación de `<VgIcon` (`message-square`) dentro de `btn-row-comments` junto a `row-comments-count` (`QA-1`). |
| `tests/unit/QrCoordinatorComponentsTest.mjs` & `tests/unit/QrCoordinatorComponentsTest.php` | **Modificar** | Sustituir las aserciones literales con emojis (`'🏷️ Imprimir QR'`, `'📄 Etiquetas de Sede (A4)'`) por `data-testid="btn-print-qr"`, `data-testid="btn-batch-print"` y sus textos/iconos `<VgIcon>` sin emojis (`QA-1`). |
| `tests/unit/DesignTokenDebtRatchetTest.mjs` | **Modificar** | Bajar la constante `CEILING` desde `2179` al nuevo conteo medido tras limpiar literales hex en JS durante M44. |
| `tests/frontend/coordinator_estudio_calido_shell.test.mjs` | **Crear** | Suite funcional Node ESM para la cáscara de Coordinación (`Q1`–`Q5`, `QA-2`, `QA-3`, `QA-4`): 6 grupos + Triaje fijo, colapso de sidebar, ausencia de `tab-cause-pareto` en `CoordinatorMetricsView`, filtro KPI excluyente 1:1 y caída a `0` (`btn-clear-kpi-empty`), aviso de error inline de sondeo/carga (`polling-error-notice` + `btn-retry-polling`), coordinación offline, y acciones de fila (`btn-row-discard` SVG + `btn-row-cancel-inactivity` con texto). |
| `tests/integration/CoordinatorEstudioCalidoLayoutBrowserTest.php`, `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`, `tests/frontend/coordinator_estudio_calido_layout_harness.html` | **Crear** | Certificación visual y responsiva en Chromium headless real (`1440×900`, `1280×720`, `768×1024`, `360×800`): sin desbordamiento horizontal, cajón móvil + `Escape` + retorno de foco (`QA-4d`), colapso rail, filtros KPI 1:1, margen de chat `88px`, contraste AA y cero errores de consola. |

---

### 1.2. Ficheros Explícitamente Intactos (`C4`, `Q3`, `Q6`, Art. IV, Art. VI)

- **`src/*` y `database/*`:** 0 cambios en controladores, servicios, repositorios o SQL; permanecen intactas las **61 tablas**, **67 `ENUM`** y **38 migraciones**.
- **Hojas de impresión A4 (`Q6`):** `public/assets/css/qr-print.css`, `public/assets/css/metrics-print.css` y `public/assets/css/service-sheet.css` quedan intactas en blanco técnico para papel.
- **32 subcomponentes internos de Coordinación (`Q3`) y series `Chart.js` (`Q6`):** `Coordinator*Tab.js`, `Admin*Tab.js`, `OperationalZoneManagementTab.js` y modales heredan el estilo por CSS sin refactorizar sus plantillas ni series de `Chart.js` en M44 (diferido a **M45**).
- **Otras superficies de la app:** `LocationPortalView.js`, `TechnicianRouteView.js`, `RestockerRouteView.js`, `QrReportView.js` y `PublicRefundTrackingView.js` conservan su estructura intacta (Oleadas 2–5).

---

## 2. Decisiones de Implementación Clave

1. **Disciplina de botones y trinquete cromático (`QA-4a`, `EARS-06.1`):** Todos los `<button>` nuevos (ítems de sidebar `.vg-btn.vg-sidebar-item`, tarjetas KPI `.vg-btn.vg-kpi-card`, disparador de menú móvil, botones de icono SVG `.vg-btn.vg-btn-sm.vg-btn-icon`, botón de reintento) usarán `.vg-btn` sin declaraciones inline de geometría ni colores hexadecimales para superar `CoordinatorButtonVariantsGuardTest.mjs`, `CoordinatorActionsWrapGuardTest.mjs` y reducir `DesignTokenDebtRatchetTest.mjs`.
2. **Desacoplamiento limpio `app.js` ↔ `CoordinatorDashboardView.js` (`Q1`, `QA-4b`):** `app.js` calcula `isCoordinatorAuthenticated` (`currentView === 'coordinator' && store.isCoordinator && store.state.user !== null`). Cuando es verdadero, oculta `<AppNavbar />` y `.vg-profile-bar` y monta `<CoordinatorDashboardView :current-view="currentView" :show-credentials-guide="showCredentialsGuide" @switch-view="switchView" @toggle-credentials="showCredentialsGuide = !showCredentialsGuide" @logout="handleLogout" />`. La barra superior `.vg-topbar` de Coordinación incorpora entonces el conmutador discreto con `data-testid="profile-view-select"` y `data-testid="profile-credentials-toggle"`, manteniendo las credenciales desplegables accesibles sin apilar otra barra horizontal.
3. **Máquina de estado de KPIs excluyentes 1:1 (`Q2`, `QA-3`):** `activeKpiFilter` (`null | 'active' | 'criticalFood' | 'unassigned' | 'pendingParts'`). Al activar una tarjeta KPI (si su contador > 0), se limpian `filterSearch`, `filterStatus`, `filterUrgency`, `filterDispatchLevel`, `filterSlaOnly` y `filterPausedOnly`, y `filteredIncidents` aplica el predicado exacto de `metrics()`. Cualquier cambio manual en un filtro de la barra (o pulsar `clearFilters()` / `btn-clear-kpi-empty` / volver a pulsar la tarjeta) restablece `activeKpiFilter = null`. Si una tarjeta activa cae a `0` tras una acción o sondeo, permanece activa y habilitada para desactivarse, mostrando la fila vacía explicativa + `btn-clear-kpi-empty`.
4. **Gestión robusta de errores de sondeo y carga (`Q4`, `QA-4c`):** Se añade `pollingError: ''` en `CoordinatorDashboardView.js`. Tanto `loadIncidents()` como `refreshIncidentRow()` limpian `pollingError` al tener éxito y actualizan `lastUpdated`. Si fallan mientras `navigator.onLine !== false`, preservan `incidents` intacto y rellenan `pollingError` mostrando `polling-error-notice` + `btn-retry-polling` (junto al indicador de sondeo si hay filas previas, o dentro del cuerpo de la tarjeta de tabla si la carga inicial falló sin filas). Con `navigator.onLine === false`, `<ConnectionStateBanner />` asume la señalización de desconexión sin duplicar avisos.
5. **Persistencia segura de sidebar y foco de teclado en cajón móvil (`C1`, `QA-4d`):** El estado `sidebarCollapsed` lee/escribe `localStorage` bajo `try/catch` (compatible con Node ESM sin `window.localStorage`). En `< 1024px`, abrir el cajón registra un listener de `Escape` mientras está abierto; al seleccionar una sección, cierra el cajón y enfoca `this.$refs.mainHeading`; al cerrar con `Escape` o el botón de cierre, devuelve el foco a `this.$refs.mobileMenuTrigger`.

---

## 3. Estrategia de Verificación y Pruebas

1. **Pruebas unitarias y guardas por tarea (`T-EC-01`..`T-EC-06`):** ejecución focalizada tras cada tarea (`php`, `node --test`, `php -l`, `node --check`, `git diff --check`).
2. **Certificación visual y responsiva en Chromium real (`T-EC-07`):** harness dedicado ejecutado en los 4 viewports (`1440×900`, `1280×720`, `768×1024`, `360×800`), comprobando `scrollWidth <= clientWidth`, cajón móvil + `Escape` + foco, filtros KPI 1:1, error inline de sondeo, `padding-right: 88px` de chat, y `@media print` A4 intacto.
3. **Batería global completa (`T-EC-08`):** `php tests/run_all.php`, auditoría de 0 DDL / 0 dependencias y cierre de trazabilidad en `traceability-matrix.md`.
