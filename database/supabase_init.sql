-- =============================================================================
-- VendGuard · DDL canónico del motor nuevo · COMPLETO (41 tablas)
-- PostgreSQL 15+ (certificado contra PostgreSQL 16.15 en deploy/local/postgres/)
-- Fichero: database/supabase_init.sql
-- Módulo: 12-hybrid-supabase-migration · T-HYBRID-01 (tablas 1-10) y T-HYBRID-02 (tablas 11-20)
-- =============================================================================
--
-- QUÉ ES ESTE FICHERO
--   La creación del esquema relacional del motor nuevo: extensiones, los tipos
--   `ENUM` del dominio con su tabla de correspondencia, las funciones canónicas
--   de blindaje y **las 36 tablas** con sus claves, restricciones, índices y
--   disparadores. La Parte 1 (§4) cubre `locations`, `machines`, `users`,
--   `incidents`, `incident_history`, `incident_comments`, `audit_log`,
--   `route_settings`, `preventive_settings` y `preventive_orders`; la Parte 2
--   (§5) cubre `preventive_order_items`, `sanitary_certificates`, `spare_parts`,
--   `spare_part_compatibilities`, `spare_part_requests`, `incident_replaced_parts`,
--   `refund_requests`, `unclaimed_cash_findings`, `sanitary_sweep_passes` y
--   `sanitary_sweep_contentions`. La Parte 3 (§6) declara las tres tablas
--   territoriales del módulo 17: `operational_zones`,
--   `operational_zone_postal_codes` y `technician_zone_assignments`; la Parte 4
--   (§7) las tablas 26 a 30: `technician_van_stocks` (M18),
--   `incident_service_sheets` (M19), `incident_satisfaction_surveys` (M20),
--   `technician_absences` (M21), `technician_shifts` (M21) y
--   `technician_shift_logs` (M22), más las tablas 32 y 33 del Módulo 23
--   (`van_restock_orders` y `van_restock_order_items`) y la Tabla 34 del
--   Módulo 24 (`offline_sync_mutations`) y, cerrando el catálogo, las tablas
--   35 y 36 del Módulo 25 (`root_causes` y `standard_solutions`).
--
-- CONTRATO QUE LO RIGE (no al revés)
--   specs/technical/schema_correspondence_contract.md. Este DDL se escribe
--   *conforme* a él: qué debe corresponder uno a uno con el esquema MariaDB
--   (§2), el mapeo de tipos autorizado (§3), las diferencias aceptadas por
--   diseño D-1 a D-10 (§4) y las adiciones declaradas A-1 a A-5 (§5). Ningún
--   elemento de este fichero queda fuera de ese contrato; si apareciera una
--   divergencia inevitable se enmienda primero el contrato, nunca el DDL en
--   silencio (AGENTS.md §5.5, Constitución Art. I).
--
--   La fuente del inventario local NO son los ficheros .sql sino el catálogo
--   vivo (`information_schema` del esquema MariaDB desplegado), que es lo que
--   la suite de correspondencia vuelve a leer para detectar deriva.
--
-- IDEMPOTENCIA Y NO DESTRUCTIVIDAD (deliberadas)
--   Todo se declara con `IF NOT EXISTS`, tipos encapsulados en un bloque que
--   tolera el objeto duplicado, y funciones y disparadores con
--   `CREATE OR REPLACE`. Dos consecuencias buscadas:
--     1. Aplicarlo dos veces no hace nada la segunda vez, así que el arranque
--        del contenedor (bin/init_cloud_db.php) puede invocarlo en cada pasada.
--     2. **No borra nada**: este fichero no contiene un solo `DROP`. La
--        variante MariaDB del arranque (`database/cloud_init.sql`) sí recrea
--        sus tablas, y precisamente por eso el esquema desplegado se quedó
--        congelado en su creación inicial y el incidente del 2026-10-03 pasó
--        inadvertido. La convergencia de un esquema ya existente no se hace
--        recreando: se hace aplicando `database/supabase_migrations/`
--        (T-HYBRID-23) sobre este DDL base.
--   Corolario operativo: `CREATE TABLE IF NOT EXISTS` no añade columnas ni
--   restricciones a una tabla que ya existe. La deriva se corrige con una
--   migración, no editando la línea de la tabla.
--
-- QUÉ NO VA AQUÍ
--   · Las semillas maestras → `database/supabase_seeds.sql` (T-HYBRID-03).
--   · Las migraciones incrementales → `database/supabase_migrations/` (T-HYBRID-23).
--   · `pg_cron` y `pg_net` → SOLO en el DDL de la variante de orquestador interno
--     admitida en T-HYBRID-04, y siempre con la credencial leída de un almacén de
--     secretos del proveedor. El orquestador canónico del barrido sanitario es el
--     reloj del contenedor (`deploy/cron/vendguard-sanitary-sweep`), el motor
--     local de la categoría de certificación no ofrece esas extensiones y el
--     reloj canónico no las necesita: escribirlas aquí de forma incondicional
--     haría fallar el DDL justo en el motor donde se certifica (plan §8).
--   · La señal de purga del arnés. La declara el limpiador compartido de pruebas
--     con un único ayudante consciente del driver —`set_config('vendguard.purge',
--     'on', false)`— y **jamás la aplicación** (T-HYBRID-12 y T-HYBRID-26).
--
-- =============================================================================


-- =============================================================================
-- SECCIÓN 1 · Extensiones
-- =============================================================================
-- `uuid-ossp` (uuid_generate_v4) y `pgcrypto` (digest y cifrado) son las dos que
-- el motor nuevo necesita y ambas son de confianza en el motor local, de modo
-- que el propietario de la base puede instalarlas sin privilegios de
-- superusuario (política S-5: la categoría corre con un rol de aplicación).
-- `IF NOT EXISTS` las hace idempotentes y evita que un reintento del arranque
-- falle por «extension already exists».

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
-- `btree_gist` permite combinar la igualdad de `technician_id` con el rango
-- temporal de la constraint de exclusión de ausencias (Módulo 21). Es una
-- extensión contrib de confianza, como las dos anteriores.
CREATE EXTENSION IF NOT EXISTS btree_gist;


-- =============================================================================
-- SECCIÓN 2 · Tipos `ENUM` del dominio
-- =============================================================================
-- Regla del contrato (§2.6): cada columna `ENUM` del esquema local tiene en el
-- motor nuevo el **mismo conjunto de miembros**, sin añadir, quitar ni alterar
-- la ortografía. No se usa `VARCHAR` + `CHECK`: el conjunto se conserva en el
-- motor. El orden se declara idéntico al local como buena práctica, aunque la
-- suite certifica el conjunto, no el ordinal.
--
-- Los conjuntos NO se unifican por parecido. `machines.machine_type` y
-- `preventive_settings.machine_type` tienen los mismos cinco miembros en
-- distinto orden y son dos tipos distintos a propósito: unificarlos alteraría
-- el ordinal, que en el motor local sí importa para las comparaciones.
--
-- -----------------------------------------------------------------------------
-- TABLA DE CORRESPONDENCIA DE LOS CONJUNTOS `ENUM` DEL DOMINIO
-- (las 25 del baseline, los 2 tipos del Módulo 32 —#26 `vending_product_category`
--  y #27 `vending_product_unit_type`— y los 3 del Módulo 33 —#28
--  `product_loading_order_status`, #29 `product_loading_demand_mode` y #30
--  `product_loading_item_reason`—, declarados al final de esta sección)
-- -----------------------------------------------------------------------------
-- | # | Tipo nativo en PostgreSQL         | Conjunto local (mismo orden)                                  | Columna(s) local(es)                                                             | Declarado en  |
-- |--:|:----------------------------------|:--------------------------------------------------------------|:---------------------------------------------------------------------------------|:--------------|
-- |  1| approval_decision                 | ('APPROVED','REJECTED')                                       | refund_requests.coordinator_decision                                            | Parte 2       |
-- |  2| conformity_verdict                | ('CONFORME','CONFORME_CON_OBSERVACIONES')                     | sanitary_certificates.result                                                     | Parte 2       |
-- |  3| inspection_result                 | ('CONFORME','CONFORME_CON_OBSERVACIONES','NO_CONFORME',       | preventive_orders.result                                                         | Parte 1       |
-- |   |                                   |  'NO_EVALUABLE_POR_CAUSA_EXTERNA')                            |                                                                                  |               |
-- |  4| user_role                         | ('COORDINATOR','TECHNICIAN','RESTOCKER')                      | users.role                                                                       | Parte 1       |
-- |  5| part_destination                  | ('DESGUACE','TALLER')                                         | incident_replaced_parts.old_part_destination                                     | Parte 2       |
-- |  6| compensation_method               | ('EN_MANO_SEDE','BIZUM','TRANSFERENCIA_BANCARIA')             | refund_requests.compensation_method                                              | Parte 2       |
-- |  7| technician_finding                | ('FOUND_PHYSICAL','CONFIRMED_NO_CASH','UNVERIFIED_NO_CASH')   | refund_requests.technician_finding                                               | Parte 2       |
-- |  8| machine_type                      | ('HOT_DRINKS','COLD_DRINKS','SNACKS','PERISHABLE_FOOD',       | machines.machine_type, incidents.machine_type_snapshot                           | Parte 1       |
-- |   |                                   |  'COMBO')                                                     |                                                                                  |               |
-- |  9| spare_part_category               | ('HYDRAULIC','THERMAL','ELECTRONIC','MECHANICAL',             | spare_parts.category                                                             | Parte 2       |
-- |   |                                   |  'PAYMENT_SYSTEM','CONSUMABLE','OTHER')                       |                                                                                  |               |
-- | 10| intervention_type                 | ('INCIDENT','PREVENTIVE')                                     | incident_replaced_parts.intervention_type                                        | Parte 2       |
-- | 11| cash_custody_action               | ('LEFT_AT_RECEPTION','HELD_FOR_CENTRAL')                      | refund_requests.cash_custody_action                                              | Parte 2       |
-- | 12| urgency_level                     | ('LOW','MEDIUM','HIGH','CRITICAL')                            | incidents.urgency                                                                | Parte 1       |
-- | 13| sanitary_status                   | ('OK','ATTENTION_REQUIRED','EXPIRED','QUARANTINE',            | machines.sanitary_status                                                         | Parte 1       |
-- |   |                                   |  'SEASONAL_PAUSE')                                            |                                                                                  |               |
-- | 14| item_check_status                 | ('PASS','WARN','FAIL','NOT_APPLICABLE')                       | preventive_order_items.status                                                    | Parte 2       |
-- | 15| request_status                    | ('PENDING','ATTENDED','CANCELLED')                            | spare_part_requests.status                                                       | Parte 2       |
-- | 16| preventive_order_status           | ('PENDING_ASSIGNMENT','SCHEDULED','IN_INSPECTION','COMPLETED',| preventive_orders.status                                                         | Parte 1       |
-- |   |                                   |  'EXPIRED','CANCELLED')                                       |                                                                                  |               |
-- | 17| refund_status                     | ('PENDING_INSPECTION','DEPOSITED_AT_RECEPTION',               | refund_requests.status                                                           | Parte 2       |
-- |   |                                   |  'VERIFIED_PENDING_PAYMENT','REQUIRES_COORDINATOR_APPROVAL',   |                                                                                  |               |
-- |   |                                   |  'PENDING_CONTACT','PAID_DIGITAL','REFUNDED_IN_HAND','REJECTED')|                                                                                |               |
-- | 18| preventive_machine_type           | ('PERISHABLE_FOOD','HOT_DRINKS','COLD_DRINKS','SNACKS','COMBO')| preventive_settings.machine_type                                                | Parte 1       |
-- | 19| incident_status                   | ('REGISTERED','ASSIGNED','IN_PROGRESS','PENDING_PARTS',       | incidents.status                                                                 | Parte 1       |
-- |   |                                   |  'PENDING_INFO','RESOLVED','REOPENED','CLOSED','CANCELLED')   |                                                                                  |               |
-- | 20| comment_author_type               | ('REPORTER','TECHNICIAN','COORDINATOR','SYSTEM')              | incident_comments.author_type                                                    | Parte 1       |
-- | 21| preventive_order_type             | ('ROUTINE','REINSPECTION','MANUAL_EXTRA','USAGE_WEAR')        | preventive_orders.order_type                                                     | Parte 1       |
-- | 22| incident_category                 | ('TEMPERATURE_COLD','PAYMENT_SYSTEM','PRODUCT_JAM',           | incidents.category                                                               | Parte 1       |
-- |   |                                   |  'ELECTRICAL_OFF','OTHER')                                    |                                                                                  |               |
-- | 23| audit_entity_type                 | ('TICKET','MACHINE','LOCATION','USER','PREVENTIVE_ORDER',     | audit_log.entity_type                                                            | Parte 1       |
-- |   |                                   |  'SANITARY_CERTIFICATE','REFUND_REQUEST','UNCLAIMED_CASH_FINDING',|                                                                                  |               |
-- |   |                                   |  'NOTIFICATION_OUTBOX','NOTIFICATION_CHANNEL_SETTING',       |                                                                                  |               |
-- |   |                                   |  'OPERATIONAL_ZONE','TECHNICIAN_ZONE',                       |                                                                                  |               |
-- |   |                                   |  'TECHNICIAN_VAN_STOCK','VAN_RESTOCK_ORDER',                 |
--   |                                   |  'RESTOCKER_ZONE')                                            |                                                                                  |               |
-- | 24| certificate_status                | ('VALID','SUSPENDED','REVOKED')                              | sanitary_certificates.status                                                     | Parte 2       |
-- | 25| sla_tier                          | ('STANDARD','PRIORITY_CORPORATE',                            | locations.sla_tier, incidents.sla_tier_snapshot                                  | Parte 1       |
-- |   |                                   |  'CRITICAL_INFRASTRUCTURE_24_7')                              |                                                                                  |               |
--
-- Reparto del trabajo: 13 conjuntos (15 columnas) se declaran en la Parte 1 y los
-- 12 restantes en la Parte 2, y los 25 están materializados en este mismo fichero.
--
-- Módulo 40 · tipos nativos #56–#61: el catálogo completo asciende a 61 tipos. Se
-- declaran en el bloque siguiente junto al resto de tipos del motor y sostienen
-- las Tablas 55–58 (lecturas, etapas de desgaste, dictamen y reseteo).
--
-- -----------------------------------------------------------------------------
-- MOTIVO DEL BLOQUE `DO`: PostgreSQL no tiene `CREATE TYPE IF NOT EXISTS`
-- -----------------------------------------------------------------------------
-- Se encapsula cada creación y se tolera `duplicate_object`, que es la forma de
-- que el fichero sea reejecutable sin `DROP TYPE` (borrar el tipo obligaría a
-- borrar antes las tablas que lo usan). El resto de errores se propaga: un
-- bloque que se lo tragara todo escondería una definición mal escrita.

-- Módulo 32 · tipos nativos #26 y #27 del catálogo comercial (RF-01.1, QA 1).
-- `vending_product_category` clasifica la referencia y `vending_product_unit_type`
-- fija cómo se carga y se cuenta (unidad, gramos de tolva o tira de consumible).
DO $do$
BEGIN
    CREATE TYPE vending_product_category AS ENUM (
        'COLD_DRINK',
        'SNACK',
        'PERISHABLE_FOOD',
        'HOT_BEVERAGE_INGREDIENT',
        'CUP_STIRRER_CONSUMABLE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE vending_product_unit_type AS ENUM (
        'UNIT',
        'GRAMS',
        'SLEEVE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- Módulo 33 · tipos nativos #28, #29 y #30 de la carga de furgoneta (QA 4).
-- `product_loading_order_status` fija el ciclo de vida de la orden,
-- `product_loading_demand_mode` el criterio con el que se calcula la demanda
-- matutina y `product_loading_item_reason` por qué una referencia entró en la
-- Hoja de Picking. Los tres se declaran aquí y los consumen las Tablas 44 a 46.
DO $do$
BEGIN
    CREATE TYPE product_loading_order_status AS ENUM (
        'PENDING_PICKING',
        'DISPATCHED',
        'CONFIRMED_BY_RESTOCKER',
        'RECONCILED_AT_CLOSE',
        'CANCELLED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE product_loading_demand_mode AS ENUM (
        'ALERTS_ONLY',
        'ALL_GAPS',
        -- Módulo 37 · la propuesta se ciñe a la ruta efectiva del día (D5, QA-5).
        'TODAY_ROUTE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE product_loading_item_reason AS ENUM (
        'STOCKOUT_ALERT',
        'LOW_STOCK_ALERT',
        'ROUTE_GAP_FILL',
        'MANUAL_ADDITION'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- Módulo 35 · tipo nativo #42 del ciclo de custodia de la bolsa precintada
-- (RF-01.1, D4): sellada en ruta, recibida en cámara, arqueada conforme o
-- marcada con descuadre justificado.
DO $do$
BEGIN
    CREATE TYPE cash_collection_status AS ENUM (
        'SEALED_IN_ROUTE',
        'DELIVERED_TO_VAULT',
        'RECONCILED_OK',
        'DISCREPANCY_FLAGGED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- Módulo 37 · tipos nativos #45 a #50 del planificador de rutas de carga
-- (RF-01.1, RF-02.1, D6, QA-4): la cadencia periódica, la franja de acceso, la
-- naturaleza y el ciclo de vida de la excepción diaria y sus dos catálogos de
-- causas tipificadas (omisión y desvío puntual).
DO $do$
BEGIN
    CREATE TYPE restock_cadence_type AS ENUM (
        'DAILY',
        'MON_WED_FRI',
        'TUE_THU',
        'WEEKLY',
        'BIWEEKLY'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE restock_time_window AS ENUM (
        'MORNING',
        'MIDDAY',
        'AFTERNOON',
        'ANY'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE restock_override_type AS ENUM (
        'SKIPPED',
        'REASSIGNED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE restock_override_status AS ENUM (
        'ACTIVE',
        'SUPERSEDED',
        'REVOKED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE restock_skip_reason_code AS ENUM (
        'LOCATION_CLOSED',
        'NO_KEY_OR_ACCESS',
        'LOCAL_HOLIDAY',
        'FLEET_CAPACITY_SHORTAGE',
        'OTHER_OPERATIONAL'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE restock_reassignment_reason_code AS ENUM (
        'ZONE_UNCOVERED',
        'LOAD_BALANCING',
        'FEFO_RESCUE',
        'OTHER_REASSIGNMENT'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- Módulo 39 · tipos nativos #51 a #55 de la auditoría local EVA-DTS (RF-01.1,
-- QA-4): el ciclo de vida del volcado, su puerta de entrada, el resultado del
-- emparejamiento `PA1` contra el planograma y la clasificación fija de los
-- eventos `EA1`/`EA2` con su severidad.
DO $do$
BEGIN
    CREATE TYPE dex_audit_status AS ENUM (
        'ACTIVE',
        'VOIDED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE dex_import_source AS ENUM (
        'RESTOCKER_ROUTE',
        'TECHNICIAN_ROUTE',
        'COORDINATOR_CONSOLE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE dex_selection_match_status AS ENUM (
        'EXACT_MATCH',
        'LEADING_ZERO_MATCH',
        'AMBIGUOUS',
        'UNMAPPED',
        'HOT_DRINKS_SELECTION'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE dex_event_category AS ENUM (
        'THERMAL_REFRIGERATION',
        'PAYMENT_MDB',
        'MECHANICAL_VEND',
        'POWER_CONTROLLER',
        'OTHER'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE dex_event_severity AS ENUM (
        'CRITICAL',
        'WARNING',
        'INFO'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- Módulo 40 · tipos nativos #56–#61 del mantenimiento por desgaste (RF-01.1).
-- `usage_reading_delta_source` incorpora `'UNAVAILABLE'` (QA-3) para el retroceso
-- `.dex` sin `va1_reset_vend_units` y `usage_wear_item_outcome` incorpora
-- `'RESOLVED_EXTERNALLY'` (QA-4) para el componente que Coordinación reseteó
-- antes de iniciar la orden. `usage_reading_status` sostiene la anulación lógica
-- por etapas del Art. III.3 (QA-2).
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

-- Módulo 41 · tipos nativos #62–#67 de la retirada sanitaria de lotes (RF-01.1).
-- La campaña, el origen del objetivo, sus estados por etapa, el tipo de objetivo
-- en furgoneta u orden y el método de destrucción forman un catálogo cerrado
-- (Art. IV): cualquier valor futuro se declara aquí y en la migración 038.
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

-- Módulo 34 · tipo nativo #31 del estado final de la visita in situ (RF-01.2).
-- Solo hay dos desenlaces posibles: la visita se completa con producto cargado o
-- se aborta porque la cabina superó el techo sanitario del Art. II.
DO $do$
BEGIN
    CREATE TYPE restock_visit_status AS ENUM (
        'COMPLETED',
        'ABORTED_THERMAL_BREACH'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    -- `RESTOCKER` (Módulo 31): el cuarto actor operativo del sistema, el
    -- Cargador/Reponedor de Ruta, con permisos segregados del técnico SAT
    -- (RF-01.1). El orden se añade al final para no alterar el ordinal de los dos
    -- roles históricos.
    CREATE TYPE user_role AS ENUM ('COORDINATOR', 'TECHNICIAN', 'RESTOCKER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE machine_type AS ENUM ('HOT_DRINKS', 'COLD_DRINKS', 'SNACKS', 'PERISHABLE_FOOD', 'COMBO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE preventive_machine_type AS ENUM ('PERISHABLE_FOOD', 'HOT_DRINKS', 'COLD_DRINKS', 'SNACKS', 'COMBO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE urgency_level AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- Módulo 30 · perfil contractual de la sede y del expediente (25.º tipo nativo).
-- El objetivo se obtiene de la matriz RF-01 y el techo de 240 min del Art. II se
-- aplica en el dominio y en el backfill, no como un cuarto valor del tipo.
DO $do$
BEGIN
    CREATE TYPE sla_tier AS ENUM ('STANDARD', 'PRIORITY_CORPORATE', 'CRITICAL_INFRASTRUCTURE_24_7');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    -- THERMAL_BREAKDOWN is the functional label for the thermal incident;
    -- incidents.category persists the canonical enum value TEMPERATURE_COLD.
    -- There is no breakdown_type column in incidents.
    CREATE TYPE incident_category AS ENUM ('TEMPERATURE_COLD', 'PAYMENT_SYSTEM', 'PRODUCT_JAM', 'ELECTRICAL_OFF', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE incident_status AS ENUM (
        'REGISTERED', 'ASSIGNED', 'IN_PROGRESS', 'PENDING_PARTS',
        'PENDING_INFO', 'RESOLVED', 'REOPENED', 'CLOSED', 'CANCELLED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- ---- Tipos de la avería oportunista in situ (Módulo 16) ---------------------
-- Una base preexistente los recibe por la migración 005; aquí se declaran para
-- que una base creada en limpio tenga exactamente la misma forma.

DO $do$
BEGIN
    CREATE TYPE opportunistic_mode AS ENUM ('NEW', 'ASSUMED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE opportunistic_origin_reason AS ENUM (
        'SITE_VERBAL_NOTICE', 'TECHNICIAN_DETECTION',
        'EXISTING_TICKET_CLAIM', 'WARRANTY_REOPEN_IN_SITU'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE sanitary_status AS ENUM ('OK', 'ATTENTION_REQUIRED', 'EXPIRED', 'QUARANTINE', 'SEASONAL_PAUSE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE comment_author_type AS ENUM ('REPORTER', 'TECHNICIAN', 'COORDINATOR', 'SYSTEM', 'RESTOCKER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- Módulo 36 · tipos nativos #43 y #44 de la sinergia reponedor ↔ SAT (D1, D2,
-- QA-AMB-01). El nivel de despacho vive en el expediente único y el subtipo de
-- Nivel 1 solo lo sella la pre-clasificación de avisos leves.
DO $do$
BEGIN
    CREATE TYPE incident_dispatch_level AS ENUM (
        'L1_RESTOCKER',
        'L2_SAT'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE level1_issue_type AS ENUM (
        'STOCKOUT_EMPTY_SLOT',
        'MISSING_CONSUMABLES',
        'EMPTY_CHANGE_TUBES',
        'MINOR_SPIRAL_JAM'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE audit_entity_type AS ENUM (
        'TICKET', 'MACHINE', 'LOCATION', 'USER', 'PREVENTIVE_ORDER',
        'SANITARY_CERTIFICATE', 'REFUND_REQUEST', 'UNCLAIMED_CASH_FINDING',
        'NOTIFICATION_OUTBOX', 'NOTIFICATION_CHANNEL_SETTING',
        -- Entidades territoriales del Módulo 17 (Resolución QA 11): la zona
        -- operativa y su cuadrante técnico se auditan con tipo propio para que
        -- el rastro no se confunda con la sede ni con el usuario.
        'OPERATIONAL_ZONE', 'TECHNICIAN_ZONE',
        -- Saldo de furgoneta del Módulo 18 (RF-05.1): el ajuste de stock se
        -- audita con tipo propio, no como edición del repuesto ni del técnico.
        'TECHNICIAN_VAN_STOCK',
        -- Orden de carga del Módulo 23 (RF-01 a RF-05): su ciclo de vida se
        -- audita con tipo propio para no confundirlo con el saldo del vehículo.
        'VAN_RESTOCK_ORDER',
        -- Gobierno del catálogo de causas raíz (Módulo 25): cada alta, edición,
        -- cambio de predeterminada o baja lógica se registra contra esta entidad,
        -- no contra la avería que se clasifica con ella.
        -- Cuadrante de carga del Módulo 31 (QA 1): la vinculación reponedor ↔ zona
        -- se audita con entidad propia, no como edición de la zona ni del usuario.
        'ROOT_CAUSE_TAXONOMY', 'RESTOCKER_ZONE',
        -- Catálogo comercial y planograma del Módulo 32 (C3): el alta, la baja
        -- lógica y la edición del producto se auditan contra su propia entidad,
        -- y el guardado de carriles contra la suya, no contra la máquina.
        'VENDING_PRODUCT', 'MACHINE_PLANOGRAM',
        -- Stock por lote del vehículo y orden de carga del Módulo 33 (Art. III.3):
        -- el ajuste del saldo del reponedor y el ciclo de vida de la orden se
        -- auditan con entidad propia, no como edición del producto ni del usuario.
        'RESTOCKER_VAN_STOCK', 'PRODUCT_LOADING_ORDER',
        -- Visita de reposición in situ del Módulo 34 (Art. III.3): la visita, su
        -- lectura térmica, la merma retirada y el ticket SAT disparado se auditan
        -- contra esta entidad, no contra la máquina ni contra el reponedor.
        'MACHINE_RESTOCK_VISIT',
        -- Recaudación, cambio y arqueo de caja del Módulo 35 (Art. III.3): el
        -- corte de bolsa, la entrega en conserjería y el dictamen de Caja
        -- Central se auditan contra esta entidad, no contra la máquina.
        'MACHINE_CASH_COLLECTION',
        -- Planificador de rutas de carga del Módulo 37 (Art. III.3, QA-2, C1):
        -- el versionado de la agenda y el ciclo de la excepción diaria se auditan
        -- contra su propia entidad, no contra la máquina ni contra el reponedor.
        'MACHINE_RESTOCK_SCHEDULE', 'RESTOCK_ROUTE_DAILY_OVERRIDE',
        -- Auditoría local EVA-DTS del Módulo 39 (Art. III.3): el alta, el enlace
        -- posterior y la anulación lógica del volcado se auditan contra esta
        -- entidad, no contra la máquina ni contra el reponedor.
        'MACHINE_DEX_AUDIT',
        -- Mantenimiento por desgaste del Módulo 40 (Art. III.3): la regla, la
        -- lectura de ciclos y el reseteo/dictamen del componente se auditan con
        -- entidad propia, nunca contra la máquina ni contra la orden preventiva.
        'WEAR_COMPONENT_RULE', 'MACHINE_USAGE_READING', 'MACHINE_COMPONENT_WEAR',
        -- Módulo 41 · retirada sanitaria de lotes (Art. III.3): la campaña, su
        -- objetivo en máquina y su objetivo en furgoneta u orden se auditan con
        -- entidad propia, nunca contra la máquina ni contra el reponedor.
        'BATCH_RECALL_CAMPAIGN', 'BATCH_RECALL_MACHINE_TARGET', 'BATCH_RECALL_VAN_TARGET'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE preventive_order_status AS ENUM (
        'PENDING_ASSIGNMENT', 'SCHEDULED', 'IN_INSPECTION', 'COMPLETED', 'EXPIRED', 'CANCELLED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    -- Módulo 40 (D3): `USAGE_WEAR` convive con las órdenes sanitarias sin
    -- compartir ciclo, KPIs ni certificado (Art. II).
    CREATE TYPE preventive_order_type AS ENUM ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA', 'USAGE_WEAR');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE inspection_result AS ENUM (
        'CONFORME', 'CONFORME_CON_OBSERVACIONES', 'NO_CONFORME', 'NO_EVALUABLE_POR_CAUSA_EXTERNA'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- ---- Tipos de Notificaciones y Outbox (Módulo 14) ---------------------------

DO $do$
BEGIN
    -- 'TELEGRAM' se incorpora en el Módulo 15 (aviso de asignación al técnico);
    -- una base preexistente lo recibe por la migración 004.
    CREATE TYPE notification_channel AS ENUM ('EMAIL', 'WEBHOOK', 'TELEGRAM');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE notification_priority AS ENUM ('CRITICAL_SANITARY', 'PRIORITY', 'STANDARD');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE notification_status AS ENUM (
        'PENDING',
        'PROCESSING',
        'PENDING_RETRY',
        'SENT',
        'FAILED_PERMANENT',
        'CANCELLED_OBSOLETE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE notification_template AS ENUM (
        'COLD_CHAIN_IMMEDIATE_ALERT',
        'SANITARY_QUARANTINE_TRIGGERED',
        'SITE_SANITARY_QUARANTINE_NOTICE',
        'SANITARY_SWEEP_ESCALATED',
        'SLA_IMMINENCE_2H_UNASSIGNED',
        'SLA_IMMINENCE_3H_UNSTARTED',
        'INCIDENT_OPENED_SITE',
        'INCIDENT_OPENED_CITIZEN_QR',
        'TECHNICIAN_ASSIGNED',
        'TECHNICIAN_UNASSIGNED',
        'PENDING_INFO_SITE_REQUEST',
        'PENDING_INFO_SITE_REPLY',
        'INCIDENT_RESOLVED_SITE',
        'INCIDENT_RESOLVED_CITIZEN_QR',
        'INCIDENT_REOPENED_COORDINATOR',
        'CHRONIC_BREAKDOWN_ALERT',
        'INCIDENT_CANCELLED_SITE',
        'INCIDENT_CANCELLED_CITIZEN_QR',
        'CITIZEN_QR_OBSERVATION_ACK',
        -- Módulo 16: alerta sanitaria al posponer una parada crítica en otra sede
        -- y aviso a la sede de la reapertura practicada in situ.
        'OPPORTUNISTIC_COLD_ROUTE_POSTPONED_ALERT',
        'INCIDENT_REOPENED_IN_SITU_SITE',
        -- Módulo 21: aviso propio y prioritario al técnico receptor de un relevo.
        'TELEGRAM_INCIDENT_ASSIGNMENT',
        -- Módulo 37 · alerta crítica interna de Coordinación cuando se omite una
        -- parada con FEFO viva; jamás se dirige a canales de sede ni públicos
        -- (RF-02.2, QA-1, Art. II, Art. V.4).
        'RESTOCK_FEFO_STOP_SKIPPED_ALERT',
        -- Módulo 39 · alerta interna prioritaria de Coordinación ante un evento
        -- térmico `EA1`/`EA2` nuevo o incrementado en una máquina de comida
        -- perecedera o combo; jamás se dirige a sede ni a canales públicos
        -- (D4, QA-4, Art. II, Art. V.4).
        'DEX_THERMAL_EVENT_ALERT',
        -- Módulo 40 · aviso interno de Coordinación al abrir una orden
        -- `USAGE_WEAR`, con `priority = 'STANDARD'` y deduplicado por orden en
        -- `notification_outbox` (QA-1, Art. V.4).
        'USAGE_WEAR_PREVENTIVE_TRIGGERED',
        -- Módulo 41 · alerta interna de la campaña de retirada y aviso sanitario
        -- a la sede, estrictamente opaco (Art. V.4): sin lote, proveedor,
        -- motivo interno ni importes (QA-7).
        'BATCH_RECALL_INTERNAL_ALERT',
        'BATCH_RECALL_SITE_QUARANTINE_NOTICE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

-- ---- Tipos que declaran las tablas de la Parte 2 (§5) ----------------------

DO $do$
BEGIN
    CREATE TYPE approval_decision AS ENUM ('APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE conformity_verdict AS ENUM ('CONFORME', 'CONFORME_CON_OBSERVACIONES');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE part_destination AS ENUM ('DESGUACE', 'TALLER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE compensation_method AS ENUM ('EN_MANO_SEDE', 'BIZUM', 'TRANSFERENCIA_BANCARIA');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE technician_finding AS ENUM ('FOUND_PHYSICAL', 'CONFIRMED_NO_CASH', 'UNVERIFIED_NO_CASH');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE spare_part_category AS ENUM (
        'HYDRAULIC', 'THERMAL', 'ELECTRONIC', 'MECHANICAL', 'PAYMENT_SYSTEM', 'CONSUMABLE', 'OTHER'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE intervention_type AS ENUM ('INCIDENT', 'PREVENTIVE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE cash_custody_action AS ENUM ('LEFT_AT_RECEPTION', 'HELD_FOR_CENTRAL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE item_check_status AS ENUM ('PASS', 'WARN', 'FAIL', 'NOT_APPLICABLE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE request_status AS ENUM ('PENDING', 'ATTENDED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE refund_status AS ENUM (
        'PENDING_INSPECTION', 'DEPOSITED_AT_RECEPTION', 'VERIFIED_PENDING_PAYMENT',
        'REQUIRES_COORDINATOR_APPROVAL', 'PENDING_CONTACT', 'PAID_DIGITAL',
        'REFUNDED_IN_HAND', 'REJECTED'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE certificate_status AS ENUM ('VALID', 'SUSPENDED', 'REVOKED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;


-- =============================================================================
-- SECCIÓN 3 · Funciones canónicas de blindaje
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 3.1 · `prevent_hard_delete()` — Artículo III.1 de la Constitución
-- -----------------------------------------------------------------------------
-- Prohibición del borrado físico sobre entidades maestras y operativas. La
-- función no borra, no registra y no decide nada de negocio: solo levanta la
-- excepción `SQLSTATE '45000'` —el código que el arnés reconoce como rechazo
-- constitucional— salvo que el **arnés** haya abierto la puerta de purga.
--
-- Puerta de purga, ámbito de sesión: `set_config('vendguard.purge', 'on', false)`
-- deja el parámetro vivo para toda la sesión, no solo para la transacción
-- vigente, porque parte de las suites retiran sus propias filas maestras con
-- sentencias sueltas sin transacción explícita. El segundo argumento de
-- `current_setting` es `true` (missing_ok): sin él, leer un parámetro que nadie
-- ha declarado lanzaría error en lugar de devolver NULL, y cualquier `DELETE`
-- legítimo del arnés fallaría por el motivo equivocado.
--
-- Ninguna ruta de la aplicación activa esta señal: se certifica en T-HYBRID-26.

CREATE OR REPLACE FUNCTION prevent_hard_delete()
RETURNS TRIGGER AS $fn$
BEGIN
    IF current_setting('vendguard.purge', true) = 'on' THEN
        RETURN OLD;
    END IF;

    RAISE EXCEPTION 'ART_III_1_VIOLATION: Hard delete prohibido por la Constitución de VendGuard (Art. III.1).'
        USING ERRCODE = '45000';
END;
$fn$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 3.2 · `touch_updated_at()` — forma PostgreSQL de la diferencia aceptada D-2
-- -----------------------------------------------------------------------------
-- El motor local declara `ON UPDATE CURRENT_TIMESTAMP` en siete columnas
-- `updated_at`; PostgreSQL no tiene esa cláusula en la definición de columna, así
-- que la equivalencia se materializa con un disparador `BEFORE UPDATE`. No es una
-- regla de negocio nueva: es la única forma de que la certificación de D-2 —«en un
-- `UPDATE` real, `updated_at` avanza»— sea verdad en este motor, incluso en las
-- sentencias que no nombran la columna.
--
-- `statement_timestamp()` y no `CURRENT_TIMESTAMP` a propósito: en PostgreSQL
-- `CURRENT_TIMESTAMP` es el instante en que **empezó la transacción** y no cambia
-- entre sentencias, de modo que dos `UPDATE` de la misma transacción dejarían el
-- mismo valor y la marca no avanzaría. El `ON UPDATE CURRENT_TIMESTAMP` del motor
-- local usa el instante de la **sentencia**, y su equivalente exacto aquí es
-- `statement_timestamp()`. El valor por defecto de la columna sigue siendo
-- `CURRENT_TIMESTAMP`, que es lo que declara el contrato (§3 y D-2).
--
-- `NEW` se devuelve siempre y la marca solo se toca si el `UPDATE` no la escribió
-- ya: una sentencia que fija `updated_at` a un instante explícito (por ejemplo la
-- que desplaza el vencimiento del reloj sanitario) conserva su valor.

CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS TRIGGER AS $fn$
BEGIN
    IF NEW.updated_at IS NOT DISTINCT FROM OLD.updated_at THEN
        NEW.updated_at := statement_timestamp();
    END IF;

    RETURN NEW;
END;
$fn$ LANGUAGE plpgsql;


-- =============================================================================
-- SECCIÓN 4 · Tablas 1 a 10
-- =============================================================================
-- Mapeo de tipos aplicado (contrato §3, único autorizado):
--   `INT UNSIGNED` AUTO_INCREMENT / `BIGINT UNSIGNED` AUTO_INCREMENT → BIGINT GENERATED ALWAYS AS IDENTITY
--   `INT UNSIGNED` (clave foránea o valor) → BIGINT
--   `TINYINT(3) UNSIGNED` (contador)       → SMALLINT          [fila añadida al contrato §3 en este mismo commit]
--   `TINYINT(1)` (booleano)                → BOOLEAN           [D-3]
--   `DATETIME` / `TIMESTAMP`               → TIMESTAMPTZ       [D-2]
--   `DATE` → DATE · `VARCHAR(n)` → VARCHAR(n) · `TEXT` → TEXT · `DECIMAL(p,s)` → NUMERIC(p,s)
--   `LONGTEXT` con `json_valid(...)`       → JSONB             [D-4]
--   `ENUM(...)`                            → tipo nativo de la Sección 2
--   `ENUM(...)` derivado (`incidents.is_active_ticket`) → se omite y su unicidad
--     compuesta se sustituye por el índice único parcial `uq_machine_active_ticket` [D-6]
--
-- Claves canónicas (EARS-08.5, D-5): la unicidad del motor local es insensible a
-- mayúsculas **y acentos**, así que `lower()` no la reproduce. Se materializa la
-- clave normalizada que calcula la aplicación —`site_code_key` y `email_key`— y
-- el índice único va sobre la clave, sin depender de ninguna colación del motor.


-- -----------------------------------------------------------------------------
-- Tabla 1 · locations — sedes de cliente (raíz del parque)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS locations (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY,
    site_code               VARCHAR(32) NOT NULL,
    site_code_key           VARCHAR(32) NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    address                 VARCHAR(255) NOT NULL,
    latitude                NUMERIC(10, 7) NOT NULL DEFAULT 41.3850640,
    longitude               NUMERIC(11, 7) NOT NULL DEFAULT 2.1734035,
    has_physical_reception  BOOLEAN NOT NULL DEFAULT TRUE,
    contact_name            VARCHAR(100),
    contact_phone           VARCHAR(30),
    contact_email           VARCHAR(150) NOT NULL DEFAULT 'recepcion@sede.vendguard.es',
    access_code_hash        VARCHAR(255),
    access_code_issued_at   TIMESTAMPTZ,
    login_attempts          SMALLINT NOT NULL DEFAULT 0,
    login_locked_until      TIMESTAMPTZ,
    -- Vinculación territorial (Módulo 17): la zona que atiende la sede, el CP
    -- que la resuelve por herencia y la marca de excepción manual del coordinador.
    -- Las tres llegan a una base preexistente por la migración `007`.
    zone_id                 BIGINT,
    is_manual_override      BOOLEAN NOT NULL DEFAULT FALSE,
    postal_code             VARCHAR(5),
    sla_tier                sla_tier NOT NULL DEFAULT 'STANDARD',
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at              TIMESTAMPTZ,
    CONSTRAINT pk_locations PRIMARY KEY (id),
    CONSTRAINT uq_locations_site_code UNIQUE (site_code),
    CONSTRAINT uq_locations_site_code_key UNIQUE (site_code_key),
    -- El CP admite NULL para no inventar datos en las sedes históricas; el alta
    -- y la edición lo exigen en la aplicación (Resolución QA 7).
    CONSTRAINT chk_locations_postal_code_format CHECK (
        postal_code IS NULL OR postal_code ~ '^[0-9]{5}$'
    )
);

-- Vinculación territorial idempotente (Módulo 17). `CREATE TABLE IF NOT EXISTS` no
-- añade columnas a una tabla que ya existía: una base creada antes del módulo conserva
-- su `locations` antigua sin `zone_id`, `is_manual_override` ni `postal_code`, y los
-- índices y la clave foránea de más abajo morían con `SQLSTATE 42703` en el paso 3/6 del
-- arranque, antes de que la migración `007` pudiera llegar a ejecutarse. Con esta
-- declaración la base antigua converge en el mismo paso y la capa incremental no tiene
-- nada que corregir (misma lección que `idx_users_on_call`, EARS-02.5).
ALTER TABLE locations
    ADD COLUMN IF NOT EXISTS zone_id BIGINT,
    ADD COLUMN IF NOT EXISTS is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS postal_code VARCHAR(5),
    ADD COLUMN IF NOT EXISTS sla_tier sla_tier NOT NULL DEFAULT 'STANDARD';

CREATE INDEX IF NOT EXISTS idx_locations_active ON locations (is_active, deleted_at);
CREATE INDEX IF NOT EXISTS idx_locations_lat_lng ON locations (latitude, longitude, is_active);
CREATE INDEX IF NOT EXISTS idx_locations_sla_tier
    ON locations (sla_tier)
    WHERE deleted_at IS NULL;

-- Los índices territoriales se declaran en un bloque que tolera `undefined_column`:
-- la columna la garantiza la declaración idempotente de arriba, pero una base ajena con
-- restricciones propias puede rechazarla sin abortar el arranque (EARS-02.5).
DO $do$
BEGIN
    CREATE INDEX IF NOT EXISTS idx_locations_postal_code ON locations (postal_code);
    CREATE INDEX IF NOT EXISTS idx_locations_zone_id ON locations (zone_id);
EXCEPTION WHEN duplicate_object OR undefined_column THEN NULL;
END $do$;

CREATE OR REPLACE TRIGGER trg_no_delete_locations
    BEFORE DELETE ON locations
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_locations
    BEFORE UPDATE ON locations
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 2 · machines — parque de máquinas; pertenece a una sede
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS machines (
    id                       BIGINT GENERATED ALWAYS AS IDENTITY,
    location_id              BIGINT NOT NULL,
    code                     VARCHAR(32) NOT NULL,
    model                    VARCHAR(100) NOT NULL,
    machine_type             machine_type NOT NULL,
    floor_wing               VARCHAR(100) NOT NULL,
    notes                    TEXT,
    is_active                BOOLEAN NOT NULL DEFAULT TRUE,
    -- Functional OUT_OF_SERVICE: no machines.status column; COLD_DRINKS uses this flag.
    is_blocked_no_access     BOOLEAN NOT NULL DEFAULT FALSE,
    -- Functional SANITARY_QUARANTINE persists as the QUARANTINE enum value.
    sanitary_status          sanitary_status NOT NULL DEFAULT 'OK',
    sanitary_frequency_days  BIGINT,
    last_sanitary_inspection_at TIMESTAMPTZ,
    next_sanitary_inspection_due DATE,
    is_seasonal_pause        BOOLEAN NOT NULL DEFAULT FALSE,
    seasonal_pause_reason    TEXT,
    seasonal_pause_until     DATE,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at               TIMESTAMPTZ,
    CONSTRAINT pk_machines PRIMARY KEY (id),
    CONSTRAINT uq_machines_code UNIQUE (code),
    CONSTRAINT fk_machines_location FOREIGN KEY (location_id)
        REFERENCES locations (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_machines_location ON machines (location_id);
CREATE INDEX IF NOT EXISTS idx_machines_type ON machines (machine_type);

CREATE OR REPLACE TRIGGER trg_no_delete_machines
    BEFORE DELETE ON machines
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_machines
    BEFORE UPDATE ON machines
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 3 · users — personal interno (coordinador, técnico)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY,
    name               VARCHAR(100) NOT NULL,
    email              VARCHAR(150) NOT NULL,
    email_key          VARCHAR(150) NOT NULL,
    password_hash      VARCHAR(255) NOT NULL,
    role               user_role NOT NULL,
    operator_code      VARCHAR(20),
    phone              VARCHAR(30),
    -- Identidad Telegram del técnico (Módulo 15): chat de usuario o de grupo.
    -- Una base preexistente la recibe por la migración 004.
    telegram_chat_id   VARCHAR(32),
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    is_on_call         BOOLEAN NOT NULL DEFAULT FALSE,
    login_attempts     SMALLINT NOT NULL DEFAULT 0,
    login_locked_until TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at         TIMESTAMPTZ,
    CONSTRAINT pk_users PRIMARY KEY (id),
    CONSTRAINT uq_users_email UNIQUE (email),
    CONSTRAINT uq_users_email_key UNIQUE (email_key),
    -- Enmienda 2026-10-14 (T-HYBRID-24): el catálogo vivo del motor local declara
    -- `uq_users_operator_code` y el contrato la declara ahora en su §2.3. Es una
    -- regla de negocio —un código de operador, un técnico— y por eso se materializa
    -- aquí en vez de quedar como diferencia: la misma regla en los dos motores.
    CONSTRAINT uq_users_operator_code UNIQUE (operator_code),
    CONSTRAINT chk_users_on_call_active_tech CHECK (
        is_on_call = FALSE OR (role = 'TECHNICIAN' AND is_active = TRUE)
    ),
    -- Módulo 31 (D3, EARS 01.1): un Cargador/Reponedor de Ruta nunca ostenta la
    -- guardia técnica 24/7 del Art. II. La comparación va sobre `role::text`
    -- porque esta misma guarda la declara la migración 027 dentro de la
    -- transacción que añade el valor al enumerado, donde el literal no puede
    -- resolverse todavía (SQLSTATE 55P04). La regla es la misma.
    CONSTRAINT chk_users_restocker_not_on_call CHECK (
        role::text <> 'RESTOCKER' OR is_on_call = FALSE
    ),
    CONSTRAINT chk_users_telegram_chat_id CHECK (
        telegram_chat_id IS NULL OR telegram_chat_id ~ '^-?[0-9]{5,20}$'
    )
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users (role, is_active);

-- Un chat pertenece a un solo usuario activo (Módulo 15, regla 1 de la spec).
-- En bases preexistentes, `CREATE TABLE IF NOT EXISTS users` no añade
-- `telegram_chat_id` (eso lo hace la migración `004_telegram_technician_channel.sql`
-- en el paso 4/6 de `bin/init_cloud_db.php`). Se tolera `undefined_column` aquí
-- para no abortar el paso 3/6 antes de llegar al ejecutor de migraciones: sin
-- esta guarda el despliegue moría con SQLSTATE 42703 y reintentaba en vano.
DO $do$
BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_users_telegram_chat_id
        ON users (telegram_chat_id)
        WHERE telegram_chat_id IS NOT NULL AND deleted_at IS NULL;
EXCEPTION WHEN duplicate_object OR undefined_column THEN NULL;
END $do$;

-- En bases preexistentes anteriores al Módulo 14, `CREATE TABLE IF NOT EXISTS users`
-- no añade `is_on_call` (eso lo hace la migración `002_notification_center_outbox.sql`
-- en el paso 4/6 de `bin/init_cloud_db.php`). Se tolera `undefined_column` aquí para
-- no abortar el paso 3/6 antes de llegar al ejecutor de migraciones.
DO $do$
BEGIN
    CREATE INDEX IF NOT EXISTS idx_users_on_call ON users (role, is_active, is_on_call)
        WHERE is_on_call = TRUE;
EXCEPTION WHEN duplicate_object OR undefined_column THEN NULL;
END $do$;

CREATE OR REPLACE TRIGGER trg_no_delete_users
    BEFORE DELETE ON users
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_users
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tablas 35 y 36 · root_causes y standard_solutions — taxonomía de causas raíz
-- -----------------------------------------------------------------------------
-- Se declaran aquí, antes de `incidents`, porque la Tabla 4 referencia ambas
-- con claves foráneas `ON DELETE RESTRICT` (Art. III.1): una causa o solución
-- con expedientes históricos no puede desaparecer del catálogo. La numeración
-- 35/36 es la del contrato de correspondencia (§2); el orden de creación lo
-- impone el grafo de dependencias, no el número.
--
-- · `code` y `category` son inmutables tras el alta: el código es la identidad
--   estable del Pareto y la categoría se congela en el cierre (C4, QA 1).
-- · La baja es lógica (`is_active`); no hay `deleted_at` porque el catálogo no
--   se borra ni siquiera lógicamente, se desactiva.
-- · `uq_standard_solutions_default_per_cause` es un índice único parcial: a lo
--   sumo una solución predeterminada activa por causa (D1, EARS 01.1).

CREATE TABLE IF NOT EXISTS root_causes (
    id          BIGINT GENERATED ALWAYS AS IDENTITY,
    code        VARCHAR(32) NOT NULL,
    category    incident_category NOT NULL,
    name        VARCHAR(150) NOT NULL,
    description TEXT,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_root_causes PRIMARY KEY (id),
    CONSTRAINT uq_root_causes_code UNIQUE (code),
    CONSTRAINT chk_root_causes_code_format CHECK (
        btrim(code) ~ '^[A-Z0-9_-]{3,32}$' AND code = btrim(code)
    ),
    CONSTRAINT chk_root_causes_name_len CHECK (
        char_length(btrim(name)) BETWEEN 5 AND 150
    ),
    CONSTRAINT chk_root_causes_description_len CHECK (
        description IS NULL OR char_length(btrim(description)) BETWEEN 1 AND 500
    )
);

CREATE INDEX IF NOT EXISTS idx_root_causes_category_active
    ON root_causes (category, is_active, code);

CREATE OR REPLACE TRIGGER trg_no_delete_root_causes
    BEFORE DELETE ON root_causes
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_root_causes
    BEFORE UPDATE ON root_causes
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Inmutabilidad de `code` y `category` tras la creación (C4, QA 1).
CREATE OR REPLACE FUNCTION enforce_root_causes_immutability()
RETURNS TRIGGER AS $fn$
BEGIN
    IF NEW.code IS DISTINCT FROM OLD.code THEN
        RAISE EXCEPTION 'ROOT_CAUSE_CODE_IMMUTABLE: El código de una causa raíz no puede modificarse una vez creado (C4).'
            USING ERRCODE = '45000';
    END IF;

    IF NEW.category IS DISTINCT FROM OLD.category THEN
        RAISE EXCEPTION 'ROOT_CAUSE_CATEGORY_IMMUTABLE: La categoría técnica de una causa raíz no puede modificarse una vez creada (QA 1).'
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$fn$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_immutable_root_causes
    BEFORE UPDATE ON root_causes
    FOR EACH ROW EXECUTE FUNCTION enforce_root_causes_immutability();

CREATE TABLE IF NOT EXISTS standard_solutions (
    id              BIGINT GENERATED ALWAYS AS IDENTITY,
    root_cause_id   BIGINT NOT NULL,
    code            VARCHAR(32) NOT NULL,
    name            VARCHAR(150) NOT NULL,
    is_default      BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_standard_solutions PRIMARY KEY (id),
    CONSTRAINT uq_standard_solutions_code UNIQUE (code),
    CONSTRAINT fk_standard_solutions_root_cause FOREIGN KEY (root_cause_id)
        REFERENCES root_causes (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_standard_solutions_code_format CHECK (
        btrim(code) ~ '^[A-Z0-9_-]{3,32}$' AND code = btrim(code)
    ),
    CONSTRAINT chk_standard_solutions_name_len CHECK (
        char_length(btrim(name)) BETWEEN 5 AND 150
    ),
    -- Una solución inactiva jamás puede conservar la marca de predeterminada
    -- (al desactivarla, la aplicación debe relevar antes a su sucesora, C2).
    CONSTRAINT chk_standard_solutions_default_active CHECK (
        is_default = FALSE OR is_active = TRUE
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_standard_solutions_default_per_cause
    ON standard_solutions (root_cause_id)
    WHERE is_default = TRUE AND is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_standard_solutions_cause_active
    ON standard_solutions (root_cause_id, is_active, is_default DESC, code ASC);

CREATE OR REPLACE TRIGGER trg_no_delete_standard_solutions
    BEFORE DELETE ON standard_solutions
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_standard_solutions
    BEFORE UPDATE ON standard_solutions
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Inmutabilidad de `code` y de la causa padre tras la creación (C4, QA 1).
CREATE OR REPLACE FUNCTION enforce_standard_solutions_immutability()
RETURNS TRIGGER AS $fn$
BEGIN
    IF NEW.code IS DISTINCT FROM OLD.code THEN
        RAISE EXCEPTION 'STANDARD_SOLUTION_CODE_IMMUTABLE: El código de una solución estandarizada no puede modificarse una vez creado (C4).'
            USING ERRCODE = '45000';
    END IF;

    IF NEW.root_cause_id IS DISTINCT FROM OLD.root_cause_id THEN
        RAISE EXCEPTION 'STANDARD_SOLUTION_CAUSE_IMMUTABLE: La causa raíz padre de una solución estandarizada no puede modificarse una vez creada (QA 1).'
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$fn$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_immutable_standard_solutions
    BEFORE UPDATE ON standard_solutions
    FOR EACH ROW EXECUTE FUNCTION enforce_standard_solutions_immutability();


-- Tabla 4 · incidents — núcleo operativo; concentra el blindaje constitucional
-- -----------------------------------------------------------------------------
-- · `uq_machine_active_ticket` es el índice único **parcial** que sustituye a la
--   columna derivada del motor local (D-6): una sola incidencia activa por
--   máquina. `RESOLVED` sigue bloqueando la ventana de 48 h de reapertura y solo
--   `CLOSED` o `CANCELLED` liberan la máquina (Art. V.2 y V.6).
-- · Las cuatro restricciones `CHECK` de longitud mínima (adición declarada A-3,
--   Art. V.1) reproducen en la base el umbral que el dominio ya exige —20
--   caracteres reales tras recortar, `ResolutionValidator::MIN_LENGTH` e
--   `Incident::MIN_PAUSE_REASON_LENGTH`—, de modo que una justificación por
--   debajo del mínimo sea rechazada aunque llegara por un camino que se saltara
--   el servicio. `IS NULL` se admite porque el campo solo se llena al cerrar,
--   pausar o cancelar.
-- · `preventive_order_id` se queda sin clave foránea igual que en el motor local:
--   el vínculo con la orden preventiva lo gobierna el servicio de coexistencia y
--   la correspondencia declarada (§2.4) no incluye esa relación.

CREATE TABLE IF NOT EXISTS incidents (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    ticket_code                 VARCHAR(32) NOT NULL,
    machine_id                  BIGINT NOT NULL,
    machine_type_snapshot       machine_type,
    preventive_order_id         BIGINT,
    location_id                 BIGINT NOT NULL,
    assigned_technician_id      BIGINT,
    reporter_name               VARCHAR(100),
    reporter_phone              VARCHAR(30),
    reporter_email              VARCHAR(150),
    category                    incident_category NOT NULL,
    description                 TEXT NOT NULL,
    retained_money_amount       NUMERIC(10, 2),
    photo_path                  VARCHAR(255),
    urgency                     urgency_level NOT NULL,
    status                      incident_status NOT NULL DEFAULT 'REGISTERED',
    cycle_started_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cold_alert_sent_at          TIMESTAMPTZ,
    sla_2h_alert_sent_at        TIMESTAMPTZ,
    sla_3h_alert_sent_at        TIMESTAMPTZ,
    assigned_at                 TIMESTAMPTZ,
    started_at                  TIMESTAMPTZ,
    pending_parts_reason        TEXT,
    resolution_diagnosis        TEXT,
    resolution_action           TEXT,
    resolved_at                 TIMESTAMPTZ,
    reopen_reason               TEXT,
    reopened_at                 TIMESTAMPTZ,
    closed_at                   TIMESTAMPTZ,
    cancellation_reason         TEXT,
    cancelled_at                TIMESTAMPTZ,
    paused_at                   TIMESTAMPTZ,
    pending_info_reason_category VARCHAR(64),
    pending_info_reason_text    TEXT,
    total_pending_info_seconds  BIGINT NOT NULL DEFAULT 0,
    -- Módulo 30 · sellado contractual inmutable del expediente: el perfil
    -- vigente en la sede al abrirse y los minutos objetivo de la matriz RF-01
    -- (Art. III.3, D2, C1). `sla_target_at` se desplaza con las pausas
    -- imputables a la sede y con el intervalo cerrado de una reapertura en
    -- garantía (C2, QA 3).
    sla_tier_snapshot           sla_tier NOT NULL DEFAULT 'STANDARD',
    sla_target_minutes          INTEGER NOT NULL DEFAULT 1440,
    sla_target_at               TIMESTAMPTZ,
    -- Módulo 16 · metadatos de la avería oportunista in situ. Opcionales a
    -- propósito: ningún expediente anterior al módulo inventa una modalidad.
    opportunistic_mode              opportunistic_mode,
    opportunistic_origin_reason     opportunistic_origin_reason,
    opportunistic_informant_name    VARCHAR(100),
    chronic_predecessor_incident_id BIGINT,
    -- Módulo 25 · clasificación del cierre. Las dos referencias apuntan al
    -- catálogo maestro y los cinco snapshots congelan lo que estaba vigente en
    -- el instante de la resolución: un renombrado posterior no reescribe el
    -- expediente histórico (Art. III.3, C4). Los siete campos son anulables en
    -- bloque para no inventar clasificación en averías históricas, preventivas
    -- o en la retirada de una máquina crónica (QA 3).
    root_cause_id                       BIGINT,
    standard_solution_id                BIGINT,
    root_cause_code_snapshot            VARCHAR(32),
    root_cause_category_snapshot        incident_category,
    root_cause_name_snapshot            VARCHAR(150),
    standard_solution_code_snapshot     VARCHAR(32),
    standard_solution_name_snapshot     VARCHAR(150),
    -- Módulo 36 · nivel operativo del expediente y rastro del escalado in situ
    -- (D1, D2, QA-CONST-01). `dispatch_level` nace en `'L2_SAT'`: ningún
    -- expediente histórico se reclasifica a la ruta de reposición por migrar.
    -- `level1_issue_type` solo lo sella la pre-clasificación de Nivel 1, y el
    -- par `escalated_from_restocker_id` / `escalated_to_sat_at` viaja junto.
    dispatch_level              incident_dispatch_level NOT NULL DEFAULT 'L2_SAT',
    level1_issue_type           level1_issue_type,
    escalated_from_restocker_id BIGINT,
    escalated_to_sat_at         TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at                  TIMESTAMPTZ,
    CONSTRAINT pk_incidents PRIMARY KEY (id),
    CONSTRAINT uq_incidents_ticket_code UNIQUE (ticket_code),
    CONSTRAINT chk_resolution_diagnosis_len CHECK (
        resolution_diagnosis IS NULL OR char_length(trim(resolution_diagnosis)) >= 20
    ),
    CONSTRAINT chk_resolution_action_len CHECK (
        resolution_action IS NULL OR char_length(trim(resolution_action)) >= 20
    ),
    CONSTRAINT chk_pending_info_reason_text_len CHECK (
        pending_info_reason_text IS NULL OR char_length(trim(pending_info_reason_text)) >= 20
    ),
    CONSTRAINT chk_cancellation_reason_len CHECK (
        cancellation_reason IS NULL OR char_length(trim(cancellation_reason)) >= 20
    ),
    CONSTRAINT fk_incidents_location FOREIGN KEY (location_id)
        REFERENCES locations (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_incidents_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_incidents_technician FOREIGN KEY (assigned_technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    -- Sin modalidad no hay submotivo, y con modalidad el submotivo es obligatorio: los
    -- dos `IS NOT NULL` convierten en falso el desconocido que produce comparar con NULL
    -- (una base migrada recibe esta misma definición por la reparación 006).
    CONSTRAINT chk_incidents_opportunistic_coherence CHECK (
        (opportunistic_mode IS NULL AND opportunistic_origin_reason IS NULL)
        OR (
            opportunistic_mode IS NOT NULL
            AND opportunistic_origin_reason IS NOT NULL
            AND (
                (
                    opportunistic_mode = 'NEW'
                    AND opportunistic_origin_reason IN ('SITE_VERBAL_NOTICE', 'TECHNICIAN_DETECTION', 'WARRANTY_REOPEN_IN_SITU')
                )
                OR (
                    opportunistic_mode = 'ASSUMED'
                    AND opportunistic_origin_reason IN ('EXISTING_TICKET_CLAIM', 'WARRANTY_REOPEN_IN_SITU')
                )
            )
        )
    ),
    -- Referencias al catálogo de taxonomía (Módulo 25), con la misma política
    -- constitucional que el resto del expediente: ni borrado físico ni cascada.
    CONSTRAINT fk_incidents_root_cause FOREIGN KEY (root_cause_id)
        REFERENCES root_causes (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_incidents_standard_solution FOREIGN KEY (standard_solution_id)
        REFERENCES standard_solutions (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    -- O la avería no tiene taxonomía (los siete campos NULL) o la tiene
    -- completa: media clasificación no es un estado representable (EARS 02.5).
    CONSTRAINT chk_incidents_taxonomy_coherence CHECK (
        (
            root_cause_id IS NULL
            AND standard_solution_id IS NULL
            AND root_cause_code_snapshot IS NULL
            AND root_cause_category_snapshot IS NULL
            AND root_cause_name_snapshot IS NULL
            AND standard_solution_code_snapshot IS NULL
            AND standard_solution_name_snapshot IS NULL
        )
        OR (
            root_cause_id IS NOT NULL
            AND standard_solution_id IS NOT NULL
            AND root_cause_code_snapshot IS NOT NULL
            AND root_cause_category_snapshot IS NOT NULL
            AND root_cause_name_snapshot IS NOT NULL
            AND standard_solution_code_snapshot IS NOT NULL
            AND standard_solution_name_snapshot IS NOT NULL
        )
    ),
    CONSTRAINT fk_incidents_chronic_predecessor FOREIGN KEY (chronic_predecessor_incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_incidents_escalated_from_restocker FOREIGN KEY (escalated_from_restocker_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    -- Guarda constitucional Art. II, QA-LIM-03 y QA-AMB-01: jamás un ticket
    -- térmico o eléctrico en `L1_RESTOCKER`, jamás `PENDING_PARTS` en Nivel 1,
    -- la pareja motivo/categoría determinista en L1 y jamás medio rastro de
    -- escalado.
    CONSTRAINT chk_incidents_l1_dispatch_coherence CHECK (
        (
            dispatch_level = 'L2_SAT'
            OR (
                dispatch_level = 'L1_RESTOCKER'
                AND category NOT IN ('TEMPERATURE_COLD', 'ELECTRICAL_OFF')
                AND status <> 'PENDING_PARTS'
                AND pending_parts_reason IS NULL
                AND (
                    level1_issue_type IS NULL
                    OR (level1_issue_type = 'STOCKOUT_EMPTY_SLOT' AND category = 'PRODUCT_JAM')
                    OR (level1_issue_type = 'MINOR_SPIRAL_JAM' AND category = 'PRODUCT_JAM')
                    OR (level1_issue_type = 'EMPTY_CHANGE_TUBES' AND category = 'PAYMENT_SYSTEM')
                    OR (level1_issue_type = 'MISSING_CONSUMABLES' AND category = 'OTHER')
                )
            )
        )
        AND (
            (escalated_from_restocker_id IS NULL AND escalated_to_sat_at IS NULL)
            OR (escalated_from_restocker_id IS NOT NULL AND escalated_to_sat_at IS NOT NULL)
        )
    )
);

-- Módulo 30 · convergencia de bases preexistentes: `CREATE TABLE IF NOT EXISTS`
-- no añade columnas a una tabla que ya existía, así que esta declaración
-- idempotente mantiene el paso 3/6 y el ejecutor de migraciones en la misma
-- forma. La restricción se añade solo si falta, porque PostgreSQL no admite
-- `ADD CONSTRAINT IF NOT EXISTS` y recrearla en cada arranque revalidaría la
-- tabla completa sin necesidad.
ALTER TABLE incidents
    ADD COLUMN IF NOT EXISTS sla_tier_snapshot sla_tier NOT NULL DEFAULT 'STANDARD',
    ADD COLUMN IF NOT EXISTS sla_target_minutes INTEGER NOT NULL DEFAULT 1440;

DO $do$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conname = 'chk_incidents_sla_target_minutes'
           AND conrelid = 'incidents'::regclass
    ) THEN
        ALTER TABLE incidents
            ADD CONSTRAINT chk_incidents_sla_target_minutes
            CHECK (sla_target_minutes IN (240, 360, 480, 720, 1440));
    END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_machine_active_ticket
    ON incidents (machine_id)
    WHERE status NOT IN ('CLOSED', 'CANCELLED');

CREATE INDEX IF NOT EXISTS idx_incidents_created_at ON incidents (created_at);
CREATE INDEX IF NOT EXISTS idx_incidents_location ON incidents (location_id);
CREATE INDEX IF NOT EXISTS idx_incidents_status_urgency ON incidents (status, urgency);
CREATE INDEX IF NOT EXISTS idx_incidents_technician ON incidents (assigned_technician_id);
-- Vencimiento contractual vivo por estado (Módulo 30): alimenta la promoción
-- `<= 4,0 h` de la hoja de ruta sin recorrer el histórico cerrado.
CREATE INDEX IF NOT EXISTS idx_incidents_sla_target_lookup
    ON incidents (status, sla_target_at, sla_target_minutes)
    WHERE deleted_at IS NULL;
-- Cola de Coordinación por nivel operativo y cartera viva del custodio
-- (Módulo 36, D1): el filtro `dispatch_level` y la bandeja L1 del reponedor.
-- En bases preexistentes anteriores al Módulo 36, `CREATE TABLE IF NOT EXISTS
-- incidents` no añade `dispatch_level` (eso lo hace la migración
-- `032_restocker_sat_synergy.sql` en el paso 4/6 de `bin/init_cloud_db.php`). Se
-- tolera `undefined_column` para no abortar el paso 3/6 antes de llegar al
-- ejecutor, igual que en el índice del Pareto y en los territoriales.
DO $do$
BEGIN
    CREATE INDEX IF NOT EXISTS idx_incidents_dispatch_level_status
        ON incidents (dispatch_level, status, assigned_technician_id)
        WHERE deleted_at IS NULL;
EXCEPTION WHEN duplicate_object OR undefined_column THEN NULL;
END $do$;
-- Universo del Pareto 80/20: expedientes vivos resueltos o cerrados, por fecha
-- de resolución vigente y causa raíz (Módulo 25, QA 2, C3).
-- En bases preexistentes anteriores al Módulo 25, `CREATE TABLE IF NOT EXISTS
-- incidents` no añade `root_cause_id` (eso lo hace la migración
-- `021_root_cause_taxonomy.sql` en el paso 4/6 de `bin/init_cloud_db.php`). Se
-- tolera `undefined_column` para no abortar el paso 3/6 antes de llegar al
-- ejecutor, igual que en los índices territoriales y oportunistas.
DO $do$
BEGIN
    CREATE INDEX IF NOT EXISTS idx_incidents_pareto_resolved
        ON incidents (resolved_at, root_cause_id)
        WHERE status IN ('RESOLVED', 'CLOSED') AND deleted_at IS NULL;
EXCEPTION WHEN duplicate_object OR undefined_column THEN NULL;
END $do$;

-- Índice parcial de las intervenciones oportunistas vigentes (RF-06.4): el
-- indicador de desplazamientos evitados sólo cuenta lo no borrado lógicamente.
-- En bases preexistentes anteriores al Módulo 16, `CREATE TABLE IF NOT EXISTS
-- incidents` no añade `opportunistic_mode` (eso lo hace la migración
-- `005_opportunistic_incident.sql` en el paso 4/6 de `bin/init_cloud_db.php`). Se
-- tolera `undefined_column` para no abortar el paso 3/6 antes de llegar al ejecutor:
-- sin esta guarda el arranque moría con SQLSTATE 42703 y reintentaba en vano.
DO $do$
BEGIN
    CREATE INDEX IF NOT EXISTS idx_incidents_opportunistic_mode
        ON incidents (opportunistic_mode, created_at)
        WHERE opportunistic_mode IS NOT NULL AND deleted_at IS NULL;
EXCEPTION WHEN duplicate_object OR undefined_column THEN NULL;
END $do$;

CREATE OR REPLACE TRIGGER trg_no_delete_incidents
    BEFORE DELETE ON incidents
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_incidents
    BEFORE UPDATE ON incidents
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Inmutabilidad del perfil sellado (Módulo 30, Art. III.3, D2, C1): un cambio
-- comercial en la sede no reescribe expedientes abiertos ni cerrados. El
-- objetivo (`sla_target_minutes`) sí puede recalcularse hacia un valor más
-- estricto en el triaje o por absorción QR (C4, QA 1).
CREATE OR REPLACE FUNCTION trg_fn_incidents_protect_sla_tier_snapshot()
RETURNS TRIGGER AS $fn$
BEGIN
    IF OLD.sla_tier_snapshot IS DISTINCT FROM NEW.sla_tier_snapshot THEN
        RAISE EXCEPTION 'IMMUTABLE_SLA_TIER_SNAPSHOT: incidents.sla_tier_snapshot cannot be modified after incident creation (Art. III.3).'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$fn$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_incidents_protect_sla_tier_snapshot
    BEFORE UPDATE ON incidents
    FOR EACH ROW EXECUTE FUNCTION trg_fn_incidents_protect_sla_tier_snapshot();


-- -----------------------------------------------------------------------------
-- Tabla 5 · incident_history — trazabilidad inmutable de estados
-- -----------------------------------------------------------------------------
-- Sin `updated_at`: una traza de estados no se corrige, se amplía. `CASCADE` en
-- la incidencia y `SET NULL` en el usuario son las reglas declaradas (§2.4), y
-- el disparador impide que la cascada se lleve por delante la traza histórica.

CREATE TABLE IF NOT EXISTS incident_history (
    id          BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id BIGINT NOT NULL,
    user_id     BIGINT,
    from_status  VARCHAR(32),
    to_status    VARCHAR(32) NOT NULL,
    action_note TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_incident_history PRIMARY KEY (id),
    CONSTRAINT fk_history_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_history_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_history_incident ON incident_history (incident_id, created_at);
CREATE INDEX IF NOT EXISTS idx_history_user ON incident_history (user_id);

CREATE OR REPLACE TRIGGER trg_no_delete_incident_history
    BEFORE DELETE ON incident_history
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 6 · incident_comments — bitácora de evidencias y mensajes (módulo 10)
-- -----------------------------------------------------------------------------
-- `is_internal` es la marca de la que depende la segregación de datos del
-- Art. V.4: las notas internas de taller no salen nunca hacia el responsable de
-- ubicación.

CREATE TABLE IF NOT EXISTS incident_comments (
    id           BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id  BIGINT NOT NULL,
    author_type  comment_author_type NOT NULL,
    user_id      BIGINT,
    author_name  VARCHAR(100) NOT NULL,
    comment_text TEXT NOT NULL,
    photo_path   VARCHAR(255),
    is_internal  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_incident_comments PRIMARY KEY (id),
    CONSTRAINT fk_comments_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_comments_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_comments_incident ON incident_comments (incident_id, created_at);
CREATE INDEX IF NOT EXISTS idx_comments_user ON incident_comments (user_id);

CREATE OR REPLACE TRIGGER trg_no_delete_incident_comments
    BEFORE DELETE ON incident_comments
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 7 · audit_log — auditoría inmutable de sistema (Art. III.3)
-- -----------------------------------------------------------------------------
-- Los tres documentos JSON pasan de `LONGTEXT` + `CHECK json_valid(...)` a
-- `JSONB` (D-4): la validez deja de ser una restricción comprobable para ser
-- estructural. Por eso esta tabla no lleva ninguna restricción `CHECK`, y las
-- tres que el motor local declara figuran en el contrato como diferencia
-- aceptada, no como ausencia.
-- Sin clave foránea hacia `users`: la auditoría sobrevive al usuario y guarda su
-- identidad textual (`user_role`, `user_name`), igual que en el motor local.

CREATE TABLE IF NOT EXISTS audit_log (
    id             BIGINT GENERATED ALWAYS AS IDENTITY,
    entity_type    audit_entity_type NOT NULL,
    entity_id      BIGINT NOT NULL,
    action         VARCHAR(64) NOT NULL,
    user_id        BIGINT,
    user_role      VARCHAR(32) NOT NULL,
    user_name      VARCHAR(100) NOT NULL,
    previous_state JSONB,
    new_state      JSONB NOT NULL,
    metadata       JSONB,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_audit_log PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log (action);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log (created_at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_log (user_id);

CREATE OR REPLACE TRIGGER trg_no_delete_audit_log
    BEFORE DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 8 · route_settings — configuración de la ruta del técnico
-- -----------------------------------------------------------------------------
-- Fila única de configuración: sin claves foráneas y sin índices secundarios más
-- allá de su clave primaria, igual que en el motor local.

CREATE TABLE IF NOT EXISTS route_settings (
    id                     BIGINT GENERATED ALWAYS AS IDENTITY,
    base_name              VARCHAR(100) NOT NULL DEFAULT 'Base Central VendGuard Barcelona',
    base_address           VARCHAR(255) NOT NULL DEFAULT 'Carrer de la Marina 100, 08018 Barcelona',
    base_latitude          NUMERIC(10, 7) NOT NULL DEFAULT 41.3935000,
    base_longitude         NUMERIC(11, 7) NOT NULL DEFAULT 2.1890000,
    operational_radius_km  BIGINT NOT NULL DEFAULT 100,
    min_latitude           NUMERIC(10, 7) NOT NULL DEFAULT 27.0000000,
    max_latitude           NUMERIC(10, 7) NOT NULL DEFAULT 44.5000000,
    min_longitude          NUMERIC(11, 7) NOT NULL DEFAULT -18.5000000,
    max_longitude          NUMERIC(11, 7) NOT NULL DEFAULT 5.0000000,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_route_settings PRIMARY KEY (id)
);

CREATE OR REPLACE TRIGGER trg_no_delete_route_settings
    BEFORE DELETE ON route_settings
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_route_settings
    BEFORE UPDATE ON route_settings
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 9 · preventive_settings — frecuencia preventiva por tipo de máquina
-- -----------------------------------------------------------------------------
-- `machine_type` usa el tipo `preventive_machine_type`, cuyo conjunto tiene los
-- mismos miembros que `machine_type` en otro orden: son dos conjuntos distintos
-- del inventario local y se conservan como dos tipos (contrato §2.6).

CREATE TABLE IF NOT EXISTS preventive_settings (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY,
    machine_type          preventive_machine_type NOT NULL,
    default_frequency_days BIGINT NOT NULL,
    max_allowed_days      BIGINT NOT NULL,
    advance_warning_days  BIGINT NOT NULL DEFAULT 5,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_preventive_settings PRIMARY KEY (id),
    CONSTRAINT uq_prev_settings_type UNIQUE (machine_type)
);

CREATE OR REPLACE TRIGGER trg_no_delete_preventive_settings
    BEFORE DELETE ON preventive_settings
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_preventive_settings
    BEFORE UPDATE ON preventive_settings
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 10 · preventive_orders — órdenes de mantenimiento preventivo
-- -----------------------------------------------------------------------------
-- Las tres claves foráneas usan `ON DELETE RESTRICT` / `ON UPDATE RESTRICT`: una
-- orden preventiva no se lleva por delante su sede, su máquina ni su técnico.
-- `linked_incident_id` queda sin clave foránea igual que `preventive_order_id` en
-- `incidents`: el vínculo existe en el modelo y lo gobierna el servicio.

CREATE TABLE IF NOT EXISTS preventive_orders (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY,
    order_code              VARCHAR(30) NOT NULL,
    machine_id              BIGINT NOT NULL,
    location_id             BIGINT NOT NULL,
    assigned_technician_id  BIGINT,
    status                  preventive_order_status NOT NULL DEFAULT 'PENDING_ASSIGNMENT',
    order_type              preventive_order_type NOT NULL DEFAULT 'ROUTINE',
    scheduled_date          DATE NOT NULL,
    due_date                DATE NOT NULL,
    started_at              TIMESTAMPTZ,
    completed_at            TIMESTAMPTZ,
    temperature_measured    NUMERIC(3, 1),
    result                  inspection_result,
    linked_incident_id      BIGINT,
    is_quarantine_triggered BOOLEAN NOT NULL DEFAULT FALSE,
    notes                   TEXT,
    cancellation_reason     TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at              TIMESTAMPTZ,
    CONSTRAINT pk_preventive_orders PRIMARY KEY (id),
    CONSTRAINT uq_prev_order_code UNIQUE (order_code),
    CONSTRAINT fk_prev_orders_location FOREIGN KEY (location_id)
        REFERENCES locations (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_prev_orders_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_prev_orders_technician FOREIGN KEY (assigned_technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_prev_orders_location ON preventive_orders (location_id);
CREATE INDEX IF NOT EXISTS idx_prev_orders_machine ON preventive_orders (machine_id);
CREATE INDEX IF NOT EXISTS idx_prev_orders_status_due ON preventive_orders (status, due_date);
CREATE INDEX IF NOT EXISTS idx_prev_orders_technician ON preventive_orders (assigned_technician_id);

CREATE OR REPLACE TRIGGER trg_no_delete_preventive_orders
    BEFORE DELETE ON preventive_orders
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_preventive_orders
    BEFORE UPDATE ON preventive_orders
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- =============================================================================
-- SECCIÓN 5 · Tablas 11 a 20
-- =============================================================================
-- Mismo mapeo de tipos y mismas reglas de blindaje que la Sección 4. Dos puntos
-- propios de esta mitad, ambos declarados en el contrato:
--   · **D-7 · importe derivado.** `incident_replaced_parts.total_cost_snapshot` es
--     en el motor local una columna `STORED GENERATED` (`quantity * unit_cost_snapshot`);
--     aquí se declara con la misma función y la misma sintaxis nativa
--     (`GENERATED ALWAYS AS (...) STORED`). No se escribe a mano en ninguno de los
--     dos motores: el importe lo calcula el motor y el histórico conserva el precio
--     del día de la intervención.
--   · **A-3 · longitud mínima en los campos de justificación.** Tres columnas de
--     esta mitad reciben el mismo umbral de 20 caracteres reales que el dominio ya
--     exige: `refund_requests.coordinator_justification` y
--     `refund_requests.technician_justification` (`JustificationTooShortException::MINIMUM_LENGTH`)
--     y `spare_part_requests.custom_part_description`
--     (`SparePartTraceabilityService`, repuesto fuera de catálogo).
--     `incident_replaced_parts.custom_part_name` **no** lo recibe: su regla de dominio
--     es un mínimo de 3 caracteres y describe un nombre de pieza, no una justificación.


-- -----------------------------------------------------------------------------
-- Tabla 11 · preventive_order_items — checklist de la orden preventiva
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS preventive_order_items (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY,
    preventive_order_id BIGINT NOT NULL,
    item_code           VARCHAR(50) NOT NULL,
    item_description    VARCHAR(255) NOT NULL,
    is_critical         BOOLEAN NOT NULL DEFAULT FALSE,
    status              item_check_status NOT NULL,
    observations        TEXT,
    photo_path          VARCHAR(255),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_preventive_order_items PRIMARY KEY (id),
    CONSTRAINT fk_order_items_order FOREIGN KEY (preventive_order_id)
        REFERENCES preventive_orders (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_critical
    ON preventive_order_items (preventive_order_id, is_critical);

CREATE OR REPLACE TRIGGER trg_no_delete_preventive_order_items
    BEFORE DELETE ON preventive_order_items
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 12 · sanitary_certificates — certificados sanitarios de inspección
-- -----------------------------------------------------------------------------
-- `technician_name` y `technician_operator_code` son copias textuales del
-- profesional que firmó: el certificado es un documento y debe poder leerse
-- aunque el usuario cambie de nombre o cause baja (Art. III.3).

CREATE TABLE IF NOT EXISTS sanitary_certificates (
    id                       BIGINT GENERATED ALWAYS AS IDENTITY,
    certificate_code         VARCHAR(40) NOT NULL,
    preventive_order_id      BIGINT NOT NULL,
    machine_id               BIGINT NOT NULL,
    location_id              BIGINT NOT NULL,
    technician_id            BIGINT NOT NULL,
    technician_name          VARCHAR(150) NOT NULL,
    technician_operator_code VARCHAR(30) NOT NULL,
    inspection_date          TIMESTAMPTZ NOT NULL,
    valid_until              DATE NOT NULL,
    temperature_measured     NUMERIC(3, 1),
    result                   conformity_verdict NOT NULL,
    status                   certificate_status NOT NULL DEFAULT 'VALID',
    suspended_reason         TEXT,
    suspended_at             TIMESTAMPTZ,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at               TIMESTAMPTZ,
    CONSTRAINT pk_sanitary_certificates PRIMARY KEY (id),
    CONSTRAINT uq_certificates_code UNIQUE (certificate_code),
    CONSTRAINT fk_certificates_location FOREIGN KEY (location_id)
        REFERENCES locations (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_certificates_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_certificates_prev_order FOREIGN KEY (preventive_order_id)
        REFERENCES preventive_orders (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_certificates_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_certificates_location
    ON sanitary_certificates (location_id);
CREATE INDEX IF NOT EXISTS idx_certificates_machine_status
    ON sanitary_certificates (machine_id, status);
-- Las dos columnas foráneas restantes necesitan índice explícito: el motor local
-- lo crea al declarar la clave foránea y PostgreSQL no, de modo que sin estas dos
-- líneas la correspondencia de columnas indexadas de D-9 no se cumpliría.
CREATE INDEX IF NOT EXISTS idx_certificates_prev_order
    ON sanitary_certificates (preventive_order_id);
CREATE INDEX IF NOT EXISTS idx_certificates_technician
    ON sanitary_certificates (technician_id);

CREATE OR REPLACE TRIGGER trg_no_delete_sanitary_certificates
    BEFORE DELETE ON sanitary_certificates
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_sanitary_certificates
    BEFORE UPDATE ON sanitary_certificates
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 13 · spare_parts — catálogo maestro de repuestos
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS spare_parts (
    id             BIGINT GENERATED ALWAYS AS IDENTITY,
    part_code      VARCHAR(50) NOT NULL,
    name           VARCHAR(150) NOT NULL,
    category       spare_part_category NOT NULL DEFAULT 'OTHER',
    manufacturer   VARCHAR(100) NOT NULL,
    reference_cost NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    notes          TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at     TIMESTAMPTZ,
    CONSTRAINT pk_spare_parts PRIMARY KEY (id),
    CONSTRAINT uq_spare_parts_part_code UNIQUE (part_code)
);

CREATE INDEX IF NOT EXISTS idx_spare_parts_active_cat ON spare_parts (is_active, category);
CREATE INDEX IF NOT EXISTS idx_spare_parts_name ON spare_parts (name);

CREATE OR REPLACE TRIGGER trg_no_delete_spare_parts
    BEFORE DELETE ON spare_parts
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_spare_parts
    BEFORE UPDATE ON spare_parts
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 14 · spare_part_compatibilities — compatibilidad repuesto ↔ modelo
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS spare_part_compatibilities (
    id            BIGINT GENERATED ALWAYS AS IDENTITY,
    spare_part_id BIGINT NOT NULL,
    machine_model VARCHAR(100) NOT NULL,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at    TIMESTAMPTZ,
    CONSTRAINT pk_spare_part_compatibilities PRIMARY KEY (id),
    CONSTRAINT uq_part_model UNIQUE (spare_part_id, machine_model),
    CONSTRAINT fk_compat_spare_part FOREIGN KEY (spare_part_id)
        REFERENCES spare_parts (id) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_part_compat_active
    ON spare_part_compatibilities (spare_part_id, is_active);
CREATE INDEX IF NOT EXISTS idx_part_compat_model
    ON spare_part_compatibilities (machine_model);

CREATE OR REPLACE TRIGGER trg_no_delete_spare_part_compatibilities
    BEFORE DELETE ON spare_part_compatibilities
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 15 · spare_part_requests — solicitudes de repuesto de una incidencia
-- -----------------------------------------------------------------------------
-- El `CASCADE` de la clave foránea del repuesto es el único del esquema que borra
-- arrastrando: retirar un repuesto del catálogo elimina sus compatibilidades, no
-- sus solicitudes ni su histórico de sustituciones (esas van con `RESTRICT`).

CREATE TABLE IF NOT EXISTS spare_part_requests (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id             BIGINT NOT NULL,
    spare_part_id           BIGINT,
    is_out_of_catalog       BOOLEAN NOT NULL DEFAULT FALSE,
    custom_part_description TEXT,
    quantity                BIGINT NOT NULL DEFAULT 1,
    status                  request_status NOT NULL DEFAULT 'PENDING',
    requested_by_user_id    BIGINT NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_spare_part_requests PRIMARY KEY (id),
    CONSTRAINT chk_custom_part_description_len CHECK (
        custom_part_description IS NULL OR char_length(trim(custom_part_description)) >= 20
    ),
    CONSTRAINT fk_requests_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_requests_spare_part FOREIGN KEY (spare_part_id)
        REFERENCES spare_parts (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_requests_user FOREIGN KEY (requested_by_user_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_requests_incident ON spare_part_requests (incident_id);
CREATE INDEX IF NOT EXISTS idx_requests_pending_incident ON spare_part_requests (incident_id) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_requests_part ON spare_part_requests (spare_part_id);
CREATE INDEX IF NOT EXISTS idx_requests_status ON spare_part_requests (status);
CREATE INDEX IF NOT EXISTS idx_requests_user ON spare_part_requests (requested_by_user_id);

CREATE OR REPLACE TRIGGER trg_no_delete_spare_part_requests
    BEFORE DELETE ON spare_part_requests
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_spare_part_requests
    BEFORE UPDATE ON spare_part_requests
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 16 · incident_replaced_parts — piezas sustituidas y su importe derivado
-- -----------------------------------------------------------------------------
-- El importe total no se escribe: lo calcula el motor (D-7) a partir de la
-- cantidad y del coste congelado en el momento de la intervención. Esa copia del
-- coste es lo que permite que un cambio de tarifa del catálogo no reescriba lo
-- que ya se facturó.

CREATE TABLE IF NOT EXISTS incident_replaced_parts (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY,
    intervention_type   intervention_type NOT NULL,
    incident_id         BIGINT,
    preventive_order_id BIGINT,
    machine_id          BIGINT NOT NULL,
    location_id         BIGINT NOT NULL,
    technician_id       BIGINT NOT NULL,
    spare_part_id       BIGINT,
    is_out_of_catalog   BOOLEAN NOT NULL DEFAULT FALSE,
    custom_part_name    VARCHAR(255),
    quantity            BIGINT NOT NULL DEFAULT 1,
    unit_cost_snapshot  NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    total_cost_snapshot NUMERIC(10, 2) GENERATED ALWAYS AS (quantity * unit_cost_snapshot) STORED,
    old_part_destination part_destination NOT NULL,
    notes               TEXT,
    installed_at        TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_incident_replaced_parts PRIMARY KEY (id),
    CONSTRAINT fk_replaced_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_replaced_location FOREIGN KEY (location_id)
        REFERENCES locations (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_replaced_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_replaced_preventive FOREIGN KEY (preventive_order_id)
        REFERENCES preventive_orders (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_replaced_spare_part FOREIGN KEY (spare_part_id)
        REFERENCES spare_parts (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_replaced_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_replaced_incident ON incident_replaced_parts (incident_id);
CREATE INDEX IF NOT EXISTS idx_replaced_location_date
    ON incident_replaced_parts (location_id, installed_at);
CREATE INDEX IF NOT EXISTS idx_replaced_machine_part_date
    ON incident_replaced_parts (machine_id, spare_part_id, installed_at);
CREATE INDEX IF NOT EXISTS idx_replaced_preventive
    ON incident_replaced_parts (preventive_order_id);
CREATE INDEX IF NOT EXISTS idx_replaced_technician
    ON incident_replaced_parts (technician_id);
CREATE INDEX IF NOT EXISTS idx_replaced_spare_part
    ON incident_replaced_parts (spare_part_id);

CREATE OR REPLACE TRIGGER trg_no_delete_incident_replaced_parts
    BEFORE DELETE ON incident_replaced_parts
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 17 · refund_requests — reintegros (módulo 8)
-- -----------------------------------------------------------------------------
-- Es la única tabla que ya tenía un guardián anti-borrado en el motor local
-- (`trg_refund_requests_no_hard_delete`, D-8). Aquí no necesita ninguna forma
-- especial: es la misma función `prevent_hard_delete()` que el resto.
--
-- `idx_refund_tracking_token` es un índice redundante que el esquema local
-- declara **además** del único sobre la misma columna. Se refleja a propósito:
-- el contrato §2.3 declara 56 índices secundarios y la correspondencia se
-- certifica sobre columnas indexadas, así que omitirlo dejaría el recuento
-- dependiendo de una interpretación. Es la única redundancia copiada del motor
-- local, y desaparecería el día que el local la retire.

CREATE TABLE IF NOT EXISTS refund_requests (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id             BIGINT,
    machine_id              BIGINT NOT NULL,
    location_id             BIGINT NOT NULL,
    claimant_name           VARCHAR(100) NOT NULL,
    claimant_contact        VARCHAR(100) NOT NULL,
    claimed_amount          NUMERIC(10, 2) NOT NULL,
    product_attempted       VARCHAR(100),
    compensation_method     compensation_method NOT NULL,
    bizum_phone             VARCHAR(15),
    iban                    VARCHAR(34),
    pickup_pin              VARCHAR(4),
    pickup_attempts         SMALLINT NOT NULL DEFAULT 0,
    pickup_locked_until     TIMESTAMPTZ,
    tracking_token          VARCHAR(64) NOT NULL,
    status                  refund_status NOT NULL DEFAULT 'PENDING_INSPECTION',
    technician_finding      technician_finding,
    recovered_amount        NUMERIC(10, 2),
    cash_custody_action     cash_custody_action,
    receptionist_name       VARCHAR(100),
    technician_justification TEXT,
    technician_inspected_at TIMESTAMPTZ,
    technician_id           BIGINT,
    coordinator_decision    approval_decision,
    approved_amount         NUMERIC(10, 2),
    coordinator_justification TEXT,
    coordinator_id          BIGINT,
    payment_reference       VARCHAR(100),
    paid_amount             NUMERIC(10, 2),
    paid_at                 TIMESTAMPTZ,
    hand_delivered_at       TIMESTAMPTZ,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at              TIMESTAMPTZ,
    CONSTRAINT pk_refund_requests PRIMARY KEY (id),
    CONSTRAINT tracking_token UNIQUE (tracking_token),
    CONSTRAINT chk_coordinator_justification_len CHECK (
        coordinator_justification IS NULL OR char_length(trim(coordinator_justification)) >= 20
    ),
    CONSTRAINT chk_technician_justification_len CHECK (
        technician_justification IS NULL OR char_length(trim(technician_justification)) >= 20
    ),
    CONSTRAINT fk_refund_coordinator FOREIGN KEY (coordinator_id)
        REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT fk_refund_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_refund_location FOREIGN KEY (location_id)
        REFERENCES locations (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_refund_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_refund_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_refund_created_at ON refund_requests (created_at);
CREATE INDEX IF NOT EXISTS idx_refund_incident ON refund_requests (incident_id);
CREATE INDEX IF NOT EXISTS idx_refund_status_location ON refund_requests (status, location_id);
CREATE INDEX IF NOT EXISTS idx_refund_tracking_token ON refund_requests (tracking_token);
CREATE INDEX IF NOT EXISTS idx_refund_coordinator ON refund_requests (coordinator_id);
CREATE INDEX IF NOT EXISTS idx_refund_location ON refund_requests (location_id);
CREATE INDEX IF NOT EXISTS idx_refund_machine ON refund_requests (machine_id);
CREATE INDEX IF NOT EXISTS idx_refund_technician ON refund_requests (technician_id);

CREATE OR REPLACE TRIGGER trg_no_delete_refund_requests
    BEFORE DELETE ON refund_requests
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_refund_requests
    BEFORE UPDATE ON refund_requests
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 18 · unclaimed_cash_findings — hallazgos de efectivo no reclamado
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS unclaimed_cash_findings (
    id            BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id   BIGINT NOT NULL,
    machine_id    BIGINT NOT NULL,
    technician_id BIGINT NOT NULL,
    amount        NUMERIC(10, 2) NOT NULL,
    notes         TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_unclaimed_cash_findings PRIMARY KEY (id),
    CONSTRAINT fk_unclaimed_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_unclaimed_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_unclaimed_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_unclaimed_created_at ON unclaimed_cash_findings (created_at);
CREATE INDEX IF NOT EXISTS idx_unclaimed_incident ON unclaimed_cash_findings (incident_id);
CREATE INDEX IF NOT EXISTS idx_unclaimed_machine ON unclaimed_cash_findings (machine_id);
CREATE INDEX IF NOT EXISTS idx_unclaimed_technician ON unclaimed_cash_findings (technician_id);

CREATE OR REPLACE TRIGGER trg_no_delete_unclaimed_cash_findings
    BEFORE DELETE ON unclaimed_cash_findings
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 19 · sanitary_sweep_passes — registro de pasadas del barrido (módulo 11)
-- -----------------------------------------------------------------------------
-- Es la traza de la que el vigilante externo lee `last_pass_at`: una pasada sin
-- fila aquí es una ventana que no se ejecutó, y eso genera alerta (Art. II).
-- Por eso no tiene clave foránea ni actualizaciones: se escribe una vez.

CREATE TABLE IF NOT EXISTS sanitary_sweep_passes (
    id                BIGINT GENERATED ALWAYS AS IDENTITY,
    started_at        TIMESTAMPTZ NOT NULL,
    finished_at       TIMESTAMPTZ,
    candidates        BIGINT NOT NULL DEFAULT 0,
    evaluated         BIGINT NOT NULL DEFAULT 0,
    quarantined_count BIGINT NOT NULL DEFAULT 0,
    contended_count   BIGINT NOT NULL DEFAULT 0,
    failures_count    BIGINT NOT NULL DEFAULT 0,
    duration_ms       NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    CONSTRAINT pk_sanitary_sweep_passes PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_sanitary_sweep_passes_contended
    ON sanitary_sweep_passes (contended_count, started_at);
CREATE INDEX IF NOT EXISTS idx_sanitary_sweep_passes_started
    ON sanitary_sweep_passes (started_at);

CREATE OR REPLACE TRIGGER trg_no_delete_sanitary_sweep_passes
    BEFORE DELETE ON sanitary_sweep_passes
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 20 · sanitary_sweep_contentions — contención leída como aplazamiento
-- -----------------------------------------------------------------------------
-- Una fila por incidencia: el contador de pasadas consecutivas es lo que decide
-- cuándo un bloqueo de fila sostenido deja de ser un aplazamiento técnico y pasa
-- a ser una anomalía que se escala.

CREATE TABLE IF NOT EXISTS sanitary_sweep_contentions (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id         BIGINT NOT NULL,
    machine_id          BIGINT NOT NULL,
    first_detected_at   TIMESTAMPTZ NOT NULL,
    last_detected_at    TIMESTAMPTZ NOT NULL,
    consecutive_passes  BIGINT NOT NULL DEFAULT 1,
    total_passes        BIGINT NOT NULL DEFAULT 1,
    escalated_at        TIMESTAMPTZ,
    resolved_at         TIMESTAMPTZ,
    CONSTRAINT pk_sanitary_sweep_contentions PRIMARY KEY (id),
    CONSTRAINT uq_sanitary_sweep_contention_incident UNIQUE (incident_id),
    CONSTRAINT fk_sanitary_sweep_contention_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sanitary_sweep_contentions_machine
    ON sanitary_sweep_contentions (machine_id);
CREATE INDEX IF NOT EXISTS idx_sanitary_sweep_contentions_open
    ON sanitary_sweep_contentions (resolved_at, escalated_at);

CREATE OR REPLACE TRIGGER trg_no_delete_sanitary_sweep_contentions
    BEFORE DELETE ON sanitary_sweep_contentions
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 21 · notification_outbox — bandeja de salida transaccional (Módulo 14)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_outbox (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id             BIGINT,
    channel                 notification_channel NOT NULL,
    priority                notification_priority NOT NULL DEFAULT 'STANDARD',
    template                notification_template NOT NULL,
    recipient               VARCHAR(255) NOT NULL,
    recipient_role          VARCHAR(32) NOT NULL,
    recipient_user_id       BIGINT,
    recipient_location_id   BIGINT,
    subject                 VARCHAR(255) NOT NULL,
    payload_json            JSONB NOT NULL,
    dedup_key               VARCHAR(160),
    status                  notification_status NOT NULL DEFAULT 'PENDING',
    attempts                SMALLINT NOT NULL DEFAULT 0,
    max_attempts            SMALLINT NOT NULL DEFAULT 5,
    next_attempt_at         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    processing_started_at   TIMESTAMPTZ,
    processed_at            TIMESTAMPTZ,
    last_error              TEXT,
    obsolete_reason         TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at              TIMESTAMPTZ,
    CONSTRAINT pk_notification_outbox PRIMARY KEY (id),
    CONSTRAINT uq_notification_outbox_dedup_key UNIQUE (dedup_key),
    CONSTRAINT fk_outbox_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_outbox_recipient_user FOREIGN KEY (recipient_user_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_outbox_recipient_location FOREIGN KEY (recipient_location_id)
        REFERENCES locations (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_outbox_dispatch_queue
    ON notification_outbox (status, priority, next_attempt_at, id)
    WHERE status IN ('PENDING', 'PENDING_RETRY', 'PROCESSING');

CREATE INDEX IF NOT EXISTS idx_outbox_incident ON notification_outbox (incident_id, status);
CREATE INDEX IF NOT EXISTS idx_outbox_status_created ON notification_outbox (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outbox_channel_status ON notification_outbox (channel, status);

CREATE OR REPLACE TRIGGER trg_no_delete_notification_outbox
    BEFORE DELETE ON notification_outbox
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_notification_outbox
    BEFORE UPDATE ON notification_outbox
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 22 · notification_channel_settings — canal corporativo de emergencias
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_channel_settings (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY,
    webhook_name        VARCHAR(100) NOT NULL DEFAULT 'Canal Central de Emergencias',
    webhook_url         VARCHAR(500),
    is_webhook_enabled  BOOLEAN NOT NULL DEFAULT FALSE,
    last_tested_at      TIMESTAMPTZ,
    last_test_status    VARCHAR(32),
    last_test_error     TEXT,
    updated_by          BIGINT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at          TIMESTAMPTZ,
    CONSTRAINT pk_notification_channel_settings PRIMARY KEY (id),
    CONSTRAINT chk_webhook_url_https CHECK (
        webhook_url IS NULL OR webhook_url ~* '^https://[a-z0-9.-]+\.[a-z]{2,}(:[0-9]+)?(/.*)?$'
    ),
    CONSTRAINT fk_notif_settings_updated_by FOREIGN KEY (updated_by)
        REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE OR REPLACE TRIGGER trg_no_delete_notification_channel_settings
    BEFORE DELETE ON notification_channel_settings
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_notification_channel_settings
    BEFORE UPDATE ON notification_channel_settings
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- =============================================================================
-- SECCIÓN 6 · Tablas 23 a 25 · Zonificación operativa (Módulo 17)
-- =============================================================================
-- Las tablas territoriales se declaran al final por una razón de dependencia y no
-- de importancia: `locations` (Tabla 1) referencia `operational_zones`, de modo que
-- la clave foránea de la sede se añade aquí, cuando el catálogo ya existe. Las
-- Tablas 21 y 22 son las de notificaciones y viven en la Sección 5.
--
-- La declaración es idéntica a `database/supabase_migrations/007_operational_zones.sql`,
-- que es la vía por la que una base ya creada recibe este mismo esquema.

-- -----------------------------------------------------------------------------
-- Tabla 23 · operational_zones — catálogo maestro de zonas operativas (RF-01.1)
-- -----------------------------------------------------------------------------
-- `color_hex` se valida contra `#RRGGBB`: es el token con el que el mapa
-- territorial pinta la zona, y un color inválido dejaría la demarcación sin
-- representación cartográfica.
CREATE TABLE IF NOT EXISTS operational_zones (
    id          BIGINT GENERATED ALWAYS AS IDENTITY,
    code        VARCHAR(50) NOT NULL,
    name        VARCHAR(100) NOT NULL,
    color_hex   VARCHAR(7) NOT NULL DEFAULT '#2560ff',
    description TEXT,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_operational_zones PRIMARY KEY (id),
    CONSTRAINT uq_operational_zones_code UNIQUE (code),
    CONSTRAINT uq_operational_zones_name UNIQUE (name),
    CONSTRAINT chk_operational_zones_code_len CHECK (length(btrim(code)) >= 3),
    CONSTRAINT chk_operational_zones_name_len CHECK (length(btrim(name)) >= 3),
    CONSTRAINT chk_operational_zones_color_format CHECK (color_hex ~* '^#[0-9A-Fa-f]{6}$')
);

CREATE OR REPLACE TRIGGER trg_no_delete_operational_zones
    BEFORE DELETE ON operational_zones
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_operational_zones
    BEFORE UPDATE ON operational_zones
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 24 · operational_zone_postal_codes — mapeo de CPs (RF-01.2, QA 13)
-- -----------------------------------------------------------------------------
-- La unicidad territorial es global **entre filas vivas**: si el CP fuera único
-- por zona, el mismo barrio podría pertenecer a dos demarcaciones y el
-- recomendador tendría dos titulares para una sola sede. Desactivar una zona
-- libera sus CPs con `released_at` (UPDATE), porque el borrado físico está
-- prohibido por el Art. III.1 y el disparador constitucional lo rechaza; por eso
-- la clave primaria es un identificador sustituto y la unicidad viaja en un
-- índice único **parcial** sobre las filas sin liberar.
CREATE TABLE IF NOT EXISTS operational_zone_postal_codes (
    id          BIGINT GENERATED ALWAYS AS IDENTITY,
    postal_code VARCHAR(5) NOT NULL,
    zone_id     BIGINT NOT NULL,
    released_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_operational_zone_postal_codes PRIMARY KEY (id),
    CONSTRAINT chk_postal_code_format CHECK (postal_code ~ '^[0-9]{5}$'),
    CONSTRAINT fk_postal_codes_zone FOREIGN KEY (zone_id)
        REFERENCES operational_zones (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_zone_postal_codes_live
    ON operational_zone_postal_codes (postal_code)
    WHERE released_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_zone_postal_codes_zone_id
    ON operational_zone_postal_codes (zone_id);

CREATE OR REPLACE TRIGGER trg_no_delete_operational_zone_postal_codes
    BEFORE DELETE ON operational_zone_postal_codes
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Herencia territorial de la sede (RF-03.1, RF-03.2, Resolución QA 7)
-- -----------------------------------------------------------------------------
-- Las columnas se declaran en la Tabla 1; la clave foránea se materializa aquí
-- porque exige que `operational_zones` exista. `ON DELETE SET NULL` deja la sede
-- en «Sin Zona Asignada» conservando su historial si la zona desapareciera.
--
-- Las columnas las garantiza la declaración idempotente que acompaña a la creación de
-- `locations` (una base anterior al módulo 17 llega aquí sin ellas y también sin haber
-- podido declarar su clave foránea en línea).
DO $do$
BEGIN
    ALTER TABLE locations
        ADD CONSTRAINT fk_locations_zone FOREIGN KEY (zone_id)
        REFERENCES operational_zones (id) ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;


-- -----------------------------------------------------------------------------
-- Tabla 25 · technician_zone_assignments — cuadrante técnico (RF-02.1)
-- -----------------------------------------------------------------------------
-- La baja es lógica (`removed_at`): el histórico del cuadrante no se borra
-- (Art. III.1) y el reingreso del técnico estrena una vinculación nueva y
-- auditada (Resolución QA 10).
CREATE TABLE IF NOT EXISTS technician_zone_assignments (
    id            BIGINT GENERATED ALWAYS AS IDENTITY,
    technician_id BIGINT NOT NULL,
    zone_id       BIGINT NOT NULL,
    is_primary    BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    removed_at    TIMESTAMPTZ,
    CONSTRAINT pk_technician_zone_assignments PRIMARY KEY (id),
    CONSTRAINT fk_technician_zone_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_technician_zone_zone FOREIGN KEY (zone_id)
        REFERENCES operational_zones (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Unicidad solo sobre vinculaciones vivas: permite reingresos con histórico.
CREATE UNIQUE INDEX IF NOT EXISTS uq_technician_zone_live
    ON technician_zone_assignments (technician_id, zone_id)
    WHERE removed_at IS NULL;

-- Un técnico solo puede ser Titular Principal de una zona viva a la vez (RF-02.1).
CREATE UNIQUE INDEX IF NOT EXISTS uq_technician_primary_zone
    ON technician_zone_assignments (technician_id)
    WHERE is_primary = TRUE AND removed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tech_zone_assignments_zone_id
    ON technician_zone_assignments (zone_id);

CREATE INDEX IF NOT EXISTS idx_tech_zone_assignments_tech_id
    ON technician_zone_assignments (technician_id);

CREATE OR REPLACE TRIGGER trg_no_delete_technician_zone_assignments
    BEFORE DELETE ON technician_zone_assignments
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 41 · restocker_zone_assignments — cuadrante de carga (M31, RF-02.1)
-- -----------------------------------------------------------------------------
-- El cuadrante de carga es independiente del técnico a propósito (D3): una zona
-- tiene a la vez su técnico titular y su reponedor titular sin que la regla de
-- técnico único responsable del Art. V.3 se vea afectada, porque esa regla se
-- evalúa solo sobre `technician_zone_assignments`.
--
-- `role_in_zone` es la forma legible del vínculo y `is_primary` la que consultan
-- los índices parciales; `chk_restocker_zone_role_coherence` impide que se
-- contradigan (QA 1). La baja es lógica (`removed_at`) y el disparador cierra el
-- borrado físico (Art. III.1).
CREATE TABLE IF NOT EXISTS restocker_zone_assignments (
    id            BIGINT GENERATED ALWAYS AS IDENTITY,
    restocker_id  BIGINT NOT NULL,
    zone_id       BIGINT NOT NULL,
    role_in_zone  VARCHAR(10) NOT NULL DEFAULT 'BACKUP',
    is_primary    BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    removed_at    TIMESTAMPTZ,
    CONSTRAINT pk_restocker_zone_assignments PRIMARY KEY (id),
    CONSTRAINT fk_restocker_zone_restocker FOREIGN KEY (restocker_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_restocker_zone_zone FOREIGN KEY (zone_id)
        REFERENCES operational_zones (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_restocker_zone_role_values CHECK (role_in_zone IN ('PRIMARY', 'BACKUP')),
    CONSTRAINT chk_restocker_zone_role_coherence CHECK (
        (role_in_zone = 'PRIMARY' AND is_primary = TRUE)
        OR (role_in_zone = 'BACKUP' AND is_primary = FALSE)
    ),
    CONSTRAINT chk_restocker_zone_removed_order CHECK (
        removed_at IS NULL OR removed_at >= assigned_at
    )
);

-- Unicidad solo sobre vinculaciones vivas: permite reingresos con histórico.
CREATE UNIQUE INDEX IF NOT EXISTS uq_restocker_zone_live
    ON restocker_zone_assignments (restocker_id, zone_id)
    WHERE removed_at IS NULL;

-- Titularidad única: un reponedor es Titular (`PRIMARY`) de una sola zona viva y
-- suplente (`BACKUP`) de cuantas haga falta (RF-02.1, D3).
CREATE UNIQUE INDEX IF NOT EXISTS uq_restocker_primary_zone
    ON restocker_zone_assignments (restocker_id)
    WHERE is_primary = TRUE AND removed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_restocker_zone_assignments_zone_id
    ON restocker_zone_assignments (zone_id);

CREATE INDEX IF NOT EXISTS idx_restocker_zone_assignments_restocker_id
    ON restocker_zone_assignments (restocker_id);

CREATE OR REPLACE TRIGGER trg_no_delete_restocker_zone_assignments
    BEFORE DELETE ON restocker_zone_assignments
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- =============================================================================
-- SECCIÓN 7 · Tablas 26 a 28 · Módulos 18, 19 y 20
-- =============================================================================
-- El saldo vive al final, igual que el catálogo territorial: depende de `users`
-- (Tabla 3) y de `spare_parts` (Tabla 10), que ya existen. La declaración es
-- idéntica a `database/supabase_migrations/009_technician_van_stocks.sql`, que
-- es la vía por la que una base ya creada recibe este mismo esquema.
--
-- No hay columna de coste a propósito: el coste del repuesto se congela inmutable
-- en `incident_replaced_parts.unit_cost_snapshot` (M2, RD-05). Y la cantidad
-- admite negativos a propósito: un descuadre declarado es información operativa,
-- no un error que deba truncarse ni bloquear el cierre de la avería (RD-04).

-- -----------------------------------------------------------------------------
-- Tabla 26 · technician_van_stocks — saldo declarado de la furgoneta (RF-01)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS technician_van_stocks (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY,
    technician_id      BIGINT NOT NULL,
    spare_part_id      BIGINT NOT NULL,
    quantity_available INTEGER NOT NULL DEFAULT 0,
    min_threshold      INTEGER NOT NULL DEFAULT 0,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_technician_van_stocks PRIMARY KEY (id),
    CONSTRAINT uq_van_stock_technician_part UNIQUE (technician_id, spare_part_id),
    CONSTRAINT chk_van_stock_quantity_range CHECK (quantity_available BETWEEN -999 AND 9999),
    CONSTRAINT chk_van_stock_threshold_range CHECK (min_threshold BETWEEN 0 AND 9999),
    CONSTRAINT fk_van_stock_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_van_stock_spare_part FOREIGN KEY (spare_part_id)
        REFERENCES spare_parts (id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_technician_van_stocks_technician_id
    ON technician_van_stocks (technician_id);

CREATE INDEX IF NOT EXISTS idx_technician_van_stocks_spare_part_id
    ON technician_van_stocks (spare_part_id);

CREATE OR REPLACE TRIGGER trg_no_delete_technician_van_stocks
    BEFORE DELETE ON technician_van_stocks
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_technician_van_stocks
    BEFORE UPDATE ON technician_van_stocks
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 27 · incident_service_sheets — conformidad firmada de la intervención (M19)
-- -----------------------------------------------------------------------------
-- QUÉ GUARDA
-- La conformidad del responsable de la sede sobre un cierre correctivo, o la
-- declaración de que no había nadie que firmara. Una fila por resolución: una
-- reapertura genera otra hoja y conserva la anterior, porque la hoja es prueba
-- documental de un día concreto y no un campo del expediente (RD-01, RD-11).
--
-- POR QUÉ EL TRAZO VIVE EN POSTGRES Y NO EN DISCO
-- El disco del contenedor en Render es efímero: una firma guardada en
-- `public/uploads` desaparecería en el siguiente despliegue, y con ella la
-- prueba de que alguien firmó. `signature_png` es un `BYTEA` con los bytes
-- crudos del PNG (RD-03).
--
-- POR QUÉ EL DOCUMENTO ESTÁ CONGELADO
-- `signed_document` es el albarán tal como se firmó: sede, máquina, técnico,
-- diagnóstico, acción y piezas con nombre y cantidad. Si mañana se renombra una
-- sede o se cambia el nombre de una pieza en el catálogo, el papel firmado no
-- cambia. Se compone en la misma sentencia que inserta la hoja, de modo que no
-- pueda contar algo distinto de lo que se escribió en esa transacción (RD-10).
--
-- POR QUÉ NO LLEVA COSTES NI NOTAS
-- El albarán se entrega a la sede y no puede transportar importes, notas
-- internas de taller ni datos de SLA (Art. V.4, RD-04). Lo que no está aquí no
-- se puede filtrar.
--
-- DOS INSTANTES QUE NO SON INTERCAMBIABLES
-- `recorded_at` es cuándo se registró la hoja y ordena el historial.
-- `resolution_at` es cuándo se cerró la avería y **identifica la resolución**:
-- es el ancla que distingue la hoja vigente de las históricas, incluso después
-- de que la avería se reabra y se vuelva a cerrar (RD-11).
--
-- INMUTABILIDAD
-- No hay `UPDATE` ni `DELETE`: el disparador de borrado es el canónico del
-- Art. III.1, y el de actualización bloquea cualquier reescritura de la hoja ya
-- firmada. El `CHECK` de rama es la última línea de defensa si un cliente futuro
-- escribe sin pasar por el validador.
CREATE TABLE IF NOT EXISTS incident_service_sheets (
    id              BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id     BIGINT NOT NULL,
    technician_id   BIGINT NOT NULL,
    signer_name     VARCHAR(120),
    signer_document VARCHAR(20),
    signature_png   BYTEA,
    absence_reason  TEXT,
    resolution_at   TIMESTAMPTZ NOT NULL,
    signed_document JSONB NOT NULL,
    recorded_at     TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_incident_service_sheets PRIMARY KEY (id),
    CONSTRAINT fk_service_sheet_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_service_sheet_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_service_sheet_branch CHECK (
        (
            signature_png IS NOT NULL
            AND signer_name IS NOT NULL
            AND char_length(btrim(signer_name)) >= 3
            AND signer_document IS NOT NULL
            AND char_length(btrim(signer_document)) >= 5
            AND absence_reason IS NULL
        )
        OR
        (
            signature_png IS NULL
            AND signer_name IS NULL
            AND signer_document IS NULL
            AND absence_reason IS NOT NULL
            AND char_length(btrim(absence_reason)) >= 10
        )
    ),
    CONSTRAINT chk_service_sheet_png_size CHECK (
        signature_png IS NULL
        OR (
            octet_length(signature_png) BETWEEN 64 AND 307200
            AND substring(signature_png FROM 1 FOR 8) = decode('89504e470d0a1a0a', 'hex')
        )
    ),
    CONSTRAINT chk_service_sheet_document CHECK (
        jsonb_typeof(signed_document) = 'object'
        AND signed_document ? 'version'
    )
);

CREATE INDEX IF NOT EXISTS idx_service_sheet_incident
    ON incident_service_sheets (incident_id, recorded_at DESC, id DESC);

CREATE OR REPLACE TRIGGER trg_no_delete_incident_service_sheets
    BEFORE DELETE ON incident_service_sheets
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- El `BEFORE DELETE` canónico impide borrar la hoja; este otro impide reescribirla.
-- Sin él, la inmutabilidad sería una convención del código —«no hay método update»— y
-- cualquier ruta con permiso de escritura podría cambiar el firmante de un papel que ya
-- se entregó a la sede en PDF (Art. III.1, invariante 2 de los contratos del Módulo 19).
CREATE OR REPLACE FUNCTION prevent_service_sheet_rewrite()
RETURNS TRIGGER AS $fn$
BEGIN
    RAISE EXCEPTION 'ART_III_1_VIOLATION: la hoja de servicio firmada no admite UPDATE (Art. III.1).'
        USING ERRCODE = '45000';
END;
$fn$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_no_update_incident_service_sheets
    BEFORE UPDATE ON incident_service_sheets
    FOR EACH ROW EXECUTE FUNCTION prevent_service_sheet_rewrite();


-- La bitácora de jornada del Módulo 22 es append-only: ni `DELETE` ni `UPDATE`.
-- El nombre de esta función es el declarado por el contrato del Módulo 22; su
-- cuerpo sirve a cualquier superficie de solo inserción (Art. III.3).
CREATE OR REPLACE FUNCTION prevent_service_sheet_update()
RETURNS TRIGGER AS $fn$
BEGIN
    RAISE EXCEPTION 'ART_III_1_VIOLATION: la bitácora de jornada no admite UPDATE (Art. III.3).'
        USING ERRCODE = '45000';
END;
$fn$ LANGUAGE plpgsql;


-- -----------------------------------------------------------------------------
-- Tabla 28 · incident_satisfaction_surveys — encuesta de satisfacción (M20)
-- -----------------------------------------------------------------------------
-- QUÉ GUARDA
-- La valoración que la sede hace del servicio ya resuelto: una nota entera de 1
-- a 5 estrellas y un comentario opcional de hasta 500 caracteres.
--
-- POR QUÉ EL ANCLA ES EL EPISODIO Y NO LA AVERÍA
-- Una reapertura pone `resolved_at = NULL` y borra el rastro de que hubo una
-- resolución anterior. La unicidad `(incident_id, resolution_at)` conserva la
-- encuesta ya enviada y permite valorar la siguiente resolución como un
-- servicio distinto (RD-01). `resolution_at` se copia de `incidents.resolved_at`
-- en la misma transacción que inserta la fila, nunca de `now()` (RF-02.6).
--
-- POR QUÉ EL NOMBRE DEL TÉCNICO ESTÁ CONGELADO
-- La métrica agrupa por técnico. Si el nombre se leyera de `users` en cada
-- consulta, un renombrado reescribiría la historia de todas sus valoraciones
-- (R8, Art. III.3).
--
-- POR QUÉ NO HAY DATOS DEL RESPONDIENTE
-- La encuesta se firma con la sede. El Art. V.4 manda minimizar y la métrica no
-- necesita identificar a la persona que pulsó las estrellas (R2).
--
-- INMUTABILIDAD
-- No hay `UPDATE` ni `DELETE`: el disparador de borrado es el canónico del
-- Art. III.1 y el de actualización bloquea cualquier reescritura de la respuesta
-- ya enviada (RD-06).
CREATE TABLE IF NOT EXISTS incident_satisfaction_surveys (
    id                       BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id              BIGINT NOT NULL,
    location_id              BIGINT NOT NULL,
    technician_id            BIGINT,
    technician_name_snapshot VARCHAR(100),
    resolution_at            TIMESTAMPTZ NOT NULL,
    rating                   SMALLINT NOT NULL,
    comment                  VARCHAR(500),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_incident_satisfaction_surveys PRIMARY KEY (id),
    CONSTRAINT fk_survey_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_survey_location FOREIGN KEY (location_id)
        REFERENCES locations (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_survey_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT uq_survey_episode UNIQUE (incident_id, resolution_at),
    CONSTRAINT chk_survey_rating CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT chk_survey_comment CHECK (
        comment IS NULL OR (char_length(btrim(comment)) BETWEEN 1 AND 500)
    )
);

CREATE INDEX IF NOT EXISTS idx_surveys_resolution_at
    ON incident_satisfaction_surveys (resolution_at);

CREATE INDEX IF NOT EXISTS idx_surveys_location
    ON incident_satisfaction_surveys (location_id, resolution_at);

CREATE INDEX IF NOT EXISTS idx_surveys_technician
    ON incident_satisfaction_surveys (technician_id, resolution_at);

CREATE OR REPLACE TRIGGER trg_no_delete_incident_satisfaction_surveys
    BEFORE DELETE ON incident_satisfaction_surveys
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- El `BEFORE DELETE` canónico impide borrar la respuesta; este otro impide
-- reescribirla. Sin él, la inmutabilidad sería una convención del código y
-- cualquier ruta con permiso de escritura podría cambiar una nota ya enviada
-- (Art. III.1, RD-06).
CREATE OR REPLACE FUNCTION prevent_satisfaction_survey_rewrite()
RETURNS TRIGGER AS $fn$
BEGIN
    RAISE EXCEPTION 'ART_III_1_VIOLATION: la encuesta de satisfacción no admite UPDATE (Art. III.1).'
        USING ERRCODE = '45000';
END;
$fn$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_no_update_incident_satisfaction_surveys
    BEFORE UPDATE ON incident_satisfaction_surveys
    FOR EACH ROW EXECUTE FUNCTION prevent_satisfaction_survey_rewrite();


-- -----------------------------------------------------------------------------
-- Tabla 29 · technician_absences — ausencias de técnicos (M21)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS technician_absences (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY,
    technician_id         BIGINT NOT NULL,
    reason                VARCHAR(30) NOT NULL,
    starts_at             TIMESTAMPTZ NOT NULL,
    ends_at               TIMESTAMPTZ NOT NULL,
    notes                 TEXT,
    created_by            BIGINT NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cancelled_at          TIMESTAMPTZ,
    cancelled_by          BIGINT,
    cancellation_reason   TEXT,

    CONSTRAINT pk_technician_absences PRIMARY KEY (id),
    CONSTRAINT fk_tech_absences_user FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_tech_absences_creator FOREIGN KEY (created_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_tech_absences_canceller FOREIGN KEY (cancelled_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_tech_absences_dates CHECK (ends_at >= starts_at),
    CONSTRAINT chk_tech_absences_reason CHECK (
        reason IN ('VACATION', 'SICK_LEAVE', 'TRAINING', 'PERSONAL_LEAVE', 'COMPENSATORY', 'OTHER')
    ),
    CONSTRAINT chk_tech_absences_cancellation CHECK (
        (cancelled_at IS NULL AND cancelled_by IS NULL AND cancellation_reason IS NULL)
        OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND char_length(btrim(cancellation_reason)) >= 5)
    )
);

CREATE INDEX IF NOT EXISTS idx_tech_absences_lookup 
    ON technician_absences (technician_id, starts_at, ends_at)
    WHERE cancelled_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tech_absences_status 
    ON technician_absences (starts_at, ends_at)
    WHERE cancelled_at IS NULL;

-- Una sola ausencia viva por técnico en cada instante. El predicado parcial
-- libera el rango al cancelar sin borrar la fila (Art. III.1).
DO $do$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conname = 'ex_technician_absences_no_overlap'
           AND conrelid = 'technician_absences'::regclass
    ) THEN
        ALTER TABLE technician_absences
            ADD CONSTRAINT ex_technician_absences_no_overlap
            EXCLUDE USING gist (
                technician_id WITH =,
                tstzrange(starts_at, ends_at, '[)') WITH &&
            ) WHERE (cancelled_at IS NULL);
    END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

CREATE OR REPLACE TRIGGER trg_no_delete_technician_absences
    BEFORE DELETE ON technician_absences
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 30 · technician_shifts — ciclo de turno y jornada (M21)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS technician_shifts (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY,
    technician_id         BIGINT NOT NULL,
    shift_date            DATE NOT NULL DEFAULT CURRENT_DATE,
    status                VARCHAR(20) NOT NULL DEFAULT 'ON_SHIFT',
    started_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    meal_break_started_at TIMESTAMPTZ,
    meal_break_ended_at   TIMESTAMPTZ,
    meal_break_seconds    INT NOT NULL DEFAULT 0,
    closed_at             TIMESTAMPTZ,
    closed_by             BIGINT,
    close_reason          TEXT,
    original_started_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    original_closed_at    TIMESTAMPTZ,
    original_meal_break_seconds INT,
    is_force_closed       BOOLEAN NOT NULL DEFAULT FALSE,
    is_adjusted           BOOLEAN NOT NULL DEFAULT FALSE,
    adjusted_at           TIMESTAMPTZ,
    adjusted_by           BIGINT,
    adjustment_reason     TEXT,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_technician_shifts PRIMARY KEY (id),
    CONSTRAINT fk_tech_shifts_user FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_tech_shifts_closer FOREIGN KEY (closed_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_tech_shifts_adjuster FOREIGN KEY (adjusted_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_tech_shifts_status CHECK (
        status IN ('ON_SHIFT', 'MEAL_BREAK', 'OFF_SHIFT')
    ),
    CONSTRAINT chk_tech_shifts_meal_order CHECK (
        meal_break_ended_at IS NULL OR (meal_break_started_at IS NOT NULL AND meal_break_ended_at >= meal_break_started_at)
    ),
    CONSTRAINT chk_tech_shifts_close_order CHECK (
        closed_at IS NULL OR closed_at >= started_at
    ),
    CONSTRAINT chk_tech_shifts_meal_seconds CHECK (
        meal_break_seconds >= 0
        AND (
            closed_at IS NULL
            OR meal_break_seconds <= EXTRACT(EPOCH FROM (closed_at - started_at))::INT
        )
    ),
    CONSTRAINT chk_tech_shifts_adjustment_consistency CHECK (
        (is_adjusted = FALSE AND adjusted_at IS NULL AND adjusted_by IS NULL AND adjustment_reason IS NULL)
        OR (
            is_adjusted = TRUE
            AND adjusted_at IS NOT NULL
            AND adjusted_by IS NOT NULL
            AND char_length(btrim(adjustment_reason)) >= 20
        )
    )
);

-- Restricción de concurrencia: Máximo un turno abierto simultáneo por técnico (Resolución R3)
-- Soporta turno partido y emergencias porque un técnico puede tener varios turnos cerrados al día.
CREATE UNIQUE INDEX IF NOT EXISTS uq_tech_shifts_single_active 
    ON technician_shifts (technician_id)
    WHERE closed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tech_shifts_lookup 
    ON technician_shifts (technician_id, shift_date);

CREATE OR REPLACE TRIGGER trg_touch_technician_shifts
    BEFORE UPDATE ON technician_shifts
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE OR REPLACE TRIGGER trg_no_delete_technician_shifts
    BEFORE DELETE ON technician_shifts
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 31 · technician_shift_logs — bitácora inmutable de jornada (M22)
-- -----------------------------------------------------------------------------
-- QUÉ GUARDA
--   La secuencia append-only de los seis eventos canónicos del turno: inicio,
--   pausa de comida, reanudación, cierre del técnico, cierre forzado de
--   Coordinación y rectificación administrativa. Cada fila conserva el estado
--   previo y el resultante, de modo que una rectificación posterior nunca
--   borra la marca original (Art. III.3).
--
-- POR QUÉ NO HAY `UPDATE` NI `DELETE`
--   La bitácora es prueba documental del fichaje. `prevent_hard_delete()`
--   levanta el 45000 ante un borrado y `prevent_service_sheet_update()` hace lo
--   mismo ante una reescritura. La corrección se expresa añadiendo un evento
--   nuevo, no editando el anterior.
CREATE TABLE IF NOT EXISTS technician_shift_logs (
    id              BIGINT GENERATED ALWAYS AS IDENTITY,
    shift_id        BIGINT NOT NULL,
    technician_id   BIGINT NOT NULL,
    event_type      VARCHAR(30) NOT NULL,
    actor_user_id   BIGINT NOT NULL,
    effective_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    previous_state  JSONB,
    new_state       JSONB NOT NULL,
    reason          TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_technician_shift_logs PRIMARY KEY (id),
    CONSTRAINT fk_shift_logs_shift FOREIGN KEY (shift_id)
        REFERENCES technician_shifts (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_shift_logs_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_shift_logs_actor FOREIGN KEY (actor_user_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_shift_logs_event_type CHECK (
        event_type IN (
            'START_SHIFT',
            'PAUSE_MEAL',
            'RESUME_SHIFT',
            'CLOSE_SHIFT',
            'FORCE_CLOSE_SHIFT',
            'ADJUST_SHIFT'
        )
    ),
    CONSTRAINT chk_shift_logs_adjust_reason CHECK (
        event_type <> 'ADJUST_SHIFT'
        OR (reason IS NOT NULL AND char_length(btrim(reason)) >= 20)
    )
);

CREATE INDEX IF NOT EXISTS idx_tech_shift_logs_shift
    ON technician_shift_logs (shift_id, created_at);

CREATE INDEX IF NOT EXISTS idx_tech_shift_logs_tech
    ON technician_shift_logs (technician_id, created_at);

CREATE OR REPLACE TRIGGER trg_no_delete_technician_shift_logs
    BEFORE DELETE ON technician_shift_logs
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_no_update_technician_shift_logs
    BEFORE UPDATE ON technician_shift_logs
    FOR EACH ROW EXECUTE FUNCTION prevent_service_sheet_update();


-- -----------------------------------------------------------------------------
-- Tabla 32 · van_restock_orders — cabecera del albarán de carga (M23)
-- -----------------------------------------------------------------------------
-- QUÉ GUARDA
--   La orden formal con la que Coordinación pide a almacén la reposición de una
--   furgoneta. El técnico destinatario es único, el ciclo tiene cuatro estados
--   (PENDING_PICKING, DISPATCHED, CONFIRMED_BY_TECH y CANCELLED) y cada rama
--   conserva sus propias marcas de actor e instante.
--
-- POR QUÉ EL ÍNDICE PARCIAL ES ÚNICO
--   D3 prohíbe que un técnico tenga dos órdenes abiertas a la vez. El índice
--   parcial lo garantiza en el motor y no sólo en el servicio: dos peticiones
--   concurrentes no pueden emitir dos cajas para la misma furgoneta.
--
-- POR QUÉ LA CANCELACIÓN EXIGE 20 CARACTERES
--   Art. V.1: una orden abierta puede tener material físico reservado. Cancelar
--   sin justificar dejaría una caja sin destino conocido, así que el `CHECK`
--   exige el mismo mínimo real (`btrim`) que valida el dominio.
CREATE TABLE IF NOT EXISTS van_restock_orders (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY,
    technician_id       BIGINT NOT NULL,
    status              VARCHAR(30) NOT NULL DEFAULT 'PENDING_PICKING',
    notes               TEXT,
    created_by          BIGINT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    dispatched_by       BIGINT,
    dispatched_at       TIMESTAMPTZ,
    confirmed_by        BIGINT,
    confirmed_at        TIMESTAMPTZ,
    cancelled_by        BIGINT,
    cancelled_at        TIMESTAMPTZ,
    cancellation_reason TEXT,
    reception_note      TEXT,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_van_restock_orders PRIMARY KEY (id),
    CONSTRAINT fk_van_restock_orders_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_van_restock_orders_creator FOREIGN KEY (created_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_van_restock_orders_dispatcher FOREIGN KEY (dispatched_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_van_restock_orders_confirmer FOREIGN KEY (confirmed_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_van_restock_orders_canceller FOREIGN KEY (cancelled_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_van_restock_orders_status CHECK (
        status IN ('PENDING_PICKING', 'DISPATCHED', 'CONFIRMED_BY_TECH', 'CANCELLED')
    ),
    CONSTRAINT chk_van_restock_orders_dispatch_consistency CHECK (
        (status = 'PENDING_PICKING' AND dispatched_at IS NULL AND dispatched_by IS NULL)
        OR (status IN ('DISPATCHED', 'CONFIRMED_BY_TECH') AND dispatched_at IS NOT NULL AND dispatched_by IS NOT NULL)
        OR (status = 'CANCELLED')
    ),
    CONSTRAINT chk_van_restock_orders_confirm_consistency CHECK (
        (status = 'CONFIRMED_BY_TECH' AND confirmed_at IS NOT NULL AND confirmed_by IS NOT NULL)
        OR (status <> 'CONFIRMED_BY_TECH' AND confirmed_at IS NULL AND confirmed_by IS NULL)
    ),
    CONSTRAINT chk_van_restock_orders_cancel_consistency CHECK (
        (status <> 'CANCELLED' AND cancelled_at IS NULL AND cancelled_by IS NULL AND cancellation_reason IS NULL)
        OR (
            status = 'CANCELLED'
            AND cancelled_at IS NOT NULL
            AND cancelled_by IS NOT NULL
            AND cancellation_reason IS NOT NULL
            AND char_length(btrim(cancellation_reason)) >= 20
        )
    ),
    CONSTRAINT chk_van_restock_orders_reception_note CHECK (
        reception_note IS NULL OR char_length(btrim(reception_note)) BETWEEN 1 AND 500
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_van_restock_open_per_tech
    ON van_restock_orders (technician_id)
    WHERE status IN ('PENDING_PICKING', 'DISPATCHED');

CREATE INDEX IF NOT EXISTS idx_van_restock_orders_tech_status
    ON van_restock_orders (technician_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_van_restock_orders_status_created
    ON van_restock_orders (status, created_at DESC);

CREATE OR REPLACE TRIGGER trg_touch_van_restock_orders
    BEFORE UPDATE ON van_restock_orders
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE OR REPLACE TRIGGER trg_no_delete_van_restock_orders
    BEFORE DELETE ON van_restock_orders
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 33 · van_restock_order_items — líneas del albarán de carga (M23)
-- -----------------------------------------------------------------------------
-- QUÉ GUARDA
--   Cada referencia de la orden con los snapshots que explican por qué se pidió
--   (saldo y umbral del vehículo, unidades pedidas en averías), la cantidad
--   solicitada, la realmente despachada por almacén y el motivo de inclusión.
--
-- POR QUÉ HAY BAJA LÓGICA
--   Retirar una pieza durante la edición no puede borrar la fila: el historial
--   de la orden es prueba documental (Art. III.1). `removed_at` y `removed_by`
--   se mueven siempre juntos (QA 1) y la reactivación consiste en devolverlos a
--   NULL; el índice de líneas vivas sirve la hoja A4 y el despacho.
--
-- POR QUÉ LA CANTIDAD TIENE DOBLE COTA
--   La unidad mínima es 1 al solicitar y 0 al despachar (una referencia puede
--   estar agotada en almacén), y ninguna de las dos supera 9.999. El tope del
--   saldo proyectado se valida además en el dominio, porque depende del stock
--   vivo del vehículo y no sólo de esta fila.
CREATE TABLE IF NOT EXISTS van_restock_order_items (
    id                           BIGINT GENERATED ALWAYS AS IDENTITY,
    order_id                     BIGINT NOT NULL,
    spare_part_id                BIGINT NOT NULL,
    part_code_snapshot           VARCHAR(64),
    part_name_snapshot           VARCHAR(150),
    category_snapshot            VARCHAR(30),
    current_quantity_snapshot    INTEGER NOT NULL DEFAULT 0,
    min_threshold_snapshot       INTEGER NOT NULL DEFAULT 0,
    pending_request_qty_snapshot INTEGER NOT NULL DEFAULT 0,
    requested_qty                INTEGER NOT NULL DEFAULT 1,
    dispatched_qty               INTEGER,
    reason                       VARCHAR(30) NOT NULL DEFAULT 'MANUAL',
    removed_at                   TIMESTAMPTZ,
    removed_by                   BIGINT,
    created_at                   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_van_restock_order_items PRIMARY KEY (id),
    CONSTRAINT uq_van_restock_order_item_part UNIQUE (order_id, spare_part_id),
    CONSTRAINT fk_van_restock_items_order FOREIGN KEY (order_id)
        REFERENCES van_restock_orders (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_van_restock_items_part FOREIGN KEY (spare_part_id)
        REFERENCES spare_parts (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_van_restock_items_remover FOREIGN KEY (removed_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_van_restock_items_current_snapshot CHECK (
        current_quantity_snapshot BETWEEN -999 AND 9999
    ),
    CONSTRAINT chk_van_restock_items_threshold_snapshot CHECK (
        min_threshold_snapshot BETWEEN 0 AND 9999
    ),
    CONSTRAINT chk_van_restock_items_pending_snapshot CHECK (
        pending_request_qty_snapshot BETWEEN 0 AND 9999
    ),
    CONSTRAINT chk_van_restock_items_requested_qty CHECK (
        requested_qty BETWEEN 1 AND 9999
    ),
    CONSTRAINT chk_van_restock_items_dispatched_qty CHECK (
        dispatched_qty IS NULL OR (dispatched_qty BETWEEN 0 AND 9999)
    ),
    CONSTRAINT chk_van_restock_items_reason CHECK (
        reason IN ('LOW_STOCK', 'PENDING_REQUEST', 'BOTH', 'MANUAL')
    ),
    CONSTRAINT chk_van_restock_items_removed_consistency CHECK (
        (removed_at IS NULL AND removed_by IS NULL)
        OR (removed_at IS NOT NULL AND removed_by IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_van_restock_items_order
    ON van_restock_order_items (order_id)
    WHERE removed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_van_restock_items_part
    ON van_restock_order_items (spare_part_id);

CREATE OR REPLACE TRIGGER trg_touch_van_restock_order_items
    BEFORE UPDATE ON van_restock_order_items
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE OR REPLACE TRIGGER trg_no_delete_van_restock_order_items
    BEFORE DELETE ON van_restock_order_items
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();


-- -----------------------------------------------------------------------------
-- Tabla 34 · offline_sync_mutations — libro de operaciones sincronizadas (M24)
-- -----------------------------------------------------------------------------
-- QUÉ GUARDA
--   Una fila por operación que el dispositivo encoló sin cobertura y el servidor
--   acabó aplicando (o volcando como conflicto). `client_mutation_id` la genera
--   el teléfono y, junto al técnico, es la clave de idempotencia: un reintento
--   por señal intermitente devuelve el resultado ya guardado en lugar de repetir
--   el descuento de repuestos, el comentario o el albarán (RF-04.2).
--
-- POR QUÉ TRES MARCAS TEMPORALES
--   `client_occurred_at` es lo que el reloj del dispositivo declaró,
--   `effective_occurred_at` el instante que el servidor aplicó tras resolver el
--   desfase y `synced_at` cuándo llegó la operación. El primero sin el segundo no
--   prueba que hubo ajuste; el segundo sin el primero borra el tiempo real in
--   situ de la métrica (QA 4).
--
-- POR QUÉ LA PARADA ES POLIMÓRFICA Y SIN CLAVE FORÁNEA
--   `stop_type` discrimina entre avería y orden preventiva, dos tablas con
--   secuencias independientes. Una FK doble exigiría dos columnas anulables más
--   un CHECK de exclusividad para expresar lo mismo. La aplicación escribe esta
--   fila dentro de la transacción del cambio de estado, nunca suelta, y el
--   catálogo cerrado de `stop_type` es el que cierra la forma.
--
-- POR QUÉ `response_payload` ES JSONB
--   Es la respuesta que el reintento recibe literalmente, para que el cliente
--   reconstruya el albarán o el identificador del comentario sin volver a
--   pedirlos. Su forma la dicta el contrato del endpoint, no esta tabla.
CREATE TABLE IF NOT EXISTS offline_sync_mutations (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY,
    technician_id           BIGINT NOT NULL,
    client_mutation_id      VARCHAR(64) NOT NULL,
    stop_type               VARCHAR(20) NOT NULL,
    stop_id                 BIGINT NOT NULL,
    operation_type          VARCHAR(40) NOT NULL,
    outcome_status          VARCHAR(30) NOT NULL DEFAULT 'APPLIED',
    client_occurred_at      TIMESTAMPTZ NOT NULL,
    chain_started_at        TIMESTAMPTZ,
    effective_occurred_at   TIMESTAMPTZ NOT NULL,
    synced_at               TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    clock_skew_adjusted     BOOLEAN NOT NULL DEFAULT FALSE,
    sanitary_seal_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    response_http_status    INT NOT NULL DEFAULT 200,
    response_payload        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_offline_sync_mutations PRIMARY KEY (id),
    CONSTRAINT fk_offline_sync_mutations_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT uq_offline_sync_tech_mutation UNIQUE (technician_id, client_mutation_id),
    CONSTRAINT chk_offline_sync_mutation_id_format CHECK (
        char_length(btrim(client_mutation_id)) BETWEEN 8 AND 64
        AND client_mutation_id ~ '^[A-Za-z0-9_.:-]+$'
    ),
    CONSTRAINT chk_offline_sync_stop_type CHECK (
        -- `MACHINE` cubre el escalado al SAT desde una máquina sin ticket previo
        -- (Módulo 36, RF-05.1, Rama B).
        stop_type IN ('INCIDENT', 'PREVENTIVE_ORDER', 'MACHINE')
    ),
    CONSTRAINT chk_offline_sync_operation_type CHECK (
        operation_type IN (
            'START_INCIDENT',
            'RESUME_INCIDENT_PENDING_INFO',
            'PAUSE_INCIDENT_PARTS',
            'PAUSE_INCIDENT_PENDING_INFO',
            'RESOLVE_INCIDENT',
            'START_PREVENTIVE',
            'COMPLETE_PREVENTIVE',
            'REINSPECT_PREVENTIVE',
            'ADD_INCIDENT_COMMENT',
            -- Mutaciones móviles del reponedor (Módulo 36, C2).
            'START_L1_INCIDENT',
            'RESOLVE_L1_INCIDENT',
            'ESCALATE_INCIDENT_TO_SAT',
            -- Omisión de parada desde la cola Offline PWA (Módulo 37, C3).
            'SKIP_RESTOCK_STOP'
        )
    ),
    CONSTRAINT chk_offline_sync_outcome_status CHECK (
        outcome_status IN ('APPLIED', 'CONFLICT_DUMPED', 'DEACTIVATED_ACCOUNT_DUMP')
    )
);

CREATE INDEX IF NOT EXISTS idx_offline_sync_mutations_stop
    ON offline_sync_mutations (stop_type, stop_id, synced_at DESC);

CREATE INDEX IF NOT EXISTS idx_offline_sync_mutations_tech_synced
    ON offline_sync_mutations (technician_id, synced_at DESC);

CREATE OR REPLACE TRIGGER trg_no_delete_offline_sync_mutations
    BEFORE DELETE ON offline_sync_mutations
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- =============================================================================
-- Módulo 26 · Historial Completo de Reasignaciones y Cadena de Custodia
-- ----------------------------------------------------------------------------
-- POR QUÉ
--   El expediente solo conservaba al técnico actual: quién tuvo la avería, en
--   qué orden, cuánto tiempo la retuvo y por qué salió de su cartera se perdía
--   en las notas. La Tabla 37 conserva cada tramo de custodia con los snapshots
--   congelados de los actores (D2, Art. III.3) y el motor —no solo el servicio—
--   garantiza que jamás exista más de un custodio activo simultáneo (Art. V.3).
--
-- QUÉ DECLARA
--   1. Los tipos `incident_assignment_source` e `incident_unassignment_reason_type`.
--   2. La Tabla 37 `incident_assignments` con coherencia todo-o-nada entre tramo
--      abierto y cerrado y suelo temporal `unassigned_at >= assigned_at` (QA 4).
--   3. El índice único parcial `uq_incident_assignments_active_custody` (Art. V.3).
--   4. `trg_no_delete_incident_assignments` (Art. III.1) y
--      `trg_immutable_incident_assignments` (Art. III.3, EARS 01.3).
--   5. El backfill idempotente de expedientes anteriores (D4, QA 5).
-- La declaración es la misma que la migración `022_incident_assignments_custody_chain.sql`.
-- ----------------------------------------------------------------------------

DO $do$
BEGIN
    CREATE TYPE incident_assignment_source AS ENUM (
        'COORDINATOR_ASSIGN',
        'COORDINATOR_REASSIGN',
        'ABSENCE_COVERAGE_REASSIGN',
        'OPPORTUNISTIC_NEW',
        'OPPORTUNISTIC_ASSUMED',
        'OPPORTUNISTIC_TAKEOVER',
        'OPPORTUNISTIC_WARRANTY_REOPEN',
        'SHIFT_HANDOVER',
        'SANITARY_FAILSAFE_GUARD',
        -- Módulo 36 · canales de custodia de la sinergia reponedor ↔ SAT (QA-AMB-02).
        'RESTOCKER_ESCALATION_TO_SAT',
        'RESTOCKER_SHIFT_HANDOVER',
        'QR_AUTO_ESCALATION_TO_SAT',
        'WARRANTY_REOPEN_ESCALATION_TO_SAT'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE incident_unassignment_reason_type AS ENUM (
        'REASSIGNED_BY_COORDINATOR',
        'ABSENCE_COVERAGE_REASSIGN',
        'TAKEN_OVER_IN_SITU',
        'SHIFT_HANDOVER',
        'SANITARY_FAILSAFE_GUARD',
        'SANITARY_FAILSAFE_UNASSIGNED',
        'RESOLVED',
        'CHRONIC_REPLACEMENT_CLOSED',
        'WARRANTY_REOPENED',
        'CANCELLED',
        -- Módulo 36 · salidas de custodia del reponedor (QA-AMB-02).
        'ESCALATED_TO_SAT_BY_RESTOCKER',
        'QR_AUTO_ESCALATED_TO_SAT',
        'RESTOCKER_SHIFT_HANDOVER'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

CREATE TABLE IF NOT EXISTS incident_assignments (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_id                 BIGINT NOT NULL,
    technician_id               BIGINT NOT NULL,
    technician_name_snapshot    VARCHAR(150) NOT NULL,
    technician_code_snapshot    VARCHAR(32) NOT NULL DEFAULT 'SIN-CODIGO',
    assigned_by                 BIGINT,
    assigned_by_name_snapshot   VARCHAR(150) NOT NULL DEFAULT 'Coordinación / Sistema',
    assignment_source           incident_assignment_source NOT NULL,
    assigned_at                 TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    unassigned_by               BIGINT,
    unassigned_by_name_snapshot VARCHAR(150),
    unassignment_reason_type    incident_unassignment_reason_type,
    reassignment_reason         TEXT,
    unassigned_at               TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_incident_assignments PRIMARY KEY (id),
    CONSTRAINT fk_incident_assignments_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_incident_assignments_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_incident_assignments_assigned_by FOREIGN KEY (assigned_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_incident_assignments_unassigned_by FOREIGN KEY (unassigned_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    -- Un tramo sin nombre legible no es auditable y dejaría un hueco mudo (R5).
    CONSTRAINT chk_incident_assignments_snapshots_not_empty CHECK (
        char_length(btrim(technician_name_snapshot)) BETWEEN 1 AND 150
        AND char_length(btrim(technician_code_snapshot)) BETWEEN 1 AND 32
        AND char_length(btrim(assigned_by_name_snapshot)) BETWEEN 1 AND 150
        AND (
            unassigned_by_name_snapshot IS NULL
            OR char_length(btrim(unassigned_by_name_snapshot)) BETWEEN 1 AND 150
        )
    ),
    -- O están todos los datos de salida, o no está ninguno (EARS 01.2, R5, QA 4).
    CONSTRAINT chk_incident_assignments_closure_coherence CHECK (
        (
            unassigned_at IS NULL
            AND unassignment_reason_type IS NULL
            AND unassigned_by IS NULL
            AND unassigned_by_name_snapshot IS NULL
            AND reassignment_reason IS NULL
        )
        OR (
            unassigned_at IS NOT NULL
            AND unassignment_reason_type IS NOT NULL
            AND unassigned_by_name_snapshot IS NOT NULL
            AND reassignment_reason IS NOT NULL
            AND char_length(btrim(reassignment_reason)) BETWEEN 1 AND 1000
            AND unassigned_at >= assigned_at
        )
    )
);

-- Art. V.3 y EARS 01.1: a lo sumo un único tramo abierto por incidencia.
CREATE UNIQUE INDEX IF NOT EXISTS uq_incident_assignments_active_custody
    ON incident_assignments (incident_id)
    WHERE unassigned_at IS NULL;

-- RNF-01: la línea de tiempo se lee ordenada sin ordenar en memoria.
CREATE INDEX IF NOT EXISTS idx_incident_assignments_incident_timeline
    ON incident_assignments (incident_id, assigned_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_incident_assignments_technician
    ON incident_assignments (technician_id, assigned_at DESC);

-- Art. III.1: prohibición absoluta de borrado físico.
CREATE OR REPLACE TRIGGER trg_no_delete_incident_assignments
    BEFORE DELETE ON incident_assignments
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- Art. III.3 y EARS 01.3: apertura y snapshots inmutables; un tramo cerrado no
-- admite ningún cambio posterior.
CREATE OR REPLACE FUNCTION enforce_incident_assignments_immutability()
RETURNS TRIGGER AS $fn$
BEGIN
    IF OLD.unassigned_at IS NOT NULL THEN
        RAISE EXCEPTION 'ART_III_3_VIOLATION: Un tramo de custodia ya cerrado en incident_assignments es inmutable y no admite modificaciones (EARS 01.3).'
            USING ERRCODE = '45000';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
        OR NEW.incident_id IS DISTINCT FROM OLD.incident_id
        OR NEW.technician_id IS DISTINCT FROM OLD.technician_id
        OR NEW.technician_name_snapshot IS DISTINCT FROM OLD.technician_name_snapshot
        OR NEW.technician_code_snapshot IS DISTINCT FROM OLD.technician_code_snapshot
        OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by
        OR NEW.assigned_by_name_snapshot IS DISTINCT FROM OLD.assigned_by_name_snapshot
        OR NEW.assignment_source IS DISTINCT FROM OLD.assignment_source
        OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION 'ART_III_3_VIOLATION: Los datos de apertura y snapshots de un tramo en incident_assignments son inmutables tras su creación (EARS 01.3).'
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$fn$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_immutable_incident_assignments
    BEFORE UPDATE ON incident_assignments
    FOR EACH ROW EXECUTE FUNCTION enforce_incident_assignments_immutability();

-- Backfill idempotente de expedientes anteriores al módulo (D4, QA 5): solo
-- incidencias con técnico y sin ningún tramo. Un expediente ya terminado se
-- sella con su desenlace para que ningún cierre deje custodia abierta.
INSERT INTO incident_assignments (
    incident_id,
    technician_id,
    technician_name_snapshot,
    technician_code_snapshot,
    assigned_by,
    assigned_by_name_snapshot,
    assignment_source,
    assigned_at,
    unassigned_by,
    unassigned_by_name_snapshot,
    unassignment_reason_type,
    reassignment_reason,
    unassigned_at,
    created_at
)
SELECT
    i.id,
    u.id,
    u.name,
    COALESCE(NULLIF(btrim(u.operator_code), ''), 'SIN-CODIGO'),
    NULL,
    'Coordinación / Sistema',
    'COORDINATOR_ASSIGN'::incident_assignment_source,
    COALESCE(i.assigned_at, i.created_at),
    NULL,
    CASE
        WHEN i.status IN ('RESOLVED', 'CLOSED', 'CANCELLED') THEN 'Coordinación / Sistema'
    END,
    CASE
        WHEN i.status = 'CANCELLED' THEN 'CANCELLED'::incident_unassignment_reason_type
        WHEN i.status IN ('RESOLVED', 'CLOSED') THEN 'RESOLVED'::incident_unassignment_reason_type
    END,
    CASE
        WHEN i.status = 'CANCELLED' THEN left(
            COALESCE(NULLIF(btrim(i.cancellation_reason), ''), 'Registro histórico previo'),
            1000
        )
        WHEN i.status IN ('RESOLVED', 'CLOSED') THEN left(
            COALESCE(NULLIF(btrim(i.resolution_diagnosis), ''), 'Registro histórico previo'),
            1000
        )
    END,
    CASE
        WHEN i.status IN ('RESOLVED', 'CLOSED', 'CANCELLED') THEN GREATEST(
            COALESCE(i.assigned_at, i.created_at),
            COALESCE(i.resolved_at, i.cancelled_at, i.closed_at, i.created_at)
        )
    END,
    COALESCE(i.assigned_at, i.created_at)
FROM incidents i
JOIN users u ON u.id = i.assigned_technician_id
WHERE i.assigned_technician_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
        FROM incident_assignments a
       WHERE a.incident_id = i.id
  );

-- ============================================================================
-- MÓDULO 27 · BANDEJA DE TALLER CENTRAL PARA PIEZAS RECUPERADAS
-- ============================================================================
-- Bloque de convergencia del esquema de arranque. Declara exactamente lo mismo
-- que la migración `023_workshop_repair_items.sql` para que una base creada
-- desde cero y una base migrada converjan sin diferencias:
--   1. Los tipos `workshop_repair_status` y `workshop_restock_destination`.
--   2. El valor `WORKSHOP_REPAIR_ITEM` en el catálogo de auditoría.
--   3. La Tabla 38 `workshop_repair_items` con sus diez claves foráneas
--      `ON DELETE RESTRICT`, su desglose unitario único y sus cinco `CHECK`.
--   4. Los seis índices de lectura de la bandeja.
--   5. `trg_no_delete_workshop_repair_items` (Art. III.1) y
--      `trg_touch_workshop_repair_items` (Art. III.3).
--   6. El backfill unitario idempotente de las extracciones anteriores.
-- ----------------------------------------------------------------------------

DO $do$
BEGIN
    CREATE TYPE workshop_repair_status AS ENUM (
        'PENDING_DELIVERY',
        'RECEIVED_IN_WORKSHOP',
        'IN_BENCH_TEST',
        'REFURBISHED_RESTORED',
        'SCRAPPED_IRREPARABLE'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$
BEGIN
    CREATE TYPE workshop_restock_destination AS ENUM (
        'CENTRAL_WAREHOUSE',
        'TECHNICIAN_VAN'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

ALTER TYPE audit_entity_type ADD VALUE IF NOT EXISTS 'WORKSHOP_REPAIR_ITEM';

CREATE TABLE IF NOT EXISTS workshop_repair_items (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    incident_replaced_part_id   BIGINT NOT NULL,
    unit_index                  SMALLINT NOT NULL DEFAULT 1,
    total_units_in_line         SMALLINT NOT NULL DEFAULT 1,
    intervention_type           intervention_type NOT NULL,
    incident_id                 BIGINT,
    preventive_order_id         BIGINT,
    machine_id                  BIGINT NOT NULL,
    location_id                 BIGINT NOT NULL,
    extracted_by_technician_id  BIGINT NOT NULL,
    spare_part_id               BIGINT,
    is_out_of_catalog           BOOLEAN NOT NULL DEFAULT FALSE,
    part_code_snapshot          VARCHAR(64),
    part_name_snapshot          VARCHAR(255) NOT NULL,
    part_category_snapshot      VARCHAR(32) NOT NULL DEFAULT 'OTHER',
    machine_code_snapshot       VARCHAR(50) NOT NULL,
    machine_model_snapshot      VARCHAR(100) NOT NULL,
    location_name_snapshot      VARCHAR(150) NOT NULL,
    technician_name_snapshot    VARCHAR(100) NOT NULL,
    unit_cost_snapshot          NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    status                      workshop_repair_status NOT NULL DEFAULT 'PENDING_DELIVERY',
    received_at                 TIMESTAMPTZ,
    received_by_user_id         BIGINT,
    reception_notes             VARCHAR(500),
    bench_started_at            TIMESTAMPTZ,
    bench_diagnosis             TEXT,
    refurbishment_cost_eur      NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    net_savings_eur             NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    restock_destination         workshop_restock_destination,
    restocked_to_technician_id  BIGINT,
    resolved_at                 TIMESTAMPTZ,
    resolved_by_user_id         BIGINT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_workshop_repair_items PRIMARY KEY (id),
    CONSTRAINT uq_workshop_repair_replaced_part_unit UNIQUE (incident_replaced_part_id, unit_index),
    CONSTRAINT fk_workshop_repair_replaced_part FOREIGN KEY (incident_replaced_part_id)
        REFERENCES incident_replaced_parts (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_workshop_repair_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_workshop_repair_preventive FOREIGN KEY (preventive_order_id)
        REFERENCES preventive_orders (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_workshop_repair_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_workshop_repair_location FOREIGN KEY (location_id)
        REFERENCES locations (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_workshop_repair_extracted_tech FOREIGN KEY (extracted_by_technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_workshop_repair_spare_part FOREIGN KEY (spare_part_id)
        REFERENCES spare_parts (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_workshop_repair_received_by FOREIGN KEY (received_by_user_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_workshop_repair_restocked_tech FOREIGN KEY (restocked_to_technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_workshop_repair_resolved_by FOREIGN KEY (resolved_by_user_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT chk_workshop_repair_unit_bounds CHECK (
        unit_index >= 1
        AND total_units_in_line >= 1
        AND unit_index <= total_units_in_line
        AND total_units_in_line <= 50
    ),
    CONSTRAINT chk_workshop_repair_costs_non_negative CHECK (
        unit_cost_snapshot >= 0.00
        AND refurbishment_cost_eur >= 0.00
        AND refurbishment_cost_eur <= 9999.99
        AND net_savings_eur >= 0.00
    ),
    CONSTRAINT chk_workshop_repair_reception_notes_len CHECK (
        reception_notes IS NULL OR char_length(btrim(reception_notes)) BETWEEN 1 AND 500
    ),
    CONSTRAINT chk_workshop_repair_bench_diagnosis_len CHECK (
        bench_diagnosis IS NULL OR char_length(btrim(bench_diagnosis)) BETWEEN 20 AND 1000
    ),
    CONSTRAINT chk_workshop_repair_terminal_coherence CHECK (
        (
            status IN ('PENDING_DELIVERY', 'RECEIVED_IN_WORKSHOP', 'IN_BENCH_TEST')
            AND resolved_at IS NULL
            AND resolved_by_user_id IS NULL
            AND restock_destination IS NULL
            AND restocked_to_technician_id IS NULL
        )
        OR (
            status = 'REFURBISHED_RESTORED'
            AND received_at IS NOT NULL
            AND bench_started_at IS NOT NULL
            AND bench_diagnosis IS NOT NULL
            AND char_length(btrim(bench_diagnosis)) BETWEEN 20 AND 1000
            AND resolved_at IS NOT NULL
            AND resolved_by_user_id IS NOT NULL
            AND restock_destination IS NOT NULL
            AND (
                (restock_destination = 'CENTRAL_WAREHOUSE' AND restocked_to_technician_id IS NULL)
                OR (
                    restock_destination = 'TECHNICIAN_VAN'
                    AND restocked_to_technician_id IS NOT NULL
                    AND is_out_of_catalog = FALSE
                    AND spare_part_id IS NOT NULL
                )
            )
        )
        OR (
            status = 'SCRAPPED_IRREPARABLE'
            AND (
                (received_at IS NULL AND bench_started_at IS NULL)
                OR (received_at IS NOT NULL AND bench_started_at IS NOT NULL)
            )
            AND bench_diagnosis IS NOT NULL
            AND char_length(btrim(bench_diagnosis)) BETWEEN 20 AND 1000
            AND resolved_at IS NOT NULL
            AND resolved_by_user_id IS NOT NULL
            AND restock_destination IS NULL
            AND restocked_to_technician_id IS NULL
            AND refurbishment_cost_eur = 0.00
            AND net_savings_eur = 0.00
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_workshop_repair_status_created
    ON workshop_repair_items (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workshop_repair_extracted_tech
    ON workshop_repair_items (extracted_by_technician_id, status);
CREATE INDEX IF NOT EXISTS idx_workshop_repair_spare_part
    ON workshop_repair_items (spare_part_id, status);
CREATE INDEX IF NOT EXISTS idx_workshop_repair_incident
    ON workshop_repair_items (incident_id, unit_index);
CREATE INDEX IF NOT EXISTS idx_workshop_repair_preventive_order
    ON workshop_repair_items (preventive_order_id, unit_index);
CREATE INDEX IF NOT EXISTS idx_workshop_repair_resolved_at
    ON workshop_repair_items (resolved_at DESC);

CREATE OR REPLACE TRIGGER trg_no_delete_workshop_repair_items
    BEFORE DELETE ON workshop_repair_items
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_workshop_repair_items
    BEFORE UPDATE ON workshop_repair_items
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

INSERT INTO workshop_repair_items (
    incident_replaced_part_id,
    unit_index,
    total_units_in_line,
    intervention_type,
    incident_id,
    preventive_order_id,
    machine_id,
    location_id,
    extracted_by_technician_id,
    spare_part_id,
    is_out_of_catalog,
    part_code_snapshot,
    part_name_snapshot,
    part_category_snapshot,
    machine_code_snapshot,
    machine_model_snapshot,
    location_name_snapshot,
    technician_name_snapshot,
    unit_cost_snapshot,
    created_at
)
SELECT
    irp.id,
    gs.unit_idx,
    GREATEST(irp.quantity, 1),
    irp.intervention_type,
    irp.incident_id,
    irp.preventive_order_id,
    irp.machine_id,
    irp.location_id,
    COALESCE(i.assigned_technician_id, po.assigned_technician_id, irp.technician_id),
    irp.spare_part_id,
    irp.is_out_of_catalog,
    sp.part_code,
    COALESCE(
        NULLIF(btrim(sp.name), ''),
        NULLIF(btrim(irp.custom_part_name), ''),
        'Pieza extraída sin catálogo'
    ),
    COALESCE(sp.category::text, 'OTHER'),
    m.code,
    m.model,
    l.name,
    u.name,
    irp.unit_cost_snapshot,
    irp.created_at
FROM incident_replaced_parts irp
JOIN machines m ON m.id = irp.machine_id
JOIN locations l ON l.id = irp.location_id
LEFT JOIN incidents i ON i.id = irp.incident_id
LEFT JOIN preventive_orders po ON po.id = irp.preventive_order_id
LEFT JOIN spare_parts sp ON sp.id = irp.spare_part_id
JOIN users u ON u.id = COALESCE(i.assigned_technician_id, po.assigned_technician_id, irp.technician_id)
CROSS JOIN LATERAL generate_series(1, GREATEST(irp.quantity, 1)) AS gs(unit_idx)
WHERE irp.old_part_destination = 'TALLER'
ON CONFLICT (incident_replaced_part_id, unit_index) DO NOTHING;

-- =============================================================================
-- ============================================================================
-- MÓDULO 28 · GUÍAS RÁPIDAS DE DIAGNÓSTICO POR MODELO
-- ============================================================================
-- Bloque de convergencia del esquema de arranque. Declara exactamente lo mismo
-- que la migración `024_machine_troubleshooting_guides.sql` para que una base
-- creada desde cero y una base migrada converjan sin diferencias:
--   1. El valor `MACHINE_TROUBLESHOOTING_GUIDE` en el catálogo de auditoría.
--   2. La Tabla 39 `machine_troubleshooting_guides` (14 columnas) con sus tres
--      claves foráneas `ON DELETE RESTRICT`, su clave única por modelo y
--      categoría y sus cinco `CHECK`.
--   3. Los tres índices de lectura del conmutador y del catálogo.
--   4. La función `enforce_troubleshooting_guides_immutability()` y los tres
--      disparadores constitucionales (Art. III.1, Art. III.3, C1).
-- ----------------------------------------------------------------------------

ALTER TYPE audit_entity_type ADD VALUE IF NOT EXISTS 'MACHINE_TROUBLESHOOTING_GUIDE';

CREATE TABLE IF NOT EXISTS machine_troubleshooting_guides (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    machine_model               VARCHAR(100) NOT NULL,
    machine_model_key           VARCHAR(100) NOT NULL,
    breakdown_type              incident_category NOT NULL,
    title                       VARCHAR(150) NOT NULL,
    error_codes_json            JSONB NOT NULL DEFAULT '[]'::jsonb,
    steps_json                  JSONB NOT NULL,
    recommended_spare_part_ids  JSONB NOT NULL DEFAULT '[]'::jsonb,
    suggested_root_cause_id     BIGINT,
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    created_by                  BIGINT,
    updated_by                  BIGINT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_machine_troubleshooting_guides PRIMARY KEY (id),
    CONSTRAINT uq_troubleshooting_guides_model_category UNIQUE (machine_model_key, breakdown_type),
    CONSTRAINT fk_troubleshooting_guides_root_cause FOREIGN KEY (suggested_root_cause_id)
        REFERENCES root_causes (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_troubleshooting_guides_created_by FOREIGN KEY (created_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_troubleshooting_guides_updated_by FOREIGN KEY (updated_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT chk_troubleshooting_guides_model_not_empty CHECK (
        char_length(btrim(machine_model)) BETWEEN 2 AND 100
        AND char_length(btrim(machine_model_key)) BETWEEN 2 AND 100
        AND machine_model_key = lower(btrim(machine_model_key))
    ),
    CONSTRAINT chk_troubleshooting_guides_title_len CHECK (
        char_length(btrim(title)) BETWEEN 5 AND 150
    ),
    CONSTRAINT chk_troubleshooting_guides_error_codes_bounds CHECK (
        jsonb_typeof(error_codes_json) = 'array'
        AND jsonb_array_length(error_codes_json) BETWEEN 0 AND 20
    ),
    CONSTRAINT chk_troubleshooting_guides_steps_bounds CHECK (
        jsonb_typeof(steps_json) = 'array'
        AND jsonb_array_length(steps_json) BETWEEN 2 AND 10
    ),
    CONSTRAINT chk_troubleshooting_guides_spare_parts_bounds CHECK (
        jsonb_typeof(recommended_spare_part_ids) = 'array'
        AND jsonb_array_length(recommended_spare_part_ids) BETWEEN 0 AND 10
    )
);

CREATE INDEX IF NOT EXISTS idx_troubleshooting_guides_model_active
    ON machine_troubleshooting_guides (machine_model_key, is_active, breakdown_type);
CREATE INDEX IF NOT EXISTS idx_troubleshooting_guides_category_active
    ON machine_troubleshooting_guides (breakdown_type, is_active);
CREATE INDEX IF NOT EXISTS idx_troubleshooting_guides_root_cause
    ON machine_troubleshooting_guides (suggested_root_cause_id)
    WHERE suggested_root_cause_id IS NOT NULL;

CREATE OR REPLACE FUNCTION enforce_troubleshooting_guides_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $fn$
BEGIN
    IF OLD.machine_model_key IS DISTINCT FROM NEW.machine_model_key
       OR OLD.machine_model IS DISTINCT FROM NEW.machine_model
       OR OLD.breakdown_type IS DISTINCT FROM NEW.breakdown_type THEN
        RAISE EXCEPTION 'INMUTABILIDAD_VIOLADA (C1): El modelo de máquina y la categoría de avería de una guía de diagnóstico son inmutables tras su creación.'
            USING ERRCODE = '45000';
    END IF;
    RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_no_delete_machine_troubleshooting_guides ON machine_troubleshooting_guides;
CREATE TRIGGER trg_no_delete_machine_troubleshooting_guides
    BEFORE DELETE ON machine_troubleshooting_guides
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

DROP TRIGGER IF EXISTS trg_touch_machine_troubleshooting_guides ON machine_troubleshooting_guides;
CREATE TRIGGER trg_touch_machine_troubleshooting_guides
    BEFORE UPDATE ON machine_troubleshooting_guides
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

DROP TRIGGER IF EXISTS trg_immutable_machine_troubleshooting_guides ON machine_troubleshooting_guides;
CREATE TRIGGER trg_immutable_machine_troubleshooting_guides
    BEFORE UPDATE ON machine_troubleshooting_guides
    FOR EACH ROW EXECUTE FUNCTION enforce_troubleshooting_guides_immutability();

-- =============================================================================
-- ============================================================================
-- MÓDULO 29 · ACTA DE MERMA Y DESTRUCCIÓN DE LOTES POR CUARENTENA SANITARIA
-- ============================================================================
-- Bloque de convergencia del esquema de arranque. Declara exactamente lo mismo
-- que la migración `025_sanitary_spoilage_records.sql` para que una base
-- creada desde cero y una base migrada converjan sin diferencias:
--   1. El valor `SANITARY_SPOILAGE_RECORD` en el catálogo de auditoría.
--   2. La Tabla 40 `sanitary_spoilage_records` (22 columnas) con sus seis
--      claves foráneas `ON DELETE RESTRICT`, su clave única por código oficial
--      y sus nueve `CHECK`.
--   3. Los cuatro índices de consulta del libro de mermas.
--   4. La función `enforce_sanitary_spoilage_records_immutability()` y los tres
--      disparadores constitucionales (Art. III.1, Art. III.3, RNF-01).
-- ----------------------------------------------------------------------------

ALTER TYPE audit_entity_type ADD VALUE IF NOT EXISTS 'SANITARY_SPOILAGE_RECORD';

CREATE TABLE IF NOT EXISTS sanitary_spoilage_records (
    id                              BIGINT GENERATED ALWAYS AS IDENTITY,
    record_code                     VARCHAR(32) NOT NULL,
    machine_id                      BIGINT NOT NULL,
    incident_id                     BIGINT,
    maintenance_order_id            BIGINT,
    technician_id                   BIGINT NOT NULL,
    registered_by                   BIGINT NOT NULL,
    quarantine_origin               VARCHAR(32) NOT NULL,
    discarded_units_count           INTEGER NOT NULL,
    empty_machine_confirmed         BOOLEAN NOT NULL DEFAULT FALSE,
    affected_batch_codes            TEXT NOT NULL,
    cabin_temp_at_removal           NUMERIC(4,1) NOT NULL,
    restored_stabilized_temp_c      NUMERIC(4,1) NOT NULL,
    disposal_method                 VARCHAR(40) NOT NULL,
    evidence_photo_url              VARCHAR(255) NOT NULL,
    sanitary_notes                  TEXT NOT NULL,
    estimated_merchandise_loss_eur  NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    loss_adjusted_by                BIGINT,
    loss_adjustment_reason          TEXT,
    certificate_code                VARCHAR(32) NOT NULL,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT pk_sanitary_spoilage_records PRIMARY KEY (id),
    CONSTRAINT uq_sanitary_spoilage_records_code UNIQUE (record_code),
    CONSTRAINT fk_spoilage_records_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_spoilage_records_incident FOREIGN KEY (incident_id)
        REFERENCES incidents (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_spoilage_records_preventive_order FOREIGN KEY (maintenance_order_id)
        REFERENCES preventive_orders (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_spoilage_records_technician FOREIGN KEY (technician_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_spoilage_records_registered_by FOREIGN KEY (registered_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_spoilage_records_loss_adjusted_by FOREIGN KEY (loss_adjusted_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,

    CONSTRAINT chk_spoilage_records_origin CHECK (
        quarantine_origin IN ('BIOLOGICAL_CLOCK_4H', 'PREVENTIVE_NON_CONFORMITY', 'MANUAL_SANITARY_LOCK', 'BATCH_RECALL')
    ),
    CONSTRAINT chk_spoilage_records_units_bounds CHECK (
        discarded_units_count BETWEEN 0 AND 500
    ),
    CONSTRAINT chk_spoilage_records_empty_coherence CHECK (
        (discarded_units_count = 0 AND empty_machine_confirmed = TRUE AND disposal_method = 'NOT_APPLICABLE_EMPTY')
        OR (discarded_units_count > 0 AND empty_machine_confirmed = FALSE AND disposal_method IN (
            'ON_SITE_ORGANIC_SEALED',
            'RETURN_TO_CENTRAL_BIOHAZARD',
            'AUTHORIZED_WASTE_MANAGER'
        ))
    ),
    CONSTRAINT chk_spoilage_records_batch_codes_len CHECK (
        char_length(btrim(affected_batch_codes)) BETWEEN 3 AND 500
    ),
    CONSTRAINT chk_spoilage_records_temps_bounds CHECK (
        cabin_temp_at_removal BETWEEN -5.0 AND 35.0
        AND restored_stabilized_temp_c BETWEEN -5.0 AND 35.0
    ),
    CONSTRAINT chk_spoilage_records_photo_not_empty CHECK (
        char_length(btrim(evidence_photo_url)) BETWEEN 5 AND 255
    ),
    CONSTRAINT chk_spoilage_records_notes_len CHECK (
        char_length(btrim(sanitary_notes)) BETWEEN 20 AND 1000
    ),
    CONSTRAINT chk_spoilage_records_loss_non_negative CHECK (
        (discarded_units_count = 0 AND estimated_merchandise_loss_eur = 0.00 AND loss_adjusted_by IS NULL AND loss_adjustment_reason IS NULL)
        OR (discarded_units_count > 0 AND estimated_merchandise_loss_eur > 0.00 AND estimated_merchandise_loss_eur <= 99999.99)
    ),
    CONSTRAINT chk_spoilage_records_adjustment_coherence CHECK (
        (loss_adjusted_by IS NULL AND loss_adjustment_reason IS NULL)
        OR (discarded_units_count > 0 AND loss_adjusted_by IS NOT NULL AND loss_adjustment_reason IS NOT NULL AND char_length(btrim(loss_adjustment_reason)) BETWEEN 20 AND 500)
    )
);

CREATE INDEX IF NOT EXISTS idx_spoilage_records_machine_created
    ON sanitary_spoilage_records (machine_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_spoilage_records_incident
    ON sanitary_spoilage_records (incident_id)
    WHERE incident_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_spoilage_records_preventive_order
    ON sanitary_spoilage_records (maintenance_order_id)
    WHERE maintenance_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_spoilage_records_technician_created
    ON sanitary_spoilage_records (technician_id, created_at DESC);

CREATE OR REPLACE FUNCTION enforce_sanitary_spoilage_records_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $fn$
BEGIN
    IF OLD.record_code IS DISTINCT FROM NEW.record_code
       OR OLD.machine_id IS DISTINCT FROM NEW.machine_id
       OR OLD.incident_id IS DISTINCT FROM NEW.incident_id
       OR OLD.maintenance_order_id IS DISTINCT FROM NEW.maintenance_order_id
       OR OLD.technician_id IS DISTINCT FROM NEW.technician_id
       OR OLD.registered_by IS DISTINCT FROM NEW.registered_by
       OR OLD.quarantine_origin IS DISTINCT FROM NEW.quarantine_origin
       OR OLD.discarded_units_count IS DISTINCT FROM NEW.discarded_units_count
       OR OLD.empty_machine_confirmed IS DISTINCT FROM NEW.empty_machine_confirmed
       OR OLD.affected_batch_codes IS DISTINCT FROM NEW.affected_batch_codes
       OR OLD.cabin_temp_at_removal IS DISTINCT FROM NEW.cabin_temp_at_removal
       OR OLD.restored_stabilized_temp_c IS DISTINCT FROM NEW.restored_stabilized_temp_c
       OR OLD.disposal_method IS DISTINCT FROM NEW.disposal_method
       OR OLD.evidence_photo_url IS DISTINCT FROM NEW.evidence_photo_url
       OR OLD.sanitary_notes IS DISTINCT FROM NEW.sanitary_notes
       OR OLD.certificate_code IS DISTINCT FROM NEW.certificate_code
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
        RAISE EXCEPTION 'INMUTABILIDAD_VIOLADA (Art. III.3): Los hechos sanitarios y físicos de un Acta de Merma APPCC son inmutables tras su emisión; solo se admite el ajuste financiero auditado por Coordinación.'
            USING ERRCODE = '45000';
    END IF;
    RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_no_delete_sanitary_spoilage_records ON sanitary_spoilage_records;
CREATE TRIGGER trg_no_delete_sanitary_spoilage_records
    BEFORE DELETE ON sanitary_spoilage_records
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

DROP TRIGGER IF EXISTS trg_touch_sanitary_spoilage_records ON sanitary_spoilage_records;
CREATE TRIGGER trg_touch_sanitary_spoilage_records
    BEFORE UPDATE ON sanitary_spoilage_records
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

DROP TRIGGER IF EXISTS trg_immutable_sanitary_spoilage_records ON sanitary_spoilage_records;
CREATE TRIGGER trg_immutable_sanitary_spoilage_records
    BEFORE UPDATE ON sanitary_spoilage_records
    FOR EACH ROW EXECUTE FUNCTION enforce_sanitary_spoilage_records_immutability();

-- =============================================================================
-- SECCIÓN 15 · Tablas 42 y 43 · Catálogo de productos y planograma por máquina
--              (Módulo 32 · 32-product-catalog-planogram)
-- =============================================================================
-- El catálogo comercial y el mapa de carriles no pertenecen al catálogo técnico
-- de repuestos (Módulo 06): aquí viven los alimentos, bebidas, ingredientes de
-- tolva y consumibles de ruta, con su caducidad, su exigencia de frío y su PVP.
-- Las dos tablas se protegen con `prevent_hard_delete()` (Art. III.1) y el
-- cerrojo sanitario se declara también en el motor (Art. II, D3, RNF-02),
-- porque una salvaguarda que solo vive en la aplicación no cubre una consola
-- SQL ni un importador futuro.

-- -----------------------------------------------------------------------------
-- Tabla 42 · vending_products — catálogo maestro comercial y de consumibles
-- -----------------------------------------------------------------------------
-- `sku` es único e inmutable (C1; la inmutabilidad la muerde el disparador de
-- 4.2). `max_shelf_life_days` es obligatorio con cadena de frío y opcional en
-- consumibles no perecederos (QA 1). El PVP admite 0,00 € solo en ingredientes
-- y consumibles: un refresco a 0,00 € sería un error de explotación (C2).
CREATE TABLE IF NOT EXISTS vending_products (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY,
    sku                   VARCHAR(32) NOT NULL,
    name                  VARCHAR(120) NOT NULL,
    category              vending_product_category NOT NULL,
    unit_type             vending_product_unit_type NOT NULL DEFAULT 'UNIT',
    requires_cold_chain   BOOLEAN NOT NULL DEFAULT FALSE,
    max_shelf_life_days   INTEGER,
    unit_cost_eur         NUMERIC(10, 2) NOT NULL,
    sale_price_eur        NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_vending_products PRIMARY KEY (id),
    CONSTRAINT uq_vending_products_sku UNIQUE (sku),
    CONSTRAINT chk_vending_products_sku_format CHECK (sku ~ '^[A-Z0-9_-]{3,32}$'),
    CONSTRAINT chk_vending_products_name_not_blank CHECK (char_length(btrim(name)) >= 2),
    CONSTRAINT chk_vending_products_unit_cost CHECK (unit_cost_eur > 0.00 AND unit_cost_eur <= 9999.99),
    CONSTRAINT chk_vending_products_sale_price CHECK (
        sale_price_eur >= 0.00 AND sale_price_eur <= 9999.99
        AND (
            category IN ('HOT_BEVERAGE_INGREDIENT', 'CUP_STIRRER_CONSUMABLE')
            OR sale_price_eur > 0.00
        )
    ),
    CONSTRAINT chk_vending_products_unit_type_coherence CHECK (
        (category IN ('COLD_DRINK', 'SNACK', 'PERISHABLE_FOOD') AND unit_type = 'UNIT')
        OR (category = 'HOT_BEVERAGE_INGREDIENT' AND unit_type IN ('GRAMS', 'UNIT'))
        OR (category = 'CUP_STIRRER_CONSUMABLE' AND unit_type IN ('SLEEVE', 'UNIT'))
    ),
    CONSTRAINT chk_vending_products_perishable_cold_chain CHECK (
        category <> 'PERISHABLE_FOOD' OR requires_cold_chain = TRUE
    ),
    CONSTRAINT chk_vending_products_cold_chain_allowed_categories CHECK (
        requires_cold_chain = FALSE
        OR category IN ('PERISHABLE_FOOD', 'COLD_DRINK', 'SNACK')
    ),
    CONSTRAINT chk_vending_products_shelf_life CHECK (
        (requires_cold_chain = TRUE AND max_shelf_life_days IS NOT NULL AND max_shelf_life_days BETWEEN 1 AND 3650)
        OR (requires_cold_chain = FALSE AND (max_shelf_life_days IS NULL OR max_shelf_life_days BETWEEN 1 AND 3650))
    )
);

CREATE INDEX IF NOT EXISTS idx_vending_products_category_active
    ON vending_products (category, is_active);

CREATE OR REPLACE TRIGGER trg_no_delete_vending_products
    BEFORE DELETE ON vending_products
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_vending_products
    BEFORE UPDATE ON vending_products
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 43 · machine_planogram_slots — matriz de carriles por máquina
-- -----------------------------------------------------------------------------
-- El par `(machine_id, slot_code)` identifica el carril: guardar es `UPSERT` y
-- retirar es `is_active = FALSE`, nunca un `DELETE` (C1, Art. III.1).
CREATE TABLE IF NOT EXISTS machine_planogram_slots (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY,
    machine_id            BIGINT NOT NULL,
    slot_code             VARCHAR(24) NOT NULL,
    product_id            BIGINT NOT NULL,
    max_capacity          INTEGER NOT NULL,
    current_estimated_qty INTEGER NOT NULL DEFAULT 0,
    min_threshold         INTEGER NOT NULL DEFAULT 2,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Lote y caducidad vigentes en el carril (Módulo 34 · D1, RF-01.1): el
    -- semáforo FEFO del móvil se calcula con este par, y la visita los recalcula
    -- cuando retira el remanente o carga producto nuevo.
    current_batch_code    VARCHAR(40),
    current_expiration_date DATE,
    CONSTRAINT pk_machine_planogram_slots PRIMARY KEY (id),
    CONSTRAINT uq_machine_planogram_slot UNIQUE (machine_id, slot_code),
    CONSTRAINT fk_machine_planogram_slots_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_planogram_slots_product FOREIGN KEY (product_id)
        REFERENCES vending_products (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_machine_planogram_slot_code_format CHECK (slot_code ~ '^[A-Z0-9_]{1,24}$'),
    CONSTRAINT chk_machine_planogram_max_capacity CHECK (max_capacity BETWEEN 1 AND 10000),
    CONSTRAINT chk_machine_planogram_min_threshold CHECK (min_threshold >= 0 AND min_threshold < max_capacity),
    CONSTRAINT chk_machine_planogram_estimated_qty CHECK (
        current_estimated_qty >= 0 AND current_estimated_qty <= max_capacity
    ),
    CONSTRAINT chk_machine_planogram_current_batch_format CHECK (
        current_batch_code IS NULL OR current_batch_code ~ '^[A-Z0-9_-]{2,40}$'
    )
);

CREATE INDEX IF NOT EXISTS idx_machine_planogram_slots_machine_active
    ON machine_planogram_slots (machine_id, is_active);

CREATE INDEX IF NOT EXISTS idx_machine_planogram_slots_product_active
    ON machine_planogram_slots (product_id, is_active);

CREATE OR REPLACE TRIGGER trg_no_delete_machine_planogram_slots
    BEFORE DELETE ON machine_planogram_slots
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_machine_planogram_slots
    BEFORE UPDATE ON machine_planogram_slots
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- 15.1 · Cerrojo sanitario bidireccional (Art. II, D3, RF-03.1 y RF-03.2)
-- -----------------------------------------------------------------------------
-- Una sola matriz, tres puertas: asignar un carril, editar el producto y
-- cambiar la tipología de la máquina. Una regla con tres copias sería una
-- regla con tres verdades.
CREATE OR REPLACE FUNCTION is_planogram_product_compatible_with_machine(
    p_machine_type TEXT,
    p_product_category TEXT,
    p_requires_cold_chain BOOLEAN
) RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
    -- Art. II: producto de cadena de frío exige máquina PERISHABLE_FOOD o COMBO.
    IF p_requires_cold_chain IS TRUE AND p_machine_type NOT IN ('PERISHABLE_FOOD', 'COMBO') THEN
        RETURN FALSE;
    END IF;

    -- Matriz `MachineType × ProductCategory` (D3).
    RETURN CASE p_machine_type
        WHEN 'HOT_DRINKS' THEN p_product_category IN ('HOT_BEVERAGE_INGREDIENT', 'CUP_STIRRER_CONSUMABLE')
        WHEN 'COLD_DRINKS' THEN p_product_category IN ('COLD_DRINK')
        WHEN 'SNACKS' THEN p_product_category IN ('SNACK', 'COLD_DRINK')
        WHEN 'PERISHABLE_FOOD' THEN p_product_category IN ('PERISHABLE_FOOD', 'COLD_DRINK', 'SNACK')
        WHEN 'COMBO' THEN p_product_category IN (
            'PERISHABLE_FOOD', 'COLD_DRINK', 'SNACK',
            'HOT_BEVERAGE_INGREDIENT', 'CUP_STIRRER_CONSUMABLE'
        )
        ELSE FALSE
    END;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_planogram_slot_compatibility()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_machine_type TEXT;
    v_category TEXT;
    v_requires_cold_chain BOOLEAN;
BEGIN
    -- Desactivar un carril es siempre legítimo: la baja lógica no planifica
    -- producto, lo retira (C1).
    IF NEW.is_active IS FALSE THEN
        RETURN NEW;
    END IF;

    SELECT m.machine_type::text INTO v_machine_type
    FROM machines m
    WHERE m.id = NEW.machine_id;

    SELECT vp.category::text, vp.requires_cold_chain
    INTO v_category, v_requires_cold_chain
    FROM vending_products vp
    WHERE vp.id = NEW.product_id;

    IF v_requires_cold_chain IS TRUE AND v_machine_type NOT IN ('PERISHABLE_FOOD', 'COMBO') THEN
        RAISE EXCEPTION 'Violación Constitucional Art. II (COLD_CHAIN_MACHINE_INCOMPATIBLE): El producto (ID %) requiere cadena de frío y no puede asignarse a una máquina de tipo %.',
            NEW.product_id, v_machine_type
            USING ERRCODE = '45000';
    END IF;

    IF NOT is_planogram_product_compatible_with_machine(v_machine_type, v_category, v_requires_cold_chain) THEN
        RAISE EXCEPTION 'Incompatibilidad de planograma (PRODUCT_CATEGORY_MACHINE_INCOMPATIBLE): La categoría % no es apta para una máquina de tipo %.',
            v_category, v_machine_type
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_planogram_cold_chain_and_category
    BEFORE INSERT OR UPDATE ON machine_planogram_slots
    FOR EACH ROW EXECUTE FUNCTION enforce_planogram_slot_compatibility();

-- Cerrojo inverso sobre el producto (RF-03.2) e inmutabilidad del SKU (C1).
CREATE OR REPLACE FUNCTION validate_product_update_against_planograms()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_conflict_machine_code TEXT;
    v_conflict_machine_type TEXT;
BEGIN
    IF NEW.requires_cold_chain IS DISTINCT FROM OLD.requires_cold_chain
       OR NEW.category IS DISTINCT FROM OLD.category THEN

        SELECT m.code, m.machine_type::text
        INTO v_conflict_machine_code, v_conflict_machine_type
        FROM machine_planogram_slots s
        INNER JOIN machines m ON m.id = s.machine_id
        WHERE s.product_id = NEW.id
          AND s.is_active = TRUE
          AND NOT is_planogram_product_compatible_with_machine(
              m.machine_type::text,
              NEW.category::text,
              NEW.requires_cold_chain
          )
        LIMIT 1;

        IF v_conflict_machine_code IS NOT NULL THEN
            RAISE EXCEPTION 'Violación Constitucional Art. II (COLD_CHAIN_MACHINE_INCOMPATIBLE): El producto % ya está asignado en carriles activos de la máquina % (%) incompatible con el cambio.',
                NEW.sku, v_conflict_machine_code, v_conflict_machine_type
                USING ERRCODE = '45000';
        END IF;
    END IF;

    IF NEW.sku IS DISTINCT FROM OLD.sku THEN
        RAISE EXCEPTION 'SKU_CHANGE_FORBIDDEN: El SKU de un producto comercial es inmutable tras su creación.'
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_validate_product_update_against_planograms
    BEFORE UPDATE ON vending_products
    FOR EACH ROW EXECUTE FUNCTION validate_product_update_against_planograms();

-- Cerrojo inverso sobre la máquina (RF-03.2, QA 4).
CREATE OR REPLACE FUNCTION validate_machine_type_against_planogram()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_conflict_slot VARCHAR(24);
    v_conflict_sku VARCHAR(32);
BEGIN
    IF NEW.machine_type IS DISTINCT FROM OLD.machine_type THEN
        SELECT s.slot_code, vp.sku
        INTO v_conflict_slot, v_conflict_sku
        FROM machine_planogram_slots s
        INNER JOIN vending_products vp ON vp.id = s.product_id
        WHERE s.machine_id = NEW.id
          AND s.is_active = TRUE
          AND NOT is_planogram_product_compatible_with_machine(
              NEW.machine_type::text,
              vp.category::text,
              vp.requires_cold_chain
          )
        LIMIT 1;

        IF v_conflict_slot IS NOT NULL THEN
            RAISE EXCEPTION 'Violación Constitucional Art. II (PLANOGRAM_INCOMPATIBLE_WITH_MACHINE_TYPE): El carril activo % (producto %) es incompatible con la nueva tipología %.',
                v_conflict_slot, v_conflict_sku, NEW.machine_type::text
                USING ERRCODE = '45000';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_validate_machine_type_against_planogram
    BEFORE UPDATE OF machine_type ON machines
    FOR EACH ROW EXECUTE FUNCTION validate_machine_type_against_planogram();


-- =============================================================================
-- SECCIÓN 16 · Tablas 44, 45 y 46 · Órdenes de carga de furgoneta y picking con
--              trazabilidad de frío (Módulo 33 · 33-product-loading-cold-picking)
-- =============================================================================
-- El reponedor salía a ruta con lo que cabía en la furgoneta, sin una orden
-- formal que dijera QUÉ cargar, con qué LOTE y a qué TEMPERATURA salió de la
-- cámara frigorífica. Estas tres tablas cierran esa cadena: el inventario por
-- lote del vehículo (Tabla 44), la orden de carga con su ciclo de vida (Tabla 45)
-- y sus líneas con el cuadre de la liquidación al cierre (Tabla 46). Las tres se
-- protegen con `prevent_hard_delete()` (Art. III.1) y el cerrojo sanitario de
-- frío y lote se declara también en el motor (Art. II, D2, QA 2), porque una
-- salvaguarda que solo vive en la aplicación no cubre una consola SQL.

-- -----------------------------------------------------------------------------
-- Tabla 44 · restocker_van_product_stocks — stock de producto por lote
-- -----------------------------------------------------------------------------
-- La identidad del saldo es `(restocker_id, product_id, batch_code)`: dos lotes
-- del mismo producto conviven en la furgoneta porque caducan distinto y el FEFO
-- los ordena por fecha. `'SIN-LOTE'` es el lote normalizado de los no
-- perecederos; el cerrojo de 16.3 impide usarlo con producto refrigerado.
CREATE TABLE IF NOT EXISTS restocker_van_product_stocks (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY,
    restocker_id          BIGINT NOT NULL,
    product_id            BIGINT NOT NULL,
    batch_code            VARCHAR(40) NOT NULL DEFAULT 'SIN-LOTE',
    expiration_date       DATE,
    quantity_available    INTEGER NOT NULL DEFAULT 0,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_restocker_van_product_stocks PRIMARY KEY (id),
    CONSTRAINT uq_restocker_van_product_batch UNIQUE (restocker_id, product_id, batch_code),
    CONSTRAINT fk_restocker_van_product_stocks_restocker
        FOREIGN KEY (restocker_id) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_restocker_van_product_stocks_product
        FOREIGN KEY (product_id) REFERENCES vending_products (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_restocker_van_product_stocks_batch_format
        CHECK (batch_code ~ '^[A-Z0-9_-]{2,40}$'),
    CONSTRAINT chk_restocker_van_product_stocks_qty_range
        CHECK (quantity_available >= 0 AND quantity_available <= 99999)
);

CREATE INDEX IF NOT EXISTS idx_restocker_van_product_stocks_restocker_fefo
    ON restocker_van_product_stocks (restocker_id, expiration_date ASC NULLS LAST, product_id ASC);

CREATE OR REPLACE TRIGGER trg_no_delete_restocker_van_product_stocks
    BEFORE DELETE ON restocker_van_product_stocks
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_restocker_van_product_stocks
    BEFORE UPDATE ON restocker_van_product_stocks
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 45 · product_loading_orders — órdenes de carga de furgoneta
-- -----------------------------------------------------------------------------
-- `order_code` es la identidad legible e inmutable de la orden
-- (`PLO-AAAA-NNNN`). La coherencia de los estados terminales se defiende con
-- `CHECK`: una orden cancelada sin fecha ni motivo, o liquidada sin responsable y
-- fecha, no es un estado admisible. La temperatura de salida de cámara solo
-- admite el rango físico del Art. II: nula mientras no se despacha y, cuando
-- existe, entre -5,0 °C y 4,0 °C.
CREATE TABLE IF NOT EXISTS product_loading_orders (
    id                              BIGINT GENERATED ALWAYS AS IDENTITY,
    order_code                      VARCHAR(32) NOT NULL,
    restocker_id                    BIGINT NOT NULL,
    status                          product_loading_order_status NOT NULL DEFAULT 'PENDING_PICKING',
    demand_mode                     product_loading_demand_mode NOT NULL DEFAULT 'ALERTS_ONLY',
    safety_buffer_pct               INTEGER NOT NULL DEFAULT 10,
    cold_chamber_exit_temp_celsius  NUMERIC(4, 1),
    notes                           VARCHAR(500),
    cancel_reason                   VARCHAR(500),
    reconciliation_notes            VARCHAR(500),
    created_by                      BIGINT NOT NULL,
    dispatched_by                   BIGINT,
    reconciled_by                   BIGINT,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    dispatched_at                   TIMESTAMPTZ,
    confirmed_at                    TIMESTAMPTZ,
    reconciled_at                   TIMESTAMPTZ,
    cancelled_at                    TIMESTAMPTZ,
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_product_loading_orders PRIMARY KEY (id),
    CONSTRAINT uq_product_loading_orders_code UNIQUE (order_code),
    CONSTRAINT fk_product_loading_orders_restocker
        FOREIGN KEY (restocker_id) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_product_loading_orders_created_by
        FOREIGN KEY (created_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_product_loading_orders_dispatched_by
        FOREIGN KEY (dispatched_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_product_loading_orders_reconciled_by
        FOREIGN KEY (reconciled_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_product_loading_orders_code_format
        CHECK (order_code ~ '^PLO-[0-9]{4}-[0-9]{4,}$'),
    CONSTRAINT chk_product_loading_orders_buffer_range
        CHECK (safety_buffer_pct >= 0 AND safety_buffer_pct <= 50),
    CONSTRAINT chk_product_loading_orders_cold_temp_range
        CHECK (cold_chamber_exit_temp_celsius IS NULL
            OR (cold_chamber_exit_temp_celsius >= -5.0 AND cold_chamber_exit_temp_celsius <= 4.0)),
    CONSTRAINT chk_product_loading_orders_cancel_coherence
        CHECK (
            (status = 'CANCELLED' AND cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL
                AND char_length(btrim(cancel_reason)) >= 20)
            OR (status <> 'CANCELLED' AND cancelled_at IS NULL AND cancel_reason IS NULL)
        ),
    CONSTRAINT chk_product_loading_orders_reconcile_coherence
        CHECK (
            (status = 'RECONCILED_AT_CLOSE' AND reconciled_at IS NOT NULL AND reconciled_by IS NOT NULL)
            OR (status <> 'RECONCILED_AT_CLOSE' AND reconciled_at IS NULL AND reconciled_by IS NULL)
        )
);

-- Unicidad de orden activa por reponedor (D3, RF-02.3): el índice es parcial
-- porque las órdenes cerradas o canceladas son histórico y no ocupan la plaza.
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_loading_orders_active_restocker
    ON product_loading_orders (restocker_id)
    WHERE status IN ('PENDING_PICKING', 'DISPATCHED', 'CONFIRMED_BY_RESTOCKER');

CREATE INDEX IF NOT EXISTS idx_product_loading_orders_status_created
    ON product_loading_orders (status, created_at DESC);

CREATE OR REPLACE TRIGGER trg_no_delete_product_loading_orders
    BEFORE DELETE ON product_loading_orders
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_product_loading_orders
    BEFORE UPDATE ON product_loading_orders
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 46 · product_loading_order_items — líneas de la orden de carga
-- -----------------------------------------------------------------------------
-- El par `(order_id, product_id)` es la identidad de la línea: editar una orden
-- es `UPSERT` y retirar una línea es `is_active = FALSE`, nunca `DELETE` (C1).
-- El cuadre de la liquidación es una identidad aritmética, no una convención: o
-- los seis campos están vacíos (orden no liquidada) o
-- `expected_return_qty = van_stock_before_reconcile - restocked_in_machines_qty
-- - withdrawn_spoilage_qty` y `discrepancy_qty = counted_return_qty -
-- expected_return_qty`, con no negatividad y `restocked + withdrawn <= before`.
CREATE TABLE IF NOT EXISTS product_loading_order_items (
    id                            BIGINT GENERATED ALWAYS AS IDENTITY,
    order_id                      BIGINT NOT NULL,
    product_id                    BIGINT NOT NULL,
    reason                        product_loading_item_reason NOT NULL DEFAULT 'STOCKOUT_ALERT',
    requested_qty                 INTEGER NOT NULL,
    dispatched_qty                INTEGER,
    batch_code                    VARCHAR(40),
    expiration_date               DATE,
    van_stock_before_reconcile    INTEGER,
    restocked_in_machines_qty     INTEGER,
    withdrawn_spoilage_qty        INTEGER,
    expected_return_qty           INTEGER,
    counted_return_qty            INTEGER,
    discrepancy_qty               INTEGER,
    is_active                     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_product_loading_order_items PRIMARY KEY (id),
    CONSTRAINT uq_product_loading_order_item_product UNIQUE (order_id, product_id),
    CONSTRAINT fk_product_loading_order_items_order
        FOREIGN KEY (order_id) REFERENCES product_loading_orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_product_loading_order_items_product
        FOREIGN KEY (product_id) REFERENCES vending_products (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_product_loading_order_items_requested_qty
        CHECK (requested_qty >= 1 AND requested_qty <= 99999),
    CONSTRAINT chk_product_loading_order_items_dispatched_qty
        CHECK (dispatched_qty IS NULL OR (dispatched_qty >= 0 AND dispatched_qty <= 99999)),
    CONSTRAINT chk_product_loading_order_items_batch_format
        CHECK (batch_code IS NULL OR batch_code ~ '^[A-Z0-9_-]{2,40}$'),
    CONSTRAINT chk_product_loading_order_items_reconcile_bounds
        CHECK (
            (van_stock_before_reconcile IS NULL AND restocked_in_machines_qty IS NULL
                AND withdrawn_spoilage_qty IS NULL AND expected_return_qty IS NULL
                AND counted_return_qty IS NULL AND discrepancy_qty IS NULL)
            OR (
                van_stock_before_reconcile >= 0
                AND restocked_in_machines_qty >= 0
                AND withdrawn_spoilage_qty >= 0
                AND restocked_in_machines_qty + withdrawn_spoilage_qty <= van_stock_before_reconcile
                AND expected_return_qty = van_stock_before_reconcile - restocked_in_machines_qty - withdrawn_spoilage_qty
                AND counted_return_qty >= 0 AND counted_return_qty <= 99999
                AND discrepancy_qty = counted_return_qty - expected_return_qty
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_product_loading_order_items_order_active
    ON product_loading_order_items (order_id, is_active);

CREATE OR REPLACE TRIGGER trg_no_delete_product_loading_order_items
    BEFORE DELETE ON product_loading_order_items
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_product_loading_order_items
    BEFORE UPDATE ON product_loading_order_items
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- 16.3 · Cerrojo sanitario de frío y lote (Art. II, D2, QA 2)
-- -----------------------------------------------------------------------------
-- 16.3.1 · Stock de furgoneta: el producto refrigerado exige lote real y
-- caducidad. El lote `'SIN-LOTE'` es legítimo para un refresco sin frío y jamás
-- para un sándwich: sin fecha no hay FEFO y sin lote no hay trazabilidad.
CREATE OR REPLACE FUNCTION enforce_van_stock_cold_chain_batch()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_requires_cold_chain BOOLEAN;
    v_sku VARCHAR(32);
BEGIN
    SELECT vp.requires_cold_chain, vp.sku
      INTO v_requires_cold_chain, v_sku
      FROM vending_products vp
     WHERE vp.id = NEW.product_id;

    IF COALESCE(v_requires_cold_chain, FALSE) IS TRUE
       AND (NEW.batch_code IS NULL OR NEW.batch_code = 'SIN-LOTE' OR NEW.expiration_date IS NULL) THEN
        RAISE EXCEPTION 'ART_II_COLD_CHAIN_BATCH_REQUIRED: El producto refrigerado % exige lote real (distinto de SIN-LOTE) y fecha de caducidad en el stock de furgoneta.', v_sku
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_van_stock_cold_chain_batch
    BEFORE INSERT OR UPDATE ON restocker_van_product_stocks
    FOR EACH ROW EXECUTE FUNCTION enforce_van_stock_cold_chain_batch();

-- 16.3.2 · Despacho: la orden no sale de cámara sin temperatura registrada y sin
-- lote real en cada línea refrigerada servida. El disparador se evalúa también en
-- la confirmación y en la liquidación: si una orden llegó a `DISPATCHED` con
-- datos válidos, siguen siendo válidos al cerrarse; si alguien intenta fabricar
-- ese estado por SQL, el motor lo rechaza.
CREATE OR REPLACE FUNCTION enforce_loading_order_cold_chain_dispatch()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_cold_lines INTEGER;
    v_invalid_line_sku VARCHAR(32);
BEGIN
    IF NEW.status NOT IN ('DISPATCHED', 'CONFIRMED_BY_RESTOCKER', 'RECONCILED_AT_CLOSE') THEN
        RETURN NEW;
    END IF;

    SELECT COUNT(*)
      INTO v_cold_lines
      FROM product_loading_order_items i
      INNER JOIN vending_products vp ON vp.id = i.product_id
     WHERE i.order_id = NEW.id
       AND i.is_active = TRUE
       AND COALESCE(i.dispatched_qty, 0) > 0
       AND vp.requires_cold_chain = TRUE;

    IF v_cold_lines = 0 THEN
        RETURN NEW;
    END IF;

    IF NEW.cold_chamber_exit_temp_celsius IS NULL
       OR NEW.cold_chamber_exit_temp_celsius < -5.0
       OR NEW.cold_chamber_exit_temp_celsius > 4.0 THEN
        RAISE EXCEPTION 'ART_II_COLD_CHAMBER_DISPATCH_VIOLATION: La orden % transporta producto refrigerado y exige temperatura de salida de cámara entre -5,0 °C y 4,0 °C.', NEW.order_code
            USING ERRCODE = '45000';
    END IF;

    SELECT vp.sku
      INTO v_invalid_line_sku
      FROM product_loading_order_items i
      INNER JOIN vending_products vp ON vp.id = i.product_id
     WHERE i.order_id = NEW.id
       AND i.is_active = TRUE
       AND COALESCE(i.dispatched_qty, 0) > 0
       AND vp.requires_cold_chain = TRUE
       AND (i.batch_code IS NULL OR i.batch_code = 'SIN-LOTE' OR i.expiration_date IS NULL)
     LIMIT 1;

    IF v_invalid_line_sku IS NOT NULL THEN
        RAISE EXCEPTION 'ART_II_COLD_CHAIN_BATCH_REQUIRED: La línea del producto refrigerado % no declara lote real y fecha de caducidad.', v_invalid_line_sku
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_loading_order_cold_chain_dispatch
    BEFORE UPDATE ON product_loading_orders
    FOR EACH ROW EXECUTE FUNCTION enforce_loading_order_cold_chain_dispatch();

-- =============================================================================
-- SECCIÓN 17 · Tablas 47 y 48 · Visita de reposición in situ y control FEFO
--              (Módulo 34 · 34-in-situ-restock-visit)
-- =============================================================================
-- El carril del planograma ya conocía su capacidad y su existencia estimada, pero
-- no qué lote ni qué caducidad vivía dentro. Sin ese dato no hay FEFO posible: ni
-- aviso de carril caducado, ni retirada obligatoria antes de abastecer, ni orden
-- de lotes de la furgoneta por la fecha más próxima a vencer. La visita in situ
-- conserva además la prueba documental del Art. II —temperatura de cabina al
-- abrir la puerta, precinto, foto y nota interna— y el desglose carril a carril
-- con la merma comercial congelada a coste de la fecha (QA 3). Ambas tablas son
-- históricas: no admiten `DELETE` (Art. III.1) ni `UPDATE` (Art. III.3).

-- -----------------------------------------------------------------------------
-- Tabla 47 · machine_restock_visits — cabecera histórica de la visita
-- -----------------------------------------------------------------------------
-- `visit_code` es la identidad legible e inmutable (`MRV-AAAA-NNNN`) y
-- `uq_machine_restock_visits_mutation` resuelve la idempotencia del móvil: el
-- reenvío de la misma mutación devuelve la visita grabada en lugar de descontar
-- dos veces de la furgoneta (D4). `loading_order_id` enlaza la visita con la
-- orden de carga del Módulo 33 (C4) y `route_schedule_id` queda reservado para la
-- Feature 27 sin acoplar una tabla que aún no existe (Art. VI). El protocolo de
-- aborto está sellado por `CHECK`: sin precinto, sin lectura térmica, sin foto o
-- con una nota de menos de 20 caracteres, no es un aborto válido (Art. II,
-- Art. V.1, Art. V.5).
CREATE TABLE IF NOT EXISTS machine_restock_visits (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    visit_code                  VARCHAR(32) NOT NULL,
    machine_id                  BIGINT NOT NULL,
    restocker_id                BIGINT NOT NULL,
    loading_order_id            BIGINT,
    route_schedule_id           BIGINT,
    status                      restock_visit_status NOT NULL DEFAULT 'COMPLETED',
    started_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at                TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cabin_temp_celsius          NUMERIC(4, 1),
    hygiene_checklist_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
    precautionary_seal_applied  BOOLEAN NOT NULL DEFAULT FALSE,
    photo_evidence_url          VARCHAR(255),
    internal_notes              VARCHAR(500),
    triggered_incident_id       BIGINT,
    client_mutation_id          VARCHAR(64) NOT NULL,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_machine_restock_visits PRIMARY KEY (id),
    CONSTRAINT uq_machine_restock_visits_code UNIQUE (visit_code),
    CONSTRAINT uq_machine_restock_visits_mutation UNIQUE (restocker_id, client_mutation_id),
    CONSTRAINT fk_machine_restock_visits_machine
        FOREIGN KEY (machine_id) REFERENCES machines (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_restock_visits_restocker
        FOREIGN KEY (restocker_id) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_restock_visits_loading_order
        FOREIGN KEY (loading_order_id) REFERENCES product_loading_orders (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_restock_visits_triggered_incident
        FOREIGN KEY (triggered_incident_id) REFERENCES incidents (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_machine_restock_visits_code_format
        CHECK (visit_code ~ '^MRV-[0-9]{4}-[0-9]{4,}$'),
    CONSTRAINT chk_machine_restock_visits_mutation_format
        CHECK (char_length(btrim(client_mutation_id)) >= 6),
    CONSTRAINT chk_machine_restock_visits_time_order
        CHECK (completed_at >= started_at),
    CONSTRAINT chk_machine_restock_visits_temp_range
        CHECK (cabin_temp_celsius IS NULL OR (cabin_temp_celsius >= -5.0 AND cabin_temp_celsius <= 35.0)),
    CONSTRAINT chk_machine_restock_visits_thermal_abort_coherence
        CHECK (
            status <> 'ABORTED_THERMAL_BREACH'
            OR (
                precautionary_seal_applied = TRUE
                AND cabin_temp_celsius IS NOT NULL
                AND photo_evidence_url IS NOT NULL
                AND char_length(btrim(photo_evidence_url)) > 0
                AND internal_notes IS NOT NULL
                AND char_length(btrim(internal_notes)) >= 20
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_machine_restock_visits_machine_created
    ON machine_restock_visits (machine_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_machine_restock_visits_restocker_created
    ON machine_restock_visits (restocker_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_machine_restock_visits_loading_order
    ON machine_restock_visits (loading_order_id)
    WHERE loading_order_id IS NOT NULL;

CREATE OR REPLACE TRIGGER trg_no_delete_machine_restock_visits
    BEFORE DELETE ON machine_restock_visits
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- -----------------------------------------------------------------------------
-- Tabla 48 · machine_restock_visit_items — desglose carril a carril
-- -----------------------------------------------------------------------------
-- Las cotas son una identidad aritmética (C1): las retiradas no superan la
-- existencia previa, `qty_after` es exactamente `qty_before - retiradas +
-- añadidas` y el snapshot contable se congela a coste de la fecha de la visita
-- (QA 3). `loaded_batch_code` es obligatorio en cuanto se carga una unidad: sin
-- lote no hay trazabilidad ni segunda pasada FEFO.
CREATE TABLE IF NOT EXISTS machine_restock_visit_items (
    id                              BIGINT GENERATED ALWAYS AS IDENTITY,
    visit_id                        BIGINT NOT NULL,
    slot_id                         BIGINT NOT NULL,
    slot_code                       VARCHAR(24) NOT NULL,
    product_id                      BIGINT NOT NULL,
    qty_before                      INTEGER NOT NULL DEFAULT 0,
    qty_withdrawn_expired           INTEGER NOT NULL DEFAULT 0,
    qty_withdrawn_damaged           INTEGER NOT NULL DEFAULT 0,
    qty_added                       INTEGER NOT NULL DEFAULT 0,
    qty_after                       INTEGER NOT NULL DEFAULT 0,
    withdrawn_batch_code            VARCHAR(40),
    withdrawn_expiration_date       DATE,
    loaded_batch_code               VARCHAR(40),
    loaded_expiration_date          DATE,
    unit_cost_snapshot_eur          NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    commercial_spoilage_loss_eur    NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_machine_restock_visit_items PRIMARY KEY (id),
    CONSTRAINT uq_machine_restock_visit_item_slot UNIQUE (visit_id, slot_code),
    CONSTRAINT fk_machine_restock_visit_items_visit
        FOREIGN KEY (visit_id) REFERENCES machine_restock_visits (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_restock_visit_items_slot
        FOREIGN KEY (slot_id) REFERENCES machine_planogram_slots (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_restock_visit_items_product
        FOREIGN KEY (product_id) REFERENCES vending_products (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_machine_restock_visit_items_qty_bounds
        CHECK (
            qty_before >= 0 AND qty_before <= 10000
            AND qty_withdrawn_expired >= 0 AND qty_withdrawn_expired <= 10000
            AND qty_withdrawn_damaged >= 0 AND qty_withdrawn_damaged <= 10000
            AND qty_added >= 0 AND qty_added <= 10000
            AND qty_withdrawn_expired + qty_withdrawn_damaged <= qty_before
            AND qty_after = qty_before - qty_withdrawn_expired - qty_withdrawn_damaged + qty_added
            AND qty_after >= 0 AND qty_after <= 10000
        ),
    CONSTRAINT chk_machine_restock_visit_items_batch_formats
        CHECK (
            (withdrawn_batch_code IS NULL OR withdrawn_batch_code ~ '^[A-Z0-9_-]{2,40}$')
            AND (loaded_batch_code IS NULL OR loaded_batch_code ~ '^[A-Z0-9_-]{2,40}$')
            AND (qty_added = 0 OR loaded_batch_code IS NOT NULL)
        ),
    CONSTRAINT chk_machine_restock_visit_items_cost_coherence
        CHECK (
            unit_cost_snapshot_eur >= 0.00 AND unit_cost_snapshot_eur <= 9999.99
            AND commercial_spoilage_loss_eur = ROUND((qty_withdrawn_expired + qty_withdrawn_damaged) * unit_cost_snapshot_eur, 2)
        )
);

CREATE INDEX IF NOT EXISTS idx_machine_restock_visit_items_visit
    ON machine_restock_visit_items (visit_id);

CREATE INDEX IF NOT EXISTS idx_machine_restock_visit_items_product_batch
    ON machine_restock_visit_items (product_id, loaded_batch_code);

CREATE OR REPLACE TRIGGER trg_no_delete_machine_restock_visit_items
    BEFORE DELETE ON machine_restock_visit_items
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- -----------------------------------------------------------------------------
-- 17.1 · Inmutabilidad absoluta de la visita (Art. III.3, C1)
-- -----------------------------------------------------------------------------
-- Se corrigen con otra visita, nunca reescribiendo la anterior: la anterior es
-- la prueba documental de lo que se retiró, se cargó y se midió.
CREATE OR REPLACE FUNCTION prevent_restock_visit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'ART_III_3_IMMUTABLE_VISIT_VIOLATION: La visita de reposición in situ y su desglose son históricos e inmutables; una corrección se registra como una visita nueva.'
        USING ERRCODE = '45000';
END;
$$;

CREATE OR REPLACE TRIGGER trg_immutable_machine_restock_visits
    BEFORE UPDATE ON machine_restock_visits
    FOR EACH ROW EXECUTE FUNCTION prevent_restock_visit_mutation();

CREATE OR REPLACE TRIGGER trg_immutable_machine_restock_visit_items
    BEFORE UPDATE ON machine_restock_visit_items
    FOR EACH ROW EXECUTE FUNCTION prevent_restock_visit_mutation();

-- -----------------------------------------------------------------------------
-- 17.2 · Cerrojo térmico y de estado en el motor (Art. II, RNF-02, D2, QA 4)
-- -----------------------------------------------------------------------------
-- La tipología manda: una máquina refrigerada no admite una visita sin lectura
-- de cabina, y una visita completada no puede declarar una cabina por encima del
-- techo sanitario. El protocolo de aborto lo tramita el servicio, que además
-- marca la cuarentena y abre o escala el ticket al SAT (QA 2).
CREATE OR REPLACE FUNCTION enforce_restock_visit_sanitary_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_machine_type TEXT;
    v_machine_code VARCHAR(32);
    v_thermal_ceiling NUMERIC(4, 1);
BEGIN
    SELECT m.machine_type::text, m.code
      INTO v_machine_type, v_machine_code
      FROM machines m
     WHERE m.id = NEW.machine_id;

    IF v_machine_type IN ('PERISHABLE_FOOD', 'COMBO', 'COLD_DRINKS')
       AND NEW.cabin_temp_celsius IS NULL THEN
        RAISE EXCEPTION 'ART_II_CABIN_TEMP_REQUIRED: La máquina % (%) exige lectura de temperatura de cabina al abrir la puerta.', v_machine_code, v_machine_type
            USING ERRCODE = '45000';
    END IF;

    IF NEW.status = 'COMPLETED' AND NEW.cabin_temp_celsius IS NOT NULL THEN
        v_thermal_ceiling := CASE
            WHEN v_machine_type IN ('PERISHABLE_FOOD', 'COMBO') THEN 4.0
            WHEN v_machine_type = 'COLD_DRINKS' THEN 8.0
            ELSE NULL
        END;

        IF v_thermal_ceiling IS NOT NULL AND NEW.cabin_temp_celsius > v_thermal_ceiling THEN
            RAISE EXCEPTION 'ART_II_CABIN_TEMP_EXCEEDED: La máquina % registra % °C y supera el techo sanitario de % °C; la visita debe tramitarse como ABORTED_THERMAL_BREACH.', v_machine_code, NEW.cabin_temp_celsius, v_thermal_ceiling
                USING ERRCODE = '45000';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_restock_visit_sanitary_guard
    BEFORE INSERT ON machine_restock_visits
    FOR EACH ROW EXECUTE FUNCTION enforce_restock_visit_sanitary_guard();

-- Una visita abortada por rotura de frío no introduce una sola unidad: `qty_added`
-- queda en 0 en todas sus líneas, se declare en el cliente o no.
CREATE OR REPLACE FUNCTION enforce_restock_visit_item_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_visit_status restock_visit_status;
BEGIN
    SELECT v.status
      INTO v_visit_status
      FROM machine_restock_visits v
     WHERE v.id = NEW.visit_id;

    IF v_visit_status = 'ABORTED_THERMAL_BREACH' AND NEW.qty_added > 0 THEN
        RAISE EXCEPTION 'ART_II_THERMAL_ABORT_ADD_FORBIDDEN: La visita % está abortada por rotura de cadena de frío y no admite unidades cargadas en el carril %.', NEW.visit_id, NEW.slot_code
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_restock_visit_item_guard
    BEFORE INSERT ON machine_restock_visit_items
    FOR EACH ROW EXECUTE FUNCTION enforce_restock_visit_item_guard();


-- =============================================================================
-- SECCIÓN 18 · Tabla 49 · Recaudación de efectivo, tubos de cambio y arqueo
--              (Módulo 35 · 35-cash-collection-vault-audit)
-- =============================================================================
-- La visita in situ demostró qué producto entró y salió del carril, pero el
-- efectivo seguía sin cadena de custodia: ni el precinto de la bolsa, ni la
-- lectura acumulada del monedero, ni el cambio cargado en los tubos quedaban
-- registrados. Sin esos datos Caja Central no puede contrastar a ciegas lo
-- contado contra lo facturado desde el vaciado anterior, y una reclamación de
-- hasta 10,00 € sigue esperando a un Técnico SAT aunque el reponedor ya esté en
-- el edificio. La Tabla 49 conserva ese corte formal y su arqueo.

CREATE TABLE IF NOT EXISTS machine_cash_collections (
    id                                  BIGINT GENERATED ALWAYS AS IDENTITY,
    collection_code                     VARCHAR(32) NOT NULL,
    restock_visit_id                    BIGINT,
    machine_id                          BIGINT NOT NULL,
    machine_code_snapshot               VARCHAR(32) NOT NULL,
    restocker_id                        BIGINT NOT NULL,
    restocker_name_snapshot             VARCHAR(150) NOT NULL,
    restocker_code_snapshot             VARCHAR(32) NOT NULL,
    bag_seal_code                       VARCHAR(40) NOT NULL,
    change_tubes_loaded_eur             NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    sales_counter_reading               NUMERIC(12, 2) NOT NULL,
    previous_sales_counter_reading      NUMERIC(12, 2),
    initial_baseline_reading_eur        NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    is_counter_reset                    BOOLEAN NOT NULL DEFAULT FALSE,
    counter_reset_notes                 VARCHAR(500),
    expected_cashbox_eur                NUMERIC(10, 2) NOT NULL,
    reception_cash_delivered_eur        NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
    receptionist_name                   VARCHAR(120),
    linked_refund_request_id            BIGINT,
    route_notes                         VARCHAR(500),
    status                              cash_collection_status NOT NULL DEFAULT 'SEALED_IN_ROUTE',
    collected_at                        TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    delivered_to_vault_at               TIMESTAMPTZ,
    delivered_to_vault_by               BIGINT,
    vault_counted_eur                   NUMERIC(10, 2),
    discrepancy_eur                     NUMERIC(10, 2),
    vault_reconciled_by                 BIGINT,
    vault_reconciled_by_name_snapshot   VARCHAR(150),
    vault_reconciled_at                 TIMESTAMPTZ,
    discrepancy_justification           VARCHAR(1000),
    client_mutation_id                  VARCHAR(64) NOT NULL,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_machine_cash_collections PRIMARY KEY (id),
    CONSTRAINT uq_machine_cash_collections_code UNIQUE (collection_code),
    CONSTRAINT uq_machine_cash_collections_bag_seal UNIQUE (bag_seal_code),
    CONSTRAINT uq_machine_cash_collections_mutation UNIQUE (restocker_id, client_mutation_id),
    CONSTRAINT fk_machine_cash_collections_visit
        FOREIGN KEY (restock_visit_id) REFERENCES machine_restock_visits (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_cash_collections_machine
        FOREIGN KEY (machine_id) REFERENCES machines (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_cash_collections_restocker
        FOREIGN KEY (restocker_id) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_cash_collections_refund
        FOREIGN KEY (linked_refund_request_id) REFERENCES refund_requests (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_cash_collections_delivered_by
        FOREIGN KEY (delivered_to_vault_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_cash_collections_reconciled_by
        FOREIGN KEY (vault_reconciled_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_machine_cash_collections_code_format
        CHECK (collection_code ~ '^MCC-[0-9]{4}-[0-9]{4,}$'),
    -- C1: el precinto se normaliza en mayúsculas, sin espacios extremos, con al
    -- menos un bloque numérico de tres dígitos y unicidad histórica global.
    CONSTRAINT chk_machine_cash_collections_bag_seal_format
        CHECK (
            bag_seal_code ~ '^[A-Z0-9_-]{6,40}$'
            AND bag_seal_code ~ '[0-9]{3,}'
        ),
    CONSTRAINT chk_machine_cash_collections_mutation_format
        CHECK (char_length(btrim(client_mutation_id)) >= 6),
    CONSTRAINT chk_machine_cash_collections_snapshots_not_empty
        CHECK (
            char_length(btrim(machine_code_snapshot)) BETWEEN 1 AND 32
            AND char_length(btrim(restocker_name_snapshot)) BETWEEN 1 AND 150
            AND char_length(btrim(restocker_code_snapshot)) BETWEEN 1 AND 32
            AND (
                vault_reconciled_by_name_snapshot IS NULL
                OR char_length(btrim(vault_reconciled_by_name_snapshot)) BETWEEN 1 AND 150
            )
        ),
    CONSTRAINT chk_machine_cash_collections_amounts_bounds
        CHECK (
            change_tubes_loaded_eur >= 0.00 AND change_tubes_loaded_eur <= 500.00
            AND sales_counter_reading >= 0.00 AND sales_counter_reading <= 9999999.99
            AND (previous_sales_counter_reading IS NULL OR (previous_sales_counter_reading >= 0.00 AND previous_sales_counter_reading <= 9999999.99))
            AND initial_baseline_reading_eur >= 0.00 AND initial_baseline_reading_eur <= 9999999.99
            AND expected_cashbox_eur >= 0.00 AND expected_cashbox_eur <= 10000.00
            AND reception_cash_delivered_eur >= 0.00 AND reception_cash_delivered_eur <= 10.00
            AND (vault_counted_eur IS NULL OR (vault_counted_eur >= 0.00 AND vault_counted_eur <= 10000.00))
        ),
    CONSTRAINT chk_machine_cash_collections_counter_coherence
        CHECK (
            (
                is_counter_reset = TRUE
                AND initial_baseline_reading_eur = 0.00
                AND counter_reset_notes IS NOT NULL
                AND char_length(btrim(counter_reset_notes)) BETWEEN 20 AND 500
                AND btrim(counter_reset_notes) ~ '([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+'
                AND expected_cashbox_eur = ROUND(sales_counter_reading, 2)
            )
            OR (
                is_counter_reset = FALSE
                AND counter_reset_notes IS NULL
                AND (
                    (
                        previous_sales_counter_reading IS NOT NULL
                        AND initial_baseline_reading_eur = 0.00
                        AND sales_counter_reading >= previous_sales_counter_reading
                        AND expected_cashbox_eur = ROUND(sales_counter_reading - previous_sales_counter_reading, 2)
                    )
                    OR (
                        previous_sales_counter_reading IS NULL
                        AND sales_counter_reading >= initial_baseline_reading_eur
                        AND expected_cashbox_eur = ROUND(sales_counter_reading - initial_baseline_reading_eur, 2)
                    )
                )
            )
        ),
    CONSTRAINT chk_machine_cash_collections_reception_coherence
        CHECK (
            (
                reception_cash_delivered_eur = 0.00
                AND receptionist_name IS NULL
                AND linked_refund_request_id IS NULL
            )
            OR (
                reception_cash_delivered_eur > 0.00
                AND receptionist_name IS NOT NULL
                AND char_length(btrim(receptionist_name)) BETWEEN 3 AND 120
            )
        ),
    CONSTRAINT chk_machine_cash_collections_vault_lifecycle
        CHECK (
            (
                status = 'SEALED_IN_ROUTE'
                AND delivered_to_vault_at IS NULL
                AND delivered_to_vault_by IS NULL
                AND vault_counted_eur IS NULL
                AND discrepancy_eur IS NULL
                AND vault_reconciled_by IS NULL
                AND vault_reconciled_by_name_snapshot IS NULL
                AND vault_reconciled_at IS NULL
                AND discrepancy_justification IS NULL
            )
            OR (
                status = 'DELIVERED_TO_VAULT'
                AND delivered_to_vault_at IS NOT NULL
                AND delivered_to_vault_at >= collected_at
                AND delivered_to_vault_by IS NOT NULL
                AND vault_counted_eur IS NULL
                AND discrepancy_eur IS NULL
                AND vault_reconciled_by IS NULL
                AND vault_reconciled_by_name_snapshot IS NULL
                AND vault_reconciled_at IS NULL
                AND discrepancy_justification IS NULL
            )
            OR (
                status = 'RECONCILED_OK'
                AND delivered_to_vault_at IS NOT NULL
                AND delivered_to_vault_at >= collected_at
                AND delivered_to_vault_by IS NOT NULL
                AND vault_counted_eur IS NOT NULL
                AND discrepancy_eur = ROUND(vault_counted_eur - expected_cashbox_eur, 2)
                AND ABS(discrepancy_eur) <= 1.00
                AND vault_reconciled_by IS NOT NULL
                AND vault_reconciled_by_name_snapshot IS NOT NULL
                AND vault_reconciled_at IS NOT NULL
                AND vault_reconciled_at >= delivered_to_vault_at
                AND (
                    discrepancy_justification IS NULL
                    OR char_length(btrim(discrepancy_justification)) BETWEEN 3 AND 1000
                )
            )
            OR (
                status = 'DISCREPANCY_FLAGGED'
                AND delivered_to_vault_at IS NOT NULL
                AND delivered_to_vault_at >= collected_at
                AND delivered_to_vault_by IS NOT NULL
                AND vault_counted_eur IS NOT NULL
                AND discrepancy_eur = ROUND(vault_counted_eur - expected_cashbox_eur, 2)
                AND ABS(discrepancy_eur) > 1.00
                AND vault_reconciled_by IS NOT NULL
                AND vault_reconciled_by_name_snapshot IS NOT NULL
                AND vault_reconciled_at IS NOT NULL
                AND vault_reconciled_at >= delivered_to_vault_at
                AND discrepancy_justification IS NOT NULL
                AND char_length(btrim(discrepancy_justification)) BETWEEN 20 AND 1000
                AND btrim(discrepancy_justification) ~ '([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+'
            )
        )
);

-- D1: a lo sumo una operación de recaudación vinculada por visita.
CREATE UNIQUE INDEX IF NOT EXISTS uq_machine_cash_collections_visit
    ON machine_cash_collections (restock_visit_id)
    WHERE restock_visit_id IS NOT NULL;

-- D3: un expediente de reintegro de conserjería solo se liquida una vez.
CREATE UNIQUE INDEX IF NOT EXISTS uq_machine_cash_collections_refund
    ON machine_cash_collections (linked_refund_request_id)
    WHERE linked_refund_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_machine_cash_collections_machine_collected
    ON machine_cash_collections (machine_id, collected_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_machine_cash_collections_restocker_collected
    ON machine_cash_collections (restocker_id, collected_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_machine_cash_collections_status_collected
    ON machine_cash_collections (status, collected_at DESC);

-- Prohibición de borrado físico (Art. III.1).
CREATE OR REPLACE TRIGGER trg_no_delete_machine_cash_collections
    BEFORE DELETE ON machine_cash_collections
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- Marca temporal de actualización.
CREATE OR REPLACE TRIGGER trg_touch_machine_cash_collections
    BEFORE UPDATE ON machine_cash_collections
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Inmutabilidad de la captura en ruta y bloqueo terminal del arqueo (Art. III.3).
CREATE OR REPLACE FUNCTION enforce_machine_cash_collections_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.status IN ('RECONCILED_OK', 'DISCREPANCY_FLAGGED') THEN
        RAISE EXCEPTION 'ART_III_3_CASH_COLLECTION_IMMUTABLE: La recaudación % ya fue arqueada en Caja Central (%) y es inmutable.', OLD.collection_code, OLD.status
            USING ERRCODE = '45000';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.collection_code IS DISTINCT FROM OLD.collection_code
       OR NEW.restock_visit_id IS DISTINCT FROM OLD.restock_visit_id
       OR NEW.machine_id IS DISTINCT FROM OLD.machine_id
       OR NEW.machine_code_snapshot IS DISTINCT FROM OLD.machine_code_snapshot
       OR NEW.restocker_id IS DISTINCT FROM OLD.restocker_id
       OR NEW.restocker_name_snapshot IS DISTINCT FROM OLD.restocker_name_snapshot
       OR NEW.restocker_code_snapshot IS DISTINCT FROM OLD.restocker_code_snapshot
       OR NEW.bag_seal_code IS DISTINCT FROM OLD.bag_seal_code
       OR NEW.change_tubes_loaded_eur IS DISTINCT FROM OLD.change_tubes_loaded_eur
       OR NEW.sales_counter_reading IS DISTINCT FROM OLD.sales_counter_reading
       OR NEW.previous_sales_counter_reading IS DISTINCT FROM OLD.previous_sales_counter_reading
       OR NEW.initial_baseline_reading_eur IS DISTINCT FROM OLD.initial_baseline_reading_eur
       OR NEW.is_counter_reset IS DISTINCT FROM OLD.is_counter_reset
       OR NEW.counter_reset_notes IS DISTINCT FROM OLD.counter_reset_notes
       OR NEW.expected_cashbox_eur IS DISTINCT FROM OLD.expected_cashbox_eur
       OR NEW.reception_cash_delivered_eur IS DISTINCT FROM OLD.reception_cash_delivered_eur
       OR NEW.receptionist_name IS DISTINCT FROM OLD.receptionist_name
       OR NEW.linked_refund_request_id IS DISTINCT FROM OLD.linked_refund_request_id
       OR NEW.route_notes IS DISTINCT FROM OLD.route_notes
       OR NEW.collected_at IS DISTINCT FROM OLD.collected_at
       OR NEW.client_mutation_id IS DISTINCT FROM OLD.client_mutation_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'ART_III_3_ROUTE_CAPTURE_IMMUTABLE: Los datos declarados en ruta de la bolsa % son inmutables tras su sellado.', OLD.bag_seal_code
            USING ERRCODE = '45000';
    END IF;

    IF OLD.status = 'DELIVERED_TO_VAULT' AND NEW.status = 'SEALED_IN_ROUTE' THEN
        RAISE EXCEPTION 'ART_III_3_INVALID_CASH_STATE_REGRESSION: Una bolsa entregada en Caja Central no puede volver a estado SEALED_IN_ROUTE.'
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_guard_machine_cash_collections
    BEFORE UPDATE ON machine_cash_collections
    FOR EACH ROW EXECUTE FUNCTION enforce_machine_cash_collections_immutability();

-- Guarda de primacía sanitaria y de conserjería (Art. II.2, C4, D3).
CREATE OR REPLACE FUNCTION enforce_cash_collection_sanitary_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_machine_code          VARCHAR(32);
    v_sanitary_status       sanitary_status;
    v_blocked_no_access     BOOLEAN;
    v_has_physical_reception BOOLEAN;
    v_thermal_incident      BOOLEAN;
    v_visit_status          restock_visit_status;
    v_visit_machine_id      BIGINT;
BEGIN
    SELECT m.code, m.sanitary_status, m.is_blocked_no_access, l.has_physical_reception
      INTO v_machine_code, v_sanitary_status, v_blocked_no_access, v_has_physical_reception
      FROM machines m
      INNER JOIN locations l ON l.id = m.location_id
     WHERE m.id = NEW.machine_id;

    IF v_sanitary_status = 'QUARANTINE' THEN
        RAISE EXCEPTION 'ART_II_SANITARY_CASH_COLLECTION_BLOCKED: La máquina % está en cuarentena sanitaria y no admite recaudación.', v_machine_code
            USING ERRCODE = '45000';
    END IF;

    IF COALESCE(v_blocked_no_access, FALSE) THEN
        RAISE EXCEPTION 'ART_II_SANITARY_CASH_COLLECTION_BLOCKED: La máquina % está fuera de servicio y no admite recaudación.', v_machine_code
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
        RAISE EXCEPTION 'ART_II_SANITARY_CASH_COLLECTION_BLOCKED: La máquina % tiene una avería térmica abierta y no admite recaudación.', v_machine_code
            USING ERRCODE = '45000';
    END IF;

    IF NEW.restock_visit_id IS NOT NULL THEN
        SELECT v.status, v.machine_id
          INTO v_visit_status, v_visit_machine_id
          FROM machine_restock_visits v
         WHERE v.id = NEW.restock_visit_id;

        IF v_visit_status = 'ABORTED_THERMAL_BREACH' THEN
            RAISE EXCEPTION 'ART_II_THERMAL_ABORT_CASH_FORBIDDEN: La visita % está abortada por rotura de cadena de frío y no admite recaudación.', NEW.restock_visit_id
                USING ERRCODE = '45000';
        END IF;

        IF v_visit_machine_id IS NOT NULL AND v_visit_machine_id <> NEW.machine_id THEN
            RAISE EXCEPTION 'ART_II_CASH_COLLECTION_VISIT_MACHINE_MISMATCH: La visita % no pertenece a la máquina %.', NEW.restock_visit_id, v_machine_code
                USING ERRCODE = '45000';
        END IF;
    END IF;

    IF NEW.reception_cash_delivered_eur > 0.00 AND COALESCE(v_has_physical_reception, FALSE) = FALSE THEN
        RAISE EXCEPTION 'LOCATION_HAS_NO_PHYSICAL_RECEPTION: La sede de la máquina % no tiene conserjería física y no admite entrega de efectivo.', v_machine_code
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_cash_collection_sanitary_guard
    BEFORE INSERT ON machine_cash_collections
    FOR EACH ROW EXECUTE FUNCTION enforce_cash_collection_sanitary_guard();


-- =============================================================================
-- Módulo 37 · Planificador de Rutas Periódicas de Carga y Priorización
--             Dinámica por Demanda (Módulo 37)
-- -----------------------------------------------------------------------------
-- Tabla 50 · machine_restock_schedules — agenda periódica versionada por fila
-- -----------------------------------------------------------------------------
-- `day_of_week` usa ISO-8601 (1 = lunes, 7 = domingo) y solo se admite en
-- `WEEKLY`; `anchor_date` solo en `BIWEEKLY`; `include_weekends` solo en
-- `DAILY`. La zona y el titular no se guardan aquí: se heredan de
-- `locations.zone_id` y de `RestockerZoneCoverageService` (D2). Toda edición
-- cierra lógicamente la fila vigente e inserta una nueva versión activa; el
-- índice único parcial garantiza una sola agenda viva por máquina (QA-2).
CREATE TABLE IF NOT EXISTS machine_restock_schedules (
    id                     BIGINT GENERATED ALWAYS AS IDENTITY,
    machine_id             BIGINT NOT NULL,
    cadence_type           restock_cadence_type NOT NULL,
    day_of_week            SMALLINT,
    anchor_date            DATE,
    preferred_time_window  restock_time_window NOT NULL DEFAULT 'ANY',
    include_weekends       BOOLEAN NOT NULL DEFAULT FALSE,
    notes                  VARCHAR(500),
    is_active              BOOLEAN NOT NULL DEFAULT TRUE,
    created_by             BIGINT NOT NULL,
    updated_by             BIGINT NOT NULL,
    deactivated_by         BIGINT,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deactivated_at         TIMESTAMPTZ,
    CONSTRAINT pk_machine_restock_schedules PRIMARY KEY (id),
    CONSTRAINT fk_mrs_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_mrs_created_by FOREIGN KEY (created_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_mrs_updated_by FOREIGN KEY (updated_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_mrs_deactivated_by FOREIGN KEY (deactivated_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    -- La rama `WEEKLY` exige la prueba de nulidad explícita: un `CHECK` que
    -- evalúa a NULL se satisface, y sin ella una agenda semanal sin día ISO se
    -- persistía (corregido por `034_restock_schedule_cadence_guard.sql`).
    CONSTRAINT chk_mrs_cadence_coherence CHECK (
        (
            (
                cadence_type = 'WEEKLY'
                AND day_of_week IS NOT NULL
                AND day_of_week BETWEEN 1 AND 7
                AND anchor_date IS NULL
            )
            OR (cadence_type = 'BIWEEKLY' AND anchor_date IS NOT NULL AND day_of_week IS NULL)
            OR (cadence_type IN ('DAILY', 'MON_WED_FRI', 'TUE_THU') AND day_of_week IS NULL AND anchor_date IS NULL)
        )
        AND (include_weekends = FALSE OR cadence_type = 'DAILY')
    ),
    CONSTRAINT chk_mrs_deactivation_coherence CHECK (
        (is_active = TRUE AND deactivated_at IS NULL AND deactivated_by IS NULL)
        OR (is_active = FALSE AND deactivated_at IS NOT NULL)
    ),
    CONSTRAINT chk_mrs_notes_length CHECK (
        notes IS NULL OR char_length(btrim(notes)) BETWEEN 1 AND 500
    )
);

-- Como máximo una agenda activa por máquina; las versiones cerradas permanecen
-- inmutables y siguen siendo válidas para el enlace histórico de visitas.
CREATE UNIQUE INDEX IF NOT EXISTS uq_machine_restock_schedule_active
    ON machine_restock_schedules (machine_id)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_mrs_machine_history
    ON machine_restock_schedules (machine_id, is_active, created_at DESC);

-- Prohibición de borrado físico (Art. III.1) y marca temporal de actualización.
CREATE OR REPLACE TRIGGER trg_no_delete_machine_restock_schedules
    BEFORE DELETE ON machine_restock_schedules
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_machine_restock_schedules
    BEFORE UPDATE ON machine_restock_schedules
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Tabla 51 · restock_route_daily_overrides — excepción diaria trazable
-- -----------------------------------------------------------------------------
-- `SKIPPED` exige causa tipificada y motivo de 20 a 500 caracteres reales
-- (Art. V.1); `REASSIGNED` exige destino y causa tipificada, con nota opcional.
-- `SUPERSEDED` solo nace de una visita física real y `REVOKED` deja siempre
-- rastro de quién y cuándo resolvió (C1). El índice único parcial impide dos
-- excepciones vivas para la misma máquina y día civil.
CREATE TABLE IF NOT EXISTS restock_route_daily_overrides (
    id                        BIGINT GENERATED ALWAYS AS IDENTITY,
    machine_id                BIGINT NOT NULL,
    service_date              DATE NOT NULL,
    override_type             restock_override_type NOT NULL,
    status                    restock_override_status NOT NULL DEFAULT 'ACTIVE',
    original_restocker_id     BIGINT,
    target_restocker_id       BIGINT,
    skip_reason_code          restock_skip_reason_code,
    reassignment_reason_code  restock_reassignment_reason_code,
    reason_text               VARCHAR(500),
    had_active_fefo_alert     BOOLEAN NOT NULL DEFAULT FALSE,
    triggered_notification_id BIGINT,
    client_mutation_id        VARCHAR(64),
    superseded_by_visit_id    BIGINT,
    created_by                BIGINT NOT NULL,
    resolved_by               BIGINT,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at               TIMESTAMPTZ,
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_restock_route_daily_overrides PRIMARY KEY (id),
    CONSTRAINT fk_rrdo_machine FOREIGN KEY (machine_id)
        REFERENCES machines (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_rrdo_original_restocker FOREIGN KEY (original_restocker_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_rrdo_target_restocker FOREIGN KEY (target_restocker_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_rrdo_notification FOREIGN KEY (triggered_notification_id)
        REFERENCES notification_outbox (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_rrdo_superseded_visit FOREIGN KEY (superseded_by_visit_id)
        REFERENCES machine_restock_visits (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_rrdo_created_by FOREIGN KEY (created_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_rrdo_resolved_by FOREIGN KEY (resolved_by)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_rrdo_type_fields_coherence CHECK (
        (
            override_type = 'SKIPPED'
            AND skip_reason_code IS NOT NULL
            AND reassignment_reason_code IS NULL
            AND target_restocker_id IS NULL
            AND reason_text IS NOT NULL
            AND char_length(btrim(reason_text)) BETWEEN 20 AND 500
        )
        OR (
            override_type = 'REASSIGNED'
            AND target_restocker_id IS NOT NULL
            AND reassignment_reason_code IS NOT NULL
            AND skip_reason_code IS NULL
            AND (reason_text IS NULL OR char_length(btrim(reason_text)) <= 500)
        )
    ),
    CONSTRAINT chk_rrdo_status_resolution_coherence CHECK (
        (status = 'ACTIVE' AND resolved_at IS NULL AND superseded_by_visit_id IS NULL)
        OR (status = 'SUPERSEDED' AND resolved_at IS NOT NULL AND superseded_by_visit_id IS NOT NULL AND override_type = 'SKIPPED')
        OR (status = 'REVOKED' AND resolved_at IS NOT NULL)
    ),
    CONSTRAINT chk_rrdo_client_mutation_format CHECK (
        client_mutation_id IS NULL
        OR (char_length(btrim(client_mutation_id)) BETWEEN 8 AND 64 AND client_mutation_id ~ '^[A-Za-z0-9_.:-]+$')
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_restock_override_active_machine_day
    ON restock_route_daily_overrides (machine_id, service_date)
    WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_rrdo_service_date_target
    ON restock_route_daily_overrides (service_date, target_restocker_id)
    WHERE status = 'ACTIVE' AND override_type = 'REASSIGNED';

-- Prohibición de borrado físico (Art. III.1) y marca temporal de actualización.
CREATE OR REPLACE TRIGGER trg_no_delete_restock_route_daily_overrides
    BEFORE DELETE ON restock_route_daily_overrides
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_touch_restock_route_daily_overrides
    BEFORE UPDATE ON restock_route_daily_overrides
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


-- -----------------------------------------------------------------------------
-- Evolución de Tabla 47 · enlace histórico con la agenda (RF-01.1.4, RF-04.2)
-- -----------------------------------------------------------------------------
-- La clave foránea se declara aquí y no en el `CREATE TABLE` de la visita
-- porque la Tabla 50 se define después. `ON DELETE RESTRICT` protege el
-- histórico: una agenda referenciada por una visita no puede desaparecer.
DO $do$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conname = 'fk_machine_restock_visits_route_schedule'
           AND conrelid = 'machine_restock_visits'::regclass
    ) THEN
        ALTER TABLE machine_restock_visits
            ADD CONSTRAINT fk_machine_restock_visits_route_schedule
            FOREIGN KEY (route_schedule_id)
            REFERENCES machine_restock_schedules (id)
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

CREATE INDEX IF NOT EXISTS idx_machine_restock_visits_schedule
    ON machine_restock_visits (route_schedule_id)
    WHERE route_schedule_id IS NOT NULL;


-- =============================================================================
-- Módulo 39 · Auditoría Local mediante Importación de Ficheros Estándar
--             EVA-DTS (.dex) en Ruta (Feature 33)
-- -----------------------------------------------------------------------------
-- Tabla 52 · machine_dex_audits — cabecera inmutable del volcado `.dex`
-- -----------------------------------------------------------------------------
-- El fichero crudo se conserva íntegro (`raw_payload`, C3) y la cabecera congela
-- toda su captura desde el `INSERT` (Art. III.3). Los vínculos con la visita in
-- situ (M34), la recaudación (M35) y la incidencia (M16/M36) viven aquí como
-- claves foráneas NULL-ables, de modo que el DDL de esas tablas no cambia
-- (RF-01.1, D1). La unión de una visita o una recaudación se hace una sola vez
-- mientras el volcado está `ACTIVE`, y la anulación lógica `ACTIVE` → `VOIDED`
-- libera la huella `SHA-256` para permitir la reimportación correcta.
CREATE TABLE IF NOT EXISTS machine_dex_audits (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    audit_code                  VARCHAR(24) NOT NULL,
    machine_id                  BIGINT NOT NULL,
    machine_code_snapshot       VARCHAR(32) NOT NULL,
    machine_type_snapshot       machine_type NOT NULL,
    imported_by                 BIGINT NOT NULL,
    importer_role_snapshot      user_role NOT NULL,
    importer_name_snapshot      VARCHAR(150) NOT NULL,
    import_source               dex_import_source NOT NULL,
    status                      dex_audit_status NOT NULL DEFAULT 'ACTIVE',
    restock_visit_id            BIGINT,
    cash_collection_id          BIGINT,
    incident_id                 BIGINT,
    original_filename           VARCHAR(255) NOT NULL,
    file_size_bytes             INT NOT NULL,
    sha256_hash                 CHAR(64) NOT NULL,
    raw_payload                 TEXT NOT NULL,
    dxs_comm_id                 VARCHAR(64),
    dxs_version                 VARCHAR(32),
    dex_machine_identifier      VARCHAR(64),
    identity_mismatch_warning   BOOLEAN NOT NULL DEFAULT FALSE,
    id4_decimal_places          SMALLINT NOT NULL DEFAULT 2,
    ignored_unknown_lines_count INT NOT NULL DEFAULT 0,
    va1_total_sales_eur         NUMERIC(12, 2) NOT NULL,
    va1_total_vend_units        BIGINT NOT NULL,
    va1_reset_sales_eur         NUMERIC(12, 2),
    va1_reset_vend_units        BIGINT,
    ca3_cashbox_eur             NUMERIC(12, 2),
    ca3_coin_tubes_eur          NUMERIC(12, 2),
    ca3_bills_in_eur            NUMERIC(12, 2),
    previous_audit_id           BIGINT,
    counter_reset_detected      BOOLEAN NOT NULL DEFAULT FALSE,
    -- QA-2: el volcado llegó con retraso y ya existía uno posterior en el tiempo.
    out_of_order_sync           BOOLEAN NOT NULL DEFAULT FALSE,
    delta_source                VARCHAR(24) NOT NULL,
    delta_sales_eur             NUMERIC(12, 2),
    delta_vend_units            BIGINT,
    client_mutation_id          VARCHAR(64),
    captured_at                 TIMESTAMPTZ NOT NULL,
    void_reason                 TEXT,
    voided_by                   BIGINT,
    voided_by_name_snapshot     VARCHAR(150),
    voided_at                   TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_machine_dex_audits PRIMARY KEY (id),
    CONSTRAINT uq_machine_dex_audits_code UNIQUE (audit_code),
    CONSTRAINT fk_machine_dex_audits_machine
        FOREIGN KEY (machine_id) REFERENCES machines (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_dex_audits_imported_by
        FOREIGN KEY (imported_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_dex_audits_restock_visit
        FOREIGN KEY (restock_visit_id) REFERENCES machine_restock_visits (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_dex_audits_cash_collection
        FOREIGN KEY (cash_collection_id) REFERENCES machine_cash_collections (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_dex_audits_incident
        FOREIGN KEY (incident_id) REFERENCES incidents (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_dex_audits_previous
        FOREIGN KEY (previous_audit_id) REFERENCES machine_dex_audits (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_dex_audits_voided_by
        FOREIGN KEY (voided_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_machine_dex_audits_code_format
        CHECK (audit_code ~ '^DEX-[0-9]{4}-[0-9]{4,}$'),
    CONSTRAINT chk_machine_dex_audits_hash_format
        CHECK (sha256_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT chk_machine_dex_audits_file_size
        CHECK (file_size_bytes BETWEEN 1 AND 1048576),
    CONSTRAINT chk_machine_dex_audits_payload_not_empty
        CHECK (char_length(raw_payload) BETWEEN 1 AND 1048576),
    CONSTRAINT chk_machine_dex_audits_id4_scale
        CHECK (id4_decimal_places BETWEEN 0 AND 4),
    CONSTRAINT chk_machine_dex_audits_snapshots_not_empty
        CHECK (
            char_length(btrim(machine_code_snapshot)) BETWEEN 1 AND 32
            AND char_length(btrim(importer_name_snapshot)) BETWEEN 1 AND 150
            AND char_length(btrim(original_filename)) BETWEEN 1 AND 255
        ),
    CONSTRAINT chk_machine_dex_audits_counters_not_negative
        CHECK (
            va1_total_sales_eur >= 0.00 AND va1_total_sales_eur <= 9999999999.99
            AND va1_total_vend_units >= 0 AND va1_total_vend_units <= 999999999
            AND (va1_reset_sales_eur IS NULL OR (va1_reset_sales_eur >= 0.00 AND va1_reset_sales_eur <= 9999999999.99))
            AND (va1_reset_vend_units IS NULL OR (va1_reset_vend_units >= 0 AND va1_reset_vend_units <= 999999999))
            AND (ca3_cashbox_eur IS NULL OR (ca3_cashbox_eur >= 0.00 AND ca3_cashbox_eur <= 9999999999.99))
            AND (ca3_coin_tubes_eur IS NULL OR (ca3_coin_tubes_eur >= 0.00 AND ca3_coin_tubes_eur <= 9999999999.99))
            AND (ca3_bills_in_eur IS NULL OR (ca3_bills_in_eur >= 0.00 AND ca3_bills_in_eur <= 9999999999.99))
            AND ignored_unknown_lines_count >= 0
        ),
    CONSTRAINT chk_machine_dex_audits_mutation_format
        CHECK (
            client_mutation_id IS NULL
            OR (
                char_length(btrim(client_mutation_id)) BETWEEN 8 AND 64
                AND client_mutation_id ~ '^[A-Za-z0-9_.:-]+$'
            )
        ),
    CONSTRAINT chk_machine_dex_audits_delta_coherence
        CHECK (
            (
                delta_source = 'INITIAL_BASELINE'
                AND previous_audit_id IS NULL
                AND counter_reset_detected = FALSE
                AND delta_sales_eur IS NULL
                AND delta_vend_units IS NULL
            )
            OR (
                delta_source = 'PREVIOUS_AUDIT'
                AND previous_audit_id IS NOT NULL
                AND counter_reset_detected = FALSE
                AND delta_sales_eur IS NOT NULL
                AND delta_vend_units IS NOT NULL
            )
            OR (
                delta_source = 'RESET_FALLBACK'
                AND previous_audit_id IS NOT NULL
                AND counter_reset_detected = TRUE
                AND (delta_sales_eur IS NOT NULL OR delta_vend_units IS NOT NULL)
            )
            OR (
                delta_source = 'UNAVAILABLE'
                AND previous_audit_id IS NOT NULL
                AND counter_reset_detected = TRUE
                AND delta_sales_eur IS NULL
                AND delta_vend_units IS NULL
            )
        ),
    CONSTRAINT chk_machine_dex_audits_void_coherence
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
                AND void_reason IS NOT NULL
                AND char_length(btrim(void_reason)) BETWEEN 20 AND 500
                AND btrim(void_reason) ~ '([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+'
                AND voided_by IS NOT NULL
                AND voided_by_name_snapshot IS NOT NULL
                AND char_length(btrim(voided_by_name_snapshot)) BETWEEN 1 AND 150
                AND voided_at IS NOT NULL
                AND voided_at >= created_at
            )
        )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_machine_dex_audits_machine_hash
    ON machine_dex_audits (machine_id, sha256_hash)
    WHERE status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS uq_machine_dex_audits_actor_mutation
    ON machine_dex_audits (imported_by, client_mutation_id)
    WHERE client_mutation_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_machine_dex_audits_visit
    ON machine_dex_audits (restock_visit_id)
    WHERE status = 'ACTIVE' AND restock_visit_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_machine_dex_audits_cash_collection
    ON machine_dex_audits (cash_collection_id)
    WHERE status = 'ACTIVE' AND cash_collection_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_machine_dex_audits_machine_captured
    ON machine_dex_audits (machine_id, captured_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_machine_dex_audits_status_captured
    ON machine_dex_audits (status, captured_at DESC);

CREATE INDEX IF NOT EXISTS idx_machine_dex_audits_imported_by_captured
    ON machine_dex_audits (imported_by, captured_at DESC, id DESC);


-- -----------------------------------------------------------------------------
-- Tabla 53 · machine_dex_selection_lines — desglose `PA1`/`PA2` inmutable
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS machine_dex_selection_lines (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY,
    dex_audit_id                BIGINT NOT NULL,
    line_sequence               INT NOT NULL,
    raw_selection_code          VARCHAR(32) NOT NULL,
    normalized_selection_code   VARCHAR(24) NOT NULL,
    matched_slot_id             BIGINT,
    matched_slot_code_snapshot  VARCHAR(24),
    match_status                dex_selection_match_status NOT NULL,
    unit_price_eur              NUMERIC(10, 2),
    total_vend_units            BIGINT NOT NULL,
    total_sales_eur             NUMERIC(12, 2) NOT NULL,
    reset_vend_units            BIGINT,
    reset_sales_eur             NUMERIC(12, 2),
    delta_vend_units            BIGINT,
    delta_sales_eur             NUMERIC(12, 2),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_machine_dex_selection_lines PRIMARY KEY (id),
    CONSTRAINT uq_machine_dex_selection_lines_sequence UNIQUE (dex_audit_id, line_sequence),
    CONSTRAINT uq_machine_dex_selection_lines_code UNIQUE (dex_audit_id, normalized_selection_code),
    CONSTRAINT fk_machine_dex_selection_lines_audit
        FOREIGN KEY (dex_audit_id) REFERENCES machine_dex_audits (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_machine_dex_selection_lines_slot
        FOREIGN KEY (matched_slot_id) REFERENCES machine_planogram_slots (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_machine_dex_selection_lines_sequence_positive
        CHECK (line_sequence >= 1),
    CONSTRAINT chk_machine_dex_selection_lines_codes_not_empty
        CHECK (
            char_length(btrim(raw_selection_code)) BETWEEN 1 AND 32
            AND char_length(btrim(normalized_selection_code)) BETWEEN 1 AND 24
        ),
    CONSTRAINT chk_machine_dex_selection_lines_units_not_negative
        CHECK (
            total_vend_units >= 0 AND total_vend_units <= 999999999
            AND total_sales_eur >= 0.00 AND total_sales_eur <= 9999999999.99
            AND (reset_vend_units IS NULL OR (reset_vend_units >= 0 AND reset_vend_units <= 999999999))
            AND (reset_sales_eur IS NULL OR (reset_sales_eur >= 0.00 AND reset_sales_eur <= 9999999999.99))
            AND (unit_price_eur IS NULL OR (unit_price_eur >= 0.00 AND unit_price_eur <= 999999.99))
        ),
    CONSTRAINT chk_machine_dex_selection_lines_match_coherence
        CHECK (
            (
                match_status IN ('EXACT_MATCH', 'LEADING_ZERO_MATCH')
                AND matched_slot_id IS NOT NULL
                AND matched_slot_code_snapshot IS NOT NULL
                AND char_length(btrim(matched_slot_code_snapshot)) BETWEEN 1 AND 24
            )
            OR (
                match_status IN ('AMBIGUOUS', 'UNMAPPED', 'HOT_DRINKS_SELECTION')
                AND matched_slot_id IS NULL
                AND matched_slot_code_snapshot IS NULL
            )
        )
);

CREATE INDEX IF NOT EXISTS idx_machine_dex_selection_lines_audit
    ON machine_dex_selection_lines (dex_audit_id, line_sequence);

CREATE INDEX IF NOT EXISTS idx_machine_dex_selection_lines_slot
    ON machine_dex_selection_lines (matched_slot_id)
    WHERE matched_slot_id IS NOT NULL;


-- -----------------------------------------------------------------------------
-- Tabla 54 · machine_dex_event_lines — eventos `EA1`/`EA2` inmutables (QA-4)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS machine_dex_event_lines (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY,
    dex_audit_id            BIGINT NOT NULL,
    line_sequence           INT NOT NULL,
    source_block            VARCHAR(3) NOT NULL,
    event_code              VARCHAR(32) NOT NULL,
    event_category          dex_event_category NOT NULL,
    severity                dex_event_severity NOT NULL,
    occurrence_count        INT NOT NULL DEFAULT 1,
    count_since_reset       INT,
    count_since_init        INT,
    is_active_flag          BOOLEAN NOT NULL DEFAULT FALSE,
    event_occurred_at_raw   VARCHAR(32),
    description_es          VARCHAR(255) NOT NULL,
    is_thermal_alert        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_machine_dex_event_lines PRIMARY KEY (id),
    CONSTRAINT uq_machine_dex_event_lines_sequence UNIQUE (dex_audit_id, line_sequence),
    CONSTRAINT fk_machine_dex_event_lines_audit
        FOREIGN KEY (dex_audit_id) REFERENCES machine_dex_audits (id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_machine_dex_event_lines_sequence_positive
        CHECK (line_sequence >= 1),
    CONSTRAINT chk_machine_dex_event_lines_source_block
        CHECK (source_block IN ('EA1', 'EA2')),
    CONSTRAINT chk_machine_dex_event_lines_code_not_empty
        CHECK (char_length(btrim(event_code)) BETWEEN 1 AND 32),
    CONSTRAINT chk_machine_dex_event_lines_description_not_empty
        CHECK (char_length(btrim(description_es)) BETWEEN 1 AND 255),
    CONSTRAINT chk_machine_dex_event_lines_occurrence_positive
        CHECK (
            occurrence_count >= 1
            AND (count_since_reset IS NULL OR (count_since_reset >= 0 AND count_since_reset <= 999999999))
            AND (count_since_init IS NULL OR (count_since_init >= 0 AND count_since_init <= 999999999))
        ),
    CONSTRAINT chk_machine_dex_event_lines_thermal_coherence
        CHECK (is_thermal_alert = FALSE OR event_category = 'THERMAL_REFRIGERATION')
);

CREATE INDEX IF NOT EXISTS idx_machine_dex_event_lines_audit
    ON machine_dex_event_lines (dex_audit_id, line_sequence);

CREATE INDEX IF NOT EXISTS idx_machine_dex_event_lines_category
    ON machine_dex_event_lines (dex_audit_id, event_category, severity);


-- Prohibición de borrado físico (Art. III.1).
CREATE OR REPLACE TRIGGER trg_no_delete_machine_dex_audits
    BEFORE DELETE ON machine_dex_audits
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_no_delete_machine_dex_selection_lines
    BEFORE DELETE ON machine_dex_selection_lines
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

CREATE OR REPLACE TRIGGER trg_no_delete_machine_dex_event_lines
    BEFORE DELETE ON machine_dex_event_lines
    FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- Marca temporal de actualización de la cabecera.
CREATE OR REPLACE TRIGGER trg_touch_machine_dex_audits
    BEFORE UPDATE ON machine_dex_audits
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Inmutabilidad de las líneas parseadas (Art. III.3).
CREATE OR REPLACE FUNCTION prevent_dex_line_rewrite()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'ART_III_3_DEX_LINE_IMMUTABLE: Las líneas parseadas de un volcado .dex son inmutables desde su alta.'
        USING ERRCODE = '45000';
END;
$$;

CREATE OR REPLACE TRIGGER trg_immutable_machine_dex_selection_lines
    BEFORE UPDATE ON machine_dex_selection_lines
    FOR EACH ROW EXECUTE FUNCTION prevent_dex_line_rewrite();

CREATE OR REPLACE TRIGGER trg_immutable_machine_dex_event_lines
    BEFORE UPDATE ON machine_dex_event_lines
    FOR EACH ROW EXECUTE FUNCTION prevent_dex_line_rewrite();

-- Ciclo de vida por etapas de la cabecera (Art. III.3, Art. V.1).
CREATE OR REPLACE FUNCTION enforce_machine_dex_audits_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.status = 'VOIDED' THEN
        RAISE EXCEPTION 'ART_III_3_DEX_AUDIT_TERMINAL: El volcado % ya está anulado y no admite más escrituras.', OLD.audit_code
            USING ERRCODE = '45000';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.audit_code IS DISTINCT FROM OLD.audit_code
       OR NEW.machine_id IS DISTINCT FROM OLD.machine_id
       OR NEW.machine_code_snapshot IS DISTINCT FROM OLD.machine_code_snapshot
       OR NEW.machine_type_snapshot IS DISTINCT FROM OLD.machine_type_snapshot
       OR NEW.imported_by IS DISTINCT FROM OLD.imported_by
       OR NEW.importer_role_snapshot IS DISTINCT FROM OLD.importer_role_snapshot
       OR NEW.importer_name_snapshot IS DISTINCT FROM OLD.importer_name_snapshot
       OR NEW.import_source IS DISTINCT FROM OLD.import_source
       OR NEW.original_filename IS DISTINCT FROM OLD.original_filename
       OR NEW.file_size_bytes IS DISTINCT FROM OLD.file_size_bytes
       OR NEW.sha256_hash IS DISTINCT FROM OLD.sha256_hash
       OR NEW.raw_payload IS DISTINCT FROM OLD.raw_payload
       OR NEW.dxs_comm_id IS DISTINCT FROM OLD.dxs_comm_id
       OR NEW.dxs_version IS DISTINCT FROM OLD.dxs_version
       OR NEW.dex_machine_identifier IS DISTINCT FROM OLD.dex_machine_identifier
       OR NEW.identity_mismatch_warning IS DISTINCT FROM OLD.identity_mismatch_warning
       OR NEW.id4_decimal_places IS DISTINCT FROM OLD.id4_decimal_places
       OR NEW.ignored_unknown_lines_count IS DISTINCT FROM OLD.ignored_unknown_lines_count
       OR NEW.va1_total_sales_eur IS DISTINCT FROM OLD.va1_total_sales_eur
       OR NEW.va1_total_vend_units IS DISTINCT FROM OLD.va1_total_vend_units
       OR NEW.va1_reset_sales_eur IS DISTINCT FROM OLD.va1_reset_sales_eur
       OR NEW.va1_reset_vend_units IS DISTINCT FROM OLD.va1_reset_vend_units
       OR NEW.ca3_cashbox_eur IS DISTINCT FROM OLD.ca3_cashbox_eur
       OR NEW.ca3_coin_tubes_eur IS DISTINCT FROM OLD.ca3_coin_tubes_eur
       OR NEW.ca3_bills_in_eur IS DISTINCT FROM OLD.ca3_bills_in_eur
       OR NEW.previous_audit_id IS DISTINCT FROM OLD.previous_audit_id
       OR NEW.counter_reset_detected IS DISTINCT FROM OLD.counter_reset_detected
       OR NEW.out_of_order_sync IS DISTINCT FROM OLD.out_of_order_sync
       OR NEW.delta_source IS DISTINCT FROM OLD.delta_source
       OR NEW.delta_sales_eur IS DISTINCT FROM OLD.delta_sales_eur
       OR NEW.delta_vend_units IS DISTINCT FROM OLD.delta_vend_units
       OR NEW.client_mutation_id IS DISTINCT FROM OLD.client_mutation_id
       OR NEW.captured_at IS DISTINCT FROM OLD.captured_at
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'ART_III_3_DEX_AUDIT_IMMUTABLE: Los datos de captura del volcado % son inmutables tras el alta.', OLD.audit_code
            USING ERRCODE = '45000';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF OLD.status <> 'ACTIVE' OR NEW.status <> 'VOIDED' THEN
            RAISE EXCEPTION 'ART_III_3_DEX_AUDIT_INVALID_TRANSITION: El volcado % solo admite la transición ACTIVE -> VOIDED.', OLD.audit_code
                USING ERRCODE = '45000';
        END IF;

        IF NEW.restock_visit_id IS DISTINCT FROM OLD.restock_visit_id
           OR NEW.cash_collection_id IS DISTINCT FROM OLD.cash_collection_id
           OR NEW.incident_id IS DISTINCT FROM OLD.incident_id THEN
            RAISE EXCEPTION 'ART_III_3_DEX_AUDIT_VOID_LINK_FORBIDDEN: La anulación del volcado % no puede enlazar ni desenlazar operaciones.', OLD.audit_code
                USING ERRCODE = '45000';
        END IF;
    ELSE
        IF (OLD.restock_visit_id IS NOT NULL AND NEW.restock_visit_id IS DISTINCT FROM OLD.restock_visit_id)
           OR (OLD.cash_collection_id IS NOT NULL AND NEW.cash_collection_id IS DISTINCT FROM OLD.cash_collection_id)
           OR (OLD.incident_id IS NOT NULL AND NEW.incident_id IS DISTINCT FROM OLD.incident_id) THEN
            RAISE EXCEPTION 'ART_III_3_DEX_AUDIT_LINK_IMMUTABLE: El vínculo del volcado % ya estaba fijado y no se puede reescribir.', OLD.audit_code
                USING ERRCODE = '45000';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_guard_machine_dex_audits
    BEFORE UPDATE ON machine_dex_audits
    FOR EACH ROW EXECUTE FUNCTION enforce_machine_dex_audits_immutability();

-- Primacía sanitaria en el alta del Reponedor (Art. II.2, QA-1).
CREATE OR REPLACE FUNCTION enforce_dex_audit_sanitary_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_machine_code      VARCHAR(32);
    v_sanitary_status   sanitary_status;
    v_thermal_incident  BOOLEAN;
BEGIN
    IF NEW.importer_role_snapshot IS DISTINCT FROM 'RESTOCKER' THEN
        RETURN NEW;
    END IF;

    SELECT m.code, m.sanitary_status
      INTO v_machine_code, v_sanitary_status
      FROM machines m
     WHERE m.id = NEW.machine_id;

    IF v_sanitary_status = 'QUARANTINE' THEN
        RAISE EXCEPTION 'ART_II_SANITARY_DEX_BLOCKED: La máquina % está en cuarentena sanitaria y no admite auditoría .dex del Reponedor.', v_machine_code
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
        RAISE EXCEPTION 'ART_II_SANITARY_DEX_BLOCKED: La máquina % tiene una avería térmica abierta y no admite auditoría .dex del Reponedor.', v_machine_code
            USING ERRCODE = '45000';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_enforce_dex_audit_sanitary_guard
    BEFORE INSERT ON machine_dex_audits
    FOR EACH ROW EXECUTE FUNCTION enforce_dex_audit_sanitary_guard();


-- =============================================================================
-- SECCIÓN 41 · Módulo 40 · Mantenimiento preventivo por desgaste real
-- =============================================================================
-- Tablas 55–58, índice único parcial de orden `USAGE_WEAR` viva y disparadores
-- constitucionales. `preventive_orders` no gana ni una columna: solo el índice
-- QA-1 y el cerrojo sanitario del Art. II.2. El índice y los guardas excluyen
-- los tres tipos sanitarios en vez de nombrar `USAGE_WEAR`, la misma forma que
-- usa la migración 036 para no consumir un valor de ENUM recién añadido dentro
-- de su transacción. El catálogo de tipos de orden es cerrado (Art. IV).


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
    CONSTRAINT chk_machine_usage_readings_estimated_coherence
        CHECK ((source = 'RESTOCK_ESTIMATED') = is_estimated),
    CONSTRAINT chk_machine_usage_readings_exact_counter
        CHECK (is_estimated = TRUE OR counter_value IS NOT NULL),
    CONSTRAINT chk_machine_usage_readings_dex_link
        CHECK (source <> 'DEX_AUDIT' OR dex_audit_id IS NOT NULL),
    CONSTRAINT chk_machine_usage_readings_estimate_link
        CHECK (source <> 'RESTOCK_ESTIMATED' OR restock_visit_id IS NOT NULL),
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

CREATE UNIQUE INDEX IF NOT EXISTS uq_preventive_orders_active_usage_wear
    ON preventive_orders (machine_id)
    WHERE order_type NOT IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA')
      AND status IN ('PENDING_ASSIGNMENT', 'SCHEDULED', 'IN_INSPECTION', 'EXPIRED')
      AND deleted_at IS NULL;


-- =============================================================================
-- SECCIÓN 42 · Módulo 41 · Alerta y retirada sanitaria transversal de lotes
-- =============================================================================
-- Tablas 59–61, índices únicos parciales y de radar, e inmutabilidad por etapas
-- del expediente de retirada (Art. III.3). El lote bloqueado se defiende también
-- en el motor, no solo en el servicio (Art. II): M33 y M34 rechazan cargarlo o
-- incrementarlo con `SQLSTATE '45000'`.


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


-- RESULTADO DEL FICHERO COMPLETO
-- =============================================================================
-- 61 tablas (las 61 del contrato de correspondencia) · 77 columnas `ENUM` · 22
-- funciones de blindaje: `prevent_hard_delete()`,
-- `touch_updated_at()`, `prevent_service_sheet_rewrite()`,
-- `prevent_satisfaction_survey_rewrite()`, `prevent_service_sheet_update()`
-- (las tres últimas de bloqueo de `UPDATE` comparten forma) y
-- `enforce_incident_assignments_immutability()` (Módulo 26) y
-- `enforce_troubleshooting_guides_immutability()` (Módulo 28) y
-- `enforce_sanitary_spoilage_records_immutability()` (Módulo 29) y las cuatro del
-- cerrojo sanitario del Módulo 32 (`is_planogram_product_compatible_with_machine()`,
-- `enforce_planogram_slot_compatibility()`, `validate_product_update_against_planograms()`
-- y `validate_machine_type_against_planogram()`) y las dos del cerrojo sanitario
-- del Módulo 33 (`enforce_van_stock_cold_chain_batch()` y
-- `enforce_loading_order_cold_chain_dispatch()`) y las tres del blindaje de la
-- visita in situ del Módulo 34 (`prevent_restock_visit_mutation()`,
-- `enforce_restock_visit_sanitary_guard()` y `enforce_restock_visit_item_guard()`)
-- y las dos del blindaje de la recaudación del Módulo 35
-- (`enforce_machine_cash_collections_immutability()` y
-- `enforce_cash_collection_sanitary_guard()`)
-- 112 disparadores: 54 `BEFORE DELETE` (`trg_no_delete_*`, Art. III.1), 31
-- `BEFORE UPDATE` (`trg_touch_*`, forma PostgreSQL de D-2), 14 `BEFORE UPDATE` de
-- bloqueo (`trg_no_update_incident_service_sheets`,
-- `trg_no_update_incident_satisfaction_surveys` y
-- `trg_no_update_technician_shift_logs`, `trg_immutable_root_causes`,
-- `trg_immutable_standard_solutions`, `trg_immutable_incident_assignments` y
-- `trg_immutable_machine_troubleshooting_guides`,
-- `trg_immutable_sanitary_spoilage_records` y
-- `trg_incidents_protect_sla_tier_snapshot`,
-- `trg_validate_product_update_against_planograms` y
-- `trg_validate_machine_type_against_planogram` del Módulo 32,
-- `trg_immutable_machine_restock_visits` y `trg_immutable_machine_restock_visit_items`
-- del Módulo 34, y `trg_guard_machine_cash_collections` del Módulo 35) y 2 del
-- cerrojo sanitario de frío y lote del Módulo 33
-- (`trg_enforce_van_stock_cold_chain_batch`, `BEFORE INSERT OR UPDATE`, y
-- `trg_enforce_loading_order_cold_chain_dispatch`) y 2 del cerrojo térmico de la
-- visita in situ del Módulo 34 (`trg_enforce_restock_visit_sanitary_guard` y
-- `trg_enforce_restock_visit_item_guard`, `BEFORE INSERT`) y 1 del cerrojo
-- sanitario de la recaudación del Módulo 35
-- (`trg_enforce_cash_collection_sanitary_guard`, `BEFORE INSERT`)
-- 95 restricciones nombradas: 54 claves primarias (la del mapeo de códigos postales
-- es el propio CP, no un identificador sintético) y 41 únicas
-- 149 restricciones `CHECK`: las 23 declaradas hasta el Módulo 20 más las 6 del
-- Módulo 21 (3 en ausencias y 3 en turnos), las 4 del Módulo 22 (2 en turnos y 2
-- en la bitácora), las 12 del Módulo 23 (5 en órdenes y 7 en líneas) y las 4 del
-- Módulo 24 (formato del identificador, tipo de parada, operación y resultado) y
-- las 2 del Módulo 26 (snapshots no vacíos y coherencia de cierre del tramo) y
-- las 5 del Módulo 27 (desglose unitario, costes no negativos, longitud de notas de
-- recepción, longitud del dictamen y coherencia terminal del ciclo de taller) y
-- las 5 del Módulo 28 (modelo no vacío, longitud del título, cotas de códigos de
-- error, de pasos y de repuestos recomendados) y las 8 del Módulo 29 (origen de
-- cuarentena, cotas de unidades, coherencia de máquina vacía, longitud de lotes,
-- rango térmico, fotografía no vacía, longitud de observaciones y coherencia
-- contable del coste y su ajuste) y las 4 del Módulo 31 (valores y coherencia de
-- `role_in_zone` con `is_primary`, orden de la baja lógica y prohibición de que un
-- reponedor quede de guardia técnica), las 12 del Módulo 32 (8 del producto y 4
-- del carril) y las 13 del Módulo 33 (3 del stock por lote, 5 de la orden y 5 de
-- la línea) y las 9 del Módulo 34 (5 de la visita, 3 de la línea de visita y el
-- formato del lote vigente del carril) y las 8 del Módulo 35 (formato del código y
-- del precinto, idempotencia, snapshots, cotas económicas, coherencia del contador
-- con y sin reseteo, coherencia de la entrega en conserjería y ciclo de vida del
-- arqueo con la tolerancia de ±1,00 €), las 6 del Módulo 37 (3 de la agenda
-- periódica y 3 de la excepción diaria) y las 20 del Módulo 39 (10 de la cabecera
-- del volcado, 4 de la selección `PA1`/`PA2` y 6 del evento `EA1`/`EA2`)
-- · 143 claves foráneas con las reglas declaradas en el contrato §2.4
-- 148 índices secundarios —uno por índice no único del esquema local y con las mismas
-- columnas (D-9), más los del Módulo 17 (5), el Módulo 18 (2), el Módulo 19 (1), el
-- Módulo 20 (3), el Módulo 21 (3), el Módulo 22 (2), el Módulo 23 (5) y el
-- Módulo 24 (2), el Módulo 26 (3), el Módulo 27 (6), el Módulo 28 (3) y el
-- Módulo 29 (4), el Módulo 31 (2) y el Módulo 32 (3), el Módulo 33 (3) y el
-- Módulo 34 (5), el Módulo 35 (3), el Módulo 37 (2) y el Módulo 39 (7)— y veinte
-- índices únicos parciales:
-- `uq_incident_assignments_active_custody` (M26, Art. V.3), `uq_machine_active_ticket` (D-6),
-- `uq_technician_zone_live`, `uq_technician_primary_zone` (Resolución QA 10),
-- `uq_users_telegram_chat_id` (M16), `uq_zone_postal_codes_live` (M17),
-- `uq_tech_shifts_single_active` (M21, Resolución R3),
-- `uq_van_restock_open_per_tech` (M23, Decisión D3), `uq_restocker_zone_live` y
-- `uq_restocker_primary_zone` (M31, RF-02.1 y QA 1) y
-- `uq_product_loading_orders_active_restocker` (M33, D3, RF-02.3),
-- `uq_machine_cash_collections_visit` y `uq_machine_cash_collections_refund`
-- (M35, D1 y D3), `uq_machine_restock_schedule_active` y
-- `uq_restock_override_active_machine_day` (M37, QA-2 y C1), y
-- `uq_machine_dex_audits_machine_hash`, `uq_machine_dex_audits_actor_mutation`,
-- `uq_machine_dex_audits_visit` y `uq_machine_dex_audits_cash_collection`
-- (M39, QA-2, QA-4 y D1). La identidad
-- de la visita in situ (`uq_machine_restock_visits_code`) y la idempotencia del
-- móvil (`uq_machine_restock_visits_mutation`, M34, D4) son restricciones únicas
-- plenas, no parciales: rigen sobre toda la tabla histórica.
-- 2 columnas canónicas (`site_code_key`, `email_key`) con índice único propio (A-1/A-2)
-- 1 columna derivada (`incident_replaced_parts.total_cost_snapshot`, D-7)
-- 9 columnas `JSONB`: 3 en `audit_log` (D-4), 2 en `technician_shift_logs` (M22),
-- `signed_document` en `incident_service_sheets` (M19), `payload_json` en
-- `notification_outbox` (M16), `response_payload` en `offline_sync_mutations` (M24)
-- y `hygiene_checklist_json` en `machine_restock_visits` (M34, D3). La Tabla 49
-- no declara ninguna columna `JSONB`: el arqueo se expresa con columnas
-- numéricas y temporales tipadas, no con un documento opaco
--
-- La verificación de correspondencia entre motores y la convergencia del esquema
-- desplegado son T-HYBRID-23 y T-HYBRID-24; las semillas maestras, T-HYBRID-03.
