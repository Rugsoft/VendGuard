<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * WearResetSource
 *
 * Origen del último reseteo de un estado de desgaste (Módulo 40, Tabla 57
 * `machine_component_wear_states.last_reset_source`, enum #60, QA-4).
 *
 * `INITIAL_BASELINE` nace con el alta segura y no dispara órdenes sobre el
 * histórico previo no monitorizado. `USAGE_WEAR_ORDER` acredita el cierre de la
 * orden y `COORDINATOR_MANUAL_RESET` exige auditoría manual completa.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum WearResetSource: string
{
    case USAGE_WEAR_ORDER = 'USAGE_WEAR_ORDER';
    case COORDINATOR_MANUAL_RESET = 'COORDINATOR_MANUAL_RESET';
    case INITIAL_BASELINE = 'INITIAL_BASELINE';

    public function label(): string
    {
        return match ($this) {
            self::USAGE_WEAR_ORDER => 'Cierre de orden USAGE_WEAR',
            self::COORDINATOR_MANUAL_RESET => 'Reseteo manual de Coordinación',
            self::INITIAL_BASELINE => 'Línea base inicial',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::USAGE_WEAR_ORDER => '🛠️',
            self::COORDINATOR_MANUAL_RESET => '📊',
            self::INITIAL_BASELINE => '🏁',
        };
    }

    public function isInitial(): bool
    {
        return $this === self::INITIAL_BASELINE;
    }

    public function isCoordinatorManual(): bool
    {
        return $this === self::COORDINATOR_MANUAL_RESET;
    }

    public function isOrderDriven(): bool
    {
        return $this === self::USAGE_WEAR_ORDER;
    }

    /**
     * @throws InvalidArgumentException
     */
    public static function fromString(string $value): self
    {
        $source = self::tryFrom(strtoupper(trim($value)));
        if ($source === null) {
            throw new InvalidArgumentException(sprintf(
                "Origen de reseteo de desgaste no válido: '%s'. Valores permitidos: %s.",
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
