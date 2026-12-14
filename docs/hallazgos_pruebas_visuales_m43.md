# Hallazgos · Pruebas visuales y de interfaz del Módulo 43

- **Módulo:** 43 · Archivo Histórico de Actuaciones, SLA y Albaranes A4 en el Portal de Sede
- **Especificación:** [`spec.md`](../specs/43-site-service-history-vault/spec.md)
- **Sistema de diseño:** [`design.md`](design.md)
- **Fecha de la corrida:** 2026-12-14
- **Rama:** `feat/site-service-history-vault`
- **HEAD de la corrida:** `e8e1b91d` · `test(m43): certify site history pagination on the real portal`
- **HEAD de cierre (hallazgos y regresiones):** `b72b3c53` (`1204f98b`, `8e134f52` y `b72b3c53`)
- **Entorno:** app local `http://127.0.0.1:8000` contra PostgreSQL local `127.0.0.1:55770`, base `vendguard_battery`.
- **Alcance:** recorrido manual en Chromium a `1440 × 900 px` y `360 × 800 px` como Responsable de Sede: login real, catálogo de máquinas, pestaña «Histórico y Albaranes», cinco KPI, selector de mes, filtros, paginación de 22 actuaciones, Informe Mensual A4, albarán A4 actual y «Albarán anterior» de una reapertura.
- **Naturaleza:** acta de verificación visual y de UI sobre la aplicación ensamblada. **No sustituye** las suites automatizadas del M43 ni la matriz de trazabilidad.
- **Árbol:** la corrida visual no modificó código. Las correcciones posteriores de H-43-UI-01 a H-43-UI-08 tocan el calculador, los componentes, la cabecera, los estilos, el limpiador de pruebas y las suites. Los datos temporales de paginación se retiraron al terminar y el servidor local se detuvo.

> Se registran **8 hallazgos**: 2 de prioridad alta, 2 media y 4 baja. Los 8 hallazgos (H-43-UI-01 a H-43-UI-08) quedaron corregidos y cerrados. Ninguno bloqueaba el flujo completo ni perdía datos. Los dos altos afectaban a información del Informe A4 y a la lectura de fechas en el histórico y en el albarán; los demás eran de responsive, limpieza de datos de prueba y acabado visual.

---

## 1. Resumen ejecutivo

| Orden | ID | Prioridad | Hallazgo | Estado |
|---:|---|---|---|---|
| 1 | **H-43-UI-01** | **Alta** | La columna «Actividad» del Informe Mensual siempre muestra «—» | **Cerrado (2026-12-14)** |
| 2 | **H-43-UI-02** | **Alta** | El histórico y el albarán muestran fechas UTC en crudo en vez de la fecha local | **Cerrado (2026-12-14)** |
| 3 | **H-43-UI-03** | **Media** | En móvil, la tabla oculta SLA, actividad y «Albarán A4» tras un scroll horizontal | **Cerrado (2026-12-14)** |
| 4 | **H-43-UI-04** | **Media** | Las máquinas de prueba `E2E-SHV-*` quedan visibles en el portal | **Cerrado (2026-12-14)** |
| 5 | **H-43-UI-05** | **Baja** | La cabecera de sede se rompe visualmente a 360 px | **Cerrado (2026-12-14)** |
| 6 | **H-43-UI-06** | **Baja** | Las tarjetas de máquina de la misma fila no alinean su borde superior | **Cerrado (2026-12-14)** |
| 7 | **H-43-UI-07** | **Baja** | La paginación móvil apila «Siguiente» en una línea suelta | **Cerrado (2026-12-14)** |
| 8 | **H-43-UI-08** | **Baja** | El botón de cerrar modal mide 25 × 44 px en móvil | **Cerrado (2026-12-14)** |

**Lectura de prioridades:** Alta = dato esencial ausente o ilegible en una superficie principal, con workaround; Media = acción principal poco accesible o datos de prueba que contaminan la demostración; Baja = deuda de responsive, alineación o tamaño táctil sin impacto funcional.

---

## 2. Metodología

1. Se levantó la app local y se inició sesión real con `SEDE-BCN-01` y la clave DEV del banco.
2. Se recorrió el catálogo de máquinas: tarjetas operativas, con avería, reabiertas y con «Albarán anterior».
3. Se abrió «🏛️ Histórico y Albaranes»: KPIs, selector de mes, filtros, tabla, estado vacío y paginación.
4. Se abrió el Informe Mensual de SLA y se contrastaron sus tablas con la tabla histórica.
5. Se abrió el albarán A4 de una actuación cerrada y el «Albarán anterior» de la reapertura `INC-SHV-A4`.
6. Se sembraron 22 actuaciones temporales `INC-UI-PAG-*` en `E2E-SHV-P1` para ver la paginación real: 20 filas en la página 1, 2 en la página 2 y el contador `Página 1 de 2 · 22 actuaciones`.
7. Se repitieron las pantallas a `360 × 800 px` y se midieron `getBoundingClientRect()`, `scrollWidth`, `clientWidth` y estilos calculados.
8. Se revisaron consola y red. Tras cargar el banco correcto no aparecieron errores en el flujo normal.
9. Se retiraron las actuaciones temporales con `TestDataCleaner::purgeIncidentsMatchingTicket()` y se detuvo el servidor.

> **Nota de entorno:** el primer arranque sin `DATABASE_URL` devolvió un `500` genérico en `POST /api/auth/site-login`. Se reinició con `deploy/local/postgres/.env.battery` y el login funcionó. No se contabiliza como hallazgo del producto.

---

## 3. Hallazgos detallados

### H-43-UI-01 · Alta · Cerrado (2026-12-14) · La columna «Actividad» del Informe Mensual siempre muestra «—»

**Qué ocurre.** El Informe Mensual de SLA abre correctamente, pero la columna «ACTIVIDAD» de la tabla «Intervenciones» aparece vacía en todas las filas. En la corrida con 22 actuaciones temporales se contaron **24/24** celdas con «—». También ocurre con las dos actuaciones del escenario base.

**Evidencia.**

- DOM del informe: `document.querySelectorAll('[data-testid="report-interventions-table"] tbody tr td:nth-child(5)')` devuelve `—` en todas las filas.
- La plantilla lee `row.effective_activity_at` en [`SiteMonthlySlaReportModal.js:252`](../public/assets/js/components/SiteMonthlySlaReportModal.js#L252).
- La proyección del backend entrega `resolved_at`, pero no `effective_activity_at`, en [`SiteServiceHistoryCalculator.php:385`](../src/Core/Service/SiteServiceHistoryCalculator.php#L385).

**Causa.** Contrato de datos desalineado entre el cálculo del informe y la plantilla Vue: el backend publica `resolved_at` y la vista espera `effective_activity_at`.

**Impacto.** El responsable de sede no puede saber cuándo ocurrió cada intervención del informe. El dato existe en el histórico, pero no en el A4. Es un defecto funcional del informe, no solo visual.

**Reproducción.**

1. Entrar como Responsable de Sede.
2. Abrir «🏛️ Histórico y Albaranes».
3. Pulsar «🖨️ Informe Mensual SLA (A4)».
4. Bajar a «Intervenciones» y comprobar que «ACTIVIDAD» muestra «—» en todas las filas.

**Criterio de cierre.** Publicar `effective_activity_at` en `buildInterventions()` o leer `resolved_at` en la plantilla, y añadir una aserción que compruebe una fecha no vacía en la primera fila del informe.

**Corrección aplicada (2026-12-14).** Se añadió `effective_activity_at` a la proyección de `buildInterventions()` con la misma precedencia que la fila histórica (`resolved_at` → `closed_at` → `cancelled_at` → `created_at`). La regresión queda cubierta en tres niveles:

- `SiteServiceHistoryDomainTest` exige las **17 claves** del contrato y el valor `2026-12-05 13:00:00` de la primera intervención: **190/190**.
- `SiteServiceHistoryApiTest` comprueba que la primera intervención publica una actividad efectiva no vacía: **95/95**.
- El runner E2E recorre la celda real del A4 y exige que ninguna fila muestre «—»: **19/19**.

La verificación de H-43-UI-01 dejó la batería global en **493 suites · 19.965 aserciones · 0 fallos** y el canal `new_engine` en **105/105 suites · 3.691 aserciones · 0 no ejecutables**; `DocMetricsGuard` quedó coherente.

---

### H-43-UI-02 · Alta · Cerrado (2026-12-14) · Fechas UTC en crudo en el histórico y en el albarán

**Qué ocurre.** Varias fechas de las superficies nuevas se muestran como cadenas técnicas de PostgreSQL, no como fecha local:

- Histórico: `2026-12-01 08:22:00+00`.
- Aviso de albarán histórico: `2026-11-20 09:00:00+00`.
- Pie del albarán: `Firmado el 2026-11-20 09:00:00+00`.
- Cabecera del albarán histórico: `Resolución: 2026-11-20 10:00:00+01` e `Intervención: 2026-11-20 09:00:00+00`.

En cambio, el informe muestra `Generado: 14/12/2026, 10:35` con formato local. El resultado es incoherente entre pantallas.

**Evidencia.**

- `new Date('2026-12-14T08:26:53+00')` devuelve `Invalid Date` en Chromium; el offset corto de PostgreSQL no se interpreta.
- [`LocationServiceHistoryTab.js:369`](../public/assets/js/components/LocationServiceHistoryTab.js#L369) y [`ServiceSheetModal.js:208`](../public/assets/js/components/ServiceSheetModal.js#L208) tienen formateadores locales que no normalizan `+00` a `+00:00`.
- [`DateTimeFormat.js`](../public/assets/js/utils/DateTimeFormat.js) ya corrige offsets cortos y devuelve `—` para valores inválidos, pero estos componentes no lo usan.

**Causa.** Duplicación de la lógica de formato: cada componente implementa su propio `formatDateTime` y ninguno aplica la normalización del offset corto que sí tiene la utilidad compartida.

**Impacto.** El usuario ve horas UTC y formatos inconsistentes; puede interpretar mal la hora de la intervención o de la firma. No impide abrir el albarán ni cambiar datos, pero degrada la confianza en el documento.

**Reproducción.**

1. Entrar como Responsable de Sede.
2. Abrir «🏛️ Histórico y Albaranes».
3. Comprobar la columna «ACTIVIDAD» de cualquier fila.
4. Abrir «Albarán anterior» de `SHV-A4` y revisar el aviso, «Resolución», «Intervención» y «Firmado el».

**Criterio de cierre.** Usar la utilidad compartida en ambos componentes o normalizar el offset antes de `new Date()`, y añadir una aserción con un timestamp `+00` que exija formato local.

**Corrección aplicada (2026-12-14).** `LocationServiceHistoryTab` y `ServiceSheetModal` importan `formatDateTime` de `public/assets/js/utils/DateTimeFormat.js`. El albarán conserva la cadena vacía cuando no hay valor y delega el resto en la utilidad compartida; el histórico usa la utilidad directamente. La regresión usa un timestamp `+00` en los dos componentes y exige que no quede ni el offset ni la marca cruda `2026-`:

- `site_service_history_tab.test.mjs` comprueba la actividad del histórico: **34/34**.
- `ServiceSheetModalTest.mjs` comprueba la fecha del albarán: **29/29**.
- `DateTimeFormatTest.mjs` mantiene su caso de offset corto: **5/5**.

La verificación final deja la batería global en **493 suites · 19.967 aserciones · 0 fallos** y el canal `new_engine` en **105/105 suites · 3.691 aserciones · 0 no ejecutables**; `DocMetricsGuard` queda coherente.

---

### H-43-UI-03 · Media · Cerrado (2026-12-14) · La tabla móvil oculta SLA, actividad y albarán

**Qué ocurre.** A `360 × 800 px`, la tabla del histórico mide **760 px** dentro de un contenedor de **313 px**. En la primera vista solo se ven TICKET, MÁQUINA y ESTADO. SLA, ACTIVIDAD y «Albarán A4» quedan a la derecha y exigen desplazamiento horizontal. La barra horizontal aparece al final de la tabla.

**Evidencia.**

- `.vg-sla-history__table-wrap`: `clientWidth = 313`, `scrollWidth = 760`, `overflow-x: auto`.
- La acción «Albarán A4» está en la sexta columna y no se ve en el primer viewport móvil.
- La página no desborda a nivel de documento; el scroll es interno y no hay un indicador persistente.

**Causa.** La tabla conserva el ancho de escritorio y se resuelve con scroll horizontal dentro de la tarjeta, sin una variante de tarjetas para móvil.

**Impacto.** La acción principal del histórico queda fuera de la vista inicial. El usuario puede encontrarla desplazando, pero no hay una pista clara y el patrón es incómodo en un portal de sede.

**Reproducción.**

1. Abrir el portal a 360 px.
2. Entrar en «🏛️ Histórico y Albaranes».
3. Comprobar que solo se ven las tres primeras columnas.
4. Desplazar la tabla hasta el extremo derecho para encontrar «Albarán A4».

**Criterio de cierre.** Añadir una vista de tarjetas para móvil o fijar la columna de acción, con una prueba de layout a 360 px que compruebe que el botón es visible sin scroll horizontal.

**Corrección aplicada (2026-12-14).** En viewports de hasta 640 px, la última columna de la tabla usa `position: sticky; right: 0` con el fondo de tarjeta y un borde izquierdo. La acción «Albarán A4» queda fijada al borde derecho del contenedor sin desplazar la tabla; SLA y actividad siguen disponibles con el scroll horizontal existente.

La regresión 2.7 de `SiteServiceHistoryLayoutBrowserTest` mide el botón real a 360 px y exige que esté dentro del viewport, visible y con `scrollLeft = 0`: **22/22**. El E2E de Chromium sigue en **19/19**. La batería global queda en **493 suites · 19.967 aserciones · 0 fallos** y el canal `new_engine` en **105/105 suites · 3.692 aserciones · 0 no ejecutables**; `DocMetricsGuard` queda coherente.

---

### H-43-UI-04 · Media · Cerrado (2026-12-14) · Las máquinas de prueba quedan en el portal

**Qué ocurre.** Después de ejecutar el canal `new_engine`, el catálogo de la sede muestra `E2E-SHV-A1`, `E2E-SHV-A4` y `E2E-SHV-P1` como máquinas normales. Aparecen en «Todas (10)», en el filtro de máquina y en las tarjetas, aunque no tienen incidencias activas.

**Evidencia.**

- La suite purga las incidencias con `TestDataCleaner::purgeIncidentsMatchingTicket($pdo, 'INC-E2E-SHV-%')`, pero no elimina las máquinas `E2E-SHV-*`.
- En la corrida visual, el contador del catálogo era `10` y tres de esas máquinas eran fixtures de la suite.
- El filtro del histórico ofrecía `E2E-SHV-A1`, `E2E-SHV-A4` y `E2E-SHV-P1` junto a las máquinas reales.

**Causa.** La limpieza de la suite E2E solo cubre los expedientes, no el parque que crea para el escenario.

**Impacto.** El banco de pruebas parece tener máquinas reales y el catálogo de demostración queda contaminado. No afecta a producción, pero sí a la revisión visual y a cualquier persona que use la base de batería como demo.

**Reproducción.**

1. Ejecutar `php tests/run_new_engine.php SiteServiceHistoryPortalE2E`.
2. Abrir el portal de `SEDE-BCN-01`.
3. Comprobar las tarjetas `E2E-SHV-A1`, `E2E-SHV-A4` y `E2E-SHV-P1`.

**Criterio de cierre.** Retirar las máquinas del escenario en el `finally` de la suite o crearlas en un espacio aislado, y añadir una comprobación de residuo cero.

**Corrección aplicada (2026-12-14).** `TestDataCleaner` incorpora `purgeMachinesMatchingCode()`, que abre la ventana de purga del arnés y elimina solo las máquinas cuyo `code` casa con `E2E-SHV-%`. La suite limpia expedientes y máquinas al inicio y en el `finally`, y después consulta la base para exigir **0 máquinas** y **0 expedientes** del escenario. La regresión forma parte del E2E real: **20/20 aserciones**.

La verificación final deja la batería global en **493 suites · 19.967 aserciones · 0 fallos** y el canal `new_engine` en **105/105 suites · 3.693 aserciones · 0 no ejecutables**; `DocMetricsGuard` queda coherente.

---

### H-43-UI-05 · Baja · Cerrado (2026-12-14) · La cabecera de sede se rompe a 360 px

**Qué ocurre.** A 360 px, la cabecera superior no se reorganiza con claridad:

- El badge `SEDE-BCN-01` se parte en dos líneas.
- El nombre de la sede se trunca como `Hospital del Mar - Edificio Ce...`.
- Las pestañas se apilan de forma desigual: dos a ancho completo, dos en una fila.
- La cabecera fija ocupa unos 150 px de alto y reduce el espacio útil.

**Evidencia.** Captura a 360 × 800 y medidas del DOM: el contenido mide 345 px, sin desbordamiento horizontal de página; el problema es de jerarquía y ajuste interno, no de overflow global.

**Causa.** Los elementos de identidad y navegación conservan el layout de escritorio y se envuelven sin una regla móvil específica.

**Impacto.** La primera pantalla se ve menos cuidada y el nombre de la sede se corta. No impide operar.

**Reproducción.** Abrir el portal a 360 px y observar la cabecera y la fila de pestañas.

**Criterio de cierre.** Reorganizar la cabecera en dos bloques en móvil, mantener el badge en una línea y unificar el ancho de las pestañas.

**Corrección aplicada (2026-12-14).** La cabecera autenticada separa identidad y acciones en dos bloques. En móvil se apilan a ancho completo; el badge no se parte y el nombre puede envolver sin desbordar. Las cuatro pestañas pasan a una rejilla 2×2 con celdas iguales y 44 px de alto mínimo. La regresión `1.4` de `SiteServiceHistoryLayoutBrowserRunner` mide la dirección de la cabecera, el badge, las dos columnas y el ancho uniforme a 360 px: **23/23** en Chromium real.

La verificación final deja la batería global en **493 suites · 19.967 aserciones · 0 fallos** y el canal `new_engine` en **105/105 suites · 3.694 aserciones · 0 no ejecutables**; `DocMetricsGuard` queda coherente.

---

### H-43-UI-06 · Baja · Cerrado (2026-12-14) · Tarjetas de máquina desalineadas

**Qué ocurre.** En el catálogo de escritorio, la fila de SLA (`Estándar · Plazo objetivo: 4 h`) se dibuja dentro del wrapper y antes de `MachineCard`. Las tarjetas con avería empiezan más abajo que las operativas de su misma fila; las tarjetas operativas dejan un hueco vacío a su lado.

**Evidencia.** [`LocationPortalView.js:847`](../public/assets/js/views/LocationPortalView.js#L847) renderiza `.vg-sla-contract-row` antes de `<MachineCard>` dentro de `.vg-machine-card-wrap`. La cuadrícula alinea los wrappers, no las tarjetas, así que los bordes superiores no coinciden.

**Causa.** La fila de SLA se añade como hermano de la tarjeta en lugar de formar parte de su cabecera o de una fila de altura reservada.

**Impacto.** Es deuda visual: la cuadrícula parece rota y los huecos dificultan comparar tarjetas. No afecta a la operación.

**Reproducción.** Abrir «📋 Máquinas e Incidencias» a 1440 px y comparar una tarjeta con avería (`SHV-A1`) con una operativa (`E2E-SHV-A1`).

**Criterio de cierre.** Integrar la fila de SLA en la tarjeta o reservar la misma altura para todas las tarjetas de la fila.

**Corrección aplicada (2026-12-14).** La fila de SLA ya no es un hermano de la tarjeta: se inyecta en `MachineCard` mediante el slot `incident-sla`, dentro del borde de la tarjeta. La regresión `5.1b` mide las tarjetas de la primera fila a 1440 px, exige el mismo `top` y comprueba que el SLA pertenece a la tarjeta con incidencia, no al wrapper: **24/24** en Chromium real.

La verificación final deja la batería global en **493 suites · 19.967 aserciones · 0 fallos** y el canal `new_engine` en **105/105 suites · 3.695 aserciones · 0 no ejecutables**; `DocMetricsGuard` queda coherente.

---

### H-43-UI-07 · Baja · Cerrado (2026-12-14) · La paginación móvil apila «Siguiente»

**Qué ocurre.** A 360 px, la paginación de la página 2 muestra «Anterior» a la izquierda, el contador en el centro y «Siguiente» en una línea inferior. El contenedor envuelve los controles sin una cuadrícula móvil.

**Evidencia.** El componente declara la paginación en [`LocationServiceHistoryTab.js:527`](../public/assets/js/components/LocationServiceHistoryTab.js#L527) con botones y contador en un `div` flexible. La medición a 360 px muestra el botón «Siguiente» en una fila distinta.

**Causa.** El layout flex no tiene una regla de dos columnas o de ancho completo para móvil.

**Impacto.** La paginación sigue funcionando, pero la lectura y el toque son menos claros.

**Reproducción.** Abrir el histórico a 360 px, filtrar una máquina con más de 20 actuaciones y pasar a la página 2.

**Criterio de cierre.** Usar una cuadrícula de dos columnas con el contador centrado, o botones de ancho completo apilados de forma simétrica.

**Corrección aplicada (2026-12-14).** En viewports de hasta 640 px, `.vg-sla-history__pagination` pasa a una cuadrícula de dos columnas iguales (`repeat(2, minmax(0, 1fr))`): el contador ocupa el ancho completo centrado en la primera fila y «Anterior» y «Siguiente» comparten la segunda fila con anchos simétricos y altura táctil mínima de 44 px. La regresión `2.6b` de `SiteServiceHistoryLayoutBrowserRunner` mide el grid, el contador y ambos botones en la página 2 a 360 px: **25/25** en Chromium real.

La verificación final deja la batería global en **493 suites · 19.967 aserciones · 0 fallos** y el canal `new_engine` en **105/105 suites · 3.696 aserciones · 0 no ejecutables**; `DocMetricsGuard` queda coherente.

---

### H-43-UI-08 · Baja · Cerrado (2026-12-14) · El botón de cerrar modal es demasiado estrecho en móvil

**Qué ocurre.** En el modal del informe, el botón de cerrar mide **25 × 44 px** a 360 px. La altura cumple, pero el ancho queda por debajo del objetivo táctil de 44 × 44 px del sistema de diseño.

**Evidencia.** Medición DOM del botón con `aria-label="Cerrar ventana modal"` en el modal del informe: `width = 25.125`, `height = 44`.

**Causa.** El botón usa solo el ancho de su icono y padding lateral insuficiente en la variante móvil.

**Impacto.** El objetivo táctil es pequeño; aumenta el riesgo de tocar fuera al cerrar el modal. No bloquea.

**Reproducción.** Abrir el informe a 360 px y medir el botón de cierre.

**Criterio de cierre.** Aplicar `min-width: 44px` y centrar el icono.

**Corrección aplicada (2026-12-14).** En viewports de hasta 640 px, `.vg-modal .vg-btn-close` fija `min-width: 44px`, `min-height: 44px`, `flex-shrink: 0` y centrado con `inline-flex` en `public/assets/css/styles.css`, evitando que la cabecera flex del modal encoja el botón. La regresión `4.1b` de `SiteServiceHistoryLayoutBrowserRunner` mide el botón de cierre del informe a 360 px y exige al menos 44 × 44 px, icono centrado y `flex-shrink: 0`: **26/26** en Chromium real.

La verificación final deja la batería global en **493 suites · 19.967 aserciones · 0 fallos** y el canal `new_engine` en **105/105 suites · 3.697 aserciones · 0 no ejecutables**; `DocMetricsGuard` queda coherente.

---

## 4. Comprobaciones que pasaron

- Login real de sede y carga del catálogo.
- Cinco KPI del histórico y selector de mes.
- Filtro por máquina y búsqueda sin resultados.
- Paginación real: 20 filas en la página 1, 2 en la página 2 y contador `22 actuaciones`.
- Apertura del Informe Mensual A4 y de sus tablas.
- Albarán A4 de una actuación cerrada.
- «Albarán anterior» de la reapertura, con aviso histórico, técnico aliasado y documento enmascarado.
- Estado vacío del histórico.
- Sin errores de consola en el flujo normal tras cargar el banco correcto.

## 5. Fuera de alcance

- No se recorrieron las consolas de Coordinación, Técnico ni Reponedor; esta acta cubre las superficies del M43 en el portal de sede.
- No se abrió el diálogo de impresión del navegador ni se generó un PDF.
- La corrida visual no modificó código, esquema ni datos maestros; las correcciones posteriores de H-43-UI-01 a H-43-UI-08 se limitan al calculador, los componentes, la cabecera, los estilos, el limpiador de pruebas y las suites de regresión.
- Los datos temporales de paginación se retiraron; la limpieza de las máquinas E2E quedó cubierta por la corrección de H-43-UI-04.
