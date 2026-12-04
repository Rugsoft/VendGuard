# Plan de Implementación Técnica: Mantenimiento Preventivo por Desgaste Real y Ciclos Manuales de Venta (`40-usage-based-preventive-maintenance`)

**Módulo:** `40-usage-based-preventive-maintenance` (Feature 29 de [`docs/features_pendientes.md`](../../docs/features_pendientes.md))<br>
**Versión:** 1.1 (Alineado con `spec.md` v1.1, Decisiones `D1`–`D6`, Cierres de Bordes `Q1`–`Q6` y Resoluciones QA `QA-1`–`QA-5`)<br>
**Estado:** Plan Técnico v1.1 Listo para Revisión Final del Product Owner antes de iniciar `T-UWM-01`<br>
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)<br>
**Especificación Funcional y Técnica:** [`specs/40-usage-based-preventive-maintenance/spec.md`](./spec.md) (`v1.1`) · [`specs/functional/usage_based_preventive_maintenance_spec.md`](../functional/usage_based_preventive_maintenance_spec.md)

---

## 1. Arquitectura de Módulos y Estructura de Ficheros

La solución se diseña bajo **Clean Architecture** en PHP 8.2+ POO puro (`declare(strict_types=1);`), persistencia única en **PostgreSQL 16+ (`pdo_pgsql`)** y **Vue 3 (ES Modules nativos)** sin *bundlers* ni dependencias externas (**Art. IV**), reutilizando el motor existente de `preventive_orders`, el catálogo de repuestos M06, la zonificación M17, el stock de furgoneta M18, el outbox M14 (`priority = 'STANDARD'`), la cola Offline PWA M24 y los volcados `.dex` del Módulo 39, sin tocar jamás el ciclo sanitario obligatorio del Art. II.

```mermaid
flowchart TD
    subgraph Frontend ["Frontend · Vue 3 ESM + Offline PWA M24"]
        CUWT["CoordinatorUsageWearSubTab.js en CoordinatorDashboardView.js\n(KPIs, filtros, CRUD reglas, lecturas + VOIDED, reseteo/emisión/cancelación y CSV BOM)"]
        TPR["TechnicianPreventiveRouteTab.js + TechnicianRouteView.js\n(Órdenes USAGE_WEAR + claim online + badge stock M18 sin costes + dictamen + lectura manual)"]
        RRV["RestockerRouteView.js\n(Lectura manual opcional en unidades + último contador)"]
        OFF["UsageWearOfflineQueue.js + sw.js v35\n(Cola IndexedDB FIFO + replay idempotente + conflictos)"]
    end

    subgraph Presentation ["Presentation Layer · REST API Controllers"]
        CUC["CoordinatorUsageWearController.php\n(12 rutas: wear-rules*, overview, usage-readings*/void, reset, trigger, cancel, generate, export-csv)"]
        TPC["TechnicianPreventiveController.php + TechnicianController.php\n(usage-wear/orders*, claim/start/complete, usage-readings)"]
        RRC["RestockerRouteController.php\n(/api/restocker/machines/{id}/usage-readings)"]
    end

    subgraph Application ["Application Layer · Use Cases & Integrations"]
        WRS["WearComponentRuleService.php + UsageWearConsoleService.php\n(Reglas + reevaluación, KPIs, ficha máquina, CSV BOM)"]
        URS["MachineUsageReadingService.php\n(Ingesta DEX -> Manual -> M34 UNIT, VOIDED, deriva +5m, reintento 23505)"]
        UES["UsageWearEvaluationService.php + UsageWearOrderService.php\n(Disparo, anexión, claim/start/complete, RESOLVED_EXTERNALLY, cancelación y Outbox STANDARD)"]
        INT["Integraciones no invasivas\n(MachineDexAuditService, MachineRestockVisitService, PreventiveOrderSchedulerService, M05 Dashboard/Detail)"]
    end

    subgraph Core ["Core / Domain Layer · PHP 8.2+ Puro"]
        DOM["Enums #56-#61 + Modelos Inmutables\n(Proyecciones cerradas Art. V.4 + AuditEvent + NotificationTemplate)"]
        CAL["UsageCycleDeltaCalculator.php + WearStageEvaluator.php\n(Deltas sin doble conteo, RESET_FALLBACK/UNAVAILABLE, out_of_order, etapas)"]
        VAL["UsageWearValidator.php + Excepciones Tipadas 422/409/403\n(Reglas, motivos >= 20 chars Art. V.1, neutralización CSV)"]
    end

    subgraph Infrastructure ["Infrastructure Layer · PDO PostgreSQL 16+"]
        REPO["PdoUsageWearRuleRepository + PdoMachineUsageReadingRepository\nPdoMachineComponentWearRepository + PdoUsageWearGateway + PdoPreventiveOrderRepository"]
        PG[("PostgreSQL 16+\nTablas 55-58 + preventive_orders (USAGE_WEAR)\nTriggers Art. II.2 (QUARANTINE/COLD), Art. III.1 y Art. III.3")]
    end

    CUWT --> CUC
    TPR --> TPC
    TPR --> OFF
    RRV --> RRC
    RRV --> OFF
    OFF --> TPC
    OFF --> RRC
    CUC --> WRS
    CUC --> URS
    CUC --> UES
    TPC --> URS
    TPC --> UES
    RRC --> URS
    INT --> URS
    INT --> UES
    WRS --> CAL
    WRS --> VAL
    URS --> CAL
    URS --> VAL
    UES --> CAL
    UES --> VAL
    WRS --> DOM
    URS --> DOM
    UES --> DOM
    WRS --> REPO
    URS --> REPO
    UES --> REPO
    REPO --> PG
```

### 1.1. Base de Datos, Contratos de Esquema y Semillas (`database/`, `specs/technical/`, `tests/Support/`)

> [!IMPORTANT]
> **Desacoplamiento estricto del ciclo sanitario (`D3`, `QA-1`, Art. II):** `preventive_orders` recibe únicamente la ampliación del tipo enumerado `preventive_order_type` (`+'USAGE_WEAR'`), el índice único parcial `uq_preventive_orders_active_usage_wear` (incluyendo `'EXPIRED'`) y el disparador sanitario `enforce_usage_wear_sanitary_guard()` en SQL. Ninguna columna sanitaria de `machines` ni el DDL de `machine_dex_audits`, `machine_restock_visits`, `machine_cash_collections` o `incidents` se altera.

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `database/supabase_migrations/036_usage_based_preventive_maintenance.sql` | **Crear** | Migración DDL idempotente: ampliar `preventive_order_type` (`+'USAGE_WEAR'`), `audit_entity_type` (`+'WEAR_COMPONENT_RULE'`, `+'MACHINE_USAGE_READING'`, `+'MACHINE_COMPONENT_WEAR'`) y `notification_template` (`+'USAGE_WEAR_PREVENTIVE_TRIGGERED'`); crear los **6 tipos nativos `#56`–`#61`** (`usage_reading_source`, `usage_reading_delta_source` con `'UNAVAILABLE'`, `wear_alert_stage`, `usage_wear_item_outcome` con `'RESOLVED_EXTERNALLY'`, `wear_reset_source`, `usage_reading_status`); crear **Tablas 55–58** (`machine_wear_component_rules`, `machine_usage_readings` con `status`/`void_*`, `machine_component_wear_states`, `preventive_order_wear_items`); crear `uq_preventive_orders_active_usage_wear` (incluyendo `'EXPIRED'`); crear `CHECK` constitucionales Art. V.1 en `counter_reset_notes`, `void_reason` y `technician_notes` (`DEFERRED`/`RESOLVED_EXTERNALLY`); y registrar `prevent_hard_delete()`, `enforce_usage_reading_immutability()`, `enforce_usage_reading_sanitary_guard()` (`MANUAL_RESTOCKER` bloqueado en `QUARANTINE`/`TEMPERATURE_COLD`), inmutabilidad post-dictamen en ítems y `enforce_usage_wear_sanitary_guard()` en `preventive_orders` (`SQLSTATE 45000`, **Art. II.2**, **Art. III.1**, **Art. III.3**, **Art. V.1**). |
| `database/supabase_init.sql` | **Modificar** | Converger 1:1 los tipos `#56`–`#61`, extensiones de enums, Tablas 55–58, índices, restricciones y funciones/disparadores (**54 → 58 tablas**, **55 → 61 tipos `ENUM` nativos**). |
| `database/supabase_seeds.sql` y `src/Infrastructure/Database/SeedRunner.php` | **Modificar** | Sembrar reglas iniciales reales (*Necta Korinto*, *Saeco Cristallo*, *Fas Fast 900*, *Jofemar Vision*), estados base por máquina activa del modelo y lecturas representativas idempotentes. |
| `specs/technical/database_schema.md` y `specs/technical/schema_correspondence_contract.md` | **Modificar** | Actualizar el inventario oficial de **54 a 58 tablas** y de **55 a 61 tipos `ENUM` nativos** documentando Tablas 55–58. |
| `tests/Support/PostgresFixtureBuilder.php` y `tests/Support/TestDataCleaner.php` | **Modificar** | Incorporar constructores de fixtures de reglas, lecturas y órdenes `USAGE_WEAR`, y añadir las Tablas 55–58 en orden seguro de purga (`preventive_order_wear_items` → `machine_component_wear_states` → `machine_usage_readings` → `machine_wear_component_rules`). |

### 1.2. Capa de Dominio (`src/Core/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Core/Domain/Enum/UsageReadingSource.php`, `UsageReadingDeltaSource.php`, `WearAlertStage.php`, `UsageWearItemOutcome.php`, `WearResetSource.php`, `UsageReadingStatus.php` | **Crear** | Enumerados respaldados de dominio PHP 8.2 alineados 1:1 con los **6 tipos PostgreSQL `#56`–`#61`**, etiquetas en español y predicados de dominio (`'UNAVAILABLE'`, `'RESOLVED_EXTERNALLY'`, `'VOIDED'`). |
| `src/Core/Domain/Model/MachineWearComponentRule.php`, `MachineUsageReading.php`, `MachineComponentWearState.php`, `PreventiveOrderWearItem.php` | **Crear** | Entidades inmutables con invariantes de borde, normalización de modelo idéntica a M28 (`machine_model_key`), método `withVoid()` en `MachineUsageReading` (`QA-2`) y proyecciones segregadas estrictas por rol (**Art. V.4**, sin costes para Técnico/Reponedor ni exposición en Sede/QR/A4). |
| `src/Core/Service/UsageCycleDeltaCalculator.php` | **Crear** | Lógica pura de cálculo de deltas por máquina en las 3 fuentes (`DEX_AUDIT` $\rightarrow$ `MANUAL_*` $\rightarrow$ `RESTOCK_ESTIMATED` solo `UNIT`), manejo de retrocesos (`422` vs. `RESET_FALLBACK` vs. `'UNAVAILABLE'` en `.dex` sin `VA104` `QA-3`), `out_of_order` sin recálculo retroactivo (`Q2=A`), exclusión de lecturas `VOIDED` (`QA-2`) y absorción de `provisional_estimated_cycles` al consolidar una lectura exacta sin doble conteo. |
| `src/Core/Service/WearStageEvaluator.php` | **Crear** | Evaluación pura de `wear_alert_stage` (`OK`, `WARNING_90`, `CRITICAL_100`, `CALENDAR_DUE`, `DEFERRED_WAIT_100`, `DEFERRED_MANUAL_ONLY`, `NO_CYCLE_SOURCE`) bajo la regla "lo primero que venza" y escalonamiento anti-bucle (`Q3=A`). |
| `src/Core/Service/UsageWearValidator.php` | **Crear** | Validación de reglas por modelo, deriva `captured_at <= NOW() + 5 min` (`QA-2`), motivos reales de reseteo, anulación `VOIDED`, cancelación y diferimiento (`20..500` caracteres y $\ge 3$ bloques alfanuméricos, **Art. V.1**), perímetros de rol, bloqueo sanitario `RESTOCKER` (`QA-1`) y neutralización CSV. |
| `src/Core/Domain/Exception/UsageWearValidationException.php`, `UsageWearConflictException.php`, `UsageWearForbiddenException.php` | **Crear** | Excepciones tipadas con códigos HTTP y funcionales canónicos (`422`, `409`, `403`). |
| `src/Core/Domain/Model/AuditEvent.php` y `src/Core/Domain/ValueObject/NotificationTemplate.php` | **Modificar** | Incorporar entidades de auditoría (`WEAR_COMPONENT_RULE`, `MACHINE_USAGE_READING`, `MACHINE_COMPONENT_WEAR`) y la plantilla `USAGE_WEAR_PREVENTIVE_TRIGGERED` (`24 → 25` plantillas). |

### 1.3. Capa de Aplicación e Infraestructura (`src/Application/` y `src/Infrastructure/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Core/Domain/Repository/UsageWearRuleRepositoryInterface.php`, `MachineUsageReadingRepositoryInterface.php`, `MachineComponentWearRepositoryInterface.php`, `UsageWearGatewayInterface.php` | **Crear** | Contratos de repositorio de reglas, libro mayor de lecturas (`ACTIVE`/`VOIDED`), estados de desgaste y puerta de enlace transaccional (bloqueo `FOR UPDATE` sobre máquina, perímetros M17/M31/M37, stock en furgoneta M18, avería abierta `TEMPERATURE_COLD`, estado de `.dex` `VOIDED`). |
| `src/Infrastructure/Repository/PdoUsageWearRuleRepository.php`, `PdoMachineUsageReadingRepository.php`, `PdoMachineComponentWearRepository.php`, `PdoUsageWearGateway.php` | **Crear** | Implementación PDO (`pdo_pgsql`): CRUD lógico de reglas, alta/anulación `VOIDED` de lecturas con idempotencia `(recorded_by, client_mutation_id)` / `dex_audit_id` / `restock_visit_id` y reintento acotado `23505` (`QA-5`), inicialización base y actualización atómica de `machine_component_wear_states` (incluyendo ajuste de estado al anular lectura manual `QA-2`), creación/anexión/cancelación/cierre de `preventive_order_wear_items`, KPIs excluyendo estados obsoletos (`QA-4`) y consultas de detalle. |
| `src/Infrastructure/Repository/PdoPreventiveOrderRepository.php` | **Modificar** | Filtrar `order_type <> 'USAGE_WEAR'` en `hasActiveOrPendingOrder()`, en `getDashboardSummary()` / contadores sanitarios (`QA-1`) y en cualquier consulta externa (`QA-5`); exponer `findActiveUsageWearOrder(int $machineId)` (incluyendo `'EXPIRED'`) y soportar cierre con `result = NULL` (`QA-1`). |
| `src/Application/Service/WearComponentRuleService.php` y `UsageWearConsoleService.php` | **Crear** | Gestión auditada de reglas por modelo (con inicialización base segura y reevaluación inmediata al editar `QA-4`), consola de overview/KPIs, ficha de máquina y exportación CSV UTF-8 BOM neutralizada y auditada. |
| `src/Application/Service/MachineUsageReadingService.php` | **Crear** | Ingesta transaccional unificada desde `.dex` M39 (`UNAVAILABLE` sin `VA104` `QA-3`), captura manual en 3 puertas (deriva +5 min `QA-2`, guarda `RESTOCKER` `QA-1`, idempotencia Offline M24, reintento `23505` `QA-5`), anulación lógica `VOIDED` en Coordinación (`QA-2`) y respaldo M34 solo `UNIT` (primera visita = 0, `QA-3`). |
| `src/Application/Service/UsageWearEvaluationService.php` y `UsageWearOrderService.php` | **Crear** | Motor de disparo/anexión de órdenes `USAGE_WEAR` (`PENDING_ASSIGNMENT`/`SCHEDULED`/`EXPIRED`), aviso `priority = 'STANDARD'` deduplicado en `notification_outbox` M14 (`QA-1`), reclamo oportunista `claim`, inicio y cierre móvil SAT (`PENDING` items + `RESOLVED_EXTERNALLY` + consumo opcional M06/M18, `QA-4`/`QA-5`), reseteo manual auditado (`409` en `IN_INSPECTION`, `'RESOLVED_EXTERNALLY'` en no iniciada `QA-4`), emisión manual exclusiva sobre etapas de alerta (`QA-4`) y cancelación manual lógica pasando ítems a `DEFERRED_MANUAL_ONLY` (`QA-5`). |
| `src/Application/Service/MachineDexAuditService.php`, `MachineRestockVisitService.php`, `PreventiveOrderSchedulerService.php`, `PreventiveChecklistEvaluationService.php` y `CoordinatorPreventiveDetailService.php` | **Modificar** | Cablear en la misma transacción: lectura `DEX_AUDIT` en M39; lectura `RESTOCK_ESTIMATED` solo `UNIT` al completar visita M34 (salvo si trae `dex_audit_id` o lectura manual); barrido periódico de desgaste en `generateDueOrders()` y portabilidad/cancelación lógica (`PENDING_ASSIGNMENT`/`SCHEDULED`/`EXPIRED`) en `handleMachineTransfer()`; bloqueo si se pasa checklist sanitario sobre `USAGE_WEAR`; y exclusión de bloque sanitario/certificado en `CoordinatorPreventiveDetailService` (`QA-1`). |

### 1.4. Capa de Presentación y Frontend (`src/Presentation/` y `public/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Presentation/Controller/CoordinatorUsageWearController.php` | **Crear** | Controlador REST exclusivo `COORDINATOR` para los **12 endpoints** de Coordinación (`wear-rules*`, `usage-wear/overview`, `machines/{id}/usage-wear`, `usage-readings`, `usage-readings/{id}/void`, `wear/{ruleId}/reset`, `usage-wear/trigger`, `usage-wear/orders/{id}/cancel`, `generate-usage-wear`, `export-csv`). |
| `src/Presentation/Controller/TechnicianPreventiveController.php`, `TechnicianController.php`, `RestockerRouteController.php` y `src/Presentation/Routing/AppRouter.php` | **Modificar** | Exponer endpoints móviles de Técnico (`usage-readings`, `usage-wear/orders/{id}`, `start`, `complete`, `claim` con guarda `QUARANTINE`) y Reponedor (`usage-readings` POST/GET con guarda sanitaria `QA-1`), orden estático antes que dinámico y guardas RBAC estrictas (**Art. V.4**). |
| `public/assets/js/utils/UsageWearOfflineQueue.js` | **Crear** | Cola Offline `IndexedDB` FIFO por `user_id` para `RECORD_MANUAL_USAGE_READING`, `START_USAGE_WEAR_ORDER` y `COMPLETE_USAGE_WEAR_ORDER`, con `client_mutation_id`, replay idempotente y aislamiento de conflictos (`409`/`422`/`403`) sin frenar M34/M35/M36/M05. |
| `public/assets/js/components/CoordinatorUsageWearSubTab.js` y `public/assets/js/views/CoordinatorDashboardView.js` | **Crear / Modificar** | Crear la sub-pestaña **«🔧 Desgaste y Ciclos por Uso»** (KPIs, filtros, CRUD de reglas, ficha de máquina con historial de lecturas y anulación `VOIDED`, reseteo manual, emisión/cancelación manual de `USAGE_WEAR` y CSV BOM) y montarla dentro de la pestaña Preventivo (`activePreventiveSubTab === 'usage-wear'`). |
| `public/assets/js/components/TechnicianPreventiveRouteTab.js`, `public/assets/js/views/TechnicianRouteView.js`, `public/assets/js/components/RestockerRouteView.js`, `public/assets/js/utils/PreventiveLabels.js`, `public/assets/js/utils/AuditActionLabels.js`, `public/assets/js/api.js` y `public/sw.js` | **Modificar** | Etiquetas `USAGE_WEAR` y auditoría; métodos `api.*`; tarjetas `USAGE_WEAR` con `claim` online y badge informativo de stock en furgoneta M18 (sin costes), dictamen por componente `PENDING` y captura manual en móvil SAT; captura manual opcional + último contador en `RestockerRouteView.js`; y precache en `sw.js` (`vendguard-app-shell-v35`). |

---

## 2. Decisiones Arquitectónicas Clave y Riesgos Mitigados

1. **Cero doble conteo entre M34 y lecturas exactas (`D2`, `Q1=A`, `QA-3`):** La separación física de `exact_cycles_since_reset` y `provisional_estimated_cycles` en `machine_component_wear_states` permite usar las reposiciones `UNIT` de M34 como señal provisional inmediata, absorbiéndola de forma determinista (`provisional_estimated_cycles = 0`) en cuanto llega un `.dex` o una lectura manual posterior, e ignorando estimaciones atrasadas (`OUT_OF_ORDER_IGNORED`).
2. **Aislamiento sanitario infranqueable (`D3`, `Q4=A`, `QA-1`, Art. II):** El índice único parcial separado para `USAGE_WEAR` (incluyendo `'EXPIRED'`) en `preventive_orders`, los filtros `order_type <> 'USAGE_WEAR'` en `hasActiveOrPendingOrder()`, `CoordinatorPreventiveDashboard` y `CoordinatorPreventiveDetailService`, la guarda en `PreventiveChecklistEvaluationService` y los triggers SQL `enforce_usage_wear_sanitary_guard()` + `enforce_usage_reading_sanitary_guard()` garantizan que lo mecánico nunca contamine ni altere el circuito sanitario.
3. **Inmutabilidad por etapas ante errores humanos (`QA-2`, `QA-4`, `QA-5`):** La transición única `ACTIVE → VOIDED` en lecturas `MANUAL_*` corrige errores al alza sin romper el Art. III.3; el outcome `'RESOLVED_EXTERNALLY'` evita doble dictamen cuando Coordinación reseteó antes; y la cancelación manual en Coordinación marca `DEFERRED_MANUAL_ONLY` para impedir reapariciones en el scheduler.
4. **Resiliencia Offline M24 y concurrencia (`Q5=A`, `QA-5`):** Las mutaciones de lectura manual y cierre `USAGE_WEAR` comparten `client_mutation_id`, reintento acotado `23505` en códigos e idempotencia, aislando conflictos sin detener visitas M34, recaudaciones M35 o escalados M36 posteriores.

---

## 3. Estrategia de Pruebas y Certificación

| Nivel | Suites Previstas | Cobertura Clave |
| :--- | :--- | :--- |
| **Esquema PostgreSQL** | `PostgresUsageWearSchemaTest.php`, `SchemaConvergenceParityTest.php`, `PostgresSchemaTest.php`, `PostgresConstitutionalTest.php` | 58 tablas, 61 tipos `ENUM`, índices únicos parciales (`USAGE_WEAR` incl. `'EXPIRED'`, idempotencia), `prevent_hard_delete()`, `enforce_usage_reading_immutability()`, `enforce_usage_reading_sanitary_guard()`, `enforce_usage_wear_sanitary_guard()`, inmutabilidad de ítems cerrados y `CHECK` Art. V.1. |
| **Dominio y Motores Puros** | `UsageWearDomainModelsTest.php`, `UsageCycleAndStageEvaluatorTest.php`, `UsageWearValidatorTest.php` | Normalización M28, `withVoid()`, proyecciones Art. V.4, jerarquía `.dex` → manual → M34 `UNIT` (ignorando `GRAMS`/`SLEEVE`), absorción sin doble conteo, `RESET_FALLBACK`, `'UNAVAILABLE'` (`QA-3`), `out_of_order`, deriva `+5 min`, `WARNING_90` / `CRITICAL_100` / `CALENDAR_DUE` / `DEFERRED_WAIT_100` / `DEFERRED_MANUAL_ONLY` / `NO_CYCLE_SOURCE` y motivos Art. V.1. |
| **Integración PDO y Servicios** | `PdoUsageWearRepositoryTest.php`, `UsageWearReadingAndRuleServiceTest.php`, `UsageWearOrderAndConsoleServiceTest.php`, `UsageWearIntegrationsTest.php` | Bloqueo `FOR UPDATE`, creación/anexión en `PENDING_ASSIGNMENT`/`SCHEDULED`/`EXPIRED` vs bloqueo en `IN_INSPECTION`, exclusión de KPIs/detalle M05 (`result = NULL`), traslado portable, aviso `STANDARD` en `notification_outbox`, anulación `VOIDED` de lectura manual, reseteo manual (`RESOLVED_EXTERNALLY` y `409` en `IN_INSPECTION`), cancelación/emisión manual, reevaluación al editar regla/modelo, CSV UTF-8 BOM e integración M39/M34/M05. |
| **HTTP, Constitucional y Concurrencia** | `UsageWearApiTest.php`, `UsageWearConstitutionalTest.php`, `UsageWearConcurrencyTest.php` | RBAC de los 18 endpoints (4 roles + QR), opacidad absoluta en Sede/QR/A4 (filtro `order_type <> 'USAGE_WEAR'`), ocultación de costes a Técnico/Reponedor, `409 SANITARY_QUARANTINE_BLOCKED` (`claim`/start/complete), `409 SANITARY_USAGE_READING_BLOCKED`, `422 COUNTER_REGRESSION_REQUIRES_RESET`, `422 FUTURE_CAPTURED_AT_NOT_ALLOWED`, carrera real en creación simultánea `USAGE_WEAR`/códigos `23505` e idempotencia `client_mutation_id`. |
| **Frontend, Offline y Navegador Real** | `usage_wear_offline_queue.test.mjs`, `technician_usage_wear_ui.test.mjs`, `restocker_route_view.test.mjs`, `coordinator_usage_wear_tab.test.mjs`, `UsageWearLayoutBrowserTest.php` | Cola FIFO Offline y aislamiento de conflictos, tarjetas `USAGE_WEAR` con `claim` y badge M18 sin costes, dictamen móvil SAT, lectura manual en Reponedor, consola de Coordinación (`VOIDED`/reseteo/emisión/cancelación) y layout real en Chromium a `360 × 800 px` y `1440 × 900 px`. |
| **Cierre Global** | `php tests/run_all.php`, `php tests/run_new_engine.php`, `DocMetricsGuard` | 100 % en verde en ambos canales + `specs/40-usage-based-preventive-maintenance/traceability-matrix.md`. |
