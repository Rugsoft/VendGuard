-- =============================================================================
-- VendGuard · Semillas maestras del motor nuevo · ARRANQUE EN LIMPIO
-- PostgreSQL 15+ (certificado contra PostgreSQL 16.15 en deploy/local/postgres/)
-- Fichero: database/supabase_seeds.sql
-- Módulo: 12-hybrid-supabase-migration · T-HYBRID-03
-- =============================================================================
--
-- QUÉ ES ESTE FICHERO
--   El catálogo maestro con el que arranca en limpio una base de datos vacía del
--   motor nuevo (EARS-02.1): las 10 sedes con su código postal, las 3 zonas
--   operativas del Módulo 17 con sus códigos postales y el cuadrante técnico demo,
--   la configuración de la ruta base, las 13 máquinas del parque, el personal
--   interno —coordinación, técnicos y los reponedores `REP-01`/`REP-02` del
--   Módulo 31— con su contraseña hasheada, las frecuencias normativas del preventivo,
--   el catálogo maestro de repuestos con sus compatibilidades por modelo, el
--   catálogo de taxonomía de causas raíz y soluciones estandarizadas del Módulo
--   25 (16 causas y 34 soluciones) y las cuatro órdenes de carga demo del Módulo
--   23 (una por estado del ciclo). Solo
--   datos: no crea ni modifica esquema, que es responsabilidad de
--   `database/supabase_init.sql` y de `database/supabase_migrations/`.
--
-- LO QUE ESTE FICHERO NO CONTIENE (deliberadamente)
--   · Ninguna incidencia, ni histórica ni activa, ni comentarios, ni marcas de
--     auditoría de averías. El arranque en limpio es estricto (EARS-02.1, spec
--     §7): los expedientes de la base anterior quedan archivados en el sistema
--     previo. La Sección 14 sí siembra la jornada demo del Módulo 22 —dos turnos
--     cerrados, su bitácora y su auditoría laboral—, porque el registro horario
--     necesita datos demostrables sin inventar incidencias.
--   · Ningún pedido preventivo, certificado sanitario ni checklist respondido:
--     son *fixtures* del arnés de pruebas (EARS-02.2), y viven en
--     `database/DemoMetricsSeeder.php` precisamente para que producción no los
--     herede.
--   · Ninguna clave de centro de sede (`access_code_hash`). La clave de centro es
--     un secreto operativo y se entrega por coordinación; sembrar una conocida
--     sería entregar el portal de sede a quien lea el repositorio (hallazgo S-4).
--     El arnés sí las siembra, y solo fuera de producción, desde `SeedRunner`.
--   · Ninguna imagen ni binario: el motor guarda exclusivamente datos tabulares
--     (EARS-05.1).
--   · Ninguna marca oportunista (`opportunistic_mode`, `opportunistic_origin_reason`,
--     `opportunistic_informant_name`, `chronic_predecessor_incident_id`): la avería
--     oportunista in situ (Módulo 16) nace de una visita real, nunca de una semilla,
--     de modo que el arranque en limpio deja esas cuatro columnas a NULL.
--
-- UNA SOLA REGLA DE UPSERT, DOS RENDERIZADOS
--   `ON CONFLICT ... DO UPDATE` no tiene forma común con el motor local, que
--   escribe `ON DUPLICATE KEY UPDATE ... VALUES(...)`. La regla —qué clave
--   identifica cada fila del catálogo y qué campos se refrescan al reencontrarla—
--   se declara **una vez** y tiene dos traducciones de su sintaxis: la de este
--   fichero y la que resolverá el adaptador de dialecto (T-HYBRID-25), que
--   `SeedRunner` consumirá en lugar de sostener un `ON CONFLICT` inexistente en
--   MariaDB (T-HYBRID-12). El adaptador se escribe **conforme a esta tabla**, y no
--   al revés:
--
--   | Tabla                      | Clave de conflicto                  | Campos refrescados al reencontrar la fila                                                    |
--   |----------------------------|-------------------------------------|----------------------------------------------------------------------------------------------|
--   | locations                  | `site_code_key` (canónica, A-2)     | `site_code`, `name`, `address`, `latitude`, `longitude`, `contact_name`, `contact_phone`, `deleted_at = NULL` |
--   | route_settings             | ninguna (fila singleton sin clave)  | ninguno: se inserta solo si no existe                                                        |
--   | machines                   | `code`                              | `location_id`, `model`, `machine_type`, `floor_wing`, `notes`, `sanitary_status`, `next_sanitary_inspection_due`, `deleted_at = NULL` |
--   | users                      | `email_key` (canónica, A-1)         | `email`, `name`, `password_hash`, `role`, `operator_code`, `phone`, `deleted_at = NULL`       |
--   | preventive_settings        | `machine_type`                      | `default_frequency_days`, `max_allowed_days`, `advance_warning_days`                          |
--   | spare_parts                | `part_code`                         | `name`, `category`, `manufacturer`, `reference_cost`, `is_active`                            |
--   | spare_part_compatibilities | `(spare_part_id, machine_model)`    | ninguno: el par se asegura con `DO NOTHING` (así lo declara el motor local)                   |
--   | operational_zones          | `code` (única)                      | ninguno: se inserta solo si no existe (Módulo 17)                                            |
--   | operational_zone_postal_codes | `postal_code` (clave primaria)    | ninguno: se inserta solo si no existe; el CP es único en todo el catálogo (QA 7)             |
--   | technician_zone_assignments | `(technician_id, zone_id)` vivo     | ninguno: se inserta solo si no existe (la baja es lógica, QA 10)                              |
--   | restocker_zone_assignments  | `(restocker_id, zone_id)` vivo      | ninguno: se inserta solo si no existe (Módulo 31; la baja es lógica, Art. III.1)              |
--   | technician_van_stocks      | `(technician_id, spare_part_id)`    | ninguno: se inserta solo si no existe (Módulo 18)                                            |
--   | van_restock_orders         | `(technician_id, created_at)` de la semilla | ninguno: se inserta solo si no existe (Módulo 23)                                    |
--   | van_restock_order_items    | `(order_id, spare_part_id)`         | ninguno: se inserta solo si no existe (Módulo 23; la retirada es lógica, QA 1)              |
--
--   | vending_products           | `sku`                              | `name`, `category`, `unit_type`, `requires_cold_chain`, `max_shelf_life_days`, `unit_cost_eur`, `sale_price_eur` (ni el `sku` ni `is_active`: C1) |
--   | machine_planogram_slots    | `(machine_id, slot_code)`           | ninguno: se inserta solo si no existe (Módulo 32; conserva existencias y bajas lógicas, C1)    |
--
--   Dos consecuencias buscadas de esa regla:
--     1. Reejecutarlo no duplica nada y deja el catálogo igual: el arranque del
--        contenedor puede invocarlo en cada pasada.
--     2. Reafirma la fila maestra, incluido su `deleted_at = NULL`, sin tocar
--        contadores de sesión ni credenciales de sede.
--   `route_settings` es la única excepción estructural y está declarada: en el
--   motor nuevo su identidad es una fila `GENERATED ALWAYS AS IDENTITY` sin clave
--   natural, de modo que el renderizado idempotente es «insertar si no existe»,
--   que es exactamente lo que hace el `ON DUPLICATE KEY UPDATE id = VALUES(id)`
--   del motor local (un no-op al reencontrarla).
--
-- CLAVES CANÓNICAS (EARS-08.5, A-1/A-2, D-5)
--   El motor local declara `UNIQUE` sobre `site_code` y `email` con una colación
--   insensible a mayúsculas **y acentos**. `lower()` no reproduce esa semántica,
--   así que la unicidad se resuelve en el motor nuevo con las columnas canónicas
--   `site_code_key` y `email_key`, calculadas por la aplicación. Estas semillas
--   las escriben explícitamente porque son `NOT NULL`: una fila sin clave
--   normalizada no sería un duplicado invisible, sería un alta incompleta. Todos
--   los identificadores sembrados son ASCII sin acentos, de modo que su clave
--   canónica es su forma en minúsculas, y eso es exactamente lo que se escribe
--   (verificado, no deducido).
--
-- FUENTE DEL CATÁLOGO Y DIVERGENCIA DECLARADA
--   El catálogo de este fichero reproduce el **catálogo vivo y certificado** —el
--   que produce `SeedRunner` y sobre el que corre la batería hermética—, que es lo
--   que el contrato de correspondencia toma como fuente de verdad, y no una
--   suposición leída de un fichero `.sql`.
--   Divergencia declarada y pendiente de alinear: el bloque de compatibilidades de
--   `database/cloud_init.sql` declara **52** pares frente a los **50** del catálogo
--   vivo y de este fichero; su regla es más ancha y admite que un grupo de infusión
--   de café y un cartucho de filtración de caldera sean compatibles con
--   `Azkoyen Palma+`, que es la máquina de bebidas frías `VEND-0601`/`VEND-0901`.
--   Este fichero no hereda esa anchura a propósito: el motor nuevo arranca con el
--   catálogo que las pruebas certifican. Alinear `cloud_init.sql` es una decisión
--   del catálogo, no de este módulo, y queda reportada.
--
-- CÓMO SE APLICA
--   Sobre un esquema ya creado por `database/supabase_init.sql`. El arranque del
--   contenedor lo aplica a través del ejecutor de migraciones del motor activo
--   (`bin/init_cloud_db.php` y `PostgresMigrationRunner`, T-HYBRID-12/23); este
--   fichero no lleva sentencias de control de transacción, para que decida quien
--   lo invoca.
--
-- =============================================================================


-- =============================================================================
-- SECCIÓN 1 · locations — las 10 sedes iniciales
-- =============================================================================
-- `site_code_key` es la clave canónica (minúsculas) que la aplicación calcula;
-- `latitude`/`longitude` son las coordenadas reales de cada sede, sin las cuales
-- el mapa territorial y el cálculo de rutas no tienen nada que ordenar.

-- El código postal (Resolución QA 7) es obligatorio en el alta de una sede y
-- resuelve por herencia su zona operativa: cada una de las diez sedes sembradas
-- lleva el CP real de su dirección, y la Sección 12 lo traduce a zona.
INSERT INTO locations (
    site_code, site_code_key, name, address, latitude, longitude, contact_name, contact_phone, contact_email, postal_code, sla_tier
) VALUES
    ('SEDE-BCN-01', 'sede-bcn-01', 'Hospital del Mar - Edificio Central', 'Passeig Marítim 25, Barcelona', 41.3853120, 2.1932450, 'Laura Sanitaria', '600111222', 'contacto.sede-bcn-01@sede.vendguard.es', '08003', 'CRITICAL_INFRASTRUCTURE_24_7'),
    ('SEDE-BCN-02', 'sede-bcn-02', 'Torre Glòries - Planta 4 Oficinas', 'Avinguda Diagonal 211, Barcelona', 41.4036290, 2.1895120, 'Marc Recepción', '600333444', 'contacto.sede-bcn-02@sede.vendguard.es', '08018', 'PRIORITY_CORPORATE'),
    ('SEDE-BCN-03', 'sede-bcn-03', 'Hospital Universitari de Bellvitge', 'Carrer de la Feixa Llarga s/n, L''Hospitalet de Llobregat', 41.3458200, 2.1075400, 'Carles Coordinador', '600555666', 'contacto.sede-bcn-03@sede.vendguard.es', '08907', 'CRITICAL_INFRASTRUCTURE_24_7'),
    ('SEDE-BCN-04', 'sede-bcn-04', 'World Trade Center Barcelona', 'Moll de Barcelona s/n, Barcelona', 41.3725000, 2.1819000, 'Núria Port', '600777888', 'contacto.sede-bcn-04@sede.vendguard.es', '08039', 'PRIORITY_CORPORATE'),
    ('SEDE-BCN-05', 'sede-bcn-05', 'Campus Nord UPC - Edifici Nexus', 'Carrer del Gran Capità 2, Barcelona', 41.3888000, 2.1123000, 'Albert Campus', '600999000', 'contacto.sede-bcn-05@sede.vendguard.es', '08034', 'STANDARD'),
    ('SEDE-BCN-06', 'sede-bcn-06', 'Parc Tecnològic Barcelona Activa', 'Carrer Marie Curie 8, Nou Barris, Barcelona', 41.4392000, 2.1758000, 'Clara Innovació', '611222333', 'contacto.sede-bcn-06@sede.vendguard.es', '08042', 'STANDARD'),
    ('SEDE-BCN-07', 'sede-bcn-07', 'Badalona Centre Mèdic Can Ruti', 'Carretera de Canyet s/n, Badalona', 41.4645000, 2.2421000, 'Sergi Logística', '611444555', 'contacto.sede-bcn-07@sede.vendguard.es', '08916', 'CRITICAL_INFRASTRUCTURE_24_7'),
    ('SEDE-BCN-08', 'sede-bcn-08', 'Sant Cugat Trade Center', 'Avinguda de les Corts Catalanes 5, Sant Cugat del Vallès', 41.4712000, 2.0689000, 'Gemma Gestió', '611666777', 'contacto.sede-bcn-08@sede.vendguard.es', '08195', 'PRIORITY_CORPORATE'),
    ('SEDE-BCN-09', 'sede-bcn-09', 'Fira Gran Via - Pavelló 1', 'Avinguda Joan Carles I 64, L''Hospitalet de Llobregat', 41.3547000, 2.1284000, 'Pau Esdeveniments', '611888999', 'contacto.sede-bcn-09@sede.vendguard.es', '08908', 'STANDARD'),
    ('SEDE-BCN-10', 'sede-bcn-10', 'WTC Almeda Park Cornellà', 'Plaça de la Pau s/n, Cornellà de Llobregat', 41.3533000, 2.0862000, 'Mireia Serveis', '622111222', 'contacto.sede-bcn-10@sede.vendguard.es', '08940', 'PRIORITY_CORPORATE')
ON CONFLICT (site_code_key) DO UPDATE SET
    site_code    = EXCLUDED.site_code,
    name         = EXCLUDED.name,
    address      = EXCLUDED.address,
    latitude     = EXCLUDED.latitude,
    longitude    = EXCLUDED.longitude,
    contact_name = EXCLUDED.contact_name,
    contact_phone = EXCLUDED.contact_phone,
    contact_email = EXCLUDED.contact_email,
    postal_code  = EXCLUDED.postal_code,
    sla_tier     = EXCLUDED.sla_tier,
    deleted_at   = NULL;


-- =============================================================================
-- SECCIÓN 2 · route_settings — la Base Central de rutas (fila singleton)
-- =============================================================================
-- Sin clave natural: la identidad de la fila es su propia existencia. El radio
-- operativo y los límites del parque son los valores por defecto declarados en el
-- DDL base (100 km y el rectángulo del territorio), y no se reescriben aquí.

INSERT INTO route_settings (base_name, base_address, base_latitude, base_longitude)
SELECT v.base_name, v.base_address, v.base_latitude, v.base_longitude
FROM (VALUES (
    'Base Central VendGuard Barcelona',
    'Carrer de la Marina 100, 08018 Barcelona',
    41.3935000,
    2.1890000
)) AS v(base_name, base_address, base_latitude, base_longitude)
WHERE NOT EXISTS (SELECT 1 FROM route_settings);


-- =============================================================================
-- SECCIÓN 3 · machines — las 13 máquinas maestras
-- =============================================================================
-- La sede se resuelve por su código (no por un identificador que la secuencia
-- asigna distinto en cada motor). El vencimiento de la inspección sanitaria se
-- calcula con la misma regla normativa que declara el motor local: **15 días** en
-- máquinas con producto perecedero (perecederos y combo) y **30 días** en el
-- resto. La lógica de cálculo del reloj de frío vive en el servicio canónico
-- (`SanitaryClockSweepService`), no aquí: esto solo es el catálogo del parque.

INSERT INTO machines (
    location_id, code, model, machine_type, floor_wing, notes, sanitary_status, next_sanitary_inspection_due
) VALUES
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-01'), 'VEND-0101', 'Sanden Vendo G-Drink', 'PERISHABLE_FOOD', 'Planta Baja - Urgencias', 'Máquina de sándwiches y lácteos frescos', 'OK', CURRENT_DATE + 15),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-01'), 'VEND-0102', 'Bianchi Gaia Espresso', 'HOT_DRINKS', 'Planta 1 - Sala Médica', 'Café en grano y bebidas calientes', 'OK', CURRENT_DATE + 30),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-02'), 'VEND-0201', 'Necta Samba Combo', 'COMBO', 'Planta 4 - Office Este', 'Snacks y refrescos variados', 'OK', CURRENT_DATE + 15),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-03'), 'VEND-0301', 'Sanden Vendo G-Drink', 'PERISHABLE_FOOD', 'Edificio Principal - Hall Consultas', 'Comida fresca y ensaladas preparadas', 'OK', CURRENT_DATE + 15),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-03'), 'VEND-0302', 'Bianchi Gaia Espresso', 'HOT_DRINKS', 'Planta 2 - Sala Descanso Personal', 'Café de especialidad e infusiones', 'OK', CURRENT_DATE + 30),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-04'), 'VEND-0401', 'Necta Samba Combo', 'COMBO', 'Edifici Est - Planta Baixa Lobby', 'Bebidas isotónicas y aperitivos saludables', 'OK', CURRENT_DATE + 15),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-05'), 'VEND-0501', 'Fas Fast 900', 'SNACKS', 'Edifici Nexus I - Entrada Estudiants', 'Aperitivos, frutos secos y barritas energéticas', 'OK', CURRENT_DATE + 30),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-05'), 'VEND-0502', 'Fas Perla', 'HOT_DRINKS', 'Edifici Nexus I - Sala Professorat', 'Café largo, cortado y chocolate', 'OK', CURRENT_DATE + 30),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-06'), 'VEND-0601', 'Azkoyen Palma+', 'COLD_DRINKS', 'Coworking Principal - Zona Cafeteria', 'Aguas minerales, zumos y refrescos en lata/botella', 'OK', CURRENT_DATE + 30),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-07'), 'VEND-0701', 'Sanden Vendo G-Drink', 'PERISHABLE_FOOD', 'Planta 0 - Accés Visitants', 'Sandwiches envasados y yogures refrigerados', 'OK', CURRENT_DATE + 15),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-08'), 'VEND-0801', 'Necta Samba Combo', 'COMBO', 'Atri Central - Planta Baixa', 'Bebidas frías y aperitivos mixtos', 'OK', CURRENT_DATE + 15),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-09'), 'VEND-0901', 'Azkoyen Palma+', 'COLD_DRINKS', 'Pavelló 1 - Porta Nord', 'Bebidas frías de alta rotación para ferias', 'OK', CURRENT_DATE + 30),
    ((SELECT id FROM locations WHERE site_code = 'SEDE-BCN-10'), 'VEND-1001', 'Bianchi Gaia Espresso', 'HOT_DRINKS', 'Planta 1 - Mòdul B Corporatiu', 'Servicio de café continuo para oficinas', 'OK', CURRENT_DATE + 30)
ON CONFLICT (code) DO UPDATE SET
    location_id                  = EXCLUDED.location_id,
    model                        = EXCLUDED.model,
    machine_type                 = EXCLUDED.machine_type,
    floor_wing                   = EXCLUDED.floor_wing,
    notes                        = EXCLUDED.notes,
    sanitary_status              = EXCLUDED.sanitary_status,
    next_sanitary_inspection_due = EXCLUDED.next_sanitary_inspection_due,
    deleted_at                   = NULL;


-- =============================================================================
-- SECCIÓN 4 · users — el personal interno
-- =============================================================================
-- `email_key` es la clave canónica (minúsculas) que la aplicación calcula.
--
-- Sobre la contraseña: EARS-02.3 exige que las credenciales maestras se
-- inicialicen hasheadas con un algoritmo criptográfico estándar. El hash de abajo
-- es Bcrypt de coste 10 —el mismo que usan `password_hash` en el proyecto y el
-- mismo que el motor local siembra— y **debe rotarse** desde el módulo de
-- administración antes de poner el sistema en servicio. Lo que nunca se escribe
-- aquí es la contraseña en claro ni la clave de centro de ninguna sede.

INSERT INTO users (
    name, email, email_key, password_hash, role, operator_code, phone
) VALUES
    ('Sara Coordinadora', 'coordinacion@vendguard.internal', 'coordinacion@vendguard.internal', '$2y$10$2kYc4PEIpFz0Y.BtbOT05uY2XruBBpA9VvyUMP8DCKjnvB2bHdMwm', 'COORDINATOR', NULL, '677000111'),
    ('Jordi Técnico Ruta BCN', 'jordi.ruta@vendguard.internal', 'jordi.ruta@vendguard.internal', '$2y$10$2kYc4PEIpFz0Y.BtbOT05uY2XruBBpA9VvyUMP8DCKjnvB2bHdMwm', 'TECHNICIAN', 'OP-01', '677222333'),
    ('Marta Técnica Ruta BCN', 'marta.ruta@vendguard.internal', 'marta.ruta@vendguard.internal', '$2y$10$2kYc4PEIpFz0Y.BtbOT05uY2XruBBpA9VvyUMP8DCKjnvB2bHdMwm', 'TECHNICIAN', 'OP-02', '677444555'),
    ('Carlos Técnico Ruta Sud', 'carlos.ruta@vendguard.internal', 'carlos.ruta@vendguard.internal', '$2y$10$2kYc4PEIpFz0Y.BtbOT05uY2XruBBpA9VvyUMP8DCKjnvB2bHdMwm', 'TECHNICIAN', 'OP-03', '677666777'),
    ('Elena Técnica Ruta Nord', 'elena.ruta@vendguard.internal', 'elena.ruta@vendguard.internal', '$2y$10$2kYc4PEIpFz0Y.BtbOT05uY2XruBBpA9VvyUMP8DCKjnvB2bHdMwm', 'TECHNICIAN', 'OP-04', '677888999'),
    ('Marc Técnico Express BCN', 'marc.ruta@vendguard.internal', 'marc.ruta@vendguard.internal', '$2y$10$2kYc4PEIpFz0Y.BtbOT05uY2XruBBpA9VvyUMP8DCKjnvB2bHdMwm', 'TECHNICIAN', 'OP-05', '677112233'),
    -- Módulo 31 · los dos reponedores semilla. `is_on_call` queda en su valor por
    -- defecto (FALSE): la guardia técnica 24/7 del Art. II no admite `RESTOCKER`
    -- y la restricción `chk_users_restocker_not_on_call` lo impide en la base.
    ('Lucía Reponedora BCN', 'lucia.repostaje@vendguard.internal', 'lucia.repostaje@vendguard.internal', '$2y$10$2kYc4PEIpFz0Y.BtbOT05uY2XruBBpA9VvyUMP8DCKjnvB2bHdMwm', 'RESTOCKER', 'REP-01', '677334455'),
    ('Óscar Reponedor BCN', 'oscar.repostaje@vendguard.internal', 'oscar.repostaje@vendguard.internal', '$2y$10$2kYc4PEIpFz0Y.BtbOT05uY2XruBBpA9VvyUMP8DCKjnvB2bHdMwm', 'RESTOCKER', 'REP-02', '677445566')
ON CONFLICT (email_key) DO UPDATE SET
    email         = EXCLUDED.email,
    name          = EXCLUDED.name,
    password_hash = EXCLUDED.password_hash,
    role          = EXCLUDED.role,
    operator_code = EXCLUDED.operator_code,
    phone         = EXCLUDED.phone,
    deleted_at    = NULL;


-- =============================================================================
-- SECCIÓN 5 · preventive_settings — frecuencias normativas por tipo de máquina
-- =============================================================================
-- Máximo legal y aviso previo de cada tipo. Los 15 días de los perecederos son
-- el techo sanitario que fija el Art. II: no se amplían por configuración.

INSERT INTO preventive_settings (
    machine_type, default_frequency_days, max_allowed_days, advance_warning_days
) VALUES
    ('PERISHABLE_FOOD', 15, 15, 5),
    ('HOT_DRINKS',      30, 60, 5),
    ('COLD_DRINKS',     45, 90, 5),
    ('SNACKS',          60, 90, 5),
    ('COMBO',           15, 45, 5)
ON CONFLICT (machine_type) DO UPDATE SET
    default_frequency_days = EXCLUDED.default_frequency_days,
    max_allowed_days       = EXCLUDED.max_allowed_days,
    advance_warning_days   = EXCLUDED.advance_warning_days;


-- =============================================================================
-- SECCIÓN 6 · spare_parts — el catálogo maestro de repuestos
-- =============================================================================

INSERT INTO spare_parts (
    part_code, name, category, manufacturer, reference_cost, is_active, notes
) VALUES
    ('VALV-ULKA-01',   'Electroválvula 24V 2 Vías Ulka', 'HYDRAULIC', 'Ulka', 28.50, TRUE, 'Válvula de entrada de agua para calderas espresso'),
    ('BOMB-VIB-02',    'Bomba Vibratoria 230V EX5', 'HYDRAULIC', 'Ulka / CEME', 36.00, TRUE, 'Bomba de presión estándar para café'),
    ('SOND-NTC-01',    'Sonda Térmica NTC 10K Roscada', 'THERMAL', 'Carel', 15.20, TRUE, 'Sonda de temperatura para cámaras refrigeradas'),
    ('TERM-SEG-01',    'Termostato de Seguridad 135°C', 'THERMAL', 'Campini', 12.80, TRUE, 'Rearme manual de seguridad para grupo térmico'),
    ('MOT-ESP-01',     'Motor Extractor de Espiral 24V DC', 'MECHANICAL', 'Sande / Merkle', 24.50, TRUE, 'Motor con microinterruptor de posición'),
    ('MON-CASH-01',    'Monedero Selector de Monedas NRI G13', 'PAYMENT_SYSTEM', 'Crane / CPI', 185.00, TRUE, 'Validador estándar MDB multimoneda'),
    ('DISP-LCD-01',    'Display LCD Gráfico 128x64 Azul', 'ELECTRONIC', 'Winstar', 42.00, TRUE, 'Pantalla frontal de selección de usuario'),
    ('JUNT-TOR-01',    'Kit 10 Juntas Tóricas Silicona Alimentaria', 'CONSUMABLE', 'Parker', 8.50, TRUE, 'Juntas de estanqueidad para grupo de café y pistón'),
    ('TELEC-NAYAX-01', 'Lector Contactless & Telemetría VPOS Touch', 'PAYMENT_SYSTEM', 'Nayax', 295.00, TRUE, 'Terminal de pago con tarjeta, móvil contactless y telemetría 4G MDB'),
    ('FOTO-CAID-01',   'Sensor Fotocélula Detección Caída de Producto', 'ELECTRONIC', 'Omron / Fas', 38.00, TRUE, 'Barrera óptica infrarroja de validación de entrega de producto'),
    ('VENT-EVAP-01',   'Motor Ventilador Evaporador No-Frost 230V', 'THERMAL', 'Ebm-Papst', 46.50, TRUE, 'Turbina de recirculación de aire frío en cabina refrigerada'),
    ('GRUP-ESPR-01',   'Grupo Infusor de Café Espresso Z4000', 'MECHANICAL', 'N&W / Bianchi', 145.00, TRUE, 'Módulo de erogación de café en grano con cámara de compresión variable'),
    ('FILT-AGUA-01',   'Cartucho Filtración Antical y Carbón Activo', 'CONSUMABLE', 'Brita Professional', 58.00, TRUE, 'Filtro descalcificador de agua potable para calderas vending')
ON CONFLICT (part_code) DO UPDATE SET
    name           = EXCLUDED.name,
    category       = EXCLUDED.category,
    manufacturer   = EXCLUDED.manufacturer,
    reference_cost = EXCLUDED.reference_cost,
    is_active      = EXCLUDED.is_active;


-- =============================================================================
-- SECCIÓN 7 · spare_part_compatibilities — compatibilidad repuesto ↔ modelo
-- =============================================================================
-- Los 50 pares del catálogo vivo, para que el motor nuevo no herede la regla más
-- ancha que declara `database/cloud_init.sql` (ver la divergencia declarada en la
-- cabecera). Cada par es una fila del modelo de datos; el repuesto se resuelve por
-- su código para no depender de la secuencia de identidad de otro motor.

INSERT INTO spare_part_compatibilities (spare_part_id, machine_model)
SELECT sp.id, c.machine_model
FROM (VALUES
    ('VALV-ULKA-01',   'Bianchi Gaia Espresso'),
    ('VALV-ULKA-01',   'Fas Perla'),
    ('VALV-ULKA-01',   'Azkoyen Palma+'),
    ('BOMB-VIB-02',    'Bianchi Gaia Espresso'),
    ('BOMB-VIB-02',    'Fas Perla'),
    ('BOMB-VIB-02',    'Azkoyen Palma+'),
    ('SOND-NTC-01',    'Sanden Vendo G-Drink'),
    ('SOND-NTC-01',    'Necta Samba Combo'),
    ('SOND-NTC-01',    'Azkoyen Palma+'),
    ('SOND-NTC-01',    'Fas Fast 900'),
    ('TERM-SEG-01',    'Bianchi Gaia Espresso'),
    ('TERM-SEG-01',    'Fas Perla'),
    ('TERM-SEG-01',    'Azkoyen Palma+'),
    ('MOT-ESP-01',     'Sanden Vendo G-Drink'),
    ('MOT-ESP-01',     'Necta Samba Combo'),
    ('MOT-ESP-01',     'Azkoyen Palma+'),
    ('MOT-ESP-01',     'Fas Fast 900'),
    ('MON-CASH-01',    'Sanden Vendo G-Drink'),
    ('MON-CASH-01',    'Bianchi Gaia Espresso'),
    ('MON-CASH-01',    'Necta Samba Combo'),
    ('MON-CASH-01',    'Azkoyen Palma+'),
    ('MON-CASH-01',    'Fas Fast 900'),
    ('MON-CASH-01',    'Fas Perla'),
    ('DISP-LCD-01',    'Sanden Vendo G-Drink'),
    ('DISP-LCD-01',    'Bianchi Gaia Espresso'),
    ('DISP-LCD-01',    'Necta Samba Combo'),
    ('DISP-LCD-01',    'Azkoyen Palma+'),
    ('DISP-LCD-01',    'Fas Fast 900'),
    ('DISP-LCD-01',    'Fas Perla'),
    ('JUNT-TOR-01',    'Bianchi Gaia Espresso'),
    ('JUNT-TOR-01',    'Fas Perla'),
    ('JUNT-TOR-01',    'Azkoyen Palma+'),
    ('TELEC-NAYAX-01', 'Sanden Vendo G-Drink'),
    ('TELEC-NAYAX-01', 'Bianchi Gaia Espresso'),
    ('TELEC-NAYAX-01', 'Necta Samba Combo'),
    ('TELEC-NAYAX-01', 'Azkoyen Palma+'),
    ('TELEC-NAYAX-01', 'Fas Fast 900'),
    ('TELEC-NAYAX-01', 'Fas Perla'),
    ('FOTO-CAID-01',   'Sanden Vendo G-Drink'),
    ('FOTO-CAID-01',   'Necta Samba Combo'),
    ('FOTO-CAID-01',   'Azkoyen Palma+'),
    ('FOTO-CAID-01',   'Fas Fast 900'),
    ('VENT-EVAP-01',   'Sanden Vendo G-Drink'),
    ('VENT-EVAP-01',   'Necta Samba Combo'),
    ('VENT-EVAP-01',   'Azkoyen Palma+'),
    ('VENT-EVAP-01',   'Fas Fast 900'),
    ('GRUP-ESPR-01',   'Bianchi Gaia Espresso'),
    ('GRUP-ESPR-01',   'Fas Perla'),
    ('FILT-AGUA-01',   'Bianchi Gaia Espresso'),
    ('FILT-AGUA-01',   'Fas Perla')
) AS c(part_code, machine_model)
JOIN spare_parts sp ON sp.part_code = c.part_code
ON CONFLICT (spare_part_id, machine_model) DO NOTHING;


-- =============================================================================
-- SECCIÓN 8 · notification_channel_settings — Canal Corporativo de Emergencias
-- =============================================================================
-- Configuración por defecto del canal corporativo de emergencias (desactivado hasta configuración).
INSERT INTO notification_channel_settings (webhook_name, webhook_url, is_webhook_enabled)
SELECT v.webhook_name, v.webhook_url, v.is_webhook_enabled
FROM (VALUES (
    'Canal Central de Emergencias',
    NULL::VARCHAR(500),
    FALSE
)) AS v(webhook_name, webhook_url, is_webhook_enabled)
WHERE NOT EXISTS (SELECT 1 FROM notification_channel_settings);


-- =============================================================================
-- SECCIÓN 9 · operational_zones — las tres zonas operativas de Barcelona
-- =============================================================================
-- El parque sembrado se reparte en tres demarcaciones con un color corporativo
-- distinto, que es el token con el que el mapa territorial pinta cada sede. Se
-- insertan solo si no existen (no añaden una cláusula de upsert nueva, ver la
-- cabecera): reejecutar el arranque no duplica el catálogo.

INSERT INTO operational_zones (code, name, color_hex, description)
SELECT v.code, v.name, v.color_hex, v.description
FROM (VALUES
    ('ZONA-BCN-NORTE',  'Barcelona Litoral y Norte', '#2560ff', 'Sant Martí, Poblenou, Nou Barris y Badalona'),
    ('ZONA-BCN-CENTRO', 'Barcelona Centro y Litoral', '#10b981', 'Ciutat Vella, Eixample y Campus Nord (Les Corts)'),
    ('ZONA-BCN-SUR',    'Barcelona Sur y Vallès',     '#f59e0b', 'Bellvitge, Fira Gran Via, Cornellà y Sant Cugat')
) AS v(code, name, color_hex, description)
WHERE NOT EXISTS (
    SELECT 1 FROM operational_zones z WHERE z.code = v.code
);


-- =============================================================================
-- SECCIÓN 10 · operational_zone_postal_codes — el CP como llave territorial
-- =============================================================================
-- Los diez códigos postales de las sedes sembradas, cada uno en una sola zona:
-- el índice único parcial `uq_zone_postal_codes_live` prohíbe que el mismo CP
-- viva en dos demarcaciones (RF-01.2, QA 7). El CP se resuelve por el código de
-- la zona para no depender del identificador que asigna la secuencia. Solo se
-- considera ocupado si su asignación está **viva** (QA 13).

INSERT INTO operational_zone_postal_codes (postal_code, zone_id)
SELECT v.postal_code, z.id
FROM (VALUES
    ('08018', 'ZONA-BCN-NORTE'),
    ('08042', 'ZONA-BCN-NORTE'),
    ('08916', 'ZONA-BCN-NORTE'),
    ('08003', 'ZONA-BCN-CENTRO'),
    ('08039', 'ZONA-BCN-CENTRO'),
    ('08034', 'ZONA-BCN-CENTRO'),
    ('08907', 'ZONA-BCN-SUR'),
    ('08908', 'ZONA-BCN-SUR'),
    ('08940', 'ZONA-BCN-SUR'),
    ('08195', 'ZONA-BCN-SUR')
) AS v(postal_code, zone_code)
JOIN operational_zones z ON z.code = v.zone_code
WHERE NOT EXISTS (
    SELECT 1 FROM operational_zone_postal_codes p
     WHERE p.postal_code = v.postal_code
       AND p.released_at IS NULL
);


-- =============================================================================
-- SECCIÓN 11 · technician_zone_assignments — el cuadrante demo
-- =============================================================================
-- Un titular por zona (`is_primary = TRUE`), que es el máximo que admite el
-- índice parcial `uq_technician_primary_zone`, y dos técnicos de respaldo con
-- suplencias repartidas. La vinculación se resuelve por la clave canónica del
-- usuario (`email_key`) y por el código de la zona, nunca por identificadores
-- que la secuencia asigna distinto en cada base.

INSERT INTO technician_zone_assignments (technician_id, zone_id, is_primary)
SELECT u.id, z.id, v.is_primary
FROM (VALUES
    ('elena.ruta@vendguard.internal',  'ZONA-BCN-NORTE',  TRUE),
    ('marta.ruta@vendguard.internal',  'ZONA-BCN-CENTRO', TRUE),
    ('carlos.ruta@vendguard.internal', 'ZONA-BCN-SUR',    TRUE),
    ('jordi.ruta@vendguard.internal',  'ZONA-BCN-NORTE',  FALSE),
    ('jordi.ruta@vendguard.internal',  'ZONA-BCN-CENTRO', FALSE),
    ('marc.ruta@vendguard.internal',   'ZONA-BCN-SUR',    FALSE),
    ('marc.ruta@vendguard.internal',   'ZONA-BCN-NORTE',  FALSE)
) AS v(email, zone_code, is_primary)
JOIN users u ON u.email_key = v.email
JOIN operational_zones z ON z.code = v.zone_code
WHERE NOT EXISTS (
    SELECT 1 FROM technician_zone_assignments a
     WHERE a.technician_id = u.id
       AND a.zone_id = z.id
       AND a.removed_at IS NULL
);


-- =============================================================================
-- SECCIÓN 11 ·b restocker_zone_assignments — el cuadrante de carga demo (M31)
-- =============================================================================
-- `REP-01` es Titular (`PRIMARY`) de la zona centro y `REP-02` su suplente
-- (`BACKUP`) en esa misma zona y en la sur. El índice parcial
-- `uq_restocker_primary_zone` admite exactamente una titularidad viva por
-- reponedor y cuantas suplencias haga falta, y que el titular de carga conviva
-- con el titular técnico de la misma zona es el caso `D2` del módulo.
-- La vinculación se resuelve por la clave canónica del usuario (`email_key`) y
-- por el código de la zona, nunca por identificadores que la secuencia asigna
-- distinto en cada base.

INSERT INTO restocker_zone_assignments (restocker_id, zone_id, role_in_zone, is_primary)
SELECT u.id, z.id, v.role_in_zone, v.is_primary
FROM (VALUES
    ('lucia.repostaje@vendguard.internal', 'ZONA-BCN-CENTRO', 'PRIMARY', TRUE),
    ('oscar.repostaje@vendguard.internal', 'ZONA-BCN-CENTRO', 'BACKUP',  FALSE),
    ('oscar.repostaje@vendguard.internal', 'ZONA-BCN-SUR',    'BACKUP',  FALSE)
) AS v(email, zone_code, role_in_zone, is_primary)
JOIN users u ON u.email_key = v.email
JOIN operational_zones z ON z.code = v.zone_code
WHERE NOT EXISTS (
    SELECT 1 FROM restocker_zone_assignments a
     WHERE a.restocker_id = u.id
       AND a.zone_id = z.id
       AND a.removed_at IS NULL
);


-- =============================================================================
-- SECCIÓN 12 · Herencia territorial de las sedes (RF-03.1, Resolución QA 7)
-- =============================================================================
-- La zona de una sede se deriva de su código postal salvo que el coordinador la
-- haya forzado manualmente. Estas dos sentencias reafirman la herencia y dejan
-- en «Sin Zona Asignada» (`zone_id = NULL`) la sede cuyo CP no pertenece a
-- ningún catálogo: nunca se inventa una zona.

UPDATE locations l
   SET zone_id = p.zone_id
  FROM operational_zone_postal_codes p
 WHERE p.postal_code = l.postal_code
   AND p.released_at IS NULL
   AND l.is_manual_override = FALSE
   AND l.zone_id IS DISTINCT FROM p.zone_id;

UPDATE locations l
   SET zone_id = NULL
 WHERE l.is_manual_override = FALSE
   AND l.postal_code IS NOT NULL
   AND l.zone_id IS NOT NULL
   AND NOT EXISTS (
       SELECT 1 FROM operational_zone_postal_codes p
        WHERE p.postal_code = l.postal_code
          AND p.released_at IS NULL
   );


-- =============================================================================
-- SECCIÓN 13 · technician_van_stocks — el saldo demo de las furgonetas (Módulo 18)
-- =============================================================================
-- Cinco saldos repartidos entre tres técnicos, resueltos por la clave canónica del
-- usuario (`email_key`) y por el código del repuesto. Se incluyen a propósito un
-- saldo justo en el umbral (JUNT-TOR-01: 1 ≤ 2) y un descuadre negativo
-- (TELEC-NAYAX-01: -1): la alerta y la cantidad negativa tienen que ser
-- demostrables en el entorno sembrado, no solo dentro de una prueba. Ninguna fila
-- lleva coste: el coste del repuesto se congela en la avería (RD-05).

INSERT INTO technician_van_stocks (technician_id, spare_part_id, quantity_available, min_threshold)
SELECT u.id, sp.id, v.quantity_available, v.min_threshold
FROM (VALUES
    ('jordi.ruta@vendguard.internal',  'VALV-ULKA-01',     4, 2),
    ('jordi.ruta@vendguard.internal',  'JUNT-TOR-01',      1, 2),
    ('marta.ruta@vendguard.internal',  'BOMB-VIB-02',      3, 1),
    ('marta.ruta@vendguard.internal',  'TELEC-NAYAX-01',  -1, 0),
    ('carlos.ruta@vendguard.internal', 'SOND-NTC-01',      2, 2)
) AS v(email, part_code, quantity_available, min_threshold)
JOIN users u ON u.email_key = v.email
JOIN spare_parts sp ON sp.part_code = v.part_code
WHERE NOT EXISTS (
    SELECT 1 FROM technician_van_stocks vs
     WHERE vs.technician_id = u.id
       AND vs.spare_part_id = sp.id
);


-- =============================================================================
-- SECCIÓN 14 · technician_shifts y technician_shift_logs — jornada demo (M22)
-- ============================================================================
-- Dos sesiones cerradas y realistas: una jornada normal con dos pausas de
-- comida acumuladas (Jordi) y un olvido de salida corregido por Coordinación
-- con hora efectiva retroactiva (Marta). La segunda conserva la marca original
-- de cierre del día siguiente y la deja inmutable, que es exactamente lo que
-- el Art. III.3 exige poder demostrar.
--
-- Las fechas son fijas y las filas se resuelven por técnico + instante de
-- inicio, de modo que reejecutar el catálogo no duplica la jornada ni sus
-- eventos. La bitácora se siembra después de los turnos porque necesita su
-- identidad generada.

INSERT INTO technician_shifts (
    technician_id, shift_date, status, started_at,
    meal_break_started_at, meal_break_ended_at, meal_break_seconds,
    closed_at, closed_by, close_reason,
    original_started_at, original_closed_at, original_meal_break_seconds,
    is_force_closed, is_adjusted, adjusted_at, adjusted_by, adjustment_reason
)
SELECT
    u.id,
    v.shift_date,
    'OFF_SHIFT',
    v.started_at,
    v.meal_started_at,
    v.meal_ended_at,
    v.meal_seconds,
    v.closed_at,
    closer.id,
    v.close_reason,
    v.original_started_at,
    v.original_closed_at,
    v.original_meal_seconds,
    v.is_force_closed,
    v.is_adjusted,
    v.adjusted_at,
    adjuster.id,
    v.adjustment_reason
FROM (VALUES
    (
        'jordi.ruta@vendguard.internal',
        DATE '2026-10-20',
        TIMESTAMPTZ '2026-10-20 08:00:00+02',
        TIMESTAMPTZ '2026-10-20 14:00:00+02',
        TIMESTAMPTZ '2026-10-20 14:40:00+02',
        3600,
        TIMESTAMPTZ '2026-10-20 17:00:00+02',
        'jordi.ruta@vendguard.internal',
        'Cierre de jornada al finalizar la ruta.',
        TIMESTAMPTZ '2026-10-20 08:00:00+02',
        TIMESTAMPTZ '2026-10-20 17:00:00+02',
        3600,
        FALSE,
        FALSE,
        NULL::TIMESTAMPTZ,
        NULL::TEXT,
        NULL::TEXT
    ),
    (
        'marta.ruta@vendguard.internal',
        DATE '2026-10-21',
        TIMESTAMPTZ '2026-10-21 08:00:00+02',
        TIMESTAMPTZ '2026-10-21 14:00:00+02',
        TIMESTAMPTZ '2026-10-21 14:30:00+02',
        1800,
        TIMESTAMPTZ '2026-10-21 17:00:00+02',
        'coordinacion@vendguard.internal',
        'Cierre forzado con hora real de salida tras olvido de fichaje.',
        TIMESTAMPTZ '2026-10-21 08:00:00+02',
        TIMESTAMPTZ '2026-10-22 09:00:00+02',
        1800,
        TRUE,
        TRUE,
        TIMESTAMPTZ '2026-10-22 09:05:00+02',
        'coordinacion@vendguard.internal',
        'Cierre forzado con hora real de salida tras olvido de fichaje.'
    )
) AS v(
    email, shift_date, started_at, meal_started_at, meal_ended_at, meal_seconds,
    closed_at, closer_email, close_reason, original_started_at, original_closed_at,
    original_meal_seconds, is_force_closed, is_adjusted, adjusted_at, adjuster_email,
    adjustment_reason
)
JOIN users u ON u.email_key = v.email
JOIN users closer ON closer.email_key = v.closer_email
LEFT JOIN users adjuster ON adjuster.email_key = v.adjuster_email
WHERE NOT EXISTS (
    SELECT 1
      FROM technician_shifts s
     WHERE s.technician_id = u.id
       AND s.started_at = v.started_at
);


INSERT INTO technician_shift_logs (
    shift_id, technician_id, event_type, actor_user_id,
    effective_at, previous_state, new_state, reason
)
SELECT
    s.id,
    s.technician_id,
    v.event_type,
    actor.id,
    v.effective_at,
    CASE
        WHEN v.previous_status IS NULL THEN NULL
        ELSE jsonb_build_object('status', v.previous_status)
    END,
    jsonb_build_object(
        'status', v.new_status,
        'meal_break_seconds', v.meal_seconds,
        'closed_at', CASE
            WHEN v.closed_at IS NULL THEN NULL
            ELSE to_char(v.closed_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD"T"HH24:MI:SS')
        END
    ),
    v.reason
FROM (VALUES
    ('jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-20 08:00:00+02', 'START_SHIFT', TIMESTAMPTZ '2026-10-20 08:00:00+02', 'jordi.ruta@vendguard.internal', NULL::TEXT, 'ON_SHIFT', 0, NULL::TIMESTAMPTZ, NULL::TEXT),
    ('jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-20 08:00:00+02', 'PAUSE_MEAL', TIMESTAMPTZ '2026-10-20 10:00:00+02', 'jordi.ruta@vendguard.internal', 'ON_SHIFT', 'MEAL_BREAK', 0, NULL::TIMESTAMPTZ, NULL::TEXT),
    ('jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-20 08:00:00+02', 'RESUME_SHIFT', TIMESTAMPTZ '2026-10-20 10:20:00+02', 'jordi.ruta@vendguard.internal', 'MEAL_BREAK', 'ON_SHIFT', 1200, NULL::TIMESTAMPTZ, NULL::TEXT),
    ('jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-20 08:00:00+02', 'PAUSE_MEAL', TIMESTAMPTZ '2026-10-20 14:00:00+02', 'jordi.ruta@vendguard.internal', 'ON_SHIFT', 'MEAL_BREAK', 1200, NULL::TIMESTAMPTZ, NULL::TEXT),
    ('jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-20 08:00:00+02', 'RESUME_SHIFT', TIMESTAMPTZ '2026-10-20 14:40:00+02', 'jordi.ruta@vendguard.internal', 'MEAL_BREAK', 'ON_SHIFT', 3600, NULL::TIMESTAMPTZ, NULL::TEXT),
    ('jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-20 08:00:00+02', 'CLOSE_SHIFT', TIMESTAMPTZ '2026-10-20 17:00:00+02', 'jordi.ruta@vendguard.internal', 'ON_SHIFT', 'OFF_SHIFT', 3600, TIMESTAMPTZ '2026-10-20 17:00:00+02', NULL::TEXT),
    ('marta.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-21 08:00:00+02', 'START_SHIFT', TIMESTAMPTZ '2026-10-21 08:00:00+02', 'marta.ruta@vendguard.internal', NULL::TEXT, 'ON_SHIFT', 0, NULL::TIMESTAMPTZ, NULL::TEXT),
    ('marta.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-21 08:00:00+02', 'PAUSE_MEAL', TIMESTAMPTZ '2026-10-21 14:00:00+02', 'marta.ruta@vendguard.internal', 'ON_SHIFT', 'MEAL_BREAK', 0, NULL::TIMESTAMPTZ, NULL::TEXT),
    ('marta.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-21 08:00:00+02', 'RESUME_SHIFT', TIMESTAMPTZ '2026-10-21 14:30:00+02', 'marta.ruta@vendguard.internal', 'MEAL_BREAK', 'ON_SHIFT', 1800, NULL::TIMESTAMPTZ, NULL::TEXT),
    ('marta.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-21 08:00:00+02', 'FORCE_CLOSE_SHIFT', TIMESTAMPTZ '2026-10-22 09:00:00+02', 'coordinacion@vendguard.internal', 'ON_SHIFT', 'OFF_SHIFT', 1800, TIMESTAMPTZ '2026-10-21 17:00:00+02', 'Cierre forzado con hora real de salida tras olvido de fichaje.'),
    ('marta.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-21 08:00:00+02', 'ADJUST_SHIFT', TIMESTAMPTZ '2026-10-22 09:05:00+02', 'coordinacion@vendguard.internal', 'OFF_SHIFT', 'OFF_SHIFT', 1800, TIMESTAMPTZ '2026-10-21 17:00:00+02', 'Cierre forzado con hora real de salida tras olvido de fichaje.')
) AS v(
    email, shift_started_at, event_type, effective_at, actor_email,
    previous_status, new_status, meal_seconds, closed_at, reason
)
JOIN users technician_user ON technician_user.email_key = v.email
JOIN technician_shifts s
  ON s.technician_id = technician_user.id
 AND s.started_at = v.shift_started_at
JOIN users actor ON actor.email_key = v.actor_email
WHERE NOT EXISTS (
    SELECT 1
      FROM technician_shift_logs l
     WHERE l.shift_id = s.id
       AND l.event_type = v.event_type
       AND l.effective_at = v.effective_at
);


INSERT INTO audit_log (
    entity_type, entity_id, action, user_id, user_role, user_name,
    previous_state, new_state, metadata, created_at
)
SELECT
    'USER'::audit_entity_type,
    s.technician_id,
    v.action,
    actor.id,
    'COORDINATOR',
    actor.name,
    v.previous_state,
    v.new_state,
    jsonb_build_object('shift_id', s.id, 'reason', v.reason),
    v.created_at
FROM (VALUES
    (
        TIMESTAMPTZ '2026-10-21 08:00:00+02',
        'FORCE_CLOSE_TECHNICIAN_SHIFT',
        jsonb_build_object('status', 'ON_SHIFT'),
        jsonb_build_object('status', 'OFF_SHIFT', 'closed_at', '2026-10-21T17:00:00+02:00'),
        TIMESTAMPTZ '2026-10-22 09:00:00+02',
        'Cierre forzado con hora real de salida tras olvido de fichaje.'
    ),
    (
        TIMESTAMPTZ '2026-10-21 08:00:00+02',
        'ADJUST_TECHNICIAN_SHIFT',
        jsonb_build_object('started_at', '2026-10-21T08:00:00+02:00', 'closed_at', '2026-10-22T09:00:00+02:00', 'meal_break_seconds', 1800),
        jsonb_build_object('started_at', '2026-10-21T08:00:00+02:00', 'closed_at', '2026-10-21T17:00:00+02:00', 'meal_break_seconds', 1800, 'is_adjusted', TRUE),
        TIMESTAMPTZ '2026-10-22 09:05:00+02',
        'Cierre forzado con hora real de salida tras olvido de fichaje.'
    )
) AS v(shift_started_at, action, previous_state, new_state, created_at, reason)
JOIN technician_shifts s
  ON s.started_at = v.shift_started_at
JOIN users technician_user ON technician_user.id = s.technician_id
 AND technician_user.email_key = 'marta.ruta@vendguard.internal'
JOIN users actor ON actor.email_key = 'coordinacion@vendguard.internal'
WHERE NOT EXISTS (
    SELECT 1
      FROM audit_log a
     WHERE a.entity_type = 'USER'::audit_entity_type
       AND a.entity_id = s.technician_id
       AND a.action = v.action
       AND a.created_at = v.created_at
);


-- =============================================================================
-- SECCIÓN 15 · van_restock_orders y van_restock_order_items — cargas demo (M23)
-- =============================================================================
-- Cuatro órdenes, una por estado del ciclo, para que la superficie de Coordinación
-- y el móvil del técnico tengan algo demostrable desde el primer arranque sin
-- inventar averías: la orden no nace de un expediente, nace de la demanda
-- logística. Se resuelven por la clave canónica del técnico (`email_key`), por
-- su instante de creación (identidad natural de la semilla) y por el código de
-- la pieza, nunca por identificadores que la secuencia asigna distinto en cada
-- base. Reejecutar el catálogo no duplica ninguna orden.
--
-- La orden de Jordi incluye una línea `MANUAL` dada de baja lógica: la hoja A4 y
-- el despacho la excluyen, pero la fila permanece con su actor y su instante
-- (Art. III.1 y QA 1). La de Marta se sembró con despacho parcial (`dispatched_qty`
-- menor que la cantidad solicitada) y la de Carlos ya fue confirmada por el
-- técnico, con su marca de recepción. La de Elena ejemplifica la cancelación
-- justificada (Art. V.1) sin tocar el stock del vehículo.

INSERT INTO van_restock_orders (
    technician_id, status, notes, created_by, created_at,
    dispatched_by, dispatched_at, confirmed_by, confirmed_at,
    cancelled_by, cancelled_at, cancellation_reason
)
SELECT
    technician.id,
    v.status,
    v.notes,
    creator.id,
    v.created_at,
    dispatcher.id,
    v.dispatched_at,
    confirmer.id,
    v.confirmed_at,
    canceller.id,
    v.cancelled_at,
    v.cancellation_reason
FROM (VALUES
    (
        'jordi.ruta@vendguard.internal',
        'PENDING_PICKING',
        'Reposición matinal: preparar en jaula 3 antes de las 08:30.',
        'coordinacion@vendguard.internal',
        TIMESTAMPTZ '2026-10-26 07:45:00+02',
        NULL::TEXT,
        NULL::TIMESTAMPTZ,
        NULL::TEXT,
        NULL::TIMESTAMPTZ,
        NULL::TEXT,
        NULL::TIMESTAMPTZ,
        NULL::TEXT
    ),
    (
        'marta.ruta@vendguard.internal',
        'DISPATCHED',
        'Entregado parcialmente en el mostrador de almacén.',
        'coordinacion@vendguard.internal',
        TIMESTAMPTZ '2026-10-25 07:40:00+02',
        'coordinacion@vendguard.internal',
        TIMESTAMPTZ '2026-10-25 08:05:00+02',
        NULL::TEXT,
        NULL::TIMESTAMPTZ,
        NULL::TEXT,
        NULL::TIMESTAMPTZ,
        NULL::TEXT
    ),
    (
        'carlos.ruta@vendguard.internal',
        'CONFIRMED_BY_TECH',
        'Carga recibida antes de iniciar la ruta del sud.',
        'coordinacion@vendguard.internal',
        TIMESTAMPTZ '2026-10-24 07:30:00+02',
        'coordinacion@vendguard.internal',
        TIMESTAMPTZ '2026-10-24 08:00:00+02',
        'carlos.ruta@vendguard.internal',
        TIMESTAMPTZ '2026-10-24 08:20:00+02',
        NULL::TEXT,
        NULL::TIMESTAMPTZ,
        NULL::TEXT
    ),
    (
        'elena.ruta@vendguard.internal',
        'CANCELLED',
        'Preparada la víspera de un cambio de ruta.',
        'coordinacion@vendguard.internal',
        TIMESTAMPTZ '2026-10-23 07:35:00+02',
        NULL::TEXT,
        NULL::TIMESTAMPTZ,
        NULL::TEXT,
        NULL::TIMESTAMPTZ,
        'coordinacion@vendguard.internal',
        TIMESTAMPTZ '2026-10-23 09:10:00+02',
        'Devolución física de la caja a estantería por cambio de ruta.'
    )
) AS v(
    technician_email, status, notes, creator_email, created_at,
    dispatcher_email, dispatched_at, confirmer_email, confirmed_at,
    canceller_email, cancelled_at, cancellation_reason
)
JOIN users technician ON technician.email_key = v.technician_email
JOIN users creator ON creator.email_key = v.creator_email
LEFT JOIN users dispatcher ON dispatcher.email_key = v.dispatcher_email
LEFT JOIN users confirmer ON confirmer.email_key = v.confirmer_email
LEFT JOIN users canceller ON canceller.email_key = v.canceller_email
WHERE NOT EXISTS (
    SELECT 1
      FROM van_restock_orders o
     WHERE o.technician_id = technician.id
       AND o.created_at = v.created_at
);


INSERT INTO van_restock_order_items (
    order_id, spare_part_id,
    current_quantity_snapshot, min_threshold_snapshot, pending_request_qty_snapshot,
    requested_qty, dispatched_qty, reason,
    removed_at, removed_by, created_at
)
SELECT
    o.id,
    sp.id,
    v.current_quantity,
    v.min_threshold,
    v.pending_request_qty,
    v.requested_qty,
    v.dispatched_qty,
    v.reason,
    v.removed_at,
    remover.id,
    v.created_at
FROM (VALUES
    -- Orden de Jordi (PENDING_PICKING): stock bajo, demanda combinada y una
    -- línea manual retirada antes del despacho (baja lógica, QA 1).
    ('jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-26 07:45:00+02', 'JUNT-TOR-01',   1, 2, 0, 2, NULL::INTEGER, 'LOW_STOCK',       NULL::TIMESTAMPTZ, NULL::TEXT, TIMESTAMPTZ '2026-10-26 07:45:00+02'),
    ('jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-26 07:45:00+02', 'SOND-NTC-01',   0, 1, 2, 4, NULL::INTEGER, 'BOTH',            NULL::TIMESTAMPTZ, NULL::TEXT, TIMESTAMPTZ '2026-10-26 07:45:00+02'),
    ('jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-26 07:45:00+02', 'FILT-AGUA-01',  0, 0, 0, 1, NULL::INTEGER, 'MANUAL',          TIMESTAMPTZ '2026-10-26 07:50:00+02', 'coordinacion@vendguard.internal', TIMESTAMPTZ '2026-10-26 07:45:00+02'),
    -- Orden de Marta (DISPATCHED): despacho parcial real de almacén (C3).
    ('marta.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-25 07:40:00+02', 'BOMB-VIB-02',   3, 0, 4, 1, 1,             'PENDING_REQUEST', NULL::TIMESTAMPTZ, NULL::TEXT, TIMESTAMPTZ '2026-10-25 07:40:00+02'),
    ('marta.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-25 07:40:00+02', 'TELEC-NAYAX-01', -1, 0, 1, 3, 2,            'BOTH',            NULL::TIMESTAMPTZ, NULL::TEXT, TIMESTAMPTZ '2026-10-25 07:40:00+02'),
    -- Orden de Carlos (CONFIRMED_BY_TECH): recepción móvil ya sellada.
    ('carlos.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-24 07:30:00+02', 'TERM-SEG-01',   0, 1, 1, 3, 3,             'BOTH',            NULL::TIMESTAMPTZ, NULL::TEXT, TIMESTAMPTZ '2026-10-24 07:30:00+02'),
    ('carlos.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-24 07:30:00+02', 'MOT-ESP-01',    0, 0, 1, 1, 1,             'PENDING_REQUEST', NULL::TIMESTAMPTZ, NULL::TEXT, TIMESTAMPTZ '2026-10-24 07:30:00+02'),
    -- Orden de Elena (CANCELLED): material solicitado pero nunca despachado.
    ('elena.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-23 07:35:00+02', 'VALV-ULKA-01',   0, 0, 2, 2, NULL::INTEGER, 'PENDING_REQUEST', NULL::TIMESTAMPTZ, NULL::TEXT, TIMESTAMPTZ '2026-10-23 07:35:00+02'),
    ('elena.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-23 07:35:00+02', 'DISP-LCD-01',    0, 0, 0, 1, NULL::INTEGER, 'MANUAL',          NULL::TIMESTAMPTZ, NULL::TEXT, TIMESTAMPTZ '2026-10-23 07:35:00+02')
) AS v(
    technician_email, order_created_at, part_code,
    current_quantity, min_threshold, pending_request_qty,
    requested_qty, dispatched_qty, reason,
    removed_at, remover_email, created_at
)
JOIN users technician ON technician.email_key = v.technician_email
JOIN van_restock_orders o
  ON o.technician_id = technician.id
 AND o.created_at = v.order_created_at
JOIN spare_parts sp ON sp.part_code = v.part_code
LEFT JOIN users remover ON remover.email_key = v.remover_email
WHERE NOT EXISTS (
    SELECT 1
      FROM van_restock_order_items i
     WHERE i.order_id = o.id
       AND i.spare_part_id = sp.id
);


-- Eventos de auditoría del ciclo sembrado (Art. III.3). El tipo
-- `VAN_RESTOCK_ORDER` se estrena con estas órdenes, y cada evento conserva el
-- estado previo y el resultante para que la traza sea reconstruible.
INSERT INTO audit_log (
    entity_type, entity_id, action, user_id, user_role, user_name,
    previous_state, new_state, metadata, created_at
)
SELECT
    'VAN_RESTOCK_ORDER'::audit_entity_type,
    o.id,
    v.action,
    actor.id,
    v.user_role,
    actor.name,
    v.previous_state,
    v.new_state,
    jsonb_build_object(
        'order_code', 'RO-' || lpad(o.id::text, 6, '0'),
        'source', 'SEED'
    ),
    v.created_at
FROM (VALUES
    (
        'jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-26 07:45:00+02',
        'CREATE_VAN_RESTOCK_ORDER', 'coordinacion@vendguard.internal', 'COORDINATOR',
        NULL::JSONB,
        jsonb_build_object('status', 'PENDING_PICKING', 'technician_id', 'jordi.ruta@vendguard.internal', 'source', 'SEED'),
        TIMESTAMPTZ '2026-10-26 07:45:00+02'
    ),
    (
        'jordi.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-26 07:45:00+02',
        'UPDATE_VAN_RESTOCK_ORDER', 'coordinacion@vendguard.internal', 'COORDINATOR',
        jsonb_build_object('status', 'PENDING_PICKING', 'active_items', jsonb_build_array('JUNT-TOR-01', 'SOND-NTC-01', 'FILT-AGUA-01')),
        jsonb_build_object('status', 'PENDING_PICKING', 'active_items', jsonb_build_array('JUNT-TOR-01', 'SOND-NTC-01'), 'soft_removed_part_codes', jsonb_build_array('FILT-AGUA-01')),
        TIMESTAMPTZ '2026-10-26 07:50:00+02'
    ),
    (
        'marta.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-25 07:40:00+02',
        'CREATE_VAN_RESTOCK_ORDER', 'coordinacion@vendguard.internal', 'COORDINATOR',
        NULL::JSONB,
        jsonb_build_object('status', 'PENDING_PICKING', 'source', 'SEED'),
        TIMESTAMPTZ '2026-10-25 07:40:00+02'
    ),
    (
        'marta.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-25 07:40:00+02',
        'DISPATCH_VAN_RESTOCK_ORDER', 'coordinacion@vendguard.internal', 'COORDINATOR',
        jsonb_build_object('status', 'PENDING_PICKING'),
        jsonb_build_object('status', 'DISPATCHED', 'total_dispatched_units', 3),
        TIMESTAMPTZ '2026-10-25 08:05:00+02'
    ),
    (
        'carlos.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-24 07:30:00+02',
        'CREATE_VAN_RESTOCK_ORDER', 'coordinacion@vendguard.internal', 'COORDINATOR',
        NULL::JSONB,
        jsonb_build_object('status', 'PENDING_PICKING', 'source', 'SEED'),
        TIMESTAMPTZ '2026-10-24 07:30:00+02'
    ),
    (
        'carlos.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-24 07:30:00+02',
        'DISPATCH_VAN_RESTOCK_ORDER', 'coordinacion@vendguard.internal', 'COORDINATOR',
        jsonb_build_object('status', 'PENDING_PICKING'),
        jsonb_build_object('status', 'DISPATCHED', 'total_dispatched_units', 4),
        TIMESTAMPTZ '2026-10-24 08:00:00+02'
    ),
    (
        'carlos.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-24 07:30:00+02',
        'CONFIRM_VAN_RESTOCK_ORDER', 'carlos.ruta@vendguard.internal', 'TECHNICIAN',
        jsonb_build_object('status', 'DISPATCHED'),
        jsonb_build_object('status', 'CONFIRMED_BY_TECH', 'total_received_units', 4),
        TIMESTAMPTZ '2026-10-24 08:20:00+02'
    ),
    (
        'elena.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-23 07:35:00+02',
        'CREATE_VAN_RESTOCK_ORDER', 'coordinacion@vendguard.internal', 'COORDINATOR',
        NULL::JSONB,
        jsonb_build_object('status', 'PENDING_PICKING', 'source', 'SEED'),
        TIMESTAMPTZ '2026-10-23 07:35:00+02'
    ),
    (
        'elena.ruta@vendguard.internal', TIMESTAMPTZ '2026-10-23 07:35:00+02',
        'CANCEL_VAN_RESTOCK_ORDER', 'coordinacion@vendguard.internal', 'COORDINATOR',
        jsonb_build_object('status', 'PENDING_PICKING'),
        jsonb_build_object('status', 'CANCELLED', 'cancellation_reason', 'Devolución física de la caja a estantería por cambio de ruta.'),
        TIMESTAMPTZ '2026-10-23 09:10:00+02'
    )
) AS v(
    technician_email, order_created_at, action, actor_email, user_role,
    previous_state, new_state, created_at
)
JOIN users technician ON technician.email_key = v.technician_email
JOIN van_restock_orders o
  ON o.technician_id = technician.id
 AND o.created_at = v.order_created_at
JOIN users actor ON actor.email_key = v.actor_email
WHERE NOT EXISTS (
    SELECT 1
      FROM audit_log a
     WHERE a.entity_type = 'VAN_RESTOCK_ORDER'::audit_entity_type
       AND a.entity_id = o.id
       AND a.action = v.action
       AND a.created_at = v.created_at
);


-- ============================================================================
-- SECCIÓN 16 · offline_sync_mutations — sincronizaciones demo (M24)
-- ============================================================================
-- QUÉ DEMUESTRA
--   Dos operaciones reales del libro de idempotencia: una inspección preventiva
--   completada sin cobertura y aplicada al recuperar la señal (`APPLIED`), y una
--   reinspección que llegó cuando la orden ya no admitía el cambio y se volcó
--   como conflicto (`CONFLICT_DUMPED`), conservando el desfase de reloj del
--   dispositivo en la fila. Son las dos ramas que la bandeja del técnico y el
--   expediente de coordinación necesitan para no arrancar vacíos.
--
-- POR QUÉ LA SECCIÓN PUEDE INSERTAR CERO FILAS
--   El arranque en limpio (`bin/init_cloud_db.php`) no siembra órdenes
--   preventivas: su catálogo es maestro y deja el histórico a cero. Como la
--   parada es polimórfica y apunta a una orden preventiva concreta, las filas se
--   resuelven por `order_code` y sólo entran cuando esa orden existe —el camino
--   de `SeedRunner::seedAll()`, que sí la crea—. Inventar un `stop_id` sin fila
--   detrás sería peor que no sembrar: el libro de idempotencia quedaría
--   apuntando a un expediente inexistente.
--
-- POR QUÉ EL VOLCADO NO SIEMBRA SU EVENTO DE AUDITORÍA
--   La acción `OFFLINE_CONFLICT_DUMPED` nace en el repositorio del módulo
--   (T-OFFLINE-05) y su etiqueta en el visor llega con la interfaz
--   (T-OFFLINE-11); el guardián del vocabulario rechaza cualquier acción
--   persistida que el visor todavía no sepa nombrar. Sembrarla hoy dejaría
--   `audit_log` con una acción invisible para coordinación. La mutación
--   aplicada sí deja rastro con la acción que ya está catalogada.

INSERT INTO offline_sync_mutations (
    technician_id, client_mutation_id, stop_type, stop_id, operation_type,
    outcome_status, client_occurred_at, chain_started_at, effective_occurred_at,
    synced_at, clock_skew_adjusted, sanitary_seal_confirmed,
    response_http_status, response_payload
)
SELECT
    technician.id,
    v.client_mutation_id,
    'PREVENTIVE_ORDER',
    preventive.id,
    v.operation_type,
    v.outcome_status,
    v.client_occurred_at,
    v.chain_started_at,
    v.effective_occurred_at,
    v.synced_at,
    v.clock_skew_adjusted,
    v.sanitary_seal_confirmed,
    v.response_http_status,
    v.response_payload || jsonb_build_object('preventive_order_id', preventive.id)
FROM (VALUES
    (
        'jordi.ruta@vendguard.internal',
        'ORD-PREV-2026-0001',
        'seed-offline-20261026-0001',
        'COMPLETE_PREVENTIVE',
        'APPLIED',
        CURRENT_TIMESTAMP - INTERVAL '1 day',
        CURRENT_TIMESTAMP - INTERVAL '1 day',
        CURRENT_TIMESTAMP - INTERVAL '1 day 25 minutes',
        CURRENT_TIMESTAMP - INTERVAL '1 day',
        FALSE,
        FALSE,
        200,
        jsonb_build_object(
            'status', 'COMPLETED',
            'result', 'CONFORME',
            'idempotent_replay', false,
            'source', 'SEED'
        )
    ),
    (
        'jordi.ruta@vendguard.internal',
        'ORD-PREV-2026-0002',
        'seed-offline-20261026-0002',
        'REINSPECT_PREVENTIVE',
        'CONFLICT_DUMPED',
        CURRENT_TIMESTAMP - INTERVAL '2 days',
        CURRENT_TIMESTAMP - INTERVAL '3 days',
        CURRENT_TIMESTAMP - INTERVAL '3 days 25 minutes',
        CURRENT_TIMESTAMP - INTERVAL '2 days',
        TRUE,
        FALSE,
        409,
        jsonb_build_object(
            'error', 'OFFLINE_MUTATION_CONFLICT',
            'conflict_reason', 'La orden preventiva ya constaba como completada en el servidor al recuperar la cobertura.',
            'work_summary', jsonb_build_object('checklist_completed', true, 'evidence_photos', 1),
            'source', 'SEED'
        )
    )
) AS v(
    technician_email, order_code, client_mutation_id, operation_type,
    outcome_status, synced_at, client_occurred_at, chain_started_at,
    effective_occurred_at, clock_skew_adjusted, sanitary_seal_confirmed,
    response_http_status, response_payload
)
JOIN users technician ON technician.email_key = v.technician_email
JOIN preventive_orders preventive ON preventive.order_code = v.order_code
WHERE NOT EXISTS (
    SELECT 1
      FROM offline_sync_mutations m
     WHERE m.technician_id = technician.id
       AND m.client_mutation_id = v.client_mutation_id
);


-- Rastro de auditoría de la mutación aplicada (RF-04.3, Art. III.3). El evento
-- conserva la hora declarada, la efectiva y la de sincronización para que el
-- visor pueda distinguir una intervención in situ de una llegada tardía.
INSERT INTO audit_log (
    entity_type, entity_id, action, user_id, user_role, user_name,
    previous_state, new_state, metadata, created_at
)
SELECT
    'PREVENTIVE_ORDER'::audit_entity_type,
    m.stop_id,
    'EVALUATE_PREVENTIVE_CHECKLIST',
    m.technician_id,
    'TECHNICIAN',
    technician.name,
    jsonb_build_object('status', 'IN_PROGRESS'),
    jsonb_build_object('status', 'COMPLETED', 'result', 'CONFORME'),
    jsonb_build_object(
        'source', 'SEED',
        'offline_sync', jsonb_build_object(
            'client_mutation_id', m.client_mutation_id,
            'operation_type', m.operation_type,
            'client_occurred_at', m.client_occurred_at,
            'effective_occurred_at', m.effective_occurred_at,
            'synced_at', m.synced_at,
            'clock_skew_adjusted', m.clock_skew_adjusted
        )
    ),
    m.synced_at
FROM offline_sync_mutations m
JOIN users technician ON technician.id = m.technician_id
WHERE m.stop_type = 'PREVENTIVE_ORDER'
  AND m.client_mutation_id = 'seed-offline-20261026-0001'
  AND NOT EXISTS (
      SELECT 1
        FROM audit_log a
       WHERE a.entity_type = 'PREVENTIVE_ORDER'::audit_entity_type
         AND a.entity_id = m.stop_id
         AND a.action = 'EVALUATE_PREVENTIVE_CHECKLIST'
         AND a.created_at = m.synced_at
  );

-- ============================================================================
-- SECCIÓN 17 · root_causes y standard_solutions — taxonomía inicial (Módulo 25)
-- ============================================================================
-- QUÉ SIEMBRA
--   Las 20 causas raíz del catálogo inicial, repartidas en las 5 categorías de
--   `incident_category`, y sus 38 soluciones estandarizadas. Las 16 primeras
--   causas y sus 34 soluciones son el catálogo del Módulo 25; las 4 parejas
--   `RC-L1-*` / `SS-L1-*` son la taxonomía de Nivel 1 que preselecciona el
--   reponedor en un toque (Módulo 36, `QA-AMB-01`). Cada causa nace con
--   exactamente una solución activa marcada como predeterminada (`is_default`),
--   que es la que el modal de resolución preselecciona en un toque (D1).
--
-- POR QUÉ `DO NOTHING` Y NO `DO UPDATE`
--   A diferencia del resto de maestras, este catálogo lo gobierna Coordinación
--   desde su panel: puede renombrar una causa, añadir soluciones o cambiar cuál
--   es la predeterminada. Un `DO UPDATE` en cada arranque desharía esos cambios
--   y, peor aún, podría dejar dos soluciones predeterminadas activas si el
--   coordinador ya había relevado la de la semilla. La semilla sólo asegura que
--   la fila exista; nunca reescribe una decisión posterior.
--
-- ORDEN
--   Primero las causas y después las soluciones, que resuelven su
--   `root_cause_id` por el código único de la causa. Así el fichero es
--   idempotente y no depende de los identificadores que asigne la secuencia en
--   cada base.

INSERT INTO root_causes (code, category, name, description, is_active)
VALUES
    ('RC-COLD-01', 'TEMPERATURE_COLD', 'Sonda térmica NTC descalibrada o derivada', NULL, TRUE),
    ('RC-COLD-02', 'TEMPERATURE_COLD', 'Obstrucción o suciedad en condensador / ventilador evaporador', NULL, TRUE),
    ('RC-COLD-03', 'TEMPERATURE_COLD', 'Fuga de gas refrigerante o fallo de compresor hermético', NULL, TRUE),
    ('RC-COLD-04', 'TEMPERATURE_COLD', 'Disparo de termostato de seguridad en caldera / grupo térmico', NULL, TRUE),
    ('RC-PAY-01', 'PAYMENT_SYSTEM', 'Moneda doblada o cuerpo extraño en selector multimoneda', NULL, TRUE),
    ('RC-PAY-02', 'PAYMENT_SYSTEM', 'Tubos de cambio agotados o atasco en casete de devolución', NULL, TRUE),
    ('RC-PAY-03', 'PAYMENT_SYSTEM', 'Pérdida de enlace o bloqueo en terminal Contactless / Nayax', NULL, TRUE),
    ('RC-JAM-01', 'PRODUCT_JAM', 'Atasco de producto en espiral o bandeja de extracción', NULL, TRUE),
    ('RC-JAM-02', 'PRODUCT_JAM', 'Fallo de motor extractor de espiral o microinterruptor de leva', NULL, TRUE),
    ('RC-JAM-03', 'PRODUCT_JAM', 'Suciedad o desalineación en fotocélula de detección de caída', NULL, TRUE),
    ('RC-JAM-04', 'PRODUCT_JAM', 'Bloqueo mecánico o pérdida de estanqueidad en grupo infusor de café', NULL, TRUE),
    ('RC-ELEC-01', 'ELECTRICAL_OFF', 'Disparo de protección magneto-térmica o diferencial del edificio', NULL, TRUE),
    ('RC-ELEC-02', 'ELECTRICAL_OFF', 'Fallo en fuente de alimentación conmutada o placa de potencia', NULL, TRUE),
    ('RC-ELEC-03', 'ELECTRICAL_OFF', 'Avería o apagado de pantalla Display LCD frontal', NULL, TRUE),
    ('RC-OTH-01', 'OTHER', 'Obstrucción calcárea o fallo de electroválvula / bomba hidráulica', NULL, TRUE),
    ('RC-OTH-02', 'OTHER', 'Vandalismo, golpe externo en puerta/botonera o falsa alarma sin fallo', NULL, TRUE),
    -- Módulo 36 · taxonomía de Nivel 1 (`RC-L1-*`, `QA-AMB-01`): causas que el
    -- reponedor resuelve in situ y cuyo mapeo determinista a `incident_category`
    -- fija el alta del aviso (`PRODUCT_JAM`, `PAYMENT_SYSTEM` u `OTHER`).
    ('RC-L1-STOCKOUT', 'PRODUCT_JAM', 'Agotamiento de producto en carril de selección', NULL, TRUE),
    ('RC-L1-SPIRAL-RELEASE', 'PRODUCT_JAM', 'Envase mal posicionado o trabado leve en boca de espiral', NULL, TRUE),
    ('RC-L1-EMPTY-TUBES', 'PAYMENT_SYSTEM', 'Tubos de cambio del monedero sin suficiente moneda fraccionaria', NULL, TRUE),
    ('RC-L1-CONSUMABLES', 'OTHER', 'Falta de vasos, azúcar o paletinas en dispensador', NULL, TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO standard_solutions (root_cause_id, code, name, is_default, is_active)
SELECT rc.id, seed.code, seed.name, seed.is_default, TRUE
  FROM (
      VALUES
          ('RC-COLD-01', 'SOL-COLD-01A', 'Recalibración y ajuste de sonda NTC en cámara', TRUE),
          ('RC-COLD-01', 'SOL-COLD-01B', 'Sustitución de sonda térmica NTC roscada', FALSE),
          ('RC-COLD-02', 'SOL-COLD-02A', 'Limpieza de batería condensadora y desbloqueo de turbina', TRUE),
          ('RC-COLD-02', 'SOL-COLD-02B', 'Sustitución de motor ventilador de evaporador', FALSE),
          ('RC-COLD-03', 'SOL-COLD-03A', 'Sellado de circuito y recarga de refrigerante', TRUE),
          ('RC-COLD-03', 'SOL-COLD-03B', 'Sustitución de grupo frigorífico / compresor', FALSE),
          ('RC-COLD-04', 'SOL-COLD-04A', 'Rearme manual de termostato y purga térmica', TRUE),
          ('RC-COLD-04', 'SOL-COLD-04B', 'Sustitución de termostato de seguridad 135°C', FALSE),
          ('RC-PAY-01', 'SOL-PAY-01A', 'Apertura de canal, retirada de objeto y limpieza óptica', TRUE),
          ('RC-PAY-01', 'SOL-PAY-01B', 'Sustitución de monedero selector MDB', FALSE),
          ('RC-PAY-02', 'SOL-PAY-02A', 'Desatasco de casete, nivelación y prueba de expulsión', TRUE),
          ('RC-PAY-02', 'SOL-PAY-02B', 'Sustitución de casete / módulo de cambio', FALSE),
          ('RC-PAY-03', 'SOL-PAY-03A', 'Reinicio de bus MDB y reconexión de antena 4G', TRUE),
          ('RC-PAY-03', 'SOL-PAY-03B', 'Sustitución de terminal lector Contactless MDB', FALSE),
          ('RC-JAM-01', 'SOL-JAM-01A', 'Liberación de canal, realineado de espiral y test de giro', TRUE),
          ('RC-JAM-01', 'SOL-JAM-01B', 'Reconfiguración de paso de espiral según envase', FALSE),
          ('RC-JAM-02', 'SOL-JAM-02A', 'Ajuste de leva y reconexión de terminal de motor', TRUE),
          ('RC-JAM-02', 'SOL-JAM-02B', 'Sustitución de motor extractor de espiral 24V', FALSE),
          ('RC-JAM-03', 'SOL-JAM-03A', 'Limpieza de lentes infrarrojas y calibración de barrera', TRUE),
          ('RC-JAM-03', 'SOL-JAM-03B', 'Sustitución de sensor fotocélula de caída', FALSE),
          ('RC-JAM-04', 'SOL-JAM-04A', 'Desmontaje, higienización, engrase alimentario y cambio de juntas', TRUE),
          ('RC-JAM-04', 'SOL-JAM-04B', 'Sustitución de grupo infusor de café espresso', FALSE),
          ('RC-ELEC-01', 'SOL-ELEC-01A', 'Verificación de toma de corriente, rearme y arranque supervisado', TRUE),
          ('RC-ELEC-01', 'SOL-ELEC-01B', 'Sustitución de fusible interno o filtro antiparasitario', FALSE),
          ('RC-ELEC-02', 'SOL-ELEC-02A', 'Reseteo de etapa de potencia y apriete de bornes', TRUE),
          ('RC-ELEC-02', 'SOL-ELEC-02B', 'Sustitución de fuente / placa electrónica de control', FALSE),
          ('RC-ELEC-03', 'SOL-ELEC-03A', 'Reconexión de faja plana de datos y ajuste de contraste', TRUE),
          ('RC-ELEC-03', 'SOL-ELEC-03B', 'Sustitución de módulo Display LCD gráfico', FALSE),
          ('RC-OTH-01', 'SOL-OTH-01A', 'Descalcificación de circuito y limpieza de asiento de válvula', TRUE),
          ('RC-OTH-01', 'SOL-OTH-01B', 'Sustitución de electroválvula o bomba vibratoria', FALSE),
          ('RC-OTH-01', 'SOL-OTH-01C', 'Sustitución de cartucho filtrante antical', FALSE),
          ('RC-OTH-02', 'SOL-OTH-02A', 'Ajuste mecánico de cerradura/puerta y test funcional completo', TRUE),
          ('RC-OTH-02', 'SOL-OTH-02B', 'Verificación integral sin anomalía técnica reproducible (falsa alarma)', FALSE),
          ('RC-OTH-02', 'SOL-OTH-02C', 'Reparación de botonera o cristal frontal', FALSE),
          -- Módulo 36 · soluciones predeterminadas de Nivel 1 (`SS-L1-*`, `QA-AMB-01`).
          ('RC-L1-STOCKOUT', 'SS-L1-RESTOCK-SLOT', 'Reposición de producto en carril y verificación de entrega', TRUE),
          ('RC-L1-SPIRAL-RELEASE', 'SS-L1-CLEAR-SPIRAL', 'Liberación manual de envase en espiral y reacomodo de carril', TRUE),
          ('RC-L1-EMPTY-TUBES', 'SS-L1-REFILL-TUBES', 'Recarga de tubos de cambio y comprobación de devolución', TRUE),
          ('RC-L1-CONSUMABLES', 'SS-L1-REFILL-CUPS-SUGAR', 'Reposición de consumibles (vasos/azúcar/paletinas) y limpieza de tolva', TRUE)
  ) AS seed(cause_code, code, name, is_default)
  JOIN root_causes rc ON rc.code = seed.cause_code
ON CONFLICT (code) DO NOTHING;

-- ============================================================================
-- ============================================================================
-- SECCIÓN 18 · incident_assignments — reconstrucción histórica (Módulo 26)
-- ----------------------------------------------------------------------------
-- POR QUÉ ESTA SECCIÓN NO ES UN CATÁLOGO
--   La cadena de custodia no es una maestra: es el rastro de quién tuvo cada
--   avería. El arranque en limpio no inventa incidencias (EARS-02.1), así que
--   aquí no hay tramos que sembrar por defecto y esta sección inserta **0 filas**
--   sobre una base vacía, que es exactamente lo que se busca.
--
-- QUÉ HACE ENTONCES
--   Deja la reconstrucción determinista de los expedientes que ya existan sin
--   ningún tramo: el mismo backfill de la migración 022, aquí como renderizado
--   idempotente. Es lo que permite que una base que ya tenía averías —el banco
--   del arnés o un despliegue que reejecuta el arranque tras el histórico de
--   demostración— presente su Cadena de Custodia poblada en vez de vacía
--   (EARS 05.3, D4, QA 5).
--
-- REGLAS QUE RESPETA
--   · Valores de respaldo deterministas: `SIN-CODIGO` si el técnico no tiene
--     código de operario, `Coordinación / Sistema` como autor no registrado y
--     `Registro histórico previo` cuando el expediente antiguo no dejó texto.
--   · `unassigned_at = GREATEST(assigned_at, desenlace)`: ningún tramo de un
--     expediente terminado queda abierto ni con fin anterior a su inicio (QA 4).
--   · Solo inserta donde no hay tramos: reejecutarlo no duplica ni reescribe un
--     histórico ya sellado (Art. III.3).
-- ============================================================================
-- SECCIÓN 19 · workshop_repair_items — reconstrucción del desglose unitario (Módulo 27)
-- ----------------------------------------------------------------------------
-- POR QUÉ ESTA SECCIÓN NO ES UN CATÁLOGO
--   La bandeja de taller no es una maestra: es el rastro físico de la pieza que
--   salió de una máquina con destino `TALLER`. El arranque en limpio no inventa
--   incidencias ni sustituciones (EARS-02.1), así que aquí no hay expedientes que
--   sembrar y esta sección inserta **0 filas** sobre una base vacía, que es
--   exactamente lo que se busca.
--
-- QUÉ HACE ENTONCES
--   Deja la reconstrucción determinista de las sustituciones que ya existan sin su
--   desglose unitario: el mismo backfill de la migración 023, aquí como renderizado
--   idempotente. Una línea con `quantity = 3` genera tres expedientes `PENDING_DELIVERY`,
--   uno por unidad física (D1, C4, C6, QA 4), y no una fila con la cantidad agregada.
--   Es lo que permite que una base que ya tenía averías —el banco del arnés o un
--   despliegue que reejecuta el arranque tras el histórico de demostración— presente
--   su bandeja poblada en vez de vacía.
--
-- REGLAS QUE RESPETA
--   · El técnico extractor es el custodio declarado en el expediente: el asignado a
--     la incidencia, el asignado a la orden preventiva y, en su defecto, el técnico
--     que registró la sustitución (`incident_replaced_parts.technician_id`).
--   · Snapshots congelados en el instante de la extracción: código, nombre y
--     categoría del repuesto, código y modelo de la máquina, nombre de la sede y
--     nombre del técnico (Art. III.3).
--   · `created_at = irp.created_at`: la antigüedad del recordatorio móvil cuenta
--     desde el hecho real y no desde la migración.
--   · Solo inserta las unidades que aún no existen: reejecutarlo no duplica filas
--     ni reescribe un dictamen ya sellado (Art. III.3).
--
-- LOS CINCO ESTADOS DEL CICLO NO VIVEN AQUÍ
--   El reparto demo por los cinco estados (pendiente de entrega, recepcionada, en
--   banco, reacondicionada hacia almacén central o furgoneta y baja definitiva) es
--   *fixture* de arnés y se siembra desde `SeedRunner::seedWorkshopRepairItems()`,
--   que crea sus propias líneas de sustitución sobre una orden preventiva ya
--   sembrada. Una base de producción no hereda piezas «en banco» inventadas.
-- ============================================================================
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

-- ============================================================================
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
-- SECCIÓN 20 · machine_troubleshooting_guides — las guías reales del parque (M28)
-- ============================================================================
-- QUÉ SIEMBRA
--   Ocho guías rápidas de diagnóstico, una por modelo del parque, con códigos de
--   display reales, pasos verificables de al menos 20 caracteres, los repuestos
--   del catálogo que resuelven cada avería y la causa raíz que la taxonomía del
--   Módulo 25 ya clasifica. Son las que el técnico consulta en su ruta y en el
--   detalle de la avería, con o sin cobertura (RF-05.2, D4).
--
-- POR QUÉ `DO NOTHING` Y NO `DO UPDATE`
--   El catálogo lo gobierna Coordinación desde su panel: puede reescribir un paso,
--   cambiar un repuesto recomendado o dar de baja la guía. Un `DO UPDATE` en cada
--   arranque desharía esas decisiones. La semilla solo asegura que la fila exista.
--
-- POR QUÉ LOS REPUESTOS Y LA CAUSA SE RESUELVEN POR CÓDIGO
--   Los identificadores de `spare_parts` y `root_causes` los asigna la secuencia
--   de cada base. La semilla escribe sus códigos estables (`part_code`, `code`) y
--   deja que el motor resuelva la clave foránea, de modo que reejecutarla no
--   dependa de los números que haya asignado cada base.
--
-- POR QUÉ `FAS PERLA` NO TIENE GUÍA
--   Es el único modelo activo del parque sembrado que queda deliberadamente sin
--   guía: el indicador «Modelos Activos sin Guía» de Coordinación (QA 1) necesita
--   un huérfano real que demostrar en el entorno sembrado, no una cifra inventada.
-- ============================================================================

INSERT INTO machine_troubleshooting_guides (
    machine_model, machine_model_key, breakdown_type, title,
    error_codes_json, steps_json, recommended_spare_part_ids,
    suggested_root_cause_id, is_active
)
SELECT
    v.machine_model,
    v.machine_model_key,
    v.breakdown_type::incident_category,
    v.title,
    v.error_codes_json::jsonb,
    v.steps_json::jsonb,
    COALESCE((
        SELECT jsonb_agg(sp.id ORDER BY c.ord)
          FROM unnest(v.spare_part_codes) WITH ORDINALITY AS c(part_code, ord)
          JOIN spare_parts sp ON sp.part_code = c.part_code
    ), '[]'::jsonb),
    (SELECT rc.id FROM root_causes rc WHERE rc.code = v.root_cause_code),
    TRUE
FROM (VALUES
    (
        'Sanden Vendo G-Drink',
        'sanden vendo g-drink',
        'TEMPERATURE_COLD',
        'Cadena de frío: sonda NTC, turbina de evaporador y batería condensadora',
        $json$[{"code":"E04","meaning":"Sonda térmica NTC de evaporador en circuito abierto o descalibrada"},{"code":"AL-TEMP","meaning":"Temperatura de cabina por encima del umbral sanitario de +8 °C"}]$json$,
        $json$[{"step_order":1,"title":"Comprobar cierre de puerta y turbina de evaporador","instruction":"Abrir la puerta interior y verificar que la turbina gira sin bloqueo al accionar el pulsador de puerta, y que no hay hielo acumulado en la batería."},{"step_order":2,"title":"Medir la resistencia de la sonda NTC 10K","instruction":"Desconectar el conector J4 de la placa y medir con polímetro la resistencia de la sonda entre 10 kOhm y 18 kOhm según la temperatura ambiente de la sala."},{"step_order":3,"title":"Limpiar la batería condensadora y revisar el presostato","instruction":"Soplar la batería condensadora con aire comprimido a baja presión, revisar que el ventilador exterior gire y confirmar que el presostato no esté disparado."}]$json$,
        ARRAY['SOND-NTC-01', 'VENT-EVAP-01']::VARCHAR[],
        'RC-COLD-01'
    ),
    (
        'Bianchi Gaia Espresso',
        'bianchi gaia espresso',
        'OTHER',
        'Caldera espresso: electroválvula de entrada, bomba EX5 y filtro antical',
        $json$[{"code":"ERR-H2O","meaning":"Tiempo de llenado de caldera agotado o caudal de entrada insuficiente"}]$json$,
        $json$[{"step_order":1,"title":"Verificar la llave de paso y el cartucho filtrante","instruction":"Comprobar que la toma de agua de la sede tiene presión suficiente y que el cartucho antical Brita no está saturado ni bloqueado por cal."},{"step_order":2,"title":"Activar un lavado y escuchar la bomba vibratoria","instruction":"Ejecutar un ciclo de lavado desde el menú técnico de puerta y confirmar que la bomba EX5 vibra y que la electroválvula Ulka abre el paso hacia el grupo."},{"step_order":3,"title":"Medir 24V DC en la bobina de la electroválvula","instruction":"Con el ciclo activo, medir la tensión en el conector de la bobina de la electroválvula y descartar un falso contacto en el arnés del equipo."}]$json$,
        ARRAY['VALV-ULKA-01', 'BOMB-VIB-02', 'FILT-AGUA-01']::VARCHAR[],
        'RC-OTH-01'
    ),
    (
        'Necta Samba Combo',
        'necta samba combo',
        'PRODUCT_JAM',
        'Atasco en espiral: alineación de canal y fotocélula de caída',
        $json$[{"code":"JAM-01","meaning":"Producto retenido en la espiral sin confirmación de caída"},{"code":"SEN-02","meaning":"Fotocélula de detección de caída sin señal"}]$json$,
        $json$[{"step_order":1,"title":"Liberar el canal y revisar la espiral","instruction":"Retirar el producto atascado, comprobar que la espiral gira libre y que el paso coincide con el tamaño del envase cargado en el canal."},{"step_order":2,"title":"Limpiar las lentes de la fotocélula","instruction":"Desmontar la barrera óptica, limpiar ambas lentes con un paño seco y verificar que el led de recepción conmuta al pasar la mano por delante."},{"step_order":3,"title":"Probar tres extracciones consecutivas","instruction":"Cargar tres unidades del mismo producto y ejecutar tres ventas seguidas para confirmar que la caída se detecta en todas ellas."}]$json$,
        ARRAY['MOT-ESP-01', 'FOTO-CAID-01']::VARCHAR[],
        'RC-JAM-01'
    ),
    (
        'Fas Fast 900',
        'fas fast 900',
        'PAYMENT_SYSTEM',
        'Pasarela de pago: monedero NRI G13 y terminal VPOS Touch',
        $json$[{"code":"MDB-01","meaning":"Sin respuesta del validador de monedas en el bus MDB"},{"code":"TLS-04","meaning":"Terminal contactless sin enlace de telemetría"}]$json$,
        $json$[{"step_order":1,"title":"Inspeccionar el canal de monedas y la trampilla","instruction":"Accionar la palanca de devolución del selector y revisar que no haya monedas dobladas ni objetos extraños en los sensores ópticos del monedero."},{"step_order":2,"title":"Comprobar alimentación y conector MDB","instruction":"Verificar el conector Molex de seis pines del bus MDB, su tensión de 24V y que el terminal Nayax muestre estado en línea con la antena conectada."},{"step_order":3,"title":"Ejecutar una venta de prueba con tarjeta","instruction":"Realizar una compra con tarjeta contactless y confirmar el cargo, la devolución del cambio y el registro de la venta en la telemetría."}]$json$,
        ARRAY['MON-CASH-01', 'TELEC-NAYAX-01']::VARCHAR[],
        'RC-PAY-01'
    ),
    (
        'Azkoyen Palma+',
        'azkoyen palma+',
        'TEMPERATURE_COLD',
        'Bebidas frías: control de temperatura, ventilador y sonda de cabina',
        $json$[{"code":"E05","meaning":"Sensor de temperatura de cabina fuera de rango"},{"code":"FAN-01","meaning":"Ventilador de evaporador bloqueado o sin alimentación"}]$json$,
        $json$[{"step_order":1,"title":"Leer la temperatura real de la cabina","instruction":"Colocar un termómetro de referencia en el centro de la cabina y comparar la lectura con la que muestra el display del equipo."},{"step_order":2,"title":"Revisar el ventilador de evaporador","instruction":"Con la puerta cerrada, confirmar que el aire sale por las rejillas y que la turbina no roza con acumulación de hielo en el evaporador."},{"step_order":3,"title":"Comprobar la sonda y el contacto del termostato","instruction":"Medir la sonda NTC en el conector de la placa y verificar que el termostato de seguridad no ha disparado por sobretemperatura."}]$json$,
        ARRAY['SOND-NTC-01', 'VENT-EVAP-01']::VARCHAR[],
        'RC-COLD-02'
    ),
    (
        'Necta Korinto',
        'necta korinto',
        'PRODUCT_JAM',
        'Grupo infusor de café: juntas, cámara de compresión y bloqueo',
        $json$[{"code":"GRP-03","meaning":"Grupo infusor bloqueado en posición de compresión"}]$json$,
        $json$[{"step_order":1,"title":"Desmontar y revisar el grupo infusor","instruction":"Extraer el grupo, comprobar que la cámara sube y baja sin resistencia y que no hay restos de café endurecido en las guías."},{"step_order":2,"title":"Sustituir juntas tóricas y engrasar con grasa alimentaria","instruction":"Cambiar las juntas del pistón, aplicar grasa alimentaria en las guías y volver a montar el grupo con el trinquete en posición inicial."},{"step_order":3,"title":"Ejecutar un ciclo de café y comprobar la extracción","instruction":"Realizar dos cafés seguidos, verificar que el grupo no se bloquea y que el líquido sale con caudal y temperatura correctos."}]$json$,
        ARRAY['GRUP-ESPR-01', 'JUNT-TOR-01']::VARCHAR[],
        'RC-JAM-04'
    ),
    (
        'Jofemar Vision',
        'jofemar vision',
        'ELECTRICAL_OFF',
        'Pantalla y placa: display LCD sin imagen y etapa de potencia',
        $json$[{"code":"DSP-00","meaning":"Display frontal sin comunicación con la placa de control"},{"code":"PWR-11","meaning":"Fallo de alimentación en la etapa de potencia"}]$json$,
        $json$[{"step_order":1,"title":"Comprobar la alimentación general del equipo","instruction":"Verificar la toma de corriente, el fusible interno y que el piloto de la fuente conmutada permanezca encendido tras el arranque."},{"step_order":2,"title":"Revisar la faja plana del display","instruction":"Desconectar y volver a conectar la faja de datos del display, comprobando que no tenga pistas dobladas ni suciedad en el conector."},{"step_order":3,"title":"Medir las tensiones de la fuente conmutada","instruction":"Medir 5V y 12V en los bornes de salida de la fuente y confirmar que no hay caída de tensión al conectar la pantalla."}]$json$,
        ARRAY['DISP-LCD-01']::VARCHAR[],
        'RC-ELEC-03'
    ),
    (
        'Saeco Cristallo',
        'saeco cristallo',
        'OTHER',
        'Circuito hidráulico: descalcificación, electroválvula y bomba',
        $json$[{"code":"DESC-02","meaning":"Bloqueo por incrustación calcárea en el circuito de agua"}]$json$,
        $json$[{"step_order":1,"title":"Comprobar el filtro y la dureza del agua","instruction":"Revisar la fecha del cartucho antical, medir la dureza del agua de entrada y sustituir el filtro si ya está agotado."},{"step_order":2,"title":"Ejecutar el programa de descalcificación","instruction":"Lanzar el ciclo de descalcificación desde el menú de servicio, dejar actuar el producto y enjuagar con dos depósitos de agua limpia."},{"step_order":3,"title":"Verificar el caudal y la electroválvula","instruction":"Comprobar que la bomba entrega caudal constante y que la electroválvula abre sin ruido anómalo al pedir agua caliente."}]$json$,
        ARRAY['VALV-ULKA-01', 'FILT-AGUA-01', 'BOMB-VIB-02']::VARCHAR[],
        'RC-OTH-01'
    )
) AS v(machine_model, machine_model_key, breakdown_type, title, error_codes_json, steps_json, spare_part_codes, root_cause_code)
ON CONFLICT (machine_model_key, breakdown_type) DO NOTHING;

-- ============================================================================
-- SECCIÓN 21 · sanitary_spoilage_records — las actas de merma del parque (M29)
-- ============================================================================
-- QUÉ SIEMBRA
--   Tres actas APPCC históricas que cubren los tres desenlaces reales de una
--   cuarentena sanitaria: la rotura de cadena de frío con producto destruido, la
--   inspección preventiva no conforme con ajuste económico auditado por
--   Coordinación y la reapertura de una cabina verificada vacía. Son las que el
--   técnico imprime en formato A4 y las que Coordinación suma en su libro de
--   mermas.
--
-- POR QUÉ `DO NOTHING` Y NO `DO UPDATE`
--   El acta es un hecho sanitario inmutable (Art. III.3): una resemilla no puede
--   reescribir unidades, lotes, temperaturas ni coste. La semilla solo asegura
--   que el expediente exista; cualquier corrección posterior es un ajuste
--   financiero auditado por Coordinación, no una edición de la fila.
--
-- POR QUÉ LA MÁQUINA Y LOS USUARIOS SE RESUELVEN POR CÓDIGO
--   Los identificadores los asigna la secuencia de cada base. La semilla escribe
--   el código de máquina y el correo del usuario, y deja que el motor resuelva
--   la clave foránea: reejecutarla no depende de los números de cada base.
--
-- POR QUÉ EL CERTIFICADO ES UN CÓDIGO Y NO UNA CLAVE FORÁNEA
--   `certificate_code` es el código oficial que el acta imprime y que el propio
--   levantamiento emite en el mismo acto indivisible (RF-03.1); el contrato no lo
--   declara como clave foránea para que el histórico siga siendo legible aunque
--   el certificado se consulte desde otro expediente.
-- ============================================================================

INSERT INTO sanitary_spoilage_records (
    record_code, machine_id, incident_id, maintenance_order_id,
    technician_id, registered_by, quarantine_origin,
    discarded_units_count, empty_machine_confirmed, affected_batch_codes,
    cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
    evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur,
    loss_adjusted_by, loss_adjustment_reason, certificate_code, created_at
)
SELECT
    v.record_code,
    (SELECT id FROM machines WHERE code = v.machine_code),
    NULL,
    NULL,
    (SELECT id FROM users WHERE email = v.technician_email),
    (SELECT id FROM users WHERE email = v.registered_by_email),
    v.quarantine_origin,
    v.discarded_units_count,
    v.empty_machine_confirmed,
    v.affected_batch_codes,
    v.cabin_temp_at_removal,
    v.restored_stabilized_temp_c,
    v.disposal_method,
    v.evidence_photo_url,
    v.sanitary_notes,
    v.estimated_merchandise_loss_eur,
    (SELECT id FROM users WHERE email = v.loss_adjusted_by_email),
    v.loss_adjustment_reason,
    v.certificate_code,
    CAST(v.created_at AS TIMESTAMPTZ)
FROM (VALUES
    (
        'ACTA-MERMA-2026-0001',
        'VEND-0101',
        'jordi.ruta@vendguard.internal',
        'jordi.ruta@vendguard.internal',
        'BIOLOGICAL_CLOCK_4H',
        14,
        FALSE,
        'LOTE-2026-0412 · yogures naturales; LOTE-2026-0415 · sándwiches de pavo',
        9.4,
        3.2,
        'ON_SITE_ORGANIC_SEALED',
        '/assets/seed/spoilage/ACTA-MERMA-2026-0001.jpg',
        'Retirada de 14 unidades expuestas por rotura de la cadena de frío; cabina higienizada con solución alimentaria y secada antes de reponer.',
        35.00,
        NULL,
        NULL,
        'CERT-2026-0101',
        '2026-09-14 08:40:00+00'
    ),
    (
        'ACTA-MERMA-2026-0002',
        'VEND-0201',
        'marta.ruta@vendguard.internal',
        'coordinacion@vendguard.internal',
        'PREVENTIVE_NON_CONFORMITY',
        8,
        FALSE,
        'LOTE-2026-0931 · sándwiches mixtos; LOTE-2026-0936 · ensaladas de pasta',
        10.2,
        3.8,
        'RETURN_TO_CENTRAL_BIOHAZARD',
        '/assets/seed/spoilage/ACTA-MERMA-2026-0002.jpg',
        'Inspección preventiva no conforme por exceso térmico: retirada precintada de 8 unidades y desinfección completa de la cabina.',
        29.60,
        'coordinacion@vendguard.internal',
        'Ajuste contable al precio de reposición real de los dos lotes retirados.',
        'CERT-2026-0102',
        '2026-09-28 17:05:00+00'
    ),
    (
        'ACTA-MERMA-2026-0003',
        'VEND-0301',
        'carlos.ruta@vendguard.internal',
        'carlos.ruta@vendguard.internal',
        'BIOLOGICAL_CLOCK_4H',
        0,
        TRUE,
        'SIN_STOCK_AFECTADO',
        18.6,
        3.0,
        'NOT_APPLICABLE_EMPTY',
        '/assets/seed/spoilage/ACTA-MERMA-2026-0003-empty.jpg',
        'Cabina verificada vacía: sin producto perecedero expuesto; se higienizó y se fotografió el interior antes de reabrir.',
        0.00,
        NULL,
        NULL,
        'CERT-2026-0103',
        '2026-10-19 11:25:00+00'
    )
) AS v(
    record_code, machine_code, technician_email, registered_by_email,
    quarantine_origin, discarded_units_count, empty_machine_confirmed,
    affected_batch_codes, cabin_temp_at_removal, restored_stabilized_temp_c,
    disposal_method, evidence_photo_url, sanitary_notes,
    estimated_merchandise_loss_eur, loss_adjusted_by_email,
    loss_adjustment_reason, certificate_code, created_at
)
ON CONFLICT (record_code) DO NOTHING;

-- ============================================================================
-- SECCIÓN 22 · vending_products — el catálogo maestro comercial y de consumibles
-- ============================================================================
-- QUÉ SIEMBRA
--   Quince referencias que cubren las cinco categorías del Módulo 32: refrescos
--   y zumos refrigerados de venta directa (`COLD_DRINK`), snacks (`SNACK`),
--   perecederos con cadena de frío obligatoria (`PERISHABLE_FOOD`), ingredientes
--   de tolva medidos en gramos (`HOT_BEVERAGE_INGREDIENT`) y consumibles de
--   tira (`CUP_STIRRER_CONSUMABLE`).
--
-- POR QUÉ EL CATÁLOGO ES PEQUEÑO Y REAL
--   No es un catálogo de demostración exhaustivo: es el surtido mínimo que hace
--   operativo el planograma de las trece máquinas sembradas y que permite ver
--   las tres reglas duras del módulo en datos reales. Cada referencia tiene su
--   coste de compra (`unit_cost_eur`, confidencial, Art. V.4), su PVP y, cuando
--   exige frío, su vida útil máxima en días (QA 1). Los consumibles sin PVP
--   llevan `sale_price_eur = 0.00` porque no se venden por selección (C2).
--
-- POR QUÉ NO SE REESCRIBE `is_active` AL REENCONTRAR LA FILA
--   El `sku` es inmutable (C1) y la baja es lógica: si Coordinación dio de baja
--   una referencia, una resemilla no debe resucitarla. El resto de la ficha sí
--   se reafirma, para que el catálogo del repositorio sea el que arranque.
--
-- POR QUÉ NO SE ESCRIBE EL ID
--   La secuencia de identidad es de cada base; las referencias se resuelven por
--   `sku` y las máquinas por `code` en la sección siguiente.

INSERT INTO vending_products (
    sku, name, category, unit_type, requires_cold_chain, max_shelf_life_days, unit_cost_eur, sale_price_eur
) VALUES
    ('COLA-LATA-33',      'Lata de Cola 33cl',                        'COLD_DRINK',               'UNIT',   FALSE, NULL, 0.35, 1.20),
    ('AGUA-MIN-50',       'Agua Mineral Natural 50cl',                'COLD_DRINK',               'UNIT',   FALSE, NULL, 0.18, 0.90),
    ('ZUMO-NAR-33',       'Zumo de Naranja 33cl',                     'COLD_DRINK',               'UNIT',   FALSE, NULL, 0.32, 1.30),
    ('SNACK-PATAT-40',    'Patatas Fritas Clásicas 40g',              'SNACK',                    'UNIT',   FALSE, NULL, 0.42, 1.10),
    ('SNACK-FRUTSEC-50',  'Frutos Secos Tostados 50g',               'SNACK',                    'UNIT',   FALSE, NULL, 0.55, 1.40),
    ('BARRA-ENERG-45',    'Barrita Energética de Cereales 45g',       'SNACK',                    'UNIT',   FALSE, NULL, 0.48, 1.30),
    ('SAND-MIXTO-01',     'Sándwich Mixto Jamón y Queso Fresco',      'PERISHABLE_FOOD',          'UNIT',   TRUE,     5, 1.15, 2.40),
    ('ENSALADA-CESAR',    'Ensalada César Preparada 220g',            'PERISHABLE_FOOD',          'UNIT',   TRUE,     4, 1.95, 3.60),
    ('YOGUR-NAT-125',     'Yogur Natural Azucarado 125g',             'PERISHABLE_FOOD',          'UNIT',   TRUE,    20, 0.38, 1.10),
    ('CAFE-GRANO-1K',     'Café en Grano Natural 1kg',                'HOT_BEVERAGE_INGREDIENT',  'GRAMS',  FALSE, NULL, 9.80, 0.00),
    ('LECHE-POLVO-1K',    'Leche en Polvo Espumante 1kg',             'HOT_BEVERAGE_INGREDIENT',  'GRAMS',  FALSE, NULL, 6.40, 0.00),
    ('CHOCO-SOLUBLE-1K',  'Chocolate en Polvo Soluble 1kg',           'HOT_BEVERAGE_INGREDIENT',  'GRAMS',  FALSE, NULL, 5.10, 0.00),
    ('AZUCAR-BLANCO-1K',  'Azúcar Blanco 1kg',                        'HOT_BEVERAGE_INGREDIENT',  'GRAMS',  FALSE, NULL, 1.20, 0.00),
    ('VASOS-7OZ-TIRA',    'Tira de Vasos de Cartón 7oz',              'CUP_STIRRER_CONSUMABLE',   'SLEEVE', FALSE, NULL, 1.80, 0.00),
    ('PALETINAS-MAD',     'Paletinas Removedoras de Madera',           'CUP_STIRRER_CONSUMABLE',   'SLEEVE', FALSE, NULL, 0.75, 0.00)
ON CONFLICT (sku) DO UPDATE SET
    name                 = EXCLUDED.name,
    category             = EXCLUDED.category,
    unit_type            = EXCLUDED.unit_type,
    requires_cold_chain  = EXCLUDED.requires_cold_chain,
    max_shelf_life_days  = EXCLUDED.max_shelf_life_days,
    unit_cost_eur        = EXCLUDED.unit_cost_eur,
    sale_price_eur       = EXCLUDED.sale_price_eur;


-- ============================================================================
-- SECCIÓN 23 · machine_planogram_slots — el planograma de las 13 máquinas
-- ============================================================================
-- QUÉ SIEMBRA
--   55 carriles activos repartidos por las trece máquinas del parque: carriles
--   numerados en las expendedoras de producto envasado y tolvas/tubos en las de
--   bebida caliente. Cada fila respeta la matriz `MachineType × ProductCategory`
--   (D3): ningún producto de frío cae en una máquina que no sea `PERISHABLE_FOOD`
--   o `COMBO`, y un `SNACKS` no carga ingredientes de tolva.
--
-- POR QUÉ SE INSERTA SOLO SI NO EXISTE
--   `current_estimated_qty` es existencia operativa, no catálogo: reponerla a un
--   valor semilla en cada arranque borraría el trabajo del reponedor y falsearía
--   el semáforo `STOCKOUT` / `LOW_STOCK` / `OK`. Por la misma razón tampoco se
--   reactiva un carril que Coordinación retiró con `is_active = FALSE` (C1):
--   reejecutar las semillas deja el planograma vivo intacto.
--
-- POR QUÉ HAY CARRILES AGOTADOS Y BAJO UMBRAL
--   Los tres estados del semáforo tienen que ser demostrables sin sembrar una
--   avería: `VEND-0401.11` nace en `STOCKOUT`, `VEND-0501.13` en `LOW_STOCK` y
--   el resto reparte `OK`. Es el mismo criterio con el que el arnés comprueba
--   luego el cálculo determinista (RF-02.3).

INSERT INTO machine_planogram_slots (
    machine_id, slot_code, product_id, max_capacity, current_estimated_qty, min_threshold
)
SELECT
    m.id,
    v.slot_code,
    p.id,
    v.max_capacity,
    v.current_estimated_qty,
    v.min_threshold
FROM (VALUES
    -- Perecederos (PERISHABLE_FOOD): carriles numerados con producto refrigerado
    ('VEND-0101', '11',              'SAND-MIXTO-01',     10,   4,  3),
    ('VEND-0101', '12',              'ENSALADA-CESAR',     8,   0,  2),
    ('VEND-0101', '13',              'YOGUR-NAT-125',     12,   5,  4),
    ('VEND-0101', '21',              'AGUA-MIN-50',       12,   8,  3),
    ('VEND-0301', '11',              'SAND-MIXTO-01',     10,   3,  3),
    ('VEND-0301', '12',              'ENSALADA-CESAR',     8,   2,  2),
    ('VEND-0301', '13',              'YOGUR-NAT-125',     12,   9,  4),
    ('VEND-0301', '21',              'AGUA-MIN-50',       12,   6,  3),
    ('VEND-0701', '11',              'SAND-MIXTO-01',     10,   7,  3),
    ('VEND-0701', '12',              'ENSALADA-CESAR',     8,   0,  2),
    ('VEND-0701', '13',              'YOGUR-NAT-125',     12,   4,  4),
    ('VEND-0701', '21',              'AGUA-MIN-50',       12,  10,  3),
    -- Bebida caliente (HOT_DRINKS): tolvas en gramos y tubos de consumible
    ('VEND-0102', 'HOPPER_COFFEE',   'CAFE-GRANO-1K',   2000, 1400, 400),
    ('VEND-0102', 'HOPPER_MILK',     'LECHE-POLVO-1K',  1500,  900, 300),
    ('VEND-0102', 'HOPPER_SUGAR',    'AZUCAR-BLANCO-1K', 1000,  700, 200),
    ('VEND-0102', 'TUBE_CUPS',       'VASOS-7OZ-TIRA',    600,  420, 150),
    ('VEND-0302', 'HOPPER_COFFEE',   'CAFE-GRANO-1K',   2000, 1800, 400),
    ('VEND-0302', 'HOPPER_MILK',     'LECHE-POLVO-1K',  1500,  200, 300),
    ('VEND-0302', 'HOPPER_SUGAR',    'AZUCAR-BLANCO-1K', 1000,  500, 200),
    ('VEND-0302', 'TUBE_CUPS',       'VASOS-7OZ-TIRA',    600,    0, 150),
    ('VEND-0302', 'TUBE_STIRRERS',   'PALETINAS-MAD',     400,  260, 100),
    ('VEND-0502', 'HOPPER_COFFEE',   'CAFE-GRANO-1K',   2000, 1500, 400),
    ('VEND-0502', 'HOPPER_CHOCOLATE','CHOCO-SOLUBLE-1K', 1200,  800, 250),
    ('VEND-0502', 'HOPPER_SUGAR',    'AZUCAR-BLANCO-1K', 1000,  600, 200),
    ('VEND-0502', 'TUBE_CUPS',       'VASOS-7OZ-TIRA',    600,  380, 150),
    ('VEND-0502', 'TUBE_STIRRERS',   'PALETINAS-MAD',     400,  300, 100),
    ('VEND-1001', 'HOPPER_COFFEE',   'CAFE-GRANO-1K',   2500, 2100, 500),
    ('VEND-1001', 'HOPPER_MILK',     'LECHE-POLVO-1K',  1800, 1200, 400),
    ('VEND-1001', 'HOPPER_SUGAR',    'AZUCAR-BLANCO-1K', 1200,  850, 250),
    ('VEND-1001', 'TUBE_CUPS',       'VASOS-7OZ-TIRA',    800,  640, 200),
    -- Combo (COMBO): admite las cinco categorías
    ('VEND-0201', '11',              'SAND-MIXTO-01',     10,   5,  3),
    ('VEND-0201', '21',              'SNACK-PATAT-40',    14,   9,  4),
    ('VEND-0201', '31',              'COLA-LATA-33',      14,  11,  4),
    ('VEND-0201', 'HOPPER_COFFEE',   'CAFE-GRANO-1K',   2000, 1600, 400),
    ('VEND-0201', 'TUBE_CUPS',       'VASOS-7OZ-TIRA',    600,  450, 150),
    ('VEND-0401', '11',              'SAND-MIXTO-01',     10,   0,  3),
    ('VEND-0401', '21',              'SNACK-PATAT-40',    14,   6,  4),
    ('VEND-0401', '31',              'COLA-LATA-33',      14,  12,  4),
    ('VEND-0401', 'HOPPER_COFFEE',   'CAFE-GRANO-1K',   2000, 1300, 400),
    ('VEND-0401', 'TUBE_CUPS',       'VASOS-7OZ-TIRA',    600,  300, 150),
    ('VEND-0801', '11',              'SAND-MIXTO-01',     10,   4,  3),
    ('VEND-0801', '21',              'SNACK-PATAT-40',    14,  10,  4),
    ('VEND-0801', '31',              'COLA-LATA-33',      14,   8,  4),
    ('VEND-0801', 'HOPPER_COFFEE',   'CAFE-GRANO-1K',   2000, 1750, 400),
    ('VEND-0801', 'TUBE_CUPS',       'VASOS-7OZ-TIRA',    600,  520, 150),
    -- Snacks (SNACKS): aperitivos y bebidas frías, sin producto perecedero
    ('VEND-0501', '11',              'SNACK-PATAT-40',    16,  12,  5),
    ('VEND-0501', '12',              'BARRA-ENERG-45',    16,   7,  5),
    ('VEND-0501', '13',              'SNACK-FRUTSEC-50',  14,   4,  5),
    ('VEND-0501', '21',              'COLA-LATA-33',      14,   9,  4),
    -- Bebidas frías (COLD_DRINKS): solo COLD_DRINK
    ('VEND-0601', '11',              'AGUA-MIN-50',       18,  14,  5),
    ('VEND-0601', '12',              'COLA-LATA-33',      18,  10,  5),
    ('VEND-0601', '13',              'ZUMO-NAR-33',       16,   3,  5),
    ('VEND-0901', '11',              'AGUA-MIN-50',       18,  16,  5),
    ('VEND-0901', '12',              'COLA-LATA-33',      18,  12,  5),
    ('VEND-0901', '13',              'ZUMO-NAR-33',       16,   8,  5)
) AS v(machine_code, slot_code, sku, max_capacity, current_estimated_qty, min_threshold)
INNER JOIN machines m ON m.code = v.machine_code
INNER JOIN vending_products p ON p.sku = v.sku
ON CONFLICT (machine_id, slot_code) DO NOTHING;


-- Lote y caducidad vigentes en los carriles refrigerados (Módulo 34 · D1, QA 1).
-- Sin este par el semáforo FEFO del móvil no tiene nada que medir: aquí se siembra
-- para que el reponedor vea un carril `EXPIRING_SOON` real (`VEND-0101.11` y
-- `VEND-0801.11`, con el lote que caduca pasados mañana) y otro `OK`. Solo se
-- escribe donde el carril nace sin lote (`current_batch_code IS NULL`): la
-- existencia y el lote de un carril son estado operativo, y una resemilla no
-- puede reescribir lo que el reponedor dejó en su última visita.
UPDATE machine_planogram_slots s
   SET current_batch_code = v.batch_code,
       current_expiration_date = v.expiration_date
  FROM (VALUES
      ('VEND-0101', '11', 'L-SAND-2602',  (CURRENT_DATE + 2)),
      ('VEND-0101', '13', 'L-YOG-2611',   (CURRENT_DATE + 12)),
      ('VEND-0301', '11', 'L-SAND-2606',  (CURRENT_DATE + 4)),
      ('VEND-0301', '12', 'L-ENS-2610',   (CURRENT_DATE + 10)),
      ('VEND-0301', '13', 'L-YOG-2612',   (CURRENT_DATE + 13)),
      ('VEND-0701', '11', 'L-SAND-2606',  (CURRENT_DATE + 4)),
      ('VEND-0701', '13', 'L-YOG-2611',   (CURRENT_DATE + 12)),
      ('VEND-0201', '11', 'L-SAND-2606',  (CURRENT_DATE + 4)),
      ('VEND-0801', '11', 'L-SAND-2602',  (CURRENT_DATE + 2))
  ) AS v(machine_code, slot_code, batch_code, expiration_date)
 WHERE s.slot_code = v.slot_code
   AND s.current_batch_code IS NULL
   AND s.current_expiration_date IS NULL
   AND s.machine_id = (SELECT id FROM machines WHERE code = v.machine_code);


-- ============================================================================
-- SECCIÓN 24 · restocker_van_product_stocks y product_loading_orders — lotes en
--              furgoneta y órdenes de carga demo (Módulo 33)
-- ============================================================================
-- QUÉ SIEMBRA
--   Seis saldos de producto por lote repartidos entre las furgonetas de los dos
--   reponedores semilla (`REP-01` y `REP-02`) y dos órdenes de carga: una
--   histórica liquidada al cierre y otra despachada con control de cámara
--   frigorífica (3,5 °C ≤ 4,0 °C, Art. II).
--
-- POR QUÉ DOS LOTES DEL MISMO PRODUCTO EN LA MISMA FURGONETA
--   El sándwich viaja en dos lotes con caducidad distinta: `L-SAND-2602` vence
--   en dos días —`EXPIRING_SOON` en el semáforo FEFO— y `L-SAND-2606` en cuatro.
--   Es exactamente el caso que el picking con trazabilidad de frío existe para
--   resolver: mismo producto, dos fechas, y la hoja ordena por la más próxima.
--   Los no perecederos usan el lote normalizado `'SIN-LOTE'`, que el cerrojo del
--   motor prohíbe para cualquier referencia con `requires_cold_chain = TRUE`.
--
-- POR QUÉ LA ORDEN LIQUIDADA TIENE UNA LÍNEA SELLADA EN CERO
--   La tercera línea de `PLO-2026-0001` (`AGUA-MIN-50`) se planificó y no se
--   despachó: al liquidar, sus seis campos de cuadre quedan en 0 (QA 4). La
--   semilla demuestra así la regla sin inventar un descuadre.
--
-- POR QUÉ SE INSERTA SOLO SI NO EXISTE
--   `quantity_available` es existencia operativa y no catálogo: reafirmarla en
--   cada arranque borraría el trabajo del reponedor. Las órdenes son hechos
--   históricos: una resemilla no reescribe su estado, su temperatura de salida ni
--   su cuadre. Las referencias se resuelven por `email_key`, `sku` y `order_code`,
--   nunca por identificadores que la secuencia asigna distinto en cada base.
-- ============================================================================

INSERT INTO restocker_van_product_stocks (
    restocker_id, product_id, batch_code, expiration_date, quantity_available
)
SELECT
    u.id,
    p.id,
    v.batch_code,
    v.expiration_date,
    v.quantity_available
FROM (VALUES
    ('lucia.repostaje@vendguard.internal', 'SAND-MIXTO-01',  'L-SAND-2602', (CURRENT_DATE + 2),  12),
    ('lucia.repostaje@vendguard.internal', 'SAND-MIXTO-01',  'L-SAND-2606', (CURRENT_DATE + 4),  18),
    ('lucia.repostaje@vendguard.internal', 'COLA-LATA-33',   'SIN-LOTE',    NULL,                60),
    ('lucia.repostaje@vendguard.internal', 'SNACK-PATAT-40', 'SIN-LOTE',    NULL,                40),
    ('oscar.repostaje@vendguard.internal', 'YOGUR-NAT-125',  'L-YOG-2611',  (CURRENT_DATE + 12), 24),
    ('oscar.repostaje@vendguard.internal', 'AGUA-MIN-50',    'SIN-LOTE',    NULL,                48)
) AS v(email, sku, batch_code, expiration_date, quantity_available)
INNER JOIN users u ON u.email_key = v.email
INNER JOIN vending_products p ON p.sku = v.sku
ON CONFLICT (restocker_id, product_id, batch_code) DO NOTHING;


-- Orden histórica liquidada al cierre: pasó por despacho, recepción móvil y
-- cuadre. La temperatura de salida de cámara es 3,0 °C, dentro del rango físico.
INSERT INTO product_loading_orders (
    order_code, restocker_id, status, demand_mode, safety_buffer_pct,
    cold_chamber_exit_temp_celsius, notes, reconciliation_notes,
    created_by, dispatched_by, reconciled_by,
    created_at, dispatched_at, confirmed_at, reconciled_at
)
SELECT
    'PLO-2026-0001',
    (SELECT id FROM users WHERE email_key = 'lucia.repostaje@vendguard.internal'),
    'RECONCILED_AT_CLOSE',
    'ALERTS_ONLY',
    10,
    3.0,
    'Orden matutina de la zona centro: dos lotes de sándwich y reposición de refrescos.',
    'Cuadre sin descuadre: volvió una unidad de merma de sándwich retirada en ruta.',
    (SELECT id FROM users WHERE email_key = 'coordinacion@vendguard.internal'),
    (SELECT id FROM users WHERE email_key = 'coordinacion@vendguard.internal'),
    (SELECT id FROM users WHERE email_key = 'coordinacion@vendguard.internal'),
    CURRENT_TIMESTAMP - INTERVAL '1 day',
    CURRENT_TIMESTAMP - INTERVAL '1 day',
    CURRENT_TIMESTAMP - INTERVAL '1 day',
    CURRENT_TIMESTAMP
WHERE NOT EXISTS (
    SELECT 1 FROM product_loading_orders WHERE order_code = 'PLO-2026-0001'
);


-- Orden despachada: espera la recepción en 1 toque del reponedor. Incluye un
-- producto refrigerado con lote real y fecha, y un snack añadido a mano.
INSERT INTO product_loading_orders (
    order_code, restocker_id, status, demand_mode, safety_buffer_pct,
    cold_chamber_exit_temp_celsius, notes, reconciliation_notes,
    created_by, dispatched_by, reconciled_by,
    created_at, dispatched_at, confirmed_at, reconciled_at
)
SELECT
    'PLO-2026-0002',
    (SELECT id FROM users WHERE email_key = 'oscar.repostaje@vendguard.internal'),
    'DISPATCHED',
    'ALL_GAPS',
    15,
    3.5,
    'Reposición completa de la ruta norte con yogur de lote largo y frutos secos.',
    NULL,
    (SELECT id FROM users WHERE email_key = 'coordinacion@vendguard.internal'),
    (SELECT id FROM users WHERE email_key = 'coordinacion@vendguard.internal'),
    NULL,
    CURRENT_TIMESTAMP - INTERVAL '2 hours',
    CURRENT_TIMESTAMP - INTERVAL '1 hour',
    NULL,
    NULL
WHERE NOT EXISTS (
    SELECT 1 FROM product_loading_orders WHERE order_code = 'PLO-2026-0002'
);


-- Líneas de la orden liquidada (PLO-2026-0001): dos servidas y una sellada a 0.
INSERT INTO product_loading_order_items (
    order_id, product_id, reason, requested_qty, dispatched_qty, batch_code, expiration_date,
    van_stock_before_reconcile, restocked_in_machines_qty, withdrawn_spoilage_qty,
    expected_return_qty, counted_return_qty, discrepancy_qty, is_active
)
SELECT
    o.id, p.id, v.reason::product_loading_item_reason, v.requested_qty, v.dispatched_qty,
    v.batch_code, v.expiration_date,
    v.van_stock_before_reconcile, v.restocked_in_machines_qty, v.withdrawn_spoilage_qty,
    v.expected_return_qty, v.counted_return_qty, v.discrepancy_qty, TRUE
FROM (VALUES
    ('SAND-MIXTO-01',  'STOCKOUT_ALERT',  24, 24, 'L-SAND-2602', (CURRENT_DATE + 2),  24, 20, 2, 2, 2, 0),
    ('COLA-LATA-33',   'LOW_STOCK_ALERT', 60, 60, 'SIN-LOTE',    NULL,                60, 60, 0, 0, 0, 0),
    ('AGUA-MIN-50',    'ROUTE_GAP_FILL',  36,  0, NULL,          NULL,                 0,  0, 0, 0, 0, 0)
) AS v(sku, reason, requested_qty, dispatched_qty, batch_code, expiration_date,
       van_stock_before_reconcile, restocked_in_machines_qty, withdrawn_spoilage_qty,
       expected_return_qty, counted_return_qty, discrepancy_qty)
INNER JOIN product_loading_orders o ON o.order_code = 'PLO-2026-0001'
INNER JOIN vending_products p ON p.sku = v.sku
WHERE NOT EXISTS (
    SELECT 1 FROM product_loading_order_items i
     WHERE i.order_id = o.id AND i.product_id = p.id
);


-- Líneas de la orden despachada (PLO-2026-0002): sin cuadre todavía.
INSERT INTO product_loading_order_items (
    order_id, product_id, reason, requested_qty, dispatched_qty, batch_code, expiration_date,
    is_active
)
SELECT
    o.id, p.id, v.reason::product_loading_item_reason, v.requested_qty, v.dispatched_qty,
    v.batch_code, v.expiration_date, TRUE
FROM (VALUES
    ('YOGUR-NAT-125',   'STOCKOUT_ALERT',  24, 24, 'L-YOG-2611', (CURRENT_DATE + 12)),
    ('SNACK-FRUTSEC-50','MANUAL_ADDITION', 20, 20, 'SIN-LOTE',   NULL)
) AS v(sku, reason, requested_qty, dispatched_qty, batch_code, expiration_date)
INNER JOIN product_loading_orders o ON o.order_code = 'PLO-2026-0002'
INNER JOIN vending_products p ON p.sku = v.sku
WHERE NOT EXISTS (
    SELECT 1 FROM product_loading_order_items i
     WHERE i.order_id = o.id AND i.product_id = p.id
);


-- ============================================================================
-- SECCIÓN 25 · machine_restock_visits y machine_restock_visit_items — visitas de
--              reposición in situ demo (Módulo 34)
-- ============================================================================
-- QUÉ SIEMBRA
--   Dos visitas históricas y su desglose carril a carril: una `COMPLETED` con
--   retirada FEFO real (seis sándwiches caducados salen del carril 11 de
--   `VEND-0101` antes de cargar el lote nuevo, con su merma comercial congelada
--   a coste de la fecha) y una `ABORTED_THERMAL_BREACH` histórica en `VEND-0701`
--   (apertura a 7,5 °C, precinto colocado y avería térmica comunicada al SAT).
--
-- POR QUÉ LA VISITA ABORTADA NO DEJA LA MÁQUINA EN CUARENTENA
--   La semilla es el registro documental de una visita que ocurrió hace días: la
--   cabina se reparó y la cuarentena se levantó por el flujo del Módulo 29. El
--   arranque en limpio no siembra incidencias (`0 incidencias`), así que
--   `triggered_incident_id` queda nulo: en producción lo escribe el servicio al
--   crear o escalar el ticket `CRITICAL` (`QA 2`), y aquí no se inventa un
--   expediente que no existe.
--
-- POR QUÉ LA VISITA COMPLETADA CUADRA CON EL CARRIL SEMBRADO
--   El carril `11` de `VEND-0101` queda con 4 unidades del lote `L-SAND-2602`
--   —el que caduca pasados mañana, `EXPIRING_SOON`— porque la visita retiró las 6
--   caducadas y cargó 4 del lote nuevo: `6 - 6 + 4 = 4`. La identidad aritmética
--   del `C1` se demuestra con la semilla, no solo con la restricción.
--
-- POR QUÉ SE INSERTA SOLO SI NO EXISTE
--   La visita es un hecho histórico inmutable (Art. III.3): una resemilla no la
--   reescribe ni la duplica. Las referencias se resuelven por `visit_code`,
--   `machine_code`, `slot_code` y `sku`, nunca por identificadores que la
--   secuencia asigna distinto en cada base.
-- ============================================================================

-- Visita completada con retirada FEFO: la temperatura de cabina (3,0 °C) está
-- dentro del techo sanitario y el checklist declara los dos puntos de cabina.
INSERT INTO machine_restock_visits (
    visit_code, machine_id, restocker_id, loading_order_id, status,
    started_at, completed_at, cabin_temp_celsius, hygiene_checklist_json,
    precautionary_seal_applied, photo_evidence_url, internal_notes, client_mutation_id
)
SELECT
    'MRV-2026-0001',
    (SELECT id FROM machines WHERE code = 'VEND-0101'),
    (SELECT id FROM users WHERE email_key = 'lucia.repostaje@vendguard.internal'),
    (SELECT id FROM product_loading_orders WHERE order_code = 'PLO-2026-0001'),
    'COMPLETED'::restock_visit_status,
    CURRENT_TIMESTAMP - INTERVAL '1 day',
    CURRENT_TIMESTAMP - INTERVAL '1 day' + INTERVAL '12 minutes',
    3.0,
    '{"coffee_grounds_emptied": null, "liquid_waste_bucket_cleaned": null, "mixers_and_ducts_rinsed": null, "dispensing_tray_and_glass_cleaned": true, "cabin_spills_checked": true}'::jsonb,
    FALSE,
    '/uploads/restock-visits/MRV-2026-0001.jpg',
    'Retirada total de seis sándwiches caducados del carril 11 antes de recargar con el lote nuevo.',
    'seed-mutation-completed-0001'
WHERE NOT EXISTS (
    SELECT 1 FROM machine_restock_visits WHERE visit_code = 'MRV-2026-0001'
);


-- Visita abortada por rotura de cadena de frío: cabina a 7,5 °C (> 4,0 °C en
-- `PERISHABLE_FOOD`), precinto preventivo, foto y nota interna de más de 20
-- caracteres (Art. II, Art. V.1, Art. V.5). No carga una sola unidad.
INSERT INTO machine_restock_visits (
    visit_code, machine_id, restocker_id, loading_order_id, status,
    started_at, completed_at, cabin_temp_celsius, hygiene_checklist_json,
    precautionary_seal_applied, photo_evidence_url, internal_notes, client_mutation_id
)
SELECT
    'MRV-2026-0002',
    (SELECT id FROM machines WHERE code = 'VEND-0701'),
    (SELECT id FROM users WHERE email_key = 'lucia.repostaje@vendguard.internal'),
    NULL,
    'ABORTED_THERMAL_BREACH'::restock_visit_status,
    CURRENT_TIMESTAMP - INTERVAL '3 days',
    CURRENT_TIMESTAMP - INTERVAL '3 days' + INTERVAL '9 minutes',
    7.5,
    '{}'::jsonb,
    TRUE,
    '/uploads/restock-visits/MRV-2026-0002.jpg',
    'Apertura con 7,5 °C en cabina: máquina precintada y avería térmica comunicada al SAT de la zona.',
    'seed-mutation-abort-0002'
WHERE NOT EXISTS (
    SELECT 1 FROM machine_restock_visits WHERE visit_code = 'MRV-2026-0002'
);


-- Desglose carril a carril de las dos visitas demo (C1, D1, QA 3).
INSERT INTO machine_restock_visit_items (
    visit_id, slot_id, slot_code, product_id, qty_before,
    qty_withdrawn_expired, qty_withdrawn_damaged, qty_added, qty_after,
    withdrawn_batch_code, withdrawn_expiration_date,
    loaded_batch_code, loaded_expiration_date,
    unit_cost_snapshot_eur, commercial_spoilage_loss_eur
)
SELECT
    v1.id,
    s.id,
    v.slot_code,
    p.id,
    v.qty_before, v.qty_withdrawn_expired, v.qty_withdrawn_damaged, v.qty_added, v.qty_after,
    v.withdrawn_batch_code, v.withdrawn_expiration_date,
    v.loaded_batch_code, v.loaded_expiration_date,
    v.unit_cost_snapshot_eur, v.commercial_spoilage_loss_eur
FROM (VALUES
    ('MRV-2026-0001', 'VEND-0101', '11', 'SAND-MIXTO-01', 6, 6, 0, 4, 4,
     'L-SAND-2599', (CURRENT_DATE - 1), 'L-SAND-2602', (CURRENT_DATE + 2), 1.15, 6.90),
    ('MRV-2026-0001', 'VEND-0101', '13', 'YOGUR-NAT-125', 5, 0, 0, 0, 5,
     NULL, NULL, NULL, NULL, 0.38, 0.00),
    ('MRV-2026-0002', 'VEND-0701', '11', 'SAND-MIXTO-01', 7, 0, 0, 0, 7,
     NULL, NULL, NULL, NULL, 1.15, 0.00)
) AS v(visit_code, machine_code, slot_code, sku, qty_before,
       qty_withdrawn_expired, qty_withdrawn_damaged, qty_added, qty_after,
       withdrawn_batch_code, withdrawn_expiration_date,
       loaded_batch_code, loaded_expiration_date,
       unit_cost_snapshot_eur, commercial_spoilage_loss_eur)
INNER JOIN machine_restock_visits v1 ON v1.visit_code = v.visit_code
INNER JOIN machines m ON m.code = v.machine_code
INNER JOIN machine_planogram_slots s ON s.machine_id = m.id AND s.slot_code = v.slot_code
INNER JOIN vending_products p ON p.sku = v.sku
WHERE NOT EXISTS (
    SELECT 1 FROM machine_restock_visit_items i
     WHERE i.visit_id = v1.id AND i.slot_code = v.slot_code
);



-- ============================================================================
-- SECCIÓN 26 · machine_cash_collections — recaudaciones y arqueos demo (Módulo 35)
-- ============================================================================
-- QUÉ SIEMBRA
--   Cuatro cortes de bolsa que cubren los cuatro estados del ciclo de custodia:
--     · `MCC-2026-0001` — primera recaudación histórica de `VEND-0401`, con base
--       inicial declarada (`1.200,00 €`) y arqueo conforme: se contaron
--       `149,50 €` frente a los `150,00 €` esperados, dentro de la tolerancia
--       de ±1,00 €.
--     · `MCC-2026-0002` — bolsa de `VEND-0601` sellada en parada rápida, con
--       `2,50 €` entregados en conserjería y arqueo con descuadre de `-5,50 €`
--       justificado por el atasco de monedas en el canal de recogida.
--     · `MCC-2026-0003` — bolsa de `VEND-0201` ya recibida en cámara, pendiente
--       de arqueo.
--     · `MCC-2026-0004` — bolsa de `VEND-0501` recién sellada en ruta.
--
-- POR QUÉ ESTOS CUATRO Y NO OTROS
--   El arqueo ciego se demuestra con datos: la primera fila ejercita la rama de
--   base inicial (sin lectura previa), la segunda la tolerancia rota y la
--   justificación real del Art. V.1, la tercera la recepción en cámara y la
--   cuarta el estado inicial. Ninguna toca una máquina con avería térmica ni
--   visita abortada: la primacía sanitaria del Art. II se certifica en las
--   suites, no sembrando un estado imposible.
--
-- POR QUÉ SE INSERTA SOLO SI NO EXISTE
--   La recaudación es un hecho histórico: el arqueo terminal es inmutable
--   (Art. III.3) y una resemilla no lo reescribe ni lo duplica. Las referencias
--   se resuelven por `collection_code`, `machine_code`, `email_key` y
--   `visit_code`, nunca por identificadores de secuencia.
-- ============================================================================

INSERT INTO machine_cash_collections (
    collection_code, restock_visit_id, machine_id, machine_code_snapshot,
    restocker_id, restocker_name_snapshot, restocker_code_snapshot,
    bag_seal_code, change_tubes_loaded_eur, sales_counter_reading,
    previous_sales_counter_reading, initial_baseline_reading_eur,
    is_counter_reset, counter_reset_notes, expected_cashbox_eur,
    reception_cash_delivered_eur, receptionist_name, linked_refund_request_id,
    route_notes, status, collected_at, delivered_to_vault_at,
    delivered_to_vault_by, vault_counted_eur, discrepancy_eur,
    vault_reconciled_by, vault_reconciled_by_name_snapshot, vault_reconciled_at,
    discrepancy_justification, client_mutation_id
)
SELECT
    v.collection_code,
    vis.id,
    m.id,
    m.code,
    u.id,
    u.name,
    COALESCE(NULLIF(btrim(u.operator_code), ''), 'SIN-CODIGO'),
    v.bag_seal_code,
    v.change_tubes_loaded_eur,
    v.sales_counter_reading,
    v.previous_sales_counter_reading,
    v.initial_baseline_reading_eur,
    v.is_counter_reset,
    v.counter_reset_notes,
    v.expected_cashbox_eur,
    v.reception_cash_delivered_eur,
    v.receptionist_name,
    NULL,
    v.route_notes,
    v.status::cash_collection_status,
    CURRENT_TIMESTAMP - v.collected_age,
    CASE WHEN v.delivered_age IS NULL THEN NULL ELSE CURRENT_TIMESTAMP - v.delivered_age END,
    CASE WHEN v.delivered_age IS NULL THEN NULL ELSE c.id END,
    v.vault_counted_eur,
    v.discrepancy_eur,
    CASE WHEN v.reconciled_age IS NULL THEN NULL ELSE c.id END,
    CASE WHEN v.reconciled_age IS NULL THEN NULL ELSE c.name END,
    CASE WHEN v.reconciled_age IS NULL THEN NULL ELSE CURRENT_TIMESTAMP - v.reconciled_age END,
    v.discrepancy_justification,
    v.client_mutation_id
FROM (VALUES
    ('MCC-2026-0001', 'VEND-0401', 'lucia.repostaje@vendguard.internal', NULL,
     'BAG-2026-000101', 40.00, 1350.00, NULL, 1200.00, FALSE, NULL, 150.00,
     0.00, NULL, 'Corte de hucha tras la retirada FEFO; bolsa sellada sin incidencias.',
     'RECONCILED_OK', INTERVAL '2 days', INTERVAL '1 day', 149.50, -0.50, INTERVAL '12 hours',
     NULL, 'seed-mutation-cash-0001'),
    ('MCC-2026-0002', 'VEND-0601', 'oscar.repostaje@vendguard.internal', NULL,
     'BAG-2026-000102', 60.00, 700.00, 480.00, 0.00, FALSE, NULL, 220.00,
     2.50, 'Carlos Ruiz', 'Recaudación rápida en parada con entrega de cambio de ruta en conserjería.',
     'DISCREPANCY_FLAGGED', INTERVAL '3 days', INTERVAL '2 days', 214.50, -5.50, INTERVAL '30 hours',
     'Faltan 5,50 € por atasco de monedas en el canal de recogida.', 'seed-mutation-cash-0002'),
    ('MCC-2026-0003', 'VEND-0201', 'lucia.repostaje@vendguard.internal', NULL,
     'BAG-2026-000103', 45.00, 1080.00, 950.00, 0.00, FALSE, NULL, 130.00,
     0.00, NULL, 'Bolsa recibida en cámara; pendiente de abrir en Caja Central.',
     'DELIVERED_TO_VAULT', INTERVAL '1 day', INTERVAL '6 hours', NULL, NULL, NULL,
     NULL, 'seed-mutation-cash-0003'),
    ('MCC-2026-0004', 'VEND-0501', 'oscar.repostaje@vendguard.internal', NULL,
     'BAG-2026-000104', 0.00, 365.50, 300.00, 0.00, FALSE, NULL, 65.50,
     0.00, NULL, 'Bolsa recién sellada en ruta; viaja en la furgoneta al cierre.',
     'SEALED_IN_ROUTE', INTERVAL '4 hours', NULL, NULL, NULL, NULL,
     NULL, 'seed-mutation-cash-0004')
) AS v(collection_code, machine_code, restocker_email, visit_code, bag_seal_code,
       change_tubes_loaded_eur, sales_counter_reading, previous_sales_counter_reading,
       initial_baseline_reading_eur, is_counter_reset, counter_reset_notes,
       expected_cashbox_eur, reception_cash_delivered_eur, receptionist_name,
       route_notes, status, collected_age, delivered_age, vault_counted_eur,
       discrepancy_eur, reconciled_age, discrepancy_justification, client_mutation_id)
INNER JOIN machines m
        ON m.code = v.machine_code
       AND m.is_active = TRUE
       AND m.sanitary_status <> 'QUARANTINE'
       AND m.is_blocked_no_access = FALSE
       AND NOT EXISTS (
           SELECT 1 FROM incidents i
            WHERE i.machine_id = m.id
              AND i.category = 'TEMPERATURE_COLD'
              AND i.status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')
       )
INNER JOIN users u ON u.email_key = v.restocker_email
INNER JOIN users c ON c.email_key = 'coordinacion@vendguard.internal'
LEFT JOIN machine_restock_visits vis ON vis.visit_code = v.visit_code
WHERE NOT EXISTS (
    SELECT 1 FROM machine_cash_collections existing
     WHERE existing.collection_code = v.collection_code
);


-- =============================================================================
-- SECCIÓN 23 · machine_restock_schedules — agendas periódicas versionadas (M37)
-- =============================================================================
-- Cinco agendas cubren las cinco cadencias aprobadas (D6): diaria con fin de
-- semana, lunes-miércoles-viernes, martes-jueves, semanal y quincenal con fecha
-- ancla. La agenda no guarda zona ni reponedor (D2): la zona se hereda de la
-- sede y el titular efectivo lo resuelve el Módulo 31. El alta solo se ejecuta
-- si la máquina no tiene ya una agenda activa, de modo que resembrar no crea una
-- segunda versión ni pisa una edición hecha por Coordinación (QA-2).

INSERT INTO machine_restock_schedules (
    machine_id, cadence_type, day_of_week, anchor_date, preferred_time_window,
    include_weekends, notes, is_active, created_by, updated_by
)
SELECT
    m.id,
    v.cadence_type::restock_cadence_type,
    v.day_of_week,
    v.anchor_date,
    v.preferred_time_window::restock_time_window,
    v.include_weekends,
    v.notes,
    TRUE,
    c.id,
    c.id
FROM (VALUES
    ('VEND-0101', 'DAILY',       NULL::SMALLINT, NULL::DATE, 'MORNING', TRUE,
     'Reposición diaria de sándwiches y lácteos: el hospital abre también sábados y domingos.'),
    ('VEND-0201', 'MON_WED_FRI', NULL::SMALLINT, NULL::DATE, 'MORNING', FALSE,
     'Carga en lunes, miércoles y viernes antes de la apertura del office.'),
    ('VEND-0301', 'TUE_THU',     NULL::SMALLINT, NULL::DATE, 'MIDDAY',  FALSE,
     'Reposición de frescos en martes y jueves coincidiendo con el cambio de turno de consultas.'),
    ('VEND-0601', 'WEEKLY',      3::SMALLINT,    NULL::DATE, 'AFTERNOON', FALSE,
     'Carga semanal de aguas y zumos los miércoles por la tarde, tras el cierre del coworking.'),
    ('VEND-0701', 'BIWEEKLY',    NULL::SMALLINT, DATE '2026-01-05', 'ANY', FALSE,
     'Reposición quincenal de sándwiches y yogures con acceso por el muelle de visitantes.')
) AS v(machine_code, cadence_type, day_of_week, anchor_date, preferred_time_window, include_weekends, notes)
INNER JOIN machines m
        ON m.code = v.machine_code
       AND m.is_active = TRUE
       AND m.deleted_at IS NULL
INNER JOIN locations l
        ON l.id = m.location_id
       AND l.is_active = TRUE
INNER JOIN users c ON c.email_key = 'coordinacion@vendguard.internal'
WHERE NOT EXISTS (
    SELECT 1 FROM machine_restock_schedules existing
     WHERE existing.machine_id = m.id
       AND existing.is_active = TRUE
);


-- =============================================================================
-- SECCIÓN 24 · restock_route_daily_overrides — excepción diaria demo (M37)
-- =============================================================================
-- Una omisión `SKIPPED` con causa tipificada y motivo justificado (Art. V.1).
-- Se siembra sobre una fecha civil fija y pasada a propósito: el arranque es
-- idempotente en cualquier día y la ruta de hoy no queda perturbada por un
-- hecho histórico. La fecha y la máquina identifican la fila, así que resembrar
-- no duplica la excepción.

INSERT INTO restock_route_daily_overrides (
    machine_id, service_date, override_type, status, original_restocker_id,
    skip_reason_code, reason_text, had_active_fefo_alert, created_by
)
SELECT
    m.id,
    v.service_date,
    'SKIPPED'::restock_override_type,
    'ACTIVE'::restock_override_status,
    u.id,
    'NO_KEY_OR_ACCESS'::restock_skip_reason_code,
    v.reason_text,
    FALSE,
    c.id
FROM (VALUES
    ('VEND-0502', DATE '2026-11-14',
     'La conserjería del campus no pudo entregar la llave de la sala de profesores durante toda la jornada.')
) AS v(machine_code, service_date, reason_text)
INNER JOIN machines m
        ON m.code = v.machine_code
       AND m.is_active = TRUE
       AND m.deleted_at IS NULL
INNER JOIN users u ON u.email_key = 'lucia.repostaje@vendguard.internal'
INNER JOIN users c ON c.email_key = 'coordinacion@vendguard.internal'
WHERE NOT EXISTS (
    SELECT 1 FROM restock_route_daily_overrides existing
     WHERE existing.machine_id = m.id
       AND existing.service_date = v.service_date
);


-- ============================================================================
-- SECCIÓN 27 · machine_dex_audits, machine_dex_selection_lines y
--              machine_dex_event_lines — auditorías EVA-DTS demo (Módulo 39)
-- ============================================================================
-- QUÉ SIEMBRA
--   Cuatro volcados `.dex` que cubren el ciclo completo del módulo:
--     · `DEX-2026-0001` — máquina de perecederos `VEND-0101`, importada por la
--       reponedora en ruta y vinculada a la visita in situ `MRV-2026-0001`
--       (M34): dos selecciones emparejadas, una exacta y otra recortando el cero
--       a la izquierda (`C4`), y un evento de pago `EA2`.
--     · `DEX-2026-0002` — máquina de café `VEND-0102`, importada por el Técnico
--       SAT: tres selecciones `HOT_DRINKS_SELECTION` informativas (jamás
--       `UNMAPPED`) y un evento de controlador de placa.
--     · `DEX-2026-0003` — máquina de perecederos `VEND-0701`, importada desde la
--       consola de Coordinación: evento térmico `EG01` en `EA1` y `EA2` con
--       aviso sanitario marcado (`Art. II`, `QA-4`).
--     · `DEX-2026-0004` — máquina de snacks `VEND-0501`, anulada lógicamente
--       (`VOIDED`) con motivo real de más de 20 caracteres y tres bloques
--       alfanuméricos (`Art. V.1`), una selección exacta y otra no mapeada.
--
-- POR QUÉ LA HUELLA ES LITERAL
--   Cada `raw_payload` es un texto fijo y su `sha256_hash` se calculó sobre esa
--   misma cadena normalizada. La semilla no recalcula la huella en SQL —no hay
--   `pgcrypto` en el motor—: si el payload cambiara, la huella dejaría de ser
--   cierta y la propia semilla lo estaría declarando mal.
--
-- POR QUÉ SE INSERTA SOLO SI NO EXISTE
--   El volcado es un hecho histórico inmutable (Art. III.3): una resemilla no lo
--   reescribe, no lo duplica ni reactiva un volcado anulado. Las referencias se
--   resuelven por `audit_code`, `machine_code`, `email_key`, `visit_code` y
--   `slot_code`, nunca por identificadores de secuencia.
-- ============================================================================

INSERT INTO machine_dex_audits (
    audit_code, machine_id, machine_code_snapshot, machine_type_snapshot,
    imported_by, importer_role_snapshot, importer_name_snapshot,
    import_source, status, restock_visit_id, cash_collection_id, incident_id,
    original_filename, file_size_bytes, sha256_hash, raw_payload,
    dxs_comm_id, dxs_version, dex_machine_identifier,
    identity_mismatch_warning, id4_decimal_places, ignored_unknown_lines_count,
    va1_total_sales_eur, va1_total_vend_units, va1_reset_sales_eur, va1_reset_vend_units,
    ca3_cashbox_eur, ca3_coin_tubes_eur, ca3_bills_in_eur,
    previous_audit_id, counter_reset_detected, out_of_order_sync, delta_source,
    delta_sales_eur, delta_vend_units, client_mutation_id, captured_at,
    void_reason, voided_by, voided_by_name_snapshot, voided_at,
    created_at, updated_at
)
SELECT
    v.audit_code,
    m.id,
    m.code,
    m.machine_type,
    u.id,
    u.role,
    u.name,
    v.import_source::dex_import_source,
    v.status::dex_audit_status,
    vis.id,
    NULL,
    NULL,
    v.audit_code || '.dex',
    octet_length(v.raw_payload),
    v.sha256_hash,
    v.raw_payload,
    'VENDGUARD-DEX-1',
    '1.0',
    m.code,
    FALSE,
    2,
    0,
    v.va1_total_sales_eur,
    v.va1_total_vend_units,
    NULL,
    NULL,
    v.ca3_cashbox_eur,
    v.ca3_coin_tubes_eur,
    v.ca3_bills_in_eur,
    NULL,
    FALSE,
    FALSE,
    'INITIAL_BASELINE',
    NULL,
    NULL,
    v.client_mutation_id,
    CURRENT_TIMESTAMP - v.captured_age,
    v.void_reason,
    CASE WHEN v.void_reason IS NULL THEN NULL ELSE c.id END,
    CASE WHEN v.void_reason IS NULL THEN NULL ELSE c.name END,
    CASE WHEN v.void_reason IS NULL THEN NULL ELSE CURRENT_TIMESTAMP - v.voided_age END,
    CURRENT_TIMESTAMP - v.captured_age,
    CURRENT_TIMESTAMP - v.captured_age
FROM (VALUES
    ('DEX-2026-0001', 'VEND-0101', 'lucia.repostaje@vendguard.internal',
     'RESTOCKER_ROUTE', 'ACTIVE', 'MRV-2026-0001',
     E'DXS*VendGuard*DEX*1*\nID1*VEND-0101\nID4*2\nVA1*24580*118*0*0\nCA3*18350*4200*9800\nPA1*11*115\nPA2*46*5290*0*0\nPA1*013*38\nPA2*72*2736*0*0\nEA2*EA201*3*7*1\nDXE*1*1',
     'c45be0a09468a7c4a83b301960b5068666fc96db771e0b35401efeed63dc6142',
     245.80, 118, 183.50, 42.00, 98.00, INTERVAL '1 day', NULL, NULL,
     'seed-mutation-dex-0001'),
    ('DEX-2026-0002', 'VEND-0102', 'jordi.ruta@vendguard.internal',
     'TECHNICIAN_ROUTE', 'ACTIVE', NULL,
     E'DXS*VendGuard*DEX*1*\nID1*VEND-0102\nID4*2\nVA1*15720*96*0*0\nPA1*01*60\nPA2*42*2520*0*0\nPA1*02*60\nPA2*31*1860*0*0\nPA1*03*70\nPA2*23*1610*0*0\nEA2*EA203*2*4*0\nDXE*1*1',
     '0cb643f8bbe0973c9d2a9dcd892b5d8b8cd4a79d161f2451b270e07f000b5771',
     157.20, 96, NULL, NULL, NULL, INTERVAL '5 days', NULL, NULL,
     'seed-mutation-dex-0002'),
    ('DEX-2026-0003', 'VEND-0701', 'coordinacion@vendguard.internal',
     'COORDINATOR_CONSOLE', 'ACTIVE', NULL,
     E'DXS*VendGuard*DEX*1*\nID1*VEND-0701\nID4*2\nVA1*9840*54*0*0\nPA1*11*115\nPA2*28*3220*0*0\nPA1*013*38\nPA2*26*988*0*0\nEA1*EG01*2026-11-21T04:12\nEA2*EG01*2*7*1\nDXE*1*1',
     'ce873b4dd31bb0a85a8f6faef743edeea5ac3c5dfb059a1c5733608a9364fcb2',
     98.40, 54, 72.10, 18.00, 40.00, INTERVAL '2 days', NULL, NULL,
     'seed-mutation-dex-0003'),
    ('DEX-2026-0004', 'VEND-0501', 'lucia.repostaje@vendguard.internal',
     'RESTOCKER_ROUTE', 'VOIDED', NULL,
     E'DXS*VendGuard*DEX*1*\nID1*VEND-0501\nID4*2\nVA1*7360*88*0*0\nPA1*12*95\nPA2*40*3800*0*0\nPA1*99*150\nPA2*9*1350*0*0\nEA2*EA205*1*2*0\nDXE*1*1',
     '863f3aeb937a7de53f06334567d8f556bd801616aa6aaebcec5b8fda301ebc93',
     73.60, 88, NULL, NULL, NULL, INTERVAL '3 days',
     'Volcado subido por error a una máquina distinta de la parada del día.',
     INTERVAL '2 days', 'seed-mutation-dex-0004')
) AS v(audit_code, machine_code, importer_email, import_source, status,
       visit_code, raw_payload, sha256_hash, va1_total_sales_eur,
       va1_total_vend_units, ca3_cashbox_eur, ca3_coin_tubes_eur,
       ca3_bills_in_eur, captured_age, void_reason, voided_age,
       client_mutation_id)
INNER JOIN machines m
        ON m.code = v.machine_code
       AND m.is_active = TRUE
INNER JOIN users u ON u.email_key = v.importer_email
INNER JOIN users c ON c.email_key = 'coordinacion@vendguard.internal'
LEFT JOIN machine_restock_visits vis ON vis.visit_code = v.visit_code
WHERE NOT EXISTS (
    SELECT 1 FROM machine_dex_audits existing
     WHERE existing.audit_code = v.audit_code
)
AND (
    u.role <> 'RESTOCKER'
    OR (
        m.sanitary_status <> 'QUARANTINE'
        AND NOT EXISTS (
            SELECT 1 FROM incidents i
             WHERE i.machine_id = m.id
               AND i.category = 'TEMPERATURE_COLD'
               AND i.status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')
        )
    )
);


-- Desglose de selecciones `PA1`/`PA2` (C4, QA-4).
INSERT INTO machine_dex_selection_lines (
    dex_audit_id, line_sequence, raw_selection_code, normalized_selection_code,
    matched_slot_id, matched_slot_code_snapshot, match_status, unit_price_eur,
    total_vend_units, total_sales_eur, reset_vend_units, reset_sales_eur,
    delta_vend_units, delta_sales_eur
)
SELECT
    a.id,
    v.line_sequence,
    v.raw_selection_code,
    v.normalized_selection_code,
    s.id,
    v.matched_slot_code_snapshot,
    v.match_status::dex_selection_match_status,
    v.unit_price_eur,
    v.total_vend_units,
    v.total_sales_eur,
    NULL,
    NULL,
    NULL,
    NULL
FROM (VALUES
    ('DEX-2026-0001', 1, '11', '11', 'VEND-0101', '11', 'EXACT_MATCH', 1.15, 46, 52.90),
    ('DEX-2026-0001', 2, '013', '13', 'VEND-0101', '13', 'LEADING_ZERO_MATCH', 0.38, 72, 27.36),
    ('DEX-2026-0002', 1, '01', '01', 'VEND-0102', NULL, 'HOT_DRINKS_SELECTION', 0.60, 42, 25.20),
    ('DEX-2026-0002', 2, '02', '02', 'VEND-0102', NULL, 'HOT_DRINKS_SELECTION', 0.60, 31, 18.60),
    ('DEX-2026-0002', 3, '03', '03', 'VEND-0102', NULL, 'HOT_DRINKS_SELECTION', 0.70, 23, 16.10),
    ('DEX-2026-0003', 1, '11', '11', 'VEND-0701', '11', 'EXACT_MATCH', 1.15, 28, 32.20),
    ('DEX-2026-0003', 2, '013', '13', 'VEND-0701', '13', 'LEADING_ZERO_MATCH', 0.38, 26, 9.88),
    ('DEX-2026-0004', 1, '12', '12', 'VEND-0501', '12', 'EXACT_MATCH', 0.95, 40, 38.00),
    ('DEX-2026-0004', 2, '99', '99', 'VEND-0501', NULL, 'UNMAPPED', 1.50, 9, 13.50)
) AS v(audit_code, line_sequence, raw_selection_code, normalized_selection_code,
       machine_code, matched_slot_code_snapshot, match_status, unit_price_eur,
       total_vend_units, total_sales_eur)
INNER JOIN machine_dex_audits a ON a.audit_code = v.audit_code
INNER JOIN machines m ON m.code = v.machine_code
LEFT JOIN machine_planogram_slots s
       ON s.machine_id = m.id
      AND s.slot_code = v.matched_slot_code_snapshot
WHERE NOT EXISTS (
    SELECT 1 FROM machine_dex_selection_lines existing
     WHERE existing.dex_audit_id = a.id
       AND existing.normalized_selection_code = v.normalized_selection_code
);


-- Eventos `EA1`/`EA2` clasificados por el catálogo fijo (D4, QA-4).
INSERT INTO machine_dex_event_lines (
    dex_audit_id, line_sequence, source_block, event_code, event_category,
    severity, occurrence_count, count_since_reset, count_since_init,
    is_active_flag, event_occurred_at_raw, description_es, is_thermal_alert
)
SELECT
    a.id,
    v.line_sequence,
    v.source_block,
    v.event_code,
    v.event_category::dex_event_category,
    v.severity::dex_event_severity,
    v.occurrence_count,
    v.count_since_reset,
    v.count_since_init,
    v.is_active_flag,
    v.event_occurred_at_raw,
    v.description_es,
    v.is_thermal_alert
FROM (VALUES
    ('DEX-2026-0001', 1, 'EA2', 'EA201', 'PAYMENT_MDB', 'WARNING', 3, 3, 7, FALSE, NULL,
     'Fallo del monedero: rechazo intermitente de monedas de 0,50 €.', FALSE),
    ('DEX-2026-0002', 1, 'EA2', 'ED201', 'POWER_CONTROLLER', 'WARNING', 2, 2, 4, FALSE, NULL,
     'Reinicio inesperado de la placa VMC tras un microcorte de tensión.', FALSE),
    ('DEX-2026-0003', 1, 'EA1', 'EG01', 'THERMAL_REFRIGERATION', 'CRITICAL', 1, NULL, NULL, FALSE,
     '2026-11-21T04:12', 'Fallo del grupo de frío: temperatura de cabina fuera del rango sanitario.', TRUE),
    ('DEX-2026-0003', 2, 'EA2', 'EG01', 'THERMAL_REFRIGERATION', 'CRITICAL', 2, 2, 7, TRUE, NULL,
     'Grupo de frío con dos fallos desde el último reseteo y siete desde el arranque.', TRUE),
    ('DEX-2026-0004', 1, 'EA2', 'EF201', 'MECHANICAL_VEND', 'WARNING', 1, 1, 2, FALSE, NULL,
     'Atasco detectado en la espiral del carril 12 antes de la retirada del volcado.', FALSE)
) AS v(audit_code, line_sequence, source_block, event_code, event_category,
       severity, occurrence_count, count_since_reset, count_since_init,
       is_active_flag, event_occurred_at_raw, description_es, is_thermal_alert)
INNER JOIN machine_dex_audits a ON a.audit_code = v.audit_code
WHERE NOT EXISTS (
    SELECT 1 FROM machine_dex_event_lines existing
     WHERE existing.dex_audit_id = a.id
       AND existing.line_sequence = v.line_sequence
);


-- ============================================================================
-- SECCIÓN 41 · Módulo 40 · Reglas de desgaste por modelo y estados base
-- ============================================================================
-- Semillas REALES de los cuatro modelos de referencia del módulo (RF-02.2):
-- Necta Korinto, Saeco Cristallo, Fas Fast 900 y Jofemar Vision. Los límites
-- son cotas de fatiga mecánica documentadas por el fabricante y el umbral de
-- aviso es el 90 % por defecto; los filtros de agua añaden su techo temporal.
--
-- NORMALIZACIÓN: `machine_model_key` se siembra ya plegada a minúsculas, que
-- es la forma que aplica el runtime (`MachineWearComponentRule::normalizeModelKey`).
-- Una clave en mayúsculas existiría en la tabla pero sería invisible para las
-- consultas de reglas, estados y consola: la pareja se compara carácter a carácter.
--
-- IDEMPOTENCIA: la regla solo entra si no existe ya la pareja
-- (machine_model_key, component_code), esté activa o dada de baja. Una
-- resemilla no resucita una regla que Coordinación desactivó ni pisa sus
-- límites. Los estados base solo se crean para parejas (máquina activa, regla
-- activa) que aún no existan: una resemilla no reinicia contadores.

INSERT INTO machine_wear_component_rules (
    machine_model, machine_model_key, component_code, component_name,
    cycle_limit, warning_threshold_pct, max_interval_days, notes, is_active
)
SELECT v.machine_model, v.machine_model_key, v.component_code, v.component_name,
       v.cycle_limit, v.warning_threshold_pct, v.max_interval_days, v.notes, TRUE
FROM (VALUES
    ('Necta Korinto', 'necta korinto', 'BREW_UNIT', 'Grupo de infusión de café',
     30000::BIGINT, 90::SMALLINT, NULL::INTEGER,
     'Sustitución preventiva del grupo al superar la fatiga de levas del modelo Korinto.'),
    ('Necta Korinto', 'necta korinto', 'WATER_FILTER', 'Cartucho de filtración antical',
     15000::BIGINT, 90::SMALLINT, 180::INTEGER,
     'Filtro de agua con techo temporal de seis meses aunque no se alcancen los ciclos.'),
    ('Necta Korinto', 'necta korinto', 'MILK_PUMP', 'Bomba peristáltica de leche',
     40000::BIGINT, 90::SMALLINT, NULL::INTEGER,
     'Sustitución de la bomba dosificadora de leche soluble y fresca del grupo.'),
    ('Saeco Cristallo', 'saeco cristallo', 'BREW_GROUP', 'Grupo cafetero extraíble',
     25000::BIGINT, 90::SMALLINT, NULL::INTEGER,
     'Mantenimiento del grupo cafetero extraíble por ciclos reales de erogación.'),
    ('Saeco Cristallo', 'saeco cristallo', 'STEAM_VALVE', 'Electroválvula de vapor',
     60000::BIGINT, 90::SMALLINT, NULL::INTEGER,
     'Revisión de la electroválvula de vapor y sus juntas de estanqueidad.'),
    ('Saeco Cristallo', 'saeco cristallo', 'WATER_FILTER', 'Filtro descalcificador',
     12000::BIGINT, 90::SMALLINT, 120::INTEGER,
     'Filtro descalcificador con techo temporal de cuatro meses en agua dura.'),
    ('Fas Fast 900', 'fas fast 900', 'ELEVATOR_BELT', 'Correa del elevador de entrega',
     90000::BIGINT, 90::SMALLINT, NULL::INTEGER,
     'Sustitución de la correa del elevador por desgaste y pérdida de tensión.'),
    ('Fas Fast 900', 'fas fast 900', 'PRODUCT_MOTOR', 'Motor de espiral de producto',
     120000::BIGINT, 90::SMALLINT, NULL::INTEGER,
     'Motor de espiral sometido a un giro por cada unidad dispensada.'),
    ('Fas Fast 900', 'fas fast 900', 'DELIVERY_SENSOR', 'Fotocélula de detección de caída',
     200000::BIGINT, 90::SMALLINT, NULL::INTEGER,
     'Barrera óptica de validación de entrega; limpieza o sustitución al agotarse.'),
    ('Jofemar Vision', 'jofemar vision', 'SPIRAL_MOTOR', 'Motor de espiral de producto',
     150000::BIGINT, 90::SMALLINT, NULL::INTEGER,
     'Motor de espiral del módulo de snacks, un giro por unidad dispensada.'),
    ('Jofemar Vision', 'jofemar vision', 'PRODUCT_SENSOR', 'Sensor de producto entregado',
     200000::BIGINT, 90::SMALLINT, NULL::INTEGER,
     'Sensor de confirmación de entrega de la bandeja de recogida.'),
    ('Jofemar Vision', 'jofemar vision', 'DOOR_LOCK', 'Cerrojo electromecánico de puerta',
     80000::BIGINT, 90::SMALLINT, 365::INTEGER,
     'Cerrojo de puerta con revisión anual aunque el parque rote poco.')
) AS v(machine_model, machine_model_key, component_code, component_name,
       cycle_limit, warning_threshold_pct, max_interval_days, notes)
WHERE NOT EXISTS (
    SELECT 1
      FROM machine_wear_component_rules existing
     WHERE existing.machine_model_key = v.machine_model_key
       AND existing.component_code = v.component_code
);

-- Estados base (RF-02.2.1): toda máquina activa de un modelo con reglas activas
-- arranca en `INITIAL_BASELINE` con contadores a cero. El `NOT EXISTS`/conflicto
-- deja intactos los estados que ya tengan historia real.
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


-- FIN · 10 sedes con CP · 3 zonas operativas · 10 códigos postales · 7 vinculaciones
--       de cuadrante técnico · 3 vinculaciones de cuadrante de carga (M31) ·
--       5 saldos de stock de furgoneta · 1 configuración de ruta ·
--       13 máquinas · 8 usuarios internos (6 de coordinación y técnica + 2 reponedores) ·
--       5 frecuencias normativas · 13 repuestos ·
--       16 causas raíz · 34 soluciones estandarizadas (Módulo 25) ·
--       50 compatibilidades · 1 canal emergencias · 2 turnos demo ·
--       11 eventos de bitácora · 2 eventos de auditoría de jornada ·
--       4 órdenes de carga (una por estado) · 9 líneas (1 con baja lógica) ·
--       9 eventos de auditoría de carga · 2 mutaciones de sincronización y 1
--       evento de auditoría de sincronización **cuando el catálogo preventivo ya
--       existe** (`SeedRunner`); en el arranque en limpio la Sección 16 no inserta
--       nada porque no hay orden preventiva a la que apuntar.
--       0 incidencias · 0 histórico de averías (arranque en limpio estricto) ·
--       0 tramos de custodia en el arranque limpio (Módulo 26): la Sección 18
--       solo reconstruye expedientes que ya existan.
--       0 unidades de taller en el arranque limpio (Módulo 27): la Sección 19
--       solo reconstruye sustituciones con destino `TALLER` que ya existan; el
--       reparto demo por los cinco estados vive en `SeedRunner`.
--       8 guías de diagnóstico por modelo (Módulo 28): cinco de los seis modelos
--       activos del parque sembrado quedan cubiertos y «Fas Perla» queda
--       deliberadamente huérfano para demostrar el indicador de cobertura (QA 1).
--       3 actas de merma APPCC (Módulo 29): dos con unidades y lotes destruidos
--       —una de ellas con ajuste económico auditado por Coordinación— y una de
--       cabina verificada vacía, con coste 0,00 € y fotografía del interior.
--       15 productos comerciales y de consumibles (Módulo 32) que cubren las
--       cinco categorías, y 55 carriles activos de planograma repartidos por las
--       13 máquinas (con un carril agotado y otro bajo umbral para demostrar el
--       semáforo determinista sin sembrar una avería).
--       6 saldos de producto por lote en las furgonetas de reposición
--       (Módulo 33) y 2 órdenes de carga —una liquidada al cierre y otra
--       despachada con temperatura de cámara de 3,5 °C— con sus 5 líneas.
--       9 carriles refrigerados con lote y caducidad vigentes (Módulo 34), dos de
--       ellos en `EXPIRING_SOON`, y 2 visitas de reposición in situ —una
--       completada con retirada FEFO de 6 unidades y otra abortada por rotura de
--       frío a 7,5 °C— con sus 3 líneas de desglose carril a carril.
--       4 recaudaciones de efectivo (Módulo 35) que cubren los cuatro estados de
--       custodia: una bolsa sellada en ruta, otra recibida en cámara, un arqueo
--       conforme dentro de ±1,00 € y un descuadre de -5,50 € justificado; la
--       primera ejercita además la base inicial del contador y una de ellas
--       declara la entrega de 2,50 € en conserjería.
--       5 agendas periódicas versionadas (Módulo 37) que cubren las cinco
--       cadencias aprobadas —diaria con fin de semana, lunes-miércoles-viernes,
--       martes-jueves, semanal y quincenal con fecha ancla— y 1 excepción diaria
--       `SKIPPED` con causa tipificada y motivo justificado sobre una fecha
--       civil pasada, para no perturbar la ruta del día.
--       4 volcados `.dex` (Módulo 39) con sus 9 selecciones `PA1`/`PA2` y 5
--       eventos `EA1`/`EA2`: uno vinculado a la visita M34, otro de café con
--       `HOT_DRINKS_SELECTION`, otro con evento térmico `EG01` y otro `VOIDED`
--       con motivo real.
-- =============================================================================
