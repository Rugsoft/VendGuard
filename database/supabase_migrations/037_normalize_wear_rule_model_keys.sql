-- =============================================================================
-- VendGuard · Migración 037 · Normalización de claves de modelo del M40
-- =============================================================================
-- QUÉ HACE
--   Pliega `machine_wear_component_rules.machine_model_key` a la misma forma que
--   aplica el runtime (`MachineWearComponentRule::normalizeModelKey`): minúsculas,
--   extremos recortados y espacios internos colapsados a uno.
--
-- POR QUÉ
--   Las 12 reglas semilla del Módulo 40 se sembraron con la clave en mayúsculas
--   (`'FAS FAST 900'`), mientras que el alta de Coordinación y el evaluador
--   comparan en minúsculas (`'fas fast 900'`). La regla existía, pero era
--   invisible: `findActiveByModelKey()` no la devolvía y la consola mostraba
--   «1 máquina monitorizada, 0 componentes». Corregir las semillas no repara por
--   sí solo una base ya desplegada; esta migración sí.
--
-- COLISIONES
--   La identidad se calcula con la MISMA normalización que el `UPDATE` final
--   —incluidos los espacios internos— antes de rankear. Si una base tiene a la
--   vez la regla sembrada en mayúsculas y otra creada por la aplicación en
--   minúsculas para el mismo `(modelo, componente)`, el plegado violaría
--   `uq_wear_rules_active_model_component`. La regla canónica en minúsculas —la
--   que ve el runtime y a la que cuelgan las lecturas reales— se conserva, y la
--   duplicada se da de baja lógica con `deleted_at`. Art. III.1: no se borra
--   ninguna fila.
--
-- ESTADOS Y CICLOS
--   El plegado conserva el `id` de la regla, así que los estados de desgaste
--   existentes siguen colgando de ella. Antes de dar de baja una duplicada, su
--   estado con el reseteo más reciente por máquina —y, a igualdad, el más
--   avanzado— se copia al estado de la regla superviviente (se inserta si aún no
--   existe, o se actualiza si el duplicado tiene un reseteo posterior o más
--   ciclos en la misma época). Las
--   filas históricas de la regla dada de baja se conservan y quedan excluidas de
--   la evaluación por la baja lógica, sin perder los ciclos vivos. Los ítems de
--   órdenes `PENDING` que apuntaban a la regla duplicada se reasignan a la regla
--   y al estado supervivientes para que su cierre siga siendo coherente.
--
-- IDEMPOTENTE
--   Sobre una base ya normalizada la tabla temporal de duplicados queda vacía,
--   no se copian estados, no se reasignan ítems y no se crean baselines nuevos.
-- =============================================================================

-- 1) Resolver colisiones con la normalización definitiva, antes de plegar.
DROP TABLE IF EXISTS tmp_wear_rule_037_map;

CREATE TEMP TABLE tmp_wear_rule_037_map AS
WITH normalized AS (
    SELECT r.id,
           r.machine_model_key AS raw_model_key,
           r.component_code AS raw_component_code,
           lower(btrim(regexp_replace(r.machine_model_key, '\s+', ' ', 'g'))) AS model_key,
           upper(btrim(r.component_code)) AS component_code
      FROM machine_wear_component_rules r
     WHERE r.is_active = TRUE
       AND r.deleted_at IS NULL
), ranked AS (
    SELECT id,
           first_value(id) OVER (
               PARTITION BY model_key, component_code
               ORDER BY
                   CASE WHEN raw_model_key = model_key THEN 0 ELSE 1 END,
                   CASE WHEN raw_component_code = component_code THEN 0 ELSE 1 END,
                   id ASC
           ) AS survivor_id,
           row_number() OVER (
               PARTITION BY model_key, component_code
               ORDER BY
                   CASE WHEN raw_model_key = model_key THEN 0 ELSE 1 END,
                   CASE WHEN raw_component_code = component_code THEN 0 ELSE 1 END,
                   id ASC
           ) AS position
      FROM normalized
)
SELECT id AS loser_id, survivor_id
  FROM ranked
 WHERE position > 1;

-- 2) Elegir, por máquina y regla superviviente, el estado con el reseteo más
--    reciente de las reglas duplicadas; a igualdad, el de más ciclos. Así no se
--    resucitan ciclos anteriores a un mantenimiento más nuevo.
DROP TABLE IF EXISTS tmp_wear_rule_037_state;

CREATE TEMP TABLE tmp_wear_rule_037_state AS
WITH candidates AS (
    SELECT s.id AS state_id,
           s.machine_id,
           m.survivor_id,
           row_number() OVER (
               PARTITION BY s.machine_id, m.survivor_id
               ORDER BY
                   s.last_reset_at DESC,
                   GREATEST(s.exact_cycles_since_reset, s.provisional_estimated_cycles) DESC,
                   s.last_reading_at DESC NULLS LAST,
                   s.id DESC
           ) AS position
      FROM machine_component_wear_states s
      INNER JOIN tmp_wear_rule_037_map m
              ON m.loser_id = s.rule_id
)
SELECT state_id, machine_id, survivor_id
  FROM candidates
 WHERE position = 1;

-- 3) Crear el estado del superviviente cuando aún no existe, copiando el
--    estado seleccionado de la regla duplicada.
INSERT INTO machine_component_wear_states (
    machine_id,
    rule_id,
    exact_cycles_since_reset,
    provisional_estimated_cycles,
    has_exact_cycle_source,
    last_exact_reading_id,
    last_exact_reading_at,
    last_reading_id,
    last_reading_at,
    last_reset_at,
    last_reset_source,
    last_reset_by,
    last_reset_reason,
    last_reset_order_id,
    deferred_at_stage,
    deferred_at,
    deferred_reason,
    deferred_order_id
)
SELECT b.machine_id,
       b.survivor_id,
       s.exact_cycles_since_reset,
       s.provisional_estimated_cycles,
       s.has_exact_cycle_source,
       s.last_exact_reading_id,
       s.last_exact_reading_at,
       s.last_reading_id,
       s.last_reading_at,
       s.last_reset_at,
       s.last_reset_source,
       s.last_reset_by,
       s.last_reset_reason,
       s.last_reset_order_id,
       s.deferred_at_stage,
       s.deferred_at,
       s.deferred_reason,
       s.deferred_order_id
  FROM tmp_wear_rule_037_state b
  INNER JOIN machine_component_wear_states s
          ON s.id = b.state_id
 WHERE NOT EXISTS (
       SELECT 1
         FROM machine_component_wear_states t
        WHERE t.machine_id = b.machine_id
          AND t.rule_id = b.survivor_id
 )
ON CONFLICT (machine_id, rule_id) DO NOTHING;

-- 4) Si el superviviente ya tenía estado, conservar el del reseteo más
--    reciente o, en la misma época, el de mayor avance.
UPDATE machine_component_wear_states t
   SET exact_cycles_since_reset = s.exact_cycles_since_reset,
       provisional_estimated_cycles = s.provisional_estimated_cycles,
       has_exact_cycle_source = s.has_exact_cycle_source,
       last_exact_reading_id = s.last_exact_reading_id,
       last_exact_reading_at = s.last_exact_reading_at,
       last_reading_id = s.last_reading_id,
       last_reading_at = s.last_reading_at,
       last_reset_at = s.last_reset_at,
       last_reset_source = s.last_reset_source,
       last_reset_by = s.last_reset_by,
       last_reset_reason = s.last_reset_reason,
       last_reset_order_id = s.last_reset_order_id,
       deferred_at_stage = s.deferred_at_stage,
       deferred_at = s.deferred_at,
       deferred_reason = s.deferred_reason,
       deferred_order_id = s.deferred_order_id
  FROM tmp_wear_rule_037_state b
  INNER JOIN machine_component_wear_states s
          ON s.id = b.state_id
 WHERE t.machine_id = b.machine_id
   AND t.rule_id = b.survivor_id
   AND (
       s.last_reset_at > t.last_reset_at
       OR (
           s.last_reset_at = t.last_reset_at
           AND GREATEST(s.exact_cycles_since_reset, s.provisional_estimated_cycles)
             > GREATEST(t.exact_cycles_since_reset, t.provisional_estimated_cycles)
       )
   );

-- 5) Reasignar los ítems pendientes de la regla duplicada al superviviente,
--    evitando chocar con un ítem que ya exista para la misma orden.
WITH pending_candidates AS (
    SELECT i.id AS item_id,
           m.survivor_id,
           t.id AS survivor_state_id,
           row_number() OVER (
               PARTITION BY i.preventive_order_id, m.survivor_id
               ORDER BY i.id ASC
           ) AS position
      FROM preventive_order_wear_items i
      INNER JOIN preventive_orders po
              ON po.id = i.preventive_order_id
      INNER JOIN tmp_wear_rule_037_map m
              ON m.loser_id = i.rule_id
      INNER JOIN machine_component_wear_states t
              ON t.machine_id = po.machine_id
             AND t.rule_id = m.survivor_id
     WHERE i.outcome = 'PENDING'
       AND NOT EXISTS (
           SELECT 1
             FROM preventive_order_wear_items other
            WHERE other.preventive_order_id = i.preventive_order_id
              AND other.rule_id = m.survivor_id
       )
)
UPDATE preventive_order_wear_items i
   SET rule_id = c.survivor_id,
       machine_wear_state_id = c.survivor_state_id
  FROM pending_candidates c
 WHERE i.id = c.item_id
   AND c.position = 1;

-- 6) Dar de baja lógica las reglas duplicadas, ya con sus estados copiados.
UPDATE machine_wear_component_rules r
   SET is_active = FALSE,
       deleted_at = CURRENT_TIMESTAMP
  FROM tmp_wear_rule_037_map m
 WHERE r.id = m.loser_id
   AND r.is_active = TRUE
   AND r.deleted_at IS NULL;

-- 7) Plegar toda clave (activa o dada de baja) a la forma del runtime.
UPDATE machine_wear_component_rules
   SET machine_model_key = lower(btrim(regexp_replace(machine_model_key, '\s+', ' ', 'g')))
 WHERE machine_model_key IS DISTINCT FROM lower(btrim(regexp_replace(machine_model_key, '\s+', ' ', 'g')));

-- 8) Asegurar el baseline de toda pareja (máquina activa, regla activa) que no
--    lo tenga. No reinicia estados existentes.
INSERT INTO machine_component_wear_states (machine_id, rule_id)
SELECT m.id, r.id
FROM machines m
INNER JOIN machine_wear_component_rules r
    ON r.machine_model_key = lower(btrim(regexp_replace(m.model, '\s+', ' ', 'g')))
   AND r.is_active = TRUE
   AND r.deleted_at IS NULL
WHERE m.deleted_at IS NULL
  AND m.is_active = TRUE
ON CONFLICT (machine_id, rule_id) DO NOTHING;

-- 9) Limpiar el estado temporal de la migración.
DROP TABLE IF EXISTS tmp_wear_rule_037_state;
DROP TABLE IF EXISTS tmp_wear_rule_037_map;
