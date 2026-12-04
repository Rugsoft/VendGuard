# Revisión de la PR #26 · Hallazgos priorizados (Módulo 40)

| Campo | Valor |
| :--- | :--- |
| **Proyecto** | Gestor de Incidencias de Vending (*VendGuard*) |
| **PR** | [#26 · feat/usage-based-preventive-maintenance](https://github.com/Rugsoft/VendGuard/pull/26) |
| **Rama origen** | `feat/usage-based-preventive-maintenance` |
| **Rama destino** | `main` |
| **HEAD revisado** | `74d9d9bc442ee1b0cd29f9d8b7afded58a322f1c` |
| **Base** | `main` |
| **Fecha de la revisión** | 2026-12-03 |
| **Estado de la PR** | `OPEN`, no draft, `MERGEABLE`; **no fusionada** |
| **Alcance** | Diff `origin/main...HEAD`: 151 archivos, +35.261 / −252. Puentes M39/M34/M40, superficie HTTP, migraciones 036/037, modelos/calculadores, repositorios PDO, consola de Coordinación, vistas móviles y cola Offline. Contraste con `specs/functional/usage_based_preventive_maintenance_spec.md`, `specs/40-usage-based-preventive-maintenance/spec.md` y sus suites. |
| **Resultado** | **13 hallazgos funcionales/de seguridad** (6 bloqueantes, 3 altos, 1 medio y 3 menores), 1 hallazgo documental y 2 sospechas no concluyentes. Los hallazgos `PR26-01` a `PR26-14` están corregidos en la rama con pruebas de regresión y `git diff --check` limpio; la PR no se ha fusionado. |

> **Veredicto:** no quedan hallazgos abiertos. `PR26-01` a `PR26-13` están corregidos y cubiertos por regresiones, y `PR26-14` deja `git diff --check` limpio. La PR sigue sin fusionar.

---

## 1. Resumen ordenado por prioridad

| # | ID | Prioridad | Hallazgo | Impacto | Estado |
|---:|:---:|:---:|---|---|---|
| 1 | `PR26-01` | **Bloqueante** | La lectura DEX pierde el VA104 y los vínculos M34/M35/M16 | Reset DEX mal clasificado y lectura DEX sin trazabilidad | Corregido en la rama |
| 2 | `PR26-02` | **Bloqueante** | Reclamo y listado de `USAGE_WEAR` sin perímetro de técnico | Cualquier técnico puede listar/reclamar órdenes de otra zona | Corregido en la rama |
| 3 | `PR26-03` | **Bloqueante** | El respaldo M34 agrupa por producto, no por carril | Delta duplicado o perdido con el mismo producto en dos carriles | Corregido en la rama |
| 4 | `PR26-04` | **Bloqueante** | El respaldo M34 puede contar dos veces el mismo periodo | Estimación + lectura exacta del mismo acto | Corregido en la rama |
| 5 | `PR26-05` | **Bloqueante** | Vínculos de lecturas manuales sin validar máquina ni propietario | Vínculos cruzados y supresión de estimaciones ajenas | Corregido en la rama |
| 6 | `PR26-06` | **Bloqueante** | Los reseteos conservan el ancla exacta anterior | Sobreconteo de ciclos tras mantenimiento | Corregido en la rama |
| 7 | `PR26-07` | **Alta** | `updateRule()` permite cambiar la identidad funcional de una regla viva | Estados e ítems se reidentifican como otro componente/modelo | Corregido en la rama |
| 8 | `PR26-08` | **Alta** | La migración 037 puede violar el índice único y perder ciclos | Fallo de despliegue o pérdida de contadores vivos | Corregido en la rama |
| 9 | `PR26-09` | **Alta** | La última lectura del Reponedor puede ser una estimación sin contador | UI muestra el contador en blanco | Corregido en la rama |
| 10 | `PR26-10` | **Media** | El traslado cancela la orden pero deja ítems `PENDING` | Registro huérfano; contrato Q4 a confirmar | Corregido en la rama |
| 11 | `PR26-11` | **Menor** | KPIs de consola incompletos | `DEFERRED_WAIT_100` fuera de avisos y máquinas obsoletas contadas | Corregido en la rama |
| 12 | `PR26-12` | **Menor** | Contador vacío convertido en 0 en Técnico/offline | Baseline 0 no introducido | Corregido en la rama |
| 13 | `PR26-13` | **Menor** | Guarda de rol por defecto en `authorizeManualReading()` | Rol no allowlisted con cobertura podría pasar la guarda de dominio | Corregido en la rama |
| 14 | `PR26-14` | **Documental** | `git diff --check` no está limpio | Trailing whitespace en `specs/`; probablemente saltos Markdown | Corregido en la rama |

---

## 2. Hallazgos bloqueantes

## PR26-01 · La lectura DEX pierde el VA104 y los vínculos M34/M35/M16

**Prioridad:** Bloqueante · **Requisitos:** RF-03.1, RF-03.1.1, QA-3, Art. III.3.

**Evidencia**

- `UsageWearReadingIntegrator::recordDex()` solo envía `dex_audit_id` y `machine_id` (`src/Application/Service/UsageWearReadingIntegrator.php:39-48`).
- `PdoUsageWearGateway::findDexAuditState()` selecciona `id`, `machine_id`, `status`, `captured_at` y `va1_total_vend_units`, pero no `va1_reset_vend_units`, `restock_visit_id`, `cash_collection_id` ni `incident_id` (`src/Infrastructure/Repository/PdoUsageWearGateway.php:151-168`).
- `MachineDexAuditService` sí resuelve y persiste esos vínculos en el volcado (`src/Application/Service/MachineDexAuditService.php:388-390`), pero llama a `recordDex($auditId, $machineId)` sin propagarlos (`:417`).
- `MachineUsageReadingService::recordDexReading()` obtiene el VA104 de `$input['va1_reset_vend_units']`, no del volcado persistido (`src/Application/Service/MachineUsageReadingService.php:291-294`).

**Impacto**

Un `.dex` con retroceso y VA104 se registra en M40 como `UNAVAILABLE`/delta 0 en vez de `RESET_FALLBACK` con el VA104, incumpliendo RF-03.1/QA-3. La lectura `DEX_AUDIT` queda sin los vínculos que sí tiene el volcado, incumpliendo RF-03.1.1. El error es silencioso: la consola muestra una lectura válida pero con ciclos y trazabilidad incompletos.

`UsageWearIntegrationsTest` 1.1 afirma explícitamente el payload incompleto (`['dex_audit_id' => 501, 'machine_id' => 77]`), por lo que el verde actual no detecta el fallo.

**Corrección recomendada**

- Ampliar `findDexAuditState()` con `va1_reset_vend_units` y los tres vínculos.
- Pasar esos valores desde `MachineDexAuditService` o desde el gateway al integrador.
- En `recordDexReading()`, usar el VA104 persistido y no permitir que `$input` sustituya el contador ni el VA104.
- Añadir una prueba de importación DEX real con retroceso + VA104 + visita enlazada.

**Prueba de regresión**

`UsageWearIntegrationsTest` debe dejar de fijar el payload mínimo y cubrir el flujo completo DEX → M40. `PdoUsageWearRepositoryTest` 4.7 debe comprobar también el VA104 y los vínculos del estado DEX.

**Corrección aplicada (2026-12-03)**

- `PdoUsageWearGateway::findDexAuditState()` devuelve `va1_reset_vend_units`, `restock_visit_id`, `cash_collection_id` e `incident_id`.
- `MachineUsageReadingService::recordDexReading()` toma el contador, el VA104 y los tres vínculos del estado persistido del `.dex`; el payload de entrada ya no puede sustituirlos.
- Regresión añadida en `UsageWearReadingAndRuleServiceTest` 4 con VA104 persistido (7) frente a un payload distinto (99) y con los tres vínculos; `PdoUsageWearRepositoryTest` 4.7 comprueba los campos seleccionados.
- Regresión de integración real añadida en `DexAuditApiTest` 2.14–2.17: importa por HTTP un `.dex` base y otro con retroceso y VA104=7, enlaza visita M34 y recaudación M35, y verifica la lectura `DEX_AUDIT` con `RESET_FALLBACK`, delta 7 y vínculos, sin dobles de gateway ni de servicio.

---

## PR26-02 · Reclamo y listado de `USAGE_WEAR` sin perímetro

**Prioridad:** Bloqueante · **Requisitos:** RF-05.2, Art. V.4.

**Evidencia**

- `TechnicianPreventiveController::claimOrder()` entra en la rama `USAGE_WEAR` y llama al servicio sin comprobar el perímetro (`src/Presentation/Controller/TechnicianPreventiveController.php:255-261`).
- `UsageWearOrderService::claimOrder()` solo valida estado y cuarentena (`src/Application/Service/UsageWearOrderService.php:101-110`).
- `TechnicianPreventiveController::getRoute()` acepta un `location_id` arbitrario de la query (`:206-226`) y `PdoPreventiveOrderRepository::findForTechnicianRoute()` incluye cualquier orden `PENDING_ASSIGNMENT` de esa sede, sin comprobar que el técnico tenga cobertura en la zona (`src/Infrastructure/Repository/PdoPreventiveOrderRepository.php:422-425`).
- El detalle `getUsageWearOrder()` sí comprueba `is_covered_technician`; el listado y el claim no.

**Impacto**

Cualquier técnico puede listar órdenes pendientes de otra sede/zona con sus `wear_items`, nombres de componentes y stock de su furgoneta, y reclamarlas. La asignación queda registrada a su nombre y la orden sale del circuito de la zona correcta. Incumple RF-05.2 y Art. V.4. `UsageWearApiTest` prueba lectura manual fuera de perímetro, pero no claim/listado fuera de zona.

**Corrección recomendada**

- Aplicar `findActorPerimeter($technicianId, $machineId)` y exigir `is_covered_technician` en `UsageWearOrderService::claimOrder()`; no solo en el controlador.
- Filtrar las pendientes de `getRoute()` por zonas operativas del técnico o validar que la sede solicitada está cubierta.
- Añadir pruebas de listado y claim fuera de zona con `403 MACHINE_OUTSIDE_TECHNICIAN_SCOPE`.

**Corrección aplicada (2026-12-03)**

- `UsageWearOrderService::claimOrder()` resuelve el perímetro con `findActorPerimeter($technicianId, $machineId)` y exige `is_covered_technician` antes de bloquear la máquina y reclamar; el rechazo es `403 MACHINE_OUTSIDE_TECHNICIAN_SCOPE`.
- `TechnicianPreventiveController::getRoute()` descarta las órdenes `USAGE_WEAR` en `PENDING_ASSIGNMENT` cuya máquina no cubre el técnico, incluso si la query trae un `location_id` ajeno, antes de proyectar `wear_items`.
- Regresión añadida en `UsageWearOrderAndConsoleServiceTest` (claim sin cobertura) y en `UsageWearApiTest` 5.3a–5.3c (listado y claim fuera de zona con una orden real pendiente).

---

## PR26-03 · El respaldo M34 agrupa por producto, no por carril

**Prioridad:** Bloqueante · **Requisitos:** RF-03.3, QA-3.

**Evidencia**

- `UsageWearReadingIntegrator::recordRestockEstimate()` construye `currentQtyBefore` por `product_id` y compara contra las líneas previas también por producto (`src/Application/Service/UsageWearReadingIntegrator.php:75-93`).
- `PdoUsageWearGateway::findPreviousCompletedRestockVisitItems()` devuelve `product_id`, `qty_after` y `unit_type`; no devuelve `slot_code` (`src/Infrastructure/Repository/PdoUsageWearGateway.php:330-344`).
- El calculador puro `UsageCycleDeltaCalculator::calculateEstimatedUnits()` sí empareja por `slot_code` con fallback a `product_id` (`src/Core/Service/UsageCycleDeltaCalculator.php:237+`), pero no se usa en producción.
- `PdoUsageWearRepositoryTest` 4.9b fija la ausencia de `slot_code` en el contrato.

**Impacto**

Con el mismo producto en dos carriles, el mapa por producto colapsa una línea o compara cantidades del carril equivocado. El delta se pierde o se duplica, y el estado de desgaste puede generar una orden falsa o no generar una necesaria. Es un caso normal en vending.

**Corrección recomendada**

- Devolver `slot_code` en la consulta de la visita previa y emparejar por carril con fallback a producto.
- Preferiblemente reutilizar `UsageCycleDeltaCalculator::calculateEstimatedUnits()` en el integrador para no duplicar la lógica.
- Añadir una prueba con el mismo producto en dos carriles y otra con líneas sin `slot_code`.

**Prueba de regresión**

Actualizar `PdoUsageWearRepositoryTest` 4.9b para esperar `slot_code` y añadir un caso de dos carriles del mismo producto en `UsageWearIntegrationsTest`.

**Corrección aplicada (2026-12-03)**

- `PdoUsageWearGateway::findPreviousCompletedRestockVisitItems()` devuelve `slot_code` junto a `product_id`, `qty_after` y `unit_type`.
- `UsageWearReadingIntegrator::recordRestockEstimate()` delega el delta en `UsageCycleDeltaCalculator::calculateEstimatedUnits()`: empareja por carril y cae a `product_id` cuando falta. Las líneas de M34 no repiten `unit_type`, así que el integrador lo toma del producto en la visita previa para seguir descartando `GRAMS`/`SLEEVE`.
- Regresión añadida en `PdoUsageWearRepositoryTest` 4.9b (contrato con `slot_code`) y en `UsageWearIntegrationsTest` 1.7/1.8 (dos carriles del mismo producto y fallback sin carril).

---

## PR26-04 · El respaldo M34 puede contar dos veces el mismo periodo

**Prioridad:** Bloqueante · **Requisitos:** RF-03.3, QA-3, Art. I.3.

**Evidencia**

- `recordRestockEstimate()` solo omite la estimación si la visita trae `dex_audit_id` (`src/Application/Service/UsageWearReadingIntegrator.php:62`) o si existe una lectura manual **enlazada** a la visita (`:66`).
- `RestockerRouteView` no envía `restock_visit_id` al registrar la lectura manual (`public/assets/js/components/RestockerRouteView.js:3726-3733`).
- En el flujo típico, el Reponedor registra la lectura manual antes de cerrar la visita: la lectura exacta actualiza `exact_cycles_since_reset`; al completar la visita, `recordRestockEstimate()` no la ve y crea además una `RESTOCK_ESTIMATED`, que suma `provisional_estimated_cycles`. Los ciclos efectivos cuentan el mismo periodo dos veces.
- `hasManualUsageReadingForRestockVisit()` no filtra `status = 'ACTIVE'` ni `out_of_order = FALSE` (`src/Infrastructure/Repository/PdoUsageWearGateway.php:356-361`): una lectura anulada o atrasada vinculada suprime la estimación y deja el periodo sin ciclos.
- Una lectura DEX exacta previa a la visita, si no va enlazada mediante `dex_audit_id`, tampoco se detecta.

**Impacto**

Doble conteo o pérdida de ciclos en M34, exactamente lo que RF-03.3/QA-3 prohíbe. El error depende del orden en que el operador registra la lectura y completa la visita, por lo que puede aparecer de forma intermitente.

**Corrección recomendada**

- Al completar la visita, comprobar si existe una lectura exacta `ACTIVE` en el intervalo de la visita, no solo si está enlazada.
- Enviar el `restock_visit_id` desde la UI cuando la lectura se hace en el contexto de la visita.
- Filtrar `ACTIVE` y `out_of_order = FALSE` en `hasManualUsageReadingForRestockVisit()`.
- Añadir pruebas de lectura manual antes y después del cierre, lectura anulada, lectura atrasada y DEX exacto previo sin vínculo.

**Corrección aplicada (2026-12-03)**

- `UsageWearGatewayInterface` incorpora `hasExactUsageReadingForRestockVisit()`; `PdoUsageWearGateway` busca lecturas `ACTIVE`, `out_of_order = FALSE`, de fuente exacta, con `captured_at` dentro de `started_at..completed_at`.
- `MachineUsageReadingService::recordEstimatedReading()` omite la estimación si esa lectura exacta ya existe; `hasManualUsageReadingForRestockVisit()` filtra estado y orden.
- Regresión añadida en `UsageWearReadingAndRuleServiceTest` 5 y `PdoUsageWearRepositoryTest` 4.9d/4.9e.

---

## PR26-05 · Vínculos de lecturas manuales sin validación de máquina ni propietario

**Prioridad:** Bloqueante · **Requisitos:** RF-03.2, Art. V.4, QA-1.

**Evidencia**

- `MachineUsageReadingService::recordManualReading()` acepta `restock_visit_id`, `cash_collection_id` e `incident_id` directamente del payload (`src/Application/Service/MachineUsageReadingService.php:207-209`).
- No comprueba que la visita, recaudación o incidencia pertenezcan a la misma máquina, ni que el Reponedor sea su propietario.
- `recordDexReading()` no acepta vínculos del cliente: los toma del estado persistido del `.dex`, ya validados por M39.

**Impacto**

Un Reponedor o Técnico puede enlazar una lectura de su máquina a una visita de otra máquina u otro Reponedor. Ese vínculo alimenta la deduplicación M34 y la trazabilidad; puede suprimir la estimación de una visita ajena y contaminar el histórico. También puede enlazar una incidencia o recaudación que no corresponde a la máquina.

**Corrección recomendada**

- Resolver y bloquear cada destino dentro de la transacción, validando `machine_id` y propietario, igual que hace `MachineDexAuditService::resolveLinkTargets()`.
- O ignorar los vínculos enviados por el cliente y derivarlos en servidor desde el contexto de la visita/recaudación.
- Añadir pruebas de visita/recaudación de otra máquina y de otro Reponedor.

**Corrección aplicada (2026-12-03)**

- `UsageWearGatewayInterface` incorpora `lockReadingLinkTargets()`; `PdoUsageWearGateway` bloquea con `FOR UPDATE` la visita M34, la recaudación M35 y la incidencia M16 solo si pertenecen a la máquina, y excluye la incidencia borrada. El bloqueo ocurre dentro de la transacción de la lectura, después del cerrojo de `machines`.
- `MachineUsageReadingService::resolveManualReadingLinks()` valida y bloquea los tres destinos antes de persistir. Un destino inexistente, borrado o de otra máquina responde `422 INVALID_USAGE_READING`; en la puerta del Reponedor, una visita o recaudación de otro actor responde `403 WEAR_ACCESS_FORBIDDEN`. Técnico y Coordinación conservan el acceso forense, igual que en `MachineDexAuditService::resolveLinkTargets()`.
- Los vínculos persistidos son exactamente los resueltos y bloqueados, no los valores crudos del payload. `recordDexReading()` sigue tomando los vínculos del estado persistido del `.dex`, ya validados por M39, y no acepta vínculos del cliente.
- Regresiones unitarias en `UsageWearReadingAndRuleServiceTest` 3 (persistencia de los tres vínculos, visita/recaudación de otra máquina, visita/recaudación de otro Reponedor e incidencia de otra máquina) y de gateway en `PdoUsageWearRepositoryTest` 4.9f/4.9g (destinos propios visibles y destinos de otra máquina ocultos).

---

## PR26-06 · Los reseteos conservan el ancla exacta anterior y sobrecuentan el siguiente ciclo

**Prioridad:** Bloqueante · **Requisitos:** RF-05.3, QA-4, Art. VI.

**Evidencia**

- `resetManual()` reinicia `exact_cycles_since_reset` y `provisional_estimated_cycles` a 0, pero conserva `last_exact_reading_id` y `last_exact_reading_at` (`src/Application/Service/UsageWearOrderService.php:426-435`).
- El cierre con `SERVICED_OR_REPLACED` hace lo mismo (`:701-710`).
- `UsageCycleDeltaCalculator::calculateExactDelta()` no recibe `last_reset_at` y calcula el delta desde la última lectura exacta, aunque sea anterior al reseteo (`src/Core/Service/UsageCycleDeltaCalculator.php:76+`).

**Impacto**

Si el reseteo no coincide con el último corte exacto, la siguiente lectura suma a un estado ya puesto a cero los ciclos consumidos **antes** del mantenimiento. Es un sobreconteo de desgaste tras cualquier reseteo manual o sustitución, y puede disparar órdenes falsas. No hay test que haga una lectura exacta después del reseteo y compruebe el delta.

**Corrección recomendada**

- Al resetear, limpiar el ancla exacta o crear un ancla sintética en `last_reset_at`.
- Hacer que el cálculo del delta respete el límite del reseteo.
- Probar reseteo manual y cierre `SERVICED_OR_REPLACED` seguidos de una lectura, incluyendo una lectura anterior al reseteo.

**Corrección aplicada (2026-12-03)**

- `resetManual()` y el dictamen `SERVICED_OR_REPLACED` de `completeOrder()` ponen `exact_cycles_since_reset` y `provisional_estimated_cycles` a cero y retiran el ancla exacta (`has_exact_cycle_source = FALSE`, `last_exact_reading_id = NULL`, `last_exact_reading_at = NULL`), conservando `last_reading_id`/`last_reading_at` para la consola.
- `MachineUsageReadingService::applyExactReading()` distingue el primer corte exacto tras un reseteo: si el estado no tiene ancla y su último reseteo no es la línea base inicial, consolida con delta 0 y reancla la lectura; los cortes siguientes vuelven a sumar su delta. La línea base inicial conserva el delta de la lectura, como exige la concurrencia de `T-UWM-11`. La lectura mantiene su `delta_cycles` real de contador para auditoría, pero el estado no incorpora los ciclos anteriores al mantenimiento.
- Una captura con `captured_at` anterior a `last_reset_at` no se convierte en el ancla nueva: se omite hasta que llegue un corte posterior al reseteo.
- Regresiones añadidas: `UsageWearReadingAndRuleServiceTest` (lectura previa, primer corte sin suma, siguiente corte con delta 20), `UsageWearOrderAndConsoleServiceTest` (ancla retirada en reseteo manual y cierre) y `UsageWearApiTest` 5.11a–5.11c (reseteo HTTP real seguido de dos lecturas). `UsageWearConcurrencyTest` 3.2 protege que la línea base inicial sí aplica su delta una sola vez.

---

## 3. Hallazgos altos

## PR26-07 · `updateRule()` permite cambiar la identidad funcional de una regla viva

**Prioridad:** Alta · **Requisitos:** RF-02.1, RF-05, Art. III.

**Evidencia**

- `WearComponentRuleService::updateRule()` acepta `machine_model` y `component_code` (`src/Application/Service/WearComponentRuleService.php:190-203`).
- `buildRule()` reutiliza el mismo `rule_id` (`:401-417`).
- `initializeBaselines()` solo crea estados para el modelo nuevo (`:423-440`); no migra ni reinicia los estados/ítems existentes.

**Impacto**

Los estados de desgaste y los ítems de órdenes abiertas siguen colgando del mismo `rule_id`, pero pasan a identificarse como otro componente o modelo. Se pueden cerrar órdenes antiguas reseteando el estado de la regla nueva, y los contadores del componente anterior quedan reasignados. La spec define la identidad como `(machine_model normalizado, component_code)`.

**Corrección recomendada**

- Prohibir cambiar la identidad mientras existan estados u órdenes vivas, o crear una regla nueva y migrar explícitamente.
- Añadir prueba de cambio de modelo/componente con estados y orden abierta.

**Corrección aplicada (2026-12-03)**

- `WearComponentRuleService::updateRule()` compara la identidad normalizada `(machine_model_key, component_code)` con la regla persistida antes de actualizar. Un cambio de modelo o de componente responde `409 WEAR_RULE_IDENTITY_IMMUTABLE` con el campo y los valores implicados; no se escribe la regla, no se inicializan estados del modelo ajeno y no se audita una edición inexistente.
- La identidad solo puede cambiar mediante baja lógica y alta de una regla nueva. Los estados y los snapshots de órdenes existentes permanecen ligados a su `rule_id` original; no se reasignan ni se migran de forma implícita.
- Regresiones añadidas: `UsageWearReadingAndRuleServiceTest` (cambio de modelo y de componente con estados vivos, regla intacta y ningún estado nuevo en el modelo ajeno) y `UsageWearApiTest` 2.7a–2.7b (ambos rechazos por HTTP).

---

## PR26-08 · La migración 037 puede violar el índice único y perder ciclos

**Prioridad:** Alta · **Requisitos:** QA-4, Art. III.1.

**Evidencia**

- La partición de colisiones usa `lower(btrim(...))`, sin colapsar espacios internos (`database/supabase_migrations/037_normalize_wear_rule_model_keys.sql:38-58`), mientras el `UPDATE` posterior sí aplica `regexp_replace(..., '\s+', ' ', 'g')` (`:60-63`). Dos reglas activas que solo difieran en espacios múltiples no se deduplican y el `UPDATE` viola `uq_wear_rules_active_model_component`.
- Cuando detecta duplicados, desactiva una regla (`:38-58`) pero no fusiona ni transfiere sus `machine_component_wear_states`; el paso 3 solo inserta baselines que faltan (`:64-76`). Los ciclos acumulados de la regla desactivada quedan fuera de la evaluación.

**Impacto**

La migración puede fallar en producción o perder contadores vivos de desgaste. Es un riesgo de despliegue, no solo de código nuevo.

**Corrección recomendada**

- Normalizar antes de rankear, fusionar/transferir estados de los duplicados o abortar con un diagnóstico claro.
- Añadir una prueba de migración con claves legacy y estados existentes.
- Revisar también la normalización de `component_code` en la partición.

**Corrección aplicada (2026-12-03)**

- La partición de colisiones de la migración 037 usa ahora la misma normalización que el `UPDATE` final: minúsculas, `btrim`, colapso de espacios internos y `component_code` en mayúsculas. Así detecta duplicados como `'FAS  FAST 900'` frente a `'fas fast 900'` antes de que el plegado choque con `uq_wear_rules_active_model_component`.
- Antes de dar de baja una regla duplicada, el estado con el reseteo más reciente por máquina —y, a igualdad, el más avanzado— se copia al estado de la regla superviviente: se inserta si no existe o se actualiza si el duplicado tiene un reseteo más reciente o más ciclos en la misma época. Las filas históricas de la regla dada de baja se conservan, sin borrado físico (Art. III.1).
- Los ítems `PENDING` de órdenes abiertas que apuntaban a la regla duplicada se reasignan a la regla y al estado supervivientes, evitando que un cierre reseteo un estado obsoleto.
- El baseline posterior reutiliza los estados ya copiados (`ON CONFLICT DO NOTHING`), y la migración es idempotente.
- Regresión añadida: `UsageWearSeedRegressionTest` sección 5, con colisión por espacios internos, duplicado con reseteo anterior que no revive ciclos, duplicado sin estado en el superviviente, duplicado con reseteo más reciente que actualiza el estado, ítems `PENDING`, conservación de filas históricas y ejecución idempotente.

---

## PR26-09 · La última lectura del Reponedor puede ser una estimación sin contador

**Prioridad:** Alta · **Requisitos:** RF-07, contrato de `GET /api/restocker/machines/{machineId}/usage-readings`.

**Evidencia**

- `RestockerRouteController::latestUsageReading()` usa `findLatestActiveByMachine()` (`src/Presentation/Controller/RestockerRouteController.php:1488`), que incluye `RESTOCK_ESTIMATED` (`src/Infrastructure/Repository/PdoMachineUsageReadingRepository.php:305-311`).
- Una lectura estimada tiene `counter_value = null`; la UI muestra el contador en blanco (`public/assets/js/components/RestockerRouteView.js:6460`).
- Existe `findLatestActiveExactByMachine()` y no se usa en este endpoint.

**Impacto**

El Reponedor ve «Último contador: unidades» sin número aunque el contrato pide el último contador exacto. `UsageWearApiTest` no cubría una estimación posterior.

**Corrección recomendada**

- Usar `findLatestActiveExactByMachine()` en este endpoint, o etiquetar explícitamente la estimación y no presentarla como contador.
- Añadir prueba con una estimación posterior a la última lectura exacta.

**Corrección aplicada (2026-12-04)**

- `RestockerRouteController::latestUsageReading()` consulta `findLatestActiveExactByMachine()`, por lo que la respuesta del Reponedor ignora las lecturas `RESTOCK_ESTIMATED` y muestra el último contador observado real. Si no hay ninguna lectura exacta, `has_reading` queda en `false` y no se inventa un contador.
- Regresión añadida en `UsageWearApiTest` 6.6a: tras una lectura exacta del Reponedor se inserta una estimación M34 posterior con `counter_value = NULL`; el endpoint sigue devolviendo el contador exacto y `is_estimated = false`.

---

## PR26-10 · Traslado de máquina: la orden se cancela, pero sus ítems quedan `PENDING`

**Prioridad:** Media · **Estado:** Corregido en la rama.

**Evidencia**

- `PreventiveOrderSchedulerService::handleMachineTransfer()` llamaba directamente a `cancelUsageWearOrder()` (`src/Application/Service/PreventiveOrderSchedulerService.php:249-255`), que solo actualiza la orden (`src/Infrastructure/Repository/PdoUsageWearGateway.php:661-683`).
- No usa `UsageWearOrderService::cancelOrder()`, que pasa los ítems `PENDING` a `DEFERRED` y audita la transición.

**Impacto**

Q4 exige cancelar la orden sin marcar `DEFERRED_MANUAL_ONLY` en el estado, así que no está claro que los ítems deban diferirse; si el contrato solo habla de la orden, dejarlos `PENDING` puede ser intencional. Pero una orden `CANCELLED` con ítems pendientes es un registro huérfano y el test de integración solo comprueba la cancelación de la orden, no el estado de sus ítems.

**Corrección recomendada**

Decidir explícitamente el contrato de los ítems en Q4. Si deben diferirse, usar una variante de `cancelOrder()` que no marque `DEFERRED_MANUAL_ONLY`; si deben quedar `PENDING`, documentarlo y añadir una prueba que lo fije.

**Corrección aplicada (2026-12-04)**

- Contrato decidido y documentado en Q4 y RF-04.2: al trasladar una máquina, la orden `USAGE_WEAR` abierta se cancela lógicamente y sus ítems `PENDING` pasan a `DEFERRED` con el motivo del traslado. Los estados de desgaste viajan intactos y no se marca `DEFERRED_MANUAL_ONLY`, de modo que la re-evaluación en destino puede emitir una orden nueva si el componente sigue en alerta.
- `UsageWearGatewayInterface::cancelUsageWearOrderForTransfer()` implementa la cancelación y el cierre de ítems en una sola sentencia; `PreventiveOrderSchedulerService::handleMachineTransfer()` la usa en lugar de la cancelación simple.
- Regresión añadida en `UsageWearIntegrationsTest` 2.3a y en `PdoUsageWearRepositoryTest` 4.18a–4.18c: se verifica la orden `CANCELLED`, el ítem `DEFERRED` con motivo y el estado intacto (sin `DEFERRED_MANUAL_ONLY`).

---

## 4. Hallazgos menores

## PR26-11 · KPIs de la consola incompletos

**Prioridad:** Menor · **Requisitos:** RF-07.1, QA-4 · **Estado:** Corregido en la rama.

**Evidencia**

- `UsageWearConsoleService::overview()` cuenta como aviso `WARNING_90` y `CALENDAR_DUE`, pero no `DEFERRED_WAIT_100`; ese estado queda fuera de avisos y de críticos (`src/Application/Service/UsageWearConsoleService.php:100-105`), aunque `WearStageEvaluator` lo genera.
- `monitored_machines` se calcula sobre `findMachineIdsWithWearStates()`, que incluye máquinas con estados de reglas ya inactivas (`src/Infrastructure/Repository/PdoUsageWearGateway.php:470-482`); luego `buildMachines()` las deja con `components = []`, pero siguen contando en el KPI. QA-4 pide excluir estados obsoletos.

**Corrección recomendada**

Incluir `DEFERRED_WAIT_100` en avisos y filtrar máquinas sin componentes activos, o corregir la consulta de ids.

**Corrección aplicada (2026-12-04)**

- `UsageWearConsoleService::overview()` incluye `DEFERRED_WAIT_100` en `warning_components`, junto a `WARNING_90` y `CALENDAR_DUE`; el estado sigue fuera de `critical_components`.
- `buildMachines()` descarta las máquinas cuyo único estado pertenece a una regla inactiva o a otro modelo: la fila histórica se conserva, pero la máquina no entra en `items`, `monitored_machines` ni en el resto de KPIs de la consola.
- Regresión añadida en `UsageWearOrderAndConsoleServiceTest`: una máquina con un estado de regla inactiva queda fuera del KPI y de la lista, y una máquina con `DEFERRED_WAIT_100` cuenta exactamente un aviso. La suite pasa a 76/76 aserciones.

---

## PR26-12 · Contador vacío convertido en 0 en Técnico/offline

**Prioridad:** Menor · **Requisitos:** RF-03.2, QA-2 · **Estado:** Corregido en la rama.

**Evidencia**

- `TechnicianPreventiveRouteTab.validateUsageWearReading()` hace `Number(raw)` sin comprobar vacío (`public/assets/js/components/TechnicianPreventiveRouteTab.js:659-663`); `Number('')` y `Number(null)` son 0.
- `UsageWearOfflineQueue.counterValue()` acepta igualmente `null`/`''` como 0 (`public/assets/js/utils/UsageWearOfflineQueue.js:117-126`).
- El Reponedor sí rechaza vacío (`public/assets/js/components/RestockerRouteView.js:3712-3716`).

**Impacto**

Normalmente el servidor devuelve `422 COUNTER_REGRESSION_REQUIRES_RESET` si había contador previo, pero en el baseline inicial o con contador previo 0 puede registrar un 0 no introducido. Es una inconsistencia de validación, no un fallo crítico.

**Corrección recomendada**

Replicar la comprobación de vacío del Reponedor en ambos puntos y probar `''`, `null` y `undefined`.

**Corrección aplicada (2026-12-04)**

- `TechnicianPreventiveRouteTab.validateUsageWearReading()` rechaza `''`, `null` y `undefined` antes de convertir el valor con `Number()`, con el mismo mensaje de contador obligatorio que el Reponedor. El formulario no envía ni encola la lectura.
- `UsageWearOfflineQueue.counterValue()` aplica la misma guarda antes de validar el rango, de modo que una lectura vacía tampoco puede entrar directamente en IndexedDB como 0.
- Regresión añadida en `technician_usage_wear_ui.test.mjs` (25/25) y `usage_wear_offline_queue.test.mjs` (28/28): los tres valores vacíos se rechazan sin llamar al servidor ni crear trabajo en la cola.

---

## PR26-13 · Guarda de rol por defecto en `authorizeManualReading()`

**Prioridad:** Menor · **Requisitos:** RF-03.2, Art. V.4 · **Estado:** Corregido en la rama.

**Evidencia**

- `UsageWearValidator::authorizeManualReading()` devuelve `MANUAL_RESTOCKER` para cualquier rol distinto de `COORDINATOR`/`TECHNICIAN` que llegue con `coversTerritory = true` (`src/Core/Service/UsageWearValidator.php:443-455`).
- Hoy las rutas y `findActorPerimeter()` impiden que `LOCATION_RESPONSIBLE` tenga cobertura, por lo que no es explotable por HTTP, pero la guarda de dominio no rechaza el rol de forma explícita.

**Corrección recomendada**

Allowlist explícita de `RESTOCKER`/`TECHNICIAN`/`COORDINATOR` y `403` para el resto, con test unitario.

**Corrección aplicada (2026-12-04)**

- `UsageWearValidator` declara `MANUAL_READING_ROLES` con exactamente `COORDINATOR`, `TECHNICIAN` y `RESTOCKER`; `authorizeManualReading()` valida el rol normalizado contra esa lista antes de convertirlo con `UserRole::from()` y antes de evaluar el perímetro o el estado sanitario.
- La lista es la única puerta de entrada: no queda rama `tryFrom` ni fallback implícito a `MANUAL_RESTOCKER` si en el futuro se añade otro rol al enum.
- Regresión añadida en `UsageWearValidatorTest` (71/71): `LOCATION_RESPONSIBLE` y `ADMIN` con cobertura se rechazan en la allowlist con 403 por rol, sin alcanzar la rama del Reponedor.

---

## 5. Hallazgo documental

## PR26-14 · `git diff --check` no está limpio

**Prioridad:** Documental · **No funcional** · **Estado:** Corregido en la rama.

**Evidencia**

`git diff --check origin/main...HEAD` devuelve exit 2 y reporta trailing whitespace en varios documentos de `specs/` (`plan.md`, `spec.md`, `tasks.md` y el espejo funcional). Varias líneas terminan en dos espacios, probablemente saltos Markdown intencionados.

**Impacto**

Si el gate de integración ejecuta `git diff --check`, la PR no pasa el chequeo. No afecta al comportamiento en runtime.

**Corrección recomendada**

Limpiar el trailing whitespace o documentar que los dos espacios son saltos Markdown y excluir esos archivos del chequeo, de forma consciente.

**Corrección aplicada (2026-12-04)**

- Se sustituyeron los dos espacios finales que actuaban como salto duro Markdown por `<br>`, manteniendo el salto visual sin dejar whitespace final. El cambio afecta a `plan.md`, `spec.md`, `tasks.md` y el espejo funcional.
- `git diff --check origin/main` sobre el árbol de trabajo devuelve `exit=0`; tras el commit, `git diff --check origin/main...HEAD` también queda limpio.

---

## 6. Cobertura de pruebas que no detecta estos fallos

- `UsageWearIntegrationsTest` 1.1 fija el payload DEX sin VA104 ni vínculos; 1.3 usa un booleano falso de lectura manual, no una lectura real.
- `PdoUsageWearRepositoryTest` 4.9b ya espera `slot_code`; 4.9c solo prueba «sin lectura manual», no `VOIDED`/`out_of_order`. La regresión de dos carriles vive en `UsageWearIntegrationsTest` 1.7 y la de fallback en 1.8.
- `UsageWearApiTest` 6.6a cubre la última lectura exacta frente a una estimación posterior; el hueco de claim/listado fuera de perímetro queda cubierto desde `PR26-02` con las aserciones 5.3a–5.3c.
- `UsageWearOrderAndConsoleServiceTest` prueba el reseteo, pero no una lectura exacta posterior.
- `UsageWearReadingAndRuleServiceTest` edita `cycle_limit` y umbral y ya cubre el rechazo de cambios de identidad con estados vivos; no prueba una migración explícita porque el flujo actual no la permite.
- `UsageWearSeedRegressionTest` 4–5 cubre la migración 037 con claves legacy, colisiones por espacios internos, estados vivos y órdenes `PENDING`; no simula una base donde la versión anterior de 037 ya se hubiera aplicado.
- No hay prueba de integración real `MachineDexAuditService` → `UsageWearReadingIntegrator` → `MachineUsageReadingService` con VA104 y vínculos.

---

## 7. Sospechas no concluyentes

Las siguientes no se han elevado a hallazgo definitivo, pero conviene revisarlas:

- `PdoPreventiveOrderRepository::findForTechnicianRoute()` no filtra `po.deleted_at IS NULL` en la rama de órdenes asignadas (`:416-418`); solo tendría impacto si una orden asignada conserva un estado activo tras un borrado lógico.
- `MachineUsageReadingService::voidReading()` descuenta el delta de una lectura manual intermedia aunque existan lecturas exactas posteriores. La spec ordena descontar el delta, pero el caso intermedio no está cubierto.

---

## 8. Verificación y estado

- Estado local: `PR26-01` a `PR26-14` corregidos en commits locales sobre la rama; sin push ni fusión.
- `HEAD` original de la revisión: `74d9d9bc442ee1b0cd29f9d8b7afded58a322f1c`.
- PR #26: `OPEN`, `MERGEABLE`, base `main`, sin fusionar.
- Última ejecución completa registrada tras las correcciones de `PR26-01` a `PR26-13`: **472/472 suites, 18.913 aserciones, 0 fallos**; canal `new_engine`: **92 evaluadas, 91 verdes, 3.190 aserciones y 1 fallo externo** (`PoolerLatencyMeasurementTest`: medianas de 268,7–342,6 ms frente al presupuesto de 250 ms por la latencia del Supavisor remoto, ajeno a este cambio).
- `git diff --check origin/main...HEAD`: **limpio** (`exit=0`).

## 9. Cierre

No quedan hallazgos pendientes de corrección. Antes de fusionar, repetir la batería global y el canal `new_engine` sobre el HEAD final. **La PR no se ha fusionado ni publicado.**
