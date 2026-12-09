<?php

declare(strict_types=1);

namespace VendGuard\Presentation\Controller;

use DateTimeImmutable;
use DomainException;
use PDO;
use InvalidArgumentException;
use Throwable;
use VendGuard\Application\DTO\IncidentPauseRequestDto;
use VendGuard\Application\DTO\RootCauseCatalogItemDto;
use VendGuard\Application\DTO\TechnicianRefundInspectionDTO;
use VendGuard\Application\DTO\TechnicianRefundViewDTO;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\BatchRecallExecutionService;
use VendGuard\Application\Service\MachineDexAuditService;
use VendGuard\Application\Service\MachineUsageReadingService;
use VendGuard\Application\Service\IncidentCommentService;
use VendGuard\Application\Service\IncidentPauseService;
use VendGuard\Application\Service\NotificationOutboxEnqueuerService;
use VendGuard\Application\Service\OfflineSyncService;
use VendGuard\Application\Service\RefundManagementService;
use VendGuard\Application\Service\SanitaryReportSafeguardService;
use VendGuard\Application\Service\SparePartTraceabilityService;
use VendGuard\Application\Service\VanStockReadinessCalculator;
use VendGuard\Application\Service\VanStockService;
use VendGuard\Application\Service\TechnicianRefundService;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallForbiddenException;
use VendGuard\Core\Domain\Exception\BatchRecallNotFoundException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;
use VendGuard\Core\Domain\Exception\ConversationSealedException;
use VendGuard\Core\Domain\Exception\IncompatibleSparePartException;
use VendGuard\Core\Domain\Exception\InvalidCommentLengthException;
use VendGuard\Core\Domain\Exception\InvalidRecoveredAmountException;
use VendGuard\Core\Domain\Exception\InvalidRefundStateTransitionException;
use VendGuard\Core\Domain\Exception\DexAuditConflictException;
use VendGuard\Core\Domain\Exception\DexAuditForbiddenException;
use VendGuard\Core\Domain\Exception\DexAuditValidationException;
use VendGuard\Core\Domain\Exception\InvalidUploadException;
use VendGuard\Core\Domain\Exception\JustificationTooShortException;
use VendGuard\Core\Domain\Exception\ReceptionDeliveryNotAllowedException;
use VendGuard\Core\Domain\Exception\RefundNotFoundException;
use VendGuard\Core\Domain\Exception\ServiceSheetPersistenceException;
use VendGuard\Core\Domain\Model\CashCustodyAction;
use VendGuard\Core\Domain\Model\TechnicianFinding;
use VendGuard\Core\Domain\Repository\RefundRequestRepositoryInterface;
use VendGuard\Infrastructure\Database\PdoTransactionManager;
use VendGuard\Infrastructure\UsageWearIntegrationFactory;
use VendGuard\Infrastructure\Repository\PdoRefundRequestRepository;
use VendGuard\Infrastructure\Repository\PdoUnclaimedCashFindingRepository;
use VendGuard\Core\Domain\Exception\InvalidOutOfCatalogJustificationException;
use VendGuard\Core\Domain\Exception\InvalidPartQuantityException;
use VendGuard\Core\Domain\Exception\InvalidResolutionException;
use VendGuard\Core\Domain\Exception\InvalidTransitionException;
use VendGuard\Core\Domain\Exception\OfflineSyncValidationException;
use VendGuard\Core\Domain\Exception\SparePartNotFoundException;
use VendGuard\Core\Domain\Model\Incident;
use VendGuard\Core\Domain\Model\Location;
use VendGuard\Core\Domain\Model\SparePartRequestStatus;
use VendGuard\Core\Domain\Model\Machine;
use VendGuard\Core\Domain\Model\OfflineSyncMutation;
use VendGuard\Core\Domain\Model\User;
use VendGuard\Core\Domain\Repository\IncidentRepositoryInterface;
use VendGuard\Core\Domain\Repository\IncidentServiceSheetRepositoryInterface;
use VendGuard\Core\Domain\Repository\IncidentSiteResponseRepositoryInterface;
use VendGuard\Core\Domain\Repository\IncidentWorkshopNotesRepositoryInterface;
use VendGuard\Core\Domain\Repository\LocationBatchRepositoryInterface;
use VendGuard\Core\Domain\Repository\LocationRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineBatchRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineRepositoryInterface;
use VendGuard\Core\Domain\Repository\OpportunisticIncidentRepositoryInterface;
use VendGuard\Core\Domain\Repository\RootCauseRepositoryInterface;
use VendGuard\Core\Domain\Repository\SparePartRequestBatchRepositoryInterface;
use VendGuard\Core\Domain\Repository\SparePartRequestRepositoryInterface;
use VendGuard\Core\Domain\Repository\TechnicianRouteBoardRepositoryInterface;
use VendGuard\Core\Domain\Repository\TechnicianShiftRepositoryInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Domain\Repository\UserRepositoryInterface;
use VendGuard\Core\Domain\Repository\VanStockRepositoryInterface;
use VendGuard\Core\Domain\ValueObject\IncidentCategory;
use VendGuard\Core\Domain\ValueObject\IncidentStatus;
use VendGuard\Core\Domain\ValueObject\OfflineSyncMetadata;
use VendGuard\Core\Service\ResolutionTaxonomyHistoryParser;
use VendGuard\Core\Service\ResolutionTaxonomyValidator;
use VendGuard\Core\Service\ResolutionValidator;
use VendGuard\Core\Service\SlaTargetCalculator;
use VendGuard\Infrastructure\Notification\NotificationOutboxEnqueuerFactory;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallCampaignRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallGateway;
use VendGuard\Infrastructure\Repository\PdoBatchRecallTargetRepository;
use VendGuard\Infrastructure\Repository\PdoSanitarySpoilageRecordRepository;
use VendGuard\Infrastructure\Repository\PdoUsageWearGateway;
use VendGuard\Infrastructure\Repository\PdoIncidentReplacedPartRepository;
use VendGuard\Infrastructure\Repository\PdoIncidentRepository;
use VendGuard\Infrastructure\Repository\PdoMachineDexAuditGateway;
use VendGuard\Infrastructure\Repository\PdoMachineDexAuditRepository;
use VendGuard\Infrastructure\Repository\PdoNotificationOutboxRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoMachineRepository;
use VendGuard\Infrastructure\Repository\PdoOfflineSyncMutationRepository;
use VendGuard\Infrastructure\Repository\PdoIncidentServiceSheetRepository;
use VendGuard\Infrastructure\Repository\PdoRootCauseRepository;
use VendGuard\Infrastructure\Repository\PdoTechnicianShiftRepository;
use VendGuard\Infrastructure\Repository\PdoVanStockRepository;
use VendGuard\Infrastructure\Repository\PdoSparePartRepository;
use VendGuard\Infrastructure\Repository\PdoSparePartRequestRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Infrastructure\Storage\FileStorageCompensator;
use VendGuard\Infrastructure\Storage\LocalFileUploader;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Http\Response;

/**
 * TechnicianController
 * 
 * Controlador REST para la operativa de campo del Técnico de Ruta (RF-07, RF-08, RF-REP-03 a RF-REP-06).
 * Proporciona acceso a la vista móvil "Mi Ruta", inicio de intervención, pausa estructurada por repuestos
 * y resolución obligatoriamente justificada con registro inmutable de componentes y congelación de costes.
 * 
 * Respeta el Dogma Vanilla (PHP 8.2+ puro, PDO) y los principios de Clean Architecture.
 */
class TechnicianController
{
    /**
     * Mensaje del 422 de cuarentena sobrevenida (RF-10.1, Art. II).
     *
     * Nombra las tres cosas que el técnico necesita saber en ese momento, en este orden:
     * qué ha pasado (la máquina entró en cuarentena a las 4 h), qué NO ha pasado (la avería
     * sigue abierta) y qué tiene que hacer (el protocolo de higienización), añadiendo la
     * única promesa que hace posible que no se sienta castigado: su parte está a resguardo y
     * no tendrá que redactarlo otra vez (EARS-10.2).
     */
    public const QUARANTINE_OVERTAKEN_MESSAGE = 'La máquina entró en CUARENTENA sanitaria automática a las 4 h naturales (Art. II) '
        . 'mientras esta intervención estaba en curso: la avería NO se ha cerrado y el informe ya redactado '
        . '—diagnóstico, acción y repuestos— queda salvaguardado. Complete el protocolo obligatorio de higienización '
        . '—temperatura real del recinto, retirada y destrucción del stock perecedero y checklist de higienización— '
        . 'para consolidar el cierre sin volver a redactar los datos técnicos.';

    private IncidentRepositoryInterface $incidentRepo;
    private MachineRepositoryInterface $machineRepo;
    private LocationRepositoryInterface $locationRepo;
    private UserRepositoryInterface $userRepo;
    private ?SparePartTraceabilityService $traceabilityService;
    private RefundRequestRepositoryInterface $refundRepo;
    private TechnicianRefundService $refundService;
    private LocalFileUploader $fileUploader;
    private ?IncidentCommentService $commentService;
    private ?IncidentPauseService $pauseService;

    /** Borrador seguro del parte ante cuarentena sobrevenida (RF-10); se resuelve bajo demanda. */
    private ?SanitaryReportSafeguardService $sanitarySafeguard;

    /** Transaccionalidad compensatoria del fichero (EARS-05.3); se resuelve bajo demanda. */
    private ?FileStorageCompensator $fileCompensator;

    /** Persistencia de jornada y turnos del técnico (Módulo 21); se resuelve bajo demanda. */
    private ?TechnicianShiftRepositoryInterface $shiftRepo;

    /** Solicitudes `PENDING` por avería para la insignia `van_stock_readiness` (Módulo 23). */
    private ?SparePartRequestRepositoryInterface $sparePartRequestRepo = null;

    /** Saldos de furgoneta para la insignia `van_stock_readiness` (Módulo 23). */
    private ?VanStockRepositoryInterface $vanStockRepo = null;

    /** Orquestador de la sincronización sin conexión (Módulo 24); se resuelve bajo demanda. */
    private ?OfflineSyncService $offlineSyncService = null;

    /** Catálogo maestro de causas y soluciones (Módulo 25); se resuelve bajo demanda. */
    private ?RootCauseRepositoryInterface $rootCauseRepo = null;

    /** Libro EVA-DTS del técnico (Módulo 39); se resuelve bajo demanda. */
    private ?MachineDexAuditService $dexAuditService = null;

    /** Libro mayor de lecturas de desgaste (Módulo 40); se resuelve bajo demanda. */
    private ?MachineUsageReadingService $usageWearReadingService = null;

    private ?PDO $pdo;

    private ?BatchRecallExecutionService $batchRecallExecution;

    private ?UsageWearGatewayInterface $usageWearGateway;

    public function __construct(
        ?IncidentRepositoryInterface $incidentRepo = null,
        ?MachineRepositoryInterface $machineRepo = null,
        ?LocationRepositoryInterface $locationRepo = null,
        ?UserRepositoryInterface $userRepo = null,
        ?SparePartTraceabilityService $traceabilityService = null,
        ?RefundRequestRepositoryInterface $refundRepo = null,
        ?TechnicianRefundService $refundService = null,
        ?LocalFileUploader $fileUploader = null,
        ?IncidentCommentService $commentService = null,
        ?IncidentPauseService $pauseService = null,
        ?FileStorageCompensator $fileCompensator = null,
        ?SanitaryReportSafeguardService $sanitarySafeguard = null,
        ?NotificationOutboxEnqueuerService $notificationEnqueuer = null,
        ?AuditLogger $auditLogger = null,
        ?IncidentServiceSheetRepositoryInterface $serviceSheetRepo = null,
        ?TechnicianShiftRepositoryInterface $shiftRepo = null,
        ?SparePartRequestRepositoryInterface $sparePartRequestRepo = null,
        ?VanStockRepositoryInterface $vanStockRepo = null,
        ?OfflineSyncService $offlineSyncService = null,
        ?RootCauseRepositoryInterface $rootCauseRepo = null,
        ?MachineDexAuditService $dexAuditService = null,
        ?MachineUsageReadingService $usageWearReadingService = null,
        ?PDO $pdo = null,
        ?BatchRecallExecutionService $batchRecallExecution = null,
        ?UsageWearGatewayInterface $usageWearGateway = null
    ) {
        $this->incidentRepo = $incidentRepo ?? new PdoIncidentRepository();
        $this->machineRepo  = $machineRepo ?? new PdoMachineRepository();
        $this->locationRepo = $locationRepo ?? new PdoLocationRepository();
        $this->userRepo     = $userRepo ?? new PdoUserRepository();
        $this->shiftRepo    = $shiftRepo;
        // Igual que el hilo de comentarios y el ciclo de pausa: el servicio de
        // trazabilidad se resuelve bajo demanda, porque su instancia por defecto abre
        // conexión PDO y este controlador también se construye en suites unitarias.
        $this->traceabilityService = $traceabilityService;
        $this->refundRepo = $refundRepo ?? new PdoRefundRequestRepository();
        $this->refundService = $refundService ?? new TechnicianRefundService(
            refundRepo: $this->refundRepo,
            findingRepo: new PdoUnclaimedCashFindingRepository(),
            managementService: new RefundManagementService($this->refundRepo),
            // La regla de conserjeria (RF-REF-05) solo es exigible si
            // alguien sabe si la sede tiene mesa de recepcion.
            locationRepo: $this->locationRepo
        );

        $this->fileUploader = $fileUploader ?? new LocalFileUploader();
        $this->fileCompensator = $fileCompensator;

        // Inicialización perezosa: el AuditLogger por defecto del servicio de
        // comentarios abre conexión a MariaDB al instanciarse, y este controlador
        // también se construye en contextos unitarios sin base de datos.
        $this->commentService = $commentService;

        // Igual que el servicio de comentarios: se resuelve bajo demanda para que el
        // controlador pueda construirse en suites unitarias sin abrir conexiones.
        $this->pauseService = $pauseService;
        $this->sanitarySafeguard = $sanitarySafeguard;
        $this->notificationEnqueuer = $notificationEnqueuer;
        $this->auditLogger = $auditLogger;
        $this->serviceSheetRepo = $serviceSheetRepo;
        $this->sparePartRequestRepo = $sparePartRequestRepo;
        $this->vanStockRepo = $vanStockRepo;
        $this->offlineSyncService = $offlineSyncService;
        $this->rootCauseRepo = $rootCauseRepo;
        $this->dexAuditService = $dexAuditService;
        $this->usageWearReadingService = $usageWearReadingService;
        $this->pdo = $pdo;
        $this->batchRecallExecution = $batchRecallExecution;
        $this->usageWearGateway = $usageWearGateway;
    }

    private ?NotificationOutboxEnqueuerService $notificationEnqueuer = null;

    /** Hojas de servicio (Módulo 19); se resuelve bajo demanda para no abrir conexión al construir. */
    private ?IncidentServiceSheetRepositoryInterface $serviceSheetRepo = null;

    /**
     * Registro inmutable del desbloqueo de máquina al resolver in situ
     * (RF-06.1.1). Se resuelve bajo demanda, como el resto de colaboradores
     * opcionales, para que el controlador se construya en suites unitarias sin
     * base de datos.
     */
    private ?AuditLogger $auditLogger = null;

    private function notifications(): ?NotificationOutboxEnqueuerService
    {
        return $this->notificationEnqueuer ??= NotificationOutboxEnqueuerFactory::createOrNull();
    }

    private function audit(): AuditLogger
    {
        return $this->auditLogger ??= new AuditLogger(new PdoAuditLogRepository());
    }

    /**
     * Orquestador de la sincronización sin conexión (Módulo 24).
     *
     * Se resuelve bajo demanda, como el resto de colaboradores opcionales, para que
     * el controlador se construya en suites unitarias sin abrir conexión.
     */
    private function offlineSync(): OfflineSyncService
    {
        return $this->offlineSyncService ??= new OfflineSyncService(new PdoOfflineSyncMutationRepository());
    }

    /**
     * Catálogo maestro de causas raíz y soluciones estandarizadas (Módulo 25).
     *
     * Se resuelve bajo demanda, como el resto de colaboradores opcionales, para
     * que el controlador se construya en suites unitarias sin abrir conexión.
     */
    private function rootCauses(): RootCauseRepositoryInterface
    {
        return $this->rootCauseRepo ??= new PdoRootCauseRepository();
    }

    /**
     * POST /api/technician/machines/{machineId}/usage-readings
     *
     * Captura manual de contador en unidades (online/offline M24). El técnico
     * sale del token y solo alcanza máquinas de su perímetro; la idempotencia
     * `client_mutation_id` la resuelve el servicio del Módulo 40.
     */
    public function recordUsageReading(Request $request): Response
    {
        return $this->runUsageWearOperation(function () use ($request): Response {
            $machineId = $this->positiveDexMachineId($request);
            $actor = $this->dexActor($request);
            $technicianId = (int)($actor['id'] ?? 0);
            if ($technicianId <= 0) {
                return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
            }
            if ($this->machineRepo->findById($machineId, false) === null) {
                return Response::error('MACHINE_NOT_FOUND', 'La máquina solicitada no existe.', 404);
            }

            $payload = $request->getParsedBody();
            $payload['machine_id'] = $machineId;
            $result = $this->usageWearReading()->recordManualReading(
                $payload,
                $technicianId,
                $actor['role'],
                $actor['name']
            );

            return Response::json([
                'reading' => $result['reading']->toTechnicianArray(),
                'idempotent_replay' => $result['idempotent_replay'],
                'state_updates' => $result['state_updates'],
            ], $result['idempotent_replay'] ? 200 : 201, 'Lectura manual de contador registrada.');
        });
    }

    private function usageWearReading(): MachineUsageReadingService
    {
        if ($this->usageWearReadingService === null) {
            $pdo = \VendGuard\Infrastructure\Database\ConnectionFactory::getConnection();
            $this->usageWearReadingService = UsageWearIntegrationFactory::readingService($pdo);
        }

        return $this->usageWearReadingService;
    }

    private function runUsageWearOperation(callable $operation): Response
    {
        try {
            return $operation();
        } catch (DomainException $exception) {
            $code = method_exists($exception, 'getErrorCode')
                ? (string)$exception->getErrorCode()
                : 'USAGE_WEAR_ERROR';
            $status = method_exists($exception, 'getHttpStatusCode')
                ? (int)$exception->getHttpStatusCode()
                : 422;
            $details = method_exists($exception, 'getDetails') ? $exception->getDetails() : null;

            return Response::error($code, $exception->getMessage(), $status, $details);
        } catch (InvalidArgumentException $exception) {
            return Response::error('VALIDATION_ERROR', $exception->getMessage(), 422);
        } catch (Throwable $exception) {
            error_log('[vendguard] Fallo inesperado al registrar una lectura de desgaste: ' . $exception);

            return Response::error(
                'INTERNAL_SERVER_ERROR',
                'No se pudo registrar la lectura manual de contador.',
                500
            );
        }
    }

    /** POST /api/technician/machines/{machineId}/dex-audits */
    public function importDexAudit(Request $request): Response
    {
        return $this->runDexOperation(function () use ($request): Response {
            $machineId = $this->positiveDexMachineId($request);
            $actor = $this->dexActor($request);
            $payload = $this->dexImportPayload($request, $machineId, $actor, 'TECHNICIAN_ROUTE');

            $result = $this->dexService()->importDex($payload);

            // H25-06: un replay idempotente responde 200, como M35; solo un
            // alta nueva responde 201.
            return Response::json(
                $this->dexService()->presentImportResult($result, 'TECHNICIAN'),
                ($result['idempotent_replay'] ?? false) === true ? 200 : 201,
                'Volcado .dex importado para la máquina.'
            );
        });
    }

    /** GET /api/technician/machines/{machineId}/dex-audits */
    public function listDexAudits(Request $request): Response
    {
        return $this->runDexOperation(function () use ($request): Response {
            $machineId = $this->positiveDexMachineId($request);
            $actor = $this->dexActor($request);

            return Response::json(
                ['audits' => $this->dexService()->listForRole($machineId, 'TECHNICIAN', (int)($actor['id'] ?? 0))],
                200
            );
        });
    }

    /** POST /api/technician/dex-audits/conflict-dump */
    public function dumpDexConflict(Request $request): Response
    {
        return $this->runDexOperation(function () use ($request): Response {
            $payload = $request->getParsedBody();
            $machineId = (int)($payload['machine_id'] ?? 0);
            $reason = trim((string)($payload['reason'] ?? ''));
            $actor = $this->dexActor($request);
            $this->dexService()->assertConflictDumpMachine(
                $machineId,
                'TECHNICIAN',
                (int)($actor['id'] ?? 0),
                $reason
            );

            $this->audit()->logMachineEvent(
                $machineId,
                'OFFLINE_DEX_AUDIT_CONFLICT_DUMP',
                $actor,
                null,
                ['reason' => $reason, 'client_mutation_id' => $payload['client_mutation_id'] ?? null],
                ['module' => 'EVA_DTS_DEX_AUDIT']
            );

            return Response::json(['ok' => true, 'outcome_status' => 'CONFLICT_DUMPED'], 200);
        });
    }

    private function positiveDexMachineId(Request $request): int
    {
        $raw = $request->getRouteParam('machineId');
        if ($raw === null || !ctype_digit((string)$raw) || (int)$raw <= 0) {
            throw new InvalidArgumentException('El identificador de máquina debe ser un número entero positivo.');
        }

        return (int)$raw;
    }

    /**
     * @return array{id: int|null, role: string, name: string}
     */
    private function dexActor(Request $request): array
    {
        $user = $request->getAttribute('authenticated_user');

        return [
            'id' => (int)($request->getAttribute('user_id') ?? 0) ?: null,
            'role' => (string)($request->getAttribute('user_role') ?? 'TECHNICIAN'),
            'name' => $user instanceof User ? $user->getName() : 'Técnico',
        ];
    }

    /**
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    private function dexImportPayload(Request $request, int $machineId, array $actor, string $source): array
    {
        $file = $request->getFile('file') ?? $request->getFile('dex_file');
        $rawPayload = '';
        $filename = trim((string)($request->getBodyParam('original_filename') ?? ''));
        if (is_array($file) && (int)($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
            $tmpName = (string)($file['tmp_name'] ?? '');
            $read = $tmpName !== '' ? file_get_contents($tmpName) : false;
            if ($read === false) {
                throw new DexAuditValidationException('No se pudo leer el fichero .dex adjunto.', 'DEX_INVALID_TEXT_PAYLOAD');
            }
            $rawPayload = $read;
            $filename = $filename !== '' ? $filename : (string)($file['name'] ?? '');
        } else {
            $rawPayload = (string)($request->getBodyParam('raw_payload') ?? '');
        }

        $payload = [
            'machine_id' => $machineId,
            'actor_id' => (int)$actor['id'],
            'import_source' => $source,
            'raw_payload' => $rawPayload,
            'original_filename' => $filename !== '' ? $filename : 'volcado.dex',
            'captured_at' => trim((string)($request->getBodyParam('captured_at') ?? '')) ?: (new \DateTimeImmutable('now'))->format('Y-m-d\TH:i:sP'),
        ];
        foreach (['client_mutation_id', 'restock_visit_id', 'cash_collection_id', 'incident_id'] as $field) {
            $value = $request->getBodyParam($field);
            if ($value !== null && $value !== '') {
                $payload[$field] = $value;
            }
        }

        return $payload;
    }

    private function dexService(): MachineDexAuditService
    {
        if ($this->dexAuditService === null) {
            $pdo = \VendGuard\Infrastructure\Database\ConnectionFactory::getConnection();
            $this->dexAuditService = new MachineDexAuditService(
                new PdoMachineDexAuditRepository($pdo),
                new PdoMachineDexAuditGateway($pdo),
                new \VendGuard\Core\Service\EvaDtsParser(),
                new \VendGuard\Core\Service\DexSelectionMatcher(),
                new \VendGuard\Core\Service\DexAuditValidator(),
                new PdoNotificationOutboxRepository($pdo),
                new PdoTransactionManager($pdo),
                new AuditLogger(new PdoAuditLogRepository($pdo)),
                UsageWearIntegrationFactory::readingIntegrator($pdo)
            );
        }

        return $this->dexAuditService;
    }

    private function runDexOperation(callable $operation): Response
    {
        try {
            return $operation();
        } catch (DexAuditValidationException | DexAuditConflictException | DexAuditForbiddenException $exception) {
            return Response::error($exception->getErrorCode(), $exception->getMessage(), $exception->getHttpStatusCode(), $exception->getDetails());
        } catch (InvalidArgumentException $exception) {
            return Response::error('VALIDATION_ERROR', $exception->getMessage(), 422);
        } catch (Throwable $exception) {
            error_log('[vendguard] Fallo inesperado al operar con auditorías .dex: ' . $exception);

            return Response::error('INTERNAL_SERVER_ERROR', 'No se pudo completar la operación sobre auditorías .dex.', 500);
        }
    }

    /**
     * La máquina del expediente queda bajo vigilancia sanitaria del Art. II.
     *
     * Se pregunta al modelo y no al `JOIN` del expediente porque el precinto físico
     * no puede depender de que una lectura traiga la tipología rellena: un `null`
     * silencioso ahorraría la guarda sanitaria sobre una máquina perecedera.
     */
    private function isPerishableMachine(Incident $incident): bool
    {
        $machine = $this->machineRepo->findById((int)$incident->getMachineId(), false);

        return $machine !== null && $machine->getMachineType()->requiresSanitaryWatch();
    }

    /**
     * Hito temporal previo del expediente para el sello efectivo (§5.1, `QA 4`).
     */
    private function milestoneAt(?string $timestamp): ?DateTimeImmutable
    {
        return ($timestamp !== null && trim($timestamp) !== '') ? new DateTimeImmutable($timestamp) : null;
    }

    /**
     * El reintegro del expediente ya fue regularizado por Coordinación (`QA 2`).
     *
     * Sólo cuenta cuando hay reclamaciones y ninguna espera dictamen: ese es el
     * supuesto en que el cierre no puede volver a dictaminar el saldo y el hallazgo
     * del técnico debe quedar como Nota Interna de Taller.
     */
    private function refundAlreadyRegularized(int $incidentId): bool
    {
        $cases = $this->refundRepo->findRestrictedByIncident($incidentId);
        if ($cases === []) {
            return false;
        }

        foreach ($cases as $case) {
            if ($case->awaitsInspection()) {
                return false;
            }
        }

        return true;
    }

    /**
     * Hojas de servicio de la avería (Módulo 19), resuelto bajo demanda.
     *
     * La lectura del albarán comparte este repositorio con el cierre firmado: la
     * vigencia de una hoja se decide comparando su ancla (`resolution_at`) con la
     * resolución de la incidencia, y esa regla tiene un solo dueño (contratos §6.2).
     */
    private function serviceSheets(): IncidentServiceSheetRepositoryInterface
    {
        return $this->serviceSheetRepo ??= new PdoIncidentServiceSheetRepository();
    }

    /**
     * Servicio de aplicación de la trazabilidad de repuestos y del cierre técnico.
     *
     * Se le inyecta el `AuditLogger` de verdad (T-PAUSE-23): el cierre de la avería por
     * la ruta del técnico tiene que dejar su evento `RESOLVE_INCIDENT` en `audit_log`
     * —con las declaraciones sanitarias, el diagnóstico y la solución congelados— y no
     * sólo el rastro de `incident_history`. Sin él, el visor de auditoría del
     * coordinador quedaba ciego ante estos cierres (Art. III).
     */
    private function traceability(): SparePartTraceabilityService
    {
        return $this->traceabilityService ??= new SparePartTraceabilityService(
            requestRepo: new PdoSparePartRequestRepository(),
            replacedPartRepo: new PdoIncidentReplacedPartRepository(),
            sparePartRepo: new PdoSparePartRepository(),
            incidentRepo: $this->incidentRepo,
            machineRepo: $this->machineRepo,
            vanStockService: new VanStockService(new PdoVanStockRepository()),
            serviceSheetRepo: new PdoIncidentServiceSheetRepository(),
            auditLogger: new AuditLogger(new PdoAuditLogRepository()),
            notificationEnqueuer: $this->notifications()
        );
    }

    /**
     * Servicio de aplicación del hilo de comentarios, resuelto bajo demanda.
     *
     * La fotografía in situ la escribe el servicio, punto único de las rutas de comentario
     * de los tres perfiles; el controlador le entrega el MISMO subidor y el MISMO
     * compensador que posee, de modo que la compensación del fichero (EARS-05.3) tiene una
     * sola implementación en toda la ruta y nadie reimplementa el borrado.
     */
    private function comments(): IncidentCommentService
    {
        return $this->commentService ??= new IncidentCommentService(
            $this->incidentRepo,
            null,
            $this->fileUploader,
            $this->compensator(),
            $this->notifications()
        );
    }

    /**
     * Compensador del fichero de evidencia, resuelto bajo demanda y compuesto sobre el
     * mismo subidor que escribe las fotografías de este controlador (ver
     * `FileStorageCompensator`).
     */
    private function compensator(): FileStorageCompensator
    {
        return $this->fileCompensator ??= new FileStorageCompensator($this->fileUploader);
    }

    /**
     * Servicio de aplicación del ciclo de pausa por bloqueo de sede (Módulo 11).
     *
     * Se le inyecta el repositorio de incidencias ya resuelto del controlador para no
     * abrir una segunda conexión PDO ni resolver dos veces el mismo colaborador.
     */
    private function pauses(): IncidentPauseService
    {
        return $this->pauseService ??= new IncidentPauseService(
            incidentRepo: $this->incidentRepo,
            notificationEnqueuer: $this->notifications()
        );
    }

    /**
     * Repositorio de jornada y turnos del técnico (Módulo 21), resuelto bajo demanda.
     */
    private function shifts(): TechnicianShiftRepositoryInterface
    {
        return $this->shiftRepo ??= new PdoTechnicianShiftRepository();
    }

    /**
     * Borrador seguro del parte técnico ante una cuarentena biológica sobrevenida (RF-10).
     *
     * Se resuelve bajo demanda, como el resto de colaboradores opcionales: su instancia por
     * defecto abre conexión con el motor de auditoría y este controlador también se construye
     * en suites unitarias sin base de datos.
     */
    private function safeguards(): SanitaryReportSafeguardService
    {
        return $this->sanitarySafeguard ??= new SanitaryReportSafeguardService();
    }

    /**
     * POST /api/technician/batch-recalls/machines/{machineId}/execute
     *
     * Respaldo SAT de una retirada unificada. El perímetro se comprueba antes
     * de abrir la transacción: una máquina ajena al técnico responde 403 y una
     * máquina inexistente, 404.
     */
    public function executeBatchRecallMachine(Request $request): Response
    {
        try {
            $actor = $this->extractActor($request);
            if ((int)$actor['id'] <= 0) {
                return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
            }

            $machineId = $this->positiveDexMachineId($request);
            if ($this->machineRepo->findById($machineId) === null) {
                throw BatchRecallNotFoundException::machine($machineId);
            }

            $perimeter = $this->usageWearGateway()->findActorPerimeter((int)$actor['id'], $machineId);
            if ($perimeter === null || !(bool)($perimeter['is_covered_technician'] ?? false)) {
                return Response::error(
                    'MACHINE_OUTSIDE_TECHNICIAN_SCOPE',
                    'La máquina queda fuera del ámbito del técnico.',
                    403,
                    ['machine_id' => $machineId]
                );
            }

            return Response::json(
                $this->batchExecution()->executeMachineRecall(
                    $machineId,
                    $request->getParsedBody(),
                    (int)$actor['id'],
                    'TECHNICIAN',
                    (string)$actor['name']
                ),
                200,
                'Retirada sanitaria de máquina registrada.'
            );
        } catch (BatchRecallConflictException|BatchRecallForbiddenException|BatchRecallValidationException|BatchRecallNotFoundException $exception) {
            $details = $exception->getDetails();
            if ($exception->getField() !== null) {
                $details['field'] = $exception->getField();
            }

            return Response::error(
                $exception->getErrorCode(),
                $exception->getMessage(),
                $exception->getHttpStatusCode(),
                $details !== [] ? $details : null
            );
        } catch (InvalidArgumentException $exception) {
            return Response::error('INVALID_REQUEST', $exception->getMessage(), 422);
        }
    }

    private function batchExecution(): BatchRecallExecutionService
    {
        if ($this->batchRecallExecution !== null) {
            return $this->batchRecallExecution;
        }

        $pdo = $this->pdo();
        $audit = new AuditLogger(new PdoAuditLogRepository($pdo));

        return $this->batchRecallExecution = new BatchRecallExecutionService(
            new PdoBatchRecallCampaignRepository($pdo),
            new PdoBatchRecallTargetRepository($pdo),
            new PdoBatchRecallGateway($pdo),
            $this->userRepo,
            new PdoSanitarySpoilageRecordRepository($pdo),
            new PdoTransactionManager($pdo),
            $audit
        );
    }

    private function usageWearGateway(): UsageWearGatewayInterface
    {
        return $this->usageWearGateway ??= new PdoUsageWearGateway($this->pdo());
    }

    private function pdo(): PDO
    {
        return $this->pdo ??= \VendGuard\Infrastructure\Database\ConnectionFactory::getConnection();
    }

    /**
     * GET /api/technician/my-route
     * 
     * Devuelve la lista ordenada de averías asignadas a la ruta del técnico autenticado (RF-07).
     * Incluye datos completos de máquina (con planta/ala) y ubicación (con dirección y teléfono).
     */
    public function getMyRoute(Request $request): Response
    {
        $technicianId = $request->getAttribute('user_id');
        if ($technicianId === null || !is_numeric($technicianId)) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }
        $techId = (int)$technicianId;

        // Estados activos de ruta (ASSIGNED, IN_PROGRESS, PENDING_PARTS) más las pausadas por
        // bloqueo de sede (PENDING_INFO). La parada en espera se sigue mostrando en "Mi Ruta"
        // para que el técnico pueda omitirla y continuar con las siguientes visitas sin bloqueo
        // (Módulo 11, RF-05.5).
        $routeStatuses = ['ASSIGNED', 'IN_PROGRESS', 'PENDING_PARTS', 'PENDING_INFO'];

        // Dos caminos y UN solo payload (Módulo 12 · T-HYBRID-27 · RNF-01): si el repositorio
        // declara el tablero, la bandeja entera se lee en UNA sola consulta —el presupuesto de
        // 250 ms admite 5,7 vueltas con el enlace medido y la composición costaba seis—; si no
        // lo declara (dobles de prueba, motores sin la capacidad), la parada se compone con las
        // lecturas ordinarias, por lote cuando existen. Los dos caminos publican exactamente los
        // mismos campos, porque la tarjeta se construye en un único sitio (`stopPayload()`).
        $routeData = $this->incidentRepo instanceof TechnicianRouteBoardRepositoryInterface
            ? $this->routeFromBoard($techId, $routeStatuses)
            : $this->routeFromReads($techId, $routeStatuses);

        // D4: Coincidencia en Sede con reponedores en turno de la misma sede.
        $routeData = $this->withSiteCoincidence($routeData, $techId);

        // Insignia de cobertura de repuestos en cada parada (Módulo 23, RF-05.4,
        // QA 3). Es informativa: no reactiva la avería ni toca sus solicitudes.
        // Un fallo transitorio en la lectura de stock no interrumpe la ruta del técnico.
        try {
            $routeData = $this->withVanStockReadiness($routeData, $techId);
        } catch (\Throwable $readinessError) {
            // Se conserva routeData tal cual sin abortar
        }

        // Contexto oportunista opcional (Módulo 16, RF-01.2 y RF-03.1). La raíz sigue
        // siendo el array de paradas cuando el cliente no lo pide: los contratos de los
        // Módulos 03, 07, 11 y 15 no pueden cambiar de forma por una extensión.
        if (!$this->isTruthyQueryFlag($request->getQuery('include_opportunistic_context'))) {
            return Response::json($routeData, 200);
        }

        if (!$this->incidentRepo instanceof OpportunisticIncidentRepositoryInterface) {
            // Dobles de prueba sin la capacidad: se publica el contexto vacío, no un
            // error, porque la ruta ordinaria sigue siendo válida.
            return Response::json([
                'stops' => $routeData,
                'enabled_locations' => [],
                'pending_critical_stops_other_locations' => [],
            ], 200);
        }

        $now = new DateTimeImmutable('now');
        $enabledLocations = $this->incidentRepo->findOpportunisticEnabledLocations(
            $techId,
            $now,
            $this->isTruthyQueryFlag($request->getQuery('form_opened_within_grace'))
        );

        // Sin sede destino: el contexto de ruta no opera sobre una sede concreta, así
        // que se publican todas las paradas críticas o sanitarias que esperan al
        // técnico. El centinela 0 no colisiona con ninguna sede persistida.
        $pendingStops = $this->incidentRepo->findPendingCriticalStopsInOtherLocations($techId, 0);

        return Response::json([
            'stops' => $routeData,
            'enabled_locations' => $enabledLocations,
            'pending_critical_stops_other_locations' => array_map(
                $this->pendingCriticalStopPayload(...),
                $pendingStops
            ),
        ], 200);
    }

    /**
     * Anexa `site_coincidence` a cada parada con reponedores en turno de la
     * misma sede (D4, Art. V.4). Es informativo y nunca bloquea la ruta.
     *
     * @param list<array<string, mixed>> $stops
     * @return list<array<string, mixed>>
     */
    private function withSiteCoincidence(array $stops, int $technicianId): array
    {
        $locationIds = [];
        foreach ($stops as $stop) {
            $locationId = (int)($stop['location']['id'] ?? 0);
            if ($locationId > 0) {
                $locationIds[$locationId] = $locationId;
            }
        }

        if ($locationIds === []) {
            return $stops;
        }

        try {
            $coincidences = (new \VendGuard\Infrastructure\Repository\PdoRestockerSatSynergyGateway())
                ->technicianCoincidences($technicianId, array_values($locationIds));
        } catch (\Throwable $exception) {
            return $stops;
        }

        foreach ($stops as &$stop) {
            $locationId = (int)($stop['location']['id'] ?? 0);
            $stop['site_coincidence'] = $coincidences[$locationId] ?? [];
        }
        unset($stop);

        return $stops;
    }

    /**
     * Anexa `van_stock_readiness` a cada parada de la ruta (Módulo 23).
     *
     * El calculador es puro y recibe las solicitudes `PENDING` de cada avería y
     * el saldo de la furgoneta del técnico autenticado. Los saldos se leen con el
     * `user_id` del token —nunca con un identificador de la petición— y el
     * resultado no escribe ni cambia el estado de la avería (Art. V.4, C5).
     *
     * Con un doble de prueba sin base de datos la parada publica
     * `NOT_APPLICABLE`: la insignia es informativa y no puede tumbar la ruta.
     *
     * @param list<array<string, mixed>> $stops Paradas ya compuestas.
     * @param int $technicianId Técnico autenticado.
     * @return list<array<string, mixed>>
     */
    private function withVanStockReadiness(array $stops, int $technicianId): array
    {
        if ($stops === []) {
            return $stops;
        }

        $rows = [];
        foreach ($stops as $stop) {
            $rows[] = [
                'incident_id' => (int)($stop['id'] ?? 0),
                'status' => (string)($stop['status'] ?? ''),
                'assigned_technician_id' => $technicianId,
            ];
        }

        $pendingRequestsByIncident = [];
        $vanStockByTechnicianAndPart = [];

        if ($this->hasVanStockReadinessSources()) {
            $eligibleIncidentIds = [];
            foreach ($rows as $row) {
                if (in_array($row['status'], VanStockReadinessCalculator::ACTIVE_INCIDENT_STATUSES, true)) {
                    $eligibleIncidentIds[] = $row['incident_id'];
                }
            }

            if ($eligibleIncidentIds !== []) {
                $repository = $this->sparePartRequests();
                if ($repository instanceof \VendGuard\Core\Domain\Repository\SparePartRequestPendingSummaryInterface) {
                    $pendingRequestsByIncident = $repository->findPendingSummaryByIncidentIds($eligibleIncidentIds);
                } else {
                    $requestsByIncident = $this->pendingSparePartRequestsByIncident($eligibleIncidentIds);
                    $pendingRequestsByIncident = VanStockReadinessCalculator::summarizePendingRequests(
                        $requestsByIncident
                    );
                }
            }

            $vanStockRepo = $this->vanStock();
            if ($vanStockRepo instanceof \VendGuard\Core\Domain\Repository\VanStockQuantityMapInterface) {
                $vanStockByTechnicianAndPart = $vanStockRepo->findQuantityMapByTechnicianIds([$technicianId]);
            } else {
                foreach ($vanStockRepo->listByTechnician($technicianId) as $item) {
                    $vanStockByTechnicianAndPart[$item->technicianId][$item->sparePartId] = $item->quantityAvailable;
                }
            }
        }

        $readiness = (new VanStockReadinessCalculator())->calculate(
            $rows,
            $pendingRequestsByIncident,
            $vanStockByTechnicianAndPart
        );

        foreach ($stops as $index => $stop) {
            $stops[$index]['van_stock_readiness'] = $readiness[(int)($stop['id'] ?? 0)]
                ?? $this->notApplicableVanStockReadiness();
        }

        return $stops;
    }

    /**
     * Solicitudes `PENDING` de varias paradas en una sola lectura cuando el
     * repositorio declara la capacidad de lote; si no, mantiene el camino
     * individual de los dobles de prueba y de implementaciones antiguas.
     *
     * @param list<int> $incidentIds
     * @return array<int, list<\VendGuard\Core\Domain\Model\SparePartRequest>>
     */
    private function pendingSparePartRequestsByIncident(array $incidentIds): array
    {
        $repository = $this->sparePartRequests();

        if ($repository instanceof SparePartRequestBatchRepositoryInterface) {
            return $repository->findPendingByIncidentIds($incidentIds);
        }

        $grouped = [];
        foreach ($incidentIds as $incidentId) {
            $requests = [];
            foreach ($repository->findByIncidentId($incidentId) as $request) {
                if ($request->getStatus() === SparePartRequestStatus::PENDING) {
                    $requests[] = $request;
                }
            }

            if ($requests !== []) {
                $grouped[$incidentId] = $requests;
            }
        }

        return $grouped;
    }

    /**
     * ¿Hay fuente de datos para la insignia? El adaptador PDO de expedientes
     * implica el motor vivo; un doble de prueba sólo enciende la lectura si la
     * suite inyecta expresamente los dos repositorios de apoyo.
     */
    private function hasVanStockReadinessSources(): bool
    {
        return ($this->sparePartRequestRepo !== null && $this->vanStockRepo !== null)
            || $this->incidentRepo instanceof PdoIncidentRepository;
    }

    private function sparePartRequests(): SparePartRequestRepositoryInterface
    {
        return $this->sparePartRequestRepo ??= new PdoSparePartRequestRepository();
    }

    private function vanStock(): VanStockRepositoryInterface
    {
        return $this->vanStockRepo ??= new PdoVanStockRepository();
    }

    /**
     * Descriptor neutro para una parada sin datos de cobertura.
     *
     * @return array{
     *   status: string,
     *   badge_label: null,
     *   covered_references: int,
     *   total_catalog_references: int,
     *   has_out_of_catalog_requests: bool
     * }
     */
    private function notApplicableVanStockReadiness(): array
    {
        return [
            'status' => VanStockReadinessCalculator::STATUS_NOT_APPLICABLE,
            'badge_label' => null,
            'covered_references' => 0,
            'total_catalog_references' => 0,
            'has_out_of_catalog_requests' => false,
        ];
    }

    /**
     * La bandeja compuesta con las lecturas ordinarias (camino de reserva).
     *
     * Es el camino que corre para todo repositorio que no declare el tablero —los dobles de las
     * suites unitarias, sin ir más lejos— y conserva la cura por lotes de T-HYBRID-27: una sola
     * lectura por familia y ninguna por parada cuando la capacidad existe, y una lectura por
     * identificador único cuando no.
     *
     * @param int $technicianId
     * @param list<string> $routeStatuses
     * @return list<array<string, mixed>>
     */
    private function routeFromReads(int $technicianId, array $routeStatuses): array
    {
        $incidents = $this->incidentRepo->findAssignedToTechnician($technicianId, $routeStatuses);

        // Recuento agregado de las conversaciones de TODA la ruta en una sola consulta
        // (RF-01.1 · T-HYBRID-27): pedirlo parada a parada costaba una ida y vuelta por
        // expediente —patrón N+1, medido como la causa de que «Mi Ruta» fuera la peor de
        // las operaciones contra el motor remoto—. El mapa se resuelve una vez y la parada
        // publica 0 cuando el expediente no tiene hilo.
        $incidentIds = [];
        $machineIds = [];
        $locationIds = [];
        foreach ($incidents as $incident) {
            $id = $incident->getId();
            if ($id !== null) {
                $incidentIds[] = $id;
            }

            $machineIds[$incident->getMachineId()] = true;
            $locationIds[$incident->getLocationId()] = true;
        }

        $commentCounts = $this->incidentRepo->countCommentsForIncidents($incidentIds, true);

        // La última Nota Interna de Taller de cada parada se lee también por LOTE
        // (RF-05.2.2): el técnico SAT recibe la nota y la foto del escalado en su
        // tarjeta, sin abrir el hilo y sin una consulta por expediente (RNF-01).
        $workshopNotes = $this->workshopNotesByIds($incidentIds);

        // Las otras tres lecturas de la parada —máquina, sede y ajustes preventivos de la
        // puerta sanitaria— se resuelven también por LOTES, y por el mismo motivo medido:
        // contra el motor remoto cada una costaba una ida y vuelta por parada (patrón N+1,
        // Módulo 12 · T-HYBRID-27), y eran esas tres vueltas por parada las que agotaban el
        // presupuesto de RNF-01. La lectura de lote es del repositorio real; si un doble de
        // prueba no declara la capacidad, cada parada conserva su lectura individual y el
        // contrato publicado no cambia.
        $machines             = $this->machinesByIds(array_keys($machineIds));
        $locations            = $this->locationsByIds(array_keys($locationIds));
        $sanitaryRequirements = $this->pauses()->sanitaryResolutionRequirements($incidents);

        $routeData = [];
        foreach ($incidents as $incident) {
            $routeData[] = $this->stopPayload(
                $incident,
                $machines[$incident->getMachineId()] ?? null,
                $locations[$incident->getLocationId()] ?? null,
                $commentCounts[(int)$incident->getId()] ?? 0,
                $this->siteResponseSincePause($incident),
                $sanitaryRequirements[(int)$incident->getId()] ?? false,
                $workshopNotes[(int)$incident->getId()] ?? null
            );
        }

        return $routeData;
    }

    /**
     * La bandeja leída de UNA sola vez por el tablero del repositorio (camino del motor real).
     *
     * El tablero entrega, por parada, el expediente y sus hechos ya hidratados: la máquina, la
     * sede, los ajustes preventivos de la puerta sanitaria, el recuento de conversación y la marca
     * de respuesta de la sede. Con ellos no queda ninguna lectura que hacer aquí: la única decisión
     * que se toma es la sanitaria, y se toma con el MISMO predicado que el cierre
     * (`sanitaryResolutionRequirements()`, que recibe los ajustes ya leídos en lugar de volver a
     * consultarlos).
     *
     * @param int $technicianId
     * @param list<string> $routeStatuses
     * @return list<array<string, mixed>>
     */
    private function routeFromBoard(int $technicianId, array $routeStatuses): array
    {
        if (!$this->incidentRepo instanceof TechnicianRouteBoardRepositoryInterface) {
            // El llamante ya comprobó la capacidad: esta guarda sólo evita que una llamada suelta
            // a este método ejecute una lectura que el repositorio no sabe hacer.
            return $this->routeFromReads($technicianId, $routeStatuses);
        }

        $board = $this->incidentRepo->findRouteBoard($technicianId, $routeStatuses);

        $incidents         = [];
        $settingsByMachine = [];
        foreach ($board as $stop) {
            $incidents[] = $stop['incident'];
            // Si dos paradas comparten máquina, los ajustes son los mismos: el mapa los resuelve
            // una vez y la regla sanitaria los lee de aquí sin volver a consultar nada.
            $settingsByMachine[$stop['incident']->getMachineId()] = $stop['settings'];
        }

        $sanitaryRequirements = $this->pauses()->sanitaryResolutionRequirements($incidents, $settingsByMachine);

        $routeData = [];
        foreach ($board as $stop) {
            $incident = $stop['incident'];

            $routeData[] = $this->stopPayload(
                $incident,
                $stop['machine'],
                $stop['location'],
                $stop['comments_total'],
                $stop['site_response_since_pause'],
                $sanitaryRequirements[(int)$incident->getId()] ?? false,
                $stop['workshop_note'] ?? null
            );
        }

        return $routeData;
    }

    /**
     * Última Nota Interna de Taller por parada (RF-05.2.2, Art. V.4).
     *
     * La capacidad es opcional: los dobles de prueba que no la declaran publican
     * `null` y la tarjeta simplemente no pinta el bloque interno, sin una lectura
     * por parada ni un contrato distinto.
     *
     * @param list<int> $incidentIds
     * @return array<int, array{note: string, author_name: string, photo_path: string|null, created_at: string|null}>
     */
    private function workshopNotesByIds(array $incidentIds): array
    {
        if (!$this->incidentRepo instanceof IncidentWorkshopNotesRepositoryInterface) {
            return [];
        }

        return $this->incidentRepo->findLastInternalNotesForIncidents($incidentIds);
    }

    /**
     * La tarjeta de una parada: UNA sola definición del payload de la ruta (RF-07, RF-MAP-08).
     *
     * Existe para que los dos caminos de lectura —el tablero de una consulta y la composición por
     * lecturas— no puedan publicar campos distintos ni en orden distinto: la cura de rendimiento
     * (Módulo 12 · T-HYBRID-27) no puede convertirse en una deriva del contrato.
     *
     * @param Incident $incident Expediente de la parada.
     * @param Machine|null $machine Máquina viva, o `null` si ya no existe (se publica el dato
     *        denormalizado del expediente).
     * @param Location|null $location Sede viva, o `null` por el mismo motivo.
     * @param int $commentsCount Totalidad de mensajes del hilo (públicos y notas internas, RF-02.3).
     * @param bool $siteResponseSincePause Marca derivada de RF-05.6 (respuesta pública de sede
     *        posterior al inicio de la pausa vigente).
     * @param bool $sanitaryResolutionRequired Puerta sanitaria del cierre (RF-03.5.2, Art. II).
     * @return array<string, mixed>
     */
    private function stopPayload(
        Incident $incident,
        ?Machine $machine,
        ?Location $location,
        int $commentsCount,
        bool $siteResponseSincePause,
        bool $sanitaryResolutionRequired,
        ?array $workshopNote = null
    ): array
    {
        return [
            'id'          => $incident->getId(),
            'ticket_code' => $incident->getTicketCode(),
            'urgency'     => $incident->getUrgency()->value,
            'status'      => $incident->getStatus()->value,
            // Trazabilidad oportunista (Módulo 16, RF-06.4): la insignia de la parada
            // distingue si la avería nació in situ o se asumió, y con qué motivo.
            'opportunistic_mode'               => $incident->getOpportunisticMode()?->value,
            'opportunistic_mode_label'         => $incident->getOpportunisticMode()?->label(),
            'opportunistic_origin_reason'      => $incident->getOpportunisticOriginReason()?->value,
            'opportunistic_origin_label'       => $incident->getOpportunisticOriginReason()?->label(),
            'opportunistic_informant_name'     => $incident->getOpportunisticInformantName(),
            'chronic_predecessor_incident_id'  => $incident->getChronicPredecessorIncidentId(),
            'machine'     => [
                'id'         => $machine?->getId(),
                'code'       => $machine?->getCode() ?? $incident->getMachineCode(),
                'model'      => $machine?->getModel() ?? $incident->getMachineModel(),
                'floor_wing' => $machine?->getFloorWing(),
            ],
            'location'    => [
                'id'            => $location?->getId(),
                'name'          => $location?->getName() ?? $incident->getLocationName(),
                'address'       => $location?->getAddress(),
                'contact_phone' => $location?->getContactPhone(),
                // Coordinates for the one-tap GPS navigation button (RF-MAP-08).
                'latitude'      => $location?->getLatitude(),
                'longitude'     => $location?->getLongitude(),
            ],
            'category'             => $incident->getCategory()->value,
            'description'          => $incident->getDescription(),
            'started_at'           => $incident->getStartedAt(),
            'pending_parts_reason' => $incident->getPendingPartsReason(),
            'created_at'           => $incident->getCreatedAt(),
            // Estado de la pausa por bloqueo de sede (Módulo 11, RF-05.5): la tarjeta de
            // la parada necesita la marca temporal del intervalo vivo, el acumulado de
            // segundos pausados y el motivo tipificado que declaró el técnico.
            'paused_at'                   => $incident->getPausedAt(),
            'total_pending_info_seconds'  => $incident->getTotalPendingInfoSeconds(),
            'pending_info_reason_category' => $incident->getPendingInfoReasonCategory()?->value,
            'pending_info_reason_category_label' => $incident->getPendingInfoReasonCategory()?->label(),
            'pending_info_reason_text'    => $incident->getPendingInfoReasonText(),
            // Respuesta de la sede durante la pausa (RF-05.6, enmienda E-1): marca DERIVADA
            // —comentario público de sede posterior al inicio de la pausa vigente— que avisa
            // al técnico de que la respuesta que esperaba ya está en el hilo. Viaja resuelta
            // por el camino que la obtuvo: el tablero la trae de su única consulta y la
            // composición la pregunta por parada pausada.
            'site_response_since_pause'   => $siteResponseSincePause,
            // Insignia de conversación de la parada (RF-01.1): el técnico de ruta contabiliza
            // la TOTALIDAD de mensajes, públicos y notas internas de taller, porque su canal sí
            // tiene acceso legítimo a ambos (RF-02.3). El número llega resuelto por el camino
            // que lo obtuvo —agregado por lote o recuento del tablero— y sin hilo la parada
            // publica 0, nunca un valor ausente.
            'comments_count'       => $commentsCount,
            // Rastro del escalado desde la parada del reponedor (RF-04.1, RF-05.2.2):
            // la tarjeta técnica enciende con estos campos la insignia «⚡ Escalado por
            // Reponedor In Situ». Sin publicarlos, el payload real nunca la activa.
            'escalated_from_restocker_id' => $incident->getEscalatedFromRestockerId(),
            'escalated_to_sat_at'         => $incident->getEscalatedToSatAt(),
            // Nota Interna de Taller y foto del escalado (RF-05.2.2, Art. V.4): el
            // técnico SAT es el destinatario legítimo de la nota. La lectura llega por
            // lote y, sin nota, la parada publica null —nunca un valor inventado—.
            'workshop_internal_note'        => $workshopNote['note'] ?? null,
            'workshop_internal_note_at'     => $workshopNote['created_at'] ?? null,
            'workshop_internal_note_author' => $workshopNote['author_name'] ?? null,
            'workshop_internal_photo_path'  => $workshopNote['photo_path'] ?? null,
            'photo_path'                    => $incident->getPhotoPath(),
            // Puerta sanitaria del cierre (RF-03.5.2, Art. II): la consulta es pura
            // —sin escrituras al pintar la ruta— y anticipa en la interfaz el bloqueo
            // que la resolución aplicará de verdad (máquina en cuarentena o reloj
            // biológico vencido en tipología bajo vigilancia sanitaria).
            'sanitary_resolution_required' => $sanitaryResolutionRequired,
            ...$this->stopSlaPayload($incident, $machine),
        ];
    }

    /**
     * Contrato SLA de una parada de «Mi Ruta» (Módulo 30, RF-07.4).
     *
     * La tarjeta móvil ya sabe describir el contrato cuando recibe estos campos;
     * publicarlos aquí mantiene la parada online y offline con la misma forma y
     * evita que el técnico vea «Contrato sin asignar» en un aviso sellado.
     *
     * @return array<string, mixed>
     */
    private function stopSlaPayload(Incident $incident, ?Machine $machine): array
    {
        $dueAt = $this->stopSlaDeadline($incident);
        $isColdChainCritical = $machine !== null && SlaTargetCalculator::isColdChainRisk(
            $machine->getMachineType(),
            $incident->getCategory(),
            $incident->getUrgency()
        );
        $isContractualCritical = $this->isStopContractualCritical($dueAt, $incident->getPausedAt());

        return [
            'sla_tier_snapshot' => $incident->getSlaTierSnapshot()->value,
            'sla_tier_label' => $incident->getSlaTierLabel(),
            'sla_target_minutes' => $incident->getSlaTargetMinutes(),
            'sla_target_at' => $incident->getSlaTargetAt(),
            'sla_due_at' => $dueAt,
            'critical_reason' => $isColdChainCritical
                ? 'COLD_CHAIN'
                : ($isContractualCritical ? 'CONTRACTUAL_SLA' : null),
            'is_cold_chain_critical' => $isColdChainCritical,
            'is_contractual_critical' => $isContractualCritical,
        ];
    }

    /**
     * Vencimiento efectivo de la parada, con el sello persistido como fuente
     * principal y el cálculo determinista como respaldo para avisos antiguos.
     */
    private function stopSlaDeadline(Incident $incident): ?string
    {
        $sealedTargetAt = $incident->getSlaTargetAt();
        if ($sealedTargetAt !== null && trim($sealedTargetAt) !== '') {
            try {
                return (new DateTimeImmutable($sealedTargetAt))->format(DATE_ATOM);
            } catch (\Throwable) {
                // Una huella corrupta no debe tumbar la ruta: se recalcula desde el objetivo sellado.
            }
        }

        $createdAt = $incident->getCreatedAt();
        if ($createdAt === null || trim($createdAt) === '') {
            return null;
        }

        try {
            $targetSeconds = ($incident->getSlaTargetMinutes() * 60)
                + max(0, $incident->getTotalPendingInfoSeconds());

            return (new DateTimeImmutable($createdAt))
                ->modify('+' . $targetSeconds . ' seconds')
                ->format(DATE_ATOM);
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Frontera inclusiva de 240 min, congelada en `paused_at` si hay una pausa viva.
     */
    private function isStopContractualCritical(?string $slaDueAt, ?string $pausedAt = null): bool
    {
        if ($slaDueAt === null || trim($slaDueAt) === '') {
            return false;
        }

        try {
            $due = new DateTimeImmutable($slaDueAt);
            $reference = $pausedAt !== null && trim($pausedAt) !== ''
                ? (new DateTimeImmutable($pausedAt))->getTimestamp()
                : time();
        } catch (\Throwable) {
            return false;
        }

        return ($due->getTimestamp() - $reference) <= (240 * 60);
    }

    /**
     * Máquinas de las paradas leídas por LOTE cuando el repositorio declara la capacidad
     * (`MachineBatchRepositoryInterface`), y una por una —deduplicada— cuando no la declara.
     *
     * La reserva está al servicio de los dobles de prueba que sólo implementan el contrato
     * principal, igual que `siteResponseSincePause()`; el camino que corre contra el motor remoto
     * es el de lote, que es el que certifica la medición de RNF-01 (Módulo 12 · T-HYBRID-27).
     *
     * @param list<int> $machineIds
     * @return array<int, Machine|null> Mapa `id de máquina => máquina o null`.
     */
    private function machinesByIds(array $machineIds): array
    {
        if ($machineIds === []) {
            return [];
        }

        if ($this->machineRepo instanceof MachineBatchRepositoryInterface) {
            return $this->machineRepo->findManyByIds($machineIds);
        }

        $byId = [];
        foreach ($machineIds as $machineId) {
            $byId[(int)$machineId] = $this->machineRepo->findById((int)$machineId);
        }

        return $byId;
    }

    /**
     * Sedes de las paradas leídas por LOTE cuando el repositorio declara la capacidad
     * (`LocationBatchRepositoryInterface`), y una por una —deduplicada— cuando no la declara.
     *
     * @param list<int> $locationIds
     * @return array<int, Location|null> Mapa `id de sede => sede o null`.
     */
    private function locationsByIds(array $locationIds): array
    {
        if ($locationIds === []) {
            return [];
        }

        if ($this->locationRepo instanceof LocationBatchRepositoryInterface) {
            return $this->locationRepo->findManyByIds($locationIds);
        }

        $byId = [];
        foreach ($locationIds as $locationId) {
            $byId[(int)$locationId] = $this->locationRepo->findById((int)$locationId);
        }

        return $byId;
    }

    /**
     * Marca de respuesta de la sede sobre la pausa vigente (RF-05.6, enmienda E-1).
     *
     * Capacidad opcional del repositorio (`IncidentSiteResponseRepositoryInterface`):
     * los dobles de prueba que no la implementan devuelven `false`, que es el valor
     * honesto —sin consulta no consta respuesta— y mantiene el contrato de la ruta
     * estable para el frontend.
     */
    private function siteResponseSincePause(Incident $incident): bool
    {
        if (!$incident->isPendingInfo() || $incident->getId() === null) {
            return false;
        }

        return $this->incidentRepo instanceof IncidentSiteResponseRepositoryInterface
            && $this->incidentRepo->hasSiteResponseSinceCurrentPause((int)$incident->getId());
    }

    /**
     * GET /api/technician/root-causes
     *
     * Catálogo activo de causas raíz con sus soluciones activas para el modal de
     * resolución móvil (Módulo 25, RF-02.3 y RF-02.4, D3).
     *
     * La ruta acredita a cualquier usuario interno y este método restringe el
     * acceso a `TECHNICIAN` y `COORDINATOR`: la sede nunca alcanza el catálogo
     * maestro (Art. V.4, QA 5). Con `preferred_category`, las causas de esa
     * categoría y las transversales `OTHER` viajan primero y se marcan con
     * `is_suggested_for_category`, sin ocultar el resto del catálogo.
     */
    public function listActiveRootCauses(Request $request): Response
    {
        $user = $request->getAttribute('authenticated_user');
        $role = $user instanceof User
            ? $user->getRole()->value
            : strtoupper(trim((string)$request->getAttribute('user_role', '')));

        if ($role === '') {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al usuario autenticado.', 401);
        }

        if (!in_array($role, ['TECHNICIAN', 'COORDINATOR'], true)) {
            return Response::error(
                'FORBIDDEN',
                'Acceso denegado: el catálogo operativo de causas raíz sólo está disponible para Técnicos y Coordinación.',
                403,
                ['user_role' => $role]
            );
        }

        try {
            $preferredCategory = null;
            $rawPreferred = $request->getQuery('preferred_category');
            if ($rawPreferred !== null && trim((string)$rawPreferred) !== '') {
                $preferredCategory = IncidentCategory::fromString((string)$rawPreferred);
            }

            $entries = [];
            foreach ($this->rootCauses()->findActiveCatalogWithSolutions() as $cause) {
                $isSuggested = $preferredCategory !== null
                    && ($cause->getCategory() === $preferredCategory
                        || $cause->getCategory() === IncidentCategory::OTHER);

                $entries[] = [
                    'cause' => $cause,
                    'dto' => new RootCauseCatalogItemDto($cause, $isSuggested),
                ];
            }

            if ($preferredCategory !== null) {
                usort($entries, static function (array $a, array $b) use ($preferredCategory): int {
                    $rank = static function (array $entry) use ($preferredCategory): int {
                        $category = $entry['cause']->getCategory();
                        if ($category === $preferredCategory) {
                            return 0;
                        }

                        return $category === IncidentCategory::OTHER ? 1 : 2;
                    };

                    $comparison = $rank($a) <=> $rank($b);
                    if ($comparison !== 0) {
                        return $comparison;
                    }

                    return strcmp($a['cause']->getCode(), $b['cause']->getCode());
                });
            }

            return Response::json([
                'preferred_category' => $preferredCategory?->value,
                'items' => array_map(
                    static fn (array $entry): array => $entry['dto']->toArray(),
                    $entries
                ),
            ]);
        } catch (\InvalidArgumentException $exception) {
            return Response::error('INVALID_ROOT_CAUSE_CATEGORY', $exception->getMessage(), 422);
        } catch (\Throwable $exception) {
            error_log('[vendguard] ' . $exception);

            return Response::error(
                'INTERNAL_SERVER_ERROR',
                'No se pudo consultar el catálogo operativo de causas raíz.',
                500
            );
        }
    }

    /**
     * GET /api/technician/machines/{id}/history
     * 
     * Historial de averías de una máquina concreta para el técnico de ruta
     * (RF-07 / EARS H.1-H.5 de specs/technical/technician_machine_history_contracts.md).
     * Consulta de solo lectura, sin datos privados (Art. V.4), permitida únicamente
     * cuando el técnico autenticado tiene una avería de esa máquina en estados
     * activos de ruta (EARS H.3).
     */
    public function getMachineHistory(Request $request): Response
    {
        // 1. Identidad del técnico autenticado (EARS H.5: middleware TECHNICIAN).
        $technicianId = $request->getAttribute('user_id');
        if ($technicianId === null || !is_numeric($technicianId)) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }

        // 2. ID de máquina de la ruta.
        $rawMachineId = $request->getRouteParam('id');
        if ($rawMachineId === null || !ctype_digit((string)$rawMachineId)) {
            return Response::error('INVALID_MACHINE_ID', 'El ID de máquina de la ruta no es válido.', 400);
        }
        $machineId = (int)$rawMachineId;

        // 3. La máquina debe existir (404 si no, EARS H.4).
        $machine = $this->machineRepo->findById($machineId, withIncident: false);
        if ($machine === null) {
            return Response::error('MACHINE_NOT_FOUND', 'La máquina solicitada no existe.', 404);
        }

        // 4. Autorización: la máquina debe estar en la ruta activa del técnico
        //    (al menos una avería suya en estados de ruta, EARS H.3).
        $activeIncident = $this->incidentRepo->findActiveByMachineId($machineId);
        if (
            $activeIncident === null
            || $activeIncident->getAssignedTechnicianId() !== (int)$technicianId
        ) {
            return Response::error(
                'NOT_ASSIGNED_TO_TECHNICIAN',
                'Solo puedes consultar el historial de máquinas con una avería activa asignada a tu ruta.',
                403
            );
        }

        // 5. Historial completo de la máquina, excluyendo descartes (EARS H.1)
        //    con recuento de reaperturas por expediente (EARS H.2).
        $history = $this->incidentRepo->findAllByMachineId($machineId);
        $historyPayload = [];
        foreach ($history as $incident) {
            $classification = $this->resolutionTaxonomyPayload($incident);
            $historyPayload[] = [
                'id'              => $incident->getId(),
                'ticket_code'     => $incident->getTicketCode(),
                'status'          => $incident->getStatus()->value,
                'urgency'         => $incident->getUrgency()->value,
                'category'        => $incident->getCategory()->value,
                'description'     => $incident->getDescription(),
                'technician_name' => $incident->getTechnicianName(),
                'created_at'      => $incident->getCreatedAt(),
                'resolved_at'     => $incident->getResolvedAt(),
                'closed_at'       => $incident->getClosedAt(),
                'reopen_count'    => $this->incidentRepo->countReopenEvents((int)$incident->getId()),
                // Clasificación congelada al cierre (EARS 04.1, Art. III.3).
                // Una avería histórica sin clasificar publica `null` en ambos
                // bloques; nunca se rellena desde el catálogo vigente.
                'root_cause'        => $classification['root_cause'] ?? null,
                'standard_solution' => $classification['standard_solution'] ?? null,
            ];
        }

        return Response::json([
            'machine' => [
                'id'    => $machine->getId(),
                'code'  => $machine->getCode(),
                'model' => $machine->getModel(),
            ],
            'history' => $historyPayload,
        ], 200);
    }

    /**
     * Clasificación congelada de un expediente para las superficies del técnico
     * (EARS 04.1, Art. III.3).
     *
     * Se construye exclusivamente con los cinco snapshots de la avería: un
     * renombrado posterior del catálogo no puede reescribir lo que se declaró al
     * cerrar el expediente. Devuelve `null` cuando la avería no fue clasificada.
     *
     * @return array{
     *   root_cause: array{id: int, code: string, category: string, category_label: string|null, name: string},
     *   standard_solution: array{id: int, code: string, name: string}
     * }|null
     */
    private function resolutionTaxonomyPayload(Incident $incident): ?array
    {
        $rootCauseId = $incident->getRootCauseId();
        $standardSolutionId = $incident->getStandardSolutionId();
        $rootCauseCode = $incident->getRootCauseCodeSnapshot();
        $rootCauseCategory = $incident->getRootCauseCategorySnapshot();
        $rootCauseName = $incident->getRootCauseNameSnapshot();
        $solutionCode = $incident->getStandardSolutionCodeSnapshot();
        $solutionName = $incident->getStandardSolutionNameSnapshot();

        if ($rootCauseId === null || $standardSolutionId === null
            || $rootCauseCode === null || $rootCauseCategory === null || $rootCauseName === null
            || $solutionCode === null || $solutionName === null) {
            return null;
        }

        return [
            'root_cause' => [
                'id' => $rootCauseId,
                'code' => $rootCauseCode,
                'category' => $rootCauseCategory->value,
                'category_label' => $rootCauseCategory->label(),
                'name' => $rootCauseName,
            ],
            'standard_solution' => [
                'id' => $standardSolutionId,
                'code' => $solutionCode,
                'name' => $solutionName,
            ],
        ];
    }

    /**
     * GET /api/technician/incidents/{id}/detail
     *
     * Detalle de solo lectura de un expediente para el técnico de campo
     * (Módulo 25, `EARS 04.1`, contrato §3). Devuelve el resumen del ticket, la
     * máquina, la resolución congelada y los cierres anteriores preservados de
     * una reapertura en garantía (`C1`).
     *
     * Autorización: el técnico debe ser el responsable vigente del expediente o
     * haberlo sido en alguna asignación anterior; si no, basta con tener en su
     * ruta una avería activa de la misma máquina (la misma puerta que el
     * historial de máquina). Nunca publica costes de repuestos, reintegros ni
     * datos de contacto de la sede (Art. V.4).
     */
    public function getIncidentDetail(Request $request): Response
    {
        // 1. Identidad del técnico autenticado.
        $technicianId = $request->getAttribute('user_id');
        if ($technicianId === null || !is_numeric($technicianId)) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }
        $techId = (int)$technicianId;

        // 2. ID de incidencia de la ruta.
        $rawIncidentId = $request->getRouteParam('id');
        if ($rawIncidentId === null || !ctype_digit((string)$rawIncidentId)) {
            return Response::error('INVALID_INCIDENT_ID', 'El ID de incidencia de la ruta no es válido.', 400);
        }
        $incidentId = (int)$rawIncidentId;

        // 3. El expediente debe existir (404 si no).
        $incident = $this->incidentRepo->findById($incidentId);
        if ($incident === null) {
            return Response::error('INCIDENT_NOT_FOUND', "No se encontró ninguna incidencia con ID {$incidentId}.", 404);
        }

        // 4. Autorización. El historial se lee una sola vez y sirve tanto para
        //    acreditar la responsabilidad histórica como para reconstruir los
        //    cierres previos (EARS 04.1, C1).
        $historyRows = array_map(
            static fn ($row): array => [
                'action_note' => $row->getActionNote(),
                'created_at' => $row->getCreatedAt(),
            ],
            $this->incidentRepo->getHistory($incidentId)
        );

        $isResponsible = $incident->getAssignedTechnicianId() === $techId
            || $this->wasHistoricallyResponsible($historyRows, $techId);

        if (!$isResponsible) {
            $activeIncident = $this->incidentRepo->findActiveByMachineId($incident->getMachineId());
            $isResponsible = $activeIncident !== null
                && $activeIncident->getAssignedTechnicianId() === $techId;
        }

        if (!$isResponsible) {
            return Response::error(
                'NOT_ASSIGNED_TO_TECHNICIAN',
                'Solo puedes consultar el detalle de tus expedientes o de máquinas con una avería activa asignada a tu ruta.',
                403
            );
        }

        $classification = $this->resolutionTaxonomyPayload($incident);
        $previousClassifications = (new ResolutionTaxonomyHistoryParser())
            ->extractPreviousClassifications($historyRows);

        return Response::json([
            'incident' => [
                'id'            => $incident->getId(),
                'ticket_code'   => $incident->getTicketCode(),
                'status'        => $incident->getStatus()->value,
                'urgency'       => $incident->getUrgency()->value,
                'category'      => $incident->getCategory()->value,
                'description'   => $incident->getDescription(),
                'technician_name' => $incident->getTechnicianName(),
                'created_at'    => $incident->getCreatedAt(),
                'resolved_at'   => $incident->getResolvedAt(),
                'closed_at'     => $incident->getClosedAt(),
                'reopen_count'  => $this->incidentRepo->countReopenEvents($incidentId),
            ],
            'machine' => [
                'id'    => $incident->getMachineId(),
                'code'  => $incident->getMachineCode(),
                'model' => $incident->getMachineModel(),
            ],
            'resolution' => [
                'diagnosis'         => $incident->getResolutionDiagnosis(),
                'corrective_action' => $incident->getResolutionAction(),
                'root_cause'        => $classification['root_cause'] ?? null,
                'standard_solution' => $classification['standard_solution'] ?? null,
            ],
            'previous_classifications' => $previousClassifications,
        ], 200);
    }

    /**
     * ¿El técnico fue responsable del expediente en alguna asignación anterior?
     *
     * La asignación y la reasignación escriben su rastro en la nota inmutable de
     * `incident_history` con el formato del repositorio («Incidencia asignada al
     * técnico ID N.» / «Reasignación técnica: del técnico ID N al técnico ID M.»).
     * Se acepta cualquier nota de asignación que nombre al técnico, en la posición
     * de origen o de destino: en ambos casos fue responsable en algún momento.
     *
     * @param list<array{action_note: string|null, created_at: string|null}> $historyRows
     */
    private function wasHistoricallyResponsible(array $historyRows, int $technicianId): bool
    {
        foreach ($historyRows as $row) {
            $note = (string)($row['action_note'] ?? '');
            if (!str_contains($note, 'Incidencia asignada') && !str_contains($note, 'Reasignación técnica')) {
                continue;
            }

            if (preg_match_all('/técnico ID (\d+)/u', $note, $matches) === false) {
                continue;
            }

            foreach ($matches[1] as $candidate) {
                if ((int)$candidate === $technicianId) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * PATCH /api/technician/incidents/{id}/start
     * 
     * Inicia o reanuda la intervención técnica in situ frente a la máquina (RF-07 / EARS 7.1, 7.3).
     * Transiciona el estado a IN_PROGRESS y fija started_at.
     */
    public function startIntervention(Request $request): Response
    {
        // 1. Extraer y validar el ID de incidencia de la ruta
        $rawId = $request->getRouteParam('id');
        if ($rawId === null || !ctype_digit((string)$rawId)) {
            return Response::error('INVALID_INCIDENT_ID', 'El ID de incidencia de la ruta no es válido.', 400);
        }
        $incidentId = (int)$rawId;

        // 2. Extraer ID del técnico autenticado
        $technicianId = $request->getAttribute('user_id');
        if ($technicianId === null || !is_numeric($technicianId)) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }
        $techId = (int)$technicianId;

        // 3. Verificar existencia de la incidencia
        $incident = $this->incidentRepo->findById($incidentId);
        if ($incident === null) {
            return Response::error('INCIDENT_NOT_FOUND', "No se encontró ninguna incidencia con ID {$incidentId}.", 404);
        }

        // 3.b Metadatos de sincronización sin conexión (Módulo 24, contratos §6.2).
        //     Sin `client_mutation_id` la petición es online y el servicio no escribe
        //     nada en el libro de sincronización.
        $metadata = TechnicianOfflineSyncController::readMetadata($request);
        if ($metadata instanceof Response) {
            return $metadata;
        }

        // 4. Verificar asignación a este técnico
        if ($incident->getAssignedTechnicianId() !== $techId) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INCIDENT_OWNERSHIP_MISMATCH',
                'Esta incidencia no está asignada a tu ruta técnica.',
                'FORBIDDEN',
                403
            );
        }

        // 4.b Bloqueo de jornada (Módulo 21): el técnico debe tener un turno abierto en estado ON_SHIFT
        $activeShift = $this->shifts()->findActiveShiftByTechnician($techId);
        if ($activeShift === null || !$activeShift->isOpen() || !$activeShift->isOnShift()) {
            if ($activeShift !== null && $activeShift->isMealBreak()) {
                return Response::error(
                    'SHIFT_MEAL_BREAK',
                    'No puedes iniciar una intervención mientras estás en pausa de comida. Reanuda tu turno primero.',
                    422
                );
            }

            return Response::error(
                'SHIFT_NOT_ACTIVE',
                'Debes iniciar tu turno antes de comenzar una intervención en la máquina.',
                422
            );
        }

        // 5. Validar transición de estado. Con metadatos offline esta puerta no
        //    corre: un reenvío del mismo `client_mutation_id` debe devolver la
        //    respuesta original (§6.2) y el estado ya no admite la transición.
        if ($metadata === null && !$incident->getStatus()->canTransitionTo(IncidentStatus::IN_PROGRESS)) {
            return Response::error(
                'INVALID_STATUS_FOR_START',
                "No se puede iniciar intervención en una incidencia en estado {$incident->getStatus()->value}.",
                422
            );
        }

        // 6. Inicio idempotente de la intervención (RF-04.2, RF-04.3, QA 4).
        try {
            $result = $this->offlineSync()->executeIdempotentMutation(
                $techId,
                OfflineSyncMutation::STOP_TYPE_INCIDENT,
                $incidentId,
                OfflineSyncMutation::OPERATION_START_INCIDENT,
                $metadata,
                // Hito previo = asignación del expediente (§5.1).
                ['previous_milestone_at' => $this->milestoneAt($incident->getAssignedAt())],
                function (array $context) use ($incidentId, $techId, $metadata): array {
                    // El inicio sin conexión se persiste con su instante efectivo: el cierre
                    // encadenado lo usa como ancla para conservar Δt (RF-04.3, QA 4). La
                    // llamada online conserva el reloj del servidor.
                    $effectiveStart = $metadata !== null ? ($context['effective_occurred_at'] ?? null) : null;
                    $started = $this->incidentRepo->startIntervention(
                        $incidentId,
                        $techId,
                        $effectiveStart instanceof \DateTimeImmutable ? $effectiveStart : null
                    );

                    return [
                        'http_status' => 200,
                        'payload' => [
                            'id'         => $started->getId(),
                            'status'     => $started->getStatus()->value,
                            'started_at' => $started->getStartedAt(),
                        ],
                    ];
                }
            );
        } catch (OfflineSyncValidationException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (InvalidTransitionException $e) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INVALID_INCIDENT_TRANSITION',
                $e->getMessage(),
                'INVALID_STATUS_FOR_START',
                422
            );
        } catch (\DomainException $e) {
            return Response::error('OPERATION_FAILED', $e->getMessage(), 500);
        }

        // 7. Respuesta exitosa (contrato 5.2)
        return TechnicianOfflineSyncController::respond($result);
    }

    /**
     * PATCH /api/technician/incidents/{id}/pause
     * 
     * Suspende temporalmente los trabajos técnicos por falta de repuestos (RF-07, RF-REP-03, RF-REP-04).
     * Procesa solicitudes estructuradas en spare_part_requests o texto libre legacy.
     */
    public function pauseIntervention(Request $request): Response
    {
        // 1. Extraer y validar el ID de incidencia de la ruta
        $rawId = $request->getRouteParam('id');
        if ($rawId === null || !ctype_digit((string)$rawId)) {
            return Response::error('INVALID_INCIDENT_ID', 'El ID de incidencia de la ruta no es válido.', 400);
        }
        $incidentId = (int)$rawId;

        // 2. Extraer ID del técnico autenticado
        $technicianId = $request->getAttribute('user_id');
        if ($technicianId === null || !is_numeric($technicianId)) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }
        $techId = (int)$technicianId;

        // 3. Extraer cuerpo de la petición
        $body = $request->getParsedBody();

        // 3.b Metadatos de sincronización sin conexión (Módulo 24, contratos §6.2).
        $metadata = TechnicianOfflineSyncController::readMetadata($request);
        if ($metadata instanceof Response) {
            return $metadata;
        }

        // 4. Verificar existencia de la incidencia
        $incident = $this->incidentRepo->findById($incidentId);
        if ($incident === null) {
            return Response::error('INCIDENT_NOT_FOUND', "No se encontró ninguna incidencia con ID {$incidentId}.", 404);
        }

        // 5. Verificar asignación a este técnico
        if ($incident->getAssignedTechnicianId() !== $techId) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INCIDENT_OWNERSHIP_MISMATCH',
                'Esta incidencia no está asignada a tu ruta técnica.',
                'FORBIDDEN',
                403
            );
        }

        // 6. Validar transición de estado (el reenvío idempotente no pasa por aquí).
        if ($metadata === null && !$incident->getStatus()->canTransitionTo(IncidentStatus::PENDING_PARTS)) {
            return Response::error(
                'INVALID_STATUS_FOR_PAUSE',
                "No se puede pausar por repuestos una incidencia en estado {$incident->getStatus()->value}.",
                422
            );
        }

        // 7. Determinar si es solicitud estructurada (RF-REP-03 / RF-REP-04) o texto libre legacy
        $isStructured = array_key_exists('requested_parts', $body) || array_key_exists('is_out_of_catalog', $body);

        $reason = '';
        if (!$isStructured) {
            // Flujo legacy (T-28): motivo en texto libre
            $reason = isset($body['pending_parts_reason'])
                ? trim((string)$body['pending_parts_reason'])
                : (isset($body['parts_note']) ? trim((string)$body['parts_note']) : '');
            if ($reason === '') {
                return Response::error('MISSING_PENDING_PARTS_REASON', 'La descripción del repuesto requerido es obligatoria (pending_parts_reason obligatorio).', 422);
            }
        }

        // 8. Pausa idempotente (RF-04.2): la pausa térmica exige el precinto físico
        //    in situ cuando la máquina es perecedera (Art. II, QA 1).
        $actor = $this->extractActor($request);
        try {
            $result = $this->offlineSync()->executeIdempotentMutation(
                $techId,
                OfflineSyncMutation::STOP_TYPE_INCIDENT,
                $incidentId,
                OfflineSyncMutation::OPERATION_PAUSE_INCIDENT_PARTS,
                $metadata,
                [
                    'machine_is_perishable' => $metadata !== null && $this->isPerishableMachine($incident),
                    'previous_milestone_at' => $this->milestoneAt($incident->getStartedAt()),
                ],
                function (array $context) use ($isStructured, $incidentId, $techId, $body, $actor, $reason): array {
                    if ($isStructured) {
                        return [
                            'http_status' => 200,
                            'payload' => $this->traceability()->pauseIncidentWithParts($incidentId, $techId, $body, $actor),
                        ];
                    }

                    $paused = $this->incidentRepo->pauseIntervention($incidentId, $techId, $reason);

                    return [
                        'http_status' => 200,
                        'payload' => [
                            'id'     => $paused->getId(),
                            'status' => $paused->getStatus()->value,
                        ],
                    ];
                }
            );
        } catch (OfflineSyncValidationException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (IncompatibleSparePartException $e) {
            return Response::error('INCOMPATIBLE_SPARE_PART', $e->getMessage(), 422);
        } catch (InvalidOutOfCatalogJustificationException $e) {
            return Response::error('INVALID_OUT_OF_CATALOG_JUSTIFICATION', $e->getMessage(), 422);
        } catch (InvalidPartQuantityException $e) {
            return Response::error('INVALID_PART_QUANTITY', $e->getMessage(), 422);
        } catch (SparePartNotFoundException $e) {
            return Response::error('SPARE_PART_NOT_FOUND', $e->getMessage(), 404);
        } catch (InvalidTransitionException $e) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INVALID_INCIDENT_TRANSITION',
                $e->getMessage(),
                'INVALID_STATUS_FOR_PAUSE',
                422
            );
        } catch (\InvalidArgumentException $e) {
            return Response::error('MISSING_PARTS_REQUEST', $e->getMessage(), 422);
        } catch (\DomainException $e) {
            return Response::error('OPERATION_FAILED', $e->getMessage(), $isStructured ? 400 : 500);
        }

        return TechnicianOfflineSyncController::respond(
            $result,
            $isStructured ? 'Intervención pausada por repuestos correctamente.' : null
        );
    }

    // ────────────────────────────────────────────────────────────────────────
    // RF-01, RF-02 — Pausa por bloqueo de sede y reanudación manual (Módulo 11: T-PAUSE-12)
    // ────────────────────────────────────────────────────────────────────────

    /**
     * POST /api/technician/incidents/{id}/pause-pending-info
     *
     * Declara la pausa por bloqueo imputable a la sede (RF-01.1 a RF-01.4, RF-06.2): la
     * avería entra en "Pendiente de información", el reloj contractual de SLA queda
     * congelado y la parada se desprioriza en la ruta. Exige causa tipificada del
     * catálogo cerrado y justificación de al menos 20 caracteres reales (Art. V.1).
     *
     * Contrato HTTP (plan.md §2.1): `200` pausa declarada; `400` identificador inválido o
     * campo obligatorio ausente; `403` expediente no asignado a este técnico o en estado
     * terminal; `404` expediente inexistente; `422` causa fuera del catálogo, justificación
     * corta o estado de origen que no admite la pausa (doble pausa incluida).
     */
    public function pausePendingInfo(Request $request): Response
    {
        // 1. Identificador del expediente de la URL.
        $rawId = $request->getRouteParam('id');
        if ($rawId === null || !ctype_digit((string)$rawId)) {
            return Response::error('INVALID_INCIDENT_ID', 'El ID de incidencia de la ruta no es válido.', 400);
        }
        $incidentId = (int)$rawId;

        // 2. Identidad del técnico autenticado.
        $technicianId = $request->getAttribute('user_id');
        if ($technicianId === null || !is_numeric($technicianId)) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }
        $techId = (int)$technicianId;

        // 3. Cuerpo obligatorio: la AUSENCIA de campos es responsabilidad de esta capa
        // (400); los VALORES inválidos los rechaza el DTO con 422 (T-PAUSE-03).
        $body = $request->getParsedBody();
        if (!array_key_exists('reason_category', $body) || !array_key_exists('reason_text', $body)) {
            return Response::error(
                'MISSING_PAUSE_FIELDS',
                'La pausa exige una causa tipificada (reason_category) y un texto explicativo (reason_text) de al menos 20 caracteres.',
                400
            );
        }

        // 3.b Metadatos de sincronización sin conexión (Módulo 24, contratos §6.2).
        $metadata = TechnicianOfflineSyncController::readMetadata($request);
        if ($metadata instanceof Response) {
            return $metadata;
        }

        // 4. Existencia del expediente.
        $incident = $this->incidentRepo->findById($incidentId);
        if ($incident === null) {
            return Response::error('INCIDENT_NOT_FOUND', "No se encontró ninguna incidencia con ID {$incidentId}.", 404);
        }

        // 5. Un único técnico responsable activo (Art. V.2) y expedientes vivos.
        if ($incident->getAssignedTechnicianId() !== $techId) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INCIDENT_OWNERSHIP_MISMATCH',
                'Esta incidencia no está asignada a tu ruta técnica.',
                'FORBIDDEN',
                403
            );
        }
        if ($metadata === null && $incident->getStatus()->isTerminal()) {
            return Response::error(
                'FORBIDDEN',
                "No se puede pausar una incidencia cerrada; el expediente está en estado {$incident->getStatus()->value}.",
                403
            );
        }

        // 6. Validación temprana del catálogo de causas y del umbral legal (Art. V.1).
        try {
            $pauseRequest = IncidentPauseRequestDto::fromPayload($body);
        } catch (\InvalidArgumentException $e) {
            return Response::error('INVALID_PAUSE_REQUEST', $e->getMessage(), 422);
        }

        // 7. Unidad de trabajo idempotente: transición + rastro inmutable (Art. III).
        try {
            $result = $this->offlineSync()->executeIdempotentMutation(
                $techId,
                OfflineSyncMutation::STOP_TYPE_INCIDENT,
                $incidentId,
                OfflineSyncMutation::OPERATION_PAUSE_INCIDENT_PENDING_INFO,
                $metadata,
                [
                    'machine_is_perishable' => $metadata !== null && $this->isPerishableMachine($incident),
                    'previous_milestone_at' => $this->milestoneAt($incident->getStartedAt()),
                ],
                function (array $context) use ($incidentId, $techId, $pauseRequest): array {
                    return [
                        'http_status' => 200,
                        'payload' => $this->pauses()->declarePendingInfoPause(
                            $incidentId,
                            $techId,
                            $pauseRequest->reasonCategory,
                            $pauseRequest->normalizedReasonText()
                        )->toArray(),
                    ];
                }
            );
        } catch (OfflineSyncValidationException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (InvalidTransitionException $e) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INVALID_INCIDENT_TRANSITION',
                $e->getMessage(),
                'INVALID_STATUS_FOR_PAUSE',
                422
            );
        } catch (\InvalidArgumentException $e) {
            return Response::error('INVALID_PAUSE_REQUEST', $e->getMessage(), 422);
        } catch (\DomainException | \RuntimeException $e) {
            return Response::error('OPERATION_FAILED', $e->getMessage(), 500);
        }

        return TechnicianOfflineSyncController::respond(
            $result,
            'Incidencia pausada correctamente. Reloj contractual de SLA congelado.'
        );
    }

    /**
     * POST /api/technician/incidents/{id}/resume-pending-info
     *
     * Reanuda manualmente una pausa por bloqueo de sede (RF-02.2, RF-02.3, RF-03.3): el
     * técnico ya está delante de la máquina, así que el destino es forzosamente
     * "En curso" y el vencimiento contractual se desplaza la duración natural exacta
     * que estuvo congelado (EARS 02.3.1, C6).
     *
     * El cuerpo acepta una nota opcional (`resume_note`) que viaja al historial inmutable.
     * Un `target_status` explícito distinto de `IN_PROGRESS` se rechaza con `422`: devolver
     * el expediente a "Asignada" es la reanudación desfasada de coordinación, no la del
     * técnico que está delante del equipo.
     */
    public function resumePendingInfo(Request $request): Response
    {
        // 1. Identificador del expediente de la URL.
        $rawId = $request->getRouteParam('id');
        if ($rawId === null || !ctype_digit((string)$rawId)) {
            return Response::error('INVALID_INCIDENT_ID', 'El ID de incidencia de la ruta no es válido.', 400);
        }
        $incidentId = (int)$rawId;

        // 2. Identidad del técnico autenticado.
        $technicianId = $request->getAttribute('user_id');
        if ($technicianId === null || !is_numeric($technicianId)) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }
        $techId = (int)$technicianId;

        // 2.b Metadatos de sincronización sin conexión (Módulo 24, contratos §6.2).
        $metadata = TechnicianOfflineSyncController::readMetadata($request);
        if ($metadata instanceof Response) {
            return $metadata;
        }

        // 3. Existencia del expediente.
        $incident = $this->incidentRepo->findById($incidentId);
        if ($incident === null) {
            return Response::error('INCIDENT_NOT_FOUND', "No se encontró ninguna incidencia con ID {$incidentId}.", 404);
        }

        // 4. Sólo el técnico responsable activo reanuda su propia parada (Art. V.2).
        if ($incident->getAssignedTechnicianId() !== $techId) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INCIDENT_OWNERSHIP_MISMATCH',
                'Esta incidencia no está asignada a tu ruta técnica.',
                'FORBIDDEN',
                403
            );
        }

        // 4.b Bloqueo de jornada (Módulo 21): el técnico debe tener un turno abierto en estado ON_SHIFT
        $activeShift = $this->shifts()->findActiveShiftByTechnician($techId);
        if ($activeShift === null || !$activeShift->isOpen() || !$activeShift->isOnShift()) {
            if ($activeShift !== null && $activeShift->isMealBreak()) {
                return Response::error(
                    'SHIFT_MEAL_BREAK',
                    'No puedes reanudar una intervención mientras estás en pausa de comida. Reanuda tu turno primero.',
                    422
                );
            }

            return Response::error(
                'SHIFT_NOT_ACTIVE',
                'Debes iniciar tu turno antes de reanudar una intervención en la máquina.',
                422
            );
        }

        // 5. Cuerpo opcional: nota de reanudación y destino explícito.
        $body = $request->getParsedBody();
        $rawTarget = $body['target_status'] ?? null;
        if ($rawTarget !== null) {
            $requestedTarget = is_string($rawTarget)
                ? IncidentStatus::tryFrom(strtoupper(trim($rawTarget)))
                : null;

            if ($requestedTarget !== IncidentStatus::IN_PROGRESS) {
                return Response::error(
                    'INVALID_RESUME_TARGET',
                    'La reanudación del técnico in situ devuelve siempre la incidencia a "En curso"; el retorno a "Asignada" corresponde a la reanudación desfasada de coordinación.',
                    422
                );
            }
        }

        $resumeNote = isset($body['resume_note']) && is_string($body['resume_note']) && trim($body['resume_note']) !== ''
            ? trim($body['resume_note'])
            : null;

        // 6. Unidad de trabajo idempotente: cierre del intervalo + desplazamiento de SLA.
        try {
            $result = $this->offlineSync()->executeIdempotentMutation(
                $techId,
                OfflineSyncMutation::STOP_TYPE_INCIDENT,
                $incidentId,
                OfflineSyncMutation::OPERATION_RESUME_INCIDENT_PENDING_INFO,
                $metadata,
                [],
                function (array $context) use ($incidentId, $techId, $resumeNote): array {
                    return [
                        'http_status' => 200,
                        'payload' => $this->pauses()->resumePendingInfoManually(
                            $incidentId,
                            $techId,
                            IncidentStatus::IN_PROGRESS,
                            $resumeNote
                        )->toArray(),
                    ];
                }
            );
        } catch (OfflineSyncValidationException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (InvalidTransitionException $e) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INVALID_INCIDENT_TRANSITION',
                $e->getMessage(),
                'INVALID_STATUS_FOR_RESUME',
                422
            );
        } catch (\InvalidArgumentException $e) {
            return Response::error('INVALID_RESUME_TARGET', $e->getMessage(), 422);
        } catch (\DomainException | \RuntimeException $e) {
            return Response::error('OPERATION_FAILED', $e->getMessage(), 500);
        }

        return TechnicianOfflineSyncController::respond(
            $result,
            'Intervención reanudada en curso. Reloj contractual de SLA reactivado con desplazamiento aplicado.'
        );
    }

    // ────────────────────────────────────────────────────────────────────────
    // RF-08, RF-REP-05, RF-REP-06 — Resolución Obligatoriamente Justificada con Repuestos
    // ────────────────────────────────────────────────────────────────────────

    /**
     * POST /api/technician/incidents/{id}/resolve
     * 
     * Resuelve y documenta formalmente la intervención técnica (RF-08, RF-REP-05, RF-REP-06).
     * Exige obligatoriamente:
     * - Diagnóstico real con al menos 20 caracteres (EARS 8.1 / Art. V.1).
     * - Acción correctiva con al menos 20 caracteres (EARS 8.1 / Art. V.1).
     * - Declaración de piezas sustituidas (Sí/No) con snapshot inmutable de costes (Art. III).
     * Si no se cumplen los requisitos mínimos, rechaza la operación y mantiene el estado EN_CURSO (EARS 8.2).
     * Si es válida, transiciona a RESUELTA y activa la ventana de garantía de 48 horas (EARS 8.3).
     *
     * **Cuarentena biológica sobrevenida (RF-10, EARS-10.1 y EARS-10.2, Art. II).** Si la
     * máquina entró en cuarentena sanitaria en la central mientras el técnico trabajaba sin
     * cobertura, el cierre ordinario no puede prosperar: su parte se guarda a resguardo y el
     * 422 nombra la situación exacta (`SANITARY_QUARANTINE_OVERTAKEN`) pidiendo el protocolo
     * de higienización. Cuando vuelve a intentarlo con el protocolo firmado, el informe
     * redactado se recupera del resguardo y no tiene que escribirlo otra vez.
     */
    public function resolveIncident(Request $request): Response
    {
        // 1. Extraer y validar el ID de incidencia de la ruta
        $rawId = $request->getRouteParam('id');
        if ($rawId === null || !ctype_digit((string)$rawId)) {
            return Response::error('INVALID_INCIDENT_ID', 'El ID de incidencia de la ruta no es válido.', 400);
        }
        $incidentId = (int)$rawId;

        // 2. Extraer ID del técnico autenticado
        $technicianId = $request->getAttribute('user_id');
        if ($technicianId === null || !is_numeric($technicianId)) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }
        $techId = (int)$technicianId;

        // 2.b Metadatos de sincronización sin conexión (Módulo 24, contratos §6.2).
        $metadata = TechnicianOfflineSyncController::readMetadata($request);
        if ($metadata instanceof Response) {
            return $metadata;
        }

        // 3. Extraer y validar cuerpo de la petición (EARS 8.1)
        $body = $request->getParsedBody();
        $diagnosis = isset($body['resolution_diagnosis']) 
            ? trim((string)$body['resolution_diagnosis']) 
            : (isset($body['diagnosis']) ? trim((string)$body['diagnosis']) : '');
        $action    = isset($body['resolution_action']) 
            ? trim((string)$body['resolution_action']) 
            : (isset($body['action_taken']) ? trim((string)$body['action_taken']) : '');

        // Validar textos con ResolutionValidator (mínimo 20 caracteres descriptivos en cada campo).
        //
        // EARS-10.2 — Antes de rechazar un informe incompleto se intenta recomponerlo desde el
        // borrador salvaguardado: es el caso del técnico que ya redactó su parte y sólo le
        // queda firmar el protocolo sanitario. La consulta al resguardo se hace **sólo** por
        // este camino (el cuerpo no valida), de modo que el cierre ordinario no paga ni una
        // lectura más.
        $validationErrors = ResolutionValidator::getValidationErrors($diagnosis, $action);
        if (!empty($validationErrors)) {
            $recomposed = $this->recomposeFromSafeguardedReport($incidentId, $body);
            if ($recomposed !== $body) {
                $body = $recomposed;
                $diagnosis = trim((string)($body['diagnosis'] ?? ''));
                $action    = trim((string)($body['action_taken'] ?? ''));
                $validationErrors = ResolutionValidator::getValidationErrors($diagnosis, $action);
            }
        }

        if (!empty($validationErrors)) {
            return Response::error(
                'INVALID_RESOLUTION',
                'Datos de resolución insuficientes: ' . implode(' ', $validationErrors),
                422,
                ['errors' => $validationErrors]
            );
        }

        // 4. Verificar existencia de la incidencia
        $incident = $this->incidentRepo->findById($incidentId);
        if ($incident === null) {
            return Response::error('INCIDENT_NOT_FOUND', "No se encontró ninguna incidencia con ID {$incidentId}.", 404);
        }

        // 5. Verificar asignación a este técnico
        if ($incident->getAssignedTechnicianId() !== $techId) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INCIDENT_OWNERSHIP_MISMATCH',
                'Esta incidencia no está asignada a tu ruta técnica.',
                'FORBIDDEN',
                403
            );
        }

        // 6. Validar que el estado actual permita transicionar a RESOLVED (EARS 8.2: debe estar en IN_PROGRESS)
        //    Con metadatos offline esta puerta no corre: el reenvío del mismo
        //    `client_mutation_id` sobre una avería ya cerrada debe devolver la
        //    respuesta original (§6.2), no un 422 de estado.
        if ($metadata === null && !$incident->getStatus()->canTransitionTo(IncidentStatus::RESOLVED)) {
            return Response::error(
                'INVALID_STATUS_FOR_RESOLUTION',
                "No se puede resolver una incidencia en estado {$incident->getStatus()->value}. La intervención debe estar previamente en curso (IN_PROGRESS).",
                422
            );
        }

        // 7. Puerta sanitaria del cierre (RF-03.5.2 y RF-10, Art. II): sobre una máquina en
        //    cuarentena —o con el Reloj Sanitario Biológico vencido, que aquí se consume
        //    de forma idempotente— la resolución exige declarar temperatura real,
        //    retirada y destrucción del stock perecedero y checklist de higienización.
        //    Corre ANTES de cualquier escritura (verdicto de saldo incluido), para que
        //    una declaración ausente no deje rastro de dinero sin poder cerrar la avería.
        try {
            // La cuarentena declarada por la central se lee ANTES de consumir el reloj: es
            // la única forma honesta de distinguir la cuarentena sobrevenida —la que el
            // barrido escribió mientras el técnico trabajaba sin cobertura— de la que este
            // mismo intento de cierre dispara, y las dos no se responden igual (RF-10.1).
            $quarantineOnArrival = $this->pauses()->isSanitaryQuarantineInForce($incident);
            $this->pauses()->evaluateSanitaryBiologicalClock($incident);
            $sanitaryRequired = $this->pauses()->sanitaryResolutionRequirement($incident);
        } catch (\DomainException | \RuntimeException $e) {
            return Response::error(
                'SANITARY_CLOCK_EVALUATION_FAILED',
                'No se pudo evaluar el estado higiénico-sanitario de la máquina: ' . $e->getMessage(),
                500
            );
        }

        if ($sanitaryRequired) {
            $rawDeclarations = $body['sanitary_declarations'] ?? null;
            $protocolDeclared = is_array($rawDeclarations) && $rawDeclarations !== [];

            // EARS-10.1 — Salvaguarda del parte ante cuarentena sobrevenida. El técnico
            // registra la resolución ORDINARIA —su diagnóstico y sus repuestos, sin el
            // protocolo sanitario— sobre una máquina que ya estaba en cuarentena cuando él
            // llegó: su formulario no la conocía. En ese caso el cierre se suspende, el
            // informe se guarda a resguardo y el 422 nombra la situación exacta. Si en cambio
            // el protocolo sí viene —aunque venga incompleto—, el técnico sabe lo que le
            // piden y lo que necesita es el detalle campo a campo de la puerta ordinaria.
            if ($quarantineOnArrival && !$protocolDeclared) {
                // El resguardo guarda el parte en su forma canónica (`diagnosis` / 
                // `action_taken`) sea cual sea la forma admitida por la que el cliente lo
                // mandó: los alias `resolution_diagnosis` / `resolution_action` son del
                // contrato del endpoint, y aquí ya se leyeron los dos. Sin esta
                // normalización, un informe que viajó sólo por los alias se guardaría sin
                // sus textos y el técnico tendría que redactarlo otra vez, que es
                // exactamente lo que EARS-10.2 prohíbe.
                $body['diagnosis'] = $diagnosis;
                $body['action_taken'] = $action;

                $draft = $this->safeguards()->safeguard($incident, $body, $this->extractActor($request));

                return Response::error(
                    'SANITARY_QUARANTINE_OVERTAKEN',
                    self::QUARANTINE_OVERTAKEN_MESSAGE,
                    422,
                    [
                        'draft_safeguarded' => true,
                        'safeguarded_fields' => array_keys($draft),
                        'errors' => ResolutionValidator::getSanitaryDeclarationErrors(null),
                    ]
                );
            }

            $sanitaryErrors = ResolutionValidator::getSanitaryDeclarationErrors(
                is_array($rawDeclarations) ? $rawDeclarations : null
            );

            if (!empty($sanitaryErrors)) {
                return Response::error(
                    'SANITARY_CHECKLIST_REQUIRED',
                    'La máquina está fuera de servicio por control higiénico-sanitario (Art. II): ' . implode(' ', $sanitaryErrors),
                    422,
                    ['errors' => $sanitaryErrors]
                );
            }

            $body['sanitary_declarations'] = $rawDeclarations;
        }

        // 8-10. Cierre idempotente del expediente (RF-04.2, RF-05.2, Art. II).
        //
        //    El dictamen de saldo, el hallazgo de monedas y la transición final
        //    ocurren DENTRO de la mutación: un reenvío de la cola devuelve la
        //    respuesta original sin volver a mover dinero, stock ni piezas. El
        //    orden interno se conserva —dictamen antes de cerrar la avería— porque
        //    un dictamen perdido deja el dinero del consumidor en el limbo y al
        //    técnico ya de camino (RF-REF-09).
        //
        //    `$failure` transporta la respuesta de error de un colaborador que
        //    devuelve `Response` en lugar de lanzar: el callback sólo puede
        //    devolver un array, así que el rechazo viaja como excepción y se
        //    devuelve tal cual desde el `catch` exterior.
        $failure = null;
        try {
            $result = $this->offlineSync()->executeIdempotentMutation(
                $techId,
                OfflineSyncMutation::STOP_TYPE_INCIDENT,
                $incidentId,
                OfflineSyncMutation::OPERATION_RESOLVE_INCIDENT,
                $metadata,
                [
                    // Blindaje sanitario (Art. II): la cuarentena declarada por la
                    // central se conserva aunque la avería se cierre. Los hechos de
                    // máquina sólo cuestan una lectura cuando la operación viene de
                    // la cola; la resolución online no paga nada nuevo.
                    'machine_is_perishable' => $metadata !== null && $this->isPerishableMachine($incident),
                    'machine_status' => $metadata !== null && $quarantineOnArrival
                        ? OfflineSyncService::MACHINE_STATUS_SANITARY_QUARANTINE
                        : null,
                    'previous_milestone_at' => $this->milestoneAt($incident->getStartedAt()),
                    // Colisión parcial de reintegro (QA 2): sólo se evalúa cuando la
                    // operación llega de la cola; la resolución online no cambia.
                    'refund_already_regularized' => $metadata !== null
                        && $this->refundAlreadyRegularized($incidentId),
                ],
                function (array $context) use (
                    $incidentId,
                    $incident,
                    $techId,
                    $request,
                    $body,
                    $sanitaryRequired,
                    $metadata,
                    &$failure
                ): array {
                    // 8. Dictamen de saldo (RF-REF-04, RF-REF-05).
                    $refundOutcome = null;
                    $refundCollisionNoteId = 0;

                    if ($context['skip_refund_block']) {
                        // El reintegro ya fue regularizado por Coordinación: el
                        // hallazgo del técnico no puede volver a dictaminar el saldo,
                        // pero tampoco puede perderse (QA 2, Art. III.3).
                        $refundCollisionNoteId = $this->dumpRefundCollisionNote($incidentId, $techId, $request);
                    } else {
                        $refundBlock = $this->readRefundInspection($request, $incidentId);
                        if ($refundBlock instanceof Response) {
                            $failure = $refundBlock;
                            throw new \DomainException('El dictamen de saldo no se pudo registrar.');
                        }

                        if ($refundBlock instanceof TechnicianRefundInspectionDTO) {
                            $refundOutcome = $this->fileRefundVerdict(
                                $incidentId,
                                $incident,
                                $refundBlock,
                                $techId,
                                $request
                            );
                            if ($refundOutcome instanceof Response) {
                                $failure = $refundOutcome;
                                throw new \DomainException('El dictamen de saldo no se pudo registrar.');
                            }
                        }
                    }

                    // 9. Hallazgo de monedas de oficio (RF-REF-04): opcional e
                    //    independiente de que exista o no una reclamación previa.
                    $unclaimedFindingId = null;
                    if ($this->wantsUnclaimedCash($body)) {
                        $unclaimedFindingId = $this->registerUnclaimedCash($incidentId, $incident, $techId, $body, $request);
                        if ($unclaimedFindingId instanceof Response) {
                            $failure = $unclaimedFindingId;
                            throw new \DomainException('El hallazgo de monedas no se pudo registrar.');
                        }
                    }

                    // 10. Declaración obligatoria de repuestos (RF-REP-05 / Módulo M2).
                    $payloadBody = $body;
                    if (!array_key_exists('replaced_parts_declared', $payloadBody)
                        && !array_key_exists('replaced_parts', $payloadBody)) {
                        $payloadBody['replaced_parts_declared'] = false;
                    }

                    // Módulo 25: la bandera de sincronización diferida permite tolerar
                    // que el catálogo se desactivara mientras el técnico estaba sin
                    // cobertura (EARS 03.3). La obligatoriedad de la selección la activa
                    // el propio cuerpo al enviar cualquiera de las dos referencias; los
                    // cierres históricos sin claves conservan la compatibilidad del
                    // contrato §4.3.
                    $payloadBody['is_offline_deferred_sync'] = (bool)($context['is_offline_deferred_sync'] ?? false);

                    // La resolución diferida conserva el instante efectivo del cierre:
                    // `resolved_at` y el tramo de custodia no deben sellarse con la hora
                    // de llegada del lote (RF-04.3, QA 4). La llamada online mantiene el
                    // reloj del servidor.
                    $effectiveResolvedAt = $metadata !== null
                        ? ($context['effective_occurred_at'] ?? null)
                        : null;

                    $outcome = $this->traceability()->resolveIncidentWithParts(
                        $incidentId,
                        $techId,
                        $payloadBody,
                        $this->extractActor($request),
                        $effectiveResolvedAt instanceof \DateTimeImmutable ? $effectiveResolvedAt : null
                    );

                    // RF-06.1.1 / RF-06.1.2: la reparación in situ devuelve la máquina
                    // al parque si estaba fuera de servicio por falta de acceso. La
                    // puerta sanitaria manda: una cuarentena vigente NO se levanta por
                    // cerrar la avería (Art. II).
                    $outcome += $this->releaseNoAccessBlockAfterResolution($incident, $request, $sanitaryRequired);
                    $outcome += $this->buildRefundSummary($incidentId, $refundOutcome, $unclaimedFindingId);

                    $transition = [
                        'http_status' => 200,
                        'payload' => $outcome,
                    ];

                    if ($refundCollisionNoteId > 0) {
                        $transition['refund_collision_note_id'] = $refundCollisionNoteId;
                    }

                    // La cuarentena retenida se declara explícitamente: el servicio
                    // exige que el cierre no la levante (EARS 05.4, Art. II).
                    if ($context['preserve_sanitary_quarantine']) {
                        $transition['machine_status_after'] = OfflineSyncService::MACHINE_STATUS_SANITARY_QUARANTINE;
                    }

                    return $transition;
                }
            );
        } catch (OfflineSyncValidationException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (ServiceSheetPersistenceException $e) {
            // La hoja no se pudo escribir: la transacción ya revirtió piezas, stock y
            // cierre (S5). Sin este `catch`, la excepción escaparía del controlador y el
            // código `SERVICE_SHEET_PERSISTENCE_FAILED` del contrato §5 nunca viajaría.
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (InvalidPartQuantityException $e) {
            return Response::error('INVALID_PART_QUANTITY', $e->getMessage(), 422);
        } catch (SparePartNotFoundException $e) {
            return Response::error('SPARE_PART_NOT_FOUND', $e->getMessage(), 404);
        } catch (InvalidResolutionException $e) {
            return Response::error(
                $this->taxonomyErrorCode($e),
                $e->getMessage(),
                422,
                ['errors' => $e->getErrors()]
            );
        } catch (InvalidTransitionException $e) {
            return TechnicianOfflineSyncController::conflict(
                $metadata,
                'INVALID_INCIDENT_TRANSITION',
                $e->getMessage(),
                'INVALID_STATUS_FOR_RESOLUTION',
                422
            );
        } catch (\InvalidArgumentException $e) {
            $msg = $e->getMessage();
            $errCode = 'INVALID_RESOLUTION';
            if (str_contains($msg, 'replaced_parts_declared')) {
                $errCode = 'PARTS_RECORD_REQUIRED';
            } elseif (str_contains($msg, 'destino')) {
                $errCode = 'INVALID_PART_DESTINATION';
            } elseif (str_contains($msg, 'no ha registrado ninguna pieza')) {
                $errCode = 'EMPTY_REPLACED_PARTS_LIST';
            }
            return Response::error($errCode, $msg, 422);
        } catch (\DomainException $e) {
            // El rechazo de un colaborador que devuelve `Response` viaja por aquí.
            if ($failure instanceof Response) {
                return $failure;
            }

            $errCode = (str_contains($e->getMessage(), 'transacci') || str_contains($e->getMessage(), 'base de datos'))
                ? 'SPARE_PART_TRANSACTION_FAILED'
                : 'OPERATION_FAILED';
            return Response::error($errCode, $e->getMessage(), 500);
        }

        $message = array_key_exists('refund_processed', $result['payload'])
            ? 'Incidencia resuelta y dictamen de efectivo registrado correctamente.'
            : 'Incidencia resuelta con registro de repuestos.';

        // Blindaje sanitario del cierre sin conexión (EARS 05.4, Art. II): la avería
        // se cierra, pero la máquina no vuelve al servicio. La resolución online
        // conserva su mensaje de siempre.
        if ($metadata !== null && ($result['sanitary_quarantine_retained'] ?? false) === true) {
            $message = TechnicianOfflineSyncController::SANITARY_QUARANTINE_RETAINED_MESSAGE;
        }

        return TechnicianOfflineSyncController::respond($result, $message);
    }

    /**
     * Recompone el informe técnico desde el borrador salvaguardado (EARS-10.2).
     *
     * Sólo se consulta cuando el cuerpo **no** trae el informe completo, y el expediente se
     * relee aquí para no recomponer nada sobre una avería que ya no admite cierre: un cierre
     * sobre un ticket ya resuelto debe seguir fallando por su estado, no por el texto. Si el
     * expediente no existe o no admite resolución, devuelve el cuerpo tal cual y la
     * validación ordinaria sigue decidiendo, exactamente como antes de RF-10.
     *
     * @param int $incidentId Identificador del expediente de la ruta.
     * @param array<string, mixed> $body Cuerpo de la petición de cierre.
     * @return array<string, mixed> Cuerpo completado con el parte a resguardo, si lo había.
     */
    private function recomposeFromSafeguardedReport(int $incidentId, array $body): array
    {
        $incident = $this->incidentRepo->findById($incidentId);

        if ($incident === null || !$incident->getStatus()->canTransitionTo(IncidentStatus::RESOLVED)) {
            return $body;
        }

        return $this->safeguards()->completeReport($incident, $body);
    }

    // ────────────────────────────────────────────────────────────────────────
    // RF-REF-04 / RF-REF-05 — Dictamen de saldo obligatorio en la resolución
    // ────────────────────────────────────────────────────────────────────────

    /**
     * Valida el bloque `refund_inspection` del cuerpo de la resolución.
     *
     * Returns null when the incident carries nothing to rule on, which keeps the
     * endpoint working exactly as before for the overwhelming majority of faults
     * that have nothing to do with money (RF-REF-04 only makes the verdict
     * mandatory when a claim exists).
     *
     * @return TechnicianRefundInspectionDTO|Response|null
     */
    private function readRefundInspection(Request $request, int $incidentId): TechnicianRefundInspectionDTO|Response|null
    {
        // El dictamen se aplica solo a los expedientes PENDIENTES. Un expediente
        // ya dictaminado (avería reabierta dentro de las 48 h del Art. V.6) se
        // preserva inmutable, en lugar de bloquear la resolución entera con un
        // 409 que dejaba al técnico sin salida y al expediente atascado.
        $pending = array_values(array_filter(
            $this->refundRepo->findRestrictedByIncident($incidentId),
            static fn ($case): bool => $case->awaitsInspection()
        ));

        // Nada pendiente de dictaminar: la resolución sigue su curso normal.
        if ($pending === []) {
            return null;
        }

        $raw = $request->getParsedBody()['refund_inspection'] ?? null;
        if (!is_array($raw)) {
            return Response::error(
                'REFUND_INSPECTION_REQUIRED',
                'Esta avería tiene una reclamación de dinero pendiente: debe registrar el dictamen '
                    . 'de saldo (refund_inspection) antes de resolverla.',
                422
            );
        }

        $rawFinding = strtoupper(trim((string)($raw['finding'] ?? '')));
        $finding = TechnicianFinding::tryFrom($rawFinding);
        if ($finding === null) {
            return Response::error(
                'INVALID_REFUND_INSPECTION',
                'Indique el dictamen de saldo: se ha recuperado dinero físico, no se ha '
                    . 'verificado fallo de cobro, o no se localiza evidencia de saldo retenido.',
                422
            );
        }

        // RF-REF-04 (EARS Evento): `FOUND_PHYSICAL` sin importe recuperado es
        // una contradicción en el propio dictamen, no una omisión tolerable.
        $rawRecovered = $raw['recovered_amount'] ?? null;
        if ($finding === TechnicianFinding::FOUND_PHYSICAL && ($rawRecovered === null || !is_numeric($rawRecovered))) {
            return Response::error(
                'INVALID_REFUND_INSPECTION',
                'Si ha recuperado dinero físico, indique el importe exacto recuperado.',
                422
            );
        }

        $rawCustody = strtoupper(trim((string)($raw['cash_custody_action'] ?? '')));
        $custody = $rawCustody === '' ? null : CashCustodyAction::tryFrom($rawCustody);
        if ($rawCustody !== '' && $custody === null) {
            return Response::error(
                'INVALID_REFUND_INSPECTION',
                'La custodia del efectivo sólo admite dejarlo en recepción o custodiarlo en caja central.',
                422
            );
        }

        if ($rawRecovered !== null && !is_numeric($rawRecovered)) {
            return Response::error(
                'INVALID_REFUND_INSPECTION',
                'El importe recuperado debe ser un número.',
                422
            );
        }

        try {
            return new TechnicianRefundInspectionDTO(
                finding: $finding,
                recoveredAmount: $rawRecovered === null ? null : round((float)$rawRecovered, 2),
                cashCustodyAction: $custody,
                receptionistName: (string)($raw['receptionist_name'] ?? ''),
                justification: (string)($raw['justification'] ?? '')
            );
        } catch (\InvalidArgumentException $e) {
            return Response::error('INVALID_REFUND_INSPECTION', $e->getMessage(), 422);
        }
    }

    /**
     * Files the verdict against every claim of the incident.
     *
     * @return array<string, mixed>|Response The inspection outcome, or the error
     *   that must stop the resolution before anything is written.
     */
    private function fileRefundVerdict(
        int $incidentId,
        Incident $incident,
        TechnicianRefundInspectionDTO $dto,
        int $techId,
        Request $request
    ): array|Response {
        try {
            return $this->refundService->inspectBalance(
                incidentId: $incidentId,
                dto: $dto,
                machineId: (int)$incident->getMachineId(),
                actor: $this->extractActor($request)
            );
        } catch (InvalidRecoveredAmountException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode(), $e->getDetails());
        } catch (ReceptionDeliveryNotAllowedException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (JustificationTooShortException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (InvalidRefundStateTransitionException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (RefundNotFoundException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (\InvalidArgumentException $e) {
            return Response::error('INVALID_REFUND_INSPECTION', $e->getMessage(), 422);
        }
    }

    /**
     * Archiva el hallazgo de efectivo del técnico como Nota Interna de Taller
     * cuando el reintegro ya estaba regularizado por Coordinación (`QA 2`).
     *
     * El cierre sin conexión no puede volver a dictaminar un saldo ya resuelto,
     * pero el trabajo del técnico no se descarta en silencio: queda archivado como
     * nota interna confidencial, invisible para el responsable de sede (Art. V.4).
     *
     * @return int Identificador de la nota creada (0 si el servicio no la devolvió).
     */
    private function dumpRefundCollisionNote(int $incidentId, int $techId, Request $request): int
    {
        $raw = $request->getParsedBody()['refund_inspection'] ?? [];
        $raw = is_array($raw) ? $raw : [];

        $finding = strtoupper(trim((string)($raw['finding'] ?? '')));
        $recovered = $raw['recovered_amount'] ?? null;
        $justification = trim((string)($raw['justification'] ?? ''));

        $text = '[DICTAMEN DE EFECTIVO SIN CONEXIÓN · El reintegro ya estaba regularizado por Coordinación. '
            . 'Hallazgo in situ: ' . ($finding !== '' ? $finding : 'NO DECLARADO') . '.';

        if ($recovered !== null && $recovered !== '' && is_numeric($recovered)) {
            $text .= ' Importe recuperado: ' . number_format((float)$recovered, 2, ',', '.') . ' EUR.';
        }

        if ($justification !== '') {
            $text .= ' Justificación: ' . $justification;
        }

        $text .= ']';

        // El límite del hilo (1.000 caracteres) es del servicio; se recorta aquí para
        // que una justificación larga no convierta el cierre en un 422 sin salida.
        if (mb_strlen($text) > IncidentCommentService::MAX_COMMENT_LENGTH) {
            $text = mb_substr($text, 0, IncidentCommentService::MAX_COMMENT_LENGTH - 1) . ']';
        }

        $actor = $this->extractActor($request);
        if (mb_strlen($text) < IncidentCommentService::MIN_COMMENT_LENGTH) {
            $text = '[DICTAMEN DE EFECTIVO SIN CONEXIÓN]';
        }

        $thread = $this->comments()->addComment(
            $incidentId,
            'TECHNICIAN',
            $text,
            [
                'id' => $techId,
                'role' => 'TECHNICIAN',
                'name' => (string)($actor['name'] ?? 'Técnico de Ruta'),
            ],
            true
        );

        return (int)($thread->pagination['latest_id'] ?? 0);
    }

    /**
     * Whether the body carries an on-site cash finding with no prior claim.
     *
     * @param array<string, mixed> $body
     */
    private function wantsUnclaimedCash(array $body): bool
    {
        $raw = $body['unclaimed_cash_found'] ?? null;

        return is_array($raw) && trim((string)($raw['amount'] ?? '')) !== '';
    }

    /**
     * Records cash recovered by the technician with no consumer claim (RF-REF-04).
     *
     * @param array<string, mixed> $body
     * @return int|null|Response The finding id, or an error response.
     */
    private function registerUnclaimedCash(
        int $incidentId,
        Incident $incident,
        int $techId,
        array $body,
        Request $request
    ): int|null|Response {
        $raw = $body['unclaimed_cash_found'];
        $amount = $raw['amount'] ?? null;

        if (!is_numeric($amount) || (float)$amount <= 0.0) {
            return Response::error(
                'INVALID_UNCLAIMED_CASH',
                'El importe del efectivo recuperado de oficio debe ser un número mayor que cero.',
                422
            );
        }

        try {
            return $this->refundService->registerUnclaimedCash(
                incidentId: $incidentId,
                machineId: (int)$incident->getMachineId(),
                technicianId: $techId,
                amount: round((float)$amount, 2),
                notes: (string)($raw['notes'] ?? ''),
                actor: $this->extractActor($request)
            )->getId();
        } catch (InvalidRecoveredAmountException $e) {
            // El importe se sale del rango admitido: es una entrada incorrecta
            // del técnico, no un fallo del sistema, asi que responde 422 y no 500.
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode(), $e->getDetails());
        } catch (\InvalidArgumentException $e) {
            return Response::error('INVALID_UNCLAIMED_CASH', $e->getMessage(), 422);
        } catch (\DomainException $e) {
            return Response::error('OPERATION_FAILED', $e->getMessage(), 500);
        }
    }

    /**
     * Merges the verdict outcome into the resolution payload (contract §4.2.2).
     *
     * @param array<string, mixed>|null $refundOutcome
     * @return array<string, mixed>
     */
    private function buildRefundSummary(int $incidentId, ?array $refundOutcome, int|null $unclaimedFindingId): array
    {
        $summary = ['incident_id' => $incidentId];

        if ($refundOutcome !== null) {
            $summary['refund_processed'] = $refundOutcome['processed'];
            $summary['refund_status'] = $refundOutcome['statuses'][0] ?? null;
            $summary['refund_statuses'] = $refundOutcome['statuses'];
            $summary['recovered_total'] = $refundOutcome['recovered_total'];
            $summary['claimed_total'] = $refundOutcome['claimed_total'];
            // Aviso de discrepancia: el efectivo recuperado no cubre lo reclamado
            // y Coordinación debe repartirlo (RF-REF-08).
            $summary['refund_discrepancy'] = $refundOutcome['discrepancy'];
        }

        if ($unclaimedFindingId !== null) {
            $summary['unclaimed_cash_finding_id'] = $unclaimedFindingId;
        }

        return $summary;
    }

    /**
     * Extrae los metadatos del usuario autenticado para trazabilidad en auditoría.
     *
     * @param Request $request
     * @return array{id: int|null, role: string, name: string}
     */
    /**
     * Levanta el bloqueo por falta de acceso tras una resolución in situ
     * (RF-06.1.1) y firma el hecho en `audit_log` (Art. III).
     *
     * La puerta sanitaria manda sobre la operativa: si la máquina entró en
     * cuarentena o el reloj biológico venció, el cierre exige el protocolo del
     * Art. II y la máquina NO vuelve al parque por el simple hecho de repararla
     * (RF-06.1.2). El bloqueo es de acceso, no de avería, y la sede lo confirmó
     * para permitir la entrada; reparar el equipo no demuestra que el riesgo
     * higiénico haya desaparecido.
     *
     * Un fallo al levantar el bloqueo no revierte la resolución ya persistida: se
     * devuelve la marca honesta y el aviso queda en el log del servidor, porque
     * fingir que la máquina volvió a servicio sería peor que informar del resto.
     *
     * @param Incident $incident Expediente recién resuelto.
     * @param Request $request Petición autenticada (actor del hecho).
     * @param bool $sanitaryGateActive Si el cierre exigió el protocolo sanitario.
     * @return array<string, mixed> Marcas de desbloqueo para la respuesta.
     */
    private function releaseNoAccessBlockAfterResolution(
        Incident $incident,
        Request $request,
        bool $sanitaryGateActive
    ): array {
        if ($sanitaryGateActive) {
            return [
                'machine_access_unblocked' => false,
                'machine_access_block_reason' => 'SANITARY_QUARANTINE_OR_BIOLOGICAL_CLOCK',
            ];
        }

        $machine = $this->machineRepo->findById($incident->getMachineId(), false);
        if ($machine === null || !$machine->isBlockedNoAccess()) {
            return ['machine_access_unblocked' => false];
        }

        try {
            $lifted = $this->machineRepo->clearNoAccessBlock(
                (int)$machine->getId(),
                (string)$incident->getTicketCode()
            );
        } catch (\Throwable $exception) {
            error_log(sprintf(
                '[vendguard] No se pudo levantar el bloqueo de acceso de la máquina %d al resolver el expediente %s: %s',
                (int)$machine->getId(),
                (string)$incident->getTicketCode(),
                $exception->getMessage()
            ));

            return [
                'machine_access_unblocked' => false,
                'machine_access_unblock_warning' => 'La avería quedó resuelta, pero la máquina no pudo devolverse automáticamente al parque activo.',
            ];
        }

        if (!$lifted) {
            return ['machine_access_unblocked' => false];
        }

        $this->audit()->logMachineEvent(
            machineId: (int)$machine->getId(),
            action: 'MACHINE_UNBLOCKED_BY_ONSITE_RESOLUTION',
            user: $this->extractActor($request),
            previousState: [
                'operational_status' => Machine::OPERATIONAL_STATUS_BLOCKED_NO_ACCESS,
                'is_active' => false,
                'is_blocked_no_access' => true,
            ],
            newState: [
                'is_active' => true,
                'is_blocked_no_access' => false,
            ],
            metadata: [
                'ticket_code' => $incident->getTicketCode(),
                'incident_id' => $incident->getId(),
                'location_id' => $incident->getLocationId(),
                'reason' => 'Cierre de la avería por intervención in situ (RF-06.1.1, Art. V.2).',
            ]
        );

        return ['machine_access_unblocked' => true];
    }

    /**
     * Proyección contractual de una parada crítica/sanitaria pendiente (§4.1),
     * sin claves internas del repositorio.
     *
     * @param array<string, mixed> $stop Fila de `findPendingCriticalStopsInOtherLocations()`.
     * @return array<string, mixed>
     */
    private function pendingCriticalStopPayload(array $stop): array
    {
        return [
            'incident_id' => (int)($stop['incident_id'] ?? $stop['id'] ?? 0),
            'ticket_code' => (string)($stop['ticket_code'] ?? ''),
            'urgency' => (string)($stop['urgency'] ?? ''),
            'category' => (string)($stop['category'] ?? ''),
            'machine_code' => isset($stop['machine_code']) ? (string)$stop['machine_code'] : null,
            'machine_type' => (string)($stop['machine_type'] ?? ''),
            'location_id' => (int)($stop['location_id'] ?? 0),
            'location_name' => isset($stop['location_name']) ? (string)$stop['location_name'] : null,
            'sla_target_at' => isset($stop['sla_target_at']) ? (string)$stop['sla_target_at'] : null,
        ];
    }

    /**
     * Interpreta banderas de query string con el criterio tolerante de la API.
     */
    private function isTruthyQueryFlag(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }

        if (is_int($value)) {
            return $value === 1;
        }

        return is_string($value)
            && in_array(strtolower(trim($value)), ['1', 'true', 'yes', 'si', 'sí'], true);
    }

    private function extractActor(Request $request): array
    {
        $user = $request->getAttribute('authenticated_user');
        if ($user instanceof User) {
            return [
                'id'   => $user->getId(),
                'role' => $user->getRole()->value,
                'name' => $user->getName(),
            ];
        }

        $userId = $request->getAttribute('user_id');
        return [
            'id'   => $userId !== null ? (int)$userId : 1,
            'role' => (string)$request->getAttribute('user_role', 'TECHNICIAN'),
            'name' => 'Técnico de Ruta',
        ];
    }

    // ────────────────────────────────────────────────────────────────────────
    // Módulo 19 · T-SIGN-05 — Albarán de servicio (lectura)
    // ────────────────────────────────────────────────────────────────────────

    /**
     * GET /api/technician/incidents/{id}/service-sheet
     *
     * Entrega el albarán de la avería —firmado o con la atestación de ausencia— para
     * consultarlo o imprimirlo (RF-04, RF-05).
     *
     * El técnico lee el expediente que tiene asignado **y** los que firmó: la firma
     * manuscrita es su prueba de haber intervenido, y la reapertura en garantía devuelve
     * el ticket a triaje sin borrar esa constancia (RD-17). Cualquier otra avería recibe
     * `403 SERVICE_SHEET_FORBIDDEN`: el 403 no distingue si la avería es de otro técnico
     * o si nunca se firmó. La existencia sí se resuelve antes, como en el resto de rutas
     * del expediente (404 `INCIDENT_NOT_FOUND`), y esa es la única enumeración que la
     * ruta expone.
     *
     * Cada lectura deja `VIEW_SERVICE_SHEET` en la auditoría inmutable con el actor, la
     * hoja leída y su vigencia (RF-05.6): imprimir un documento con datos personales de
     * un tercero es un acceso que tiene que poder reconstruirse.
     *
     * Respuestas: 200 con el modelo de lectura común (§4.4); 400 `INVALID_SHEET_ID`;
     * 401 sin sesión; 403 `SERVICE_SHEET_FORBIDDEN`; 404 `INCIDENT_NOT_FOUND` o
     * `SERVICE_SHEET_NOT_FOUND`; 422 `INCIDENT_NOT_RESOLVED`.
     */
    public function serviceSheet(Request $request): Response
    {
        // 1. Identidad del técnico autenticado (middleware InternalAuthMiddleware).
        $technician = $this->resolveAuthenticatedTechnician($request);
        if ($technician === null) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }

        // 2. Expediente de la ruta: existencia (400 / 404).
        $incident = $this->locateRequestedIncident($request);
        if ($incident instanceof Response) {
            return $incident;
        }

        // 3. Autorización del albarán: asignado o firmante (RD-17). Se decide con una
        //    consulta `EXISTS` sobre las hojas, no con el historial de estados, porque
        //    lo que se protege es el papel firmado y no la bitácora del ticket.
        $incidentId = (int)$incident->getId();
        if (!$this->serviceSheets()->isReadableByTechnician($incidentId, $technician['id'])) {
            return Response::error(
                'SERVICE_SHEET_FORBIDDEN',
                'Esta avería no está asignada a tu ruta técnica ni consta que hayas firmado su albarán.',
                403
            );
        }

        return $this->serviceSheetResponse($request, $incidentId, $this->extractActor($request));
    }

    /**
     * Compone la respuesta del albarán: hoja pedida, hoja vigente o proyección viva (§4.4).
     *
     * @param array{id: int|null, role: string, name: string} $actor
     */
    private function serviceSheetResponse(Request $request, int $incidentId, array $actor): Response
    {
        // Un `sheet_id` presente tiene que ser un entero positivo: `?sheet_id=` vacío no se
        // ignora en silencio, porque serviría el albarán vigente fingiendo haber servido el
        // pedido (contratos §4.4).
        $rawSheetId = $request->getQuery('sheet_id');
        $sheetId = null;
        if ($rawSheetId !== null) {
            if (!ctype_digit((string)$rawSheetId) || (int)$rawSheetId < 1) {
                return Response::error('INVALID_SHEET_ID', 'El parámetro sheet_id debe ser un entero positivo.', 400);
            }
            $sheetId = (int)$rawSheetId;
        }

        $document = $this->serviceSheets()->findDocumentByIncidentId($incidentId, $sheetId);
        if ($document === null) {
            return Response::error('INCIDENT_NOT_FOUND', 'No se encontró la avería solicitada.', 404);
        }

        // Hoja concreta pedida que no pertenece a esta avería: el `JOIN` la descarta,
        // así que la ausencia de hoja es la respuesta (404) y no una hoja ajena.
        if ($sheetId !== null && $document['sheet'] === null) {
            return Response::error(
                'SERVICE_SHEET_NOT_FOUND',
                'La hoja de servicio solicitada no pertenece a esta avería.',
                404
            );
        }

        // Sin hoja y sin resolución no hay documento que emitir: la avería nunca se cerró.
        // `REOPENED` no entra aquí: la reapertura en garantía demuestra que hubo un cierre
        // anterior y la proyección viva conserva su diagnóstico y su acción.
        if ($document['sheet'] === null
            && !in_array($document['status'], ['RESOLVED', 'CLOSED', 'REOPENED'], true)
        ) {
            return Response::error(
                'INCIDENT_NOT_RESOLVED',
                'La avería no se ha cerrado nunca: todavía no hay albarán que emitir.',
                422
            );
        }

        $this->audit()->logTicketEvent(
            $incidentId,
            'VIEW_SERVICE_SHEET',
            $actor,
            null,
            ['sheet_id' => $document['sheet']['id'] ?? null, 'current' => $document['current']]
        );

        return Response::json($document, 200);
    }

    // ────────────────────────────────────────────────────────────────────────
    // Módulo 10 · T-COM-06 — Hilo de conversación del expediente
    // Orquestado por IncidentCommentService: la segregación, el enmascaramiento
    // y la máquina de estados del sellado viven en la capa de aplicación.
    // ────────────────────────────────────────────────────────────────────────

    /**
     * GET /api/technician/incidents/{id}/comments
     *
     * Devuelve el hilo íntegro del expediente para el Técnico de Ruta: comentarios
     * públicos y notas internas de taller, con la identidad nominal real de los
     * compañeros y el candado `is_internal` expuesto (RF-01.2, RF-02.3).
     *
     * El acceso se limita al expediente asignado al técnico autenticado: las notas
     * internas son material confidencial del equipo y solo conciernen a quien
     * interviene la avería (Art. V.4).
     */
    public function getComments(Request $request): Response
    {
        // 1. Identidad del técnico autenticado (middleware InternalAuthMiddleware).
        $technician = $this->resolveAuthenticatedTechnician($request);
        if ($technician === null) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }

        // 2. Expediente legible: asignado al técnico o reabierto sin reasignar con
        //    antecedentes de intervención (404 / 403, RF-05.4).
        $incident = $this->resolveReadableIncident($request, $technician['id']);
        if ($incident instanceof Response) {
            return $incident;
        }

        // 3. Cursor de paginación cursorizada (RF-01.2, RF-01.3).
        $limitRaw = $request->getQuery('limit');
        if ($limitRaw !== null && (!ctype_digit((string)$limitRaw) || (int)$limitRaw < 1)) {
            return Response::error('INVALID_LIMIT', 'El parámetro limit debe ser un entero positivo.', 400);
        }
        $limit = $limitRaw !== null ? (int)$limitRaw : IncidentCommentService::DEFAULT_THREAD_LIMIT;

        $beforeIdRaw = $request->getQuery('before_id');
        if ($beforeIdRaw !== null && (!ctype_digit((string)$beforeIdRaw) || (int)$beforeIdRaw < 1)) {
            return Response::error('INVALID_BEFORE_ID', 'El parámetro before_id debe ser un entero positivo.', 400);
        }
        $beforeId = $beforeIdRaw !== null ? (int)$beforeIdRaw : null;

        // 4. Proyección nominal completa en servidor, notas internas incluidas.
        try {
            $thread = $this->comments()->getThread(
                (int)$incident->getId(),
                'TECHNICIAN',
                $technician['id'],
                $limit,
                $beforeId
            );
        } catch (ConversationSealedException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (\DomainException $e) {
            return Response::error('INCIDENT_NOT_FOUND', 'La incidencia solicitada no existe.', 404);
        }

        return Response::json($thread->jsonSerialize(), 200);
    }

    /**
     * POST /api/technician/incidents/{id}/comments
     *
     * Publica un comentario o una nota interna de taller en el expediente de la
     * ruta del técnico autenticado (RF-03.3, RF-04.1).
     *
     * Garantías de servidor:
     * - El selector de privacidad se interpreta con fail-safe: si `is_internal`
     *   no viaja, la nota se clasifica como interna (RF-03.3) para no filtrar al
     *   cliente material de taller por un campo ausente.
     * - La fotografía in situ se valida en servidor (≤ 5 MB y magic bytes reales)
     *   mediante LocalFileUploader antes de persistir nada (Art. V.5 / RF-04.2).
     * - Expediente sellado (CLOSED/CANCELLED o RESOLVED fuera de la garantía de
     *   48 h) se rechaza con HTTP 403 Forbidden (RF-05.3 / RF-07.2).
     */
    public function addComment(Request $request): Response
    {
        // 1. Identidad del técnico autenticado: autoría nominal real (RF-02.3).
        $technician = $this->resolveAuthenticatedTechnician($request);
        if ($technician === null) {
            return Response::error('UNAUTHORIZED', 'No se pudo identificar al técnico autenticado.', 401);
        }

        // 2. Expediente de la ruta: existencia y asignación (404 / 403).
        $incident = $this->resolveAssignedIncident($request, $technician['id']);
        if ($incident instanceof Response) {
            return $incident;
        }

        // 2.b Metadatos de sincronización sin conexión (Módulo 24, contratos §6.2).
        //     El comentario es independiente de la cadena de la parada y su
        //     conflicto no bloquea la resolución posterior (`QA 3`).
        $metadata = TechnicianOfflineSyncController::readMetadata($request);
        if ($metadata instanceof Response) {
            return $metadata;
        }

        // 3. Texto del mensaje: solo se comprueba su presencia (400); los límites
        //    de 5 a 1.000 caracteres descriptivos los aplica el servicio (RF-03.1).
        $commentText = trim((string)($request->getBodyParam('comment_text')
            ?? $request->getBodyParam('text')
            ?? $request->getBodyParam('comment')
            ?? ''));
        if ($commentText === '') {
            return Response::error(
                'MISSING_COMMENT_TEXT',
                'El texto del comentario es obligatorio.',
                400,
                ['form_data' => ['comment_text' => $commentText]]
            );
        }

        // 4. Selector de privacidad (RF-03.3): "Nota Interna de Taller" viene
        //    PRESELECCIONADA por defecto; solo un valor explícito la desmarca.
        $isInternal = true;
        if (array_key_exists('is_internal', $request->getParsedBody())) {
            $parsedFlag = $this->parseBooleanFlag($request->getBodyParam('is_internal'));
            if ($parsedFlag === null) {
                return Response::error(
                    'INVALID_IS_INTERNAL',
                    'El indicador is_internal debe ser booleano (true/false).',
                    422
                );
            }
            $isInternal = $parsedFlag;
        }

        // 5. Evidencia fotográfica in situ (multipart/form-data, RF-04.1).
        $photoFile = $request->getFile('photo') ?? $request->getFile('image') ?? $request->getFile('file');

        // 6. Publicación orquestada: sellado, clasificación y auditoría en el servicio.
        try {
            $result = $this->offlineSync()->executeIdempotentMutation(
                $technician['id'],
                OfflineSyncMutation::STOP_TYPE_INCIDENT,
                (int)$incident->getId(),
                OfflineSyncMutation::OPERATION_ADD_INCIDENT_COMMENT,
                $metadata,
                [],
                function (array $context) use ($incident, $technician, $commentText, $isInternal, $photoFile): array {
                    $thread = $this->comments()->addComment(
                        (int)$incident->getId(),
                        'TECHNICIAN',
                        $commentText,
                        [
                            'id' => $technician['id'],
                            'role' => 'TECHNICIAN',
                            'name' => $technician['name'],
                        ],
                        $isInternal,
                        $photoFile
                    );

                    return [
                        'http_status' => 201,
                        'payload' => $thread->jsonSerialize(),
                    ];
                }
            );
        } catch (OfflineSyncValidationException $e) {
            return Response::error($e->getErrorCode(), $e->getMessage(), $e->getHttpStatusCode());
        } catch (InvalidCommentLengthException $e) {
            // RF-07.1: se devuelven los datos de texto íntegros para el reintento.
            return Response::error(
                $e->getErrorCode(),
                $e->getMessage(),
                $e->getHttpStatusCode(),
                ['form_data' => ['ticket_code' => $incident->getTicketCode(), 'comment_text' => $commentText]]
            );
        } catch (ConversationSealedException $e) {
            return Response::error(
                $e->getErrorCode(),
                $e->getMessage(),
                $e->getHttpStatusCode(),
                ['form_data' => ['ticket_code' => $incident->getTicketCode(), 'comment_text' => $commentText]]
            );
        } catch (InvalidUploadException $e) {
            // RF-07.1: texto y clasificación íntegros para el reintento manual.
            return Response::error(
                $e->getErrorCode(),
                $e->getMessage(),
                $e->getHttpStatusCode(),
                [
                    'form_data' => [
                        'ticket_code' => $incident->getTicketCode(),
                        'comment_text' => $commentText,
                        'is_internal' => $isInternal,
                    ],
                ]
            );
        } catch (\DomainException $e) {
            return Response::error('INCIDENT_NOT_FOUND', 'La incidencia solicitada no existe.', 404);
        }

        // 7. Respuesta 201 Created con el hilo actualizado del expediente (RF-03.4).
        return TechnicianOfflineSyncController::respond(
            $result,
            $isInternal
                ? 'Nota interna registrada en el hilo de conversación'
                : 'Comentario publicado en el hilo de conversación'
        );
    }

    /**
     * Identidad del técnico autenticado para la autoría nominal del mensaje.
     *
     * Devuelve null cuando no hay una identidad fiable (sin ID o sin nombre), de
     * modo que el endpoint responda 401 en lugar de firmar una nota de taller con
     * una identidad inventada: la autoría es parte del registro inmutable (Art. III).
     *
     * @return array{id: int, name: string}|null
     */
    private function resolveAuthenticatedTechnician(Request $request): ?array
    {
        $user = $request->getAttribute('authenticated_user');
        if ($user instanceof User) {
            $name = trim($user->getName());

            return $name === '' ? null : ['id' => (int)$user->getId(), 'name' => $name];
        }

        $userId = $request->getAttribute('user_id');
        if ($userId === null || !is_numeric($userId)) {
            return null;
        }

        $name = trim((string)$request->getAttribute('user_name', ''));

        return $name === '' ? null : ['id' => (int)$userId, 'name' => $name];
    }

    /**
     * Localiza el expediente referenciado en la URL de la ruta.
     *
     * @return Incident|Response El expediente o la respuesta de error
     *   (400 identificador ausente, 404 inexistente).
     */
    private function locateRequestedIncident(Request $request): Incident|Response
    {
        $identifier = $request->getRouteParam('id')
            ?? $request->getRouteParam('ticket_code')
            ?? $request->getRouteParam('code');
        if ($identifier === null || trim($identifier) === '') {
            return Response::error(
                'MISSING_INCIDENT_ID',
                'El identificador de la incidencia es obligatorio en la URL.',
                400
            );
        }
        $identifier = trim($identifier);

        $incident = ctype_digit($identifier)
            ? $this->incidentRepo->findById((int)$identifier)
            : $this->incidentRepo->findByTicketCode(strtoupper(ltrim($identifier, '#')));

        if ($incident === null) {
            return Response::error(
                'INCIDENT_NOT_FOUND',
                "No se encontró ninguna incidencia con el identificador '{$identifier}'.",
                404
            );
        }

        return $incident;
    }

    /**
     * Resuelve el expediente de la ruta y verifica que esté asignado al técnico.
     *
     * @return Incident|Response El expediente autorizado o la respuesta de error
     *   (400 identificador ausente, 404 inexistente, 403 no asignado).
     */
    private function resolveAssignedIncident(Request $request, int $technicianId): Incident|Response
    {
        $incident = $this->locateRequestedIncident($request);
        if ($incident instanceof Response) {
            return $incident;
        }

        // Un solo técnico responsable activo por incidencia (Art. V): el hilo de
        // taller solo se abre al técnico al que el expediente está asignado.
        if ($incident->getAssignedTechnicianId() !== $technicianId) {
            return Response::error(
                'NOT_ASSIGNED_TO_TECHNICIAN',
                'Esta incidencia no está asignada a tu ruta técnica.',
                403
            );
        }

        return $incident;
    }

    /**
     * Resuelve el expediente para una consulta de solo lectura del técnico (RF-05.4).
     *
     * Además del expediente asignado, se abre en lectura el expediente reabierto en
     * garantía que quedó sin técnico: la reapertura lo devuelve a triaje (EARS 9.1) y el
     * hilo es una bitácora de solo adición (Art. III), de modo que sigue siendo el
     * historial de trabajo de quien intervino. La publicación NO se restablece aquí:
     * el compositor queda deshabilitado (`can_comment = false` en el DTO del hilo) hasta
     * que coordinación reasigne el expediente.
     *
     * @return Incident|Response El expediente legible o la respuesta de error
     *   (400 identificador ausente, 404 inexistente, 403 sin antecedentes).
     */
    private function resolveReadableIncident(Request $request, int $technicianId): Incident|Response
    {
        $incident = $this->locateRequestedIncident($request);
        if ($incident instanceof Response) {
            return $incident;
        }

        if ($incident->getAssignedTechnicianId() === $technicianId) {
            return $incident;
        }

        $isReopenedWithoutTechnician = $incident->getStatus() === IncidentStatus::REOPENED
            && $incident->getAssignedTechnicianId() === null;

        if ($isReopenedWithoutTechnician
            && $this->hasIntervenedInIncident((int)$incident->getId(), $technicianId)
        ) {
            return $incident;
        }

        return Response::error(
            'NOT_ASSIGNED_TO_TECHNICIAN',
            'Esta incidencia no está asignada a tu ruta técnica.',
            403
        );
    }

    /**
     * Antecedentes de intervención del técnico en el expediente (RF-05.4).
     *
     * Se acredita con el historial inmutable de estados: las transiciones a IN_PROGRESS
     * (inicio o reanudación de la intervención) y a RESOLVED registran el `user_id` del
     * técnico que las firmó. El historial es append-only (Art. III), así que un técnico no
     * puede fabricarse antecedentes ni perderlos retroactivamente.
     */
    private function hasIntervenedInIncident(int $incidentId, int $technicianId): bool
    {
        foreach ($this->incidentRepo->getHistory($incidentId) as $entry) {
            if ($entry->getUserId() === $technicianId
                && in_array($entry->getToStatus(), ['IN_PROGRESS', 'RESOLVED'], true)
            ) {
                return true;
            }
        }

        return false;
    }

    /**
     * Traduce las causas de rechazo del validador de taxonomía a los códigos
     * canónicos del contrato §8 sin reescribir los mensajes de dominio.
     */
    private function taxonomyErrorCode(InvalidResolutionException $exception): string
    {
        $first = $exception->getErrors()[0] ?? '';

        return match ($first) {
            ResolutionTaxonomyValidator::MISSING_ROOT_CAUSE_OR_SOLUTION => 'MISSING_ROOT_CAUSE_TAXONOMY',
            ResolutionTaxonomyValidator::ROOT_CAUSE_OR_SOLUTION_NOT_FOUND => 'ROOT_CAUSE_NOT_FOUND',
            ResolutionTaxonomyValidator::SOLUTION_DOES_NOT_BELONG_TO_ROOT_CAUSE => 'INCOMPATIBLE_STANDARD_SOLUTION',
            ResolutionTaxonomyValidator::INACTIVE_ROOT_CAUSE_OR_SOLUTION => 'INACTIVE_ROOT_CAUSE_TAXONOMY',
            default => 'INVALID_RESOLUTION',
        };
    }

    /**
     * Interpreta un indicador booleano del cuerpo de la petición (true/false, 1/0, 'yes'/'no').
     *
     * Devuelve null cuando el valor recibido no es un booleano reconocible, de modo
     * que el controlador pueda rechazarlo con 422 en lugar de coercionar en silencio.
     */
    private function parseBooleanFlag(mixed $value): ?bool
    {
        if (is_bool($value)) {
            return $value;
        }

        if (is_int($value) || is_float($value)) {
            if ($value == 1) {
                return true;
            }
            if ($value == 0) {
                return false;
            }

            return null;
        }

        if (is_string($value)) {
            $normalized = strtolower(trim($value));
            if (in_array($normalized, ['1', 'true', 'yes'], true)) {
                return true;
            }
            if (in_array($normalized, ['0', 'false', 'no'], true)) {
                return false;
            }
        }

        return null;
    }
}

