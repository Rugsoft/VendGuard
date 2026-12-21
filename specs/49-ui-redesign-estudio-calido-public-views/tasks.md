# Plan de Tareas de Implementación (`tasks.md`): Rediseño Ciudadano «Estudio Cálido» de Vistas Públicas (`49-ui-redesign-estudio-calido-public-views`)

**Módulo:** `49-ui-redesign-estudio-calido-public-views` (Oleada 5 · Vistas Públicas QR + Tracking en 3 Bloques)  
**Versión:** 1.2 (Alineado con `spec.md` v1.2, `plan.md` v1.2 y contrato técnico v1.2: `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-17`, `K1`–`K3`)  
**Estado:** v1.2 · Puerta SDD Fase 2 superada (2026-12-21) · En ejecución (`4/7` tareas)
**Metodología:** SDD (Specification-Driven Development) · TDD · Guardas de Diseño, WCAG AA y Cero Emojis  
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)  

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    T1["T-M49-01: sw.js (v49)\n+ 10 suites SW"] --> T2["T-M49-02: design-tokens.css\n(.vg-public-*, QA-12, QA-16)"]
    T2 --> T3["T-M49-03: 3 hijos QR\n(Quarantine, Pause, Inactive)"]
    T3 --> T4["T-M49-04: QrRefundRequestBlock\n+ QrReportView (Q1,Q2,Q4,Q5)"]
    T4 --> T5["T-M49-05: PublicRefundTrackingView\n(Acción Primero, Q3, A1, Q5)"]
    T5 --> T6["T-M49-06: ZeroEmojiGuard,\nRatchet 48->1 y design.md"]
    T6 --> T7["T-M49-07: Chromium 4 viewports,\nrun_all, DocMetrics y matriz"]
```

| Tarea | Bloque | Descripción Resumida | Estado |
| :--- | :---: | :--- | :---: |
| **`T-M49-01`** | B1 | `public/sw.js` (`v48` → `v49`) + `OfflinePwaAssetsAndUiGuardTest.mjs` y las 9 suites SW congeladas (`QA-1`) | ✅ Completada |
| **`T-M49-02`** | B1 | `public/assets/css/design-tokens.css`: primitivas `.vg-public-*`, `.vg-public-spinner` (`QA-2`), `.vg-public-timeline` (`--color-ink-muted` `QA-16`), `prefers-reduced-motion`, inputs `>= 16px`, preservando `.qr-card`/`.qr-card-center`/`.qr-spinner` (`QA-12`) | ✅ Completada |
| **`T-M49-03`** | B1 | Migración `0` hex / `0` emojis de `QrSanitaryQuarantineModal.js` (`24→0`, `QA-3`, `QA-5`, `K3`), `QrSeasonalPauseNotice.js` (`15→0`, `QA-5`) y `QrInactiveMachineNotice.js` (`5→0`, retiro Bootstrap, `.vg-badge`, `tel:` primario, `QA-6`) | ✅ Completada |
| **`T-M49-04`** | B2 | Rediseño `QrRefundRequestBlock.js` (`<fieldset role="radiogroup">` `QA-13`) + `QrReportView.js` (`3→0` hex, `0` emojis, *skeleton*, `Prioridad sanitaria` `A3`, foto inline + `revokeObjectURL` `QA-17`, precedencia `Q1`/`QA-14`, `LOAD_ERROR` `Q2`, *«Aportar observación adicional»* `Q4`, `vg-btn-warning` `A2`, «Copiar PIN» bajo `v-if="pickup_pin"` `Q5`/`QA-17`, salida secundaria `goHome()`) | ✅ Completada |
| **`T-M49-05`** | B2 | Rediseño `PublicRefundTrackingView.js` (cáscara `.vg-public-shell`, *skeleton* solo en carga inicial, recarga no destructiva + `watch(token)` `Q3`/`QA-17`, «Acción Primero» + «Copiar PIN» `Q5`, 8 badges pastel, timeline `REJECTED` paso 3 `skipped` + paso 4 `rejected` `A1`/`QA-16`, `0` `✓` literal, Art. V.4) | ⏳ Pendiente |
| **`T-M49-06`** | B3 | Nueva guarda `tests/unit/PublicViewsZeroEmojiGuardTest.mjs` (`QA-9`), bajada `CEILING` `48 → 1` en `DesignTokenDebtRatchetTest.mjs` + `auditoria_arquitectura_triage.md` §6 (`QA-8`), y cierre Oleada 5 en `docs/design.md` | ⏳ Pendiente |
| **`T-M49-07`** | B3 | Certificación Chromium 4 viewports (`PublicViewsEstudioCalidoLayoutBrowserTest.php`), `php tests/run_all.php` al `100 %`, sincronización `DocMetricsGuard` y `traceability-matrix.md` | ⏳ Pendiente |

---

## Detalle de Tareas

- [x] **T-M49-01 · Service Worker `public/sw.js` (`v48` → `v49`) y 10 suites congeladas de versión SW**
  - **Requisitos:** `RF-06.2`, `D6`, `QA-1`.
  - **Ficheros:**
    - Modificar: `public/sw.js`.
    - Test (modificar): `tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`, `tests/unit/eva_dts_offline_queue.test.mjs`, `tests/unit/N8nChatScopeTest.mjs`, `tests/unit/usage_wear_offline_queue.test.mjs`, `tests/frontend/batch_recall_modals.test.mjs`, `tests/frontend/coordinator_product_loading_tab.test.mjs`, `tests/frontend/restocker_route_view.test.mjs`, `tests/frontend/restocking_bi_tab.test.mjs`, `tests/frontend/site_service_history_tab.test.mjs`, `tests/frontend/unit_economics_bi_tab.test.mjs`.
  - **Interfaces / Contratos:** `CACHE_NAME` pasa de `'vendguard-app-shell-v48'` a `'vendguard-app-shell-v49'`.
  - **TDD (RED → GREEN):**
    - RED: actualizar a `v49` las 10 suites y observar el fallo con `public/sw.js` aún en `v48`.
    - GREEN: subir `CACHE_NAME` en `public/sw.js` a `'vendguard-app-shell-v49'`.
  - **Comando de verificación:**
    `node --test tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs tests/unit/eva_dts_offline_queue.test.mjs tests/unit/N8nChatScopeTest.mjs tests/unit/usage_wear_offline_queue.test.mjs tests/frontend/batch_recall_modals.test.mjs tests/frontend/coordinator_product_loading_tab.test.mjs tests/frontend/restocker_route_view.test.mjs tests/frontend/restocking_bi_tab.test.mjs tests/frontend/site_service_history_tab.test.mjs tests/frontend/unit_economics_bi_tab.test.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — solo bump de versión SW alineado en todas las suites).
  - **Cierre (2026-12-21):** RED observado antes de editar producción: `node --test` exit `1` con las 10 suites SW en fallo al exigir `'vendguard-app-shell-v49'` frente a `public/sw.js` aún en `v48` (`OfflinePwaAssetsAndUiGuardTest`, `eva_dts_offline_queue`, `N8nChatScopeTest`, `usage_wear_offline_queue`, `batch_recall_modals`, `coordinator_product_loading_tab`, `restocker_route_view` ×2, `restocking_bi_tab`, `site_service_history_tab`, `unit_economics_bi_tab`). GREEN: `public/sw.js` eleva `CACHE_NAME` a `'vendguard-app-shell-v49'` y las 10 suites pasan `10/10` (exit `0`). Evidencia: `node --check` limpio en `public/sw.js` y las 10 suites; `git diff --check` limpio; guardas transversales `LegacyButtonPaletteRetirementTest.mjs`, `FrontendTemplateCompileTest.mjs`, `WcagContrastTest.mjs` y `DesignTokenDebtRatchetTest.mjs` en verde (exit `0`); `0` referencias residuales a `v48` en `public/` y `tests/`; `0` cambios en `src/`, `database/`, `VgIcon.js`, `ConnectionStateBanner.js`, hojas A4 y `constitution.md`.

- [x] **T-M49-02 · Primitivas CSS `.vg-public-*` y refactor de §13 `.qr-*` en `design-tokens.css`**
  - **Requisitos:** `RF-01`, `RNF-01`–`RNF-04`, `D1`, `QA-2`, `QA-12`, `QA-16`.
  - **Ficheros:**
    - Modificar: `public/assets/css/design-tokens.css`.
    - Test (verificar): `tests/unit/LegacyButtonPaletteRetirementTest.mjs`, `tests/unit/WcagContrastTest.mjs`, `php tests/unit/DesignTokensTest.php`.
  - **Interfaces / Contratos:**
    - Añadir `.vg-public-shell`, `.vg-public-header`, `.vg-public-header__inner`, `.vg-public-main`, `.vg-public-footer`, `.vg-public-card`, `.vg-public-icon-badge`, `.vg-public-skeleton`, `.vg-public-skeleton-line`, `.vg-public-spinner`, `.vg-public-radio-group`, `.vg-public-radio-option`, `.vg-public-method-group`, `.vg-public-method-option`, `.vg-public-pin-display`, `.vg-public-timeline` (`complete|current|pending|skipped|rejected`, borde `--color-ink-muted` `QA-16`), `.vg-public-details`, `.vg-public-refund-block`, `.sr-only` si no existe, inputs `>= 16px` en `<= 767px`, `@media (prefers-reduced-motion: reduce)`.
    - Preservar `.qr-card`, `.qr-card-center`, `.qr-spinner` (`QA-12`) migrando sus colores internos a tokens y `@keyframes qr-pulse` sin naranja literal.
    - Prohibido cualquier selector `.btn*` o `.qr-btn*` (`QA-2`).
  - **TDD (RED → GREEN):**
    - Verificar guardas base antes y después; ejecutar `LegacyButtonPaletteRetirementTest.mjs`, `WcagContrastTest.mjs` y `DesignTokensTest.php`.
  - **Comando de verificación:**
    `node --test tests/unit/LegacyButtonPaletteRetirementTest.mjs tests/unit/WcagContrastTest.mjs` y `php tests/unit/DesignTokensTest.php`
  - **Riesgo estimado:** Medio (`Risk: item 3` — `design-tokens.css` es compartido por toda la aplicación y `QrLabelModal`/`QrBatchPrintView` consumen `.qr-*`).
  - **Cierre (2026-12-21):** RED observado antes de tocar producción CSS: nuevas aserciones del Grupo 7 en `DesignTokensTest.php` (8) y del Grupo 8 en `WcagContrastTest.mjs` (3) fallaron contra el CSS previo (faltaban las 19 primitivas `.vg-public-*`/`.sr-only`, los 5 estados del timeline, el refactor a tokens de §13 y los bordes `--color-ink-muted` de pending/skipped/opciones táctiles). GREEN: `design-tokens.css` declara las primitivas públicas (cáscara `max-width: 560px`, cabecera sticky, tarjeta, icon-badge, skeleton, spinner, radios/método con objetivos táctiles `44px`, PIN display, timeline con `pending` sólido y `skipped` discontinuo sobre `--color-ink-muted`, details, refund-block), inputs `16px`/`44px` en `<= 767px`, `prefers-reduced-motion`, y migra §13 `.qr-header`/`.qr-card`/`.qr-machine-chip-card`/`.qr-footer` y `@keyframes qr-pulse` a tokens (`--color-surface-card`, `--shadow-card`, `color-mix(... var(--color-urgency-high) ...)`), preservando `.qr-card`/`.qr-card-center`/`.qr-spinner`. Evidencia: `node --test` 2/2 suites (18/18 y 40/40 aserciones, exit `0`); `php tests/unit/DesignTokensTest.php` 42/42 (exit `0`); `node --check` limpio y `php -l` sin errores; `git diff --check` limpio; guardas transversales (`LegacyButtonPaletteRetirementTest.mjs`, `FrontendTemplateCompileTest.mjs`, `WcagContrastTest.mjs`, `DesignTokenDebtRatchetTest.mjs`) 4/4 en verde (exit `0`); `0` selectores `.btn*`/`.qr-btn*`; `0` cambios en `src/`, `database/`, `VgIcon.js`, `ConnectionStateBanner.js`, hojas A4 y `constitution.md`. **Risk:** item 3.

- [x] **T-M49-03 · Migración de los 3 componentes bloqueantes QR (`44 → 0` hex, `11 → 0` emojis)**
  - **Requisitos:** `RF-03.2`, `RF-03.3`, `RF-05`, `D3`, `D5`, `C6`, `QA-3`, `QA-5`, `QA-6`, `K3`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/QrSanitaryQuarantineModal.js`, `public/assets/js/components/QrSeasonalPauseNotice.js`, `public/assets/js/components/QrInactiveMachineNotice.js`.
    - Test (modificar / verificar): `tests/unit/QrPreventiveScanTest.mjs` (`QA-5`), `tests/unit/QrInactiveMachineNoticeTest.mjs` (`QA-6`), `tests/unit/MachineCardSanitaryQuarantineTest.mjs` (`QA-3`), `tests/unit/LegacyButtonPaletteRetirementTest.mjs`, `tests/unit/FrontendTemplateCompileTest.mjs`.
  - **Interfaces / Contratos:**
    - `QrSanitaryQuarantineModal.js`: `0` hex, `0` emojis (`ban`, `thermometer`, `alert-triangle`, `map-pin`), preserva `qr-thermal-risk-chip`, `data-testid="quarantine-thermal-risk-badge"`, `{{ thermalRiskLabel }}`, `<!-- Alert Title -->`, `ALERTA SANITARIA · ARTÍCULO II`, textos regulatorios y salida `vg-btn-secondary` (`K3`).
    - `QrSeasonalPauseNotice.js`: `0` hex, `0` emojis (`calendar-off`, `map-pin`), Azul Niebla `--color-info-*`, radio `6px`, salida `vg-btn-secondary`.
    - `QrInactiveMachineNotice.js`: `0` hex, `0` emojis (`pause-circle`, `map-pin`, `info`, `lock`, `phone`), retiro clases Bootstrap muertas, `<span class="vg-badge vg-badge--warning">Inactiva</span>`, CTA `tel:` primario cuando hay teléfono y salida `btn-inactive-home` secundaria.
  - **TDD (RED → GREEN):**
    - RED: actualizar `QrPreventiveScanTest.mjs` L139 (`ban`) / L185 (`calendar-off`) y `QrInactiveMachineNoticeTest.mjs` L117 (`vg-badge`); observar fallo.
    - GREEN: migrar los 3 componentes.
  - **Comando de verificación:**
    `node --test tests/unit/QrPreventiveScanTest.mjs tests/unit/QrInactiveMachineNoticeTest.mjs tests/unit/MachineCardSanitaryQuarantineTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs tests/unit/FrontendTemplateCompileTest.mjs`
  - **Riesgo estimado:** Alto (`Risk: item 2, item 3` — superficie constitucional Art. II de cuarentena sanitaria y contratos compartidos con Portal de Sede).
  - **Cierre (2026-12-21):** RED observado antes de tocar producción: la actualización de `QrPreventiveScanTest.mjs` (`QA-5`: 8 aserciones en fallo), `QrInactiveMachineNoticeTest.mjs` (`QA-6`: 6 aserciones en fallo) y `MachineCardSanitaryQuarantineTest.mjs` (`QA-3`: 2 aserciones en fallo) ejecutada contra los 3 componentes previos produjo exit `1` en 3 de las 5 suites oficiales. GREEN: `QrSanitaryQuarantineModal.js` (`24→0` hex, `4→0` emojis) migrado a `<VgIcon>` (`ban`, `thermometer`, `alert-triangle`, `map-pin`) y tokens (`--color-error-bg/border/text`, `--color-surface-card`, `--color-surface-1`, `--color-hairline`, `--color-ink`, `--color-ink-secondary`, `--color-ink-muted`, `--color-primary-dark`), preservando `data-testid="quarantine-card"`, `'ALERTA SANITARIA · ARTÍCULO II'` con radio `--radius-badge` (`6px`, no `20px`), `qr-thermal-risk-chip` + `data-testid="quarantine-thermal-risk-badge"` + `{{ thermalRiskLabel }}`, `<!-- Alert Title -->` y textos regulatorios, con salida `vg-btn vg-btn-lg vg-btn-secondary w-100` *«Ir a la portada de VendGuard»* (`K3`); `QrSeasonalPauseNotice.js` (`15→0` hex, `2→0` emojis) migrado a `<VgIcon>` (`calendar-off`, `map-pin`), Azul Niebla (`--color-info-bg/border/text`), radio `--radius-badge` y salida secundaria; `QrInactiveMachineNotice.js` (`5→0` hex, `5→0` emojis) migrado a `<VgIcon>` (`pause-circle`, `map-pin`, `info`, `lock`, `phone`), sin clases Bootstrap muertas, badge `<span class="vg-badge vg-badge--warning">Inactiva</span>` con tokens `--color-warning-*`, CTA `tel:` primario (`vg-btn vg-btn-lg vg-btn-primary w-100`) cuando hay `effectivePhone` y salida `btn-inactive-home` secundaria. Evidencia: comando oficial `node --test` 5/5 suites en verde (exit `0`): `QrPreventiveScanTest.mjs` 38/38, `QrInactiveMachineNoticeTest.mjs` 30/30, `MachineCardSanitaryQuarantineTest.mjs` 32/32, `LegacyButtonPaletteRetirementTest.mjs` 18/18 (112 plantillas, 5 hojas) y `FrontendTemplateCompileTest.mjs` 15/15 (91 plantillas, 6704 expresiones); `node --check` limpio en los 3 componentes y los 3 tests; `git diff --check` limpio; guardas transversales (`LegacyButtonPaletteRetirementTest.mjs`, `FrontendTemplateCompileTest.mjs`, `WcagContrastTest.mjs` 40/40 y `DesignTokenDebtRatchetTest.mjs` 3/3, contador `48 → 4` hex) 4/4 en verde (exit `0`); `0` cambios en `src/`, `database/`, `VgIcon.js`, `ConnectionStateBanner.js`, hojas A4 y `constitution.md`. **Risk:** item 2, item 3.

- [x] **T-M49-04 · Rediseño de `QrRefundRequestBlock.js` y `QrReportView.js` (`3 → 0` hex, `0` emojis, Opción A + Opción 1)**
  - **Requisitos:** `RF-01`, `RF-02`, `RF-03.1`, `RF-03.4`, `RF-03.5`, `RF-05`, `D1`–`D3`, `D5`, `C1`–`C3`, `C5`, `Q1`, `Q2`, `Q4`, `Q5`, `A2`, `A3`, `QA-2`, `QA-4`, `QA-7`, `QA-10`, `QA-13`, `QA-14`, `QA-15`, `QA-17`.
  - **Ficheros:**
    - Modificar: `public/assets/js/components/QrRefundRequestBlock.js`, `public/assets/js/views/QrReportView.js`.
    - Test (modificar / verificar): `tests/unit/QrReportViewTest.php` (`QA-4`), `tests/unit/QrReportViewTest.mjs`, `tests/unit/QrRefundRequestBlockTest.mjs`, `tests/unit/PreventiveTabsTest.mjs`, `tests/unit/ConnectionStateBannerTest.mjs`, `tests/unit/LegacyButtonPaletteRetirementTest.mjs`, `tests/unit/FrontendTemplateCompileTest.mjs`.
  - **Interfaces / Contratos:**
    - `QrRefundRequestBlock.js`: `<fieldset role="radiogroup" id="refund-compensation-method" data-testid="refund-compensation-method">` + `<legend>` + `<input type="radio" v-model="compensationMethod" @change="publishClaim" />` (`QA-13`), `.vg-input` `>= 16px`, `aria-describedby` y `aria-invalid` preservado.
    - `QrReportView.js`: cáscara `.vg-public-shell`, *skeleton* en `loading`, `machine-locked-chip` con `MACHINE_TYPE_VG_ICONS` + `<VgIcon name="lock" />`, `<fieldset role="radiogroup" id="category-select" data-testid="category-select">` con `Prioridad sanitaria` en `TEMPERATURE_COLD` si `isPerishable` (`A3`), `photoError` inline sin `window.alert()` + `revokePhotoPreview()` en reemplazo/invalidez/limpieza/`beforeUnmount()` (`QA-17`), precedencia total de `refundClaim` visible sobre `reporterName`/`reporterPhone` ocultos excluyendo correo en `contact_phone` (`Q1`/`QA-14`), `LOAD_ERROR` vs `NOT_FOUND` (`Q2`), `ACTIVE_INCIDENT` *«Aportar observación adicional»* + limpieza `submitError` al cancelar (`Q4`/`QA-17`), `UNDER_WARRANTY` `vg-btn-warning` (`A2`), Confirmación con «Copiar PIN» bajo `v-if="submittedTicket.refund.pickup_pin"` + fallback (`Q5`/`QA-17`) + `clearTimeout` en `beforeUnmount()`, CTA primario `?track=...`, salida secundaria *«Ir a la portada de VendGuard»*, `.vg-public-spinner` (`QA-2`).
  - **TDD (RED → GREEN):**
    - RED: actualizar `QrReportViewTest.php` L68 (`<VgIcon name="lock"` + `Bloqueada en selección`) y añadir pruebas en `QrReportViewTest.mjs` para `Q1`/`QA-14`, `Q2` (`LOAD_ERROR`), `Q4`, `Q5` (`copyPickupPin` fallback), `photoError` y `cancelCommentForm()`; observar fallo.
    - GREEN: implementar ambos componentes.
  - **Comando de verificación:**
    `php tests/unit/QrReportViewTest.php` y `node --test tests/unit/QrReportViewTest.mjs tests/unit/QrRefundRequestBlockTest.mjs tests/unit/PreventiveTabsTest.mjs tests/unit/ConnectionStateBannerTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs tests/unit/FrontendTemplateCompileTest.mjs`
  - **Riesgo estimado:** Alto (`Risk: item 2, item 3` — privacidad Art. V.4, subida de archivos Art. V.5, envío de correos opt-in RF-02.4 y captura de reembolso).
  - **Cierre (2026-12-21):** RED observado antes de tocar producción: en `node --test tests/unit/QrReportViewTest.mjs tests/unit/QrRefundRequestBlockTest.mjs` exit `1` con fallos en `QrRefundRequestBlockTest.mjs` (`2/22` en fallo: registro de `VgIcon` + radiogroup táctil `QA-13`, tokens `.vg-input`/`aria-describedby`) y en el Caso 7 de `QrReportViewTest.mjs` (7.1–7.10+ observados: sin `VgIcon` en `components`, plantilla antigua sin `.vg-public-shell`/skeleton/spinner, emojis `🛡 ℹ ✅ 🙏 ⚠ 📞 🔒 📍 💬 🛡 🔄 🚀`, hex legados, `<select>` de categoría, `alert()` en foto >5 MB, sin `machineTypeIcon`/`photoError`/`revokePhotoPreview`/`copyPickupPin`/`cancelCommentForm`), más la aserción nueva de `QrReportViewTest.php` 2.1 (`<VgIcon name="lock"` + `Bloqueada en selección`) contra la plantilla previa con `🔒`. GREEN: `QrRefundRequestBlock.js` registra `VgIcon`, adopta `.vg-public-refund-block`, checkbox táctil `>= 44px`, campos `.vg-input`/`.vg-label`/`.vg-field-error`, `aria-describedby` + `aria-invalid` preservado, y sustituye el `<select>` por `<fieldset role="radiogroup" id="refund-compensation-method" data-testid="refund-compensation-method">` + `<legend>` con 3 `<label class="vg-public-method-option">` y radios nativos `class="sr-only"` (`EN_MANO_SEDE` bajo `hasPhysicalReception`, `BIZUM`, `TRANSFERENCIA_BANCARIA`), preservando exports, validadores, mensajes y emits. `QrReportView.js` registra `VgIcon`, importa `MACHINE_TYPE_VG_ICONS`, añade datos `photoError`/`pinCopied`/`pinCopyFeedback`/`pinCopyError`/`pinCopyTimer`, computed `machineTypeIcon()`, helper compartido `isEmailLike()` usado por `describeEmailError()`, `LOAD_ERROR` transitorio (`status === 0`, `>= 500`, `REQUEST_TIMEOUT`, `NETWORK_ERROR`) vs `NOT_FOUND` en `resolveMachine()`, `handlePhotoChange()` inline (>5 MB / tipo inválido, sin `window.alert()`, limpia `input.value`), `revokePhotoPreview()` en reemplazo/invalidez/`clearPhoto()`/`beforeUnmount()` y `clearTimeout(pinCopyTimer)`, precedencia `refundName`/`refundContact`/`effectiveReporterName`/`effectiveReporterPhone` (correo en `contact_phone` ⇒ `reporter_phone: null`, sin auto-rellenar `reporter_email`), `copyPickupPin()` con degradación `navigator.clipboard.writeText()` → `textarea` + `document.execCommand('copy')` → aviso `'No se pudo copiar; anota el PIN mostrado arriba'` en `aria-live="polite"` y «Copiado» ~2 s, `cancelCommentForm()` cerrando y limpiando `submitError`. Plantilla migrada a `.vg-public-shell`/`header`/`main`/`footer` con `0` emojis (salvo `©` legal) y `0` hex: skeleton + spinner, `machine-locked-chip` con `machineTypeIcon`, `Bloqueada en selección` (`VgIcon lock`/`map-pin`, `tabular-nums`), `perishable-health-banner` tokenizado, `<fieldset role="radiogroup" id="category-select" data-testid="category-select">` con 5 radios `vg-public-radio-option` + `Prioridad sanitaria` en `TEMPERATURE_COLD` perecedero, contacto plegado en `.vg-public-details` (o solo correo con `'Tu correo no se publica.'` cuando hay devolución), foto con `photoError` `role="alert"` + `aria-describedby`, confirmación con ticket `tabular-nums`, resguardo `refund-receipt-card` con PIN `vg-public-pin-display` + `Copiar PIN` bajo `v-if="submittedTicket.refund.pickup_pin"`, CTA primario `Seguir mi devolución` y salida secundaria `Ir a la portada de VendGuard`, `LOAD_ERROR` (`No pudimos conectar con el servicio` + `Reintentar` + `goHome()`), `NOT_FOUND` con `tel:` primario, `ACTIVE_INCIDENT` (testids preservados, `Aportar observación adicional`, botón Cancelar con `cancelCommentForm`), `UNDER_WARRANTY` con `vg-btn-warning`, sin `assigned_technician`/`technician_phone`. Evidencia: `php tests/unit/QrReportViewTest.php` `11/11` (exit `0`, runner Node `75/75`); comando oficial `node --test` 6/6 suites en verde (exit `0`): `QrReportViewTest.mjs` `75/75` (incluye 7.1–7.27), `QrRefundRequestBlockTest.mjs` `22/22`, `PreventiveTabsTest.mjs`, `ConnectionStateBannerTest.mjs`, `LegacyButtonPaletteRetirementTest.mjs` y `FrontendTemplateCompileTest.mjs`; `node --check` limpio en ambos componentes y suites tocadas; `php -l` sin errores; `git diff --check` limpio; guardas transversales `WcagContrastTest.mjs` y `DesignTokenDebtRatchetTest.mjs` en verde (exit `0`); suites QR relacionadas (`QrInactiveMachineNoticeTest`, `QrPreventiveScanTest`, `RootCauseTaxonomyFrontendAndPwaTest`, `TieredSlaFrontendTest`, `TroubleshootingGuideSurfacesGuardTest`) y `ConstitutionalAuditTest.php` (`46/46`) en verde; `0` hex y `0` emojis en `QrReportView.js` y `QrRefundRequestBlock.js`; `0` cambios en `src/`, `database/`, `VgIcon.js`, `ConnectionStateBanner.js`, hojas A4 y `constitution.md`. **Risk:** item 2, item 3.

- [ ] **T-M49-05 · Rediseño de `PublicRefundTrackingView.js` («Acción Primero», `Q3`, `A1`, `Q5`)**
  - **Requisitos:** `RF-01`, `RF-04`, `D1`, `D4`, `C3`, `C4`, `Q3`, `Q5`, `A1`, `QA-7`, `QA-15`, `QA-16`, `QA-17`.
  - **Ficheros:**
    - Modificar: `public/assets/js/views/PublicRefundTrackingView.js`.
    - Test (modificar / verificar): `tests/unit/PublicRefundTrackingViewTest.mjs`, `tests/unit/LegacyButtonPaletteRetirementTest.mjs`, `tests/unit/FrontendTemplateCompileTest.mjs`.
  - **Interfaces / Contratos:**
    - Cáscara `.vg-public-shell` (`VendGuard` + `Seguimiento`, pie con `©`).
    - *Skeleton* solo en carga inicial (`loading && !refund`). Recarga no destructiva tras `PATCH` exitoso (`rectificationSubmitted = true`, computed `canRectify` incluye `&& !this.rectificationSubmitted` preservando literal `v-if="canRectify"`, `reloadErrorMessage` + `Reintentar actualización`, `Q3`), `watch: { token }` reseteando estado transitorio (`QA-17`) y `clearTimeout(this.pinCopyTimer)` en `beforeUnmount()`.
    - Ranura «Acción Primero» arriba del resumen: `pickup-pin-card` (Salvia + «Copiar PIN» `Q5`) o rectificación (Arena + borde `--color-ink-muted` `>= 3:1`, `aria-describedby`).
    - Resumen con 8 badges pastel semánticos, importe `tabular-nums`, metadatos con `<VgIcon>`.
    - Timeline vertical `tracking-timeline vg-public-timeline` con `0` `✓` literal, nodos `pending`/`skipped` con borde `--color-ink-muted` (`QA-16`), y en `REJECTED` (`A1`): `[2]` `skipped` (*«Tramitación no aplicable»*) + `[3]` `rejected` (*«Solicitud desestimada»*, `<VgIcon name="x-circle" />` carmesí).
  - **TDD (RED → GREEN):**
    - RED: añadir pruebas en `PublicRefundTrackingViewTest.mjs` para `A1` (`REJECTED`), orden «Acción Primero», recarga no destructiva (`Q3`), reseteo al cambiar `token` (`QA-17`), fallback `copyPickupPin()` (`Q5`) y ausencia de `✓` literal; observar fallo.
    - GREEN: implementar `PublicRefundTrackingView.js`.
  - **Comando de verificación:**
    `node --test tests/unit/PublicRefundTrackingViewTest.mjs tests/unit/LegacyButtonPaletteRetirementTest.mjs tests/unit/FrontendTemplateCompileTest.mjs`
  - **Riesgo estimado:** Medio (`Risk: item 2` — manejo de token anónimo de seguimiento y privacidad Art. V.4).

- [ ] **T-M49-06 · Guarda `PublicViewsZeroEmojiGuardTest.mjs`, trinquete hex `48 → 1` y cierre `docs/design.md`**
  - **Requisitos:** `RF-06.1`, `D6`, `QA-8`, `QA-9`, `QA-11`.
  - **Ficheros:**
    - Crear: `tests/unit/PublicViewsZeroEmojiGuardTest.mjs`.
    - Modificar: `tests/unit/DesignTokenDebtRatchetTest.mjs` (`CEILING = 48` → `1`), `specs/technical/auditoria_arquitectura_triage.md` §6 (`48` → `1`), `docs/design.md` (cierre Oleada 5 · M49).
  - **Interfaces / Contratos:**
    - `PublicViewsZeroEmojiGuardTest.mjs` audita los 6 archivos: `0` `\p{Extended_Pictographic}` y `0` `[★✕✓✗✘]` (excluyendo `©` legal U+00A9), `0` consumo de `.icon`/`MACHINE_TYPE_ICONS`, `0` hex literales, auto-pruebas sintéticas y verificación de cierre M49 en `docs/design.md`.
    - `DesignTokenDebtRatchetTest.mjs` congela `CEILING = 1` en sincronía con `auditoria_arquitectura_triage.md` §6.
  - **TDD (RED → GREEN):**
    - RED: ejecutar `PublicViewsZeroEmojiGuardTest.mjs` antes de actualizar `docs/design.md` y comprobar fallo de cierre documental.
    - GREEN: bajar `CEILING = 1`, sincronizar triage §6 y añadir párrafo Oleada 5 en `docs/design.md`.
  - **Comando de verificación:**
    `node --test tests/unit/PublicViewsZeroEmojiGuardTest.mjs tests/unit/DesignTokenDebtRatchetTest.mjs tests/unit/VgIconTest.mjs tests/unit/WcagContrastTest.mjs`
  - **Riesgo estimado:** Bajo (`Risk: none` — guardas y documentación sincronizadas).

- [ ] **T-M49-07 · Certificación Chromium 4 viewports, batería global `run_all.php`, `DocMetricsGuard` y `traceability-matrix.md`**
  - **Requisitos:** `RF-06.2`, `RNF-01`–`RNF-06`, `D6`.
  - **Ficheros:**
    - Crear: `tests/frontend/public_views_estudio_calido_layout_harness.html`, `tests/Support/PublicViewsEstudioCalidoLayoutBrowserRunner.mjs`, `tests/integration/PublicViewsEstudioCalidoLayoutBrowserTest.php`, `specs/49-ui-redesign-estudio-calido-public-views/traceability-matrix.md`.
    - Modificar (sincronización `DocMetricsGuard`): `README.md`, `docs/features_pendientes.md`, `deploy/local/postgres/README.md`, `plan.md`, `tasks.md`.
  - **Interfaces / Contratos:**
    - Certificar en Chromium (`360×800`, `768×1024`, `1280×720`, `1440×900`): `0` errores JS, `0` desbordamiento horizontal, `0` emojis visibles en DOM, objetivos táctiles `>= 44px`, inputs `>= 16px` en `360×800`, contraste Art. II en cuarentena, «Acción Primero» visible en Tracking y estado `REJECTED` diferenciado.
    - Ejecutar `php tests/run_all.php` al `100 %`, sincronizar `DocMetricsGuard` y verificar `0` cambios en `src/`, `database/`, `VgIcon.js`, `ConnectionStateBanner.js`, hojas A4 y `constitution.md`.
  - **Comando de verificación:**
    `php tests/integration/PublicViewsEstudioCalidoLayoutBrowserTest.php` y `php tests/run_all.php`
  - **Riesgo estimado:** Bajo (`Risk: none` — certificación final y sincronización documental).
