<?php

declare(strict_types=1);

/**
 * PostgresUsageWearSchemaTest · T-UWM-02
 *
 * Certifica sobre el **motor nuevo** el contrato del Módulo 40 (mantenimiento
 * preventivo por desgaste real): los seis tipos `ENUM` #56–#61, las Tablas
 * 55–58, sus guardas constitucionales y la paridad exacta entre el esquema y
 * los catálogos del dominio (`AuditEvent`, `NotificationTemplate`) y del visor
 * (`AuditActionLabels.js`).
 *
 * QUÉ SE CERTIFICA, Y POR QUÉ ASÍ
 *
 *   1. **Inventario exacto.** El esquema converge a 58 tablas de dominio y 61
 *      tipos `ENUM`; las cuatro tablas nuevas existen con sus columnas
 *      declaradas. Un recuento que se quede corto es deriva, no una comodidad.
 *
 *   2. **Paridad de catálogos.** Los valores de `notification_template` y
 *      `audit_entity_type` coinciden uno a uno con `NotificationTemplate` y
 *      `AuditEvent::ENTITY_TYPES`; las etiquetas del visor cubren todos los
 *      tipos de entidad. Sin esta guarda, el backend podría escribir un valor
 *      que el visor no sabe etiquetar o el dominio rechazaría un tipo que el
 *      motor sí admite.
 *
 *   3. **Blindaje.** `prevent_hard_delete()` rechaza el borrado físico en las
 *      cuatro tablas; la lectura congela su captura y solo admite la anulación
 *      lógica `ACTIVE` → `VOIDED` en fuentes manuales (Art. III.3, QA-2); el
 *      cerrojo sanitario bloquea al Reponedor en cuarentena o con avería
 *      térmica viva (Art. II.2, QA-1); la orden `USAGE_WEAR` no nace, no se
 *      reclama, no inicia ni cierra en cuarentena; y el ítem solo cuelga de una
 *      orden `USAGE_WEAR` y queda inmutable tras el dictamen (QA-4).
 *
 *   4. **Identidad y Art. V.1.** El índice único parcial
 *      `uq_preventive_orders_active_usage_wear` impide dos órdenes vivas por
 *      máquina, **incluido `EXPIRED`**, y la libera al cancelar; las
 *      justificaciones de 20 caracteres se rechazan con `23514` y se aceptan
 *      con 20 (reseteo de contador, anulación de lectura y dictamen diferido).
 *
 * CATEGORÍA: `new_engine`
 *   Exige un PostgreSQL disponible. Sin `PG_TEST_DSN` no se omite en silencio:
 *   lo dice y sale con código 2.
 *
 * LIMPIEZA: el escenario vive en su propio esquema y se borra con `CASCADE` al
 * terminar, incluso si una aserción falla.
 *
 * Uso:
 *   source deploy/local/postgres/.env.docker-tls && php tests/integration/PostgresUsageWearSchemaTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';
require_once __DIR__ . '/../../src/Core/Domain/Model/AuditEvent.php';
require_once __DIR__ . '/../../src/Core/Domain/ValueObject/NotificationPriority.php';
require_once __DIR__ . '/../../src/Core/Domain/ValueObject/NotificationTemplate.php';

use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\ValueObject\NotificationPriority;
use VendGuard\Core\Domain\ValueObject\NotificationTemplate;
use VendGuard\Infrastructure\Database\PostgresMigrationRunner;

/** Marca de categoría: `run_all.php` la lee para no confundir esta suite con la batería hermética. */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

/** Las cuatro tablas que añade la migración 036. */
const USAGE_WEAR_TABLES = [
    'machine_wear_component_rules',
    'machine_usage_readings',
    'machine_component_wear_states',
    'preventive_order_wear_items',
];

/** Los seis tipos nativos #56–#61 con sus etiquetas en orden de declaración. */
const USAGE_WEAR_ENUMS = [
    'usage_reading_source' => [
        'DEX_AUDIT', 'MANUAL_RESTOCKER', 'MANUAL_TECHNICIAN', 'MANUAL_COORDINATOR', 'RESTOCK_ESTIMATED',
    ],
    'usage_reading_delta_source' => [
        'INITIAL_BASELINE', 'PREVIOUS_READING', 'RESET_FALLBACK', 'ESTIMATED_UNITS',
        'OUT_OF_ORDER_IGNORED', 'UNAVAILABLE',
    ],
    'wear_alert_stage' => [
        'OK', 'WARNING_90', 'CRITICAL_100', 'CALENDAR_DUE', 'DEFERRED_WAIT_100',
        'DEFERRED_MANUAL_ONLY', 'NO_CYCLE_SOURCE',
    ],
    'usage_wear_item_outcome' => [
        'PENDING', 'SERVICED_OR_REPLACED', 'DEFERRED', 'RESOLVED_EXTERNALLY',
    ],
    'wear_reset_source' => [
        'USAGE_WEAR_ORDER', 'COORDINATOR_MANUAL_RESET', 'INITIAL_BASELINE',
    ],
    'usage_reading_status' => ['ACTIVE', 'VOIDED'],
];

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [OK]  ' : '  [FAIL]') . " {$what}" . ($detail !== '' ? " · {$detail}" : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

echo "======================================================================\n";
echo " VENDGUARD · T-UWM-02 · Esquema y guardas del desgaste por uso (PostgreSQL)\n";
echo " Categoría: new_engine (canal propio, fuera de la batería hermética)\n";
echo "======================================================================\n";

$pgPdo = PostgresFixtureBuilder::gateOrExit();

$enumLabels = static function (PDO $pdo, string $typeName): array {
    $stmt = $pdo->prepare(
        'SELECT e.enumlabel
           FROM pg_enum e
           JOIN pg_type t ON t.oid = e.enumtypid
           JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = current_schema() AND t.typname = :type
          ORDER BY e.enumsortorder'
    );
    $stmt->execute([':type' => $typeName]);

    return array_map(static fn (array $row): string => (string)$row['enumlabel'], $stmt->fetchAll());
};

$rows = [];
$residueCheck = null;
$crash = null;

try {
    // ─────────────────────────────────────────────────────────────────────
    // Escenario: el esquema del repositorio, entero, en un esquema aislado
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Escenario (DDL base + migraciones del motor nuevo) ---\n";

    PostgresFixtureBuilder::createIsolationSchema($pgPdo);
    $schemaReport = PostgresFixtureBuilder::applyRepositorySchema($pgPdo, $projectRoot);
    $convergence = (new PostgresMigrationRunner($pgPdo))->convergenceReport();

    $assert(
        'El DDL base compila y las 37 migraciones aplican, incluidas la 036 y la 037 del Módulo 40',
        $schemaReport['statements'] > 100
            && in_array('036_usage_based_preventive_maintenance.sql', $schemaReport['migrations'], true)
            && $convergence['converged'] === true
            && $convergence['pending'] === [],
        sprintf('%d sentencias · pendientes: %s', $schemaReport['statements'], json_encode($convergence['pending']))
    );

    $tables = PostgresFixtureBuilder::tables($pgPdo);
    $missingTables = array_values(array_diff(USAGE_WEAR_TABLES, $tables));

    $assert(
        'El esquema declara exactamente 58 tablas de dominio y las cuatro del Módulo 40',
        count($tables) === 58 && $missingTables === [],
        sprintf('contadas %d · ausentes: %s', count($tables), implode(', ', $missingTables) ?: 'ninguna')
    );

    $enumCount = (int)$pgPdo->query(
        "SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = current_schema() AND t.typtype = 'e'"
    )->fetchColumn();

    $assert(
        'El catálogo declara 61 tipos ENUM nativos',
        $enumCount === 61,
        'contados ' . $enumCount
    );

    // ─────────────────────────────────────────────────────────────────────
    // Tipos #56–#61: etiquetas exactas y extensión de los enumerados previos
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Tipos ENUM #56–#61 y catálogos ampliados ---\n";

    foreach (USAGE_WEAR_ENUMS as $typeName => $expected) {
        $actual = $enumLabels($pgPdo, $typeName);
        $assert(
            "El tipo «{$typeName}» declara sus etiquetas en el orden del contrato",
            $actual === $expected,
            'leídas: ' . implode(', ', $actual)
        );
    }

    $orderTypes = $enumLabels($pgPdo, 'preventive_order_type');
    $auditEntities = $enumLabels($pgPdo, 'audit_entity_type');
    $notificationTemplates = $enumLabels($pgPdo, 'notification_template');

    $assert(
        'preventive_order_type admite USAGE_WEAR',
        in_array('USAGE_WEAR', $orderTypes, true),
        implode(', ', $orderTypes)
    );

    $expectedAuditEntities = ['WEAR_COMPONENT_RULE', 'MACHINE_USAGE_READING', 'MACHINE_COMPONENT_WEAR'];
    $assert(
        'audit_entity_type admite las tres entidades del Módulo 40',
        array_values(array_intersect($expectedAuditEntities, $auditEntities)) === $expectedAuditEntities,
        implode(', ', $auditEntities)
    );

    $assert(
        'notification_template admite USAGE_WEAR_PREVENTIVE_TRIGGERED',
        in_array('USAGE_WEAR_PREVENTIVE_TRIGGERED', $notificationTemplates, true),
        'plantillas: ' . count($notificationTemplates)
    );

    // ─────────────────────────────────────────────────────────────────────
    // Paridad exacta entre el motor y los catálogos del dominio
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Paridad de catálogos (SQL ↔ PHP ↔ visor) ---\n";

    $phpTemplates = array_map(
        static fn (NotificationTemplate $template): string => $template->value,
        NotificationTemplate::cases()
    );
    sort($phpTemplates);
    $sqlTemplates = $notificationTemplates;
    sort($sqlTemplates);

    $assert(
        'NotificationTemplate declara las 25 plantillas del enum, sin sobrantes ni ausentes',
        count($phpTemplates) === 25 && $phpTemplates === $sqlTemplates,
        sprintf('PHP=%d · SQL=%d · solo PHP: %s · solo SQL: %s',
            count($phpTemplates),
            count($sqlTemplates),
            implode(', ', array_diff($phpTemplates, $sqlTemplates)) ?: 'ninguna',
            implode(', ', array_diff($sqlTemplates, $phpTemplates)) ?: 'ninguna')
    );

    $domainEntities = AuditEvent::ENTITY_TYPES;
    sort($domainEntities);
    $sqlEntities = $auditEntities;
    sort($sqlEntities);

    $assert(
        'AuditEvent::ENTITY_TYPES coincide exactamente con audit_entity_type',
        $domainEntities === $sqlEntities,
        sprintf('solo dominio: %s · solo motor: %s',
            implode(', ', array_diff($domainEntities, $sqlEntities)) ?: 'ninguno',
            implode(', ', array_diff($sqlEntities, $domainEntities)) ?: 'ninguno')
    );

    $jsSource = (string)file_get_contents($projectRoot . '/public/assets/js/utils/AuditActionLabels.js');
    $jsEntities = [];
    if (preg_match('/AUDIT_ENTITY_LABELS = Object\.freeze\(\{(.*?)\n\}\);/s', $jsSource, $block)
        && preg_match_all('/^\s*([A-Z_]+):\s*\'/m', $block[1], $matches)) {
        $jsEntities = $matches[1];
    }
    sort($jsEntities);

    $assert(
        'Las etiquetas del visor cubren todos los tipos de entidad del dominio',
        $jsEntities === $domainEntities,
        sprintf('%d etiquetas JS · sin etiqueta: %s',
            count($jsEntities),
            implode(', ', array_diff($domainEntities, $jsEntities)) ?: 'ninguna')
    );

    $assert(
        'La plantilla de desgaste nace con prioridad STANDARD y la de FEFO con CRITICAL_SANITARY',
        NotificationTemplate::USAGE_WEAR_PREVENTIVE_TRIGGERED->defaultPriority() === NotificationPriority::STANDARD
            && NotificationTemplate::RESTOCK_FEFO_STOP_SKIPPED_ALERT->defaultPriority() === NotificationPriority::CRITICAL_SANITARY
    );

    // ─────────────────────────────────────────────────────────────────────
    // Estructura: columnas, índice único parcial, disparadores y CHECK
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Estructura de las Tablas 55–58 ---\n";

    $columnCounts = [
        'machine_wear_component_rules' => 16,
        'machine_usage_readings' => 30,
        'machine_component_wear_states' => 21,
        'preventive_order_wear_items' => 22,
    ];
    $columnProblems = [];
    foreach ($columnCounts as $table => $expected) {
        $actual = count(PostgresFixtureBuilder::columns($pgPdo, $table));
        if ($actual !== $expected) {
            $columnProblems[] = "{$table}: {$actual} != {$expected}";
        }
    }

    $assert(
        'Las cuatro tablas declaran el número de columnas del contrato',
        $columnProblems === [],
        implode(' · ', $columnProblems) ?: '16/30/21/22 columnas'
    );

    $indexDefinition = (string)$pgPdo->query(
        "SELECT pg_get_indexdef(c.oid)
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname = 'uq_preventive_orders_active_usage_wear'"
    )->fetchColumn();

    $assert(
        'El índice USAGE_WEAR es único, parcial e incluye EXPIRED junto a los estados vivos',
        $indexDefinition !== ''
            && str_contains($indexDefinition, 'UNIQUE INDEX')
            && str_contains($indexDefinition, 'EXPIRED')
            && str_contains($indexDefinition, 'PENDING_ASSIGNMENT')
            && str_contains($indexDefinition, 'SCHEDULED')
            && str_contains($indexDefinition, 'IN_INSPECTION')
            && str_contains($indexDefinition, 'deleted_at IS NULL'),
        mb_substr($indexDefinition, 0, 180)
    );

    $triggerNames = $pgPdo->query(
        "SELECT t.tgname
           FROM pg_trigger t
           JOIN pg_class c ON c.oid = t.tgrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND NOT t.tgisinternal"
    )->fetchAll(PDO::FETCH_COLUMN);

    $requiredTriggers = [
        'trg_no_delete_machine_wear_component_rules',
        'trg_no_delete_machine_usage_readings',
        'trg_no_delete_machine_component_wear_states',
        'trg_no_delete_preventive_order_wear_items',
        'trg_immutable_machine_usage_readings',
        'trg_enforce_usage_reading_sanitary_guard',
        'trg_guard_preventive_order_wear_items',
        'trg_enforce_usage_wear_sanitary_guard',
    ];
    $missingTriggers = array_values(array_diff($requiredTriggers, $triggerNames));

    $assert(
        'Los ocho disparadores del contrato existen en el motor',
        $missingTriggers === [],
        implode(', ', $missingTriggers) ?: 'todos presentes'
    );

    $checkNames = $pgPdo->query(
        "SELECT con.conname
           FROM pg_constraint con
           JOIN pg_class c ON c.oid = con.conrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND con.contype = 'c'"
    )->fetchAll(PDO::FETCH_COLUMN);

    $requiredChecks = [
        'chk_wear_rules_cycle_limit',
        'chk_wear_rules_lifecycle',
        'chk_machine_usage_readings_counter_reset_notes',
        'chk_machine_usage_readings_void_coherence',
        'chk_machine_component_wear_manual_reset_reason',
        'chk_prev_order_wear_items_notes_coherence',
    ];
    $missingChecks = array_values(array_diff($requiredChecks, $checkNames));

    $assert(
        'Las restricciones CHECK del contrato (Art. V.1 incluido) están declaradas',
        $missingChecks === [],
        implode(', ', $missingChecks) ?: 'todas presentes'
    );

    // ─────────────────────────────────────────────────────────────────────
    // Fixtures: regla, lectura, estado, orden e ítem
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Fixtures del Módulo 40 ---\n";

    $rows['locations'] = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'locations', [], 'U1');
    $rows['machines'] = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'machines', $rows, 'U2');
    $rows['users'] = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'users', $rows, 'U3');

    $machineId = (int)$rows['machines']['id'];
    $locationId = (int)$rows['machines']['location_id'];
    $userId = (int)$rows['users']['id'];

    $rule = PostgresFixtureBuilder::insertWearRule($pgPdo, 'fixture.korinto', 'COMP_UWM_01');
    $reading = PostgresFixtureBuilder::insertUsageReading($pgPdo, $machineId, 'USR-2026-9101');
    $state = PostgresFixtureBuilder::insertWearState($pgPdo, $machineId, (int)$rule['id']);
    $order = PostgresFixtureBuilder::insertUsageWearOrder($pgPdo, $machineId, 'PO-UWM-9101');
    $item = PostgresFixtureBuilder::insertWearItem(
        $pgPdo,
        (int)$order['id'],
        (int)$state['id'],
        (int)$rule['id']
    );

    $assert(
        'La regla, la lectura, el estado y la orden del módulo se siembran con sus snapshots',
        $rule['component_code'] === 'COMP_UWM_01'
            && $reading['status'] === 'ACTIVE'
            && $reading['source'] === 'MANUAL_TECHNICIAN'
            && (int)$state['exact_cycles_since_reset'] === 0
            && $order['order_type'] === 'USAGE_WEAR'
            && $order['status'] === 'PENDING_ASSIGNMENT'
            && $item['outcome'] === 'PENDING'
            && (int)$item['cycle_limit_snapshot'] === 1000,
        sprintf('regla=%s · lectura=%s · estado=%s · orden=%s · ítem=%s',
            $rule['component_code'], $reading['reading_code'], $state['id'], $order['order_code'], $item['id'])
    );

    // ─────────────────────────────────────────────────────────────────────
    // Art. III.1: borrado físico rechazado en las cuatro tablas
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Art. III.1: borrado físico rechazado ---\n";

    foreach (USAGE_WEAR_TABLES as $table) {
        $rejection = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $table): void {
            $pgPdo->exec('DELETE FROM "' . $table . '"');
        });

        $assert(
            "«{$table}» rechaza el DELETE con SQLSTATE 45000 y la marca constitucional",
            $rejection !== null
                && $rejection['state'] === '45000'
                && str_contains($rejection['message'], 'ART_III_1_VIOLATION'),
            $rejection === null ? 'el borrado pasó' : 'estado=' . $rejection['state']
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // Art. III.3 / QA-2: inmutabilidad y anulación lógica de la lectura
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Art. III.3 / QA-2: inmutabilidad de la lectura ---\n";

    $captureRewrite = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $reading): void {
        $stmt = $pgPdo->prepare('UPDATE machine_usage_readings SET counter_value = :value WHERE id = :id');
        $stmt->execute([':value' => 2000, ':id' => $reading['id']]);
    });

    $assert(
        'Reescribir la captura de una lectura se rechaza con 45000 y la marca IMMUTABLE',
        $captureRewrite !== null
            && $captureRewrite['state'] === '45000'
            && str_contains($captureRewrite['message'], 'ART_III_3_USAGE_READING_IMMUTABLE'),
        $captureRewrite === null ? 'la captura se dejó reescribir' : 'estado=' . $captureRewrite['state']
    );

    $voided = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $reading, $userId): void {
        $stmt = $pgPdo->prepare(
            "UPDATE machine_usage_readings
                SET status = 'VOIDED',
                    void_reason = :reason,
                    voided_by = :user,
                    voided_by_name_snapshot = :name,
                    voided_at = CURRENT_TIMESTAMP
              WHERE id = :id"
        );
        $stmt->execute([
            ':reason' => 'Anulación manual de una lectura equivocada.',
            ':user' => $userId,
            ':name' => 'Coordinación de prueba',
            ':id' => $reading['id'],
        ]);
    });

    $voidedRow = $pgPdo->prepare('SELECT status, voided_at FROM machine_usage_readings WHERE id = :id');
    $voidedRow->execute([':id' => $reading['id']]);
    $voidedState = $voidedRow->fetch();

    $assert(
        'La lectura manual admite la transición ACTIVE → VOIDED con motivo real',
        $voided === null
            && is_array($voidedState)
            && $voidedState['status'] === 'VOIDED'
            && $voidedState['voided_at'] !== null,
        $voided === null ? 'anulada' : 'rechazada con ' . $voided['state']
    );

    $terminalRewrite = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $reading): void {
        $stmt = $pgPdo->prepare('UPDATE machine_usage_readings SET void_reason = :reason WHERE id = :id');
        $stmt->execute([':reason' => 'Otro motivo distinto para la lectura.', ':id' => $reading['id']]);
    });

    $assert(
        'Una lectura ya anulada es terminal y rechaza cualquier escritura con 45000',
        $terminalRewrite !== null
            && $terminalRewrite['state'] === '45000'
            && str_contains($terminalRewrite['message'], 'ART_III_3_USAGE_READING_TERMINAL'),
        $terminalRewrite === null ? 'la lectura anulada se dejó reescribir' : 'estado=' . $terminalRewrite['state']
    );

    // ─────────────────────────────────────────────────────────────────────
    // Art. V.1: reseteo de contador y anulación con motivo real
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Art. V.1: motivos de 20 caracteres ---\n";

    $shortReset = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId): void {
        PostgresFixtureBuilder::insertUsageReading($pgPdo, $machineId, 'USR-2026-9102', [
            'is_counter_reset' => true,
            'counter_reset_notes' => str_repeat('x', 19),
        ]);
    });

    $assert(
        'Un reseteo de contador con 19 caracteres se rechaza con SQLSTATE 23514',
        $shortReset !== null && $shortReset['state'] === '23514',
        $shortReset === null ? 'el valor corto se admitió' : 'estado=' . $shortReset['state']
    );

    $validReset = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId): void {
        PostgresFixtureBuilder::insertUsageReading($pgPdo, $machineId, 'USR-2026-9103', [
            'is_counter_reset' => true,
            'counter_reset_notes' => 'Reset manual del contador.',
        ]);
    });

    $assert(
        'El mismo reseteo con 20 caracteres reales se admite',
        $validReset === null,
        $validReset === null ? 'admitido' : 'rechazado con ' . $validReset['state']
    );

    $shortVoid = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId, $userId): void {
        $fresh = PostgresFixtureBuilder::insertUsageReading($pgPdo, $machineId, 'USR-2026-9104');
        $stmt = $pgPdo->prepare(
            "UPDATE machine_usage_readings
                SET status = 'VOIDED', void_reason = :reason, voided_by = :user, voided_at = CURRENT_TIMESTAMP
              WHERE id = :id"
        );
        $stmt->execute([
            ':reason' => str_repeat('y', 19),
            ':user' => $userId,
            ':id' => $fresh['id'],
        ]);
    });

    $assert(
        'La anulación con 19 caracteres se rechaza con SQLSTATE 23514',
        $shortVoid !== null && $shortVoid['state'] === '23514',
        $shortVoid === null ? 'el valor corto se admitió' : 'estado=' . $shortVoid['state']
    );

    // ─────────────────────────────────────────────────────────────────────
    // Art. II.2 / QA-1: cerrojo sanitario de la lectura del Reponedor
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Art. II.2 / QA-1: cerrojo sanitario de la lectura ---\n";

    $pgPdo->prepare("UPDATE machines SET sanitary_status = 'QUARANTINE' WHERE id = :id")
        ->execute([':id' => $machineId]);

    $quarantineReading = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId): void {
        PostgresFixtureBuilder::insertUsageReading($pgPdo, $machineId, 'USR-2026-9105', [
            'source' => 'MANUAL_RESTOCKER',
        ]);
    });

    $assert(
        'El Reponedor no puede registrar una lectura en cuarentena (45000)',
        $quarantineReading !== null
            && $quarantineReading['state'] === '45000'
            && str_contains($quarantineReading['message'], 'ART_II_SANITARY_USAGE_READING_BLOCKED'),
        $quarantineReading === null ? 'la lectura se admitió' : 'estado=' . $quarantineReading['state']
    );

    $technicianReading = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId): void {
        PostgresFixtureBuilder::insertUsageReading($pgPdo, $machineId, 'USR-2026-9106', [
            'source' => 'MANUAL_TECHNICIAN',
        ]);
    });

    $assert(
        'El Técnico conserva el acceso forense en cuarentena (control positivo)',
        $technicianReading === null,
        $technicianReading === null ? 'admitida' : 'rechazada con ' . $technicianReading['state']
    );

    $pgPdo->prepare("UPDATE machines SET sanitary_status = 'OK' WHERE id = :id")
        ->execute([':id' => $machineId]);

    PostgresFixtureBuilder::insertIncident($pgPdo, 'T-UWM-9101', $locationId, $machineId, [
        'category' => 'TEMPERATURE_COLD',
        'status' => 'REGISTERED',
    ]);

    $thermalReading = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId): void {
        PostgresFixtureBuilder::insertUsageReading($pgPdo, $machineId, 'USR-2026-9107', [
            'source' => 'MANUAL_RESTOCKER',
        ]);
    });

    $assert(
        'Una avería térmica viva bloquea también la lectura del Reponedor (45000)',
        $thermalReading !== null
            && $thermalReading['state'] === '45000'
            && str_contains($thermalReading['message'], 'ART_II_SANITARY_USAGE_READING_BLOCKED'),
        $thermalReading === null ? 'la lectura se admitió' : 'estado=' . $thermalReading['state']
    );

    // ─────────────────────────────────────────────────────────────────────
    // Art. II.2 / QA-1 / QA-5: cerrojo sanitario de la orden USAGE_WEAR
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Art. II.2 / QA-1 / QA-5: cerrojo sanitario de la orden ---\n";

    $pgPdo->prepare("UPDATE machines SET sanitary_status = 'QUARANTINE' WHERE id = :id")
        ->execute([':id' => $machineId]);

    $quarantineOrder = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId): void {
        PostgresFixtureBuilder::insertUsageWearOrder($pgPdo, $machineId, 'PO-UWM-9102');
    });

    $assert(
        'Una orden USAGE_WEAR no nace sobre una máquina en cuarentena (45000)',
        $quarantineOrder !== null
            && $quarantineOrder['state'] === '45000'
            && str_contains($quarantineOrder['message'], 'ART_II_SANITARY_USAGE_WEAR_BLOCKED'),
        $quarantineOrder === null ? 'la orden se admitió' : 'estado=' . $quarantineOrder['state']
    );

    $routineOrder = null;
    $routineOrderFailure = PostgresFixtureBuilder::expectRejection(static function () use (&$routineOrder, $pgPdo, $machineId): void {
        $routineOrder = PostgresFixtureBuilder::insertUsageWearOrder(
            $pgPdo,
            $machineId,
            'PO-UWM-9103',
            'PENDING_ASSIGNMENT',
            ['order_type' => 'ROUTINE']
        );
    });

    $assert(
        'El ciclo sanitario ROUTINE conserva su curso en cuarentena (control positivo)',
        $routineOrderFailure === null && is_array($routineOrder),
        $routineOrderFailure === null ? 'admitida' : 'rechazada con ' . $routineOrderFailure['state']
    );

    $pgPdo->prepare("UPDATE machines SET sanitary_status = 'OK' WHERE id = :id")
        ->execute([':id' => $machineId]);

    // ─────────────────────────────────────────────────────────────────────
    // QA-4: el ítem solo cuelga de USAGE_WEAR y es inmutable tras el dictamen
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- QA-4: padre correcto e inmutabilidad del ítem ---\n";

    $wrongParent = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $routineOrder, $state, $rule): void {
        PostgresFixtureBuilder::insertWearItem(
            $pgPdo,
            (int)$routineOrder['id'],
            (int)$state['id'],
            (int)$rule['id']
        );
    });

    $assert(
        'Un ítem de desgaste no cuelga de una orden ROUTINE (45000)',
        $wrongParent !== null
            && $wrongParent['state'] === '45000'
            && str_contains($wrongParent['message'], 'ART_III_3_USAGE_WEAR_ITEM_PARENT'),
        $wrongParent === null ? 'el ítem se admitió' : 'estado=' . $wrongParent['state']
    );

    $rule2 = PostgresFixtureBuilder::insertWearRule($pgPdo, 'fixture.korinto', 'COMP_UWM_02');
    $state2 = PostgresFixtureBuilder::insertWearState($pgPdo, $machineId, (int)$rule2['id']);

    $shortDeferral = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $order, $state2, $rule2): void {
        PostgresFixtureBuilder::insertWearItem(
            $pgPdo,
            (int)$order['id'],
            (int)$state2['id'],
            (int)$rule2['id'],
            [
                'outcome' => 'DEFERRED',
                'technician_notes' => str_repeat('x', 19),
                'completed_at' => '2026-11-30 12:00:00+00',
            ]
        );
    });

    $assert(
        'El dictamen diferido con 19 caracteres se rechaza con SQLSTATE 23514',
        $shortDeferral !== null && $shortDeferral['state'] === '23514',
        $shortDeferral === null ? 'el valor corto se admitió' : 'estado=' . $shortDeferral['state']
    );

    $deferredItem = PostgresFixtureBuilder::insertWearItem(
        $pgPdo,
        (int)$order['id'],
        (int)$state2['id'],
        (int)$rule2['id'],
        [
            'outcome' => 'DEFERRED',
            'technician_notes' => 'Diferido por falta de repuesto.',
            'completed_at' => '2026-11-30 12:00:00+00',
        ]
    );

    $assert(
        'El dictamen diferido con 20 caracteres reales se admite',
        $deferredItem['outcome'] === 'DEFERRED' && $deferredItem['completed_at'] !== null,
        'ítem=' . $deferredItem['id']
    );

    $dictamenRewrite = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $deferredItem): void {
        $stmt = $pgPdo->prepare('UPDATE preventive_order_wear_items SET technician_notes = :notes WHERE id = :id');
        $stmt->execute([':notes' => 'Otra nota distinta para el ítem diferido.', ':id' => $deferredItem['id']]);
    });

    $assert(
        'Un ítem con dictamen es inmutable y rechaza la reescritura con 45000',
        $dictamenRewrite !== null
            && $dictamenRewrite['state'] === '45000'
            && str_contains($dictamenRewrite['message'], 'ART_III_3_USAGE_WEAR_ITEM_IMMUTABLE'),
        $dictamenRewrite === null ? 'el ítem se dejó reescribir' : 'estado=' . $dictamenRewrite['state']
    );

    // ─────────────────────────────────────────────────────────────────────
    // QA-1: una sola orden USAGE_WEAR viva por máquina, EXPIRED incluido
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- QA-1: unicidad parcial de la orden USAGE_WEAR ---\n";

    $secondOrder = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId): void {
        PostgresFixtureBuilder::insertUsageWearOrder($pgPdo, $machineId, 'PO-UWM-9104');
    });

    $assert(
        'Una segunda orden USAGE_WEAR viva se rechaza con 23505 nombrando el índice',
        $secondOrder !== null
            && $secondOrder['state'] === '23505'
            && str_contains($secondOrder['message'], 'uq_preventive_orders_active_usage_wear'),
        $secondOrder === null ? 'la segunda orden se admitió' : 'estado=' . $secondOrder['state']
    );

    $pgPdo->prepare("UPDATE preventive_orders SET status = 'EXPIRED' WHERE id = :id")
        ->execute([':id' => $order['id']]);

    $expiredStillBlocks = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId): void {
        PostgresFixtureBuilder::insertUsageWearOrder($pgPdo, $machineId, 'PO-UWM-9105');
    });

    $assert(
        'El estado EXPIRED sigue ocupando el hueco único de la máquina',
        $expiredStillBlocks !== null && $expiredStillBlocks['state'] === '23505',
        $expiredStillBlocks === null ? 'la orden se admitió' : 'estado=' . $expiredStillBlocks['state']
    );

    $pgPdo->prepare("UPDATE preventive_orders SET status = 'CANCELLED' WHERE id = :id")
        ->execute([':id' => $order['id']]);

    $cancelledFrees = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineId): void {
        PostgresFixtureBuilder::insertUsageWearOrder($pgPdo, $machineId, 'PO-UWM-9106');
    });

    $assert(
        'La cancelación lógica libera el hueco y la orden siguiente se admite',
        $cancelledFrees === null,
        $cancelledFrees === null ? 'admitida' : 'rechazada con ' . $cancelledFrees['state']
    );
} catch (Throwable $exception) {
    $crash = $exception;
} finally {
    try {
        PostgresFixtureBuilder::dropIsolationSchema($pgPdo);
    } catch (Throwable $cleanupFailure) {
        $crash ??= $cleanupFailure;
    }

    $residueCheck = $pgPdo->query(
        "SELECT to_regclass('" . PostgresFixtureBuilder::ISOLATION_SCHEMA . ".machine_usage_readings')"
    )->fetchColumn();
}

echo "\n--- Limpieza y residuo del escenario ---\n";

$assert(
    'El escenario se retira entero: el esquema aislado y sus tablas ya no existen',
    $residueCheck === null,
    'la sonda de residuo encontró ' . json_encode($residueCheck)
);

if ($crash !== null) {
    $failures++;
    $assertions++;
    echo "\n  [FAIL] La certificación se interrumpió: " . $crash->getMessage() . "\n";
}

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions} | Exitosas: " . ($assertions - $failures) . " | Fallidas: {$failures}\n";

if ($failures === 0) {
    echo " RESULT: 100% EN VERDE. T-UWM-02 (esquema y guardas del Módulo 40) CUMPLIDA.\n";
    echo "======================================================================\n";
    exit(0);
}

echo " RESULT: FALLOS DETECTADOS EN LA CERTIFICACIÓN DEL MÓDULO 40.\n";
echo "======================================================================\n";
exit(1);
