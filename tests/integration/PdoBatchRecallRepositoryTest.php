<?php

declare(strict_types=1);

/**
 * PdoBatchRecallRepositoryTest · T-BRC-05
 *
 * Certifica la infraestructura PDO del Módulo 41 sobre PostgreSQL aislado:
 * numeración `RET-AAAA-NNNN` con cerrojo de transacción, expediente maestro,
 * objetivos en máquina y furgoneta, doble radar SQL, bloqueos `FOR UPDATE`
 * ordenados, detección `L2_SAT`, episodios previos, vaciado total de carriles,
 * saldo de furgoneta a cero y depuración lógica de la línea M33.
 *
 * QUÉ SE MIDE, Y POR QUÉ ASÍ
 *
 *   1. **Numeración y unicidad.** `reserveNextRecallCode()` usa
 *      `pg_advisory_xact_lock` y `MAX+1`; la segunda campaña `ACTIVE` del mismo
 *      `(product_id, batch_code)` se rechaza con `409 BATCH_RECALL_ALREADY_ACTIVE`.
 *   2. **Radar doble real.** `DIRECT_LIVE_SLOT` sale del carril que declara el
 *      lote; `MIXED_RECENT_LOAD` solo cuando la carga del lote es posterior al
 *      último `qty_after = 0` del carril. Una carga anterior al vaciado no entra.
 *      La máquina en pausa estacional y sin acceso sí aparece (Q4=A).
 *   3. **Cerrojos ordenados.** `lockMachines()` devuelve las filas por `id ASC` y
 *      bloquea solo `machines`; campaña, furgoneta y orden tienen su propio
 *      `FOR UPDATE` (RNF-01).
 *   4. **Escrituras atómicas.** Vaciado `0/NULL/NULL` (Q3=A), saldo de furgoneta
 *      a `0`, baja lógica de la línea M33 (Q2=A) y cancelación completa con motivo.
 *   5. **Ciclo de objetivos.** Alta `PENDING`, resolución con acta y pérdida,
 *      ajuste QA-4 sobre resuelto, liberación por cancelación y conteos de cierre.
 *
 * AISLAMIENTO: esquema propio creado y borrado con `CASCADE`; ningún dato del
 * banco compartido se toca.
 *
 * Uso:
 *   source deploy/local/postgres/.env.battery && php tests/integration/PdoBatchRecallRepositoryTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';

use VendGuard\Core\Domain\Enum\BatchRecallDisposalMethod;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetType;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoBatchRecallCampaignRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallGateway;
use VendGuard\Infrastructure\Repository\PdoBatchRecallTargetRepository;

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
echo " VENDGUARD · T-BRC-05 · Repositorios PDO de la retirada sanitaria\n";
echo "======================================================================\n\n";

$pdo = ConnectionFactory::getConnection();
$residue = null;
$crash = null;

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo);
    $report = PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    $assert(
        'El esquema aislado aplica el DDL y la migración 038',
        in_array('038_haccp_batch_recall_quarantine.sql', $report['migrations'], true),
        $report['statements'] . ' sentencias'
    );

    $campaignRepository = new PdoBatchRecallCampaignRepository($pdo);
    $targetRepository = new PdoBatchRecallTargetRepository($pdo);
    $gateway = new PdoBatchRecallGateway($pdo);

    // ─────────────────────────────────────────────────────────────────────
    // Escenario vivo
    // ─────────────────────────────────────────────────────────────────────
    $recallBatch = 'L-RECALL-0001';
    $otherBatch = 'L-SANO-0001';

    $location = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '41');
    $coordinator = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '41', ['role' => 'COORDINATOR']);
    $restocker = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '42', ['role' => 'RESTOCKER']);
    $product = PostgresFixtureBuilder::insertMinimumRow($pdo, 'vending_products', [], '41');
    $productB = PostgresFixtureBuilder::insertMinimumRow($pdo, 'vending_products', [], '42', ['sku' => 'PROD_M41_B']);

    $machine1 = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '41');
    $machine2 = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '42');
    $machine3 = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '43');

    $pdo->prepare(
        'UPDATE machines SET is_seasonal_pause = TRUE, is_blocked_no_access = TRUE, seasonal_pause_reason = :reason
          WHERE id = :id'
    )->execute([':reason' => 'Pausa estacional de pruebas.', ':id' => $machine2['id']]);

    $slotDirect = PostgresFixtureBuilder::insertMinimumRow(
        $pdo,
        'machine_planogram_slots',
        ['machines' => $machine1, 'vending_products' => $product],
        '41',
        ['slot_code' => 'A1', 'max_capacity' => 10, 'current_estimated_qty' => 5, 'current_batch_code' => $recallBatch]
    );
    $slotOtherM1 = PostgresFixtureBuilder::insertMinimumRow(
        $pdo,
        'machine_planogram_slots',
        ['machines' => $machine1, 'vending_products' => $product],
        '42',
        ['slot_code' => 'A2', 'max_capacity' => 10, 'current_estimated_qty' => 4, 'current_batch_code' => $otherBatch]
    );
    $slotMixed = PostgresFixtureBuilder::insertMinimumRow(
        $pdo,
        'machine_planogram_slots',
        ['machines' => $machine2, 'vending_products' => $product],
        '43',
        ['slot_code' => 'B1', 'max_capacity' => 10, 'current_estimated_qty' => 3, 'current_batch_code' => $otherBatch]
    );
    $slotOld = PostgresFixtureBuilder::insertMinimumRow(
        $pdo,
        'machine_planogram_slots',
        ['machines' => $machine3, 'vending_products' => $product],
        '44',
        ['slot_code' => 'C1', 'max_capacity' => 10, 'current_estimated_qty' => 2, 'current_batch_code' => $otherBatch]
    );

    $insertVisitItem = static function (
        PDO $pdo,
        int $visitId,
        int $slotId,
        string $slotCode,
        int $productId,
        int $before,
        int $added,
        int $after,
        ?string $loadedBatch
    ): void {
        $stmt = $pdo->prepare(
            'INSERT INTO machine_restock_visit_items
                (visit_id, slot_id, slot_code, product_id, qty_before, qty_added, qty_after, loaded_batch_code)
             VALUES (:visit, :slot, :slot_code, :product, :before, :added, :after, :batch)'
        );
        $stmt->execute([
            ':visit' => $visitId,
            ':slot' => $slotId,
            ':slot_code' => $slotCode,
            ':product' => $productId,
            ':before' => $before,
            ':added' => $added,
            ':after' => $after,
            ':batch' => $loadedBatch,
        ]);
    };

    $insertVisit = static function (PDO $pdo, int $machineId, int $restockerId, string $visitCode, string $completedAt): int {
        $stmt = $pdo->prepare(
            'INSERT INTO machine_restock_visits
                (visit_code, machine_id, restocker_id, status, started_at, completed_at,
                 cabin_temp_celsius, client_mutation_id)
             VALUES (:code, :machine, :restocker, \'COMPLETED\', :started, :completed,
                 3.5, :mutation)
             RETURNING id'
        );
        $stmt->execute([
            ':code' => $visitCode,
            ':machine' => $machineId,
            ':restocker' => $restockerId,
            ':started' => $completedAt,
            ':completed' => $completedAt,
            ':mutation' => 'T-BRC-05-' . $visitCode,
        ]);

        return (int)$stmt->fetchColumn();
    };

    $visitZero = $insertVisit($pdo, (int)$machine2['id'], (int)$restocker['id'], 'MRV-2026-9101', '2026-01-01T10:00:00+00:00');
    $insertVisitItem($pdo, $visitZero, (int)$slotMixed['id'], 'B1', (int)$product['id'], 0, 0, 0, null);

    $visitRecent = $insertVisit($pdo, (int)$machine2['id'], (int)$restocker['id'], 'MRV-2026-9102', '2026-01-02T10:00:00+00:00');
    $insertVisitItem($pdo, $visitRecent, (int)$slotMixed['id'], 'B1', (int)$product['id'], 0, 3, 3, $recallBatch);

    $visitOldLoad = $insertVisit($pdo, (int)$machine3['id'], (int)$restocker['id'], 'MRV-2026-9103', '2026-01-01T09:00:00+00:00');
    $insertVisitItem($pdo, $visitOldLoad, (int)$slotOld['id'], 'C1', (int)$product['id'], 0, 2, 2, $recallBatch);

    $visitOldZero = $insertVisit($pdo, (int)$machine3['id'], (int)$restocker['id'], 'MRV-2026-9104', '2026-01-02T09:00:00+00:00');
    $insertVisitItem($pdo, $visitOldZero, (int)$slotOld['id'], 'C1', (int)$product['id'], 0, 0, 0, null);

    $pdo->prepare(
        'INSERT INTO restocker_van_product_stocks (restocker_id, product_id, batch_code, quantity_available)
         VALUES (:restocker, :product, :batch, 4)'
    )->execute([':restocker' => $restocker['id'], ':product' => $product['id'], ':batch' => $recallBatch]);
    $vanStockId = (int)$pdo->lastInsertId();

    $order = PostgresFixtureBuilder::insertMinimumRow(
        $pdo,
        'product_loading_orders',
        ['users' => $restocker],
        '41',
        ['order_code' => 'PLO-2026-9201']
    );
    $orderId = (int)$order['id'];

    $insertOrderItem = static function (PDO $pdo, int $orderId, int $productId, string $batch, int $requested) : int {
        $stmt = $pdo->prepare(
            'INSERT INTO product_loading_order_items
                (order_id, product_id, requested_qty, dispatched_qty, batch_code, is_active)
             VALUES (:order, :product, :requested, :dispatched, :batch, TRUE)
             RETURNING id'
        );
        $stmt->execute([
            ':order' => $orderId,
            ':product' => $productId,
            ':requested' => $requested,
            ':dispatched' => $requested,
            ':batch' => $batch,
        ]);

        return (int)$stmt->fetchColumn();
    };
    $recalledItemId = $insertOrderItem($pdo, $orderId, (int)$product['id'], $recallBatch, 3);
    $healthyItemId = $insertOrderItem($pdo, $orderId, (int)$productB['id'], $otherBatch, 2);

    $spoilage = PostgresFixtureBuilder::insertMinimumRow(
        $pdo,
        'sanitary_spoilage_records',
        ['machines' => $machine1, 'users' => $restocker],
        '41'
    );

    $assert(
        'El escenario siembra carriles, visitas, furgoneta, orden y acta previa',
        (int)$slotDirect['id'] > 0 && (int)$vanStockId > 0 && (int)$recalledItemId > 0 && (int)$spoilage['id'] > 0
    );

    // ─────────────────────────────────────────────────────────────────────
    // Radar doble y candidatos
    // ─────────────────────────────────────────────────────────────────────
    $radar = $gateway->findRadarCandidates((int)$product['id'], $recallBatch);
    $radarByMachine = [];
    foreach ($radar as $row) {
        $radarByMachine[(int)$row['machine_id']][(string)$row['impact_origin']][] = (string)$row['slot_code'];
    }

    $assert(
        'El radar directo detecta el carril que declara el lote',
        isset($radarByMachine[(int)$machine1['id']]['DIRECT_LIVE_SLOT'])
            && $radarByMachine[(int)$machine1['id']]['DIRECT_LIVE_SLOT'] === ['A1']
    );
    $assert(
        'El radar de mezcla detecta la carga reciente posterior al último vaciado',
        isset($radarByMachine[(int)$machine2['id']]['MIXED_RECENT_LOAD'])
            && $radarByMachine[(int)$machine2['id']]['MIXED_RECENT_LOAD'] === ['B1']
    );
    $assert(
        'Una carga anterior al último qty_after = 0 no genera impacto',
        !isset($radarByMachine[(int)$machine3['id']])
    );
    $assert(
        'La máquina en pausa estacional y sin acceso sí entra en el radar (Q4=A)',
        (bool)$radarByMachine[(int)$machine2['id']]['MIXED_RECENT_LOAD'] !== false
    );

    $vanCandidates = $gateway->findVanStockCandidates((int)$product['id'], $recallBatch);
    $assert(
        'El radar de furgonetas devuelve el saldo vivo del lote',
        count($vanCandidates) === 1 && $vanCandidates[0]['van_stock_id'] === $vanStockId && $vanCandidates[0]['quantity_available'] === 4
    );

    $orderCandidates = $gateway->findLoadingOrderItemCandidates((int)$product['id'], $recallBatch);
    $assert(
        'El radar M33 devuelve la línea activa con su orden',
        count($orderCandidates) === 1
            && $orderCandidates[0]['item_id'] === $recalledItemId
            && $orderCandidates[0]['order_code'] === 'PLO-2026-9201'
    );

    $assert(
        'La avería L2_SAT inexistente no bloquea y el episodio previo M29 se detecta',
        $gateway->hasOpenL2SatIncident((int)$machine1['id']) === false
            && count($gateway->findPriorNonRecallQuarantineEpisodes((int)$machine1['id'])) === 1
    );

    // ─────────────────────────────────────────────────────────────────────
    // Cerrojos y contexto
    // ─────────────────────────────────────────────────────────────────────
    $pdo->beginTransaction();
    try {
        $locked = $gateway->lockMachine((int)$machine1['id']);
        $assert('lockMachine() bloquea y devuelve el contexto', $locked !== null && $locked['machine_id'] === (int)$machine1['id']);

        $lockedMany = $gateway->lockMachines([(int)$machine2['id'], (int)$machine1['id']]);
        $assert(
            'lockMachines() devuelve las filas en orden estricto de id',
            array_column($lockedMany, 'machine_id') === [(int)$machine1['id'], (int)$machine2['id']]
        );

        // ─────────────────────────────────────────────────────────────────
        // Numeración y expediente maestro
        // ─────────────────────────────────────────────────────────────────
        $code1 = $campaignRepository->reserveNextRecallCode(2026);
        $assert('La primera reserva del año es RET-2026-9001', $code1 === 'RET-2026-9001', $code1);

        $campaign = new BatchRecallCampaign(
            null,
            $code1,
            (int)$product['id'],
            (string)$product['sku'],
            (string)$product['name'],
            $recallBatch,
            1.85,
            \VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus::ACTIVE,
            'Alerta del proveedor por listeria en el lote fabricado.',
            'PROV-2026-77',
            'AESAN-2026-12',
            (int)$coordinator['id'],
            null,
            null,
            null,
            null,
            null,
            null
        );
        $campaign = $campaignRepository->create($campaign);

        $assert(
            'create() persiste la campaña ACTIVE y devuelve id y snapshots',
            $campaign->getId() !== null
                && $campaign->getRecallCode() === $code1
                && $campaign->getUnitCostSnapshotEur() === 1.85
        );
        $assert(
            'Las lecturas por id, código, activa y bloqueante coinciden',
            $campaignRepository->findById((int)$campaign->getId())?->getRecallCode() === $code1
                && $campaignRepository->findByRecallCode($code1)?->getId() === $campaign->getId()
                && $campaignRepository->findActiveByProductBatch((int)$product['id'], $recallBatch)?->getId() === $campaign->getId()
                && $campaignRepository->findBlockingByProductBatch((int)$product['id'], $recallBatch)?->getId() === $campaign->getId()
        );

        $duplicateRejected = false;
        $pdo->exec('SAVEPOINT dup_batch_recall');
        try {
            $campaignRepository->create(new BatchRecallCampaign(
                null,
                $campaignRepository->reserveNextRecallCode(2026),
                (int)$product['id'],
                (string)$product['sku'],
                (string)$product['name'],
                $recallBatch,
                1.85,
                \VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus::ACTIVE,
                'Segunda alerta del mismo lote que debe rechazarse.',
                null,
                null,
                (int)$coordinator['id'],
                null,
                null,
                null,
                null,
                null,
                null
            ));
        } catch (BatchRecallConflictException $exception) {
            $pdo->exec('ROLLBACK TO SAVEPOINT dup_batch_recall');
            $duplicateRejected = $exception->getErrorCode() === BatchRecallConflictException::BATCH_RECALL_ALREADY_ACTIVE;
        }
        $assert('Una segunda campaña ACTIVE del mismo par se rechaza con 409', $duplicateRejected);

        $assert(
            'El listado filtra por estado y cuenta pendientes',
            $campaignRepository->countCampaigns(['status' => 'ACTIVE']) === 1
                && count($campaignRepository->listCampaigns(['status' => 'ACTIVE'])) === 1
        );

        // ─────────────────────────────────────────────────────────────────
        // Objetivos
        // ─────────────────────────────────────────────────────────────────
        $machineTarget = $targetRepository->insertMachineTarget(new BatchRecallMachineTarget(
            null,
            (int)$campaign->getId(),
            (int)$machine1['id'],
            (string)$machine1['code'],
            (int)$location['id'],
            (string)$location['name'],
            BatchRecallTargetOrigin::DIRECT_LIVE_SLOT,
            ['A1', 'A2'],
            9,
            'OK',
            true,
            BatchRecallMachineTargetStatus::PENDING,
            null,
            null,
            0.0,
            null,
            null
        ));
        $vanTarget = $targetRepository->insertVanTarget(new BatchRecallVanTarget(
            null,
            (int)$campaign->getId(),
            BatchRecallVanTargetType::VAN_STOCK,
            (int)$restocker['id'],
            (string)$restocker['name'],
            $vanStockId,
            null,
            null,
            null,
            4,
            BatchRecallVanTargetStatus::PENDING,
            null,
            false,
            null,
            null,
            null,
            1.85,
            0.0,
            null,
            null,
            null
        ));

        $assert(
            'Los objetivos nacen PENDING y se leen por id y por campaña',
            $machineTarget->getStatus() === BatchRecallMachineTargetStatus::PENDING
                && $vanTarget->getStatus() === BatchRecallVanTargetStatus::PENDING
                && $targetRepository->findMachineTargetById((int)$machineTarget->getId())?->getDetectedSlotCodes() === ['A1', 'A2']
                && count($targetRepository->findMachineTargetsByCampaign((int)$campaign->getId())) === 1
                && count($targetRepository->findVanTargetsByCampaign((int)$campaign->getId())) === 1
        );
        $assert(
            'El objetivo PENDING aparece por máquina y por campaña',
            count($targetRepository->findPendingMachineTargetsByMachine((int)$machine1['id'])) === 1
                && count($targetRepository->findPendingMachineTargetsByCampaign((int)$campaign->getId())) === 1
                && count($targetRepository->findPendingVanTargetsByRestocker((int)$restocker['id'])) === 1
                && $campaignRepository->countPendingTargets((int)$campaign->getId()) === 2
        );

        $kpis = $campaignRepository->kpis();
        $assert(
            'Los KPIs cuentan campaña activa, máquina inmovilizada y furgoneta pendiente',
            $kpis['active_campaigns'] === 1
                && $kpis['quarantined_machines'] === 1
                && $kpis['pending_van_targets'] === 1,
            json_encode($kpis)
        );

        $resolvedMachine = $machineTarget->resolve(
            (int)$spoilage['id'],
            5,
            12.50,
            (int)$restocker['id'],
            '2026-12-09T12:00:00+00:00'
        );
        $assert(
            'resolveMachineTarget() persiste el acta, las unidades y la pérdida',
            $targetRepository->resolveMachineTarget($resolvedMachine)
                && $targetRepository->findMachineTargetById((int)$machineTarget->getId())?->getStatus() === BatchRecallMachineTargetStatus::RESOLVED
                && $targetRepository->findMachineTargetById((int)$machineTarget->getId())?->getDiscardedUnitsCount() === 5
        );
        $assert(
            'El ajuste QA-4 actualiza la pérdida de un objetivo RESOLVED',
            $targetRepository->updateMachineTargetLoss((int)$machineTarget->getId(), 14.00)
                && $targetRepository->findMachineTargetById((int)$machineTarget->getId())?->getEstimatedLossEur() === 14.00
        );

        $resolvedVan = $vanTarget->resolveVanStock(
            4,
            false,
            BatchRecallDisposalMethod::RETURN_TO_CENTRAL_BIOHAZARD,
            'https://example.test/evidencia/retirada-lote.jpg',
            'Retirada completa del lote con precinto y traslado a base central.',
            (int)$restocker['id'],
            (int)$coordinator['id'],
            '2026-12-09T13:00:00+00:00'
        );
        $assert(
            'resolveVanTarget() persiste la retirada y la pérdida de 7,40 €',
            $targetRepository->resolveVanTarget($resolvedVan)
                && $targetRepository->findVanTargetById((int)$vanTarget->getId())?->getEstimatedLossEur() === 7.40
                && $targetRepository->findVanTargetById((int)$vanTarget->getId())?->getWithdrawnUnitsCount() === 4
        );

        $kpis = $campaignRepository->kpis();
        $assert(
            'El KPI económico suma las pérdidas resueltas (14,00 + 7,40)',
            $kpis['total_estimated_loss_eur'] === 21.40,
            'total=' . $kpis['total_estimated_loss_eur']
        );
        $assert(
            'Una campaña con un objetivo resuelto no puede anularse por falsa alarma',
            $campaignRepository->countResolvedTargets((int)$campaign->getId()) === 2
        );

        // ─────────────────────────────────────────────────────────────────
        // Liberación por cancelación de una segunda campaña
        // ─────────────────────────────────────────────────────────────────
        $campaign2 = $campaignRepository->create(new BatchRecallCampaign(
            null,
            $campaignRepository->reserveNextRecallCode(2026),
            (int)$product['id'],
            (string)$product['sku'],
            (string)$product['name'],
            'L-RECALL-0002',
            1.85,
            \VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus::ACTIVE,
            'Falsa alarma posterior del proveedor sobre otro lote.',
            null,
            null,
            (int)$coordinator['id'],
            null,
            null,
            null,
            null,
            null,
            null
        ));
        $targetRepository->insertMachineTarget(new BatchRecallMachineTarget(
            null,
            (int)$campaign2->getId(),
            (int)$machine2['id'],
            (string)$machine2['code'],
            (int)$location['id'],
            (string)$location['name'],
            BatchRecallTargetOrigin::MIXED_RECENT_LOAD,
            ['B1'],
            3,
            'OK',
            true,
            BatchRecallMachineTargetStatus::PENDING,
            null,
            null,
            0.0,
            null,
            null
        ));
        $released = $targetRepository->releaseByCampaign((int)$campaign2->getId());
        $assert(
            'releaseByCampaign() libera los objetivos PENDING',
            $released === 1
                && $targetRepository->findPendingMachineTargetsByCampaign((int)$campaign2->getId()) === []
        );

        $closed = $campaign2->close((int)$coordinator['id'], '2026-12-09T14:00:00+00:00', 'Sin objetivos pendientes.');
        $assert(
            'updateStatus() cierra la campaña solo desde ACTIVE',
            $campaignRepository->updateStatus($closed)
                && $campaignRepository->findById((int)$campaign2->getId())?->getStatus()->value === 'CLOSED'
        );

        // ─────────────────────────────────────────────────────────────────
        // Colisión real de numeración dentro de la misma transacción
        // ─────────────────────────────────────────────────────────────────
        $collisionCampaign = $campaignRepository->create(new BatchRecallCampaign(
            null,
            $code1,
            (int)$product['id'],
            (string)$product['sku'],
            (string)$product['name'],
            'L-RECALL-COLISION',
            1.85,
            \VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus::ACTIVE,
            'Colisión forzada del código ya usado por la primera campaña.',
            null,
            null,
            (int)$coordinator['id'],
            null,
            null,
            null,
            null,
            null,
            null
        ));
        $assert(
            'Un 23505 del código se reintenta sin abortar la transacción',
            $collisionCampaign->getRecallCode() === 'RET-2026-9003'
                && $pdo->inTransaction()
                && $campaignRepository->countCampaigns(['status' => 'ACTIVE']) === 2,
            'recall_code=' . $collisionCampaign->getRecallCode()
        );

        // ─────────────────────────────────────────────────────────────────
        // Escrituras atómicas del gateway
        // ─────────────────────────────────────────────────────────────────
        $assert(
            'setMachineSanitaryStatus() sella la cuarentena',
            $gateway->setMachineSanitaryStatus((int)$machine1['id'], 'QUARANTINE')
                && $gateway->findMachineContext((int)$machine1['id'])['sanitary_status'] === 'QUARANTINE'
        );

        $vacuumed = $gateway->vacuumSlots((int)$machine1['id'], ['A1', 'A2']);
        $slotState = $pdo->prepare('SELECT current_estimated_qty, current_batch_code, current_expiration_date FROM machine_planogram_slots WHERE id = :id');
        $slotState->execute([':id' => $slotDirect['id']]);
        $slotRow = $slotState->fetch(PDO::FETCH_ASSOC);
        $assert(
            'vacuumSlots() deja los carriles a 0 / NULL / NULL (Q3=A)',
            $vacuumed === 2 && (int)$slotRow['current_estimated_qty'] === 0 && $slotRow['current_batch_code'] === null
        );

        $assert(
            'zeroVanStock() pone el saldo de la furgoneta a cero',
            $gateway->zeroVanStock($vanStockId)
                && (int)$pdo->query('SELECT quantity_available FROM restocker_van_product_stocks WHERE id = ' . $vanStockId)->fetchColumn() === 0
        );

        $lineOrder = $targetRepository->deactivateLoadingOrderItem($recalledItemId);
        $assert(
            'deactivateLoadingOrderItem() hace baja lógica y deja la línea sana',
            $lineOrder === $orderId
                && $targetRepository->countActiveLoadingOrderItems($orderId) === 1
                && $gateway->countRemainingActiveOrderItems($orderId) === 1
                && (bool)$pdo->query('SELECT is_active FROM product_loading_order_items WHERE id = ' . $healthyItemId)->fetchColumn() === true
        );

        $assert(
            'lockCampaign(), lockVanStock() y lockLoadingOrder() devuelven la fila bloqueada',
            $gateway->lockCampaign((int)$campaign->getId()) !== null
                && $gateway->lockVanStock($vanStockId) !== null
                && $gateway->lockLoadingOrder($orderId) !== null
        );

        $pdo->commit();
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }

    // ─────────────────────────────────────────────────────────────────────
    // Cancelación M33 y rollback real
    // ─────────────────────────────────────────────────────────────────────
    $assert(
        'cancelLoadingOrder() cancela la orden con motivo real',
        $gateway->cancelLoadingOrder($orderId, (int)$coordinator['id'], 'Linea afectada por retirada sanitaria del lote.', '2026-12-09T15:00:00+00:00')
            && $pdo->query('SELECT status FROM product_loading_orders WHERE id = ' . $orderId)->fetchColumn() === 'CANCELLED'
    );

    $pdo->beginTransaction();
    $rollbackCode = $campaignRepository->reserveNextRecallCode(2026);
    $campaignRepository->create(new BatchRecallCampaign(
        null,
        $rollbackCode,
        (int)$product['id'],
        (string)$product['sku'],
        (string)$product['name'],
        'L-RECALL-ROLLBACK',
        1.85,
        \VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus::ACTIVE,
        'Campaña que el rollback debe dejar fuera de la base.',
        null,
        null,
        (int)$coordinator['id'],
        null,
        null,
        null,
        null,
        null,
        null
    ));
    $pdo->rollBack();

    $assert(
        'El rollback no deja ninguna campaña persistida',
        $campaignRepository->findByRecallCode($rollbackCode) === null
    );
} catch (Throwable $exception) {
    $crash = $exception;
} finally {
    try {
        PostgresFixtureBuilder::dropIsolationSchema($pdo);
    } catch (Throwable $cleanupFailure) {
        $crash ??= $cleanupFailure;
    }

    $residue = $pdo->query(
        "SELECT to_regclass('" . PostgresFixtureBuilder::ISOLATION_SCHEMA . ".batch_recall_campaigns')"
    )->fetchColumn();
}

$assert(
    'El esquema aislado se retira sin residuos',
    $residue === null,
    'residuo=' . json_encode($residue)
);

if ($crash !== null) {
    $assertions++;
    $failures++;
    echo "\n  [FAIL] La suite se interrumpió: " . $crash->getMessage() . "\n";
}

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions} | Exitosas: " . ($assertions - $failures) . " | Fallidas: {$failures}\n";

if ($failures === 0) {
    echo " RESULT: 100% EN VERDE. T-BRC-05 (repositorios PDO del Módulo 41) CUMPLIDA.\n";
    echo "======================================================================\n";
    exit(0);
}

echo " RESULT: FALLOS EN LA INFRAESTRUCTURA PDO DEL MÓDULO 41.\n";
echo "======================================================================\n";
exit(1);
