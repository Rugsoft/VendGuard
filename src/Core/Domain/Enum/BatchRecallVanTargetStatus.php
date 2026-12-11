<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * BatchRecallVanTargetStatus
 *
 * Desenlace de un objetivo de retirada en furgoneta (Módulo 41, Tabla 61
 * `batch_recall_van_targets.status`, enum #66, QA-4, Art. III.3).
 *
 * `PENDING` es el único estado abierto. `RESOLVED` congela foto, nota, método y
 * pérdida; `RELEASED_ON_CANCEL` libera el objetivo cuando la campaña es una
 * falsa alarma.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum BatchRecallVanTargetStatus: string
{
    case PENDING = 'PENDING';
    case RESOLVED = 'RESOLVED';
    case RELEASED_ON_CANCEL = 'RELEASED_ON_CANCEL';

    public function label(): string
    {
        return match ($this) {
            self::PENDING => 'Pendiente de retirada',
            self::RESOLVED => 'Retirada resuelta',
            self::RELEASED_ON_CANCEL => 'Liberada por cancelación',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::PENDING => '⏳',
            self::RESOLVED => '✅',
            self::RELEASED_ON_CANCEL => '↩️',
        };
    }

    public function isPending(): bool
    {
        return $this === self::PENDING;
    }

    public function isResolved(): bool
    {
        return $this === self::RESOLVED;
    }

    public function isReleasedOnCancel(): bool
    {
        return $this === self::RELEASED_ON_CANCEL;
    }

    public function isClosed(): bool
    {
        return $this !== self::PENDING;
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
                "Estado de objetivo de furgoneta no válido: '%s'. Valores permitidos: %s.",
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
