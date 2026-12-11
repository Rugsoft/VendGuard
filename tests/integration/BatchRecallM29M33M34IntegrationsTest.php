<?php

declare(strict_types=1);

/**
 * BatchRecallM29M33M34IntegrationsTest · T-BRC-08
 *
 * Certifica la traducción de aplicación de la retirada sanitaria en los
 * consumidores M29, M33 y M34 sobre PostgreSQL aislado:
 *
 *   1. M29 no levanta una cuarentena con objetivos PENDING de una campaña ACTIVE.
 *   2. El RESTOCKER abre el Acta Oficial de una retirada sin importes (QA-6).
 *   3. Un acta vinculada a dos campañas no admite ajuste de pérdida (QA-4).
 *   4. M33 bloquea el despacho de un lote retirado con 409 tipado.
 *   5. La liquidación M33 expone `recalled_in_route_qty` y no sugiere consumo.
 *   6. Cancelar una orden M33 resuelve sus objetivos PENDING.
 *   7. M34 bloquea online con RECALLED_BATCH_FORBIDDEN y offline con
 *      OFFLINE_VISIT_CONFLICT.
 *
 * AISLAMIENTO: esquema propio creado y borrado con CASCADE.
 *
 * Uso:
 *   source deploy/local/postgres/.env.battery && php tests/integration/BatchRecallM29M33M34IntegrationsTest.php
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';

use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\MachineRestockVisitService;
use VendGuard\Application\Service\ProductLoadingOrderService;
use VendGuard\Application\Service\SanitarySpoilageService;
use VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetType;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\SanitarySpoilageValidationException;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\PdoTransactionManager;
use VendGuard\Infrastructure\Repository\PdoBatchRecallCampaignRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallTargetRepository;
use VendGuard\Infrastructure\Repository\PdoInSituRestockVisitGateway;
use VendGuard\Infrastructure\Repository\PdoMachinePlanogramRepository;
use VendGuard\Infrastructure\Repository\PdoMachineRestockVisitRepository;
use VendGuard\Infrastructure\Repository\PdoProductLoadingOrderRepository;
use VendGuard\Infrastructure\Repository\PdoRestockerVanStockRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Infrastructure\Repository\PdoVendingProductRepository;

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

$conflictCode = static function (callable $operation): ?string {
    try {
        $operation();
    } catch (BatchRecallConflictException $exception) {
        return $exception->getErrorCode();
    } catch (Throwable) {
        return null;
    }

    return null;
};

echo "======================================================================\n";
echo " VENDGUARD · T-BRC-08 · Retirada transversal M29 + M33 + M34\n";
echo "======================================================================\n\n";

$pdo = ConnectionFactory::getConnection();
$residue = null;

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo);
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    $location = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '41');
    $coordinator = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '41', [
        'role' => 'COORDINATOR',
        'name' => 'Coordinación T-BRC-08',
    ]);
    $technician = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '42', [
        'role' => 'TECHNICIAN',
        'name' => 'Técnico T-BRC-08',
    ]);
    $restocker = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '43', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor T-BRC-08',
    ]);
    $restockerB = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '44', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor B T-BRC-08',
    ]);
    $product = PostgresFixtureBuilder::insertMinimumRow($pdo, 'vending_products', [], '41', [
        'sku' => 'BRC08-PROD',
        'name' => 'Producto retirado T-BRC-08',
        'sale_price_eur' => 1.50,
    ]);
    $machine = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '41', [
        'machine_type' => 'COMBO',
        'sanitary_status' => 'QUARANTINE',
    ]);
    $machineId = (int)$machine['id'];
    $locationId = (int)$location['id'];
    $productId = (int)$product['id'];
    $coordinatorId = (int)$coordinator['id'];
    $technicianId = (int)$technician['id'];
    $restockerId = (int)$restocker['id'];
    $restockerBId = (int)$restockerB['id'];

    $pdo->prepare(
        'UPDATE locations SET zone_id = :zone WHERE id = :id'
    )->execute([':zone' => null, ':id' => $locationId]);

    $zoneId = (int)PostgresFixtureBuilder::insertMinimumRow($pdo, 'operational_zones', [], '41')['id'];
    $pdo->prepare('UPDATE locations SET zone_id = :zone WHERE id = :id')
        ->execute([':zone' => $zoneId, ':id' => $locationId]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'restocker_zone_assignments', [
        'users' => $restocker,
        'operational_zones' => ['id' => $zoneId],
    ], '41', ['restocker_id' => $restockerId, 'zone_id' => $zoneId]);

    $campaignRepository = new PdoBatchRecallCampaignRepository($pdo);
    $targetRepository = new PdoBatchRecallTargetRepository($pdo);

    $campaign = static function (int $number, string $batch) use ($campaignRepository, $productId, $coordinatorId): BatchRecallCampaign {
        return $campaignRepository->create(new BatchRecallCampaign(
            null,
            sprintf('RET-2026-%04d', $number),
            $productId,
            'BRC08-PROD',
            'Producto retirado T-BRC-08',
            $batch,
            1.50,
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
    };

    $campaignA = $campaign(1, 'BRC08-LOTE-A');
    $campaignB = $campaign(2, 'BRC08-LOTE-B');
    $campaignC = $campaign(3, 'BRC08-LOTE-C');
    $campaignAId = (int)$campaignA->getId();
    $campaignBId = (int)$campaignB->getId();
    $campaignCId = (int)$campaignC->getId();

    $machineTarget = static fn (int $campaignId, int $status = 0): BatchRecallMachineTarget => new BatchRecallMachineTarget(
        null,
        $campaignId,
        $machineId,
        'T-BRC08',
        $locationId,
        'Sede T-BRC-08',
        BatchRecallTargetOrigin::DIRECT_LIVE_SLOT,
        ['A1'],
        4,
        'QUARANTINE',
        true,
        $status === 0
            ? BatchRecallMachineTargetStatus::PENDING
            : BatchRecallMachineTargetStatus::RESOLVED,
        null,
        null,
        0.0,
        null,
        null
    );

    $targetRepository->insertMachineTarget($machineTarget($campaignAId));

    echo "--- 1. M29: cuarentena con recall pendiente ---\n";
    $spoilageService = new SanitarySpoilageService(null, $pdo);
    $pendingLiftCode = $conflictCode(static fn () => $spoilageService->liftQuarantineWithSpoilageRecord(
        $machineId,
        [],
        'https://example.test/t-brc08-evidencia.jpg',
        ['id' => $technicianId, 'role' => 'TECHNICIAN', 'name' => 'Técnico T-BRC-08']
    ));
    $assert(
        'El levantamiento genérico devuelve 409 ACTIVE_BATCH_RECALL_PENDING',
        $pendingLiftCode === BatchRecallConflictException::ACTIVE_BATCH_RECALL_PENDING,
        (string)$pendingLiftCode
    );

    echo "\n--- 2. M29: acta de retirada visible para el RESTOCKER (QA-6) ---\n";
    $pdo->prepare(
        "INSERT INTO sanitary_spoilage_records
            (record_code, machine_id, technician_id, registered_by, quarantine_origin,
             discarded_units_count, empty_machine_confirmed, affected_batch_codes,
             cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
             evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur, certificate_code)
         VALUES
            ('ACTA-MERMA-2026-9001', :machine_id, :technician_id, :registered_by, 'BATCH_RECALL',
             4, FALSE, 'BRC08-LOTE-A', 7.5, 3.5, 'ON_SITE_ORGANIC_SEALED',
             'https://example.test/t-brc08-acta.jpg', 'Acta de retirada para certificar QA-6.',
             6.00, 'CERT-T-BRC08-9001')"
    )->execute([
        ':machine_id' => $machineId,
        ':technician_id' => $restockerId,
        ':registered_by' => $restockerId,
    ]);
    $recordId = (int)$pdo->query("SELECT id FROM sanitary_spoilage_records WHERE record_code = 'ACTA-MERMA-2026-9001'")->fetchColumn();
    $officialAct = $spoilageService->getOfficialAct($recordId, [
        'id' => $restockerId,
        'role' => 'RESTOCKER',
        'name' => 'Reponedor T-BRC-08',
    ]);
    $assert(
        'El RESTOCKER lee el acta BATCH_RECALL sin importes (Art. V.4)',
        !array_key_exists('estimated_merchandise_loss_eur', $officialAct)
        && !array_key_exists('loss_adjustment_reason', $officialAct)
        && (string)$officialAct['quarantine_origin'] === 'BATCH_RECALL',
        (string)($officialAct['quarantine_origin'] ?? '')
    );

    $pdo->prepare(
        "INSERT INTO sanitary_spoilage_records
            (record_code, machine_id, technician_id, registered_by, quarantine_origin,
             discarded_units_count, empty_machine_confirmed, affected_batch_codes,
             cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
             evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur, certificate_code)
         VALUES
            ('ACTA-MERMA-2026-9002', :machine_id, :technician_id, :registered_by, 'BATCH_RECALL',
             4, FALSE, 'BRC08-LOTE-A', 7.5, 3.5, 'ON_SITE_ORGANIC_SEALED',
             'https://example.test/t-brc08-acta-perimetro.jpg',
             'Acta de retirada para certificar el perímetro QA-6.',
             6.00, 'CERT-T-BRC08-9002')"
    )->execute([
        ':machine_id' => $machineId,
        ':technician_id' => $technicianId,
        ':registered_by' => $restockerId,
    ]);
    $perimeterRecordId = (int)$pdo->query(
        "SELECT id FROM sanitary_spoilage_records WHERE record_code = 'ACTA-MERMA-2026-9002'"
    )->fetchColumn();
    $perimeterAct = $spoilageService->getOfficialAct($perimeterRecordId, [
        'id' => $restockerId,
        'role' => 'RESTOCKER',
        'name' => 'Reponedor T-BRC-08',
    ]);
    $perimeterAudit = $pdo->query(
        "SELECT user_id, user_role FROM audit_log
          WHERE entity_type = 'SANITARY_SPOILAGE_RECORD'
            AND entity_id = {$perimeterRecordId}
            AND action = 'VIEW_SANITARY_SPOILAGE_ACT'
          ORDER BY id DESC LIMIT 1"
    )->fetch(PDO::FETCH_ASSOC);
    $assert(
        'QA-6: el RESTOCKER lee el acta de su perímetro aunque no la certificó, sin importes',
        !array_key_exists('estimated_merchandise_loss_eur', $perimeterAct)
        && (string)($perimeterAct['record_code'] ?? '') === 'ACTA-MERMA-2026-9002'
        && is_array($perimeterAudit)
        && (int)$perimeterAudit['user_id'] === $restockerId
        && (string)$perimeterAudit['user_role'] === 'RESTOCKER',
        json_encode($perimeterAct, JSON_UNESCAPED_UNICODE) ?: ''
    );
    $outsideCode = null;
    try {
        $spoilageService->getOfficialAct($perimeterRecordId, [
            'id' => $restockerBId,
            'role' => 'RESTOCKER',
            'name' => 'Reponedor B T-BRC-08',
        ]);
    } catch (SanitarySpoilageValidationException $exception) {
        $outsideCode = $exception->getErrorCode();
    }
    $assert(
        'QA-6: un RESTOCKER fuera del perímetro recibe 403 FORBIDDEN',
        $outsideCode === 'FORBIDDEN',
        (string)$outsideCode
    );

    echo "\n--- 3. M29: acta multi-campaña no ajustable (QA-4) ---\n";
    $resolveTarget = static function (int $campaignId) use ($targetRepository, $machineTarget, $pdo, $recordId, $technicianId): void {
        $target = $targetRepository->insertMachineTarget($machineTarget($campaignId));
        $pdo->prepare(
            "UPDATE batch_recall_machine_targets
                SET status = 'RESOLVED', spoilage_record_id = :record_id,
                    discarded_units_count = 2, estimated_loss_eur = 3.00,
                    resolved_by = :resolved_by, resolved_at = '2026-12-09 10:00:00+00'
              WHERE id = :id AND status = 'PENDING'"
        )->execute([
            ':record_id' => $recordId,
            ':resolved_by' => $technicianId,
            ':id' => (int)$target->getId(),
        ]);
    };
    $resolveTarget($campaignCId);
    $resolveTarget($campaignBId);
    $multiCode = $conflictCode(static fn () => $spoilageService->adjustLossEstimate(
        $recordId,
        [
            'estimated_merchandise_loss_eur' => 7.00,
            'loss_adjustment_reason' => 'Ajuste improcedente sobre un acta con dos campañas vinculadas.',
        ],
        ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación T-BRC-08']
    ));
    $assert(
        'El ajuste multi-campaña devuelve 409 MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE',
        $multiCode === BatchRecallConflictException::MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE,
        (string)$multiCode
    );

    $machineMono = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '42', [
        'machine_type' => 'COMBO',
        'sanitary_status' => 'QUARANTINE',
    ]);
    $machineMonoId = (int)$machineMono['id'];
    $pdo->prepare(
        "INSERT INTO sanitary_spoilage_records
            (record_code, machine_id, technician_id, registered_by, quarantine_origin,
             discarded_units_count, empty_machine_confirmed, affected_batch_codes,
             cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
             evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur, certificate_code)
         VALUES
            ('ACTA-MERMA-2026-9003', :machine_id, :technician_id, :registered_by, 'BATCH_RECALL',
             4, FALSE, 'BRC08-LOTE-A', 7.5, 3.5, 'ON_SITE_ORGANIC_SEALED',
             'https://example.test/t-brc08-acta-mono.jpg',
             'Acta mono-campaña para certificar QA-4.',
             6.00, 'CERT-T-BRC08-9003')"
    )->execute([
        ':machine_id' => $machineMonoId,
        ':technician_id' => $technicianId,
        ':registered_by' => $restockerId,
    ]);
    $monoRecordId = (int)$pdo->query(
        "SELECT id FROM sanitary_spoilage_records WHERE record_code = 'ACTA-MERMA-2026-9003'"
    )->fetchColumn();
    $monoTarget = $targetRepository->insertMachineTarget(new BatchRecallMachineTarget(
        null,
        $campaignAId,
        $machineMonoId,
        (string)$machineMono['code'],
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
    $pdo->prepare(
        "UPDATE batch_recall_machine_targets
            SET status = 'RESOLVED', spoilage_record_id = :record_id,
                discarded_units_count = 4, estimated_loss_eur = 6.00,
                resolved_by = :resolved_by, resolved_at = CURRENT_TIMESTAMP
          WHERE id = :id AND status = 'PENDING'"
    )->execute([
        ':record_id' => $monoRecordId,
        ':resolved_by' => $technicianId,
        ':id' => (int)$monoTarget->getId(),
    ]);
    $monoReason = 'Ajuste mono-campaña conciliado con el albarán sanitario del proveedor.';
    $monoAdjustment = $spoilageService->adjustLossEstimate(
        $monoRecordId,
        [
            'estimated_merchandise_loss_eur' => 9.50,
            'loss_adjustment_reason' => $monoReason,
        ],
        ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación T-BRC-08']
    );
    $monoRecordLoss = (float)$pdo->query(
        'SELECT estimated_merchandise_loss_eur FROM sanitary_spoilage_records WHERE id = ' . $monoRecordId
    )->fetchColumn();
    $monoTargetLoss = (float)$pdo->query(
        'SELECT estimated_loss_eur FROM batch_recall_machine_targets WHERE id = ' . (int)$monoTarget->getId()
    )->fetchColumn();
    $assert(
        'QA-4: el ajuste mono-campaña sincroniza acta y target en 9,50 €',
        abs($monoRecordLoss - 9.50) < 0.001
        && abs($monoTargetLoss - 9.50) < 0.001
        && (string)($monoAdjustment['spoilage_record']['loss_adjustment_reason'] ?? '') === $monoReason,
        'acta=' . $monoRecordLoss . ' · target=' . $monoTargetLoss
    );

    echo "\n--- 4. M33: bloqueo de despacho y liquidación QA-3 ---\n";
    $orderStmt = $pdo->prepare(
        "INSERT INTO product_loading_orders
            (order_code, restocker_id, status, demand_mode, safety_buffer_pct, created_by)
         VALUES (:code, :restocker, :status, 'ALERTS_ONLY', 10, :created_by)
         RETURNING id"
    );
    $orderStmt->execute([
        ':code' => 'PLO-2026-9081',
        ':restocker' => $restockerId,
        ':status' => 'PENDING_PICKING',
        ':created_by' => $coordinatorId,
    ]);
    $pendingOrderId = (int)$orderStmt->fetchColumn();
    $itemStmt = $pdo->prepare(
        "INSERT INTO product_loading_order_items
            (order_id, product_id, reason, requested_qty, batch_code, expiration_date)
         VALUES (:order_id, :product_id, 'MANUAL_ADDITION', 4, 'BRC08-SAFE-INITIAL', CURRENT_DATE + 5)
         RETURNING id"
    );
    $itemStmt->execute([':order_id' => $pendingOrderId, ':product_id' => $productId]);
    (int)$itemStmt->fetchColumn();

    $loadingService = new ProductLoadingOrderService(
        new PdoProductLoadingOrderRepository($pdo),
        new PdoRestockerVanStockRepository($pdo),
        new PdoVendingProductRepository($pdo),
        new PdoUserRepository($pdo),
        new AuditLogger(),
        $pdo
    );
    $dispatchCode = $conflictCode(static fn () => $loadingService->dispatchOrder(
        $pendingOrderId,
        [
            'cold_chamber_exit_temp_celsius' => 3.5,
            'items' => [[
                'product_id' => $productId,
                'dispatched_qty' => 4,
                'batch_code' => 'BRC08-LOTE-A',
                'expiration_date' => (new DateTimeImmutable('+5 days'))->format('Y-m-d'),
            ]],
        ],
        ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación T-BRC-08']
    ));
    $assert(
        'El despacho de un lote retirado devuelve 409 RECALLED_BATCH_FORBIDDEN',
        $dispatchCode === BatchRecallConflictException::RECALLED_BATCH_FORBIDDEN,
        (string)$dispatchCode
    );
    $loadingService->cancelOrder(
        $pendingOrderId,
        'Cancelación de la orden bloqueada para liberar el cupo activo.',
        ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación T-BRC-08']
    );

    $confirmedOrderId = (int)$pdo->query(
        "INSERT INTO product_loading_orders
            (order_code, restocker_id, status, demand_mode, safety_buffer_pct, created_by, confirmed_at)
         VALUES ('PLO-2026-9082', {$restockerId}, 'CONFIRMED_BY_RESTOCKER', 'ALERTS_ONLY', 10, {$coordinatorId}, CURRENT_TIMESTAMP)
         RETURNING id"
    )->fetchColumn();
    $confirmedItemId = (int)$pdo->query(
        "INSERT INTO product_loading_order_items
            (order_id, product_id, reason, requested_qty, dispatched_qty, batch_code, expiration_date)
         VALUES ({$confirmedOrderId}, {$productId}, 'MANUAL_ADDITION', 4, 4, 'BRC08-SAFE-CONFIRMED', CURRENT_DATE + 5)
         RETURNING id"
    )->fetchColumn();
    $targetRepository->insertVanTarget(new BatchRecallVanTarget(
        null,
        $campaignAId,
        BatchRecallVanTargetType::LOADING_ORDER_ITEM,
        $restockerId,
        'Reponedor T-BRC-08',
        null,
        $confirmedOrderId,
        $confirmedItemId,
        'PLO-2026-9082',
        4,
        BatchRecallVanTargetStatus::PENDING,
        null,
        false,
        null,
        null,
        null,
        1.50,
        0.0,
        null,
        null,
        null
    ));
    $detail = $loadingService->getOrder($confirmedOrderId);
    $line = $detail['items'][0] ?? [];
    $assert(
        'La liquidación expone recalled_in_route_qty y no sugiere consumo',
        (int)($line['recalled_in_route_qty'] ?? -1) === 4
        && (int)($line['suggested_restocked_in_machines_qty'] ?? -1) === 0
        && (int)($line['suggested_withdrawn_spoilage_qty'] ?? -1) === 0,
        json_encode($line, JSON_UNESCAPED_UNICODE) ?: ''
    );

    echo "\n--- 5. M33: cancelación resuelve objetivos PENDING ---\n";
    $cancelOrderId = (int)$pdo->query(
        "INSERT INTO product_loading_orders
            (order_code, restocker_id, status, demand_mode, safety_buffer_pct, created_by)
         VALUES ('PLO-2026-9083', {$restockerBId}, 'PENDING_PICKING', 'ALERTS_ONLY', 10, {$coordinatorId})
         RETURNING id"
    )->fetchColumn();
    $cancelItemId = (int)$pdo->query(
        "INSERT INTO product_loading_order_items
            (order_id, product_id, reason, requested_qty, batch_code, expiration_date)
         VALUES ({$cancelOrderId}, {$productId}, 'MANUAL_ADDITION', 2, 'BRC08-SAFE-CANCEL', CURRENT_DATE + 5)
         RETURNING id"
    )->fetchColumn();
    $targetRepository->insertVanTarget(new BatchRecallVanTarget(
        null,
        $campaignAId,
        BatchRecallVanTargetType::LOADING_ORDER_ITEM,
        $restockerBId,
        'Reponedor B T-BRC-08',
        null,
        $cancelOrderId,
        $cancelItemId,
        'PLO-2026-9083',
        2,
        BatchRecallVanTargetStatus::PENDING,
        null,
        false,
        null,
        null,
        null,
        1.50,
        0.0,
        null,
        null,
        null
    ));
    $assert(
        'La orden pendiente conserva su objetivo PENDING antes de cancelar',
        $targetRepository->findPendingVanTargetsByOrderId($cancelOrderId) !== []
    );
    $loadingService->cancelOrder(
        $cancelOrderId,
        'Cancelación justificada para cerrar la línea retirada.',
        ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación T-BRC-08']
    );
    $assert(
        'Cancelar la orden deja el objetivo en RESOLVED',
        $targetRepository->findPendingVanTargetsByOrderId($cancelOrderId) === []
        && (string)$pdo->query(
            "SELECT status FROM batch_recall_van_targets WHERE loading_order_id = {$cancelOrderId}"
        )->fetchColumn() === 'RESOLVED'
    );

    echo "\n--- 6. M34: bloqueo online y conflicto offline ---\n";
    $pdo->prepare('UPDATE machines SET sanitary_status = :status WHERE id = :id')
        ->execute([':status' => 'OK', ':id' => $machineId]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => ['id' => $machineId],
        'vending_products' => ['id' => $productId],
    ], '41', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 0,
        'current_batch_code' => null,
    ]);

    $visitService = new MachineRestockVisitService(
        new PdoMachineRestockVisitRepository($pdo),
        new PdoMachinePlanogramRepository($pdo),
        new PdoRestockerVanStockRepository($pdo),
        new PdoInSituRestockVisitGateway($pdo),
        new PdoTransactionManager($pdo),
        new AuditLogger(),
        null,
        null,
        null,
        null,
        null,
        null,
        $campaignRepository
    );
    $visitPayload = [
        'status' => 'COMPLETED',
        'cabin_temp_celsius' => 3.5,
        'items' => [[
            'slot_code' => 'A1',
            'qty_added' => 5,
            'loaded_batch_code' => 'BRC08-LOTE-A',
        ]],
    ];
    $onlineCode = $conflictCode(static fn () => $visitService->registerVisit(
        $machineId,
        $visitPayload,
        ['id' => $restockerId, 'role' => 'RESTOCKER', 'name' => 'Reponedor T-BRC-08']
    ));
    $assert(
        'La visita online devuelve 409 RECALLED_BATCH_FORBIDDEN',
        $onlineCode === BatchRecallConflictException::RECALLED_BATCH_FORBIDDEN,
        (string)$onlineCode
    );
    $offlinePayload = $visitPayload + ['client_mutation_id' => 'brc08-offline-0001'];
    $offlineCode = $conflictCode(static fn () => $visitService->registerVisit(
        $machineId,
        $offlinePayload,
        ['id' => $restockerId, 'role' => 'RESTOCKER', 'name' => 'Reponedor T-BRC-08']
    ));
    $assert(
        'La visita offline devuelve 409 OFFLINE_VISIT_CONFLICT',
        $offlineCode === BatchRecallConflictException::OFFLINE_VISIT_CONFLICT,
        (string)$offlineCode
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
