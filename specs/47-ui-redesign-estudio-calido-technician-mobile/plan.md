# Plan de Implementación Técnica: Rediseño Mobile-First «Estudio Cálido» del Técnico de Ruta (`47-ui-redesign-estudio-calido-technician-mobile`)

**Módulo:** `47-ui-redesign-estudio-calido-technician-mobile` (Oleada 3 · Técnico de Ruta Móvil `TechnicianRouteView`)
**Rama de Trabajo:** `re-design-technician-mobile` (creada desde `new-design`)<br>
**Versión:** 1.2 (Alineado con `spec.md` v1.2 y contrato técnico v1.2: `D1`–`D6`, `C1`–`C7`, `Q1`–`Q6`, `QA-1`–`QA-16`, `K1`–`K3`)<br>
**Estado:** Plan Técnico v1.2 · Módulo 47 cerrado (`10/10` tareas completadas; Fases 3–5 ejecutadas y verificadas)<br>
**Fecha de cierre:** 2026-12-18<br>
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)
**Especificación Funcional:** [`specs/47-ui-redesign-estudio-calido-technician-mobile/spec.md`](./spec.md) (`v1.2`) · [`specs/functional/ui_redesign_estudio_calido_technician_mobile_spec.md`](../functional/ui_redesign_estudio_calido_technician_mobile_spec.md)
**Contrato Técnico:** [`specs/technical/ui_redesign_estudio_calido_technician_mobile_contract.md`](../technical/ui_redesign_estudio_calido_technician_mobile_contract.md) (`v1.2`)

---

## 1. Objetivo y Estrategia de Implementación

La ejecución implementa el **Enfoque A + Híbrido «En curso ahora»** en modo *Operate* («Estudio Cálido» mobile-first) sobre la rama `re-design-technician-mobile`, dividido en **3 bloques secuenciales** (`T-M47-01` a `T-M47-10`). Toda la implementación usa exclusivamente **CSS nativo mediante Custom Properties**, **Vue 3 Options API sobre ES Modules** (ratificación `K1`), **hojas modales retrocompatibles en `ModalDialog.js` (`QA-9`)** e **iconografía SVG lineal nativa** (`VgIcon.js`), con **cero dependencias externas**, **cero cambios en backend PHP (`src/`)**, **cero cambios en lógica offline (`OfflineStorage.js`, `OfflineSyncManager.js`)** y **cero migraciones DDL** (**61 tablas**, **67 tipos `ENUM`**, **38 migraciones** intactas).

```mermaid
flowchart TD
    subgraph B1 ["Bloque 1 · Fundación, Shell de Una Mano, Ruta y Offline (T-M47-01..03)"]
        VG["VgIcon.js (61 -> 66) y public/sw.js (v45 -> v46)\n+ VgIconTest, OfflinePwaAssetsAndUiGuardTest y 9 suites SW"]
        SH["App.js (isTechnicianAuthenticated) + AppNavbar.js (Q1, QA-15)\n+ ModalDialog.js (mobileSheet, closeOnEscape) + styles.css"]
        RV["TechnicianRouteView.js (87 hex, 63 emojis -> 0/0)\n+ OfflineSyncTrayModal.js (0 hex, 7 emojis -> 0/0, tira 44px Q3)"]
    end

    subgraph B2 ["Bloque 2 · Eliminación Total de Deuda Hex (T-M47-04..06)"]
        PV["TechnicianPreventiveRouteTab + TechnicianChecklistModal\n+ TechnicianReinspectionModal (187 hex, 59 emojis -> 0/0)"]
        SP["TechnicianSparePartsPauseModal + TechnicianResolutionPartsBlock\n+ TechnicianMetricsView + TechnicianMachineHistoryModal (199 hex, 23 emojis -> 0/0)"]
        MP["TechnicianRouteMapModal (10 hex, 6 emojis -> 0/0, tokens --color-chart-*)\n+ DesignTokenDebtRatchetTest (CEILING 531 -> <= 48) + auditoria §6"]
    end

    subgraph B3 ["Bloque 3 · Cero Emojis, Guardas, Chromium y Cierre Global (T-M47-07..10)"]
        ZE["7 archivos ya en 0 hex (26 emojis -> 0): VanStock (@summary-updated),\nPendingInfoPauseModal (vgIcon), ServiceSheet, Opportunistic, Quarantine, Refund, Sanitary"]
        GD["TechnicianMobileZeroEmojiGuardTest.mjs (17 archivos)\n+ docs/design.md (Oleada 3)"]
        QA["TechnicianMobileEstudioCalidoLayoutBrowserTest (4 viewports)\n+ RestockerSatLayoutBrowserTest + php tests/run_all.php + DocMetricsGuard + trazabilidad"]
    end

    VG --> SH
    SH --> RV
    B1 --> B2
    PV --> SP
    SP --> MP
    B2 --> B3
    ZE --> GD
    GD --> QA
```

---

## 2. Inventario Exacto de Ficheros a Modificar y Crear

### 2.1. Infraestructura Compartida y Shell Móvil (5 archivos JS + `styles.css` + `sw.js`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/assets/js/components/VgIcon.js` | **Modificar** | Conservar en orden los 61 iconos de M44–M46 y añadir al final `navigation`, `more-horizontal`, `square`, `wifi`, `wifi-off` (`66` iconos totales, `QA-1`). |
| `public/sw.js` | **Modificar** | Elevar `CACHE_NAME` de `'vendguard-app-shell-v45'` a `'vendguard-app-shell-v46'` (`QA-2`). |
| `public/assets/js/App.js` | **Modificar** | Añadir `isTechnicianAuthenticated`, ocultar `.vg-profile-bar` cuando `currentView === 'technician' && isTechnicianAuthenticated`, pasar `:current-view` / `:show-credentials-guide` + `@switch-view` / `@toggle-credentials` a `AppNavbar` y restablecer `showCredentialsGuide = false` en `handleLogout()` y `switchView()` (`Q1`). |
| `public/assets/js/components/AppNavbar.js` | **Modificar** | Conservar intacta `.vg-navbar__session` en `v-else-if="user"` (`MobileShellLayoutGuardTest.mjs`), alojar `profile-view-select` y `profile-credentials-toggle` para `isTechnicianSession` (`Q1`), y compactar *Ayuda* y *Credenciales demo* a solo icono `>= 44 px` bajo `<= 640 px` para que `profile-view-select` (`min-width: 0; flex: 1 1 0`) y `Salir` + `navbar-offline-queue-badge` quepan en `360 px` sin desbordamiento (`QA-15`). |
| `public/assets/js/components/ModalDialog.js` | **Modificar** | Añadir únicamente 2 props opt-in retrocompatibles (`mobileSheet: { type: Boolean, default: false }` y `closeOnEscape: { type: Boolean, default: true }`, `QA-9`) para hojas móviles `92dvh` y protección de borrador sucio sin alterar Coordinador ni Portal de Sede. |
| `public/assets/css/styles.css` | **Modificar** | Añadir shell móvil de una mano (`.vg-tech-shell`, `.vg-tech-bottom-nav` fija `< 768 px` con `56 px + env(safe-area-inset-bottom)` y barra superior `>= 768 px` hasta `720 px`), `.vg-tech-filter-strip`, `.vg-tech-active-section`, `.vg-route-card*` (`44 × 44 px` en barra rápida, `48 px` CTA, `scroll-margin-top: 84px; scroll-margin-bottom: 92px;`), `.vg-bottom-sheet*`, `.vg-modal-sheet-mobile` (`92dvh`, `overscroll-behavior: contain`), `.vg-skeleton*`, inputs `>= 16 px` en `< 768 px`, `touch-action: manipulation` y ajustes de navbar `360 px` (`0` hex nuevos). |

### 2.2. Bloque 1 — Vistas Núcleo del Canal Técnico (`2` de los `17` archivos activos)

| Fichero | Deuda Inicial (Hex / Emojis) | Meta M47 |
| :--- | :---: | :--- |
| `public/assets/js/views/TechnicianRouteView.js` | `87` / `63` | `0/0` + State A «Estudio Cálido» + cabecera compacta (`~56–64 px`) + 4 destinos inferiores (`Averías`, `Preventivo`, `Furgoneta` montaje bajo demanda con badge desde `offlineSnapshot.van_stock.active_dispatched_order` + `@summary-updated` `Q5`/`QA-7`, `Más`) + «En curso ahora» (`tech-active-stops-section`) + banner crítico `tech-pending-critical-banner` sobre «En curso ahora» deduplicado con `tech-cold-chain-route-warning` (`Q6`/`QA-10`/`K3`) + refresco no destructivo (`Q2`) + deep link seguro (`QA-13`) + tarjeta podada en 3 zonas + sheets `••• Más` / `Pausar` / `Turno` con unicidad estricta de `btn-pause-no-access` / `btn-resume-pending-info` (`QA-14`) + protección de borrador sucio en formularios (`Q4`/`QA-9`). |
| `public/assets/js/components/OfflineSyncTrayModal.js` | `0` / `7` | `0/0` + tira táctil de una línea (`44 px`) en estado sano en línea mostrando `connectionLabel` (texto limpio + `<VgIcon>`, sin `🟢/🟠/🔵`) y `ageLabel` (`tabular-nums`) (`Q3`) + expansión automática en `OFFLINE` / `> 4 h` / `> 12 h` / cola / conflictos + sanitización al vuelo de prefijos `'⚠️ '` y `'🔒 '` emitidos por `OfflineStorage.js` (`QA-8`) + preservación de `>= 3` `min-height: 44px` y `border: 1px solid var(--color-hairline)` (`QA-12`). |

### 2.3. Bloque 2 — Los 8 Subcomponentes con Deuda Hex (`396` hex / `88` emojis → `0/0`)

| Fichero | Deuda Inicial (Hex / Emojis) | Meta M47 |
| :--- | :---: | :--- |
| `public/assets/js/components/TechnicianPreventiveRouteTab.js` | `77` / `34` | `0/0` + tarjetas `--radius-card`, `.vg-btn` `>= 44 px`, preservación de `offline-preventive-seal-block` Art. II y modal M40 de desgaste como hoja móvil. |
| `public/assets/js/components/TechnicianChecklistModal.js` | `72` / `17` | `0/0` + hoja móvil `92dvh` con pie pegado `48 px`, temperatura `>= 16 px`, alerta térmica Art. II carmesí y protección de borrador sucio (`Q4`/`QA-9`). |
| `public/assets/js/components/TechnicianReinspectionModal.js` | `38` / `8` | `0/0` + hoja móvil `92dvh`, prominencia Art. II y protección de borrador sucio (`Q4`/`QA-9`). |
| `public/assets/js/components/TechnicianSparePartsPauseModal.js` | `70` / `6` | `0/0` + hoja móvil `92dvh`, inputs `>= 16 px`, `.vg-btn` y protección de borrador sucio (`Q4`/`QA-9`). |
| `public/assets/js/components/TechnicianResolutionPartsBlock.js` | `68` / `8` | `0/0` + tokens «Estudio Cálido», `.vg-btn`, controles `>= 44 px`. |
| `public/assets/js/views/TechnicianMetricsView.js` | `49` / `5` | `0/0` + KPIs `tabular-nums`, selector de periodo `.vg-btn`, CSAT WCAG AA y refresco no destructivo (`Q2`). |
| `public/assets/js/components/TechnicianMachineHistoryModal.js` | `12` / `4` | `0/0` + hoja de consulta cierre inmediato (`Q4`), `.vg-modal-section`, `<VgIcon>`. |
| `public/assets/js/components/TechnicianRouteMapModal.js` | `10` / `6` | `0/0` + proyección Mercator + SVG nativo resolviendo colores desde `--color-chart-*` vía `getComputedStyle`, alineando `TechnicianRouteMapModalTest.mjs` L252–256 y L432–434 (`QA-6`, `QA-11`). |

*(Al cierre de `T-M47-06`, se rebaja `CEILING` en `tests/unit/DesignTokenDebtRatchetTest.mjs` de `531` a **`<= 48`** y se documenta el tramo en `specs/technical/auditoria_arquitectura_triage.md` §6.)*

### 2.4. Bloque 3 — Los 7 Subcomponentes en `0` Hex con Emojis (`26` emojis → `0`), Guardas, Documentación y Cierre

| Fichero | Deuda Inicial (Hex / Emojis) | Meta M47 |
| :--- | :---: | :--- |
| `public/assets/js/components/TechnicianVanStockPanel.js` | `0` / `8` | `0/0` + KPIs `tabular-nums` + refresco no destructivo (`Q2`) + evento `@summary-updated` (`pending_workshop_deliveries_count`, `QA-7`). |
| `public/assets/js/components/PendingInfoPauseModal.js` | `0` / `6` | `0/0` en plantilla + puente aditivo `vgIcon` en `PAUSE_REASON_CATEGORIES` (`QA-5`) + hoja móvil `92dvh` con protección de borrador sucio (`Q4`/`QA-9`). |
| `public/assets/js/components/TechnicianServiceSheetBlock.js` | `0` / `4` | `0/0` + `<VgIcon>`. |
| `public/assets/js/components/TechnicianOpportunisticModal.js` | `0` / `3` | `0/0` + `<VgIcon>` + hoja móvil `92dvh` con protección de borrador sucio (`Q4`/`QA-9`). |
| `public/assets/js/components/TechnicianSanitaryQuarantineListModal.js` | `0` / `3` | `0/0` + `<VgIcon>` + hoja de consulta cierre inmediato (`Q4`). |
| `public/assets/js/components/TechnicianResolutionRefundBlock.js` | `0` / `1` | `0/0` + `<VgIcon>`. |
| `public/assets/js/components/TechnicianSanitaryResolutionBlock.js` | `0` / `1` | `0/0` + `<VgIcon>`. |

### 2.5. Componentes Compartidos ya Limpios (Solo Verificación de Integración, `6` archivos)

`TroubleshootingGuideAccordion.js`, `SanitarySpoilageLiftModal.js`, `SanitarySpoilageOfficialActModal.js`, `BatchRecallExecutionModal.js`, `IncidentCommentThreadModal.js` y `ServiceSheetModal.js` (`0` hex, `0` emojis).

### 2.6. Pruebas y Documentación Nuevas / Actualizadas

* **Pruebas nuevas:** `tests/unit/TechnicianMobileZeroEmojiGuardTest.mjs`, `tests/frontend/technician_mobile_estudio_calido_layout_harness.html`, `tests/Support/TechnicianMobileEstudioCalidoLayoutBrowserRunner.mjs`, `tests/integration/TechnicianMobileEstudioCalidoLayoutBrowserTest.php`.
* **Pruebas actualizadas:** `VgIconTest.mjs` (`QA-1`), `OfflinePwaAssetsAndUiGuardTest.mjs` (`QA-2`, manteniendo L462–469 `QA-12`), las **9 suites congeladas de versión SW** (`batch_recall_modals.test.mjs`, `coordinator_product_loading_tab.test.mjs`, `restocker_route_view.test.mjs`, `restocking_bi_tab.test.mjs`, `site_service_history_tab.test.mjs`, `unit_economics_bi_tab.test.mjs`, `eva_dts_offline_queue.test.mjs`, `N8nChatScopeTest.mjs`, `usage_wear_offline_queue.test.mjs`), `UIComponentsTest.mjs` (`Q1`/`QA-9`), `TechnicianRouteViewTest.mjs` (`QA-3`, L1158/L1831 `QA-11`), `TechnicianMyHoursModalTest.mjs` (`QA-11`), `TechnicianStopCommentsBadgeTest.mjs` (`QA-11`), `technician_and_coordinator_synergy.test.mjs` (`QA-11`), `OpportunisticFrontendIntegrationTest.mjs` (`QA-11`), `TechnicianSparePartsModalsTest.mjs` (`QA-11`), `TechnicianRouteMapModalTest.mjs` (`QA-6`, `QA-11`) y `DesignTokenDebtRatchetTest.mjs` (`CEILING <= 48`).
* **Documentación:** `docs/design.md` (cierre Oleada 3), `specs/technical/auditoria_arquitectura_triage.md` §6, `README.md`, `docs/features_pendientes.md`, `deploy/local/postgres/README.md` (`DocMetricsGuard` y `NewEngineChannelDocumentationTest.php`) y `specs/47-ui-redesign-estudio-calido-technician-mobile/traceability-matrix.md`.

---

## 3. Exclusiones Explícitas (`Non-Goals`, Art. IV, Art. VI)

- **`src/*` y `database/*`:** `0` cambios en backend PHP, endpoints REST ni SQL (**61 tablas**, **67 `ENUM`**, **38 migraciones** intactas).
- **Motor Offline:** `public/assets/js/utils/OfflineStorage.js` y `public/assets/js/utils/OfflineSyncManager.js` permanecen intactos.
- **Hojas `@media print` dedicadas y guías A4 estáticas:** `public/assets/css/service-sheet.css`, `public/assets/css/qr-print.css`, `public/assets/css/metrics-print.css` y `public/docs/*.html` sin modificaciones.
- **Capacidades fuera de alcance MVP / M47:** sin *auto-polling* de ruta, sin gestos *swipe*, sin Modo Oscuro, sin cambios a `constitution.md` (`K1`).
- **Superficies de Oleadas 4 y 5 (M48–M49):** `RestockerRouteView.js`, `QrReportView.js` y `PublicRefundTrackingView.js` intactos.

---

## 4. Restricciones Globales y Focos de Revisión (*Review Focus*)

1. **Prioridad Sanitaria Art. II (`tech-pending-critical-banner` sobre «En curso ahora», `QA-10`, `K3`):** Confirmar que cuando coexiste una parada ordinaria en `IN_PROGRESS` con una parada `CRITICAL` o de cadena de frío pendiente (`ASSIGNED`), el banner carmesí `tech-pending-critical-banner` (con salto directo en 1 toque y deduplicado respecto a `tech-cold-chain-route-warning`) siempre aparece por encima de `tech-active-stops-section`, y que `btn-spoilage-lift` y `btn-technician-batch-recall` nunca se ocultan dentro de `••• Más`.
2. **Unicidad DOM (`QA-14`), `MobileShellLayoutGuardTest.mjs` (`QA-4`) y Navbar `360 px` (`QA-15`):** Verificar que nunca coexisten abiertos `tech-stop-more-sheet` y `tech-pause-choice-sheet` (máximo un `btn-pause-no-access`), que `PENDING_INFO` renderiza un único `btn-resume-pending-info`, que `AppNavbar.js` mantiene `.vg-navbar__session` y cero desbordamiento a `360 px` incluso con `navbar-offline-queue-badge` visible.
3. **Contrato `OfflineSyncTrayModal.js` (`Q3`, `QA-2`, `QA-8`, `QA-12`):** Comprobar la tira compacta de `44 px` en estado sano mostrando `connectionLabel` (sin `🟢/🟠/🔵`, con `<VgIcon>`) y `ageLabel` (`tabular-nums`), la expansión automática en offline/caducidad/cola/conflictos, el saneado visual de `'⚠️ '` / `'🔒 '` procedentes de `OfflineStorage.js` y la conservación de `>= 3` ocurrencias de `min-height: 44px` y `border: 1px solid var(--color-hairline)`.
4. **Protección de borrador sucio en `ModalDialog.js` (`Q4`, `QA-9`):** Validar que `mobileSheet: false` y `closeOnEscape: true` mantienen intacto el comportamiento previo en Coordinador y Portal de Sede, mientras que las hojas de formulario del Técnico bloquean tanto backdrop (`!isDirty`) como `Escape` (`!isDirty`) cuando hay cambios sin guardar, y las de consulta cierran de inmediato.
5. **No regresión de `RestockerSatLayoutBrowserTest.php` (`QA-16`) y Trinquete `<= 48`:** Garantizar que el trinquete global baja de `531` a **`<= 48`**, que las 31 suites del canal Técnico y las 10 suites ligadas al Service Worker `v46` pasan sin relajar reglas funcionales, y que `RestockerSatLayoutBrowserTest.php` sigue verde.

---

## 5. Estado de cierre

- **Módulo 47 cerrado (2026-12-18):** `10/10` tareas (`T-M47-01` .. `T-M47-10`) completadas y verificadas; Fases SDD 3–5 ejecutadas y registradas en `tasks.md`, `traceability-matrix.md` y el ODD tracker.
- **Verificación de cierre (auditoría post-cierre, 2026-12-18):** `php tests/run_all.php` exit `0` (499 suites / 20.517 aserciones; 0 fallos; `DocMetricsGuard` COHERENTES), 50 suites JS y 6 suites PHP individuales en verde, guardas del canal Técnico, `node --check` limpio, `git diff --check` limpio y certificación Chromium en 4 viewports (`361/361`) más no regresión `RestockerSatLayoutBrowserTest.php` (`22/22`).
- **Ajustes post-cierre (2026-12-18):** migración de `.dex` y Relevo a hojas móviles protegidas, botón inline *Reintentar* en `TechnicianMetricsView` (`MetricCardsTest.mjs` **62/62**) y aislamiento de la cola offline en el arnés Chromium (`__harnessClearOfflineQueue`), con recuentos vigentes en `traceability-matrix.md` y cifras documentales del cierre (2026-12-18) en **499 suites / 20.517 aserciones**.
- **Actualización post-cierre (2026-12-19):** hallazgos Alta/Media `H-47-UI-01` .. `H-47-UI-08` corregidos en `81f22118` y Baja `H-47-UI-09` .. `H-47-UI-14` en `5479cbfb`, con las excepciones de alcance `src/Infrastructure/Repository/PdoSanitaryCertificateRepository.php` (`H-47-UI-09`) y `public/assets/js/components/RestockerRouteView.js` (`H-47-UI-14`); huellas de `CoordinatorDashboardView.js` y `CoordinatorPlanogramTab.js` sincronizadas y cierre `0a637d62` con `php tests/run_all.php` exit `0` en **499 suites / 20.531 aserciones** (223/223 PHP Unit, 126/126 JS Unit, 147/147 Integración, 3/3 E2E Manuales), 0 fallos, `DocMetricsGuard` COHERENTES (`deviations=0`, `warnings=0`), `node --check` **77/77**, `php -l` **5/5** y `git diff --check` limpio.
