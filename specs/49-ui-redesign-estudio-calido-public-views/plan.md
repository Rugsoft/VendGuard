# Plan de Implementación Técnica: Rediseño Ciudadano «Estudio Cálido» de Vistas Públicas (`49-ui-redesign-estudio-calido-public-views`)

**Módulo:** `49-ui-redesign-estudio-calido-public-views` (Oleada 5 · Vistas Públicas `QrReportView` + `PublicRefundTrackingView` y 4 hijos QR)  
**Rama de Trabajo:** `re-design-public-views` (creada desde `new-design`)  
**Versión:** 1.2 (Alineado con `spec.md` v1.2 y contrato técnico v1.2: `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-17`, `K1`–`K3`)  
**Estado:** Plan Técnico v1.2 · Aprobado (`7/7` tareas completadas · cerrado 2026-12-22)
**Fecha:** Diciembre 2026  
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)  
**Especificación Funcional:** [`specs/49-ui-redesign-estudio-calido-public-views/spec.md`](./spec.md) (`v1.2`) · [`specs/functional/ui_redesign_estudio_calido_public_views_spec.md`](../functional/ui_redesign_estudio_calido_public_views_spec.md)  
**Contrato Técnico:** [`specs/technical/ui_redesign_estudio_calido_public_views_contract.md`](../technical/ui_redesign_estudio_calido_public_views_contract.md) (`v1.2`)  

---

## 1. Objetivo y Estrategia de Implementación

La ejecución implementa el **rediseño estructural ciudadano «Estudio Cálido» (Opción A + Opción 1)** sobre la rama `re-design-public-views`, dividido en **3 bloques secuenciales** (`T-M49-01` a `T-M49-07`). Toda la implementación utiliza **CSS nativo mediante Custom Properties**, **Vue 3 Options API sobre ES Modules** (`K1`) y el catálogo existente `VgIcon.js` (**66 iconos, `0` adiciones**, `QA-11`), con **cero dependencias externas**, **cero cambios en backend PHP (`src/`)**, **cero cambios en `ConnectionStateBanner.js`**, **cero cambios en hojas A4** y **cero migraciones DDL** (**61 tablas**, **67 tipos `ENUM`**, **38 migraciones** intactas).

```mermaid
flowchart TD
    subgraph B1 ["Bloque 1 · SW, CSS .vg-public-* y Estados Bloqueantes QR (T-M49-01..03)"]
        SW["public/sw.js (v48 -> v49)\n+ OfflinePwaAssetsAndUiGuardTest y 9 suites SW"]
        CSS["public/assets/css/design-tokens.css\n(.vg-public-*, prefers-reduced-motion, QA-2, QA-12, QA-16)"]
        BLK["QrSanitaryQuarantineModal (24->0 hex, K3)\nQrSeasonalPauseNotice (15->0 hex)\nQrInactiveMachineNotice (5->0 hex, .vg-badge)"]
    end

    subgraph B2 ["Bloque 2 · Formulario QR, Reembolso y Tracking (T-M49-04..05)"]
        QR["QrRefundRequestBlock + QrReportView (3->0 hex)\nradiogroup QA-13, Q1/QA-14, Q2 LOAD_ERROR,\nQ4/QA-17, Q5 Copiar PIN, Opción 1 goHome()"]
        TR["PublicRefundTrackingView\nAcción Primero, Q3 recarga no destructiva,\nA1 REJECTED (skipped+rejected), Q5 Copiar PIN"]
    end

    subgraph B3 ["Bloque 3 · Guardas, Deuda 48->1, Chromium y Cierre (T-M49-06..07)"]
        GD["PublicViewsZeroEmojiGuardTest.mjs (QA-9)\nDesignTokenDebtRatchetTest 48->1 + triage §6 (QA-8)\ndocs/design.md (Oleada 5)"]
        CR["PublicViewsEstudioCalidoLayoutBrowserTest (4 viewports)\n+ php tests/run_all.php + DocMetricsGuard\n+ traceability-matrix.md"]
    end

    SW --> CSS --> BLK
    B1 --> B2
    QR --> TR
    B2 --> B3
    GD --> CR
```

---

## 2. Inventario Exacto de Ficheros a Modificar y Crear

### 2.1. Infraestructura Compartida (`public/sw.js`, `public/assets/css/design-tokens.css`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/sw.js` | **Modificar** | Elevar `CACHE_NAME` de `'vendguard-app-shell-v48'` a `'vendguard-app-shell-v49'` (`QA-1`). Los 6 archivos públicos ya están incluidos en `APP_SHELL_ASSETS`. |
| `public/assets/css/design-tokens.css` | **Modificar** | Añadir primitivas `.vg-public-*` (`.vg-public-shell`, `.vg-public-header`, `.vg-public-main`, `.vg-public-footer`, `.vg-public-card`, `.vg-public-icon-badge`, `.vg-public-skeleton*`, `.vg-public-spinner`, `.vg-public-radio-group/option`, `.vg-public-method-group/option`, `.vg-public-pin-display`, `.vg-public-timeline` con borde `--color-ink-muted` `QA-16` y estados `complete|current|pending|skipped|rejected`, inputs `>= 16px` en `<= 767px`, `@media (prefers-reduced-motion: reduce)`), migrar colores de §13 `.qr-*` a tokens y **preservar** `.qr-card`, `.qr-card-center`, `.qr-spinner` (`QA-12`). Cero selectores `.btn*`/`.qr-btn*` (`QA-2`). |

### 2.2. Bloque 1 y Bloque 2 — Superficies Públicas Ciudadanas (`6` archivos activos)

| Fichero | Deuda Inicial (Hex / Emojis) | Meta M49 |
| :--- | :---: | :--- |
| `public/assets/js/components/QrSanitaryQuarantineModal.js` | `24` / `4` UI | `0` hex / `0` emojis (`ban`, `thermometer`, `alert-triangle`, `map-pin`), carmesí Art. II, preservando marcadores `QA-3`/`QA-5` y salida `vg-btn-secondary` (`K3`). |
| `public/assets/js/components/QrSeasonalPauseNotice.js` | `15` / `2` UI | `0` hex / `0` emojis (`calendar-off`, `map-pin`), Azul Niebla `--color-info-*`, radio `6px`, preservando `QA-5` y salida `vg-btn-secondary`. |
| `public/assets/js/components/QrInactiveMachineNotice.js` | `5` / `5` UI | `0` hex / `0` emojis (`pause-circle`, `map-pin`, `info`, `lock`, `phone`), retiro clases Bootstrap muertas, `.vg-badge`, CTA `tel:` primario y salida `vg-btn-secondary` (`QA-6`). |
| `public/assets/js/components/QrRefundRequestBlock.js` | `0` / `0` | `<fieldset role="radiogroup">` + `<legend>` táctil (`QA-13`), `.vg-input` `>= 16px`, `aria-describedby` y `aria-invalid` preservado. |
| `public/assets/js/views/QrReportView.js` | `3` / `>= 11` UI + `cat.icon` | `0` hex / `0` emojis, cáscara `.vg-public-shell`, *skeleton*, `<fieldset role="radiogroup">` con `Prioridad sanitaria` (`A3`), error inline foto + `revokeObjectURL` (`QA-17`), precedencia contacto `Q1`/`QA-14`, `LOAD_ERROR` vs `NOT_FOUND` (`Q2`), `ACTIVE_INCIDENT` *«Aportar observación adicional»* + limpieza `submitError` (`Q4`/`QA-17`), `UNDER_WARRANTY` `vg-btn-warning` (`A2`), Confirmación con «Copiar PIN» bajo `v-if="pickup_pin"` + fallback (`Q5`), CTA primario `?track=...` y salida secundaria `goHome()`. |
| `public/assets/js/views/PublicRefundTrackingView.js` | `0` / `1` (`✓`) | `0` hex / `0` emojis, cáscara `.vg-public-shell`, *skeleton* solo en carga inicial (`loading && !refund`), recarga no destructiva + `watch(token)` (`Q3`/`QA-17`), ranura «Acción Primero» (PIN + «Copiar PIN» `Q5` o rectificación `--color-ink-muted`), resumen pastel 8 `RefundStatus`, timeline `REJECTED` paso 3 `skipped` + paso 4 `rejected` (`A1`/`QA-16`), Art. V.4 intacto. |

### 2.3. Pruebas y Documentación Nuevas / Actualizadas

- **Pruebas nuevas:** `tests/unit/PublicViewsZeroEmojiGuardTest.mjs`, `tests/frontend/public_views_estudio_calido_layout_harness.html`, `tests/Support/PublicViewsEstudioCalidoLayoutBrowserRunner.mjs`, `tests/integration/PublicViewsEstudioCalidoLayoutBrowserTest.php`.
- **Pruebas actualizadas:** `OfflinePwaAssetsAndUiGuardTest.mjs` (`QA-1`), 9 suites SW congeladas (`eva_dts_offline_queue.test.mjs`, `N8nChatScopeTest.mjs`, `usage_wear_offline_queue.test.mjs`, `batch_recall_modals.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `restocker_route_view.test.mjs` ×2, `restocking_bi_tab.test.mjs`, `site_service_history_tab.test.mjs`, `unit_economics_bi_tab.test.mjs`), `QrPreventiveScanTest.mjs` (`QA-5`), `QrInactiveMachineNoticeTest.mjs` (`QA-6`), `QrReportViewTest.php` (`QA-4`), `QrReportViewTest.mjs` (`Q1`, `Q2`, `Q4`, `Q5`, `QA-10`, `QA-14`, `QA-17`), `QrRefundRequestBlockTest.mjs`, `PublicRefundTrackingViewTest.mjs` (`A1`, `Q3`, `Q5`, `QA-17`), `DesignTokenDebtRatchetTest.mjs` (`48 → 1`, `QA-8`).
- **Documentación:** `specs/technical/auditoria_arquitectura_triage.md` §6 (`48 → 1`, `QA-8`), `docs/design.md` (Oleada 5 · M49), `README.md`, `docs/features_pendientes.md`, `deploy/local/postgres/README.md` y `specs/49-ui-redesign-estudio-calido-public-views/traceability-matrix.md`.

---

## 3. Exclusiones Explícitas (`Non-Goals`, Art. IV, Art. VI)

- **`src/*` y `database/*`:** `0` cambios en backend PHP, endpoints REST, DTOs (`PublicRefundTrackingDTO.php`) ni esquema PostgreSQL/Supabase.
- **`VgIcon.js`, `ConnectionStateBanner.js` y hojas A4:** `VgIcon.js` permanece en `66` iconos; `qr-print.css`, `metrics-print.css` y `service-sheet.css` intactos.
- **Deuda residual M50 (`Q6`):** `MACHINE_TYPE_ICONS`/`.icon` en `IncidentStatusPermissions.js` y el único hex de `OperationalZoneManagementTab.js` (`color_hex`) se mantienen para Oleada 6 · M50.
- **Flujos excluidos:** devolución estructurada dentro de `ACTIVE_INCIDENT` (`Q4`), *polling* automático en Tracking (`Q6`), botón *«Copiar enlace de seguimiento»* en Confirmación (`Q5`), guardias `beforeunload` (`Q6`), funcionalidades Fase 2/3 y Modo Oscuro.

---

## 4. Restricciones Globales y Focos de Revisión (*Review Focus*)

1. **Retirada de paleta `.btn*`/`.qr-btn*` (`QA-2`):** `LegacyButtonPaletteRetirementTest.mjs` prohíbe cualquier clase/selector que coincida con `/\.(qr-)?btn(?:-[A-Za-z0-9_-]+)?/`. `.qr-btn-spinner` pasa a `.vg-public-spinner`.
2. **Radio de explosión CSS (`QA-12`):** `.qr-card`, `.qr-card-center` y `.qr-spinner` permanecen declarados para `QrLabelModal.js` y `QrBatchPrintView.js`.
3. **Prioridad sanitaria Art. II (`QA-3`, `K3`):** `QrSanitaryQuarantineModal.js` conserva `ALERTA SANITARIA · ARTÍCULO II`, `SANITARY_THERMAL_RISK_LABEL`, `qr-thermal-risk-chip` y `<!-- Alert Title -->`; su botón de salida usa `vg-btn-secondary`.
4. **Validez Vue 3 y WCAG 1.4.11 (`QA-13`, `QA-16`):** `v-model` únicamente en `<input type="radio">` dentro de `<fieldset role="radiogroup">` + `<legend>`; nodos `pending`/`skipped` con borde `--color-ink-muted` (`>= 3:1`).
5. **Privacidad Art. V.4 y precedencia `Q1`/`QA-14`:** cero `assigned_technician`/`technician_phone`/`refund.iban`/`refund.bizum_phone`; `reporter_email` estrictamente opt-in; cuando `refundRequested === true`, los campos visibles de devolución sobrescriben cualquier valor oculto previo.
