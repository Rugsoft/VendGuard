<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use DateTimeImmutable;
use DateTimeZone;
use PDOException;
use Throwable;
use VendGuard\Core\Domain\Enum\UsageWearItemOutcome;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Model\NotificationOutboxItem;
use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Model\PreventiveOrderWearItem;
use VendGuard\Core\Domain\Repository\MachineComponentWearRepositoryInterface;
use VendGuard\Core\Domain\Repository\NotificationOutboxRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveOrderRepositoryInterface;
use VendGuard\Core\Domain\Repository\SavepointTransactionManagerInterface;
use VendGuard\Core\Domain\Repository\TransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Domain\Repository\UsageWearMachineEvaluatorInterface;
use VendGuard\Core\Domain\Repository\UsageWearRuleRepositoryInterface;
use VendGuard\Core\Domain\ValueObject\NotificationChannel;
use VendGuard\Core\Domain\ValueObject\NotificationPriority;
use VendGuard\Core\Domain\ValueObject\NotificationTemplate;
use VendGuard\Core\Service\UsageWearValidator;
use VendGuard\Core\Service\WearStageEvaluator;
use VendGuard\Infrastructure\Database\PdoTransactionManager;

/**
 * UsageWearEvaluationService
 *
 * Motor de evaluación y disparo de órdenes `USAGE_WEAR` (Módulo 40, RF-04.1,
 * RF-04.2, D3, D4, Q3–Q5, QA-1, QA-4, QA-5, Art. II y Art. V.4).
 *
 * **«Lo primero que venza».** Cada pareja estado/regla vigente se evalúa con
 * `WearStageEvaluator`; solo `WARNING_90`, `CRITICAL_100` y `CALENDAR_DUE`
 * disparan automáticamente. Un diferimiento en `CRITICAL_100`/`CALENDAR_DUE`
 * queda en `DEFERRED_MANUAL_ONLY` y no vuelve a dispararse; la emisión manual sí
 * puede recuperar las etapas diferidas.
 *
 * **Una sola orden viva.** Con una orden `PENDING_ASSIGNMENT`, `SCHEDULED` o
 * `EXPIRED` se anexan únicamente los componentes elegibles que aún no figuren;
 * con `IN_INSPECTION` no se toca nada (Q3). La creación y la anexión viven bajo
 * `FOR UPDATE` sobre `machines`, dentro de la misma transacción que los ítems,
 * la auditoría y el outbox.
 *
 * **Notificación única.** `USAGE_WEAR_PREVENTIVE_TRIGGERED`, prioridad
 * `STANDARD`, canales internos de Coordinación y `dedup_key =
 * usage_wear_order_<id>` (QA-1).
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class UsageWearEvaluationService implements UsageWearMachineEvaluatorInterface
{
    private const OPEN_ORDER_STATUSES = ['PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED'];

    private const ORDER_CODE_RETRY_ATTEMPTS = 3;

    private UsageWearRuleRepositoryInterface $ruleRepository;

    private MachineComponentWearRepositoryInterface $wearRepository;

    private UsageWearGatewayInterface $gateway;

    private PreventiveOrderRepositoryInterface $orderRepository;

    private NotificationOutboxRepositoryInterface $outbox;

    private WearStageEvaluator $evaluator;

    private UsageWearValidator $validator;

    private AuditLogger $auditLogger;

    private TransactionManagerInterface $transactionManager;

    public function __construct(
        UsageWearRuleRepositoryInterface $ruleRepository,
        MachineComponentWearRepositoryInterface $wearRepository,
        UsageWearGatewayInterface $gateway,
        PreventiveOrderRepositoryInterface $orderRepository,
        NotificationOutboxRepositoryInterface $outbox,
        WearStageEvaluator $evaluator,
        UsageWearValidator $validator,
        ?AuditLogger $auditLogger = null,
        ?TransactionManagerInterface $transactionManager = null
    ) {
        $this->ruleRepository = $ruleRepository;
        $this->wearRepository = $wearRepository;
        $this->gateway = $gateway;
        $this->orderRepository = $orderRepository;
        $this->outbox = $outbox;
        $this->evaluator = $evaluator;
        $this->validator = $validator;
        $this->auditLogger = $auditLogger ?? new AuditLogger();
        $this->transactionManager = $transactionManager ?? new PdoTransactionManager();
    }

    /**
     * Evalúa una máquina y crea/anexa la orden que corresponda.
     *
     * @return array<string, mixed>
     */
    public function evaluateMachine(int $machineId, ?DateTimeImmutable $now = null): array
    {
        return $this->evaluate($machineId, $now, false, 0, 'SYSTEM', 'Módulo 40');
    }

    /**
     * Barrido periódico de todas las máquinas con estados de desgaste.
     *
     * @return array{evaluated:int, created:int, appended:int, skipped:int, errors:list<array<string,mixed>>}
     */
    public function evaluateAll(?DateTimeImmutable $now = null): array
    {
        $summary = ['evaluated' => 0, 'created' => 0, 'appended' => 0, 'skipped' => 0, 'errors' => []];

        foreach ($this->gateway->findMachineIdsWithWearStates() as $machineId) {
            $summary['evaluated']++;
            try {
                $result = $this->evaluateMachine($machineId, $now);
                $action = (string)($result['action'] ?? '');
                if ($action === 'CREATED') {
                    $summary['created']++;
                } elseif ($action === 'APPENDED') {
                    $summary['appended']++;
                } else {
                    $summary['skipped']++;
                }
            } catch (Throwable $exception) {
                $summary['errors'][] = ['machine_id' => $machineId, 'message' => $exception->getMessage()];
            }
        }

        return $summary;
    }

    /**
     * Emisión manual exclusiva sobre componentes en etapa de alerta o diferida
     * (RF-07.1, QA-4).
     *
     * @return array<string, mixed>
     */
    public function issueManualOrder(
        int $machineId,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?DateTimeImmutable $now = null
    ): array {
        $this->validator->assertCoordinator($actorRole);

        return $this->evaluate($machineId, $now, true, $actorId, $actorRole, $actorName);
    }

    /**
     * @return array<string, mixed>
     */
    private function evaluate(
        int $machineId,
        ?DateTimeImmutable $now,
        bool $manual,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $reference = $now ?? new DateTimeImmutable('now', new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE));

        return $this->transactionManager->runInTransaction(function () use (
            $machineId,
            $reference,
            $manual,
            $actorId,
            $actorRole,
            $actorName
        ): array {
            $context = $this->gateway->lockMachine($machineId);
            if ($context === null) {
                return ['action' => 'SKIPPED', 'reason' => 'MACHINE_NOT_FOUND', 'machine_id' => $machineId];
            }
            if (!(bool)$context['is_active'] || $context['deleted_at'] !== null) {
                return ['action' => 'SKIPPED', 'reason' => 'MACHINE_INACTIVE', 'machine_id' => $machineId];
            }
            if ((bool)($context['is_seasonal_pause'] ?? false)
                || in_array((string)$context['sanitary_status'], ['QUARANTINE', 'SEASONAL_PAUSE'], true)
                || (bool)($context['has_open_thermal_breakdown'] ?? false)) {
                if ($manual && (string)$context['sanitary_status'] === 'QUARANTINE') {
                    throw UsageWearConflictException::sanitaryWearMachineBlocked($machineId);
                }

                return ['action' => 'SKIPPED', 'reason' => 'SANITARY_BLOCKED', 'machine_id' => $machineId];
            }

            $open = $this->gateway->findOpenUsageWearOrder($machineId);
            if ($manual && $open !== null) {
                throw UsageWearConflictException::usageWearOrderAlreadyOpen($open->getId());
            }
            if ($open !== null && !in_array($open->getStatus(), self::OPEN_ORDER_STATUSES, true)) {
                return [
                    'action' => 'SKIPPED',
                    'reason' => 'IN_INSPECTION',
                    'machine_id' => $machineId,
                    'preventive_order_id' => $open->getId(),
                ];
            }

            $triggers = $this->eligibleComponents($machineId, $reference, $manual);
            if ($triggers === []) {
                if ($manual) {
                    throw UsageWearValidationException::noAlertComponentsToTrigger();
                }

                return ['action' => 'NO_ALERTS', 'machine_id' => $machineId];
            }

            if ($open !== null) {
                $existingRuleIds = [];
                foreach ($this->gateway->findWearItemsByOrder($open->getId()) as $existing) {
                    $existingRuleIds[$existing->getRuleId()] = true;
                }

                $items = [];
                foreach ($triggers as $trigger) {
                    if (isset($existingRuleIds[$trigger['rule']->getId()])) {
                        continue;
                    }
                    $items[] = $this->buildItem($open->getId(), $trigger);
                }
                $appended = $this->gateway->appendWearItems($open->getId(), $items);
                if ($appended > 0) {
                    $this->audit(
                        $open->getId(),
                        'USAGE_WEAR_ITEMS_APPENDED',
                        $actorId,
                        $actorRole,
                        $actorName,
                        null,
                        ['appended' => $appended, 'reason' => $manual ? 'MANUAL' : 'AUTOMATIC']
                    );
                }

                return [
                    'action' => $appended > 0 ? 'APPENDED' : 'ALREADY_COVERED',
                    'machine_id' => $machineId,
                    'preventive_order_id' => $open->getId(),
                    'appended' => $appended,
                ];
            }

            $order = $this->createOrder($context, $triggers, $reference, $manual);
            $items = [];
            foreach ($triggers as $trigger) {
                $items[] = $this->buildItem($order->getId(), $trigger);
            }
            $this->gateway->appendWearItems($order->getId(), $items);
            $this->enqueueCoordinationNotice($order, $context, $triggers);

            $this->audit(
                $order->getId(),
                'USAGE_WEAR_ORDER_CREATED',
                $actorId,
                $actorRole,
                $actorName,
                null,
                [
                    'order_code' => $order->getOrderCode(),
                    'machine_id' => $machineId,
                    'machine_code' => $context['machine_code'],
                    'components' => array_map(
                        static fn (array $trigger): string => $trigger['rule']->getComponentCode(),
                        $triggers
                    ),
                    'source' => $manual ? 'MANUAL' : 'AUTOMATIC',
                ]
            );

            return [
                'action' => 'CREATED',
                'machine_id' => $machineId,
                'preventive_order_id' => $order->getId(),
                'order_code' => $order->getOrderCode(),
                'items' => count($items),
            ];
        });
    }

    /**
     * @return list<array{state:MachineComponentWearState, rule:MachineWearComponentRule, evaluation:array<string,mixed>}>
     */
    private function eligibleComponents(int $machineId, DateTimeImmutable $now, bool $manual): array
    {
        $triggers = [];
        foreach ($this->wearRepository->findActiveForMachine($machineId) as $state) {
            $rule = $this->ruleRepository->findById($state->getRuleId());
            if ($rule === null || !$rule->isActive()) {
                continue;
            }

            $evaluation = $this->evaluator->evaluate($rule, $state, $now);
            $eligible = $manual
                ? in_array($evaluation['stage'], [
                    WearAlertStage::WARNING_90,
                    WearAlertStage::CRITICAL_100,
                    WearAlertStage::CALENDAR_DUE,
                    WearAlertStage::DEFERRED_WAIT_100,
                    WearAlertStage::DEFERRED_MANUAL_ONLY,
                ], true)
                : (bool)$evaluation['is_trigger_eligible'];

            if ($eligible) {
                $triggers[] = ['state' => $state, 'rule' => $rule, 'evaluation' => $evaluation];
            }
        }

        return $triggers;
    }

    /**
     * @param array<string, mixed> $context
     * @param list<array{state:MachineComponentWearState, rule:MachineWearComponentRule, evaluation:array<string,mixed>}> $triggers
     */
    private function createOrder(
        array $context,
        array $triggers,
        DateTimeImmutable $now,
        bool $manual
    ): PreventiveOrder {
        $madrid = $now->setTimezone(new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE));
        $immediate = $manual;
        foreach ($triggers as $trigger) {
            if (in_array($trigger['evaluation']['stage'], [WearAlertStage::CRITICAL_100, WearAlertStage::CALENDAR_DUE], true)) {
                $immediate = true;
            }
        }

        $scheduledDate = $immediate
            ? $madrid->format('Y-m-d')
            : $madrid->modify('+3 days')->format('Y-m-d');
        $dueDate = (new DateTimeImmutable($scheduledDate, new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE)))
            ->modify('+2 days')
            ->format('Y-m-d');

        $data = [
            'machine_id' => (int)$context['machine_id'],
            'location_id' => (int)$context['location_id'],
            'assigned_technician_id' => null,
            'status' => 'PENDING_ASSIGNMENT',
            'order_type' => 'USAGE_WEAR',
            'scheduled_date' => $scheduledDate,
            'due_date' => $dueDate,
            'notes' => $manual
                ? 'Emisión manual de orden preventiva por desgaste real.'
                : 'Orden preventiva automática por desgaste real.',
        ];

        $lastException = null;
        for ($attempt = 1; $attempt <= self::ORDER_CODE_RETRY_ATTEMPTS; $attempt++) {
            try {
                $insert = fn (): PreventiveOrder => $this->orderRepository->create($data);

                // Un choque de order_code deja la transacción PostgreSQL
                // abortada; el savepoint permite reintentar con el siguiente
                // código sin perder la unidad de trabajo que creó la orden.
                return $this->transactionManager instanceof SavepointTransactionManagerInterface
                    ? $this->transactionManager->runInSavepoint($insert)
                    : $insert();
            } catch (PDOException $exception) {
                if ((string)$exception->getCode() !== '23505') {
                    throw $exception;
                }
                $lastException = $exception;
            }
        }

        throw new \RuntimeException(
            'No se pudo reservar order_code para la orden USAGE_WEAR.',
            0,
            $lastException
        );
    }

    /**
     * @param array{state:MachineComponentWearState, rule:MachineWearComponentRule, evaluation:array<string,mixed>} $trigger
     */
    private function buildItem(int $orderId, array $trigger): PreventiveOrderWearItem
    {
        $state = $trigger['state'];
        $rule = $trigger['rule'];
        $evaluation = $trigger['evaluation'];
        $stage = $evaluation['stage'];

        if ($stage === WearAlertStage::DEFERRED_WAIT_100) {
            $stage = WearAlertStage::WARNING_90;
        } elseif ($stage === WearAlertStage::DEFERRED_MANUAL_ONLY) {
            $stage = WearAlertStage::CRITICAL_100;
        }

        $spare = $rule->getSparePartId() !== null
            ? $this->gateway->findActiveSparePart($rule->getSparePartId())
            : null;

        return new PreventiveOrderWearItem(
            null,
            $orderId,
            (int)$state->getId(),
            (int)$rule->getId(),
            $rule->getComponentCode(),
            $rule->getComponentName(),
            $rule->getCycleLimit(),
            $rule->getWarningThresholdPct(),
            (int)$evaluation['effective_cycles'],
            (int)$evaluation['days_since_reset'],
            $stage,
            UsageWearItemOutcome::PENDING,
            $rule->getSparePartId(),
            $spare !== null ? (string)$spare['part_code'] : null,
            $spare !== null ? (string)$spare['name'] : null,
            $rule->getMaxIntervalDays()
        );
    }

    /**
     * @param array<string, mixed> $context
     * @param list<array{state:MachineComponentWearState, rule:MachineWearComponentRule, evaluation:array<string,mixed>}> $triggers
     */
    private function enqueueCoordinationNotice(PreventiveOrder $order, array $context, array $triggers): void
    {
        $codes = array_map(
            static fn (array $trigger): string => $trigger['rule']->getComponentCode(),
            $triggers
        );

        $this->outbox->enqueue(new NotificationOutboxItem(
            id: null,
            incidentId: null,
            channel: NotificationChannel::EMAIL,
            priority: NotificationPriority::STANDARD,
            template: NotificationTemplate::USAGE_WEAR_PREVENTIVE_TRIGGERED,
            recipient: 'coordinacion@vendguard.es',
            recipientRole: 'COORDINATOR',
            recipientUserId: null,
            recipientLocationId: null,
            subject: sprintf('Orden preventiva por desgaste · %s', $order->getOrderCode()),
            payload: [
                'preventive_order_id' => $order->getId(),
                'order_code' => $order->getOrderCode(),
                'machine_id' => $order->getMachineId(),
                'machine_code' => (string)$context['machine_code'],
                'components' => $codes,
                'scheduled_date' => $order->getScheduledDate(),
                'due_date' => $order->getDueDate(),
            ],
            dedupKey: 'usage_wear_order_' . $order->getId()
        ));
    }

    /**
     * @param array<string, mixed>|null $previous
     * @param array<string, mixed> $current
     */
    private function audit(
        int $orderId,
        string $action,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?array $previous,
        array $current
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
            $current
        ));
    }
}
