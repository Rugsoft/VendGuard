# Plan de Tareas de Implementación (`tasks.md`): Cuenta de Explotación y Rentabilidad Real por Máquina y Sede (`42-machine-site-unit-economics-bi`)

**Módulo:** `42-machine-site-unit-economics-bi` (Feature 31 de [`docs/features_pendientes.md`](../../docs/features_pendientes.md))  
**Versión:** 1.3 (Alineado con `spec.md` v1.3 y `plan.md` v1.3: `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-6`)<br>
**Estado:** v1.3 actualizado el 2026-12-12 · Puerta SDD Fase 2 superada · ✅ Completado (`9/9` tareas)\
**Metodología:** SDD (Specification-Driven Development) · Clean Architecture · TDD / Guardas de Esquema, Diseño y Rendimiento  
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    P1["Fase 1: Dominio Puro y DTOs\n(T-UEB-01)"] --> P2["Fase 2: Repositorio PDO PostgreSQL\n(T-UEB-02)"]
    P2 --> P3["Fase 3: Servicios BI y CSV\n(T-UEB-03)"]
    P3 --> P4["Fase 4: API REST y Cliente API\n(T-UEB-04)"]
    P4 --> P5["Fase 5: Blindaje y Rendimiento\n(T-UEB-05)"]
    P5 --> P6["Fase 6: Frontend Vue 3, Chart.js y SW\n(T-UEB-06)"]
    P6 --> P7["Fase 7: Chromium 360px y 1440px\n(T-UEB-07)"]
    P7 --> P8["Fase 8: Batería Global y Cierre\n(T-UEB-08 y T-UEB-09)"]
```

| Fase | Tareas | Descripción | Tiempo Estimado |
| :--- | :--- | :--- | :--- |
| **Fase 1** | `T-UEB-01` | Validador `UnitEconomicsBiFilterValidator`, calculador puro `UnitEconomicsBiCalculator`, DTOs `UnitEconomicsBiFilterDto` / `UnitEconomicsBiReportDto` y suite `UnitEconomicsBiDomainTest.php` | ~50 min |
| **Fase 2** | `T-UEB-02` | Contrato `UnitEconomicsBiRepositoryInterface` e implementación `PdoUnitEconomicsBiRepository` (0 DDL, consultas `GROUP BY machine_id` independientes) + `PdoUnitEconomicsBiRepositoryTest.php` | ~60 min |
| **Fase 3** | `T-UEB-03` | Servicios `UnitEconomicsBiAnalyticsService` y `UnitEconomicsBiExportService` (CSV 5 secciones `UTF-8 BOM` `;`, Art. V.4, anti-fórmulas + auditoría `EXPORT_UNIT_ECONOMICS_BI_CSV`) + `UnitEconomicsBiServiceTest.php` | ~45 min |
| **Fase 4** | `T-UEB-04` | Rutas RBAC en `AppRouter.php`, acciones en `CoordinatorMetricsController.php`, métodos en `api.js` (`fetch`+`Blob`) y suite `UnitEconomicsBiApiTest.php` | ~50 min |
| **Fase 5** | `T-UEB-05` | Blindaje constitucional integral (`UnitEconomicsBiConstitutionalTest.php`) y certificación de latencia SQL `p95 < 250 ms` (`UnitEconomicsBiPerformanceTest.php`) | ~45 min |
| **Fase 6** | `T-UEB-06` | Componente `CoordinatorUnitEconomicsBiTab.js`, integración en `CoordinatorMetricsView.js`, etiqueta en `AuditActionLabels.js`, precache en `public/sw.js` (`v39`), suite `unit_economics_bi_tab.test.mjs` y guardas | ~75 min |
| **Fase 7** | `T-UEB-07` | Verificación visual y responsiva en Chromium real (`360 × 800 px` y `1440 × 900 px`) con `UnitEconomicsBiLayoutBrowserTest.php`, runner y harness | ~40 min |
| **Fase 8** | `T-UEB-08` .. `T-UEB-09` | Registro y ejecución de batería global (`php tests/run_all.php`) + canal `new_engine`, `traceability-matrix.md`, cierre en `docs/features_pendientes.md`, `DocMetricsGuard` y `PostgresSchemaTest` | ~35 min |

---

## Detalle de Tareas

- [x] **T-UEB-01 · Dominio puro de filtrado, cuenta de explotación, semáforo y DTOs (`UnitEconomicsBiFilterValidator`, `UnitEconomicsBiCalculator`, `UnitEconomicsBiFilterDto`, `UnitEconomicsBiReportDto`) + suite `UnitEconomicsBiDomainTest.php`**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RF-01.3`, `RF-02`, `RF-03`, `RF-04`, `D1`–`D4`, `C1`–`C4`, `Q1`–`Q6`, `QA-1`, `QA-3`–`QA-6`.
  - **Ficheros:**
    - Crear: `src/Core/Service/UnitEconomicsBiFilterValidator.php`, `src/Core/Service/UnitEconomicsBiCalculator.php`, `src/Application/DTO/UnitEconomicsBiFilterDto.php`, `src/Application/DTO/UnitEconomicsBiReportDto.php`.
    - Test: `tests/unit/UnitEconomicsBiDomainTest.php`.
  - **Interfaces:**
    - Produce: `UnitEconomicsBiFilterValidator::validate(array $query, ?DateTimeImmutable $now = null): UnitEconomicsBiFilterDto` (lanza `InvalidArgumentException` con código/constante `INVALID_FILTER_PARAMS`); `UnitEconomicsBiCalculator::buildReport(...)` devolviendo estructura exacta para `UnitEconomicsBiReportDto`.
  - **Alcance TDD:**
    - Primero en rojo: validar ventana por defecto 30 días en `Europe/Madrid`, intervalo `[from 00:00:00, to+1d 00:00:00)`, `400` por par incompleto, fecha inválida, `from > to`, `> 366` días, `to > today` permitido, IDs `<= 0`, listas blancas `machine_type` y `profitability_status`.
    - Probar fórmula P&L sin doble conteo de mermas (`M34`/`M29`/`M41`), descuadres (`M35`) ni reintegros en mano; devengo puro negativo en `net_technical_cost_eur` (`Q1`) sin disparar falsamente `REVIEW_TECHNICAL_COSTS`; 4 estados de semáforo (`NO_AUDIT`, `DEFICIT_VAMPIRE`, `WATCHLIST < 15,00 %`, `PROFITABLE >= 15,00 %`); precedencia exacta de sugerencias (`25 %` técnico, `15 %` merma **solo** `M34` excluyendo `M29`/`M41` por `QA-3`, `5 %` reintegros digitales, fallback reubicación); orden financiero puro + `has_sanitary_alert` (`Q4`); recálculo bajo `profitability_status` manteniendo los 3 contadores territoriales (`Q2`, `Q3`, `QA-1`); Gráfico 2 excluyendo `NO_AUDIT` (`QA-4`); inclusión `NO_AUDIT` con solo pendiente `M35` o `.dex` `M39` (`QA-5`); etiqueta `by_model` determinista por menor `machine_code ASC` y recomputación de `net_margin_pct` en agrupaciones (`QA-6`, `C4`).
  - **Verificación prevista:** `php tests/unit/UnitEconomicsBiDomainTest.php`
  - **Cierre (2026-12-11):** `UnitEconomicsBiFilterValidator`, `UnitEconomicsBiFilterDto`, `UnitEconomicsBiCalculator` y `UnitEconomicsBiReportDto` creados con `declare(strict_types=1);` etiquetas de grupo literales del contrato (`Sin zona` solo sin demarcación, sin valores de reserva inventados); `UnitEconomicsBiDomainTest.php` **231/231 aserciones · `exit=0`**; regresión directa `RestockingBiDomainTest` **250/250 · `exit=0`**; `php -l` limpio en los cinco ficheros y `git diff --check` sin hallazgos; **0 DDL**.

- [x] **T-UEB-02 · Contrato e implementación PDO de lectura agregada sin DDL (`UnitEconomicsBiRepositoryInterface`, `PdoUnitEconomicsBiRepository`) + suite `PdoUnitEconomicsBiRepositoryTest.php`**
  - **Requisitos:** `RF-01.1`, `RF-01.3`, `RF-02`, `RF-04.1`, `RNF-01`, `RNF-02`, `D6`, `C1`, `C2`, `Q3`, `Q5`, `Q6`, `QA-5`, `QA-6`, `Art. II`, `Art. III`, `Art. IV`.
  - **Ficheros:**
    - Crear: `src/Core/Domain/Repository/UnitEconomicsBiRepositoryInterface.php`, `src/Infrastructure/Repository/PdoUnitEconomicsBiRepository.php`.
    - Test: `tests/integration/PdoUnitEconomicsBiRepositoryTest.php`.
  - **Interfaces:**
    - Consume: `UnitEconomicsBiFilterDto`.
    - Produce: 11 métodos de lectura agregada por `machine_id` y catálogos (`fetchMachineCatalog`, `fetchCashCollectionsByMachine`, `fetchRestockProductCostsByMachine`, `fetchReplacedPartsByMachine`, `fetchWorkshopSavingsByMachine`, `fetchDigitalRefundsByMachine`, `fetchSanitarySpoilageByMachine`, `fetchDexReferenceSalesByMachine`, `countTerritorialSilentActiveMachines`, `countTerritorialQuarantinedMachinesWithoutActivity`, `fetchAvailableFilters`).
  - **Alcance TDD:**
    - Primero en rojo sobre PostgreSQL hermético: límites exactos en `Europe/Madrid` (incluido cambio horario DST); ausencia de producto cartesiano al combinar múltiples cargas, repuestos, arqueos, reintegros y actas en la misma máquina; `M35` separando cerradas vs pendientes; `M34` excluyendo `ABORTED_THERMAL_BREACH`; `M06` correctivo + preventivo; `M27` solo `REFURBISHED_RESTORED` por `resolved_at`; `M08` `PAID_DIGITAL` excluyendo `paid_at IS NULL` y `is_active = FALSE` (`QA-6`); `M29` vs `M41` (`quarantine_origin = 'BATCH_RECALL'`); `M39` excluyendo `out_of_order_sync = TRUE` y calculando `BOOL_OR(counter_reset_detected)` (`Q5`); `countTerritorialSilentActiveMachines` excluyendo pausas estacionales (`Q3`); bajas lógicas con actividad y `available_filters.locations` con `zone_id` para cascada cliente (`QA-6`).
  - **Verificación prevista:** `php tests/integration/PdoUnitEconomicsBiRepositoryTest.php`
  - **Cierre (2026-12-11):** `UnitEconomicsBiRepositoryInterface` con los 10 métodos de lectura y `PdoUnitEconomicsBiRepository` con una consulta agregada por fuente (`GROUP BY machine_id`, sin producto cartesiano `1:N`), ventana semiabierta `[fromAt, toExclusiveAt)` por marca operativa de cada tabla y ámbito `zone_id`/`location_id`/`machine_type` resuelto vía `locations`; `M35` separa cerradas de pendientes, `M34` solo `COMPLETED`, `M27` solo `REFURBISHED_RESTORED`, `M08` solo `PAID_DIGITAL` vivo con `COALESCE(paid_amount, 0.00)`, `M29`/`M41` separados por `BATCH_RECALL`, `.dex` elegible sin `out_of_order_sync` con `BOOL_OR(counter_reset_detected)`, silencio territorial sin pausas estacionales y catálogos con `zone_id` para cascada. `PdoUnitEconomicsBiRepositoryTest.php` **63/63 aserciones · `exit=0`** sobre esquema aislado `t_ueb02_repositorio` (61 tablas, residuo 0); regresión directa `UnitEconomicsBiDomainTest` **231/231 · `exit=0`**; `php -l` limpio en los tres ficheros y `git diff --check` sin hallazgos; **0 DDL**.

- [x] **T-UEB-03 · Servicios de aplicación BI y exportación CSV auditada (`UnitEconomicsBiAnalyticsService`, `UnitEconomicsBiExportService`) + suite `UnitEconomicsBiServiceTest.php`**
  - **Requisitos:** `RF-02`, `RF-06.2`, `D5`, `C3`, `C5`, `QA-1`, `QA-2`, `QA-6`, `Art. III.3`, `Art. V.4`.
  - **Ficheros:**
    - Crear: `src/Application/Service/UnitEconomicsBiAnalyticsService.php`, `src/Application/Service/UnitEconomicsBiExportService.php`.
    - Test: `tests/unit/UnitEconomicsBiServiceTest.php`.
  - **Interfaces:**
    - Consume: `UnitEconomicsBiRepositoryInterface`, `UnitEconomicsBiCalculator`, `AuditLogger`.
    - Produce: `UnitEconomicsBiAnalyticsService::buildReport(UnitEconomicsBiFilterDto): UnitEconomicsBiReportDto`; `UnitEconomicsBiExportService::exportCsv(UnitEconomicsBiFilterDto, array $actor): string`.
  - **Alcance TDD:**
    - Primero en rojo: orquestación limpia de las 11 lecturas hacia `UnitEconomicsBiReportDto`; generación CSV `UTF-8 BOM` (`\xEF\xBB\xBF`), separador `;`, decimales con coma, aviso confidencial Art. V.4, 5 secciones siempre presentes (incluso en periodo vacío o filtro sin resultados), contadores territoriales (`pending_vault_collections_count`, `silent_active_machines_count`, `sanitary_alert_machines_count`) en Sección 1, `.dex` e insignias sanitarias solo en Sección 2 (`QA-6`), neutralización estricta `=+-@\t\r` con `'` y registro atómico vía `AuditEvent::forGlobalExport()` con `ENTITY_MACHINE_CASH_COLLECTION`, `entity_id = 0` y acción `EXPORT_UNIT_ECONOMICS_BI_CSV` (`QA-2`).
  - **Verificación prevista:** `php tests/unit/UnitEconomicsBiServiceTest.php`
  - **Cierre (2026-12-11):** `UnitEconomicsBiAnalyticsService` orquesta las 10 lecturas agregadas del repositorio y delega el ensamblado en `UnitEconomicsBiCalculator`; `UnitEconomicsBiExportService` genera CSV `UTF-8 BOM` con `;`, aviso de confidencialidad Art. V.4, cinco secciones siempre presentes (incluso en periodo vacío), contadores territoriales en la Sección 1, `.dex` e insignias sanitarias solo en la Sección 2, decimales con coma y neutralización `=+-@\t\r`; la descarga deja un único `EXPORT_UNIT_ECONOMICS_BI_CSV` bajo `ENTITY_MACHINE_CASH_COLLECTION` con `entity_id = 0` y los filtros completos. `UnitEconomicsBiServiceTest.php` **32/32 aserciones · `exit=0`**; regresión directa `UnitEconomicsBiDomainTest` **231/231 · `exit=0`**; `php -l` limpio en los tres ficheros y `git diff --check` sin hallazgos; **0 DDL**.

- [x] **T-UEB-04 · Capa HTTP REST y cliente API (`AppRouter.php`, `CoordinatorMetricsController.php`, `public/assets/js/api.js`) + suite `UnitEconomicsBiApiTest.php`**
  - **Requisitos:** `RF-01.2`, `RF-06.1`, `RF-06.2`, `RNF-03`, `C5`, `Q6`, `Art. V.4`.
  - **Ficheros:**
    - Modificar: `src/Presentation/Routing/AppRouter.php`, `src/Presentation/Controller/CoordinatorMetricsController.php`, `public/assets/js/api.js`.
    - Test: `tests/integration/UnitEconomicsBiApiTest.php`.
  - **Interfaces:**
    - Produce: `GET /api/coordinator/metrics/unit-economics/export` (registrada antes que `GET /api/coordinator/metrics/unit-economics`, ambas con `InternalAuthMiddleware(COORDINATOR)`), `CoordinatorMetricsController::getUnitEconomicsBi()`, `CoordinatorMetricsController::exportUnitEconomicsBiCsv()`, `api.metrics.getUnitEconomicsBi(params)` y `api.metrics.downloadUnitEconomicsBiCsv(params)` vía `fetch` + `Blob`.
  - **Alcance TDD:**
    - Primero en rojo: `401` sin sesión, `403` para `TECHNICIAN` y `RESTOCKER`, `400 INVALID_FILTER_PARAMS` en parámetros sintácticamente inválidos, `200 OK` vacío ante IDs inexistentes o cruce `zone_id`+`location_id` incompatible (`Q6`), payload JSON de 8 bloques, descarga CSV con cabeceras `Content-Type` / `Content-Disposition` `vendguard_unit_economics_bi_{from}_{to}.csv` y registro verificado en `audit_log`; comprobación sintáctica `node --check public/assets/js/api.js`.
  - **Verificación prevista:** `php tests/integration/UnitEconomicsBiApiTest.php`
  - **Cierre (2026-12-11):** rutas `GET /api/coordinator/metrics/unit-economics/export` (registrada antes que el informe) y `GET /api/coordinator/metrics/unit-economics`, ambas con `InternalAuthMiddleware(COORDINATOR)`; `CoordinatorMetricsController` publica `getUnitEconomicsBi()` y `exportUnitEconomicsBiCsv()` con filtro validado por `UnitEconomicsBiFilterValidator` y servicios perezosos; `api.metrics` publica `getUnitEconomicsBi(params)` y `downloadUnitEconomicsBiCsv(params)` vía `fetch` + `Blob` (`downloadFile`), sin token en URL. `UnitEconomicsBiApiTest.php` **32/32 aserciones · `exit=0`**; regresiones directas `RestockingBiApiTest` **23/23 · `exit=0`**, `UnitEconomicsBiServiceTest` **32/32 · `exit=0`** y `UnitEconomicsBiDomainTest` **231/231 · `exit=0`**; `php -l` limpio, `node --check public/assets/js/api.js` limpio y `git diff --check` sin hallazgos; **0 DDL**.

- [x] **T-UEB-05 · Blindaje constitucional integral (`UnitEconomicsBiConstitutionalTest.php`) y certificación de rendimiento SQL `0 DDL` (`UnitEconomicsBiPerformanceTest.php`)**
  - **Requisitos:** `Art. II`, `Art. III.1–III.3`, `Art. IV`, `Art. V.4`, `Art. VI`, `RNF-01`, `RNF-02`, `RNF-03`, `C6`, `QA-2`, `QA-6`.
  - **Ficheros:**
    - Test (crear): `tests/integration/UnitEconomicsBiConstitutionalTest.php`, `tests/integration/UnitEconomicsBiPerformanceTest.php`.
  - **Alcance TDD:**
    - `UnitEconomicsBiConstitutionalTest`: certifica exclusión `ABORTED_THERMAL_BREACH`, visibilidad sanitaria (`sanitary_alert_machines_count`, `has_sanitary_alert`, separación `M29`/`M41`, Art. II); inclusión de bajas lógicas con `is_active = false`, `trg_no_delete_audit_log` y cero borrados (Art. III); **61 tablas / 67 ENUMs / 38 migraciones intactas**, cero DDL y cero dependencias externas (Art. IV); bloqueo `401`/`403` para no-`COORDINATOR`, ausencia de rutas/campos económicos en Sede/QR/Albaranes, descarga exclusiva por `fetch` + `Blob` sin `window.open` ni token en URL (Art. V.4); integridad sin cambios de ficheros fuera de alcance (`ExecutiveReportModal.js`, `CoordinatorDashboardView.js`, `CoordinatorPlanogramTab.js`, `CoordinatorRestockingBiTab.js`, `LocationPortalView.js`, `QrReportView.js`, Art. VI).
    - `UnitEconomicsBiPerformanceTest`: mide latencia sobre PostgreSQL real con parque sintético representativo de múltiples fuentes (`M35`, `M34`, `M06`, `M27`, `M08`, `M29`/`M41`, `M39`) asegurando `p95 < 250 ms` pese a la ausencia de índices dedicados en columnas temporales bajo `0 DDL` (`QA-6`).
  - **Verificación prevista:** `php tests/integration/UnitEconomicsBiConstitutionalTest.php` y `php tests/integration/UnitEconomicsBiPerformanceTest.php`
  - **Cierre (2026-12-11):** `UnitEconomicsBiConstitutionalTest.php` **37/37 aserciones · `exit=0`** y `UnitEconomicsBiPerformanceTest.php` **2/2 aserciones · `exit=0`**. El constitucional certifica sobre motor real y esquema aislado `t_ueb05_constitucion`: exclusión de la visita `ABORTED_THERMAL_BREACH` del producto cargado (Art. II), separación `M29`/`M41` y contador `sanitary_alert_machines_count` (`Q4`, `QA-1`), no disparo de `ADJUST_PLANOGRAM_SPOILAGE` por merma sanitaria (`QA-3`), bajas lógicas de máquina/sede/zona con `is_active = false`, `trg_no_delete_audit_log` verificado con un `DELETE` rechazado y evento global `EXPORT_UNIT_ECONOMICS_BI_CSV` con `entity_id = 0` (Art. III), **61 tablas / 67 ENUM / 38 migraciones**, cero DDL, cero borrados y solo imports propios o nativos (Art. IV), `401`/`403` en ambas rutas, `404` en Sede/QR/público, descarga `fetch` + `Blob` sin `window.open` ni token en URL y CSV con BOM, cinco secciones y aviso confidencial (Art. V.4), y huellas LF de los seis ficheros protegidos intactas (Art. VI). El rendimiento mide `buildReport()` sobre 40 máquinas con las siete fuentes: 2 calentamientos + 15 muestras, **p95 = 30,6 ms · `exit=0`** frente al presupuesto de 250 ms. Regresiones `UnitEconomicsBiApiTest` **32/32**, `PdoUnitEconomicsBiRepositoryTest` **63/63**, `UnitEconomicsBiServiceTest` **32/32** y `UnitEconomicsBiDomainTest` **231/231**, todas `exit=0`; `php -l`, `node --check public/assets/js/api.js` y `git diff --check` limpios; residuo 0 de esquemas temporales; **0 DDL**.

- [x] **T-UEB-06 · Interfaz Vue 3 ESM (`CoordinatorUnitEconomicsBiTab.js`, `CoordinatorMetricsView.js`, `AuditActionLabels.js`, `public/sw.js`) + suite `unit_economics_bi_tab.test.mjs` y guardas**
  - **Requisitos:** `RF-05`, `RF-06.2`, `D4`, `D5`, `RNF-04`, `QA-1`, `QA-2`, `QA-4`, `QA-6`, `docs/design.md`.
  - **Ficheros:**
    - Crear: `public/assets/js/components/CoordinatorUnitEconomicsBiTab.js`.
    - Modificar: `public/assets/js/views/CoordinatorMetricsView.js`, `public/assets/js/utils/AuditActionLabels.js`, `public/sw.js` (`vendguard-app-shell-v39`).
    - Test (crear): `tests/frontend/unit_economics_bi_tab.test.mjs`.
  - **Interfaces:**
    - Consume: `api.metrics.getUnitEconomicsBi`, `api.metrics.downloadUnitEconomicsBiCsv`, `window.Chart`, tokens CSS computados vía `getComputedStyle`.
    - Produce: sub-pestaña `data-testid="tab-unit-economics-bi"` en `CoordinatorMetricsView.js`, componente `CoordinatorUnitEconomicsBiTab` y etiqueta `EXPORT_UNIT_ECONOMICS_BI_CSV` en `AuditActionLabels.js`.
  - **Alcance TDD:**
    - Primero en rojo: presencia de pestaña **«💹 Rentabilidad y Explotación»**, ocultamiento de la barra global de SAT mientras esté activa, barra de filtros propios con cascada cliente `zone_id -> location_id` limpiando `location_id` al quedar fuera de zona, los 3 avisos territoriales (banner sanitario `QA-1`, banner bolsas pendientes `Q2`, aviso activas silenciosas `Q3`), tarjetas KPI con `—` cuando `net_margin_pct === null`, Gráfico 1 admitiendo eje negativo (`Q1`/`QA-6`), Gráfico 2 excluyendo `NO_AUDIT` con aviso vacío (`QA-4`), `stop()` antes de `destroy()` y `animation: false`, degradación limpia sin `window.Chart`, selector de 4 tablas con insignias *«Baja»*, *«Cuarentena»/«Merma APPCC»/«Recall»*, aviso reinicio `.dex` (`Q5`), sugerencia determinista, cero literales hex en JS y descarga CSV autenticada; verificar en verde `AuditActionCatalogTest`, `OfflinePwaAssetsAndUiGuardTest`, `DesignTokenDebtRatchetTest`, `FrontendTemplateCompileTest` y guardas de layout/shell.
  - **Verificación prevista:** `node --test tests/frontend/unit_economics_bi_tab.test.mjs tests/unit/CoordinatorLoginShellGuardTest.mjs tests/unit/CoordinatorTriageLayoutGuardTest.mjs tests/unit/MobileShellLayoutGuardTest.mjs tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`
  - **Cierre (2026-12-11):** `CoordinatorUnitEconomicsBiTab.js` publicado con barra de filtros propia (`from`, `to`, cascada `zone_id` → `location_id`, `machine_type`, `profitability_status`), tres avisos territoriales (sanitario `QA-1`, bolsas `Q2`, activas silenciosas `Q3`), diez tarjetas KPI con «—» sin denominador, cuatro tarjetas de fugas informativas, dos gráficos Chart.js con tokens computados (`stop()` antes de `destroy()`, `animation: false`, Gráfico 1 con eje negativo `Q1`, Gráfico 2 solo auditadas con vacío `QA-4`) y degradación sin `window.Chart`; cuatro tablas (Máquina, Modelo, Sede, Zona) con insignias *Baja*, *Cuarentena*, *Merma APPCC*, *Recall* y aviso de reinicio `.dex` `Q5`; descarga CSV autenticada sin `window.open`. `CoordinatorMetricsView.js` registra la sub-pestaña «💹 Rentabilidad y Explotación» (`data-testid="tab-unit-economics-bi"`) y oculta la barra global de SAT también en ella; `AuditActionLabels.js` cataloga `EXPORT_UNIT_ECONOMICS_BI_CSV`; `public/sw.js` precachea el componente y sube a `vendguard-app-shell-v39`. La suite M38 se actualizó a la nueva caché y al ocultamiento compartido sin perder aserciones. `unit_economics_bi_tab.test.mjs` **49/49 aserciones · `exit=0`**; regresión `restocking_bi_tab.test.mjs` **55/55**, `AuditActionCatalogTest` **27/27** y las seis guardas Node (`LoginShell`, `TriageLayout`, `MobileShellLayout`, `OfflinePwaAssetsAndUi`, `DesignTokenDebtRatchet`, `FrontendTemplateCompile`) **6/6 ficheros · `exit=0`**; `node --check` limpio en los cuatro JS modificados y `git diff --check` sin hallazgos; **0 DDL** y ficheros protegidos intactos.

- [x] **T-UEB-07 · Prueba visual y responsiva en Chromium real (`360 × 800 px` y `1440 × 900 px`) (`UnitEconomicsBiLayoutBrowserTest.php`)**
  - **Requisitos:** `RF-05.1`, `RF-05.2`, `RNF-04`, `RNF-05`, `QA-1`, `QA-4`, `QA-6`, `docs/design.md`.
  - **Ficheros:**
    - Crear: `tests/integration/UnitEconomicsBiLayoutBrowserTest.php`, `tests/Support/UnitEconomicsBiLayoutBrowserRunner.mjs`, `tests/frontend/unit_economics_bi_layout_harness.html`.
  - **Alcance TDD:**
    - Montar `CoordinatorMetricsView` real con estilos y `chart.umd.min.js` de producción en Chromium headless: comprobar a `360 × 800 px` y `1440 × 900 px` ausencia de desbordamiento horizontal (`scrollWidth <= clientWidth`), desaparición de la barra global de SAT y único botón CSV, filtros y cascada zona/sede, 3 avisos territoriales, renderizado real de ambos `<canvas>` Chart.js (incluido eje negativo `Q1` y estado vacío de Gráfico 2 ante `NO_AUDIT` `QA-4`), conmutación entre las 4 tablas (Máquina, Modelo, Sede, Zona) con insignias sanitarias y de baja, disparo CSV por `fetch` autenticado y consola del navegador sin errores.
  - **Verificación prevista:** `php tests/integration/UnitEconomicsBiLayoutBrowserTest.php`
  - **Cierre (2026-12-11):** `UnitEconomicsBiLayoutBrowserTest.php` **38/38 aserciones · `exit=0`** sobre Chromium real (Playwright Chromium 1228) a `360 × 800` y `1440 × 900`: documento sin desbordamiento horizontal, sub-pestaña montada y barra global de SAT oculta con un único CSV; seis filtros con altura táctil y cascada zona/sede que limpia `location_id`; tres avisos territoriales, diez tarjetas KPI y cuatro fugas; dos `<canvas>` Chart.js reales con P&L negativo (`Q1`) y Top 10 solo auditado (`QA-4`) más conmutador Peores/Mejores; estado vacío «Sin máquinas con arqueo cerrado en el filtro activo» y recuperación posterior; cuatro tablas (Máquina, Modelo, Sede, Zona) con insignias *Baja*, *Cuarentena*, *Merma APPCC*, *Recall* y aviso `.dex`; descarga CSV por `fetch` con `Bearer`; consola sin errores; ida y vuelta con la barra global; escritorio `1440 × 900` con gráficos de más de 1000 px y todas las tablas contenidas. El único ajuste de producto fue el testid `ueb-leakage-grid` para medir la rejilla. Regresiones `unit_economics_bi_tab.test.mjs` **49/49**, `restocking_bi_tab.test.mjs` **55/55** y `AuditActionCatalogTest` **27/27**, todas `exit=0`; `php -l`, `node --check` y `git diff --check` limpios; **0 DDL** y protegidos intactos.

- [x] **T-UEB-08 · Integración en corredores de pruebas, batería global (`php tests/run_all.php`) y canal `new_engine`**
  - **Requisitos:** `RNF-05`, `Art. I`, `Art. IV`.
  - **Ficheros:**
    - Modificar (si procede según registro del corredor): `tests/run_all.php` / `tests/run_new_engine.php`.
  - **Alcance TDD:**
    - Incorporar las nuevas suites del Módulo 42 en el registro estándar si no se autodescubren, ejecutar la batería global completa (`php tests/run_all.php`) y el canal `new_engine` (`.env.docker-tls`), asegurando `100 %` en verde y residuo `0` de esquemas temporales.
  - **Verificación prevista:** `php tests/run_all.php` y `php tests/run_new_engine.php`
  - **Cierre (2026-12-11):** las ocho suites del módulo se autodescubren por marca y por glob; no hizo falta tocar los corredores. Batería global **490/490 suites · 19.730/19.730 aserciones · `exit=0`**, con `DocMetricsGuard` coherente, 0 residuos y `new_engine` derivado (0 ejecutadas aquí). Canal `new_engine` **98/98 suites · 3.408/3.408 aserciones · 0 no ejecutables · `exit=0`**. La primera corrida destapó ocho rojos reales y los cerró: seis pins del Service Worker que seguían en `v38` tras el bump a `v39` de T-UEB-06 (`batch_recall_modals`, `coordinator_product_loading_tab`, `restocker_route_view` ×2, `N8nChatScopeTest`, `eva_dts_offline_queue`, `usage_wear_offline_queue`); la allowlist constitucional de M42, que no incluía la vista `CoordinatorMetricsView.js`; y el conteo ENUM de M38, que multiplicaba columnas por tipnames homónimos de otro esquema. Un esquema residual `t_offline24_api` de `OfflinePwaSyncApiTest` se drenó al ejecutar su suite y el canal terminó con **0 esquemas temporales**. Cifras vivas sincronizadas en `README.md` (insignia, resumen y árbol: **490 suites · 19.730 aserciones**; fases **221/119/147/3**) y en `docs/features_pendientes.md`; el comando del canal pasa a **98 suites** en `README.md` y `deploy/local/postgres/README.md`. **0 DDL**, 61 tablas / 67 ENUM / 38 migraciones y protegidos intactos.

- [x] **T-UEB-09 · Matriz de trazabilidad (`traceability-matrix.md`), cierre documental en `docs/features_pendientes.md` y guardas finales**
  - **Requisitos:** `RF-01`–`RF-06`, `RNF-01`–`RNF-05`, `Art. I`, `Art. VI`.
  - **Ficheros:**
    - Crear: `specs/42-machine-site-unit-economics-bi/traceability-matrix.md`.
    - Modificar: `docs/features_pendientes.md` (marcar Feature 31 como implementada en Módulo 42 con métricas verificadas) y `README.md` solo si `DocMetricsGuard` exige sincronización de cifras globales.
  - **Alcance:**
    - Mapear cada `RF`, `RNF`, `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-6` y artículo constitucional a su archivo y suite verificada; confirmar `DocMetricsGuard` y `PostgresSchemaTest` (61 tablas / 67 `ENUM` / 38 migraciones intactas) al 100 % en verde.
  - **Verificación prevista:** `php tests/unit/DocMetricsGuardTest.php` (o suite equivalente) y `php tests/run_all.php`
  - **Cierre (2026-12-11):** `traceability-matrix.md` creada con la trazabilidad completa de `RF-01`–`RF-06`, `RNF-01`–`RNF-05`, `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-6` y Art. I–VII, cada fila con su suite y recuento reales. Feature 31 marcada como **✅ 100% IMPLEMENTADA (Módulo 42)** en `docs/features_pendientes.md`, con 8 suites propias (**484 aserciones**), `p95` de 30,6 ms y layout **38/38** a `360 × 800` y `1440 × 900`. `DocMetricsGuard` certificó **490 suites · 19.730 aserciones** en `php tests/run_all.php` (`exit=0`); `PostgresSchemaTest` **189/189**, `PostgresConstitutionalTest` **98/98** y `SchemaConvergenceParityTest` **42/42** (`exit=0`) confirman **61 tablas / 67 ENUM / 38 migraciones**, 0 DDL y 0 residuos. Canal `new_engine` **98/98 suites · 3.408 aserciones · `exit=0`**. Módulo cerrado con **5/5 DoD** y los seis protegidos intactos.
  - **Post-cierre (2026-12-12):** QA-1 amplía la cobertura funcional: `UnitEconomicsBiApiTest` **43/43 · `exit=0`** y `UnitEconomicsBiLayoutBrowserTest` **39/39 · `exit=0`** certifican una cuarentena activa sin actividad y el incremento del contador y del banner de 2 a 3 sin fila en `by_machine`. La prueba E2E `UnitEconomicsBiQuarantineE2ETest` **11/11 · `exit=0`** levanta `php -S`, inicia sesión real, siembra una cuarentena activa sin actividad y compara el banner con la API autenticada. Las 9 suites propias suman **508 aserciones**; cifra viva **490 suites · 19.741 aserciones** y canal `new_engine` **99/99 suites · 3.421 aserciones**; **0 DDL** y protegidos intactos.
