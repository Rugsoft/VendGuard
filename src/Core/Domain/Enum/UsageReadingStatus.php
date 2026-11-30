<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * UsageReadingStatus
 *
 * Ciclo de vida de una lectura del contador de servicios (Módulo 40, Tabla 56
 * `machine_usage_readings.status`, enum #61, QA-2, Art. III.3).
 *
 * La fila nace `ACTIVE`, se congela desde el `INSERT` y solo las lecturas
 * `MANUAL_*` admiten una transición única `ACTIVE` → `VOIDED` con motivo real.
 * Una lectura anulada es terminal y queda excluida de futuros deltas.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum UsageReadingStatus: string
{
    case ACTIVE = 'ACTIVE';
    case VOIDED = 'VOIDED';

    public function label(): string
    {
        return match ($this) {
            self::ACTIVE => 'Vigente',
            self::VOIDED => 'Anulada',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::ACTIVE => '✅',
            self::VOIDED => '🚫',
        };
    }

    public function isActive(): bool
    {
        return $this === self::ACTIVE;
    }

    public function isVoided(): bool
    {
        return $this === self::VOIDED;
    }

    /**
     * Única transición admitida por `enforce_usage_reading_immutability()`.
     */
    public function canTransitionTo(self $target): bool
    {
        return $this === self::ACTIVE && $target === self::VOIDED;
    }

    public static function isValid(string $value): bool
    {
        return self::tryFrom(strtoupper(trim($value))) !== null;
    }

    /**
     * @throws InvalidArgumentException
     */
    public static function fromString(string $value): self
    {
        $status = self::tryFrom(strtoupper(trim($value)));
        if ($status === null) {
            throw new InvalidArgumentException(sprintf(
                "Estado de lectura de desgaste no válido: '%s'. Valores permitidos: %s.",
                $value,
                implode(', ', self::values())
            ));
        }

        return $status;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
