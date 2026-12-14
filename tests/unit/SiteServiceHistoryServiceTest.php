<?php

declare(strict_types=1);

/**
 * SiteServiceHistoryServiceTest · T-SHV-03
 *
 * Certifica el caso de uso de lectura del Archivo Histórico de Actuaciones, SLA
 * y Albaranes A4 en el Portal de Sede (Módulo 43; `RF-01`–`RF-04`, `RF-06.2`,
 * `D3`, `D4`, `C4`, `C5`, `Q1`, `Q3`, `Q4`, `Q6`, `QA-1`, `QA-3`, `QA-4`,
 * Art. III.3, Art. V.4).
 *
 * Bloques que cubre:
 *
 *   1. **Listado histórico.** Ensambla filtros, catálogos cerrados, paginación
 *      real y filas proyectadas por `SiteServiceHistoryCalculator`, sin escribir
 *      auditoría.
 *   2. **Resumen mensual.** Entrega la cabecera de sede y el resumen del mes sin
 *      una sola escritura en `audit_log` (`D4`).
 *   3. **Informe A4.** Registra `VIEW_SITE_SLA_REPORT` sobre `LOCATION` con
 *      actor `SITE_MANAGER` y metadatos del mes, la sede, los KPIs y el canal
 *      (`D3`, `EARS 04.1.2`).
 *   4. **Albarán A4.** Respeta la precedencia `404 INCIDENT_NOT_FOUND` → `403
 *      SITE_MISMATCH` → `422 SERVICE_SHEET_NOT_AVAILABLE_L1` → `404
 *      SERVICE_SHEET_NOT_FOUND` → `422 SERVICE_SHEET_NOT_AVAILABLE`, abre las
 *      reaperturas con hoja previa (`Q1`) y proyecta con lista blanca y doble
 *      enmascaramiento (`Q6`, Art. V.4).
 *   5. **Trazabilidad atómica.** `VIEW_SERVICE_SHEET` sobre `TICKET` con actor
 *      `SITE_MANAGER`, una única firma por lectura y ninguna en los rechazos
 *      (`Art. III.3`).
 *
 * CATEGORÍA: hermética (`tests/unit/`). Repositorio y registro de auditoría son
 * dobles en memoria; no abre PostgreSQL, no lee el reloj del sistema para las
 * reglas de negocio y no depende del orden de ejecución de otras suites.
 *
 * Dogma Vanilla: PHP 8.2+ puro, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../../src/autoload.php';

use VendGuard\Application\DTO\SiteServiceHistoryFilterDto;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\SiteServiceHistoryService;
use VendGuard\Core\Domain\Exception\SiteServiceSheetException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\Location;
use VendGuard\Core\Domain\Repository\AuditLogRepositoryInterface;
use VendGuard\Core\Domain\Repository\SiteServiceHistoryRepositoryInterface;
use VendGuard\Core\Service\SiteServiceHistoryCalculator;
use VendGuard\Core\Service\SiteServiceHistoryFilterValidator;

$assertions = 0;

function assertShvService(bool $condition, string $message): void
{
    global $assertions;
    $assertions++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

/**
 * Repositorio de lectura en memoria con respuestas declaradas por el caso.
 */
final class ShvServiceRepositoryFake implements SiteServiceHistoryRepositoryInterface
{
    /** @var array{items: list<array<string, mixed>>, total: int} */
    public array $paginated = ['items' => [], 'total' => 0];

    /** @var list<array<string, mixed>> */
    public array $monthlyRecords = [];

    public int $monthlyCancelled = 0;

    /** @var array{machines: list<array<string, mixed>>, available_months: list<array<string, mixed>>} */
    public array $availableFilters = ['machines' => [], 'available_months' => []];

    /** @var array<string, mixed>|null */
    public ?array $sheetContext = null;

    /** @var list<array{location_id: int, filter: SiteServiceHistoryFilterDto}> */
    public array $historyCalls = [];

    /** @var list<array{location_id: int, from_at: DateTimeImmutable, to_exclusive_at: DateTimeImmutable}> */
    public array $monthlyCalls = [];

    /** @var list<array{identifier: string, sheet_id: int|null}> */
    public array $sheetCalls = [];

    public function fetchPaginatedHistory(int $locationId, SiteServiceHistoryFilterDto $filter): array
    {
        $this->historyCalls[] = ['location_id' => $locationId, 'filter' => $filter];

        return $this->paginated;
    }

    public function fetchMonthlyResolvedRecords(
        int $locationId,
        DateTimeImmutable $fromAt,
        DateTimeImmutable $toExclusiveAt
    ): array {
        $this->monthlyCalls[] = [
            'location_id' => $locationId,
            'from_at' => $fromAt,
            'to_exclusive_at' => $toExclusiveAt,
        ];

        return $this->monthlyRecords;
    }

    public function countMonthlyCancelled(
        int $locationId,
        DateTimeImmutable $fromAt,
        DateTimeImmutable $toExclusiveAt
    ): int {
        return $this->monthlyCancelled;
    }

    public function fetchAvailableFilters(int $locationId, DateTimeImmutable $now): array
    {
        return $this->availableFilters;
    }

    public function findServiceSheetContext(string $identifier, ?int $sheetId = null): ?array
    {
        $this->sheetCalls[] = ['identifier' => $identifier, 'sheet_id' => $sheetId];

        return $this->sheetContext;
    }

    public function findIncidentIdsWithPreviousSheets(array $incidentIds): array
    {
        return [];
    }
}

/**
 * Registro inmutable en memoria: cuenta y conserva cada evento firmado.
 */
final class ShvServiceAuditRepositoryFake implements AuditLogRepositoryInterface
{
    /** @var list<AuditEvent> */
    public array $events = [];

    public function log(AuditEvent $event): AuditEvent
    {
        $this->events[] = $event;

        return $event;
    }

    public function findEvents(array $filters = [], int $limit = 50, int $offset = 0): array
    {
        return [];
    }

    public function countEvents(array $filters = []): int
    {
        return 0;
    }

    public function findByEntity(string $entityType, int $entityId): array
    {
        return array_values(array_filter(
            $this->events,
            static fn (AuditEvent $event): bool => $event->getEntityType() === $entityType
                && $event->getEntityId() === $entityId
        ));
    }
}

/**
 * @return array{repository: ShvServiceRepositoryFake, audit: ShvServiceAuditRepositoryFake, service: SiteServiceHistoryService}
 */
function shvServiceMake(): array
{
    $repository = new ShvServiceRepositoryFake();
    $audit = new ShvServiceAuditRepositoryFake();

    return [
        'repository' => $repository,
        'audit' => $audit,
        'service' => new SiteServiceHistoryService($repository, new AuditLogger($audit)),
    ];
}

function shvServiceLocation(int $id = 7): Location
{
    return new Location(
        $id,
        'HOSP-01',
        'Hospital de la Santa Creu',
        'Carrer de Sant Quintí, 89, Barcelona'
    );
}

/**
 * Fila cruda del histórico con todas las claves que consume el calculador.
 *
 * @param array<string, mixed> $overrides
 * @return array<string, mixed>
 */
function shvServiceRow(array $overrides = []): array
{
    return array_merge([
        'incident_id' => 341,
        'ticket_code' => 'INC-2026-0341',
        'machine_id' => 21,
        'machine_code' => 'VM-021',
        'machine_model' => 'Coffeemax 400',
        'machine_type' => 'COFFEE',
        'machine_is_active' => true,
        'category' => 'MONEDERO',
        'urgency' => 'HIGH',
        'status' => 'RESOLVED',
        'dispatch_level' => 'L2_SAT',
        'description' => 'El monedero no devuelve cambio.',
        'resolution_diagnosis' => 'Palanca de devolución bloqueada por suciedad.',
        'resolution_action' => 'Limpieza y ajuste de la palanca de devolución.',
        'sla_tier' => 'STANDARD',
        'sla_target_minutes' => 120,
        'created_at' => '2026-11-20 08:00:00',
        'resolved_at' => '2026-11-20 09:15:00',
        'closed_at' => '2026-11-21 10:00:00',
        'cancelled_at' => null,
        'effective_activity_at' => '2026-11-20 09:15:00',
        'pending_info_seconds' => 0,
        'assigned_technician_id' => 12,
        'technician_id' => 12,
        'has_current_service_sheet' => true,
        'service_sheet_signed' => true,
        'service_sheet_absent' => false,
        'service_sheets_count' => 1,
    ], $overrides);
}

/**
 * Documento crudo del albarán con material interno que jamás debe publicarse.
 *
 * @return array<string, mixed>
 */
function shvServiceDocument(): array
{
    return [
        'version' => 2,
        'ticket_code' => 'INC-2026-0341',
        'resolved_at' => '2026-11-20 09:15:00',
        'location' => [
            'name' => 'Hospital de la Santa Creu',
            'address' => 'Carrer de Sant Quintí, 89, Barcelona',
            'contact_phone' => '+34 900 000 000',
        ],
        'machine' => [
            'code' => 'VM-021',
            'model' => 'Coffeemax 400',
            'serial_number' => 'SN-INTERNO-9',
        ],
        'technician' => [
            'name' => 'Iván Técnico',
            'document' => '12345678A',
            'id' => 12,
        ],
        'diagnosis' => 'Palanca de devolución bloqueada por suciedad.',
        'action' => 'Limpieza y ajuste de la palanca de devolución.',
        'parts' => [
            ['name' => 'Palanca de devolución', 'quantity' => 1, 'unit_cost' => 42.5, 'supplier' => 'Proveedor SA'],
        ],
        'signature' => [
            'signer_name' => 'Ana Responsable',
            'signer_document' => '12345678A',
            'png_base64' => 'iVBORw0KGgo=',
        ],
        'root_cause' => 'ROOT-CAUSE-INTERNA',
        'internal_notes' => 'No publicar en el portal.',
        'costs' => ['total' => 42.5, 'margin' => 18.0],
    ];
}

/**
 * Contexto completo de `findServiceSheetContext()`.
 *
 * @param array<string, mixed> $overrides
 * @return array<string, mixed>
 */
function shvServiceContext(array $overrides = []): array
{
    return array_merge([
        'incident_id' => 341,
        'ticket_code' => 'INC-2026-0341',
        'status' => 'RESOLVED',
        'dispatch_level' => 'L2_SAT',
        'location_id' => 7,
        'machine_is_active' => true,
        'has_previous_service_sheet' => true,
        'requested_sheet_found' => true,
        'operator_id' => 12,
        'document' => shvServiceDocument(),
        'sheet' => [
            'id' => 88,
            'recorded_at' => '2026-11-20 09:20:00',
            'resolved_at' => '2026-11-20 09:15:00',
            'current' => true,
            'signed' => true,
            'signer_name' => 'Ana Responsable',
            'signer_document' => '12345678A',
            'png_base64' => 'iVBORw0KGgo=',
            'absence_reason' => null,
        ],
        'history' => [
            [
                'id' => 88,
                'recorded_at' => '2026-11-20 09:20:00',
                'resolved_at' => '2026-11-20 09:15:00',
                'signed' => true,
                'current' => true,
            ],
        ],
    ], $overrides);
}

/**
 * Ejecuta una lectura de albarán y devuelve la excepción del contrato.
 */
function shvServiceExpectSheetError(
    SiteServiceHistoryService $service,
    string $expectedCode,
    int $expectedHttp
): SiteServiceSheetException {
    try {
        $service->getServiceSheet(shvServiceLocation(), 'INC-2026-0341');
    } catch (SiteServiceSheetException $exception) {
        assertShvService($exception->getErrorCode() === $expectedCode, sprintf(
            'Código esperado %s; recibido %s.',
            $expectedCode,
            $exception->getErrorCode()
        ));
        assertShvService($exception->getHttpStatusCode() === $expectedHttp, sprintf(
            'HTTP esperado %d; recibido %d.',
            $expectedHttp,
            $exception->getHttpStatusCode()
        ));

        return $exception;
    }

    throw new RuntimeException(sprintf('Se esperaba SiteServiceSheetException %s y no se lanzó.', $expectedCode));
}

// ---------------------------------------------------------------------------
// 1. Listado histórico
// ---------------------------------------------------------------------------

$ctx = shvServiceMake();
$ctx['repository']->paginated = ['items' => [shvServiceRow()], 'total' => 341];
$ctx['repository']->availableFilters = [
    'machines' => [
        ['id' => 21, 'code' => 'VM-021', 'model' => 'Coffeemax 400', 'machine_type' => 'COFFEE', 'is_active' => true],
    ],
    'available_months' => [
        ['value' => '2026-11', 'label' => 'Noviembre 2026'],
    ],
];

$filter = SiteServiceHistoryFilterValidator::validateListFilters(
    ['month' => '2026-11', 'page' => 2, 'per_page' => 5],
    new DateTimeImmutable('2026-12-13 10:00:00', new DateTimeZone('Europe/Madrid'))
);

$listado = $ctx['service']->listHistory(shvServiceLocation(), $filter);
assertShvService(isset($listado['filters'], $listado['available_filters'], $listado['pagination'], $listado['items']), 'El listado debe publicar filters, available_filters, pagination e items.');
assertShvService($listado['filters']['month'] === '2026-11', 'El bloque filters debe reflejar el mes validado.');
assertShvService($listado['filters']['page'] === 2 && $listado['filters']['per_page'] === 5, 'El bloque filters debe reflejar la página y el tamaño.');
assertShvService($listado['available_filters']['statuses'] === SiteServiceHistoryFilterValidator::STATUSES, 'Los estados del catálogo deben publicarse completos.');
assertShvService($listado['available_filters']['sla_outcomes'] === SiteServiceHistoryFilterValidator::SLA_OUTCOMES, 'Los dictámenes SLA del catálogo deben publicarse completos.');
assertShvService(count($listado['available_filters']['machines']) === 1, 'El selector debe conservar las máquinas del repositorio.');
assertShvService($listado['pagination'] === ['page' => 2, 'per_page' => 5, 'total' => 341, 'total_pages' => 69], 'La paginación debe calcular el total real y sus páginas.');
assertShvService(count($listado['items']) === 1, 'El listado debe proyectar una fila por registro.');
assertShvService($listado['items'][0]['ticket_code'] === 'INC-2026-0341', 'La fila debe conservar el código de ticket.');
assertShvService($listado['items'][0]['technician_alias'] === 'Servicio Técnico Oficial · Operador #12', 'La fila debe publicar el alias enmascarado del operario.');
assertShvService($listado['items'][0]['sla_outcome'] === 'COMPLIANT', 'El dictamen SLA debe respetar el objetivo de 120 minutos.');
assertShvService(!array_key_exists('cancellation_reason', $listado['items'][0]), 'La fila jamás debe publicar cancellation_reason.');
assertShvService(!array_key_exists('parts', $listado['items'][0]), 'La fila del listado no debe publicar piezas ni costes.');
assertShvService($ctx['repository']->historyCalls[0]['filter'] === $filter, 'El servicio debe entregar el DTO validado, sin reconstruirlo.');
assertShvService(count($ctx['audit']->events) === 0, 'El listado histórico no debe escribir auditoría.');

$ctx = shvServiceMake();
$ctx['repository']->paginated = ['items' => [], 'total' => 0];
$vacio = $ctx['service']->listHistory(shvServiceLocation(), $filter);
assertShvService($vacio['pagination']['total'] === 0 && $vacio['pagination']['total_pages'] === 0, 'Un listado vacío debe publicar total 0 y 0 páginas.');

// ---------------------------------------------------------------------------
// 2. Resumen mensual sin auditoría
// ---------------------------------------------------------------------------

$ctx = shvServiceMake();
$ctx['repository']->monthlyRecords = [
    shvServiceRow(),
    shvServiceRow([
        'incident_id' => 342,
        'ticket_code' => 'INC-2026-0342',
        'status' => 'CLOSED',
        'resolved_at' => '2026-11-21 08:00:00',
        'created_at' => '2026-11-21 06:00:00',
        'sla_target_minutes' => 120,
        'technician_id' => 13,
        'assigned_technician_id' => 13,
        'service_sheet_signed' => false,
        'service_sheet_absent' => true,
    ]),
];
$ctx['repository']->monthlyCancelled = 2;

$resumen = $ctx['service']->getMonthlySlaSummary(shvServiceLocation(), '2026-11');
assertShvService($resumen['month'] === '2026-11', 'El resumen debe publicar el mes validado.');
assertShvService($resumen['month_label'] === 'Noviembre 2026', 'El resumen debe publicar la etiqueta legible del mes.');
assertShvService($resumen['location']['id'] === 7 && $resumen['location']['site_code'] === 'HOSP-01', 'El resumen debe identificar la sede autenticada.');
assertShvService($resumen['location']['sla_tier'] === 'STANDARD' && $resumen['location']['sla_tier_label'] === 'Estándar', 'El resumen debe publicar el perfil contractual de la sede.');
assertShvService(!array_key_exists('address', $resumen['location']), 'El resumen no necesita la dirección postal.');
assertShvService($resumen['summary']['resolved_total'] === 2, 'El resumen debe contar las resoluciones del mes.');
assertShvService($resumen['summary']['sla_compliant_count'] === 2, 'Ambas resoluciones cumplen su objetivo.');
assertShvService($resumen['summary']['cancelled_total'] === 2, 'Las cancelaciones deben publicarse fuera del denominador.');
assertShvService($resumen['summary']['signed_sheets_count'] === 1, 'Solo la hoja firmada cuenta en el denominador de albaranes.');
assertShvService($resumen['summary']['attested_absence_sheets_count'] === 1, 'La ausencia declarada debe contar como ausencia.');
assertShvService($ctx['repository']->monthlyCalls[0]['from_at']->format('Y-m-d H:i:s') === '2026-11-01 00:00:00', 'La ventana debe empezar el día 1 a las 00:00:00.');
assertShvService($ctx['repository']->monthlyCalls[0]['to_exclusive_at']->format('Y-m-d H:i:s') === '2026-12-01 00:00:00', 'La ventana debe cerrar de forma semiabierta el día 1 siguiente.');
assertShvService(count($ctx['audit']->events) === 0, 'El resumen mensual no debe escribir en audit_log (D4).');

$ctx = shvServiceMake();
$resumenVacio = $ctx['service']->getMonthlySlaSummary(shvServiceLocation(), '2026-02');
assertShvService($resumenVacio['summary']['resolved_total'] === 0, 'Un mes sin resoluciones debe publicar 0.');
assertShvService($resumenVacio['summary']['sla_compliance_pct'] === null, 'Sin denominador la tasa debe ser null.');
assertShvService($resumenVacio['summary']['avg_net_mttr_seconds'] === null, 'Sin denominador el MTTR debe ser null.');
assertShvService(count($ctx['audit']->events) === 0, 'Un resumen vacío tampoco escribe auditoría.');

// ---------------------------------------------------------------------------
// 3. Informe mensual A4 con VIEW_SITE_SLA_REPORT
// ---------------------------------------------------------------------------

$ctx = shvServiceMake();
$ctx['repository']->monthlyRecords = [shvServiceRow()];
$ctx['repository']->monthlyCancelled = 1;

$informe = $ctx['service']->getMonthlySlaReport(shvServiceLocation(), '2026-11');
assertShvService(preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/', $informe['generated_at']) === 1, 'El informe debe publicar generated_at con zona horaria.');
assertShvService($informe['month'] === '2026-11' && $informe['month_label'] === 'Noviembre 2026', 'El informe debe publicar mes y etiqueta.');
assertShvService($informe['location']['address'] === 'Carrer de Sant Quintí, 89, Barcelona', 'El informe A4 debe incluir la dirección de la sede.');
assertShvService($informe['summary']['resolved_total'] === 1, 'El informe debe incorporar el resumen del mes.');
assertShvService($informe['interventions_limit'] === SiteServiceHistoryCalculator::INTERVENTIONS_LIMIT, 'El informe debe publicar el techo de intervenciones.');
assertShvService($informe['interventions_total'] === 1 && $informe['interventions_truncated'] === false, 'El informe debe publicar el total y la marca de truncado.');
assertShvService(count($informe['interventions']) === 1, 'El informe debe publicar la tabla de intervenciones.');
assertShvService(count($informe['by_machine']) === 1, 'El informe debe publicar el desglose por máquina.');
assertShvService(count($ctx['audit']->events) === 1, 'El informe debe firmar exactamente un evento.');
$evento = $ctx['audit']->events[0];
assertShvService($evento->getEntityType() === AuditEvent::ENTITY_LOCATION, 'El evento del informe debe usar la entidad LOCATION.');
assertShvService($evento->getEntityId() === 7, 'El evento del informe debe apuntar a la sede autenticada.');
assertShvService($evento->getAction() === 'VIEW_SITE_SLA_REPORT', 'El evento del informe debe usar VIEW_SITE_SLA_REPORT.');
assertShvService($evento->getUserRole() === 'SITE_MANAGER', 'El actor del informe debe ser SITE_MANAGER.');
assertShvService($evento->getUserName() === 'Responsable de Sede · Hospital de la Santa Creu', 'El actor debe identificarse por la sede, sin PII.');
assertShvService($evento->getUserId() === null, 'El actor de sede no expone un identificador interno.');
assertShvService($evento->getMetadata()['month'] === '2026-11', 'Los metadatos del informe deben incluir el mes.');
assertShvService($evento->getMetadata()['channel'] === 'SITE_PORTAL', 'Los metadatos del informe deben declarar el canal SITE_PORTAL.');
assertShvService($evento->getMetadata()['interventions_total'] === 1, 'Los metadatos del informe deben incluir el total de intervenciones.');
$metaInforme = $evento->getMetadata();
assertShvService(($metaInforme['site_code'] ?? null) === $informe['location']['site_code'], 'Los metadatos del informe deben incluir el código de sede.');
assertShvService(($metaInforme['resolved_total'] ?? null) === $informe['summary']['resolved_total'], 'Los metadatos del informe deben congelar el total resuelto.');
assertShvService(array_key_exists('sla_compliance_pct', $metaInforme) && $metaInforme['sla_compliance_pct'] === $informe['summary']['sla_compliance_pct'], 'Los metadatos del informe deben congelar el cumplimiento SLA.');

try {
    $ctx['service']->getMonthlySlaReport(shvServiceLocation(), 'all');
    throw new RuntimeException('El informe no debe aceptar month=all.');
} catch (InvalidArgumentException $exception) {
    assertShvService(str_contains($exception->getMessage(), 'INVALID_FILTER_PARAMS'), 'El informe debe rechazar all con INVALID_FILTER_PARAMS.');
}
assertShvService(count($ctx['audit']->events) === 1, 'Un mes inválido no debe añadir eventos de auditoría.');

// ---------------------------------------------------------------------------
// 4. Albarán A4: lectura correcta y proyección
// ---------------------------------------------------------------------------

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext();

$albaran = $ctx['service']->getServiceSheet(shvServiceLocation(), 'INC-2026-0341');
assertShvService($albaran['ticket_code'] === 'INC-2026-0341', 'El albarán debe conservar el código de ticket.');
assertShvService($albaran['status'] === 'RESOLVED' && $albaran['current'] === true, 'La hoja vigente debe publicarse como actual.');
assertShvService($albaran['document']['technician'] === ['name' => 'Servicio Técnico Oficial · Operador #12'], 'El técnico debe proyectarse enmascarado y sin documento.');
assertShvService(count($albaran['document']['parts']) === 1, 'Las piezas deben proyectarse.');
assertShvService($albaran['document']['parts'][0] === ['name' => 'Palanca de devolución', 'quantity' => 1], 'Las piezas solo publican nombre y cantidad (Art. V.4).');
assertShvService(!array_key_exists('root_cause', $albaran['document']), 'El documento no debe publicar la causa raíz.');
assertShvService(!array_key_exists('internal_notes', $albaran['document']), 'El documento no debe publicar notas internas.');
assertShvService(!array_key_exists('costs', $albaran['document']), 'El documento no debe publicar costes.');
assertShvService(!array_key_exists('serial_number', $albaran['document']['machine']), 'La máquina no debe publicar su número de serie.');
assertShvService($albaran['document']['machine']['is_active'] === true, 'La máquina debe publicar su estado activo.');
assertShvService($albaran['sheet']['signer_document'] === '*****678A', 'El documento del firmante debe quedar enmascarado con 4 últimos caracteres.');
assertShvService($albaran['sheet']['png_base64'] === 'iVBORw0KGgo=', 'El trazo de la firma debe conservarse para el A4.');
assertShvService(count($albaran['history']) === 1, 'El histórico de hojas debe publicarse.');
assertShvService($albaran['history'][0]['id'] === 88 && $albaran['history'][0]['current'] === true, 'El histórico debe conservar la hoja vigente.');
assertShvService(count($ctx['audit']->events) === 1, 'La lectura del albarán debe firmar exactamente un evento.');
$evento = $ctx['audit']->events[0];
assertShvService($evento->getEntityType() === AuditEvent::ENTITY_TICKET, 'El evento del albarán debe usar la entidad TICKET.');
assertShvService($evento->getEntityId() === 341, 'El evento del albarán debe apuntar al expediente.');
assertShvService($evento->getAction() === 'VIEW_SERVICE_SHEET', 'El evento del albarán debe usar VIEW_SERVICE_SHEET.');
assertShvService($evento->getUserRole() === 'SITE_MANAGER', 'El actor del albarán debe ser SITE_MANAGER.');
assertShvService($evento->getMetadata()['ticket_code'] === 'INC-2026-0341', 'El evento debe registrar el código de ticket.');
assertShvService($evento->getMetadata()['sheet_id'] === 88, 'El evento debe registrar el identificador de la hoja.');
assertShvService($evento->getMetadata()['current'] === true, 'El evento debe registrar si la hoja es la vigente.');
assertShvService($evento->getMetadata()['channel'] === 'SITE_PORTAL', 'El evento debe declarar el canal SITE_PORTAL.');
assertShvService($ctx['repository']->sheetCalls[0] === ['identifier' => 'INC-2026-0341', 'sheet_id' => null], 'Sin sheet_id el servicio pide la hoja vigente.');

// ---------------------------------------------------------------------------
// 5. Reapertura con hoja previa (Q1) y hoja histórica concreta
// ---------------------------------------------------------------------------

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext([
    'status' => 'REOPENED',
    'sheet' => [
        'id' => 77,
        'recorded_at' => '2026-11-01 10:00:00',
        'resolved_at' => '2026-11-01 09:30:00',
        'current' => false,
        'signed' => true,
        'signer_name' => 'Ana Responsable',
        'signer_document' => '12345678A',
        'png_base64' => 'iVBORw0KGgo=',
        'absence_reason' => null,
    ],
]);
$reabierta = $ctx['service']->getServiceSheet(shvServiceLocation(), 'INC-2026-0341', 77);
assertShvService($reabierta['status'] === 'REOPENED', 'Una reapertura con hoja previa debe devolver 200 con su estado.');
assertShvService($reabierta['current'] === false, 'La hoja histórica debe publicarse como no vigente.');
assertShvService($ctx['audit']->events[0]->getMetadata()['sheet_id'] === 77, 'El evento debe registrar la hoja histórica solicitada.');
assertShvService($ctx['audit']->events[0]->getMetadata()['current'] === false, 'El evento debe registrar que la hoja no es la vigente.');
assertShvService($ctx['repository']->sheetCalls[0]['sheet_id'] === 77, 'El servicio debe propagar el sheet_id validado.');

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext([
    'status' => 'CLOSED',
    'sheet' => null,
    'history' => [],
    'has_previous_service_sheet' => false,
]);
$sinHoja = $ctx['service']->getServiceSheet(shvServiceLocation(), 'INC-2026-0341');
assertShvService($sinHoja['sheet'] === null && $sinHoja['history'] === [], 'Un cierre sin hoja registrada debe publicarse como ausencia, no como error.');
assertShvService($sinHoja['document']['parts'][0]['name'] === 'Palanca de devolución', 'Sin hoja congelada se proyecta el documento vivo.');

// ---------------------------------------------------------------------------
// 6. Rechazos del contrato: precedencia y cero auditoría
// ---------------------------------------------------------------------------

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = null;
shvServiceExpectSheetError($ctx['service'], 'INCIDENT_NOT_FOUND', 404);
assertShvService(count($ctx['audit']->events) === 0, 'Un expediente inexistente no debe firmar auditoría.');

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext(['location_id' => 99]);
shvServiceExpectSheetError($ctx['service'], 'SITE_MISMATCH', 403);
assertShvService(count($ctx['audit']->events) === 0, 'Una sede ajena no debe firmar auditoría.');

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext(['dispatch_level' => 'L1_RESTOCKER']);
shvServiceExpectSheetError($ctx['service'], 'SERVICE_SHEET_NOT_AVAILABLE_L1', 422);
assertShvService(count($ctx['audit']->events) === 0, 'Un expediente L1 no debe firmar auditoría.');

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext([
    'location_id' => 99,
    'dispatch_level' => 'L1_RESTOCKER',
]);
shvServiceExpectSheetError($ctx['service'], 'SITE_MISMATCH', 403);
assertShvService(count($ctx['audit']->events) === 0, 'La segregación de sede precede al rechazo L1.');

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext(['requested_sheet_found' => false]);
shvServiceExpectSheetError($ctx['service'], 'SERVICE_SHEET_NOT_FOUND', 404);
assertShvService(count($ctx['audit']->events) === 0, 'Una hoja ajena al expediente no debe firmar auditoría.');

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext([
    'status' => 'CANCELLED',
    'sheet' => null,
    'history' => [],
    'has_previous_service_sheet' => false,
]);
shvServiceExpectSheetError($ctx['service'], 'SERVICE_SHEET_NOT_AVAILABLE', 422);
assertShvService(count($ctx['audit']->events) === 0, 'Una cancelación no debe firmar auditoría.');

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext([
    'status' => 'CANCELLED',
    'sheet' => null,
]);
shvServiceExpectSheetError($ctx['service'], 'SERVICE_SHEET_NOT_AVAILABLE', 422);
assertShvService(count($ctx['audit']->events) === 0, 'Una cancelación con hojas previas tampoco es consultable.');

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext([
    'status' => 'IN_PROGRESS',
    'sheet' => null,
    'history' => [],
    'has_previous_service_sheet' => false,
]);
shvServiceExpectSheetError($ctx['service'], 'SERVICE_SHEET_NOT_AVAILABLE', 422);
assertShvService(count($ctx['audit']->events) === 0, 'Una incidencia activa sin hoja previa no debe firmar auditoría.');

$ctx = shvServiceMake();
$ctx['repository']->sheetContext = shvServiceContext([
    'status' => 'PENDING_REVIEW',
    'sheet' => null,
    'history' => [],
    'has_previous_service_sheet' => false,
]);
shvServiceExpectSheetError($ctx['service'], 'SERVICE_SHEET_NOT_AVAILABLE', 422);
assertShvService(count($ctx['audit']->events) === 0, 'Cualquier estado no finalizado sin hoja previa es no disponible.');

echo "\n✅ SiteServiceHistoryServiceTest · T-SHV-03: {$assertions} aserciones OK\n";
exit(0);
