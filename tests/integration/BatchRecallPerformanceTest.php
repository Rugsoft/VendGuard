<?php

declare(strict_types=1);

/**
 * BatchRecallPerformanceTest · T-BRC-15 · RNF-01
 *
 * Certifica el presupuesto de latencia de `RNF-01` sobre las rutas de la
 * retirada sanitaria de lotes del Módulo 41 en PostgreSQL real:
 *
 *   1. **Radar.** `GET /api/coordinator/batch-recalls/preview` recorre el doble
 *      radar SQL sobre 60 máquinas con 120 carriles y 20 cargas recientes M34.
 *   2. **Consola.** Listado con KPIs, detalle de la campaña con 60 objetivos de
 *      máquina, Informe Consolidado A4 y exportación CSV UTF-8 BOM.
 *   3. **Criterio.** Tres pasadas de calentamiento y veinte muestras por ruta;
 *      se publican mediana, p95 y máximo. La mediana y el p95 deben quedar
 *      estrictamente por debajo de 250 ms.
 *
 * El escenario vive en un esquema aislado que se borra con `CASCADE` en el
 * `finally`, incluso si una aserción falla. Sin `PG_TEST_DSN` la suite responde
 * código 2 y no se omite en silencio.
 *
 * CATEGORÍA: `new_engine`. Exige PostgreSQL real y no forma parte de la batería
 * hermética. Uso:
 *   source deploy/local/postgres/.env.local && source deploy/local/postgres/.env.battery \
 *     && php tests/integration/BatchRecallPerformanceTest.php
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
const BRC_PERF_SCHEMA = 't_brc_perf_rnf01';

/** Presupuesto de respuesta de RNF-01, en milisegundos. */
const BRC_PERF_BUDGET_MS = 250.0;

/** Muestras medidas por ruta, después del calentamiento. */
const BRC_PERF_SAMPLES = 20;

/** Pasadas de calentamiento para no medir el plan en frío. */
const BRC_PERF_WARMUP_RUNS = 3;

/** Parque representativo: 60 máquinas, 2 carriles por máquina y 20 cargas M34. */
const BRC_PERF_MACHINES = 60;
const BRC_PERF_RECENT_LOADS = 20;

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;

$assert = static function (bool $ok, string $what, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [PASS] ' : '  [FAIL] ') . $what . ($detail !== '' ? ' · ' . $detail : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

echo "======================================================================\n";
echo " VENDGUARD · T-BRC-15 · Latencia de la retirada sanitaria (RNF-01)\n";
echo " Categoría: new_engine · PostgreSQL real · presupuesto 250 ms\n";
echo "======================================================================\n";

$pdo = null;
$residue = null;

try {
    ConnectionFactory::reset();
    $pdo = ConnectionFactory::getConnection();
    $pdo->query('SELECT 1');
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[CATEGORÍA NO EJECUTABLE] El motor nuevo no responde: " . $exception->getMessage() . "\n");
    exit(2);
}

try {
    echo "\n--- 1. Esquema aislado y parque poblado ---\n";

    PostgresFixtureBuilder::createIsolationSchema($pdo, BRC_PERF_SCHEMA);
    $schema = PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);
    $pdo->exec('SET search_path TO ' . BRC_PERF_SCHEMA . ', public');

    echo '  DDL base y ' . count($schema['migrations']) . " migraciones aplicadas.\n";

    $zone = PostgresFixtureBuilder::insertMinimumRow($pdo, 'operational_zones', [], '41', [
        'name' => 'Zona rendimiento T-BRC-15',
        'is_active' => true,
    ]);
    $zoneId = (int)$zone['id'];

    $location = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '41', [
        'zone_id' => $zoneId,
        'name' => 'Sede rendimiento T-BRC-15',
        'latitude' => 40.4168,
        'longitude' => -3.7038,
    ]);
    $locationId = (int)$location['id'];

    $coordinator = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '41', [
        'role' => 'COORDINATOR',
        'name' => 'Coordinación rendimiento T-BRC-15',
    ]);
    $restocker = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '42', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor rendimiento T-BRC-15',
    ]);
    $coordinatorId = (int)$coordinator['id'];
    $restockerId = (int)$restocker['id'];

    $product = PostgresFixtureBuilder::insertMinimumRow($pdo, 'vending_products', [], '41', [
        'sku' => 'BRC-PERF-PROD',
        'name' => 'Yogur de certificación RNF-01',
        'category' => 'PERISHABLE_FOOD',
        'unit_type' => 'UNIT',
        'requires_cold_chain' => true,
        'max_shelf_life_days' => 30,
        'unit_cost_eur' => 2.50,
        'sale_price_eur' => 4.00,
    ]);
    $productId = (int)$product['id'];

    $recallBatch = 'BRC-PERF-LOTE';
    $otherBatch = 'BRC-PERF-OTRO';

    $machineStmt = $pdo->prepare(
        "INSERT INTO machines (location_id, code, model, machine_type, floor_wing, sanitary_status)
         VALUES (:location_id, :code, 'BRC PERF MODEL', 'COMBO', 'Planta baja', 'OK') RETURNING id"
    );
    $slotStmt = $pdo->prepare(
        'INSERT INTO machine_planogram_slots
            (machine_id, slot_code, product_id, max_capacity, current_estimated_qty,
             current_batch_code, current_expiration_date)
         VALUES (:machine_id, :slot_code, :product_id, 10, :qty, :batch, :expiration)
         RETURNING id'
    );
    $visitStmt = $pdo->prepare(
        "INSERT INTO machine_restock_visits
            (visit_code, machine_id, restocker_id, status, started_at, completed_at,
             cabin_temp_celsius, client_mutation_id)
         VALUES (:visit_code, :machine_id, :restocker_id, 'COMPLETED', :started, :completed, 3.5, :mutation)
         RETURNING id"
    );
    $visitItemStmt = $pdo->prepare(
        'INSERT INTO machine_restock_visit_items
            (visit_id, slot_id, slot_code, product_id, qty_before, qty_added, qty_after, loaded_batch_code)
         VALUES (:visit_id, :slot_id, :slot_code, :product_id, 0, 3, 3, :batch)'
    );

    $machineIds = [];
    $slotKeys = [];
    $visitCount = 0;
    $visitAt = '2026-12-01 10:00:00+00';

    for ($i = 1; $i <= BRC_PERF_MACHINES; $i++) {
        $machineStmt->execute([
            ':location_id' => $locationId,
            ':code' => sprintf('BRC-PERF-%03d', $i),
        ]);
        $machineId = (int)$machineStmt->fetchColumn();
        $machineIds[] = $machineId;

        if ($i <= BRC_PERF_MACHINES - BRC_PERF_RECENT_LOADS) {
            $slotStmt->execute([
                ':machine_id' => $machineId,
                ':slot_code' => 'A1',
                ':product_id' => $productId,
                ':qty' => 5,
                ':batch' => $recallBatch,
                ':expiration' => '2027-01-10',
            ]);
            $slotKeys[$machineId] = ['direct_slot' => (int)$slotStmt->fetchColumn()];
        }

        $slotStmt->execute([
            ':machine_id' => $machineId,
            ':slot_code' => 'B1',
            ':product_id' => $productId,
            ':qty' => 4,
            ':batch' => $otherBatch,
            ':expiration' => '2027-02-10',
        ]);
        $slotKeys[$machineId]['mixed_slot'] = (int)$slotStmt->fetchColumn();
    }

    for ($i = 1; $i <= BRC_PERF_RECENT_LOADS; $i++) {
        $machineId = $machineIds[(BRC_PERF_MACHINES - BRC_PERF_RECENT_LOADS) + $i - 1];
        $visitStmt->execute([
            ':visit_code' => sprintf('MRV-2026-%04d', 9500 + $i),
            ':machine_id' => $machineId,
            ':restocker_id' => $restockerId,
            ':started' => $visitAt,
            ':completed' => $visitAt,
            ':mutation' => sprintf('BRC-PERF-%04d', 9500 + $i),
        ]);
        $visitId = (int)$visitStmt->fetchColumn();
        $visitItemStmt->execute([
            ':visit_id' => $visitId,
            ':slot_id' => $slotKeys[$machineId]['mixed_slot'],
            ':slot_code' => 'B1',
            ':product_id' => $productId,
            ':batch' => $recallBatch,
        ]);
        $visitCount++;
    }

    $vanStockStmt = $pdo->prepare(
        'INSERT INTO restocker_van_product_stocks
            (restocker_id, product_id, batch_code, expiration_date, quantity_available)
         VALUES (:restocker_id, :product_id, :batch, :expiration, 10)
         RETURNING id'
    );
    $vanStockStmt->execute([
        ':restocker_id' => $restockerId,
        ':product_id' => $productId,
        ':batch' => $recallBatch,
        ':expiration' => '2027-01-10',
    ]);
    $vanStockId = (int)$vanStockStmt->fetchColumn();

    $order = PostgresFixtureBuilder::insertMinimumRow($pdo, 'product_loading_orders', [
        'users' => $restocker,
    ], '41', [
        'order_code' => 'PLO-2026-9501',
        'restocker_id' => $restockerId,
        'created_by' => $restockerId,
        'status' => 'PENDING_PICKING',
    ]);
    $orderId = (int)$order['id'];

    $orderItemStmt = $pdo->prepare(
        'INSERT INTO product_loading_order_items
            (order_id, product_id, requested_qty, dispatched_qty, batch_code, is_active)
         VALUES (:order_id, :product_id, 8, 8, :batch, TRUE)
         RETURNING id'
    );
    $orderItemStmt->execute([
        ':order_id' => $orderId,
        ':product_id' => $productId,
        ':batch' => $recallBatch,
    ]);
    $orderItemId = (int)$orderItemStmt->fetchColumn();

    $assert(count($machineIds) === BRC_PERF_MACHINES, '1.1 Parque de 60 máquinas sembrado', 'machines=' . count($machineIds));
    $assert($visitCount === BRC_PERF_RECENT_LOADS, '1.2 Veinte cargas recientes M34 del lote', 'visits=' . $visitCount);
    $assert($vanStockId > 0 && $orderItemId > 0, '1.3 Stock de furgoneta y línea M33 sembrados');

    echo "\n--- 2. Autenticación y router real ---\n";

    $users = new PdoUserRepository($pdo);
    $auth = new AuthService(new PdoLocationRepository($pdo), $users);
    $coordinatorUser = $users->findById($coordinatorId);
    $assert($coordinatorUser !== null, '2.1 Usuario de Coordinación resuelto');
    if ($coordinatorUser === null) {
        throw new RuntimeException('No se pudo resolver el usuario de Coordinación de la suite RNF-01.');
    }

    $coordinatorToken = $auth->generateInternalToken($coordinatorUser);
    $router = AppRouter::create();
    $assert($router instanceof Router, '2.2 Router de producción creado con el motor aislado');

    $dispatch = static function (
        string $method,
        string $path,
        array $query,
        array $body,
        array $params
    ) use ($router, $coordinatorToken): Response {
        $request = new Request($method, $path, $query, $body, ['Authorization' => 'Bearer ' . $coordinatorToken]);
        if ($params !== []) {
            $request->setRouteParams($params);
        }

        return $router->dispatch($request);
    };

    echo "\n--- 3. Radar de doble impacto (preview) ---\n";

    $previewResponse = $dispatch(
        'GET',
        '/api/coordinator/batch-recalls/preview',
        ['product_id' => $productId, 'batch_code' => $recallBatch],
        [],
        []
    );
    $previewBody = json_decode($previewResponse->getBody(), true);
    $previewSummary = is_array($previewBody['data']['summary'] ?? null) ? $previewBody['data']['summary'] : [];
    $assert(
        $previewResponse->getStatusCode() === 200
        && ($previewSummary['machines_total'] ?? null) === BRC_PERF_MACHINES
        && ($previewSummary['machines_direct'] ?? null) === BRC_PERF_MACHINES - BRC_PERF_RECENT_LOADS
        && ($previewSummary['machines_mixed'] ?? null) === BRC_PERF_RECENT_LOADS
        && ($previewSummary['van_stocks_total'] ?? null) === 1
        && ($previewSummary['loading_order_items_total'] ?? null) === 1,
        '3.1 El radar localiza 60 máquinas (20 por carga reciente M34), 1 furgoneta y 1 línea M33',
        'status=' . $previewResponse->getStatusCode() . ' summary=' . json_encode($previewSummary)
    );

    echo "\n--- 4. Medición de latencia (mediana y p95 < 250 ms) ---\n";

    $measure = static function (string $label, int $expectedStatus, callable $call) use (&$assertions, &$failures, $assert): array {
        for ($warmup = 0; $warmup < BRC_PERF_WARMUP_RUNS; $warmup++) {
            $response = $call();
            if ($response->getStatusCode() !== $expectedStatus) {
                echo '  [FAIL] ' . $label . ' · calentamiento HTTP ' . $response->getStatusCode() . "\n";
                echo '         ' . substr($response->getBody(), 0, 600) . "\n";
                throw new RuntimeException('La ruta ' . $label . ' no responde ' . $expectedStatus . ' durante el calentamiento.');
            }
        }

        $times = [];
        $statuses = [];
        for ($sample = 0; $sample < BRC_PERF_SAMPLES; $sample++) {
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
        $p95 = $sorted[max(0, (int)ceil(0.95 * $count) - 1)];
        $max = $sorted[$count - 1];

        $allExpected = count(array_filter($statuses, static fn (int $status): bool => $status === $expectedStatus)) === $count;
        $assert($allExpected, $label . ' · las 20 muestras responden HTTP ' . $expectedStatus, 'estados=' . implode(',', array_unique($statuses)));
        $assert($median < BRC_PERF_BUDGET_MS, $label . ' · mediana < 250 ms', sprintf('mediana=%.1f ms', $median));
        $assert($p95 < BRC_PERF_BUDGET_MS, $label . ' · p95 < 250 ms', sprintf('p95=%.1f ms', $p95));

        printf("  %-54s mediana=%7.1f ms  p95=%7.1f ms  max=%7.1f ms\n", $label, $median, $p95, $max);

        return ['median' => $median, 'p95' => $p95, 'max' => $max];
    };

    $previewPerformance = $measure(
        'GET /api/coordinator/batch-recalls/preview',
        200,
        static fn (): Response => $dispatch(
            'GET',
            '/api/coordinator/batch-recalls/preview',
            ['product_id' => $productId, 'batch_code' => $recallBatch],
            [],
            []
        )
    );

    echo "\n--- 5. Activación y rutas de consola bajo el parque poblado ---\n";

    $createResponse = $dispatch('POST', '/api/coordinator/batch-recalls', [], [
        'product_id' => $productId,
        'batch_code' => $recallBatch,
        'alert_reason' => 'Alerta de proveedor por listeria en el lote de certificación RNF-01.',
        'supplier_reference' => 'PROV-RNF-01',
    ], []);
    $createBody = json_decode($createResponse->getBody(), true);
    $createData = is_array($createBody['data'] ?? null) ? $createBody['data'] : [];
    $campaignId = (int)($createData['campaign']['id'] ?? 0);
    $assert(
        $createResponse->getStatusCode() === 201
        && $campaignId > 0
        && ($createData['counts']['machine_targets'] ?? null) === BRC_PERF_MACHINES
        && ($createData['counts']['van_targets'] ?? null) === 2,
        '5.1 Activación atómica con 60 objetivos de máquina y 2 de furgoneta',
        'status=' . $createResponse->getStatusCode() . ' id=' . $campaignId . ' counts=' . json_encode($createData['counts'] ?? [])
    );

    $listPerformance = $measure(
        'GET /api/coordinator/batch-recalls',
        200,
        static fn (): Response => $dispatch(
            'GET',
            '/api/coordinator/batch-recalls',
            ['status' => 'ACTIVE'],
            [],
            []
        )
    );

    $detailPerformance = $measure(
        'GET /api/coordinator/batch-recalls/{id}',
        200,
        static fn (): Response => $dispatch(
            'GET',
            '/api/coordinator/batch-recalls/' . $campaignId,
            [],
            [],
            ['id' => (string)$campaignId]
        )
    );

    $reportPerformance = $measure(
        'GET /api/coordinator/batch-recalls/{id}/report',
        200,
        static fn (): Response => $dispatch(
            'GET',
            '/api/coordinator/batch-recalls/' . $campaignId . '/report',
            [],
            [],
            ['id' => (string)$campaignId]
        )
    );

    $csvPerformance = $measure(
        'GET /api/coordinator/batch-recalls/export-csv',
        200,
        static fn (): Response => $dispatch(
            'GET',
            '/api/coordinator/batch-recalls/export-csv',
            ['campaign_id' => $campaignId],
            [],
            []
        )
    );

    $csvResponse = $dispatch(
        'GET',
        '/api/coordinator/batch-recalls/export-csv',
        ['campaign_id' => $campaignId],
        [],
        []
    );
    $assert(
        str_starts_with($csvResponse->getBody(), "\xEF\xBB\xBF"),
        '5.2 El CSV conserva el BOM UTF-8 bajo el parque poblado'
    );

    echo "\n--- 6. Resumen de presupuesto ---\n";
    $results = [
        'Radar · preview' => $previewPerformance,
        'Consola · listado y KPIs' => $listPerformance,
        'Consola · detalle' => $detailPerformance,
        'Consola · Informe A4' => $reportPerformance,
        'Consola · CSV BOM' => $csvPerformance,
    ];
    $worstMedian = 0.0;
    $worstP95 = 0.0;
    foreach ($results as $name => $result) {
        $worstMedian = max($worstMedian, $result['median']);
        $worstP95 = max($worstP95, $result['p95']);
        printf("  %-42s mediana=%7.1f ms  p95=%7.1f ms\n", $name, $result['median'], $result['p95']);
    }
    printf("\n  Peor mediana=%.1f ms · peor p95=%.1f ms · presupuesto=%.0f ms\n", $worstMedian, $worstP95, BRC_PERF_BUDGET_MS);
} catch (Throwable $exception) {
    $failures++;
    echo "\n[ERROR] " . $exception->getMessage() . "\n";
    echo $exception->getFile() . ':' . $exception->getLine() . "\n";
} finally {
    try {
        if (is_object($pdo)) {
            PostgresFixtureBuilder::dropIsolationSchema($pdo, BRC_PERF_SCHEMA);
            $residueStmt = $pdo->prepare('SELECT schema_name FROM information_schema.schemata WHERE schema_name = :schema');
            $residueStmt->execute([':schema' => BRC_PERF_SCHEMA]);
            $residue = $residueStmt->fetchColumn();
        }
        ConnectionFactory::reset();
    } catch (Throwable $cleanupException) {
        $failures++;
        echo '[ERROR] Limpieza del esquema aislado: ' . $cleanupException->getMessage() . "\n";
    }

    $assert(
        $residue === null || $residue === false,
        '6.0 Esquema aislado eliminado sin residuo',
        'residuo=' . json_encode($residue)
    );
}

echo "\n======================================================================\n";
echo " Aserciones: {$assertions} · Fallos: {$failures}\n";
echo "======================================================================\n";

exit($failures === 0 && $assertions > 0 ? 0 : 1);
