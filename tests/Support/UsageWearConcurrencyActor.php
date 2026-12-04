<?php

declare(strict_types=1);

/**
 * UsageWearConcurrencyActor · T-UWM-11
 *
 * Proceso externo que compite con otra conexión real por la creación de una
 * orden `USAGE_WEAR` o por la inserción de una lectura de contador. Cada actor
 * abre su propio PDO, fija su `application_name` y espera una barrera común
 * antes de entrar en el servicio real.
 *
 * Modos:
 *   - `issue_order`: `UsageWearEvaluationService::issueManualOrder()`.
 *   - `record_reading`: `MachineUsageReadingService::recordManualReading()`.
 *
 * Uso interno (lo invoca `tests/integration/UsageWearConcurrencyTest.php`):
 *   php tests/Support/UsageWearConcurrencyActor.php \
 *     <schema> <mode> <machineId> <actorId> <actorName> <role> \
 *     <applicationName> <readyFile> <startFile> <resultFile> <payloadJson>
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';

use VendGuard\Application\Service\UsageWearEvaluationService;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Exception\UsageWearForbiddenException;
use VendGuard\Core\Domain\Exception\UsageWearValidationException;
use VendGuard\Infrastructure\UsageWearIntegrationFactory;

if ($argc < 12) {
    fwrite(
        STDERR,
        "Uso: php UsageWearConcurrencyActor.php <schema> <mode> <machineId> <actorId> <actorName> "
        . "<role> <applicationName> <readyFile> <startFile> <resultFile> <payloadJson>\n"
    );
    exit(2);
}

$schema = (string)$argv[1];
$mode = (string)$argv[2];
$machineId = (int)$argv[3];
$actorId = (int)$argv[4];
$actorName = (string)$argv[5];
$role = (string)$argv[6];
$applicationName = (string)$argv[7];
$readyFile = (string)$argv[8];
$startFile = (string)$argv[9];
$resultFile = (string)$argv[10];

if (preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $schema) !== 1) {
    file_put_contents($resultFile, json_encode(['ok' => false, 'fatal' => 'schema inválido']));
    exit(2);
}

$payload = [];
try {
    $decoded = json_decode((string)$argv[11], true, 512, JSON_THROW_ON_ERROR);
    $payload = is_array($decoded) ? $decoded : [];
} catch (Throwable $exception) {
    file_put_contents($resultFile, json_encode(['ok' => false, 'fatal' => 'payload inválido: ' . $exception->getMessage()]));
    exit(2);
}

$writeResult = static function (array $result) use ($resultFile): never {
    file_put_contents($resultFile, json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    exit(isset($result['fatal']) ? 1 : 0);
};

$dsn = getenv('PG_TEST_DSN');
if ($dsn === false || trim($dsn) === '') {
    $writeResult(['ok' => false, 'fatal' => 'falta PG_TEST_DSN']);
}

$pdo = null;

try {
    $pdo = new PDO((string)$dsn, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('SET search_path TO ' . $schema . ', public');
    $pdo->exec('SET application_name TO ' . $pdo->quote($applicationName));

    file_put_contents($readyFile, 'ready');

    $startDeadline = microtime(true) + 10.0;
    while (!is_file($startFile) && microtime(true) < $startDeadline) {
        usleep(20_000);
    }
    if (!is_file($startFile)) {
        $writeResult(['ok' => false, 'fatal' => 'el padre no liberó la barrera de salida']);
    }

    if ($mode === 'issue_order') {
        /** @var UsageWearEvaluationService $service */
        $service = UsageWearIntegrationFactory::evaluator($pdo);
        $now = isset($payload['now']) && trim((string)$payload['now']) !== ''
            ? new DateTimeImmutable((string)$payload['now'])
            : null;
        $result = $service->issueManualOrder($machineId, $actorId, $role, $actorName, $now);

        $writeResult([
            'ok' => true,
            'action' => (string)($result['action'] ?? ''),
            'preventive_order_id' => (int)($result['preventive_order_id'] ?? 0),
            'order_code' => (string)($result['order_code'] ?? ''),
            'items' => (int)($result['items'] ?? 0),
        ]);
    }

    if ($mode === 'record_reading') {
        $service = UsageWearIntegrationFactory::readingService($pdo);
        $result = $service->recordManualReading([
            'machine_id' => $machineId,
            'counter_value' => (int)($payload['counter_value'] ?? 0),
            'captured_at' => (string)($payload['captured_at'] ?? ''),
            'client_mutation_id' => (string)($payload['client_mutation_id'] ?? ''),
            'notes' => (string)($payload['notes'] ?? 'Lectura de carrera T-UWM-11.'),
        ], $actorId, $role, $actorName);

        $reading = $result['reading'];
        $writeResult([
            'ok' => true,
            'reading_id' => (int)$reading->getId(),
            'reading_code' => $reading->getReadingCode(),
            'idempotent_replay' => (bool)($result['idempotent_replay'] ?? false),
            'state_updates' => (int)($result['state_updates'] ?? 0),
            'delta_cycles' => $reading->getDeltaCycles(),
        ]);
    }

    $writeResult(['ok' => false, 'fatal' => 'modo desconocido: ' . $mode]);
} catch (UsageWearConflictException | UsageWearValidationException | UsageWearForbiddenException $exception) {
    $writeResult([
        'ok' => false,
        'code' => $exception->getErrorCode(),
        'http' => $exception->getHttpStatusCode(),
        'message' => $exception->getMessage(),
    ]);
} catch (PDOException $exception) {
    $writeResult([
        'ok' => false,
        'sqlstate' => (string)$exception->getCode(),
        'message' => $exception->getMessage(),
    ]);
} catch (Throwable $exception) {
    $writeResult([
        'ok' => false,
        'fatal' => $exception::class . ': ' . $exception->getMessage(),
    ]);
}
