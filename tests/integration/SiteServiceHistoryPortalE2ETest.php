<?php

declare(strict_types=1);

/**
 * SiteServiceHistoryPortalE2ETest · E2E real del portal de sede (Módulo 43)
 *
 * Prueba repetible del canal `new_engine`: levanta la aplicación con `php -S`,
 * inicia sesión real de sede con la clave DEV del banco y recorre en Chromium:
 *
 *   1. Pestaña «Histórico y Albaranes»: 5 KPI, selector de mes y filas.
 *   2. Filtros: máquina en baja lógica, estado cancelado y búsqueda con `#`.
 *   3. Paginación real: 22 actuaciones en una máquina, contador de páginas y salto a la página 2.
 *   4. Informe Mensual de SLA A4.
 *   5. «Albarán anterior» de una reapertura, con técnico y firmante enmascarados.
 *   6. Una sola petición `service-sheet` por apertura (sin duplicar auditoría).
 *
 * La suite siembra su propio escenario `INC-E2E-SHV-*` en `SEDE-BCN-01`, usa un
 * puerto libre y retira los expedientes y las máquinas `E2E-SHV-*` al terminar.
 * No aplica DDL.
 *
 * Requisitos: PostgreSQL real, Node.js 22+ y Chrome/Chromium.
 *
 * Uso:
 *   set -a; source deploy/local/postgres/.env.battery; set +a
 *   export PG_TEST_DSN="$DATABASE_URL"
 *   php tests/run_new_engine.php SiteServiceHistoryPortalE2E
 *
 * Sin navegador o sin Node sale con código 2; nunca publica un verde falso.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo y DevTools sin dependencias npm.
 */

/** Marca de categoría: la batería hermética no ejecuta esta suite. */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';

use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\SeedRunner;

$projectRoot = dirname(__DIR__, 2);
$runner = $projectRoot . '/tests/Support/SiteServiceHistoryPortalE2ERunner.mjs';
$publicDir = $projectRoot . '/public';
$router = $publicDir . '/index.php';

$assertions = 0;
$failures = 0;
$notExecutable = false;
$pdo = null;
$serverProcess = null;
$serverPipes = [];
$serverLog = sys_get_temp_dir() . '/vendguard_shv_e2e_server_' . getmypid() . '.log';

$assert = static function (bool $condition, string $message, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    if ($condition) {
        echo "  [PASS] {$message}\n";
        return;
    }

    $failures++;
    echo "  [FAIL] {$message}" . ($detail !== '' ? " · {$detail}" : '') . "\n";
};

/**
 * @return array{status:int, body:array<string,mixed>}
 */
function shvE2eHttp(string $method, string $url): array
{
    $handle = curl_init($url);
    curl_setopt($handle, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($handle, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($handle, CURLOPT_CONNECTTIMEOUT, 2);
    curl_setopt($handle, CURLOPT_TIMEOUT, 10);
    curl_setopt($handle, CURLOPT_HTTPHEADER, ['Accept: application/json']);

    $raw = curl_exec($handle);
    $status = (int)curl_getinfo($handle, CURLINFO_HTTP_CODE);
    curl_close($handle);
    $decoded = json_decode((string)$raw, true);

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : []];
}

function shvE2eFreePort(): int
{
    $socket = stream_socket_server('tcp://127.0.0.1:0', $errorNumber, $errorMessage);
    if ($socket === false) {
        throw new RuntimeException("No se pudo reservar un puerto local: {$errorMessage} ({$errorNumber}).");
    }
    $address = stream_socket_get_name($socket, false);
    fclose($socket);
    if ($address === false || preg_match('/:(\d+)$/', $address, $matches) !== 1) {
        throw new RuntimeException('No se pudo leer el puerto local reservado.');
    }

    return (int)$matches[1];
}

$insertId = static function (PDO $pdo, string $sql, array $params): int {
    $statement = $pdo->prepare($sql . ' RETURNING id');
    $statement->execute($params);
    $id = (int)$statement->fetchColumn();
    $statement->closeCursor();

    return $id;
};

echo "======================================================================\n";
echo " VENDGUARD · E2E real del portal de sede (Módulo 43)\n";
echo " Categoría: new_engine · app real + PostgreSQL + Chromium\n";
echo "======================================================================\n\n";

if (!is_file($runner)) {
    fwrite(STDERR, "  [NO EJECUTABLE] Falta el runner {$runner}.\n");
    exit(2);
}

$nodeVersion = trim((string)shell_exec('node --version 2>&1'));
if ($nodeVersion === '' || !str_starts_with($nodeVersion, 'v')) {
    fwrite(STDERR, "  [NO EJECUTABLE] No hay Node.js disponible para DevTools.\n");
    exit(2);
}
echo "  · Node: {$nodeVersion}\n";

try {
    $pdo = ConnectionFactory::getConnection();
    TestDataCleaner::purgeIncidentsMatchingTicket($pdo, 'INC-E2E-SHV-%');
    TestDataCleaner::purgeMachinesMatchingCode($pdo, 'E2E-SHV-%');
    (new SeedRunner($pdo))->seedAll();

    $siteCode = 'SEDE-BCN-01';
    $locationStmt = $pdo->prepare('SELECT id FROM locations WHERE site_code = :site_code AND deleted_at IS NULL LIMIT 1');
    $locationStmt->execute([':site_code' => $siteCode]);
    $locationId = (int)$locationStmt->fetchColumn();

    $techStmt = $pdo->prepare('SELECT id FROM users WHERE email = :email LIMIT 1');
    $techStmt->execute([':email' => 'jordi.ruta@vendguard.internal']);
    $techId = (int)$techStmt->fetchColumn();

    if ($locationId <= 0 || $techId <= 0) {
        throw new RuntimeException('Faltan la sede o el técnico semilla para el E2E.');
    }

    $siteName = 'Hospital del Mar - Edificio Central';
    $siteAddress = 'Passeig Marítim 25, Barcelona';

    $machine = static function (PDO $pdo, callable $insertId, int $locationId, string $code, bool $active): int {
        $existing = $pdo->prepare('SELECT id FROM machines WHERE code = :code LIMIT 1');
        $existing->execute([':code' => $code]);
        $id = (int)$existing->fetchColumn();
        if ($id > 0) {
            $update = $pdo->prepare(
                "UPDATE machines
                    SET location_id = :location_id, model = 'VendMax 500', machine_type = 'SNACKS',
                        floor_wing = 'E2E', is_active = :is_active
                  WHERE id = :id"
            );
            $update->execute([
                ':location_id' => $locationId,
                ':is_active' => $active ? 'true' : 'false',
                ':id' => $id,
            ]);

            return $id;
        }

        $insert = $pdo->prepare(
            "INSERT INTO machines (location_id, code, model, machine_type, floor_wing, is_active)
             VALUES (:location_id, :code, 'VendMax 500', 'SNACKS', 'E2E', :is_active)
             RETURNING id"
        );
        $insert->execute([
            ':location_id' => $locationId,
            ':code' => $code,
            ':is_active' => $active ? 'true' : 'false',
        ]);
        $value = (int)$insert->fetchColumn();
        $insert->closeCursor();

        return $value;
    };

    $machineA1 = $machine($pdo, $insertId, $locationId, 'E2E-SHV-A1', true);
    $machineA2 = $machine($pdo, $insertId, $locationId, 'E2E-SHV-A2', false);
    $machineA4 = $machine($pdo, $insertId, $locationId, 'E2E-SHV-A4', true);
    $machineP1 = $machine($pdo, $insertId, $locationId, 'E2E-SHV-P1', true);

    $now = new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid'));
    $resolvedAt = $now->modify('-1 hour')->format('Y-m-d H:i:sP');
    $createdAt = $now->modify('-3 hours')->format('Y-m-d H:i:sP');
    $cancelledAt = $now->modify('-1 day')->format('Y-m-d H:i:sP');
    $cancelledCreated = $now->modify('-2 days')->format('Y-m-d H:i:sP');
    $reopenedAt = $now->modify('-1 day')->format('Y-m-d H:i:sP');
    $reopenedCreated = $now->modify('-3 days')->format('Y-m-d H:i:sP');
    $previousResolution = $now->modify('-30 days')->format('Y-m-d H:i:sP');

    $description = 'Descripción de certificación E2E con longitud suficiente.';
    $diagnosis = 'Diagnóstico de certificación E2E con longitud suficiente.';
    $action = 'Solución aplicada de certificación E2E con longitud suficiente.';

    $incidentA1 = PostgresFixtureBuilder::insertIncident(
        $pdo,
        'INC-E2E-SHV-A1',
        $locationId,
        $machineA1,
        [
            'status' => 'RESOLVED',
            'category' => 'PAYMENT_SYSTEM',
            'urgency' => 'MEDIUM',
            'dispatch_level' => 'L2_SAT',
            'sla_tier_snapshot' => 'STANDARD',
            'sla_target_minutes' => 240,
            'description' => $description,
            'resolution_diagnosis' => $diagnosis,
            'resolution_action' => $action,
            'created_at' => $createdAt,
            'resolved_at' => $resolvedAt,
            'assigned_technician_id' => $techId,
        ]
    );

    $incidentA2 = PostgresFixtureBuilder::insertIncident(
        $pdo,
        'INC-E2E-SHV-A2',
        $locationId,
        $machineA2,
        [
            'status' => 'CANCELLED',
            'category' => 'OTHER',
            'urgency' => 'LOW',
            'dispatch_level' => 'L2_SAT',
            'description' => $description,
            'created_at' => $cancelledCreated,
            'cancelled_at' => $cancelledAt,
            'cancellation_reason' => 'Motivo interno E2E que no debe salir a la sede.',
        ]
    );

    $incidentA4 = PostgresFixtureBuilder::insertIncident(
        $pdo,
        'INC-E2E-SHV-A4',
        $locationId,
        $machineA4,
        [
            'status' => 'REOPENED',
            'category' => 'PAYMENT_SYSTEM',
            'urgency' => 'MEDIUM',
            'dispatch_level' => 'L2_SAT',
            'description' => $description,
            'created_at' => $reopenedCreated,
            'reopened_at' => $reopenedAt,
            'assigned_technician_id' => $techId,
        ]
    );

    // Escenario de paginación: 22 actuaciones finalizadas en una máquina aislada.
    // El filtro por máquina deja un total exacto de 22, independiente de los
    // residuos de otras suites, y obliga a dos páginas de 20 + 2.
    $paginationTotal = 22;
    $paginationPageSize = 20;
    $paginationPages = (int)ceil($paginationTotal / $paginationPageSize);
    $paginationBase = new DateTimeImmutable(date('Y-m-01') . ' 08:00:00', new DateTimeZone('Europe/Madrid'));
    for ($paginationIndex = 1; $paginationIndex <= $paginationTotal; $paginationIndex++) {
        $pagedAt = $paginationBase->modify(sprintf('+%d minutes', $paginationIndex));
        PostgresFixtureBuilder::insertIncident(
            $pdo,
            sprintf('INC-E2E-SHV-P%02d', $paginationIndex),
            $locationId,
            $machineP1,
            [
                'status' => 'CLOSED',
                'category' => 'PAYMENT_SYSTEM',
                'urgency' => 'MEDIUM',
                'dispatch_level' => 'L2_SAT',
                'sla_tier_snapshot' => 'STANDARD',
                'sla_target_minutes' => 240,
                'description' => $description,
                'resolution_diagnosis' => $diagnosis,
                'resolution_action' => $action,
                'created_at' => $pagedAt->modify('-1 hour')->format('Y-m-d H:i:sP'),
                'resolved_at' => $pagedAt->format('Y-m-d H:i:sP'),
                'closed_at' => $pagedAt->format('Y-m-d H:i:sP'),
            ]
        );
    }

    $pngHex = '89504e470d0a1a0a' . str_repeat('00', 100);

    $insertSheet = static function (
        PDO $pdo,
        callable $insertId,
        int $incidentId,
        int $technicianId,
        string $ticket,
        string $resolvedAt,
        string $machineCode,
        string $siteName,
        string $siteAddress,
        string $pngHex
    ): void {
        $document = (string)json_encode([
            'version' => 1,
            'ticket_code' => $ticket,
            'resolved_at' => $resolvedAt,
            'location' => ['name' => $siteName, 'address' => $siteAddress],
            'machine' => ['code' => $machineCode, 'model' => 'VendMax 500'],
            'technician' => ['name' => 'Técnico Real E2E'],
            'diagnosis' => 'Diagnóstico congelado E2E.',
            'action' => 'Solución congelada E2E.',
            'parts' => [
                ['name' => 'Monedero MFT', 'quantity' => 1, 'unit_cost_eur' => 35.5, 'internal_code' => 'SP-99'],
            ],
            'internal_notes' => 'No publicar en el portal.',
        ], JSON_UNESCAPED_UNICODE);

        $insertId(
            $pdo,
            "INSERT INTO incident_service_sheets
                (incident_id, technician_id, signer_name, signer_document, signature_png,
                 resolution_at, signed_document, recorded_at)
             VALUES (?, ?, ?, ?, decode(?, 'hex'), ?, ?, ?)",
            [
                $incidentId,
                $technicianId,
                'Ana Ruiz',
                '12345678A',
                $pngHex,
                $resolvedAt,
                $document,
                $resolvedAt,
            ]
        );
    };

    $insertSheet($pdo, $insertId, (int)$incidentA1['id'], $techId, 'INC-E2E-SHV-A1', $resolvedAt, 'E2E-SHV-A1', $siteName, $siteAddress, $pngHex);
    $insertSheet($pdo, $insertId, (int)$incidentA4['id'], $techId, 'INC-E2E-SHV-A4', $previousResolution, 'E2E-SHV-A4', $siteName, $siteAddress, $pngHex);

    $auditBase = (int)$pdo->query('SELECT COALESCE(MAX(id), 0) FROM audit_log')->fetchColumn();

    $port = shvE2eFreePort();
    $baseUrl = "http://127.0.0.1:{$port}";
    $environment = getenv();
    if (!is_array($environment)) {
        $environment = [];
    }

    @unlink($serverLog);
    $serverProcess = proc_open(
        [PHP_BINARY, '-S', "127.0.0.1:{$port}", '-t', $publicDir, $router],
        [
            0 => ['pipe', 'r'],
            1 => ['file', $serverLog, 'a'],
            2 => ['file', $serverLog, 'a'],
        ],
        $serverPipes,
        $projectRoot,
        $environment
    );

    if (!is_resource($serverProcess)) {
        throw new RuntimeException('No se pudo iniciar el servidor HTTP de la aplicación.');
    }

    $serverReady = false;
    for ($attempt = 0; $attempt < 80; $attempt++) {
        if (shvE2eHttp('GET', "{$baseUrl}/api/health")['status'] === 200) {
            $serverReady = true;
            break;
        }
        usleep(100000);
    }

    $assert($serverReady, 'La aplicación real responde /api/health con HTTP 200');
    if (!$serverReady) {
        throw new RuntimeException('El servidor HTTP no arrancó. Log: ' . trim((string)@file_get_contents($serverLog)));
    }

    $nodeOut = '';
    $nodeErr = '';
    $nodeExit = 1;
    $nodeProcess = proc_open(
        'node ' . escapeshellarg($runner),
        [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ],
        $nodePipes,
        $projectRoot,
        array_merge($environment, [
            'BASE_URL' => $baseUrl,
            'SITE_CODE' => $siteCode,
            'SITE_KEY' => SeedRunner::devAccessCode($siteCode),
            'EXPECTED_MONTH' => date('Y-m'),
            'TICKET_A1' => 'INC-E2E-SHV-A1',
            'TICKET_A2' => 'INC-E2E-SHV-A2',
            'MACHINE_A2' => 'E2E-SHV-A2',
            'PAGINATION_MACHINE' => 'E2E-SHV-P1',
            'PAGINATION_TOTAL' => (string)$paginationTotal,
            'PAGINATION_PAGES' => (string)$paginationPages,
            'PAGINATION_PAGE_SIZE' => (string)$paginationPageSize,
        ])
    );

    if (is_resource($nodeProcess)) {
        fclose($nodePipes[0]);
        $nodeOut = (string)stream_get_contents($nodePipes[1]);
        $nodeErr = (string)stream_get_contents($nodePipes[2]);
        fclose($nodePipes[1]);
        fclose($nodePipes[2]);
        $nodeExit = proc_close($nodeProcess);
    }

    if ($nodeExit === 2) {
        $notExecutable = true;
        echo "  [NO EJECUTABLE] " . trim($nodeErr !== '' ? $nodeErr : $nodeOut) . "\n";
        throw new RuntimeException('El navegador no puede ejecutar la prueba E2E.');
    }

    $assert($nodeExit === 0, 'El runner Chromium completa el recorrido sin errores', trim($nodeErr !== '' ? $nodeErr : $nodeOut));

    $result = null;
    foreach (preg_split('/\R/', $nodeOut) ?: [] as $line) {
        if (str_starts_with($line, 'VENDGUARD_E2E_RESULT=')) {
            $decoded = json_decode(substr($line, strlen('VENDGUARD_E2E_RESULT=')), true);
            $result = is_array($decoded) ? $decoded : null;
        }
    }
    $assert($result !== null, 'El runner devuelve el resultado estructurado', substr($nodeOut, 0, 300));

    if ($result !== null) {
        $assert(($result['login'] ?? false) === true, 'El login real de sede abre el portal');
        $assert(($result['kpis'] ?? 0) === 5, 'La pestaña histórica muestra 5 KPI', json_encode($result['kpis'] ?? null));
        $assert(($result['month'] ?? '') === date('Y-m'), 'El selector abre en el mes actual', json_encode($result['month'] ?? null));
        $assert(($result['monthOptions'] ?? 0) >= 12, 'El selector publica al menos 12 meses', json_encode($result['monthOptions'] ?? null));
        $assert(($result['baja'] ?? false) === true, 'El filtro de máquina en baja funciona', json_encode($result['checks'] ?? []));
        $assert(($result['cancelled'] ?? false) === true, 'El filtro de estado cancelado funciona', json_encode($result['checks'] ?? []));
        $assert(($result['search'] ?? false) === true, 'La búsqueda por ticket con # funciona', json_encode($result['checks'] ?? []));
        $assert(($result['pagination'] ?? false) === true, 'La primera página muestra 20 de 22 actuaciones y su contador', json_encode($result['checks'] ?? []));
        $assert(($result['paginationSecond'] ?? false) === true, 'La segunda página muestra las 2 actuaciones restantes y el contador final', json_encode($result['checks'] ?? []));
        $assert(($result['report'] ?? false) === true, 'El Informe Mensual A4 abre con datos', json_encode($result['checks'] ?? []));
        $assert(($result['previousSheet'] ?? false) === true, 'El albarán anterior histórico se abre', json_encode($result['checks'] ?? []));
        $assert(($result['sheetRequests'] ?? 0) === 1, 'Una sola petición service-sheet por apertura', json_encode($result['sheetRequests'] ?? null));
        $assert(($result['consoleErrors'] ?? []) === [], 'La consola del navegador queda sin errores', json_encode($result['consoleErrors'] ?? []));
    }

    $countAction = static function (PDO $pdo, string $action, int $base): int {
        $statement = $pdo->prepare('SELECT COUNT(*) FROM audit_log WHERE action = :action AND id > :base');
        $statement->execute([':action' => $action, ':base' => $base]);

        return (int)$statement->fetchColumn();
    };

    $sheetEvents = $countAction($pdo, 'VIEW_SERVICE_SHEET', $auditBase);
    $reportEvents = $countAction($pdo, 'VIEW_SITE_SLA_REPORT', $auditBase);
    $assert($sheetEvents === 1, 'La apertura del albarán firma un único VIEW_SERVICE_SHEET', (string)$sheetEvents);
    $assert($reportEvents === 1, 'El informe firma un único VIEW_SITE_SLA_REPORT', (string)$reportEvents);

    $metadataStmt = $pdo->prepare(
        "SELECT metadata FROM audit_log
          WHERE action = 'VIEW_SITE_SLA_REPORT' AND id > :base
          ORDER BY id DESC LIMIT 1"
    );
    $metadataStmt->execute([':base' => $auditBase]);
    $metadata = json_decode((string)$metadataStmt->fetchColumn(), true);
    $assert(
        is_array($metadata)
        && ($metadata['site_code'] ?? '') === $siteCode
        && (int)($metadata['resolved_total'] ?? 0) >= 1
        && array_key_exists('sla_compliance_pct', $metadata),
        'La auditoría del informe conserva sede, total resuelto y cumplimiento',
        json_encode($metadata)
    );
} catch (Throwable $exception) {
    echo "  [FAIL] {$exception->getMessage()}\n";
    $failures++;
} finally {
    if ($pdo !== null) {
        try {
            TestDataCleaner::purgeIncidentsMatchingTicket($pdo, 'INC-E2E-SHV-%');
            TestDataCleaner::purgeMachinesMatchingCode($pdo, 'E2E-SHV-%');
        } catch (Throwable $cleanupError) {
            echo "  [WARN] No se pudieron retirar los datos E2E: {$cleanupError->getMessage()}\n";
        }

        try {
            $residueStatement = $pdo->prepare(
                "SELECT
                    (SELECT COUNT(*) FROM machines WHERE code LIKE :machine_pattern) AS machines,
                    (SELECT COUNT(*) FROM incidents WHERE ticket_code LIKE :incident_pattern) AS incidents"
            );
            $residueStatement->execute([
                ':machine_pattern' => 'E2E-SHV-%',
                ':incident_pattern' => 'INC-E2E-SHV-%',
            ]);
            $residue = $residueStatement->fetch(PDO::FETCH_ASSOC) ?: [];
            $machineResidue = (int)($residue['machines'] ?? -1);
            $incidentResidue = (int)($residue['incidents'] ?? -1);
            $assert(
                $machineResidue === 0 && $incidentResidue === 0,
                'Residuo cero de máquinas y expedientes E2E',
                json_encode(['machines' => $machineResidue, 'incidents' => $incidentResidue])
            );
        } catch (Throwable $residueError) {
            $assert(false, 'Residuo cero de máquinas y expedientes E2E', $residueError->getMessage());
        }
    }

    if (is_resource($serverProcess)) {
        if (isset($serverPipes[0]) && is_resource($serverPipes[0])) {
            fclose($serverPipes[0]);
        }
        proc_terminate($serverProcess);
        proc_close($serverProcess);
    }

    @unlink($serverLog);
}

echo "\n======================================================================\n";
echo " VENDGUARD · E2E real del portal de sede (M43)\n";
echo " Total Aserciones: {$assertions}\n";

if ($notExecutable) {
    echo " RESULTADO: NO EJECUTABLE\n";
    echo "======================================================================\n";
    exit(2);
}

if ($failures > 0) {
    echo " RESULTADO: {$failures} FALLO(S)\n";
    echo "======================================================================\n";
    exit(1);
}

echo " RESULTADO: 100% EN VERDE. PORTAL DE SEDE VALIDADO CONTRA LA APP REAL.\n";
echo "======================================================================\n";
exit(0);
