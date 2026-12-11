<?php

declare(strict_types=1);

/**
 * UsageWearOrderAndConsoleServiceTest
 *
 * Suite unitaria de T-UWM-08: motor de evaluación, ciclo de vida de órdenes
 * `USAGE_WEAR`, reseteo manual y consola de desgaste.
 *
 * Certifica:
 * 1. Disparo automático por «lo primero que venza», una sola orden viva y
 *    anexión idempotente de componentes nuevos.
 * 2. Exclusión sanitaria (`QUARANTINE`, pausa estacional, avería térmica).
 * 3. Emisión manual de Coordinación, incluidas etapas diferidas, y rechazo
 *    cuando no hay alertas u orden abierta.
 * 4. Reclamo, inicio, dictamen incompleto, cierre con reseteo/diferimiento y
 *    bloqueo sanitario.
 * 5. Reseteo manual con `409` en inspección, resolución externa y cancelación
 *    de la orden cuando no quedan ítems.
 * 6. Cancelación lógica con diferimiento `DEFERRED_MANUAL_ONLY` y auditoría.
 * 7. KPIs, filtros, ficha e historial de consola, CSV UTF-8 BOM y auditoría.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 */

require_once __DIR__ . '/../../src/autoload.php';

use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\UsageWearConsoleService;
use VendGuard\Application\Service\UsageWearEvaluationService;
use VendGuard\Application\Service\UsageWearOrderService;
use VendGuard\Core\Domain\Enum\UsageReadingDeltaSource;
use VendGuard\Core\Domain\Enum\UsageReadingSource;
use VendGuard\Core\Domain\Enum\UsageReadingStatus;
use VendGuard\Core\Domain\Enum\UsageWearItemOutcome;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Enum\WearResetSource;
use VendGuard\Core\Domain\Exception\PreventiveOrderAlreadyAssignedException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineUsageReading;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Model\NotificationOutboxItem;
use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Model\PreventiveOrderWearItem;
use VendGuard\Core\Domain\Repository\AuditLogRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineComponentWearRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineUsageReadingRepositoryInterface;
use VendGuard\Core\Domain\Repository\NotificationOutboxRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveOrderRepositoryInterface;
use VendGuard\Core\Domain\Repository\TransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Domain\Repository\UsageWearRuleRepositoryInterface;
use VendGuard\Core\Service\UsageWearValidator;
use VendGuard\Core\Service\WearStageEvaluator;

echo "============================================================================\n";
echo " VendGuard: Órdenes y Consola de Desgaste (T-UWM-08)\n";
echo "============================================================================\n\n";

$assertions = 0;

function assertCondition(bool $condition, string $message): void
{
    global $assertions;
    $assertions++;
    if (!$condition) {
        echo "  [FALLO] {$message}\n";
        exit(1);
    }
    echo "  [PASS] {$message}\n";
}

function assertThrows(callable $operation, string $expectedCode, string $message): void
{
    try {
        $operation();
    } catch (Throwable $exception) {
        $code = method_exists($exception, 'getErrorCode')
            ? $exception->getErrorCode()
            : (string)$exception->getCode();
        if ($code !== $expectedCode) {
            echo "  [FALLO] {$message}: se esperaba {$expectedCode}, llegó {$code} ({$exception->getMessage()})\n";
            exit(1);
        }
        global $assertions;
        $assertions++;
        echo "  [PASS] {$message}\n";
        return;
    }

    echo "  [FALLO] {$message}: no se lanzó ninguna excepción\n";
    exit(1);
}

function reason(string $seed): string
{
    return str_pad($seed . ' con motivo operativo verificado', 40, '.');
}

final class InMemoryRuleRepository implements UsageWearRuleRepositoryInterface
{
    /** @var array<int, MachineWearComponentRule> */
    public array $rules = [];

    public function findById(int $id): ?MachineWearComponentRule
    {
        return $this->rules[$id] ?? null;
    }

    public function findByIds(array $ids): array
    {
        $found = [];
        foreach ($ids as $id) {
            $rule = $this->findById((int)$id);
            if ($rule !== null) {
                $found[(int)$id] = $rule;
            }
        }

        return $found;
    }

    public function findActiveByModelKey(string $machineModelKey): array
    {
        return array_values(array_filter(
            $this->rules,
            static fn (MachineWearComponentRule $rule): bool => $rule->isActive()
                && $rule->getMachineModelKey() === MachineWearComponentRule::normalizeModelKey($machineModelKey)
        ));
    }

    public function findActiveByModelAndComponent(string $machineModelKey, string $componentCode): ?MachineWearComponentRule
    {
        foreach ($this->findActiveByModelKey($machineModelKey) as $rule) {
            if ($rule->getComponentCode() === strtoupper($componentCode)) {
                return $rule;
            }
        }

        return null;
    }

    public function existsActiveDuplicate(string $machineModelKey, string $componentCode, ?int $excludeId = null): bool
    {
        $found = $this->findActiveByModelAndComponent($machineModelKey, $componentCode);

        return $found !== null && $found->getId() !== $excludeId;
    }

    public function findAll(array $filters = []): array
    {
        return array_values($this->rules);
    }

    public function countAll(array $filters = []): int
    {
        return count($this->rules);
    }

    public function create(MachineWearComponentRule $rule): MachineWearComponentRule
    {
        $created = $rule->withId(count($this->rules) + 1);
        $this->rules[(int)$created->getId()] = $created;

        return $created;
    }

    public function update(MachineWearComponentRule $rule): MachineWearComponentRule
    {
        $this->rules[(int)$rule->getId()] = $rule;

        return $rule;
    }

    public function deactivate(int $id, ?int $updatedBy, string $deletedAt): bool
    {
        return false;
    }

    public function activate(int $id, ?int $updatedBy = null): bool
    {
        return false;
    }
}

final class InMemoryWearRepository implements MachineComponentWearRepositoryInterface
{
    /** @var array<int, MachineComponentWearState> */
    public array $states = [];

    public function findById(int $id): ?MachineComponentWearState
    {
        foreach ($this->states as $state) {
            if ($state->getId() === $id) {
                return $state;
            }
        }

        return null;
    }

    public function findByMachineAndRule(int $machineId, int $ruleId): ?MachineComponentWearState
    {
        foreach ($this->states as $state) {
            if ($state->getMachineId() === $machineId && $state->getRuleId() === $ruleId) {
                return $state;
            }
        }

        return null;
    }

    public function findByMachine(int $machineId): array
    {
        return array_values(array_filter(
            $this->states,
            static fn (MachineComponentWearState $state): bool => $state->getMachineId() === $machineId
        ));
    }

    public function findActiveForMachine(int $machineId): array
    {
        return $this->findByMachine($machineId);
    }

    public function findActiveForMachineIds(array $machineIds): array
    {
        $found = [];
        foreach ($machineIds as $machineId) {
            $found[(int)$machineId] = $this->findActiveForMachine((int)$machineId);
        }

        return $found;
    }

    public function findObsoleteForMachine(int $machineId): array
    {
        return [];
    }

    public function create(MachineComponentWearState $state): MachineComponentWearState
    {
        $this->states[] = $state;

        return $state;
    }

    public function update(MachineComponentWearState $state): bool
    {
        foreach ($this->states as $index => $current) {
            if ($current->getId() === $state->getId()) {
                $this->states[$index] = $state;

                return true;
            }
        }

        return false;
    }

    public function ensureBaselineForMachine(int $machineId): array
    {
        return $this->findByMachine($machineId);
    }
}

final class InMemoryOrderRepository implements PreventiveOrderRepositoryInterface
{
    /** @var array<int, PreventiveOrder> */
    public array $orders = [];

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
            (string)$data['status'],
            (string)$data['order_type'],
            (string)$data['scheduled_date'],
            (string)$data['due_date'],
            null,
            null,
            null,
            null,
            null,
            false,
            $data['notes'] ?? null
        );
        $this->orders[$id] = $order;

        return $order;
    }

    public function findById(int $id, bool $allowCancelled = true): ?PreventiveOrder
    {
        $order = $this->orders[$id] ?? null;
        if ($order === null) {
            return null;
        }
        if (!$allowCancelled && $order->getDeletedAt() !== null) {
            return null;
        }

        return $order;
    }

    public function findByCode(string $orderCode, bool $allowCancelled = true): ?PreventiveOrder
    {
        foreach ($this->orders as $order) {
            if ($order->getOrderCode() === $orderCode) {
                return $order;
            }
        }

        return null;
    }

    public function hasActiveOrPendingOrder(int $machineId): bool
    {
        foreach ($this->orders as $order) {
            if ($order->getMachineId() === $machineId
                && in_array($order->getStatus(), ['PENDING_ASSIGNMENT', 'SCHEDULED', 'IN_INSPECTION'], true)) {
                return true;
            }
        }

        return false;
    }

    public function assignTechnician(int $orderId, int $technicianId, string $scheduledDate): bool
    {
        return $this->transition($orderId, [
            'status' => 'SCHEDULED',
            'assigned_technician_id' => $technicianId,
            'scheduled_date' => $scheduledDate,
        ]) !== null;
    }

    public function claimOrderOpportunistically(int $orderId, int $technicianId): bool
    {
        $order = $this->orders[$orderId] ?? null;
        if ($order === null || $order->getStatus() !== 'PENDING_ASSIGNMENT' || $order->getAssignedTechnicianId() !== null) {
            throw new PreventiveOrderAlreadyAssignedException(
                orderId: $orderId,
                currentStatus: $order?->getStatus(),
                assignedTechnicianId: $order?->getAssignedTechnicianId()
            );
        }

        return $this->assignTechnician($orderId, $technicianId, $order->getScheduledDate());
    }

    public function startInspection(int $orderId, int $technicianId): bool
    {
        $order = $this->orders[$orderId] ?? null;
        if ($order === null || $order->getAssignedTechnicianId() !== $technicianId) {
            return false;
        }

        return $this->transition($orderId, [
            'status' => 'IN_INSPECTION',
            'started_at' => '2026-12-01 10:00:00+01:00',
        ]) !== null;
    }

    public function completeOrder(
        int $orderId,
        string $result,
        ?float $temperatureMeasured,
        bool $isQuarantineTriggered,
        ?int $linkedIncidentId = null,
        ?string $notes = null
    ): bool {
        return false;
    }

    public function linkIncident(int $orderId, int $incidentId): bool
    {
        return false;
    }

    public function softCancel(int $orderId, string $reason): bool
    {
        return false;
    }

    public function findForCoordinatorList(array $filters = []): array
    {
        return array_values($this->orders);
    }

    public function countForCoordinatorList(array $filters = []): int
    {
        return count($this->orders);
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

    /**
     * @param array<string, mixed> $overrides
     */
    public function transition(int $id, array $overrides): ?PreventiveOrder
    {
        $order = $this->orders[$id] ?? null;
        if ($order === null) {
            return null;
        }

        $updated = new PreventiveOrder(
            $order->getId(),
            $order->getOrderCode(),
            $order->getMachineId(),
            $order->getLocationId(),
            array_key_exists('assigned_technician_id', $overrides)
                ? $overrides['assigned_technician_id']
                : $order->getAssignedTechnicianId(),
            (string)($overrides['status'] ?? $order->getStatus()),
            $order->getOrderType(),
            (string)($overrides['scheduled_date'] ?? $order->getScheduledDate()),
            (string)($overrides['due_date'] ?? $order->getDueDate()),
            (string)($overrides['started_at'] ?? $order->getStartedAt() ?? '') ?: null,
            (string)($overrides['completed_at'] ?? $order->getCompletedAt() ?? '') ?: null,
            null,
            array_key_exists('result', $overrides) ? $overrides['result'] : $order->getResult(),
            array_key_exists('linked_incident_id', $overrides) ? $overrides['linked_incident_id'] : $order->getLinkedIncidentId(),
            false,
            array_key_exists('notes', $overrides) ? $overrides['notes'] : $order->getNotes(),
            array_key_exists('cancellation_reason', $overrides) ? $overrides['cancellation_reason'] : $order->getCancellationReason(),
            $order->getCreatedAt(),
            $order->getUpdatedAt(),
            array_key_exists('deleted_at', $overrides) ? $overrides['deleted_at'] : $order->getDeletedAt()
        );
        $this->orders[$id] = $updated;

        return $updated;
    }
}

final class InMemoryUsageWearGateway implements UsageWearGatewayInterface
{
    /** @var array<int, array<string, mixed>> */
    public array $machines = [];

    /** @var array<int, array<string, mixed>> */
    public array $spareParts = [];

    /** @var list<PreventiveOrderWearItem> */
    public array $items = [];

    private int $nextItemId = 1;

    public int $lockCalls = 0;

    /** @var array<int, array<int, array<string, mixed>>> */
    public array $perimeters = [];

    public function __construct(private InMemoryOrderRepository $orders)
    {
    }

    public function lockMachine(int $machineId): ?array
    {
        $this->lockCalls++;

        return $this->machines[$machineId] ?? null;
    }

    public function findActorPerimeter(int $userId, int $machineId): ?array
    {
        return $this->perimeters[$userId][$machineId] ?? null;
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
        return $this->spareParts[$sparePartId] ?? null;
    }

    public function findActiveMachineIdsByModelKey(string $machineModelKey): array
    {
        return array_keys($this->machines);
    }

    public function hasPreviousCompletedRestockVisit(int $restockVisitId): bool
    {
        return false;
    }

    public function findPreviousCompletedRestockVisitItems(int $restockVisitId): ?array
    {
        return null;
    }

    public function findRecallEmptiedSlotCodesBetweenVisits(int $previousVisitId, int $currentVisitId): array
    {
        return [];
    }

    public function hasManualUsageReadingForRestockVisit(int $restockVisitId): bool
    {
        return false;
    }

    public function hasExactUsageReadingForRestockVisit(int $restockVisitId): bool
    {
        return false;
    }

    public function findActiveUsageWearOrder(int $machineId): ?PreventiveOrder
    {
        return $this->findByStatuses($machineId, ['PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED']);
    }

    public function findOpenUsageWearOrder(int $machineId): ?PreventiveOrder
    {
        return $this->findByStatuses($machineId, ['PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED', 'IN_INSPECTION']);
    }

    public function findUsageWearOrderInInspection(int $machineId): ?PreventiveOrder
    {
        return $this->findByStatuses($machineId, ['IN_INSPECTION']);
    }

    public function findWearItemsByOrder(int $orderId): array
    {
        return array_values(array_filter(
            $this->items,
            static fn (PreventiveOrderWearItem $item): bool => $item->getPreventiveOrderId() === $orderId
        ));
    }

    public function findWearItemById(int $wearItemId): ?PreventiveOrderWearItem
    {
        foreach ($this->items as $item) {
            if ($item->getId() === $wearItemId) {
                return $item;
            }
        }

        return null;
    }

    public function updateWearItem(PreventiveOrderWearItem $item): bool
    {
        foreach ($this->items as $index => $current) {
            if ($current->getId() === $item->getId()) {
                if (!$current->getOutcome()->isPending()) {
                    return false;
                }
                $this->items[$index] = $item;

                return true;
            }
        }

        return false;
    }

    public function findMachine(int $machineId): ?array
    {
        return $this->machines[$machineId] ?? null;
    }

    public function findMachineIdsWithWearStates(): array
    {
        return array_keys($this->machines);
    }

    public function findMachinesByIds(array $machineIds): array
    {
        $found = [];
        foreach ($machineIds as $machineId) {
            $machine = $this->findMachine((int)$machineId);
            if ($machine !== null) {
                $found[(int)$machineId] = $machine;
            }
        }

        return $found;
    }

    public function findOpenUsageWearOrdersByMachineIds(array $machineIds): array
    {
        $found = [];
        foreach ($machineIds as $machineId) {
            $order = $this->findOpenUsageWearOrder((int)$machineId);
            if ($order !== null) {
                $found[(int)$machineId] = $order;
            }
        }

        return $found;
    }

    public function appendWearItems(int $orderId, array $items): int
    {
        $existing = [];
        foreach ($this->findWearItemsByOrder($orderId) as $item) {
            $existing[$item->getRuleId()] = true;
        }

        $inserted = 0;
        foreach ($items as $item) {
            if (isset($existing[$item->getRuleId()])) {
                continue;
            }
            $this->items[] = $item->withId($this->nextItemId++);
            $existing[$item->getRuleId()] = true;
            $inserted++;
        }

        return $inserted;
    }

    public function completeUsageWearOrder(int $orderId, ?int $linkedIncidentId = null, ?string $notes = null): bool
    {
        $order = $this->orders->findById($orderId);
        if ($order === null || $order->getOrderType() !== 'USAGE_WEAR'
            || !in_array($order->getStatus(), ['SCHEDULED', 'IN_INSPECTION', 'EXPIRED'], true)) {
            return false;
        }

        return $this->orders->transition($orderId, [
            'status' => 'COMPLETED',
            'completed_at' => '2026-12-01 10:30:00+01:00',
            'linked_incident_id' => $linkedIncidentId,
            'notes' => $notes,
            'result' => null,
        ]) !== null;
    }

    public function cancelUsageWearOrder(int $orderId, string $reason): bool
    {
        $order = $this->orders->findById($orderId);
        if ($order === null || $order->getOrderType() !== 'USAGE_WEAR'
            || !in_array($order->getStatus(), ['PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED'], true)) {
            return false;
        }

        return $this->orders->transition($orderId, [
            'status' => 'CANCELLED',
            'cancellation_reason' => $reason,
            'deleted_at' => '2026-12-01 10:00:00+01:00',
        ]) !== null;
    }

    public function cancelUsageWearOrderForTransfer(int $orderId, string $reason): bool
    {
        return $this->cancelUsageWearOrder($orderId, $reason);
    }

    /**
     * @param list<string> $statuses
     */
    private function findByStatuses(int $machineId, array $statuses): ?PreventiveOrder
    {
        $found = null;
        foreach ($this->orders->orders as $order) {
            if ($order->getMachineId() !== $machineId || $order->getOrderType() !== 'USAGE_WEAR') {
                continue;
            }
            if (in_array($order->getStatus(), $statuses, true)) {
                $found = $order;
            }
        }

        return $found;
    }
}

final class InMemoryAuditLogRepository implements AuditLogRepositoryInterface
{
    /** @var list<AuditEvent> */
    public array $events = [];

    public function log(AuditEvent $event): AuditEvent
    {
        $this->events[] = $event;

        return $event;
    }

    public function findEvents(array $filters = [], int $limit = 50, int $offset = 0): array
    {
        return $this->events;
    }

    public function countEvents(array $filters = []): int
    {
        return count($this->events);
    }

    public function findByEntity(string $entityType, int $entityId): array
    {
        return array_values(array_filter(
            $this->events,
            static fn (AuditEvent $event): bool => $event->getEntityType() === $entityType
                && $event->getEntityId() === $entityId
        ));
    }
}

final class InMemoryOutboxRepository implements NotificationOutboxRepositoryInterface
{
    /** @var list<NotificationOutboxItem> */
    public array $items = [];

    public function enqueue(NotificationOutboxItem $item): ?NotificationOutboxItem
    {
        foreach ($this->items as $existing) {
            if ($item->getDedupKey() !== null && $existing->getDedupKey() === $item->getDedupKey()) {
                return null;
            }
        }
        $this->items[] = $item;

        return $item;
    }

    public function findById(int $id): ?NotificationOutboxItem
    {
        return null;
    }

    public function save(NotificationOutboxItem $item): bool
    {
        return true;
    }

    public function claimReadyBatch(int $limit = 50): array
    {
        return [];
    }

    public function rescueStuckProcessingItems(int $staleMinutes = 5, ?DateTimeImmutable $now = null): int
    {
        return 0;
    }

    public function findForCoordinator(array $filters = [], int $limit = 50, int $offset = 0): array
    {
        return [];
    }

    public function countForCoordinator(array $filters = []): int
    {
        return count($this->items);
    }

    public function countByStatus(?DateTimeImmutable $now = null): array
    {
        return [];
    }

    public function hasTemplateForIncident(int $incidentId, string $template): bool
    {
        return false;
    }

    public function cancelPendingForIncident(int $incidentId, string $reason, array $preserveTemplates = []): int
    {
        return 0;
    }

    public function cancelPendingForRecipientUser(int $userId, string $reason): int
    {
        return 0;
    }

    public function cancelPendingForIncidentRecipient(
        int $incidentId,
        int $recipientUserId,
        string $reason,
        array $templates = []
    ): int {
        return 0;
    }

    public function cancelPendingWebhookItems(string $reason): int
    {
        return 0;
    }
}

final class ImmediateTransactionManager implements TransactionManagerInterface
{
    public function runInTransaction(callable $callback): mixed
    {
        return $callback();
    }

    public function beginTransaction(): void
    {
    }

    public function commit(): void
    {
    }

    public function rollBack(): void
    {
    }
}

final class InMemoryReadingRepository implements MachineUsageReadingRepositoryInterface
{
    /** @var array<int, MachineUsageReading> */
    public array $readings = [];

    public function findById(int $id): ?MachineUsageReading
    {
        return $this->readings[$id] ?? null;
    }

    public function findByReadingCode(string $readingCode): ?MachineUsageReading
    {
        return null;
    }

    public function findByClientMutationId(int $recordedBy, string $clientMutationId): ?MachineUsageReading
    {
        return null;
    }

    public function findByDexAuditId(int $dexAuditId): ?MachineUsageReading
    {
        return null;
    }

    public function findByRestockVisitId(int $restockVisitId): ?MachineUsageReading
    {
        return null;
    }

    public function findLatestActiveByMachine(int $machineId): ?MachineUsageReading
    {
        return null;
    }

    public function findLatestActiveExactByMachine(int $machineId): ?MachineUsageReading
    {
        return null;
    }

    public function findHistoryByMachine(int $machineId, array $filters = []): array
    {
        return array_values(array_filter(
            $this->readings,
            static fn (MachineUsageReading $reading): bool => $reading->getMachineId() === $machineId
        ));
    }

    public function countHistoryByMachine(int $machineId, array $filters = []): int
    {
        return count($this->findHistoryByMachine($machineId, $filters));
    }

    public function create(MachineUsageReading $reading): MachineUsageReading
    {
        $this->readings[] = $reading;

        return $reading;
    }

    public function void(MachineUsageReading $reading): bool
    {
        return false;
    }

    public function nextReadingCode(int $year): string
    {
        return sprintf('USR-%d-%04d', $year, count($this->readings) + 1);
    }

    public function isSourceDexVoided(int $readingId): bool
    {
        return false;
    }
}

// ---------------------------------------------------------------------------
// Fixture: reglas, máquinas y estados
// ---------------------------------------------------------------------------

$rules = new InMemoryRuleRepository();
$rules->rules[1] = new MachineWearComponentRule(1, 'Necta Evoca', 'COFFEE_GROUP', 'Grupo de café', 1000, 90, null, 10);
$rules->rules[2] = new MachineWearComponentRule(2, 'Necta Evoca', 'GRINDER', 'Molinillo', 500, 90, 30, 11);
$rules->rules[3] = new MachineWearComponentRule(3, 'Necta Evoca', 'MILK_UNIT', 'Unidad de leche', 800, 90, null, 12);
$rules->rules[99] = new MachineWearComponentRule(
    99,
    'Necta Evoca',
    'OBSOLETE',
    'Componente obsoleto',
    1000,
    90,
    null,
    null,
    null,
    false
);

$wear = new InMemoryWearRepository();
$orders = new InMemoryOrderRepository();
$gateway = new InMemoryUsageWearGateway($orders);
$auditRepo = new InMemoryAuditLogRepository();
$outbox = new InMemoryOutboxRepository();
$readings = new InMemoryReadingRepository();
$tx = new ImmediateTransactionManager();
$validator = new UsageWearValidator();
$evaluator = new WearStageEvaluator();
$audit = new AuditLogger($auditRepo);

$machineNames = [
    1 => 'Sede Centro',
    2 => 'Sede Centro',
    3 => 'Sede Norte',
    5 => 'Sede Este',
    6 => 'Sede Centro',
    7 => 'Sede Oeste',
    8 => 'Sede Oeste',
    9 => 'Sede Sur',
    10 => '=SUM(A1:A2)',
    11 => 'Sede Centro',
    12 => 'Sede Sur',
    13 => 'Sede Centro',
];

foreach ($machineNames as $machineId => $locationName) {
    $gateway->perimeters[7][$machineId] = [
        'machine_id' => $machineId,
        'is_covered_technician' => true,
    ];
    $gateway->machines[$machineId] = [
        'machine_id' => $machineId,
        'machine_code' => 'MAQ-' . str_pad((string)$machineId, 3, '0', STR_PAD_LEFT),
        'machine_model' => 'Necta Evoca',
        'machine_model_key' => MachineWearComponentRule::normalizeModelKey('Necta Evoca'),
        'location_id' => $machineId >= 3 ? 2 : 1,
        'location_name' => $locationName,
        'zone_id' => $machineId >= 3 ? 2 : 1,
        'sanitary_status' => $machineId === 2 ? 'QUARANTINE' : 'OK',
        'is_active' => true,
        'is_seasonal_pause' => $machineId === 3,
        'deleted_at' => null,
        'has_open_thermal_breakdown' => false,
    ];
}

$gateway->spareParts = [
    10 => ['part_code' => 'SP-0001', 'name' => 'Junta de grupo'],
    11 => ['part_code' => 'SP-0002', 'name' => 'Muelas de molinillo'],
    12 => ['part_code' => 'SP-0003', 'name' => 'Manguito de leche'],
];

/**
 * @param array<string, mixed> $overrides
 */
function state(
    InMemoryWearRepository $wear,
    int $id,
    int $machineId,
    int $ruleId,
    int $exact,
    array $overrides = []
): MachineComponentWearState {
    $created = new MachineComponentWearState(
        $id,
        $machineId,
        $ruleId,
        (string)($overrides['last_reset_at'] ?? '2026-01-01 00:00:00+01:00'),
        $exact,
        0,
        true,
        $id + 100,
        '2026-01-02 00:00:00+01:00',
        $id + 100,
        '2026-01-02 00:00:00+01:00',
        $overrides['last_reset_source'] ?? WearResetSource::INITIAL_BASELINE,
        null,
        null,
        null,
        $overrides['deferred_at_stage'] ?? null,
        $overrides['deferred_at'] ?? null,
        $overrides['deferred_reason'] ?? null,
        $overrides['deferred_order_id'] ?? null
    );
    $wear->states[] = $created;

    return $created;
}

state($wear, 1, 1, 1, 950);
state($wear, 2, 1, 2, 450);
state($wear, 3, 2, 1, 1000);
state($wear, 4, 3, 1, 1000);
state($wear, 5, 5, 1, 950);
state($wear, 6, 6, 1, 0);
state($wear, 7, 7, 1, 1000, [
    'deferred_at_stage' => WearAlertStage::CRITICAL_100,
    'deferred_at' => '2026-11-20 09:00:00+01:00',
    'deferred_reason' => reason('Diferido por falta de repuesto'),
    'deferred_order_id' => 99,
]);
state($wear, 8, 8, 1, 1000, [
    'deferred_at_stage' => WearAlertStage::CRITICAL_100,
    'deferred_at' => '2026-11-20 09:00:00+01:00',
    'deferred_reason' => reason('Diferido por falta de repuesto'),
    'deferred_order_id' => 99,
]);
state($wear, 9, 9, 1, 1000);
state($wear, 10, 10, 2, 450);
state($wear, 12, 11, 1, 950);
state($wear, 13, 12, 99, 950);
state($wear, 14, 13, 1, 950, [
    'deferred_at_stage' => WearAlertStage::WARNING_90,
    'deferred_at' => '2026-11-20 09:00:00+01:00',
    'deferred_reason' => reason('Diferido a la espera del 100 por cien'),
    'deferred_order_id' => 99,
]);
$gateway->perimeters[8][9] = [
    'machine_id' => 9,
    'is_covered_technician' => true,
];

$evaluation = new UsageWearEvaluationService(
    $rules,
    $wear,
    $gateway,
    $orders,
    $outbox,
    $evaluator,
    $validator,
    $audit,
    $tx
);

$ordersService = new UsageWearOrderService(
    $orders,
    $wear,
    $gateway,
    $validator,
    $audit,
    $tx
);

$console = new UsageWearConsoleService(
    $gateway,
    $wear,
    $rules,
    $readings,
    $evaluator,
    $validator,
    $audit
);

$now = new DateTimeImmutable('2026-12-01 10:00:00+01:00');

echo "\n[1] Disparo automático, una sola orden viva y anexión idempotente\n";

$first = $evaluation->evaluateMachine(1, $now);
assertCondition($first['action'] === 'CREATED', 'La primera evaluación crea una orden USAGE_WEAR');
$firstOrder = $orders->findById((int)$first['preventive_order_id']);
assertCondition($firstOrder !== null && $firstOrder->getStatus() === 'PENDING_ASSIGNMENT', 'La orden nace PENDING_ASSIGNMENT');
assertCondition($firstOrder?->getResult() === null, 'El resultado sanitario nace NULL');
assertCondition($firstOrder?->getScheduledDate() === '2026-12-01', 'Un disparo crítico/calendario se programa para hoy');
assertCondition($firstOrder?->getDueDate() === '2026-12-03', 'La fecha límite es hoy + 2 días');
assertCondition(count($gateway->findWearItemsByOrder((int)$first['preventive_order_id'])) === 2, 'Se congelan los dos componentes en alerta');

$notice = $outbox->items[0];
assertCondition($notice->getPriority()->value === 'STANDARD', 'La notificación usa prioridad STANDARD');
assertCondition($notice->getTemplate()->value === 'USAGE_WEAR_PREVENTIVE_TRIGGERED', 'La plantilla es USAGE_WEAR_PREVENTIVE_TRIGGERED');
assertCondition($notice->getDedupKey() === 'usage_wear_order_1', 'El dedup_key deriva de la orden');
assertCondition($notice->getRecipientRole() === 'COORDINATOR', 'La notificación va a Coordinación');
assertCondition($auditRepo->findByEntity(AuditEvent::ENTITY_PREVENTIVE_ORDER, 1) !== [], 'La creación queda auditada');

$second = $evaluation->evaluateMachine(1, $now);
assertCondition($second['action'] === 'ALREADY_COVERED', 'La reevaluación no duplica la orden ni los ítems');
assertCondition(count($outbox->items) === 1, 'El outbox no duplica la notificación');

state($wear, 11, 1, 3, 900);
$third = $evaluation->evaluateMachine(1, $now);
assertCondition($third['action'] === 'APPENDED' && $third['appended'] === 1, 'Un componente nuevo se anexa a la orden viva');
assertCondition(count($gateway->findWearItemsByOrder(1)) === 3, 'La orden conserva los dos ítems previos y suma el tercero');
assertCondition(count($outbox->items) === 1, 'La anexión no genera un segundo aviso');

$quarantine = $evaluation->evaluateMachine(2, $now);
assertCondition($quarantine['action'] === 'SKIPPED' && $quarantine['reason'] === 'SANITARY_BLOCKED', 'QUARANTINE excluye la máquina');
$seasonal = $evaluation->evaluateMachine(3, $now);
assertCondition($seasonal['action'] === 'SKIPPED' && $seasonal['reason'] === 'SANITARY_BLOCKED', 'La pausa estacional excluye la máquina');
$deferredAuto = $evaluation->evaluateMachine(8, $now);
assertCondition($deferredAuto['action'] === 'NO_ALERTS', 'Un diferimiento CRITICAL no vuelve a disparar automáticamente');

echo "\n[2] Emisión manual de Coordinación\n";

$manual = $evaluation->issueManualOrder(5, 20, 'COORDINATOR', 'Carla Coordinadora', $now);
assertCondition($manual['action'] === 'CREATED', 'Coordinación emite una orden manual con alerta');
$manualOrder = $orders->findById((int)$manual['preventive_order_id']);
assertCondition($manualOrder?->getStatus() === 'PENDING_ASSIGNMENT', 'La orden manual nace pendiente de asignación');
assertCondition($orderItems = $gateway->findWearItemsByOrder((int)$manual['preventive_order_id'])[0]->getTriggerStage() === WearAlertStage::WARNING_90, 'El ítem manual conserva la etapa real');

$deferredManual = $evaluation->issueManualOrder(7, 20, 'COORDINATOR', 'Carla Coordinadora', $now);
$deferredItem = $gateway->findWearItemsByOrder((int)$deferredManual['preventive_order_id'])[0];
assertCondition($deferredItem->getTriggerStage() === WearAlertStage::CRITICAL_100, 'La emisión manual recupera un diferido como CRITICAL_100');

assertThrows(
    fn () => $evaluation->issueManualOrder(1, 20, 'COORDINATOR', 'Carla Coordinadora', $now),
    'USAGE_WEAR_ORDER_ALREADY_OPEN',
    'No se emite una segunda orden manual con otra abierta'
);
assertThrows(
    fn () => $evaluation->issueManualOrder(6, 20, 'COORDINATOR', 'Carla Coordinadora', $now),
    'NO_ALERT_COMPONENTS_TO_TRIGGER',
    'Sin componentes en alerta la emisión manual responde 422'
);
assertThrows(
    fn () => $evaluation->issueManualOrder(5, 7, 'TECHNICIAN', 'Tito Técnico', $now),
    'COORDINATOR_ROLE_REQUIRED',
    'Un Técnico no puede emitir una orden manual'
);

echo "\n[3] Reclamo, inicio y cierre con dictamen\n";

assertThrows(
    fn () => $ordersService->claimOrder(1, 8, 'TECHNICIAN', 'Tina Técnica'),
    'MACHINE_OUTSIDE_TECHNICIAN_SCOPE',
    'Un Técnico sin cobertura no puede reclamar la orden'
);
$claimed = $ordersService->claimOrder(1, 7, 'TECHNICIAN', 'Tito Técnico');
assertCondition($claimed->getStatus() === 'SCHEDULED' && $claimed->getAssignedTechnicianId() === 7, 'El Técnico reclama la orden libre');
$startedResult = $ordersService->startOrderWithReplay(
    1,
    7,
    'TECHNICIAN',
    'Tito Técnico',
    'uwm12_start_replay_001'
);
$started = $startedResult['order'];
assertCondition($started->getStatus() === 'IN_INSPECTION', 'El inicio deja la orden en IN_INSPECTION');
assertCondition($startedResult['idempotent_replay'] === false, 'El primer inicio no se marca como replay');

$startedReplay = $ordersService->startOrderWithReplay(
    1,
    7,
    'TECHNICIAN',
    'Tito Técnico',
    'uwm12_start_replay_001'
);
assertCondition(
    $startedReplay['idempotent_replay'] === true
        && $startedReplay['order']->getStatus() === 'IN_INSPECTION',
    'El replay del inicio ya aplicado devuelve idempotent_replay sin conflicto'
);

$gateway->machines[1]['sanitary_status'] = 'QUARANTINE';
assertThrows(
    fn () => $ordersService->completeOrder(1, [], 7, 'TECHNICIAN', 'Tito Técnico', null, null, $now),
    'SANITARY_QUARANTINE_BLOCKED',
    'El cierre se bloquea si la máquina entra en cuarentena'
);
$gateway->machines[1]['sanitary_status'] = 'OK';

assertThrows(
    fn () => $ordersService->completeOrder(1, [], 7, 'TECHNICIAN', 'Tito Técnico', null, null, $now),
    'WEAR_ITEMS_DECISION_INCOMPLETE',
    'El cierre exige dictamen de todos los ítems PENDING'
);

$items = $gateway->findWearItemsByOrder(1);
$decisions = [
    ['item_id' => $items[0]->getId(), 'outcome' => 'SERVICED_OR_REPLACED', 'technician_notes' => 'Cambio de junta y limpieza del grupo'],
    ['item_id' => $items[1]->getId(), 'outcome' => 'DEFERRED', 'technician_notes' => reason('Molinillo pendiente de repuesto')],
    ['rule_id' => 3, 'outcome' => 'SERVICED_OR_REPLACED', 'technician_notes' => 'Manguito sustituido en la visita'],
];
$closed = $ordersService->completeOrder(
    1,
    $decisions,
    7,
    'TECHNICIAN',
    'Tito Técnico',
    'Cierre de orden por desgaste',
    null,
    $now,
    'uwm12_complete_replay_001'
);
assertCondition($closed['order']->getStatus() === 'COMPLETED', 'La orden se cierra con todos los dictámenes');
assertCondition($closed['order']->getResult() === null, 'El cierre USAGE_WEAR no rellena el resultado sanitario');
assertCondition($closed['closed_items'] === 3, 'Se cierran los tres ítems pendientes');
assertCondition($closed['idempotent_replay'] === false, 'El primer cierre no se marca como replay');
$stateAfterClose = $wear->findByMachineAndRule(1, 1);
assertCondition($stateAfterClose !== null && $stateAfterClose->hasExactCycleSource() === false, 'El cierre SERVICED_OR_REPLACED retira el ancla exacta anterior');
assertCondition($stateAfterClose !== null && $stateAfterClose->getLastExactReadingId() === null, 'El cierre SERVICED_OR_REPLACED no deja la lectura exacta previa como ancla');

$closedReplay = $ordersService->completeOrder(
    1,
    $decisions,
    7,
    'TECHNICIAN',
    'Tito Técnico',
    'Cierre de orden por desgaste',
    null,
    $now,
    'uwm12_complete_replay_001'
);
assertCondition(
    $closedReplay['idempotent_replay'] === true
        && $closedReplay['order']->getId() === $closed['order']->getId()
        && $closedReplay['order']->getStatus() === 'COMPLETED'
        && $closedReplay['closed_items'] === 3,
    'El replay del cierre ya aplicado devuelve idempotent_replay sin conflicto'
);

$lateStartReplay = $ordersService->startOrderWithReplay(
    1,
    7,
    'TECHNICIAN',
    'Tito Técnico',
    'uwm12_start_replay_001'
);
assertCondition(
    $lateStartReplay['idempotent_replay'] === true
        && $lateStartReplay['order']->getStatus() === 'COMPLETED',
    'Un inicio respondido tarde sigue siendo replay aunque la orden ya esté cerrada'
);

assertThrows(
    fn () => $ordersService->completeOrder(
        1,
        $decisions,
        7,
        'TECHNICIAN',
        'Tito Técnico',
        'Cierre de orden por desgaste',
        null,
        $now,
        'uwm12_complete_otra_001'
    ),
    'USAGE_WEAR_ORDER_INVALID_STATE',
    'Un client_mutation_id distinto sobre una orden cerrada sigue siendo conflicto real'
);

$coffeeState = $wear->findByMachineAndRule(1, 1);
assertCondition($coffeeState?->getExactCyclesSinceReset() === 0, 'El componente servido reinicia sus contadores');
assertCondition($coffeeState?->getLastResetSource() === WearResetSource::USAGE_WEAR_ORDER, 'El reinicio queda atribuido a la orden');
$grinderState = $wear->findByMachineAndRule(1, 2);
assertCondition($grinderState?->getDeferredAtStage() === WearAlertStage::CALENDAR_DUE, 'El diferido congela la etapa que lo motivó');

echo "\n[4] Reseteo manual y cancelación lógica\n";

$openInspection = $evaluation->evaluateMachine(9, $now);
$ordersService->claimOrder((int)$openInspection['preventive_order_id'], 8, 'TECHNICIAN', 'Tina Técnica');
$ordersService->startOrder((int)$openInspection['preventive_order_id'], 8, 'TECHNICIAN', 'Tina Técnica');
assertThrows(
    fn () => $ordersService->completeOrder(
        (int)$openInspection['preventive_order_id'],
        [['item_id' => $gateway->findWearItemsByOrder((int)$openInspection['preventive_order_id'])[0]->getId(), 'outcome' => 'DEFERRED']],
        8,
        'TECHNICIAN',
        'Tina Técnica',
        null,
        null,
        $now
    ),
    'DEFER_REASON_REQUIRED',
    'Un DEFERRED sin motivo real responde 422'
);
assertThrows(
    fn () => $ordersService->resetManual(9, 1, 'motivo corto', 20, 'COORDINATOR', 'Carla Coordinadora', $now),
    'RESET_REASON_REQUIRED',
    'El reseteo manual exige un motivo real'
);
assertThrows(
    fn () => $ordersService->resetManual(9, 1, reason('Reseteo solicitado por el cliente'), 20, 'COORDINATOR', 'Carla Coordinadora', $now),
    'USAGE_WEAR_ORDER_IN_INSPECTION',
    'El reseteo manual se rechaza con una orden en inspección'
);
assertThrows(
    fn () => $ordersService->cancelOrder((int)$openInspection['preventive_order_id'], 'motivo corto', 20, 'COORDINATOR', 'Carla Coordinadora', $now),
    'CANCELLATION_REASON_REQUIRED',
    'La cancelación exige un motivo real'
);
assertThrows(
    fn () => $ordersService->cancelOrder((int)$openInspection['preventive_order_id'], reason('Cancelación de una orden ya iniciada'), 20, 'COORDINATOR', 'Carla Coordinadora', $now),
    'USAGE_WEAR_ORDER_CANNOT_CANCEL',
    'No se cancela una orden en inspección'
);

$manualOrderId = (int)$manual['preventive_order_id'];
$reset = $ordersService->resetManual(5, 1, reason('Reseteo manual tras sustitución externa'), 20, 'COORDINATOR', 'Carla Coordinadora', $now);
assertCondition($reset['item_resolved'] === true, 'El reseteo resuelve externamente el ítem de la orden no iniciada');
assertCondition($reset['order_cancelled'] === true, 'Sin ítems pendientes la orden se cancela lógicamente');
assertCondition($reset['state']->hasExactCycleSource() === false, 'El reseteo manual retira el ancla exacta anterior');
assertCondition($reset['state']->getLastExactReadingId() === null && $reset['state']->getLastExactReadingAt() === null, 'El reseteo manual no conserva la lectura exacta previa como ancla');
assertCondition($orders->findById($manualOrderId)?->getStatus() === 'CANCELLED', 'La orden manual queda CANCELLED');
assertCondition($wear->findByMachineAndRule(5, 1)?->getLastResetSource() === WearResetSource::COORDINATOR_MANUAL_RESET, 'El estado queda atribuido a Coordinación');

$toCancel = $evaluation->evaluateMachine(10, $now);
$cancelled = $ordersService->cancelOrder(
    (int)$toCancel['preventive_order_id'],
    reason('Cancelación por cambio de modelo de la máquina'),
    20,
    'COORDINATOR',
    'Carla Coordinadora',
    $now
);
assertCondition($cancelled->getStatus() === 'CANCELLED', 'La cancelación lógica deja la orden CANCELLED');
$cancelledItem = $gateway->findWearItemsByOrder((int)$toCancel['preventive_order_id'])[0];
assertCondition($cancelledItem->getOutcome() === UsageWearItemOutcome::DEFERRED, 'El ítem de la orden cancelada queda DEFERRED');
assertCondition($wear->findByMachineAndRule(10, 2)?->getDeferredAtStage() === WearAlertStage::CRITICAL_100, 'El estado queda en DEFERRED_MANUAL_ONLY tras la cancelación');
assertCondition($gateway->findOpenUsageWearOrder(10) === null, 'La máquina ya no tiene orden abierta');

echo "\n[5] Consola, KPIs y CSV\n";

$overview = $console->overview([], 'COORDINATOR', $now);
assertCondition($overview['kpis']['monitored_machines'] === 11, 'La consola agrega solo las máquinas con componentes activos');
$overviewCodes = array_column($overview['items'], 'machine_code');
assertCondition(!in_array('MAQ-012', $overviewCodes, true), 'La máquina con un estado obsoleto queda fuera del KPI y de la lista');
assertCondition($overview['kpis']['open_usage_wear_orders'] === 2, 'El KPI cuenta la orden en inspección y la manual pendiente');
assertCondition($overview['kpis']['warning_components'] > 0, 'El KPI de avisos cuenta componentes en alerta');

$waitFilter = $console->overview(['wear_alert_stage' => 'DEFERRED_WAIT_100'], 'COORDINATOR', $now);
assertCondition(
    $waitFilter['kpis']['monitored_machines'] === 1 && $waitFilter['kpis']['warning_components'] === 1,
    'DEFERRED_WAIT_100 cuenta como aviso en la consola'
);
assertCondition($overview['kpis']['critical_components'] > 0, 'El KPI crítico cuenta componentes en 100% o diferidos');

$criticalFilter = $console->overview(['wear_alert_stage' => 'CRITICAL_100'], 'COORDINATOR', $now);
assertCondition($criticalFilter['kpis']['monitored_machines'] >= 1, 'El filtro por etapa devuelve máquinas con componente crítico');
$zoneFilter = $console->overview(['zone_id' => 2], 'COORDINATOR', $now);
assertCondition($zoneFilter['kpis']['monitored_machines'] < $overview['kpis']['monitored_machines'], 'El filtro por zona reduce el conjunto');

$detail = $console->machineDetail(1, 'COORDINATOR', $now);
assertCondition($detail['machine_code'] === 'MAQ-001', 'La ficha devuelve la máquina solicitada');
assertCondition(count($detail['components']) === 3, 'La ficha incluye los tres componentes');
assertCondition($detail['history'] === [], 'La ficha incluye el historial inmutable de lecturas');

$csv = $console->exportCsv([], 20, 'COORDINATOR', 'Carla Coordinadora', $now);
assertCondition(str_starts_with($csv, "\xEF\xBB\xBF"), 'El CSV empieza con BOM UTF-8');
assertCondition(str_contains($csv, '"Máquina";"Sede";"Zona"'), 'El CSV usa cabecera y separador ;');
assertCondition(str_contains($csv, "'=SUM(A1:A2)"), 'Las celdas con fórmula se neutralizan');
assertCondition(str_contains($csv, 'MAQ-001'), 'El CSV incluye las filas de la consola');
assertCondition($auditRepo->findByEntity(AuditEvent::ENTITY_PREVENTIVE_ORDER, 0) !== [], 'La exportación CSV queda auditada');

echo "\n============================================================================\n";
echo " RESULTADO: {$assertions} aserciones superadas\n";
echo "============================================================================\n";

exit(0);
