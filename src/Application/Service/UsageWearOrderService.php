<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use DateTimeImmutable;
use DateTimeZone;
use RuntimeException;
use VendGuard\Core\Domain\Enum\UsageWearItemOutcome;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Exception\PreventiveOrderAlreadyAssignedException;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Exception\UsageWearForbiddenException;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Model\PreventiveOrderWearItem;
use VendGuard\Core\Domain\Repository\MachineComponentWearRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveOrderRepositoryInterface;
use VendGuard\Core\Domain\Repository\TransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Service\UsageWearValidator;
use VendGuard\Core\Service\WearStageEvaluator;
use VendGuard\Infrastructure\Database\PdoTransactionManager;

/**
 * UsageWearOrderService
 *
 * Ciclo de vida de las órdenes `USAGE_WEAR` y reseteo manual auditado (Módulo
 * 40, RF-04.2, RF-05.1–RF-05.3, Q3–Q5, QA-1, QA-4, QA-5, Art. II.2, Art. III.3
 * y Art. V.1).
 *
 * **Reclamo e inicio.** Solo un Técnico puede reclamar una orden libre
 * `PENDING_ASSIGNMENT` y arrancar una `SCHEDULED`/`EXPIRED` propia. Toda
 * transición comprueba el bloqueo sanitario `QUARANTINE` antes de escribir.
 *
 * **Cierre.** La orden debe estar `IN_INSPECTION` y asignada al técnico. Cada
 * ítem `PENDING` recibe dictamen explícito: `SERVICED_OR_REPLACED` reinicia el
 * estado con `USAGE_WEAR_ORDER`; `DEFERRED` exige motivo Art. V.1 y sella el
 * diferimiento sin tocar contadores. Los `RESOLVED_EXTERNALLY` se omiten.
 *
 * **Gobierno de Coordinación.** El reseteo manual exige motivo real, rechaza
 * `IN_INSPECTION` y resuelve externamente los ítems de órdenes no iniciadas.
 * La cancelación manual solo alcanza órdenes no iniciadas y deja los estados en
 * `DEFERRED_MANUAL_ONLY` para evitar el re-disparo automático.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class UsageWearOrderService
{
    private const OPEN_ORDER_STATUSES = ['PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED'];

    private PreventiveOrderRepositoryInterface $orderRepository;

    private MachineComponentWearRepositoryInterface $wearRepository;

    private UsageWearGatewayInterface $gateway;

    private UsageWearValidator $validator;

    private AuditLogger $auditLogger;

    private TransactionManagerInterface $transactionManager;

    public function __construct(
        PreventiveOrderRepositoryInterface $orderRepository,
        MachineComponentWearRepositoryInterface $wearRepository,
        UsageWearGatewayInterface $gateway,
        UsageWearValidator $validator,
        ?AuditLogger $auditLogger = null,
        ?TransactionManagerInterface $transactionManager = null
    ) {
        $this->orderRepository = $orderRepository;
        $this->wearRepository = $wearRepository;
        $this->gateway = $gateway;
        $this->validator = $validator;
        $this->auditLogger = $auditLogger ?? new AuditLogger();
        $this->transactionManager = $transactionManager ?? new PdoTransactionManager();
    }

    /**
     * Reclamo oportunista online de una orden libre (QA-5).
     */
    public function claimOrder(
        int $orderId,
        int $technicianId,
        string $technicianRole,
        string $technicianName
    ): PreventiveOrder {
        $this->assertTechnician($technicianRole);

        return $this->transactionManager->runInTransaction(function () use (
            $orderId,
            $technicianId,
            $technicianRole,
            $technicianName
        ): PreventiveOrder {
            $order = $this->loadWearOrder($orderId);
            if ($order->getStatus() !== 'PENDING_ASSIGNMENT') {
                throw UsageWearConflictException::usageWearOrderInvalidState($orderId, $order->getStatus());
            }

            $perimeter = $this->gateway->findActorPerimeter($technicianId, $order->getMachineId());
            if ($perimeter === null || !(bool)($perimeter['is_covered_technician'] ?? false)) {
                throw UsageWearForbiddenException::machineOutsideTechnicianScope(
                    $order->getMachineId(),
                    $technicianId
                );
            }

            $context = $this->lockMachineOrFail($order->getMachineId());
            $this->assertNotQuarantined($context, $orderId);

            try {
                $this->orderRepository->claimOrderOpportunistically($orderId, $technicianId);
            } catch (PreventiveOrderAlreadyAssignedException $exception) {
                throw UsageWearConflictException::usageWearOrderInvalidState($orderId, 'PENDING_ASSIGNMENT');
            }

            $claimed = $this->loadWearOrder($orderId);
            $this->auditOrder(
                $orderId,
                'USAGE_WEAR_ORDER_CLAIMED',
                $technicianId,
                $technicianRole,
                $technicianName,
                $this->orderSnapshot($order),
                $this->orderSnapshot($claimed)
            );

            return $claimed;
        });
    }

    /**
     * Inicio de inspección SAT de una orden propia.
     */
    public function startOrder(
        int $orderId,
        int $technicianId,
        string $technicianRole,
        string $technicianName
    ): PreventiveOrder {
        return $this->startOrderWithReplay(
            $orderId,
            $technicianId,
            $technicianRole,
            $technicianName
        )['order'];
    }

    /**
     * Inicio de inspección con reconocimiento del `client_mutation_id` ya aplicado.
     *
     * Un replay puede llegar después de que la primera respuesta se perdiera y
     * la orden ya esté `IN_INSPECTION` o incluso `COMPLETED`. En ese caso el
     * rastro de auditoría de la primera aplicación devuelve la orden actual con
     * `idempotent_replay = true`, en vez de convertir el replay en un `409`.
     *
     * @return array{order:PreventiveOrder, idempotent_replay:bool}
     */
    public function startOrderWithReplay(
        int $orderId,
        int $technicianId,
        string $technicianRole,
        string $technicianName,
        ?string $clientMutationId = null
    ): array {
        $this->assertTechnician($technicianRole);
        $mutationId = $this->normalizeClientMutationId($clientMutationId);

        return $this->transactionManager->runInTransaction(function () use (
            $orderId,
            $technicianId,
            $technicianRole,
            $technicianName,
            $mutationId
        ): array {
            $order = $this->loadWearOrder($orderId);
            if ($this->findAppliedOrderMutation(
                $orderId,
                $technicianId,
                'USAGE_WEAR_ORDER_STARTED',
                $mutationId
            ) !== null) {
                return [
                    'order' => $order,
                    'idempotent_replay' => true,
                ];
            }

            if ($order->getAssignedTechnicianId() !== $technicianId
                || !in_array($order->getStatus(), ['SCHEDULED', 'EXPIRED'], true)) {
                throw UsageWearConflictException::usageWearOrderInvalidState($orderId, $order->getStatus());
            }

            $context = $this->lockMachineOrFail($order->getMachineId());
            $this->assertNotQuarantined($context, $orderId);

            // La respuesta puede haberse perdido mientras otra petición del
            // mismo cliente esperaba el cerrojo: se vuelve a comprobar dentro
            // de la transacción antes de auditar o escribir.
            if ($this->findAppliedOrderMutation(
                $orderId,
                $technicianId,
                'USAGE_WEAR_ORDER_STARTED',
                $mutationId
            ) !== null) {
                return [
                    'order' => $this->loadWearOrder($orderId),
                    'idempotent_replay' => true,
                ];
            }

            $order = $this->loadWearOrder($orderId);
            if ($order->getAssignedTechnicianId() !== $technicianId
                || !in_array($order->getStatus(), ['SCHEDULED', 'EXPIRED'], true)) {
                throw UsageWearConflictException::usageWearOrderInvalidState($orderId, $order->getStatus());
            }

            if (!$this->orderRepository->startInspection($orderId, $technicianId)) {
                throw UsageWearConflictException::usageWearOrderInvalidState($orderId, $order->getStatus());
            }
            $started = $this->loadWearOrder($orderId);
            if ($started->getStatus() !== 'IN_INSPECTION') {
                throw UsageWearConflictException::usageWearOrderInvalidState($orderId, $started->getStatus());
            }

            $this->auditOrder(
                $orderId,
                'USAGE_WEAR_ORDER_STARTED',
                $technicianId,
                $technicianRole,
                $technicianName,
                $this->orderSnapshot($order),
                $this->orderSnapshot($started),
                $this->mutationMetadata($mutationId)
            );

            return [
                'order' => $started,
                'idempotent_replay' => false,
            ];
        });
    }

    /**
     * Cierre móvil con dictamen obligatorio de todos los ítems `PENDING`.
     *
     * @param list<array<string, mixed>> $decisions Cada entrada admite
     *        `item_id` o `rule_id`, `outcome` y `technician_notes`.
     * @return array{order:PreventiveOrder, items:list<PreventiveOrderWearItem>, closed_items:int, idempotent_replay:bool}
     */
    public function completeOrder(
        int $orderId,
        array $decisions,
        int $technicianId,
        string $technicianRole,
        string $technicianName,
        ?string $notes = null,
        ?int $linkedIncidentId = null,
        ?DateTimeImmutable $now = null,
        ?string $clientMutationId = null
    ): array {
        $this->assertTechnician($technicianRole);
        $mutationId = $this->normalizeClientMutationId($clientMutationId);
        $reference = ($now ?? new DateTimeImmutable('now', new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE)))
            ->setTimezone(new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE));
        // Microsegundos: el ítem se crea con la marca de la base y una
        // anulación/cierre en el mismo segundo no puede quedar antes de su alta.
        $completedAt = $reference->format('Y-m-d H:i:s.uP');

        return $this->transactionManager->runInTransaction(function () use (
            $orderId,
            $decisions,
            $technicianId,
            $technicianRole,
            $technicianName,
            $notes,
            $linkedIncidentId,
            $completedAt,
            $mutationId
        ): array {
            $order = $this->loadWearOrder($orderId);
            $applied = $this->findAppliedOrderMutation(
                $orderId,
                $technicianId,
                'USAGE_WEAR_ORDER_COMPLETED',
                $mutationId
            );
            if ($applied !== null) {
                return $this->replayCompletedOrder($orderId, $applied);
            }

            if ($order->getStatus() !== 'IN_INSPECTION'
                || $order->getAssignedTechnicianId() !== $technicianId) {
                throw UsageWearConflictException::usageWearOrderInvalidState($orderId, $order->getStatus());
            }

            $context = $this->lockMachineOrFail($order->getMachineId());
            $this->assertNotQuarantined($context, $orderId);

            $applied = $this->findAppliedOrderMutation(
                $orderId,
                $technicianId,
                'USAGE_WEAR_ORDER_COMPLETED',
                $mutationId
            );
            if ($applied !== null) {
                return $this->replayCompletedOrder($orderId, $applied);
            }

            $order = $this->loadWearOrder($orderId);
            if ($order->getStatus() !== 'IN_INSPECTION'
                || $order->getAssignedTechnicianId() !== $technicianId) {
                throw UsageWearConflictException::usageWearOrderInvalidState($orderId, $order->getStatus());
            }

            $items = $this->gateway->findWearItemsByOrder($orderId);
            if ($items === []) {
                throw UsageWearValidationException::invalidOrder(
                    'La orden USAGE_WEAR no tiene componentes que dictaminar.',
                    ['preventive_order_id' => $orderId]
                );
            }

            $decisionMap = $this->indexDecisions($decisions);
            $pendingIds = [];
            foreach ($items as $item) {
                if ($item->getOutcome()->isPending()) {
                    $pendingIds[] = (int)$item->getId();
                }
            }

            foreach ($items as $item) {
                if (!$item->getOutcome()->isPending()) {
                    continue;
                }

                $decision = $decisionMap['item:' . $item->getId()]
                    ?? $decisionMap['rule:' . $item->getRuleId()]
                    ?? null;
                if ($decision === null) {
                    throw UsageWearValidationException::wearItemsDecisionIncomplete($pendingIds);
                }

                $this->closeItem($item, $decision, $order, $technicianId, $technicianRole, $technicianName, $completedAt);
            }

            if (!$this->gateway->completeUsageWearOrder($orderId, $linkedIncidentId, $notes)) {
                throw UsageWearConflictException::usageWearOrderInvalidState($orderId, $order->getStatus());
            }

            $completed = $this->loadWearOrder($orderId);
            $this->auditOrder(
                $orderId,
                'USAGE_WEAR_ORDER_COMPLETED',
                $technicianId,
                $technicianRole,
                $technicianName,
                $this->orderSnapshot($order),
                $this->orderSnapshot($completed) + ['result' => null, 'items_closed' => count($pendingIds)],
                $this->mutationMetadata($mutationId)
            );

            return [
                'order' => $completed,
                'items' => $this->gateway->findWearItemsByOrder($orderId),
                'closed_items' => count($pendingIds),
                'idempotent_replay' => false,
            ];
        });
    }

    /**
     * Reseteo manual auditado de Coordinación (RF-05.3, QA-4).
     *
     * @return array{order_cancelled:bool, item_resolved:bool, state:MachineComponentWearState}
     */
    public function resetManual(
        int $machineId,
        int $ruleId,
        string $reason,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?DateTimeImmutable $now = null
    ): array {
        $this->validator->assertCoordinator($actorRole);
        try {
            $cleanReason = $this->validator->validateReason('reset_reason', $reason);
        } catch (UsageWearValidationException $exception) {
            if ($exception->getErrorCode() === UsageWearValidationException::INVALID_REASON) {
                throw UsageWearValidationException::resetReasonRequired();
            }
            throw $exception;
        }
        $reference = ($now ?? new DateTimeImmutable('now', new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE)))
            ->setTimezone(new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE));
        $resetAt = $reference->format('Y-m-d H:i:s.uP');

        return $this->transactionManager->runInTransaction(function () use (
            $machineId,
            $ruleId,
            $cleanReason,
            $actorId,
            $actorRole,
            $actorName,
            $resetAt
        ): array {
            $this->lockMachineOrFail($machineId);

            $inspection = $this->gateway->findUsageWearOrderInInspection($machineId);
            if ($inspection !== null) {
                foreach ($this->gateway->findWearItemsByOrder($inspection->getId()) as $item) {
                    if ($item->getRuleId() === $ruleId && $item->getOutcome()->isPending()) {
                        throw UsageWearConflictException::orderInInspection($inspection->getId());
                    }
                }
            }

            $state = $this->wearRepository->findByMachineAndRule($machineId, $ruleId);
            if ($state === null) {
                throw UsageWearValidationException::invalidOrder(
                    'El componente no tiene estado de desgaste en esta máquina.',
                    ['machine_id' => $machineId, 'rule_id' => $ruleId]
                );
            }

            $effective = $state->getEffectiveCycles();
            $resetState = new MachineComponentWearState(
                $state->getId(),
                $state->getMachineId(),
                $state->getRuleId(),
                $resetAt,
                0,
                0,
                $state->hasExactCycleSource(),
                $state->getLastExactReadingId(),
                $state->getLastExactReadingAt(),
                $state->getLastReadingId(),
                $state->getLastReadingAt(),
                \VendGuard\Core\Domain\Enum\WearResetSource::COORDINATOR_MANUAL_RESET,
                $actorId,
                $cleanReason,
                null,
                null,
                null,
                null,
                null,
                $state->getCreatedAt(),
                $state->getUpdatedAt()
            );
            if (!$this->wearRepository->update($resetState)) {
                throw new RuntimeException('No se pudo persistir el reseteo manual del estado de desgaste.');
            }

            $this->auditWearState(
                $state,
                $resetState,
                'WEAR_STATE_MANUAL_RESET',
                $actorId,
                $actorRole,
                $actorName
            );

            $itemResolved = false;
            $orderCancelled = false;
            $open = $this->gateway->findActiveUsageWearOrder($machineId);
            if ($open !== null) {
                foreach ($this->gateway->findWearItemsByOrder($open->getId()) as $item) {
                    if ($item->getRuleId() !== $ruleId || !$item->getOutcome()->isPending()) {
                        continue;
                    }

                    $resolved = $item->withOutcome(
                        UsageWearItemOutcome::RESOLVED_EXTERNALLY,
                        $cleanReason,
                        $effective,
                        true,
                        $resetAt
                    );
                    if (!$this->gateway->updateWearItem($resolved)) {
                        throw UsageWearConflictException::itemAlreadyClosed((int)$item->getId());
                    }
                    $itemResolved = true;
                }

                if ($itemResolved) {
                    $remainingPending = array_filter(
                        $this->gateway->findWearItemsByOrder($open->getId()),
                        static fn (PreventiveOrderWearItem $item): bool => $item->getOutcome()->isPending()
                    );
                    if ($remainingPending === []) {
                        $orderCancelled = $this->gateway->cancelUsageWearOrder($open->getId(), $cleanReason);
                    }

                    $this->auditOrder(
                        $open->getId(),
                        $orderCancelled ? 'USAGE_WEAR_ORDER_RESOLVED_EXTERNALLY' : 'USAGE_WEAR_ITEM_RESOLVED_EXTERNALLY',
                        $actorId,
                        $actorRole,
                        $actorName,
                        $this->orderSnapshot($open),
                        ['rule_id' => $ruleId, 'order_cancelled' => $orderCancelled]
                    );
                }
            }

            return [
                'order_cancelled' => $orderCancelled,
                'item_resolved' => $itemResolved,
                'state' => $resetState,
            ];
        });
    }

    /**
     * Cancelación lógica de una orden no iniciada (QA-5).
     */
    public function cancelOrder(
        int $orderId,
        string $reason,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?DateTimeImmutable $now = null
    ): PreventiveOrder {
        $this->validator->assertCoordinator($actorRole);
        try {
            $cleanReason = $this->validator->validateReason('cancellation_reason', $reason);
        } catch (UsageWearValidationException $exception) {
            if ($exception->getErrorCode() === UsageWearValidationException::INVALID_REASON) {
                throw UsageWearValidationException::cancellationReasonRequired();
            }
            throw $exception;
        }
        $reference = ($now ?? new DateTimeImmutable('now', new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE)))
            ->setTimezone(new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE));
        $cancelledAt = $reference->format('Y-m-d H:i:s.uP');

        return $this->transactionManager->runInTransaction(function () use (
            $orderId,
            $cleanReason,
            $actorId,
            $actorRole,
            $actorName,
            $cancelledAt
        ): PreventiveOrder {
            $order = $this->loadWearOrder($orderId);
            if (!in_array($order->getStatus(), self::OPEN_ORDER_STATUSES, true)) {
                throw UsageWearConflictException::orderNotCancellable($orderId, $order->getStatus());
            }

            $this->lockMachineOrFail($order->getMachineId());
            if (!$this->gateway->cancelUsageWearOrder($orderId, $cleanReason)) {
                throw UsageWearConflictException::orderNotCancellable($orderId, $order->getStatus());
            }

            foreach ($this->gateway->findWearItemsByOrder($orderId) as $item) {
                if (!$item->getOutcome()->isPending()) {
                    continue;
                }

                $deferred = $item->withOutcome(
                    UsageWearItemOutcome::DEFERRED,
                    $cleanReason,
                    null,
                    false,
                    $this->notBeforeCreation($cancelledAt, $item->getCreatedAt())
                );
                if (!$this->gateway->updateWearItem($deferred)) {
                    throw UsageWearConflictException::itemAlreadyClosed((int)$item->getId());
                }

                $state = $this->wearRepository->findByMachineAndRule(
                    $order->getMachineId(),
                    $item->getRuleId()
                );
                if ($state !== null) {
                    $updated = new MachineComponentWearState(
                        $state->getId(),
                        $state->getMachineId(),
                        $state->getRuleId(),
                        $state->getLastResetAt(),
                        $state->getExactCyclesSinceReset(),
                        $state->getProvisionalEstimatedCycles(),
                        $state->hasExactCycleSource(),
                        $state->getLastExactReadingId(),
                        $state->getLastExactReadingAt(),
                        $state->getLastReadingId(),
                        $state->getLastReadingAt(),
                        $state->getLastResetSource(),
                        $state->getLastResetBy(),
                        $state->getLastResetReason(),
                        $state->getLastResetOrderId(),
                        WearAlertStage::CRITICAL_100,
                        $cancelledAt,
                        $cleanReason,
                        $orderId,
                        $state->getCreatedAt(),
                        $state->getUpdatedAt()
                    );
                    $this->wearRepository->update($updated);
                    $this->auditWearState(
                        $state,
                        $updated,
                        'WEAR_STATE_CANCELLED_DEFERRED',
                        $actorId,
                        $actorRole,
                        $actorName
                    );
                }
            }

            $cancelled = $this->loadWearOrder($orderId);
            $this->auditOrder(
                $orderId,
                'USAGE_WEAR_ORDER_CANCELLED',
                $actorId,
                $actorRole,
                $actorName,
                $this->orderSnapshot($order),
                $this->orderSnapshot($cancelled)
            );

            return $cancelled;
        });
    }

    /**
     * @param array<string, mixed> $decision
     */
    /**
     * Eleva un instante al alta de la fila cuando el reloj de la base lo adelanta
     * unos segundos (deriva de contenedor) y el cierre inmediato quedaría antes.
     */
    private function notBeforeCreation(string $instant, ?string $createdAt): string
    {
        if ($createdAt === null || trim($createdAt) === '') {
            return $instant;
        }

        return (new DateTimeImmutable(trim($createdAt))) > (new DateTimeImmutable($instant))
            ? trim($createdAt)
            : $instant;
    }

    private function closeItem(
        PreventiveOrderWearItem $item,
        array $decision,
        PreventiveOrder $order,
        int $technicianId,
        string $technicianRole,
        string $technicianName,
        string $completedAt
    ): void {
        $outcome = UsageWearItemOutcome::fromString((string)($decision['outcome'] ?? ''));
        if ($outcome->isPending() || $outcome === UsageWearItemOutcome::RESOLVED_EXTERNALLY) {
            throw UsageWearValidationException::invalidOutcome(
                'El dictamen del Técnico solo admite SERVICED_OR_REPLACED o DEFERRED.',
                'outcome',
                ['item_id' => $item->getId(), 'outcome' => $outcome->value]
            );
        }

        $notes = $this->nullableString($decision['technician_notes'] ?? null);
        if ($outcome === UsageWearItemOutcome::DEFERRED) {
            try {
                $notes = $this->validator->validateReason('technician_notes', $notes);
            } catch (UsageWearValidationException $exception) {
                if ($exception->getErrorCode() === UsageWearValidationException::INVALID_REASON) {
                    throw UsageWearValidationException::deferReasonRequired();
                }
                throw $exception;
            }
        } elseif ($notes !== null && mb_strlen($notes, 'UTF-8') > 500) {
            throw UsageWearValidationException::invalidOutcome(
                'technician_notes no puede superar los 500 caracteres.',
                'technician_notes'
            );
        }

        $state = $this->wearRepository->findByMachineAndRule(
            $order->getMachineId(),
            $item->getRuleId()
        );
        if ($state === null) {
            throw UsageWearValidationException::invalidOrder(
                'El ítem no tiene estado de desgaste vivo.',
                ['preventive_order_id' => $order->getId(), 'rule_id' => $item->getRuleId()]
            );
        }

        $effective = $state->getEffectiveCycles();
        $resetApplied = $outcome === UsageWearItemOutcome::SERVICED_OR_REPLACED;
        // El reloj del contenedor puede adelantar unos segundos al de PHP: un
        // cierre inmediato no puede quedar antes del alta de la fila.
        $closedAt = $this->notBeforeCreation($completedAt, $item->getCreatedAt());
        $closed = $item->withOutcome($outcome, $notes, $effective, $resetApplied, $closedAt);
        if (!$this->gateway->updateWearItem($closed)) {
            throw UsageWearConflictException::itemAlreadyClosed((int)$item->getId());
        }

        if ($resetApplied) {
            $updated = new MachineComponentWearState(
                $state->getId(),
                $state->getMachineId(),
                $state->getRuleId(),
                $completedAt,
                0,
                0,
                $state->hasExactCycleSource(),
                $state->getLastExactReadingId(),
                $state->getLastExactReadingAt(),
                $state->getLastReadingId(),
                $state->getLastReadingAt(),
                \VendGuard\Core\Domain\Enum\WearResetSource::USAGE_WEAR_ORDER,
                $technicianId,
                null,
                $order->getId(),
                null,
                null,
                null,
                null,
                $state->getCreatedAt(),
                $state->getUpdatedAt()
            );
            $action = 'WEAR_STATE_RESET_BY_ORDER';
        } else {
            $updated = new MachineComponentWearState(
                $state->getId(),
                $state->getMachineId(),
                $state->getRuleId(),
                $state->getLastResetAt(),
                $state->getExactCyclesSinceReset(),
                $state->getProvisionalEstimatedCycles(),
                $state->hasExactCycleSource(),
                $state->getLastExactReadingId(),
                $state->getLastExactReadingAt(),
                $state->getLastReadingId(),
                $state->getLastReadingAt(),
                $state->getLastResetSource(),
                $state->getLastResetBy(),
                $state->getLastResetReason(),
                $state->getLastResetOrderId(),
                $item->getTriggerStage(),
                $completedAt,
                $notes,
                $order->getId(),
                $state->getCreatedAt(),
                $state->getUpdatedAt()
            );
            $action = 'WEAR_STATE_DEFERRED_BY_ORDER';
        }

        if (!$this->wearRepository->update($updated)) {
            throw new RuntimeException('No se pudo actualizar el estado de desgaste tras el dictamen.');
        }

        $this->auditWearState($state, $updated, $action, $technicianId, $technicianRole, $technicianName);
    }

    /**
     * @param list<array<string, mixed>> $decisions
     * @return array<string, array<string, mixed>>
     */
    private function indexDecisions(array $decisions): array
    {
        $indexed = [];
        foreach ($decisions as $decision) {
            if (!is_array($decision)) {
                continue;
            }
            if (isset($decision['item_id'])) {
                $indexed['item:' . (int)$decision['item_id']] = $decision;
            }
            if (isset($decision['rule_id'])) {
                $indexed['rule:' . (int)$decision['rule_id']] = $decision;
            }
        }

        return $indexed;
    }

    private function loadWearOrder(int $orderId): PreventiveOrder
    {
        $order = $this->orderRepository->findById($orderId, true);
        if ($order === null || $order->getOrderType() !== 'USAGE_WEAR') {
            throw UsageWearValidationException::invalidOrder(
                'La orden USAGE_WEAR no existe.',
                ['preventive_order_id' => $orderId]
            );
        }

        return $order;
    }

    /**
     * @return array<string, mixed>
     */
    private function lockMachineOrFail(int $machineId): array
    {
        $context = $this->gateway->lockMachine($machineId);
        if ($context === null) {
            throw UsageWearValidationException::invalidOrder(
                'La máquina de la orden no existe.',
                ['machine_id' => $machineId]
            );
        }

        return $context;
    }

    /**
     * @param array<string, mixed> $context
     */
    private function assertNotQuarantined(array $context, int $orderId): void
    {
        if ((string)$context['sanitary_status'] === 'QUARANTINE'
            || (bool)($context['has_open_thermal_breakdown'] ?? false)) {
            throw UsageWearConflictException::sanitaryWearOrderBlocked($orderId, (int)$context['machine_id']);
        }
    }

    private function assertTechnician(string $role): void
    {
        if (strtoupper(trim($role)) !== 'TECHNICIAN') {
            throw UsageWearForbiddenException::technicianRequired($role);
        }
    }

    /**
     * Evento de la primera aplicación de una transición Offline, si existe.
     */
    private function findAppliedOrderMutation(
        int $orderId,
        int $technicianId,
        string $action,
        ?string $clientMutationId
    ): ?AuditEvent {
        if ($clientMutationId === null) {
            return null;
        }

        return $this->auditLogger->findClientMutationEvent(
            AuditEvent::ENTITY_PREVENTIVE_ORDER,
            $orderId,
            $action,
            $technicianId,
            $clientMutationId
        );
    }

    /**
     * Respuesta idempotente de un cierre ya aplicado, con el número de ítems
     * que cerró la primera ejecución.
     *
     * @return array{order:PreventiveOrder, items:list<PreventiveOrderWearItem>, closed_items:int, idempotent_replay:bool}
     */
    private function replayCompletedOrder(int $orderId, AuditEvent $event): array
    {
        $state = $event->getNewState();

        return [
            'order' => $this->loadWearOrder($orderId),
            'items' => $this->gateway->findWearItemsByOrder($orderId),
            'closed_items' => (int)($state['items_closed'] ?? 0),
            'idempotent_replay' => true,
        ];
    }

    /**
     * `metadata` mínimo para reconocer un replay sin duplicar la transición.
     *
     * @return array<string, string>|null
     */
    private function mutationMetadata(?string $clientMutationId): ?array
    {
        return $clientMutationId === null
            ? null
            : ['client_mutation_id' => $clientMutationId];
    }

    private function normalizeClientMutationId(?string $clientMutationId): ?string
    {
        if ($clientMutationId === null) {
            return null;
        }

        $clean = trim($clientMutationId);
        if ($clean === '') {
            return null;
        }

        if (preg_match('/^[A-Za-z0-9_.:-]{8,64}$/', $clean) !== 1) {
            throw UsageWearValidationException::invalidOrder(
                'El client_mutation_id debe tener entre 8 y 64 caracteres de [A-Za-z0-9_.:-].',
                ['client_mutation_id' => $clean]
            );
        }

        return $clean;
    }

    /**
     * @return array<string, mixed>
     */
    private function orderSnapshot(PreventiveOrder $order): array
    {
        return [
            'id' => $order->getId(),
            'order_code' => $order->getOrderCode(),
            'machine_id' => $order->getMachineId(),
            'status' => $order->getStatus(),
            'order_type' => $order->getOrderType(),
            'assigned_technician_id' => $order->getAssignedTechnicianId(),
            'scheduled_date' => $order->getScheduledDate(),
            'due_date' => $order->getDueDate(),
            'started_at' => $order->getStartedAt(),
            'completed_at' => $order->getCompletedAt(),
            'result' => $order->getResult(),
        ];
    }

    /**
     * @param array<string, mixed>|null $previous
     * @param array<string, mixed> $current
     */
    private function auditOrder(
        int $orderId,
        string $action,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?array $previous,
        array $current,
        ?array $metadata = null
    ): void {
        $this->auditLogger->logEvent(new AuditEvent(
            null,
            AuditEvent::ENTITY_PREVENTIVE_ORDER,
            $orderId,
            $action,
            $actorId > 0 ? $actorId : null,
            $actorRole,
            $actorName,
            $previous,
            $current,
            $metadata
        ));
    }

    private function auditWearState(
        MachineComponentWearState $before,
        MachineComponentWearState $after,
        string $action,
        int $actorId,
        string $actorRole,
        string $actorName
    ): void {
        $this->auditLogger->logEvent(new AuditEvent(
            null,
            AuditEvent::ENTITY_MACHINE_COMPONENT_WEAR,
            (int)$before->getId(),
            $action,
            $actorId > 0 ? $actorId : null,
            $actorRole,
            $actorName,
            [
                'exact_cycles_since_reset' => $before->getExactCyclesSinceReset(),
                'provisional_estimated_cycles' => $before->getProvisionalEstimatedCycles(),
                'last_reset_at' => $before->getLastResetAt(),
                'deferred_at_stage' => $before->getDeferredAtStage()?->value,
            ],
            [
                'exact_cycles_since_reset' => $after->getExactCyclesSinceReset(),
                'provisional_estimated_cycles' => $after->getProvisionalEstimatedCycles(),
                'last_reset_at' => $after->getLastResetAt(),
                'last_reset_source' => $after->getLastResetSource()->value,
                'deferred_at_stage' => $after->getDeferredAtStage()?->value,
            ]
        ));
    }

    private function nullableString(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $clean = trim($value);

        return $clean === '' ? null : $clean;
    }
}
