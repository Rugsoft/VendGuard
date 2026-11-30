<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

use DateTimeImmutable;
use Exception;
use InvalidArgumentException;
use VendGuard\Core\Domain\Enum\UsageReadingDeltaSource;
use VendGuard\Core\Domain\Enum\UsageReadingSource;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineUsageReading;

/**
 * UsageCycleDeltaCalculator
 *
 * Motor puro del avance de ciclos del contador global de servicios (Módulo 40,
 * RF-03, D2, Q1, Q2, QA-2 y QA-3).
 *
 * **Jerarquía sin doble conteo.** Solo las lecturas exactas `ACTIVE`, no
 * estimadas y no `out_of_order` actúan como predecesoras. Una lectura atrasada
 * no recalcula el pasado: devuelve `OUT_OF_ORDER_IGNORED` con delta 0. Una
 * lectura exacta normal usa `PREVIOUS_READING` o `INITIAL_BASELINE`; un
 * retroceso manual exige `RESET_FALLBACK` justificado y uno `.dex` usa el
 * `VA104` del volcado o, si no existe, `UNAVAILABLE` con delta 0 (Art. I.3).
 *
 * **Respaldo M34.** `calculateEstimatedUnits()` aplica exclusivamente la
 * fórmula de consumo observado sobre líneas `UNIT` entre visitas completadas;
 * la primera visita, las líneas `GRAMS`/`SLEEVE` y las diferencias no positivas
 * valen cero. No inventa ciclos.
 *
 * **Absorción.** `consolidateExactReading()` suma el delta exacto, pone a cero
 * `provisional_estimated_cycles` y reposiciona las referencias exactas.
 * `accumulateEstimatedReading()` solo incrementa el tramo provisional. Ninguno
 * muta el estado original.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin base de datos ni dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class UsageCycleDeltaCalculator
{
    public const MAX_COUNTER_VALUE = 999999999;
    public const MIN_REASON_LENGTH = 20;
    public const MAX_REASON_LENGTH = 500;
    public const OPERATIONAL_TIMEZONE = 'Europe/Madrid';

    /**
     * Calcula el delta de una lectura exacta (`DEX_AUDIT` o `MANUAL_*`).
     *
     * @param UsageReadingSource $source Fuente exacta de la nueva lectura.
     * @param int $counterValue Contador global leído en unidades.
     * @param string $capturedAt Instante de captura de la nueva lectura.
     * @param list<MachineUsageReading> $exactReadings Historial candidato; el
     *        método descarta por sí mismo `VOIDED`, estimadas y `out_of_order`.
     * @param int|null $dexResetVendUnits `VA104` del volcado, si existe.
     * @param bool $isCounterReset El actor declara un retroceso intencionado.
     * @param string|null $counterResetNotes Motivo Art. V.1 del reseteo manual.
     *
     * @return array{
     *     delta_cycles:int,
     *     delta_source:UsageReadingDeltaSource,
     *     is_counter_reset:bool,
     *     out_of_order:bool,
     *     previous_reading_id:int|null,
     *     counter_reset_notes:string|null,
     *     has_exact_cycle_source:bool,
     *     should_update_state:bool
     * }
     *
     * @throws UsageWearValidationException Si la captura, el contador o un
     *         retroceso manual no cumplen el contrato (422).
     * @throws InvalidArgumentException Si el historial contiene elementos ajenos.
     */
    public function calculateExactDelta(
        UsageReadingSource $source,
        int $counterValue,
        string $capturedAt,
        array $exactReadings = [],
        ?int $dexResetVendUnits = null,
        bool $isCounterReset = false,
        ?string $counterResetNotes = null
    ): array {
        if (!$source->isExact()) {
            throw UsageWearValidationException::invalidReading(
                'La calculadora exacta solo acepta DEX_AUDIT o MANUAL_*; una estimación M34 no consolida ciclos exactos.',
                'source',
                ['source' => $source->value]
            );
        }

        if ($counterValue < 0 || $counterValue > self::MAX_COUNTER_VALUE) {
            throw UsageWearValidationException::invalidReading(
                sprintf(
                    'El counter_value debe estar entre 0 y %d; se recibió %d.',
                    self::MAX_COUNTER_VALUE,
                    $counterValue
                ),
                'counter_value',
                ['counter_value' => $counterValue]
            );
        }

        if ($dexResetVendUnits !== null
            && ($dexResetVendUnits < 0 || $dexResetVendUnits > self::MAX_COUNTER_VALUE)) {
            throw UsageWearValidationException::invalidReading(
                'El VA104 del volcado debe ser NULL o estar entre 0 y 999 999 999.',
                'va1_reset_vend_units',
                ['va1_reset_vend_units' => $dexResetVendUnits]
            );
        }

        $newInstant = $this->parseInstant($capturedAt, 'captured_at');
        $candidates = $this->eligibleExactReadings($exactReadings);

        foreach ($candidates as $candidate) {
            if ($candidate['timestamp'] > $newInstant->getTimestamp()) {
                return [
                    'delta_cycles' => 0,
                    'delta_source' => UsageReadingDeltaSource::OUT_OF_ORDER_IGNORED,
                    'is_counter_reset' => false,
                    'out_of_order' => true,
                    'previous_reading_id' => null,
                    'counter_reset_notes' => null,
                    'has_exact_cycle_source' => true,
                    'should_update_state' => false,
                ];
            }
        }

        usort(
            $candidates,
            static fn (array $left, array $right): int => [$left['timestamp'], $left['id']]
                <=> [$right['timestamp'], $right['id']]
        );

        $previous = null;
        foreach ($candidates as $candidate) {
            if ($candidate['timestamp'] <= $newInstant->getTimestamp()) {
                $previous = $candidate;
            }
        }

        if ($previous === null) {
            return [
                'delta_cycles' => 0,
                'delta_source' => UsageReadingDeltaSource::INITIAL_BASELINE,
                'is_counter_reset' => false,
                'out_of_order' => false,
                'previous_reading_id' => null,
                'counter_reset_notes' => null,
                'has_exact_cycle_source' => true,
                'should_update_state' => true,
            ];
        }

        $previousCounter = (int)$previous['reading']->getCounterValue();
        $previousReadingId = $previous['reading']->getId();

        if ($counterValue >= $previousCounter) {
            return [
                'delta_cycles' => $counterValue - $previousCounter,
                'delta_source' => UsageReadingDeltaSource::PREVIOUS_READING,
                'is_counter_reset' => false,
                'out_of_order' => false,
                'previous_reading_id' => $previousReadingId,
                'counter_reset_notes' => null,
                'has_exact_cycle_source' => true,
                'should_update_state' => true,
            ];
        }

        if ($source->isDexAudit()) {
            if ($dexResetVendUnits === null) {
                return [
                    'delta_cycles' => 0,
                    'delta_source' => UsageReadingDeltaSource::UNAVAILABLE,
                    'is_counter_reset' => true,
                    'out_of_order' => false,
                    'previous_reading_id' => $previousReadingId,
                    'counter_reset_notes' => null,
                    'has_exact_cycle_source' => true,
                    'should_update_state' => true,
                ];
            }

            return [
                'delta_cycles' => $dexResetVendUnits,
                'delta_source' => UsageReadingDeltaSource::RESET_FALLBACK,
                'is_counter_reset' => true,
                'out_of_order' => false,
                'previous_reading_id' => $previousReadingId,
                'counter_reset_notes' => null,
                'has_exact_cycle_source' => true,
                'should_update_state' => true,
            ];
        }

        if (!$isCounterReset) {
            throw UsageWearValidationException::counterRegressionRequiresReset(
                $previousCounter,
                $counterValue
            );
        }

        $cleanNotes = $this->normalizeText($counterResetNotes);
        if ($cleanNotes === null) {
            throw UsageWearValidationException::reasonRequired('counter_reset_notes');
        }
        $this->assertReason($cleanNotes, 'counter_reset_notes');

        return [
            'delta_cycles' => $counterValue,
            'delta_source' => UsageReadingDeltaSource::RESET_FALLBACK,
            'is_counter_reset' => true,
            'out_of_order' => false,
            'previous_reading_id' => $previousReadingId,
            'counter_reset_notes' => $cleanNotes,
            'has_exact_cycle_source' => true,
            'should_update_state' => true,
        ];
    }

    /**
     * Consumo físico observado entre dos visitas M34 completadas.
     *
     * Solo cuentan las líneas cuyo producto es `UNIT`; se emparejan por
     * `slot_code` y, si falta, por `product_id`. La primera visita o una
     * diferencia no positiva no generan ciclos (QA-3).
     *
     * @param list<array<string, mixed>> $previousItems Líneas de la visita anterior.
     * @param list<array<string, mixed>> $currentItems Líneas de la visita actual.
     *
     * @throws UsageWearValidationException Si una línea no tiene forma de array.
     */
    public function calculateEstimatedUnits(array $previousItems, array $currentItems): int
    {
        $previous = [];
        foreach ($previousItems as $index => $item) {
            if (!is_array($item)) {
                throw UsageWearValidationException::invalidReading(
                    'Cada línea M34 de la visita anterior debe ser un array asociativo.',
                    'previous_items',
                    ['index' => $index]
                );
            }

            $key = $this->lineKey($item);
            if ($key === null) {
                continue;
            }

            $previous[$key] = max(0, (int)($item['qty_after'] ?? 0));
        }

        $total = 0;
        foreach ($currentItems as $index => $item) {
            if (!is_array($item)) {
                throw UsageWearValidationException::invalidReading(
                    'Cada línea M34 de la visita actual debe ser un array asociativo.',
                    'current_items',
                    ['index' => $index]
                );
            }

            $unitType = strtoupper(trim((string)($item['unit_type'] ?? '')));
            if ($unitType !== 'UNIT') {
                continue;
            }

            $key = $this->lineKey($item);
            if ($key === null || !array_key_exists($key, $previous)) {
                continue;
            }

            $currentQty = max(0, (int)($item['qty_before'] ?? 0));
            $total += max(0, $previous[$key] - $currentQty);
        }

        return $total;
    }

    /**
     * Aplica una lectura exacta al estado: suma delta y absorbe el provisional.
     */
    public function consolidateExactReading(
        MachineComponentWearState $state,
        int $deltaCycles,
        int $readingId,
        string $readingAt
    ): MachineComponentWearState {
        $this->assertDeltaAndReading($deltaCycles, $readingId, $readingAt);
        $cleanReadingAt = trim($readingAt);

        return new MachineComponentWearState(
            $state->getId(),
            $state->getMachineId(),
            $state->getRuleId(),
            $state->getLastResetAt(),
            $state->getExactCyclesSinceReset() + $deltaCycles,
            0,
            true,
            $readingId,
            $cleanReadingAt,
            $readingId,
            $cleanReadingAt,
            $state->getLastResetSource(),
            $state->getLastResetBy(),
            $state->getLastResetReason(),
            $state->getLastResetOrderId(),
            $state->getDeferredAtStage(),
            $state->getDeferredAt(),
            $state->getDeferredReason(),
            $state->getDeferredOrderId(),
            $state->getCreatedAt(),
            $state->getUpdatedAt()
        );
    }

    /**
     * Aplica una estimación M34 al estado sin tocar los ciclos exactos.
     */
    public function accumulateEstimatedReading(
        MachineComponentWearState $state,
        int $deltaCycles,
        int $readingId,
        string $readingAt
    ): MachineComponentWearState {
        $this->assertDeltaAndReading($deltaCycles, $readingId, $readingAt);
        if ($deltaCycles === 0) {
            return $state;
        }

        $cleanReadingAt = trim($readingAt);

        return new MachineComponentWearState(
            $state->getId(),
            $state->getMachineId(),
            $state->getRuleId(),
            $state->getLastResetAt(),
            $state->getExactCyclesSinceReset(),
            $state->getProvisionalEstimatedCycles() + $deltaCycles,
            $state->hasExactCycleSource(),
            $state->getLastExactReadingId(),
            $state->getLastExactReadingAt(),
            $readingId,
            $cleanReadingAt,
            $state->getLastResetSource(),
            $state->getLastResetBy(),
            $state->getLastResetReason(),
            $state->getLastResetOrderId(),
            $state->getDeferredAtStage(),
            $state->getDeferredAt(),
            $state->getDeferredReason(),
            $state->getDeferredOrderId(),
            $state->getCreatedAt(),
            $state->getUpdatedAt()
        );
    }

    /**
     * @param list<mixed> $readings
     *
     * @return list<array{reading:MachineUsageReading, timestamp:int, id:int}>
     */
    private function eligibleExactReadings(array $readings): array
    {
        $candidates = [];
        foreach ($readings as $index => $reading) {
            if (!$reading instanceof MachineUsageReading) {
                throw new InvalidArgumentException(sprintf(
                    'Cada elemento del historial exacto debe ser MachineUsageReading; el índice %d no lo es.',
                    $index
                ));
            }

            if (!$reading->isActive()
                || $reading->isEstimated()
                || $reading->isOutOfOrder()
                || !$reading->getSource()->isExact()) {
                continue;
            }

            $candidates[] = [
                'reading' => $reading,
                'timestamp' => (new DateTimeImmutable($reading->getCapturedAt()))->getTimestamp(),
                'id' => $reading->getId() ?? 0,
            ];
        }

        return $candidates;
    }

    /**
     * @param array<string, mixed> $item
     */
    private function lineKey(array $item): ?string
    {
        $slotCode = strtoupper(trim((string)($item['slot_code'] ?? '')));
        if ($slotCode !== '') {
            return 'slot:' . $slotCode;
        }

        $productId = (int)($item['product_id'] ?? 0);

        return $productId > 0 ? 'product:' . $productId : null;
    }

    private function assertDeltaAndReading(int $deltaCycles, int $readingId, string $readingAt): void
    {
        if ($deltaCycles < 0) {
            throw new InvalidArgumentException('El delta_cycles no puede ser negativo.');
        }

        if ($readingId <= 0) {
            throw new InvalidArgumentException('El reading_id debe ser un identificador positivo.');
        }

        $this->parseInstant($readingAt, 'reading_at');
    }

    private function assertReason(string $reason, string $field): void
    {
        $length = mb_strlen($reason, 'UTF-8');
        if ($length < self::MIN_REASON_LENGTH || $length > self::MAX_REASON_LENGTH) {
            throw UsageWearValidationException::reasonRequired($field, self::MIN_REASON_LENGTH, self::MAX_REASON_LENGTH);
        }

        if (preg_match('/([[:alnum:]]+[^[:alnum:]]+){2,}[[:alnum:]]+/u', $reason) !== 1) {
            throw UsageWearValidationException::reasonRequired($field, self::MIN_REASON_LENGTH, self::MAX_REASON_LENGTH);
        }
    }

    private function normalizeText(?string $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $clean = trim($value);

        return $clean === '' ? null : $clean;
    }

    private function parseInstant(string $value, string $field): DateTimeImmutable
    {
        $clean = trim($value);

        try {
            return new DateTimeImmutable($clean);
        } catch (Exception $exception) {
            throw UsageWearValidationException::invalidReading(
                sprintf('El campo %s no es una fecha interpretable: %s.', $field, $exception->getMessage()),
                $field,
                ['value' => $clean]
            );
        }
    }
}
