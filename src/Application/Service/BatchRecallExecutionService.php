<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use RuntimeException;
use VendGuard\Core\Domain\Enum\BatchRecallDisposalMethod;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetType;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallForbiddenException;
use VendGuard\Core\Domain\Exception\BatchRecallNotFoundException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;
use VendGuard\Core\Domain\Model\SanitarySpoilageRecord;
use VendGuard\Core\Domain\Repository\BatchRecallCampaignRepositoryInterface;
use VendGuard\Core\Domain\Repository\BatchRecallGatewayInterface;
use VendGuard\Core\Domain\Repository\BatchRecallTargetRepositoryInterface;
use VendGuard\Core\Domain\Repository\SanitarySpoilageRecordRepositoryInterface;
use VendGuard\Core\Domain\Repository\TransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UserRepositoryInterface;
use VendGuard\Core\Service\BatchRecallValidator;

/**
 * BatchRecallExecutionService
 *
 * Casos de uso de campo de la retirada sanitaria (Módulo 41, RF-03, RF-04,
 * D1, Q1–Q3, Q6, QA-1, QA-5, Art. II, III.3, V.1, V.4 y V.5).
 *
 * **Una sola retirada por máquina (Q1=A).** Si varias campañas tienen objetivos
 * `PENDING` en la misma máquina, el operario abre una única Acta M29 y reparte
 * las unidades por campaña. El acta se vincula a todas las campañas y el vaciado
 * cubre la unión de todos los carriles detectados (Q3=A).
 *
 * **Autoridad sanitaria (QA-1).** Un Reponedor solo puede levantar una cuarentena
 * que haya aplicado el recall. Si la cuarentena era previa y ajena, exige un
 * Técnico activo; Coordinación puede designar al ejecutor, pero no saltarse la
 * guarda.
 *
 * **C1 acotado (Q6=A).** Solo una avería correctiva `L2_SAT` abierta bloquea la
 * reapertura. Un aviso operativo no impide retirar el lote.
 *
 * **Certificado.** El acta nace con `quarantine_origin = BATCH_RECALL`, código
 * `ACTA-MERMA-AAAA-NNNN`, certificado `CERT-AAAA-NNNN` y restituye la máquina a
 * `OK` en la misma transacción.
 *
 * **Furgoneta y M33.** `VAN_STOCK` deja el saldo a cero sin borrar la fila y
 * congela la pérdida. `purgeOrderItem` da de baja lógica la línea bloqueada y
 * solo cancela la orden completa si no quedan líneas activas vivas (QA-5).
 *
 * Dogma Vanilla: PHP 8.2+ puro, depende solo de puertos y motores puros.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class BatchRecallExecutionService
{
    public const ACTION_EXECUTE_MACHINE = 'EXECUTE_BATCH_RECALL_MACHINE';
    public const ACTION_EXECUTE_VAN_STOCK = 'EXECUTE_BATCH_RECALL_VAN_STOCK';
    public const ACTION_PURGE_ORDER_ITEM = 'PURGE_BATCH_RECALL_ORDER_ITEM';

    private const ROLE_RESTOCKER = 'RESTOCKER';
    private const ROLE_TECHNICIAN = 'TECHNICIAN';
    private const ROLE_COORDINATOR = 'COORDINATOR';
    private const MADRID = 'Europe/Madrid';
    private const UTC = 'UTC';

    private BatchRecallCampaignRepositoryInterface $campaigns;
    private BatchRecallTargetRepositoryInterface $targets;
    private BatchRecallGatewayInterface $gateway;
    private UserRepositoryInterface $users;
    private SanitarySpoilageRecordRepositoryInterface $records;
    private TransactionManagerInterface $transactions;
    private AuditLogger $audit;

    public function __construct(
        BatchRecallCampaignRepositoryInterface $campaigns,
        BatchRecallTargetRepositoryInterface $targets,
        BatchRecallGatewayInterface $gateway,
        UserRepositoryInterface $users,
        SanitarySpoilageRecordRepositoryInterface $records,
        TransactionManagerInterface $transactions,
        ?AuditLogger $audit = null
    ) {
        $this->campaigns = $campaigns;
        $this->targets = $targets;
        $this->gateway = $gateway;
        $this->users = $users;
        $this->records = $records;
        $this->transactions = $transactions;
        $this->audit = $audit ?? new AuditLogger();
    }

    /**
     * Retirada unificada de todos los objetivos de máquina de una misma máquina.
     *
     * @param array<string, mixed> $payload campaign_allocations[], o
     *   discarded_units_count para una sola campaña; empty_machine_confirmed,
     *   disposal_method, lecturas térmicas, sanitary_notes y evidence_photo_url.
     *
     * @return array<string, mixed>
     *
     * @throws BatchRecallConflictException|BatchRecallForbiddenException|BatchRecallNotFoundException
     * @throws BatchRecallValidationException
     */
    public function executeMachineRecall(
        int $machineId,
        array $payload,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $actorRole = strtoupper(trim($actorRole));
        $this->assertMachineActorRole($actorRole);

        return $this->transactions->runInTransaction(function () use (
            $machineId,
            $payload,
            $actorId,
            $actorRole,
            $actorName
        ): array {
            [$executorId, $executorRole] = $this->resolveMachineExecutor($payload, $actorId, $actorRole);

            $machine = $this->gateway->lockMachine($machineId);
            if ($machine === null) {
                throw BatchRecallNotFoundException::machine($machineId);
            }
            if (($machine['is_active'] ?? false) !== true || ($machine['is_deleted'] ?? false) === true) {
                throw BatchRecallConflictException::machineInactive($machineId);
            }

            $pending = $this->targets->findPendingMachineTargetsByMachine($machineId);
            if ($pending === [] || strtoupper((string)($machine['sanitary_status'] ?? '')) !== 'QUARANTINE') {
                throw BatchRecallConflictException::noActiveRecallForMachine($machineId);
            }

            if ($executorRole === self::ROLE_RESTOCKER) {
                if ($this->gateway->findMachineCoverage($machineId) !== $executorId) {
                    throw BatchRecallForbiddenException::machineOutsideRestockerZones($machineId);
                }

                $anyAppliedByRecall = false;
                foreach ($pending as $target) {
                    if ($target->isQuarantineAppliedByRecall()) {
                        $anyAppliedByRecall = true;
                        break;
                    }
                }
                if (!$anyAppliedByRecall) {
                    throw BatchRecallConflictException::priorNonRecallQuarantineRequiresTechnician($machineId);
                }
            }

            if ($this->gateway->hasOpenL2SatIncident($machineId)) {
                throw BatchRecallConflictException::openCorrectiveIncidentBlocksRelease($machineId);
            }

            $campaignIds = [];
            foreach ($pending as $target) {
                $campaignIds[$target->getCampaignId()] = true;
            }
            $campaignIds = array_keys($campaignIds);
            sort($campaignIds);

            $campaigns = [];
            foreach ($campaignIds as $campaignId) {
                $this->gateway->lockCampaign($campaignId);
                $campaign = $this->campaigns->findById($campaignId);
                if ($campaign === null) {
                    throw new BatchRecallNotFoundException($campaignId);
                }
                if (!$campaign->getStatus()->isActive()) {
                    throw BatchRecallConflictException::terminal($campaign->getRecallCode(), $campaign->getStatus()->value);
                }
                $campaigns[$campaignId] = $campaign;
            }

            $allocations = $this->resolveAllocations($payload, $campaignIds);

            $temperatures = BatchRecallValidator::validateTemperatures(
                $payload,
                (string)($machine['machine_type'] ?? '')
            );
            $notes = BatchRecallValidator::validateSanitaryNotes((string)($payload['sanitary_notes'] ?? ''));
            $photoUrl = $this->validateEvidencePhotoUrl($payload);
            $disposal = $this->resolveDisposalMethod(
                (string)($payload['disposal_method'] ?? ''),
                $allocations['total_units']
            );

            $batchCodes = [];
            foreach ($campaigns as $campaign) {
                $batchCodes[$campaign->getBatchCode()] = true;
            }
            $batchCodes = array_keys($batchCodes);
            sort($batchCodes);
            $affectedBatchCodes = $allocations['total_units'] === 0
                ? 'Sin stock afectado'
                : implode(', ', $batchCodes);

            $lossByCampaign = [];
            $totalLoss = 0.0;
            foreach ($allocations['campaign_allocations'] as $campaignId => $units) {
                $campaign = $campaigns[$campaignId];
                $unitCost = $campaign->getUnitCostSnapshotEur() > 0.0
                    ? $campaign->getUnitCostSnapshotEur()
                    : 2.50;
                $loss = $units === 0 ? 0.0 : round($units * $unitCost, 2);
                if ($loss > BatchRecallMachineTarget::MAX_LOSS_EUR) {
                    throw BatchRecallValidationException::invalidLoss(
                        sprintf('La pérdida de la campaña %d supera el máximo de %.2f €.', $campaignId, BatchRecallMachineTarget::MAX_LOSS_EUR),
                        ['campaign_id' => $campaignId, 'loss_eur' => $loss]
                    );
                }
                $lossByCampaign[$campaignId] = $loss;
                $totalLoss += $loss;
            }

            $prior = $this->gateway->findPriorNonRecallQuarantineEpisodes($machineId);
            $priorLink = $prior[0] ?? [];

            $year = (int)(new DateTimeImmutable('now', new DateTimeZone(self::MADRID)))->format('Y');
            $recordCode = $this->records->nextRecordCode($year);
            $certificateCode = $this->records->nextCertificateCode($year);

            $record = $this->records->create([
                'record_code' => $recordCode,
                'machine_id' => $machineId,
                'incident_id' => $priorLink['incident_id'] ?? null,
                'maintenance_order_id' => $priorLink['maintenance_order_id'] ?? null,
                'technician_id' => $executorId,
                'registered_by' => $actorId,
                'quarantine_origin' => SanitarySpoilageRecord::QUARANTINE_ORIGIN_BATCH_RECALL,
                'discarded_units_count' => $allocations['total_units'],
                'empty_machine_confirmed' => $allocations['empty_machine_confirmed'],
                'affected_batch_codes' => $affectedBatchCodes,
                'cabin_temp_at_removal' => $temperatures['cabin_temp_at_removal'],
                'restored_stabilized_temp_c' => $temperatures['restored_stabilized_temp_c'],
                'disposal_method' => $disposal->value,
                'evidence_photo_url' => $photoUrl,
                'sanitary_notes' => $notes,
                'estimated_merchandise_loss_eur' => round($totalLoss, 2),
                'certificate_code' => $certificateCode,
            ]);

            $recordId = $record->getId();
            if ($recordId === null) {
                throw new RuntimeException('El acta APPCC de la retirada se insertó sin clave primaria.');
            }

            $lift = $this->records->completePendingReinspectionAndRestoreMachineOk(
                $machineId,
                $executorId,
                $temperatures['restored_stabilized_temp_c'],
                $certificateCode,
                $notes
            );
            $this->gateway->setMachineSanitaryStatus($machineId, 'OK');

            $slotCodes = [];
            foreach ($pending as $target) {
                foreach ($target->getDetectedSlotCodes() as $slotCode) {
                    $slotCodes[$slotCode] = true;
                }
            }
            $slotCodes = array_keys($slotCodes);
            sort($slotCodes);
            $vacuumed = $this->gateway->vacuumSlots($machineId, $slotCodes);

            $resolvedAt = $this->now();
            $resolvedTargets = [];
            foreach ($pending as $target) {
                $campaignId = $target->getCampaignId();
                $resolved = $target->resolve(
                    $recordId,
                    $allocations['campaign_allocations'][$campaignId],
                    $lossByCampaign[$campaignId],
                    $executorId,
                    $resolvedAt
                );
                if (!$this->targets->resolveMachineTarget($resolved)) {
                    throw BatchRecallConflictException::targetAlreadyClosed(
                        (int)($target->getId() ?? 0),
                        $target->getStatus()->value
                    );
                }
                $resolvedTargets[] = $resolved;
            }

            $targetRows = $actorRole === self::ROLE_COORDINATOR
                ? array_map(static fn (BatchRecallMachineTarget $target): array => $target->toCoordinatorArray(), $resolvedTargets)
                : array_map(static fn (BatchRecallMachineTarget $target): array => $target->toRestockerArray(), $resolvedTargets);

            $this->auditEvent(
                AuditEvent::ENTITY_BATCH_RECALL_MACHINE_TARGET,
                (int)($pending[0]->getId() ?? 0),
                self::ACTION_EXECUTE_MACHINE,
                ['machine_id' => $machineId, 'status' => 'PENDING'],
                [
                    'machine_id' => $machineId,
                    'machine_code' => (string)($machine['machine_code'] ?? ''),
                    'recall_codes' => array_values(array_map(
                        static fn (BatchRecallCampaign $campaign): string => $campaign->getRecallCode(),
                        $campaigns
                    )),
                    'target_ids' => array_values(array_map(
                        static fn (BatchRecallMachineTarget $target): int => (int)$target->getId(),
                        $pending
                    )),
                    'spoilage_record_id' => $recordId,
                    'record_code' => $record->getRecordCode(),
                    'certificate_code' => $certificateCode,
                    'units' => $allocations['total_units'],
                    'vacuumed_slots' => $vacuumed,
                    'machine_sanitary_status' => 'OK',
                ],
                $actorId,
                $actorRole,
                $actorName
            );

            return [
                'spoilage_record' => $actorRole === self::ROLE_COORDINATOR
                    ? $record->toCoordinatorArray()
                    : $record->toPublicArray(),
                'certificate' => [
                    'certificate_id' => $lift['certificate_id'] ?? null,
                    'certificate_code' => $lift['certificate_code'] ?? $certificateCode,
                    'valid_until' => $lift['valid_until'] ?? null,
                ],
                'machine' => [
                    'machine_id' => $machineId,
                    'machine_code' => (string)($machine['machine_code'] ?? ''),
                    'sanitary_status' => 'OK',
                ],
                'targets' => $targetRows,
                'totals' => [
                    'units' => $allocations['total_units'],
                    'targets' => count($resolvedTargets),
                    'vacuumed_slots' => $vacuumed,
                ],
            ];
        });
    }

    /**
     * Retirada física del saldo de una furgoneta (RF-04.1, QA-3, Art. V.4).
     *
     * @param array<string, mixed> $payload
     *
     * @return array<string, mixed>
     *
     * @throws BatchRecallConflictException|BatchRecallForbiddenException|BatchRecallNotFoundException
     * @throws BatchRecallValidationException
     */
    public function executeVanStockRecall(
        int $targetId,
        array $payload,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $actorRole = strtoupper(trim($actorRole));
        if (!in_array($actorRole, [self::ROLE_RESTOCKER, self::ROLE_COORDINATOR], true)) {
            throw BatchRecallForbiddenException::restockerRequired($actorRole);
        }

        return $this->transactions->runInTransaction(function () use (
            $targetId,
            $payload,
            $actorId,
            $actorRole,
            $actorName
        ): array {
            $target = $this->targets->findVanTargetById($targetId);
            if ($target === null) {
                throw BatchRecallNotFoundException::target($targetId);
            }
            if ($target->getTargetType() !== BatchRecallVanTargetType::VAN_STOCK
                || $target->getStatus() !== BatchRecallVanTargetStatus::PENDING) {
                throw BatchRecallConflictException::vanTargetNotApplicable($targetId, 'no es un VAN_STOCK PENDING');
            }

            $campaign = $this->campaigns->findById($target->getCampaignId());
            if ($campaign === null) {
                throw new BatchRecallNotFoundException($target->getCampaignId());
            }
            if (!$campaign->getStatus()->isActive()) {
                throw BatchRecallConflictException::terminal($campaign->getRecallCode(), $campaign->getStatus()->value);
            }
            $this->gateway->lockCampaign($campaign->getId() ?? 0);

            [$executorId, $executorRole] = $this->resolveVanExecutor($payload, $target, $actorId, $actorRole);
            if ($executorRole === self::ROLE_RESTOCKER && $actorRole === self::ROLE_RESTOCKER
                && $target->getRestockerId() !== $actorId) {
                throw BatchRecallForbiddenException::targetOfAnotherRestocker($target->getRestockerId());
            }

            $vanStockId = $target->getVanStockId();
            if ($vanStockId === null) {
                throw BatchRecallConflictException::vanTargetNotApplicable($targetId, 'carece de van_stock_id');
            }
            $this->gateway->lockVanStock($vanStockId);

            $withdrawn = $this->normalizeNonNegativeInt($payload['withdrawn_units_count'] ?? null, 'withdrawn_units_count', BatchRecallVanTarget::MAX_UNITS);
            $emptyConfirmed = (bool)($payload['empty_stock_confirmed'] ?? false);
            try {
                $disposal = BatchRecallDisposalMethod::fromString((string)($payload['disposal_method'] ?? ''));
            } catch (InvalidArgumentException $exception) {
                throw BatchRecallValidationException::invalidDisposalMethod($exception->getMessage());
            }
            if ($disposal->isOrderLineCancellation()) {
                throw BatchRecallValidationException::invalidDisposalMethod('ORDER_LINE_BLOCKED_CANCELLED no aplica a una furgoneta.');
            }

            $notes = BatchRecallValidator::validateSanitaryNotes((string)($payload['sanitary_notes'] ?? ''));
            $photoUrl = $this->validateEvidencePhotoUrl($payload);
            $resolvedAt = $this->now();

            $resolved = $target->resolveVanStock(
                $withdrawn,
                $emptyConfirmed,
                $disposal,
                $photoUrl,
                $notes,
                $executorId,
                $actorId,
                $resolvedAt
            );

            if (!$this->gateway->zeroVanStock($vanStockId)) {
                throw BatchRecallConflictException::vanTargetNotApplicable($targetId, 'no se pudo poner el saldo a cero');
            }
            if (!$this->targets->resolveVanTarget($resolved)) {
                throw BatchRecallConflictException::targetAlreadyClosed($targetId, $target->getStatus()->value);
            }

            $this->auditEvent(
                AuditEvent::ENTITY_BATCH_RECALL_VAN_TARGET,
                $targetId,
                self::ACTION_EXECUTE_VAN_STOCK,
                ['status' => $target->getStatus()->value, 'quantity_detected' => $target->getDetectedQty()],
                [
                    'campaign_id' => $target->getCampaignId(),
                    'van_stock_id' => $vanStockId,
                    'restocker_id' => $target->getRestockerId(),
                    'executor_user_id' => $executorId,
                    'withdrawn_units_count' => $withdrawn,
                    'estimated_loss_eur' => $resolved->getEstimatedLossEur(),
                    'status' => $resolved->getStatus()->value,
                ],
                $actorId,
                $actorRole,
                $actorName
            );

            return [
                'target' => $actorRole === self::ROLE_COORDINATOR
                    ? $resolved->toCoordinatorArray()
                    : $resolved->toRestockerArray(),
                'van_stock_id' => $vanStockId,
                'quantity_available' => 0,
            ];
        });
    }

    /**
     * Depuración de una línea M33 bloqueada (RF-04.2, Q2=A, QA-5).
     *
     * @param array<string, mixed> $payload purge_reason.
     *
     * @return array<string, mixed>
     *
     * @throws BatchRecallConflictException|BatchRecallForbiddenException|BatchRecallNotFoundException
     * @throws BatchRecallValidationException
     */
    public function purgeOrderItem(
        int $targetId,
        array $payload,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        if (strtoupper(trim($actorRole)) !== self::ROLE_COORDINATOR) {
            throw BatchRecallForbiddenException::coordinatorRequired($actorRole);
        }

        return $this->transactions->runInTransaction(function () use (
            $targetId,
            $payload,
            $actorId,
            $actorName
        ): array {
            $target = $this->targets->findVanTargetById($targetId);
            if ($target === null) {
                throw BatchRecallNotFoundException::target($targetId);
            }
            if ($target->getTargetType() !== BatchRecallVanTargetType::LOADING_ORDER_ITEM
                || $target->getStatus() !== BatchRecallVanTargetStatus::PENDING) {
                throw BatchRecallConflictException::vanTargetNotApplicable($targetId, 'no es una línea LOADING_ORDER_ITEM PENDING');
            }

            $campaign = $this->campaigns->findById($target->getCampaignId());
            if ($campaign === null) {
                throw new BatchRecallNotFoundException($target->getCampaignId());
            }
            if (!$campaign->getStatus()->isActive()) {
                throw BatchRecallConflictException::terminal($campaign->getRecallCode(), $campaign->getStatus()->value);
            }

            $orderId = $target->getLoadingOrderId();
            if ($orderId === null) {
                throw BatchRecallConflictException::vanTargetNotApplicable($targetId, 'carece de orden M33');
            }
            $order = $this->gateway->lockLoadingOrder($orderId);
            $orderStatus = strtoupper((string)($order['status'] ?? ''));
            if (!in_array($orderStatus, ['PENDING_PICKING', 'DISPATCHED'], true)) {
                throw BatchRecallConflictException::orderNotPurgeable($orderId, $orderStatus !== '' ? $orderStatus : 'UNKNOWN');
            }

            $reason = BatchRecallValidator::validatePurgeReason((string)($payload['purge_reason'] ?? ''));
            $resolvedAt = $this->now();

            $deactivatedOrder = $this->targets->deactivateLoadingOrderItem((int)$target->getLoadingOrderItemId());
            if ($deactivatedOrder === null || $deactivatedOrder !== $orderId) {
                throw BatchRecallConflictException::orderNotPurgeable($orderId, 'LINE_NOT_DEACTIVATED');
            }

            $remaining = $this->gateway->countRemainingActiveOrderItems($orderId);
            $cancelled = false;
            if ($remaining === 0) {
                $cancelled = $this->gateway->cancelLoadingOrder($orderId, $actorId, $reason, $resolvedAt);
                if (!$cancelled) {
                    throw BatchRecallConflictException::orderNotPurgeable($orderId, $orderStatus);
                }
            }

            $resolved = $target->resolveOrderLine($actorId, $resolvedAt);
            if (!$this->targets->resolveVanTarget($resolved)) {
                throw BatchRecallConflictException::targetAlreadyClosed($targetId, $target->getStatus()->value);
            }

            $this->auditEvent(
                AuditEvent::ENTITY_BATCH_RECALL_VAN_TARGET,
                $targetId,
                self::ACTION_PURGE_ORDER_ITEM,
                ['status' => $target->getStatus()->value],
                [
                    'campaign_id' => $target->getCampaignId(),
                    'loading_order_id' => $orderId,
                    'loading_order_item_id' => $target->getLoadingOrderItemId(),
                    'order_cancelled' => $cancelled,
                    'remaining_active_items' => $remaining,
                    'purge_reason' => $reason,
                    'status' => $resolved->getStatus()->value,
                ],
                $actorId,
                self::ROLE_COORDINATOR,
                $actorName
            );

            return [
                'target' => $resolved->toCoordinatorArray(),
                'loading_order_id' => $orderId,
                'order_cancelled' => $cancelled,
                'remaining_active_items' => $remaining,
            ];
        });
    }

    /**
     * @param array<string, mixed> $payload
     *
     * @return array{0:int, 1:string}
     *
     * @throws BatchRecallValidationException|BatchRecallForbiddenException
     */
    private function resolveMachineExecutor(array $payload, int $actorId, string $actorRole): array
    {
        if ($actorRole === self::ROLE_COORDINATOR) {
            $executorId = (int)($payload['executor_user_id'] ?? 0);
            if ($executorId <= 0) {
                throw BatchRecallValidationException::executorUserRequired();
            }
            $executor = $this->users->findById($executorId, true);
            if ($executor === null) {
                throw BatchRecallValidationException::executorUserRequired();
            }
            $role = strtoupper($executor->getRole()->value);
            if (!in_array($role, [self::ROLE_RESTOCKER, self::ROLE_TECHNICIAN], true)) {
                throw BatchRecallValidationException::executorUserRequired();
            }

            return [$executorId, $role];
        }

        $actor = $this->users->findById($actorId, true);
        if ($actor === null || strtoupper($actor->getRole()->value) !== $actorRole) {
            throw BatchRecallForbiddenException::accessForbidden(
                'El actor no existe, está inactivo o no coincide con el rol declarado.',
                ['actor_id' => $actorId, 'role' => $actorRole]
            );
        }

        return [$actorId, $actorRole];
    }

    /**
     * @param array<string, mixed> $payload
     * @return array{0:int, 1:string}
     *
     * @throws BatchRecallValidationException|BatchRecallForbiddenException
     */
    private function resolveVanExecutor(
        array $payload,
        BatchRecallVanTarget $target,
        int $actorId,
        string $actorRole
    ): array {
        if ($actorRole === self::ROLE_COORDINATOR) {
            $executorId = (int)($payload['executor_user_id'] ?? $target->getRestockerId());
            $executor = $this->users->findById($executorId, true);
            if ($executor === null || strtoupper($executor->getRole()->value) !== self::ROLE_RESTOCKER) {
                throw BatchRecallValidationException::executorUserRequired();
            }

            return [$executorId, self::ROLE_RESTOCKER];
        }

        if ($target->getRestockerId() !== $actorId) {
            throw BatchRecallForbiddenException::targetOfAnotherRestocker($target->getRestockerId());
        }
        $actor = $this->users->findById($actorId, true);
        if ($actor === null || strtoupper($actor->getRole()->value) !== self::ROLE_RESTOCKER) {
            throw BatchRecallForbiddenException::restockerRequired($actorRole);
        }

        return [$actorId, self::ROLE_RESTOCKER];
    }

    /**
     * @param array<string, mixed> $payload
     * @param list<int> $campaignIds
     *
     * @return array{campaign_allocations:array<int,int>, total_units:int, empty_machine_confirmed:bool}
     *
     * @throws BatchRecallValidationException
     */
    private function resolveAllocations(array $payload, array $campaignIds): array
    {
        $raw = $payload['campaign_allocations'] ?? null;
        $empty = (bool)($payload['empty_machine_confirmed'] ?? false);

        if (count($campaignIds) === 1 && (!is_array($raw) || $raw === [])) {
            $raw = [[
                'campaign_id' => $campaignIds[0],
                'units' => (int)($payload['discarded_units_count'] ?? 0),
            ]];
        }
        if (!is_array($raw)) {
            $raw = [];
        }

        return BatchRecallValidator::validateCampaignAllocations($raw, $campaignIds, $empty);
    }

    /**
     * @param array<string, mixed> $payload
     *
     * @throws BatchRecallValidationException
     */
    private function validateEvidencePhotoUrl(array $payload): string
    {
        $url = trim((string)($payload['evidence_photo_url'] ?? ''));
        $length = mb_strlen($url);
        if ($length < 5 || $length > 255) {
            throw BatchRecallValidationException::invalidEvidencePhoto(
                'La foto de evidencia exige una referencia de 5 a 255 caracteres (Art. V.5); el archivo se valida por magic bytes al subirlo.'
            );
        }

        return $url;
    }

    /**
     * @throws BatchRecallValidationException
     */
    private function resolveDisposalMethod(string $raw, int $totalUnits): BatchRecallDisposalMethod
    {
        try {
            $method = BatchRecallDisposalMethod::fromString($raw);
        } catch (InvalidArgumentException $exception) {
            throw BatchRecallValidationException::invalidDisposalMethod($exception->getMessage());
        }

        if ($method->isOrderLineCancellation()) {
            throw BatchRecallValidationException::invalidDisposalMethod(
                'ORDER_LINE_BLOCKED_CANCELLED solo aplica a la depuración de una línea M33.'
            );
        }

        if ($totalUnits === 0 && !$method->isNotApplicableEmpty()) {
            throw BatchRecallValidationException::invalidDisposalMethod(
                'Una máquina vacía exige el método NOT_APPLICABLE_EMPTY.'
            );
        }
        if ($totalUnits > 0 && !$method->requiresWithdrawnUnits()) {
            throw BatchRecallValidationException::invalidDisposalMethod(
                'Una retirada con unidades exige un método de destrucción del Acta M29.'
            );
        }

        return $method;
    }

    private function assertMachineActorRole(string $role): void
    {
        if (!in_array($role, [self::ROLE_RESTOCKER, self::ROLE_TECHNICIAN, self::ROLE_COORDINATOR], true)) {
            throw BatchRecallForbiddenException::accessForbidden(
                sprintf('El rol «%s» no puede ejecutar la retirada de una máquina.', $role),
                ['role' => $role]
            );
        }
    }

    /**
     * @throws BatchRecallValidationException
     */
    private function normalizeNonNegativeInt(mixed $raw, string $field, int $max): int
    {
        $value = is_int($raw) ? $raw : (is_string($raw) && preg_match('/^\d+$/', trim($raw)) === 1 ? (int)trim($raw) : null);
        if ($value === null || $value < 0 || $value > $max) {
            throw BatchRecallValidationException::invalidUnits($field, is_numeric($raw) ? (int)$raw : 0, 0, $max);
        }

        return $value;
    }

    /**
     * @param array<string, mixed>|null $previous
     * @param array<string, mixed> $new
     */
    private function auditEvent(
        string $entityType,
        int $entityId,
        string $action,
        ?array $previous,
        array $new,
        int $actorId,
        string $actorRole,
        string $actorName
    ): void {
        $this->audit->logEvent(new AuditEvent(
            null,
            $entityType,
            $entityId,
            $action,
            $actorId,
            $actorRole,
            $actorName,
            $previous,
            $new
        ));
    }

    private function now(): string
    {
        return (new DateTimeImmutable('now', new DateTimeZone(self::UTC)))->format('c');
    }
}
