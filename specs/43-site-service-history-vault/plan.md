# Plan de Implementación Técnica: Archivo Histórico de Actuaciones, SLA y Albaranes A4 en el Portal de Sede (`43-site-service-history-vault`)

**Módulo:** `43-site-service-history-vault` (Feature 32 de [`docs/features_pendientes.md`](../../docs/features_pendientes.md))
**Versión:** 1.2 (Alineado con `spec.md` v1.2: `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6`, `QA-1`–`QA-4`)<br>
**Estado:** Plan Técnico v1.2 · Puerta SDD Fase 2 superada · Listo para Ejecución SDD (Fases 3–4)<br>
**Marco Normativo:** [`constitution.md`](../../constitution.md) · [`AGENTS.md`](../../AGENTS.md) · [`docs/design.md`](../../docs/design.md)
**Especificación Funcional:** [`specs/43-site-service-history-vault/spec.md`](./spec.md) (`v1.2`) · [`specs/functional/site_service_history_vault_spec.md`](../functional/site_service_history_vault_spec.md)

---

## 1. Arquitectura de Módulos y Estructura de Ficheros

La solución adopta **Clean Architecture** en PHP 8.2+ POO puro (`declare(strict_types=1);`), persistencia única en **PostgreSQL 16+ (`pdo_pgsql`) en modo exclusivo de lectura sin migraciones DDL** (manteniendo intactas las **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones**) y **Vue 3 (ES Modules nativos)** sin librerías externas, reutilizando `ServiceSheetModal.js` (`audience="site"`) y el patrón de impresión A4 nativa con `window.print()` y `@media print` en `public/assets/css/service-sheet.css`.

```mermaid
flowchart TD
    subgraph Frontend ["Frontend · Vue 3 ESM"]
        LPV["LocationPortalView.js\n(4.ª pestaña 'Histórico y Albaranes' + ServiceSheetModal compartido)"]
        LSHT["LocationServiceHistoryTab.js\n(Selector único YYYY-MM, 5 KPIs, aviso frío Art. II, conmutador month=all, filtros, tabla paginada, stale guard)"]
        MC["MachineCard.js\n(Botón 'Albarán anterior' cuando has_previous_service_sheet === true · QA-1)"]
        SSM["ServiceSheetModal.js (audience='site') & SiteMonthlySlaReportModal.js\n(Impresión A4 vía window.print() coordinada con service-sheet.css)"]
        API["api.js + sw.js + AuditActionLabels.js\n(4 endpoints api.site + shell v40 + VIEW_SITE_SLA_REPORT)"]
    end

    subgraph Presentation ["Presentation Layer · REST API"]
        AR["AppRouter.php\n(/sla-summary y /sla-report antes que /service-history · $siteAuth)"]
        SSHC["SiteServiceHistoryController.php\n(getHistory, getSlaSummary, getSlaReport, getServiceSheet · 400/401/403/404/422/500)"]
        LPC["LocationPortalController.php\n(getMachines añade solo booleano has_previous_service_sheet · QA-1)"]
    end

    subgraph Application ["Application Layer · Use Cases & DTOs"]
        SVC["SiteServiceHistoryService.php\n(Orquestación PDO, auditoría VIEW_SERVICE_SHEET / VIEW_SITE_SLA_REPORT)"]
        DTO["SiteServiceHistoryFilterDto.php"]
    end

    subgraph Core ["Core / Domain Layer"]
        VAL["SiteServiceHistoryFilterValidator.php\n(Europe/Madrid, YYYY-MM / all, listas blancas, escape q, sheet_id > 0)"]
        CALC["SiteServiceHistoryCalculator.php\n(SLA neto M11/M30 + SlaTargetCalculator, orden Art. II.2, tope 200, alias Q3)"]
        PROJ["SiteServiceSheetProjector.php\n(Proyección por lista blanca: parts nombre+qty, técnico enmascarado, DNI 4 últimos)"]
    end

    subgraph Infrastructure ["Infrastructure Layer · PDO PostgreSQL 16+"]
        REPO_IF["SiteServiceHistoryRepositoryInterface.php"]
        PDO_REPO["PdoSiteServiceHistoryRepository.php\n(Consultas acotadas por location_id + i.deleted_at IS NULL, lectura s.technician_id · 0 DDL)"]
        PG["PostgreSQL 16+ · 61 Tablas Intactas (0 DDL)\nincidents · incident_service_sheets · machines · locations · audit_log"]
    end

    LPV --> LSHT
    LPV --> MC
    LSHT --> SSM
    LSHT --> API
    MC --> SSM
    API --> AR
    AR --> SSHC
    AR --> LPC
    SSHC --> VAL
    SSHC --> SVC
    SVC --> DTO
    SVC --> REPO_IF
    SVC --> CALC
    SVC --> PROJ
    LPC --> REPO_IF
    REPO_IF --> PDO_REPO
    PDO_REPO --> PG
```

---

### 1.1. Inventario de Ficheros a Crear y Modificar

#### Capa de Dominio (`src/Core/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Core/Service/SiteServiceHistoryFilterValidator.php` | **Crear** | Validador puro sin E/S: normaliza `month` (`YYYY-MM` o `'all'` solo en el listado paginado; por defecto mes actual en `Europe/Madrid`, calculando ventana semiabierta `[YYYY-MM-01 00:00:00, mes_siguiente-01 00:00:00)`), `machine_id` entero `>= 1`, `status` en `{'RESOLVED', 'CLOSED', 'CANCELLED'}`, `sla_outcome` en `{'COMPLIANT', 'BREACHED', 'NOT_APPLICABLE'}`, `q` (recorta espacios y `#` inicial, máximo `64` caracteres), `page >= 1` y `per_page` en `1..50` (por defecto `20`). Valida también `?sheet_id=` (`>= 1` o `INVALID_SHEET_ID`). Lanza `InvalidArgumentException` mapeada a `400 INVALID_FILTER_PARAMS` / `400 INVALID_SHEET_ID`. |
| `src/Core/Service/SiteServiceHistoryCalculator.php` | **Crear** | Servicio puro sin E/S: calcula `net_resolution_seconds`, `is_cold_chain_risk` vía `SlaTargetCalculator::isColdChainRisk()`, `effective_sla_target_minutes` (`240` o `sla_target_minutes`), `sla_outcome` (`COMPLIANT` / `BREACHED` / `NOT_APPLICABLE`), `in_warranty_window` (`<= 48 h` en `RESOLVED`), alias enmascarado diferenciando `L1_RESTOCKER` (`Servicio de Reposición · Operador #NN` / `Servicio de Reposición`) y `L2_SAT` (`Servicio Técnico Oficial · Operador #NN` / `Servicio Técnico Oficial`, `Q3`), nota neutra `Actuación cancelada · No computa en SLA` (`Q2`), KPIs mensuales del resumen (`L1_RESTOCKER` + `L2_SAT` en SLA/MTTR y solo `L2_SAT` con regla `S7` en albaranes firmados, `Q3`, `Q4`), detección `mixed_sla_tiers_in_month` (`QA-4`), agrupación `by_machine` ordenada por `cold_chain_breached_count DESC, breached_count DESC, resolved_count DESC, machine_code ASC` (`QA-3`) y tabla `interventions` acotada a `200` filas (`resolved_at DESC, id DESC`, `Q6`, `QA-3`). |
| `src/Core/Service/SiteServiceSheetProjector.php` | **Crear** | Proyector puro por **lista blanca explícita** (Art. V.4): proyecta `ticket_code`, `status`, `current`, `document` (`version`, `ticket_code`, `resolved_at`, `location` `{name, address}`, `machine` `{code, model}`, `technician` `{name: <alias oficial>}`, `diagnosis`, `action`, `parts` `[{name, quantity}]` sin costes, códigos ni destino), `sheet` (`id`, `recorded_at`, `resolved_at`, `current`, `signed`, `signer_name`, `signer_document` enmascarado a los 4 últimos caracteres bajo `Q6`, `png_base64`, `absence_reason`) y `history` (`id`, `recorded_at`, `resolved_at`, `signed`, `current`). |
| `src/Core/Domain/Repository/SiteServiceHistoryRepositoryInterface.php` | **Crear** | Contrato de lectura desacoplado de PDO con 6 métodos: `fetchPaginatedHistory(int $locationId, SiteServiceHistoryFilterDto $filter): array`, `fetchMonthlyResolvedRecords(int $locationId, DateTimeImmutable $fromAt, DateTimeImmutable $toExclusiveAt): array`, `countMonthlyCancelled(int $locationId, DateTimeImmutable $fromAt, DateTimeImmutable $toExclusiveAt): int`, `fetchAvailableFilters(int $locationId, DateTimeImmutable $now): array`, `findServiceSheetContext(string $identifier, ?int $sheetId): ?array` y `findIncidentIdsWithPreviousSheets(array $incidentIds): array` (`QA-1`). |

#### Capa de Aplicación (`src/Application/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Application/DTO/SiteServiceHistoryFilterDto.php` | **Crear** | DTO inmutable con `month` (`YYYY-MM` o `'all'`), `fromAt`, `toExclusiveAt`, `machineId`, `status`, `slaOutcome`, `query`, `page` y `perPage`. |
| `src/Application/Service/SiteServiceHistoryService.php` | **Crear** | Caso de uso de solo lectura: orquesta `listHistory()`, `getMonthlySlaSummary()` (sin ruido en `audit_log`), `getMonthlySlaReport()` (registrando `VIEW_SITE_SLA_REPORT` vía `AuditLogger::logLocationEvent()` con `AuditEvent::ENTITY_LOCATION` y actor `SITE_MANAGER`) y `getServiceSheet()` (validando `SITE_MISMATCH`, `L1_RESTOCKER`, `CANCELLED` / activo sin hoja previa `Q1`, `SERVICE_SHEET_NOT_FOUND`, aplicando `SiteServiceSheetProjector` y registrando `VIEW_SERVICE_SHEET` vía `AuditLogger::logTicketEvent()` con `AuditEvent::ENTITY_TICKET`). |

#### Capa de Infraestructura (`src/Infrastructure/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Infrastructure/Repository/PdoSiteServiceHistoryRepository.php` | **Crear** | Implementación PostgreSQL de solo lectura sobre las 61 tablas intactas (`0 DDL`): todas las consultas filtran por `i.location_id = :location_id` e `i.deleted_at IS NULL` (`QA-4`); incluyen incidencias correctivas con `preventive_order_id IS NOT NULL` (`QA-2`); resuelven la hoja vigente mediante `LATERAL` anclado a `sh.resolution_at = i.resolved_at` (`Q4`, regla `S7`) más el conteo total de hojas sin consultas *N+1*; en `q` escapan `\`, `%` y `_` en `ILIKE` (`QA-4`); en `findServiceSheetContext()` leen `s.technician_id` directamente para el enmascaramiento histórico (`QA-4`); y en `fetchAvailableFilters()` devuelven máquinas activas + dadas de baja con historial y `available_months` (últimos 12 meses en `Europe/Madrid` unidos a meses previos con actividad). |

#### Capa de Presentación (`src/Presentation/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `src/Presentation/Controller/SiteServiceHistoryController.php` | **Crear** | Controlador REST protegido por `SiteAuthMiddleware` con los 4 métodos (`getHistory`, `getSlaSummary`, `getSlaReport`, `getServiceSheet`), extrayendo `authenticated_location` / `location_id` de los atributos del middleware y mapeando excepciones de validación/dominio/seguridad a `400`/`401`/`403`/`404`/`422`/`500` sin filtrar trazas SQL. |
| `src/Presentation/Routing/AppRouter.php` | **Modificar** | Registrar `GET /api/site/service-history/sla-summary` y `GET /api/site/service-history/sla-report` **antes** que `GET /api/site/service-history`, además de `GET /api/site/incidents/{id}/service-sheet`, todos protegidos por `[$siteAuth]`. |
| `src/Presentation/Controller/LocationPortalController.php` | **Modificar** | Inyectar opcionalmente `?SiteServiceHistoryRepositoryInterface` (resolución perezosa) y enriquecer `active_incident` en `getMachines()` exclusivamente con el booleano público `has_previous_service_sheet` para tickets `L2_SAT` activos reabiertos que ya tengan hojas en `incident_service_sheets` (`QA-1`), sin alterar `sanitizeIncidentForSite()`. |

#### Capa Frontend (`public/`)

| Fichero | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `public/assets/js/api.js` | **Modificar** | Añadir en `api.site` los 4 métodos: `getServiceHistory(params)`, `getMonthlySlaSummary(month)`, `getMonthlySlaReport(month)` y `getServiceSheet(incidentId, sheetId = null)`. |
| `public/assets/js/components/LocationServiceHistoryTab.js` | **Crear** | Componente Vue 3 Options API ESM para la 4.ª pestaña: selector único `<select>` de mes `YYYY-MM` (`available_months`) en cabecera con `sla_tier_label` y botón **«🖨️ Informe Mensual SLA (A4)»**; 5 tarjetas KPI del mes seleccionado + banner sanitario Art. II cuando `has_cold_chain_alert === true`; barra de filtros con conmutador **«Incluir todos los meses»** (`month=all`, `Q5`), `machine_id` con etiqueta *«(Baja)»*, `status`, `sla_outcome` y búsqueda `q`; listado paginado responsivo (`Anterior`/`Siguiente`) con botón **«📄 Albarán A4»**, etiquetas L1 y texto neutro `CANCELLED`; guarda contra respuestas obsoletas (*stale request guard*, `QA-4`); conformidad con `docs/design.md` (tokens CSS, cero hex literales en JS, `360 × 800 px` y `1440 × 900 px`). |
| `public/assets/js/components/SiteMonthlySlaReportModal.js` | **Crear** | Modal A4 imprimible (`window.print()`) con el patrón de `SiteGlobalCertificateModal.js`: cabecera de sede (`site_code`, `name`, `address`, `sla_tier_label`, `month_label`, `generated_at`), nota de perfiles mixtos (`mixed_sla_tiers_in_month`), 5 KPIs, bloque sanitario Art. II, tabla `by_machine` ordenada por criticidad sanitaria (`QA-3`), tabla `interventions` acotada a `200` filas con aviso si `interventions_truncated === true` (`Q6`) y compatibilidad total con `@media print`. |
| `public/assets/js/components/ServiceSheetModal.js` | **Modificar** | Ampliar `clientFor(audience)` para admitir `audience === 'site'` llamando a `api.site.getServiceSheet(this.incidentId, sheetId)`, preservando intacto el renderizado A4 congelado y el selector de visitas históricas (`history`). |
| `public/assets/js/components/MachineCard.js` | **Modificar** | Añadir botón secundario **«📄 Albarán anterior»** (`data-testid="btn-machine-previous-sheet"`) cuando `activeIncident?.has_previous_service_sheet === true` y emitir `view-previous-sheet` (`QA-1`). |
| `public/assets/js/views/LocationPortalView.js` | **Modificar** | Añadir la 4.ª pestaña **«🏛️ Histórico y Albaranes»** (`activePortalTab === 'history'`, `data-testid="location-portal-tab-history"`), montar `<LocationServiceHistoryTab>`, conectar `@view-previous-sheet` de `MachineCard` y montar un único `<ServiceSheetModal audience="site">` compartido entre pestaña 1 y pestaña 4. |
| `public/assets/css/service-sheet.css` | **Modificar** | Coordinar las reglas `@media print` (`:has(.vg-service-sheet__paper, .vg-site-sla-report__paper)` o clase compartida equivalente) para que imprimir el Informe Mensual de SLA A4 funcione igual que el Albarán A4 sin emitir hojas en blanco (`QA-4`). |
| `public/assets/js/utils/AuditActionLabels.js` | **Modificar** | Catalogar `VIEW_SITE_SLA_REPORT` bajo `group: 'location'` (manteniendo `VIEW_SERVICE_SHEET` ya existente en `group: 'ticket'`, `QA-4`). |
| `public/sw.js` | **Modificar** | Añadir `/assets/js/components/LocationServiceHistoryTab.js` y `/assets/js/components/SiteMonthlySlaReportModal.js` a `APP_SHELL_ASSETS` y actualizar `CACHE_NAME` a `'vendguard-app-shell-v40'`. |

#### Ficheros Explícitamente Intactos (`C6`, Art. IV, Art. VI)
- **`database/*` (`supabase_migrations/`, `supabase_init.sql`, `supabase_seeds.sql`):** 0 cambios DDL; permanecen intactas las **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones**.
- **`src/Infrastructure/Repository/PdoIncidentServiceSheetRepository.php` y `PdoMetricsRepository.php`:** intactos (M19 y M03/M30 no se modifican).
- **`src/Presentation/Controller/LocationPortalController::sanitizeIncidentForSite()`:** intacto (la proyección filtrada del Módulo 43 vive desacoplada por lista blanca).
- **`public/assets/js/views/Coordinator*`, `Technician*`, `Restocker*` y `QrReportView.js`:** intactos.

---

## 2. Contratos JSON de Referencia

### 2.1. Listado Histórico Paginado (`GET /api/site/service-history`)
- **Query:** `?month=YYYY-MM|all&machine_id=&status=&sla_outcome=&q=&page=1&per_page=20`
- **Respuesta `200 OK`:**
  - `filters`: `{ month, machine_id, status, sla_outcome, q, page, per_page }`
  - `available_filters`: `{ available_months: [{ value, label }], machines: [{ id, code, model, machine_type, is_active }], statuses: [...], sla_outcomes: [...] }`
  - `pagination`: `{ page, per_page, total, total_pages }`
  - `items[]`: `{ incident_id, ticket_code, machine_id, machine_code, machine_model, machine_type, machine_is_active, category, category_label, urgency, status, status_label, in_warranty_window, dispatch_level, is_level1_restocker, description, resolution_diagnosis, resolution_action, cancellation_notice, technician_alias, sla_tier, sla_tier_label, is_cold_chain_risk, effective_sla_target_minutes, net_resolution_seconds, pending_info_seconds, sla_outcome, created_at, resolved_at, closed_at, cancelled_at, effective_activity_at, can_open_service_sheet, has_current_service_sheet, service_sheet_signed, service_sheet_absent, service_sheets_count }`

### 2.2. Resumen Mensual de SLA (`GET /api/site/service-history/sla-summary?month=YYYY-MM`)
- **Respuesta `200 OK` (sin escritura en `audit_log`):**
  - `month`, `month_label`
  - `location`: `{ id, site_code, name, sla_tier, sla_tier_label }`
  - `summary`: `{ resolved_total, cancelled_total, sla_compliant_count, sla_breached_count, sla_compliance_pct, avg_net_mttr_seconds, cold_chain_total, cold_chain_compliant_count, cold_chain_breached_count, cold_chain_compliance_pct, has_cold_chain_alert, sat_resolved_total, signed_sheets_count, attested_absence_sheets_count, mixed_sla_tiers_in_month }`

### 2.3. Informe Mensual de SLA A4 (`GET /api/site/service-history/sla-report?month=YYYY-MM`)
- **Respuesta `200 OK` (registra `VIEW_SITE_SLA_REPORT` en `audit_log` sobre `ENTITY_LOCATION`):**
  - `generated_at`, `month`, `month_label`
  - `location`: `{ id, site_code, name, address, sla_tier, sla_tier_label }`
  - `summary`: mismo bloque que `2.2` sobre el 100 % del mes.
  - `by_machine[]`: `{ machine_id, machine_code, machine_model, machine_type, machine_is_active, resolved_count, compliant_count, breached_count, compliance_pct, avg_net_mttr_seconds, cold_chain_breached_count }`
  - `interventions_limit` (`200`), `interventions_total`, `interventions_truncated` (`bool`)
  - `interventions[]`: `{ incident_id, ticket_code, machine_code, machine_model, machine_is_active, category_label, status_label, dispatch_level, technician_alias, sla_tier_label, resolved_at, net_resolution_seconds, effective_sla_target_minutes, is_cold_chain_risk, sla_outcome, service_sheet_signed }`

### 2.4. Albarán A4 de Sede (`GET /api/site/incidents/{id}/service-sheet[?sheet_id=]`)
- **Respuesta `200 OK` (registra `VIEW_SERVICE_SHEET` en `audit_log` sobre `ENTITY_TICKET`):**
  - `ticket_code`, `status`, `current`
  - `document`: `{ version, ticket_code, resolved_at, location: { name, address }, machine: { code, model }, technician: { name: <alias enmascarado> }, diagnosis, action, parts: [{ name, quantity }] }`
  - `sheet`: `null` o `{ id, recorded_at, resolved_at, current, signed, signer_name, signer_document: <*****567A>, png_base64, absence_reason }`
  - `history[]`: `[{ id, recorded_at, resolved_at, signed, current }]`

---

## 3. Focos de Revisión y Riesgos Técnicos (*Review Focus*)

1. **Doble enmascaramiento y ausencia de fuga en hojas históricas (`D3`, `Q3`, `Q6`, `QA-4`, Art. V.4):** comprobar que `document.technician.name` usa `s.technician_id` de `incident_service_sheets` también cuando el ticket fue reabierto y desasignado (`assigned_technician_id = NULL`), sin exponer `technician_id` en el JSON, y que `signer_document` enmascara siempre dejando solo los últimos 4 caracteres (`*****567A` o `*` si longitud `<= 4`).
2. **Exclusión absoluta de `cancellation_reason` y PII (`Q2`, Art. V.4):** verificar mediante pruebas HTTP y constitucionales que ninguna respuesta incluye `cancellation_reason`, costes, códigos de pieza, destinos de taller, notas internas, causa raíz, custodia, zona, stock ni teléfonos/correos de terceros.
3. **Semántica `S7` frente a puerta de reapertura (`Q1`, `Q4`, `QA-1`):** validar que tras reabrir una incidencia con hoja firmada y volver a cerrarla sin firma o con ausencia, el KPI `signed_sheets_count` no la cuenta como firmada, mientras `ServiceSheetModal.js` sigue dejando elegir la visita histórica; y que durante la reapertura activa `MachineCard.js` muestre **«📄 Albarán anterior»** sin ensuciar la pestaña 4.
4. **Paridad SLA con Coordinación y prevalencia sanitaria (`D2`, `Q3`, `QA-2`, `QA-3`):** asegurar que `L1_RESTOCKER`, `L2_SAT` y correctivas con `preventive_order_id IS NOT NULL` computan en SLA/MTTR igual que `PdoMetricsRepository` (descontando `PENDING_INFO` y aplicando techo `240 min` de frío), mientras `by_machine` del Informe A4 ordena por incumplimientos térmicos primero (`Art. II.2`) e `interventions` conserva las `200` más recientes (`resolved_at DESC, id DESC`).
5. **Coordinación `@media print` y protección *stale* (`QA-4`):** verificar en navegador real que imprimir el Informe Mensual A4 no queda oculto ni en blanco por el selector `body:has(.vg-service-sheet__paper)` de `service-sheet.css`, y que cambios rápidos de mes o filtro en `LocationServiceHistoryTab.js` descartan respuestas atrasadas.
6. **Pines del Service Worker `v40` y guardas globales (`RNF-04`, `RNF-05`):** actualizar cualquier test existente que fije `vendguard-app-shell-v39` tras subir a `v40`, y mantener en verde `AuditActionCatalogTest`, `OfflinePwaAssetsAndUiGuardTest`, `DesignTokenDebtRatchetTest`, `FrontendTemplateCompileTest` y `PostgresSchemaTest`.

---

## 4. Estrategia de Verificación y Batería de Pruebas

| Nivel | Suite / Fichero a Crear | Cobertura Principal |
| :--- | :--- | :--- |
| **Unit PHP** | `tests/unit/SiteServiceHistoryDomainTest.php` | `SiteServiceHistoryFilterValidator` (`400 INVALID_FILTER_PARAMS`, `400 INVALID_SHEET_ID`, mes por defecto `Europe/Madrid`, `all`, recorte `#` en `q`, paginación `1..50`); `SiteServiceHistoryCalculator` (SLA neto M11/M30, techo `240 min`, `CANCELLED`/`CLOSED` sin `resolved_at` en `null`, `in_warranty_window <= 48 h`, alias `L1_RESTOCKER` vs `L2_SAT`, nota neutra `Q2`, regla `S7` `Q4`, orden sanitario `QA-3`, tope `200` `Q6`, `mixed_sla_tiers_in_month`); `SiteServiceSheetProjector` (lista blanca, `parts` solo nombre+qty, técnico enmascarado, `signer_document` enmascarado `Q6`). |
| **Integración PDO** | `tests/integration/PdoSiteServiceHistoryRepositoryTest.php` | PostgreSQL hermético (`Europe/Madrid`): aislamiento estricto por `location_id`, `i.deleted_at IS NULL`, `preventive_order_id IS NOT NULL` incluido (`QA-2`), exclusión de `preventive_maintenance_orders`, máquinas en baja lógica con etiqueta `is_active = false`, `LATERAL` de regla `S7` (`Q4`), `s.technician_id` en hojas históricas (`QA-4`), escape `ILIKE` de `%`/`_`/`\` en `q`, `findIncidentIdsWithPreviousSheets` (`QA-1`) y `available_months` (12 meses + históricos). |
| **Servicio & Auditoría** | `tests/unit/SiteServiceHistoryServiceTest.php` | Orquestación de las 4 operaciones: `getMonthlySlaSummary` sin escritura en `audit_log`, `getMonthlySlaReport` escribiendo `VIEW_SITE_SLA_REPORT` (`ENTITY_LOCATION`), `getServiceSheet` escribiendo `VIEW_SERVICE_SHEET` (`ENTITY_TICKET`), bloqueos `403 SITE_MISMATCH`, `404 INCIDENT_NOT_FOUND`/`SERVICE_SHEET_NOT_FOUND`, `422 SERVICE_SHEET_NOT_AVAILABLE`/`SERVICE_SHEET_NOT_AVAILABLE_L1`, acceso `Q1` en reabiertas con hoja previa y lectura de hoja histórica por `?sheet_id=`. |
| **API HTTP** | `tests/integration/SiteServiceHistoryApiTest.php` | Enrutado real en `AppRouter` (`/sla-summary` y `/sla-report` antes que `/service-history`), `401 UNAUTHORIZED` sin sesión o con JWT interno (`COORDINATOR`/`TECHNICIAN`/`RESTOCKER`), `403 SITE_MISMATCH` inter-sede, `200 OK` vacío con `machine_id` de otra sede (`C2`), `400`/`404`/`422`, `500` seguro sin SQL, proyección de `parts` en albarán y auditoría real persistida en `audit_log`, más `has_previous_service_sheet` en `/api/locations/{site_code}/machines`. |
| **Blindaje Constitucional** | `tests/integration/SiteServiceHistoryConstitutionalTest.php` | Art. II (techo 240 min frío, aviso y ordenación sanitaria `QA-3`), Art. III (`i.deleted_at IS NULL`, bajas lógicas, eventos inmutables `VIEW_SERVICE_SHEET` y `VIEW_SITE_SLA_REPORT`, cero borrados), Art. IV (**61 tablas / 67 ENUM / 38 migraciones intactas**, 0 DDL, 0 dependencias externas), Art. V.4 (ausencia absoluta en respuestas HTTP de `cancellation_reason`, DNI completo, nombres reales de operarios, costes, códigos de pieza, notas internas, causa raíz, custodia, zonas, stock y PII) y Art. VI (integridad de ficheros protegidos). |
| **Rendimiento SQL** | `tests/integration/SiteServiceHistoryPerformanceTest.php` | Medición multi-iteración sobre PostgreSQL real (histórico paginado, resumen mensual e informe A4 con parque representativo) certificando `p95 < 250 ms` bajo `0 DDL`. |
| **Frontend ESM y Guardas SW** | `tests/frontend/site_service_history_tab.test.mjs` + guardas (`AuditActionCatalogTest`, `OfflinePwaAssetsAndUiGuardTest`, `DesignTokenDebtRatchetTest`, `FrontendTemplateCompileTest`, `MobileShellLayoutGuardTest`, `ApiContractDriftGuardTest`) | Montaje de `LocationPortalView.js` (4.ª pestaña), `LocationServiceHistoryTab.js` (selector único `YYYY-MM`, conmutador `month=all`, 5 KPIs, alerta frío, tabla paginada, stale guard), `MachineCard.js` (botón `📄 Albarán anterior` `QA-1`), `ServiceSheetModal.js` (`audience="site"` + selector de visitas históricas), `SiteMonthlySlaReportModal.js` (aviso perfiles mixtos, aviso `200` truncado, `window.print()`), catálogo `AuditActionLabels.js` y `sw.js` `v40`. |
| **Navegador `360 × 800` y `1440 × 900`** | `tests/integration/SiteServiceHistoryLayoutBrowserTest.php` + `tests/Support/SiteServiceHistoryLayoutBrowserRunner.mjs` + `tests/frontend/site_service_history_layout_harness.html` | Renderizado real en Chromium headless a `360 × 800 px` y `1440 × 900 px`: cero desbordamiento horizontal (`scrollWidth <= clientWidth`), objetivos táctiles `>= 44 px`, cambio entre pestañas, filtros, paginación, apertura de `ServiceSheetModal` (`audience="site"` con cambio de visita histórica), apertura de `SiteMonthlySlaReportModal`, verificación de estilos `@media print` (sin hoja en blanco) y consola sin errores. |
