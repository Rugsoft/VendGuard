<?php

declare(strict_types=1);

/**
 * BatchRecallConcurrencyTest · T-BRC-11 · RNF-01
 *
 * Certifica con DOS CONEXIONES REALES, no con llamadas secuenciales, las
 * carreras críticas de la retirada sanitaria de lotes:
 *
 *   1. Activación duplicada del mismo producto y lote: un único expediente
 *      gana y el otro recibe `409 BATCH_RECALL_ALREADY_ACTIVE`.
 *   2. Numeración `RET-AAAA-NNNN`: dos campañas de lotes distintos se activan
 *      a la vez y reciben códigos distintos y consecutivos.
 *   3. Retirada concurrente de la misma máquina: una sola Acta APPCC, un solo
 *      objetivo `RESOLVED` y un solo evento de auditoría.
 *   4. Visitas M34 concurrentes con un lote retirado: ambas reciben
 *      `409 RECALLED_BATCH_FORBIDDEN`, sin deadlocks ni visitas insertadas.
 *
 * MÉTODO: el padre retiene la fila de la máquina con `SELECT ... FOR UPDATE`,
 * los actores cruzan una barrera común y quedan esperando el cerrojo
 * (`pg_stat_activity.wait_event_type = 'Lock'`); al liberar, compiten.
 *
 * CATEGORÍA: batería global (`DATABASE_URL`). Exige PostgreSQL real y trabaja
 * en un esquema aislado; sin motor responde código 1, nunca un verde silencioso.
 * El esquema se retira con `CASCADE` en el `finally`.
 *
 * Uso:
 *   source deploy/local/postgres/.env.battery && php tests/integration/BatchRecallConcurrencyTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';

use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\BatchRecallCampaignService;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\PdoTransactionManager;
use VendGuard\Infrastructure\Notification\NotificationOutboxEnqueuerFactory;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallCampaignRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallGateway;
use VendGuard\Infrastructure\Repository\PdoBatchRecallTargetRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Infrastructure\Repository\PdoVendingProductRepository;

const BATCH_RECALL_CONCURRENCY_SCHEMA = 't_brc41_concurrency';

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
echo " VENDGUARD · T-BRC-11 · Concurrencia real de la retirada sanitaria\n";
echo " Categoría: batería global (PostgreSQL con esquema aislado)\n";
echo "======================================================================\n";

$pdo = ConnectionFactory::getConnection();
$pdo->exec("SET application_name TO 'vendguard-brc-concurrency-parent'");

$schemaReady = false;
$crash = null;

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo, BATCH_RECALL_CONCURRENCY_SCHEMA);
    $schemaReady = true;
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    echo "\n--- Escenario aislado: zona, usuarios, producto, máquinas y lotes ---\n";

    $zone = PostgresFixtureBuilder::insertMinimumRow($pdo, 'operational_zones', [], '41', [
        'name' => 'Zona T-BRC-11 concurrencia',
        'is_active' => true,
    ]);
    $zoneId = (int)$zone['id'];
    $location = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '41', [
        'zone_id' => $zoneId,
        'name' => 'Sede T-BRC-11 concurrencia',
        'latitude' => 40.4168,
        'longitude' => -3.7038,
    ]);
    $locationId = (int)$location['id'];

    $coordinator = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '41', [
        'role' => 'COORDINATOR',
        'name' => 'Coordinación concurrencia T-BRC-11',
    ]);
    $restocker = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '42', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor concurrencia T-BRC-11',
    ]);
    $coordinatorId = (int)$coordinator['id'];
    $restockerId = (int)$restocker['id'];

    PostgresFixtureBuilder::insertMinimumRow($pdo, 'restocker_zone_assignments', [
        'users' => $restocker,
        'operational_zones' => $zone,
    ], '42', [
        'restocker_id' => $restockerId,
        'zone_id' => $zoneId,
        'role_in_zone' => 'PRIMARY',
        'is_primary' => true,
    ]);

    $product = PostgresFixtureBuilder::insertMinimumRow($pdo, 'vending_products', [], '41', [
        'sku' => 'BRC11-CONC-PROD',
        'name' => 'Yogur concurrencia T-BRC-11',
        'category' => 'PERISHABLE_FOOD',
        'unit_type' => 'UNIT',
        'requires_cold_chain' => true,
        'max_shelf_life_days' => 30,
        'unit_cost_eur' => 2.50,
        'sale_price_eur' => 4.00,
    ]);
    $productId = (int)$product['id'];

    $machines = [];
    foreach ([['A', 'BRC11-CONC-A', 5], ['B', 'BRC11-CONC-B', 4], ['C', 'BRC11-CONC-C', 3]] as [$suffix, $batch, $units]) {
        $machine = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '41', [
            'location_id' => $locationId,
            'code' => 'BRC11-CONC-' . $suffix,
            'machine_type' => 'COMBO',
            'sanitary_status' => 'OK',
        ]);
        PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
            'machines' => $machine,
            'vending_products' => $product,
        ], '41', [
            'slot_code' => 'A1',
            'max_capacity' => 10,
            'current_estimated_qty' => $units,
            'current_batch_code' => $batch,
            'current_expiration_date' => '2027-01-10',
        ]);
        $machines[$suffix] = [
            'id' => (int)$machine['id'],
            'code' => 'BRC11-CONC-' . $suffix,
            'batch' => $batch,
        ];
    }

    $audit = new AuditLogger(new PdoAuditLogRepository($pdo));
    $campaignService = new BatchRecallCampaignService(
        new PdoBatchRecallCampaignRepository($pdo),
        new PdoBatchRecallTargetRepository($pdo),
        new PdoBatchRecallGateway($pdo),
        new PdoVendingProductRepository($pdo),
        new PdoUserRepository($pdo),
        new PdoLocationRepository($pdo),
        new PdoTransactionManager($pdo),
        NotificationOutboxEnqueuerFactory::create($pdo),
        $audit
    );

    $actorCoordinator = ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación concurrencia T-BRC-11'];
    $actorRestocker = ['id' => $restockerId, 'role' => 'RESTOCKER', 'name' => 'Reponedor concurrencia T-BRC-11'];

    /**
     * Lanza dos actores reales contra las máquinas que el padre ya bloquea.
     *
     * @param list<int> $machineIds
     * @param array<string, mixed> $payloadA
     * @param array<string, mixed> $payloadB
     *
     * @return array{observed: bool, exitCodes: array<string, int>, results: array<string, array<string, mixed>>, outputs: array<string, string>}
     */
    $runRace = static function (
        string $operation,
        array $machineIds,
        array $payloadA,
        array $payloadB,
        string $label
    ) use ($pdo, $projectRoot): array {
        $prefix = tempnam(sys_get_temp_dir(), 'vendguard_brc_race_');
        if ($prefix === false) {
            throw new RuntimeException('No se pudo crear el prefijo temporal de la carrera.');
        }
        @unlink($prefix);

        $startFile = $prefix . '.start';
        $processes = [];
        $paths = [];
        $lockOpen = false;

        try {
            $pdo->beginTransaction();
            $lockOpen = true;

            foreach (array_values(array_unique(array_map('intval', $machineIds))) as $machineId) {
                $lock = $pdo->prepare('SELECT id FROM machines WHERE id = :id FOR UPDATE');
                $lock->execute([':id' => $machineId]);
                if ($lock->fetchColumn() === false) {
                    throw new RuntimeException('La máquina de la carrera no existe.');
                }
            }

            $applicationNames = [];
            $payloads = ['a' => $payloadA, 'b' => $payloadB];
            foreach (['a', 'b'] as $slot) {
                $applicationNames[$slot] = 'vendguard-brc-' . $label . '-' . $slot;
                $paths[$slot] = [
                    'ready' => $prefix . '.' . $slot . '.ready',
                    'result' => $prefix . '.' . $slot . '.result.json',
                    'stdout' => $prefix . '.' . $slot . '.out',
                    'stderr' => $prefix . '.' . $slot . '.err',
                ];

                $command = [
                    PHP_BINARY,
                    __DIR__ . '/../Support/BatchRecallConcurrencyActor.php',
                    BATCH_RECALL_CONCURRENCY_SCHEMA,
                    $operation,
                    $applicationNames[$slot],
                    $paths[$slot]['ready'],
                    $startFile,
                    $paths[$slot]['result'],
                    json_encode($payloads[$slot], JSON_THROW_ON_ERROR),
                ];

                $process = proc_open(
                    $command,
                    [
                        1 => ['file', $paths[$slot]['stdout'], 'w'],
                        2 => ['file', $paths[$slot]['stderr'], 'w'],
                    ],
                    $pipes,
                    $projectRoot
                );

                if (!is_resource($process)) {
                    throw new RuntimeException('No se pudo abrir el actor concurrente ' . $slot . '.');
                }

                $processes[$slot] = $process;
            }

            $readyDeadline = microtime(true) + 8.0;
            while (
                (!is_file($paths['a']['ready']) || !is_file($paths['b']['ready']))
                && microtime(true) < $readyDeadline
            ) {
                usleep(20_000);
            }

            if (!is_file($paths['a']['ready']) || !is_file($paths['b']['ready'])) {
                throw new RuntimeException('Los actores no cruzaron la barrera de preparación.');
            }

            file_put_contents($startFile, 'go');

            $waiting = $pdo->prepare(
                "SELECT COUNT(DISTINCT application_name)
                   FROM pg_stat_activity
                  WHERE application_name IN (:first, :second)
                    AND wait_event_type = 'Lock'"
            );

            $observed = false;
            $waitDeadline = microtime(true) + 8.0;
            while (microtime(true) < $waitDeadline) {
                $waiting->execute([
                    ':first' => $applicationNames['a'],
                    ':second' => $applicationNames['b'],
                ]);
                if ((int)$waiting->fetchColumn() === 2) {
                    $observed = true;
                    break;
                }
                usleep(20_000);
            }

            $pdo->commit();
            $lockOpen = false;

            $exitCodes = [];
            $finishDeadline = microtime(true) + 20.0;
            while (true) {
                $allFinished = true;
                foreach ($processes as $slot => $process) {
                    if (array_key_exists($slot, $exitCodes)) {
                        continue;
                    }
                    $status = proc_get_status($process);
                    if ($status['running']) {
                        $allFinished = false;
                        continue;
                    }
                    // proc_get_status only returns the real exit code the first time
                    // it observes a finished process; capture it here and never reread it.
                    $exitCodes[$slot] = (int)$status['exitcode'];
                }
                if ($allFinished || microtime(true) >= $finishDeadline) {
                    break;
                }
                usleep(20_000);
            }

            $results = [];
            $outputs = [];
            foreach ($processes as $slot => $process) {
                if (!array_key_exists($slot, $exitCodes)) {
                    proc_terminate($process);
                    $exitCodes[$slot] = -1;
                }
                proc_close($process);
                unset($processes[$slot]);

                $raw = is_file($paths[$slot]['result'])
                    ? (string)file_get_contents($paths[$slot]['result'])
                    : '';
                $decoded = $raw !== '' ? json_decode($raw, true) : null;
                $results[$slot] = is_array($decoded) ? $decoded : [];
                $outputs[$slot] = trim(
                    (string)@file_get_contents($paths[$slot]['stdout'])
                    . "\n"
                    . (string)@file_get_contents($paths[$slot]['stderr'])
                );
            }

            return [
                'observed' => $observed,
                'exitCodes' => $exitCodes,
                'results' => $results,
                'outputs' => $outputs,
            ];
        } finally {
            if ($lockOpen && $pdo->inTransaction()) {
                $pdo->rollBack();
            }

            foreach ($processes as $process) {
                if (is_resource($process)) {
                    proc_terminate($process);
                    proc_close($process);
                }
            }

            if (is_file($startFile)) {
                unlink($startFile);
            }
            foreach ($paths as $pathGroup) {
                foreach ($pathGroup as $path) {
                    if (is_file($path)) {
                        unlink($path);
                    }
                }
            }
        }
    };

    $raceDetail = static function (array $race): string {
        return 'exit=' . json_encode($race['exitCodes'], JSON_UNESCAPED_UNICODE)
            . ' resultados=' . json_encode($race['results'], JSON_UNESCAPED_UNICODE)
            . ' salidas=' . json_encode($race['outputs'], JSON_UNESCAPED_UNICODE);
    };

    $bothExitedCleanly = static fn (array $race): bool => count($race['exitCodes']) === 2
        && array_values(array_filter($race['exitCodes'], static fn (int $code): bool => $code !== 0)) === [];

    echo "\n--- 1. Activación duplicada del mismo lote ---\n";

    $duplicatePayload = [
        'actor' => $actorCoordinator,
        'campaign' => [
            'product_id' => $productId,
            'batch_code' => $machines['A']['batch'],
            'alert_reason' => 'Alerta sanitaria de concurrencia con lote duplicado.',
        ],
    ];
    $duplicateRace = $runRace(
        'activate',
        [$machines['A']['id']],
        $duplicatePayload,
        $duplicatePayload,
        'duplicate'
    );
    $duplicateResults = array_values($duplicateRace['results']);
    $duplicateWinners = array_values(array_filter(
        $duplicateResults,
        static fn (array $result): bool => ($result['ok'] ?? false) === true
    ));
    $duplicateLosers = array_values(array_filter(
        $duplicateResults,
        static fn (array $result): bool => ($result['ok'] ?? true) === false
    ));

    $assert(
        '1.1 Los dos actores esperan el cerrojo de la máquina antes de la barrera',
        $duplicateRace['observed'] === true,
        $raceDetail($duplicateRace)
    );
    $assert(
        '1.2 Los dos procesos terminan sin error de infraestructura',
        $bothExitedCleanly($duplicateRace),
        $raceDetail($duplicateRace)
    );
    $assert(
        '1.3 Solo una activación gana; la otra recibe 409 BATCH_RECALL_ALREADY_ACTIVE',
        count($duplicateWinners) === 1
            && count($duplicateLosers) === 1
            && ($duplicateLosers[0]['code'] ?? '') === 'BATCH_RECALL_ALREADY_ACTIVE'
            && (int)($duplicateLosers[0]['http'] ?? 0) === 409
            && preg_match('/^RET-2026-\d{4}$/', (string)($duplicateWinners[0]['recall_code'] ?? '')) === 1,
        $raceDetail($duplicateRace)
    );

    $campaignAId = (int)($duplicateWinners[0]['campaign_id'] ?? 0);
    $assert(
        '1.4 Queda un único expediente ACTIVE para el lote y la máquina en cuarentena',
        (int)$pdo->query(
            "SELECT COUNT(*) FROM batch_recall_campaigns WHERE batch_code = '"
            . $machines['A']['batch'] . "' AND status = 'ACTIVE'"
        )->fetchColumn() === 1
        && (string)$pdo->query(
            'SELECT sanitary_status FROM machines WHERE id = ' . $machines['A']['id']
        )->fetchColumn() === 'QUARANTINE'
        && (int)$pdo->query(
            'SELECT COUNT(*) FROM batch_recall_machine_targets WHERE campaign_id = ' . $campaignAId
        )->fetchColumn() === 1,
        'campaign=' . $campaignAId
    );

    echo "\n--- 2. Numeración RET-AAAA-NNNN concurrente ---\n";

    $numberingRace = $runRace(
        'activate',
        [$machines['B']['id'], $machines['C']['id']],
        [
            'actor' => $actorCoordinator,
            'campaign' => [
                'product_id' => $productId,
                'batch_code' => $machines['B']['batch'],
                'alert_reason' => 'Alerta sanitaria de numeración concurrente B.',
            ],
        ],
        [
            'actor' => $actorCoordinator,
            'campaign' => [
                'product_id' => $productId,
                'batch_code' => $machines['C']['batch'],
                'alert_reason' => 'Alerta sanitaria de numeración concurrente C.',
            ],
        ],
        'numbering'
    );
    $numberingResults = array_values($numberingRace['results']);
    $numberingCodes = array_values(array_map(
        static fn (array $result): string => (string)($result['recall_code'] ?? ''),
        array_filter($numberingResults, static fn (array $result): bool => ($result['ok'] ?? false) === true)
    ));
    sort($numberingCodes);
    $numberingSequences = array_map(
        static fn (string $code): int => (int)substr($code, -4),
        $numberingCodes
    );

    $assert(
        '2.1 Los dos actores cruzan la barrera y terminan sin error',
        $numberingRace['observed'] === true && $bothExitedCleanly($numberingRace),
        $raceDetail($numberingRace)
    );
    $assert(
        '2.2 Las dos activaciones ganan con códigos RET distintos',
        count($numberingCodes) === 2
            && count(array_unique($numberingCodes)) === 2
            && array_filter(
                $numberingCodes,
                static fn (string $code): bool => preg_match('/^RET-2026-\d{4}$/', $code) !== 1
            ) === [],
        json_encode($numberingCodes) ?: ''
    );
    $assert(
        '2.3 La numeración es consecutiva, sin colisiones ni huecos entre las dos carreras',
        count($numberingSequences) === 2 && abs($numberingSequences[1] - $numberingSequences[0]) === 1,
        json_encode($numberingSequences) ?: ''
    );
    $assert(
        '2.4 El motor conserva tres campañas ACTIVE, una por lote',
        (int)$pdo->query("SELECT COUNT(*) FROM batch_recall_campaigns WHERE status = 'ACTIVE'")->fetchColumn() === 3,
        'activas=' . (string)$pdo->query("SELECT COUNT(*) FROM batch_recall_campaigns WHERE status = 'ACTIVE'")->fetchColumn()
    );

    echo "\n--- 3. Retirada concurrente de la misma máquina ---\n";

    $recallPayload = [
        'campaign_allocations' => [['campaign_id' => $campaignAId, 'units' => 5]],
        'empty_machine_confirmed' => false,
        'cabin_temp_at_removal' => 7.5,
        'restored_stabilized_temp_c' => 3.5,
        'disposal_method' => 'ON_SITE_ORGANIC_SEALED',
        'evidence_photo_url' => 'https://evidencia.vendguard.local/retirada-concurrente.jpg',
        'sanitary_notes' => 'Retirada concurrente certificada con doble bolsa sanitaria.',
    ];
    $withdrawalRace = $runRace(
        'execute-machine',
        [$machines['A']['id']],
        [
            'actor' => $actorRestocker,
            'machine_id' => $machines['A']['id'],
            'recall_payload' => $recallPayload,
        ],
        [
            'actor' => $actorRestocker,
            'machine_id' => $machines['A']['id'],
            'recall_payload' => $recallPayload,
        ],
        'withdrawal'
    );
    $withdrawalResults = array_values($withdrawalRace['results']);
    $withdrawalWinners = array_values(array_filter(
        $withdrawalResults,
        static fn (array $result): bool => ($result['ok'] ?? false) === true
    ));
    $withdrawalLosers = array_values(array_filter(
        $withdrawalResults,
        static fn (array $result): bool => ($result['ok'] ?? true) === false
    ));

    $assert(
        '3.1 Los dos actores esperan el cerrojo de la máquina antes de la barrera',
        $withdrawalRace['observed'] === true,
        $raceDetail($withdrawalRace)
    );
    $assert(
        '3.2 Los dos procesos terminan sin error de infraestructura',
        $bothExitedCleanly($withdrawalRace),
        $raceDetail($withdrawalRace)
    );
    $assert(
        '3.3 Solo una retirada gana; la otra recibe 409 NO_ACTIVE_BATCH_RECALL_FOR_MACHINE',
        count($withdrawalWinners) === 1
            && count($withdrawalLosers) === 1
            && ($withdrawalLosers[0]['code'] ?? '') === 'NO_ACTIVE_BATCH_RECALL_FOR_MACHINE'
            && (int)($withdrawalLosers[0]['http'] ?? 0) === 409
            && ($withdrawalWinners[0]['statuses'] ?? []) === ['RESOLVED'],
        $raceDetail($withdrawalRace)
    );
    $assert(
        '3.4 Queda una sola Acta APPCC BATCH_RECALL y un solo objetivo RESOLVED',
        (int)$pdo->query(
            "SELECT COUNT(*) FROM sanitary_spoilage_records WHERE quarantine_origin = 'BATCH_RECALL'"
        )->fetchColumn() === 1
        && (int)$pdo->query(
            'SELECT COUNT(*) FROM batch_recall_machine_targets WHERE campaign_id = ' . $campaignAId
            . " AND status = 'RESOLVED'"
        )->fetchColumn() === 1
        && (int)$pdo->query(
            "SELECT COUNT(*) FROM audit_log WHERE action = 'EXECUTE_BATCH_RECALL_MACHINE'"
        )->fetchColumn() === 1,
        'actas=' . (string)$pdo->query(
            "SELECT COUNT(*) FROM sanitary_spoilage_records WHERE quarantine_origin = 'BATCH_RECALL'"
        )->fetchColumn()
    );
    $assert(
        '3.5 La máquina vuelve a OK y el carril queda a cero una sola vez',
        (string)$pdo->query(
            'SELECT sanitary_status FROM machines WHERE id = ' . $machines['A']['id']
        )->fetchColumn() === 'OK'
        && (int)$pdo->query(
            'SELECT current_estimated_qty FROM machine_planogram_slots WHERE machine_id = ' . $machines['A']['id']
            . " AND slot_code = 'A1'"
        )->fetchColumn() === 0
    );

    echo "\n--- 4. Visitas M34 concurrentes con lote retirado ---\n";

    $campaignService->close($campaignAId, $coordinatorId, 'COORDINATOR', 'Coordinación concurrencia T-BRC-11');
    $closedStatus = (string)$pdo->query(
        'SELECT status FROM batch_recall_campaigns WHERE id = ' . $campaignAId
    )->fetchColumn();

    $visitPayload = [
        'status' => 'COMPLETED',
        'cabin_temp_celsius' => 3.5,
        'items' => [[
            'slot_code' => 'A1',
            'qty_added' => 5,
            'loaded_batch_code' => $machines['A']['batch'],
        ]],
    ];
    $visitRace = $runRace(
        'visit',
        [$machines['A']['id']],
        [
            'actor' => $actorRestocker,
            'machine_id' => $machines['A']['id'],
            'visit_payload' => $visitPayload,
        ],
        [
            'actor' => $actorRestocker,
            'machine_id' => $machines['A']['id'],
            'visit_payload' => $visitPayload,
        ],
        'visit'
    );
    $visitResults = array_values($visitRace['results']);
    $visitCodes = array_values(array_map(
        static fn (array $result): string => (string)($result['code'] ?? ''),
        $visitResults
    ));
    $visitOutputs = strtolower(implode("\n", $visitRace['outputs']));

    $assert(
        '4.1 La campaña se cierra antes de la carrera de visitas',
        $closedStatus === 'CLOSED',
        'estado=' . $closedStatus
    );
    $assert(
        '4.2 Los dos actores esperan el cerrojo de la máquina antes de la barrera',
        $visitRace['observed'] === true,
        $raceDetail($visitRace)
    );
    $assert(
        '4.3 Ambas visitas se rechazan con 409 RECALLED_BATCH_FORBIDDEN',
        count($visitCodes) === 2
            && $visitCodes === ['RECALLED_BATCH_FORBIDDEN', 'RECALLED_BATCH_FORBIDDEN'],
        json_encode($visitResults, JSON_UNESCAPED_UNICODE) ?: ''
    );
    $assert(
        '4.4 No hay deadlock: los dos procesos salen limpios y sin 40P01',
        $bothExitedCleanly($visitRace)
            && !str_contains($visitOutputs, 'deadlock detected')
            && !str_contains($visitOutputs, '40p01'),
        $raceDetail($visitRace)
    );
    $assert(
        '4.5 La carrera no deja ninguna visita insertada',
        (int)$pdo->query('SELECT COUNT(*) FROM machine_restock_visits')->fetchColumn() === 0
    );
} catch (Throwable $exception) {
    $crash = $exception;
} finally {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    if ($schemaReady) {
        try {
            PostgresFixtureBuilder::dropIsolationSchema($pdo, BATCH_RECALL_CONCURRENCY_SCHEMA);
        } catch (Throwable $cleanupException) {
            echo "\n[AVISO] No se pudo retirar el esquema aislado: " . $cleanupException->getMessage() . "\n";
            $failures++;
        }
    }
}

if ($crash !== null) {
    echo "\n[ERROR INESPERADO EN LA SUITE]\n";
    echo $crash->getMessage() . "\n";
    echo $crash->getTraceAsString() . "\n";
    $failures++;
}

$residue = (int)$pdo->query(
    "SELECT COUNT(*) FROM pg_namespace WHERE nspname = '" . BATCH_RECALL_CONCURRENCY_SCHEMA . "'"
)->fetchColumn();
$assert('Sin residuo de esquema aislado tras el cierre', $residue === 0, 'residue=' . $residue);

echo "\n======================================================================\n";
echo sprintf(" Total Aserciones: %d | Exitosas: %d | Fallidas: %d\n", $assertions, $assertions - $failures, $failures);
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
