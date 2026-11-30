-- ============================================================================
-- Módulo 40 · Mantenimiento Preventivo por Desgaste Real y Ciclos Manuales
--              de Venta (Feature 29)
-- ----------------------------------------------------------------------------
-- QUÉ CREA
--   Los seis tipos nativos #56–#61 (`usage_reading_source`,
--   `usage_reading_delta_source`, `wear_alert_stage`, `usage_wear_item_outcome`,
--   `wear_reset_source` y `usage_reading_status`), cuatro valores nuevos en
--   enumerados existentes (`preventive_order_type = 'USAGE_WEAR'`,
--   `audit_entity_type = 'WEAR_COMPONENT_RULE' | 'MACHINE_USAGE_READING' |
--   'MACHINE_COMPONENT_WEAR'` y
--   `notification_template = 'USAGE_WEAR_PREVENTIVE_TRIGGERED'`) y las Tablas
--   55, 56, 57 y 58: reglas por modelo, libro mayor inmutable de lecturas,
--   estado vivo de desgaste por componente e ítems de la orden preventiva.
--
-- QUÉ NO TOCA
--   El DDL de `machines`, `machine_dex_audits`, `machine_restock_visits`,
--   `machine_cash_collections`, `incidents` y `preventive_order_items` queda
--   intacto. En `preventive_orders` solo se añaden el índice único parcial y el
--   disparador sanitario del módulo: ni una columna nueva, ni un cambio en el
--   ciclo sanitario `ROUTINE`/`REINSPECTION`/`MANUAL_EXTRA` (Art. II).
--
-- BLINDAJE CONSTITUCIONAL
--   · Art. III.1: `prevent_hard_delete()` en las cuatro tablas nuevas.
--   · Art. III.3 / QA-2: `enforce_usage_reading_immutability()` congela toda
--     captura y admite únicamente la transición `ACTIVE` → `VOIDED` en lecturas
--     `MANUAL_*`, con motivo real (Art. V.1).
--   · Art. II.2 / QA-1: `enforce_usage_reading_sanitary_guard()` bloquea al
--     `RESTOCKER` en `QUARANTINE` o con avería abierta `TEMPERATURE_COLD`.
--   · Art. II.2 / QA-1 / QA-5: `enforce_usage_wear_sanitary_guard()` bloquea el
--     alta, el reclamo/asignación, el inicio y el cierre de una orden
--     `USAGE_WEAR` en `QUARANTINE` (`SQLSTATE 45000`).
--   · Art. III.3 / QA-4: los ítems de una orden `USAGE_WEAR` solo cuelgan de ese
--     tipo de orden y son inmutables en cuanto dejan de estar `PENDING`.
--
-- POR QUÉ ES IDEMPOTENTE
--   Los tipos se envuelven en bloques `DO` que toleran `duplicate_object`,
--   `ALTER TYPE ... ADD VALUE IF NOT EXISTS` no acumula etiquetas y todas las
--   tablas, índices, funciones y disparadores se declaran con `IF NOT EXISTS` o
--   `OR REPLACE`.
--
-- NOTA SOBRE EL PREDICADO DEL ÍNDICE Y LOS GUARDAS
--   El ejecutor aplica cada migración dentro de una única transacción y
--   PostgreSQL no permite consumir un valor de ENUM añadido en esa misma
--   transacción. Por eso el índice parcial y las funciones no nombran
--   `'USAGE_WEAR'`: excluyen los tres tipos sanitarios preexistentes, que hoy
--   equivale exactamente a `USAGE_WEAR`. El catálogo de tipos de orden es
--   cerrado (Art. IV): cualquier tipo futuro deberá declararse aquí y en
--   `supabase_init.sql`, que converge por la misma forma.
-- ============================================================================


-- -----------------------------------------------------------------------------
-- Tipos nativos #56–#61 (RF-01.1)
-- -----------------------------------------------------------------------------
DO $do$
BEGIN
    CREATE TYPE usage_reading_source AS ENUM (
        'DEX_AUDIT',
        'MANUAL_RESTOCKER',
        'MANUAL_TECHNICIAN',
        'MANUAL_COORDINATOR',
        'RESTOCK_ESTIMATED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE usage_reading_delta_source AS ENUM (
        'INITIAL_BASELINE',
        'PREVIOUS_READING',
        'RESET_FALLBACK',
        'ESTIMATED_UNITS',
        'OUT_OF_ORDER_IGNORED',
        -- QA-3: retroceso `.dex` sin `va1_reset_vend_units`. No se inventa una
        -- cifra: el delta queda en 0 y el contador se reancla.
        'UNAVAILABLE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE wear_alert_stage AS ENUM (
        'OK',
        'WARNING_90',
        'CRITICAL_100',
        'CALENDAR_DUE',
        'DEFERRED_WAIT_100',
        'DEFERRED_MANUAL_ONLY',
        'NO_CYCLE_SOURCE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE usage_wear_item_outcome AS ENUM (
        'PENDING',
        'SERVICED_OR_REPLACED',
        'DEFERRED',
        -- QA-4: Coordinación ya reseteó el componente antes de que la orden
        -- iniciara; el técnico lo ve en solo lectura y no lo dictamina.
        'RESOLVED_EXTERNALLY'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE wear_reset_source AS ENUM (
        'USAGE_WEAR_ORDER',
        'COORDINATOR_MANUAL_RESET',
        'INITIAL_BASELINE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE usage_reading_status AS ENUM (
        'ACTIVE',
        'VOIDED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

ALTER TYPE preventive_order_type ADD VALUE IF NOT EXISTS 'USAGE_WEAR';
ALTER TYPE audit_entity_type ADD VALUE IF NOT EXISTS 'WEAR_COMPONENT_RULE';
ALTER TYPE audit_entity_type ADD VALUE IF NOT EXISTS 'MACHINE_USAGE_READING';
ALTER TYPE audit_entity_type ADD VALUE IF NOT EXISTS 'MACHINE_COMPONENT_WEAR';
ALTER TYPE notification_template ADD VALUE IF NOT EXISTS 'USAGE_WEAR_PREVENTIVE_TRIGGERED';


-- -----------------------------------------------------------------------------
-- Tabla 55 · machine_wear_component_rules — reglas por modelo y componente
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS machine_wear_component_rules (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY,
    machine_model           VARCHAR(100) NOT NULL,
    machine_model_key       VARCHAR(100) NOT NULL,
    component_code          VARCHAR(40) NOT NULL,
    component_name          VARCHAR(120) NOT NULL,
    cycle_limit             BIGINT NOT NULL,
    warning_threshold_pct   SMALLINT NOT NULL DEFAULT 90,
    max_interval_days       INT,
    spare_part_id           BIGINT,
    notes                   VARCHAR(500),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_by              BIGINT,
    updated_by              BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at              TIMESTAMPTZ,
    CONSTRAINT pk_machine_wear_component_rules PRIMARY KEY (id),
    CONSTRAINT fk_wear_rules_spare_part
        FOREIGN KEY (spare_part_id) REFERENCES spare_parts (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_wear_rules_created_by
        FOREIGN KEY (created_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_wear_rules_updated_by
        FOREIGN KEY (updated_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_wear_rules_model_not_empty
        CHECK (
            char_length(btrim(machine_model)) BETWEEN 1 AND 100
            AND char_length(btrim(machine_model_key)) BETWEEN 1 AND 100
        ),
    CONSTRAINT chk_wear_rules_component_code
        CHECK (component_code ~ '^[A-Z0-9_]{3,40}$'),
    CONSTRAINT chk_wear_rules_component_name
        CHECK (char_length(btrim(component_name)) BETWEEN 1 AND 120),
    CONSTRAINT chk_wear_rules_cycle_limit
        CHECK (cycle_limit BETWEEN 1 AND 999999999),
    CONSTRAINT chk_wear_rules_warning_threshold
        CHECK (warning_threshold_pct BETWEEN 50 AND 99),
    CONSTRAINT chk_wear_rules_max_interval
        CHECK (max_interval_days IS NULL OR max_interval_days BETWEEN 1 AND 1825),
    CONSTRAINT chk_wear_rules_notes_len
        CHECK (notes IS NULL OR char_length(btrim(notes)) BETWEEN 1 AND 500),
    -- Art. III.1: la baja es siempre lógica y deja rastro en `deleted_at`.
    CONSTRAINT chk_wear_rules_lifecycle
        CHECK (
            (is_active = TRUE AND deleted_at IS NULL)
            OR (is_active = FALSE AND deleted_at IS NOT NULL)
        )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_wear_rules_active_model_component
    ON machine_wear_component_rules (machine_model_key, component_code)
    WHERE is_active = TRUE AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_wear_rules_model_key
    ON machine_wear_component_rules (machine_model_key, is_active);

CREATE OR REPLACE TRIGGER trg_no_delete_machine_wear_component_rules
    BEFORE DELETE ON machine_wear_component_rules
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_machine_wear_component_rules
    BEFORE UPDATE ON machine_wear_component_rules
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 56 · machine_usage_readings — libro mayor inmutable de lecturas (QA-2)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS machine_usage_readings (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    reading_code                VARCHAR(24) NOT NULL,
    machine_id                  BIGINT NOT NULL,
    machine_code_snapshot       VARCHAR(32) NOT NULL,
    source                      usage_reading_source NOT NULL,
    status                      usage_reading_status NOT NULL DEFAULT 'ACTIVE',
    counter_value               BIGINT,
    previous_reading_id         BIGINT,
    delta_cycles                BIGINT NOT NULL DEFAULT 0,
    delta_source                usage_reading_delta_source NOT NULL,
    is_counter_reset            BOOLEAN NOT NULL DEFAULT FALSE,
    counter_reset_notes         VARCHAR(500),
    out_of_order                BOOLEAN NOT NULL DEFAULT FALSE,
    is_estimated                BOOLEAN NOT NULL DEFAULT FALSE,
    dex_audit_id                BIGINT,
    restock_visit_id            BIGINT,
    cash_collection_id          BIGINT,
    incident_id                 BIGINT,
    preventive_order_id         BIGINT,
    recorded_by                 BIGINT,
    recorded_by_role_snapshot   user_role,
    recorded_by_name_snapshot   VARCHAR(150),
    notes                       VARCHAR(500),
    client_mutation_id          VARCHAR(64),
    captured_at                 TIMESTAMPTZ NOT NULL,
    void_reason                 VARCHAR(500),
    voided_by                   BIGINT,
    voided_by_name_snapshot     VARCHAR(150),
    voided_at                   TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_machine_usage_readings PRIMARY KEY (id),
    CONSTRAINT uq_machine_usage_readings_code UNIQUE (reading_code),
    CONSTRAINT fk_machine_usage_readings_machine
        FOREIGN KEY (machine_id) REFERENCES machines (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_usage_readings_previous
        FOREIGN KEY (previous_reading_id) REFERENCES machine_usage_readings (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_usage_readings_dex_audit
        FOREIGN KEY (dex_audit_id) REFERENCES machine_dex_audits (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_usage_readings_restock_visit
        FOREIGN KEY (restock_visit_id) REFERENCES machine_restock_visits (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_usage_readings_cash_collection
        FOREIGN KEY (cash_collection_id) REFERENCES machine_cash_collections (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_usage_readings_incident
        FOREIGN KEY (incident_id) REFERENCES incidents (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_usage_readings_preventive_order
        FOREIGN KEY (preventive_order_id) REFERENCES preventive_orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_usage_readings_recorded_by
        FOREIGN KEY (recorded_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_usage_readings_voided_by
        FOREIGN KEY (voided_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_machine_usage_readings_code_format
        CHECK (reading_code ~ '^USR-[0-9]{4}-[0-9]{4,}$'),
    CONSTRAINT chk_machine_usage_readings_snapshot_not_empty
        CHECK (char_length(btrim(machine_code_snapshot)) BETWEEN 1 AND 32),
    CONSTRAINT chk_machine_usage_readings_counter_range
        CHECK (counter_value IS NULL OR counter_value BETWEEN 0 AND 999999999),
    CONSTRAINT chk_machine_usage_readings_delta_range
        CHECK (delta_cycles BETWEEN 0 AND 999999999),
    -- La estimación solo existe para el respaldo M34; las fuentes exactas
    -- (`DEX_AUDIT` y `MANUAL_*`) llevan siempre su contador observado.
    CONSTRAINT chk_machine_usage_readings_estimated_coherence
        CHECK ((source = 'RESTOCK_ESTIMATED') = is_estimated),
    CONSTRAINT chk_machine_usage_readings_exact_counter
        CHECK (is_estimated = TRUE OR counter_value IS NOT NULL),
    CONSTRAINT chk_machine_usage_readings_dex_link
        CHECK (source <> 'DEX_AUDIT' OR dex_audit_id IS NOT NULL),
    CONSTRAINT chk_machine_usage_readings_estimate_link
        CHECK (source <> 'RESTOCK_ESTIMATED' OR restock_visit_id IS NOT NULL),
    -- Art. V.1: un retroceso justificado exige motivo real de 20 a 500
    -- caracteres con tres bloques alfanuméricos. El `.dex` lo trae del propio
    -- volcado y no se le exige aquí.
    CONSTRAINT chk_machine_usage_readings_counter_reset_notes
        CHECK (
            is_counter_reset = FALSE
            OR source = 'DEX_AUDIT'
            OR (
                counter_reset_notes IS NOT NULL
                AND char_length(btrim(counter_reset_notes)) BETWEEN 20 AND 500
                AND btrim(counter_reset_notes) ~ '([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+'
            )
        ),
    CONSTRAINT chk_machine_usage_readings_notes_len
        CHECK (notes IS NULL OR char_length(btrim(notes)) BETWEEN 1 AND 500),
    CONSTRAINT chk_machine_usage_readings_mutation_format
        CHECK (
            client_mutation_id IS NULL
            OR (
                char_length(btrim(client_mutation_id)) BETWEEN 8 AND 64
                AND client_mutation_id ~ '^[A-Za-z0-9_.:-]+$'
            )
        ),
    -- QA-2 / Art. V.1: la anulación lógica solo alcanza a lecturas `MANUAL_*`,
    -- exige motivo real y sella autor y fecha. El estado `ACTIVE` no admite
    -- residuos de anulación.
    CONSTRAINT chk_machine_usage_readings_void_coherence
        CHECK (
            (
                status = 'ACTIVE'
                AND void_reason IS NULL
                AND voided_by IS NULL
                AND voided_by_name_snapshot IS NULL
                AND voided_at IS NULL
            )
            OR (
                status = 'VOIDED'
                AND source IN ('MANUAL_RESTOCKER', 'MANUAL_TECHNICIAN', 'MANUAL_COORDINATOR')
                AND void_reason IS NOT NULL
                AND char_length(btrim(void_reason)) BETWEEN 20 AND 500
                AND btrim(void_reason) ~ '([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+'
                AND voided_by IS NOT NULL
                AND voided_at IS NOT NULL
                AND voided_at >= created_at
                AND (
                    voided_by_name_snapshot IS NULL
                    OR char_length(btrim(voided_by_name_snapshot)) BETWEEN 1 AND 150
                )
            )
        )
);

-- Idempotencia y unicidad de la ingesta: un `.dex`, una visita estimada y una
-- mutación de cliente no pueden producir dos lecturas (RF-03, QA-5).
CREATE UNIQUE INDEX IF NOT EXISTS uq_usage_readings_dex_audit
    ON machine_usage_readings (dex_audit_id)
    WHERE dex_audit_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_usage_readings_restock_est
    ON machine_usage_readings (restock_visit_id)
    WHERE restock_visit_id IS NOT NULL AND source = 'RESTOCK_ESTIMATED';

CREATE UNIQUE INDEX IF NOT EXISTS uq_usage_readings_actor_mutation
    ON machine_usage_readings (recorded_by, client_mutation_id)
    WHERE recorded_by IS NOT NULL AND client_mutation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_machine_usage_readings_machine_captured
    ON machine_usage_readings (machine_id, captured_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_machine_usage_readings_machine_status_source
    ON machine_usage_readings (machine_id, status, source, captured_at DESC);

CREATE OR REPLACE TRIGGER trg_no_delete_machine_usage_readings
    BEFORE DELETE ON machine_usage_readings
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 57 · machine_component_wear_states — estado vivo sin doble conteo
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS machine_component_wear_states (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    machine_id                  BIGINT NOT NULL,
    rule_id                     BIGINT NOT NULL,
    exact_cycles_since_reset    BIGINT NOT NULL DEFAULT 0,
    provisional_estimated_cycles BIGINT NOT NULL DEFAULT 0,
    has_exact_cycle_source      BOOLEAN NOT NULL DEFAULT FALSE,
    last_exact_reading_id       BIGINT,
    last_exact_reading_at       TIMESTAMPTZ,
    last_reading_id             BIGINT,
    last_reading_at             TIMESTAMPTZ,
    last_reset_at               TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_reset_source           wear_reset_source NOT NULL DEFAULT 'INITIAL_BASELINE',
    last_reset_by               BIGINT,
    last_reset_reason           VARCHAR(500),
    last_reset_order_id         BIGINT,
    deferred_at_stage           wear_alert_stage,
    deferred_at                 TIMESTAMPTZ,
    deferred_reason             VARCHAR(500),
    deferred_order_id           BIGINT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_machine_component_wear_states PRIMARY KEY (id),
    CONSTRAINT uq_machine_component_wear_pair UNIQUE (machine_id, rule_id),
    CONSTRAINT fk_machine_component_wear_machine
        FOREIGN KEY (machine_id) REFERENCES machines (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_component_wear_rule
        FOREIGN KEY (rule_id) REFERENCES machine_wear_component_rules (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_component_wear_last_exact_reading
        FOREIGN KEY (last_exact_reading_id) REFERENCES machine_usage_readings (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_component_wear_last_reading
        FOREIGN KEY (last_reading_id) REFERENCES machine_usage_readings (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_component_wear_reset_by
        FOREIGN KEY (last_reset_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_component_wear_reset_order
        FOREIGN KEY (last_reset_order_id) REFERENCES preventive_orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_component_wear_deferred_order
        FOREIGN KEY (deferred_order_id) REFERENCES preventive_orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_machine_component_wear_exact_range
        CHECK (exact_cycles_since_reset BETWEEN 0 AND 999999999),
    CONSTRAINT chk_machine_component_wear_provisional_range
        CHECK (provisional_estimated_cycles BETWEEN 0 AND 999999999),
    CONSTRAINT chk_machine_component_wear_exact_anchor
        CHECK (
            (last_exact_reading_id IS NULL AND last_exact_reading_at IS NULL)
            OR (last_exact_reading_id IS NOT NULL AND last_exact_reading_at IS NOT NULL)
        ),
    CONSTRAINT chk_machine_component_wear_last_reading_anchor
        CHECK (
            (last_reading_id IS NULL AND last_reading_at IS NULL)
            OR (last_reading_id IS NOT NULL AND last_reading_at IS NOT NULL)
        ),
    -- Art. V.1: un reseteo manual de Coordinación exige motivo real; el
    -- baseline inicial y el cierre de una orden no escriben motivo libre.
    CONSTRAINT chk_machine_component_wear_manual_reset_reason
        CHECK (
            last_reset_source <> 'COORDINATOR_MANUAL_RESET'
            OR (
                last_reset_reason IS NOT NULL
                AND char_length(btrim(last_reset_reason)) BETWEEN 20 AND 500
                AND btrim(last_reset_reason) ~ '([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+'
            )
        ),
    CONSTRAINT chk_machine_component_wear_reset_reason_len
        CHECK (last_reset_reason IS NULL OR char_length(btrim(last_reset_reason)) BETWEEN 20 AND 500),
    CONSTRAINT chk_machine_component_wear_deferred_reason_len
        CHECK (deferred_reason IS NULL OR char_length(btrim(deferred_reason)) BETWEEN 20 AND 500)
);

CREATE INDEX IF NOT EXISTS idx_machine_component_wear_rule
    ON machine_component_wear_states (rule_id);

CREATE OR REPLACE TRIGGER trg_no_delete_machine_component_wear_states
    BEFORE DELETE ON machine_component_wear_states
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_machine_component_wear_states
    BEFORE UPDATE ON machine_component_wear_states
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 58 · preventive_order_wear_items — dictamen por componente (QA-4)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS preventive_order_wear_items (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    preventive_order_id         BIGINT NOT NULL,
    machine_wear_state_id       BIGINT NOT NULL,
    rule_id                     BIGINT NOT NULL,
    component_code_snapshot     VARCHAR(40) NOT NULL,
    component_name_snapshot     VARCHAR(120) NOT NULL,
    spare_part_id_snapshot      BIGINT,
    spare_part_code_snapshot    VARCHAR(50),
    spare_part_name_snapshot    VARCHAR(150),
    cycle_limit_snapshot        BIGINT NOT NULL,
    warning_threshold_pct_snapshot SMALLINT NOT NULL,
    max_interval_days_snapshot  INT,
    cycles_at_trigger           BIGINT NOT NULL,
    days_since_reset_at_trigger INT NOT NULL,
    trigger_stage               wear_alert_stage NOT NULL,
    outcome                     usage_wear_item_outcome NOT NULL DEFAULT 'PENDING',
    technician_notes            VARCHAR(500),
    cycles_at_completion        BIGINT,
    reset_applied               BOOLEAN NOT NULL DEFAULT FALSE,
    completed_at                TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_preventive_order_wear_items PRIMARY KEY (id),
    CONSTRAINT uq_prev_order_wear_item_pair UNIQUE (preventive_order_id, rule_id),
    CONSTRAINT fk_prev_order_wear_items_order
        FOREIGN KEY (preventive_order_id) REFERENCES preventive_orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_prev_order_wear_items_state
        FOREIGN KEY (machine_wear_state_id) REFERENCES machine_component_wear_states (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_prev_order_wear_items_rule
        FOREIGN KEY (rule_id) REFERENCES machine_wear_component_rules (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_prev_order_wear_items_code
        CHECK (component_code_snapshot ~ '^[A-Z0-9_]{3,40}$'),
    CONSTRAINT chk_prev_order_wear_items_name
        CHECK (char_length(btrim(component_name_snapshot)) BETWEEN 1 AND 120),
    CONSTRAINT chk_prev_order_wear_items_spare_code
        CHECK (
            spare_part_code_snapshot IS NULL
            OR char_length(btrim(spare_part_code_snapshot)) BETWEEN 1 AND 50
        ),
    CONSTRAINT chk_prev_order_wear_items_spare_name
        CHECK (
            spare_part_name_snapshot IS NULL
            OR char_length(btrim(spare_part_name_snapshot)) BETWEEN 1 AND 150
        ),
    CONSTRAINT chk_prev_order_wear_items_cycle_limit
        CHECK (cycle_limit_snapshot BETWEEN 1 AND 999999999),
    CONSTRAINT chk_prev_order_wear_items_warning_threshold
        CHECK (warning_threshold_pct_snapshot BETWEEN 50 AND 99),
    CONSTRAINT chk_prev_order_wear_items_max_interval
        CHECK (max_interval_days_snapshot IS NULL OR max_interval_days_snapshot BETWEEN 1 AND 1825),
    CONSTRAINT chk_prev_order_wear_items_cycles
        CHECK (cycles_at_trigger BETWEEN 0 AND 999999999),
    CONSTRAINT chk_prev_order_wear_items_days
        CHECK (days_since_reset_at_trigger >= 0),
    -- Art. V.1 / QA-4: diferir o resolver externamente exige motivo real de 20
    -- a 500 caracteres con tres bloques alfanuméricos.
    CONSTRAINT chk_prev_order_wear_items_notes_coherence
        CHECK (
            outcome NOT IN ('DEFERRED', 'RESOLVED_EXTERNALLY')
            OR (
                technician_notes IS NOT NULL
                AND char_length(btrim(technician_notes)) BETWEEN 20 AND 500
                AND btrim(technician_notes) ~ '([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+'
            )
        ),
    CONSTRAINT chk_prev_order_wear_items_serviced_notes_len
        CHECK (technician_notes IS NULL OR char_length(btrim(technician_notes)) BETWEEN 1 AND 500),
    CONSTRAINT chk_prev_order_wear_items_completion_coherence
        CHECK (
            (outcome = 'PENDING' AND completed_at IS NULL AND reset_applied = FALSE)
            OR (
                outcome IN ('SERVICED_OR_REPLACED', 'DEFERRED', 'RESOLVED_EXTERNALLY')
                AND completed_at IS NOT NULL
            )
        ),
    CONSTRAINT chk_prev_order_wear_items_reset_coherence
        CHECK (
            outcome = 'PENDING'
            OR outcome = 'DEFERRED'
            OR reset_applied = TRUE
        )
);

CREATE INDEX IF NOT EXISTS idx_prev_order_wear_items_order
    ON preventive_order_wear_items (preventive_order_id, outcome);

CREATE INDEX IF NOT EXISTS idx_prev_order_wear_items_state
    ON preventive_order_wear_items (machine_wear_state_id);

CREATE OR REPLACE TRIGGER trg_no_delete_preventive_order_wear_items
    BEFORE DELETE ON preventive_order_wear_items
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_preventive_order_wear_items
    BEFORE UPDATE ON preventive_order_wear_items
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Art. III.3 / QA-2 · inmutabilidad por etapas de las lecturas
-- -----------------------------------------------------------------------------
-- Toda captura queda congelada desde el `INSERT`. La única escritura admitida
-- es la anulación lógica `ACTIVE` → `VOIDED` de una lectura `MANUAL_*`, que
-- solo puede tocar `status` y los cuatro sellos de anulación.
CREATE OR REPLACE FUNCTION enforce_usage_reading_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.status = 'VOIDED' THEN
        RAISE EXCEPTION 'ART_III_3_USAGE_READING_TERMINAL: La lectura % ya está anulada y no admite más escrituras.', OLD.reading_code
            USING ERRCODE = '45000';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF OLD.status <> 'ACTIVE' OR NEW.status <> 'VOIDED' THEN
            RAISE EXCEPTION 'ART_III_3_USAGE_READING_INVALID_TRANSITION: La lectura % solo admite la transición ACTIVE -> VOIDED.', OLD.reading_code
                USING ERRCODE = '45000';
        END IF;

        IF OLD.source NOT IN ('MANUAL_RESTOCKER', 'MANUAL_TECHNICIAN', 'MANUAL_COORDINATOR') THEN
            RAISE EXCEPTION 'ART_III_3_USAGE_READING_NOT_VOIDABLE: La lectura % no es manual y no puede anularse.', OLD.reading_code
                USING ERRCODE = '45000';
        END IF;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.reading_code IS DISTINCT FROM OLD.reading_code
       OR NEW.machine_id IS DISTINCT FROM OLD.machine_id
       OR NEW.machine_code_snapshot IS DISTINCT FROM OLD.machine_code_snapshot
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.counter_value IS DISTINCT FROM OLD.counter_value
       OR NEW.previous_reading_id IS DISTINCT FROM OLD.previous_reading_id
       OR NEW.delta_cycles IS DISTINCT FROM OLD.delta_cycles
       OR NEW.delta_source IS DISTINCT FROM OLD.delta_source
       OR NEW.is_counter_reset IS DISTINCT FROM OLD.is_counter_reset
       OR NEW.counter_reset_notes IS DISTINCT FROM OLD.counter_reset_notes
       OR NEW.out_of_order IS DISTINCT FROM OLD.out_of_order
       OR NEW.is_estimated IS DISTINCT FROM OLD.is_estimated
       OR NEW.dex_audit_id IS DISTINCT FROM OLD.dex_audit_id
       OR NEW.restock_visit_id IS DISTINCT FROM OLD.restock_visit_id
       OR NEW.cash_collection_id IS DISTINCT FROM OLD.cash_collection_id
       OR NEW.incident_id IS DISTINCT FROM OLD.incident_id
       OR NEW.preventive_order_id IS DISTINCT FROM OLD.preventive_order_id
       OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by
       OR NEW.recorded_by_role_snapshot IS DISTINCT FROM OLD.recorded_by_role_snapshot
       OR NEW.recorded_by_name_snapshot IS DISTINCT FROM OLD.recorded_by_name_snapshot
       OR NEW.notes IS DISTINCT FROM OLD.notes
       OR NEW.client_mutation_id IS DISTINCT FROM OLD.client_mutation_id
       OR NEW.captured_at IS DISTINCT FROM OLD.captured_at
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'ART_III_3_USAGE_READING_IMMUTABLE: Los datos de captura de la lectura % son inmutables tras el alta.', OLD.reading_code
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_immutable_machine_usage_readings
    BEFORE UPDATE ON machine_usage_readings
    FOR EACH ROW EXECUTE FUNCTION enforce_usage_reading_immutability();


-- -----------------------------------------------------------------------------
-- Art. II.2 / QA-1 · cerrojo sanitario de la lectura manual del Reponedor
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION enforce_usage_reading_sanitary_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_machine_code      VARCHAR(32);
    v_sanitary_status   sanitary_status;
    v_thermal_incident  BOOLEAN;
BEGIN
    IF NEW.source <> 'MANUAL_RESTOCKER' THEN
        RETURN NEW;
    END IF;

    SELECT m.code, m.sanitary_status
      INTO v_machine_code, v_sanitary_status
      FROM machines m
     WHERE m.id = NEW.machine_id;

    IF v_sanitary_status = 'QUARANTINE' THEN
        RAISE EXCEPTION 'ART_II_SANITARY_USAGE_READING_BLOCKED: La máquina % está en cuarentena sanitaria y no admite lecturas manuales del Reponedor.', v_machine_code
            USING ERRCODE = '45000';
    END IF;

    SELECT EXISTS (
        SELECT 1
          FROM incidents i
         WHERE i.machine_id = NEW.machine_id
           AND i.category = 'TEMPERATURE_COLD'
           AND i.status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')
    ) INTO v_thermal_incident;

    IF v_thermal_incident THEN
        RAISE EXCEPTION 'ART_II_SANITARY_USAGE_READING_BLOCKED: La máquina % tiene una avería térmica abierta y no admite lecturas manuales del Reponedor.', v_machine_code
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_usage_reading_sanitary_guard
    BEFORE INSERT ON machine_usage_readings
    FOR EACH ROW EXECUTE FUNCTION enforce_usage_reading_sanitary_guard();


-- -----------------------------------------------------------------------------
-- Art. III.3 / QA-4 · ítems de desgaste: padre correcto e inmutabilidad
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION enforce_usage_wear_item_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_order_type preventive_order_type;
    v_order_code VARCHAR(30);
BEGIN
    -- `OLD` solo existe en un UPDATE: las ramas quedan anidadas para no
    -- depender del orden de evaluación de un AND/OR de PL/pgSQL.
    IF TG_OP = 'UPDATE' THEN
        IF OLD.outcome <> 'PENDING' THEN
            RAISE EXCEPTION 'ART_III_3_USAGE_WEAR_ITEM_IMMUTABLE: El ítem de la orden % ya tiene dictamen y no admite más escrituras.', OLD.preventive_order_id
                USING ERRCODE = '45000';
        END IF;

        IF NEW.preventive_order_id IS NOT DISTINCT FROM OLD.preventive_order_id THEN
            RETURN NEW;
        END IF;
    END IF;

    SELECT po.order_type, po.order_code
      INTO v_order_type, v_order_code
      FROM preventive_orders po
     WHERE po.id = NEW.preventive_order_id;

    IF v_order_type IS NULL THEN
        RAISE EXCEPTION 'ART_III_3_USAGE_WEAR_ITEM_PARENT: El ítem de desgaste no cuelga de una orden existente.'
            USING ERRCODE = '45000';
    END IF;

    IF v_order_type IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA') THEN
        RAISE EXCEPTION 'ART_III_3_USAGE_WEAR_ITEM_PARENT: La orden % no es USAGE_WEAR y no admite ítems de desgaste.', v_order_code
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_guard_preventive_order_wear_items
    BEFORE INSERT OR UPDATE ON preventive_order_wear_items
    FOR EACH ROW EXECUTE FUNCTION enforce_usage_wear_item_guard();


-- -----------------------------------------------------------------------------
-- Art. II.2 / QA-1 / QA-5 · primacía sanitaria de la orden USAGE_WEAR
-- -----------------------------------------------------------------------------
-- El alta, el reclamo/asignación, el inicio y el cierre se bloquean en
-- `QUARANTINE`. La cancelación lógica queda permitida para que Coordinación
-- pueda limpiar una orden abierta sin quedar atrapada por el cerrojo.
CREATE OR REPLACE FUNCTION enforce_usage_wear_sanitary_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_machine_code      VARCHAR(32);
    v_sanitary_status   sanitary_status;
BEGIN
    IF NEW.order_type IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA') THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.assigned_technician_id IS NOT DISTINCT FROM OLD.assigned_technician_id
           AND NOT (
               NEW.status IS DISTINCT FROM OLD.status
               AND NEW.status IN ('IN_INSPECTION', 'COMPLETED')
           ) THEN
            RETURN NEW;
        END IF;
    END IF;

    SELECT m.code, m.sanitary_status
      INTO v_machine_code, v_sanitary_status
      FROM machines m
     WHERE m.id = NEW.machine_id;

    IF v_sanitary_status = 'QUARANTINE' THEN
        RAISE EXCEPTION 'ART_II_SANITARY_USAGE_WEAR_BLOCKED: La máquina % está en cuarentena sanitaria y no admite alta, reclamo, inicio ni cierre de una orden USAGE_WEAR.', v_machine_code
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_usage_wear_sanitary_guard
    BEFORE INSERT OR UPDATE ON preventive_orders
    FOR EACH ROW EXECUTE FUNCTION enforce_usage_wear_sanitary_guard();

-- QA-1: una sola orden USAGE_WEAR viva por máquina, incluyendo `EXPIRED`, para
-- que la anexión y la creación concurrente no dupliquen el trabajo. La
-- negación de los tres tipos sanitarios evita consumir el valor de ENUM
-- recién añadido dentro de esta transacción.
CREATE UNIQUE INDEX IF NOT EXISTS uq_preventive_orders_active_usage_wear
    ON preventive_orders (machine_id)
    WHERE order_type NOT IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA')
      AND status IN ('PENDING_ASSIGNMENT', 'SCHEDULED', 'IN_INSPECTION', 'EXPIRED')
      AND deleted_at IS NULL;
