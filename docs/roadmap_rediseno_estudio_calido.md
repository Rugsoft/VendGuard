# Roadmap del Rediseño Integral «Estudio Cálido» — VendGuard

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)\
**Sistema Visual Objetivo:** «Estudio Cálido» (pasteles empolvados nórdicos/editoriales, azul pizarra `#3E5673`, carmesí sanitario `#8C2D27`/`#FCECEB`, iconografía SVG lineal `1.5px` sin emojis)\
**Marco Metodológico:** SDD (*Specification-Driven Development*) + ODD (*Organic Driven Development*)\
**Rama Integradora (Epic):** `new-design` (creada desde `main`; todas las oleadas se integran en `new-design` y solo al completar el rediseño se abre PR final `new-design` → `main`)\
**Ley Suprema:** [`constitution.md`](../constitution.md) · [`AGENTS.md`](../AGENTS.md) · [`docs/design.md`](./design.md)\
**Última actualización:** Diciembre 2026

---

## 1. Visión General y Principios Transversales

Este documento establece la hoja de ruta por oleadas para transformar de forma controlada todas las superficies de **VendGuard** desde el sistema técnico heredado basado en Docker (`#2560ff`, `4px`/`8px` y emojis literales) hacia el sistema visual unificado **«Estudio Cálido»**.

### Reglas Invariables en Todas las Oleadas
1. **Supremacía SDD (Art. I):** Ninguna oleada modifica código productivo sin especificación aprobada (`specs/`), `plan.md`, `tasks.md` y documento de seguimiento ODD (`odd/tasks/`).
2. **Prioridad Sanitaria Absoluta (Art. II):** Las alertas de rotura de cadena de frío, cuarentenas sanitarias y brechas SLA críticas (`> 60 min` / `240 min`) mantienen contraste WCAG AA/AAA en carmesí contenido (`#8C2D27` sobre `#FCECEB` con borde `#C95B54`) por encima de la calma pastel del resto de superficies.
3. **Privacidad e Integridad de Negocio (Art. III y Art. V):** Cada rediseño preserva intactas todas las reglas de negocio y la segregación estricta de datos en Sede (`Art. V.4`), el arqueo ciego y los flujos de custodia.
4. **Cero Dependencias Externas y Cero DDL (Art. IV):** Todo se implementa en CSS nativo (Custom Properties), Vue 3 Options API ESM e iconografía SVG propia (`VgIcon.js`). Ninguna oleada añade librerías npm, CDN de iconos ni migraciones DDL (se mantienen las **61 tablas**, **67 tipos `ENUM`** y **38 migraciones**).
5. **Impresión A4 Intacta:** Las hojas de impresión (`qr-print.css`, `metrics-print.css`, `service-sheet.css`) conservan su blanco técnico optimizado para papel en `@media print`.
6. **Gobierno de Deuda Cromática y PWA:** Cada oleada reduce progresivamente los literales hexadecimales heredados en JS (`DesignTokenDebtRatchetTest.mjs`), mantiene en verde `CoordinatorButtonVariantsGuardTest.mjs` y `LegacyButtonPaletteRetirementTest.mjs`, y actualiza la versión de caché del Service Worker (`public/sw.js`).

---

## 2. Mapa Visual de Oleadas y Estrategia de Ramas (`new-design`)

Todas las oleadas parten de **`new-design`** (creada desde `main`) y se fusionan mediante Pull Request contra **`new-design`**, manteniendo `main` intacta hasta completar el rediseño integral. Si `main` recibe cambios durante el proceso, se sincronizan periódicamente hacia `new-design` (`git merge main`).

```text
main (intacta hasta el cierre total)
 └── new-design (rama integradora del rediseño)
      ├── PR ← re-design-coordinator            (Oleada 1 · M44)
      ├── PR ← re-design-coordinator-subtabs    (Oleada 1b · M45)
      ├── PR ← re-design-site-portal            (Oleada 2 · M46)
      ├── PR ← re-design-technician-mobile      (Oleada 3 · M47)
      ├── PR ← re-design-restocker-mobile       (Oleada 4 · M48)
      ├── PR ← re-design-public-views           (Oleada 5 · M49)
      └── PR ← re-design-polish-audit           (Oleada 6 · M50)
                └── PR final: new-design → main
```

```mermaid
flowchart LR
    O1["Oleada 1 · M44\nSistema Base + Cáscara\ny Triaje Coordinación"] --> O1B["Oleada 1b · M45\n32 Subcomponentes\nCoordinación + Chart.js"]
    O1B --> O2["Oleada 2 · M46\nPortal de Sede B2B\n(LocationPortalView)"]
    O2 --> O3["Oleada 3 · M47\nTécnico de Ruta Móvil\n(TechnicianRouteView)"]
    O3 --> O4["Oleada 4 · M48\nReponedor Móvil\n(RestockerRouteView)"]
    O4 --> O5["Oleada 5 · M49\nVistas Públicas\n(QR + Tracking)"]
    O5 --> O6["Oleada 6 · M50\nDeuda Hex Cero\ny Auditoría Final"]
```

---

## 3. Tabla Resumen del Roadmap

| Oleada | Módulo | Rama Sugerida | Superficie Objetivo | Estado Actual | Dependencias Previas | Impacto PWA / Guardas Clave |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Oleada 1** | **M44** | `re-design-coordinator` | Tokens base + `docs/design.md` + Cáscara y *Triaje y Avisos* de Coordinación | Implementada en `re-design-coordinator` (pendiente de PR a `new-design`) | Ninguna | `sw.js` → `v41`, `DesignTokensTest`, `Coordinator*GuardTest`, baja `CEILING` (`< 2179`) |
| **Oleada 1b** | **M45** | `re-design-coordinator-subtabs` | 32 subcomponentes internos de Coordinación/Admin y series `Chart.js` | Pendiente de spec | **M44** integrada en `new-design` | `sw.js` → `v42`, limpieza masiva en `DesignTokenDebtRatchetTest.mjs` |
| **Oleada 2** | **M46** | `re-design-site-portal` | `LocationPortalView.js` (4 pestañas), `MachineCard.js`, `LocationServiceHistoryTab.js` | Pendiente de spec | **M44** integrada en `new-design` | `sw.js` → `v43`, preserva `@media print` A4 y privacidad Art. V.4 |
| **Oleada 3** | **M47** | `re-design-technician-mobile` | `TechnicianRouteView.js`, métricas, preventiva móvil y modales de cierre/offline | Pendiente de spec | **M44** integrada en `new-design` | `sw.js` → `v44`, objetivos táctiles `>= 44 px` y `OfflineSyncManager` intacto |
| **Oleada 4** | **M48** | `re-design-restocker-mobile` | `RestockerRouteView.js`, visita in situ, arqueo ciego, DEX y L1 | Pendiente de spec | **M44** (y alineación con **M47**) | `sw.js` → `v45`, `CoordinatorButtonVariantsGuardTest.mjs` y `RestockerRouteView` |
| **Oleada 5** | **M49** | `re-design-public-views` | `QrReportView.js` y `PublicRefundTrackingView.js` | Pendiente de spec | **M44** integrada en `new-design` | `sw.js` → `v46`, foco `360 × 800 px` y aviso térmico Art. II |
| **Oleada 6** | **M50** | `re-design-polish-audit` | Consolidación transversal, deuda hex residual cero, CSS muerto y auditoría WCAG AA | Implementada en `re-design-polish-audit` (T-M50-01..T-M50-06; cierre global en T-M50-07) | **M44**–**M49** integradas en `new-design` | `sw.js` → `v50`, `GlobalUiZeroEmojiGuardTest.mjs`, `DesignTokenDebtRatchetTest.mjs` con `CEILING = 1` y certificación global de todas las superficies |

---

## 4. Detalle por Oleada

### Oleada 1 · Módulo 44 — Sistema Base «Estudio Cálido» y Coordinación (Cáscara + Triaje)
* **Estado:** Implementada en `re-design-coordinator` (pendiente de PR contra `new-design`).
* **Documentación:**
  * [`specs/44-ui-redesign-estudio-calido-coordinator/spec.md`](../specs/44-ui-redesign-estudio-calido-coordinator/spec.md)
  * [`specs/44-ui-redesign-estudio-calido-coordinator/plan.md`](../specs/44-ui-redesign-estudio-calido-coordinator/plan.md)
  * [`specs/44-ui-redesign-estudio-calido-coordinator/tasks.md`](../specs/44-ui-redesign-estudio-calido-coordinator/tasks.md)
  * [`specs/technical/ui_redesign_estudio_calido_tokens_contract.md`](../specs/technical/ui_redesign_estudio_calido_tokens_contract.md)
  * [`odd/tasks/ui-redesign-estudio-calido-coordinator.md`](../odd/tasks/ui-redesign-estudio-calido-coordinator.md)
* **Alcance clave:**
  * Nueva paleta base «Estudio Cálido» (`design-tokens.css`), actualización de `docs/design.md` y `AGENTS.md` §4.
  * Migración de `IncidentStatusPermissions.js` e `IncidentBadge.js` a tokens CSS.
  * Catálogo nativo `VgIcon.js` (`1.5px`) y erradicación de emojis en cáscara, sub-barras y *Triaje y Avisos*.
  * Cáscara única `.vg-coord-shell` (sidebar colapsable `240px`/`68px` + cajón móvil `< 1024px` con gestión de foco, *Triaje y Avisos* fijado arriba, 6 grupos operativos, retirada de `tab-cause-pareto` duplicada en `CoordinatorMetricsView.js` y `.vg-topbar` con controles únicos).
  * Superficie híbrida *Triaje y Avisos*: 4 KPIs excluyentes 1:1 (`btn-clear-kpi-empty` en `0`), error inline de carga/sondeo (`polling-error-notice` + `btn-retry-polling`), acciones compactas SVG (`btn-row-discard`, `btn-row-comments`, `btn-print-qr`) y texto compacto en `btn-row-cancel-inactivity`.

### Oleada 1b · Módulo 45 — Subcomponentes Internos de Coordinación y Gráficas `Chart.js`
* **Objetivo:** Completar el lenguaje «Estudio Cálido» dentro de todas las pantallas secundarias de Coordinación y Administración que en M44 solo heredan tokens CSS.
* **Superficies y archivos objetivo:**
  * Los 32 subcomponentes internos (`CoordinatorFleetTab.js`, `CoordinatorPlanogramTab.js`, `CoordinatorProductLoadingTab.js`, `CoordinatorPreventive*`, `CoordinatorSpareParts*`, `CoordinatorVanStockTab.js`, `CoordinatorWorkshopTrayTab.js`, `CoordinatorRefundsTab.js`, `CoordinatorAbsencesTab.js`, `CoordinatorTerritorialMapTab.js`, `CoordinatorRootCauseParetoTab.js`, `CoordinatorRestockingBiTab.js`, `CoordinatorUnitEconomicsBiTab.js`, `Admin*Tab.js`, `OperationalZoneManagementTab.js` y modales de Coordinación).
  * Gráficas `Chart.js` (Pareto 80/20, BI de Reposición, Unit Economics BI, Analítica de Repuestos y métricas SLA).
* **Alcance clave:**
  * Sustitución integral de emojis restantes por `<VgIcon>`.
  * Eliminación de literales hexadecimales incrustados en los 32 subcomponentes (`DesignTokenDebtRatchetTest.mjs`).
  * Paleta pastel empolvada (`salvia`, `azul niebla`, `lavanda`, `arena`, `rosa arcilla`) aplicada a datasets, tooltips, ejes y leyendas de `Chart.js`, manteniendo contraste accesible y tooltips legibles.
  * Homogeneización de cabeceras internas, tablas secundarias y estados vacíos con el patrón visual de M44.
* **Criterios de salida:** Cero emojis en todo el canal `COORDINATOR`, reducción sustancial de `CEILING` en `DesignTokenDebtRatchetTest.mjs`, cero regresiones en tests funcionales y Chromium (`360 × 800` y `1440 × 900`).

### Oleada 2 · Módulo 46 — Portal de Sede B2B (`LocationPortalView.js`)
* **Objetivo:** Trasladar la experiencia editorial, serena y orientada a cliente corporativo (hospitales, universidades, oficinas) al Portal de Sede.
* **Superficies y archivos objetivo:**
  * `LocationPortalView.js` (las 4 pestañas: *Máquinas e Incidencias*, *Control Higiénico y Certificados*, *Reintegros*, *Histórico y Albaranes*).
  * `MachineCard.js`, `LocationServiceHistoryTab.js`, `SiteGlobalCertificateModal.js`, `SiteMonthlySlaReportModal.js`, `ServiceSheetModal.js` (pantalla interactiva) y vista de acceso por código de sede.
* **Alcance clave:**
  * Cabecera de sede refinada, tarjetas de máquina aireadas con distintivos sanitarios claros (Art. II y `SANITARY_THERMAL_RISK_LABEL`), reemplazo de emojis por `<VgIcon>` y tabla/tarjetas responsivas del histórico mensual SLA.
  * Consolidación de `AppNavbar.js` y barra de perfil cuando el usuario está dentro del Portal de Sede.
* **Restricciones críticas:** Cero exposición de datos internos prohibidos por **Art. V.4**; preservación exacta de `@media print` en `service-sheet.css` para Albaranes A4, Certificado Sanitario Global e Informe Mensual de SLA A4.

### Oleada 3 · Módulo 47 — Vista Móvil del Técnico de Ruta (`TechnicianRouteView.js`)
* **Objetivo:** Optimizar la consola móvil del Técnico de Campo para uso rápido con una mano, alta legibilidad en exteriores y cero fricción en modo sin conexión.
* **Superficies y archivos objetivo:**
  * `TechnicianRouteView.js`, `TechnicianMetricsView.js`, `TechnicianPreventiveRouteTab.js`, `TechnicianVanStockPanel.js`, `OfflineSyncTrayModal.js`, `TroubleshootingGuideAccordion.js` y modales de resolución/firma digital/cuarentena/reinspección.
* **Alcance clave:**
  * Tarjetas de parada de ruta con jerarquía clara (máquina, sede, urgencia térmica Art. II, acciones principales `>= 44 × 44 px`), navegación inferior o pestañas móviles limpias sin emojis (`<VgIcon>`), indicadores de cola sin conexión (`OfflineSyncTrayModal.js`) sobrios y de lectura instantánea.
* **Restricciones críticas:** Cero cambios en la lógica de `OfflineStorage.js`, `OfflineSyncManager.js` ni en los precintos sanitarios de `OfflinePwaAssetsAndUiGuardTest.mjs`.

### Oleada 4 · Módulo 48 — Vista Móvil del Reponedor (`RestockerRouteView.js`)
* **Objetivo:** Unificar la experiencia móvil de campo entre Técnico y Reponedor bajo el mismo lenguaje visual y ergonomía táctil.
* **Superficies y archivos objetivo:**
  * `RestockerRouteView.js` y modales/paneles asociados (visita in situ, picking de frío, arqueo ciego, auditoría EVA-DTS/DEX, incidencias L1, desgaste por ciclos y retiradas de lote).
* **Alcance clave:**
  * Sustitución de emojis por `<VgIcon>`, jerarquía limpia de paradas y tareas en máquina, objetivos táctiles `>= 44 × 44 px` y tarjetas de aviso sanitario térmico Art. II inequívocas.
* **Restricciones críticas:** Cumplimiento estricto de `CoordinatorButtonVariantsGuardTest.mjs` (que audita explícitamente `RestockerRouteView.js`), `MobileShellLayoutGuardTest.mjs` y preservación absoluta del **arqueo ciego** sin importes en euros (Art. V.4).

### Oleada 5 · Módulo 49 — Vistas Públicas Ciudadanas (`QrReportView.js` y `PublicRefundTrackingView.js`)
* **Objetivo:** Ofrecer al consumidor final que escanea un código QR en la máquina o consulta un reintegro una experiencia inmediata, confiable y sin ruido visual.
* **Superficies y archivos objetivo:**
  * `QrReportView.js` y `PublicRefundTrackingView.js`.
* **Alcance clave:**
  * Carga ultrarrápida optimizada para `360 × 800 px`, formulario de aviso en pocos pasos con `<VgIcon>`, contraste claro para `SANITARY_THERMAL_RISK_LABEL` (máquina en cuarentena preventiva Art. II), y línea temporal limpia para el seguimiento de reintegros por token `?track=...`.
* **Restricciones críticas:** Cero fuga de información interna ni identidades de sede/operario en canales públicos.

### Oleada 6 · Módulo 50 — Consolidación Final, Deuda Cromática Cero y Auditoría Transversal
* **Estado:** Implementada en re-design-polish-audit (T-M50-01..T-M50-06 completadas; certificación global y cierre en T-M50-07).
* **Documentación:**
  * [`specs/50-ui-redesign-estudio-calido-polish-audit/spec.md`](../specs/50-ui-redesign-estudio-calido-polish-audit/spec.md)
  * [`specs/50-ui-redesign-estudio-calido-polish-audit/plan.md`](../specs/50-ui-redesign-estudio-calido-polish-audit/plan.md)
  * [`specs/50-ui-redesign-estudio-calido-polish-audit/tasks.md`](../specs/50-ui-redesign-estudio-calido-polish-audit/tasks.md)
  * [`specs/technical/ui_redesign_estudio_calido_polish_audit_contract.md`](../specs/technical/ui_redesign_estudio_calido_polish_audit_contract.md)
  * [`odd/tasks/ui-redesign-estudio-calido-polish-audit.md`](../odd/tasks/ui-redesign-estudio-calido-polish-audit.md)
* **Alcance entregado (T-M50-01..T-M50-06):**
  * `public/sw.js` en `vendguard-app-shell-v50` (`sw.js` → `v50`) con las 10 suites SW sincronizadas.
  * Deuda cromática cero: `0` hex fuera de `:root` en `design-tokens.css` y `styles.css`, `DEFAULT_ZONE_COLOR = '#3e5673'`, fallback carmesí en `public/index.html` y trinquete `tests/unit/DesignTokenDebtRatchetTest.mjs` con `CEILING = 1` (único literal hex JS permitido: `DEFAULT_ZONE_COLOR`), sincronizado con `specs/technical/auditoria_arquitectura_triage.md` §6 (`QA-8`).
  * Guarda global `tests/unit/GlobalUiZeroEmojiGuardTest.mjs`: `0` emojis UI en `app.js`, vistas, componentes y `OfflineStorage.js`, con el `©` legal excluido y las tablas legadas `.icon`/`MACHINE_TYPE_ICONS` fuera del alcance.
  * Accesibilidad WCAG 2.1 AA: borde `var(--color-ink-muted)` y `:focus-visible` global, `prefers-reduced-motion` consolidado, `aria-label` en filtros, `<h1>` por superficie y `<h3>` en `MachineCard.js`, único `<main>` en `app.js` (las vistas públicas conservan `<main class="vg-public-main">`), ergonomía móvil `16px`/`44px` y `@media print` con `body` blanco.
* **Objetivo:** Cerrar la deuda técnica residual de CSS/JS en todo el frontend tras completar todas las superficies.
* **Alcance clave:**
  * Auditoría de `DesignTokenDebtRatchetTest.mjs` para reducir `CEILING` al mínimo técnico real (conservando únicamente los colores introducidos por datos de usuario, como `operational_zones.color_hex` o colores de lienzo de firma).
  * Limpieza de reglas CSS obsoletas en `public/assets/css/styles.css`.
  * Auditoría integral de accesibilidad (contraste WCAG 2.1 AA, teclado, `prefers-reduced-motion`) y consistencia visual entre los 5 roles.
  * Evaluación separada (fuera de alcance actual) de futuras mejoras opcionales como Modo Oscuro, solo si el Product Owner lo solicita explícitamente.

---

## 5. Protocolo Operativo entre Oleadas (SDD + ODD)

Cada nueva oleada (**M45** a **M50**) seguirá exactamente el mismo flujo disciplinado establecido en **M44**:

1. **Rama dedicada desde `new-design`:** crear la nueva rama de oleada partiendo siempre de `new-design` actualizada (p. ej., `re-design-coordinator-subtabs`, `re-design-site-portal`, `re-design-technician-mobile`).
2. **SDD Fase 1 (Especificación):** redactar `specs/<NN>-<nombre>/spec.md`, su espejo en `specs/functional/` y el contrato técnico en `specs/technical/` definiendo exactamente qué archivos entran y qué *Non-Goals* quedan fuera.
3. **Desambiguación y Auditoría QA:** resolver preguntas `Q#` de una en una y ejecutar auditoría QA preventiva (`QA#`) contra código, pruebas de guardia existentes y `constitution.md`.
4. **SDD Fase 2 (Planificación y ODD):** tras aprobación expresa del Product Owner, redactar `plan.md`, `tasks.md` y el seguimiento `odd/tasks/<nombre>.md` (+ espejo en Engram) con el primer commit documental.
5. **Ejecución TDD y PR contra `new-design`:** completar y commitear cada tarea con pruebas en verde (`php -l`, `node --check`, guardas, Chromium en `1440×900` y `360×800`), cerrar la oleada con `php tests/run_all.php` y `traceability-matrix.md`, y abrir PR apuntando como rama base a **`new-design`**. El merge a `main` se realiza únicamente mediante un PR final **`new-design` → `main`** cuando el rediseño completo esté validado.
