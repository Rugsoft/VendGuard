<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Model;

use InvalidArgumentException;
use JsonSerializable;
use VendGuard\Core\Domain\Enum\BatchRecallDisposalMethod;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetType;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;

/**
 * BatchRecallVanTarget
 *
 * Objetivo de retirada en furgoneta o en línea de carga (Módulo 41, Tabla 61
 * `batch_recall_van_targets`, D4, Q2, QA-3, QA-5, Art. III.3 y Art. V.4).
 *
 * **Dos naturalezas.** `VAN_STOCK` retira saldo físico con foto, nota real de
 * 20..1000 caracteres, método de destrucción y pérdida cuadrada al céntimo.
 * `LOADING_ORDER_ITEM` depura la línea M33 bloqueada, sin foto ni unidades.
 *
 * **Transición única.** Nace `PENDING`; `resolveVanStock()` y
 * `resolveOrderLine()` devuelven copias resueltas y dejan intacto el original.
 * Un objetivo cerrado no admite otra transición (Art. III.3).
 *
 * **Proyecciones (Art. V.4).** Solo Coordinación recibe `unit_cost_snapshot_eur`
 * y `estimated_loss_eur`; Reponedor y Técnico ven la retirada sin importes.
 *
 * Dogma Vanilla: PHP 8.2+ puro, propiedades privadas y métodos puros.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class BatchRecallVanTarget implements JsonSerializable
{
    public const MAX_DETECTED_QTY = 99999;
    public const MAX_UNITS = 99999;
    public const MAX_LOSS_EUR = 99999.99;
    public const MIN_NOTES_LENGTH = 20;
    public const MAX_NOTES_LENGTH = 1000;
    public const MIN_PHOTO_LENGTH = 5;
    public const MAX_PHOTO_LENGTH = 255;

    private ?int $id;
    private int $campaignId;
    private BatchRecallVanTargetType $targetType;
    private int $restockerId;
    private string $restockerNameSnapshot;
    private ?int $vanStockId;
    private ?int $loadingOrderId;
    private ?int $loadingOrderItemId;
    private ?string $loadingOrderCodeSnapshot;
    private int $detectedQty;
    private BatchRecallVanTargetStatus $status;
    private ?int $withdrawnUnitsCount;
    private bool $emptyStockConfirmed;
    private ?BatchRecallDisposalMethod $disposalMethod;
    private ?string $evidencePhotoUrl;
    private ?string $sanitaryNotes;
    private float $unitCostSnapshotEur;
    private float $estimatedLossEur;
    private ?int $executedBy;
    private ?int $registeredBy;
    private ?string $resolvedAt;
    private ?string $createdAt;
    private ?string $updatedAt;

    /**
     * @throws InvalidArgumentException|BatchRecallValidationException
     */
    public function __construct(
        ?int $id,
        int $campaignId,
        BatchRecallVanTargetType $targetType,
        int $restockerId,
        string $restockerNameSnapshot,
        ?int $vanStockId,
        ?int $loadingOrderId,
        ?int $loadingOrderItemId,
        ?string $loadingOrderCodeSnapshot,
        int $detectedQty,
        BatchRecallVanTargetStatus $status,
        ?int $withdrawnUnitsCount,
        bool $emptyStockConfirmed,
        ?BatchRecallDisposalMethod $disposalMethod,
        ?string $evidencePhotoUrl,
        ?string $sanitaryNotes,
        float $unitCostSnapshotEur,
        float $estimatedLossEur,
        ?int $executedBy,
        ?int $registeredBy,
        ?string $resolvedAt,
        ?string $createdAt = null,
        ?string $updatedAt = null
    ) {
        if ($campaignId <= 0 || $restockerId <= 0 || trim($restockerNameSnapshot) === '') {
            throw BatchRecallValidationException::invalidTarget(
                'El objetivo exige campaign_id, restocker_id y nombre del reponedor.'
            );
        }

        if ($targetType === BatchRecallVanTargetType::VAN_STOCK) {
            if ($vanStockId === null || $loadingOrderItemId !== null) {
                throw BatchRecallValidationException::invalidTarget(
                    'Un objetivo VAN_STOCK exige van_stock_id y ningún loading_order_item_id.'
                );
            }
        } elseif ($loadingOrderId === null || $loadingOrderItemId === null
            || $loadingOrderCodeSnapshot === null || trim($loadingOrderCodeSnapshot) === ''
            || $vanStockId !== null) {
            throw BatchRecallValidationException::invalidTarget(
                'Un objetivo LOADING_ORDER_ITEM exige orden de carga, línea y código congelado, y ningún van_stock_id.'
            );
        }

        if ($detectedQty < 0 || $detectedQty > self::MAX_DETECTED_QTY) {
            throw BatchRecallValidationException::invalidUnits(
                'detected_qty',
                $detectedQty,
                0,
                self::MAX_DETECTED_QTY
            );
        }

        if ($withdrawnUnitsCount !== null
            && ($withdrawnUnitsCount < 0 || $withdrawnUnitsCount > self::MAX_UNITS)) {
            throw BatchRecallValidationException::invalidUnits(
                'withdrawn_units_count',
                $withdrawnUnitsCount,
                0,
                self::MAX_UNITS
            );
        }

        if ($unitCostSnapshotEur < 0.0 || $unitCostSnapshotEur > 9999.99) {
            throw BatchRecallValidationException::invalidCost($unitCostSnapshotEur);
        }

        if ($estimatedLossEur < 0.0 || $estimatedLossEur > self::MAX_LOSS_EUR) {
            throw BatchRecallValidationException::invalidLoss(
                sprintf('estimated_loss_eur = %.2f queda fuera del rango 0,00..99999,99.', $estimatedLossEur)
            );
        }

        $photo = $evidencePhotoUrl !== null ? trim($evidencePhotoUrl) : null;
        $notes = $sanitaryNotes !== null ? trim($sanitaryNotes) : null;

        if ($status === BatchRecallVanTargetStatus::RESOLVED) {
            if ($targetType === BatchRecallVanTargetType::VAN_STOCK) {
                if ($executedBy === null || $registeredBy === null || $resolvedAt === null || trim($resolvedAt) === '') {
                    throw BatchRecallValidationException::invalidResolution(
                        'Un objetivo VAN_STOCK RESOLVED exige ejecutor, registrador y fecha de resolución.'
                    );
                }
                self::assertPhoto($photo);
                self::assertNotes($notes);
                self::assertVanStockCoherence(
                    $withdrawnUnitsCount,
                    $emptyStockConfirmed,
                    $disposalMethod,
                    $unitCostSnapshotEur,
                    $estimatedLossEur
                );
            } else {
                if ($registeredBy === null || $resolvedAt === null || trim($resolvedAt) === ''
                    || $disposalMethod !== BatchRecallDisposalMethod::ORDER_LINE_BLOCKED_CANCELLED
                    || $withdrawnUnitsCount !== 0
                    || $estimatedLossEur !== 0.0) {
                    throw BatchRecallValidationException::invalidResolution(
                        'Un objetivo LOADING_ORDER_ITEM RESOLVED exige método ORDER_LINE_BLOCKED_CANCELLED, unidades y pérdida a cero.'
                    );
                }
            }
        } elseif ($withdrawnUnitsCount !== null || $disposalMethod !== null
            || $estimatedLossEur !== 0.0 || $resolvedAt !== null) {
            throw BatchRecallValidationException::invalidResolution(
                'Un objetivo PENDING o RELEASED_ON_CANCEL no admite unidades, método, pérdida ni fecha de resolución.'
            );
        }

        $this->id = $id;
        $this->campaignId = $campaignId;
        $this->targetType = $targetType;
        $this->restockerId = $restockerId;
        $this->restockerNameSnapshot = trim($restockerNameSnapshot);
        $this->vanStockId = $vanStockId;
        $this->loadingOrderId = $loadingOrderId;
        $this->loadingOrderItemId = $loadingOrderItemId;
        $this->loadingOrderCodeSnapshot = $loadingOrderCodeSnapshot !== null
            ? strtoupper(trim($loadingOrderCodeSnapshot))
            : null;
        $this->detectedQty = $detectedQty;
        $this->status = $status;
        $this->withdrawnUnitsCount = $withdrawnUnitsCount;
        $this->emptyStockConfirmed = $emptyStockConfirmed;
        $this->disposalMethod = $disposalMethod;
        $this->evidencePhotoUrl = $photo;
        $this->sanitaryNotes = $notes;
        $this->unitCostSnapshotEur = round($unitCostSnapshotEur, 2);
        $this->estimatedLossEur = round($estimatedLossEur, 2);
        $this->executedBy = $executedBy;
        $this->registeredBy = $registeredBy;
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

    public function getTargetType(): BatchRecallVanTargetType
    {
        return $this->targetType;
    }

    public function getRestockerId(): int
    {
        return $this->restockerId;
    }

    public function getRestockerNameSnapshot(): string
    {
        return $this->restockerNameSnapshot;
    }

    public function getVanStockId(): ?int
    {
        return $this->vanStockId;
    }

    public function getLoadingOrderId(): ?int
    {
        return $this->loadingOrderId;
    }

    public function getLoadingOrderItemId(): ?int
    {
        return $this->loadingOrderItemId;
    }

    public function getLoadingOrderCodeSnapshot(): ?string
    {
        return $this->loadingOrderCodeSnapshot;
    }

    public function getDetectedQty(): int
    {
        return $this->detectedQty;
    }

    public function getStatus(): BatchRecallVanTargetStatus
    {
        return $this->status;
    }

    public function getStatusLabel(): string
    {
        return $this->status->label();
    }

    public function getWithdrawnUnitsCount(): ?int
    {
        return $this->withdrawnUnitsCount;
    }

    public function isEmptyStockConfirmed(): bool
    {
        return $this->emptyStockConfirmed;
    }

    public function getDisposalMethod(): ?BatchRecallDisposalMethod
    {
        return $this->disposalMethod;
    }

    public function getEvidencePhotoUrl(): ?string
    {
        return $this->evidencePhotoUrl;
    }

    public function getSanitaryNotes(): ?string
    {
        return $this->sanitaryNotes;
    }

    public function getUnitCostSnapshotEur(): float
    {
        return $this->unitCostSnapshotEur;
    }

    public function getEstimatedLossEur(): float
    {
        return $this->estimatedLossEur;
    }

    public function getExecutedBy(): ?int
    {
        return $this->executedBy;
    }

    public function getRegisteredBy(): ?int
    {
        return $this->registeredBy;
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
     * Cierra el saldo físico de la furgoneta. La pérdida se calcula con el coste
     * congelado y el original no cambia.
     *
     * @throws BatchRecallConflictException|BatchRecallValidationException
     */
    public function resolveVanStock(
        int $withdrawnUnitsCount,
        bool $emptyStockConfirmed,
        BatchRecallDisposalMethod $disposalMethod,
        string $evidencePhotoUrl,
        string $sanitaryNotes,
        int $executedBy,
        int $registeredBy,
        string $resolvedAt
    ): self {
        $this->assertPending();

        if ($this->targetType !== BatchRecallVanTargetType::VAN_STOCK) {
            throw BatchRecallValidationException::invalidTarget(
                'Solo un objetivo VAN_STOCK admite la resolución de saldo físico.'
            );
        }

        if ($withdrawnUnitsCount < 0 || $withdrawnUnitsCount > self::MAX_UNITS) {
            throw BatchRecallValidationException::invalidUnits(
                'withdrawn_units_count',
                $withdrawnUnitsCount,
                0,
                self::MAX_UNITS
            );
        }

        if ($executedBy <= 0 || $registeredBy <= 0 || trim($resolvedAt) === '') {
            throw BatchRecallValidationException::invalidResolution(
                'La retirada exige ejecutor, registrador y fecha de resolución.'
            );
        }

        $loss = round($withdrawnUnitsCount * $this->unitCostSnapshotEur, 2);
        self::assertVanStockCoherence(
            $withdrawnUnitsCount,
            $emptyStockConfirmed,
            $disposalMethod,
            $this->unitCostSnapshotEur,
            $loss
        );
        self::assertPhoto(trim($evidencePhotoUrl));
        self::assertNotes(trim($sanitaryNotes));

        $copy = clone $this;
        $copy->status = BatchRecallVanTargetStatus::RESOLVED;
        $copy->withdrawnUnitsCount = $withdrawnUnitsCount;
        $copy->emptyStockConfirmed = $emptyStockConfirmed;
        $copy->disposalMethod = $disposalMethod;
        $copy->evidencePhotoUrl = trim($evidencePhotoUrl);
        $copy->sanitaryNotes = trim($sanitaryNotes);
        $copy->estimatedLossEur = $loss;
        $copy->executedBy = $executedBy;
        $copy->registeredBy = $registeredBy;
        $copy->resolvedAt = trim($resolvedAt);

        return $copy;
    }

    /**
     * Depura la línea de carga bloqueada. Sin foto ni unidades por diseño (Q2=A).
     *
     * @throws BatchRecallConflictException|BatchRecallValidationException
     */
    public function resolveOrderLine(int $registeredBy, string $resolvedAt): self
    {
        $this->assertPending();

        if ($this->targetType !== BatchRecallVanTargetType::LOADING_ORDER_ITEM) {
            throw BatchRecallValidationException::invalidTarget(
                'Solo un objetivo LOADING_ORDER_ITEM admite la depuración de línea.'
            );
        }

        if ($registeredBy <= 0 || trim($resolvedAt) === '') {
            throw BatchRecallValidationException::invalidResolution(
                'La depuración exige registrador y fecha de resolución.'
            );
        }

        $copy = clone $this;
        $copy->status = BatchRecallVanTargetStatus::RESOLVED;
        $copy->withdrawnUnitsCount = 0;
        $copy->emptyStockConfirmed = false;
        $copy->disposalMethod = BatchRecallDisposalMethod::ORDER_LINE_BLOCKED_CANCELLED;
        $copy->estimatedLossEur = 0.0;
        $copy->registeredBy = $registeredBy;
        $copy->resolvedAt = trim($resolvedAt);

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
            'target_type' => $this->targetType->value,
            'target_type_label' => $this->targetType->label(),
            'restocker_id' => $this->restockerId,
            'restocker_name_snapshot' => $this->restockerNameSnapshot,
            'van_stock_id' => $this->vanStockId,
            'loading_order_id' => $this->loadingOrderId,
            'loading_order_item_id' => $this->loadingOrderItemId,
            'loading_order_code_snapshot' => $this->loadingOrderCodeSnapshot,
            'detected_qty' => $this->detectedQty,
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'withdrawn_units_count' => $this->withdrawnUnitsCount,
            'empty_stock_confirmed' => $this->emptyStockConfirmed,
            'disposal_method' => $this->disposalMethod?->value,
            'disposal_method_label' => $this->disposalMethod?->label(),
            'evidence_photo_url' => $this->evidencePhotoUrl,
            'sanitary_notes' => $this->sanitaryNotes,
            'unit_cost_snapshot_eur' => $this->unitCostSnapshotEur,
            'estimated_loss_eur' => $this->estimatedLossEur,
            'executed_by' => $this->executedBy,
            'registered_by' => $this->registeredBy,
            'resolved_at' => $this->resolvedAt,
            'created_at' => $this->createdAt,
            'updated_at' => $this->updatedAt,
        ];
    }

    /**
     * Vista del Reponedor: retirada propia sin importes (Art. V.4).
     *
     * @return array<string, mixed>
     */
    public function toRestockerArray(): array
    {
        return [
            'id' => $this->id,
            'campaign_id' => $this->campaignId,
            'target_type' => $this->targetType->value,
            'target_type_label' => $this->targetType->label(),
            'restocker_id' => $this->restockerId,
            'van_stock_id' => $this->vanStockId,
            'loading_order_id' => $this->loadingOrderId,
            'loading_order_item_id' => $this->loadingOrderItemId,
            'loading_order_code_snapshot' => $this->loadingOrderCodeSnapshot,
            'detected_qty' => $this->detectedQty,
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'withdrawn_units_count' => $this->withdrawnUnitsCount,
            'empty_stock_confirmed' => $this->emptyStockConfirmed,
            'disposal_method' => $this->disposalMethod?->value,
            'disposal_method_label' => $this->disposalMethod?->label(),
            'evidence_photo_url' => $this->evidencePhotoUrl,
            'sanitary_notes' => $this->sanitaryNotes,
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
     * Vista de Sede/Canal QR: estado y unidades, sin notas ni importes.
     *
     * @return array<string, mixed>
     */
    public function toPublicArray(): array
    {
        return [
            'id' => $this->id,
            'target_type' => $this->targetType->value,
            'target_type_label' => $this->targetType->label(),
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'withdrawn_units_count' => $this->withdrawnUnitsCount,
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
     * @throws BatchRecallValidationException
     */
    private static function assertVanStockCoherence(
        ?int $withdrawnUnitsCount,
        bool $emptyStockConfirmed,
        ?BatchRecallDisposalMethod $disposalMethod,
        float $unitCostSnapshotEur,
        float $estimatedLossEur
    ): void {
        if ($withdrawnUnitsCount === null || $disposalMethod === null) {
            throw BatchRecallValidationException::invalidResolution(
                'La retirada de furgoneta exige unidades retiradas y método de destrucción.'
            );
        }

        if ($withdrawnUnitsCount === 0) {
            if (!$emptyStockConfirmed || !$disposalMethod->isNotApplicableEmpty() || $estimatedLossEur !== 0.0) {
                throw BatchRecallValidationException::invalidLoss(
                    'El stock vacío confirmado exige método NOT_APPLICABLE_EMPTY y pérdida 0,00; no puede declarar unidades retiradas.'
                );
            }

            return;
        }

        if ($emptyStockConfirmed || !$disposalMethod->requiresWithdrawnUnits()) {
            throw BatchRecallValidationException::invalidLoss(
                'Las unidades retiradas exigen un método de destrucción del Acta M29 y el stock no puede figurar como vacío.'
            );
        }

        $expected = round($withdrawnUnitsCount * $unitCostSnapshotEur, 2);
        if (abs($expected - $estimatedLossEur) > 0.001) {
            throw BatchRecallValidationException::invalidLoss(
                sprintf(
                    'La pérdida %.2f no cuadra con %d unidades × %.2f €/ud. = %.2f.',
                    $estimatedLossEur,
                    $withdrawnUnitsCount,
                    $unitCostSnapshotEur,
                    $expected
                )
            );
        }
    }

    /**
     * @throws BatchRecallValidationException
     */
    private static function assertPhoto(?string $photoUrl): void
    {
        $photo = $photoUrl !== null ? trim($photoUrl) : '';
        $length = mb_strlen($photo);
        $isHttpUrl = filter_var($photo, FILTER_VALIDATE_URL) !== false
            && preg_match('#^https?://#i', $photo) === 1;
        $isInternalUpload = preg_match('#^/uploads/[a-f0-9]{32}\.(?:jpg|jpeg|png|webp)$#i', $photo) === 1;

        if ((!$isHttpUrl && !$isInternalUpload) || $length < self::MIN_PHOTO_LENGTH || $length > self::MAX_PHOTO_LENGTH) {
            throw BatchRecallValidationException::invalidResolution(
                'La foto de evidencia debe ser una URL http(s) o una ruta /uploads/ válida de 5 a 255 caracteres (Art. V.5).'
            );
        }
    }

    /**
     * @throws BatchRecallValidationException
     */
    private static function assertNotes(?string $notes): void
    {
        $text = $notes !== null ? trim($notes) : '';
        $length = mb_strlen($text);
        if ($length < self::MIN_NOTES_LENGTH || $length > self::MAX_NOTES_LENGTH
            || preg_match('/([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+/u', $text) !== 1) {
            throw BatchRecallValidationException::reasonRequired(
                'sanitary_notes',
                self::MIN_NOTES_LENGTH,
                self::MAX_NOTES_LENGTH
            );
        }
    }
}
