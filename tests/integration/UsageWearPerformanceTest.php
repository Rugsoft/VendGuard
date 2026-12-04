<?php

declare(strict_types=1);

/**
 * UsageWearPerformanceTest · T-UWM-15 · RNF-01
 *
 * Certifica el presupuesto de latencia de `RNF-01` sobre las rutas de desgaste
 * del Módulo 40 en PostgreSQL real:
 *
 *   1. **Consola.** `GET /api/coordinator/usage-wear/overview` y
 *      `GET /api/coordinator/machines/{id}/usage-wear` recorren router,
 *      middleware de Coordinación, controlador, consola, repositorios PDO y
 *      serialización JSON sobre un parque de 40 máquinas con 4 componentes.
 *   2. **Móvil.** `GET /api/technician/usage-wear/orders/{id}` (detalle de la
 *      orden con stock de furgoneta), `GET /api/restocker/machines/{id}/usage-readings`
 *      (última lectura) y `POST /api/technician/machines/{id}/usage-readings`
 *      (captura manual con bloqueo por máquina, transacción y evaluación de
 *      etapas).
 *   3. **Criterio.** Tres pasadas de calentamiento y veinte muestras por ruta;
 *      se publican mediana, p95 y máximo. La mediana y el p95 deben quedar
 *      estrictamente por debajo de 250 ms. La mediana evita que un único
 *      outlier de planificación decida el veredicto; el p95 impide declarar
 *      verde una ruta con una cola lenta.
 *
 * El escenario vive en un esquema aislado que se borra con `CASCADE` en el
 * `finally`, incluso si una aserción falla. Sin `PG_TEST_DSN` la suite responde
 * código 2 y no se omite en silencio.
 *
 * CATEGORÍA: `new_engine`. Exige PostgreSQL real y no forma parte de la batería
 * hermética. Uso:
 *   source deploy/local/postgres/.env.docker-tls && php tests/integration/UsageWearPerformanceTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

$pgTestDsn = trim((string)getenv('PG_TEST_DSN'));
if ($pgTestDsn === '') {
    fwrite(STDERR, PHP_EOL . '[CATEGORÍA NO EJECUTABLE] Falta PG_TEST_DSN: el motor nuevo no está declarado.' . PHP_EOL);
    fwrite(STDERR, 'Aprovisione deploy/local/postgres/ y exporte su contrato de entorno; la suite no se omite en silencio.' . PHP_EOL);
    exit(2);
}

// La suite mide el camino real: ConnectionFactory y AppRouter deben compartir
// el motor que declara la categoría, no el de .env.battery.
putenv('DATABASE_URL=' . $pgTestDsn);
$_ENV['DATABASE_URL'] = $pgTestDsn;
$_SERVER['DATABASE_URL'] = $pgTestDsn;

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';

use VendGuard\Application\Service\AuthService;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Http\Response;
use VendGuard\Presentation\Routing\AppRouter;
use VendGuard\Presentation\Routing\Router;

/** Marca de categoría que lee `run_all.php` para no incluirla en la batería hermética. */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

/** Esquema aislado de esta certificación. */
const UWM_PERF_SCHEMA = 't_uwm_perf_rnf01';

/** Presupuesto de respuesta de RNF-01, en milisegundos. */
const UWM_PERF_BUDGET_MS = 250.0;

/** Muestras medidas por ruta, después del calentamiento. */
const UWM_PERF_SAMPLES = 20;

/** Pasadas de calentamiento para no medir el plan en frío. */
const UWM_PERF_WARMUP_RUNS = 3;

/** Parque representativo de consola: 40 máquinas × 4 componentes. */
const UWM_PERF_MACHINES = 40;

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
echo " VENDGUARD · T-UWM-15 · Latencia de las rutas de desgaste (RNF-01)\n";
echo " Categoría: new_engine · PostgreSQL real · presupuesto 250 ms\n";
echo "======================================================================\n";

try {
    ConnectionFactory::reset();
    $pdo = ConnectionFactory::getConnection();
    $pdo->query('SELECT 1');
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[CATEGORÍA NO EJECUTABLE] El motor nuevo no responde: " . $exception->getMessage() . "\n");
    exit(2);
}

try {
    echo "\n--- 1. Esquema aislado y siembra representativa ---\n";

    PostgresFixtureBuilder::createIsolationSchema($pdo, UWM_PERF_SCHEMA);
    $schema = PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);
    // Las migraciones pueden cambiar la ruta de búsqueda; se fija de nuevo para
    // que las consultas de la aplicación y las de la siembra vean el escenario.
    $pdo->exec('SET search_path TO ' . UWM_PERF_SCHEMA . ', public');

    echo '  DDL base y ' . count($schema['migrations']) . " migraciones aplicadas.\n";

    $insertUser = static function (string $name, string $email, string $role, string $operator) use ($pdo): int {
        $stmt = $pdo->prepare(
            'INSERT INTO users (name, email, email_key, password_hash, role, operator_code)
             VALUES (:name, :email, :email_key, :hash, :role, :operator)
             RETURNING id'
        );
        $stmt->execute([
            ':name' => $name,
            ':email' => $email,
            ':email_key' => $email,
            ':hash' => password_hash('uwm-performance', PASSWORD_BCRYPT, ['cost' => 4]),
            ':role' => $role,
            ':operator' => $operator,
        ]);

        return (int)$stmt->fetchColumn();
    };

    $coordinatorId = $insertUser('Coordinación Rendimiento UWM', 'uwm.perf.coord@vendguard.internal', 'COORDINATOR', 'UWM-PERF-COORD');
    $technicianId = $insertUser('Técnico Rendimiento UWM', 'uwm.perf.tech@vendguard.internal', 'TECHNICIAN', 'UWM-PERF-TECH');
    $restockerId = $insertUser('Reponedor Rendimiento UWM', 'uwm.perf.restock@vendguard.internal', 'RESTOCKER', 'UWM-PERF-RESTOCK');

    $zoneId = (int)$pdo->query(
        "INSERT INTO operational_zones (code, name, color_hex)
         VALUES ('UWM-PERF-ZONE', 'Zona rendimiento UWM', '#2560ff') RETURNING id"
    )->fetchColumn();

    $locationStmt = $pdo->prepare(
        'INSERT INTO locations (site_code, site_code_key, name, address, postal_code, zone_id)
         VALUES (:site_code, :site_code_key, :name, :address, :postal_code, :zone_id)
         RETURNING id'
    );
    $locationStmt->execute([
        ':site_code' => 'UWM-PERF-SEDE',
        ':site_code_key' => 'uwm-perf-sede',
        ':name' => 'Sede rendimiento UWM',
        ':address' => 'Carrer del Rendiment 40, Barcelona',
        ':postal_code' => '08001',
        ':zone_id' => $zoneId,
    ]);
    $locationId = (int)$locationStmt->fetchColumn();

    $pdo->prepare(
        'INSERT INTO technician_zone_assignments (technician_id, zone_id, is_primary)
         VALUES (:technician_id, :zone_id, TRUE)'
    )->execute([':technician_id' => $technicianId, ':zone_id' => $zoneId]);

    $pdo->prepare(
        "INSERT INTO restocker_zone_assignments (restocker_id, zone_id, role_in_zone, is_primary)
         VALUES (:restocker_id, :zone_id, 'PRIMARY', TRUE)"
    )->execute([':restocker_id' => $restockerId, ':zone_id' => $zoneId]);

    $spareStmt = $pdo->prepare(
        'INSERT INTO spare_parts (part_code, name, category, manufacturer, reference_cost)
         VALUES (:part_code, :name, :category, :manufacturer, :cost)
         RETURNING id'
    );
    $spareStmt->execute([
        ':part_code' => 'UWM-PERF-VALVE',
        ':name' => 'Electroválvula de rendimiento UWM',
        ':category' => 'OTHER',
        ':manufacturer' => 'Ulka',
        ':cost' => 12.50,
    ]);
    $valvePartId = (int)$spareStmt->fetchColumn();

    $spareStmt->execute([
        ':part_code' => 'UWM-PERF-FILTER',
        ':name' => 'Filtro de rendimiento UWM',
        ':category' => 'OTHER',
        ':manufacturer' => 'Fluid-o-Tech',
        ':cost' => 4.20,
    ]);
    $filterPartId = (int)$spareStmt->fetchColumn();

    $pdo->prepare(
        'INSERT INTO technician_van_stocks (technician_id, spare_part_id, quantity_available, min_threshold)
         VALUES (:technician_id, :part_id, 10, 2)'
    )->execute([':technician_id' => $technicianId, ':part_id' => $valvePartId]);

    $model = 'UWM PERF MODEL';
    $modelKey = 'uwm perf model';

    $ruleDefinitions = [
        [
            'component_code' => 'PERF_GROUP',
            'component_name' => 'Grupo de café de rendimiento',
            'cycle_limit' => 1000,
            'max_interval_days' => 365,
            'spare_part_id' => null,
        ],
        [
            'component_code' => 'PERF_FILTER',
            'component_name' => 'Filtro de rendimiento',
            'cycle_limit' => 500,
            'max_interval_days' => null,
            'spare_part_id' => $filterPartId,
        ],
        [
            'component_code' => 'PERF_VALVE',
            'component_name' => 'Electroválvula de rendimiento',
            'cycle_limit' => 2500,
            'max_interval_days' => null,
            'spare_part_id' => $valvePartId,
        ],
        [
            'component_code' => 'PERF_MOTOR',
            'component_name' => 'Motor de rendimiento',
            'cycle_limit' => 800,
            'max_interval_days' => 730,
            'spare_part_id' => null,
        ],
    ];

    $ruleStmt = $pdo->prepare(
        'INSERT INTO machine_wear_component_rules (
            machine_model, machine_model_key, component_code, component_name,
            cycle_limit, warning_threshold_pct, max_interval_days, spare_part_id, created_by
         ) VALUES (
            :machine_model, :machine_model_key, :component_code, :component_name,
            :cycle_limit, 90, :max_interval_days, :spare_part_id, :created_by
         ) RETURNING id'
    );

    $ruleIds = [];
    $rulesById = [];
    foreach ($ruleDefinitions as $index => $rule) {
        $ruleStmt->execute([
            ':machine_model' => $model,
            ':machine_model_key' => $modelKey,
            ':component_code' => $rule['component_code'],
            ':component_name' => $rule['component_name'],
            ':cycle_limit' => $rule['cycle_limit'],
            ':max_interval_days' => $rule['max_interval_days'],
            ':spare_part_id' => $rule['spare_part_id'],
            ':created_by' => $coordinatorId,
        ]);
        $ruleId = (int)$ruleStmt->fetchColumn();
        $ruleIds[] = $ruleId;
        $rulesById[$ruleId] = $rule + ['id' => $ruleId];
    }

    $machineStmt = $pdo->prepare(
        "INSERT INTO machines (location_id, code, model, machine_type, floor_wing)
         VALUES (:location_id, :code, :model, 'SNACKS', 'Planta baja') RETURNING id"
    );
    $machineIds = [];
    $machineCodes = [];
    for ($i = 1; $i <= UWM_PERF_MACHINES; $i++) {
        $code = sprintf('UWM-PERF-%02d', $i);
        $machineStmt->execute([
            ':location_id' => $locationId,
            ':code' => $code,
            ':model' => $model,
        ]);
        $machineIds[$i] = (int)$machineStmt->fetchColumn();
        $machineCodes[$i] = $code;
    }

    $stateStmt = $pdo->prepare(
        "INSERT INTO machine_component_wear_states (
            machine_id, rule_id, exact_cycles_since_reset, provisional_estimated_cycles,
            has_exact_cycle_source, last_reset_at, last_reset_source
         ) VALUES (
            :machine_id, :rule_id, :exact_cycles, 0, TRUE, :last_reset_at, 'INITIAL_BASELINE'
         ) RETURNING id"
    );
    $cycleRatios = [0.96, 0.55, 1.00, 0.30];
    $states = [];
    $statesByMachine = [];
    $lastResetAt = '2026-11-20 09:00:00+00';
    foreach ($machineIds as $index => $machineId) {
        foreach ($ruleIds as $ruleIndex => $ruleId) {
            $limit = (int)$ruleDefinitions[$ruleIndex]['cycle_limit'];
            $cycles = (int)floor($limit * $cycleRatios[$ruleIndex]);
            $stateStmt->execute([
                ':machine_id' => $machineId,
                ':rule_id' => $ruleId,
                ':exact_cycles' => $cycles,
                ':last_reset_at' => $lastResetAt,
            ]);
            $stateId = (int)$stateStmt->fetchColumn();
            $states[$machineId][$ruleId] = $stateId;
            $statesByMachine[$machineId][$ruleIndex] = [
                'state_id' => $stateId,
                'cycles' => $cycles,
            ];
        }
    }

    // Historial de la máquina objetivo: 30 lecturas activas de Coordinación.
    $targetIndex = 1;
    $targetMachineId = $machineIds[$targetIndex];
    $targetMachineCode = $machineCodes[$targetIndex];
    $readingStmt = $pdo->prepare(
        "INSERT INTO machine_usage_readings (
            reading_code, machine_id, machine_code_snapshot, source, status,
            counter_value, previous_reading_id, delta_cycles, delta_source,
            recorded_by, recorded_by_role_snapshot, recorded_by_name_snapshot, notes, captured_at
         ) VALUES (
            :reading_code, :machine_id, :machine_code, 'MANUAL_COORDINATOR', 'ACTIVE',
            :counter_value, :previous_reading_id, :delta_cycles, :delta_source,
            :recorded_by, 'COORDINATOR', :recorded_by_name, :notes, :captured_at
         ) RETURNING id"
    );
    $baseCaptured = new DateTimeImmutable('2026-11-25 08:00:00+00');
    $previousReadingId = null;
    $targetBaselineReadingId = 0;
    $targetBaselineCapturedAt = '';
    for ($i = 0; $i < 30; $i++) {
        $capturedAt = $baseCaptured->modify('+' . $i . ' hours')->format('Y-m-d H:i:sP');
        $readingStmt->execute([
            ':reading_code' => sprintf('USR-2026-%04d', $i + 1),
            ':machine_id' => $targetMachineId,
            ':machine_code' => $targetMachineCode,
            ':counter_value' => 1000 + ($i * 10),
            ':previous_reading_id' => $previousReadingId,
            ':delta_cycles' => $i === 0 ? 0 : 10,
            ':delta_source' => $i === 0 ? 'INITIAL_BASELINE' : 'PREVIOUS_READING',
            ':recorded_by' => $coordinatorId,
            ':recorded_by_name' => 'Coordinación Rendimiento UWM',
            ':notes' => 'Lectura histórica de certificación RNF-01.',
            ':captured_at' => $capturedAt,
        ]);
        $insertedReadingId = (int)$readingStmt->fetchColumn();
        if ($i === 0) {
            $targetBaselineReadingId = $insertedReadingId;
            $targetBaselineCapturedAt = $capturedAt;
        }
        $previousReadingId = $insertedReadingId;
    }

    // Cada estado con fuente exacta debe anclarse a una lectura real del mismo
    // motor; la hidratación rechaza `has_exact_cycle_source = TRUE` sin ancla.
    $baselineCapturedAt = '2026-11-20 09:00:00+00';
    $anchorReadingIds = [$targetMachineId => $targetBaselineReadingId];
    $anchorReadingAts = [$targetMachineId => $targetBaselineCapturedAt];
    foreach ($machineIds as $index => $machineId) {
        if ($machineId === $targetMachineId) {
            continue;
        }

        $readingStmt->execute([
            ':reading_code' => sprintf('USR-2026-%04d', 1000 + $index),
            ':machine_id' => $machineId,
            ':machine_code' => $machineCodes[$index],
            ':counter_value' => 1000,
            ':previous_reading_id' => null,
            ':delta_cycles' => 0,
            ':delta_source' => 'INITIAL_BASELINE',
            ':recorded_by' => $coordinatorId,
            ':recorded_by_name' => 'Coordinación Rendimiento UWM',
            ':notes' => 'Lectura base de certificación RNF-01.',
            ':captured_at' => $baselineCapturedAt,
        ]);
        $anchorReadingIds[$machineId] = (int)$readingStmt->fetchColumn();
        $anchorReadingAts[$machineId] = $baselineCapturedAt;
    }

    $anchorStateStmt = $pdo->prepare(
        'UPDATE machine_component_wear_states
            SET last_exact_reading_id = :reading_id,
                last_exact_reading_at = :captured_at,
                last_reading_id = :reading_id,
                last_reading_at = :captured_at
          WHERE machine_id = :machine_id'
    );
    foreach ($machineIds as $machineId) {
        $anchorStateStmt->execute([
            ':reading_id' => $anchorReadingIds[$machineId],
            ':captured_at' => $anchorReadingAts[$machineId],
            ':machine_id' => $machineId,
        ]);
    }

    $orderStmt = $pdo->prepare(
        "INSERT INTO preventive_orders (
            order_code, machine_id, location_id, assigned_technician_id,
            status, order_type, scheduled_date, due_date, notes
         ) VALUES (
            :order_code, :machine_id, :location_id, :technician_id,
            'SCHEDULED', 'USAGE_WEAR', '2026-12-02', '2026-12-10', 'Orden de certificación RNF-01.'
         ) RETURNING id"
    );
    $itemStmt = $pdo->prepare(
        'INSERT INTO preventive_order_wear_items (
            preventive_order_id, machine_wear_state_id, rule_id,
            component_code_snapshot, component_name_snapshot,
            spare_part_id_snapshot, spare_part_code_snapshot, spare_part_name_snapshot,
            cycle_limit_snapshot, warning_threshold_pct_snapshot, max_interval_days_snapshot,
            cycles_at_trigger, days_since_reset_at_trigger, trigger_stage
         ) VALUES (
            :order_id, :state_id, :rule_id,
            :component_code, :component_name,
            :spare_part_id, :spare_part_code, :spare_part_name,
            :cycle_limit, 90, :max_interval_days,
            :cycles_at_trigger, 10, :trigger_stage
         )'
    );

    $orderId = 0;
    for ($orderIndex = 1; $orderIndex <= 5; $orderIndex++) {
        $machineId = $machineIds[$orderIndex];
        $orderStmt->execute([
            ':order_code' => sprintf('UWM-PERF-ORD-%02d', $orderIndex),
            ':machine_id' => $machineId,
            ':location_id' => $locationId,
            ':technician_id' => $technicianId,
        ]);
        $currentOrderId = (int)$orderStmt->fetchColumn();
        if ($orderIndex === $targetIndex) {
            $orderId = $currentOrderId;
        }

        foreach ($ruleIds as $ruleIndex => $ruleId) {
            $rule = $rulesById[$ruleId];
            $state = $statesByMachine[$machineId][$ruleIndex];
            $sparePartId = $rule['spare_part_id'];
            $itemStmt->execute([
                ':order_id' => $currentOrderId,
                ':state_id' => $state['state_id'],
                ':rule_id' => $ruleId,
                ':component_code' => $rule['component_code'],
                ':component_name' => $rule['component_name'],
                ':spare_part_id' => $sparePartId,
                ':spare_part_code' => $sparePartId === null ? null : ($sparePartId === $valvePartId ? 'UWM-PERF-VALVE' : 'UWM-PERF-FILTER'),
                ':spare_part_name' => $sparePartId === null ? null : ($sparePartId === $valvePartId ? 'Electroválvula de rendimiento UWM' : 'Filtro de rendimiento UWM'),
                ':cycle_limit' => $rule['cycle_limit'],
                ':max_interval_days' => $rule['max_interval_days'],
                ':cycles_at_trigger' => $state['cycles'],
                ':trigger_stage' => $state['cycles'] >= $rule['cycle_limit'] ? 'CRITICAL_100' : 'WARNING_90',
            ]);
        }
    }

    $assert('1.1 Esquema aislado, 40 máquinas y 4 reglas sembradas', count($machineIds) === UWM_PERF_MACHINES && count($ruleIds) === 4);
    $assert('1.2 Orden USAGE_WEAR de la máquina objetivo localizada', $orderId > 0, 'order_id=' . $orderId);
    $assert('1.3 Historial inicial de 30 lecturas activas', (int)$pdo->query(
        'SELECT COUNT(*) FROM machine_usage_readings WHERE machine_id = ' . $targetMachineId . " AND status = 'ACTIVE'"
    )->fetchColumn() === 30);

    echo "\n--- 2. Autenticación y router real ---\n";

    $userRepo = new PdoUserRepository($pdo);
    $authService = new AuthService(new PdoLocationRepository($pdo), $userRepo);
    $coordinator = $userRepo->findById($coordinatorId);
    $technician = $userRepo->findById($technicianId);
    $restocker = $userRepo->findById($restockerId);
    $assert('2.1 Usuarios de Coordinación, Técnico y Reponedor resueltos', $coordinator !== null && $technician !== null && $restocker !== null);
    if ($coordinator === null || $technician === null || $restocker === null) {
        throw new RuntimeException('No se pudieron resolver los usuarios sembrados para la suite RNF-01.');
    }

    $coordinatorToken = $authService->generateInternalToken($coordinator);
    $technicianToken = $authService->generateInternalToken($technician);
    $restockerToken = $authService->generateInternalToken($restocker);
    $router = AppRouter::create();

    $dispatch = static function (
        string $method,
        string $path,
        array $query,
        array $body,
        string $token,
        array $params
    ) use ($router): Response {
        $request = new Request($method, $path, $query, $body, ['Authorization' => 'Bearer ' . $token]);
        if ($params !== []) {
            $request->setRouteParams($params);
        }

        return $router->dispatch($request);
    };

    $assert('2.2 Router de producción creado con el motor aislado', $router instanceof Router);

    echo "\n--- 3. Medición de latencia (mediana y p95 < 250 ms) ---\n";

    $measure = static function (string $label, int $expectedStatus, callable $call) use (&$assertions, &$failures, $assert): array {
        for ($warmup = 0; $warmup < UWM_PERF_WARMUP_RUNS; $warmup++) {
            $response = $call();
            if ($response->getStatusCode() !== $expectedStatus) {
                echo '  [FAIL] ' . $label . ' · calentamiento HTTP ' . $response->getStatusCode() . "\n";
                echo '         ' . substr($response->getBody(), 0, 600) . "\n";
                throw new RuntimeException('La ruta ' . $label . ' no responde ' . $expectedStatus . ' durante el calentamiento.');
            }
        }

        $times = [];
        $statuses = [];
        for ($sample = 0; $sample < UWM_PERF_SAMPLES; $sample++) {
            $start = hrtime(true);
            $response = $call();
            $times[] = (hrtime(true) - $start) / 1_000_000;
            $statuses[] = $response->getStatusCode();
        }

        $count = count($times);
        $sorted = $times;
        sort($sorted, SORT_NUMERIC);
        $median = $count % 2 === 1
            ? $sorted[intdiv($count, 2)]
            : ($sorted[intdiv($count, 2) - 1] + $sorted[intdiv($count, 2)]) / 2;
        $p95Index = max(0, (int)ceil(0.95 * $count) - 1);
        $p95 = $sorted[$p95Index];
        $max = $sorted[$count - 1];

        $allExpected = count(array_filter($statuses, static fn (int $status): bool => $status === $expectedStatus)) === $count;
        $assert($label . ' · las 20 muestras responden HTTP ' . $expectedStatus, $allExpected, 'estados=' . implode(',', array_unique($statuses)));
        $assert($label . ' · mediana < 250 ms', $median < UWM_PERF_BUDGET_MS, sprintf('mediana=%.1f ms', $median));
        $assert($label . ' · p95 < 250 ms', $p95 < UWM_PERF_BUDGET_MS, sprintf('p95=%.1f ms', $p95));

        printf("  %-58s mediana=%7.1f ms  p95=%7.1f ms  max=%7.1f ms\n", $label, $median, $p95, $max);

        return ['median' => $median, 'p95' => $p95, 'max' => $max];
    };

    $overview = $measure(
        'GET /api/coordinator/usage-wear/overview',
        200,
        static fn (): Response => $dispatch(
            'GET',
            '/api/coordinator/usage-wear/overview',
            [],
            [],
            $coordinatorToken,
            []
        )
    );

    $machineDetail = $measure(
        'GET /api/coordinator/machines/{id}/usage-wear',
        200,
        static fn (): Response => $dispatch(
            'GET',
            '/api/coordinator/machines/' . $targetMachineId . '/usage-wear',
            ['page' => 1, 'per_page' => 20],
            [],
            $coordinatorToken,
            ['machineId' => (string)$targetMachineId]
        )
    );

    $technicianDetail = $measure(
        'GET /api/technician/usage-wear/orders/{id}',
        200,
        static fn (): Response => $dispatch(
            'GET',
            '/api/technician/usage-wear/orders/' . $orderId,
            [],
            [],
            $technicianToken,
            ['id' => (string)$orderId]
        )
    );

    $restockerLatest = $measure(
        'GET /api/restocker/machines/{id}/usage-readings',
        200,
        static fn (): Response => $dispatch(
            'GET',
            '/api/restocker/machines/' . $targetMachineId . '/usage-readings',
            [],
            [],
            $restockerToken,
            ['machineId' => (string)$targetMachineId]
        )
    );

    $writeSequence = 0;
    $writeBase = new DateTimeImmutable('now - 60 seconds', new DateTimeZone('Europe/Madrid'));
    $technicianWrite = $measure(
        'POST /api/technician/machines/{id}/usage-readings',
        201,
        static function () use (&$writeSequence, $writeBase, $dispatch, $targetMachineId, $technicianToken): Response {
            $writeSequence++;
            $response = $dispatch(
                'POST',
                '/api/technician/machines/' . $targetMachineId . '/usage-readings',
                [],
                [
                    'counter_value' => 500000 + $writeSequence,
                    'captured_at' => $writeBase->modify('+' . $writeSequence . ' seconds')->format('Y-m-d H:i:sP'),
                    'notes' => 'Lectura de certificación de rendimiento RNF-01.',
                    'client_mutation_id' => 'uwm-perf-' . $writeSequence,
                ],
                $technicianToken,
                ['machineId' => (string)$targetMachineId]
            );

            return $response;
        }
    );

    echo "\n--- 4. Resumen de presupuesto ---\n";
    $results = [
        'Consola · overview' => $overview,
        'Consola · ficha de máquina' => $machineDetail,
        'Móvil · detalle de orden' => $technicianDetail,
        'Móvil · última lectura' => $restockerLatest,
        'Móvil · captura manual' => $technicianWrite,
    ];
    $worstMedian = 0.0;
    $worstP95 = 0.0;
    foreach ($results as $name => $result) {
        $worstMedian = max($worstMedian, $result['median']);
        $worstP95 = max($worstP95, $result['p95']);
        printf("  %-42s mediana=%7.1f ms  p95=%7.1f ms\n", $name, $result['median'], $result['p95']);
    }
    printf("\n  Peor mediana=%.1f ms · peor p95=%.1f ms · presupuesto=%.0f ms\n", $worstMedian, $worstP95, UWM_PERF_BUDGET_MS);
} catch (Throwable $exception) {
    $failures++;
    echo "\n[ERROR] " . $exception->getMessage() . "\n";
    echo $exception->getFile() . ':' . $exception->getLine() . "\n";
} finally {
    try {
        PostgresFixtureBuilder::dropIsolationSchema($pdo, UWM_PERF_SCHEMA);
        ConnectionFactory::reset();
    } catch (Throwable $cleanupException) {
        $failures++;
        echo '[ERROR] Limpieza del esquema aislado: ' . $cleanupException->getMessage() . "\n";
    }
}

echo "\n======================================================================\n";
echo " Aserciones: {$assertions} · Fallos: {$failures}\n";
echo "======================================================================\n";

exit($failures === 0 && $assertions > 0 ? 0 : 1);
