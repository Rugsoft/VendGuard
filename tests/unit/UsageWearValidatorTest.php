<?php

declare(strict_types=1);

/**
 * UsageWearValidatorTest · T-UWM-05
 *
 * Certifica el validador puro de entrada del Módulo 40 sin base de datos:
 * normalización de modelo idéntica a M28, cotas de las reglas de desgaste,
 * deriva temporal de la captura, motivos reales del Art. V.1, retrocesos del
 * contador, perímetros de Reponedor/Técnico y neutralización de fórmulas CSV.
 *
 * QUÉ SE MIDE, Y POR QUÉ ASÍ
 *
 *   1. **Una sola normalización de modelo.** `machine_model_key` debe coincidir
 *      exactamente con la de M28 para que una regla no se duplique por caja o
 *      espacios y para que el motor encuentre la máquina correcta.
 *
 *   2. **Reloj defendido (QA-2).** Una captura manual admite como máximo cinco
 *      minutos de adelanto; el borde exacto entra y un segundo más se rechaza.
 *      Así un reloj de móvil desajustado no inventa lecturas futuras.
 *
 *   3. **Motivos con contenido real (Art. V.1).** Longitud medida en caracteres
 *      UTF-8 y al menos tres bloques alfanuméricos; los signos sueltos no son un
 *      motivo. El mismo criterio sirve para reseteo, anulación, cancelación,
 *      diferimiento y reseteo manual.
 *
 *   4. **Retrocesos sin cifras inventadas.** Sin lectura previa no hay choque;
 *      un retroceso exige reseteo declarado y motivo; un motivo sin reseteo es
 *      incoherente. El cálculo del delta sigue siendo del motor T-UWM-04.
 *
 *   5. **Primacía sanitaria y mínimo privilegio.** El Reponedor solo captura en
 *      sus zonas y nunca en cuarentena o con avería térmica abierta; el Técnico
 *      queda acotado a su perímetro; Coordinación conserva acceso forense.
 *
 *   6. **CSV sin fórmulas (Art. III.2).** Las celdas que empiezan por `=`, `+`,
 *      `-`, `@`, tabulador o retorno de carro se prefijan con apóstrofo.
 *
 * Uso:
 *   php tests/unit/UsageWearValidatorTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';

use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Exception\UsageWearForbiddenException;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Service\UsageWearValidator;

$assertions = 0;
$failures = 0;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [OK]  ' : '  [FAIL]') . " {$what}" . ($detail !== '' ? " · {$detail}" : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

$expectException = static function (
    callable $operation,
    string $exceptionClass,
    int $httpStatus,
    string $errorCode,
    string $what,
    ?string $expectedField = null
) use ($assert): void {
    try {
        $operation();
        $assert($what, false, 'no se lanzó ninguna excepción');
    } catch (Throwable $exception) {
        $ok = $exception instanceof $exceptionClass
            && $exception->getHttpStatusCode() === $httpStatus
            && $exception->getErrorCode() === $errorCode;
        if ($ok && $expectedField !== null) {
            $ok = $exception->getField() === $expectedField;
        }
        $assert($what, $ok, $ok ? '' : sprintf(
            'se esperaba %s %d/%s%s y llegó %s %d/%s/%s',
            $exceptionClass,
            $httpStatus,
            $errorCode,
            $expectedField === null ? '' : '/' . $expectedField,
            $exception::class,
            method_exists($exception, 'getHttpStatusCode') ? $exception->getHttpStatusCode() : 0,
            method_exists($exception, 'getErrorCode') ? $exception->getErrorCode() : '-',
            method_exists($exception, 'getField') ? (string)$exception->getField() : '-'
        ));
    }
};

$ruleInput = static fn (array $overrides = []): array => $overrides + [
    'machine_model' => '  Necta   Korinto ',
    'component_code' => ' brew_unit ',
    'component_name' => 'Unidad de infusión',
    'cycle_limit' => 12000,
    'warning_threshold_pct' => 90,
    'max_interval_days' => 180,
    'spare_part_id' => 44,
    'notes' => 'Cambio preventivo según catálogo del fabricante.',
];

$validator = new UsageWearValidator();
$now = new DateTimeImmutable('2026-11-20T12:00:00+00:00');

echo "======================================================================\n";
echo " VENDGUARD · T-UWM-05 · Validador de reglas, lecturas y CSV\n";
echo "======================================================================\n";

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 1. Normalización M28 y reglas por modelo (RF-02.1) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$assert(
    'El nombre de modelo recorta y colapsa espacios sin tocar la caja',
    $validator->normalizeMachineModel("  Necta   Korinto ") === 'Necta Korinto'
);
$assert(
    'La clave de modelo es idéntica a M28 y va en minúsculas',
    $validator->normalizeMachineModelKey("  NECTA   Korinto ") === 'necta korinto'
        && $validator->normalizeMachineModelKey('Necta Korinto') === MachineWearComponentRule::normalizeModelKey('Necta Korinto')
);

$normalized = $validator->validateRule($ruleInput());
$assert(
    'La regla devuelve modelo, clave, componente y umbral normalizados',
    $normalized['machine_model'] === 'Necta Korinto'
        && $normalized['machine_model_key'] === 'necta korinto'
        && $normalized['component_code'] === 'BREW_UNIT'
        && $normalized['warning_threshold_pct'] === 90
);

$assert(
    'La regla conserva las cotas opcionales y los metadatos admitidos',
    $normalized['cycle_limit'] === 12000
        && $normalized['max_interval_days'] === 180
        && $normalized['spare_part_id'] === 44
        && $normalized['notes'] === 'Cambio preventivo según catálogo del fabricante.'
);

$defaults = $validator->validateRule([
    'machine_model' => 'Saeco Cristallo',
    'component_code' => 'GRINDER',
    'component_name' => 'Molino',
    'cycle_limit' => 8000,
]);
$assert(
    'Sin umbral explícito se aplica el 90 % y los opcionales quedan NULL',
    $defaults['warning_threshold_pct'] === 90
        && $defaults['max_interval_days'] === null
        && $defaults['spare_part_id'] === null
        && $defaults['notes'] === null
);

$numericStrings = $validator->validateRule([
    'machine_model' => 'Jofemar Vision',
    'component_code' => 'ELEVATOR',
    'component_name' => 'Elevador',
    'cycle_limit' => '9000',
    'warning_threshold_pct' => '75',
    'max_interval_days' => '365',
    'spare_part_id' => '12',
]);
$assert(
    'Los enteros numéricos del transporte se convierten sin perder valor',
    $numericStrings['cycle_limit'] === 9000
        && $numericStrings['warning_threshold_pct'] === 75
        && $numericStrings['max_interval_days'] === 365
        && $numericStrings['spare_part_id'] === 12
);

$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['machine_model' => '   '])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un modelo vacío devuelve 422',
    'machine_model'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['component_code' => 'AB'])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un componente fuera de ^[A-Z0-9_]{3,40}$ devuelve 422',
    'component_code'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['cycle_limit' => 0])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un cycle_limit de 0 devuelve 422',
    'cycle_limit'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['cycle_limit' => 1000000000])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un cycle_limit por encima del techo devuelve 422',
    'cycle_limit'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['warning_threshold_pct' => 49])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un umbral inferior al 50 % devuelve 422',
    'warning_threshold_pct'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['warning_threshold_pct' => 100])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un umbral del 100 % devuelve 422',
    'warning_threshold_pct'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['max_interval_days' => 0])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un intervalo de 0 días devuelve 422',
    'max_interval_days'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['max_interval_days' => 1826])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un intervalo de 1 826 días devuelve 422',
    'max_interval_days'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['spare_part_id' => 0])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un repuesto no positivo devuelve 422',
    'spare_part_id'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['notes' => str_repeat('x', 501)])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Unas notas de más de 500 caracteres devuelven 422',
    'notes'
);
$expectException(
    static fn (): array => $validator->validateRule($ruleInput(['cycle_limit' => 'muchas'])),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_WEAR_RULE,
    'Un entero no numérico devuelve 422',
    'cycle_limit'
);

$expectException(
    static fn (): array => $validator->validateRule($ruleInput(), true),
    UsageWearConflictException::class,
    409,
    UsageWearConflictException::WEAR_RULE_ALREADY_EXISTS,
    'Una regla activa duplicada devuelve 409',
    'component_code'
);
$assert(
    'El componente duplicado se compara ya normalizado',
    (static function () use ($validator, $ruleInput): bool {
        try {
            $validator->validateRule($ruleInput(['component_code' => 'brew_unit']), true);
        } catch (UsageWearConflictException $exception) {
            return ($exception->getDetails()['component_code'] ?? null) === 'BREW_UNIT'
                && ($exception->getDetails()['machine_model_key'] ?? null) === 'necta korinto';
        }

        return false;
    })()
);

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 2. Deriva temporal de la captura (RF-03.2, QA-2) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$assert(
    'Una captura muy anterior al reloj se acepta y se normaliza a UTC',
    $validator->assertCapturedAtAllowed('2026-11-20T10:15:00+00:00', $now) === '2026-11-20 10:15:00+00:00'
);
$assert(
    'El borde exacto de +5 minutos se acepta',
    $validator->assertCapturedAtAllowed('2026-11-20T12:05:00+00:00', $now) === '2026-11-20 12:05:00+00:00'
);
$assert(
    'Un desfase horario equivalente dentro del borde se acepta y converge a UTC',
    $validator->assertCapturedAtAllowed('2026-11-20T13:05:00+01:00', $now) === '2026-11-20 12:05:00+00:00'
);

$expectException(
    static fn (): string => $validator->assertCapturedAtAllowed('2026-11-20T12:05:01+00:00', $now),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::FUTURE_CAPTURED_AT_NOT_ALLOWED,
    'Un segundo por encima del borde devuelve 422 de captura futura',
    'captured_at'
);
$expectException(
    static fn (): string => $validator->assertCapturedAtAllowed('2026-11-20T13:06:00+01:00', $now),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::FUTURE_CAPTURED_AT_NOT_ALLOWED,
    'La deriva se compara por instante, no por la hora escrita',
    'captured_at'
);
$expectException(
    static fn (): string => $validator->assertCapturedAtAllowed('mañana por la mañana', $now),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_USAGE_READING,
    'Una fecha no interpretable devuelve 422',
    'captured_at'
);
$expectException(
    static fn (): string => $validator->assertCapturedAtAllowed('   ', $now),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_USAGE_READING,
    'Una captura vacía devuelve 422',
    'captured_at'
);

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 3. Motivos reales del Art. V.1 ---\n";
// ─────────────────────────────────────────────────────────────────────────

$validReason = 'Contador sustituido por avería en el monedero.';
foreach (UsageWearValidator::REASON_FIELDS as $field) {
    $assert(
        "El motivo válido de {$field} se conserva",
        $validator->validateReason($field, $validReason) === $validReason
    );
}
$assert(
    'Un motivo de exactamente 20 caracteres y 3 bloques se acepta',
    $validator->validateReason('counter_reset_notes', 'Uno dos tres cuatro.') === 'Uno dos tres cuatro.'
);
$assert(
    'Los extremos se recortan y los espacios repetidos se colapsan',
    $validator->validateReason('void_reason', '  Lectura   duplicada por error humano.  ') === 'Lectura duplicada por error humano.'
);
$assert(
    'Los acentos cuentan como caracteres y bloques alfanuméricos reales',
    $validator->validateReason('reset_reason', 'Revisión física y ajuste del mecanismo.') === 'Revisión física y ajuste del mecanismo.'
);

$expectException(
    static fn (): string => $validator->validateReason('counter_reset_notes', 'Uno dos tres cuatro'),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::COUNTER_RESET_NOTES_REQUIRED,
    'Un motivo de 19 caracteres devuelve 422 COUNTER_RESET_NOTES_REQUIRED',
    'counter_reset_notes'
);
$expectException(
    static fn (): string => $validator->validateReason('void_reason', str_repeat('a', 501)),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::VOID_REASON_REQUIRED,
    'Un motivo de 501 caracteres devuelve 422 VOID_REASON_REQUIRED',
    'void_reason'
);
$expectException(
    static fn (): string => $validator->validateReason('cancellation_reason', 'Anulado por error'),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_REASON,
    'Un motivo con menos de tres bloques devuelve 422',
    'cancellation_reason'
);
$expectException(
    static fn (): string => $validator->validateReason('technician_notes', '..................'),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_REASON,
    'Un motivo solo de signos devuelve 422',
    'technician_notes'
);
$expectException(
    static fn (): string => $validator->validateReason('reset_reason', null),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_REASON,
    'Un motivo ausente devuelve 422',
    'reset_reason'
);
$expectException(
    static fn (): string => $validator->validateReason('campo_inventado', $validReason),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_USAGE_READING,
    'Un campo de motivo no previsto devuelve 422',
    'field'
);

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 4. Retrocesos y reseteo declarado (RF-03.2, Q2=A) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$assert(
    'Sin lectura previa no hay retroceso ni motivo exigido',
    $validator->validateCounterReset(null, 0, false, null) === null
);
$assert(
    'Un contador que avanza no exige reseteo',
    $validator->validateCounterReset(100, 180, false, null) === null
);
$assert(
    'Un contador idéntico tampoco exige reseteo',
    $validator->validateCounterReset(100, 100, false, null) === null
);
$assert(
    'Un retroceso declarado devuelve el motivo normalizado',
    $validator->validateCounterReset(
        900,
        20,
        true,
        '  Sustitución   del contador por avería eléctrica. '
    ) === 'Sustitución del contador por avería eléctrica.'
);

$expectException(
    static fn (): ?string => $validator->validateCounterReset(900, 20, false, null),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::COUNTER_REGRESSION_REQUIRES_RESET,
    'Un retroceso sin reseteo devuelve 422',
    'counter_value'
);
$expectException(
    static fn (): ?string => $validator->validateCounterReset(900, 20, true, 'Motivo corto'),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::COUNTER_RESET_NOTES_REQUIRED,
    'Un retroceso con reseteo y motivo corto devuelve 422',
    'counter_reset_notes'
);
$expectException(
    static fn (): ?string => $validator->validateCounterReset(900, 20, true, null),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::COUNTER_RESET_NOTES_REQUIRED,
    'Un retroceso con reseteo y sin motivo devuelve 422',
    'counter_reset_notes'
);
$expectException(
    static fn (): ?string => $validator->validateCounterReset(120, 180, false, $validReason),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_USAGE_READING,
    'Un motivo de reseteo sin reseteo declarado es incoherente',
    'counter_reset_notes'
);
$expectException(
    static fn (): ?string => $validator->validateCounterReset(null, -1, false, null),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_USAGE_READING,
    'Un contador negativo devuelve 422',
    'counter_value'
);
$expectException(
    static fn (): ?string => $validator->validateCounterReset(null, 1000000000, false, null),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_USAGE_READING,
    'Un contador por encima del máximo devuelve 422',
    'counter_value'
);
$expectException(
    static fn (): ?string => $validator->validateCounterReset(-1, 10, false, null),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_USAGE_READING,
    'Una lectura previa negativa devuelve 422',
    'previous_counter'
);

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 5. Perímetros por rol y guarda sanitaria (RF-03.2, RF-08, QA-1) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$assert(
    'Coordinación captura en cualquier máquina sin perímetro operativo',
    $validator->authorizeManualReading('COORDINATOR', false, 3) === 'MANUAL_COORDINATOR'
);
$assert(
    'El Técnico captura en una máquina de su perímetro',
    $validator->authorizeManualReading('technician', true, 3) === 'MANUAL_TECHNICIAN'
);
$assert(
    'El Reponedor captura en sus zonas y con la máquina operativa',
    $validator->authorizeManualReading('RESTOCKER', true, 3) === 'MANUAL_RESTOCKER'
);
$assert(
    'El Técnico conserva acceso forense en cuarentena',
    $validator->authorizeManualReading('TECHNICIAN', true, 3, 'QUARANTINE') === 'MANUAL_TECHNICIAN'
);
$assert(
    'Coordinación conserva acceso forense con avería térmica abierta',
    $validator->authorizeManualReading('COORDINATOR', false, 3, 'QUARANTINE', true) === 'MANUAL_COORDINATOR'
);

$expectException(
    static fn (): string => $validator->authorizeManualReading('TECHNICIAN', false, 38),
    UsageWearForbiddenException::class,
    403,
    UsageWearForbiddenException::MACHINE_OUTSIDE_TECHNICIAN_SCOPE,
    'El Técnico fuera de su perímetro recibe 403',
    'machine_id'
);
$expectException(
    static fn (): string => $validator->authorizeManualReading('RESTOCKER', false, 38),
    UsageWearForbiddenException::class,
    403,
    UsageWearForbiddenException::MACHINE_OUTSIDE_RESTOCKER_ZONES,
    'El Reponedor fuera de sus zonas recibe 403',
    'machine_id'
);
$expectException(
    static fn (): string => $validator->authorizeManualReading('RESTOCKER', true, 38, 'QUARANTINE'),
    UsageWearConflictException::class,
    409,
    UsageWearConflictException::SANITARY_USAGE_READING_BLOCKED,
    'El Reponedor en cuarentena recibe 409 sanitario',
    'machine_id'
);
$expectException(
    static fn (): string => $validator->authorizeManualReading('RESTOCKER', true, 38, 'SANITARY_QUARANTINE'),
    UsageWearConflictException::class,
    409,
    UsageWearConflictException::SANITARY_USAGE_READING_BLOCKED,
    'La etiqueta funcional SANITARY_QUARANTINE también bloquea al Reponedor',
    'machine_id'
);
$expectException(
    static fn (): string => $validator->authorizeManualReading('RESTOCKER', true, 38, 'OPERATIONAL', true),
    UsageWearConflictException::class,
    409,
    UsageWearConflictException::SANITARY_USAGE_READING_BLOCKED,
    'Una avería térmica abierta bloquea al Reponedor',
    'machine_id'
);
$expectException(
    static fn (): string => $validator->authorizeManualReading('COORDINATOR', true, 0),
    UsageWearValidationException::class,
    422,
    UsageWearValidationException::INVALID_USAGE_READING,
    'Una máquina sin identificador devuelve 422',
    'machine_id'
);
$expectException(
    static fn (): string => $validator->authorizeManualReading('LOCATION_RESPONSIBLE', true, 3),
    UsageWearForbiddenException::class,
    403,
    UsageWearForbiddenException::WEAR_ACCESS_FORBIDDEN,
    'La allowlist rechaza LOCATION_RESPONSIBLE con cobertura antes de convertirlo a UserRole',
    'role'
);
$expectException(
    static fn (): string => $validator->authorizeManualReading('ADMIN', true, 3),
    UsageWearForbiddenException::class,
    403,
    UsageWearForbiddenException::WEAR_ACCESS_FORBIDDEN,
    'La allowlist rechaza ADMIN con cobertura antes de convertirlo a UserRole',
    'role'
);
$assert(
    'Coordinación supera la guarda de rol para el gobierno del desgaste',
    $validator->assertCoordinator(' coordinator ') === 'COORDINATOR'
);
$expectException(
    static fn (): string => $validator->assertCoordinator('TECHNICIAN'),
    UsageWearForbiddenException::class,
    403,
    UsageWearForbiddenException::COORDINATOR_ROLE_REQUIRED,
    'El Técnico no puede gobernar reglas ni resetear',
    'role'
);

// ─────────────────────────────────────────────────────────────────────────
echo "\n--- 6. Neutralización CSV (RF-07.2, Art. III.2) ---\n";
// ─────────────────────────────────────────────────────────────────────────

$assert(
    'Una celda con = se neutraliza con apóstrofo',
    $validator->sanitizeCsvCell('=cmd|calc') === "'=cmd|calc"
);
$assert(
    'Los prefijos +, -, @, tabulador y retorno se neutralizan',
    $validator->sanitizeCsvCell('+34 600') === "'+34 600"
        && $validator->sanitizeCsvCell('-10') === "'-10"
        && $validator->sanitizeCsvCell('@SUM(A1)') === "'@SUM(A1)"
        && $validator->sanitizeCsvCell("\tfoo") === "'\tfoo"
        && $validator->sanitizeCsvCell("\rfoo") === "'\rfoo"
);
$assert(
    'Una celda segura permanece intacta, incluidos acentos y espacios',
    $validator->sanitizeCsvCell('Café con leche') === 'Café con leche'
        && $validator->sanitizeCsvCell('MAQ-003') === 'MAQ-003'
);
$assert(
    'Una celda vacía o NULL se convierte en cadena vacía',
    $validator->sanitizeCsvCell(null) === '' && $validator->sanitizeCsvCell('') === ''
);
$assert(
    'Un prefijo precedido de espacio no se confunde con fórmula',
    $validator->sanitizeCsvCell(' =SUMA(A1)') === ' =SUMA(A1)'
);

echo "\n======================================================================\n";
printf(" RESULTADO: %d aserciones · %d fallos\n", $assertions, $failures);
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
