# Plan de Implementación Técnica: Alerta y Retirada Sanitaria Transversal de Lotes (`41-haccp-batch-recall-quarantine`)

**Módulo:** `41-haccp-batch-recall-quarantine` (Feature 30 de [`docs/features_pendientes.md`](../../docs/features_pendientes.md))<br>
**Versión:** 1.2 (Alineado con `spec.md` v1.2, Decisiones `D1`–`D6`, Enfoque Técnico 1, Cierres de Bordes `Q1`–`Q6` y Resoluciones QA `QA-1`–`QA-9`)<br>
**Estado:** Plan Técnico v1.2 Listo para Revisión Final del Product Owner antes de iniciar `T-BRC-01`<br>
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)<br>
**Especificación Funcional y Técnica:** [`specs/41-haccp-batch-recall-quarantine/spec.md`](./spec.md) (`v1.2`) · [`specs/functional/haccp_batch_recall_quarantine_spec.md`](../functional/haccp_batch_recall_quarantine_spec.md)

**Ampliación H-41-UI-04 (2026-12-10):** se añade la ruta `POST /api/coordinator/batch-recalls/evidence-photo` para que Coordinación suba la evidencia de una retirada de furgoneta, y la validación de `VAN_STOCK` acepta la ruta interna `/uploads/<hash>.<ext>` además de una URL `http(s)`.

---

## 1. Arquitectura de Módulos y Estructura de Ficheros

La solución se diseña bajo **Clean Architecture** en PHP 8.2+ POO puro (`declare(strict_types=1);`), persistencia única en **PostgreSQL 16+ (`pdo_pgsql`)** y **Vue 3 (ES Modules nativos)** sin *bundlers* ni dependencias externas (**Art. IV**), reutilizando el motor de actas APPCC del Módulo 29 (`sanitary_spoilage_records`), el outbox transaccional M14/M15 (`priority = 'CRITICAL_SANITARY'`), las órdenes de carga/liquidación M33, las visitas in situ M34, la ruta diaria M37 y la bandeja de conflictos Offline PWA M24.

```mermaid
flowchart TD
    subgraph Frontend ["Frontend · Vue 3 ESM (Operación en Línea + M24 Conflictos)"]
        CBRT["CoordinatorBatchRecallSubTab.js + BatchRecallReportModal.js\n(Radar preview, activación RET, depuración M33 Q2, A4 sin costes y CSV BOM)"]
        RRV["RestockerRouteView.js + BatchRecallExecutionModal.js\n(Banner VAN_STOCK, Bloque 1 BATCH_RECALL_ALERT, retirada unificada y A4 QA-6)"]
        TRV["TechnicianRouteView.js + BatchRecallExecutionModal.js\n(Respaldo SAT y actor obligatorio ante cuarentena previa ajena QA-1)"]
        M29UI["CoordinatorSanitarySpoilageTab.js + CoordinatorProductLoadingTab.js\n(Filtro BATCH_RECALL en M29 y badge informativo recalled_in_route_qty en M33 QA-3)"]
    end

    subgraph Presentation ["Presentation Layer · REST API Controllers"]
        CBRC["CoordinatorBatchRecallController.php\n(12 rutas: preview, CRUD/cierre/cancelación, report A4, CSV BOM, execute, evidence-photo y purge-order-item)"]
        RRC["RestockerRouteController.php + TechnicianController.php + SanitarySpoilageController.php\n(pending, execute unificado/furgoneta y lectura A4 acotada para RESTOCKER QA-6)"]
    end

    subgraph Application ["Application Layer · Use Cases & Cross-Module Guards"]
        BCS["BatchRecallCampaignService.php\n(Doble radar, activación atómica, Outbox CRITICAL_SANITARY, cierre, cancelación, A4 y CSV)"]
        BES["BatchRecallExecutionService.php\n(Retirada unificada M29 Q1/Q3/Q6/QA-1, VAN_STOCK QA-3 y purge-order-item Q2/QA-5)"]
        INT["Integraciones Transversales\n(M29 Spoilage, M33 Loading, M34 Restock/Offline, M37 Route, M04 Admin, M38 BI, M40 Wear, M14 Outbox)"]
    end

    subgraph Core ["Core / Domain Layer · PHP 8.2+ Puro"]
        DOM["Enums #62-#67 + Modelos Inmutables\n(BatchRecallCampaign, MachineTarget, VanTarget + AuditEvent + NotificationTemplate)"]
        CALC["BatchRecallImpactCalculator.php\n(Clasificación DIRECT_LIVE_SLOT / MIXED_RECENT_LOAD y cálculo de pérdidas con respaldo 2,50 €)"]
        VAL["BatchRecallValidator.php + Excepciones Tipadas 422/409/403\n(Validación batch_code <> SIN-LOTE, motivos Art. V.1, allocations Q1, techos térmicos, foto Art. V.5)"]
    end

    subgraph Infrastructure ["Infrastructure Layer · PDO PostgreSQL 16+"]
        REPO["PdoBatchRecallCampaignRepository + PdoBatchRecallTargetRepository\nPdoBatchRecallGateway + Repositorios M29/M33/M34/M37/M38/M40"]
        PG[("PostgreSQL 16+\nTablas 59-61 + M29 origin BATCH_RECALL\nTriggers Art. II (bloqueo M33/M34), Art. III.1 y Art. III.3")]
    end

    CBRT --> CBRC
    RRV --> RRC
    TRV --> RRC
    M29UI --> CBRC
    CBRC --> BCS
    CBRC --> BES
    RRC --> BCS
    RRC --> BES
    INT --> BCS
    INT --> BES
    BCS --> CALC
    BCS --> VAL
    BES --> CALC
    BES --> VAL
    BCS --> DOM
    BES --> DOM
    BCS --> REPO
    BES --> REPO
    REPO --> PG
```

### 1.1. Base de Datos, Contratos de Esquema y Semillas (`database/`, `specs/technical/`, `tests/Support/`)

> [!IMPORTANT]
> **Integridad de M29 y defensa frente a `SQLSTATE 55P04` (`Q1`, `QA-4`, `QA-5`):** `sanitary_spoilage_records` (Tabla 40) mantiene intactas `machine_id NOT NULL` y `certificate_code NOT NULL`, ampliando únicamente `chk_spoilage_records_origin` con `'BATCH_RECALL'`. En `038_haccp_batch_recall_quarantine.sql` ningún `CHECK` o función PL/pgSQL referencia como literal los valores añadidos con `ALTER TYPE ... ADD VALUE IF NOT EXISTS` dentro de la misma transacción.

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `database/supabase_migrations/038_haccp_batch_recall_quarantine.sql` | **Crear** | Migración DDL idempotente: crear los **6 tipos nativos `#62`–`#67`** (`batch_recall_campaign_status`, `batch_recall_target_origin`, `batch_recall_machine_target_status`, `batch_recall_van_target_type`, `batch_recall_van_target_status`, `batch_recall_disposal_method`); ampliar `audit_entity_type` (`+'BATCH_RECALL_CAMPAIGN'`, `+'BATCH_RECALL_MACHINE_TARGET'`, `+'BATCH_RECALL_VAN_TARGET'`) y `notification_template` (`+'BATCH_RECALL_INTERNAL_ALERT'`, `+'BATCH_RECALL_SITE_QUARANTINE_NOTICE'`); ampliar `chk_spoilage_records_origin` en Tabla 40 (`+'BATCH_RECALL'`); crear **Tablas 59–61** (`batch_recall_campaigns`, `batch_recall_machine_targets` con `discarded_units_count`/`estimated_loss_eur`, `batch_recall_van_targets`); crear índices parciales (`uq_batch_recall_active_product_batch`, `idx_batch_recall_blocking_lookup`, `uq_batch_recall_van_target_stock`, `uq_batch_recall_van_target_order_item`) y de radar (`idx_machine_restock_visit_items_slot_batch`); crear `CHECK` constitucionales Art. V.1/V.5 y coherencia aritmética; registrar `prevent_hard_delete()`, `enforce_batch_recall_campaign_immutability()`, `enforce_batch_recall_machine_target_immutability()` (con excepción única contable `estimated_loss_eur` en `'RESOLVED'` para `QA-4`), `enforce_batch_recall_van_target_immutability()` y los triggers SQL de bloqueo de lote (`enforce_no_recalled_batch_in_restock_visit()`, `enforce_no_recalled_batch_in_loading_order()` acotado por `QA-5` y `enforce_no_recalled_batch_increase_in_van()`, `SQLSTATE '45000'`). |
| `database/supabase_init.sql` | **Modificar** | Converger 1:1 los tipos `#62`–`#67`, extensiones de enums, modificación de Tabla 40, Tablas 59–61, índices, restricciones y funciones/disparadores (**58 → 61 tablas**, **61 → 67 tipos `ENUM` nativos**). |
| `database/supabase_seeds.sql` y `src/Infrastructure/Database/SeedRunner.php` | **Modificar** | Mantener las máquinas activas demo libres de cuarentenas activas sorpresivas para no romper regresiones de M32–M40, asegurando semillas idempotentes / verificación de convergencia limpia en `SeedRunner`. |
| `specs/technical/database_schema.md` y `specs/technical/schema_correspondence_contract.md` | **Modificar** | Actualizar el inventario oficial de **58 a 61 tablas** y de **61 a 67 tipos `ENUM` nativos** documentando Tablas 59–61 y los triggers del Módulo 41. |
| `tests/Support/PostgresFixtureBuilder.php` y `tests/Support/TestDataCleaner.php` | **Modificar** | Incorporar constructores de fixtures de campañas y targets (`MACHINE`/`VAN_STOCK`/`LOADING_ORDER_ITEM`), y registrar Tablas 59–61 en orden seguro de purga (`batch_recall_van_targets` → `batch_recall_machine_targets` → `batch_recall_campaigns` antes de `sanitary_spoilage_records`, `restocker_van_product_stocks`, `product_loading_order_items` y `vending_products`). |

### 1.2. Capa de Dominio (`src/Core/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Core/Domain/Enum/BatchRecallCampaignStatus.php`, `BatchRecallTargetOrigin.php`, `BatchRecallMachineTargetStatus.php`, `BatchRecallVanTargetType.php`, `BatchRecallVanTargetStatus.php`, `BatchRecallDisposalMethod.php` | **Crear** | Enumerados respaldados de dominio PHP 8.2 alineados 1:1 con los **6 tipos PostgreSQL `#62`–`#67`**, etiquetas en español y predicados de estado bloqueante (`ACTIVE`/`CLOSED` vs. `CANCELLED`). |
| `src/Core/Domain/Model/BatchRecallCampaign.php`, `BatchRecallMachineTarget.php`, `BatchRecallVanTarget.php` | **Crear** | Entidades inmutables con invariantes de estado y proyecciones estrictamente segregadas por rol (**Art. V.4**, ocultando `unit_cost_snapshot_eur` y `estimated_loss_eur` a `RESTOCKER`, `TECHNICIAN` y al Informe A4 sanitario oficial). |
| `src/Core/Service/BatchRecallImpactCalculator.php` | **Crear** | Lógica pura de clasificación de carriles (`DIRECT_LIVE_SLOT` frente a `MIXED_RECENT_LOAD`), deduplicación multi-carril por máquina y cálculo de pérdidas congeladas (`unit_cost_snapshot_eur * units`, con respaldo `2,50 €/ud.` en Acta M29 si `unit_cost_snapshot_eur = 0.00`). |
| `src/Core/Service/BatchRecallValidator.php` | **Crear** | Normalización y validación de `batch_code` (`^[A-Z0-9_-]{2,40}$`, prohibido `'SIN-LOTE'`), motivos reales Art. V.1 (`alert_reason`, `cancel_reason`, `purge_reason`, `sanitary_notes` de `>= 20` chars y $\ge 3$ bloques alfanuméricos), `campaign_allocations[]` (`Q1=A`), fotografía Art. V.5 ($\le 5\text{ MB}$ por magic bytes), techos térmicos por tipología y neutralización anti-inyección CSV. |
| `src/Core/Domain/Exception/BatchRecallValidationException.php`, `BatchRecallConflictException.php`, `BatchRecallForbiddenException.php` | **Crear** | Excepciones tipadas con códigos HTTP y funcionales canónicos (`422`, `409`, `403`). |
| `src/Core/Domain/Model/AuditEvent.php`, `src/Core/Domain/ValueObject/NotificationTemplate.php`, `src/Core/Domain/Model/SanitarySpoilageRecord.php`, `src/Core/Service/SanitarySpoilageValidator.php` | **Modificar** | Incorporar entidades de auditoría (`BATCH_RECALL_CAMPAIGN`, `BATCH_RECALL_MACHINE_TARGET`, `BATCH_RECALL_VAN_TARGET`), plantillas (`BATCH_RECALL_INTERNAL_ALERT`, `BATCH_RECALL_SITE_QUARANTINE_NOTICE`) y el origen `QUARANTINE_ORIGIN_BATCH_RECALL` en M29 permitiendo certificador `RESTOCKER` solo en ese origen (`D1`). |

### 1.3. Capa de Aplicación e Infraestructura (`src/Application/` y `src/Infrastructure/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Core/Domain/Repository/BatchRecallCampaignRepositoryInterface.php`, `BatchRecallTargetRepositoryInterface.php`, `BatchRecallGatewayInterface.php` | **Crear** | Contratos de repositorio de campañas, targets en máquinas/furgonetas y puerta de enlace transaccional (radar doble `DIRECT_LIVE_SLOT` + `MIXED_RECENT_LOAD`, bloqueo ordenado `FOR UPDATE` por `id ASC`, verificación de `L2_SAT` abierta, estado de órdenes M33 y cobertura M31/M37). |
| `src/Infrastructure/Repository/PdoBatchRecallCampaignRepository.php`, `PdoBatchRecallTargetRepository.php`, `PdoBatchRecallGateway.php` | **Crear** | Implementación PDO (`pdo_pgsql`): consulta de doble radar (incluyendo máquinas activas en pausa estacional o sin acceso, `Q4=A`), reserva de `RET-AAAA-NNNN` con `pg_advisory_xact_lock` y reintento acotado `23505`, bloqueos `FOR UPDATE` ordenados por `id ASC`, inserción y actualización por etapas de campañas/targets, vaciado atómico de carriles (`Q3=A`), puesta a `0` de `restocker_van_product_stocks` y consultas KPI/CSV/A4. |
| `src/Application/Service/BatchRecallCampaignService.php` | **Crear** | Casos de uso de previsualización (`preview`), activación atómica (`createCampaign` + cuarentena + encolado `CRITICAL_SANITARY` `QA-7` en `notification_outbox`), listado/KPIs, detalle, cierre (`CLOSED`), cancelación por falsa alarma (`CANCELLED` con `0` targets resueltos y sin correos extra), Informe Consolidado A4 sin importes y exportación CSV UTF-8 BOM. |
| `src/Application/Service/BatchRecallExecutionService.php` | **Crear** | Retirada unificada por máquina (`executeMachineRecall`: guarda `QA-1` `409 PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN`, `C1` acotado a `L2_SAT` `Q6=A`, emisión de Acta M29 + `SanitaryCertificate`, vaciado total de carriles `Q3=A` y resolución multi-campaña `Q1=A`), retirada en furgoneta (`executeVanStockRecall` `QA-3`) y depuración puntual de líneas en órdenes M33 `PENDING_PICKING`/`DISPATCHED` (`purgeOrderItem` `Q2=A`/`QA-5`). |
| `src/Application/Service/SanitarySpoilageService.php` y `src/Infrastructure/Repository/PdoSanitarySpoilageRecordRepository.php` | **Modificar** | Bloquear levantamiento genérico con `409 ACTIVE_BATCH_RECALL_PENDING` (`Q1=A`), admitir `RESTOCKER` en `BATCH_RECALL`, sincronizar/bloquear `adjustLossEstimate()` (`QA-4`: actualiza Tabla 60 en mono-campaña y devuelve `409 MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE` en multi-campaña) y habilitar `getOfficialAct()` acotado a `RESTOCKER` (`QA-6`). |
| `src/Application/Service/ProductLoadingOrderService.php` y `src/Infrastructure/Repository/PdoProductLoadingOrderRepository.php` | **Modificar** | Bloquear creación/edición/despacho/recepción con `409 RECALLED_BATCH_FORBIDDEN` ante campañas `ACTIVE`/`CLOSED`, liquidar órdenes M33 sobre saldo vivo real `0` exponiendo `recalled_in_route_qty` (`QA-3`), y autocerrar targets `LOADING_ORDER_ITEM` si se cancela la orden padre completa. |
| `src/Application/Service/MachineRestockVisitService.php` y `src/Infrastructure/Repository/PdoInSituRestockVisitGateway.php` | **Modificar** | Rechazar carga (`qty_added > 0`) de `(product_id, loaded_batch_code)` bloqueado en campaña `ACTIVE`/`CLOSED` con `409 RECALLED_BATCH_FORBIDDEN` (y conflicto offline `409 OFFLINE_VISIT_CONFLICT` en M24). |
| `src/Application/Service/RestockRoutePlannerService.php`, `src/Core/Service/RestockRouteOptimizer.php` y `src/Infrastructure/Repository/PdoRestockRoutePlannerGateway.php` | **Modificar** | Inyectar disparador `BATCH_RECALL_ALERT` en cabeza del Bloque 1 sanitario (`Q4=A` sobre `SEASONAL_PAUSE`, `Q6=A` con `L1_RESTOCKER`, `blocked_stops` solo en `is_blocked_no_access` o `L2_SAT` abierta) y excluir máquinas afectadas de `TODAY_ROUTE`. |
| `src/Application/Service/AdminMachineService.php` | **Modificar** | Bloquear traslado de sede con `409 ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER` mientras existan targets `PENDING` (`Q4=A`) y aplicar reactivación cautelar forzosa en `'QUARANTINE'` si una máquina inactiva reactivada conservaba lotes bloqueados en carril (`QA-9`). |
| `src/Infrastructure/Repository/PdoRestockingBiAnalyticsRepository.php`, `src/Application/Service/MachineUsageReadingService.php` y `src/Application/Service/UsageWearReadingIntegrator.php` | **Modificar** | Filtrar `quarantine_origin <> 'BATCH_RECALL'` en métricas térmicas de M38 (`Q5=A`), y excluir del cálculo `RESTOCK_ESTIMATED` de M40 todo carril incluido en un target `BATCH_RECALL` resuelto entre la visita previa y la actual (`QA-8`). |
| `src/Infrastructure/Notification/Template/NotificationMessageRenderer.php` y `src/Application/Service/NotificationOutboxEnqueuerService.php` | **Modificar** | Renderizar `BATCH_RECALL_INTERNAL_ALERT` (Webhook/Telegram/Email) y `BATCH_RECALL_SITE_QUARANTINE_NOTICE` (email sanitizado a sedes Art. V.4). |

### 1.4. Capa de Presentación y Frontend (`src/Presentation/` y `public/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Presentation/Controller/CoordinatorBatchRecallController.php` | **Crear** | Controlador REST exclusivo `COORDINATOR` para los **12 endpoints** de Coordinación (`preview`, listado/KPIs, `POST` activar, detalle, `close`, `cancel`, `report`, `export-csv`, `machines/{id}/execute`, `van-targets/{id}/execute`, `evidence-photo` y `van-targets/{id}/purge-order-item`). La subida de evidencia es multipart, valida 5 MB y MIME real con `LocalFileUploader`, y permite a Coordinación completar una retirada de furgoneta con foto propia. |
| `src/Presentation/Controller/RestockerRouteController.php`, `TechnicianController.php`, `SanitarySpoilageController.php` y `src/Presentation/Routing/AppRouter.php` | **Modificar** | Exponer rutas móviles en línea de `RESTOCKER` (`pending`, `machines/{id}/execute`, `van-targets/{id}/execute`), respaldo `TECHNICIAN` (`machines/{id}/execute`), lectura A4 `RESTOCKER` en `SanitarySpoilageController` (`QA-6`), orden estático antes que dinámico en `AppRouter` y guardas RBAC estrictas (**Art. V.4**). |
| `public/assets/js/components/BatchRecallExecutionModal.js` y `BatchRecallReportModal.js` | **Crear** | Modal reutilizable de retirada en línea (máquina unificada multi-campaña `Q1=A` o furgoneta `VAN_STOCK`), incluida la retirada de furgoneta ejecutada por Coordinación con el Reponedor titular como `executor_user_id` y su uploader de evidencia; aviso expreso Art. V.4 junto a `sanitary_notes` (`QA-2`), validación de foto $\le 5\text{ MB}$ y aviso de operación en línea obligatoria; más modal de Informe Consolidado A4 imprimible sin importes. |
| `public/assets/js/components/CoordinatorBatchRecallSubTab.js` y `public/assets/js/views/CoordinatorDashboardView.js` | **Crear / Modificar** | Crear la sub-pestaña **«🚨 Retiradas Sanitarias de Lotes»** (4 KPIs globales, asistente preview + activación, filtros, detalle con ejecución unificada, acción «Retirar furgoneta» para `VAN_STOCK` con el Reponedor titular como ejecutor y botón «Depurar línea retirada» `Q2=A`, cierre, cancelación, Informe A4 y CSV BOM) y montarla en Coordinación. |
| `public/assets/js/components/RestockerRouteView.js`, `public/assets/js/views/TechnicianRouteView.js`, `public/assets/js/components/CoordinatorSanitarySpoilageTab.js`, `public/assets/js/components/CoordinatorProductLoadingTab.js`, `public/assets/js/utils/AuditActionLabels.js`, `public/assets/js/api.js` y `public/sw.js` | **Modificar** | Banner `VAN_STOCK` en cabeza de la vista, antes de la orden de carga y del stock, + paradas `BATCH_RECALL_ALERT` + A4 `BATCH_RECALL` en `RestockerRouteView.js`; respaldo y mensaje `QA-1` en `TechnicianRouteView.js`; filtro origen `BATCH_RECALL` en M29; badge informativo `recalled_in_route_qty` en liquidación M33 (`QA-3`); etiquetas de auditoría; métodos `api.*`, incluido `uploadBatchRecallEvidence`; y bump de Service Worker a `vendguard-app-shell-v38` con precache completo. |

---

## 2. Decisiones Arquitectónicas Clave y Riesgos Mitigados

1. **Doble radar `DIRECT_LIVE_SLOT` + `MIXED_RECENT_LOAD` sin falsos negativos (`D2`, `Q3=A`, Art. II):** Ante la regla `LEAST` de M34 en `machine_planogram_slots`, el radar cruza `machine_restock_visit_items` desde el último vaciado `qty_after = 0` del carril e inmoviliza la máquina con vaciado preventivo al 100 % al ejecutar la retirada, eliminando la posibilidad de dejar unidades contaminadas ocultas en el fondo del carril.
2. **Unificación por máquina en M29 sin romper invariantes históricos (`D1`, `Q1=A`, `QA-1`, `QA-4`, `QA-6`):** Se preservan intactos `sanitary_spoilage_records.machine_id NOT NULL` y `certificate_code NOT NULL`; el levantamiento genérico bloquea con `409 ACTIVE_BATCH_RECALL_PENDING`; las máquinas en múltiples campañas se cierran en una sola apertura; las cuarentenas previas ajenas quedan protegidas para `TECHNICIAN` (`QA-1`); el ajuste contable M29 sincroniza solo en mono-campaña (`QA-4`); y el `RESTOCKER` solo consulta actas A4 `BATCH_RECALL` propias o de su perímetro (`QA-6`).
3. **Coherencia operativa en M33, M36, M37, M38 y M40 (`Q2=A`, `Q4=A`, `Q5=A`, `Q6=A`, `QA-3`, `QA-5`, `QA-8`, `QA-9`):** Depuración puntual de líneas en `DISPATCHED` sin anular el resto de la carga; liquidación M33 sobre saldo vivo `0` con `recalled_in_route_qty` informativo; `C1` acotado a `L2_SAT` para erradicar el deadlock con `L1_RESTOCKER`; prioridad máxima sobre `SEASONAL_PAUSE` y bloqueo de traslado en M04 + reactivación cautelar en `'QUARANTINE'`; y exclusión limpia en M38 BI y M40 `RESTOCK_ESTIMATED`.
4. **Cero deadlocks y aislamiento de costes (`RNF-01`, Art. V.4):** Todo bloqueo múltiple `FOR UPDATE` adquiere filas estrictamente ordenadas por `id ASC`; las notificaciones `CRITICAL_SANITARY` se encolan en la misma transacción hacia `notification_outbox` sin I/O de red dentro del bloqueo; y toda proyección móvil o documento A4 sanitario omite importes económicos.

---

## 3. Estrategia de Pruebas y Certificación

| Nivel | Suites Previstas | Cobertura Clave |
| :--- | :--- | :--- |
| **Esquema PostgreSQL** | `PostgresBatchRecallSchemaTest.php`, `SchemaConvergenceParityTest.php`, `PostgresSchemaTest.php`, `PostgresConstitutionalTest.php` | 61 tablas, 67 tipos `ENUM`, Tablas 59–61, índices parciales, `prevent_hard_delete()`, inmutabilidad por etapas (excepción `QA-4`), `chk_spoilage_records_origin` (`'BATCH_RECALL'`), triggers de bloqueo en M33/M34 (`QA-5`) y `CHECK` Art. V.1. |
| **Dominio y Validadores Puros** | `BatchRecallDomainModelsTest.php`, `BatchRecallValidatorAndCalculatorTest.php` | Enums `#62`–`#67`, entidades inmutables y proyecciones Art. V.4, clasificación `DIRECT_LIVE_SLOT` vs. `MIXED_RECENT_LOAD`, rechazo de `'SIN-LOTE'`, motivos Art. V.1, `campaign_allocations[]`, foto Art. V.5 (URL http(s) o ruta interna `/uploads/<hash>.<ext>`), cálculo de pérdidas con respaldo `2,50 €` y neutralización CSV. |
| **Infraestructura PDO y Servicios** | `PdoBatchRecallRepositoryTest.php`, `BatchRecallCampaignServiceTest.php`, `BatchRecallExecutionServiceTest.php`, `BatchRecallM29M33M34IntegrationsTest.php`, `BatchRecallCrossModuleIntegrationsTest.php` | Doble radar SQL, bloqueos `FOR UPDATE` ordenados, `RET-AAAA-NNNN` (`23505`), encolado `CRITICAL_SANITARY` (`QA-7`), retirada unificada (`Q1=A`, `Q3=A`, `Q6=A`, `QA-1`), `VAN_STOCK` + `recalled_in_route_qty` (`QA-3`), `purge-order-item` (`Q2=A`, `QA-5`), cierre/falsa alarma, `adjustLossEstimate` (`QA-4`), A4 `RESTOCKER` (`QA-6`), bloqueo M33/M34/M24, `BATCH_RECALL_ALERT` M37 (`Q4=A`), bloqueos/reactivación M04 (`QA-9`), exclusión M38 BI (`Q5=A`) y M40 `RESTOCK_ESTIMATED` (`QA-8`). |
| **HTTP, Constitucional y Concurrencia** | `BatchRecallApiTest.php`, `BatchRecallConstitutionalTest.php`, `BatchRecallConcurrencyTest.php` | RBAC de los 16 endpoints propios + M29/M04, subida real de evidencia de Coordinación, ejecución de `VAN_STOCK` con `executor_user_id`, opacidad total en Sede/QR/A4 (Art. V.4), ocultación de costes a `RESTOCKER`/`TECHNICIAN`, carreras concurrentes reales al activar/numerar/ejecutar sin deadlocks. |
| **Frontend, Browser 360 px y Rendimiento** | `batch_recall_modals.test.mjs`, `restocker_and_technician_batch_recall_ui.test.mjs`, `coordinator_batch_recall_tab.test.mjs`, `BatchRecallLayoutBrowserTest.php`, `BatchRecallPerformanceTest.php` | Modales con aviso `QA-2`, vistas móviles `RESTOCKER`/`TECHNICIAN` + A4 `QA-6`, consola de Coordinación (`preview`, retirada de furgoneta, `purge-order-item`, A4), layout real en Chromium a `360 × 800 px` y `1440 × 900 px` (`offenders=0`), shell móvil con panel demo plegado, identidad no duplicada y un solo cierre de sesión, y latencia `< 250 ms` (`RNF-01`). |
| **Cierre Global** | `php tests/run_all.php`, `php tests/run_new_engine.php`, `DocMetricsGuard` | 100 % en verde en ambos canales + `specs/41-haccp-batch-recall-quarantine/traceability-matrix.md` + actualización documental. |
