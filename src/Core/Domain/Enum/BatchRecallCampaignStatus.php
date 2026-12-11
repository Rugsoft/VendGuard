<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * BatchRecallCampaignStatus
 *
 * Ciclo de vida de una campaña de retirada sanitaria (Módulo 41, Tabla 59
 * `batch_recall_campaigns.status`, enum #62, D2, Art. III.3).
 *
 * `ACTIVE` es el único estado abierto: bloquea el lote en M33/M34, mantiene la
 * cuarentena y admite cierre o cancelación. `CLOSED` y `CANCELLED` son
 * terminales y nunca reabren (trigger `enforce_batch_recall_campaign_immutability`).
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum BatchRecallCampaignStatus: string
{
    case ACTIVE = 'ACTIVE';
    case CLOSED = 'CLOSED';
    case CANCELLED = 'CANCELLED';

    public function label(): string
    {
        return match ($this) {
            self::ACTIVE => 'Activa',
            self::CLOSED => 'Cerrada',
            self::CANCELLED => 'Cancelada por falsa alarma',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::ACTIVE => '🚨',
            self::CLOSED => '✅',
            self::CANCELLED => '↩️',
        };
    }

    public function isActive(): bool
    {
        return $this === self::ACTIVE;
    }

    public function isClosed(): bool
    {
        return $this === self::CLOSED;
    }

    public function isCancelled(): bool
    {
        return $this === self::CANCELLED;
    }

    /**
     * Un estado terminal no admite ninguna transición posterior.
     */
    public function isTerminal(): bool
    {
        return $this !== self::ACTIVE;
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
                "Estado de campaña de retirada no válido: '%s'. Valores permitidos: %s.",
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
