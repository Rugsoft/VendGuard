# Hallazgos · Pruebas visuales y de interfaz del Módulo 45

- **Módulo:** 45 · Rediseño «Estudio Cálido» de Coordinación y subpestañas
- **Especificación:** [`spec.md`](../specs/45-ui-redesign-estudio-calido-coordinator-subtabs/spec.md)
- **Sistema de diseño:** [`design.md`](design.md)
- **Fecha de la corrida:** 2026-12-16
- **Rama:** `re-design-coordinator-subtabs`
- **HEAD de la corrida:** `cce83a20` · `docs(m45): align impeccable evidence and document M45 completion`
- **Entorno:** app local `http://127.0.0.1:8000` contra PostgreSQL local, base de batería.
- **Alcance:** recorrido manual en Chromium a `1440 × 900`, `1280 × 720`, `768 × 1024` y `360 × 800 px`. Sesión real de Coordinador y comprobaciones de Sede, Técnico y Reponedor.
- **Naturaleza:** acta de verificación visual y de UI sobre la aplicación ensamblada. **No sustituye** las suites automatizadas del M45 ni la matriz de trazabilidad.
- **Árbol:** la corrida no modificó código, datos ni configuración. Este documento recoge los hallazgos observados; **H-45-UI-01, H-45-UI-02, H-45-UI-03, H-45-UI-04, H-45-UI-05, H-45-UI-06, H-45-UI-07, H-45-UI-08 y H-45-UI-09 quedan Cerrados (2026-12-16)** y no quedan hallazgos abiertos.

> Se registran **9 hallazgos**: 3 de prioridad alta, 3 media y 3 baja. Los tres altos son defectos observables de layout en pantallas principales: la cabecera del Informe Ejecutivo, la barra de filtros de Auditoría y las columnas de acciones de Administración. Ninguno bloquea la aplicación ni pierde datos, pero degradan la lectura y la operación en escritorio y móvil. **H-45-UI-01, H-45-UI-02, H-45-UI-03, H-45-UI-04, H-45-UI-05, H-45-UI-06, H-45-UI-07, H-45-UI-08 y H-45-UI-09 ya están cerrados** con corrección y regresión en verde.

---

## 1. Resumen ejecutivo

| Orden | ID | Prioridad | Hallazgo | Estado |
|---:|---|---|---|---|
| 1 | **H-45-UI-01** | **Alta** | La cabecera de `ExecutiveReportModal` se rompe en escritorio y el botón de imprimir queda cortado en móvil | **Cerrado (2026-12-16)** |
| 2 | **H-45-UI-02** | **Alta** | Los filtros de `Pistas de Auditoría` se apilan a ancho completo y empujan la tabla fuera de la vista | **Cerrado (2026-12-16)** |
| 3 | **H-45-UI-03** | **Alta** | Las acciones de `Parque de Máquinas` y `Personal Interno` se apilan en tres líneas por fila | **Cerrado (2026-12-16)** |
| 4 | **H-45-UI-04** | **Media** | La barra lateral obliga a hacer scroll interno y oculta navegación principal | **Cerrado (2026-12-16)** |
| 5 | **H-45-UI-05** | **Media** | Tablas anchas ocultan columnas de acción en escritorio y exigen scroll horizontal largo en móvil | **Cerrado (2026-12-16)** |
| 6 | **H-45-UI-06** | **Media** | Las etiquetas QR conservan emojis generados por el backend | **Cerrado (2026-12-16)** |
| 7 | **H-45-UI-07** | **Baja** | La navegación móvil ocupa casi toda la primera pantalla en vistas con subpestañas | **Cerrado (2026-12-16)** |
| 8 | **H-45-UI-08** | **Baja** | Textos truncados, filas infladas y KPIs huérfanos en varias vistas | **Cerrado (2026-12-16)** |
| 9 | **H-45-UI-09** | **Baja** | Modales de Acta de Merma y de QR lanzan peticiones GET duplicadas | **Cerrado (2026-12-16)** |

**Lectura de prioridades:** Alta = layout roto en una superficie principal o acción principal cortada, con workaround; Media = pérdida de densidad, accesibilidad o coherencia visual relevante; Baja = pulido, rendimiento menor o deuda de responsive sin impacto funcional.

---

## 2. Metodología

1. Se comprobó que la app local respondía en `http://127.0.0.1:8000/` y se inició sesión real como Coordinador (`coordinacion@vendguard.internal`).
2. Se recorrieron las vistas de Coordinación: login, Triaje y Avisos, Mapa Territorial, Reintegros, Preventivo y Sanitario (6 subpestañas y modal de Acta Oficial), Planogramas, Cargas y Rutas (6 subpestañas), Catálogo y Taller (4 subpestañas), Stock Furgonetas, Métricas y BI (7 subpestañas, incluido Informe Ejecutivo), Analítica Repuestos, Pareto Causas Raíz y su catálogo, Parque de Máquinas, Administración (Sedes, Zonas Operativas, Parque de Máquinas y Personal Interno), Ausencias. Se abrieron la etiqueta QR individual y el lote A4.
3. Se probaron interacciones puntuales: filtros del Mapa Territorial (técnico con 0 tareas), apertura del modal «Asignar técnico», cambio de subpestañas, apertura y cierre de modales, búsqueda y filtros de tablas.
4. Se repitieron las pantallas clave a `1280 × 720`, `768 × 1024` y `360 × 800 px`, incluida la apertura del menú lateral y del Informe Ejecutivo en móvil.
5. Se contrastaron capturas, DOM, `getBoundingClientRect()`, `scrollWidth`/`clientWidth`, estilos calculados, consola y red.
6. Se inició sesión como Responsable Sede (`SEDE-BCN-01`), Técnico (`jordi.ruta@vendguard.internal`) y Reponedor (`lucia.repostaje@vendguard.internal`) para revisar la carga de sus portales y sus flujos visibles.
7. No se modificaron datos ni código durante la corrida.

---

## 3. Hallazgos detallados

### H-45-UI-01 · Alta · Cerrado (2026-12-16) · La cabecera de `ExecutiveReportModal` se rompe en escritorio y el botón de imprimir queda cortado en móvil

**Qué ocurre.** En `Métricas y BI > Generar Informe Ejecutivo`, la barra superior del modal no mantiene una fila limpia.

- A `1440 × 900 px`, el título «Previsualización de Informe Ejecutivo» y el subtítulo se parten en varias líneas dentro de una columna estrecha. Los botones «Imprimir / Guardar PDF» y «Cerrar» se apilan en vertical, alineados a la izquierda; la cabecera mide 106 px de alto.
- A `360 × 800 px`, el título ocupa tres líneas, el subtítulo se parte y el botón «Imprimir / Guardar PDF» se sale por la derecha de la tarjeta: el grupo mide 354 px de `scrollWidth` dentro de 310 px de `clientWidth`. La hoja A4 mide 515 px de `scrollWidth` dentro de 310 px y recorta columnas y KPIs.

**Evidencia.**

- Medición DOM a 1440 px: `.executive-report-actions` 794 × 106 px; `.vg-action-group` 264 × 82 px; los botones quedan en `y = 32` y `y = 78`, uno encima del otro.
- Medición DOM a 360 px: `.executive-report-actions` `clientWidth = 310`, `scrollWidth = 354`; `.executive-report-print-zone` `clientWidth = 310`, `scrollWidth = 515`.
- El modal se abre y los botones funcionan; no hay error de consola.
- Regresión introducida en `63e6cba0` (`refactor(m45): complete T-M45-07 token and icon parity`): la cabecera pasó de un `div` inline sin envoltura a `.vg-action-group` (`display: flex; flex-wrap: wrap`) y los botones adoptaron `.vg-btn`.

**Causa.** El grupo de acciones puede encogerse porque `.executive-report-actions` reparte el ancho entre el bloque de título y `.vg-action-group`. El bloque de título, con dos `span` inline muy largos, fuerza al grupo a encogerse; al llegar a 264 px los dos botones ya no caben en una fila y se apilan. En móvil, el botón primario de 200 px más el padding lateral supera el ancho útil del grupo.

**Impacto.** El modal principal de informes parece roto en escritorio y pierde la acción principal visible en móvil. El informe se puede abrir y cerrar, pero el botón de impresión queda parcialmente fuera de la tarjeta en pantallas pequeñas.

**Reproducción.**

1. Entrar como Coordinador a `1440 × 900 px`.
2. Ir a `Métricas y BI` y pulsar «Generar Informe Ejecutivo».
3. Observar la cabecera del modal.
4. Redimensionar a `360 × 800 px` y repetir; comprobar el botón de impresión y el scroll horizontal de la hoja.

**Criterio de cierre.** La cabecera debe mantener título y acciones legibles en una sola fila o en dos filas ordenadas, sin apilar los botones en escritorio. En móvil, los botones deben caber dentro del ancho del modal o envolver por botón sin recortar texto. Añadir una prueba de layout a 1440 px y 360 px que mida la cabecera, ambos botones y el `scrollWidth` del botón primario.

**Corrección aplicada (2026-12-16).** La cabecera de `ExecutiveReportModal` usa ahora clases propias (`.executive-report-actions__heading`, `__title`, `__subtitle` y `__buttons`) con estilos en `styles.css`, en lugar de los `span` inline y del grupo flexible anterior. En escritorio, el título y el subtítulo se apilan en columna y `.executive-report-actions__buttons` mantiene los botones en una sola fila con `flex-wrap: nowrap` y `flex: 0 0 auto`. Por debajo de 640 px, la cabecera permite que el grupo baje a una fila propia, los botones envuelven dentro del ancho disponible y cada botón limita su ancho al 100 %. Además, `ExecutiveReportModal` registra un listener de teclado al abrir (`watch.show` / `mounted` / `beforeUnmount`) para cerrarse con `Escape`.

**Verificación (2026-12-16).**

- Medición en la app real a 1440 px: la cabecera mide 62 px de alto; ambos botones comparten `top = 33` (izquierda 782, derecha 992) y quedan dentro de la cabecera (`scrollWidth = clientWidth = 794`); pulsar `Escape` cierra el modal.
- Medición en la app real a 360 px: la cabecera mide 310 px con `scrollWidth = clientWidth = 310`; «Imprimir / Guardar PDF» ocupa de `x = 24` a `x = 224` (200 px) y «Cerrar» baja a la línea siguiente, ambos íntegros dentro de la tarjeta.
- La hoja A4 conserva su propio scroll horizontal a 360 px (`scrollWidth = 515` dentro de 310 px); esta corrección cubre la cabecera, el botón de impresión y el cierre con `Escape`, no la vista previa A4.
- `node tests/unit/ExecutiveReportModalTest.mjs` → **25/25** aserciones (4.6, 4.7 y nueva 4.8 de cierre con `Escape`).
- `node tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs` → **367/367** aserciones en los 4 viewports (incluidas comprobaciones de cabecera y cierre con `Escape` y «Cerrar»).

**Archivos relacionados.**

- `public/assets/js/components/ExecutiveReportModal.js`
- `public/assets/css/styles.css`
- `public/assets/js/views/CoordinatorMetricsView.js`
- `public/assets/css/design-tokens.css`
- `tests/unit/ExecutiveReportModalTest.mjs`
- `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`

---

### H-45-UI-02 · Alta · Cerrado (2026-12-16) · Los filtros de `Pistas de Auditoría` se apilan a ancho completo

**Qué ocurre.** En `Métricas y BI > Pistas de Auditoría`, la barra de filtros se rompe a `1440 × 900 px`. Los selectores «Todas las Entidades» y «Todas las Acciones», los dos campos de fecha y el botón «Filtrar» ocupan filas completas y la tabla queda empujada fuera del primer viewport. Sólo el campo «ID Entidad» conserva un ancho compacto de 100 px, por lo que la barra mezcla controles estrechos y controles de todo el ancho.

Además, el botón «Ver JSON» de la tabla parte su etiqueta en dos líneas dentro de la columna de detalles.

**Evidencia.**

- Los controles afectados tienen la clase `.vg-input`; `design-tokens.css` define `.vg-input { width: 100%; }` y el template no fija un ancho propio para los selects ni para los inputs de fecha.
- El input «ID Entidad» conserva `style="width: 100px"`, por eso sí mantiene su tamaño.
- El screenshot a 1440 px muestra la barra de filtros con varias filas verticales; la tabla empieza por debajo del borde inferior del viewport.
- Regresión introducida en `63e6cba0` (`refactor(m45): complete T-M45-07 token and icon parity`): el commit añadió `class="vg-input"` a los selects y fechas que antes sólo tenían estilos inline con ancho natural.

**Causa.** La clase compartida `.vg-input` está pensada para formularios en columna (`width: 100%`), pero aquí se aplica a controles de una barra de filtros en flex sin `width: auto` ni base flex.

**Impacto.** Cada consulta de auditoría exige hacer scroll para ver la tabla, y la barra ocupa espacio desproporcionado en una pantalla de control. El botón «Ver JSON» parte la etiqueta y aumenta la altura de cada fila.

**Reproducción.**

1. Entrar como Coordinador a `1440 × 900 px`.
2. Ir a `Métricas y BI` y abrir la subpestaña «Pistas de Auditoría».
3. Observar la barra de filtros y la posición inicial de la tabla.
4. Revisar la columna de acciones de cualquier fila.

**Criterio de cierre.** Los filtros deben conservar un ancho natural o una base común dentro de la barra (por ejemplo `width: auto`, `flex: 0 1 auto` o una rejilla de filtros). El botón «Ver JSON» debe permanecer en una línea. Añadir una prueba de layout que mida la altura de la barra y la visibilidad de la tabla a 1440 px.

**Corrección aplicada (2026-12-16).** La barra de filtros lleva la clase `.audit-log-filters`; los dos `select` y los dos `input[type=date]` usan `.audit-filter-control`, que sobrescribe el `width: 100%` de `.vg-input` con ancho natural, `min-width: 0` y `max-width: 100%`. Los selectores usan `flex: 0 1 240px` para caber en la fila sin ocupar todo el ancho. El botón «Ver JSON» añade `.audit-json-button` con `white-space: nowrap`.

**Verificación (2026-12-16).**

- Medición en la app real a 1440 px: la barra de filtros mide 65 px de alto; los dos `select` comparten `top = 357` (240 px cada uno) y los dos campos de fecha comparten `top = 359` (128 px cada uno). La tabla empieza en `y = 442`, dentro del primer viewport.
- El botón «Ver JSON» mide 97 × 30 px, con `white-space: nowrap` y `scrollWidth = clientWidth = 95`; la etiqueta queda en una línea.
- En 360 px los controles se reparten en filas propias sin desbordamiento horizontal del documento.
- `node tests/unit/AuditLogViewerTest.mjs` → **40/40** aserciones (nuevas 7.6 y 7.7).
- `node tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs` → **275/275** aserciones en los 4 viewports, incluida la nueva comprobación de filtros compactos y «Ver JSON» en una línea para Auditoría.

**Archivos relacionados.**

- `public/assets/js/components/AuditLogViewer.js`
- `public/assets/css/design-tokens.css`
- `public/assets/css/styles.css`
- `tests/unit/AuditLogViewerTest.mjs`
- `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`

---

### H-45-UI-03 · Alta · Cerrado (2026-12-16) · Las acciones de `Parque de Máquinas` y `Personal Interno` se apilan en tres líneas por fila

**Qué ocurre.** En `Administración > Parque de Máquinas`, cada fila muestra la columna de acciones en tres alturas: «Editar» arriba, «Trasladar» y «Baja» en la segunda línea, y «QR» en una tercera línea. En `Administración > Personal Interno` ocurre lo mismo con «Editar», «Clave» y «Baja», cada uno en su propia línea.

Las filas crecen hasta más de 130–150 px y la densidad de la tabla cae: en Personal Interno sólo caben tres personas en el primer viewport a `1440 × 900 px`.

**Evidencia.**

- Capturas a 1440 px de ambas tablas: los botones de la última columna aparecen alineados a la derecha pero repartidos en tres filas.
- El template de `AdminMachinesTab.js` agrupa los botones en `.vg-row-actions`; el de `AdminUsersTab.js` hace lo mismo.
- `.vg-row-actions` define `display: inline-flex; flex-wrap: wrap; max-width: 100%`. La columna de acciones recibe un ancho estrecho y los botones con icono y texto no caben en dos filas.
- El contenedor `.vg-row-actions` existe desde `f11fc932`; M45 tocó ambos componentes en `eba35838` (`refactor(m45): complete T-M45-08 zero emoji guard and parity`). El defecto persiste en la rama.

**Causa.** La última columna de la tabla se estrecha hasta el ancho mínimo de su contenido y `.vg-row-actions` envuelve cada botón en una línea nueva. Los botones `.vg-btn-sm` con icono y etiqueta ocupan más ancho que el hueco disponible.

**Impacto.** Las dos tablas administrativas principales pierden densidad y obligan a hacer scroll vertical para ver pocas filas. Las acciones siguen siendo pulsables, pero el patrón visual parece roto en escritorio.

**Reproducción.**

1. Entrar como Coordinador a `1440 × 900 px`.
2. Ir a `Administración > Parque de Máquinas` y observar la columna ACCIONES.
3. Cambiar a la subpestaña `Personal Interno` y repetir.

**Criterio de cierre.** La columna de acciones debe reservar ancho suficiente para mostrar los botones en una fila o, como máximo, en dos filas equilibradas; no debe apilar tres botones en tres líneas a 1440 px. Añadir una comprobación de layout en navegador real para ambas tablas.

**Corrección aplicada (2026-12-16).** Ambas tablas usan ahora `table-layout: fixed` con anchos de columna definidos en `styles.css` (clases `.admin-machines-table` y `.admin-users-table`), en lugar de anchos inline dispersos en los `<th>`. La columna de acciones recibe 333 px en Parque de Máquinas y 265 px en Personal Interno a escritorio, con `.vg-row-actions { flex-wrap: nowrap }`, suficiente para los cuatro y tres botones en una sola fila. Por debajo de 1350 px, la media query ajusta las columnas (235 px y 200 px para acciones con `flex-wrap: wrap`), de modo que los botones ocupan como máximo dos filas y la tabla cabe sin scroll horizontal a 1280 px. Las celdas permiten `overflow-wrap: anywhere` para que los textos largos no desborden las columnas fijas. Tras una segunda revisión visual a 1280 px y 1440 px se añadió un ajuste adicional en `styles.css`: las cabeceras (`thead th`) pasan a `white-space: normal` con `padding: 12px 12px` y las insignias (`.badge`) dentro de `tbody td` pasan a `white-space: normal; max-width: 100%;` para evitar que «Bebidas calientes (Café e infusiones)» pise `Estado Operativo`, que los roles largos pisen `Carga de Averías` o que se solapen `Estado Operativo`, `Carga de Averías` y `Guardia de Frío`.

**Verificación (2026-12-16).**

- Medición en la app real a 1440 px: Parque de Máquinas y Personal Interno ocupan 1143 px dentro de 1143 px (`scrollWidth = clientWidth`); todos los botones de acción comparten una sola fila (`btnRows: [1]`), `VEND-0101` queda en una línea junto al botón QR y ninguna cabecera ni insignia `.badge` desborda su celda (`thOv = []`, `tdOv = []`).
- Medición en la app real a 1280 px: ambas tablas ocupan 983 px dentro de 983 px sin scroll horizontal (`btnRows: [2]`); `Estado Operativo`, `Carga de Averías`, `Guardia de Frío` y las insignias «Bebidas calientes (Café e infusiones)» y «Cargador / Reponedor de Ruta» quedan contenidas dentro de sus celdas sin solapes (`thOv = []`, `tdOv = []`).
- `node tests/unit/AdminMachinesTabTest.mjs` → **71/71** aserciones (8.10 y nueva 8.11).
- `node tests/unit/AdminUsersTabTest.mjs` → **78/78** aserciones (7.11 y nueva 7.12).
- `node tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs` → **327/327** aserciones en los 4 viewports (incluidas comprobaciones de cero desbordamiento en cabeceras e insignias sobre fixtures con `HOT_DRINKS`, `RESTOCKER` y `COORDINATOR`).

**Archivos relacionados.**

- `public/assets/js/components/AdminMachinesTab.js`
- `public/assets/js/components/AdminUsersTab.js`
- `public/assets/css/styles.css`
- `tests/unit/AdminMachinesTabTest.mjs`
- `tests/unit/AdminUsersTabTest.mjs`
- `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`
- `tests/frontend/coordinator_estudio_calido_layout_harness.html`

---

### H-45-UI-04 · Media · Cerrado (2026-12-16) · La barra lateral obliga a hacer scroll interno y oculta navegación principal

**Qué ocurre.** En escritorio, la barra lateral no muestra todos los grupos de navegación sin hacer scroll interno.

- A `1440 × 900 px` quedan fuera de la vista `Parque de Máquinas`, `Administración` y `Ausencias`.
- A `1280 × 720 px` desaparecen desde `Métricas y BI` en adelante.
- La marca superior se trunca en escritorio como `VendGuard · Coordinaci…`.
- En tableta y móvil la barra se convierte en un panel lateral correcto, pero el bloque de usuario fijo inferior reduce el área visible de la lista.

**Evidencia.**

- Captura a 1440 px: la lista visible termina en `Pareto Causas Raíz`; las siguientes entradas están detrás del pie fijo.
- Medición a 1280 px: `.vg-sidebar` con `overflow-y: auto`; la barra visible se corta tras `Stock Furgonetas`.
- El documento no tiene desbordamiento horizontal (`scrollWidth = clientWidth = 1425` a 1440 px).

**Causa.** La navegación de Coordinación tiene doce entradas y cuatro cabeceras de grupo dentro de una columna de 240 px, con un pie de usuario y botones fijos que consumen la parte inferior del alto de viewport.

**Impacto.** Algunas vistas principales no están visibles en la carga inicial y el usuario debe descubrir el scroll interno de la barra. La marca truncada reduce la identificación del panel.

**Reproducción.** Abrir la app como Coordinador a `1440 × 900` y luego a `1280 × 720`; observar la barra lateral y la marca superior.

**Criterio de cierre.** La navegación debe hacer visible al menos una pista de que hay más elementos, compactar las cabeceras o grupos, o reservar un alto que evite ocultar vistas principales en 900 px. La marca debe caber completa en escritorio.

**Corrección aplicada (2026-12-16).** La barra lateral compacta su navegación en escritorio: ítems de 32 px, grupos y etiquetas con menos margen, y pie de usuario más bajo (165 px frente a 185 px). La marca reduce su padding y separación para que «VendGuard · Coordinación» quepa completa en 240 px en escritorio, y en el cajón móvil (`@media (max-width: 1023px)`) el ancho pasa a 290 px (`max-width: 86vw`) con `padding: 0 10px` y `gap: 6px` para que «VendGuard · Coordinación» no se trunque a 360 px. El `<nav>` queda dentro de `.vg-sidebar__nav-wrap`, que muestra un degradado inferior y una barra de scroll fina cuando el alto es corto (`max-height: 820px`), como pista de que hay más elementos. El pie usa clases propias en lugar de estilos inline.

**Verificación (2026-12-16).**

- Medición en la app real a 1440 × 900 px: la marca ocupa 177 px de 177 px disponibles (`scrollWidth = clientWidth`); la navegación mide 679 px de alto con `scrollHeight = clientHeight = 679`; los 14 ítems están visibles, incluido «Ausencias» (`lastVisible = true`); el degradado inferior queda en `opacity = 0`.
- Medición en la app real a 1280 × 720 px: la marca sigue completa (177/177); la navegación tiene 615 px de contenido en 499 px visibles y el degradado inferior queda en `opacity = 1` como pista de scroll; el pie mide 165 px.
- Medición en la app real a 360 × 800 px (cajón abierto de 290 px): la marca «VendGuard · Coordinación» mide `scrollWidth = clientWidth = 177`, sin truncado.
- `node tests/unit/CoordinatorLoginShellGuardTest.mjs` → **18/18** aserciones (1.14 y nueva 1.17).
- `node tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs` → **367/367** aserciones en los 4 viewports, con comprobaciones de marca completa tanto en escritorio (1440/1280) como en el cajón móvil (768/360).

**Archivos relacionados.**

- `public/assets/js/views/CoordinatorDashboardView.js`
- `public/assets/css/styles.css`
- `tests/unit/CoordinatorLoginShellGuardTest.mjs`
- `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`

---

### H-45-UI-05 · Media · Cerrado (2026-12-16) · Tablas anchas ocultan columnas de acción en escritorio y exigen scroll horizontal largo en móvil

**Qué ocurre.** Varias tablas mantienen un ancho de escritorio dentro de un contenedor con scroll horizontal interno.

- `Preventivo y Sanitario > Listado de Órdenes`: a 1440 px la columna ACCIONES queda cortada hasta hacer scroll horizontal.
- `Preventivo y Sanitario > Actas de Merma APPCC`: la acción «Acta A4» queda fuera de la vista inicial a 1440 px.
- `Métricas y BI > Desglose Multidimensional`: la columna `ESTADO SLA` queda cortada al abrir la pestaña.
- En `360 × 800 px`, `Listado de Órdenes` mantiene una tabla de 1199 px dentro de un `.vg-table-wrap` de 319 px.

**Evidencia.**

- Medición móvil de `.vg-table-wrap` en `Listado de Órdenes`: `clientWidth = 319`, `scrollWidth = 1199`.
- Capturas a 1440 px de `Listado de Órdenes` y `Actas de Merma APPCC`: los botones de acción no aparecen en la primera vista y la tabla muestra scroll horizontal.
- El documento no desborda; el scroll es interno (`scrollWidth = clientWidth` en el documento).

**Causa.** Las tablas no tienen una versión de tarjetas para móvil ni una columna de acción fija; el ancho mínimo de las celdas supera el contenedor incluso en escritorio.

**Impacto.** Las acciones principales de órdenes preventivas y actas sanitarias quedan ocultas hasta desplazar la tabla. En móvil el desplazamiento horizontal es largo y poco evidente.

**Reproducción.**

1. Abrir `Preventivo y Sanitario > Listado de Órdenes` a 1440 px y comprobar la columna ACCIONES.
2. Abrir `Actas de Merma APPCC` y buscar «Acta A4».
3. Redimensionar a 360 px y medir el ancho de la tabla.

**Criterio de cierre.** Fijar la columna de acciones o mostrar una tarjeta por fila en móvil; reducir el ancho mínimo de las columnas de texto. Añadir una comprobación de layout a 1440 y 360 px que verifique que la acción principal es visible sin desplazamiento lateral o que existe una indicación clara de scroll.

**Corrección aplicada (2026-12-16).** Las tres tablas compactan sus celdas para caber a 1440 px: `Listado de Órdenes` reduce el padding a 10 px, `Actas de Merma APPCC` a 8 × 6 px y `Desglose Multidimensional` a 10 px. Por debajo de 1350 px, las columnas de acciones de Preventivo quedan fijas a la derecha (`position: sticky; right: 0`) con fondo opaco para que «Ver detalle» y «Acta A4» sigan visibles mientras se desplaza el resto de columnas. Las tres tablas muestran una pista explícita («Desliza horizontalmente para ver más columnas →») cuando el ancho es menor que 1440 px.

**Verificación (2026-12-16).**

- Medición en la app real a 1440 × 900 px: `Listado de Órdenes` ocupa 1143 px dentro de 1143 px (`scrollWidth = clientWidth`), con «Ver detalle» visible (`x = 1291–1394` dentro de `260–1405`); `Actas de Merma APPCC` ocupa 1101 px dentro de 1101 px, con «Acta A4» visible (`x = 1259–1347` dentro de `281–1384`); `Desglose Multidimensional` ocupa 1101 px dentro de 1101 px y la cabecera «Estado SLA» termina en `x = 1383` dentro de `281–1384`. Las pistas de scroll quedan ocultas en escritorio.
- Medición en la app real a 360 × 800 px: sin desbordamiento horizontal del documento (`scrollWidth = clientWidth = 345`). En `Listado de Órdenes` la acción «Ver detalle» queda visible (`x = 219–322` dentro de `12–333`) y la pista de scroll está visible; en `Actas de Merma APPCC` «Acta A4» queda visible (`x = 187–275` dentro de `33–312`) y la pista está visible; en `Desglose Multidimensional` la pista de scroll está visible sobre la tabla desplazable.
- `node tests/unit/CoordinatorPreventiveComponentsTest.mjs` → **73/73** aserciones (nueva 5.6).
- `node tests/unit/SanitarySpoilageFrontendTest.mjs` → **77/77** aserciones (nueva 6.9).
- `node tests/unit/MetricComponentsTest.mjs` → **30/30** aserciones (nueva 3.7).
- `node tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs` → **313/313** aserciones en los 4 viewports, con 12 comprobaciones nuevas de estas tres tablas (acción principal visible, sin scroll a 1440 y pista de scroll en pantallas estrechas).

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorPreventiveOrdersTab.js`
- `public/assets/js/components/CoordinatorSanitarySpoilageTab.js`
- `public/assets/js/components/MetricBreakdownTable.js`
- `public/assets/css/styles.css`
- `tests/unit/CoordinatorPreventiveComponentsTest.mjs`
- `tests/unit/SanitarySpoilageFrontendTest.mjs`
- `tests/unit/MetricComponentsTest.mjs`
- `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`
- `tests/frontend/coordinator_estudio_calido_layout_harness.html`

---

### H-45-UI-06 · Media · Cerrado (2026-12-16) · Las etiquetas QR conservan emojis generados por el backend

**Qué ocurre.** En `Parque de Máquinas > Imprimir QR` y `Etiquetas de Sede (A4)`, la etiqueta imprimible incluye emojis en lugar de iconos del sistema: `❄️`, `📍`, `📞` y `☕`. También aparece la insignia `ALIMENTOS FRESCOS · ROTURA DE FRÍO CRÍTICA`.

**Evidencia.**

- El texto renderizado de `QrLabelModal` y `QrBatchPrintView` incluye `❄️`, `📍`, `📞` y `☕`.
- El origen no está en los 50 archivos frontend del guard de M45: `src/Core/Domain/Service/NativeSvgQrRenderer.php` líneas 55 y 136 generan la insignia con `❄️` y la línea de teléfono con `📞`.
- La etiqueta se muestra en la previsualización del modal y en el lote A4.

**Causa.** El renderizador SVG del backend sigue usando caracteres emoji en las cadenas de la etiqueta. M45 limpió emojis en los componentes frontend, pero no puede cambiar el texto que llega desde el backend.

**Impacto.** La superficie impresa no sigue la línea visual «cero emojis» del rediseño y el dibujo de los emojis depende de la fuente del sistema y de la impresora.

**Reproducción.**

1. Abrir `Parque de Máquinas`.
2. Pulsar «Imprimir QR» en una máquina o «Etiquetas de Sede (A4)».
3. Revisar la etiqueta previsualizada y el texto del DOM.

**Criterio de cierre.** Sustituir los emojis del renderizador por texto o iconos SVG monocromos y añadir una comprobación sobre el HTML/SVG generado que rechace emojis en la etiqueta.

**Corrección aplicada (2026-12-16).** `NativeSvgQrRenderer` elimina los cuatro emojis de la etiqueta: los distintivos quedan como «ALIMENTOS FRESCOS · ROTURA DE FRÍO CRÍTICA» y «BEBIDAS Y SNACKS · SERVICIO ESTÁNDAR», la planta/ala se imprime sin prefijo y el bloque de asistencia usa «Asistencia Técnica y Atención Telefónica» sin icono. El renderizador conserva el resto de textos y el diseño SVG.

**Verificación (2026-12-16).**

- `php tests/unit/NativeSvgQrRendererTest.php` → **34/34** aserciones (nuevas 8.1, 8.2 y 8.3). La guarda rechaza emojis en el SVG de perecederos, en el SVG estándar y en el código fuente del renderizador.
- El SVG generado sigue siendo XML válido y conserva los distintivos sanitarios, el teléfono y la ubicación.

**Archivos relacionados.**

- `src/Core/Domain/Service/NativeSvgQrRenderer.php`
- `tests/unit/NativeSvgQrRendererTest.php`
- `public/assets/js/components/QrLabelModal.js`
- `public/assets/js/views/QrBatchPrintView.js`

---

### H-45-UI-07 · Baja · Cerrado (2026-12-16) · La navegación móvil ocupa casi toda la primera pantalla en vistas con subpestañas

**Qué ocurre.** En `Preventivo y Sanitario` a `360 × 800 px`, la barra superior mide unos 197 px y el bloque «MÓDULO PREVENTIVO» apila las seis subpestañas en una tarjeta de casi 260 px. La primera pantalla muestra prácticamente sólo la navegación y el encabezado del panel; la tabla y sus filtros quedan muy por debajo.

**Evidencia.**

- Captura a 360 px de `Preventivo y Sanitario`: seis botones de subpestaña en una columna, cada uno en su línea.
- Medición de la barra superior a 360 px: 197 px de alto.
- La página no tiene desbordamiento horizontal (`scrollWidth = clientWidth = 345`).

**Causa.** La navegación de subpestañas mantiene el mismo patrón de botones apilados que en escritorio y no se convierte en un selector compacto o en una fila desplazable en móvil.

**Impacto.** El usuario móvil necesita un scroll largo antes de llegar al contenido operativo. No impide operar, pero empeora la primera impresión y la eficiencia.

**Reproducción.** Entrar como Coordinador a `360 × 800 px`, abrir `Preventivo y Sanitario` y observar la primera pantalla.

**Criterio de cierre.** En móvil, las subpestañas deben caber en una fila desplazable horizontalmente o en un selector compacto, con la primera tabla visible antes del segundo viewport.

**Corrección aplicada (2026-12-16).** Las barras de subpestañas de Preventivo y Administración usan `.vg-subtabs-card`, `.vg-subtabs-bar`, `.vg-subtabs-label-wrap`, `.vg-subtabs-label`, `.vg-subtabs-note` y `.vg-subtabs-scroll`; Métricas, Repuestos, Stock Furgonetas, Planogramas (`CoordinatorPlanogramTab.js`, con `role="tablist"` y `role="tab"`), Cargas y Rutas (`CoordinatorProductLoadingTab.js`, con `role="tablist"`, `role="tab"`, `.vg-loading-header`, `.vg-loading-subtitle`, `.vg-loading-kpis` y `.vg-loading-filters`) y las dimensiones de `MetricBreakdownTable.js` usan `.vg-subtabs-scroll`. Por debajo de 1024 px, las tarjetas/cabeceras se reducen a una fila de botones con scroll horizontal, se ocultan subtítulos y notas secundarias, y los botones no se parten ni ensanchan el documento aunque un botón largo («Planograma por Máquina (Matriz de Carriles)») supere los 321 px del contenedor móvil. Además, en `Listado de Órdenes`, `Cargas y Rutas` (`Órdenes de Carga`), `Actas de Merma APPCC` (`.vg-spoilage-kpi-grid` y `.vg-spoilage-filters` en 2 columnas y `.vg-spoilage-panel--records` reordenada por encima de cuarentenas solo en móvil), `Personal Interno` (`.vg-admin-users-filters`), `Métricas y BI` (`.vg-metrics-toolbar`, `Desglose Multidimensional` y `AuditLogViewer`) y `Catálogo y Taller` (`.vg-spare-parts-kpis` en rejilla 2 × 2 y `.vg-spare-parts-toolbar` / `.vg-spare-parts-filters`) se compactan KPIs, barras y filtros en móvil para que la primera tabla entre siempre antes del segundo viewport.

**Verificación (2026-12-16).**

- Medición en la app real a 360 × 800 px (primera tabla antes de `y = 800`, con `scrollWidth = clientWidth = 345`):
  - `Preventivo > Listado de Órdenes`: tarjeta de subpestañas de 66 px (`scrollWidth = 1046` en `299` px), primera tabla en `y = 768`.
  - `Preventivo > Actas de Merma APPCC`: KPIs 2 × 2 y filtros 2 × 3 compactos; `spoilage-records-table` baja de `y = 1774` a `y = 764`.
  - `Administración > Parque de Máquinas` (`y = 784`), `Sedes` (`y = 614`) y `Personal Interno` (baja de `y = 849` a `y = 649`).
  - `Métricas y BI > Desglose Multidimensional` (baja de `y = 952` a `y = 738`) y `Pistas de Auditoría` (baja de `y = 982` a `y = 775`).
  - `Repuestos > Catálogo y Taller` (baja de `y = 1211` a `y = 753`) y `Stock Furgonetas` (`y = 380`).
  - `Planogramas`: fila desplazable de 48 px (`scrollWidth = 568` en `321` px), `planogram-product-table` en `y = 760`.
  - `Cargas y Rutas`: seis subpestañas pasan de 5 filas (204 px) a 1 fila desplazable de 48 px (`scrollWidth = 944` en `321` px), `product-loading-orders-table` baja de `y = 1012` a `y = 690`.
- Medición en la app real a 768 × 1024 px: todas las subpestañas mantienen fila desplazable y la primera tabla visible dentro del primer viewport.
- `node tests/unit/CoordinatorLoginShellGuardTest.mjs` → **17/17** aserciones (nueva 1.16).
- `node tests/frontend/coordinator_planogram_tab.test.mjs` → **51/51** aserciones (nueva 5.9).
- `node tests/frontend/coordinator_product_loading_tab.test.mjs` → **82/82** aserciones (nueva 8.18).
- `node tests/unit/SanitarySpoilageFrontendTest.mjs` → **80/80** aserciones (nueva 6.10).
- `node tests/unit/CoordinatorSparePartsTabTest.mjs` → **57/57** aserciones (nueva 7.6).
- `node tests/unit/AdminUsersTabTest.mjs` → **78/78**, `AuditLogViewerTest.mjs` → **43/43**, `MetricComponentsTest.mjs` → **30/30**, `CoordinatorZeroEmojiGuardTest.mjs` → **15/15**.
- `node tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs` → **367/367** aserciones en los 4 viewports (incluidas comprobaciones de fila desplazable, primera tabla antes del segundo viewport y cero overflow en `Actas de Merma`, `Personal Interno`, `Desglose Multidimensional`, `Pistas de Auditoría`, `Catálogo y Taller`, `Planogramas` y `Cargas y Rutas`).

**Archivos relacionados.**

- `public/assets/js/views/CoordinatorDashboardView.js`
- `public/assets/js/views/CoordinatorMetricsView.js`
- `public/assets/js/components/CoordinatorVanStockTab.js`
- `public/assets/js/components/CoordinatorPlanogramTab.js`
- `public/assets/js/components/CoordinatorProductLoadingTab.js`
- `public/assets/js/components/CoordinatorPreventiveOrdersTab.js`
- `public/assets/js/components/CoordinatorSanitarySpoilageTab.js`
- `public/assets/js/components/AdminUsersTab.js`
- `public/assets/js/components/MetricBreakdownTable.js`
- `public/assets/js/components/AuditLogViewer.js`
- `public/assets/js/components/CoordinatorSparePartsTab.js`
- `public/assets/css/styles.css`
- `tests/unit/CoordinatorLoginShellGuardTest.mjs`
- `tests/frontend/coordinator_planogram_tab.test.mjs`
- `tests/frontend/coordinator_product_loading_tab.test.mjs`
- `tests/unit/SanitarySpoilageFrontendTest.mjs`
- `tests/unit/CoordinatorSparePartsTabTest.mjs`
- `tests/frontend/coordinator_estudio_calido_layout_harness.html`
- `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`

---

### H-45-UI-08 · Baja · Cerrado (2026-12-16) · Textos truncados, filas infladas y KPIs huérfanos en varias vistas

**Qué ocurre.** Varios detalles de pulido reducen la legibilidad.

- `Parque de Máquinas`: el placeholder del buscador se corta en «Buscar por código (ej: VEND-0101), modelo o pl:».
- `Zonas Operativas`: el placeholder se corta en «Buscar por código, nombre o código posta…».
- `Administración > Sedes`: nombres y direcciones se truncan (`Carles Coordi…`).
- `RootCauseCatalogModal`: el campo «Nombre vigente» corta la última letra del nombre.
- `Planogramas > Visitas In Situ y FEFO`: la columna ESTADO parte el texto en cuatro líneas y aumenta la altura de la fila.
- `Métricas y BI > Registro de Jornada y Horas`: la rejilla de KPIs deja una tarjeta huérfana en una segunda fila (7 + 1).
- El modal «Ver JSON» de `Pistas de Auditoría` no se cierra con `Escape` aunque el botón «Cerrar» funciona; otros modales, como el catálogo de causas, sí se cierran con `Escape`.

**Evidencia.** Capturas y DOM de cada vista a `1440 × 900`; los truncados proceden de inputs con ancho fijo menor que su placeholder y de celdas con `ellipsis`.

**Causa.** Anchos fijos en buscadores y campos, columnas con texto largo sin formato abreviado y una rejilla de KPIs sin un número de columnas que reparta los ocho indicadores.

**Impacto.** Es deuda de pulido y lectura. No impide operar, pero da una impresión menos cuidada y obliga a buscar el texto completo en otro lugar.

**Reproducción.** Abrir cada vista a 1440 px y revisar los elementos citados.

**Criterio de cierre.** Ajustar anchos de buscadores y campos, resumir la columna ESTADO o usar una etiqueta corta, equilibrar la rejilla de KPIs y añadir cierre con `Escape` al modal de auditoría.

**Corrección aplicada (2026-12-16).** Los buscadores de Parque de Máquinas y Zonas Operativas amplían su ancho máximo a 420 px y los buscadores de `AdminMachinesTab` («Buscar máquina o sede...»), `CoordinatorPreventiveOrdersTab` («Buscar código, modelo o sede...»), `AdminUsersTab` («Buscar nombre, correo o tel...») y `AdminLocationsTab` («Buscar sede o dirección...») adoptan placeholders concisos que caben íntegros a 360 px. En Administración > Sedes, nombre, dirección y contacto dejan de usar `text-truncate` y pasan a `.vg-admin-locations-table__text` con salto de línea. En `RootCauseCatalogModal`, «Nombre vigente» y «Descripción técnica» ocupan toda la fila con `.vg-taxonomy-field--wide`, y la fila de cada solución (`.vg-taxonomy-catalog__solution`) pasa el `<input>` «Nombre de la solución» a su propia fila completa (`grid-column: 1 / -1`) debajo del código y las insignias. En Visitas In Situ y FEFO, la tabla usa la etiqueta corta `Completada` / `Abortada` con `.vg-visit-status-badge` y conserva el texto completo en `title`. La rejilla de KPIs de Registro de Jornada y Horas usa `.vg-work-hours-kpis` con 4 columnas en escritorio, 2 en tablet y 1 en móvil. `AuditLogViewer` registra `keydown` en `mounted`, cierra el modal con `Escape` y retira el listener en `beforeUnmount`. En la verificación posterior (2026-12-17) el placeholder de Parque de Máquinas se acorta a «Buscar código, modelo o planta...» para que quepa íntegro a 360 px.

**Verificación (2026-12-16).**

- App real a 1440 × 900 px: en Sedes, nombre y dirección caben en una línea (`scrollWidth = clientWidth = 225`); «Carles Coordinador» se muestra completo en dos líneas. En `RootCauseCatalogModal`, los campos «Nombre de la solución» pasan de 318 px a 627 px útiles (`scrollWidth = clientWidth = 627`, sin truncado para «Recalibración y ajuste de sonda NTC en cámara»). En Registro de Jornada y Horas, los 8 KPIs se reparten en 2 filas de 4 tarjetas (`grid-template-columns: 277.25px × 4`). En Pistas de Auditoría, `Escape` cierra el modal «Ver JSON».
- App real a 360 × 800 px: los cuatro buscadores caben sin recortar su placeholder (`Parque de Máquinas`: 168 ≤ 213 px; `Listado de Órdenes`: 214 ≤ 251 px; `Personal Interno`: 197 ≤ 229 px; `Sedes`: 172 ≤ 213 px).
- Pruebas unitarias: `CoordinatorFleetTabTest` 26/26, `OperationalZoneManagementTabTest` 54/54, `AdminLocationsTabTest` 101/101, `RootCauseTaxonomyFrontendAndPwaTest` **35/35** (nueva 5.5), `CoordinatorLoginShellGuardTest` **18/18** (nueva 1.17), `CoordinatorPreventiveComponentsTest` 73/73, `AdminMachinesTabTest` 71/71, `AdminUsersTabTest` 78/78, `CoordinatorWorkHoursTabTest` 59/59 y `AuditLogViewerTest` 43/43.
- `node tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs` → **367/367** aserciones en los 4 viewports.

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorFleetTab.js`
- `public/assets/js/components/OperationalZoneManagementTab.js`
- `public/assets/js/components/AdminLocationsTab.js`
- `public/assets/js/components/CoordinatorRootCauseCatalogModal.js`
- `public/assets/js/components/CoordinatorProductLoadingTab.js`
- `public/assets/js/components/CoordinatorPlanogramTab.js`
- `public/assets/js/components/CoordinatorWorkHoursTab.js`
- `public/assets/js/components/AuditLogViewer.js`
- `public/assets/css/styles.css`
- `tests/unit/CoordinatorFleetTabTest.mjs`
- `tests/unit/OperationalZoneManagementTabTest.mjs`
- `tests/unit/AdminLocationsTabTest.mjs`
- `tests/unit/RootCauseTaxonomyFrontendAndPwaTest.mjs`
- `tests/frontend/coordinator_product_loading_tab.test.mjs`
- `tests/unit/CoordinatorWorkHoursTabTest.mjs`
- `tests/unit/AuditLogViewerTest.mjs`
- `tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`

---

### H-45-UI-09 · Baja · Cerrado (2026-12-16) · Modales de Acta de Merma y de QR lanzan peticiones GET duplicadas

**Qué ocurre.** Al abrir el modal «Acta Oficial de Merma APPCC» se realizan dos peticiones idénticas a `/api/sanitary-spoilage-records/37764/official-act`. Al abrir «Imprimir QR» en una máquina se realizan dos peticiones idénticas a `/api/coordinator/machines/1/qr-label`.

**Evidencia.**

- Red del navegador al abrir el modal de acta: `GET .../official-act → 200` dos veces.
- Red al abrir `Imprimir QR`: `GET .../qr-label → 200` dos veces.
- No hay errores de consola ni cambios visibles en la UI.

**Causa probable.** Doble disparo de carga en el montaje del modal o en un watcher del prop de apertura; el detalle exacto requiere revisar los componentes correspondientes.

**Impacto.** Carga innecesaria del backend y trabajo duplicado en cada apertura. No rompe el flujo.

**Reproducción.**

1. Abrir `Preventivo y Sanitario > Actas de Merma APPCC` y pulsar una acción de acta oficial; revisar la pestaña Red.
2. Abrir `Parque de Máquinas` y pulsar «Imprimir QR»; revisar la pestaña Red.

**Criterio de cierre.** Cada modal debe lanzar una sola petición por apertura. Añadir una comprobación de llamadas en la prueba del componente o en el runner de navegador.

**Corrección aplicada (2026-12-16).** `SanitarySpoilageOfficialActModal` sustituye los watchers separados de `modelValue` y `recordId` por un único watcher sobre la clave compuesta `loadKey`; `QrLabelModal` sustituye los watchers de `modelValue` y `effectiveMachineId` y la carga de `mounted` por un único watcher sobre `loadKey`, dejando el watcher de `modelValue` solo para limpiar el estado al cerrar. Así, cuando el padre cambia el identificador y abre el modal en el mismo tick, la carga se dispara una sola vez.

**Verificación (2026-12-16).**

- App real a 1440 × 900 px: al abrir el Acta Oficial de Merma se registra una sola entrada de recurso para `/api/sanitary-spoilage-records/37764/official-act`; al abrir «Imprimir QR» se registra una sola entrada para `/api/coordinator/machines/1/qr-label`.
- `node tests/unit/SanitarySpoilageFrontendTest.mjs` → **79/79** aserciones (nuevas 3.12 y 3.13: una sola petición y un único watcher de carga).
- `node tests/unit/QrCoordinatorComponentsTest.mjs` → **30/30** aserciones (nuevas 2.11 y 2.12: una sola petición al abrir y limpieza sin petición al cerrar).
- `node tests/unit/QrLabelModalScanModeTest.mjs` → **27/27** y `node tests/unit/AdminMachinesTabTest.mjs` → **70/70**.

**Archivos relacionados.**

- `public/assets/js/components/SanitarySpoilageOfficialActModal.js`
- `public/assets/js/components/QrLabelModal.js`
- `public/assets/js/api.js`
- `tests/unit/SanitarySpoilageFrontendTest.mjs`
- `tests/unit/QrCoordinatorComponentsTest.mjs`

---

## 4. Comprobaciones que pasaron

- Login real de Coordinador, Sede, Técnico y Reponedor; carga inicial de cada portal sin errores propios de la app.
- Mapa Territorial: carga de OpenStreetMap, marcador y tarjeta inferior, filtros de técnicos y zonas; al filtrar por un técnico sin tareas aparece el estado vacío correcto; el modal «Asignar técnico» abre y se ve bien.
- `Métricas y BI`: subtablas y periodos; `Métricas de Carga y Reposición` y `Rentabilidad y Explotación` renderizan sus gráficas con los colores de `ChartTheme`; el canvas se redimensiona a 360 px sin desbordar el documento (`279 × 260 px`).
- `Analítica Repuestos`, `Catálogo y Taller`, `Stock Furgonetas`, `Planogramas`, `Cargas y Rutas` y `Ausencias` cargan con sus datos y sin errores de consola.
- `RootCauseCatalogModal` abre, permite revisar causas y soluciones y se cierra con `Escape`.
- `QrLabelModal`, `QrBatchPrintView` y `Acta Oficial de Merma APPCC` abren y muestran su contenido; el lote A4 se genera correctamente.
- `AuditLogViewer` abre el detalle de un evento y su modal «Ver JSON»; el botón «Cerrar» funciona.
- Sin errores de consola propios de la app en las vistas recorridas; los endpoints de Coordinación responden `200`.
- Sin desbordamiento horizontal del documento en las vistas revisadas; los desbordamientos observados son internos de tablas o de la hoja A4 del informe.

---

## 5. Observaciones fuera del alcance de M45

- **Webhook n8n inaccesible al iniciar sesión como Coordinador y Técnico.** `POST https://rugsoft.app.n8n.cloud/webhook/a6c77576-7554-4138-8605-ea2f72c0505e/chat` falla con `net::ERR_FAILED` y el asistente muestra el aviso «VendGuard: el asistente no está disponible (webhook inalcanzable o CORS bloqueado)». No bloquea la app y no forma parte del rediseño.
- **Portales de Sede, Técnico y Reponedor con emojis heredados.** Conservan emojis en pestañas, cabeceras, botones e insignias (`📋`, `🛡️`, `💶`, `📜`, `🧺`, `🚐`, `❄️`…). No están entre los 50 archivos del guard de M45, pero contrastan con el lenguaje visual de Coordinación.
- **Pie de página con terminología de diseño.** El login y el lote QR muestran «Sistema de Diseño «Estudio Cálido»», un texto interno de diseño visible para el usuario final.
- **Estado vacío de Pareto Causas Raíz.** La consulta de últimos 90 días devolvió 0 averías clasificadas en la base local, por lo que la gráfica de Pareto y su desglose no se vieron con datos. Los estados vacíos de Triaje, Reintegros y Retiradas Sanitarias también se deben a falta de datos en la base de la corrida.

---

## 6. No verificado

- Modales compartidos que dependen de una incidencia activa: `IncidentCommentThreadModal`, `ServiceSheetModal`, `SanitarySpoilageLiftModal`, `BatchRecallReportModal`, `BatchRecallExecutionModal` y `TroubleshootingGuideAccordion` en contexto de avería.
- Gráficas de `Pareto Causas Raíz` con datos reales; el estado vacío sí se comprobó.
- Diálogo de impresión del navegador, generación de PDF y salida física de impresión.
- Lector de pantalla, contraste sistemático y navegación completa con teclado.

---

## 7. Orden de corrección propuesto

1. **H-45-UI-01.** Cerrado (2026-12-16): cabecera de `ExecutiveReportModal` corregida en escritorio y móvil con regresión en verde.
2. **H-45-UI-02.** Cerrado (2026-12-16): filtros de `AuditLogViewer` con ancho natural y «Ver JSON» en una línea; regresión en verde.
3. **H-45-UI-03.** Cerrado (2026-12-16): columnas de acciones de `AdminMachinesTab` y `AdminUsersTab` con ancho fijo y botones en una fila a 1440 px (máximo dos por debajo de 1350 px); regresión en verde.
4. **H-45-UI-04.** Cerrado (2026-12-16): barra lateral compacta con los 14 ítems visibles a 900 px, pista de scroll en altos cortos y marca completa en escritorio; regresión en verde.
5. **H-45-UI-05.** Cerrado (2026-12-16): tablas de Preventivo y Métricas compactadas a 1440 px, acciones fijas en móvil y pista de scroll; regresión en verde.
6. **H-45-UI-06.** Cerrado (2026-12-16): emojis retirados del renderizador SVG de etiquetas QR y guarda de cero emojis en la etiqueta generada; regresión en verde.
7. **H-45-UI-07.** Cerrado (2026-12-16): subpestañas en una fila desplazable en móvil y primera tabla visible antes del segundo viewport; regresión en verde.
8. **H-45-UI-08.** Cerrado (2026-12-16): truncados ajustados, estado de Visitas en etiqueta corta, rejilla de KPIs 4 × 2 y cierre con `Escape` en auditoría; regresión en verde.
9. **H-45-UI-09.** Cerrado (2026-12-16): una sola petición por apertura en los modales de acta y QR; regresión en verde.

---

## 8. Nota de mantenimiento

Este acta se actualizará cuando cada hallazgo se corrija: el estado pasará de **Abierto** a **Cerrado (fecha)** y se añadirá la evidencia focalizada que lo demuestre, incluida la comprobación manual reproducible o la prueba de regresión.

**Estado del árbol:** rama `re-design-coordinator-subtabs`, HEAD `862decd0` más el commit de corrección de los dos defectos residuales de móvil documentados en el addendum (rejilla adaptable del acta oficial y placeholder de Parque de Máquinas). La revisión visual no modificó código ni datos. Alteraciones posteriores: creación de este documento y correcciones de H-45-UI-01 (`ExecutiveReportModal.js`, `styles.css`, `ExecutiveReportModalTest.mjs`), H-45-UI-02 (`AuditLogViewer.js`, `styles.css`, `AuditLogViewerTest.mjs`), H-45-UI-03 (`AdminMachinesTab.js`, `AdminUsersTab.js`, `styles.css`, `AdminMachinesTabTest.mjs`, `AdminUsersTabTest.mjs`, `coordinator_estudio_calido_layout_harness.html`, `CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`), H-45-UI-04 (`CoordinatorDashboardView.js`, `styles.css`, `CoordinatorLoginShellGuardTest.mjs`), H-45-UI-05 (`CoordinatorPreventiveOrdersTab.js`, `CoordinatorSanitarySpoilageTab.js`, `MetricBreakdownTable.js`, `styles.css`, `CoordinatorPreventiveComponentsTest.mjs`, `SanitarySpoilageFrontendTest.mjs`, `MetricComponentsTest.mjs`), H-45-UI-06 (`NativeSvgQrRenderer.php`, `NativeSvgQrRendererTest.php`), H-45-UI-07 (`CoordinatorDashboardView.js`, `CoordinatorMetricsView.js`, `CoordinatorVanStockTab.js`, `CoordinatorPlanogramTab.js`, `CoordinatorProductLoadingTab.js`, `CoordinatorPreventiveOrdersTab.js`, `CoordinatorSanitarySpoilageTab.js`, `AdminUsersTab.js`, `MetricBreakdownTable.js`, `AuditLogViewer.js`, `CoordinatorSparePartsTab.js`, `styles.css`, `CoordinatorLoginShellGuardTest.mjs`, `coordinator_planogram_tab.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `SanitarySpoilageFrontendTest.mjs`, `CoordinatorSparePartsTabTest.mjs`, `coordinator_estudio_calido_layout_harness.html`, `CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`) y H-45-UI-08 (`CoordinatorFleetTab.js`, `OperationalZoneManagementTab.js`, `AdminLocationsTab.js`, `CoordinatorRootCauseCatalogModal.js`, `CoordinatorProductLoadingTab.js`, `CoordinatorWorkHoursTab.js`, `AuditLogViewer.js`, `AdminMachinesTab.js`, `AdminUsersTab.js`, `CoordinatorPreventiveOrdersTab.js`, `styles.css`, `CoordinatorFleetTabTest.mjs`, `OperationalZoneManagementTabTest.mjs`, `AdminLocationsTabTest.mjs`, `RootCauseTaxonomyFrontendAndPwaTest.mjs`, `coordinator_product_loading_tab.test.mjs`, `CoordinatorWorkHoursTabTest.mjs`, `AuditLogViewerTest.mjs`, `CoordinatorLoginShellGuardTest.mjs`) y H-45-UI-09 (`SanitarySpoilageOfficialActModal.js`, `QrLabelModal.js`, `SanitarySpoilageFrontendTest.mjs`, `QrCoordinatorComponentsTest.mjs`), las cinco primeras, la séptima y la octava con regresión en `CoordinatorEstudioCalidoLayoutBrowserRunner.mjs`.

---

## 9. Addendum de verificación (2026-12-17)

Tras el commit `862decd0` se repitió el recorrido manual en escritorio (`1440 × 900`, `1280 × 720`) y móvil (`360 × 800`). No hubo errores funcionales, errores de consola propios de la app ni desborde horizontal del documento. Se detectaron dos defectos visuales residuales en móvil y se corrigieron:

- **Acta Oficial de Merma APPCC · etiquetas solapadas a 360 px.** La rejilla de metadatos usaba tres columnas fijas (`repeat(3, minmax(0, 1fr))`): «Certificado higiénico» medía 72 px en una celda de 58 px y se montaba sobre «Fecha de emisión». La rejilla pasa a `repeat(auto-fit, minmax(88px, 1fr))` y la etiqueta admite `overflow-wrap: break-word`. A 360 px se reparte en dos columnas de 90,3 px (sin solapes y con las etiquetas dentro de su celda); a 1440 px conserva tres columnas de 188,2 px. Regresión en `SanitarySpoilageFrontendTest.mjs` (6.11).
- **Parque de Máquinas · placeholder cortado a 360 px.** El texto «Buscar por código (ej: VEND-0101), modelo o planta...» necesitaba 330 px en 295 px disponibles. Se sustituye por «Buscar código, modelo o planta...» (205,7 px en 295 px disponibles). Regresión en `CoordinatorFleetTabTest.mjs` (5.5).

**Verificación (2026-12-17).** App local a `360 × 800` y `1440 × 900`: modal del acta oficial sin solapes en las tres etiquetas y placeholder de Parque de Máquinas completo; sin scroll horizontal del documento. `SanitarySpoilageFrontendTest.mjs` (81/81) y `CoordinatorFleetTabTest.mjs` (27/27) en verde.
