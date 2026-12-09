<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * BatchRecallMachineTargetStatus
 *
 * Desenlace de un objetivo de retirada en una máquina (Módulo 41, Tabla 60
 * `batch_recall_machine_targets.status`, enum #64, QA-4, Art. III.3).
 *
 * Solo `PENDING` admite escritura. `RESOLVED` congela el acta M29, las unidades y
 * la pérdida, con la única excepción contable `QA-4` aplicada por el servicio.
 * `RELEASED_ON_CANCEL` libera el objetivo cuando la campaña se anula.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum BatchRecallMachineTargetStatus: string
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
                "Estado de objetivo en máquina no válido: '%s'. Valores permitidos: %s.",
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
