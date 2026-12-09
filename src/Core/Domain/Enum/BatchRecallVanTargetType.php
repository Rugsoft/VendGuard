<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * BatchRecallVanTargetType
 *
 * Naturaleza del objetivo de retirada en la furgoneta (Módulo 41, Tabla 61
 * `batch_recall_van_targets.target_type`, enum #65, D4, Q2, QA-3).
 *
 * `VAN_STOCK` retira saldo físico de `restocker_van_product_stocks` con foto y
 * método de destrucción. `LOADING_ORDER_ITEM` depura una línea de carga M33 y no
 * exige foto: la prueba es la propia orden bloqueada.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum BatchRecallVanTargetType: string
{
    case VAN_STOCK = 'VAN_STOCK';
    case LOADING_ORDER_ITEM = 'LOADING_ORDER_ITEM';

    public function label(): string
    {
        return match ($this) {
            self::VAN_STOCK => 'Stock de furgoneta',
            self::LOADING_ORDER_ITEM => 'Línea de orden de carga',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::VAN_STOCK => '🚐',
            self::LOADING_ORDER_ITEM => '📄',
        };
    }

    public function isVanStock(): bool
    {
        return $this === self::VAN_STOCK;
    }

    public function isOrderLine(): bool
    {
        return $this === self::LOADING_ORDER_ITEM;
    }

    /**
     * Solo el saldo físico de la furgoneta exige fotografía Art. V.5.
     */
    public function requiresPhoto(): bool
    {
        return $this === self::VAN_STOCK;
    }

    public function requiresDisposalMethod(): bool
    {
        return $this === self::VAN_STOCK;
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
        $type = self::tryFrom(strtoupper(trim($value)));
        if ($type === null) {
            throw new InvalidArgumentException(sprintf(
                "Tipo de objetivo de furgoneta no válido: '%s'. Valores permitidos: %s.",
                $value,
                implode(', ', self::values())
            ));
        }

        return $type;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
