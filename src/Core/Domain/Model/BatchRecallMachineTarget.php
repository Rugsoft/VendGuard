<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Model;

use InvalidArgumentException;
use JsonSerializable;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;

/**
 * BatchRecallMachineTarget
 *
 * Objetivo vivo de una campaña en una máquina (Módulo 41, Tabla 60
 * `batch_recall_machine_targets`, D3, Q1, Q3, QA-4, Art. III.3 y Art. V.4).
 *
 * **Snapshots, no referencias vivas.** Congela código de máquina, sede, carriles
 * detectados, unidades estimadas y estado sanitario previo. Editar la máquina o
 * el planograma no reescribe un objetivo ya abierto.
 *
 * **Transición única.** Nace `PENDING`; `resolve()` produce una copia `RESOLVED`
 * con acta M29, unidades y pérdida, y `releaseOnCancel()` una copia
 * `RELEASED_ON_CANCEL` con pérdida cero. El original queda intacto y un objetivo
 * cerrado no admite otra transición (Art. III.3).
 *
 * **Proyecciones (Art. V.4).** Solo Coordinación recibe `estimated_loss_eur`;
 * Reponedor y Técnico ven el objetivo sanitario sin importes.
 *
 * Dogma Vanilla: PHP 8.2+ puro, propiedades privadas y métodos puros.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class BatchRecallMachineTarget implements JsonSerializable
{
    public const MAX_ESTIMATED_UNITS = 10000;
    public const MAX_DISCARDED_UNITS = 500;
    public const MAX_LOSS_EUR = 99999.99;
    public const MAX_SLOT_CODE_LENGTH = 24;

    private ?int $id;
    private int $campaignId;
    private int $machineId;
    private string $machineCodeSnapshot;
    private int $locationIdSnapshot;
    private string $locationNameSnapshot;
    private BatchRecallTargetOrigin $targetOrigin;
    /** @var list<string> */
    private array $detectedSlotCodes;
    private int $estimatedAffectedUnits;
    private string $preRecallSanitaryStatus;
    private bool $quarantineAppliedByRecall;
    private BatchRecallMachineTargetStatus $status;
    private ?int $spoilageRecordId;
    private ?int $discardedUnitsCount;
    private float $estimatedLossEur;
    private ?int $resolvedBy;
    private ?string $resolvedAt;
    private ?string $createdAt;
    private ?string $updatedAt;

    /**
     * @param list<string> $detectedSlotCodes
     *
     * @throws InvalidArgumentException|BatchRecallValidationException
     */
    public function __construct(
        ?int $id,
        int $campaignId,
        int $machineId,
        string $machineCodeSnapshot,
        int $locationIdSnapshot,
        string $locationNameSnapshot,
        BatchRecallTargetOrigin $targetOrigin,
        array $detectedSlotCodes,
        int $estimatedAffectedUnits,
        string $preRecallSanitaryStatus,
        bool $quarantineAppliedByRecall,
        BatchRecallMachineTargetStatus $status,
        ?int $spoilageRecordId,
        ?int $discardedUnitsCount,
        float $estimatedLossEur,
        ?int $resolvedBy,
        ?string $resolvedAt,
        ?string $createdAt = null,
        ?string $updatedAt = null
    ) {
        if ($campaignId <= 0 || $machineId <= 0 || $locationIdSnapshot <= 0) {
            throw BatchRecallValidationException::invalidTarget(
                'El objetivo exige campaign_id, machine_id y location_id_snapshot positivos.'
            );
        }

        $machineCode = trim($machineCodeSnapshot);
        $locationName = trim($locationNameSnapshot);
        if ($machineCode === '' || $locationName === '') {
            throw BatchRecallValidationException::invalidTarget(
                'Los snapshots de máquina y sede no pueden estar vacíos.'
            );
        }

        if ($estimatedAffectedUnits < 0 || $estimatedAffectedUnits > self::MAX_ESTIMATED_UNITS) {
            throw BatchRecallValidationException::invalidUnits(
                'estimated_affected_units',
                $estimatedAffectedUnits,
                0,
                self::MAX_ESTIMATED_UNITS
            );
        }

        if ($discardedUnitsCount !== null
            && ($discardedUnitsCount < 0 || $discardedUnitsCount > self::MAX_DISCARDED_UNITS)) {
            throw BatchRecallValidationException::invalidUnits(
                'discarded_units_count',
                $discardedUnitsCount,
                0,
                self::MAX_DISCARDED_UNITS
            );
        }

        if ($estimatedLossEur < 0.0 || $estimatedLossEur > self::MAX_LOSS_EUR) {
            throw BatchRecallValidationException::invalidLoss(
                sprintf('estimated_loss_eur = %.2f queda fuera del rango 0,00..99999,99.', $estimatedLossEur)
            );
        }

        if ($status === BatchRecallMachineTargetStatus::RESOLVED) {
            if ($spoilageRecordId === null || $discardedUnitsCount === null
                || $resolvedBy === null || $resolvedAt === null || trim($resolvedAt) === '') {
                throw BatchRecallValidationException::invalidResolution(
                    'Un objetivo RESOLVED exige acta M29, unidades desechadas, responsable y fecha de resolución.'
                );
            }
        } else {
            if ($spoilageRecordId !== null || $discardedUnitsCount !== null
                || $estimatedLossEur !== 0.0
                || ($status === BatchRecallMachineTargetStatus::PENDING && $resolvedAt !== null)
                || ($status === BatchRecallMachineTargetStatus::RELEASED_ON_CANCEL && $resolvedAt !== null)) {
                throw BatchRecallValidationException::invalidResolution(
                    'Un objetivo PENDING o RELEASED_ON_CANCEL no admite acta, unidades, pérdida ni fecha de resolución.'
                );
            }
        }

        $this->id = $id;
        $this->campaignId = $campaignId;
        $this->machineId = $machineId;
        $this->machineCodeSnapshot = $machineCode;
        $this->locationIdSnapshot = $locationIdSnapshot;
        $this->locationNameSnapshot = $locationName;
        $this->targetOrigin = $targetOrigin;
        $this->detectedSlotCodes = self::normalizeSlotCodes($detectedSlotCodes);
        $this->estimatedAffectedUnits = $estimatedAffectedUnits;
        $this->preRecallSanitaryStatus = strtoupper(trim($preRecallSanitaryStatus));
        $this->quarantineAppliedByRecall = $quarantineAppliedByRecall;
        $this->status = $status;
        $this->spoilageRecordId = $spoilageRecordId;
        $this->discardedUnitsCount = $discardedUnitsCount;
        $this->estimatedLossEur = round($estimatedLossEur, 2);
        $this->resolvedBy = $resolvedBy;
        $this->resolvedAt = $resolvedAt;
        $this->createdAt = $createdAt;
        $this->updatedAt = $updatedAt;
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getCampaignId(): int
    {
        return $this->campaignId;
    }

    public function getMachineId(): int
    {
        return $this->machineId;
    }

    public function getMachineCodeSnapshot(): string
    {
        return $this->machineCodeSnapshot;
    }

    public function getLocationIdSnapshot(): int
    {
        return $this->locationIdSnapshot;
    }

    public function getLocationNameSnapshot(): string
    {
        return $this->locationNameSnapshot;
    }

    public function getTargetOrigin(): BatchRecallTargetOrigin
    {
        return $this->targetOrigin;
    }

    /**
     * @return list<string>
     */
    public function getDetectedSlotCodes(): array
    {
        return $this->detectedSlotCodes;
    }

    public function getEstimatedAffectedUnits(): int
    {
        return $this->estimatedAffectedUnits;
    }

    public function getPreRecallSanitaryStatus(): string
    {
        return $this->preRecallSanitaryStatus;
    }

    public function isQuarantineAppliedByRecall(): bool
    {
        return $this->quarantineAppliedByRecall;
    }

    public function getStatus(): BatchRecallMachineTargetStatus
    {
        return $this->status;
    }

    public function getStatusLabel(): string
    {
        return $this->status->label();
    }

    public function getSpoilageRecordId(): ?int
    {
        return $this->spoilageRecordId;
    }

    public function getDiscardedUnitsCount(): ?int
    {
        return $this->discardedUnitsCount;
    }

    public function getEstimatedLossEur(): float
    {
        return $this->estimatedLossEur;
    }

    public function getResolvedBy(): ?int
    {
        return $this->resolvedBy;
    }

    public function getResolvedAt(): ?string
    {
        return $this->resolvedAt;
    }

    public function getCreatedAt(): ?string
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): ?string
    {
        return $this->updatedAt;
    }

    public function withId(int $id): self
    {
        $copy = clone $this;
        $copy->id = $id;

        return $copy;
    }

    /**
     * Resuelve el objetivo solo desde PENDING. El original no cambia.
     *
     * @throws BatchRecallConflictException|BatchRecallValidationException
     */
    public function resolve(
        int $spoilageRecordId,
        int $discardedUnitsCount,
        float $estimatedLossEur,
        int $resolvedBy,
        string $resolvedAt
    ): self {
        $this->assertPending();

        if ($spoilageRecordId <= 0 || $resolvedBy <= 0 || trim($resolvedAt) === '') {
            throw BatchRecallValidationException::invalidResolution(
                'La resolución exige acta M29, responsable y fecha no vacía.'
            );
        }

        if ($discardedUnitsCount < 0 || $discardedUnitsCount > self::MAX_DISCARDED_UNITS) {
            throw BatchRecallValidationException::invalidUnits(
                'discarded_units_count',
                $discardedUnitsCount,
                0,
                self::MAX_DISCARDED_UNITS
            );
        }

        if ($estimatedLossEur < 0.0 || $estimatedLossEur > self::MAX_LOSS_EUR) {
            throw BatchRecallValidationException::invalidLoss(
                sprintf('estimated_loss_eur = %.2f queda fuera del rango 0,00..99999,99.', $estimatedLossEur)
            );
        }

        $copy = clone $this;
        $copy->status = BatchRecallMachineTargetStatus::RESOLVED;
        $copy->spoilageRecordId = $spoilageRecordId;
        $copy->discardedUnitsCount = $discardedUnitsCount;
        $copy->estimatedLossEur = round($estimatedLossEur, 2);
        $copy->resolvedBy = $resolvedBy;
        $copy->resolvedAt = trim($resolvedAt);

        return $copy;
    }

    /**
     * Libera el objetivo al cancelar la campaña solo desde PENDING.
     *
     * @throws BatchRecallConflictException
     */
    public function releaseOnCancel(): self
    {
        $this->assertPending();

        $copy = clone $this;
        $copy->status = BatchRecallMachineTargetStatus::RELEASED_ON_CANCEL;
        $copy->spoilageRecordId = null;
        $copy->discardedUnitsCount = null;
        $copy->estimatedLossEur = 0.0;
        $copy->resolvedBy = null;
        $copy->resolvedAt = null;

        return $copy;
    }

    /**
     * Vista completa exclusiva de Coordinación (Art. V.4).
     *
     * @return array<string, mixed>
     */
    public function toCoordinatorArray(): array
    {
        return [
            'id' => $this->id,
            'campaign_id' => $this->campaignId,
            'machine_id' => $this->machineId,
            'machine_code_snapshot' => $this->machineCodeSnapshot,
            'location_id_snapshot' => $this->locationIdSnapshot,
            'location_name_snapshot' => $this->locationNameSnapshot,
            'target_origin' => $this->targetOrigin->value,
            'target_origin_label' => $this->targetOrigin->label(),
            'detected_slot_codes' => $this->detectedSlotCodes,
            'estimated_affected_units' => $this->estimatedAffectedUnits,
            'pre_recall_sanitary_status' => $this->preRecallSanitaryStatus,
            'quarantine_applied_by_recall' => $this->quarantineAppliedByRecall,
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'spoilage_record_id' => $this->spoilageRecordId,
            'discarded_units_count' => $this->discardedUnitsCount,
            'estimated_loss_eur' => $this->estimatedLossEur,
            'resolved_by' => $this->resolvedBy,
            'resolved_at' => $this->resolvedAt,
            'created_at' => $this->createdAt,
            'updated_at' => $this->updatedAt,
        ];
    }

    /**
     * Vista del Reponedor: objetivo sanitario sin importes ni acta interna.
     *
     * @return array<string, mixed>
     */
    public function toRestockerArray(): array
    {
        return [
            'id' => $this->id,
            'campaign_id' => $this->campaignId,
            'machine_id' => $this->machineId,
            'machine_code_snapshot' => $this->machineCodeSnapshot,
            'location_name_snapshot' => $this->locationNameSnapshot,
            'target_origin' => $this->targetOrigin->value,
            'target_origin_label' => $this->targetOrigin->label(),
            'detected_slot_codes' => $this->detectedSlotCodes,
            'estimated_affected_units' => $this->estimatedAffectedUnits,
            'pre_recall_sanitary_status' => $this->preRecallSanitaryStatus,
            'quarantine_applied_by_recall' => $this->quarantineAppliedByRecall,
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'discarded_units_count' => $this->discardedUnitsCount,
            'resolved_at' => $this->resolvedAt,
            'created_at' => $this->createdAt,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function toTechnicianArray(): array
    {
        return $this->toRestockerArray();
    }

    /**
     * Vista de Sede/Canal QR: máquina afectada y estado, sin datos internos.
     *
     * @return array<string, mixed>
     */
    public function toPublicArray(): array
    {
        return [
            'id' => $this->id,
            'machine_code_snapshot' => $this->machineCodeSnapshot,
            'location_name_snapshot' => $this->locationNameSnapshot,
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'resolved_at' => $this->resolvedAt,
            'created_at' => $this->createdAt,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function jsonSerialize(): array
    {
        return $this->toRestockerArray();
    }

    /**
     * @throws BatchRecallConflictException
     */
    private function assertPending(): void
    {
        if (!$this->status->isPending()) {
            throw BatchRecallConflictException::targetAlreadyClosed(
                $this->id ?? 0,
                $this->status->value
            );
        }
    }

    /**
     * @param list<string> $slotCodes
     *
     * @return list<string>
     *
     * @throws BatchRecallValidationException
     */
    private static function normalizeSlotCodes(array $slotCodes): array
    {
        $normalized = [];
        foreach ($slotCodes as $slotCode) {
            if (!is_string($slotCode)) {
                throw BatchRecallValidationException::invalidSlotCodes($slotCodes);
            }

            $code = strtoupper(trim($slotCode));
            if ($code === '' || mb_strlen($code) > self::MAX_SLOT_CODE_LENGTH) {
                throw BatchRecallValidationException::invalidSlotCodes($slotCodes);
            }

            if (!in_array($code, $normalized, true)) {
                $normalized[] = $code;
            }
        }

        return $normalized;
    }
}
