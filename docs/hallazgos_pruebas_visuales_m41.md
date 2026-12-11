# Hallazgos · Pruebas visuales y de interfaz del Módulo 41

- **Módulo:** 41 · Retirada Sanitaria de Lotes y Cuarentena APPCC
- **Especificación:** [`spec.md`](../specs/41-haccp-batch-recall-quarantine/spec.md)
- **Sistema de diseño:** [`design.md`](design.md)
- **Fecha de la corrida:** 2026-12-10
- **Rama:** `feat/haccp-batch-recall-quarantine`
- **Commit de la corrida visual:** `16816e03` · `style(m41): drop trailing blank line in campaign service test`
- **HEAD actual de la rama al corregir esta acta:** `e4ed0ea0` · `test(m41): align evidence suites with the global battery`
- **Entorno:** app local `http://127.0.0.1:8000` contra PostgreSQL local `127.0.0.1:55770`, base `vendguard_battery`.
- **Alcance:** recorrido manual en Chromium a `1280 × 900 px` y `390 × 844 px` como Coordinación, Técnico (Jordi) y Reponedor (Lucía): login, panel de Coordinación, sub-pestaña M41, detalle de campaña, Informe A4, ruta del Técnico, modal de respaldo, stock del Reponedor, banner de retiradas y modal de furgoneta.
- **Naturaleza:** acta de verificación visual y de UI sobre la aplicación ensamblada. **No sustituye** las suites automatizadas del M41 ni la matriz de trazabilidad.
- **Árbol:** la revisión visual original no modificó código. Las correcciones posteriores se aplicaron en los componentes, la API, el dominio y las pruebas de regresión; este acta se actualiza con su evidencia.

> Se registran **10 hallazgos**: 2 de prioridad alta, 5 media y 3 baja. Ninguno es P1: no hay bloqueo sin workaround ni pérdida de datos. Los dos hallazgos altos afectan a la identificación del lote en el modal de furgoneta y a la legibilidad del campo de notas; los demás son de estado de interfaz, jerarquía móvil, responsive y copy.

---

## 1. Resumen ejecutivo

| Orden | ID | Prioridad | Hallazgo | Estado |
|---:|---|---|---|---|
| 1 | **H-41-UI-01** | **Alta** | El modal de furgoneta pierde la campaña y el lote que sí muestra el banner | **Cerrado (2026-12-10)** |
| 2 | **H-41-UI-02** | **Alta** | El textarea de notas se solapa con su etiqueta y el título de la sección | **Cerrado (2026-12-10)** |
| 3 | **H-41-UI-03** | **Media** | «Cerrar campaña» está habilitado con objetivos pendientes | **Cerrado (2026-12-10)** |
| 4 | **H-41-UI-04** | **Media** | La fila de furgoneta no ofrece acción de ejecución a Coordinación | **Cerrado (2026-12-10)** |
| 5 | **H-41-UI-05** | **Media** | El banner de retiradas del Reponedor no está al inicio de su ruta | **Cerrado (2026-12-10)** |
| 6 | **H-41-UI-06** | **Media** | En móvil, el andamiaje de demo empuja el contenido y duplica identidad y «Salir» | **Cerrado (2026-12-10)** |
| 7 | **H-41-UI-07** | **Media** | El Informe A4 no se adapta al ancho móvil | **Cerrado (2026-12-10)** |
| 8 | **H-41-UI-08** | **Baja** | El filtro «Todos los estados» aparece cortado | **Cerrado (2026-12-10)** |
| 9 | **H-41-UI-09** | **Baja** | El KPI «Furgonetas pendientes» mezcla furgonetas y líneas de orden M33 | **Cerrado (2026-12-10)** |
| 10 | **H-41-UI-10** | **Baja** | Detalles menores de copy y tipografía | **Cerrado (2026-12-10)** |

**Lectura de prioridades:** Alta = dato esencial ausente en la confirmación o formulario principal visualmente roto, con workaround; Media = estado de interfaz engañoso, acción ausente o jerarquía móvil deficiente; Baja = copy, truncado o tipografía sin impacto funcional.

> **Cierre 2026-12-10:** los diez hallazgos (H-41-UI-01 a H-41-UI-10) están corregidos y cubiertos por pruebas de regresión.

---

## 2. Metodología

1. Se levantó la app local con la base de batería y se prepararon dos campañas activas (`RET-2026-9001`, `RET-2026-9002`) y un aviso para `VEND-0701`.
2. Se inició sesión como Coordinación y se recorrió «🛡️ Mantenimiento Preventivo» → «🚨 Retiradas Sanitarias de Lotes»: KPIs, asistente, filtros, tabla, detalle, acciones y Informe A4.
3. Se inició sesión como Técnico (Jordi) y se recorrió la parada de `VEND-0701`, el botón de respaldo SAT y el modal de retirada.
4. Se inició sesión como Reponedor (Lucía) y se recorrieron el stock, el banner de retiradas, la retirada de furgoneta y su modal.
5. Se repitieron las pantallas principales a `390 × 844 px`.
6. Se contrastaron capturas, DOM, `getBoundingClientRect()`, `scrollWidth`/`clientWidth`, estilos calculados y consola.
7. Se limpiaron los datos de prueba al terminar con `TestDataCleaner::purge` y `SeedRunner::seedAll`.

---

## 3. Hallazgos detallados

### H-41-UI-01 · Alta · Cerrado (2026-12-10) · El modal de furgoneta pierde la campaña y el lote

**Qué ocurre.** El banner del Reponedor muestra la campaña, el lote y las unidades:

```text
RET-2026-9002
Lote L-SAND-2602 · 12 ud. detectadas
```

Al pulsar «Retirar», el modal muestra:

```text
Retirada sanitaria de furgoneta
Campaña · lote afectado
Furgoneta ·
12 ud. detectadas del lote . La retirada deja el stock de la furgoneta a cero.
```

El usuario no puede verificar el lote dentro del formulario de confirmación. El dato existe y se ve en el banner, pero se pierde al abrir el modal.

**Evidencia.** En `RestockerRouteView.js` el banner lee `target.campaign?.recall_code` y `target.campaign?.batch_code`; el modal `BatchRecallExecutionModal.js` lee `target?.recall_code` y `target?.batch_code`. El banner pinta la campaña anidada que recibe el mismo `target` que se pasa al modal; el modal no la desenvuelve.

**Impacto.** Una retirada sanitaria exige identificar el lote. Aunque el banner previo lo muestre, el formulario de confirmación no lo repite y la acción queda expuesta a un error de identificación. No hay pérdida de datos ni bloqueo: el usuario puede cerrar el modal y volver al banner, pero la confirmación es incompleta.

**Causa.** Contrato de datos inconsistente entre el banner y el modal: uno usa `target.campaign.*`; el otro usa campos planos del target.

**Reproducción.**

1. Entrar como Reponedor con una campaña `VAN_STOCK` pendiente.
2. Abrir el banner «Retiradas sanitarias pendientes».
3. Pulsar «🚨 Retirar» sobre la furgoneta.
4. Comprobar que el modal muestra «Campaña · lote afectado» y «del lote .».

**Corrección propuesta.**

1. Normalizar el target antes de pasarlo al modal o leer `target?.campaign?.recall_code` y `target?.campaign?.batch_code` en el modal.
2. Mostrar campaña, lote y unidades detectadas en el encabezado, para que la confirmación sea inequívoca.
3. Añadir una prueba de regresión que compare el texto del banner con el subtítulo del modal para un target anidado.

**Corrección aplicada (2026-12-10).** El modal resuelve `target.campaign.recall_code` y `target.campaign.batch_code`, y conserva los campos planos como respaldo. `modalSubtitle`, el encabezado «Furgoneta · …» y el texto «del lote …» usan `vanRecallCode`, `vanBatchCode` y `vanBatchLabel`. La prueba frontend cubre un target anidado y otro plano.

**Evidencia.** `node tests/frontend/batch_recall_modals.test.mjs` → **25/25** aserciones, incluidas «El modal de furgoneta resuelve campaña y lote anidados» y «La plantilla de furgoneta usa los campos normalizados». `php tests/integration/BatchRecallLayoutBrowserTest.php` → **37/37**, incluida la aserción 3.4 que abre el modal real de furgoneta con un target anidado y comprueba campaña, lote y unidades.

**Estado:** Cerrado (2026-12-10).

**Archivos relacionados.**

- `public/assets/js/components/BatchRecallExecutionModal.js`
- `public/assets/js/components/RestockerRouteView.js`

---

### H-41-UI-02 · Alta · Cerrado (2026-12-10) · El textarea de notas se solapa con la etiqueta y el título

**Qué ocurre.** En el modal de retirada (máquina y furgoneta), el campo «Notas sanitarias» no ocupa la columna del formulario. El textarea queda a la derecha, más arriba que su etiqueta, y se monta sobre el título «Notas sanitarias y evidencia». El contador se parte en dos líneas.

**Evidencia medida.** A `1280 × 900 px`:

```text
textarea.width:                164 px
textarea.top:                  477 px
label.top:                     525 px
label.display:                 inline
contador:                      «0 caracteres · 0 bloques de texto», partido
```

El grupo `.batch-recall-field` es un `<label>` en línea; el textarea es `inline-block` y se alinea por línea base. El resultado visible es que el textarea flota por encima de la etiqueta y deja un hueco grande a la izquierda. En `390 × 844 px` el solapamiento es mayor y el placeholder se corta.

**Impacto.** El campo principal de justificación sanitaria parece roto y es incómodo de usar. No se probó el envío; el defecto reduce la confianza en un formulario crítico y dificulta leer el contador de caracteres.

**Causa.** Falta una regla de bloque para el campo: el textarea debería ser `display: block; width: 100%` dentro de un contenedor en columna. El contador debería quedar debajo del textarea, no a su lado.

**Reproducción.**

1. Abrir una retirada de máquina o de furgoneta.
2. Bajar hasta «Notas sanitarias y evidencia».
3. Comprobar que el textarea se superpone a la etiqueta y al título.
4. Medir `getBoundingClientRect()` del textarea y del `<label>`.

**Corrección propuesta.**

1. Convertir `.batch-recall-field` en un contenedor de bloque (`display: flex; flex-direction: column; gap: 6px`).
2. Aplicar `textarea { width: 100%; min-height: 96px; resize: vertical; }`.
3. Colocar el contador debajo, alineado a la izquierda, con `display: block`.
4. Añadir una comprobación de layout a 1280 y 390 px que verifique que el textarea no se solapa con la etiqueta.

**Corrección aplicada (2026-12-10).** Se añadió el bloque `.batch-recall-field` en `styles.css`: etiqueta y control en columna, control al 100% del ancho, textarea de 96 px mínimo y contador debajo. La rejilla térmica pasa a una columna por debajo de 560 px. El textarea mide **286 × 96 px a 360 px** y **678 × 96 px a 1440 px**, sin solapar la etiqueta ni el título.

**Evidencia.** `php tests/integration/BatchRecallLayoutBrowserTest.php` → **37/37** aserciones, con las nuevas 3.3, 3.4 y 5.7; `node tests/frontend/batch_recall_modals.test.mjs` → **25/25**, incluida la regla CSS.

**Estado:** Cerrado (2026-12-10).

**Archivos relacionados.**

- `public/assets/js/components/BatchRecallExecutionModal.js`
- Hoja de estilos del modal de retirada

---

### H-41-UI-03 · Media · Cerrado (2026-12-10) · «Cerrar campaña» está habilitado con objetivos pendientes

**Qué ocurre.** En el detalle de una campaña con **2 objetivos de máquina pendientes**, el botón «Cerrar campaña» aparece como acción primaria azul y está habilitado. No se pulsó el botón. El contrato de cierre rechaza la operación con `409 RECALL_HAS_PENDING_TARGETS`: no se puede cerrar hasta resolver todos los objetivos.

**Evidencia.** El DOM del modal devuelve:

```text
Cerrar campaña · disabled=false · clase vg-btn-primary
```

El detalle muestra 2 objetivos de máquina pendientes. El cierre solo es válido cuando no quedan pendientes.

**Impacto.** El coordinador puede pulsar una acción que la interfaz presenta como válida y recibir un error. La acción terminal debería estar deshabilitada o explicar qué falta.

**Causa.** El botón no consume el estado `pending` del detalle para calcular su `disabled`.

**Corrección propuesta.**

1. Deshabilitar «Cerrar campaña» mientras `pending_machines + pending_van_targets > 0`.
2. Añadir un texto o tooltip: «Resuelve los objetivos pendientes antes de cerrar».
3. Añadir una prueba de regresión del estado del botón con objetivos pendientes y con todos resueltos.

**Corrección aplicada (2026-12-10).** `detailCanClose` exige una campaña `ACTIVE` y cero objetivos pendientes de máquina, furgoneta u orden. El botón sigue visible para campañas activas, queda deshabilitado y muestra el motivo «Resuelve N objetivos pendientes antes de cerrar la campaña». `openClose()` también rechaza la apertura mientras quede alguno.

**Evidencia.** `node tests/frontend/coordinator_batch_recall_tab.test.mjs` → **30/30** aserciones: bloqueo con 2 pendientes, guarda de apertura y habilitación con 0. `php tests/integration/BatchRecallLayoutBrowserTest.php` → **37/37**; la aserción 2.4 comprueba en Chromium real que el botón está deshabilitado y que el aviso existe.

**Estado:** Cerrado (2026-12-10).

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorBatchRecallSubTab.js`

---

### H-41-UI-04 · Media · Cerrado (2026-12-10) · La fila de furgoneta ofrece retirada a Coordinación

**Decisión.** Coordinación **sí** ejecuta la retirada de furgoneta. La consola de Coordinación expone **12 rutas** propias; la especificación D1 permite tramitar la retirada indicando el ejecutor activo y la ruta `POST /api/coordinator/batch-recalls/van-targets/{targetId}/execute` ya la admite. El ejecutor es el Reponedor titular del objetivo, que el servicio exige activo y con rol `RESTOCKER`; Coordinación la registra en su nombre. La depuración de líneas M33 sigue siendo una acción separada.

**Corrección aplicada.** La tabla de «Furgonetas y órdenes de carga» pinta «🚨 Retirar furgoneta» solo para objetivos `VAN_STOCK` en `PENDING`. El botón abre `BatchRecallExecutionModal` en modo `van` con el target completo, la campaña y el lote normalizados, y `executor_user_id` del Reponedor titular. La misma fila conserva «🧹 Depurar línea» para `LOADING_ORDER_ITEM` y muestra una nota que explica quién ejecuta la retirada. Si el objetivo no tiene Reponedor titular, el botón queda deshabilitado.

El modal mostraba «este rol no puede subir la evidencia» a Coordinación. Se añadió el canal `POST /api/coordinator/batch-recalls/evidence-photo` y el uploader correspondiente, de modo que Coordinación puede adjuntar la fotografía Art. V.5 y completar la ejecución sin depender de que el Reponedor esté presente. La validación de la furgoneta acepta tanto una URL http(s) como la ruta interna `/uploads/<hash>.<ext>` que devuelve el uploader.

**Evidencia.**

- `node tests/frontend/coordinator_batch_recall_tab.test.mjs` → **30/30**: la fila ofrece la acción, el modal abre en modo `van` con el target y el ejecutor titular, y el uploader de Coordinación transporta el archivo.
- `node tests/frontend/batch_recall_modals.test.mjs` → **25/25**: Coordinación envía `executor_user_id` y evidencia a la ruta de furgoneta; el modal identifica al ejecutor titular.
- `php tests/integration/BatchRecallLayoutBrowserTest.php` → **37/37**: Chromium real comprueba la acción de la fila y el modal con campaña, lote y ejecutor (aserciones 2.6 y 2.7).
- `php tests/integration/BatchRecallApiTest.php` → **54/54**: la ruta de evidencia responde `403`/`401` a roles ajenos y `400 NO_FILE_PROVIDED` sin archivo; además, sube un PNG real, comprueba que queda en `public/uploads/`, ejecuta un `VAN_STOCK` como Coordinación con `executor_user_id` y verifica en la respuesta y en la base `RESOLVED`, `executed_by`, `registered_by` y el stock a cero.
- `php tests/unit/BatchRecallDomainModelsTest.php` → incluye la aceptación de la ruta interna `/uploads/<hash>.<ext>` en `resolveVanStock()`.

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorBatchRecallSubTab.js`
- `public/assets/js/components/BatchRecallExecutionModal.js`
- `public/assets/js/api.js`
- `src/Presentation/Controller/CoordinatorBatchRecallController.php`
- `src/Presentation/Routing/AppRouter.php`
- `tests/frontend/coordinator_batch_recall_tab.test.mjs`
- `tests/frontend/batch_recall_modals.test.mjs`
- `tests/Support/BatchRecallLayoutBrowserRunner.mjs`
- `tests/Support/batch_recall_layout_browser.html`

**Estado:** Cerrado (2026-12-10).

---

### H-41-UI-05 · Media · Cerrado (2026-12-10) · El banner de retiradas no está al inicio de la ruta del Reponedor

**Qué ocurre.** En la vista del Reponedor, el banner «🚨 Retiradas sanitarias pendientes» aparece después de «Mi Stock en Furgoneta», «Última orden liquidada» y la lista de lotes. En la primera pantalla no se ve; hay que desplazarse para encontrarlo.

**Impacto.** La alerta sanitaria urgente queda por debajo de información de stock y de una orden histórica. La especificación (perfil Reponedor) pide ver las máquinas inmovilizadas «en cabeza del Bloque 1» de la ruta. Un reponedor puede empezar a cargar sin ver la retirada pendiente.

**Causa.** El orden del template antepone stock y última orden al bloque de retiradas.

**Corrección propuesta.**

1. Mover el banner justo después de la cabecera y el estado de turno, antes de «Mi Stock».
2. Si se mantiene abajo, añadir un aviso fijo o un contador en la cabecera que enlace al banner.
3. Verificar a 1280 y 390 px que el banner entra en la primera pantalla o que el aviso superior es visible.

**Corrección aplicada (2026-12-10).** El bloque del banner se movió después de la cabecera, la barra de turno y sus avisos, y antes de la orden de carga activa, el stock de furgoneta y la última orden liquidada. La prueba de regresión compara las posiciones de los marcadores en el template y exige una sola instancia del banner.

**Evidencia.** `node tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs` → **23/23**, incluida «H-41-UI-05: el banner sanitario va después del turno y antes de la orden y el stock». Comprobación puntual en Chromium real con la vista montada y una retirada `VAN_STOCK` pendiente: a **390 × 844 px** el banner ocupa `top 277 → 423,9 px` y el stock empieza en `435,9 px`; a **1280 × 900 px** ocupa `top 249,4 → 396,3 px` y el stock empieza en `408,3 px`. En ambos casos el banner queda dentro del primer viewport, con `scrollY=0` y sin scroll horizontal (`scrollWidth = 390/1280`).

**Estado:** Cerrado (2026-12-10).

**Archivos relacionados.**

- `public/assets/js/components/RestockerRouteView.js`
- `tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs`

---

### H-41-UI-06 · Media · Cerrado (2026-12-10) · En móvil, el andamiaje de demo empuja el contenido y duplica identidad y «Salir»

**Qué ocurre.** A `390 × 844 px`, el selector de perfil, el panel de credenciales demo y la cabecera global ocupan la primera parte de la pantalla. En la vista del Técnico, la tarjeta «Jordi Técnico Ruta BCN» sí entra en el primer viewport; la ruta de trabajo queda debajo. La identidad y «Salir» aparecen dos veces: en el header global y en la tarjeta del rol.

**Evidencia.** En la sesión redimensionada desde escritorio, el panel de credenciales conserva el estado abierto (`Ocultar credenciales demo`) y muestra las cuatro credenciales antes del contenido. La tarjeta «Jordi Técnico Ruta BCN» sí entra en el primer viewport; la ruta de trabajo queda debajo. No se comprobó una carga inicial limpia a 390 px; el estado puede depender de la sesión.

**Impacto.** En un teléfono, el usuario de campo ve primero el andamiaje de demo y después su tarjeta; la ruta de trabajo queda por debajo del primer viewport. La repetición de identidad y «Salir» añade ruido y dos puntos de salida.

**Causa.** El shell global y la cabecera del rol no se coordinan en móvil; el panel demo no se colapsa al cambiar el ancho si ya estaba abierto.

**Corrección propuesta.**

1. Verificar y forzar el colapso del panel demo en la carga móvil inicial y al cruzar el breakpoint.
2. Eliminar «Salir» de la tarjeta del rol o del header global; dejar un único punto.
3. Reducir la cabecera del rol a una línea con nombre y estado.
4. Añadir una prueba de layout a 390 px que mida la posición del contenido operativo.

**Corrección aplicada (2026-12-10).** `app.js` escucha el cambio del breakpoint `(min-width: 701px)` y cierra el panel de credenciales demo al entrar en móvil. El navbar oculta la identidad de campo duplicada y conserva un único «Salir»; las cabeceras de Técnico y Reponedor eliminan su botón local y muestran nombre y estado en una línea. En móvil se oculta el botón de guía del Técnico porque «Ayuda» ya está en el navbar; con esa acción menos, la cabecera del rol cabe en una fila.

**Evidencia.**

- `node tests/unit/MobileShellLayoutGuardTest.mjs` → **16/16**: colapso al cruzar el breakpoint, un solo «Salir», identidad de campo oculta en el navbar móvil y guía duplicada oculta.
- `node tests/frontend/technician_route_view.test.mjs` → **25/25**; `node tests/frontend/restocker_route_view.test.mjs` → **279/279**.
- Chromium real con el shell montado: a **1280 × 900 px** el panel demo está abierto y hay un solo «Salir»; al pasar a **390 × 844 px** el panel queda cerrado (`Ver credenciales demo`), la identidad del navbar se oculta, queda un solo «Salir», la cabecera del Técnico mide **70 px** y nombre/estado comparten línea. La barra de turno empieza en **372,8 px**, dentro del primer viewport, con `scrollY=0` y sin scroll horizontal (`scrollWidth=390`).

**Estado:** Cerrado (2026-12-10).

**Archivos relacionados.**

- `public/assets/js/app.js`
- `public/assets/js/components/AppNavbar.js`
- `public/assets/css/styles.css`
- `public/assets/js/views/TechnicianRouteView.js`
- `public/assets/js/components/RestockerRouteView.js`
- `tests/unit/MobileShellLayoutGuardTest.mjs`

---

### H-41-UI-07 · Media · Cerrado (2026-12-10) · El Informe A4 no se adapta al ancho móvil

**Qué ocurre.** A `390 px`, el modal del Informe A4 mantiene una hoja de 618 px dentro de un modal de 360 px. Aparece scroll horizontal. La tabla de resumen tiene 5 columnas; en la captura se ven las 3 primeras. Los códigos como `VEND-0101` se parten en dos líneas.

**Impacto.** La vista previa del A4 no se puede leer de un vistazo en móvil. El scroll horizontal es comprensible por el formato A4, pero no hay una indicación visible y la tabla se corta en seco.

**Causa.** La hoja conserva un ancho fijo de impresión y no ofrece un modo «ajustar al ancho» ni una versión de tarjetas para móvil.

**Corrección propuesta.**

1. Añadir un botón «Ajustar al ancho» o aplicar `transform: scale()` con un ancho lógico A4.
2. Mostrar una indicación de scroll horizontal y fijar la primera columna.
3. En móvil, ofrecer una vista de resumen en tarjetas antes de la hoja imprimible.
4. Evitar el corte de códigos con `white-space: nowrap` en la columna «Máquina».

**Corrección aplicada (2026-12-10).** La hoja A4 es ahora `box-sizing: border-box` con `width: 100%`, `min-width: 0` y `max-width: 180mm`, y los contenedores de tabla limitan su ancho al de la hoja. En móvil (`≤ 560 px`) el resumen consolidado deja de ser una tabla de cinco columnas y se muestra como tarjetas etiquetadas de dos columnas (`data-label`), de modo que los cinco indicadores se leen sin desplazamiento. Las tablas de máquinas y de furgonetas conservan su desplazamiento horizontal propio, ahora con una indicación visible «Desliza la tabla para ver todas las columnas →», y la columna «Máquina» usa `white-space: nowrap` para no partir códigos como `VEND-0101`.

**Evidencia.**

- `node tests/Support/BatchRecallLayoutBrowserRunner.mjs` → **37/37** (antes 36/37), con las nuevas comprobaciones: el resumen mide `scrollWidth = clientWidth` a 360 px, el código de máquina calcula `white-space: nowrap` y las dos tablas largas muestran la indicación de desplazamiento. La hoja A4 mide **286 px** dentro de un diálogo de 328 px a 360 × 800 y **316 px** dentro de 358 px a 390 × 844, con `scrollWidth = clientWidth` en ambos casos y sin desbordamiento del documento.
- `node tests/frontend/batch_recall_modals.test.mjs` → **25/25**: la plantilla del informe publica el resumen etiquetado, la clase de código y la indicación de desplazamiento.
- Medición en Chromium real a 390 × 844: la hoja no mide 618 px ni desborda el modal; el desbordamiento del documento del acta original no se reproduce. Los defectos de legibilidad que sí se reproducían (resumen recortado, códigos partidos y ausencia de aviso de desplazamiento) quedan corregidos y cubiertos.

**Estado:** Cerrado (2026-12-10).

**Archivos relacionados.**

- `public/assets/js/components/BatchRecallReportModal.js`
- `tests/Support/BatchRecallLayoutBrowserRunner.mjs`
- `tests/frontend/batch_recall_modals.test.mjs`

---

### H-41-UI-08 · Baja · Cerrado (2026-12-10) · El filtro «Todos los estados» aparece cortado

**Qué ocurre.** El select de estado muestra «Todos los estado» (sin la `s` final) a 1280 y a 390 px. El ancho del control no deja ver la etiqueta completa.

**Impacto.** Es un defecto de copy y de ajuste del control; no impide filtrar, pero se lee como un error.

**Causa.** El ancho del select es menor que el texto de la opción y no hay truncado controlado ni tooltip.

**Corrección propuesta.**

1. Ampliar el control o acortar la etiqueta a «Todos».
2. Verificar que las demás opciones (`Pendiente`, `Cancelada`, etc.) caben.
3. Añadir una comprobación de ancho del select a 1280 y 390 px.

**Corrección aplicada (2026-12-10).** La opción por defecto pasa de «Todos los estados» a «Todos». Con el control compacto de 160 px, el ancho útil medido es de 114 px y la etiqueta anterior medía 120,2 px, de ahí el recorte; «Todos» deja «Anulada» (la más larga, 53,9 px) como máximo. Las cuatro opciones (`Todos`, `Activa`, `Cerrada`, `Anulada`) caben con holgura y el control no cambia de tamaño.

**Evidencia.**

- `node tests/Support/BatchRecallLayoutBrowserRunner.mjs` → **37/37** (antes 36/37), con la nueva comprobación 1.6 que mide la etiqueta más larga con la fuente real del select y la compara con su ancho útil a 360 × 800 (caso más estrecho que los 390 px del hallazgo): **53,9 px ≤ 114 px**. El mismo control fijo de 160 px se usa a 1440 px, por lo que la comprobación cubre también el escritorio.
- `node tests/frontend/coordinator_batch_recall_tab.test.mjs` → **30/30**: guarda que ninguna etiqueta del filtro de estado supere los 10 caracteres.

**Estado:** Cerrado (2026-12-10).

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorBatchRecallSubTab.js`
- `tests/Support/BatchRecallLayoutBrowserRunner.mjs`
- `tests/frontend/coordinator_batch_recall_tab.test.mjs`

---

### H-41-UI-09 · Baja · Cerrado (2026-12-10) · El KPI «Furgonetas pendientes» mezcla furgonetas y líneas de orden M33

**Qué ocurre.** El KPI «Furgonetas pendientes» se alimenta de `pending_van_targets`, que cuenta los objetivos `VAN_STOCK` y las líneas `LOADING_ORDER_ITEM` (M33) de la misma tabla. La etiqueta no distingue ambos tipos. En la corrida el KPI mostró 3; el desglose exacto no se conservó tras la limpieza. El A4 ya se corrigió a «Furgonetas / órdenes», pero el KPI conserva el nombre corto.

**Impacto.** El coordinador puede interpretar que todas las pendientes son furgonetas. Es una ambigüedad de lectura, no un error de cálculo.

**Causa.** La etiqueta del KPI no distingue los dos tipos de objetivo.

**Corrección propuesta.**

1. Cambiar el KPI a «Furgonetas / órdenes pendientes» o añadir un desglose en el tooltip.
2. Mantener el valor agregado si el contrato lo exige.
3. Añadir una prueba de copy del KPI.

**Corrección aplicada (2026-12-10).** La etiqueta del KPI pasa a «Furgonetas / órdenes pendientes», la misma denominación que ya usa el Informe A4. El valor sigue siendo el agregado de `pending_van_targets` (objetivos `VAN_STOCK` más líneas `LOADING_ORDER_ITEM` de M33); no cambia el contrato ni el cálculo, solo el copy que el coordinador lee.

**Evidencia.**

- `node tests/frontend/coordinator_batch_recall_tab.test.mjs` → **30/30** (antes 29/30): nueva comprobación de copy que exige `kpiCards[2].label === 'Furgonetas / órdenes pendientes'`.
- `node tests/Support/BatchRecallLayoutBrowserRunner.mjs` → **37/37**: el KPI más largo sigue contenido en su tarjeta a 360 × 800 (`bad: []`) y la consola no desborda.

**Estado:** Cerrado (2026-12-10).

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorBatchRecallSubTab.js`
- `tests/frontend/coordinator_batch_recall_tab.test.mjs`

---

### H-41-UI-10 · Baja · Cerrado (2026-12-10) · Detalles menores de copy y tipografía

**Qué ocurre.**

- El banner del Reponedor usa «2 máquina(s) y 1 objetivo(s) de furgoneta».
- La ruta muestra «0.0 km» con punto decimal.
- En el A4, los códigos de máquina se parten en dos líneas (`VEND-` / `0101`).
- El header global y la tarjeta del rol repiten «Salir».

**Impacto.** Son detalles de acabado. No cambian el comportamiento ni los datos, pero restan coherencia a una interfaz de herramienta técnica.

**Causa.** Textos con pluralización manual, formato de número no unificado y columnas del A4 sin `nowrap`.

**Corrección propuesta.**

1. Usar un helper de pluralización para «máquina/máquinas» y «objetivo/objetivos».
2. Formatear la distancia con la misma configuración local que el resto de números.
3. Aplicar `white-space: nowrap` a la columna «Máquina» del A4.
4. Dejar un único «Salir».

**Corrección aplicada (2026-12-10).** Los cuatro detalles quedan resueltos:

- El banner del Reponedor usa `pluralizeCount()`: «2 máquinas y 1 objetivo de furgoneta», sin el «(s)» manual.
- La distancia de ruta y la de cada parada usan `formatDistanceKm()` con `Intl.NumberFormat('es-ES')` de un decimal: «0,0 km», coherente con el resto de números de la aplicación.
- Los códigos de máquina del A4 ya no se parten: la columna «Máquina» lleva `white-space: nowrap` (corregido en H-41-UI-07).
- Queda un único «Salir», en el navbar global; las cabeceras de rol ya no lo repiten (corregido en H-41-UI-06).

**Evidencia.**

- `node tests/frontend/restocker_route_view.test.mjs` → **279/279** (antes 276/279), con tres comprobaciones nuevas: `routePlanDistanceLabel === '0,0 km'`, pluralización de `1 máquina` / `2 máquinas` / `0 objetivos` y ausencia del «(s)» manual y de `toFixed(1)` en las distancias de la vista.
- `node tests/unit/MobileShellLayoutGuardTest.mjs` → **16/16**, incluida 1.14 «Field views keep one logout action and one compact identity line».
- `node tests/Support/BatchRecallLayoutBrowserRunner.mjs` → **37/37**, incluida 4.4: el código de máquina del A4 calcula `white-space: nowrap`.

**Estado:** Cerrado (2026-12-10).

**Archivos relacionados.**

- `public/assets/js/components/RestockerRouteView.js`
- `public/assets/js/components/BatchRecallReportModal.js`
- `public/assets/js/app.js`
- `tests/frontend/restocker_route_view.test.mjs`
- `tests/unit/MobileShellLayoutGuardTest.mjs`
- `tests/Support/BatchRecallLayoutBrowserRunner.mjs`

---

## 4. Comprobaciones que no son hallazgo

| Comprobación | Resultado |
|---|---|
| La corrección del recuento del Técnico | El modal muestra «1 campaña pendiente (la resolverá el servidor)» |
| Aviso QA-2 | «las notas se imprimirán» correcto |
| Sin errores de consola de M41 | Solo falla el webhook externo del asistente |
| Sin errores PHP/500 | El log del servidor no registra errores |
| Sin desbordamiento horizontal de página en las vistas revisadas | No apareció scroll horizontal del documento |
| Cierre con `Escape` | Cierra el modal abierto |
| Limpieza de datos | 276 filas purgadas; 0 campañas, 0 avisos, máquinas `OK`, slots 5/9/4, furgoneta 24 uds. |

---

## 5. No verificado

- Carga inicial a 390 px en navegador real; el valor inicial queda cubierto por `MobileShellLayoutGuardTest` y la sonda midió el cruce 1280 → 390 px.
- Ejecución completa de una retirada desde el modal con foto real; el aviso de prueba no tenía foto y el rol Técnico no puede subirla.
- Envío del formulario de notas; solo se revisó su presentación.
- Lector de pantalla, contraste sistemático y navegación solo con teclado.
- Módulos ajenos a M41; la revisión se centró en el módulo y en el shell de los tres perfiles.
- Tableta y anchos intermedios distintos de 1280 y 390 px.

---

## 6. Orden de corrección propuesto

1. **H-41-UI-01.** Recuperar campaña y lote en el modal de furgoneta. Es el dato que identifica la retirada.
2. **H-41-UI-02.** Corregir el layout del textarea y el contador de notas.
3. **H-41-UI-03.** Deshabilitar «Cerrar campaña» mientras haya pendientes.
4. **H-41-UI-04.** Decidir y hacer explícita la acción de furgoneta para Coordinación.
5. **H-41-UI-05.** Subir el banner de retiradas al inicio de la ruta del Reponedor.
6. **H-41-UI-06.** Compactar el shell móvil y eliminar la identidad/«Salir» duplicados.
7. **H-41-UI-07.** Añadir un modo de A4 ajustado al ancho móvil.
8. **H-41-UI-08.** Corregir el truncado del filtro de estado.
9. **H-41-UI-09.** Renombrar el KPI para incluir órdenes M33.
10. **H-41-UI-10.** Unificar pluralización, formato de distancia y saltos de código en el A4.

---

## 7. Nota de mantenimiento

Este acta se actualizará cuando cada hallazgo se corrija: el estado pasará de **Abierto** a **Cerrado (fecha)** y se añadirá la evidencia focalizada que lo demuestre, incluida la comprobación manual reproducible o la prueba de regresión. No se declarará cerrado un hallazgo de prioridad alta sin una comprobación que reproduzca el caso original y pase en verde.

**Estado del árbol:** rama `feat/haccp-batch-recall-quarantine`. La revisión visual original no modificó código. Las correcciones posteriores tocan `public/assets/css/styles.css`, `public/assets/js/app.js`, `public/assets/js/components/AppNavbar.js`, `public/assets/js/components/BatchRecallExecutionModal.js`, `public/assets/js/components/CoordinatorBatchRecallSubTab.js`, `public/assets/js/components/RestockerRouteView.js`, `public/assets/js/views/TechnicianRouteView.js`, `tests/Support/BatchRecallLayoutBrowserRunner.mjs`, `tests/Support/batch_recall_layout_browser.html`, `tests/frontend/batch_recall_modals.test.mjs`, `tests/frontend/coordinator_batch_recall_tab.test.mjs`, `tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs` y `tests/unit/MobileShellLayoutGuardTest.mjs`. Los datos demo se restauraron al terminar la revisión.
