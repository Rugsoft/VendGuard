<?php

declare(strict_types=1);

namespace VendGuard\Presentation\Controller;

use InvalidArgumentException;
use PDO;
use Throwable;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\BatchRecallCampaignService;
use VendGuard\Application\Service\BatchRecallExecutionService;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallForbiddenException;
use VendGuard\Core\Domain\Exception\BatchRecallNotFoundException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;
use VendGuard\Core\Domain\Exception\InvalidUploadException;
use VendGuard\Core\Domain\Exception\ProductNotFoundException;
use VendGuard\Core\Domain\Model\User;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\PdoTransactionManager;
use VendGuard\Infrastructure\Notification\NotificationOutboxEnqueuerFactory;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallCampaignRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallGateway;
use VendGuard\Infrastructure\Repository\PdoBatchRecallTargetRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoSanitarySpoilageRecordRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Infrastructure\Repository\PdoVendingProductRepository;
use VendGuard\Infrastructure\Storage\LocalFileUploader;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Http\Response;

/**
 * CoordinatorBatchRecallController
 *
 * Superficie REST de Coordinación para la retirada sanitaria de lotes
 * (Módulo 41, RF-02–RF-08, Q1–Q6, QA-1–QA-7, Art. II, III.3, V.1, V.4).
 *
 * Las once rutas delegan en los servicios de aplicación y se limitan a
 * transportar el actor autenticado, los filtros y el resultado. Los costes
 * congelados sólo salen por las rutas de Coordinación; el CSV conserva BOM
 * UTF-8 y la neutralización de fórmulas del servicio.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO detrás de los puertos, cero dependencias.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class CoordinatorBatchRecallController
{
    private BatchRecallCampaignService $campaigns;

    private BatchRecallExecutionService $execution;

    private LocalFileUploader $photoUploader;

    public function __construct(
        ?PDO $pdo = null,
        ?BatchRecallCampaignService $campaigns = null,
        ?BatchRecallExecutionService $execution = null,
        ?LocalFileUploader $photoUploader = null
    ) {
        $pdo ??= ConnectionFactory::getConnection();
        $this->photoUploader = $photoUploader ?? new LocalFileUploader();
        $campaignRepository = new PdoBatchRecallCampaignRepository($pdo);
        $targetRepository = new PdoBatchRecallTargetRepository($pdo);
        $gateway = new PdoBatchRecallGateway($pdo);
        $users = new PdoUserRepository($pdo);
        $audit = new AuditLogger(new PdoAuditLogRepository($pdo));

        $this->campaigns = $campaigns ?? new BatchRecallCampaignService(
            $campaignRepository,
            $targetRepository,
            $gateway,
            new PdoVendingProductRepository($pdo),
            $users,
            new PdoLocationRepository($pdo),
            new PdoTransactionManager($pdo),
            NotificationOutboxEnqueuerFactory::create($pdo),
            $audit
        );
        $this->execution = $execution ?? new BatchRecallExecutionService(
            $campaignRepository,
            $targetRepository,
            $gateway,
            $users,
            new PdoSanitarySpoilageRecordRepository($pdo),
            new PdoTransactionManager($pdo),
            $audit
        );
    }

    /** GET /api/coordinator/batch-recalls/preview */
    public function preview(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $productId = $this->positiveQuery($request, 'product_id');
            $batchCode = trim((string)$request->getQuery('batch_code', ''));

            return Response::json($this->campaigns->preview($productId, $batchCode), 200);
        });
    }

    /** GET /api/coordinator/batch-recalls/export-csv */
    public function exportCsv(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $campaignId = $this->positiveQuery($request, 'campaign_id');
            $actor = $this->actor($request);
            $csv = $this->campaigns->exportCsv($campaignId, $actor['id'], $actor['role'], $actor['name']);

            return new Response($csv, 200, [
                'Content-Type' => 'text/csv; charset=UTF-8',
                'Content-Disposition' => 'attachment; filename="retiradas-sanitarias.csv"',
                'Cache-Control' => 'private, no-store',
            ]);
        });
    }

    /** GET /api/coordinator/batch-recalls */
    public function index(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $filters = [];
            foreach (['status', 'batch_code', 'supplier_reference', 'search', 'date_from', 'date_to'] as $key) {
                $value = $request->getQuery($key);
                if (is_scalar($value) && trim((string)$value) !== '') {
                    $filters[$key] = trim((string)$value);
                }
            }
            foreach (['product_id'] as $key) {
                $value = $request->getQuery($key);
                if ($value !== null && trim((string)$value) !== '') {
                    $filters[$key] = $this->positiveQuery($request, $key);
                }
            }
            if (isset($filters['status']) && !in_array($filters['status'], ['ACTIVE', 'CLOSED', 'CANCELLED'], true)) {
                throw new InvalidArgumentException('El filtro status debe ser ACTIVE, CLOSED o CANCELLED.');
            }

            $limit = $this->boundedQuery($request, 'limit', 1, 200, 50);
            $offset = $this->boundedQuery($request, 'offset', 0, 1000000, 0);

            return Response::json([
                'campaigns' => $this->campaigns->listCampaigns($filters, $limit, $offset),
                'kpis' => $this->campaigns->kpis(),
                'limit' => $limit,
                'offset' => $offset,
            ], 200);
        });
    }

    /** POST /api/coordinator/batch-recalls */
    public function store(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $actor = $this->actor($request);
            $result = $this->campaigns->createCampaign(
                $request->getParsedBody(),
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json($result, 201, 'Campaña de retirada sanitaria activada.');
        });
    }

    /** GET /api/coordinator/batch-recalls/{id} */
    public function show(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $actor = $this->actor($request);

            return Response::json(
                $this->campaigns->detail($this->positiveRouteId($request), $actor['id'], $actor['role'], $actor['name']),
                200
            );
        });
    }

    /** POST /api/coordinator/batch-recalls/{id}/close */
    public function close(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $actor = $this->actor($request);
            $notes = $request->getBodyParam('closure_notes');

            return Response::json(
                $this->campaigns->close(
                    $this->positiveRouteId($request),
                    $actor['id'],
                    $actor['role'],
                    $actor['name'],
                    is_string($notes) ? $notes : null
                ),
                200,
                'Campaña de retirada cerrada.'
            );
        });
    }

    /** POST /api/coordinator/batch-recalls/{id}/cancel */
    public function cancel(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $actor = $this->actor($request);
            $reason = (string)($request->getBodyParam('cancel_reason') ?? '');

            return Response::json(
                $this->campaigns->cancel(
                    $this->positiveRouteId($request),
                    $actor['id'],
                    $actor['role'],
                    $actor['name'],
                    $reason
                ),
                200,
                'Campaña anulada por falsa alarma y stock restituido.'
            );
        });
    }

    /** GET /api/coordinator/batch-recalls/{id}/report */
    public function report(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $actor = $this->actor($request);

            return Response::json(
                $this->campaigns->buildOfficialReport(
                    $this->positiveRouteId($request),
                    $actor['id'],
                    $actor['role'],
                    $actor['name']
                ),
                200
            );
        });
    }

    /** POST /api/coordinator/batch-recalls/machines/{machineId}/execute */
    public function executeMachine(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $actor = $this->actor($request);
            $result = $this->execution->executeMachineRecall(
                $this->positiveRouteId($request, 'machineId'),
                $request->getParsedBody(),
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json($result, 200, 'Retirada sanitaria de máquina registrada.');
        });
    }

    /** POST /api/coordinator/batch-recalls/van-targets/{targetId}/execute */
    public function executeVanTarget(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $actor = $this->actor($request);
            $result = $this->execution->executeVanStockRecall(
                $this->positiveRouteId($request, 'targetId'),
                $request->getParsedBody(),
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json($result, 200, 'Retirada de furgoneta registrada.');
        });
    }

    /** POST /api/coordinator/batch-recalls/evidence-photo */
    public function uploadEvidencePhoto(Request $request): Response
    {
        $file = $request->getFile('photo')
            ?? $request->getFile('image')
            ?? $request->getFile('file');

        if ($file === null) {
            return Response::error(
                'NO_FILE_PROVIDED',
                'No se ha recibido ninguna fotografía de evidencia.',
                400
            );
        }

        try {
            return Response::json(
                ['photo_evidence_url' => $this->photoUploader->upload($file)],
                201,
                'Fotografía de evidencia almacenada.'
            );
        } catch (InvalidUploadException $exception) {
            return Response::error(
                $exception->getErrorCode(),
                $exception->getMessage(),
                $exception->getHttpStatusCode()
            );
        } catch (Throwable $exception) {
            error_log('[vendguard] Fallo al subir la evidencia de retirada desde Coordinación: ' . $exception);

            return Response::error('INTERNAL_SERVER_ERROR', 'No se pudo almacenar la fotografía de evidencia.', 500);
        }
    }

    /** POST /api/coordinator/batch-recalls/van-targets/{targetId}/purge-order-item */
    public function purgeOrderItem(Request $request): Response
    {
        return $this->run(function () use ($request): Response {
            $actor = $this->actor($request);
            $result = $this->execution->purgeOrderItem(
                $this->positiveRouteId($request, 'targetId'),
                $request->getParsedBody(),
                $actor['id'],
                $actor['role'],
                $actor['name']
            );

            return Response::json($result, 200, 'Línea retirada depurada de la orden de carga.');
        });
    }

    /**
     * @return array{id:int,role:string,name:string}
     */
    private function actor(Request $request): array
    {
        $user = $request->getAttribute('authenticated_user');
        if ($user instanceof User) {
            return ['id' => $user->getId(), 'role' => $user->getRole()->value, 'name' => $user->getName()];
        }

        $id = (int)($request->getAttribute('user_id') ?? 0);
        if ($id <= 0) {
            throw BatchRecallForbiddenException::coordinatorRequired('');
        }

        return [
            'id' => $id,
            'role' => strtoupper((string)$request->getAttribute('user_role', 'COORDINATOR')),
            'name' => (string)$request->getAttribute('user_name', 'Coordinación'),
        ];
    }

    private function positiveRouteId(Request $request, string $parameter = 'id'): int
    {
        $raw = $request->getRouteParam($parameter);
        if ($raw === null || !ctype_digit((string)$raw) || (int)$raw <= 0) {
            throw new InvalidArgumentException(sprintf('El parámetro %s debe ser un entero positivo.', $parameter));
        }

        return (int)$raw;
    }

    private function positiveQuery(Request $request, string $key): int
    {
        $raw = $request->getQuery($key);
        if ($raw === null || !ctype_digit(trim((string)$raw)) || (int)$raw <= 0) {
            throw new InvalidArgumentException(sprintf('El parámetro %s debe ser un entero positivo.', $key));
        }

        return (int)$raw;
    }

    private function boundedQuery(Request $request, string $key, int $min, int $max, int $default): int
    {
        $raw = $request->getQuery($key);
        if ($raw === null || trim((string)$raw) === '') {
            return $default;
        }
        if (!ctype_digit(trim((string)$raw)) || (int)$raw < $min || (int)$raw > $max) {
            throw new InvalidArgumentException(sprintf('El parámetro %s debe estar entre %d y %d.', $key, $min, $max));
        }

        return (int)$raw;
    }

    private function run(callable $operation): Response
    {
        try {
            return $operation();
        } catch (BatchRecallConflictException|BatchRecallForbiddenException|BatchRecallValidationException|BatchRecallNotFoundException|ProductNotFoundException $exception) {
            return $this->domainFailure($exception);
        } catch (InvalidArgumentException $exception) {
            return Response::error('INVALID_REQUEST', $exception->getMessage(), 422);
        } catch (Throwable $exception) {
            error_log('[vendguard] Fallo en la retirada sanitaria de lotes: ' . $exception);

            return Response::error('INTERNAL_SERVER_ERROR', 'No se pudo completar la operación de retirada sanitaria.', 500);
        }
    }

    private function domainFailure(object $exception): Response
    {
        $details = method_exists($exception, 'getDetails') ? $exception->getDetails() : [];
        if (method_exists($exception, 'getField') && $exception->getField() !== null) {
            $details['field'] = $exception->getField();
        }

        return Response::error(
            (string)$exception->getErrorCode(),
            $exception->getMessage(),
            (int)$exception->getHttpStatusCode(),
            $details !== [] ? $details : null
        );
    }
}
