# Hallazgos · Pruebas manuales de navegador (UI/visual) — Módulo 50 · rama `re-design-polish-audit`

- **Módulo:** 50 · Consolidación transversal «Estudio Cálido», deuda cromática cero y auditoría final WCAG 2.1 AA
- **Especificación:** [`spec.md`](../specs/50-ui-redesign-estudio-calido-polish-audit/spec.md) (v1.1)
- **Contrato técnico:** [`ui_redesign_estudio_calido_polish_audit_contract.md`](../specs/technical/ui_redesign_estudio_calido_polish_audit_contract.md)
- **Sistema de diseño:** [`design.md`](design.md)
- **Fecha de la corrida:** 2026-12-22
- **Rama:** `re-design-polish-audit`
- **HEAD de la corrida:** `75da0bce` · `docs(m50): resolve audit observations and track roadmap`
- **Entorno:** app local `http://127.0.0.1:8000/` (servidor PHP de desarrollo) contra PostgreSQL local, base `vendguard_battery`, con semillas de demo (`seed_demo_history.php`, `seed_demo_map.php`).
- **Alcance:** QA manual e interactivo con Chromium real vía CDP en `1440 × 900 px` y `360 × 800 px`, con eventos reales de ratón y teclado: Login (4 perfiles), Portal de Sede, Coordinación (las 14 pestañas + modal de detalle + drawer móvil), Técnico, Reponedor, QR público (estados `ACTIVE_INCIDENT`, `UNDER_WARRANTY`, `CAN_REPORT`, confirmación y bloque de reintegro), seguimiento público (`PublicRefundTrackingView`), banner offline y envío real de aviso en `VEND-1001`.
- **Naturaleza:** acta de verificación manual sobre la aplicación ensamblada. No sustituye las suites automatizadas del M50 ni la matriz de trazabilidad. Las pruebas automáticas de la rama (`php tests/run_all.php`: 503 suites / 20 865 aserciones; runner Chromium 164/164) se cerraron antes de esta corrida con árbol limpio y no se reejecutaron aquí.
- **Árbol:** esta corrida **no modificó código**. El envío real de demo creó la incidencia `#INC-2026-S4PK` (con solicitud de reintegro) sobre `VEND-1001` en la base local `vendguard_battery` (ver §5).
- **Evidencias:** capturas PNG y volcados JSON en `C:\Users\Friki\AppData\Local\Temp\opencode\vg-qa\out` (`phase-a.json` … `phase-j.json`, `d*.png`, `m*.png`). Directorio temporal fuera del repositorio.
- **Estado:** **H-50-QA-01** (2026-12-24, opt-in *fail-closed*), **H-50-QA-02**, **H-50-QA-03**, **H-50-QA-04**, **H-50-QA-05**, **H-50-QA-06**, **H-50-QA-07**, **H-50-QA-08**, **H-50-QA-09**, **H-50-QA-10** y **H-50-QA-11** quedan **Corregidos**; ver §7 y la enmienda `H-50-QA-01` en `specs/technical/chat_assistant_contracts.md`.

> Se registran **11 hallazgos agrupados** (3 de prioridad alta, 6 de prioridad media/media-alta y 2 de prioridad baja/mixta). Ninguno impide operar el flujo principal ni pierde datos. Los tres de mayor impacto son: el asistente de chat no carga (webhook externo 404), la bandeja de Triaje de Coordinación muestra «Ubicación no especificada» en todas las filas por un campo ausente en la API, y el modal de detalle de Coordinación no gestiona el foco del teclado.

---

## 1. Resumen ejecutivo

| Orden | ID | Prioridad | Hallazgo | Estado |
|---:|---|---|---|---|
| 1 | **H-50-QA-01** | **Alta** | Asistente de chat caído en Técnico y Coordinación (webhook n8n 404 + consola sucia) | **Corregido (2026-12-24)** |
| 2 | **H-50-QA-02** | **Alta** | Coordinación > Triaje muestra «Ubicación no especificada» en todas las filas (API omite `floor_wing`) | **Corregido (2026-12-23)** |
| 3 | **H-50-QA-03** | **Alta** | Modal «Ver detalle» de Coordinación no mueve, atrapa ni restaura el foco | **Corregido (2026-12-23)** |
| 4 | **H-50-QA-04** | **Media-alta** | Encabezados ausentes o con saltos de nivel en estados reales (QR, confirmación, login Coordinador, Técnico, Coordinación, Portal) | **Corregido (2026-12-23)** |
| 5 | **H-50-QA-05** | **Media** | Técnico: doble banner de prioridad sanitaria contradictorio | **Corregido (2026-12-23)** |
| 6 | **H-50-QA-06** | **Media** | Técnico desktop: filtros de ruta recortados sin indicador de desplazamiento | **Corregido (2026-12-23)** |
| 7 | **H-50-QA-07** | **Media** | Login de Coordinador móvil incumple `16px` / `44px` en campos y botón | **Corregido (2026-12-23)** |
| 8 | **H-50-QA-08** | **Media** | Drawer de navegación de Coordinación en móvil no mueve el foco al panel | **Corregido (2026-12-23)** |
| 9 | **H-50-QA-09** | **Media** | Controles sin nombre accesible en pestañas de Coordinación y modal de detalle | **Corregido (2026-12-23)** |
| 10 | **H-50-QA-10** | **Media-baja** | Pestañas de Coordinación: recortes de texto, huecos, bajo contraste de bordes y estilos heredados | **Corregido (2026-12-23)** |
| 11 | **H-50-QA-11** | **Baja** | Detalles varios: transiciones con `prefers-reduced-motion`, foco tras login fallido, hover≈activo en sidebar y dato demo de máquina | **Corregido (2026-12-23)** |

**Lectura de prioridades:** Alta = funcionalidad visible rota, dato operativo ausente en una vista principal o barrera de accesibilidad crítica; Media/Media-alta = incumplimiento del contrato M50 o defecto claro de uso; Media-baja = pulido visual/deuda; Baja = consistencia menor o dato de semilla.

---

## 2. Metodología

1. Se verificó la app en `http://127.0.0.1:8000/` y los estados reales de máquina vía `GET /api/qr/scan/{code}`: `VEND-0101` (`ACTIVE_INCIDENT`), `VEND-0301` (`UNDER_WARRANTY`), `VEND-0601` y `VEND-0801` (`CAN_REPORT`), `VEND-1001` (`CAN_REPORT`, usado para el envío real).
2. Se lanzó Chromium headless por CDP con contextos aislados y emulación de viewport/dispositivo (`1440 × 900` escritorio y `360 × 800` móvil), con `Input.dispatchMouseEvent` / `Input.insertText` para interacción real.
3. Se recorrieron las 7 superficies del M50 y estados secundarios: login por rol y credenciales inválidas, QR válido/inválido/sin sede, seguimiento inválido y real, Portal de Sede (4 pestañas), Técnico (ruta, filtros, hoja «Más», móvil), Reponedor, Coordinación (14 pestañas + modal de detalle + drawer móvil + foco por `Tab`), y banner de red cortando las peticiones a `/api/*`.
4. Para cada pantalla se auditó en DOM: `overflowPx`, número de `<main>`, presencia de `<h1>` y saltos de encabezado, controles sin nombre accesible, contraste de texto y bordes, objetivos táctiles `< 44px`, amputaciones (`clipped`), barras fijas, consola y red.
5. El envío real se hizo en `VEND-1001` (sede WTC Almeda Park Cornellà): categoría «Fallo en medios de pago», descripción ≥ 5 caracteres, solicitud de reintegro 1,50 € por `EN_MANO_SEDE`. Se capturó ticket, PIN y enlace de seguimiento, y se recorrió el seguimiento en escritorio y móvil.
6. **Nota de arnés:** la emulación `Network.emulateNetworkConditions` de CDP no bloqueó `fetch` servido por el Service Worker; el estado offline real se forzó con `Network.setBlockedURLs(['*/api/*'])`. El primer intento de abrir el drawer móvil de Coordinación pulsó el botón X de la sidebar fuera de pantalla (artefacto del script); se repitió con el botón hamburguesa visible y funcionó (ver H-50-QA-08). La captura `fullPage` del formulario QR mostraba el header sticky superpuesto; en viewport real el header no solapa contenido (`overlap: false`), por lo que no se reporta.

---

## 3. Hallazgos detallados

### H-50-QA-01 · Alta · Corregido (2026-12-24) · Asistente de chat caído en Técnico y Coordinación

- **Superficie:** Técnico (`/?tech=1`) y Coordinación (login de coordinación). Autenticado en ambos.
- **Síntoma:** el widget del asistente no aparece. En consola: `Failed to load resource: net::ERR_FAILED` contra `https://rugsoft.app.n8n.cloud/webhook/a6c77576-7554-4138-8605-ea2f72c0505e/chat` y warning `VendGuard: el asistente no está disponible (webhook inalcanzable o CORS bloqueado).`
- **Comprobación externa:** `curl -X POST` al mismo webhook devolvió **HTTP 404** (0,47 s).
- **Referencias:** `public/assets/js/config/chatAssistant.js`; `public/assets/js/utils/n8nChat.js`; `specs/technical/chat_assistant_contracts.md` §4.2.
- **Causa:** `CHAT_ASSISTANT_DEFAULTS` nacía con `enabled: true` y una URL de webhook de tenant fija e inactiva, por lo que `probeChatWebhook()` fallaba en cada sesión de Coordinación y Técnico.
- **Corrección (opt-in / *fail-closed*):** `CHAT_ASSISTANT_DEFAULTS` pasa a `enabled: false` y `webhookUrl: ''` (se retira la URL de `n8n.cloud` del repositorio). `resolveChatAssistantConfig()` solo activa el asistente cuando `window.VENDGUARD_CHAT_CONFIG` declara explícitamente `enabled: true` y una `webhookUrl` `https://` válida; en caso contrario `mountChatWidget()` desmonta y sale en silencio (`0` peticiones de red, `0` errores y `0` warnings en consola).
- **Evidencia:** `phase-c.json` (`technician.errors`, `coordinator.landing.errors`), `phase-d.json` (`chatWidget`), `phase-a.json` (`loginDesktop`). Capturas `d20-tech-route-desktop.png`, `d21-restocker-desktop.png` (sin widget).

### H-50-QA-02 · Alta · Corregido (2026-12-23) · Coordinación > Triaje muestra «Ubicación no especificada» en todas las filas

- **Superficie:** Coordinación > Triaje y Avisos (escritorio y móvil).
- **Síntoma:** la segunda línea de la columna «Sede» muestra `Ubicación no especificada` en todas las filas, aunque la máquina sí tiene planta/ala: el modal de detalle del mismo aviso muestra `Ubicación física: Planta 0 - Accés Visitants` (`INC-MAPA-08`), y el técnico/QR muestran `Planta Baja - Urgencias` para `VEND-0101`.
- **Causa observada:**
  - `GET /api/coordinator/incidents` no devuelve `floor_wing` (claves del ítem revisadas; solo `location_id`, `location_name`, `location_site_code`, `machine_code`, `machine_model`, `machine_type`, etc.).
  - `Incident::toArray()` (`src/Core/Domain/Model/Incident.php:1299-1367`) no incluye `machineFloorWing`, aunque el modelo lo hidrata (`Incident.php:125, 448-449, 715`) y el repositorio ya selecciona `m.floor_wing AS machine_floor_wing` (`src/Infrastructure/Repository/PdoIncidentRepository.php:699, 868, 908`).
  - La plantilla lee `{{ inc.floor_wing || 'Ubicación no especificada' }}` (`public/assets/js/views/CoordinatorDashboardView.js:3139`); como el listado no trae `floor_wing`, siempre cae al fallback.
  - El modal usa otro DTO que sí expone el dato (`CoordinatorIncidentDetailService.php:456` → `location.floor_zone`).
- **Impacto:** la vista principal de triaje pierde la ubicación física de la máquina en la bandeja; el coordinador debe abrir el detalle para verla.
- **Evidencia:** `phase-f.json` (`apiIncidentShape`, `modalA11y.modalInfo.rowLocation` / `locs`), `phase-d.json` (`apiIncidentShape`). Reproducción: iniciar sesión como coordinador y comparar la fila de `#INC-MAPA-08` con su modal «Ver detalle».

### H-50-QA-03 · Alta · Corregido (2026-12-23) · Modal «Ver detalle» de Coordinación no gestiona el foco

- **Superficie:** Coordinación > Triaje > botón «Ver detalle» (modal `CoordinatorIncidentDetailModal`), escritorio y móvil.
- **Síntoma:** al abrir el modal, `document.activeElement` sigue siendo el botón «Ver detalle» de la fila, **detrás** del backdrop (`focusInsideModal: false`). Al pulsar `Tab` 8 veces, el foco recorre controles de la tabla de fondo (botones «Imprimir etiqueta QR», «Descartar incidencia», contador de comentarios, «Ver detalle» de otras filas), todos fuera del diálogo. Al cerrar con `Escape`, el foco termina en `btn-print-qr` (no vuelve al disparador).
- **Lo que sí funciona:** el contenedor tiene `role="dialog"`, `aria-modal="true"`, `aria-labelledby="incident-detail-title"` (apunta a `#INC-MAPA-08`) y `tabindex="-1"`; `Escape` cierra el modal.
- **Referencias:** `public/assets/js/components/CoordinatorIncidentDetailModal.js:1703-1720` (markup), `watch isOpen` 855-866 y `handleOpenState` 877-900 (solo alterna `body.style.overflow` y listener de `keydown`; no hay `focus()` inicial, trampa de foco ni restauración al cerrar).
- **Impacto:** usuarios de teclado y lectores de pantalla pueden activar controles del fondo con el modal abierto; incumple el patrón de diálogo modal y `EARS-05.3` (foco visible/operable).
- **Evidencia:** `phase-f.json` (`modalA11y.modalInfo`, `modalA11y.tabs`, `modalA11y.afterEsc`); `phase-d.json` (`coordDetailModal`). Captura `d32-coord-detail-modal.png`.

### H-50-QA-04 · Media-alta · Corregido (2026-12-23) · Encabezados ausentes o con saltos de nivel en estados reales

- **Superficie y detalle:**
  1. **QR `ACTIVE_INCIDENT`** (`?qr=VEND-0101&site=SEDE-BCN-01`) y **QR `UNDER_WARRANTY`** (`?qr=VEND-0301&site=SEDE-BCN-01`): sin `<h1>`; el primer encabezado es `<h3>` («Esta máquina ya tiene un aviso abierto» / «Máquina reparada recientemente») → salto `0→3`, en escritorio y móvil. En cambio `CAN_REPORT` sí tiene `<h1>Notificar Avería o Incidencia</h1>`. Referencias: `public/assets/js/views/QrReportView.js` ~794 (`h3.qr-active-title`) y ~911 (`h3.qr-warranty-title`), ~831 (`h4`).
  2. **Confirmación de aviso con reintegro** (`VEND-1001`, `#INC-2026-S4PK`): `<h1>¡Aviso Registrado con Éxito!</h1>` seguido de `<h3>Resguardo de tu solicitud de devolución</h3>` → salto `1→3`, en escritorio y móvil.
  3. **Login de Coordinador** (antes de autenticar): `<h2>Panel de Coordinación</h2>` sin `<h1>` → salto `0→2`, en escritorio y móvil. Referencia: `public/assets/js/views/CoordinatorDashboardView.js:2316`.
  4. **Técnico** (`Jordi Técnico Ruta BCN`): `<h1>` → títulos de máquina en `<h3>` («Sanden Vendo G-Drink», «Bianchi Gaia Espresso») → salto `1→3`, en escritorio y móvil.
  5. **Coordinación:** Mapa Territorial `1→5` («Mapa Territorial de Averías» es `H5`); Administración `1→3` («Gestión y Catálogo de Sedes»); Ausencias `1→3` («Gestión de Ausencias y Turnos»).
  6. **Portal de Sede > Histórico y Albaranes (móvil):** `H1` → `H3` «Histórico de actuaciones y SLA» → salto `1→3`.
- **Requisito M50:** `EARS-02.4` y `EARS-05.3` (un `<h1>` semántico visible por superficie, sin saltos de nivel); el runner actual no recorre estos estados reales (`VEND-0101`/`VEND-0301`, confirmación, login Coordinador, Histórico móvil, Mapa/Administración/Ausencias), por lo que no lo detecta.
- **Evidencia:** `phase-a.json` (`qrValidDesktop`, `qrMobile`), `phase-b.json` (`qrWarranty`), `phase-d.json` (`qrActiveDesktop`, `qrActiveMobile`, `qrWarrantyMobile`, `coordLogin`, `qrSubmit`), `phase-e.json` (`coordMobileLogin`), `phase-c.json` (`coordinator.tabs`), `phase-f.json` (`siteHistoryMobile`), `phase-g.json` (`auditAdmin`). Capturas `d30-qr-active-incident-desktop.png`, `m30-qr-active-mobile.png`, `m31-qr-warranty-mobile.png`, `d40-qr-confirmation-desktop.png`.

### H-50-QA-05 · Media · Corregido (2026-12-23) · Técnico: doble banner de prioridad sanitaria contradictorio

- **Superficie:** Técnico autenticado (`jordi.ruta@vendguard.internal`), escritorio y móvil.
- **Síntoma:** se muestran dos avisos simultáneos por la misma incidencia crítica (`INC-MAPA-01`):
  - Banner ámbar: «Prioridad sanitaria en otra sede (Art. II) — Tienes 1 parada(s) crítica(s) esperando (1 de comida perecedera)».
  - Banner rojo: «1 parada(s) crítica(s) pendiente(s) en tu ruta — Ir a la parada».
  «en otra sede» y «en tu ruta» se contradicen; el conteo y el destino son el mismo.
- **Referencias:** `public/assets/js/views/TechnicianRouteView.js:4844-4846` y `4888`.
- **Impacto:** ruido visual y mensaje contradictorio en la pantalla operativa del técnico; riesgo de interpretar que hay dos incidencias distintas.
- **Causa:** `pendingCriticalSummary` sumaba todas las paradas de `pending_critical_stops_other_locations`; con destino 0 el backend incluye las paradas críticas de la propia ruta, que ya anuncia el banner rojo `tech-pending-critical-banner`.
- **Corrección:** `TechnicianRouteView.pendingCriticalSummary` excluye las paradas cuyo `incident_id`/`id` ya está en `incidents`; el aviso ámbar «en otra sede» solo cuenta las que no están en la ruta.
- **Evidencia:** `phase-c.json` (`technician.text`), captura `d20-tech-route-desktop.png`, `m34-tech-route-mobile.png`.

### H-50-QA-06 · Media · Corregido (2026-12-23) · Técnico desktop: filtros de ruta recortados sin indicador de desplazamiento

- **Superficie:** Técnico autenticado, escritorio `1440 × 900`.
- **Síntoma:** la barra `.vg-tech-filter-strip` mide `696 px` de ancho visible con `897 px` de contenido; «Repuestos (0)» queda cortado a mitad y «En espera (0)» oculto. Tiene `overflow-x: auto`, pero `scrollbarH: 0` (barra superpuesta no visible) y no hay degradado ni flecha que indique que se puede desplazar.
- **Contexto medido:** el shell `.vg-tech-shell.vg-technician-route` está limitado a `max-width: 720px` (contenido centrado en 1440), por lo que la barra queda angosta. En móvil `360 px` también hay scroll horizontal (`scrollWidth 897` vs `clientWidth 336`), correctamente desplazable por gesto.
- **Referencias:** `public/assets/js/views/TechnicianRouteView.js:4745-4758`; `public/assets/css/styles.css:4708-4717` (`.vg-tech-filter-strip`).
- **Impacto:** en escritorio los filtros «Repuestos» y «En espera» no se ven y no hay pista de que existan; el usuario puede creer que la ruta solo tiene tres filtros.
- **Causa:** `.vg-tech-filter-strip` mantenía una sola fila con `overflow-x: auto` y `white-space: nowrap` también en escritorio; con el shell limitado a `720px`, los siete controles (acciones y filtros) superaban el ancho visible (`897px` frente a `696px`) y la barra de desplazamiento superpuesta no se veía.
- **Corrección:** en `@media (min-width: 768px)` la tira usa `flex-wrap: wrap`, `overflow-x: visible` y `white-space: normal`: los controles se reparten en dos filas y todos los filtros quedan visibles sin recorte ni scroll horizontal. En móvil se conserva la tira desplazable por gesto.
- **Evidencia:** `phase-i` (medición directa: `scrollWidth 897`, `clientWidth 696`, botones `Repuestos`/`En espera` con `clippedRight: true`), `phase-d.json` (`techMobile.filterStrip`), captura `d20-tech-route-desktop.png`.

### H-50-QA-07 · Media · Corregido (2026-12-23) · Login de Coordinador móvil incumple `16px` / `44px`

- **Superficie:** Login de Coordinador a `360 × 800` (seleccionando «2. Coordinador» en el selector de perfil).
- **Síntoma:** `#coord-email` y `#coord-password` miden `278 × 35 px` con `font-size: 14px`; el botón «Entrar al panel de triaje» mide `40 px` de alto. El login del Portal sí cumple (`#site-code-input`/`#access-code-input` a `16px`/`44px`; `select[data-testid=profile-view-select]` a `16px`/`44px`).
- **Referencias:** `public/assets/js/views/CoordinatorDashboardView.js:2342-2360` (estilos del formulario de login de Coordinación).
- **Requisito M50:** `EARS-03.1`, `EARS-03.2`, `EARS-05.3` y `D3` (campos móviles a `16px` y `min-height: 44px` para evitar auto-zoom en iOS y cumplir ergonomía táctil).
- **Causa:** los campos `.vg-input` heredaban `14px` de `.vg-input` con altura resultante de `35px`, y el botón `.vg-btn-lg` usaba `--control-height-lg: 40px`; el login de Coordinación no tenía regla táctil móvil propia.
- **Corrección:** la tarjeta de login usa `.vg-coord-login` y el botón de envío `.vg-coord-login__submit`. En `styles.css`, ambos campos y el botón declaran `min-height: 44px`, y bajo `@media (max-width: 767px)` los campos usan `font-size: 16px`.
- **Evidencia:** `phase-e.json` (`coordMobileLogin.audit.smallTargets`), `phase-f.json` (`coordLoginMobile`: email/pass `h:35, fs:14`, botón `h:40`), captura `m43-coord-login-mobile.png`.

### H-50-QA-08 · Media · Corregido (2026-12-23) · Drawer de navegación de Coordinación en móvil no mueve el foco al panel

- **Superficie:** Coordinación autenticada en móvil `360 × 800`, botón hamburguesa de la topbar.
- **Síntoma:** al pulsar el botón «Abrir menú de navegación» (visible y clicable: `44 × 44 px`, sin superposición) el drawer sí se abre (`#coord-sidebar` pasa a `left: 0`, `aria-expanded="true"`, backdrop visible, `body.overflow: hidden`), pero el foco permanece en el botón hamburguesa de la topbar, que queda detrás del backdrop (z-index 50) y del drawer (z-index 60). No se mueve el foco al panel ni se advierte trampa de foco dentro del drawer.
- **Lo que sí funciona:** abrir/cerrar drawer, navegar con clic real a «Reintegros» y «Administración» (cambia la pestaña, cierra el drawer, deja la sidebar en `left: -290`, foco al `<h1>` de la página), backdrop y bloqueo de scroll.
- **Referencias:** `public/assets/js/views/CoordinatorDashboardView.js:780-860` (`openMobileDrawer`, `closeMobileDrawer`, `selectSidebarTab`); el foco solo se restaura al trigger al cerrar con Escape/backdrop, pero no se mueve al abrir.
- **Causa:** `openMobileDrawer` no enfocaba el panel y el foco quedaba en el botón hamburguesa, tapado por el overlay; el listener de `keydown` solo atendía `Escape` y no confinaba `Tab` dentro del cajón.
- **Corrección:** el `<aside id="coord-sidebar">` declara `tabindex="-1"`; `openMobileDrawer` llama a `focusDrawerPanel()` en `$nextTick`; `handleSidebarKeydown` atiende `Tab` y `Shift+Tab` ciclando sobre los enfocables visibles del cajón (`getDrawerFocusableElements`), y mantiene `Escape` con retorno de foco al disparador. `.vg-sidebar:focus` no pinta contorno en el panel.
- **Impacto:** usuario de teclado/lector de pantalla que abre el menú sigue con el foco en un control tapado por el overlay; el siguiente `Tab` puede recorrer la página de fondo.
- **Evidencia:** `phase-g.json` (`drawer.afterOpen`: `focusInDrawer: false`, `activeLabel: "Abrir menú de navegación"`, `drawer.afterClick`, `drawer.afterAdmin`). Capturas `m52-coord-drawer-open-real.png`, `m53-coord-reintegros-mobile.png`, `m54-coord-admin-mobile.png`.

### H-50-QA-09 · Media · Corregido (2026-12-23) · Controles sin nombre accesible en pestañas de Coordinación y modal de detalle

- **Superficie y controles detectados (sin `<label>`, `aria-label` ni `aria-labelledby`):**
  - **Reintegros** (escritorio y móvil): `select[data-testid=refund-status-filter]` y `input[data-testid=refund-search]`.
  - **Catálogo y Taller:** `spare-parts-search-input`, `spare-parts-category-filter`, `spare-parts-model-filter`.
  - **Métricas y BI:** `<select>` de periodo («Ventana de Análisis»).
  - **Administración:** `input.form-control` («Buscar sede o dirección…») y `select.form-select.form-select-sm` («Todas las Sedes / Solo Sedes Activas / …»).
  - **Modal de detalle de incidencia:** `textarea[data-testid=comment-input]` (solo placeholder «Escribir comentario o nota técnica…»).
- **Requisito M50:** `CA-03` y `EARS-05.3` (`0` controles sin nombre accesible en las 7 superficies).
- **Causa:** los campos y selectores solo tenían placeholder o texto visual cercano; los `<label>` de Administración y Métricas no estaban asociados con `for`/`id`, y el textarea del modal solo tenía placeholder.
- **Corrección:** Reintegros y Catálogo y Taller reciben `aria-label` descriptivo en sus filtros y buscadores. En Métricas y BI, el `<label>` «Período:» se asocia con `for="coordinator-metrics-period"` al `<select id="coordinator-metrics-period">`, y los dos campos de fecha del rango personalizado reciben `aria-label`. En Administración, el buscador usa `id="admin-location-search"` + `aria-label`, y «Estado:» se asocia con `for`/`id="admin-locations-status-filter"`. El textarea de comentario del modal recibe `aria-label="Escribir comentario o nota técnica"`.
- **Impacto:** lectores de pantalla anuncian controles genéricos («cuadro de edición», «lista desplegable») sin propósito; además estos controles quedaron fuera del alcance de la auditoría automatizada actual.
- **Evidencia:** `phase-c.json` (`coordinator.tabs[].audit.unnamed`), `phase-g.json` (`auditReintegros.unnamed`, `auditAdmin.unnamed`), `phase-d.json` (`coordDetailModal.audit.unnamed`), `phase-e.json` (`coordMobileModal.audit.unnamed`).

### H-50-QA-10 · Media-baja · Corregido (2026-12-23) · Pestañas de Coordinación: recortes, huecos, bajo contraste de bordes y estilos heredados

- **Superficie:** Coordinación, pestañas internas (escritorio y móvil donde aplique).
- **Detalle observado:**
  - **Reintegros:** placeholder del buscador recortado («Buscar por ticket, máquina, sede o afecta» con `max-width: 300px`); la card de filtros queda con un hueco vacío grande a la derecha.
  - **Catálogo y Taller:** bordes de los 3 campos de filtro con contraste `1.27:1` sobre blanco (`lowBorder`, por debajo del `3:1` de WCAG 1.4.11); placeholder cortado («…denominación o fabricante..»); nombres/descripciones largas truncadas con elipsis («Cartucho Filtración Antical y Carbón Activo» → «…agua pota…», «Display LCD Gráfico 128×64 Azul» → «selección de us…»); botones «Editar» y «Desactivar» apilados verticalmente en cada fila.
  - **Métricas y BI:** `<select>` de periodo con estilos inline heredados (`border: 1px solid var(--color-hairline); border-radius: 4px; font-size: 13px`) fuera del sistema «Estudio Cálido»; botón «Exportar CSV» visualmente cuadrado/desalineado frente a «Generar Informe Ejecutivo».
  - **Administración:** estilos inline/Bootstrap heredados (`form-control`, `form-select form-select-sm`) y subbarra de submódulos ligeramente desalineada.
  - **Mapa Territorial:** los checkboxes «Solo cadena de frío (críticas)» y «Solo sin asignar» quedan pegados al `<select>` sin espaciado tras él.
  - **Modal de detalle:** `textarea[data-testid=comment-input]` con borde de contraste `1.55:1` sobre blanco.
  - **Común:** en escritorio los ítems de la sidebar miden `32 px` de alto; el mínimo `44px` aplica a móvil (allí sí cumplen).
- **Corrección (2026-12-23):** Reintegros agrupa los filtros en `.vg-refunds-toolbar__controls` y baja el contador a una línea propia (`.vg-refunds-toolbar__count`), sin el `space-between` que dejaba el hueco a la derecha, y acorta el placeholder a «Buscar ticket, sede o afectado...». Catálogo y Taller elimina los bordes inline `--color-hairline` de los 3 filtros (heredan `--color-ink-muted` de `.vg-input`/`.vg-select`), acorta el placeholder, muestra las notas completas sin `substring(0, 35)` y fija el ancho de columnas en escritorio para que nombres y notas envuelvan sin elipsis y «Editar»/«Desactivar» queden en una fila. Métricas y BI usa `.vg-card.vg-metrics-toolbar`, `.vg-select.vg-metrics-period-select` y `.vg-input.vg-metrics-date-input` tokenizados, con rango personalizado que envuelve en móvil y botones con icono alineados. Administración sustituye la tarjeta Bootstrap (`form-control`, `form-select form-select-sm`, `row/col` e `input-group`) por `.vg-admin-locations-filters` con `.vg-input`/`.vg-select`, y la subbarra replica la de Preventivo (`.vg-subtabs-card` con padding directo y `.vg-subtabs-bar`). Mapa Territorial migra los selects a `.vg-select.vg-territorial-select` y separa las casillas con `.territorial-filter-check` (márgenes y 44 px en móvil). El textarea de comentario y los demás campos del modal delegan borde y radio en `.vg-textarea`/`.vg-select` (`--color-ink-muted`). Se mantiene la sidebar de escritorio en 32 px: D3/EARS-03 limita el mínimo táctil de 44 px a móvil (donde ya se cumple) y M44 exige que los 14 ítems y sus etiquetas quepan sin scroll en 1440×900.
- **Evidencia:** `phase-c.json` (auditorías de `Catálogo y Taller`, `Reintegros`, `Métricas y BI`, `Administración`, `Mapa Territorial`), `phase-g.json` (`auditReintegros`, `auditAdmin`), `phase-d.json` (`coordDetailModal.audit.lowBorder`). Capturas `d22-tab-reintegros.png`, `d22-tab-cat-logo-y-taller.png`, `d22-tab-m-tricas-y-bi.png`, `d22-tab-administraci-n.png`, `d22-tab-mapa-territorial.png`. Ver verificación en §7.

### H-50-QA-11 · Baja · Corregido (2026-12-23) · Detalles varios de consistencia y accesibilidad menor

1. **`prefers-reduced-motion: reduce` parcial en la cáscara de login:** con la preferencia activa, el `select.vg-input.vg-profile-tabs__select` y los botones `.vg-profile-tab-btn` conservan transiciones de `0.15s` (el resto de la cáscara sí queda neutralizado). Referencia: `design-tokens.css` / `styles.css` (bloque de login fuera del consolidado). Evidencia: `phase-a.json` (`globalDesktop.reduced.offenders`).
2. **Login de sede con credenciales inválidas:** el mensaje «Código o clave no reconocidos. Contacte con el servicio técnico.» aparece correctamente, pero al terminar la petición `document.activeElement` es `BODY` (el foco no se mueve al mensaje de error ni al campo). Evidencia: `phase-j` (`invalidSite.activeTag: "BODY"`).
3. **Sidebar de Coordinación — hover casi idéntico al activo:** `.vg-btn.vg-sidebar-item:hover:not(:disabled)` comparte fondo `rgb(237, 228, 221)` con `.is-active` y un borde gris pizarra casi igual al borde primario activo; si el puntero queda sobre un ítem anterior, dos entradas parecen activas a la vez (solo una tiene `.is-active`/`aria-current="page"` en DOM). Referencia: `public/assets/css/styles.css:3349-3363`. Evidencia: `phase-h.json`, captura `d22-tab-anal-tica-repuestos.png` (artefacto de hover, no doble `.is-active`).
4. **Dato de semilla:** `VEND-0101` / `VEND-0301` muestran modelo «Sanden Vendo G-Drink» con el rótulo «Máquina de alimentos frescos» (posible desalineación de `seed_demo_map.php` entre modelo y tipo; no es un defecto de UI). Evidencia: `phase-a.json` (`qrValidDesktop.text`), `phase-d.json` (`qrActiveDesktop.text`).
- **Corrección (2026-12-23):** El bloque consolidado `@media (prefers-reduced-motion: reduce)` de `design-tokens.css` incluye `.vg-profile-tabs__select` y `.vg-profile-tab-btn`, anulando sus transiciones de `0.15s` con `!important`. `LocationPortalView` enfoca el alert de error de login (`ref="siteLoginError"`, `tabindex="-1"`) en `$nextTick` tanto en credenciales rechazadas como en validaciones locales vacías. El hover de `.vg-btn.vg-sidebar-item` usa fondo `--color-primary-subtle` y borde `--color-info-border` (frente al fondo `--color-sidebar-active`, borde `--color-primary` y peso 600 del activo). Las tres máquinas de alimentos frescos (`VEND-0101`, `VEND-0301`, `VEND-0701`) pasan de «Sanden Vendo G-Drink» a «FAS Perla Fast Cold» en `supabase_seeds.sql` y `SeedRunner::canonicalMachineRows()`, coherente con `PERISHABLE_FOOD` y con el contrato de API; los repuestos y guías existentes no cambian.

---

## 4. Comprobaciones cerradas correctas

- **Sin desbordamiento horizontal** (`overflowPx: 0`) en todas las vistas auditadas, escritorio y móvil.
- **Consola:** `0` errores en flujos válidos, salvo el webhook del chat de H-50-QA-01. Los `401/404` registrados corresponden a pruebas intencionales de credenciales/tokens inválidos (login de sede/coordinador erróneos, QR inexistente, seguimiento inválido).
- **QR público:** estado `CAN_REPORT` con formulario completo (`h1`, validación de descripción mínima, bloque de reintegro con 3 métodos, aviso > 10 €); `UNDER_WARRANTY` con acción de reapertura que convierte en formulario con `h1`; envío real correcto.
- **Envío real `VEND-1001`:** creó `#INC-2026-S4PK`, confirmación con `h1`, resguardo de devolución (importe 1,50 €), PIN de recogida `3073` y enlace de seguimiento; el seguimiento público (`Pendiente de inspección técnica`) quedó limpio en escritorio y móvil (`h1`+`h2`, sin saltos, 0 overflow, 0 errores).
- **Portal de Sede:** escritorio y móvil con `h1`, sin overflow, sin errores, 4 pestañas operativas; el único defecto es el salto `1→3` en «Histórico y Albaranes» móvil (H-50-QA-04).
- **Reponedor:** escritorio y móvil limpios (`h1 Lucía Reponedora BCN`, `h2 Ruta de abastecimiento`, empty-state correcto, barra inferior fija).
- **Coordinación:** las 14 pestañas renderizan `h1`, sin overflow y sin errores de consola; el modal de detalle tiene `role="dialog"`, `aria-modal`, `aria-labelledby` y cierra con `Escape` (el problema es el foco, H-50-QA-03).
- **Banner de red:** bloqueando `*/api/*`, el aviso offline aparece («Error de conexión con el servidor… Reintentar», 61 px de alto) y al restablecer + pulsar «Reintentar» muestra «Conexión restablecida.» (36,6 px).
- **Otros:** `@media print` con `body` blanco; Service Worker `vendguard-app-shell-v50` activo; `:focus-visible` visible en login; campos del login de Portal y selector de perfil a `16px`/`44px` en móvil; checkbox de «Histórico y Albaranes» con etiqueta de `328 × 44 px` (área táctil válida).

---

## 5. Nota de entorno y efectos secundarios

- El envío real de demo creó la incidencia **`#INC-2026-S4PK`** (solicitud de reintegro 1,50 €, PIN `3073`) en la máquina **`VEND-1001`** (WTC Almeda Park Cornellà). `VEND-1001` quedó en estado `ACTIVE_INCIDENT` en la base local `vendguard_battery`. `VEND-0601` y `VEND-0801` siguen en `CAN_REPORT`.
- No se modificó código ni se hicieron commits durante esta corrida. Las capturas y JSON quedan en el directorio temporal indicado en la cabecera (fuera del repositorio).

## 6. Limitaciones de la corrida

- No se probó en dispositivos físicos reales ni en Safari/Firefox; todo se ejecutó en Chromium headless por CDP.
- De Coordinación se auditó el render y estados principales de las 14 pestañas y el modal de detalle, pero no flujos completos de asignación, resolución, preventivo, planogramas, cargas o Pareto.
- De Técnico se probó la ruta, filtros, hoja «Más», banner y estados móviles; no el ciclo completo de intervención/resolución.
- El diagnóstico del chat (H-50-QA-01) depende de un webhook externo caído; si vuelve a responder, procede retestear el asistente.
- Las comprobaciones de contraste se hicieron con el algoritmo de luminancia relativa sobre colores calculados en DOM; los ratios citados son los medidos en el navegador.

---

## 7. Correcciones aplicadas y verificación (2026-12-23)

| ID | Corrección | Pruebas de regresión |
|---|---|---|
| **H-50-QA-02** | `PdoIncidentRepository::findAll` selecciona `m.floor_wing AS machine_floor_wing` y `Incident::toArray()` publica `floor_wing`, que es el campo que consume la columna «Sede» de Triaje. | `CoordinatorIncidentsEndpointTest` 3.4, 3.10 y 6.4 (router y HTTP real: `floor_wing` coincide con la máquina). |
| **H-50-QA-03** | `CoordinatorIncidentDetailModal` guarda el disparador, mueve el foco al diálogo al abrir (`ref="incidentDetailModal"`), atrapa `Tab`/`Shift+Tab` dentro del modal y restaura el foco al cerrar o desmontar. | `CoordinatorIncidentDetailModalTest.mjs` Grupo 24 (204/204); `CoordinatorEstudioCalidoLayoutBrowserRunner.mjs` (379/379 en 4 viewports: foco inicial, trampa de Tab y retorno al disparador). |
| **H-50-QA-04** | Encabezados semánticos sin saltos: QR `h1.qr-active-title`, `h1.qr-warranty-title`, `h2#refund-receipt-title` y `h2.qr-form-subtitle` (con `.qr-warranty-title`/`.qr-form-subtitle` en `design-tokens.css` para conservar tamaños); login de Coordinador en `h1`; Mapa Territorial, Administración y Ausencias en `h2` conservando su estilo; Técnico con `h2` de máquina, `h3` de guía y `h4` de secciones en `TroubleshootingGuideAccordion` (más estados vacíos en `h2`); Portal de Sede con `h2` en «Histórico de actuaciones y SLA». | `QrReportViewTest.mjs` 7.29; `CoordinatorLoginShellGuardTest.mjs` 1.18; `TechnicianRouteViewTest.mjs` 23.18; `CoordinatorTerritorialMapTabTest.mjs` 6.13; `AdminLocationsTabTest.mjs` 7.16; `CoordinatorAbsencesTabTest.mjs`; `site_service_history_tab.test.mjs` 6.12; runners Chromium M49 (549/549), M44 (399/399), M46 (339/339) y M47 (381/381). |

| **H-50-QA-05** | `TechnicianRouteView.pendingCriticalSummary` excluye de `pending_critical_stops_other_locations` las paradas ya presentes en `incidents` (`incident_id`/`id`); el banner ámbar solo cuenta emergencias fuera de la ruta y el rojo mantiene «Ir a la parada». | `TechnicianRouteViewTest.mjs` 23.6c/23.6d (206/206); `OpportunisticFrontendIntegrationTest.mjs` 3.8b (73/73); M47 Técnico con `?tech=1` (409/409 en 4 viewports: una sola alerta con `pending` duplicado) y `?external_critical=1` (el ámbar cuenta solo la externa). |
| **H-50-QA-06** | `.vg-tech-filter-strip` envuelve sus controles desde `768px` (`flex-wrap: wrap`, `overflow-x: visible`, `white-space: normal`) para mostrar los cinco filtros y las dos acciones sin recorte; en móvil conserva la tira desplazable por gesto. | `TechnicianRouteViewTest.mjs` 11.4 (207/207); M47 Técnico (417/417 en 4 viewports: 7 controles de `>= 44px`, dos filas sin scroll horizontal ni recorte en escritorio, y scroll horizontal con «En espera» alcanzable en móvil). |
| **H-50-QA-07** | La tarjeta del login de Coordinación usa `.vg-coord-login` y el botón `.vg-coord-login__submit`; `styles.css` fija `min-height: 44px` en campos y botón, y `font-size: 16px` en campos bajo `@media (max-width: 767px)`. | `CoordinatorLoginShellGuardTest.mjs` 1.19 (20/20); `DesignTokensTest.php` 8.9 (51/51); M44 Coordinación (419/419 en 4 viewports: State A sin sesión, campos/botón `>= 44px` y campos `>= 16px` en móvil sin desbordamiento). |
| **H-50-QA-08** | El cajón móvil es enfocable (`tabindex="-1"`) y recibe el foco al abrir; `handleSidebarKeydown` atrapa `Tab` y `Shift+Tab` entre los enfocables visibles del panel y conserva `Escape` con retorno al disparador. | `CoordinatorLoginShellGuardTest.mjs` 1.20 (21/21); M44 Coordinación (423/423 en 4 viewports: en 768×1024 y 360×800 el foco pasa al panel, `Tab` entra al botón de cierre, el ciclo envuelve en ambos sentidos y `Escape` devuelve el foco al disparador). |
| **H-50-QA-09** | Filtros y buscadores de Reintegros y Catálogo y Taller usan `aria-label`; Métricas y BI asocia «Período:» con `for`/`id` y nombra las fechas del rango personalizado; Administración asocia «Estado:» con `for`/`id` y nombra su buscador; el textarea de comentario del modal usa `aria-label`. | `CoordinatorRefundsTabTest.mjs` 8.12 (81/81); `CoordinatorSparePartsTabTest.mjs` 7.7 (58/58); `MetricCardsTest.mjs` 7.11; `AdminLocationsTabTest.mjs` 7.17 (103/103); `CoordinatorIncidentDetailModalTest.mjs` 25.1 (205/205); M44 Coordinación (443/443 en 4 viewports con los nombres accesibles reales de los 10 controles en las 5 superficies). |
| **H-50-QA-10** | Reintegros reorganiza la barra de filtros en dos filas (controles + contador) y acorta el placeholder; Catálogo y Taller retira los bordes inline hairline de los 3 filtros, acorta el placeholder, muestra las notas completas, fija columnas de tabla en escritorio y mantiene las acciones en una fila; Métricas y BI usa controles y botones tokenizados con icono; Administración sustituye los controles Bootstrap por `.vg-input`/`.vg-select` y alinea su subbarra con la de Preventivo; Mapa Territorial separa las casillas del selector y entre sí; el textarea del modal hereda el borde `--color-ink-muted`. La sidebar de escritorio conserva 32 px por D3/EARS-03 y el encaje de los 14 ítems en 1440×900. | `CoordinatorRefundsTabTest.mjs` 8.13 (82/82); `CoordinatorSparePartsTabTest.mjs` 7.8–7.9 (60/60); `MetricCardsTest.mjs` 7.12 (64/64); `AdminLocationsTabTest.mjs` 7.18–7.19 (105/105); `CoordinatorTerritorialMapTabTest.mjs` 10.6 (126/126); `CoordinatorIncidentDetailModalTest.mjs` 25.2 (206/206); M44 Coordinación (471/471 en 4 viewports). |

**Verificación ejecutada (2026-12-23)**

- `php tests/integration/CoordinatorIncidentsEndpointTest.php` → exit 0 (0 fallos), incluida la llamada HTTP real al servidor local.
- `php tests/integration/CoordinatorEstudioCalidoLayoutBrowserTest.php` → 379/379 aserciones en 1440×900, 1280×720, 768×1024 y 360×800.
- `node --test tests/unit/CoordinatorIncidentDetailModalTest.mjs` → 204/204 aserciones.
- `node --test tests/unit/QrReportViewTest.mjs tests/unit/QrInactiveMachineNoticeTest.mjs` → verde (los cuatro puntos de M49 mencionados siguen cubiertos: `tel:` de `NOT_FOUND`, separación de filas, ficha de máquina inactiva y chevron de contacto).
- App real en Chromium (360×800): Triaje con 24 filas, `0` textos «Ubicación no especificada» y `INC-MAPA-08` mostrando «Planta 0 - Accés Visitants»; el modal mueve el foco al diálogo, `Tab`/`Shift+Tab` no escapan y al cerrar el foco vuelve a «Ver detalle». También comprobados `tel:600111222` en `NOT_FOUND`, filas de detalle con 12 px de separación, chevron del desplegable de contacto y máquina inactiva con código y modelo en filas distintas.

**H-50-QA-04 · verificación (2026-12-23)**

- Pruebas unitarias en verde: `QrReportViewTest.mjs` 81 aserciones (incluye 7.29); `CoordinatorLoginShellGuardTest.mjs` 19/19 (1.18); `TechnicianRouteViewTest.mjs` 204/204 (23.18); `CoordinatorTerritorialMapTabTest.mjs` 125; `AdminLocationsTabTest.mjs` 102; `CoordinatorAbsencesTabTest.mjs` 34; `site_service_history_tab.test.mjs` 39 (6.12).
- Runners Chromium reales en 4 viewports: M49 Vistas Públicas **549/549** (avería activa con formulario, garantía y confirmación con resguardo sin saltos); M44 Coordinación **399/399** (Mapa, Administración y Ausencias); M46 Portal de Sede **339/339** (Histórico); M47 Técnico **381/381** (guía de máquina con `?guides=1`: `h1 → h2` máquina → `h3` guía → `h4` secciones).
- App real en Chromium (360×800): login de Coordinador con único `h1` «Panel de Coordinación» (22 px) sin saltos; Coordinación con `h1` de pestaña → `h2` en Mapa Territorial (13,28 px, peso 700), Administración (18 px) y Ausencias (16 px); Técnico con `h1` → `h2` «¡Ruta al día!»; Portal de Sede con `h1` del centro → `h2` «Histórico de actuaciones y SLA» (20 px); QR real `?qr=VEND-0101&site=SEDE-BCN-01` con `h1` (18 px) → `h2` «Añadir detalles sobre la avería:» (18 px) al abrir el formulario. La variante con incidencias y guías del Técnico se certificó en el arnés M47 porque la BD local quedó reseteada sin paradas tras las suites de integración.
- Huellas protegidas actualizadas: `UnitEconomicsBiConstitutionalTest` (QrReportView y CoordinatorDashboardView), `RestockingBiConstitutionalTest` (CoordinatorDashboardView), `SiteServiceHistoryConstitutionalTest` (QrReportView) y `RestockRoutePlannerConstitutionalTest` (CoordinatorTerritorialMapTab).
- Auditoría transversal final M50 (`EstudioCalidoFinalAuditBrowserRunner.mjs`, 7 superficies × 2 viewports) sin regresiones: **164/164**.

**H-50-QA-05 · verificación (2026-12-23)**

- Pruebas unitarias en verde: `TechnicianRouteViewTest.mjs` **206/206** (23.6c/23.6d) y `OpportunisticFrontendIntegrationTest.mjs` **73/73** (3.8b).
- Runner Chromium M47 Técnico en 4 viewports: **409/409** (el arnés devuelve `INC-2026-0103` también en `pending_critical_stops_other_locations`, como el backend real; con `?tech=1` solo se pinta el banner rojo, y con `?external_critical=1` el ámbar cuenta 1 ajena a la ruta y el rojo 1 en ruta).
- App real en Chromium (360×800, sesión de Técnico): con respuesta de `my-route` que incluye la parada crítica `INC-2026-0103` en `stops` y en `pending_critical_stops_other_locations`, se muestra solo el banner rojo «1 parada(s) crítica(s) pendiente(s) en tu ruta — Ir a la parada» (0 banners ámbar, sin desbordamiento); al añadir una segunda crítica externa, el ámbar muestra «Tienes 1 parada(s) crítica(s) esperando (1 de comida perecedera)» y queda encima del rojo, sin contradicción. La respuesta de `my-route` se simuló en el navegador para no modificar la BD local, que está sin paradas de Jordi.
- Auditoría transversal final M50 (`EstudioCalidoFinalAuditBrowserRunner.mjs`): **164/164**.

**H-50-QA-06 · verificación (2026-12-23)**

- Prueba unitaria en verde: `TechnicianRouteViewTest.mjs` **207/207** (11.4) y `UIComponentsTest.mjs` **81/81**.
- Runner Chromium M47 Técnico en 4 viewports: **417/417**. Con 7 controles (2 acciones y 5 filtros) de `>= 44px`, a `768×1024`, `1280×720` y `1440×900` la tira usa `flex-wrap: wrap` y `overflow-x: visible`, mide `scrollWidth === clientWidth` y ningún control queda recortado; a `360×800` conserva `overflow-x: auto` y `flex-wrap: nowrap`, y al desplazarla hasta el final «En espera» queda dentro de la tira y del viewport.
- App real en Chromium (1440×900, sesión de Técnico): con la ruta vacía los 6 controles visibles (sin enlace GPS) caben sin recorte; con una respuesta de `my-route` simulada en el navegador que añade una parada con coordenadas (7 controles), la tira pasa a dos filas (`height 96px`), `scrollWidth = clientWidth = 696`, los siete botones quedan entre `364,5px` y `1031,3px` dentro de la tira (`364,5–1060,5px`) sin `clippedRight`, y el documento no desborda (`scrollWidth = clientWidth = 1425`). La respuesta se simuló para no modificar la BD local, que está sin paradas de Jordi; después se restauró `fetch` y se recargó la app.
- Auditoría transversal final M50 (`EstudioCalidoFinalAuditBrowserRunner.mjs`): **164/164**.

**H-50-QA-07 · verificación (2026-12-23)**

- Pruebas unitarias en verde: `CoordinatorLoginShellGuardTest.mjs` **20/20** (1.19) y `DesignTokensTest.php` **51/51** (8.9).
- Runner Chromium M44 en 4 viewports: **419/419**. State A sin sesión monta `.vg-coord-login` con `h1` «Panel de Coordinación» y sin `.vg-coord-shell`; `#coord-email`, `#coord-password` y `.vg-coord-login__submit` miden `>= 44px` de alto en los cuatro viewports; a `360×800` los campos miden `font-size: 16px` y no hay desbordamiento horizontal ni errores de consola.
- App real en Chromium (360×800, perfil «2. Coordinador» sin sesión): `#coord-email` y `#coord-password` miden **263 × 44 px** con `font-size: 16px`; el botón «Entrar al panel de triaje» mide **263 × 44 px**; la tarjeta queda entre `16px` y `329px`; el documento no desborda (`scrollWidth = clientWidth = 345`) y la consola está limpia.
- Auditoría transversal final M50 (`EstudioCalidoFinalAuditBrowserRunner.mjs`): **164/164**.

**H-50-QA-08 · verificación (2026-12-23)**

- Pruebas unitarias en verde: `CoordinatorLoginShellGuardTest.mjs` **21/21** (1.20) y `CoordinatorDashboardViewTest.mjs` en verde.
- Runner Chromium M44 en 4 viewports: **423/423**. En `768×1024` y `360×800`, tras abrir el cajón el foco está en el panel (`tabindex="-1"`), `Tab` entra al botón «Cerrar menú de navegación», `Tab` desde el último control («Cerrar sesión») vuelve al primero y `Shift+Tab` desde el primero va al último; `Escape` sigue cerrando y devolviendo el foco al disparador.
- App real en Chromium (360×800, sesión de Coordinador): al pulsar el botón hamburguesa el cajón se abre (`left: 0`, `aria-expanded="true"`, `body.overflow: hidden`) y `document.activeElement` es `ASIDE#coord-sidebar` (`tabindex="-1"`); `Tab` enfoca «Cerrar menú de navegación»; con 18 controles enfocables visibles, `Tab` desde «Cerrar sesión» vuelve al botón de cierre y `Shift+Tab` desde el cierre va a «Cerrar sesión»; `Escape` cierra el cajón, restaura `aria-expanded="false"`, `body.overflow` y devuelve el foco a «Abrir menú de navegación», sin desbordamiento (`scrollWidth = clientWidth = 345`). La consola solo muestra los avisos ya conocidos del chatbot (H-50-QA-01).
- Auditoría transversal final M50 (`EstudioCalidoFinalAuditBrowserRunner.mjs`): **164/164**.

**H-50-QA-09 · verificación (2026-12-23)**

- Pruebas unitarias en verde: `CoordinatorRefundsTabTest.mjs` **81/81** (8.12); `CoordinatorSparePartsTabTest.mjs` **58/58** (7.7); `MetricCardsTest.mjs` (7.11); `AdminLocationsTabTest.mjs` **103/103** (7.17); `CoordinatorIncidentDetailModalTest.mjs` **205/205** (25.1).
- Runner Chromium M44 en 4 viewports: **443/443**. Cada viewport comprueba el nombre accesible real (etiqueta asociada o `aria-label`) de los controles de Reintegros, Catálogo y Taller, Métricas y BI (incluido el rango personalizado), Administración y el textarea del modal de detalle.
- App real en Chromium (360×800, sesión de Coordinador): los 10 controles están visibles y expuestos con nombre accesible: Reintegros → «Filtrar reintegros por estado» y «Buscar reintegros por ticket, máquina, sede o afectado»; Catálogo y Taller → «Buscar repuesto por código, denominación o fabricante», «Filtrar repuestos por categoría» y «Filtrar repuestos por modelo compatible»; Métricas y BI → `<select id="coordinator-metrics-period">` con nombre «Período:» y fechas «Fecha inicial del rango personalizado» / «Fecha final del rango personalizado»; Administración → «Buscar sede o dirección» y «Estado:»; modal de detalle `#INC-2026-SLA01` → «Escribir comentario o nota técnica». La consola solo muestra los avisos ya conocidos del chatbot (H-50-QA-01).
- Auditoría transversal final M50 (`EstudioCalidoFinalAuditBrowserRunner.mjs`): **164/164**.

**H-50-QA-10 · verificación (2026-12-23)**

- Pruebas unitarias en verde: `CoordinatorRefundsTabTest.mjs` **82/82** (8.13); `CoordinatorSparePartsTabTest.mjs` **60/60** (7.8–7.9); `MetricCardsTest.mjs` **64/64** (7.12); `AdminLocationsTabTest.mjs` **105/105** (7.18–7.19); `CoordinatorTerritorialMapTabTest.mjs` **126/126** (10.6); `CoordinatorIncidentDetailModalTest.mjs` **206/206** (25.2). Guardas en verde: `LegacyButtonPaletteRetirementTest.mjs`, `CoordinatorLoginShellGuardTest.mjs`, `CoordinatorActionsWrapGuardTest.mjs` (7/7), `WcagContrastTest.mjs` (42/42) y `DesignTokensTest.php` (51/51).
- Runner Chromium M44 en 4 viewports: **471/471**. Añade comprobaciones de: Reintegros sin desbordamiento, placeholder completo y contador bajo los controles; Catálogo y Taller con bordes de filtro `>= 3:1`, placeholder completo, notas largas íntegras sin puntos suspensivos, celdas sin recorte, acciones en una fila y tabla sin scroll interno a 1440; Métricas y BI con select/fechas tokenizados (`>= 3:1`, radio 8) y botones alineados con icono; Administración con filtros `.vg-input`/`.vg-select`, subbarra alineada en borde y ancho con las tarjetas y padding 10/16 en escritorio y 8/10 en compacto; Mapa con 12 px y 16 px de separación en escritorio, 8 px y 8 px en móvil, casillas de 44 px en móvil y select tokenizado; modal con textarea de borde `>= 3:1` y radio 8.
- App real en Chromium (1440×900, sesión de Coordinador): Reintegros muestra la barra sin overflow (`placeholderFits: true`, 198 px de texto en 381 px disponibles), contador «Mostrando 0 de 0 expediente(s)» debajo de los controles y borde `rgb(94, 103, 118)` (5,71:1); la bandeja real estaba vacía, por lo que solo se verificó el layout de la barra. Catálogo y Taller (13 filas): los 3 filtros con borde `rgb(94, 103, 118)` (5,71:1), placeholder completo, `0` nombres recortados, `0` elipsis, acciones en una fila en las 13 filas y tabla de `1141 px` dentro de un contenedor de `1141 px` (sin scroll interno). Métricas y BI: `#coordinator-metrics-period` sin `style` inline, radio 8, borde `rgb(94, 103, 118)` y fuente 13 px; «Exportar CSV» y «Generar Informe Ejecutivo» alineados a la misma altura (`36 px`), radio 8 y con icono. Administración: `0` controles Bootstrap heredados en la barra, bordes `rgb(94, 103, 118)`, alturas 38/38 px, subbarra con padding `10/10/16 px` y diferencia `0 px` de borde y ancho frente a filtros y tarjeta de tabla. Mapa Territorial: separación de 12 px tras el select y 16 px entre casillas, select tokenizado con borde `rgb(94, 103, 118)` y radio 8. Modal de detalle: `textarea[data-testid=comment-input]` con borde `rgb(94, 103, 118)`, radio 8 y `0` textareas con `hairline-soft` inline.
- App real en Chromium (1280×720): Catálogo y Taller mantiene las 13 filas con tabla de `981 px` en contenedor de `981 px` (sin scroll interno), `0` filas recortadas y acciones en una fila.
- App real en Chromium (360×800, sesión de Coordinador): Reintegros con buscador de 44 px y 16 px, placeholder completo (241 px de texto en 271 px disponibles), barra sin overflow y contador debajo; Catálogo y Taller con placeholder completo (232 px en 271 px), buscador a ancho completo, `0` nombres recortados ni elipsis, acciones en una fila y scroll solo dentro del contenedor de la tabla; Métricas y BI en rango personalizado sin overflow de barra ni de rango, fechas y select de 44 px con fuente 16 px y borde tokenizado, botones envueltos en dos filas; Administración con buscador y select de 44 px/16 px, `0` controles heredados, subbarra compacta `8/8/10 px` alineada y sin overflow; Mapa con select de 44 px/16 px, casillas de 44 px y separaciones de 8 px y 8 px. Documento sin desbordamiento horizontal en todas las pestañas; consola solo con los avisos ya conocidos del chatbot (H-50-QA-01).
- Auditoría transversal final M50 (`EstudioCalidoFinalAuditBrowserRunner.mjs`): **164/164**.

**H-50-QA-11 · verificación (2026-12-23)**

- Pruebas unitarias en verde: `LocationPortalViewTest.mjs` **98/98** (1.9–1.10); `CoordinatorLoginShellGuardTest.mjs` **22/22** (1.21); `DesignTokensTest.php` **51/51** (8.5); `WcagContrastTest.mjs` **42/42** (6.5); `DemoHistorySeederTest.php` **24/24** (1.b). Integración: `SeedDataTest.php` (VEND-0101 `PERISHABLE_FOOD` + `FAS Perla Fast Cold`, idempotencia) y `PdoMachinePlanogramRepositoryTest.php` **46/46**.
- Runners Chromium en 4 viewports: M46 Portal de Sede **347/347** (reduced-motion con `transitionDuration: 0s` en `.vg-profile-tabs__select` y los 4 `.vg-profile-tab-btn`; login inválido con `document.activeElement` en el alert `role="alert"` y `tabindex="-1"`); M44 Coordinación **473/473** (hover de sidebar en 1440×900 y 1280×720 con fondo `rgb(235, 240, 246)` y borde `rgb(198, 211, 227)`, distintos del activo `rgb(237, 228, 221)` / `rgb(62, 86, 115)`); auditoría transversal M50 **164/164**.
- App real en Chromium (1440×900, `http://127.0.0.1:8000/`): `?qr=VEND-0101` muestra «FAS Perla Fast Cold» y «Máquina de alimentos frescos» (sin «Sanden»); login de sede con credenciales inválidas deja `document.activeElement` en `DIV[role="alert"][tabindex="-1"]` con el mensaje «Código o clave no reconocidos. Contacte con el servicio técnico.».
