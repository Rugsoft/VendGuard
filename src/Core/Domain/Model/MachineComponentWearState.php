<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Model;

use DateTimeImmutable;
use Exception;
use InvalidArgumentException;
use JsonSerializable;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Enum\WearResetSource;

/**
 * MachineComponentWearState
 *
 * Estado vivo del desgaste de un componente en una máquina (Módulo 40, Tabla 57
 * `machine_component_wear_states`, D1–D4, QA-2, QA-4, Art. III.1 y V.1).
 *
 * **Dos contadores, un solo avance.** `exact_cycles_since_reset` y
 * `provisional_estimated_cycles` se mantienen separados para que una lectura
 * exacta posterior absorba el tramo provisional sin sumar dos veces el mismo
 * periodo. `getEffectiveCycles()` es la suma de ambos y la base de la
 * evaluación; la entidad no decide cuándo se absorbe, solo representa el
 * estado ya conciliado por el motor.
 *
 * **Reset auditado.** `INITIAL_BASELINE` nace sin autor ni motivo. Un reseteo de
 * Coordinación exige autor y motivo real; un cierre de orden exige la orden
 * `USAGE_WEAR` asociada (Art. V.1, QA-4).
 *
 * **Diferimiento anti-bucle.** `deferred_at_stage` conserva la etapa de alerta
 * en la que se difirió (`WARNING_90`, `CRITICAL_100` o `CALENDAR_DUE`), siempre
 * con fecha y motivo real; el evaluador la traduce a `DEFERRED_WAIT_100` o
 * `DEFERRED_MANUAL_ONLY` según corresponda. El estado nunca borra el historial:
 * la baja de la máquina o de la regla lo excluye de KPIs sin eliminarlo
 * (Art. III.1).
 *
 * **Proyecciones (Art. V.4).** Coordinación recibe la ficha completa; el
 * Técnico, los ciclos y la etapa necesarios para actuar, sin motivos ni
 * auditoría interna; el Reponedor cero exposición. `toArray()` y
 * `jsonSerialize()` devuelven `[]` por mínimo privilegio.
 *
 * Dogma Vanilla: PHP 8.2+ puro, propiedades privadas y métodos puros.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class MachineComponentWearState implements JsonSerializable
{
    public const MAX_CYCLES = 999999999;
    public const MIN_REASON_LENGTH = 20;
    public const MAX_REASON_LENGTH = 500;

    private ?int $id;
    private int $machineId;
    private int $ruleId;
    private int $exactCyclesSinceReset;
    private int $provisionalEstimatedCycles;
    private bool $hasExactCycleSource;
    private ?int $lastExactReadingId;
    private ?string $lastExactReadingAt;
    private ?int $lastReadingId;
    private ?string $lastReadingAt;
    private string $lastResetAt;
    private WearResetSource $lastResetSource;
    private ?int $lastResetBy;
    private ?string $lastResetReason;
    private ?int $lastResetOrderId;
    private ?WearAlertStage $deferredAtStage;
    private ?string $deferredAt;
    private ?string $deferredReason;
    private ?int $deferredOrderId;
    private ?string $createdAt;
    private ?string $updatedAt;

    /**
     * @param int|null $id Identificador de fila; `null` antes de persistir.
     * @param int $machineId Máquina del parque.
     * @param int $ruleId Regla de desgaste aplicada.
     * @param string $lastResetAt Instante del último reseteo (obligatorio).
     * @param int $exactCyclesSinceReset Ciclos exactos desde el reseteo.
     * @param int $provisionalEstimatedCycles Tramo provisional M34.
     * @param bool $hasExactCycleSource Existe al menos una lectura exacta.
     * @param int|null $lastExactReadingId Última lectura exacta consolidada.
     * @param string|null $lastExactReadingAt Instante de esa lectura.
     * @param int|null $lastReadingId Última lectura de cualquier fuente.
     * @param string|null $lastReadingAt Instante de esa lectura.
     * @param WearResetSource $lastResetSource Origen del último reseteo.
     * @param int|null $lastResetBy Autor del reseteo.
     * @param string|null $lastResetReason Motivo real del reseteo.
     * @param int|null $lastResetOrderId Orden `USAGE_WEAR` que lo motivó.
     * @param WearAlertStage|null $deferredAtStage Etapa congelada al diferir.
     * @param string|null $deferredAt Instante del diferimiento.
     * @param string|null $deferredReason Motivo real del diferimiento.
     * @param int|null $deferredOrderId Orden desde la que se difirió.
     * @param string|null $createdAt Sello de alta.
     * @param string|null $updatedAt Sello de actualización.
     *
     * @throws InvalidArgumentException Si una cota o una coherencia no se cumplen.
     */
    public function __construct(
        ?int $id,
        int $machineId,
        int $ruleId,
        string $lastResetAt,
        int $exactCyclesSinceReset = 0,
        int $provisionalEstimatedCycles = 0,
        bool $hasExactCycleSource = false,
        ?int $lastExactReadingId = null,
        ?string $lastExactReadingAt = null,
        ?int $lastReadingId = null,
        ?string $lastReadingAt = null,
        WearResetSource $lastResetSource = WearResetSource::INITIAL_BASELINE,
        ?int $lastResetBy = null,
        ?string $lastResetReason = null,
        ?int $lastResetOrderId = null,
        ?WearAlertStage $deferredAtStage = null,
        ?string $deferredAt = null,
        ?string $deferredReason = null,
        ?int $deferredOrderId = null,
        ?string $createdAt = null,
        ?string $updatedAt = null
    ) {
        if ($id !== null && $id <= 0) {
            throw new InvalidArgumentException('El identificador del estado de desgaste debe ser un entero positivo.');
        }

        if ($machineId <= 0 || $ruleId <= 0) {
            throw new InvalidArgumentException('El estado de desgaste exige machine_id y rule_id positivos.');
        }

        self::assertCycles($exactCyclesSinceReset, 'exact_cycles_since_reset');
        self::assertCycles($provisionalEstimatedCycles, 'provisional_estimated_cycles');

        $cleanExactAt = self::normalizeText($lastExactReadingAt);
        $cleanLastReadingAt = self::normalizeText($lastReadingAt);
        $cleanResetAt = trim($lastResetAt);
        if ($cleanResetAt === '') {
            throw new InvalidArgumentException('El estado de desgaste exige last_reset_at.');
        }
        self::parseInstant($cleanResetAt, 'last_reset_at');

        foreach ([
            'last_exact_reading_id' => $lastExactReadingId,
            'last_reading_id' => $lastReadingId,
            'last_reset_by' => $lastResetBy,
            'last_reset_order_id' => $lastResetOrderId,
            'deferred_order_id' => $deferredOrderId,
        ] as $field => $value) {
            if ($value !== null && $value <= 0) {
                throw new InvalidArgumentException(sprintf(
                    'El campo %s debe ser un identificador positivo o null; se recibió %d.',
                    $field,
                    $value
                ));
            }
        }

        if ($hasExactCycleSource) {
            if ($lastExactReadingId === null || $cleanExactAt === null) {
                throw new InvalidArgumentException(
                    'has_exact_cycle_source = TRUE exige last_exact_reading_id y last_exact_reading_at.'
                );
            }
        } else {
            if ($exactCyclesSinceReset !== 0) {
                throw new InvalidArgumentException(
                    'Sin lectura exacta (has_exact_cycle_source = FALSE) no puede haber ciclos exactos.'
                );
            }
            if ($lastExactReadingId !== null || $cleanExactAt !== null) {
                throw new InvalidArgumentException(
                    'Sin lectura exacta no se admiten residuos de last_exact_reading_id/last_exact_reading_at.'
                );
            }
        }

        if ($lastReadingId === null && $cleanLastReadingAt !== null) {
            throw new InvalidArgumentException('last_reading_at exige last_reading_id.');
        }
        if ($lastReadingId !== null && $cleanLastReadingAt === null) {
            throw new InvalidArgumentException('last_reading_id exige last_reading_at.');
        }

        if ($cleanExactAt !== null) {
            self::parseInstant($cleanExactAt, 'last_exact_reading_at');
        }
        if ($cleanLastReadingAt !== null) {
            self::parseInstant($cleanLastReadingAt, 'last_reading_at');
        }

        $cleanResetReason = self::normalizeText($lastResetReason);
        if ($lastResetSource->isInitial()) {
            if ($lastResetBy !== null || $cleanResetReason !== null || $lastResetOrderId !== null) {
                throw new InvalidArgumentException(
                    'Un estado INITIAL_BASELINE no puede conservar autor, motivo ni orden de reseteo.'
                );
            }
        } elseif ($lastResetSource->isCoordinatorManual()) {
            if ($lastResetBy === null) {
                throw new InvalidArgumentException('Un reseteo manual exige last_reset_by.');
            }
            if ($cleanResetReason === null) {
                throw new InvalidArgumentException('Un reseteo manual exige last_reset_reason.');
            }
            self::assertReason($cleanResetReason, 'last_reset_reason');
        } else {
            if ($lastResetOrderId === null) {
                throw new InvalidArgumentException('Un reseteo por orden exige last_reset_order_id.');
            }
            if ($lastResetBy === null) {
                throw new InvalidArgumentException('Un reseteo por orden exige last_reset_by.');
            }
            if ($cleanResetReason !== null) {
                self::assertReason($cleanResetReason, 'last_reset_reason');
            }
        }

        $cleanDeferredAt = self::normalizeText($deferredAt);
        $cleanDeferredReason = self::normalizeText($deferredReason);

        if ($deferredAtStage === null) {
            if ($cleanDeferredAt !== null || $cleanDeferredReason !== null || $deferredOrderId !== null) {
                throw new InvalidArgumentException(
                    'Un estado sin deferred_at_stage no puede conservar residuos de diferimiento.'
                );
            }
        } else {
            if (!$deferredAtStage->isAlert()) {
                throw new InvalidArgumentException(
                    'deferred_at_stage solo admite WARNING_90, CRITICAL_100 o CALENDAR_DUE.'
                );
            }
            if ($cleanDeferredAt === null || $cleanDeferredReason === null) {
                throw new InvalidArgumentException(
                    'Un estado diferido exige deferred_at y un motivo real en deferred_reason.'
                );
            }
            self::parseInstant($cleanDeferredAt, 'deferred_at');
            self::assertReason($cleanDeferredReason, 'deferred_reason');
        }

        if ($createdAt !== null && trim($createdAt) !== '') {
            self::parseInstant(trim($createdAt), 'created_at');
        }
        if ($updatedAt !== null && trim($updatedAt) !== '') {
            self::parseInstant(trim($updatedAt), 'updated_at');
        }

        $this->id = $id;
        $this->machineId = $machineId;
        $this->ruleId = $ruleId;
        $this->exactCyclesSinceReset = $exactCyclesSinceReset;
        $this->provisionalEstimatedCycles = $provisionalEstimatedCycles;
        $this->hasExactCycleSource = $hasExactCycleSource;
        $this->lastExactReadingId = $lastExactReadingId;
        $this->lastExactReadingAt = $cleanExactAt;
        $this->lastReadingId = $lastReadingId;
        $this->lastReadingAt = $cleanLastReadingAt;
        $this->lastResetAt = $cleanResetAt;
        $this->lastResetSource = $lastResetSource;
        $this->lastResetBy = $lastResetBy;
        $this->lastResetReason = $cleanResetReason;
        $this->lastResetOrderId = $lastResetOrderId;
        $this->deferredAtStage = $deferredAtStage;
        $this->deferredAt = $cleanDeferredAt;
        $this->deferredReason = $cleanDeferredReason;
        $this->deferredOrderId = $deferredOrderId;
        $this->createdAt = $createdAt === null ? null : trim($createdAt);
        $this->updatedAt = $updatedAt === null ? null : trim($updatedAt);
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getMachineId(): int
    {
        return $this->machineId;
    }

    public function getRuleId(): int
    {
        return $this->ruleId;
    }

    public function getExactCyclesSinceReset(): int
    {
        return $this->exactCyclesSinceReset;
    }

    public function getProvisionalEstimatedCycles(): int
    {
        return $this->provisionalEstimatedCycles;
    }

    /**
     * Avance efectivo evaluado por el motor: exacto + provisional conciliado.
     */
    public function getEffectiveCycles(): int
    {
        return $this->exactCyclesSinceReset + $this->provisionalEstimatedCycles;
    }

    public function hasExactCycleSource(): bool
    {
        return $this->hasExactCycleSource;
    }

    public function getLastExactReadingId(): ?int
    {
        return $this->lastExactReadingId;
    }

    public function getLastExactReadingAt(): ?string
    {
        return $this->lastExactReadingAt;
    }

    public function getLastReadingId(): ?int
    {
        return $this->lastReadingId;
    }

    public function getLastReadingAt(): ?string
    {
        return $this->lastReadingAt;
    }

    public function getLastResetAt(): string
    {
        return $this->lastResetAt;
    }

    public function getLastResetSource(): WearResetSource
    {
        return $this->lastResetSource;
    }

    public function getLastResetBy(): ?int
    {
        return $this->lastResetBy;
    }

    public function getLastResetReason(): ?string
    {
        return $this->lastResetReason;
    }

    public function getLastResetOrderId(): ?int
    {
        return $this->lastResetOrderId;
    }

    public function getDeferredAtStage(): ?WearAlertStage
    {
        return $this->deferredAtStage;
    }

    public function getDeferredAt(): ?string
    {
        return $this->deferredAt;
    }

    public function getDeferredReason(): ?string
    {
        return $this->deferredReason;
    }

    public function getDeferredOrderId(): ?int
    {
        return $this->deferredOrderId;
    }

    public function getCreatedAt(): ?string
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): ?string
    {
        return $this->updatedAt;
    }

    public function isDeferred(): bool
    {
        return $this->deferredAtStage !== null;
    }

    public function withId(int $id): self
    {
        if ($id <= 0) {
            throw new InvalidArgumentException('El identificador del estado de desgaste debe ser un entero positivo.');
        }

        $clone = clone $this;
        $clone->id = $id;

        return $clone;
    }

    /**
     * Ficha completa del estado, reservada a Coordinación (Art. V.4).
     *
     * @return array<string, mixed>
     */
    public function toCoordinatorArray(): array
    {
        return [
            'id' => $this->id,
            'machine_id' => $this->machineId,
            'rule_id' => $this->ruleId,
            'exact_cycles_since_reset' => $this->exactCyclesSinceReset,
            'provisional_estimated_cycles' => $this->provisionalEstimatedCycles,
            'effective_cycles' => $this->getEffectiveCycles(),
            'has_exact_cycle_source' => $this->hasExactCycleSource,
            'last_exact_reading_id' => $this->lastExactReadingId,
            'last_exact_reading_at' => $this->lastExactReadingAt,
            'last_reading_id' => $this->lastReadingId,
            'last_reading_at' => $this->lastReadingAt,
            'last_reset_at' => $this->lastResetAt,
            'last_reset_source' => $this->lastResetSource->value,
            'last_reset_source_label' => $this->lastResetSource->label(),
            'last_reset_by' => $this->lastResetBy,
            'last_reset_reason' => $this->lastResetReason,
            'last_reset_order_id' => $this->lastResetOrderId,
            'deferred_at_stage' => $this->deferredAtStage?->value,
            'deferred_at_stage_label' => $this->deferredAtStage?->label(),
            'deferred_at' => $this->deferredAt,
            'deferred_reason' => $this->deferredReason,
            'deferred_order_id' => $this->deferredOrderId,
            'created_at' => $this->createdAt,
            'updated_at' => $this->updatedAt,
        ];
    }

    /**
     * Vista operativa del Técnico: ciclos, fechas y etapa, sin auditoría interna.
     *
     * @return array<string, mixed>
     */
    public function toTechnicianArray(): array
    {
        return [
            'id' => $this->id,
            'machine_id' => $this->machineId,
            'rule_id' => $this->ruleId,
            'exact_cycles_since_reset' => $this->exactCyclesSinceReset,
            'provisional_estimated_cycles' => $this->provisionalEstimatedCycles,
            'effective_cycles' => $this->getEffectiveCycles(),
            'has_exact_cycle_source' => $this->hasExactCycleSource,
            'last_exact_reading_at' => $this->lastExactReadingAt,
            'last_reading_at' => $this->lastReadingAt,
            'last_reset_at' => $this->lastResetAt,
            'last_reset_source' => $this->lastResetSource->value,
            'last_reset_source_label' => $this->lastResetSource->label(),
            'deferred_at_stage' => $this->deferredAtStage?->value,
            'deferred_at_stage_label' => $this->deferredAtStage?->label(),
            'deferred_at' => $this->deferredAt,
        ];
    }

    /**
     * El Reponedor no recibe estados de desgaste (RF-08, Art. V.4).
     *
     * @return array<string, mixed>
     */
    public function toRestockerArray(): array
    {
        return [];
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

    private static function assertCycles(int $cycles, string $field): void
    {
        if ($cycles < 0 || $cycles > self::MAX_CYCLES) {
            throw new InvalidArgumentException(sprintf(
                'El campo %s debe estar entre 0 y %d; se recibió %d.',
                $field,
                self::MAX_CYCLES,
                $cycles
            ));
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
