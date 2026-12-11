<?php

declare(strict_types=1);

/**
 * UsageWearReadingAndRuleServiceTest
 *
 * Suite unitaria de los servicios de aplicación del Módulo 40 (T-UWM-07):
 * `WearComponentRuleService` y `MachineUsageReadingService`.
 *
 * Certifica:
 * 1. CRUD de reglas exclusivo de Coordinación, con duplicado activo, repuesto
 *    activo, normalización M28, inicialización base y reevaluación inmediata.
 * 2. Ingesta manual con perímetro, guarda sanitaria, deriva temporal,
 *    retroceso con reseteo, fuera de orden e idempotencia Offline M24.
 * 3. Ingesta `.dex` con `RESET_FALLBACK` y `UNAVAILABLE`, y replay por
 *    `dex_audit_id`.
 * 4. Respaldo M34 solo cuando existe lectura exacta, hay visita previa y el
 *    consumo es positivo; sin doble conteo.
 * 5. Anulación `VOIDED` exclusiva de Coordinación y de lecturas manuales, con
 *    descuento del delta y reposición del ancla exacta.
 * 6. Reintento acotado ante colisión transitoria `23505` del `reading_code`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 */

require_once __DIR__ . '/../../src/autoload.php';

use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\MachineUsageReadingService;
use VendGuard\Application\Service\WearComponentRuleService;
use VendGuard\Core\Domain\Enum\UsageReadingDeltaSource;
use VendGuard\Core\Domain\Enum\UsageReadingSource;
use VendGuard\Core\Domain\Enum\UsageReadingStatus;
use VendGuard\Core\Domain\Enum\WearResetSource;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineUsageReading;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Repository\AuditLogRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineComponentWearRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineUsageReadingRepositoryInterface;
use VendGuard\Core\Domain\Repository\TransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Domain\Repository\UsageWearMachineEvaluatorInterface;
use VendGuard\Core\Domain\Repository\UsageWearRuleRepositoryInterface;
use VendGuard\Core\Service\UsageCycleDeltaCalculator;
use VendGuard\Core\Service\UsageWearValidator;

echo "============================================================================\n";
echo " VendGuard: Reglas y Lecturas de Desgaste (T-UWM-07)\n";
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
            ? (string)$exception->getErrorCode()
            : (string)$exception->getCode();
        assertCondition($code === $expectedCode, $message . " [{$code}]");

        return;
    }

    assertCondition(false, $message . ' [sin excepción]');
}

final class InMemoryUsageWearRuleRepository implements UsageWearRuleRepositoryInterface
{
    /** @var array<int, MachineWearComponentRule> */
    public array $rules = [];

    private int $nextId = 1;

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
        $key = MachineWearComponentRule::normalizeModelKey($machineModelKey);

        return array_values(array_filter(
            $this->rules,
            static fn (MachineWearComponentRule $rule): bool =>
                $rule->isActive() && $rule->getMachineModelKey() === $key
        ));
    }

    public function findActiveByModelAndComponent(string $machineModelKey, string $componentCode): ?MachineWearComponentRule
    {
        foreach ($this->findActiveByModelKey($machineModelKey) as $rule) {
            if ($rule->getComponentCode() === strtoupper(trim($componentCode))) {
                return $rule;
            }
        }

        return null;
    }

    public function existsActiveDuplicate(string $machineModelKey, string $componentCode, ?int $excludeId = null): bool
    {
        $rule = $this->findActiveByModelAndComponent($machineModelKey, $componentCode);

        return $rule !== null && $rule->getId() !== $excludeId;
    }

    public function findAll(array $filters = []): array
    {
        $items = array_values($this->rules);
        if (isset($filters['model_key'])) {
            $key = MachineWearComponentRule::normalizeModelKey((string)$filters['model_key']);
            $items = array_values(array_filter(
                $items,
                static fn (MachineWearComponentRule $rule): bool => $rule->getMachineModelKey() === $key
            ));
        }
        if (array_key_exists('is_active', $filters) && $filters['is_active'] !== null) {
            $items = array_values(array_filter(
                $items,
                static fn (MachineWearComponentRule $rule): bool => $rule->isActive() === (bool)$filters['is_active']
            ));
        }

        return $items;
    }

    public function countAll(array $filters = []): int
    {
        return count($this->findAll($filters));
    }

    public function create(MachineWearComponentRule $rule): MachineWearComponentRule
    {
        if ($this->existsActiveDuplicate($rule->getMachineModelKey(), $rule->getComponentCode())) {
            throw UsageWearConflictException::duplicateRule(
                $rule->getMachineModelKey(),
                $rule->getComponentCode()
            );
        }

        $created = $rule->withId($this->nextId++);
        $this->rules[$created->getId()] = $created;

        return $created;
    }

    public function update(MachineWearComponentRule $rule): MachineWearComponentRule
    {
        $id = (int)$rule->getId();
        if ($rule->isActive()
            && $this->existsActiveDuplicate($rule->getMachineModelKey(), $rule->getComponentCode(), $id)) {
            throw UsageWearConflictException::duplicateRule(
                $rule->getMachineModelKey(),
                $rule->getComponentCode()
            );
        }

        $this->rules[$id] = $rule;

        return $rule;
    }

    public function deactivate(int $id, ?int $updatedBy, string $deletedAt): bool
    {
        $rule = $this->rules[$id] ?? null;
        if ($rule === null || !$rule->isActive()) {
            return false;
        }

        $this->rules[$id] = $this->copy($rule, false, $deletedAt, $updatedBy);

        return true;
    }

    public function activate(int $id, ?int $updatedBy = null): bool
    {
        $rule = $this->rules[$id] ?? null;
        if ($rule === null || $rule->isActive()) {
            return false;
        }
        if ($this->existsActiveDuplicate($rule->getMachineModelKey(), $rule->getComponentCode())) {
            throw UsageWearConflictException::duplicateRule(
                $rule->getMachineModelKey(),
                $rule->getComponentCode()
            );
        }

        $this->rules[$id] = $this->copy($rule, true, null, $updatedBy);

        return true;
    }

    private function copy(
        MachineWearComponentRule $rule,
        bool $active,
        ?string $deletedAt,
        ?int $updatedBy
    ): MachineWearComponentRule {
        return new MachineWearComponentRule(
            $rule->getId(),
            $rule->getMachineModel(),
            $rule->getComponentCode(),
            $rule->getComponentName(),
            $rule->getCycleLimit(),
            $rule->getWarningThresholdPct(),
            $rule->getMaxIntervalDays(),
            $rule->getSparePartId(),
            $rule->getNotes(),
            $active,
            $rule->getCreatedBy(),
            $updatedBy ?? $rule->getUpdatedBy(),
            $rule->getCreatedAt(),
            (new DateTimeImmutable('now'))->format('Y-m-d H:i:sP'),
            $deletedAt
        );
    }
}

final class InMemoryMachineComponentWearRepository implements MachineComponentWearRepositoryInterface
{
    /** @var array<string, MachineComponentWearState> */
    public array $states = [];

    /** @var array<int, string> */
    public array $machineModels = [];

    private int $nextId = 1;

    public function __construct(private InMemoryUsageWearRuleRepository $rules)
    {
    }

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
        return $this->states[$machineId . ':' . $ruleId] ?? null;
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
        return array_values(array_filter(
            $this->findByMachine($machineId),
            fn (MachineComponentWearState $state): bool => $this->isActiveForMachine($state)
        ));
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
        return array_values(array_filter(
            $this->findByMachine($machineId),
            fn (MachineComponentWearState $state): bool => !$this->isActiveForMachine($state)
        ));
    }

    public function create(MachineComponentWearState $state): MachineComponentWearState
    {
        $created = $state->withId($this->nextId++);
        $this->states[$created->getMachineId() . ':' . $created->getRuleId()] = $created;

        return $created;
    }

    public function update(MachineComponentWearState $state): bool
    {
        $this->states[$state->getMachineId() . ':' . $state->getRuleId()] = $state;

        return true;
    }

    public function ensureBaselineForMachine(int $machineId): array
    {
        $modelKey = MachineWearComponentRule::normalizeModelKey($this->machineModels[$machineId] ?? '');
        foreach ($this->rules->findActiveByModelKey($modelKey) as $rule) {
            if ($this->findByMachineAndRule($machineId, (int)$rule->getId()) !== null) {
                continue;
            }

            $this->create(new MachineComponentWearState(
                null,
                $machineId,
                (int)$rule->getId(),
                '2026-01-01 00:00:00+00:00',
                0,
                0,
                false,
                null,
                null,
                null,
                null,
                WearResetSource::INITIAL_BASELINE
            ));
        }

        return $this->findByMachine($machineId);
    }

    private function isActiveForMachine(MachineComponentWearState $state): bool
    {
        $rule = $this->rules->findById($state->getRuleId());
        if ($rule === null || !$rule->isActive()) {
            return false;
        }

        $modelKey = MachineWearComponentRule::normalizeModelKey($this->machineModels[$state->getMachineId()] ?? '');

        return $modelKey === $rule->getMachineModelKey();
    }
}

final class InMemoryUsageWearGateway implements UsageWearGatewayInterface
{
    /** @var array<int, array<string, mixed>> */
    public array $machines = [];

    /** @var array<string, array<string, mixed>> */
    public array $perimeters = [];

    /** @var array<int, array<string, mixed>> */
    public array $spareParts = [];

    /** @var array<int, array<string, mixed>> */
    public array $dexAudits = [];

    /** @var array<int, array<string, mixed>> */
    public array $visits = [];

    /** @var array<int, array<string, mixed>> */
    public array $cashCollections = [];

    /** @var array<int, array<string, mixed>> */
    public array $incidents = [];

    /** @var array<int, bool> */
    public array $previousVisits = [];

    /** @var array<int, bool> */
    public array $exactReadingVisits = [];

    public int $lockCalls = 0;

    public function lockMachine(int $machineId): ?array
    {
        $this->lockCalls++;

        return $this->machines[$machineId] ?? null;
    }

    public function findActorPerimeter(int $userId, int $machineId): ?array
    {
        return $this->perimeters[$userId . ':' . $machineId] ?? null;
    }

    public function findDexAuditState(int $dexAuditId): ?array
    {
        return $this->dexAudits[$dexAuditId] ?? null;
    }

    public function findRestockVisitState(int $restockVisitId): ?array
    {
        return $this->visits[$restockVisitId] ?? null;
    }

    public function lockReadingLinkTargets(
        int $machineId,
        ?int $restockVisitId,
        ?int $cashCollectionId,
        ?int $incidentId
    ): array {
        $visit = $restockVisitId !== null ? ($this->visits[$restockVisitId] ?? null) : null;
        if ($visit !== null && (int)($visit['machine_id'] ?? 0) !== $machineId) {
            $visit = null;
        }

        $collection = $cashCollectionId !== null ? ($this->cashCollections[$cashCollectionId] ?? null) : null;
        if ($collection !== null && (int)($collection['machine_id'] ?? 0) !== $machineId) {
            $collection = null;
        }

        $incident = $incidentId !== null ? ($this->incidents[$incidentId] ?? null) : null;
        if ($incident !== null && (int)($incident['machine_id'] ?? 0) !== $machineId) {
            $incident = null;
        }

        return [
            'restock_visit' => $visit,
            'cash_collection' => $collection,
            'incident' => $incident,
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
        $key = MachineWearComponentRule::normalizeModelKey($machineModelKey);
        $ids = [];
        foreach ($this->machines as $id => $machine) {
            if ((bool)$machine['is_active']
                && $machine['deleted_at'] === null
                && MachineWearComponentRule::normalizeModelKey((string)$machine['machine_model']) === $key) {
                $ids[] = $id;
            }
        }

        return $ids;
    }

    public function hasPreviousCompletedRestockVisit(int $restockVisitId): bool
    {
        return $this->previousVisits[$restockVisitId] ?? false;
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
        return $this->exactReadingVisits[$restockVisitId] ?? false;
    }

    public function findActiveUsageWearOrder(int $machineId): ?PreventiveOrder
    {
        return null;
    }

    public function findOpenUsageWearOrder(int $machineId): ?PreventiveOrder
    {
        return null;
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
        return 0;
    }

    public function completeUsageWearOrder(int $orderId, ?int $linkedIncidentId = null, ?string $notes = null): bool
    {
        return false;
    }

    public function cancelUsageWearOrder(int $orderId, string $reason): bool
    {
        return false;
    }

    public function cancelUsageWearOrderForTransfer(int $orderId, string $reason): bool
    {
        return false;
    }
}

final class RecordingWearEvaluator implements UsageWearMachineEvaluatorInterface
{
    /** @var list<int> */
    public array $machineCalls = [];

    public function evaluateMachine(int $machineId, ?DateTimeImmutable $now = null): array
    {
        $this->machineCalls[] = $machineId;

        return ['action' => 'NONE'];
    }

    public function evaluateAll(?DateTimeImmutable $now = null): array
    {
        return ['evaluated' => 0, 'created' => 0, 'appended' => 0, 'skipped' => 0, 'errors' => []];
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
            static fn (AuditEvent $event): bool =>
                $event->getEntityType() === $entityType && $event->getEntityId() === $entityId
        ));
    }
}

final class ImmediateTransactionManager implements TransactionManagerInterface
{
    public function runInTransaction(callable $operation): mixed
    {
        return $operation();
    }
}

final class InMemoryMachineUsageReadingRepository implements MachineUsageReadingRepositoryInterface
{
    /** @var array<int, MachineUsageReading> */
    public array $readings = [];

    /** @var array<string, MachineUsageReading> */
    public array $ghostCodes = [];

    public int $collisionsRemaining = 0;

    public int $collisionAttempts = 0;

    private int $nextId = 1;

    private int $nextCode = 1;

    public function findById(int $id): ?MachineUsageReading
    {
        return $this->readings[$id] ?? null;
    }

    public function findByReadingCode(string $readingCode): ?MachineUsageReading
    {
        if (isset($this->ghostCodes[$readingCode])) {
            return $this->ghostCodes[$readingCode];
        }

        foreach ($this->readings as $reading) {
            if ($reading->getReadingCode() === $readingCode) {
                return $reading;
            }
        }

        return null;
    }

    public function findByClientMutationId(int $recordedBy, string $clientMutationId): ?MachineUsageReading
    {
        foreach ($this->readings as $reading) {
            if ($reading->getRecordedBy() === $recordedBy
                && $reading->getClientMutationId() === $clientMutationId) {
                return $reading;
            }
        }

        return null;
    }

    public function findByDexAuditId(int $dexAuditId): ?MachineUsageReading
    {
        foreach ($this->readings as $reading) {
            if ($reading->getDexAuditId() === $dexAuditId) {
                return $reading;
            }
        }

        return null;
    }

    public function findByRestockVisitId(int $restockVisitId): ?MachineUsageReading
    {
        foreach ($this->readings as $reading) {
            if ($reading->getRestockVisitId() === $restockVisitId) {
                return $reading;
            }
        }

        return null;
    }

    public function findLatestActiveByMachine(int $machineId): ?MachineUsageReading
    {
        return $this->latest($machineId, false);
    }

    public function findLatestActiveExactByMachine(int $machineId): ?MachineUsageReading
    {
        return $this->latest($machineId, true);
    }

    public function findHistoryByMachine(int $machineId, array $filters = []): array
    {
        $items = array_values(array_filter(
            $this->readings,
            static function (MachineUsageReading $reading) use ($machineId, $filters): bool {
                if ($reading->getMachineId() !== $machineId) {
                    return false;
                }
                if (isset($filters['status']) && $reading->getStatus()->value !== $filters['status']) {
                    return false;
                }
                if (isset($filters['from'])
                    && strtotime($reading->getCapturedAt()) < strtotime((string)$filters['from'])) {
                    return false;
                }
                if (isset($filters['to'])
                    && strtotime($reading->getCapturedAt()) > strtotime((string)$filters['to'])) {
                    return false;
                }

                return true;
            }
        ));

        usort(
            $items,
            static fn (MachineUsageReading $left, MachineUsageReading $right): int =>
                strtotime($right->getCapturedAt()) <=> strtotime($left->getCapturedAt())
                ?: ($right->getId() ?? 0) <=> ($left->getId() ?? 0)
        );

        if (isset($filters['limit'])) {
            $items = array_slice($items, (int)($filters['offset'] ?? 0), (int)$filters['limit']);
        }

        return $items;
    }

    public function countHistoryByMachine(int $machineId, array $filters = []): int
    {
        return count($this->findHistoryByMachine($machineId, $filters));
    }

    public function create(MachineUsageReading $reading): MachineUsageReading
    {
        if ($this->collisionsRemaining > 0) {
            $this->collisionsRemaining--;
            $this->collisionAttempts++;
            $this->ghostCodes[$reading->getReadingCode()] = $reading->withId(900000 + $this->collisionAttempts);

            $exception = new PDOException('duplicate key value violates unique constraint', 23505);
            throw $exception;
        }

        $created = $reading->withId($this->nextId++);
        $this->readings[$created->getId()] = $created;

        return $created;
    }

    public function void(MachineUsageReading $reading): bool
    {
        $id = (int)$reading->getId();
        $current = $this->readings[$id] ?? null;
        if ($current === null || !$current->isActive() || !$current->isManual()) {
            return false;
        }

        $this->readings[$id] = $reading;

        return true;
    }

    public function nextReadingCode(int $year): string
    {
        return sprintf('USR-%04d-%04d', $year, $this->nextCode++);
    }

    public function isSourceDexVoided(int $readingId): bool
    {
        return false;
    }

    private function latest(int $machineId, bool $exactOnly): ?MachineUsageReading
    {
        $candidates = array_values(array_filter(
            $this->readings,
            static function (MachineUsageReading $reading) use ($machineId, $exactOnly): bool {
                if ($reading->getMachineId() !== $machineId
                    || !$reading->isActive()
                    || $reading->isOutOfOrder()) {
                    return false;
                }

                return !$exactOnly || !$reading->isEstimated();
            }
        ));

        usort(
            $candidates,
            static fn (MachineUsageReading $left, MachineUsageReading $right): int =>
                strtotime($right->getCapturedAt()) <=> strtotime($left->getCapturedAt())
                ?: ($right->getId() ?? 0) <=> ($left->getId() ?? 0)
        );

        return $candidates[0] ?? null;
    }
}

$rules = new InMemoryUsageWearRuleRepository();
$wear = new InMemoryMachineComponentWearRepository($rules);
$gateway = new InMemoryUsageWearGateway();
$auditRepo = new InMemoryAuditLogRepository();
$audit = new AuditLogger($auditRepo);
$transactions = new ImmediateTransactionManager();
$validator = new UsageWearValidator();
$calculator = new UsageCycleDeltaCalculator();

$gateway->machines = [
    1 => [
        'machine_id' => 1,
        'machine_code' => 'VEND-0001',
        'machine_model' => 'Necta Korinto',
        'machine_model_key' => 'necta korinto',
        'machine_type' => 'SNACK',
        'location_id' => 1,
        'zone_id' => 1,
        'sanitary_status' => 'OPERATIONAL',
        'is_active' => true,
        'deleted_at' => null,
        'has_open_thermal_breakdown' => false,
    ],
    2 => [
        'machine_id' => 2,
        'machine_code' => 'VEND-0002',
        'machine_model' => 'Necta  Korinto ',
        'machine_model_key' => 'necta korinto',
        'machine_type' => 'SNACK',
        'location_id' => 1,
        'zone_id' => 1,
        'sanitary_status' => 'OPERATIONAL',
        'is_active' => true,
        'deleted_at' => null,
        'has_open_thermal_breakdown' => false,
    ],
    3 => [
        'machine_id' => 3,
        'machine_code' => 'VEND-0003',
        'machine_model' => 'Saeco Cristallo',
        'machine_model_key' => 'saeco cristallo',
        'machine_type' => 'COFFEE',
        'location_id' => 1,
        'zone_id' => 1,
        'sanitary_status' => 'OPERATIONAL',
        'is_active' => true,
        'deleted_at' => null,
        'has_open_thermal_breakdown' => false,
    ],
    4 => [
        'machine_id' => 4,
        'machine_code' => 'VEND-0004',
        'machine_model' => 'Saeco Cristallo',
        'machine_model_key' => 'saeco cristallo',
        'machine_type' => 'COFFEE',
        'location_id' => 1,
        'zone_id' => 1,
        'sanitary_status' => 'OPERATIONAL',
        'is_active' => true,
        'deleted_at' => null,
        'has_open_thermal_breakdown' => false,
    ],
];

$wear->machineModels = [
    1 => 'Necta Korinto',
    2 => 'Necta Korinto',
    3 => 'Saeco Cristallo',
    4 => 'Saeco Cristallo',
];
$gateway->spareParts = [
    500 => ['id' => 500, 'part_code' => 'SP-500', 'name' => 'Unidad de infusión', 'is_active' => true],
];

$gateway->perimeters = [
    '20:1' => [
        'actor_id' => 20, 'actor_name' => 'Carla Coordinadora', 'actor_role' => 'COORDINATOR',
        'actor_is_active' => true, 'is_covered_restocker' => true, 'is_covered_technician' => true,
        'has_open_thermal_breakdown' => false,
    ],
    '20:2' => [
        'actor_id' => 20, 'actor_name' => 'Carla Coordinadora', 'actor_role' => 'COORDINATOR',
        'actor_is_active' => true, 'is_covered_restocker' => true, 'is_covered_technician' => true,
        'has_open_thermal_breakdown' => false,
    ],
    '10:1' => [
        'actor_id' => 10, 'actor_name' => 'Toni Técnico', 'actor_role' => 'TECHNICIAN',
        'actor_is_active' => true, 'is_covered_restocker' => false, 'is_covered_technician' => true,
        'has_open_thermal_breakdown' => false,
    ],
    '12:2' => [
        'actor_id' => 12, 'actor_name' => 'Tina Técnica', 'actor_role' => 'TECHNICIAN',
        'actor_is_active' => true, 'is_covered_restocker' => false, 'is_covered_technician' => false,
        'has_open_thermal_breakdown' => false,
    ],
    '11:2' => [
        'actor_id' => 11, 'actor_name' => 'Rita Reponedora', 'actor_role' => 'RESTOCKER',
        'actor_is_active' => true, 'is_covered_restocker' => true, 'is_covered_technician' => false,
        'has_open_thermal_breakdown' => false,
    ],
    '11:4' => [
        'actor_id' => 11, 'actor_name' => 'Rita Reponedora', 'actor_role' => 'RESTOCKER',
        'actor_is_active' => true, 'is_covered_restocker' => true, 'is_covered_technician' => false,
        'has_open_thermal_breakdown' => false,
    ],
];

$reevaluated = [];
$ruleService = new WearComponentRuleService(
    $rules,
    $wear,
    $gateway,
    $validator,
    $audit,
    $transactions,
    function (int $machineId) use (&$reevaluated): void {
        $reevaluated[] = $machineId;
    }
);

$readingRepo = new InMemoryMachineUsageReadingRepository();
$wearEvaluator = new RecordingWearEvaluator();
$readingService = new MachineUsageReadingService(
    $readingRepo,
    $wear,
    $gateway,
    $validator,
    $calculator,
    $audit,
    $transactions,
    $wearEvaluator
);

function auditCount(InMemoryAuditLogRepository $repo, string $action): int
{
    return count(array_filter(
        $repo->events,
        static fn (AuditEvent $event): bool => $event->getAction() === $action
    ));
}

echo "--- 1. Catálogo de reglas: RBAC, validación y duplicado ---\n";

assertThrows(
    fn () => $ruleService->createRule(
        [
            'machine_model' => 'Necta Korinto',
            'component_code' => 'BREW_UNIT',
            'component_name' => 'Unidad de infusión',
            'cycle_limit' => 1000,
        ],
        10,
        'TECHNICIAN',
        'Toni Técnico'
    ),
    'COORDINATOR_ROLE_REQUIRED',
    'Un Técnico no puede crear reglas'
);

assertThrows(
    fn () => $ruleService->createRule(
        [
            'machine_model' => 'Necta Korinto',
            'component_code' => 'BREW_UNIT',
            'component_name' => 'Unidad de infusión',
            'cycle_limit' => 0,
        ],
        20,
        'COORDINATOR',
        'Carla Coordinadora'
    ),
    'INVALID_WEAR_RULE',
    'cycle_limit fuera de rango se rechaza con 422'
);

assertThrows(
    fn () => $ruleService->createRule(
        [
            'machine_model' => 'Necta Korinto',
            'component_code' => 'BREW_UNIT',
            'component_name' => 'Unidad de infusión',
            'cycle_limit' => 1000,
            'spare_part_id' => 501,
        ],
        20,
        'COORDINATOR',
        'Carla Coordinadora'
    ),
    'INVALID_SPARE_PART',
    'Un repuesto inactivo se rechaza con 422'
);

$createdRule = $ruleService->createRule(
    [
        'machine_model' => '  Necta   Korinto ',
        'component_code' => 'brew_unit',
        'component_name' => 'Unidad de infusión',
        'cycle_limit' => 1000,
        'warning_threshold_pct' => 90,
        'max_interval_days' => 365,
        'spare_part_id' => 500,
        'notes' => 'Regla base de fábrica',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);

assertCondition($createdRule['rule']->getId() === 1, 'La regla se persiste con identificador');
assertCondition($createdRule['rule']->getMachineModelKey() === 'necta korinto', 'El modelo se normaliza como M28');
assertCondition($createdRule['rule']->getComponentCode() === 'BREW_UNIT', 'El componente se normaliza a mayúsculas');
assertCondition($createdRule['affected_machine_ids'] === [1, 2], 'La regla activa afecta a las dos máquinas del modelo');
assertCondition($createdRule['initialized_states'] === 2, 'Se crean dos estados base INITIAL_BASELINE');
assertCondition(count($wear->findByMachine(1)) === 1, 'La máquina 1 recibe su estado base');
assertCondition(count($wear->findByMachine(2)) === 1, 'La máquina 2 recibe su estado base');
assertCondition($reevaluated === [1, 2], 'La reevaluación inmediata visita ambas máquinas');
assertCondition(auditCount($auditRepo, 'WEAR_RULE_CREATED') === 1, 'El alta queda auditada');

assertThrows(
    fn () => $ruleService->createRule(
        [
            'machine_model' => 'Necta Korinto',
            'component_code' => 'BREW_UNIT',
            'component_name' => 'Unidad de infusión bis',
            'cycle_limit' => 1200,
        ],
        20,
        'COORDINATOR',
        'Carla Coordinadora'
    ),
    'WEAR_RULE_ALREADY_EXISTS',
    'El duplicado activo de modelo/componente responde 409'
);

echo "\n--- 2. Edición, baja lógica y reactivación con auditoría ---\n";

$reevaluated = [];
$updated = $ruleService->updateRule(
    1,
    ['cycle_limit' => 800, 'warning_threshold_pct' => 80],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($updated['rule']->getCycleLimit() === 800, 'La edición actualiza el límite de ciclos');
assertCondition($updated['rule']->getWarningThresholdPct() === 80, 'La edición actualiza el umbral de aviso');
assertCondition($updated['initialized_states'] === 0, 'La edición no duplica los estados base existentes');
assertCondition($reevaluated === [1, 2], 'Editar una regla reevalúa de inmediato las máquinas del modelo');
assertCondition(auditCount($auditRepo, 'WEAR_RULE_UPDATED') === 1, 'La edición guarda antes/después en auditoría');
$lastAudit = $auditRepo->events[count($auditRepo->events) - 1];
assertCondition(($lastAudit->getPreviousState()['cycle_limit'] ?? null) === 1000, 'La auditoría conserva el valor anterior');
assertCondition(($lastAudit->getNewState()['cycle_limit'] ?? null) === 800, 'La auditoría conserva el valor nuevo');

assertThrows(
    fn () => $ruleService->updateRule(
        1,
        ['machine_model' => 'Saeco Cristallo'],
        20,
        'COORDINATOR',
        'Carla Coordinadora'
    ),
    'WEAR_RULE_IDENTITY_IMMUTABLE',
    'Cambiar el modelo de una regla activa responde 409 y no reasigna estados'
);
assertThrows(
    fn () => $ruleService->updateRule(
        1,
        ['component_code' => 'GRINDER'],
        20,
        'COORDINATOR',
        'Carla Coordinadora'
    ),
    'WEAR_RULE_IDENTITY_IMMUTABLE',
    'Cambiar el componente de una regla activa responde 409'
);
$unchangedRule = $rules->findById(1);
assertCondition(
    $unchangedRule !== null
        && $unchangedRule->getMachineModelKey() === 'necta korinto'
        && $unchangedRule->getComponentCode() === 'BREW_UNIT'
        && $unchangedRule->getCycleLimit() === 800,
    'La regla conserva identidad y configuración tras los intentos rechazados'
);
assertCondition(
    count($wear->findByMachine(3)) === 0,
    'El intento de cambio de modelo no inicializa estados en el modelo ajeno'
);

assertCondition(
    $ruleService->deactivateRule(1, 20, 'COORDINATOR', 'Carla Coordinadora', '2026-11-30 12:00:00+00:00'),
    'La baja lógica de la regla se persiste'
);
assertCondition(count($wear->findActiveForMachine(1)) === 0, 'Los estados de la regla inactiva quedan fuera de la evaluación');
assertCondition(count($wear->findObsoleteForMachine(1)) === 1, 'El estado histórico se conserva como obsoleto');
assertCondition(auditCount($auditRepo, 'WEAR_RULE_DEACTIVATED') === 1, 'La baja lógica queda auditada');

$reevaluated = [];
$reactivated = $ruleService->activateRule(1, 20, 'COORDINATOR', 'Carla Coordinadora');
assertCondition($reactivated['rule']->isActive(), 'La reactivación devuelve la regla activa');
assertCondition($reactivated['initialized_states'] === 0, 'La reactivación reutiliza el estado base existente');
assertCondition($reevaluated === [1, 2], 'La reactivación reevalúa las máquinas del modelo');
assertCondition(auditCount($auditRepo, 'WEAR_RULE_REACTIVATED') === 1, 'La reactivación queda auditada');

$list = $ruleService->listRules(['model_key' => 'necta korinto'], 'COORDINATOR');
assertCondition($list['total'] === 1, 'El listado administrativo filtra por modelo normalizado');

echo "\n--- 3. Lectura manual: perímetro, sanidad y deriva temporal ---\n";

$future = (new DateTimeImmutable('+2 days'))->format('Y-m-d H:i:sP');
assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 1,
            'counter_value' => 100,
            'captured_at' => $future,
        ],
        10,
        'TECHNICIAN',
        'Toni Técnico'
    ),
    'FUTURE_CAPTURED_AT_NOT_ALLOWED',
    'Una captura futura se rechaza con 422'
);

assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 2,
            'counter_value' => 100,
            'captured_at' => '2026-11-20 09:00:00+00:00',
        ],
        12,
        'TECHNICIAN',
        'Tina Técnica'
    ),
    'MACHINE_OUTSIDE_TECHNICIAN_SCOPE',
    'Un Técnico fuera de su perímetro recibe 403'
);

$gateway->machines[2]['sanitary_status'] = 'QUARANTINE';
assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 2,
            'counter_value' => 100,
            'captured_at' => '2026-11-20 09:00:00+00:00',
        ],
        11,
        'RESTOCKER',
        'Rita Reponedora'
    ),
    'SANITARY_USAGE_READING_BLOCKED',
    'Un Reponedor no puede leer una máquina en cuarentena'
);
$gateway->machines[2]['sanitary_status'] = 'OPERATIONAL';

$baselineReading = $readingService->recordManualReading(
    [
        'machine_id' => 1,
        'counter_value' => 1000,
        'captured_at' => '2026-11-20 10:00:00+00:00',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($baselineReading['reading']->getDeltaSource() === UsageReadingDeltaSource::INITIAL_BASELINE, 'La primera lectura es INITIAL_BASELINE');
assertCondition($baselineReading['reading']->getDeltaCycles() === 0, 'La primera lectura no inventa ciclos');
assertCondition($baselineReading['state_updates'] === 1, 'La lectura inicial ancla el estado de la regla');
$state1 = $wear->findByMachineAndRule(1, 1);
assertCondition($state1 !== null && $state1->hasExactCycleSource(), 'El estado queda con fuente exacta');
assertCondition($state1 !== null && $state1->getExactCyclesSinceReset() === 0, 'El estado arranca en cero ciclos');
assertCondition(auditCount($auditRepo, 'USAGE_READING_RECORDED') === 1, 'La lectura manual queda auditada');

$secondReading = $readingService->recordManualReading(
    [
        'machine_id' => 1,
        'counter_value' => 1050,
        'captured_at' => '2026-11-20 11:00:00+00:00',
        'client_mutation_id' => 'm24-reading-0001',
    ],
    10,
    'TECHNICIAN',
    'Toni Técnico'
);
assertCondition($secondReading['reading']->getDeltaCycles() === 50, 'La segunda lectura calcula 50 ciclos');
assertCondition($secondReading['reading']->getDeltaSource() === UsageReadingDeltaSource::PREVIOUS_READING, 'La fuente del delta es la lectura previa');
$state1 = $wear->findByMachineAndRule(1, 1);
assertCondition($state1 !== null && $state1->getExactCyclesSinceReset() === 50, 'El estado acumula los 50 ciclos exactos');
assertCondition($wearEvaluator->machineCalls === [1], 'Toda lectura aplicada con delta positivo reevalúa el desgaste (RF-04.2)');

$replay = $readingService->recordManualReading(
    [
        'machine_id' => 1,
        'counter_value' => 1050,
        'captured_at' => '2026-11-20 11:00:00+00:00',
        'client_mutation_id' => 'm24-reading-0001',
    ],
    10,
    'TECHNICIAN',
    'Toni Técnico'
);
assertCondition($replay['idempotent_replay'] === true, 'El replay Offline devuelve idempotent_replay = true');
assertCondition($replay['reading']->getId() === $secondReading['reading']->getId(), 'El replay no duplica la lectura');
assertCondition($replay['state_updates'] === 0, 'El replay no vuelve a sumar ciclos al estado');

assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 2,
            'counter_value' => 100,
            'captured_at' => '2026-11-20 11:00:00+00:00',
            'client_mutation_id' => 'm24-reading-0001',
        ],
        10,
        'TECHNICIAN',
        'Toni Técnico'
    ),
    'CLIENT_MUTATION_ID_ALREADY_USED',
    'La misma mutación sobre otra máquina responde 409'
);

assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 1,
            'counter_value' => 40,
            'captured_at' => '2026-11-20 12:00:00+00:00',
        ],
        20,
        'COORDINATOR',
        'Carla Coordinadora'
    ),
    'COUNTER_REGRESSION_REQUIRES_RESET',
    'Un retroceso sin reseteo declarado responde 422'
);

$resetReading = $readingService->recordManualReading(
    [
        'machine_id' => 1,
        'counter_value' => 40,
        'captured_at' => '2026-11-20 12:00:00+00:00',
        'is_counter_reset' => true,
        'counter_reset_notes' => 'Reseteo del contador tras sustituir la placa de control',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($resetReading['reading']->getDeltaCycles() === 40, 'El reseteo usa el contador nuevo como delta');
assertCondition($resetReading['reading']->getDeltaSource() === UsageReadingDeltaSource::RESET_FALLBACK, 'El reseteo se marca RESET_FALLBACK');
assertCondition($resetReading['reading']->isCounterReset(), 'La lectura conserva is_counter_reset');
$state1 = $wear->findByMachineAndRule(1, 1);
assertCondition($state1 !== null && $state1->getExactCyclesSinceReset() === 90, 'El estado suma el delta del reseteo');

$beforeOutOfOrder = $state1?->getExactCyclesSinceReset();
$outOfOrder = $readingService->recordManualReading(
    [
        'machine_id' => 1,
        'counter_value' => 900,
        'captured_at' => '2026-11-20 09:30:00+00:00',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($outOfOrder['reading']->isOutOfOrder(), 'Una lectura atrasada se guarda out_of_order');
assertCondition($outOfOrder['reading']->getDeltaCycles() === 0, 'La lectura atrasada no aporta ciclos');
assertCondition($outOfOrder['state_updates'] === 0, 'La lectura atrasada no altera estados');
assertCondition($wear->findByMachineAndRule(1, 1)?->getExactCyclesSinceReset() === $beforeOutOfOrder, 'El estado permanece intacto tras la lectura atrasada');

$readingRepo->collisionsRemaining = 1;
$collisionReading = $readingService->recordManualReading(
    [
        'machine_id' => 1,
        'counter_value' => 1090,
        'captured_at' => '2026-11-20 13:00:00+00:00',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($readingRepo->collisionAttempts === 1, 'El servicio reintenta una colisión 23505 de código');
assertCondition($collisionReading['reading']->getId() > 0, 'La lectura se crea tras el reintento acotado');

$gateway->visits[910] = [
    'id' => 910, 'machine_id' => 4, 'restocker_id' => 11,
    'status' => 'COMPLETED', 'completed_at' => '2026-11-21 10:00:00+00:00',
];
$gateway->cashCollections[911] = [
    'id' => 911, 'machine_id' => 4, 'restocker_id' => 11, 'status' => 'SEALED_IN_ROUTE',
];
$gateway->incidents[912] = [
    'id' => 912, 'machine_id' => 4, 'assigned_technician_id' => 10,
    'category' => 'OPERATIONAL', 'status' => 'OPEN',
];

$linkedReading = $readingService->recordManualReading(
    [
        'machine_id' => 4,
        'counter_value' => 300,
        'captured_at' => '2026-11-21 10:00:00+00:00',
        'restock_visit_id' => 910,
        'cash_collection_id' => 911,
        'incident_id' => 912,
    ],
    11,
    'RESTOCKER',
    'Rita Reponedora'
);
assertCondition($linkedReading['reading']->getRestockVisitId() === 910, 'La lectura manual conserva la visita propia');
assertCondition($linkedReading['reading']->getCashCollectionId() === 911, 'La lectura manual conserva la recaudación propia');
assertCondition($linkedReading['reading']->getIncidentId() === 912, 'La lectura manual conserva la incidencia de la máquina');

$gateway->visits[913] = [
    'id' => 913, 'machine_id' => 1, 'restocker_id' => 11,
    'status' => 'COMPLETED', 'completed_at' => '2026-11-21 10:00:00+00:00',
];
assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 4,
            'counter_value' => 310,
            'captured_at' => '2026-11-21 11:00:00+00:00',
            'restock_visit_id' => 913,
        ],
        11,
        'RESTOCKER',
        'Rita Reponedora'
    ),
    'INVALID_USAGE_READING',
    'Una visita de otra máquina no se enlaza a la lectura manual'
);

$gateway->visits[914] = [
    'id' => 914, 'machine_id' => 4, 'restocker_id' => 99,
    'status' => 'COMPLETED', 'completed_at' => '2026-11-21 10:00:00+00:00',
];
assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 4,
            'counter_value' => 320,
            'captured_at' => '2026-11-21 12:00:00+00:00',
            'restock_visit_id' => 914,
        ],
        11,
        'RESTOCKER',
        'Rita Reponedora'
    ),
    'WEAR_ACCESS_FORBIDDEN',
    'Un Reponedor no enlaza la visita de otro Reponedor'
);

$gateway->cashCollections[915] = [
    'id' => 915, 'machine_id' => 4, 'restocker_id' => 99, 'status' => 'SEALED_IN_ROUTE',
];
assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 4,
            'counter_value' => 330,
            'captured_at' => '2026-11-21 13:00:00+00:00',
            'cash_collection_id' => 915,
        ],
        11,
        'RESTOCKER',
        'Rita Reponedora'
    ),
    'WEAR_ACCESS_FORBIDDEN',
    'Un Reponedor no enlaza la recaudación de otro Reponedor'
);

$gateway->cashCollections[916] = [
    'id' => 916, 'machine_id' => 1, 'restocker_id' => 11, 'status' => 'SEALED_IN_ROUTE',
];
assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 4,
            'counter_value' => 340,
            'captured_at' => '2026-11-21 14:00:00+00:00',
            'cash_collection_id' => 916,
        ],
        11,
        'RESTOCKER',
        'Rita Reponedora'
    ),
    'INVALID_USAGE_READING',
    'Una recaudación de otra máquina no se enlaza a la lectura manual'
);

$gateway->incidents[917] = [
    'id' => 917, 'machine_id' => 1, 'assigned_technician_id' => 10,
    'category' => 'OPERATIONAL', 'status' => 'OPEN',
];
assertThrows(
    fn () => $readingService->recordManualReading(
        [
            'machine_id' => 4,
            'counter_value' => 350,
            'captured_at' => '2026-11-21 15:00:00+00:00',
            'incident_id' => 917,
        ],
        11,
        'RESTOCKER',
        'Rita Reponedora'
    ),
    'INVALID_USAGE_READING',
    'Una incidencia de otra máquina no se enlaza a la lectura manual'
);

$gateway->machines[5] = [
    'machine_id' => 5,
    'machine_code' => 'VEND-0005',
    'machine_model' => 'Necta Korinto',
    'machine_model_key' => 'necta korinto',
    'machine_type' => 'SNACK',
    'location_id' => 1,
    'zone_id' => 1,
    'sanitary_status' => 'OPERATIONAL',
    'is_active' => true,
    'deleted_at' => null,
    'has_open_thermal_breakdown' => false,
];
$wear->machineModels[5] = 'Necta Korinto';
$gateway->perimeters['20:5'] = [
    'actor_id' => 20, 'actor_name' => 'Carla Coordinadora', 'actor_role' => 'COORDINATOR',
    'actor_is_active' => true, 'is_covered_restocker' => true, 'is_covered_technician' => true,
    'has_open_thermal_breakdown' => false,
];

$readingService->recordManualReading(
    [
        'machine_id' => 5,
        'counter_value' => 500,
        'captured_at' => '2026-11-21 12:00:00+00:00',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
$readingService->recordManualReading(
    [
        'machine_id' => 5,
        'counter_value' => 600,
        'captured_at' => '2026-11-21 13:00:00+00:00',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($wear->findByMachineAndRule(5, 1)?->getExactCyclesSinceReset() === 100, 'La lectura previa al reseteo acumula 100 ciclos');

$stateBeforeReset = $wear->findByMachineAndRule(5, 1);
$wear->update(new MachineComponentWearState(
    $stateBeforeReset?->getId(),
    5,
    1,
    '2026-11-21 14:00:00+00:00',
    0,
    0,
    false,
    null,
    null,
    $stateBeforeReset?->getLastReadingId(),
    $stateBeforeReset?->getLastReadingAt(),
    WearResetSource::COORDINATOR_MANUAL_RESET,
    20,
    'Reseteo manual certificado tras sustitución del componente',
    null
));

$postResetReading = $readingService->recordManualReading(
    [
        'machine_id' => 5,
        'counter_value' => 700,
        'captured_at' => '2026-11-21 15:00:00+00:00',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($postResetReading['reading']->getDeltaCycles() === 100, 'La lectura posterior al reseteo conserva el delta real del contador');
assertCondition($wear->findByMachineAndRule(5, 1)?->getExactCyclesSinceReset() === 0, 'El primer corte tras el reseteo no suma ciclos anteriores al mantenimiento');
assertCondition($wear->findByMachineAndRule(5, 1)?->getLastExactReadingId() === $postResetReading['reading']->getId(), 'El primer corte tras el reseteo reancla la lectura exacta');

$afterResetReading = $readingService->recordManualReading(
    [
        'machine_id' => 5,
        'counter_value' => 720,
        'captured_at' => '2026-11-21 16:00:00+00:00',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($afterResetReading['reading']->getDeltaCycles() === 20, 'La lectura siguiente calcula su delta desde el nuevo ancla');
assertCondition($wear->findByMachineAndRule(5, 1)?->getExactCyclesSinceReset() === 20, 'El estado suma solo los ciclos posteriores al reseteo');

echo "\n--- 4. Ingesta .dex: jerarquía, RESET_FALLBACK y UNAVAILABLE ---\n";

$gateway->dexAudits[900] = [
    'id' => 900, 'machine_id' => 2, 'status' => 'ACTIVE',
    'is_voided' => false, 'captured_at' => '2026-11-21 10:00:00+00:00',
    'total_vend_units' => 500,
];
$dexBaseline = $readingService->recordDexReading(['dex_audit_id' => 900]);
assertCondition($dexBaseline['reading']->getSource() === UsageReadingSource::DEX_AUDIT, 'La lectura .dex usa DEX_AUDIT');
assertCondition($dexBaseline['reading']->getDeltaSource() === UsageReadingDeltaSource::INITIAL_BASELINE, 'El primer .dex es la base exacta');

$dexReplay = $readingService->recordDexReading(['dex_audit_id' => 900]);
assertCondition($dexReplay['idempotent_replay'] === true, 'El mismo dex_audit_id devuelve replay');
assertCondition($dexReplay['reading']->getId() === $dexBaseline['reading']->getId(), 'El replay .dex no duplica la fila');

$gateway->dexAudits[901] = [
    'id' => 901, 'machine_id' => 2, 'status' => 'ACTIVE',
    'is_voided' => false, 'captured_at' => '2026-11-21 11:00:00+00:00',
    'total_vend_units' => 480, 'va1_reset_vend_units' => 7,
    'restock_visit_id' => 44, 'cash_collection_id' => 45, 'incident_id' => 46,
];
$dexReset = $readingService->recordDexReading([
    'dex_audit_id' => 901,
    'va1_reset_vend_units' => 99,
]);
assertCondition($dexReset['reading']->getDeltaSource() === UsageReadingDeltaSource::RESET_FALLBACK, 'El .dex con VA104 usa RESET_FALLBACK');
assertCondition($dexReset['reading']->getDeltaCycles() === 7, 'El .dex usa el VA104 persistido, no el payload de entrada');
assertCondition($dexReset['reading']->getRestockVisitId() === 44, 'La lectura .dex hereda el vínculo con la visita M34');
assertCondition($dexReset['reading']->getCashCollectionId() === 45, 'La lectura .dex hereda el vínculo con la recaudación');
assertCondition($dexReset['reading']->getIncidentId() === 46, 'La lectura .dex hereda el vínculo con la incidencia');

$gateway->dexAudits[902] = [
    'id' => 902, 'machine_id' => 2, 'status' => 'ACTIVE',
    'is_voided' => false, 'captured_at' => '2026-11-21 12:00:00+00:00',
    'total_vend_units' => 400,
];
$dexUnavailable = $readingService->recordDexReading(['dex_audit_id' => 902]);
assertCondition($dexUnavailable['reading']->getDeltaSource() === UsageReadingDeltaSource::UNAVAILABLE, 'El .dex sin VA104 y con retroceso es UNAVAILABLE');
assertCondition($dexUnavailable['reading']->getDeltaCycles() === 0, 'UNAVAILABLE no inventa ciclos');
$state2 = $wear->findByMachineAndRule(2, 1);
assertCondition($state2 !== null && $state2->getExactCyclesSinceReset() === 7, 'UNAVAILABLE no altera el acumulado exacto');
assertCondition($state2 !== null && $state2->getLastExactReadingId() === $dexUnavailable['reading']->getId(), 'UNAVAILABLE reancla la lectura exacta');

$gateway->dexAudits[903] = [
    'id' => 903, 'machine_id' => 2, 'status' => 'VOIDED',
    'is_voided' => true, 'captured_at' => '2026-11-21 13:00:00+00:00',
    'total_vend_units' => 500,
];
assertThrows(
    fn () => $readingService->recordDexReading(['dex_audit_id' => 903]),
    'INVALID_USAGE_READING',
    'Un volcado .dex anulado no genera lectura'
);

echo "\n--- 5. Respaldo M34 estimado sin doble conteo ---\n";

$gateway->visits[800] = [
    'id' => 800, 'machine_id' => 1, 'restocker_id' => 11,
    'status' => 'COMPLETED', 'completed_at' => '2026-11-20 14:00:00+00:00',
];
$gateway->previousVisits[800] = true;
$exactBeforeEstimate = $wear->findByMachineAndRule(1, 1)?->getExactCyclesSinceReset();
$estimated = $readingService->recordEstimatedReading([
    'restock_visit_id' => 800,
    'delta_cycles' => 25,
]);
assertCondition($estimated !== null, 'La visita con consumo UNIT genera respaldo estimado');
assertCondition($estimated['reading']->getSource() === UsageReadingSource::RESTOCK_ESTIMATED, 'La fuente es RESTOCK_ESTIMATED');
assertCondition($estimated['reading']->isEstimated(), 'La lectura se marca is_estimated');
assertCondition($estimated['reading']->getDeltaSource() === UsageReadingDeltaSource::ESTIMATED_UNITS, 'El delta es ESTIMATED_UNITS');
$state1 = $wear->findByMachineAndRule(1, 1);
assertCondition($state1 !== null && $state1->getProvisionalEstimatedCycles() === 25, 'La estimación suma 25 ciclos provisionales');
assertCondition($state1 !== null && $state1->getExactCyclesSinceReset() === $exactBeforeEstimate, 'La estimación no toca los ciclos exactos');

$estimatedReplay = $readingService->recordEstimatedReading([
    'restock_visit_id' => 800,
    'delta_cycles' => 25,
]);
assertCondition($estimatedReplay !== null && $estimatedReplay['idempotent_replay'] === true, 'La misma visita M34 devuelve replay');
assertCondition($wear->findByMachineAndRule(1, 1)?->getProvisionalEstimatedCycles() === 25, 'El replay no duplica la estimación');

$gateway->visits[804] = [
    'id' => 804, 'machine_id' => 1, 'restocker_id' => 11,
    'status' => 'COMPLETED', 'completed_at' => '2026-11-20 16:30:00+00:00',
];
$gateway->previousVisits[804] = true;
assertCondition(
    $readingService->recordEstimatedReading([
        'restock_visit_id' => 804,
        'delta_cycles' => 0,
    ]) === null,
    'Un consumo cero no crea fila estimada'
);

$gateway->visits[801] = [
    'id' => 801, 'machine_id' => 1, 'restocker_id' => 11,
    'status' => 'COMPLETED', 'completed_at' => '2026-11-20 15:00:00+00:00',
];
$gateway->previousVisits[801] = false;
assertCondition(
    $readingService->recordEstimatedReading([
        'restock_visit_id' => 801,
        'delta_cycles' => 10,
    ]) === null,
    'La primera visita de la máquina no genera estimación'
);

$gateway->visits[802] = [
    'id' => 802, 'machine_id' => 3, 'restocker_id' => 11,
    'status' => 'COMPLETED', 'completed_at' => '2026-11-20 15:00:00+00:00',
];
$gateway->previousVisits[802] = true;
assertCondition(
    $readingService->recordEstimatedReading([
        'restock_visit_id' => 802,
        'delta_cycles' => 10,
    ]) === null,
    'Sin lectura exacta previa no se inventan ciclos estimados'
);

$gateway->visits[803] = [
    'id' => 803, 'machine_id' => 1, 'restocker_id' => 11,
    'status' => 'COMPLETED', 'completed_at' => '2026-11-20 09:00:00+00:00',
];
$gateway->previousVisits[803] = true;
$exactBeforeLateVisit = $wear->findByMachineAndRule(1, 1)?->getExactCyclesSinceReset();
$lateEstimate = $readingService->recordEstimatedReading([
    'restock_visit_id' => 803,
    'delta_cycles' => 10,
]);
assertCondition($lateEstimate !== null && $lateEstimate['reading']->isOutOfOrder(), 'Una visita anterior al ancla se persiste out_of_order');
assertCondition($lateEstimate !== null && $lateEstimate['reading']->getDeltaSource() === UsageReadingDeltaSource::OUT_OF_ORDER_IGNORED, 'La estimación atrasada usa OUT_OF_ORDER_IGNORED');
assertCondition($lateEstimate !== null && $lateEstimate['state_updates'] === 0, 'La estimación atrasada no altera estados');
assertCondition($wear->findByMachineAndRule(1, 1)?->getExactCyclesSinceReset() === $exactBeforeLateVisit, 'La estimación atrasada no toca el acumulado exacto');

$gateway->visits[805] = [
    'id' => 805, 'machine_id' => 1, 'restocker_id' => 11,
    'status' => 'COMPLETED', 'completed_at' => '2026-11-20 16:45:00+00:00',
];
$gateway->previousVisits[805] = true;
$gateway->exactReadingVisits[805] = true;
$provisionalBeforeExact = $wear->findByMachineAndRule(1, 1)?->getProvisionalEstimatedCycles();
assertCondition(
    $readingService->recordEstimatedReading([
        'restock_visit_id' => 805,
        'delta_cycles' => 80,
    ]) === null,
    'Una lectura exacta dentro de la visita M34 impide el respaldo estimado'
);
assertCondition(
    $wear->findByMachineAndRule(1, 1)?->getProvisionalEstimatedCycles() === $provisionalBeforeExact,
    'La lectura exacta de la visita no suma ciclos provisionales'
);

$absorb = $readingService->recordManualReading(
    [
        'machine_id' => 1,
        'counter_value' => 1100,
        'captured_at' => '2026-11-20 16:00:00+00:00',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($absorb['reading']->getDeltaCycles() === 10, 'La lectura exacta posterior calcula su delta desde el ancla');
$state1 = $wear->findByMachineAndRule(1, 1);
assertCondition($state1 !== null && $state1->getExactCyclesSinceReset() === $exactBeforeEstimate + 10, 'La lectura exacta suma su delta');
assertCondition($state1 !== null && $state1->getProvisionalEstimatedCycles() === 0, 'La lectura exacta absorbe la estimación provisional');

echo "\n--- 6. Anulación VOIDED con ajuste limpio de estado ---\n";

assertThrows(
    fn () => $readingService->voidReading(
        (int)$secondReading['reading']->getId(),
        'Lectura errónea del contador físico corregida en oficina',
        10,
        'TECHNICIAN',
        'Toni Técnico'
    ),
    'COORDINATOR_ROLE_REQUIRED',
    'Solo Coordinación puede anular una lectura'
);

assertThrows(
    fn () => $readingService->voidReading(
        (int)$secondReading['reading']->getId(),
        'corta',
        20,
        'COORDINATOR',
        'Carla Coordinadora'
    ),
    'VOID_REASON_REQUIRED',
    'Un motivo de anulación irreal se rechaza con 422 VOID_REASON_REQUIRED'
);

assertThrows(
    fn () => $readingService->voidReading(
        (int)$dexBaseline['reading']->getId(),
        'El volcado se anuló en M39 y debe revisarse manualmente',
        20,
        'COORDINATOR',
        'Carla Coordinadora'
    ),
    'USAGE_READING_NOT_VOIDABLE',
    'Una lectura .dex no puede anularse desde el módulo'
);

$previousAnchor = $wear->findByMachineAndRule(2, 1)?->getLastExactReadingId();
$voidTarget = $readingService->recordManualReading(
    [
        'machine_id' => 2,
        'counter_value' => 600,
        'captured_at' => '2026-11-22 10:00:00+00:00',
    ],
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
$targetId = (int)$voidTarget['reading']->getId();
$voided = $readingService->voidReading(
    $targetId,
    'Lectura manual duplicada por error de transcripción en la consola',
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($voided['reading']->getStatus() === UsageReadingStatus::VOIDED, 'La lectura pasa a VOIDED');
assertCondition($voided['reading']->getVoidedBy() === 20, 'La anulación congela el autor');
assertCondition($voided['state_updates'] === 1, 'La anulación ajusta el estado de la regla');
$state2 = $wear->findByMachineAndRule(2, 1);
assertCondition($state2 !== null && $state2->getExactCyclesSinceReset() === 7, 'El delta anulado se descuenta del acumulado');
assertCondition($state2 !== null && $state2->getLastExactReadingId() === $previousAnchor, 'El ancla exacta vuelve al predecesor válido');
assertCondition(auditCount($auditRepo, 'USAGE_READING_VOIDED') === 1, 'La anulación guarda antes/después en auditoría');

assertThrows(
    fn () => $readingService->voidReading(
        $targetId,
        'Segundo intento de anulación de la misma lectura manual',
        20,
        'COORDINATOR',
        'Carla Coordinadora'
    ),
    'USAGE_READING_ALREADY_VOIDED',
    'La segunda anulación responde 409'
);

$outOfOrderId = (int)$outOfOrder['reading']->getId();
$beforeVoidState = $wear->findByMachineAndRule(1, 1)?->getExactCyclesSinceReset();
$voidOutOfOrder = $readingService->voidReading(
    $outOfOrderId,
    'Lectura atrasada descartada por no corresponder a esta máquina',
    20,
    'COORDINATOR',
    'Carla Coordinadora'
);
assertCondition($voidOutOfOrder['state_updates'] === 0, 'Anular una lectura out_of_order no toca estados');
assertCondition($wear->findByMachineAndRule(1, 1)?->getExactCyclesSinceReset() === $beforeVoidState, 'El acumulado exacto permanece intacto');

echo "\n============================================================================\n";
echo " RESULTADO: {$assertions} aserciones superadas\n";
echo "============================================================================\n";

exit(0);
