<?php

declare(strict_types=1);

/**
 * UsageWearDomainModelsTest · T-UWM-03
 *
 * Certifica la capa de dominio pura del Módulo 40 sin base de datos ni servicios:
 * los seis enumerados #56–#61, las invariantes de las cuatro entidades inmutables,
 * la anulación lógica `withVoid()` y las proyecciones cerradas por rol del Art. V.4.
 *
 * QUÉ SE MIDE, Y POR QUÉ ASÍ
 *
 *   1. **Espejo exacto del motor.** Los `values()` de cada enumerado reproducen el
 *      orden y los valores de `036_usage_based_preventive_maintenance.sql`; una
 *      divergencia aquí se convierte en una fila rechazada o en un filtro vacío.
 *
 *   2. **Invariantes que muerden antes de la base.** Normalización de modelo
 *      idéntica a M28, patrón de componente, cotas de ciclos y umbrales, coherencia
 *      de deltas, motivo real de anulación/diferimiento (20..500 caracteres y al
 *      menos 3 bloques alfanuméricos), deriva de fechas y transición única
 *      `ACTIVE` → `VOIDED` solo en lecturas `MANUAL_*` (QA-2, Art. V.1).
 *
 *   3. **Mínimo privilegio.** `toArray()`/`jsonSerialize()` nunca son la vista
 *      financiera: el Técnico y el Reponedor jamás reciben `reference_cost`, y el
 *      Reponedor no ve reglas, estados de desgaste ni ítems de orden. Coordinación
 *      exige una llamada explícita a `toCoordinatorArray()`.
 *
 * Uso:
 *   php tests/unit/UsageWearDomainModelsTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';

use VendGuard\Core\Domain\Enum\UsageReadingDeltaSource;
use VendGuard\Core\Domain\Enum\UsageReadingSource;
use VendGuard\Core\Domain\Enum\UsageReadingStatus;
use VendGuard\Core\Domain\Enum\UsageWearItemOutcome;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Enum\WearResetSource;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Exception\UsageWearForbiddenException;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineUsageReading;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Model\PreventiveOrderWearItem;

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

$hasKey = static fn (array $projection, string $key): bool => array_key_exists($key, $projection);

$baseRule = static fn (array $overrides = []): MachineWearComponentRule => new MachineWearComponentRule(...($overrides + [
    'id' => 11,
    'machineModel' => '  Necta   Korinto ',
    'componentCode' => ' brew_unit ',
    'componentName' => 'Unidad de infusión',
    'cycleLimit' => 100,
    'warningThresholdPct' => 90,
    'maxIntervalDays' => 180,
    'sparePartId' => 44,
    'notes' => 'Cambio preventivo por desgaste.',
    'isActive' => true,
    'createdBy' => 7,
    'updatedBy' => 8,
    'createdAt' => '2026-11-01T08:00:00+00:00',
    'updatedAt' => '2026-11-02T08:00:00+00:00',
    'sparePartReferenceCost' => 31.50,
]));

$baseReading = static fn (array $overrides = []): MachineUsageReading => new MachineUsageReading(...($overrides + [
    'id' => 501,
    'readingCode' => ' usr-2026-1001 ',
    'machineId' => 3,
    'machineCodeSnapshot' => 'MAQ-003',
    'source' => UsageReadingSource::MANUAL_COORDINATOR,
    'counterValue' => 1500,
    'deltaCycles' => 500,
    'deltaSource' => UsageReadingDeltaSource::PREVIOUS_READING,
    'capturedAt' => '2026-11-20T09:00:00+00:00',
    'status' => UsageReadingStatus::ACTIVE,
    'previousReadingId' => 450,
    'recordedBy' => 7,
    'recordedByRoleSnapshot' => 'COORDINATOR',
    'recordedByNameSnapshot' => 'Coordinación de Pruebas',
    'notes' => 'Lectura de ajuste.',
    'createdAt' => '2026-11-20T09:01:00+00:00',
]));

$baseState = static fn (array $overrides = []): MachineComponentWearState => new MachineComponentWearState(...($overrides + [
    'id' => 71,
    'machineId' => 3,
    'ruleId' => 11,
    'lastResetAt' => '2026-11-01T08:00:00+00:00',
    'exactCyclesSinceReset' => 500,
    'provisionalEstimatedCycles' => 25,
    'hasExactCycleSource' => true,
    'lastExactReadingId' => 501,
    'lastExactReadingAt' => '2026-11-20T09:00:00+00:00',
    'lastReadingId' => 501,
    'lastReadingAt' => '2026-11-20T09:00:00+00:00',
    'lastResetSource' => WearResetSource::INITIAL_BASELINE,
    'createdAt' => '2026-11-01T08:00:00+00:00',
    'updatedAt' => '2026-11-20T09:00:00+00:00',
]));

$baseItem = static fn (array $overrides = []): PreventiveOrderWearItem => new PreventiveOrderWearItem(...($overrides + [
    'id' => 81,
    'preventiveOrderId' => 900,
    'machineWearStateId' => 71,
    'ruleId' => 11,
    'componentCodeSnapshot' => 'BREW_UNIT',
    'componentNameSnapshot' => 'Unidad de infusión',
    'cycleLimitSnapshot' => 100,
    'warningThresholdPctSnapshot' => 90,
    'cyclesAtTrigger' => 90,
    'daysSinceResetAtTrigger' => 45,
    'triggerStage' => WearAlertStage::WARNING_90,
    'outcome' => UsageWearItemOutcome::PENDING,
    'sparePartIdSnapshot' => 44,
    'sparePartCodeSnapshot' => 'SP-BREW-01',
    'sparePartNameSnapshot' => 'Kit de infusión',
    'maxIntervalDaysSnapshot' => 180,
    'createdAt' => '2026-11-20T10:00:00+00:00',
    'updatedAt' => '2026-11-20T10:00:00+00:00',
    'sparePartReferenceCost' => 31.50,
]));

echo "======================================================================\n";
echo " VENDGUARD · T-UWM-03 · Dominio inmutable del desgaste preventivo\n";
echo "======================================================================\n";

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 1. Enumerados #56–#61 (espejo exacto del motor) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$assert('usage_reading_source conserva el orden del enum SQL', UsageReadingSource::values() === [
    'DEX_AUDIT',
    'MANUAL_RESTOCKER',
    'MANUAL_TECHNICIAN',
    'MANUAL_COORDINATOR',
    'RESTOCK_ESTIMATED',
]);
$assert('usage_reading_delta_source conserva el orden del enum SQL', UsageReadingDeltaSource::values() === [
    'INITIAL_BASELINE',
    'PREVIOUS_READING',
    'RESET_FALLBACK',
    'ESTIMATED_UNITS',
    'OUT_OF_ORDER_IGNORED',
    'UNAVAILABLE',
]);
$assert('wear_alert_stage conserva el orden del enum SQL', WearAlertStage::values() === [
    'OK',
    'WARNING_90',
    'CRITICAL_100',
    'CALENDAR_DUE',
    'DEFERRED_WAIT_100',
    'DEFERRED_MANUAL_ONLY',
    'NO_CYCLE_SOURCE',
]);
$assert('usage_wear_item_outcome conserva el orden del enum SQL', UsageWearItemOutcome::values() === [
    'PENDING',
    'SERVICED_OR_REPLACED',
    'DEFERRED',
    'RESOLVED_EXTERNALLY',
]);
$assert('wear_reset_source conserva el orden del enum SQL', WearResetSource::values() === [
    'USAGE_WEAR_ORDER',
    'COORDINATOR_MANUAL_RESET',
    'INITIAL_BASELINE',
]);
$assert('usage_reading_status conserva el orden del enum SQL', UsageReadingStatus::values() === ['ACTIVE', 'VOIDED']);

$assert('DEX_AUDIT es la fuente exacta automática', UsageReadingSource::DEX_AUDIT->isDexAudit()
    && UsageReadingSource::DEX_AUDIT->isExact()
    && !UsageReadingSource::DEX_AUDIT->isManual()
    && !UsageReadingSource::DEX_AUDIT->isEstimated());
$assert('Las tres puertas manuales son manuales y exactas', UsageReadingSource::MANUAL_RESTOCKER->isManual()
    && UsageReadingSource::MANUAL_TECHNICIAN->isManual()
    && UsageReadingSource::MANUAL_COORDINATOR->isManual()
    && UsageReadingSource::MANUAL_TECHNICIAN->isExact());
$assert('RESTOCK_ESTIMATED es la única fuente estimada y no exacta', UsageReadingSource::RESTOCK_ESTIMATED->isEstimated()
    && !UsageReadingSource::RESTOCK_ESTIMATED->isExact()
    && !UsageReadingSource::RESTOCK_ESTIMATED->isManual());
$assert('fromString normaliza espacios y mayúsculas', UsageReadingSource::fromString(' manual_restocker ') === UsageReadingSource::MANUAL_RESTOCKER);
$assert('isValid rechaza una fuente fuera del enum', !UsageReadingSource::isValid('IOT_TELEMETRY'));
$assert('UNAVAILABLE es el único delta no calculable', UsageReadingDeltaSource::UNAVAILABLE->isUnavailable()
    && UsageReadingDeltaSource::RESET_FALLBACK->isUnavailable() === false);
$assert('ESTIMATED_UNITS y OUT_OF_ORDER_IGNORED tienen predicados propios', UsageReadingDeltaSource::ESTIMATED_UNITS->isEstimated()
    && UsageReadingDeltaSource::OUT_OF_ORDER_IGNORED->isOutOfOrder());
$assert('WARNING_90, CRITICAL_100 y CALENDAR_DUE son alertas que disparan', WearAlertStage::WARNING_90->isAlert()
    && WearAlertStage::CRITICAL_100->isAlert()
    && WearAlertStage::CALENDAR_DUE->isAlert()
    && WearAlertStage::WARNING_90->canTriggerOrder()
    && WearAlertStage::CRITICAL_100->canTriggerOrder()
    && WearAlertStage::CALENDAR_DUE->canTriggerOrder());
$assert('OK, NO_CYCLE_SOURCE y los diferidos no disparan orden', !WearAlertStage::OK->canTriggerOrder()
    && !WearAlertStage::NO_CYCLE_SOURCE->canTriggerOrder()
    && WearAlertStage::DEFERRED_WAIT_100->isDeferred()
    && WearAlertStage::DEFERRED_MANUAL_ONLY->isDeferred()
    && !WearAlertStage::DEFERRED_MANUAL_ONLY->canTriggerOrder());
$assert('DEFERRED y RESOLVED_EXTERNALLY exigen motivo real', UsageWearItemOutcome::DEFERRED->requiresReason()
    && UsageWearItemOutcome::RESOLVED_EXTERNALLY->requiresReason()
    && !UsageWearItemOutcome::SERVICED_OR_REPLACED->requiresReason());
$assert('PENDING es el único ítem abierto', UsageWearItemOutcome::PENDING->isPending()
    && !UsageWearItemOutcome::PENDING->isClosed()
    && UsageWearItemOutcome::SERVICED_OR_REPLACED->isClosed());
$assert('INITIAL_BASELINE y COORDINATOR_MANUAL_RESET se distinguen', WearResetSource::INITIAL_BASELINE->isInitial()
    && !WearResetSource::INITIAL_BASELINE->isCoordinatorManual()
    && WearResetSource::COORDINATOR_MANUAL_RESET->isCoordinatorManual());
$assert('El estado de lectura solo transita ACTIVE → VOIDED', UsageReadingStatus::ACTIVE->canTransitionTo(UsageReadingStatus::VOIDED)
    && !UsageReadingStatus::VOIDED->canTransitionTo(UsageReadingStatus::ACTIVE)
    && !UsageReadingStatus::ACTIVE->canTransitionTo(UsageReadingStatus::ACTIVE));
$assert('fromString rechaza un estado desconocido', (static function (): bool {
    try {
        UsageReadingStatus::fromString('DELETED');
        return false;
    } catch (InvalidArgumentException) {
        return true;
    }
})());

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 2. MachineWearComponentRule (normalización M28 y mínimos privilegios) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$rule = $baseRule();
$assert('El modelo se recorta y colapsa espacios sin tocar mayúsculas', $rule->getMachineModel() === 'Necta Korinto');
$assert('machine_model_key es la clave M28 en minúsculas', $rule->getMachineModelKey() === 'necta korinto');
$assert('El componente se normaliza a mayúsculas', $rule->getComponentCode() === 'BREW_UNIT');
$assert('El umbral de aviso se calcula con techo entero', $rule->getWarningCycleThreshold() === 90);
$assert('un límite de 101 al 90 % exige 91 ciclos', $baseRule(['cycleLimit' => 101])->getWarningCycleThreshold() === 91);
$assert('matchesMachineModel compara por la clave normalizada', $rule->matchesMachineModel('necta   KORINTO'));
$assert('La regla está activa y no obsoleta', $rule->isActive() && !$rule->isObsolete());

$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['cycleLimit' => 0]), 'cycle_limit', 'cycle_limit = 0 se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['cycleLimit' => 1_000_000_000]), 'cycle_limit', 'cycle_limit fuera de cota se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['warningThresholdPct' => 49]), 'warning_threshold_pct', 'warning_threshold_pct < 50 se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['warningThresholdPct' => 100]), 'warning_threshold_pct', 'warning_threshold_pct = 100 se rechaza (la alerta es 50..99)');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['maxIntervalDays' => 0]), 'max_interval_days', 'max_interval_days = 0 se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['maxIntervalDays' => 1826]), 'max_interval_days', 'max_interval_days > 1825 se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['componentCode' => 'AB']), 'component_code', 'component_code demasiado corto se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['componentCode' => 'BREW-UNIT']), 'component_code', 'component_code con guion se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['machineModel' => '   ']), 'machine_model', 'Un modelo vacío se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['notes' => str_repeat('x', 501)]), 'notes', 'notes > 500 se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['sparePartId' => 0]), 'spare_part_id', 'spare_part_id no positivo se rechaza');
$expectFailure(static fn (): MachineWearComponentRule => $baseRule(['sparePartReferenceCost' => -0.01]), 'reference_cost', 'Un coste negativo se rechaza');

$inactive = $rule->deactivate('2026-11-25T10:00:00+00:00', 8);
$assert('deactivate devuelve una copia sin mutar el original', $rule->isActive() && !$inactive->isActive());
$assert('La baja lógica fija deleted_at y updated_by', $inactive->getDeletedAt() === '2026-11-25T10:00:00+00:00'
    && $inactive->getUpdatedBy() === 8
    && $inactive->isObsolete());
$reactivated = $inactive->activate(9);
$assert('activate limpia deleted_at conservando el resto', $reactivated->isActive()
    && $reactivated->getDeletedAt() === null
    && $reactivated->getUpdatedBy() === 9);
$assert('withId devuelve una copia con identificador', $rule->withId(99)->getId() === 99 && $rule->getId() === 11);

$ruleCoordinator = $rule->toCoordinatorArray();
$ruleTechnician = $rule->toTechnicianArray();
$assert('Coordinación recibe el coste de referencia del repuesto', $ruleCoordinator['spare_part_reference_cost'] === 31.5
    && $ruleCoordinator['warning_cycle_threshold'] === 90
    && $ruleCoordinator['machine_model_key'] === 'necta korinto');
$assert('El Técnico recibe datos operativos pero ningún coste', $hasKey($ruleTechnician, 'component_name')
    && $hasKey($ruleTechnician, 'warning_cycle_threshold')
    && !$hasKey($ruleTechnician, 'spare_part_reference_cost')
    && !$hasKey($ruleTechnician, 'notes')
    && !$hasKey($ruleTechnician, 'created_by'));
$assert('El Reponedor no recibe reglas administrativas', $rule->toRestockerArray() === []);
$assert('toArray y jsonSerialize de regla son mínimo privilegio (cero exposición)', $rule->toArray() === []
    && $rule->jsonSerialize() === []);
$assert('Ninguna proyección de regla contiene reference_cost salvo Coordinación', !$hasKey($ruleTechnician, 'reference_cost')
    && !$hasKey($rule->toArray(), 'reference_cost'));

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 3. MachineUsageReading (libro mayor y anulación QA-2) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$reading = $baseReading();
$assert('El código de lectura se normaliza al formato USR-AAAA-NNNN', $reading->getReadingCode() === 'USR-2026-1001');
$assert('Una lectura manual exacta está ACTIVA y ligada a su predecesora', $reading->isActive()
    && !$reading->isVoided()
    && $reading->isManual()
    && !$reading->isEstimated()
    && $reading->getPreviousReadingId() === 450);
$assert('withId no muta la lectura original', $reading->withId(777)->getId() === 777 && $reading->getId() === 501);

$dexUnavailable = $baseReading([
    'source' => UsageReadingSource::DEX_AUDIT,
    'status' => UsageReadingStatus::ACTIVE,
    'counterValue' => 120,
    'deltaCycles' => 0,
    'deltaSource' => UsageReadingDeltaSource::UNAVAILABLE,
    'previousReadingId' => 450,
    'isCounterReset' => true,
    'dexAuditId' => 61,
    'recordedBy' => null,
    'recordedByRoleSnapshot' => null,
    'recordedByNameSnapshot' => null,
    'notes' => null,
]);
$assert('Un .dex con retroceso sin VA104 queda UNAVAILABLE con delta 0', $dexUnavailable->getDeltaSource() === UsageReadingDeltaSource::UNAVAILABLE
    && $dexUnavailable->getDeltaCycles() === 0
    && $dexUnavailable->getCounterValue() === 120
    && $dexUnavailable->isCounterReset());

$fallback = $baseReading([
    'deltaSource' => UsageReadingDeltaSource::RESET_FALLBACK,
    'isCounterReset' => true,
    'counterResetNotes' => 'Retroceso detectado y contador reanclado manualmente.',
    'counterValue' => 40,
    'deltaCycles' => 40,
]);
$assert('RESET_FALLBACK manual exige motivo real y reancla el contador', $fallback->getDeltaSource() === UsageReadingDeltaSource::RESET_FALLBACK
    && $fallback->isCounterReset()
    && $fallback->getCounterResetNotes() !== null);

$voided = $reading->withVoid(
    '  Lectura tecleada al alza por error de dedo.  ',
    7,
    'Coordinación de Pruebas',
    '2026-11-20T10:00:00+00:00'
);
$assert('withVoid devuelve una copia VOIDED y conserva el original ACTIVO', $voided->isVoided()
    && $voided->getStatus() === UsageReadingStatus::VOIDED
    && $reading->isActive());
$assert('La anulación normaliza el motivo y congela autor y fecha', $voided->getVoidReason() === 'Lectura tecleada al alza por error de dedo.'
    && $voided->getVoidedBy() === 7
    && $voided->getVoidedByNameSnapshot() === 'Coordinación de Pruebas'
    && $voided->getVoidedAt() === '2026-11-20T10:00:00+00:00');
$assert('Una lectura anulada no puede volver a anularse', (static function () use ($voided): bool {
    try {
        $voided->withVoid('Otro motivo suficientemente largo para pasar.', 7, 'Coordinación', '2026-11-21T10:00:00+00:00');
        return false;
    } catch (DomainException) {
        return true;
    }
})());

$expectFailure(static fn (): MachineUsageReading => $baseReading([
    'source' => UsageReadingSource::DEX_AUDIT,
    'dexAuditId' => 61,
    'status' => UsageReadingStatus::VOIDED,
    'voidReason' => 'Motivo de anulación válido y suficientemente largo.',
    'voidedBy' => 7,
    'voidedByNameSnapshot' => 'Coordinación de Pruebas',
    'voidedAt' => '2026-11-20T10:00:00+00:00',
]), 'MANUAL_*', 'Una lectura .dex no puede nacer VOIDED');
$expectFailure(static fn (): MachineUsageReading => $baseReading([
    'status' => UsageReadingStatus::ACTIVE,
    'voidReason' => 'Residuo de anulación que no debería existir.',
    'voidedBy' => 7,
]), 'ACTIVE', 'Una lectura ACTIVE con residuos de anulación se rechaza');
$hydratedVoid = $baseReading([
    'status' => UsageReadingStatus::VOIDED,
    'voidReason' => 'Motivo válido de más de veinte caracteres.',
    'voidedBy' => 7,
    'voidedByNameSnapshot' => 'Coordinación de Pruebas',
    'voidedAt' => '2026-11-20T10:00:00+00:00',
]);
$assert('La hidratación de una lectura manual VOIDED conserva la auditoría', $hydratedVoid->isVoided()
    && $hydratedVoid->getVoidedBy() === 7);
$expectFailure(static fn (): MachineUsageReading => $reading->withVoid(
    'Motivo de anulación válido y suficientemente largo.',
    7,
    '   ',
    '2026-11-20T10:00:00+00:00'
), 'nombre', 'La anulación exige nombre congelado del anulador');
$expectFailure(static fn (): MachineUsageReading => $reading->withVoid(
    'Motivo de anulación válido y suficientemente largo.',
    7,
    'Coordinación de Pruebas',
    '2026-11-19T10:00:00+00:00'
), 'anterior', 'La anulación no puede ser anterior a la captura');
$expectFailure(static fn (): MachineUsageReading => $baseReading([
    'deltaSource' => UsageReadingDeltaSource::OUT_OF_ORDER_IGNORED,
    'outOfOrder' => false,
    'deltaCycles' => 0,
]), 'out_of_order', 'OUT_OF_ORDER_IGNORED exige out_of_order = TRUE');
$expectFailure(static fn (): MachineUsageReading => $baseReading([
    'deltaSource' => UsageReadingDeltaSource::INITIAL_BASELINE,
    'previousReadingId' => 450,
    'deltaCycles' => 0,
]), 'INITIAL_BASELINE', 'INITIAL_BASELINE no admite predecesora');
$expectFailure(static fn (): MachineUsageReading => $baseReading([
    'deltaSource' => UsageReadingDeltaSource::RESET_FALLBACK,
    'isCounterReset' => true,
    'counterResetNotes' => 'corto',
]), 'counter_reset_notes', 'RESET_FALLBACK manual exige motivo Art. V.1');
$expectFailure(static fn (): MachineUsageReading => $baseReading([
    'source' => UsageReadingSource::DEX_AUDIT,
    'dexAuditId' => null,
]), 'dex_audit_id', 'DEX_AUDIT exige el volcado que lo origina');
$expectFailure(static fn (): MachineUsageReading => $baseReading([
    'source' => UsageReadingSource::RESTOCK_ESTIMATED,
    'deltaSource' => UsageReadingDeltaSource::ESTIMATED_UNITS,
    'isEstimated' => false,
    'restockVisitId' => 90,
    'counterValue' => null,
]), 'RESTOCK_ESTIMATED', 'RESTOCK_ESTIMATED exige is_estimated = TRUE');
$expectFailure(static fn (): MachineUsageReading => $baseReading([
    'source' => UsageReadingSource::RESTOCK_ESTIMATED,
    'deltaSource' => UsageReadingDeltaSource::ESTIMATED_UNITS,
    'isEstimated' => true,
    'restockVisitId' => null,
    'counterValue' => null,
]), 'restock_visit_id', 'ESTIMATED_UNITS exige la visita M34');
$expectFailure(static fn (): MachineUsageReading => $baseReading([
    'source' => UsageReadingSource::MANUAL_RESTOCKER,
    'counterValue' => null,
    'deltaSource' => UsageReadingDeltaSource::INITIAL_BASELINE,
    'previousReadingId' => null,
    'deltaCycles' => 0,
]), 'counter_value', 'Una lectura no estimada exige counter_value');
$expectFailure(static fn (): MachineUsageReading => $baseReading(['clientMutationId' => 'short']), 'client_mutation_id', 'client_mutation_id fuera de formato se rechaza');
$expectFailure(static fn (): MachineUsageReading => $baseReading(['readingCode' => 'USR-26-1']), 'reading_code', 'reading_code fuera de formato se rechaza');

$readingCoordinator = $voided->toCoordinatorArray();
$readingTechnician = $voided->toTechnicianArray();
$readingRestocker = $voided->toRestockerArray();
$assert('Coordinación recibe la auditoría completa de la anulación', $readingCoordinator['status'] === 'VOIDED'
    && $readingCoordinator['void_reason'] === 'Lectura tecleada al alza por error de dedo.'
    && $readingCoordinator['voided_by'] === 7
    && $readingCoordinator['delta_source_label'] !== '');
$assert('El Técnico ve la lectura operativa sin auditoría de anulación', $hasKey($readingTechnician, 'delta_cycles')
    && $hasKey($readingTechnician, 'counter_value')
    && !$hasKey($readingTechnician, 'void_reason')
    && !$hasKey($readingTechnician, 'voided_by')
    && !$hasKey($readingTechnician, 'client_mutation_id'));
$assert('El Reponedor solo ve el último contador en unidades, sin delta ni auditoría', $hasKey($readingRestocker, 'counter_value')
    && !$hasKey($readingRestocker, 'delta_cycles')
    && !$hasKey($readingRestocker, 'delta_source')
    && !$hasKey($readingRestocker, 'void_reason')
    && !$hasKey($readingRestocker, 'recorded_by_role_snapshot'));
$assert('toArray y jsonSerialize de lectura son la vista de mínimo privilegio', $reading->toArray() === $reading->toRestockerArray()
    && $reading->jsonSerialize() === $reading->toRestockerArray());
$assert('La lectura no expone ningún coste en ninguna proyección', !$hasKey($readingCoordinator, 'reference_cost')
    && !$hasKey($readingTechnician, 'reference_cost')
    && !$hasKey($readingRestocker, 'reference_cost'));

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 4. MachineComponentWearState (ciclos, reseteo y diferimiento) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$state = $baseState();
$assert('Los ciclos efectivos suman exactos y provisionales sin doble conteo', $state->getEffectiveCycles() === 525);
$assert('El estado inicial no está diferido', !$state->isDeferred());

$manualReset = $baseState([
    'lastResetSource' => WearResetSource::COORDINATOR_MANUAL_RESET,
    'lastResetBy' => 7,
    'lastResetReason' => 'Reseteo manual auditado tras sustituir el componente.',
    'lastResetOrderId' => null,
]);
$assert('Un reseteo manual de Coordinación exige motivo real y autor', $manualReset->getLastResetSource() === WearResetSource::COORDINATOR_MANUAL_RESET
    && $manualReset->getLastResetBy() === 7);
$orderReset = $baseState([
    'lastResetSource' => WearResetSource::USAGE_WEAR_ORDER,
    'lastResetBy' => 9,
    'lastResetReason' => 'Cierre de la orden de desgaste con componente sustituido.',
    'lastResetOrderId' => 900,
]);
$assert('Un reseteo por orden exige la orden de desgaste', $orderReset->getLastResetOrderId() === 900);

$deferred = $baseState([
    'deferredAtStage' => WearAlertStage::DEFERRED_WAIT_100,
    'deferredAt' => '2026-11-20T10:00:00+00:00',
    'deferredReason' => 'Componente diferido hasta alcanzar el 100 % de desgaste.',
    'deferredOrderId' => 900,
]);
$assert('El diferimiento conserva etapa, fecha y motivo', $deferred->isDeferred()
    && $deferred->getDeferredAtStage() === WearAlertStage::DEFERRED_WAIT_100
    && $deferred->getDeferredOrderId() === 900);

$expectFailure(static fn (): MachineComponentWearState => $baseState(['hasExactCycleSource' => true, 'lastExactReadingId' => null]), 'last_exact_reading', 'has_exact_cycle_source exige lectura exacta');
$expectFailure(static fn (): MachineComponentWearState => $baseState(['hasExactCycleSource' => false, 'exactCyclesSinceReset' => 10, 'lastExactReadingId' => null, 'lastExactReadingAt' => null]), 'has_exact_cycle_source', 'Sin fuente exacta no puede haber ciclos exactos');
$expectFailure(static fn (): MachineComponentWearState => $baseState(['lastResetSource' => WearResetSource::COORDINATOR_MANUAL_RESET, 'lastResetBy' => null]), 'last_reset_by', 'Reseteo manual sin autor se rechaza');
$expectFailure(static fn (): MachineComponentWearState => $baseState(['lastResetSource' => WearResetSource::COORDINATOR_MANUAL_RESET, 'lastResetBy' => 7, 'lastResetReason' => 'corto']), 'last_reset_reason', 'Reseteo manual con motivo corto se rechaza');
$expectFailure(static fn (): MachineComponentWearState => $baseState(['lastResetSource' => WearResetSource::USAGE_WEAR_ORDER, 'lastResetBy' => 9, 'lastResetOrderId' => null]), 'last_reset_order_id', 'Reseteo por orden sin orden se rechaza');
$expectFailure(static fn (): MachineComponentWearState => $baseState(['lastResetSource' => WearResetSource::INITIAL_BASELINE, 'lastResetBy' => 7]), 'INITIAL_BASELINE', 'INITIAL_BASELINE no admite autor de reseteo');
$expectFailure(static fn (): MachineComponentWearState => $baseState(['deferredAtStage' => WearAlertStage::DEFERRED_WAIT_100]), 'deferred', 'Diferimiento sin fecha ni motivo se rechaza');
$expectFailure(static fn (): MachineComponentWearState => $baseState([
    'deferredAtStage' => WearAlertStage::DEFERRED_WAIT_100,
    'deferredAt' => '2026-11-20T10:00:00+00:00',
    'deferredReason' => 'corto',
]), 'deferred_reason', 'Diferimiento con motivo corto se rechaza');
$expectFailure(static fn (): MachineComponentWearState => $baseState(['deferredAtStage' => WearAlertStage::OK]), 'deferred_at_stage', 'OK no es una etapa diferible');

$stateCoordinator = $deferred->toCoordinatorArray();
$stateTechnician = $deferred->toTechnicianArray();
$assert('Coordinación recibe la auditoría del reseteo y del diferimiento', $hasKey($stateCoordinator, 'last_reset_reason')
    && $hasKey($stateCoordinator, 'deferred_reason')
    && $stateCoordinator['effective_cycles'] === 525);
$assert('El Técnico ve ciclos y etapa de diferimiento sin auditoría interna', $stateTechnician['effective_cycles'] === 525
    && $stateTechnician['deferred_at_stage'] === 'DEFERRED_WAIT_100'
    && !$hasKey($stateTechnician, 'last_reset_reason')
    && !$hasKey($stateTechnician, 'last_reset_by')
    && !$hasKey($stateTechnician, 'deferred_reason')
    && !$hasKey($stateTechnician, 'deferred_order_id'));
$assert('El Reponedor no recibe estados de desgaste', $state->toRestockerArray() === []
    && $state->toArray() === []
    && $state->jsonSerialize() === []);

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 5. PreventiveOrderWearItem (snapshots, dictamen e inmutabilidad) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$item = $baseItem();
$assert('El ítem nace PENDING con snapshots de componente y repuesto', $item->getOutcome() === UsageWearItemOutcome::PENDING
    && $item->getComponentCodeSnapshot() === 'BREW_UNIT'
    && $item->getSparePartCodeSnapshot() === 'SP-BREW-01'
    && $item->getCyclesAtCompletion() === null
    && !$item->isResetApplied());
$assert('El repuesto es opcional en el ítem', $baseItem([
    'sparePartIdSnapshot' => null,
    'sparePartCodeSnapshot' => null,
    'sparePartNameSnapshot' => null,
])->getSparePartIdSnapshot() === null);

$closed = $item->withOutcome(
    UsageWearItemOutcome::SERVICED_OR_REPLACED,
    '  Kit de infusión sustituido y purgado según protocolo.  ',
    98,
    true,
    '2026-11-20T12:00:00+00:00'
);
$assert('withOutcome cierra una copia y deja el ítem original PENDING', $item->getOutcome() === UsageWearItemOutcome::PENDING
    && $closed->getOutcome() === UsageWearItemOutcome::SERVICED_OR_REPLACED
    && $closed->getCyclesAtCompletion() === 98
    && $closed->isResetApplied());
$assert('El dictamen normaliza las notas del Técnico', $closed->getTechnicianNotes() === 'Kit de infusión sustituido y purgado según protocolo.'
    && $closed->getCompletedAt() === '2026-11-20T12:00:00+00:00');

$deferredItem = $item->withOutcome(
    UsageWearItemOutcome::DEFERRED,
    'Repuesto no disponible en la furgoneta durante la visita.',
    null,
    false,
    '2026-11-20T12:00:00+00:00'
);
$assert('DEFERRED exige y conserva el motivo real', $deferredItem->getOutcome() === UsageWearItemOutcome::DEFERRED
    && str_contains((string)$deferredItem->getTechnicianNotes(), 'no disponible'));

$resolvedItem = $item->withOutcome(
    UsageWearItemOutcome::RESOLVED_EXTERNALLY,
    'Coordinación reseteó el componente antes del inicio de la orden.',
    null,
    false,
    '2026-11-20T12:00:00+00:00'
);
$assert('RESOLVED_EXTERNALLY se admite sin reset propio', $resolvedItem->getOutcome() === UsageWearItemOutcome::RESOLVED_EXTERNALLY
    && !$resolvedItem->isResetApplied());

$expectFailure(static fn (): PreventiveOrderWearItem => $baseItem(['triggerStage' => WearAlertStage::OK]), 'trigger_stage', 'Un ítem no puede nacer en OK');
$expectFailure(static fn (): PreventiveOrderWearItem => $baseItem(['triggerStage' => WearAlertStage::NO_CYCLE_SOURCE]), 'trigger_stage', 'NO_CYCLE_SOURCE no dispara ítem');
$expectFailure(static fn (): PreventiveOrderWearItem => $baseItem(['componentCodeSnapshot' => 'no-valido']), 'component_code_snapshot', 'El snapshot de componente conserva el patrón');
$expectFailure(static fn (): PreventiveOrderWearItem => $baseItem(['sparePartCodeSnapshot' => 'SP-01', 'sparePartIdSnapshot' => null]), 'spare_part_id_snapshot', 'Un código de repuesto exige id snapshot');
$expectFailure(static fn (): PreventiveOrderWearItem => $baseItem(['warningThresholdPctSnapshot' => 49]), 'warning_threshold_pct_snapshot', 'El snapshot del umbral respeta 50..99');
$expectFailure(static fn (): PreventiveOrderWearItem => $baseItem([
    'outcome' => UsageWearItemOutcome::DEFERRED,
    'completedAt' => '2026-11-20T12:00:00+00:00',
]), 'technician_notes', 'Nacer DEFERRED sin motivo se rechaza');
$expectFailure(static fn (): PreventiveOrderWearItem => $baseItem(['outcome' => UsageWearItemOutcome::PENDING, 'technicianNotes' => 'Nota prematura']), 'PENDING', 'PENDING no admite notas de cierre');
$expectFailure(static fn (): PreventiveOrderWearItem => $baseItem(['outcome' => UsageWearItemOutcome::SERVICED_OR_REPLACED]), 'completed_at', 'Un ítem cerrado exige completed_at');
$expectFailure(static fn (): PreventiveOrderWearItem => $item->withOutcome(
    UsageWearItemOutcome::DEFERRED,
    'corto',
    null,
    false,
    '2026-11-20T12:00:00+00:00'
), 'technician_notes', 'El dictamen diferido exige motivo Art. V.1');
$expectFailure(static fn (): PreventiveOrderWearItem => $closed->withOutcome(
    UsageWearItemOutcome::SERVICED_OR_REPLACED,
    null,
    100,
    false,
    '2026-11-20T13:00:00+00:00'
), 'PENDING', 'Un ítem ya cerrado no se reescribe');
$expectFailure(static fn (): PreventiveOrderWearItem => $item->withOutcome(
    UsageWearItemOutcome::PENDING,
    null,
    null,
    false,
    '2026-11-20T12:00:00+00:00'
), 'PENDING', 'El dictamen no puede volver a PENDING');

$itemTechnician = $closed->toTechnicianArray();
$itemCoordinator = $closed->toCoordinatorArray();
$assert('Coordinación recibe snapshots completos y coste de referencia', $itemCoordinator['spare_part_reference_cost'] === 31.5
    && $itemCoordinator['rule_id'] === 11
    && $itemCoordinator['component_code_snapshot'] === 'BREW_UNIT');
$assert('El Técnico ve el repuesto y su dictamen, pero ningún coste', $itemTechnician['spare_part_name_snapshot'] === 'Kit de infusión'
    && $itemTechnician['outcome'] === 'SERVICED_OR_REPLACED'
    && $itemTechnician['reset_applied'] === true
    && !$hasKey($itemTechnician, 'spare_part_reference_cost')
    && !$hasKey($itemTechnician, 'rule_id')
    && !$hasKey($itemTechnician, 'machine_wear_state_id'));
$assert('El Reponedor no recibe ítems de orden USAGE_WEAR', $item->toRestockerArray() === []);
$assert('toArray y jsonSerialize de ítem son la vista del Técnico sin costes', $item->toArray() === $item->toTechnicianArray()
    && $item->jsonSerialize() === $item->toTechnicianArray()
    && !$hasKey($item->toArray(), 'reference_cost'));

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 6. Excepciones tipadas (422 / 409 / 403) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$validation = UsageWearValidationException::futureCapturedAt('2026-12-01T12:00:00+00:00');
$assert('ValidationException transporta 422 y código canónico', $validation instanceof DomainException
    && $validation->getHttpStatusCode() === 422
    && $validation->getErrorCode() === 'FUTURE_CAPTURED_AT_NOT_ALLOWED'
    && $validation->getField() === 'captured_at'
    && ($validation->getDetails()['captured_at'] ?? null) === '2026-12-01T12:00:00+00:00');

$regression = UsageWearValidationException::counterRegressionRequiresReset(1500, 120);
$assert('La regresión de contador viaja con su código y contexto', $regression->getErrorCode() === 'COUNTER_REGRESSION_REQUIRES_RESET'
    && $regression->getHttpStatusCode() === 422
    && ($regression->getDetails()['previous_counter'] ?? null) === 1500
    && ($regression->getDetails()['counter_value'] ?? null) === 120);

$noAlerts = UsageWearValidationException::noAlertComponentsToTrigger();
$assert('La emisión manual sin alertas devuelve 422 NO_ALERT_COMPONENTS_TO_TRIGGER', $noAlerts->getErrorCode() === 'NO_ALERT_COMPONENTS_TO_TRIGGER'
    && $noAlerts->getHttpStatusCode() === 422);

$invalidPart = UsageWearValidationException::invalidSparePart(999);
$assert('Un repuesto inválido devuelve 422 INVALID_SPARE_PART', $invalidPart->getErrorCode() === 'INVALID_SPARE_PART'
    && ($invalidPart->getDetails()['spare_part_id'] ?? null) === 999);

$duplicate = UsageWearConflictException::duplicateRule('necta korinto', 'BREW_UNIT');
$assert('Una regla duplicada devuelve 409 WEAR_RULE_ALREADY_EXISTS', $duplicate instanceof DomainException
    && $duplicate->getHttpStatusCode() === 409
    && $duplicate->getErrorCode() === 'WEAR_RULE_ALREADY_EXISTS'
    && ($duplicate->getDetails()['machine_model_key'] ?? null) === 'necta korinto');

$sanitary = UsageWearConflictException::sanitaryReadingBlocked(3, 'QUARANTINE');
$assert('La guarda sanitaria del Reponedor devuelve 409 SANITARY_USAGE_READING_BLOCKED', $sanitary->getErrorCode() === 'SANITARY_USAGE_READING_BLOCKED'
    && $sanitary->getHttpStatusCode() === 409
    && ($sanitary->getDetails()['machine_id'] ?? null) === 3);

$inspection = UsageWearConflictException::orderInInspection(900);
$assert('El reseteo sobre orden iniciada devuelve 409 USAGE_WEAR_ORDER_IN_INSPECTION', $inspection->getErrorCode() === 'USAGE_WEAR_ORDER_IN_INSPECTION'
    && ($inspection->getDetails()['preventive_order_id'] ?? null) === 900);

$alreadyVoided = UsageWearConflictException::readingAlreadyVoided(501);
$assert('La doble anulación devuelve 409 USAGE_READING_ALREADY_VOIDED', $alreadyVoided->getErrorCode() === 'USAGE_READING_ALREADY_VOIDED'
    && $alreadyVoided->getHttpStatusCode() === 409);

$coordinatorOnly = UsageWearForbiddenException::coordinatorRequired('TECHNICIAN');
$assert('El rol insuficiente devuelve 403 COORDINATOR_ROLE_REQUIRED', $coordinatorOnly instanceof DomainException
    && $coordinatorOnly->getHttpStatusCode() === 403
    && $coordinatorOnly->getErrorCode() === 'COORDINATOR_ROLE_REQUIRED'
    && ($coordinatorOnly->getDetails()['role'] ?? null) === 'TECHNICIAN');

$outside = UsageWearForbiddenException::machineOutsideRestockerZones(3);
$assert('El perímetro del Reponedor devuelve 403 MACHINE_OUTSIDE_RESTOCKER_ZONES', $outside->getErrorCode() === 'MACHINE_OUTSIDE_RESTOCKER_ZONES'
    && $outside->getHttpStatusCode() === 403
    && ($outside->getDetails()['machine_id'] ?? null) === 3);

echo "\n======================================================================\n";
printf(" RESULTADO: %d aserciones · %d fallos\n", $assertions, $failures);
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
