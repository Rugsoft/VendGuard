<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

use DateTimeImmutable;
use InvalidArgumentException;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;

/**
 * WearStageEvaluator
 *
 * Evaluador puro de la etapa de alerta de un componente (Módulo 40, RF-04.1,
 * D4, Q3, Q4, QA-4).
 *
 * **«Lo primero que venza».** Calcula `effective_cycles` como la suma del tramo
 * exacto y el provisional, el umbral de aviso con techo entero y el vencimiento
 * temporal en días desde `last_reset_at`. El calendario puede disparar incluso
 * sin fuente de ciclos.
 *
 * **Precedencia anti-bucle.** Un diferimiento en `CRITICAL_100` o
 * `CALENDAR_DUE` se convierte en `DEFERRED_MANUAL_ONLY` y no vuelve a
 * auto-dispararse. Un diferimiento en `WARNING_90` espera a `DEFERRED_WAIT_100`
 * hasta alcanzar el 100 % o el calendario; al llegar a cualquiera de los dos
 * vuelve a ser elegible. `NO_CYCLE_SOURCE` solo aparece si no hay lectura
 * exacta ni tramo provisional y ningún techo temporal ha vencido.
 *
 * El evaluador no escribe ni consulta la base: recibe la regla, el estado y el
 * instante de evaluación. La creación/anexión de órdenes es del servicio de
 * aplicación.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class WearStageEvaluator
{
    public const OPERATIONAL_TIMEZONE = 'Europe/Madrid';
    public const SECONDS_PER_DAY = 86400;

    /**
     * Evalúa la etapa de una pareja regla/estado en un instante determinista.
     *
     * @return array{
     *     stage:WearAlertStage,
     *     effective_cycles:int,
     *     warning_cycles:int,
     *     wear_pct:float,
     *     days_since_reset:int,
     *     calendar_due:bool,
     *     is_trigger_eligible:bool,
     *     deferred_at_stage:WearAlertStage|null
     * }
     *
     * @throws InvalidArgumentException Si la regla y el estado no son de la misma pareja.
     */
    public function evaluate(
        MachineWearComponentRule $rule,
        MachineComponentWearState $state,
        DateTimeImmutable $now
    ): array {
        if ($rule->getId() !== null && $rule->getId() !== $state->getRuleId()) {
            throw new InvalidArgumentException(sprintf(
                'La regla %d no corresponde al rule_id %d del estado de desgaste.',
                $rule->getId(),
                $state->getRuleId()
            ));
        }

        $effectiveCycles = $state->getEffectiveCycles();
        $warningCycles = $rule->getWarningCycleThreshold();
        $cycleLimit = $rule->getCycleLimit();
        $wearPct = round(($effectiveCycles / $cycleLimit) * 100, 1);

        $resetAt = new DateTimeImmutable($state->getLastResetAt());
        $elapsedSeconds = $now->getTimestamp() - $resetAt->getTimestamp();
        $daysSinceReset = $elapsedSeconds > 0
            ? intdiv($elapsedSeconds, self::SECONDS_PER_DAY)
            : 0;

        $calendarDue = $rule->getMaxIntervalDays() !== null
            && $daysSinceReset >= $rule->getMaxIntervalDays();

        $deferredAtStage = $state->getDeferredAtStage();
        $stage = match (true) {
            $deferredAtStage === WearAlertStage::CRITICAL_100
                || $deferredAtStage === WearAlertStage::CALENDAR_DUE => WearAlertStage::DEFERRED_MANUAL_ONLY,
            $deferredAtStage === WearAlertStage::WARNING_90
                && !$calendarDue
                && $effectiveCycles < $cycleLimit => WearAlertStage::DEFERRED_WAIT_100,
            $effectiveCycles >= $cycleLimit => WearAlertStage::CRITICAL_100,
            $calendarDue => WearAlertStage::CALENDAR_DUE,
            $effectiveCycles >= $warningCycles => WearAlertStage::WARNING_90,
            !$state->hasExactCycleSource()
                && $state->getProvisionalEstimatedCycles() === 0 => WearAlertStage::NO_CYCLE_SOURCE,
            default => WearAlertStage::OK,
        };

        return [
            'stage' => $stage,
            'effective_cycles' => $effectiveCycles,
            'warning_cycles' => $warningCycles,
            'wear_pct' => $wearPct,
            'days_since_reset' => $daysSinceReset,
            'calendar_due' => $calendarDue,
            'is_trigger_eligible' => $stage->canTriggerOrder(),
            'deferred_at_stage' => $deferredAtStage,
        ];
    }
}
