<?php

declare(strict_types=1);

/**
 * UnitEconomicsBiQuarantineE2ETest · QA-1 real
 *
 * Levanta la aplicación con `php -S`, inicia sesión real de Coordinación y
 * valida en Chromium que el banner sanitario coincide con la API real.
 *
 * El escenario siembra una máquina activa en `QUARANTINE` sin actividad:
 *   1. El informe API antes de sembrar mide el contador base.
 *   2. Tras sembrar, el informe API sube exactamente 1.
 *   3. La UI real muestra ese mismo contador en `ueb-sanitary-banner`.
 *   4. La máquina no aparece en `by_machine` (`Q3`).
 *
 * La suite exige PostgreSQL real, Node 22+ y Chrome/Chromium. Declara
 * `new_engine` y sale con código 2 cuando el entorno no puede medir.
 *
 * Dogma Vanilla: PHP 8.2+ puro; el navegador usa DevTools sin dependencias npm.
 */

/** Marca de categoría: la batería hermética no ejecuta esta suite. */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

require_once __DIR__ . '/../bootstrap.php';

use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\SeedRunner;

$projectRoot = dirname(__DIR__, 2);
$runner = $projectRoot . '/tests/Support/UnitEconomicsBiQuarantineE2ERunner.mjs';
$publicDir = $projectRoot . '/public';
$router = $publicDir . '/index.php';

$assertions = 0;
$failures = 0;
$notExecutable = false;
$fatalError = null;
$pdo = null;
$serverProcess = null;
$serverPipes = [];
$serverLog = sys_get_temp_dir() . '/vendguard_ueb_e2e_server_' . getmypid() . '.log';
$machineId = 0;

$assert = function (bool $condition, string $message, string $detail = '') use (&$assertions, &$failures): void {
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
function e2eHttpJson(string $method, string $url, ?string $token = null, ?array $body = null): array
{
    $handle = curl_init($url);
    $headers = ['Accept: application/json'];

    curl_setopt($handle, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($handle, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($handle, CURLOPT_CONNECTTIMEOUT, 3);
    curl_setopt($handle, CURLOPT_TIMEOUT, 15);

    if ($token !== null) {
        $headers[] = 'Authorization: Bearer ' . $token;
    }

    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        curl_setopt($handle, CURLOPT_POSTFIELDS, json_encode($body, JSON_THROW_ON_ERROR));
    }

    curl_setopt($handle, CURLOPT_HTTPHEADER, $headers);
    $raw = curl_exec($handle);
    $status = (int)curl_getinfo($handle, CURLINFO_HTTP_CODE);
    curl_close($handle);

    $decoded = json_decode((string)$raw, true);

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : []];
}

function e2eFreePort(): int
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

echo "======================================================================\n";
echo " VENDGUARD · E2E real de la alerta sanitaria M42 (QA-1)\n";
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
    (new SeedRunner($pdo))->seedAll();

    $locationId = (int)$pdo->query(
        "SELECT id FROM locations
          WHERE deleted_at IS NULL AND is_active = TRUE
          ORDER BY id ASC LIMIT 1"
    )->fetchColumn();

    if ($locationId <= 0) {
        throw new RuntimeException('No hay una sede activa para sembrar la cuarentena E2E.');
    }

    $machineCode = 'E2E-QA1-QUARANTINE';

    // El Art. III.1 prohíbe el borrado físico. La fila E2E es fija y se reutiliza:
    // se desactiva y se limpia la cuarentena antes de medir, y se deja igual al
    // terminar, para que la propia fila no contamine el contador territorial.
    $pdo->prepare("UPDATE machines SET is_active = FALSE, sanitary_status = 'OK' WHERE code = ?")->execute([$machineCode]);
    $port = e2eFreePort();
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
            2 => ['file', $serverLog, 'a']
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
        $health = e2eHttpJson('GET', "{$baseUrl}/api/health");
        if ($health['status'] === 200) {
            $serverReady = true;
            break;
        }
        usleep(100000);
    }

    $assert($serverReady, 'La aplicación real responde /api/health con HTTP 200');
    if (!$serverReady) {
        throw new RuntimeException('El servidor HTTP no arrancó. Log: ' . trim((string)@file_get_contents($serverLog)));
    }

    $login = e2eHttpJson('POST', "{$baseUrl}/api/auth/login", null, [
        'email' => 'coordinacion@vendguard.internal',
        'password' => 'Password123!'
    ]);
    $token = $login['body']['data']['token'] ?? null;
    $assert(
        $login['status'] === 200 && is_string($token) && str_starts_with($token, 'auth_token_'),
        'El login real de Coordinación emite un token interno'
    );

    if (!is_string($token) || $token === '') {
        throw new RuntimeException('Sin token de Coordinación no se puede medir el informe real.');
    }

    $baseline = e2eHttpJson('GET', "{$baseUrl}/api/coordinator/metrics/unit-economics", $token);
    $baselineCount = $baseline['body']['data']['summary']['sanitary_alert_machines_count'] ?? null;
    $assert(
        $baseline['status'] === 200 && is_int($baselineCount),
        'El informe API real publica el contador sanitario antes de sembrar',
        'HTTP ' . $baseline['status']
    );

    if (!is_int($baselineCount)) {
        throw new RuntimeException('El informe real no publicó sanitary_alert_machines_count.');
    }

    $existing = $pdo->prepare('SELECT id FROM machines WHERE code = ? LIMIT 1');
    $existing->execute([$machineCode]);
    $machineId = (int)$existing->fetchColumn();

    if ($machineId > 0) {
        $pdo->prepare(
            "UPDATE machines
                SET location_id = ?, model = 'E2E Quarantine', machine_type = 'SNACKS',
                    floor_wing = 'E2E', is_active = TRUE, sanitary_status = 'QUARANTINE'
              WHERE id = ?"
        )->execute([$locationId, $machineId]);
    } else {
        $insert = $pdo->prepare(
            "INSERT INTO machines (location_id, code, model, machine_type, floor_wing, is_active, sanitary_status)
             VALUES (?, ?, 'E2E Quarantine', 'SNACKS', 'E2E', TRUE, 'QUARANTINE')
             RETURNING id"
        );
        $insert->execute([$locationId, $machineCode]);
        $machineId = (int)$insert->fetchColumn();
    }

    $machine = $pdo->prepare('SELECT is_active::int AS is_active, sanitary_status FROM machines WHERE id = ?');
    $machine->execute([$machineId]);
    $machineRow = $machine->fetch(PDO::FETCH_ASSOC) ?: [];

    $activity = $pdo->prepare(
        "SELECT (
            (SELECT COUNT(*) FROM machine_cash_collections WHERE machine_id = ?) +
            (SELECT COUNT(*) FROM machine_restock_visits WHERE machine_id = ?) +
            (SELECT COUNT(*) FROM incident_replaced_parts WHERE machine_id = ?) +
            (SELECT COUNT(*) FROM workshop_repair_items WHERE machine_id = ?) +
            (SELECT COUNT(*) FROM refund_requests WHERE machine_id = ?) +
            (SELECT COUNT(*) FROM sanitary_spoilage_records WHERE machine_id = ?) +
            (SELECT COUNT(*) FROM machine_dex_audits WHERE machine_id = ?)
        ) AS activity_count"
    );
    $activity->execute(array_fill(0, 7, $machineId));
    $activityCount = (int)$activity->fetchColumn();

    $assert(
        $machineId > 0
        && (int)($machineRow['is_active'] ?? 0) === 1
        && ($machineRow['sanitary_status'] ?? null) === 'QUARANTINE'
        && $activityCount === 0,
        'La máquina sembrada está activa y en QUARANTINE, sin actividad en el periodo',
        'actividad=' . $activityCount
    );

    $afterSeed = e2eHttpJson('GET', "{$baseUrl}/api/coordinator/metrics/unit-economics", $token);
    $afterCount = $afterSeed['body']['data']['summary']['sanitary_alert_machines_count'] ?? null;
    $expectedCount = $baselineCount + 1;
    $assert(
        $afterSeed['status'] === 200 && $afterCount === $expectedCount,
        'El contador sanitario de la API real sube exactamente 1 con la cuarentena',
        "esperado={$expectedCount} obtenido=" . json_encode($afterCount)
    );

    $nodeOut = '';
    $nodeErr = '';
    $nodeExit = 1;
    $nodeProcess = proc_open(
        'node ' . escapeshellarg($runner),
        [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w']
        ],
        $nodePipes,
        $projectRoot,
        array_merge($environment, [
            'BASE_URL' => $baseUrl,
            'EXPECTED_SANITARY_COUNT' => (string)$expectedCount,
            'MACHINE_CODE' => $machineCode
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

    $assert(
        $nodeExit === 0,
        'El runner Chromium completa el login real y la navegación sin errores',
        trim($nodeErr !== '' ? $nodeErr : $nodeOut)
    );

    $nodeResult = null;
    foreach (preg_split('/\R/', $nodeOut) ?: [] as $line) {
        if (str_starts_with($line, 'VENDGUARD_E2E_RESULT=')) {
            $decoded = json_decode(substr($line, strlen('VENDGUARD_E2E_RESULT=')), true);
            $nodeResult = is_array($decoded) ? $decoded : null;
        }
    }

    $assert($nodeResult !== null, 'El runner devuelve el resultado estructurado de la UI real');

    if ($nodeResult !== null) {
        $assert(
            ($nodeResult['bannerCount'] ?? null) === $expectedCount,
            'El banner sanitario de la UI real muestra el contador esperado',
            'banner=' . json_encode($nodeResult['bannerText'] ?? null)
        );
        $assert(
            ($nodeResult['apiStatus'] ?? null) === 200
            && ($nodeResult['apiCount'] ?? null) === $expectedCount,
            'La consulta autenticada del navegador a la API real coincide con el banner',
            'api=' . json_encode($nodeResult['apiCount'] ?? null)
        );
        $assert(
            ($nodeResult['uiRequestSeen'] ?? false) === true,
            'La UI cargó el informe desde la API real, no desde el arnés simulado'
        );
        $assert(
            ($nodeResult['machineInTable'] ?? true) === false,
            'La cuarentena sin actividad no aparece en la tabla by_machine (Q3)'
        );
    }
} catch (Throwable $exception) {
    $fatalError = $exception->getMessage();
    echo "  [FAIL] {$fatalError}\n";
    $failures++;
} finally {
    if ($pdo !== null && $machineId > 0) {
        try {
            $pdo->prepare("UPDATE machines SET is_active = FALSE, sanitary_status = 'OK' WHERE id = ?")->execute([$machineId]);
        } catch (Throwable $cleanupError) {
            echo "  [WARN] No se pudo retirar la máquina E2E: {$cleanupError->getMessage()}\n";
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
echo " VENDGUARD · E2E real de la alerta sanitaria M42\n";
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

echo " RESULTADO: 100% EN VERDE. BANNER VALIDADO CONTRA LA API REAL.\n";
echo "======================================================================\n";
exit(0);
