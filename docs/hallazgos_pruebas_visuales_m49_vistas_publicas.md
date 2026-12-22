# Hallazgos · Pruebas visuales y de interfaz del Módulo 49 (Vistas Públicas)

- **Módulo:** 49 · Rediseño «Estudio Cálido» de las vistas públicas (`QrReportView`, `QrRefundRequestBlock`, `QrSanitaryQuarantineModal`, `QrSeasonalPauseNotice`, `QrInactiveMachineNotice` y `PublicRefundTrackingView`)
- **Especificación:** [`spec.md`](../specs/49-ui-redesign-estudio-calido-public-views/spec.md) (v1.2)
- **Trazabilidad:** [`traceability-matrix.md`](../specs/49-ui-redesign-estudio-calido-public-views/traceability-matrix.md)
- **Sistema de diseño:** [`design.md`](design.md)
- **Fecha de la corrida:** 2026-12-22
- **Rama:** `re-design-public-views`
- **HEAD de la corrida:** `781e0ded` · `fix(m49): show "Asistencia QR" badge in QrReportView`
- **Entorno:** app local `http://127.0.0.1:8000` contra PostgreSQL local con semillas; arnés de la suite M49 (`tests/frontend/public_views_estudio_calido_layout_harness.html`) servido en `http://127.0.0.1:8123` temporal.
- **Alcance:** recorrido manual con Chromium 1228 headless (CDP) y eventos reales de ratón y teclado a `360 × 800` y `1280 × 720 px`; 21 escenarios base del arnés (8 estados QR, 8 estados de seguimiento y 4 en escritorio) y 13 capturas de interacción y app real.
- **Naturaleza:** acta de verificación visual y de UI sobre la aplicación ensamblada. **No sustituye** las suites automatizadas del M49 ni la matriz de trazabilidad (la suite Chromium del M49 cerró en 493/493 aserciones; en esta corrida no se reejecutó).
- **Árbol:** la corrida inicial no modificó código ni datos. En la app real no se envió el formulario (solo `GET` y acciones locales); el envío con devolución se probó en el arnés con API simulada. Después de la acta se aplicaron las correcciones de los 13 hallazgos (misma fecha; §4).
- **Estado:** los 13 hallazgos quedan **Corregidos (2026-12-22)**; ver §4.

> Se registran **13 hallazgos**: 1 de prioridad media, 3 media-baja, 6 baja y 3 muy baja. Ninguno bloquea la aplicación ni pierde datos. El más relevante es funcional: el botón de llamada `tel:` del estado `NOT_FOUND` no puede mostrarse en el flujo real porque el 404 público no aporta teléfono de sede. El resto son defectos visuales, de copy o de consistencia observados en capturas a 360 px.

---

## 1. Resumen ejecutivo

| Orden | ID | Prioridad | Hallazgo | Estado |
|---:|---|---|---|---|
| 1 | **H-49-UI-01** | **Media** | `NOT_FOUND` nunca muestra el botón de llamada `tel:` en el flujo real | **Corregido (2026-12-22)** |
| 2 | **H-49-UI-02** | **Media-baja** | Etiqueta y valor pegados en las filas de detalle («Estado:», «Máquina:», «Ubicación:») | **Corregido (2026-12-22)** |
| 3 | **H-49-UI-03** | **Media-baja** | Máquina inactiva: el código y el modelo se muestran pegados (`[VEND-0106]Fas Fast 1050`) | **Corregido (2026-12-22)** |
| 4 | **H-49-UI-04** | **Media-baja** | El desplegable «Añadir datos de contacto (opcional)» no tiene indicador visual | **Corregido (2026-12-22)** |
| 5 | **H-49-UI-05** | **Baja** | Input de foto nativo truncado en móvil («Seleccionar archivo \| Nin...nado») | **Corregido (2026-12-22)** |
| 6 | **H-49-UI-06** | **Baja** | Textarea de descripción: placeholder cortado y barra de scroll interna a 360 px | **Corregido (2026-12-22)** |
| 7 | **H-49-UI-07** | **Baja** | Placeholder «Para informarte de la resolución» cortado a «…resolució» a 360 px | **Corregido (2026-12-22)** |
| 8 | **H-49-UI-08** | **Baja** | Importe del resguardo en formato inglés («2.50 €») frente a «2,50 €» en el seguimiento | **Corregido (2026-12-22)** |
| 9 | **H-49-UI-09** | **Baja** | Copy duplicado y espaciado escaso en los estados de error QR (`LOAD_ERROR`, `NOT_FOUND`) | **Corregido (2026-12-22)** |
| 10 | **H-49-UI-10** | **Baja** | Error definitivo de seguimiento sin salida útil (solo «Volver a intentar») | **Corregido (2026-12-22)** |
| 11 | **H-49-UI-11** | **Muy baja** | Cortes de línea en códigos, fechas y marcas con guion a 360 px | **Corregido (2026-12-22)** |
| 12 | **H-49-UI-12** | **Muy baja** | Layout del resumen de seguimiento variable según el estado; «Producto:» sin icono | **Corregido (2026-12-22)** |
| 13 | **H-49-UI-13** | **Muy baja** | Title Case inconsistente y chip «Bloqueada en selección» fuera de contexto | **Corregido (2026-12-22)** |

**Lectura de prioridades:** Media = requisito o llamada a la acción relevante afectados sin bloqueo; Media-baja = defecto visual claro en un estado principal; Baja = pulido, copy o formato; Muy baja = estética o consistencia menor.

---

## 2. Metodología

1. Se comprobó que la app real respondía en `http://127.0.0.1:8000/` y que la API devolvía datos semilla (`GET /api/qr/scan/VEND-0101?site=SEDE-BCN-01` → `CAN_REPORT`, máquina perecedera).
2. Se levantó el arnés de layout de la suite M49 en `http://127.0.0.1:8123` (servidor temporal, `/sw.js` deshabilitado para el arnés) sirviendo `public/` y `tests/frontend/public_views_estudio_calido_layout_harness.html`.
3. Se lanzó Chromium 1228 headless por CDP con un perfil nuevo y se recorrieron 21 escenarios con captura de página completa: 8 estados QR (`CAN_REPORT`, `SANITARY_QUARANTINE`, `SEASONAL_PAUSE`, `INACTIVE`, `ACTIVE_INCIDENT`, `UNDER_WARRANTY`, `LOAD_ERROR`, `NOT_FOUND`), 8 estados de seguimiento (`token-pin`, `token-rectify`, `token-rejected`, `token-pending`, `token-paid`, `token-pending-payment`, `token-inhand`, `token-approval`), un error de seguimiento (`token-error`) y 4 escenarios a `1280 × 720` (`CAN_REPORT`, cuarentena, `token-pin`, `token-rectify`).
4. Se probaron interacciones con eventos reales de ratón y teclado (`Input.dispatchMouseEvent`, `Input.insertText`):
   - Formulario QR en el arnés: selección de categoría, descripción, apertura de contacto, activación de devolución, relleno de datos, IBAN, correo opt-in, envío y confirmación.
   - Seguimiento: rectificación de Bizum con fallo de recarga forzado (Q3) y reintento; copia de PIN.
   - App real: `?qr=VEND-0101&site=SEDE-BCN-01` (formulario, contacto, devolución, sin envío), `?qr=VEND-0103&site=SEDE-BCN-01` (`NOT_FOUND` real), `?track=enlace-inexistente-000` (formato inválido real) y `?track=<64 hex>` (404 real `REFUND_NOT_FOUND`).
   - Service Worker: registro activo, controlador y cachés en la app real.
5. Se contrastaron capturas, DOM, `getBoundingClientRect()`, estilos calculados, consola y red. No hubo errores de consola en ninguno de los escenarios ni desbordamiento horizontal.
6. **Nota de entorno:** el perfil del navegador compartido tenía registrado un Service Worker antiguo (`vendguard-app-shell-v2`) en el origen del arnés que servía una versión anterior de la app. Se desregistró y se limpiaron sus cachés antes de la revisión. No es un fallo de la rama.
7. Los archivos temporales (servidor del arnés, scripts de captura y capturas) se borraron al terminar. No se modificó código ni datos.

---

## 3. Hallazgos detallados

### H-49-UI-01 · Media · Corregido (2026-12-22) · `NOT_FOUND` nunca muestra el botón de llamada `tel:` en el flujo real

**Qué ocurre.** Al escanear una máquina inexistente o retirada (`/?qr=VEND-0103&site=SEDE-BCN-01`) la vista muestra «Máquina No Identificada», el mensaje de cortesía y **un único botón**: «Ir a la portada de VendGuard». No aparece el bloque de soporte con el enlace `tel:` que la especificación contempla («`tel:` si hay teléfono de sede», EARS-03.4).

**Evidencia.**

- Respuesta real del API: `GET /api/qr/scan/VEND-0103?site=SEDE-BCN-01` → `HTTP 404`, `{"success":false,"error":{"code":"MACHINE_NOT_FOUND_OR_INACTIVE","message":"Máquina no identificada o temporalmente fuera de servicio. Si necesitas asistencia, contacta con el servicio técnico."}}`. No incluye `data.location` ni `contact_phone`.
- `QrReportView.js` L706–707 renderiza `.qr-support-box` y el enlace `tel:` bajo `v-if="location?.contact_phone"`. En el `catch` de `resolveMachine()` (L262–271) se asignan `statusMode` y `loadError`, pero `location` permanece `null`; no se consulta la sede del parámetro `?site=`.
- El arnés (`VEND-NOTFOUND`) devuelve solo `error`, sin sede; el runner de la suite exige mensaje y salida secundaria, pero no el `tel:`. Por eso la suite no detecta el vacío.

**Causa.** El endpoint público 404 no devuelve datos de la sede y la vista no obtiene el teléfono por otra vía. El código del botón `tel:` de `NOT_FOUND` es inalcanzable con la API actual.

**Impacto.** El criterio EARS-03.4 queda parcialmente insatisfecho en producción. El mensaje pide «contacta con el servicio técnico» sin ofrecer el número de la sede, justo en el estado en que el ciudadano no puede registrar el aviso.

**Reproducción.** Abrir `http://127.0.0.1:8000/?qr=VEND-0103&site=SEDE-BCN-01` a `360 × 800` y observar el único botón disponible.

---

### H-49-UI-02 · Media-baja · Corregido (2026-12-22) · Etiqueta y valor pegados en las filas de detalle

**Qué ocurre.** En la tarjeta de avería activa se lee «Estado:Técnico interviniendo en la máquina», sin espacio entre la etiqueta y el valor, y el valor no se alinea a la derecha como «Ticket:» y «Reportado:». En la confirmación tras enviar se lee «Máquina:VEND-0101» y «Ubicación:Hospital del Mar - Edificio Central - Planta Baja - Urgencias» (el valor ocupa tres líneas y empieza pegado a la etiqueta).

**Evidencia.**

- Captura de `?qr=VEND-ACTIVE&site=SEDE-BCN-01` a `360 × 800`: fila «Estado:Técnico interviniendo en la máquina».
- Captura de la confirmación tras enviar en el arnés: filas «Máquina:VEND-0101» y «Ubicación:Hospital del Mar…».
- `design-tokens.css`, bloque `.qr-detail-item` (≈L2044): `display: flex; justify-content: space-between; font-size: …;` sin `gap` ni `text-align: right` en el valor. El bloque de confirmación equivalente (`.qr-summary-row`) tampoco separa etiqueta y valor cuando el texto es largo.

**Causa.** Falta una separación mínima entre etiqueta y valor (`gap`). Con valores cortos `space-between` los separa; con valores largos el valor envuelve y toca la etiqueta.

**Impacto.** Degrada la lectura en dos estados visibles (avería activa y confirmación). No afecta a botones ni a datos.

**Reproducción.** Ver `?qr=VEND-ACTIVE` en el arnés a 360 px, o enviar el formulario con cualquier categoría y revisar la caja de datos de la confirmación.

---

### H-49-UI-03 · Media-baja · Corregido (2026-12-22) · Máquina inactiva: el código y el modelo se muestran pegados

**Qué ocurre.** En la ficha de máquina inactiva se lee «[VEND-0106]Fas Fast 1050», sin espacio entre el código y el modelo; el modelo se parte en dos líneas («Fas Fast» / «1050»). En las demás fichas (cuarentena, pausa, `CAN_REPORT`) el código y el modelo sí están separados.

**Evidencia.**

- Captura de `?qr=VEND-INACTIVE&site=SEDE-BCN-01` a `360 × 800`.
- Medición DOM en el arnés a 360 px: `codeRight = 152.72`, `modelLeft = 152.72`, `gap = 0 px`; el `textContent` del `span` del modelo empieza directamente en «Fas Fast 1050».
- `QrInactiveMachineNotice.js` L86–87: `[{{ machine?.code }}]` en un `span` y ` {{ machine?.model }}` en el siguiente, dentro del mismo `div`. El espacio inicial del segundo `span` se pierde al renderizar (Vue condensa el whitespace entre nodos).

**Causa.** El espacio separador está al inicio del texto del segundo `span` y se elimina en la compilación de la plantilla; no hay `gap`, margen ni espacio duro que lo sustituya.

**Impacto.** Defecto visual en el estado `INACTIVE`, visible en el primer vistazo de la ficha.

**Reproducción.** Abrir el arnés con `?qr=VEND-INACTIVE&site=SEDE-BCN-01` a 360 px.

---

### H-49-UI-04 · Media-baja · Corregido (2026-12-22) · El desplegable «Añadir datos de contacto (opcional)» no tiene indicador visual

**Qué ocurre.** La caja «Añadir datos de contacto (opcional)» no muestra flecha, chevron ni icono que indique que se puede desplegar. Cerrada y abierta tienen el mismo aspecto de cabecera; solo cambia el contenido que aparece debajo. Un ciudadano puede leerla como un título o un botón sin saber que contiene campos.

**Evidencia.**

- Capturas `CAN_REPORT` a 360 px (cerrada) y con el desplegable abierto: la cabecera es idéntica y no hay icono.
- `QrReportView.js` L955–958: el `<summary>` solo contiene el texto, sin `VgIcon`.
- `design-tokens.css` L1692: `.vg-public-details summary { min-height: 44px; display: flex; align-items: center; … }`. En Chromium, `display: flex` en un `<summary>` suprime el marcador nativo (triángulo); no hay `::after` ni icono sustituto.
- Evaluación DOM: el `summary` no expone marcador visible (`list-style: disclosure-closed` sobre un elemento flex, sin contenido).

**Causa.** Se cambió el `display` del `summary` para centrarlo verticalmente y se perdió el triángulo nativo sin añadir un icono.

**Impacto.** Pista visual de despliegue ausente en el formulario QR; el control sigue siendo operativo y táctil.

**Reproducción.** Abrir `/?qr=VEND-0101&site=SEDE-BCN-01` a 360 px y comparar la caja antes y después de pulsarla.

---

### H-49-UI-05 · Baja · Corregido (2026-12-22) · Input de foto nativo truncado en móvil

**Qué ocurre.** En el formulario QR a 360 px, el control de archivo nativo se ve como «Seleccionar archivo | Nin...nado»: el texto «Ningún archivo seleccionado» queda cortado a mitad de palabra. Es el único control del formulario con apariencia nativa del navegador y el botón mide 264 px de ancho. A 1280 px el texto cabe completo.

**Evidencia.**

- Capturas `qr-can-report-360`, contacto abierto y app real a 360 px: «Seleccionar archivo | Nin...nado».
- Captura de escritorio (1280 px): «Seleccionar archivo | Ningún archivo seleccionado».
- `QrReportView.js`, bloque de foto (`#photo-input`, `type="file"`, `accept="image/jpeg,image/png,image/webp"`): el input no se estiliza ni se oculta tras un botón propio.

**Causa.** Control `input[type=file]` nativo dentro de un contenedor de 264 px; el texto del navegador no cabe y Chrome lo trunca con puntos suspensivos.

**Impacto.** Pulido visual en un formulario principal; adjuntar foto funciona y el control tiene 44 px de alto.

**Reproducción.** Abrir `/?qr=VEND-0101&site=SEDE-BCN-01` a 360 px y observar el bloque «Adjuntar foto del fallo».

---

### H-49-UI-06 · Baja · Corregido (2026-12-22) · Textarea de descripción: placeholder cortado y barra de scroll interna a 360 px

**Qué ocurre.** En el campo «Descripción de lo ocurrido» a 360 px, el placeholder («Explica brevemente qué ha fallado (ej: no cae el producto, no devuelve cambio, pantalla congelada)...») no cabe en la altura visible: la última línea aparece recortada y asoma la barra de scroll vertical interna del textarea. A 1280 px cabe en dos líneas y se ve completo.

**Evidencia.**

- Captura `qr-can-report-360` y capturas de la app real a 360 px: placeholder en tres líneas con texto cortado debajo y barra de scroll interna.
- Captura de escritorio (1280 px): placeholder completo en dos líneas.
- `QrReportView.js` L931 (placeholder) y `#description-input`: altura por filas, `overflow-y: auto` por defecto del navegador.

**Causa.** Placeholder demasiado largo para el ancho móvil y la altura del textarea, que deja ver el excedente con scroll.

**Impacto.** Pulido visual; el campo funciona y el contador «Mínimo 5 caracteres» informa correctamente.

**Reproducción.** Abrir cualquier formulario QR a 360 px y mirar el campo de descripción vacío.

---

### H-49-UI-07 · Baja · Corregido (2026-12-22) · Placeholder «Para informarte de la resolución» cortado a «…resolució»

**Qué ocurre.** En el campo «Tu nombre (opcional)» del bloque de contacto, el placeholder «Para informarte de la resolución» se muestra cortado como «Para informarte de la resolució» a 360 px (falta la «n» final). A 1280 px cabe completo.

**Evidencia.**

- Capturas de contacto abierto en el arnés y en la app real a 360 px.
- `QrReportView.js` L967: `placeholder="Para informarte de la resolución"`.

**Causa.** El texto no cabe en el ancho interior del input a 360 px.

**Impacto.** Pulido de copy en un formulario; el campo y su etiqueta son visibles y funcionales.

**Reproducción.** Abrir `/?qr=VEND-0101&site=SEDE-BCN-01` a 360 px y desplegar «Añadir datos de contacto (opcional)».

---

### H-49-UI-08 · Baja · Corregido (2026-12-22) · Importe del resguardo en formato inglés («2.50 €»)

**Qué ocurre.** En el resguardo de la confirmación QR el importe se muestra como «Importe solicitado: 2.50 €», con punto decimal. En el seguimiento de devolución el mismo importe se muestra como «2,50 €» (`es-ES`), y en el campo de importe se escribe «2,5». En el resguardo con Bizum/transferencia no hay PIN (correcto); el enlace «Seguir mi devolución» lleva a `/?track=token-pin`.

**Evidencia.**

- Captura `int-04-confirm-360`: «Importe solicitado: 2.50 €».
- Capturas de seguimiento (`track-pin-360`, `int-09-pin-copied-360`): «2,50 €»; campo `#refund-claimed-amount` con «2,5».
- `QrReportView.js` L606: `{{ Number(submittedTicket.refund.claimed_amount).toFixed(2) }} €`.
- El seguimiento usa `Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' })`.

**Causa.** Formateo manual con `toFixed(2)` en lugar del formateador localizado.

**Impacto.** Inconsistencia de localización es-ES entre dos pantallas consecutivas del mismo flujo.

**Reproducción.** En el arnés, marcar devolución, completar los datos con método «Transferencia bancaria», enviar y ver el resguardo a 360 px.

---

### H-49-UI-09 · Baja · Corregido (2026-12-22) · Copy duplicado y espaciado escaso en los estados de error QR

**Qué ocurre.** En `LOAD_ERROR` el título es «No pudimos conectar con el servicio» y el cuerpo repite «No pudimos conectar con el servicio. Revisa tu conexión e inténtalo de nuevo.»; además el botón «Reintentar» queda pegado al párrafo, sin margen visible. En `NOT_FOUND` el título «Máquina No Identificada» repite el inicio del cuerpo («Máquina no identificada o temporalmente fuera de servicio…»).

**Evidencia.**

- Capturas `qr-error-360` y `qr-notfound-360` del arnés y captura real de `?qr=VEND-0103`.
- En `qr-error-360` el botón «Reintentar» arranca directamente bajo la última línea del párrafo; en `qr-notfound-360` hay más separación y el botón es distinto («Ir a la portada de VendGuard»).

**Causa.** El título fijo de la tarjeta y el mensaje recibido del API comienzan con la misma frase; la tarjeta de `LOAD_ERROR` no tiene margen superior en el CTA.

**Impacto.** Pulido de copy y espaciado; no afecta a la función de reintento.

**Reproducción.** Arnés `?qr=VEND-ERROR&site=SEDE-BCN-01` y `?qr=VEND-NOTFOUND&site=SEDE-BCN-01` a 360 px.

---

### H-49-UI-10 · Baja · Corregido (2026-12-22) · Error definitivo de seguimiento sin salida útil

**Qué ocurre.** Cuando el enlace de seguimiento no es válido o no existe, la pantalla muestra el error y **un único botón**: «Volver a intentar». Reintentar no puede resolver un enlace mal formado o inexistente. No hay enlace a la portada ni a ayuda.

**Evidencia.**

- App real `/?track=enlace-inexistente-000`: «El enlace de seguimiento no tiene un formato válido.» con botón «Volver a intentar».
- App real `/?track=<64 hex inexistente>`: el API responde `HTTP 404` `REFUND_NOT_FOUND` («El expediente de reintegro especificado no existe o fue archivado.») y la vista muestra «No se ha podido cargar el seguimiento» + «Volver a intentar».
- `PublicRefundTrackingView.js`, tarjeta de error (≈L327–333): el único CTA es `@click="loadTracking"`.
- El mismo patrón aparece en `token-error` del arnés («No hemos encontrado ninguna solicitud con este enlace.»).

**Causa.** La tarjeta de error del seguimiento no distingue entre fallo transitorio (reintentable) y enlace inválido/inexistente (definitivo).

**Impacto.** El ciudadano queda en un callejón sin salida cuando llega con un enlace roto; no pierde datos porque no hay expediente que mostrar.

**Reproducción.** Abrir `http://127.0.0.1:8000/?track=enlace-inexistente-000` o un token de 64 hex que no exista.

---

### H-49-UI-11 · Muy baja · Corregido (2026-12-22) · Cortes de línea en códigos, fechas y marcas con guion a 360 px

**Qué ocurre.** A 360 px se parten por el guion:

- En cuarentena: `#INC-2026-0091` se divide en `#INC-` / `2026-0091`; el título regulatorio parte «HIGIÉNICO-» / «SANITARIO».
- En garantía: la fecha `2026-12-20 10:00:00` se divide en `2026-` / `12-20` / `10:00:00`.
- En pausa y en la ficha de máquina: «Sanden Vendo G-» / «Drink».

**Evidencia.** Capturas `qr-quarantine-360`, `qr-warranty-360`, `qr-pause-360` y `qr-can-report-360`.

**Causa.** El ajuste de línea normal del navegador permite cortar después de un guion; los códigos de ticket y fechas no llevan `white-space: nowrap`.

**Impacto.** Estética y legibilidad menores; el texto íntegro está presente y se copia bien.

**Reproducción.** Ver los estados indicados en el arnés a 360 px.

---

### H-49-UI-12 · Muy baja · Corregido (2026-12-22) · Layout del resumen de seguimiento variable según el estado; «Producto:» sin icono

**Qué ocurre.** En «Entregado en mano» (`REFUNDED_IN_HAND`) el chip de estado queda compacto y el importe «2,50 €» aparece a la derecha del título, en la misma fila. En el resto de estados (`PAID_DIGITAL`, `DEPOSITED_AT_RECEPTION`, `PENDING_INSPECTION`, `PENDING_CONTACT`, `REJECTED`, etc.) el chip se estira a todo el ancho de la tarjeta y el importe queda debajo del título. El comportamiento depende de si el título cabe o no al lado del importe. Además, en los metadatos «Máquina:» y «Centro:» llevan icono (`package`, `map-pin`) y «Producto:» no lleva ninguno.

**Evidencia.**

- Captura `track-inhand-360` frente a `track-paid-360`, `track-pin-360` y `track-pending-360`.
- `PublicRefundTrackingView.js` L342–350: el contenedor superior es `display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start`, con el chip y el título en una columna (`flex-direction: column`) y el importe como hermano. El estiramiento del chip (`align-items: stretch`) depende del ancho de la columna.
- Metadatos en L355–360: «Producto:» es un `<span>` sin `VgIcon`.

**Causa.** El contenedor permite que el importe salte de fila según el largo del título; el chip se estira al ancho disponible de la columna.

**Impacto.** Inconsistencia visual entre estados del mismo componente; no afecta a datos ni botones.

**Reproducción.** Comparar en el arnés `?track=token-inhand` con `?track=token-paid` a 360 px.

---

### H-49-UI-13 · Muy baja · Corregido (2026-12-22) · Title Case inconsistente y chip «Bloqueada en selección» fuera de contexto

**Qué ocurre.** Dos títulos usan Title Case («Máquina No Identificada», «Máquina Fuera de Servicio») mientras el resto usa sentence case («No pudimos conectar con el servicio», «Esta máquina ya tiene un aviso abierto», «No se ha podido cargar el seguimiento», «Corrige tus datos de pago»). Por otro lado, el chip «Bloqueada en selección» aparece en la ficha de máquina no solo en `CAN_REPORT`, sino también en `ACTIVE_INCIDENT` y `UNDER_WARRANTY`, donde la máquina ya tiene un aviso o una reparación reciente y no hay una «selección» en curso.

**Evidencia.**

- Capturas `qr-notfound-360`, `qr-inactive-360`, `qr-active-360` y `qr-warranty-360`.
- El chip `machine-locked-chip` es el exigido por `QA-4` para `CAN_REPORT`; la ficha superior se reutiliza en los demás estados.

**Causa.** Copy heredado del diseño anterior y reutilización de la ficha de máquina sin adaptar el texto del chip al estado.

**Impacto.** Consistencia de copy; no hay impacto funcional.

**Reproducción.** Ver los estados citados en el arnés a 360 px.

---

## 4. Correcciones aplicadas y verificación (2026-12-22)

Los 13 hallazgos se corrigieron en la rama `re-design-public-views`, con pruebas de regresión en las suites unitarias, en la suite de integración y en el runner Chromium del M49.

| ID | Corrección | Pruebas de regresión |
|---|---|---|
| **H-49-UI-01** | El 404 de `GET /api/qr/scan/{code}?site=…` añade `error.details.location.contact_phone` (y `site_code`) cuando la sede existe y tiene teléfono (`QrScanService::contactPhoneForSite`, `QrScanController::scan`). `QrReportView.resolveMachine` lee `error.details.location.contact_phone` y muestra el bloque `tel:`. | `QrInactiveMachineScanTest` 1.4–1.6 (sede con teléfono; `?site=` desconocida sin `details`); `QrReportViewTest.mjs` 7.19b/7.19c; arnés `VEND-NOTFOUND` con `details`; runner Chromium: `tel:` ≥ 44 px con `href="tel:600111222"` en los 4 viewports; app real `/?qr=VEND-0103&site=SEDE-BCN-01` a 360 y 1280. |
| **H-49-UI-02** | `design-tokens.css`: `gap: 12px` y `align-items: baseline` en `.qr-detail-item` y `.qr-summary-row`; valor con `text-align: right` y `overflow-wrap: anywhere`; etiqueta con `flex-shrink: 0`. | Runner Chromium: separación medida ≥ 8 px (12 px) en las filas de `ACTIVE_INCIDENT`; captura de confirmación con «Máquina:» y «Ubicación:» separadas. |
| **H-49-UI-03** | `QrInactiveMachineNotice`: el chip usa filas propias (código + insignia «Inactiva»; modelo debajo con `white-space: nowrap` y elipsis) y la tarjeta `width: 100%; min-width: 0` para no desbordar a 360 px. | `QrInactiveMachineNoticeTest.mjs` 2.2b; runner Chromium: código y modelo en una línea, «Fas Fast 1050» completo y sin desbordamiento. |
| **H-49-UI-04** | `.vg-public-details summary` recupera un chevron propio con `::after` (borde en ángulo que rota 180° con `[open]`; `transition: none` con `prefers-reduced-motion`). | Runner Chromium: `::after` presente, mayor de 0 px, `transform` distinto cerrado/abierto y `summary` ≥ 44 px. |
| **H-49-UI-05** | El input de archivo queda oculto (`hidden`, `class="sr-only"`) y se sustituye por el botón `photo-picker-btn` con `VgIcon camera` y «Seleccionar foto» (nombre del archivo con elipsis), ≥ 44 px. | Runner Chromium: botón ≥ 44 px, sin desbordamiento interno, input oculto; `QrReportViewTest.mjs` 7.19e. |
| **H-49-UI-06** | Nuevo placeholder de descripción: «Describe el fallo (ej.: no cae el producto, no da cambio).». | Runner Chromium (`measurePlaceholderFits`): cabe en el textarea a 360 px (2 líneas, 38,4 px de 63 px disponibles). |
| **H-49-UI-07** | Placeholder de «Tu nombre»: «Ej.: Ana García». | Runner Chromium (`measurePlaceholderFits`): cabe en el input a 360 px; `QrReportViewTest.mjs` 7.19e. |
| **H-49-UI-08** | Computed `formattedRefundAmount` con `Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' })`. | `QrReportViewTest.mjs` 7.19d; runner Chromium: el resguardo contiene «2,50 €». |
| **H-49-UI-09** | Computed `loadErrorDetail` y `notFoundDetail` que eliminan del cuerpo la frase del título; `.qr-error-desc` con margen inferior de 16 px. | `QrReportViewTest.mjs` 7.19d; runner Chromium: una sola aparición del título en `LOAD_ERROR`, párrafo separado del CTA ≥ 12 px; `NOT_FOUND` empieza por «Temporalmente fuera de servicio.». |
| **H-49-UI-10** | `PublicRefundTrackingView`: `errorIsFinal` (4xx distintas de 408/429 y token vacío). Error definitivo: «Ir a la portada de VendGuard» como CTA primario y sin reintento. Error transitorio (red/5xx): «Volver a intentar» primario y salida secundaria. | Arnés: `token-error` (404) y nuevo `token-error-transient` (503); `PublicRefundTrackingViewTest.mjs` M49.20b; runner Chromium: ambos casos ≥ 44 px. |
| **H-49-UI-11** | `nowrap` en el ticket de cuarentena, la fecha de reparación/garantía y el modelo de cuarentena, pausa e inactiva (línea propia con elipsis); el título de cuarentena usa guiones no separables U+2011 (`displayAlertTitle`). | `QrPreventiveScanTest.mjs` 1.4b; runner Chromium: ticket y modelo en una línea, modelo «Sanden Vendo G-Drink» completo y título con `HIGIÉNICO‑SANITARIO` sin guion partible. |
| **H-49-UI-12** | Resumen de seguimiento en columna (`align-items: flex-start`): chip compacto, título e importe apilados en todos los estados. «Producto:» con `VgIcon shopping-bag`. | `PublicRefundTrackingViewTest.mjs` M49.20c; runner Chromium: insignia más estrecha que la tarjeta, importe bajo el título e icono en «Producto:» (`token-pin`). |
| **H-49-UI-13** | Títulos en sentence case («Máquina no identificada», «Máquina fuera de servicio»). Chip de ficha por estado: «Bloqueada en selección» (`CAN_REPORT`), «Aviso abierto» (`ACTIVE_INCIDENT`) y «En garantía» (`UNDER_WARRANTY`). | `ConstitutionalAuditTest.php` 10.5 y `QrInactiveMachineNoticeTest.mjs` 2.2 actualizados; runner Chromium: asserts de los tres textos en sus estados y actualización de los existentes. |

**Verificación ejecutada tras las correcciones**

- `php tests/integration/PublicViewsEstudioCalidoLayoutBrowserTest.php` → **537/537 aserciones superadas** (0 fallos; 4 viewports: 360×800, 768×1024, 1280×720 y 1440×900).
- `php tests/integration/QrInactiveMachineScanTest.php` → 30/30 aserciones; `QrEndpointsIntegrationTest.php` y `QrReportViewTest.php` en verde.
- `php tests/unit/ConstitutionalAuditTest.php` → exit 0.
- Suites unitarias JS en verde: `QrReportViewTest.mjs` (79), `QrInactiveMachineNoticeTest.mjs` (31), `PublicRefundTrackingViewTest.mjs` (40), `QrPreventiveScanTest.mjs`, `MachineCardSanitaryQuarantineTest.mjs`, `QrRefundRequestBlockTest.mjs`, `FrontendTemplateCompileTest.mjs`, `VgIconTest.mjs`, `DesignTokenDebtRatchetTest.mjs`, `LegacyButtonPaletteRetirementTest.mjs`, `WcagContrastTest.mjs`, `PublicViewsZeroEmojiGuardTest.mjs`.
- Revisión visual con Chromium CDP (perfil nuevo, 16 capturas): app real `/?qr=VEND-0103&site=SEDE-BCN-01` a 360×800 y 1280×720 con botón `tel:600111222` ≥ 44 px; arnés a 360×800 (y 1280×720 en inactiva y confirmación): 0 desbordamientos, 0 errores de consola; estados verificados: `ACTIVE_INCIDENT`, `INACTIVE`, `CAN_REPORT` con contacto abierto, confirmación con devolución, `SANITARY_QUARANTINE`, `SEASONAL_PAUSE`, `LOAD_ERROR`, `NOT_FOUND`, `token-error`, `token-error-transient`, `token-pin` y `token-inhand`.

---

## 5. Comprobado sin hallazgos

- **Flujo de reporte con devolución (arnés, 360 px, ratón y teclado reales):** selección de categoría (`PAYMENT_SYSTEM`), descripción, apertura de contacto, activación del bloque de devolución con `role="radiogroup"` y tres métodos, importe, IBAN validado (`aria-invalid="false"`), correo opt-in y envío. El payload enviado toma `reporter_name` y `reporter_phone` de los campos visibles del bloque de devolución (`Q1`/`QA-14`) y envía `compensation_method: "TRANSFERENCIA_BANCARIA"`; la confirmación muestra el ticket `#INC-2026-0101` y el enlace `/?track=token-pin`. Sin errores de consola.
- **Rectificación de datos (seguimiento, 360 px):** tras escribir un móvil válido y enviar con fallo de recarga forzado, se conserva el resumen previo, se oculta el formulario, no aparece skeleton destructivo y se muestra «No hemos podido actualizar el seguimiento. Conservamos los datos que ya ves.» con «Reintentar actualización». Al reintentar se recarga «Verificado, pendiente de pago» con chip «En seguimiento». El timeline marca «En curso» en el paso 3.
- **Copiar PIN:** el botón «Copiar PIN» muestra el aviso «Copiado» (`role="status"`) y cambia su icono a check.
- **App real:** `/?qr=VEND-0101&site=SEDE-BCN-01` monta la cáscara con insignia «Asistencia QR», selecciona categoría, escribe descripción, abre contacto y despliega devolución sin errores. El Service Worker `vendguard-app-shell-v49` queda activo y cacheado (`controller = http://127.0.0.1:8000/sw.js`).
- **Métricas técnicas de la corrida:** 0 errores de consola en los 21 escenarios base y en las interacciones; 0 desbordes horizontales; 0 objetivos interactivos por debajo de 44 px en los controles medidos; `:focus-within` con outline visible en radios y métodos de devolución.
- **Suite automatizada:** la suite Chromium del M49 (`PublicViewsEstudioCalidoLayoutBrowserTest.php`) cerró en 493/493 aserciones en la corrida de auditoría previa; no se reejecutó en esta corrida visual.

---

## 6. Referencias

- [`spec.md`](../specs/49-ui-redesign-estudio-calido-public-views/spec.md) · v1.2, EARS-03.4, D1–D5, Q1–Q6, QA-4, QA-13, QA-14, QA-17.
- [`traceability-matrix.md`](../specs/49-ui-redesign-estudio-calido-public-views/traceability-matrix.md).
- [`design.md`](design.md) · sistema «Estudio Cálido».
- [`hallazgos_pruebas_visuales_m45.md`](hallazgos_pruebas_visuales_m45.md) · formato de acta de referencia.
