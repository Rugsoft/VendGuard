# Hallazgos · Pruebas visuales y de interfaz de la rama `re-design-restocker-mobile` (M48)

- **Módulo:** 48 · Rediseño «Estudio Cálido» del Reponedor móvil
- **Rama:** `re-design-restocker-mobile`
- **HEAD de la corrida:** `310da655` · `fix(m48): close restocker RNF coverage gaps and traceability drift`
- **Fecha de la corrida:** 2026-12-21
- **Alcance:** recorrido visual y funcional manual sobre la app ensamblada como Reponedor (Lucía), con apoyo de Coordinación para preparar y limpiar datos temporales de ruta y carga.
- **Sistema de diseño:** [`design.md`](design.md)
- **Especificaciones de referencia:**
  - [`specs/48-ui-redesign-estudio-calido-restocker-mobile/spec.md`](../specs/48-ui-redesign-estudio-calido-restocker-mobile/spec.md)
  - [`specs/48-ui-redesign-estudio-calido-restocker-mobile/tasks.md`](../specs/48-ui-redesign-estudio-calido-restocker-mobile/tasks.md)
  - [`specs/48-ui-redesign-estudio-calido-restocker-mobile/traceability-matrix.md`](../specs/48-ui-redesign-estudio-calido-restocker-mobile/traceability-matrix.md)
- **Entorno:** app local `http://127.0.0.1:8000` contra PostgreSQL local; Chromium del navegador local en pestaña compartida.
- **Viewports:** `360 × 800` (recorrido principal completo) y `1280 × 720` (revisión de cáscara y Furgoneta).
- **Naturaleza:** acta de verificación manual y visual. **No sustituye** las suites automatizadas de la rama ni la matriz de trazabilidad.
- **Árbol:** no se modificó código de producción ni configuración durante la corrida. Solo se añadió este documento.
- **Estado:** 9 hallazgos confirmados **Cerrados (2026-12-21)** tras corrección y verificación; se añaden 4 observaciones menores y 1 observación resuelta como comportamiento previsto (O-48-01).
- **Datos temporales y limpieza:** se crearon los desvíos de Coordinación `11179` (`VEND-0801`) y `11180` (`VEND-0701`) y la orden de carga `PLO-2026-1306112786896` (id `32281`), y se abrió turno. Todo quedó revertido al terminar: desvíos `REVOKED`, orden `CANCELLED`, turno `OFF_SHIFT` y `GET /api/restocker/my-route` devolviendo 0 paradas, 5 máquinas y sin orden activa.

> Se registran **9 hallazgos confirmados**: 1 de prioridad alta, 4 media y 4 baja. El alto afecta a la identidad visible del operario en la cabecera móvil. Los de prioridad media afectan legibilidad, acceso a filtros, ruido visual o accesibilidad táctil. Los de prioridad baja son pulido visual, formatos inconsistentes o accesibilidad semántica.

---

## 1. Resumen ejecutivo

| Orden | ID | Prioridad | Hallazgo | Zona | Estado |
|---:|---|---|---|---|---|
| 1 | **H-48-UI-01** | **Alta** | La cabecera del Reponedor recorta el nombre y, en `OFF_SHIFT`, también el código de operario | Cabecera móvil | Cerrado (2026-12-21) |
| 2 | **H-48-UI-02** | Media | La tira de filtros de Ruta muestra scrollbar horizontal nativo y deja `Cadencia` fuera de pantalla | Ruta | Cerrado (2026-12-21) |
| 3 | **H-48-UI-03** | Media | Tarjeta de visita reciente rota en `Más` a 360 px | Más | Cerrado (2026-12-21) |
| 4 | **H-48-UI-04** | Media | Badges duplicados en tarjetas de parada con desvío entrante | Ruta | Cerrado (2026-12-21) |
| 5 | **H-48-UI-05** | Media | Objetivos táctiles por debajo de 44 px en State A (login de Reponedor) | Login Reponedor | Cerrado (2026-12-21) |
| 6 | **H-48-UI-06** | Baja | La cabecera de `Visita in situ` desde parada muestra un punto huérfano y omite el modelo de máquina | Visita in situ | Cerrado (2026-12-21) |
| 7 | **H-48-UI-07** | Baja | El pie de página queda tapado por la barra inferior fija al final del scroll | Shell móvil | Cerrado (2026-12-21) |
| 8 | **H-48-UI-08** | Baja | Distancias con formato y valor inconsistentes entre tarjeta y modal Mapa | Ruta / Mapa | Cerrado (2026-12-21) |
| 9 | **H-48-UI-09** | Baja | Los filtros de Ruta no exponen estado semántico (`aria-pressed` o equivalente) | Ruta (accesibilidad) | Cerrado (2026-12-21) |

**Lectura de prioridades:**

- **Alta:** pérdida de información de identidad visible en una superficie principal, con reproducción constante en móvil.
- **Media:** pérdida de legibilidad, acceso a un control, ruido visual relevante o accesibilidad táctil incumplida, con workaround.
- **Baja:** pulido visual, consistencia de formatos o accesibilidad semántica sin bloqueo funcional.

---

## 2. Metodología

1. Se comprobó que la app local respondía en `http://127.0.0.1:8000/` y se inició sesión real como Reponedor con los datos de la cuenta demo de Lucía.
2. Se recorrió a `360 × 800`:
   - State A (login de Reponedor) antes de autenticar y tras cerrar sesión.
   - Pestaña `Ruta`: vacía, con 2 paradas por desvíos temporales y con 4 paradas tras iniciar turno.
   - Modal `Mapa de mi ruta`: marcadores, leyenda, distancias y enlace a Google Maps; carga de tiles OpenStreetMap.
   - Pestaña `Furgoneta`: KPIs, 4 lotes, última orden liquidada y orden de carga activa en preparación.
   - Pestaña `L1 / Máquinas`: 5 máquinas, avisos L1 vacíos y acceso a acciones.
   - Pestaña `Más`: accesos, visitas recientes, historial de recaudaciones y acceso al centro offline.
   - Hojas: `Turno y zonas`, `Mis Horas`, `Sincronización sin conexión`, `Acciones de la máquina`, `Omitir parada hoy`, `Planograma` y `Recaudación / cambio en ruta`.
   - `Visita in situ · VEND-0801`: filtro de alertas, temperatura, retirada FEFO, apertura de `Importar .dex`, bloqueo de `Escape` con cambios, cancelación y simulación de rotura térmica a 9 °C.
3. Se prepararon dos paradas reales mediante desvíos temporales de Coordinación (`REASSIGNED`) sobre `VEND-0801` y `VEND-0701`, y se revocaron al terminar.
4. Se creó una orden de carga real en preparación para Lucía desde la API de Coordinación, se revisó en `Furgoneta` y se canceló con justificación.
5. Se abrió turno desde la cabecera para revisar el reloj y la hoja `Turno y zonas`, y se cerró por API durante la limpieza.
6. Se revisó la cáscara y `Furgoneta` a `1280 × 720` (barra superior, pestañas estáticas arriba, columna centrada y pie visible).
7. Las mediciones se hicieron con evaluaciones en la página (`getBoundingClientRect`, `scrollWidth`/`clientWidth`, `getComputedStyle`, textos y atributos del DOM), capturas del viewport y revisión de consola y red.

---

## 3. Hallazgos confirmados

### H-48-UI-01 · Alta · La cabecera del Reponedor recorta el nombre y, en `OFF_SHIFT`, también el código de operario

- **Dónde:** Reponedor autenticado > cabecera `.vg-restock-header` (`[data-testid="restocker-header"]`), identidad `.vg-restock-header__identity` y código `[data-testid="restocker-operator-code"]`. Reproducido en `Ruta`, `Furgoneta`, `L1 / Máquinas` y `Más` a `360 × 800`.
- **Qué ocurre:**
  - Con turno `OFF_SHIFT` y el CTA ancho `Iniciar turno`, la cabecera muestra `Lucía …` y `Código REP-`; el sufijo `01` del código queda cortado.
  - Con turno `ON_SHIFT` (píldora de reloj más estrecha, `00h 00m`), el código se ve completo (`REP-01`), pero el nombre sigue truncado (`Lucía Re…`).
- **Evidencia:**
  - Captura a `360 × 800` en `OFF_SHIFT`: identidad reducida a `Lucía …` y `Código REP-`.
  - Medición en `ON_SHIFT`: `.vg-restock-header__identity` ocupa `79,09 px` de ancho; el código completo mide `38,44 px` y el titular visible queda en `Lucía Re…`.
  - Al crecer el CTA (`Iniciar turno` frente a la píldora de reloj), el ancho restante para la identidad se reduce y corta el código.
- **Impacto:** el operario no puede verificar su identidad y código completos antes de iniciar turno. Incumple el objetivo de cabecera compacta con identidad y código de operario de M48.
- **Reproducción:**
  1. Entrar como Reponedor a `360 × 800` con turno cerrado.
  2. Mirar la cabecera en cualquier pestaña: nombre y código truncados.
  3. Pulsar `Iniciar turno` y comparar: el código pasa a verse completo, el nombre sigue truncado.
- **Criterio de cierre:** a `360 px`, el código de operario debe verse completo en `OFF_SHIFT`, `ON_SHIFT` y `MEAL_BREAK`, y el nombre debe truncarse con elipsis limpia sin recortar el código. Mantener los objetivos táctiles de las acciones de la cabecera.
- **Archivos relacionados:** `public/assets/js/components/RestockerRouteView.js`, `public/assets/css/styles.css`.
- **Estado:** Cerrado (2026-12-21).

### H-48-UI-02 · Media · La tira de filtros de Ruta muestra scrollbar horizontal nativo y deja `Cadencia` fuera de pantalla

- **Dónde:** Reponedor > `Ruta` > tira de filtros `Mapa / Todas / FEFO / L1 / Cadencia`, a `360 × 800`.
- **Qué ocurre:** bajo los botones de filtro aparece una barra de desplazamiento horizontal nativa, con flechas y pista gris, que rompe la estética «Estudio Cálido». El botón `Cadencia` queda fuera del viewport y exige desplazar horizontalmente para descubrirlo.
- **Evidencia:**
  - Captura a `360 × 800`: pista y flechas del scrollbar visibles bajo la fila de filtros.
  - `Todas`, `FEFO` y `L1` se ven; `Cadencia` queda fuera de pantalla.
  - Los filtros `FEFO` y `L1` responden correctamente: `FEFO` deja las 2 paradas con riesgo sanitario y `L1` muestra el estado vacío con acceso para volver a todas las paradas.
- **Impacto:** degradación visual visible en la pestaña principal y menor descubribilidad del filtro `Cadencia`. Workaround: arrastrar o desplazar horizontalmente la tira.
- **Reproducción:**
  1. Entrar como Reponedor a `360 × 800`.
  2. Ir a `Ruta` con paradas cargadas.
  3. Observar la fila de filtros y buscar `Cadencia`.
- **Criterio de cierre:** la tira debe ocultar el scrollbar nativo o evitar el desbordamiento visible, conservar todos los filtros accesibles y ofrecer una pista clara de desplazamiento si se mantiene horizontal.
- **Archivos relacionados:** `public/assets/js/components/RestockerRouteView.js`, `public/assets/css/styles.css`.
- **Estado:** Cerrado (2026-12-21).

### H-48-UI-03 · Media · Tarjeta de visita reciente rota en `Más` a 360 px

- **Dónde:** Reponedor > `Más` > `[data-testid="restocker-recent-visits"]`, tarjeta de la segunda visita, a `360 × 800`.
- **Qué ocurre:** la visita `VEND-0701 · MRV-2026-0002`, con badge `Abortada por rotura de cadena de frío`, comprime el bloque de texto hasta partirlo en columnas de una palabra por línea:
  - identificador: `VEND-0701`, `· MRV-`, `2026-`, `0002`;
  - ubicación: `Badalona Centre Mèdic Can Ruti · 18/12/2026` repartida en varias líneas.
- **Evidencia:** captura a `360 × 800` de `Más`; el badge ancho y la fecha comparten fila con el título, y el bloque de título/ubicación queda sin ancho útil.
- **Impacto:** la visita reciente más relevante (abortada por motivo sanitario) es difícil de leer y parece rota. La primera visita (`VEND-0101`) se ve correcta.
- **Reproducción:**
  1. Entrar como Reponedor a `360 × 800`.
  2. Ir a `Más` y bajar hasta `Mis Visitas de Reposición Recientes`.
  3. Observar la tarjeta de `VEND-0701`.
- **Criterio de cierre:** en la tarjeta, el código, el identificador y la ubicación deben conservar un ancho legible; el badge debe bajar a su propia línea o envolver sin comprimir el título.
- **Archivos relacionados:** `public/assets/js/components/RestockerRouteView.js`, `public/assets/css/styles.css`.
- **Estado:** Cerrado (2026-12-21).

### H-48-UI-04 · Media · Badges duplicados en tarjetas de parada con desvío entrante

- **Dónde:** Reponedor > `Ruta` > tarjetas `.vg-restock-stop-card` de paradas con desvío temporal de Coordinación, a `360 × 800`.
- **Qué ocurre:** las tarjetas repiten badges del mismo riesgo y motivo:
  - `VEND-0801` (Sant Cugat Trade Center): `FEFO`, `Desvío`, `FEFO`, `Desvío entrante`.
  - `VEND-0701` (Badalona Centre Mèdic Can Ruti): `FEFO`, `qty=0 · 1`, `Desvío`, `FEFO`, `qty=0`, `Cadencia`, `Desvío entrante`.
- **Evidencia:** captura y árbol de accesibilidad de `Ruta` con los dos desvíos activos; ambos muestran `FEFO` dos veces y `Desvío` junto a `Desvío entrante`.
- **Impacto:** ruido visual y riesgo de interpretar como avisos distintos lo que es el mismo motivo. Ocurre en un flujo real de Coordinación (reasignación diaria de paradas).
- **Reproducción:**
  1. Crear un desvío temporal de Coordinación para una parada con alerta FEFO.
  2. Entrar como Reponedor y abrir `Ruta`.
  3. Observar los badges de la tarjeta.
- **Criterio de cierre:** consolidar badges repetidos por tipo/riesgo y conservar una sola marca de origen del desvío, sin perder la información de `qty=0` ni de cadencia cuando aplique.
- **Archivos relacionados:** `public/assets/js/components/RestockerRouteView.js`, `public/assets/css/styles.css`.
- **Estado:** Cerrado (2026-12-21).

### H-48-UI-05 · Media · Objetivos táctiles por debajo de 44 px en State A (login de Reponedor)

- **Dónde:** State A / login de Reponedor a `360 × 800`; barra superior de perfil y acceso a credenciales demo.
- **Qué ocurre:** dos controles táctiles quedan por debajo del mínimo de 44 px:
  - botón `Ver credenciales demo`: **139 × 28 px**;
  - selector `Perfil activo` (`4. Reponedor`): **183 × 36 px**.
- **Evidencia:**
  - Medición DOM tras cerrar sesión a `360 × 800`: `button.vg-btn.vg-btn-secondary` de `139 × 28 px` en `y = 69`; `select.vg-input.vg-profile-tabs__select` de `183 × 36 px` en `y = 65`.
  - En contraste, los campos de login miden `294 × 44 px` y `Entrar a mi ruta` mide `294 × 48 px`.
- **Impacto:** controles pequeños para uso táctil en la entrada al portal de Reponedor. El botón de credenciales es además una ayuda de demo frecuente en pruebas.
- **Reproducción:**
  1. Abrir la app a `360 × 800` sin sesión (o pulsar `Salir`).
  2. Medir el selector de perfil y el botón `Ver credenciales demo`.
- **Criterio de cierre:** ambos controles deben alcanzar al menos 44 px de alto (o justificar su excepción en la especificación) sin romper la fila de perfil a 360 px.
- **Archivos relacionados:** `public/assets/js/components/AppNavbar.js`, `public/assets/js/app.js`, `public/assets/css/styles.css`.
- **Estado:** Cerrado (2026-12-21).

### H-48-UI-06 · Baja · La cabecera de `Visita in situ` desde parada muestra un punto huérfano y omite el modelo de máquina

- **Dónde:** Reponedor > `Ruta` > botón `Visitar` de una parada (`VEND-0801`), modal `[data-testid="modal-restock-visit"]`, a `360 × 800`.
- **Qué ocurre:** la cabecera del modal muestra `Visita in situ · VEND-0801` y, en la línea siguiente, `· Sant Cugat Trade Center`, con un punto medio inicial sin texto que lo preceda. Cuando la visita se abre desde `L1 / Máquinas`, la misma zona muestra el modelo de máquina antes del nombre de la sede.
- **Evidencia:** texto del diálogo al abrir desde la parada: `Visita in situ · VEND-0801\n\n· Sant Cugat Trade Center`. El título además ocupa dos líneas a `360 px`; la hoja mide `345 × 736 px` y cabe en el viewport.
- **Impacto:** cosmético y de contexto: la procedencia de la visita desde parada llega sin modelo de máquina y con un separador huérfano.
- **Reproducción:**
  1. Con una parada de ruta activa (`VEND-0801`), pulsar `Visitar`.
  2. Observar la línea de sede bajo el título del modal.
- **Criterio de cierre:** incluir el modelo de máquina en el contexto de parada o renderizar el separador `·` solo si existe el texto anterior.
- **Archivos relacionados:** `public/assets/js/components/RestockerRouteView.js`, `public/assets/js/components/RestockerRouteMapModal.js` (mapeo de parada), `public/assets/css/styles.css`.
- **Estado:** Cerrado (2026-12-21).

### H-48-UI-07 · Baja · El pie de página queda tapado por la barra inferior fija al final del scroll

- **Dónde:** Reponedor a `360 × 800` en pestañas con scroll (`Furgoneta` y `Ruta`), al llevar el scroll al final.
- **Qué ocurre:** la barra inferior fija de navegación se superpone al pie de página; la línea `VendGuard MVP v1.0.0 · Sistema de Gestión de Incidencias de Vending · Sistema de Diseño «Estudio Cálido»` queda parcialmente cortada por la barra.
- **Evidencia:**
  - Medición DOM con el scroll al final: `footer` de `y = 724,6` a `y = 800` (`75,4 px` de alto); barra inferior fija de `y = 744` a `y = 800`; solape de **56 px**.
  - El contenedor `.vg-restock-shell` tiene `padding-bottom: 80px`, pero el pie queda fuera del shell y no reserva el alto de la barra fija.
- **Impacto:** contenido de pie ilegible al final del scroll; pulido de shell móvil. No bloquea ninguna función.
- **Reproducción:**
  1. Entrar como Reponedor a `360 × 800`.
  2. Ir a `Furgoneta` o `Ruta` con contenido que haga scroll.
  3. Bajar hasta el final y mirar el pie sobre la barra inferior.
- **Criterio de cierre:** reservar en el pie (o en el shell) el alto de la barra inferior fija y del `env(safe-area-inset-bottom)`, como en el shell del Técnico.
- **Archivos relacionados:** `public/assets/css/styles.css`, `public/assets/js/components/RestockerRouteView.js`, `public/assets/js/app.js` (plantilla del pie).
- **Estado:** Cerrado (2026-12-21).

### H-48-UI-08 · Baja · Distancias con formato y valor inconsistentes entre tarjeta y modal Mapa

- **Dónde:** Reponedor > `Ruta` y modal `Mapa de mi ruta`, a `360 × 800`.
- **Qué ocurre:**
  - La tarjeta de `Badalona Centre Mèdic Can Ruti` muestra `14,5 km`; el modal Mapa muestra `14.4 km` para la misma parada.
  - El total de ruta aparece como `27,7 km` en cabecera/tarjetas y como `27.7 km` en el modal.
  - Se mezcla coma decimal (formato español) y punto decimal en la misma vista.
- **Evidencia:** captura de `Ruta` con `14,5 km`, `13,2 km` y `27,7 km`; captura del modal Mapa con `14.4 km` y `27.7 km`.
- **Impacto:** inconsistencia de formato y discrepancia de décima entre dos superficies que muestran la misma parada; reduce confianza en el dato.
- **Reproducción:**
  1. Con la parada de Badalona en `Ruta`, anotar su distancia en la tarjeta.
  2. Abrir `Mapa` y comparar la distancia de la parada y el total.
- **Criterio de cierre:** usar un único formateador decimal español (`es-ES`) y la misma fuente/redondeo de distancia en tarjeta, cabecera y modal.
- **Archivos relacionados:** `public/assets/js/components/RestockerRouteView.js`, `public/assets/js/components/RestockerRouteMapModal.js`.
- **Estado:** Cerrado (2026-12-21).

### H-48-UI-09 · Baja · Los filtros de Ruta no exponen estado semántico

- **Dónde:** Reponedor > `Ruta` > botones `Todas`, `FEFO`, `L1` y `Cadencia`.
- **Qué ocurre:** el filtro activo se distingue solo por color/estilo (`vg-btn-primary` frente a `vg-btn-ghost`). Ningún botón expone `aria-pressed`, `aria-current` ni rol de grupo de pestañas.
- **Evidencia:** evaluación DOM con `FEFO` activo: `Todas`, `FEFO`, `L1` y `Cadencia` tienen `aria-pressed = null`; solo cambia la clase visual.
- **Impacto:** un lector de pantalla no puede saber qué filtro está activo; el estado depende solo del color.
- **Reproducción:**
  1. Abrir `Ruta` con paradas.
  2. Alternar `Todas`, `FEFO` y `L1`.
  3. Inspeccionar atributos ARIA de los botones.
- **Criterio de cierre:** añadir `aria-pressed` (o semántica equivalente de filtros) y actualizarlo al cambiar de filtro.
- **Archivos relacionados:** `public/assets/js/components/RestockerRouteView.js`.
- **Estado:** Cerrado (2026-12-21).

---

## 4. Observaciones y detalles menores

No se clasifican como defecto confirmado porque son comportamiento previsto o detalles de pulido.

1. **O-48-01 · La ruta pasa de 2 a 4 paradas al iniciar turno — Confirmado como comportamiento previsto (2026-12-21).** Antes de `Iniciar turno`, `Ruta` mostraba solo las 2 paradas creadas por desvíos temporales (`VEND-0801` y `VEND-0701`, `27,7 km`). Tras iniciar turno, la recarga de ruta añadió `Hospital del Mar - Edificio Ce…` y `World Trade Center` (`Bloque 2 · Demanda L1 / stockout`), totalizando 4 paradas y `39,1 km`. **No es un error:** la especificación M37 (`specs/37-restock-route-planner/spec.md`, EARS 03.1.5.3) establece que para `service_date = today` la cobertura de zona usa turnos vivos, mientras que los desvíos `REASSIGNED` activos tienen prioridad y se asignan a su destino aunque el reponedor esté `OFF_SHIFT`. Así, en `OFF_SHIFT` solo aparecen las 2 paradas desviadas; al iniciar turno se resuelve la cobertura de zona de Lucía y se suman sus 2 paradas propias. Evidencia: `RestockRoutePlannerService::resolveOwnerId()` filtra candidatos por `ACTIVE_SHIFT_STATUSES` (`ON_SHIFT`, `MEAL_BREAK`) solo en la rama de zona y solo para el día en curso. Pruebas existentes ejecutadas en verde: `php tests/unit/RestockRoutePlannerServicesTest.php` (**120/120**, incluye «El día en curso exige turno abierto» y «La proyección futura no exige turno abierto») y `node tests/frontend/restocker_route_view.test.mjs` (**399/399**, incluye «Iniciar Turno recarga /api/restocker/my-route tras el éxito»). Al cerrar turno y revocar los desvíos, la API devolvió 0 paradas, también conforme al contrato.
2. **O-48-02 · `Escape` con visita sucia no muestra explicación.** Con temperatura `9` introducida en `Visita in situ · VEND-0801`, pulsar `Escape` mantiene el modal abierto y no aparece aviso visible de cambios sin guardar. `Cancelar` sí cierra. Si el bloqueo es intencionado para evitar pérdida de datos, conviene mostrar una pista breve; si no, parece que `Escape` no responde.
3. **O-48-03 · Contador de la pestaña `Ruta` apilado en dos líneas.** En la barra inferior a `360 × 800`, la primera pestaña muestra `Ruta` arriba y el contador `4` (o `2`) debajo, mientras el resto de destinos usa icono arriba y etiqueta abajo. Se percibe una desalineación visual leve; revisar si es el diseño previsto.
4. **O-48-04 · Copy mixto `En preparación (Picking)`.** La tarjeta de orden de carga en `Furgoneta` muestra el estado en español con `(Picking)` en inglés. Consistencia de idioma menor; el resto de la tarjeta está en español.
5. **O-48-05 · Input nativo `Importar .dex` comprimido.** En la cabecera de `Visita in situ` a `360 px`, el control de archivo nativo muestra `Seleccionar archivo` y el texto del navegador `Nin…nado` truncado dentro de un borde redondeado. Revisar si se integra en el estilo del sistema o si basta con ocultar el texto nativo.

---

## 5. Comprobaciones que pasaron

- **Ruta vacía y con paradas:** estado vacío correcto; actualización tras crear desvíos; bloques priorizados, contadores y tarjetas; `FEFO` y `L1` responden como filtros.
- **Modal `Mapa de mi ruta`:** abre y cierra con `Escape`; marcadores, leyenda, distancias, enlace a Google Maps y carga de tiles OpenStreetMap con respuestas `200`.
- **`Furgoneta`:** 4 lotes, 130 uds., KPIs (`130 uds. útiles`, `1 próximos ≤ 48 h`), última orden liquidada `PLO-2026-0001` y tarjeta de orden activa `PLO-2026-1306112786896` en estado `En preparación (Picking)`.
- **`L1 / Máquinas`:** 5 máquinas, sin avisos L1 activos, orden L1 arriba y acciones por máquina.
- **`Más`:** accesos, `Mis Visitas de Reposición Recientes`, historial de recaudaciones/arqueo ciego y apertura de `Sincronización sin conexión`, `Mis Horas`, `Turno y zonas`, `Planograma` y `Recaudación / cambio en ruta`.
- **Hoja `Acciones de la máquina` desde parada:** 6 acciones (`Auditoría EVA-DTS (.dex)`, `Ver planograma`, `Recaudar / cargar cambio`, `Lectura contador de ciclos`, `Omitir parada hoy`, `Escalar avería al SAT`) y cierre con `Escape`.
- **Hoja `Omitir parada hoy`:** aviso `Alerta FEFO activa`, caducidad, máquina afectada, causa, contador `0/500` y copy de mínimo 20 caracteres/3 bloques; `Cancelar` cierra.
- **`Visita in situ · VEND-0801`:** filtro `Con alerta / vacíos (1)`, temperatura obligatoria con techo sanitario para `Mixta`, retirada FEFO de 4 uds., apertura de `Importar .dex` y cierre LIFO (`Escape` cerró primero DEX y dejó la visita abierta). Con temperatura `9 °C` aparece `Aborto por rotura térmica (Art. II)` y se bloquean carga/retirada.
- **Turno:** `Iniciar turno` actualiza la cabecera al reloj vivo; la hoja `Turno y zonas` muestra `En turno`, `Pausa para Comer`, `Cerrar Turno`, resumen de horas, `Mis Horas` y zona `Titular`.
- **Escritorio `1280 × 720`:** barra superior global, pestañas de Reponedor estáticas sobre la columna centrada, cabecera con identidad y código completos, sin barra inferior fija y con pie visible en `Furgoneta`.
- **Consola y red:** 0 errores de consola; sin peticiones fallidas en los flujos revisados; las llamadas a la API local respondieron `200`/`201` y los tiles OSM `200`.

---

## 6. No verificado y limitaciones

- No se completó ninguna visita real ni retirada efectiva para no alterar el historial de Lucía; la visita se canceló tras probar la UI.
- No se despachó la orden de carga a `DISPATCHED`, por lo que el aviso de `Ruta` → `Revisar y confirmar carga` (Q2) y la recepción de carga no se vieron en vivo. La orden se canceló en `PENDING_PICKING`.
- No había avisos L1 ni retiradas sanitarias pendientes en la base local; los banners transversales de retirada no se pudieron ver con datos reales.
- No se simuló pérdida real de conectividad (modo offline del navegador); solo se revisó la hoja de colas offline.
- El cierre de turno se hizo por API durante la limpieza; no se verificó el clic final de `Cerrar Turno` en la UI.
- En `1280 × 720` se revisó la cáscara y `Furgoneta`; no se repitieron `Mapa`, `Visita` ni las hojas en escritorio. No se recorrió `768 × 1024`.
- No se ejecutaron suites automatizadas durante esta corrida visual.

---

## 7. Reproducción rápida de los hallazgos principales

1. **H-48-UI-01:** entrar como Reponedor a `360 × 800` con turno cerrado; mirar la cabecera (`Iniciar turno`). Iniciar turno y comparar el código.
2. **H-48-UI-02 / H-48-UI-04 / H-48-UI-09:** con dos paradas activas (una con desvío FEFO), abrir `Ruta`; revisar la tira de filtros, los badges de las tarjetas y los atributos ARIA de los filtros.
3. **H-48-UI-03:** ir a `Más` y revisar la segunda tarjeta de visitas recientes (`VEND-0701`, abortada).
4. **H-48-UI-05:** cerrar sesión y medir el selector `4. Reponedor` y `Ver credenciales demo` a `360 × 800`.
5. **H-48-UI-06:** en `Ruta`, pulsar `Visitar` en `VEND-0801` y leer la línea de sede bajo el título.
6. **H-48-UI-07:** bajar al final del scroll en `Furgoneta` y comprobar el pie frente a la barra inferior.
7. **H-48-UI-08:** comparar `14,5 km` / `27,7 km` de `Ruta` con `14.4 km` / `27.7 km` del modal `Mapa`.

---

## 8. Cierre de hallazgos (2026-12-21)

Correcciones aplicadas en el árbol de trabajo (sin commit) y verificadas con pruebas focalizadas y en la app real local a `360 × 800` y `1280 × 720`. La verificación real usó Chromium local con sesión de Lucía; los cambios de CSS/JS se sirvieron desde la caché SWR del Service Worker tras dos recargas.

| ID | Corrección aplicada | Evidencia de verificación |
|---|---|---|
| **H-48-UI-01** | Cabecera más compacta (`padding: 8px 6px`, `gap: 4px`, CTA con `padding` 6px y `gap: 4px`), nombre y línea de código con clases propias (`.vg-restock-header__name`, `__code-line`, `__code-label`, `__code`); el código y su etiqueta no se encogen y el nombre conserva elipsis. | App real `360 × 800` en `OFF_SHIFT` con scrollbar: cabecera 62 px, identidad 85,8 px, `Código` 37/37 px, `REP-01` completo (`right` 98,8 ≤ 104,8) y nombre `Lucía Re…` con elipsis limpia; acciones 44 px dentro de la cabecera. Runner Chromium valida `OFF_SHIFT`, `ON_SHIFT` y `MEAL_BREAK` a 360 px en los 4 viewports. |
| **H-48-UI-02** | Tira de filtros con `flex-wrap: wrap`, `overflow: visible` y botones compactos de 44 px; sin scrollbar horizontal nativo. | App real `360 × 800` con 2 paradas: `overflowX: visible`, `scrollWidth = clientWidth = 295`, los 5 botones visibles; `Cadencia` cabe en segunda fila (72,1 × 44 px) sin desplazamiento lateral ni desbordamiento de documento. |
| **H-48-UI-03** | Tarjeta de visita reciente con `.vg-restock-visit-item__head/body/title/meta/status`: fila con `flex-wrap`, cuerpo con base de 170 px y badge con `max-width: 100%` y salto de línea. | App real `360 × 800` en `Más`: segunda tarjeta (`VEND-0701 · MRV-2026-0002`, badge `Abortada por rotura de cadena de frío`) con título de 269 px en 1 línea, ubicación de 269 px en 1 línea y badge de 195 px en su propia línea, sin desbordar la tarjeta; primera visita intacta. |
| **H-48-UI-04** | Nuevo `routeMachineBadges(machine)` que consolida FEFO, Lote vencido, L1, `qty=0 · N`, `Desvío entrante` y los triggers restantes sin repetir señales ya representadas. | App real `360 × 800`: `VEND-0801` muestra `FEFO` y `Desvío entrante`; `VEND-0701` muestra `FEFO`, `qty=0 · 1`, `Desvío entrante` y `Cadencia`, sin badges duplicados. Runner y test frontend cubren también `L1` y deduplicación de triggers repetidos. |
| **H-48-UI-05** | Selector de perfil móvil a 44 px y botón de credenciales demo con clase `.vg-profile-bar__credentials-btn` sin altura inline; a 44 px en móvil (filas base flexible) y 32 px en escritorio. | App real `360 × 800` en State A Reponedor: selector 183,3 × 44 px y botón 138,7 × 44 px en la misma fila; con scrollbar (State A Responsable): 168,3 × 44 px y 138,7 × 44 px en la misma fila. A `1280 × 720` la barra mide 32 px y los 4 botones de perfil siguen en una fila. Runner comprueba alturas, fila única y ausencia de desbordamiento. |
| **H-48-UI-06** | Backend expone `machine_model` en `PdoRestockRouteReadModel`, `PdoRestockRoutePlannerGateway` y `RestockRoutePlannerService`; `routeMachineAsMachine` conserva `model` y `visitMachineContextLabel()` compone modelo/tipo, sede y zona filtrando vacíos. | App real `360 × 800` desde `Ruta` > `Visitar` en `VEND-0801`: la cabecera muestra `Necta Samba Combo · Sant Cugat Trade Center`, sin punto inicial huérfano. Test frontend verifica modelo, fallback a tipo (`Mixta`) y ausencia de separador huérfano. |
| **H-48-UI-07** | Pie de página marcado con `.vg-app-footer--restocker` para Reponedor autenticado y regla móvil `< 768 px` con `padding-bottom: calc(12px + 56px + env(safe-area-inset-bottom, 0px))`. | App real `360 × 800`: `padding-bottom` 68 px, texto del pie termina en `730,2 px` y barra fija empieza en `744 px`, sin solape. A `1280 × 720` el pie mantiene `padding-bottom` 12 px y la barra es estática. |
| **H-48-UI-08** | `RestockerRouteMapModal` usa `Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })` en `formatDistanceKm`/`formatDistance` y `distanceLabel`, igual que la tarjeta de ruta. | App real `360 × 800`: tarjeta, cabecera y modal Mapa muestran `13,2 km`, `14,5 km` y `27,7 km`, sin punto decimal ni discrepancia de décima. Tests frontend validan `14.45 → 14,5 km` tanto en vista como en mapa. |
| **H-48-UI-09** | Botones de filtro con `aria-pressed` reactivo y tira envuelta en `role="group" aria-label="Filtrar bloques de ruta"`. | App real `360 × 800`: `Todas` arranca `aria-pressed=true`; al activar `L1` queda `true`, las demás `false` y aparece el estado vacío; al volver a `Todas` se restauran las 2 paradas y el estado ARIA. Runner verifica el mismo ciclo con `Cadencia` y `Todas`. |

### Pruebas automatizadas ejecutadas

- `node tests/frontend/restocker_route_view.test.mjs` → **408/408** (se añadieron 9 regresiones H-48-UI-01..09).
- `node tests/frontend/restocker_route_planner_view.test.mjs` → **59/59** (incluye formato es-ES y ausencia de `toFixed(1)` en el mapa).
- `node tests/unit/UIComponentsTest.mjs` → **81/81** (incluye las nuevas reglas CSS y el pie del Reponedor).
- `php tests/unit/RestockRoutePlannerServicesTest.php` → **120/120**.
- `node tests/Support/RestockerMobileEstudioCalidoLayoutBrowserRunner.mjs` → **395/395** en `360×800`, `768×1024`, `1280×720` y `1440×900`; el arnés amplía visitas recientes, máquina con desvío/duplicados y comprueba cabeceras, filtros, foco ARIA, pie y distancias.
- Guardas transversales en verde: `MobileShellLayoutGuardTest.mjs`, `DesignTokenDebtRatchetTest.mjs`, `FrontendTemplateCompileTest.mjs`, `CoordinatorButtonVariantsGuardTest.mjs` y `OfflinePwaAssetsAndUiGuardTest.mjs`; `php -l` limpio en los tres ficheros PHP modificados.

### Limpieza de la verificación real

Para reproducir las paradas se crearon los desvíos temporales `11182` (`VEND-0801`) y `11183` (`VEND-0701`) a nombre de Lucía (`restocker_id` 23832). Un intento previo de omisión `11181` sobre `VEND-0801` quedó revocado al ser reemplazado por `11182`. Al cerrar, `11182` y `11183` quedaron en estado `REVOKED`, `GET /api/coordinator/restock-route/day` devolvió `active_overrides: []` y `GET /api/restocker/my-route` de Lucía devolvió **0 paradas**, `OFF_SHIFT` y **2 visitas recientes**, restableciendo el estado base sin turno abierto ni orden activa.

La omisión `11181` había generado en `notification_outbox` la alerta FEFO `58907` (`RESTOCK_FEFO_STOP_SKIPPED_ALERT`, `PENDING`, `CRITICAL_SANITARY`), que quedó pendiente al revocarse la omisión. En la limpieza posterior se comprobó que era la única fila de la bandeja y que `restock_route_daily_overrides.triggered_notification_id` era su única referencia. Se canceló por la vía de Coordinación (`POST /api/coordinator/notifications/outbox/58907/cancel`), quedando `CANCELLED_OBSOLETE` con auditoría `NOTIFICATION_MANUAL_CANCEL` (`audit_log` 182414), y se marcó con borrado lógico (`deleted_at`) para retirarla de la bandeja sin vulnerar la prohibición de borrado físico del Art. III.1. La fila física y el enlace desde `11181` se conservan como rastro auditable; la bandeja visible queda con **0 filas**, la cola pendiente con **0 envíos** y la auditoría de la creación y revocación de `11181` permanece intacta.
