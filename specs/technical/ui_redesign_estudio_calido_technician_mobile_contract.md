# CONTRATO TÉCNICO: REDISEÑO MOBILE-FIRST «ESTUDIO CÁLIDO» DEL TÉCNICO DE RUTA (MÓDULO 47)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)
**Módulo:** 47 · Rediseño Editorial Mobile-First «Estudio Cálido» del Técnico de Ruta (Oleada 3)
**Especificación Funcional:** [`specs/47-ui-redesign-estudio-calido-technician-mobile/spec.md`](../47-ui-redesign-estudio-calido-technician-mobile/spec.md)
**Versión:** 1.2 · Actualizado con Resoluciones `Q1`–`Q6` y Auditoría QA Profunda (`QA-1`–`QA-16`, `K1`–`K3`) — Aprobado por el Product Owner (2026-12-18 · Puerta SDD Fase 2 superada)
**Fecha:** Diciembre 2026

---

## 1. Contrato del Shell Móvil de Una Mano, Cabecera Compacta, Barra Inferior y Adaptación `>= 768 px`

### 1.0. Consolidación de Cáscara Global (`App.js` + `AppNavbar.js`, `Q1`)
* **State A (Técnico no autenticado):** `App.js` mantiene visibles `AppNavbar.js` y `.vg-profile-bar` para alternar entre los 4 perfiles demo.
* **State B (Técnico autenticado):** `App.js` incorpora `isTechnicianAuthenticated` (`Boolean(store.state.user && store.state.user.role === 'TECHNICIAN' && store.state.token)`) y oculta `.vg-profile-bar` cuando `currentView === 'technician' && isTechnicianAuthenticated`, pasando `currentView`, `showCredentialsGuide`, `@switch-view` y `@toggle-credentials` a `AppNavbar.js` y restableciendo `showCredentialsGuide = false` en `handleLogout()` y `switchView()`.
* **`AppNavbar.js`:** conserva intacta `.vg-navbar__session` dentro de `v-else-if="user"` (garantizando el cumplimiento de `MobileShellLayoutGuardTest.mjs` §1.2 y §1.15, donde `@media (max-width: 700px)` oculta `.vg-navbar__session` bajo `.vg-navbar--field-session`) y renderiza los controles compactos de perfil demo (`profile-view-select`, `profile-credentials-toggle`, con `.vg-navbar__action-btn` `>= 44px` en `<= 640px`) también para `isTechnicianSession`. A `360px` (`QA-15`), cuando `isTechnicianSession` muestra además `navbar-offline-queue-badge` junto a *Salir*, *Credenciales demo* y *Ayuda* se compactan a solo icono (`>= 44px`), `profile-view-select` encoge con `min-width: 0; flex: 1 1 0;` y *Salir* conserva ancho suficiente para el badge sin provocar desbordamiento horizontal.

### 1.1. Estado de Navegación (`activeSection`) y Continuidad de `data-testid`
* **`activeSection` en `TechnicianRouteView.js`:** admite `'route' | 'preventive' | 'van' | 'more'` (con compatibilidad interna si algún acceso o estado previo solicita `'metrics'`, resolviéndolo dentro de `'more'` para que `tech-tab-metrics` y `TechnicianMetricsView` sigan accesibles de forma determinista).
* **Login State A (`!isAuthenticated`):** conserva su contenedor centrado sobre `--color-canvas` (`#f8f7f5`), tarjeta blanca (`--color-surface-card`), borde `1px solid var(--color-hairline)`, radio `--radius-card` (`12px`), emblema `--color-primary` (`#3e5673`) con `<VgIcon name="wrench" size="lg" />`, enlace `link-role-guide-login-technician` con `<VgIcon name="book-open" size="sm" />`, campos `.vg-input` `>= 16px` en móvil, alerta de error con `--color-error-*` y botón `.vg-btn.vg-btn-primary.vg-btn-lg` (`>= 48px`).
* **Estado B autenticado — Jerarquía DOM del Shell (`.vg-tech-shell`):**
  1. **Cabecera compacta (`.vg-tech-route-header`, `~56–64px`):**
     * Conserva `.vg-tech-route-identity` con `data-testid="technician-route-name"` y `data-testid="technician-route-status"` (`tabular-nums`), junto a un avatar tipográfico compacto con `<VgIcon name="wrench" size="md" />`.
     * Conserva `.vg-tech-route-actions` con `btn-role-guide-technician` (oculto visualmente en `<= 700px` por `MobileShellLayoutGuardTest.mjs` §1.16 y accesible desde el navbar y la pestaña **Más**), píldora de **Turno** (si `shiftStatus === 'OFF_SHIFT'`, botón primario `Iniciar turno` de `44px`; si `ON_SHIFT` o `MEAL_BREAK`, píldora interactiva `En turno · 03h 15m` / `Pausa comida` que abre el *bottom sheet* de Turno), píldora de **Red / Cola** (abre `OfflineSyncTrayModal`) y botón `Actualizar` (`aria-label="Actualizar ruta"`, `>= 44×44px`).
     * **Retiro de botones-emoji sueltos en cabecera:** `btn-quick-guide`, `btn-spoilage-acts-lookup` y `btn-sanitary-quarantines` dejan de saturar la cabecera móvil y pasan a la sección **Más** (`activeSection === 'more'`) conservando exactamente sus `data-testid`, `href` / `@click` y `aria-label` verificados en `TechnicianRouteViewTest.mjs` L285–293 (`QA-3`).
  2. **Zona superior contextual y Refresco No Destructivo (`Q2`, `Q3`, `QA-8`, `QA-12`):**
     * `OfflineSyncTrayModal` (`visible="isAuthenticated"`): en estado sano (`ONLINE`, `< 4h`, `queue.total === 0`, sin conflictos) se compacta a una **tira táctil de una sola línea (`44px`)** que muestra permanentemente ambos indicadores requeridos por M24 (`EARS 02.2`): `connectionLabel` (sin emojis, con `<VgIcon>` + punto CSS) y `ageLabel` (`tabular-nums`), omitiendo los botones expandidos (`Q3`); al pasar a `OFFLINE`, superar `4h`/`12h`, faltar copia local o existir pendientes/conflictos, despliega automáticamente la barra de acciones (`offline-open-tray`, `offline-sync-now`) y los avisos inline (`offline-stale-warning`, `offline-lock-warning`, `offline-readonly-warning`, `offline-missing-copy`, `offline-conflict-alert`). Sanitiza al vuelo los prefijos emoji (`'⚠️ '`, `'🔒 '`) procedentes de `OfflineStorage.js` L267–270 para sustituirlos por `<VgIcon>` (`QA-8`) y conserva `>= 3` ocurrencias de `min-height: 44px` y `border: 1px solid var(--color-hairline)` vigiladas por `OfflinePwaAssetsAndUiGuardTest.mjs` L462–469 (`QA-12`).
     * **Carga inicial vs. refresco (`Q2`):** en `TechnicianRouteView.js`, `TechnicianVanStockPanel.js` y `TechnicianMetricsView.js`, los *skeletons* de carga solo sustituyen el contenido cuando todavía no hay datos cargados (`incidents.length === 0`); en refrescos posteriores (`incidents.length > 0`) los datos permanecen visibles mientras gira el icono de *Actualizar*, y si falla por error de servidor (no offline) se muestra un banner inline `--color-error-*` arriba con botón *Reintentar* preservando listado y filtros activos.
     * Avisos críticos de ruta (`tech-pending-critical-banner`, `tech-cold-chain-route-warning`, `offline-service-sheet-pending`, `deep-link-notice`, `tech-recent-location-card`) permanecen visibles en cabecera de sección cuando aplican.
  3. **Barra de navegación inferior fija en `< 768px` (`.vg-tech-bottom-nav`, `min-height: 56px + env(safe-area-inset-bottom)`):**
     * **4 destinos pares** con `<VgIcon>` + etiqueta corta (`12px` / `font-weight: 600`), objetivo táctil `>= 48px` y sin animación de deslizamiento:
       1. `Averías` (`data-testid="tech-tab-route"`, `<VgIcon name="wrench" size="md" />` + contador `routeMetrics.total` `tabular-nums`).
       2. `Preventivo` (`data-testid="tech-tab-preventive"`, `<VgIcon name="shield-check" size="md" />`).
       3. `Furgoneta` (`data-testid="tech-tab-van"`, `<VgIcon name="truck" size="md" />`, montaje bajo demanda con `v-if="activeSection === 'van'"` para no penalizar el arranque de `Averías`, `Q5`). Su badge lee al arrancar `Boolean(offlineSnapshot?.van_stock?.active_dispatched_order)` sin tocar `OfflineStorage.js`, y al montar `TechnicianVanStockPanel` o confirmar recepción se actualiza en vivo vía `@summary-updated` sumando `pending_workshop_deliveries_count` (`QA-7`). Aloja `TechnicianVanStockPanel` y el contenedor `data-testid="tech-van-stock-section"`.
       4. `Más` (`data-testid="tech-tab-more"`, `<VgIcon name="menu" size="md" />`). Aloja el acceso directo a `Mis Métricas` (`data-testid="tech-tab-metrics"`, montando `TechnicianMetricsView`), `Mis Horas` (`btn-open-my-hours`), `Cuarentenas sanitarias activas` (`btn-sanitary-quarantines`), `Actas APPCC por máquina` (`btn-spoilage-acts-lookup`), y los enlaces A4 `btn-quick-guide` y guía del técnico.
  4. **Adaptación Tablet y Desktop (`@media (min-width: 768px)`):**
     * `.vg-tech-shell` pasa de `max-width: 500px` a `max-width: 720px` centrado.
     * `.vg-tech-bottom-nav` deja de ser `position: fixed; bottom: 0` y se renderiza como barra superior de pestañas `.vg-btn-tab` / `.vg-btn-tab-active` encima del contenido principal (`QA-3`).

---

## 2. Contrato de Tarjeta de Parada, Bloque «En curso ahora» y Bottom Sheets Contextuales

### 2.1. Tira Rápida y Bloque «En curso ahora» (`Enfoque A + Híbrido`)
* **Tira rápida de Averías (`.vg-tech-filter-strip`):** 1 sola fila superior (`min-height: 44px`) con `btn-open-route-map` (`<VgIcon name="map" />` compacto), `btn-full-route-navigation` (`<VgIcon name="navigation" />`, si aplica) y chips de filtro horizontales con scroll suave (`overflow-x: auto`, `white-space: nowrap`, altura `>= 44px` en móvil): `Todas`, `En curso`, `Por iniciar`, `Repuestos`, `En espera` (`filter-pending-info`).
* **Bloque «En curso ahora» (`data-testid="tech-active-stops-section"`, `Q6`, `QA-10`, `K3`, `QA-13`):**
  * `filteredIncidents` mantiene intacta su ordenación de dominio (`CRITICAL` primero). En la capa de presentación, `activeInProgressIncidents` y `remainingFilteredIncidents` separan las paradas `IN_PROGRESS` arriba sin colapsar las demás.
  * **Guardia sanitaria Art. II en ruta (`QA-10`, `K3`):** si existe alguna parada `CRITICAL` o de cadena de frío pendiente (`ASSIGNED`) en `remainingFilteredIncidents`, se muestra **siempre por encima** de `tech-active-stops-section` el banner carmesí `--color-error-*` `data-testid="tech-pending-critical-banner"` con el recuento y botón de 1 toque (`scrollIntoView` hacia la primera parada crítica pendiente, deduplicado con `tech-cold-chain-route-warning` cuando corresponda).
  * **Continuidad de deep link (`QA-13`):** al resolver `?tech=1&ticket=INC-...`, la vista fuerza `activeSection = 'route'`, restablece `filterStatus = 'ALL'` si el ticket enlazado no forma parte del filtro activo, y `.vg-route-card` define `scroll-margin-top: 84px; scroll-margin-bottom: 92px;` para evitar solapes con la cabecera o la barra inferior fija.
  * Si `activeInProgressIncidents.length > 0`, se pintan primero bajo la cabecera discreta `En curso ahora` (`DM Sans`, contador `tabular-nums`) con borde izquierdo `3px solid var(--color-primary)` (o `var(--color-urgency-critical)` cuando es crítica/perecedera Art. II), seguidas del resto de paradas sin colapsarlas.
  * Si `filteredIncidents.length === 0` y `routeMetrics.total > 0`, se muestra `.vg-empty-state` con botón `Restablecer filtro` (`btn-clear-tech-filter`) para volver a `'ALL'`. Si `routeMetrics.total === 0`, muestra `.vg-empty-state` informativo con `<VgIcon name="check-circle" size="lg" />` sin emoji `🎉`.

### 2.2. Anatomía Podada de `.vg-route-card` (3 Zonas)
* **Zona 1 — Escaneo Rápido y Señales Obligatorias:**
  * Fila superior: `#{{ incident.ticket_code }}` en `tabular-nums` + `IncidentBadge` (`urgency` y `status`) + insignias de contexto (`tech-escalated-by-restocker`, `offline-stop-badge`, `opportunistic`).
  * Identidad: `machine.code · machine.model` (`DM Sans`), `floor_wing` (`<VgIcon name="map-pin" size="sm" />`), `location.name` (`<VgIcon name="building" size="sm" />`) y fila SLA (`tech-stop-sla-contract`, `tech-stop-sla-deadline` `tabular-nums`, `tech-stop-sla-critical-reason` en carmesí Art. II cuando `COLD_CHAIN`).
  * Contexto clínico/operativo: caja de descripción (`--color-surface-1`), `tech-workshop-internal-note` (Art. V.4, reservada al técnico), `tech-stop-van-stock-readiness`, `tech-site-coincidence`, `tech-colocated-stops`, banner contextual de estado (`IN_PROGRESS`, `PENDING_PARTS`, `PENDING_INFO` con `tech-stop-site-response` + `btn-resume-pending-info` único) y `TroubleshootingGuideAccordion` (con `guide-empty-inline`).
* **Zona 2 — Barra Única de Utilidades (`.vg-route-card__quick-bar`, `44 × 44 px`, `gap >= 8 px`):**
  * **GPS** (`data-testid="btn-navigate-stop"`, `<VgIcon name="navigation" size="sm" />`, cuando `latitude !== null && latitude !== undefined`).
  * **Llamar** (`tel:{{ incident.location.contact_phone }}`, `<VgIcon name="phone" size="sm" />`, cuando existe teléfono).
  * **Chat** (`data-testid="btn-stop-comments"`, `<VgIcon name="message-square" size="sm" />` + `data-testid="stop-comments-count"` `tabular-nums`).
  * **••• Más** (`data-testid="btn-stop-more"`, `<VgIcon name="more-horizontal" size="sm" />`, abre el *bottom sheet* contextual de la parada).
* **Zona 3 — Barra Primaria de Acción (`min-height: 48 px`) y Puertas Sanitarias Art. II:**
  * `ASSIGNED`: botón ancho completo `.vg-btn.vg-btn-primary.vg-btn-lg` **`Iniciar intervención`**.
  * `IN_PROGRESS`: rejilla `2:1` / `1fr auto` con CTA dominante `.vg-btn.vg-btn-primary.vg-btn-lg` **`Resolver avería`** + botón secundario `.vg-btn.vg-btn-secondary.vg-btn-lg` **`Pausar`** (`data-testid="btn-stop-pause-menu"`), que abre el *bottom sheet* unificado de pausa.
  * `PENDING_PARTS`: botón ancho completo **`Reanudar intervención`**.
  * `PENDING_INFO`: botón `btn-resume-pending-info` (único por tarjeta, ya sea dentro de `tech-stop-site-response` o al pie).
  * **Puertas Sanitarias Art. II (`incident.sanitary_resolution_required`):** los botones `btn-spoilage-lift` (*Acta de Merma APPCC y reapertura sanitaria*) y `btn-technician-batch-recall` (*Retirada de lote (respaldo SAT)*) permanecen **siempre visibles en la tarjeta**, nunca ocultos en `••• Más`.

### 2.3. Bottom Sheets Contextuales y Hojas Móviles de Formulario (`92dvh`)
* **Sheet `••• Más` de la parada (`data-testid="tech-stop-more-sheet"`):**
  * Acciones con objetivo `>= 48px`: `Historial de la máquina` (`btn-machine-history`), `Importar .dex` (`btn-open-dex-audit`), `Otra máquina en esta sede` (`btn-opportunistic-other-machine`, cuando `(isAssigned || isInProgress) && canOpenOpportunistic`) y `Pausar por falta de acceso` (`btn-pause-no-access`, cuando `canPausePendingInfo && !isInProgress`).
* **Sheet `Pausar` Unificado (`data-testid="tech-pause-choice-sheet"`):**
  * Dos tarjetas-botón de `>= 48px`:
    1. `Falta de repuesto` (`data-testid="btn-pause-parts"`, `<VgIcon name="package" />`) → invoca `openPauseModal(incident)`.
    2. `Falta de acceso / bloqueo de sede` (`data-testid="btn-pause-no-access"`, `<VgIcon name="lock" />`) → invoca `openPendingInfoPauseModal(incident)` (solo si `canPausePendingInfo(incident)`).
* **Sheet `Turno` (`data-testid="tech-shift-sheet"`):**
  * Muestra estado actual, contadores `tabular-nums` del día (`effective_formatted`, `meal_break_formatted`), `Pausa comida` / `Reanudar` (`startShift`/`pauseMealShift`/`resumeMealShift`), `Cerrar turno / Relevo` (`openShiftHandoverModal`) y `Mis Horas` (`btn-open-my-hours`).
* **Hojas de consulta vs. Hojas de formulario con borrador (`Q4`, `QA-9`, `QA-14`):**
  * Las hojas de consulta/navegación (`tech-stop-more-sheet`, `tech-pause-choice-sheet`, `tech-shift-sheet`, `TechnicianMachineHistoryModal`, `TechnicianRouteMapModal`, `TechnicianSanitaryQuarantineListModal`, `modal-my-hours`) cierran de inmediato al pulsar cerrar, `Escape` o el backdrop.
  * `ModalDialog.js` incorpora únicamente 2 props opcionales retrocompatibles (`mobileSheet: { type: Boolean, default: false }` y `closeOnEscape: { type: Boolean, default: true }`, `QA-9`) con cero cambios de comportamiento por defecto en Coordinador y Portal de Sede.
  * Las hojas de formulario (`Resolver Avería`, `TechnicianChecklistModal`, `TechnicianReinspectionModal`, `TechnicianSparePartsPauseModal`, `PendingInfoPauseModal`, `TechnicianOpportunisticModal`, modales offline y `.dex` con archivo adjunto) usan `:mobile-sheet="true"` (`.vg-modal-sheet-mobile` en `< 768px`: anclada abajo, `max-height: 92dvh`, cabecera fija, cuerpo `overflow-y: auto; overscroll-behavior: contain;`, pie pegado con CTA `min-height: 48px` + `padding-bottom: calc(14px + env(safe-area-inset-bottom, 0px))`, inputs `>= 16px`, `touch-action: manipulation`) y **bloquean el descarte silencioso tanto al tocar el backdrop (`:close-on-backdrop="!isDirty"`) como al pulsar `Escape` (`:close-on-escape="!isDirty"`) cuando hay datos sucios**, exigiendo confirmación o botón explícito `Cancelar`.
  * **Unicidad de selectores (`QA-14`):** nunca coexisten abiertos `tech-stop-more-sheet` y `tech-pause-choice-sheet`, por lo que `btn-pause-no-access` aparece como máximo una vez en el DOM activo; del mismo modo cada parada `PENDING_INFO` renderiza un único `btn-resume-pending-info`.

---

## 3. Ampliación de `VgIcon.js` (`61` → `66`), Puente `PendingInfoPauseModal.js` y Mapeo de Emojis

### 3.1. Ampliación `VgIcon.js` (`QA-1`)
Se conservan intactos en orden los 61 iconos de M44–M46 (`26` M44 + `33` M45 + `2` M46) y se añaden al final de `VG_ICON_PATHS` **5 iconos lineales** (`viewBox="0 0 24 24"`, `stroke="currentColor"`, `stroke-width="1.5"`, `aria-hidden="true"`, cero hex):
1. `navigation`: flecha/brújula de navegación GPS (`btn-navigate-stop` y navegación diaria).
2. `more-horizontal`: tres puntos horizontales (`btn-stop-more` · `••• Más`).
3. `square`: icono de parada/cierre de turno (`Cerrar turno`).
4. `wifi`: estado de conectividad en línea (`OfflineSyncTrayModal`).
5. `wifi-off`: estado sin conexión (`OfflineSyncTrayModal` y avisos offline).

Total del catálogo: **66 iconos**, actualizando `tests/unit/VgIconTest.mjs` (`M47_ICON_NAMES`, longitud `66`) en el Bloque 1 (`QA-1`).

### 3.2. Puente en `PendingInfoPauseModal.js` (`QA-5`)
* Cada entrada de `PAUSE_REASON_CATEGORIES` añade `vgIcon` (`'building'`, `'map-pin'`, `'zap'`, `'key'`), manteniendo temporalmente `.icon` sin renderizarlo en pantalla hasta M48.
* `PendingInfoPauseModal.js` sustituye `{{ category.icon }}` por `<VgIcon :name="category.vgIcon" size="sm" />` en botones `>= 44px`.
* `TechnicianRouteView.js` (L5321) elimina `{{ category.icon }}` dentro del `<option>` offline dejando texto limpio `{{ category.label }}`.

### 3.3. Mapeo Exacto de Emojis a `<VgIcon>` (`184` ocurrencias → `0`)
* `🔧` / `🧑‍🔧` / `🧰` → `<VgIcon name="wrench" />` / `<VgIcon name="package" />`
* `📍` / `🧭` / `🗺️` / `🚗` → `<VgIcon name="map-pin" />` / `<VgIcon name="navigation" />` / `<VgIcon name="map" />`
* `🏢` / `🛡️` / `📈` / `⏱️` → `<VgIcon name="building" />` / `<VgIcon name="shield-check" />` / `<VgIcon name="trending-up" />` / `<VgIcon name="clock" />`
* `⚠️` / `🚨` / `☣️` / `🌡️` → `<VgIcon name="alert-triangle" />` / `<VgIcon name="thermometer" />`
* `▶️` / `⏸️` / `⏹️` / `🔄` / `⟳` → `<VgIcon name="play" />` / `<VgIcon name="pause-circle" />` / `<VgIcon name="square" />` / `<VgIcon name="refresh-cw" />`
* `🟢` / `🟠` / `🔵` / `🧺` → `<VgIcon name="wifi" />` / `<VgIcon name="wifi-off" />` / `<VgIcon name="refresh-cw" />` / `<VgIcon name="archive" />` (o `clipboard`) + punto semántico CSS; texto plano limpio en `connectionLabel` (`'En línea'`, `'Modo sin conexión'`, `'Sincronizando (N/M)…'`, `QA-2`).
* `✓` / `✅` / `×` / `✕` / `⏳` / `🎉` / `⚖️` / `🔒` / `📄` / `🧾` / `📋` / `💬` / `📞` / `➕` / `📖` / `ℹ️` / `✉️` / `⚡` / `🔑` / `⭐` → `<VgIcon>` (`check`, `check-circle`, `x`, `clock`, `lock`, `file-text`, `clipboard`, `message-square`, `phone`, `plus`, `book-open`, `info`, `mail`, `zap`, `key`, `star`), o *skeleton* / texto neutro sin emojis en `<option>`, `title`, `aria-label` y `confirm()`.

---

## 4. Primitivas CSS Reutilizadas y Clases Nuevas en `public/assets/css/styles.css`

* **Reutilización directa:** `.vg-card`, `.vg-btn*`, `.vg-input`, `.vg-select`, `.vg-textarea`, `.vg-alert*`, `.vg-badge`, `.vg-empty-state*`, `.vg-modal-section`, `.vg-inline-note`, `.vg-sla-contract-*`, `.vg-tech-route-header`, `.vg-tech-route-identity`, `.vg-tech-route-actions`.
* **Clases nuevas del shell móvil Técnico en `styles.css`:**
  * `.vg-tech-shell`: contenedor `max-width: 500px` en móvil con `padding-bottom: calc(80px + env(safe-area-inset-bottom, 0px))` para despejar la barra inferior fija; en `@media (min-width: 768px)` amplía a `max-width: 720px` y `padding-bottom: 24px`.
  * `.vg-tech-bottom-nav`: barra fija inferior (`position: fixed; left: 0; right: 0; bottom: 0; z-index: 80; min-height: 56px; padding-bottom: env(safe-area-inset-bottom, 0px); background: var(--color-surface-card); border-top: 1px solid var(--color-hairline); display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));`). En `@media (min-width: 768px)` pasa a barra superior estática integrada con `.vg-btn-tab` / `.vg-btn-tab-active`.
  * `.vg-tech-filter-strip`: fila flex desplazable horizontal con `min-height: 44px`, `gap: 8px`, `touch-action: manipulation`.
  * `.vg-tech-active-section`: cabecera y contenedor para paradas `IN_PROGRESS` destacadas arriba («En curso ahora»).
  * `.vg-route-card` y `.vg-route-card--active` / `.vg-route-card--critical`: radio `--radius-card` (`12px`), borde `--color-hairline`, acento izquierdo `3px` (`--color-primary` en `IN_PROGRESS`, `--color-urgency-critical` en crítica/Art. II).
  * `.vg-route-card__quick-bar`: fila de utilidades táctiles `min-width: 44px; min-height: 44px; gap: 8px;`.
  * `.vg-bottom-sheet-backdrop` / `.vg-bottom-sheet` / `.vg-modal-sheet-mobile`: hojas móviles (`max-height: 92dvh`, cabecera fija, cuerpo scrolleable `overscroll-behavior: contain`, pie pegado con `safe-area-inset-bottom`, transición `<= 150ms ease-out` suprimida en `prefers-reduced-motion: reduce`).
  * `.vg-skeleton-card` / `.vg-skeleton-line`: marcadores de carga estáticos/suaves con `prefers-reduced-motion: reduce`.
  * Inputs móviles en `.vg-tech-shell` y `.vg-bottom-sheet` (`@media (max-width: 767px)`): `font-size: 16px` en `.vg-input`, `.vg-select` y `.vg-textarea` para impedir zoom automático en iOS Safari.

---

## 5. Inventario Exacto de los 23 Archivos del Grafo Técnico por Bloques (`17` con Deuda Activa + `6` Limpios)

Conteo medido sobre el repositorio antes de iniciar M47: **483 literales hex** y **184 emojis** en **17 archivos activos** (`0` excepciones hex permitidas; rebaja de `CEILING` de `531` a **`<= 48`**).

### 5.1. Bloque 1 — Cáscara Global (`Q1`), Catálogo `VgIcon`, Shell Móvil, `TechnicianRouteView.js`, `OfflineSyncTrayModal.js` y `sw.js`
| Archivo | Hex Iniciales | Emojis Iniciales | Meta M47 |
| :--- | :---: | :---: | :--- |
| `public/assets/js/App.js` | 0 | 0 | Ocultar `.vg-profile-bar` en sesión `TECHNICIAN` autenticada (`isTechnicianAuthenticated`), propagando estado demo a `AppNavbar` y restableciendo `showCredentialsGuide` en logout/switch (`Q1`) |
| `public/assets/js/components/AppNavbar.js` | 0 | 0 | Alojar selector de perfil y credenciales demo para `isTechnicianSession` manteniendo `.vg-navbar__session` en la rama interna y compactación a `360px` con `navbar-offline-queue-badge` (`Q1`, `QA-4`, `QA-15`) |
| `public/assets/js/components/ModalDialog.js` | 0 | 0 | Añadir 2 props opt-in retrocompatibles (`mobileSheet: false`, `closeOnEscape: true`, `QA-9`) sin alterar Coordinador ni Sede |
| `public/assets/js/components/VgIcon.js` | 0 | 0 | Añadir `navigation`, `more-horizontal`, `square`, `wifi`, `wifi-off` (`61` → `66`, `QA-1`) |
| `public/assets/css/styles.css` | — | — | `.vg-tech-shell`, `.vg-tech-bottom-nav`, `.vg-tech-filter-strip`, `.vg-tech-active-section`, `.vg-route-card*`, `.vg-bottom-sheet*`, `.vg-modal-sheet-mobile`, `.vg-skeleton*`, `@media (min-width: 768px)` |
| `public/assets/js/views/TechnicianRouteView.js` | 87 | 63 | `0` hex / `0` emojis + cabecera compacta + 4 destinos inferiores (Furgoneta bajo demanda `Q5`) + «En curso ahora» (`Q6`) + refresco no destructivo (`Q2`) + tarjeta podada + sheets (`••• Más`, `Pausar`, `Turno`, `Q4`) + State A + hojas `92dvh` |
| `public/assets/js/components/OfflineSyncTrayModal.js` | 0 | 7 | `0` hex / `0` emojis + tira compacta `44px` de 1 línea con conexión y antigüedad (`Q3`) + sanitización de `'⚠️ '` / `'🔒 '` (`QA-8`) + `<VgIcon>` en `connectionLabel` (`QA-2`) + guardas L462–469 (`QA-12`) |
| `public/sw.js` | — | — | `CACHE_NAME = 'vendguard-app-shell-v46'` (junto a `OfflinePwaAssetsAndUiGuardTest.mjs` `v46`, `QA-2`) |

### 5.2. Bloque 2 — Los 8 Subcomponentes/Modales con Deuda Hex (`396` hex → `0`, rebaja `CEILING <= 48`)
| Archivo | Hex Iniciales | Emojis Iniciales | Meta M47 |
| :--- | :---: | :---: | :--- |
| `public/assets/js/components/TechnicianPreventiveRouteTab.js` | 77 | 34 | `0` hex / `0` emojis + tarjetas `12px` + `.vg-btn` (`>= 44px`) + modal desgaste M40 en hoja móvil |
| `public/assets/js/components/TechnicianChecklistModal.js` | 72 | 17 | `0` hex / `0` emojis + hoja móvil `92dvh` + temperatura `>= 16px` + alerta térmica Art. II + pie pegado `48px` |
| `public/assets/js/components/TechnicianSparePartsPauseModal.js` | 70 | 6 | `0` hex / `0` emojis + hoja móvil + `.vg-btn` + inputs `>= 16px` |
| `public/assets/js/components/TechnicianResolutionPartsBlock.js` | 68 | 8 | `0` hex / `0` emojis + tokens «Estudio Cálido» + `.vg-btn` + controles `>= 44px` |
| `public/assets/js/views/TechnicianMetricsView.js` | 49 | 5 | `0` hex / `0` emojis + KPIs `tabular-nums` + periodo en `.vg-btn` + CSAT en tokens pastel WCAG AA |
| `public/assets/js/components/TechnicianReinspectionModal.js` | 38 | 8 | `0` hex / `0` emojis + hoja móvil `92dvh` + Art. II |
| `public/assets/js/components/TechnicianMachineHistoryModal.js` | 12 | 4 | `0` hex / `0` emojis + `.vg-modal-section` + `<VgIcon>` |
| `public/assets/js/components/TechnicianRouteMapModal.js` | 10 | 6 | `0` hex / `0` emojis + colores de mapa resueltos desde tokens `--color-chart-*` (`getComputedStyle`) + alineación de `TechnicianRouteMapModalTest.mjs` (`QA-6`) |

*(Al cierre del Bloque 2 se rebaja `CEILING` en `tests/unit/DesignTokenDebtRatchetTest.mjs` de `531` a **`<= 48`** y se actualiza `specs/technical/auditoria_arquitectura_triage.md` §6.)*

### 5.3. Bloque 3 — Los 7 Archivos en `0` Hex con Emojis + Guardas + Documentación + Chromium
| Archivo | Hex Iniciales | Emojis Iniciales | Meta M47 |
| :--- | :---: | :---: | :--- |
| `public/assets/js/components/TechnicianVanStockPanel.js` | 0 | 8 | `0` emojis + KPIs `tabular-nums` + `<VgIcon>` + `.vg-empty-state` |
| `public/assets/js/components/PendingInfoPauseModal.js` | 0 | 6 | `0` emojis en plantilla + `vgIcon` en `PAUSE_REASON_CATEGORIES` (`QA-5`) + hoja móvil |
| `public/assets/js/components/TechnicianServiceSheetBlock.js` | 0 | 4 | `0` emojis + `<VgIcon>` |
| `public/assets/js/components/TechnicianOpportunisticModal.js` | 0 | 3 | `0` emojis + `<VgIcon>` + hoja móvil `92dvh` |
| `public/assets/js/components/TechnicianSanitaryQuarantineListModal.js` | 0 | 3 | `0` emojis + `<VgIcon>` |
| `public/assets/js/components/TechnicianResolutionRefundBlock.js` | 0 | 1 | `0` emojis + `<VgIcon>` |
| `public/assets/js/components/TechnicianSanitaryResolutionBlock.js` | 0 | 1 | `0` emojis + `<VgIcon>` |

### 5.4. Componentes Compartidos ya Limpios (6 archivos — solo verificación de integración)
`TroubleshootingGuideAccordion.js`, `SanitarySpoilageLiftModal.js`, `SanitarySpoilageOfficialActModal.js`, `BatchRecallExecutionModal.js`, `IncidentCommentThreadModal.js` y `ServiceSheetModal.js` (`0` hex, `0` emojis).

---

## 6. Matriz de Guardas, Pruebas Existentes Afectadas y Certificación Chromium

| Suite / Artefacto | Acción en M47 | Motivo / Referencia |
| :--- | :--- | :--- |
| `tests/unit/VgIconTest.mjs` | **Actualizar** en Bloque 1 | Añadir `M47_ICON_NAMES` y elevar conteo exacto `61` → `66` (`QA-1`). |
| `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` | **Actualizar** en Bloque 1 | Actualizar §2.3b a `v46` y §5.4 `connectionLabel` sin emojis (`QA-2`), manteniendo intactas §4.3–4.4 L462–469 (`QA-12`). |
| `tests/unit/TechnicianRouteViewTest.mjs` | **Actualizar** en Bloque 1 | Alinear aserciones visuales legacy L250–253, L295–305 (`QA-3`), L1158 y L1831 (`QA-11`) al shell móvil y añadir pruebas de «En curso ahora», `tech-pending-critical-banner`, barra inferior y sheets. |
| `tests/unit/TechnicianRouteMapModalTest.mjs` | **Actualizar** en Bloque 2 | Alinear L252–256 y L432–434 (`QA-6`, `QA-11`) a colores resueltos desde `--color-chart-*` y leyenda `<VgIcon>` («Estudio Cálido»). |
| `tests/unit/TechnicianMyHoursModalTest.mjs`, `TechnicianSparePartsModalsTest.mjs`, `TechnicianStopCommentsBadgeTest.mjs`, `technician_and_coordinator_synergy.test.mjs`, `OpportunisticFrontendIntegrationTest.mjs` | **Actualizar** en Bloques 1–3 | Alinear exclusivamente aserciones de cadena literal con emojis/hex heredados (`QA-11`: `⏱️ Mis Horas`, `#f8b60f`, `💬`, `⚡ Escalado...`, `🤝 Coincidencia...`, `➕ Otra máquina...`) sin relajar comprobaciones funcionales ni Art. V.4. |
| `tests/unit/DesignTokenDebtRatchetTest.mjs` | **Actualizar** en Bloque 2 | Rebajar `CEILING` de `531` a **`<= 48`** tras limpiar los `483` hex del canal Técnico. |
| `tests/unit/TechnicianMobileZeroEmojiGuardTest.mjs` | **Crear** en Bloque 3 | Certificar `0` emojis ejecutables (`\p{Extended_Pictographic}|★|✕|✓|✗|✘`) y `0` literales hex en los **17 archivos activos** del canal Técnico. |
| `tests/unit/MobileShellLayoutGuardTest.mjs`, `LegacyButtonPaletteRetirementTest.mjs`, `WcagContrastTest.mjs`, `CoordinatorButtonVariantsGuardTest.mjs` | **Mantener en verde** | Verifican contraste WCAG, ausencia de paleta `.btn`, cabecera móvil y variantes (`QA-4`). |
| `tests/integration/RestockerSatLayoutBrowserTest.php` (`RestockerSatLayoutBrowserRunner.mjs`) | **Verificar** en Bloque 3 | Certifica `TechnicianRouteView` real a `360×800` sin overflow y con visibilidad de la tarjeta SAT escalada (`QA-16`). |
| `tests/Support/TechnicianMobileEstudioCalidoLayoutBrowserRunner.mjs` + `tests/integration/TechnicianMobileEstudioCalidoLayoutBrowserTest.php` | **Crear** en Bloque 3 | Certificación Chromium real en `360×800`, `768×1024`, `1280×720` y `1440×900` (State A + Ruta con «En curso ahora» y `tech-pending-critical-banner` + sheets `••• Más` / `Pausar` / `Turno` + `Preventivo` + `Furgoneta` + `Más` + modal `Resolver Avería`), comprobando `0` errores JS, `0` overflow horizontal, `0` emojis en DOM visible (incluyendo `> 4h`/`> 12h`, `QA-8`), `>= 44 px` en controles móviles y primera parada visible en el primer viewport de `360×800`. |
| `php tests/run_all.php` | **Ejecutar al cierre** | Batería completa (unitarias PHP/JS, integración PostgreSQL y E2E/browser) al `100 %` en verde. |
