<?php

declare(strict_types=1);

/**
 * UsageWearIntegrationsTest · T-UWM-09
 *
 * Certifica las integraciones no invasivas del Módulo 40:
 *   1. M39: todo volcado `.dex` ACTIVE se refleja como lectura DEX_AUDIT.
 *   2. M34: respaldo RESTOCK_ESTIMATED solo UNIT, omitido en primera visita,
 *      visita con `dex_audit_id` o lectura manual vinculada (Q1, QA-3).
 *   3. M05: barrido de desgaste en `generateDueOrders()` y cancelación portable
 *      de `USAGE_WEAR` con ítems `DEFERRED` en `handleMachineTransfer()`
 *      (RF-04.2, Q4).
 *   4. Guarda Art. II: una orden USAGE_WEAR no admite checklist sanitario.
 *
 * Uso:
 *   php tests/unit/UsageWearIntegrationsTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, dobles en memoria, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';

use VendGuard\Application\Service\PreventiveChecklistEvaluationService;
use VendGuard\Application\Service\PreventiveOrderSchedulerService;
use VendGuard\Application\Service\UsageWearReadingIntegrator;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Model\PreventiveOrderItem;
use VendGuard\Core\Domain\Model\PreventiveSetting;
use VendGuard\Core\Domain\Repository\MachineRepositoryInterface;
use VendGuard\Core\Domain\Repository\AuditLogRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveItemRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveOrderRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveSettingsRepositoryInterface;
use VendGuard\Core\Domain\Repository\UsageReadingRecorderInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Domain\Repository\UsageWearMachineEvaluatorInterface;

$assertions = 0;
$failures = 0;
$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [OK]  ' : '  [FAIL]') . " {$what}" . ($detail !== '' ? " · {$detail}" : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

final class IntegrationUsageReadingRecorder implements UsageReadingRecorderInterface
{
    /** @var list<array<string, mixed>> */
    public array $dexCalls = [];
    /** @var list<array<string, mixed>> */
    public array $estimatedCalls = [];

    public function recordDexReading(array $input): array
    {
        $this->dexCalls[] = $input;

        return [];
    }

    public function recordEstimatedReading(array $input): ?array
    {
        $this->estimatedCalls[] = $input;

        return ['recorded' => true];
    }
}

final class IntegrationUsageWearGateway implements UsageWearGatewayInterface
{
    public ?PreventiveOrder $openWearOrder = null;
    public bool $hasManualReading = false;
    public bool $hasExactReading = false;
    /** @var array{visit_id:int, items:list<array{product_id:int, slot_code?:string|null, qty_after:int, unit_type:string}>}|null */
    public ?array $previousVisit = null;
    /** @var list<array{order_id:int, reason:string}> */
    public array $cancelledOrders = [];
    /** @var list<array{order_id:int, reason:string}> */
    public array $transferCancelledOrders = [];

    public function lockMachine(int $machineId): ?array
    {
        return null;
    }

    public function findActorPerimeter(int $userId, int $machineId): ?array
    {
        return null;
    }

    public function findDexAuditState(int $dexAuditId): ?array
    {
        return null;
    }

    public function findRestockVisitState(int $restockVisitId): ?array
    {
        return null;
    }

    public function lockReadingLinkTargets(
        int $machineId,
        ?int $restockVisitId,
        ?int $cashCollectionId,
        ?int $incidentId
    ): array {
        return [
            'restock_visit' => null,
            'cash_collection' => null,
            'incident' => null,
        ];
    }

    public function findVanStockQuantity(int $technicianId, int $sparePartId): ?int
    {
        return null;
    }

    public function findActiveSparePart(int $sparePartId): ?array
    {
        return null;
    }

    public function findActiveMachineIdsByModelKey(string $machineModelKey): array
    {
        return [];
    }

    public function hasPreviousCompletedRestockVisit(int $restockVisitId): bool
    {
        return $this->previousVisit !== null;
    }

    public function findPreviousCompletedRestockVisitItems(int $restockVisitId): ?array
    {
        return $this->previousVisit;
    }

    public function findRecallEmptiedSlotCodesBetweenVisits(int $previousVisitId, int $currentVisitId): array
    {
        return [];
    }

    public function hasManualUsageReadingForRestockVisit(int $restockVisitId): bool
    {
        return $this->hasManualReading;
    }

    public function hasExactUsageReadingForRestockVisit(int $restockVisitId): bool
    {
        return $this->hasExactReading;
    }

    public function findActiveUsageWearOrder(int $machineId): ?PreventiveOrder
    {
        return null;
    }

    public function findOpenUsageWearOrder(int $machineId): ?PreventiveOrder
    {
        return $this->openWearOrder;
    }

    public function findUsageWearOrderInInspection(int $machineId): ?PreventiveOrder
    {
        return null;
    }

    public function findWearItemsByOrder(int $orderId): array
    {
        return [];
    }

    public function findWearItemById(int $wearItemId): ?\VendGuard\Core\Domain\Model\PreventiveOrderWearItem
    {
        return null;
    }

    public function updateWearItem(\VendGuard\Core\Domain\Model\PreventiveOrderWearItem $item): bool
    {
        return false;
    }

    public function findMachine(int $machineId): ?array
    {
        return null;
    }

    public function findMachineIdsWithWearStates(): array
    {
        return [];
    }

    public function findMachinesByIds(array $machineIds): array
    {
        return [];
    }

    public function findOpenUsageWearOrdersByMachineIds(array $machineIds): array
    {
        return [];
    }

    public function appendWearItems(int $orderId, array $items): int
    {
        return 0;
    }

    public function completeUsageWearOrder(int $orderId, ?int $linkedIncidentId = null, ?string $notes = null): bool
    {
        return false;
    }

    public function cancelUsageWearOrder(int $orderId, string $reason): bool
    {
        $this->cancelledOrders[] = ['order_id' => $orderId, 'reason' => $reason];

        return true;
    }

    public function cancelUsageWearOrderForTransfer(int $orderId, string $reason): bool
    {
        $this->cancelledOrders[] = ['order_id' => $orderId, 'reason' => $reason];
        $this->transferCancelledOrders[] = ['order_id' => $orderId, 'reason' => $reason];

        return true;
    }
}

final class IntegrationUsageWearEvaluator implements UsageWearMachineEvaluatorInterface
{
    public int $allCalls = 0;
    /** @var list<int> */
    public array $machineCalls = [];

    public function evaluateMachine(int $machineId, ?DateTimeImmutable $now = null): array
    {
        $this->machineCalls[] = $machineId;

        return ['action' => 'NONE'];
    }

    public function evaluateAll(?DateTimeImmutable $now = null): array
    {
        $this->allCalls++;

        return ['evaluated' => 0, 'created' => 0, 'appended' => 0, 'skipped' => 0, 'errors' => []];
    }
}

final class IntegrationSchedulerOrderRepo implements PreventiveOrderRepositoryInterface
{
    /** @var array<int, PreventiveOrder> */
    public array $orders = [];
    /** @var list<string> */
    public array $cancelled = [];
    private int $nextId = 1;

    public function create(array $data): PreventiveOrder
    {
        $id = $this->nextId++;
        $order = new PreventiveOrder(
            $id,
            sprintf('PREV-2026-%04d', $id),
            (int)$data['machine_id'],
            (int)$data['location_id'],
            $data['assigned_technician_id'] ?? null,
            $data['status'] ?? 'PENDING_ASSIGNMENT',
            $data['order_type'] ?? 'ROUTINE',
            $data['scheduled_date'] ?? date('Y-m-d'),
            $data['due_date'] ?? date('Y-m-d'),
            null,
            null,
            null,
            null,
            null,
            false,
            $data['notes'] ?? null,
            null,
            date('Y-m-d H:i:s'),
            date('Y-m-d H:i:s'),
            null
        );
        $this->orders[$id] = $order;

        return $order;
    }

    public function findById(int $id, bool $allowCancelled = true): ?PreventiveOrder
    {
        return $this->orders[$id] ?? null;
    }

    public function findByCode(string $orderCode, bool $allowCancelled = true): ?PreventiveOrder
    {
        return null;
    }

    public function hasActiveOrPendingOrder(int $machineId): bool
    {
        return false;
    }

    public function assignTechnician(int $orderId, int $technicianId, ?string $scheduledDate = null): bool
    {
        return true;
    }

    public function claimOrderOpportunistically(int $orderId, int $technicianId): bool
    {
        return true;
    }

    public function startInspection(int $orderId, int $technicianId): bool
    {
        return true;
    }

    public function completeOrder(
        int $orderId,
        string $result,
        ?float $temperatureMeasured,
        bool $isQuarantineTriggered,
        ?int $linkedIncidentId = null,
        ?string $notes = null
    ): bool {
        return true;
    }

    public function linkIncident(int $orderId, int $incidentId): bool
    {
        return true;
    }

    public function softCancel(int $orderId, string $reason): bool
    {
        $this->cancelled[] = $reason;

        return true;
    }

    public function findForCoordinatorList(array $filters = []): array
    {
        return [];
    }

    public function countForCoordinatorList(array $filters = []): int
    {
        return 0;
    }

    public function findForTechnicianRoute(int $technicianId, ?int $locationId = null): array
    {
        return [];
    }

    public function getDashboardSummary(): array
    {
        return [];
    }

    public function expireOverdueOrders(): int
    {
        return 0;
    }
}

final class IntegrationPreventiveSettingsRepo implements PreventiveSettingsRepositoryInterface
{
    /** @var array<int, array<string, mixed>> */
    public array $machineSettings = [];

    public function findAll(): array
    {
        return [];
    }

    public function findByMachineType(string $machineType): ?PreventiveSetting
    {
        return null;
    }

    public function updateTypeSettings(
        string $machineType,
        int $defaultFrequencyDays,
        int $maxAllowedDays,
        int $advanceWarningDays = 5
    ): bool {
        return true;
    }

    public function updateMachineConfig(
        int $machineId,
        ?int $sanitaryFrequencyDays,
        ?string $nextSanitaryInspectionDue = null
    ): bool {
        return true;
    }

    public function setSeasonalPause(int $machineId, string $reason, ?string $pauseUntil = null): bool
    {
        return true;
    }

    public function resumeSeasonalPause(int $machineId): bool
    {
        return true;
    }

    public function getMachineSettings(int $machineId): ?array
    {
        return $this->machineSettings[$machineId] ?? null;
    }

    public function updateSanitaryStatus(int $machineId, string $status): bool
    {
        return true;
    }
}

final class IntegrationSchedulerMachineRepo implements MachineRepositoryInterface
{
    /** @var list<array<string, mixed>> */
    public array $machines = [];

    public function findActiveByLocationId(int $locationId): array
    {
        return [];
    }

    public function findById(int $id, bool $withIncident = true, bool $allowDeleted = false): ?\VendGuard\Core\Domain\Model\Machine
    {
        return null;
    }

    public function findByCode(string $code, bool $withIncident = true, bool $allowDeleted = false): ?\VendGuard\Core\Domain\Model\Machine
    {
        return null;
    }

    public function create(array $data): \VendGuard\Core\Domain\Model\Machine
    {
        throw new RuntimeException('No usado');
    }

    public function update(int $id, array $data): bool
    {
        return true;
    }

    public function transfer(int $id, int $targetLocationId, string $floorWing, ?string $notes = null): bool
    {
        return true;
    }

    public function restoreWithLocation(int $id, ?int $newLocationId = null, ?string $newFloorWing = null): bool
    {
        return true;
    }

    public function findAll(array $filters = []): array
    {
        return $this->machines;
    }

    public function hasActiveTicketOrWarranty(int $machineId): bool
    {
        return false;
    }

    public function getActiveTicketOrWarranty(int $machineId): ?array
    {
        return null;
    }

    public function blockForNoAccess(int $machineId, string $ticketCode): bool
    {
        return true;
    }

    public function clearNoAccessBlock(int $machineId, string $ticketCode): bool
    {
        return true;
    }

    public function softDelete(int $id): bool
    {
        return true;
    }
}

final class IntegrationChecklistOrderRepo implements PreventiveOrderRepositoryInterface
{
    public ?PreventiveOrder $order = null;

    public function create(array $data): PreventiveOrder
    {
        throw new RuntimeException('No usado');
    }

    public function findById(int $id, bool $allowCancelled = true): ?PreventiveOrder
    {
        return $this->order;
    }

    public function findByCode(string $orderCode, bool $allowCancelled = true): ?PreventiveOrder
    {
        return null;
    }

    public function hasActiveOrPendingOrder(int $machineId): bool
    {
        return false;
    }

    public function assignTechnician(int $orderId, int $technicianId, ?string $scheduledDate = null): bool
    {
        return true;
    }

    public function claimOrderOpportunistically(int $orderId, int $technicianId): bool
    {
        return true;
    }

    public function startInspection(int $orderId, int $technicianId): bool
    {
        return true;
    }

    public function completeOrder(
        int $orderId,
        string $result,
        ?float $temperatureMeasured,
        bool $isQuarantineTriggered,
        ?int $linkedIncidentId = null,
        ?string $notes = null
    ): bool {
        return true;
    }

    public function linkIncident(int $orderId, int $incidentId): bool
    {
        return true;
    }

    public function softCancel(int $orderId, string $reason): bool
    {
        return true;
    }

    public function findForCoordinatorList(array $filters = []): array
    {
        return [];
    }

    public function countForCoordinatorList(array $filters = []): int
    {
        return 0;
    }

    public function findForTechnicianRoute(int $technicianId, ?int $locationId = null): array
    {
        return [];
    }

    public function getDashboardSummary(): array
    {
        return [];
    }

    public function expireOverdueOrders(): int
    {
        return 0;
    }
}

final class IntegrationChecklistItemRepo implements PreventiveItemRepositoryInterface
{
    public function saveOrderItems(int $orderId, array $items): bool
    {
        return true;
    }

    public function findByOrderId(int $orderId): array
    {
        return [];
    }

    public function findById(int $itemId): ?PreventiveOrderItem
    {
        return null;
    }

    public function attachPhoto(int $itemId, string $photoPath): bool
    {
        return true;
    }

    public function attachPhotoByItemCode(int $orderId, string $itemCode, string $photoPath): bool
    {
        return true;
    }

    public function findCriticalFailures(int $orderId): array
    {
        return [];
    }

    public function hasCriticalFailures(int $orderId): bool
    {
        return false;
    }
}

final class IntegrationAuditLogRepo implements AuditLogRepositoryInterface
{
    public function log(AuditEvent $event): AuditEvent
    {
        return $event;
    }

    public function findEvents(array $filters = [], int $limit = 50, int $offset = 0): array
    {
        return [];
    }

    public function countEvents(array $filters = []): int
    {
        return 0;
    }

    public function findByEntity(string $entityType, int $entityId): array
    {
        return [];
    }
}

$wearOrder = static function (int $id, string $status): PreventiveOrder {
    return new PreventiveOrder(
        $id,
        sprintf('PREV-2026-%04d', $id),
        77,
        10,
        null,
        $status,
        'USAGE_WEAR',
        '2026-12-01',
        '2026-12-03',
        null,
        null,
        null,
        null,
        null,
        false,
        null,
        null,
        '2026-11-30 10:00:00',
        '2026-11-30 10:00:00',
        null
    );
};

echo "======================================================================\n";
echo " VENDGUARD · T-UWM-09 · Integraciones M39/M34/M05 y guarda sanitaria\n";
echo "======================================================================\n";

// -----------------------------------------------------------------------------
// 1. Integrador de lecturas
// -----------------------------------------------------------------------------
echo "\n--- 1. Integrador M39/M34 ---\n";

$recorder = new IntegrationUsageReadingRecorder();
$gateway = new IntegrationUsageWearGateway();
$integrator = new UsageWearReadingIntegrator($recorder, $gateway);

$integrator->recordDex(501, 77);
$assert(
    '1.1 Un volcado .dex genera la lectura DEX_AUDIT en la misma integración',
    $recorder->dexCalls === [['dex_audit_id' => 501, 'machine_id' => 77]]
);

$gateway->previousVisit = [
    'visit_id' => 10,
    'items' => [
        ['product_id' => 1, 'qty_after' => 20, 'unit_type' => 'UNIT'],
        ['product_id' => 2, 'qty_after' => 100, 'unit_type' => 'GRAMS'],
        ['product_id' => 3, 'qty_after' => 5, 'unit_type' => 'UNIT'],
        ['product_id' => 4, 'qty_after' => 30, 'unit_type' => 'UNIT'],
    ],
];
$lines = [
    ['product_id' => 1, 'qty_before' => 12],
    ['product_id' => 2, 'qty_before' => 50],
    ['product_id' => 3, 'qty_before' => 9],
];
$integrator->recordRestockEstimate(88, 77, null, $lines);
$assert(
    '1.2 El respaldo M34 suma solo UNIT, ignora GRAMS y satura en cero',
    $recorder->estimatedCalls === [[
        'restock_visit_id' => 88,
        'machine_id' => 77,
        'delta_cycles' => 8,
    ]],
    json_encode($recorder->estimatedCalls)
);

$recorder->estimatedCalls = [];
$gateway->hasManualReading = true;
$integrator->recordRestockEstimate(89, 77, null, $lines);
$assert('1.3 Una lectura manual vinculada omite el respaldo estimado', $recorder->estimatedCalls === []);

$gateway->hasManualReading = false;
$integrator->recordRestockEstimate(90, 77, 501, $lines);
$assert('1.4 Una visita con dex_audit_id omite el respaldo estimado', $recorder->estimatedCalls === []);

$gateway->previousVisit = null;
$integrator->recordRestockEstimate(91, 77, null, $lines);
$assert('1.5 La primera visita no inventa ciclos (QA-3)', $recorder->estimatedCalls === []);

$gateway->previousVisit = [
    'visit_id' => 10,
    'items' => [['product_id' => 1, 'qty_after' => 20, 'unit_type' => 'UNIT']],
];
$integrator->recordRestockEstimate(92, 77, null, [['product_id' => 1, 'qty_before' => 20]]);
$assert('1.6 Consumo UNIT cero no crea fila RESTOCK_ESTIMATED', $recorder->estimatedCalls === []);

$gateway->previousVisit = [
    'visit_id' => 11,
    'items' => [
        ['slot_code' => 'A1', 'product_id' => 9, 'qty_after' => 10, 'unit_type' => 'UNIT'],
        ['slot_code' => 'A2', 'product_id' => 9, 'qty_after' => 10, 'unit_type' => 'UNIT'],
    ],
];
$recorder->estimatedCalls = [];
$integrator->recordRestockEstimate(93, 77, null, [
    ['slot_code' => 'A1', 'product_id' => 9, 'qty_before' => 7],
    ['slot_code' => 'A2', 'product_id' => 9, 'qty_before' => 4],
]);
$assert(
    '1.7 El mismo producto en dos carriles se resta por carril',
    $recorder->estimatedCalls === [[
        'restock_visit_id' => 93,
        'machine_id' => 77,
        'delta_cycles' => 9,
    ]],
    json_encode($recorder->estimatedCalls)
);

$gateway->previousVisit = [
    'visit_id' => 12,
    'items' => [['product_id' => 7, 'qty_after' => 8, 'unit_type' => 'UNIT']],
];
$recorder->estimatedCalls = [];
$integrator->recordRestockEstimate(94, 77, null, [['product_id' => 7, 'qty_before' => 3]]);
$assert(
    '1.8 Sin slot_code se usa product_id como fallback',
    $recorder->estimatedCalls === [[
        'restock_visit_id' => 94,
        'machine_id' => 77,
        'delta_cycles' => 5,
    ]],
    json_encode($recorder->estimatedCalls)
);

// -----------------------------------------------------------------------------
// 2. Scheduler M05
// -----------------------------------------------------------------------------
echo "\n--- 2. Barrido y traslado M05 ---\n";

$orderRepo = new IntegrationSchedulerOrderRepo();
$settingsRepo = new IntegrationPreventiveSettingsRepo();
$machineRepo = new IntegrationSchedulerMachineRepo();
$machineRepo->machines = [[
    'id' => 77,
    'location_id' => 10,
    'machine_type' => 'COMBO',
    'sanitary_status' => 'OK',
    'is_seasonal_pause' => false,
    'next_sanitary_inspection_due' => date('Y-m-d'),
]];
$evaluator = new IntegrationUsageWearEvaluator();
$scheduler = new PreventiveOrderSchedulerService(
    $orderRepo,
    $settingsRepo,
    $machineRepo,
    new AuditLogger(new IntegrationAuditLogRepo()),
    $evaluator,
    $gateway
);
$generated = $scheduler->generateDueOrders(5);
$assert(
    '2.1 El barrido M05 se mantiene y dispara la evaluación de desgaste',
    $generated['generated_orders_count'] === 1 && $evaluator->allCalls === 1
);
$assert(
    '2.2 El barrido no altera el contrato de contadores sanitarios',
    $generated['scanned_machines_count'] === 1
    && $generated['skipped_seasonal_pause'] === 0
    && $generated['skipped_already_active'] === 0
);

$gateway->openWearOrder = $wearOrder(900, 'EXPIRED');
$settingsRepo->machineSettings[77] = ['machine_type' => 'COMBO'];
$scheduler->handleMachineTransfer(77, 11);
$assert(
    '2.3 El traslado cancela lógicamente la USAGE_WEAR abierta portable',
    count($gateway->cancelledOrders) === 1
    && $gateway->cancelledOrders[0]['order_id'] === 900
);
$assert(
    '2.3a El traslado usa la cancelación que difiere los ítems sin bloquear el destino',
    count($gateway->transferCancelledOrders) === 1
    && $gateway->transferCancelledOrders[0]['order_id'] === 900
);
$assert(
    '2.4 El traslado reevalúa el desgaste en la sede destino',
    $evaluator->machineCalls === [77]
);

$gateway->cancelledOrders = [];
$gateway->openWearOrder = $wearOrder(901, 'IN_INSPECTION');
$scheduler->handleMachineTransfer(77, 12);
$assert(
    '2.5 Una orden IN_INSPECTION no se cancela por traslado',
    $gateway->cancelledOrders === []
);

// -----------------------------------------------------------------------------
// 3. Guarda del checklist sanitario
// -----------------------------------------------------------------------------
echo "\n--- 3. Guarda sanitaria del checklist ---\n";

$checklistRepo = new IntegrationChecklistOrderRepo();
$checklistRepo->order = $wearOrder(902, 'IN_INSPECTION');
$checklistService = new PreventiveChecklistEvaluationService(
    $checklistRepo,
    new IntegrationChecklistItemRepo(),
    $settingsRepo,
    new IntegrationSchedulerMachineRepo(),
    new AuditLogger(new IntegrationAuditLogRepo())
);
$blocked = false;
try {
    $checklistService->evaluateChecklist(902, 3, []);
} catch (UsageWearConflictException $exception) {
    $blocked = $exception->getErrorCode() === UsageWearConflictException::USAGE_WEAR_ORDER_INVALID_STATE
        && $exception->getHttpStatusCode() === 409;
}
$assert('3.1 Una orden USAGE_WEAR no se evalúa como checklist sanitario', $blocked);

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions} | Fallos: {$failures}\n";
echo $failures === 0
    ? " RESULTADO: 100% EN VERDE. Integraciones T-UWM-09 certificadas.\n"
    : " RESULTADO: FALLOS DETECTADOS.\n";
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
