<?php

declare(strict_types=1);

/**
 * PostgresBatchRecallSchemaTest · T-BRC-02
 *
 * Certifica sobre el **motor nuevo** el contrato del Módulo 41 (alerta y retirada
 * sanitaria transversal de lotes): los seis tipos `ENUM` #62–#67, las Tablas
 * 59–61, sus guardas constitucionales, las extensiones de `audit_entity_type`,
 * `notification_template` y `chk_spoilage_records_origin`, el bloqueo de lote en
 * M33/M34 y la paridad de catálogos con PHP y el visor.
 *
 * QUÉ SE CERTIFICA, Y POR QUÉ ASÍ
 *
 *   1. **Inventario exacto.** El esquema converge a 61 tablas de dominio y 67
 *      tipos `ENUM`; las tres tablas nuevas existen con sus columnas declaradas.
 *   2. **Catálogos.** Las etiquetas de los seis tipos son exactas; el enum de
 *      auditoría y el de plantillas admiten los valores del módulo y coinciden
 *      uno a uno con `AuditEvent` y `NotificationTemplate`; el visor etiqueta
 *      las tres entidades nuevas.
 *   3. **Art. III.1 y Art. III.3.** `prevent_hard_delete()` rechaza el borrado
 *      físico en las tres tablas; la campaña congela su identidad y no sale de un
 *      estado terminal; el objetivo en máquina admite **solo** el ajuste contable
 *      `QA-4` cuando ya está resuelto; el objetivo en furgoneta no muta después
 *      de resolverse.
 *   4. **Art. II / QA-5.** La carga de un lote retirado se rechaza en la visita
 *      in situ, en la línea de carga M33 y en el incremento del stock de
 *      furgoneta; la baja lógica y la puesta a cero de la retirada sí pasan.
 *   5. **Art. V.1 y Art. V.4.** El motivo de campaña exige 20 caracteres reales;
 *      el Informe a sede no nombra lote, proveedor, motivo interno ni importes.
 *
 * CATEGORÍA: `new_engine`
 *   Exige un PostgreSQL disponible. Sin `PG_TEST_DSN` no se omite en silencio:
 *   lo dice y sale con código 2.
 *
 * LIMPIEZA: el escenario vive en su propio esquema y se borra con `CASCADE` al
 * terminar, incluso si una aserción falla.
 *
 * Uso:
 *   source deploy/local/postgres/.env.docker-tls && php tests/integration/PostgresBatchRecallSchemaTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';
require_once __DIR__ . '/../../src/Core/Domain/Model/AuditEvent.php';
require_once __DIR__ . '/../../src/Core/Domain/ValueObject/NotificationTemplate.php';
require_once __DIR__ . '/../../src/Infrastructure/Notification/Template/NotificationMessageRenderer.php';

use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\ValueObject\NotificationTemplate;
use VendGuard\Infrastructure\Database\PostgresMigrationRunner;
use VendGuard\Infrastructure\Notification\Template\NotificationMessageRenderer;

/** Marca de categoría: `run_all.php` la lee para no confundir esta suite con la batería hermética. */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

/** Las tres tablas que añade la migración 038. */
const BATCH_RECALL_TABLES = [
    'batch_recall_campaigns',
    'batch_recall_machine_targets',
    'batch_recall_van_targets',
];

/** Los seis tipos nativos #62–#67 con sus etiquetas en orden de declaración. */
const BATCH_RECALL_ENUMS = [
    'batch_recall_campaign_status' => ['ACTIVE', 'CLOSED', 'CANCELLED'],
    'batch_recall_target_origin' => ['DIRECT_LIVE_SLOT', 'MIXED_RECENT_LOAD'],
    'batch_recall_machine_target_status' => ['PENDING', 'RESOLVED', 'RELEASED_ON_CANCEL'],
    'batch_recall_van_target_type' => ['VAN_STOCK', 'LOADING_ORDER_ITEM'],
    'batch_recall_van_target_status' => ['PENDING', 'RESOLVED', 'RELEASED_ON_CANCEL'],
    'batch_recall_disposal_method' => [
        'ON_SITE_ORGANIC_SEALED',
        'RETURN_TO_CENTRAL_BIOHAZARD',
        'AUTHORIZED_WASTE_MANAGER',
        'NOT_APPLICABLE_EMPTY',
        'ORDER_LINE_BLOCKED_CANCELLED',
    ],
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
echo " VENDGUARD · T-BRC-02 · Esquema y guardas de la retirada sanitaria de lotes\n";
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

$constraintDefinition = static function (PDO $pdo, string $table, string $constraint): string {
    $stmt = $pdo->prepare(
        "SELECT pg_get_constraintdef(con.oid)
           FROM pg_constraint con
           JOIN pg_class c ON c.oid = con.conrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname = :table AND con.conname = :constraint"
    );
    $stmt->execute([':table' => $table, ':constraint' => $constraint]);

    return (string)$stmt->fetchColumn();
};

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
        'El DDL base compila y las 38 migraciones aplican, incluida la 038',
        $schemaReport['statements'] > 100
            && in_array('038_haccp_batch_recall_quarantine.sql', $schemaReport['migrations'], true)
            && $convergence['converged'] === true
            && $convergence['pending'] === [],
        sprintf('%d sentencias · pendientes: %s', $schemaReport['statements'], json_encode($convergence['pending']))
    );

    $tables = PostgresFixtureBuilder::tables($pgPdo);
    $missingTables = array_values(array_diff(BATCH_RECALL_TABLES, $tables));

    $assert(
        'El esquema declara exactamente 61 tablas de dominio y las tres del Módulo 41',
        count($tables) === 61 && $missingTables === [],
        sprintf('contadas %d · ausentes: %s', count($tables), implode(', ', $missingTables) ?: 'ninguna')
    );

    $enumCount = (int)$pgPdo->query(
        "SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = current_schema() AND t.typtype = 'e'"
    )->fetchColumn();

    $assert('El catálogo declara 67 tipos ENUM nativos', $enumCount === 67, 'contados ' . $enumCount);

    // ─────────────────────────────────────────────────────────────────────
    // Tipos #62–#67 y extensiones de los enumerados previos
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Tipos ENUM #62–#67 y catálogos ampliados ---\n";

    foreach (BATCH_RECALL_ENUMS as $typeName => $expected) {
        $actual = $enumLabels($pgPdo, $typeName);
        $assert(
            "El tipo «{$typeName}» declara sus etiquetas en el orden del contrato",
            $actual === $expected,
            'leídas: ' . implode(', ', $actual)
        );
    }

    $auditEntities = $enumLabels($pgPdo, 'audit_entity_type');
    $notificationTemplates = $enumLabels($pgPdo, 'notification_template');

    $expectedAuditEntities = ['BATCH_RECALL_CAMPAIGN', 'BATCH_RECALL_MACHINE_TARGET', 'BATCH_RECALL_VAN_TARGET'];
    $assert(
        'audit_entity_type admite las tres entidades del Módulo 41',
        array_values(array_intersect($expectedAuditEntities, $auditEntities)) === $expectedAuditEntities,
        'entidades: ' . count($auditEntities)
    );

    $expectedTemplates = ['BATCH_RECALL_INTERNAL_ALERT', 'BATCH_RECALL_SITE_QUARANTINE_NOTICE'];
    $assert(
        'notification_template admite las dos plantillas del Módulo 41',
        array_values(array_intersect($expectedTemplates, $notificationTemplates)) === $expectedTemplates,
        'plantillas: ' . count($notificationTemplates)
    );

    $phpTemplates = array_map(
        static fn (NotificationTemplate $template): string => $template->value,
        NotificationTemplate::cases()
    );
    sort($phpTemplates);
    $sqlTemplates = $notificationTemplates;
    sort($sqlTemplates);

    $assert(
        'NotificationTemplate declara las 27 plantillas del enum, sin sobrantes ni ausentes',
        count($phpTemplates) === 27 && $phpTemplates === $sqlTemplates,
        sprintf(
            'PHP=%d · SQL=%d · solo PHP: %s · solo SQL: %s',
            count($phpTemplates),
            count($sqlTemplates),
            implode(', ', array_diff($phpTemplates, $sqlTemplates)) ?: 'ninguna',
            implode(', ', array_diff($sqlTemplates, $phpTemplates)) ?: 'ninguna'
        )
    );

    $domainEntities = AuditEvent::ENTITY_TYPES;
    sort($domainEntities);
    $sqlEntities = $auditEntities;
    sort($sqlEntities);

    $assert(
        'AuditEvent::ENTITY_TYPES coincide exactamente con audit_entity_type',
        $domainEntities === $sqlEntities,
        sprintf(
            'solo dominio: %s · solo motor: %s',
            implode(', ', array_diff($domainEntities, $sqlEntities)) ?: 'ninguno',
            implode(', ', array_diff($sqlEntities, $domainEntities)) ?: 'ninguno'
        )
    );

    $jsSource = (string)file_get_contents($projectRoot . '/public/assets/js/utils/AuditActionLabels.js');
    $missingJsLabels = [];
    foreach ($expectedAuditEntities as $entity) {
        if (!str_contains($jsSource, $entity . ':')) {
            $missingJsLabels[] = $entity;
        }
    }
    $assert(
        'Las etiquetas del visor cubren las tres entidades nuevas',
        $missingJsLabels === [],
        'sin etiqueta: ' . (implode(', ', $missingJsLabels) ?: 'ninguna')
    );

    $originDefinition = $constraintDefinition($pgPdo, 'sanitary_spoilage_records', 'chk_spoilage_records_origin');
    $assert(
        'chk_spoilage_records_origin admite el origen BATCH_RECALL y conserva los tres previos',
        str_contains($originDefinition, 'BATCH_RECALL')
            && str_contains($originDefinition, 'BIOLOGICAL_CLOCK_4H')
            && str_contains($originDefinition, 'PREVENTIVE_NON_CONFORMITY')
            && str_contains($originDefinition, 'MANUAL_SANITARY_LOCK'),
        mb_substr($originDefinition, 0, 160)
    );

    // ─────────────────────────────────────────────────────────────────────
    // Estructura: columnas, índices y disparadores
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Estructura de las Tablas 59–61 ---\n";

    $columnCounts = [
        'batch_recall_campaigns' => 20,
        'batch_recall_machine_targets' => 19,
        'batch_recall_van_targets' => 23,
    ];
    $columnProblems = [];
    foreach ($columnCounts as $table => $expected) {
        $actual = count(PostgresFixtureBuilder::columns($pgPdo, $table));
        if ($actual !== $expected) {
            $columnProblems[] = "{$table}: {$actual} != {$expected}";
        }
    }
    $assert(
        'Las tres tablas declaran el número de columnas del contrato',
        $columnProblems === [],
        implode(' · ', $columnProblems) ?: '20/19/23 columnas'
    );

    $indexNames = $pgPdo->query(
        "SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()"
    )->fetchAll(PDO::FETCH_COLUMN);
    $requiredIndexes = [
        'uq_batch_recall_active_product_batch',
        'idx_batch_recall_blocking_lookup',
        'uq_batch_recall_machine_target_pair',
        'uq_batch_recall_van_target_stock',
        'uq_batch_recall_van_target_order_item',
        'idx_machine_restock_visit_items_slot_batch',
    ];
    $missingIndexes = array_values(array_diff($requiredIndexes, $indexNames));
    $assert(
        'Los seis índices del contrato (únicos parciales y de radar) existen',
        $missingIndexes === [],
        'faltan: ' . (implode(', ', $missingIndexes) ?: 'ninguno')
    );

    $activeIndexDefinition = (string)$pgPdo->query(
        "SELECT indexdef FROM pg_indexes
          WHERE schemaname = current_schema() AND indexname = 'uq_batch_recall_active_product_batch'"
    )->fetchColumn();
    $assert(
        'uq_batch_recall_active_product_batch es único y parcial sobre status ACTIVE',
        str_contains($activeIndexDefinition, 'UNIQUE INDEX') && str_contains($activeIndexDefinition, "status = 'ACTIVE'"),
        mb_substr($activeIndexDefinition, 0, 160)
    );

    $triggerNames = $pgPdo->query(
        "SELECT t.tgname
           FROM pg_trigger t
           JOIN pg_class c ON c.oid = t.tgrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND NOT t.tgisinternal"
    )->fetchAll(PDO::FETCH_COLUMN);
    $requiredTriggers = [
        'trg_no_delete_batch_recall_campaigns',
        'trg_no_delete_batch_recall_machine_targets',
        'trg_no_delete_batch_recall_van_targets',
        'trg_immutable_batch_recall_campaigns',
        'trg_immutable_batch_recall_machine_targets',
        'trg_immutable_batch_recall_van_targets',
        'trg_enforce_no_recalled_batch_in_restock_visit',
        'trg_enforce_no_recalled_batch_in_loading_order_item',
        'trg_enforce_no_recalled_batch_in_loading_order',
        'trg_enforce_no_recalled_batch_increase_in_van',
    ];
    $missingTriggers = array_values(array_diff($requiredTriggers, $triggerNames));
    $assert(
        'Los diez disparadores del contrato existen en el motor',
        $missingTriggers === [],
        'faltan: ' . (implode(', ', $missingTriggers) ?: 'ninguno')
    );

    // ─────────────────────────────────────────────────────────────────────
    // Escenario vivo: producto, máquina, furgoneta, orden y visita
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Escenario vivo del módulo ---\n";

    $recallBatch = 'L-RECALL-0001';
    $healthyBatch = 'L-SANO-0001';

    $location = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'locations', [], '41');
    $coordinator = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'users', [], '41');
    $restocker1 = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'users', [], '42');
    $restocker2 = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'users', [], '43');
    $productA = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'vending_products', [], '41');
    $productB = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'vending_products', [], '42', ['sku' => 'PROD_FIXTURE_M41B']);
    $machine1 = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'machines', ['locations' => $location], '41');
    $machine2 = PostgresFixtureBuilder::insertMinimumRow($pgPdo, 'machines', ['locations' => $location], '42');
    $slot = PostgresFixtureBuilder::insertMinimumRow(
        $pgPdo,
        'machine_planogram_slots',
        ['machines' => $machine1, 'vending_products' => $productA],
        '41'
    );
    $order1 = PostgresFixtureBuilder::insertMinimumRow(
        $pgPdo,
        'product_loading_orders',
        ['users' => $restocker1],
        '41',
        ['order_code' => 'PLO-2026-9101']
    );
    $order2 = PostgresFixtureBuilder::insertMinimumRow(
        $pgPdo,
        'product_loading_orders',
        ['users' => $restocker2],
        '42',
        ['order_code' => 'PLO-2026-9102']
    );
    $visit = PostgresFixtureBuilder::insertMinimumRow(
        $pgPdo,
        'machine_restock_visits',
        ['machines' => $machine1, 'users' => $restocker1],
        '41'
    );

    $insertOrderItem = static function (PDO $pdo, int $orderId, int $productId, int $requested, string $batch) : int {
        $stmt = $pdo->prepare(
            'INSERT INTO product_loading_order_items (order_id, product_id, requested_qty, batch_code, is_active)
             VALUES (:order, :product, :qty, :batch, TRUE) RETURNING id'
        );
        $stmt->execute([':order' => $orderId, ':product' => $productId, ':qty' => $requested, ':batch' => $batch]);

        return (int)$stmt->fetchColumn();
    };

    $recalledItemId = $insertOrderItem($pgPdo, (int)$order1['id'], (int)$productA['id'], 4, $recallBatch);
    $insertOrderItem($pgPdo, (int)$order1['id'], (int)$productB['id'], 2, $healthyBatch);

    $vanStockStmt = $pgPdo->prepare(
        'INSERT INTO restocker_van_product_stocks (restocker_id, product_id, batch_code, quantity_available)
         VALUES (:restocker, :product, :batch, 5) RETURNING id'
    );
    $vanStockStmt->execute([':restocker' => $restocker1['id'], ':product' => $productA['id'], ':batch' => $recallBatch]);
    $vanStockId = (int)$vanStockStmt->fetchColumn();

    $spoilage = PostgresFixtureBuilder::insertMinimumRow(
        $pgPdo,
        'sanitary_spoilage_records',
        ['machines' => $machine1, 'users' => $coordinator],
        '41'
    );

    $assert(
        'El escenario siembra las filas base sin cuarentenas ni campañas',
        $machine1['sanitary_status'] === 'OK'
            && (int)$vanStockId > 0
            && (int)$spoilage['id'] > 0
            && (int)$slot['id'] > 0,
        'máquina=' . $machine1['sanitary_status'] . ' · van_stock=' . $vanStockId
    );

    // ─────────────────────────────────────────────────────────────────────
    // Campaña: activación, unicidad parcial y Art. V.1
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Campaña: activación y unicidad parcial ---\n";

    $campaign = PostgresFixtureBuilder::insertBatchRecallCampaign(
        $pgPdo,
        (int)$productA['id'],
        (int)$coordinator['id'],
        $recallBatch,
        'RET-2026-9001'
    );

    $assert(
        'La campaña nace ACTIVE y congela el coste unitario del producto',
        $campaign['status'] === 'ACTIVE'
            && (float)$campaign['unit_cost_snapshot_eur'] === 2.50
            && $campaign['batch_code'] === $recallBatch,
        'estado=' . $campaign['status'] . ' · coste=' . $campaign['unit_cost_snapshot_eur']
    );

    $machineTarget = PostgresFixtureBuilder::insertBatchRecallMachineTarget(
        $pgPdo,
        $campaign,
        $machine1,
        $location,
        ['detected_slot_codes_json' => json_encode([(string)$slot['slot_code']]), 'estimated_affected_units' => 4]
    );
    $vanTarget = PostgresFixtureBuilder::insertBatchRecallVanTarget(
        $pgPdo,
        $campaign,
        $restocker1,
        ['van_stock_id' => $vanStockId, 'unit_cost_snapshot_eur' => '2.5000000']
    );

    $assert(
        'Los objetivos en máquina y furgoneta nacen PENDING sin pérdida contable',
        $machineTarget['status'] === 'PENDING'
            && $vanTarget['status'] === 'PENDING'
            && (float)$machineTarget['estimated_loss_eur'] === 0.00
            && (float)$vanTarget['estimated_loss_eur'] === 0.00
    );

    $duplicate = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $productA, $coordinator, $recallBatch): void {
        PostgresFixtureBuilder::insertBatchRecallCampaign(
            $pgPdo,
            (int)$productA['id'],
            (int)$coordinator['id'],
            $recallBatch,
            'RET-2026-9002'
        );
    });
    $assert(
        'Una segunda campaña ACTIVE para el mismo producto y lote se rechaza con 23505',
        $duplicate !== null
            && $duplicate['state'] === '23505'
            && str_contains($duplicate['message'], 'uq_batch_recall_active_product_batch'),
        $duplicate === null ? 'la segunda campaña se admitió' : 'estado=' . $duplicate['state']
    );

    $shortReason = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $productA, $coordinator): void {
        PostgresFixtureBuilder::insertBatchRecallCampaign(
            $pgPdo,
            (int)$productA['id'],
            (int)$coordinator['id'],
            'L-RECALL-0002',
            'RET-2026-9003',
            ['alert_reason' => 'Motivo corto']
        );
    });
    $assert(
        'Un motivo de campaña por debajo de 20 caracteres se rechaza con 23514 (Art. V.1)',
        $shortReason !== null && $shortReason['state'] === '23514',
        $shortReason === null ? 'el motivo corto se admitió' : 'estado=' . $shortReason['state']
    );

    // ─────────────────────────────────────────────────────────────────────
    // Art. III.1 y Art. III.3: borrado e inmutabilidad por etapas
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Blindaje Art. III.1 y Art. III.3 ---\n";

    $deleteAttempt = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $campaign): void {
        $pgPdo->prepare('DELETE FROM batch_recall_campaigns WHERE id = :id')->execute([':id' => $campaign['id']]);
    });
    $assert(
        'prevent_hard_delete() rechaza el borrado físico de la campaña con 45000',
        $deleteAttempt !== null
            && $deleteAttempt['state'] === '45000'
            && str_contains($deleteAttempt['message'], 'ART_III_1_VIOLATION'),
        $deleteAttempt === null ? 'la campaña se dejó borrar' : 'estado=' . $deleteAttempt['state']
    );

    $frozenCode = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $campaign): void {
        $pgPdo->prepare("UPDATE batch_recall_campaigns SET recall_code = 'RET-2026-9999' WHERE id = :id")
            ->execute([':id' => $campaign['id']]);
    });
    $assert(
        'La identidad de la campaña es inmutable tras el alta (45000)',
        $frozenCode !== null
            && $frozenCode['state'] === '45000'
            && str_contains($frozenCode['message'], 'ART_III_3_BATCH_RECALL_CAMPAIGN_IMMUTABLE'),
        $frozenCode === null ? 'el código se dejó reescribir' : 'estado=' . $frozenCode['state']
    );

    $pgPdo->prepare(
        "UPDATE batch_recall_campaigns
            SET status = 'CLOSED', closed_by = :user, closed_at = CURRENT_TIMESTAMP
          WHERE id = :id"
    )->execute([':user' => $coordinator['id'], ':id' => $campaign['id']]);

    $reopen = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $campaign): void {
        $pgPdo->prepare("UPDATE batch_recall_campaigns SET status = 'ACTIVE' WHERE id = :id")
            ->execute([':id' => $campaign['id']]);
    });
    $assert(
        'Una campaña CLOSED no puede reabrirse (45000, estado terminal)',
        $reopen !== null
            && $reopen['state'] === '45000'
            && str_contains($reopen['message'], 'ART_III_3_BATCH_RECALL_CAMPAIGN_TERMINAL'),
        $reopen === null ? 'la campaña se reabrió' : 'estado=' . $reopen['state']
    );

    $pgPdo->prepare(
        "UPDATE batch_recall_machine_targets
            SET status = 'RESOLVED', spoilage_record_id = :spoilage, discarded_units_count = 5,
                estimated_loss_eur = 12.50, resolved_by = :user, resolved_at = CURRENT_TIMESTAMP
          WHERE id = :id"
    )->execute([':spoilage' => $spoilage['id'], ':user' => $coordinator['id'], ':id' => $machineTarget['id']]);

    $adjusted = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineTarget): void {
        $pgPdo->prepare('UPDATE batch_recall_machine_targets SET estimated_loss_eur = 15.00 WHERE id = :id')
            ->execute([':id' => $machineTarget['id']]);
    });
    $assert(
        'QA-4: el objetivo RESOLVED admite el ajuste de estimated_loss_eur',
        $adjusted === null,
        $adjusted === null ? 'ajuste admitido' : 'rechazado con ' . $adjusted['state']
    );

    $frozenUnits = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $machineTarget): void {
        $pgPdo->prepare('UPDATE batch_recall_machine_targets SET discarded_units_count = 6 WHERE id = :id')
            ->execute([':id' => $machineTarget['id']]);
    });
    $assert(
        'El objetivo RESOLVED no admite reescribir unidades desechadas (45000)',
        $frozenUnits !== null
            && $frozenUnits['state'] === '45000'
            && str_contains($frozenUnits['message'], 'ART_III_3_BATCH_RECALL_TARGET_IMMUTABLE'),
        $frozenUnits === null ? 'las unidades se dejaron reescribir' : 'estado=' . $frozenUnits['state']
    );

    $vanResolved = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $vanTarget, $restocker1, $coordinator): void {
        $pgPdo->prepare(
            "UPDATE batch_recall_van_targets
                SET status = 'RESOLVED', withdrawn_units_count = 2, empty_stock_confirmed = FALSE,
                    disposal_method = 'ON_SITE_ORGANIC_SEALED',
                    evidence_photo_url = 'https://example.test/retirada-lote.jpg',
                    sanitary_notes = 'Retirada completa del lote con destruccion in situ verificada.',
                    estimated_loss_eur = 5.00, executed_by = :restocker, registered_by = :coordinator,
                    resolved_at = CURRENT_TIMESTAMP
              WHERE id = :id"
        )->execute([
            ':restocker' => $restocker1['id'],
            ':coordinator' => $coordinator['id'],
            ':id' => $vanTarget['id'],
        ]);
    });
    $assert(
        'El objetivo VAN_STOCK se resuelve con nota real, foto y pérdida cuadrada',
        $vanResolved === null,
        $vanResolved === null ? 'resuelto' : 'rechazado con ' . $vanResolved['state'] . ' · ' . $vanResolved['message']
    );

    $vanFrozen = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $vanTarget): void {
        $pgPdo->prepare("UPDATE batch_recall_van_targets SET sanitary_notes = 'Reescritura posterior no permitida.' WHERE id = :id")
            ->execute([':id' => $vanTarget['id']]);
    });
    $assert(
        'Un objetivo de furgoneta RESOLVED es inmutable (45000)',
        $vanFrozen !== null
            && $vanFrozen['state'] === '45000'
            && str_contains($vanFrozen['message'], 'ART_III_3_BATCH_RECALL_VAN_TARGET_IMMUTABLE'),
        $vanFrozen === null ? 'la nota se dejó reescribir' : 'estado=' . $vanFrozen['state']
    );

    // ─────────────────────────────────────────────────────────────────────
    // Art. II / QA-5: bloqueo de lote en M34, M33 y furgoneta
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Bloqueo permanente de lote (Art. II, QA-5) ---\n";

    $visitLoad = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $visit, $slot, $productA, $recallBatch): void {
        $pgPdo->prepare(
            'INSERT INTO machine_restock_visit_items
                (visit_id, slot_id, slot_code, product_id, qty_before, qty_added, qty_after, loaded_batch_code)
             VALUES (:visit, :slot, :slot_code, :product, 0, 1, 1, :batch)'
        )->execute([
            ':visit' => $visit['id'],
            ':slot' => $slot['id'],
            ':slot_code' => $slot['slot_code'],
            ':product' => $productA['id'],
            ':batch' => $recallBatch,
        ]);
    });
    $assert(
        'M34 rechaza cargar el lote retirado en la visita in situ (45000, RECALLED_BATCH_FORBIDDEN)',
        $visitLoad !== null
            && $visitLoad['state'] === '45000'
            && str_contains($visitLoad['message'], 'RECALLED_BATCH_FORBIDDEN'),
        $visitLoad === null ? 'la carga se admitió' : 'estado=' . $visitLoad['state']
    );

    $lineInsert = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $order2, $productA, $recallBatch): void {
        $pgPdo->prepare(
            'INSERT INTO product_loading_order_items (order_id, product_id, requested_qty, batch_code, is_active)
             VALUES (:order, :product, 3, :batch, TRUE)'
        )->execute([':order' => $order2['id'], ':product' => $productA['id'], ':batch' => $recallBatch]);
    });
    $assert(
        'M33 rechaza una línea nueva con el lote retirado (45000, RECALLED_BATCH_FORBIDDEN)',
        $lineInsert !== null
            && $lineInsert['state'] === '45000'
            && str_contains($lineInsert['message'], 'RECALLED_BATCH_FORBIDDEN'),
        $lineInsert === null ? 'la línea se admitió' : 'estado=' . $lineInsert['state']
    );

    $dispatchBlocked = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $order1, $coordinator): void {
        $pgPdo->prepare(
            "UPDATE product_loading_orders
                SET status = 'DISPATCHED', dispatched_at = CURRENT_TIMESTAMP, dispatched_by = :user
              WHERE id = :id"
        )->execute([':user' => $coordinator['id'], ':id' => $order1['id']]);
    });
    $assert(
        'M33 rechaza despachar una orden con una línea activa de lote retirado (45000)',
        $dispatchBlocked !== null
            && $dispatchBlocked['state'] === '45000'
            && str_contains($dispatchBlocked['message'], 'RECALLED_BATCH_FORBIDDEN'),
        $dispatchBlocked === null ? 'la orden se despachó' : 'estado=' . $dispatchBlocked['state']
    );

    $purged = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $recalledItemId): void {
        $pgPdo->prepare('UPDATE product_loading_order_items SET is_active = FALSE, dispatched_qty = 0 WHERE id = :id')
            ->execute([':id' => $recalledItemId]);
    });
    $assert(
        'La depuración Q2=A (baja lógica y cantidad 0) sí se admite',
        $purged === null,
        $purged === null ? 'depurada' : 'rechazada con ' . $purged['state']
    );

    $dispatchOk = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $order1, $coordinator): void {
        $pgPdo->prepare(
            "UPDATE product_loading_orders
                SET status = 'DISPATCHED', dispatched_at = CURRENT_TIMESTAMP, dispatched_by = :user
              WHERE id = :id"
        )->execute([':user' => $coordinator['id'], ':id' => $order1['id']]);
    });
    $assert(
        'Tras depurar la línea, la orden sana vuelve a despacharse',
        $dispatchOk === null,
        $dispatchOk === null ? 'despachada' : 'rechazada con ' . $dispatchOk['state']
    );

    $vanIncrease = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $vanStockId): void {
        $pgPdo->prepare('UPDATE restocker_van_product_stocks SET quantity_available = 10 WHERE id = :id')
            ->execute([':id' => $vanStockId]);
    });
    $assert(
        'La furgoneta rechaza incrementar el lote retirado (45000, RECALLED_BATCH_FORBIDDEN)',
        $vanIncrease !== null
            && $vanIncrease['state'] === '45000'
            && str_contains($vanIncrease['message'], 'RECALLED_BATCH_FORBIDDEN'),
        $vanIncrease === null ? 'el incremento se admitió' : 'estado=' . $vanIncrease['state']
    );

    $vanZero = PostgresFixtureBuilder::expectRejection(static function () use ($pgPdo, $vanStockId): void {
        $pgPdo->prepare('UPDATE restocker_van_product_stocks SET quantity_available = 0 WHERE id = :id')
            ->execute([':id' => $vanStockId]);
    });
    $assert(
        'La retirada sí puede poner el saldo de furgoneta a cero',
        $vanZero === null,
        $vanZero === null ? 'saldo a cero' : 'rechazada con ' . $vanZero['state']
    );

    // ─────────────────────────────────────────────────────────────────────
    // Art. V.4: aviso a la sede estrictamente sanitizado
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Art. V.4: opacidad del aviso a la sede ---\n";

    $renderer = new NotificationMessageRenderer();
    $siteNotice = $renderer->render(NotificationTemplate::BATCH_RECALL_SITE_QUARANTINE_NOTICE, [
        'location_name' => 'Sede Central',
        'address' => 'Calle Mayor 1',
        'machine_codes' => 'VEND-0101, VEND-0102',
        'machines_count' => 2,
        'event_at' => '2026-12-09 10:30:00',
        'batch_code' => 'L-SECRETO-9999',
        'supplier_reference' => 'PROVEEDOR-SECRETO',
        'alert_reason' => 'MOTIVO-INTERNO-SECRETO',
        'sanitary_notes' => 'NOTA-INTERNA-SECRETA',
        'estimated_loss_eur' => '999.99',
    ]);
    $siteBody = $siteNotice->textBody . $siteNotice->htmlBody;

    $assert(
        'El aviso a la sede nombra la sede y los códigos de máquina bloqueados',
        str_contains($siteBody, 'Sede Central') && str_contains($siteBody, 'VEND-0101')
    );
    $forbidden = ['L-SECRETO-9999', 'PROVEEDOR-SECRETO', 'MOTIVO-INTERNO-SECRETO', 'NOTA-INTERNA-SECRETA', '999.99'];
    $leaked = [];
    foreach ($forbidden as $token) {
        if (str_contains($siteBody, $token)) {
            $leaked[] = $token;
        }
    }
    $assert(
        'El aviso a la sede no filtra lote, proveedor, motivo interno, notas ni importes',
        $leaked === [],
        'filtrado: ' . (implode(', ', $leaked) ?: 'ninguno')
    );
    $assert(
        'Las dos plantillas del módulo nacen con prioridad CRITICAL_SANITARY',
        NotificationTemplate::BATCH_RECALL_INTERNAL_ALERT->defaultPriority()->value === 'CRITICAL_SANITARY'
            && NotificationTemplate::BATCH_RECALL_SITE_QUARANTINE_NOTICE->defaultPriority()->value === 'CRITICAL_SANITARY'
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
        "SELECT to_regclass('" . PostgresFixtureBuilder::ISOLATION_SCHEMA . ".batch_recall_campaigns')"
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
    echo " RESULT: 100% EN VERDE. T-BRC-02 (esquema y guardas del Módulo 41) CUMPLIDA.\n";
    echo "======================================================================\n";
    exit(0);
}

echo " RESULT: FALLOS DETECTADOS EN LA CERTIFICACIÓN DEL MÓDULO 41.\n";
echo "======================================================================\n";
exit(1);
