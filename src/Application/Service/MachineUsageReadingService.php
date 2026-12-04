<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use DateTimeImmutable;
use DateTimeZone;
use PDOException;
use VendGuard\Core\Domain\Enum\UsageReadingDeltaSource;
use VendGuard\Core\Domain\Enum\UsageReadingSource;
use VendGuard\Core\Domain\Enum\UsageReadingStatus;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Exception\UsageWearForbiddenException;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineUsageReading;
use VendGuard\Core\Domain\Repository\MachineComponentWearRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineUsageReadingRepositoryInterface;
use VendGuard\Core\Domain\Repository\SavepointTransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UsageReadingRecorderInterface;
use VendGuard\Core\Domain\Repository\TransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UsageWearMachineEvaluatorInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Service\UsageCycleDeltaCalculator;
use VendGuard\Core\Service\UsageWearValidator;
use VendGuard\Infrastructure\Database\PdoTransactionManager;

/**
 * MachineUsageReadingService
 *
 * Caso de uso del libro mayor de lecturas de desgaste (Módulo 40, RF-03,
 * RF-06.1, QA-1–QA-3, QA-5, Art. III.3 y Art. V.1).
 *
 * **Ingesta unificada.** `recordManualReading()` cubre Reponedor, Técnico y
 * Coordinación; `recordDexReading()` cubre el volcado M39 y
 * `recordEstimatedReading()` el respaldo M34 solo `UNIT`. Las tres ramas
 * comparten el cálculo de delta, la transacción corta con `FOR UPDATE`, la
 * inicialización base y la actualización de estados sin doble conteo.
 *
 * **Idempotencia.** `(recorded_by, client_mutation_id)` para Offline M24,
 * `dex_audit_id` para M39 y `restock_visit_id` para M34. Un replay devuelve la
 * fila original con `idempotent_replay = true`; reutilizar la mutación sobre
 * otra máquina responde `409 CLIENT_MUTATION_ID_ALREADY_USED`.
 *
 * **Códigos.** La reserva `USR-AAAA-NNNN` se reintenta de forma acotada ante
 * colisiones transitorias `23505` (QA-5), sin confundir la colisión del código
 * con la de una clave de idempotencia.
 *
 * **Anulación.** Solo Coordinación y solo lecturas `MANUAL_*` activas. La fila
 * pasa a `VOIDED`, se descuenta su delta del estado (con suelo cero) y se
 * reposiciona el ancla exacta al predecesor válido (QA-2).
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class MachineUsageReadingService implements UsageReadingRecorderInterface
{
    private const CODE_RETRY_ATTEMPTS = 5;

    private MachineUsageReadingRepositoryInterface $readingRepository;

    private MachineComponentWearRepositoryInterface $wearRepository;

    private UsageWearGatewayInterface $gateway;

    private UsageWearValidator $validator;

    private UsageCycleDeltaCalculator $calculator;

    private AuditLogger $auditLogger;

    private TransactionManagerInterface $transactionManager;

    private ?UsageWearMachineEvaluatorInterface $wearEvaluator;

    public function __construct(
        MachineUsageReadingRepositoryInterface $readingRepository,
        MachineComponentWearRepositoryInterface $wearRepository,
        UsageWearGatewayInterface $gateway,
        UsageWearValidator $validator,
        UsageCycleDeltaCalculator $calculator,
        ?AuditLogger $auditLogger = null,
        ?TransactionManagerInterface $transactionManager = null,
        ?UsageWearMachineEvaluatorInterface $wearEvaluator = null
    ) {
        $this->readingRepository = $readingRepository;
        $this->wearRepository = $wearRepository;
        $this->gateway = $gateway;
        $this->validator = $validator;
        $this->calculator = $calculator;
        $this->auditLogger = $auditLogger ?? new AuditLogger();
        $this->transactionManager = $transactionManager ?? new PdoTransactionManager();
        $this->wearEvaluator = $wearEvaluator;
    }

    /**
     * Captura manual en unidades (RF-03.2).
     *
     * @param array<string, mixed> $input
     * @return array{reading:MachineUsageReading, idempotent_replay:bool, state_updates:int}
     */
    public function recordManualReading(
        array $input,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $machineId = $this->positiveInt($input['machine_id'] ?? null, 'machine_id');
        $counterValue = $this->integer($input['counter_value'] ?? null, 'counter_value');
        $capturedAt = $this->validator->assertCapturedAtAllowed(
            $this->requiredString($input['captured_at'] ?? null, 'captured_at')
        );
        $isCounterReset = $this->boolean($input['is_counter_reset'] ?? false);
        $counterResetNotes = $this->nullableString($input['counter_reset_notes'] ?? null);
        $clientMutationId = $this->nullableString($input['client_mutation_id'] ?? null);
        $notes = $this->nullableString($input['notes'] ?? null);

        if ($clientMutationId !== null) {
            $existing = $this->readingRepository->findByClientMutationId($actorId, $clientMutationId);
            if ($existing !== null) {
                return $this->replay($existing, $machineId);
            }
        }

        return $this->transactionManager->runInTransaction(function () use (
            $input,
            $machineId,
            $counterValue,
            $capturedAt,
            $isCounterReset,
            $counterResetNotes,
            $clientMutationId,
            $notes,
            $actorId,
            $actorRole,
            $actorName
        ): array {
            $context = $this->lockActiveMachine($machineId);

            // La pre-consulta de idempotencia ocurre antes de abrir la unidad de
            // trabajo; otra conexión puede haber insertado la misma mutación
            // mientras esta esperaba el cerrojo de la máquina. Revalidar aquí
            // convierte la carrera en un replay y evita un 23505 innecesario.
            if ($clientMutationId !== null) {
                $existing = $this->readingRepository->findByClientMutationId($actorId, $clientMutationId);
                if ($existing !== null) {
                    return $this->replay($existing, $machineId);
                }
            }

            $perimeter = $this->gateway->findActorPerimeter($actorId, $machineId);
            if ($perimeter === null || !(bool)($perimeter['actor_is_active'] ?? false)) {
                throw UsageWearValidationException::invalidReading(
                    'El actor no existe o está inactivo para registrar la lectura.',
                    'actor_id',
                    ['actor_id' => $actorId]
                );
            }

            $databaseRole = (string)($perimeter['actor_role'] ?? $actorRole);
            $covered = strtoupper($databaseRole) === 'RESTOCKER'
                ? (bool)($perimeter['is_covered_restocker'] ?? false)
                : (bool)($perimeter['is_covered_technician'] ?? false);

            $sourceValue = $this->validator->authorizeManualReading(
                $databaseRole,
                $covered,
                $machineId,
                (string)($context['sanitary_status'] ?? 'OPERATIONAL'),
                (bool)($context['has_open_thermal_breakdown'] ?? false)
            );
            $source = UsageReadingSource::from($sourceValue);
            $links = $this->resolveManualReadingLinks(
                $input,
                $machineId,
                strtoupper($databaseRole),
                $actorId
            );

            $this->wearRepository->ensureBaselineForMachine($machineId);
            $history = $this->readingRepository->findHistoryByMachine($machineId, ['status' => 'ACTIVE']);

            $delta = $this->calculator->calculateExactDelta(
                $source,
                $counterValue,
                $capturedAt,
                $history,
                null,
                $isCounterReset,
                $counterResetNotes
            );

            $replayed = false;
            $created = $this->persistWithCodeRetry(
                fn (string $readingCode): MachineUsageReading => new MachineUsageReading(
                    null,
                    $readingCode,
                    $machineId,
                    (string)($context['machine_code'] ?? ''),
                    $source,
                    $counterValue,
                    $delta['delta_cycles'],
                    $delta['delta_source'],
                    $capturedAt,
                    UsageReadingStatus::ACTIVE,
                    $delta['previous_reading_id'],
                    $delta['is_counter_reset'],
                    $delta['counter_reset_notes'],
                    $delta['out_of_order'],
                    false,
                    null,
                    $links['restock_visit_id'],
                    $links['cash_collection_id'],
                    $links['incident_id'],
                    null,
                    $actorId,
                    strtoupper($databaseRole),
                    trim($actorName),
                    $notes,
                    $clientMutationId
                ),
                fn (): ?MachineUsageReading => $clientMutationId === null
                    ? null
                    : $this->readingRepository->findByClientMutationId($actorId, $clientMutationId),
                $replayed
            );

            if ($replayed) {
                return $this->replay($created, $machineId);
            }

            $stateUpdates = $this->applyExactReading($created, $delta['should_update_state']);

            $this->triggerWearEvaluation($created);

            $this->audit(
                $created->getId() ?? 0,
                'USAGE_READING_RECORDED',
                $actorId,
                $actorRole,
                $actorName,
                null,
                $created->toCoordinatorArray()
            );

            return [
                'reading' => $created,
                'idempotent_replay' => false,
                'state_updates' => $stateUpdates,
            ];
        });
    }

    /**
     * Valida y bloquea los vínculos M34/M35/M16 de una lectura manual.
     *
     * Los tres destinos deben existir y pertenecer a la máquina. En la puerta
     * del Reponedor, la visita y la recaudación también deben ser suyas;
     * Técnico y Coordinación conservan el acceso forense. Los cerrojos se
     * toman dentro de la misma transacción que el alta para que el destino no
     * pueda cambiar entre la comprobación y el `INSERT`.
     *
     * @param array<string, mixed> $input
     * @return array{restock_visit_id: int|null, cash_collection_id: int|null, incident_id: int|null}
     */
    private function resolveManualReadingLinks(
        array $input,
        int $machineId,
        string $role,
        int $actorId
    ): array {
        $links = [
            'restock_visit_id' => $this->nullablePositiveInt($input['restock_visit_id'] ?? null),
            'cash_collection_id' => $this->nullablePositiveInt($input['cash_collection_id'] ?? null),
            'incident_id' => $this->nullablePositiveInt($input['incident_id'] ?? null),
        ];

        $targets = $this->gateway->lockReadingLinkTargets(
            $machineId,
            $links['restock_visit_id'],
            $links['cash_collection_id'],
            $links['incident_id']
        );

        $visit = $targets['restock_visit'];
        if ($links['restock_visit_id'] !== null) {
            if ($visit === null) {
                throw UsageWearValidationException::invalidReading(
                    'La visita de reposición vinculada no existe o pertenece a otra máquina.',
                    'restock_visit_id',
                    [
                        'restock_visit_id' => $links['restock_visit_id'],
                        'machine_id' => $machineId,
                    ]
                );
            }
            if ($role === 'RESTOCKER' && (int)($visit['restocker_id'] ?? 0) !== $actorId) {
                throw UsageWearForbiddenException::accessForbidden(
                    'La visita de reposición vinculada pertenece a otro Reponedor.',
                    [
                        'field' => 'restock_visit_id',
                        'restock_visit_id' => $links['restock_visit_id'],
                        'restocker_id' => (int)($visit['restocker_id'] ?? 0),
                        'actor_id' => $actorId,
                    ]
                );
            }
        }

        $collection = $targets['cash_collection'];
        if ($links['cash_collection_id'] !== null) {
            if ($collection === null) {
                throw UsageWearValidationException::invalidReading(
                    'La recaudación vinculada no existe o pertenece a otra máquina.',
                    'cash_collection_id',
                    [
                        'cash_collection_id' => $links['cash_collection_id'],
                        'machine_id' => $machineId,
                    ]
                );
            }
            if ($role === 'RESTOCKER' && (int)($collection['restocker_id'] ?? 0) !== $actorId) {
                throw UsageWearForbiddenException::accessForbidden(
                    'La recaudación vinculada pertenece a otro Reponedor.',
                    [
                        'field' => 'cash_collection_id',
                        'cash_collection_id' => $links['cash_collection_id'],
                        'restocker_id' => (int)($collection['restocker_id'] ?? 0),
                        'actor_id' => $actorId,
                    ]
                );
            }
        }

        if ($links['incident_id'] !== null && $targets['incident'] === null) {
            throw UsageWearValidationException::invalidReading(
                'La incidencia vinculada no existe, está borrada o pertenece a otra máquina.',
                'incident_id',
                [
                    'incident_id' => $links['incident_id'],
                    'machine_id' => $machineId,
                ]
            );
        }

        return $links;
    }

    /**
     * Ingesta automática del volcado `.dex` M39 (RF-03.1, QA-3).
     *
     * @param array<string, mixed> $input
     * @return array{reading:MachineUsageReading, idempotent_replay:bool, state_updates:int}
     */
    public function recordDexReading(array $input): array
    {
        $dexAuditId = $this->positiveInt($input['dex_audit_id'] ?? null, 'dex_audit_id');
        $dex = $this->gateway->findDexAuditState($dexAuditId);
        if ($dex === null) {
            throw UsageWearValidationException::invalidReading(
                'El volcado .dex no existe.',
                'dex_audit_id',
                ['dex_audit_id' => $dexAuditId]
            );
        }
        $machineId = $this->positiveInt($input['machine_id'] ?? $dex['machine_id'] ?? null, 'machine_id');
        if ($machineId !== (int)$dex['machine_id']) {
            throw UsageWearValidationException::invalidReading(
                'El volcado .dex pertenece a otra máquina.',
                'machine_id',
                ['machine_id' => $machineId]
            );
        }

        $existing = $this->readingRepository->findByDexAuditId($dexAuditId);
        if ($existing !== null) {
            return $this->replay($existing, $machineId);
        }

        if ((string)($dex['status'] ?? '') !== 'ACTIVE') {
            throw UsageWearValidationException::invalidReading(
                'Solo un volcado .dex ACTIVE puede generar una lectura; el volcado está anulado o no es válido.',
                'dex_audit_id',
                ['dex_audit_id' => $dexAuditId]
            );
        }

        $counterValue = $this->integer($dex['total_vend_units'] ?? null, 'counter_value');
        $capturedAt = $this->validator->assertCapturedAtAllowed((string)($dex['captured_at'] ?? ''));
        $dexResetVendUnits = $this->nullableInteger(
            $dex['va1_reset_vend_units'] ?? null,
            'va1_reset_vend_units'
        );
        $restockVisitId = $this->nullablePositiveInt($dex['restock_visit_id'] ?? null);
        $cashCollectionId = $this->nullablePositiveInt($dex['cash_collection_id'] ?? null);
        $incidentId = $this->nullablePositiveInt($dex['incident_id'] ?? null);

        return $this->transactionManager->runInTransaction(function () use (
            $dexAuditId,
            $machineId,
            $counterValue,
            $capturedAt,
            $dexResetVendUnits,
            $restockVisitId,
            $cashCollectionId,
            $incidentId
        ): array {
            $context = $this->lockActiveMachine($machineId);
            $this->wearRepository->ensureBaselineForMachine($machineId);
            $history = $this->readingRepository->findHistoryByMachine($machineId, ['status' => 'ACTIVE']);

            $delta = $this->calculator->calculateExactDelta(
                UsageReadingSource::DEX_AUDIT,
                $counterValue,
                $capturedAt,
                $history,
                $dexResetVendUnits
            );

            $replayed = false;
            $created = $this->persistWithCodeRetry(
                fn (string $readingCode): MachineUsageReading => new MachineUsageReading(
                    null,
                    $readingCode,
                    $machineId,
                    (string)($context['machine_code'] ?? ''),
                    UsageReadingSource::DEX_AUDIT,
                    $counterValue,
                    $delta['delta_cycles'],
                    $delta['delta_source'],
                    $capturedAt,
                    UsageReadingStatus::ACTIVE,
                    $delta['previous_reading_id'],
                    $delta['is_counter_reset'],
                    null,
                    $delta['out_of_order'],
                    false,
                    $dexAuditId,
                    $restockVisitId,
                    $cashCollectionId,
                    $incidentId,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null
                ),
                fn (): ?MachineUsageReading => $this->readingRepository->findByDexAuditId($dexAuditId),
                $replayed
            );

            if ($replayed) {
                return $this->replay($created, $machineId);
            }

            $stateUpdates = $this->applyExactReading($created, $delta['should_update_state']);

            $this->triggerWearEvaluation($created);

            return [
                'reading' => $created,
                'idempotent_replay' => false,
                'state_updates' => $stateUpdates,
            ];
        });
    }

    /**
     * Respaldo M34 solo `UNIT`. Devuelve `null` cuando la primera visita, el
     * consumo cero, la ausencia de lectura exacta o una visita fuera de orden
     * no deben inventar ciclos (RF-03.3, QA-3).
     *
     * @param array<string, mixed> $input
     * @return array{reading:MachineUsageReading, idempotent_replay:bool, state_updates:int}|null
     */
    public function recordEstimatedReading(array $input): ?array
    {
        $visitId = $this->positiveInt($input['restock_visit_id'] ?? null, 'restock_visit_id');
        $visit = $this->gateway->findRestockVisitState($visitId);
        if ($visit === null) {
            throw UsageWearValidationException::invalidReading(
                'La visita M34 no existe.',
                'restock_visit_id',
                ['restock_visit_id' => $visitId]
            );
        }

        $machineId = $this->positiveInt($input['machine_id'] ?? $visit['machine_id'] ?? null, 'machine_id');
        if ($machineId !== (int)$visit['machine_id']) {
            throw UsageWearValidationException::invalidReading(
                'La visita M34 pertenece a otra máquina.',
                'machine_id',
                ['machine_id' => $machineId]
            );
        }
        if ((string)($visit['status'] ?? '') !== 'COMPLETED') {
            throw UsageWearValidationException::invalidReading(
                'Solo una visita M34 COMPLETED puede respaldar una estimación.',
                'restock_visit_id',
                ['restock_visit_id' => $visitId]
            );
        }

        $existing = $this->readingRepository->findByRestockVisitId($visitId);
        if ($existing !== null) {
            return $this->replay($existing, $machineId);
        }

        // Una lectura exacta vigente dentro de la visita ya representa el acto;
        // estimar de nuevo sumaría ciclos provisionales sobre el mismo periodo.
        if ($this->gateway->hasExactUsageReadingForRestockVisit($visitId)) {
            return null;
        }

        $deltaCycles = $this->integer($input['delta_cycles'] ?? null, 'delta_cycles');
        if ($deltaCycles <= 0) {
            return null;
        }
        if (!$this->gateway->hasPreviousCompletedRestockVisit($visitId)) {
            return null;
        }

        $capturedAt = $this->requiredString(
            $input['captured_at'] ?? $visit['completed_at'] ?? null,
            'captured_at'
        );

        return $this->transactionManager->runInTransaction(function () use (
            $input,
            $visitId,
            $machineId,
            $deltaCycles,
            $capturedAt
        ): ?array {
            $context = $this->lockActiveMachine($machineId);
            $this->wearRepository->ensureBaselineForMachine($machineId);

            $previous = $this->readingRepository->findLatestActiveExactByMachine($machineId);
            if ($previous === null) {
                return null;
            }
            $outOfOrder = $this->timestamp($capturedAt) <= $this->timestamp($previous->getCapturedAt());

            $replayed = false;
            $created = $this->persistWithCodeRetry(
                fn (string $readingCode): MachineUsageReading => new MachineUsageReading(
                    null,
                    $readingCode,
                    $machineId,
                    (string)($context['machine_code'] ?? ''),
                    UsageReadingSource::RESTOCK_ESTIMATED,
                    null,
                    $outOfOrder ? 0 : $deltaCycles,
                    $outOfOrder ? UsageReadingDeltaSource::OUT_OF_ORDER_IGNORED : UsageReadingDeltaSource::ESTIMATED_UNITS,
                    $capturedAt,
                    UsageReadingStatus::ACTIVE,
                    $outOfOrder ? null : $previous->getId(),
                    false,
                    null,
                    $outOfOrder,
                    true,
                    null,
                    $visitId,
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    $this->nullableString($input['notes'] ?? null),
                    null
                ),
                fn (): ?MachineUsageReading => $this->readingRepository->findByRestockVisitId($visitId),
                $replayed
            );

            if ($replayed) {
                return $this->replay($created, $machineId);
            }

            $stateUpdates = 0;
            foreach ($outOfOrder ? [] : $this->wearRepository->findActiveForMachine($machineId) as $state) {
                $updated = $this->calculator->accumulateEstimatedReading(
                    $state,
                    $deltaCycles,
                    $created->getId() ?? 0,
                    $capturedAt
                );
                if ($this->wearRepository->update($updated)) {
                    $stateUpdates++;
                }
            }

            $this->triggerWearEvaluation($created);

            return [
                'reading' => $created,
                'idempotent_replay' => false,
                'state_updates' => $stateUpdates,
            ];
        });
    }

    /**
     * Anulación lógica `ACTIVE → VOIDED` de una lectura manual (RF-03.2.4,
     * QA-2, Art. III.3 y V.1).
     *
     * @return array{reading:MachineUsageReading, state_updates:int}
     */
    public function voidReading(
        int $readingId,
        string $voidReason,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $this->validator->assertCoordinator($actorRole);
        $cleanReason = $this->validator->validateReason('void_reason', $voidReason);

        return $this->transactionManager->runInTransaction(function () use (
            $readingId,
            $cleanReason,
            $actorId,
            $actorRole,
            $actorName
        ): array {
            $reading = $this->readingRepository->findById($readingId);
            if ($reading === null) {
                throw UsageWearValidationException::invalidReading(
                    'La lectura solicitada no existe.',
                    'reading_id',
                    ['reading_id' => $readingId]
                );
            }
            if ($reading->getStatus()->isVoided()) {
                throw UsageWearConflictException::readingAlreadyVoided($readingId);
            }
            if (!$reading->isManual()) {
                throw UsageWearConflictException::readingNotVoidable(
                    $readingId,
                    $reading->getSource()->value
                );
            }

            $this->lockActiveMachine($reading->getMachineId());
            $voidedAt = $this->voidInstant($reading->getCapturedAt(), $reading->getCreatedAt());
            $voided = $reading->withVoid($cleanReason, $actorId, $actorName, $voidedAt);

            if (!$this->readingRepository->void($voided)) {
                throw UsageWearConflictException::readingAlreadyVoided($readingId);
            }

            $stateUpdates = $this->adjustStatesAfterVoid($reading);

            $this->audit(
                $readingId,
                'USAGE_READING_VOIDED',
                $actorId,
                $actorRole,
                $actorName,
                $reading->toCoordinatorArray(),
                $voided->toCoordinatorArray()
            );

            return ['reading' => $voided, 'state_updates' => $stateUpdates];
        });
    }

    private function applyExactReading(MachineUsageReading $reading, bool $shouldUpdateState): int
    {
        if (!$shouldUpdateState) {
            return 0;
        }

        $updates = 0;
        foreach ($this->wearRepository->findActiveForMachine($reading->getMachineId()) as $state) {
            // Tras un reseteo el estado no conserva ancla exacta: el primer
            // corte posterior solo reancla y no puede sumar ciclos anteriores
            // al mantenimiento (PR26-06). Una captura anterior al reseteo no
            // puede convertirse en el ancla nueva. La línea base inicial no
            // exige este corte: conserva el delta que ya trae la lectura.
            $pendingReset = !$state->hasExactCycleSource()
                && !$state->getLastResetSource()->isInitial();
            if ($pendingReset
                && $this->timestamp($reading->getCapturedAt()) < $this->timestamp($state->getLastResetAt())) {
                continue;
            }
            $deltaCycles = $pendingReset ? 0 : $reading->getDeltaCycles();
            $updated = $this->calculator->consolidateExactReading(
                $state,
                $deltaCycles,
                $reading->getId() ?? 0,
                $reading->getCapturedAt()
            );
            if ($this->wearRepository->update($updated)) {
                $updates++;
            }
        }

        return $updates;
    }

    /**
     * RF-04.2: toda lectura aplicada con delta positivo reevalúa el desgaste en
     * la misma transacción. Las lecturas fuera de orden o sin delta no disparan.
     */
    private function triggerWearEvaluation(MachineUsageReading $reading): void
    {
        if ($this->wearEvaluator === null || $reading->isOutOfOrder() || $reading->getDeltaCycles() <= 0) {
            return;
        }

        $this->wearEvaluator->evaluateMachine($reading->getMachineId());
    }

    private function adjustStatesAfterVoid(MachineUsageReading $reading): int
    {
        if ($reading->isOutOfOrder()) {
            return 0;
        }

        $history = $this->readingRepository->findHistoryByMachine(
            $reading->getMachineId(),
            ['status' => 'ACTIVE', 'to' => $reading->getCapturedAt()]
        );

        $previous = $this->findPreviousExact($history, $reading);
        $updates = 0;

        foreach ($this->wearRepository->findActiveForMachine($reading->getMachineId()) as $state) {
            if ($this->timestamp($reading->getCapturedAt()) < $this->timestamp($state->getLastResetAt())) {
                continue;
            }

            $wasAnchor = $state->getLastExactReadingId() === $reading->getId();
            $anchorId = $wasAnchor ? $previous?->getId() : $state->getLastExactReadingId();
            $anchorAt = $wasAnchor ? $previous?->getCapturedAt() : $state->getLastExactReadingAt();

            $updated = new MachineComponentWearState(
                $state->getId(),
                $state->getMachineId(),
                $state->getRuleId(),
                $state->getLastResetAt(),
                max(0, $state->getExactCyclesSinceReset() - $reading->getDeltaCycles()),
                $state->getProvisionalEstimatedCycles(),
                $wasAnchor ? $previous !== null : $state->hasExactCycleSource(),
                $anchorId,
                $anchorAt,
                $state->getLastReadingId(),
                $state->getLastReadingAt(),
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

            if ($this->wearRepository->update($updated)) {
                $updates++;
            }
        }

        return $updates;
    }

    /**
     * @param list<MachineUsageReading> $history
     */
    private function findPreviousExact(array $history, MachineUsageReading $reading): ?MachineUsageReading
    {
        $readingAt = $this->timestamp($reading->getCapturedAt());
        $readingId = $reading->getId() ?? 0;
        $candidates = [];

        foreach ($history as $candidate) {
            if ($candidate->getId() === $readingId
                || !$candidate->isActive()
                || $candidate->isEstimated()
                || $candidate->isOutOfOrder()) {
                continue;
            }

            $candidateAt = $this->timestamp($candidate->getCapturedAt());
            if ($candidateAt < $readingAt
                || ($candidateAt === $readingAt && ($candidate->getId() ?? 0) < $readingId)) {
                $candidates[] = $candidate;
            }
        }

        usort(
            $candidates,
            static fn (MachineUsageReading $left, MachineUsageReading $right): int =>
                $right->getCapturedAt() <=> $left->getCapturedAt()
                ?: ($right->getId() ?? 0) <=> ($left->getId() ?? 0)
        );

        return $candidates[0] ?? null;
    }

    /**
     * Reserva de código con reintento acotado ante `23505` (QA-5).
     *
     * @param callable(string):MachineUsageReading $factory
     * @param callable():?MachineUsageReading $replayResolver
     * @return MachineUsageReading
     */
    private function persistWithCodeRetry(
        callable $factory,
        callable $replayResolver,
        bool &$replayed
    ): MachineUsageReading {
        $replayed = false;

        for ($attempt = 1; $attempt <= self::CODE_RETRY_ATTEMPTS; $attempt++) {
            $code = $this->readingRepository->nextReadingCode((int)(new DateTimeImmutable('now'))->format('Y'));
            $reading = $factory($code);

            try {
                $insert = fn (): MachineUsageReading => $this->readingRepository->create($reading);

                // PostgreSQL aborta la transacción completa tras un 23505. El
                // savepoint acota el intento fallido para poder resolver la
                // idempotencia o reintentar con otro reading_code.
                return $this->transactionManager instanceof SavepointTransactionManagerInterface
                    ? $this->transactionManager->runInSavepoint($insert)
                    : $insert();
            } catch (PDOException $exception) {
                if ((string)$exception->getCode() !== '23505') {
                    throw $exception;
                }

                $existing = $replayResolver();
                if ($existing !== null) {
                    $replayed = true;

                    return $existing;
                }

                if ($this->readingRepository->findByReadingCode($code) === null) {
                    throw $exception;
                }
            }
        }

        throw UsageWearConflictException::readingCodeExhausted(self::CODE_RETRY_ATTEMPTS);
    }

    /**
     * @return array{reading:MachineUsageReading, idempotent_replay:true, state_updates:0}
     */
    private function replay(MachineUsageReading $existing, int $machineId): array
    {
        if ($existing->getMachineId() !== $machineId) {
            throw UsageWearConflictException::clientMutationIdAlreadyUsed(
                (string)($existing->getClientMutationId() ?? '')
            );
        }

        return [
            'reading' => $existing,
            'idempotent_replay' => true,
            'state_updates' => 0,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function lockActiveMachine(int $machineId): array
    {
        $context = $this->gateway->lockMachine($machineId);
        if ($context === null) {
            throw UsageWearValidationException::invalidReading(
                'La máquina no existe.',
                'machine_id',
                ['machine_id' => $machineId]
            );
        }
        if (!(bool)($context['is_active'] ?? false) || ($context['deleted_at'] ?? null) !== null) {
            throw UsageWearValidationException::invalidReading(
                'La máquina está inactiva o dada de baja; no admite lecturas.',
                'machine_id',
                ['machine_id' => $machineId]
            );
        }

        return $context;
    }

    private function voidInstant(string $capturedAt, ?string $createdAt = null): string
    {
        $utc = new DateTimeZone('UTC');
        $captured = (new DateTimeImmutable($capturedAt))->setTimezone($utc);
        $now = new DateTimeImmutable('now', $utc);
        $moment = $now >= $captured ? $now : $captured;

        // Microsegundos: la fila nace con la marca de la base y la anulación
        // inmediata debe seguir siendo posterior a `created_at`. El reloj del
        // contenedor puede adelantar unos segundos al de PHP; en ese caso el
        // alta de la fila es el suelo del instante de anulación.
        if ($createdAt !== null && trim($createdAt) !== '') {
            $created = (new DateTimeImmutable(trim($createdAt)))->setTimezone($utc);
            if ($created > $moment) {
                $moment = $created;
            }
        }

        return $moment->format('Y-m-d H:i:s.uP');
    }

    private function timestamp(string $value): int
    {
        return (new DateTimeImmutable(trim($value)))->getTimestamp();
    }

    /**
     * @param array<string, mixed>|null $previous
     * @param array<string, mixed> $current
     */
    private function audit(
        int $entityId,
        string $action,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?array $previous,
        array $current
    ): void {
        $this->auditLogger->logEvent(new AuditEvent(
            null,
            AuditEvent::ENTITY_MACHINE_USAGE_READING,
            $entityId,
            $action,
            $actorId,
            $actorRole,
            $actorName,
            $previous,
            $current
        ));
    }

    private function positiveInt(mixed $value, string $field): int
    {
        $parsed = $this->integer($value, $field);
        if ($parsed <= 0) {
            throw UsageWearValidationException::invalidReading(
                sprintf('%s debe ser un identificador positivo.', $field),
                $field,
                [$field => $parsed]
            );
        }

        return $parsed;
    }

    private function nullablePositiveInt(mixed $value): ?int
    {
        if ($value === null || $value === '') {
            return null;
        }

        $parsed = (int)$value;

        return $parsed > 0 ? $parsed : null;
    }

    private function integer(mixed $value, string $field): int
    {
        if (is_int($value)) {
            return $value;
        }
        if (is_string($value) && preg_match('/^-?\d+$/', trim($value)) === 1) {
            return (int)trim($value);
        }

        throw UsageWearValidationException::invalidReading(
            sprintf('%s debe ser un entero.', $field),
            $field,
            [$field => $value]
        );
    }

    private function nullableInteger(mixed $value, string $field): ?int
    {
        if ($value === null || $value === '') {
            return null;
        }

        return $this->integer($value, $field);
    }

    private function boolean(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }

        return filter_var($value, FILTER_VALIDATE_BOOL);
    }

    private function requiredString(mixed $value, string $field): string
    {
        if (!is_string($value) || trim($value) === '') {
            throw UsageWearValidationException::invalidReading(
                sprintf('%s es obligatorio.', $field),
                $field
            );
        }

        return trim($value);
    }

    private function nullableString(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        } elseif (!is_string($value)) {
            return null;
        }

        $clean = trim($value);

        return $clean === '' ? null : $clean;
    }
}
