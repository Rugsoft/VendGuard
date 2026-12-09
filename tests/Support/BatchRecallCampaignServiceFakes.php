<?php

declare(strict_types=1);

/**
 * Dobles en memoria de BatchRecallCampaignServiceTest (T-BRC-06).
 *
 * Solo existen en tests/: nunca se cargan desde rutas de producción.
 */

use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;
use VendGuard\Core\Domain\Model\Location;
use VendGuard\Core\Domain\Model\ProductCategory;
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

final class FakeCampaignRepository implements BatchRecallCampaignRepositoryInterface
{
    /** @var list<BatchRecallCampaign> */
    public array $campaigns = [];
    public ?FakeTargetRepository $targets = null;
    private int $nextId = 10;
    private int $sequence = 9000;

    public function reserveNextRecallCode(int $year): string
    {
        return sprintf('RET-%04d-%04d', $year, ++$this->sequence);
    }

    public function create(BatchRecallCampaign $campaign): BatchRecallCampaign
    {
        foreach ($this->campaigns as $existing) {
            if ($existing->getStatus()->isActive()
                && $existing->getProductId() === $campaign->getProductId()
                && $existing->getBatchCode() === $campaign->getBatchCode()) {
                throw BatchRecallConflictException::alreadyActive($campaign->getProductId(), $campaign->getBatchCode());
            }
        }

        $stored = $campaign->withId(++$this->nextId);
        $this->campaigns[] = $stored;

        return $stored;
    }

    public function findById(int $campaignId): ?BatchRecallCampaign
    {
        foreach ($this->campaigns as $campaign) {
            if ($campaign->getId() === $campaignId) {
                return $campaign;
            }
        }

        return null;
    }

    public function findByRecallCode(string $recallCode): ?BatchRecallCampaign
    {
        foreach ($this->campaigns as $campaign) {
            if ($campaign->getRecallCode() === strtoupper(trim($recallCode))) {
                return $campaign;
            }
        }

        return null;
    }

    public function findActiveByProductBatch(int $productId, string $batchCode): ?BatchRecallCampaign
    {
        foreach ($this->campaigns as $campaign) {
            if ($campaign->getStatus()->isActive()
                && $campaign->getProductId() === $productId
                && $campaign->getBatchCode() === strtoupper(trim($batchCode))) {
                return $campaign;
            }
        }

        return null;
    }

    public function findBlockingByProductBatch(int $productId, string $batchCode): ?BatchRecallCampaign
    {
        foreach (array_reverse($this->campaigns) as $campaign) {
            if (in_array($campaign->getStatus()->value, ['ACTIVE', 'CLOSED'], true)
                && $campaign->getProductId() === $productId
                && $campaign->getBatchCode() === strtoupper(trim($batchCode))) {
                return $campaign;
            }
        }

        return null;
    }

    public function listCampaigns(array $filters = [], int $limit = 50, int $offset = 0): array
    {
        $rows = [];
        foreach (array_reverse($this->campaigns) as $campaign) {
            $row = $campaign->toCoordinatorArray();
            $row['pending_machine_targets'] = $this->targets !== null
                ? count($this->targets->findPendingMachineTargetsByCampaign((int)$campaign->getId()))
                : 0;
            $row['pending_van_targets'] = $this->targets !== null
                ? count($this->targets->findPendingVanTargetsByCampaign((int)$campaign->getId()))
                : 0;
            $rows[] = $row;
        }

        return array_slice($rows, max(0, $offset), max(1, $limit));
    }

    public function countCampaigns(array $filters = []): int
    {
        return count($this->campaigns);
    }

    public function kpis(): array
    {
        $active = 0;
        foreach ($this->campaigns as $campaign) {
            if ($campaign->getStatus()->isActive()) {
                $active++;
            }
        }

        return [
            'active_campaigns' => $active,
            'quarantined_machines' => $this->targets !== null ? count($this->targets->machineTargets) : 0,
            'pending_van_targets' => $this->targets !== null ? count($this->targets->vanTargets) : 0,
            'total_estimated_loss_eur' => 0.0,
        ];
    }

    public function countPendingTargets(int $campaignId): int
    {
        if ($this->targets === null) {
            return 0;
        }

        return count($this->targets->findPendingMachineTargetsByCampaign($campaignId))
            + count($this->targets->findPendingVanTargetsByCampaign($campaignId));
    }

    public function countResolvedTargets(int $campaignId): int
    {
        if ($this->targets === null) {
            return 0;
        }

        $total = 0;
        foreach (array_merge($this->targets->machineTargets, $this->targets->vanTargets) as $target) {
            if ($target->getCampaignId() === $campaignId && $target->getStatus()->value === 'RESOLVED') {
                $total++;
            }
        }

        return $total;
    }

    public function updateStatus(BatchRecallCampaign $campaign): bool
    {
        foreach ($this->campaigns as $index => $stored) {
            if ($stored->getId() === $campaign->getId()) {
                if (!$stored->getStatus()->isActive()) {
                    return false;
                }
                $this->campaigns[$index] = $campaign;

                return true;
            }
        }

        return false;
    }
}

final class FakeTargetRepository implements BatchRecallTargetRepositoryInterface
{
    /** @var list<BatchRecallMachineTarget> */
    public array $machineTargets = [];
    /** @var list<BatchRecallVanTarget> */
    public array $vanTargets = [];
    private int $nextId = 100;

    public function insertMachineTarget(BatchRecallMachineTarget $target): BatchRecallMachineTarget
    {
        $stored = $target->withId(++$this->nextId);
        $this->machineTargets[] = $stored;

        return $stored;
    }

    public function insertVanTarget(BatchRecallVanTarget $target): BatchRecallVanTarget
    {
        $stored = $target->withId(++$this->nextId);
        $this->vanTargets[] = $stored;

        return $stored;
    }

    public function findMachineTargetById(int $targetId): ?BatchRecallMachineTarget
    {
        foreach ($this->machineTargets as $target) {
            if ($target->getId() === $targetId) {
                return $target;
            }
        }

        return null;
    }

    public function findVanTargetById(int $targetId): ?BatchRecallVanTarget
    {
        foreach ($this->vanTargets as $target) {
            if ($target->getId() === $targetId) {
                return $target;
            }
        }

        return null;
    }

    public function findMachineTargetsByCampaign(int $campaignId): array
    {
        return array_values(array_filter(
            $this->machineTargets,
            static fn (BatchRecallMachineTarget $target): bool => $target->getCampaignId() === $campaignId
        ));
    }

    public function findVanTargetsByCampaign(int $campaignId): array
    {
        return array_values(array_filter(
            $this->vanTargets,
            static fn (BatchRecallVanTarget $target): bool => $target->getCampaignId() === $campaignId
        ));
    }

    public function findPendingMachineTargetsByMachine(int $machineId): array
    {
        return array_values(array_filter(
            $this->machineTargets,
            static fn (BatchRecallMachineTarget $target): bool => $target->getMachineId() === $machineId
                && $target->getStatus() === BatchRecallMachineTargetStatus::PENDING
        ));
    }

    public function findPendingMachineTargetsByCampaign(int $campaignId): array
    {
        return array_values(array_filter(
            $this->machineTargets,
            static fn (BatchRecallMachineTarget $target): bool => $target->getCampaignId() === $campaignId
                && $target->getStatus() === BatchRecallMachineTargetStatus::PENDING
        ));
    }

    public function findPendingVanTargetsByCampaign(int $campaignId): array
    {
        return array_values(array_filter(
            $this->vanTargets,
            static fn (BatchRecallVanTarget $target): bool => $target->getCampaignId() === $campaignId
                && $target->getStatus() === BatchRecallVanTargetStatus::PENDING
        ));
    }

    public function findPendingVanTargetsByRestocker(int $restockerId): array
    {
        return array_values(array_filter(
            $this->vanTargets,
            static fn (BatchRecallVanTarget $target): bool => $target->getRestockerId() === $restockerId
                && $target->getStatus() === BatchRecallVanTargetStatus::PENDING
        ));
    }

    public function findMachineTargetsBySpoilageRecordId(int $spoilageRecordId): array
    {
        return array_values(array_filter(
            $this->machineTargets,
            static fn (BatchRecallMachineTarget $target): bool => $target->getSpoilageRecordId() === $spoilageRecordId
        ));
    }

    public function findPendingVanTargetsByOrderId(int $orderId): array
    {
        return array_values(array_filter(
            $this->vanTargets,
            static fn (BatchRecallVanTarget $target): bool => $target->getLoadingOrderId() === $orderId
                && $target->getStatus() === BatchRecallVanTargetStatus::PENDING
        ));
    }

    public function resolveMachineTarget(BatchRecallMachineTarget $target): bool
    {
        foreach ($this->machineTargets as $index => $stored) {
            if ($stored->getId() === $target->getId()) {
                $this->machineTargets[$index] = $target;

                return true;
            }
        }

        return false;
    }

    public function resolveVanTarget(BatchRecallVanTarget $target): bool
    {
        foreach ($this->vanTargets as $index => $stored) {
            if ($stored->getId() === $target->getId()) {
                $this->vanTargets[$index] = $target;

                return true;
            }
        }

        return false;
    }

    public function updateMachineTargetLoss(int $targetId, float $estimatedLossEur): bool
    {
        return true;
    }

    public function releaseByCampaign(int $campaignId): int
    {
        $released = 0;
        foreach ($this->machineTargets as $index => $target) {
            if ($target->getCampaignId() === $campaignId && $target->getStatus() === BatchRecallMachineTargetStatus::PENDING) {
                $this->machineTargets[$index] = $target->releaseOnCancel();
                $released++;
            }
        }
        foreach ($this->vanTargets as $index => $target) {
            if ($target->getCampaignId() === $campaignId && $target->getStatus() === BatchRecallVanTargetStatus::PENDING) {
                $this->vanTargets[$index] = $target->releaseOnCancel();
                $released++;
            }
        }

        return $released;
    }

    /** @var array<int, int> */
    public array $deactivatedItems = [];

    public function deactivateLoadingOrderItem(int $itemId): ?int
    {
        return $this->deactivatedItems[$itemId] ?? 60;
    }

    public function countActiveLoadingOrderItems(int $orderId): int
    {
        return 0;
    }
}

final class FakeGateway implements BatchRecallGatewayInterface
{
    /** @var array<string, list<array<string, mixed>>> */
    public array $radar = [];
    /** @var array<string, list<array<string, mixed>>> */
    public array $vanStocks = [];
    /** @var array<string, list<array<string, mixed>>> */
    public array $orderItems = [];
    /** @var array<int, string> */
    public array $machineStatuses = [];
    /** @var list<array{machine_id:int, status:string}> */
    public array $statusChanges = [];
    /** @var array<int, array<string, mixed>> */
    public array $machineContexts = [];
    /** @var array<int, int> */
    public array $coverage = [];
    /** @var array<int, bool> */
    public array $openL2Sat = [];
    /** @var array<int, list<array<string, mixed>>> */
    public array $priorEpisodes = [];
    /** @var array<int, array<string, mixed>> */
    public array $vanStockLocks = [];
    /** @var array<int, array<string, mixed>> */
    public array $orderLocks = [];
    /** @var array<int, list<string>> */
    public array $vacuumed = [];
    /** @var list<int> */
    public array $zeroedVanStocks = [];
    /** @var array<int, int> */
    public array $remainingActiveItems = [];
    /** @var list<array{order_id:int, user_id:int, reason:string, cancelled_at:string}> */
    public array $cancelledOrders = [];
    /** @var array<int, bool> */
    public array $cancelOrderResults = [];

    public function findRadarCandidates(int $productId, string $batchCode): array
    {
        return $this->radar[$batchCode] ?? [];
    }

    public function findVanStockCandidates(int $productId, string $batchCode): array
    {
        return $this->vanStocks[$batchCode] ?? [];
    }

    public function findLoadingOrderItemCandidates(int $productId, string $batchCode): array
    {
        return $this->orderItems[$batchCode] ?? [];
    }

    public function findMachineCoverage(int $machineId): ?int
    {
        return $this->coverage[$machineId] ?? null;
    }

    public function findMachineContext(int $machineId): ?array
    {
        return $this->machineContexts[$machineId] ?? null;
    }

    public function lockMachine(int $machineId): ?array
    {
        return $this->machineContexts[$machineId] ?? ['machine_id' => $machineId];
    }

    public function lockMachines(array $machineIds): array
    {
        return array_map(fn (int $id): array => $this->machineContexts[$id] ?? ['machine_id' => $id], $machineIds);
    }

    public function lockCampaign(int $campaignId): ?array
    {
        return ['id' => $campaignId];
    }

    public function lockVanStock(int $vanStockId): ?array
    {
        return $this->vanStockLocks[$vanStockId] ?? ['id' => $vanStockId];
    }

    public function lockLoadingOrder(int $orderId): ?array
    {
        return $this->orderLocks[$orderId] ?? ['id' => $orderId];
    }

    public function hasOpenL2SatIncident(int $machineId): bool
    {
        return $this->openL2Sat[$machineId] ?? false;
    }

    public function findPriorNonRecallQuarantineEpisodes(int $machineId): array
    {
        return $this->priorEpisodes[$machineId] ?? [];
    }

    public function setMachineSanitaryStatus(int $machineId, string $sanitaryStatus): bool
    {
        $this->machineStatuses[$machineId] = $sanitaryStatus;
        $this->statusChanges[] = ['machine_id' => $machineId, 'status' => $sanitaryStatus];

        return true;
    }

    public function vacuumSlots(int $machineId, array $slotCodes): int
    {
        $this->vacuumed[$machineId] = array_values($slotCodes);

        return count($slotCodes);
    }

    public function zeroVanStock(int $vanStockId): bool
    {
        $this->zeroedVanStocks[] = $vanStockId;

        return true;
    }

    public function countRemainingActiveOrderItems(int $orderId): int
    {
        return $this->remainingActiveItems[$orderId] ?? 0;
    }

    public function cancelLoadingOrder(int $orderId, int $userId, string $reason, string $cancelledAt): bool
    {
        $this->cancelledOrders[] = [
            'order_id' => $orderId,
            'user_id' => $userId,
            'reason' => $reason,
            'cancelled_at' => $cancelledAt,
        ];

        return $this->cancelOrderResults[$orderId] ?? true;
    }
}

final class FakeProductRepository implements VendingProductRepositoryInterface
{
    public function __construct(private readonly ?VendingProduct $product)
    {
    }

    public function create(VendingProduct $product): VendingProduct
    {
        return $product;
    }

    public function update(VendingProduct $product): bool
    {
        return true;
    }

    public function updateStatus(int $id, bool $isActive): bool
    {
        return true;
    }

    public function findById(int $id): ?VendingProduct
    {
        return $this->product !== null && $this->product->getId() === $id ? $this->product : null;
    }

    public function findBySku(string $sku): ?VendingProduct
    {
        return $this->product;
    }

    public function isSkuUsed(string $sku, ?int $excludeId = null): bool
    {
        return false;
    }

    public function findAll(?string $search = null, ?ProductCategory $category = null, ?bool $isActive = null): array
    {
        return $this->product !== null ? [$this->product] : [];
    }

    public function countActiveSlots(int $productId): int
    {
        return 0;
    }

    public function findMachineAssignments(int $productId, bool $onlyActive = true): array
    {
        return [];
    }
}

final class FakeUserRepository implements UserRepositoryInterface
{
    /** @param array<int, User> $users */
    public function __construct(private readonly array $users)
    {
    }

    public function findByEmail(string $email, bool $onlyActive = true, bool $allowDeleted = false): ?User
    {
        foreach ($this->users as $user) {
            if ($user->getEmail() === strtolower(trim($email))) {
                return $user;
            }
        }

        return null;
    }

    public function findById(int $id, bool $onlyActive = true, bool $allowDeleted = false): ?User
    {
        return $this->users[$id] ?? null;
    }

    public function findAllTechnicians(bool $onlyActive = true): array
    {
        return [];
    }

    public function create(array $data): User
    {
        throw new RuntimeException('No usado en la prueba.');
    }

    public function update(int $id, array $data): bool
    {
        return false;
    }

    public function updatePassword(int $id, string $newPassword): bool
    {
        return false;
    }

    public function resetPassword(int $id, string $newPassword): bool
    {
        return false;
    }

    public function softDelete(int $id): bool
    {
        return false;
    }

    public function restore(int $id): bool
    {
        return false;
    }

    public function findAll(array $filters = []): array
    {
        return [];
    }

    public function countActiveByRole(UserRole|string $role): int
    {
        return 0;
    }

    public function countActiveAssignedIncidents(int $userId): int
    {
        return 0;
    }

    public function countPendingIncidents(int $technicianId): int
    {
        return 0;
    }
}

final class FakeLocationRepository implements LocationRepositoryInterface
{
    /** @param array<int, Location> $locations */
    public function __construct(private readonly array $locations)
    {
    }

    public function findBySiteCode(string $siteCode): ?Location
    {
        foreach ($this->locations as $location) {
            if ($location->getSiteCode() === strtoupper(trim($siteCode))) {
                return $location;
            }
        }

        return null;
    }

    public function findById(int $id): ?Location
    {
        return $this->locations[$id] ?? null;
    }

    public function findAllActive(): array
    {
        return array_values($this->locations);
    }

    public function findAll(string $status = 'all', ?string $search = null): array
    {
        return [];
    }

    public function create(array $data): Location
    {
        throw new RuntimeException('No usado en la prueba.');
    }

    public function update(int $id, array $data): bool
    {
        return false;
    }

    public function softDelete(int $id): bool
    {
        return false;
    }

    public function restore(int $id): bool
    {
        return false;
    }

    public function updateContactPhone(int $id, string $contactPhone): bool
    {
        return false;
    }

    public function countActiveMachines(int $locationId): int
    {
        return 0;
    }
}

final class FakeTransactionManager implements TransactionManagerInterface
{
    public int $runs = 0;

    public function runInTransaction(callable $operation): mixed
    {
        $this->runs++;

        return $operation();
    }
}

final class FakeNotificationEnqueuer implements BatchRecallNotificationEnqueuerInterface
{
    /** @var list<array{campaign:BatchRecallCampaign, restockers:array, sites:array, payload:array}> */
    public array $calls = [];

    public function enqueueBatchRecallActivated(
        BatchRecallCampaign $campaign,
        array $restockers,
        array $sites,
        array $payload
    ): int {
        $this->calls[] = [
            'campaign' => $campaign,
            'restockers' => $restockers,
            'sites' => $sites,
            'payload' => $payload,
        ];

        return count($sites) + 1;
    }
}

final class FakeAuditRepository implements AuditLogRepositoryInterface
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
        return array_slice($this->events, max(0, $offset), max(1, $limit));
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
