# ESPECIFICACIÓN FUNCIONAL: REDISEÑO CIUDADANO «ESTUDIO CÁLIDO» DE VISTAS PÚBLICAS (OLEADA 5)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)  
**Módulo:** 49 · Rediseño Editorial Mobile-First «Estudio Cálido» de Vistas Públicas Ciudadanas (Oleada 5)  
**Documento Canónico:** [`specs/49-ui-redesign-estudio-calido-public-views/spec.md`](../49-ui-redesign-estudio-calido-public-views/spec.md) (espejo funcional en `specs/functional/ui_redesign_estudio_calido_public_views_spec.md`)  
**Contrato Técnico Asociado:** [`specs/technical/ui_redesign_estudio_calido_public_views_contract.md`](../technical/ui_redesign_estudio_calido_public_views_contract.md)  
**Rama de Trabajo:** `re-design-public-views` (creada desde `new-design`)  
**Versión:** 1.2 · Cierre Integral de Desambiguación (`Q1`–`Q6`) y Auditoría QA Profunda (`QA-1`–`QA-17`, `K1`–`K3`) — Aprobada por el Product Owner (2026-12-21 · Puerta SDD Fase 2 superada)  
**Fecha:** Diciembre 2026  
**Origen:** Hoja de ruta [`docs/roadmap_rediseno_estudio_calido.md`](../../docs/roadmap_rediseno_estudio_calido.md) (`O5`) y Brief de Diseño aprobado por el Product Owner (**Opción A:** rediseño estructural ciudadano + **Opción 1:** acciones primarias centradas en el ciudadano y salida discreta `goHome`)  

**Alineación Constitucional:**
- **Art. I (Supremacía SDD e inadmisibilidad de código simulado):** Ninguna línea de código productivo (`src/`, `public/`) ni de prueba (`tests/`) será modificada hasta que el Product Owner apruebe formalmente esta especificación y su contrato técnico (Puerta SDD Fase 2). Ambas vistas públicas consumen los endpoints reales (`/api/qr/scan`, `/api/qr/report`, `/api/public/refunds/track`) sin *mocks* ni stubs.
- **Art. II (Precaución y prioridad sanitaria absoluta):** El aviso preventivo de alimentos perecederos (`perishable-health-banner`) y la pantalla de cuarentena sanitaria (`QrSanitaryQuarantineModal`, con `ALERTA SANITARIA · ARTÍCULO II` y `SANITARY_THERMAL_RISK_LABEL`) conservan máxima prominencia visual en el carmesí contenido de alto contraste de «Estudio Cálido» (`--color-error-text: #8c2d27` sobre `--color-error-bg: #fceceb`, borde `--color-error-border: #c95b54`, contraste `>= 4,5:1` texto / `>= 3:1` borde), sin atenuar jamás la prohibición de consumo ni la prioridad térmica. *Ratificación constitucional expresa (`K3`):* el botón de salida *«Ir a la portada de VendGuard»* en `QrSanitaryQuarantineModal.js` pasa a `vg-btn-secondary` para que el carmesí quede reservado al `100 %` a la alerta sanitaria Art. II y no a una acción no destructiva.
- **Art. III (Inviolabilidad de datos, baja lógica y auditabilidad):** Cero cambios en el modelo de datos, cero borrados físicos y preservación íntegra de la trazabilidad de avisos, comentarios adicionales, solicitudes de devolución y rectificaciones por token.
- **Art. IV (Minimalismo tecnológico y cero bloatware):** **Cero dependencias externas, cero librerías de iconos por CDN, cero paso de compilación (*bundler*) y cero migraciones DDL** (se mantienen intactas las **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones**). Todo se construye con CSS nativo (`design-tokens.css`), Vue 3 Options API ESM (*continuidad explícita `K1` con M01–M48 sin enmendar `constitution.md` en esta rama*, Art. VII), el catálogo existente `VgIcon.js` (**66 iconos, `0` iconos nuevos necesarios**) y actualización del Service Worker de `vendguard-app-shell-v48` a `vendguard-app-shell-v49`.
- **Art. V (Integridad inviolable de las reglas de negocio):**
  - **Art. V.2 (Prevención de duplicados):** Se preservan `ACTIVE_INCIDENT`, el formulario de comentario adicional y la fusión amigable ante concurrencia (`merged === true`).
  - **Art. V.4 (Privacidad y segregación estricta):** Ninguna vista pública expone identidad, teléfono ni notas internas del técnico (`assigned_technician`, `technician_phone`), ni muestra datos bancarios/Bizum ni identidad del reclamante en `PublicRefundTrackingDTO` (`refund.iban`, `refund.bizum_phone`).
  - **Art. V.5 (Carga segura de archivos):** La fotografía adjunta mantiene el límite de `5 MB` y los tipos seguros (`image/jpeg`, `image/png`, `image/webp`), sustituyendo el `alert()` nativo del navegador por error inline accesible (`role="alert"`).
  - **Art. V.6 (Ventana de garantía 48 h):** Se preserva el estado `UNDER_WARRANTY` y su acción de reapertura controlada.
- **Art. VI (Delimitación sagrada del alcance — Anti-Feature Creep):** Esta Oleada 5 (`M49`) abarca exclusivamente las **6 superficies públicas** del canal ciudadano (`QrReportView.js`, `QrRefundRequestBlock.js`, `QrSanitaryQuarantineModal.js`, `QrSeasonalPauseNotice.js`, `QrInactiveMachineNotice.js`, `PublicRefundTrackingView.js`), sus estilos en `design-tokens.css`, el salto de caché PWA (`sw.js` `v48 → v49`), las guardas/tests afectados y el cierre documental en `docs/design.md`. *Ratificación constitucional expresa (`K2`):* el Product Owner ratifica expresamente que `LOAD_ERROR` con reintento (`Q2`), la recarga no destructiva (`Q3`), **«Copiar PIN»** (`Q5`), la deduplicación de contacto (`Q1`) y los selectores táctiles son mejoras de UX/resiliencia sobre flujos MVP existentes, sin constituir *feature creep*. **No** modifica backend PHP (`src/`), **no** altera `VgIcon.js` ni `ConnectionStateBanner.js`, **no** modifica hojas de impresión A4 (`qr-print.css`, `metrics-print.css`, `service-sheet.css`), **no** añade funcionalidades de Fase 2/3 ni Modo Oscuro.
- **Art. VII (Cláusula de enmienda constitucional):** Esta especificación respeta íntegramente todos los artículos vigentes de `constitution.md`.

---

## 1. Contexto y Objetivo

### 1.1. Diagnóstico Real del Repositorio (Por qué)

Aunque [`docs/roadmap_rediseno_estudio_calido.md`](../../docs/roadmap_rediseno_estudio_calido.md) resume la Oleada 5 nombrando solo las dos vistas principales (`QrReportView.js` y `PublicRefundTrackingView.js`), la auditoría del código real en `new-design` confirma que el canal ciudadano público está compuesto por **6 archivos activos** que concentran **47 de los 48 literales hexadecimales residuales de todo el frontend** (`DesignTokenDebtRatchetTest.mjs`):

| # | Archivo | Deuda Hex Actual | Hallazgos Verificados en Código |
| :--- | :--- | :---: | :--- |
| 1 | `public/assets/js/views/QrReportView.js` | `3` | `>= 11` emojis UI (`🛡️`, `ℹ️`, `✅`, `🙏`, `⚠️`, `📞`, `🔒`, `📍`, `💬`, `🔄`, `🚀`) + consumo de `cat.icon`, `window.alert()` para fotos `> 5 MB`, `<select>` con emojis, campos de contacto duplicados cuando se pide devolución, botón primario engañoso «Cerrar ventana» hacia `/`. |
| 2 | `public/assets/js/components/QrRefundRequestBlock.js` | `0` | Campos `contact_name`/`contact_phone` duplicados respecto a `QrReportView.js`, `<select>` nativo para método de compensación y clases heredadas `.form-control` / `.form-label`. |
| 3 | `public/assets/js/components/QrSanitaryQuarantineModal.js` | `24` | Rojos y grises Tailwind incrustados en línea (`#fef2f2`, `#dc2626`, `#991b1b`, `#b91c1c`, etc.), `4` emojis UI (`🛑`, `🌡️`, `⛔`, `📍`) y píldora `border-radius: 20px`. |
| 4 | `public/assets/js/components/QrSeasonalPauseNotice.js` | `15` | Azules cielo incrustados en línea (`#f0f9ff`, `#38bdf8`, `#0284c7`, `#0369a1`, etc.), `2` emojis UI (`🏖️`, `📍`) y píldora `border-radius: 20px`. |
| 5 | `public/assets/js/components/QrInactiveMachineNotice.js` | `5` | Amarillos Bootstrap incrustados (`#fff3cd`, `#856404`, `#ffeeba`), clases Bootstrap muertas (`fw-bold`, `d-flex`, `bg-light`, `alert alert-warning`, `badge bg-secondary`) y `5` emojis UI (`⏸️`, `📍`, `ℹ️`, `🔒`, `📞`). |
| 6 | `public/assets/js/views/PublicRefundTrackingView.js` | `0` | `100 %` estilos inline sin cabecera ni pie compartidos (`720 px` frente a `600 px` de QR), glifo literal `✓` (U+2713), eyebrows en `ALL-CAPS`, bordes de input con `--color-hairline` (`< 3:1` WCAG 1.4.11), tarjetas de **PIN** y **rectificación** enterradas debajo del resumen y la línea temporal, y estado `REJECTED` mostrado con check de éxito `✓`. |

*Nota sobre deuda global:* El único literal hex restante fuera de estos 6 archivos es el selector de color de usuario (`color_hex`) en `OperationalZoneManagementTab.js` (`1` literal). Por tanto, cerrar M49 reduce el trinquete global `DesignTokenDebtRatchetTest.mjs` de **`48` → `1`**.

### 1.2. El Objetivo (Qué)

Ofrecer al consumidor final anónimo que escanea un código QR en la máquina o abre un enlace `?track=...` una experiencia **inmediata, serena, coherente con «Estudio Cálido» y optimizada para `360 × 800 px`**, unificando ambas vistas bajo una misma cáscara pública y eliminando todas las fricciones de uso detectadas (**Opción A** + **Opción 1** aprobadas por el Product Owner).

---

### 1.3. Resumen de Decisiones de Diseño (`D1`–`D6`)

| Clave | Decisión Aprobada | Regla Operativa Concreta |
| :--- | :--- | :--- |
| **`D1`** | **Cáscara Pública Unificada «Estudio Cálido»** | Columna única `max-width: 560px` sobre `--color-canvas` (`#f8f7f5`), cabecera sticky de `52px` (`<VgIcon name="shield-check" />` + `VendGuard` + insignia `Asistencia QR` o `Seguimiento`) y pie discreto compartido con el símbolo legal `©`. Radios estrictos `12 / 8 / 6px` (sin píldoras `20px`), `DM Sans` + `Inter`, `tabular-nums` en tickets, importes y PIN, `0` eyebrows de chrome UI en `ALL-CAPS` (eximiendo literales regulatorios/de servidor exigidos por pruebas, `QA-15`), inputs `>= 16px` en móvil y objetivos táctiles `>= 44 × 44px`. |
| **`D2`** | **Formulario Ciudadano QR (`CAN_REPORT`)** | Ficha compacta de máquina bloqueada (`MACHINE_TYPE_VG_ICONS` + `<VgIcon name="lock" />`, conservando `data-testid="machine-locked-chip"` y «Bloqueada en selección»); banner sanitario Art. II solo si `isPerishable`; selector `<fieldset role="radiogroup">` + `<legend>` con **5 filas táctiles en 1 columna** (`<input type="radio" v-model="category">`, `>= 44px`, usando `INCIDENT_CATEGORIES[].vgIcon`, cero `.icon`, `QA-13`) e insignia carmesí sutil **«Prioridad sanitaria»** en `TEMPERATURE_COLD` cuando `isPerishable === true` (`A3`); descripción `>= 16px`; adjunto de foto compacto con vista previa, botón quitar, revocación de `ObjectURL` (`QA-17`) y error inline `role="alert"` (`> 5 MB` o tipo inválido, retirando `window.alert()`); `QrRefundRequestBlock` con estética «Estudio Cálido» y `<fieldset role="radiogroup">` táctil de método (`QA-13`); bloque opcional de avisos plegado por defecto. **Reutilización y precedencia de contacto (`Q1`, `QA-14`):** al activar devolución (`refundRequested === true`), se ocultan los campos duplicados de nombre y teléfono en `QrReportView.js` y **mandan siempre los campos visibles de devolución** (`contact_name → reporter_name` y `contact_phone → reporter_phone` solo si no tiene formato de correo; si es correo, `reporter_phone` viaja `null` y jamás se autorrellena `reporter_email`, que sigue siendo opt-in explícito conforme a RF-02.4). |
| **`D3`** | **Estados QR Bloqueantes / Auxiliares y Confirmación** | *Skeleton* de carga con forma final; `SANITARY_QUARANTINE` en carmesí Art. II (`--color-error-*`, preservando `SANITARY_THERMAL_RISK_LABEL`, `ALERTA SANITARIA · ARTÍCULO II`, `<!-- Alert Title -->` y salida `vg-btn-secondary` por `K3`); `SEASONAL_PAUSE` en Azul Niebla (`--color-info-*` + `<VgIcon name="calendar-off" />`); `INACTIVE` en Arena/neutro (`--color-warning-*` / `--color-surface-1` + `.vg-badge`, sin clases Bootstrap muertas); `ACTIVE_INCIDENT` preservando Art. V.4, formulario de comentario adicional inline con limpieza de `submitError` al cancelar (`QA-17`) y botón **«Aportar observación adicional»** (`Q4`); `UNDER_WARRANTY` conservando **`vg-btn-warning`** como paso cauteloso (`A2`); `NOT_FOUND` (sin código, `404` o `Error` sin `status`) y **`LOAD_ERROR`** (`Q2`, fallos transitorios de red/timeout/`5xx` con título *«No pudimos conectar con el servicio»* y CTA primario **`Reintentar`**). En **Confirmación** con devolución: resguardo con **«Copiar PIN»** renderizado **solo si existe `pickup_pin`** (`QA-17`), fallback nativo (`Q5`), limpieza de timer en `beforeUnmount()` y **CTA primario** hacia `?track=...`. |
| **`D4`** | **`PublicRefundTrackingView` — Jerarquía «Acción Primero»** | Comparte la misma cabecera `52px`, ancho `560px` y pie discreto. *Skeleton* únicamente en carga inicial (`loading && !refund`). **Recarga no destructiva (`Q3`, `QA-17`):** tras `PATCH` de rectificación exitoso se oculta el formulario (`rectificationSubmitted = true`) y, si la recarga `loadTracking()` posterior falla mientras ya hay datos, se conservan `refund` y `successMessage` mostrando solo un aviso inline con **`Reintentar actualización`**; además, un `watch` sobre `token` reinicia el estado transitorio si cambia el localizador. **Ranura de acción arriba del resumen y timeline**: en `DEPOSITED_AT_RECEPTION`, tarjeta Salvia destacada con PIN de 4 cifras `tabular-nums` + botón **«Copiar PIN»** (`Q5`); en `PENDING_CONTACT` con `can_rectify_data`, tarjeta Arena con formulario Bizum/IBAN usando bordes `--color-ink-muted` (`>= 3:1` WCAG 1.4.11) y `aria-describedby`. Debajo: resumen con badge pastel semántico, importe `tabular-nums`, metadatos con `<VgIcon>` y fechas. Línea temporal vertical con rail `2px`, nodos `pending`/`skipped` con borde `--color-ink-muted` (`>= 3:1`, `QA-16`), `<VgIcon name="check" />` en completados, halo en curso, y en **`REJECTED`** (`A1`): paso 3 en estado **`skipped`** (*«Tramitación no aplicable»*, neutro sin check) y paso 4 en **`rejected`** (*«Solicitud desestimada»*, carmesí `<VgIcon name="x-circle" />`). Pie de privacidad con `<VgIcon name="lock" />`. |
| **`D5`** | **Acciones Primarias Ciudadanas y Salida Discreta (Opción 1)** | `vg-btn-primary` se reserva exclusivamente a acciones útiles para el ciudadano frente a la máquina (enviar aviso, seguir mi devolución `?track=...`, llamar a asistencia `tel:...`, reintentar carga, actualizar datos de pago, aportar comentario). La acción `goHome()` se degrada a botón secundario/fantasma (*«Ir a la portada de VendGuard»*, nunca el engañoso *«Cerrar ventana»*) conservando intactos `@click="goHome"` y `$emit('go-home')` para demo local y suites existentes. |
| **`D6`** | **Guardas, Trinquete Hex (`48 → 1`), PWA `v49`, Docs y Chromium** | Nueva guarda `tests/unit/PublicViewsZeroEmojiGuardTest.mjs` sobre los 6 archivos; bajada de `CEILING` en `DesignTokenDebtRatchetTest.mjs` de `48` → **`1`** (sincronizando `specs/technical/auditoria_arquitectura_triage.md` §6); `public/sw.js` `v48 → v49` (y las suites congeladas de caché SW); actualización explícita de `docs/design.md` (Oleada 5); certificación Chromium multi-viewport `PublicViewsEstudioCalidoLayoutBrowserTest.php` (`360×800`, `768×1024`, `1280×720`, `1440×900`); y `php tests/run_all.php` al `100 %`. |

---

### 1.4. Casos Límite Contemplados (`C1`–`C6`)

| Clave | Escenario Límite | Comportamiento Exigido |
| :--- | :--- | :--- |
| **`C1`** | **Fotografía `> 5 MB` o formato no permitido en QR** | No se abre `window.alert()`. Se limpia el `<input type="file">`, se revoca cualquier `photoPreviewUrl` previa y se muestra un mensaje de error inline (`role="alert"`) en `--color-error-text` bajo el control. Al adjuntar una foto válida, se muestra miniatura + botón accesible para quitarla. |
| **`C2`** | **Ciudadano activa devolución tras haber rellenado nombre/teléfono ocultos (`Q1`, `QA-14`)** | Al marcar «¿La máquina te ha tragado dinero…?», los campos duplicados de nombre/teléfono de `QrReportView.js` se ocultan y el correo opcional permanece visible. Al enviar con `refundRequested === true`, **mandan siempre los campos visibles de devolución** sobre cualquier valor previo oculto: `reporter_name` sale de `refundClaim.contact_name`, y `reporter_phone` sale de `refundClaim.contact_phone` **únicamente si no tiene formato de correo** (si tiene formato de correo, `reporter_phone` viaja `null` y jamás se autorrellena `reporter_email`, preservando RF-02.4 y `QA-10`). |
| **`C3`** | **Portapapeles no disponible o bloqueado al pulsar «Copiar PIN» (`Q5`)** | El helper de copia intenta `navigator.clipboard.writeText()`, con fallback nativo (`textarea` temporal + `document.execCommand('copy')`). Si ambos fallan, no lanza excepción y muestra el aviso inline accesible *«No se pudo copiar; anota el PIN mostrado arriba»*; si logra copiar, muestra *«Copiado»* durante `~2 s`, ambos anunciados vía `aria-live="polite"`. No se añade un segundo botón de copiar enlace en Confirmación. |
| **`C4`** | **Estado `REJECTED` en `PublicRefundTrackingView` (`A1`)** | La línea temporal mantiene los 4 pasos (índices `0..3`) y **nunca** pinta un check de éxito en los pasos finales: pasos 1 y 2 quedan en `complete`, el paso 3 (`index 2`) pasa a **`skipped`** (*«Tramitación no aplicable»*, nodo neutro `--color-ink-muted` sin check) y el paso 4 (`index 3`) pasa a **`rejected`** (*«Solicitud desestimada»*, nodo carmesí `--color-error-*` + `<VgIcon name="x-circle" />`). La insignia del resumen usa `--color-error-*`. |
| **`C5`** | **Sede sin recepción física (`has_physical_reception === false`)** | En `QrRefundRequestBlock.js`, la opción táctil «Recoger en conserjería» (`EN_MANO_SEDE`) se oculta y la selección cae automáticamente en `BIZUM`, preservando el contrato de `QrRefundRequestBlockTest.mjs`. |
| **`C6`** | **Máquina en cuarentena sin `alert.thermal_risk_label` o sin `activeIncident`** | `QrSanitaryQuarantineModal.js` sigue resolviendo el respaldo compartido `SANITARY_THERMAL_RISK_LABEL` (nunca un aviso mudo) y oculta limpiamente el bloque de expediente cuando `ticketCode` está vacío. |

---

### 1.5. Resoluciones de Ambigüedad (`Q1`–`Q6`)

| Clave | Caso Límite / Ambigüedad Analizada | Resolución Definitiva del Product Owner |
| :--- | :--- | :--- |
| **`Q1`** | **Mapeo de «Teléfono o correo de contacto» (`contact_phone`) al pedir devolución** | **Opción 1 aprobada:** `reporter_email` permanece estrictamente opt-in (nunca se copia automáticamente un correo desde `contact_phone`, preservando RF-02.4). Al enviar, `contact_name → reporter_name` y `contact_phone → reporter_phone` **solo si no coincide con el formato de correo** (`!/^[^\s@]+@[^\s@]+\.[^\s@]+$/`); si el usuario introdujo un correo en `contact_phone`, `reporter_phone` viaja `null` y el dato queda únicamente en el expediente de devolución. |
| **`Q2`** | **Error de red / timeout / `5xx` frente a «Máquina No Identificada» (`404`) en `resolveMachine()`** | **Opción 1 aprobada:** `statusMode = 'NOT_FOUND'` se conserva para URL sin código, respuesta `404` o `Error` sin `status` (compatibilidad íntegra con `QrReportViewTest.mjs` Caso 5). Los fallos transitorios (`err.status === 0`, `err.status >= 500`, `err.code === 'REQUEST_TIMEOUT'` o `'NETWORK_ERROR'`) pasan a `statusMode = 'LOAD_ERROR'` con título *«No pudimos conectar con el servicio»* y botón primario **`Reintentar`** (`resolveMachine()`). |
| **`Q3`** | **Fallo de recarga `loadTracking()` tras rectificación exitosa en `PublicRefundTrackingView`** | **Opción 1 aprobada:** Recarga no destructiva. El *skeleton* solo aparece en la carga inicial (`loading && !refund`). Tras `PATCH` exitoso, se oculta el formulario (`rectificationSubmitted = true`) para evitar reenvíos duplicados; si la recarga posterior falla con `refund` ya en pantalla, se conservan `refund` y `successMessage` y se muestra un aviso inline con botón **`Reintentar actualización`**. |
| **`Q4`** | **Alcance y redacción del botón en `ACTIVE_INCIDENT`** | **Opción 1 aprobada:** Se declara explícitamente como *Non-Goal* abrir solicitudes estructuradas de devolución desde `ACTIVE_INCIDENT` (requeriría lógica/backend nuevo) y se corrige el copy engañoso del botón de *«Aportar comentario adicional o dinero retenido»* a **«Aportar observación adicional»**. |
| **`Q5`** | **Resguardo de devolución: «Copiar PIN» y fallback sin portapapeles seguro** | **Opción 1 aprobada:** Se mantiene únicamente el botón **«Copiar PIN»** (junto al CTA primario **«Seguir mi devolución»** en Confirmación, sin añadir un segundo botón de copiar enlace en `360px`). Intenta `navigator.clipboard.writeText()` con fallback nativo (`textarea` temporal + `document.execCommand('copy')`) y, si ambos fallan, muestra el aviso inline accesible *«No se pudo copiar; anota el PIN mostrado arriba»* vía `aria-live="polite"` sin lanzar excepción. |
| **`Q6`** | **Fronteras *Non-Goals* y ratificación constitucional `K1`** | **Opción 1 aprobada:** Se ratifican las 4 fronteras: (1) sin *polling* automático en `PublicRefundTrackingView`, (2) sin bloqueo de borrador sucio (`beforeunload` ni diálogos al salir) en formularios públicos QR, (3) `MACHINE_TYPE_ICONS`/`.icon` en `IncidentStatusPermissions.js` y `OperationalZoneManagementTab.js` (`color_hex`) quedan intactos para **M50** (`CEILING = 1`), y (4) continuidad **`K1`** con **Vue 3 Options API ESM** en los 6 archivos públicos sin enmendar `constitution.md` en esta rama (Art. IV.2 / Art. VII). |

---

### 1.6. Auditoría QA Profunda (`QA-1`–`QA-17`, `K1`–`K3`)

Verificada directamente contra el estado actual del repositorio en `new-design`:

| Clave | Evidencia Verificada en el Repositorio | Resolución Obligatoria en M49 |
| :--- | :--- | :--- |
| **`QA-1`** | `public/sw.js` (L25) y `10` suites de test fijan literalmente `'vendguard-app-shell-v48'` (`OfflinePwaAssetsAndUiGuardTest.mjs`, `batch_recall_modals.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `restocker_route_view.test.mjs` ×2, `restocking_bi_tab.test.mjs`, `site_service_history_tab.test.mjs`, `unit_economics_bi_tab.test.mjs`, `eva_dts_offline_queue.test.mjs`, `N8nChatScopeTest.mjs`, `usage_wear_offline_queue.test.mjs`). | Al subir `public/sw.js` a `'vendguard-app-shell-v49'`, actualizar esas `10` suites en la misma tarea documental/PWA. |
| **`QA-2`** | `tests/unit/LegacyButtonPaletteRetirementTest.mjs` prohíbe cualquier selector CSS o clase que coincida con `/\.(qr-)?btn(?:-[A-Za-z0-9_-]+)?/` en hojas y plantillas. | No introducir ninguna clase `.btn*` ni `.qr-btn*`. Renombrar `.qr-btn-spinner` (L789 de `QrReportView.js`) a `.vg-public-spinner`. |
| **`QA-3`** | `tests/unit/MachineCardSanitaryQuarantineTest.mjs` (L273–288) exige `data-testid="quarantine-thermal-risk-badge"`, `{{ thermalRiskLabel }}`, `'ALERTA SANITARIA · ARTÍCULO II'`, la clase `qr-thermal-risk-chip`, el comentario marcador `<!-- Alert Title -->` y `0` hex entre `qr-thermal-risk-chip` y `Alert Title`. | Preservar literalmente esos marcadores y clase en `QrSanitaryQuarantineModal.js`, además de `0` hex en todo el archivo. |
| **`QA-4`** | `tests/unit/QrReportViewTest.php` (L66–70) aserta `data-testid="machine-locked-chip"` y el literal `'🔒 Bloqueada en selección'`. | Sustituir el emoji por `<VgIcon name="lock" size="sm" />` + `Bloqueada en selección` y actualizar L68 de `QrReportViewTest.php` en la misma tarea. |
| **`QA-5`** | `tests/unit/QrPreventiveScanTest.mjs` (L138–142 y L184–186) aserta `ALERTA SANITARIA · ARTÍCULO II`, `Dispensación de productos y cobros bloqueados`, `No es necesario remitir un nuevo aviso`, `PAUSA ESTACIONAL VACACIONAL`, `No es necesario registrar avisos de avería` y los emojis literales `🛑` (L139) y `🏖️` (L185). | Preservar intactos todos los textos regulatorios y actualizar L139 (`ban`) y L185 (`calendar-off`) para verificar `<VgIcon>`. |
| **`QA-6`** | `tests/unit/QrInactiveMachineNoticeTest.mjs` (L114–120) aserta `data-testid="inactive-machine-card"`, `Máquina Fuera de Servicio`, `machine?.code`, `machine?.model`, `Inactiva`, `El formulario de averías está deshabilitado para esta máquina`, `tel:` + `effectivePhone`, `data-testid="btn-inactive-home"` + `handleGoHome` y la clase muerta `'badge bg-secondary'` (L117). | Migrar el distintivo a `.vg-badge` de «Estudio Cálido» y actualizar L117 del test en la misma tarea. |
| **`QA-7`** | `QrReportViewTest.mjs`, `QrRefundRequestBlockTest.mjs`, `PublicRefundTrackingViewTest.mjs`, `PreventiveTabsTest.mjs` y `ConnectionStateBannerTest.mjs` verifican hooks y blindaje Art. V.4. | Preservar todos los `data-testid` / `id` / props / `emits` existentes (`tracking-timeline`, `status_description`, `pickup_pin`, `v-if="canRectify"`, `refund-receipt-card`, `tracking_url`, `reporter-email-input`, `'Tu correo no se publica.'`, `id="refund-request-toggle"`, `refund-bizum-phone`, `refund-iban`, `aria-invalid`, etc.) y la ausencia total de `assigned_technician`, `technician_phone`, `refund.iban` y `refund.bizum_phone`. |
| **`QA-8`** | `tests/unit/DesignTokenDebtRatchetTest.mjs` (L156) verifica que `CEILING` coincida exactamente con la cifra documentada en `specs/technical/auditoria_arquitectura_triage.md` §6. | Bajar `CEILING` de `48` → `1` y actualizar `auditoria_arquitectura_triage.md` §6 en el mismo commit. |
| **`QA-9`** | Inexistencia actual de una guarda automática anti-emoji/anti-hex para el canal público. | Crear `tests/unit/PublicViewsZeroEmojiGuardTest.mjs` auditando los **6** archivos: `0` `\p{Extended_Pictographic}` y `0` `[★✕✓✗✘]` (excluyendo `©` U+00A9 legal), `0` consumo de `.icon` / `MACHINE_TYPE_ICONS` y `0` literales hex. |
| **`QA-10`** | Contrato de payload al ocultar nombre/teléfono duplicados cuando `refundRequested === true` (`Q1`, `QA-14`). | Cuando `refundRequested === true`, `submitReport()` usa exclusivamente `refundClaim.contact_name` y `refundClaim.contact_phone` (este último solo si `!this.isEmailLike(...)`), sobrescribiendo cualquier valor previo oculto en `reporterName`/`reporterPhone`. `reporter_email` permanece estrictamente opt-in y nunca se rellena desde `contact_phone`. |
| **`QA-11`** | Verificación directa del catálogo `public/assets/js/components/VgIcon.js`. | Los 66 iconos existentes cubren el `100 %` de los iconos necesarios en M49 (`0` iconos nuevos; `VgIcon.js` y `VgIconTest.mjs` permanecen congelados). |
| **`QA-12`** | **Radio de explosión CSS compartido (`L1`):** `QrLabelModal.js` (L289–290) y `QrBatchPrintView.js` (L126–137), fuera de M49, consumen `.qr-card`, `.qr-card-center` y `.qr-spinner` de `design-tokens.css`. | Prohibido eliminar `.qr-card`, `.qr-card-center` o `.qr-spinner` al añadir `.vg-public-*`; únicamente migrar sus colores internos a tokens CSS. |
| **`QA-13`** | **Validez Vue 3 y accesibilidad HTML (`X1`):** `v-model` no funciona sobre `<div>`/`<fieldset>` y `<label for>` no apunta a contenedores no etiquetables. | En `QrReportView.js` (categoría) y `QrRefundRequestBlock.js` (método), usar `<fieldset role="radiogroup">` + `<legend>` y enlazar `v-model` en cada `<input type="radio">` interno con foco visible `:focus-within`. |
| **`QA-14`** | **Precedencia de contacto en `Q1` (`X2`):** usar `reporterName.trim() \|\| refundName` enviaría un dato oculto y obsoleto si el usuario escribió nombre antes de abrir devolución. | Cuando `refundRequested === true`, los campos visibles de devolución tienen precedencia total sobre los ocultos `reporterName`/`reporterPhone`. |
| **`QA-15`** | **Exención de mayúsculas regulatorias (`X3`):** `ALERTA SANITARIA · ARTÍCULO II`, `PAUSA ESTACIONAL VACACIONAL` y `alert.title` vienen exigidos por tests/servidor. | `EARS-01.2` prohíbe eyebrows en `ALL-CAPS` únicamente en chrome UI (`VENDGUARD · ATENCIÓN AL CONSUMIDOR`, `ESTADO ACTUAL`), eximiendo los literales regulatorios y del servidor. |
| **`QA-16`** | **Contraste WCAG 1.4.11 (`>= 3:1`) en timeline (`X4`):** `--color-hairline-soft` (`#d5cfc7`) sobre `#ffffff` ofrece `~1,53:1`. | Los nodos `pending` y `skipped` de `.vg-public-timeline` usan borde `--color-ink-muted` (`#5e6776`, `5,65:1` sobre blanco). |
| **`QA-17`** | **Casos límite de estado y limpieza (`L2`–`L4`, `A4`):** `pickup_pin` es `null` en Bizum/IBAN; fugas de `ObjectURL`/`setTimeout`; `submitError` obsoleto al cancelar comentario; cambio de prop `token`. | «Copiar PIN» solo bajo `v-if="submittedTicket.refund.pickup_pin"`; `URL.revokeObjectURL` al reemplazar/invalidar/limpiar/desmontar y `clearTimeout(this.pinCopyTimer)` en `beforeUnmount()`; `submitError = ''` al cancelar comentario en `ACTIVE_INCIDENT`; watcher en `token` de `PublicRefundTrackingView` que reinicia estado transitorio. |
| **`K1`–`K3`** | **Ratificaciones constitucionales expresas (Art. II, Art. IV.2, Art. VI.1 y Art. VII).** | El Product Owner ratifica mantener Vue 3 Options API ESM sin enmendar `constitution.md` (`K1`), considerar `LOAD_ERROR`/reintento, recarga no destructiva, «Copiar PIN», deduplicación de contacto y selectores táctiles mejoras de UX/resiliencia dentro del MVP (`K2`), y usar `vg-btn-secondary` en la salida de `QrSanitaryQuarantineModal.js` para reservar el carmesí a la alerta sanitaria Art. II (`K3`). |

---

## 2. Usuarios, Roles e Impacto por Superficie

| Superficie / Rol | Impacto en Oleada 5 (Módulo 49) | Preservación Funcional |
| :--- | :--- | :--- |
| **Consumidor final / Ciudadano anónimo (6 archivos)** | `QrReportView.js`, `QrRefundRequestBlock.js`, `QrSanitaryQuarantineModal.js`, `QrSeasonalPauseNotice.js`, `QrInactiveMachineNotice.js`, `PublicRefundTrackingView.js`. Rediseño completo a «Estudio Cálido» con cáscara compartida `560px`, cabecera `52px`, `0` emojis y `0` hex. | Endpoints intactos (`/api/qr/*`, `/api/public/refunds/track`), Art. II, Art. V.2, Art. V.4, Art. V.5, Art. V.6 y contratos de `data-testid`. |
| **Estilos globales (`public/assets/css/design-tokens.css`)** | Primitivas `.vg-public-*` y refactor de `.qr-*` sobre tokens sin literales hex ni selectores retirados `.btn*`/`.qr-btn*`; soporte `@media (prefers-reduced-motion: reduce)`. | Sin impacto destructivo en vistas B2B (M44–M48) ni en las 3 hojas A4 (`qr-print.css`, `metrics-print.css`, `service-sheet.css`). |
| **Service Worker (`public/sw.js`)** | Subida de `CACHE_NAME` de `vendguard-app-shell-v48` a `vendguard-app-shell-v49`. | Lista `APP_SHELL_ASSETS` ya incluye los 6 archivos públicos (solo se verifica su presencia íntegra). |
| **Roles internos (Coordinador, Sede, Técnico, Reponedor)** | **Sin impacto.** | Cero regresiones funcionales ni visuales. |

---

## 3. Historias de Usuario

### HU-01: Reportar un fallo frente a la máquina en pocos segundos
> **Como** consumidor final que escanea el QR de una máquina con mi móvil (`360 × 800`),  
> **quiero** ver de inmediato qué máquina he escaneado, elegir el tipo de problema con botones táctiles claros y enviar el aviso (con foto opcional sin alertas emergentes bruscas),  
> **para** informar la avería sin perder tiempo ni lidiar con formularios confusos.

### HU-02: Solicitar devolución sin repetir mis datos
> **Como** consumidor final al que la máquina le ha retenido dinero,  
> **quiero** marcar la solicitud de devolución dentro del mismo formulario, elegir cómo cobrar con botones claros y no tener que escribir mi nombre y teléfono dos veces,  
> **para** completar el parte en menos pasos y recibir mi resguardo con el PIN y el enlace de seguimiento.

### HU-03: Entender al instante si la máquina está bloqueada o en cuarentena sanitaria
> **Como** consumidor final,  
> **quiero** distinguir claramente si una máquina está en **cuarentena sanitaria** (prohibición de consumo Art. II), **pausa estacional**, **fuera de servicio** o con una **avería ya registrada**,  
> **para** saber qué puedo hacer (llamar a asistencia o aportar un comentario) sin recibir un error técnico incomprensible.

### HU-04: Consultar mi devolución y ver la acción clave sin hacer scroll
> **Como** consumidor final que abre su enlace personal `?track=...`,  
> **quiero** ver arriba del todo mi **PIN de conserjería** (con botón de copiar) o el **formulario de corrección de Bizum/IBAN**, junto con una línea temporal clara que distinga una desestimación de un pago exitoso,  
> **para** cobrar o corregir mis datos en segundos desde cualquier móvil.

### HU-05: Cero deuda cromática en superficies públicas y accesibilidad real
> **Como** equipo de ingeniería y QA de VendGuard,  
> **quiero** cerrar los 47 literales hex restantes del canal público (`48 → 1`), eliminar todos los emojis UI ejecutables, retirar clases Bootstrap muertas y certificar las 6 superficies en Chromium multi-viewport,  
> **para** consolidar «Estudio Cálido» en toda la plataforma antes de la auditoría final (Oleada 6 · M50).

---

## 4. Requisitos Funcionales (RF) y Criterios de Aceptación (EARS)

### RF-01 · Cáscara Pública Unificada «Estudio Cálido» (`D1`, `QA-2`)
- **EARS-01.1:** **CUANDO** se renderice `QrReportView` o `PublicRefundTrackingView`, **EL SISTEMA DEBERÁ** envolver la vista en la misma cáscara `.vg-public-shell` (`max-width: 560px` centrada sobre `--color-canvas`), con cabecera sticky `.vg-public-header` (`52px`, `<VgIcon name="shield-check" />`, `VendGuard` e insignia contextual `Asistencia QR` o `Seguimiento`) y pie discreto compartido `.vg-public-footer` (preservando `©`).
- **EARS-01.2:** **EL SISTEMA DEBERÁ** aplicar estrictamente los radios `12 / 8 / 6px`, `font-variant-numeric: tabular-nums` en tickets/importes/PIN, `0` eyebrows de chrome UI en `ALL-CAPS` (eximiendo literales regulatorios y del servidor exigidos por pruebas, `QA-15`) y `0` selectores retirados `.btn*`/`.qr-btn*` (`LegacyButtonPaletteRetirementTest.mjs`).

### RF-02 · Rediseño del Formulario QR y Reutilización de Contacto (`D2`, `C1`, `C2`, `C5`, `QA-4`, `QA-10`, `QA-13`, `QA-14`, `QA-17`)
- **EARS-02.1:** **CUANDO** el escaneo devuelva `CAN_REPORT`, **EL SISTEMA DEBERÁ** mostrar la ficha compacta `machine-locked-chip` (icono `MACHINE_TYPE_VG_ICONS` + `<VgIcon name="lock" />` + «Bloqueada en selección»), el banner sanitario Art. II solo si `isPerishable` y un `<fieldset role="radiogroup">` + `<legend>` con 5 filas táctiles en 1 columna (`<input type="radio" v-model="category">`, `>= 44px`, usando `INCIDENT_CATEGORIES[].vgIcon`, sin consumir `.icon`, `QA-13`), destacando `TEMPERATURE_COLD` con una insignia sutil carmesí *«Prioridad sanitaria»* cuando `isPerishable === true` (`A3`).
- **EARS-02.2:** **CUANDO** el usuario seleccione una fotografía `> 5 MB` o con formato no permitido, **EL SISTEMA DEBERÁ** rechazarla sin llamar a `window.alert()`, limpiar el selector y mostrar un error inline `role="alert"`; si la foto es válida, **DEBERÁ** mostrar vista previa con botón táctil para quitarla y revocar el objeto URL al reemplazarla, invalidarla, quitarla o desmontar la vista (`QA-17`).
- **EARS-02.3:** **CUANDO** `QrRefundRequestBlock` esté expandido (`refundRequested === true`), **EL SISTEMA DEBERÁ** renderizar el método de compensación como `<fieldset role="radiogroup">` táctil (`>= 44px`, ocultando `EN_MANO_SEDE` si `!hasPhysicalReception`, `QA-13`), ocultar los campos duplicados de nombre y teléfono en `QrReportView.js`, mantener visible el correo electrónico opcional (estrictamente opt-in, `Q1`) y dar **precedencia total** al `contact_name` visible y al `contact_phone` visible no-correo sobre cualquier valor previo oculto (`QA-14`).
- **EARS-02.4:** **CUANDO** `refundRequested === false`, **EL SISTEMA DEBERÁ** mantener los datos opcionales de contacto (nombre, teléfono, correo) dentro de una sección colapsable `<details>` cerrada por defecto.

### RF-03 · Estados Bloqueantes/Auxiliares QR y Confirmación con Resguardo (`D3`, `C3`, `C6`, `QA-3`, `QA-5`, `QA-6`)
- **EARS-03.1:** **MIENTRAS** `loading === true`, **EL SISTEMA DEBERÁ** mostrar un *skeleton* con la forma estructural de la ficha y la tarjeta principal (en lugar de un spinner suelto).
- **EARS-03.2:** **CUANDO** `statusMode` sea `SANITARY_QUARANTINE`, **EL SISTEMA DEBERÁ** renderizar `QrSanitaryQuarantineModal` exclusivamente con tokens `--color-error-*` (carmesí Art. II, `0` hex), preservando `ALERTA SANITARIA · ARTÍCULO II`, `SANITARY_THERMAL_RISK_LABEL`, `data-testid="quarantine-thermal-risk-badge"` y los marcadores verificados por `MachineCardSanitaryQuarantineTest.mjs` (`QA-3`).
- **EARS-03.3:** **CUANDO** `statusMode` sea `SEASONAL_PAUSE` o `INACTIVE`, **EL SISTEMA DEBERÁ** renderizar respectivamente `QrSeasonalPauseNotice` (Azul Niebla `--color-info-*` + `<VgIcon name="calendar-off" />`) y `QrInactiveMachineNotice` (Arena/neutro + `.vg-badge`, sin clases Bootstrap muertas), manteniendo `0` hex y `0` emojis.
- **EARS-03.4:** **CUANDO** `statusMode` sea `ACTIVE_INCIDENT`, **EL SISTEMA DEBERÁ** preservar el blindaje Art. V.4, respetar `prefers-reduced-motion: reduce` en el indicador de estado, limpiar `submitError` al pulsar `Cancelar` (`QA-17`) y desplegar inline el formulario de observación adicional mediante el botón **«Aportar observación adicional»** (`Q4`); en `UNDER_WARRANTY` conservará **`vg-btn-warning`** como paso cauteloso para solicitar reapertura (`A2`); en `NOT_FOUND` (sin código, `404` o `Error` sin `status`) mostrará el mensaje de cortesía y `tel:` si hay teléfono de sede; y en **`LOAD_ERROR`** (`err.status === 0`, `err.status >= 500`, `REQUEST_TIMEOUT` o `NETWORK_ERROR`, `Q2`) mostrará *«No pudimos conectar con el servicio»* con botón primario **`Reintentar`**.
- **EARS-03.5:** **CUANDO** `submitted === true` con devolución (`submittedTicket.refund`), **EL SISTEMA DEBERÁ** mostrar el resguardo destacado (`refund-receipt-card`) con el PIN de 4 cifras en `tabular-nums`, el único botón de copia **«Copiar PIN»** renderizado **únicamente cuando exista `pickup_pin`** (`QA-17`) con fallback nativo, feedback inline *«Copiado»* o *«No se pudo copiar; anota el PIN mostrado arriba»* (`aria-live="polite"`, `Q5`), limpieza de timer en `beforeUnmount()`, y el enlace `?track=...` como **CTA primario**.

### RF-04 · `PublicRefundTrackingView` con Jerarquía «Acción Primero» (`D4`, `Q3`, `Q5`, `A1`, `C3`, `C4`, `QA-7`, `QA-16`, `QA-17`)
- **EARS-04.1:** **MIENTRAS** `loading && !refund`, **EL SISTEMA DEBERÁ** mostrar un *skeleton* con la forma estructural del resumen y la línea temporal. **CUANDO** una recarga `loadTracking()` posterior a una rectificación exitosa falle con `refund` ya cargado (`Q3`), **EL SISTEMA DEBERÁ** conservar `refund` y `successMessage`, mantener oculto el formulario ya enviado (`rectificationSubmitted = true`) y mostrar un aviso inline con **`Reintentar actualización`**. **CUANDO** cambie la prop `token`, **DEBERÁ** reiniciar `rectificationSubmitted`, `reloadErrorMessage` y `successMessage` antes de recargar (`QA-17`).
- **EARS-04.2:** **CUANDO** `showPickupPin === true` (`DEPOSITED_AT_RECEPTION`) o `canRectify === true` (`PENDING_CONTACT`), **EL SISTEMA DEBERÁ** renderizar esa tarjeta de acción **en primer lugar**, por encima del resumen y la línea temporal, incluyendo botón **«Copiar PIN»** en el caso de recogida o inputs `.vg-input` (`>= 16px`, borde `--color-ink-muted` `>= 3:1`, `aria-describedby`) en la rectificación.
- **EARS-04.3:** **EN** la tarjeta de resumen, **EL SISTEMA DEBERÁ** mostrar la insignia de estado pastel semántica correspondiente al `RefundStatus`, el importe en `tabular-nums`, la descripción pública y metadatos con `<VgIcon>`.
- **EARS-04.4:** **EN** la línea temporal `tracking-timeline`, **EL SISTEMA DEBERÁ** dibujar un rail vertical de `2px`, nodos `pending`/`skipped` con borde `--color-ink-muted` (`>= 3:1` WCAG 1.4.11, `QA-16`), iconos `<VgIcon name="check" />` para pasos completados, anillo activo para el paso en curso y, exclusivamente cuando `status === 'REJECTED'` (`A1`), mantener los 4 pasos (`0..3`) con el paso 3 (`index 2`) en estado **`skipped`** (*«Tramitación no aplicable»*, neutro sin check) y el paso 4 (`index 3`) en **`rejected`** (*«Solicitud desestimada»*, carmesí `<VgIcon name="x-circle" />`).
- **EARS-04.5:** **EL SISTEMA DEBERÁ** mantener ausentes de la plantilla `refund.iban` y `refund.bizum_phone` (Art. V.4) y mostrar el aviso de enlace personal con `<VgIcon name="lock" />`.

### RF-05 · Jerarquía de Salida Ciudadana (`D5`, Opción 1)
- **EARS-05.1:** **EN** las pantallas cerradas de QR (`Confirmación`, `Cuarentena`, `Pausa`, `Inactiva`, `No encontrada`, `Error de conexión`), **EL SISTEMA DEBERÁ** reservar `vg-btn-primary` únicamente para acciones útiles al ciudadano (`tracking_url`, `tel:`, `Reintentar`, etc.) y degradar `goHome()` a botón secundario/fantasma con la etiqueta *«Ir a la portada de VendGuard»* (sustituyendo *«Cerrar ventana»*), conservando `@click="goHome"` y `$emit('go-home')`.

### RF-06 · Guardas, Deuda Hex `48 → 1`, Caché PWA `v49` y Certificación (`D6`, `QA-1`–`QA-11`)
- **EARS-06.1:** **EL SISTEMA DEBERÁ** crear `tests/unit/PublicViewsZeroEmojiGuardTest.mjs` (0 emojis UI, 0 `.icon`, 0 hex en los 6 archivos), bajar `CEILING` en `DesignTokenDebtRatchetTest.mjs` de `48` → `1` (junto con `auditoria_arquitectura_triage.md` §6), actualizar las pruebas `QA-1`, `QA-4`, `QA-5` y `QA-6`, y mantener `VgIcon.js` congelado en `66` iconos.
- **EARS-06.2:** **EN** `public/sw.js`, **EL SISTEMA DEBERÁ** subir `CACHE_NAME` a `'vendguard-app-shell-v49'`, documentar el cierre de la Oleada 5 en `docs/design.md`, certificar los 4 viewports (`360×800`, `768×1024`, `1280×720`, `1440×900`) con `PublicViewsEstudioCalidoLayoutBrowserTest.php` y cerrar con `php tests/run_all.php` al `100 %`.

---

## 5. Requisitos No Funcionales (RNF)

1. **RNF-01 · Mobile-First (`360 × 800 px`) y Cero Overflow:** Ausencia total de desplazamiento horizontal en `360×800`, `768×1024`, `1280×720` y `1440×900`.
2. **RNF-02 · Contraste WCAG 2.1 AA:** Texto operativo `>= 4,5:1`; bordes de controles activos, inputs (`--color-ink-muted`), radios táctiles y alertas `>= 3,0:1` (`WcagContrastTest.mjs`).
3. **RNF-03 · Ergonomía Táctil y Prevención de Auto-Zoom iOS:** Todo botón, fila de categoría, selector de método y enlace de acción tiene altura `>= 44px`; todo `<input>`, `<textarea>` y `<select>` visible en móvil usa `font-size >= 16px` (`touch-action: manipulation`).
4. **RNF-04 · Movimiento Respetuoso:** Transiciones `<= 150 ms` y respeto estricto a `prefers-reduced-motion: reduce` en pulsos de estado y animación de *skeletons*.
5. **RNF-05 · Privacidad y Minimalismo Constitucional (Art. IV y Art. V.4):** Cero dependencias externas, cero fuga de datos técnicos o instrumentos bancarios y validación de fotos `<= 5 MB` inline.
6. **RNF-06 · Regresión Cero:** `php tests/run_all.php` al `100 %` en verde y `0` errores JS de consola en la suite Chromium.

---

## 6. Fronteras Explícitas Fuera de Alcance (*Non-Goals*, Art. VI)

Quedan expresamente **fuera** del alcance de M49:
1. Cualquier cambio en backend PHP (`src/`), endpoints REST, DTOs (`PublicRefundTrackingDTO.php`) o base de datos PostgreSQL/Supabase (cero DDL).
2. Modificaciones en `VgIcon.js` (permanece en `66` iconos) o en `ConnectionStateBanner.js`.
3. Modificaciones en las 3 hojas de impresión A4 (`qr-print.css`, `metrics-print.css`, `service-sheet.css`).
4. Eliminación de `MACHINE_TYPE_ICONS` o `.icon` en `IncidentStatusPermissions.js` (la limpieza residual global corresponde a Oleada 6 · M50, `Q6`).
5. Rediseño o limpieza de deuda en `OperationalZoneManagementTab.js` (su único literal hex es dato de usuario `color_hex`, fuera de M49, `Q6`).
6. Solicitudes estructuradas de devolución (`QrRefundRequestBlock`) dentro del estado `ACTIVE_INCIDENT` (`Q4`: requeriría lógica de negocio/backend nueva).
7. *Polling* automático en `PublicRefundTrackingView`, segundo botón *«Copiar enlace de seguimiento»* en Confirmación (`Q5`) y guardias `beforeunload`/borrador sucio en formularios públicos QR (`Q6`).
8. Funcionalidades de Fase 2/3, telemetría IoT/MDB o Modo Oscuro.

---

## 7. Contrato Técnico Asociado

El detalle de clases CSS `.vg-public-*`, mapeo exacto de iconos (`VgIcon`), contratos por componente, lógica de reutilización de contacto, manejo de portapapeles, *skeletons*, timeline de 8 estados `RefundStatus` y matriz completa de pruebas reside en:
- [`specs/technical/ui_redesign_estudio_calido_public_views_contract.md`](../technical/ui_redesign_estudio_calido_public_views_contract.md)

---

## 8. Criterios de Finalización (*Definition of Done*)

1. Aprobación expresa por el Product Owner de esta especificación v1.2 (`Q1`–`Q6`, `QA-1`–`QA-17`, `K1`–`K3` cerrados) y su contrato técnico v1.2 (Puerta SDD Fase 2 superada el 2026-12-21), seguida de `plan.md`, `tasks.md` y `odd/tasks/ui-redesign-estudio-calido-public-views.md`.
2. Migración completa de los 6 archivos públicos a «Estudio Cálido» con `0` emojis UI, `0` literales hex, `0` clases Bootstrap muertas, `0` `window.alert()` y `0` selectores `.btn*`/`.qr-btn*`.
3. Cumplimiento en verde de `PublicViewsZeroEmojiGuardTest.mjs`, `DesignTokenDebtRatchetTest.mjs` (`CEILING = 1`), `LegacyButtonPaletteRetirementTest.mjs`, `MachineCardSanitaryQuarantineTest.mjs`, `QrReportViewTest.php`, `QrReportViewTest.mjs`, `QrPreventiveScanTest.mjs`, `QrInactiveMachineNoticeTest.mjs`, `QrRefundRequestBlockTest.mjs`, `PublicRefundTrackingViewTest.mjs`, `WcagContrastTest.mjs`, `VgIconTest.mjs` (`66`) y `OfflinePwaAssetsAndUiGuardTest.mjs` (`v49`).
4. `public/sw.js` en `vendguard-app-shell-v49`, `docs/design.md` actualizado con Oleada 5, certificación Chromium en los 4 viewports y `php tests/run_all.php` al `100 %` antes de abrir PR contra `new-design`.
