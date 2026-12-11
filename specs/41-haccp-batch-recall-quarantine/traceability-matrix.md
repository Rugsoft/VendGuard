# MATRIZ DE TRAZABILIDAD · MÓDULO 41

**Especificación:** [`spec.md`](spec.md) (v1.2 · `D1`–`D6`, `Q1`–`Q6` y `QA-1`–`QA-9`) · **Plan:** [`plan.md`](plan.md) · **Tareas:** [`tasks.md`](tasks.md) · **ODD:** [`../../odd/tasks/haccp-batch-recall-quarantine.md`](../../odd/tasks/haccp-batch-recall-quarantine.md) · **Espejo funcional:** [`../functional/haccp_batch_recall_quarantine_spec.md`](../functional/haccp_batch_recall_quarantine_spec.md)

**Esquema de referencia canónico:** `RF-01` tipos `#62`–`#67` y Tablas 59–61 · `RF-02` radar doble y activación atómica · `RF-03` retirada unificada y puente M29 · `RF-04` furgonetas, M33 y depuración · `RF-05` bloqueo permanente · `RF-06` ruta M37, M04 y exclusiones · `RF-07` consola, cierre, A4 y CSV · `RF-08` opacidad Art. V.4.

**HEAD de la certificación:** `16816e03` · `style(m41): drop trailing blank line in campaign service test`.

**Corrida de certificación base:** batería global 2026-12-11 · **485 suites · 19.349 aserciones · 0 fallos** (`DocMetricsGuard` coherente) · canal `new_engine` (2026-12-10): **95 evaluadas · 95 verdes · 3.300 aserciones · 0 fallos** (`exit=0`) · `BatchRecallPerformanceTest` **24/24** con **p95 14,2 ms** sobre 60 máquinas, 120 carriles y 20 cargas recientes M34 en PostgreSQL real.

**Ampliación H-41-UI-04 (2026-12-10):** nueva ruta `POST /api/coordinator/batch-recalls/evidence-photo` y aceptación de `/uploads/<hash>.<ext>` en la validación de la retirada `VAN_STOCK`. Suites focalizadas: `BatchRecallApiTest` 54/54, `BatchRecallDomainModelsTest` 65/65, `coordinator_batch_recall_tab.test.mjs` 30/30, `batch_recall_modals.test.mjs` 25/25 y `BatchRecallLayoutBrowserTest` 37/37.

**Ampliaciones H-41-UI-07 a H-41-UI-10 (2026-12-10):** Informe A4 adaptado al ancho móvil (resumen en tarjetas etiquetadas, aviso de desplazamiento y códigos de máquina sin partir), etiqueta del filtro de estado acortada para caber en su control, KPI de furgonetas renombrado para incluir las líneas M33 y copy/formato de distancia de la ruta unificados. Suites focalizadas: `BatchRecallLayoutBrowserTest` 37/37, `batch_recall_modals.test.mjs` 25/25, `coordinator_batch_recall_tab.test.mjs` 30/30 y `restocker_route_view.test.mjs` 279/279.

**Estado:** ✅ Módulo 41 cerrado · **15/15 tareas** (`T-BRC-01` a `T-BRC-15`) · **16 suites propias con 526 aserciones verdes** + regresiones de esquema, servicios, rutas y superficies · **DoD 1–4 cumplidos** · DDL previo intacto · ampliaciones H-41-UI-04 a H-41-UI-10 verificadas en suites focalizadas.

---

## 1. Trazabilidad de Requisitos Funcionales: primitiva vs flujo de producción

**Leyenda.** *Primitiva* es el contrato ejercitado en aislamiento (unidad, repositorio o esquema). *Flujo de producción* es el camino real cableado por router/controlador/servicio/repositorio o por la vista que consume la API. Una suite primitiva nunca se contabiliza como flujo. `No aplica` solo se usa cuando el criterio es DDL y no existe una ruta HTTP que lo ejecute.

| EARS | Regla verificada | Primitiva (aislamiento) | Flujo de producción (cableado) | Aserción de integración |
| :--- | :--- | :--- | :--- | :--- |
| **01.1** | Tipos `#62`–`#67`, extensiones `audit_entity_type`/`notification_template` y `chk_spoilage_records_origin` | `PostgresBatchRecallSchemaTest` **42/42** (convergencia, 61 tablas, 67 ENUM, migración 038 e `init`); `PostgresSchemaTest` (convergencia global) | **No aplica al DDL**: el esquema no se ejecuta por HTTP. Las extensiones de auditoría y outbox se recorren en `BatchRecallCampaignServiceTest` y `BatchRecallConstitutionalTest` | `PostgresBatchRecallSchemaTest` 42/42; `BatchRecallConstitutionalTest` 32/32 |
| **01.2** | Tablas 59–61, índices únicos parciales, `prevent_hard_delete()`, inmutabilidad y guardas de lote en M33/M34 | `PostgresBatchRecallSchemaTest` 42/42; `PdoBatchRecallRepositoryTest` 35/35; `BatchRecallDomainModelsTest` 65/65 | `BatchRecallApiTest` 54/54 (activación, retirada, depuración y `409` de lote); `BatchRecallConstitutionalTest` 32/32 (triggers y guardas) | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32 |
| **02.1** | Validación `SIN-LOTE`, preview *dry-run*, radar `DIRECT_LIVE_SLOT` + `MIXED_RECENT_LOAD`, furgonetas y órdenes M33 | `BatchRecallValidatorAndCalculatorTest` 60/60; `PdoBatchRecallRepositoryTest` 35/35 | `BatchRecallApiTest` 54/54; `BatchRecallPerformanceTest` 24/24 (60 máquinas, 40 directas y 20 mixtas); `coordinator_batch_recall_tab.test.mjs` 30/30 | `BatchRecallApiTest` 54/54; `BatchRecallPerformanceTest` 24/24 |
| **02.2** | Activación atómica, `RET-AAAA-NNNN`, cuarentena, outbox `CRITICAL_SANITARY` y aviso a Sede sanitizado | `BatchRecallCampaignServiceTest` 31/31; `PdoBatchRecallRepositoryTest` 35/35 | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32; `BatchRecallConcurrencyTest` 19/19 | `BatchRecallApiTest` 54/54; `BatchRecallConcurrencyTest` 19/19 |
| **03.1** | Habilitación transversal, guarda `QA-1`, `409 ACTIVE_BATCH_RECALL_PENDING` y `C1` solo `L2_SAT` | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallCampaignServiceTest` 31/31 | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32 |
| **03.2** | Retirada unificada multi-campaña, Acta M29 `BATCH_RECALL`, vaciado `Q3=A`, ajuste `QA-4` y A4 `QA-6` | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallValidatorAndCalculatorTest` 60/60 | `BatchRecallApiTest` 54/54; `BatchRecallM29M33M34IntegrationsTest` 12/12; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 | `BatchRecallApiTest` 54/54; `BatchRecallM29M33M34IntegrationsTest` 12/12 |
| **04.1** | Retirada `VAN_STOCK` por Reponedor o Coordinación con `executor_user_id`, evidencia `/uploads/`, liquidación M33 con `recalled_in_route_qty` y pérdida solo en Coordinación | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallDomainModelsTest` 65/65; `BatchRecallValidatorAndCalculatorTest` 60/60 | `BatchRecallApiTest` 54/54; `BatchRecallM29M33M34IntegrationsTest` 12/12; `BatchRecallCrossModuleIntegrationsTest` 11/11; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23; `coordinator_batch_recall_tab.test.mjs` 30/30 | `BatchRecallApiTest` 54/54; `BatchRecallM29M33M34IntegrationsTest` 12/12 |
| **04.2** | Depuración puntual M33 `Q2=A`, cancelación de orden vacía y `409 RECALLED_BATCH_FORBIDDEN` | `BatchRecallExecutionServiceTest` 26/26 | `BatchRecallApiTest` 54/54; `BatchRecallCrossModuleIntegrationsTest` 11/11; `coordinator_batch_recall_tab.test.mjs` 30/30 | `BatchRecallApiTest` 54/54; `BatchRecallCrossModuleIntegrationsTest` 11/11 |
| **05.1** | Bloqueo permanente `ACTIVE`/`CLOSED` en M33, M34 y furgoneta | `PostgresBatchRecallSchemaTest` 42/42; `BatchRecallDomainModelsTest` 65/65 | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32; `BatchRecallCrossModuleIntegrationsTest` 11/11 | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32 |
| **05.2** | Operación estrictamente en línea y conflicto offline M24 sin bloquear la cola FIFO | `batch_recall_modals.test.mjs` 25/25 | `restocker_and_technician_batch_recall_ui.test.mjs` 23/23; `BatchRecallConstitutionalTest` 32/32 | `BatchRecallConstitutionalTest` 32/32; `batch_recall_modals.test.mjs` 25/25 |
| **06.1** | `BATCH_RECALL_ALERT` en Bloque 1 M37 sobre `SEASONAL_PAUSE`, `L1_RESTOCKER` y exclusión de huecos M33 | `BatchRecallCrossModuleIntegrationsTest` 11/11; `BatchRecallM29M33M34IntegrationsTest` 12/12 | `BatchRecallApiTest` 54/54; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 | `BatchRecallApiTest` 54/54; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 |
| **06.2** | Bloqueo de traslado M04, reactivación cautelar `QA-9` y exclusiones M38/M40 | `BatchRecallCrossModuleIntegrationsTest` 11/11 | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32 | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32 |
| **07.1** | Consola de 4 KPIs, asistente, tabla, detalle, retirada de furgoneta de Coordinación, cierre y falsa alarma | `BatchRecallCampaignServiceTest` 31/31 | `BatchRecallApiTest` 54/54; `coordinator_batch_recall_tab.test.mjs` 30/30; `BatchRecallLayoutBrowserTest` 37/37 en Chromium real | `BatchRecallApiTest` 54/54; `BatchRecallLayoutBrowserTest` 37/37 |
| **07.2** | Informe Consolidado A4 sin importes y CSV UTF-8 BOM neutralizado | `BatchRecallCampaignServiceTest` 31/31; `BatchRecallValidatorAndCalculatorTest` 60/60 | `BatchRecallApiTest` 54/54; `BatchRecallPerformanceTest` 24/24; `coordinator_batch_recall_tab.test.mjs` 30/30 | `BatchRecallApiTest` 54/54; `BatchRecallPerformanceTest` 24/24 |
| **08.1** | Proyecciones cerradas por rol y opacidad absoluta en Sede/QR/A4 | `BatchRecallDomainModelsTest` 65/65; `BatchRecallValidatorAndCalculatorTest` 60/60 | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32 |

**Regla de lectura.** Las celdas de *flujo* solo citan suites que atraviesan el router/controlador/servicio/repositorio o la vista real. `PostgresBatchRecallSchemaTest`, `BatchRecallDomainModelsTest`, `BatchRecallValidatorAndCalculatorTest`, `PdoBatchRecallRepositoryTest`, `BatchRecallCampaignServiceTest` y `BatchRecallExecutionServiceTest` son primitivas y no se usan para declarar un flujo. `BatchRecallConcurrencyTest` certifica el servicio bajo procesos reales, no una ruta HTTP; su evidencia complementa la activación y la retirada del flujo.

### 1.1. Implementación por requisito

| Requisito | Implementación |
| :--- | :--- |
| **RF-01** | `038_haccp_batch_recall_quarantine.sql`, `supabase_init.sql`, `supabase_seeds.sql`, `SeedRunner`, `PostgresFixtureBuilder`, `TestDataCleaner` |
| **RF-02** | `BatchRecallCampaignService`, `PdoBatchRecallGateway`, `PdoBatchRecallCampaignRepository`, `PdoBatchRecallTargetRepository`, `CoordinatorBatchRecallController`, `CoordinatorBatchRecallSubTab.js` |
| **RF-03** | `BatchRecallExecutionService`, `SanitarySpoilageService`, `RestockerRouteController`, `TechnicianController`, `BatchRecallExecutionModal.js`, `RestockerRouteView.js`, `TechnicianRouteView.js` |
| **RF-04** | `BatchRecallExecutionService`, `BatchRecallVanTarget`, `ProductLoadingOrderService`, `CoordinatorBatchRecallController`, `LocalFileUploader`, `BatchRecallExecutionModal.js`, `CoordinatorBatchRecallSubTab.js`, `CoordinatorProductLoadingTab.js` |
| **RF-05** | Triggers `enforce_no_recalled_batch_*`, `MachineRestockVisitService`, `ProductLoadingOrderService`, `BatchRecallExecutionModal.js` |
| **RF-06** | `RestockRoutePlannerService`, `MachineService` (M04), `PdoRestockingBiAnalyticsRepository`, `MachineRestockVisitService` (M40), `RestockerRouteView.js`, `TechnicianRouteView.js` |
| **RF-07** | `CoordinatorBatchRecallController`, `BatchRecallCampaignService`, `CoordinatorBatchRecallSubTab.js`, `BatchRecallExecutionModal.js`, `BatchRecallReportModal.js`, `api.js`, `sw.js` (`v38`) |
| **RF-08** | Proyecciones de `BatchRecallCampaign`, `BatchRecallMachineTarget`, `BatchRecallVanTarget`, `SanitarySpoilageService`, `CoordinatorBatchRecallController` |

**Clasificación de suites:** son primitivas `PostgresBatchRecallSchemaTest`, `BatchRecallDomainModelsTest`, `BatchRecallValidatorAndCalculatorTest`, `PdoBatchRecallRepositoryTest`, `BatchRecallCampaignServiceTest` y `BatchRecallExecutionServiceTest`. Son flujo o superficie `BatchRecallApiTest`, `BatchRecallPerformanceTest` (medición HTTP del radar y la consola), `BatchRecallConstitutionalTest`, `BatchRecallConcurrencyTest` (servicio concurrente, no HTTP), `BatchRecallLayoutBrowserTest`, `batch_recall_modals.test.mjs`, `restocker_and_technician_batch_recall_ui.test.mjs` y `coordinator_batch_recall_tab.test.mjs`. `BatchRecallM29M33M34IntegrationsTest` y `BatchRecallCrossModuleIntegrationsTest` ejercitan los servicios reales contra PostgreSQL y las guardas de módulos vecinos.

### 1.2. Mapa de suites propias y regresiones directas

| Suite | Ruta | Recuento |
| :--- | :--- | ---: |
| `PostgresBatchRecallSchemaTest` | [`tests/integration/PostgresBatchRecallSchemaTest.php`](../../tests/integration/PostgresBatchRecallSchemaTest.php) | 42/42 |
| `BatchRecallDomainModelsTest` | [`tests/unit/BatchRecallDomainModelsTest.php`](../../tests/unit/BatchRecallDomainModelsTest.php) | 65/65 |
| `BatchRecallValidatorAndCalculatorTest` | [`tests/unit/BatchRecallValidatorAndCalculatorTest.php`](../../tests/unit/BatchRecallValidatorAndCalculatorTest.php) | 60/60 |
| `PdoBatchRecallRepositoryTest` | [`tests/integration/PdoBatchRecallRepositoryTest.php`](../../tests/integration/PdoBatchRecallRepositoryTest.php) | 35/35 |
| `BatchRecallCampaignServiceTest` | [`tests/unit/BatchRecallCampaignServiceTest.php`](../../tests/unit/BatchRecallCampaignServiceTest.php) | 31/31 |
| `BatchRecallExecutionServiceTest` | [`tests/unit/BatchRecallExecutionServiceTest.php`](../../tests/unit/BatchRecallExecutionServiceTest.php) | 26/26 |
| `BatchRecallM29M33M34IntegrationsTest` | [`tests/integration/BatchRecallM29M33M34IntegrationsTest.php`](../../tests/integration/BatchRecallM29M33M34IntegrationsTest.php) | 12/12 |
| `BatchRecallCrossModuleIntegrationsTest` | [`tests/integration/BatchRecallCrossModuleIntegrationsTest.php`](../../tests/integration/BatchRecallCrossModuleIntegrationsTest.php) | 11/11 |
| `BatchRecallApiTest` | [`tests/integration/BatchRecallApiTest.php`](../../tests/integration/BatchRecallApiTest.php) | 54/54 · 12 rutas de Coordinación + 4 móviles + M29/M04 |
| `BatchRecallConstitutionalTest` | [`tests/integration/BatchRecallConstitutionalTest.php`](../../tests/integration/BatchRecallConstitutionalTest.php) | 32/32 |
| `BatchRecallConcurrencyTest` | [`tests/integration/BatchRecallConcurrencyTest.php`](../../tests/integration/BatchRecallConcurrencyTest.php) | 19/19 · 4 carreras multiproceso |
| `BatchRecallPerformanceTest` | [`tests/integration/BatchRecallPerformanceTest.php`](../../tests/integration/BatchRecallPerformanceTest.php) | 24/24 · 5 rutas, 20 muestras y p95 < 250 ms |
| `batch_recall_modals.test.mjs` | [`tests/frontend/batch_recall_modals.test.mjs`](../../tests/frontend/batch_recall_modals.test.mjs) | 25/25 |
| `restocker_and_technician_batch_recall_ui.test.mjs` | [`tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs`](../../tests/frontend/restocker_and_technician_batch_recall_ui.test.mjs) | 23/23 |
| `coordinator_batch_recall_tab.test.mjs` | [`tests/frontend/coordinator_batch_recall_tab.test.mjs`](../../tests/frontend/coordinator_batch_recall_tab.test.mjs) | 30/30 |
| `BatchRecallLayoutBrowserTest` | [`tests/integration/BatchRecallLayoutBrowserTest.php`](../../tests/integration/BatchRecallLayoutBrowserTest.php) | 37/37 · Chromium real `360 × 800` y `1440 × 900` |
| **Total propio** | **16 suites** | **526/526** |
| `PostgresSchemaTest` | [`tests/integration/PostgresSchemaTest.php`](../../tests/integration/PostgresSchemaTest.php) | Convergencia de 61 tablas y 67 ENUM |
| `PostgresConstitutionalTest` | [`tests/integration/PostgresConstitutionalTest.php`](../../tests/integration/PostgresConstitutionalTest.php) | Disparadores y guardas constitucionales |
| `PostgresRestockVisitSchemaTest` | [`tests/integration/PostgresRestockVisitSchemaTest.php`](../../tests/integration/PostgresRestockVisitSchemaTest.php) | 61 tablas y guardas M34 |
| `RestockingBiConstitutionalTest` | [`tests/integration/RestockingBiConstitutionalTest.php`](../../tests/integration/RestockingBiConstitutionalTest.php) | 61 tablas, 67 ENUM y 38 migraciones |
| `NotificationOutboxEnqueueIntegrationTest` | [`tests/integration/NotificationOutboxEnqueueIntegrationTest.php`](../../tests/integration/NotificationOutboxEnqueueIntegrationTest.php) | Plantillas `BATCH_RECALL_INTERNAL_ALERT` y `BATCH_RECALL_SITE_QUARANTINE_NOTICE` |
| `AuditActionCatalogTest` | [`tests/unit/AuditActionCatalogTest.php`](../../tests/unit/AuditActionCatalogTest.php) | Las seis acciones M41 tienen etiqueta y filtro en el visor |
| `DesignTokenDebtRatchetTest.mjs` | [`tests/unit/DesignTokenDebtRatchetTest.mjs`](../../tests/unit/DesignTokenDebtRatchetTest.mjs) | Techo de deuda de tokens |
| `CoordinatorButtonVariantsGuardTest.mjs` | [`tests/unit/CoordinatorButtonVariantsGuardTest.mjs`](../../tests/unit/CoordinatorButtonVariantsGuardTest.mjs) | Sin geometría inline en botones |
| `SchemaConvergenceParityTest` | [`tests/integration/SchemaConvergenceParityTest.php`](../../tests/integration/SchemaConvergenceParityTest.php) | Paridad `038` ↔ `supabase_init.sql` |
| `HarnessClockContractTest` | [`tests/integration/HarnessClockContractTest.php`](../../tests/integration/HarnessClockContractTest.php) | Reloj del arnés y sesión UTC del motor |

### 1.3. Ampliación H-41-UI-04 · evidencia de Coordinación

| Elemento | Declaración | Evidencia |
| :--- | :--- | :--- |
| **Ruta de evidencia** | `POST /api/coordinator/batch-recalls/evidence-photo`, exclusiva de `COORDINATOR`, recibe `multipart/form-data` y valida 5 MB y MIME real antes de guardar. | `BatchRecallApiTest` 54/54 (subida real de PNG y rechazo `400 NO_FILE_PROVIDED`). |
| **Validación de la foto** | `BatchRecallVanTarget::assertPhoto()` acepta URL `http(s)` o la ruta interna `/uploads/<32 hex>.(jpg, jpeg, png o webp)` que devuelve `LocalFileUploader`; rechaza rutas arbitrarias. | `BatchRecallDomainModelsTest` 65/65. |
| **Acción en la consola** | La fila `VAN_STOCK` pendiente muestra «🚨 Retirar furgoneta»; el modal se abre en modo `van` con el Reponedor titular como `executor_user_id` y uploader propio de Coordinación. | `coordinator_batch_recall_tab.test.mjs` 30/30; `batch_recall_modals.test.mjs` 25/25. |
| **Flujo completo** | La integración sube un PNG real, ejecuta la furgoneta como Coordinación y verifica en respuesta y base `RESOLVED`, `executed_by`, `registered_by` y stock a cero. | `BatchRecallApiTest` 54/54; `BatchRecallLayoutBrowserTest` 37/37 en Chromium real. |

---

## 2. Requisitos No Funcionales (`RNF-01`–`RNF-04`)

| RNF | Regla verificada | Evidencia |
| :--- | :--- | :--- |
| **RNF-01** | Bloqueos `FOR UPDATE` ordenados por `id ASC`, transacciones cortas sin I/O externo, índices dedicados y respuesta < 250 ms en radar y consola | `BatchRecallPerformanceTest` 24/24 (preview 13,9/15,1 ms; listado 4,2/4,6 ms; detalle 9,8/10,3 ms; A4 9,6/11,0 ms; CSV 10,2/10,8 ms; mediana/p95); `BatchRecallConcurrencyTest` 19/19 sin deadlocks; `PostgresBatchRecallSchemaTest` 42/42 (índices) |
| **RNF-02** | Defensa en profundidad SQL: `CHECK`, `prevent_hard_delete()`, inmutabilidad por etapas y guardas de lote | `PostgresBatchRecallSchemaTest` 42/42; `BatchRecallConstitutionalTest` 32/32; `PdoBatchRecallRepositoryTest` 35/35 |
| **RNF-03** | Dogma Vanilla, tokens de diseño y responsividad `360 × 800` / `1440 × 900` | `BatchRecallLayoutBrowserTest` 37/37 (`documentScrollWidth <= innerWidth`, `offenders=0`, A4 sin recortes); `coordinator_batch_recall_tab.test.mjs` 30/30; `DesignTokenDebtRatchetTest.mjs`; `CoordinatorButtonVariantsGuardTest.mjs` |
| **RNF-04** | Zona horaria `Europe/Madrid`, `TIMESTAMPTZ`, numeración `RET-AAAA-NNNN` y JSON/CSV UTF-8 | `BatchRecallCampaignServiceTest` 31/31; `BatchRecallApiTest` 54/54 (CSV BOM y cabeceras); `BatchRecallConcurrencyTest` 19/19 (numeración consecutiva sin colisiones); `HarnessClockContractTest` |

---

## 3. Decisiones, Cierres de Bordes y Resoluciones QA

| Clave | Regla | Evidencia |
| :--- | :--- | :--- |
| **`D1`** | Tablas 59–61 con snapshots inmutables y trazabilidad APPCC | `PostgresBatchRecallSchemaTest` 42/42; `PdoBatchRecallRepositoryTest` 35/35; `BatchRecallDomainModelsTest` 65/65 |
| **`D2`** | Radar doble `DIRECT_LIVE_SLOT` + `MIXED_RECENT_LOAD` posterior al último `qty_after = 0` | `PdoBatchRecallRepositoryTest` 35/35; `BatchRecallPerformanceTest` 24/24; `BatchRecallApiTest` 54/54 |
| **`D3`** | Bloqueo global permanente del lote y liberación solo por campaña `CANCELLED` | `PostgresBatchRecallSchemaTest` 42/42; `BatchRecallCrossModuleIntegrationsTest` 11/11; `BatchRecallConstitutionalTest` 32/32 |
| **`D4`** | Retirada de furgoneta por Reponedor o Coordinación y depuración puntual M33 sin anular el resto de la carga | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallDomainModelsTest` 65/65; `BatchRecallApiTest` 54/54; `coordinator_batch_recall_tab.test.mjs` 30/30 |
| **`D5`** | Activación atómica con cuarentena y outbox `CRITICAL_SANITARY` | `BatchRecallCampaignServiceTest` 31/31; `BatchRecallConcurrencyTest` 19/19; `BatchRecallApiTest` 54/54 |
| **`D6`** | Consola de Coordinación, A4 y CSV con opacidad económica | `BatchRecallApiTest` 54/54; `BatchRecallConstitutionalTest` 32/32; `BatchRecallLayoutBrowserTest` 37/37 |
| **`Q1=A`** | Retirada unificada multi-campaña con `campaign_allocations[]` | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallApiTest` 54/54; `batch_recall_modals.test.mjs` 25/25 |
| **`Q2=A`** | Depuración puntual de la línea retirada y cancelación de la orden vacía | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallApiTest` 54/54; `BatchRecallM29M33M34IntegrationsTest` 12/12 |
| **`Q3=A`** | Vaciado total de los carriles detectados en la retirada | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallConstitutionalTest` 32/32 |
| **`Q4=A`** | Prioridad en M37 sobre pausa estacional y bloqueo de traslado M04 | `BatchRecallCrossModuleIntegrationsTest` 11/11; `BatchRecallConstitutionalTest` 32/32; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 |
| **`Q5=A`** | Exclusión de actas `BATCH_RECALL` en los KPIs térmicos de M38 | `BatchRecallCrossModuleIntegrationsTest` 11/11; `BatchRecallConstitutionalTest` 32/32 |
| **`Q6=A`** | Cerrojo `C1` solo para averías `L2_SAT` y respaldo SAT | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallApiTest` 54/54; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 |
| **`QA-1`** | Cuarentena previa ajena: Reponedor bloqueado, Técnico habilitado | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallConstitutionalTest` 32/32; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 |
| **`QA-2`** | Aviso Art. V.4 junto a las notas sanitarias del modal | `batch_recall_modals.test.mjs` 25/25; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 |
| **`QA-3`** | Liquidación M33 sobre saldo vivo 0 con `recalled_in_route_qty` informativo | `BatchRecallM29M33M34IntegrationsTest` 12/12; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 |
| **`QA-4`** | Ajuste contable M29 sincronizado solo en mono-campaña | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallM29M33M34IntegrationsTest` 12/12; `BatchRecallConstitutionalTest` 32/32 |
| **`QA-5`** | Depuración acotada por estado de orden y conservación de la cadena de frío | `BatchRecallExecutionServiceTest` 26/26; `BatchRecallApiTest` 54/54 |
| **`QA-6`** | A4 `BATCH_RECALL` legible por el Reponedor sin importes | `BatchRecallApiTest` 54/54; `BatchRecallM29M33M34IntegrationsTest` 12/12; `BatchRecallConstitutionalTest` 32/32; `restocker_and_technician_batch_recall_ui.test.mjs` 23/23 |
| **`QA-7`** | Outbox determinista, aviso a Sede sanitizado y sin correos extra al anular | `BatchRecallCampaignServiceTest` 31/31; `BatchRecallConstitutionalTest` 32/32 |
| **`QA-8`** | Los carriles retirados no inventan delta en `RESTOCK_ESTIMATED` M40 | `BatchRecallCrossModuleIntegrationsTest` 11/11; `BatchRecallConstitutionalTest` 32/32 |
| **`QA-9`** | Reactivación M04 con cuarentena cautelar y target automático | `BatchRecallCrossModuleIntegrationsTest` 11/11; `BatchRecallConstitutionalTest` 32/32 |

---

## 4. Definition of Done

| DoD | Criterio | Evidencia |
| :--- | :--- | :--- |
| **DoD 1** | Implementación completa de los 8 requisitos funcionales y los 4 no funcionales | 15/15 tareas cerradas; 16 suites propias en verde; `BatchRecallApiTest` cubre las 12 rutas de Coordinación y las 4 móviles |
| **DoD 2** | Trazabilidad y documentación sincronizadas | Este documento, `tasks.md`, ODD `L1`–`L18`, `docs/features_pendientes.md`, `README.md` y `DocMetricsGuard` coherente |
| **DoD 3** | Dogma Vanilla sin dependencias externas | PHP 8.2+ puro, PDO nativo y Vue 3 ESM; `BatchRecallLayoutBrowserTest` en Chromium real |
| **DoD 4** | Cero regresiones y cero residuos | Batería global y canal `new_engine` al 100 %; esquemas de prueba borrados con `CASCADE` (`residuo=null`); `git diff --check` limpio |

---

## 5. Notas y límites de la certificación

1. **Rendimiento local.** Las cifras de `BatchRecallPerformanceTest` se midieron sobre el PostgreSQL 16 local del arnés. No sustituyen una prueba de carga contra el agrupador de producción; el presupuesto de 250 ms queda certificado con margen amplio (peor p95 15,1 ms).
2. **Layout en navegador real.** `BatchRecallLayoutBrowserTest` usa Chromium headless a `360 × 800` y `1440 × 900`. No se probó en un dispositivo físico; la verificación visual final corresponde a la revisión humana.
3. **Costes.** Los importes solo aparecen en las respuestas de `COORDINATOR` y en el CSV. El Informe A4 y las respuestas móviles los omiten; `BatchRecallConstitutionalTest` lo certifica.
4. **Datos de certificación.** Todas las suites propias usan esquemas aislados con `CASCADE`; la batería global restituye el catálogo canónico y no deja sedes ni máquinas fuera del sembrador.
5. **Ampliación H-41-UI-04.** La ruta de evidencia y la validación de `/uploads/` se certificaron con las suites focalizadas de §1.3. La cifra global de la cabecera conserva la corrida base hasta la próxima ejecución completa de la batería.
