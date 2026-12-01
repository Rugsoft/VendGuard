<?php

declare(strict_types=1);

/**
 * UsageCycleAndStageEvaluatorTest · T-UWM-04
 *
 * Certifica los dos motores puros del Módulo 40 sin base de datos:
 * `UsageCycleDeltaCalculator` (jerarquía `.dex` → manual → M34, retrocesos,
 * `out_of_order`, exclusión de `VOIDED`, absorción del tramo provisional) y
 * `WearStageEvaluator` (`WARNING_90`, `CRITICAL_100`, `CALENDAR_DUE`, escalones
 * diferidos y `NO_CYCLE_SOURCE`).
 *
 * QUÉ SE MIDE, Y POR QUÉ ASÍ
 *
 *   1. **Sin doble conteo.** Una lectura exacta absorbe el tramo provisional;
 *      una estimación M34 solo suma ciclos provisionales y jamás toca los
 *      exactos. La primera visita o una diferencia no positiva no inventa ciclos.
 *
 *   2. **Sin cifras inventadas (Art. I.3, QA-3).** Un retroceso `.dex` sin
 *      `VA104` queda `UNAVAILABLE` con delta 0; con `VA104` usa el valor del
 *      volcado. Un retroceso manual exige reseteo justificado.
 *
 *   3. **Sin recálculo retroactivo (Q2=A).** Una lectura atrasada se marca
 *      `OUT_OF_ORDER_IGNORED`, delta 0 y no altera el estado.
 *
 *   4. **Anti-bucle (Q3=A, QA-4).** `WARNING_90` diferido espera al 100 % o al
 *      calendario; `CRITICAL_100`/`CALENDAR_DUE` diferidos pasan a gestión
 *      manual y nunca vuelven a auto-dispararse.
 *
 * Uso:
 *   php tests/unit/UsageCycleAndStageEvaluatorTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';

use VendGuard\Core\Domain\Enum\UsageReadingDeltaSource;
use VendGuard\Core\Domain\Enum\UsageReadingSource;
use VendGuard\Core\Domain\Enum\UsageReadingStatus;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Enum\WearResetSource;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineUsageReading;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Service\UsageCycleDeltaCalculator;
use VendGuard\Core\Service\WearStageEvaluator;

$assertions = 0;
$failures = 0;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [OK]  ' : '  [FAIL]') . " {$what}" . ($detail !== '' ? " · {$detail}" : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

$expectFailure = static function (callable $operation, string $needle, string $what) use ($assert): void {
    try {
        $operation();
        $assert($what, false, 'no se lanzó ninguna excepción');
    } catch (InvalidArgumentException | DomainException $exception) {
        $matches = $needle === '' || str_contains($exception->getMessage(), $needle);
        $assert($what, $matches, $matches ? '' : 'mensaje inesperado: ' . $exception->getMessage());
    }
};

$expectValidation = static function (
    callable $operation,
    int $httpStatus,
    string $errorCode,
    string $what
) use ($assert): void {
    try {
        $operation();
        $assert($what, false, 'no se lanzó ninguna excepción');
    } catch (UsageWearValidationException $exception) {
        $ok = $exception->getHttpStatusCode() === $httpStatus && $exception->getErrorCode() === $errorCode;
        $assert($what, $ok, $ok ? '' : sprintf(
            'se esperaba %d/%s y llegó %d/%s',
            $httpStatus,
            $errorCode,
            $exception->getHttpStatusCode(),
            $exception->getErrorCode()
        ));
    }
};

$assertStage = static function (array $result, WearAlertStage $stage, string $what) use ($assert): void {
    $assert($what, ($result['stage'] ?? null) === $stage, 'etapa recibida: ' . (($result['stage'] ?? null)?->value ?? 'null'));
};

$baseReading = static fn (array $overrides = []): MachineUsageReading => new MachineUsageReading(...($overrides + [
    'id' => 100,
    'readingCode' => 'USR-2026-0100',
    'machineId' => 3,
    'machineCodeSnapshot' => 'MAQ-003',
    'source' => UsageReadingSource::MANUAL_TECHNICIAN,
    'counterValue' => 100,
    'deltaCycles' => 0,
    'deltaSource' => UsageReadingDeltaSource::INITIAL_BASELINE,
    'capturedAt' => '2026-11-01T00:00:00+00:00',
    'recordedBy' => 7,
    'recordedByRoleSnapshot' => 'TECHNICIAN',
    'recordedByNameSnapshot' => 'Técnico de Pruebas',
]));

$voidedReading = static fn (int $id, int $counter, string $capturedAt): MachineUsageReading => $baseReading([
    'id' => $id,
    'readingCode' => sprintf('USR-2026-%04d', $id),
    'counterValue' => $counter,
    'capturedAt' => $capturedAt,
    'status' => UsageReadingStatus::VOIDED,
    'voidReason' => 'Lectura anulada por error de tecleo al alza.',
    'voidedBy' => 7,
    'voidedByNameSnapshot' => 'Coordinación de Pruebas',
    'voidedAt' => '2026-11-20T12:00:00+00:00',
]);

$estimatedReading = static fn (int $id, int $delta, string $capturedAt): MachineUsageReading => $baseReading([
    'id' => $id,
    'readingCode' => sprintf('USR-2026-%04d', $id),
    'source' => UsageReadingSource::RESTOCK_ESTIMATED,
    'counterValue' => null,
    'deltaCycles' => $delta,
    'deltaSource' => UsageReadingDeltaSource::ESTIMATED_UNITS,
    'capturedAt' => $capturedAt,
    'previousReadingId' => 100,
    'isEstimated' => true,
    'restockVisitId' => 90,
    'recordedBy' => null,
    'recordedByRoleSnapshot' => null,
    'recordedByNameSnapshot' => null,
]);

$outOfOrderReading = static fn (int $id, int $counter, string $capturedAt): MachineUsageReading => $baseReading([
    'id' => $id,
    'readingCode' => sprintf('USR-2026-%04d', $id),
    'counterValue' => $counter,
    'deltaCycles' => 0,
    'deltaSource' => UsageReadingDeltaSource::OUT_OF_ORDER_IGNORED,
    'capturedAt' => $capturedAt,
    'outOfOrder' => true,
]);

$baseRule = static fn (array $overrides = []): MachineWearComponentRule => new MachineWearComponentRule(...($overrides + [
    'id' => 11,
    'machineModel' => 'Necta Korinto',
    'componentCode' => 'BREW_UNIT',
    'componentName' => 'Unidad de infusión',
    'cycleLimit' => 100,
    'warningThresholdPct' => 90,
    'maxIntervalDays' => 180,
    'isActive' => true,
]));

$baseState = static fn (array $overrides = []): MachineComponentWearState => new MachineComponentWearState(...($overrides + [
    'id' => 71,
    'machineId' => 3,
    'ruleId' => 11,
    'lastResetAt' => '2026-11-01T00:00:00+00:00',
    'exactCyclesSinceReset' => 0,
    'provisionalEstimatedCycles' => 0,
    'hasExactCycleSource' => true,
    'lastExactReadingId' => 501,
    'lastExactReadingAt' => '2026-11-01T00:00:00+00:00',
    'lastReadingId' => 501,
    'lastReadingAt' => '2026-11-01T00:00:00+00:00',
    'lastResetSource' => WearResetSource::INITIAL_BASELINE,
]));

$calculator = new UsageCycleDeltaCalculator();
$evaluator = new WearStageEvaluator();
$now = new DateTimeImmutable('2026-11-20T12:00:00+00:00');
$resetNotes = 'Retroceso detectado y contador reanclado manualmente.';

echo "======================================================================\n";
echo " VENDGUARD · T-UWM-04 · Calculadora de ciclos y evaluador de etapas\n";
echo "======================================================================\n";

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 1. Jerarquía exacta: .dex y manual (RF-03.1/03.2) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$initial = $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_TECHNICIAN,
    120,
    '2026-11-20T09:00:00+00:00',
    []
);
$assert('Sin lectura exacta previa nace INITIAL_BASELINE con delta 0', $initial['delta_source'] === UsageReadingDeltaSource::INITIAL_BASELINE
    && $initial['delta_cycles'] === 0
    && $initial['previous_reading_id'] === null
    && $initial['out_of_order'] === false
    && $initial['should_update_state'] === true);

$previous = $baseReading(['id' => 100, 'counterValue' => 100, 'capturedAt' => '2026-11-10T09:00:00+00:00']);
$normal = $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_TECHNICIAN,
    195,
    '2026-11-20T09:00:00+00:00',
    [$previous]
);
$assert('La lectura sucesora normal usa PREVIOUS_READING y la diferencia', $normal['delta_source'] === UsageReadingDeltaSource::PREVIOUS_READING
    && $normal['delta_cycles'] === 95
    && $normal['previous_reading_id'] === 100
    && $normal['is_counter_reset'] === false);

$sameCounter = $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_COORDINATOR,
    100,
    '2026-11-20T09:00:00+00:00',
    [$previous]
);
$assert('Un contador idéntico produce delta 0 sin reseteo', $sameCounter['delta_source'] === UsageReadingDeltaSource::PREVIOUS_READING
    && $sameCounter['delta_cycles'] === 0
    && $sameCounter['is_counter_reset'] === false);

$old = $baseReading(['id' => 80, 'counterValue' => 50, 'capturedAt' => '2026-11-02T09:00:00+00:00']);
$latest = $baseReading(['id' => 101, 'readingCode' => 'USR-2026-0101', 'counterValue' => 900, 'capturedAt' => '2026-11-15T09:00:00+00:00']);
$voided = $voidedReading(102, 990, '2026-11-16T09:00:00+00:00');
$estimated = $estimatedReading(103, 25, '2026-11-17T09:00:00+00:00');
$ignored = $outOfOrderReading(104, 999, '2026-11-18T09:00:00+00:00');
$filtered = $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_TECHNICIAN,
    950,
    '2026-11-20T09:00:00+00:00',
    [$old, $latest, $voided, $estimated, $ignored]
);
$assert('La predecesora ignora VOIDED, estimadas y out_of_order', $filtered['previous_reading_id'] === 101
    && $filtered['delta_cycles'] === 50
    && $filtered['delta_source'] === UsageReadingDeltaSource::PREVIOUS_READING);

$later = $baseReading(['id' => 110, 'readingCode' => 'USR-2026-0110', 'counterValue' => 1000, 'capturedAt' => '2026-11-20T18:00:00+00:00']);
$late = $calculator->calculateExactDelta(
    UsageReadingSource::DEX_AUDIT,
    950,
    '2026-11-20T09:00:00+00:00',
    [$previous, $later]
);
$assert('Una lectura atrasada se ignora sin recálculo retroactivo', $late['delta_source'] === UsageReadingDeltaSource::OUT_OF_ORDER_IGNORED
    && $late['delta_cycles'] === 0
    && $late['out_of_order'] === true
    && $late['previous_reading_id'] === null
    && $late['should_update_state'] === false);

$expectValidation(static fn (): array => $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_TECHNICIAN,
    80,
    '2026-11-20T09:00:00+00:00',
    [$previous]
), 422, UsageWearValidationException::COUNTER_REGRESSION_REQUIRES_RESET, 'Un retroceso manual sin reseteo devuelve 422');

$reset = $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_TECHNICIAN,
    80,
    '2026-11-20T09:00:00+00:00',
    [$previous],
    null,
    true,
    $resetNotes
);
$assert('Un retroceso manual con reseteo justificado usa RESET_FALLBACK y el contador', $reset['delta_source'] === UsageReadingDeltaSource::RESET_FALLBACK
    && $reset['delta_cycles'] === 80
    && $reset['is_counter_reset'] === true
    && $reset['counter_reset_notes'] === $resetNotes
    && $reset['previous_reading_id'] === 100);

$expectValidation(static fn (): array => $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_RESTOCKER,
    80,
    '2026-11-20T09:00:00+00:00',
    [$previous],
    null,
    true,
    'corto'
), 422, UsageWearValidationException::COUNTER_RESET_NOTES_REQUIRED, 'Un reseteo manual con motivo corto devuelve 422 COUNTER_RESET_NOTES_REQUIRED');
$expectValidation(static fn (): array => $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_RESTOCKER,
    80,
    '2026-11-20T09:00:00+00:00',
    [$previous],
    null,
    true,
    null
), 422, UsageWearValidationException::COUNTER_RESET_NOTES_REQUIRED, 'Un reseteo manual sin motivo devuelve 422 COUNTER_RESET_NOTES_REQUIRED');

$dexFallback = $calculator->calculateExactDelta(
    UsageReadingSource::DEX_AUDIT,
    80,
    '2026-11-20T09:00:00+00:00',
    [$previous],
    25
);
$assert('Un .dex con VA104 usa RESET_FALLBACK con el valor del volcado', $dexFallback['delta_source'] === UsageReadingDeltaSource::RESET_FALLBACK
    && $dexFallback['delta_cycles'] === 25
    && $dexFallback['is_counter_reset'] === true);

$dexUnavailable = $calculator->calculateExactDelta(
    UsageReadingSource::DEX_AUDIT,
    80,
    '2026-11-20T09:00:00+00:00',
    [$previous]
);
$assert('Un .dex sin VA104 queda UNAVAILABLE con delta 0', $dexUnavailable['delta_source'] === UsageReadingDeltaSource::UNAVAILABLE
    && $dexUnavailable['delta_cycles'] === 0
    && $dexUnavailable['is_counter_reset'] === true
    && $dexUnavailable['previous_reading_id'] === 100);

$zeroFallback = $calculator->calculateExactDelta(
    UsageReadingSource::DEX_AUDIT,
    80,
    '2026-11-20T09:00:00+00:00',
    [$previous],
    0
);
$assert('Un VA104 igual a cero es un RESET_FALLBACK legítimo', $zeroFallback['delta_source'] === UsageReadingDeltaSource::RESET_FALLBACK
    && $zeroFallback['delta_cycles'] === 0);

$expectValidation(static fn (): array => $calculator->calculateExactDelta(
    UsageReadingSource::DEX_AUDIT,
    80,
    '2026-11-20T09:00:00+00:00',
    [$previous],
    -1
), 422, UsageWearValidationException::INVALID_USAGE_READING, 'Un VA104 negativo se rechaza');

$expectValidation(static fn (): array => $calculator->calculateExactDelta(
    UsageReadingSource::RESTOCK_ESTIMATED,
    80,
    '2026-11-20T09:00:00+00:00',
    [$previous]
), 422, UsageWearValidationException::INVALID_USAGE_READING, 'La calculadora exacta rechaza una fuente estimada');

$expectValidation(static fn (): array => $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_TECHNICIAN,
    80,
    'no-es-fecha',
    [$previous]
), 422, UsageWearValidationException::INVALID_USAGE_READING, 'Una fecha de captura inválida se rechaza');

$expectFailure(static fn (): array => $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_TECHNICIAN,
    80,
    '2026-11-20T09:00:00+00:00',
    ['no-es-una-lectura']
), 'MachineUsageReading', 'Un historial con elementos ajenos se rechaza');

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 2. Respaldo M34 solo UNIT (RF-03.3, QA-3) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$estimatedDelta = $calculator->calculateEstimatedUnits(
    [
        ['slot_code' => 'A1', 'qty_after' => 8, 'unit_type' => 'UNIT'],
        ['slot_code' => 'A2', 'qty_after' => 5, 'unit_type' => 'UNIT'],
        ['slot_code' => 'A3', 'qty_after' => 10, 'unit_type' => 'UNIT'],
        ['slot_code' => 'G1', 'qty_after' => 10, 'unit_type' => 'GRAMS'],
        ['slot_code' => 'S1', 'qty_after' => 10, 'unit_type' => 'SLEEVE'],
    ],
    [
        ['slot_code' => 'A1', 'qty_before' => 5, 'unit_type' => 'UNIT'],
        ['slot_code' => 'A2', 'qty_before' => 7, 'unit_type' => 'UNIT'],
        ['slot_code' => 'A3', 'qty_before' => 8, 'unit_type' => 'unit'],
        ['slot_code' => 'A4', 'qty_before' => 0, 'unit_type' => 'UNIT'],
        ['slot_code' => 'G1', 'qty_before' => 2, 'unit_type' => 'GRAMS'],
        ['slot_code' => 'S1', 'qty_before' => 1, 'unit_type' => 'SLEEVE'],
    ]
);
$assert('Solo los carriles UNIT restan y los negativos se acotan a cero', $estimatedDelta === 5);

$assert('La primera visita M34 no inventa ciclos', $calculator->calculateEstimatedUnits([], [
    ['slot_code' => 'A1', 'qty_before' => 0, 'unit_type' => 'UNIT'],
]) === 0);
$assert('Una visita sin consumo UNIT no inventa ciclos', $calculator->calculateEstimatedUnits(
    [['slot_code' => 'G1', 'qty_after' => 10, 'unit_type' => 'GRAMS']],
    [['slot_code' => 'G1', 'qty_before' => 2, 'unit_type' => 'GRAMS']]
) === 0);

$productFallback = $calculator->calculateEstimatedUnits(
    [['product_id' => 7, 'qty_after' => 5, 'unit_type' => 'UNIT']],
    [['product_id' => 7, 'qty_before' => 2, 'unit_type' => 'UNIT']]
);
$assert('Sin slot_code se usa product_id como clave estable', $productFallback === 3);

$expectValidation(static fn (): int => $calculator->calculateEstimatedUnits(['no-es-una-linea'], []),
    422, UsageWearValidationException::INVALID_USAGE_READING, 'Una línea M34 inválida se rechaza');

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 3. Absorción del tramo provisional (RF-03.3.4) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$state = $baseState(['exactCyclesSinceReset' => 0, 'provisionalEstimatedCycles' => 20]);
$consolidated = $calculator->consolidateExactReading($state, 95, 502, '2026-11-20T09:00:00+00:00');
$assert('Una lectura exacta suma su delta y absorbe el provisional', $consolidated->getExactCyclesSinceReset() === 95
    && $consolidated->getProvisionalEstimatedCycles() === 0
    && $consolidated->getEffectiveCycles() === 95
    && $consolidated->hasExactCycleSource());
$assert('La absorción reposiciona las referencias exactas y la última lectura', $consolidated->getLastExactReadingId() === 502
    && $consolidated->getLastExactReadingAt() === '2026-11-20T09:00:00+00:00'
    && $consolidated->getLastReadingId() === 502
    && $consolidated->getLastReadingAt() === '2026-11-20T09:00:00+00:00');
$assert('La consolidación no muta el estado original', $state->getExactCyclesSinceReset() === 0
    && $state->getProvisionalEstimatedCycles() === 20);

$zeroConsolidation = $calculator->consolidateExactReading(
    $baseState([
        'hasExactCycleSource' => false,
        'exactCyclesSinceReset' => 0,
        'provisionalEstimatedCycles' => 0,
        'lastExactReadingId' => null,
        'lastExactReadingAt' => null,
        'lastReadingId' => null,
        'lastReadingAt' => null,
    ]),
    0,
    506,
    '2026-11-20T09:00:00+00:00'
);
$assert('Una lectura exacta inicial con delta 0 enciende has_exact_cycle_source', $zeroConsolidation->hasExactCycleSource()
    && $zeroConsolidation->getExactCyclesSinceReset() === 0
    && $zeroConsolidation->getLastExactReadingId() === 506);
$deferredState = $baseState([
    'exactCyclesSinceReset' => 95,
    'deferredAtStage' => WearAlertStage::WARNING_90,
    'deferredAt' => '2026-11-20T10:00:00+00:00',
    'deferredReason' => 'Componente diferido hasta alcanzar el 100 % de desgaste.',
    'deferredOrderId' => 900,
]);
$deferredConsolidated = $calculator->consolidateExactReading($deferredState, 5, 507, '2026-11-21T09:00:00+00:00');
$assert('La consolidación preserva el diferimiento y su orden de origen', $deferredConsolidated->getDeferredAtStage() === WearAlertStage::WARNING_90
    && $deferredConsolidated->getDeferredOrderId() === 900
    && $deferredConsolidated->getExactCyclesSinceReset() === 100);

$accumulated = $calculator->accumulateEstimatedReading($state, 15, 503, '2026-11-20T10:00:00+00:00');
$assert('Una estimación M34 solo incrementa el tramo provisional', $accumulated->getExactCyclesSinceReset() === 0
    && $accumulated->getProvisionalEstimatedCycles() === 35
    && $accumulated->getEffectiveCycles() === 35
    && $accumulated->getLastReadingId() === 503);
$assert('La estimación conserva la referencia exacta previa', $accumulated->getLastExactReadingId() === 501
    && $accumulated->getLastExactReadingAt() === '2026-11-01T00:00:00+00:00');
$assert('Un delta estimado de cero no crea movimiento', $calculator->accumulateEstimatedReading($state, 0, 504, '2026-11-20T10:00:00+00:00') === $state);
$noSourceState = $baseState([
    'hasExactCycleSource' => false,
    'exactCyclesSinceReset' => 0,
    'provisionalEstimatedCycles' => 0,
    'lastExactReadingId' => null,
    'lastExactReadingAt' => null,
]);
$noSourceAccumulated = $calculator->accumulateEstimatedReading($noSourceState, 10, 508, '2026-11-20T10:00:00+00:00');
$assert('La estimación no enciende has_exact_cycle_source', !$noSourceAccumulated->hasExactCycleSource()
    && $noSourceAccumulated->getProvisionalEstimatedCycles() === 10);

$expectFailure(static fn (): MachineComponentWearState => $calculator->consolidateExactReading($state, -1, 505, '2026-11-20T10:00:00+00:00'), 'delta', 'Un delta exacto negativo se rechaza');
$expectFailure(static fn (): MachineComponentWearState => $calculator->consolidateExactReading($state, 1, 0, '2026-11-20T10:00:00+00:00'), 'reading_id', 'La consolidación exige un reading_id positivo');
$expectFailure(static fn (): MachineComponentWearState => $calculator->accumulateEstimatedReading($state, -1, 505, '2026-11-20T10:00:00+00:00'), 'delta', 'Un delta estimado negativo se rechaza');

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 4. Evaluador de etapas: umbrales y calendario (RF-04.1) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$rule = $baseRule();
$ok89 = $evaluator->evaluate($rule, $baseState(['exactCyclesSinceReset' => 89]), $now);
$assertStage($ok89, WearAlertStage::OK, '89 ciclos sobre 100 quedan en OK');
$assert('El umbral de aviso es el techo entero al 90 %', $ok89['warning_cycles'] === 90
    && $ok89['effective_cycles'] === 89
    && $ok89['wear_pct'] === 89.0
    && $ok89['is_trigger_eligible'] === false);

$warning = $evaluator->evaluate($rule, $baseState(['exactCyclesSinceReset' => 90]), $now);
$assertStage($warning, WearAlertStage::WARNING_90, '90 ciclos disparan WARNING_90');
$assert('WARNING_90 es elegible para orden', $warning['is_trigger_eligible'] === true
    && $warning['wear_pct'] === 90.0
    && $warning['days_since_reset'] === 19);

$critical = $evaluator->evaluate($rule, $baseState(['exactCyclesSinceReset' => 100]), $now);
$assertStage($critical, WearAlertStage::CRITICAL_100, '100 ciclos disparan CRITICAL_100');
$over = $evaluator->evaluate($rule, $baseState(['exactCyclesSinceReset' => 110]), $now);
$assert('El porcentaje puede superar el 100 %', $over['wear_pct'] === 110.0
    && $over['stage'] === WearAlertStage::CRITICAL_100);

$customRule = $baseRule(['cycleLimit' => 200, 'warningThresholdPct' => 75, 'maxIntervalDays' => null]);
$customBelow = $evaluator->evaluate($customRule, $baseState(['exactCyclesSinceReset' => 149]), $now);
$customAt = $evaluator->evaluate($customRule, $baseState(['exactCyclesSinceReset' => 150]), $now);
$assert('El umbral respeta un porcentaje distinto del 90 %', $customBelow['warning_cycles'] === 150
    && $customBelow['stage'] === WearAlertStage::OK
    && $customAt['stage'] === WearAlertStage::WARNING_90);

$calendarRule = $baseRule(['maxIntervalDays' => 10]);
$calendar = $evaluator->evaluate($calendarRule, $baseState(), $now);
$assertStage($calendar, WearAlertStage::CALENDAR_DUE, 'El techo temporal vence aunque los ciclos sean cero');
$assert('CALENDAR_DUE es elegible y expone los días transcurridos', $calendar['calendar_due'] === true
    && $calendar['days_since_reset'] === 19
    && $calendar['is_trigger_eligible'] === true);

$calendarNoSource = $evaluator->evaluate($calendarRule, $baseState([
    'hasExactCycleSource' => false,
    'exactCyclesSinceReset' => 0,
    'lastExactReadingId' => null,
    'lastExactReadingAt' => null,
    'lastReadingId' => null,
    'lastReadingAt' => null,
]), $now);
$assertStage($calendarNoSource, WearAlertStage::CALENDAR_DUE, 'El calendario vence incluso sin fuente de ciclos');
$criticalOverCalendar = $evaluator->evaluate($calendarRule, $baseState(['exactCyclesSinceReset' => 100]), $now);
$assertStage($criticalOverCalendar, WearAlertStage::CRITICAL_100, 'CRITICAL_100 tiene precedencia sobre CALENDAR_DUE');

$noSource = $evaluator->evaluate($rule, $baseState([
    'hasExactCycleSource' => false,
    'exactCyclesSinceReset' => 0,
    'lastExactReadingId' => null,
    'lastExactReadingAt' => null,
    'lastReadingId' => null,
    'lastReadingAt' => null,
]), $now);
$assertStage($noSource, WearAlertStage::NO_CYCLE_SOURCE, 'Sin fuente exacta ni provisional queda NO_CYCLE_SOURCE');
$assert('NO_CYCLE_SOURCE no dispara orden', $noSource['is_trigger_eligible'] === false);

$provisional = $evaluator->evaluate($rule, $baseState([
    'hasExactCycleSource' => false,
    'exactCyclesSinceReset' => 0,
    'provisionalEstimatedCycles' => 10,
    'lastExactReadingId' => null,
    'lastExactReadingAt' => null,
]), $now);
$assert('El tramo provisional evita NO_CYCLE_SOURCE', $provisional['stage'] === WearAlertStage::OK
    && $provisional['effective_cycles'] === 10);

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 5. Anti-bucle: etapas diferidas (Q3=A, QA-4) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$deferredBase = [
    'deferredAtStage' => WearAlertStage::WARNING_90,
    'deferredAt' => '2026-11-20T10:00:00+00:00',
    'deferredReason' => 'Componente diferido hasta alcanzar el 100 % de desgaste.',
    'deferredOrderId' => 900,
];

$wait = $evaluator->evaluate($rule, $baseState(['exactCyclesSinceReset' => 95] + $deferredBase), $now);
$assertStage($wait, WearAlertStage::DEFERRED_WAIT_100, 'WARNING_90 diferido espera al 100 %');
$assert('DEFERRED_WAIT_100 no vuelve a disparar', $wait['is_trigger_eligible'] === false
    && $wait['deferred_at_stage'] === WearAlertStage::WARNING_90);

$deferredAt100 = $evaluator->evaluate($rule, $baseState(['exactCyclesSinceReset' => 100] + $deferredBase), $now);
$assertStage($deferredAt100, WearAlertStage::CRITICAL_100, 'Al alcanzar el 100 % el diferido vuelve a ser elegible');

$deferredCalendar = $evaluator->evaluate(
    $baseRule(['maxIntervalDays' => 10]),
    $baseState(['exactCyclesSinceReset' => 95] + $deferredBase),
    $now
);
$assertStage($deferredCalendar, WearAlertStage::CALENDAR_DUE, 'El calendario vencido rompe la espera del 90 %');

$manualFromCritical = $evaluator->evaluate(
    $rule,
    $baseState(['exactCyclesSinceReset' => 95, 'deferredAtStage' => WearAlertStage::CRITICAL_100] + $deferredBase),
    $now
);
$assertStage($manualFromCritical, WearAlertStage::DEFERRED_MANUAL_ONLY, 'CRITICAL_100 diferido pasa a gestión manual');
$assert('DEFERRED_MANUAL_ONLY nunca auto-dispara', $manualFromCritical['is_trigger_eligible'] === false);

$manualFromCalendar = $evaluator->evaluate(
    $rule,
    $baseState(['exactCyclesSinceReset' => 10, 'deferredAtStage' => WearAlertStage::CALENDAR_DUE] + $deferredBase),
    $now
);
$assertStage($manualFromCalendar, WearAlertStage::DEFERRED_MANUAL_ONLY, 'CALENDAR_DUE diferido pasa a gestión manual');

$beforeReset = $evaluator->evaluate(
    $baseRule(['maxIntervalDays' => null]),
    $baseState(['exactCyclesSinceReset' => 0]),
    new DateTimeImmutable('2026-10-31T12:00:00+00:00')
);
$assert('Un reloj anterior al reseteo no produce días negativos', $beforeReset['days_since_reset'] === 0
    && $beforeReset['calendar_due'] === false);

$expectFailure(static fn (): array => $evaluator->evaluate(
    $baseRule(['id' => 99]),
    $baseState(),
    $now
), 'rule_id', 'Un estado de otra regla no se evalúa');

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 6. Integración pura: lectura → absorción → etapa ---\n";
// ─────────────────────────────────────────────────────────────────────────

$prior = $baseReading(['id' => 100, 'counterValue' => 100, 'capturedAt' => '2026-11-10T09:00:00+00:00']);
$delta = $calculator->calculateExactDelta(
    UsageReadingSource::MANUAL_TECHNICIAN,
    195,
    '2026-11-20T09:00:00+00:00',
    [$prior]
);
$initialState = $baseState([
    'exactCyclesSinceReset' => 0,
    'provisionalEstimatedCycles' => 20,
    'lastExactReadingAt' => '2026-11-10T09:00:00+00:00',
]);
$applied = $calculator->consolidateExactReading(
    $initialState,
    (int)$delta['delta_cycles'],
    502,
    '2026-11-20T09:00:00+00:00'
);
$stage = $evaluator->evaluate($rule, $applied, $now);
$assert('La lectura exacta absorbe el provisional y cruza el umbral sin doble conteo', $applied->getEffectiveCycles() === 95
    && $applied->getProvisionalEstimatedCycles() === 0
    && $stage['stage'] === WearAlertStage::WARNING_90);

echo "\n======================================================================\n";
printf(" RESULTADO: %d aserciones · %d fallos\n", $assertions, $failures);
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
