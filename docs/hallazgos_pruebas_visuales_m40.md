# Hallazgos · Pruebas visuales y de UI del Módulo 40

- **Módulo:** 40 · Mantenimiento Preventivo por Desgaste Real y Ciclos Manuales de Venta
- **Especificación:** [`spec.md`](../specs/40-usage-based-preventive-maintenance/spec.md)
- **Sistema de diseño:** [`design.md`](design.md)
- **Fecha de la corrida:** 2026-12-02
- **Rama:** `feat/usage-based-preventive-maintenance`
- **HEAD de la corrida:** `007e7fc0` · `test(m40): make usage wear repository suite standalone`
- **Entorno:** app local `http://127.0.0.1:8000` contra PostgreSQL local `127.0.0.1:55770`, base `vendguard_battery`.
- **Alcance:** recorrido manual en Chromium como Coordinación y Técnico: consola «🔧 Desgaste y Ciclos», ficha de máquina, lectura manual, reseteo auditado, alta de regla, filtros, búsqueda, estados vacíos y vistas a `1280 × 800 px` y `390 × 844 px`.
- **Naturaleza:** acta de verificación visual y de UI sobre la aplicación ensamblada. **No sustituye** las suites automatizadas del M40 ni la matriz de trazabilidad.
- **Árbol:** la corrida no modificó código, esquema ni datos. Este documento es el único artefacto nuevo; no se ha hecho commit.

> No se detectó ningún fallo **P1** (bloqueo sin workaround ni pérdida de datos). Los tres hallazgos **P2** afectan a la legibilidad de la consola principal, a la limpieza de datos de demostración y a la expectativa de uso del buscador. Los dos **P3** son deuda de presentación y responsive. El **P4** es una integración externa ajena al M40.

---

## 1. Resumen ejecutivo

| Orden | ID | Prioridad | Hallazgo | Requisito / artefacto | Estado |
|---:|---|---|---|---|---|
| 1 | **H-40-UI-01** | **P2 · Media** | Las celdas de las tablas del M40 no tienen padding y los valores de columnas distintas se leen pegados | `RF-07.1`, `RNF-03` | **Cerrado (2026-12-02)** |
| 2 | **H-40-UI-02** | **P2 · Media** | El componente de prueba `E2E_UWM` aparece activo en el catálogo, en el recuento de la máquina y en la ficha | `Q6`, Art. III.1 | **Cerrado (2026-12-02)** |
| 3 | **H-40-UI-03** | **P2 · Media** | El buscador no filtra al escribir: exige `Enter` o perder el foco, sin indicarlo | `RF-07.1` | **Cerrado (2026-12-02)** |
| 4 | **H-40-UI-04** | **P3 · Baja-media** | La tabla de componentes de la ficha queda cortada en escritorio y oculta la columna de acción | `RF-07.1`, `RNF-03` | **Cerrado (2026-12-02)** |
| 5 | **H-40-UI-05** | **P3 · Baja** | En móvil, el andamiaje de demo ocupa la primera pantalla y la consola M40 exige scroll horizontal interno | `RNF-03` | **Cerrado (2026-12-02)** |
| 6 | **H-40-UI-06** | **P4 · Externo** | El chat de n8n falla en cada carga y deja un elemento interactivo roto | Transversal; no es código del M40 | **Cerrado (2026-12-02)** |

**Lectura de prioridades:** P2 deja una superficie principal por debajo de la calidad esperada o introduce datos que no deberían estar en la demostración, con workaround; P3 es deuda de presentación o responsive sin bloqueo funcional; P4 es cosmético o ajeno al módulo.

---

## 2. Metodología

1. Se comprobó `/api/health` → **200** y se inició sesión con Coordinación y con el Técnico.
2. Se recorrió «🛡️ Mantenimiento Preventivo» → «🔧 Desgaste y Ciclos»: KPIs, perímetro, tabla de máquinas, catálogo de reglas, ficha, lectura manual, reseteo y alta de regla.
3. Se probaron la búsqueda `zzzz`, el filtro por zona sin resultados, el estado vacío y la validación de la lectura manual sin contador.
4. Se comprobó el comportamiento del modal de reseteo y del modal de alta de regla; ambos se cerraron sin persistir cambios.
5. Se recorrió la superficie del Técnico: Preventivo, estado vacío, «Mis Métricas» y comportamiento a ancho móvil.
6. Se contrastaron DOM, CSSOM, peticiones de red y consola. No se enviaron lecturas, reseteos ni reglas: la corrida es de solo lectura sobre los datos.
7. Se midieron `clientWidth`, `scrollWidth` y `getComputedStyle()` para separar el scroll interno intencional del desbordamiento real de la página.

---

## 3. Hallazgos detallados

### H-40-UI-01 · P2 · Cerrado (2026-12-02) · Celdas sin padding: los valores de la tabla se leen pegados

**Qué ocurre.** En la tabla principal de «Desgaste y Ciclos», los valores de columnas contiguas aparecen sin separación visual:

```text
Fas Fast 900Barcelona Centro y Litoral4
🟢 Operativa y vigente—
ComponentesEtapa máxima
Orden abiertaAcciones
```

El problema no es de datos: es de presentación. Los encabezados y las celdas se pintan con `padding: 0px`, y la tabla no ocupa el ancho disponible del contenedor.

**Evidencia medida.** A `1280 × 800 px`, con la consola M40 cargada:

```text
viewport:                     1280 px
table.width:                  1120.48 px
wrapper.clientWidth:          1231 px
table.scrollWidth:            1120 px
th/td computed padding:       0px
```

La tabla conserva `min-width: 1000px`, pero no declara `width: 100%`; el espacio sobrante queda a la derecha mientras las columnas se comprimen. La misma clase `vg-table` se usa en la ficha de máquina, donde el efecto se suma al recorte del punto H-40-UI-04.

**Impacto.** El coordinador no puede asignar con seguridad un valor a su columna: el modelo, la zona, el número de componentes y la etapa máxima se leen como un bloque continuo. Es la superficie principal del módulo y la primera impresión de la consola; el defecto es visible sin hacer scroll.

**Causa.** Las tablas se construyen con `class="vg-table"` y estilos inline de `min-width`, pero la hoja cargada no aporta una regla de celda para `th`/`td`. El reset global deja el padding en cero. No hay una regla específica de tabla que compense el `min-width`.

**Reproducción.**

1. Entrar como Coordinación.
2. Abrir «🛡️ Mantenimiento Preventivo» → «🔧 Desgaste y Ciclos».
3. Observar la fila de `VEND-0501` a 1280 px.
4. Inspeccionar cualquier `th` o `td`: `getComputedStyle(cell).padding === '0px'`.

**Corrección propuesta.**

1. Añadir una regla compartida para `.vg-table th, .vg-table td` con padding horizontal y vertical (por ejemplo `10px 10px`), `vertical-align: middle` y `width: 100%` en la tabla.
2. Alinear a la izquierda los textos y a la derecha las métricas; no mezclar `text-align: center` en cabeceras con celdas `start`.
3. Mantener el `min-width` solo dentro del contenedor con `overflow-x: auto`, nunca en la tabla que debe caber en escritorio.
4. Verificar a `1280`, `1440` y `390 px`, y comprobar que el contenido de la ficha también gana separación.

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorUsageWearSubTab.js:873-874` (tabla principal).
- `public/assets/js/components/CoordinatorUsageWearSubTab.js:1019-1020` (tabla de componentes de la ficha).
- Hoja de estilos global / `vg-table` (la regla de celda no está aplicada).

**Corrección aplicada (2026-12-02).** Se añadió la regla compartida `.vg-table` en `public/assets/css/styles.css`: `width: 100%`, `border-collapse: collapse`, padding `10px 10px` en `th`/`td`, alineación izquierda, borde inferior y cabecera con el token `--color-primary-subtle`. Las cuatro tablas del M40 (máquinas, reglas, componentes e historial) comparten ahora el mismo tratamiento sin duplicar estilos en el componente y conservan su `min-width` dentro del scroller. El ajuste horizontal a 10 px se validó además contra las pantallas que comparten la clase: DEX cabe a 1280 px sin scroll interno; carga de producto y planificador mantienen sus tablas dentro del contenedor a 1280 y 390 px.

**Evidencia.** La suite frontend comprueba la regla CSS (aserción 6.6) y el arnés de layout real mide la tabla a 1440 px: ocupa el ancho del contenedor y las celdas tienen padding distinto de cero (aserción 5.5). `UsageWearLayoutBrowserTest` termina con 34/34 aserciones en verde, sin scroll horizontal del documento. En la app local a 1280 px, la tabla mide 1231 px dentro de un wrapper de 1231 px y el padding efectivo es `10px` (declarado `10px 10px`); DEX mide 1231 px y ya no necesita scroll interno a ese ancho. La regresión `SharedTableLayoutBrowserTest` (60/60 aserciones en Chromium real) monta `CoordinatorProductLoadingTab` y protege ese contrato: a 1280 px DEX cabe sin scroll interno y ninguna de las tres superficies ensancha el documento; a 390 px cada tabla desplaza su contenido dentro de su contenedor. Con el padding anterior de 12 px la aserción de DEX vuelve a fallar, de modo que la prueba muerde ante una regresión real.

**Estado:** Cerrado (2026-12-02).

---

### H-40-UI-02 · P2 · Cerrado (2026-12-02) · El componente de prueba `E2E_UWM` se mostraba como componente real

**Qué ocurre.** El catálogo «Catálogo de reglas por modelo» muestra una regla activa:

```text
Fas Fast 900 · E2E_UWM · Componente E2E desgaste
Límite 1000 · Aviso 90 % · Días 365 · Activa
```

La máquina `VEND-0501` muestra **4 componentes**, y la ficha incluye «Componente E2E desgaste» entre los componentes monitorizados. El catálogo termina en «13 de 13 reglas», sumando la regla de prueba a las reglas de modelo reales.

**Evidencia.**

- La fila `E2E_UWM` aparece en la consola y en la ficha de `VEND-0501`.
- La ficha muestra el componente con `0 / 1000` ciclos y último reseteo «Cierre de orden USAGE_WEAR».
- La búsqueda en el repositorio no encuentra `E2E_UWM` ni «Componente E2E desgaste»: no está en seeds ni en código versionado.
- El residuo procede de una ejecución E2E previa sobre la base local; la base de batería es compartida por la app y las suites.

**Impacto.** La demostración muestra un componente ficticio como si fuera parte del parque. Infla el recuento de componentes de la máquina, aparece en la ficha y puede editarse, darse de baja o resetearse desde la UI. También contamina cualquier lectura visual de métricas o auditoría que se haga sobre esta base.

No es un defecto del código de producción ni de los seeds: es higiene de la base local. Aun así, si esta base es la que se enseña o se usa para aceptación, debe limpiarse antes de la demostración.

**Causa.** Una fixture E2E creó una regla y un estado de desgaste que quedaron persistidos. Las suites que comparten `vendguard_battery` no revierten todos sus datos de prueba en el banco de demostración.

**Reproducción.**

1. Entrar como Coordinación.
2. Abrir «Mantenimiento Preventivo» → «Desgaste y Ciclos».
3. Localizar `E2E_UWM` en el catálogo.
4. Abrir la ficha de `VEND-0501` y comprobar que aparece como cuarto componente.

**Corrección propuesta.**

1. Limpiar el residuo con el procedimiento de purga del arnés, verificando antes las referencias de `machine_component_wear_states`, `preventive_order_wear_items`, lecturas y auditoría; no borrar a mano si hay historial asociado.
2. Confirmar que la regla no está referenciada por una orden o lectura que deba conservarse; si lo está, anonimizarla o retirarla del perímetro de la consola, no romper la trazabilidad.
3. Aislar las pruebas E2E en una base o transacción propia, o limpiar sus fixtures al finalizar, para que no vuelvan a aparecer en la base de demostración.

**Archivos relacionados.**

- `database/supabase_seeds.sql` y `src/Infrastructure/Database/SeedRunner.php` (no contienen `E2E_UWM`).
- Base local `vendguard_battery` (residuo).
- Arnés E2E del M40 y sus fixtures.

**Corrección aplicada (2026-12-02).** Se limpió el residuo con la ventana de purga del arnés (`TestDataCleaner::withPurgeWindow`) y borrado dirigido, sin tocar las tablas maestras ni el historial ajeno: 2 ítems de desgaste (172 y 175), la orden 19714 que quedó vacía, el estado 8123 y la regla 21496. La orden 19717 se conservó con sus otros dos ítems (reglas 21489 y 21490); las entradas de auditoría permanecen como rastro inmutable. `VEND-0501` volvió a sus tres componentes sembrados.

**Evidencia.** La comprobación posterior devuelve 0 reglas `E2E%`, 0 estados con la regla 21496 y 3 componentes activos en `VEND-0501`; la consola real a 1280 px muestra la fila de `VEND-0501` con 3 componentes y sin `E2E_UWM`. La regresión de semillas añade una guarda para que el catálogo sembrado no publique reglas `E2E%`; la suite termina con 22/22 aserciones en verde. La lectura `USR-2026-9608` se conservó porque el banco la documenta como lectura real compartida, no como parte de la regla ficticia.

**Estado:** Cerrado (2026-12-02).

---

### H-40-UI-03 · P2 · Cerrado (2026-12-02) · El buscador no filtraba mientras se escribía

**Qué ocurre.** El campo «Buscar» solo aplica el filtro al pulsar `Enter` o al perder el foco. Mientras se escribe, la tabla sigue mostrando el resultado anterior.

**Evidencia.**

- En [`CoordinatorUsageWearSubTab.js:860`](../public/assets/js/components/CoordinatorUsageWearSubTab.js) el input declara `@keyup.enter="loadOverview"` y `@change="loadOverview"`, pero no `@input`.
- Se escribió `zzzz` en el campo: la tabla siguió mostrando `VEND-0501`.
- Solo después de pulsar `Enter` se disparó `GET /api/coordinator/usage-wear/overview?q=zzzz` y apareció «No hay máquinas que coincidan con el perímetro».
- No hay botón «Buscar» ni texto que indique que hay que confirmar.

**Impacto.** El usuario escribe, no ve cambios y concluye que el filtro está roto o que no hay coincidencias. Añade un paso no evidente y rompe la expectativa de una búsqueda reactiva en una consola operativa.

**Causa.** El evento elegido es de confirmación (`keyup.enter`/`change`), no de entrada. No hay debounce ni señal visual de aplicación.

**Reproducción.**

1. Abrir la consola M40.
2. Escribir `zzzz` en «Buscar» sin pulsar `Enter`.
3. Observar que la tabla no cambia.
4. Pulsar `Enter`: la petición se dispara y aparece el estado vacío.

**Corrección propuesta.**

1. Escuchar `@input` con debounce de 250–300 ms y cancelar la petición anterior si llega fuera de orden.
2. Mantener `Enter` como aplicación inmediata y `change` como red de seguridad.
3. Si se prefiere búsqueda explícita, añadir un botón «Buscar» visible y un texto de ayuda; no dejar el comportamiento implícito.
4. Añadir una aserción frontend que compruebe que escribir dispara la petición sin `Enter`.

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorUsageWearSubTab.js:860` y `loadOverview()`.

**Corrección aplicada (2026-12-02).** El input escucha `@input` y programa `loadOverview()` con un debounce de 300 ms; `Enter` y `change` siguen aplicando el filtro de inmediato y cancelan el temporizador pendiente. Cada `loadOverview()` incrementa `requestSequence`, de modo que una respuesta antigua no pisa el resultado de la búsqueda vigente, y el temporizador se cancela al desmontar el componente.

**Evidencia.** La suite frontend simula la escritura de `zzzz`, espera el debounce y comprueba que se envía `q=zzzz` sin `Enter` (aserción 1.9); también verifica el cableado de `@input`/`@keyup.enter`/`@change` (aserción 6.7). Total: 42/42 aserciones en verde. En la app local, escribir `zzzz` dispara `GET /api/coordinator/usage-wear/overview?q=zzzz` y muestra el estado vacío sin pulsar `Enter`.

**Estado:** Cerrado (2026-12-02).

---

### H-40-UI-04 · P3 · Cerrado (2026-12-02) · La ficha corta la tabla de componentes en escritorio

**Qué ocurre.** El modal «Ficha de desgaste de la máquina» mide 720 px, pero la tabla de componentes tiene `min-width: 1040px`. En un viewport de 1280 px, las últimas columnas quedan fuera del modal: «Días», «Último reseteo» y la columna «Acción/Resetear» no son visibles sin desplazar la tabla horizontalmente.

**Evidencia.**

- El modal se renderiza con ancho 720 px.
- La tabla de componentes declara `min-width: 1040px` en [`CoordinatorUsageWearSubTab.js:1020`](../public/assets/js/components/CoordinatorUsageWearSubTab.js).
- La captura muestra la tabla cortada en el borde derecho y la barra horizontal al pie; la acción «Resetear» queda fuera de la vista inicial.
- A 1280 px no hay desbordamiento de la página: el recorte ocurre dentro del modal.

**Impacto.** La acción principal de la ficha queda escondida y el coordinador debe descubrir un scroll horizontal interno. En móvil el problema se agrava. No hay pérdida de datos: el scroll funciona, pero la affordance es débil y la ficha no se lee de un vistazo.

**Causa.** Nueve columnas con anchos mínimos dentro de un modal de 720 px; no hay versión compacta ni columnas prioritarias.

**Reproducción.**

1. Abrir la ficha de `VEND-0501`.
2. Observar la tabla «Componentes (4)» sin hacer scroll horizontal.
3. Comprobar que «Resetear» no está visible hasta desplazar la tabla.

**Corrección propuesta.**

1. Ampliar el modal para esta ficha o reducir columnas combinando «Ciclos exactos / provisionales» y «Efectivos / límite».
2. En anchos estrechos, convertir cada componente en una tarjeta con sus métricas y su acción, en lugar de mantener una tabla de nueve columnas.
3. Si se conserva el scroll, fijar la primera columna y la de acción, y mostrar una indicación visible de desplazamiento.
4. Verificar que la acción «Resetear» es alcanzable sin scroll en escritorio.

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorUsageWearSubTab.js:1019-1020`.
- `public/assets/js/components/ModalDialog.js` (ancho del modal).

**Corrección aplicada (2026-12-02).** Se añadió el tamaño `xl` (1120 px) a `ModalDialog` y la ficha de desgaste lo usa en lugar de `lg` (720 px). La tabla de componentes conserva su `min-width: 1040px` dentro del scroller, pero a 1280 px el diálogo deja 1063 px útiles: la tabla mide 1061 px y el contenedor no necesita desplazamiento horizontal; el botón «Resetear» queda dentro de la vista. Los demás modales mantienen sus tamaños y la ficha conserva el scroll interno de la tabla en anchos móviles.

**Evidencia.** `node tests/unit/UIComponentsTest.mjs` → **45/45**; la aserción 2.8 cubre los tamaños `lg` y `xl`. `php tests/integration/UsageWearLayoutBrowserTest.php` → **35/35**; la aserción 5.6 comprueba que la ficha se limita a 1120 px y la 5.6b que la tabla de componentes y «Resetear» caben sin scroll. Medición en la app local a `1280 × 800`: diálogo 1120 px, contenedor 1063/1061 px, tabla 1061 px, `scrollWidth` 1061 px y «Resetear» de 1067,8 a 1153 px, dentro del diálogo.

**Estado:** Cerrado (2026-12-02).

---

### H-40-UI-05 · P3 · Cerrado (2026-12-02) · El andamiaje de demo domina la primera pantalla móvil

**Qué ocurre.** A `390 × 844 px`, la cabecera, el selector de perfiles y el panel de credenciales de demo ocupan unos **498 px** antes de que empiece el contenido operativo. La consola M40 queda además con una tabla de 1000 px dentro de un contenedor de 341 px, lo que obliga a scroll horizontal interno.

**Evidencia medida.**

```text
viewport:                         390 px
document.scrollWidth:             375 px
main.getBoundingClientRect().y:   498 px
tabla M40.scrollWidth:            1000 px
contenedor.clientWidth:            341 px
```

- No hay desbordamiento horizontal de la página (`375 = 375`), por lo que no se incumple el techo de `RNF-03` por scroll de documento; el problema es de jerarquía y espacio útil.
- El placeholder del buscador se corta (`Código o compo…`) y los selects muestran etiquetas truncadas.
- En la vista del Técnico, los controles de cabecera son botones solo-icono de tamaño reducido, sin texto visible.

**Impacto.** En un teléfono, el usuario debe atravesar el andamiaje de demostración antes de llegar al trabajo real. La tabla principal queda en una franja estrecha y exige gesto horizontal. Parte del problema es específico del entorno demo, pero la jerarquía móvil no está resuelta.

**Causa.** El bloque de perfiles y credenciales se mantiene expandido por defecto; la tabla conserva su `min-width` y los filtros usan una cuadrícula que no adapta el copy.

**Reproducción.**

1. Abrir la app a 390 px de ancho.
2. Entrar como Coordinación → «Desgaste y Ciclos».
3. Medir la posición del `main` y el ancho interno de la tabla.
4. Repetir como Técnico y revisar la cabecera y los controles solo-icono.

**Corrección propuesta.**

1. Colapsar el panel de credenciales por defecto en anchos pequeños y convertir el selector de perfiles en un control compacto.
2. Para la tabla M40 en móvil, mostrar tarjetas por máquina o un conjunto reducido de columnas prioritarias con detalle expandible; si se mantiene el scroll, fijar la primera columna y señalizarlo.
3. Permitir que las etiquetas de los filtros y los placeholders se ajusten o se acorten de forma controlada.
4. Revisar los botones solo-icono del Técnico: añadir texto visible o un tooltip/aria-label claro y un objetivo táctil suficiente.

**Archivos relacionados.**

- `public/assets/js/components/CoordinatorUsageWearSubTab.js` (tabla y filtros).
- `public/assets/js/app.js` / `public/assets/js/components/AppNavbar.js` (shell y perfiles demo).
- `public/assets/css/styles.css` (reglas responsive).

**Corrección aplicada (2026-12-02).** En anchos de hasta 700 px el panel de credenciales nace plegado y el selector de perfiles pasa a un único `<select>` nativo; los cuatro botones siguen siendo la vista de escritorio. La consola M40 reserva para móvil tres columnas de decisión —máquina, etapa máxima y acciones—, retira el `min-width: 1000px` y deja el detalle completo en «Ficha»; ya no hay scroll horizontal interno. Los filtros usan dos columnas y el buscador ocupa la fila completa, por lo que «Código o componente» no se corta. En la cabecera del Técnico los controles solo-icono conservan `title`/`aria-label` y ganan un objetivo táctil de 44 × 44 px. El service worker sube a `v36` para distribuir la hoja y el shell nuevos; H-40-UI-06 lo eleva después a `v37`.

**Evidencia.** `node tests/unit/MobileShellLayoutGuardTest.mjs` → **12/12**; cubre el plegado inicial, el selector compacto, los filtros, las tres columnas y el objetivo táctil. `php tests/integration/UsageWearLayoutBrowserTest.php` → **36/36**; a 360 px la tabla mide 334 px con `scrollWidth` 334, conserva tres cabeceras y el botón «Ficha» queda dentro del contenedor; el buscador mide 306 px. `node tests/frontend/coordinator_usage_wear_tab.test.mjs` → **42/42** y `FrontendTemplateCompileTest.mjs` → **15/15**. Medición en la app local a `390 × 844`: `main` empieza en **182 px** (antes 498), panel de perfiles de 53 px, selector de 198 × 36 px junto al botón de credenciales, buscador de 313 px, tabla y contenedor de 341 px sin scroll, «Ficha» de 275 a 352 px y documento de 375 px. Los seis controles de la cabecera del Técnico miden 44 × 44 px y todos salvo «Salir» —que tiene texto visible— exponen `aria-label` y `title`.

**Estado:** Cerrado (2026-12-02).

---

### H-40-UI-06 · P4 · Cerrado (2026-12-02) · El chat de n8n falla y deja un lanzador roto

**Qué ocurre.** En cada carga de la app, el widget flotante de n8n intenta abrir sesión contra su webhook y falla:

```text
POST https://rugsoft.app.n8n.cloud/webhook/.../chat → net::ERR_FAILED
TypeError: Failed to fetch
```

La burbuja rosa sigue visible en la esquina inferior derecha, pero la integración no responde.

**Impacto.** El asistente aparece como una función disponible cuando no lo está; además, el lanzador fijo puede interceptar clics en la esquina inferior derecha (deuda ya documentada en H-37-16). No afecta a la lógica del M40 ni a la persistencia.

**Causa.** El webhook externo no es alcanzable desde el origen local, o rechaza la petición por CORS/red. El repositorio no controla la disponibilidad del servicio.

**Reproducción.**

1. Abrir la app local con la consola de red visible.
2. Esperar la carga del widget.
3. Observar el `POST` fallido y el `TypeError: Failed to fetch`.

**Corrección propuesta.**

1. Verificar el webhook y su configuración CORS para `http://127.0.0.1:8000`.
2. Si la inicialización falla, ocultar el lanzador o mostrar un estado no interactivo, en lugar de dejar una burbuja que no funciona.
3. No añadir dependencias ni cambiar el widget desde el M40; es una decisión transversal del propietario del asistente.

**Archivos relacionados.**

- Configuración/carga del widget de n8n (`@n8n/chat`) y su webhook externo.
- `public/assets/js/utils/n8nChat.js` (sonda de disponibilidad y fallo seguro).

**Corrección aplicada (2026-12-02).** La causa reproducida es CORS: el preflight `OPTIONS` del webhook responde **405** sin `Access-Control-Allow-Origin`, y el `POST` de sesión falla con `net::ERR_FAILED`. Antes de inyectar el lanzador, `n8nChat.js` hace una sonda `POST` con `action=loadPreviousSession` y los mismos metadatos; si la red falla, CORS bloquea la respuesta o el webhook no devuelve 2xx, el asistente no se monta y solo queda un `console.warn`. El widget se crea con `loadPreviousSession: false` para no repetir la petición que fallaba en cada carga, y cualquier excepción de `createChat` retira sus nodos. El webhook externo sigue sin habilitar CORS para `http://127.0.0.1:8000`; lo cerrado es la exposición de una burbuja inoperante.

**Evidencia.** `node tests/unit/N8nChatScopeTest.mjs` → **38/38**, incluida la sonda, los fallos de red/HTTP/tiempo y la ausencia de carga de sesión duplicada. `N8nChatWidgetLifecycleTest.mjs` → **8/8**. En la app local a `390 × 844`, tras recargar: **0 nodos** del widget en el DOM, sin burbuja ni texto «Asistente Vendguard», y consola con el aviso controlado `el asistente no está disponible (webhook inalcanzable o CORS bloqueado)`; el preflight sigue devolviendo 405 y el `POST` `ERR_FAILED`, pero ya no hay `TypeError` no capturado ni control interactivo roto. Service worker en `v37`.

**Estado:** Cerrado (2026-12-02).

---

## 4. Comprobaciones que no son hallazgo

| Comprobación | Resultado |
|---|---|
| `/api/health` | **200** |
| Carga de la consola M40: overview, reglas y ficha | **200**, sin errores de aplicación en consola |
| Lectura manual con contador vacío | Error inline «El contador debe ser un entero igual o mayor que cero»; no se envió la petición |
| Modal de reseteo auditado | Explica la acción, muestra contador de motivo y mantiene «Aplicar reseteo» deshabilitado hasta que el motivo es válido |
| Cierre con `Escape` | Cierra el modal abierto |
| Modal de alta de regla | Abre, muestra modelo/código/nombre/límite/umbral/días/repuesto y cancela sin persistir |
| Filtro por zona sin resultados | Estado vacío correcto; «Limpiar filtros» se habilita |
| Búsqueda con `Enter` | Estado vacío correcto y petición `?q=zzzz` |
| Vista del Técnico: Preventivo y «Mis Métricas» | Renderizan sin errores; no hay órdenes abiertas que mostrar |
| Shell a 390 px | Sin desbordamiento horizontal de la página (`375 = 375`) |

---

## 5. No verificado

- Detalle de una orden `USAGE_WEAR` activa del Técnico: en la base local las dos órdenes existentes están `COMPLETED` y no hay ninguna abierta.
- Descarga real del CSV y su auditoría: no se ejecutó para no generar un registro de auditoría en esta corrida.
- Persistencia de una lectura, un reseteo o una regla: solo se abrieron los formularios y se validaron errores; no se envió ninguna escritura.
- Reproducción en dispositivo móvil físico ni con lector de pantalla; el recorrido se hizo con viewports emulados.
- Contraste sistemático de todos los componentes y auditoría de accesibilidad completa.

---

## 6. Orden de corrección propuesto

1. **H-40-UI-01 (P2).** Corregir el estilo de `.vg-table`: padding, ancho completo y alineación. Es el defecto que más afecta a la lectura de la consola.
2. **H-40-UI-02 (P2).** Limpiar el residuo `E2E_UWM` de la base local y aislar las fixtures E2E para que no contaminen la demostración.
3. **H-40-UI-03 (P2).** Hacer reactivo el buscador con debounce o añadir un botón de búsqueda explícito y visible.
4. **H-40-UI-04 (P3).** Resolver el recorte de la tabla de componentes de la ficha: modal más ancho, menos columnas o tarjetas.
5. **H-40-UI-05 (P3).** Compactar el andamiaje de demo en móvil y adaptar la tabla/filtros del M40.
6. **H-40-UI-06 (P4).** Revisar el webhook del chat externo y ocultar el lanzador si la inicialización falla.

---

## 7. Nota de mantenimiento

Este acta se actualizará cuando cada hallazgo se corrija: el estado pasará de **Abierto** a **Cerrado (fecha)** y se añadirá la evidencia focalizada que lo demuestre, incluida la suite o la comprobación manual reproducible. No se declarará cerrado un hallazgo P2 sin una comprobación que reproduzca el caso original y pase en verde.

**Estado del árbol:** rama `feat/usage-based-preventive-maintenance`, base de la corrección `a633dc3c`. Los tres P2 se corrigieron con cambios de CSS, componente, pruebas y este acta; H-40-UI-04 se corrigió después con el tamaño `xl` de `ModalDialog`, su uso en la ficha y la regresión de layout. H-40-UI-05 se corrigió con el shell móvil compacto, las columnas prioritarias del M40 y los objetivos táctiles del Técnico. H-40-UI-06 se corrigió con la sonda previa del webhook y el fallo seguro del lanzador; el servicio externo sigue sin CORS y se documenta como limitación. Rama publicada y PR #26 abierta; sin fusionar.
