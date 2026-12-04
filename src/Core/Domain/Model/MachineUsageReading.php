<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Model;

use DateTimeImmutable;
use DomainException;
use Exception;
use InvalidArgumentException;
use JsonSerializable;
use VendGuard\Core\Domain\Enum\UsageReadingDeltaSource;
use VendGuard\Core\Domain\Enum\UsageReadingSource;
use VendGuard\Core\Domain\Enum\UsageReadingStatus;

/**
 * MachineUsageReading
 *
 * Fila inmutable del libro mayor de lecturas del contador global de servicios
 * (Módulo 40, Tabla 56 `machine_usage_readings`, D2, RF-03, QA-2, QA-3,
 * Art. III.3 y Art. V.1).
 *
 * **Inmutabilidad por etapas.** La captura queda congelada desde el `INSERT`.
 * La única escritura admitida es la transición `ACTIVE` → `VOIDED` de una
 * lectura `MANUAL_*` con motivo real, autor, nombre congelado y fecha; la
 * entidad la encapsula en `withVoid()`, que devuelve una copia. Un `.dex` o una
 * estimación M34 no se anulan: se corrige la fuente aguas arriba.
 *
 * **Coherencia de delta.** Cada rama de `delta_source` replica su `CHECK`:
 * `INITIAL_BASELINE` sin predecesora ni delta; `PREVIOUS_READING` con
 * predecesora; `RESET_FALLBACK` con reseteo y motivo Art. V.1 si no es `.dex`;
 * `ESTIMATED_UNITS` solo para `RESTOCK_ESTIMATED` con visita M34;
 * `OUT_OF_ORDER_IGNORED` con `out_of_order = TRUE` y delta 0; y `UNAVAILABLE`
 * solo para un `.dex` con retroceso sin `VA104`, delta 0 y contador reanclado
 * (QA-3). Las lecturas no estimadas siempre conservan `counter_value`.
 *
 * **Proyecciones (Art. V.4).** Coordinación recibe la auditoría completa; el
 * Técnico, la lectura operativa sin auditoría de anulación ni identificadores
 * de idempotencia; el Reponedor únicamente el último contador en unidades.
 * `toArray()` y `jsonSerialize()` devuelven la vista del Reponedor.
 *
 * Dogma Vanilla: PHP 8.2+ puro, propiedades privadas y métodos puros.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class MachineUsageReading implements JsonSerializable
{
    public const READING_CODE_PATTERN = '/^USR-[0-9]{4}-[0-9]{4,}$/';
    public const MAX_READING_CODE_LENGTH = 24;
    public const MAX_COUNTER_VALUE = 999999999;
    public const MIN_REASON_LENGTH = 20;
    public const MAX_REASON_LENGTH = 500;
    public const MIN_MUTATION_ID_LENGTH = 8;
    public const MAX_MUTATION_ID_LENGTH = 64;
    public const MUTATION_ID_PATTERN = '/^[A-Za-z0-9_.:-]+$/';
    public const MAX_SNAPSHOT_LENGTH = 32;
    public const MAX_NOTES_LENGTH = 500;
    public const MAX_NAME_LENGTH = 150;

    private ?int $id;
    private string $readingCode;
    private int $machineId;
    private string $machineCodeSnapshot;
    private UsageReadingSource $source;
    private UsageReadingStatus $status;
    private ?int $counterValue;
    private ?int $previousReadingId;
    private int $deltaCycles;
    private UsageReadingDeltaSource $deltaSource;
    private bool $isCounterReset;
    private ?string $counterResetNotes;
    private bool $outOfOrder;
    private bool $isEstimated;
    private ?int $dexAuditId;
    private ?int $restockVisitId;
    private ?int $cashCollectionId;
    private ?int $incidentId;
    private ?int $preventiveOrderId;
    private ?int $recordedBy;
    private ?string $recordedByRoleSnapshot;
    private ?string $recordedByNameSnapshot;
    private ?string $notes;
    private ?string $clientMutationId;
    private string $capturedAt;
    private ?string $voidReason;
    private ?int $voidedBy;
    private ?string $voidedByNameSnapshot;
    private ?string $voidedAt;
    private ?string $createdAt;

    /**
     * @param int|null $id Identificador de fila; `null` antes de persistir.
     * @param string $readingCode Código `USR-AAAA-NNNN`; se normaliza.
     * @param int $machineId Máquina leída.
     * @param string $machineCodeSnapshot Código de máquina congelado.
     * @param UsageReadingSource $source Puerta de entrada de la lectura.
     * @param int|null $counterValue Contador global en unidades.
     * @param int $deltaCycles Avance consolidado (0..999 999 999).
     * @param UsageReadingDeltaSource $deltaSource Rama de cálculo del delta.
     * @param string $capturedAt Instante real de captura.
     * @param UsageReadingStatus $status Estado `ACTIVE`/`VOIDED`.
     * @param int|null $previousReadingId Lectura predecesora de la cadena.
     * @param bool $isCounterReset Se detectó retroceso del contador.
     * @param string|null $counterResetNotes Motivo Art. V.1 del reseteo.
     * @param bool $outOfOrder Llegó tarde y se ignoró sin recalcular.
     * @param bool $isEstimated Lectura provisional M34.
     * @param int|null $dexAuditId Volcado M39 que la origina.
     * @param int|null $restockVisitId Visita M34 que la origina.
     * @param int|null $cashCollectionId Recaudación M35 relacionada.
     * @param int|null $incidentId Incidencia relacionada.
     * @param int|null $preventiveOrderId Orden `USAGE_WEAR` relacionada.
     * @param int|null $recordedBy Actor que teclea la lectura.
     * @param string|null $recordedByRoleSnapshot Rol congelado del actor.
     * @param string|null $recordedByNameSnapshot Nombre congelado del actor.
     * @param string|null $notes Observaciones operativas.
     * @param string|null $clientMutationId Idempotencia Offline M24.
     * @param string|null $voidReason Motivo real de anulación.
     * @param int|null $voidedBy Usuario que anula.
     * @param string|null $voidedByNameSnapshot Nombre congelado del anulador.
     * @param string|null $voidedAt Instante de la anulación.
     * @param string|null $createdAt Sello de alta.
     *
     * @throws InvalidArgumentException Si una cota o una coherencia no se cumplen.
     */
    public function __construct(
        ?int $id,
        string $readingCode,
        int $machineId,
        string $machineCodeSnapshot,
        UsageReadingSource $source,
        ?int $counterValue,
        int $deltaCycles,
        UsageReadingDeltaSource $deltaSource,
        string $capturedAt,
        UsageReadingStatus $status = UsageReadingStatus::ACTIVE,
        ?int $previousReadingId = null,
        bool $isCounterReset = false,
        ?string $counterResetNotes = null,
        bool $outOfOrder = false,
        bool $isEstimated = false,
        ?int $dexAuditId = null,
        ?int $restockVisitId = null,
        ?int $cashCollectionId = null,
        ?int $incidentId = null,
        ?int $preventiveOrderId = null,
        ?int $recordedBy = null,
        ?string $recordedByRoleSnapshot = null,
        ?string $recordedByNameSnapshot = null,
        ?string $notes = null,
        ?string $clientMutationId = null,
        ?string $voidReason = null,
        ?int $voidedBy = null,
        ?string $voidedByNameSnapshot = null,
        ?string $voidedAt = null,
        ?string $createdAt = null
    ) {
        if ($id !== null && $id <= 0) {
            throw new InvalidArgumentException('El identificador de la lectura de desgaste debe ser un entero positivo.');
        }

        if ($machineId <= 0) {
            throw new InvalidArgumentException('La lectura de desgaste debe referenciar una máquina existente.');
        }

        $cleanCode = strtoupper(trim($readingCode));
        if (mb_strlen($cleanCode, 'UTF-8') > self::MAX_READING_CODE_LENGTH
            || preg_match(self::READING_CODE_PATTERN, $cleanCode) !== 1) {
            throw new InvalidArgumentException(
                'El reading_code debe cumplir USR-AAAA-NNNN, con un máximo de 24 caracteres.'
            );
        }

        $cleanMachineCode = trim($machineCodeSnapshot);
        if ($cleanMachineCode === '' || mb_strlen($cleanMachineCode, 'UTF-8') > self::MAX_SNAPSHOT_LENGTH) {
            throw new InvalidArgumentException('El machine_code_snapshot debe tener entre 1 y 32 caracteres.');
        }

        if ($counterValue !== null && ($counterValue < 0 || $counterValue > self::MAX_COUNTER_VALUE)) {
            throw new InvalidArgumentException(sprintf(
                'El counter_value debe ser NULL o estar entre 0 y %d; se recibió %d.',
                self::MAX_COUNTER_VALUE,
                $counterValue
            ));
        }

        if ($deltaCycles < 0 || $deltaCycles > self::MAX_COUNTER_VALUE) {
            throw new InvalidArgumentException(sprintf(
                'El delta_cycles debe estar entre 0 y %d; se recibió %d.',
                self::MAX_COUNTER_VALUE,
                $deltaCycles
            ));
        }

        if (!$isEstimated && $counterValue === null) {
            throw new InvalidArgumentException(
                'Una lectura no estimada exige counter_value; solo RESTOCK_ESTIMATED puede dejarlo NULL.'
            );
        }

        if ($isEstimated !== $source->isEstimated()) {
            throw new InvalidArgumentException(
                'La fuente RESTOCK_ESTIMATED exige is_estimated = TRUE y ninguna otra fuente puede ser estimada.'
            );
        }

        foreach ([
            'previous_reading_id' => $previousReadingId,
            'dex_audit_id' => $dexAuditId,
            'restock_visit_id' => $restockVisitId,
            'cash_collection_id' => $cashCollectionId,
            'incident_id' => $incidentId,
            'preventive_order_id' => $preventiveOrderId,
            'recorded_by' => $recordedBy,
            'voided_by' => $voidedBy,
        ] as $field => $value) {
            if ($value !== null && $value <= 0) {
                throw new InvalidArgumentException(sprintf(
                    'El campo %s debe ser un identificador positivo o null; se recibió %d.',
                    $field,
                    $value
                ));
            }
        }

        if ($source->isDexAudit() && $dexAuditId === null) {
            throw new InvalidArgumentException('Una lectura DEX_AUDIT exige dex_audit_id.');
        }
        if (!$source->isDexAudit() && $dexAuditId !== null) {
            throw new InvalidArgumentException('Solo una lectura DEX_AUDIT puede llevar dex_audit_id.');
        }
        if ($source->isEstimated() && $restockVisitId === null) {
            throw new InvalidArgumentException('Una lectura RESTOCK_ESTIMATED exige restock_visit_id.');
        }

        $cleanRole = self::normalizeText($recordedByRoleSnapshot);
        if ($cleanRole !== null) {
            $cleanRole = strtoupper($cleanRole);
            if (UserRole::tryFrom($cleanRole) === null) {
                throw new InvalidArgumentException(
                    'El recorded_by_role_snapshot debe ser COORDINATOR, TECHNICIAN o RESTOCKER.'
                );
            }
        }

        $cleanRecordedName = self::normalizeText($recordedByNameSnapshot);
        if ($cleanRecordedName !== null && mb_strlen($cleanRecordedName, 'UTF-8') > self::MAX_NAME_LENGTH) {
            throw new InvalidArgumentException('El recorded_by_name_snapshot no puede superar los 150 caracteres.');
        }

        $cleanNotes = self::normalizeText($notes);
        if ($cleanNotes !== null && mb_strlen($cleanNotes, 'UTF-8') > self::MAX_NOTES_LENGTH) {
            throw new InvalidArgumentException('El campo notes no puede superar los 500 caracteres.');
        }

        $cleanMutationId = self::normalizeText($clientMutationId);
        if ($cleanMutationId !== null) {
            $length = mb_strlen($cleanMutationId, 'UTF-8');
            if ($length < self::MIN_MUTATION_ID_LENGTH
                || $length > self::MAX_MUTATION_ID_LENGTH
                || preg_match(self::MUTATION_ID_PATTERN, $cleanMutationId) !== 1) {
                throw new InvalidArgumentException(sprintf(
                    'El client_mutation_id debe tener entre %d y %d caracteres de [A-Za-z0-9_.:-].',
                    self::MIN_MUTATION_ID_LENGTH,
                    self::MAX_MUTATION_ID_LENGTH
                ));
            }
        }

        $cleanCapturedAt = trim($capturedAt);
        if ($cleanCapturedAt === '') {
            throw new InvalidArgumentException('La lectura de desgaste exige captured_at.');
        }
        self::parseInstant($cleanCapturedAt, 'captured_at');

        $cleanResetNotes = self::normalizeText($counterResetNotes);
        if ($cleanResetNotes !== null && mb_strlen($cleanResetNotes, 'UTF-8') > self::MAX_REASON_LENGTH) {
            throw new InvalidArgumentException('El counter_reset_notes no puede superar los 500 caracteres.');
        }
        if (!$isCounterReset && $cleanResetNotes !== null) {
            throw new InvalidArgumentException(
                'counter_reset_notes solo acompaña a una lectura con is_counter_reset = TRUE.'
            );
        }
        if ($isCounterReset && !$source->isDexAudit()) {
            if ($cleanResetNotes === null) {
                throw new InvalidArgumentException(
                    'Una lectura manual con is_counter_reset = TRUE exige counter_reset_notes real (Art. V.1).'
                );
            }
            self::assertReason($cleanResetNotes, 'counter_reset_notes');
        }

        self::assertDeltaCoherence(
            $source,
            $deltaSource,
            $previousReadingId,
            $isCounterReset,
            $outOfOrder,
            $isEstimated,
            $restockVisitId,
            $deltaCycles
        );

        $cleanVoidReason = self::normalizeText($voidReason);
        $cleanVoidedName = self::normalizeText($voidedByNameSnapshot);
        $cleanVoidedAt = self::normalizeText($voidedAt);

        if ($status->isVoided()) {
            if (!$source->isManual()) {
                throw new InvalidArgumentException(
                    'Solo una lectura MANUAL_* puede estar VOIDED; un .dex o una estimación no se anulan.'
                );
            }
            self::assertVoidPayload(
                $cleanVoidReason,
                $voidedBy,
                $cleanVoidedName,
                $cleanVoidedAt,
                $cleanCapturedAt,
                $createdAt
            );
        } elseif ($cleanVoidReason !== null
            || $voidedBy !== null
            || $cleanVoidedName !== null
            || $cleanVoidedAt !== null) {
            throw new InvalidArgumentException(
                'Una lectura ACTIVE no puede conservar residuos de anulación (motivo, autor o fecha).'
            );
        }

        $cleanCreatedAt = self::normalizeText($createdAt);
        if ($cleanCreatedAt !== null) {
            self::parseInstant($cleanCreatedAt, 'created_at');
        }

        $this->id = $id;
        $this->readingCode = $cleanCode;
        $this->machineId = $machineId;
        $this->machineCodeSnapshot = $cleanMachineCode;
        $this->source = $source;
        $this->status = $status;
        $this->counterValue = $counterValue;
        $this->previousReadingId = $previousReadingId;
        $this->deltaCycles = $deltaCycles;
        $this->deltaSource = $deltaSource;
        $this->isCounterReset = $isCounterReset;
        $this->counterResetNotes = $cleanResetNotes;
        $this->outOfOrder = $outOfOrder;
        $this->isEstimated = $isEstimated;
        $this->dexAuditId = $dexAuditId;
        $this->restockVisitId = $restockVisitId;
        $this->cashCollectionId = $cashCollectionId;
        $this->incidentId = $incidentId;
        $this->preventiveOrderId = $preventiveOrderId;
        $this->recordedBy = $recordedBy;
        $this->recordedByRoleSnapshot = $cleanRole;
        $this->recordedByNameSnapshot = $cleanRecordedName;
        $this->notes = $cleanNotes;
        $this->clientMutationId = $cleanMutationId;
        $this->capturedAt = $cleanCapturedAt;
        $this->voidReason = $cleanVoidReason;
        $this->voidedBy = $voidedBy;
        $this->voidedByNameSnapshot = $cleanVoidedName;
        $this->voidedAt = $cleanVoidedAt;
        $this->createdAt = $cleanCreatedAt;
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getReadingCode(): string
    {
        return $this->readingCode;
    }

    public function getMachineId(): int
    {
        return $this->machineId;
    }

    public function getMachineCodeSnapshot(): string
    {
        return $this->machineCodeSnapshot;
    }

    public function getSource(): UsageReadingSource
    {
        return $this->source;
    }

    public function getStatus(): UsageReadingStatus
    {
        return $this->status;
    }

    public function getCounterValue(): ?int
    {
        return $this->counterValue;
    }

    public function getPreviousReadingId(): ?int
    {
        return $this->previousReadingId;
    }

    public function getDeltaCycles(): int
    {
        return $this->deltaCycles;
    }

    public function getDeltaSource(): UsageReadingDeltaSource
    {
        return $this->deltaSource;
    }

    public function isCounterReset(): bool
    {
        return $this->isCounterReset;
    }

    public function getCounterResetNotes(): ?string
    {
        return $this->counterResetNotes;
    }

    public function isOutOfOrder(): bool
    {
        return $this->outOfOrder;
    }

    public function isEstimated(): bool
    {
        return $this->isEstimated;
    }

    public function getDexAuditId(): ?int
    {
        return $this->dexAuditId;
    }

    public function getRestockVisitId(): ?int
    {
        return $this->restockVisitId;
    }

    public function getCashCollectionId(): ?int
    {
        return $this->cashCollectionId;
    }

    public function getIncidentId(): ?int
    {
        return $this->incidentId;
    }

    public function getPreventiveOrderId(): ?int
    {
        return $this->preventiveOrderId;
    }

    public function getRecordedBy(): ?int
    {
        return $this->recordedBy;
    }

    public function getRecordedByRoleSnapshot(): ?string
    {
        return $this->recordedByRoleSnapshot;
    }

    public function getRecordedByNameSnapshot(): ?string
    {
        return $this->recordedByNameSnapshot;
    }

    public function getNotes(): ?string
    {
        return $this->notes;
    }

    public function getClientMutationId(): ?string
    {
        return $this->clientMutationId;
    }

    public function getCapturedAt(): string
    {
        return $this->capturedAt;
    }

    public function getVoidReason(): ?string
    {
        return $this->voidReason;
    }

    public function getVoidedBy(): ?int
    {
        return $this->voidedBy;
    }

    public function getVoidedByNameSnapshot(): ?string
    {
        return $this->voidedByNameSnapshot;
    }

    public function getVoidedAt(): ?string
    {
        return $this->voidedAt;
    }

    public function getCreatedAt(): ?string
    {
        return $this->createdAt;
    }

    public function isActive(): bool
    {
        return $this->status->isActive();
    }

    public function isVoided(): bool
    {
        return $this->status->isVoided();
    }

    public function isManual(): bool
    {
        return $this->source->isManual();
    }

    public function withId(int $id): self
    {
        if ($id <= 0) {
            throw new InvalidArgumentException('El identificador de la lectura de desgaste debe ser un entero positivo.');
        }

        $clone = clone $this;
        $clone->id = $id;

        return $clone;
    }

    /**
     * Anulación lógica única `ACTIVE` → `VOIDED` de una lectura `MANUAL_*`.
     *
     * La fila original no se toca: el repositorio persiste la copia y el
     * disparador `enforce_usage_reading_immutability()` acepta exactamente esa
     * transición (QA-2, Art. III.3 y V.1).
     */
    public function withVoid(string $voidReason, int $voidedBy, string $voidedByName, string $voidedAt): self
    {
        if (!$this->status->isActive()) {
            throw new DomainException('La lectura ya está anulada: la transición es única y terminal.');
        }

        if (!$this->source->isManual()) {
            throw new DomainException('Solo una lectura MANUAL_* puede anularse lógicamente.');
        }

        $cleanReason = trim($voidReason);
        $cleanName = trim($voidedByName);
        $cleanAt = trim($voidedAt);
        if ($voidedBy <= 0) {
            throw new InvalidArgumentException('El voided_by debe ser un identificador positivo.');
        }

        self::assertVoidPayload(
            self::normalizeText($cleanReason),
            $voidedBy,
            self::normalizeText($cleanName),
            self::normalizeText($cleanAt),
            $this->capturedAt,
            $this->createdAt
        );

        $clone = clone $this;
        $clone->status = UsageReadingStatus::VOIDED;
        $clone->voidReason = $cleanReason;
        $clone->voidedBy = $voidedBy;
        $clone->voidedByNameSnapshot = $cleanName;
        $clone->voidedAt = $cleanAt;

        return $clone;
    }

    /**
     * Auditoría completa de la lectura, reservada a Coordinación (Art. V.4).
     *
     * @return array<string, mixed>
     */
    public function toCoordinatorArray(): array
    {
        return [
            'id' => $this->id,
            'reading_code' => $this->readingCode,
            'machine_id' => $this->machineId,
            'machine_code_snapshot' => $this->machineCodeSnapshot,
            'source' => $this->source->value,
            'source_label' => $this->source->label(),
            'status' => $this->status->value,
            'status_label' => $this->status->label(),
            'counter_value' => $this->counterValue,
            'previous_reading_id' => $this->previousReadingId,
            'delta_cycles' => $this->deltaCycles,
            'delta_source' => $this->deltaSource->value,
            'delta_source_label' => $this->deltaSource->label(),
            'is_counter_reset' => $this->isCounterReset,
            'counter_reset_notes' => $this->counterResetNotes,
            'out_of_order' => $this->outOfOrder,
            'is_estimated' => $this->isEstimated,
            'dex_audit_id' => $this->dexAuditId,
            'restock_visit_id' => $this->restockVisitId,
            'cash_collection_id' => $this->cashCollectionId,
            'incident_id' => $this->incidentId,
            'preventive_order_id' => $this->preventiveOrderId,
            'recorded_by' => $this->recordedBy,
            'recorded_by_role_snapshot' => $this->recordedByRoleSnapshot,
            'recorded_by_name_snapshot' => $this->recordedByNameSnapshot,
            'notes' => $this->notes,
            'client_mutation_id' => $this->clientMutationId,
            'captured_at' => $this->capturedAt,
            'void_reason' => $this->voidReason,
            'voided_by' => $this->voidedBy,
            'voided_by_name_snapshot' => $this->voidedByNameSnapshot,
            'voided_at' => $this->voidedAt,
            'created_at' => $this->createdAt,
        ];
    }

    /**
     * Vista operativa del Técnico, sin auditoría de anulación ni idempotencia.
     *
     * @return array<string, mixed>
     */
    public function toTechnicianArray(): array
    {
        return [
            'id' => $this->id,
            'reading_code' => $this->readingCode,
            'machine_id' => $this->machineId,
            'machine_code_snapshot' => $this->machineCodeSnapshot,
            'source' => $this->source->value,
            'source_label' => $this->source->label(),
            'status' => $this->status->value,
            'status_label' => $this->status->label(),
            'counter_value' => $this->counterValue,
            'previous_reading_id' => $this->previousReadingId,
            'delta_cycles' => $this->deltaCycles,
            'delta_source' => $this->deltaSource->value,
            'delta_source_label' => $this->deltaSource->label(),
            'is_counter_reset' => $this->isCounterReset,
            'counter_reset_notes' => $this->counterResetNotes,
            'out_of_order' => $this->outOfOrder,
            'is_estimated' => $this->isEstimated,
            'incident_id' => $this->incidentId,
            'preventive_order_id' => $this->preventiveOrderId,
            'recorded_by_name_snapshot' => $this->recordedByNameSnapshot,
            'notes' => $this->notes,
            'captured_at' => $this->capturedAt,
            'created_at' => $this->createdAt,
        ];
    }

    /**
     * Último contador en unidades para el Reponedor, sin delta ni auditoría.
     *
     * @return array<string, mixed>
     */
    public function toRestockerArray(): array
    {
        return [
            'id' => $this->id,
            'reading_code' => $this->readingCode,
            'machine_id' => $this->machineId,
            'machine_code_snapshot' => $this->machineCodeSnapshot,
            'status' => $this->status->value,
            'status_label' => $this->status->label(),
            'counter_value' => $this->counterValue,
            'is_estimated' => $this->isEstimated,
            'captured_at' => $this->capturedAt,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return $this->toRestockerArray();
    }

    /**
     * @return array<string, mixed>
     */
    public function jsonSerialize(): array
    {
        return $this->toRestockerArray();
    }

    /**
     * Espejo de la coherencia de `source`/`delta_source` (RF-03, QA-2, QA-3).
     */
    private static function assertDeltaCoherence(
        UsageReadingSource $source,
        UsageReadingDeltaSource $deltaSource,
        ?int $previousReadingId,
        bool $isCounterReset,
        bool $outOfOrder,
        bool $isEstimated,
        ?int $restockVisitId,
        int $deltaCycles
    ): void {
        $valid = match ($deltaSource) {
            UsageReadingDeltaSource::INITIAL_BASELINE => $previousReadingId === null
                && !$isCounterReset
                && !$outOfOrder
                && !$isEstimated
                && $deltaCycles === 0,
            UsageReadingDeltaSource::PREVIOUS_READING => $previousReadingId !== null
                && !$isCounterReset
                && !$outOfOrder
                && !$isEstimated,
            UsageReadingDeltaSource::RESET_FALLBACK => $previousReadingId !== null
                && $isCounterReset
                && !$outOfOrder
                && !$isEstimated,
            UsageReadingDeltaSource::ESTIMATED_UNITS => $previousReadingId !== null
                && $isEstimated
                && $source->isEstimated()
                && $restockVisitId !== null
                && !$isCounterReset
                && !$outOfOrder,
            UsageReadingDeltaSource::OUT_OF_ORDER_IGNORED => $outOfOrder
                && !$isCounterReset
                && $deltaCycles === 0
                && (!$isEstimated || $source->isEstimated()),
            UsageReadingDeltaSource::UNAVAILABLE => $source->isDexAudit()
                && $previousReadingId !== null
                && $isCounterReset
                && !$outOfOrder
                && !$isEstimated
                && $deltaCycles === 0,
        };

        if (!$valid) {
            throw new InvalidArgumentException(sprintf(
                'La rama de delta «%s» no es coherente con previous_reading_id, is_counter_reset, out_of_order, is_estimated, la fuente ni delta_cycles.',
                $deltaSource->value
            ));
        }
    }

    /**
     * Espejo de la guarda de anulación Art. V.1 / QA-2.
     */
    private static function assertVoidPayload(
        ?string $voidReason,
        ?int $voidedBy,
        ?string $voidedByName,
        ?string $voidedAt,
        string $capturedAt,
        ?string $createdAt
    ): void {
        if ($voidReason === null || $voidedBy === null || $voidedByName === null || $voidedAt === null) {
            throw new InvalidArgumentException(
                'Una lectura VOIDED exige motivo, autor, nombre congelado y fecha de anulación.'
            );
        }

        self::assertReason($voidReason, 'void_reason');

        if (mb_strlen($voidedByName, 'UTF-8') > self::MAX_NAME_LENGTH) {
            throw new InvalidArgumentException('El nombre congelado del anulador no puede superar los 150 caracteres.');
        }

        $voidInstant = self::parseInstant($voidedAt, 'voided_at');
        $captureInstant = self::parseInstant($capturedAt, 'captured_at');
        if ($voidInstant < $captureInstant) {
            throw new InvalidArgumentException('La anulación no puede ser anterior a la captura de la lectura.');
        }
        if ($createdAt !== null && trim($createdAt) !== '') {
            $createdInstant = self::parseInstant(trim($createdAt), 'created_at');
            if ($voidInstant < $createdInstant) {
                throw new InvalidArgumentException('La anulación no puede ser anterior al alta de la lectura.');
            }
        }
    }

    private static function assertReason(string $reason, string $field): void
    {
        $length = mb_strlen($reason, 'UTF-8');
        if ($length < self::MIN_REASON_LENGTH || $length > self::MAX_REASON_LENGTH) {
            throw new InvalidArgumentException(sprintf(
                'El campo %s exige un motivo real de %d a %d caracteres; se recibieron %d.',
                $field,
                self::MIN_REASON_LENGTH,
                self::MAX_REASON_LENGTH,
                $length
            ));
        }

        if (preg_match('/([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+/u', $reason) !== 1) {
            throw new InvalidArgumentException(sprintf(
                'El campo %s exige al menos tres bloques alfanuméricos reales (Art. V.1).',
                $field
            ));
        }
    }

    private static function normalizeText(?string $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $clean = trim($value);

        return $clean === '' ? null : $clean;
    }

    private static function parseInstant(string $value, string $field): DateTimeImmutable
    {
        try {
            return new DateTimeImmutable($value);
        } catch (Exception $exception) {
            throw new InvalidArgumentException(sprintf(
                'El campo %s no es una fecha interpretable: %s.',
                $field,
                $exception->getMessage()
            ), 0, $exception);
        }
    }
}
