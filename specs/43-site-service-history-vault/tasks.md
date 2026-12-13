# Plan de Tareas de Implementación (`tasks.md`): Archivo Histórico de Actuaciones, SLA y Albaranes A4 en el Portal de Sede (`43-site-service-history-vault`)

**Módulo:** `43-site-service-history-vault` (Feature 32 de [`docs/features_pendientes.md`](../../docs/features_pendientes.md))
**Versión:** 1.2 (Alineado con `spec.md` v1.2 y `plan.md` v1.2: `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-4`)<br>
**Estado:** v1.2 actualizado el 2026-12-12 · Puerta SDD Fase 2 superada · En ejecución (`6/9` tareas)\
**Metodología:** SDD (Specification-Driven Development) · Clean Architecture · TDD / Guardas de Esquema, Diseño y Rendimiento
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    P1["Fase 1: Dominio Puro, Proyector y DTO\n(T-SHV-01)"] --> P2["Fase 2: Repositorio PDO PostgreSQL\n(T-SHV-02)"]
    P2 --> P3["Fase 3: Servicio y Auditoría\n(T-SHV-03)"]
    P3 --> P4["Fase 4: API REST y Cliente API\n(T-SHV-04)"]
    P4 --> P5["Fase 5: Blindaje y Rendimiento\n(T-SHV-05)"]
    P5 --> P6["Fase 6: Frontend Vue 3, A4 y SW\n(T-SHV-06)"]
    P6 --> P7["Fase 7: Chromium 360px y 1440px\n(T-SHV-07)"]
    P7 --> P8["Fase 8: Batería Global y Cierre\n(T-SHV-08 y T-SHV-09)"]
```

| Fase | Tareas | Descripción | Tiempo Estimado |
| :--- | :--- | :--- | :--- |
| **Fase 1** | `T-SHV-01` | Validador `SiteServiceHistoryFilterValidator`, calculador `SiteServiceHistoryCalculator`, proyector `SiteServiceSheetProjector`, DTO `SiteServiceHistoryFilterDto` y suite `SiteServiceHistoryDomainTest.php` | ~50 min |
| **Fase 2** | `T-SHV-02` | Contrato `SiteServiceHistoryRepositoryInterface` e implementación `PdoSiteServiceHistoryRepository` (`0 DDL`, `i.deleted_at IS NULL`, lectura `s.technician_id`, regla `S7`) + `PdoSiteServiceHistoryRepositoryTest.php` | ~60 min |
| **Fase 3** | `T-SHV-03` | Servicio `SiteServiceHistoryService` (orquestación de histórico, resumen, informe A4 con auditoría `VIEW_SITE_SLA_REPORT` y albarán con `VIEW_SERVICE_SHEET` + acceso `Q1`) + `SiteServiceHistoryServiceTest.php` | ~45 min |
| **Fase 4** | `T-SHV-04` | Controlador `SiteServiceHistoryController`, rutas `$siteAuth` en `AppRouter.php`, `has_previous_service_sheet` en `LocationPortalController::getMachines()`, métodos `api.site` en `api.js` y suite `SiteServiceHistoryApiTest.php` | ~55 min |
| **Fase 5** | `T-SHV-05` | Blindaje constitucional integral (`SiteServiceHistoryConstitutionalTest.php`) y certificación de latencia SQL `p95 < 250 ms` (`SiteServiceHistoryPerformanceTest.php`) | ~45 min |
| **Fase 6** | `T-SHV-06` | Componentes `LocationServiceHistoryTab.js` y `SiteMonthlySlaReportModal.js`, soporte `audience="site"` en `ServiceSheetModal.js`, botón `MachineCard.js`, integración en `LocationPortalView.js`, `@media print` en `service-sheet.css`, `AuditActionLabels.js`, `public/sw.js` (`v40`), suite `site_service_history_tab.test.mjs` y guardas | ~80 min |
| **Fase 7** | `T-SHV-07` | Verificación visual, responsiva y de impresión `@media print` en Chromium real (`360 × 800 px` y `1440 × 900 px`) con `SiteServiceHistoryLayoutBrowserTest.php`, runner y harness | ~45 min |
| **Fase 8** | `T-SHV-08` .. `T-SHV-09` | Ejecución completa de batería global (`php tests/run_all.php`) + canal `new_engine`, matriz de trazabilidad (`traceability-matrix.md`), cierre en `docs/features_pendientes.md`, `DocMetricsGuard` y `PostgresSchemaTest` | ~35 min |

---

## Detalle de Tareas

- [x] **T-SHV-01 · Dominio puro de filtrado, SLA mensual, alias y proyector A4 (`SiteServiceHistoryFilterValidator`, `SiteServiceHistoryCalculator`, `SiteServiceSheetProjector`, `SiteServiceHistoryFilterDto`) + suite `SiteServiceHistoryDomainTest.php`**
  - **Requisitos:** `RF-01.2`, `RF-01.3`, `RF-02`, `RF-03.2`, `RF-04.1`, `D1`–`D4`, `C1`–`C4`, `Q2`–`Q4`, `Q6`, `QA-3`, `QA-4`.
  - **Ficheros:**
    - Crear: `src/Core/Service/SiteServiceHistoryFilterValidator.php`, `src/Core/Service/SiteServiceHistoryCalculator.php`, `src/Core/Service/SiteServiceSheetProjector.php`, `src/Application/DTO/SiteServiceHistoryFilterDto.php`.
    - Test: `tests/unit/SiteServiceHistoryDomainTest.php`.
  - **Interfaces:**
    - Produce: `SiteServiceHistoryFilterValidator::validateListFilters(array $query, ?DateTimeImmutable $now = null): SiteServiceHistoryFilterDto`, `validateMonthQuery(array $query, ?DateTimeImmutable $now = null): array`, `validateSheetId(mixed $raw): ?int`; `SiteServiceHistoryCalculator::buildSummary(...)`, `buildMonthlyReport(...)`, `maskOperatorAlias(...)`, `neutralizeCancellationNotice(...)`; `SiteServiceSheetProjector::project(array $rawDocument, ?int $operatorId, ?string $machineIsActive = null): array`.
  - **Alcance TDD:**
    - Primero en rojo: validar `month` por defecto en `Europe/Madrid`, `'all'` permitido solo en listado, intervalos semiabiertos `[01 00:00:00, siguiente 00:00:00)`, rechazo `400 INVALID_FILTER_PARAMS` y `400 INVALID_SHEET_ID`, recorte de espacios y `#` en `q` (`<= 64`), paginación `1..50`.
    - Probar cálculo SLA neto descontando `PENDING_INFO` + techo `240 min` (`SlaTargetCalculator::isColdChainRisk()`), exclusión de `CANCELLED` y `CLOSED` sin `resolved_at` (`null` y `NOT_APPLICABLE`), `in_warranty_window` `<= 48 h`, paridad `L1_RESTOCKER` + `L2_SAT` en SLA/MTTR y solo `L2_SAT` en denominador de albaranes (`Q3`), regla `S7` (`Q4`), `mixed_sla_tiers_in_month` (`QA-4`), orden sanitario `by_machine` (`QA-3`), tope `200` en `interventions` (`Q6`), exclusión absoluta de `cancellation_reason` (`Q2`), proyección `parts` solo `{name, quantity}`, enmascaramiento de operario por `s.technician_id` (`QA-4`) y enmascaramiento parcial de `signer_document` (`*****567A` / `*` si `<= 4`, `Q6`).
  - **Verificación prevista:** `php tests/unit/SiteServiceHistoryDomainTest.php`
  - **Cierre (2026-12-13):** creados `SiteServiceHistoryFilterValidator` (mes por defecto en `Europe/Madrid`, `'all'` solo en listado, ventana semiabierta `[01 00:00:00, siguiente 00:00:00)`, `q` sin espacios ni `#` y `<= 64`, paginación `1..50` con `20` por defecto y `INVALID_FILTER_PARAMS` / `INVALID_SHEET_ID` con el campo culpable), `SiteServiceHistoryFilterDto` (bloque `filters` de siete claves), `SiteServiceHistoryCalculator` (SLA neto descontando `PENDING_INFO`, techo de `240 min` vía `SlaTargetCalculator::isColdChainRisk()`, `NOT_APPLICABLE` en `CANCELLED` y `CLOSED` sin `resolved_at`, ventana de garantía de `48 h`, alias enmascarado `L1_RESTOCKER`/`L2_SAT` desde `s.technician_id`, regla `S7`, `mixed_sla_tiers_in_month`, orden sanitario `QA-3` y tope `200` en `interventions`) y `SiteServiceSheetProjector` (lista blanca, `parts` solo `{name, quantity}`, técnico sustituido por alias y `signer_document` con los 4 últimos caracteres). `SiteServiceHistoryDomainTest.php` **187/187 aserciones · `exit=0`**; `php -l` limpio en los 5 ficheros y `git diff --check` sin hallazgos; **0 DDL**.

- [x] **T-SHV-02 · Contrato e implementación PDO de lectura sin DDL (`SiteServiceHistoryRepositoryInterface`, `PdoSiteServiceHistoryRepository`) + suite `PdoSiteServiceHistoryRepositoryTest.php`**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RF-02`, `RF-03.1`, `RF-04.1`, `RNF-01`, `RNF-02`, `D1`–`D3`, `D6`, `C1`, `C2`, `Q1`, `Q4`, `QA-1`, `QA-2`, `QA-4`, `Art. II`, `Art. III`, `Art. IV`.
  - **Ficheros:**
    - Crear: `src/Core/Domain/Repository/SiteServiceHistoryRepositoryInterface.php`, `src/Infrastructure/Repository/PdoSiteServiceHistoryRepository.php`.
    - Test: `tests/integration/PdoSiteServiceHistoryRepositoryTest.php`.
  - **Interfaces:**
    - Consume: `SiteServiceHistoryFilterDto`.
    - Produce: 6 métodos de lectura pura (`fetchPaginatedHistory`, `fetchMonthlyResolvedRecords`, `countMonthlyCancelled`, `fetchAvailableFilters`, `findServiceSheetContext`, `findIncidentIdsWithPreviousSheets`).
  - **Alcance TDD:**
    - Primero en rojo sobre PostgreSQL hermético: aislamiento estricto por `location_id`, `i.deleted_at IS NULL` en todas las consultas (`QA-4`), inclusión de `preventive_order_id IS NOT NULL` (`QA-2`) y exclusión de `preventive_maintenance_orders`, máquinas en baja lógica con actividad (`is_active = false`), `machine_id` de otra sede devolviendo vacío (`C2`), `LATERAL` de regla `S7` (`sh.resolution_at = i.resolved_at`, `Q4`) sin N+1, escape literal de `\`, `%` y `_` en `q` (`ILIKE`), lectura de `s.technician_id` en hojas vigentes e históricas (`QA-4`), detección batch de hojas previas para reaperturas (`QA-1`) y generación de `available_months` (12 meses + históricos).
  - **Verificación prevista:** `php tests/integration/PdoSiteServiceHistoryRepositoryTest.php`
  - **Cierre (2026-12-13):** creados `SiteServiceHistoryRepositoryInterface` (6 métodos de lectura pura, contrato de fila documentado y `findServiceSheetContext` con `has_previous_service_sheet`, `requested_sheet_found` y `operator_id`) y `PdoSiteServiceHistoryRepository` con CTE común de histórico (`i.deleted_at IS NULL`, estados finalizados, correctivas con `preventive_order_id`), SLA calculado en SQL (`GREATEST(0, …)` con descuento de pausas y techo de `240 min`), hoja vigente por `LATERAL` anclado a la regla `S7`, conteo de hojas y `COUNT` independiente de la página, escape `LIKE` de `\`, `%` y `_`, selector de máquinas activas más bajas con historial y `available_months` (12 naturales + históricos), y contexto de albarán con `s.technician_id`, documento congelado o vivo y detección batch de hojas previas. `PdoSiteServiceHistoryRepositoryTest.php` **80/80 aserciones · `exit=0`** sobre esquema aislado `t_shv02_repositorio` (61 tablas, residuo 0); regresión directa `SiteServiceHistoryDomainTest` **187/187 · `exit=0`**; `php -l` limpio en los tres ficheros y `git diff --check` sin hallazgos; **0 DDL**.

- [x] **T-SHV-03 · Servicio de aplicación y trazabilidad de auditoría (`SiteServiceHistoryService`) + suite `SiteServiceHistoryServiceTest.php`**
  - **Requisitos:** `RF-01`–`RF-04`, `RF-06.2`, `D3`, `D4`, `C4`, `C5`, `Q1`, `Q3`, `Q4`, `Q6`, `QA-1`, `QA-3`, `QA-4`, `Art. III.3`, `Art. V.4`.
  - **Ficheros:**
    - Crear: `src/Application/Service/SiteServiceHistoryService.php`.
    - Test: `tests/unit/SiteServiceHistoryServiceTest.php`.
  - **Interfaces:**
    - Consume: `SiteServiceHistoryRepositoryInterface`, `SiteServiceHistoryCalculator`, `SiteServiceSheetProjector`, `AuditLogger`.
    - Produce: `listHistory(Location, SiteServiceHistoryFilterDto)`, `getMonthlySlaSummary(Location, string $month)`, `getMonthlySlaReport(Location, string $month)`, `getServiceSheet(Location, string $identifier, ?int $sheetId = null)`.
  - **Alcance TDD:**
    - Primero en rojo: `getMonthlySlaSummary` sin escrituras en `audit_log`; `getMonthlySlaReport` registrando `VIEW_SITE_SLA_REPORT` vía `AuditLogger::logLocationEvent()` (`AuditEvent::ENTITY_LOCATION`, actor `SITE_MANAGER`); `getServiceSheet` validando `404 INCIDENT_NOT_FOUND`, `403 SITE_MISMATCH`, `422 SERVICE_SHEET_NOT_AVAILABLE_L1` (`L1_RESTOCKER`), `422 SERVICE_SHEET_NOT_AVAILABLE` (`CANCELLED` y activas sin hoja previa), `200 OK` en reabiertas con hoja previa (`Q1`), `404 SERVICE_SHEET_NOT_FOUND` si `sheet_id` no pertenece al expediente, proyección doble (`technician` + `signer_document` `Q6`) y registro atómico `VIEW_SERVICE_SHEET` (`AuditEvent::ENTITY_TICKET`, actor `SITE_MANAGER`).
  - **Verificación prevista:** `php tests/unit/SiteServiceHistoryServiceTest.php`
  - **Cierre (2026-12-13):** creados `src/Application/Service/SiteServiceHistoryService.php`, `src/Core/Domain/Exception/SiteServiceSheetException.php` (códigos y HTTP del contrato para `INCIDENT_NOT_FOUND`, `SITE_MISMATCH`, `SERVICE_SHEET_NOT_AVAILABLE_L1`, `SERVICE_SHEET_NOT_FOUND` y `SERVICE_SHEET_NOT_AVAILABLE`) y `tests/unit/SiteServiceHistoryServiceTest.php` con dobles en memoria. El listado ensambla filtros, catálogos cerrados, paginación real y filas proyectadas; el resumen mensual no escribe auditoría (`D4`); el informe firma `VIEW_SITE_SLA_REPORT` sobre `LOCATION` con actor `SITE_MANAGER`, metadatos del mes y canal `SITE_PORTAL`; el albarán aplica la precedencia `404 INCIDENT_NOT_FOUND → 403 SITE_MISMATCH → 422 SERVICE_SHEET_NOT_AVAILABLE_L1 → 404 SERVICE_SHEET_NOT_FOUND → 422 SERVICE_SHEET_NOT_AVAILABLE`, abre reaperturas con hoja previa (`Q1`), proyecta por lista blanca con doble enmascaramiento (`Q6`) y firma `VIEW_SERVICE_SHEET` sobre `TICKET`, sin ninguna firma en los rechazos. `VIEW_SITE_SLA_REPORT` se cataloga en `public/assets/js/utils/AuditActionLabels.js` (`group: 'location'`) para que el visor del coordinador no quede ciego. `SiteServiceHistoryServiceTest.php` **111/111 aserciones · `exit=0`**; regresiones directas `SiteServiceHistoryDomainTest` **187/187 · `exit=0`**, `PdoSiteServiceHistoryRepositoryTest` **80/80 · `exit=0`** (residuo 0) y `AuditActionCatalogTest` **27/27 · `exit=0`**; `php -l` limpio en los 3 PHP y `node --check` limpio en el catálogo JS; `git diff --check` sin hallazgos; **0 DDL**.

- [x] **T-SHV-04 · Capa HTTP REST, puerta `QA-1` en tarjetas activas y cliente API (`SiteServiceHistoryController`, `AppRouter.php`, `LocationPortalController.php`, `public/assets/js/api.js`) + suite `SiteServiceHistoryApiTest.php`**
  - **Requisitos:** `RF-01`–`RF-04`, `RF-06.1`, `RNF-03`, `C2`, `C3`, `C5`, `Q1`, `QA-1`, `Art. V.4`.
  - **Ficheros:**
    - Crear: `src/Presentation/Controller/SiteServiceHistoryController.php`.
    - Modificar: `src/Presentation/Routing/AppRouter.php`, `src/Presentation/Controller/LocationPortalController.php`, `public/assets/js/api.js`.
    - Test: `tests/integration/SiteServiceHistoryApiTest.php`.
  - **Interfaces:**
    - Produce: 4 rutas bajo `$siteAuth` (`/api/site/service-history/sla-summary` y `/api/site/service-history/sla-report` registradas antes que `/api/site/service-history`, más `/api/site/incidents/{id}/service-sheet`), `has_previous_service_sheet` en `LocationPortalController::getMachines()` y 4 métodos en `api.site`.
  - **Alcance TDD:**
    - Primero en rojo: `401 UNAUTHORIZED` sin sesión y con JWT de `COORDINATOR`, `TECHNICIAN` y `RESTOCKER`; `403 SITE_MISMATCH` inter-sede en `/service-sheet`; `200 OK` vacío ante `machine_id` ajeno (`C2`); `400 INVALID_FILTER_PARAMS` y `400 INVALID_SHEET_ID`; `404` y `422` completos; `200 OK` de los 4 endpoints con payload proyectado y eventos reales en `audit_log`; `has_previous_service_sheet` `true`/`false` en `/api/locations/{site_code}/machines` sin filtrar piezas ni datos internos; `500` genérico sin SQL; `php -l` y `node --check public/assets/js/api.js`.
  - **Verificación prevista:** `php tests/integration/SiteServiceHistoryApiTest.php`
  - **Cierre (2026-12-13):** creado `src/Presentation/Controller/SiteServiceHistoryController.php` (4 métodos con `authenticated_location`, `400 INVALID_FILTER_PARAMS` / `INVALID_SHEET_ID`, mapeo exacto de `SITE_MISMATCH`, `INCIDENT_NOT_FOUND`, `SERVICE_SHEET_NOT_FOUND`, `SERVICE_SHEET_NOT_AVAILABLE`/`_L1` y `500 INTERNAL_SERVER_ERROR` genérico sin SQL) y registradas las 4 rutas bajo `$siteAuth` en `AppRouter.php` (`/sla-summary` y `/sla-report` antes del listado y `/api/site/incidents/{id}/service-sheet`). `LocationPortalController::getMachines()` añade `has_previous_service_sheet` a la avería activa con una única lectura batch, sin tocar `sanitizeIncidentForSite()`, y `api.site` expone `getServiceHistory`, `getMonthlySlaSummary`, `getMonthlySlaReport` y `getServiceSheet`. `SiteServiceHistoryApiTest.php` **89/89 aserciones · `exit=0`** sobre PostgreSQL real (purga dirigida de `INC-SHV-%`, escenario propio, sin DDL). Regresiones directas: `SiteServiceHistoryServiceTest` **111/111**, `SiteServiceHistoryDomainTest` **187/187**, `PdoSiteServiceHistoryRepositoryTest` **80/80** (residuo 0), `AuditActionCatalogTest` **27/27** y `LocationSatisfactionApiTest` **37/37**, todas `exit=0`; `php -l` limpio en los 4 PHP, `node --check public/assets/js/api.js` limpio, `git diff --check` sin hallazgos; **0 DDL** (61 tablas).

- [x] **T-SHV-05 · Blindaje constitucional integral (`SiteServiceHistoryConstitutionalTest.php`) y certificación de rendimiento `0 DDL` (`SiteServiceHistoryPerformanceTest.php`)**
  - **Requisitos:** `Art. II`, `Art. III.1–III.3`, `Art. IV`, `Art. V.4`, `Art. VI`, `RNF-01`, `RNF-02`, `RNF-03`, `C6`, `Q2`, `Q3`, `Q6`, `QA-2`, `QA-3`.
  - **Ficheros:**
    - Test (crear): `tests/integration/SiteServiceHistoryConstitutionalTest.php`, `tests/integration/SiteServiceHistoryPerformanceTest.php`.
  - **Alcance TDD:**
    - `SiteServiceHistoryConstitutionalTest`: certifica Art. II (techo 240 min en perecederos/frío, `has_cold_chain_alert`, ordenación sanitaria `by_machine` `QA-3`), Art. III (`i.deleted_at IS NULL`, bajas lógicas consultables, inmutabilidad `incident_service_sheets` y eventos `VIEW_SERVICE_SHEET` / `VIEW_SITE_SLA_REPORT`, cero borrados), Art. IV (**61 tablas / 67 ENUM / 38 migraciones intactas**, 0 DDL, 0 dependencias externas), Art. V.4 (ausencia absoluta en respuestas HTTP de `cancellation_reason`, DNI completo, nombres reales de operarios, costes, códigos internos de pieza, `old_part_destination`, notas internas, `root_cause*`, `standard_solution*`, `custody*`, `zone*`, `van_stock*`, `offline_sync`, recaudación ni `reporter_phone`/`reporter_email`) y Art. VI (integridad de ficheros protegidos `PdoIncidentServiceSheetRepository.php`, `PdoMetricsRepository.php`, `Coordinator*`, `Technician*`, `Restocker*`, `QrReportView.js`).
    - `SiteServiceHistoryPerformanceTest`: mide latencia sobre PostgreSQL real con parque sintético representativo (`listHistory`, `getMonthlySlaSummary`, `getMonthlySlaReport`) certificando `p95 < 250 ms` bajo `0 DDL`.
  - **Verificación prevista:** `php tests/integration/SiteServiceHistoryConstitutionalTest.php` y `php tests/integration/SiteServiceHistoryPerformanceTest.php`
  - **Cierre (2026-12-13):** creadas `tests/integration/SiteServiceHistoryConstitutionalTest.php` (47 aserciones) y `tests/integration/SiteServiceHistoryPerformanceTest.php` (8 aserciones), ambas sobre esquema aislado con residuo 0 y **0 DDL**. La constitucional certifica Art. II (techo `240 min` sobre objetivo contractual `1440`, `has_cold_chain_alert` y orden `QA-3` con frío incumplido por delante de tres incumplimientos térmicos), Art. III (`deleted_at IS NULL`, baja lógica consultable con `machine_is_active = false`, `UPDATE`/`DELETE` rechazados en `incident_service_sheets` y `audit_log`, eventos `VIEW_SERVICE_SHEET`/`VIEW_SITE_SLA_REPORT`), Art. IV (**61 tablas / 67 ENUM / 38 migraciones**, 0 DDL, 0 dependencias, imports nativos), Art. V.4 (17 marcadores privados ausentes en las 4 respuestas, claves internas ausentes, `parts` solo `name`/`quantity`, DNI `*****678Z`, alias de operario sin id) y Art. VI (huellas SHA-256 de los 6 ficheros protegidos intactas). La de rendimiento mide 40 máquinas y 120 actuaciones con 120 hojas firmadas: `listHistory` p95 **11,1 ms**, `getMonthlySlaSummary` p95 **8,9 ms** y `getMonthlySlaReport` p95 **15,9 ms** (presupuesto `< 250 ms`). Ambas **`exit=0`**. Regresiones directas: `SiteServiceHistoryServiceTest` **111/111**, `SiteServiceHistoryDomainTest` **187/187**, `PdoSiteServiceHistoryRepositoryTest` **80/80**, `AuditActionCatalogTest` **27/27** y `SiteServiceHistoryApiTest` **89/89**, todas `exit=0`; `php -l` limpio en ambos PHP; `git diff --check` sin hallazgos; sin `node --check` porque la tarea no modifica JS.

- [x] **T-SHV-06 · Interfaz Vue 3 ESM, impresión A4, catálogo de auditoría y Service Worker (`LocationServiceHistoryTab.js`, `SiteMonthlySlaReportModal.js`, `ServiceSheetModal.js`, `MachineCard.js`, `LocationPortalView.js`, `service-sheet.css`, `AuditActionLabels.js`, `public/sw.js`) + suite `site_service_history_tab.test.mjs`**
  - **Requisitos:** `RF-03.2`, `RF-04.2`, `RF-05`, `RF-06.2`, `D5`, `Q5`, `Q6`, `QA-1`, `QA-3`, `QA-4`, `RNF-04`, `docs/design.md`.
  - **Ficheros:**
    - Crear: `public/assets/js/components/LocationServiceHistoryTab.js`, `public/assets/js/components/SiteMonthlySlaReportModal.js`.
    - Modificar: `public/assets/js/components/ServiceSheetModal.js`, `public/assets/js/components/MachineCard.js`, `public/assets/js/views/LocationPortalView.js`, `public/assets/css/service-sheet.css`, `public/assets/js/utils/AuditActionLabels.js`, `public/sw.js` (`vendguard-app-shell-v40`).
    - Test (crear): `tests/frontend/site_service_history_tab.test.mjs`.
  - **Interfaces:**
    - Consume: `api.site.getServiceHistory`, `api.site.getMonthlySlaSummary`, `api.site.getMonthlySlaReport`, `api.site.getServiceSheet`.
    - Produce: pestaña `data-testid="location-portal-tab-history"`, componente `LocationServiceHistoryTab`, modal `SiteMonthlySlaReportModal`, soporte `audience="site"` en `ServiceSheetModal`, botón `data-testid="btn-machine-previous-sheet"` en `MachineCard` y acción `VIEW_SITE_SLA_REPORT` en `AuditActionLabels.js` (`group: 'location'`).
  - **Alcance TDD:**
    - Primero en rojo: pestaña 4 en `LocationPortalView.js`, selector único `<select>` de mes `YYYY-MM`, 5 KPIs del mes, banner sanitario Art. II, conmutador *«Incluir todos los meses»* (`month=all`) manteniendo visible arriba el resumen del mes, filtros (`machine_id` con `(Baja)`, `status`, `sla_outcome`, `q`), *stale request guard* (`QA-4`), paginación, botón **«📄 Albarán A4»** en `can_open_service_sheet`, etiquetas L1 y `CANCELLED`, botón en `MachineCard` para `has_previous_service_sheet` (`QA-1`), `ServiceSheetModal` con `audience="site"` y cambio de visitas históricas, `SiteMonthlySlaReportModal` con aviso de perfiles mixtos / truncado a `200` y `window.print()`, coordinación `@media print` en `service-sheet.css`, cero hex literales en JS y pines `sw.js` `v40`; verificar en verde `AuditActionCatalogTest`, `OfflinePwaAssetsAndUiGuardTest`, `DesignTokenDebtRatchetTest`, `FrontendTemplateCompileTest` y guardas de layout móvil.
  - **Verificación prevista:** `node --test tests/frontend/site_service_history_tab.test.mjs tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs tests/unit/DesignTokenDebtRatchetTest.mjs tests/unit/FrontendTemplateCompileTest.mjs tests/unit/MobileShellLayoutGuardTest.mjs` y `php tests/unit/AuditActionCatalogTest.php`
  - **Cierre (2026-12-13):** creados `public/assets/js/components/LocationServiceHistoryTab.js` (selector único de mes `YYYY-MM`, 5 KPI, banner sanitario Art. II, conmutador `month=all` que conserva el resumen, filtros con «(Baja)», guarda de secuencia `QA-4`, paginación, etiquetas L1/CANCELLED y botón «📄 Albarán A4» solo con `can_open_service_sheet`) y `public/assets/js/components/SiteMonthlySlaReportModal.js` (resumen, desglose `QA-3` por máquina, intervenciones con tope 200, avisos de perfiles mixtos/truncado y `window.print()`). `ServiceSheetModal.js` resuelve `audience="site"` contra `api.site`; `MachineCard.js` emite `previous-sheet` y pinta «📄 Albarán anterior» solo con `has_previous_service_sheet` (`QA-1`); `LocationPortalView.js` monta la cuarta pestaña `location-portal-tab-history`, el modal de albarán de sede y el handler de hoja previa; `service-sheet.css` coordina la impresión A4 del informe y del albarán sin páginas en blanco; `public/sw.js` sube a `vendguard-app-shell-v40` y precachea ambos componentes. `AuditActionLabels.js` ya catalogaba `VIEW_SITE_SLA_REPORT` desde T-SHV-03 y no necesitó cambios. `site_service_history_tab.test.mjs` **32/32 · `exit=0`**; guardas `OfflinePwaAssetsAndUiGuardTest` **45/45**, `DesignTokenDebtRatchetTest` **3/3** (2184 literales, techo 2179), `FrontendTemplateCompileTest` **100 %** y `MobileShellLayoutGuardTest` verde; `AuditActionCatalogTest` **27/27**. Regresiones directas: API **89/89**, servicio **111/111**, dominio **187/187** y repositorio **80/80**, todas `exit=0`. `node --check` limpio en los 7 JS; `git diff --check` sin hallazgos; **0 DDL**.

- [ ] **T-SHV-07 · Prueba visual, responsiva y `@media print` en Chromium real (`360 × 800 px` y `1440 × 900 px`) (`SiteServiceHistoryLayoutBrowserTest.php`)**
  - **Requisitos:** `RF-04.2`, `RF-05.1`, `RF-05.2`, `RNF-04`, `RNF-05`, `Q5`, `Q6`, `QA-1`, `QA-4`, `docs/design.md`.
  - **Ficheros:**
    - Crear: `tests/integration/SiteServiceHistoryLayoutBrowserTest.php`, `tests/Support/SiteServiceHistoryLayoutBrowserRunner.mjs`, `tests/frontend/site_service_history_layout_harness.html`.
  - **Alcance TDD:**
    - Montar `LocationPortalView` real con estilos de producción (`styles.css` y `service-sheet.css`) en Chromium headless: verificar a `360 × 800 px` y `1440 × 900 px` cero desbordamiento horizontal (`scrollWidth <= clientWidth`), objetivos táctiles `>= 44 px`, cambio entre pestañas, botón *«📄 Albarán anterior»* en pestaña 1, pestaña 4 con 5 KPIs, alerta sanitaria, filtros + conmutador `month=all`, paginación, apertura de `ServiceSheetModal` (`audience="site"`, técnico y DNI enmascarados, selector de visitas históricas), apertura de `SiteMonthlySlaReportModal` (tablas `by_machine` e `interventions`, avisos de perfiles mixtos/truncado), verificación real de estilos en `emulateMedia({ media: 'print' })` para ambos modales A4 (sin páginas ocultas ni en blanco) y consola sin errores.
  - **Verificación prevista:** `php tests/integration/SiteServiceHistoryLayoutBrowserTest.php`

- [ ] **T-SHV-08 · Integración en corredores de pruebas, actualización de pines SW, batería global (`php tests/run_all.php`) y canal `new_engine`**
  - **Requisitos:** `RNF-05`, `Art. I`, `Art. IV`.
  - **Ficheros:**
    - Modificar (si procede): `tests/run_all.php`, `tests/run_new_engine.php` y cualquier prueba previa que fije explícitamente el nombre de caché `vendguard-app-shell-v39` tras subir a `v40`.
  - **Alcance TDD:**
    - Asegurar el registro/descubrimiento de las nuevas suites del Módulo 43, actualizar los pines del Service Worker si alguna suite heredada verifica la versión literal de caché y ejecutar al 100 % en verde tanto la batería global (`php tests/run_all.php`) como el canal `new_engine` (`php tests/run_new_engine.php`), con residuo `0` de esquemas temporales.
  - **Verificación prevista:** `php tests/run_all.php` y `php tests/run_new_engine.php`

- [ ] **T-SHV-09 · Matriz de trazabilidad (`traceability-matrix.md`), cierre documental en `docs/features_pendientes.md` y guardas finales**
  - **Requisitos:** `RF-01`–`RF-06`, `RNF-01`–`RNF-05`, `Art. I`, `Art. VI`.
  - **Ficheros:**
    - Crear: `specs/43-site-service-history-vault/traceability-matrix.md`.
    - Modificar: `docs/features_pendientes.md` (marcar Feature 32 como implementada en Módulo 43 con métricas reales verificadas) y `README.md` si `DocMetricsGuard` exige sincronización de cifras globales.
  - **Alcance:**
    - Mapear cada `RF`, `RNF`, `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-4` y artículo constitucional a su código y suite verificada; confirmar `DocMetricsGuard`, `ApiContractDriftGuardTest` y `PostgresSchemaTest` (61 tablas / 67 `ENUM` / 38 migraciones intactas) al 100 % en verde tras la última edición.
  - **Verificación prevista:** `php tests/run_all.php` y `php tests/run_new_engine.php`
