<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * UsageReadingDeltaSource
 *
 * Origen del delta de una lectura de servicios (Módulo 40, Tabla 56
 * `machine_usage_readings.delta_source`, enum #57, D2, QA-2, QA-3).
 *
 * `UNAVAILABLE` es la rama honesta del retroceso `.dex` sin `VA104`: no se
 * inventa un delta, se registra cero y se reancla el contador. `OUT_OF_ORDER_IGNORED`
 * aísla una lectura tardía sin recalcular el pasado, y `ESTIMATED_UNITS` marca
 * el respaldo M34 que una lectura exacta posterior absorberá.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum UsageReadingDeltaSource: string
{
    case INITIAL_BASELINE = 'INITIAL_BASELINE';
    case PREVIOUS_READING = 'PREVIOUS_READING';
    case RESET_FALLBACK = 'RESET_FALLBACK';
    case ESTIMATED_UNITS = 'ESTIMATED_UNITS';
    case OUT_OF_ORDER_IGNORED = 'OUT_OF_ORDER_IGNORED';
    case UNAVAILABLE = 'UNAVAILABLE';

    public function label(): string
    {
        return match ($this) {
            self::INITIAL_BASELINE => 'Línea base inicial',
            self::PREVIOUS_READING => 'Lectura anterior',
            self::RESET_FALLBACK => 'Reseteo con reanclaje',
            self::ESTIMATED_UNITS => 'Estimación en unidades',
            self::OUT_OF_ORDER_IGNORED => 'Lectura fuera de orden ignorada',
            self::UNAVAILABLE => 'Delta no disponible',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::INITIAL_BASELINE => '🏁',
            self::PREVIOUS_READING => '➡️',
            self::RESET_FALLBACK => '🔄',
            self::ESTIMATED_UNITS => '🧮',
            self::OUT_OF_ORDER_IGNORED => '⏳',
            self::UNAVAILABLE => '⚠️',
        };
    }

    public function isUnavailable(): bool
    {
        return $this === self::UNAVAILABLE;
    }

    public function isEstimated(): bool
    {
        return $this === self::ESTIMATED_UNITS;
    }

    public function isOutOfOrder(): bool
    {
        return $this === self::OUT_OF_ORDER_IGNORED;
    }

    /**
     * @throws InvalidArgumentException
     */
    public static function fromString(string $value): self
    {
        $source = self::tryFrom(strtoupper(trim($value)));
        if ($source === null) {
            throw new InvalidArgumentException(sprintf(
                "Origen de delta de lectura no válido: '%s'. Valores permitidos: %s.",
                $value,
                implode(', ', self::values())
            ));
        }

        return $source;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
