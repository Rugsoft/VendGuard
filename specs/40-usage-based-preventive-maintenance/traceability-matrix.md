# MATRIZ DE TRAZABILIDAD · MÓDULO 40

**Especificación:** [`spec.md`](spec.md) (v1.1 · `D1`–`D6`, `Q1`–`Q6` y `QA-1`–`QA-5`) · **Plan:** [`plan.md`](plan.md) · **Tareas:** [`tasks.md`](tasks.md) · **ODD:** [`../../odd/tasks/usage-based-preventive-maintenance.md`](../../odd/tasks/usage-based-preventive-maintenance.md) · **Espejo funcional:** [`../functional/usage_based_preventive_maintenance_spec.md`](../functional/usage_based_preventive_maintenance_spec.md)

**Esquema de referencia canónico:** `RF-01` tipos `#56`–`#61` y Tablas 55–58 · `RF-02` reglas por modelo · `RF-03` ingesta híbrida de ciclos · `RF-04` etapas y disparo `USAGE_WEAR` · `RF-05` bloqueo sanitario y dictamen · `RF-06` cola Offline e idempotencia · `RF-07` consola de Coordinación y CSV.

**Corrida de certificación:** 2026-12-01 (batería global) y 2026-12-02 (canal) · batería global **472 suites · 18.849 aserciones · 0 fallos** (`DocMetricsGuard` coherente) · canal `new_engine`: **90 evaluadas · 90 verdes · 3.094 aserciones · 0 fallos** (`exit=0`) · `DexAuditPerformanceTest` 3/3 con **p95 153,5 ms** (máx. 157,4 ms) medido sobre el PostgreSQL nativo local; el resto del canal sigue sobre PostgreSQL 16.16 local con TLS (`vendguard_battery` y `vendguard_pg_test`).

**Estado:** ✅ Módulo 40 cerrado · **15/15 tareas** (`T-UWM-01` a `T-UWM-15`) · **16 suites propias con 777 aserciones verdes** + regresiones de esquema, servicios, rutas y superficies · **DoD 1–4 cumplidos** · DDL previo intacto.

---

## 1. Trazabilidad de Requisitos Funcionales: primitiva vs flujo de producción

**Leyenda.** *Primitiva* es el contrato ejercitado en aislamiento (unidad, repositorio o esquema). *Flujo de producción* es el camino real cableado por router/controlador/servicio/repositorio o por la vista que consume la API. Una suite primitiva nunca se contabiliza como flujo. `No aplica` solo se usa cuando el criterio es DDL y no existe una ruta HTTP que lo ejecute.

| EARS | Regla verificada | Primitiva (aislamiento) | Flujo de producción (cableado) | Aserción de integración |
| :--- | :--- | :--- | :--- | :--- |
| **01.1** | Tipos `#56`–`#61`, Tablas 55–58, índices únicos parciales, `prevent_hard_delete()` e inmutabilidad por etapas | `PostgresUsageWearSchemaTest` **44/44** (convergencia, tablas, ENUM, índices y triggers); `UsageWearDomainModelsTest` **123/123** | **No aplica al DDL**: el esquema no se ejecuta por HTTP. La inmutabilidad y `VOIDED` se recorren en `UsageWearApiTest` y `UsageWearConstitutionalTest` | `PostgresUsageWearSchemaTest` 44/44; `UsageWearConstitutionalTest` 20/20 |
| **01.2** | Inicialización segura de estados y catálogo semilla idempotente | `PostgresUsageWearSchemaTest` 44/44; `PdoUsageWearRepositoryTest` 67/67 | `UsageWearApiTest` 63/63 (alta de regla e inicialización de estados) | `UsageWearApiTest` 63/63 |
| **02.1** | CRUD de reglas con baja lógica, normalización de modelo/componente y conflicto `409` | `UsageWearValidatorTest` 70/70; `PdoUsageWearRepositoryTest` 67/67; `UsageWearReadingAndRuleServiceTest` 98/98 | `UsageWearApiTest` 63/63; `coordinator_usage_wear_tab.test.mjs` 39/39 | `UsageWearApiTest` 63/63; `coordinator_usage_wear_tab.test.mjs` 39/39 |
| **02.2** | Captura manual en unidades, anulación `VOIDED` y carrera de reseteo | `UsageWearValidatorTest` 70/70; `PdoUsageWearRepositoryTest` 67/67 | `UsageWearApiTest` 63/63 (incluye anulación `VOIDED` y replay); `UsageWearConcurrencyTest` 11/11; `coordinator_usage_wear_tab.test.mjs` 39/39 | `UsageWearApiTest` 63/63; `UsageWearConcurrencyTest` 11/11 |
| **03.1** | Ingesta automática desde `.dex` M39 (Prioridad 1) y absorción sin doble conteo | `UsageWearIntegrationsTest` 12/12; `UsageCycleAndStageEvaluatorTest` 57/57; `UsageWearReadingAndRuleServiceTest` 98/98 | La importación `.dex` real se certifica en `DexAuditApiTest` (M39); el enlace y la consolidación se recorren en `UsageWearIntegrationsTest` y `UsageWearApiTest` | `UsageWearIntegrationsTest` 12/12; `DexAuditApiTest` (M39) |
| **03.2** | Respaldo automático M34 solo `UNIT` y regla anti-doble-conteo | `UsageWearIntegrationsTest` 12/12; `PdoUsageWearRepositoryTest` 67/67 | `UsageWearApiTest` 63/63 (captura del Técnico y del Reponedor); `technician_usage_wear_ui.test.mjs` 24/24 | `UsageWearApiTest` 63/63; `technician_usage_wear_ui.test.mjs` 24/24 |
| **04.1** | Etapa `wear_alert_stage` y criterio «lo primero que venza» (`cycles` o `days_since_reset`) | `UsageCycleAndStageEvaluatorTest` 57/57; `UsageWearValidatorTest` 70/70 | `UsageWearApiTest` 63/63 (KPIs y ficha de máquina); `coordinator_usage_wear_tab.test.mjs` 39/39 | `UsageWearApiTest` 63/63; `coordinator_usage_wear_tab.test.mjs` 39/39 |
| **04.2** | Disparo, anexión a orden abierta, cancelación manual y convivencia con M05 | `UsageWearOrderAndConsoleServiceTest` 69/69; `PdoUsageWearRepositoryTest` 67/67; `UsageWearConcurrencyTest` 11/11 | `UsageWearApiTest` 63/63; `technician_usage_wear_ui.test.mjs` 24/24; `coordinator_usage_wear_tab.test.mjs` 39/39 | `UsageWearApiTest` 63/63; `technician_usage_wear_ui.test.mjs` 24/24 |
| **05.1** | Bloqueo sanitario en `QUARANTINE`/`TEMPERATURE_COLD`, badge de stock y opacidad de costes | `UsageWearIntegrationsTest` 12/12; `UsageWearConstitutionalTest` 20/20 | `UsageWearApiTest` 63/63; `technician_usage_wear_ui.test.mjs` 24/24 | `UsageWearApiTest` 63/63; `UsageWearConstitutionalTest` 20/20 |
| **05.2** | Dictamen obligatorio por componente pendiente y cierre `COMPLETED` sin resultado sanitario | `UsageWearOrderAndConsoleServiceTest` 69/69; `PdoUsageWearRepositoryTest` 67/67 | `UsageWearApiTest` 63/63; `technician_usage_wear_ui.test.mjs` 24/24 | `UsageWearApiTest` 63/63; `technician_usage_wear_ui.test.mjs` 24/24 |
| **05.3** | Reseteo manual auditado con motivo real y `409` en precondiciones | `UsageWearValidatorTest` 70/70; `UsageWearOrderAndConsoleServiceTest` 69/69 | `UsageWearApiTest` 63/63; `coordinator_usage_wear_tab.test.mjs` 39/39 | `UsageWearApiTest` 63/63; `coordinator_usage_wear_tab.test.mjs` 39/39 |
| **06.1** | Cola FIFO `IndexedDB`, validación local e idempotencia `client_mutation_id` | `usage_wear_offline_queue.test.mjs` 27/27 | `technician_usage_wear_ui.test.mjs` 24/24; `restocker_route_view.test.mjs` (captura opcional y replay) | `usage_wear_offline_queue.test.mjs` 27/27; `technician_usage_wear_ui.test.mjs` 24/24 |
| **07.1** | Consola de Coordinación con KPIs, filtros, ficha, historial y emisión manual | `UsageWearOrderAndConsoleServiceTest` 69/69; `coordinator_usage_wear_tab.test.mjs` 39/39 | `UsageWearApiTest` 63/63; `UsageWearLayoutBrowserTest` 33/33 en Chromium real | `UsageWearApiTest` 63/63; `UsageWearLayoutBrowserTest` 33/33 |
| **07.2** | Exportación CSV UTF-8 BOM neutralizada contra fórmulas | `UsageWearValidatorTest` 70/70; `UsageWearOrderAndConsoleServiceTest` 69/69 | `UsageWearApiTest` 63/63; `coordinator_usage_wear_tab.test.mjs` 39/39 | `UsageWearApiTest` 63/63; `coordinator_usage_wear_tab.test.mjs` 39/39 |
| **08.1** | Proyecciones cerradas por rol y opacidad absoluta en Sede/QR/A4 | `UsageWearDomainModelsTest` 123/123; `UsageWearValidatorTest` 70/70 | `UsageWearApiTest` 63/63; `UsageWearConstitutionalTest` 20/20; `coordinator_usage_wear_tab.test.mjs` 39/39 | `UsageWearApiTest` 63/63; `UsageWearConstitutionalTest` 20/20 |

**Regla de lectura.** Las celdas de *flujo* solo citan suites que atraviesan el router/controlador/servicio/repositorio o la vista real. `PostgresUsageWearSchemaTest`, `UsageWearDomainModelsTest`, `UsageCycleAndStageEvaluatorTest`, `UsageWearValidatorTest`, `UsageWearReadingAndRuleServiceTest`, `UsageWearOrderAndConsoleServiceTest`, `UsageWearIntegrationsTest` y `PdoUsageWearRepositoryTest` son primitivas y no se usan para declarar un flujo. En `03.1` la importación `.dex` real se certifica en el módulo 39 (`DexAuditApiTest`) y el módulo 40 cubre su enlace y consolidación en `UsageWearIntegrationsTest`; no se duplica la suite del M39. La reestructuración original no añadió suites; la evidencia de `RNF-01` incorpora `UsageWearPerformanceTest`, por lo que el recuento vigente es **16 suites / 777 aserciones**.

### 1.1. Implementación por requisito

| Requisito | Implementación |
| :--- | :--- |
| **RF-01** | `036_usage_based_preventive_maintenance.sql`, `supabase_init.sql`, `supabase_seeds.sql`, `SeedRunner`, `PostgresFixtureBuilder`, `TestDataCleaner` |
| **RF-02** | `WearComponentRuleService`, `PdoUsageWearRuleRepository`, `UsageWearValidator`, `CoordinatorUsageWearController`, `CoordinatorUsageWearSubTab.js` |
| **RF-03** | `MachineUsageReadingService`, `UsageCycleDeltaCalculator`, `PdoMachineUsageReadingRepository`, `UsageWearReadingIntegrator`, `MachineDexAuditService`, `MachineRestockVisitService` |
| **RF-04** | `WearStageEvaluator`, `UsageWearEvaluationService`, `UsageWearOrderService`, `PdoMachineComponentWearRepository`, `PdoUsageWearGateway`, `PdoPreventiveOrderRepository` |
| **RF-05** | `UsageWearValidator`, `PreventiveChecklistEvaluationService`, `PdoUsageWearGateway`, `UsageWearConstitutionalTest` |
| **RF-06** | `UsageWearOfflineQueue.js`, `public/sw.js` (`vendguard-app-shell-v35`), `TechnicianPreventiveRouteTab.js`, `TechnicianRouteView.js`, `RestockerRouteView.js` |
| **RF-07** | `UsageWearConsoleService`, `CoordinatorUsageWearController`, `CoordinatorUsageWearSubTab.js`, `api.js` |

**Clasificación de suites:** son primitivas `PostgresUsageWearSchemaTest`, `UsageWearDomainModelsTest`, `UsageCycleAndStageEvaluatorTest`, `UsageWearValidatorTest`, `UsageWearReadingAndRuleServiceTest`, `UsageWearOrderAndConsoleServiceTest`, `UsageWearIntegrationsTest` y `PdoUsageWearRepositoryTest`. Son flujo o superficie `UsageWearApiTest`, `UsageWearPerformanceTest` (medición HTTP de las rutas de consola y móvil), `UsageWearConstitutionalTest`, `UsageWearConcurrencyTest` (servicio concurrente, no HTTP), `UsageWearLayoutBrowserTest`, `usage_wear_offline_queue.test.mjs`, `technician_usage_wear_ui.test.mjs` y `coordinator_usage_wear_tab.test.mjs`. Las demás filas de regresión no acreditan EARS por sí solas.

### 1.2. Mapa de suites propias y regresiones directas

| Suite | Ruta | Recuento |
| :--- | :--- | ---: |
| `PostgresUsageWearSchemaTest` | [`tests/integration/PostgresUsageWearSchemaTest.php`](../../tests/integration/PostgresUsageWearSchemaTest.php) | 44/44 |
| `UsageWearDomainModelsTest` | [`tests/unit/UsageWearDomainModelsTest.php`](../../tests/unit/UsageWearDomainModelsTest.php) | 123/123 |
| `UsageCycleAndStageEvaluatorTest` | [`tests/unit/UsageCycleAndStageEvaluatorTest.php`](../../tests/unit/UsageCycleAndStageEvaluatorTest.php) | 57/57 |
| `UsageWearValidatorTest` | [`tests/unit/UsageWearValidatorTest.php`](../../tests/unit/UsageWearValidatorTest.php) | 70/70 |
| `PdoUsageWearRepositoryTest` | [`tests/integration/PdoUsageWearRepositoryTest.php`](../../tests/integration/PdoUsageWearRepositoryTest.php) | 67/67 |
| `UsageWearReadingAndRuleServiceTest` | [`tests/unit/UsageWearReadingAndRuleServiceTest.php`](../../tests/unit/UsageWearReadingAndRuleServiceTest.php) | 98/98 |
| `UsageWearOrderAndConsoleServiceTest` | [`tests/unit/UsageWearOrderAndConsoleServiceTest.php`](../../tests/unit/UsageWearOrderAndConsoleServiceTest.php) | 69/69 |
| `UsageWearIntegrationsTest` | [`tests/unit/UsageWearIntegrationsTest.php`](../../tests/unit/UsageWearIntegrationsTest.php) | 12/12 |
| `UsageWearApiTest` | [`tests/integration/UsageWearApiTest.php`](../../tests/integration/UsageWearApiTest.php) | 63/63 · incluye M05/M14/M34/M39 por HTTP |
| `UsageWearPerformanceTest` | [`tests/integration/UsageWearPerformanceTest.php`](../../tests/integration/UsageWearPerformanceTest.php) | 20/20 · 40 máquinas × 4 componentes; 5 rutas, 20 muestras y p95 < 250 ms |
| `UsageWearConstitutionalTest` | [`tests/integration/UsageWearConstitutionalTest.php`](../../tests/integration/UsageWearConstitutionalTest.php) | 20/20 |
| `UsageWearConcurrencyTest` | [`tests/integration/UsageWearConcurrencyTest.php`](../../tests/integration/UsageWearConcurrencyTest.php) | 11/11 |
| `usage_wear_offline_queue.test.mjs` | [`tests/unit/usage_wear_offline_queue.test.mjs`](../../tests/unit/usage_wear_offline_queue.test.mjs) | 27/27 |
| `technician_usage_wear_ui.test.mjs` | [`tests/frontend/technician_usage_wear_ui.test.mjs`](../../tests/frontend/technician_usage_wear_ui.test.mjs) | 24/24 |
| `coordinator_usage_wear_tab.test.mjs` | [`tests/frontend/coordinator_usage_wear_tab.test.mjs`](../../tests/frontend/coordinator_usage_wear_tab.test.mjs) | 39/39 |
| `UsageWearLayoutBrowserTest` | [`tests/integration/UsageWearLayoutBrowserTest.php`](../../tests/integration/UsageWearLayoutBrowserTest.php) | 33/33 · Chromium real `360 × 800` y `1440 × 900` |
| **Total propio** | **16 suites** | **777/777** |
| `PostgresSchemaTest` | [`tests/integration/PostgresSchemaTest.php`](../../tests/integration/PostgresSchemaTest.php) | Convergencia de 58 tablas y 61 ENUM |
| `PostgresConstitutionalTest` | [`tests/integration/PostgresConstitutionalTest.php`](../../tests/integration/PostgresConstitutionalTest.php) | Disparadores y guardas constitucionales |
| `PostgresRestockRoutePlannerSchemaTest` | [`tests/integration/PostgresRestockRoutePlannerSchemaTest.php`](../../tests/integration/PostgresRestockRoutePlannerSchemaTest.php) | 58 tablas |
| `PostgresRestockerSatSynergySchemaTest` | [`tests/integration/PostgresRestockerSatSynergySchemaTest.php`](../../tests/integration/PostgresRestockerSatSynergySchemaTest.php) | 58 tablas |
| `RestockingBiConstitutionalTest` | [`tests/integration/RestockingBiConstitutionalTest.php`](../../tests/integration/RestockingBiConstitutionalTest.php) | 38/38 · 58 tablas, 61 ENUM, 71 columnas ENUM y 36 migraciones |
| `NotificationOutboxEnqueueIntegrationTest` | [`tests/integration/NotificationOutboxEnqueueIntegrationTest.php`](../../tests/integration/NotificationOutboxEnqueueIntegrationTest.php) | 25 plantillas del outbox |
| `NotificationDispatcherAndSlaSweepTest` | [`tests/integration/NotificationDispatcherAndSlaSweepTest.php`](../../tests/integration/NotificationDispatcherAndSlaSweepTest.php) | Curva de backoff 60/300/900/3600 s y `FAILED_PERMANENT` |
| `AuditActionCatalogTest` | [`tests/unit/AuditActionCatalogTest.php`](../../tests/unit/AuditActionCatalogTest.php) | 27/27 · catálogo de auditoría y escritores |
| `DesignTokenDebtRatchetTest.mjs` | [`tests/unit/DesignTokenDebtRatchetTest.mjs`](../../tests/unit/DesignTokenDebtRatchetTest.mjs) | Techo de deuda 2.179 tokens |
| `CoordinatorButtonVariantsGuardTest.mjs` | [`tests/unit/CoordinatorButtonVariantsGuardTest.mjs`](../../tests/unit/CoordinatorButtonVariantsGuardTest.mjs) | Sin geometría inline en botones |
| `SchemaConvergenceParityTest` | [`tests/integration/SchemaConvergenceParityTest.php`](../../tests/integration/SchemaConvergenceParityTest.php) | Paridad `036` ↔ `supabase_init.sql` |
| `HarnessClockContractTest` | [`tests/integration/HarnessClockContractTest.php`](../../tests/integration/HarnessClockContractTest.php) | Reloj del arnés y sesión UTC del motor |

---

## 2. Requisitos No Funcionales (`RNF-01`–`RNF-04`)

| RNF | Regla verificada | Evidencia |
| :--- | :--- | :--- |
| **RNF-01** | Bloqueo `FOR UPDATE` por máquina, transacciones cortas, índices `(machine_id, captured_at DESC, id DESC)` y `(machine_id, rule_id)`, y respuesta < 250 ms en consola y endpoints móviles | `PostgresUsageWearSchemaTest` (índices); `UsageWearConcurrencyTest` 1.1–1.4 (carrera de reseteo); `UsageWearApiTest` 3.1–3.3, 5.1–5.15; `UsageWearPerformanceTest` 20/20 (mediana y p95 < 250 ms: overview 27,6/40,0 ms; ficha 85,0/121,0 ms; detalle móvil 8,7/11,3 ms; última lectura 8,8/10,4 ms; captura manual 69,0/82,9 ms); `UsageWearLayoutBrowserTest` 33/33 |
| **RNF-02** | Defensa en profundidad SQL: `CHECK`, disparadores Art. II.2/III.1/III.3 e inmutabilidad | `PostgresUsageWearSchemaTest` 44/44; `UsageWearConstitutionalTest` 5.1–5.2; `PostgresConstitutionalTest` (disparadores y guardas) |
| **RNF-03** | Dogma Vanilla, tokens de diseño y responsividad `360 × 800` / `1440 × 900` | `DesignTokenDebtRatchetTest.mjs` (techo 2.179); `CoordinatorButtonVariantsGuardTest.mjs`; `UsageWearLayoutBrowserTest` 33/33; `coordinator_usage_wear_tab.test.mjs` 39/39 |
| **RNF-04** | Zona horaria `Europe/Madrid`, persistencia `TIMESTAMPTZ`, deriva `+5 min` y JSON UTF-8 | `UsageWearValidatorTest` 3.1–3.8; `HarnessClockContractTest` (reloj UTC del motor); `UsageWearApiTest` 3.4 (futuro `422`); `UsageWearDomainModelsTest` 123/123 |

---

## 3. Decisiones, Cierres de Bordes y Resoluciones QA

| Clave | Regla | Evidencia |
| :--- | :--- | :--- |
| **`D1`** | Contador global de máquina y reglas por modelo con baja lógica | `UsageWearApiTest` 2.2–2.7; `PdoUsageWearRepositoryTest` 1.1–1.9; `coordinator_usage_wear_tab.test.mjs` 2.1–2.4 |
| **`D2`** | Jerarquía `DEX_AUDIT` → `MANUAL_*` → `RESTOCK_ESTIMATED` sin doble conteo | `UsageWearIntegrationsTest` 1.1–3.4; `UsageCycleAndStageEvaluatorTest` 1.1–1.10; `UsageWearApiTest` 3.1–3.3, 6.1–6.7 |
| **`D3`** | `preventive_orders.order_type = 'USAGE_WEAR'` desacoplado de M05 | `UsageWearApiTest` 5.1–5.15; `UsageWearConstitutionalTest` 2.1–2.4; `UsageWearOrderAndConsoleServiceTest` 1.1–1.15 |
| **`D4`** | Disparo dual «lo primero que venza» y agrupación por máquina | `UsageCycleAndStageEvaluatorTest` 2.1–3.9; `UsageWearOrderAndConsoleServiceTest` 1.1–1.15; `UsageWearApiTest` 5.1–5.5 |
| **`D5`** | Reseteo solo en cierre `USAGE_WEAR` o reseteo manual auditado | `UsageWearOrderAndConsoleServiceTest` 2.1–3.8; `UsageWearApiTest` 5.8–5.12; `coordinator_usage_wear_tab.test.mjs` 6.1–6.3 |
| **`D6`** | Segregación Art. V.4 en Sede, QR, A4 y costes | `UsageWearConstitutionalTest` 4.1–4.6; `UsageWearApiTest` 1.1–1.8; `UsageWearDomainModelsTest` 1.1–12.4 |
| **`Q1`** | Respaldo M34 solo `unit_type = 'UNIT'` y `NO_CYCLE_SOURCE` | `UsageWearIntegrationsTest` 3.1–3.4; `UsageWearReadingAndRuleServiceTest` 2.1–2.8 |
| **`Q2`** | Retroceso con reseteo justificado y `out_of_order` | `UsageWearValidatorTest` 2.1–2.16; `UsageWearApiTest` 3.4–3.5; `PdoUsageWearRepositoryTest` 2.1–2.9 |
| **`Q3`** | Escalonamiento anti-bucle y anexión a orden no iniciada | `UsageCycleAndStageEvaluatorTest` 3.1–3.9; `UsageWearOrderAndConsoleServiceTest` 1.1–1.15; `UsageWearApiTest` 5.13–5.15 |
| **`Q4`** | Primacía sanitaria `409` y portabilidad en traslado | `UsageWearConstitutionalTest` 1.1–3.4; `UsageWearIntegrationsTest` 4.1–4.5; `UsageWearApiTest` 1.1–1.8 |
| **`Q5`** | Offline FIFO, `client_mutation_id` y aviso `STANDARD` | `usage_wear_offline_queue.test.mjs` 1.1–3.9; `technician_usage_wear_ui.test.mjs` 5.1–5.3; `NotificationOutboxEnqueueIntegrationTest` (plantilla `USAGE_WEAR_PREVENTIVE_TRIGGERED`) |
| **`Q6`** | Consola operativa y CSV UTF-8 BOM neutralizado | `UsageWearApiTest` 4.8–4.10; `coordinator_usage_wear_tab.test.mjs` 7.1–7.2; `UsageWearLayoutBrowserTest` 33/33 |
| **`QA-1`** | Órdenes `USAGE_WEAR` fuera de KPIs y certificados sanitarios | `UsageWearConstitutionalTest` 2.1–2.4; `UsageWearApiTest` 5.8 |
| **`QA-2`** | Inmutabilidad de lecturas y `VOIDED` manual única | `UsageWearConstitutionalTest` 5.1–5.2; `PdoUsageWearRepositoryTest` 2.6–2.9; `UsageWearApiTest` 3.7–3.9 |
| **`QA-3`** | Sin datos inventados: `UNAVAILABLE`, delta 0 y respaldo solo `UNIT` | `UsageCycleAndStageEvaluatorTest` 1.1–1.10; `UsageWearIntegrationsTest` 1.1–3.4; `UsageWearValidatorTest` 3.1–3.8 |
| **`QA-4`** | Motivos reales `20..500` con tres bloques alfanuméricos | `UsageWearValidatorTest` 4.1–5.6; `UsageWearApiTest` 5.12; `coordinator_usage_wear_tab.test.mjs` 6.2 |
| **`QA-5`** | `order_type <> 'USAGE_WEAR'` en toda vista externa | `UsageWearConstitutionalTest` 4.1–4.6; `UsageWearDomainModelsTest` 12.1–12.4 |

---

## 4. Artículos Constitucionales

| Artículo | Cumplimiento | Evidencia |
| :--- | :--- | :--- |
| **Art. II** (primacía sanitaria) | Órdenes y lecturas bloqueadas en cuarentena/cadena de frío; `result = NULL`; sin tocar `next_sanitary_inspection_due` | `UsageWearConstitutionalTest` 1.1–3.4; `UsageWearIntegrationsTest` 4.1–4.5; `PostgresUsageWearSchemaTest` (triggers) |
| **Art. III** (inviolabilidad) | `prevent_hard_delete()` en Tablas 55–58, baja lógica de reglas y auditoría de toda mutación | `PostgresUsageWearSchemaTest` 44/44; `AuditActionCatalogTest` 27/27; `UsageWearApiTest` 5.11 |
| **Art. IV** (minimalismo) | PHP 8.2+ puro y Vue 3 ESM sin dependencias; 6 ENUM y 4 tablas | `PostgresUsageWearSchemaTest`; `DesignTokenDebtRatchetTest.mjs`; `UsageWearLayoutBrowserTest` |
| **Art. V** (reglas y privacidad) | Motivos reales, perímetros por rol y opacidad de contadores, desgaste y costes | `UsageWearValidatorTest` 4.1–6.6; `UsageWearConstitutionalTest` 4.1–4.6; `UsageWearApiTest` 1.1–1.8 |

---

## 5. Definition of Done (`DoD 1`–`DoD 4`)

| DoD | Criterio | Evidencia |
| :--- | :--- | :--- |
| **DoD 1** | Modelo de datos, dominio y esquema convergente con las Tablas 55–58 y tipos `#56`–`#61` | `PostgresUsageWearSchemaTest` 44/44; `PostgresSchemaTest` (convergencia de 58 tablas y 61 ENUM); `SchemaConvergenceParityTest`; `UsageWearDomainModelsTest` 123/123 |
| **DoD 2** | Motor híbrido, etapas, disparo, dictamen, bloqueo sanitario y auditoría operativos por HTTP | `UsageCycleAndStageEvaluatorTest` 57/57; `UsageWearOrderAndConsoleServiceTest` 69/69; `UsageWearApiTest` 63/63; `UsageWearConstitutionalTest` 20/20; `UsageWearConcurrencyTest` 11/11 |
| **DoD 3** | Consola de Coordinación, flujo móvil, cola Offline y CSV BOM sin desbordes | `coordinator_usage_wear_tab.test.mjs` 39/39; `technician_usage_wear_ui.test.mjs` 24/24; `usage_wear_offline_queue.test.mjs` 27/27; `UsageWearLayoutBrowserTest` 33/33 |
| **DoD 4** | Batería global verde, cifras auditadas y trazabilidad documental cerrada | Batería 2026-12-01: **472 suites · 18.849 aserciones · 0 fallos** (`DocMetricsGuard` coherente); canal `new_engine` 2026-12-02: **90 evaluadas · 90 verdes · 3.094 aserciones · 0 fallos · `exit=0`**; `DexAuditPerformanceTest` 3/3, p95 153,5 ms sobre el motor nativo; esta matriz y `tasks.md`/ODD sincronizados |

---

## 6. Observaciones de cierre

- La batería detectó y se corrigió la deriva real de M40/M37: etiquetas de estado con tokens (`PreventiveLabels.js`), geometría inline retirada del modal de contador (`RestockerRouteView.js`), catálogo de auditoría completo (`AuditActionLabels.js`, 18 acciones `preventive`) y dos plantillas de notificación nuevas en `NotificationMessageRenderer`.
- El techo de deuda de tokens queda en **2.179** (contador medido en 45 ficheros) y así se refleja en `specs/technical/auditoria_arquitectura_triage.md` §6.
- La batería certificó además la deriva de inventario: **58 tablas**, **61 tipos ENUM**, **71 columnas ENUM** y **36 migraciones**; las suites de esquema M36/M37/M39 se sincronizaron con esas cifras.
- `RNF-01` ya no depende solo de la inspección de índices: `UsageWearPerformanceTest` mide el camino HTTP completo sobre 40 máquinas × 4 componentes, con 3 pasadas de calentamiento y 20 muestras por ruta. La primera corrida destapó un N+1 real en el overview (mediana 548,8 ms); el read model por lotes de contextos, estados, reglas y órdenes abiertas lo redujo a 27,6 ms de mediana y 40,0 ms de p95. Las cinco rutas quedan por debajo de 250 ms y la matriz publica mediana/p95, no una impresión subjetiva.
- **Rojo DEX resuelto (2026-12-02):** el p95 de 268,2 ms no era una regresión del importador. El mismo servicio, con el mismo fixture, midió 153–176 ms contra el PostgreSQL nativo y 343,9 ms contra el contenedor TLS; el proxy de usuario de Docker añade ~100 ms por importación (INSERT de 1 MB: 60 ms frente a 12 ms; COPY de 500 líneas: 53–65 ms frente a 5,8 ms), un coste ajeno al camino de importación. La suite declara ahora su propio contrato (`.env.local`) para medir el motor nativo; el resto del canal sigue sobre el banco TLS y el umbral de 250 ms no cambió. Además se corrigió un defecto real del arnés: el generador del payload era O(n²) (~15 s por payload y ~6 min por suite) y calentaba el equipo antes de medir; ahora construye una plantilla y solo sustituye la cabecera. Evidencia: `DexAuditPerformanceTest` 3/3 con p95 153,5 ms y canal completo **90/90 · 3.094 aserciones · 0 fallos**. La suite carga el contrato por sí misma y sale con código 2 si `.env.local` falta o no declara `PG_TEST_DSN`, sin reutilizar el TLS heredado; el aprovisionamiento TLS usa ya el inventario canónico de 59 tablas en sus dos puertas y reescribe `.env.battery` sin intervención manual; el runner, si no queda ninguna suite ejecutable, sale con código 2.
- La base de pruebas se restableció al finalizar (`Semillas intactas`); no quedan residuos de esquemas ni tablas temporales.
