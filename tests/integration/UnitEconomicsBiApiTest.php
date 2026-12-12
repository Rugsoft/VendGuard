<?php

declare(strict_types=1);

/**
 * UnitEconomicsBiApiTest · T-UEB-04
 *
 * Certifica la capa HTTP de la Cuenta de Explotación y Rentabilidad Real por
 * Máquina y Sede (Módulo 42; `RF-01.2`, `RF-06.1`, `RF-06.2`, `RNF-03`, `C5`,
 * `Q6`, Art. V.4).
 *
 * Contrato que cubre:
 *
 *   1. **RBAC (Art. V.4).** Sin sesión, ambos endpoints responden `401`; con
 *      rol `TECHNICIAN` o `RESTOCKER`, `403`. La puerta la impone
 *      `InternalAuthMiddleware(COORDINATOR)`. El responsable de ubicación no
 *      tiene `UserRole` interno: su credencial es un `site_token_`, y el
 *      middleware interno la rechaza con `401 UNAUTHORIZED` antes del
 *      controlador. La Spec 42 v1.3 documenta este `401` para el canal de
 *      sede: `LOCATION_RESPONSIBLE` no es un rol interno y su `site_token_` no
 *      atraviesa `InternalAuthMiddleware`.
 *   2. **Validación fail-fast (`C5`).** Par de fechas incompleto, orden
 *      invertido, fecha civil imposible, identificadores no positivos y valores
 *      fuera de las listas blancas producen `400 INVALID_FILTER_PARAMS`, también
 *      en la descarga.
 *   3. **Informe (`RF-01.2`).** `200` con los ocho bloques del contrato, los
 *      filtros normalizados y los catálogos estables.
 *   4. **Intersección vacía (`Q6`).** IDs positivos inexistentes o un cruce
 *      zona/sede incompatible responden `200 OK` vacío, no `404` ni `400`.
 *   5. **CSV (`RF-06.2`).** `200`, `text/csv`, nombre
 *      `vendguard_unit_economics_bi_{from}_{to}.csv`, BOM UTF-8, cinco secciones
 *      y aviso de confidencialidad.
 *   6. **Auditoría (`QA-2`, Art. III.3).** `EXPORT_UNIT_ECONOMICS_BI_CSV` bajo
 *      `ENTITY_MACHINE_CASH_COLLECTION` con `entity_id = 0`, el coordinador
 *      autenticado y los filtros aplicados.
 *   7. **Cuarentena silenciosa (`QA-1`, `Q3`).** Una máquina activa en
 *      `QUARANTINE` sin actividad sube el contador sanitario exactamente 1 y
 *      no entra en `by_machine`; la transacción se revierte al terminar.
 *   7. **Cliente API.** `api.metrics.getUnitEconomicsBi()` y
 *      `downloadUnitEconomicsBiCsv()` existen y apuntan a las rutas del
 *      contrato.
 *   8. **Fallo interno (`RNF-04`).** Un fallo real del motor en ambas rutas
 *      responde `500 INTERNAL_SERVER_ERROR` con el mensaje genérico y sin SQL,
 *      nombres de tablas ni trazas en el cuerpo; el rastro queda en el log del
 *      servidor. La prueba recorre `AppRouter` con el token real de coordinación
 *      y bloquea `machines` desde otra conexión: el middleware autentica y el
 *      repositorio falla al leer la tabla. El bloqueo y `lock_timeout` se
 *      restauran en `finally`.
 *
 * CATEGORÍA: motor real (`tests/integration/`), base `vendguard_battery` bajo el
 * contrato de la batería. El esquema no se toca: la prueba solo lee agregados y
 * añade su evento de auditoría append-only.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SeedRunner.php';

use VendGuard\Application\Service\AuthService;
use VendGuard\Application\Service\UnitEconomicsBiExportService;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\SeedRunner;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Routing\AppRouter;

$pdo = ConnectionFactory::getConnection();
(new SeedRunner($pdo))->seedAll();

$router = AppRouter::create();
$authService = new AuthService();
$users = new PdoUserRepository($pdo);
$auditRepo = new PdoAuditLogRepository($pdo);

$coordinator = $users->findByEmail('coordinacion@vendguard.internal');
$technician = $users->findByEmail('jordi.ruta@vendguard.internal');
$restocker = $users->findByEmail('lucia.repostaje@vendguard.internal');

if ($coordinator === null || $technician === null || $restocker === null) {
    fwrite(STDERR, "\n[FAIL] No se encontraron los usuarios canónicos de la prueba.\n");
    exit(1);
}

$coordinatorToken = $authService->generateInternalToken($coordinator);
$technicianToken = $authService->generateInternalToken($technician);
$restockerToken = $authService->generateInternalToken($restocker);

$locationRepo = new PdoLocationRepository($pdo);
$siteForToken = $locationRepo->findBySiteCode('SEDE-BCN-01');
if ($siteForToken === null) {
    fwrite(STDERR, "\n[FAIL] No se encontró la sede SEDE-BCN-01 para el token de sede.\n");
    exit(1);
}
$siteToken = $authService->generateSiteToken($siteForToken);

$assertions = 0;

$assert = function (bool $condition, string $message, string $detail = '') use (&$assertions): void {
    $assertions++;
    if (!$condition) {
        throw new RuntimeException($message . ($detail !== '' ? ' · ' . $detail : ''));
    }
    echo "  [OK]   {$message}\n";
};

$dispatch = static function (string $url, array $query, ?string $token) use ($router) {
    $headers = $token === null ? [] : ['Authorization' => 'Bearer ' . $token];

    return $router->dispatch(new Request('GET', $url, $query, [], $headers));
};

$decode = static function ($response): array {
    $payload = json_decode($response->getBody(), true);

    return is_array($payload) ? $payload : [];
};

$reportUrl = '/api/coordinator/metrics/unit-economics';
$exportUrl = '/api/coordinator/metrics/unit-economics/export';

try {
    echo "--- RBAC de las rutas de rentabilidad ---\n";

    foreach ([$reportUrl, $exportUrl] as $endpoint) {
        $anonymous = $dispatch($endpoint, [], null);
        $assert($anonymous->getStatusCode() === 401, "{$endpoint} responde 401 sin sesión");

        $asTechnician = $dispatch($endpoint, [], $technicianToken);
        $assert($asTechnician->getStatusCode() === 403, "{$endpoint} responde 403 con rol TECHNICIAN");

        $asRestocker = $dispatch($endpoint, [], $restockerToken);
        $assert($asRestocker->getStatusCode() === 403, "{$endpoint} responde 403 con rol RESTOCKER");
    }

    foreach ([$reportUrl, $exportUrl] as $endpoint) {
        $asSite = $dispatch($endpoint, [], $siteToken);
        $siteBody = $decode($asSite);

        $assert(
            $asSite->getStatusCode() === 401
            && ($siteBody['error']['code'] ?? null) === 'UNAUTHORIZED'
            && str_contains((string)($siteBody['error']['message'] ?? ''), 'Token de sesión inválido'),
            "{$endpoint} rechaza el token de sede (LOCATION_RESPONSIBLE) con 401 del middleware interno"
        );
    }

    echo "--- Fallo interno controlado y no filtrado ---\n";

    // La ruta real autentica con el token de coordinación. El bloqueo de
    // `machines` se toma después de la puerta y solo afecta a las lecturas del
    // M42; así el fallo nace en el repositorio, no en el middleware.
    $originalLockTimeout = (string)$pdo->query('SHOW lock_timeout')->fetchColumn();
    $failureLog = sys_get_temp_dir() . '/vendguard_ueb_failure_' . getmypid() . '.log';
    @unlink($failureLog);
    $previousErrorLog = ini_set('error_log', $failureLog);
    $blocker = ConnectionFactory::getConnection([], true);

    try {
        $blocker->beginTransaction();
        $blocker->exec('LOCK TABLE machines IN ACCESS EXCLUSIVE MODE');
        $pdo->exec("SET lock_timeout = '100ms'");

        $failureCases = [
            [$reportUrl, 'No se pudo calcular la cuenta de explotación por máquina y sede.'],
            [$exportUrl, 'No se pudo exportar la cuenta de explotación por máquina y sede.'],
        ];

        foreach ($failureCases as [$endpoint, $expectedMessage]) {
            $failureResponse = $dispatch(
                $endpoint,
                ['from' => '2026-11-01', 'to' => '2026-11-30'],
                $coordinatorToken
            );
            $failureBody = $decode($failureResponse);
            $failureRaw = (string)$failureResponse->getBody();

            $assert(
                $failureResponse->getStatusCode() === 500
                && ($failureBody['error']['code'] ?? null) === 'INTERNAL_SERVER_ERROR'
                && ($failureBody['error']['message'] ?? null) === $expectedMessage
                && ($failureBody['success'] ?? null) === false
                && str_contains((string)$failureResponse->getHeader('Content-Type'), 'application/json'),
                "{$endpoint} responde 500 INTERNAL_SERVER_ERROR con el mensaje genérico"
            );
            $assert(
                !str_contains($failureRaw, 'SQLSTATE')
                && !str_contains($failureRaw, 'PDOException')
                && !str_contains($failureRaw, 'SELECT')
                && !str_contains($failureRaw, 'machines')
                && !str_contains($failureRaw, 'relation')
                && !str_contains($failureRaw, '42P01')
                && !str_contains($failureRaw, '55P03'),
                "{$endpoint} no filtra SQL, nombres de tablas ni trazas"
            );
            $assert(
                array_keys($failureBody['error'] ?? []) === ['code', 'message'],
                "{$endpoint} publica solo code y message en el error"
            );
        }

        $loggedFailure = is_file($failureLog) ? (string)file_get_contents($failureLog) : '';
        $assert(
            str_contains($loggedFailure, 'SQLSTATE')
            && str_contains($loggedFailure, '55P03'),
            'El fallo real de bloqueo queda en el log del servidor y no en la respuesta'
        );
    } finally {
        if ($blocker->inTransaction()) {
            $blocker->rollBack();
        }
        $pdo->exec('SET lock_timeout TO ' . $pdo->quote($originalLockTimeout));
        if ($previousErrorLog !== false) {
            ini_set('error_log', $previousErrorLog);
        } else {
            ini_restore('error_log');
        }
        @unlink($failureLog);
    }

    echo "--- Validación y errores del contrato ---\n";

    $invalidCases = [
        ['from solo', ['from' => '2026-11-01'], 'to'],
        ['orden invertido', ['from' => '2026-11-30', 'to' => '2026-11-01'], 'from'],
        ['fecha imposible', ['from' => '2026-02-30', 'to' => '2026-03-01'], 'from'],
        ['identificador no entero', ['from' => '2026-11-01', 'to' => '2026-11-30', 'zone_id' => 'abc'], 'zone_id'],
        ['identificador cero', ['from' => '2026-11-01', 'to' => '2026-11-30', 'location_id' => '0'], 'location_id'],
        ['tipología fuera de lista', ['from' => '2026-11-01', 'to' => '2026-11-30', 'machine_type' => 'ROBOT'], 'machine_type'],
        ['estado fuera de lista', ['from' => '2026-11-01', 'to' => '2026-11-30', 'profitability_status' => 'RICH'], 'profitability_status'],
    ];

    foreach ($invalidCases as [$label, $query, $field]) {
        $response = $dispatch($reportUrl, $query, $coordinatorToken);
        $body = $decode($response);
        $assert(
            $response->getStatusCode() === 400
            && ($body['error']['code'] ?? null) === 'INVALID_FILTER_PARAMS'
            && str_contains((string)($body['error']['message'] ?? ''), 'field: ' . $field),
            "El filtro inválido ({$label}) responde 400 e identifica el campo {$field}"
        );
    }

    $invalidExport = $dispatch($exportUrl, ['to' => '2026-11-30'], $coordinatorToken);
    $assert(
        $invalidExport->getStatusCode() === 400
        && ($decode($invalidExport)['error']['code'] ?? null) === 'INVALID_FILTER_PARAMS',
        'La descarga rechaza el mismo filtro inválido con 400'
    );

    echo "--- Informe JSON completo ---\n";

    $filter = ['from' => '2026-11-01', 'to' => '2026-11-30'];
    $reportResponse = $dispatch($reportUrl, $filter, $coordinatorToken);
    $reportBody = $decode($reportResponse);
    $report = $reportBody['data'] ?? [];

    $assert(
        $reportResponse->getStatusCode() === 200
        && ($reportBody['success'] ?? false) === true
        && str_contains((string)$reportResponse->getHeader('Content-Type'), 'application/json'),
        'El informe responde 200 con el sobre JSON del contrato'
    );
    $assert(
        array_keys($report) === [
            'filters',
            'available_filters',
            'summary',
            'charts',
            'by_machine',
            'by_model',
            'by_location',
            'by_zone',
        ],
        'El informe publica los ocho bloques en el orden del contrato'
    );
    $assert(
        ($report['filters']['from'] ?? null) === '2026-11-01'
        && ($report['filters']['to'] ?? null) === '2026-11-30'
        && ($report['filters']['zone_id'] ?? null) === null
        && ($report['filters']['profitability_status'] ?? null) === null,
        'El bloque filters refleja la ventana validada'
    );
    $assert(
        array_keys($report['available_filters'] ?? []) === [
            'zones',
            'locations',
            'machine_types',
            'profitability_statuses',
        ],
        'El informe publica los cuatro catálogos de filtros'
    );
    $assert(
        array_key_exists('pending_vault_collections_count', $report['summary'] ?? [])
        && array_key_exists('silent_active_machines_count', $report['summary'] ?? [])
        && array_key_exists('sanitary_alert_machines_count', $report['summary'] ?? [])
        && array_key_exists('net_operating_margin_eur', $report['summary'] ?? []),
        'El resumen incluye los contadores territoriales y el margen neto'
    );
    $assert(
        isset($report['charts']['pnl_decomposition'], $report['charts']['top_machines'])
        && is_array($report['by_machine'])
        && is_array($report['by_model'])
        && is_array($report['by_location'])
        && is_array($report['by_zone']),
        'Los gráficos y las cuatro agrupaciones salen completos'
    );

    echo "--- QA-1: cuarentena activa sin actividad ---\n";

    $baseSanitaryAlerts = (int)($report['summary']['sanitary_alert_machines_count'] ?? 0);
    $quarantineMachineCode = 'QA1-QUAR-API';
    $quarantineLocationId = (int)$pdo->query(
        "SELECT id FROM locations WHERE deleted_at IS NULL AND is_active = TRUE ORDER BY id ASC LIMIT 1"
    )->fetchColumn();

    $pdo->beginTransaction();
    try {
        $insertQuarantine = $pdo->prepare(
            "INSERT INTO machines (location_id, code, model, machine_type, floor_wing, is_active, sanitary_status)
             VALUES (?, ?, 'QA1 Quarantine', 'SNACKS', 'QA', TRUE, 'QUARANTINE')"
        );
        $insertQuarantine->execute([$quarantineLocationId, $quarantineMachineCode]);

        $quarantineResponse = $dispatch($reportUrl, $filter, $coordinatorToken);
        $quarantineReport = $decode($quarantineResponse)['data'] ?? [];
        $quarantineMachines = array_column($quarantineReport['by_machine'] ?? [], 'machine_code');

        $assert(
            $quarantineResponse->getStatusCode() === 200
            && ($quarantineReport['summary']['sanitary_alert_machines_count'] ?? null) === $baseSanitaryAlerts + 1,
            'Una máquina activa en cuarentena sin actividad sube el contador sanitario (QA-1)'
        );
        $assert(
            !in_array($quarantineMachineCode, $quarantineMachines, true),
            'La cuarentena sin actividad no entra en by_machine (Q3)'
        );
    } finally {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
    }

    echo "--- Intersección vacía sin error (Q6) ---\n";

    $missingZone = $dispatch($reportUrl, $filter + ['zone_id' => '999999'], $coordinatorToken);
    $missingZoneReport = $decode($missingZone)['data'] ?? [];
    $assert(
        $missingZone->getStatusCode() === 200
        && ($missingZoneReport['by_machine'] ?? null) === []
        && ($missingZoneReport['summary']['machines_count'] ?? null) === 0,
        'Una zona inexistente devuelve 200 OK vacío'
    );

    $missingLocation = $dispatch($reportUrl, $filter + ['location_id' => '999999'], $coordinatorToken);
    $assert(
        $missingLocation->getStatusCode() === 200
        && (($decode($missingLocation)['data']['by_machine'] ?? null) === []),
        'Una sede inexistente devuelve 200 OK vacío'
    );

    $zoneId = (int)$pdo->query('SELECT id FROM operational_zones ORDER BY id ASC LIMIT 1')->fetchColumn();
    $locationStatement = $pdo->prepare(
        'SELECT id FROM locations
          WHERE deleted_at IS NULL AND (zone_id IS NULL OR zone_id <> ?)
          ORDER BY id ASC LIMIT 1'
    );
    $locationStatement->execute([$zoneId]);
    $outsideLocationId = (int)$locationStatement->fetchColumn();

    if ($zoneId > 0 && $outsideLocationId > 0) {
        $crossed = $dispatch(
            $reportUrl,
            $filter + ['zone_id' => (string)$zoneId, 'location_id' => (string)$outsideLocationId],
            $coordinatorToken
        );
        $assert(
            $crossed->getStatusCode() === 200
            && (($decode($crossed)['data']['by_machine'] ?? null) === []),
            'El cruce zona/sede incompatible devuelve 200 OK vacío'
        );
    }

    echo "--- Descarga CSV autenticada ---\n";

    $globalEventsBefore = count($auditRepo->findByEntity(AuditEvent::ENTITY_MACHINE_CASH_COLLECTION, 0));

    $exportResponse = $dispatch($exportUrl, $filter, $coordinatorToken);
    $csv = $exportResponse->getBody();

    $assert(
        $exportResponse->getStatusCode() === 200
        && str_starts_with((string)$exportResponse->getHeader('Content-Type'), 'text/csv')
        && str_contains(
            (string)$exportResponse->getHeader('Content-Disposition'),
            'filename="vendguard_unit_economics_bi_2026-11-01_2026-11-30.csv"'
        )
        && str_contains((string)$exportResponse->getHeader('Cache-Control'), 'no-store'),
        'La descarga responde 200 con las cabeceras y el nombre del contrato'
    );
    $assert(
        substr($csv, 0, 3) === "\xEF\xBB\xBF"
        && substr_count($csv, 'SECCIÓN ') === 5
        && str_contains($csv, UnitEconomicsBiExportService::CONFIDENTIALITY_NOTICE),
        'El CSV lleva BOM, las cinco secciones y el aviso de confidencialidad'
    );
    $assert(
        str_contains($csv, 'SECCIÓN 1: RESUMEN P&L Y METADATOS DEL FILTRO')
        && str_contains($csv, 'SECCIÓN 2: CUENTA DE EXPLOTACIÓN POR MÁQUINA')
        && str_contains($csv, 'SECCIÓN 5: CUENTA DE EXPLOTACIÓN POR ZONA TERRITORIAL'),
        'El CSV publica las cinco secciones del contrato'
    );

    echo "--- Auditoría de la exportación ---\n";

    $globalEventsAfter = $auditRepo->findByEntity(AuditEvent::ENTITY_MACHINE_CASH_COLLECTION, 0);
    $exportEvents = array_values(array_filter(
        $globalEventsAfter,
        static fn(AuditEvent $event): bool => $event->getAction() === UnitEconomicsBiExportService::ACTION_EXPORT
    ));
    $auditEvent = end($exportEvents) ?: null;

    $assert(
        count($globalEventsAfter) === $globalEventsBefore + 1
        && $auditEvent instanceof AuditEvent,
        'La descarga deja exactamente un evento global de auditoría'
    );
    $assert(
        $auditEvent !== null
        && $auditEvent->getEntityId() === 0
        && $auditEvent->getEntityType() === AuditEvent::ENTITY_MACHINE_CASH_COLLECTION
        && $auditEvent->getUserId() === $coordinator->getId()
        && $auditEvent->getUserRole() === 'COORDINATOR'
        && $auditEvent->getPreviousState() === null,
        'El evento usa MACHINE_CASH_COLLECTION con entity_id 0 y el coordinador (QA-2)'
    );
    $assert(
        $auditEvent !== null
        && ($auditEvent->getNewState()['from'] ?? null) === '2026-11-01'
        && ($auditEvent->getNewState()['to'] ?? null) === '2026-11-30'
        && array_key_exists('zone_id', $auditEvent->getNewState())
        && $auditEvent->getNewState()['zone_id'] === null
        && preg_match(
            '/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/',
            (string)($auditEvent->getNewState()['exported_at'] ?? '')
        ) === 1,
        'El evento guarda los filtros y la marca Europe/Madrid (QA-2)'
    );

    echo "--- Cliente API del frontend ---\n";

    $apiSource = (string)file_get_contents(dirname(__DIR__, 2) . '/public/assets/js/api.js');
    $assert(
        str_contains($apiSource, 'getUnitEconomicsBi(filters = {})')
        && str_contains($apiSource, '/coordinator/metrics/unit-economics${q ?'),
        'El cliente publica getUnitEconomicsBi apuntando a la ruta del informe'
    );
    $assert(
        str_contains($apiSource, 'downloadUnitEconomicsBiCsv(filters = {})')
        && str_contains($apiSource, "'/coordinator/metrics/unit-economics/export'")
        && str_contains($apiSource, 'vendguard_unit_economics_bi_'),
        'El cliente publica downloadUnitEconomicsBiCsv apuntando a la ruta de descarga'
    );
    $assert(
        str_contains($apiSource, "['machine_type', filters.machine_type]")
        && str_contains($apiSource, "['profitability_status', filters.profitability_status]"),
        'El cliente envía las dos listas blancas del filtro'
    );
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[FAIL] " . $exception->getMessage() . "\n");
    exit(1);
}

echo "\n======================================================================\n";
echo " VENDGUARD · T-UEB-04 · API REST de rentabilidad por máquina y sede\n";
echo " Total Aserciones: {$assertions}\n";
echo " RESULTADO: 100% EN VERDE\n";
echo "======================================================================\n";
exit(0);
