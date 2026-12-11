<?php

declare(strict_types=1);

/**
 * BatchRecallExecutionServiceTest · T-BRC-07
 *
 * Certifica la ejecución sanitaria sin abrir PostgreSQL: retirada unificada
 * multi-campaña, guarda QA-1, cerrojo C1 solo L2_SAT, Acta M29 + certificado,
 * vaciado total Q3=A, retirada VAN_STOCK y depuración Q2=A/QA-5.
 *
 * QUÉ SE MIDE, Y POR QUÉ ASÍ
 *
 *   1. **Un solo acto multi-campaña (Q1=A).** Dos campañas activas en la misma
 *      máquina se cierran con un acta única y asignaciones por campaña.
 *   2. **QA-1.** Un Reponedor no puede levantar una cuarentena previa ajena al
 *      recall; el Técnico sí.
 *   3. **C1/Q6.** Solo una avería L2_SAT abierta bloquea la reapertura.
 *   4. **M29.** El acta nace BATCH_RECALL, con certificado, vínculos previos y
 *      pérdida congelada; el vaciado alcanza todos los carriles.
 *   5. **Furgoneta y M33.** El saldo se pone a cero; la línea se depura y la
 *      orden se cancela solo cuando no quedan líneas vivas (QA-5).
 *   6. **Art. V.4.** La respuesta del Reponedor no contiene importes.
 *
 * Los dobles son exclusivamente de prueba (`tests/`), nunca de producción.
 *
 * Uso:
 *   php tests/unit/BatchRecallExecutionServiceTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/BatchRecallCampaignServiceFakes.php';
require_once __DIR__ . '/../Support/BatchRecallExecutionServiceFakes.php';

use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\BatchRecallExecutionService;
use VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus;
use VendGuard\Core\Domain\Enum\BatchRecallDisposalMethod;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetType;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallForbiddenException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;
use VendGuard\Core\Domain\Model\User;
use VendGuard\Core\Domain\Model\UserRole;
use VendGuard\Core\Service\BatchRecallValidator;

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
echo " VENDGUARD · T-BRC-07 · Ejecución de retirada sanitaria\n";
echo "======================================================================\n\n";

$restocker = new User(5, 'Reponedor Uno', 'r5@test.es', 'hash', UserRole::RESTOCKER, null, true, null, null, null, false, null);
$technician = new User(6, 'Técnico Uno', 't6@test.es', 'hash', UserRole::TECHNICIAN, null, true, null, null, null, false, null);
$coordinator = new User(7, 'Coordinadora', 'c7@test.es', 'hash', UserRole::COORDINATOR, null, true, null, null, null, false, null);

$campaigns = new FakeCampaignRepository();
$targets = new FakeTargetRepository();
$campaigns->targets = $targets;
$gateway = new FakeGateway();
$users = new FakeUserRepository([5 => $restocker, 6 => $technician, 7 => $coordinator]);
$records = new FakeSanitarySpoilageRecordRepository();
$transactions = new FakeTransactionManager();
$auditRepo = new FakeAuditRepository();
$audit = new AuditLogger($auditRepo);

$service = new BatchRecallExecutionService(
    $campaigns,
    $targets,
    $gateway,
    $users,
    $records,
    $transactions,
    $audit
);

$makeCampaign = static function (int $id, string $code, string $batch): BatchRecallCampaign {
    return new BatchRecallCampaign(
        $id,
        $code,
        1,
        'PROD_M41',
        'Producto M41',
        $batch,
        2.50,
        BatchRecallCampaignStatus::ACTIVE,
        'Alerta sanitaria del proveedor por lote contaminado.',
        'PROV-2026-77',
        'AESAN-2026-12',
        7,
        null,
        null,
        null,
        null,
        null,
        null
    );
};

$makeMachineTarget = static function (
    int $id,
    int $campaignId,
    int $machineId,
    array $slots,
    int $units,
    bool $appliedByRecall,
    string $preStatus = 'OK'
): BatchRecallMachineTarget {
    return new BatchRecallMachineTarget(
        $id,
        $campaignId,
        $machineId,
        'M-00' . $machineId,
        100 + $machineId,
        'Sede ' . $machineId,
        BatchRecallTargetOrigin::DIRECT_LIVE_SLOT,
        $slots,
        $units,
        $preStatus,
        $appliedByRecall,
        BatchRecallMachineTargetStatus::PENDING,
        null,
        null,
        0.0,
        null,
        null
    );
};

$makeVanTarget = static function (int $id, int $campaignId, int $restockerId, int $vanStockId, int $qty): BatchRecallVanTarget {
    return new BatchRecallVanTarget(
        $id,
        $campaignId,
        BatchRecallVanTargetType::VAN_STOCK,
        $restockerId,
        'Reponedor ' . $restockerId,
        $vanStockId,
        null,
        null,
        null,
        $qty,
        BatchRecallVanTargetStatus::PENDING,
        null,
        false,
        null,
        null,
        null,
        2.50,
        0.0,
        null,
        null,
        null
    );
};

$makeOrderTarget = static function (int $id, int $campaignId, int $orderId, int $itemId): BatchRecallVanTarget {
    return new BatchRecallVanTarget(
        $id,
        $campaignId,
        BatchRecallVanTargetType::LOADING_ORDER_ITEM,
        5,
        'Reponedor Uno',
        null,
        $orderId,
        $itemId,
        'PLO-2026-' . $orderId,
        3,
        BatchRecallVanTargetStatus::PENDING,
        null,
        false,
        null,
        null,
        null,
        2.50,
        0.0,
        null,
        null,
        null
    );
};

$campaigns->campaigns = [
    $makeCampaign(10, 'RET-2026-9001', 'LOTE-A'),
    $makeCampaign(11, 'RET-2026-9002', 'LOTE-B'),
    $makeCampaign(12, 'RET-2026-9003', 'LOTE-C'),
];

$targets->machineTargets = [
    $makeMachineTarget(100, 10, 1, ['A1', 'A2'], 7, true),
    $makeMachineTarget(101, 11, 1, ['B1'], 3, true),
    $makeMachineTarget(102, 10, 2, ['A1'], 2, false, 'QUARANTINE'),
    $makeMachineTarget(103, 10, 3, ['A1'], 1, true),
    $makeMachineTarget(104, 10, 4, ['A1'], 0, true),
    $makeMachineTarget(107, 12, 7, ['C1'], 1, true),
    $makeMachineTarget(108, 10, 7, ['D1'], 1, true),
    $makeMachineTarget(109, 12, 8, ['E1'], 1, true),
];
$targets->vanTargets = [
    $makeVanTarget(300, 10, 5, 50, 4),
    $makeVanTarget(302, 11, 6, 51, 2),
    $makeOrderTarget(400, 10, 60, 70),
    $makeOrderTarget(401, 11, 61, 71),
    $makeOrderTarget(402, 10, 62, 72),
    $makeOrderTarget(403, 10, 63, 73),
];

$gateway->machineContexts = [
    1 => ['machine_id' => 1, 'machine_code' => 'M-001', 'location_id' => 101, 'machine_type' => 'PERISHABLE_FOOD', 'location_name' => 'Sede 1', 'sanitary_status' => 'QUARANTINE', 'is_active' => true, 'is_deleted' => false],
    2 => ['machine_id' => 2, 'machine_code' => 'M-002', 'location_id' => 102, 'machine_type' => 'PERISHABLE_FOOD', 'location_name' => 'Sede 2', 'sanitary_status' => 'QUARANTINE', 'is_active' => true, 'is_deleted' => false],
    3 => ['machine_id' => 3, 'machine_code' => 'M-003', 'location_id' => 103, 'machine_type' => 'COLD_DRINKS', 'location_name' => 'Sede 3', 'sanitary_status' => 'QUARANTINE', 'is_active' => true, 'is_deleted' => false],
    4 => ['machine_id' => 4, 'machine_code' => 'M-004', 'location_id' => 104, 'machine_type' => 'SNACKS', 'location_name' => 'Sede 4', 'sanitary_status' => 'QUARANTINE', 'is_active' => true, 'is_deleted' => false],
    6 => ['machine_id' => 6, 'machine_code' => 'M-006', 'location_id' => 106, 'machine_type' => 'SNACKS', 'location_name' => 'Sede 6', 'sanitary_status' => 'QUARANTINE', 'is_active' => true, 'is_deleted' => false],
    7 => ['machine_id' => 7, 'machine_code' => 'M-007', 'location_id' => 107, 'machine_type' => 'SNACKS', 'location_name' => 'Sede 7', 'sanitary_status' => 'QUARANTINE', 'is_active' => true, 'is_deleted' => false],
    8 => ['machine_id' => 8, 'machine_code' => 'M-008', 'location_id' => 108, 'machine_type' => 'SNACKS', 'location_name' => 'Sede 8', 'sanitary_status' => 'QUARANTINE', 'is_active' => true, 'is_deleted' => false],
];
$gateway->coverage = [1 => 5, 2 => 5, 3 => 6, 4 => 5, 7 => 5, 8 => 5];
$gateway->openL2Sat = [3 => true];
$gateway->priorEpisodes = [1 => [['id' => 80, 'record_code' => 'ACTA-MERMA-2026-0001', 'quarantine_origin' => 'BIOLOGICAL_CLOCK_4H', 'incident_id' => 44, 'maintenance_order_id' => 55, 'created_at' => '2026-12-01T10:00:00+00:00']], 2 => [['id' => 80, 'record_code' => 'ACTA-MERMA-2026-0001', 'quarantine_origin' => 'BIOLOGICAL_CLOCK_4H', 'incident_id' => 44, 'maintenance_order_id' => 55, 'created_at' => '2026-12-01T10:00:00+00:00']]];

$machinePayload = static function (array $allocations, string $disposal = 'ON_SITE_ORGANIC_SEALED', int $units = 0, bool $empty = false): array {
    return [
        'campaign_allocations' => $allocations,
        'discarded_units_count' => $units,
        'empty_machine_confirmed' => $empty,
        'disposal_method' => $disposal,
        'cabin_temp_at_removal' => 8.0,
        'restored_stabilized_temp_c' => 3.5,
        'sanitary_notes' => 'Retirada completa del lote con limpieza y sellado sanitario.',
        'evidence_photo_url' => 'https://cdn.vendguard.test/recall/evidence-01.jpg',
    ];
};

$machineResult = $service->executeMachineRecall(
    1,
    $machinePayload([
        ['campaign_id' => 10, 'units' => 4],
        ['campaign_id' => 11, 'units' => 2],
    ]),
    5,
    'RESTOCKER',
    'Reponedor Uno'
);

$assert('La retirada multi-campaña emite un único acta BATCH_RECALL', $machineResult['spoilage_record']['quarantine_origin'] === 'BATCH_RECALL' && count($records->records) === 1);
$assert('El acta y el certificado usan la numeración oficial', $machineResult['spoilage_record']['record_code'] === 'ACTA-MERMA-2026-0001' && $machineResult['certificate']['certificate_code'] === 'CERT-2026-0001');
$assert('El acta conserva los vínculos del episodio previo y el ejecutor', $records->lastCreate['incident_id'] === 44 && $records->lastCreate['maintenance_order_id'] === 55 && $records->lastCreate['technician_id'] === 5);
$assert('La pérdida total congela el coste de las dos campañas', abs((float)$records->lastCreate['estimated_merchandise_loss_eur'] - 15.00) < 0.001);
$assert('Los dos objetivos quedan RESOLVED con sus unidades y pérdida', $targets->findMachineTargetById(100)->getStatus() === BatchRecallMachineTargetStatus::RESOLVED && $targets->findMachineTargetById(100)->getDiscardedUnitsCount() === 4 && $targets->findMachineTargetById(101)->getDiscardedUnitsCount() === 2);
$assert('Q3=A vacía todos los carriles de todos los objetivos', $gateway->vacuumed[1] === ['A1', 'A2', 'B1']);
$assert('La máquina vuelve a OK y el certificado queda emitido', $gateway->machineStatuses[1] === 'OK' && $records->lastLift['certificate_code'] === 'CERT-2026-0001');
$assert('Art. V.4: la respuesta del Reponedor no contiene importes', !str_contains(json_encode($machineResult, JSON_THROW_ON_ERROR), 'estimated_loss_eur') && !str_contains(json_encode($machineResult, JSON_THROW_ON_ERROR), 'unit_cost_snapshot_eur'));
$assert('La ejecución se audita bajo el objetivo de máquina', $auditRepo->events[array_key_last($auditRepo->events)]->getAction() === BatchRecallExecutionService::ACTION_EXECUTE_MACHINE);

try {
    $service->executeMachineRecall(2, $machinePayload([['campaign_id' => 10, 'units' => 1]], 'ON_SITE_ORGANIC_SEALED', 1), 5, 'RESTOCKER', 'Reponedor Uno');
    $qa1 = null;
} catch (BatchRecallConflictException $exception) {
    $qa1 = $exception->getErrorCode();
}
$assert('QA-1 bloquea al Reponedor ante una cuarentena previa ajena', $qa1 === BatchRecallConflictException::PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN && count($records->records) === 1);

$technicianResult = $service->executeMachineRecall(
    2,
    $machinePayload([['campaign_id' => 10, 'units' => 1]], 'RETURN_TO_CENTRAL_BIOHAZARD', 1),
    6,
    'TECHNICIAN',
    'Técnico Uno'
);
$assert('El Técnico sí puede cerrar una cuarentena previa (QA-1)', $technicianResult['machine']['sanitary_status'] === 'OK' && $targets->findMachineTargetById(102)->getStatus() === BatchRecallMachineTargetStatus::RESOLVED);

try {
    $service->executeMachineRecall(3, $machinePayload([['campaign_id' => 10, 'units' => 1]], 'ON_SITE_ORGANIC_SEALED', 1), 6, 'TECHNICIAN', 'Técnico Uno');
    $c1 = null;
} catch (BatchRecallConflictException $exception) {
    $c1 = $exception->getErrorCode();
}
$assert('C1/Q6 solo bloquea con una avería L2_SAT abierta', $c1 === BatchRecallConflictException::OPEN_CORRECTIVE_INCIDENT_BLOCKS_RELEASE);

try {
    $service->executeMachineRecall(6, $machinePayload([['campaign_id' => 10, 'units' => 1]], 'ON_SITE_ORGANIC_SEALED', 1), 6, 'TECHNICIAN', 'Técnico Uno');
    $noActive = null;
} catch (BatchRecallConflictException $exception) {
    $noActive = $exception->getErrorCode();
}
$assert('Sin objetivos PENDING la retirada responde NO_ACTIVE_BATCH_RECALL_FOR_MACHINE', $noActive === BatchRecallConflictException::NO_ACTIVE_BATCH_RECALL_FOR_MACHINE);

try {
    $service->executeMachineRecall(7, $machinePayload([], 'ON_SITE_ORGANIC_SEALED', 1), 5, 'RESTOCKER', 'Reponedor Uno');
    $missingAllocation = null;
} catch (BatchRecallValidationException $exception) {
    $missingAllocation = $exception->getErrorCode();
}
$assert('La retirada exige asignación para cada campaña pendiente', $missingAllocation === BatchRecallValidationException::INVALID_CAMPAIGN_ALLOCATIONS);

try {
    $service->executeMachineRecall(7, $machinePayload([['campaign_id' => 12, 'units' => 1]], 'ON_SITE_ORGANIC_SEALED', 1), 7, 'COORDINATOR', 'Coordinadora');
    $missingExecutor = null;
} catch (BatchRecallValidationException $exception) {
    $missingExecutor = $exception->getErrorCode();
}
$assert('Coordinación exige executor_user_id activo', $missingExecutor === BatchRecallValidationException::EXECUTOR_USER_REQUIRED);

$coordinatorPayload = $machinePayload([['campaign_id' => 12, 'units' => 1]], 'ON_SITE_ORGANIC_SEALED', 1);
$coordinatorPayload['executor_user_id'] = 5;
$coordinatorResult = $service->executeMachineRecall(8, $coordinatorPayload, 7, 'COORDINATOR', 'Coordinadora');
$assert('Coordinación puede ejecutar mediante un Reponedor del perímetro', $coordinatorResult['spoilage_record']['technician_id'] === 5 && $targets->findMachineTargetById(109)->getStatus() === BatchRecallMachineTargetStatus::RESOLVED);

$zeroResult = $service->executeMachineRecall(
    4,
    $machinePayload([['campaign_id' => 10, 'units' => 0]], 'NOT_APPLICABLE_EMPTY', 0, true),
    5,
    'RESTOCKER',
    'Reponedor Uno'
);
$assert('Una máquina vacía exige confirmación y cierra con pérdida cero', $zeroResult['spoilage_record']['affected_batch_codes'] === 'Sin stock afectado' && $targets->findMachineTargetById(104)->getDiscardedUnitsCount() === 0 && $targets->findMachineTargetById(104)->getEstimatedLossEur() === 0.0);

// ─────────────────────────────────────────────────────────────────────────
// Furgoneta y depuración M33
// ─────────────────────────────────────────────────────────────────────────
$vanPayload = [
    'withdrawn_units_count' => 4,
    'empty_stock_confirmed' => false,
    'disposal_method' => 'RETURN_TO_CENTRAL_BIOHAZARD',
    'evidence_photo_url' => 'https://cdn.vendguard.test/recall/van-01.jpg',
    'sanitary_notes' => 'Retirada completa de la furgoneta con precinto y traslado a central.',
];
$vanResult = $service->executeVanStockRecall(300, $vanPayload, 5, 'RESTOCKER', 'Reponedor Uno');
$assert('VAN_STOCK pone el saldo a cero sin borrar la fila', $gateway->zeroedVanStocks === [50] && $targets->findVanTargetById(300)->getStatus() === BatchRecallVanTargetStatus::RESOLVED);
$assert('VAN_STOCK congela la pérdida con el coste de la campaña', $targets->findVanTargetById(300)->getEstimatedLossEur() === 10.0 && $targets->findVanTargetById(300)->getWithdrawnUnitsCount() === 4);
$assert('Art. V.4: la respuesta de furgoneta del Reponedor no contiene importes', !str_contains(json_encode($vanResult, JSON_THROW_ON_ERROR), 'estimated_loss_eur'));

try {
    $service->executeVanStockRecall(302, $vanPayload, 5, 'RESTOCKER', 'Reponedor Uno');
    $foreignVan = null;
} catch (BatchRecallForbiddenException $exception) {
    $foreignVan = $exception->getErrorCode();
}
$assert('El Reponedor no puede retirar la furgoneta de otro', $foreignVan === BatchRecallForbiddenException::TARGET_OF_ANOTHER_RESTOCKER);

$gateway->orderLocks[60] = ['id' => 60, 'order_code' => 'PLO-2026-60', 'restocker_id' => 5, 'status' => 'DISPATCHED'];
$gateway->remainingActiveItems[60] = 1;
$targets->deactivatedItems[70] = 60;
$purgePayload = ['purge_reason' => 'Línea retirada por alerta sanitaria del lote afectado.'];
$purgeResult = $service->purgeOrderItem(400, $purgePayload, 7, 'COORDINATOR', 'Coordinadora');
$assert('La depuración desactiva la línea sin borrarla', $purgeResult['order_cancelled'] === false && $targets->findVanTargetById(400)->getStatus() === BatchRecallVanTargetStatus::RESOLVED && $targets->findVanTargetById(400)->getDisposalMethod() === BatchRecallDisposalMethod::ORDER_LINE_BLOCKED_CANCELLED);
$assert('La orden conserva sus líneas sanas y no se cancela', $gateway->cancelledOrders === []);

$gateway->orderLocks[61] = ['id' => 61, 'order_code' => 'PLO-2026-61', 'restocker_id' => 5, 'status' => 'PENDING_PICKING'];
$gateway->remainingActiveItems[61] = 0;
$targets->deactivatedItems[71] = 61;
$purgeCancelled = $service->purgeOrderItem(401, $purgePayload, 7, 'COORDINATOR', 'Coordinadora');
$assert('Sin líneas vivas la orden M33 se cancela con el motivo de depuración', $purgeCancelled['order_cancelled'] === true && count($gateway->cancelledOrders) === 1 && $gateway->cancelledOrders[0]['order_id'] === 61);

$gateway->orderLocks[62] = ['id' => 62, 'order_code' => 'PLO-2026-62', 'restocker_id' => 5, 'status' => 'PENDING_PICKING'];
$targets->deactivatedItems[72] = 62;
try {
    $service->purgeOrderItem(402, $purgePayload, 5, 'RESTOCKER', 'Reponedor Uno');
    $purgeRole = null;
} catch (BatchRecallForbiddenException $exception) {
    $purgeRole = $exception->getErrorCode();
}
$assert('Solo Coordinación depura líneas M33', $purgeRole === BatchRecallForbiddenException::COORDINATOR_ROLE_REQUIRED);

$gateway->orderLocks[63] = ['id' => 63, 'order_code' => 'PLO-2026-63', 'restocker_id' => 5, 'status' => 'CONFIRMED_BY_RESTOCKER'];
$targets->deactivatedItems[73] = 63;
try {
    $service->purgeOrderItem(403, $purgePayload, 7, 'COORDINATOR', 'Coordinadora');
    $purgeStatus = null;
} catch (BatchRecallConflictException $exception) {
    $purgeStatus = $exception->getErrorCode();
}
$assert('Una orden ya confirmada no admite depuración', $purgeStatus === BatchRecallConflictException::ORDER_NOT_PURGEABLE);

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions} | Exitosas: " . ($assertions - $failures) . " | Fallidas: {$failures}\n";

if ($failures === 0) {
    echo " RESULT: 100% EN VERDE. T-BRC-07 (ejecución de retirada) CERTIFICADA.\n";
    echo "======================================================================\n";
    exit(0);
}

echo " RESULT: FALLOS EN LA EJECUCIÓN DE LA RETIRADA DEL MÓDULO 41.\n";
echo "======================================================================\n";
exit(1);
