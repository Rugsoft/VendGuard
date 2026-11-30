# Plan de Tareas de Implementación (`tasks.md`): Mantenimiento Preventivo por Desgaste Real y Ciclos Manuales de Venta (`40-usage-based-preventive-maintenance`)

**Módulo:** `40-usage-based-preventive-maintenance` (Feature 29 de [`docs/features_pendientes.md`](../../docs/features_pendientes.md))  
**Versión:** 1.1 (Alineado con `spec.md` v1.1 y `plan.md` v1.1; incorpora `D1`–`D6`, `Q1`–`Q6` y `QA-1`–`QA-5`)  
**Estado:** Pendiente de confirmación del Product Owner para iniciar ejecución en `T-UWM-01`  
**Metodología:** SDD (Specification-Driven Development) · Clean Architecture · TDD / Guardas de Esquema y Diseño  
**Ley Suprema:** [`constitution.md`](../../constitution.md), [`AGENTS.md`](../../AGENTS.md) y [`docs/design.md`](../../docs/design.md)

---

## Resumen de Fases y Grafo de Dependencias

```mermaid
flowchart LR
    P1["Fase 1: Esquema PostgreSQL\n(T-UWM-01 y 02)"] --> P2["Fase 2: Dominio y Motores Puros\n(T-UWM-03 a 05)"]
    P2 --> P3["Fase 3: Repositorios PDO\n(T-UWM-06)"]
    P3 --> P4["Fase 4: Servicios e Integraciones\n(T-UWM-07 a 09)"]
    P4 --> P5["Fase 5: API REST, RBAC y Concurrencia\n(T-UWM-10 y 11)"]
    P5 --> P6["Fase 6: Frontend Vue 3 + Offline M24\n(T-UWM-12 a 14)"]
    P6 --> P7["Fase 7: Batería Global y Cierre\n(T-UWM-15)"]
```

| Fase | Rango de Tareas | Descripción | Estimación |
| :--- | :--- | :--- | :--- |
| **Fase 1** | `T-UWM-01` .. `T-UWM-02` | Migración `036_usage_based_preventive_maintenance.sql` (extensiones de enums, **6 tipos `#56`–`#61`**, Tablas 55–58 con `VOIDED`, índice `USAGE_WEAR` incl. `'EXPIRED'`, triggers `prevent_hard_delete`, inmutabilidad por etapas, guarda `MANUAL_RESTOCKER` y `QUARANTINE`), convergencia `supabase_init.sql` (58 tablas / 61 enums), semillas, contratos técnicos, fixtures y `PostgresUsageWearSchemaTest.php` | ~70 min |
| **Fase 2** | `T-UWM-03` .. `T-UWM-05` | Enums `#56`–`#61`, entidades inmutables con `withVoid()` y proyecciones Art. V.4, excepciones tipadas, `UsageCycleDeltaCalculator` (`UNAVAILABLE` `QA-3`), `WearStageEvaluator` y `UsageWearValidator` (deriva +5 min, motivos Art. V.1, guarda `RESTOCKER`) + suites unitarias | ~80 min |
| **Fase 3** | `T-UWM-06` | Interfaces y repositorios PDO (`PdoUsageWearRuleRepository`, `PdoMachineUsageReadingRepository`, `PdoMachineComponentWearRepository`, `PdoUsageWearGateway`) + aislamiento sanitario/KPIs/Sede en `PdoPreventiveOrderRepository` (`QA-1`, `QA-5`) + suite PDO | ~65 min |
| **Fase 4** | `T-UWM-07` .. `T-UWM-09` | `WearComponentRuleService` (reevaluación `QA-4`), `MachineUsageReadingService` (`VOIDED` `QA-2`, reintento `23505` `QA-5`), `UsageWearEvaluationService`, `UsageWearOrderService` (`claim`/`RESOLVED_EXTERNALLY`/cancelación/Outbox `STANDARD`), `UsageWearConsoleService` e integraciones M39/M34/M05 + suites | ~100 min |
| **Fase 5** | `T-UWM-10` .. `T-UWM-11` | `CoordinatorUsageWearController` (12 rutas), extensión `TechnicianPreventiveController` / `TechnicianController` / `RestockerRouteController` / `AppRouter` + `UsageWearApiTest`, `UsageWearConstitutionalTest` y `UsageWearConcurrencyTest` | ~75 min |
| **Fase 6** | `T-UWM-12` .. `T-UWM-14` | `UsageWearOfflineQueue.js` + `sw.js` (`v35`), integración móvil en `TechnicianPreventiveRouteTab.js` (`claim` + dictamen + badge M18) / `TechnicianRouteView.js` / `RestockerRouteView.js`, consola `CoordinatorUsageWearSubTab.js` (`VOIDED`, reseteo, emisión/cancelación) + tests `.mjs` + `UsageWearLayoutBrowserTest.php` (`360 × 800 px`) | ~100 min |
| **Fase 7** | `T-UWM-15` | Batería global (`php tests/run_all.php`), canal `new_engine` (`php tests/run_new_engine.php`), `DocMetricsGuard`, `traceability-matrix.md`, `docs/features_pendientes.md` y `README.md` | ~35 min |

---

## Detalle de Tareas

### Fase 1 · Esquema PostgreSQL y Contratos de Datos

- [x] **T-UWM-01 · Crear migración `036_usage_based_preventive_maintenance.sql`, converger `supabase_init.sql` y añadir semillas idempotentes en `supabase_seeds.sql` y `SeedRunner.php`**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RF-02.2`, `RNF-02`, `D1`–`D5`, `Q1`–`Q4`, `QA-1`–`QA-5`, `Art. II`, `Art. III.1`, `Art. III.3`, `Art. V.1`.
  - **Ficheros:** `database/supabase_migrations/036_usage_based_preventive_maintenance.sql` (crear), `database/supabase_init.sql`, `database/supabase_seeds.sql`, `src/Infrastructure/Database/SeedRunner.php`.
  - **Notas técnicas:** Ampliar `preventive_order_type` (`+'USAGE_WEAR'`), `audit_entity_type` (`+'WEAR_COMPONENT_RULE'`, `+'MACHINE_USAGE_READING'`, `+'MACHINE_COMPONENT_WEAR'`) y `notification_template` (`+'USAGE_WEAR_PREVENTIVE_TRIGGERED'`). Crear tipos `#56`–`#61` y Tablas 55–58 con `prevent_hard_delete()`, `enforce_usage_reading_immutability()`, `enforce_usage_reading_sanitary_guard()`, inmutabilidad post-dictamen en `preventive_order_wear_items`, índice `uq_preventive_orders_active_usage_wear` (incl. `'EXPIRED'`) y trigger `enforce_usage_wear_sanitary_guard()` (`SQLSTATE '45000'`). Sembrar reglas reales para *Necta Korinto*, *Saeco Cristallo*, *Fas Fast 900* y *Jofemar Vision* de forma idempotente.
  - **Verificación:** `php tests/integration/SchemaConvergenceParityTest.php && php tests/integration/SeedRunnerSingleEngineTest.php`
  - **Cierre (2026-11-30):** `SchemaConvergenceParityTest` 42/42 aserciones · `exit=0`; `SeedRunnerSingleEngineTest` 26/26 aserciones · `exit=0`. Esquema convergido a 58 tablas y 61 tipos `ENUM`; semillas idempotentes de 12 reglas (Necta Korinto, Saeco Cristallo, Fas Fast 900, Jofemar Vision) y 3 estados base. Sonda SQL adicional: `ALTER TYPE` + índice en la misma transacción, inmutabilidad/anulación de lectura, guarda de padre `USAGE_WEAR`, inmutabilidad del dictamen y guardas sanitarias → `PROBE_ALL_OK`.

- [x] **T-UWM-02 · Actualizar contratos de esquema (58 tablas, 61 tipos `ENUM`), `PostgresFixtureBuilder`, `TestDataCleaner`, `AuditEvent`, `NotificationTemplate`, `AuditActionLabels.js` y crear `PostgresUsageWearSchemaTest.php`**
  - **Requisitos:** `RF-01.1`, `RF-01.2`, `RNF-02`, `QA-1`–`QA-5`, `Art. II.2`, `Art. III.1`, `Art. III.3`, `Art. V.1`.
  - **Ficheros:** `specs/technical/database_schema.md`, `specs/technical/schema_correspondence_contract.md`, `tests/Support/PostgresFixtureBuilder.php`, `tests/Support/TestDataCleaner.php`, `src/Core/Domain/Model/AuditEvent.php`, `src/Core/Domain/ValueObject/NotificationTemplate.php`, `public/assets/js/utils/AuditActionLabels.js`, `tests/integration/PostgresUsageWearSchemaTest.php` (crear).
  - **Notas técnicas:** Garantizar paridad exacta entre enumerados SQL, `AuditEvent`, `NotificationTemplate` (25 plantillas) y etiquetas JS; certificar triggers `prevent_hard_delete()`, `enforce_usage_reading_immutability()`, `enforce_usage_reading_sanitary_guard()`, `enforce_usage_wear_sanitary_guard()`, unicidad parcial `USAGE_WEAR` (incl. `'EXPIRED'`) y `CHECK` Art. V.1.
  - **Verificación:** `php tests/integration/PostgresSchemaTest.php && php tests/integration/PostgresConstitutionalTest.php && php tests/integration/PostgresUsageWearSchemaTest.php`
  - **Cierre (2026-11-30):** `PostgresSchemaTest` **180/180** aserciones · `exit=0`; `PostgresConstitutionalTest` **95/95** · `exit=0`; `PostgresUsageWearSchemaTest` **44/44** · `exit=0`. Contratos técnicos convergidos a **58 tablas / 61 tipos `ENUM`**; paridad exacta SQL ↔ PHP ↔ visor de **25 plantillas** y **31 entidades**; guardas `prevent_hard_delete`, inmutabilidad y anulación de lectura, cerrojos sanitarios, padre e inmutabilidad de ítems, unicidad parcial `USAGE_WEAR` con `'EXPIRED'` y `CHECK` Art. V.1 certificadas sobre el motor aislado, sin residuo de esquema. La guarda adicional `AuditActionCatalogTest` supera sus 25 aserciones de catálogo y solo deja la sonda 4.x por el MariaDB local (54331) apagado, ajeno a este cambio.

---

### Fase 2 · Capa de Dominio y Motores Puros

- [x] **T-UWM-03 · Crear enums `#56`–`#61`, entidades inmutables (`MachineWearComponentRule`, `MachineUsageReading`, `MachineComponentWearState`, `PreventiveOrderWearItem`) y excepciones tipadas**
  - **Requisitos:** `RF-01.1`, `RF-08.1`, `D1`–`D6`, `QA-2`–`QA-4`, `Art. III.3`, `Art. V.4`.
  - **Ficheros:** `src/Core/Domain/Enum/UsageReadingSource.php`, `UsageReadingDeltaSource.php`, `WearAlertStage.php`, `UsageWearItemOutcome.php`, `WearResetSource.php`, `UsageReadingStatus.php`, `src/Core/Domain/Model/MachineWearComponentRule.php`, `MachineUsageReading.php`, `MachineComponentWearState.php`, `PreventiveOrderWearItem.php`, `src/Core/Domain/Exception/UsageWearValidationException.php`, `UsageWearConflictException.php`, `UsageWearForbiddenException.php`, `tests/unit/UsageWearDomainModelsTest.php` (crear).
  - **Notas técnicas:** Implementar `withVoid()` en `MachineUsageReading` y proyecciones cerradas por rol (omitiendo costes a `TECHNICIAN` y `RESTOCKER`, y garantizando mínimo privilegio en `toArray()`/`jsonSerialize()`).
  - **Verificación:** `php tests/unit/UsageWearDomainModelsTest.php`
  - **Cierre (2026-11-30):** `UsageWearDomainModelsTest` **123/123** aserciones · `exit=0`; lint sintáctico de los 14 archivos · `OK`. Regresiones directas: `DexAuditDomainModelsTest` 59/59, `CashCollectionDomainModelsTest` 123/123, `InSituRestockVisitDomainModelsTest` 75/75, `ProductLoadingDomainModelsTest` 97/97 y `RestockerSatSynergyDomainModelsTest` 36/36, todas `exit=0`. Seis enums `#56`–`#61` alineados 1:1 con el motor; cuatro entidades inmutables con normalización M28, `withVoid()` exclusivo de `MANUAL_*`, coherencia de deltas (`UNAVAILABLE`, `RESET_FALLBACK`, `ESTIMATED_UNITS`, `OUT_OF_ORDER_IGNORED`), motivos Art. V.1 y proyecciones cerradas por rol con mínimo privilegio en `toArray()`/`jsonSerialize()`; excepciones tipadas `422`/`409`/`403` con códigos funcionales y contexto.

- [x] **T-UWM-04 · Crear `UsageCycleDeltaCalculator` y `WearStageEvaluator` con pruebas exhaustivas de jerarquía, anti-doble-conteo y anti-bucle**
  - **Requisitos:** `RF-03.1`–`RF-03.3`, `RF-04.1`, `Q1`–`Q3`, `QA-2`, `QA-3`, `Art. I.3`.
  - **Ficheros:** `src/Core/Service/UsageCycleDeltaCalculator.php`, `src/Core/Service/WearStageEvaluator.php`, `tests/unit/UsageCycleAndStageEvaluatorTest.php` (crear).
  - **Notas técnicas:** Cubrir `DEX_AUDIT` $\rightarrow$ `MANUAL_*` $\rightarrow$ `RESTOCK_ESTIMATED` solo `UNIT` (ignorando `GRAMS`/`SLEEVE` y primera visita = 0), absorción de `provisional_estimated_cycles` al consolidar lectura exacta, `RESET_FALLBACK` vs `'UNAVAILABLE'` (`.dex` sin `VA104`), `out_of_order`, exclusión de lecturas `VOIDED`, `WARNING_90`, `CRITICAL_100`, `CALENDAR_DUE`, `DEFERRED_WAIT_100`, `DEFERRED_MANUAL_ONLY` y `NO_CYCLE_SOURCE`.
  - **Verificación:** `php tests/unit/UsageCycleAndStageEvaluatorTest.php`
  - **Cierre (2026-11-30):** `UsageCycleAndStageEvaluatorTest` **57/57** aserciones · `exit=0`; lint de los 3 archivos · `OK`. Regresiones: `UsageWearDomainModelsTest` 123/123, `DexAuditDomainModelsTest` 59/59, `CashCollectionDomainModelsTest` 123/123, `InSituRestockVisitDomainModelsTest` 75/75, `ProductLoadingDomainModelsTest` 97/97 y `RestockerSatSynergyDomainModelsTest` 36/36, todas `exit=0`. La calculadora cubre jerarquía exacta (`.dex`/manual), exclusión de `VOIDED`/estimadas/`out_of_order`, `RESET_FALLBACK` frente a `UNAVAILABLE`, respaldo M34 solo `UNIT`, primera visita = 0 y absorción del tramo provisional sin doble conteo. El evaluador cubre «lo primero que venza», `WARNING_90`/`CRITICAL_100`/`CALENDAR_DUE`, `NO_CYCLE_SOURCE` y el escalonamiento `DEFERRED_WAIT_100`/`DEFERRED_MANUAL_ONLY`. Se corrigió `deferred_at_stage` en `MachineComponentWearState` para conservar la etapa de alerta en la que se difirió (`WARNING_90`, `CRITICAL_100` o `CALENDAR_DUE`), conforme a `RF-04.1`, con la aserción de T-UWM-03 actualizada.


- [x] **T-UWM-05 · Crear `UsageWearValidator` (reglas, retrocesos, deriva temporal, motivos Art. V.1, perímetros y neutralización CSV)**
  - **Requisitos:** `RF-02.1`, `RF-03.2`, `RF-04.2`, `RF-05.2`, `RF-05.3`, `RF-07.2`, `Q2`, `QA-1`, `QA-2`, `Art. V.1`, `Art. V.4`.
  - **Ficheros:** `src/Core/Service/UsageWearValidator.php`, `tests/unit/UsageWearValidatorTest.php` (crear).
  - **Notas técnicas:** Normalización `machine_model_key` idéntica a M28, cota `captured_at <= NOW() + 5 min` (`422 FUTURE_CAPTURED_AT_NOT_ALLOWED`), validación de `20..500` caracteres reales y $\ge 3$ bloques alfanuméricos en `counter_reset_notes`, `void_reason`, `cancellation_reason`, `technician_notes` (`DEFERRED`) y `reset_reason`, perímetros Reponedor/Técnico, guarda sanitaria `RESTOCKER` (`409 SANITARY_USAGE_READING_BLOCKED`) y neutralización CSV de `= + - @ \t \r`.
  - **Verificación:** `php tests/unit/UsageWearValidatorTest.php`
  - **Cierre (2026-11-30):** `UsageWearValidatorTest` **70/70** aserciones · `exit=0`; lint de los 2 archivos · `OK`. Regresiones: `UsageWearDomainModelsTest` 123/123, `UsageCycleAndStageEvaluatorTest` 57/57 y `DexSelectionMatcherAndValidatorTest` 49/49, todas `exit=0`. El validador cubre normalización de modelo idéntica a M28, cotas y duplicado activo de reglas, deriva `captured_at <= NOW() + 5 min` con borde exacto, motivos Art. V.1 en los cinco campos, retrocesos con reseteo declarado, perímetros de Reponedor/Técnico con acceso forense de Coordinación, bloqueo sanitario `RESTOCKER` y neutralización CSV de `= + - @ \t \r`.
---

### Fase 3 · Capa de Infraestructura PDO

- [x] **T-UWM-06 · Implementar repositorios y gateway PDO (`PdoUsageWearRuleRepository`, `PdoMachineUsageReadingRepository`, `PdoMachineComponentWearRepository`, `PdoUsageWearGateway`) y aislar `PdoPreventiveOrderRepository`**
  - **Requisitos:** `RF-01.2`, `RF-02`–`RF-08`, `RNF-01`, `D3`, `Q3`, `Q4`, `QA-1`–`QA-5`.
  - **Ficheros:** `src/Core/Domain/Repository/UsageWearRuleRepositoryInterface.php`, `MachineUsageReadingRepositoryInterface.php`, `MachineComponentWearRepositoryInterface.php`, `UsageWearGatewayInterface.php`, `src/Infrastructure/Repository/PdoUsageWearRuleRepository.php`, `PdoMachineUsageReadingRepository.php`, `PdoMachineComponentWearRepository.php`, `PdoUsageWearGateway.php`, `src/Infrastructure/Repository/PdoPreventiveOrderRepository.php`, `tests/integration/PdoUsageWearRepositoryTest.php` (crear).
  - **Notas técnicas:** Filtrar `order_type <> 'USAGE_WEAR'` en `hasActiveOrPendingOrder()`, en KPIs sanitarios (`getDashboardSummary()`, `expired_orders_count`, `due_soon_orders_count`) y en consultas externas Sede/QR/A4; implementar bloqueo `FOR UPDATE` sobre `machines`, idempotencia `(recorded_by, client_mutation_id)` / `dex_audit_id` / `restock_visit_id`, transición `ACTIVE → VOIDED` en `MANUAL_*`, exclusión de estados obsoletos por regla inactiva o cambio de modelo, detección de `source_dex_voided` y anexión de `preventive_order_wear_items`.
  - **Verificación:** `php tests/integration/PdoUsageWearRepositoryTest.php`
  - **Cierre (2026-11-30):** `PdoUsageWearRepositoryTest` **65/65** aserciones · `exit=0`, en dos pasadas consecutivas (`65/65` y `exit=0` en ambas). Lint de los 10 archivos · `OK`. Regresiones: `UsageWearDomainModelsTest` 123/123, `UsageCycleAndStageEvaluatorTest` 57/57, `UsageWearValidatorTest` 70/70, `PreventiveOrderSchedulerServiceTest` 18/18, `PreventiveChecklistEvaluationServiceTest` 31/31, `CoordinatorPreventiveApiTest` 58/58, `TechnicianPreventiveApiTest` 42/42 y `CoordinatorPreventiveDetailApiTest` 39/39, todas `exit=0`. Cuatro contratos de dominio (`UsageWearRuleRepositoryInterface`, `MachineUsageReadingRepositoryInterface`, `MachineComponentWearRepositoryInterface`, `UsageWearGatewayInterface`) y sus implementaciones PDO: CRUD lógico de reglas con duplicado activo `409 WEAR_RULE_ALREADY_EXISTS`; idempotencia triple del libro mayor (`recorded_by`/`client_mutation_id`, `dex_audit_id`, `restock_visit_id`) con `23505` intacto; anulación única `ACTIVE → VOIDED` solo en `MANUAL_*`; cadena de deltas sin anuladas ni `out_of_order`; `source_dex_voided` leído del volcado M39; inicialización base idempotente y exclusión de estados obsoletos por regla inactiva o cambio de modelo (QA-4); `FOR UPDATE OF m` sobre `machines`, perímetro M17/M31/M37, avería térmica abierta, stock M18, orden `USAGE_WEAR` abierta (incl. `EXPIRED`), anexión idempotente de ítems y cierre con `result = NULL`; y filtro `order_type <> 'USAGE_WEAR'` en `hasActiveOrPendingOrder()`, contadores `expired`/`due_soon`, lista de cuarentena y listado/conteo de Coordinación (QA-1, QA-5). Ejecutada contra el motor PostgreSQL local `vendguard_battery` del contenedor TLS (`127.0.0.1:55433`, esquema convergido a 58 tablas) con purga de fixtures y residuo cero certificado.

---

### Fase 4 · Capa de Aplicación e Integraciones M05 / M14 / M34 / M39

- [x] **T-UWM-07 · Implementar `WearComponentRuleService` y `MachineUsageReadingService`**
  - **Requisitos:** `RF-02.1`, `RF-02.2`, `RF-03.1`–`RF-03.3`, `RF-06.1`, `Q1`, `Q2`, `QA-1`–`QA-5`.
  - **Ficheros:** `src/Application/Service/WearComponentRuleService.php`, `src/Application/Service/MachineUsageReadingService.php`, `tests/unit/UsageWearReadingAndRuleServiceTest.php` (crear).
  - **Notas técnicas:** CRUD auditado de reglas con inicialización base y reevaluación inmediata al editar (`QA-4`); ingesta unificada exacta/manual/estimada sin doble conteo, `422 FUTURE_CAPTURED_AT_NOT_ALLOWED`, `422 COUNTER_REGRESSION_REQUIRES_RESET`, `409 SANITARY_USAGE_READING_BLOCKED`, anulación `VOIDED` en Coordinación con ajuste limpio de estado (`QA-2`), reintento acotado `23505` en códigos (`QA-5`) e idempotencia Offline M24.
  - **Verificación:** `php tests/unit/UsageWearReadingAndRuleServiceTest.php`
  - **Cierre (2026-11-30):** `UsageWearReadingAndRuleServiceTest` **97/97** aserciones · `exit=0` en dos pasadas consecutivas; lint de 7 archivos · `OK`; regresiones `UsageWearDomainModelsTest` 123/123, `UsageCycleAndStageEvaluatorTest` 57/57, `UsageWearValidatorTest` 70/70, `PdoUsageWearRepositoryTest` 65/65, `PreventiveOrderSchedulerServiceTest` 18/18, `PreventiveChecklistEvaluationServiceTest` 31/31, `CoordinatorPreventiveApiTest` 58/58, `TechnicianPreventiveApiTest` 42/42 y `CoordinatorPreventiveDetailApiTest` 39/39, todas `exit=0`. Se amplió `UsageWearGatewayInterface` con repuesto activo M06, máquinas activas por modelo y visita M34 previa, y se alineó `MachineUsageReading` con `RF-03.3.3` para persistir la estimación fuera de orden como `OUT_OF_ORDER_IGNORED`.

- [x] **T-UWM-08 · Implementar `UsageWearEvaluationService`, `UsageWearOrderService` y `UsageWearConsoleService`**
  - **Requisitos:** `RF-04.1`, `RF-04.2`, `RF-05.1`–`RF-05.3`, `RF-07.1`, `RF-07.2`, `Q3`–`Q6`, `QA-1`, `QA-4`, `QA-5`, `Art. II`, `Art. III.3`, `Art. V.1`, `Art. V.4`.
  - **Ficheros:** `src/Application/Service/UsageWearEvaluationService.php`, `src/Application/Service/UsageWearOrderService.php`, `src/Application/Service/UsageWearConsoleService.php`, `tests/unit/UsageWearOrderAndConsoleServiceTest.php` (crear).
  - **Notas técnicas:** Disparo dual y anexión en `PENDING_ASSIGNMENT`/`SCHEDULED`/`EXPIRED`; exclusión de `QUARANTINE`/pausa/baja; notificación `priority = 'STANDARD'` deduplicada en `notification_outbox` (`QA-1`); `claim` oportunista y bloqueo `409 SANITARY_QUARANTINE_BLOCKED` (`QA-5`); dictamen sobre ítems aún `PENDING` (`result = NULL` en `preventive_orders`); reseteo manual (`409` en `IN_INSPECTION`, `'RESOLVED_EXTERNALLY'` en no iniciada `QA-4`); emisión manual exclusiva sobre etapas de alerta (`422 NO_ALERT_COMPONENTS_TO_TRIGGER`); cancelación manual pasando a `DEFERRED_MANUAL_ONLY` (`QA-5`); KPIs, detalle y CSV UTF-8 BOM.
  - **Verificación:** `php tests/unit/UsageWearOrderAndConsoleServiceTest.php`
  - **Cierre (2026-11-30):** `UsageWearOrderAndConsoleServiceTest` **63/63** aserciones · `exit=0` en dos pasadas consecutivas; lint de 9 archivos · `OK`; regresiones `UsageWearReadingAndRuleServiceTest` 97/97, `UsageWearDomainModelsTest` 123/123, `UsageCycleAndStageEvaluatorTest` 57/57, `UsageWearValidatorTest` 70/70, `PdoUsageWearRepositoryTest` 65/65, `PreventiveOrderSchedulerServiceTest` 18/18, `PreventiveChecklistEvaluationServiceTest` 31/31, `CoordinatorPreventiveApiTest` 58/58, `TechnicianPreventiveApiTest` 42/42 y `CoordinatorPreventiveDetailApiTest` 39/39, todas `exit=0`. Se amplió `UsageWearGatewayInterface`/`PdoUsageWearGateway` con órdenes/ítems `USAGE_WEAR`, contexto de máquina y máquinas con estados; se añadieron las excepciones de orden inválida, dictamen incompleto y motivos específicos (`DEFER_REASON_REQUIRED`, `RESET_REASON_REQUIRED`, `CANCELLATION_REASON_REQUIRED`).

- [x] **T-UWM-09 · Integrar lectura automática M39, respaldo `UNIT` M34, barrido/traslado/detalle M05 y guarda sanitaria en `PreventiveChecklistEvaluationService`**
  - **Requisitos:** `RF-03.1`, `RF-03.3`, `RF-04.2`, `D3`, `Q1`, `Q4`, `QA-1`, `QA-3`, `Art. II`.
  - **Ficheros:** `src/Application/Service/MachineDexAuditService.php`, `src/Application/Service/MachineRestockVisitService.php`, `src/Application/Service/PreventiveOrderSchedulerService.php`, `src/Application/Service/PreventiveChecklistEvaluationService.php`, `src/Application/Service/CoordinatorPreventiveDetailService.php`, `tests/unit/UsageWearIntegrationsTest.php` (crear).
  - **Notas técnicas:** Cablear lectura `.dex` en M39, respaldo `UNIT` en M34 (omitido en primera visita o si hay `dex_audit_id` `QA-3`), barrido y traslado (`PENDING_ASSIGNMENT`/`SCHEDULED`/`EXPIRED`) en `PreventiveOrderSchedulerService`, bloqueo de checklist sanitario sobre `USAGE_WEAR`, y exclusión de certificado/semáforo sanitario en `CoordinatorPreventiveDetailService` (`QA-1`). Verificar regresiones M05/M34/M39.
  - **Verificación:** `php tests/unit/UsageWearIntegrationsTest.php`
  - **Cierre (2026-11-30):** `UsageWearIntegrationsTest` **12/12** aserciones · `exit=0`; `PdoUsageWearRepositoryTest` **67/67** · `exit=0`; regresiones M39/M34/M05: `MachineDexAuditServiceTest` 54/54, `MachineRestockVisitServiceTest` 50/50, `PreventiveOrderSchedulerServiceTest` 18/18, `PreventiveChecklistEvaluationServiceTest` 32/32, `CoordinatorPreventiveDetailServiceTest` 43/43, `UsageWearOrderAndConsoleServiceTest` 63/63, `UsageWearReadingAndRuleServiceTest` 98/98, `DexAuditServiceIntegrationsTest` 19/19, `RestockRoutePlannerIntegrationsTest` 23/23, `CoordinatorPreventiveControllerTest` 57/57, `DexAuditApiTest` 83/83, `InSituRestockVisitApiTest` 22/22, `CoordinatorPreventiveApiTest` 58/58 y `TechnicianPreventiveApiTest` 42/42, todas `exit=0`. Se creó `UsageWearReadingIntegrator` para el alta `DEX_AUDIT` en M39 y el respaldo `RESTOCK_ESTIMATED` solo `UNIT` en M34, con omisión de primera visita, `dex_audit_id` y lectura manual; el scheduler dispara `evaluateAll()` y cancela la `USAGE_WEAR` portable en traslado; el checklist rechaza `USAGE_WEAR` con `409`; el detalle devuelve `validity = []` y `certificate = null` con `result = NULL`; y la fábrica `UsageWearIntegrationFactory` cablea la composición real en los controladores M39/M34/M05. Sin residuo de fixtures.

---

### Fase 5 · Capa HTTP REST, Blindaje Constitucional y Concurrencia

- [x] **T-UWM-10 · Crear `CoordinatorUsageWearController` y extender `TechnicianPreventiveController`, `TechnicianController`, `RestockerRouteController` y `AppRouter`**
  - **Requisitos:** `RF-02`–`RF-08`, `RNF-01`–`RNF-04`, `QA-1`–`QA-5`, `Art. V.4`.
  - **Ficheros:** `src/Presentation/Controller/CoordinatorUsageWearController.php` (crear), `src/Presentation/Controller/TechnicianPreventiveController.php`, `TechnicianController.php`, `RestockerRouteController.php`, `src/Presentation/Routing/AppRouter.php`, `tests/integration/UsageWearApiTest.php` (crear).
  - **Notas técnicas:** Registrar las rutas estáticas (`export-csv`, `overview`, `generate-usage-wear`) antes que las dinámicas; incluir `POST /api/coordinator/usage-readings/{id}/void` y `POST /api/coordinator/usage-wear/orders/{id}/cancel` (`18` endpoints propios + compatibilidad `claim` oportunista M05); certificar RBAC cruzado, códigos `403`/`404`/`409`/`422` y CSV BOM.
  - **Verificación:** `php tests/integration/UsageWearApiTest.php`
  - **Cierre (2026-11-30):** `UsageWearApiTest` **61/61** aserciones · `exit=0`. Las 12 rutas de Coordinación, 3 de Técnico y 2 de Reponedor quedan registradas con las estáticas antes de los segmentos dinámicos; `claim` M05 delega en `UsageWearOrderService` para no saltarse el cerrojo sanitario y la ruta preventiva proyecta `wear_items`. Regresiones directas: `UsageWearOrderAndConsoleServiceTest` 63/63, `UsageWearReadingAndRuleServiceTest` 98/98, `UsageWearIntegrationsTest` 12/12, `TechnicianPreventiveControllerTest` 63/63, `TechnicianPreventiveApiTest` 42/42, `CoordinatorPreventiveApiTest` 58/58, `PdoUsageWearRepositoryTest` 67/67, `DexAuditApiTest` 83/83 e `InSituRestockVisitApiTest` 22/22, todas `exit=0`. Base canónica restaurada tras las suites que purgan el arnés: 55 carriles, 0 incidencias demo y 0 filas `UWM10`; sin residuo de fixtures.

- [x] **T-UWM-11 · Crear y certificar `UsageWearConstitutionalTest.php` y `UsageWearConcurrencyTest.php`**
  - **Requisitos:** `RF-01`–`RF-08`, `RNF-02`, `Q1`–`Q6`, `QA-1`–`QA-5`, `Art. II`, `Art. III.1`, `Art. III.3`, `Art. V.1`, `Art. V.4`.
  - **Ficheros:** `tests/integration/UsageWearConstitutionalTest.php` (crear), `tests/integration/UsageWearConcurrencyTest.php` (crear), `tests/Support/UsageWearConcurrencyActor.php` (crear).
  - **Notas técnicas:** Certificar opacidad absoluta en Sede/QR/A4 (filtro `order_type <> 'USAGE_WEAR'`), ocultación de costes a Técnico/Reponedor, exclusión de KPIs sanitarios M05 y `next_sanitary_inspection_due` intacto, bloqueo `QUARANTINE` en `claim`/start/complete (`409`), bloqueo `RESTOCKER` en `QUARANTINE`/`TEMPERATURE_COLD` (`409`), inmutabilidad por etapas `ACTIVE → VOIDED`, carrera real en creación simultánea `USAGE_WEAR`/códigos `23505` e idempotencia `client_mutation_id`.
  - **Verificación:** `php tests/integration/UsageWearConstitutionalTest.php && php tests/integration/UsageWearConcurrencyTest.php`
  - **Cierre (2026-11-30):** `UsageWearConstitutionalTest` **20/20** aserciones · `exit=0`; `UsageWearConcurrencyTest` **11/11** aserciones · `exit=0`. La suite constitucional certifica opacidad Sede/QR/A4, exclusión de KPIs M05, `next_sanitary_inspection_due` intacto, `409 SANITARY_QUARANTINE_BLOCKED` en `claim`/start/complete, bloqueo del Reponedor por cuarentena y `TEMPERATURE_COLD`, proyecciones sin costes y la transición terminal `ACTIVE → VOIDED` con `UPDATE`/`DELETE` rechazados. La carrera multi-proceso destapó un fallo real: tras un `23505` PostgreSQL abortaba la transacción (`25P02`) y los reintentos no podían resolver la idempotencia; se añadió `SavepointTransactionManagerInterface`/`runInSavepoint()`, revalidación de `client_mutation_id` tras el cerrojo de máquina y generación de `order_code` derivada del id insertado. Regresiones directas: `UsageWearReadingAndRuleServiceTest` 98/98, `UsageWearOrderAndConsoleServiceTest` 63/63, `UsageWearIntegrationsTest` 12/12, `PdoUsageWearRepositoryTest` 67/67, `UsageWearApiTest` 61/61, `CoordinatorPreventiveControllerTest` 57/57, `PreventiveOrderSchedulerServiceTest` 18/18, `PreventiveChecklistEvaluationServiceTest` 32/32, `TechnicianPreventiveApiTest` 42/42 y `CoordinatorPreventiveApiTest` 58/58, todas `exit=0`. Base canónica restaurada (13 máquinas, 8 usuarios, 3 zonas, 0 incidencias demo, 0 residuos `UWM10` y 0 esquemas de prueba `UWM11`).

---

### Fase 6 · Frontend Vue 3 ESM, Modo Offline PWA M24 y Layout Browser 360 px

- [ ] **T-UWM-12 · Crear `UsageWearOfflineQueue.js`, actualizar `PreventiveLabels.js`, `api.js` y `public/sw.js` (`vendguard-app-shell-v35`)**
  - **Requisitos:** `RF-06.1`, `RNF-03`, `Q5`, `Art. IV`.
  - **Ficheros:** `public/assets/js/utils/UsageWearOfflineQueue.js` (crear), `public/assets/js/utils/PreventiveLabels.js`, `public/assets/js/api.js`, `public/sw.js`, `tests/unit/usage_wear_offline_queue.test.mjs` (crear).
  - **Notas técnicas:** Cola `IndexedDB` por `user_id` para `RECORD_MANUAL_USAGE_READING`, `START_USAGE_WEAR_ORDER` y `COMPLETE_USAGE_WEAR_ORDER`; replay idempotente; aislamiento de conflictos (`SANITARY_QUARANTINE_BLOCKED`, `SANITARY_USAGE_READING_BLOCKED`, `COUNTER_REGRESSION_REQUIRES_RESET`) sin frenar M34/M35/M36/M05; precache en `sw.js` incluyendo `CoordinatorUsageWearSubTab.js`.
  - **Verificación:** `node tests/unit/usage_wear_offline_queue.test.mjs && node tests/unit/OfflinePwaAssetsAndUiGuardTest.mjs`

- [ ] **T-UWM-13 · Integrar flujo móvil `USAGE_WEAR` y captura manual en `TechnicianPreventiveRouteTab.js`, `TechnicianRouteView.js` y `RestockerRouteView.js`**
  - **Requisitos:** `RF-03.2`, `RF-05.1`, `RF-05.2`, `RF-06.1`, `RF-08.1`, `RNF-03`, `QA-1`, `QA-4`, `QA-5`, `Art. II.2`, `Art. V.1`, `Art. V.4`.
  - **Ficheros:** `public/assets/js/components/TechnicianPreventiveRouteTab.js`, `public/assets/js/views/TechnicianRouteView.js`, `public/assets/js/components/RestockerRouteView.js`, `tests/frontend/technician_usage_wear_ui.test.mjs` (crear), `tests/frontend/restocker_route_view.test.mjs`.
  - **Notas técnicas:** Tarjetas `USAGE_WEAR` diferenciadas de `ROUTINE`, reclamo oportunista online `claim`, badge informativo de stock en furgoneta M18 (sin importes), dictamen obligatorio por componente aún `PENDING` (`SERVICED_OR_REPLACED`/`DEFERRED` $\ge 20$ chars, mostrando ítems `RESOLVED_EXTERNALLY` en solo lectura), captura manual opcional con manejo de reseteo y soporte Offline M24 en ambas vistas.
  - **Verificación:** `node tests/frontend/technician_usage_wear_ui.test.mjs && node tests/frontend/restocker_route_view.test.mjs`

- [ ] **T-UWM-14 · Crear `CoordinatorUsageWearSubTab.js`, montarla en `CoordinatorDashboardView.js` y certificar `UsageWearLayoutBrowserTest.php` en Chromium a `360 × 800 px` y `1440 × 900 px`**
  - **Requisitos:** `RF-02.1`, `RF-04.2`, `RF-05.3`, `RF-07.1`, `RF-07.2`, `RNF-03`, `Q6`, `QA-2`, `QA-4`, `QA-5`, `Art. III.1`, `Art. V.1`, `Art. V.4`.
  - **Ficheros:** `public/assets/js/components/CoordinatorUsageWearSubTab.js` (crear), `public/assets/js/views/CoordinatorDashboardView.js`, `tests/frontend/coordinator_usage_wear_tab.test.mjs` (crear), `tests/Support/UsageWearLayoutBrowserRunner.mjs` (crear), `tests/integration/UsageWearLayoutBrowserTest.php` (crear).
  - **Notas técnicas:** Montaje bajo `activePreventiveSubTab === 'usage-wear'` (`data-testid="subtab-preventive-usage-wear"`); 5 KPIs, filtros, CRUD de reglas por modelo, ficha de máquina con historial de lecturas y acción «Anular (`VOIDED`)» sobre `MANUAL_*`, reseteo manual auditado, emisión manual (solo etapas de alerta) y cancelación lógica de `USAGE_WEAR`, más descarga CSV UTF-8 BOM, cumpliendo `docs/design.md` sin desbordamiento horizontal.
  - **Verificación:** `node tests/frontend/coordinator_usage_wear_tab.test.mjs && php tests/integration/UsageWearLayoutBrowserTest.php`

---

### Fase 7 · Batería Global, Sincronización Documental y Cierre

- [ ] **T-UWM-15 · Ejecutar batería global y canal `new_engine`, sincronizar `DocMetricsGuard`, redactar `traceability-matrix.md` y actualizar `docs/features_pendientes.md` y `README.md`**
  - **Requisitos:** `DoD 1`–`DoD 4`.
  - **Ficheros:** `specs/40-usage-based-preventive-maintenance/traceability-matrix.md` (crear), `docs/features_pendientes.md`, `README.md`.
  - **Verificación:** `php tests/run_all.php && php tests/run_new_engine.php`
