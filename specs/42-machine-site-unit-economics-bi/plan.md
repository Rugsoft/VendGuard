# Plan de Implementación Técnica: Cuenta de Explotación y Rentabilidad Real por Máquina y Sede (`42-machine-site-unit-economics-bi`)

**Módulo:** `42-machine-site-unit-economics-bi` (Feature 31 de [`docs/features_pendientes.md`](../../docs/features_pendientes.md))  
**Versión:** 1.3 (Alineado con `spec.md` v1.3: `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-6`)<br>
**Estado:** Plan Técnico v1.3 actualizado el 2026-12-12 · Puerta SDD Fase 2 superada · Listo para Ejecución SDD (Fases 3–4)<br>
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)  
**Especificación Funcional:** [`specs/42-machine-site-unit-economics-bi/spec.md`](./spec.md) (`v1.3`) · [`specs/functional/machine_site_unit_economics_bi_spec.md`](../functional/machine_site_unit_economics_bi_spec.md)

---

## 1. Arquitectura de Módulos y Estructura de Ficheros

La solución adopta **Clean Architecture** en PHP 8.2+ POO puro (`declare(strict_types=1);`), persistencia única en **PostgreSQL 16+ (`pdo_pgsql`) en modo exclusivo de lectura agregada sin migraciones DDL** (manteniendo intactas las **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones**) y **Vue 3 (ES Modules nativos)** reutilizando `window.Chart` ya precacheado en el Service Worker y leyendo los tokens CSS mediante `getComputedStyle`, sin librerías externas ni modificaciones sobre módulos operativos ya certificados.

```mermaid
flowchart TD
    subgraph Frontend ["Frontend · Vue 3 ESM"]
        CMV["CoordinatorMetricsView.js\n(Sub-pestaña 'Rentabilidad y Explotación' · barra global SAT oculta)"]
        CUEB["CoordinatorUnitEconomicsBiTab.js\n(Filtros propios, avisos territoriales, KPIs, 2 Chart.js, 4 agrupaciones, CSV)"]
        API["api.js + sw.js + AuditActionLabels.js\n(getUnitEconomicsBi / downloadUnitEconomicsBiCsv vía fetch+Blob + shell v39)"]
    end

    subgraph Presentation ["Presentation Layer · REST API"]
        AR["AppRouter.php\n(/metrics/unit-economics/export antes que /metrics/unit-economics · RBAC COORDINATOR)"]
        CMC["CoordinatorMetricsController.php\n(getUnitEconomicsBi y exportUnitEconomicsBiCsv · 400/403/500 seguro)"]
    end

    subgraph Application ["Application Layer · Use Cases & DTOs"]
        SVC["UnitEconomicsBiAnalyticsService.php\n(Orquestación de lecturas PDO y armado de DTOs)"]
        EXP["UnitEconomicsBiExportService.php\n(CSV 5 secciones UTF-8 BOM ';', Art. V.4, anti-fórmulas + AuditLogger)"]
        DTO["UnitEconomicsBiFilterDto.php & UnitEconomicsBiReportDto.php"]
    end

    subgraph Core ["Core / Domain Layer"]
        VAL["UnitEconomicsBiFilterValidator.php\n(Ventana 30d Europe/Madrid, par from/to, <=366d, listas blancas, IDs >= 1)"]
        CALC["UnitEconomicsBiCalculator.php\n(P&L sin dobles conteos, Q1 devengo puro, D3 semáforo/sugerencias, 4 agrupaciones)"]
    end

    subgraph Infrastructure ["Infrastructure Layer · PDO PostgreSQL 16+"]
        REPO_IF["UnitEconomicsBiRepositoryInterface.php"]
        PDO_REPO["PdoUnitEconomicsBiRepository.php\n(Consultas GROUP BY machine_id independientes sin N+1 ni producto cartesiano)"]
        PG["PostgreSQL 16+ · 61 Tablas Intactas (0 DDL)\nM01/M04/M17 machines, locations, operational_zones\nM06 incident_replaced_parts · M08 refund_requests\nM27 workshop_repair_items · M29/M41 sanitary_spoilage_records\nM34 machine_restock_visits/items · M35 machine_cash_collections\nM39 machine_dex_audits"]
    end

    CMV --> CUEB
    CUEB --> API
    API --> AR
    AR --> CMC
    CMC --> VAL
    CMC --> SVC
    CMC --> EXP
    SVC --> DTO
    SVC --> REPO_IF
    SVC --> CALC
    EXP --> SVC
    REPO_IF --> PDO_REPO
    PDO_REPO --> PG
```

---

### 1.1. Inventario de Ficheros a Crear y Modificar

#### Capa de Dominio (`src/Core/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Core/Service/UnitEconomicsBiFilterValidator.php` | **Crear** | Validador puro sin E/S: normaliza filtros de consulta (`from`/`to` por defecto últimos 30 días en `Europe/Madrid`, ventana semiabierta `[from 00:00:00, to+1d 00:00:00)`), exige par `from`/`to` completo, formato estricto `YYYY-MM-DD`, fecha civil válida, `from <= to` (admitiendo `to > today`), máximo `366` días naturales inclusivos, `zone_id`/`location_id` enteros `>= 1` y lista blanca estricta para `machine_type` (`HOT_DRINKS`, `COLD_DRINKS`, `SNACKS`, `PERISHABLE_FOOD`, `COMBO`) y `profitability_status` (`NO_AUDIT`, `DEFICIT_VAMPIRE`, `WATCHLIST`, `PROFITABLE`); lanza `InvalidArgumentException` mapeada a `400 INVALID_FILTER_PARAMS` (`Q6`: IDs positivos inexistentes o cruces incompatibles pasan a BD y devuelven `200 OK` vacío). |
| `src/Core/Service/UnitEconomicsBiCalculator.php` | **Crear** | Motor matemático puro sin E/S ni reloj: constantes `WATCHLIST_MARGIN_THRESHOLD_PCT = 15.00` y umbrales de sugerencia (`25 %` técnico neto, `15 %` merma comercial `M34`, `5 %` reintegros digitales `M08`); fórmula P&L sin dobles conteos (`D1`, `D2`) con devengo puro en `net_technical_cost_eur` (`Q1`, sin suelo en `0,00 €`); clasificación en 4 estados (`NO_AUDIT`, `DEFICIT_VAMPIRE`, `WATCHLIST`, `PROFITABLE`) y sugerencia determinista por precedencia (`REVIEW_TECHNICAL_COSTS`, `ADJUST_PLANOGRAM_SPOILAGE` solo sobre `M34` por `QA-3`, `REVIEW_PAYMENT_REFUNDS`, `EVALUATE_RELOCATION_OR_CONTRACT`); inclusión `NO_AUDIT` por bolsa pendiente o `.dex` elegible (`QA-5`); orden financiero puro en `by_machine` + `has_sanitary_alert` (`Q4`); recálculo del subconjunto al filtrar `profitability_status` preservando `pending_vault_collections_count`, `silent_active_machines_count` y `sanitary_alert_machines_count` en ámbito territorial (`Q2`, `Q3`, `QA-1`); Top 10 de Gráfico 2 excluyendo `NO_AUDIT` (`QA-4`); etiqueta determinista en `by_model` (`TRIM(model)` del menor `machine_code ASC`, `QA-6`), exclusividad de `.dex` en `by_machine`, `is_active` en `by_location`/`by_zone` y recomputación exacta de `net_margin_pct` en agrupaciones (`C4`). |
| `src/Core/Domain/Repository/UnitEconomicsBiRepositoryInterface.php` | **Crear** | Contrato de lectura desacoplado de PDO con 11 métodos enfocados: `fetchMachineCatalog`, `fetchCashCollectionsByMachine`, `fetchRestockProductCostsByMachine`, `fetchReplacedPartsByMachine`, `fetchWorkshopSavingsByMachine`, `fetchDigitalRefundsByMachine`, `fetchSanitarySpoilageByMachine`, `fetchDexReferenceSalesByMachine`, `countTerritorialSilentActiveMachines`, `countTerritorialQuarantinedMachinesWithoutActivity` y `fetchAvailableFilters`. |

#### Capa de Aplicación (`src/Application/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Application/DTO/UnitEconomicsBiFilterDto.php` | **Crear** | DTO inmutable con fechas `from`/`to`, instantes `DateTimeImmutable` en `Europe/Madrid` (`fromAt`, `toExclusiveAt`), `zoneId`, `locationId`, `machineType`, `profitabilityStatus` y `toArray()`. |
| `src/Application/DTO/UnitEconomicsBiReportDto.php` | **Crear** | DTO tipado de respuesta JSON con los 8 bloques del contrato (`filters`, `available_filters`, `summary`, `charts`, `by_machine`, `by_model`, `by_location`, `by_zone`). |
| `src/Application/Service/UnitEconomicsBiAnalyticsService.php` | **Crear** | Caso de uso de solo lectura: orquesta las lecturas agregadas independientes de `UnitEconomicsBiRepositoryInterface` y delega el ensamblado determinista a `UnitEconomicsBiCalculator`. |
| `src/Application/Service/UnitEconomicsBiExportService.php` | **Crear** | Genera el flujo CSV `UTF-8 BOM` (`\xEF\xBB\xBF`) con delimitador `;`, aviso de confidencialidad Art. V.4, las 5 secciones del contrato (`Resumen P&L y Metadatos`, `Máquinas`, `Modelos`, `Sedes` y `Zonas`, con columnas `.dex` solo en Sección 2 y contadores territoriales en Sección 1), neutralización anti-fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r` prefijados con `'`), descarga válida incluso en periodos vacíos y registro de auditoría `EXPORT_UNIT_ECONOMICS_BI_CSV` vía `AuditLogger` usando `AuditEvent::forGlobalExport()` con `AuditEvent::ENTITY_MACHINE_CASH_COLLECTION` (`entity_id = 0`, `QA-2`). |

#### Capa de Infraestructura (`src/Infrastructure/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Infrastructure/Repository/PdoUnitEconomicsBiRepository.php` | **Crear** | Implementación PostgreSQL con consultas `GROUP BY machine_id` independientes por fuente sobre las 61 tablas intactas (cero N+1 y cero producto cartesiano, `RNF-02`): ventana `[from, to+1d)` en `Europe/Madrid`, `M35` separando cerradas (`RECONCILED_OK`, `DISCREPANCY_FLAGGED`) de pendientes (`SEALED_IN_ROUTE`, `DELIVERED_TO_VAULT`), `M34` solo `status = 'COMPLETED'`, `M06` todas las líneas por `installed_at`, `M27` `status = 'REFURBISHED_RESTORED'` por `resolved_at`, `M08` `status = 'PAID_DIGITAL' AND paid_at IS NOT NULL AND is_active = TRUE AND deleted_at IS NULL` con `COALESCE(paid_amount, 0.00)` (`QA-6`), `M29`/`M41` separando `quarantine_origin = 'BATCH_RECALL'` del resto por `created_at`, `M39` `status = 'ACTIVE' AND delta_sales_eur IS NOT NULL AND out_of_order_sync = FALSE` con `BOOL_OR(counter_reset_detected)` (`Q5`), `countTerritorialSilentActiveMachines` (`Q3`), inclusión de bajas lógicas con actividad y `available_filters.locations` con todas las sedes elegibles + `zone_id` para cascada en cliente (`QA-6`). |

#### Capa de Presentación (`src/Presentation/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Presentation/Routing/AppRouter.php` | **Modificar** | Registrar `GET /api/coordinator/metrics/unit-economics/export` **antes** que `GET /api/coordinator/metrics/unit-economics`, ambos protegidos por `$coordinatorAuth` (`InternalAuthMiddleware(COORDINATOR)`). |
| `src/Presentation/Controller/CoordinatorMetricsController.php` | **Modificar** | Incorporar inyección opcional en constructor (`?UnitEconomicsBiAnalyticsService`, `?UnitEconomicsBiExportService`), fábricas perezosas y los métodos `getUnitEconomicsBi(Request)` y `exportUnitEconomicsBiCsv(Request)` devolviendo `vendguard_unit_economics_bi_{from}_{to}.csv`, `400 INVALID_FILTER_PARAMS` y manejo `500` sin filtrar trazas SQL. |

#### Capa Frontend (`public/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/assets/js/api.js` | **Modificar** | Añadir exclusivamente `getUnitEconomicsBi` y `downloadUnitEconomicsBiCsv` (mediante `fetch` autenticado + `Blob`, prohibiendo `window.open` o token en URL) dentro del módulo `api.metrics`. |
| `public/assets/js/components/CoordinatorUnitEconomicsBiTab.js` | **Crear** | Sub-pestaña Vue 3 Options API ESM autónoma: barra de filtros propios (`from`, `to`, cascada cliente `zone_id` -> `location_id`, `machine_type`, `profitability_status`) y botón CSV; 3 avisos territoriales (banner sanitario `QA-1`, banner de bolsas `M35` pendientes `Q2`, aviso de máquinas activas silenciosas `Q3`); tarjetas KPI P&L + desglose informativo de fugas; 2 gráficos `window.Chart` leyendo tokens vía `getComputedStyle` (`stop()` antes de `destroy()`, `animation: false`, eje con negativos en Gráfico 1 `QA-6`, Gráfico 2 solo auditadas con aviso vacío `QA-4`, degradación limpia sin `window.Chart`); selector de 4 vistas (`Por Máquina`, `Por Modelo`, `Por Sede`, `Por Zona`), insignias *«Baja»*, alertas sanitarias `Q4`, indicador de reinicio `.dex` `Q5` y sugerencias deterministas; 100 % operable en `360 × 800 px` y `1440 × 900 px`. |
| `public/assets/js/views/CoordinatorMetricsView.js` | **Modificar** | Añadir la pestaña **«💹 Rentabilidad y Explotación»** (`activeSubTab === 'unit-economics-bi'`, `data-testid="tab-unit-economics-bi"`), ocultar la barra superior global de SAT cuando `activeSubTab === 'restocking-bi' || activeSubTab === 'unit-economics-bi'` e integrar `<CoordinatorUnitEconomicsBiTab />`. |
| `public/assets/js/utils/AuditActionLabels.js` | **Modificar** | Catalogar `EXPORT_UNIT_ECONOMICS_BI_CSV` en español para el visor de auditoría. |
| `public/sw.js` | **Modificar** | Añadir `/assets/js/components/CoordinatorUnitEconomicsBiTab.js` a `APP_SHELL_ASSETS` y actualizar `CACHE_NAME` a `vendguard-app-shell-v39`. |

#### Ficheros Explícitamente Intactos (`C6`, Art. IV, Art. VI)
- **`database/*` (`supabase_migrations/`, `supabase_init.sql`, `supabase_seeds.sql`):** 0 cambios DDL; permanecen intactas las **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones**.
- **`public/assets/js/components/ExecutiveReportModal.js`:** intacto (exclusivo de analítica SAT).
- **`public/assets/js/views/CoordinatorDashboardView.js`, `CoordinatorPlanogramTab.js`, `CoordinatorRestockingBiTab.js`:** intactos.
- **`public/assets/js/views/LocationPortalView.js`, `QrReportView.js` y `TechnicianRouteView.js` / `RestockerRouteView.js`:** intactos (opacidad Art. V.4).

---

## 2. Contratos JSON y CSV de Referencia

### 2.1. Respuesta JSON (`GET /api/coordinator/metrics/unit-economics`)
Bloques de primer nivel en el orden del DTO (`UnitEconomicsBiReportDto`):
- `filters`: `{ from, to, zone_id, location_id, machine_type, profitability_status }`
- `available_filters`: `{ zones: [...], locations: [{ id, site_code, name, zone_id, is_active }], machine_types: [...], profitability_statuses: [...] }`
- `summary`:
  - Contadores de subconjunto filtrado: `machines_count`, `reconciled_collections_count`, `vampire_machines_count`, `watchlist_machines_count`, `profitable_machines_count`, `no_audit_machines_count`.
  - Contadores territoriales (inmunes a `profitability_status`, `Q2`, `Q3`, `QA-1`, `QA-6`): `pending_vault_collections_count`, `silent_active_machines_count`, `sanitary_alert_machines_count`.
  - P&L neto: `vault_revenue_eur`, `loaded_product_cost_eur`, `sat_replaced_parts_cost_eur`, `workshop_net_savings_eur`, `net_technical_cost_eur`, `digital_refunds_paid_eur`, `total_net_costs_eur`, `net_operating_margin_eur`, `net_margin_pct` (`null` si `vault_revenue_eur <= 0`).
  - Fugas informativas (sin doble resta): `commercial_spoilage_eur`, `sanitary_spoilage_eur`, `batch_recall_spoilage_eur`, `total_spoilage_leakage_eur`, `cash_discrepancy_net_eur`, `cash_discrepancy_abs_eur`.
- `charts`:
  - `pnl_decomposition`: series para Gráfico 1 (*Ingresos Cámara*, *Producto Cargado*, *Coste Técnico Neto*, *Reintegros Digitales*, *Margen Operativo Neto*).
  - `top_machines`: `{ worst: [...], best: [...] }` (máximo 10 elementos cada uno, excluyendo `NO_AUDIT`, `QA-4`).
- `by_machine`: incluye cifras P&L, `profitability_status`, `is_vampire`, `recommendation_code`, `recommendation_label`, `sanitary_status`, `has_sanitary_alert`, `pending_vault_collections_count`, fugas informativas, `dex_reference_sales_eur`, `dex_vs_vault_gap_eur`, `dex_has_counter_reset_warning` y `is_active` (`QA-6`: `.dex` exclusivo de esta lista).
- `by_model`, `by_location`, `by_zone`: sumas aditivas exactas, `net_margin_pct` recalculado sobre totales de grupo (`C4`), 4 contadores de estado por grupo, `is_active` en `by_location`/`by_zone` (`QA-6`) y ausencia de campos `.dex`.

### 2.2. Exportación CSV (`GET /api/coordinator/metrics/unit-economics/export`)
- Cabeceras: `Content-Type: text/csv; charset=UTF-8`, `Content-Disposition: attachment; filename="vendguard_unit_economics_bi_{from}_{to}.csv"`.
- Formato: BOM `\xEF\xBB\xBF`, separador `;`, decimales con `,`, aviso explícito de confidencialidad Art. V.4, neutralización anti-fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r` prefijados con `'`) y 5 secciones (**Resumen P&L y Metadatos del Filtro**, **Cuenta de Explotación por Máquina**, **Cuenta de Explotación por Modelo**, **Cuenta de Explotación por Sede** y **Cuenta de Explotación por Zona Territorial**), con columnas `.dex` únicamente en la Sección 2.

---

## 3. Focos de Revisión y Riesgos Técnicos (*Review Focus*)

1. **Ausencia de doble conteo contable (`D2`):** verificar que `net_operating_margin_eur` nunca vuelva a restar `commercial_spoilage_eur`, `sanitary_spoilage_eur`, `batch_recall_spoilage_eur`, `cash_discrepancy_*` ni `reception_cash_delivered_eur` (`REFUNDED_IN_HAND`).
2. **Devengo puro negativo de taller (`Q1`):** cuando `workshop_net_savings_eur > sat_replaced_parts_cost_eur`, `net_technical_cost_eur < 0`: comprobar que la regla 1 de sugerencias (`net_technical_cost_eur > 0.00`) no se dispare falsamente, que `NO_AUDIT` ordene por `total_net_costs_eur DESC` correctamente y que Gráfico 1 acepte escala negativa sin recortar barras.
3. **Regla `ADJUST_PLANOGRAM_SPOILAGE` aislada de `M29`/`M41` (`QA-3`):** asegurar con caso de prueba específico que una máquina con `0,00 €` comercial `M34` y `> 15 %` de merma térmica/recall no reciba sugerencia de recorte de planograma.
4. **Coherencia entre contadores territoriales y subconjunto filtrado (`Q2`, `Q3`, `QA-1`, `QA-6`):** verificar bajo `profitability_status = 'DEFICIT_VAMPIRE'` que `summary` P&L, gráficos, 4 tablas y CSV reflejen solo vampiros mientras `pending_vault_collections_count`, `silent_active_machines_count` y `sanitary_alert_machines_count` conserven los valores del ámbito territorial completo.
5. **Exclusiones críticas de `M39` y Gráfico 2 (`Q5`, `QA-4`):** asegurar que `out_of_order_sync = TRUE` queda fuera de `dex_reference_sales_eur` y que `NO_AUDIT` nunca entra al Top 10 del Gráfico 2.
6. **Rendimiento `0 DDL` y sincronización de guardas (`RNF-02`, `QA-6`):** certificar `p95 < 250 ms` sobre columnas sin índice dedicado (`completed_at`, `resolved_at`, `paid_at`, `sanitary_spoilage_records.created_at`) mediante `UnitEconomicsBiPerformanceTest.php`, y mantener sincronizados `AuditActionCatalogTest` y `OfflinePwaAssetsAndUiGuardTest` (`sw.js` `v39`).

---

## 4. Estrategia de Verificación y Batería de Pruebas

| Nivel | Suite / Fichero a Crear | Cobertura Principal |
| :--- | :--- | :--- |
| **Unit PHP** | `tests/unit/UnitEconomicsBiDomainTest.php` | Validación `400` (`from`/`to` parcial, formato/fecha imposible, `from > to`, `> 366d`, `to > today` OK, IDs `<= 0`, listas blancas `machine_type`/`profitability_status`); ventana 30d `Europe/Madrid`; fórmula P&L sin dobles conteos; `Q1` negativo; 4 estados de semáforo; precedencia de sugerencias (`25 %` técnico, `15 %` comercial `M34` excluyendo `M29`/`M41`, `5 %` reintegros); `Q2`/`Q3`/`QA-1` contadores territoriales; `Q4` orden financiero + alerta sanitaria; `QA-4` Gráfico 2 sin `NO_AUDIT`; `QA-5` inclusión por pendiente/dex; `QA-6` etiqueta `by_model` y recomputación `by_model`/`by_location`/`by_zone`. |
| **Integración PDO** | `tests/integration/PdoUnitEconomicsBiRepositoryTest.php` | Consultas reales sobre PostgreSQL hermético (`Europe/Madrid` + DST); `M35` cerradas vs pendientes; `M34` solo `COMPLETED`; `M06` correctivo y preventivo; `M27` `REFURBISHED_RESTORED` por `resolved_at`; `M08` `PAID_DIGITAL` excluyendo `paid_at IS NULL`; `M29` vs `M41 BATCH_RECALL`; `M39` excluyendo `out_of_order_sync = TRUE` con `counter_reset_detected`; `countTerritorialSilentActiveMachines` excluyendo pausas estacionales; inclusión de bajas lógicas y estabilidad de `available_filters.locations` con `zone_id`. |
| **Servicio & CSV** | `tests/unit/UnitEconomicsBiServiceTest.php` | Orquestación `UnitEconomicsBiAnalyticsService` y `UnitEconomicsBiExportService`: BOM `\xEF\xBB\xBF`, `;`, aviso confidencial Art. V.4, 5 secciones incluso en periodo vacío, `.dex` solo en Sección 2, contadores territoriales en Sección 1, neutralización `=+-@\t\r` y `AuditEvent::forGlobalExport()` con `EXPORT_UNIT_ECONOMICS_BI_CSV`, `ENTITY_MACHINE_CASH_COLLECTION`, `entity_id = 0`. |
| **API HTTP** | `tests/integration/UnitEconomicsBiApiTest.php` | Enrutado `/unit-economics/export` antes que `/unit-economics`, códigos `200`/`400`/`401`/`403` —incluido el `401` del token de sede (`LOCATION_RESPONSIBLE`, sin `UserRole` interno)—, `500` genérico sin SQL por `AppRouter` real con token de coordinación y un fallo real de bloqueo en `machines`, payload completo de 8 bloques, `200` vacío ante IDs inexistentes o cruce incompatible (`Q6`), descarga CSV con cabeceras y evento persistido en `audit_log`. |
| **Blindaje Constitucional** | `tests/integration/UnitEconomicsBiConstitutionalTest.php` | Art. II (exclusión `ABORTED_THERMAL_BREACH`, avisos y badges sanitarios `QA-1`/`Q4`), Art. III (bajas lógicas y 0 deletes), Art. IV (0 DDL / 61 tablas / 67 `ENUM` / 38 migraciones intactas y 0 deps externas), Art. V.4 (`403` para `RESTOCKER`/`TECHNICIAN`, opacidad frente a Sede/QR/Albarán, descarga solo vía `fetch`+`Blob`) y Art. VI (huellas intactas de `ExecutiveReportModal.js`, `CoordinatorDashboardView.js`, `CoordinatorPlanogramTab.js`, `CoordinatorRestockingBiTab.js`, `LocationPortalView.js`, `QrReportView.js`). |
| **Rendimiento SQL** | `tests/integration/UnitEconomicsBiPerformanceTest.php` | Medición multi-iteración sobre PostgreSQL real (`p95 < 250 ms`) validando el presupuesto de latencia bajo `0 DDL` (`QA-6`). |
| **Frontend ESM y Guardas SW** | `tests/frontend/unit_economics_bi_tab.test.mjs` + guardas existentes (`AuditActionCatalogTest`, `OfflinePwaAssetsAndUiGuardTest`, `DesignTokenDebtRatchetTest`, `FrontendTemplateCompileTest`, `CoordinatorLoginShellGuardTest`, `MobileShellLayoutGuardTest`) | Montaje de `CoordinatorUnitEconomicsBiTab.js` y `CoordinatorMetricsView.js`: sub-pestaña nueva, ocultamiento barra global SAT, cascada zona/sede en cliente, 3 avisos territoriales, 4 agrupaciones, `has_sanitary_alert`, aviso `.dex` reset, Gráfico 1 negativo y Gráfico 2 vacío con `NO_AUDIT`, degradación sin `window.Chart`, cero hex literales en JS, descarga `downloadUnitEconomicsBiCsv` y guarda `sw.js` (`v39`). |
| **Navegador `360 × 800` y `1440 × 900`** | `tests/integration/UnitEconomicsBiLayoutBrowserTest.php` + `tests/Support/UnitEconomicsBiLayoutBrowserRunner.mjs` + `tests/frontend/unit_economics_bi_layout_harness.html` | Renderizado real en Chromium headless en móvil (`360 × 800 px`) y escritorio (`1440 × 900 px`): interacción de filtros, cambio entre las 4 tablas, renderizado de ambos `<canvas>` Chart.js (incluido eje negativo y vacío `NO_AUDIT`), descarga CSV autenticada, consola limpia y `scrollWidth <= clientWidth`. |
| **E2E real de QA-1** | `tests/integration/UnitEconomicsBiQuarantineE2ETest.php` + `tests/Support/UnitEconomicsBiQuarantineE2ERunner.mjs` | Levanta `php -S`, inicia sesión real de Coordinación, siembra una máquina activa en `QUARANTINE` sin actividad y compara el banner `ueb-sanitary-banner` con el informe autenticado de la API real; la máquina no entra en `by_machine`. |
