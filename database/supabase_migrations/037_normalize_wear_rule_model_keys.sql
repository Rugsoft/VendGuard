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
--   Si una base tiene a la vez la regla sembrada en mayúsculas y otra creada
--   por la aplicación en minúsculas para el mismo `(modelo, componente)`, el
--   plegado violaría `uq_wear_rules_active_model_component`. Antes de plegar,
--   la regla canónica en minúsculas —la que ve el runtime y a la que cuelgan
--   las lecturas reales— se conserva, y la duplicada se da de baja lógica con
--   `deleted_at`. Art. III.1: no se borra ninguna fila.
--
-- ESTADOS BASE
--   El plegado conserva el `id` de la regla, así que los estados de desgaste
--   existentes siguen colgando de ella. Tras la baja de una duplicada, la
--   regla superviviente puede no tener estado; se crea su baseline inicial con
--   la misma regla que las semillas (`ON CONFLICT DO NOTHING`), sin reiniciar
--   contadores vivos.
--
-- IDEMPOTENTE
--   Sobre una base ya normalizada no modifica ninguna fila ni crea estados
--   nuevos.
-- =============================================================================

-- 1) Resolver colisiones antes de plegar la clave.
WITH ranked AS (
    SELECT r.id,
           row_number() OVER (
               PARTITION BY lower(btrim(r.machine_model_key)), r.component_code
               ORDER BY
                   CASE
                       WHEN r.machine_model_key = lower(btrim(r.machine_model_key)) THEN 0
                       ELSE 1
                   END,
                   r.id ASC
           ) AS position
      FROM machine_wear_component_rules r
     WHERE r.is_active = TRUE
       AND r.deleted_at IS NULL
)
UPDATE machine_wear_component_rules r
   SET is_active = FALSE,
       deleted_at = CURRENT_TIMESTAMP
  FROM ranked
 WHERE r.id = ranked.id
   AND ranked.position > 1;

-- 2) Plegar toda clave (activa o dada de baja) a la forma del runtime.
UPDATE machine_wear_component_rules
   SET machine_model_key = lower(btrim(regexp_replace(machine_model_key, '\s+', ' ', 'g')))
 WHERE machine_model_key IS DISTINCT FROM lower(btrim(regexp_replace(machine_model_key, '\s+', ' ', 'g')));

-- 3) Asegurar el baseline de toda pareja (máquina activa, regla activa) que no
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
