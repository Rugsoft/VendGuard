<?php

declare(strict_types=1);

/**
 * BatchRecallConcurrencyActor · actor externo de la prueba de concurrencia de
 * la retirada sanitaria de lotes (Módulo 41, T-BRC-11, RNF-01).
 *
 * Se ejecuta en un proceso aparte para competir de verdad por los cerrojos
 * `FOR UPDATE` del motor. El actor:
 *
 *   1. Abre su propia conexión PDO con `DATABASE_URL` (o `PG_TEST_DSN` si está
 *      declarado) y fija el `search_path`
 *      al esquema aislado de la suite.
 *   2. Avisa de que está listo y espera la señal de salida del padre, de modo
 *      que los dos actores crucen la puerta a la vez.
 *   3. Ejecuta el caso de uso real: activación de campaña, retirada unificada
 *      de máquina o visita M34.
 *   4. Publica en un JSON si ganó o el código y el estado HTTP del rechazo.
 *
 * Uso interno (lo invoca `tests/integration/BatchRecallConcurrencyTest.php`):
 *   php BatchRecallConcurrencyActor.php <schema> <operation> <applicationName> \
 *       <readyFile> <startFile> <resultFile> <payloadJson>
 *
 * Operaciones: `activate`, `execute-machine`, `visit`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';

use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\BatchRecallCampaignService;
use VendGuard\Application\Service\BatchRecallExecutionService;
use VendGuard\Application\Service\MachineRestockVisitService;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Infrastructure\Notification\NotificationOutboxEnqueuerFactory;
use VendGuard\Infrastructure\Database\PdoTransactionManager;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallCampaignRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallGateway;
use VendGuard\Infrastructure\Repository\PdoBatchRecallTargetRepository;
use VendGuard\Infrastructure\Repository\PdoInSituRestockVisitGateway;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoMachinePlanogramRepository;
use VendGuard\Infrastructure\Repository\PdoMachineRestockVisitRepository;
use VendGuard\Infrastructure\Repository\PdoProductLoadingOrderRepository;
use VendGuard\Infrastructure\Repository\PdoRestockerVanStockRepository;
use VendGuard\Infrastructure\Repository\PdoSanitarySpoilageRecordRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Infrastructure\Repository\PdoVendingProductRepository;

if ($argc < 8) {
    fwrite(
        STDERR,
        "Uso: php BatchRecallConcurrencyActor.php <schema> <operation> <applicationName> "
        . "<readyFile> <startFile> <resultFile> <payloadJson>\n"
    );
    exit(2);
}

$schema = (string)$argv[1];
$operation = (string)$argv[2];
$applicationName = (string)$argv[3];
$readyFile = (string)$argv[4];
$startFile = (string)$argv[5];
$resultFile = (string)$argv[6];

if (preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $schema) !== 1) {
    file_put_contents($resultFile, json_encode(['ok' => false, 'fatal' => 'schema inválido']));
    exit(2);
}

if (!in_array($operation, ['activate', 'execute-machine', 'visit'], true)) {
    file_put_contents($resultFile, json_encode(['ok' => false, 'fatal' => 'operación inválida']));
    exit(2);
}

$payload = [];
try {
    $decoded = json_decode((string)$argv[7], true, 512, JSON_THROW_ON_ERROR);
    $payload = is_array($decoded) ? $decoded : [];
} catch (Throwable $exception) {
    file_put_contents(
        $resultFile,
        json_encode(['ok' => false, 'fatal' => 'payload inválido: ' . $exception->getMessage()])
    );
    exit(2);
}

$writeResult = static function (array $result) use ($resultFile, $operation): never {
    file_put_contents($resultFile, json_encode(
        ['operation' => $operation] + $result,
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
    ));
    exit(isset($result['fatal']) ? 1 : 0);
};

$dsn = getenv('DATABASE_URL');
if ($dsn === false || trim((string)$dsn) === '') {
    $dsn = getenv('PG_TEST_DSN');
}
if ($dsn === false || trim((string)$dsn) === '') {
    $writeResult(['ok' => false, 'fatal' => 'falta DATABASE_URL o PG_TEST_DSN']);
}

$actor = is_array($payload['actor'] ?? null) ? $payload['actor'] : [];
$actorId = (int)($actor['id'] ?? 0);
$actorRole = strtoupper(trim((string)($actor['role'] ?? '')));
$actorName = trim((string)($actor['name'] ?? ''));
if ($actorId <= 0 || $actorRole === '' || $actorName === '') {
    $writeResult(['ok' => false, 'fatal' => 'actor incompleto']);
}

$pdo = null;

try {
    $pdo = new PDO((string)$dsn, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => true,
    ]);
    $pdo->exec('SET search_path TO ' . $schema . ', public');
    $pdo->exec('SET application_name TO ' . $pdo->quote($applicationName));
    $pdo->exec("SET statement_timeout TO '30s'");

    $audit = new AuditLogger(new PdoAuditLogRepository($pdo));
    $campaigns = new PdoBatchRecallCampaignRepository($pdo);
    $targets = new PdoBatchRecallTargetRepository($pdo);
    $gateway = new PdoBatchRecallGateway($pdo);

    file_put_contents($readyFile, 'ready');

    $startDeadline = microtime(true) + 10.0;
    while (!is_file($startFile) && microtime(true) < $startDeadline) {
        usleep(20_000);
    }

    if (!is_file($startFile)) {
        $writeResult(['ok' => false, 'fatal' => 'el padre no liberó la barrera de salida']);
    }

    if ($operation === 'activate') {
        $service = new BatchRecallCampaignService(
            $campaigns,
            $targets,
            $gateway,
            new PdoVendingProductRepository($pdo),
            new PdoUserRepository($pdo),
            new PdoLocationRepository($pdo),
            new PdoTransactionManager($pdo),
            NotificationOutboxEnqueuerFactory::create($pdo),
            $audit
        );
        $input = is_array($payload['campaign'] ?? null) ? $payload['campaign'] : [];
        $result = $service->createCampaign($input, $actorId, $actorRole, $actorName);

        $writeResult([
            'ok' => true,
            'campaign_id' => (int)($result['campaign']['id'] ?? 0),
            'recall_code' => (string)($result['campaign']['recall_code'] ?? ''),
            'status' => (string)($result['campaign']['status'] ?? ''),
        ]);
    }

    if ($operation === 'execute-machine') {
        $service = new BatchRecallExecutionService(
            $campaigns,
            $targets,
            $gateway,
            new PdoUserRepository($pdo),
            new PdoSanitarySpoilageRecordRepository($pdo),
            new PdoTransactionManager($pdo),
            $audit
        );
        $machineId = (int)($payload['machine_id'] ?? 0);
        $recallPayload = is_array($payload['recall_payload'] ?? null) ? $payload['recall_payload'] : [];
        $result = $service->executeMachineRecall($machineId, $recallPayload, $actorId, $actorRole, $actorName);

        $writeResult([
            'ok' => true,
            'record_code' => (string)($result['spoilage_record']['record_code'] ?? ''),
            'statuses' => array_values(array_map(
                static fn (array $target): string => (string)($target['status'] ?? ''),
                is_array($result['targets'] ?? null) ? $result['targets'] : []
            )),
        ]);
    }

    $visit = new MachineRestockVisitService(
        new PdoMachineRestockVisitRepository($pdo),
        new PdoMachinePlanogramRepository($pdo),
        new PdoRestockerVanStockRepository($pdo),
        new PdoInSituRestockVisitGateway($pdo),
        new PdoTransactionManager($pdo),
        $audit,
        null,
        null,
        null,
        null,
        null,
        null,
        $campaigns
    );
    $machineId = (int)($payload['machine_id'] ?? 0);
    $visitPayload = is_array($payload['visit_payload'] ?? null) ? $payload['visit_payload'] : [];
    $result = $visit->registerVisit($machineId, $visitPayload, [
        'id' => $actorId,
        'role' => $actorRole,
        'name' => $actorName,
    ]);
    $writeResult([
        'ok' => true,
        'visit_code' => (string)($result['visit_code'] ?? ''),
        'status' => (string)($result['status'] ?? ''),
    ]);
} catch (BatchRecallConflictException $exception) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }

    $writeResult([
        'ok' => false,
        'code' => $exception->getErrorCode(),
        'http' => $exception->getHttpStatusCode(),
        'message' => $exception->getMessage(),
    ]);
} catch (Throwable $exception) {
    if ($pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }

    $writeResult([
        'ok' => false,
        'fatal' => get_class($exception) . ': ' . $exception->getMessage(),
    ]);
}
