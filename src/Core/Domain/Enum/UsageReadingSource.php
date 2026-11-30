<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * UsageReadingSource
 *
 * Puerta de entrada de una lectura del contador global de servicios (Módulo 40,
 * Tabla 56 `machine_usage_readings.source`, enum #56, D2, RF-01.1, QA-1).
 *
 * La jerarquía del motor es `DEX_AUDIT` → `MANUAL_*` → `RESTOCK_ESTIMATED`.
 * Las tres puertas manuales son lecturas exactas en unidades; la estimación de
 * respaldo M34 solo se admite para líneas `UNIT` y nunca sustituye una fuente
 * exacta ya consolidada. `isExact()` es el predicado que separa ambas familias
 * y evita el doble conteo del periodo provisional.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum UsageReadingSource: string
{
    case DEX_AUDIT = 'DEX_AUDIT';
    case MANUAL_RESTOCKER = 'MANUAL_RESTOCKER';
    case MANUAL_TECHNICIAN = 'MANUAL_TECHNICIAN';
    case MANUAL_COORDINATOR = 'MANUAL_COORDINATOR';
    case RESTOCK_ESTIMATED = 'RESTOCK_ESTIMATED';

    public function label(): string
    {
        return match ($this) {
            self::DEX_AUDIT => 'Volcado .dex',
            self::MANUAL_RESTOCKER => 'Lectura manual del Reponedor',
            self::MANUAL_TECHNICIAN => 'Lectura manual del Técnico',
            self::MANUAL_COORDINATOR => 'Lectura manual de Coordinación',
            self::RESTOCK_ESTIMATED => 'Estimación por reposición M34',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::DEX_AUDIT => '📄',
            self::MANUAL_RESTOCKER => '📦',
            self::MANUAL_TECHNICIAN => '🔧',
            self::MANUAL_COORDINATOR => '📊',
            self::RESTOCK_ESTIMATED => '🧮',
        };
    }

    public function isDexAudit(): bool
    {
        return $this === self::DEX_AUDIT;
    }

    public function isManual(): bool
    {
        return $this === self::MANUAL_RESTOCKER
            || $this === self::MANUAL_TECHNICIAN
            || $this === self::MANUAL_COORDINATOR;
    }

    public function isManualRestocker(): bool
    {
        return $this === self::MANUAL_RESTOCKER;
    }

    public function isEstimated(): bool
    {
        return $this === self::RESTOCK_ESTIMATED;
    }

    /**
     * Una fuente exacta consolida el contador y absorbe el tramo provisional.
     */
    public function isExact(): bool
    {
        return !$this->isEstimated();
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
        $source = self::tryFrom(strtoupper(trim($value)));
        if ($source === null) {
            throw new InvalidArgumentException(sprintf(
                "Fuente de lectura de desgaste no válida: '%s'. Valores permitidos: %s.",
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
