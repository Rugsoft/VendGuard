<?php

declare(strict_types=1);

namespace VendGuard\Presentation\Controller;

use InvalidArgumentException;
use Throwable;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\SiteServiceHistoryService;
use VendGuard\Core\Domain\Exception\SiteServiceSheetException;
use VendGuard\Core\Domain\Model\Location;
use VendGuard\Core\Domain\Repository\LocationRepositoryInterface;
use VendGuard\Core\Service\SiteServiceHistoryFilterValidator;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoSiteServiceHistoryRepository;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Http\Response;

/**
 * SiteServiceHistoryController
 *
 * Superficie REST del Archivo Histórico de Actuaciones, SLA y Albaranes A4 en el
 * Portal de Sede (Módulo 43; `RF-01`–`RF-04`, `RF-06.1`, `RNF-03`, `C2`, `C3`,
 * `C5`, `Q1`, `QA-1`, `Art. V.4`).
 *
 * Endpoints gestionados, todos bajo `SiteAuthMiddleware`:
 * - GET /api/site/service-history                 (listado paginado)
 * - GET /api/site/service-history/sla-summary     (resumen mensual, sin auditoría)
 * - GET /api/site/service-history/sla-report      (informe A4 con `VIEW_SITE_SLA_REPORT`)
 * - GET /api/site/incidents/{id}/service-sheet    (albarán A4 con `VIEW_SERVICE_SHEET`)
 *
 * ## La sede sale siempre de la sesión
 * Ningún endpoint acepta un código de centro en la URL o el cuerpo: la sede se
 * resuelve del token que `SiteAuthMiddleware` ya validó y dejó en
 * `authenticated_location` (`C5`). Lo único que puede nombrar otra sede es el
 * `{id}` de un expediente, y el servicio lo rechaza con `403 SITE_MISMATCH`.
 *
 * ## Este controlador no decide negocio
 * La validación de filtros, la precedencia de errores del albarán, la
 * proyección por lista blanca y la auditoría viven en
 * `SiteServiceHistoryService` y sus colaboradores. Aquí solo se traduce la
 * excepción a su HTTP y su código, sin reinterpretar el texto.
 *
 * ## Fallo seguro
 * Un error de persistencia devuelve `500 INTERNAL_SERVER_ERROR` con un mensaje
 * genérico. El `PDOException` se queda en el log del servidor: la respuesta no
 * puede llevar la consulta ni el esquema (Art. V.4, RNF-04).
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class SiteServiceHistoryController
{
    private SiteServiceHistoryService $service;
    private LocationRepositoryInterface $locationRepo;

    public function __construct(
        ?SiteServiceHistoryService $service = null,
        ?LocationRepositoryInterface $locationRepo = null
    ) {
        $this->service = $service ?? new SiteServiceHistoryService(
            new PdoSiteServiceHistoryRepository(ConnectionFactory::getConnection()),
            new AuditLogger(new PdoAuditLogRepository())
        );
        $this->locationRepo = $locationRepo ?? new PdoLocationRepository();
    }

    /**
     * GET /api/site/service-history
     *
     * Listado histórico paginado de la sede autenticada (`RF-01`, `D1`, `D2`).
     */
    public function getHistory(Request $request): Response
    {
        $location = $this->resolveLocation($request);
        if ($location instanceof Response) {
            return $location;
        }

        try {
            $filter = SiteServiceHistoryFilterValidator::validateListFilters($request->getQueryParams());

            return Response::json($this->service->listHistory($location, $filter), 200);
        } catch (InvalidArgumentException $exception) {
            return $this->invalidFilter($exception);
        } catch (Throwable $exception) {
            return $this->internalError($exception);
        }
    }

    /**
     * GET /api/site/service-history/sla-summary
     *
     * Resumen mensual sin escritura en `audit_log` (`RF-02`, `D4`).
     */
    public function getSlaSummary(Request $request): Response
    {
        $location = $this->resolveLocation($request);
        if ($location instanceof Response) {
            return $location;
        }

        try {
            return Response::json(
                $this->service->getMonthlySlaSummary($location, $this->monthQuery($request)),
                200
            );
        } catch (InvalidArgumentException $exception) {
            return $this->invalidFilter($exception);
        } catch (Throwable $exception) {
            return $this->internalError($exception);
        }
    }

    /**
     * GET /api/site/service-history/sla-report
     *
     * Informe mensual A4 con firma `VIEW_SITE_SLA_REPORT` (`RF-04`, `D3`).
     */
    public function getSlaReport(Request $request): Response
    {
        $location = $this->resolveLocation($request);
        if ($location instanceof Response) {
            return $location;
        }

        try {
            return Response::json(
                $this->service->getMonthlySlaReport($location, $this->monthQuery($request)),
                200
            );
        } catch (InvalidArgumentException $exception) {
            return $this->invalidFilter($exception);
        } catch (Throwable $exception) {
            return $this->internalError($exception);
        }
    }

    /**
     * GET /api/site/incidents/{id}/service-sheet[?sheet_id=]
     *
     * Albarán A4 proyectado de una incidencia terminada (`RF-03`, `Q1`, `Q6`).
     */
    public function getServiceSheet(Request $request): Response
    {
        $location = $this->resolveLocation($request);
        if ($location instanceof Response) {
            return $location;
        }

        $identifier = trim((string)($request->getRouteParam('id') ?? ''));
        if ($identifier === '') {
            return Response::error(
                SiteServiceSheetException::INCIDENT_NOT_FOUND_CODE,
                'La incidencia solicitada no existe.',
                404
            );
        }

        try {
            $sheetId = SiteServiceHistoryFilterValidator::validateSheetId($request->getQuery('sheet_id'));
        } catch (InvalidArgumentException $exception) {
            return Response::error(
                SiteServiceHistoryFilterValidator::INVALID_SHEET_ID,
                $exception->getMessage(),
                400
            );
        }

        try {
            return Response::json($this->service->getServiceSheet($location, $identifier, $sheetId), 200);
        } catch (SiteServiceSheetException $exception) {
            return Response::error(
                $exception->getErrorCode(),
                $exception->getMessage(),
                $exception->getHttpStatusCode()
            );
        } catch (InvalidArgumentException $exception) {
            return Response::error(
                SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
                $exception->getMessage(),
                400
            );
        } catch (Throwable $exception) {
            return $this->internalError($exception);
        }
    }

    /**
     * Mes solicitado, recortado; el validador del servicio impone el formato.
     */
    private function monthQuery(Request $request): string
    {
        return trim((string)($request->getQuery('month') ?? ''));
    }

    private function invalidFilter(InvalidArgumentException $exception): Response
    {
        return Response::error(
            SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
            $exception->getMessage(),
            400
        );
    }

    /**
     * Traza en el log del servidor y respuesta genérica sin SQL ni ruta.
     */
    private function internalError(Throwable $exception): Response
    {
        error_log('[vendguard] ' . $exception);

        return Response::error('INTERNAL_SERVER_ERROR', 'Error interno del servidor.', 500);
    }

    /**
     * Sede autenticada del middleware; sin ella no hay respuesta posible (401).
     */
    private function resolveLocation(Request $request): Location|Response
    {
        $location = $request->getAttribute('authenticated_location');
        if ($location instanceof Location) {
            return $location;
        }

        $siteCode = $request->getAttribute('site_code');
        if (is_string($siteCode) && trim($siteCode) !== '') {
            $found = $this->locationRepo->findBySiteCode(trim($siteCode), true);
            if ($found instanceof Location) {
                return $found;
            }
        }

        return Response::error(
            'UNAUTHORIZED',
            'Acceso no autorizado. Inicie sesión en el centro con su código de sede y clave de centro.',
            401
        );
    }
}
