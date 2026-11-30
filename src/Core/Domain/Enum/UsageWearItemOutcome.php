<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * UsageWearItemOutcome
 *
 * Dictamen de un componente dentro de una orden `USAGE_WEAR` (Módulo 40,
 * Tabla 58 `preventive_order_wear_items.outcome`, enum #59, QA-4).
 *
 * `PENDING` es el único estado abierto. `SERVICED_OR_REPLACED` acredita la
 * intervención, `DEFERRED` exige motivo real y `RESOLVED_EXTERNALLY` refleja que
 * Coordinación ya había reseteado el componente antes del inicio de la orden.
 * Cualquier salida de `PENDING` congela el ítem.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum UsageWearItemOutcome: string
{
    case PENDING = 'PENDING';
    case SERVICED_OR_REPLACED = 'SERVICED_OR_REPLACED';
    case DEFERRED = 'DEFERRED';
    case RESOLVED_EXTERNALLY = 'RESOLVED_EXTERNALLY';

    public function label(): string
    {
        return match ($this) {
            self::PENDING => 'Pendiente',
            self::SERVICED_OR_REPLACED => 'Intervenido o sustituido',
            self::DEFERRED => 'Diferido',
            self::RESOLVED_EXTERNALLY => 'Resuelto externamente',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::PENDING => '⏳',
            self::SERVICED_OR_REPLACED => '✅',
            self::DEFERRED => '🕒',
            self::RESOLVED_EXTERNALLY => '📊',
        };
    }

    public function isPending(): bool
    {
        return $this === self::PENDING;
    }

    public function isClosed(): bool
    {
        return $this !== self::PENDING;
    }

    /**
     * `DEFERRED` y `RESOLVED_EXTERNALLY` exigen motivo Art. V.1.
     */
    public function requiresReason(): bool
    {
        return $this === self::DEFERRED
            || $this === self::RESOLVED_EXTERNALLY;
    }

    /**
     * @throws InvalidArgumentException
     */
    public static function fromString(string $value): self
    {
        $outcome = self::tryFrom(strtoupper(trim($value)));
        if ($outcome === null) {
            throw new InvalidArgumentException(sprintf(
                "Dictamen de ítem de desgaste no válido: '%s'. Valores permitidos: %s.",
                $value,
                implode(', ', self::values())
            ));
        }

        return $outcome;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
