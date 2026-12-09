# Plan de Tareas de Implementación (`tasks.md`): Alerta y Retirada Sanitaria Transversal de Lotes (`41-haccp-batch-recall-quarantine`)

**Módulo:** `41-haccp-batch-recall-quarantine` (Feature 30 de [`docs/features_pendientes.md`](../../docs/features_pendientes.md))<br>
**Versión:** 1.2 (Alineado con `spec.md` v1.2 y `plan.md` v1.2; incorpora `D1`–`D6`, Enfoque Técnico 1, `Q1`–`Q6` y `QA-1`–`QA-9`)<br>
**Estado:** En ejecución · 1/15 tareas (`T-BRC-01` cerrada)<br>
**Metodología:** SDD (Specification-Driven Development) · Clean Architecture · TDD / Guardas de Esquema y Diseño<br>
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    P1["Fase 1: Esquema PostgreSQL\n(T-BRC-01 y 02)"] --> P2["Fase 2: Dominio y Motores Puros\n(T-BRC-03 y 04)"]
    P2 --> P3["Fase 3: Repositorios PDO\n(T-BRC-05)"]
    P3 --> P4["Fase 4: Servicios e Integraciones\n(T-BRC-06 a 09)"]
    P4 --> P5["Fase 5: API REST, RBAC y Concurrencia\n(T-BRC-10 y 11)"]
    P5 --> P6["Fase 6: Frontend Vue 3 y Chromium\n(T-BRC-12 a 14)"]
    P6 --> P7["Fase 7: Rendimiento, Batería Global y Cierre\n(T-BRC-15)"]
```

| Fase | Rango de Tareas | Descripción | Estimación |
| :--- | :--- | :--- | :--- |
| **Fase 1** | `T-BRC-01` .. `T-BRC-02` | Migración `038_haccp_batch_recall_quarantine.sql` (enums `#62`–`#67`, extensiones `audit_entity_type`/`notification_template`/`chk_spoilage_records_origin`, Tablas 59–61, triggers `prevent_hard_delete`, inmutabilidad por etapas y guardas SQL M33/M34), convergencia `supabase_init.sql` (61 tablas / 67 enums), contratos técnicos, fixtures, plantillas outbox y `PostgresBatchRecallSchemaTest.php` | ~75 min |
| **Fase 2** | `T-BRC-03` .. `T-BRC-04` | Enums `#62`–`#67`, entidades inmutables con proyecciones Art. V.4, excepciones tipadas, `BatchRecallImpactCalculator` (`DIRECT_LIVE_SLOT` vs. `MIXED_RECENT_LOAD`) y `BatchRecallValidator` (`SIN-LOTE`, motivos Art. V.1, `campaign_allocations[]`, foto Art. V.5, CSV) + suites unitarias | ~75 min |
| **Fase 3** | `T-BRC-05` | Interfaces y repositorios PDO (`PdoBatchRecallCampaignRepository`, `PdoBatchRecallTargetRepository`, `PdoBatchRecallGateway` con `FOR UPDATE` ordenado `id ASC`, doble radar SQL y `pg_advisory_xact_lock` + reintento `23505`) + `PdoBatchRecallRepositoryTest.php` | ~70 min |
| **Fase 4** | `T-BRC-06` .. `T-BRC-09` | `BatchRecallCampaignService`, `BatchRecallExecutionService` (unificada máquina `Q1`/`QA-1`/`Q3`/`Q6`, `VAN_STOCK` `QA-3`, `purge-order-item` `Q2`/`QA-5`) e integraciones M29 (`Q1`/`QA-4`/`QA-6`), M33/M34/M24 (`QA-3`), M37 (`Q4`/`Q6`), M04 (`Q4`/`QA-9`), M38 (`Q5`) y M40 (`QA-8`) + suites | ~130 min |
| **Fase 5** | `T-BRC-10` .. `T-BRC-11` | `CoordinatorBatchRecallController` (11 rutas), extensiones `RestockerRouteController` / `TechnicianController` / `SanitarySpoilageController` / `AppRouter` + `BatchRecallApiTest`, `BatchRecallConstitutionalTest` y `BatchRecallConcurrencyTest` | ~80 min |
| **Fase 6** | `T-BRC-12` .. `T-BRC-14` | `api.js`, `sw.js` (`v38`), `BatchRecallExecutionModal.js` (`QA-2`), `BatchRecallReportModal.js`, integración móvil `RestockerRouteView.js` / `TechnicianRouteView.js`, ajustes UI M29/M33 (`QA-3`), consola `CoordinatorBatchRecallSubTab.js` + suites `.mjs` + `BatchRecallLayoutBrowserTest.php` (`360 × 800 px`) | ~110 min |
| **Fase 7** | `T-BRC-15` | `BatchRecallPerformanceTest.php` (`RNF-01 < 250 ms`), batería global (`php tests/run_all.php`), canal `new_engine` (`php tests/run_new_engine.php`), `DocMetricsGuard`, `traceability-matrix.md`, `docs/features_pendientes.md` y `README.md` | ~40 min |

---

## Detalle de Tareas

### Fase 1 · Esquema PostgreSQL y Contratos de Datos

- [x] **T-BRC-01 · Crear migración `038_haccp_batch_recall_quarantine.sql`, converger `supabase_init.sql` y verificar compatibilidad de semillas (`supabase_seeds.sql` / `SeedRunner.php`)**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RNF-02`, `D1`–`D4`, `Q1`, `Q2`, `Q3`, `QA-4`, `QA-5`, `Art. II`, `Art. III.1`, `Art. III.3`, `Art. V.1`.
  - **Ficheros:** `database/supabase_migrations/038_haccp_batch_recall_quarantine.sql` (crear), `database/supabase_init.sql`, `database/supabase_seeds.sql`, `src/Infrastructure/Database/SeedRunner.php`.
  - **Notas técnicas:** Crear tipos `#62`–`#67`; ampliar `audit_entity_type`, `notification_template` y `chk_spoilage_records_origin` (`+'BATCH_RECALL'`); crear Tablas 59–61 con índices únicos parciales y de radar (`idx_machine_restock_visit_items_slot_batch`); evitar literales de enum añadidos con `ALTER TYPE` en la misma transacción (`55P04`); registrar `prevent_hard_delete()`, `enforce_batch_recall_campaign_immutability()`, `enforce_batch_recall_machine_target_immutability()` (permitiendo únicamente `estimated_loss_eur` y `updated_at` en `'RESOLVED'` cuando `discarded_units_count > 0` para `QA-4`), `enforce_batch_recall_van_target_immutability()`, y triggers SQL de bloqueo en M33/M34 (`enforce_no_recalled_batch_in_restock_visit()`, `enforce_no_recalled_batch_in_loading_order()` acotado por `QA-5`, `enforce_no_recalled_batch_increase_in_van()`). Mantener semillas base intactas sin dejar máquinas demo en cuarentena activa.
  - **Verificación:** `php tests/integration/SchemaConvergenceParityTest.php && php tests/integration/SeedRunnerSingleEngineTest.php`
  - **Cierre (2026-12-09):** `SchemaConvergenceParityTest` 42/42 aserciones `exit=0` + `SeedRunnerSingleEngineTest` 26/26 aserciones `exit=0` (68 en total). Regresión directa: `PostgresSchemaTest` 189/189 `exit=0` y `PostgresConstitutionalTest` 98/98 `exit=0`. Esquema de prueba sin residuos (solo `public` en el banco; las suites aíslan y retiran su esquema). `git diff --check` limpio.

- [x] **T-BRC-02 · Actualizar contratos de esquema (61 tablas, 67 tipos `ENUM`), `PostgresFixtureBuilder`, `TestDataCleaner`, `AuditEvent`, `NotificationTemplate`, `NotificationMessageRenderer`, `AuditActionLabels.js` y crear `PostgresBatchRecallSchemaTest.php`**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RF-02.2`, `RNF-02`, `D5`, `QA-4`, `QA-5`, `QA-7`, `Art. III.1`, `Art. III.3`, `Art. V.4`.
  - **Ficheros:** `specs/technical/database_schema.md`, `specs/technical/schema_correspondence_contract.md`, `tests/Support/PostgresFixtureBuilder.php`, `tests/Support/TestDataCleaner.php`, `src/Core/Domain/Model/AuditEvent.php`, `src/Core/Domain/ValueObject/NotificationTemplate.php`, `src/Infrastructure/Notification/Template/NotificationMessageRenderer.php`, `public/assets/js/utils/AuditActionLabels.js`, `tests/integration/PostgresBatchRecallSchemaTest.php` (crear).
  - **Notas técnicas:** Garantizar paridad 1:1 entre enumerados SQL, PHP (`AuditEvent`, `NotificationTemplate`), `NotificationMessageRenderer` (con plantilla `BATCH_RECALL_SITE_QUARANTINE_NOTICE` estrictamente sanitizada sin `batch_code`/costes/notas internas) y etiquetas JS; certificar triggers anti-borrado, inmutabilidad por etapas (excepción `QA-4`), bloqueo SQL M33/M34 (`QA-5`) y `CHECK` Art. V.1 en PostgreSQL aislado.
  - **Verificación:** `php tests/integration/PostgresSchemaTest.php && php tests/integration/PostgresConstitutionalTest.php && php tests/integration/PostgresBatchRecallSchemaTest.php`
  - **Cierre (2026-12-09):** Verificación exacta `PostgresSchemaTest` 189/189 + `PostgresConstitutionalTest` 98/98 + `PostgresBatchRecallSchemaTest` 42/42 aserciones `exit=0` (329 en total). Regresión directa: `PostgresUsageWearSchemaTest` 44/44, `RestockingBiConstitutionalTest` 38/38, `NotificationOutboxEnqueueIntegrationTest` 69/69, `PostgresRestockerSatSynergySchemaTest` 30/30, `PostgresRestockRoutePlannerSchemaTest` 45/45, `PdoRestockingBiAnalyticsRepositoryTest` 72/72, `SchemaConvergenceParityTest` 42/42 y `SeedRunnerSingleEngineTest` 26/26 aserciones `exit=0` (12 suites, 695 aserciones). Unidades: `NotificationMessageRendererTest` 138/138, `NotificationStatusStateMachineTest` 61/61, `OpportunisticStateTransitionsTest` 44/44, `AuditEntityTypesTest` 41/41 y `AuditActionCatalogTest` 27/27 `exit=0`. Esquema aislado retirado y banco sin residuos; `git diff --check` limpio.

---

### Fase 2 · Capa de Dominio y Motores Puros

- [x] **T-BRC-03 · Crear enums `#62`–`#67`, entidades inmutables (`BatchRecallCampaign`, `BatchRecallMachineTarget`, `BatchRecallVanTarget`), excepciones tipadas y extender `SanitarySpoilageRecord`**
  - **Requisitos:** `RF-01.1`, `RF-08.1`, `D1`–`D4`, `Q1`, `QA-4`, `Art. III.3`, `Art. V.4`.
  - **Ficheros:** `src/Core/Domain/Enum/BatchRecallCampaignStatus.php`, `BatchRecallTargetOrigin.php`, `BatchRecallMachineTargetStatus.php`, `BatchRecallVanTargetType.php`, `BatchRecallVanTargetStatus.php`, `BatchRecallDisposalMethod.php`, `src/Core/Domain/Model/BatchRecallCampaign.php`, `BatchRecallMachineTarget.php`, `BatchRecallVanTarget.php`, `src/Core/Domain/Exception/BatchRecallValidationException.php`, `BatchRecallConflictException.php`, `BatchRecallForbiddenException.php`, `src/Core/Domain/Model/SanitarySpoilageRecord.php`, `tests/unit/BatchRecallDomainModelsTest.php` (crear).
  - **Notas técnicas:** Implementar proyecciones cerradas por rol (omitiendo `unit_cost_snapshot_eur` y `estimated_loss_eur` para `RESTOCKER`, `TECHNICIAN` y A4 oficial); incorporar `QUARANTINE_ORIGIN_BATCH_RECALL` en `SanitarySpoilageRecord`.
  - **Verificación:** `php tests/unit/BatchRecallDomainModelsTest.php`
  - **Cierre (2026-12-09):** `BatchRecallDomainModelsTest` 64/64 aserciones `exit=0` (RED inicial observado por clases ausentes, luego GREEN). Regresión directa M29: `SanitarySpoilageValidatorTest` 68/68, `PostgresSanitarySpoilageSchemaTest` 29/29 y `SanitarySpoilageServiceIntegrationTest` 55/55 aserciones `exit=0` (152). `git diff --check` limpio.

- [x] **T-BRC-04 · Crear `BatchRecallImpactCalculator` y `BatchRecallValidator` (+ actualizar `SanitarySpoilageValidator`)**
  - **Requisitos:** `RF-02.1`, `RF-03.1`, `RF-03.2`, `RF-04.1`, `RF-04.2`, `RF-07.1`, `RF-07.2`, `D2`, `Q1`–`Q3`, `Q6`, `QA-1`, `Art. V.1`, `Art. V.4`, `Art. V.5`.
  - **Ficheros:** `src/Core/Service/BatchRecallImpactCalculator.php` (crear), `src/Core/Service/BatchRecallValidator.php` (crear), `src/Core/Service/SanitarySpoilageValidator.php`, `tests/unit/BatchRecallValidatorAndCalculatorTest.php` (crear).
  - **Notas técnicas:** Cubrir clasificación pura `DIRECT_LIVE_SLOT` vs. `MIXED_RECENT_LOAD`, rechazo de `'SIN-LOTE'`, `campaign_allocations[]` (`Q1=A`), motivos reales Art. V.1 (`alert_reason`, `cancel_reason`, `purge_reason`, `sanitary_notes`), techos térmicos por tipología, foto Art. V.5, cálculo de pérdidas con respaldo `2,50 €/ud.` en M29 si `unit_cost_snapshot_eur = 0.00`, y neutralización CSV de `= + - @ \t \r`.
  - **Verificación:** `php tests/unit/BatchRecallValidatorAndCalculatorTest.php`
  - **Cierre (2026-12-09):** `BatchRecallValidatorAndCalculatorTest` 60/60 aserciones `exit=0` (RED inicial por clases ausentes, luego GREEN; incluye las dos pruebas de borde del techo de 10.000 unidades). Regresión directa: `SanitarySpoilageValidatorTest` 68/68, `BatchRecallDomainModelsTest` 64/64, `PostgresSanitarySpoilageSchemaTest` 29/29 y `SanitarySpoilageServiceIntegrationTest` 55/55 aserciones `exit=0` (216). `git diff --check` limpio.

---

### Fase 3 · Capa de Infraestructura PDO

- [x] **T-BRC-05 · Implementar interfaces y repositorios PDO (`PdoBatchRecallCampaignRepository`, `PdoBatchRecallTargetRepository`, `PdoBatchRecallGateway`)**
  - **Requisitos:** `RF-01.2`, `RF-02`–`RF-08`, `RNF-01`, `D2`, `D3`, `Q1`–`Q6`, `QA-1`, `QA-4`, `QA-7`, `QA-9`.
  - **Ficheros:** `src/Core/Domain/Repository/BatchRecallCampaignRepositoryInterface.php`, `BatchRecallTargetRepositoryInterface.php`, `BatchRecallGatewayInterface.php`, `src/Infrastructure/Repository/PdoBatchRecallCampaignRepository.php`, `PdoBatchRecallTargetRepository.php`, `PdoBatchRecallGateway.php`, `tests/integration/PdoBatchRecallRepositoryTest.php` (crear).
  - **Notas técnicas:** Implementar consulta SQL del doble radar (`DIRECT_LIVE_SLOT` + `MIXED_RECENT_LOAD` posterior al último `qty_after = 0`, incluyendo máquinas activas en `SEASONAL_PAUSE` y `is_blocked_no_access`, `Q4=A`), bloqueos `FOR UPDATE` ordenados estrictamente por `id ASC` (`RNF-01`), reserva de `RET-AAAA-NNNN` con `pg_advisory_xact_lock` + reintento `23505`, detección de `L2_SAT` abierta (`Q6=A`) y origen de cuarentena previa (`QA-1`), vaciado atómico de carriles (`Q3=A`), puesta a `0` de `restocker_van_product_stocks`, depuración de `product_loading_order_items` (`Q2=A`) y consultas de KPIs/A4/CSV.
  - **Verificación:** `php tests/integration/PdoBatchRecallRepositoryTest.php`
  - **Cierre (2026-12-09):** `PdoBatchRecallRepositoryTest` 35/35 aserciones `exit=0` (GREEN directo; incluye colisión forzada del código dentro de la transacción; esquema aislado borrado con `CASCADE` y `residuo=null`). Regresión directa: `BatchRecallDomainModelsTest` 64/64, `BatchRecallValidatorAndCalculatorTest` 60/60 y `PostgresBatchRecallSchemaTest` 42/42 aserciones `exit=0` (166). `php -l` sin errores en los tres PDO y la suite; `git diff --check` limpio.

---

### Fase 4 · Capa de Aplicación e Integraciones Transversales

- [x] **T-BRC-06 · Implementar `BatchRecallCampaignService` (preview, activación atómica, outbox `CRITICAL_SANITARY`, cierre, falsa alarma, Informe A4 y CSV)**
  - **Requisitos:** `RF-02.1`, `RF-02.2`, `RF-07.1`, `RF-07.2`, `RF-08.1`, `D2`–`D6`, `Q4`, `Q6`, `QA-7`, `Art. II`, `Art. III.3`, `Art. V.1`, `Art. V.4`.
  - **Ficheros:** `src/Application/Service/BatchRecallCampaignService.php` (crear), `src/Application/Service/NotificationOutboxEnqueuerService.php`, `tests/unit/BatchRecallCampaignServiceTest.php` (crear).
  - **Notas técnicas:** Preview *dry-run* sin mutaciones; activación atómica (`409 BATCH_RECALL_ALREADY_ACTIVE`, admisión de `0` targets, cuarentena y encolado `CRITICAL_SANITARY` en `notification_outbox` respetando `quarantine_applied_by_recall = TRUE` para `BATCH_RECALL_SITE_QUARANTINE_NOTICE` y fallback Telegram → Email → Webhook+banner `QA-7`); cierre (`409 RECALL_HAS_PENDING_TARGETS`); cancelación falsa alarma (`409 RECALL_HAS_RESOLVED_TARGETS`, sin correos extra); Informe Consolidado A4 sin importes y CSV UTF-8 BOM.
  - **Verificación:** `php tests/unit/BatchRecallCampaignServiceTest.php`
  - **Cierre (2026-12-09):** `BatchRecallCampaignServiceTest` 31/31 aserciones `exit=0` (GREEN directo; preview sin mutaciones, activación con dos objetivos de máquina + furgoneta + M33, cuarentena, aviso `CRITICAL_SANITARY`, cero objetivos, cierre, falsa alarma, A4 sin importes y CSV BOM). Regresión directa: `PdoBatchRecallRepositoryTest` 35/35, `NotificationOutboxEnqueueIntegrationTest` 69/69, `NotificationMessageRendererTest` 138/138, `BatchRecallDomainModelsTest` 64/64, `BatchRecallValidatorAndCalculatorTest` 60/60 y `PostgresBatchRecallSchemaTest` 42/42 aserciones `exit=0` (408). `php -l` sin errores; `git diff --check` limpio; sin residuos de esquema.

- [x] **T-BRC-07 · Implementar `BatchRecallExecutionService` (retirada unificada en máquina, `VAN_STOCK` y `purge-order-item`)**
  - **Requisitos:** `RF-03.1`, `RF-03.2`, `RF-04.1`, `RF-04.2`, `D1`, `D4`, `Q1`–`Q3`, `Q6`, `QA-1`, `QA-5`, `Art. II`, `Art. III.3`, `Art. V.1`, `Art. V.4`, `Art. V.5`.
  - **Ficheros:** `src/Application/Service/BatchRecallExecutionService.php` (crear), `tests/unit/BatchRecallExecutionServiceTest.php` (crear).
  - **Notas técnicas:** Retirada unificada por `machineId` (`Q1=A`), guarda `409 PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN` (`QA-1`), `C1` solo frente a `L2_SAT` (`Q6=A`), puente M29 `ACTA-MERMA-AAAA-NNNN` + `SanitaryCertificate`, vaciado total de carriles (`Q3=A`); retirada `VAN_STOCK` poniendo a `0` `quantity_available`; y `purgeOrderItem` en `PENDING_PICKING`/`DISPATCHED` conservando `cold_chamber_exit_temp_celsius` o cancelando si no quedan líneas activas despachadas (`Q2=A`, `QA-5`).
  - **Verificación:** `php tests/unit/BatchRecallExecutionServiceTest.php`
  - **Cierre (2026-12-09):** `BatchRecallExecutionServiceTest` 26/26 aserciones `exit=0` (RED inicial por clase ausente; multi-campaña Q1=A con acta única, QA-1, C1/Q6, acta BATCH_RECALL + certificado, vaciado Q3=A, VAN_STOCK, purge M33 y opacidad Art. V.4). Regresión directa: `BatchRecallCampaignServiceTest` 31/31, `PdoBatchRecallRepositoryTest` 35/35, `NotificationOutboxEnqueueIntegrationTest` 69/69, `BatchRecallDomainModelsTest` 64/64, `BatchRecallValidatorAndCalculatorTest` 60/60 y `PostgresBatchRecallSchemaTest` 42/42 aserciones `exit=0` (301). `php -l` sin errores; `git diff --check` limpio; sin residuos de esquema.

- [x] **T-BRC-08 · Integrar M29 (`SanitarySpoilageService`), M33 (`ProductLoadingOrderService`) y M34 (`MachineRestockVisitService` + Offline M24)**
  - **Requisitos:** `RF-03.1`, `RF-03.2`, `RF-04.1`, `RF-04.2`, `RF-05.1`, `RF-05.2`, `Q1`, `Q2`, `QA-3`, `QA-4`, `QA-5`, `QA-6`, `Art. II`, `Art. III.3`, `Art. V.4`.
  - **Ficheros:** `src/Application/Service/SanitarySpoilageService.php`, `src/Infrastructure/Repository/PdoSanitarySpoilageRecordRepository.php`, `src/Application/Service/ProductLoadingOrderService.php`, `src/Infrastructure/Repository/PdoProductLoadingOrderRepository.php`, `src/Application/Service/MachineRestockVisitService.php`, `src/Infrastructure/Repository/PdoInSituRestockVisitGateway.php`, `tests/integration/BatchRecallM29M33M34IntegrationsTest.php` (crear).
  - **Notas técnicas:** Bloqueo `409 ACTIVE_BATCH_RECALL_PENDING` en M29 genérico (`Q1=A`), `adjustLossEstimate` sincronizado en mono-campaña y `409 MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE` en multi-campaña (`QA-4`), `getOfficialAct` acotado para `RESTOCKER` (`QA-6`), filtro `BATCH_RECALL` en listado M29; bloqueo `409 RECALLED_BATCH_FORBIDDEN` en M33/M34/M24, liquidación M33 sobre saldo vivo real `0` con `recalled_in_route_qty` (`QA-3`), y autocierre de target `LOADING_ORDER_ITEM` si se cancela la orden completa. Verificar regresiones M29/M33/M34.
  - **Verificación:** `php tests/integration/BatchRecallM29M33M34IntegrationsTest.php`
  - **Cierre (2026-12-09):** `BatchRecallM29M33M34IntegrationsTest` 9/9 aserciones `exit=0` (M29 bloqueo `ACTIVE_BATCH_RECALL_PENDING`, A4 `RESTOCKER` sin importes, multi-campaña `MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE`; M33 despacho `RECALLED_BATCH_FORBIDDEN`, liquidación `recalled_in_route_qty` con sugerencias a 0 y autocierre al cancelar; M34 online `RECALLED_BATCH_FORBIDDEN` y offline `OFFLINE_VISIT_CONFLICT`). Regresión directa: `SanitarySpoilageServiceIntegrationTest` 55/55, `ProductLoadingOrderServiceTest` 57/57, `MachineRestockVisitServiceTest` 50/50, `BatchRecallExecutionServiceTest` 26/26, `BatchRecallCampaignServiceTest` 31/31, `PdoBatchRecallRepositoryTest` 35/35, `ProductLoadingConstitutionalTest` 30/30 e `InSituRestockVisitConstitutionalTest` 42/42 aserciones `exit=0` (326). `php -l` sin errores; `git diff --check` limpio; sin residuos de esquema.

- [x] **T-BRC-09 · Integrar M37 (`RestockRoutePlannerService`), M04 (`AdminMachineService`), M38 BI (`PdoRestockingBiAnalyticsRepository`) y M40 (`UsageWearReadingIntegrator` / `MachineUsageReadingService`)**
  - **Requisitos:** `RF-06.1`, `RF-06.2`, `Q4`, `Q5`, `Q6`, `QA-8`, `QA-9`, `Art. I.3`, `Art. II`.
  - **Ficheros:** `src/Application/Service/RestockRoutePlannerService.php`, `src/Core/Service/RestockRouteOptimizer.php`, `src/Infrastructure/Repository/PdoRestockRoutePlannerGateway.php`, `src/Application/Service/AdminMachineService.php`, `src/Infrastructure/Repository/PdoRestockingBiAnalyticsRepository.php`, `src/Application/Service/MachineUsageReadingService.php`, `src/Application/Service/UsageWearReadingIntegrator.php`, `tests/integration/BatchRecallCrossModuleIntegrationsTest.php` (crear).
  - **Notas técnicas:** Prioridad máxima `BATCH_RECALL_ALERT` en Bloque 1 de M37 (sobre `SEASONAL_PAUSE` y con `L1_RESTOCKER` abierto; `blocked_stops` solo ante `is_blocked_no_access` o `L2_SAT` abierta) y exclusión de `TODAY_ROUTE`; M04 bloqueo traslado `409 ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER` (`Q4=A`) y reactivación cautelar en `'QUARANTINE'` (`QA-9`); M38 exclusión `quarantine_origin <> 'BATCH_RECALL'` (`Q5=A`); M40 exclusión de carriles vaciados por recall en `RESTOCK_ESTIMATED` (`QA-8`).
  - **Verificación:** `php tests/integration/BatchRecallCrossModuleIntegrationsTest.php`
  - **Cierre (2026-12-09):** `BatchRecallCrossModuleIntegrationsTest` 10/10 aserciones `exit=0` (M37 `BATCH_RECALL_ALERT` en Bloque 1 sobre cuarentena/pausa, aviso L1 abierto y por delante de una parada FEFO, exclusión de `TODAY_ROUTE`; M04 `409 ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER` y reactivación cautelar `QUARANTINE` con target QA-9; M38 merma térmica solo con actas no-recall; M40 carril A1 vaciado por recall sin ciclo y carril B1 no afectado con su ciclo de 5 unidades). Regresión directa: `RestockRouteOptimizerTest` 30/30, `RestockRoutePlannerServicesTest` 120/120, `RestockRoutePlannerIntegrationsTest` 23/23, `AdminMachineServiceTest` 45/45, `PdoRestockingBiAnalyticsRepositoryTest` 72/72, `UsageWearIntegrationsTest` 15/15, `UsageWearReadingAndRuleServiceTest` 121/121, `UsageWearOrderAndConsoleServiceTest` 76/76, `RestockRoutePlannerConstitutionalTest` 45/45 y `ProductLoadingOrderServiceTest` 57/57 aserciones `exit=0` (604). `php -l` sin errores; `git diff --check` limpio; sin residuos de esquema.

---

### Fase 5 · Capa HTTP REST, Blindaje Constitucional y Concurrencia

- [x] **T-BRC-10 · Crear `CoordinatorBatchRecallController` y extender `RestockerRouteController`, `TechnicianController`, `SanitarySpoilageController` y `AppRouter`**
  - **Requisitos:** `RF-02`–`RF-08`, `RNF-01`–`RNF-04`, `Q1`, `Q2`, `QA-1`, `QA-6`, `Art. V.4`.
  - **Ficheros:** `src/Presentation/Controller/CoordinatorBatchRecallController.php` (crear), `src/Presentation/Controller/RestockerRouteController.php`, `TechnicianController.php`, `SanitarySpoilageController.php`, `src/Presentation/Routing/AppRouter.php`, `tests/integration/BatchRecallApiTest.php` (crear).
  - **Notas técnicas:** Registrar rutas estáticas (`preview`, `export-csv`) antes de segmentos dinámicos `{id}`; habilitar acceso acotado `RESTOCKER` a A4 en `SanitarySpoilageController` (`QA-6`); certificar RBAC de los 15 endpoints propios + M29/M04, códigos `403`/`404`/`409`/`422`, Informe A4 sin importes y CSV UTF-8 BOM.
  - **Verificación:** `php tests/integration/BatchRecallApiTest.php`
  - **Cierre (2026-12-09):** `BatchRecallApiTest` 44/44 aserciones `exit=0`: RBAC de los 15 endpoints propios y M29 (18 casos `401`/`403`), rutas estáticas antes de `{id}`, `404 BATCH_RECALL_NOT_FOUND`, `409 BATCH_RECALL_ALREADY_ACTIVE`/`RECALL_HAS_PENDING_TARGETS`/`VAN_TARGET_NOT_APPLICABLE`/`RECALL_TERMINAL`, `422 INVALID_BATCH_CODE`/`INVALID_REQUEST`/`EXECUTOR_USER_REQUIRED`, `403 MACHINE_OUTSIDE_TECHNICIAN_SCOPE`, retirada real por Reponedor y Técnico, furgoneta y línea M33, Informe A4 sin importes, Acta A4 QA-6 para Reponedor, CSV UTF-8 BOM y pendientes sin costes. Regresión directa: `BatchRecallCampaignServiceTest` 31/31, `RestockerRbacConstitutionalTest` 27/27, `SanitarySpoilageApiIntegrationTest` 69/69, `TechnicianRouteEndpointTest` 57/57, `RouterTest` 18/18 y `BatchRecallM29M33M34IntegrationsTest` 9/9 aserciones `exit=0` (211). `php -l` sin errores en los 7 ficheros; `git diff --check` limpio; sin esquemas de prueba residuales (`t_brc41_api` destruido con CASCADE).

- [x] **T-BRC-11 · Crear y certificar `BatchRecallConstitutionalTest.php` y `BatchRecallConcurrencyTest.php`**
  - **Requisitos:** `RF-01`–`RF-08`, `RNF-01`, `RNF-02`, `Q1`–`Q6`, `QA-1`–`QA-9`, `Art. I.3`, `Art. II`, `Art. III.1`, `Art. III.3`, `Art. V.1`, `Art. V.4`, `Art. V.5`.
  - **Ficheros:** `tests/integration/BatchRecallConstitutionalTest.php` (crear), `tests/integration/BatchRecallConcurrencyTest.php` (crear), `tests/Support/BatchRecallConcurrencyActor.php` (crear).
  - **Notas técnicas:** Certificar opacidad absoluta Sede/QR/A4 y emails sanitizados (`Art. V.4`), ocultación de costes a `RESTOCKER`/`TECHNICIAN`, `409 ACTIVE_BATCH_RECALL_PENDING`, `409 PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN`, `409 MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE`, `409 ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER`, `409 RECALLED_BATCH_FORBIDDEN` en M33/M34/M24, `409 RECALL_HAS_RESOLVED_TARGETS`, exclusiones M38/M40, reactivación M04 (`QA-9`) y carreras multi-proceso simultáneas (activación duplicada, `RET-AAAA-NNNN`, retirada concurrente y visitas M34 concurrentes sin deadlocks).
  - **Verificación:** `php tests/integration/BatchRecallConstitutionalTest.php && php tests/integration/BatchRecallConcurrencyTest.php`
  - **Cierre (2026-12-09):** `BatchRecallConstitutionalTest` 29/29 aserciones `exit=0` + `BatchRecallConcurrencyTest` 19/19 aserciones `exit=0` (48 en total): opacidad Sede/QR/A4/Acta QA-6, costes ocultos a Reponedor y Técnico, los `409` `ACTIVE_BATCH_RECALL_PENDING`/`ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER`/`RECALLED_BATCH_FORBIDDEN` (M33 y M34)/`OFFLINE_VISIT_CONFLICT`/`PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN`/`RECALL_HAS_RESOLVED_TARGETS`/`RECALL_HAS_PENDING_TARGETS`/`MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE`, QA-9 y exclusiones M38/M40, más las cuatro carreras multiproceso (activación duplicada, numeración `RET-AAAA-NNNN`, retirada concurrente y visitas M34) sin deadlocks. Regresión directa: `BatchRecallApiTest` 44/44, `BatchRecallM29M33M34IntegrationsTest` 9/9, `BatchRecallCrossModuleIntegrationsTest` 10/10, `PostgresBatchRecallSchemaTest` 42/42, `BatchRecallCampaignServiceTest` 31/31, `BatchRecallExecutionServiceTest` 26/26 y `PdoBatchRecallRepositoryTest` 35/35 aserciones `exit=0` (197). `php -l` limpio en los 3 ficheros; `git diff --check` limpio; sin esquemas de prueba huérfanos.

---

### Fase 6 · Frontend Vue 3 ESM y Verificación Chromium (`360 × 800 px` y `1440 × 900 px`)

- [x] **T-BRC-12 · Actualizar `api.js` y `public/sw.js` (`vendguard-app-shell-v38`), y crear `BatchRecallExecutionModal.js` y `BatchRecallReportModal.js`**
  - **Requisitos:** `RF-03.2`, `RF-04.1`, `RF-05.2`, `RF-07.2`, `RNF-03`, `Q1`, `QA-2`, `Art. IV`, `Art. V.4`, `Art. V.5`.
  - **Ficheros:** `public/assets/js/api.js`, `public/sw.js`, `public/assets/js/components/BatchRecallExecutionModal.js` (crear), `public/assets/js/components/BatchRecallReportModal.js` (crear), `tests/frontend/batch_recall_modals.test.mjs` (crear).
  - **Notas técnicas:** Añadir métodos `api.*` para las 15 rutas; `BatchRecallExecutionModal.js` soporta retirada unificada multi-campaña (`campaign_allocations[]`, `Q1=A`) y retirada `VAN_STOCK`, muestra aviso expreso Art. V.4 junto a `sanitary_notes` (`QA-2`), bloquea envío sin conexión (`C3`) y valida foto $\le 5\text{ MB}$; `BatchRecallReportModal.js` presenta el Informe Consolidado A4 imprimible (`window.print()`) sin importes económicos; bump de Service Worker a `vendguard-app-shell-v38`.
  - **Verificación:** `node tests/frontend/batch_recall_modals.test.mjs && node tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`
  - **Cierre (2026-12-09):** `batch_recall_modals.test.mjs` 19/19 aserciones `exit=0` y `OfflinePwaAssetsAndUiGuardTest` 45/45 aserciones `exit=0` (64 en total): 11 métodos `api.coordinator`, 3 `api.restocker`, 1 `api.technician`; retirada unificada `Q1=A` con `campaign_allocations[]` y `executor_user_id`, `VAN_STOCK`, aviso QA-2 junto a `sanitary_notes`, bloqueo `C3` sin conexión, foto ≤5 MB (Art. V.5), Informe A4 con `window.print()` sin importes y `vendguard-app-shell-v38` con ambos modales precacheados. Regresión directa de los pines de versión y suites afectadas 503/503 aserciones `exit=0` (`CoordinatorProductLoadingTab` 80, `RestockerRouteView` 276, `RestockingBiTab` 55, `EvaDtsOfflineQueue` 26, `N8nChatScope` 38, `UsageWearOfflineQueue` 28); `node --check public/sw.js` limpio; `git diff --check` limpio.

- [x] **T-BRC-13 · Integrar flujo móvil en `RestockerRouteView.js` y `TechnicianRouteView.js`, y actualizar `CoordinatorProductLoadingTab.js` y `CoordinatorSanitarySpoilageTab.js`**
  - **Requisitos:** `RF-03`, `RF-04.1`, `RF-06.1`, `RF-08.1`, `RNF-03`, `Q1`, `QA-1`, `QA-3`, `QA-6`, `Art. V.4`.
  - **Ficheros:** `public/assets/js/components/RestockerRouteView.js`, `public/assets/js/views/TechnicianRouteView.js`, `public/assets/js/components/CoordinatorProductLoadingTab.js`, `public/assets/js/components/CoordinatorSanitarySpoilageTab.js`, `tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs` (crear).
  - **Notas técnicas:** En `RestockerRouteView.js`: banner superior de `VAN_STOCK` pendientes, acción «🚨 Ejecutar Retirada de Lote» en Bloque 1 (`BATCH_RECALL_ALERT`), aviso claro ante cuarentena previa ajena (`QA-1`) y botón para abrir/imprimir Acta A4 M29 (`BATCH_RECALL`, `QA-6`). En `TechnicianRouteView.js`: acción de respaldo en línea para máquinas afectadas. En `CoordinatorProductLoadingTab.js`: badge informativo `recalled_in_route_qty` al liquidar (`QA-3`). En `CoordinatorSanitarySpoilageTab.js`: filtro y etiqueta de origen `BATCH_RECALL`.
  - **Verificación:** `node tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs && node tests/frontend/restocker_route_view.test.mjs`
  - **Cierre (2026-12-09):** `restocker_and_technician_batch_recall_ui.test.mjs` 22/22 aserciones `exit=0` + `restocker_route_view.test.mjs` 276/276 aserciones `exit=0` (298 en total): banner `VAN_STOCK` con retirada en un toque, acción «🚨 Ejecutar Retirada de Lote» en el Bloque 1 por `BATCH_RECALL_ALERT`, aviso QA-1 de cuarentena previa ajena con bloqueo al Reponedor, Acta A4 QA-6 desde el resultado, respaldo SAT de campaña única (`discarded_units_count` sin `campaign_allocations`), badge QA-3 `recalled_in_route_qty` en la liquidación M33 y origen `BATCH_RECALL` en el libro M29. Regresión directa 243/243 aserciones `exit=0` (`batch_recall_modals` 19, `OfflinePwaAssetsAndUiGuard` 45, `CoordinatorProductLoadingTab` 80, `TechnicianRouteView` 25, `SanitarySpoilageFrontend` 74); `git diff --check` limpio.

- [ ] **T-BRC-14 · Crear `CoordinatorBatchRecallSubTab.js`, montarla en `CoordinatorDashboardView.js` y certificar `BatchRecallLayoutBrowserTest.php` en Chromium a `360 × 800 px` y `1440 × 900 px`**
  - **Requisitos:** `RF-02`, `RF-04.2`, `RF-07.1`, `RF-07.2`, `RNF-03`, `Q2`, `Art. IV`, `Art. V.1`, `Art. V.4`.
  - **Ficheros:** `public/assets/js/components/CoordinatorBatchRecallSubTab.js` (crear), `public/assets/js/views/CoordinatorDashboardView.js`, `public/sw.js`, `tests/frontend/coordinator_batch_recall_tab.test.mjs` (crear), `tests/Support/BatchRecallLayoutBrowserRunner.mjs` (crear), `tests/integration/BatchRecallLayoutBrowserTest.php` (crear).
  - **Notas técnicas:** Consola «🚨 Retiradas Sanitarias de Lotes» con 4 KPIs inmunes al filtro, asistente preview + activación, tabla filtrable, detalle con objetivos en máquinas y furgonetas/órdenes, botón «Depurar línea retirada» (`Q2=A`), cierre, cancelación por falsa alarma, Informe Consolidado A4 y descarga CSV UTF-8 BOM. Precachear `CoordinatorBatchRecallSubTab.js`, `BatchRecallExecutionModal.js` y `BatchRecallReportModal.js` en `sw.js` y certificar `documentScrollWidth <= innerWidth` (`offenders=0`) en `360 × 800` y `1440 × 900`.
  - **Verificación:** `node tests/frontend/coordinator_batch_recall_tab.test.mjs && php tests/integration/BatchRecallLayoutBrowserTest.php`

---

### Fase 7 · Rendimiento, Batería Global, Sincronización Documental y Cierre

- [ ] **T-BRC-15 · Certificar `BatchRecallPerformanceTest` (`RNF-01 < 250 ms`), ejecutar batería global y canal `new_engine`, sincronizar `DocMetricsGuard`, redactar `traceability-matrix.md` y actualizar `docs/features_pendientes.md` y `README.md`**
  - **Requisitos:** `RNF-01`, `DoD 1`–`DoD 4`.
  - **Ficheros:** `tests/integration/BatchRecallPerformanceTest.php` (crear), `specs/41-haccp-batch-recall-quarantine/traceability-matrix.md` (crear), `docs/features_pendientes.md`, `README.md`.
  - **Notas técnicas:** Medir p95 `< 250 ms` en radar `preview` y rutas bajo parque poblado (`machine_restock_visit_items` + `machine_planogram_slots`); ejecutar `php tests/run_all.php` y `php tests/run_new_engine.php` al 100 % en verde; actualizar cifras canónicas de `DocMetricsGuard`, inventario de tablas/enums (`61` tablas / `67` enums), marcar Feature 30 como implementada (Módulo 41) en `docs/features_pendientes.md` y completar `traceability-matrix.md`.
  - **Verificación:** `php tests/integration/BatchRecallPerformanceTest.php && php tests/run_all.php && php tests/run_new_engine.php`
