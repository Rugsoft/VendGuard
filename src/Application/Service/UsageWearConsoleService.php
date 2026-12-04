<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use DateTimeImmutable;
use DateTimeZone;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Repository\MachineComponentWearRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineUsageReadingRepositoryInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Domain\Repository\UsageWearRuleRepositoryInterface;
use VendGuard\Core\Service\UsageWearValidator;
use VendGuard\Core\Service\WearStageEvaluator;

/**
 * UsageWearConsoleService
 *
 * Consola de desgaste de Coordinación (Módulo 40, RF-07.1–RF-07.2, QA-1,
 * QA-2, QA-4, QA-5, Art. V.4).
 *
 * Expone una vista agregada por máquina —componentes, etapa, ciclos, días,
 * orden abierta e historial inmutable de lecturas— y una exportación CSV
 * UTF-8 BOM con separador `;`, fechas en `Europe/Madrid` y neutralización de
 * fórmulas. La ficha no incluye costes ni datos financieros.
 *
 * La etapa se recalcula en lectura con `WearStageEvaluator`: la tabla 57 no
 * persiste una columna de etapa y la verdad operativa es «lo primero que
 * venza» sobre los contadores y el diferimiento vigentes.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class UsageWearConsoleService
{
    private UsageWearGatewayInterface $gateway;

    private MachineComponentWearRepositoryInterface $wearRepository;

    private UsageWearRuleRepositoryInterface $ruleRepository;

    private MachineUsageReadingRepositoryInterface $readingRepository;

    private WearStageEvaluator $evaluator;

    private UsageWearValidator $validator;

    private AuditLogger $auditLogger;

    public function __construct(
        UsageWearGatewayInterface $gateway,
        MachineComponentWearRepositoryInterface $wearRepository,
        UsageWearRuleRepositoryInterface $ruleRepository,
        MachineUsageReadingRepositoryInterface $readingRepository,
        WearStageEvaluator $evaluator,
        UsageWearValidator $validator,
        ?AuditLogger $auditLogger = null
    ) {
        $this->gateway = $gateway;
        $this->wearRepository = $wearRepository;
        $this->ruleRepository = $ruleRepository;
        $this->readingRepository = $readingRepository;
        $this->evaluator = $evaluator;
        $this->validator = $validator;
        $this->auditLogger = $auditLogger ?? new AuditLogger();
    }

    /**
     * Vista agregada de máquinas, componentes y KPIs reactivos al filtro.
     *
     * @param array<string, mixed> $filters `zone_id`, `location_id`,
     *        `machine_model_key`, `wear_alert_stage`, `no_cycle_source`, `q`.
     * @return array{kpis:array<string,int>, items:list<array<string,mixed>>}
     */
    public function overview(array $filters, string $actorRole, ?DateTimeImmutable $now = null): array
    {
        $this->validator->assertCoordinator($actorRole);
        $reference = $now ?? $this->now();
        $machines = $this->buildMachines($reference);

        $filtered = array_values(array_filter(
            $machines,
            fn (array $machine): bool => $this->matchesFilters($machine, $filters)
        ));

        $warning = 0;
        $critical = 0;
        $noSourceMachines = 0;
        $openOrders = 0;

        foreach ($filtered as $machine) {
            $hasNoSource = false;
            foreach ($machine['components'] as $component) {
                $stage = $component['stage'];
                if (in_array($stage, [
                    WearAlertStage::WARNING_90,
                    WearAlertStage::CALENDAR_DUE,
                    WearAlertStage::DEFERRED_WAIT_100,
                ], true)) {
                    $warning++;
                }
                if (in_array($stage, [WearAlertStage::CRITICAL_100, WearAlertStage::DEFERRED_MANUAL_ONLY], true)) {
                    $critical++;
                }
                if ($stage === WearAlertStage::NO_CYCLE_SOURCE) {
                    $hasNoSource = true;
                }
            }
            if ($hasNoSource) {
                $noSourceMachines++;
            }
            if ($machine['open_order'] !== null) {
                $openOrders++;
            }
        }

        return [
            'kpis' => [
                'monitored_machines' => count($filtered),
                'warning_components' => $warning,
                'critical_components' => $critical,
                'no_cycle_source_machines' => $noSourceMachines,
                'open_usage_wear_orders' => $openOrders,
            ],
            'items' => array_map([$this, 'machineSummary'], $filtered),
        ];
    }

    /**
     * Ficha completa de una máquina con historial inmutable de lecturas.
     *
     * @return array<string, mixed>
     */
    public function machineDetail(
        int $machineId,
        string $actorRole,
        ?DateTimeImmutable $now = null
    ): array {
        $this->validator->assertCoordinator($actorRole);
        $reference = $now ?? $this->now();
        $machine = $this->buildMachine($machineId, $reference);
        if ($machine === null) {
            return [];
        }

        $history = [];
        foreach ($this->readingRepository->findHistoryByMachine($machineId) as $reading) {
            $row = $reading->toCoordinatorArray();
            $row['source_dex_voided'] = $this->readingRepository->isSourceDexVoided((int)$reading->getId());
            $history[] = $row;
        }

        $detail = $this->machineSummary($machine);
        $detail['history'] = $history;

        if ($machine['open_order'] instanceof PreventiveOrder) {
            $detail['open_order']['items'] = array_map(
                static fn ($item): array => $item->toCoordinatorArray(),
                $this->gateway->findWearItemsByOrder($machine['open_order']->getId())
            );
        }

        return $detail;
    }

    /**
     * Exportación CSV UTF-8 BOM con separador `;`, fechas de Madrid y celdas
     * neutralizadas contra inyección de fórmulas (RF-07.2).
     *
     * @param array<string, mixed> $filters
     */
    public function exportCsv(
        array $filters,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?DateTimeImmutable $now = null
    ): string {
        $this->validator->assertCoordinator($actorRole);
        $reference = $now ?? $this->now();
        $overview = $this->overview($filters, $actorRole, $reference);

        $lines = [[
            'Máquina',
            'Sede',
            'Zona',
            'Modelo',
            'Componente',
            'Ciclos exactos',
            'Ciclos estimados',
            'Ciclos efectivos',
            'Límite',
            '% desgaste',
            'Etapa',
            'Días desde reseteo',
            'Orden abierta',
            'Estado orden',
        ]];

        foreach ($overview['items'] as $machine) {
            foreach ($machine['components'] as $component) {
                $lines[] = [
                    $machine['machine_code'],
                    $machine['location_name'],
                    $machine['zone_name'] ?? '',
                    $machine['machine_model'],
                    $component['component_code'] . ' · ' . $component['component_name'],
                    (string)$component['exact_cycles_since_reset'],
                    (string)$component['provisional_estimated_cycles'],
                    (string)$component['effective_cycles'],
                    (string)$component['cycle_limit'],
                    number_format((float)$component['wear_pct'], 1, ',', '') . ' %',
                    (string)$component['stage_label'],
                    (string)$component['days_since_reset'],
                    (string)($machine['open_order']['order_code'] ?? ''),
                    (string)($machine['open_order']['status'] ?? ''),
                ];
            }
        }

        $csv = "\xEF\xBB\xBF";
        foreach ($lines as $line) {
            $csv .= implode(';', array_map(
                fn (string $cell): string => $this->csvCell($cell),
                $line
            )) . "\r\n";
        }

        $this->auditLogger->logEvent(AuditEvent::forGlobalExport(
            AuditEvent::ENTITY_PREVENTIVE_ORDER,
            'USAGE_WEAR_CSV_EXPORTED',
            $actorId,
            $actorRole,
            $actorName,
            null,
            [
                'rows' => count($lines) - 1,
                'filters' => $filters,
                'exported_at' => $reference
                    ->setTimezone(new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE))
                    ->format('Y-m-d H:i:sP'),
            ]
        ));

        return $csv;
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function buildMachines(DateTimeImmutable $now): array
    {
        $machineIds = $this->gateway->findMachineIdsWithWearStates();
        if ($machineIds === []) {
            return [];
        }

        // Read model por lotes: la consola no puede pagar 8 consultas por
        // máquina (RNF-01). Contextos, estados, reglas y órdenes abiertas se
        // resuelven en cuatro consultas acotadas, más las órdenes concretas
        // que el repositorio hidrata.
        $contexts = $this->gateway->findMachinesByIds($machineIds);
        $statesByMachine = $this->wearRepository->findActiveForMachineIds($machineIds);

        $ruleIds = [];
        foreach ($statesByMachine as $states) {
            foreach ($states as $state) {
                $ruleIds[$state->getRuleId()] = $state->getRuleId();
            }
        }
        $rules = $this->ruleRepository->findByIds(array_values($ruleIds));
        $openOrders = $this->gateway->findOpenUsageWearOrdersByMachineIds($machineIds);

        $machines = [];
        foreach ($machineIds as $machineId) {
            $context = $contexts[$machineId] ?? null;
            if ($context === null || !(bool)$context['is_active'] || $context['deleted_at'] !== null) {
                continue;
            }

            $components = [];
            foreach ($statesByMachine[$machineId] ?? [] as $state) {
                $rule = $rules[$state->getRuleId()] ?? null;
                if ($rule === null || !$rule->isActive()) {
                    continue;
                }

                $evaluation = $this->evaluator->evaluate($rule, $state, $now);
                $components[] = [
                    'rule' => $rule,
                    'state' => $state,
                    'stage' => $evaluation['stage'],
                    'effective_cycles' => $evaluation['effective_cycles'],
                    'warning_cycles' => $evaluation['warning_cycles'],
                    'wear_pct' => $evaluation['wear_pct'],
                    'days_since_reset' => $evaluation['days_since_reset'],
                    'calendar_due' => $evaluation['calendar_due'],
                    'deferred_at_stage' => $evaluation['deferred_at_stage'],
                ];
            }

            // QA-4: una máquina cuyos únicos estados pertenecen a reglas
            // inactivas o a otro modelo no está monitorizada. Se conserva la
            // fila histórica, pero no entra en KPIs ni en la lista de consola.
            if ($components === []) {
                continue;
            }

            $machines[] = [
                'context' => $context,
                'components' => $components,
                'open_order' => $openOrders[$machineId] ?? null,
            ];
        }

        return $machines;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function buildMachine(int $machineId, DateTimeImmutable $now): ?array
    {
        $context = $this->gateway->findMachine($machineId);
        if ($context === null || !(bool)$context['is_active'] || $context['deleted_at'] !== null) {
            return null;
        }

        $components = [];
        foreach ($this->wearRepository->findActiveForMachine($machineId) as $state) {
            $rule = $this->ruleRepository->findById($state->getRuleId());
            if ($rule === null || !$rule->isActive()) {
                continue;
            }
            $evaluation = $this->evaluator->evaluate($rule, $state, $now);
            $components[] = [
                'rule' => $rule,
                'state' => $state,
                'stage' => $evaluation['stage'],
                'effective_cycles' => $evaluation['effective_cycles'],
                'warning_cycles' => $evaluation['warning_cycles'],
                'wear_pct' => $evaluation['wear_pct'],
                'days_since_reset' => $evaluation['days_since_reset'],
                'calendar_due' => $evaluation['calendar_due'],
                'deferred_at_stage' => $evaluation['deferred_at_stage'],
            ];
        }

        return [
            'context' => $context,
            'components' => $components,
            'open_order' => $this->gateway->findOpenUsageWearOrder($machineId),
        ];
    }

    /**
     * @param array<string, mixed> $machine
     * @return array<string, mixed>
     */
    private function machineSummary(array $machine): array
    {
        $context = $machine['context'];
        $order = $machine['open_order'];

        return [
            'machine_id' => (int)$context['machine_id'],
            'machine_code' => (string)$context['machine_code'],
            'machine_model' => (string)$context['machine_model'],
            'machine_model_key' => (string)$context['machine_model_key'],
            'location_id' => (int)$context['location_id'],
            'location_name' => (string)($context['location_name'] ?? ''),
            'zone_id' => $context['zone_id'] !== null ? (int)$context['zone_id'] : null,
            'zone_name' => (string)($context['zone_name'] ?? ''),
            'sanitary_status' => (string)$context['sanitary_status'],
            'components' => array_map(
                fn (array $component): array => $this->componentSummary($component),
                $machine['components']
            ),
            'open_order' => $order instanceof PreventiveOrder ? [
                'id' => $order->getId(),
                'order_code' => $order->getOrderCode(),
                'status' => $order->getStatus(),
                'scheduled_date' => $order->getScheduledDate(),
                'due_date' => $order->getDueDate(),
                'assigned_technician_id' => $order->getAssignedTechnicianId(),
            ] : null,
        ];
    }

    /**
     * @param array{rule:MachineWearComponentRule, state:MachineComponentWearState, stage:WearAlertStage, effective_cycles:int, warning_cycles:int, wear_pct:float, days_since_reset:int, calendar_due:bool, deferred_at_stage:?WearAlertStage} $component
     * @return array<string, mixed>
     */
    private function componentSummary(array $component): array
    {
        $rule = $component['rule'];
        $state = $component['state'];

        return [
            'rule_id' => $rule->getId(),
            'component_code' => $rule->getComponentCode(),
            'component_name' => $rule->getComponentName(),
            'spare_part_id' => $rule->getSparePartId(),
            'cycle_limit' => $rule->getCycleLimit(),
            'warning_threshold_pct' => $rule->getWarningThresholdPct(),
            'max_interval_days' => $rule->getMaxIntervalDays(),
            'exact_cycles_since_reset' => $state->getExactCyclesSinceReset(),
            'provisional_estimated_cycles' => $state->getProvisionalEstimatedCycles(),
            'effective_cycles' => $component['effective_cycles'],
            'warning_cycles' => $component['warning_cycles'],
            'wear_pct' => $component['wear_pct'],
            'days_since_reset' => $component['days_since_reset'],
            'calendar_due' => $component['calendar_due'],
            'stage' => $component['stage']->value,
            'wear_alert_stage' => $component['stage']->value,
            'stage_label' => $component['stage']->label(),
            'deferred_at_stage' => $component['deferred_at_stage'],
            'last_reset_at' => $state->getLastResetAt(),
            'last_reset_source' => $state->getLastResetSource()->value,
            'has_exact_cycle_source' => $state->hasExactCycleSource(),
        ];
    }

    /**
     * @param array<string, mixed> $machine
     * @param array<string, mixed> $filters
     */
    private function matchesFilters(array $machine, array $filters): bool
    {
        $context = $machine['context'];
        if (!empty($filters['zone_id']) && (int)$context['zone_id'] !== (int)$filters['zone_id']) {
            return false;
        }
        if (!empty($filters['location_id']) && (int)$context['location_id'] !== (int)$filters['location_id']) {
            return false;
        }
        if (!empty($filters['machine_model_key'])
            && $context['machine_model_key'] !== MachineWearComponentRule::normalizeModelKey((string)$filters['machine_model_key'])) {
            return false;
        }
        if (!empty($filters['wear_alert_stage'])) {
            $stage = strtoupper(trim((string)$filters['wear_alert_stage']));
            $matches = false;
            foreach ($machine['components'] as $component) {
                if ($component['stage']->value === $stage) {
                    $matches = true;
                    break;
                }
            }
            if (!$matches) {
                return false;
            }
        }
        if (!empty($filters['no_cycle_source'])) {
            $matches = false;
            foreach ($machine['components'] as $component) {
                if ($component['stage'] === WearAlertStage::NO_CYCLE_SOURCE) {
                    $matches = true;
                    break;
                }
            }
            if (!$matches) {
                return false;
            }
        }
        if (!empty($filters['q'])) {
            $term = mb_strtolower(trim((string)$filters['q']), 'UTF-8');
            $haystack = mb_strtolower((string)$context['machine_code'] . ' ' . (string)$context['machine_model'], 'UTF-8');
            foreach ($machine['components'] as $component) {
                $haystack .= ' ' . mb_strtolower(
                    $component['component_code'] . ' ' . $component['component_name'],
                    'UTF-8'
                );
            }
            if (!str_contains($haystack, $term)) {
                return false;
            }
        }

        return true;
    }

    private function csvCell(string $value): string
    {
        $clean = $this->validator->sanitizeCsvCell($value);

        return '"' . str_replace('"', '""', $clean) . '"';
    }

    private function now(): DateTimeImmutable
    {
        return new DateTimeImmutable('now', new DateTimeZone(WearStageEvaluator::OPERATIONAL_TIMEZONE));
    }
}
