<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Enum;

use InvalidArgumentException;

/**
 * WearAlertStage
 *
 * Etapa de alerta de un componente respecto a su regla de desgaste (Módulo 40,
 * Tabla 57 `machine_component_wear_states.deferred_at_stage` y Tabla 58
 * `preventive_order_wear_items.trigger_stage`, enum #58, D4, Q3, QA-4).
 *
 * Solo `WARNING_90`, `CRITICAL_100` y `CALENDAR_DUE` disparan una orden
 * `USAGE_WEAR`. `DEFERRED_WAIT_100` y `DEFERRED_MANUAL_ONLY` son estados de
 * escalonamiento anti-bucle: el primero espera el 100 % y el segundo exige
 * intervención manual de Coordinación. `NO_CYCLE_SOURCE` no genera orden.
 *
 * Dogma Vanilla: PHP 8.2+ puro, backed enum sin dependencias.
 * Dualismo Lingüístico: código en inglés, etiquetas en castellano.
 */
enum WearAlertStage: string
{
    case OK = 'OK';
    case WARNING_90 = 'WARNING_90';
    case CRITICAL_100 = 'CRITICAL_100';
    case CALENDAR_DUE = 'CALENDAR_DUE';
    case DEFERRED_WAIT_100 = 'DEFERRED_WAIT_100';
    case DEFERRED_MANUAL_ONLY = 'DEFERRED_MANUAL_ONLY';
    case NO_CYCLE_SOURCE = 'NO_CYCLE_SOURCE';

    public function label(): string
    {
        return match ($this) {
            self::OK => 'Sin alerta',
            self::WARNING_90 => 'Aviso al 90 %',
            self::CRITICAL_100 => 'Crítico al 100 %',
            self::CALENDAR_DUE => 'Vencimiento por calendario',
            self::DEFERRED_WAIT_100 => 'Diferido hasta el 100 %',
            self::DEFERRED_MANUAL_ONLY => 'Diferido a gestión manual',
            self::NO_CYCLE_SOURCE => 'Sin fuente de ciclos',
        };
    }

    public function icon(): string
    {
        return match ($this) {
            self::OK => '✅',
            self::WARNING_90 => '🟡',
            self::CRITICAL_100 => '🔴',
            self::CALENDAR_DUE => '📅',
            self::DEFERRED_WAIT_100 => '⏳',
            self::DEFERRED_MANUAL_ONLY => '🛑',
            self::NO_CYCLE_SOURCE => '❓',
        };
    }

    /**
     * Una etapa de alerta real dispara o anexa una orden `USAGE_WEAR`.
     */
    public function isAlert(): bool
    {
        return $this === self::WARNING_90
            || $this === self::CRITICAL_100
            || $this === self::CALENDAR_DUE;
    }

    public function isDeferred(): bool
    {
        return $this === self::DEFERRED_WAIT_100
            || $this === self::DEFERRED_MANUAL_ONLY;
    }

    public function canTriggerOrder(): bool
    {
        return $this->isAlert();
    }

    /**
     * @throws InvalidArgumentException
     */
    public static function fromString(string $value): self
    {
        $stage = self::tryFrom(strtoupper(trim($value)));
        if ($stage === null) {
            throw new InvalidArgumentException(sprintf(
                "Etapa de alerta de desgaste no válida: '%s'. Valores permitidos: %s.",
                $value,
                implode(', ', self::values())
            ));
        }

        return $stage;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
