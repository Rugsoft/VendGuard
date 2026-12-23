# CONTRATO TÉCNICO: REDISEÑO «ESTUDIO CÁLIDO» DEL PORTAL DE SEDE B2B (MÓDULO 46)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)
**Módulo:** 46 · Rediseño Editorial «Estudio Cálido» del Portal de Sede B2B (Oleada 2)
**Especificación Funcional:** [`specs/46-ui-redesign-estudio-calido-site-portal/spec.md`](../46-ui-redesign-estudio-calido-site-portal/spec.md)
**Versión:** 1.4 · Actualizado con Resoluciones `Q1`–`Q8` y Auditoría QA Profunda (`QA-1`–`QA-15`)
**Estado:** Contrato Técnico v1.4 aprobado por el Product Owner el 2026-12-17 · Puerta de Aprobación SDD Fase 2 superada
**Fecha:** Diciembre 2026

---

## 1. Contrato de Cáscara Consolidada, Cabecera Editorial y Estados de Lista (`App.js`, `AppNavbar.js`, `LocationPortalView.js`)

### 1.1. Comportamiento de Cáscara por Estado de Autenticación (`Q1`, `Q6`, `QA-3`, `QA-12`, `QA-13`, `QA-15`)
* **State A (Sede no autenticada):**
  * `App.js` mantiene visibles `AppNavbar.js` y `.vg-profile-bar` para permitir la conmutación entre los 4 perfiles demo (`portal`, `coordinator`, `technician`, `restocker`).
  * `LocationPortalView.js` renderiza la tarjeta de acceso editorial centrada sobre `--color-canvas` (`#f8f7f5`) con `--color-surface-card` (`#ffffff`), borde `1px solid var(--color-hairline)`, radio `--radius-card` (`12px`), emblema `--color-primary` (`#3e5673`), campos `.vg-input` con tipografía monoespaciada tabular para `site-code-input` y `access-code-input`, enlace `link-role-guide-login-sede` con `<VgIcon name="book-open" size="sm" />` y alertas de error con `--color-error-*`.
* **State B (Sede autenticada — `Q1` Opción 1 y `Q6` Opción 1 aprobadas):**
  * `App.js` añade la propiedad computada `isSiteAuthenticated()` (`Boolean(store.isSiteSession && store.state.location !== null)`) y oculta la franja independiente `.vg-profile-bar` cuando `currentView === 'portal' && isSiteAuthenticated`, pasando a `AppNavbar` las props `currentView` y `showCredentialsGuide` junto a los eventos `@switch-view="switchView"` y `@toggle-credentials="showCredentialsGuide = !showCredentialsGuide"`, y desplegando el panel colapsable `.vg-profile-guide` bajo `AppNavbar` cuando `showCredentialsGuide` está activo. Tanto `handleLogout()` como `switchView()` en `App.js` restablecen `this.showCredentialsGuide = false` (`QA-12`).
  * `AppNavbar.js` permanece montado conservando la barra global de progreso `isLoading`, el enlace único `navbar-btn-role-guide` (`/docs/guia_rapida_por_rol_a4.html#guia-sede`) y todas las clases vigiladas por `MobileShellLayoutGuardTest.mjs` (`.vg-navbar__inner`, `.vg-navbar__actions`, `.vg-navbar__session` en la rama interna `v-else-if="user"` y `<span>Salir</span>`, `QA-3`). Cuando `isSiteSession && location`, suprime la píldora duplicada `SEDE-BCN-01` + nombre (ya mostrada en la cabecera de sede inmediatamente debajo) y aloja de forma compacta `profile-credentials-toggle` y `profile-view-select`. Los botones *Ayuda* y *Salir* migran su `height: 32px` inline a la clase CSS `.vg-navbar__action-btn` para permitir el aumento táctil en móvil sin conflicto de especificidad (`QA-13`).
  * **Responsive `<= 640px` en barra consolidada (`Q6`, `QA-13`):** los botones *Ayuda* (`book-open`) y *Credenciales demo* (`key`) se compactan a botones solo icono (`.vg-navbar__compact-label` oculto visualmente bajo `<= 640px`) manteniendo `aria-label`, `title` y objetivo táctil accesible `>= 44px` (`min-width: 44px; min-height: 44px;`), mientras el `<select>` de perfil (`profile-view-select`) y *Salir* mantienen su texto visible.
  * **Continuidad de deep link (`E3`, `QA-15`):** al autenticar con `?site=...&ticket=...`, `openDeepLinkedIncident()` sigue abriendo `IncidentCommentThreadModal` con la barra superior consolidada sin regresiones.
  * **Cabecera editorial de sede (`.vg-location-portal-header`):** tarjeta blanca (`--color-surface-card`), borde `--color-hairline`, radio `--radius-card` (`12px`) que muestra una única vez: badge `site_code`, nombre del centro (`DM Sans`), dirección y contacto con `<VgIcon name="map-pin" size="sm" />`, contrato SLA (`location-portal-sla-tier`) y el botón `Actualizar estado` (`<VgIcon name="refresh-cw" size="sm" />`). Se retira el botón duplicado `btn-role-guide-location` dentro de la ficha al existir el enlace único en barra superior, y en `@media (max-width: 640px)` `.vg-location-portal-header__actions` pasa a fila única flex de ancho completo (`QA-3`).
  * **Barra de 4 secciones (`.vg-location-portal-tabs`):** migra de botones inline a pestañas subrayadas `.vg-btn.vg-btn-tab` / `.vg-btn-tab-active` con `<VgIcon>` (`clipboard`, `shield-check`, `coins`, `clock`). Conserva la clase `.vg-btn` y la fila horizontal desplazable (`overflow-x: auto`, `flex: 0 0 auto; white-space: nowrap`) también en `@media (max-width: 640px)` (`QA-4`) para preservar el primer viewport de `360 × 800 px`.

### 1.2. Manejo de Error al Refrescar y Estado Vacío Accionable (`Q4`, `Q8`, `E1`)
* **Error no destructivo (`Q4`, `E1`):** en `LocationPortalView.js`, cuando falla `loadMachines()` y ya existen máquinas cargadas (`machines.length > 0`), el error se presenta como banner inline `--color-error-*` arriba con botón *Reintentar* sin ocultar el parque ya cargado ni romper un estado vacío de filtro activo (`E1`); el recuadro de error a bloque completo solo se renderiza cuando `machinesError && machines.length === 0`.
* **Estado vacío accionable (`Q8`):** cuando `totalCount > 0` pero `filteredMachines.length === 0`, `.vg-empty-state` ofrece el botón `btn-clear-machines-filter` (*Ver todas*) que ejecuta `setFilter('all')`; cuando `totalCount === 0`, muestra solo el aviso informativo sin botón de filtro.

### 1.3. Integridad de `data-testid` y Eventos de `LocationPortalView.js`
* **Preservados intactos:** `link-role-guide-login-sede`, `location-portal-sla-tier`, `location-portal-tab-history`, `location-portal-survey-notice`, `location-portal-pending-info-alert`, `location-portal-pending-info-action-btn`, `location-portal-incident-sla`, `profile-view-select`, `profile-credentials-toggle`, `navbar-btn-role-guide`.
* **Nuevos botones de estado vacío (`Q8`):** `btn-clear-machines-filter` en `LocationPortalView.js` y `btn-clear-sanitary-filter` en `SiteSanitaryStatusTab.js`.
* **Consolidado (`Q1` / `QA-5`):** `btn-role-guide-location` se retira por duplicidad con `navbar-btn-role-guide`, actualizando `tests/unit/LocationPortalViewTest.php` §3.5 para verificar el enlace de login en `LocationPortalView.js` y `navbar-btn-role-guide` en `AppNavbar.js`.

---

## 2. Contrato Visual de `MachineCard.js` y Prioridad Sanitaria Art. II (`Q5`, `QA-7`, `QA-8`, `QA-13`)

### 2.1. Estructura en 3 Zonas, Radios y Propiedad `cardBorderColor`
* **Contenedor `.vg-machine-card`:** fondo `--color-surface-card` (`#ffffff`), borde `1px solid var(--color-hairline)`, radio `--radius-card` (`12px`), elevación sutil `--shadow-card` en reposo / `--shadow-card-hover` en hover y acento lateral izquierdo de `3px` aplicado **únicamente** cuando la tarjeta requiere atención.
* **Propiedad computada `cardBorderColor` (`QA-7`, `QA-8`, `QA-13`):** se conserva como contrato de API del componente devolviendo **un único token determinista puro `var(--color-...)` por estado** (sin fallbacks hex ni ambigüedad):
  * Cuarentena sanitaria (`isSanitaryQuarantine`), bloqueo por falta de acceso 72 h (`isBlockedNoAccess`) o urgencia `CRITICAL`: **`'var(--color-urgency-critical)'`** (contrato verificado en `MachineCardSanitaryQuarantineTest.mjs` L174).
  * Pausa `PENDING_INFO`: **`'var(--color-warning-text)'`**.
  * Avería en curso ordinaria: **`'var(--color-info-border)'`**.
  * Garantía 48 h (`isUnderWarranty`): **`'var(--color-success-border)'`**.
  * Máquina operativa sin alertas: **`'var(--color-hairline)'`**.
* **Preservación de marcadores de plantilla y aislamiento Art. V.4 (`QA-8`):** se conservan los delimitadores `<!-- Middle: Sanitary Quarantine Banner ... -->` y `<!-- Middle: Incident Status Banner -->` con `v-if="isSanitaryQuarantine"` precediendo a `machine-card-pending-info-banner` y sin referenciar `activeIncident` ni `pendingInfoReason*` dentro del bloque de cuarentena (`MachineCardSanitaryQuarantineTest.mjs` L198–224).
* **Zona 1 — Identidad:** código de máquina (`tabular-nums`), etiqueta de tipo `typeInfo` con `<VgIcon>` en tono neutro (`--color-surface-1`, `--color-ink-secondary`, borde `--color-hairline`) o lavanda suave (`--color-pastel-lavender-*`) — **prohibido pintar en rojo `#fee2e2`/`#dc2626` una máquina de comida perecedera sana** — y ubicación `floor_wing` con `<VgIcon name="map-pin" size="sm" />`.
* **Zona 2 — Bloque único de estado y precedencia estricta (`Q5`, `QA-8`):**
  1. **Cuarentena Sanitaria (`isSanitaryQuarantine`, Art. II):** prevalece siempre arriba; borde y acento lateral `--color-urgency-critical`, banner `--color-error-bg` (`#fceceb`) con `<VgIcon name="thermometer" size="sm" />` y `SANITARY_THERMAL_RISK_LABEL`.
  2. **Coexistencia Cuarentena + Incidencia (`Q5`):**
     * Si `isSanitaryQuarantine && !hasActiveIncident && !isBlockedNoAccess`: **se suprime la píldora verde *"Operativa · Sin averías reportadas"*** mediante `v-else-if="!isSanitaryQuarantine"` en la rama operativa (`Case 3`).
     * Si `isSanitaryQuarantine` coincide con `PENDING_INFO` o avería activa (`hasActiveIncident`): la alerta sanitaria Art. II manda arriba y el bloque secundario del expediente (`vg-machine-secondary-compact`) se muestra en formato compacto debajo para conservar el CTA correspondiente (*Responder al técnico* / *Conversación* / *Reabrir*).
  3. **Pausa de Información (`PENDING_INFO`):** borde y acento `--color-warning-text` (`#785525`), banner `--color-warning-bg` (`#f7efe2`) con `<VgIcon name="pause-circle" size="sm" />` y botón primario `.vg-btn.vg-btn-primary.vg-pending-info-action-btn` (`machine-card-pending-info-reply-btn`).
  4. **Avería en curso (`hasActiveIncident && !isUnderWarranty`):** acento `--color-urgency-critical` solo en urgencia `CRITICAL` o `--color-info-border` en urgencias ordinarias; banner con `IncidentBadge`, aviso oportunista (`machine-card-opportunistic-notice`) con `<VgIcon name="building" size="sm" />` y slot `#incident-sla`.
  5. **Garantía 48 h (`isUnderWarranty`):** acento y banner salvia `--color-success-*` (`#eaf1ea` / `#c2d6c4` / `#35523d`).
  6. **Bloqueo por falta de acceso 72 h (`isBlockedNoAccess`):** acento `--color-urgency-critical` y banner carmesí Art. II (`--color-error-*`) con `<VgIcon name="ban" size="sm" />`.
  7. **Operativa sin averías (`v-else-if="!isSanitaryQuarantine"`):** tarjeta calma en reposo (sin acento lateral), píldora salvia discreta `--color-success-*`.
* **Zona 3 — Acción:** botones exclusivamente `.vg-btn` (`vg-btn-primary` para *Reportar avería*, `vg-btn-secondary` para *Conversación* con contador `tabular-nums` y *Albarán anterior* con `<VgIcon name="file-text" size="sm" />`, `vg-btn-danger-soft` para *Reabrir incidencia*). Todos los `data-testid` actuales (`machine-card-sanitary-quarantine-banner`, `machine-card-pending-info-banner`, `machine-card-pending-info-reply-btn`, `machine-card-opportunistic-notice`, `machine-card-blocked-banner`, `btn-machine-previous-sheet`, `machine-card-comments-badge`, `machine-card-comments-count`) se mantienen idénticos.

---

## 3. Puente `IncidentStatusPermissions.js`, Ampliación `VgIcon.js` (`59` → `61`) y Mapeo de Emojis

### 3.1. Ampliación `VgIcon.js` (`Q2` Opción 1 aprobada, `QA-1`)
* Se conservan intactos en orden los 59 iconos existentes de M44–M45 (`26` M44 + `33` M45).
* Se añaden al final de `VG_ICON_PATHS` **2 iconos lineales** (`viewBox="0 0 24 24"`, `stroke="currentColor"`, `stroke-width="1.5"`, `aria-hidden="true"`, cero hex):
  * `coffee`: icono de taza caliente para máquinas `HOT_DRINKS`.
  * `cup-soda`: icono de vaso frío/dispensador para máquinas `COLD_DRINKS`.
* Total del catálogo: **61 iconos**, actualizando `tests/unit/VgIconTest.mjs` (`M46_ICON_NAMES`, longitud `61`) en el mismo Bloque 1 (`QA-1`).

### 3.2. Puente Aditivo en `public/assets/js/utils/IncidentStatusPermissions.js`
* Se añade `MACHINE_TYPE_VG_ICONS` (`Object.freeze`) para consumo exclusivo de `MachineCard.js` (y futuras oleadas), dejando **intacto** `MACHINE_TYPE_ICONS`:
  * `HOT_DRINKS: 'coffee'`
  * `COLD_DRINKS: 'cup-soda'`
  * `SNACKS: 'package'`
  * `PERISHABLE_FOOD: 'snowflake'`
  * `COMBO: 'layout-grid'`
* Se añade `vgIcon` a cada objeto de `INCIDENT_CATEGORIES`, manteniendo **intacta** la propiedad `.icon` para Oleadas 3–5:
  * `TEMPERATURE_COLD` → `vgIcon: 'snowflake'`
  * `PAYMENT_SYSTEM` → `vgIcon: 'coins'`
  * `PRODUCT_JAM` → `vgIcon: 'alert-triangle'`
  * `ELECTRICAL_OFF` → `vgIcon: 'zap'`
  * `OTHER` → `vgIcon: 'pencil'`

### 3.3. Mapeo Exacto de los 31 Emojis Distintos (62 Ocurrencias Ejecutables)

| Emoji(s) en Grafo Sede | Ocurrencias | Resolución en M46 |
| :--- | :---: | :--- |
| `⚠️`, `🚨` | 7 | `<VgIcon name="alert-triangle" size="sm\|md" />` |
| `🛡️` | 4 | `<VgIcon name="shield-check" size="sm\|md" />` |
| `⏸️` | 4 | `<VgIcon name="pause-circle" size="sm" />` |
| `🔄` | 4 | `<VgIcon name="refresh-cw" size="sm" />` |
| `🖨️` | 4 | `<VgIcon name="printer" size="sm" />` |
| `📄`, `📜` | 4 | `<VgIcon name="file-text" size="sm" />` |
| `🛑`, `⛔`, `🚫` | 5 | `<VgIcon name="ban" size="sm\|md" />` |
| `✅`, `✓` | 4 | `<VgIcon name="check-circle" size="sm" />` / `<VgIcon name="check" size="sm" />` |
| `📖` | 2 | `<VgIcon name="book-open" size="sm" />` |
| `💶` | 2 | `<VgIcon name="coins" size="sm\|md" />` |
| `💬` | 2 | `<VgIcon name="message-square" size="sm" />` |
| `🌡️` | 2 | `<VgIcon name="thermometer" size="sm" />` |
| `🏢` | 2 | `<VgIcon name="building" size="sm" />` |
| `🟢` / `🟡` / `🔴` / `⚪` | 7 | Sustitución por insignia pastel WCAG AA + `<VgIcon>` (`check-circle`, `clock`, `alert-triangle`, `ban`, `pause-circle`, `info` para `SEASONAL_PAUSE`/`DESCONOCIDO` en tono neutro `--color-surface-1`, `QA-12`); texto limpio en `<option>` |
| `📍` | 1 | `<VgIcon name="map-pin" size="sm" />` |
| `📋` | 1 | `<VgIcon name="clipboard" size="sm" />` |
| `🏛️` | 1 | `<VgIcon name="clock" size="sm" />` (pestaña *Histórico y Albaranes*) |
| `⭐`, `★` | 2 | `<VgIcon name="star" size="sm" />` (con `.vg-csat-star--active svg` relleno `fill: currentColor` cuando `value <= rating`, `QA-12`) |
| `🎰` | 1 | `<VgIcon name="layout-grid" size="sm" />` (fallback de `typeInfo`) |
| `ℹ️` | 1 | `<VgIcon name="info" size="sm" />` |
| `🔗` | 1 | `<VgIcon name="eye" size="sm" />` (enlace de seguimiento en `IncidentReportModal.js` L452) |
| `⏱️` | 1 | `<VgIcon name="clock" size="md" />` |

*(En `<option>`, atributos `title` / `aria-label` y mensajes de texto plano, los emojis se eliminan conservando texto claro en español neutro.)*

---

## 4. Primitivas CSS Reutilizadas de M45 y Ajustes en `public/assets/css/styles.css` (`Q6`, `QA-3`, `QA-4`, `QA-11`–`QA-13`)

* **Reutilización directa de primitivas M45:** `.vg-subtab-header`, `.vg-subtab-title`, `.vg-subtab-subtitle`, `.vg-subtab-actions`, `.vg-table-wrap`, `.vg-table`, `.vg-num`, `.vg-empty-state`, `.vg-inline-note`, `.vg-modal-section`, `.vg-textarea`, `.vg-btn-tab` y `.vg-btn-tab-active`.
* **Ajustes específicos de Portal de Sede y barra superior en `styles.css`:**
  * `.vg-navbar__action-btn` (`QA-13`): sustituye el `height: 32px` inline de *Ayuda* y *Salir* en `AppNavbar.js`; en `@media (max-width: 640px)` aplica `min-width: 44px; min-height: 44px;` en sesión de Sede y oculta visualmente `.vg-navbar__compact-label` (`position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0);`, `Q6`).
  * `.vg-location-portal-header`: ficha editorial con borde hairline, radio `var(--radius-card)` (`12px`) y espaciado responsivo sin desbordamiento; en `@media (max-width: 640px)`, `.vg-location-portal-header__actions` pasa a fila única flex de ancho completo para el botón único *Actualizar estado* (`QA-3`).
  * `.vg-location-portal-tabs`: fila única con borde inferior hairline (`border-bottom: 1px solid var(--color-hairline)`), pestañas `.vg-btn.vg-btn-tab` / `.vg-btn-tab-active`. Se retira el override `display: grid` de `@media (max-width: 640px)` (L2645–2659) para conservar `display: flex; flex-wrap: nowrap; overflow-x: auto;` también en `360 px`, preservando la regla `.vg-location-portal-tabs .vg-btn { flex: 0 0 auto; white-space: nowrap; }` validada en `LocationPortalViewTest.mjs` L310–312 (`QA-4`).
  * `.vg-machine-card`, `.vg-machine-card--accent-critical`, `.vg-machine-card--accent-warning`, `.vg-machine-card--accent-info`, `.vg-machine-card--accent-success` y `.vg-machine-secondary-compact`: acento lateral izquierdo de `3px` únicamente cuando aplica estado no operativo y formato compacto cuando coexiste con Cuarentena Art. II (`Q5`).
  * `.vg-csat-star` / `.vg-csat-star--active svg` (`QA-12`): en `SatisfactionSurveyModal.js`, `.vg-csat-star--active svg` aplica `fill: currentColor; color: var(--color-warning-text);` y el `<textarea>` adopta `.vg-textarea` (`border-color: var(--color-ink-muted)` `>= 3:1`).
  * Tabla sanitaria de 7 columnas (`SiteSanitaryStatusTab.js`, `QA-12`): envuelta en `.vg-table-wrap` conservando todas las columnas reglamentarias con scroll horizontal contenido en `<= 640 px` (`0` desbordamiento de página).
  * **Bloque `@media print` para `.vg-cert-printable-container` (`QA-11`):** se añade en `public/assets/css/styles.css` (replicando el patrón de `.vg-picking-sheet` en L205–255) para volver visibles `#printable-sanitary-cert` / `#printable-global-cert` sobre papel blanco A4 al ejecutar `window.print()`, ocultando la barra de acciones/botones de cierre y respetando intactas `service-sheet.css`, `qr-print.css` y `metrics-print.css`.

---

## 5. Inventario Exacto de los 15 Archivos del Grafo del Portal de Sede por Bloques (`12` Exclusivos + `3` Compartidos Limpios)

Conteo medido sobre `re-design-site-portal` (al inicio de M46): **372 literales hex** y **62 emojis ejecutables** (`0` excepciones hex permitidas; rebaja de `CEILING` de `903` a **`<= 531`**). Toda la implementación mantiene **Vue 3 Options API ESM** e incorpora `Q4`/`Q5`/`Q7`/`Q8` dentro del alcance M46 según ratificación del Product Owner (`QA-9`). *(Nota `QA-14`: `PendingInfoPauseModal.js`, importado únicamente por la constante pura `PAUSE_REASON_CATEGORIES`, pertenece a Oleada 3 / M47 y queda fuera de este inventario.)*

### 5.1. Bloque 1 — Cáscara, Acceso State A, Tarjetas `MachineCard`, `VgIcon` (`61`) y Puente
| Archivo | Hex Iniciales | Emojis Ejecutables | Meta M46 |
| :--- | :---: | :---: | :--- |
| `public/assets/js/App.js` | 0 | 0 | Ocultar `.vg-profile-bar` en sesión de Sede autenticada (`isSiteAuthenticated`), propagando estado demo a `AppNavbar` y cerrando `showCredentialsGuide` en `handleLogout()`/`switchView()` (`Q1`, `QA-12`) |
| `public/assets/js/components/AppNavbar.js` | 0 | 0 | Barra superior única sin píldora duplicada en Sede + controles compactos de perfil demo + `.vg-navbar__action-btn` (`>= 44 px` en icono bajo `640 px`, `Q1`, `Q6`, `QA-13`), preservando `MobileShellLayoutGuardTest.mjs` (`QA-3`) |
| `public/assets/css/styles.css` | — | — | `.vg-location-portal-*`, `.vg-navbar__action-btn`, `.vg-navbar__compact-label`, `.vg-machine-card*`, `.vg-csat-star--active` y `@media print` `.vg-cert-printable-container` (`Q6`, `QA-3`, `QA-4`, `QA-11`–`QA-13`) |
| `public/assets/js/components/VgIcon.js` | 0 | 0 | Añadir `coffee` y `cup-soda` (`59` → `61` iconos, `Q2`, `QA-1`) |
| `public/assets/js/utils/IncidentStatusPermissions.js` | — | — | Puente aditivo `MACHINE_TYPE_VG_ICONS` y `vgIcon` (mantiene `.icon` heredado) |
| `public/assets/js/views/LocationPortalView.js` | 51 | 10 | `0` hex / `0` emojis + State A + cabecera única + pestañas subrayadas + error inline (`Q4`, `E1`) + `.vg-empty-state` accionable (`btn-clear-machines-filter`, `Q8`) |
| `public/assets/js/components/MachineCard.js` | 31 | 7 | `0` hex / `0` emojis + 3 zonas + `cardBorderColor` determinista (`QA-7`, `QA-8`, `QA-13`) + corrección falsa alarma `isPerishable` + prioridad `Q5` |
| `public/sw.js` | — | — | `CACHE_NAME = 'vendguard-app-shell-v43'` (junto a `OfflinePwaAssetsAndUiGuardTest.mjs` `v43`, `QA-2`) |

### 5.2. Bloque 2 — Pestañas y Modales con Deuda Hex + `ImagePreview.js` + Impresión A4 + Rebaja del Trinquete
| Archivo | Hex Iniciales | Emojis Ejecutables | Meta M46 |
| :--- | :---: | :---: | :--- |
| `public/assets/js/components/SiteSanitaryStatusTab.js` | 92 | 17 | `0` hex / `0` emojis + KPIs `tabular-nums` + pasteles WCAG AA (`SEASONAL_PAUSE`/`DESCONOCIDO` en tono neutro, `QA-12`) + `vgIcon` + tabla 7 cols en `.vg-table-wrap` + error inline (`Q4`, `E1`) + `.vg-empty-state` accionable (`btn-clear-sanitary-filter`, `Q8`) |
| `public/assets/js/components/SanitaryCertificateModal.js` | 53 | 4 | `0` hex / `0` emojis + cierre `Escape`, *Reintentar* y guarda `E2` (`Q7`, `QA-15`) + preserva `id="printable-sanitary-cert"`, `.vg-cert-printable-container` (`QA-11`), `window.print()` (`QA-6`) |
| `public/assets/js/components/SiteGlobalCertificateModal.js` | 55 | 7 | `0` hex / `0` emojis + cierre `Escape`, *Reintentar* y guarda `E2` (`Q7`, `QA-15`) + preserva `id="printable-global-cert"`, `.vg-cert-printable-container` (`QA-11`), `window.print()` (`QA-6`) |
| `public/assets/js/components/IncidentReportModal.js` | 49 | 5 | `0` hex / `0` emojis + `.vg-modal-section` + consume `vgIcon` + preserva Art. V.5 |
| `public/assets/js/components/ImagePreview.js` | 17 | 0 | `0` hex / `0` emojis + tokens «Estudio Cálido» + preserva previsualización y límites `5 MB` Art. V.5 (`QA-10`) |
| `public/assets/js/components/ReopenTicketModal.js` | 24 | 2 | `0` hex / `0` emojis + `.vg-modal-section` + `.vg-btn` |

*(Al cierre del Bloque 2 se rebaja `CEILING` en `tests/unit/DesignTokenDebtRatchetTest.mjs` de `903` a **`<= 531`** y se actualiza `specs/technical/auditoria_arquitectura_triage.md` §6, `QA-10`.)*

### 5.3. Bloque 3 — Superficies ya en `0` Hex + Guardas + Certificación
| Archivo | Hex Iniciales | Emojis Ejecutables | Meta M46 |
| :--- | :---: | :---: | :--- |
| `public/assets/js/components/LocationRefundsTab.js` | 0 | 3 | `0` hex / `0` emojis + primitivas M45 + error inline preservando datos (`Q4`) + teclado PIN intacto |
| `public/assets/js/components/LocationServiceHistoryTab.js` | 0 | 3 | `0` hex / `0` emojis + primitivas M45 + enlace A4 intacto |
| `public/assets/js/components/SiteMonthlySlaReportModal.js` | 0 | 3 | `0` hex / `0` emojis (preserva `data-testid="report-print"`, `window.print()` y `service-sheet.css` `@media print` A4, `QA-6`) |
| `public/assets/js/components/SatisfactionSurveyModal.js` | 0 | 1 | `0` hex / `0` emojis (`★` → `<VgIcon name="star" />` con `.vg-csat-star--active` + `.vg-textarea`, `QA-12`) |

*(Componentes compartidos ya limpios montados en Sede: `ServiceSheetModal.js` [0 hex, 0 emojis] e `IncidentCommentThreadModal.js` [0 hex, 0 emojis] permanecen sin cambios.)*

---

## 6. Contrato de Preservación de Impresión A4 (`@media print`), Privacidad Art. V.4/V.5 y Resiliencia (`Q4`, `Q7`, `QA-6`, `QA-11`, `QA-15`)

1. **Impresión A4 Intacta sobre el mismo DOM (`window.print()`):**
   * `public/assets/css/service-sheet.css`, `qr-print.css` y `metrics-print.css` no se modifican en M46.
   * `public/assets/css/styles.css` añade el bloque `@media print` para `.vg-cert-printable-container` (patrón `.vg-picking-sheet`, `QA-11`), habilitando impresión A4 limpia en blanco técnico sobre `#printable-sanitary-cert` y `#printable-global-cert` sin botones ni fondos de modal.
   * `SanitaryCertificateModal.js`, `SiteGlobalCertificateModal.js` y `SiteMonthlySlaReportModal.js` imprimen mediante `window.print()` sobre el documento principal (sin `window.open`), preservando obligatoriamente `id="printable-sanitary-cert"`, `id="printable-global-cert"`, `data-testid="report-print"` y los textos de botón A4 (`Imprimir / Guardar PDF (A4)`, `Imprimir Certificado Consolidado (A4)`, `QA-6`).
2. **Accesibilidad y Recuperación de Errores en Certificados (`Q7`, `E2`) y Pestañas (`Q4`, `E1`):**
   * `SanitaryCertificateModal.js` y `SiteGlobalCertificateModal.js` registran escucha `keydown` para `Escape` mientras el modal está abierto (limpiándola en cierre y `beforeUnmount`), ofrecen botón *Reintentar* cuando falla la carga del certificado (`Q7`), e incorporan guarda contra doble petición y descarte de respuestas tardías si se cierra durante `loading === true` (`E2`, `QA-15`).
   * `LocationPortalView.js`, `SiteSanitaryStatusTab.js` y `LocationRefundsTab.js` muestran aviso inline `--color-error-*` con *Reintentar* cuando falla una recarga con datos ya en pantalla, preservando listado y filtros activos (`Q4`, `E1`).
3. **Privacidad Art. V.4 y Seguridad de Carga Art. V.5:**
   * Ningún cambio visual introduce notas internas de taller, teléfonos personales de técnicos ni costes de repuestos en las 4 pestañas, tarjetas ni 6 modales o documentos imprimibles.
   * `IncidentReportModal.js` e `ImagePreview.js` conservan intactas la validación de tamaño (`<= 5 MB`) y formatos gráficos seguros (`.jpg`, `.jpeg`, `.png`, `.webp`).

---

## 7. Matriz de Pruebas de Guardia, Suites Afectadas y Criterios de Certificación (`Q3`, `QA-1`, `QA-2`, `QA-5`, `QA-8`, `QA-10`, `QA-14`, `QA-15`)

| Suite / Guarda | Rol en M46 | Acción Requerida |
| :--- | :--- | :--- |
| `tests/unit/LocationPortalZeroEmojiGuardTest.mjs` *(nueva)* | Certifica `0` emojis (`\p{Extended_Pictographic}\|★\|✕\|✓\|✗\|✘`) en cadenas/plantillas ejecutables de los **12 archivos exclusivos** de Sede (incluyendo `ImagePreview.js`, `QA-10`; excluyendo explícitamente `PendingInfoPauseModal.js`, `QA-14`) y prohíbe consumir `.icon` / `MACHINE_TYPE_ICONS`. | Crear en Bloque 3 |
| `tests/unit/VgIconTest.mjs` | Valida el catálogo `VgIcon.js` (conteo exacto, orden de cabeceras y sintaxis SVG). | Actualizar en Bloque 1 (`59` → `61` iconos, añadiendo `M46_ICON_NAMES`, `QA-1`) |
| `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` | Verifica caché PWA en `public/sw.js` (L155–156). | Actualizar aserción `2.3b` de `v42` a `v43` en Bloque 1 (`QA-2`) |
| `tests/unit/DesignTokenDebtRatchetTest.mjs` | Congela deuda cromática global del frontend. | Rebajar `CEILING` de `903` a **`<= 531`** en Bloque 2 (`QA-10`) |
| `tests/unit/MobileShellLayoutGuardTest.mjs` | Valida clases de cáscara móvil en `App.js`, `AppNavbar.js` y `styles.css`. | Verificar verde sin modificaciones al mantener las clases de `AppNavbar.js` (`QA-3`) |
| `tests/unit/LegacyButtonPaletteRetirementTest.mjs` y `WcagContrastTest.mjs` | Impiden clases `.btn` heredadas y validan contraste AA (`>= 4,5:1`) / bordes (`>= 3,0:1`, incluido `.vg-textarea`). | Mantener en verde (`QA-7`, `QA-12`) |
| `tests/unit/IncidentStatusPermissionsUtilTest.mjs` | Valida espejo frontend de estados, tipos de máquina y categorías. | Ampliación aditiva para `MACHINE_TYPE_VG_ICONS` y `vgIcon`, manteniendo intactos L307–311 y L368 |
| `tests/unit/MachineCardSanitaryQuarantineTest.mjs` | Valida prioridad sanitaria Art. II y aislamiento Art. V.4 en `MachineCard.js`. | Mantener intactos L174 (`'var(--color-urgency-critical)'`) y L198–224; actualizar únicamente L180 (`'var(--color-hairline)'`) y añadir prueba `Q5` (`QA-8`) |
| `tests/unit/LocationPortalViewTest.php` / `.mjs`, `LocationPortalPendingInfoBannerTest.mjs`, `SiteSanitaryComponentsTest.mjs`, `tests/frontend/site_service_history_tab.test.mjs` | Validan Portal de Sede, tarjetas, `PENDING_INFO`, semáforos e histórico SLA (`QA-5`). | Actualizar únicamente literales visuales legacy (`--radius-card`, `cardBorderColor`, `vgIcon`, enlace único `navbar-btn-role-guide`, emojis sustituidos por `<VgIcon>`) + añadir cobertura `Q4`/`Q5`/`Q7`/`Q8`/`E1`/`E2` sin relajar aserciones funcionales ni Art. V.4 |
| `tests/Support/SitePortalEstudioCalidoLayoutBrowserRunner.mjs` + `tests/integration/SitePortalEstudioCalidoLayoutBrowserTest.php` *(nuevas, `Q3`, `QA-15`)* | Certifican Login State A + 4 pestañas + modales + `E1`–`E4` (deep link `?site=&ticket=`, `refund-pin-modal` en `360 × 800 px`, aviso error `> 5 MB` Art. V.5, `Escape` en certificados) en `1440×900`, `1280×720`, `768×1024` y `360×800` (`0` errores JS, `0` overflow, `0` emojis en DOM visible). | Crear y ejecutar en Bloque 3 (preservando intacto `SiteServiceHistoryLayoutBrowserTest.php`) |
| `php tests/run_all.php` | Batería global PHP + JS + integración PostgreSQL. | 100 % en verde antes de PR a `new-design` |
