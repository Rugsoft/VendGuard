<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Exception;

use DomainException;
use Throwable;

/**
 * BatchRecallConflictException
 *
 * Conflicto de estado de la retirada sanitaria de lotes (Módulo 41, RF-02,
 * RF-05–RF-08, QA-4, QA-5, QA-9, Art. II y Art. III.3).
 *
 * El dato puede ser válido y el choque nace del estado: una segunda campaña
 * activa para el mismo producto y lote, un cierre con objetivos pendientes, una
 * cancelación con retiradas resueltas, una campaña terminal, un objetivo ya
 * cerrado o una carga de lote retirado. Todos se traducen a `409 Conflict` con
 * código funcional estable.
 *
 * Dogma Vanilla: PHP 8.2+ puro, excepción de dominio sin dependencias.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class BatchRecallConflictException extends DomainException
{
    public const HTTP_STATUS = 409;
    public const ERROR_CODE = 'BATCH_RECALL_CONFLICT';

    public const BATCH_RECALL_ALREADY_ACTIVE = 'BATCH_RECALL_ALREADY_ACTIVE';
    public const RECALL_HAS_PENDING_TARGETS = 'RECALL_HAS_PENDING_TARGETS';
    public const RECALL_HAS_RESOLVED_TARGETS = 'RECALL_HAS_RESOLVED_TARGETS';
    public const RECALL_TERMINAL = 'RECALL_TERMINAL';
    public const BATCH_RECALL_TARGET_ALREADY_CLOSED = 'BATCH_RECALL_TARGET_ALREADY_CLOSED';
    public const RECALLED_BATCH_FORBIDDEN = 'RECALLED_BATCH_FORBIDDEN';
    public const PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN = 'PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN';
    public const MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE = 'MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE';
    public const ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER = 'ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER';
    public const ACTIVE_BATCH_RECALL_PENDING = 'ACTIVE_BATCH_RECALL_PENDING';
    public const OFFLINE_VISIT_CONFLICT = 'OFFLINE_VISIT_CONFLICT';
    public const NO_ACTIVE_BATCH_RECALL_FOR_MACHINE = 'NO_ACTIVE_BATCH_RECALL_FOR_MACHINE';
    public const MACHINE_INACTIVE = 'MACHINE_INACTIVE';
    public const OPEN_CORRECTIVE_INCIDENT_BLOCKS_RELEASE = 'OPEN_CORRECTIVE_INCIDENT_BLOCKS_RELEASE';
    public const VAN_TARGET_NOT_APPLICABLE = 'VAN_TARGET_NOT_APPLICABLE';
    public const ORDER_NOT_PURGEABLE = 'ORDER_NOT_PURGEABLE';

    private string $errorCode;

    private int $httpStatusCode;

    private ?string $field;

    /** @var array<string, mixed> */
    private array $details;

    /**
     * @param array<string, mixed> $details Contexto del conflicto, nunca secretos.
     */
    public function __construct(
        string $message,
        string $errorCode = self::ERROR_CODE,
        array $details = [],
        ?string $field = null,
        int $httpStatusCode = self::HTTP_STATUS,
        ?Throwable $previous = null
    ) {
        parent::__construct($message, $httpStatusCode, $previous);
        $this->errorCode = $errorCode;
        $this->httpStatusCode = $httpStatusCode;
        $this->field = $field;
        $this->details = $details;
    }

    public function getErrorCode(): string
    {
        return $this->errorCode;
    }

    public function getHttpStatusCode(): int
    {
        return $this->httpStatusCode;
    }

    public function getField(): ?string
    {
        return $this->field;
    }

    /**
     * @return array<string, mixed>
     */
    public function getDetails(): array
    {
        return $this->details;
    }

    public static function alreadyActive(int $productId, string $batchCode): self
    {
        return new self(
            sprintf(
                'Ya existe una campaña ACTIVE para el producto %d y el lote «%s» (409 BATCH_RECALL_ALREADY_ACTIVE).',
                $productId,
                $batchCode
            ),
            self::BATCH_RECALL_ALREADY_ACTIVE,
            ['product_id' => $productId, 'batch_code' => $batchCode],
            'batch_code'
        );
    }

    /**
     * @param list<int> $pendingTargetIds
     */
    public static function hasPendingTargets(array $pendingTargetIds): self
    {
        return new self(
            'La campaña no puede cerrarse mientras existan objetivos PENDING (409 RECALL_HAS_PENDING_TARGETS).',
            self::RECALL_HAS_PENDING_TARGETS,
            ['pending_target_ids' => $pendingTargetIds],
            'status'
        );
    }

    /**
     * @param list<int> $resolvedTargetIds
     */
    public static function hasResolvedTargets(array $resolvedTargetIds): self
    {
        return new self(
            'La campaña no puede anularse por falsa alarma si ya tiene retiradas resueltas (409 RECALL_HAS_RESOLVED_TARGETS).',
            self::RECALL_HAS_RESOLVED_TARGETS,
            ['resolved_target_ids' => $resolvedTargetIds],
            'status'
        );
    }

    public static function terminal(string $recallCode, string $status): self
    {
        return new self(
            sprintf(
                'La campaña «%s» está en estado terminal %s: no admite ninguna transición (Art. III.3).',
                $recallCode,
                $status
            ),
            self::RECALL_TERMINAL,
            ['recall_code' => $recallCode, 'status' => $status],
            'status'
        );
    }

    public static function targetAlreadyClosed(int $targetId, string $status): self
    {
        return new self(
            sprintf(
                'El objetivo %d ya está en %s: solo PENDING admite resolución (Art. III.3).',
                $targetId,
                $status
            ),
            self::BATCH_RECALL_TARGET_ALREADY_CLOSED,
            ['target_id' => $targetId, 'status' => $status],
            'status'
        );
    }

    public static function priorNonRecallQuarantineRequiresTechnician(int $machineId): self
    {
        return new self(
            'La cuarentena de la máquina existía antes de la retirada y no la aplicó esta campaña: exige un TECHNICIAN activo (409 PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN, QA-1).',
            self::PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN,
            ['machine_id' => $machineId],
            'executor_user_id'
        );
    }

    public static function machineInactive(int $machineId): self
    {
        return new self(
            sprintf('La máquina %d está inactiva o dada de baja: no puede ejecutar una retirada sanitaria.', $machineId),
            self::MACHINE_INACTIVE,
            ['machine_id' => $machineId],
            'machine_id'
        );
    }

    public static function noActiveRecallForMachine(int $machineId): self
    {
        return new self(
            sprintf('La máquina %d no está en cuarentena con objetivos PENDING de una campaña ACTIVE (409 NO_ACTIVE_BATCH_RECALL_FOR_MACHINE).', $machineId),
            self::NO_ACTIVE_BATCH_RECALL_FOR_MACHINE,
            ['machine_id' => $machineId],
            'machine_id'
        );
    }

    public static function openCorrectiveIncidentBlocksRelease(int $machineId): self
    {
        return new self(
            sprintf('La máquina %d conserva una avería L2_SAT abierta: resuélvala antes de levantar la cuarentena por retirada (409 OPEN_CORRECTIVE_INCIDENT_BLOCKS_RELEASE, Q6=A).', $machineId),
            self::OPEN_CORRECTIVE_INCIDENT_BLOCKS_RELEASE,
            ['machine_id' => $machineId],
            'machine_id'
        );
    }

    public static function vanTargetNotApplicable(int $targetId, string $reason): self
    {
        return new self(
            sprintf('El objetivo de furgoneta %d no admite esta retirada: %s (409 VAN_TARGET_NOT_APPLICABLE).', $targetId, $reason),
            self::VAN_TARGET_NOT_APPLICABLE,
            ['target_id' => $targetId, 'reason' => $reason],
            'target_id'
        );
    }

    public static function orderNotPurgeable(int $orderId, string $status): self
    {
        return new self(
            sprintf('La orden M33 %d está en %s y no admite depuración de línea (409 ORDER_NOT_PURGEABLE).', $orderId, $status),
            self::ORDER_NOT_PURGEABLE,
            ['order_id' => $orderId, 'status' => $status],
            'order_id'
        );
    }

    public static function activeBatchRecallPending(int $machineId): self
    {
        return new self(
            sprintf(
                'La máquina %d tiene objetivos PENDING de una campaña ACTIVE: el levantamiento genérico de cuarentena queda bloqueado (409 ACTIVE_BATCH_RECALL_PENDING).',
                $machineId
            ),
            self::ACTIVE_BATCH_RECALL_PENDING,
            ['machine_id' => $machineId],
            'machine_id'
        );
    }

    public static function multiCampaignActNotAdjustable(int $recordId): self
    {
        return new self(
            sprintf(
                'El acta %d está vinculada a más de una campaña de retirada: su pérdida no se puede ajustar desde M29 (409 MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE, QA-4).',
                $recordId
            ),
            self::MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE,
            ['spoilage_record_id' => $recordId],
            'estimated_merchandise_loss_eur'
        );
    }

    public static function offlineVisitConflict(string $reason, array $context = []): self
    {
        return new self(
            'La visita offline no puede aplicarse: ' . $reason . ' (409 OFFLINE_VISIT_CONFLICT).',
            self::OFFLINE_VISIT_CONFLICT,
            $context,
            'client_mutation_id'
        );
    }

    public static function recalledBatchForbidden(string $batchCode, string $scope): self
    {

        return new self(
            sprintf(
                'El lote «%s» está retirado: su carga o incremento queda bloqueado en %s (409 RECALLED_BATCH_FORBIDDEN).',
                $batchCode,
                $scope
            ),
            self::RECALLED_BATCH_FORBIDDEN,
            ['batch_code' => $batchCode, 'scope' => $scope],
            'batch_code'
        );
    }
}
