# CONTRATO TÉCNICO: PARIDAD «ESTUDIO CÁLIDO» EN SUBCOMPONENTES DE COORDINACIÓN Y GRÁFICAS CHART.JS (MÓDULO 45)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)  
**Módulo:** 45 · Paridad Visual «Estudio Cálido» en Subcomponentes Internos de Coordinación, Modales y Gráficas `Chart.js` (Oleada 1b)  
**Especificación Funcional:** [`specs/45-ui-redesign-estudio-calido-coordinator-subtabs/spec.md`](../45-ui-redesign-estudio-calido-coordinator-subtabs/spec.md)  
**Versión:** 1.2 · Actualizado con Resoluciones `Q1`–`Q6` y Auditoría QA Profunda (`QA-1`–`QA-9`)  
**Estado:** Contrato Técnico v1.2 aprobado por el Product Owner el 2026-12-16 · Puerta de Aprobación SDD Fase 2 superada  
**Fecha:** Diciembre 2026  

---

## 1. Contrato de Tokens de Visualización de Datos (`public/assets/css/design-tokens.css`)

Los tonos pastel de fondo de tarjetas/badges (`--color-warning: #e3cca8`, `--color-hairline-soft: #d5cfc7`) son demasiado claros para barras o series de datos sobre `#ffffff` (`~1,5:1`). Se añaden 7 tokens dedicados `--color-chart-*` calibrados en la misma gama editorial empolvada de «Estudio Cálido», todos certificados por encima del umbral **WCAG 1.4.11 (`>= 3,0:1`)** tanto sobre `#ffffff` (tarjetas) como sobre `#f8f7f5` (lienzo):

| Token CSS | Valor Hex | Contraste vs `#ffffff` | Contraste vs `#f8f7f5` | Rol Semántico en Gráficas `Chart.js` y Mapa Territorial |
| :--- | :--- | :--- | :--- | :--- |
| `--color-chart-slate` | `#4d6889` | `5,74:1` | `5,36:1` | Serie primaria, barras *vital few* Pareto, déficit/stockout BI, incidencias ordinarias en Mapa |
| `--color-chart-sage` | `#557a61` | `4,84:1` | `4,52:1` | Serie positiva / rentabilidad, cumplimiento preventivo en Mapa |
| `--color-chart-ochre` | `#a67432` | `4,07:1` | `3,80:1` | Merma comercial, caducidad, paradas sin asignar en Mapa |
| `--color-chart-lavender` | `#6f628c` | `5,52:1` | `5,16:1` | Serie categórica secundaria / desglose auxiliar |
| `--color-chart-crimson` | `#a83c35` | `6,24:1` | `5,83:1` | **Art. II:** merma térmica APPCC, déficit vampiro (`< 0`), línea umbral 80/20, críticas en Mapa |
| `--color-chart-neutral` | `#858d99` | `3,35:1` | `3,13:1` | Barras *trivial many* Pareto, serie comparativa secundaria neutra |
| `--color-chart-line` | `#2f3947` | `11,69:1` | `10,91:1` | Línea de `% acumulado` en Pareto y trazos de referencia de alta legibilidad |

### Reglas de Uso
* Ningún archivo `.js` de gráficas o mapas puede hardcodear hexadecimales como fallback de serie; los valores entran desde `ChartTheme.js` (o `getComputedStyle`) leyendo `--color-chart-*`.
* `CoordinatorTerritorialMapTab.js` reemplaza su mapa de colores Docker (`#e02424`, `#2560ff`, `#38bd7d`, `#f8b60f`) y los estilos de su leyenda por `--color-chart-crimson`, `--color-chart-slate`, `--color-chart-sage` y `--color-chart-ochre`.

---

## 2. Contrato del Helper `public/assets/js/utils/ChartTheme.js`

Módulo ES nativo puro (cero dependencias externas, cero hexadecimales o colores duplicados en JS —fuente única de verdad en `design-tokens.css` vía `getComputedStyle`, `Q3`—) que unifica las 5 gráficas `Chart.js` del módulo.

### Regla de Degradación Segura (`Q3`)
* Si `window.Chart` no está disponible **o** `new Chart(canvas, config)` lanza una excepción en tiempo de ejecución (contexto 2D no disponible o canvas desmontado), las vistas capturan el error con `try/catch`, activan `chartUnavailable = true` (aviso inline limpio sin romper la pestaña) y mantienen visible debajo la tabla de datos de respaldo.

### 2.1. API Pública Exportada

| Símbolo | Firma / Retorno | Responsabilidad |
| :--- | :--- | :--- |
| `resolveCssToken(tokenName, fallback = '')` | `(string, string) => string` | Lee `getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim()`; seguro en SSR/Node sin `window`/`document`. |
| `getChartThemeTokens()` | `() => Object` | Devuelve objeto congelado con `slate`, `sage`, `ochre`, `lavender`, `crimson`, `neutral`, `line`, `ink`, `inkSecondary`, `inkMuted`, `hairline`, `hairlineSoft`, `surfaceCard`, `fontBody`. |
| `buildChartTooltipOptions(overrides = {})` | `(Object) => Object` | Configura tooltip claro «Estudio Cálido»: `backgroundColor: surfaceCard`, `borderColor: hairlineSoft`, `borderWidth: 1`, `cornerRadius: 8`, `padding: 10`, `titleColor: ink`, `bodyColor: inkSecondary`, `titleFont`/`bodyFont` en `fontBody`, manteniendo los `callbacks` pasados en `overrides`. |
| `buildChartAxisOptions(overrides = {})` | `(Object) => Object` | Ejes limpios con `ticks.color: inkMuted`, `ticks.font: { family: fontBody, size: 12 }`, `grid.color: hairline`, fusionando `overrides`. |
| `buildChartLegendOptions(overrides = {})` | `(Object) => Object` | Leyenda inferior/superior con `usePointStyle: true`, `boxWidth: 10`, `color: inkSecondary`, `font: { family: fontBody, size: 12 }`. |
| `destroyChartSafe(chartInstance)` | `(Object\|null) => null` | Ejecuta `chartInstance.stop()` (si existe) seguido de `chartInstance.destroy()` (si existe) y devuelve `null`, evitando excepciones en cambios rápidos de pestaña. |

### 2.2. Mapeo de las 5 Gráficas `Chart.js`

1. **`CoordinatorRootCauseParetoTab.js` (1 gráfica — Pareto 80/20):**
   * Barras vitales: `--color-chart-slate`; barras triviales: `--color-chart-neutral`; radio barra: `6px`.
   * Línea `% acumulado`: `--color-chart-line` con puntos bordeados en `--color-surface-card`.
   * Línea umbral `80/20`: `--color-chart-crimson` discontinua (`borderDash: [6, 4]`).
   * Tooltip vía `buildChartTooltipOptions(...)` (hoy carecía de tema claro explícito) + instancia envuelta en `markRaw()` + guardia tras desmontaje.
2. **`CoordinatorRestockingBiTab.js` (2 gráficas — Comparativa Mermas y Top 10 Crítico):**
   * Gráfica mermas: `thermal_haccp` → `--color-chart-crimson` (Art. II); `commercial_damaged` → `--color-chart-ochre`; resto → `--color-chart-slate`; radio barra: `6px`.
   * Gráfica Top 10: `expiry` → `--color-chart-ochre`; `stockout` → `--color-chart-slate`; radio barra: `6px`.
   * Ambas instancias envueltas en `markRaw()`, tooltips/ejes desde `ChartTheme.js` y limpieza vía `destroyChartSafe()`.
3. **`CoordinatorUnitEconomicsBiTab.js` (2 gráficas — Descomposición P&L y Top Máquinas):**
   * Gráfica P&L: valores `< 0` → `--color-chart-crimson`; valores `>= 0` → `--color-chart-slate` (o `--color-chart-sage` para margen neto positivo según etiqueta); radio barra: `6px`.
   * Gráfica Top Máquinas: `worst` → `--color-chart-crimson`; `best` → `--color-chart-sage`; radio barra: `6px`.
   * Ambas instancias envueltas en `markRaw()`, tooltips/ejes desde `ChartTheme.js` y limpieza vía `destroyChartSafe()`.

---

## 3. Ampliación Consolidada del Catálogo `VgIcon.js`

### 3.1. Reglas Invariables del Componente
* `<svg class="vg-icon" :class="'vg-icon--' + resolvedName" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">`
* Tamaños por prop `size`: `sm` (`15px`), `md` (`18px`), `lg` (`20px`).
* Cero imports, cero hex, cero emojis, cero `v-html`.
* Los **26 iconos existentes de M44** (`alert-triangle`, `map`, `rotate-ccw`, `shield-check`, `layout-grid`, `truck`, `wrench`, `bar-chart`, `trending-up`, `building`, `calendar-off`, `bell`, `book-open`, `log-out`, `search`, `message-square`, `eye`, `qr-code`, `play`, `slash`, `x-circle`, `pause-circle`, `shopping-bag`, `user`, `panel-left-close`, `menu`) permanecen sin cambios.

### 3.2. Nuevos Iconos Semánticos Consolidados (33 nombres adicionales → 59 en total)

En lugar de clonar los 93 emojis base uno a uno, cada emoji se consolida por intención semántica:

| Nuevo `name` | Emojis que Consolida | Uso Principal en M45 |
| :--- | :--- | :--- |
| `check-circle` | `✅` | Confirmaciones, checklist conforme, stock compatible, lectura válida |
| `check` | `✓` | Marca compacta de selección o verificación en tabla |
| `x` | `✕`, `✖` | Cierre compacto, rechazo o ausencia de coincidencia |
| `plus` | `➕` | Altas, añadir ítem, crear registro |
| `pencil` | `✏️`, `📝` | Editar registro, nota editable, observaciones |
| `trash` | `🗑️`, `🧹` | Borrado lógico, depurar línea, limpiar registros |
| `refresh-cw` | `🔄`, `🔁` | Reintentar, actualizar, sincronizar, rotación |
| `download` | `📥` | Exportar CSV, descargar informe o plantilla |
| `upload` | `📤` | Importar volcado `.dex` o archivo |
| `printer` | `🖨️` | Imprimir documento A4, etiquetas o acta oficial |
| `clipboard` | `📋`, `🗂️` | Órdenes de carga, checklist, portapapeles de códigos |
| `file-text` | `📄`, `📜` | Actas oficiales, albaranes, informes, archivos `.dex` |
| `package` | `📦`, `🍫`, `🥪`, `🥤`, `☕`, `🥨`, `🍪` | Productos comerciales, carriles, lotes y stock en furgoneta |
| `snowflake` | `❄️`, `🧊` | Cadena de frío, refrigeración, picking de frío |
| `thermometer` | `🌡️`, `🩺` | Control térmico Art. II, diagnóstico técnico |
| `map-pin` | `📍`, `📌` | Sede, dirección, parada fijada |
| `calendar` | `📅`, `🗓️` | Fechas, programación preventiva, agenda de ruta |
| `clock` | `⏳`, `🕒` | Pendiente, turnos, duración, espera |
| `lock` | `🔒`, `🔐` | Nota interna confidencial (Art. V.4), cierre de seguridad |
| `key` | `🔑` | Clave de centro y acceso de sede |
| `settings` | `⚙️` | Configuración de umbrales, reglas y ajustes |
| `filter` | `🔎` | Filtros avanzados e inspección de listados |
| `users` | `👥` | Gestión de usuarios, técnicos y reponedores |
| `mail` | `✉️`, `📮` | Correo de usuario, canal de notificaciones |
| `phone` | `📞`, `📱` | Contacto telefónico y terminal móvil |
| `star` | `⭐`, `★` | Técnico recomendado por zona, valoración CSAT |
| `info` | `ℹ️`, `❓` | Avisos informativos, tooltips de ayuda |
| `ban` | `⛔`, `🛑`, `🚦` | Bloqueo, cuarentena sanitaria, no disponible |
| `zap` | `⚡` | Auto-asignación rápida, disparo automático, escalado |
| `coins` | `💶`, `🪙`, `💰`, `💹` | Reintegros, costes de repuestos, P&L y arqueo |
| `globe` | `🌐` | Mensaje visible para Sede (canal público B2B) |
| `camera` | `📷` | Evidencia fotográfica adjunta |
| `warehouse` | `🏭`, `🗄️` | Almacén central, taller de reacondicionamiento |

### 3.3. Regla de Contextos sin SVG (`C1`)
* En `<option>`, atributos `title`, `aria-label`, textos JS planos, `confirm`/`alert` y cabeceras CSV **no** se inserta HTML ni SVG: se suprime el emoji y se conserva el texto descriptivo en español neutro.
* Los iconos `<VgIcon>` junto a texto llevan `aria-hidden="true"` (integrado en `VgIcon.js`); todo `<button>` de solo icono declara `aria-label` y `title` explícitos y conserva la clase `.vg-btn`.

---

## 4. Primitivas CSS de Paridad en `public/assets/css/styles.css`

Clases reutilizables diseñadas bajo «Estudio Cálido» (`docs/design.md`, modo *Operate*, radios `12/8/6px`).

### Alcance y Disciplina de Envoltura (`Q2`, `QA-3`)
* Estas primitivas sustituyen cajas, cabeceras, tablas y estados vacíos con estilos inline legacy o desalineaciones respecto a M44; se respetan las clases CSS modernas de M38–M42 (`.vg-taxonomy-*`, etc.) que ya consumen tokens de «Estudio Cálido», ajustando allí únicamente `<VgIcon>`, `tabular-nums` o radios fuera de escala `12/8/6px`.
* Todo grupo de `>= 2` botones dentro de `.vg-subtab-header`, `.vg-subtab-actions` o celdas `<td>` fuera de modales conserva `.vg-action-group` o `.vg-row-actions` (`flex-wrap: wrap`, sin `white-space: nowrap` en `<td>` contenedora), y todo `<button>` de `Coordinator*.js` mantiene `.vg-btn` (`CoordinatorActionsWrapGuardTest.mjs`, `CoordinatorButtonVariantsGuardTest.mjs`). Además, los `<button>` con estilo o hex inline en archivos del alcance sin prefijo `Coordinator*` (`MetricBreakdownTable.js`, `ExecutiveReportModal.js`, `AuditLogViewer.js`, `Admin*Tab.js`, `OperationalZoneManagementTab.js`, `QrLabelModal.js`, `IncidentCommentThreadModal.js`) migran también a variantes `.vg-btn` (`QA-9`).

| Selector CSS | Reglas Clave | Uso Objetivo |
| :--- | :--- | :--- |
| `.vg-subtab-header` | Flex (`justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: var(--spacing-md); margin-bottom: var(--spacing-base)`) | Cabecera homogénea de subpestañas y bloques |
| `.vg-subtab-title` / `.vg-subtab-subtitle` | `--font-display` (`18px`–`20px`, `--color-ink`) y `--font-body` (`13px`–`14px`, `--color-ink-secondary`) | Títulos y subtítulos con icono `<VgIcon>` alineado |
| `.vg-table-wrap` | `width: 100%; overflow-x: auto; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); background: var(--color-surface-card);` | Contenedor de tablas secundarias en subpestañas y modales |
| `.vg-table` | `width: 100%; border-collapse: collapse;` cabecera `--color-surface-1`, `th`/`td` con divisor inferior `1px solid var(--color-hairline)`, sin bordes verticales, hover sutil `--color-canvas` | Tablas secundarias de flotas, repuestos, auditoría, preventivo, BI y administración |
| `.vg-num` | `font-variant-numeric: tabular-nums; white-space: nowrap;` | Columnas de importes, porcentajes, contadores y códigos |
| `.vg-empty-state` | Centrado sobre `--color-canvas`/`--color-surface-card`, borde `1px dashed var(--color-hairline-soft)`, radio `--radius-card`, icono `--color-ink-muted`, título y descripción claros | Estados vacíos accionables sin cajas heredadas `#f9fafb` / `#c8cfda` |
| `.vg-inline-note` / `.vg-modal-section` | Cajas informativas y secciones de modal con `--color-surface-1`/`--color-surface-card`, borde `--color-hairline`, radio `--radius-card` | Sustitución de `style="background:#fafbfc; border:1px solid #c8cfda; ..."` en modales y tarjetas |

---

## 5. Inventario Completo de los 60 Archivos del Grafo de Coordinación

Conteo medido sobre la rama `new-design` (inicio de M45): **1.157 literales hex** y **721 emojis** (`\p{Extended_Pictographic}`).

### 5.1. Bloque 1 — Fundación, Tokens, Gráficas `Chart.js` y Mapa Territorial
* `public/assets/css/design-tokens.css` (añadir 7 tokens `--color-chart-*`)
* `public/assets/css/styles.css` (añadir primitivas §4)
* `public/assets/js/utils/ChartTheme.js` *(nuevo)*
* `public/assets/js/components/VgIcon.js` (ampliar de 26 a 59 iconos)
* `public/assets/js/components/CoordinatorRootCauseParetoTab.js` (`0` hex, `10` emojis, 1 gráfica `Chart.js`)
* `public/assets/js/components/CoordinatorRestockingBiTab.js` (`0` hex, `11` emojis, 2 gráficas `Chart.js`)
* `public/assets/js/components/CoordinatorUnitEconomicsBiTab.js` (`0` hex, `14` emojis, 2 gráficas `Chart.js`)
* `public/assets/js/components/CoordinatorTerritorialMapTab.js` (`8` hex, `7` emojis)
* `public/sw.js` (`CACHE_NAME = 'vendguard-app-shell-v42'` + precaché de `ChartTheme.js`)

### 5.2. Bloque 2 — Archivos con Deuda Hex + Componentes Compartidos + `utils/` (25 archivos)

| Archivo | Tipo | Hex Iniciales | Emojis Iniciales | Notas / Excepciones |
| :--- | :--- | :---: | :---: | :--- |
| `public/assets/js/components/CoordinatorIncidentDetailModal.js` | COORD | 176 | 37 | → `0` hex / `0` emojis |
| `public/assets/js/components/CoordinatorSparePartsAnalyticsTab.js` | COORD | 131 | 19 | → `0` hex / `0` emojis |
| `public/assets/js/components/CoordinatorSparePartsTab.js` | COORD | 116 | 16 | → `0` hex / `0` emojis |
| `public/assets/js/components/CoordinatorPreventiveOrderDetailModal.js` | COORD | 104 | 16 | Consume `vgIcon` de `PreventiveLabels.js` |
| `public/assets/js/components/CoordinatorPreventiveOrdersTab.js` | COORD | 81 | 27 | Consume `vgIcon` de `PreventiveLabels.js` |
| `public/assets/js/components/AuditLogViewer.js` | COORD | 80 | 7 | → `0` hex / `0` emojis |
| `public/assets/js/components/MetricBreakdownTable.js` | COORD | 76 | 7 | → `0` hex / `0` emojis |
| `public/assets/js/components/CoordinatorPreventiveDashboard.js` | COORD | 66 | 24 | → `0` hex / `0` emojis |
| `public/assets/js/components/CoordinatorPreventiveSettingsModal.js` | COORD | 66 | 17 | → `0` hex / `0` emojis |
| `public/assets/js/components/MetricCards.js` | COORD | 60 | 7 | → `0` hex / `0` emojis (`trend` migra a `vgIcon`, `QA-8`) |
| `public/assets/js/views/CoordinatorDashboardView.js` | COORD | 44 | 11 | Login y modales residuales → `0` hex / `0` emojis |
| `public/assets/js/components/ExecutiveReportModal.js` | COORD | 42 | 5 | → `0` hex / `0` emojis (preserva blanco técnico A4 en `@media print` bajo `metrics-print.css`, `QA-7`, `.vg-btn` `QA-9`) |
| `public/assets/js/components/CoordinatorFleetTab.js` | COORD | 28 | 17 | → `0` hex / `0` emojis |
| `public/assets/js/components/OperationalZoneManagementTab.js` | COORD | 2 | 18 | Mantiene **1** hex (`DEFAULT_ZONE_COLOR = '#2560ff'`, espejo de `OperationalZone::DEFAULT_COLOR_HEX`, `QA-6`) |
| `public/assets/js/components/QrLabelModal.js` | COORD | 2 | 4 | → `0` hex / `0` emojis (popup de impresión usa CSS `white` sin depender de `design-tokens.css`, `QA-7`) |
| `public/assets/js/components/IncidentCommentThreadModal.js` | SHARED | 45 | 3 | Preserva canales `COORDINATOR`/`SITE` y Art. V.4 |
| `public/assets/js/components/ModalDialog.js` | SHARED | 9 | 0 | Elimina fallbacks hex legacy dentro de `var(...)` |
| `public/assets/js/components/SanitarySpoilageLiftModal.js` | SHARED | 0 | 8 | Preserva flujo técnico/coordinador |
| `public/assets/js/components/SanitarySpoilageOfficialActModal.js` | SHARED | 0 | 2 | Preserva bloque `@media print` A4 |
| `public/assets/js/components/ServiceSheetModal.js` | SHARED | 0 | 2 | Preserva `service-sheet.css` `@media print` |
| `public/assets/js/components/TroubleshootingGuideAccordion.js` | SHARED | 0 | 5 | Preserva flujo técnico/coordinador |
| `public/assets/js/views/QrBatchPrintView.js` | SHARED | 0 | 2 | Preserva `qr-print.css` `@media print` |
| `public/assets/js/utils/AuditActionLabels.js` | UTIL | 21 | 1 | `TONES` a `var(--color-*)` (`0` hex) |
| `public/assets/js/utils/SuggestionFormat.js` | UTIL | 0 | 7 | Etiquetas limpias sin emojis |
| `public/assets/js/utils/PreventiveLabels.js` | UTIL | 0 | 38 | Añade `vgIcon` para Coordinación; conserva `icon` para Oleadas 2–3 |

*(Los archivos compartidos sin deuda —`BatchRecallExecutionModal.js` e `IncidentBadge.js`— y los 6 `utils/` ya limpios —`DateTimeFormat.js`, `EvaDtsClientPreview.js`, `IncidentStatusPermissions.js`, `MapZoomPan.js`, `Mercator.js`, `OpportunisticContext.js`— permanecen sin cambios.)*

### 5.3. Bloque 3 — Subcomponentes ya en `0` Hex (Barrido de Emojis + Paridad Visual, 22 archivos)
* `AdminLocationsTab.js` (25 emojis), `AdminMachinesTab.js` (41), `AdminUsersTab.js` (34)
* `AssignSuggestionPanel.js` (9), `BatchRecallReportModal.js` (0 — solo verificación de paridad)
* `CoordinatorAbsencesTab.js` (7), `CoordinatorBatchRecallSubTab.js` (13), `CoordinatorDexAuditsSubTab.js` (17)
* `CoordinatorNotificationCenterModal.js` (15, `statusMetaOf` migra a `vgIcon`, `QA-8`), `CoordinatorPlanogramTab.js` (16), `CoordinatorProductLoadingTab.js` (76)
* `CoordinatorRefundsTab.js` (7), `CoordinatorRestockRoutePlannerSubTab.js` (14), `CoordinatorRootCauseCatalogModal.js` (16)
* `CoordinatorSanitarySpoilageTab.js` (9), `CoordinatorSanitarySweepPanel.js` (6), `CoordinatorTroubleshootingGuidesTab.js` (5)
* `CoordinatorUsageWearSubTab.js` (17, consume `vgIcon`), `CoordinatorVanStockTab.js` (17), `CoordinatorWorkHoursTab.js` (18)
* `CoordinatorWorkshopTrayTab.js` (7), `CoordinatorMetricsView.js` (0 emojis `\p{Extended_Pictographic}` + retirar `★` en L457 sustituyéndolo por `<VgIcon name="star" size="sm" />`)

---

## 6. Matriz de Impacto en Pruebas, Guardas y PWA

| Artefacto / Prueba | Acción en Fases 3–4 | Responsabilidad Verificada |
| :--- | :--- | :--- |
| `docs/design.md` | **Actualizar (`Q6`)** | Documentar los 7 tokens `--color-chart-*` (WCAG 1.4.11 >= 3:1) y las primitivas CSS de paridad |
| `tests/unit/ChartThemeTest.mjs` | **Crear** | Certifica `resolveCssToken`, `getChartThemeTokens`, tooltips claros, ejes, leyendas, `destroyChartSafe` y cero colores duplicados en JS (`Q3`) |
| `tests/unit/CoordinatorZeroEmojiGuardTest.mjs` | **Crear (`Q4`, `Q5`, `QA-8`)** | Audita plantillas y cadenas ejecutables (excluyendo comentarios JS `//` y `/* ... */` y sin filtrar datos de BD) prohibiendo `\p{Extended_Pictographic}`, `★` (`U+2605`), `✕` (`U+2715`), `✓` (`U+2713`), `✗` (`U+2717`) y `✘` (`U+2718`) —permitiendo `×`, `—`, `·`, `•`, `€`— en los 49 archivos del alcance + `SuggestionFormat.js`, y verifica específicamente que los archivos que importan `PreventiveLabels.js` en Coordinación no consuman `.icon` |
| `tests/unit/WcagContrastTest.mjs` | **Ampliar (Grupo 7 + `QA-1`)** | Resuelve los 7 `--color-chart-*` contra `design-tokens.css` (`>= 3,0:1` vs `#ffffff` y `#f8f7f5`) e incorpora los 7 tonos de `AuditActionLabels.js` (`TONES`) exigiendo contraste AA de texto `>= 4,5:1` |
| `tests/unit/VgIconTest.mjs` | **Ampliar** | Exige los 59 nombres del catálogo, unicidad, validez sintáctica SVG y cero hex/emojis |
| `tests/unit/DesignTokensTest.php` | **Ampliar** | Verifica la presencia de los 7 `--color-chart-*` en `design-tokens.css` |
| `tests/unit/DesignTokenDebtRatchetTest.mjs` + `auditoria_arquitectura_triage.md` §6 | **Reducir `CEILING`** | Rebaja `CEILING` de `2.059` a **`<= 903`** tras completar el Bloque 2 |
| `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs` | **Ampliar** | Verifica `vendguard-app-shell-v42` y precaché de `/assets/js/utils/ChartTheme.js` en `public/sw.js` |
| `AuditActionCatalogTest.php`, `AuditLogViewerTest.mjs`, `CoordinatorTerritorialMapTabTest.mjs`, `CoordinatorDashboardAssignPanelTest.mjs` y suites del canal Coordinación | **Alinear en Bloque 1/2/3 (`QA-1`, `QA-2`, `QA-9`)** | Actualizan aserciones que validaban hex Docker (`#dcfce7`, `#f3e8ff`, `MARKER_COLORS`) o emojis literales de `suggestionBadgeLabel()` / subcomponentes para verificar `var(--color-*)`, `var(--color-chart-*)`, texto limpio y `<VgIcon>` sin relajar contratos funcionales (`OperationalZoneManagementTabTest.mjs` permanece intacto con `#2560ff`, `QA-6`) |
| `CoordinatorButtonVariantsGuardTest.mjs`, `CoordinatorActionsWrapGuardTest.mjs`, `CoordinatorTriageLayoutGuardTest.mjs`, `LegacyButtonPaletteRetirementTest.mjs` | **Preservar intactas (`QA-3`)** | Garantizan disciplina `.vg-btn`, wrapping de grupos y prohibición de `.btn*` legacy durante todo el barrido |
| `CoordinatorEstudioCalidoLayoutBrowserRunner.mjs` / `CoordinatorEstudioCalidoLayoutBrowserTest.php` + `detect.mjs` (`impeccable`) | **Ampliar y ejecutar al cierre (`Q6`, `QA-4`)** | Verificación Chromium local sin red en `1440×900`, `1280×720`, `768×1024` y `360×800` sobre las 3 pestañas `Chart.js` (`<canvas>` > 0 y cambio rápido sin errores JS), `Mapa Territorial`, `Analítica Repuestos`, `Auditoría`, `Preventivo` y `CoordinatorIncidentDetailModal` (`0` overflow, `0` emojis en `innerText`) + auditoría mecánica anti-slop |
