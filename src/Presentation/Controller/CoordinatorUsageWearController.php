<?php

declare(strict_types=1);

namespace VendGuard\Presentation\Controller;

use Closure;
use DomainException;
use InvalidArgumentException;
use PDO;
use Throwable;
use VendGuard\Application\Service\MachineUsageReadingService;
use VendGuard\Application\Service\UsageWearConsoleService;
use VendGuard\Application\Service\UsageWearEvaluationService;
use VendGuard\Application\Service\UsageWearOrderService;
use VendGuard\Application\Service\WearComponentRuleService;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Model\User;
use VendGuard\Core\Domain\Repository\MachineComponentWearRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineUsageReadingRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveOrderRepositoryInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Domain\Repository\UsageWearRuleRepositoryInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoMachineComponentWearRepository;
use VendGuard\Infrastructure\Repository\PdoMachineUsageReadingRepository;
use VendGuard\Infrastructure\Repository\PdoPreventiveOrderRepository;
use VendGuard\Infrastructure\Repository\PdoUsageWearGateway;
use VendGuard\Infrastructure\Repository\PdoUsageWearRuleRepository;
use VendGuard\Infrastructure\UsageWearIntegrationFactory;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Http\Response;

/**
 * CoordinatorUsageWearController
 *
 * Superficie REST de Coordinación para el mantenimiento preventivo por desgaste
 * real (Módulo 40, RF-02–RF-08, RNF-01–RNF-04, QA-1–QA-5, Art. V.4).
 *
 * **Gobierno.** Las doce rutas viven detrás de `COORDINATOR`: catálogo de reglas,
 * consola agregada, ficha de máquina, lecturas manuales y su anulación lógica,
 * reseteo auditado, emisión manual, cancelación, barrido programado y CSV.
 *
 * **Mínimo privilegio.** Las proyecciones de lectura usan las vistas de
 * Coordinación; el CSV conserva el BOM UTF-8 y la neutralización de fórmulas
 * que aplica el servicio de consola. Ninguna respuesta mezcla el circuito
 * sanitario M05 (Art. II).
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class CoordinatorUsageWearController
{
    private PDO $pdo;

    private WearComponentRuleService $ruleService;

    private UsageWearRuleRepositoryInterface $ruleRepository;

    private MachineUsageReadingService $readingService;

    private MachineUsageReadingRepositoryInterface $readingRepository;

    private UsageWearOrderService $orderService;

    private PreventiveOrderRepositoryInterface $orderRepository;

    private UsageWearConsoleService $consoleService;

    private UsageWearEvaluationService $evaluationService;

    private UsageWearGatewayInterface $gateway;

    private MachineComponentWearRepositoryInterface $wearRepository;

    public function __construct(
        ?PDO $pdo = null,
        ?WearComponentRuleService $ruleService = null,
        ?UsageWearRuleRepositoryInterface $ruleRepository = null,
        ?MachineUsageReadingService $readingService = null,
        ?MachineUsageReadingRepositoryInterface $readingRepository = null,
        ?UsageWearOrderService $orderService = null,
        ?PreventiveOrderRepositoryInterface $orderRepository = null,
        ?UsageWearConsoleService $consoleService = null,
        ?UsageWearEvaluationService $evaluationService = null,
        ?UsageWearGatewayInterface $gateway = null,
        ?MachineComponentWearRepositoryInterface $wearRepository = null
    ) {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
        $pdoGateway = $gateway instanceof PdoUsageWearGateway
            ? $gateway
            : new PdoUsageWearGateway($this->pdo);

        $this->gateway = $gateway ?? $pdoGateway;
        $this->ruleService = $ruleService ?? UsageWearIntegrationFactory::ruleService($this->pdo, $pdoGateway);
        $this->ruleRepository = $ruleRepository ?? new PdoUsageWearRuleRepository($this->pdo);
        $this->readingService = $readingService ?? UsageWearIntegrationFactory::readingService($this->pdo, $pdoGateway);
        $this->readingRepository = $readingRepository ?? new PdoMachineUsageReadingRepository($this->pdo);
        $this->orderService = $orderService ?? UsageWearIntegrationFactory::orderService($this->pdo, $pdoGateway);
        $this->orderRepository = $orderRepository ?? new PdoPreventiveOrderRepository($this->pdo);
        $this->consoleService = $consoleService ?? UsageWearIntegrationFactory::consoleService($this->pdo, $pdoGateway);
        $this->evaluationService = $evaluationService ?? UsageWearIntegrationFactory::evaluator($this->pdo, $pdoGateway);
        $this->wearRepository = $wearRepository ?? new PdoMachineComponentWearRepository($this->pdo);
    }

    /** GET /api/coordinator/wear-rules */
    public function listRules(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $filters = [];
            foreach (['model_key', 'q'] as $key) {
                $value = trim((string)($request->getQuery($key) ?? ''));
                if ($value !== '') {
                    $filters[$key] = $value;
                }
            }

            $active = $request->getQuery('is_active');
            if ($active !== null && trim((string)$active) !== '') {
                $parsed = filter_var($active, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
                if ($parsed === null) {
                    throw new InvalidArgumentException('El filtro is_active debe ser booleano.');
                }
                $filters['is_active'] = $parsed;
            }

            $page = $this->positiveQueryInt($request, 'page', 1);
            $perPage = min(100, $this->positiveQueryInt($request, 'per_page', 25));
            $filters['limit'] = $perPage;
            $filters['offset'] = ($page - 1) * $perPage;

            $result = $this->ruleService->listRules($filters, $actor['role']);
            $items = array_map(
                static fn (MachineWearComponentRule $rule): array => $rule->toCoordinatorArray(),
                $result['items']
            );

            return Response::json([
                'items' => $items,
                'total' => $result['total'],
                'page' => $page,
                'per_page' => $perPage,
            ]);
        });
    }

    /** POST /api/coordinator/wear-rules */
    public function createRule(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $result = $this->ruleService->createRule(
                $request->getParsedBody(),
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json([
                'rule' => $result['rule']->toCoordinatorArray(),
                'affected_machine_ids' => $result['affected_machine_ids'],
                'initialized_states' => $result['initialized_states'],
            ], 201, 'Regla de desgaste creada y estados base inicializados.');
        });
    }

    /** PUT /api/coordinator/wear-rules/{id} */
    public function updateRule(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $ruleId = $this->routeInt($request, 'id');
            $existing = $this->ruleRepository->findById($ruleId);
            if ($existing === null) {
                return Response::error('WEAR_RULE_NOT_FOUND', 'La regla de desgaste solicitada no existe.', 404);
            }

            $body = $request->getParsedBody();
            if (array_key_exists('is_active', $body)) {
                $active = filter_var($body['is_active'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
                if ($active === null) {
                    throw new InvalidArgumentException('El campo is_active debe ser booleano.');
                }

                if ($active === $existing->isActive()) {
                    return Response::json(
                        ['rule' => $existing->toCoordinatorArray()],
                        200,
                        'La regla ya se encuentra en el estado solicitado.'
                    );
                }

                if ($active) {
                    $result = $this->ruleService->activateRule(
                        $ruleId,
                        $actor['id'],
                        $actor['role'],
                        $actor['name']
                    );

                    return Response::json([
                        'rule' => $result['rule']->toCoordinatorArray(),
                        'affected_machine_ids' => $result['affected_machine_ids'],
                        'initialized_states' => $result['initialized_states'],
                    ], 200, 'Regla de desgaste reactivada.');
                }

                $this->ruleService->deactivateRule(
                    $ruleId,
                    $actor['id'],
                    $actor['role'],
                    $actor['name']
                );
                $deactivated = $this->ruleRepository->findById($ruleId);

                return Response::json(
                    ['rule' => ($deactivated ?? $existing)->toCoordinatorArray()],
                    200,
                    'Regla de desgaste dada de baja lógica.'
                );
            }

            $result = $this->ruleService->updateRule(
                $ruleId,
                $body,
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json([
                'rule' => $result['rule']->toCoordinatorArray(),
                'affected_machine_ids' => $result['affected_machine_ids'],
                'initialized_states' => $result['initialized_states'],
            ], 200, 'Regla de desgaste actualizada y reevaluada.');
        });
    }

    /** GET /api/coordinator/usage-wear/overview */
    public function overview(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $filters = $this->consoleFilters($request);

            return Response::json($this->consoleService->overview($filters, $actor['role']));
        });
    }

    /** GET /api/coordinator/machines/{machineId}/usage-wear */
    public function machineDetail(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $machineId = $this->routeInt($request, 'machineId');
            $detail = $this->consoleService->machineDetail($machineId, $actor['role']);
            if ($detail === []) {
                return Response::error('MACHINE_NOT_FOUND', 'La máquina solicitada no existe.', 404);
            }

            $history = is_array($detail['history'] ?? null) ? $detail['history'] : [];
            $page = $this->positiveQueryInt($request, 'page', 1);
            $perPage = min(100, $this->positiveQueryInt($request, 'per_page', 20));
            $detail['history'] = array_slice($history, ($page - 1) * $perPage, $perPage);
            $detail['history_pagination'] = [
                'total' => count($history),
                'page' => $page,
                'per_page' => $perPage,
            ];

            return Response::json($detail);
        });
    }

    /** POST /api/coordinator/machines/{machineId}/usage-readings */
    public function recordReading(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $machineId = $this->routeInt($request, 'machineId');
            if ($this->gateway->findMachine($machineId) === null) {
                return Response::error('MACHINE_NOT_FOUND', 'La máquina solicitada no existe.', 404);
            }

            $payload = $request->getParsedBody();
            $payload['machine_id'] = $machineId;
            $result = $this->readingService->recordManualReading(
                $payload,
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json([
                'reading' => $result['reading']->toCoordinatorArray(),
                'idempotent_replay' => $result['idempotent_replay'],
                'state_updates' => $result['state_updates'],
            ], $result['idempotent_replay'] ? 200 : 201, 'Lectura manual de contador registrada.');
        });
    }

    /** POST /api/coordinator/usage-readings/{id}/void */
    public function voidReading(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $readingId = $this->routeInt($request, 'id');
            if ($this->readingRepository->findById($readingId) === null) {
                return Response::error('USAGE_READING_NOT_FOUND', 'La lectura de desgaste solicitada no existe.', 404);
            }

            $result = $this->readingService->voidReading(
                $readingId,
                (string)($request->getBodyParam('void_reason') ?? ''),
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json([
                'reading' => $result['reading']->toCoordinatorArray(),
                'state_updates' => $result['state_updates'],
            ], 200, 'Lectura anulada lógicamente.');
        });
    }

    /** POST /api/coordinator/machines/{machineId}/wear/{ruleId}/reset */
    public function resetWear(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $machineId = $this->routeInt($request, 'machineId');
            $ruleId = $this->routeInt($request, 'ruleId');

            if ($this->gateway->findMachine($machineId) === null) {
                return Response::error('MACHINE_NOT_FOUND', 'La máquina solicitada no existe.', 404);
            }
            if ($this->wearRepository->findByMachineAndRule($machineId, $ruleId) === null) {
                return Response::error(
                    'WEAR_STATE_NOT_FOUND',
                    'La máquina no tiene estado de desgaste para la regla indicada.',
                    404
                );
            }

            $result = $this->orderService->resetManual(
                $machineId,
                $ruleId,
                (string)($request->getBodyParam('reset_reason') ?? ''),
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json([
                'order_cancelled' => $result['order_cancelled'],
                'item_resolved' => $result['item_resolved'],
                'state' => $result['state']->toCoordinatorArray(),
            ], 200, 'Reseteo manual de desgaste aplicado.');
        });
    }

    /** POST /api/coordinator/machines/{machineId}/usage-wear/trigger */
    public function triggerManualOrder(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $machineId = $this->routeInt($request, 'machineId');
            if ($this->gateway->findMachine($machineId) === null) {
                return Response::error('MACHINE_NOT_FOUND', 'La máquina solicitada no existe.', 404);
            }

            $result = $this->evaluationService->issueManualOrder(
                $machineId,
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json($result, 200, 'Evaluación manual de desgaste completada.');
        });
    }

    /** POST /api/coordinator/usage-wear/orders/{id}/cancel */
    public function cancelOrder(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $orderId = $this->routeInt($request, 'id');
            $order = $this->orderRepository->findById($orderId);
            if ($order === null || $order->getOrderType() !== 'USAGE_WEAR') {
                return Response::error(
                    'USAGE_WEAR_ORDER_NOT_FOUND',
                    'La orden USAGE_WEAR solicitada no existe.',
                    404
                );
            }

            $cancelled = $this->orderService->cancelOrder(
                $orderId,
                (string)($request->getBodyParam('cancellation_reason') ?? ''),
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json($cancelled->toArray(), 200, 'Orden USAGE_WEAR cancelada lógicamente.');
        });
    }

    /** POST /api/coordinator/preventive-orders/generate-usage-wear */
    public function generateUsageWear(Request $request): Response
    {
        return $this->handleExecution(function (): Response {
            return Response::json(
                $this->evaluationService->evaluateAll(),
                200,
                'Barrido de desgaste ejecutado.'
            );
        });
    }

    /** GET /api/coordinator/usage-wear/export-csv */
    public function exportCsv(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->actor($request);
            $csv = $this->consoleService->exportCsv(
                $this->consoleFilters($request),
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return new Response($csv, 200, [
                'Content-Type' => 'text/csv; charset=utf-8',
                'Content-Disposition' => 'attachment; filename="usage-wear-' . date('Ymd-His') . '.csv"',
                'Cache-Control' => 'no-store',
            ]);
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function consoleFilters(Request $request): array
    {
        $filters = [];
        foreach (['q'] as $key) {
            $value = trim((string)($request->getQuery($key) ?? ''));
            if ($value !== '') {
                $filters[$key] = $value;
            }
        }

        foreach (['zone_id', 'location_id'] as $key) {
            $value = $request->getQuery($key);
            if ($value !== null && trim((string)$value) !== '') {
                if (!ctype_digit((string)$value) || (int)$value <= 0) {
                    throw new InvalidArgumentException(sprintf('El filtro %s debe ser un entero positivo.', $key));
                }
                $filters[$key] = (int)$value;
            }
        }

        $modelKey = trim((string)($request->getQuery('machine_model_key') ?? ''));
        if ($modelKey !== '') {
            $filters['machine_model_key'] = $modelKey;
        }

        $stage = trim((string)($request->getQuery('wear_alert_stage') ?? ''));
        if ($stage !== '') {
            $filters['wear_alert_stage'] = $stage;
        }

        $noSource = $request->getQuery('no_cycle_source');
        if ($noSource !== null && trim((string)$noSource) !== '') {
            $parsed = filter_var($noSource, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
            if ($parsed === null) {
                throw new InvalidArgumentException('El filtro no_cycle_source debe ser booleano.');
            }
            $filters['no_cycle_source'] = $parsed;
        }

        return $filters;
    }

    private function routeInt(Request $request, string $name): int
    {
        $raw = (string)($request->getRouteParam($name) ?? '');
        if ($raw === '' || !ctype_digit($raw) || (int)$raw <= 0) {
            throw new InvalidArgumentException(sprintf('El parámetro %s debe ser un entero positivo.', $name));
        }

        return (int)$raw;
    }

    private function positiveQueryInt(Request $request, string $name, int $default): int
    {
        $raw = $request->getQuery($name);
        if ($raw === null || trim((string)$raw) === '') {
            return $default;
        }
        if (!ctype_digit((string)$raw) || (int)$raw <= 0) {
            throw new InvalidArgumentException(sprintf('El parámetro %s debe ser un entero positivo.', $name));
        }

        return (int)$raw;
    }

    /**
     * @return array{id:int, role:string, name:string}
     */
    private function actor(Request $request): array
    {
        $user = $request->getAttribute('authenticated_user');
        $id = (int)($request->getAttribute('user_id') ?? 0);
        if ($id <= 0 && $user instanceof User) {
            $id = $user->getId();
        }

        return [
            'id' => $id,
            'role' => strtoupper((string)($request->getAttribute('user_role') ?? 'COORDINATOR')),
            'name' => $user instanceof User ? $user->getName() : 'Coordinación',
        ];
    }

    private function handleExecution(Closure $callback): Response
    {
        try {
            return $callback();
        } catch (InvalidArgumentException $exception) {
            return Response::error('VALIDATION_ERROR', $exception->getMessage(), 422);
        } catch (DomainException $exception) {
            $code = method_exists($exception, 'getErrorCode')
                ? (string)$exception->getErrorCode()
                : 'USAGE_WEAR_ERROR';
            $status = method_exists($exception, 'getHttpStatusCode')
                ? (int)$exception->getHttpStatusCode()
                : 422;
            $details = method_exists($exception, 'getDetails') ? $exception->getDetails() : null;

            return Response::error($code, $exception->getMessage(), $status, $details);
        } catch (Throwable $exception) {
            error_log('[vendguard] Fallo inesperado en la consola de desgaste: ' . $exception);

            return Response::error(
                'INTERNAL_SERVER_ERROR',
                'No se pudo completar la operación de desgaste.',
                500
            );
        }
    }
}
