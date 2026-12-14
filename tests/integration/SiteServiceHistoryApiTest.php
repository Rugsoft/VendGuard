<?php

declare(strict_types=1);

/**
 * SiteServiceHistoryApiTest · T-SHV-04
 *
 * Certifica la capa HTTP REST del Archivo Histórico de Actuaciones, SLA y
 * Albaranes A4 en el Portal de Sede (Módulo 43; `RF-01`–`RF-04`, `RF-06.1`,
 * `RNF-03`, `C2`, `C3`, `C5`, `Q1`, `QA-1`, `Art. V.4`).
 *
 * Bloques que cubre:
 *
 *   1. **Puerta de sede.** Los 4 endpoints exigen `SiteAuthMiddleware`:
 *      `401 UNAUTHORIZED` sin sesión y con JWT interno de `COORDINATOR`,
 *      `TECHNICIAN` y `RESTOCKER`.
 *   2. **Listado histórico.** `200` con filtros, catálogos, paginación real y
 *      filas proyectadas; `machine_id` ajena devuelve `200` vacío (`C2`) y los
 *      filtros inválidos `400 INVALID_FILTER_PARAMS`.
 *   3. **Resumen mensual.** `200` sin escritura en `audit_log` (`D4`);
 *      `month=all` y meses imposibles se rechazan con `400`.
 *   4. **Informe A4.** `200` con cabecera postal y tabla de intervenciones, y
 *      `VIEW_SITE_SLA_REPORT` real en `audit_log` con actor `SITE_MANAGER`.
 *   5. **Albarán A4.** `200` proyectado por lista blanca (solo `name` y
 *      `quantity`, firmante enmascarado), reapertura con hoja previa (`Q1`),
 *      `403 SITE_MISMATCH`, `404` doble, `422` completo y
 *      `400 INVALID_SHEET_ID`; cada lectura firma `VIEW_SERVICE_SHEET` y los
 *      rechazos no firman nada.
 *   6. **Tarjetas de máquina (`QA-1`).** `has_previous_service_sheet` viaja en
 *      `active_incident` sin piezas, documentos ni datos internos.
 *   7. **Fallo seguro.** Un error de persistencia devuelve `500` genérico sin
 *      `SQLSTATE`, consulta ni ruta del servidor.
 *
 * CATEGORÍA: `new_engine` (`PostgreSQL real`). El escenario purga y resiembra la
 * base de certificación, inserta su propio parque y no aplica DDL.
 *
 * Dogma Vanilla: PHP 8.2+ puro, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

const VENDGUARD_TEST_CATEGORY = 'new_engine';

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SeedRunner.php';

use VendGuard\Application\DTO\SiteServiceHistoryFilterDto;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\SiteServiceHistoryService;
use VendGuard\Core\Domain\Model\Location;
use VendGuard\Core\Domain\Repository\SiteServiceHistoryRepositoryInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\SeedRunner;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Application\Service\AuthService;
use VendGuard\Presentation\Controller\SiteServiceHistoryController;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Routing\AppRouter;

echo "======================================================================\n";
echo " VENDGUARD · T-SHV-04 · API del histórico de sede, SLA A4 y albaranes\n";
echo " Categoría: new_engine (PostgreSQL real)\n";
echo "======================================================================\n\n";

$pdo = ConnectionFactory::getConnection();

TestDataCleaner::purge($pdo);
// Las tablas maestras sobreviven a la purga: se retiran solo los expedientes
// propios de esta suite para que una corrida interrumpida no deje residuo.
TestDataCleaner::purgeIncidentsMatchingTicket($pdo, 'INC-SHV-%');
(new SeedRunner($pdo))->seedAll();

$failures = 0;
$assertions = 0;

$assert = function (string $caseTitle, bool $condition, string $message = '') use (&$failures, &$assertions): void {
    $assertions++;
    if ($condition) {
        echo "  [OK]   {$caseTitle}\n";
    } else {
        echo "  [FALLO] {$caseTitle}\n";
        if ($message !== '') {
            echo "          Motivo: {$message}\n";
        }
        $failures++;
    }
};

$insertId = static function (PDO $pdo, string $sql, array $params): int {
    $statement = $pdo->prepare($sql . ' RETURNING id');
    $statement->execute($params);
    $id = (int)$statement->fetchColumn();
    $statement->closeCursor();

    return $id;
};

$insertMachine = static function (
    PDO $pdo,
    callable $insertId,
    int $locationId,
    string $code,
    string $model,
    string $type
): int {
    // El código de máquina es único en todo el parque y la purga no borra las
    // maestras: una corrida anterior puede haberlas dejado ya creadas.
    $existing = $pdo->prepare('SELECT id FROM machines WHERE code = :code LIMIT 1');
    $existing->execute([':code' => $code]);
    $id = $existing->fetchColumn();
    if ($id !== false && $id !== null) {
        return (int)$id;
    }

    return $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing) VALUES (?, ?, ?, ?, ?)',
        [$locationId, $code, $model, $type, 'Planta baja']
    );
};

$locationRepo = new PdoLocationRepository($pdo);
$locationNorth = $locationRepo->findBySiteCode('SEDE-BCN-01');
$locationSouth = $locationRepo->findBySiteCode('SEDE-BCN-02');

$assert('0.1 Las dos sedes semilla existen', $locationNorth !== null && $locationSouth !== null);
if ($locationNorth === null || $locationSouth === null) {
    exit(1);
}

$userRepo = new PdoUserRepository($pdo);
$coordinator = $userRepo->findByEmail('coordinacion@vendguard.internal');
$technician = $userRepo->findByEmail('jordi.ruta@vendguard.internal');
$restocker = $userRepo->findByEmail('lucia.repostaje@vendguard.internal');
$assert(
    '0.2 Los tres actores internos semilla existen',
    $coordinator !== null && $technician !== null && $restocker !== null
);
if ($coordinator === null || $technician === null || $restocker === null) {
    exit(1);
}

$authService = new AuthService($locationRepo, $userRepo);
$siteToken = $authService->generateSiteToken($locationNorth);
$southToken = $authService->generateSiteToken($locationSouth);
$coordToken = $authService->generateInternalToken($coordinator);
$techToken = $authService->generateInternalToken($technician);
$restockerToken = $authService->generateInternalToken($restocker);

$machineA1 = $insertMachine($pdo, $insertId, $locationNorth->getId(), 'SHV-A1', 'VendMax 500', 'SNACKS');
$machineA2 = $insertMachine($pdo, $insertId, $locationNorth->getId(), 'SHV-A2', 'VendMax 500', 'SNACKS');
$machineA3 = $insertMachine($pdo, $insertId, $locationNorth->getId(), 'SHV-A3', 'VendMax 500', 'SNACKS');
$machineA4 = $insertMachine($pdo, $insertId, $locationNorth->getId(), 'SHV-A4', 'VendMax 500', 'SNACKS');
$machineA5 = $insertMachine($pdo, $insertId, $locationNorth->getId(), 'SHV-A5', 'VendMax 500', 'SNACKS');
$machineSouth = $insertMachine($pdo, $insertId, $locationSouth->getId(), 'SHV-S1', 'VendMax 500', 'SNACKS');

$diagnosis = 'Diagnóstico de certificación con longitud reglamentaria suficiente.';
$action = 'Solución aplicada de certificación con longitud suficiente.';

$incident = static function (string $ticket, int $locationId, int $machineId, array $overrides) use ($pdo, $diagnosis, $action): array {
    return PostgresFixtureBuilder::insertIncident(
        $pdo,
        $ticket,
        $locationId,
        $machineId,
        $overrides + [
            'resolution_diagnosis' => $diagnosis,
            'resolution_action' => $action,
            'assigned_technician_id' => null,
        ]
    );
};

// Resuelta dentro de la garantía de 48 h con su hoja vigente: no es una
// reapertura, así que la tarjeta no debe ofrecer «Albarán anterior» (QA-1).
$warrantyResolvedAt = (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))
    ->modify('-1 hour')
    ->format('Y-m-d H:i:sP');
$warrantyCreatedAt = (new DateTimeImmutable($warrantyResolvedAt))
    ->modify('-2 hours')
    ->format('Y-m-d H:i:sP');

$incidentA1 = $incident('INC-SHV-A1', $locationNorth->getId(), $machineA1, [
    'status' => 'RESOLVED',
    'category' => 'PAYMENT_SYSTEM',
    'urgency' => 'MEDIUM',
    'dispatch_level' => 'L2_SAT',
    'sla_tier_snapshot' => 'STANDARD',
    'sla_target_minutes' => 240,
    'created_at' => $warrantyCreatedAt,
    'resolved_at' => $warrantyResolvedAt,
    'assigned_technician_id' => $technician->getId(),
]);

$incidentA2 = $incident('INC-SHV-A2', $locationNorth->getId(), $machineA2, [
    'status' => 'RESOLVED',
    'category' => 'PRODUCT_JAM',
    'urgency' => 'LOW',
    'dispatch_level' => 'L1_RESTOCKER',
    'level1_issue_type' => 'MINOR_SPIRAL_JAM',
    'sla_tier_snapshot' => 'STANDARD',
    'sla_target_minutes' => 240,
    'created_at' => '2026-12-06 09:00:00+01',
    'resolved_at' => '2026-12-06 10:00:00+01',
]);

$incidentA3 = $incident('INC-SHV-A3', $locationNorth->getId(), $machineA3, [
    'status' => 'CANCELLED',
    'category' => 'OTHER',
    'urgency' => 'LOW',
    'dispatch_level' => 'L2_SAT',
    'created_at' => '2026-12-07 09:00:00+01',
    'cancelled_at' => '2026-12-07 12:00:00+01',
    'cancellation_reason' => 'Motivo interno de coordinación que jamás debe salir hacia la sede.',
]);

$incidentA4 = $incident('INC-SHV-A4', $locationNorth->getId(), $machineA4, [
    'status' => 'REOPENED',
    'category' => 'PAYMENT_SYSTEM',
    'urgency' => 'MEDIUM',
    'dispatch_level' => 'L2_SAT',
    'created_at' => '2026-11-20 08:00:00+01',
    'reopened_at' => '2026-12-08 09:00:00+01',
    'assigned_technician_id' => $technician->getId(),
]);

$incidentA5 = $incident('INC-SHV-A5', $locationNorth->getId(), $machineA5, [
    'status' => 'IN_PROGRESS',
    'category' => 'PAYMENT_SYSTEM',
    'urgency' => 'MEDIUM',
    'dispatch_level' => 'L2_SAT',
    'created_at' => '2026-12-12 09:00:00+01',
    'assigned_technician_id' => $technician->getId(),
]);

$incidentSouth = $incident('INC-SHV-S1', $locationSouth->getId(), $machineSouth, [
    'status' => 'RESOLVED',
    'category' => 'PAYMENT_SYSTEM',
    'urgency' => 'MEDIUM',
    'dispatch_level' => 'L2_SAT',
    'sla_tier_snapshot' => 'STANDARD',
    'sla_target_minutes' => 240,
    'created_at' => '2026-12-05 09:00:00+01',
    'resolved_at' => '2026-12-05 10:00:00+01',
    'assigned_technician_id' => $technician->getId(),
]);

$pngHex = '89504e470d0a1a0a' . str_repeat('00', 100);

$signedDocument = static function (string $ticket, string $resolvedAt, string $machineCode): string {
    return (string)json_encode([
        'version' => 1,
        'ticket_code' => $ticket,
        'resolved_at' => $resolvedAt,
        'location' => ['name' => 'Hospital del Mar - Edificio Central', 'address' => 'Passeig Marítim 25, Barcelona'],
        'machine' => ['code' => $machineCode, 'model' => 'VendMax 500'],
        'technician' => ['name' => 'Jordi Técnico Ruta BCN'],
        'diagnosis' => 'Diagnóstico congelado de certificación.',
        'action' => 'Solución congelada de certificación.',
        'parts' => [
            ['name' => 'Monedero MFT', 'quantity' => 1, 'unit_cost_eur' => 35.5, 'internal_code' => 'SP-99'],
        ],
        'root_cause' => 'RC-INTERNA',
        'internal_notes' => 'No publicar en el portal.',
        'costs' => ['total' => 35.5],
    ], JSON_UNESCAPED_UNICODE);
};

$insertSignedSheet = static function (
    int $incidentId,
    string $ticket,
    string $resolvedAt,
    string $machineCode
) use ($pdo, $insertId, $technician, $pngHex, $signedDocument): int {
    return $insertId(
        $pdo,
        'INSERT INTO incident_service_sheets
            (incident_id, technician_id, signer_name, signer_document, signature_png,
             resolution_at, signed_document, recorded_at)
         VALUES (?, ?, ?, ?, decode(?, \'hex\'), ?, ?, ?)',
        [
            $incidentId,
            $technician->getId(),
            'Ana Ruiz',
            '12345678A',
            $pngHex,
            $resolvedAt,
            $signedDocument($ticket, $resolvedAt, $machineCode),
            $resolvedAt,
        ]
    );
};

$sheetA1 = $insertSignedSheet((int)$incidentA1['id'], 'INC-SHV-A1', $warrantyResolvedAt, 'SHV-A1');
$sheetA4 = $insertSignedSheet((int)$incidentA4['id'], 'INC-SHV-A4', '2026-11-20 10:00:00+01', 'SHV-A4');

$router = AppRouter::create();

$json = static function ($response): array {
    $decoded = json_decode($response->getBody(), true);

    return is_array($decoded) ? $decoded : [];
};

$siteGet = static function (string $path, string $token) use ($router): array {
    // `Request` recibe la query ya separada del path: se parsea aquí para que
    // cada caso declare sus parámetros como lo haría el cliente HTTP real.
    $query = [];
    $queryString = parse_url($path, PHP_URL_QUERY);
    if (is_string($queryString) && $queryString !== '') {
        parse_str($queryString, $query);
    }

    $request = new Request('GET', $path, $query, [], ['Authorization' => 'Bearer ' . $token]);

    return [$router->dispatch($request), $request];
};

$auditRows = static function (PDO $pdo, string $action): array {
    $statement = $pdo->prepare(
        'SELECT entity_type, entity_id, action, user_id, user_role, user_name, metadata
           FROM audit_log
          WHERE action = :action
          ORDER BY id DESC'
    );
    $statement->execute([':action' => $action]);

    return $statement->fetchAll();
};

// ---------------------------------------------------------------------------
// 1. Puerta de sede: 401 sin sesión y con JWT interno
// ---------------------------------------------------------------------------

$routes = [
    '/api/site/service-history?month=2026-12',
    '/api/site/service-history/sla-summary?month=2026-12',
    '/api/site/service-history/sla-report?month=2026-12',
    '/api/site/incidents/INC-SHV-A1/service-sheet',
];

foreach ($routes as $route) {
    $anonymous = $router->dispatch(new Request('GET', $route));
    $assert("1.1 {$route} sin sesión => 401", $anonymous->getStatusCode() === 401, (string)$anonymous->getStatusCode());
    $assert('1.2 El error es UNAUTHORIZED', ($json($anonymous)['error']['code'] ?? '') === 'UNAUTHORIZED');
}

foreach (['COORDINATOR' => $coordToken, 'TECHNICIAN' => $techToken, 'RESTOCKER' => $restockerToken] as $role => $token) {
    [$response] = $siteGet('/api/site/service-history?month=2026-12', $token);
    $assert("1.3 El JWT de {$role} no abre el portal de sede (401)", $response->getStatusCode() === 401);
}

// ---------------------------------------------------------------------------
// 2. Listado histórico
// ---------------------------------------------------------------------------

[$response, $request] = $siteGet('/api/site/service-history?month=2026-12&per_page=50&page=1', $siteToken);
$body = $json($response);
$data = $body['data'] ?? [];
$assert('2.1 El listado responde 200', $response->getStatusCode() === 200, (string)$response->getStatusCode());
$assert('2.2 Publica filtros, catálogos, paginación e items', isset($data['filters'], $data['available_filters'], $data['pagination'], $data['items']));
$assert('2.3 El mes validado viaja en filters', ($data['filters']['month'] ?? '') === '2026-12');
$assert('2.4 El catálogo publica estados y dictámenes', ($data['available_filters']['statuses'] ?? []) === ['RESOLVED', 'CLOSED', 'CANCELLED']);
$assert('2.5 La máquina de la sede viaja en el selector', in_array('SHV-A1', array_column($data['available_filters']['machines'] ?? [], 'code'), true));
$assert('2.6 La paginación publica página y total real', ($data['pagination']['page'] ?? 0) === 1 && ($data['pagination']['per_page'] ?? 0) === 50 && ($data['pagination']['total'] ?? 0) >= 3);
$tickets = array_column($data['items'] ?? [], 'ticket_code');
$assert('2.7 El listado incluye la resolución del mes', in_array('INC-SHV-A1', $tickets, true), implode(',', $tickets));
$byTicket = array_column($data['items'] ?? [], null, 'ticket_code');
$fila = $byTicket['INC-SHV-A1'] ?? [];
$assert('2.8 La fila publica alias enmascarado', ($fila['technician_alias'] ?? '') === 'Servicio Técnico Oficial · Operador #' . sprintf('%02d', $technician->getId()));
$assert('2.9 La fila no publica cancellation_reason', !array_key_exists('cancellation_reason', $fila));
$assert('2.10 La fila no publica piezas ni costes', !array_key_exists('parts', $fila) && !str_contains($response->getBody(), 'unit_cost'));
$assert('2.11 La respuesta no contiene el documento del firmante', !str_contains($response->getBody(), '12345678A'));

[$response] = $siteGet('/api/site/service-history?month=2026-12&machine_id=' . $machineSouth, $siteToken);
$foreign = $json($response)['data'] ?? [];
$assert('2.12 Una machine_id de otra sede devuelve 200 vacío (C2)', $response->getStatusCode() === 200 && ($foreign['pagination']['total'] ?? -1) === 0 && ($foreign['items'] ?? []) === []);

[$response] = $siteGet('/api/site/service-history?month=2026-13', $siteToken);
$assert('2.13 Un mes imposible devuelve 400', $response->getStatusCode() === 400);
$assert('2.14 El código es INVALID_FILTER_PARAMS', ($json($response)['error']['code'] ?? '') === 'INVALID_FILTER_PARAMS');
[$response] = $siteGet('/api/site/service-history?month=2026-12&per_page=999', $siteToken);
$assert('2.15 Un per_page fuera de rango devuelve 400', $response->getStatusCode() === 400);
[$response] = $siteGet('/api/site/service-history?month=2026-12&status=OPEN', $siteToken);
$assert('2.16 Un estado fuera del catálogo devuelve 400', $response->getStatusCode() === 400);

// ---------------------------------------------------------------------------
// 3. Resumen mensual sin auditoría
// ---------------------------------------------------------------------------

$reportRowsBefore = $auditRows($pdo, 'VIEW_SITE_SLA_REPORT');

[$response] = $siteGet('/api/site/service-history/sla-summary?month=2026-12', $siteToken);
$summary = $json($response)['data'] ?? [];
$assert('3.1 El resumen responde 200', $response->getStatusCode() === 200, (string)$response->getStatusCode());
$assert('3.2 Publica la cabecera de la sede', ($summary['location']['site_code'] ?? '') === 'SEDE-BCN-01' && ($summary['location']['sla_tier_label'] ?? '') !== '');
$assert('3.3 Cuenta las dos resoluciones de la sede, L1 y L2 (Q3)', ($summary['summary']['resolved_total'] ?? 0) === 2, json_encode($summary['summary'] ?? []));
$assert('3.3b Solo la resolución SAT cuenta para albaranes', ($summary['summary']['sat_resolved_total'] ?? 0) === 1);
$assert('3.4 La cancelación queda fuera del denominador', ($summary['summary']['cancelled_total'] ?? 0) === 1);
$assert('3.5 El resumen no escribe en audit_log (D4)', count($auditRows($pdo, 'VIEW_SITE_SLA_REPORT')) === count($reportRowsBefore));

[$response] = $siteGet('/api/site/service-history/sla-summary?month=all', $siteToken);
$assert('3.6 month=all se rechaza en el resumen (400)', $response->getStatusCode() === 400);
$assert('3.7 El código es INVALID_FILTER_PARAMS', ($json($response)['error']['code'] ?? '') === 'INVALID_FILTER_PARAMS');

$currentMonth = (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m');
[$response] = $siteGet('/api/site/service-history/sla-summary', $siteToken);
$assert(
    '3.8 Sin month el resumen toma el mes actual (C1)',
    $response->getStatusCode() === 200 && ($json($response)['data']['month'] ?? '') === $currentMonth
);
[$response] = $siteGet('/api/site/service-history/sla-report', $siteToken);
$assert(
    '3.9 Sin month el informe toma el mes actual (C1)',
    $response->getStatusCode() === 200 && ($json($response)['data']['month'] ?? '') === $currentMonth
);

// ---------------------------------------------------------------------------
// 4. Informe A4 con VIEW_SITE_SLA_REPORT
// ---------------------------------------------------------------------------

$reportEventsBefore = $auditRows($pdo, 'VIEW_SITE_SLA_REPORT');
[$response] = $siteGet('/api/site/service-history/sla-report?month=2026-12', $siteToken);
$report = $json($response)['data'] ?? [];
$assert('4.1 El informe responde 200', $response->getStatusCode() === 200, (string)$response->getStatusCode());
$assert('4.2 Publica la dirección de la sede', ($report['location']['address'] ?? '') === 'Passeig Marítim 25, Barcelona');
$assert('4.3 Publica el desglose por máquina', count($report['by_machine'] ?? []) >= 1);
$assert('4.4 Publica la tabla de intervenciones', ($report['interventions_total'] ?? 0) === 2 && count($report['interventions'] ?? []) === 2);
$assert(
    '4.4b Las intervenciones publican la actividad efectiva que consume el A4',
    isset($report['interventions'][0]['effective_activity_at'])
        && is_string($report['interventions'][0]['effective_activity_at'])
        && trim($report['interventions'][0]['effective_activity_at']) !== ''
);
$assert('4.5 El techo de intervenciones es 200', ($report['interventions_limit'] ?? 0) === 200);
$assert('4.6 generated_at viaja con zona horaria', preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/', (string)($report['generated_at'] ?? '')) === 1);
$reportEvents = $auditRows($pdo, 'VIEW_SITE_SLA_REPORT');
$assert('4.7 El informe firma un único evento', count($reportEvents) === count($reportEventsBefore) + 1);
$event = $reportEvents[0] ?? [];
$metadata = isset($event['metadata']) ? json_decode((string)$event['metadata'], true) : [];
$assert('4.8 El evento usa LOCATION y la sede autenticada', ($event['entity_type'] ?? '') === 'LOCATION' && (int)($event['entity_id'] ?? 0) === $locationNorth->getId());
$assert('4.9 El actor es SITE_MANAGER sin identificador interno', ($event['user_role'] ?? '') === 'SITE_MANAGER' && $event['user_id'] === null);
$assert('4.10 El nombre del actor identifica la sede', ($event['user_name'] ?? '') === 'Responsable de Sede · ' . $locationNorth->getName());
$assert('4.11 Los metadatos declaran mes y canal', ($metadata['month'] ?? '') === '2026-12' && ($metadata['channel'] ?? '') === 'SITE_PORTAL');
$assert(
    '4.12 Los metadatos completan sede y KPIs del mes (EARS 04.1.2)',
    ($metadata['site_code'] ?? '') === 'SEDE-BCN-01'
        && ($metadata['resolved_total'] ?? null) == ($report['summary']['resolved_total'] ?? null)
        && array_key_exists('sla_compliance_pct', $metadata)
        && ($metadata['sla_compliance_pct'] ?? null) == ($report['summary']['sla_compliance_pct'] ?? null)
);

// ---------------------------------------------------------------------------
// 5. Albarán A4: lectura correcta, proyección y auditoría
// ---------------------------------------------------------------------------

[$response] = $siteGet('/api/site/incidents/INC-SHV-A1/service-sheet', $siteToken);
$sheet = $json($response)['data'] ?? [];
$assert('5.1 El albarán responde 200', $response->getStatusCode() === 200, (string)$response->getStatusCode());
$assert('5.2 Conserva el código de ticket', ($sheet['ticket_code'] ?? '') === 'INC-SHV-A1');
$assert('5.3 La hoja vigente viaja como actual', ($sheet['current'] ?? false) === true);
$assert('5.4 El técnico viaja enmascarado', ($sheet['document']['technician']['name'] ?? '') === 'Servicio Técnico Oficial · Operador #' . sprintf('%02d', $technician->getId()));
$assert('5.5 Las piezas solo publican nombre y cantidad', ($sheet['document']['parts'] ?? []) === [['name' => 'Monedero MFT', 'quantity' => 1]]);
$assert('5.6 No se publican causa raíz, notas ni costes', !array_key_exists('root_cause', $sheet['document'] ?? []) && !array_key_exists('internal_notes', $sheet['document'] ?? []) && !array_key_exists('costs', $sheet['document'] ?? []));
$assert('5.7 El documento del firmante queda enmascarado', ($sheet['sheet']['signer_document'] ?? '') === '*****678A');
$assert('5.8 El nombre del firmante se conserva', ($sheet['sheet']['signer_name'] ?? '') === 'Ana Ruiz');
$assert('5.9 El trazo de la firma se conserva para el A4', ($sheet['sheet']['png_base64'] ?? '') !== '');
$assert('5.10 El histórico de visitas se publica', count($sheet['history'] ?? []) === 1 && ($sheet['history'][0]['id'] ?? 0) === $sheetA1);
$assert('5.11 La respuesta no contiene la consulta ni el documento completo', !str_contains($response->getBody(), 'unit_cost') && !str_contains($response->getBody(), 'SP-99'));

$sheetEvents = $auditRows($pdo, 'VIEW_SERVICE_SHEET');
$sheetEvent = array_values(array_filter($sheetEvents, static fn (array $row): bool => (int)$row['entity_id'] === (int)$incidentA1['id']))[0] ?? [];
$sheetMetadata = isset($sheetEvent['metadata']) ? json_decode((string)$sheetEvent['metadata'], true) : [];
$assert('5.12 La lectura firma VIEW_SERVICE_SHEET sobre TICKET', ($sheetEvent['entity_type'] ?? '') === 'TICKET');
$assert('5.13 El actor del albarán es SITE_MANAGER', ($sheetEvent['user_role'] ?? '') === 'SITE_MANAGER');
$assert('5.14 Los metadatos registran hoja, vigencia y canal', ($sheetMetadata['ticket_code'] ?? '') === 'INC-SHV-A1' && ($sheetMetadata['sheet_id'] ?? 0) === $sheetA1 && ($sheetMetadata['current'] ?? false) === true && ($sheetMetadata['channel'] ?? '') === 'SITE_PORTAL');
$assert(
    '5.14b Una lectura del albarán escribe un único evento',
    count(array_filter($sheetEvents, static fn (array $row): bool => (int)$row['entity_id'] === (int)$incidentA1['id'])) === 1
);

[$response] = $siteGet('/api/site/incidents/INC-SHV-A4/service-sheet?sheet_id=' . $sheetA4, $siteToken);
$reopened = $json($response)['data'] ?? [];
$assert('5.15 Una reapertura con hoja previa responde 200 (Q1)', $response->getStatusCode() === 200, (string)$response->getStatusCode());
$assert('5.16 La hoja histórica se publica como no vigente', ($reopened['current'] ?? true) === false);
$assert('5.17 El estado vivo de la reapertura se conserva', ($reopened['status'] ?? '') === 'REOPENED');

// ---------------------------------------------------------------------------
// 6. Rechazos del contrato del albarán
// ---------------------------------------------------------------------------

[$response] = $siteGet('/api/site/incidents/INC-SHV-S1/service-sheet', $siteToken);
$assert('6.1 Un expediente de otra sede devuelve 403', $response->getStatusCode() === 403);
$assert('6.2 El código es SITE_MISMATCH', ($json($response)['error']['code'] ?? '') === 'SITE_MISMATCH');
[$response] = $siteGet('/api/site/incidents/INC-SHV-S1/service-sheet', $southToken);
$assert('6.3 La sede propietaria sí puede leerlo', $response->getStatusCode() === 200);

$sheetEventsBefore = count($auditRows($pdo, 'VIEW_SERVICE_SHEET'));

[$response] = $siteGet('/api/site/incidents/INC-NOPE-9999/service-sheet', $siteToken);
$assert('6.4 Un expediente inexistente devuelve 404', $response->getStatusCode() === 404);
$assert('6.5 El código es INCIDENT_NOT_FOUND', ($json($response)['error']['code'] ?? '') === 'INCIDENT_NOT_FOUND');

[$response] = $siteGet('/api/site/incidents/INC-SHV-A2/service-sheet', $siteToken);
$assert('6.6 Un expediente L1 devuelve 422', $response->getStatusCode() === 422);
$assert('6.7 El código es SERVICE_SHEET_NOT_AVAILABLE_L1', ($json($response)['error']['code'] ?? '') === 'SERVICE_SHEET_NOT_AVAILABLE_L1');

[$response] = $siteGet('/api/site/incidents/INC-SHV-A3/service-sheet', $siteToken);
$assert('6.8 Una cancelación devuelve 422', $response->getStatusCode() === 422);
$assert('6.9 El código es SERVICE_SHEET_NOT_AVAILABLE', ($json($response)['error']['code'] ?? '') === 'SERVICE_SHEET_NOT_AVAILABLE');

[$response] = $siteGet('/api/site/incidents/INC-SHV-A5/service-sheet', $siteToken);
$assert('6.10 Una incidencia activa sin hoja previa devuelve 422', $response->getStatusCode() === 422);

[$response] = $siteGet('/api/site/incidents/INC-SHV-A1/service-sheet?sheet_id=999999', $siteToken);
$assert('6.11 Una hoja de otro expediente devuelve 404', $response->getStatusCode() === 404);
$assert('6.12 El código es SERVICE_SHEET_NOT_FOUND', ($json($response)['error']['code'] ?? '') === 'SERVICE_SHEET_NOT_FOUND');

[$response] = $siteGet('/api/site/incidents/INC-SHV-A1/service-sheet?sheet_id=abc', $siteToken);
$assert('6.13 Un sheet_id inválido devuelve 400', $response->getStatusCode() === 400);
$assert('6.14 El código es INVALID_SHEET_ID', ($json($response)['error']['code'] ?? '') === 'INVALID_SHEET_ID');

$assert('6.15 Ningún rechazo firma auditoría', count($auditRows($pdo, 'VIEW_SERVICE_SHEET')) === $sheetEventsBefore);

// ---------------------------------------------------------------------------
// 7. Tarjetas de máquina: puerta QA-1
// ---------------------------------------------------------------------------

[$response] = $siteGet('/api/locations/SEDE-BCN-01/machines', $siteToken);
$machineBody = $json($response);
$machines = $machineBody['data'] ?? [];
$byCode = array_column($machines, null, 'code');
$assert('7.1 El parque responde 200', $response->getStatusCode() === 200);
$assert('7.2 La reapertura anuncia albarán anterior', ($byCode['SHV-A4']['active_incident']['has_previous_service_sheet'] ?? null) === true);
$assert('7.3 La incidencia viva sin hoja previa lo niega', ($byCode['SHV-A5']['active_incident']['has_previous_service_sheet'] ?? null) === false);
$assert(
    '7.3b Una resuelta en garantía con hoja vigente no es una reapertura (QA-1)',
    ($byCode['SHV-A1']['active_incident']['has_previous_service_sheet'] ?? null) === false
);
$assert('7.4 La tarjeta no publica piezas ni documentos', !str_contains($response->getBody(), 'Monedero MFT') && !str_contains($response->getBody(), '12345678A'));
$assert('7.5 La tarjeta no publica datos internos del expediente', !str_contains($response->getBody(), 'cancellation_reason') && !str_contains($response->getBody(), 'unit_cost'));

// ---------------------------------------------------------------------------
// 8. Fallo seguro: 500 genérico sin SQL
// ---------------------------------------------------------------------------

$throwingRepository = new class implements SiteServiceHistoryRepositoryInterface {
    public function fetchPaginatedHistory(int $locationId, SiteServiceHistoryFilterDto $filter): array
    {
        throw new RuntimeException('SQLSTATE[HY093]: Invalid parameter number: SELECT * FROM incidents WHERE location_id = 7');
    }

    public function fetchMonthlyResolvedRecords(int $locationId, DateTimeImmutable $fromAt, DateTimeImmutable $toExclusiveAt): array
    {
        throw new RuntimeException('SQLSTATE[HY093]: SELECT * FROM incidents');
    }

    public function countMonthlyCancelled(int $locationId, DateTimeImmutable $fromAt, DateTimeImmutable $toExclusiveAt): int
    {
        throw new RuntimeException('SQLSTATE[HY093]: SELECT * FROM incidents');
    }

    public function fetchAvailableFilters(int $locationId, DateTimeImmutable $now): array
    {
        throw new RuntimeException('SQLSTATE[HY093]: SELECT * FROM incidents');
    }

    public function findServiceSheetContext(string $identifier, ?int $sheetId = null): ?array
    {
        throw new RuntimeException('SQLSTATE[HY093]: SELECT * FROM incidents');
    }

    public function findIncidentIdsWithPreviousSheets(array $incidentIds): array
    {
        throw new RuntimeException('SQLSTATE[HY093]: SELECT * FROM incidents');
    }
};

$failingController = new SiteServiceHistoryController(
    new SiteServiceHistoryService($throwingRepository, new AuditLogger(new PdoAuditLogRepository($pdo))),
    $locationRepo
);
$failingRequest = new Request('GET', '/api/site/service-history', ['month' => '2026-12']);
$failingRequest->setAttribute('authenticated_location', $locationNorth);
$failingResponse = $failingController->getHistory($failingRequest);
$failingBody = $failingResponse->getBody();
$assert('8.1 El fallo de persistencia devuelve 500', $failingResponse->getStatusCode() === 500);
$assert('8.2 El cuerpo usa el código genérico', ($json($failingResponse)['error']['code'] ?? '') === 'INTERNAL_SERVER_ERROR');
$assert('8.3 La respuesta no filtra SQLSTATE ni la consulta', !str_contains($failingBody, 'SQLSTATE') && !str_contains($failingBody, 'SELECT') && !str_contains($failingBody, 'incidents'));

// ---------------------------------------------------------------------------
// 9. Cero DDL
// ---------------------------------------------------------------------------

$tables = (int)$pdo->query(
    "SELECT COUNT(*) FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        AND table_name <> 'schema_migrations'"
)->fetchColumn();
$assert('9.1 El esquema canónico conserva 61 tablas', $tables === 61, 'contadas ' . $tables);

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions}\n";
if ($failures === 0) {
    echo " RESULTADO: 100% EN VERDE\n";
} else {
    echo " RESULTADO: {$failures} FALLO(S) DETECTADO(S)\n";
}
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
