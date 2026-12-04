<?php

declare(strict_types=1);

/**
 * UsageWearApiTest · T-UWM-10
 *
 * Certifica la capa HTTP del mantenimiento preventivo por desgaste real
 * (Módulo 40, RF-02–RF-08, RNF-01–RNF-04, QA-1–QA-5, Art. V.4).
 *
 * QUÉ SE CERTIFICA, Y POR QUÉ ASÍ
 *
 *   1. **RBAC cruzado.** Las doce rutas de Coordinación exigen `COORDINATOR`;
 *      las tres de Técnico y las dos de Reponedor no aceptan roles ajenos.
 *   2. **Reglas.** Alta, listado filtrado, edición, baja/reactivación lógica,
 *      duplicado `409` y repuesto inactivo `422`.
 *   3. **Lecturas.** Alta manual, idempotencia, deriva futura `422`, retroceso
 *      `422`, anulación `ACTIVE → VOIDED`, repetición `409` y `404` canónicos.
 *   4. **Consola.** Overview, ficha paginada y CSV UTF-8 BOM con `;`.
 *   5. **Órdenes.** Emisión manual, compatibilidad `claim` M05, detalle sin
 *      costes con stock M18, inicio, cierre por dictamen, cancelación lógica y
 *      reseteo auditado.
 *   6. **Reponedor.** Última lectura ACTIVE y captura dentro del perímetro;
 *      fuera de sus zonas responde `403`.
 *
 * AISLAMIENTO: usa la máquina `VEND-0101`, reglas `UWM10_%`, lecturas con
 * `client_mutation_id` `uwm10-%` y órdenes creadas después del snapshot. El
 * `finally` purga ítems, estados, lecturas, órdenes, outbox y reglas con la
 * ventana de purga del arnés; no toca filas maestras ni semillas del Módulo 40.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';

use VendGuard\Application\Service\AuthService;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoMachineUsageReadingRepository;
use VendGuard\Infrastructure\Repository\PdoPreventiveOrderRepository;
use VendGuard\Infrastructure\Repository\PdoUsageWearGateway;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Routing\AppRouter;

echo "======================================================================\n";
echo " VendGuard · Integración · UsageWearApiTest (T-UWM-10)\n";
echo "======================================================================\n\n";

$pdo = ConnectionFactory::getConnection();
$router = AppRouter::create();
$userRepo = new PdoUserRepository($pdo);
$authService = new AuthService(new \VendGuard\Infrastructure\Repository\PdoLocationRepository($pdo), $userRepo);
$readings = new PdoMachineUsageReadingRepository($pdo);
$gateway = new PdoUsageWearGateway($pdo);

$failures = 0;
$assertions = 0;

$assert = function (string $caseTitle, bool $condition, string $message = '') use (&$failures, &$assertions): void {
    $assertions++;
    if ($condition) {
        echo "  [PASS] {$caseTitle}\n";
    } else {
        echo "  [FAIL] {$caseTitle}\n";
        if ($message !== '') {
            echo "         Motivo: {$message}\n";
        }
        $failures++;
    }
};

$dispatch = function (
    string $method,
    string $path,
    array $query = [],
    array $body = [],
    ?string $token = null,
    array $params = []
) use ($router): \VendGuard\Presentation\Http\Response {
    $headers = $token === null ? [] : ['Authorization' => 'Bearer ' . $token];
    $request = new Request($method, $path, $query, $body, $headers);
    if ($params !== []) {
        $request->setRouteParams($params);
    }

    return $router->dispatch($request);
};

$coordinator = $userRepo->findByEmail('coordinacion@vendguard.internal');
$technician = $userRepo->findByEmail('jordi.ruta@vendguard.internal');
$restocker = $userRepo->findByEmail('lucia.repostaje@vendguard.internal');
$assert(
    '0.1 Usuarios semilla de Coordinación, Técnico y Reponedor localizados',
    $coordinator !== null && $technician !== null && $restocker !== null
);
if ($coordinator === null || $technician === null || $restocker === null) {
    echo "ERROR CRÍTICO: no se pudieron resolver los usuarios semilla.\n";
    exit(1);
}

$coordToken = $authService->generateInternalToken($coordinator);
$techToken = $authService->generateInternalToken($technician);
$restockToken = $authService->generateInternalToken($restocker);

$machine = $pdo->query(
    "SELECT id, code, model FROM machines WHERE code = 'VEND-0101'"
)->fetch(PDO::FETCH_ASSOC);
$assert('0.2 Máquina base VEND-0101 localizada', is_array($machine));

if (!is_array($machine)) {
    echo "ERROR CRÍTICO: falta la máquina base.\n";
    exit(1);
}
$machineId = (int)$machine['id'];
$machineModel = (string)$machine['model'];

$techPerimeter = $gateway->findActorPerimeter($technician->getId(), $machineId);
$restockPerimeter = $gateway->findActorPerimeter($restocker->getId(), $machineId);
$assert(
    '0.3 Perímetros semilla: técnico y reponedor cubren VEND-0101',
    $techPerimeter !== null
        && ($techPerimeter['is_covered_technician'] ?? false) === true
        && $restockPerimeter !== null
        && ($restockPerimeter['is_covered_restocker'] ?? false) === true
);

$outsideTechMachineId = null;
foreach ($pdo->query('SELECT id FROM machines WHERE is_active = TRUE AND deleted_at IS NULL ORDER BY id')->fetchAll(PDO::FETCH_COLUMN) as $candidateId) {
    $perimeter = $gateway->findActorPerimeter($technician->getId(), (int)$candidateId);
    if ($perimeter !== null && ($perimeter['is_covered_technician'] ?? false) === false) {
        $outsideTechMachineId = (int)$candidateId;
        break;
    }
}
$assert('0.4 Existe una máquina fuera del perímetro del técnico para el 403', $outsideTechMachineId !== null);

$outsideRestockerMachineId = null;
foreach ($pdo->query('SELECT id FROM machines WHERE is_active = TRUE AND deleted_at IS NULL ORDER BY id')->fetchAll(PDO::FETCH_COLUMN) as $candidateId) {
    $perimeter = $gateway->findActorPerimeter($restocker->getId(), (int)$candidateId);
    if ($perimeter !== null && ($perimeter['is_covered_restocker'] ?? false) === false) {
        $outsideRestockerMachineId = (int)$candidateId;
        break;
    }
}
$assert('0.5 Existe una máquina fuera del perímetro del reponedor para el 403', $outsideRestockerMachineId !== null);

$maxOrderId = (int)$pdo->query('SELECT COALESCE(MAX(id), 0) FROM preventive_orders')->fetchColumn();

$cleanup = static function () use ($pdo, $maxOrderId): void {
    TestDataCleaner::withPurgeWindow($pdo, static function () use ($pdo, $maxOrderId): void {
        $ruleIds = "SELECT id FROM machine_wear_component_rules WHERE component_code LIKE 'UWM10_%'";
        $orderIds = "SELECT id FROM preventive_orders WHERE id > {$maxOrderId} AND order_type = 'USAGE_WEAR'";

        $pdo->exec("DELETE FROM preventive_order_wear_items WHERE preventive_order_id IN ({$orderIds}) OR rule_id IN ({$ruleIds})");
        $pdo->exec("
            UPDATE machine_component_wear_states
               SET last_exact_reading_id = NULL,
                   last_exact_reading_at = NULL,
                   last_reading_id = NULL,
                   last_reading_at = NULL,
                   last_reset_order_id = NULL,
                   deferred_order_id = NULL
             WHERE rule_id IN ({$ruleIds})
        ");
        $pdo->exec("DELETE FROM notification_outbox WHERE dedup_key IN (SELECT 'usage_wear_order_' || id FROM preventive_orders WHERE id > {$maxOrderId} AND order_type = 'USAGE_WEAR')");
        $pdo->exec("DELETE FROM machine_component_wear_states WHERE rule_id IN ({$ruleIds})");
        $pdo->exec("DELETE FROM machine_usage_readings WHERE client_mutation_id LIKE 'uwm10-%'");
        $pdo->exec("DELETE FROM machine_restock_visits WHERE client_mutation_id LIKE 'uwm10-%'");
        $pdo->exec("DELETE FROM preventive_orders WHERE id > {$maxOrderId} AND order_type = 'USAGE_WEAR'");
        $pdo->exec("DELETE FROM machine_wear_component_rules WHERE component_code LIKE 'UWM10_%'");
    });
};

$cleanup();

try {
    // =================================================================
    // 1. RBAC cruzado
    // =================================================================
    echo "\n1. RBAC cruzado\n";

    $res = $dispatch('GET', '/api/coordinator/wear-rules');
    $assert('1.1 GET wear-rules anónimo => 401', $res->getStatusCode() === 401);

    $res = $dispatch('GET', '/api/coordinator/wear-rules', [], [], $techToken);
    $assert('1.2 GET wear-rules con Técnico => 403', $res->getStatusCode() === 403);

    $res = $dispatch('GET', '/api/coordinator/wear-rules', [], [], $restockToken);
    $assert('1.3 GET wear-rules con Reponedor => 403', $res->getStatusCode() === 403);

    $res = $dispatch('GET', '/api/coordinator/usage-wear/overview', [], [], $techToken);
    $assert('1.4 GET overview con Técnico => 403', $res->getStatusCode() === 403);

    $res = $dispatch('GET', '/api/coordinator/usage-wear/export-csv', [], [], $restockToken);
    $assert('1.5 GET export-csv con Reponedor => 403', $res->getStatusCode() === 403);

    $res = $dispatch('GET', '/api/technician/usage-wear/orders/1', [], [], $coordToken);
    $assert('1.6 GET orden USAGE_WEAR de Técnico con Coordinación => 403', $res->getStatusCode() === 403);

    $res = $dispatch('POST', '/api/technician/machines/1/usage-readings', [], [], $coordToken);
    $assert('1.7 POST lectura de Técnico con Coordinación => 403', $res->getStatusCode() === 403);

    $res = $dispatch('GET', '/api/restocker/machines/1/usage-readings', [], [], $coordToken);
    $assert('1.8 GET última lectura de Reponedor con Coordinación => 403', $res->getStatusCode() === 403);

    // =================================================================
    // 2. Reglas de desgaste
    // =================================================================
    echo "\n2. Reglas de desgaste\n";

    $res = $dispatch('POST', '/api/coordinator/wear-rules', [], [], $coordToken);
    $assert('2.1 Alta sin cuerpo => 422', $res->getStatusCode() === 422);

    $res = $dispatch('POST', '/api/coordinator/wear-rules', [], [
        'machine_model' => $machineModel,
        'component_code' => 'UWM10_API',
        'component_name' => 'Componente API UWM10',
        'cycle_limit' => 1000,
        'warning_threshold_pct' => 90,
        'max_interval_days' => 365,
        'notes' => 'Regla creada por UsageWearApiTest.',
    ], $coordToken);
    $createdRule = $res->getDecodedBody()['data']['rule'] ?? [];
    $ruleId = (int)($createdRule['id'] ?? 0);
    $assert(
        '2.2 POST wear-rules válido => 201 con regla activa',
        $res->getStatusCode() === 201 && $ruleId > 0 && ($createdRule['is_active'] ?? false) === true,
        (string)$res->getBody()
    );
    $assert(
        '2.3 El alta inicializa estados base del modelo',
        ($res->getDecodedBody()['data']['initialized_states'] ?? 0) >= 1
    );

    $res = $dispatch('POST', '/api/coordinator/wear-rules', [], [
        'machine_model' => $machineModel,
        'component_code' => 'UWM10_API',
        'component_name' => 'Duplicado UWM10',
        'cycle_limit' => 1000,
    ], $coordToken);
    $assert(
        '2.4 Regla duplicada => 409 WEAR_RULE_ALREADY_EXISTS',
        $res->getStatusCode() === 409
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'WEAR_RULE_ALREADY_EXISTS'
    );

    $res = $dispatch('POST', '/api/coordinator/wear-rules', [], [
        'machine_model' => $machineModel,
        'component_code' => 'UWM10_BAD',
        'component_name' => 'Repuesto inexistente UWM10',
        'cycle_limit' => 1000,
        'spare_part_id' => 999999999,
    ], $coordToken);
    $assert(
        '2.5 Repuesto inexistente => 422 INVALID_SPARE_PART',
        $res->getStatusCode() === 422
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'INVALID_SPARE_PART'
    );

    $res = $dispatch('GET', '/api/coordinator/wear-rules', [
        'model_key' => $machineModel,
        'is_active' => 'true',
        'page' => '1',
        'per_page' => '50',
    ], [], $coordToken);
    $list = $res->getDecodedBody()['data']['items'] ?? [];
    $assert(
        '2.6 GET wear-rules filtrado => 200 e incluye la regla',
        $res->getStatusCode() === 200
            && is_array($list)
            && in_array($ruleId, array_map(static fn (array $row): int => (int)$row['id'], $list), true)
    );

    $res = $dispatch('PUT', "/api/coordinator/wear-rules/{$ruleId}", [], [
        'cycle_limit' => 1200,
        'warning_threshold_pct' => 90,
    ], $coordToken, ['id' => (string)$ruleId]);
    $assert(
        '2.7 PUT wear-rules/{id} => 200 con límite actualizado',
        $res->getStatusCode() === 200
            && ($res->getDecodedBody()['data']['rule']['cycle_limit'] ?? 0) === 1200
    );

    $res = $dispatch('PUT', "/api/coordinator/wear-rules/{$ruleId}", [], [
        'machine_model' => 'Modelo ajeno UWM10',
    ], $coordToken, ['id' => (string)$ruleId]);
    $assert(
        '2.7a PUT cambia el modelo de una regla activa => 409 WEAR_RULE_IDENTITY_IMMUTABLE',
        $res->getStatusCode() === 409
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'WEAR_RULE_IDENTITY_IMMUTABLE'
    );

    $res = $dispatch('PUT', "/api/coordinator/wear-rules/{$ruleId}", [], [
        'component_code' => 'UWM10_OTHER',
    ], $coordToken, ['id' => (string)$ruleId]);
    $assert(
        '2.7b PUT cambia el componente de una regla activa => 409 WEAR_RULE_IDENTITY_IMMUTABLE',
        $res->getStatusCode() === 409
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'WEAR_RULE_IDENTITY_IMMUTABLE'
    );

    $res = $dispatch('PUT', '/api/coordinator/wear-rules/999999999', [], ['cycle_limit' => 10], $coordToken, ['id' => '999999999']);
    $assert('2.8 PUT regla inexistente => 404', $res->getStatusCode() === 404);

    $res = $dispatch('PUT', "/api/coordinator/wear-rules/{$ruleId}", [], ['is_active' => false], $coordToken, ['id' => (string)$ruleId]);
    $assert(
        '2.9 PUT is_active=false => 200 baja lógica',
        $res->getStatusCode() === 200
            && ($res->getDecodedBody()['data']['rule']['is_active'] ?? true) === false
    );

    $res = $dispatch('PUT', "/api/coordinator/wear-rules/{$ruleId}", [], ['is_active' => true], $coordToken, ['id' => (string)$ruleId]);
    $assert(
        '2.10 PUT is_active=true => 200 reactivación',
        $res->getStatusCode() === 200
            && ($res->getDecodedBody()['data']['rule']['is_active'] ?? false) === true
    );

    // =================================================================
    // 3. Lecturas manuales de Coordinación
    // =================================================================
    echo "\n3. Lecturas manuales de Coordinación\n";

    $latestBefore = $readings->findLatestActiveByMachine($machineId);
    $baseCounter = $latestBefore?->getCounterValue() ?? 5000;
    $coordMutation = 'uwm10-coord-' . bin2hex(random_bytes(4));
    $capturedAt = (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m-d H:i:sP');

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $baseCounter + 50,
        'captured_at' => $capturedAt,
        'notes' => 'Lectura de certificación T-UWM-10.',
        'client_mutation_id' => $coordMutation,
    ], $coordToken, ['machineId' => (string)$machineId]);
    $firstReading = $res->getDecodedBody()['data']['reading'] ?? [];
    $firstReadingId = (int)($firstReading['id'] ?? 0);
    $assert(
        '3.1 POST lectura de Coordinación => 201 ACTIVE',
        $res->getStatusCode() === 201
            && $firstReadingId > 0
            && ($firstReading['status'] ?? '') === 'ACTIVE',
        (string)$res->getBody()
    );

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $baseCounter + 50,
        'captured_at' => $capturedAt,
        'notes' => 'Lectura de certificación T-UWM-10.',
        'client_mutation_id' => $coordMutation,
    ], $coordToken, ['machineId' => (string)$machineId]);
    $assert(
        '3.2 Replay idempotente => 200 con la misma lectura',
        $res->getStatusCode() === 200
            && ($res->getDecodedBody()['data']['idempotent_replay'] ?? false) === true
            && (int)($res->getDecodedBody()['data']['reading']['id'] ?? 0) === $firstReadingId
    );

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $baseCounter + 100,
        'captured_at' => $capturedAt,
        'client_mutation_id' => 'uwm10-coord-' . bin2hex(random_bytes(4)),
    ], $coordToken, ['machineId' => (string)$machineId]);
    $secondReadingId = (int)($res->getDecodedBody()['data']['reading']['id'] ?? 0);
    $assert('3.3 Segunda lectura no idempotente => 201', $res->getStatusCode() === 201 && $secondReadingId > 0);

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $baseCounter + 200,
        'captured_at' => (new DateTimeImmutable('now +10 minutes'))->format('Y-m-d H:i:sP'),
        'client_mutation_id' => 'uwm10-coord-' . bin2hex(random_bytes(4)),
    ], $coordToken, ['machineId' => (string)$machineId]);
    $assert(
        '3.4 captured_at futuro => 422 FUTURE_CAPTURED_AT_NOT_ALLOWED',
        $res->getStatusCode() === 422
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'FUTURE_CAPTURED_AT_NOT_ALLOWED'
    );

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $baseCounter + 10,
        'captured_at' => $capturedAt,
        'client_mutation_id' => 'uwm10-coord-' . bin2hex(random_bytes(4)),
    ], $coordToken, ['machineId' => (string)$machineId]);
    $assert(
        '3.5 Retroceso sin reseteo => 422 COUNTER_REGRESSION_REQUIRES_RESET',
        $res->getStatusCode() === 422
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'COUNTER_REGRESSION_REQUIRES_RESET'
    );

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $baseCounter + 5,
        'captured_at' => $capturedAt,
        'is_counter_reset' => true,
        'counter_reset_notes' => 'corto',
        'client_mutation_id' => 'uwm10-coord-' . bin2hex(random_bytes(4)),
    ], $coordToken, ['machineId' => (string)$machineId]);
    $assert(
        '3.6 Reseteo declarado con motivo corto => 422 COUNTER_RESET_NOTES_REQUIRED',
        $res->getStatusCode() === 422
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'COUNTER_RESET_NOTES_REQUIRED'
    );

    $res = $dispatch('POST', '/api/coordinator/machines/999999999/usage-readings', [], [
        'counter_value' => 1,
        'captured_at' => $capturedAt,
    ], $coordToken, ['machineId' => '999999999']);
    $assert('3.7 Lectura sobre máquina inexistente => 404', $res->getStatusCode() === 404);

    $res = $dispatch('POST', "/api/coordinator/usage-readings/{$secondReadingId}/void", [], [
        'void_reason' => 'corto',
    ], $coordToken, ['id' => (string)$secondReadingId]);
    $assert(
        '3.8 Anulación con motivo corto => 422 VOID_REASON_REQUIRED',
        $res->getStatusCode() === 422
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'VOID_REASON_REQUIRED'
    );

    $res = $dispatch('POST', "/api/coordinator/usage-readings/{$secondReadingId}/void", [], [
        'void_reason' => 'Error de tecleo detectado al revisar la captura del contador.',
    ], $coordToken, ['id' => (string)$secondReadingId]);
    $assert(
        '3.9 Anulación de lectura => 200 VOIDED',
        $res->getStatusCode() === 200
            && ($res->getDecodedBody()['data']['reading']['status'] ?? '') === 'VOIDED',
        (string)$res->getBody()
    );

    $res = $dispatch('POST', "/api/coordinator/usage-readings/{$secondReadingId}/void", [], [
        'void_reason' => 'Segundo intento de anulación sobre la misma lectura manual.',
    ], $coordToken, ['id' => (string)$secondReadingId]);
    $assert(
        '3.10 Reanulación => 409 USAGE_READING_ALREADY_VOIDED',
        $res->getStatusCode() === 409
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'USAGE_READING_ALREADY_VOIDED',
        (string)$res->getBody()
    );

    $res = $dispatch('POST', '/api/coordinator/usage-readings/999999999/void', [], [
        'void_reason' => 'Lectura inexistente usada para certificar el 404 canónico.',
    ], $coordToken, ['id' => '999999999']);
    $assert('3.11 Anulación de lectura inexistente => 404', $res->getStatusCode() === 404);

    // =================================================================
    // 4. Consola, ficha y CSV
    // =================================================================
    echo "\n4. Consola, ficha y CSV\n";

    $res = $dispatch('GET', '/api/coordinator/usage-wear/overview', [
        'machine_model_key' => $machineModel,
    ], [], $coordToken);
    $overview = $res->getDecodedBody()['data'] ?? [];
    $assert(
        '4.1 GET overview => 200 con KPIs de consola',
        $res->getStatusCode() === 200
            && isset($overview['kpis']['monitored_machines'])
            && is_array($overview['items'] ?? null)
    );

    $res = $dispatch('GET', "/api/coordinator/machines/{$machineId}/usage-wear", [
        'page' => '1',
        'per_page' => '10',
    ], [], $coordToken, ['machineId' => (string)$machineId]);
    $detail = $res->getDecodedBody()['data'] ?? [];
    $assert(
        '4.2 GET ficha de máquina => 200 con historial paginado',
        $res->getStatusCode() === 200
            && isset($detail['history'])
            && isset($detail['history_pagination']['total'])
            && is_array($detail['components'] ?? null)
    );

    $res = $dispatch('GET', '/api/coordinator/machines/999999999/usage-wear', [], [], $coordToken, ['machineId' => '999999999']);
    $assert('4.3 GET ficha de máquina inexistente => 404', $res->getStatusCode() === 404);

    $res = $dispatch('GET', '/api/coordinator/usage-wear/export-csv', [], [], $coordToken);
    $csv = $res->getBody();
    $assert(
        '4.4 GET export-csv => 200 text/csv',
        $res->getStatusCode() === 200
            && str_starts_with((string)$res->getHeader('Content-Type'), 'text/csv')
    );
    $assert(
        '4.5 CSV con BOM UTF-8, separador ; y cabecera de consola',
        str_starts_with($csv, "\xEF\xBB\xBF")
            && str_contains($csv, '"Máquina";"Sede";"Zona"')
            && str_contains($csv, ';'),
        'Inicio: ' . bin2hex(substr($csv, 0, 24))
    );

    // =================================================================
    // 5. Emisión, claim M05, detalle, inicio y cierre
    // =================================================================
    echo "\n5. Emisión y ciclo de la orden USAGE_WEAR\n";

    $pdo->prepare(
        'UPDATE machine_component_wear_states
            SET exact_cycles_since_reset = 1150,
                provisional_estimated_cycles = 0,
                has_exact_cycle_source = TRUE,
                last_reset_at = NOW() - INTERVAL \'10 days\',
                deferred_at_stage = NULL,
                deferred_at = NULL,
                deferred_reason = NULL,
                deferred_order_id = NULL
          WHERE machine_id = :machine_id AND rule_id = :rule_id'
    )->execute([':machine_id' => $machineId, ':rule_id' => $ruleId]);

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-wear/trigger", [], [], $coordToken, [
        'machineId' => (string)$machineId,
    ]);
    $trigger = $res->getDecodedBody()['data'] ?? [];
    $orderId = (int)($trigger['preventive_order_id'] ?? 0);
    $assert(
        '5.1 Emisión manual con alerta => 200 CREATED',
        $res->getStatusCode() === 200
            && ($trigger['action'] ?? '') === 'CREATED'
            && $orderId > 0,
        (string)$res->getBody()
    );

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-wear/trigger", [], [], $coordToken, [
        'machineId' => (string)$machineId,
    ]);
    $assert(
        '5.2 Emisión con orden abierta => 409 USAGE_WEAR_ORDER_ALREADY_OPEN',
        $res->getStatusCode() === 409
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'USAGE_WEAR_ORDER_ALREADY_OPEN'
    );

    $res = $dispatch('GET', "/api/technician/usage-wear/orders/{$orderId}", [], [], $techToken, ['id' => (string)$orderId]);
    $detail = $res->getDecodedBody()['data'] ?? [];
    $assert(
        '5.3 Detalle previo al claim => 200 reclamable y sin costes',
        $res->getStatusCode() === 200
            && ($detail['permissions']['can_claim'] ?? false) === true
            && array_key_exists('van_stock_quantity', $detail['wear_items'][0] ?? [])
            && !array_key_exists('spare_part_reference_cost', $detail['wear_items'][0] ?? []),
        (string)$res->getBody()
    );

    if ($outsideTechMachineId !== null) {
        $outsideMachine = $pdo->query(
            "SELECT location_id FROM machines WHERE id = {$outsideTechMachineId}"
        )->fetch(PDO::FETCH_ASSOC);
        $outsideOrder = (new PdoPreventiveOrderRepository($pdo))->create([
            'machine_id' => $outsideTechMachineId,
            'location_id' => (int)$outsideMachine['location_id'],
            'status' => 'PENDING_ASSIGNMENT',
            'order_type' => 'USAGE_WEAR',
            'scheduled_date' => date('Y-m-d'),
            'due_date' => date('Y-m-d', strtotime('+7 days')),
            'notes' => 'Regresión PR26-02: orden fuera del perímetro del técnico.',
        ]);
        $outsideOrderId = (int)$outsideOrder->getId();

        $res = $dispatch(
            'GET',
            '/api/technician/preventive/route',
            ['location_id' => (string)$outsideMachine['location_id']],
            [],
            $techToken
        );
        $routeIds = array_map(
            static fn (array $row): int => (int)($row['id'] ?? 0),
            $res->getDecodedBody()['data'] ?? []
        );
        $assert(
            '5.3a Ruta fuera de zona no expone USAGE_WEAR reclamable',
            $res->getStatusCode() === 200 && !in_array($outsideOrderId, $routeIds, true),
            (string)$res->getBody()
        );

        $res = $dispatch(
            'POST',
            "/api/technician/preventive/orders/{$outsideOrderId}/claim",
            [],
            [],
            $techToken,
            ['id' => (string)$outsideOrderId]
        );
        $assert(
            '5.3b Claim USAGE_WEAR fuera de zona => 403 MACHINE_OUTSIDE_TECHNICIAN_SCOPE',
            $res->getStatusCode() === 403
                && ($res->getDecodedBody()['error']['code'] ?? '') === 'MACHINE_OUTSIDE_TECHNICIAN_SCOPE',
            (string)$res->getBody()
        );

        $outsideAfter = (new PdoPreventiveOrderRepository($pdo))->findById($outsideOrderId);
        $assert(
            '5.3c La orden fuera de zona sigue pendiente y sin asignar',
            $outsideAfter !== null
                && $outsideAfter->getStatus() === 'PENDING_ASSIGNMENT'
                && $outsideAfter->getAssignedTechnicianId() === null
        );
    } else {
        echo "  [SKIP] 5.3a-5.3c sin máquina fuera del perímetro del técnico.\n";
    }

    $res = $dispatch('POST', "/api/technician/preventive/orders/{$orderId}/claim", [], [], $techToken, ['id' => (string)$orderId]);
    $claim = $res->getDecodedBody()['data'] ?? [];
    $assert(
        '5.4 Claim M05 compatible con USAGE_WEAR => 200 SCHEDULED',
        $res->getStatusCode() === 200
            && ($claim['status'] ?? '') === 'SCHEDULED'
            && ($claim['order']['order_type'] ?? '') === 'USAGE_WEAR',
        (string)$res->getBody()
    );

    $res = $dispatch('GET', '/api/technician/preventive/route', [], [], $techToken);
    $routeRows = $res->getDecodedBody()['data'] ?? [];
    $routeOrder = null;
    foreach ($routeRows as $row) {
        if ((int)($row['id'] ?? 0) === $orderId) {
            $routeOrder = $row;
            break;
        }
    }
    $assert(
        '5.5 Ruta preventiva M05 proyecta la orden con wear_items',
        $res->getStatusCode() === 200
            && $routeOrder !== null
            && is_array($routeOrder['wear_items'] ?? null)
            && $routeOrder['result'] === null
    );

    $res = $dispatch('POST', "/api/technician/usage-wear/orders/{$orderId}/start", [], [], $techToken, ['id' => (string)$orderId]);
    $assert(
        '5.6 Inicio USAGE_WEAR => 200 IN_INSPECTION',
        $res->getStatusCode() === 200
            && ($res->getDecodedBody()['data']['order']['status'] ?? '') === 'IN_INSPECTION'
    );

    $res = $dispatch('GET', "/api/technician/usage-wear/orders/{$orderId}", [], [], $techToken, ['id' => (string)$orderId]);
    $items = $res->getDecodedBody()['data']['wear_items'] ?? [];
    $pendingItems = array_values(array_filter($items, static fn (array $item): bool => ($item['outcome'] ?? '') === 'PENDING'));
    $assert(
        '5.7 Detalle en inspección => 200 con componentes PENDING',
        $res->getStatusCode() === 200 && $pendingItems !== []
    );

    $decisions = array_map(
        static fn (array $item): array => [
            'item_id' => (int)$item['id'],
            'outcome' => 'SERVICED_OR_REPLACED',
        ],
        $pendingItems
    );

    $res = $dispatch('POST', "/api/technician/usage-wear/orders/{$orderId}/complete", [], [
        'items' => $decisions,
        'notes' => 'Componentes revisados y sustituidos durante la certificación T-UWM-10.',
    ], $techToken, ['id' => (string)$orderId]);
    $completed = $res->getDecodedBody()['data'] ?? [];
    $assert(
        '5.8 Cierre con dictamen completo => 200 COMPLETED y result NULL',
        $res->getStatusCode() === 200
            && ($completed['order']['status'] ?? '') === 'COMPLETED'
            && array_key_exists('result', $completed['order'] ?? [])
            && $completed['order']['result'] === null
            && ($completed['closed_items'] ?? 0) === count($pendingItems),
        (string)$res->getBody()
    );
    $assert(
        '5.9 Los ítems cerrados dejan de estar PENDING',
        array_reduce(
            $completed['wear_items'] ?? [],
            static fn (bool $carry, array $item): bool => $carry && ($item['outcome'] ?? '') !== 'PENDING',
            true
        )
    );

    $res = $dispatch('POST', "/api/coordinator/usage-wear/orders/{$orderId}/cancel", [], [
        'cancellation_reason' => 'Intento de cancelación sobre una orden ya cerrada en campo.',
    ], $coordToken, ['id' => (string)$orderId]);
    $assert(
        '5.10 Cancelar orden cerrada => 409 USAGE_WEAR_ORDER_CANNOT_CANCEL',
        $res->getStatusCode() === 409
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'USAGE_WEAR_ORDER_CANNOT_CANCEL'
    );

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/wear/{$ruleId}/reset", [], [
        'reset_reason' => 'Reseteo auditado tras sustitución certificada del componente.',
    ], $coordToken, ['machineId' => (string)$machineId, 'ruleId' => (string)$ruleId]);
    $assert(
        '5.11 Reseteo manual auditado => 200 con contador a cero',
        $res->getStatusCode() === 200
            && (int)($res->getDecodedBody()['data']['state']['exact_cycles_since_reset'] ?? -1) === 0
    );
    $stateAfterReset = $pdo->query(
        "SELECT has_exact_cycle_source, last_exact_reading_id, last_exact_reading_at
           FROM machine_component_wear_states
          WHERE machine_id = {$machineId} AND rule_id = {$ruleId}"
    )->fetch(PDO::FETCH_ASSOC);
    $assert(
        '5.11a El reseteo manual retira el ancla exacta anterior',
        is_array($stateAfterReset)
            && (bool)$stateAfterReset['has_exact_cycle_source'] === false
            && $stateAfterReset['last_exact_reading_id'] === null
            && $stateAfterReset['last_exact_reading_at'] === null
    );

    $postResetCounter = $baseCounter + 150;
    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $postResetCounter,
        'captured_at' => (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m-d H:i:sP'),
        'client_mutation_id' => 'uwm10-post-reset-' . bin2hex(random_bytes(4)),
    ], $coordToken, ['machineId' => (string)$machineId]);
    $postResetReadingId = (int)($res->getDecodedBody()['data']['reading']['id'] ?? 0);
    $stateAfterFirstPostResetReading = $pdo->query(
        "SELECT exact_cycles_since_reset, last_exact_reading_id
           FROM machine_component_wear_states
          WHERE machine_id = {$machineId} AND rule_id = {$ruleId}"
    )->fetch(PDO::FETCH_ASSOC);
    $assert(
        '5.11b La primera lectura tras el reseteo reancla sin sumar ciclos previos',
        $res->getStatusCode() === 201
            && $postResetReadingId > 0
            && is_array($stateAfterFirstPostResetReading)
            && (int)$stateAfterFirstPostResetReading['exact_cycles_since_reset'] === 0
            && (int)$stateAfterFirstPostResetReading['last_exact_reading_id'] === $postResetReadingId
    );

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $postResetCounter + 10,
        'captured_at' => (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m-d H:i:sP'),
        'client_mutation_id' => 'uwm10-post-reset-next-' . bin2hex(random_bytes(4)),
    ], $coordToken, ['machineId' => (string)$machineId]);
    $stateAfterSecondPostResetReading = $pdo->query(
        "SELECT exact_cycles_since_reset
           FROM machine_component_wear_states
          WHERE machine_id = {$machineId} AND rule_id = {$ruleId}"
    )->fetchColumn();
    $assert(
        '5.11c La lectura siguiente suma solo los ciclos posteriores al reseteo',
        $res->getStatusCode() === 201
            && (int)$stateAfterSecondPostResetReading === 10
    );

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/wear/{$ruleId}/reset", [], [
        'reset_reason' => 'x',
    ], $coordToken, ['machineId' => (string)$machineId, 'ruleId' => (string)$ruleId]);
    $assert(
        '5.12 Reseteo con motivo insuficiente => 422 RESET_REASON_REQUIRED',
        $res->getStatusCode() === 422
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'RESET_REASON_REQUIRED'
    );

    $pdo->prepare(
        'UPDATE machine_component_wear_states
            SET exact_cycles_since_reset = 1150,
                provisional_estimated_cycles = 0,
                has_exact_cycle_source = TRUE,
                last_reset_at = NOW() - INTERVAL \'10 days\'
          WHERE machine_id = :machine_id AND rule_id = :rule_id'
    )->execute([':machine_id' => $machineId, ':rule_id' => $ruleId]);

    $res = $dispatch('POST', "/api/coordinator/machines/{$machineId}/usage-wear/trigger", [], [], $coordToken, [
        'machineId' => (string)$machineId,
    ]);
    $secondOrderId = (int)($res->getDecodedBody()['data']['preventive_order_id'] ?? 0);
    $assert('5.13 Segunda emisión manual => 200 CREATED', $res->getStatusCode() === 200 && $secondOrderId > 0);

    $res = $dispatch('POST', "/api/coordinator/usage-wear/orders/{$secondOrderId}/cancel", [], [
        'cancellation_reason' => 'Cancelación lógica certificada tras revisión administrativa.',
    ], $coordToken, ['id' => (string)$secondOrderId]);
    $cancelled = $res->getDecodedBody()['data'] ?? [];
    $assert(
        '5.14 Cancelación de orden no iniciada => 200 CANCELLED',
        $res->getStatusCode() === 200
            && ($cancelled['status'] ?? '') === 'CANCELLED'
            && ($cancelled['cancellation_reason'] ?? '') !== '',
        (string)$res->getBody()
    );

    $res = $dispatch('POST', "/api/coordinator/usage-wear/orders/{$secondOrderId}/cancel", [], [
        'cancellation_reason' => 'Segundo intento sobre la orden ya cancelada lógicamente.',
    ], $coordToken, ['id' => (string)$secondOrderId]);
    $assert(
        '5.15 Recancelación => 409 USAGE_WEAR_ORDER_CANNOT_CANCEL',
        $res->getStatusCode() === 409
            && ($res->getDecodedBody()['error']['code'] ?? '') === 'USAGE_WEAR_ORDER_CANNOT_CANCEL',
        (string)$res->getBody()
    );

    // =================================================================
    // 6. Captura del Técnico y del Reponedor
    // =================================================================
    echo "\n6. Captura móvil del Técnico y del Reponedor\n";

    $techMutation = 'uwm10-tech-' . bin2hex(random_bytes(4));
    $latest = $readings->findLatestActiveByMachine($machineId);
    $techCounter = ($latest?->getCounterValue() ?? $baseCounter) + 20;
    $techCapturedAt = (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m-d H:i:sP');

    $res = $dispatch('POST', "/api/technician/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $techCounter,
        'captured_at' => $techCapturedAt,
        'client_mutation_id' => $techMutation,
    ], $techToken, ['machineId' => (string)$machineId]);
    $techReading = $res->getDecodedBody()['data']['reading'] ?? [];
    $assert(
        '6.1 POST lectura del Técnico => 201 MANUAL_TECHNICIAN',
        $res->getStatusCode() === 201
            && ($techReading['source'] ?? '') === 'MANUAL_TECHNICIAN',
        (string)$res->getBody()
    );

    $res = $dispatch('POST', "/api/technician/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $techCounter,
        'captured_at' => $techCapturedAt,
        'client_mutation_id' => $techMutation,
    ], $techToken, ['machineId' => (string)$machineId]);
    $assert(
        '6.2 Replay idempotente del Técnico => 200',
        $res->getStatusCode() === 200
            && ($res->getDecodedBody()['data']['idempotent_replay'] ?? false) === true
    );

    if ($outsideTechMachineId !== null) {
        $res = $dispatch('POST', "/api/technician/machines/{$outsideTechMachineId}/usage-readings", [], [
            'counter_value' => 1,
            'captured_at' => $techCapturedAt,
            'client_mutation_id' => 'uwm10-tech-' . bin2hex(random_bytes(4)),
        ], $techToken, ['machineId' => (string)$outsideTechMachineId]);
        $assert(
            '6.3 Lectura del Técnico fuera de perímetro => 403 MACHINE_OUTSIDE_TECHNICIAN_SCOPE',
            $res->getStatusCode() === 403
                && ($res->getDecodedBody()['error']['code'] ?? '') === 'MACHINE_OUTSIDE_TECHNICIAN_SCOPE'
        );
    } else {
        echo "  [SKIP] 6.3 sin máquina fuera del perímetro del técnico.\n";
    }

    $res = $dispatch('POST', '/api/technician/machines/999999999/usage-readings', [], [
        'counter_value' => 1,
        'captured_at' => $techCapturedAt,
    ], $techToken, ['machineId' => '999999999']);
    $assert('6.4 Lectura del Técnico sobre máquina inexistente => 404', $res->getStatusCode() === 404);

    $res = $dispatch('GET', "/api/restocker/machines/{$machineId}/usage-readings", [], [], $restockToken, [
        'machineId' => (string)$machineId,
    ]);
    $latestPayload = $res->getDecodedBody()['data'] ?? [];
    $assert(
        '6.5 GET última lectura del Reponedor => 200 sin costes',
        $res->getStatusCode() === 200
            && ($latestPayload['has_reading'] ?? false) === true
            && ($latestPayload['counter_value'] ?? -1) === $techCounter
            && !array_key_exists('delta_cycles', $latestPayload['reading'] ?? [])
    );

    $restockCounter = $techCounter + 20;
    $res = $dispatch('POST', "/api/restocker/machines/{$machineId}/usage-readings", [], [
        'counter_value' => $restockCounter,
        'captured_at' => (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m-d H:i:sP'),
        'client_mutation_id' => 'uwm10-restock-' . bin2hex(random_bytes(4)),
    ], $restockToken, ['machineId' => (string)$machineId]);
    $restockReading = $res->getDecodedBody()['data']['reading'] ?? [];
    $assert(
        '6.6 POST lectura del Reponedor => 201 ACTIVE sin auditoría',
        $res->getStatusCode() === 201
            && ($restockReading['status'] ?? '') === 'ACTIVE'
            && !array_key_exists('recorded_by', $restockReading),
        (string)$res->getBody()
    );

    $restockVisitMutation = 'uwm10-visit-' . bin2hex(random_bytes(4));
    $visitStmt = $pdo->prepare(
        "INSERT INTO machine_restock_visits (
            visit_code, machine_id, restocker_id, status, started_at, completed_at,
            cabin_temp_celsius, hygiene_checklist_json, precautionary_seal_applied, client_mutation_id
         ) VALUES (
            :visit_code, :machine_id, :restocker_id, 'COMPLETED', NOW(), NOW(),
            4.0, '{}'::jsonb, FALSE, :client_mutation_id
         ) RETURNING id"
    );
    $visitStmt->execute([
        ':visit_code' => 'MRV-2026-' . random_int(100000, 999999),
        ':machine_id' => $machineId,
        ':restocker_id' => $restocker->getId(),
        ':client_mutation_id' => $restockVisitMutation,
    ]);
    $estimatedVisitId = (int)$visitStmt->fetchColumn();
    $exactBeforeEstimateId = $readings->findLatestActiveExactByMachine($machineId)?->getId();
    $estimatedMutation = 'uwm10-estimated-' . bin2hex(random_bytes(4));
    $estimatedStmt = $pdo->prepare(
        "INSERT INTO machine_usage_readings (
            reading_code, machine_id, machine_code_snapshot, source, status,
            counter_value, previous_reading_id, delta_cycles, delta_source,
            is_estimated, restock_visit_id, recorded_by, recorded_by_role_snapshot,
            recorded_by_name_snapshot, client_mutation_id, captured_at
         ) VALUES (
            :reading_code, :machine_id, :machine_code, 'RESTOCK_ESTIMATED', 'ACTIVE',
            NULL, :previous_reading_id, 25, 'ESTIMATED_UNITS', TRUE, :restock_visit_id,
            :recorded_by, 'RESTOCKER', :recorded_by_name, :client_mutation_id, NOW() + INTERVAL '1 minute'
         )"
    );
    $estimatedStmt->execute([
        ':reading_code' => 'USR-2026-9899',
        ':machine_id' => $machineId,
        ':machine_code' => (string)$machine['code'],
        ':previous_reading_id' => $exactBeforeEstimateId,
        ':restock_visit_id' => $estimatedVisitId,
        ':recorded_by' => $restocker->getId(),
        ':recorded_by_name' => $restocker->getName(),
        ':client_mutation_id' => $estimatedMutation,
    ]);

    $res = $dispatch('GET', "/api/restocker/machines/{$machineId}/usage-readings", [], [], $restockToken, [
        'machineId' => (string)$machineId,
    ]);
    $latestAfterEstimate = $res->getDecodedBody()['data'] ?? [];
    $assert(
        '6.6a GET última lectura del Reponedor ignora una estimación posterior',
        $res->getStatusCode() === 200
            && ($latestAfterEstimate['counter_value'] ?? null) === $restockCounter
            && ($latestAfterEstimate['reading']['is_estimated'] ?? true) === false,
        (string)$res->getBody()
    );

    if ($outsideRestockerMachineId !== null) {
        $res = $dispatch('POST', "/api/restocker/machines/{$outsideRestockerMachineId}/usage-readings", [], [
            'counter_value' => 1,
            'captured_at' => $techCapturedAt,
            'client_mutation_id' => 'uwm10-restock-' . bin2hex(random_bytes(4)),
        ], $restockToken, ['machineId' => (string)$outsideRestockerMachineId]);
        $assert(
            '6.7 Lectura del Reponedor fuera de zona => 403 MACHINE_OUTSIDE_RESTOCKER_ZONES',
            $res->getStatusCode() === 403
                && ($res->getDecodedBody()['error']['code'] ?? '') === 'MACHINE_OUTSIDE_RESTOCKER_ZONES'
        );
    } else {
        echo "  [SKIP] 6.7 sin máquina fuera del perímetro del reponedor.\n";
    }

    $res = $dispatch('GET', '/api/restocker/machines/999999999/usage-readings', [], [], $restockToken, [
        'machineId' => '999999999',
    ]);
    $assert('6.8 GET última lectura sobre máquina inexistente => 404', $res->getStatusCode() === 404);

    // =================================================================
    // 7. Barrido programado (solo RBAC; no se ejecuta para no contaminar)
    // =================================================================
    echo "\n7. Barrido programado\n";

    $res = $dispatch('POST', '/api/coordinator/preventive-orders/generate-usage-wear', [], [], $techToken);
    $assert('7.1 POST generate-usage-wear con Técnico => 403', $res->getStatusCode() === 403);
} finally {
    $cleanup();
}

echo "\n======================================================================\n";
echo " Aserciones: {$assertions} · Fallos: {$failures}\n";
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
