# Plan de Implementación Técnica: Rediseño Mobile-First «Estudio Cálido» del Reponedor de Ruta (`48-ui-redesign-estudio-calido-restocker-mobile`)

**Módulo:** `48-ui-redesign-estudio-calido-restocker-mobile` (Oleada 4 · Reponedor Móvil `RestockerRouteView`)
**Rama de Trabajo:** `re-design-restocker-mobile` (creada desde `new-design`)<br>
**Versión:** 1.2 (Alineado con `spec.md` v1.2 y contrato técnico v1.2: `D1`–`D6`, `C1`–`C7`, `Q1`–`Q6`, `QA-1`–`QA-15`, `K1`–`K3`)<br>
**Estado:** Plan Técnico v1.2 · Módulo 48 cerrado (`8/8` tareas completadas; Fases 3–5 ejecutadas y verificadas)<br>
**Fecha de cierre:** 2026-12-21<br>
**Fecha:** Diciembre 2026<br>
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)
**Especificación Funcional:** [`specs/48-ui-redesign-estudio-calido-restocker-mobile/spec.md`](./spec.md) (`v1.2`) · [`specs/functional/ui_redesign_estudio_calido_restocker_mobile_spec.md`](../functional/ui_redesign_estudio_calido_restocker_mobile_spec.md)
**Contrato Técnico:** [`specs/technical/ui_redesign_estudio_calido_restocker_mobile_contract.md`](../technical/ui_redesign_estudio_calido_restocker_mobile_contract.md) (`v1.2`)

---

## 1. Objetivo y Estrategia de Implementación

La ejecución implementa el **Shell móvil de una mano (4 destinos) + Asistente de Visita In Situ (Opción A)** en modo *Operate* («Estudio Cálido» mobile-first) sobre la rama `re-design-restocker-mobile`, dividido en **3 bloques secuenciales** (`T-M48-01` a `T-M48-08`). Toda la implementación usa exclusivamente **CSS nativo mediante Custom Properties**, **Vue 3 Options API sobre ES Modules** (ratificación `K1`), **hojas inline `.vg-restock-modal-sheet`** (`92dvh`, escala `z-index` `60 < 80 < 90 < 95..98` y pila `Escape` LIFO sin tocar `ModalDialog.js`, `QA-12`) e **iconografía SVG lineal nativa ya existente** (`VgIcon.js`, `66` iconos, `0` adiciones), con **cero dependencias externas**, **cero cambios en backend PHP (`src/`)**, **cero cambios en la lógica interna de las 6 colas offline** y **cero migraciones DDL** (**61 tablas**, **67 tipos `ENUM`**, **38 migraciones** intactas).

```mermaid
flowchart TD
    subgraph B1 ["Bloque 1 · SW, Cáscara Consolidada y Shell (T-M48-01..03)"]
        SW["public/sw.js (v47 -> v48)\n+ OfflinePwaAssetsAndUiGuardTest y 9 suites SW"]
        SH["app.js (isRestockerAuthenticated)\n+ AppNavbar.js (.vg-navbar--restocker-session, Reponedor)\n+ styles.css (.vg-restock-*, z-index, @media print)"]
        RV["RestockerRouteView.js shell: cabecera ~62px,\nArt. II transversal (K3), 4 pestañas, filtros Q6,\ntarjetas podadas y sheets (••• Más, Turno, Offline Q1)"]
    end

    subgraph B2 ["Bloque 2 · Hojas 92dvh, Visita Opción A y Mapa (T-M48-04..05)"]
        MD["11 modales inline -> .vg-restock-modal-sheet (92dvh)\npila Escape LIFO, Visita Opción A (Q3), is*Dirty (Q5)"]
        MP["RestockerRouteMapModal.js\n(3 emojis UI -> 0, tokens --color-chart-*, QA-4)"]
    end

    subgraph B3 ["Bloque 3 · Guardas, Chromium y Cierre Global (T-M48-06..08)"]
        GD["RestockerMobileZeroEmojiGuardTest.mjs\n+ docs/design.md + docs/features_pendientes.md (Q4)"]
        CR["RestockerMobileEstudioCalidoLayoutBrowserTest (4 viewports)\n+ alineación QA-5, QA-6, QA-7 en runners existentes"]
        CL["php tests/run_all.php + DocMetricsGuard\n+ traceability-matrix.md"]
    end

    SW --> SH
    SH --> RV
    B1 --> B2
    MD --> MP
    B2 --> B3
    GD --> CR
    CR --> CL
```

---

## 2. Inventario Exacto de Ficheros a Modificar y Crear

### 2.1. Infraestructura Compartida y Shell Móvil (`app.js`, `AppNavbar.js`, `styles.css`, `public/sw.js`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/sw.js` | **Modificar** | Elevar `CACHE_NAME` de `'vendguard-app-shell-v47'` a `'vendguard-app-shell-v48'` (`QA-1`). |
| `public/assets/js/app.js` | **Modificar** | Añadir `isRestockerAuthenticated` (`Boolean(store.state.user && store.state.user.role === 'RESTOCKER' && store.state.token)`) y ocultar `.vg-profile-bar` cuando `currentView === 'restocker' && isRestockerAuthenticated` (manteniendo State A). |
| `public/assets/js/components/AppNavbar.js` | **Modificar** | Añadir `isRestockerSession`, aplicar `.vg-navbar--restocker-session` (`QA-12`), corregir `roleLabel` de `RESTOCKER` a `'Reponedor'`, incluir `isRestockerSession` en el selector compacto de perfil y conservar intacta `.vg-navbar__session` bajo `v-else-if="user"` (`QA-9`). Sin guardia de logout sobre las 6 colas (`Q4`). |
| `public/assets/css/styles.css` | **Modificar** | Añadir `.vg-navbar--restocker-session` (`<= 640 px` en paridad con `.vg-navbar--technician-session`), `.vg-restock-shell`, `.vg-restock-header` (`flex-wrap: nowrap`), `.vg-restock-bottom-nav` (`z-index: 60`, fija `< 768 px` y superior `>= 768 px` hasta `720 px`), `.vg-restock-filter-strip`, `.vg-restock-stop-card`, `.vg-restock-machine-row`, `.vg-restock-cta-primary` (`48 px`), `.vg-restock-more-btn` (`44 px`), `.vg-restock-sheet-action` (`48 px`), `.vg-restock-modal-sheet` (`92dvh`, escala `z-index` `80/90/95–98`), inputs `16 px` en `< 768 px`, y `@media print` para imprimir íntegro `cash-reception-receipt-modal` sin barra inferior (`0` hex nuevos). |

### 2.2. Bloque 1 y Bloque 2 — Superficies del Canal Reponedor (`2` archivos activos)

| Fichero | Deuda Inicial (Hex / Emojis) | Meta M48 |
| :--- | :---: | :--- |
| `public/assets/js/components/RestockerRouteView.js` | `0` / `0` | Shell `.vg-restock-shell`, cabecera `~62 px` `nowrap`, `restocker-shift-bar` dentro de `restock-shift-sheet` (`QA-2`), avisos de turno/carga siempre arriba (`QA-15`), `restocker-batch-recall-banner` y `restocker-route-expired-van-alert` **por encima de las 4 pestañas** (`K3`), aviso `DISPATCHED` → `Furgoneta` (`Q2`), 4 pestañas (`Ruta`, `Furgoneta`, `L1 / Máquinas`, `Más`), tira de filtros (`Q6`), refresco no destructivo, tarjetas podadas (`GPS` `44 px`, `Visitar` `48 px`, `••• Más` `44 px`), sheets excluyentes (`••• Más` `QA-13`, `Turno`, `Offline` con `Sincronizar todo` tolerante `Q1`), 11 hojas inline `.vg-restock-modal-sheet` (`92dvh`, escala `z-index` `90/95–98`, pila `Escape` LIFO), Visita Opción A (`visitSlotFilter` `Q3`, copy humano térmico preservando `'ABORTED_THERMAL_BREACH'`), `is*Dirty` en los 8 formularios (`Q5`), todo `<button>` con `vg-btn` y cero geometría/color inline (`QA-8`). |
| `public/assets/js/components/RestockerRouteMapModal.js` | `0` / `3` UI (`🗺️`, `🚗`, `🧭`) | `0` hex / `0` emojis UI (reemplazo por `<VgIcon name="map" />` y `<VgIcon name="navigation" />`, conservando `©` legal OSM y los 4 contratos de `QA-4`), tokens `--color-chart-*` y geometría móvil `92dvh`. |

### 2.3. Componentes Compartidos ya Limpios (Solo Verificación de Integración, `2` archivos)

`BatchRecallExecutionModal.js` (`0` hex, `0` emojis) y `SanitarySpoilageOfficialActModal.js` (`0` hex, `0` emojis).

### 2.4. Pruebas y Documentación Nuevas / Actualizadas

* **Pruebas nuevas:** `tests/unit/RestockerMobileZeroEmojiGuardTest.mjs`, `tests/frontend/restocker_mobile_estudio_calido_layout_harness.html`, `tests/Support/RestockerMobileEstudioCalidoLayoutBrowserRunner.mjs`, `tests/integration/RestockerMobileEstudioCalidoLayoutBrowserTest.php`.
* **Pruebas actualizadas:** `OfflinePwaAssetsAndUiGuardTest.mjs` (`QA-1`), las **9 suites SW congeladas** (`eva_dts_offline_queue.test.mjs`, `N8nChatScopeTest.mjs`, `usage_wear_offline_queue.test.mjs`, `batch_recall_modals.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `restocker_route_view.test.mjs` L1893/L2046, `restocking_bi_tab.test.mjs`, `site_service_history_tab.test.mjs`, `unit_economics_bi_tab.test.mjs`), `UIComponentsTest.mjs` (`QA-12`), `restocker_route_view.test.mjs` (`QA-3`, `QA-10`, `QA-14` + `Q1`–`Q6`/`is*Dirty`/LIFO), `restocker_route_planner_view.test.mjs` (`QA-3`, `QA-4`), `CashCollectionLayoutBrowserRunner.mjs` (`QA-5`), `RestockerSatLayoutBrowserRunner.mjs` (`QA-6`) y `RestockRoutePlannerLayoutBrowserRunner.mjs` (`QA-7`).
* **Documentación:** `docs/design.md` (cierre Oleada 4 · M48), `docs/features_pendientes.md` (pendiente `Q4` guardia logout Reponedor + métricas `DocMetricsGuard`), `README.md`, `deploy/local/postgres/README.md` y `specs/48-ui-redesign-estudio-calido-restocker-mobile/traceability-matrix.md`.

---

## 3. Exclusiones Explícitas (`Non-Goals`, Art. IV, Art. VI)

- **`src/*` y `database/*`:** `0` cambios en backend PHP, endpoints REST ni SQL (**61 tablas**, **67 `ENUM`**, **38 migraciones** intactas).
- **6 colas offline, `ModalDialog.js` y `VgIcon.js`:** `RestockVisitOfflineQueue.js`, `CashCollectionOfflineQueue.js`, `RestockerIncidentOfflineQueue.js`, `RestockRouteOverrideOfflineQueue.js`, `DexAuditOfflineQueue.js`, `UsageWearOfflineQueue.js`, `ModalDialog.js` y `VgIcon.js` permanecen intactos.
- **Guardia de cierre de sesión (`Salir`) del Reponedor (`Q4`):** fuera de M48, registrada como mejora pendiente en `docs/features_pendientes.md`.
- **Hojas `@media print` dedicadas y guías A4 estáticas:** `service-sheet.css`, `qr-print.css`, `metrics-print.css` y `public/docs/*.html` sin modificaciones.
- **Capacidades fuera de alcance MVP / M48:** sin *auto-polling* de ruta (`Q6`), sin gestos *swipe*, sin Modo Oscuro, sin cambios a `constitution.md` (`K1`).
- **Superficies de Oleada 5 (M49):** `QrReportView.js` y `PublicRefundTrackingView.js` intactos.

---

## 4. Restricciones Globales y Focos de Revisión (*Review Focus*)

1. **Disciplina `vg-btn` en `RestockerRouteView.js` (`QA-8`):** `CoordinatorButtonVariantsGuardTest.mjs` audita explícitamente cada `<button>` de `RestockerRouteView.js`. Ningún botón puede declarar geometría o color en `style` / `:style`; toda la caja sale de `styles.css`.
2. **Prioridad sanitaria Art. II transversal (`K3`):** `restocker-batch-recall-banner` y el aviso compacto `restocker-route-expired-van-alert` se ubican por encima del contenedor de pestañas para permanecer siempre visibles, respetando el orden fuente `restocker-header` < `restocker-shift-bar` < `restocker-batch-recall-banner` < `restocker-active-loading-order` / `restocker-van-stock` / `restocker-last-reconciled-order` (`QA-2`).
3. **Pila de capas y `Escape` LIFO (`QA-12`):** `60` barra inferior < `80` sheets < `90` hojas base < `95` Recaudación < `96` Recibo 9 campos < `97` Escalar SAT < `98` `.dex`; `Escape` cierra exclusivamente la hoja superior respetando su `!is*Dirty`.
4. **Privacidad y arqueo ciego (Art. V.4):** `CASH_RECEIPT_FIELDS` (exactamente 9 campos) imprimible íntegro en `@media print` (`QA-15`); cero importes esperados, márgenes ni costes económicos en stock, visita, recaudación, desgaste o `Mis Horas`.
5. **Reutilización sin regresiones:** `VgIcon.js` conserva `66` iconos, `DesignTokenDebtRatchetTest.mjs` conserva `CEILING <= 48` y `MobileShellLayoutGuardTest.mjs` sigue 100 % en verde.
