<?php

declare(strict_types=1);

namespace VendGuard\Presentation\Controller;

use Closure;
use DomainException;
use InvalidArgumentException;
use Throwable;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\OfflineSyncService;
use VendGuard\Application\Service\PreventiveChecklistEvaluationService;
use VendGuard\Application\Service\PreventiveCoexistenceBridgeService;
use VendGuard\Application\Service\SanitaryCertificateService;
use VendGuard\Application\Service\SparePartTraceabilityService;
use VendGuard\Application\Service\UsageWearOrderService;
use VendGuard\Application\Service\VanStockService;
use VendGuard\Core\Domain\Exception\CannotIssueNonConformCertificateException;
use VendGuard\Core\Domain\Exception\ChecklistIncompleteException;
use VendGuard\Core\Domain\Exception\InvalidPartQuantityException;
use VendGuard\Core\Domain\Exception\InvalidTemperatureRangeException;
use VendGuard\Core\Domain\Exception\PreventiveOrderAlreadyAssignedException;
use VendGuard\Core\Domain\Exception\PreventiveOrderNotInInspectionException;
use VendGuard\Core\Domain\Exception\ReinspectionTemperatureExceededException;
use VendGuard\Core\Domain\Exception\SparePartNotFoundException;
use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Model\PreventiveOrderWearItem;
use VendGuard\Core\Domain\Model\OfflineSyncMutation;
use VendGuard\Core\Domain\Model\User;
use VendGuard\Core\Domain\Repository\LocationRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveOrderRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveSettingsRepositoryInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Domain\Repository\UserRepositoryInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoIncidentReplacedPartRepository;
use VendGuard\Infrastructure\Repository\PdoIncidentRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoMachineRepository;
use VendGuard\Infrastructure\Repository\PdoOfflineSyncMutationRepository;
use VendGuard\Infrastructure\Repository\PdoIncidentServiceSheetRepository;
use VendGuard\Infrastructure\Repository\PdoVanStockRepository;
use VendGuard\Infrastructure\Repository\PdoPreventiveItemRepository;
use VendGuard\Infrastructure\Repository\PdoPreventiveOrderRepository;
use VendGuard\Infrastructure\Repository\PdoPreventiveSettingsRepository;
use VendGuard\Infrastructure\Repository\PdoSanitaryCertificateRepository;
use VendGuard\Infrastructure\Repository\PdoSparePartRepository;
use VendGuard\Infrastructure\Repository\PdoSparePartRequestRepository;
use VendGuard\Infrastructure\Repository\PdoUsageWearGateway;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Infrastructure\UsageWearIntegrationFactory;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Http\Response;

/**
 * TechnicianPreventiveController
 * 
 * Controlador REST para la operativa de campo del Técnico de Ruta en Mantenimiento Preventivo (Módulo 05).
 * 
 * Endpoints registrados bajo InternalAuthMiddleware(TECHNICIAN):
 * - GET  /api/technician/preventive/route
 * - POST /api/technician/preventive/orders/{id}/claim
 * - GET  /api/technician/preventive/orders/{id}/checklist
 * - POST /api/technician/preventive/orders/{id}/start
 * - POST /api/technician/preventive/orders/{id}/complete
 * - POST /api/technician/preventive/orders/{id}/reinspect
 * 
 * Cumple con:
 * - RF-PREV-02 (EARS 2.3): Visita Oportunista (Claim in situ).
 * - RF-PREV-03 / RNF-06: Consulta de catálogo normativo y límites de temperatura [-5.0, 25.0] °C.
 * - RF-PREV-04 / Art. II: Evaluación estricta de checklist y activación de cuarentena en rotura de frío.
 * - RF-PREV-05 / Art. V.1, Art. V.2: Coexistencia con averías correctivas sin duplicar tickets.
 * - RF-PREV-07 / Art. V.4: Emisión de certificados sanitarios protegiendo datos personales (operator_code).
 * - RF-PREV-08 / Art. II, Art. V.1: Reinspección tras subsanación y levantamiento condicionado.
 * - RF-REP-07: Registro opcional de piezas de repuesto sustituidas en preventivos con snapshot de costes.
 * - Dogma Vanilla (PHP 8.2+ sin frameworks, PDO).
 * - Dualismo Lingüístico (código en inglés, mensajes en español).
 */
class TechnicianPreventiveController
{
    private PreventiveOrderRepositoryInterface $orderRepo;
    private PreventiveSettingsRepositoryInterface $settingsRepo;
    private PreventiveChecklistEvaluationService $evaluationService;
    private PreventiveCoexistenceBridgeService $coexistenceBridge;
    private SanitaryCertificateService $sanitaryCertificateService;
    private MachineRepositoryInterface $machineRepo;
    private LocationRepositoryInterface $locationRepo;
    private UserRepositoryInterface $userRepo;
    private AuditLogger $auditLogger;
    private SparePartTraceabilityService $traceabilityService;

    /** Orquestador de la sincronización sin conexión (Módulo 24); se resuelve bajo demanda. */
    private ?OfflineSyncService $offlineSyncService = null;

    /** Ciclo de vida de las órdenes USAGE_WEAR (Módulo 40); se resuelve bajo demanda. */
    private ?UsageWearOrderService $usageWearOrderService = null;

    /** Gateway de perímetro y stock M18 para las órdenes USAGE_WEAR. */
    private ?UsageWearGatewayInterface $usageWearGateway = null;

    public function __construct(
        ?PreventiveOrderRepositoryInterface $orderRepo = null,
        ?PreventiveSettingsRepositoryInterface $settingsRepo = null,
        ?PreventiveChecklistEvaluationService $evaluationService = null,
        ?PreventiveCoexistenceBridgeService $coexistenceBridge = null,
        ?SanitaryCertificateService $sanitaryCertificateService = null,
        ?MachineRepositoryInterface $machineRepo = null,
        ?LocationRepositoryInterface $locationRepo = null,
        ?UserRepositoryInterface $userRepo = null,
        ?AuditLogger $auditLogger = null,
        ?SparePartTraceabilityService $traceabilityService = null,
        ?OfflineSyncService $offlineSyncService = null,
        ?UsageWearOrderService $usageWearOrderService = null
    ) {
        $this->orderRepo = $orderRepo ?? new PdoPreventiveOrderRepository();
        $this->settingsRepo = $settingsRepo ?? new PdoPreventiveSettingsRepository();
        $this->machineRepo = $machineRepo ?? new PdoMachineRepository();
        $this->locationRepo = $locationRepo ?? new PdoLocationRepository();
        $this->userRepo = $userRepo ?? new PdoUserRepository();
        $this->auditLogger = $auditLogger ?? new AuditLogger(new PdoAuditLogRepository());

        $this->evaluationService = $evaluationService ?? new PreventiveChecklistEvaluationService(
            orderRepo: $this->orderRepo,
            itemRepo: new PdoPreventiveItemRepository(),
            settingsRepo: $this->settingsRepo,
            machineRepo: $this->machineRepo,
            auditLogger: $this->auditLogger
        );

        $incidentRepo = new PdoIncidentRepository();
        $certificateRepo = new PdoSanitaryCertificateRepository();

        $this->coexistenceBridge = $coexistenceBridge ?? new PreventiveCoexistenceBridgeService(
            incidentRepo: $incidentRepo,
            orderRepo: $this->orderRepo,
            settingsRepo: $this->settingsRepo,
            machineRepo: $this->machineRepo,
            locationRepo: $this->locationRepo,
            certificateRepo: $certificateRepo,
            auditLogger: $this->auditLogger
        );

        $this->sanitaryCertificateService = $sanitaryCertificateService ?? new SanitaryCertificateService(
            certificateRepo: $certificateRepo,
            orderRepo: $this->orderRepo,
            settingsRepo: $this->settingsRepo,
            machineRepo: $this->machineRepo,
            auditLogger: $this->auditLogger
        );

        $this->traceabilityService = $traceabilityService ?? new SparePartTraceabilityService(
            requestRepo: new PdoSparePartRequestRepository(),
            replacedPartRepo: new PdoIncidentReplacedPartRepository(),
            sparePartRepo: new PdoSparePartRepository(),
            incidentRepo: $incidentRepo,
            machineRepo: $this->machineRepo,
            vanStockService: new VanStockService(new PdoVanStockRepository()),
            serviceSheetRepo: new PdoIncidentServiceSheetRepository(),
            auditLogger: $this->auditLogger
        );

        $this->offlineSyncService = $offlineSyncService;
        $this->usageWearOrderService = $usageWearOrderService;
    }

    /**
     * Ciclo de vida USAGE_WEAR, resuelto bajo demanda para que las suites
     * unitarias sigan construyendo el controlador sin abrir PDO.
     */
    private function usageWearOrders(): UsageWearOrderService
    {
        if ($this->usageWearOrderService === null) {
            $pdo = ConnectionFactory::getConnection();
            $this->usageWearOrderService = UsageWearIntegrationFactory::orderService($pdo);
        }

        return $this->usageWearOrderService;
    }

    private function usageWearGateway(): UsageWearGatewayInterface
    {
        return $this->usageWearGateway ??= new PdoUsageWearGateway(
            ConnectionFactory::getConnection()
        );
    }

    // =========================================================================
    // 1. Ruta Preventiva del Técnico (RF-PREV-02, EARS 2.3)
    // =========================================================================

    /**
     * GET /api/technician/preventive/route
     * 
     * Retorna las órdenes asignadas al técnico autenticado (SCHEDULED, IN_INSPECTION, EXPIRED)
     * e incluye preventivos pendientes (PENDING_ASSIGNMENT) de la misma sede si se proporciona location_id.
     */
    public function getRoute(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->extractActor($request);
            $technicianId = $actor['id'];

            $rawLocationId = $request->getQuery('location_id');
            $locationId = null;
            if ($rawLocationId !== null && trim((string)$rawLocationId) !== '') {
                if (!is_numeric($rawLocationId)) {
                    throw new InvalidArgumentException('El parámetro location_id debe ser un número entero.');
                }
                $locationId = (int)$rawLocationId;
            }

            $orders = array_values(array_filter(
                $this->orderRepo->findForTechnicianRoute($technicianId, $locationId),
                function (PreventiveOrder $order) use ($technicianId): bool {
                    if ($order->getOrderType() !== 'USAGE_WEAR'
                        || $order->getStatus() !== 'PENDING_ASSIGNMENT') {
                        return true;
                    }

                    $perimeter = $this->usageWearGateway()->findActorPerimeter(
                        $technicianId,
                        $order->getMachineId()
                    );

                    return $perimeter !== null
                        && (bool)($perimeter['is_covered_technician'] ?? false);
                }
            ));

            $formatted = array_map(function (PreventiveOrder $o) use ($technicianId): array {
                $row = $o->toArray();
                if ($o->getOrderType() === 'USAGE_WEAR') {
                    $row['wear_items'] = $this->wearItemsForTechnician((int)$o->getId(), $technicianId);
                }

                return $row;
            }, $orders);

            return Response::json($formatted, 200);
        });
    }

    // =========================================================================
    // 2. Visita Oportunista / Claim In Situ (RF-PREV-02, EARS 2.3)
    // =========================================================================

    /**
     * POST /api/technician/preventive/orders/{id}/claim
     * 
     * Permite a un técnico autoasignarse inmediatamente una orden preventiva pendiente
     * en la sede donde se encuentra físicamente trabajando.
     */
    public function claimOrder(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $orderId = $this->extractIdFromRoute($request);
            $actor = $this->extractActor($request);
            $technicianId = $actor['id'];

            $orderBefore = $this->orderRepo->findById($orderId);
            if ($orderBefore === null) {
                return Response::error('ORDER_NOT_FOUND', "La orden de inspección preventiva especificada no existe.", 404);
            }

            // Compatibilidad M05 ↔ M40: una orden USAGE_WEAR no se reclama por el
            // camino sanitario. El servicio de desgaste aplica el cerrojo de
            // cuarentena, exige PENDING_ASSIGNMENT y audita la transición.
            if ($orderBefore->getOrderType() === 'USAGE_WEAR') {
                $claimed = $this->usageWearOrders()->claimOrder(
                    $orderId,
                    $technicianId,
                    $actor['role'],
                    $actor['name']
                );
                $machine = $this->machineRepo->findById($claimed->getMachineId());

                return Response::json([
                    'order_id' => $orderId,
                    'order_code' => $claimed->getOrderCode(),
                    'status' => $claimed->getStatus(),
                    'assigned_technician_id' => $technicianId,
                    'claimed_at' => date('c'),
                    'machine' => [
                        'code' => $machine?->getCode(),
                        'model' => $machine?->getModel(),
                        'floor_wing' => $machine?->getFloorWing(),
                    ],
                    'order' => $claimed->toArray(),
                    'wear_items' => $this->wearItemsForTechnician($orderId, $technicianId),
                ], 200, 'Orden USAGE_WEAR autoasignada con éxito.');
            }

            $this->orderRepo->claimOrderOpportunistically($orderId, $technicianId);

            $this->auditLogger->logMachineEvent(
                $orderBefore->getMachineId(),
                'CLAIM_PREVENTIVE_ORDER',
                $actor,
                ['status' => $orderBefore->getStatus()],
                [
                    'status' => 'SCHEDULED',
                    'order_id' => $orderId,
                    'technician_id' => $technicianId,
                    'claimed_at' => date('Y-m-d H:i:s'),
                ]
            );

            $updatedOrder = $this->orderRepo->findById($orderId);
            $machine = $this->machineRepo->findById($orderBefore->getMachineId());

            return Response::json([
                'order_id' => $orderId,
                'order_code' => $updatedOrder !== null ? $updatedOrder->getOrderCode() : $orderBefore->getOrderCode(),
                'status' => $updatedOrder !== null ? $updatedOrder->getStatus() : 'SCHEDULED',
                'assigned_technician_id' => $technicianId,
                'claimed_at' => date('c'),
                'machine' => [
                    'code' => $machine?->getCode(),
                    'model' => $machine?->getModel(),
                    'floor_wing' => $machine?->getFloorWing(),
                ],
            ], 200, 'Orden preventiva autoasignada con éxito (Visita Oportunista).');
        });
    }

    // =========================================================================
    // 2.b Órdenes USAGE_WEAR (Módulo 40, RF-05, QA-4, QA-5, Art. V.4)
    // =========================================================================

    /**
     * GET /api/technician/usage-wear/orders/{id}
     *
     * Detalle sin costes de una orden USAGE_WEAR asignada o reclamable en la
     * zona viva del técnico. Incluye el stock M18 en unidades por componente.
     */
    public function getUsageWearOrder(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->extractActor($request);
            $orderId = $this->extractIdFromRoute($request);
            $order = $this->orderRepo->findById($orderId);
            if ($order === null || $order->getOrderType() !== 'USAGE_WEAR') {
                return Response::error('USAGE_WEAR_ORDER_NOT_FOUND', 'La orden USAGE_WEAR solicitada no existe.', 404);
            }

            $technicianId = $actor['id'];
            $assigned = $order->getAssignedTechnicianId() === $technicianId;
            $canClaim = false;
            if (!$assigned) {
                if ($order->getStatus() !== 'PENDING_ASSIGNMENT') {
                    return Response::error(
                        'WEAR_ACCESS_FORBIDDEN',
                        'La orden USAGE_WEAR no está disponible para este técnico.',
                        403
                    );
                }

                $perimeter = $this->usageWearGateway()->findActorPerimeter($technicianId, $order->getMachineId());
                if ($perimeter === null || !(bool)($perimeter['is_covered_technician'] ?? false)) {
                    return Response::error(
                        'MACHINE_OUTSIDE_TECHNICIAN_SCOPE',
                        'La máquina queda fuera del perímetro del técnico.',
                        403
                    );
                }
                $canClaim = true;
            }

            $status = $order->getStatus();

            return Response::json([
                'order' => $order->toArray(),
                'wear_items' => $this->wearItemsForTechnician($orderId, $technicianId),
                'permissions' => [
                    'can_claim' => $canClaim,
                    'can_start' => $assigned && in_array($status, ['SCHEDULED', 'EXPIRED'], true),
                    'can_complete' => $assigned && $status === 'IN_INSPECTION',
                    'can_edit' => $assigned && $status === 'IN_INSPECTION',
                ],
            ]);
        });
    }

    /** POST /api/technician/usage-wear/orders/{id}/start */
    public function startUsageWearOrder(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->extractActor($request);
            $orderId = $this->extractIdFromRoute($request);
            $order = $this->orderRepo->findById($orderId);
            if ($order === null || $order->getOrderType() !== 'USAGE_WEAR') {
                return Response::error('USAGE_WEAR_ORDER_NOT_FOUND', 'La orden USAGE_WEAR solicitada no existe.', 404);
            }

            $body = $request->getParsedBody();
            $clientMutationId = $body['client_mutation_id'] ?? null;
            if ($clientMutationId !== null && !is_string($clientMutationId)) {
                throw new InvalidArgumentException('El campo client_mutation_id debe ser texto o nulo.');
            }

            $result = $this->usageWearOrders()->startOrderWithReplay(
                $orderId,
                $actor['id'],
                $actor['role'],
                $actor['name'],
                $clientMutationId
            );

            return Response::json([
                'order' => $result['order']->toArray(),
                'wear_items' => $this->wearItemsForTechnician($orderId, $actor['id']),
                'idempotent_replay' => $result['idempotent_replay'],
            ], 200, 'Inspección USAGE_WEAR iniciada.');
        });
    }

    /** POST /api/technician/usage-wear/orders/{id}/complete */
    public function completeUsageWearOrder(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $actor = $this->extractActor($request);
            $orderId = $this->extractIdFromRoute($request);
            $order = $this->orderRepo->findById($orderId);
            if ($order === null || $order->getOrderType() !== 'USAGE_WEAR') {
                return Response::error('USAGE_WEAR_ORDER_NOT_FOUND', 'La orden USAGE_WEAR solicitada no existe.', 404);
            }

            $body = $request->getParsedBody();
            $decisions = $body['items'] ?? $body['decisions'] ?? [];
            if (!is_array($decisions)) {
                throw new InvalidArgumentException('El campo items debe ser una lista de dictámenes.');
            }

            $linkedIncidentId = null;
            $rawLinked = $body['linked_incident_id'] ?? null;
            if ($rawLinked !== null && $rawLinked !== '') {
                if (!is_numeric($rawLinked) || (int)$rawLinked <= 0) {
                    throw new InvalidArgumentException('linked_incident_id debe ser un entero positivo.');
                }
                $linkedIncidentId = (int)$rawLinked;
            }

            $notes = $body['notes'] ?? null;
            if ($notes !== null && !is_string($notes)) {
                throw new InvalidArgumentException('El campo notes debe ser texto o nulo.');
            }

            $clientMutationId = $body['client_mutation_id'] ?? null;
            if ($clientMutationId !== null && !is_string($clientMutationId)) {
                throw new InvalidArgumentException('El campo client_mutation_id debe ser texto o nulo.');
            }

            $result = $this->usageWearOrders()->completeOrder(
                $orderId,
                $decisions,
                $actor['id'],
                $actor['role'],
                $actor['name'],
                $notes,
                $linkedIncidentId,
                null,
                $clientMutationId
            );

            return Response::json([
                'order' => $result['order']->toArray(),
                'wear_items' => array_map(
                    static fn (PreventiveOrderWearItem $item): array => $item->toTechnicianArray(),
                    $result['items']
                ),
                'closed_items' => $result['closed_items'],
                'idempotent_replay' => $result['idempotent_replay'],
            ], 200, 'Orden USAGE_WEAR cerrada con dictamen por componente.');
        });
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function wearItemsForTechnician(int $orderId, int $technicianId): array
    {
        $gateway = $this->usageWearGateway();
        $rows = [];
        foreach ($gateway->findWearItemsByOrder($orderId) as $item) {
            $row = $item->toTechnicianArray();
            $sparePartId = $item->getSparePartIdSnapshot();
            $row['van_stock_quantity'] = $sparePartId === null
                ? null
                : ($gateway->findVanStockQuantity($technicianId, $sparePartId) ?? 0);
            $rows[] = $row;
        }

        return $rows;
    }

    // =========================================================================
    // 3. Consulta de Checklist Normativo (RF-PREV-03, EARS 3.1)
    // =========================================================================

    /**
     * GET /api/technician/preventive/orders/{id}/checklist
     * 
     * Retorna la plantilla normativa de verificaciones obligatorias según la tipología
     * de máquina, límites de temperatura admisibles y datos del centro.
     */
    public function getChecklist(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $orderId = $this->extractIdFromRoute($request);

            $order = $this->orderRepo->findById($orderId);
            if ($order === null) {
                return Response::error('ORDER_NOT_FOUND', "La orden de inspección preventiva especificada no existe.", 404);
            }

            $machineId = $order->getMachineId();
            $machine = $this->machineRepo->findById($machineId);
            $machineSettings = $this->settingsRepo->getMachineSettings($machineId);
            $machineType = strtoupper((string)($machineSettings['machine_type'] ?? 'PERISHABLE_FOOD'));

            $isPerishable = in_array($machineType, ['PERISHABLE_FOOD', 'COMBO'], true);
            $requiresTemperature = in_array($machineType, ['PERISHABLE_FOOD', 'COLD_DRINKS', 'COMBO'], true);

            $location = $this->locationRepo->findById($order->getLocationId());
            $checklistItems = $this->evaluationService->getChecklistTemplate($machineType);

            $temperatureLimits = null;
            if ($requiresTemperature) {
                $maxValid = ($machineType === 'COLD_DRINKS') ? 8.0 : 4.0;
                $temperatureLimits = [
                    'max_valid_celsius' => $maxValid,
                    'absolute_min_celsius' => -5.0,
                    'absolute_max_celsius' => 25.0,
                ];
            }

            return Response::json([
                'order_id' => $orderId,
                'order_code' => $order->getOrderCode(),
                'machine' => [
                    'id' => $machine?->getId() ?? $machineId,
                    'code' => $machine?->getCode() ?? (string)($order->getMachineData()['code'] ?? ''),
                    'model' => $machine?->getModel() ?? (string)($order->getMachineData()['model'] ?? ''),
                    'machine_type' => $machineType,
                    'is_perishable' => $isPerishable,
                    'requires_temperature' => $requiresTemperature,
                    'temperature_limits' => $temperatureLimits,
                ],
                'location' => [
                    'name' => $location?->getName() ?? (string)($order->getLocationData()['name'] ?? ''),
                    'floor_wing' => $machine?->getFloorWing() ?? (string)($order->getMachineData()['floor_wing'] ?? ''),
                ],
                'checklist_items' => $checklistItems,
            ], 200);
        });
    }

    // =========================================================================
    // 4. Inicio de Inspección In Situ (EARS 3.1)
    // =========================================================================

    /**
     * POST /api/technician/preventive/orders/{id}/start
     * 
     * Marca el inicio formal de la inspección in situ cambiando el estado de la orden a 'IN_INSPECTION'.
     */
    public function startInspection(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $orderId = $this->extractIdFromRoute($request);
            $actor = $this->extractActor($request);
            $technicianId = $actor['id'];

            $order = $this->orderRepo->findById($orderId);
            if ($order === null) {
                return Response::error('ORDER_NOT_FOUND', "La orden de inspección preventiva especificada no existe.", 404);
            }

            $metadata = TechnicianOfflineSyncController::readMetadata($request);
            if ($metadata instanceof Response) {
                return $metadata;
            }

            $result = $this->offlineSync()->executeIdempotentMutation(
                $technicianId,
                OfflineSyncMutation::STOP_TYPE_PREVENTIVE_ORDER,
                $orderId,
                OfflineSyncMutation::OPERATION_START_PREVENTIVE,
                $metadata,
                [],
                function (array $context) use ($order, $orderId, $technicianId, $actor): array {
                    $this->evaluationService->startInspection($orderId, $technicianId);

                    $this->auditLogger->logMachineEvent(
                        $order->getMachineId(),
                        'START_PREVENTIVE_INSPECTION',
                        $actor,
                        ['status' => $order->getStatus()],
                        [
                            'status' => 'IN_INSPECTION',
                            'order_id' => $orderId,
                            'started_at' => date('Y-m-d H:i:s'),
                        ]
                    );

                    return [
                        'http_status' => 200,
                        'payload' => [
                            'order_id' => $orderId,
                            'order_code' => $order->getOrderCode(),
                            'status' => 'IN_INSPECTION',
                            'started_at' => date('c'),
                        ],
                    ];
                }
            );

            return TechnicianOfflineSyncController::respond(
                $result,
                'Inspección preventiva iniciada correctamente in situ.'
            );
        });
    }

    // =========================================================================
    // 5. Remisión y Evaluación del Checklist (RF-PREV-03, RF-PREV-04, Art. II, V.1, V.2)
    // =========================================================================

    /**
     * POST /api/technician/preventive/orders/{id}/complete
     * 
     * Remisión y evaluación del checklist con validación térmica [-5.0, 25.0] °C.
     * En dictamen CONFORME: emite certificado sanitario oficial con operator_code (Art. V.4).
     * En dictamen NO_CONFORME: activa Cuarentena Sanitaria en QR y abre correctivo o anota bitácora (Art. II, V.1, V.2).
     */
    public function completeInspection(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $orderId = $this->extractIdFromRoute($request);
            $actor = $this->extractActor($request);
            $technicianId = $actor['id'];
            $body = $request->getParsedBody();

            $metadata = TechnicianOfflineSyncController::readMetadata($request);
            if ($metadata instanceof Response) {
                return $metadata;
            }

            $order = $this->orderRepo->findById($orderId);
            if ($order === null) {
                return Response::error('ORDER_NOT_FOUND', "La orden de inspección preventiva especificada no existe.", 404);
            }

            // `$failure` transporta el rechazo de un colaborador que devuelve
            // `Response` en lugar de lanzar: el callback sólo puede devolver un
            // array, así que el rechazo viaja como excepción y se devuelve tal cual.
            $failure = null;
            try {
                $result = $this->offlineSync()->executeIdempotentMutation(
                    $technicianId,
                    OfflineSyncMutation::STOP_TYPE_PREVENTIVE_ORDER,
                    $orderId,
                    OfflineSyncMutation::OPERATION_COMPLETE_PREVENTIVE,
                    $metadata,
                    [
                        // Una inspección desfavorable sin conexión exige el precinto
                        // físico in situ en máquina perecedera (EARS 03.4, QA 1, Art. II).
                        'machine_is_perishable' => $metadata !== null && $this->machineIsPerishable((int)$order->getMachineId()),
                        'operation_has_sanitary_risk' => $this->hasUnfavorableChecklistItems($body),
                    ],
                    function (array $context) use ($order, $orderId, $technicianId, $body, $actor, &$failure): array {
                        // 1. Evaluación del Checklist por el servicio de dominio (EARS 3.1-3.5, 4.1-4.2)
                        $evalResult = $this->evaluationService->evaluateChecklist(
                            $orderId,
                            $technicianId,
                            $body,
                            $actor
                        );

                        // 2. Registro opcional de repuestos sustituidos en preventivo (RF-REP-07)
                        $replacedPartsDeclared = !empty($body['replaced_parts_declared']);
                        $partsResult = null;
                        if ($replacedPartsDeclared || !empty($body['replaced_parts'])) {
                            try {
                                $partsResult = $this->traceabilityService->recordPreventiveReplacedParts(
                                    $orderId,
                                    $technicianId,
                                    $order->getMachineId(),
                                    $order->getLocationId(),
                                    $body['replaced_parts'] ?? [],
                                    $actor
                                );
                            } catch (\InvalidArgumentException $e) {
                                $msg = $e->getMessage();
                                $errCode = str_contains($msg, 'destino') ? 'INVALID_PART_DESTINATION' : 'INVALID_ARGUMENT';
                                $failure = Response::error($errCode, $msg, 422);
                                throw new DomainException('El registro de repuestos del preventivo no se pudo completar.');
                            }
                        }

                        // 3. Si el dictamen es NO_CONFORME, gestionar cuarentena y correctivo con el coexistence bridge
                        if ($evalResult['result'] === 'NO_CONFORME' || $evalResult['is_quarantine_triggered']) {
                            $nonConformItems = array_filter($body['items'] ?? [], function ($item) {
                                $st = strtoupper((string)($item['status'] ?? ''));
                                return in_array($st, ['FAIL', 'NO_CONFORME', 'WARN'], true);
                            });

                            $generalNotes = $body['general_notes'] ?? ($body['notes'] ?? null);

                            $correctiveResult = $this->coexistenceBridge->handleNonConformity(
                                $orderId,
                                $technicianId,
                                $evalResult['temperature_measured'],
                                array_values($nonConformItems),
                                $generalNotes,
                                $actor
                            );

                            return [
                                'http_status' => 200,
                                'payload' => [
                                    'order_id' => $orderId,
                                    'order_code' => $evalResult['order_code'],
                                    'result' => 'NO_CONFORME',
                                    'status' => 'COMPLETED',
                                    'is_quarantine_triggered' => true,
                                    'temperature_measured' => $evalResult['temperature_measured'],
                                    'machine_sanitary_status' => 'QUARANTINE',
                                    'corrective_action' => $correctiveResult,
                                    'replaced_parts_count' => $partsResult['replaced_parts_count'] ?? 0,
                                    'total_parts_cost' => $partsResult['total_parts_cost'] ?? 0.00,
                                    'replaced_parts' => $partsResult['replaced_parts'] ?? [],
                                ],
                            ];
                        }

                        // 4. Si el dictamen es CONFORME o CONFORME_CON_OBSERVACIONES, emitir certificado sanitario oficial
                        $certificate = $this->sanitaryCertificateService->issueCertificate($orderId, $actor);

                        return [
                            'http_status' => 200,
                            'payload' => [
                                'order_id' => $orderId,
                                'order_code' => $evalResult['order_code'],
                                'result' => $evalResult['result'],
                                'status' => 'COMPLETED',
                                'is_quarantine_triggered' => false,
                                'temperature_measured' => $evalResult['temperature_measured'],
                                'next_sanitary_inspection_due' => $certificate->getValidUntil(),
                                'certificate' => [
                                    'certificate_code' => $certificate->getCertificateCode(),
                                    'valid_until' => $certificate->getValidUntil(),
                                    'technician_operator_code' => $certificate->getTechnicianOperatorCode(),
                                ],
                                'machine_sanitary_status' => 'OK',
                                'replaced_parts_count' => $partsResult['replaced_parts_count'] ?? 0,
                                'total_parts_cost' => $partsResult['total_parts_cost'] ?? 0.00,
                                'replaced_parts' => $partsResult['replaced_parts'] ?? [],
                            ],
                        ];
                    }
                );
            } catch (DomainException $e) {
                if ($failure instanceof Response) {
                    return $failure;
                }

                throw $e;
            }

            return TechnicianOfflineSyncController::respond(
                $result,
                ($result['payload']['result'] ?? '') === 'NO_CONFORME'
                    ? 'ALERTA SANITARIA (Art. II): Máquina puesta en cuarentena y bloqueada en código QR. Incidencia correctiva vinculada procesada.'
                    : 'Inspección conforme. Certificado sanitario emitido correctamente.'
            );
        });
    }

    // =========================================================================
    // 6. Reinspección tras Subsanación (RF-PREV-08, EARS 8.1-8.3)
    // =========================================================================

    /**
     * POST /api/technician/preventive/orders/{id}/reinspect
     * 
     * Reinspección sanitaria in situ tras solventar la avería térmica o sanitaria.
     * Exige temperatura <= 4.0 °C en perecederos para levantar la cuarentena (Art. II).
     */
    public function reinspectOrder(Request $request): Response
    {
        return $this->handleExecution(function () use ($request): Response {
            $orderId = $this->extractIdFromRoute($request);
            $actor = $this->extractActor($request);
            $technicianId = $actor['id'];
            $body = $request->getParsedBody();

            if (!isset($body['temperature_measured']) || !is_numeric($body['temperature_measured'])) {
                throw new InvalidArgumentException('La temperatura medida de reinspección es obligatoria y debe ser numérica.');
            }

            $temperature = round((float)$body['temperature_measured'], 1);
            if ($temperature < -5.0 || $temperature > 25.0) {
                throw new InvalidTemperatureRangeException(
                    "Temperatura registrada ({$temperature} °C) fuera del rango físico admisible [-5.0 °C, +25.0 °C].",
                    $temperature,
                    -5.0,
                    25.0
                );
            }

            $notes = trim((string)($body['reinspection_notes'] ?? ($body['notes'] ?? '')));
            if ($notes === '') {
                throw new InvalidArgumentException('Debe incluir anotaciones descriptivas sobre la reinspección realizada.');
            }

            $metadata = TechnicianOfflineSyncController::readMetadata($request);
            if ($metadata instanceof Response) {
                return $metadata;
            }

            $result = $this->offlineSync()->executeIdempotentMutation(
                $technicianId,
                OfflineSyncMutation::STOP_TYPE_PREVENTIVE_ORDER,
                $orderId,
                OfflineSyncMutation::OPERATION_REINSPECT_PREVENTIVE,
                $metadata,
                [],
                function (array $context) use ($orderId, $technicianId, $temperature, $notes, $actor): array {
                    $reinspectResult = $this->coexistenceBridge->reinspectAfterSubsanacion(
                        $orderId,
                        $technicianId,
                        $temperature,
                        $notes,
                        $actor
                    );

                    return [
                        'http_status' => 200,
                        'payload' => [
                            'order_id' => $reinspectResult['order_id'],
                            'order_code' => $reinspectResult['order_code'],
                            'order_type' => 'REINSPECTION',
                            'result' => 'CONFORME',
                            'temperature_measured' => $temperature,
                            'machine_sanitary_status' => 'OK',
                            'qr_unblocked' => $reinspectResult['qr_unblocked'],
                            'certificate' => $reinspectResult['certificate'],
                        ],
                    ];
                }
            );

            return TechnicianOfflineSyncController::respond(
                $result,
                'Reinspección superada satisfactoriamente. Cuarentena levantada y máquina en servicio.'
            );
        });
    }

    // =========================================================================
    // Métodos Auxiliares y Mapeo Centralizado de Excepciones
    // =========================================================================

    /**
     * Orquestador de la sincronización sin conexión (Módulo 24).
     *
     * Se resuelve bajo demanda para que el controlador se construya en suites
     * unitarias sin abrir conexión adicional.
     */
    private function offlineSync(): OfflineSyncService
    {
        return $this->offlineSyncService ??= new OfflineSyncService(new PdoOfflineSyncMutationRepository());
    }

    /**
     * La máquina de la orden queda bajo vigilancia sanitaria del Art. II.
     */
    private function machineIsPerishable(int $machineId): bool
    {
        $machine = $this->machineRepo->findById($machineId, false);

        return $machine !== null && $machine->getMachineType()->requiresSanitaryWatch();
    }

    /**
     * El checklist remitido contiene algún ítem desfavorable.
     *
     * Es la aproximación honesta disponible antes de evaluar el checklist: sin
     * conexión, el precinto físico debe exigirse mirando lo que el técnico ya
     * marcó in situ, no un dictamen que el servidor todavía no ha calculado.
     *
     * @param array<string, mixed> $body
     */
    private function hasUnfavorableChecklistItems(array $body): bool
    {
        foreach (($body['items'] ?? []) as $item) {
            $status = strtoupper(trim((string)(is_array($item) ? ($item['status'] ?? '') : '')));
            if (in_array($status, ['FAIL', 'NO_CONFORME', 'WARN'], true)) {
                return true;
            }
        }

        return false;
    }

    private function handleExecution(Closure $callback): Response
    {
        try {
            return $callback();
        } catch (ChecklistIncompleteException $e) {
            return Response::error(
                $e->getErrorCode(),
                $e->getMessage(),
                $e->getHttpStatusCode(),
                $e->getDetails()
            );
        } catch (InvalidTemperatureRangeException $e) {
            return Response::error(
                $e->getErrorCode(),
                $e->getMessage(),
                $e->getHttpStatusCode(),
                $e->getDetails()
            );
        } catch (ReinspectionTemperatureExceededException $e) {
            return Response::error(
                $e->getErrorCode(),
                $e->getMessage(),
                $e->getHttpStatusCode(),
                $e->getDetails()
            );
        } catch (PreventiveOrderAlreadyAssignedException $e) {
            return Response::error(
                $e->getErrorCode(),
                $e->getMessage(),
                $e->getHttpStatusCode(),
                $e->getDetails()
            );
        } catch (PreventiveOrderNotInInspectionException $e) {
            return Response::error(
                $e->getErrorCode(),
                $e->getMessage(),
                $e->getHttpStatusCode(),
                $e->getDetails()
            );
        } catch (CannotIssueNonConformCertificateException $e) {
            return Response::error(
                $e->getErrorCode(),
                $e->getMessage(),
                $e->getHttpStatusCode(),
                $e->getDetails()
            );
        } catch (InvalidArgumentException $e) {
            return Response::error('VALIDATION_ERROR', $e->getMessage(), 400);
        } catch (DomainException $e) {
            $code = method_exists($e, 'getErrorCode') ? (string)$e->getErrorCode() : 'DOMAIN_ERROR';
            $statusCode = method_exists($e, 'getHttpStatusCode') ? (int)$e->getHttpStatusCode() : 400;
            return Response::error($code, $e->getMessage(), $statusCode);
        } catch (Throwable $e) {
            // El mensaje de la excepción no se devuelve al cliente. Un
            // `PDOException` arrastra la consulta SQL completa, que es un mapa
            // de la base de datos; el `details` del Router añade además clase,
            // fichero y línea. El rastro se queda en el log del servidor.
            error_log('[vendguard] ' . $e);

            return Response::error('INTERNAL_SERVER_ERROR', 'Error interno del servidor.', 500);
        }
    }

    private function extractIdFromRoute(Request $request): int
    {
        $rawId = $request->getRouteParam('id');
        if ($rawId === null || !ctype_digit((string)$rawId) || (int)$rawId <= 0) {
            throw new InvalidArgumentException('El identificador en la URL debe ser un número entero positivo.');
        }

        return (int)$rawId;
    }

    /**
     * @return array{id: int, role: string, name: string, operator_code?: string}
     */
    private function extractActor(Request $request): array
    {
        $user = $request->getAttribute('authenticated_user');
        if ($user instanceof User) {
            $operatorCode = method_exists($user, 'getOperatorCode') ? $user->getOperatorCode() : null;
            return [
                'id'            => $user->getId(),
                'role'          => $user->getRole()->value,
                'name'          => $user->getName(),
                'operator_code' => $operatorCode ?? sprintf('OP-%02d', $user->getId()),
            ];
        }

        $userId = $request->getAttribute('user_id');
        $id = ($userId !== null && is_numeric($userId)) ? (int)$userId : 1;
        $role = (string)$request->getAttribute('user_role', 'TECHNICIAN');

        $operatorCode = null;
        try {
            $userObj = $this->userRepo->findById($id);
            if ($userObj !== null) {
                $operatorCode = method_exists($userObj, 'getOperatorCode') ? $userObj->getOperatorCode() : null;
                $name = $userObj->getName();
            } else {
                $name = 'Técnico de Campo';
            }
        } catch (Throwable) {
            $name = 'Técnico de Campo';
        }

        return [
            'id'            => $id,
            'role'          => $role,
            'name'          => $name,
            'operator_code' => $operatorCode ?? sprintf('OP-%02d', $id),
        ];
    }
}
