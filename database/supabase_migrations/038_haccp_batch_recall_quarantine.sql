-- =============================================================================
-- Módulo 41 · Alerta y Retirada Sanitaria Transversal de Lotes (Feature 30)
-- =============================================================================
-- QUÉ CREA
--   Los seis tipos nativos #62–#67 (`batch_recall_campaign_status`,
--   `batch_recall_target_origin`, `batch_recall_machine_target_status`,
--   `batch_recall_van_target_type`, `batch_recall_van_target_status` y
--   `batch_recall_disposal_method`), las Tablas 59 (`batch_recall_campaigns`),
--   60 (`batch_recall_machine_targets`) y 61 (`batch_recall_van_targets`), sus
--   índices únicos parciales y de radar, y los disparadores constitucionales del
--   módulo.
--
-- QUÉ AMPLÍA
--   `audit_entity_type` (+`BATCH_RECALL_CAMPAIGN`, `BATCH_RECALL_MACHINE_TARGET`
--   y `BATCH_RECALL_VAN_TARGET`), `notification_template`
--   (+`BATCH_RECALL_INTERNAL_ALERT` y `BATCH_RECALL_SITE_QUARANTINE_NOTICE`) y
--   `chk_spoilage_records_origin` de la Tabla 40 (+`'BATCH_RECALL'`).
--   `sanitary_spoilage_records` mantiene intactas `machine_id NOT NULL` y
--   `certificate_code NOT NULL` (D1): el acta unificada sigue siendo un acta M29.
--
-- BLINDAJE CONSTITUCIONAL
--   · Art. III.1: `prevent_hard_delete()` en las tres tablas nuevas.
--   · Art. III.3: inmutabilidad por etapas. La Tabla 59 congela su identidad y
--     no sale de un estado terminal. La Tabla 60 congela metadatos y admite una
--     única excepción contable (QA-4): actualizar `estimated_loss_eur` y
--     `updated_at` en una fila `'RESOLVED'` con `discarded_units_count > 0`,
--     que es la sincronización desde `SanitarySpoilageService` mono-campaña.
--     La Tabla 61 congela metadatos y no muta filas ya resueltas o liberadas.
--   · Art. II / QA-5: guardas SQL de bloqueo permanente de lote en M33 y M34.
--
-- POR QUÉ ES IDEMPOTENTE
--   Los tipos se envuelven en bloques `DO` que toleran `duplicate_object`,
--   `ALTER TYPE ... ADD VALUE IF NOT EXISTS` no acumula etiquetas y todas las
--   tablas, índices, funciones y disparadores se declaran con `IF NOT EXISTS`,
--   `OR REPLACE` o `DROP ... IF EXISTS` antes de recrear la restricción.
--
-- NOTA SOBRE SQLSTATE 55P04
--   El ejecutor aplica la migración dentro de una única transacción. Por eso
--   ninguna restricción `CHECK` ni función PL/pgSQL de este fichero nombra los
--   valores añadidos con `ALTER TYPE` en esta misma transacción. Los tipos
--   #62–#67 son de creación nueva y sus literales sí pueden usarse aquí.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Tipos nativos #62–#67 (RF-01.1)
-- -----------------------------------------------------------------------------
DO $do$
BEGIN
    CREATE TYPE batch_recall_campaign_status AS ENUM (
        'ACTIVE',
        'CLOSED',
        'CANCELLED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE batch_recall_target_origin AS ENUM (
        'DIRECT_LIVE_SLOT',
        'MIXED_RECENT_LOAD'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE batch_recall_machine_target_status AS ENUM (
        'PENDING',
        'RESOLVED',
        'RELEASED_ON_CANCEL'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE batch_recall_van_target_type AS ENUM (
        'VAN_STOCK',
        'LOADING_ORDER_ITEM'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE batch_recall_van_target_status AS ENUM (
        'PENDING',
        'RESOLVED',
        'RELEASED_ON_CANCEL'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE batch_recall_disposal_method AS ENUM (
        'ON_SITE_ORGANIC_SEALED',
        'RETURN_TO_CENTRAL_BIOHAZARD',
        'AUTHORIZED_WASTE_MANAGER',
        'NOT_APPLICABLE_EMPTY',
        'ORDER_LINE_BLOCKED_CANCELLED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;


-- -----------------------------------------------------------------------------
-- Extensiones de enumerados existentes (RF-01.1)
-- -----------------------------------------------------------------------------
ALTER TYPE audit_entity_type ADD VALUE IF NOT EXISTS 'BATCH_RECALL_CAMPAIGN';
ALTER TYPE audit_entity_type ADD VALUE IF NOT EXISTS 'BATCH_RECALL_MACHINE_TARGET';
ALTER TYPE audit_entity_type ADD VALUE IF NOT EXISTS 'BATCH_RECALL_VAN_TARGET';

ALTER TYPE notification_template ADD VALUE IF NOT EXISTS 'BATCH_RECALL_INTERNAL_ALERT';
ALTER TYPE notification_template ADD VALUE IF NOT EXISTS 'BATCH_RECALL_SITE_QUARANTINE_NOTICE';


-- -----------------------------------------------------------------------------
-- Tabla 40 · origen de cuarentena `'BATCH_RECALL'` (RF-01.1.3)
-- -----------------------------------------------------------------------------
ALTER TABLE sanitary_spoilage_records
    DROP CONSTRAINT IF EXISTS chk_spoilage_records_origin;

ALTER TABLE sanitary_spoilage_records
    ADD CONSTRAINT chk_spoilage_records_origin CHECK (
        quarantine_origin IN (
            'BIOLOGICAL_CLOCK_4H',
            'PREVENTIVE_NON_CONFORMITY',
            'MANUAL_SANITARY_LOCK',
            'BATCH_RECALL'
        )
    );


-- -----------------------------------------------------------------------------
-- Tabla 59 · batch_recall_campaigns — expediente maestro de la retirada
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS batch_recall_campaigns (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY,
    recall_code             VARCHAR(32) NOT NULL,
    product_id              BIGINT NOT NULL,
    product_sku_snapshot    VARCHAR(32) NOT NULL,
    product_name_snapshot   VARCHAR(150) NOT NULL,
    batch_code              VARCHAR(40) NOT NULL,
    unit_cost_snapshot_eur  NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    status                  batch_recall_campaign_status NOT NULL DEFAULT 'ACTIVE',
    alert_reason            TEXT NOT NULL,
    supplier_reference      VARCHAR(120),
    external_authority_ref  VARCHAR(120),
    created_by              BIGINT NOT NULL,
    closed_by               BIGINT,
    closed_at               TIMESTAMPTZ,
    closure_notes           VARCHAR(500),
    cancelled_by            BIGINT,
    cancelled_at            TIMESTAMPTZ,
    cancel_reason           VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_batch_recall_campaigns PRIMARY KEY (id),
    CONSTRAINT uq_batch_recall_campaigns_code UNIQUE (recall_code),
    CONSTRAINT fk_batch_recall_campaigns_product FOREIGN KEY (product_id)
        REFERENCES vending_products (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_campaigns_created_by FOREIGN KEY (created_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_campaigns_closed_by FOREIGN KEY (closed_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_campaigns_cancelled_by FOREIGN KEY (cancelled_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT chk_batch_recall_campaigns_code_format CHECK (
        recall_code ~ '^RET-[0-9]{4}-[0-9]{4,}$'
    ),
    CONSTRAINT chk_batch_recall_campaigns_batch_format CHECK (
        batch_code ~ '^[A-Z0-9_-]{2,40}$' AND batch_code <> 'SIN-LOTE'
    ),
    CONSTRAINT chk_batch_recall_campaigns_cost_range CHECK (
        unit_cost_snapshot_eur >= 0.00 AND unit_cost_snapshot_eur <= 9999.99
    ),
    CONSTRAINT chk_batch_recall_campaigns_reason_len CHECK (
        char_length(btrim(alert_reason)) BETWEEN 20 AND 1000
        AND btrim(alert_reason) ~ '([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+'
    ),
    CONSTRAINT chk_batch_recall_campaigns_active_coherence CHECK (
        status <> 'ACTIVE'
        OR (
            closed_by IS NULL AND closed_at IS NULL
            AND cancelled_by IS NULL AND cancelled_at IS NULL AND cancel_reason IS NULL
        )
    ),
    CONSTRAINT chk_batch_recall_campaigns_closed_coherence CHECK (
        status <> 'CLOSED'
        OR (
            closed_by IS NOT NULL AND closed_at IS NOT NULL
            AND cancelled_by IS NULL AND cancelled_at IS NULL AND cancel_reason IS NULL
        )
    ),
    CONSTRAINT chk_batch_recall_campaigns_cancelled_coherence CHECK (
        status <> 'CANCELLED'
        OR (
            cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL
            AND cancel_reason IS NOT NULL
            AND char_length(btrim(cancel_reason)) BETWEEN 20 AND 500
            AND closed_by IS NULL AND closed_at IS NULL
        )
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_batch_recall_active_product_batch
    ON batch_recall_campaigns (product_id, batch_code)
    WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_batch_recall_blocking_lookup
    ON batch_recall_campaigns (product_id, batch_code)
    WHERE status IN ('ACTIVE', 'CLOSED');

CREATE OR REPLACE TRIGGER trg_no_delete_batch_recall_campaigns
    BEFORE DELETE ON batch_recall_campaigns
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_batch_recall_campaigns
    BEFORE UPDATE ON batch_recall_campaigns
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 60 · batch_recall_machine_targets — objetivos vivos en máquinas
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS batch_recall_machine_targets (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    campaign_id                 BIGINT NOT NULL,
    machine_id                  BIGINT NOT NULL,
    machine_code_snapshot       VARCHAR(32) NOT NULL,
    location_id_snapshot        BIGINT NOT NULL,
    location_name_snapshot      VARCHAR(150) NOT NULL,
    target_origin               batch_recall_target_origin NOT NULL,
    detected_slot_codes_json    JSONB NOT NULL DEFAULT '[]'::jsonb,
    estimated_affected_units    INTEGER NOT NULL DEFAULT 0,
    pre_recall_sanitary_status  sanitary_status NOT NULL,
    quarantine_applied_by_recall BOOLEAN NOT NULL DEFAULT FALSE,
    status                      batch_recall_machine_target_status NOT NULL DEFAULT 'PENDING',
    spoilage_record_id          BIGINT,
    discarded_units_count       INTEGER,
    estimated_loss_eur          NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    resolved_by                 BIGINT,
    resolved_at                 TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_batch_recall_machine_targets PRIMARY KEY (id),
    CONSTRAINT uq_batch_recall_machine_target_pair UNIQUE (campaign_id, machine_id),
    CONSTRAINT fk_batch_recall_machine_targets_campaign FOREIGN KEY (campaign_id)
        REFERENCES batch_recall_campaigns (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_machine_targets_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_machine_targets_spoilage FOREIGN KEY (spoilage_record_id)
        REFERENCES sanitary_spoilage_records (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_machine_targets_resolved_by FOREIGN KEY (resolved_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT chk_batch_recall_machine_targets_units_bounds CHECK (
        estimated_affected_units >= 0 AND estimated_affected_units <= 10000
    ),
    CONSTRAINT chk_batch_recall_machine_targets_discarded_bounds CHECK (
        discarded_units_count IS NULL OR discarded_units_count BETWEEN 0 AND 500
    ),
    CONSTRAINT chk_batch_recall_machine_targets_loss_range CHECK (
        estimated_loss_eur >= 0.00 AND estimated_loss_eur <= 99999.99
    ),
    CONSTRAINT chk_batch_recall_machine_targets_slots_array CHECK (
        jsonb_typeof(detected_slot_codes_json) = 'array'
    ),
    CONSTRAINT chk_batch_recall_machine_targets_resolved_coherence CHECK (
        status <> 'RESOLVED'
        OR (
            spoilage_record_id IS NOT NULL
            AND discarded_units_count IS NOT NULL
            AND resolved_by IS NOT NULL
            AND resolved_at IS NOT NULL
        )
    ),
    CONSTRAINT chk_batch_recall_machine_targets_open_coherence CHECK (
        status NOT IN ('PENDING', 'RELEASED_ON_CANCEL')
        OR (
            spoilage_record_id IS NULL
            AND discarded_units_count IS NULL
            AND estimated_loss_eur = 0.00
            AND (status <> 'PENDING' OR resolved_at IS NULL)
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_batch_recall_machine_targets_machine_status
    ON batch_recall_machine_targets (machine_id, status);

CREATE INDEX IF NOT EXISTS idx_batch_recall_machine_targets_campaign_status
    ON batch_recall_machine_targets (campaign_id, status);

CREATE OR REPLACE TRIGGER trg_no_delete_batch_recall_machine_targets
    BEFORE DELETE ON batch_recall_machine_targets
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_batch_recall_machine_targets
    BEFORE UPDATE ON batch_recall_machine_targets
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 61 · batch_recall_van_targets — furgonetas y líneas de carga afectadas
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS batch_recall_van_targets (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    campaign_id                 BIGINT NOT NULL,
    target_type                 batch_recall_van_target_type NOT NULL,
    restocker_id                BIGINT NOT NULL,
    restocker_name_snapshot     VARCHAR(150) NOT NULL,
    van_stock_id                BIGINT,
    loading_order_id            BIGINT,
    loading_order_item_id       BIGINT,
    loading_order_code_snapshot VARCHAR(32),
    detected_qty                INTEGER NOT NULL,
    status                      batch_recall_van_target_status NOT NULL DEFAULT 'PENDING',
    withdrawn_units_count       INTEGER,
    empty_stock_confirmed       BOOLEAN NOT NULL DEFAULT FALSE,
    disposal_method             batch_recall_disposal_method,
    evidence_photo_url          VARCHAR(255),
    sanitary_notes              TEXT,
    unit_cost_snapshot_eur      NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    estimated_loss_eur          NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    executed_by                 BIGINT,
    registered_by               BIGINT,
    resolved_at                 TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_batch_recall_van_targets PRIMARY KEY (id),
    CONSTRAINT fk_batch_recall_van_targets_campaign FOREIGN KEY (campaign_id)
        REFERENCES batch_recall_campaigns (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_van_targets_restocker FOREIGN KEY (restocker_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_van_targets_stock FOREIGN KEY (van_stock_id)
        REFERENCES restocker_van_product_stocks (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_van_targets_order FOREIGN KEY (loading_order_id)
        REFERENCES product_loading_orders (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_van_targets_order_item FOREIGN KEY (loading_order_item_id)
        REFERENCES product_loading_order_items (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_van_targets_executed_by FOREIGN KEY (executed_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_batch_recall_van_targets_registered_by FOREIGN KEY (registered_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT chk_batch_recall_van_targets_origin_coherence CHECK (
        (target_type = 'VAN_STOCK'
            AND van_stock_id IS NOT NULL
            AND loading_order_item_id IS NULL)
        OR (target_type = 'LOADING_ORDER_ITEM'
            AND loading_order_id IS NOT NULL
            AND loading_order_item_id IS NOT NULL
            AND van_stock_id IS NULL)
    ),
    CONSTRAINT chk_batch_recall_van_targets_detected_qty CHECK (
        detected_qty >= 0 AND detected_qty <= 99999
    ),
    CONSTRAINT chk_batch_recall_van_targets_withdrawn_bounds CHECK (
        withdrawn_units_count IS NULL OR withdrawn_units_count BETWEEN 0 AND 99999
    ),
    CONSTRAINT chk_batch_recall_van_targets_cost_range CHECK (
        unit_cost_snapshot_eur >= 0.00 AND unit_cost_snapshot_eur <= 9999.99
        AND estimated_loss_eur >= 0.00 AND estimated_loss_eur <= 99999.99
    ),
    CONSTRAINT chk_batch_recall_van_targets_open_coherence CHECK (
        status NOT IN ('PENDING', 'RELEASED_ON_CANCEL')
        OR (
            withdrawn_units_count IS NULL
            AND disposal_method IS NULL
            AND estimated_loss_eur = 0.00
            AND resolved_at IS NULL
        )
    ),
    CONSTRAINT chk_batch_recall_van_targets_stock_resolved_coherence CHECK (
        status <> 'RESOLVED'
        OR target_type <> 'VAN_STOCK'
        OR (
            executed_by IS NOT NULL
            AND registered_by IS NOT NULL
            AND resolved_at IS NOT NULL
            AND sanitary_notes IS NOT NULL
            AND char_length(btrim(sanitary_notes)) BETWEEN 20 AND 1000
            AND btrim(sanitary_notes) ~ '([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+'
            AND evidence_photo_url IS NOT NULL
            AND char_length(btrim(evidence_photo_url)) BETWEEN 5 AND 255
            AND (
                (
                    withdrawn_units_count = 0
                    AND empty_stock_confirmed = TRUE
                    AND disposal_method = 'NOT_APPLICABLE_EMPTY'
                    AND estimated_loss_eur = 0.00
                )
                OR (
                    withdrawn_units_count > 0
                    AND empty_stock_confirmed = FALSE
                    AND disposal_method IN (
                        'ON_SITE_ORGANIC_SEALED',
                        'RETURN_TO_CENTRAL_BIOHAZARD',
                        'AUTHORIZED_WASTE_MANAGER'
                    )
                    AND estimated_loss_eur = ROUND(withdrawn_units_count * unit_cost_snapshot_eur, 2)
                )
            )
        )
    ),
    CONSTRAINT chk_batch_recall_van_targets_order_resolved_coherence CHECK (
        status <> 'RESOLVED'
        OR target_type <> 'LOADING_ORDER_ITEM'
        OR (
            disposal_method = 'ORDER_LINE_BLOCKED_CANCELLED'
            AND withdrawn_units_count = 0
            AND estimated_loss_eur = 0.00
            AND registered_by IS NOT NULL
            AND resolved_at IS NOT NULL
        )
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_batch_recall_van_target_stock
    ON batch_recall_van_targets (campaign_id, van_stock_id)
    WHERE van_stock_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_batch_recall_van_target_order_item
    ON batch_recall_van_targets (campaign_id, loading_order_item_id)
    WHERE loading_order_item_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_batch_recall_van_targets_campaign_status
    ON batch_recall_van_targets (campaign_id, status);

CREATE INDEX IF NOT EXISTS idx_batch_recall_van_targets_restocker_status
    ON batch_recall_van_targets (restocker_id, status);

CREATE OR REPLACE TRIGGER trg_no_delete_batch_recall_van_targets
    BEFORE DELETE ON batch_recall_van_targets
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_batch_recall_van_targets
    BEFORE UPDATE ON batch_recall_van_targets
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Art. III.3 · inmutabilidad por etapas de la campaña (RF-01.2.1)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION enforce_batch_recall_campaign_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.status IN ('CLOSED', 'CANCELLED') AND NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'ART_III_3_BATCH_RECALL_CAMPAIGN_TERMINAL: La campaña % está en estado terminal y no puede reabrirse.', OLD.recall_code
            USING ERRCODE = '45000';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.recall_code IS DISTINCT FROM OLD.recall_code
       OR NEW.product_id IS DISTINCT FROM OLD.product_id
       OR NEW.product_sku_snapshot IS DISTINCT FROM OLD.product_sku_snapshot
       OR NEW.product_name_snapshot IS DISTINCT FROM OLD.product_name_snapshot
       OR NEW.batch_code IS DISTINCT FROM OLD.batch_code
       OR NEW.unit_cost_snapshot_eur IS DISTINCT FROM OLD.unit_cost_snapshot_eur
       OR NEW.alert_reason IS DISTINCT FROM OLD.alert_reason
       OR NEW.supplier_reference IS DISTINCT FROM OLD.supplier_reference
       OR NEW.external_authority_ref IS DISTINCT FROM OLD.external_authority_ref
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'ART_III_3_BATCH_RECALL_CAMPAIGN_IMMUTABLE: Los datos de identidad de la campaña % son inmutables tras el alta.', OLD.recall_code
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_immutable_batch_recall_campaigns
    BEFORE UPDATE ON batch_recall_campaigns
    FOR EACH ROW EXECUTE FUNCTION enforce_batch_recall_campaign_immutability();


-- -----------------------------------------------------------------------------
-- Art. III.3 / QA-4 · inmutabilidad del objetivo en máquina (RF-01.2.2)
-- -----------------------------------------------------------------------------
-- La única escritura admitida sobre una fila `'RESOLVED'` es el ajuste contable
-- de `estimated_loss_eur` (y su `updated_at`), y solo cuando la fila declaró
-- unidades desechadas. Es la sincronización mono-campaña desde el Acta M29.
CREATE OR REPLACE FUNCTION enforce_batch_recall_machine_target_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.status = 'RELEASED_ON_CANCEL' THEN
        RAISE EXCEPTION 'ART_III_3_BATCH_RECALL_TARGET_IMMUTABLE: El objetivo liberado de la máquina % no admite escrituras.', OLD.machine_code_snapshot
            USING ERRCODE = '45000';
    END IF;

    IF NEW.campaign_id IS DISTINCT FROM OLD.campaign_id
       OR NEW.machine_id IS DISTINCT FROM OLD.machine_id
       OR NEW.machine_code_snapshot IS DISTINCT FROM OLD.machine_code_snapshot
       OR NEW.location_id_snapshot IS DISTINCT FROM OLD.location_id_snapshot
       OR NEW.location_name_snapshot IS DISTINCT FROM OLD.location_name_snapshot
       OR NEW.target_origin IS DISTINCT FROM OLD.target_origin
       OR NEW.detected_slot_codes_json IS DISTINCT FROM OLD.detected_slot_codes_json
       OR NEW.estimated_affected_units IS DISTINCT FROM OLD.estimated_affected_units
       OR NEW.pre_recall_sanitary_status IS DISTINCT FROM OLD.pre_recall_sanitary_status
       OR NEW.quarantine_applied_by_recall IS DISTINCT FROM OLD.quarantine_applied_by_recall
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'ART_III_3_BATCH_RECALL_TARGET_IMMUTABLE: Los metadatos del objetivo de la máquina % son inmutables tras el alta.', OLD.machine_code_snapshot
            USING ERRCODE = '45000';
    END IF;

    IF OLD.status = 'RESOLVED' THEN
        IF OLD.discarded_units_count IS NULL OR OLD.discarded_units_count <= 0 THEN
            RAISE EXCEPTION 'ART_III_3_BATCH_RECALL_TARGET_IMMUTABLE: El objetivo resuelto de la máquina % no admite ajustes sin unidades desechadas.', OLD.machine_code_snapshot
                USING ERRCODE = '45000';
        END IF;

        IF NEW.status IS DISTINCT FROM OLD.status
           OR NEW.spoilage_record_id IS DISTINCT FROM OLD.spoilage_record_id
           OR NEW.discarded_units_count IS DISTINCT FROM OLD.discarded_units_count
           OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by
           OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at THEN
            RAISE EXCEPTION 'ART_III_3_BATCH_RECALL_TARGET_IMMUTABLE: El objetivo resuelto de la máquina % solo admite el ajuste de estimated_loss_eur.', OLD.machine_code_snapshot
                USING ERRCODE = '45000';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_immutable_batch_recall_machine_targets
    BEFORE UPDATE ON batch_recall_machine_targets
    FOR EACH ROW EXECUTE FUNCTION enforce_batch_recall_machine_target_immutability();


-- -----------------------------------------------------------------------------
-- Art. III.3 · inmutabilidad del objetivo en furgoneta (RF-01.2.3)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION enforce_batch_recall_van_target_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.status IN ('RESOLVED', 'RELEASED_ON_CANCEL') THEN
        RAISE EXCEPTION 'ART_III_3_BATCH_RECALL_VAN_TARGET_IMMUTABLE: El objetivo de furgoneta del reponedor % está cerrado y no admite escrituras.', OLD.restocker_name_snapshot
            USING ERRCODE = '45000';
    END IF;

    IF NEW.campaign_id IS DISTINCT FROM OLD.campaign_id
       OR NEW.target_type IS DISTINCT FROM OLD.target_type
       OR NEW.restocker_id IS DISTINCT FROM OLD.restocker_id
       OR NEW.restocker_name_snapshot IS DISTINCT FROM OLD.restocker_name_snapshot
       OR NEW.van_stock_id IS DISTINCT FROM OLD.van_stock_id
       OR NEW.loading_order_id IS DISTINCT FROM OLD.loading_order_id
       OR NEW.loading_order_item_id IS DISTINCT FROM OLD.loading_order_item_id
       OR NEW.loading_order_code_snapshot IS DISTINCT FROM OLD.loading_order_code_snapshot
       OR NEW.detected_qty IS DISTINCT FROM OLD.detected_qty
       OR NEW.unit_cost_snapshot_eur IS DISTINCT FROM OLD.unit_cost_snapshot_eur
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'ART_III_3_BATCH_RECALL_VAN_TARGET_IMMUTABLE: Los metadatos del objetivo de furgoneta del reponedor % son inmutables tras el alta.', OLD.restocker_name_snapshot
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_immutable_batch_recall_van_targets
    BEFORE UPDATE ON batch_recall_van_targets
    FOR EACH ROW EXECUTE FUNCTION enforce_batch_recall_van_target_immutability();


-- -----------------------------------------------------------------------------
-- Art. II / RF-01.2.4 · bloqueo permanente de lote en M34 (visita in situ)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION enforce_no_recalled_batch_in_restock_visit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.qty_added > 0 AND EXISTS (
        SELECT 1
          FROM batch_recall_campaigns c
         WHERE c.product_id = NEW.product_id
           AND c.batch_code = NEW.loaded_batch_code
           AND c.status IN ('ACTIVE', 'CLOSED')
    ) THEN
        RAISE EXCEPTION 'RECALLED_BATCH_FORBIDDEN: El lote % del producto % está bloqueado por una retirada sanitaria y no puede cargarse en la visita in situ.', NEW.loaded_batch_code, NEW.product_id
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_no_recalled_batch_in_restock_visit
    BEFORE INSERT ON machine_restock_visit_items
    FOR EACH ROW EXECUTE FUNCTION enforce_no_recalled_batch_in_restock_visit();


-- -----------------------------------------------------------------------------
-- Art. II / Q2 / QA-5 · bloqueo permanente de lote en M33 (orden de carga)
-- -----------------------------------------------------------------------------
-- La misma función atiende las dos tablas: la cabecera no puede entrar en
-- `DISPATCHED`/`CONFIRMED_BY_RESTOCKER` con una línea activa de lote bloqueado, y
-- la línea no puede alta ni reactivarse con cantidad servida. La baja lógica con
-- `dispatched_qty = 0` sí pasa: es la depuración puntual `Q2=A`.
CREATE OR REPLACE FUNCTION enforce_no_recalled_batch_in_loading_order()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_order_status product_loading_order_status;
BEGIN
    IF TG_TABLE_NAME = 'product_loading_orders' THEN
        IF NEW.status IN ('DISPATCHED', 'CONFIRMED_BY_RESTOCKER') AND EXISTS (
            SELECT 1
              FROM product_loading_order_items i
              INNER JOIN batch_recall_campaigns c
                      ON c.product_id = i.product_id
                     AND c.batch_code = i.batch_code
             WHERE i.order_id = NEW.id
               AND i.is_active = TRUE
               AND COALESCE(i.dispatched_qty, i.requested_qty) > 0
               AND c.status IN ('ACTIVE', 'CLOSED')
        ) THEN
            RAISE EXCEPTION 'RECALLED_BATCH_FORBIDDEN: La orden % contiene una línea de lote bloqueado por una retirada sanitaria.', NEW.order_code
                USING ERRCODE = '45000';
        END IF;

        RETURN NEW;
    END IF;

    IF NEW.is_active = TRUE AND COALESCE(NEW.dispatched_qty, NEW.requested_qty) > 0 THEN
        SELECT o.status
          INTO v_order_status
          FROM product_loading_orders o
         WHERE o.id = NEW.order_id;

        IF v_order_status IS DISTINCT FROM 'CANCELLED' AND EXISTS (
            SELECT 1
              FROM batch_recall_campaigns c
             WHERE c.product_id = NEW.product_id
               AND c.batch_code = NEW.batch_code
               AND c.status IN ('ACTIVE', 'CLOSED')
        ) THEN
            RAISE EXCEPTION 'RECALLED_BATCH_FORBIDDEN: La línea del producto % y lote % está bloqueada por una retirada sanitaria.', NEW.product_id, NEW.batch_code
                USING ERRCODE = '45000';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_no_recalled_batch_in_loading_order_item
    BEFORE INSERT OR UPDATE ON product_loading_order_items
    FOR EACH ROW EXECUTE FUNCTION enforce_no_recalled_batch_in_loading_order();

CREATE OR REPLACE TRIGGER trg_enforce_no_recalled_batch_in_loading_order
    BEFORE UPDATE ON product_loading_orders
    FOR EACH ROW EXECUTE FUNCTION enforce_no_recalled_batch_in_loading_order();


-- -----------------------------------------------------------------------------
-- Art. II · bloqueo permanente de lote en el stock de furgoneta
-- -----------------------------------------------------------------------------
-- Se permite decrementar y poner a cero (la propia retirada); se prohíbe
-- cualquier alta o incremento de un lote bloqueado.
CREATE OR REPLACE FUNCTION enforce_no_recalled_batch_increase_in_van()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.quantity_available <= OLD.quantity_available THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' AND NEW.quantity_available <= 0 THEN
        RETURN NEW;
    END IF;

    IF EXISTS (
        SELECT 1
          FROM batch_recall_campaigns c
         WHERE c.product_id = NEW.product_id
           AND c.batch_code = NEW.batch_code
           AND c.status IN ('ACTIVE', 'CLOSED')
    ) THEN
        RAISE EXCEPTION 'RECALLED_BATCH_FORBIDDEN: El lote % del producto % está bloqueado por una retirada sanitaria y no puede incrementarse en la furgoneta.', NEW.batch_code, NEW.product_id
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_no_recalled_batch_increase_in_van
    BEFORE INSERT OR UPDATE ON restocker_van_product_stocks
    FOR EACH ROW EXECUTE FUNCTION enforce_no_recalled_batch_increase_in_van();


-- -----------------------------------------------------------------------------
-- Índice de radar del doble impacto (RF-02.1)
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_machine_restock_visit_items_slot_batch
    ON machine_restock_visit_items (slot_id, product_id, loaded_batch_code)
    WHERE loaded_batch_code IS NOT NULL;
