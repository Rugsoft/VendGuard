<?php

declare(strict_types=1);

/**
 * BatchRecallCampaignServiceTest · T-BRC-06
 *
 * Certifica la capa de aplicación de la retirada sanitaria sin abrir PostgreSQL:
 * previsualización *dry-run*, activación atómica con cuarentena y outbox,
 * admisión de cero objetivos, cierre, falsa alarma, Informe A4 sin importes y
 * CSV UTF-8 BOM neutralizado.
 *
 * QUÉ SE MIDE, Y POR QUÉ ASÍ
 *
 *   1. **Preview sin mutaciones.** El radar doble se agrupa por máquina; no se
 *      crea campaña, no se toca el estado sanitario y no se encola nada.
 *   2. **Activación completa.** Código `RET-AAAA-NNNN`, coste congelado, dos
 *      objetivos de máquina (directo y mezcla), furgoneta y línea M33, cuarentena
 *      de las máquinas y aviso `CRITICAL_SANITARY` con una sola llamada.
 *   3. **QA-7.** La sede solo entra si tiene una máquina recién inmovilizada; la
 *      máquina que ya estaba en `QUARANTINE` no duplica el aviso.
 *   4. **Ciclo de vida.** Cierre bloqueado por pendientes; cancelación bloqueada
 *      por resueltos; cancelación válida libera, restituye y no notifica de más.
 *   5. **Documentos.** A4 sin claves económicas; CSV con BOM, `;`, Madrid y
 *      neutralización de fórmulas.
 *
 * Los dobles son exclusivamente de prueba (`tests/`), nunca de producción.
 *
 * Uso:
 *   php tests/unit/BatchRecallCampaignServiceTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/BatchRecallCampaignServiceFakes.php';

use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\BatchRecallCampaignService;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetType;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallForbiddenException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;
use VendGuard\Core\Domain\Model\Location;
use VendGuard\Core\Domain\Model\NotificationOutboxItem;
use VendGuard\Core\Domain\Model\ProductCategory;
use VendGuard\Core\Domain\Model\ProductUnitType;
use VendGuard\Core\Domain\Model\User;
use VendGuard\Core\Domain\Model\UserRole;
use VendGuard\Core\Domain\Model\VendingProduct;
use VendGuard\Core\Domain\Repository\AuditLogRepositoryInterface;
use VendGuard\Core\Domain\Repository\BatchRecallCampaignRepositoryInterface;
use VendGuard\Core\Domain\Repository\BatchRecallGatewayInterface;
use VendGuard\Core\Domain\Repository\BatchRecallNotificationEnqueuerInterface;
use VendGuard\Core\Domain\Repository\BatchRecallTargetRepositoryInterface;
use VendGuard\Core\Domain\Repository\LocationRepositoryInterface;
use VendGuard\Core\Domain\Repository\TransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UserRepositoryInterface;
use VendGuard\Core\Domain\Repository\VendingProductRepositoryInterface;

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
echo " VENDGUARD · T-BRC-06 · Servicio de campañas de retirada sanitaria\n";
echo "======================================================================\n\n";

$product = new VendingProduct(
    1,
    'PROD_M41',
    'Producto M41',
    ProductCategory::SNACK,
    ProductUnitType::UNIT,
    2.50,
    3.50,
    false,
    null,
    true
);

$user1 = new User(1, 'Reponedor Uno', 'r1@test.es', 'hash', UserRole::RESTOCKER, null, true, null, null, null, false, '111111');
$user2 = new User(2, 'Reponedor Dos', 'r2@test.es', 'hash', UserRole::RESTOCKER, null, true, null, null, null, false, '222222');
$user3 = new User(3, 'Reponedor Tres', 'r3@test.es', 'hash', UserRole::RESTOCKER, null, true, null, null, null, false, null);
$location = new Location(100, 'SEDE-1', 'Sede Uno', 'Calle Mayor 1', null, null, true, null, null, null, 41.38, 2.17, true, 'sede1@test.es');
$location2 = new Location(101, 'SEDE-2', 'Sede Dos', 'Calle Menor 2', null, null, true, null, null, null, 41.39, 2.18, true, 'sede2@test.es');

$campaignRepo = new FakeCampaignRepository();
$targetRepo = new FakeTargetRepository();
$campaignRepo->targets = $targetRepo;

$gateway = new FakeGateway();
$gateway->radar['L-RECALL-1'] = [
    [
        'machine_id' => 1, 'machine_code' => 'M-001', 'location_id' => 100, 'location_name' => 'Sede Uno',
        'sanitary_status' => 'OK', 'is_seasonal_pause' => false, 'is_blocked_no_access' => false,
        'covering_restocker_id' => 1, 'slot_code' => 'A1', 'estimated_units' => 5,
        'impact_origin' => 'DIRECT_LIVE_SLOT',
    ],
    [
        'machine_id' => 1, 'machine_code' => 'M-001', 'location_id' => 100, 'location_name' => 'Sede Uno',
        'sanitary_status' => 'OK', 'is_seasonal_pause' => false, 'is_blocked_no_access' => false,
        'covering_restocker_id' => 1, 'slot_code' => 'A2', 'estimated_units' => 2,
        'impact_origin' => 'DIRECT_LIVE_SLOT',
    ],
    [
        'machine_id' => 2, 'machine_code' => 'M-002', 'location_id' => 100, 'location_name' => 'Sede Uno',
        'sanitary_status' => 'QUARANTINE', 'is_seasonal_pause' => true, 'is_blocked_no_access' => true,
        'covering_restocker_id' => 2, 'slot_code' => 'B1', 'estimated_units' => 3,
        'impact_origin' => 'MIXED_RECENT_LOAD',
    ],
];
$gateway->vanStocks['L-RECALL-1'] = [[
    'van_stock_id' => 50, 'restocker_id' => 2, 'restocker_name' => 'Reponedor Dos',
    'quantity_available' => 4, 'unit_cost_eur' => 2.50,
]];
$gateway->orderItems['L-RECALL-1'] = [[
    'item_id' => 70, 'order_id' => 60, 'order_code' => 'PLO-2026-9201',
    'restocker_id' => 3, 'restocker_name' => 'Reponedor Tres', 'live_qty' => 3,
    'unit_cost_eur' => 2.50, 'requested_qty' => 3, 'dispatched_qty' => 3,
    'product_id' => 1, 'batch_code' => 'L-RECALL-1', 'order_status' => 'PENDING_PICKING',
]];
$gateway->radar['L-CANCEL'] = [[
    'machine_id' => 3, 'machine_code' => 'M-003', 'location_id' => 101, 'location_name' => 'Sede Dos',
    'sanitary_status' => 'OK', 'is_seasonal_pause' => false, 'is_blocked_no_access' => false,
    'covering_restocker_id' => 1, 'slot_code' => 'C1', 'estimated_units' => 1,
    'impact_origin' => 'DIRECT_LIVE_SLOT',
]];

$users = new FakeUserRepository([1 => $user1, 2 => $user2, 3 => $user3]);
$locations = new FakeLocationRepository([100 => $location, 101 => $location2]);
$products = new FakeProductRepository($product);
$transactions = new FakeTransactionManager();
$notifications = new FakeNotificationEnqueuer();
$auditRepo = new FakeAuditRepository();
$audit = new AuditLogger($auditRepo);

$service = new BatchRecallCampaignService(
    $campaignRepo,
    $targetRepo,
    $gateway,
    $products,
    $users,
    $locations,
    $transactions,
    $notifications,
    $audit
);

$coordinator = [7, 'COORDINATOR', 'Coordinadora'];
$activationInput = [
    'product_id' => 1,
    'batch_code' => ' l-recall-1 ',
    'alert_reason' => '=Alerta del proveedor por lote contaminado',
    'supplier_reference' => 'PROV-2026-77',
    'external_authority_ref' => 'AESAN-2026-12',
];

// ─────────────────────────────────────────────────────────────────────────
// 1 · Preview sin mutaciones
// ─────────────────────────────────────────────────────────────────────────
$preview = $service->preview(1, 'l-recall-1');
$assert('El preview normaliza el lote y no crea campañas', $preview['batch_code'] === 'L-RECALL-1' && $campaignRepo->campaigns === []);
$assert('El preview agrupa dos máquinas y distingue directo de mezcla', $preview['summary']['machines_direct'] === 1 && $preview['summary']['machines_mixed'] === 1 && $preview['summary']['machines_total'] === 2);
$assert('El preview suma carriles, unidades, furgonetas y órdenes', $preview['summary']['estimated_machine_units'] === 10 && $preview['summary']['van_stocks_total'] === 1 && $preview['summary']['loading_order_items_total'] === 1);
$assert('El preview no toca el estado sanitario ni notifica', $gateway->statusChanges === [] && $notifications->calls === [] && $transactions->runs === 0);

$rejectedRole = false;
try {
    $service->createCampaign($activationInput, 1, 'RESTOCKER', 'Reponedor Uno');
} catch (BatchRecallForbiddenException $exception) {
    $rejectedRole = $exception->getErrorCode() === BatchRecallForbiddenException::COORDINATOR_ROLE_REQUIRED;
}
$assert('Un rol distinto de COORDINATOR no puede activar la campaña', $rejectedRole && $campaignRepo->campaigns === []);

// ─────────────────────────────────────────────────────────────────────────
// 2 · Activación atómica, objetivos, cuarentena y outbox
// ─────────────────────────────────────────────────────────────────────────
$created = $service->createCampaign($activationInput, $coordinator[0], $coordinator[1], $coordinator[2]);
$campaign = $campaignRepo->findByRecallCode('RET-2026-9001');

$assert('La campaña nace ACTIVE con coste congelado y referencias', $campaign !== null && $campaign->getStatus()->value === 'ACTIVE' && $campaign->getUnitCostSnapshotEur() === 2.50 && $campaign->getSupplierReference() === 'PROV-2026-77');
$assert('La activación inserta dos objetivos de máquina', $created['counts']['machine_targets'] === 2);
$assert('El objetivo directo une A1 y A2 con siete unidades', $targetRepo->machineTargets[0]->getTargetOrigin() === BatchRecallTargetOrigin::DIRECT_LIVE_SLOT && $targetRepo->machineTargets[0]->getDetectedSlotCodes() === ['A1', 'A2'] && $targetRepo->machineTargets[0]->getEstimatedAffectedUnits() === 7);
$assert('El objetivo de mezcla conserva su origen y sus unidades', $targetRepo->machineTargets[1]->getTargetOrigin() === BatchRecallTargetOrigin::MIXED_RECENT_LOAD && $targetRepo->machineTargets[1]->getEstimatedAffectedUnits() === 3);
$assert('La cuarentena aplicada se marca solo si no existía antes', $targetRepo->machineTargets[0]->isQuarantineAppliedByRecall() && !$targetRepo->machineTargets[1]->isQuarantineAppliedByRecall());
$assert('Las dos máquinas quedan en QUARANTINE', $gateway->machineStatuses[1] === 'QUARANTINE' && $gateway->machineStatuses[2] === 'QUARANTINE');
$assert('La activación inserta furgoneta y línea M33', $created['counts']['van_targets'] === 2 && $targetRepo->vanTargets[0]->getTargetType() === BatchRecallVanTargetType::VAN_STOCK && $targetRepo->vanTargets[1]->getTargetType() === BatchRecallVanTargetType::LOADING_ORDER_ITEM);
$assert('El aviso interno lleva a los tres reponedores afectados', count($notifications->calls[0]['restockers']) === 3);
$assert('El aviso a sede solo incluye la máquina recién inmovilizada (QA-7)', count($notifications->calls[0]['sites']) === 1 && $notifications->calls[0]['sites'][0]['machine_codes'] === ['M-001']);
$assert('La activación audita el hecho bajo la campaña', count($auditRepo->events) === 1 && $auditRepo->events[0]->getAction() === BatchRecallCampaignService::ACTION_ACTIVATE && $auditRepo->events[0]->getEntityType() === AuditEvent::ENTITY_BATCH_RECALL_CAMPAIGN);

$duplicateRejected = false;
try {
    $service->createCampaign($activationInput, $coordinator[0], $coordinator[1], $coordinator[2]);
} catch (BatchRecallConflictException $exception) {
    $duplicateRejected = $exception->getErrorCode() === BatchRecallConflictException::BATCH_RECALL_ALREADY_ACTIVE;
}
$assert('La segunda campaña ACTIVE del mismo par responde 409', $duplicateRejected && count($campaignRepo->campaigns) === 1);

// ─────────────────────────────────────────────────────────────────────────
// 3 · Cero objetivos y ciclo de vida
// ─────────────────────────────────────────────────────────────────────────
$zero = $service->createCampaign([
    'product_id' => 1,
    'batch_code' => 'L-ZERO',
    'alert_reason' => 'Prevención global sin stock vivo conocido',
], $coordinator[0], $coordinator[1], $coordinator[2]);
$assert('Una campaña preventiva con cero objetivos es válida', $zero['counts']['machine_targets'] === 0 && $zero['counts']['van_targets'] === 0 && count($campaignRepo->campaigns) === 2);
$assert('La campaña sin objetivos también encola su aviso interno', count($notifications->calls) === 2 && $notifications->calls[1]['restockers'] === [] && $notifications->calls[1]['sites'] === []);

$pendingClose = false;
try {
    $service->close((int)$campaign->getId(), $coordinator[0], $coordinator[1], $coordinator[2]);
} catch (BatchRecallConflictException $exception) {
    $pendingClose = $exception->getErrorCode() === BatchRecallConflictException::RECALL_HAS_PENDING_TARGETS;
}
$assert('El cierre con objetivos pendientes responde 409', $pendingClose);

$resolvedTarget = $targetRepo->machineTargets[0]->resolve(99, 2, 5.00, 1, '2026-12-09T12:00:00+00:00');
$targetRepo->machineTargets[0] = $resolvedTarget;

$resolvedCancel = false;
try {
    $service->cancel((int)$campaign->getId(), $coordinator[0], $coordinator[1], $coordinator[2], 'Falsa alarma detectada por el proveedor', '2026-12-09T13:00:00+00:00');
} catch (BatchRecallConflictException $exception) {
    $resolvedCancel = $exception->getErrorCode() === BatchRecallConflictException::RECALL_HAS_RESOLVED_TARGETS;
}
$assert('La falsa alarma con retiradas resueltas responde 409', $resolvedCancel);

$cancelCampaign = $service->createCampaign([
    'product_id' => 1,
    'batch_code' => 'L-CANCEL',
    'alert_reason' => 'Campaña de prueba para anulación por falsa alarma',
], $coordinator[0], $coordinator[1], $coordinator[2]);
$notificationsBeforeCancel = count($notifications->calls);
$cancelled = $service->cancel((int)$cancelCampaign['campaign']['id'], $coordinator[0], $coordinator[1], $coordinator[2], 'Falsa alarma confirmada por el fabricante', '2026-12-09T14:00:00+00:00');
$assert('La anulación libera un objetivo y restituye la máquina', $cancelled['campaign']['status'] === 'CANCELLED' && $cancelled['released_targets'] === 1 && $cancelled['restored_machines'] === 1 && $gateway->machineStatuses[3] === 'OK');
$assert('La anulación no envía correos adicionales (QA-7)', count($notifications->calls) === $notificationsBeforeCancel);

$zeroId = (int)$zero['campaign']['id'];
$closed = $service->close($zeroId, $coordinator[0], $coordinator[1], $coordinator[2], 'Bloqueo preventivo sin objetivos vivos.', '2026-12-09T15:00:00+00:00');
$assert('El cierre sin pendientes pasa a CLOSED con notas', $closed['campaign']['status'] === 'CLOSED' && $closed['campaign']['closure_notes'] === 'Bloqueo preventivo sin objetivos vivos.');

$detail = $service->detail((int)$campaign->getId(), $coordinator[0], $coordinator[1], $coordinator[2]);
$assert('El detalle devuelve objetivos y deja rastro de lectura', $detail['counts']['machine_targets'] === 2 && $detail['counts']['van_targets'] === 2 && $auditRepo->events[count($auditRepo->events) - 1]->getAction() === BatchRecallCampaignService::ACTION_VIEW);

// ─────────────────────────────────────────────────────────────────────────
// 4 · Informe A4 y CSV
// ─────────────────────────────────────────────────────────────────────────
$report = $service->buildOfficialReport((int)$campaign->getId(), $coordinator[0], $coordinator[1], $coordinator[2]);
$reportJson = json_encode($report, JSON_THROW_ON_ERROR);
$assert('El Informe A4 lista máquinas y furgonetas', $report['summary']['machines_total'] === 2 && $report['summary']['van_targets_total'] === 2);
$assert('El Informe A4 no contiene importes ni costes (Art. V.4)', !str_contains($reportJson, 'unit_cost') && !str_contains($reportJson, 'estimated_loss') && !str_contains($reportJson, 'eur'));
$assert('El Informe A4 audita la consulta', $auditRepo->events[count($auditRepo->events) - 1]->getAction() === BatchRecallCampaignService::ACTION_VIEW_REPORT);

$csv = $service->exportCsv((int)$campaign->getId(), $coordinator[0], $coordinator[1], $coordinator[2]);
$assert('El CSV arranca con UTF-8 BOM y usa punto y coma', str_starts_with($csv, "\xEF\xBB\xBF") && str_contains($csv, ';'));
$assert('El CSV neutraliza fórmulas y fecha en Madrid', str_contains($csv, "'=Alerta del proveedor") && str_contains($csv, '09/12/2026 13:00'));
$assert('El CSV de Coordinación sí incluye los importes', str_contains($csv, '2,50') && str_contains($csv, '5,00'));
$assert('La exportación queda auditada', $auditRepo->events[count($auditRepo->events) - 1]->getAction() === BatchRecallCampaignService::ACTION_EXPORT_CSV);

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions} | Exitosas: " . ($assertions - $failures) . " | Fallidas: {$failures}\n";

if ($failures === 0) {
    echo " RESULT: 100% EN VERDE. T-BRC-06 (servicio de campañas) CERTIFICADA.\n";
    echo "======================================================================\n";
    exit(0);
}

echo " RESULT: FALLOS EN EL SERVICIO DE CAMPAÑAS DEL MÓDULO 41.\n";
echo "======================================================================\n";
exit(1);

