# ESPECIFICACIÓN FUNCIONAL: CUADRO DE EXPLOTACIÓN Y RENTABILIDAD REAL POR MÁQUINA Y SEDE (`MACHINE & SITE UNIT ECONOMICS BI`)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)
**Módulo:** 42 · Cuenta de Explotación y Rentabilidad Real por Máquina y Sede (*Machine & Site Unit Economics BI*)
**Documento Canónico:** `specs/42-machine-site-unit-economics-bi/spec.md` (y su espejo `specs/functional/machine_site_unit_economics_bi_spec.md`)
**Versión:** 1.4 · Inclusión de las bajas lógicas en el contador sanitario territorial sobre la v1.3, que conserva la precisión RBAC del canal de sede (`401 UNAUTHORIZED`) de la v1.2, las 6 Decisiones de Diseño (`D1`–`D6`), los 6 Casos Límite (`C1`–`C6`), las 6 Resoluciones de Ambigüedad (`Q1`–`Q6`) y las 6 Resoluciones de Auditoría QA (`QA-1`–`QA-6`) consensuadas con el Product Owner<br>
**Estado:** Especificación Funcional v1.4 aprobada por el Product Owner el 2026-12-12 · Puerta de Aprobación SDD Fase 2 superada<br>
**Fecha:** Diciembre 2026
**Origen:** Funcionalidad 31 del catálogo [`docs/features_pendientes.md`](../../docs/features_pendientes.md) (Bloque 6 · Evolución Operativa, Trazabilidad APPCC, Rentabilidad y Auditoría Local sin Hardware IoT)
**Alineación Constitucional:**
- **Art. I (Supremacía SDD e inadmisibilidad de código simulado):** Ninguna línea de código de producción, prueba o script de despliegue podrá crearse ni modificarse antes de la aprobación expresa de esta especificación por parte del Product Owner (Puerta de Aprobación Fase 2). Toda cifra del cuadro de explotación procede exclusivamente de agregaciones reales sobre PostgreSQL/Supabase, sin *mocks*, estimaciones ficticias ni datos simulados en rutas de producción.
- **Art. II (Precaución y prioridad sanitaria absoluta):** Las visitas abortadas por rotura térmica (`ABORTED_THERMAL_BREACH`, Módulo 34) quedan excluidas del cómputo de coste de producto cargado. Las mermas derivadas de actuaciones sanitarias APPCC (Módulo 29: `BIOLOGICAL_CLOCK_4H`, `PREVENTIVE_NON_CONFORMITY`, `MANUAL_SANITARY_LOCK`) y de retiradas transversales de lote (Módulo 41: `BATCH_RECALL`) mantienen visibilidad diferenciada e independiente frente a la merma comercial sin provocar doble descuento contable ni subordinar jamás los protocolos sanitarios a criterios de rentabilidad económica (Art. II.2). Asimismo, al tratarse de un cuadro analítico retrospectivo, `by_machine` conserva la ordenación financiera pura para no distorsionar el ranking de pérdidas, mientras que la interfaz y el resumen exponen tanto el aviso sanitario territorial en cabecera (`summary.sanitary_alert_machines_count`, `QA-1`) como las insignias sanitarias explícitas por fila (`has_sanitary_alert`) siempre que una máquina esté en `QUARANTINE` o registre merma `M29`/`M41` (`Q4`).
- **Art. III.1, III.2 y III.3 (Inviolabilidad de datos, baja lógica y auditabilidad):** Motor BI estrictamente de solo lectura sobre registros históricos inmutables. Toda máquina, sede o zona operativa con baja lógica (`is_active = FALSE` o `deleted_at IS NOT NULL`) que registre actividad económica, sanitaria o de auditoría en el periodo consultado permanece incluida en cálculos, tablas y selectores con la insignia *«Baja»*. Para conciliar el Art. III.3 con el compromiso de **0 DDL** del Art. IV (`QA-2`), toda exportación CSV queda registrada en `audit_log` reutilizando `AuditEvent::ENTITY_MACHINE_CASH_COLLECTION` con `entity_id = 0` (`AuditEvent::forGlobalExport()`) bajo la acción `EXPORT_UNIT_ECONOMICS_BI_CSV`, catalogada en `AuditActionLabels.js`.
- **Art. IV (Minimalismo tecnológico y cero bloatware):** Cero tablas nuevas, cero vistas materializadas y cero migraciones DDL, conservando intacto el esquema canónico de **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones**. Backend en PHP 8.2+ POO puro (`declare(strict_types=1);`) con PDO nativo; frontend en Vue 3 ES Modules sin *bundlers* ni librerías externas nuevas, reutilizando `window.Chart` local precacheado en el Service Worker y leyendo los tokens CSS del sistema de diseño mediante `getComputedStyle`.
- **Art. V.4 (Privacidad y segregación de datos):** Acceso exclusivo para el rol `COORDINATOR`. Sin sesión, con token interno inválido o con token de sede (`site_token_`) la respuesta es `401 UNAUTHORIZED`: `LOCATION_RESPONSIBLE` no es un rol del canal interno. Los roles internos `RESTOCKER` y `TECHNICIAN` reciben `403 FORBIDDEN`; el canal público QR no presenta credencial interna y también recibe `401`. Opacidad total de ingresos arqueados, costes de producto, costes técnicos, reintegros digitales, márgenes netos y clasificaciones de rentabilidad frente a cualquier actor ajeno a Coordinación. Descarga CSV autenticada exclusivamente mediante `fetch` + `Blob` con aviso explícito de confidencialidad interna Art. V.4.
- **Art. VI (Delimitación del alcance):** Quedan expresamente fuera de esta especificación las migraciones DDL, costes fijos estructurales (alquileres/comisiones de sede, coste por hora de personal o amortización de flota), el Informe Ejecutivo A4 (`ExecutiveReportModal.js`), comparativas periodo-vs-periodo, telemetría IoT del Bloque 5 y acciones de edición de planogramas o traslado de máquinas desde la vista BI.
- **Art. VII (Cláusula de enmienda constitucional):** Esta especificación respeta íntegramente los preceptos constitucionales vigentes sin alterarlos ni suspenderlos.

---

## 1. Contexto y Objetivo

### 1.1. El Problema (Por qué)

Tras completar los módulos operativos y sanitarios hasta el Módulo 41, VendGuard registra en sus **61 tablas** toda la huella económica unitaria de cada máquina del parque: efectivo real arqueado en caja central (`machine_cash_collections`, Módulo 35), coste unitario congelado del producto cargado en ruta (`machine_restock_visit_items`, Módulos 32 y 34), mermas comerciales en ruta (Módulo 34), mermas sanitarias APPCC y por retirada transversal de lotes (`sanitary_spoilage_records`, Módulos 29 y 41), coste congelado de repuestos instalados en correctivo y preventivo (`incident_replaced_parts`, Módulo 06), ahorro neto por reacondicionamiento en taller (`workshop_repair_items`, Módulo 27), reintegros digitales abonados al cliente final (`refund_requests`, Módulo 08) y ventas totales volcadas mediante auditoría local EVA-DTS `.dex` (`machine_dex_audits`, Módulo 39).

Sin embargo, el Coordinador de Operaciones carece de una cuenta de explotación consolidada que responda cuatro necesidades críticas de negocio:

1. **¿Cuánto gana o pierde realmente cada máquina, modelo, sede y zona?** Hoy los ingresos y los distintos centros de coste viven aislados en sus respectivas consolas y módulos, impidiendo conocer el margen operativo neto real por unidad de explotación.
2. **¿Cómo evitar dobles conteos contables al cruzar carga, mermas, arqueos y reintegros?** Si se descuenta el coste total del producto cargado en la máquina y al mismo tiempo se vuelven a restar las mermas comerciales/sanitarias, se penaliza dos veces el mismo género; igualmente, descontar los faltantes de caja sobre el efectivo ya contado en cámara o los reintegros en mano ya detraídos de la bolsa distorsionaría el resultado real.
3. **¿Qué máquinas son «vampiro» (deficitarias reales) frente a máquinas recién cargadas sin arqueo?** Una máquina abastecida recientemente que aún no ha tenido ningún arqueo cerrado en cámara mostraría saldo negativo si no se distingue `NO_AUDIT` de `DEFICIT_VAMPIRE`, generando falsas alarmas operativas.
4. **¿Qué acción correctiva prioritaria corresponde cuando una máquina pierde dinero o está en vigilancia?** Sin una regla determinista por causa dominante (coste técnico neto SAT, tasa de merma sobre carga, tasa de reintegros digitales o baja facturación estructural), el coordinador debe cruzar manualmente múltiples pestañas para diagnosticar el origen del déficit.

### 1.2. El Objetivo (Qué)

Implantar el **Módulo 42 · Cuenta de Explotación y Rentabilidad Real por Máquina y Sede** como un motor BI de solo lectura, sin migraciones DDL, articulado sobre cuatro pilares:

| Pilar | Capacidad Entregada |
| :--- | :--- |
| **1. Cuenta de Explotación sin Dobles Conteos (`D1`, `D2`)** | Cálculo del **Margen Operativo Neto** cruzando ingresos arqueados en cámara (`M35`) frente a producto cargado (`M34`), repuestos SAT (`M06`), ahorro neto de taller (`M27`) y reintegros digitales pagados (`M08`), exponiendo mermas (`M34`/`M29`/`M41`), descuadres (`M35`), bolsas pendientes (`M35`) y referencia `.dex` (`M39`) como contexto informativo sin doble resta. |
| **2. Semáforo en 4 Estados y Detección de «Máquinas Vampiro» (`D3`)** | Clasificación determinista (`NO_AUDIT`, `DEFICIT_VAMPIRE`, `WATCHLIST < 15,00 %`, `PROFITABLE >= 15,00 %`) que protege contra falsos positivos sin arqueo y asigna una sugerencia accionable prioritaria a cada equipo deficitario o en vigilancia. |
| **3. Agregación Multidimensional Consistente (`D4`, `C4`)** | Análisis unificado por **Máquina**, **Modelo**, **Sede** y **Zona Territorial** (con recomputación exacta del margen porcentual sobre totales agregados y contadores de estado por grupo), compartido al céntimo entre JSON y CSV. |
| **4. Sub-pestaña en `CoordinatorMetricsView.js`, Chart.js y CSV (`D4`, `D5`, `D6`)** | Sub-pestaña **«💹 Rentabilidad y Explotación»** exclusiva de `COORDINATOR`, barra de filtros propia, 2 gráficos `window.Chart`, exportación CSV `UTF-8 BOM` anti-fórmulas auditada (`EXPORT_UNIT_ECONOMICS_BI_CSV`) y motor SQL independiente por fuente sin DDL (`p95 < 250 ms`). |

---

### 1.3. Resumen de Decisiones de Diseño (`D1`–`D6`), Casos Límite (`C1`–`C6`), Resoluciones de Ambigüedad (`Q1`–`Q6`) y Auditoría QA (`QA-1`–`QA-6`)

| Clave | Decisión Consensuada | Regla Operativa Concreta |
| :--- | :--- | :--- |
| **`D1`** | **Ingreso Bruto Auditado en Cámara y Contexto Informativo (`M35` + `M39`)** | El ingreso bruto (`vault_revenue_eur`) suma exclusivamente `machine_cash_collections.vault_counted_eur` de recaudaciones cerradas (`status IN ('RECONCILED_OK', 'DISCREPANCY_FLAGGED')`) filtradas por `collected_at`. Las bolsas pendientes (`status IN ('SEALED_IN_ROUTE', 'DELIVERED_TO_VAULT')`) nunca suman al ingreso y se reportan en `pending_vault_collections_count` a nivel territorial (`Q2`) con aviso destacado si `> 0`. Las ventas `.dex` (`machine_dex_audits.delta_sales_eur` con `status = 'ACTIVE'`, `delta_sales_eur IS NOT NULL` y `out_of_order_sync = FALSE`, `Q5`, filtradas por `captured_at`) nunca se mezclan en el P&L; se exponen solo en la tabla de máquinas como referencia informativa `dex_reference_sales_eur` (`null` si no hay `.dex` elegible en el periodo), `dex_vs_vault_gap_eur = ROUND(dex_reference_sales_eur - vault_revenue_eur, 2)` y `dex_has_counter_reset_warning` (`true` si algún volcado incluido tiene `counter_reset_detected = TRUE`). |
| **`D2`** | **Fórmula del Margen Operativo Neto sin Dobles Conteos (`M35`, `M34`, `M06`, `M27`, `M08`, `M29`, `M41`)** | `net_operating_margin_eur = ROUND(vault_revenue_eur - loaded_product_cost_eur - sat_replaced_parts_cost_eur + workshop_net_savings_eur - digital_refunds_paid_eur, 2)`. Asimismo, `net_technical_cost_eur = ROUND(sat_replaced_parts_cost_eur - workshop_net_savings_eur, 2)` bajo devengo puro sin suelo en `0,00 €` (`Q1`: admite valor negativo si el ahorro de taller resuelto en el periodo supera el gasto SAT del mismo rango) y `total_net_costs_eur = ROUND(loaded_product_cost_eur + sat_replaced_parts_cost_eur - workshop_net_savings_eur + digital_refunds_paid_eur, 2)`, garantizando `net_operating_margin_eur === ROUND(vault_revenue_eur - total_net_costs_eur, 2)`. La rentabilidad porcentual es `net_margin_pct = vault_revenue_eur > 0 ? ROUND((net_operating_margin_eur / vault_revenue_eur) * 100, 2) : null` (`—` en UI si `vault_revenue_eur == 0`). Las mermas (`M34` comercial, `M29` térmica/preventiva/manual y `M41` `BATCH_RECALL`), los descuadres de caja (`M35.discrepancy_eur`) y el efectivo entregado en conserjería (`M35.reception_cash_delivered_eur` / `REFUNDED_IN_HAND`) nunca vuelven a restarse del margen. |
| **`D3`** | **Semáforo de Rentabilidad (4 Estados), Máquinas Vampiro y Sugerencias Deterministas** | Umbral fijo en dominio `WATCHLIST_MARGIN_THRESHOLD_PCT = 15.00` (0 DDL). Estados excluyentes: `NO_AUDIT` (`reconciled_collections_count === 0`, `is_vampire = false`, `recommendation_code = 'NONE'`); `DEFICIT_VAMPIRE` (`reconciled_collections_count >= 1 && net_operating_margin_eur < 0.00`, `is_vampire = true`); `WATCHLIST` (`reconciled_collections_count >= 1 && net_operating_margin_eur >= 0.00 && (net_margin_pct === null \|\| net_margin_pct < 15.00)`, `is_vampire = false`); `PROFITABLE` (`reconciled_collections_count >= 1 && net_margin_pct !== null && net_margin_pct >= 15.00`, `is_vampire = false`, `recommendation_code = 'NONE'`). Para `DEFICIT_VAMPIRE` y `WATCHLIST` se asigna `recommendation_code` por orden estricto de prioridad: (1) `REVIEW_TECHNICAL_COSTS`, (2) `ADJUST_PLANOGRAM_SPOILAGE`, (3) `REVIEW_PAYMENT_REFUNDS`, (4) `EVALUATE_RELOCATION_OR_CONTRACT`. |
| **`D4`** | **Agrupación en 4 Dimensiones y Ubicación en UI (`CoordinatorMetricsView.js`)** | Dimensiones calculadas: `by_machine`, `by_model` (agrupación normalizada por `UPPER(TRIM(model))` conservando etiqueta visible), `by_location` y `by_zone` (`Sin zona` cuando `zone_id IS NULL`). Sub-pestaña **«💹 Rentabilidad y Explotación»** (`activeSubTab === 'unit-economics-bi'`, `data-testid="tab-unit-economics-bi"`) en `CoordinatorMetricsView.js`, renderizando `CoordinatorUnitEconomicsBiTab.js` (registrado en `public/sw.js`, caché `vendguard-app-shell-v39`), ocultando la barra superior global de SAT mientras `activeSubTab` sea `'restocking-bi'` o `'unit-economics-bi'`. Filtros propios: `from`, `to`, `zone_id`, `location_id` (en cascada sobre `zone_id`), `machine_type` y `profitability_status`. |
| **`D5`** | **Gráficos `window.Chart` y Exportación CSV `UTF-8 BOM` Auditada** | 2 gráficos `window.Chart` leyendo tokens CSS vía `getComputedStyle` con degradación limpia a aviso accesible si falta `window.Chart`: (1) **Descomposición P&L del Periodo** y (2) **Top 10 Máquinas por Margen Neto (€)** con conmutador *Peores (Déficit / Vampiros)* vs. *Mejores (Más Rentables)*. Descarga CSV autenticada (`fetch` + `Blob`) en `GET /api/coordinator/metrics/unit-economics/export`: `text/csv; charset=UTF-8`, BOM `\xEF\xBB\xBF`, separador `;`, neutralización anti-fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r` prefijados con `'`), aviso confidencial Art. V.4 y 5 secciones. Auditoría inmutable en `audit_log` vía `AuditEvent::forGlobalExport()` con `entity_type = AuditEvent::ENTITY_MACHINE_CASH_COLLECTION`, `entity_id = 0`, acción `EXPORT_UNIT_ECONOMICS_BI_CSV`, filtros normalizados y sello `Europe/Madrid`, catalogada en `AuditActionLabels.js`. |
| **`D6`** | **0 Migraciones DDL y Motor de Consultas Independientes por Fuente (Patrón M38)** | `PdoUnitEconomicsBiRepository` ejecuta una consulta agregada `GROUP BY machine_id` independiente por cada fuente (catálogo de máquinas, `M35` cerradas y pendientes, `M34` carga y merma comercial, `M29`/`M41` merma sanitaria y recall, `M06` repuestos instalados, `M27` ahorro de taller, `M08` reintegros digitales pagados y `M39` referencia `.dex` activa) y delega el cruce en memoria PHP a `UnitEconomicsBiCalculator`, evitando productos cartesianos y consultas *N+1*, preservando **0 DDL** y garantizando identidad numérica exacta entre JSON y CSV. |
| **`C1`** | **Fechas de Corte (`Europe/Madrid`)** | Ventana por defecto de los últimos `30` días naturales (`today - 29` hasta `today`, inclusivo). Intervalo semiabierto `[from 00:00:00, (to + 1 día) 00:00:00)` en `Europe/Madrid` aplicado a: `collected_at` (`M35`), `completed_at` (`M34`), `installed_at` (`M06`), `resolved_at` (`M27`), `paid_at` (`M08`), `created_at` (`M29`/`M41`) y `captured_at` (`M39`). |
| **`C2`** | **Históricos, Bajas Lógicas, Atribución Territorial y Ordenación** | Toda máquina, sede o zona con baja lógica (`is_active = FALSE` o `deleted_at IS NOT NULL`) que registre actividad en el periodo entra en cálculos, tablas y `available_filters` con etiqueta *«Baja»* (Art. III). Sede y zona se resuelven por el vínculo vigente en `machines.location_id` y `locations.zone_id` (`Sin zona` si es nulo). `by_machine` incluye toda máquina con `>= 1` registro en cualquiera de las fuentes en el periodo; las máquinas activas sin pausa estacional con cero movimientos quedan fuera de `by_machine` y se contabilizan en `summary.silent_active_machines_count` (`Q3`). `by_machine` conserva orden financiero puro (`Q4`): `DEFICIT_VAMPIRE` (`net_operating_margin_eur ASC`), `WATCHLIST` (`net_margin_pct ASC`, `net_operating_margin_eur ASC`), `PROFITABLE` (`net_operating_margin_eur DESC`), `NO_AUDIT` (`total_net_costs_eur DESC`), desempate por `machine_code ASC`, exponiendo `sanitary_status` y `has_sanitary_alert`. |
| **`C3`** | **Validación Fail-Fast, Filtro de Estado y Periodos Vacíos** | `400 INVALID_FILTER_PARAMS` solo por errores sintácticos: falta una fecha del par `from`/`to`, formato distinto de `YYYY-MM-DD`, fecha civil imposible, `from > to`, rango `> 366` días naturales inclusivos (`to > today` admitido), `zone_id`/`location_id` no entero positivo, o `machine_type`/`profitability_status` fuera de lista blanca. IDs positivos inexistentes o cruce incompatible `zone_id`+`location_id` devuelven `200 OK` vacío (`Q6`). Cuando se filtra `profitability_status`, cada máquina se clasifica primero sobre sus datos reales y luego `by_machine` se filtra a ese estado, recalculando `summary`, `charts`, `by_model`, `by_location` y `by_zone` sobre ese subconjunto, excepto `pending_vault_collections_count` y `silent_active_machines_count` que se mantienen siempre en ámbito territorial (`Q2`, `Q3`). Un periodo válido sin actividad devuelve `200 OK` vacío coherente (`0`, `0.00`, `null`/`—`) y CSV con cabeceras. |
| **`C4`** | **Recomputación de Márgenes en Agrupaciones (`by_model`, `by_location`, `by_zone`)** | Los importes de grupo son sumas aditivas exactas de las máquinas incluidas. El porcentaje `net_margin_pct` de grupo se recalcula siempre sobre los totales del grupo (`group_vault_revenue_eur > 0 ? ROUND(group_net_margin_eur / group_vault_revenue_eur * 100, 2) : null`), nunca promediando porcentajes individuales. Cada fila agrupada expone los 4 contadores de estado (`vampire_machines_count`, `watchlist_machines_count`, `profitable_machines_count`, `no_audit_machines_count`) y ordena por `vampire_machines_count DESC`, `net_operating_margin_eur ASC` y etiqueta del grupo `ASC`. |
| **`C5`** | **RBAC, Privacidad Art. V.4 y Errores** | `401 UNAUTHORIZED` sin sesión, con token interno inválido o con token de sede (`site_token_`); `403 FORBIDDEN` para los roles internos `RESTOCKER` y `TECHNICIAN`; `500 INTERNAL_SERVER_ERROR` genérico sin filtrar trazas SQL al cliente. |
| **`C6`** | **Fronteras Explícitas (*Non-Goals*, Art. VI)** | Excluidos: migraciones DDL, vistas materializadas o cachés persistentes; costes fijos (alquileres/comisiones de sede, coste por hora de personal, combustible o amortización); Informe Ejecutivo A4 (`ExecutiveReportModal.js`); comparativas entre periodos; telemetría IoT Bloque 5; formularios de edición de planogramas o traslados de máquinas desde BI; vistas o endpoints para roles distintos de `COORDINATOR`. |

#### Resoluciones de Ambigüedad (`Q1`–`Q6`)

| Clave | Caso Límite Analizado | Resolución Definitiva Consensuada |
| :--- | :--- | :--- |
| **`Q1`** | **Desfase temporal entre sustitución SAT (`M06`) y ahorro de taller (`M27`)** | Se aplica devengo puro sin suelo en `0,00 €`: `net_technical_cost_eur = ROUND(sat_replaced_parts_cost_eur - workshop_net_savings_eur, 2)` puede resultar negativo si un reacondicionamiento resuelto en el periodo (`resolved_at`) supera el gasto de repuestos instalados (`installed_at`) en esa misma ventana. Las sumas mensuales concilian al céntimo con el acumulado anual y `workshop_net_savings_eur` se expone en columna propia. |
| **`Q2`** | **Alcance de `profitability_status` frente al aviso de bolsas `M35` pendientes** | Filtrar `profitability_status` recalcula `summary`, `charts`, `by_machine`, `by_model`, `by_location`, `by_zone` y CSV sobre el subconjunto coincidente, **salvo** `summary.pending_vault_collections_count` (y el aviso visible de bolsas pendientes), que se mantiene siempre en el ámbito territorial (`from`, `to`, `zone_id`, `location_id`, `machine_type`, inmune a `profitability_status`) para no ocultar arqueos pendientes de máquinas `NO_AUDIT`. |
| **`Q3`** | **Máquinas activas con cero actividad en el periodo** | Las máquinas activas sin pausa estacional (`is_active = TRUE AND deleted_at IS NULL AND is_seasonal_pause = FALSE`) del ámbito territorial con cero movimientos en todas las fuentes dentro de `[from, to]` quedan fuera de `by_machine` (evitando filas vacías en rangos cortos), pero se contabilizan en `summary.silent_active_machines_count` (ámbito territorial, inmune a `profitability_status`). |
| **`Q4`** | **Prevalencia sanitaria (`Art. II.2`) frente al ranking financiero en `by_machine`** | `by_machine` mantiene ordenación financiera estricta (`DEFICIT_VAMPIRE` → `WATCHLIST` → `PROFITABLE` → `NO_AUDIT`) para preservar el ranking de pérdidas y expone `sanitary_status` más `has_sanitary_alert` (`sanitary_status === 'QUARANTINE' \|\| sanitary_spoilage_eur > 0.00 \|\| batch_recall_spoilage_eur > 0.00`) para renderizar insignias sanitarias destacadas en UI y CSV. |
| **`Q5`** | **Volcados `.dex` (`M39`) fuera de orden (`out_of_order_sync`) o con reinicio de contador** | La referencia `.dex` (`dex_reference_sales_eur`) suma `delta_sales_eur` exclusivamente sobre `machine_dex_audits` con `status = 'ACTIVE' AND delta_sales_eur IS NOT NULL AND out_of_order_sync = FALSE` (admitiendo `PREVIOUS_AUDIT` y `RESET_FALLBACK`), evitando solapamientos por sincronización tardía, y expone `dex_has_counter_reset_warning = true` si algún volcado incluido tiene `counter_reset_detected = TRUE`. |
| **`Q6`** | **IDs positivos inexistentes o cruce territorial contradictorio (`zone_id` + `location_id`)** | La validación HTTP es estrictamente sintáctica (`400 INVALID_FILTER_PARAMS`); cualquier entero positivo inexistente en BD o una combinación `zone_id` + `location_id` sin coincidencia devuelve `200 OK` vacío coherente (`0`, `0.00`, `null`/`—`) y CSV descargable con cabeceras (mismo criterio que Módulo 38). |

#### Resoluciones de Auditoría QA (`QA-1`–`QA-6`)

| Clave | Hallazgo Auditado | Resolución Definitiva Consensuada |
| :--- | :--- | :--- |
| **`QA-1`** | **Tensión Art. II.2 (*Prevalencia de la salud*) frente a `Q4` en `by_machine`** | Se mantiene la ordenación financiera pura en `by_machine` + insignia por fila (`has_sanitary_alert`), y se incorpora un **aviso sanitario visible en cabecera** alimentado por `summary.sanitary_alert_machines_count` (ámbito territorial `from`, `to`, `zone_id`, `location_id`, `machine_type`, inmune a `profitability_status`, contabilizando todas las máquinas del ámbito, activas o con baja lógica (`is_active = FALSE` o `deleted_at IS NOT NULL`), que estén en `QUARANTINE` o registren merma `M29`/`M41 > 0` en el periodo, incluidas las cuarentenas sin actividad). |
| **`QA-2`** | **Tensión Art. III.3 (*Auditabilidad*) frente a Art. IV (`0 DDL` en `audit_entity_type`)** | Siguiendo el precedente de M38 (`QA-1`), se reutiliza `AuditEvent::ENTITY_MACHINE_CASH_COLLECTION` con `entity_id = 0` (`AuditEvent::forGlobalExport()`) y acción `EXPORT_UNIT_ECONOMICS_BI_CSV`, catalogada en `public/assets/js/utils/AuditActionLabels.js`, conservando intactas las **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones**. |
| **`QA-3`** | **Corrección funcional de `ADJUST_PLANOGRAM_SPOILAGE` en `RF-03.2`** | La regla 2 evalúa **exclusivamente merma comercial `M34`** (`commercial_spoilage_eur / loaded_product_cost_eur >= 0.15`), excluyendo mermas térmicas/preventivas (`M29`) y retiradas de lote del fabricante (`M41 BATCH_RECALL`) para evitar falsas sugerencias de recorte de planograma. |
| **`QA-4`** | **Exclusión de máquinas `NO_AUDIT` en Gráfico 2 (Top 10)** | El Gráfico 2 (*Peores* y *Mejores*) evalúa únicamente máquinas con al menos un arqueo cerrado (`reconciled_collections_count >= 1`, excluyendo `NO_AUDIT`). Si no hay máquinas auditadas en el filtro activo, muestra el aviso limpio *«Sin máquinas con arqueo cerrado en el filtro activo»*. |
| **`QA-5`** | **Inclusión `NO_AUDIT` por bolsa pendiente `M35` o `.dex` `M39` elegible** | Toda máquina con únicamente una bolsa `M35` pendiente o un volcado `.dex` `M39` elegible (`ACTIVE`, `delta_sales_eur IS NOT NULL`, `out_of_order_sync = FALSE`) permanece en `by_machine` como `NO_AUDIT` y sale de `silent_active_machines_count`, visibilizando su actividad operativa sin contaminar el ranking de vampiros ni el Gráfico 2. |
| **`QA-6`** | **Cierres deterministas de contratos, UI y rendimiento** | **(a)** Etiqueta visible en `by_model`: `TRIM(model)` de la máquina con menor `machine_code ASC` dentro de cada grupo `UPPER(TRIM(model))`; **(b)** `dex_reference_sales_eur` y `dex_vs_vault_gap_eur` son exclusivos de `by_machine` (omitidos en `summary`, `by_model`, `by_location`, `by_zone` y Secciones 1, 3–5 del CSV), y `by_location`/`by_zone` exponen `is_active`; **(c)** `available_filters.locations` devuelve todas las sedes elegibles con `zone_id` para cascada en cliente (patrón M38); **(d)** `summary.pending_vault_collections_count`, `summary.silent_active_machines_count` y `summary.sanitary_alert_machines_count` quedan declarados como contadores territoriales diferenciados de `by_machine` filtrada; **(e)** el Gráfico 1 admite valores negativos en eje para `Coste Técnico Neto` (`Q1`) y `Margen Operativo Neto`; **(f)** en `M08`, filas históricas `PAID_DIGITAL` con `paid_at IS NULL` quedan fuera de `[from, to]` y se aplica `COALESCE(paid_amount, 0.00)`; **(g)** la ausencia de índices dedicados en `completed_at`, `resolved_at`, `paid_at` y `sanitary_spoilage_records.created_at` bajo `0 DDL` se certifica con `UnitEconomicsBiPerformanceTest` (`p95 < 250 ms`). |

---

## 2. Usuarios y Roles Implicados (Matriz de Privacidad Art. V.4)

| Usuario / Rol | Relación con el Módulo | Reglas de Privacidad y Permisos (Art. V.4) |
| :--- | :--- | :--- |
| **📊 Coordinador de Operaciones (`COORDINATOR`)** | Consulta la sub-pestaña **«💹 Rentabilidad y Explotación»**, filtra por rango de fechas, zona, sede, tipología de máquina y estado de rentabilidad, cambia de agrupación (Máquina, Modelo, Sede, Zona), analiza KPIs y gráficos, y descarga el CSV multi-sección. | Único rol autorizado para invocar `GET /api/coordinator/metrics/unit-economics` y `GET /api/coordinator/metrics/unit-economics/export`. Toda descarga queda auditada en `audit_log` (Art. III.3). |
| **📦 Cargador / Reponedor de Ruta (`RESTOCKER`)** | Sin acceso al módulo BI económico. | **Bloqueo RBAC (`403 FORBIDDEN`):** opacidad absoluta sobre efectivo arqueado en cámara, costes de producto cargado, márgenes y ranking económico de máquinas o sedes. |
| **🔧 Técnico de Campo SAT (`TECHNICIAN`)** | Sin acceso al módulo BI económico. | **Bloqueo RBAC (`403 FORBIDDEN`):** los endpoints de cuenta de explotación permanecen inaccesibles para el rol técnico. |
| **🏢 Responsable de Sede (`LOCATION_RESPONSIBLE`) y Canal Público QR** | Ninguna interacción con el módulo. | **Bloqueo de canal (`401 UNAUTHORIZED`) y opacidad total (Art. V.4):** el token de sede (`site_token_`) no es una credencial interna y `InternalAuthMiddleware` lo rechaza antes del controlador; el canal público QR tampoco presenta credencial interna. Ninguna vista o endpoint de Portal de Sede, QR público ni albarán A4 expone ingresos, costes de repuestos, costes de producto, reintegros, márgenes ni etiquetas de rentabilidad. |

---

## 3. Historias de Usuario

### HU-01: Cuenta de Explotación Real por Máquina sin Dobles Conteos
> **Como** Coordinador de Operaciones (`COORDINATOR`),
> **quiero** obtener el Margen Operativo Neto de cada máquina cruzando sus ingresos reales arqueados en cámara (`M35`) frente a su coste de producto cargado (`M34`), repuestos SAT (`M06`), ahorro neto en taller (`M27`) y reintegros digitales pagados (`M08`),
> **para** conocer la rentabilidad económica auténtica de cada punto de venta sin distorsiones por doble descuento de mermas o descuadres.

### HU-02: Detección Fiable de «Máquinas Vampiro» y Plan de Acción
> **Como** Coordinador de Operaciones (`COORDINATOR`),
> **quiero** identificar automáticamente las máquinas deficitarias (`DEFICIT_VAMPIRE`) y en vigilancia (`< 15,00 %`), separándolas claramente de aquellas que aún no tienen arqueos cerrados (`NO_AUDIT`), y recibir una sugerencia determinista según la causa dominante de su pérdida o bajo margen,
> **para** evitar falsas alarmas sobre máquinas recién abastecidas y actuar con criterio técnico, comercial o contractual en cada equipo crítico.

### HU-03: Rentabilidad Agregada por Modelo, Sede y Zona Territorial
> **Como** Coordinador de Operaciones (`COORDINATOR`),
> **quiero** conmutar la vista entre Máquina, Modelo, Sede y Zona Territorial con márgenes recalculados exactamente desde los importes agregados y conteo de máquinas vampiro por grupo,
> **para** evaluar qué modelos resultan costosos de mantener, qué sedes justifican su contrato y qué zonas concentran el mayor margen operativo.

### HU-04: Visibilidad de Fugas Informativas, Bolsas Pendientes y Referencia `.dex`
> **Como** Coordinador de Operaciones (`COORDINATOR`),
> **quiero** visualizar junto a la cuenta de explotación un desglose informativo de mermas comerciales, sanitarias (`M29`) y por retirada de lote (`M41`), descuadres de arqueo (`M35`), un aviso de bolsas pendientes de arqueo en cámara y la venta `.dex` de referencia (`M39`) cuando exista,
> **para** contextualizar desviaciones de margen o posibles ventas cashless antes de tomar decisiones de retirada o reubicación.

### HU-05: Exportación CSV Auditada y Operabilidad Responsiva en `360 px`
> **Como** Coordinador de Operaciones (`COORDINATOR`),
> **quiero** descargar de forma autenticada un archivo CSV `UTF-8 BOM` multi-sección compatible con Excel español, protegido contra inyección de fórmulas y auditado, y consultar todo el panel en móvil (`360 × 800 px`) y escritorio (`1440 × 900 px`) sin controles duplicados,
> **para** respaldar revisiones de dirección y auditorías económicas desde cualquier dispositivo.

---

## 4. Requisitos Funcionales (RF) y Criterios de Aceptación (EARS)

### RF-01 · Filtrado, Fechas de Corte, Validación Fail-Fast e Históricos (`C1`, `C2`, `C3`, `Q3`, `Q6`, `QA-6`, Art. III, Art. IV)

* **Criterio EARS 01.1 (Ventana temporal por defecto, zona horaria `Europe/Madrid` y fechas de corte):**
  1. **CUANDO** se consulte el informe sin parámetros `from` ni `to`, **EL SISTEMA DEBERÁ** aplicar por defecto los últimos `30` días naturales en `Europe/Madrid` (desde `today - 29 days` hasta `today`, ambos inclusive).
  2. **EL SISTEMA DEBERÁ** convertir todo filtro `[from, to]` al intervalo semiabierto `[from 00:00:00, (to + 1 día) 00:00:00)` en `Europe/Madrid` y filtrar cada fuente exclusivamente por su fecha operativa real:
     * Recaudaciones cerradas y bolsas pendientes (`M35`): `machine_cash_collections.collected_at`.
     * Carga de producto y merma comercial (`M34`): `machine_restock_visits.completed_at`.
     * Repuestos SAT sustituidos (`M06`): `incident_replaced_parts.installed_at`.
     * Ahorro neto de taller (`M27`): `workshop_repair_items.resolved_at`.
     * Reintegros digitales pagados (`M08`): `refund_requests.paid_at`.
     * Mermas sanitarias y por retirada de lote (`M29` / `M41`): `sanitary_spoilage_records.created_at`.
     * Referencia de ventas EVA-DTS `.dex` (`M39`): `machine_dex_audits.captured_at`.

* **Criterio EARS 01.2 (Validación fail-fast de parámetros y listas blancas):**
  1. **SI** el cliente envía solo uno de los parámetros `from` o `to`, **EL SISTEMA DEBERÁ** responder `400 INVALID_FILTER_PARAMS`.
  2. **SI** `from` o `to` no cumplen exactamente `YYYY-MM-DD`, representan una fecha civil inexistente, `from > to` o el rango inclusivo excede `366` días naturales (`(to - from) + 1 > 366`), **EL SISTEMA DEBERÁ** rechazar la petición con `400 INVALID_FILTER_PARAMS`. Se admiten fechas con `to > today` (`200 OK`) mientras cumplan las cotas anteriores.
  3. **SI** `zone_id` o `location_id` no son enteros estrictamente positivos (`>= 1`), o si `machine_type` no pertenece a `{'HOT_DRINKS', 'COLD_DRINKS', 'SNACKS', 'PERISHABLE_FOOD', 'COMBO'}`, o si `profitability_status` no pertenece a `{'NO_AUDIT', 'DEFICIT_VAMPIRE', 'WATCHLIST', 'PROFITABLE'}`, **EL SISTEMA DEBERÁ** responder `400 INVALID_FILTER_PARAMS`.
  4. **CUANDO** `zone_id` o `location_id` sean enteros positivos válidos pero no existan en base de datos, o correspondan a una sede fuera de la zona indicada, **EL SISTEMA DEBERÁ** devolver `200 OK` con colecciones vacías, importes en `0.00`, tasas en `null` (`—`) y CSV descargable con cabeceras, sin emitir `400` ni `404` (`Q6`).

* **Criterio EARS 01.3 (Históricos de bajas lógicas, cascada territorial y periodos vacíos):**
  1. **EL SISTEMA DEBERÁ** incluir en cálculos, tablas y `available_filters` toda máquina, sede o zona con baja lógica (`is_active = FALSE` o `deleted_at IS NOT NULL`) que registre actividad en el periodo consultado, exponiendo `is_active = false` para mostrar la insignia **«Baja»** en UI y CSV (Art. III).
  2. **EL SISTEMA DEBERÁ** poblar `available_filters` (`zones`, `locations`, `machine_types`, `profitability_statuses`) incluyendo en `zones` y `locations` las entidades activas, las inactivas con actividad en `(from, to)` y la entidad actualmente seleccionada en el filtro si existe en base de datos; `available_filters.locations` devolverá todas las sedes elegibles con su `zone_id` para que el cliente ejecute el filtrado en cascada (`QA-6`).
  3. **EL SISTEMA DEBERÁ** resolver la sede y la zona territorial de cada máquina mediante su vínculo vigente (`machines.location_id` $\rightarrow$ `locations.zone_id`), presentando `Sin zona` cuando `locations.zone_id` sea `null`.
  4. **EL SISTEMA DEBERÁ** calcular `summary.silent_active_machines_count` en el ámbito territorial (`zone_id`, `location_id`, `machine_type`, inmune a `profitability_status`) como el número de máquinas activas sin pausa estacional (`is_active = TRUE AND deleted_at IS NULL AND is_seasonal_pause = FALSE`) que no registraron actividad en ninguna de las fuentes durante `[from, to]`, manteniéndolas excluidas de `by_machine` (`Q3`).
  5. **CUANDO** los parámetros sean válidos pero no exista actividad coincidente, **EL SISTEMA DEBERÁ** responder `200 OK` con colecciones vacías, contadores en `0` (manteniendo `silent_active_machines_count` si hay máquinas activas silenciosas en el territorio), importes monetarios en `0.00`, tasas porcentuales sin denominador en `null` (`—` en UI) y CSV descargable con cabeceras.

---

### RF-02 · Motor de Cuenta de Explotación sin Dobles Conteos y Contexto de Fugas (`D1`, `D2`, `Q1`, `Q2`, `Q5`, `QA-6`)

* **Criterio EARS 02.1 (Ingreso Bruto en Cámara y Aviso de Bolsas Pendientes — `M35`):**
  1. **EL SISTEMA DEBERÁ** calcular por máquina y en el resumen global:
     * `vault_revenue_eur = ROUND(SUM(vault_counted_eur), 2)` exclusivamente sobre filas de `machine_cash_collections` con `status IN ('RECONCILED_OK', 'DISCREPANCY_FLAGGED')` y `collected_at` en el rango.
     * `reconciled_collections_count`: número total de filas cerradas (`RECONCILED_OK` o `DISCREPANCY_FLAGGED`) en el rango.
     * `pending_vault_collections_count`: número de filas en `machine_cash_collections` con `status IN ('SEALED_IN_ROUTE', 'DELIVERED_TO_VAULT')` y `collected_at` en el rango, sin sumar ningún importe estimado al ingreso. En `summary.pending_vault_collections_count`, este contador se calcula **siempre** sobre el ámbito territorial (`from`, `to`, `zone_id`, `location_id`, `machine_type`, inmune a `profitability_status`, `Q2`), mientras cada fila de `by_machine` expone además su propio contador local.

* **Criterio EARS 02.2 (Componentes de Coste, Ahorro y Cálculo Exacto del Margen Operativo Neto):**
  1. **EL SISTEMA DEBERÁ** agregar por máquina dentro de la ventana temporal `[from, to]`:
     * `loaded_product_cost_eur = ROUND(SUM(mvi.qty_added * mvi.unit_cost_snapshot_eur), 2)` sobre líneas `machine_restock_visit_items` de visitas `machine_restock_visits` con `status = 'COMPLETED'` (excluyendo `ABORTED_THERMAL_BREACH`, Art. II).
     * `sat_replaced_parts_cost_eur = ROUND(SUM(irp.total_cost_snapshot), 2)` sobre todas las líneas de `incident_replaced_parts` (correctivas y preventivas).
     * `workshop_net_savings_eur = ROUND(SUM(wri.net_savings_eur), 2)` sobre filas de `workshop_repair_items` con `status = 'REFURBISHED_RESTORED'`.
     * `digital_refunds_paid_eur = ROUND(SUM(COALESCE(rr.paid_amount, 0.00)), 2)` sobre filas de `refund_requests` con `status = 'PAID_DIGITAL'`, `paid_at IS NOT NULL` dentro de `[from, to]` (excluyendo filas históricas con `paid_at IS NULL`, `QA-6`) y `is_active = TRUE AND deleted_at IS NULL`.
  2. **EL SISTEMA DEBERÁ** calcular los derivados exactos:
     * `net_technical_cost_eur = ROUND(sat_replaced_parts_cost_eur - workshop_net_savings_eur, 2)` bajo devengo puro sin suelo en `0,00 €` (`Q1`: admite valores negativos cuando `workshop_net_savings_eur > sat_replaced_parts_cost_eur`, exponiendo `workshop_net_savings_eur` de forma separada).
     * `total_net_costs_eur = ROUND(loaded_product_cost_eur + sat_replaced_parts_cost_eur - workshop_net_savings_eur + digital_refunds_paid_eur, 2)`.
     * `net_operating_margin_eur = ROUND(vault_revenue_eur - total_net_costs_eur, 2)`.
     * `net_margin_pct = vault_revenue_eur > 0 ? ROUND((net_operating_margin_eur / vault_revenue_eur) * 100, 2) : null`.

* **Criterio EARS 02.3 (Fugas Informativas y Referencia `.dex` sin Doble Conteo):**
  1. **EL SISTEMA DEBERÁ** calcular y exponer fuera de la resta del margen los siguientes indicadores informativos:
     * `commercial_spoilage_eur = ROUND(SUM(mvi.commercial_spoilage_loss_eur), 2)` sobre visitas `COMPLETED` (`M34`).
     * `sanitary_spoilage_eur = ROUND(SUM(estimated_merchandise_loss_eur), 2)` sobre `sanitary_spoilage_records` con `quarantine_origin IN ('BIOLOGICAL_CLOCK_4H', 'PREVENTIVE_NON_CONFORMITY', 'MANUAL_SANITARY_LOCK')` (`M29`).
     * `batch_recall_spoilage_eur = ROUND(SUM(estimated_merchandise_loss_eur), 2)` sobre `sanitary_spoilage_records` con `quarantine_origin = 'BATCH_RECALL'` (`M41`).
     * `total_spoilage_leakage_eur = ROUND(commercial_spoilage_eur + sanitary_spoilage_eur + batch_recall_spoilage_eur, 2)`.
     * `cash_discrepancy_net_eur = ROUND(SUM(COALESCE(discrepancy_eur, 0.00)), 2)` y `cash_discrepancy_abs_eur = ROUND(SUM(ABS(COALESCE(discrepancy_eur, 0.00))), 2)` sobre recaudaciones cerradas (`M35`).
     * `dex_reference_sales_eur`: `ROUND(SUM(delta_sales_eur), 2)` sobre `machine_dex_audits` con `status = 'ACTIVE'`, `delta_sales_eur IS NOT NULL` y `out_of_order_sync = FALSE` (`M39`, `Q5`), o `null` cuando no existan volcados `.dex` elegibles en el periodo; cuando no es `null`, expone también `dex_vs_vault_gap_eur = ROUND(dex_reference_sales_eur - vault_revenue_eur, 2)` y `dex_has_counter_reset_warning` (`true` si al menos uno de los volcados incluidos presenta `counter_reset_detected = TRUE`). Estas cifras `.dex` se exponen exclusivamente a nivel de máquina (`by_machine`) y se omiten en `summary`, `by_model`, `by_location` y `by_zone` (`QA-6`).
  2. **EL SISTEMA DEBERÁ** excluir expresamente del margen neto los reintegros entregados en efectivo en conserjería (`REFUNDED_IN_HAND` / `reception_cash_delivered_eur`), ya reflejados en la caja arqueada de `M35`.

---

### RF-03 · Semáforo de Rentabilidad, Detección de «Máquinas Vampiro» y Sugerencias Deterministas (`D3`, `C2`, `C3`, `QA-1`, `QA-3`, `QA-6`)

* **Criterio EARS 03.1 (Clasificación en 4 estados excluyentes y protección contra falsos positivos):**
  1. **EL SISTEMA DEBERÁ** clasificar toda máquina incluida en `by_machine` usando la constante de dominio `WATCHLIST_MARGIN_THRESHOLD_PCT = 15.00`:
     * `NO_AUDIT` (*Sin arqueo*): cuando `reconciled_collections_count === 0` (`is_vampire = false`, `recommendation_code = 'NONE'`).
     * `DEFICIT_VAMPIRE` (*Deficitaria / Vampiro*): cuando `reconciled_collections_count >= 1` y `net_operating_margin_eur < 0.00` (`is_vampire = true`).
     * `WATCHLIST` (*En vigilancia*): cuando `reconciled_collections_count >= 1`, `net_operating_margin_eur >= 0.00` y (`net_margin_pct === null || net_margin_pct < 15.00`) (`is_vampire = false`).
     * `PROFITABLE` (*Rentable*): cuando `reconciled_collections_count >= 1`, `net_margin_pct !== null` y `net_margin_pct >= 15.00` (`is_vampire = false`, `recommendation_code = 'NONE'`).

* **Criterio EARS 03.2 (Motor determinista de sugerencias por causa dominante):**
  1. **CUANDO** una máquina reciba estado `DEFICIT_VAMPIRE` o `WATCHLIST`, **EL SISTEMA DEBERÁ** asignar exactamente un `recommendation_code` (y su texto accionable en español) evaluando las reglas en orden estricto de precedencia:
     1. **`REVIEW_TECHNICAL_COSTS`** (*«Revisar coste técnico / amortización»*): si `net_technical_cost_eur > 0.00` y se cumple (`vault_revenue_eur > 0.00 && (net_technical_cost_eur / vault_revenue_eur) >= 0.25`) o (`vault_revenue_eur == 0.00 && net_technical_cost_eur >= loaded_product_cost_eur && net_technical_cost_eur >= digital_refunds_paid_eur`).
     2. **`ADJUST_PLANOGRAM_SPOILAGE`** (*«Ajustar planograma por mermas»*): si `loaded_product_cost_eur > 0.00` y `(commercial_spoilage_eur / loaded_product_cost_eur) >= 0.15` (exclusivamente merma comercial `M34`, excluyendo mermas térmicas `M29` y retiradas `M41 BATCH_RECALL`, `QA-3`).
     3. **`REVIEW_PAYMENT_REFUNDS`** (*«Revisar sistema de pago / extracción»*): si `digital_refunds_paid_eur > 0.00` y (`vault_revenue_eur == 0.00` o `(digital_refunds_paid_eur / vault_revenue_eur) >= 0.05`).
     4. **`EVALUATE_RELOCATION_OR_CONTRACT`** (*«Evaluar reubicación o revisión de contrato»*): en cualquier otro caso dentro de `DEFICIT_VAMPIRE` o `WATCHLIST`.
  2. **CUANDO** la máquina esté en estado `NO_AUDIT` o `PROFITABLE`, **EL SISTEMA DEBERÁ** devolver `recommendation_code = 'NONE'` y `recommendation_label = '—'`.

* **Criterio EARS 03.3 (Coherencia del filtro `profitability_status` y contadores territoriales):**
  1. **CUANDO** el usuario filtre por un valor específico de `profitability_status`, **EL SISTEMA DEBERÁ** clasificar primero cada máquina con sus cifras reales del periodo, conservar en `by_machine` únicamente las máquinas coincidentes con ese estado y recalcular `summary`, `charts`, `by_model`, `by_location` y `by_zone` exclusivamente sobre dicho subconjunto filtrado (`C3`).
  2. **EL SISTEMA DEBERÁ** mantener evaluados siempre en el ámbito territorial (`from`, `to`, `zone_id`, `location_id`, `machine_type`, inmunes a `profitability_status`) los tres contadores contextuales `summary.pending_vault_collections_count` (`Q2`), `summary.silent_active_machines_count` (`Q3`) y `summary.sanitary_alert_machines_count` (`QA-1`: máquinas activas en el ámbito con `sanitary_status = 'QUARANTINE'` o merma `M29`/`M41 > 0` en el periodo), diferenciándolos explícitamente de las sumas sobre `by_machine` filtrada (`QA-6`).

---

### RF-04 · Agrupaciones Multidimensionales por Máquina, Modelo, Sede y Zona (`D4`, `C2`, `C4`, `Q3`, `Q4`, `Q5`, `QA-5`, `QA-6`)

* **Criterio EARS 04.1 (Criterios de inclusión, insignias sanitarias y ordenación en `by_machine`):**
  1. **EL SISTEMA DEBERÁ** incluir en `by_machine` toda máquina que cumpla los filtros vigentes y registre al menos una fila en el periodo dentro de `M35` (cerrada o pendiente), `M34` (`COMPLETED`), `M06`, `M27` (`REFURBISHED_RESTORED`), `M08` (`PAID_DIGITAL` con `paid_at` en rango), `M29`/`M41` (`sanitary_spoilage_records`) o `M39` (`ACTIVE` con `delta_sales_eur IS NOT NULL` y `out_of_order_sync = FALSE`, `Q5`), manteniendo como `NO_AUDIT` incluso a las máquinas con únicamente una bolsa `M35` pendiente o un volcado `.dex` `M39` elegible (`QA-5`). Las máquinas activas sin pausa estacional con cero movimientos quedan excluidas de `by_machine` y contabilizadas en `summary.silent_active_machines_count` (`Q3`).
  2. **EL SISTEMA DEBERÁ** ordenar `by_machine` con orden financiero puro (`Q4`) colocando en primer lugar `DEFICIT_VAMPIRE` (`net_operating_margin_eur ASC`), después `WATCHLIST` (`net_margin_pct ASC`, `net_operating_margin_eur ASC`), después `PROFITABLE` (`net_operating_margin_eur DESC`) y por último `NO_AUDIT` (`total_net_costs_eur DESC`), desempatando siempre por `machine_code ASC`, y exponiendo `sanitary_status` y `has_sanitary_alert` (`sanitary_status === 'QUARANTINE' || sanitary_spoilage_eur > 0.00 || batch_recall_spoilage_eur > 0.00`).

* **Criterio EARS 04.2 (Construcción y ordenación de `by_model`, `by_location` y `by_zone`):**
  1. **EL SISTEMA DEBERÁ** construir `by_model` (agrupando por modelo normalizado `UPPER(TRIM(model))` y tomando como etiqueta visible el `TRIM(model)` de la máquina con menor `machine_code ASC` del grupo, `QA-6`), `by_location` (agrupando por `location_id` y exponiendo `is_active`, `QA-6`) y `by_zone` (agrupando por `zone_id`, exponiendo `is_active` y asignando `zone_id = null` y `zone_name = 'Sin zona'` cuando la sede carezca de demarcación) mediante suma aditiva exacta de sus máquinas miembros y omitiendo los campos `.dex` en las filas agrupadas (`QA-6`).
  2. **EL SISTEMA DEBERÁ** recalcular `net_margin_pct` en cada grupo a partir de sus totales (`group_vault_revenue_eur > 0 ? ROUND(group_net_margin_eur / group_vault_revenue_eur * 100, 2) : null`), incluir `machines_count` junto con los 4 contadores de estado (`vampire_machines_count`, `watchlist_machines_count`, `profitable_machines_count`, `no_audit_machines_count`) y ordenar cada agrupación por `vampire_machines_count DESC`, `net_operating_margin_eur ASC` y nombre/etiqueta del grupo `ASC`.

---

### RF-05 · Interfaz Vue 3 ESM (`CoordinatorMetricsView.js`) y Gráficos `window.Chart` (`D4`, `D5`, `QA-1`, `QA-4`, `QA-6`)

* **Criterio EARS 05.1 (Sub-pestaña dedicada, barra única de filtros y selector de agrupación):**
  1. **EL SISTEMA DEBERÁ** añadir la sub-pestaña **«💹 Rentabilidad y Explotación»** (`activeSubTab === 'unit-economics-bi'`, `data-testid="tab-unit-economics-bi"`) en `CoordinatorMetricsView.js`, ocultando la barra superior global de SAT siempre que `activeSubTab === 'restocking-bi' || activeSubTab === 'unit-economics-bi'` y renderizando `CoordinatorUnitEconomicsBiTab.js` (precacheado en `public/sw.js` con incremento de versión de caché a `vendguard-app-shell-v39`).
  2. **EL SISTEMA DEBERÁ** proveer una barra de filtros propia (`from`, `to`, `zone_id`, `location_id` en cascada limpia cuando cambia `zone_id`, `machine_type`, `profitability_status`), botón de exportación CSV y conmutador de vista entre **Por Máquina**, **Por Modelo**, **Por Sede** y **Por Zona Territorial**.
  3. **CUANDO** `summary.sanitary_alert_machines_count > 0`, **EL SISTEMA DEBERÁ** mostrar un aviso sanitario destacado en cabecera indicando cuántas máquinas del ámbito territorial presentan cuarentena vigente o mermas `M29`/`M41` (`QA-1`). **CUANDO** `summary.pending_vault_collections_count > 0`, **EL SISTEMA DEBERÁ** mostrar un aviso informativo visible indicando el número de bolsas `M35` del ámbito territorial aún pendientes de arqueo en cámara y aclarando que no computan en los ingresos hasta ser conciliadas (`Q2`). Asimismo, cuando `summary.silent_active_machines_count > 0`, mostrará una insignia o aviso informativo con el recuento de máquinas activas sin movimientos en el periodo (`Q3`).
  4. **EL SISTEMA DEBERÁ** renderizar en la tabla por máquina las insignias sanitarias cuando `has_sanitary_alert === true` (*«Cuarentena»*, *«Merma APPCC»*, *«Recall»*, `Q4`) y un indicador discreto junto a la referencia `.dex` cuando `dex_has_counter_reset_warning === true` (`Q5`).
  5. **EL SISTEMA DEBERÁ** cumplir íntegramente `docs/design.md` (lectura exclusiva de tokens CSS vía `getComputedStyle` sin literales hexadecimales en JS, tipografía `DM Sans` en importes/KPIs y `Inter` en cuerpo, radios de `4 px`/`8 px`, objetivos táctiles `>= 44 px` y cero desbordamiento horizontal en `360 × 800 px` y `1440 × 900 px`).

* **Criterio EARS 05.2 (Dos gráficos `window.Chart` con degradación elegante):**
  1. **EL SISTEMA DEBERÁ** renderizar 2 gráficos mediante `window.Chart`:
     * **Gráfico 1 — Descomposición P&L del Periodo:** barras comparando *Ingresos Cámara*, *Producto Cargado*, *Coste Técnico Neto (SAT − Taller)*, *Reintegros Digitales* y *Margen Operativo Neto*, con escala de eje que admita valores positivos y negativos (para `Coste Técnico Neto < 0` bajo `Q1` y `Margen Operativo Neto < 0`, `QA-6`).
     * **Gráfico 2 — Top 10 Máquinas por Margen Neto (€):** barras horizontales exclusivamente sobre máquinas con al menos un arqueo cerrado (`reconciled_collections_count >= 1`, excluyendo `NO_AUDIT`, `QA-4`) con conmutador entre *Peores (Déficit / Vampiros)* y *Mejores (Más Rentables)*; si el subconjunto auditado queda vacío (p. ej. al filtrar `profitability_status = 'NO_AUDIT'`), mostrará el aviso *«Sin máquinas con arqueo cerrado en el filtro activo»* (`QA-4`).
  2. **SI** `window.Chart` no está disponible en el navegador, **EL SISTEMA DEBERÁ** mostrar un aviso informativo accesible en ambos contenedores gráficos sin lanzar excepciones no capturadas ni ocultar las tarjetas KPI ni las tablas de agrupación.

---

### RF-06 · Contratos REST, Exportación CSV `UTF-8 BOM` y Auditoría (`D5`, `C5`, `QA-2`, `QA-6`)

* **Criterio EARS 06.1 (Endpoint JSON de consulta BI):**
  1. **CUANDO** un usuario autenticado con rol `COORDINATOR` envíe `GET /api/coordinator/metrics/unit-economics` con los filtros opcionales (`from`, `to`, `zone_id`, `location_id`, `machine_type`, `profitability_status`), **EL SISTEMA DEBERÁ** devolver `200 OK` (`application/json`) con los bloques `filters`, `available_filters`, `summary`, `charts`, `by_machine`, `by_model`, `by_location` y `by_zone`.

* **Criterio EARS 06.2 (Endpoint de exportación CSV `UTF-8 BOM` confidencial, anti-fórmulas y auditado):**
  1. **CUANDO** Coordinación solicite `GET /api/coordinator/metrics/unit-economics/export` (invocado desde frontend exclusivamente mediante `fetch` autenticado + `Blob`, nunca por URL con token ni `window.open`), **EL SISTEMA DEBERÁ** devolver `200 OK` con cabecera `Content-Type: text/csv; charset=UTF-8`, `Content-Disposition: attachment`, inicio BOM `\xEF\xBB\xBF`, separador `;`, aviso expreso de confidencialidad Art. V.4 y cinco secciones estructurales:
     * **Sección 1:** Resumen P&L y Metadatos del Filtro (incluyendo `pending_vault_collections_count`, `silent_active_machines_count` y `sanitary_alert_machines_count` territoriales, `Q2`, `Q3`, `QA-1`).
     * **Sección 2:** Cuenta de Explotación por Máquina (incluyendo `workshop_net_savings_eur`, `net_technical_cost_eur`, indicador de alerta sanitaria `Q4`, referencia `.dex` y aviso de reinicio `.dex` `Q5`).
     * **Sección 3:** Cuenta de Explotación por Modelo (sin columnas `.dex`, `QA-6`).
     * **Sección 4:** Cuenta de Explotación por Sede (sin columnas `.dex`, `QA-6`).
     * **Sección 5:** Cuenta de Explotación por Zona Territorial (sin columnas `.dex`, `QA-6`).
  2. **EL SISTEMA DEBERÁ** neutralizar toda celda que comience por `=`, `+`, `-`, `@`, `\t` o `\r` anteponiendo un apóstrofo `'` para prevenir inyección de fórmulas en hojas de cálculo.
  3. **EL SISTEMA DEBERÁ** registrar de forma atómica antes de responder un evento en `audit_log` mediante `AuditEvent::forGlobalExport()` con `entity_type = AuditEvent::ENTITY_MACHINE_CASH_COLLECTION`, `entity_id = 0` y `action = 'EXPORT_UNIT_ECONOMICS_BI_CSV'` (`QA-2`), incluyendo los filtros normalizados y marca horaria `Europe/Madrid`, y catalogar dicha acción en `public/assets/js/utils/AuditActionLabels.js`.

---

## 5. Requisitos No Funcionales (RNF)

* **RNF-01 · Cero Evolución DDL (Art. IV):** El módulo **no crea ninguna tabla, vista materializada, índice, columna, tipo ni migración SQL**. El inventario canónico del sistema permanece intacto en **61 tablas**, **67 tipos `ENUM` nativos** y **38 migraciones**.
* **RNF-02 · Rendimiento SQL sobre Supavisor y Cero Multiplicación Cartesiana:** `PdoUnitEconomicsBiRepository` resolverá las agregaciones mediante consultas `GROUP BY machine_id` independientes por dominio fuente y cruce determinista en memoria PHP (`UnitEconomicsBiCalculator`), prohibiendo consultas *N+1* y uniones simultáneas entre tablas `1:N` distintas, manteniendo una latencia `p95 < 250 ms` sobre el contrato local de rendimiento. Dado el compromiso de **0 DDL** (`RNF-01`), columnas de filtro temporal sin índice dedicado en el esquema base (`machine_restock_visits.completed_at`, `workshop_repair_items.resolved_at`, `refund_requests.paid_at` y `sanitary_spoilage_records.created_at`) quedan certificadas explícitamente mediante `UnitEconomicsBiPerformanceTest` bajo el presupuesto de `p95 < 250 ms` (`QA-6`).
* **RNF-03 · Seguridad RBAC y Opacidad Económica (Art. V.4):** Ambos endpoints requieren `InternalAuthMiddleware(COORDINATOR)`. Sin sesión, con token interno inválido o con token de sede (`site_token_`) responden `401 UNAUTHORIZED`; los roles internos `RESTOCKER` y `TECHNICIAN` responden `403 FORBIDDEN`. `LOCATION_RESPONSIBLE` no es un rol interno y no alcanza el controlador. Las trazas internas de error `500` solo se escriben en el log del servidor y jamás se exponen en la respuesta HTTP. Ninguna superficie de `RESTOCKER`, `TECHNICIAN`, `LOCATION_RESPONSIBLE` o QR muestra cifras económicas ni clasificaciones de rentabilidad.
* **RNF-04 · Dogma Vanilla y Conformidad Visual (`docs/design.md`):** Backend en PHP 8.2+ con `declare(strict_types=1);` y PDO nativo; frontend en Vue 3 Options API vía ES Modules sin *bundlers* ni librerías externas nuevas (`window.Chart` reutilizado), cero literales hexadecimales en JavaScript (lectura por `getComputedStyle`) y diseño completamente operable en `360 × 800 px` y `1440 × 900 px`.
* **RNF-05 · Trazabilidad y Cobertura de Certificación:** Cada criterio EARS, decisión (`D1`–`D6`), caso límite (`C1`–`C6`), resolución (`Q1`–`Q6`) y hallazgo de auditoría (`QA-1`–`QA-6`) deberá quedar cubierto en las fases siguientes por pruebas unitarias PHP, pruebas de integración PDO contra PostgreSQL real, pruebas HTTP API, pruebas de blindaje constitucional Art. V.4, prueba de rendimiento (`p95 < 250 ms`), pruebas unitarias Node ESM del componente Vue, guardas del Service Worker/catálogo de auditoría y prueba visual en Chromium real a `360 × 800 px` y `1440 × 900 px`.

---

## 6. Fronteras Explícitas Fuera de Alcance (*Non-Goals*, `C6`)

Quedan expresamente excluidos del Módulo 42 (Feature 31):
1. **Nuevas tablas, columnas, vistas materializadas o cachés persistentes en base de datos** (Art. IV).
2. **Costes fijos o de estructura:** alquileres/comisiones de sede, coste salarial por hora de técnico/reponedor, combustible de flota o amortización financiera de máquinas.
3. **Informe Ejecutivo A4 imprimible (`ExecutiveReportModal.js` o vista `window.print()` específica):** la salida documental del módulo es exclusivamente el CSV `UTF-8 BOM` auditado.
4. **Comparativas entre periodos** (`vs. mes anterior`, variaciones interanuales MoM/YoY).
5. **Telemetría remota en tiempo real IoT/MDB del Bloque 5** (Feature 18).
6. **Edición de planogramas, reasignación de rutas o traslados de máquinas acoplados** desde la sub-pestaña BI.
7. **Endpoints o vistas económicas para `RESTOCKER`, `TECHNICIAN`, `LOCATION_RESPONSIBLE` o canal público QR** (Art. V.4).

---

## 7. Catálogo de Códigos HTTP y Respuestas de Error

| Código HTTP | `error.code` | Condición de Disparo | Criterio |
| :---: | :--- | :--- | :--- |
| `400` | `INVALID_FILTER_PARAMS` | Parámetro `from` sin `to` (o viceversa), formato distinto de `YYYY-MM-DD` o fecha civilmente inválida, `from > to`, rango `> 366` días naturales inclusivos, `zone_id` / `location_id` no entero positivo, o `machine_type` / `profitability_status` fuera de lista blanca (`to > today`, IDs positivos inexistentes y cruce incompatible `zone_id`+`location_id` devuelven `200 OK` vacío, `Q6`). | `RF-01.2`, `C3`, `Q6` |
| `401` | `UNAUTHORIZED` | Petición sin sesión autenticada, token JWT interno inválido/expirado o token de sede (`site_token_`); el canal interno no reconoce `LOCATION_RESPONSIBLE`. | `Art. V.4`, `RNF-03`, `C5` |
| `403` | `FORBIDDEN` | Usuario autenticado con rol interno distinto de `COORDINATOR` (`RESTOCKER` o `TECHNICIAN`). | `Art. V.4`, `RNF-03` |
| `500` | `INTERNAL_SERVER_ERROR` | Fallo inesperado de base de datos o sistema (mensaje genérico al cliente, sin detalles SQL). | `C5`, `RNF-03` |

---

## 8. Criterios de Finalización (Definition of Done)

1. Servicios puros de dominio y aplicación (`UnitEconomicsBiFilterValidator`, `UnitEconomicsBiCalculator`, `UnitEconomicsBiAnalyticsService`, `UnitEconomicsBiExportService`) operando con cobertura unitaria del 100 % sobre las reglas `D1`–`D6`, `C1`–`C6`, `Q1`–`Q6` y `QA-1`–`QA-6`.
2. Repositorio `PdoUnitEconomicsBiRepository` ejecutando consultas agregadas independientes por fuente sobre PostgreSQL sin ninguna migración DDL (61 tablas / 67 tipos `ENUM` / 38 migraciones intactos) y cumpliendo `p95 < 250 ms`.
3. Rutas `GET /api/coordinator/metrics/unit-economics` y `GET /api/coordinator/metrics/unit-economics/export` operativas con RBAC estricto `COORDINATOR`, auditoría `EXPORT_UNIT_ECONOMICS_BI_CSV` y catalogación en `AuditActionLabels.js`.
4. Sub-pestaña `CoordinatorUnitEconomicsBiTab.js` integrada en `CoordinatorMetricsView.js` (ocultando la barra superior global mientras está activa), precacheada en `public/sw.js` (`vendguard-app-shell-v39`), verificada con `window.Chart` (y degradación limpia sin él) y sin desbordamiento en `360 × 800 px` y `1440 × 900 px`.
5. Batería global (`php tests/run_all.php`), canal `new_engine`, guardas del Service Worker y de métricas documentales, matriz de trazabilidad en `specs/42-machine-site-unit-economics-bi/traceability-matrix.md` y cierre documental en `docs/features_pendientes.md` ejecutados y al 100 % en verde.
