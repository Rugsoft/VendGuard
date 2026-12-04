# ESPECIFICACIÓN FUNCIONAL Y TÉCNICA: MANTENIMIENTO PREVENTIVO POR DESGASTE REAL Y CICLOS MANUALES DE VENTA (`USAGE-BASED PREVENTIVE MAINTENANCE WITHOUT IOT`)

**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)<br>
**Módulo:** 40 · Mantenimiento Preventivo por Desgaste Real y Ciclos Manuales de Venta<br>
**Documento Canónico:** `specs/40-usage-based-preventive-maintenance/spec.md` (y su espejo `specs/functional/usage_based_preventive_maintenance_spec.md`)<br>
**Versión:** 1.1 · Incorpora las Decisiones `D1`–`D6`, Cierres de Bordes `Q1`–`Q6` y Resoluciones de Auditoría QA (`QA-1`–`QA-5`) consensuadas con el Product Owner el 2026-11-30<br>
**Estado:** Especificación Funcional y Técnica v1.1 Aprobada por el Product Owner el 2026-11-30 · Puerta de Aprobación SDD Fase 1 y QA superada<br>
**Fecha:** Noviembre 2026<br>
**Origen:** Funcionalidad 29 del catálogo [`docs/features_pendientes.md`](../../docs/features_pendientes.md) (Bloque 6 · Evolución Operativa, Trazabilidad APPCC, Rentabilidad y Auditoría Local sin Hardware IoT)<br>
**Alineación Constitucional:**<br>
- **Art. I (Supremacía SDD e inadmisibilidad de código simulado):** Ninguna línea de código de producción ni migración SQL se escribirá antes de la aprobación expresa de esta especificación por el Product Owner. Toda lectura de ciclos y evaluación de desgaste procesa datos reales (`.dex` del Módulo 39, capturas manuales en unidades o reposiciones `UNIT` del Módulo 34); queda terminantemente prohibido simular contadores, inventar factores de conversión en `GRAMS`/`SLEEVE` o inventar deltas en retrocesos `.dex` sin `va1_reset_vend_units` (`'UNAVAILABLE'`, `delta_cycles = 0`, `QA-3`).
- **Art. II (Precaución y prioridad sanitaria absoluta):** Las órdenes de desgaste (`order_type = 'USAGE_WEAR'`) operan totalmente desacopladas del ciclo preventivo higiénico-sanitario (`ROUTINE` / `REINSPECTION` / `MANUAL_EXTRA`), quedan excluidas de los KPIs sanitarios de `CoordinatorPreventiveDashboard` y del bloque de certificado/semáforo sanitario de `CoordinatorPreventiveDetailService` (`preventive_orders.result = NULL`, `QA-1`), y jamás modifican `machines.next_sanitary_inspection_due`, `machines.last_sanitary_inspection_at` ni `machines.sanitary_status` (preservando el techo constitucional $\le 15$ días en `PERISHABLE_FOOD`). Asimismo, por primacía sanitaria (`Q4=A`, `QA-1`, `QA-5`): (1) no se generan órdenes `USAGE_WEAR` en `QUARANTINE`, (2) se bloquea con `409 SANITARY_QUARANTINE_BLOCKED` el reclamo oportunista (`claim`), el inicio (`IN_INSPECTION`) o el cierre (`COMPLETED`) de una `USAGE_WEAR` en `QUARANTINE`, y (3) al `RESTOCKER` se le bloquea con `409 SANITARY_USAGE_READING_BLOCKED` (app + SQL) registrar lecturas manuales en máquinas en `QUARANTINE` o con incidencia abierta `TEMPERATURE_COLD`.
- **Art. III.1, III.2 y III.3 (Inviolabilidad e inmutabilidad de datos):** Todas las nuevas tablas (**Tablas 55–58**) están protegidas contra borrado físico mediante `prevent_hard_delete()`. El registro histórico de lecturas de ciclos (`machine_usage_readings`) aplica inmutabilidad por etapas (`QA-2`): toda captura queda congelada desde el `INSERT` y únicamente las lecturas `MANUAL_*` admiten una transición única `ACTIVE` $\rightarrow$ `VOIDED` en Coordinación con motivo real ($\ge 20$ chars). Las reglas por modelo (`machine_wear_component_rules`) solo admiten baja lógica (`is_active = FALSE`, `deleted_at`). Toda alta/baja/edición de regla, anulación de lectura, reseteo de desgaste y dictamen queda registrada en `audit_log`.
- **Art. IV (Minimalismo tecnológico y cero bloatware):** Backend en PHP 8.2+ OOP puro (`declare(strict_types=1);`) con PDO nativo sobre PostgreSQL/Supabase (**6 nuevos tipos nativos `#56`–`#61`** y **Tablas 55–58**), frontend en Vue 3 ES Modules sin bundlers ni librerías externas, reutilizando el motor existente de `preventive_orders`, la zonificación M17, el stock en furgoneta M18, el outbox M14 (`priority = 'STANDARD'`), la cola Offline PWA M24 y los volcados `.dex` M39.
- **Art. V.1, V.4 y V.5 (Integridad de reglas de negocio y privacidad):**
  - *Art. V.1:* Todo reseteo por retroceso manual (`is_counter_reset = TRUE`), anulación `VOIDED` de lectura manual, diferimiento de componente (`DEFERRED`), cancelación manual de `USAGE_WEAR` y reseteo manual auditado en Coordinación exigen un motivo real de `20..500` caracteres con al menos `3` bloques alfanuméricos.
  - *Art. V.4:* Opacidad absoluta de contadores de servicios, porcentajes de desgaste, reglas de componentes, órdenes `USAGE_WEAR` y reseteos manuales frente a `LOCATION_RESPONSIBLE`, Portal de Sede, Canal Público QR y Albaranes A4, asegurando filtro explícito `order_type <> 'USAGE_WEAR'` en toda consulta de `preventive_orders` expuesta a vistas externas (`QA-5`). Ni el Técnico SAT ni el Reponedor reciben importes monetarios ni costes de piezas.
- **Art. VI (Delimitación del alcance):** Quedan explícitamente fuera de esta especificación el desgaste por carril individual (`PA2`), la predicción estadística/ML, la analítica BI financiera de desgaste, la auto-generación de órdenes de carga M23, el reseteo desde averías correctivas M06, la firma digital en órdenes `USAGE_WEAR` y toda exposición externa a Sede/QR/A4.
- **Art. VII:** Documento revisado y aprobado expresamente por el Product Owner el 2026-11-30 tras auditoría QA completa (`QA-1`–`QA-5`).

---

## 1. Contexto y Objetivo

### 1.1. El Problema (Por qué)

El Módulo 05 (`05-preventive-maintenance`) programa inspecciones higiénico-sanitarias por **calendario fijo** (`sanitary_frequency_days`), lo cual protege la seguridad alimentaria pero no refleja el desgaste mecánico real de los componentes internos:

1. **Desgaste asimétrico por rotación:** Una máquina de café o snacks en un hospital puede ejecutar en 3 semanas los mismos ciclos que otra en una oficina pequeña en 6 meses. La cadencia fija provoca averías evitables por fatiga mecánica (grupos de café, filtros antical, electroválvulas, motores de extracción) en equipos de alta rotación y visitas innecesarias en equipos de baja demanda.
2. **Inviabilidad de usar `sales_counter_reading` de M35:** La inspección del código y esquema vigentes (`MachineCashCollection.php`, Tabla 49 `machine_cash_collections`) confirma que `sales_counter_reading` (`NUMERIC(12, 2)`) registra **recaudación monetaria acumulada en euros**, no unidades dispensadas/ciclos mecánicos. Usarlo para desgaste exigiría precios medios ficticios incompatibles con el Art. I.3.
3. **Oportunidad sin hardware IoT tras M34 y M39:** Con el Módulo 39 (`machine_dex_audits`, `va1_total_vend_units` / `effective_delta_vend_units`) ya operativo y las visitas de reposición M34 registrando reposiciones físicas por unidad (`unit_type = 'UNIT'`), VendGuard puede calcular desgaste real **sin esperar a sensores IoT** (Feature 18/19), combinando datos automáticos de ruta con capturas manuales opcionales en unidades.

### 1.2. El Objetivo (Qué)

| Pilar | Capacidad Entregada |
| :--- | :--- |
| **1. Catálogo de Reglas de Desgaste por Modelo (`D1`, `RF-02`)** | Reglas configurables por `(modelo normalizado, componente crítico)` con límite de ciclos (`cycle_limit`), umbral porcentual de aviso (`90 %` por defecto), techo temporal opcional (`max_interval_days`) y vínculo opcional a `spare_part_id` (M06) para consulta de disponibilidad en furgoneta. |
| **2. Motor Híbrido Jerárquico de Ciclos sin Doble Conteo (`D2`, `Q1=A`, `Q2=A`, `QA-2`, `QA-3`, `RF-03`)** | Captura y consolidación de ciclos globales por máquina con jerarquía estricta: **1.º `.dex` (M39)** $\rightarrow$ **2.º Lectura manual en unidades** (M34/M35/SAT/Coordinación) $\rightarrow$ **3.º Respaldo M34 solo en líneas `UNIT`**. Separa `exact_cycles_since_reset` y `provisional_estimated_cycles` para evitar doble conteo, maneja retrocesos con `is_counter_reset` (`RESET_FALLBACK`) o `UNAVAILABLE` (en `.dex` sin `VA104`), admite `VOIDED` en lecturas manuales erróneas y aísla lecturas `out_of_order` / futuras. |
| **3. Órdenes `USAGE_WEAR` Desacopladas del Ciclo Sanitario (`D3`, `Q3=A`, `Q4=A`, `QA-1`, `QA-4`, `QA-5`, `RF-04`, `RF-05`)** | Reutiliza `preventive_orders` con el tipo `USAGE_WEAR` coexistiendo con `ROUTINE` sin tocar jamás `next_sanitary_inspection_due` ni KPIs/certificados sanitarios (Art. II). Dispara al alcanzar el umbral de ciclos o días (lo primero que venza), agrupa componentes en alerta de la máquina, aplica escalonamiento anti-bucle al diferir (`90 %–99 %` $\rightarrow$ `100 %` $\rightarrow$ manual), respeta bloqueo sanitario `QUARANTINE` (`409`) y notifica vía `notification_outbox` (`priority = 'STANDARD'`). |
| **4. Ejecución Móvil, Offline PWA y Consola de Coordinación (`Q5=A`, `Q6=A`, `QA-4`, `QA-5`, `RF-06`, `RF-07`)** | Soporte Offline M24 con `client_mutation_id` e idempotencia para lecturas manuales y cierres `USAGE_WEAR`; vista móvil SAT con `claim` oportunista online, dictamen por componente (`RESOLVED_EXTERNALLY` si Coordinación reseteó antes) y badge informativo de stock M18; consola de Coordinación con KPIs, filtros, anulación `VOIDED` de lecturas manuales, reseteo manual auditado, emisión/cancelación manual y exportación CSV UTF-8 BOM. |

### 1.3. Resumen de Decisiones de Diseño (`D1`–`D6`), Cierres de Bordes (`Q1`–`Q6`) y Resoluciones QA (`QA-1`–`QA-5`)

| Clave | Decisión Consensuada | Regla Operativa Concreta |
| :--- | :--- | :--- |
| **`D1`** | **Granularidad a nivel de contador global de máquina y reglas por modelo** | Todos los componentes configurados para un `machine_model_key` consumen el avance acumulado del **contador global de servicios de la máquina** (homogéneo entre `.dex`, lectura manual y M34). Los umbrales viven en `machine_wear_component_rules` con baja lógica obligatoria (Art. III.1). |
| **`D2`** | **Fuente híbrida jerárquica de ciclos sin doble conteo** | Jerarquía: **1.º `DEX_AUDIT`** (automático al importar `.dex` en M39); **2.º `MANUAL_*`** (opcional en ruta de Reponedor/Técnico o Coordinación, siempre en unidades enteras); **3.º `RESTOCK_ESTIMATED`** (respaldo automático al cerrar visita M34). Cada nueva lectura exacta absorbe el tramo provisional acumulado sin sumar dos veces el mismo periodo. |
| **`D3`** | **Reutilización de `preventive_orders` con tipo `USAGE_WEAR` desacoplado de M05** | Se amplía `preventive_order_type` con `'USAGE_WEAR'`. Una máquina puede tener simultáneamente una orden sanitaria (`ROUTINE`/`REINSPECTION`/`MANUAL_EXTRA`) y una orden `USAGE_WEAR` activa. El cierre de `USAGE_WEAR` nunca actualiza `next_sanitary_inspection_due` ni emite certificado sanitario (Art. II). |
| **`D4`** | **Disparo dual "lo primero que venza" y agrupación por máquina** | Cada regla evalúa `effective_cycles >= CEIL(cycle_limit * warning_threshold_pct / 100.0)` (por defecto 90 %) o, si existe `max_interval_days`, `days_since_reset >= max_interval_days`. Todas las reglas en alerta de una misma máquina se agrupan en una única orden `USAGE_WEAR` activa. |
| **`D5`** | **Reseteo exclusivo en cierre `USAGE_WEAR` o reseteo manual en Coordinación** | Un componente solo reinicia su contador de desgaste cuando el Técnico SAT lo marca `SERVICED_OR_REPLACED` al completar una orden `USAGE_WEAR`, o cuando Coordinación ejecuta un **reseteo manual auditado** con motivo $\ge 20$ caracteres reales (Art. III.3, Art. V.1). No se modifica el cierre de averías correctivas M06. |
| **`D6`** | **Segregación estricta Art. V.4** | Sede, Portal QR y Albaranes A4 no tienen visibilidad alguna ni endpoints sobre reglas, lecturas de ciclos, desgaste o órdenes `USAGE_WEAR`. El Técnico SAT y el Reponedor no ven costes unitarios de repuestos ni datos financieros de M35. |
| **`Q1`** | **Respaldo M34 limitado a `unit_type = 'UNIT'`** | Al completar una visita M34, el respaldo automático solo suma consumo físico (`GREATEST(0, prev_item.qty_after - curr_item.qty_before)`) de líneas cuyo producto tenga `unit_type = 'UNIT'`. En máquinas que solo operan con `GRAMS`/`SLEEVE` (p. ej. `HOT_DRINKS`) sin `.dex` ni lectura manual, no se estiman ciclos: el estado queda marcado como `NO_CYCLE_SOURCE` (*"Sin fuente de ciclos · requiere .dex o lectura manual"*) y solo vigila `max_interval_days` si aplica. |
| **`Q2`** | **Retroceso manual con reseteo justificado y lecturas `out_of_order`** | Una lectura manual inferior al último corte exacto consolidado devuelve `422 COUNTER_REGRESSION_REQUIRES_RESET` salvo que incluya `is_counter_reset = TRUE` y `counter_reset_notes` (`20..500` caracteres reales, $\ge 3$ bloques alfanuméricos, Art. V.1), en cuyo caso arranca nuevo tramo (`RESET_FALLBACK`, delta = nuevo valor). Lecturas con `captured_at < last_exact_reading_at` se registran inmutables con `out_of_order = TRUE` y `delta_cycles = 0` sin recálculo retroactivo. |
| **`Q3`** | **Escalonamiento anti-bucle al diferir y anexión a orden no iniciada** | Si un componente se difiere (`DEFERRED`, motivo $\ge 20$ chars) estando en `90 %–99 %` (`WARNING_90`), pasa a `DEFERRED_WAIT_100` y no vuelve a disparar automáticamente hasta alcanzar el `100 %` (`CRITICAL_100`) o vencer `max_interval_days`. Si se difiere estando ya $\ge 100 \%$ o vencido por días, pasa a `DEFERRED_MANUAL_ONLY` (alerta roja en Coordinación para emisión manual, sin bucle). Si otro componente entra en alerta mientras existe una `USAGE_WEAR` en `PENDING_ASSIGNMENT`, `SCHEDULED` o `EXPIRED`, se anexa a esa orden; si ya está `IN_INSPECTION`, queda pendiente para la siguiente evaluación. |
| **`Q4`** | **Primacía sanitaria (`409` en `QUARANTINE`) y portabilidad en traslado** | No se generan órdenes `USAGE_WEAR` en máquinas inactivas (`is_active = FALSE`), en pausa estacional (`SEASONAL_PAUSE` / `is_seasonal_pause = TRUE`) o en `sanitary_status = 'QUARANTINE'`. Si ya existía una `USAGE_WEAR` abierta y la máquina entra en `QUARANTINE`, reclamarla, iniciarla o cerrarla devuelve `409 SANITARY_QUARANTINE_BLOCKED` (app + SQL). En un traslado de sede, el desgaste acumulado viaja intacto con la máquina, la orden `USAGE_WEAR` abierta previa (`PENDING_ASSIGNMENT`/`SCHEDULED`/`EXPIRED`) se cancela lógicamente (`CANCELLED`), sus ítems `PENDING` se cierran como `DEFERRED` con el motivo del traslado y se re-evalúa en la sede destino. El traslado no marca `DEFERRED_MANUAL_ONLY` en los estados: si el componente sigue en alerta, la re-evaluación puede emitir una orden nueva. |
| **`Q5`** | **Offline PWA M24 + aviso `STANDARD` en `notification_outbox` M14** | La captura manual de contador (Reponedor/Técnico) y el inicio/cierre de órdenes `USAGE_WEAR` (Técnico) operan offline en la cola FIFO `IndexedDB` con `client_mutation_id` y bandeja de conflictos. Al crearse una nueva `USAGE_WEAR` automática, se encola un único aviso con `priority = 'STANDARD'` (`USAGE_WEAR_PREVENTIVE_TRIGGERED`) y `dedup_key` en `notification_outbox` para Coordinación. |
| **`Q6`** | **Consola operativa con CSV UTF-8 BOM y frontera explícita** | Coordinación dispone de consola con KPIs, filtros, CRUD de reglas, historial de lecturas, anulación `VOIDED` de lecturas manuales, reseteo manual auditado, emisión/cancelación manual de `USAGE_WEAR` y exportación **CSV UTF-8 BOM** (`;`) neutralizada contra fórmulas. Quedan fuera: desgaste por selección `PA2`, ML/predicción, BI financiero, auto-picking M23, reseteo en M06, firma digital y visibilidad en Sede/QR/A4. |

#### Resoluciones de Auditoría QA (`QA-1`–`QA-5`)

| Clave | Brecha Auditada | Resolución Definitiva Aprobada |
| :--- | :--- | :--- |
| **`QA-1`** | Contaminación de KPIs/detalle sanitario M05, prioridad inexistente `'NORMAL'` en `notification_priority`, hueco en `uq_preventive_orders_active_usage_wear` ante `'EXPIRED'` y brecha sanitaria del `RESTOCKER` (Art. II). | `CoordinatorPreventiveDashboard` (`expired_orders_count`, `due_soon_orders_count`, semáforos) y el bloque sanitario/certificado de `CoordinatorPreventiveDetailService` excluyen `order_type = 'USAGE_WEAR'` (con `preventive_orders.result = NULL`). La notificación usa `priority = 'STANDARD'`. El índice único `uq_preventive_orders_active_usage_wear` cubre `PENDING_ASSIGNMENT`, `SCHEDULED`, `IN_INSPECTION` y `'EXPIRED'`. Además, el `RESTOCKER` queda bloqueado (`409 SANITARY_USAGE_READING_BLOCKED`, app + trigger SQL) al registrar lecturas manuales en `QUARANTINE` o con avería abierta `TEMPERATURE_COLD` (paridad M34/M35/M39). |
| **`QA-2`** | Error de dedo al alza en lectura manual atrapado en libro mayor `append-only` y ausencia de cota de `captured_at` en el futuro. | Se añade tipo `#61 usage_reading_status` (`ACTIVE`/`VOIDED`) e inmutabilidad por etapas en `machine_usage_readings`: `COORDINATOR` puede anular lógicamente (`ACTIVE` $\rightarrow$ `VOIDED`, motivo `20..500` chars y $\ge 3$ bloques alfanuméricos, Art. V.1) únicamente lecturas `MANUAL_*`, excluyéndolas de futuros deltas y descontando su `delta_cycles` del estado vivo si `captured_at >= last_reset_at` (suelo `0`). Toda lectura con `captured_at > NOW() + 5 min` se rechaza con `422 FUTURE_CAPTURED_AT_NOT_ALLOWED`. |
| **`QA-3`** | Retroceso `.dex` sin `va1_reset_vend_units` inventando `delta = counter_value` (Art. I.3 vs M39) y borde de primera visita M34 / visita con `.dex`. | En retroceso `.dex` sin `va1_reset_vend_units`, se registra `delta_source = 'UNAVAILABLE'` y `delta_cycles = 0` (Art. I.3, sin inventar cifras), reanclando `counter_value` para cortes posteriores y mostrando aviso en Coordinación. Además, la primera visita M34 `COMPLETED` sin visita previa produce `delta = 0` (sin fila `RESTOCK_ESTIMATED`), y toda visita ligada a `dex_audit_id` omite `RESTOCK_ESTIMATED`. |
| **`QA-4`** | Colisión entre reseteo manual en Coordinación y orden `USAGE_WEAR` abierta, emisión manual en `OK`, y cambio de regla / `machines.model`. | Se añade `'RESOLVED_EXTERNALLY'` a `usage_wear_item_outcome`: un reseteo manual sobre orden no iniciada (`PENDING_ASSIGNMENT`/`SCHEDULED`/`EXPIRED`) marca ese ítem `'RESOLVED_EXTERNALLY'` (y cancela la orden padre si no quedan ítems `PENDING`); si está `IN_INSPECTION`, rechaza con `409 USAGE_WEAR_ORDER_IN_INSPECTION`. La emisión manual solo admite componentes en etapa de alerta (`422 NO_ALERT_COMPONENTS_TO_TRIGGER` si todos están `OK`). Editar una regla activa reevalúa de inmediato su modelo; desactivar una regla o cambiar `machines.model` excluye estados obsoletos de KPIs sin borrarlos (Art. III.1). |
| **`QA-5`** | Falta de definición de `claim` oportunista in situ, cancelación manual de `USAGE_WEAR` sin bucle, colisión concurrente de códigos y blindaje transversal Art. V.4. | Se habilita autoasignación oportunista online (`claim`) de `USAGE_WEAR` `PENDING_ASSIGNMENT` (bloqueada con `409 SANITARY_QUARANTINE_BLOCKED` en `QUARANTINE`). Cancelar manualmente una `USAGE_WEAR` no iniciada en Coordinación exige motivo $\ge 20$ chars y pasa sus ítems `PENDING` a `DEFERRED_MANUAL_ONLY` (cero bucles). Generación de `reading_code` y `order_code` con reintento acotado ante colisión concurrente `23505`. Toda consulta externa de `preventive_orders` (Sede/QR/A4) exige filtro explícito `order_type <> 'USAGE_WEAR'`. |

---

## 2. Usuarios y Roles Implicados

| Usuario / Rol | Relación con el Módulo | Reglas de Privacidad, Perímetro y Permisos (Art. V.4) |
| :--- | :--- | :--- |
| **📊 Coordinador de Operaciones (`COORDINATOR`)** | Configura las reglas de desgaste por modelo (`machine_wear_component_rules`), consulta el semáforo de desgaste del parque y el historial inmutable de lecturas, registra lecturas manuales de ajuste/baseline, anula lógicamente (`VOIDED`) lecturas `MANUAL_*` erróneas, ejecuta reseteos manuales auditados de componente, emite o cancela manualmente órdenes `USAGE_WEAR` y exporta CSV UTF-8 BOM. | Único rol autorizado a gestionar reglas, anular lecturas `MANUAL_*`, realizar reseteos manuales fuera de orden, emitir/cancelar manualmente órdenes `USAGE_WEAR`, visualizar alertas `source_dex_voided` / `out_of_order` / `UNAVAILABLE` completas y exportar el CSV operativo. |
| **🔧 Técnico de Campo SAT (`TECHNICIAN`)** | Consulta, reclama in situ (solo online en su sede activa) y ejecuta órdenes `USAGE_WEAR` asignadas en `TechnicianRouteView.js` (online y offline M24), registra lecturas manuales opcionales de contador de servicios en unidades, visualiza el porcentaje/ciclos de cada componente en alerta y un badge informativo de stock disponible en su furgoneta (M18), y dicta por componente `SERVICED_OR_REPLACED` o `DEFERRED` al cerrar la orden. | **Perímetro y privacidad:** Solo accede a máquinas donde tenga intervención asignada/activa o cobertura en sus zonas operativas (`403`). En sus órdenes `USAGE_WEAR` ve los nombres de piezas y disponibilidad en unidades de su furgoneta (M18), **jamás** `reference_cost` ni datos económicos (**Art. V.4**). Bloqueado por `409 SANITARY_QUARANTINE_BLOCKED` al reclamar, iniciar o cerrar en cuarentena. |
| **📦 Cargador / Reponedor de Ruta (`RESTOCKER`)** | Puede registrar de forma opcional la lectura manual del contador global de servicios (en unidades) en paradas de sus zonas operativas cubiertas hoy (online y offline M24). Además, sus volcados `.dex` (M39) y sus visitas completadas con líneas `UNIT` (M34) alimentan automáticamente el motor de desgaste sin pasos extra. | **Perímetro, privacidad y primacía sanitaria (`QA-1`, Art. II.2, Art. V.4):** Solo opera sobre máquinas activas dentro de sus zonas operativas vigentes hoy (`403 MACHINE_OUTSIDE_RESTOCKER_ZONES`). Bloqueado con `409 SANITARY_USAGE_READING_BLOCKED` si la máquina está en `QUARANTINE` o tiene avería abierta `TEMPERATURE_COLD`. Solo consulta el último contador de unidades; no gestiona reglas, no ejecuta `USAGE_WEAR` ni recibe costes o importes M35. |
| **🏢 Responsable de Sede (`LOCATION_RESPONSIBLE`) y Canal Público QR** | Sin acceso ni visibilidad sobre este módulo. | **Opacidad absoluta (`QA-5`, Art. V.4):** Ningún endpoint del Portal de Sede, QR público ni Albarán A4 expone contadores de ciclos, reglas de desgaste, lecturas manuales, reseteos ni órdenes `USAGE_WEAR` (filtro explícito `order_type <> 'USAGE_WEAR'`). |

---

## 3. Historias de Usuario

### HU-01: Configuración de Reglas de Desgaste por Modelo en Coordinación
> **Como** Coordinador de Operaciones (`COORDINATOR`),<br>
> **quiero** definir y mantener reglas de mantenimiento por desgaste para cada `(modelo normalizado, componente crítico)` con su límite de ciclos, porcentaje de aviso (`90 %` por defecto), techo opcional en días y repuesto asociado del catálogo M06 (con reevaluación inmediata al editar),<br>
> **para** adaptar el mantenimiento preventivo a la vida útil real de cada modelo de máquina sin depender de calendarios rígidos iguales para todo el parque.

### HU-02: Captura Híbrida de Ciclos Sin Doble Conteo (`.dex`, Manual y Respaldo M34)
> **Como** operador en ruta (`RESTOCKER` o `TECHNICIAN`) o Coordinador,<br>
> **quiero** que el sistema tome automáticamente los ciclos reales cada vez que se importe un fichero `.dex` (M39), me permita registrar opcionalmente la lectura manual del contador en unidades (bloqueando fechas futuras, retrocesos no justificados y lecturas de reponedor en riesgo sanitario) y utilice como respaldo en máquinas `UNIT` las reposiciones de M34 sin sumar dos veces el mismo periodo,<br>
> **para** mantener el desgaste actualizado en máquinas con y sin `.dex` sin fricción operativa ni cifras infladas.

### HU-03: Disparo Automático `USAGE_WEAR` Desacoplado del Ciclo Sanitario (Art. II)
> **Como** Coordinador de Operaciones (`COORDINATOR`),<br>
> **quiero** que cuando uno o más componentes de una máquina alcancen el `90 %` de ciclos o superen su techo de días se genere (o amplíe si aún no inició) una orden `USAGE_WEAR` independiente de la orden sanitaria `ROUTINE`, excluida de los KPIs e informes sanitarios y notificada con prioridad `STANDARD` en `notification_outbox`, sin generar nunca órdenes en máquinas en cuarentena, pausa estacional o baja,<br>
> **para** anticipar averías mecánicas en puntos de alta rotación sin interferir jamás con los plazos sanitarios obligatorios del Art. II.

### HU-04: Ejecución Móvil de `USAGE_WEAR` por Técnico SAT, Reclamo In Situ y Escalonamiento Anti-Bucle
> **Como** Técnico de Campo SAT (`TECHNICIAN`),<br>
> **quiero** visualizar mis órdenes `USAGE_WEAR` (o reclamar online una pendiente en la sede donde ya estoy trabajando si no está en cuarentena) con el detalle de cada componente en alerta, saber si llevo el repuesto compatible en mi furgoneta (M18) y dictaminar al cerrar cada componente pendiente como sustituido/mantenido o diferido con motivo justificado $\ge 20$ caracteres,<br>
> **para** resolver intervenciones preventivas por desgaste con trazabilidad clara, cero bucles infinitos y menos desplazamientos.

### HU-05: Continuidad Offline PWA en Sótanos y Parkings (M24)
> **Como** operador en ruta (`RESTOCKER` o `TECHNICIAN`) sin cobertura móvil,<br>
> **quiero** registrar lecturas manuales de contador o iniciar/cerrar órdenes `USAGE_WEAR` en mi móvil con sincronización FIFO al recuperar red, aislando cualquier conflicto (cuarentena sobrevenida, retroceso sin reseteo u orden finalizada) sin detener el resto de la cola Offline,<br>
> **para** no perder trabajo realizado en sótanos o zonas sin señal.

### HU-06: Gobierno del Desgaste, Anulación de Lecturas Erróneas, Reseteo Manual y CSV
> **Como** Coordinador de Operaciones (`COORDINATOR`),<br>
> **quiero** supervisar en una consola el estado de desgaste de todo el parque activo, anular lógicamente (`VOIDED`) una lectura manual tecleada con error al alza, ejecutar reseteos manuales auditados (marcando `'RESOLVED_EXTERNALLY'` en órdenes no iniciadas), emitir o cancelar manualmente órdenes `USAGE_WEAR` sin bucles y exportar el informe a CSV UTF-8 BOM,<br>
> **para** gobernar todo el parque preventivo bajo auditoría completa (Art. III.3).

---

## 4. Requisitos Funcionales (RF) y Criterios de Aceptación (EARS)

### RF-01 · Esquema Relacional Inmutable y Extensiones (`036_usage_based_preventive_maintenance.sql` y `database/supabase_init.sql`) (`D1`–`D5`, `QA-1`–`QA-5`, Art. II, III, IV)

* **Criterio EARS 01.1 (Extensiones de enumerados existentes y nuevos tipos nativos `#56`–`#61`):**
  1. **EL SISTEMA DEBERÁ** ampliar de forma idempotente en `036_usage_based_preventive_maintenance.sql` y `database/supabase_init.sql` los tres tipos nativos existentes:
     * `preventive_order_type`: añadir `'USAGE_WEAR'`.
     * `audit_entity_type`: añadir `'WEAR_COMPONENT_RULE'`, `'MACHINE_USAGE_READING'` y `'MACHINE_COMPONENT_WEAR'`.
     * `notification_template`: añadir `'USAGE_WEAR_PREVENTIVE_TRIGGERED'`.
  2. **EL SISTEMA DEBERÁ** crear los seis nuevos enumerados nativos PostgreSQL `#56`–`#61`:
     * `#56 usage_reading_source`: `'DEX_AUDIT'`, `'MANUAL_RESTOCKER'`, `'MANUAL_TECHNICIAN'`, `'MANUAL_COORDINATOR'`, `'RESTOCK_ESTIMATED'`.
     * `#57 usage_reading_delta_source`: `'INITIAL_BASELINE'`, `'PREVIOUS_READING'`, `'RESET_FALLBACK'`, `'ESTIMATED_UNITS'`, `'OUT_OF_ORDER_IGNORED'`, `'UNAVAILABLE'` (`QA-3`).
     * `#58 wear_alert_stage`: `'OK'`, `'WARNING_90'`, `'CRITICAL_100'`, `'CALENDAR_DUE'`, `'DEFERRED_WAIT_100'`, `'DEFERRED_MANUAL_ONLY'`, `'NO_CYCLE_SOURCE'`.
     * `#59 usage_wear_item_outcome`: `'PENDING'`, `'SERVICED_OR_REPLACED'`, `'DEFERRED'`, `'RESOLVED_EXTERNALLY'` (`QA-4`).
     * `#60 wear_reset_source`: `'USAGE_WEAR_ORDER'`, `'COORDINATOR_MANUAL_RESET'`, `'INITIAL_BASELINE'`.
     * `#61 usage_reading_status`: `'ACTIVE'`, `'VOIDED'` (`QA-2`).

* **Criterio EARS 01.2 (Tablas 55–58, índices únicos parciales y disparadores constitucionales):**
  1. **EL SISTEMA DEBERÁ** crear la **Tabla 55 `machine_wear_component_rules`**:
     * `id` (`BIGINT IDENTITY PK`), `machine_model` (`VARCHAR(100) NOT NULL`), `machine_model_key` (`VARCHAR(100) NOT NULL` — normalización idéntica a M28), `component_code` (`VARCHAR(40) NOT NULL`, patrón `^[A-Z0-9_]{3,40}$`), `component_name` (`VARCHAR(120) NOT NULL`), `cycle_limit` (`BIGINT NOT NULL CHECK (cycle_limit BETWEEN 1 AND 999999999)`), `warning_threshold_pct` (`SMALLINT NOT NULL DEFAULT 90 CHECK (warning_threshold_pct BETWEEN 50 AND 99)`), `max_interval_days` (`INTEGER NULL CHECK (max_interval_days IS NULL OR max_interval_days BETWEEN 1 AND 1825)`), `spare_part_id` (`BIGINT NULL` FK `spare_parts`), `notes` (`VARCHAR(500) NULL`), `is_active` (`BOOLEAN NOT NULL DEFAULT TRUE`), `created_by` (`BIGINT NULL` FK `users`), `updated_by` (`BIGINT NULL` FK `users`), `created_at`, `updated_at`, `deleted_at` (`TIMESTAMPTZ NULL`).
     * Índice único parcial: `uq_wear_rules_active_model_component UNIQUE (machine_model_key, component_code) WHERE is_active = TRUE AND deleted_at IS NULL`.
     * Triggers `prevent_hard_delete()` y `touch_updated_at()`.
  2. **EL SISTEMA DEBERÁ** crear la **Tabla 56 `machine_usage_readings`** (inmutable por etapas, `QA-2`):
     * `id` (`BIGINT IDENTITY PK`), `reading_code` (`VARCHAR(24) NOT NULL UNIQUE`, patrón `^USR-[0-9]{4}-[0-9]{4,}$`), `machine_id` (`BIGINT NOT NULL` FK `machines`), `machine_code_snapshot` (`VARCHAR(32) NOT NULL`), `source` (`usage_reading_source NOT NULL`), `status` (`usage_reading_status NOT NULL DEFAULT 'ACTIVE'`), `counter_value` (`BIGINT NULL CHECK (counter_value IS NULL OR counter_value BETWEEN 0 AND 999999999)`), `previous_reading_id` (`BIGINT NULL` FK auto-referencial `machine_usage_readings`), `delta_cycles` (`BIGINT NOT NULL DEFAULT 0 CHECK (delta_cycles BETWEEN 0 AND 999999999)`), `delta_source` (`usage_reading_delta_source NOT NULL`), `is_counter_reset` (`BOOLEAN NOT NULL DEFAULT FALSE`), `counter_reset_notes` (`VARCHAR(500) NULL`), `out_of_order` (`BOOLEAN NOT NULL DEFAULT FALSE`), `is_estimated` (`BOOLEAN NOT NULL DEFAULT FALSE`), `dex_audit_id` (`BIGINT NULL` FK `machine_dex_audits`), `restock_visit_id` (`BIGINT NULL` FK `machine_restock_visits`), `cash_collection_id` (`BIGINT NULL` FK `machine_cash_collections`), `incident_id` (`BIGINT NULL` FK `incidents`), `preventive_order_id` (`BIGINT NULL` FK `preventive_orders`), `recorded_by` (`BIGINT NULL` FK `users`), `recorded_by_role_snapshot` (`user_role NULL`), `recorded_by_name_snapshot` (`VARCHAR(150) NULL`), `notes` (`VARCHAR(500) NULL`), `client_mutation_id` (`VARCHAR(64) NULL`), `captured_at` (`TIMESTAMPTZ NOT NULL`), `void_reason` (`VARCHAR(500) NULL`), `voided_by` (`BIGINT NULL` FK `users`), `voided_by_name_snapshot` (`VARCHAR(150) NULL`), `voided_at` (`TIMESTAMPTZ NULL`), `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`).
     * `CHECK` SQL de coherencia:
       * Si `is_estimated = FALSE`, `counter_value IS NOT NULL` (`source <> 'RESTOCK_ESTIMATED'`).
       * Si `is_counter_reset = TRUE` y `source <> 'DEX_AUDIT'`, `counter_reset_notes` tiene `20..500` caracteres reales y $\ge 3$ bloques alfanuméricos (**Art. V.1**).
       * Si `status = 'VOIDED'`, `source IN ('MANUAL_RESTOCKER', 'MANUAL_TECHNICIAN', 'MANUAL_COORDINATOR')`, `void_reason` tiene `20..500` caracteres reales y $\ge 3$ bloques alfanuméricos, `voided_by IS NOT NULL` y `voided_at IS NOT NULL` (**Art. V.1**, `QA-2`).
     * Índices únicos parciales de idempotencia:
       * `uq_usage_readings_dex_audit UNIQUE (dex_audit_id) WHERE dex_audit_id IS NOT NULL`.
       * `uq_usage_readings_restock_est UNIQUE (restock_visit_id) WHERE restock_visit_id IS NOT NULL AND source = 'RESTOCK_ESTIMATED'`.
       * `uq_usage_readings_actor_mutation UNIQUE (recorded_by, client_mutation_id) WHERE recorded_by IS NOT NULL AND client_mutation_id IS NOT NULL`.
     * Triggers `prevent_hard_delete()`, `enforce_usage_reading_immutability()` (rechaza cualquier `UPDATE` salvo la transición única `'ACTIVE'` $\rightarrow$ `'VOIDED'` en lecturas `MANUAL_*`, `SQLSTATE '45000'`, **Art. III.3**) y `enforce_usage_reading_sanitary_guard()` (rechaza `INSERT` con `source = 'MANUAL_RESTOCKER'` cuando `machines.sanitary_status = 'QUARANTINE'` o exista avería activa `TEMPERATURE_COLD`, `SQLSTATE '45000'`, `QA-1`).
  3. **EL SISTEMA DEBERÁ** crear la **Tabla 57 `machine_component_wear_states`**:
     * `id` (`BIGINT IDENTITY PK`), `machine_id` (`BIGINT NOT NULL` FK `machines`), `rule_id` (`BIGINT NOT NULL` FK `machine_wear_component_rules`), `exact_cycles_since_reset` (`BIGINT NOT NULL DEFAULT 0 CHECK (exact_cycles_since_reset >= 0)`), `provisional_estimated_cycles` (`BIGINT NOT NULL DEFAULT 0 CHECK (provisional_estimated_cycles >= 0)`), `has_exact_cycle_source` (`BOOLEAN NOT NULL DEFAULT FALSE`), `last_exact_reading_id` (`BIGINT NULL` FK `machine_usage_readings`), `last_exact_reading_at` (`TIMESTAMPTZ NULL`), `last_reading_id` (`BIGINT NULL` FK `machine_usage_readings`), `last_reading_at` (`TIMESTAMPTZ NULL`), `last_reset_at` (`TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`), `last_reset_source` (`wear_reset_source NOT NULL DEFAULT 'INITIAL_BASELINE'`), `last_reset_by` (`BIGINT NULL` FK `users`), `last_reset_reason` (`VARCHAR(500) NULL`), `last_reset_order_id` (`BIGINT NULL` FK `preventive_orders`), `deferred_at_stage` (`wear_alert_stage NULL`), `deferred_at` (`TIMESTAMPTZ NULL`), `deferred_reason` (`VARCHAR(500) NULL`), `deferred_order_id` (`BIGINT NULL` FK `preventive_orders`), `created_at`, `updated_at`.
     * Restricción única: `uq_machine_component_wear_pair UNIQUE (machine_id, rule_id)`.
     * Triggers `prevent_hard_delete()` y `touch_updated_at()`.
  4. **EL SISTEMA DEBERÁ** crear la **Tabla 58 `preventive_order_wear_items`**:
     * `id` (`BIGINT IDENTITY PK`), `preventive_order_id` (`BIGINT NOT NULL` FK `preventive_orders`), `machine_wear_state_id` (`BIGINT NOT NULL` FK `machine_component_wear_states`), `rule_id` (`BIGINT NOT NULL` FK `machine_wear_component_rules`), `component_code_snapshot` (`VARCHAR(40) NOT NULL`), `component_name_snapshot` (`VARCHAR(120) NOT NULL`), `spare_part_id_snapshot` (`BIGINT NULL`), `spare_part_code_snapshot` (`VARCHAR(50) NULL`), `spare_part_name_snapshot` (`VARCHAR(150) NULL`), `cycle_limit_snapshot` (`BIGINT NOT NULL`), `warning_threshold_pct_snapshot` (`SMALLINT NOT NULL`), `max_interval_days_snapshot` (`INTEGER NULL`), `cycles_at_trigger` (`BIGINT NOT NULL`), `days_since_reset_at_trigger` (`INTEGER NOT NULL`), `trigger_stage` (`wear_alert_stage NOT NULL`), `outcome` (`usage_wear_item_outcome NOT NULL DEFAULT 'PENDING'`), `technician_notes` (`VARCHAR(500) NULL`), `cycles_at_completion` (`BIGINT NULL`), `reset_applied` (`BOOLEAN NOT NULL DEFAULT FALSE`), `completed_at` (`TIMESTAMPTZ NULL`), `created_at`, `updated_at`.
     * Restricción única: `uq_prev_order_wear_item_pair UNIQUE (preventive_order_id, rule_id)`.
     * `CHECK` SQL: si `outcome IN ('DEFERRED', 'RESOLVED_EXTERNALLY')`, exige `technician_notes` de `20..500` caracteres reales y $\ge 3$ bloques alfanuméricos (**Art. V.1**, `QA-4`).
     * Triggers `prevent_hard_delete()`, `touch_updated_at()`, validación de que el padre en `preventive_orders` tenga `order_type = 'USAGE_WEAR'`, e inmutabilidad tras dejar `outcome <> 'PENDING'` (`SQLSTATE '45000'`).
  5. **EL SISTEMA DEBERÁ** añadir en `preventive_orders` el índice único parcial `uq_preventive_orders_active_usage_wear ON preventive_orders (machine_id) WHERE order_type = 'USAGE_WEAR' AND status IN ('PENDING_ASSIGNMENT', 'SCHEDULED', 'IN_INSPECTION', 'EXPIRED') AND deleted_at IS NULL` (`QA-1`), y el trigger sanitario `enforce_usage_wear_sanitary_guard()` impidiendo insertar, asignar/reclamar (`claim`), pasar a `'IN_INSPECTION'` o pasar a `'COMPLETED'` una orden `'USAGE_WEAR'` cuando la máquina tenga `sanitary_status = 'QUARANTINE'` (`SQLSTATE '45000'`, código `SANITARY_QUARANTINE_BLOCKED`, **Art. II.2**, `QA-1`, `QA-5`).
  6. **Integridad y desacoplamiento sanitario en M05 (`QA-1`):**
     * `PdoPreventiveOrderRepository::hasActiveOrPendingOrder(int $machineId)` filtrará `order_type <> 'USAGE_WEAR'` para las órdenes sanitarias (`ROUTINE` / `REINSPECTION` / `MANUAL_EXTRA`).
     * `PdoPreventiveOrderRepository::getDashboardSummary()` / consultas de `CoordinatorPreventiveDashboard` (`expired_orders_count`, `due_soon_orders_count`) filtrarán `order_type <> 'USAGE_WEAR'` para no contaminar los KPIs sanitarios.
     * `CoordinatorPreventiveDetailService` proyectará el bloque específico `wear_items` en órdenes `'USAGE_WEAR'` con `result = NULL` y **sin** bloque de certificado ni semáforo sanitario.

---

### RF-02 · Catálogo de Reglas de Desgaste por Modelo y Componente (`D1`, `QA-4`, Art. III.1–III.3)

* **Criterio EARS 02.1 (CRUD de reglas en Coordinación, normalización y cambios de modelo):**
  1. **EL SISTEMA DEBERÁ** permitir exclusivamente a `COORDINATOR` crear, listar, editar, desactivar (`is_active = FALSE`, `deleted_at = NOW()`) y reactivar reglas en `machine_wear_component_rules`.
  2. El campo `machine_model` se normaliza deterministamente en `machine_model_key` (`UPPER(TRIM(preg_replace('/\s+/', ' ', $model)))`, misma regla que M28). Si ya existe otra regla activa con el mismo `(machine_model_key, component_code)`, devolverá `409 WEAR_RULE_ALREADY_EXISTS`.
  3. Si se indica `spare_part_id`, validará que el repuesto exista y esté activo (`spare_parts.is_active = TRUE AND deleted_at IS NULL`, `422 INVALID_SPARE_PART` si no).
  4. `cycle_limit` admite enteros entre `1` y `999 999 999`; `warning_threshold_pct` admite `50..99` (por defecto `90`); `max_interval_days` es opcional (`NULL` o `1..1825`).
  5. **CUANDO** se edite una regla activa (`cycle_limit`, `warning_threshold_pct`, `max_interval_days`), **EL SISTEMA DEBERÁ** reevaluar de inmediato las máquinas activas de ese `machine_model_key` (`QA-4`). Cuando una regla se desactive o cambie `machines.model` en M04, los estados previos que ya no correspondan al `machine_model_key` vigente quedan conservados sin borrado físico (**Art. III.1**) pero excluidos de futuras evaluaciones y KPIs activos, manteniendo intactos los snapshots de órdenes `USAGE_WEAR` ya generadas (`QA-4`).
  6. Toda creación, edición, baja lógica o reactivación queda auditada con antes/después en `audit_log` bajo `audit_entity_type = 'WEAR_COMPONENT_RULE'`.
* **Criterio EARS 02.2 (Inicialización segura de estados y catálogo semilla):**
  1. **CUANDO** se cree o reactive una regla activa, se dé de alta una máquina activa o se cambie `machines.model` en M04 a un modelo con reglas activas, **EL SISTEMA DEBERÁ** asegurar filas en `machine_component_wear_states` para cada pareja `(machine_id, rule_id)` faltante con `exact_cycles_since_reset = 0`, `provisional_estimated_cycles = 0`, `last_reset_at = CURRENT_TIMESTAMP` y `last_reset_source = 'INITIAL_BASELINE'`, evitando disparar órdenes falsas sobre histórico previo no monitorizado.
  2. La migración `036` y `supabase_seeds.sql` incluirán semillas idempotentes reales para modelos presentes en el parque (p. ej. *Necta Korinto*, *Saeco Cristallo*, *Fas Fast 900*, *Jofemar Vision*).

---

### RF-03 · Motor Híbrido de Ciclos sin Doble Conteo (`D2`, `Q1=A`, `Q2=A`, `QA-1`–`QA-3`, `QA-5`, Art. I.3, Art. III.3)

* **Criterio EARS 03.1 (Ingesta automática desde `.dex` M39 — Prioridad 1, `QA-3`):**
  1. **CUANDO** se importe un volcado `.dex` `ACTIVE` en M39 (`MachineDexAuditService`), dentro de la misma transacción (bajo `FOR UPDATE` sobre `machines` y `machine_component_wear_states`), **EL SISTEMA DEBERÁ** registrar una fila en `machine_usage_readings` con `source = 'DEX_AUDIT'`, `status = 'ACTIVE'`, `counter_value = va1_total_vend_units`, `dex_audit_id = audit.id`, `captured_at = audit.captured_at`, vinculando `restock_visit_id` / `cash_collection_id` / `incident_id` si el `.dex` los trae.
  2. El cálculo de `delta_cycles` en lecturas exactas (`DEX_AUDIT` y `MANUAL_*`) toma como referencia las lecturas exactas **`ACTIVE`** (`status = 'ACTIVE' AND is_estimated = FALSE AND out_of_order = FALSE`) de la máquina:
     * **Primero:** si existe ya una lectura exacta `ACTIVE` posterior (`captured_at > new.captured_at`), se guarda con `out_of_order = TRUE`, `delta_source = 'OUT_OF_ORDER_IGNORED'`, `delta_cycles = 0` sin recálculo retroactivo (`Q2=A`).
     * En otro caso, busca la última lectura exacta `ACTIVE` con `captured_at <= new.captured_at`:
       * Si no existe lectura exacta previa: `delta_source = 'INITIAL_BASELINE'`, `delta_cycles = 0`, `has_exact_cycle_source = TRUE`.
       * Si existe y `new.counter_value >= prev.counter_value`: `delta_source = 'PREVIOUS_READING'`, `delta_cycles = new.counter_value - prev.counter_value`.
       * Si la fuente es `DEX_AUDIT` y `new.counter_value < prev.counter_value` (`QA-3`): si el `.dex` aporta `va1_reset_vend_units !== null` usa `delta_cycles = va1_reset_vend_units` con `delta_source = 'RESET_FALLBACK'`; si **no** lo aporta, fija **`delta_source = 'UNAVAILABLE'`**, **`delta_cycles = 0`**, `is_counter_reset = TRUE`, reancla `last_exact_reading_id` / `last_exact_reading_at` al nuevo `counter_value` (cero cifras inventadas, **Art. I.3**) y expone aviso informativo en Coordinación.
  3. **Anulación `VOIDED` en M39:** si un volcado `.dex` vinculado pasa posteriormente a `'VOIDED'`, la fila en `machine_usage_readings` jamás se borra ni reescribe (**Art. III.3**), y Coordinación expone `source_dex_voided = TRUE` para revisión o reseteo manual.

* **Criterio EARS 03.2 (Captura manual en unidades, anulación lógica `VOIDED` y concurrencia — `Q2=A`, `QA-1`, `QA-2`, `QA-5`):**
  1. **EL SISTEMA DEBERÁ** validar `captured_at <= NOW() + INTERVAL '5 minutes'` en toda lectura manual (`422 FUTURE_CAPTURED_AT_NOT_ALLOWED`, `QA-2`) y permitir su registro entero (`counter_value >= 0`) a:
     * `RESTOCKER` (`source = 'MANUAL_RESTOCKER'`), opcionalmente vinculada a una visita M34 o recaudación M35, únicamente en máquinas activas de sus zonas operativas cubiertas hoy (`403 MACHINE_OUTSIDE_RESTOCKER_ZONES` fuera) y bloqueada con **`409 SANITARY_USAGE_READING_BLOCKED`** (app + SQL) si la máquina está en `QUARANTINE` o tiene incidencia abierta `TEMPERATURE_COLD` (`QA-1`).
     * `TECHNICIAN` (`source = 'MANUAL_TECHNICIAN'`), únicamente en máquinas de su ruta o zonas operativas (`403 MACHINE_OUTSIDE_TECHNICIAN_SCOPE` fuera).
     * `COORDINATOR` (`source = 'MANUAL_COORDINATOR'`) sobre cualquier máquina activa.
  2. **Validación de retroceso (`Q2=A`):** si existe lectura exacta `ACTIVE` previa (`out_of_order = FALSE`, `captured_at <= new.captured_at`) y `new.counter_value < prev.counter_value`:
     * **SI** `is_counter_reset = FALSE` (o ausente), rechaza con **`422 Unprocessable Entity` (`COUNTER_REGRESSION_REQUIRES_RESET`)**.
     * **SI** `is_counter_reset = TRUE`, exige `counter_reset_notes` de `20..500` caracteres reales con $\ge 3$ bloques alfanuméricos (**Art. V.1**, `422 COUNTER_RESET_NOTES_REQUIRED`), registra `delta_source = 'RESET_FALLBACK'` y `delta_cycles = new.counter_value`.
  3. **Lecturas atrasadas (`Q2=A`):** si existe una lectura exacta `ACTIVE` posterior (`captured_at > new.captured_at`), se persiste con `out_of_order = TRUE`, `delta_source = 'OUT_OF_ORDER_IGNORED'`, `delta_cycles = 0`, sin alterar estados existentes.
  4. **Anulación lógica de lecturas `MANUAL_*` (`QA-2`, Art. III.2, Art. V.1):** `COORDINATOR` puede ejecutar `POST /api/coordinator/usage-readings/{id}/void` con `void_reason` (`20..500` caracteres reales y $\ge 3$ bloques alfanuméricos, `422 VOID_REASON_REQUIRED`). Rechaza con `409 USAGE_READING_ALREADY_VOIDED` si ya estaba anulada y `422 USAGE_READING_NOT_VOIDABLE` si `source` no es `MANUAL_*`. Transiciona `status = 'VOIDED'`, sella metadatos de anulación, registra antes/después en `audit_log` (`MACHINE_USAGE_READING`), excluye la lectura de futuros predecesores y, si era `out_of_order = FALSE` y su `captured_at >= state.last_reset_at`, descuenta `delta_cycles` de `exact_cycles_since_reset` (con suelo `0`) y reposiciona `last_exact_reading_id` / `last_exact_reading_at` al predecesor exacto `ACTIVE` anterior válido (sin modificar órdenes cerradas ni reseteos previos).
  5. **Concurrencia de códigos (`QA-5`):** la reserva de `reading_code` (`USR-AAAA-NNNN`) y `order_code` implementará reintento acotado ante colisión transitoria `23505`.

* **Criterio EARS 03.3 (Respaldo automático M34 solo `UNIT` y regla anti-doble-conteo — `Q1=A`, `QA-3`):**
  1. **CUANDO** se complete una visita de reposición M34 (`COMPLETED`), si la visita no tiene asociada una lectura `DEX_AUDIT` (ni `dex_audit_id`) ni una lectura manual en el mismo acto, **EL SISTEMA DEBERÁ** calcular el consumo físico observado **exclusivamente** sobre los ítems de la visita cuyo producto tenga `vending_products.unit_type = 'UNIT'` frente a la visita `COMPLETED` inmediata anterior de la misma máquina:
     $$\text{estimated\_delta} = \sum_{i \in \text{UNIT}} \max\big(0,\; \text{prev\_item}_i.\text{qty\_after} - \text{curr\_item}_i.\text{qty\_before}\big)$$
  2. **Primera visita o sin consumo `UNIT` (`QA-3`):** si es la primera visita `COMPLETED` de la máquina (sin visita previa) o si `estimated_delta === 0` (incluidos equipos solo con `GRAMS`/`SLEEVE`), **no** se crea fila `RESTOCK_ESTIMATED` ni se inventan ciclos; si la máquina carece de lectura exacta (`has_exact_cycle_source = FALSE`), sus componentes permanecen en `NO_CYCLE_SOURCE`.
  3. Si la visita M34 ocurre antes o en el mismo instante que `last_exact_reading_at`, se persiste con `out_of_order = TRUE`, `delta_source = 'OUT_OF_ORDER_IGNORED'`, `delta_cycles = 0` para evitar doble conteo.
  4. **Actualización de estados (`machine_component_wear_states`) sin doble conteo:**
     * Al aplicarse una lectura **exacta** (`DEX_AUDIT` o `MANUAL_*`) con `out_of_order = FALSE`: para cada regla activa vigente de la máquina, `exact_cycles_since_reset += delta_cycles`, `provisional_estimated_cycles = 0`, `has_exact_cycle_source = TRUE`, `last_exact_reading_id` y `last_exact_reading_at` actualizados.
     * Al aplicarse una lectura **estimada** (`RESTOCK_ESTIMATED`) con `out_of_order = FALSE` y `delta_cycles > 0`: `provisional_estimated_cycles += delta_cycles` (sin tocar `exact_cycles_since_reset`).

---

### RF-04 · Evaluación de Desgaste, Disparo `USAGE_WEAR`, Escalonamiento Anti-Bucle y Anexión (`D3`, `D4`, `Q3=A`, `Q4=A`, `Q5=A`, `QA-1`, `QA-4`, `QA-5`)

* **Criterio EARS 04.1 (Cálculo de etapa `wear_alert_stage` y criterio "lo primero que venza"):**
  1. Para cada pareja `(machine_id, rule_id)` activa cuya regla coincida con el `machine_model_key` vigente de la máquina:
     * `effective_cycles = exact_cycles_since_reset + provisional_estimated_cycles`.
     * `warning_cycles = CEIL(rule.cycle_limit * rule.warning_threshold_pct / 100.0)`.
     * `wear_pct = ROUND((effective_cycles / rule.cycle_limit) * 100, 1)`.
     * `days_since_reset = FLOOR((NOW() - last_reset_at) / 86400)` en `Europe/Madrid`.
     * `calendar_due = (rule.max_interval_days !== null && days_since_reset >= rule.max_interval_days)`.
  2. La etapa resultante es:
     * Si `deferred_at_stage === 'CRITICAL_100'` o `deferred_at_stage === 'CALENDAR_DUE'`: **`'DEFERRED_MANUAL_ONLY'`** (alerta roja persistente; nunca vuelve a auto-disparar).
     * Si `deferred_at_stage === 'WARNING_90'` y `!calendar_due` y `effective_cycles < rule.cycle_limit`: **`'DEFERRED_WAIT_100'`** (suprimida hasta alcanzar `100 %` o vencer días).
     * Si `effective_cycles >= rule.cycle_limit`: **`'CRITICAL_100'`** (elegible para disparo).
     * Si `calendar_due`: **`'CALENDAR_DUE'`** (elegible para disparo, incluso si `has_exact_cycle_source = FALSE`).
     * Si `effective_cycles >= warning_cycles`: **`'WARNING_90'`** (elegible para disparo).
     * Si `!has_exact_cycle_source && provisional_estimated_cycles === 0`: **`'NO_CYCLE_SOURCE'`**.
     * En otro caso: **`'OK'`**.

* **Criterio EARS 04.2 (Disparo automático, anexión a orden abierta, cancelación manual y convivencia con M05 — `Q3=A`–`Q5=A`, `QA-1`, `QA-5`):**
  1. La evaluación de desgaste se ejecuta: (a) tras toda lectura aplicada con `delta_cycles > 0`, (b) al crear o editar una regla activa (`QA-4`), y (c) durante el barrido periódico de `PreventiveOrderSchedulerService::generateDueOrders()`.
  2. **Exclusión de máquinas bloqueadas (`Q4=A`):** omitir toda máquina con `is_active = FALSE`, `deleted_at IS NOT NULL`, `is_seasonal_pause = TRUE`, `sanitary_status = 'SEASONAL_PAUSE'` o `sanitary_status = 'QUARANTINE'`.
  3. **Cuando existan reglas elegibles (`WARNING_90`, `CRITICAL_100`, `CALENDAR_DUE`) en una máquina habilitada:**
     * **Si no existe** orden `USAGE_WEAR` activa (`PENDING_ASSIGNMENT`, `SCHEDULED`, `IN_INSPECTION`, `'EXPIRED'`): crea una nueva orden en `preventive_orders` (`order_type = 'USAGE_WEAR'`, `status = 'PENDING_ASSIGNMENT'`, `scheduled_date = CURRENT_DATE + 3 días` o `CURRENT_DATE` si hay algún componente en `CRITICAL_100`/`CALENDAR_DUE`, `due_date = scheduled_date + 2 días`), inserta todas las reglas elegibles en `preventive_order_wear_items`, audita en `audit_log` y encola **una única notificación** en `notification_outbox` (`template = 'USAGE_WEAR_PREVENTIVE_TRIGGERED'`, **`priority = 'STANDARD'`**, `dedup_key = 'usage_wear_order_' || order_id`, exclusivamente hacia canales internos de Coordinación, **Art. V.4**, `QA-1`).
     * **Si ya existe** una orden `USAGE_WEAR` en estado `'PENDING_ASSIGNMENT'`, `'SCHEDULED'` o `'EXPIRED'`: anexa únicamente los componentes elegibles que aún no figuren en `preventive_order_wear_items` de esa orden.
     * **Si ya existe** una orden `USAGE_WEAR` en estado `'IN_INSPECTION'`: **NO** modifica los ítems de la orden en curso (`Q3=A`).
  4. **Cancelación lógica manual en Coordinación (`QA-5`):** `COORDINATOR` puede cancelar una orden `USAGE_WEAR` en `'PENDING_ASSIGNMENT'`, `'SCHEDULED'` o `'EXPIRED'` (`POST /api/coordinator/usage-wear/orders/{id}/cancel`) exigiendo `cancellation_reason` (`20..500` chars reales, $\ge 3$ bloques alfanuméricos, Art. V.1). Pasa la orden a `'CANCELLED'`, marca los ítems `PENDING` como `'DEFERRED'` sin resetear contadores y fija `deferred_at_stage = 'CRITICAL_100'` (`DEFERRED_MANUAL_ONLY`) en sus estados para evitar re-disparo automático en el siguiente barrido. Si la orden estaba `'IN_INSPECTION'` o cerrada, devuelve `409 USAGE_WEAR_ORDER_CANNOT_CANCEL`.
  5. **Desacoplamiento sanitario absoluto (Art. II, `QA-1`):** `USAGE_WEAR` jamás modifica `machines.next_sanitary_inspection_due`, `machines.last_sanitary_inspection_at`, `machines.sanitary_status`, ni emite certificados higiénicos, y queda excluida de KPIs sanitarios.
  6. **Traslado físico de sede (`Q4=A`):** en `handleMachineTransfer()`, `machine_component_wear_states` viaja intacto con `machine_id`; si existe `USAGE_WEAR` previa en `'PENDING_ASSIGNMENT'`, `'SCHEDULED'` o `'EXPIRED'`, se cancela lógicamente (`CANCELLED`, **Art. III**) y sus ítems `PENDING` pasan a `DEFERRED` con el motivo del traslado. Los estados de desgaste no se tocan y no se marca `DEFERRED_MANUAL_ONLY`; la re-evaluación en la nueva `location_id` puede emitir una orden nueva si el componente sigue en alerta.

---

### RF-05 · Ejecución y Cierre de `USAGE_WEAR` en Móvil del Técnico SAT y Reseteo Auditado (`D5`, `Q3=A`, `Q4=A`, `QA-1`, `QA-4`, `QA-5`, Art. II.2, V.1, V.4)

* **Criterio EARS 05.1 (Bloqueo sanitario en ejecución/reclamo, vista móvil y badge de stock M18):**
  1. `TechnicianRouteView.js` / `TechnicianPreventiveRouteTab.js` mostrarán las órdenes `USAGE_WEAR` diferenciadas visualmente con la etiqueta **"Desgaste por Uso (`USAGE_WEAR`)"**, listando sus componentes (`preventive_order_wear_items`) con ciclos al disparo, límite de ciclos, porcentaje, días desde último reseteo y, cuando `spare_part_id_snapshot IS NOT NULL`, un **badge informativo** de unidades disponibles en la furgoneta del técnico (`technician_van_stocks`, M18, **sin importes económicos**, **Art. V.4**).
  2. **Reclamo oportunista online (`QA-5`):** el técnico in situ en sede habilitada puede reclamar una orden `USAGE_WEAR` en `'PENDING_ASSIGNMENT'` usando el flujo online de autoasignación (`claim`), sujeto a las mismas guardas de titularidad única (Art. V.3) y bloqueo sanitario.
  3. **SI** `machines.sanitary_status = 'QUARANTINE'`, todo intento del técnico o coordinador de reclamar (`claim`), iniciar (`IN_INSPECTION`) o completar (`COMPLETED`) una orden `USAGE_WEAR` devolverá **`409 Conflict` (`SANITARY_QUARANTINE_BLOCKED`)** (validado en servicio y en trigger PostgreSQL `enforce_usage_wear_sanitary_guard()`, `Q4=A`, `QA-5`, **Art. II.2**).
* **Criterio EARS 05.2 (Dictamen obligatorio por componente pendiente al completar `USAGE_WEAR`):**
  1. Para pasar una `USAGE_WEAR` de `IN_INSPECTION` a `COMPLETED` (dejando `preventive_orders.result = NULL`, `QA-1`), el técnico **DEBERÁ** enviar dictamen explícito para todos los ítems que sigan en `outcome = 'PENDING'` (omitiendo los ya marcados `'RESOLVED_EXTERNALLY'`, `422 WEAR_ITEMS_DECISION_INCOMPLETE` si falta alguno pendiente, `QA-4`):
     * **`SERVICED_OR_REPLACED`:** `technician_notes` opcional (`<= 500` chars). Fija `reset_applied = TRUE`, `cycles_at_completion = effective_cycles`, `completed_at = NOW()`, reinicia en `machine_component_wear_states` `exact_cycles_since_reset = 0`, `provisional_estimated_cycles = 0`, `last_reset_at = completed_at`, `last_reset_source = 'USAGE_WEAR_ORDER'`, `last_reset_by = actor_id`, `last_reset_order_id = order.id`, limpia `deferred_*`, y audita en `audit_log` (`MACHINE_COMPONENT_WEAR`). Permite declarar repuestos consumidos reutilizando M06/M18 (no bloqueante).
     * **`DEFERRED`:** exige `technician_notes` de `20..500` caracteres reales con $\ge 3$ bloques alfanuméricos (**Art. V.1**, `422 DEFER_REASON_REQUIRED`). Fija `reset_applied = FALSE`, `cycles_at_completion = effective_cycles`, **no** reinicia los contadores y sella `deferred_at_stage = item.trigger_stage`, `deferred_at = completed_at`, `deferred_reason = technician_notes`, `deferred_order_id = order.id` (`Q3=A`).
* **Criterio EARS 05.3 (Reseteo manual auditado en Coordinación — `D5`, `QA-4`, Art. III.3, Art. V.1):**
  1. **EL SISTEMA DEBERÁ** exponer exclusivamente a `COORDINATOR` `POST /api/coordinator/machines/{machineId}/wear/{ruleId}/reset`, exigiendo `reset_reason` (`20..500` caracteres reales, $\ge 3$ bloques alfanuméricos, `422 RESET_REASON_REQUIRED`, **Art. V.1**).
  2. **SI** existe una orden `USAGE_WEAR` en estado `'IN_INSPECTION'` que contenga un ítem `PENDING` para esa `ruleId`, rechaza con **`409 Conflict` (`USAGE_WEAR_ORDER_IN_INSPECTION`)** para evitar colisión con la visita en curso (`QA-4`).
  3. Bajo bloqueo `FOR UPDATE`, reinicia `exact_cycles_since_reset = 0`, `provisional_estimated_cycles = 0`, `last_reset_at = NOW()`, `last_reset_source = 'COORDINATOR_MANUAL_RESET'`, `last_reset_by = coordinator_id`, `last_reset_reason = reset_reason`, limpia todo estado `deferred_*` y registra antes/después en `audit_log` (`MACHINE_COMPONENT_WEAR`).
  4. **Sincronización con orden no iniciada (`QA-4`):** si existe una orden `USAGE_WEAR` en `'PENDING_ASSIGNMENT'`, `'SCHEDULED'` o `'EXPIRED'` con ítem `'PENDING'` para esa `ruleId`, actualiza ese ítem a `outcome = 'RESOLVED_EXTERNALLY'`, `technician_notes = reset_reason`, `reset_applied = TRUE`, `completed_at = NOW()`; si tras ello no queda ningún ítem en `'PENDING'`, cancela lógicamente la orden padre (`status = 'CANCELLED'`, **Art. III**).

---

### RF-06 · Soporte Offline PWA (M24) para Lecturas Manuales y Órdenes `USAGE_WEAR` (`Q5=A`, Art. III.3)

* **Criterio EARS 06.1 (Encolado FIFO `IndexedDB` e idempotencia):**
  1. **MIENTRAS** `RESTOCKER` o `TECHNICIAN` opere sin cobertura en `RestockerRouteView.js` o `TechnicianRouteView.js`, el cliente PWA encolará en la cola FIFO `IndexedDB` del usuario autenticado (aislada por `user_id`, M24):
     * `RECORD_MANUAL_USAGE_READING` (`machine_id`, `counter_value`, `is_counter_reset`, `counter_reset_notes`, `captured_at`, `client_mutation_id`).
     * `START_USAGE_WEAR_ORDER` y `COMPLETE_USAGE_WEAR_ORDER` (`order_id`, `items[]` con `outcome` + `technician_notes`, `completed_at`, `client_mutation_id`).
     * *(El reclamo oportunista `claim` de órdenes libres `PENDING_ASSIGNMENT` es estrictamente online, al igual que en M05/M16).*
  2. En sincronización al recuperar red:
     * Mismo `(actor_id, client_mutation_id)` sobre el mismo destino (`machine_id` / `order_id`) devuelve **`200 OK`** (`idempotent_replay = true`) sin duplicar lecturas ni reseteos.
     * Mismo `(actor_id, client_mutation_id)` sobre distinto destino devuelve **`409 CLIENT_MUTATION_ID_ALREADY_USED`**.
     * Errores de negocio diferidos (`409 SANITARY_QUARANTINE_BLOCKED`, `409 SANITARY_USAGE_READING_BLOCKED`, `422 COUNTER_REGRESSION_REQUIRES_RESET`, `409 ORDER_ALREADY_FINALIZED`, `403`) envían únicamente esa mutación a la bandeja de conflictos con opción de **volcado/descarte auditado en 1 toque** (`audit_log`, entidad `MACHINE` / `PREVENTIVE_ORDER`) sin bloquear las operaciones M34, M35, M36 o M05 posteriores en la cola FIFO.

---

### RF-07 · Consola de Desgaste en Coordinación, Emisión/Cancelación Manual y Exportación CSV UTF-8 BOM (`Q6=A`, `QA-2`, `QA-4`, `QA-5`, Art. V.4)

* **Criterio EARS 07.1 (Consola operativa en Coordinación):**
  1. **EL SISTEMA DEBERÁ** incorporar una sub-vista dedicada en Coordinación (**«🔧 Desgaste y Ciclos por Uso»** dentro de la pestaña Preventivo) con:
     * **KPIs del parque (reactivos al filtro):** máquinas monitorizadas, componentes en alerta (`WARNING_90` + `CALENDAR_DUE`), componentes críticos (`CRITICAL_100` + `DEFERRED_MANUAL_ONLY`), máquinas sin fuente de ciclos (`NO_CYCLE_SOURCE`), y órdenes `USAGE_WEAR` abiertas.
     * **Filtros:** zona operativa (`zone_id`), sede (`location_id`), modelo (`machine_model_key`), etapa de alerta (`wear_alert_stage`), solo máquinas `NO_CYCLE_SOURCE`, y búsqueda por código de máquina/componente.
     * **Sub-panel CRUD de reglas por modelo (`RF-02`):** alta, edición, baja lógica y reactivación de `machine_wear_component_rules`.
     * **Ficha de detalle por máquina:** estado de cada componente (`exact_cycles_since_reset`, `provisional_estimated_cycles`, `effective_cycles`, `cycle_limit`, `%`, días desde reseteo, `wear_alert_stage`, aviso `source_dex_voided` / `UNAVAILABLE` si aplica), botón de **lectura manual en Coordinación**, botón de **reseteo manual auditado** (`RF-05.3`), botón de **emisión manual de orden `USAGE_WEAR`** (permitido **exclusivamente** cuando exista al menos un componente en etapa de alerta `WARNING_90`, `CRITICAL_100`, `CALENDAR_DUE`, `DEFERRED_WAIT_100` o `DEFERRED_MANUAL_ONLY`; devuelve `422 NO_ALERT_COMPONENTS_TO_TRIGGER` si todos están `OK` y `409` en `QUARANTINE` o si ya hay orden abierta, `QA-4`), botón de **cancelación lógica de orden `USAGE_WEAR`** no iniciada (`QA-5`), e historial inmutable paginado de `machine_usage_readings` con acción **«Anular (`VOIDED`)»** solo sobre filas `MANUAL_*` en estado `ACTIVE` (`QA-2`).
* **Criterio EARS 07.2 (Exportación CSV UTF-8 BOM):**
  1. **EL SISTEMA DEBERÁ** ofrecer exportación autenticada exclusiva para `COORDINATOR` (`GET /api/coordinator/usage-wear/export-csv`) con BOM UTF-8, separador `;`, fechas en `Europe/Madrid`, neutralización anti-inyección de fórmulas en celdas que comiencen por `=`, `+`, `-`, `@`, `\t` o `\r`, y registro de auditoría en `audit_log`.

---

### RF-08 · Segregación de Datos y Opacidad Constitucional (`QA-5`, Art. V.4)

* **Criterio EARS 08.1 (Proyecciones cerradas por rol y opacidad absoluta en Sede/QR/A4):**
  1. **EL SISTEMA DEBERÁ** aplicar proyecciones estrictas por rol:
     * `COORDINATOR`: accede a toda la información operativa del desgaste, reglas, lecturas e historial de reseteos/anulaciones.
     * `TECHNICIAN`: accede exclusivamente a órdenes `USAGE_WEAR` asignadas o reclamables en su perímetro, con ciclos/días y disponibilidad en unidades de su furgoneta (`M18`), **sin** `reference_cost` ni importes económicos.
     * `RESTOCKER`: accede únicamente a la captura de lectura manual y último contador en unidades de máquinas en su perímetro vigente, **sin** reglas administrativas, costes ni datos financieros M35.
     * `LOCATION_RESPONSIBLE`, Canal Público QR y Albaranes A4: **cero exposición**; toda ruta de `/api/site/*`, `/api/public/*`, vistas/reportes externos e impresión A4 excluye terminantemente reglas, lecturas, contadores y filtra `order_type <> 'USAGE_WEAR'` en cualquier consulta sobre `preventive_orders` (`QA-5`).

---

## 5. Requisitos No Funcionales (RNF)

* **RNF-01 · Rendimiento y Presupuesto de Latencia (Supavisor/PostgreSQL):** Todas las actualizaciones de contadores y creación/anexión de `USAGE_WEAR` adquieren bloqueo `SELECT ... FROM machines WHERE id = :id FOR UPDATE` en transacciones cortas sin llamadas externas. Índices compuestos sobre `(machine_id, captured_at DESC, id DESC)` en `machine_usage_readings` y sobre `(machine_id, rule_id)` en `machine_component_wear_states` garantizan respuesta `< 250 ms` en consola y endpoints móviles.
* **RNF-02 · Defensa en Profundidad SQL (Art. II.2, Art. III, Art. V.1):**
  1. Triggers `prevent_hard_delete()` en Tablas 55, 56, 57 y 58.
  2. Trigger `enforce_usage_reading_immutability()` en Tabla 56 (`BEFORE UPDATE` permitiendo solo `ACTIVE` $\rightarrow$ `VOIDED` en `MANUAL_*`).
  3. Trigger `enforce_usage_reading_sanitary_guard()` en Tabla 56 bloqueando `MANUAL_RESTOCKER` en `QUARANTINE` o con avería abierta `TEMPERATURE_COLD`.
  4. Trigger `enforce_usage_wear_sanitary_guard()` en `preventive_orders` bloqueando creación, reclamo/asignación, inicio o cierre de `USAGE_WEAR` con `sanitary_status = 'QUARANTINE'` (`SQLSTATE '45000'`).
  5. `CHECK` SQL en `counter_reset_notes`, `void_reason` y `preventive_order_wear_items.technician_notes` exigiendo $\ge 20$ caracteres reales y $\ge 3$ bloques alfanuméricos.
* **RNF-03 · Dogma Vanilla y Diseño Visual (Art. IV):** Cero dependencias externas en PHP 8.2+ y Vue 3 ESM; cumplimiento estricto de [`docs/design.md`](../../docs/design.md) (paleta `#2560ff` / `#f9fafb` / `#2c333f`, bordes `4px`/`8px`, hairline borders) y trazado responsivo sin desbordamiento horizontal a `360 × 800 px` en móvil y `1440 × 900 px` en escritorio.
* **RNF-04 · Zona Horaria y Codificación:** Evaluación de `days_since_reset`, deriva `captured_at <= NOW() + 5 min`, programación de fechas y exportación CSV en `Europe/Madrid`; persistencia `TIMESTAMPTZ` en PostgreSQL y respuestas JSON `application/json; charset=utf-8`.

---

## 6. Catálogo de Endpoints REST y Códigos HTTP Canónicos

| Método y Ruta | Roles Permitidos | Propósito y Contrato Clave | Códigos de Error Canónicos |
| :--- | :--- | :--- | :--- |
| `GET /api/coordinator/wear-rules` | `COORDINATOR` | Listar reglas por modelo y componente (filtros por modelo y estado activo). | `403` |
| `POST /api/coordinator/wear-rules` | `COORDINATOR` | Crear regla `(machine_model_key, component_code)` e inicializar estados base en máquinas del modelo. | `403`, `409 WEAR_RULE_ALREADY_EXISTS`, `422 INVALID_SPARE_PART` |
| `PUT /api/coordinator/wear-rules/{id}` | `COORDINATOR` | Actualizar límites/umbral/días/repuesto (con reevaluación inmediata) o alternar baja/reactivación lógica (`is_active`). | `403`, `404`, `409 WEAR_RULE_ALREADY_EXISTS`, `422` |
| `GET /api/coordinator/usage-wear/overview` | `COORDINATOR` | KPIs del parque y listado filtrable de máquinas/componentes con su `wear_alert_stage`. | `403`, `422` |
| `GET /api/coordinator/machines/{machineId}/usage-wear` | `COORDINATOR` | Ficha completa de desgaste de una máquina e historial paginado de `machine_usage_readings`. | `403`, `404` |
| `POST /api/coordinator/machines/{machineId}/usage-readings` | `COORDINATOR` | Registrar lectura manual en Coordinación (admite `is_counter_reset = TRUE` con motivo $\ge 20$ chars). | `403`, `404`, `422 FUTURE_CAPTURED_AT_NOT_ALLOWED`, `422 COUNTER_REGRESSION_REQUIRES_RESET`, `422 COUNTER_RESET_NOTES_REQUIRED` |
| `POST /api/coordinator/usage-readings/{id}/void` | `COORDINATOR` | Anular lógicamente (`ACTIVE` $\rightarrow$ `VOIDED`) una lectura `MANUAL_*` con `void_reason` ($\ge 20$ chars reales, Art. V.1). | `403`, `404`, `409 USAGE_READING_ALREADY_VOIDED`, `422 USAGE_READING_NOT_VOIDABLE`, `422 VOID_REASON_REQUIRED` |
| `POST /api/coordinator/machines/{machineId}/wear/{ruleId}/reset` | `COORDINATOR` | Reseteo manual auditado de componente (`reset_reason` $\ge 20$ chars; marca `'RESOLVED_EXTERNALLY'` en orden no iniciada). | `403`, `404`, `409 USAGE_WEAR_ORDER_IN_INSPECTION`, `422 RESET_REASON_REQUIRED` |
| `POST /api/coordinator/machines/{machineId}/usage-wear/trigger` | `COORDINATOR` | Emisión manual de orden `USAGE_WEAR` sobre componentes en etapa de alerta (`WARNING_90`..`DEFERRED_MANUAL_ONLY`). | `403`, `404`, `409 SANITARY_QUARANTINE_BLOCKED`, `409 USAGE_WEAR_ORDER_ALREADY_OPEN`, `422 NO_ALERT_COMPONENTS_TO_TRIGGER` |
| `POST /api/coordinator/usage-wear/orders/{id}/cancel` | `COORDINATOR` | Cancelación lógica de `USAGE_WEAR` no iniciada (`cancellation_reason` $\ge 20$ chars; pasa ítems `PENDING` a `DEFERRED_MANUAL_ONLY`). | `403`, `404`, `409 USAGE_WEAR_ORDER_CANNOT_CANCEL`, `422 CANCELLATION_REASON_REQUIRED` |
| `POST /api/coordinator/preventive-orders/generate-usage-wear` | `COORDINATOR` | Ejecutar barrido programado de desgaste (ciclos + `max_interval_days`). | `403` |
| `GET /api/coordinator/usage-wear/export-csv` | `COORDINATOR` | Descarga CSV UTF-8 BOM (`;`) neutralizada contra fórmulas y auditada en `audit_log`. | `403`, `422` |
| `POST /api/technician/machines/{machineId}/usage-readings` | `TECHNICIAN` | Captura manual de contador en unidades (online/offline M24, con idempotencia `client_mutation_id`). | `403 MACHINE_OUTSIDE_TECHNICIAN_SCOPE`, `404`, `409 CLIENT_MUTATION_ID_ALREADY_USED`, `422` |
| `GET /api/technician/usage-wear/orders/{id}` | `TECHNICIAN` | Detalle de orden `USAGE_WEAR` asignada con componentes, desgaste y stock en furgoneta M18 (sin costes). | `403`, `404` |
| `POST /api/technician/usage-wear/orders/{id}/start` | `TECHNICIAN` | Pasar orden `USAGE_WEAR` asignada a `IN_INSPECTION` (bloqueado en `QUARANTINE`). | `403`, `404`, `409 SANITARY_QUARANTINE_BLOCKED`, `409` |
| `POST /api/technician/usage-wear/orders/{id}/complete` | `TECHNICIAN` | Cerrar orden `USAGE_WEAR` dictaminando todos los ítems aún `PENDING` (`SERVICED_OR_REPLACED` / `DEFERRED`). | `403`, `404`, `409 SANITARY_QUARANTINE_BLOCKED`, `422 WEAR_ITEMS_DECISION_INCOMPLETE`, `422 DEFER_REASON_REQUIRED` |
| `POST /api/restocker/machines/{machineId}/usage-readings` | `RESTOCKER` | Captura manual opcional de contador en unidades en ruta (online/offline M24, bloqueada en `QUARANTINE`/`TEMPERATURE_COLD`). | `403 MACHINE_OUTSIDE_RESTOCKER_ZONES`, `404`, `409 SANITARY_USAGE_READING_BLOCKED`, `409 CLIENT_MUTATION_ID_ALREADY_USED`, `422` |
| `GET /api/restocker/machines/{machineId}/usage-readings` | `RESTOCKER` | Última lectura `ACTIVE` y contador vigente en unidades dentro del perímetro del reponedor. | `403 MACHINE_OUTSIDE_RESTOCKER_ZONES`, `404` |

*(Nota: Las rutas existentes de autoasignación oportunista `claim` y listado de preventivas del técnico y coordinador mantienen compatibilidad con `order_type = 'USAGE_WEAR'` respetando `SANITARY_QUARANTINE_BLOCKED` al reclamar y proyectando `wear_items` con `result = NULL`; `PreventiveChecklistEvaluationService` rechaza evaluar una `USAGE_WEAR` como checklist sanitario `ROUTINE`.)*

---

## 7. Casos Límite Consolidados

| Caso Límite | Comportamiento Esperado |
| :--- | :--- |
| **1. Máquina `HOT_DRINKS` con `GRAMS`/`SLEEVE` sin `.dex` ni lectura manual (`Q1=A`, `QA-3`)** | El respaldo M34 ignora `GRAMS` y `SLEEVE`; primera visita M34 sin previa = `delta 0` sin crear fila. Los componentes quedan en `NO_CYCLE_SOURCE` (*"Sin fuente de ciclos · requiere .dex o lectura manual"*), vigilando únicamente `max_interval_days`. |
| **2. Visita M34 con `UNIT` seguida de un `.dex` (M39) sobre el mismo periodo** | M34 incrementa `provisional_estimated_cycles`. Al importarse el `.dex` en `captured_at >= last_exact_reading_at`, el delta exacto se suma a `exact_cycles_since_reset` y reinicia `provisional_estimated_cycles = 0`, evitando cualquier doble conteo. |
| **3. Retroceso en lectura manual vs. retroceso `.dex` sin `VA104` (`Q2=A`, `QA-3`)** | Manual `< prev` sin `is_counter_reset = TRUE` $\rightarrow$ `422 COUNTER_REGRESSION_REQUIRES_RESET`; con `is_counter_reset = TRUE` + motivo $\ge 20$ chars $\rightarrow$ `RESET_FALLBACK`. En `.dex` sin `va1_reset_vend_units` $\rightarrow$ `delta_source = 'UNAVAILABLE'`, `delta_cycles = 0`, reancla el nuevo contador y avisa en Coordinación (cero cifras inventadas, Art. I.3). |
| **4. Error de dedo al alza en lectura manual o `captured_at` en el futuro (`QA-2`)** | `captured_at > NOW() + 5 min` $\rightarrow$ `422 FUTURE_CAPTURED_AT_NOT_ALLOWED`. Una lectura `MANUAL_*` errónea al alza se anula lógicamente (`ACTIVE` $\rightarrow$ `VOIDED`) en Coordinación con motivo $\ge 20$ chars, descontando su delta si corresponde y devolviendo la serie al predecesor `ACTIVE` válido. |
| **5. Lectura atrasada (`captured_at < last_exact_reading_at`) o `.dex` `VOIDED`** | Lectura atrasada $\rightarrow$ `out_of_order = TRUE`, `OUT_OF_ORDER_IGNORED`, `delta_cycles = 0` sin recálculo retroactivo. Si un `.dex` pasa a `VOIDED` en M39, la lectura queda inmutable y Coordinación ve `source_dex_voided = TRUE`. |
| **6. Componente diferido en `WARNING_90` vs. `CRITICAL_100` vs. cancelación manual (`Q3=A`, `QA-5`)** | Diferido en `90 %–99 %` $\rightarrow$ `DEFERRED_WAIT_100` (solo re-dispara al `100 %` o vencer días). Diferido en `100 %` / vencido por días, o cancelado manualmente en Coordinación $\rightarrow$ `DEFERRED_MANUAL_ONLY` (cero bucles). |
| **7. Reseteo manual sobre `USAGE_WEAR` abierta vs. `IN_INSPECTION` (`QA-4`)** | En `PENDING_ASSIGNMENT`/`SCHEDULED`/`EXPIRED`, marca el ítem `'RESOLVED_EXTERNALLY'` (y cancela la orden si no quedan ítems `PENDING`). En `IN_INSPECTION`, devuelve `409 USAGE_WEAR_ORDER_IN_INSPECTION`. |
| **8. Nuevo componente en alerta con orden `USAGE_WEAR` abierta (`Q3=A`, `QA-1`)** | Se anexa si la orden está en `PENDING_ASSIGNMENT`, `SCHEDULED` o `EXPIRED`; nunca si está `IN_INSPECTION`. |
| **9. Primacía sanitaria `QUARANTINE` / `TEMPERATURE_COLD` (`Q4=A`, `QA-1`, `QA-5`)** | Scheduler omite `QUARANTINE`/`SEASONAL_PAUSE`/baja; `claim`, inicio o cierre de `USAGE_WEAR` en `QUARANTINE` devuelve `409 SANITARY_QUARANTINE_BLOCKED`; lectura manual del `RESTOCKER` en `QUARANTINE` o `TEMPERATURE_COLD` abierta devuelve `409 SANITARY_USAGE_READING_BLOCKED`. |
| **10. Coexistencia `ROUTINE` + `USAGE_WEAR` y traslado físico de sede (`Q4=A`, `QA-1`)** | Ambas órdenes coexisten; KPIs sanitarios y certificado de M05 excluyen `USAGE_WEAR` (`result = NULL`). En traslado de sede, el desgaste viaja con `machine_id`, se cancela `USAGE_WEAR` abierta previa (`PENDING_ASSIGNMENT`/`SCHEDULED`/`EXPIRED`) y se re-evalúa en destino. |
| **11. Conflicto Offline M24 y colisión concurrente de códigos (`Q5=A`, `QA-5`)** | Mutaciones fallidas (`409`/`422`) van a bandeja de conflictos sin frenar M34/M35/M36/M05 posteriores. Colisión transitoria de `USR-AAAA-NNNN`/`order_code` reintenta de forma acotada dentro de la capa de servicio. |
| **12. Acceso desde Sede, Canal Público QR o Albarán A4 (`QA-5`, Art. V.4)** | Cero endpoints disponibles (`403`/`404`) y filtro obligatorio `order_type <> 'USAGE_WEAR'` en toda consulta externa sobre `preventive_orders`. |

---

## 8. Fuera de Alcance (Art. VI · YAGNI)

Quedan explícitamente excluidos de este Módulo 40:
1. **Desgaste desagregado por selección o carril individual (`PA2` / `slot_code`):** Todo seguimiento opera sobre el contador global de servicios de la máquina (`D1`).
2. **Predicción estadística, regresión temporal o Machine Learning** para estimar fechas futuras de rotura.
3. **Analítica financiera / BI de costes de desgaste:** Queda reservada para un módulo analítico específico (Feature 31).
4. **Generación automática de órdenes de carga de furgoneta (M23):** Solo se muestra un badge informativo en móvil con el stock disponible en furgoneta (M18) cuando la regla tiene `spare_part_id`.
5. **Reseteo automático o manual de desgaste desde el cierre de averías correctivas (M06):** Todo reseteo fuera de `USAGE_WEAR` se canaliza exclusivamente por el reseteo manual auditado en Coordinación (`D5`).
6. **Firma digital del responsable de sede o emisión de Albarán A4** sobre órdenes `USAGE_WEAR`.
7. **Cualquier exposición en Portal de Sede (`LOCATION_RESPONSIBLE`), Canal Público QR o documentos externos** (**Art. V.4**).
8. **Ingesta telemática remota IoT por gateway/módem** (reservada a Features 18 y 19 del Bloque 5).

---

## 9. Criterios de Finalización (Definition of Done)

1. Migración `database/supabase_migrations/036_usage_based_preventive_maintenance.sql` y sincronización en `database/supabase_init.sql` con extensiones de enums, **6 nuevos tipos nativos `#56`–`#61`**, **Tablas 55–58**, índice único parcial de `USAGE_WEAR` activa (incluyendo `'EXPIRED'`), triggers `prevent_hard_delete()`, `enforce_usage_reading_immutability()`, `enforce_usage_reading_sanitary_guard()` y `enforce_usage_wear_sanitary_guard()`, verificados también en `new_engine`.
2. Servicios de dominio y aplicación en PHP 8.2+ puro (`declare(strict_types=1);`): catálogo de reglas con reevaluación, motor híbrido de ciclos sin doble conteo (`DEX_AUDIT` $\rightarrow$ `MANUAL_*` $\rightarrow$ `RESTOCK_ESTIMATED` solo `UNIT`), anulación `VOIDED` de lecturas manuales, scheduler `USAGE_WEAR` desacoplado de M05 con anti-bucle y anexión, ejecución/cierre/`claim` SAT, reseteo/cancelación/emisión manual en Coordinación, aviso `notification_outbox` con `priority = 'STANDARD'`, proyecciones estrictas por rol (filtro `order_type <> 'USAGE_WEAR'` en vistas externas) y exportación CSV UTF-8 BOM.
3. Integración completa en UI Vue 3 ESM (`docs/design.md`): consola de Coordinación, vista móvil `TechnicianRouteView.js` / `TechnicianPreventiveRouteTab.js` (órdenes `USAGE_WEAR` + badge stock M18 + `claim` + lectura manual + Offline M24) y `RestockerRouteView.js` (lectura manual opcional + Offline M24), sin desbordamiento a `360 × 800 px`.
4. Batería completa de pruebas unitarias, integración HTTP/RBAC/Art. V.4, concurrencia/idempotencia, constitucional PostgreSQL (`prevent_hard_delete`, inmutabilidad por etapas, `QUARANTINE`/`TEMPERATURE_COLD`), pruebas JS de UI/Offline y verificación real en navegador (`360 × 800` y escritorio) al **100 % en verde**, acompañada de `specs/40-usage-based-preventive-maintenance/traceability-matrix.md`.

---

## 10. Puerta de Aprobación SDD (Fase 2)

Esta especificación recoge íntegramente las decisiones funcionales, arquitectónicas y resoluciones QA aprobadas con el Product Owner el **2026-11-30** (`D1`–`D6`, `Q1`–`Q6` y `QA-1`–`QA-5`).<br>
**Estado actual:** Especificación `v1.1` aprobada y alineada con [`plan.md`](../40-usage-based-preventive-maintenance/plan.md) (`v1.1`) y [`tasks.md`](../40-usage-based-preventive-maintenance/tasks.md) (`v1.1`), lista para iniciar la ejecución en `T-UWM-01`.
