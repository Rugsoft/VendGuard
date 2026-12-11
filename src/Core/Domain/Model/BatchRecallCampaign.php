<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Model;

use InvalidArgumentException;
use JsonSerializable;
use VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;

/**
 * BatchRecallCampaign
 *
 * Expediente maestro de una retirada sanitaria de lote (Módulo 41, Tabla 59
 * `batch_recall_campaigns`, D2, RF-01, RF-02, QA-4, Art. III.3 y Art. V.4).
 *
 * **Identidad congelada.** El código `RET-AAAA-NNNN`, el producto y sus
 * snapshots, el lote, el coste unitario y el motivo quedan fijos desde el alta.
 * `close()` y `cancel()` devuelven una copia y dejan intacto el original; una
 * campaña terminal nunca reabre (espejo del trigger SQL).
 *
 * **Proyecciones cerradas.** `toCoordinatorArray()` es la única vista con coste,
 * referencias de proveedor y autoridad externa. Reponedor, Técnico y Sede
 * reciben vistas sin importes; `jsonSerialize()` nunca filtra dinero (Art. V.4).
 *
 * Dogma Vanilla: PHP 8.2+ puro, propiedades privadas y métodos puros.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class BatchRecallCampaign implements JsonSerializable
{
    public const RECALL_CODE_PATTERN = '/^RET-[0-9]{4}-[0-9]{4,}$/';
    public const BATCH_CODE_PATTERN = '/^[A-Z0-9_-]{2,40}$/';
    public const MIN_REASON_LENGTH = 20;
    public const MAX_REASON_LENGTH = 1000;
    public const MAX_CANCEL_REASON_LENGTH = 500;
    public const MAX_CLOSURE_NOTES_LENGTH = 500;
    public const MAX_UNIT_COST_EUR = 9999.99;
    public const MAX_SKU_LENGTH = 32;
    public const MAX_PRODUCT_NAME_LENGTH = 150;
    public const MAX_REFERENCE_LENGTH = 120;

    private ?int $id;
    private string $recallCode;
    private int $productId;
    private string $productSkuSnapshot;
    private string $productNameSnapshot;
    private string $batchCode;
    private float $unitCostSnapshotEur;
    private BatchRecallCampaignStatus $status;
    private string $alertReason;
    private ?string $supplierReference;
    private ?string $externalAuthorityRef;
    private int $createdBy;
    private ?int $closedBy;
    private ?string $closedAt;
    private ?string $closureNotes;
    private ?int $cancelledBy;
    private ?string $cancelledAt;
    private ?string $cancelReason;
    private ?string $createdAt;
    private ?string $updatedAt;

    /**
     * @throws InvalidArgumentException|BatchRecallValidationException
     */
    public function __construct(
        ?int $id,
        string $recallCode,
        int $productId,
        string $productSkuSnapshot,
        string $productNameSnapshot,
        string $batchCode,
        float $unitCostSnapshotEur,
        BatchRecallCampaignStatus $status,
        string $alertReason,
        ?string $supplierReference,
        ?string $externalAuthorityRef,
        int $createdBy,
        ?int $closedBy,
        ?string $closedAt,
        ?string $closureNotes,
        ?int $cancelledBy,
        ?string $cancelledAt,
        ?string $cancelReason,
        ?string $createdAt = null,
        ?string $updatedAt = null
    ) {
        $recallCode = strtoupper(trim($recallCode));
        if (preg_match(self::RECALL_CODE_PATTERN, $recallCode) !== 1) {
            throw BatchRecallValidationException::invalidRecallCode($recallCode);
        }

        $batchCode = strtoupper(trim($batchCode));
        if ($batchCode === 'SIN-LOTE' || preg_match(self::BATCH_CODE_PATTERN, $batchCode) !== 1) {
            throw BatchRecallValidationException::invalidBatchCode($batchCode);
        }

        $sku = trim($productSkuSnapshot);
        $name = trim($productNameSnapshot);
        if ($sku === '' || mb_strlen($sku) > self::MAX_SKU_LENGTH
            || $name === '' || mb_strlen($name) > self::MAX_PRODUCT_NAME_LENGTH) {
            throw BatchRecallValidationException::invalidCampaign(
                'Los snapshots de producto exigen SKU y nombre no vacíos dentro de sus límites.'
            );
        }

        if ($productId <= 0 || $createdBy <= 0) {
            throw BatchRecallValidationException::invalidCampaign(
                'La campaña exige product_id y created_by positivos.'
            );
        }

        if ($unitCostSnapshotEur < 0.0 || $unitCostSnapshotEur > self::MAX_UNIT_COST_EUR) {
            throw BatchRecallValidationException::invalidCost($unitCostSnapshotEur);
        }

        $this->assertReason('alert_reason', $alertReason, self::MIN_REASON_LENGTH, self::MAX_REASON_LENGTH);

        $closureNotes = $closureNotes !== null ? trim($closureNotes) : null;
        if ($closureNotes !== null && mb_strlen($closureNotes) > self::MAX_CLOSURE_NOTES_LENGTH) {
            throw BatchRecallValidationException::invalidCampaign(
                'closure_notes no puede superar los 500 caracteres.'
            );
        }

        $cancelReason = $cancelReason !== null ? trim($cancelReason) : null;
        if ($status === BatchRecallCampaignStatus::ACTIVE) {
            if ($closedBy !== null || $closedAt !== null || $closureNotes !== null
                || $cancelledBy !== null || $cancelledAt !== null || $cancelReason !== null) {
                throw BatchRecallValidationException::invalidCampaign(
                    'Una campaña ACTIVE no admite campos de cierre ni cancelación.'
                );
            }
        } elseif ($status === BatchRecallCampaignStatus::CLOSED) {
            if ($closedBy === null || $closedAt === null || $cancelledBy !== null
                || $cancelledAt !== null || $cancelReason !== null) {
                throw BatchRecallValidationException::invalidCampaign(
                    'Una campaña CLOSED exige cierre completo y ningún campo de cancelación.'
                );
            }
        } else {
            if ($cancelledBy === null || $cancelledAt === null || $cancelReason === null
                || $closedBy !== null || $closedAt !== null) {
                throw BatchRecallValidationException::invalidCampaign(
                    'Una campaña CANCELLED exige motivo y actor de cancelación, y ningún cierre.'
                );
            }
            if (mb_strlen($cancelReason) < self::MIN_REASON_LENGTH
                || mb_strlen($cancelReason) > self::MAX_CANCEL_REASON_LENGTH) {
                throw BatchRecallValidationException::reasonRequired(
                    'cancel_reason',
                    self::MIN_REASON_LENGTH,
                    self::MAX_CANCEL_REASON_LENGTH
                );
            }
        }

        $this->id = $id;
        $this->recallCode = $recallCode;
        $this->productId = $productId;
        $this->productSkuSnapshot = $sku;
        $this->productNameSnapshot = $name;
        $this->batchCode = $batchCode;
        $this->unitCostSnapshotEur = round($unitCostSnapshotEur, 2);
        $this->status = $status;
        $this->alertReason = trim($alertReason);
        $this->supplierReference = $supplierReference !== null ? trim($supplierReference) : null;
        $this->externalAuthorityRef = $externalAuthorityRef !== null ? trim($externalAuthorityRef) : null;
        $this->createdBy = $createdBy;
        $this->closedBy = $closedBy;
        $this->closedAt = $closedAt;
        $this->closureNotes = $closureNotes;
        $this->cancelledBy = $cancelledBy;
        $this->cancelledAt = $cancelledAt;
        $this->cancelReason = $cancelReason;
        $this->createdAt = $createdAt;
        $this->updatedAt = $updatedAt;
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getRecallCode(): string
    {
        return $this->recallCode;
    }

    public function getProductId(): int
    {
        return $this->productId;
    }

    public function getProductSkuSnapshot(): string
    {
        return $this->productSkuSnapshot;
    }

    public function getProductNameSnapshot(): string
    {
        return $this->productNameSnapshot;
    }

    public function getBatchCode(): string
    {
        return $this->batchCode;
    }

    public function getUnitCostSnapshotEur(): float
    {
        return $this->unitCostSnapshotEur;
    }

    public function getStatus(): BatchRecallCampaignStatus
    {
        return $this->status;
    }

    public function getStatusLabel(): string
    {
        return $this->status->label();
    }

    public function getAlertReason(): string
    {
        return $this->alertReason;
    }

    public function getSupplierReference(): ?string
    {
        return $this->supplierReference;
    }

    public function getExternalAuthorityRef(): ?string
    {
        return $this->externalAuthorityRef;
    }

    public function getCreatedBy(): int
    {
        return $this->createdBy;
    }

    public function getClosedBy(): ?int
    {
        return $this->closedBy;
    }

    public function getClosedAt(): ?string
    {
        return $this->closedAt;
    }

    public function getClosureNotes(): ?string
    {
        return $this->closureNotes;
    }

    public function getCancelledBy(): ?int
    {
        return $this->cancelledBy;
    }

    public function getCancelledAt(): ?string
    {
        return $this->cancelledAt;
    }

    public function getCancelReason(): ?string
    {
        return $this->cancelReason;
    }

    public function getCreatedAt(): ?string
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): ?string
    {
        return $this->updatedAt;
    }

    public function isActive(): bool
    {
        return $this->status->isActive();
    }

    public function isTerminal(): bool
    {
        return $this->status->isTerminal();
    }

    /**
     * Devuelve una copia con la clave primaria asignada por el motor.
     */
    public function withId(int $id): self
    {
        $copy = clone $this;
        $copy->id = $id;

        return $copy;
    }

    /**
     * Cierra la campaña solo desde ACTIVE. El original no cambia.
     *
     * @throws BatchRecallConflictException
     */
    public function close(int $closedBy, string $closedAt, ?string $closureNotes = null): self
    {
        if (!$this->status->isActive()) {
            throw BatchRecallConflictException::terminal($this->recallCode, $this->status->value);
        }

        if ($closedBy <= 0 || trim($closedAt) === '') {
            throw BatchRecallValidationException::invalidCampaign(
                'El cierre exige closed_by positivo y closed_at no vacío.'
            );
        }

        $notes = $closureNotes !== null ? trim($closureNotes) : null;
        if ($notes !== null && mb_strlen($notes) > self::MAX_CLOSURE_NOTES_LENGTH) {
            throw BatchRecallValidationException::invalidCampaign(
                'closure_notes no puede superar los 500 caracteres.'
            );
        }

        $copy = clone $this;
        $copy->status = BatchRecallCampaignStatus::CLOSED;
        $copy->closedBy = $closedBy;
        $copy->closedAt = trim($closedAt);
        $copy->closureNotes = $notes;

        return $copy;
    }

    /**
     * Anula por falsa alarma solo desde ACTIVE. El original no cambia.
     *
     * @throws BatchRecallConflictException|BatchRecallValidationException
     */
    public function cancel(int $cancelledBy, string $cancelledAt, string $cancelReason): self
    {
        if (!$this->status->isActive()) {
            throw BatchRecallConflictException::terminal($this->recallCode, $this->status->value);
        }

        $this->assertReason('cancel_reason', $cancelReason, self::MIN_REASON_LENGTH, self::MAX_CANCEL_REASON_LENGTH);

        if ($cancelledBy <= 0 || trim($cancelledAt) === '') {
            throw BatchRecallValidationException::invalidCampaign(
                'La cancelación exige cancelled_by positivo y cancelled_at no vacío.'
            );
        }

        $copy = clone $this;
        $copy->status = BatchRecallCampaignStatus::CANCELLED;
        $copy->cancelledBy = $cancelledBy;
        $copy->cancelledAt = trim($cancelledAt);
        $copy->cancelReason = trim($cancelReason);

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
            'recall_code' => $this->recallCode,
            'product_id' => $this->productId,
            'product_sku_snapshot' => $this->productSkuSnapshot,
            'product_name_snapshot' => $this->productNameSnapshot,
            'batch_code' => $this->batchCode,
            'unit_cost_snapshot_eur' => $this->unitCostSnapshotEur,
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'alert_reason' => $this->alertReason,
            'supplier_reference' => $this->supplierReference,
            'external_authority_ref' => $this->externalAuthorityRef,
            'created_by' => $this->createdBy,
            'closed_by' => $this->closedBy,
            'closed_at' => $this->closedAt,
            'closure_notes' => $this->closureNotes,
            'cancelled_by' => $this->cancelledBy,
            'cancelled_at' => $this->cancelledAt,
            'cancel_reason' => $this->cancelReason,
            'created_at' => $this->createdAt,
            'updated_at' => $this->updatedAt,
        ];
    }

    /**
     * Vista del Reponedor: producto y lote, sin importes ni referencias internas.
     *
     * @return array<string, mixed>
     */
    public function toRestockerArray(): array
    {
        return [
            'id' => $this->id,
            'recall_code' => $this->recallCode,
            'product_id' => $this->productId,
            'product_sku_snapshot' => $this->productSkuSnapshot,
            'product_name_snapshot' => $this->productNameSnapshot,
            'batch_code' => $this->batchCode,
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'created_at' => $this->createdAt,
            'updated_at' => $this->updatedAt,
        ];
    }

    /**
     * El Técnico ve lo mismo que el Reponedor: cero importes (Art. V.4).
     *
     * @return array<string, mixed>
     */
    public function toTechnicianArray(): array
    {
        return $this->toRestockerArray();
    }

    /**
     * Vista de Sede/Canal QR: sin lote, sin motivo interno y sin referencias.
     *
     * @return array<string, mixed>
     */
    public function toPublicArray(): array
    {
        return [
            'id' => $this->id,
            'recall_code' => $this->recallCode,
            'product_sku_snapshot' => $this->productSkuSnapshot,
            'product_name_snapshot' => $this->productNameSnapshot,
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'created_at' => $this->createdAt,
        ];
    }

    /**
     * Informe Consolidado A4: expediente sanitario sin ningún importe ni
     * referencia de proveedor (RF-08, Art. V.4).
     *
     * @return array<string, mixed>
     */
    public function toOfficialReportArray(): array
    {
        return [
            'document_title' => 'INFORME CONSOLIDADO DE RETIRADA SANITARIA DE LOTE',
            'recall_code' => $this->recallCode,
            'product' => [
                'id' => $this->productId,
                'sku' => $this->productSkuSnapshot,
                'name' => $this->productNameSnapshot,
            ],
            'batch_code' => $this->batchCode,
            'status' => $this->status->value,
            'status_label' => $this->getStatusLabel(),
            'alert_reason' => $this->alertReason,
            'closed_at' => $this->closedAt,
            'closure_notes' => $this->closureNotes,
            'cancelled_at' => $this->cancelledAt,
            'cancel_reason' => $this->cancelReason,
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
     * @throws BatchRecallValidationException
     */
    private function assertReason(string $field, string $value, int $min, int $max): void
    {
        $reason = trim($value);
        $length = mb_strlen($reason);
        if ($length < $min || $length > $max
            || preg_match('/([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+/u', $reason) !== 1) {
            throw BatchRecallValidationException::reasonRequired($field, $min, $max);
        }
    }
}
