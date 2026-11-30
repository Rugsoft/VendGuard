<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Model;

use DateTimeImmutable;
use DomainException;
use Exception;
use InvalidArgumentException;
use JsonSerializable;

/**
 * MachineWearComponentRule
 *
 * Regla de desgaste de un componente crítico por modelo de máquina (Módulo 40,
 * Tabla 55 `machine_wear_component_rules`, RF-02, D1, QA-4, Art. III.1–III.3).
 *
 * **Identidad y normalización.** `machine_model` se recorta y colapsa espacios
 * con la misma regla que M28; `machine_model_key` se deriva en minúsculas y es
 * la clave del índice único activo `(machine_model_key, component_code)`. El
 * código de componente se normaliza a mayúsculas y cumple `^[A-Z0-9_]{3,40}$`.
 *
 * **Umbral dual.** `warning_cycle_threshold()` aplica el techo entero de
 * `cycle_limit × warning_threshold_pct / 100` (D4); el techo temporal opcional
 * `max_interval_days` compite con él como «lo primero que venza».
 *
 * **Baja lógica.** Desactivar no borra: `deactivate()` devuelve una copia con
 * `is_active = FALSE` y `deleted_at`, y `activate()` la reactiva limpiando la
 * marca. Los snapshots de órdenes ya emitidas no se tocan (QA-4).
 *
 * **Proyecciones (Art. V.4).** Coordinación recibe la ficha administrativa
 * completa, incluido el coste de referencia del repuesto si el lector lo ha
 * enriquecido desde M06. El Técnico recibe únicamente datos operativos y el
 * Reponedor cero exposición: `toRestockerArray()`, `toArray()` y
 * `jsonSerialize()` devuelven `[]` para que una serialización accidental no
 * filtre reglas administrativas.
 *
 * Dogma Vanilla: PHP 8.2+ puro, propiedades privadas y métodos puros.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class MachineWearComponentRule implements JsonSerializable
{
    public const COMPONENT_CODE_PATTERN = '/^[A-Z0-9_]{3,40}$/';
    public const MIN_CYCLE_LIMIT = 1;
    public const MAX_CYCLE_LIMIT = 999999999;
    public const MIN_WARNING_THRESHOLD_PCT = 50;
    public const MAX_WARNING_THRESHOLD_PCT = 99;
    public const DEFAULT_WARNING_THRESHOLD_PCT = 90;
    public const MIN_MAX_INTERVAL_DAYS = 1;
    public const MAX_MAX_INTERVAL_DAYS = 1825;
    public const MAX_NOTES_LENGTH = 500;
    public const MAX_REFERENCE_COST = 9999999999.99;

    private ?int $id;
    private string $machineModel;
    private string $machineModelKey;
    private string $componentCode;
    private string $componentName;
    private int $cycleLimit;
    private int $warningThresholdPct;
    private ?int $maxIntervalDays;
    private ?int $sparePartId;
    private ?float $sparePartReferenceCost;
    private ?string $notes;
    private bool $isActive;
    private ?int $createdBy;
    private ?int $updatedBy;
    private ?string $createdAt;
    private ?string $updatedAt;
    private ?string $deletedAt;

    /**
     * @param int|null $id Identificador de fila; `null` antes de persistir.
     * @param string $machineModel Modelo declarado; se normaliza como M28.
     * @param string $componentCode Código canónico del componente.
     * @param string $componentName Nombre visible del componente.
     * @param int $cycleLimit Ciclos entre intervenciones (1..999 999 999).
     * @param int $warningThresholdPct Umbral de aviso (50..99, por defecto 90).
     * @param int|null $maxIntervalDays Techo temporal opcional (1..1825).
     * @param int|null $sparePartId Repuesto M06 opcional.
     * @param string|null $notes Notas administrativas (máx. 500).
     * @param bool $isActive Vigencia lógica de la regla.
     * @param int|null $createdBy Usuario creador.
     * @param int|null $updatedBy Último usuario editor.
     * @param string|null $createdAt Sello de alta.
     * @param string|null $updatedAt Sello de actualización.
     * @param string|null $deletedAt Marca de baja lógica.
     * @param float|null $sparePartReferenceCost Enriquecimiento de lectura desde
     *        M06; no es columna de la Tabla 55 y solo sale en Coordinación.
     *
     * @throws InvalidArgumentException Si una cota o un formato no se cumplen.
     */
    public function __construct(
        ?int $id,
        string $machineModel,
        string $componentCode,
        string $componentName,
        int $cycleLimit,
        int $warningThresholdPct = self::DEFAULT_WARNING_THRESHOLD_PCT,
        ?int $maxIntervalDays = null,
        ?int $sparePartId = null,
        ?string $notes = null,
        bool $isActive = true,
        ?int $createdBy = null,
        ?int $updatedBy = null,
        ?string $createdAt = null,
        ?string $updatedAt = null,
        ?string $deletedAt = null,
        ?float $sparePartReferenceCost = null
    ) {
        if ($id !== null && $id <= 0) {
            throw new InvalidArgumentException('El identificador de la regla de desgaste debe ser un entero positivo.');
        }

        $model = self::normalizeModelName($machineModel);
        if ($model === '' || mb_strlen($model, 'UTF-8') > 100) {
            throw new InvalidArgumentException('El campo machine_model debe tener entre 1 y 100 caracteres.');
        }

        $code = strtoupper(trim($componentCode));
        if (preg_match(self::COMPONENT_CODE_PATTERN, $code) !== 1) {
            throw new InvalidArgumentException(
                'El component_code debe cumplir ^[A-Z0-9_]{3,40}$ y se normaliza en mayúsculas.'
            );
        }

        $name = trim($componentName);
        if ($name === '' || mb_strlen($name, 'UTF-8') > 120) {
            throw new InvalidArgumentException('El component_name debe tener entre 1 y 120 caracteres.');
        }

        if ($cycleLimit < self::MIN_CYCLE_LIMIT || $cycleLimit > self::MAX_CYCLE_LIMIT) {
            throw new InvalidArgumentException(sprintf(
                'El cycle_limit debe estar entre %d y %d; se recibió %d.',
                self::MIN_CYCLE_LIMIT,
                self::MAX_CYCLE_LIMIT,
                $cycleLimit
            ));
        }

        if ($warningThresholdPct < self::MIN_WARNING_THRESHOLD_PCT
            || $warningThresholdPct > self::MAX_WARNING_THRESHOLD_PCT) {
            throw new InvalidArgumentException(sprintf(
                'El warning_threshold_pct debe estar entre %d y %d; se recibió %d.',
                self::MIN_WARNING_THRESHOLD_PCT,
                self::MAX_WARNING_THRESHOLD_PCT,
                $warningThresholdPct
            ));
        }

        if ($maxIntervalDays !== null
            && ($maxIntervalDays < self::MIN_MAX_INTERVAL_DAYS || $maxIntervalDays > self::MAX_MAX_INTERVAL_DAYS)) {
            throw new InvalidArgumentException(sprintf(
                'El max_interval_days debe ser NULL o estar entre %d y %d; se recibió %d.',
                self::MIN_MAX_INTERVAL_DAYS,
                self::MAX_MAX_INTERVAL_DAYS,
                $maxIntervalDays
            ));
        }

        foreach (['spare_part_id' => $sparePartId, 'created_by' => $createdBy, 'updated_by' => $updatedBy] as $field => $value) {
            if ($value !== null && $value <= 0) {
                throw new InvalidArgumentException(sprintf(
                    'El campo %s debe ser un identificador positivo o null; se recibió %d.',
                    $field,
                    $value
                ));
            }
        }

        $cleanNotes = $notes === null ? null : trim($notes);
        if ($cleanNotes === '') {
            $cleanNotes = null;
        }
        if ($cleanNotes !== null && mb_strlen($cleanNotes, 'UTF-8') > self::MAX_NOTES_LENGTH) {
            throw new InvalidArgumentException(sprintf(
                'El campo notes no puede superar los %d caracteres.',
                self::MAX_NOTES_LENGTH
            ));
        }

        if ($sparePartReferenceCost !== null
            && ($sparePartReferenceCost < 0.0 || $sparePartReferenceCost > self::MAX_REFERENCE_COST)) {
            throw new InvalidArgumentException(
                'El reference_cost enriquecido del repuesto no puede ser negativo ni superar el techo monetario.'
            );
        }

        $cleanDeletedAt = $deletedAt === null ? null : trim($deletedAt);
        if ($cleanDeletedAt === '') {
            $cleanDeletedAt = null;
        }
        if ($cleanDeletedAt !== null) {
            self::parseInstant($cleanDeletedAt, 'deleted_at');
            $isActive = false;
        }

        $this->id = $id;
        $this->machineModel = $model;
        $this->machineModelKey = self::normalizeModelKey($model);
        $this->componentCode = $code;
        $this->componentName = $name;
        $this->cycleLimit = $cycleLimit;
        $this->warningThresholdPct = $warningThresholdPct;
        $this->maxIntervalDays = $maxIntervalDays;
        $this->sparePartId = $sparePartId;
        $this->sparePartReferenceCost = $sparePartReferenceCost === null ? null : round($sparePartReferenceCost, 2);
        $this->notes = $cleanNotes;
        $this->isActive = $isActive;
        $this->createdBy = $createdBy;
        $this->updatedBy = $updatedBy;
        $this->createdAt = $createdAt === null ? null : trim($createdAt);
        $this->updatedAt = $updatedAt === null ? null : trim($updatedAt);
        $this->deletedAt = $cleanDeletedAt;
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getMachineModel(): string
    {
        return $this->machineModel;
    }

    public function getMachineModelKey(): string
    {
        return $this->machineModelKey;
    }

    public function getComponentCode(): string
    {
        return $this->componentCode;
    }

    public function getComponentName(): string
    {
        return $this->componentName;
    }

    public function getCycleLimit(): int
    {
        return $this->cycleLimit;
    }

    public function getWarningThresholdPct(): int
    {
        return $this->warningThresholdPct;
    }

    /**
     * Umbral de ciclos que dispara `WARNING_90` (D4, techo entero).
     */
    public function getWarningCycleThreshold(): int
    {
        return (int) ceil(($this->cycleLimit * $this->warningThresholdPct) / 100);
    }

    public function getMaxIntervalDays(): ?int
    {
        return $this->maxIntervalDays;
    }

    public function getSparePartId(): ?int
    {
        return $this->sparePartId;
    }

    public function getSparePartReferenceCost(): ?float
    {
        return $this->sparePartReferenceCost;
    }

    public function getNotes(): ?string
    {
        return $this->notes;
    }

    public function isActive(): bool
    {
        return $this->isActive;
    }

    /**
     * Una regla inactiva o con baja lógica queda fuera de evaluaciones y KPIs,
     * pero conserva su fila y los snapshots históricos (QA-4).
     */
    public function isObsolete(): bool
    {
        return !$this->isActive || $this->deletedAt !== null;
    }

    public function getCreatedBy(): ?int
    {
        return $this->createdBy;
    }

    public function getUpdatedBy(): ?int
    {
        return $this->updatedBy;
    }

    public function getCreatedAt(): ?string
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): ?string
    {
        return $this->updatedAt;
    }

    public function getDeletedAt(): ?string
    {
        return $this->deletedAt;
    }

    /**
     * Normalización idéntica a M28: recorta y colapsa espacios sin tocar caja.
     */
    public static function normalizeModelName(string $rawModel): string
    {
        return MachineTroubleshootingGuide::normalizeModelName($rawModel);
    }

    /**
     * Clave de emparejamiento idéntica a M28, en minúsculas.
     */
    public static function normalizeModelKey(string $rawModel): string
    {
        return MachineTroubleshootingGuide::normalizeModelKey($rawModel);
    }

    public function matchesMachineModel(string $machineModel): bool
    {
        return $this->machineModelKey === self::normalizeModelKey($machineModel);
    }

    public function withId(int $id): self
    {
        if ($id <= 0) {
            throw new InvalidArgumentException('El identificador de la regla de desgaste debe ser un entero positivo.');
        }

        $clone = clone $this;
        $clone->id = $id;

        return $clone;
    }

    /**
     * Baja lógica obligatoria: nunca se borra la fila (Art. III.1).
     */
    public function deactivate(string $deletedAt, ?int $updatedBy = null): self
    {
        if (!$this->isActive || $this->deletedAt !== null) {
            throw new DomainException('La regla de desgaste ya está dada de baja lógica.');
        }

        $cleanDeletedAt = trim($deletedAt);
        self::parseInstant($cleanDeletedAt, 'deleted_at');
        if ($updatedBy !== null && $updatedBy <= 0) {
            throw new InvalidArgumentException('El updated_by de la baja debe ser un identificador positivo o null.');
        }

        $clone = clone $this;
        $clone->isActive = false;
        $clone->deletedAt = $cleanDeletedAt;
        $clone->updatedBy = $updatedBy ?? $clone->updatedBy;

        return $clone;
    }

    /**
     * Reactivación de una regla con baja lógica, conservando su historial.
     */
    public function activate(?int $updatedBy = null): self
    {
        if ($this->isActive && $this->deletedAt === null) {
            throw new DomainException('La regla de desgaste ya está activa.');
        }

        if ($updatedBy !== null && $updatedBy <= 0) {
            throw new InvalidArgumentException('El updated_by de la reactivación debe ser un identificador positivo o null.');
        }

        $clone = clone $this;
        $clone->isActive = true;
        $clone->deletedAt = null;
        $clone->updatedBy = $updatedBy ?? $clone->updatedBy;

        return $clone;
    }

    /**
     * Ficha administrativa completa, solo para Coordinación (Art. V.4).
     *
     * @return array<string, mixed>
     */
    public function toCoordinatorArray(): array
    {
        return [
            'id' => $this->id,
            'machine_model' => $this->machineModel,
            'machine_model_key' => $this->machineModelKey,
            'component_code' => $this->componentCode,
            'component_name' => $this->componentName,
            'cycle_limit' => $this->cycleLimit,
            'warning_threshold_pct' => $this->warningThresholdPct,
            'warning_cycle_threshold' => $this->getWarningCycleThreshold(),
            'max_interval_days' => $this->maxIntervalDays,
            'spare_part_id' => $this->sparePartId,
            'spare_part_reference_cost' => $this->sparePartReferenceCost,
            'notes' => $this->notes,
            'is_active' => $this->isActive,
            'is_obsolete' => $this->isObsolete(),
            'created_by' => $this->createdBy,
            'updated_by' => $this->updatedBy,
            'created_at' => $this->createdAt,
            'updated_at' => $this->updatedAt,
            'deleted_at' => $this->deletedAt,
        ];
    }

    /**
     * Datos operativos del componente, sin notas ni auditoría administrativa.
     *
     * @return array<string, mixed>
     */
    public function toTechnicianArray(): array
    {
        return [
            'id' => $this->id,
            'component_code' => $this->componentCode,
            'component_name' => $this->componentName,
            'cycle_limit' => $this->cycleLimit,
            'warning_threshold_pct' => $this->warningThresholdPct,
            'warning_cycle_threshold' => $this->getWarningCycleThreshold(),
            'max_interval_days' => $this->maxIntervalDays,
            'spare_part_id' => $this->sparePartId,
        ];
    }

    /**
     * El Reponedor no recibe reglas administrativas (RF-08, Art. V.4).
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
