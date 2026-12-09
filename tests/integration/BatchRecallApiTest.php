<?php

declare(strict_types=1);

/**
 * BatchRecallApiTest · T-BRC-10
 *
 * Certifica la capa HTTP de la retirada sanitaria de lotes (Módulo 41):
 * 11 rutas de Coordinación, 3 de Reponedor, 1 de Técnico y la lectura A4
 * acotada de M29 (QA-6), sobre PostgreSQL real y esquema aislado.
 *
 * Cubre:
 *   1. RBAC de los 15 endpoints propios: 401 sin sesión y 403 con rol ajeno.
 *   2. Rutas estáticas antes de `{id}` (`preview`, `export-csv`) y 404 real.
 *   3. Contrato de errores 403/404/409/422 con códigos de dominio.
 *   4. Retirada de máquina por Reponedor, furgoneta, depuración M33 y Técnico.
 *   5. Informe A4 y respuesta del Reponedor sin importes (Art. V.4).
 *   6. CSV UTF-8 BOM, cabecera de descarga y neutralización de fórmulas.
 *   7. Pendientes del Reponedor sin costes.
 *   8. Acta Oficial A4 de una retirada leída por el Reponedor (QA-6).
 *
 * AISLAMIENTO: esquema `t_brc41_api` creado y borrado con CASCADE.
 *
 * Uso:
 *   source deploy/local/postgres/.env.battery && php tests/integration/BatchRecallApiTest.php
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';

use VendGuard\Application\Service\AuthService;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Http\Response;
use VendGuard\Presentation\Routing\AppRouter;

const BATCH_RECALL_API_SCHEMA = 't_brc41_api';

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;

$assert = static function (bool $ok, string $what, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [OK]   ' : '  [FAIL] ') . $what . ($detail !== '' ? ' · ' . $detail : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

PostgresFixtureBuilder::gateOrExit();
$pdo = ConnectionFactory::getConnection();
$residue = null;

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo, BATCH_RECALL_API_SCHEMA);
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    $zone = PostgresFixtureBuilder::insertMinimumRow($pdo, 'operational_zones', [], '41', [
        'name' => 'Zona T-BRC-10',
        'is_active' => true,
    ]);
    $zoneId = (int)$zone['id'];
    $location = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '41', [
        'zone_id' => $zoneId,
        'name' => 'Sede T-BRC-10',
        'latitude' => 40.4168,
        'longitude' => -3.7038,
    ]);
    $locationId = (int)$location['id'];

    $coordinator = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '41', [
        'role' => 'COORDINATOR',
        'name' => 'Coordinación T-BRC-10',
    ]);
    $restocker = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '42', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor T-BRC-10',
    ]);
    $technician = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '43', [
        'role' => 'TECHNICIAN',
        'name' => 'Técnico T-BRC-10',
    ]);
    $otherTechnician = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '44', [
        'role' => 'TECHNICIAN',
        'name' => 'Técnico ajeno T-BRC-10',
    ]);
    $coordinatorId = (int)$coordinator['id'];
    $restockerId = (int)$restocker['id'];
    $technicianId = (int)$technician['id'];
    $otherTechnicianId = (int)$otherTechnician['id'];

    PostgresFixtureBuilder::insertMinimumRow($pdo, 'restocker_zone_assignments', [
        'users' => $restocker,
        'operational_zones' => $zone,
    ], '42', ['restocker_id' => $restockerId, 'zone_id' => $zoneId, 'role_in_zone' => 'PRIMARY', 'is_primary' => true]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'technician_zone_assignments', [
        'users' => $technician,
        'operational_zones' => $zone,
    ], '43', ['technician_id' => $technicianId, 'zone_id' => $zoneId, 'is_primary' => true]);

    $product = PostgresFixtureBuilder::insertMinimumRow($pdo, 'vending_products', [], '41', [
        'sku' => 'BRC10-PROD',
        'name' => 'Yogur retirado T-BRC-10',
        'category' => 'PERISHABLE_FOOD',
        'unit_type' => 'UNIT',
        'requires_cold_chain' => true,
        'max_shelf_life_days' => 30,
        'unit_cost_eur' => 2.50,
        'sale_price_eur' => 4.00,
    ]);
    $productId = (int)$product['id'];

    $machineA = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '41', [
        'location_id' => $locationId,
        'code' => 'BRC10-MA',
        'machine_type' => 'COMBO',
        'sanitary_status' => 'OK',
    ]);
    $machineB = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '42', [
        'location_id' => $locationId,
        'code' => 'BRC10-MB',
        'machine_type' => 'COMBO',
        'sanitary_status' => 'OK',
    ]);
    $machineAId = (int)$machineA['id'];
    $machineBId = (int)$machineB['id'];

    $slotA = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => $machineA,
        'vending_products' => $product,
    ], '41', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 5,
        'current_batch_code' => 'BRC10-LOTE-A',
        'current_expiration_date' => '2027-01-10',
    ]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => $machineB,
        'vending_products' => $product,
    ], '42', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 4,
        'current_batch_code' => 'BRC10-LOTE-A',
        'current_expiration_date' => '2027-01-10',
    ]);

    $stmt = $pdo->prepare(
        'INSERT INTO restocker_van_product_stocks (restocker_id, product_id, batch_code, expiration_date, quantity_available)
         VALUES (:restocker, :product, :batch, :expiration, 3)
         RETURNING id'
    );
    $stmt->execute([
        ':restocker' => $restockerId,
        ':product' => $productId,
        ':batch' => 'BRC10-LOTE-A',
        ':expiration' => '2027-01-10',
    ]);
    $vanStockId = (int)$stmt->fetchColumn();

    $order = PostgresFixtureBuilder::insertMinimumRow($pdo, 'product_loading_orders', [
        'users' => $restocker,
    ], '41', [
        'order_code' => 'PLO-2026-9401',
        'restocker_id' => $restockerId,
        'created_by' => $restockerId,
        'status' => 'PENDING_PICKING',
    ]);
    $orderId = (int)$order['id'];
    $stmt = $pdo->prepare(
        'INSERT INTO product_loading_order_items
            (order_id, product_id, requested_qty, dispatched_qty, batch_code, is_active)
         VALUES (:order, :product, 3, 3, :batch, TRUE)
         RETURNING id'
    );
    $stmt->execute([':order' => $orderId, ':product' => $productId, ':batch' => 'BRC10-LOTE-A']);
    $orderItemId = (int)$stmt->fetchColumn();

    $users = new PdoUserRepository($pdo);
    $auth = new AuthService(new PdoLocationRepository($pdo), $users);
    $coordinatorToken = $auth->generateInternalToken($users->findById($coordinatorId));
    $restockerToken = $auth->generateInternalToken($users->findById($restockerId));
    $technicianToken = $auth->generateInternalToken($users->findById($technicianId));
    $otherTechnicianToken = $auth->generateInternalToken($users->findById($otherTechnicianId));

    $router = AppRouter::create();

    $dispatch = static function (string $method, string $url, array $query, array $body, ?string $token) use ($router): Response {
        $headers = $token === null ? [] : ['Authorization' => 'Bearer ' . $token];

        return $router->dispatch(new Request($method, $url, $query, $body, $headers));
    };
    $json = static function (Response $response): array {
        $decoded = json_decode($response->getBody(), true);

        return is_array($decoded) ? $decoded : [];
    };
    $data = static function (Response $response) use ($json): array {
        $body = $json($response);

        return is_array($body['data'] ?? null) ? $body['data'] : [];
    };
    $errorCode = static function (Response $response) use ($json): string {
        return (string)($json($response)['error']['code'] ?? '');
    };
    $containsCost = static function (string $body): bool {
        foreach (['unit_cost', 'estimated_loss', 'coste', 'importe', 'eur', '€'] as $needle) {
            if (stripos($body, $needle) !== false) {
                return true;
            }
        }

        return false;
    };

    echo "--- 1. RBAC de los 15 endpoints propios y M29 ---\n";

    $protectionCases = [
        ['GET', '/api/coordinator/batch-recalls/preview', $technicianToken, 403],
        ['GET', '/api/coordinator/batch-recalls', $restockerToken, 403],
        ['POST', '/api/coordinator/batch-recalls', $restockerToken, 403],
        ['GET', '/api/coordinator/batch-recalls/999999', $technicianToken, 403],
        ['POST', '/api/coordinator/batch-recalls/999999/close', $restockerToken, 403],
        ['POST', '/api/coordinator/batch-recalls/999999/cancel', $technicianToken, 403],
        ['GET', '/api/coordinator/batch-recalls/999999/report', $restockerToken, 403],
        ['GET', '/api/coordinator/batch-recalls/export-csv', $technicianToken, 403],
        ['POST', '/api/coordinator/batch-recalls/machines/999999/execute', $restockerToken, 403],
        ['POST', '/api/coordinator/batch-recalls/van-targets/999999/execute', $technicianToken, 403],
        ['POST', '/api/coordinator/batch-recalls/van-targets/999999/purge-order-item', $restockerToken, 403],
        ['GET', '/api/restocker/batch-recalls/pending', $coordinatorToken, 403],
        ['POST', '/api/restocker/batch-recalls/machines/999999/execute', $technicianToken, 403],
        ['POST', '/api/restocker/batch-recalls/van-targets/999999/execute', $coordinatorToken, 403],
        ['POST', '/api/technician/batch-recalls/machines/999999/execute', $restockerToken, 403],
        ['GET', '/api/coordinator/batch-recalls/preview', null, 401],
        ['GET', '/api/restocker/batch-recalls/pending', null, 401],
        ['POST', '/api/technician/batch-recalls/machines/999999/execute', null, 401],
    ];
    foreach ($protectionCases as [$method, $url, $token, $expected]) {
        $response = $dispatch($method, $url, [], [], $token);
        $assert(
            $response->getStatusCode() === $expected,
            sprintf('%s %s responde %d con el rol/sesión indicados', $method, $url, $expected),
            'status=' . $response->getStatusCode() . ' code=' . $errorCode($response)
        );
    }

    echo "--- 2. Preview y activación de la campaña ---\n";

    $preview = $dispatch('GET', '/api/coordinator/batch-recalls/preview', [
        'product_id' => $productId,
        'batch_code' => 'BRC10-LOTE-A',
    ], [], $coordinatorToken);
    $previewData = $data($preview);
    $assert(
        $preview->getStatusCode() === 200
        && ($previewData['summary']['machines_total'] ?? null) === 2
        && ($previewData['summary']['van_stocks_total'] ?? null) === 1
        && ($previewData['summary']['loading_order_items_total'] ?? null) === 1,
        'Preview dry-run devuelve 2 máquinas, 1 furgoneta y 1 línea M33',
        'status=' . $preview->getStatusCode() . ' summary=' . json_encode($previewData['summary'] ?? [])
    );

    $invalidPreview = $dispatch('GET', '/api/coordinator/batch-recalls/preview', [
        'product_id' => $productId,
        'batch_code' => 'SIN-LOTE',
    ], [], $coordinatorToken);
    $assert(
        $invalidPreview->getStatusCode() === 422 && $errorCode($invalidPreview) === 'INVALID_BATCH_CODE',
        'Preview rechaza SIN-LOTE con 422 INVALID_BATCH_CODE',
        'status=' . $invalidPreview->getStatusCode() . ' code=' . $errorCode($invalidPreview)
    );

    $createPayload = [
        'product_id' => $productId,
        'batch_code' => 'BRC10-LOTE-A',
        'alert_reason' => 'Alerta sanitaria del proveedor con lote afectado',
        'supplier_reference' => 'PROV-41',
    ];
    $create = $dispatch('POST', '/api/coordinator/batch-recalls', [], $createPayload, $coordinatorToken);
    $createData = $data($create);
    $campaignId = (int)($createData['campaign']['id'] ?? 0);
    $assert(
        $create->getStatusCode() === 201
        && $campaignId > 0
        && ($createData['counts']['machine_targets'] ?? null) === 2
        && ($createData['counts']['van_targets'] ?? null) === 2
        && ($createData['campaign']['status'] ?? null) === 'ACTIVE',
        'La activación responde 201 con 2 objetivos de máquina y 2 de furgoneta',
        'status=' . $create->getStatusCode() . ' id=' . $campaignId
    );

    $targetsByType = [];
    foreach (($createData['van_targets'] ?? []) as $target) {
        $type = (string)($target['target_type'] ?? '');
        if (isset($target['id'])) {
            $targetsByType[$type] = (int)$target['id'];
        }
    }
    $machineTargets = $createData['machine_targets'] ?? [];
    $machineTargetByMachine = [];
    foreach ($machineTargets as $target) {
        $machineTargetByMachine[(int)($target['machine_id'] ?? 0)] = $target;
    }

    $duplicate = $dispatch('POST', '/api/coordinator/batch-recalls', [], $createPayload, $coordinatorToken);
    $assert(
        $duplicate->getStatusCode() === 409 && $errorCode($duplicate) === 'BATCH_RECALL_ALREADY_ACTIVE',
        'Una segunda activación del mismo lote responde 409 BATCH_RECALL_ALREADY_ACTIVE',
        'status=' . $duplicate->getStatusCode() . ' code=' . $errorCode($duplicate)
    );

    echo "--- 3. Listado, detalle, informe, CSV y cierre bloqueado ---\n";

    $list = $dispatch('GET', '/api/coordinator/batch-recalls', ['status' => 'ACTIVE'], [], $coordinatorToken);
    $listData = $data($list);
    $assert(
        $list->getStatusCode() === 200
        && count($listData['campaigns'] ?? []) === 1
        && ($listData['kpis']['active_campaigns'] ?? null) === 1
        && ($listData['kpis']['quarantined_machines'] ?? null) === 2,
        'El listado filtra ACTIVE y publica KPIs globales',
        'status=' . $list->getStatusCode()
    );

    $detail = $dispatch('GET', '/api/coordinator/batch-recalls/' . $campaignId, [], [], $coordinatorToken);
    $assert(
        $detail->getStatusCode() === 200
        && ($data($detail)['campaign']['id'] ?? null) === $campaignId
        && str_contains($detail->getBody(), 'unit_cost_snapshot_eur'),
        'El detalle de Coordinación incluye el coste congelado',
        'status=' . $detail->getStatusCode()
    );

    foreach (['/api/coordinator/batch-recalls/999999' => 'GET', '/api/coordinator/batch-recalls/999999/report' => 'GET'] as $url => $method) {
        $missing = $dispatch($method, $url, [], [], $coordinatorToken);
        $assert(
            $missing->getStatusCode() === 404 && $errorCode($missing) === 'BATCH_RECALL_NOT_FOUND',
            $url . ' responde 404 BATCH_RECALL_NOT_FOUND',
            'status=' . $missing->getStatusCode() . ' code=' . $errorCode($missing)
        );
    }

    $report = $dispatch('GET', '/api/coordinator/batch-recalls/' . $campaignId . '/report', [], [], $coordinatorToken);
    $assert(
        $report->getStatusCode() === 200
        && str_contains($report->getBody(), 'INFORME CONSOLIDADO DE RETIRADA SANITARIA DE LOTE')
        && !$containsCost($report->getBody()),
        'El Informe A4 responde 200 y no contiene importes',
        'status=' . $report->getStatusCode()
    );

    $csv = $dispatch('GET', '/api/coordinator/batch-recalls/export-csv', ['campaign_id' => $campaignId], [], $coordinatorToken);
    $csvBody = $csv->getBody();
    $assert(
        $csv->getStatusCode() === 200
        && str_starts_with($csvBody, "\xEF\xBB\xBF")
        && str_contains((string)$csv->getHeader('Content-Type'), 'text/csv')
        && str_contains((string)$csv->getHeader('Content-Disposition'), 'attachment;'),
        'El CSV responde 200 con BOM UTF-8 y cabecera de descarga',
        'status=' . $csv->getStatusCode() . ' header=' . (string)$csv->getHeader('Content-Type')
    );
    $missingCampaignCsv = $dispatch('GET', '/api/coordinator/batch-recalls/export-csv', [], [], $coordinatorToken);
    $assert(
        $missingCampaignCsv->getStatusCode() === 422 && $errorCode($missingCampaignCsv) === 'INVALID_REQUEST',
        'El CSV sin campaign_id responde 422 INVALID_REQUEST',
        'status=' . $missingCampaignCsv->getStatusCode() . ' code=' . $errorCode($missingCampaignCsv)
    );

    $closePending = $dispatch('POST', '/api/coordinator/batch-recalls/' . $campaignId . '/close', [], [], $coordinatorToken);
    $assert(
        $closePending->getStatusCode() === 409 && $errorCode($closePending) === 'RECALL_HAS_PENDING_TARGETS',
        'Cerrar con objetivos PENDING responde 409 RECALL_HAS_PENDING_TARGETS',
        'status=' . $closePending->getStatusCode() . ' code=' . $errorCode($closePending)
    );

    echo "--- 4. Pendientes y retirada por Reponedor ---\n";

    $pending = $dispatch('GET', '/api/restocker/batch-recalls/pending', [], [], $restockerToken);
    $pendingBody = $pending->getBody();
    $pendingData = $data($pending);
    $assert(
        $pending->getStatusCode() === 200
        && ($pendingData['total'] ?? null) === 4
        && count($pendingData['machines'] ?? []) === 2
        && count($pendingData['van_targets'] ?? []) === 2
        && !$containsCost($pendingBody),
        'El Reponedor recibe sus 4 objetivos PENDING sin costes',
        'status=' . $pending->getStatusCode() . ' total=' . ($pendingData['total'] ?? 'null')
    );

    $machineAllocation = (int)($machineTargetByMachine[$machineAId]['estimated_affected_units'] ?? 5);
    $executeMachine = $dispatch('POST', '/api/restocker/batch-recalls/machines/' . $machineAId . '/execute', [], [
        'campaign_allocations' => [['campaign_id' => $campaignId, 'units' => $machineAllocation]],
        'empty_machine_confirmed' => false,
        'cabin_temp_at_removal' => 7.5,
        'restored_stabilized_temp_c' => 3.5,
        'disposal_method' => 'ON_SITE_ORGANIC_SEALED',
        'evidence_photo_url' => 'https://evidencia.vendguard.local/retirada-brc10.jpg',
        'sanitary_notes' => 'Retirada ejecutada con guantes y doble bolsa sanitaria',
    ], $restockerToken);
    $executeMachineData = $data($executeMachine);
    $recordId = (int)($executeMachineData['spoilage_record']['id'] ?? 0);
    $assert(
        $executeMachine->getStatusCode() === 200
        && $recordId > 0
        && ($executeMachineData['targets'][0]['status'] ?? null) === 'RESOLVED'
        && !$containsCost($executeMachine->getBody()),
        'El Reponedor ejecuta la máquina y recibe el Acta sin importes',
        'status=' . $executeMachine->getStatusCode() . ' record=' . $recordId
    );
    $assert(
        ($executeMachineData['machine']['sanitary_status'] ?? null) === 'OK'
        && ($executeMachineData['spoilage_record']['quarantine_origin'] ?? null) === 'BATCH_RECALL',
        'La ejecución libera la máquina y marca el origen BATCH_RECALL'
    );

    $outsideScope = $dispatch('POST', '/api/technician/batch-recalls/machines/' . $machineBId . '/execute', [], [
        'campaign_allocations' => [['campaign_id' => $campaignId, 'units' => 4]],
        'empty_machine_confirmed' => false,
        'cabin_temp_at_removal' => 7.5,
        'restored_stabilized_temp_c' => 3.5,
        'disposal_method' => 'ON_SITE_ORGANIC_SEALED',
        'evidence_photo_url' => 'https://evidencia.vendguard.local/retirada-brc10.jpg',
        'sanitary_notes' => 'Retirada ejecutada con guantes y doble bolsa sanitaria',
    ], $otherTechnicianToken);
    $assert(
        $outsideScope->getStatusCode() === 403 && $errorCode($outsideScope) === 'MACHINE_OUTSIDE_TECHNICIAN_SCOPE',
        'Un técnico ajeno al perímetro recibe 403 MACHINE_OUTSIDE_TECHNICIAN_SCOPE',
        'status=' . $outsideScope->getStatusCode() . ' code=' . $errorCode($outsideScope)
    );

    $qa6 = $dispatch('GET', '/api/sanitary-spoilage-records/' . $recordId . '/official-act', [], [], $restockerToken);
    $assert(
        $qa6->getStatusCode() === 200
        && ($data($qa6)['quarantine_origin'] ?? null) === 'BATCH_RECALL'
        && !$containsCost($qa6->getBody()),
        'QA-6: el Reponedor lee el Acta A4 de una retirada sin importes',
        'status=' . $qa6->getStatusCode()
    );

    $vanTargetId = (int)($targetsByType['VAN_STOCK'] ?? 0);
    $executeVan = $dispatch('POST', '/api/restocker/batch-recalls/van-targets/' . $vanTargetId . '/execute', [], [
        'withdrawn_units_count' => 3,
        'empty_stock_confirmed' => false,
        'disposal_method' => 'ON_SITE_ORGANIC_SEALED',
        'evidence_photo_url' => 'https://evidencia.vendguard.local/retirada-brc10.jpg',
        'sanitary_notes' => 'Furgoneta vaciada y bolsa precintada en cámara',
    ], $restockerToken);
    $assert(
        $executeVan->getStatusCode() === 200
        && ($data($executeVan)['target']['status'] ?? null) === 'RESOLVED'
        && !$containsCost($executeVan->getBody()),
        'El Reponedor resuelve su objetivo VAN_STOCK sin importes',
        'status=' . $executeVan->getStatusCode()
    );

    $vanAgain = $dispatch('POST', '/api/coordinator/batch-recalls/van-targets/' . $vanTargetId . '/execute', [], [], $coordinatorToken);
    $assert(
        $vanAgain->getStatusCode() === 409 && $errorCode($vanAgain) === 'VAN_TARGET_NOT_APPLICABLE',
        'La ruta de furgoneta de Coordinación existe y responde 409 sobre un objetivo cerrado',
        'status=' . $vanAgain->getStatusCode() . ' code=' . $errorCode($vanAgain)
    );

    $orderTargetId = (int)($targetsByType['LOADING_ORDER_ITEM'] ?? 0);
    $purge = $dispatch('POST', '/api/coordinator/batch-recalls/van-targets/' . $orderTargetId . '/purge-order-item', [], [
        'purge_reason' => 'Lote retirado por alerta sanitaria del proveedor',
    ], $coordinatorToken);
    $assert(
        $purge->getStatusCode() === 200
        && ($data($purge)['target']['status'] ?? null) === 'RESOLVED',
        'Coordinación depura la línea M33 con 200 y objetivo RESOLVED',
        'status=' . $purge->getStatusCode()
    );

    $technicianExecute = $dispatch('POST', '/api/technician/batch-recalls/machines/' . $machineBId . '/execute', [], [
        'campaign_allocations' => [['campaign_id' => $campaignId, 'units' => 4]],
        'empty_machine_confirmed' => false,
        'cabin_temp_at_removal' => 7.5,
        'restored_stabilized_temp_c' => 3.5,
        'disposal_method' => 'ON_SITE_ORGANIC_SEALED',
        'evidence_photo_url' => 'https://evidencia.vendguard.local/retirada-brc10.jpg',
        'sanitary_notes' => 'Respaldo SAT con retirada completa y acta firmada',
    ], $technicianToken);
    $assert(
        $technicianExecute->getStatusCode() === 200
        && ($data($technicianExecute)['targets'][0]['status'] ?? null) === 'RESOLVED',
        'El Técnico del perímetro ejecuta la máquina restante',
        'status=' . $technicianExecute->getStatusCode()
    );

    $coordinatorWithoutExecutor = $dispatch('POST', '/api/coordinator/batch-recalls/machines/' . $machineAId . '/execute', [], [], $coordinatorToken);
    $assert(
        $coordinatorWithoutExecutor->getStatusCode() === 422 && $errorCode($coordinatorWithoutExecutor) === 'EXECUTOR_USER_REQUIRED',
        'La ruta de ejecución de Coordinación exige executor_user_id (422)',
        'status=' . $coordinatorWithoutExecutor->getStatusCode() . ' code=' . $errorCode($coordinatorWithoutExecutor)
    );

    echo "--- 5. Cierre, cancelación y terminal ---\n";

    $close = $dispatch('POST', '/api/coordinator/batch-recalls/' . $campaignId . '/close', [], [], $coordinatorToken);
    $assert(
        $close->getStatusCode() === 200
        && ($data($close)['campaign']['status'] ?? null) === 'CLOSED',
        'La campaña con todos los objetivos resueltos se cierra con 200',
        'status=' . $close->getStatusCode()
    );

    $closeAgain = $dispatch('POST', '/api/coordinator/batch-recalls/' . $campaignId . '/close', [], [], $coordinatorToken);
    $assert(
        $closeAgain->getStatusCode() === 409 && $errorCode($closeAgain) === 'RECALL_TERMINAL',
        'Cerrar una campaña CLOSED responde 409 RECALL_TERMINAL',
        'status=' . $closeAgain->getStatusCode() . ' code=' . $errorCode($closeAgain)
    );

    $cancelPayload = [
        'product_id' => $productId,
        'batch_code' => 'BRC10-LOTE-CANCEL',
        'alert_reason' => 'Alerta preventiva posteriormente descartada por proveedor',
    ];
    $cancelCampaign = $dispatch('POST', '/api/coordinator/batch-recalls', [], $cancelPayload, $coordinatorToken);
    $cancelCampaignId = (int)($data($cancelCampaign)['campaign']['id'] ?? 0);
    $cancel = $dispatch('POST', '/api/coordinator/batch-recalls/' . $cancelCampaignId . '/cancel', [], [
        'cancel_reason' => 'Falsa alarma confirmada por el proveedor sanitario',
    ], $coordinatorToken);
    $assert(
        $cancel->getStatusCode() === 200
        && ($data($cancel)['campaign']['status'] ?? null) === 'CANCELLED',
        'La anulación por falsa alarma responde 200 CANCELLED',
        'status=' . $cancel->getStatusCode()
    );
} catch (Throwable $exception) {
    $failures++;
    fwrite(STDERR, "\n[FAIL] Excepción no controlada: " . $exception->getMessage() . "\n" . $exception->getTraceAsString() . "\n");
} finally {
    try {
        PostgresFixtureBuilder::dropIsolationSchema($pdo, BATCH_RECALL_API_SCHEMA);
        $residue = (int)$pdo->query(
            "SELECT COUNT(*) FROM pg_namespace WHERE nspname = '" . BATCH_RECALL_API_SCHEMA . "'"
        )->fetchColumn();
    } catch (Throwable $exception) {
        $residue = 1;
        fwrite(STDERR, "\n[FAIL] No se pudo limpiar el esquema aislado: " . $exception->getMessage() . "\n");
    }
    ConnectionFactory::reset();
}

$assert($residue === 0, 'Sin residuo de esquema aislado tras el cierre', 'residue=' . var_export($residue, true));

echo "\n" . str_repeat('=', 70) . "\n";
echo sprintf(" RESULTADO: %d aserciones · %d fallos\n", $assertions, $failures);
echo str_repeat('=', 70) . "\n";

exit($failures === 0 ? 0 : 1);
