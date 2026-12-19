# Hallazgos · Pruebas visuales y de interfaz de la rama `re-design-technician-mobile` (M44–M47)

- **Rama:** `re-design-technician-mobile`
- **HEAD de la corrida:** `0fea9500` · `docs(m47): close module 47 after full audit and certification`
- **Fecha de la corrida:** 2026-12-19
- **Alcance:** módulos M44 (sistema «Estudio Cálido»), M45 (Coordinación y subpestañas), M46 (Portal de Sede) y M47 (Técnico móvil).
- **Sistema de diseño:** [`design.md`](design.md)
- **Especificaciones de referencia:**
  - [`specs/47-ui-redesign-estudio-calido-technician-mobile/spec.md`](../specs/47-ui-redesign-estudio-calido-technician-mobile/spec.md)
  - [`specs/46-ui-redesign-estudio-calido-site-portal/spec.md`](../specs/46-ui-redesign-estudio-calido-site-portal/spec.md)
  - [`specs/45-ui-redesign-estudio-calido-coordinator-subtabs/spec.md`](../specs/45-ui-redesign-estudio-calido-coordinator-subtabs/spec.md)
- **Entorno:** app local `http://127.0.0.1:8000` contra PostgreSQL local; Chromium del navegador local en pestaña incógnita.
- **Viewports:** `360 × 800`, `1280 × 720` y `1440 × 900` (mediciones parciales).
- **Sesiones reales probadas:** Técnico (`jordi.ruta@vendguard.internal`), Coordinador (`coordinacion@vendguard.internal`), Responsable de Sede (`SEDE-BCN-01`) y Reponedor (`lucia.repostaje@vendguard.internal`).
- **Naturaleza:** acta de verificación manual/visual sobre la aplicación ensamblada. **No sustituye** las suites automatizadas de la rama ni la matriz de trazabilidad.
- **Cambios en el repositorio:** ninguno durante la corrida inicial. El único efecto en la BD local fue el evento de auditoría normal (`VIEW_SERVICE_SHEET`) generado al abrir un acta A4 desde Técnico. Las correcciones Alta/Media se aplicaron el 2026-12-19 y se commitearon en `81f22118` (ver §3 bis); las correcciones Baja se aplicaron el 2026-12-19 (ver §3 ter).
- **Estado:** los 14 hallazgos quedan **Cerrados (2026-12-19)** tras su corrección y repetición.

> Se registran **14 hallazgos**: 1 de prioridad alta, 7 media y 6 baja. El alto es un callejón sin salida funcional en una acción principal de Coordinación. Los de prioridad media afectan legibilidad, densidad, accesibilidad táctil o coherencia visual en pantallas principales. Los de prioridad baja son pulido, formatos crudos o deuda preexistente fuera del diff de la rama.

---

## 1. Resumen ejecutivo

| Orden | ID | Prioridad | Hallazgo | Zona | Estado |
|---:|---|---|---|---|---|
| 1 | **H-47-UI-01** | **Alta** | «Asignar técnico» abre un modal vacío cuando la sede solo tiene una tarea preventiva sin asignar | Mapa Territorial | Cerrado (2026-12-19) |
| 2 | **H-47-UI-02** | Media | La guía de credenciales demo sigue desplegada con sesión de Técnico en escritorio | Shell global | Cerrado (2026-12-19) |
| 3 | **H-47-UI-03** | Media | Personal Interno a `1280 × 720`: el badge «Activo» se parte en dos líneas y los correos se cortan por letra | Administración | Cerrado (2026-12-19) |
| 4 | **H-47-UI-04** | Media | Tablas de Coordinación apretadas o con columnas de acción fuera de vista a `1280 × 720` | Catálogo y Taller, APPCC, Desgaste, Listado de Órdenes, Planogramas | Cerrado (2026-12-19) |
| 5 | **H-47-UI-05** | Media | La cabecera del Técnico incumple el objetivo compacto en móvil con contenido | Técnico móvil | Cerrado (2026-12-19) |
| 6 | **H-47-UI-06** | Media | Botón «Actualizar» de Preventivo Técnico por debajo del objetivo táctil | Técnico móvil | Cerrado (2026-12-19) |
| 7 | **H-47-UI-07** | Media | Filtros de «Pistas de Auditoría» rotos a `360 × 800` | Coordinación móvil | Cerrado (2026-12-19) |
| 8 | **H-47-UI-08** | Media | «Ver Certificado» en una máquina con inspección pendiente abre un aviso de error con «Reintentar» | Portal de Sede | Cerrado (2026-12-19) |
| 9 | **H-47-UI-09** | Baja | Formatos crudos o inconsistentes en la interfaz | Actas APPCC, Pistas de Auditoría, Control Higiénico de Sede | Cerrado (2026-12-19) |
| 10 | **H-47-UI-10** | Baja | En «Más» del Técnico, abrir «Mis Métricas» no desplaza la vista | Técnico móvil | Cerrado (2026-12-19) |
| 11 | **H-47-UI-11** | Baja | Plurales incorrectos en Parque de Máquinas | Parque de Máquinas | Cerrado (2026-12-19) |
| 12 | **H-47-UI-12** | Baja | Detalles de shell móvil: pie tapado, selector de 12 px, topbar de 141 px y cajón que oculta el inicio | Técnico y Coordinación móvil | Cerrado (2026-12-19) |
| 13 | **H-47-UI-13** | Baja | KPIs huérfanos a `1280 px` | Preventivo / Ruta del día | Cerrado (2026-12-19) |
| 14 | **H-47-UI-14** | Baja | Reponedor conserva el lenguaje visual antiguo con emojis | RestockerRouteView (fuera del diff inicial de la rama) | Cerrado (2026-12-19) |

**Lectura de prioridades:**

- **Alta:** callejón sin salida funcional en una acción principal, con impacto directo en la operación.
- **Media:** pérdida de legibilidad, accesibilidad táctil o coherencia visual relevante, con workaround.
- **Baja:** pulido, consistencia de formatos o deuda preexistente sin impacto funcional.

---

## 2. Metodología

1. Se comprobó que la app local respondía en `http://127.0.0.1:8000/` (proceso PHP ya levantado) y se navegó en una pestaña incógnita para tener sesión limpia.
2. **Técnico móvil (`360 × 800`):** login, Averías en vacío, cambio a Preventivo, Furgoneta, Más, Mis Horas, Mis Métricas, Cuarentenas activas, Actas APPCC con búsqueda `VEND-0101` y apertura del acta A4 oficial, Bandeja sin conexión y Mapa de Ruta vacío. Después se probó el comportamiento a `1280 × 720` y tras redimensionar.
3. **Coordinación (`1280 × 720` y `1440 × 900`):** login, Triaje y Avisos, Mapa Territorial (filtros, KPIs, ficha de sede y modal «Asignar técnico»), Preventivo y Sanitario (Semáforos, Indicadores, Listado de Órdenes, Actas de Merma APPCC, Retiradas Sanitarias, Desgaste y Ciclos, Barrido Sanitario), Métricas y BI (Cuadro de Mandos, Pistas de Auditoría, Registro de Jornada y Horas, Generar Informe Ejecutivo), Cargas y Rutas (Órdenes de Carga, Ruta del día, Agendas), Analítica de Repuestos, Pareto Causas Raíz, Planogramas, Catálogo y Taller, Stock Furgonetas, Reintegros, Parque de Máquinas, Administración (Sedes, Zonas Operativas, Parque de Máquinas, Personal Interno), Ausencias.
4. **Coordinación móvil (`360 × 800`):** cabecera, cajón lateral, Métricas y BI y Pistas de Auditoría.
5. **Portal de Sede:** login con código de sede y clave de desarrollo; pestañas Máquinas e Incidencias, Control Higiénico y Certificados (incluido certificado A4 y aviso de máquina pendiente), Reintegros e Histórico y Albaranes; modal «Reportar avería» y cierre con `Escape`; revisión a `1280 × 720` y `360 × 800`.
6. **Reponedor:** login y vista autenticada a `360 × 800`.
7. Las mediciones se hicieron con evaluaciones en la página (`innerWidth`, `scrollWidth`, `clientWidth`, rectángulos y estilos calculados) y con capturas de pantalla del viewport.

---

## 3. Hallazgos

### H-47-UI-01 · Alta · «Asignar técnico» abre un modal vacío cuando la sede solo tiene una tarea preventiva sin asignar

- **Dónde:** Coordinación > Mapa Territorial > ficha de `SEDE-BCN-01` > botón «Asignar técnico».
- **Qué ocurre:** la ficha indica «1 tarea(s) activa(s)» y ofrece el botón, pero el modal muestra «SEDE-BCN-01 · 0 incidencia(s) pendiente(s)», lista vacía y CTA «Asignar 0 incidencia(s)» deshabilitado. No hay explicación ni acceso a la orden preventiva.
- **Evidencia:**
  - `/api/coordinator/map/active-incidents` devuelve `total_preventives: 1`, `total_incidents: 0`, `has_unassigned: true`.
  - El modal no distingue entre incidencias y tareas preventivas; el usuario queda en un callejón sin salida.
- **Impacto:** acción principal engañosa; el coordinador no puede asignar la tarea preventiva desde ese flujo.
- **Corrección (2026-12-19):** el mapa distingue sedes solo preventivas (`isPreventiveOnlySite`) y excluye `has_unassigned` preventivo de `isUnassignedSite`; la ficha muestra «Preventivo sin asignar» y «Ver preventivo», que abre `Preventivo y Sanitario > Listado de Órdenes`. Verificado en la repetición (§3 bis).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-02 · Media · La guía de credenciales demo sigue desplegada con sesión de Técnico en escritorio

- **Dónde:** shell global, `#profile-credentials-guide` (`public/assets/js/app.js`).
- **Qué ocurre:** al abrir o recargar a `1280 × 720` con sesión técnica activa, la franja de credenciales demo aparece desplegada y no se oculta al autenticar. El botón muestra «Ocultar credenciales demo».
- **Evidencia:**
  - Medición tras recarga con sesión técnica: guía visible de `1200 × 73 px` en `x=40 y=65`; `.vg-tech-route-header` desplazada a `y=235`.
  - `showCredentialsGuide` nace en `true` a partir de `701 px` (`window.matchMedia('(min-width: 701px)')`).
  - La condición de la guía solo excluye `currentView === 'coordinator' && isCoordinatorAuthenticated`; no excluye Técnico ni Sede autenticados.
  - En Reponedor a `360 px` la guía permanece abierta tras iniciar sesión si se abrió desde el login (ocupa la parte superior y empuja el contenido a `y≈430`).
- **Impacto:** incumple la consolidación de cáscara (`Q1`/M47), añade ruido de demo en uso real y desplaza la cabecera y el contenido. Workaround: pulsar «Ocultar credenciales demo».
- **Corrección (2026-12-19):** `app.js` pliega la guía al autenticar y en `created()` cuando la sesión restaurada ya está autenticada; el botón manual sigue disponible. Verificado con login Técnico y recarga con sesión (§3 bis).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-03 · Media · Personal Interno a `1280 × 720`: el badge «Activo» se parte en dos líneas y los correos se cortan por letra

- **Dónde:** Coordinación > Administración > Personal Interno, tabla `.admin-users-table`.
- **Qué ocurre:** en todas las filas visibles el badge «Activo» se divide como «Activ» / «o» y el correo se corta a mitad de palabra (`carlos.ruta@vendguard.intern` / `al`).
- **Evidencia:**
  - Badge medido: `51 × 37.5 px`; líneas de texto de `27.5 px` («Activ») y `6.7 px` («o»); altura de fila `102.8 px`.
  - CSS: las columnas fijas de `.admin-users-table` suman `1143 px` (250 + 170 + 145 + 135 + 100 + 78 + 265) sobre unos `981 px` útiles a `1280 px`.
  - M45 añadió `white-space: normal` a los badges y `overflow-wrap: anywhere` a las celdas de `.admin-users-table`, lo que permite partir palabras dentro del badge y del correo.
- **Impacto:** legibilidad degradada en la tabla principal de administración de personal.
- **Corrección (2026-12-19):** a 1024–1439 px se compactan columnas y padding, el correo conserva `overflow-wrap: normal` y el badge de estado usa `white-space: nowrap`. Verificado a 1280 px (§3 bis).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-04 · Media · Tablas de Coordinación apretadas o con columnas de acción fuera de vista a `1280 × 720`

- **Dónde:** Catálogo y Taller, Actas de Merma APPCC, Desgaste y Ciclos, Listado de Órdenes y Planogramas.
- **Qué ocurre:**
  - **Catálogo y Taller (Catálogo Maestro):** la tabla mide `1123 px` dentro de `.vg-table-wrap` de `981 px`. La columna **ACCIONES** (Editar / Desactivar) queda completamente fuera de pantalla y el scroll horizontal solo aparece al final de las 13 filas.
  - **Actas de Merma APPCC:** `scrollWidth 1072` frente a `clientWidth 941`; códigos `ACTA-MERMA-2026-0003` y fechas partidos en varias líneas.
  - **Desgaste y Ciclos:** `1041` frente a `983`; la última columna queda recortada.
  - **Listado de Órdenes:** `1091` frente a `983`; el botón «Ver detalle» queda visible, pero la tabla exige arrastre horizontal.
  - **Planogramas:** acciones (Editar / Dar de baja) apiladas en vertical; filas más altas de lo necesario.
- **Impacto:** pérdida de densidad y acciones difíciles de descubrir en escritorio estándar. Workaround: scroll horizontal dentro de la tabla.
- **Corrección (2026-12-19):** CSS compacto a `<=1439px` para las cinco tablas; Catálogo, Órdenes, Desgaste, APPCC y Planogramas caben en su contenedor a 1280 px y las acciones quedan visibles (Planogramas y Catálogo en una fila; APPCC con código y fecha íntegros). Verificado en la repetición (§3 bis).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-05 · Media · La cabecera del Técnico incumple el objetivo compacto en móvil con contenido

- **Dónde:** Técnico móvil > `.vg-tech-route-header` a `360 × 800`.
- **Qué ocurre:** con contenido que provoca scrollbar vertical (ancho útil `345 px`), la cabecera crece de `62 px` a `104 px`: la identidad ocupa una fila completa y las acciones bajan a una segunda fila. Ocurre en Furgoneta, Más y Preventivo; en estado vacío sin scrollbar mide `62 px`.
- **Evidencia:** `flex-wrap: wrap` en `.vg-tech-route-header` combinado con el ancho útil reducido por la barra de desplazamiento.
- **Impacto:** rompe el objetivo M47 de cabecera compacta de `56–64 px` en las pantallas con más contenido.
- **Corrección (2026-12-19):** la cabecera móvil no envuelve filas (`flex-wrap: nowrap`), la identidad se encoge con elipsis y las acciones conservan su ancho. Medida en `62 px` con scroll en Averías, Furgoneta y Preventivo (§3 bis).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-06 · Media · Botón «Actualizar» de Preventivo Técnico por debajo del objetivo táctil

- **Dónde:** Técnico móvil > Preventivo > `public/assets/js/components/TechnicianPreventiveRouteTab.js`.
- **Qué ocurre:** el botón «Actualizar» mide `92 × 36 px`, por debajo del mínimo táctil de `44 px` que fija M47 para controles móviles.
- **Impacto:** objetivo táctil reducido en una acción de uso frecuente en campo.
- **Corrección (2026-12-19):** el botón «Actualizar» de Preventivo Técnico usa `min-height: 44px; min-width: 44px`. Medido en `92 × 44 px` a 360 px (§3 bis).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-07 · Media · Filtros de «Pistas de Auditoría» rotos a `360 × 800`

- **Dónde:** Coordinación móvil > Métricas y BI > Pistas de Auditoría (`public/assets/js/components/AuditLogViewer.js`).
- **Qué ocurre:** la barra de filtros se distribuye en filas desordenadas:
  - los selects ocupan `240 px`;
  - el campo «ID Entidad» conserva un ancho fijo de `100 px` y se ve truncado;
  - la «a» del rango de fechas cae sola en una línea entre los dos campos de fecha;
  - «Filtrar» queda desalineado.
- **Evidencia:** captura a `360 × 800`; `.audit-log-filters` usa `display:flex; flex-wrap:wrap`, los selects `flex: 0 1 240px` y el input de ID mantiene `style="width: 100px"`. La tabla mide `848 px` dentro de un contenedor de `279 px` (scroll horizontal esperado en tabla ancha).
- **Impacto:** los filtros siguen siendo usables, pero el bloque se percibe roto en móvil.
- **Corrección (2026-12-19):** los selects e ID ocupan filas completas con ancho acotado, el rango de fechas agrupa ambos campos y la «a» en una línea, y «Filtrar» se alinea a ancho completo. Medido a 360 px sin desbordamiento (§3 bis).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-08 · Media · «Ver Certificado» en una máquina con inspección pendiente abre un aviso de error con «Reintentar»

- **Dónde:** Portal de Sede > Control Higiénico y Certificados > `VEND-0102`.
- **Qué ocurre:** la máquina figura como «INSPECCIÓN PENDIENTE», pero ofrece el botón «Ver Certificado». Al pulsarlo se abre el modal de documento oficial con un aviso rojo «Aviso Sanitario (Art. II / RF-PREV-07): No existe ningún Certificado Sanitario oficial vigente para la máquina VEND-0102» y un botón «Reintentar» que no puede resolver nada.
- **Evidencia:** el modal de `VEND-0102` devuelve ese aviso; el certificado de `VEND-0101` sí abre correctamente el documento A4 y cierra con `Escape`.
- **Impacto:** fricción y mensaje de error percibido como fallo cuando el estado real es «aún sin certificado». Sería más claro ocultar o deshabilitar el botón, o mostrar un estado informativo sin «Reintentar».
- **Corrección (2026-12-19):** `SiteSanitaryStatusTab` solo ofrece «Ver Certificado» si hay `certificate_status` o `valid_until`; sin ellos muestra «Sin certificado» con icono. Verificado en `VEND-0102` y `VEND-0101` (§3 bis).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-09 · Baja · Formatos crudos o inconsistentes en la interfaz

- **Dónde y evidencia:**
  - **Actas APPCC (Técnico):** la búsqueda muestra `VEND-0101 · PERISHABLE_FOOD` y la fecha `2026-09-14 08:40:00+00`.
  - **Pistas de Auditoría:** fecha cruda `2026-12-19 07:30:21.70082+00`.
  - **Control Higiénico de Sede:** el aviso dice «Primera inspección sanitaria programada para el 2026-12-20», mientras la misma tabla usa `17/12/2026` y `01/01/2027`.
- **Impacto:** texto técnico expuesto al usuario y formato de fecha inconsistente. No impide operar.
- **Corrección (2026-12-19):** `AuditLogViewer` formatea la marca de tiempo con `formatDateTime` en la tabla y en el modal de detalle; `TechnicianMachineHistoryModal` usa el mismo formateador y traduce `machine_type` con `MACHINE_TYPE_LABELS` (`PERISHABLE_FOOD` → «Comida Perecedera»); `PdoSanitaryCertificateRepository` formatea con `formatDisplayDate` (`dd/mm/aaaa`) las fechas de los avisos sanitarios. Verificado en la repetición (§3 ter).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-10 · Baja · En «Más» del Técnico, abrir «Mis Métricas» no desplaza la vista

- **Dónde:** Técnico móvil > Más > Mis Métricas a `360 × 800`.
- **Qué ocurre:** el panel de métricas se despliega debajo de los seis botones de «Más» sin hacer scroll; el usuario no ve un cambio inmediato y debe bajar manualmente.
- **Impacto:** descubribilidad reducida de una acción recién pulsada.
- **Corrección (2026-12-19):** «Mis Métricas» despliega el panel y lo trae a la vista con `scrollIntoView({ block: 'start' })` y `scroll-margin-top: 84px`; la ruta heredada `selectSection('metrics')` hace lo mismo. Verificado en la repetición (§3 ter).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-11 · Baja · Plurales incorrectos en Parque de Máquinas

- **Dónde:** Coordinación > Parque de Máquinas.
- **Evidencia:**
  - selector de sede: «SEDE-BCN-02 · Torre Glòries - Planta 4 Oficinas (1 máquinas)» (también en otras sedes con una sola máquina);
  - resumen: «Total: 2 máquina(s) instaladas».
- **Impacto:** texto poco cuidado visible en la cabecera de la vista.
- **Corrección (2026-12-19):** `CoordinatorFleetTab` usa `machineCountLabel` e `installedMachinesLabel` para singular y plural («1 máquina», «2 máquinas»; «1 máquina instalada», «2 máquinas instaladas»). Verificado en la repetición (§3 ter).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-12 · Baja · Detalles de shell móvil: pie tapado, selector de 12 px, topbar de 141 px y cajón que oculta el inicio

- **Dónde:** Técnico y Coordinación a `360 × 800`.
- **Evidencia:**
  - **Técnico:** el pie de página queda tapado por la barra inferior fija (`y=724.6..800` frente a nav fija `y=743..800`); el selector de perfil del navbar mide `font-size: 12px`.
  - **Coordinación:** la topbar se apila en tres filas y ocupa `141 px`; el cajón lateral se abre con `scrollTop=111` y deja ocultos arriba «Triaje y Avisos» y parte de «Mapa Territorial»; el botón de cierre mide `41 × 36 px` y el fondo no bloquea el scroll (`body overflow: visible`).
- **Impacto:** pulido de navegación móvil; ninguna función queda bloqueada.
- **Corrección (2026-12-19):** el pie del Técnico reserva el alto de la barra fija (`.vg-app-footer--technician`), el selector de perfil pasa a `14px`, la topbar de Coordinación compacta miga y búsqueda en la primera fila y deja las acciones en una fila con scroll horizontal, el cajón reinicia su `scrollTop` al abrirse, bloquea el scroll del fondo con `body overflow: hidden`, el botón de cierre mide `44 × 44 px` y el fondo restaura el scroll al cerrarse. Verificado en la repetición (§3 ter).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-13 · Baja · KPIs huérfanos a `1280 px`

- **Dónde:** Coordinación > Preventivo y Sanitario > Semáforos; Cargas y Rutas > Ruta del día.
- **Evidencia:** Semáforos preventivos muestra 5 tarjetas en la primera fila y una sola en la segunda; Ruta del día muestra 6 + 1.
- **Impacto:** composición visual desequilibrada en escritorio estándar.
- **Corrección (2026-12-19):** entre 1024 y 1439 px, `.vg-preventive-semaphore-grid` usa 3 columnas (2 filas de 3) y `.vg-route-planner-kpis` usa 4 columnas (4 + 3); a 1440 px conservan la rejilla auto-ajustable original. Verificado en la repetición (§3 ter).
- **Estado:** Cerrado (2026-12-19).

### H-47-UI-14 · Baja · Reponedor conserva el lenguaje visual antiguo con emojis

- **Dónde:** `RestockerView.js` (login y vista autenticada).
- **Qué ocurre:** el login muestra «📦 Ruta de Reposición» y, ya autenticado, aparecen `🚐`, `🟡`, `❄️`, `🟢`, `🧾`, `🗺️`, `🗄️`, `⚠️`, `📋`, `🪙`, `📄`, etc. A `360 × 800` la página alcanza `4826 px` de scroll y se midieron 35 botones de menos de `36 px` de alto.
- **Nota de alcance:** el archivo real es `RestockerRouteView.js` y **no estaba en el diff inicial de la rama**; es deuda preexistente y no una regresión de M44–M47. Se registra porque la pasada de prueba incluyó el perfil Reponedor.
- **Impacto:** incoherencia visual con el sistema «Estudio Cálido» y con la regla de cero emojis ya aplicada a Coordinación, Sede y Técnico.
- **Corrección (2026-12-19):** `RestockerRouteView.js` queda sin emojis ni glifos decorativos (`✓`); los estados y mensajes usan texto plano con los estilos de color existentes. A `<= 640 px`, los botones de la vista tienen `min-height: 44px`. Se actualizaron las expectativas de `restocker_route_view.test.mjs` y `restocker_route_planner_view.test.mjs` y se añadió una guarda de cero emojis para la vista. Verificado en la repetición (§3 ter).
- **Estado:** Cerrado (2026-12-19).

---

## 3 bis. Corrección y repetición de los hallazgos Alta/Media (2026-12-19)

Se corrigieron los 8 hallazgos Alta/Media y se repitieron las pruebas visuales en la app local `http://127.0.0.1:8000` (pestaña incógnita, con el service worker y su caché limpiados para cargar el CSS/JS final) y con los runners Chromium de layout sobre los estilos de producción.

| ID | Comprobación en la repetición | Resultado |
|---|---|---|
| H-47-UI-01 | `Mapa Territorial > SEDE-BCN-01`: tarjeta y botón «Ver preventivo»; clic y navegación | Tarjeta «Preventivo sin asignar», sin botón «Asignar técnico»; abre `Preventivo y Sanitario > Listado de Órdenes` sin modal vacío |
| H-47-UI-02 | Login Técnico a 1280×720 y recarga con sesión | `#profile-credentials-guide` ausente en ambos casos; el botón manual de credenciales sigue disponible en la cabecera |
| H-47-UI-03 | `Administración > Personal Interno` a 1280×720 | Tabla `983/983 px`; badge «Activo» `52×24 px` en una línea; correo completo en una línea; acciones en 2 filas (límite M45) |
| H-47-UI-04 | Tablas de Coordinación a 1280×720 | Catálogo `981/981` con Editar/Desactivar en una fila y visibles; APPCC `941/941` con código y fecha en una línea (cabecera compacta 8.5 px); Órdenes `983/983`; Desgaste `983/983`; Planogramas `983/983` con Editar/Quitar en una fila |
| H-47-UI-05 | Cabecera Técnico a 360×800 en Averías, Furgoneta y Preventivo (con scroll, 345 px útiles) | `62 px` en los tres casos (objetivo 56–64 px) |
| H-47-UI-06 | Botón «Actualizar» de Preventivo Técnico a 360×800 | `92×44 px` |
| H-47-UI-07 | `Métricas y BI > Pistas de Auditoría` a 360×800 | Selects `255 px` sobre `259 px` útiles; ID a ancho completo; fechas `118+118 px` con la «a» en la misma línea; «Filtrar» a ancho completo; documento `345/345 px` sin scroll horizontal |
| H-47-UI-08 | Portal Sede `SEDE-BCN-01 > Control Higiénico y Certificados` | `VEND-0102` muestra «Sin certificado» sin botón; `VEND-0101` conserva «Ver Certificado» |

**Checks automatizados observados tras los cambios:**

- `node tests/unit/AuditLogViewerTest.mjs` (45 aserciones), `SiteSanitaryComponentsTest.mjs` (106), `CoordinatorTerritorialMapTabTest.mjs` (124), `CoordinatorSparePartsTabTest.mjs` (57), `AdminUsersTabTest.mjs` (78), `TechnicianPreventiveRouteTabTest.mjs` (28), `SanitarySpoilageFrontendTest.mjs` (82), `UIComponentsTest.mjs` (72) y `MobileShellLayoutGuardTest.mjs` (21): todos en verde.
- `node tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`: `367/367` aserciones.
- `node tests/Support/UsageWearLayoutBrowserRunner.mjs`: `36/36`.
- `node tests/Support/TechnicianMobileEstudioCalidoLayoutBrowserRunner.mjs`: `361/361`.
- `node tests/Support/SitePortalEstudioCalidoLayoutBrowserRunner.mjs`: `335/335`.
- `node tests/Support/SharedTableLayoutBrowserRunner.mjs`: `60/60`.

**Limitación de la repetición:** la BD local sigue con **0 incidencias activas**; no se sembraron datos. Los flujos activos del Técnico y los listados vacíos de Coordinación/Sede no se pudieron verificar con datos reales, igual que en la corrida inicial.

---

## 3 ter. Corrección y repetición de los hallazgos Baja (2026-12-19)

Se corrigieron los 6 hallazgos Baja y se repitieron las pruebas visuales en `http://127.0.0.1:8000` (pestaña incógnita, service worker y caché limpiados) y los runners Chromium de layout.

| ID | Comprobación en la repetición | Resultado |
|---|---|---|
| H-47-UI-09 | Técnico `360 × 800` > Más > Actas APPCC por máquina (`VEND-0101`); Coordinación > Pistas de Auditoría (tabla y modal); Sede `SEDE-BCN-01` > Control Higiénico | Actas: «VEND-0101 · Comida Perecedera · 1 acta(s)» y fecha «14/9/26, 10:40»; Auditoría: «19/12/26, 8:30» en tabla y «Marca de Tiempo: 19/12/26, 8:30» en el modal; Sede: «Primera inspección sanitaria programada para el 20/12/2026.» (el payload JSON conserva el timestamp crudo) |
| H-47-UI-10 | Técnico `360 × 800` > Más > «Mis Métricas» | `scrollY` pasa de `0` a `336` al abrir; el panel queda visible con su cabecera en `y=325` sobre `800 px` de alto, sin scroll manual |
| H-47-UI-11 | Coordinación > Parque de Máquinas | Selector: «… (1 máquina)» y «… (2 máquinas)»; resumen: «Total: 1 máquina instalada» y «Total: 2 máquinas instaladas»; sin «máquina(s)» |
| H-47-UI-12 | Técnico `360 × 800` (pie y selector de perfil); Coordinación `360 × 800` (topbar y cajón) | Pie: última línea de texto en `y=730`, por encima de la barra fija en `y=743`; selector de perfil `14px` (`170 × 44`). Topbar `105 px` en 2 filas (antes `141 px`), búsqueda en la primera fila y acciones en una fila con scroll (`609/329`); cajón: `scrollTop=0` en `nav` y `aside`, `body overflow: hidden`, cierre `44 × 44 px`, primer ítem en `y=70`; al cerrar se restaura `overflow` |
| H-47-UI-13 | Coordinación `1280 × 720`: Preventivo y Sanitario > Semáforos; Cargas y Rutas > Ruta del día | Semáforos: 6 tarjetas en 2 filas de `3 + 3` (columnas de `317,66 px`); Ruta del día: 7 tarjetas en `4 + 3` (columnas de `237,25 px`) |
| H-47-UI-14 | Reponedor `360 × 800`: login y vista autenticada | Login sin emoji («Ruta de Reposición»); vista autenticada con `0` emojis/glifos decorativos y `0` botones de menos de `36 px` (33 botones visibles, todos `>= 44 px`); sin desbordamiento horizontal; scroll total `4965 px` (antes `4826 px`, mayor por los objetivos táctiles de `44 px`) |

**Checks automatizados observados tras los cambios:**

- `node tests/unit/AuditLogViewerTest.mjs`, `TechnicianMachineHistoryModalTest.mjs`, `CoordinatorFleetTabTest.mjs`, `TechnicianRouteViewTest.mjs`, `CoordinatorDashboardViewTest.mjs`, `MobileShellLayoutGuardTest.mjs` (21/21; 1.21 actualizado a `14px`), `UIComponentsTest.mjs`, `TechnicianMobileZeroEmojiGuardTest.mjs`, `CoordinatorPreventiveComponentsTest.mjs`, `tests/frontend/restocker_route_view.test.mjs` (280/280, con guarda de cero emojis), `restocker_route_planner_view.test.mjs` (54/54) y `coordinator_restock_route_planner.test.mjs` (43/43): todos en verde.
- `node tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`: `367/367`.
- `node tests/Support/TechnicianMobileEstudioCalidoLayoutBrowserRunner.mjs`: `361/361`.
- `node tests/Support/SitePortalEstudioCalidoLayoutBrowserRunner.mjs`: `335/335`.
- `node tests/Support/RestockerSatLayoutBrowserRunner.mjs`: `22/22`; `CashCollectionLayoutBrowserRunner.mjs`: `32/32`; `RestockRoutePlannerLayoutBrowserRunner.mjs`: `38/38`.
- `php -l src/Infrastructure/Repository/PdoSanitaryCertificateRepository.php`: sin errores de sintaxis.
- Se corrigió una aserción obsoleta de `CoordinatorDashboardViewTest.mjs` (6.7/6.8) que aún esperaba el modal de lote vacío para una sede sin incidencias, comportamiento cerrado en H-47-UI-01.

**Limitación de la repetición:** la BD local sigue con **0 incidencias activas**; no se sembraron datos. Los flujos activos del Técnico y los listados vacíos de Coordinación/Sede no se pudieron verificar con datos reales, igual que en las corridas anteriores.

---

## 4. Comprobaciones que pasaron

- Login de Coordinación, Técnico, Sede y Reponedor.
- Portal de Sede a `1280 × 720`: 4 pestañas, certificado A4 de `VEND-0101`, cierre con `Escape`, modal «Reportar avería» a `360 × 800` sin desbordamiento horizontal de página y cierre con `Escape`.
- Coordinación en escritorio: Cuadro de Mandos, Analítica de Repuestos (tabla y paneles inferiores), Pareto Causas Raíz, Pistas de Auditoría (layout de escritorio), Órdenes de Carga, Sedes, Parque de Máquinas (subpestaña de Administración), Zonas Operativas, Ausencias, Reintegros y Stock Furgonetas en estado vacío o con datos.
- Técnico a `360 × 800`: sin desbordamiento horizontal del documento, sin emojis visibles en las vistas M47, estados vacíos correctos, Mis Métricas carga datos, Furgoneta carga stock real, búsqueda de Actas APPCC y A4 oficial, Mapa de Ruta vacío.
- Consola: solo aparece el fallo externo recurrente del webhook de chat n8n (`net::ERR_FAILED`) con su aviso de asistente no disponible, y un `404` de una petición manual a una ruta inexistente. No son errores de la app.

---

## 5. No verificado y limitaciones

- **Flujos activos del Técnico:** la BD local tiene **0 incidencias activas** (`/api/coordinator/incidents` → 0; `?active_only=0` → 0). No se pudieron ver con datos reales:
  - tarjetas `.vg-route-card`, sección «En curso ahora» y banner crítico Art. II;
  - bottom sheet `••• Más`, selector «Pausar», resolver avería;
  - pausa de repuestos, pausa de acceso, checklist, reinspección y oportunista;
  - `.dex`, relevo de turno, conflictos offline y mapas con paradas.
- No se sembraron incidencias ni datos para no alterar la BD local.
- Reintegros, Ausencias y varios listados solo se pudieron revisar en estado vacío.
- La medición a `1440 × 900` fue parcial (comprobaciones concretas, no recorrido completo).
- No se ejecutaron suites automatizadas en la corrida inicial; las validaciones manuales y los checks posteriores están en §3 bis y §3 ter.
- El viewport lógico móvil se probó con ventana física de escritorio y capturas recortadas; las mediciones de layout se hicieron con `preview_debug evaluate` (`innerWidth`, `scrollWidth`, `clientWidth`, rectángulos y estilos calculados).

---

## 6. Reproducción rápida de los hallazgos principales

1. **H-47-UI-01:** Coordinación > Mapa Territorial > `SEDE-BCN-01` > «Asignar técnico». Leer el contador del modal y el estado del CTA.
2. **H-47-UI-02:** abrir la app a `1280 × 720` y entrar (o recargar con sesión) como Técnico. Comprobar `#profile-credentials-guide` y la posición de `.vg-tech-route-header`.
3. **H-47-UI-07:** Coordinación a `360 × 800` > Métricas y BI > Pistas de Auditoría. Observar la barra de filtros y la «a» aislada.
4. **H-47-UI-03 / H-47-UI-04:** Coordinación a `1280 × 720` > Administración > Personal Interno; Catálogo y Taller > Catálogo Maestro; Preventivo y Sanitario > Actas de Merma APPCC y Desgaste y Ciclos.
5. **H-47-UI-05 / H-47-UI-06:** Técnico a `360 × 800` con scroll (Furgoneta, Preventivo). Medir altura de `.vg-tech-route-header` y del botón «Actualizar».
6. **H-47-UI-08:** Sede `SEDE-BCN-01` > Control Higiénico y Certificados > «Ver Certificado» en `VEND-0102`.
