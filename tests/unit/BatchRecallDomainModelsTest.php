<?php

declare(strict_types=1);

/**
 * BatchRecallDomainModelsTest · T-BRC-03
 *
 * Certifica la capa de dominio pura del Módulo 41 sin base de datos ni servicios:
 * los seis enumerados #62–#67, las invariantes de las tres entidades inmutables,
 * las transiciones `close`/`cancel`/`resolve` y las proyecciones cerradas por rol
 * del Art. V.4, más el nuevo origen `BATCH_RECALL` del Acta M29.
 *
 * QUÉ SE MIDE, Y POR QUÉ ASÍ
 *
 *   1. **Espejo exacto del motor.** Los `values()` reproducen el orden de
 *      `038_haccp_batch_recall_quarantine.sql`; una divergencia se convierte en
 *      una fila rechazada o en un filtro vacío.
 *
 *   2. **Invariantes que muerden antes de la base.** Formato `RET-AAAA-NNNN`,
 *      lote distinto de `SIN-LOTE`, motivo real de 20..1000 caracteres con tres
 *      bloques alfanuméricos, coherencia de estados terminales, cuadre exacto de
 *      la pérdida de furgoneta y foto/nota del Art. V.5.
 *
 *   3. **Inmutabilidad y transición única.** `close()`/`cancel()` devuelven una
 *      copia y el original queda intacto; una campaña terminal o un objetivo ya
 *      resuelto no admiten una segunda transición (Art. III.3).
 *
 *   4. **Mínimo privilegio.** `toCoordinatorArray()` es la única vista con
 *      `unit_cost_snapshot_eur` y `estimated_loss_eur`; Reponedor, Técnico,
 *      Sede y `jsonSerialize()` nunca los reciben (Art. V.4).
 *
 * Uso:
 *   php tests/unit/BatchRecallDomainModelsTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';

use VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus;
use VendGuard\Core\Domain\Enum\BatchRecallDisposalMethod;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetType;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallForbiddenException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;
use VendGuard\Core\Domain\Model\SanitarySpoilageRecord;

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

$baseCampaign = static fn (array $overrides = []): BatchRecallCampaign => new BatchRecallCampaign(...($overrides + [
    'id' => 501,
    'recallCode' => ' RET-2026-9001 ',
    'productId' => 41,
    'productSkuSnapshot' => 'REF-0041',
    'productNameSnapshot' => 'Yogur natural 125 g',
    'batchCode' => 'L-2026-0041',
    'unitCostSnapshotEur' => 1.85,
    'status' => BatchRecallCampaignStatus::ACTIVE,
    'alertReason' => 'Alerta del proveedor por listeria en el lote fabricado.',
    'supplierReference' => 'PROV-2026-77',
    'externalAuthorityRef' => 'AESAN-2026-12',
    'createdBy' => 7,
    'closedBy' => null,
    'closedAt' => null,
    'closureNotes' => null,
    'cancelledBy' => null,
    'cancelledAt' => null,
    'cancelReason' => null,
    'createdAt' => '2026-12-09T08:00:00+00:00',
    'updatedAt' => '2026-12-09T08:00:00+00:00',
]));

$baseMachineTarget = static fn (array $overrides = []): BatchRecallMachineTarget => new BatchRecallMachineTarget(...($overrides + [
    'id' => 601,
    'campaignId' => 501,
    'machineId' => 21,
    'machineCodeSnapshot' => 'VEND-0021',
    'locationIdSnapshot' => 3,
    'locationNameSnapshot' => 'Sede Central',
    'targetOrigin' => BatchRecallTargetOrigin::DIRECT_LIVE_SLOT,
    'detectedSlotCodes' => ['A1', 'A2'],
    'estimatedAffectedUnits' => 8,
    'preRecallSanitaryStatus' => 'OK',
    'quarantineAppliedByRecall' => true,
    'status' => BatchRecallMachineTargetStatus::PENDING,
    'spoilageRecordId' => null,
    'discardedUnitsCount' => null,
    'estimatedLossEur' => 0.0,
    'resolvedBy' => null,
    'resolvedAt' => null,
    'createdAt' => '2026-12-09T08:01:00+00:00',
    'updatedAt' => '2026-12-09T08:01:00+00:00',
]));

$baseVanTarget = static fn (array $overrides = []): BatchRecallVanTarget => new BatchRecallVanTarget(...($overrides + [
    'id' => 701,
    'campaignId' => 501,
    'targetType' => BatchRecallVanTargetType::VAN_STOCK,
    'restockerId' => 9,
    'restockerNameSnapshot' => 'Reponedor de Pruebas',
    'vanStockId' => 31,
    'loadingOrderId' => null,
    'loadingOrderItemId' => null,
    'loadingOrderCodeSnapshot' => null,
    'detectedQty' => 4,
    'status' => BatchRecallVanTargetStatus::PENDING,
    'withdrawnUnitsCount' => null,
    'emptyStockConfirmed' => false,
    'disposalMethod' => null,
    'evidencePhotoUrl' => null,
    'sanitaryNotes' => null,
    'unitCostSnapshotEur' => 1.85,
    'estimatedLossEur' => 0.0,
    'executedBy' => null,
    'registeredBy' => null,
    'resolvedAt' => null,
    'createdAt' => '2026-12-09T08:02:00+00:00',
    'updatedAt' => '2026-12-09T08:02:00+00:00',
]));

echo "======================================================================\n";
echo " VENDGUARD · T-BRC-03 · Dominio puro de la retirada sanitaria de lotes\n";
echo "======================================================================\n\n";

echo "--- Enumerados #62–#67 ---\n";

$expectedEnumValues = [
    BatchRecallCampaignStatus::class => ['ACTIVE', 'CLOSED', 'CANCELLED'],
    BatchRecallTargetOrigin::class => ['DIRECT_LIVE_SLOT', 'MIXED_RECENT_LOAD'],
    BatchRecallMachineTargetStatus::class => ['PENDING', 'RESOLVED', 'RELEASED_ON_CANCEL'],
    BatchRecallVanTargetType::class => ['VAN_STOCK', 'LOADING_ORDER_ITEM'],
    BatchRecallVanTargetStatus::class => ['PENDING', 'RESOLVED', 'RELEASED_ON_CANCEL'],
    BatchRecallDisposalMethod::class => [
        'ON_SITE_ORGANIC_SEALED',
        'RETURN_TO_CENTRAL_BIOHAZARD',
        'AUTHORIZED_WASTE_MANAGER',
        'NOT_APPLICABLE_EMPTY',
        'ORDER_LINE_BLOCKED_CANCELLED',
    ],
];

foreach ($expectedEnumValues as $enumClass => $expected) {
    $actual = $enumClass::values();
    $assert(
        $enumClass . ' reproduce el orden y los valores del motor',
        $actual === $expected,
        'leídos: ' . implode(', ', $actual)
    );

    $labels = array_map(static fn ($case): string => $case->label(), $enumClass::cases());
    $icons = array_map(static fn ($case): string => $case->icon(), $enumClass::cases());
    $assert(
        $enumClass . ' declara etiquetas e iconos no vacíos y únicos',
        !in_array('', $labels, true)
            && count(array_unique($labels)) === count($labels)
            && !in_array('', $icons, true)
            && count(array_unique($icons)) === count($icons)
    );
}

$assert(
    'Los estados de campaña distinguen ACTIVE de los terminales CLOSED/CANCELLED',
    BatchRecallCampaignStatus::ACTIVE->isActive()
        && !BatchRecallCampaignStatus::ACTIVE->isTerminal()
        && BatchRecallCampaignStatus::CLOSED->isTerminal()
        && BatchRecallCampaignStatus::CANCELLED->isTerminal()
);

$assert(
    'El origen MIXED_RECENT_LOAD se distingue del carril vivo directo',
    BatchRecallTargetOrigin::MIXED_RECENT_LOAD->isMixedRecentLoad()
        && !BatchRecallTargetOrigin::DIRECT_LIVE_SLOT->isMixedRecentLoad()
);

$assert(
    'VAN_STOCK exige foto y método de destrucción; la línea de orden no',
    BatchRecallVanTargetType::VAN_STOCK->requiresPhoto()
        && BatchRecallVanTargetType::VAN_STOCK->requiresDisposalMethod()
        && !BatchRecallVanTargetType::LOADING_ORDER_ITEM->requiresPhoto()
);

$assert(
    'El método ORDER_LINE_BLOCKED_CANCELLED es exclusivo de la línea de orden',
    BatchRecallDisposalMethod::ORDER_LINE_BLOCKED_CANCELLED->isOrderLineCancellation()
        && !BatchRecallDisposalMethod::ON_SITE_ORGANIC_SEALED->isOrderLineCancellation()
);

$expectFailure(
    static fn () => BatchRecallCampaignStatus::fromString('REOPENED'),
    'no válido',
    'fromString rechaza un estado de campaña desconocido'
);
$expectFailure(
    static fn () => BatchRecallVanTargetType::fromString('PALLET'),
    'no válido',
    'fromString rechaza un tipo de objetivo desconocido'
);

echo "\n--- Campaña maestra ---\n";

$campaign = $baseCampaign();
$assert(
    'La campaña normaliza código y lote y conserva los snapshots del producto',
    $campaign->getRecallCode() === 'RET-2026-9001'
        && $campaign->getBatchCode() === 'L-2026-0041'
        && $campaign->getProductSkuSnapshot() === 'REF-0041'
        && $campaign->getUnitCostSnapshotEur() === 1.85
);

$expectFailure(
    static fn () => $baseCampaign(['recallCode' => 'RET-26-1']),
    'RET-AAAA-NNNN',
    'El código de campaña exige el formato RET-AAAA-NNNN'
);
$expectFailure(
    static fn () => $baseCampaign(['batchCode' => 'SIN-LOTE']),
    'SIN-LOTE',
    'El lote SIN-LOTE no puede abrir una campaña'
);
$expectFailure(
    static fn () => $baseCampaign(['batchCode' => 'lote con espacios']),
    'lote',
    'El lote exige mayúsculas, dígitos, guion o subrayado'
);
$expectFailure(
    static fn () => $baseCampaign(['alertReason' => 'Lote malo.']),
    '20',
    'El motivo de campaña exige al menos 20 caracteres reales'
);
$expectFailure(
    static fn () => $baseCampaign(['alertReason' => 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA']),
    'bloques',
    'El motivo de campaña exige al menos tres bloques alfanuméricos'
);
$expectFailure(
    static fn () => $baseCampaign(['unitCostSnapshotEur' => 10000.00]),
    'coste',
    'El coste congelado queda dentro de 0,00..9999,99'
);
$expectFailure(
    static fn () => $baseCampaign(['closedBy' => 7, 'closedAt' => '2026-12-09T09:00:00+00:00']),
    'ACTIVE',
    'Una campaña ACTIVE no admite campos de cierre'
);
$expectFailure(
    static fn () => $baseCampaign(['status' => BatchRecallCampaignStatus::CANCELLED]),
    'cancelación',
    'Una campaña CANCELLED exige motivo y actor de cancelación'
);

$closed = $campaign->close(8, '2026-12-09T10:00:00+00:00', 'Cierre tras verificar cero objetivos pendientes.');
$assert(
    'close() devuelve una copia CLOSED y deja intacta la campaña original',
    $closed->getStatus() === BatchRecallCampaignStatus::CLOSED
        && $closed->getClosedBy() === 8
        && $closed->getClosureNotes() !== null
        && $campaign->getStatus() === BatchRecallCampaignStatus::ACTIVE
        && $campaign->getClosedBy() === null
);
$expectFailure(
    static fn () => $closed->close(8, '2026-12-09T11:00:00+00:00'),
    'terminal',
    'Una campaña CLOSED no admite un segundo cierre'
);
$expectFailure(
    static fn () => $closed->cancel(8, '2026-12-09T11:00:00+00:00', 'Falsa alarma confirmada por el proveedor.'),
    'terminal',
    'Una campaña CLOSED no admite cancelación'
);

$cancelled = $campaign->cancel(8, '2026-12-09T10:30:00+00:00', 'Falsa alarma confirmada por el proveedor.');
$assert(
    'cancel() devuelve una copia CANCELLED con motivo real congelado',
    $cancelled->getStatus() === BatchRecallCampaignStatus::CANCELLED
        && $cancelled->getCancelReason() === 'Falsa alarma confirmada por el proveedor.'
        && $cancelled->getCancelledBy() === 8
);
$expectFailure(
    static fn () => $campaign->cancel(8, '2026-12-09T10:30:00+00:00', 'Corta'),
    '20',
    'La cancelación exige un motivo de al menos 20 caracteres'
);

$campaignCoordinator = $campaign->toCoordinatorArray();
$campaignRestocker = $campaign->toRestockerArray();
$campaignPublic = $campaign->toPublicArray();
$campaignReport = $campaign->toOfficialReportArray();

$assert(
    'La vista de Coordinación conserva coste, proveedor y autoridad externa',
    $hasKey($campaignCoordinator, 'unit_cost_snapshot_eur')
        && $campaignCoordinator['supplier_reference'] === 'PROV-2026-77'
        && $campaignCoordinator['external_authority_ref'] === 'AESAN-2026-12'
);
$assert(
    'Reponedor y Técnico no reciben coste, proveedor ni referencia de autoridad',
    !$hasKey($campaignRestocker, 'unit_cost_snapshot_eur')
        && !$hasKey($campaignRestocker, 'supplier_reference')
        && !$hasKey($campaignRestocker, 'external_authority_ref')
        && !$hasKey($campaign->toTechnicianArray(), 'unit_cost_snapshot_eur')
);
$assert(
    'La vista pública de sede no filtra lote, motivo interno ni referencias',
    !$hasKey($campaignPublic, 'batch_code')
        && !$hasKey($campaignPublic, 'alert_reason')
        && !$hasKey($campaignPublic, 'supplier_reference')
        && !$hasKey($campaignPublic, 'unit_cost_snapshot_eur')
);
$assert(
    'El Informe A4 oficial conserva lote y motivo, pero ningún importe',
    $campaignReport['batch_code'] === 'L-2026-0041'
        && $campaignReport['alert_reason'] !== ''
        && !$hasKey($campaignReport, 'unit_cost_snapshot_eur')
        && !$hasKey($campaignReport, 'supplier_reference')
);
$assert(
    'jsonSerialize() de la campaña es la vista sin costes',
    !$hasKey($campaign->jsonSerialize(), 'unit_cost_snapshot_eur')
);

echo "\n--- Objetivo en máquina ---\n";

$machineTarget = $baseMachineTarget();
$assert(
    'El objetivo congela máquina, sede, carriles y estado sanitario previo',
    $machineTarget->getMachineCodeSnapshot() === 'VEND-0021'
        && $machineTarget->getLocationNameSnapshot() === 'Sede Central'
        && $machineTarget->getDetectedSlotCodes() === ['A1', 'A2']
        && $machineTarget->getPreRecallSanitaryStatus() === 'OK'
        && $machineTarget->isQuarantineAppliedByRecall()
);
$assert(
    'Los carriles detectados se normalizan, se deduplican y no admiten vacíos',
    $baseMachineTarget(['detectedSlotCodes' => [' A1 ', 'A1', 'b2']])->getDetectedSlotCodes() === ['A1', 'B2']
);
$expectFailure(
    static fn () => $baseMachineTarget(['detectedSlotCodes' => ['A1', '']]),
    'carril',
    'Un carril vacío invalida el objetivo'
);
$expectFailure(
    static fn () => $baseMachineTarget(['estimatedAffectedUnits' => 10001]),
    '10000',
    'Las unidades estimadas quedan dentro de 0..10000'
);
$expectFailure(
    static fn () => $baseMachineTarget(['status' => BatchRecallMachineTargetStatus::RESOLVED]),
    'RESOLVED',
    'Un objetivo RESOLVED exige acta, unidades y responsable'
);

$resolved = $machineTarget->resolve(901, 8, 14.80, 8, '2026-12-09T12:00:00+00:00');
$assert(
    'resolve() devuelve una copia RESOLVED con acta, unidades y pérdida',
    $resolved->getStatus() === BatchRecallMachineTargetStatus::RESOLVED
        && $resolved->getSpoilageRecordId() === 901
        && $resolved->getDiscardedUnitsCount() === 8
        && $resolved->getEstimatedLossEur() === 14.80
        && $machineTarget->getStatus() === BatchRecallMachineTargetStatus::PENDING
);
$expectFailure(
    static fn () => $resolved->resolve(902, 1, 1.85, 8, '2026-12-09T12:30:00+00:00'),
    'PENDING',
    'Un objetivo ya resuelto no admite segunda resolución'
);

$released = $machineTarget->releaseOnCancel();
$assert(
    'releaseOnCancel() libera el objetivo con pérdida cero y sin acta',
    $released->getStatus() === BatchRecallMachineTargetStatus::RELEASED_ON_CANCEL
        && $released->getSpoilageRecordId() === null
        && $released->getEstimatedLossEur() === 0.0
);
$expectFailure(
    static fn () => $released->resolve(903, 1, 1.85, 8, '2026-12-09T12:30:00+00:00'),
    'PENDING',
    'Un objetivo liberado no puede resolverse después'
);

$machineCoordinator = $resolved->toCoordinatorArray();
$assert(
    'Coordinación recibe pérdida y acta; Reponedor y Técnico no reciben importes',
    $hasKey($machineCoordinator, 'estimated_loss_eur')
        && $machineCoordinator['spoilage_record_id'] === 901
        && !$hasKey($resolved->toRestockerArray(), 'estimated_loss_eur')
        && !$hasKey($resolved->toTechnicianArray(), 'estimated_loss_eur')
        && !$hasKey($resolved->jsonSerialize(), 'estimated_loss_eur')
);

echo "\n--- Objetivo en furgoneta ---\n";

$vanTarget = $baseVanTarget();
$assert(
    'El objetivo VAN_STOCK congela reponedor y cantidad detectada',
    $vanTarget->getTargetType() === BatchRecallVanTargetType::VAN_STOCK
        && $vanTarget->getRestockerNameSnapshot() === 'Reponedor de Pruebas'
        && $vanTarget->getDetectedQty() === 4
        && $vanTarget->getVanStockId() === 31
);
$expectFailure(
    static fn () => $baseVanTarget(['vanStockId' => null]),
    'VAN_STOCK',
    'VAN_STOCK exige van_stock_id'
);
$expectFailure(
    static fn () => $baseVanTarget(['loadingOrderItemId' => 77]),
    'VAN_STOCK',
    'VAN_STOCK no admite línea de orden'
);
$expectFailure(
    static fn () => $baseVanTarget(['targetType' => BatchRecallVanTargetType::LOADING_ORDER_ITEM]),
    'orden',
    'LOADING_ORDER_ITEM exige orden, línea y código congelado'
);
$expectFailure(
    static fn () => $baseVanTarget(['detectedQty' => 100000]),
    '99999',
    'La cantidad detectada queda dentro de 0..99999'
);

$vanResolved = $vanTarget->resolveVanStock(
    4,
    false,
    BatchRecallDisposalMethod::RETURN_TO_CENTRAL_BIOHAZARD,
    'https://example.test/evidencia/retirada-lote.jpg',
    'Retirada completa del lote con precinto y traslado a base central.',
    9,
    8,
    '2026-12-09T13:00:00+00:00'
);
$assert(
    'resolveVanStock() cuadra la pérdida con las unidades y el coste congelado',
    $vanResolved->getStatus() === BatchRecallVanTargetStatus::RESOLVED
        && $vanResolved->getWithdrawnUnitsCount() === 4
        && $vanResolved->getEstimatedLossEur() === 7.40
        && $vanResolved->getDisposalMethod() === BatchRecallDisposalMethod::RETURN_TO_CENTRAL_BIOHAZARD
        && $vanTarget->getStatus() === BatchRecallVanTargetStatus::PENDING
);
$vanLocalEvidence = $baseVanTarget()->resolveVanStock(
    4,
    false,
    BatchRecallDisposalMethod::ON_SITE_ORGANIC_SEALED,
    '/uploads/0123456789abcdef0123456789abcdef.png',
    'Retirada completa del lote con evidencia interna y precinto sanitario.',
    9,
    8,
    '2026-12-09T13:10:00+00:00'
);
$assert(
    'resolveVanStock() acepta la ruta interna /uploads/ que devuelve el uploader',
    $vanLocalEvidence->getStatus() === BatchRecallVanTargetStatus::RESOLVED
        && $vanLocalEvidence->getEvidencePhotoUrl() === '/uploads/0123456789abcdef0123456789abcdef.png'
);
$expectFailure(
    static fn () => $vanTarget->resolveVanStock(
        4,
        true,
        BatchRecallDisposalMethod::RETURN_TO_CENTRAL_BIOHAZARD,
        'https://example.test/evidencia/retirada-lote.jpg',
        'Retirada completa del lote con precinto y traslado a base central.',
        9,
        8,
        '2026-12-09T13:00:00+00:00'
    ),
    'vacío',
    'Unidades retiradas y stock vacío son incompatibles'
);
$expectFailure(
    static fn () => $vanTarget->resolveVanStock(
        4,
        false,
        BatchRecallDisposalMethod::ON_SITE_ORGANIC_SEALED,
        'https://example.test/evidencia/retirada-lote.jpg',
        'Nota corta.',
        9,
        8,
        '2026-12-09T13:00:00+00:00'
    ),
    '20',
    'La nota sanitaria exige al menos 20 caracteres reales'
);
$expectFailure(
    static fn () => $vanTarget->resolveVanStock(
        4,
        false,
        BatchRecallDisposalMethod::ON_SITE_ORGANIC_SEALED,
        'no-es-url',
        'Retirada completa del lote con destrucción in situ verificada.',
        9,
        8,
        '2026-12-09T13:00:00+00:00'
    ),
    'foto',
    'La evidencia exige una URL válida (Art. V.5)'
);
$expectFailure(
    static fn () => $vanResolved->resolveVanStock(
        0,
        true,
        BatchRecallDisposalMethod::NOT_APPLICABLE_EMPTY,
        'https://example.test/evidencia/vacia.jpg',
        'Stock vacío confirmado con doble verificación del precinto.',
        9,
        8,
        '2026-12-09T13:30:00+00:00'
    ),
    'PENDING',
    'Un objetivo resuelto no admite segunda resolución'
);

$emptyTarget = $baseVanTarget(['detectedQty' => 0])->resolveVanStock(
    0,
    true,
    BatchRecallDisposalMethod::NOT_APPLICABLE_EMPTY,
    'https://example.test/evidencia/vacia.jpg',
    'Stock vacío confirmado con doble verificación del precinto.',
    9,
    8,
    '2026-12-09T13:40:00+00:00'
);
$assert(
    'El vaciado total se resuelve con pérdida cero y método NOT_APPLICABLE_EMPTY',
    $emptyTarget->isEmptyStockConfirmed()
        && $emptyTarget->getEstimatedLossEur() === 0.0
        && $emptyTarget->getDisposalMethod() === BatchRecallDisposalMethod::NOT_APPLICABLE_EMPTY
);

$orderTarget = $baseVanTarget([
    'targetType' => BatchRecallVanTargetType::LOADING_ORDER_ITEM,
    'vanStockId' => null,
    'loadingOrderId' => 551,
    'loadingOrderItemId' => 552,
    'loadingOrderCodeSnapshot' => 'PLO-2026-9101',
    'detectedQty' => 6,
]);
$orderResolved = $orderTarget->resolveOrderLine(8, '2026-12-09T14:00:00+00:00');
$assert(
    'resolveOrderLine() cierra la línea bloqueada con unidades y pérdida a cero',
    $orderResolved->getStatus() === BatchRecallVanTargetStatus::RESOLVED
        && $orderResolved->getWithdrawnUnitsCount() === 0
        && $orderResolved->getEstimatedLossEur() === 0.0
        && $orderResolved->getDisposalMethod() === BatchRecallDisposalMethod::ORDER_LINE_BLOCKED_CANCELLED
);

$assert(
    'Coordinación recibe la pérdida de furgoneta; Reponedor y Técnico no',
    $hasKey($vanResolved->toCoordinatorArray(), 'estimated_loss_eur')
        && !$hasKey($vanResolved->toRestockerArray(), 'estimated_loss_eur')
        && !$hasKey($vanResolved->toTechnicianArray(), 'estimated_loss_eur')
        && !$hasKey($vanResolved->jsonSerialize(), 'estimated_loss_eur')
);

echo "\n--- Excepciones tipadas ---\n";

$validation = BatchRecallValidationException::invalidBatchCode('SIN-LOTE');
$conflict = BatchRecallConflictException::alreadyActive(41, 'L-2026-0041');
$forbidden = BatchRecallForbiddenException::coordinatorRequired('RESTOCKER');

$assert(
    'Las tres excepciones declaran los códigos HTTP 422/409/403 y códigos estables',
    BatchRecallValidationException::HTTP_STATUS === 422
        && BatchRecallConflictException::HTTP_STATUS === 409
        && BatchRecallForbiddenException::HTTP_STATUS === 403
        && $validation->getHttpStatusCode() === 422
        && $conflict->getHttpStatusCode() === 409
        && $forbidden->getHttpStatusCode() === 403
        && $validation->getErrorCode() === BatchRecallValidationException::INVALID_BATCH_CODE
        && $conflict->getErrorCode() === BatchRecallConflictException::BATCH_RECALL_ALREADY_ACTIVE
        && $forbidden->getErrorCode() === BatchRecallForbiddenException::COORDINATOR_ROLE_REQUIRED
);

$assert(
    'El motivo insuficiente conserva el campo y el mínimo exigido en los detalles',
    BatchRecallValidationException::reasonRequired('alert_reason')->getField() === 'alert_reason'
        && BatchRecallValidationException::reasonRequired('alert_reason')->getDetails()['min_length'] === 20
);

$assert(
    'El conflicto de campaña activa duplicada transporta producto y lote',
    $conflict->getDetails() === ['product_id' => 41, 'batch_code' => 'L-2026-0041']
);

echo "\n--- Acta M29 con origen BATCH_RECALL ---\n";

$assert(
    'SanitarySpoilageRecord declara el origen BATCH_RECALL con etiqueta oficial',
    SanitarySpoilageRecord::QUARANTINE_ORIGIN_BATCH_RECALL === 'BATCH_RECALL'
        && isset(SanitarySpoilageRecord::QUARANTINE_ORIGIN_LABELS[SanitarySpoilageRecord::QUARANTINE_ORIGIN_BATCH_RECALL])
        && SanitarySpoilageRecord::QUARANTINE_ORIGIN_LABELS[SanitarySpoilageRecord::QUARANTINE_ORIGIN_BATCH_RECALL] !== ''
);

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions} | Exitosas: " . ($assertions - $failures) . " | Fallidas: {$failures}\n";

if ($failures === 0) {
    echo " RESULTADO: 100% EN VERDE. T-BRC-03 (dominio del Módulo 41) CERTIFICADA.\n";
    echo "======================================================================\n";
    exit(0);
}

echo " RESULTADO: FALLOS EN EL DOMINIO DEL MÓDULO 41.\n";
echo "======================================================================\n";
exit(1);
