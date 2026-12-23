# CONTRATO TÉCNICO: REDISEÑO CIUDADANO «ESTUDIO CÁLIDO» DE VISTAS PÚBLICAS (MÓDULO 49)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)  
**Módulo:** 49 · Rediseño Editorial Mobile-First «Estudio Cálido» de Vistas Públicas Ciudadanas (Oleada 5)  
**Especificación Funcional:** [`specs/49-ui-redesign-estudio-calido-public-views/spec.md`](../49-ui-redesign-estudio-calido-public-views/spec.md)  
**Versión:** 1.2 · Cierre Integral de Desambiguación (`Q1`–`Q6`) y Auditoría QA Profunda (`QA-1`–`QA-17`, `K1`–`K3`) — Aprobada por el Product Owner (2026-12-21 · Puerta SDD Fase 2 superada)  
**Fecha:** Diciembre 2026  

---

## 1. Arquitectura CSS y Cáscara Pública Unificada (`design-tokens.css`)

Se sustituyen los hex residuales (`#ffffff`, sombras `rgba(0,0,0,...)`, `@keyframes qr-pulse` naranja) en la sección §13 de `public/assets/css/design-tokens.css` y se incorporan las primitivas compartidas `.vg-public-*`. **Prohibición estricta (`QA-2`):** ningún selector ni clase puede coincidir con `/\.(qr-)?btn(?:-[A-Za-z0-9_-]+)?/` (`LegacyButtonPaletteRetirementTest.mjs`). **Radio de explosión CSS (`QA-12`):** `.qr-card`, `.qr-card-center` y `.qr-spinner` **permanecen declarados** (migrando solo sus colores a tokens) porque `QrLabelModal.js` (L289–290) y `QrBatchPrintView.js` (L126–137), fuera de M49, los consumen.

### 1.1. Primitivas `.vg-public-*`

| Clase | Contrato Visual y Responsivo |
| :--- | :--- |
| `.vg-public-shell` | `min-height: 100vh; display: flex; flex-direction: column; background: var(--color-canvas); color: var(--color-ink); font-family: var(--font-body);` |
| `.vg-public-header` | `position: sticky; top: 0; z-index: 100; background: var(--color-surface-card); border-bottom: 1px solid var(--color-hairline); min-height: 52px;` con `.vg-public-header__inner` (`max-width: 560px; margin: 0 auto; padding: 8px 16px; display: flex; align-items: center; gap: 8px;`). Marca en `DM Sans` + icono `<VgIcon name="shield-check" size="md" />` + insignia `.vg-badge` (`Asistencia QR` / `Seguimiento`). |
| `.vg-public-main` | `flex: 1; width: 100%; max-width: 560px; margin: 0 auto; padding: 16px; display: flex; flex-direction: column; gap: 16px; box-sizing: border-box;` |
| `.vg-public-footer` | `background: var(--color-surface-card); border-top: 1px solid var(--color-hairline); padding: 16px; text-align: center; font-size: 12px; color: var(--color-ink-muted);` (conserva `©`). |
| `.vg-public-card` | `background: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 20px; box-shadow: var(--shadow-card);` |
| `.vg-public-icon-badge` | Contenedor circular `56px × 56px` (solo para estado protagonista de tarjetas bloqueantes/confirmación) con variantes `--error`, `--info`, `--warning`, `--success`. |
| `.vg-public-skeleton` / `.vg-public-skeleton-line` | Bloques de carga que imitan la altura real de tarjeta/resumen/timeline usando `--color-surface-1` y animación sutil de opacidad desactivada en `@media (prefers-reduced-motion: reduce)`. |
| `.vg-public-spinner` | Sustituye a `.qr-btn-spinner` (`QA-2`): `16px × 16px`, `border: 2px solid`, `border-radius: 50%`, animación pausada en `prefers-reduced-motion`. |
| `.vg-public-radio-group` / `.vg-public-radio-option` | Lista vertical `1` columna (`gap: 8px`). Cada fila: `min-height: 44px; padding: 10px 12px; border: 1px solid var(--color-ink-muted); border-radius: var(--radius-interactive); background: var(--color-surface-card); display: flex; align-items: center; gap: 10px; touch-action: manipulation;`. Estado seleccionado: `border-color: var(--color-primary); background: var(--color-primary-subtle); color: var(--color-primary-dark);`. |
| `.vg-public-method-group` / `.vg-public-method-option` | Opciones táctiles (`min-height: 44px`, `flex-wrap: wrap` o stack limpio en `360px`) para el método de devolución dentro de `QrRefundRequestBlock.js`. |
| `.vg-public-pin-display` | `font-family: var(--font-display); font-size: 36px; font-weight: 600; letter-spacing: 0.24em; font-variant-numeric: tabular-nums;` sobre caja de borde discontinuo accesible. |
| `.vg-public-timeline` | Lista ordenada con rail vertical `2px` (`--color-hairline-soft`), nodos `28px × 28px` con `<VgIcon>`, variantes `complete` (`--color-primary`), `current` (`--color-primary-subtle` + anillo), `pending` (`--color-surface-card` + borde `--color-ink-muted` `>= 3:1`, `QA-16`), **`skipped`** (`--color-surface-1` + borde discontinuo/sólido `--color-ink-muted` + texto `--color-ink-muted`, sin check, `A1`) y **`rejected`** (`--color-error-bg` + borde `--color-error-border` + texto `--color-error-text`). |
| Inputs móviles | Todos los `.vg-input`, `.vg-select`, `.vg-textarea` dentro de `.vg-public-shell` garantizan `font-size: 16px` en `<= 767px`, `min-height: 44px`, `border: 1px solid var(--color-ink-muted)` (`>= 3:1` WCAG 1.4.11) y `touch-action: manipulation`. |

### 1.2. Respeto a `prefers-reduced-motion`

```css
@media (prefers-reduced-motion: reduce) {
  .qr-indicator-pulse,
  .vg-public-skeleton-line,
  .vg-public-spinner {
    animation: none;
  }
}
```

Además, `@keyframes qr-pulse` reemplaza el `rgba(249, 115, 22, ...)` heredado por un anillo derivado de `var(--color-warning-text)` / `opacity` sin literales hex.

---

## 2. Catálogo de Iconos (`VgIcon.js` congelado en `66` iconos — `QA-11`)

Ningún componente público añade iconos nuevos ni consume `.icon` / `MACHINE_TYPE_ICONS`. Todos los iconos existen ya en `public/assets/js/components/VgIcon.js`:

| Archivo | Emoji / Glifo Retirado | Icono `<VgIcon>` Asignado |
| :--- | :--- | :--- |
| `QrReportView.js` | `🛡️` (marca cabecera) | `shield-check` |
| `QrReportView.js` | `ℹ️` (confirmación unificada) | `info` |
| `QrReportView.js` | `✅` (confirmación éxito / comentario enviado) | `check-circle` |
| `QrReportView.js` | `🙏` (nota agradecimiento) | `check` (o texto limpio sin pictograma) |
| `QrReportView.js` | `⚠️` (banner Art. II / `NOT_FOUND`) | `alert-triangle` |
| `QrReportView.js` | `📞` (soporte telefónico) | `phone` |
| `QrReportView.js` | `🔒` (máquina bloqueada) | `lock` |
| `QrReportView.js` | `📍` (ubicación) | `map-pin` |
| `QrReportView.js` | `💬` (comentario adicional) | `message-square` |
| `QrReportView.js` | `🔄` (solicitar reapertura 48 h) | `rotate-ccw` |
| `QrReportView.js` | `🚀` (enviar reporte) | `check` (o sin icono decorativo) |
| `QrReportView.js` | `cat.icon` (`❄️`, `💳`, `⚠️`, `🔌`, `📝`) | `cat.vgIcon` (`snowflake`, `coins`, `alert-triangle`, `zap`, `pencil`) |
| `QrReportView.js` | Chip tipo de máquina | `MACHINE_TYPE_VG_ICONS[machine.machine_type]` (`coffee`, `cup-soda`, `package`, `snowflake`, `layout-grid`) |
| `QrReportView.js` | Adjuntar / quitar foto | `camera` / `trash` |
| `QrReportView.js` | Copiar PIN | `clipboard` → `check` |
| `QrSanitaryQuarantineModal.js` | `🛑` (cabecera cuarentena) | `ban` |
| `QrSanitaryQuarantineModal.js` | `🌡️` (riesgo térmico Art. II) | `thermometer` |
| `QrSanitaryQuarantineModal.js` | `⛔` (bloqueo dispensación) | `alert-triangle` |
| `QrSanitaryQuarantineModal.js` | `📍` (ubicación) | `map-pin` |
| `QrSeasonalPauseNotice.js` | `🏖️` (pausa estacional) | `calendar-off` |
| `QrSeasonalPauseNotice.js` | `📍` (ubicación) | `map-pin` |
| `QrInactiveMachineNotice.js` | `⏸️` (fuera de servicio) | `pause-circle` |
| `QrInactiveMachineNotice.js` | `📍` (ubicación) | `map-pin` |
| `QrInactiveMachineNotice.js` | `ℹ️` (aviso servicio) | `info` |
| `QrInactiveMachineNotice.js` | `🔒` (bloqueo reporte) | `lock` |
| `QrInactiveMachineNotice.js` | `📞` (teléfono asistencia) | `phone` |
| `PublicRefundTrackingView.js` | `✓` literal (timeline U+2713) | `check` (completado) / `x-circle` (`REJECTED`) |
| `PublicRefundTrackingView.js` | Metadatos y privacidad | `package`, `map-pin`, `lock`, `clipboard`, `mail`, `shield-check` |

*Exclusión legal:* `©` (U+00A9) en el pie de página es símbolo legal permitido.

---

## 3. Contratos por Componente (6 archivos activos)

### 3.1. `public/assets/js/views/QrReportView.js`
- **Componentes registrados:** añade `VgIcon` manteniendo `QrInactiveMachineNotice`, `QrRefundRequestBlock`, `QrSanitaryQuarantineModal`, `QrSeasonalPauseNotice`.
- **Imports:** importa `MACHINE_TYPE_VG_ICONS` desde `../utils/IncidentStatusPermissions.js` junto a `INCIDENT_CATEGORIES`, `INCIDENT_STATUSES`.
- **Datos nuevos:** `photoError: ''`, `pinCopied: false`, `pinCopyFeedback: ''`, `pinCopyError: false`, `pinCopyTimer: null`.
- **Resolución de máquina y distinción `LOAD_ERROR` vs `NOT_FOUND` (`Q2`):**
  ```js
  const isTransientError = Boolean(
    err && (
      err.status === 0
      || Number(err.status) >= 500
      || err.code === 'REQUEST_TIMEOUT'
      || err.code === 'NETWORK_ERROR'
    )
  );
  this.statusMode = isTransientError ? 'LOAD_ERROR' : 'NOT_FOUND';
  ```
  - `NOT_FOUND`: URL sin código, respuesta `404`, o `Error` genérico sin `status` (compatibilidad con `QrReportViewTest.mjs` Caso 5).
  - `LOAD_ERROR`: título *«No pudimos conectar con el servicio»*, mensaje descriptivo y CTA primario **`Reintentar`** (`resolveMachine()`); salida `goHome()` como `vg-btn-secondary`.
- **Carga (`loading`):** renderiza `.vg-public-skeleton` imitando ficha de máquina + tarjeta principal (`data-testid="loading-state"`).
- **Chip de máquina (`data-testid="machine-locked-chip"`):** muestra `MACHINE_TYPE_VG_ICONS[machine.machine_type] || 'package'`, código `tabular-nums`, modelo, sede con `<VgIcon name="map-pin" size="sm" />` y estado `<VgIcon name="lock" size="sm" /> Bloqueada en selección` (`QA-4`).
- **Selector de categoría (`QA-13`, `A3`):** `<fieldset role="radiogroup" id="category-select" data-testid="category-select">` con `<legend>` visible (`Tipo de problema *`) y 5 filas `<label class="vg-public-radio-option">`, cada una conteniendo un `<input type="radio" name="incident-category" :value="cat.value" v-model="category" class="sr-only" />` (nunca `v-model` en el contenedor ni `<label for="category-select">`) con anillo visible en `:focus-within`, `<VgIcon :name="cat.vgIcon" />` y, cuando `isPerishable && cat.value === 'TEMPERATURE_COLD'`, la insignia carmesí sutil **`Prioridad sanitaria`** (`A3`).
- **Validación de fotografía (`handlePhotoChange` / `clearPhoto` / `beforeUnmount`, `QA-17`):**
  - Helper `revokePhotoPreview()`: revoca `URL.revokeObjectURL(this.photoPreviewUrl)` antes de crear una nueva vista previa, al invalidar, en `clearPhoto()` y en `beforeUnmount()`.
  - Tamaño `> 5 * 1024 * 1024`: fija `this.photoError = 'La fotografía no debe superar los 5 MB de tamaño.'`, limpia `event.target.value`, llama a `revokePhotoPreview()` y retorna **sin** llamar a `window.alert()`.
  - Tipo distinto de `image/jpeg`, `image/png`, `image/webp` (cuando `file.type` está presente): fija `this.photoError = 'Formato no válido. Usa JPG, PNG o WebP.'` y limpia.
  - `clearPhoto()`: ejecuta `revokePhotoPreview()`, limpia `photoFile`, `photoPreviewUrl`, `photoError` y el `<input type="file">`.
  - `beforeUnmount()`: ejecuta `revokePhotoPreview()` y `clearTimeout(this.pinCopyTimer)`.
  - Renderiza `photoError` con `role="alert"` y `aria-describedby` en el input de archivo.
- **Reutilización y precedencia de contacto (`Q1`, `QA-10`, `QA-14`):**
  - Helper `isEmailLike(value)`: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())` (compartido con `describeEmailError`).
  - Cuando `!refundRequested`: `<details class="vg-public-details">` plegado por defecto con `reporter-name`, `reporter-phone` y `reporter-email`.
  - Cuando `refundRequested`: **oculta** `reporter-name` y `reporter-phone` duplicados y deja visible directamente el campo opcional `reporter-email` con su aviso `'Tu correo no se publica.'` (estrictamente opt-in, RF-02.4).
  - En `submitReport()` (los campos visibles de devolución tienen precedencia total sobre cualquier valor previo oculto, `QA-14`):
    ```js
    const refundName = String(this.refundClaim?.contact_name || '').trim();
    const refundContact = String(this.refundClaim?.contact_phone || '').trim();
    const effectiveReporterName = this.refundRequested
      ? refundName
      : this.reporterName.trim();
    const effectiveReporterPhone = this.refundRequested
      ? (!this.isEmailLike(refundContact) ? refundContact : '')
      : this.reporterPhone.trim();
    ```
    Si el ciudadano introdujo un correo en `contact_phone`, `reporter_phone` viaja `null` y jamás se autorrellena `reporter_email`. Se mantienen idénticas las claves JSON/`FormData` (`reporter_name`, `reporter_phone`, `reporter_email`, y `...this.refundClaim`).
- **Confirmación (`data-testid="confirmation-card"`):**
  - Ticket en `tabular-nums` (`data-testid="ticket-code-badge"`).
  - Si `submittedTicket?.refund`: resguardo (`data-testid="refund-receipt-card"`) con PIN (`data-testid="refund-pickup-pin"`). El **único** botón de copia `Copiar PIN` (`Q5`, sin botón de copiar enlace) se renderiza **estrictamente bajo `v-if="submittedTicket.refund.pickup_pin"`** (`QA-17`, ausente en Bizum/IBAN) con `copyPickupPin()` (intenta `navigator.clipboard.writeText()`, fallback nativo `textarea` temporal + `document.execCommand('copy')`, y si ambos fallan muestra `pinCopyFeedback = 'No se pudo copiar; anota el PIN mostrado arriba'` anunciado vía `aria-live="polite"`; éxito muestra `'Copiado'` durante `~2 s`). Enlace `<a class="vg-btn vg-btn-lg vg-btn-primary w-100" data-testid="refund-tracking-link">Seguir mi devolución</a>` (**CTA primario**).
  - Salida `goHome()` (`Opción 1`): `<button type="button" class="vg-btn vg-btn-lg vg-btn-secondary w-100" @click="goHome">Ir a la portada de VendGuard</button>` (cuando no hay devolución, sigue siendo secundario/ghost discreto para no confundir al ciudadano con el login B2B).
- **`NOT_FOUND` y `LOAD_ERROR` (`Q2`):** en `LOAD_ERROR`, botón primario `Reintentar` (`resolveMachine()`); en `NOT_FOUND`, enlace `tel:` primario (si existe `location.contact_phone`); en ambos casos `goHome()` en `vg-btn-secondary` (*«Ir a la portada de VendGuard»*).
- **`ACTIVE_INCIDENT` & `UNDER_WARRANTY` (`Q4`, `A2`, `QA-17`):** migración completa a tokens y `<VgIcon>`, preservando `data-testid="active-incident-panel"`, `data-testid="btn-add-comment"` (con copy corregido a **«Aportar observación adicional»**), `data-testid="additional-comment-form"`, `data-testid="comment-reporter-email-input"`, `data-testid="comment-reporter-email-error"` y `data-testid="warranty-panel"`. Al pulsar `Cancelar` en el formulario de comentario (`cancelCommentForm()`), se limpia `submitError = ''` (`QA-17`). `UNDER_WARRANTY` conserva **`vg-btn-warning`** como paso cauteloso (`A2`). Sin bloque de devolución estructurada en `ACTIVE_INCIDENT` (*Non-Goal*).
- **Cero fuga de privacidad Art. V.4:** jamás referenciar `assigned_technician` ni `technician_phone`.

### 3.2. `public/assets/js/components/QrRefundRequestBlock.js`
- **Componentes registrados:** `VgIcon`.
- **API pública preservada:** exports `isValidBizumPhone`, `isValidSpanishIban`, `isValidRefundClaim`, `QrRefundRequestBlock`; props `hasPhysicalReception`, `disabled`, `modelValue`; emits `update:modelValue`, `validity-change`.
- **Estética «Estudio Cálido»:** contenedor `.vg-public-refund-block` sobre `--color-surface-1` con borde `--color-hairline` y radio `--radius-card` al desplegarse; checkbox `id="refund-request-toggle"` con fila táctil `>= 44px`; inputs `.vg-input` `>= 16px` con borde `--color-ink-muted`; `aria-describedby` en importe, Bizum e IBAN; **`aria-invalid`** preservado (`QrRefundRequestBlockTest.mjs` L100).
- **Selector táctil de método (`compensationMethod`, `QA-13`):** `<fieldset role="radiogroup" id="refund-compensation-method" data-testid="refund-compensation-method">` + `<legend>` con opciones `<label class="vg-public-method-option">` y `<input type="radio" name="refund-compensation-method" v-model="compensationMethod" :value="..." @change="publishClaim" class="sr-only" />` (`>= 44px`, `:focus-within` visible) para `EN_MANO_SEDE` (`v-if="hasPhysicalReception"`), `BIZUM` y `TRANSFERENCIA_BANCARIA`.

### 3.3. `public/assets/js/components/QrSanitaryQuarantineModal.js`
- **Deuda hex:** `24 → 0`. Todos los colores entran por `--color-error-bg`, `--color-error-border`, `--color-error-text`, `--color-surface-card`, `--color-surface-1`, `--color-hairline`, `--color-ink`, `--color-ink-secondary`, `--color-ink-muted`, `--color-primary-dark`.
- **Marcadores congelados (`QA-3`):**
  - `data-testid="quarantine-card"`
  - `'ALERTA SANITARIA · ARTÍCULO II'` con radio `--radius-badge` (`6px`, no `20px`)
  - Clase `qr-thermal-risk-chip` con `data-testid="quarantine-thermal-risk-badge"` y `{{ thermalRiskLabel }}`
  - Comentario literal `<!-- Alert Title -->` antes del `<h2>`
  - Textos regulatorios `Dispensación de productos y cobros bloqueados` y `No es necesario remitir un nuevo aviso` (`QA-5`)
- **Iconos:** `ban`, `thermometer`, `alert-triangle`, `map-pin`.
- **Botón de salida (`Opción 1`, `K3`):** `vg-btn vg-btn-lg vg-btn-secondary w-100` con texto *«Ir a la portada de VendGuard»* y `@click="handleGoHome"` (ratificación `K3`: salir no es acción destructiva, así que el carmesí queda reservado al `100 %` a la alerta sanitaria Art. II).

### 3.4. `public/assets/js/components/QrSeasonalPauseNotice.js`
- **Deuda hex:** `15 → 0`. Familia Azul Niebla (`--color-info-bg`, `--color-info-border`, `--color-info-text`) + `--color-surface-card`, `--color-hairline`, `--color-ink*`.
- **Iconos:** `calendar-off`, `map-pin`.
- **Radio badge:** `--radius-badge` (`6px`).
- **Textos preservados (`QA-5`):** `PAUSA ESTACIONAL VACACIONAL`, `No es necesario registrar avisos de avería`.
- **Botón de salida (`Opción 1`):** `vg-btn vg-btn-lg vg-btn-secondary w-100` (*«Ir a la portada de VendGuard»*) + `@click="handleGoHome"`.

### 3.5. `public/assets/js/components/QrInactiveMachineNotice.js`
- **Deuda hex:** `5 → 0`. Retira todas las clases Bootstrap muertas (`fw-bold`, `text-dark`, `d-flex`, `bg-light`, `alert alert-warning`, `badge bg-secondary`, `rounded`, `mb-*`, `mt-*`, `p-2`, `me-2`).
- **Badge de estado (`QA-6`):** `<span class="vg-badge vg-badge--warning">Inactiva</span>` (Arena Cálida `--color-warning-*`).
- **Iconos:** `pause-circle`, `map-pin`, `info`, `lock`, `phone`.
- **Jerarquía CTA (`Opción 1`):** si `effectivePhone` existe, `<a :href="'tel:' + effectivePhone" class="vg-btn vg-btn-lg vg-btn-primary w-100">Llamar a asistencia ({{ effectivePhone }})</a>`; `data-testid="btn-inactive-home"` pasa a `vg-btn vg-btn-lg vg-btn-secondary w-100` (*«Ir a la portada de VendGuard»*) manteniendo `@click="handleGoHome"`.

### 3.6. `public/assets/js/views/PublicRefundTrackingView.js`
- **Componentes registrados:** `VgIcon`.
- **Cáscara:** envuelto en `.vg-public-shell` con `.vg-public-header` (`VendGuard` + insignia `Seguimiento`), `.vg-public-main` (`560px`) y `.vg-public-footer` con `©`.
- **Datos nuevos (`Q3`, `Q5`):** `rectificationSubmitted: false`, `reloadErrorMessage: ''`, `pinCopied: false`, `pinCopyFeedback: ''`, `pinCopyError: false`, `pinCopyTimer: null`.
- **Limpieza y reactividad (`QA-17`):**
  - `watch: { token(next) { ... } }`: actualiza `trackingToken = next || ''`, reinicia `rectificationSubmitted = false`, `reloadErrorMessage = ''`, `successMessage = ''`, `errorMessage = ''`, `bizumPhone = ''`, `iban = ''` y llama a `loadTracking()`.
  - `beforeUnmount()`: ejecuta `clearTimeout(this.pinCopyTimer)`.
- **Recarga no destructiva (`Q3`):**
  - `loadTracking()` limpia `errorMessage` y `reloadErrorMessage`; si `!this.refund` activa `loading = true` (*skeleton*).
  - Tras `PATCH` exitoso en `submitRectification()`: establece `this.rectificationSubmitted = true`, fija `successMessage`, limpia inputs y llama a `loadTracking()`.
  - `canRectify` (computed) devuelve `this.refund?.status === 'PENDING_CONTACT' && this.refund?.can_rectify_data === true && !this.rectificationSubmitted`, manteniendo literal **`v-if="canRectify"`** en la plantilla (`PublicRefundTrackingViewTest.mjs` L148–150).
  - Si `loadTracking()` falla **cuando ya existe `this.refund`**, no borra `this.refund` ni oculta `successMessage`: fija `reloadErrorMessage` y ofrece botón inline **`Reintentar actualización`** (`loadTracking()`).
  - Sin *polling* automático (`Q6`).
- **Orden visual («Acción Primero»):**
  1. `loading && !refund`: `.vg-public-skeleton` (resumen + 4 pasos timeline).
  2. Error fatal (`errorMessage && !refund`): tarjeta `--color-error-*` con `<VgIcon name="alert-triangle" />` + botón primario `Volver a intentar`.
  3. **Ranura de acción (arriba del resumen):**
     - `v-if="showPickupPin"` (`data-testid="pickup-pin-card"`): familia Salvia (`--color-success-*`), `.vg-public-pin-display` (`tabular-nums`), botón `Copiar PIN` (`copyPickupPin()` con el mismo fallback `clipboard → textarea+execCommand → aviso inline` de §3.1, `Q5`) e importe disponible.
     - `v-if="canRectify"` (`aria-labelledby="rectification-title"`): familia Arena suave o superficie blanca con borde `--color-warning-text` (`>= 3:1`), inputs `.vg-input` (`>= 16px`, borde `--color-ink-muted` `>= 3:1`, `aria-describedby` y `aria-invalid`), botón primario `Actualizar datos`.
  4. **Tarjeta de resumen:** insignia pastel según `statusBadgeVariant` (sin eyebrow `ALL-CAPS`), `<h2>{{ refund.status_label }}</h2>`, importe `tabular-nums`, `refund.status_description`, metadatos con `<VgIcon>` (`package`, `map-pin`) y fechas.
  5. **Línea temporal (`class="tracking-timeline vg-public-timeline"`, `A1`, `QA-16`):** rail vertical `2px`, 4 pasos (`0..3`) con estados `complete | current | pending | skipped | rejected`. Los nodos `pending` y `skipped` usan borde `--color-ink-muted` (`>= 3:1` WCAG 1.4.11). Cuando `refund.status === 'REJECTED'`, se devuelven exactamente: `[0]` `complete`, `[1]` `complete`, `[2]` `{ id: 'processing', label: 'Tramitación no aplicable', state: 'skipped' }` (neutro sin check) y `[3]` `{ id: 'finished', label: 'Solicitud desestimada', state: 'rejected' }` (`<VgIcon name="x-circle" size="sm" />` en carmesí `--color-error-*`).
  6. Mensajes `successMessage` (`role="status"`) / `errorMessage` (`role="alert"`) y nota final `<VgIcon name="lock" size="sm" /> Tu enlace es personal. No compartas este localizador con otras personas.`
- **Mapeo de badges para los 8 `RefundStatus`:**
  - `PENDING_INSPECTION` → Azul Niebla (`--color-info-*`)
  - `DEPOSITED_AT_RECEPTION` → Salvia (`--color-success-*`)
  - `VERIFIED_PENDING_PAYMENT` → Azul Niebla (`--color-info-*`)
  - `REQUIRES_COORDINATOR_APPROVAL` → Lavanda (`--color-pastel-lavender-*`)
  - `PENDING_CONTACT` → Arena Cálida (`--color-warning-*`)
  - `PAID_DIGITAL` / `REFUNDED_IN_HAND` → Salvia (`--color-success-*`)
  - `REJECTED` → Rosa Arcilla / Carmesí (`--color-error-*`)
- **Blindaje Art. V.4:** ausencia absoluta de `refund.iban` y `refund.bizum_phone`.

---

## 4. Guardas, Trinquete de Deuda, Caché PWA y Matriz de Pruebas

| Artefacto | Cambio Planificado en SDD Fase 2/3 | Motivo / Ref. |
| :--- | :--- | :--- |
| `tests/unit/PublicViewsZeroEmojiGuardTest.mjs` | **Nuevo.** Escanea los 6 archivos públicos: `0` emojis (`\p{Extended_Pictographic}` y `[★✕✓✗✘]`, excluyendo `©`), `0` `.icon`/`MACHINE_TYPE_ICONS` y `0` literales hex; además valida la presencia del cierre M49 en `docs/design.md`. | `QA-9` |
| `tests/unit/DesignTokenDebtRatchetTest.mjs` | `CEILING = 48` → `CEILING = 1`. | `QA-8` |
| `specs/technical/auditoria_arquitectura_triage.md` §6 | Sincronizar cifra congelada `48` → `1`. | `QA-8` |
| `public/sw.js` + `10` suites SW (`QA-1`) | Subir `CACHE_NAME` a `'vendguard-app-shell-v49'` y actualizar literales en `OfflinePwaAssetsAndUiGuardTest.mjs`, `batch_recall_modals.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `restocker_route_view.test.mjs` (×2), `restocking_bi_tab.test.mjs`, `site_service_history_tab.test.mjs`, `unit_economics_bi_tab.test.mjs`, `eva_dts_offline_queue.test.mjs`, `N8nChatScopeTest.mjs`, `usage_wear_offline_queue.test.mjs`. | `QA-1` |
| `tests/unit/QrReportViewTest.php` | L68: `'🔒 Bloqueada en selección'` → verificación de `<VgIcon name="lock"` + `'Bloqueada en selección'`. | `QA-4` |
| `tests/unit/QrPreventiveScanTest.mjs` | L139 (`🛑` → `<VgIcon name="ban"`) y L185 (`🏖️` → `<VgIcon name="calendar-off"`). | `QA-5` |
| `tests/unit/QrInactiveMachineNoticeTest.mjs` | L117 (`'badge bg-secondary'` → `'vg-badge'`). | `QA-6` |
| `tests/unit/PublicRefundTrackingViewTest.mjs` | Añadir aserciones para `REJECTED` (`[2].state === 'skipped'`, `'Tramitación no aplicable'`, `[3].state === 'rejected'`, `'Solicitud desestimada'`, `A1`), orden «Acción Primero», recarga no destructiva post-rectificación (`Q3`), reseteo al cambiar `token` (`QA-17`), fallback de `copyPickupPin()` (`Q5`) y ausencia de `✓` literal. | `D4`, `A1`, `C4`, `Q3`, `Q5`, `QA-17` |
| `tests/unit/QrReportViewTest.mjs` | Añadir aserciones de precedencia y reutilización de `refundClaim.contact_name`/`contact_phone` sobre valores previos ocultos y exclusión de correo en `contact_phone` (`Q1`, `QA-14`), `LOAD_ERROR` vs `NOT_FOUND` (`Q2`), copy «Aportar observación adicional» y limpieza de `submitError` al cancelar (`Q4`, `QA-17`), error inline `photoError` (`> 5 MB`) y fallback de `copyPickupPin()` (`Q5`). | `D2`, `C1`–`C3`, `Q1`, `Q2`, `Q4`, `Q5`, `QA-10`, `QA-14`, `QA-17` |
| `tests/unit/PublicViewsEstudioCalidoLayoutBrowserTest.php` (+ runner `.mjs`) | **Nuevo.** Certificación Chromium headless en `360×800`, `768×1024`, `1280×720`, `1440×900` verificando: `0` errores JS, `0` desbordamiento horizontal, `0` emojis visibles en DOM, objetivos táctiles `>= 44px`, inputs `>= 16px` en `360×800`, contraste Art. II en cuarentena y «Acción Primero» visible en Tracking. | `D6`, `RNF-01`–`RNF-06` |
| `docs/design.md` | Añadir párrafo de cierre de la Oleada 5 (M49). | `D6` |
| `php tests/run_all.php` | Batería global al `100 %` en verde antes de abrir PR contra `new-design`. | `RNF-06` |
