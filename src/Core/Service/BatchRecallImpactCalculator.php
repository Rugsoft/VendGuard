<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;

/**
 * BatchRecallImpactCalculator
 *
 * Motor puro del radar doble y del cálculo económico de la retirada sanitaria
 * (Módulo 41, RF-02, D2–D4, Q3, QA-4).
 *
 * **Clasificación determinista.** Un carril que declara el lote es
 * `DIRECT_LIVE_SLOT`; un carril distinto solo entra como `MIXED_RECENT_LOAD`
 * cuando la evidencia de una carga reciente del mismo lote lo respalda. Sin
 * evidencia no hay impacto. El carril directo siempre gana.
 *
 * **Agregación por máquina.** Deduplica códigos de carril, suma las unidades de
 * los carriles alcanzados una sola vez y elige el origen de la máquina:
 * `DIRECT_LIVE_SLOT` si existe al menos un carril directo; `MIXED_RECENT_LOAD` si
 * todo el impacto es por mezcla. Un carril con cantidad cero no aporta objetivo.
 *
 * **Pérdida congelada.** `units = 0` fija `0.00`; con coste congelado mayor que
 * cero multiplica y redondea al céntimo; con coste `0.00` aplica el baremo
 * estándar de M29 (`2,50 €/ud.`) para no romper el `CHECK` no negativo del acta.
 *
 * Dogma Vanilla: PHP 8.2+ puro, métodos estáticos sin estado.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class BatchRecallImpactCalculator
{
    /** Baremo estándar por unidad cuando el coste congelado es 0,00 (D4, M29). */
    public const DEFAULT_UNIT_LOSS_EUR = 2.50;

    public const MAX_UNITS = 99999;

    /**
     * Techo de unidades estimadas de un objetivo en máquina. Se ancla al límite
     * de `BatchRecallMachineTarget` para que el resumen del radar nunca genere un
     * valor que la entidad o el CHECK de la Tabla 60 rechacen.
     */
    public const MAX_MACHINE_IMPACT_UNITS = BatchRecallMachineTarget::MAX_ESTIMATED_UNITS;

    public const MAX_UNIT_COST_EUR = 9999.99;
    public const MAX_SLOT_CODE_LENGTH = 24;

    /**
     * Clasifica un carril del radar. `null` significa que el carril no está
     * alcanzado por la retirada.
     */
    public static function classifyLane(
        ?string $currentBatchCode,
        string $recallBatchCode,
        bool $hasRecentRecalledLoad
    ): ?BatchRecallTargetOrigin {
        $recallBatch = strtoupper(trim($recallBatchCode));
        $currentBatch = $currentBatchCode !== null ? strtoupper(trim($currentBatchCode)) : null;

        if ($currentBatch !== null && $currentBatch === $recallBatch) {
            return BatchRecallTargetOrigin::DIRECT_LIVE_SLOT;
        }

        if ($hasRecentRecalledLoad) {
            return BatchRecallTargetOrigin::MIXED_RECENT_LOAD;
        }

        return null;
    }

    /**
     * Agrega los carriles de una máquina en el resumen que persistirá el target.
     *
     * Cada entrada admite: `slot_code` (obligatorio), `current_batch_code`,
     * `current_estimated_qty` y `has_recent_recalled_load`.
     *
     * @param list<array<string, mixed>> $slots
     *
     * @return array{origin: BatchRecallTargetOrigin|null, slot_codes: list<string>, estimated_units: int}
     *
     * @throws BatchRecallValidationException
     */
    public static function summarizeMachineSlots(array $slots, string $recallBatchCode): array
    {
        $slotCodes = [];
        $estimatedUnits = 0;
        $hasDirect = false;
        $hasMixed = false;

        foreach ($slots as $slot) {
            if (!is_array($slot) || !isset($slot['slot_code']) || !is_string($slot['slot_code'])) {
                throw BatchRecallValidationException::invalidSlotCodes($slots);
            }

            $slotCode = strtoupper(trim($slot['slot_code']));
            if ($slotCode === '' || mb_strlen($slotCode) > self::MAX_SLOT_CODE_LENGTH) {
                throw BatchRecallValidationException::invalidSlotCodes($slots);
            }

            $quantity = self::normalizeQuantity($slot['current_estimated_qty'] ?? 0);
            if ($quantity <= 0) {
                continue;
            }

            $origin = self::classifyLane(
                isset($slot['current_batch_code']) && is_string($slot['current_batch_code'])
                    ? $slot['current_batch_code']
                    : null,
                $recallBatchCode,
                (bool)($slot['has_recent_recalled_load'] ?? false)
            );

            if ($origin === null) {
                continue;
            }

            if (!in_array($slotCode, $slotCodes, true)) {
                $slotCodes[] = $slotCode;
            }
            $estimatedUnits += $quantity;

            if ($origin === BatchRecallTargetOrigin::DIRECT_LIVE_SLOT) {
                $hasDirect = true;
            } else {
                $hasMixed = true;
            }
        }

        sort($slotCodes);

        return [
            'origin' => $hasDirect
                ? BatchRecallTargetOrigin::DIRECT_LIVE_SLOT
                : ($hasMixed ? BatchRecallTargetOrigin::MIXED_RECENT_LOAD : null),
            'slot_codes' => $slotCodes,
            'estimated_units' => min($estimatedUnits, self::MAX_MACHINE_IMPACT_UNITS),
        ];
    }

    /**
     * Calcula la pérdida de un target con el coste congelado de su campaña.
     *
     * @throws BatchRecallValidationException
     */
    public static function calculateLossEur(int $units, float $unitCostEur): float
    {
        if ($units < 0 || $units > self::MAX_UNITS) {
            throw BatchRecallValidationException::invalidUnits('units', $units, 0, self::MAX_UNITS);
        }

        if ($unitCostEur < 0.0 || $unitCostEur > self::MAX_UNIT_COST_EUR) {
            throw BatchRecallValidationException::invalidCost($unitCostEur);
        }

        if ($units === 0) {
            return 0.00;
        }

        $effectiveCost = $unitCostEur > 0.0 ? $unitCostEur : self::DEFAULT_UNIT_LOSS_EUR;

        return round($units * $effectiveCost, 2);
    }

    private static function normalizeQuantity(mixed $rawQuantity): int
    {
        if (is_int($rawQuantity)) {
            return $rawQuantity;
        }

        if (is_float($rawQuantity) && is_finite($rawQuantity) && floor($rawQuantity) === $rawQuantity) {
            return (int)$rawQuantity;
        }

        if (is_string($rawQuantity) && preg_match('/^\d+$/', trim($rawQuantity)) === 1) {
            return (int)trim($rawQuantity);
        }

        return 0;
    }
}
