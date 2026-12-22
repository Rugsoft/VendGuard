---
version: alpha
name: "Estudio Cálido"
description: >-
  Sistema de diseño de VendGuard tras el Módulo 44 (Oleada 1): una paleta editorial
  y nórdica de pasteles empolvados sobre un lienzo cálido (`#f8f7f5`), tarjetas
  blancas puras con radio de 12px, barra lateral en lino (`#f5f1ec`) y un único
  voltaje interactivo en azul pizarra profundo (`#3e5673`, contraste 7,54:1 sobre
  blanco). La alerta sanitaria del Artículo II conserva máxima prominencia en
  carmesí contenido (`#8c2d27` sobre `#fceceb`, borde `#c95b54`). La tipografía
  combina DM Sans para titulares de 24–48px con Inter para cuerpo, etiquetas y
  datos en cifras tabulares. Radios: 12px tarjetas, 8px controles interactivos y
  6px insignias. Cero dependencias externas y cero emojis en la UI de Coordinación
  (iconografía SVG lineal de 1,5px).

seo:
  title: "VendGuard «Estudio Cálido» — Sistema de diseño pastel, azul pizarra y carmesí sanitario"
  metaDescription: "Sistema visual «Estudio Cálido» de VendGuard: tokens CSS nativos, pasteles empolvados WCAG AA, azul pizarra #3e5673, carmesí Art. II #8c2d27 sobre #fceceb, DM Sans + Inter, radios 12/8/6px y escalera de botones .vg-btn."
  highlights:
    - "Voltaje interactivo único en azul pizarra profundo — #3e5673 con contraste 7,54:1 sobre blanco"
    - "Lienzo cálido #f8f7f5, barra lateral lino #f5f1ec y tarjetas blancas con radio de 12px"
    - "Pasteles empolvados WCAG AA: salvia, azul niebla, lavanda, arena y rosa arcilla/carmesí"
    - "Carmesí de alto contraste reservado a la seguridad alimentaria del Artículo II"
    - "Iconografía SVG lineal nativa (viewBox 0 0 24 24, trazo 1,5px) y cero emojis en Coordinación"
  tags:
    - "VendGuard"
    - "Sistema de Diseño"
    - "Estudio Cálido"
  lastUpdated: "2026-12-18"

colors:
  primary: "#3e5673"
  primary-hover: "#31455e"
  primary-dark: "#28384d"
  primary-subtle: "#ebf0f6"
  canvas: "#f8f7f5"
  sidebar: "#f5f1ec"
  sidebar-active: "#ede4dd"
  surface-card: "#ffffff"
  surface-1: "#f2efe9"
  surface-2: "#ebf0f6"
  hairline: "#e8e4de"
  hairline-soft: "#d5cfc7"
  ink: "#1f242d"
  slate: "#1f242d"
  ink-secondary: "#525b6b"
  ink-muted: "#5e6776"
  success-bg: "#eaf1ea"
  success-border: "#c2d6c4"
  success-text: "#35523d"
  info-bg: "#ebf0f6"
  info-border: "#c6d3e3"
  info-text: "#364f6b"
  lavender-bg: "#f0edf5"
  lavender-border: "#d6cfe6"
  lavender-text: "#4e4366"
  warning-bg: "#f7efe2"
  warning-border: "#e3cca8"
  warning-text: "#785525"
  error-bg: "#fceceb"
  error-border: "#c95b54"
  error-text: "#8c2d27"
  danger: "#9e2f29"
  danger-border: "#7d221d"
  chart-slate: "#4d6889"
  chart-sage: "#557a61"
  chart-ochre: "#a67432"
  chart-lavender: "#6f628c"
  chart-crimson: "#a83c35"
  chart-neutral: "#858d99"
  chart-line: "#2f3947"

typography:
  display-xl:
    fontFamily: "DM Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 48px
    fontWeight: 600
    lineHeight: 1.2
  display-lg:
    fontFamily: "DM Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 40px
    fontWeight: 600
    lineHeight: 1.2
  display-md:
    fontFamily: "DM Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.2
  display-sm:
    fontFamily: "DM Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 1.2
  heading-lg:
    fontFamily: "DM Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.5
  heading-md:
    fontFamily: "DM Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.4
  body-lg:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.4
  body-md:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.4
  body-sm:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.3
  label-md:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.3
  caption:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.3

rounded:
  none: "0px"
  xs: "4px"
  interactive: "8px"
  sm: "8px"
  card: "12px"
  badge: "6px"
  full: "9999px"

spacing:
  xs: "6px"
  sm: "8px"
  md: "12px"
  base: "20px"
  lg: "24px"
  xl: "32px"
  2xl: "40px"
  3xl: "48px"

components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#ffffff"
    typography: "{typography.label-md}"
    rounded: "{rounded.interactive}"
    padding: "8px 12px"
    height: "36px"
    borderColor: "{colors.primary-dark}"
  button-secondary:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.slate}"
    typography: "{typography.label-md}"
    rounded: "{rounded.interactive}"
    padding: "8px 12px"
    height: "36px"
    borderColor: "{colors.ink-muted}"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "#ffffff"
    typography: "{typography.label-md}"
    rounded: "{rounded.interactive}"
    padding: "8px 12px"
    height: "36px"
    borderColor: "{colors.danger-border}"
  card:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.slate}"
    typography: "{typography.body-md}"
    rounded: "{rounded.card}"
    padding: "24px"
    borderColor: "{colors.hairline}"
  badge:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.caption}"
    rounded: "{rounded.badge}"
    padding: "3px 8px"
  text-input:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.slate}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.interactive}"
    padding: "8px 12px"
    borderColor: "{colors.ink-muted}"
---

## Visión general

**«Estudio Cálido»** sustituye al antiguo sistema Docker como fuente visual única de VendGuard (Módulo 44, Oleada 1). La interfaz abandona el azul eléctrico y los grises fríos para adoptar una atmósfera editorial y nórdica: un lienzo blanco cálido (`--color-canvas: #f8f7f5`), barra lateral en tono lino (`--color-sidebar: #f5f1ec`), tarjetas blancas puras con borde hairline (`--color-hairline: #e8e4de`) y un único voltaje interactivo en azul pizarra profundo (`--color-primary: #3e5673`).

La paleta sobria nunca atenúa la prioridad sanitaria del Artículo II de la Constitución: las alertas de cadena de frío, las brechas SLA y las acciones destructivas conservan un carmesí de alto contraste (`--color-error-text: #8c2d27` sobre `--color-error-bg: #fceceb`, borde `--color-error-border: #c95b54`, botón peligro `#9e2f29` / `#7d221d`).

**Características clave:**

- Superficie cálida: `--color-canvas: #f8f7f5`, `--color-sidebar: #f5f1ec`, ítem activo `--color-sidebar-active: #ede4dd`, tarjetas `--color-surface-card: #ffffff` y superficies secundarias `--color-surface-1: #f2efe9` / `--color-surface-2: #ebf0f6`.
- Tintas legibles: `--color-ink` y `--color-slate: #1f242d`, secundaria `--color-ink-secondary: #525b6b` y apagada `--color-ink-muted: #5e6776` (contraste >= 4,5:1 también sobre `#f5f1ec`).
- Voltaje interactivo único: `--color-primary: #3e5673` (hover `#31455e`, borde `#28384d`, sutil `#ebf0f6`), 7,54:1 sobre blanco.
- Pasteles empolvados WCAG AA: Salvia (`#eaf1ea` / `#c2d6c4` / `#35523d`), Azul Niebla (`#ebf0f6` / `#c6d3e3` / `#364f6b`), Lavanda Grisácea (`#f0edf5` / `#d6cfe6` / `#4e4366`) y Arena Cálida (`#f7efe2` / `#e3cca8` / `#785525`).
- Rosa Arcilla / carmesí frío (`#fceceb` / `#c95b54` / `#8c2d27`) reservado a alertas críticas SLA, cadena de frío y acciones destructivas.
- Dos familias tipográficas: **DM Sans** para titulares de 24–48px e **Inter** para cuerpo, etiquetas y navegación de 12–20px, con `font-variant-numeric: tabular-nums` en cifras KPI, SLA y códigos de ticket.
- Radios: `--radius-card: 12px` en tarjetas y paneles, `--radius-interactive: 8px` en botones, inputs, selectores e ítems de navegación, y `--radius-badge: 6px` en insignias.
- Elevación: borde hairline en reposo y sombras muy sutiles solo en hover (`--shadow-card`, `--shadow-card-hover`, `--shadow-modal`).
- Cero dependencias externas, cero paso de compilación y cero literales hexadecimales nuevos en plantillas JavaScript.

## Colores

### Marca y acción

- **Primary** (`#3e5673`): voltaje único de toda acción principal, enlace, foco y estado interactivo. Contraste 7,54:1 sobre blanco.
- **Primary hover** (`#31455e`): oscurecimiento en hover de acciones primarias (9,80:1 con blanco).
- **Primary dark** (`#28384d`): borde definido del botón primario.
- **Primary subtle** (`#ebf0f6`): tinte sutil interactivo y anillo de foco suave.
- **Peligro** (`#9e2f29` con borde `#7d221d`): relleno de las acciones destructivas (`vg-btn-danger`), 7,26:1 con texto blanco.

### Superficies

- **Canvas** (`#f8f7f5`): fondo cálido de la aplicación.
- **Sidebar** (`#f5f1ec`) y **sidebar activa** (`#ede4dd`): barra lateral lino y su ítem activo.
- **Surface card** (`#ffffff`): tarjetas, modales y barra superior.
- **Surface 1** (`#f2efe9`): cajas resumen y cabeceras de tabla.
- **Surface 2** (`#ebf0f6`): superficie destacada en azul niebla.

### Tintas y bordes

- **Ink / Slate** (`#1f242d`): titulares, cuerpo y etiquetas.
- **Ink Secondary** (`#525b6b`): texto secundario (6,07:1 sobre `#f5f1ec`).
- **Ink Muted** (`#5e6776`): metadatos y encabezados de grupo (5,06:1 sobre `#f5f1ec`).
- **Hairline** (`#e8e4de`) y **Hairline Soft** (`#d5cfc7`): bordes decorativos de tarjetas, tablas y separadores. Los bordes de controles activos y alertas usan tonos accesibles (>= 3:1), nunca estos filos.

### Pasteles semánticos y Artículo II

| Familia | Tokens | Fondo | Borde | Texto | Uso |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Salvia** | `--color-success*` | `#eaf1ea` | `#c2d6c4` | `#35523d` | `RESOLVED`, cumplimiento SLA, confirmación |
| **Azul Niebla** | `--color-info*` | `#ebf0f6` | `#c6d3e3` | `#364f6b` | KPI Avisos Activos, `ASSIGNED` / `IN_PROGRESS`, información |
| **Lavanda Grisácea** | `--color-pastel-lavender*` | `#f0edf5` | `#d6cfe6` | `#4e4366` | KPI Sin Asignar, estado `REGISTERED` |
| **Arena Cálida** | `--color-warning*` | `#f7efe2` | `#e3cca8` | `#785525` | KPI Pend. Repuesto, `PENDING_INFO` / `PENDING_PARTS`, espera > 72 h |
| **Rosa Arcilla / Carmesí** | `--color-error*` | `#fceceb` | `#c95b54` | `#8c2d27` | Alerta crítica SLA / cadena de frío (Art. II), urgencia `CRITICAL`, `REOPENED` |
| **Botón peligro** | `--color-danger*` | `#9e2f29` | `#7d221d` | `#ffffff` | Acción destructiva o cancelación supervisada |

Las paletas de insignias (`BADGE_URGENCY_PALETTE`, `BADGE_STATUS_PALETTE` y `AMBER_TECHNICAL_TOKENS` en `public/assets/js/utils/IncidentStatusPermissions.js`) y los *fallbacks* de `IncidentBadge.js` consumen exclusivamente `var(--color-...)`: ningún componente JavaScript declara ya literales hexadecimales para estos estados.

Los filos pastel de la tabla son decorativos; los bordes activos de controles y alertas usan tonos accesibles (>= 3:1): Ink Muted (`#5e6776`) en `.vg-input`, `.vg-select`, `.vg-textarea` y `.vg-btn-secondary`; Primary (`#3e5673`) en el borde activo de la barra lateral; y Warning Text (`#785525`) en el banner de espera prolongada, la insignia de pausa y los botones de aviso (`vg-btn-warning` y `vg-btn-warning-soft`).

### Paleta de gráficas y visualización de datos (`--color-chart-*`, M45)

Los tonos pastel de fondo de tarjetas e insignias son demasiado claros para barras o líneas de datos. `design-tokens.css` declara 7 tokens dedicados `--color-chart-*` en la misma gama editorial empolvada de «Estudio Cálido», todos por encima del umbral WCAG 1.4.11 (`>= 3,0:1`) tanto sobre tarjetas blancas (`#ffffff`) como sobre el lienzo cálido (`#f8f7f5`). Son la fuente única de verdad: ningún archivo JavaScript de gráficas o mapas declara colores hex de respaldo.

| Token | Valor | vs `#ffffff` | vs `#f8f7f5` | Uso semántico |
| :--- | :--- | :---: | :---: | :--- |
| `--color-chart-slate` | `#4d6889` | 5,74:1 | 5,36:1 | Serie primaria, barras *vital few* Pareto, déficit/stockout BI, incidencias ordinarias en el Mapa |
| `--color-chart-sage` | `#557a61` | 4,84:1 | 4,52:1 | Serie positiva / rentabilidad, cumplimiento preventivo en el Mapa |
| `--color-chart-ochre` | `#a67432` | 4,07:1 | 3,80:1 | Merma comercial, caducidad, paradas sin asignar en el Mapa |
| `--color-chart-lavender` | `#6f628c` | 5,52:1 | 5,16:1 | Serie categórica secundaria / desglose auxiliar |
| `--color-chart-crimson` | `#a83c35` | 6,24:1 | 5,83:1 | **Art. II:** merma térmica APPCC, déficit vampiro (`< 0`), línea umbral 80/20, críticas en el Mapa |
| `--color-chart-neutral` | `#858d99` | 3,35:1 | 3,13:1 | Barras *trivial many* Pareto, serie comparativa secundaria neutra |
| `--color-chart-line` | `#2f3947` | 11,69:1 | 10,91:1 | Línea de `% acumulado` en Pareto y trazos de referencia de alta legibilidad |

El carmesí de gráficas (`--color-chart-crimson`) se reserva a la seguridad alimentaria del Artículo II, al déficit negativo y al umbral 80/20; el resto de series usan pizarra, salvia, ocre, lavanda o neutro. `ChartTheme.js` lee estos tokens vía `getComputedStyle` y `WcagContrastTest.mjs` (Grupo 7) verifica su contraste.

## Tipografía

- **DM Sans** (`--font-display`) para titulares y cifras de visualización: escala display `48 / 40 / 32 / 24px` con peso 600 y tracking ligeramente negativo.
- **Inter** (`--font-body`) para cuerpo, etiquetas, botones y navegación: `20 / 18 / 16 / 14 / 12px`.
- Las cifras de KPIs, tiempos SLA, contadores y códigos de ticket usan `font-variant-numeric: tabular-nums` para alinear dígitos entre filas.
- La importación de ambas familias se mantiene mediante `@import` de Google Fonts en `public/assets/css/design-tokens.css`, sin librerías ni paquetes locales.

## Radios, espaciado y elevación

- `--radius-card: 12px`: tarjetas, paneles, modales y cajas KPI.
- `--radius-interactive: 8px`: botones, inputs, selectores e ítems de barra lateral.
- `--radius-badge: 6px`: insignias de estado y píldoras.
- `--radius-sm: 8px`, `--radius-xs: 4px`, `--radius-full: 9999px`: escalas heredadas para compatibilidad con superficies de oleadas futuras.
- Escala de espaciado base 8px: `6 / 8 / 12 / 20 / 24 / 32 / 40 / 48px`.
- Sombras: `--shadow-card: 0 1px 2px rgba(31, 36, 45, 0.04)`, `--shadow-card-hover: 0 4px 12px rgba(31, 36, 45, 0.06)` y `--shadow-modal: 0 16px 36px rgba(31, 36, 45, 0.14)`. En reposo manda el borde hairline, no la sombra.

## Componentes base

**Tarjetas (`.vg-card`)** — fondo `--color-surface-card`, borde `1px solid var(--color-hairline)`, radio `--radius-card`, sombra sutil que se realza en hover.

**Insignias (`.vg-badge`)** — radio `--radius-badge`, tipografía Inter 12px/600 y parejas pastel por urgencia y estado definidas arriba. `IncidentBadge.js` conserva su radio de 6px y sus *fallbacks* neutros con `--color-surface-1`, `--color-ink-secondary` y `--color-hairline`.

**Controles de formulario (`.vg-input`, `.vg-select`, `.vg-textarea`)** — fondo blanco, borde `--color-ink-muted` (>= 3:1 sobre blanco), radio `--radius-interactive` y foco con borde `--color-primary` más halo `--color-primary-subtle`.

**Banners (`.vg-alert`)** — contrato de color de tres piezas (fondo pastel, borde y texto de la misma familia); nunca reutilizan variantes de acción. El banner de espera prolongada y la insignia de pausa usan borde `--color-warning-text` (>= 3:1 sobre `--color-warning-bg`).

### Escalera de botones `.vg-btn` (aplicación VendGuard)

Cada botón de VendGuard lee su caja de una única escalera declarada en `public/assets/css/design-tokens.css`; no repite altura, relleno ni cuerpo en un `style` en línea:

- `vg-btn-sm` — 30px de alto, etiqueta de 12px, relleno horizontal de 10px y 4px de separación icono-etiqueta. Acción de fila de tabla y chip de filtro.
- `vg-btn` (sin modificador) — 36px, etiqueta de 14px, relleno de 12px y 6px de separación. Control estándar de barra de acciones y diálogos.
- `vg-btn-lg` — 40px mínimo, etiqueta de 16px y relleno de 20px. Acción principal a ancho completo, como el envío de acceso.

Los tonos se declaran como variantes y se leen de los tokens semánticos:

- Canónicos: `vg-btn-primary`, `vg-btn-secondary`, `vg-btn-danger` y `vg-btn-warning`.
- Tintes suaves: `vg-btn-neutral`, `vg-btn-info-soft`, `vg-btn-success-soft`, `vg-btn-warning-soft` y `vg-btn-danger-soft` (fondo pastel, texto accesible y borde de la versión clara; un tinte nunca usa como borde el color pleno; `vg-btn-warning-soft` declara `--color-warning-text` en reposo y hover para superar 3:1).
- Contorno y fantasma: `vg-btn-primary-outline` y `vg-btn-ghost` con sus modificadores `vg-btn-ghost-danger`, `vg-btn-ghost-success`, `vg-btn-ghost-muted` e `vg-btn-ghost-inverse` (este último sobre cabeceras oscuras).

**Lectura frente a acción.** El ámbar de arena es, ante todo, un color de *lectura* (chip de SLA pausado, borde de fila en pausa, banner de espera prolongada). Solo llega a un botón cuando el botón es el paso cauteloso: `vg-btn-warning-soft` abre la cola de expedientes en espera de sede y `vg-btn-warning` viste los commits cautelosos. Las acciones destructivas usan `vg-btn-danger` o `vg-btn-danger-soft`, nunca ámbar.

**Una sola vocabulario, no dos.** La antigua paleta heredada `.btn`, `.btn-primary`, `.btn-outline-*`, `.btn-sm`, `.btn-group`, `.btn-close`, `.btn-link` y `.qr-btn-block` permanece retirada del frontend y de las hojas; `LegacyButtonPaletteRetirementTest` impide su regreso.

**Geometría complementaria.** Cuatro componentes comparten la misma geometría: `vg-btn-icon` (cuadrado, sin relleno horizontal), `vg-btn-close` (glifo único de cierre para diálogos y avisos descartables), `vg-btn-tab` / `vg-btn-tab-active` (pestaña interna subrayada) y `vg-chip` / `vg-chip-danger` (contador que se lee como la ficha KPI contigua).

**Grupos de acciones (`vg-action-group` / `vg-row-actions`).** Todo grupo de botones de fila, barra o pestaña envuelve sus controles (`flex-wrap: wrap`, `max-width: 100%`) y cada botón conserva su ancho natural en una sola línea (`flex-shrink: 0`, `white-space: nowrap`). Una fila nunca depende de tener pocos controles.

### Primitivas de paridad de subpestañas (M45)

`styles.css` define un conjunto sobrio de clases reutilizables para las subpestañas internas y los modales de Coordinación, sin rediseñar el layout y con todos los valores tomados de los tokens:

- **Cabecera de subpestaña** — `.vg-subtab-header` es una fila flex que envuelve (`justify-content: space-between`, `align-items: flex-start`, `gap: var(--spacing-md)`, `margin-bottom: var(--spacing-base)`). `.vg-subtab-title` usa DM Sans 18px/600 en `--color-ink` con icono `<VgIcon>` alineado; `.vg-subtab-subtitle` usa Inter 14px en `--color-ink-secondary`; `.vg-subtab-actions` agrupa controles con `flex-wrap: wrap` y `gap: var(--spacing-sm)`.
- **Tabla secundaria** — `.vg-table-wrap` aporta el contenedor con scroll horizontal, borde hairline, radio `--radius-card` y fondo `--color-surface-card`. `.vg-table` ocupa el 100 %, colapsa bordes, pinta la cabecera en `--color-surface-1`, separa filas con divisores horizontales hairline (sin rejillas verticales) y realza la fila en hover con `--color-canvas`. `.vg-num` aplica `font-variant-numeric: tabular-nums` y `white-space: nowrap` a importes, porcentajes, contadores y códigos.
- **Estado vacío** — `.vg-empty-state` centra el contenido sobre `--color-surface-card` con borde discontinuo `--color-hairline-soft` y radio `--radius-card`. Sus piezas son `.vg-empty-state__icon` (icono `--color-ink-muted` sobre `--color-surface-1`, radio `--radius-interactive`), `.vg-empty-state__title` (DM Sans 18px en `--color-ink`), `.vg-empty-state__desc` (Inter 14px en `--color-ink-secondary`, ancho máximo 52ch) y `.vg-empty-state__action` (acciones agrupadas y centradas).
- **Nota inline y sección de modal** — `.vg-inline-note` es una caja informativa sobre `--color-surface-1` con borde hairline; `.vg-modal-section` agrupa contenido de modal sobre `--color-surface-card` con borde hairline. Ambas usan radio `--radius-card` y texto Inter 14px.

Estas primitivas conviven con las guardas `.vg-triage-*` (Triaje y Avisos) y `.vg-action-group` / `.vg-row-actions` sin modificarlas.

## Iconografía y accesibilidad

- La UI de Coordinación en el alcance del Módulo 44 sustituye emojis por iconos SVG lineales nativos (`public/assets/js/components/VgIcon.js`, `viewBox="0 0 24 24"`, `stroke="currentColor"`, `stroke-width="1.5"`, `aria-hidden="true"`) en tamaños `sm` 15px, `md` 18px y `lg` 20px.
- Contraste WCAG 2.1 AA: todo texto operativo sobre fondo claro o pastel alcanza >= 4,5:1; bordes activos e iconos informativos, >= 3:1. La suite `WcagContrastTest.mjs` resuelve los tokens `var(--color-*)` contra `design-tokens.css` y mide cada pareja de texto y los bordes activos (Grupo 6, >= 3:1).
- Foco visible (`:focus-visible`), estado nunca comunicado solo por color y respeto a `prefers-reduced-motion: reduce` con transiciones de 150–200ms.
- Objetivos táctiles de 44px en móvil y ausencia de desplazamiento horizontal de página en `1440×900`, `1280×720`, `768×1024` y `360×800`.

## Hacer y no hacer

- **Haz** que todo color y radio entre por `var(--color-...)` / `var(--radius-...)` desde `design-tokens.css`.
- **Haz** que un grupo de acciones envuelva sus botones con `vg-action-group` o `vg-row-actions`.
- **Haz** que la alerta sanitaria de frío use el carmesí de alto contraste y mantenga su prominencia en cualquier tema claro.
- **No** dejes que un botón declare su propia caja o un literal hexadecimal en línea; la geometría sale de los tokens `--control-*` y el color de una variante.
- **No** uses el carmesí de alerta para decoración ni para acciones no destructivas.
- **No** introduzcas dependencias externas, librerías de iconos por CDN, paso de compilación ni emojis en las plantillas de Coordinación del alcance M44.
- **No** añadas píldoras ni radios de 16px: la escala es 12px tarjetas, 8px controles y 6px insignias.

## Ámbito por oleadas

El Módulo 44 (Oleada 1) implanta «Estudio Cálido» como sistema base unificado y rediseña la consola de Coordinación. Las vistas de *Portal de Sede*, *Técnico de Ruta*, *Reponedor* y páginas públicas heredan pasivamente los tokens CSS sin cambiar su estructura (Oleadas 2–5). Las tres hojas de impresión A4 (`qr-print.css`, `metrics-print.css`, `service-sheet.css`) permanecen intactas en blanco técnico para papel. La sub-oleada M45 ya está completada: se implantaron y certificaron el barrido interno de emojis de los 32 subcomponentes de Coordinación, la migración a tokens y `<VgIcon>` y las series de `Chart.js` con `ChartTheme.js`.

La Oleada 2 (M46) cierra la implementación de diseño «Estudio Cálido» del Portal de Sede B2B en sus Bloques 1–3 (T-M46-01..T-M46-07): las 12 superficies exclusivas del Portal (`LocationPortalView.js`, `MachineCard.js`, `SiteSanitaryStatusTab.js`, `SanitaryCertificateModal.js`, `SiteGlobalCertificateModal.js`, `IncidentReportModal.js`, `ImagePreview.js`, `ReopenTicketModal.js`, `LocationRefundsTab.js`, `LocationServiceHistoryTab.js`, `SiteMonthlySlaReportModal.js` y `SatisfactionSurveyModal.js`; `PendingInfoPauseModal.js` queda excluido explícitamente por `QA-14`) quedan en `0` literales hex y `0` emojis ejecutables, con primitivas M45, `<VgIcon>`, tokens de `design-tokens.css` y la guarda automática `tests/unit/LocationPortalZeroEmojiGuardTest.mjs` (12 archivos exclusivos, sin consumo de `.icon` ni `MACHINE_TYPE_ICONS`). El trinquete `tests/unit/DesignTokenDebtRatchetTest.mjs` congela `CEILING <= 531` para la deuda cromática global del frontend. La impresión A4 mantiene intactas `service-sheet.css`, `qr-print.css` y `metrics-print.css` (`QA-11`) y añade en `styles.css` la regla `@media print` de `.vg-cert-printable-container`; la certificación Chromium multi-viewport y la batería global se completan en `T-M46-08` y `T-M46-09`.

La Oleada 3 (M47) implanta el rediseño mobile-first «Estudio Cálido» del Técnico de Ruta en sus 17 archivos activos (T-M47-01..T-M47-08): las superficies técnicas quedan en `0` literales hex y `0` emojis ejecutables con `<VgIcon>` y la guarda automática `tests/unit/TechnicianMobileZeroEmojiGuardTest.mjs` (17 archivos activos, incluidas `PendingInfoPauseModal.js` y `OfflineSyncTrayModal.js`), mientras el trinquete `tests/unit/DesignTokenDebtRatchetTest.mjs` congela `CEILING <= 48` para la deuda cromática global del frontend. La experiencia móvil se organiza como un shell de una mano con cabecera compacta de turno y red, barra inferior fija `< 768 px` de cuatro destinos (`Averías`, `Preventivo`, `Furgoneta` y `Más`) que pasa a barra superior en pantallas anchas, sección destacada «En curso ahora» para paradas `IN_PROGRESS` sin alterar el orden de dominio, banner sanitario Art. II siempre visible, tarjeta de parada podada en tres zonas, tira offline `44 px` de una línea con `<VgIcon>` y hojas móviles `92dvh` con pie pegado, inputs `>= 16 px`, protección de borrador sucio (`!isDirty`) en formularios y cierre inmediato en hojas de consulta. La impresión A4 mantiene intactas `service-sheet.css`, `qr-print.css` y `metrics-print.css`; la certificación Chromium multi-viewport y la batería global se completan en `T-M47-09` y `T-M47-10`.

La Oleada 4 (M48) implanta el rediseño mobile-first «Estudio Cálido» del Reponedor de Ruta en sus 2 archivos activos (`RestockerRouteView.js` y `RestockerRouteMapModal.js`) durante T-M48-01..T-M48-06: ambos quedan en `0` literales hex y `0` emojis UI ejecutables (todos los iconos entran por `<VgIcon>` y se conserva el `©` legal de atribución OpenStreetMap), vigilados por la guarda automática `tests/unit/RestockerMobileZeroEmojiGuardTest.mjs`, mientras el trinquete `tests/unit/DesignTokenDebtRatchetTest.mjs` congela `CEILING <= 48` para la deuda cromática global del frontend. El shell `.vg-restock-shell` organiza la operación con una cabecera compacta `~62 px` de turno y offline unificada, avisos Art. II transversales por encima de las 4 pestañas (`K3`), barra inferior fija `< 768 px` de cuatro destinos (`Ruta`, `Furgoneta`, `L1 / Máquinas` y `Más`) que pasa a barra superior en pantallas anchas, *bottom sheets* contextuales excluyentes (`••• Más`, `Turno` y `Sincronización sin conexión` tolerante a fallos parciales), 11 hojas inline `.vg-restock-modal-sheet` `92dvh` con escala `z-index` `60 < 80 < 90 < 95..98`, pila `Escape` LIFO, pie pegado, inputs `>= 16 px`, protección de borrador sucio (`is*Dirty`) y asistente de Visita In Situ Opción A (filtro `Todos` / «Con alerta / vacíos (N)», copy humano térmico preservando `'ABORTED_THERMAL_BREACH'`). `RestockerRouteMapModal.js` alinea sus marcadores y leyenda con `--color-chart-*` y adopta hoja móvil `92dvh`. La impresión A4 mantiene intactas `service-sheet.css`, `qr-print.css` y `metrics-print.css`; la certificación Chromium multi-viewport y la batería global se completan en `T-M48-07` y `T-M48-08`.

La Oleada 5 (M49) implanta el rediseño ciudadano «Estudio Cálido» de las vistas públicas QR + Tracking en sus 6 archivos públicos (`QrReportView.js`, `QrRefundRequestBlock.js`, `QrSanitaryQuarantineModal.js`, `QrSeasonalPauseNotice.js`, `QrInactiveMachineNotice.js` y `PublicRefundTrackingView.js`) durante T-M49-01..T-M49-07: los 6 archivos públicos quedan en `0` emojis UI ejecutables y `0` literales hex (todos los iconos entran por `<VgIcon>` sobre el catálogo congelado de `VgIcon.js` con sus `66` iconos, y se conserva el `©` legal del pie), vigilados por la guarda automática `tests/unit/PublicViewsZeroEmojiGuardTest.mjs` (que también veta el consumo de `.icon`/`MACHINE_TYPE_ICONS`), mientras el trinquete `tests/unit/DesignTokenDebtRatchetTest.mjs` congela `CEILING <= 1`. Las superficies se unifican bajo la cáscara pública `.vg-public-shell` (`max-width: 560px`, cabecera sticky de `52 px` con `shield-check`, `VendGuard` e insignia, pie discreto con `©`) y primitivas `.vg-public-*` de `design-tokens.css`, con la timeline vertical `.vg-public-timeline` cuyos nodos `pending`/`skipped` usan borde `--color-ink-muted` (`>= 3:1`, `QA-16`). La jerarquía ciudadana es «Acción Primero» en el Tracking (PIN de recogida en Salvia y rectificación de datos de pago en Arena antes del resumen), con recarga no destructiva (`Q3`), insignias pastel por estado, `watch(token)` y limpieza de temporizadores (`QA-17`), *skeleton* solo en carga inicial y blindaje Art. V.4 (sin `refund.iban` ni `refund.bizum_phone`). La impresión A4 mantiene intactas `service-sheet.css`, `qr-print.css` y `metrics-print.css`; la certificación Chromium multi-viewport y la batería global se completan en `T-M49-07`.

La Oleada 6 (M50) cierra la consolidación transversal «Estudio Cálido» durante T-M50-01..T-M50-07: `public/sw.js` sube a `vendguard-app-shell-v50`, `design-tokens.css` y `styles.css` quedan con `0` hex fuera de `:root`, el fallback de error de `public/index.html` viste el carmesí «Estudio Cálido», `OperationalZoneManagementTab.js` fija `DEFAULT_ZONE_COLOR = '#3e5673'` y el trinquete `tests/unit/DesignTokenDebtRatchetTest.mjs` congela `CEILING = 1` (único literal hex JS permitido: `DEFAULT_ZONE_COLOR`), `0` hex fuera de `:root` en CSS y la ausencia de rojos Tailwind en `public/index.html`, sincronizado con `specs/technical/auditoria_arquitectura_triage.md` §6 (`QA-8`). Los emojis compartidos salen de `ConnectionStateBanner.js` (con `<VgIcon>`) y `OfflineStorage.js`, y la guarda global `tests/unit/GlobalUiZeroEmojiGuardTest.mjs` certifica `0` emojis UI en `app.js`, las vistas, los componentes y `OfflineStorage.js` (solo se excluye el `©` legal y quedan fuera las tablas `.icon`/`MACHINE_TYPE_ICONS` legadas de `PreventiveLabels.js` e `IncidentStatusPermissions.js`). La cáscara `app.js` usa `.vg-profile-tab-btn` sin geometría inline, flash toast accesible (`role` + `.vg-btn-close`) y un único `<main>` por vista; las vistas ganan `aria-label` en sus filtros, un `<h1>` por superficie y `<h3>` en `MachineCard.js` (fin del salto `h2 → h4`); y `:focus-visible`, `prefers-reduced-motion` consolidado, ergonomía móvil `16px`/`44px` y `@media print` con `body` blanco completan la accesibilidad WCAG 2.1 AA sin tocar `qr-print.css`, `metrics-print.css` ni `service-sheet.css`.
