<?php

declare(strict_types=1);

/**
 * BatchRecallValidatorAndCalculatorTest · T-BRC-04
 *
 * Certifica los motores puros del Módulo 41: el radar que clasifica carriles y
 * agrega impacto por máquina, el cálculo de pérdidas con el coste congelado y el
 * respaldo M29 de 2,50 €/ud., y el validador que muerde lote, motivos, allocations,
 * techos térmicos, foto Art. V.5, guarda QA-1 y neutralización CSV.
 *
 * QUÉ SE MIDE, Y POR QUÉ ASÍ
 *
 *   1. **Radar determinista.** `DIRECT_LIVE_SLOT` gana cuando el carril declara el
 *      lote; `MIXED_RECENT_LOAD` solo aparece con evidencia de carga reciente; un
 *      carril sin impacto no entra. Los carriles se deduplican y las unidades se
 *      suman una sola vez.
 *
 *   2. **Dinero exacto.** `units = 0` fija `0.00`; `unit_cost > 0` multiplica; el
 *      coste congelado `0.00` aplica el baremo `2,50 €/ud.` de M29 (D4).
 *
 *   3. **Art. V.1 y QA-1.** Lote normalizado y distinto de `SIN-LOTE`, motivos de
 *      20..1000/500 con tres bloques reales, `campaign_allocations[]` completo y
 *      sin campañas ajenas (`Q1=A`), y el Reponedor bloqueado si la cuarentena
 *      previa era ajena al recall.
 *
 *   4. **Art. V.5 y CSV.** Foto ≤ 5 MB con magic bytes JPEG/PNG/WebP reales, y
 *      neutralización de celdas que empiezan por `=`, `+`, `-`, `@`, tabulador o
 *      retorno de carro.
 *
 * Uso:
 *   php tests/unit/BatchRecallValidatorAndCalculatorTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';

use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\MachineType;
use VendGuard\Core\Service\BatchRecallImpactCalculator;
use VendGuard\Core\Service\BatchRecallValidator;
use VendGuard\Core\Service\SanitarySpoilageValidator;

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
    } catch (BatchRecallValidationException | BatchRecallConflictException | InvalidArgumentException $exception) {
        $matches = $needle === '' || str_contains($exception->getMessage(), $needle);
        $assert($what, $matches, $matches ? '' : 'mensaje inesperado: ' . $exception->getMessage());
    }
};

echo "======================================================================\n";
echo " VENDGUARD · T-BRC-04 · Radar, pérdidas y validación de la retirada\n";
echo "======================================================================\n\n";

echo "--- Radar doble y agregación por máquina ---\n";

$assert(
    'Un carril con el lote normalizado es DIRECT_LIVE_SLOT',
    BatchRecallImpactCalculator::classifyLane(' l-2026-0041 ', 'L-2026-0041', false) === BatchRecallTargetOrigin::DIRECT_LIVE_SLOT
);
$assert(
    'Un carril distinto con carga reciente del lote es MIXED_RECENT_LOAD',
    BatchRecallImpactCalculator::classifyLane('L-OTRO', 'L-2026-0041', true) === BatchRecallTargetOrigin::MIXED_RECENT_LOAD
);
$assert(
    'Un carril distinto sin carga reciente no tiene impacto',
    BatchRecallImpactCalculator::classifyLane('L-OTRO', 'L-2026-0041', false) === null
);
$assert(
    'El carril directo gana sobre la mezcla reciente en el mismo carril',
    BatchRecallImpactCalculator::classifyLane('L-2026-0041', 'L-2026-0041', true) === BatchRecallTargetOrigin::DIRECT_LIVE_SLOT
);

$mixedSummary = BatchRecallImpactCalculator::summarizeMachineSlots([
    ['slot_code' => ' A2 ', 'current_batch_code' => 'L-OTRO', 'current_estimated_qty' => 3, 'has_recent_recalled_load' => true],
    ['slot_code' => 'A3', 'current_batch_code' => 'L-OTRO', 'current_estimated_qty' => 5, 'has_recent_recalled_load' => false],
    ['slot_code' => 'A4', 'current_batch_code' => null, 'current_estimated_qty' => 0, 'has_recent_recalled_load' => true],
], 'L-2026-0041');

$assert(
    'La máquina solo suma carriles alcanzados y conserva el origen de mezcla',
    $mixedSummary['origin'] === BatchRecallTargetOrigin::MIXED_RECENT_LOAD
        && $mixedSummary['slot_codes'] === ['A2']
        && $mixedSummary['estimated_units'] === 3,
    'origen=' . ($mixedSummary['origin']?->value ?? 'null') . ' · unidades=' . $mixedSummary['estimated_units']
);

$directSummary = BatchRecallImpactCalculator::summarizeMachineSlots([
    ['slot_code' => 'A1', 'current_batch_code' => 'L-2026-0041', 'current_estimated_qty' => 4, 'has_recent_recalled_load' => false],
    ['slot_code' => 'A2', 'current_batch_code' => 'L-OTRO', 'current_estimated_qty' => 3, 'has_recent_recalled_load' => true],
    ['slot_code' => 'a1', 'current_batch_code' => 'L-2026-0041', 'current_estimated_qty' => 2, 'has_recent_recalled_load' => false],
], 'L-2026-0041');

$assert(
    'Con carril directo y mezcla, la máquina es DIRECT_LIVE_SLOT y deduplica carriles',
    $directSummary['origin'] === BatchRecallTargetOrigin::DIRECT_LIVE_SLOT
        && $directSummary['slot_codes'] === ['A1', 'A2']
        && $directSummary['estimated_units'] === 9,
    'origen=' . ($directSummary['origin']?->value ?? 'null') . ' · carriles=' . implode(',', $directSummary['slot_codes'])
);

$boundarySummary = BatchRecallImpactCalculator::summarizeMachineSlots([
    ['slot_code' => 'B1', 'current_batch_code' => 'L-2026-0041', 'current_estimated_qty' => 10000, 'has_recent_recalled_load' => false],
], 'L-2026-0041');
$assert(
    'El impacto de la máquina conserva el techo exacto de 10.000 unidades',
    $boundarySummary['estimated_units'] === 10000
        && BatchRecallImpactCalculator::MAX_MACHINE_IMPACT_UNITS === BatchRecallMachineTarget::MAX_ESTIMATED_UNITS
);

$overflowSummary = BatchRecallImpactCalculator::summarizeMachineSlots([
    ['slot_code' => 'B1', 'current_batch_code' => 'L-2026-0041', 'current_estimated_qty' => 6000, 'has_recent_recalled_load' => false],
    ['slot_code' => 'B2', 'current_batch_code' => 'L-2026-0041', 'current_estimated_qty' => 4001, 'has_recent_recalled_load' => false],
], 'L-2026-0041');
$assert(
    'Un impacto de 10.001 unidades se recorta a 10.000 y nunca llega a 99.999',
    $overflowSummary['estimated_units'] === 10000,
    'unidades=' . $overflowSummary['estimated_units']
);

$noImpact = BatchRecallImpactCalculator::summarizeMachineSlots([
    ['slot_code' => 'A1', 'current_batch_code' => 'L-OTRO', 'current_estimated_qty' => 6, 'has_recent_recalled_load' => false],
], 'L-2026-0041');
$assert(
    'Una máquina sin carriles alcanzados no genera objetivo',
    $noImpact['origin'] === null && $noImpact['slot_codes'] === [] && $noImpact['estimated_units'] === 0
);

echo "\n--- Cálculo de pérdidas (D4) ---\n";

$assert('Cero unidades fijan pérdida 0,00', BatchRecallImpactCalculator::calculateLossEur(0, 1.85) === 0.0);
$assert('La pérdida multiplica unidades por coste congelado', BatchRecallImpactCalculator::calculateLossEur(4, 1.85) === 7.40);
$assert(
    'El coste congelado 0,00 aplica el baremo M29 de 2,50 €/ud.',
    BatchRecallImpactCalculator::calculateLossEur(3, 0.0) === 7.50
);
$assert('El redondeo se fija al céntimo', BatchRecallImpactCalculator::calculateLossEur(3, 1.85) === 5.55);

$expectFailure(
    static fn () => BatchRecallImpactCalculator::calculateLossEur(-1, 1.85),
    'unidades',
    'Las unidades negativas se rechazan con 422'
);
$expectFailure(
    static fn () => BatchRecallImpactCalculator::calculateLossEur(2, 10000.00),
    'coste',
    'Un coste fuera de rango se rechaza con 422'
);

echo "\n--- Lote y motivos Art. V.1 ---\n";

$assert(
    'El lote se normaliza a mayúsculas y sin espacios',
    BatchRecallValidator::normalizeBatchCode('  l-2026_0041 ') === 'L-2026_0041'
);
$expectFailure(
    static fn () => BatchRecallValidator::normalizeBatchCode('SIN-LOTE'),
    'SIN-LOTE',
    'El lote SIN-LOTE se rechaza con INVALID_BATCH_CODE'
);
$expectFailure(
    static fn () => BatchRecallValidator::normalizeBatchCode('LOTE CON ESPACIO'),
    'lote',
    'Un lote con espacios se rechaza'
);
$expectFailure(
    static fn () => BatchRecallValidator::normalizeBatchCode('A'),
    'lote',
    'Un lote de un carácter se rechaza'
);

try {
    BatchRecallValidator::normalizeBatchCode('SIN-LOTE');
} catch (BatchRecallValidationException $exception) {
    $assert(
        'El rechazo de lote usa el código canónico INVALID_BATCH_CODE y HTTP 422',
        $exception->getErrorCode() === BatchRecallValidationException::INVALID_BATCH_CODE
            && $exception->getHttpStatusCode() === 422,
        $exception->getErrorCode()
    );
}

$assert(
    'Un motivo de alerta real de 20..1000 caracteres se normaliza',
    BatchRecallValidator::validateAlertReason('  Alerta  del   proveedor por listeria en el lote.  ')
        === 'Alerta del proveedor por listeria en el lote.'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateAlertReason('Lote malo.'),
    '20',
    'Un motivo de alerta de menos de 20 caracteres se rechaza'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateAlertReason(str_repeat('A', 1001)),
    '1000',
    'Un motivo de alerta de más de 1000 caracteres se rechaza'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateAlertReason('AAAAAAAAAAAAAAAAAAAAAAAA'),
    'bloques',
    'Un motivo sin tres bloques alfanuméricos se rechaza'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateCancelReason('Falsa alarma'),
    '20',
    'El motivo de cancelación exige 20 caracteres'
);
$expectFailure(
    static fn () => BatchRecallValidator::validatePurgeReason('Duplicado'),
    '20',
    'El motivo de depuración exige 20 caracteres'
);
$assert(
    'Los tres motivos de 20..500 comparten la misma regla real',
    BatchRecallValidator::validateCancelReason('Falsa alarma confirmada por el proveedor.')
        === 'Falsa alarma confirmada por el proveedor.'
        && BatchRecallValidator::validatePurgeReason('Linea afectada por retirada sanitaria del lote.')
        === 'Linea afectada por retirada sanitaria del lote.'
        && BatchRecallValidator::validateSanitaryNotes('Retirada completa con precinto y traslado central.')
        === 'Retirada completa con precinto y traslado central.'
);

echo "\n--- Asignaciones multi-campaña (Q1=A) ---\n";

$allocations = BatchRecallValidator::validateCampaignAllocations(
    [
        ['campaign_id' => 501, 'units' => 2],
        ['campaign_id' => 502, 'units' => 3],
    ],
    [501, 502],
    false
);
$assert(
    'Las asignaciones completas suman unidades y conservan cada campaña',
    $allocations['campaign_allocations'] === [501 => 2, 502 => 3]
        && $allocations['total_units'] === 5
        && $allocations['empty_machine_confirmed'] === false
);

$mapAllocations = BatchRecallValidator::validateCampaignAllocations(
    [502 => 1, 501 => 4],
    [501, 502],
    false
);
$assert(
    'El formato mapa también se acepta y se ordena por campaña',
    $mapAllocations['campaign_allocations'] === [501 => 4, 502 => 1]
        && $mapAllocations['total_units'] === 5
);

$emptyAllocations = BatchRecallValidator::validateCampaignAllocations(
    [['campaign_id' => 501, 'units' => 0]],
    [501],
    true
);
$assert(
    'Un total cero exige y conserva la confirmación de máquina vacía',
    $emptyAllocations['total_units'] === 0 && $emptyAllocations['empty_machine_confirmed'] === true
);

$expectFailure(
    static fn () => BatchRecallValidator::validateCampaignAllocations(
        [['campaign_id' => 501, 'units' => 2]],
        [501, 502],
        false
    ),
    '502',
    'Falta una campaña pendiente y se rechaza con INVALID_CAMPAIGN_ALLOCATIONS'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateCampaignAllocations(
        [['campaign_id' => 501, 'units' => 1], ['campaign_id' => 999, 'units' => 1]],
        [501],
        false
    ),
    '999',
    'Una campaña ajena se rechaza'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateCampaignAllocations(
        [['campaign_id' => 501, 'units' => -1]],
        [501],
        false
    ),
    'unidades',
    'Las unidades negativas se rechazan'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateCampaignAllocations(
        [['campaign_id' => 501, 'units' => 501]],
        [501],
        false
    ),
    '500',
    'El total acumulado no supera 500 unidades'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateCampaignAllocations(
        [['campaign_id' => 501, 'units' => 0]],
        [501],
        false
    ),
    'vacía',
    'Un total cero sin confirmación de máquina vacía se rechaza'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateCampaignAllocations(
        [['campaign_id' => 501, 'units' => 2]],
        [501],
        true
    ),
    'vacía',
    'Un total con unidades no admite la confirmación de máquina vacía'
);

try {
    BatchRecallValidator::validateCampaignAllocations([], [501], false);
} catch (BatchRecallValidationException $exception) {
    $assert(
        'El fallo de asignaciones usa el código INVALID_CAMPAIGN_ALLOCATIONS',
        $exception->getErrorCode() === BatchRecallValidationException::INVALID_CAMPAIGN_ALLOCATIONS
    );
}

echo "\n--- Techos térmicos por tipología ---\n";

$perishable = BatchRecallValidator::validateTemperatures(
    ['cabin_temp_at_removal' => 4.9, 'restored_stabilized_temp_c' => 4.0],
    MachineType::PERISHABLE_FOOD
);
$assert(
    'Perecedera admite hasta 4,0 °C estabilizados y redondea a una décima',
    $perishable['cabin_temp_at_removal'] === 4.9 && $perishable['restored_stabilized_temp_c'] === 4.0
);
$expectFailure(
    static fn () => BatchRecallValidator::validateTemperatures(
        ['cabin_temp_at_removal' => 3.0, 'restored_stabilized_temp_c' => 4.1],
        MachineType::PERISHABLE_FOOD
    ),
    '4.0',
    'Perecedera rechaza 4,1 °C estabilizados'
);
$cocktail = BatchRecallValidator::validateTemperatures(
    ['cabin_temp_at_removal' => 3.0, 'restored_stabilized_temp_c' => 8.0],
    MachineType::COLD_DRINKS
);
$assert('Bebidas frías admiten hasta 8,0 °C', $cocktail['restored_stabilized_temp_c'] === 8.0);
$expectFailure(
    static fn () => BatchRecallValidator::validateTemperatures(
        ['cabin_temp_at_removal' => 3.0, 'restored_stabilized_temp_c' => 8.1],
        MachineType::COLD_DRINKS
    ),
    '8.0',
    'Bebidas frías rechazan 8,1 °C'
);
$expectFailure(
    static fn () => BatchRecallValidator::validateTemperatures(
        ['cabin_temp_at_removal' => 36.0, 'restored_stabilized_temp_c' => 20.0],
        MachineType::SNACKS
    ),
    '35.0',
    'El rango físico plausible se respeta en snacks'
);

echo "\n--- Foto de evidencia Art. V.5 ---\n";

$tempFiles = [];

try {
    $jpegPath = sys_get_temp_dir() . '/vg_m41_evidencia_' . bin2hex(random_bytes(4)) . '.jpg';
    file_put_contents($jpegPath, "\xFF\xD8\xFF\xE0" . str_repeat('A', 64));
    $tempFiles[] = $jpegPath;

    $photo = BatchRecallValidator::validateEvidencePhoto($jpegPath);
    $assert(
        'Una foto JPEG real de menos de 5 MB se acepta con su MIME',
        $photo['mime_type'] === 'image/jpeg' && $photo['size_bytes'] === 68,
        'mime=' . $photo['mime_type'] . ' · bytes=' . $photo['size_bytes']
    );

    $pngPath = sys_get_temp_dir() . '/vg_m41_evidencia_' . bin2hex(random_bytes(4)) . '.png';
    file_put_contents($pngPath, "\x89PNG\r\n\x1A\n" . str_repeat('B', 16));
    $tempFiles[] = $pngPath;
    $assert(
        'Una foto PNG real se identifica por magic bytes',
        BatchRecallValidator::validateEvidencePhoto($pngPath)['mime_type'] === 'image/png'
    );

    $webpPath = sys_get_temp_dir() . '/vg_m41_evidencia_' . bin2hex(random_bytes(4)) . '.webp';
    file_put_contents($webpPath, 'RIFF' . pack('V', 20) . 'WEBPVP8 ' . str_repeat('C', 8));
    $tempFiles[] = $webpPath;
    $assert(
        'Una foto WebP real se identifica por magic bytes',
        BatchRecallValidator::validateEvidencePhoto($webpPath)['mime_type'] === 'image/webp'
    );

    $textPath = sys_get_temp_dir() . '/vg_m41_evidencia_' . bin2hex(random_bytes(4)) . '.txt';
    file_put_contents($textPath, 'esto no es una imagen');
    $tempFiles[] = $textPath;
    $expectFailure(
        static fn () => BatchRecallValidator::validateEvidencePhoto($textPath),
        'JPEG',
        'Un archivo sin magic bytes de imagen se rechaza'
    );

    $hugePath = sys_get_temp_dir() . '/vg_m41_evidencia_' . bin2hex(random_bytes(4)) . '.jpg';
    file_put_contents($hugePath, "\xFF\xD8\xFF" . str_repeat('D', 5 * 1024 * 1024));
    $tempFiles[] = $hugePath;
    $expectFailure(
        static fn () => BatchRecallValidator::validateEvidencePhoto($hugePath),
        '5 MB',
        'Una foto de más de 5 MB se rechaza'
    );

    $expectFailure(
        static fn () => BatchRecallValidator::validateEvidencePhoto('/ruta/que/no/existe.jpg'),
        'no existe',
        'Una ruta inexistente se rechaza'
    );
} finally {
    foreach ($tempFiles as $tempFile) {
        @unlink($tempFile);
    }
}

echo "\n--- Guarda QA-1: cuarentena previa ajena al recall ---\n";

$assert(
    'Un target con cuarentena aplicada por el recall habilita al Reponedor',
    BatchRecallValidator::assertRestockerAuthorized(true, true) === null
);
$assert(
    'Sin cuarentena previa ajena no hay bloqueo',
    BatchRecallValidator::assertRestockerAuthorized(false, false) === null
);
try {
    BatchRecallValidator::assertRestockerAuthorized(false, true);
    $assert('La cuarentena previa ajena bloquea al Reponedor', false, 'no se lanzó la excepción');
} catch (BatchRecallConflictException $exception) {
    $assert(
        'El bloqueo QA-1 usa PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN (409)',
        $exception->getErrorCode() === BatchRecallConflictException::PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN
            && $exception->getHttpStatusCode() === 409
    );
}

echo "\n--- Neutralización anti-inyección CSV ---\n";

$assert('La celda =cmd se neutraliza', BatchRecallValidator::neutralizeCsvCell('=cmd|calc') === "'=cmd|calc");
$assert('La celda +1 se neutraliza', BatchRecallValidator::neutralizeCsvCell('+1') === "'+1");
$assert('La celda -1 se neutraliza', BatchRecallValidator::neutralizeCsvCell('-1') === "'-1");
$assert('La celda @x se neutraliza', BatchRecallValidator::neutralizeCsvCell('@x') === "'@x");
$assert('La celda con tabulador inicial se neutraliza', BatchRecallValidator::neutralizeCsvCell("\tfoo") === "'\tfoo");
$assert('La celda con retorno inicial se neutraliza', BatchRecallValidator::neutralizeCsvCell("\rfoo") === "'\rfoo");
$assert(
    'La celda con espacios previos a = también se neutraliza',
    BatchRecallValidator::neutralizeCsvCell('  =SUM(A1)') === "'  =SUM(A1)"
);
$assert('Una celda normal no se altera', BatchRecallValidator::neutralizeCsvCell('L-2026-0041') === 'L-2026-0041');

echo "\n--- Delegación del validador M29 ---\n";

$spoilageTemperatures = SanitarySpoilageValidator::validateTemperatures(
    ['cabin_temp_at_removal' => 3.0, 'restored_stabilized_temp_c' => 3.5],
    'PERISHABLE_FOOD'
);
$assert(
    'SanitarySpoilageValidator expone el bloque térmico reutilizado por el Módulo 41',
    $spoilageTemperatures['cabin_temp_at_removal'] === 3.0
        && $spoilageTemperatures['restored_stabilized_temp_c'] === 3.5
);

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions} | Exitosas: " . ($assertions - $failures) . " | Fallidas: {$failures}\n";

if ($failures === 0) {
    echo " RESULTADO: 100% EN VERDE. T-BRC-04 (radar, pérdidas y validación) CERTIFICADA.\n";
    echo "======================================================================\n";
    exit(0);
}

echo " RESULTADO: FALLOS EN LOS MOTORES DEL MÓDULO 41.\n";
echo "======================================================================\n";
exit(1);
