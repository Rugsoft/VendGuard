<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * BatchRecallTargetOrigin
 *
 * Origen del radar que alcanzó un carril (Módulo 41, Tabla 60
 * `batch_recall_machine_targets.target_origin`, enum #63, D3, Q4).
 *
 * `DIRECT_LIVE_SLOT` es el carril que declara el lote vivo en el planograma;
 * `MIXED_RECENT_LOAD` es un carril que recibió el lote en una visita posterior al
 * último vaciado (`qty_after = 0`). Ambos se vacían por completo (`Q3=A`).
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum BatchRecallTargetOrigin: string
{
    case DIRECT_LIVE_SLOT = 'DIRECT_LIVE_SLOT';
    case MIXED_RECENT_LOAD = 'MIXED_RECENT_LOAD';

    public function label(): string
    {
        return match ($this) {
            self::DIRECT_LIVE_SLOT => 'Carril vivo del planograma',
            self::MIXED_RECENT_LOAD => 'Carga reciente mezclada',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::DIRECT_LIVE_SLOT => '🎯',
            self::MIXED_RECENT_LOAD => '📦',
        };
    }

    public function isDirectLiveSlot(): bool
    {
        return $this === self::DIRECT_LIVE_SLOT;
    }

    /**
     * El carril recibió el lote en una visita reciente y puede mezclar remanente.
     */
    public function isMixedRecentLoad(): bool
    {
        return $this === self::MIXED_RECENT_LOAD;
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
        $origin = self::tryFrom(strtoupper(trim($value)));
        if ($origin === null) {
            throw new InvalidArgumentException(sprintf(
                "Origen de radar no válido: '%s'. Valores permitidos: %s.",
                $value,
                implode(', ', self::values())
            ));
        }

        return $origin;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
