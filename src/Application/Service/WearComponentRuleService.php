<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Repository\MachineComponentWearRepositoryInterface;
use VendGuard\Core\Domain\Repository\TransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Domain\Repository\UsageWearRuleRepositoryInterface;
use VendGuard\Core\Service\UsageWearValidator;
use VendGuard\Infrastructure\Database\PdoTransactionManager;

/**
 * WearComponentRuleService
 *
 * Caso de uso del catálogo de reglas de desgaste (Módulo 40, RF-02, D1, QA-4,
 * Art. III.1–III.3 y Art. V.4).
 *
 * **Gobierno.** Solo `COORDINATOR` crea, edita, da de baja lógica o reactiva.
 * La pareja normalizada `(machine_model_key, component_code)` es la identidad
 * funcional: un duplicado activo responde `409 WEAR_RULE_ALREADY_EXISTS` y un
 * repuesto inexistente o inactivo `422 INVALID_SPARE_PART`.
 *
 * **Inicialización segura.** Tras crear, editar o reactivar una regla activa se
 * garantizan los estados base de todas las máquinas activas del modelo con
 * `ensureBaselineForMachine()`: la primera lectura de una máquina no arrastra
 * histórico previo no monitorizado (RF-02.2).
 *
 * **Reevaluación inmediata.** El servicio recibe un gancho opcional
 * `callable(int $machineId): void` que se invoca por cada máquina afectada
 * dentro de la misma transacción. T-UWM-08 conecta ahí
 * `UsageWearEvaluationService`; así editar un umbral dispara la evaluación sin
 * que este caso de uso conozca las órdenes ni el outbox.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class WearComponentRuleService
{
    private UsageWearRuleRepositoryInterface $ruleRepository;

    private MachineComponentWearRepositoryInterface $wearRepository;

    private UsageWearGatewayInterface $gateway;

    private UsageWearValidator $validator;

    private AuditLogger $auditLogger;

    private TransactionManagerInterface $transactionManager;

    /** @var callable(int):void|null */
    private $reevaluateMachine;

    public function __construct(
        UsageWearRuleRepositoryInterface $ruleRepository,
        MachineComponentWearRepositoryInterface $wearRepository,
        UsageWearGatewayInterface $gateway,
        UsageWearValidator $validator,
        ?AuditLogger $auditLogger = null,
        ?TransactionManagerInterface $transactionManager = null,
        ?callable $reevaluateMachine = null
    ) {
        $this->ruleRepository = $ruleRepository;
        $this->wearRepository = $wearRepository;
        $this->gateway = $gateway;
        $this->validator = $validator;
        $this->auditLogger = $auditLogger ?? new AuditLogger();
        $this->transactionManager = $transactionManager ?? new PdoTransactionManager();
        $this->reevaluateMachine = $reevaluateMachine;
    }

    /**
     * Listado administrativo de Coordinación.
     *
     * @param array<string, mixed> $filters
     * @return array{items:list<MachineWearComponentRule>, total:int}
     */
    public function listRules(array $filters, string $actorRole): array
    {
        $this->validator->assertCoordinator($actorRole);

        return [
            'items' => $this->ruleRepository->findAll($filters),
            'total' => $this->ruleRepository->countAll($filters),
        ];
    }

    public function getRule(int $ruleId, string $actorRole): MachineWearComponentRule
    {
        $this->validator->assertCoordinator($actorRole);
        if ($ruleId <= 0) {
            throw UsageWearValidationException::invalidRule('La regla solicitada no existe.', 'rule_id');
        }

        $rule = $this->ruleRepository->findById($ruleId);
        if ($rule === null) {
            throw UsageWearValidationException::invalidRule('La regla solicitada no existe.', 'rule_id');
        }

        return $rule;
    }

    /**
     * Alta auditada con inicialización base y reevaluación inmediata.
     *
     * @param array<string, mixed> $input
     * @return array{rule:MachineWearComponentRule, affected_machine_ids:list<int>, initialized_states:int}
     */
    public function createRule(
        array $input,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $this->validator->assertCoordinator($actorRole);
        $validated = $this->validator->validateRule($input);
        $this->assertSparePartActive($validated['spare_part_id']);

        if ($this->ruleRepository->existsActiveDuplicate(
            $validated['machine_model_key'],
            $validated['component_code']
        )) {
            throw UsageWearConflictException::duplicateRule(
                $validated['machine_model_key'],
                $validated['component_code']
            );
        }

        return $this->transactionManager->runInTransaction(function () use (
            $validated,
            $actorId,
            $actorRole,
            $actorName
        ): array {
            $rule = $this->ruleRepository->create($this->buildRule($validated, null, $actorId));
            $affected = $this->initializeBaselines($rule->getMachineModelKey());

            $this->audit(
                $rule->getId() ?? 0,
                'WEAR_RULE_CREATED',
                $actorId,
                $actorRole,
                $actorName,
                null,
                $rule->toCoordinatorArray()
            );

            return [
                'rule' => $rule,
                'affected_machine_ids' => $affected['machine_ids'],
                'initialized_states' => $affected['initialized_states'],
            ];
        });
    }

    /**
     * Edición auditada con antes/después, inicialización del modelo vigente y
     * reevaluación inmediata de las máquinas afectadas (QA-4).
     *
     * @param array<string, mixed> $input
     * @return array{rule:MachineWearComponentRule, affected_machine_ids:list<int>, initialized_states:int}
     */
    public function updateRule(
        int $ruleId,
        array $input,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $this->validator->assertCoordinator($actorRole);
        $existing = $this->ruleRepository->findById($ruleId);
        if ($existing === null) {
            throw UsageWearValidationException::invalidRule('La regla solicitada no existe.', 'rule_id');
        }
        if (!$existing->isActive()) {
            throw UsageWearValidationException::invalidRule(
                'Solo puede editarse una regla activa; reactive primero la regla dada de baja.',
                'rule_id',
                ['rule_id' => $ruleId]
            );
        }

        $payload = [
            'machine_model' => array_key_exists('machine_model', $input)
                ? $input['machine_model']
                : $existing->getMachineModel(),
            'component_code' => array_key_exists('component_code', $input)
                ? $input['component_code']
                : $existing->getComponentCode(),
            'component_name' => array_key_exists('component_name', $input)
                ? $input['component_name']
                : $existing->getComponentName(),
            'cycle_limit' => array_key_exists('cycle_limit', $input)
                ? $input['cycle_limit']
                : $existing->getCycleLimit(),
            'warning_threshold_pct' => array_key_exists('warning_threshold_pct', $input)
                ? $input['warning_threshold_pct']
                : $existing->getWarningThresholdPct(),
            'max_interval_days' => array_key_exists('max_interval_days', $input)
                ? $input['max_interval_days']
                : $existing->getMaxIntervalDays(),
            'spare_part_id' => array_key_exists('spare_part_id', $input)
                ? $input['spare_part_id']
                : $existing->getSparePartId(),
            'notes' => array_key_exists('notes', $input)
                ? $input['notes']
                : $existing->getNotes(),
        ];

        $validated = $this->validator->validateRule($payload);
        $this->assertIdentityUnchanged($existing, $validated);
        $this->assertSparePartActive($validated['spare_part_id']);

        if ($this->ruleRepository->existsActiveDuplicate(
            $validated['machine_model_key'],
            $validated['component_code'],
            $ruleId
        )) {
            throw UsageWearConflictException::duplicateRule(
                $validated['machine_model_key'],
                $validated['component_code']
            );
        }

        $before = $existing->toCoordinatorArray();

        return $this->transactionManager->runInTransaction(function () use (
            $validated,
            $ruleId,
            $existing,
            $before,
            $actorId,
            $actorRole,
            $actorName
        ): array {
            $rule = $this->ruleRepository->update($this->buildRule($validated, $existing, $actorId));
            $affected = $this->initializeBaselines($rule->getMachineModelKey());

            $this->audit(
                $rule->getId() ?? $ruleId,
                'WEAR_RULE_UPDATED',
                $actorId,
                $actorRole,
                $actorName,
                $before,
                $rule->toCoordinatorArray()
            );

            return [
                'rule' => $rule,
                'affected_machine_ids' => $affected['machine_ids'],
                'initialized_states' => $affected['initialized_states'],
            ];
        });
    }

    /**
     * Baja lógica auditada. Los estados históricos no se borran: quedan
     * obsoletos y fuera de evaluaciones y KPIs activos (Art. III.1, QA-4).
     */
    public function deactivateRule(
        int $ruleId,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?string $deletedAt = null
    ): bool {
        $this->validator->assertCoordinator($actorRole);
        $existing = $this->ruleRepository->findById($ruleId);
        if ($existing === null) {
            throw UsageWearValidationException::invalidRule('La regla solicitada no existe.', 'rule_id');
        }

        return $this->transactionManager->runInTransaction(function () use (
            $ruleId,
            $existing,
            $actorId,
            $actorRole,
            $actorName,
            $deletedAt
        ): bool {
            $stamp = $deletedAt ?? (new \DateTimeImmutable('now'))->format('Y-m-d H:i:sP');
            if (!$this->ruleRepository->deactivate($ruleId, $actorId, $stamp)) {
                return false;
            }

            $after = $this->ruleRepository->findById($ruleId);
            $afterState = $after?->toCoordinatorArray() ?? $existing->toCoordinatorArray();
            $afterState['is_active'] = false;
            $afterState['deleted_at'] = $stamp;

            $this->audit(
                $ruleId,
                'WEAR_RULE_DEACTIVATED',
                $actorId,
                $actorRole,
                $actorName,
                $existing->toCoordinatorArray(),
                $afterState
            );

            return true;
        });
    }

    /**
     * Reactivación auditada con control de duplicado, repuesto activo,
     * inicialización base y reevaluación inmediata.
     *
     * @return array{rule:MachineWearComponentRule, affected_machine_ids:list<int>, initialized_states:int}
     */
    public function activateRule(
        int $ruleId,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $this->validator->assertCoordinator($actorRole);
        $existing = $this->ruleRepository->findById($ruleId);
        if ($existing === null) {
            throw UsageWearValidationException::invalidRule('La regla solicitada no existe.', 'rule_id');
        }
        if ($existing->isActive()) {
            throw UsageWearValidationException::invalidRule(
                'La regla ya está activa.',
                'rule_id',
                ['rule_id' => $ruleId]
            );
        }

        $this->assertSparePartActive($existing->getSparePartId());
        if ($this->ruleRepository->existsActiveDuplicate(
            $existing->getMachineModelKey(),
            $existing->getComponentCode()
        )) {
            throw UsageWearConflictException::duplicateRule(
                $existing->getMachineModelKey(),
                $existing->getComponentCode()
            );
        }

        $before = $existing->toCoordinatorArray();

        return $this->transactionManager->runInTransaction(function () use (
            $ruleId,
            $before,
            $actorId,
            $actorRole,
            $actorName
        ): array {
            if (!$this->ruleRepository->activate($ruleId, $actorId)) {
                throw UsageWearValidationException::invalidRule(
                    'La regla ya no puede reactivarse en su estado actual.',
                    'rule_id',
                    ['rule_id' => $ruleId]
                );
            }

            $rule = $this->ruleRepository->findById($ruleId);
            if ($rule === null) {
                throw UsageWearValidationException::invalidRule(
                    'La regla reactivada no pudo recuperarse.',
                    'rule_id',
                    ['rule_id' => $ruleId]
                );
            }

            $affected = $this->initializeBaselines($rule->getMachineModelKey());

            $this->audit(
                $ruleId,
                'WEAR_RULE_REACTIVATED',
                $actorId,
                $actorRole,
                $actorName,
                $before,
                $rule->toCoordinatorArray()
            );

            return [
                'rule' => $rule,
                'affected_machine_ids' => $affected['machine_ids'],
                'initialized_states' => $affected['initialized_states'],
            ];
        });
    }

    /**
     * @param array<string, mixed> $validated
     */
    private function buildRule(
        array $validated,
        ?MachineWearComponentRule $existing,
        int $actorId
    ): MachineWearComponentRule {
        return new MachineWearComponentRule(
            $existing?->getId(),
            $validated['machine_model'],
            $validated['component_code'],
            $validated['component_name'],
            $validated['cycle_limit'],
            $validated['warning_threshold_pct'],
            $validated['max_interval_days'],
            $validated['spare_part_id'],
            $validated['notes'],
            true,
            $existing?->getCreatedBy() ?? $actorId,
            $actorId,
            $existing?->getCreatedAt(),
            $existing?->getUpdatedAt(),
            null
        );
    }

    /**
     * @return array{machine_ids:list<int>, initialized_states:int}
     */
    private function initializeBaselines(string $machineModelKey): array
    {
        $machineIds = $this->gateway->findActiveMachineIdsByModelKey($machineModelKey);
        $created = 0;

        foreach ($machineIds as $machineId) {
            $before = count($this->wearRepository->findByMachine($machineId));
            $states = $this->wearRepository->ensureBaselineForMachine($machineId);
            $created += max(0, count($states) - $before);
        }

        foreach ($machineIds as $machineId) {
            if ($this->reevaluateMachine !== null) {
                ($this->reevaluateMachine)($machineId);
            }
        }

        return ['machine_ids' => $machineIds, 'initialized_states' => $created];
    }

    /**
     * La identidad funcional `(machine_model_key, component_code)` de una regla
     * activa es inmutable: sus estados y órdenes vivas cuelgan del mismo
     * `rule_id`. Para otra identidad, baja lógica y alta nueva.
     *
     * @param array<string, mixed> $validated
     */
    private function assertIdentityUnchanged(
        MachineWearComponentRule $existing,
        array $validated
    ): void {
        if ($validated['machine_model_key'] !== $existing->getMachineModelKey()) {
            throw UsageWearConflictException::ruleIdentityImmutable(
                'machine_model',
                $existing->getMachineModelKey(),
                (string)$validated['machine_model_key']
            );
        }

        if ($validated['component_code'] !== $existing->getComponentCode()) {
            throw UsageWearConflictException::ruleIdentityImmutable(
                'component_code',
                $existing->getComponentCode(),
                (string)$validated['component_code']
            );
        }
    }

    private function assertSparePartActive(?int $sparePartId): void
    {
        if ($sparePartId === null) {
            return;
        }

        if ($this->gateway->findActiveSparePart($sparePartId) === null) {
            throw UsageWearValidationException::invalidSparePart($sparePartId);
        }
    }

    /**
     * @param array<string, mixed>|null $previous
     * @param array<string, mixed> $current
     */
    private function audit(
        int $ruleId,
        string $action,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?array $previous,
        array $current
    ): void {
        $this->auditLogger->logEvent(new AuditEvent(
            null,
            AuditEvent::ENTITY_WEAR_COMPONENT_RULE,
            $ruleId,
            $action,
            $actorId,
            $actorRole,
            $actorName,
            $previous,
            $current
        ));
    }
}
