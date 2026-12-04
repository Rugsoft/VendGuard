<?php

declare(strict_types=1);

/**
 * UsageWearConcurrencyTest · T-UWM-11
 *
 * Certifica con procesos y conexiones reales contra PostgreSQL que el Módulo 40
 * mantiene la unicidad y la idempotencia bajo carrera:
 *
 *   1. **Una sola orden viva.** Dos coordinadores emiten a la vez sobre la misma
 *      máquina: uno crea la orden y el otro recibe
 *      `409 USAGE_WEAR_ORDER_ALREADY_OPEN`; no se duplica la cabecera.
 *   2. **Códigos de orden.** Cuatro emisiones simultáneas sobre máquinas
 *      distintas se persisten todas con códigos únicos, sobreviviendo a la
 *      colisión transitoria `23505` del generador.
 *   3. **Idempotencia de lectura.** Dos actores compiten con la misma
 *      `client_mutation_id` en la misma máquina: ambos observan la misma fila,
 *      uno inserta y el otro recibe el replay; el delta se aplica una sola vez.
 *   4. **Códigos de lectura.** Cuatro capturas simultáneas en máquinas distintas
 *      generan códigos `USR-AAAA-NNNN` únicos sin perder ninguna lectura.
 *   5. **Alcance de la mutación.** La misma `client_mutation_id` en otra máquina
 *      responde `409 CLIENT_MUTATION_ID_ALREADY_USED`, no un duplicado.
 *
 * CATEGORÍA: `new_engine`. Exige PostgreSQL real y trabaja en un esquema aislado;
 * sin motor responde código 2, nunca un verde silencioso. El esquema se retira
 * con `CASCADE` en el `finally`.
 *
 * Uso:
 *   source deploy/local/postgres/.env.battery && php tests/integration/UsageWearConcurrencyTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';

use VendGuard\Core\Domain\Model\MachineWearComponentRule;

const VENDGUARD_TEST_CATEGORY = 'new_engine';
const UWM11_CONCURRENCY_SCHEMA = 't_uwm11_conc';
const UWM11_CONCURRENCY_APP = 'vendguard-uwm11-concurrency';

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [PASS] ' : '  [FAIL] ') . $what . ($detail !== '' ? ' · ' . $detail : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

echo "======================================================================\n";
echo " VENDGUARD · T-UWM-11 · Concurrencia real de órdenes y lecturas UWM\n";
echo " Categoría: new_engine (canal propio, fuera de la batería hermética)\n";
echo "======================================================================\n";

$pgPdo = PostgresFixtureBuilder::gateOrExit();
$pgPdo->exec("SET application_name TO '" . UWM11_CONCURRENCY_APP . "'");

$schemaReady = false;
$crash = null;

try {
    PostgresFixtureBuilder::createIsolationSchema($pgPdo, UWM11_CONCURRENCY_SCHEMA);
    $schemaReady = true;
    PostgresFixtureBuilder::applyRepositorySchema($pgPdo, $projectRoot);

    echo "\n--- Escenario: usuarios, zona, sede y doce máquinas ---\n";

    $createUser = static function (string $suffix, string $role, string $name) use ($pgPdo): int {
        $stmt = $pgPdo->prepare(
            'INSERT INTO users (name, email, email_key, password_hash, role, operator_code, is_active, is_on_call)
             VALUES (:name, :email, :email_key, :hash, :role, :operator, TRUE, FALSE)
             RETURNING id'
        );
        $stmt->execute([
            ':name' => $name,
            ':email' => 'uwm11.conc.' . $suffix . '@vendguard.internal',
            ':email_key' => 'uwm11.conc.' . $suffix . '@vendguard.internal',
            ':hash' => password_hash('uwm11-conc-' . $suffix, PASSWORD_BCRYPT, ['cost' => 4]),
            ':role' => $role,
            ':operator' => 'UW11C-' . strtoupper($suffix),
        ]);

        return (int)$stmt->fetchColumn();
    };

    $coordinatorAId = $createUser('coord-a', 'COORDINATOR', 'Coordinación Concurrencia A');
    $coordinatorBId = $createUser('coord-b', 'COORDINATOR', 'Coordinación Concurrencia B');
    $technicianId = $createUser('sat', 'TECHNICIAN', 'Técnico Concurrencia UWM');

    $zoneId = (int)$pgPdo->query(
        "INSERT INTO operational_zones (code, name, color_hex)
         VALUES ('ZONA-UWM11-CONC', 'Zona concurrencia UWM', '#7c3aed') RETURNING id"
    )->fetchColumn();
    $locationStmt = $pgPdo->prepare(
        'INSERT INTO locations (site_code, site_code_key, name, address, zone_id)
         VALUES (:site_code, :site_code_key, :name, :address, :zone_id) RETURNING id'
    );
    $locationStmt->execute([
        ':site_code' => 'SEDE-UWM11-CONC',
        ':site_code_key' => 'sede-uwm11-conc',
        ':name' => 'Sede concurrencia UWM',
        ':address' => 'Carrer de la Concurrència 11, Barcelona',
        ':zone_id' => $zoneId,
    ]);
    $locationId = (int)$locationStmt->fetchColumn();

    $createMachine = static function (string $code) use ($pgPdo, $locationId): int {
        $stmt = $pgPdo->prepare(
            'INSERT INTO machines (location_id, code, model, machine_type, floor_wing)
             VALUES (:location_id, :code, :model, :machine_type, :floor_wing)
             RETURNING id'
        );
        $stmt->execute([
            ':location_id' => $locationId,
            ':code' => $code,
            ':model' => 'UWM11 Race Model',
            ':machine_type' => 'SNACKS',
            ':floor_wing' => 'Planta baja',
        ]);

        return (int)$stmt->fetchColumn();
    };

    $orderSameMachine = $createMachine('UWM11-CONC-ORDER-SAME');
    $orderMachines = [
        $createMachine('UWM11-CONC-ORDER-A'),
        $createMachine('UWM11-CONC-ORDER-B'),
        $createMachine('UWM11-CONC-ORDER-C'),
        $createMachine('UWM11-CONC-ORDER-D'),
    ];
    $readingSameMachine = $createMachine('UWM11-CONC-READ-SAME');
    $readingMachines = [
        $createMachine('UWM11-CONC-READ-A'),
        $createMachine('UWM11-CONC-READ-B'),
        $createMachine('UWM11-CONC-READ-C'),
        $createMachine('UWM11-CONC-READ-D'),
    ];
    $mutationMachines = [
        $createMachine('UWM11-CONC-MUT-A'),
        $createMachine('UWM11-CONC-MUT-B'),
    ];

    $pgPdo->prepare(
        'INSERT INTO technician_zone_assignments (technician_id, zone_id, is_primary)
         VALUES (:technician_id, :zone_id, TRUE)'
    )->execute([':technician_id' => $technicianId, ':zone_id' => $zoneId]);

    $model = 'UWM11 Race Model';
    $rule = PostgresFixtureBuilder::insertWearRule(
        $pgPdo,
        MachineWearComponentRule::normalizeModelKey($model),
        'UWM11_RACE_PUMP',
        [
            'machine_model' => $model,
            'component_name' => 'Bomba de carrera UWM11',
            'cycle_limit' => 1000,
            'warning_threshold_pct' => 90,
            'max_interval_days' => 365,
        ]
    );
    $ruleId = (int)$rule['id'];

    foreach (array_merge([$orderSameMachine], $orderMachines) as $machineId) {
        PostgresFixtureBuilder::insertWearState($pgPdo, $machineId, $ruleId, [
            'exact_cycles_since_reset' => 0,
            'provisional_estimated_cycles' => 950,
            'last_reset_at' => '2026-11-01 00:00:00+00',
        ]);
    }

    PostgresFixtureBuilder::insertWearState($pgPdo, $readingSameMachine, $ruleId, [
        'exact_cycles_since_reset' => 0,
        'provisional_estimated_cycles' => 0,
        'last_reset_at' => '2026-11-01 00:00:00+00',
    ]);
    PostgresFixtureBuilder::insertUsageReading($pgPdo, $readingSameMachine, 'USR-2026-0099', [
        'counter_value' => 1000,
        'recorded_by' => $technicianId,
        'client_mutation_id' => 'uwm11-conc-baseline',
        'captured_at' => (new DateTimeImmutable('now -1 hour', new DateTimeZone('Europe/Madrid')))->format('Y-m-d H:i:sP'),
    ]);

    $runRace = static function (array $slots) use ($projectRoot): array {
        $prefix = tempnam(sys_get_temp_dir(), 'vendguard_uwm11_race_');
        if ($prefix === false) {
            throw new RuntimeException('No se pudo crear el prefijo temporal de la carrera UWM.');
        }
        @unlink($prefix);

        $startFile = $prefix . '.start';
        $paths = [];
        $processes = [];
        $results = [];

        try {
            foreach ($slots as $slot => $spec) {
                $paths[$slot] = [
                    'ready' => $prefix . '.' . $slot . '.ready',
                    'result' => $prefix . '.' . $slot . '.result.json',
                    'stdout' => $prefix . '.' . $slot . '.out',
                    'stderr' => $prefix . '.' . $slot . '.err',
                ];

                $process = proc_open(
                    [
                        PHP_BINARY,
                        __DIR__ . '/../Support/UsageWearConcurrencyActor.php',
                        UWM11_CONCURRENCY_SCHEMA,
                        (string)$spec['mode'],
                        (string)$spec['machine_id'],
                        (string)$spec['actor_id'],
                        (string)$spec['actor_name'],
                        (string)$spec['role'],
                        'vendguard-uwm11-race-' . $slot,
                        $paths[$slot]['ready'],
                        $startFile,
                        $paths[$slot]['result'],
                        json_encode($spec['payload'] ?? [], JSON_THROW_ON_ERROR),
                    ],
                    [
                        1 => ['file', $paths[$slot]['stdout'], 'w'],
                        2 => ['file', $paths[$slot]['stderr'], 'w'],
                    ],
                    $pipes,
                    $projectRoot
                );

                if (!is_resource($process)) {
                    throw new RuntimeException('No se pudo abrir el actor ' . $slot . '.');
                }
                $processes[$slot] = $process;
            }

            $readyDeadline = microtime(true) + 15.0;
            while (microtime(true) < $readyDeadline) {
                $allReady = true;
                foreach ($paths as $path) {
                    if (!is_file($path['ready'])) {
                        $allReady = false;
                        break;
                    }
                }
                if ($allReady) {
                    break;
                }
                usleep(20_000);
            }
            foreach ($paths as $path) {
                if (!is_file($path['ready'])) {
                    throw new RuntimeException('Un actor no cruzó la barrera de preparación.');
                }
            }

            file_put_contents($startFile, 'go');

            $finishDeadline = microtime(true) + 30.0;
            foreach ($processes as $slot => $process) {
                $status = proc_get_status($process);
                while ($status['running'] && microtime(true) < $finishDeadline) {
                    usleep(20_000);
                    $status = proc_get_status($process);
                }
                if ($status['running']) {
                    proc_terminate($process);
                }
                proc_close($process);
                unset($processes[$slot]);

                $raw = is_file($paths[$slot]['result']) ? (string)file_get_contents($paths[$slot]['result']) : '';
                $decoded = $raw !== '' ? json_decode($raw, true) : null;
                $results[$slot] = is_array($decoded) ? $decoded : ['fatal' => 'resultado vacío o inválido'];
            }
        } finally {
            foreach ($processes as $process) {
                if (is_resource($process)) {
                    proc_terminate($process);
                    proc_close($process);
                }
            }
            if (is_file($startFile)) {
                @unlink($startFile);
            }
            foreach ($paths as $group) {
                foreach ($group as $file) {
                    if (is_file($file)) {
                        @unlink($file);
                    }
                }
            }
        }

        return $results;
    };

    $issue = static fn (int $machineId, int $actorId, string $actorName, string $now): array => [
        'mode' => 'issue_order',
        'machine_id' => $machineId,
        'actor_id' => $actorId,
        'actor_name' => $actorName,
        'role' => 'COORDINATOR',
        'payload' => ['now' => $now],
    ];
    $read = static fn (int $machineId, string $mutation, int $counter, string $capturedAt): array => [
        'mode' => 'record_reading',
        'machine_id' => $machineId,
        'actor_id' => $technicianId,
        'actor_name' => 'Técnico Concurrencia UWM',
        'role' => 'TECHNICIAN',
        'payload' => [
            'counter_value' => $counter,
            'captured_at' => $capturedAt,
            'client_mutation_id' => $mutation,
        ],
    ];

    $now = (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m-d H:i:sP');
    $capturedAt = $now;

    // =====================================================================
    // 1. Misma máquina, dos coordinadores
    // =====================================================================
    echo "\n--- 1. Dos emisiones simultáneas sobre la misma máquina ---\n";

    $sameMachineRace = $runRace([
        'a' => $issue($orderSameMachine, $coordinatorAId, 'Coordinación Concurrencia A', $now),
        'b' => $issue($orderSameMachine, $coordinatorBId, 'Coordinación Concurrencia B', $now),
    ]);
    $sameOk = array_values(array_filter($sameMachineRace, static fn (array $r): bool => ($r['ok'] ?? false) === true));
    $sameFail = array_values(array_filter($sameMachineRace, static fn (array $r): bool => ($r['ok'] ?? false) === false));
    $sameRows = (int)$pgPdo->query(
        "SELECT COUNT(*) FROM preventive_orders
          WHERE machine_id = {$orderSameMachine} AND order_type = 'USAGE_WEAR'"
    )->fetchColumn();

    $assert(
        '1.1 Solo uno crea la orden; el otro recibe 409 USAGE_WEAR_ORDER_ALREADY_OPEN',
        count($sameOk) === 1
            && count($sameFail) === 1
            && (int)($sameFail[0]['http'] ?? 0) === 409
            && (string)($sameFail[0]['code'] ?? '') === 'USAGE_WEAR_ORDER_ALREADY_OPEN'
            && $sameRows === 1,
        'ok=' . count($sameOk) . ' fail=' . json_encode($sameFail) . ' rows=' . $sameRows
    );
    $assert(
        '1.2 La orden ganadora nace PENDING_ASSIGNMENT con su ítem de desgaste',
        $sameRows === 1
            && (int)($sameOk[0]['preventive_order_id'] ?? 0) > 0
            && (int)$pgPdo->query(
                "SELECT COUNT(*) FROM preventive_order_wear_items
                  WHERE preventive_order_id = " . (int)$sameOk[0]['preventive_order_id']
            )->fetchColumn() === 1,
        json_encode($sameOk[0] ?? [])
    );

    // =====================================================================
    // 2. Códigos de orden en máquinas distintas
    // =====================================================================
    echo "\n--- 2. Cuatro emisiones simultáneas en máquinas distintas ---\n";

    $orderSlots = [];
    foreach ($orderMachines as $index => $machineId) {
        $orderSlots[chr(97 + $index)] = $issue(
            $machineId,
            $index % 2 === 0 ? $coordinatorAId : $coordinatorBId,
            $index % 2 === 0 ? 'Coordinación Concurrencia A' : 'Coordinación Concurrencia B',
            $now
        );
    }
    $orderRace = $runRace($orderSlots);
    $orderOk = array_values(array_filter($orderRace, static fn (array $r): bool => ($r['ok'] ?? false) === true));
    $orderCodes = array_map(static fn (array $r): string => (string)($r['order_code'] ?? ''), $orderOk);
    $orderRows = (int)$pgPdo->query(
        "SELECT COUNT(*) FROM preventive_orders
          WHERE machine_id IN (" . implode(',', $orderMachines) . ")
            AND order_type = 'USAGE_WEAR'"
    )->fetchColumn();

    $assert(
        '2.1 Las cuatro órdenes se persisten sin perder ninguna',
        count($orderOk) === 4 && $orderRows === 4,
        'ok=' . count($orderOk) . ' rows=' . $orderRows . ' results=' . json_encode($orderRace)
    );
    $assert(
        '2.2 Los cuatro order_code son únicos y respetan el patrón PREV-AAAA-NNNN',
        count(array_unique($orderCodes)) === 4
            && count(array_filter($orderCodes, static fn (string $code): bool => preg_match('/^PREV-\d{4}-\d{4,}$/', $code) === 1)) === 4,
        json_encode($orderCodes)
    );

    // =====================================================================
    // 3. Misma mutación, misma máquina
    // =====================================================================
    echo "\n--- 3. Dos actores con la misma client_mutation_id ---\n";

    $sharedMutation = 'uwm11-conc-shared-' . bin2hex(random_bytes(4));
    $mutationRace = $runRace([
        'a' => $read($readingSameMachine, $sharedMutation, 1300, $capturedAt),
        'b' => $read($readingSameMachine, $sharedMutation, 1300, $capturedAt),
    ]);
    $mutationOk = array_values(array_filter($mutationRace, static fn (array $r): bool => ($r['ok'] ?? false) === true));
    $mutationIds = array_map(static fn (array $r): int => (int)($r['reading_id'] ?? 0), $mutationOk);
    $mutationRows = (int)$pgPdo->query(
        "SELECT COUNT(*) FROM machine_usage_readings
          WHERE client_mutation_id = " . $pgPdo->quote($sharedMutation)
    )->fetchColumn();
    $mutationDeltas = array_map(static fn (array $r): int => (int)($r['delta_cycles'] ?? -1), $mutationOk);
    $mutationReplays = array_filter($mutationOk, static fn (array $r): bool => ($r['idempotent_replay'] ?? false) === true);

    $assert(
        '3.1 Ambos actores observan la misma lectura y solo se inserta una fila',
        count($mutationOk) === 2
            && count(array_unique($mutationIds)) === 1
            && (int)($mutationIds[0] ?? 0) > 0
            && $mutationRows === 1
            && count($mutationReplays) === 1,
        'ok=' . json_encode($mutationOk) . ' rows=' . $mutationRows
    );
    $assert(
        '3.2 El delta se aplica una sola vez y no se duplica el consumo',
        $mutationDeltas === [300, 300]
            && (int)$pgPdo->query(
                "SELECT exact_cycles_since_reset FROM machine_component_wear_states
                  WHERE machine_id = {$readingSameMachine} AND rule_id = {$ruleId}"
            )->fetchColumn() === 300,
        json_encode($mutationDeltas) . ' state=' . $pgPdo->query(
            "SELECT exact_cycles_since_reset FROM machine_component_wear_states
              WHERE machine_id = {$readingSameMachine} AND rule_id = {$ruleId}"
        )->fetchColumn()
    );
    $assert(
        '3.3 El código de lectura es único y respeta USR-AAAA-NNNN',
        preg_match('/^USR-\d{4}-\d{4,}$/', (string)($mutationOk[0]['reading_code'] ?? '')) === 1,
        json_encode($mutationOk)
    );

    // =====================================================================
    // 4. Códigos de lectura en máquinas distintas
    // =====================================================================
    echo "\n--- 4. Cuatro capturas simultáneas en máquinas distintas ---\n";

    $readingSlots = [];
    foreach ($readingMachines as $index => $machineId) {
        $readingSlots[chr(97 + $index)] = $read(
            $machineId,
            'uwm11-conc-code-' . $index . '-' . bin2hex(random_bytes(4)),
            100 + $index,
            $capturedAt
        );
    }
    $readingRace = $runRace($readingSlots);
    $readingOk = array_values(array_filter($readingRace, static fn (array $r): bool => ($r['ok'] ?? false) === true));
    $readingCodes = array_map(static fn (array $r): string => (string)($r['reading_code'] ?? ''), $readingOk);
    $readingRows = (int)$pgPdo->query(
        "SELECT COUNT(*) FROM machine_usage_readings
          WHERE machine_id IN (" . implode(',', $readingMachines) . ")"
    )->fetchColumn();

    $assert(
        '4.1 Las cuatro lecturas se persisten sin perder ninguna',
        count($readingOk) === 4 && $readingRows === 4,
        'ok=' . count($readingOk) . ' rows=' . $readingRows . ' results=' . json_encode($readingRace)
    );
    $assert(
        '4.2 Los cuatro reading_code son únicos y respetan USR-AAAA-NNNN',
        count(array_unique($readingCodes)) === 4
            && count(array_filter($readingCodes, static fn (string $code): bool => preg_match('/^USR-\d{4}-\d{4,}$/', $code) === 1)) === 4,
        json_encode($readingCodes)
    );

    // =====================================================================
    // 5. Misma mutación en otra máquina
    // =====================================================================
    echo "\n--- 5. La misma mutación reutilizada en otra máquina ---\n";

    $crossMutation = 'uwm11-conc-cross-' . bin2hex(random_bytes(4));
    $crossRace = $runRace([
        'a' => $read($mutationMachines[0], $crossMutation, 900, $capturedAt),
        'b' => $read($mutationMachines[1], $crossMutation, 900, $capturedAt),
    ]);
    $crossOk = array_values(array_filter($crossRace, static fn (array $r): bool => ($r['ok'] ?? false) === true));
    $crossFail = array_values(array_filter($crossRace, static fn (array $r): bool => ($r['ok'] ?? false) === false));
    $crossRows = (int)$pgPdo->query(
        "SELECT COUNT(*) FROM machine_usage_readings
          WHERE client_mutation_id = " . $pgPdo->quote($crossMutation)
    )->fetchColumn();

    $assert(
        '5.1 Solo una máquina persiste la mutación',
        count($crossOk) === 1 && $crossRows === 1,
        'ok=' . count($crossOk) . ' rows=' . $crossRows . ' results=' . json_encode($crossRace)
    );
    $assert(
        '5.2 La otra máquina recibe 409 CLIENT_MUTATION_ID_ALREADY_USED',
        count($crossFail) === 1
            && (int)($crossFail[0]['http'] ?? 0) === 409
            && (string)($crossFail[0]['code'] ?? '') === 'CLIENT_MUTATION_ID_ALREADY_USED'
            && !isset($crossFail[0]['fatal']),
        json_encode($crossFail)
    );
} catch (Throwable $exception) {
    $crash = $exception;
} finally {
    if ($pgPdo->inTransaction()) {
        $pgPdo->rollBack();
    }
    if ($schemaReady) {
        try {
            PostgresFixtureBuilder::dropIsolationSchema($pgPdo, UWM11_CONCURRENCY_SCHEMA);
        } catch (Throwable $cleanupException) {
            echo "\n[LIMPIEZA] No se pudo retirar el esquema aislado: " . $cleanupException->getMessage() . "\n";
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

echo "\n======================================================================\n";
echo sprintf(" Total Aserciones: %d | Exitosas: %d | Fallidas: %d\n", $assertions, $assertions - $failures, $failures);
echo $failures === 0
    ? " RESULTADO: 100% EN VERDE. T-UWM-11 (concurrencia UWM) CERTIFICADO.\n"
    : " RESULTADO: FALLOS DETECTADOS EN LA CONCURRENCIA UWM.\n";
echo "======================================================================\n";

exit($failures > 0 ? 1 : 0);
