<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Model;

use DateTimeImmutable;
use DomainException;
use Exception;
use InvalidArgumentException;
use JsonSerializable;
use VendGuard\Core\Domain\Enum\UsageWearItemOutcome;
use VendGuard\Core\Domain\Enum\WearAlertStage;

/**
 * PreventiveOrderWearItem
 *
 * Componente en alerta dentro de una orden `USAGE_WEAR` (Módulo 40, Tabla 58
 * `preventive_order_wear_items`, D3, D4, RF-04, RF-05, QA-4, QA-5, Art. V.1
 * y Art. V.4).
 *
 * **Snapshots, no referencias vivas.** El ítem congela código, nombre, límites,
 * umbral, techo temporal y datos del repuesto en el momento del disparo. Editar
 * la regla o cambiar el modelo de la máquina no reescribe órdenes ya emitidas
 * (QA-4).
 *
 * **Dictamen único.** El ítem nace `PENDING` y solo puede cerrarse una vez:
 * `SERVICED_OR_REPLACED`, `DEFERRED` o `RESOLVED_EXTERNALLY`. Los dos últimos
 * exigen motivo real de 20..500 caracteres con al menos tres bloques
 * alfanuméricos; `withOutcome()` devuelve una copia y conserva intacto el
 * original. Tras dejar `PENDING`, la fila queda inmutable (Art. III.3).
 *
 * **Proyecciones (Art. V.4).** Coordinación recibe snapshots y coste de
 * referencia; el Técnico ve el repuesto y su disponibilidad en unidades, pero
 * jamás `reference_cost` ni identificadores internos de regla/estado; el
 * Reponedor no ve órdenes `USAGE_WEAR` (`[]`). `toArray()`/`jsonSerialize()`
 * devuelven la vista del Técnico, ya sin costes.
 *
 * Dogma Vanilla: PHP 8.2+ puro, propiedades privadas y métodos puros.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class PreventiveOrderWearItem implements JsonSerializable
{
    public const COMPONENT_CODE_PATTERN = '/^[A-Z0-9_]{3,40}$/';
    public const MIN_CYCLE_LIMIT = 1;
    public const MAX_CYCLE_LIMIT = 999999999;
    public const MIN_WARNING_THRESHOLD_PCT = 50;
    public const MAX_WARNING_THRESHOLD_PCT = 99;
    public const MIN_MAX_INTERVAL_DAYS = 1;
    public const MAX_MAX_INTERVAL_DAYS = 1825;
    public const MAX_CYCLES = 999999999;
    public const MIN_REASON_LENGTH = 20;
    public const MAX_REASON_LENGTH = 500;
    public const MAX_REFERENCE_COST = 9999999999.99;

    private ?int $id;
    private int $preventiveOrderId;
    private int $machineWearStateId;
    private int $ruleId;
    private string $componentCodeSnapshot;
    private string $componentNameSnapshot;
    private ?int $sparePartIdSnapshot;
    private ?string $sparePartCodeSnapshot;
    private ?string $sparePartNameSnapshot;
    private int $cycleLimitSnapshot;
    private int $warningThresholdPctSnapshot;
    private ?int $maxIntervalDaysSnapshot;
    private int $cyclesAtTrigger;
    private int $daysSinceResetAtTrigger;
    private WearAlertStage $triggerStage;
    private UsageWearItemOutcome $outcome;
    private ?string $technicianNotes;
    private ?int $cyclesAtCompletion;
    private bool $resetApplied;
    private ?string $completedAt;
    private ?string $createdAt;
    private ?string $updatedAt;
    private ?float $sparePartReferenceCost;

    /**
     * @param int|null $id Identificador de fila; `null` antes de persistir.
     * @param int $preventiveOrderId Orden `USAGE_WEAR` padre.
     * @param int $machineWearStateId Estado de desgaste que lo origina.
     * @param int $ruleId Regla congelada.
     * @param string $componentCodeSnapshot Código del componente.
     * @param string $componentNameSnapshot Nombre del componente.
     * @param int $cycleLimitSnapshot Límite de ciclos congelado.
     * @param int $warningThresholdPctSnapshot Umbral congelado (50..99).
     * @param int $cyclesAtTrigger Ciclos efectivos al disparar.
     * @param int $daysSinceResetAtTrigger Días desde el último reseteo.
     * @param WearAlertStage $triggerStage Etapa que motivó el ítem.
     * @param UsageWearItemOutcome $outcome Dictamen; nace `PENDING`.
     * @param int|null $sparePartIdSnapshot Repuesto M06 congelado.
     * @param string|null $sparePartCodeSnapshot Código del repuesto.
     * @param string|null $sparePartNameSnapshot Nombre del repuesto.
     * @param int|null $maxIntervalDaysSnapshot Techo temporal congelado.
     * @param string|null $technicianNotes Notas/dictamen del Técnico.
     * @param int|null $cyclesAtCompletion Ciclos al cierre.
     * @param bool $resetApplied El cierre aplicó reseteo.
     * @param string|null $completedAt Instante del dictamen.
     * @param string|null $createdAt Sello de alta.
     * @param string|null $updatedAt Sello de actualización.
     * @param float|null $sparePartReferenceCost Enriquecimiento de lectura
     *        desde M06; no es columna de la Tabla 58 y solo sale en Coordinación.
     *
     * @throws InvalidArgumentException Si una cota, un formato o una coherencia
     *                                  del contrato no se cumplen.
     */
    public function __construct(
        ?int $id,
        int $preventiveOrderId,
        int $machineWearStateId,
        int $ruleId,
        string $componentCodeSnapshot,
        string $componentNameSnapshot,
        int $cycleLimitSnapshot,
        int $warningThresholdPctSnapshot,
        int $cyclesAtTrigger,
        int $daysSinceResetAtTrigger,
        WearAlertStage $triggerStage,
        UsageWearItemOutcome $outcome = UsageWearItemOutcome::PENDING,
        ?int $sparePartIdSnapshot = null,
        ?string $sparePartCodeSnapshot = null,
        ?string $sparePartNameSnapshot = null,
        ?int $maxIntervalDaysSnapshot = null,
        ?string $technicianNotes = null,
        ?int $cyclesAtCompletion = null,
        bool $resetApplied = false,
        ?string $completedAt = null,
        ?string $createdAt = null,
        ?string $updatedAt = null,
        ?float $sparePartReferenceCost = null
    ) {
        if ($id !== null && $id <= 0) {
            throw new InvalidArgumentException('El identificador del ítem de desgaste debe ser un entero positivo.');
        }

        foreach ([
            'preventive_order_id' => $preventiveOrderId,
            'machine_wear_state_id' => $machineWearStateId,
            'rule_id' => $ruleId,
        ] as $field => $value) {
            if ($value === null || $value <= 0) {
                throw new InvalidArgumentException(sprintf(
                    'El campo %s debe ser un identificador positivo.',
                    $field
                ));
            }
        }

        if ($sparePartIdSnapshot !== null && $sparePartIdSnapshot <= 0) {
            throw new InvalidArgumentException('El spare_part_id_snapshot debe ser un identificador positivo o null.');
        }

        $code = strtoupper(trim($componentCodeSnapshot));
        if (preg_match(self::COMPONENT_CODE_PATTERN, $code) !== 1) {
            throw new InvalidArgumentException(
                'El component_code_snapshot debe cumplir ^[A-Z0-9_]{3,40}$.'
            );
        }

        $name = trim($componentNameSnapshot);
        if ($name === '' || mb_strlen($name, 'UTF-8') > 120) {
            throw new InvalidArgumentException('El component_name_snapshot debe tener entre 1 y 120 caracteres.');
        }

        if ($cycleLimitSnapshot < self::MIN_CYCLE_LIMIT || $cycleLimitSnapshot > self::MAX_CYCLE_LIMIT) {
            throw new InvalidArgumentException('El cycle_limit_snapshot debe estar entre 1 y 999 999 999.');
        }

        if ($warningThresholdPctSnapshot < self::MIN_WARNING_THRESHOLD_PCT
            || $warningThresholdPctSnapshot > self::MAX_WARNING_THRESHOLD_PCT) {
            throw new InvalidArgumentException('El warning_threshold_pct_snapshot debe estar entre 50 y 99.');
        }

        if ($maxIntervalDaysSnapshot !== null
            && ($maxIntervalDaysSnapshot < self::MIN_MAX_INTERVAL_DAYS
                || $maxIntervalDaysSnapshot > self::MAX_MAX_INTERVAL_DAYS)) {
            throw new InvalidArgumentException('El max_interval_days_snapshot debe ser NULL o estar entre 1 y 1825.');
        }

        if ($cyclesAtTrigger < 0 || $cyclesAtTrigger > self::MAX_CYCLES) {
            throw new InvalidArgumentException('El cycles_at_trigger debe estar entre 0 y 999 999 999.');
        }

        if ($daysSinceResetAtTrigger < 0) {
            throw new InvalidArgumentException('El days_since_reset_at_trigger no puede ser negativo.');
        }

        if (!$triggerStage->canTriggerOrder()) {
            throw new InvalidArgumentException(
                'El trigger_stage debe ser una etapa de alerta real (WARNING_90, CRITICAL_100 o CALENDAR_DUE).'
            );
        }

        $cleanPartCode = self::normalizeText($sparePartCodeSnapshot);
        $cleanPartName = self::normalizeText($sparePartNameSnapshot);
        if (($cleanPartCode !== null || $cleanPartName !== null) && $sparePartIdSnapshot === null) {
            throw new InvalidArgumentException(
                'Un spare_part_code_snapshot o spare_part_name_snapshot exige spare_part_id_snapshot.'
            );
        }
        if ($cleanPartCode !== null && mb_strlen($cleanPartCode, 'UTF-8') > 50) {
            throw new InvalidArgumentException('El spare_part_code_snapshot no puede superar los 50 caracteres.');
        }
        if ($cleanPartName !== null && mb_strlen($cleanPartName, 'UTF-8') > 150) {
            throw new InvalidArgumentException('El spare_part_name_snapshot no puede superar los 150 caracteres.');
        }

        if ($sparePartReferenceCost !== null
            && ($sparePartReferenceCost < 0.0 || $sparePartReferenceCost > self::MAX_REFERENCE_COST)) {
            throw new InvalidArgumentException(
                'El reference_cost enriquecido del repuesto no puede ser negativo ni superar el techo monetario.'
            );
        }

        if ($cyclesAtCompletion !== null && ($cyclesAtCompletion < 0 || $cyclesAtCompletion > self::MAX_CYCLES)) {
            throw new InvalidArgumentException('El cycles_at_completion debe ser NULL o estar entre 0 y 999 999 999.');
        }

        $cleanNotes = self::normalizeText($technicianNotes);
        if ($cleanNotes !== null && mb_strlen($cleanNotes, 'UTF-8') > self::MAX_REASON_LENGTH) {
            throw new InvalidArgumentException('El campo technician_notes no puede superar los 500 caracteres.');
        }

        $cleanCompletedAt = self::normalizeText($completedAt);
        self::assertOutcomeCoherence($outcome, $cleanNotes, $cyclesAtCompletion, $resetApplied, $cleanCompletedAt);

        $cleanCreatedAt = self::normalizeText($createdAt);
        $cleanUpdatedAt = self::normalizeText($updatedAt);
        if ($cleanCreatedAt !== null) {
            self::parseInstant($cleanCreatedAt, 'created_at');
        }
        if ($cleanUpdatedAt !== null) {
            self::parseInstant($cleanUpdatedAt, 'updated_at');
        }
        if ($cleanCompletedAt !== null) {
            $completed = self::parseInstant($cleanCompletedAt, 'completed_at');
            if ($cleanCreatedAt !== null && $completed < self::parseInstant($cleanCreatedAt, 'created_at')) {
                throw new InvalidArgumentException('completed_at no puede ser anterior a created_at.');
            }
        }

        $this->id = $id;
        $this->preventiveOrderId = $preventiveOrderId;
        $this->machineWearStateId = $machineWearStateId;
        $this->ruleId = $ruleId;
        $this->componentCodeSnapshot = $code;
        $this->componentNameSnapshot = $name;
        $this->sparePartIdSnapshot = $sparePartIdSnapshot;
        $this->sparePartCodeSnapshot = $cleanPartCode;
        $this->sparePartNameSnapshot = $cleanPartName;
        $this->cycleLimitSnapshot = $cycleLimitSnapshot;
        $this->warningThresholdPctSnapshot = $warningThresholdPctSnapshot;
        $this->maxIntervalDaysSnapshot = $maxIntervalDaysSnapshot;
        $this->cyclesAtTrigger = $cyclesAtTrigger;
        $this->daysSinceResetAtTrigger = $daysSinceResetAtTrigger;
        $this->triggerStage = $triggerStage;
        $this->outcome = $outcome;
        $this->technicianNotes = $cleanNotes;
        $this->cyclesAtCompletion = $cyclesAtCompletion;
        $this->resetApplied = $resetApplied;
        $this->completedAt = $cleanCompletedAt;
        $this->createdAt = $cleanCreatedAt;
        $this->updatedAt = $cleanUpdatedAt;
        $this->sparePartReferenceCost = $sparePartReferenceCost === null ? null : round($sparePartReferenceCost, 2);
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getPreventiveOrderId(): int
    {
        return $this->preventiveOrderId;
    }

    public function getMachineWearStateId(): int
    {
        return $this->machineWearStateId;
    }

    public function getRuleId(): int
    {
        return $this->ruleId;
    }

    public function getComponentCodeSnapshot(): string
    {
        return $this->componentCodeSnapshot;
    }

    public function getComponentNameSnapshot(): string
    {
        return $this->componentNameSnapshot;
    }

    public function getSparePartIdSnapshot(): ?int
    {
        return $this->sparePartIdSnapshot;
    }

    public function getSparePartCodeSnapshot(): ?string
    {
        return $this->sparePartCodeSnapshot;
    }

    public function getSparePartNameSnapshot(): ?string
    {
        return $this->sparePartNameSnapshot;
    }

    public function getCycleLimitSnapshot(): int
    {
        return $this->cycleLimitSnapshot;
    }

    public function getWarningThresholdPctSnapshot(): int
    {
        return $this->warningThresholdPctSnapshot;
    }

    public function getMaxIntervalDaysSnapshot(): ?int
    {
        return $this->maxIntervalDaysSnapshot;
    }

    public function getCyclesAtTrigger(): int
    {
        return $this->cyclesAtTrigger;
    }

    public function getDaysSinceResetAtTrigger(): int
    {
        return $this->daysSinceResetAtTrigger;
    }

    public function getTriggerStage(): WearAlertStage
    {
        return $this->triggerStage;
    }

    public function getOutcome(): UsageWearItemOutcome
    {
        return $this->outcome;
    }

    public function getTechnicianNotes(): ?string
    {
        return $this->technicianNotes;
    }

    public function getCyclesAtCompletion(): ?int
    {
        return $this->cyclesAtCompletion;
    }

    public function isResetApplied(): bool
    {
        return $this->resetApplied;
    }

    public function getCompletedAt(): ?string
    {
        return $this->completedAt;
    }

    public function getCreatedAt(): ?string
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): ?string
    {
        return $this->updatedAt;
    }

    public function getSparePartReferenceCost(): ?float
    {
        return $this->sparePartReferenceCost;
    }

    public function withId(int $id): self
    {
        if ($id <= 0) {
            throw new InvalidArgumentException('El identificador del ítem de desgaste debe ser un entero positivo.');
        }

        $clone = clone $this;
        $clone->id = $id;

        return $clone;
    }

    /**
     * Dictamen único de un ítem `PENDING`; devuelve una copia congelada.
     */
    public function withOutcome(
        UsageWearItemOutcome $outcome,
        ?string $technicianNotes,
        ?int $cyclesAtCompletion,
        bool $resetApplied,
        string $completedAt
    ): self {
        if (!$this->outcome->isPending()) {
            throw new DomainException(
                'El ítem de desgaste ya dejó PENDING: su dictamen está congelado (Art. III.3).'
            );
        }

        if ($outcome->isPending()) {
            throw new InvalidArgumentException('El dictamen de cierre no puede volver a PENDING.');
        }

        if ($cyclesAtCompletion !== null && ($cyclesAtCompletion < 0 || $cyclesAtCompletion > self::MAX_CYCLES)) {
            throw new InvalidArgumentException('El cycles_at_completion debe estar entre 0 y 999 999 999.');
        }

        $cleanNotes = self::normalizeText($technicianNotes);
        if ($cleanNotes !== null && mb_strlen($cleanNotes, 'UTF-8') > self::MAX_REASON_LENGTH) {
            throw new InvalidArgumentException('El campo technician_notes no puede superar los 500 caracteres.');
        }

        $cleanCompletedAt = trim($completedAt);
        if ($cleanCompletedAt === '') {
            throw new InvalidArgumentException('El cierre del ítem exige completed_at.');
        }
        self::assertOutcomeCoherence($outcome, $cleanNotes, $cyclesAtCompletion, $resetApplied, $cleanCompletedAt);
        self::parseInstant($cleanCompletedAt, 'completed_at');
        if ($this->createdAt !== null && self::parseInstant($cleanCompletedAt, 'completed_at') < self::parseInstant($this->createdAt, 'created_at')) {
            throw new InvalidArgumentException('completed_at no puede ser anterior a created_at.');
        }

        $clone = clone $this;
        $clone->outcome = $outcome;
        $clone->technicianNotes = $cleanNotes;
        $clone->cyclesAtCompletion = $cyclesAtCompletion;
        $clone->resetApplied = $resetApplied;
        $clone->completedAt = $cleanCompletedAt;

        return $clone;
    }

    /**
     * Ficha completa del ítem, reservada a Coordinación (Art. V.4).
     *
     * @return array<string, mixed>
     */
    public function toCoordinatorArray(): array
    {
        return [
            'id' => $this->id,
            'preventive_order_id' => $this->preventiveOrderId,
            'machine_wear_state_id' => $this->machineWearStateId,
            'rule_id' => $this->ruleId,
            'component_code_snapshot' => $this->componentCodeSnapshot,
            'component_name_snapshot' => $this->componentNameSnapshot,
            'spare_part_id_snapshot' => $this->sparePartIdSnapshot,
            'spare_part_code_snapshot' => $this->sparePartCodeSnapshot,
            'spare_part_name_snapshot' => $this->sparePartNameSnapshot,
            'spare_part_reference_cost' => $this->sparePartReferenceCost,
            'cycle_limit_snapshot' => $this->cycleLimitSnapshot,
            'warning_threshold_pct_snapshot' => $this->warningThresholdPctSnapshot,
            'max_interval_days_snapshot' => $this->maxIntervalDaysSnapshot,
            'cycles_at_trigger' => $this->cyclesAtTrigger,
            'days_since_reset_at_trigger' => $this->daysSinceResetAtTrigger,
            'trigger_stage' => $this->triggerStage->value,
            'trigger_stage_label' => $this->triggerStage->label(),
            'outcome' => $this->outcome->value,
            'outcome_label' => $this->outcome->label(),
            'technician_notes' => $this->technicianNotes,
            'cycles_at_completion' => $this->cyclesAtCompletion,
            'reset_applied' => $this->resetApplied,
            'completed_at' => $this->completedAt,
            'created_at' => $this->createdAt,
            'updated_at' => $this->updatedAt,
        ];
    }

    /**
     * Vista del Técnico: repuesto y dictamen, sin coste ni identificadores internos.
     *
     * @return array<string, mixed>
     */
    public function toTechnicianArray(): array
    {
        return [
            'id' => $this->id,
            'preventive_order_id' => $this->preventiveOrderId,
            'component_code_snapshot' => $this->componentCodeSnapshot,
            'component_name_snapshot' => $this->componentNameSnapshot,
            'spare_part_id_snapshot' => $this->sparePartIdSnapshot,
            'spare_part_code_snapshot' => $this->sparePartCodeSnapshot,
            'spare_part_name_snapshot' => $this->sparePartNameSnapshot,
            'cycle_limit_snapshot' => $this->cycleLimitSnapshot,
            'warning_threshold_pct_snapshot' => $this->warningThresholdPctSnapshot,
            'max_interval_days_snapshot' => $this->maxIntervalDaysSnapshot,
            'cycles_at_trigger' => $this->cyclesAtTrigger,
            'days_since_reset_at_trigger' => $this->daysSinceResetAtTrigger,
            'trigger_stage' => $this->triggerStage->value,
            'trigger_stage_label' => $this->triggerStage->label(),
            'outcome' => $this->outcome->value,
            'outcome_label' => $this->outcome->label(),
            'technician_notes' => $this->technicianNotes,
            'cycles_at_completion' => $this->cyclesAtCompletion,
            'reset_applied' => $this->resetApplied,
            'completed_at' => $this->completedAt,
        ];
    }

    /**
     * El Reponedor no ve órdenes `USAGE_WEAR` (RF-08, Art. V.4).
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
        return $this->toTechnicianArray();
    }

    /**
     * @return array<string, mixed>
     */
    public function jsonSerialize(): array
    {
        return $this->toTechnicianArray();
    }

    private static function assertOutcomeCoherence(
        UsageWearItemOutcome $outcome,
        ?string $technicianNotes,
        ?int $cyclesAtCompletion,
        bool $resetApplied,
        ?string $completedAt
    ): void {
        if ($outcome->isPending()) {
            if ($technicianNotes !== null || $cyclesAtCompletion !== null || $resetApplied || $completedAt !== null) {
                throw new InvalidArgumentException(
                    'Un ítem PENDING no puede conservar notas, ciclos de cierre, reseteo ni completed_at.'
                );
            }

            return;
        }

        if ($completedAt === null) {
            throw new InvalidArgumentException('Un ítem cerrado exige completed_at.');
        }

        if ($outcome->requiresReason()) {
            if ($technicianNotes === null) {
                throw new InvalidArgumentException(
                    'Un dictamen DEFERRED o RESOLVED_EXTERNALLY exige technician_notes real (Art. V.1).'
                );
            }
            self::assertReason($technicianNotes, 'technician_notes');
        } elseif ($technicianNotes !== null && mb_strlen($technicianNotes, 'UTF-8') > self::MAX_REASON_LENGTH) {
            throw new InvalidArgumentException('El campo technician_notes no puede superar los 500 caracteres.');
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
