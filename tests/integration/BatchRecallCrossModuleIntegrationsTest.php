<?php

declare(strict_types=1);

/**
 * BatchRecallCrossModuleIntegrationsTest · T-BRC-09
 *
 * Certifica las integraciones transversales de la retirada sanitaria:
 *   M37 · BATCH_RECALL_ALERT encabeza el Bloque 1 y vence a la pausa/cuarentena,
 *         a un aviso L1 abierto y a una parada FEFO.
 *   M04 · bloqueo de traslado con targets PENDING y cuarentena cautelar al
 *         reactivar una máquina con lote retirado (Q4=A, QA-9).
 *   M38 · la merma térmica excluye las actas BATCH_RECALL (Q5=A).
 *   M40 · RESTOCK_ESTIMATED ignora los carriles vaciados por recall (QA-8)
 *         y conserva el ciclo de un carril no afectado.
 *
 * AISLAMIENTO: esquema propio creado y borrado con CASCADE.
 *
 * Uso:
 *   source deploy/local/postgres/.env.battery && php tests/integration/BatchRecallCrossModuleIntegrationsTest.php
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';

use VendGuard\Application\DTO\RestockingBiFilterDto;
use VendGuard\Application\Service\AdminMachineService;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\ProductLoadingOrderService;
use VendGuard\Application\Service\RestockRoutePlannerService;
use VendGuard\Application\Service\UsageWearReadingIntegrator;
use VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Exception\MachineTransferBlockedException;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Repository\UsageReadingRecorderInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallCampaignRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallTargetRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoMachineRepository;
use VendGuard\Infrastructure\Repository\PdoProductLoadingOrderRepository;
use VendGuard\Infrastructure\Repository\PdoRestockRouteReadModel;
use VendGuard\Infrastructure\Repository\PdoRestockerVanStockRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Infrastructure\Repository\PdoVendingProductRepository;
use VendGuard\Infrastructure\Repository\PdoRestockingBiAnalyticsRepository;
use VendGuard\Infrastructure\Repository\PdoUsageWearGateway;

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
echo " VENDGUARD · T-BRC-09 · Integraciones M37 + M04 + M38 + M40\n";
echo "======================================================================\n\n";

$pdo = ConnectionFactory::getConnection();
$residue = null;

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo);
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    $madrid = new DateTimeZone('Europe/Madrid');
    $today = new DateTimeImmutable('today', $madrid);
    $serviceDate = $today->format('Y-m-d');
    $previousServiceDate = $today->modify('-1 day')->format('Y-m-d');
    $seasonalPauseUntil = $today->modify('+30 days')->format('Y-m-d');
    $zone = PostgresFixtureBuilder::insertMinimumRow($pdo, 'operational_zones', [], '41');
    $zoneId = (int)$zone['id'];
    $location = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '41', [
        'zone_id' => $zoneId,
        'latitude' => 40.4168,
        'longitude' => -3.7038,
    ]);
    $locationB = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '42', [
        'zone_id' => $zoneId,
        'latitude' => 40.4200,
        'longitude' => -3.7100,
    ]);
    $locationC = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '43', [
        'zone_id' => $zoneId,
        'latitude' => 40.4300,
        'longitude' => -3.7200,
    ]);
    $coordinator = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '41', [
        'role' => 'COORDINATOR',
        'name' => 'Coordinación T-BRC-09',
    ]);
    $technician = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '42', [
        'role' => 'TECHNICIAN',
        'name' => 'Técnico T-BRC-09',
    ]);
    $restocker = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '43', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor T-BRC-09',
    ]);
    $product = PostgresFixtureBuilder::insertMinimumRow($pdo, 'vending_products', [], '41', [
        'sku' => 'BRC09-PROD',
        'name' => 'Producto T-BRC-09',
        'unit_type' => 'UNIT',
        'requires_cold_chain' => true,
        'max_shelf_life_days' => 30,
        'sale_price_eur' => 2.00,
    ]);
    $machine = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '41', [
        'machine_type' => 'COMBO',
        'sanitary_status' => 'QUARANTINE',
    ]);
    $machineB = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '42', [
        'machine_type' => 'COMBO',
        'sanitary_status' => 'OK',
    ]);
    $pdo->prepare('UPDATE machines SET is_active = FALSE WHERE id = :id')
        ->execute([':id' => (int)$machineB['id']]);
    $machineC = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $locationC], '43', [
        'machine_type' => 'COMBO',
        'sanitary_status' => 'OK',
    ]);
    $machineId = (int)$machine['id'];
    $machineBId = (int)$machineB['id'];
    $machineCId = (int)$machineC['id'];
    $locationId = (int)$location['id'];
    $locationBId = (int)$locationB['id'];
    $productId = (int)$product['id'];
    $coordinatorId = (int)$coordinator['id'];
    $technicianId = (int)$technician['id'];
    $restockerId = (int)$restocker['id'];
    $batchCode = 'BRC09-LOTE-A';

    PostgresFixtureBuilder::insertMinimumRow($pdo, 'restocker_zone_assignments', [
        'users' => $restocker,
        'operational_zones' => $zone,
    ], '43', ['restocker_id' => $restockerId, 'zone_id' => $zoneId]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'technician_shifts', [
        'users' => $restocker,
    ], '44', [
        'technician_id' => $restockerId,
        'shift_date' => $serviceDate,
        'status' => 'ON_SHIFT',
        'started_at' => $serviceDate . ' 08:00:00+01',
    ]);

    $campaignRepository = new PdoBatchRecallCampaignRepository($pdo);
    $targetRepository = new PdoBatchRecallTargetRepository($pdo);
    $campaign = $campaignRepository->create(new BatchRecallCampaign(
        null,
        'RET-2026-9101',
        $productId,
        'BRC09-PROD',
        'Producto T-BRC-09',
        $batchCode,
        2.00,
        BatchRecallCampaignStatus::ACTIVE,
        'Motivo sanitario de prueba suficientemente largo.',
        null,
        null,
        $coordinatorId,
        null,
        null,
        null,
        null,
        null,
        null
    ));
    $campaignId = (int)$campaign->getId();

    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => $machine,
        'vending_products' => $product,
    ], '41', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 0,
        'current_batch_code' => null,
    ]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => ['id' => $machineBId],
        'vending_products' => $product,
    ], '42', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 5,
        'current_batch_code' => $batchCode,
    ]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => ['id' => $machineCId],
        'vending_products' => $product,
    ], '43', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 5,
        'current_batch_code' => 'BRC09-FEFO',
        'current_expiration_date' => $serviceDate,
    ]);

    $pdo->prepare(
        "UPDATE machines
            SET is_seasonal_pause = TRUE, seasonal_pause_until = :until,
                seasonal_pause_reason = 'Pausa estacional de prueba T-BRC-09'
          WHERE id = :id"
    )->execute([':id' => $machineId, ':until' => $seasonalPauseUntil]);
    PostgresFixtureBuilder::insertIncident($pdo, 'INC-BRC09-L1', $locationId, $machineId, [
        'category' => 'PRODUCT_JAM',
        'status' => 'ASSIGNED',
        'urgency' => 'MEDIUM',
        'description' => 'Aviso L1 abierto de prueba T-BRC-09.',
        'dispatch_level' => 'L1_RESTOCKER',
        'assigned_technician_id' => $restockerId,
        'assigned_at' => $serviceDate . ' 07:00:00+01',
    ]);

    $targetRepository->insertMachineTarget(new BatchRecallMachineTarget(
        null,
        $campaignId,
        $machineId,
        (string)$machine['code'],
        $locationId,
        (string)$location['name'],
        BatchRecallTargetOrigin::DIRECT_LIVE_SLOT,
        ['A1'],
        4,
        'QUARANTINE',
        true,
        BatchRecallMachineTargetStatus::PENDING,
        null,
        null,
        0.0,
        null,
        null
    ));

    echo "--- 1. M37: BATCH_RECALL_ALERT en cabeza del Bloque 1 ---\n";
    $planner = new RestockRoutePlannerService(new PdoRestockRouteReadModel($pdo));
    $route = $planner->buildRestockerRoute(
        $restockerId,
        $serviceDate,
        null,
        new DateTimeImmutable($serviceDate . ' 07:00:00', new DateTimeZone('Europe/Madrid'))
    );
    $stop = $route['route_plan']['stops'][0] ?? [];
    $stopMachine = $stop['machines'][0] ?? [];
    $assert(
        'La máquina en cuarentena con recall pendiente se publica como parada pendiente',
        (string)($stop['priority_block'] ?? '') === 'FEFO_SANITARY'
        && (int)($stopMachine['machine_id'] ?? 0) === $machineId,
        json_encode($stopMachine, JSON_UNESCAPED_UNICODE) ?: ''
    );
    $assert(
        'El disparador BATCH_RECALL_ALERT vence a la cuarentena y a la pausa',
        in_array('BATCH_RECALL_ALERT', $stopMachine['triggers'] ?? [], true)
        && ($stopMachine['has_batch_recall_alert'] ?? false) === true
        && (int)($route['route_plan']['blocked_stops'] === [] ? 1 : 0) === 1
    );
    $assert(
        'El recall sigue pendiente con pausa estacional y aviso L1 abierto',
        ($stopMachine['triggers'] ?? []) === ['BATCH_RECALL_ALERT']
        && ($stopMachine['has_fefo_alert'] ?? true) === false
    );

    $stopIndexByMachine = static function (array $stops, int $machineId): ?int {
        foreach ($stops as $index => $candidate) {
            foreach ((array)($candidate['machines'] ?? []) as $candidateMachine) {
                if ((int)($candidateMachine['machine_id'] ?? 0) === $machineId) {
                    return (int)$index;
                }
            }
        }

        return null;
    };
    $stops = $route['route_plan']['stops'];
    $recallIndex = $stopIndexByMachine($stops, $machineId);
    $fefoIndex = $stopIndexByMachine($stops, $machineCId);
    $fefoStop = $fefoIndex !== null ? $stops[$fefoIndex] : [];
    $fefoMachine = $fefoStop['machines'][0] ?? [];
    $assert(
        'El recall se ordena antes de una parada FEFO del mismo bloque',
        $recallIndex !== null && $fefoIndex !== null && $recallIndex < $fefoIndex
        && (string)($fefoStop['priority_block'] ?? '') === 'FEFO_SANITARY'
        && in_array('FEFO_ALERT', $fefoMachine['triggers'] ?? [], true),
        'recall=' . var_export($recallIndex, true) . ' · fefo=' . var_export($fefoIndex, true)
    );

    echo "\n--- 2. M04: traslado bloqueado y reactivación cautelar ---\n";
    $admin = new AdminMachineService(
        new PdoMachineRepository($pdo),
        new PdoLocationRepository($pdo),
        new AuditLogger(new PdoAuditLogRepository($pdo)),
        null,
        $pdo
    );
    $transferCode = null;
    try {
        $admin->transferMachine(
            $machineId,
            $locationBId,
            'Planta 1',
            'Traslado de prueba',
            ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación T-BRC-09']
        );
    } catch (MachineTransferBlockedException $exception) {
        $transferCode = $exception->getErrorCode();
    }
    $assert(
        'El traslado devuelve 409 ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER',
        $transferCode === 'ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER',
        (string)$transferCode
    );

    $admin->reactivateMachine(
        $machineBId,
        ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación T-BRC-09']
    );
    $reactivatedStatus = (string)$pdo->query(
        'SELECT sanitary_status FROM machines WHERE id = ' . $machineBId
    )->fetchColumn();
    $reactivatedTargets = (int)$pdo->query(
        'SELECT COUNT(*) FROM batch_recall_machine_targets WHERE machine_id = ' . $machineBId
          . ' AND campaign_id = ' . $campaignId
    )->fetchColumn();
    $assert(
        'La reactivación sella QUARANTINE y crea el target PENDING (QA-9)',
        $reactivatedStatus === 'QUARANTINE' && $reactivatedTargets === 1,
        $reactivatedStatus . ' · targets=' . $reactivatedTargets
    );

    $closedCampaign = $campaignRepository->create(new BatchRecallCampaign(
        null,
        'RET-2026-9110',
        $productId,
        'BRC09-PROD',
        'Producto T-BRC-09',
        'BRC09-CLOSED',
        2.00,
        BatchRecallCampaignStatus::ACTIVE,
        'Motivo sanitario de prueba suficientemente largo.',
        null,
        null,
        $coordinatorId,
        null,
        null,
        null,
        null,
        null,
        null
    ));
    $closedCampaign = $closedCampaign->close(
        $coordinatorId,
        (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('c'),
        'Cierre de la campaña usada para QA-9 solo CLOSED.'
    );
    $campaignRepository->updateStatus($closedCampaign);
    $closedCampaignId = (int)$closedCampaign->getId();

    $machineD = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $locationB], '44', [
        'machine_type' => 'COMBO',
        'sanitary_status' => 'OK',
    ]);
    $machineDId = (int)$machineD['id'];
    $pdo->prepare('UPDATE machines SET is_active = FALSE WHERE id = :id')
        ->execute([':id' => $machineDId]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => ['id' => $machineDId],
        'vending_products' => $product,
    ], '45', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 3,
        'current_batch_code' => 'BRC09-CLOSED',
        'current_expiration_date' => $today->modify('+10 days')->format('Y-m-d'),
    ]);
    $admin->reactivateMachine(
        $machineDId,
        ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación T-BRC-09']
    );
    $closedStatus = (string)$pdo->query(
        'SELECT sanitary_status FROM machines WHERE id = ' . $machineDId
    )->fetchColumn();
    $closedTargets = (int)$pdo->query(
        'SELECT COUNT(*) FROM batch_recall_machine_targets WHERE machine_id = ' . $machineDId
          . ' AND campaign_id = ' . $closedCampaignId
    )->fetchColumn();
    $closedAudit = $pdo->query(
        "SELECT metadata FROM audit_log
          WHERE entity_type = 'MACHINE' AND action = 'MACHINE_REACTIVATED'
            AND entity_id = {$machineDId}
          ORDER BY id DESC LIMIT 1"
    )->fetchColumn();
    $closedAuditData = $closedAudit !== false ? json_decode((string)$closedAudit, true) : [];
    $assert(
        'QA-9: una máquina solo CLOSED queda en QUARANTINE sin crear target',
        $closedStatus === 'QUARANTINE' && $closedTargets === 0
        && is_array($closedAuditData)
        && ($closedAuditData['batch_recall_cautionary_quarantine'] ?? false) === true,
        $closedStatus . ' · targets=' . $closedTargets
    );

    $loading = new ProductLoadingOrderService(
        new PdoProductLoadingOrderRepository($pdo),
        new PdoRestockerVanStockRepository($pdo),
        new PdoVendingProductRepository($pdo),
        new PdoUserRepository($pdo),
        new AuditLogger(new PdoAuditLogRepository($pdo)),
        $pdo,
        null,
        null,
        $planner
    );
    $proposal = $loading->buildProposal(
        $restockerId,
        'TODAY_ROUTE',
        10,
        new DateTimeImmutable($serviceDate . ' 07:00:00', new DateTimeZone('Europe/Madrid')),
        $serviceDate
    );
    $assert(
        'TODAY_ROUTE excluye las retiradas y conserva la parada FEFO normal',
        ($proposal['route_machine_ids'] ?? null) === [$machineCId]
        && !in_array($machineId, $proposal['route_machine_ids'] ?? [], true)
        && !in_array($machineBId, $proposal['route_machine_ids'] ?? [], true),
        json_encode($proposal['route_machine_ids'] ?? null) ?: ''
    );

    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => ['id' => $machineId],
        'vending_products' => $product,
    ], '44', [
        'slot_code' => 'B1',
        'max_capacity' => 10,
        'current_estimated_qty' => 2,
        'current_batch_code' => null,
    ]);

    echo "\n--- 3. M38: la merma térmica excluye actas BATCH_RECALL (Q5=A) ---\n";
    $insertRecord = static function (string $code, string $origin) use ($pdo, $machineId, $technicianId, $serviceDate): void {
        $stmt = $pdo->prepare(
            "INSERT INTO sanitary_spoilage_records
                (record_code, machine_id, technician_id, registered_by, quarantine_origin,
                 discarded_units_count, empty_machine_confirmed, affected_batch_codes,
                 cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
                 evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur, certificate_code, created_at)
             VALUES (:record_code, :machine_id, :technician_id, :registered_by, :origin,
                 2, FALSE, 'BRC09-LOTE-A', 7.5, 3.5, 'ON_SITE_ORGANIC_SEALED',
                 :photo, :notes, 5.00, :certificate, :created_at)"
        );
        $stmt->execute([
            ':record_code' => $code,
            ':machine_id' => $machineId,
            ':technician_id' => $technicianId,
            ':registered_by' => $technicianId,
            ':origin' => $origin,
            ':photo' => 'https://example.test/' . strtolower($code) . '.jpg',
            ':notes' => 'Acta de prueba T-BRC-09 con notas sanitarias reales.',
            ':certificate' => 'CERT-' . $code,
            ':created_at' => $serviceDate . ' 12:00:00+01',
        ]);
    };
    $insertRecord('ACTA-MERMA-2026-9101', 'BATCH_RECALL');
    $insertRecord('ACTA-MERMA-2026-9102', 'MANUAL_SANITARY_LOCK');
    $bi = new PdoRestockingBiAnalyticsRepository($pdo);
    $thermal = $bi->fetchThermalRecords(new RestockingBiFilterDto($serviceDate, $serviceDate));
    $thermalRow = $thermal[0] ?? [];
    $assert(
        'Solo el acta no-recall suma en la merma térmica',
        (int)($thermalRow['records_count'] ?? 0) === 1
        && (int)($thermalRow['discarded_units_count'] ?? 0) === 2,
        json_encode($thermalRow, JSON_UNESCAPED_UNICODE) ?: ''
    );

    echo "\n--- 4. M40: RESTOCK_ESTIMATED excluye carriles vaciados (QA-8) ---\n";
    $visitStmt = $pdo->prepare(
        "INSERT INTO machine_restock_visits
            (visit_code, machine_id, restocker_id, status, started_at, completed_at, cabin_temp_celsius, client_mutation_id)
         VALUES (:code, :machine, :restocker, 'COMPLETED', :started, :completed, 3.5, :mutation)
         RETURNING id"
    );
    $visitStmt->execute([
        ':code' => 'MRV-2026-9101',
        ':machine' => $machineId,
        ':restocker' => $restockerId,
        ':mutation' => 'brc09-m40-prev-0001',
        ':started' => $previousServiceDate . ' 09:00:00+01',
        ':completed' => $previousServiceDate . ' 09:30:00+01',
    ]);
    $previousVisitId = (int)$visitStmt->fetchColumn();
    $visitStmt->execute([
        ':code' => 'MRV-2026-9102',
        ':machine' => $machineId,
        ':restocker' => $restockerId,
        ':mutation' => 'brc09-m40-curr-0001',
        ':started' => $serviceDate . ' 09:00:00+01',
        ':completed' => $serviceDate . ' 09:30:00+01',
    ]);
    $currentVisitId = (int)$visitStmt->fetchColumn();

    $slotRow = $pdo->query(
        "SELECT id FROM machine_planogram_slots WHERE machine_id = {$machineId} AND slot_code = 'A1'"
    )->fetch(PDO::FETCH_ASSOC);
    $slotId = (int)$slotRow['id'];
    $slotBRow = $pdo->query(
        "SELECT id FROM machine_planogram_slots WHERE machine_id = {$machineId} AND slot_code = 'B1'"
    )->fetch(PDO::FETCH_ASSOC);
    $slotBId = (int)$slotBRow['id'];
    $insertItem = $pdo->prepare(
        "INSERT INTO machine_restock_visit_items
            (visit_id, slot_id, slot_code, product_id, qty_before, qty_added, qty_after, loaded_batch_code)
         VALUES (:visit, :slot, :slot_code, :product, :before, 0, :after, :batch)"
    );
    $insertItem->execute([
        ':visit' => $previousVisitId, ':slot' => $slotId, ':slot_code' => 'A1', ':product' => $productId,
        ':before' => 10, ':after' => 10, ':batch' => $batchCode,
    ]);
    $insertItem->execute([
        ':visit' => $currentVisitId, ':slot' => $slotId, ':slot_code' => 'A1', ':product' => $productId,
        ':before' => 0, ':after' => 0, ':batch' => null,
    ]);
    $insertItem->execute([
        ':visit' => $previousVisitId, ':slot' => $slotBId, ':slot_code' => 'B1', ':product' => $productId,
        ':before' => 7, ':after' => 7, ':batch' => null,
    ]);
    $insertItem->execute([
        ':visit' => $currentVisitId, ':slot' => $slotBId, ':slot_code' => 'B1', ':product' => $productId,
        ':before' => 2, ':after' => 2, ':batch' => null,
    ]);

    // El objetivo de M37 ya ocupa la pareja campaña/máquina en este escenario;
    // se usa una segunda campaña para certificar la resolución entre visitas.
    $campaignM40 = $campaignRepository->create(new BatchRecallCampaign(
        null,
        'RET-2026-9102',
        $productId,
        'BRC09-PROD',
        'Producto T-BRC-09',
        'BRC09-LOTE-M40',
        2.00,
        BatchRecallCampaignStatus::ACTIVE,
        'Motivo sanitario de prueba suficientemente largo.',
        null,
        null,
        $coordinatorId,
        null,
        null,
        null,
        null,
        null,
        null
    ));
    $m40Target = $targetRepository->insertMachineTarget(new BatchRecallMachineTarget(
        null,
        (int)$campaignM40->getId(),
        $machineId,
        (string)$machine['code'],
        $locationId,
        (string)$location['name'],
        BatchRecallTargetOrigin::DIRECT_LIVE_SLOT,
        ['A1'],
        10,
        'QUARANTINE',
        true,
        BatchRecallMachineTargetStatus::PENDING,
        null,
        null,
        0.0,
        null,
        null
    ));
    $pdo->prepare(
        "UPDATE batch_recall_machine_targets
            SET status = 'RESOLVED', spoilage_record_id = :record_id,
                discarded_units_count = 10, estimated_loss_eur = 20.00,
                resolved_by = :resolved_by, resolved_at = :resolved_at
          WHERE id = :id AND status = 'PENDING'"
    )->execute([
        ':record_id' => (int)$pdo->query(
            "SELECT id FROM sanitary_spoilage_records WHERE record_code = 'ACTA-MERMA-2026-9101'"
        )->fetchColumn(),
        ':resolved_by' => $technicianId,
        ':resolved_at' => $previousServiceDate . ' 12:00:00+01',
        ':id' => (int)$m40Target->getId(),
    ]);

    $gateway = new PdoUsageWearGateway($pdo);
    $emptied = $gateway->findRecallEmptiedSlotCodesBetweenVisits($previousVisitId, $currentVisitId);
    $recorder = new class implements UsageReadingRecorderInterface {
        /** @var list<array<string, mixed>> */
        public array $estimatedInputs = [];

        public function recordDexReading(array $input): array
        {
            return [];
        }

        public function recordEstimatedReading(array $input): ?array
        {
            $this->estimatedInputs[] = $input;

            return null;
        }
    };
    $integrator = new UsageWearReadingIntegrator($recorder, $gateway);
    $integrator->recordRestockEstimate($currentVisitId, $machineId, null, [
        [
            'slot_code' => 'A1',
            'product_id' => $productId,
            'qty_before' => 0,
            'qty_after' => 0,
            'unit_type' => 'UNIT',
        ],
        [
            'slot_code' => 'B1',
            'product_id' => $productId,
            'qty_before' => 2,
            'qty_after' => 2,
            'unit_type' => 'UNIT',
        ],
    ]);
    $assert(
        'El gateway detecta A1 como carril vaciado por recall',
        $emptied === ['A1'],
        json_encode($emptied) ?: ''
    );
    $assert(
        'El respaldo M40 ignora A1 y conserva el ciclo no afectado de B1',
        count($recorder->estimatedInputs) === 1
        && (int)($recorder->estimatedInputs[0]['delta_cycles'] ?? 0) === 5
        && !in_array('B1', $emptied, true),
        json_encode($recorder->estimatedInputs) ?: ''
    );
} catch (Throwable $exception) {
    $failures++;
    echo '  [FAIL] Excepción no controlada: ' . $exception->getMessage() . "\n";
    echo $exception->getTraceAsString() . "\n";
} finally {
    try {
        $residue = PostgresFixtureBuilder::dropIsolationSchema($pdo);
    } catch (Throwable $exception) {
        $residue = 'ERROR: ' . $exception->getMessage();
    }
}

if ($residue !== null && $residue !== true && $residue !== '') {
    $failures++;
    echo "  [FAIL] Residuo del esquema aislado: " . (is_string($residue) ? $residue : 'desconocido') . "\n";
}

echo "\n======================================================================\n";
echo sprintf(" Aserciones: %d · Fallos: %d\n", $assertions, $failures);
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
