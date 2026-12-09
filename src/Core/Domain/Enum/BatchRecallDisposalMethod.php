<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * BatchRecallDisposalMethod
 *
 * Método de destrucción o cierre del objetivo retirado (Módulo 41, Tabla 61
 * `batch_recall_van_targets.disposal_method`, enum #67, RF-05, Art. V.1).
 *
 * Los tres primeros métodos son los del Acta M29 y exigen unidades retiradas.
 * `NOT_APPLICABLE_EMPTY` acredita el stock vacío con pérdida cero.
 * `ORDER_LINE_BLOCKED_CANCELLED` es exclusivo de la línea de carga depurada.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum BatchRecallDisposalMethod: string
{
    case ON_SITE_ORGANIC_SEALED = 'ON_SITE_ORGANIC_SEALED';
    case RETURN_TO_CENTRAL_BIOHAZARD = 'RETURN_TO_CENTRAL_BIOHAZARD';
    case AUTHORIZED_WASTE_MANAGER = 'AUTHORIZED_WASTE_MANAGER';
    case NOT_APPLICABLE_EMPTY = 'NOT_APPLICABLE_EMPTY';
    case ORDER_LINE_BLOCKED_CANCELLED = 'ORDER_LINE_BLOCKED_CANCELLED';

    public function label(): string
    {
        return match ($this) {
            self::ON_SITE_ORGANIC_SEALED => 'Destrucción in situ en contenedor sellado',
            self::RETURN_TO_CENTRAL_BIOHAZARD => 'Retirada precintada a base central',
            self::AUTHORIZED_WASTE_MANAGER => 'Entrega a gestor autorizado de residuos',
            self::NOT_APPLICABLE_EMPTY => 'No aplicable: stock vacío confirmado',
            self::ORDER_LINE_BLOCKED_CANCELLED => 'Línea de orden bloqueada y depurada',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::ON_SITE_ORGANIC_SEALED => '🧴',
            self::RETURN_TO_CENTRAL_BIOHAZARD => '🚚',
            self::AUTHORIZED_WASTE_MANAGER => '🏭',
            self::NOT_APPLICABLE_EMPTY => '0️⃣',
            self::ORDER_LINE_BLOCKED_CANCELLED => '🚫',
        };
    }

    /**
     * Los tres métodos del Acta M29 exigen unidades retiradas mayores que cero.
     */
    public function requiresWithdrawnUnits(): bool
    {
        return $this === self::ON_SITE_ORGANIC_SEALED
            || $this === self::RETURN_TO_CENTRAL_BIOHAZARD
            || $this === self::AUTHORIZED_WASTE_MANAGER;
    }

    public function isOrderLineCancellation(): bool
    {
        return $this === self::ORDER_LINE_BLOCKED_CANCELLED;
    }

    public function isNotApplicableEmpty(): bool
    {
        return $this === self::NOT_APPLICABLE_EMPTY;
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
        $method = self::tryFrom(strtoupper(trim($value)));
        if ($method === null) {
            throw new InvalidArgumentException(sprintf(
                "Método de destrucción no válido: '%s'. Valores permitidos: %s.",
                $value,
                implode(', ', self::values())
            ));
        }

        return $method;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
