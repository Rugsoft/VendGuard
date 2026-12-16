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
- **Árbol:** la corrida no modificó código, datos ni configuración. Este documento recoge los hallazgos observados; todos quedan **Abiertos**.

> Se registran **9 hallazgos**: 3 de prioridad alta, 3 media y 3 baja. Los tres altos son defectos observables de layout en pantallas principales: la cabecera del Informe Ejecutivo, la barra de filtros de Auditoría y las columnas de acciones de Administración. Ninguno bloquea la aplicación ni pierde datos, pero degradan la lectura y la operación en escritorio y móvil.

---

## 1. Resumen ejecutivo

| Orden | ID | Prioridad | Hallazgo | Estado |
|---:|---|---|---|---|
| 1 | **H-45-UI-01** | **Alta** | La cabecera de `ExecutiveReportModal` se rompe en escritorio y el botón de imprimir queda cortado en móvil | **Abierto** |
| 2 | **H-45-UI-02** | **Alta** | Los filtros de `Pistas de Auditoría` se apilan a ancho completo y empujan la tabla fuera de la vista | **Abierto** |
| 3 | **H-45-UI-03** | **Alta** | Las acciones de `Parque de Máquinas` y `Personal Interno` se apilan en tres líneas por fila | **Abierto** |
| 4 | **H-45-UI-04** | **Media** | La barra lateral obliga a hacer scroll interno y oculta navegación principal | **Abierto** |
| 5 | **H-45-UI-05** | **Media** | Tablas anchas ocultan columnas de acción en escritorio y exigen scroll horizontal largo en móvil | **Abierto** |
| 6 | **H-45-UI-06** | **Media** | Las etiquetas QR conservan emojis generados por el backend | **Abierto** |
| 7 | **H-45-UI-07** | **Baja** | La navegación móvil ocupa casi toda la primera pantalla en vistas con subpestañas | **Abierto** |
| 8 | **H-45-UI-08** | **Baja** | Textos truncados, filas infladas y KPIs huérfanos en varias vistas | **Abierto** |
| 9 | **H-45-UI-09** | **Baja** | Modales de Acta de Merma y de QR lanzan peticiones GET duplicadas | **Abierto** |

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

### H-45-UI-01 · Alta · Abierto · La cabecera de `ExecutiveReportModal` se rompe en escritorio y el botón de imprimir queda cortado en móvil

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

**Archivos relacionados.**

- `public/assets/js/components/ExecutiveReportModal.js`
- `public/assets/js/views/CoordinatorMetricsView.js`
- `public/assets/css/design-tokens.css`

---

### H-45-UI-02 · Alta · Abierto · Los filtros de `Pistas de Auditoría` se apilan a ancho completo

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

**Archivos relacionados.**

- `public/assets/js/components/AuditLogViewer.js`
- `public/assets/css/design-tokens.css`
- `public/assets/css/styles.css`

---

### H-45-UI-03 · Alta · Abierto · Las acciones de `Parque de Máquinas` y `Personal Interno` se apilan en tres líneas por fila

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

**Archivos relacionados.**

- `public/assets/js/components/AdminMachinesTab.js`
- `public/assets/js/components/AdminUsersTab.js`
- `public/assets/css/design-tokens.css`

---

### H-45-UI-04 · Media · Abierto · La barra lateral obliga a hacer scroll interno y oculta navegación principal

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

**Archivos relacionados.**

- `public/assets/js/views/CoordinatorDashboardView.js`
- `public/assets/css/styles.css`

---

### H-45-UI-05 · Media · Abierto · Tablas anchas ocultan columnas de acción en escritorio y exigen scroll horizontal largo en móvil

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

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorPreventiveOrdersTab.js`
- `public/assets/js/components/CoordinatorSanitarySpoilageTab.js`
- `public/assets/js/components/MetricBreakdownTable.js`
- `public/assets/css/styles.css`

---

### H-45-UI-06 · Media · Abierto · Las etiquetas QR conservan emojis generados por el backend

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

**Archivos relacionados.**

- `src/Core/Domain/Service/NativeSvgQrRenderer.php`
- `public/assets/js/components/QrLabelModal.js`
- `public/assets/js/views/QrBatchPrintView.js`

---

### H-45-UI-07 · Baja · Abierto · La navegación móvil ocupa casi toda la primera pantalla en vistas con subpestañas

**Qué ocurre.** En `Preventivo y Sanitario` a `360 × 800 px`, la barra superior mide unos 197 px y el bloque «MÓDULO PREVENTIVO» apila las seis subpestañas en una tarjeta de casi 260 px. La primera pantalla muestra prácticamente sólo la navegación y el encabezado del panel; la tabla y sus filtros quedan muy por debajo.

**Evidencia.**

- Captura a 360 px de `Preventivo y Sanitario`: seis botones de subpestaña en una columna, cada uno en su línea.
- Medición de la barra superior a 360 px: 197 px de alto.
- La página no tiene desbordamiento horizontal (`scrollWidth = clientWidth = 345`).

**Causa.** La navegación de subpestañas mantiene el mismo patrón de botones apilados que en escritorio y no se convierte en un selector compacto o en una fila desplazable en móvil.

**Impacto.** El usuario móvil necesita un scroll largo antes de llegar al contenido operativo. No impide operar, pero empeora la primera impresión y la eficiencia.

**Reproducción.** Entrar como Coordinador a `360 × 800 px`, abrir `Preventivo y Sanitario` y observar la primera pantalla.

**Criterio de cierre.** En móvil, las subpestañas deben caber en una fila desplazable horizontalmente o en un selector compacto, con la primera tabla visible antes del segundo viewport.

**Archivos relacionados.**

- `public/assets/js/views/CoordinatorDashboardView.js`
- `public/assets/js/components/CoordinatorPreventiveOrdersTab.js`
- `public/assets/css/styles.css`

---

### H-45-UI-08 · Baja · Abierto · Textos truncados, filas infladas y KPIs huérfanos en varias vistas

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

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorFleetTab.js`
- `public/assets/js/components/OperationalZoneManagementTab.js`
- `public/assets/js/components/AdminLocationsTab.js`
- `public/assets/js/components/CoordinatorRootCauseCatalogModal.js`
- `public/assets/js/components/CoordinatorPlanogramTab.js`
- `public/assets/js/components/CoordinatorWorkHoursTab.js`
- `public/assets/js/components/AuditLogViewer.js`

---

### H-45-UI-09 · Baja · Abierto · Modales de Acta de Merma y de QR lanzan peticiones GET duplicadas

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

**Archivos relacionados.**

- `public/assets/js/components/SanitarySpoilageOfficialActModal.js`
- `public/assets/js/components/QrLabelModal.js`
- `public/assets/js/api.js`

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

1. **H-45-UI-01.** Reparar la cabecera de `ExecutiveReportModal` en escritorio y móvil; es la regresión visual más visible y corta la acción principal en móvil.
2. **H-45-UI-02.** Devolver un ancho natural a los filtros de `AuditLogViewer` y evitar el salto de «Ver JSON».
3. **H-45-UI-03.** Dar ancho suficiente a la columna de acciones de `AdminMachinesTab` y `AdminUsersTab` para no apilar tres botones en tres filas.
4. **H-45-UI-04.** Hacer visible la navegación inferior de la barra lateral y evitar truncar la marca.
5. **H-45-UI-05.** Fijar acciones o usar tarjetas en móvil en las tablas largas de Preventivo y Métricas.
6. **H-45-UI-06.** Retirar los emojis del renderizador SVG de etiquetas QR.
7. **H-45-UI-07.** Compactar la navegación de subpestañas en móvil.
8. **H-45-UI-08.** Corregir truncados, altura de fila de Visitas, rejilla de KPIs y cierre con `Escape` en auditoría.
9. **H-45-UI-09.** Eliminar las peticiones duplicadas de los modales de acta y QR.

---

## 8. Nota de mantenimiento

Este acta se actualizará cuando cada hallazgo se corrija: el estado pasará de **Abierto** a **Cerrado (fecha)** y se añadirá la evidencia focalizada que lo demuestre, incluida la comprobación manual reproducible o la prueba de regresión.

**Estado del árbol:** rama `re-design-coordinator-subtabs`, HEAD `cce83a20`. La revisión visual no modificó código ni datos. Única alteración posterior: creación de este documento.
