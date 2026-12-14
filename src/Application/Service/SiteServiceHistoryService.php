<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use DateTimeImmutable;
use DateTimeZone;
use VendGuard\Application\DTO\SiteServiceHistoryFilterDto;
use VendGuard\Core\Domain\Exception\SiteServiceSheetException;
use VendGuard\Core\Domain\Model\Location;
use VendGuard\Core\Domain\Repository\SiteServiceHistoryRepositoryInterface;
use VendGuard\Core\Service\SiteServiceHistoryCalculator;
use VendGuard\Core\Service\SiteServiceHistoryFilterValidator;
use VendGuard\Core\Service\SiteServiceSheetProjector;

/**
 * SiteServiceHistoryService
 *
 * Caso de uso de lectura del Archivo Histórico de Actuaciones, SLA y Albaranes
 * A4 en el Portal de Sede (Módulo 43; `RF-01`–`RF-04`, `RF-06.2`, `D3`, `D4`,
 * `C4`, `C5`, `Q1`, `Q3`, `Q4`, `Q6`, `QA-1`, `QA-3`, `QA-4`, Art. III.3,
 * Art. V.4).
 *
 * QUÉ HACE
 *
 *  1. **Listado histórico.** Entrega al repositorio el DTO ya validado y
 *     publica filtros, catálogos cerrados, paginación real y filas proyectadas
 *     por `SiteServiceHistoryCalculator`. No firma auditoría: la consulta
 *     agregada no se registra, solo el informe y el albarán (`D4`).
 *  2. **Resumen mensual.** Compone la cabecera de sede y el resumen del mes sin
 *     una sola escritura en `audit_log` (`D4`).
 *  3. **Informe A4.** Añade la cabecera postal, el desglose por máquina y la
 *     tabla de intervenciones, y firma `VIEW_SITE_SLA_REPORT` sobre `LOCATION`
 *     con actor `SITE_MANAGER` y los metadatos del mes, la sede y sus KPIs
 *     (`D3`, `EARS 04.1.2`, `Art. III.3`).
 *  4. **Albarán A4.** Aplica la precedencia del contrato —`404
 *     INCIDENT_NOT_FOUND` → `403 SITE_MISMATCH` → `422
 *     SERVICE_SHEET_NOT_AVAILABLE_L1` → `404 SERVICE_SHEET_NOT_FOUND` → `422
 *     SERVICE_SHEET_NOT_AVAILABLE`—, abre las reaperturas con hoja previa
 *     (`Q1`), proyecta con lista blanca y doble enmascaramiento (`Q6`,
 *     Art. V.4) y firma `VIEW_SERVICE_SHEET` sobre `TICKET` antes de devolver.
 *
 * QUÉ NO HACE
 *
 * No lee la base de datos, no calcula SLA, no ordena la tabla sanitaria y no
 * decide qué campos son públicos: eso vive en el repositorio, en
 * `SiteServiceHistoryCalculator` y en `SiteServiceSheetProjector`. Este servicio
 * solo orquesta, aplica la puerta de acceso y deja el rastro.
 *
 * El actor de sede no tiene identificador interno: se firma con rol
 * `SITE_MANAGER` y el nombre de la sede, sin PII del responsable (`Art. V.4`).
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class SiteServiceHistoryService
{
    /** Acción de auditoría del informe mensual de SLA (`D3`). */
    public const ACTION_VIEW_SLA_REPORT = 'VIEW_SITE_SLA_REPORT';

    /** Acción de auditoría de la lectura del albarán A4 (`D3`). */
    public const ACTION_VIEW_SERVICE_SHEET = 'VIEW_SERVICE_SHEET';

    /** Canal declarado en los metadatos de auditoría del portal (`D3`). */
    public const AUDIT_CHANNEL = 'SITE_PORTAL';

    /** Rol del actor autenticado en el Portal de Sede (`D3`). */
    public const SITE_MANAGER_ROLE = 'SITE_MANAGER';

    /** Zona horaria de negocio del módulo (`C1`). */
    private const TIMEZONE = SiteServiceHistoryFilterValidator::TIMEZONE;

    public function __construct(
        private readonly SiteServiceHistoryRepositoryInterface $repository,
        private readonly AuditLogger $auditLogger
    ) {
    }

    /**
     * Listado histórico paginado de la sede (`RF-01`, `D1`, `D2`).
     *
     * @return array<string, mixed>
     */
    public function listHistory(Location $location, SiteServiceHistoryFilterDto $filter): array
    {
        $page = $this->repository->fetchPaginatedHistory($location->getId(), $filter);
        $available = $this->repository->fetchAvailableFilters(
            $location->getId(),
            new DateTimeImmutable('now', new DateTimeZone(self::TIMEZONE))
        );

        $perPage = $filter->perPage();
        $total = (int)($page['total'] ?? 0);

        return [
            'filters' => $filter->toArray(),
            'available_filters' => [
                'machines' => $available['machines'] ?? [],
                'available_months' => $available['available_months'] ?? [],
                'statuses' => SiteServiceHistoryFilterValidator::STATUSES,
                'sla_outcomes' => SiteServiceHistoryFilterValidator::SLA_OUTCOMES,
            ],
            'pagination' => [
                'page' => $filter->page(),
                'per_page' => $perPage,
                'total' => $total,
                'total_pages' => $perPage > 0 ? (int)ceil($total / $perPage) : 0,
            ],
            'items' => array_map(
                static fn (array $row): array => SiteServiceHistoryCalculator::buildHistoryRow($row),
                $page['items'] ?? []
            ),
        ];
    }

    /**
     * Resumen mensual de SLA de la sede, sin auditoría (`RF-02`, `D4`).
     *
     * @return array<string, mixed>
     */
    public function getMonthlySlaSummary(Location $location, string $month): array
    {
        $window = SiteServiceHistoryFilterValidator::validateMonthQuery(['month' => $month]);
        [$records, $cancelled] = $this->readMonthlySample($location, $window);

        return [
            'month' => $window['month'],
            'month_label' => $window['month_label'],
            'location' => $this->locationBlock($location, false),
            'summary' => SiteServiceHistoryCalculator::buildSummary($records, $cancelled),
        ];
    }

    /**
     * Informe mensual A4 de SLA con firma `VIEW_SITE_SLA_REPORT` (`RF-04`, `D3`).
     *
     * @return array<string, mixed>
     */
    public function getMonthlySlaReport(Location $location, string $month): array
    {
        $window = SiteServiceHistoryFilterValidator::validateMonthQuery(['month' => $month]);
        [$records, $cancelled] = $this->readMonthlySample($location, $window);
        $report = SiteServiceHistoryCalculator::buildMonthlyReport($records, $cancelled);

        $this->auditLogger->logLocationEvent(
            $location->getId(),
            self::ACTION_VIEW_SLA_REPORT,
            $this->siteActor($location),
            null,
            ['month' => $window['month']],
            [
                'month' => $window['month'],
                'site_code' => $location->getSiteCode(),
                'resolved_total' => $report['summary']['resolved_total'],
                'sla_compliance_pct' => $report['summary']['sla_compliance_pct'],
                'channel' => self::AUDIT_CHANNEL,
                'interventions_total' => $report['interventions_total'],
                'interventions_truncated' => $report['interventions_truncated'],
            ]
        );

        return [
            'generated_at' => (new DateTimeImmutable('now', new DateTimeZone(self::TIMEZONE)))
                ->format('Y-m-d H:i:sP'),
            'month' => $window['month'],
            'month_label' => $window['month_label'],
            'location' => $this->locationBlock($location, true),
        ] + $report;
    }

    /**
     * Albarán A4 de una incidencia terminada, ya proyectado (`RF-03`, `Q1`, `Q6`).
     *
     * @return array<string, mixed>
     *
     * @throws SiteServiceSheetException Con el código y el HTTP del contrato.
     */
    public function getServiceSheet(Location $location, string $identifier, ?int $sheetId = null): array
    {
        $context = $this->repository->findServiceSheetContext($identifier, $sheetId);

        if ($context === null) {
            throw SiteServiceSheetException::incidentNotFound();
        }

        if ((int)($context['location_id'] ?? 0) !== $location->getId()) {
            throw SiteServiceSheetException::siteMismatch();
        }

        if (($context['dispatch_level'] ?? '') === SiteServiceHistoryCalculator::LEVEL_RESTOCKER) {
            throw SiteServiceSheetException::notAvailableLevel1();
        }

        if (($context['requested_sheet_found'] ?? true) !== true) {
            throw SiteServiceSheetException::sheetNotFound();
        }

        $status = (string)($context['status'] ?? '');
        $hasPreviousSheet = (bool)($context['has_previous_service_sheet'] ?? false);
        $isFinalized = $status === 'RESOLVED' || $status === 'CLOSED';

        if ($status === 'CANCELLED' || (!$isFinalized && !$hasPreviousSheet)) {
            throw SiteServiceSheetException::notAvailable();
        }

        $projected = SiteServiceSheetProjector::project(
            [
                'ticket_code' => $context['ticket_code'] ?? '',
                'status' => $status,
                'current' => $context['sheet']['current'] ?? true,
                'document' => $context['document'] ?? [],
                'sheet' => $context['sheet'] ?? null,
                'history' => $context['history'] ?? [],
            ],
            isset($context['operator_id']) ? (int)$context['operator_id'] : null,
            ($context['machine_is_active'] ?? true) ? 'true' : 'false'
        );

        $this->auditLogger->logTicketEvent(
            (int)$context['incident_id'],
            self::ACTION_VIEW_SERVICE_SHEET,
            $this->siteActor($location),
            null,
            ['view' => 'SERVICE_SHEET'],
            [
                'ticket_code' => $context['ticket_code'] ?? '',
                'sheet_id' => $projected['sheet']['id'] ?? null,
                'current' => (bool)$projected['current'],
                'channel' => self::AUDIT_CHANNEL,
            ]
        );

        return $projected;
    }

    /**
     * Muestra mensual y cancelaciones del mes, con la ventana ya resuelta.
     *
     * @param array{month: string, month_label: string, from_at: DateTimeImmutable, to_exclusive_at: DateTimeImmutable} $window
     * @return array{0: list<array<string, mixed>>, 1: int}
     */
    private function readMonthlySample(Location $location, array $window): array
    {
        /** @var DateTimeImmutable $fromAt */
        $fromAt = $window['from_at'];
        /** @var DateTimeImmutable $toExclusiveAt */
        $toExclusiveAt = $window['to_exclusive_at'];

        return [
            $this->repository->fetchMonthlyResolvedRecords($location->getId(), $fromAt, $toExclusiveAt),
            $this->repository->countMonthlyCancelled($location->getId(), $fromAt, $toExclusiveAt),
        ];
    }

    /**
     * Actor de sede: rol del portal y nombre de la sede, sin identificador interno.
     *
     * @return array{id: null, role: string, name: string}
     */
    private function siteActor(Location $location): array
    {
        return [
            'id' => null,
            'role' => self::SITE_MANAGER_ROLE,
            'name' => 'Responsable de Sede · ' . $location->getName(),
        ];
    }

    /**
     * Cabecera de la sede; la dirección solo se añade al informe A4.
     *
     * @return array<string, mixed>
     */
    private function locationBlock(Location $location, bool $withAddress): array
    {
        $block = [
            'id' => $location->getId(),
            'site_code' => $location->getSiteCode(),
            'name' => $location->getName(),
        ];

        if ($withAddress) {
            $block['address'] = $location->getAddress();
        }

        $block['sla_tier'] = $location->getSlaTier()->value;
        $block['sla_tier_label'] = $location->getSlaTierLabel();

        return $block;
    }
}
