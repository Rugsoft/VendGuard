<?php

declare(strict_types=1);

/**
 * UsageWearConstitutionalTest · T-UWM-11
 *
 * Certifica el blindaje constitucional del Módulo 40 sobre PostgreSQL real, el
 * router real y las proyecciones de dominio:
 *
 *   1. **Art. V.4 / QA-1.** Sede, QR y A4 no publican la orden `USAGE_WEAR` ni
 *      sus componentes, ciclos o costes; las superficies sanitarias M05 siguen
 *      filtrando `order_type <> 'USAGE_WEAR'`.
 *   2. **Art. V.4.** El Técnico recibe el detalle con stock M18 y sin coste; el
 *      Reponedor recibe la última lectura sin delta ni auditoría interna.
 *   3. **Art. II.2 / QA-1.** `claim`, `start` y `complete` de una orden
 *      `USAGE_WEAR` responden `409 SANITARY_QUARANTINE_BLOCKED` en cuarentena;
 *      el Reponedor queda bloqueado en cuarentena y en avería térmica abierta.
 *   4. **Art. II / QA-1.** Las KPIs y los contadores sanitarios M05 excluyen las
 *      órdenes `USAGE_WEAR`; `next_sanitary_inspection_due` permanece intacto
 *      tras completar una orden de desgaste.
 *   5. **Art. III.3 / QA-2.** La lectura solo admite `ACTIVE → VOIDED`; una vez
 *      anulada es terminal y no admite `UPDATE` ni `DELETE`. El dictamen de un
 *      ítem cerrado tampoco admite escrituras posteriores.
 *
 * CATEGORÍA: `new_engine`. Exige PostgreSQL y un esquema aislado; sin motor sale
 * con código 2. El esquema se retira con `CASCADE` en el `finally`.
 *
 * Uso:
 *   source deploy/local/postgres/.env.battery && php tests/integration/UsageWearConstitutionalTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';

use VendGuard\Application\Service\AuthService;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Http\Response;
use VendGuard\Presentation\Routing\AppRouter;

const VENDGUARD_TEST_CATEGORY = 'new_engine';
const UWM11_CONST_SCHEMA = 't_uwm11_const';

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [PASS] ' : '  [FAIL] ') . $what . ($detail !== '' ? ' · ' . $detail : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

echo "======================================================================\n";
echo " VENDGUARD · T-UWM-11 · Blindaje constitucional del desgaste por uso\n";
echo " Categoría: new_engine (esquema aislado, sin residuo)\n";
echo "======================================================================\n";

try {
    $pdo = ConnectionFactory::getConnection();
    $pdo->query('SELECT 1');
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[CATEGORÍA NO EJECUTABLE] El motor no responde: " . $exception->getMessage() . "\n");
    exit(2);
}

$json = static fn (Response $response): array => $response->getDecodedBody() ?? [];
$data = static fn (Response $response): array => $json($response)['data'] ?? [];
$errorCode = static fn (Response $response): string => (string)($json($response)['error']['code'] ?? '');

$schemaReady = false;

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo, UWM11_CONST_SCHEMA);
    $schemaReady = true;
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    echo "\n--- Escenario aislado: usuarios, zona, sede, repuesto y ocho máquinas ---\n";

    $createUser = static function (string $suffix, string $role, string $name) use ($pdo): int {
        $stmt = $pdo->prepare(
            'INSERT INTO users (name, email, email_key, password_hash, role, operator_code, is_active, is_on_call)
             VALUES (:name, :email, :email_key, :hash, :role, :operator, TRUE, FALSE)
             RETURNING id'
        );
        $stmt->execute([
            ':name' => $name,
            ':email' => 'uwm11.const.' . $suffix . '@vendguard.internal',
            ':email_key' => 'uwm11.const.' . $suffix . '@vendguard.internal',
            ':hash' => password_hash('uwm11-const-' . $suffix, PASSWORD_BCRYPT, ['cost' => 4]),
            ':role' => $role,
            ':operator' => 'UW11-' . strtoupper($suffix),
        ]);

        return (int)$stmt->fetchColumn();
    };

    $coordinatorId = $createUser('coord', 'COORDINATOR', 'Coordinación UWM 11');
    $technicianId = $createUser('sat', 'TECHNICIAN', 'Técnico UWM 11');
    $restockerId = $createUser('repo', 'RESTOCKER', 'Reposición UWM 11');

    $zoneId = (int)$pdo->query(
        "INSERT INTO operational_zones (code, name, color_hex)
         VALUES ('ZONA-UWM11', 'Zona constitucional UWM', '#0f766e') RETURNING id"
    )->fetchColumn();

    $locationStmt = $pdo->prepare(
        'INSERT INTO locations (site_code, site_code_key, name, address, zone_id)
         VALUES (:site_code, :site_code_key, :name, :address, :zone_id) RETURNING id'
    );
    $locationStmt->execute([
        ':site_code' => 'SEDE-UWM11',
        ':site_code_key' => 'sede-uwm11',
        ':name' => 'Sede constitucional UWM',
        ':address' => 'Carrer del Desgaste 11, Barcelona',
        ':zone_id' => $zoneId,
    ]);
    $locationId = (int)$locationStmt->fetchColumn();

    $model = 'UWM11 Model';
    $modelKey = MachineWearComponentRule::normalizeModelKey($model);
    $dueDate = '2027-06-15';

    $createMachine = static function (string $code) use ($pdo, $locationId, $model, $dueDate): int {
        $stmt = $pdo->prepare(
            'INSERT INTO machines (location_id, code, model, machine_type, floor_wing, next_sanitary_inspection_due)
             VALUES (:location_id, :code, :model, :machine_type, :floor_wing, :due) RETURNING id'
        );
        $stmt->execute([
            ':location_id' => $locationId,
            ':code' => $code,
            ':model' => $model,
            ':machine_type' => 'SNACKS',
            ':floor_wing' => 'Planta baja',
            ':due' => $dueDate,
        ]);

        return (int)$stmt->fetchColumn();
    };

    $normalMachineId = $createMachine('UWM11-CONST-NORMAL');
    $kpiMachineId = $createMachine('UWM11-CONST-KPI');
    $claimMachineId = $createMachine('UWM11-CONST-CLAIM');
    $startMachineId = $createMachine('UWM11-CONST-START');
    $completeMachineId = $createMachine('UWM11-CONST-COMPLETE');
    $readingQuarantineMachineId = $createMachine('UWM11-CONST-READ-Q');
    $readingThermalMachineId = $createMachine('UWM11-CONST-READ-T');
    $technicalQuarantineMachineId = $createMachine('UWM11-CONST-TECH-Q');

    $pdo->prepare(
        "INSERT INTO restocker_zone_assignments (restocker_id, zone_id, role_in_zone, is_primary)
         VALUES (:restocker_id, :zone_id, 'PRIMARY', TRUE)"
    )->execute([':restocker_id' => $restockerId, ':zone_id' => $zoneId]);
    $pdo->prepare(
        'INSERT INTO technician_zone_assignments (technician_id, zone_id, is_primary)
         VALUES (:technician_id, :zone_id, TRUE)'
    )->execute([':technician_id' => $technicianId, ':zone_id' => $zoneId]);

    $sparePartId = (int)$pdo->query(
        "INSERT INTO spare_parts (part_code, name, category, manufacturer, reference_cost)
         VALUES ('SP-UWM11-COST', 'Bomba UWM11 con coste certificado', 'OTHER', 'VendGuard', 37.50)
         RETURNING id"
    )->fetchColumn();

    $rule = PostgresFixtureBuilder::insertWearRule($pdo, $modelKey, 'UWM11_PUMP', [
        'machine_model' => $model,
        'component_name' => 'Bomba de agua UWM11',
        'cycle_limit' => 1000,
        'warning_threshold_pct' => 90,
        'max_interval_days' => 365,
        'spare_part_id' => $sparePartId,
    ]);
    $ruleId = (int)$rule['id'];

    $states = [];
    foreach ([$normalMachineId, $kpiMachineId, $claimMachineId, $startMachineId, $completeMachineId] as $machineId) {
        $states[$machineId] = (int)PostgresFixtureBuilder::insertWearState($pdo, $machineId, $ruleId, [
            'exact_cycles_since_reset' => 0,
            'provisional_estimated_cycles' => 950,
            'last_reset_at' => '2026-11-01 00:00:00+00',
        ])['id'];
    }

    $wearOrder = PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $normalMachineId,
        'UWM11-CONST-WEAR',
        'IN_INSPECTION',
        [
            'assigned_technician_id' => $technicianId,
            'due_date' => '2026-01-10',
            'scheduled_date' => '2026-01-08',
        ]
    );
    $wearOrderId = (int)$wearOrder['id'];
    $wearItem = PostgresFixtureBuilder::insertWearItem(
        $pdo,
        $wearOrderId,
        $states[$normalMachineId],
        $ruleId
    );
    $wearItemId = (int)$wearItem['id'];

    $kpiOrder = PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $kpiMachineId,
        'UWM11-CONST-KPI',
        'PENDING_ASSIGNMENT',
        ['due_date' => '2026-01-09']
    );
    PostgresFixtureBuilder::insertWearItem($pdo, (int)$kpiOrder['id'], $states[$kpiMachineId], $ruleId);

    PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $claimMachineId,
        'UWM11-CONST-CLAIM',
        'PENDING_ASSIGNMENT'
    );
    PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $startMachineId,
        'UWM11-CONST-START',
        'SCHEDULED',
        ['assigned_technician_id' => $technicianId]
    );
    $completeOrder = PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $completeMachineId,
        'UWM11-CONST-COMPLETE',
        'IN_INSPECTION',
        ['assigned_technician_id' => $technicianId]
    );
    $completeOrderId = (int)$completeOrder['id'];
    PostgresFixtureBuilder::insertWearItem(
        $pdo,
        $completeOrderId,
        $states[$completeMachineId],
        $ruleId
    );

    PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $kpiMachineId,
        'UWM11-CONST-ROUTINE',
        'PENDING_ASSIGNMENT',
        [
            'order_type' => 'ROUTINE',
            'due_date' => '2026-01-09',
            'notes' => 'Orden sanitaria M05 para certificar el filtro de KPIs.',
        ]
    );

    $pdo->prepare("UPDATE machines SET sanitary_status = 'QUARANTINE' WHERE id IN (:claim, :start, :complete, :read_q, :tech_q)")
        ->execute([
            ':claim' => $claimMachineId,
            ':start' => $startMachineId,
            ':complete' => $completeMachineId,
            ':read_q' => $readingQuarantineMachineId,
            ':tech_q' => $technicalQuarantineMachineId,
        ]);

    PostgresFixtureBuilder::insertIncident(
        $pdo,
        'TCK-UWM11-THERM',
        $locationId,
        $readingThermalMachineId,
        [
            'category' => 'TEMPERATURE_COLD',
            'status' => 'REGISTERED',
            'urgency' => 'HIGH',
            'description' => 'Rotura de frío abierta para certificar la guarda del Reponedor.',
        ]
    );

    $userRepo = new PdoUserRepository($pdo);
    $locationRepo = new PdoLocationRepository($pdo);
    $authService = new AuthService($locationRepo, $userRepo);
    $coordinatorToken = $authService->generateInternalToken($userRepo->findById($coordinatorId));
    $technicianToken = $authService->generateInternalToken($userRepo->findById($technicianId));
    $restockerToken = $authService->generateInternalToken($userRepo->findById($restockerId));
    $siteToken = $authService->generateSiteToken($locationRepo->findById($locationId));
    $router = AppRouter::create();

    $call = static function (
        string $method,
        string $path,
        array $body = [],
        ?string $token = null,
        array $query = [],
        array $headers = [],
        array $params = []
    ) use ($router): Response {
        $allHeaders = ['Content-Type' => 'application/json'] + $headers;
        if ($token !== null) {
            $allHeaders['Authorization'] = 'Bearer ' . $token;
        }
        $request = new Request($method, $path, $query, $body, $allHeaders);
        if ($params !== []) {
            $request->setRouteParams($params);
        }

        return $router->dispatch($request);
    };

    // =====================================================================
    // 1. Opacidad Sede / QR / A4 y superficies M05
    // =====================================================================
    echo "\n--- 1. Art. V.4 · opacidad de Sede, QR y A4 ---\n";

    $coordinatorOrders = $call('GET', '/api/coordinator/preventive/orders', [], $coordinatorToken);
    $coordinatorOrdersRaw = (string)$coordinatorOrders->getBody();
    $assert(
        '1.1 El listado preventivo M05 de Coordinación excluye la orden USAGE_WEAR',
        $coordinatorOrders->getStatusCode() === 200
            && !str_contains($coordinatorOrdersRaw, 'UWM11-CONST-WEAR')
            && str_contains($coordinatorOrdersRaw, 'UWM11-CONST-ROUTINE'),
        'status=' . $coordinatorOrders->getStatusCode()
    );

    $dashboard = $call('GET', '/api/coordinator/preventive/dashboard', [], $coordinatorToken);
    $dashboardData = $data($dashboard);
    $expectedExpired = (int)$pdo->query(
        "SELECT COUNT(*)
           FROM preventive_orders
          WHERE deleted_at IS NULL
            AND order_type <> 'USAGE_WEAR'
            AND (status = 'EXPIRED' OR (status IN ('PENDING_ASSIGNMENT', 'SCHEDULED') AND due_date < CURRENT_DATE))"
    )->fetchColumn();
    $wearExpired = (int)$pdo->query(
        "SELECT COUNT(*)
           FROM preventive_orders
          WHERE deleted_at IS NULL
            AND order_type = 'USAGE_WEAR'
            AND (status = 'EXPIRED' OR (status IN ('PENDING_ASSIGNMENT', 'SCHEDULED') AND due_date < CURRENT_DATE))"
    )->fetchColumn();
    $assert(
        '1.2 Las KPIs M05 de vencidas excluyen USAGE_WEAR',
        $dashboard->getStatusCode() === 200
            && $wearExpired >= 1
            && (int)($dashboardData['urgent_actions']['expired_orders_count'] ?? -1) === $expectedExpired,
        'wear=' . $wearExpired . ' dashboard=' . json_encode($dashboardData['urgent_actions'] ?? null)
    );

    $siteMachines = $call('GET', '/api/locations/SEDE-UWM11/machines', [], $siteToken);
    $siteSanitary = $call('GET', '/api/site/sanitary-status', [], $siteToken);
    $siteA4 = $call('GET', '/api/site/certificates/global', [], $siteToken, [], ['Accept' => 'text/html']);
    $qr = $call('GET', '/api/qr/scan/UWM11-CONST-NORMAL');
    $qrBatch = $call('GET', "/api/coordinator/locations/{$locationId}/qr-batch", [], $coordinatorToken, [], [], ['id' => (string)$locationId]);

    $publicPayloads = [
        'site_machines' => (string)$siteMachines->getBody(),
        'site_sanitary' => (string)$siteSanitary->getBody(),
        'site_a4' => (string)$siteA4->getBody(),
        'qr' => (string)$qr->getBody(),
        'qr_batch' => (string)$qrBatch->getBody(),
    ];
    $forbidden = [
        'UWM11-CONST-WEAR',
        'UWM11_PUMP',
        'USAGE_WEAR',
        'wear_items',
        'spare_part_reference_cost',
        'exact_cycles_since_reset',
    ];
    $leaks = [];
    foreach ($publicPayloads as $surface => $payload) {
        foreach ($forbidden as $needle) {
            if (str_contains($payload, $needle)) {
                $leaks[] = $surface . ':' . $needle;
            }
        }
    }
    $assert(
        '1.3 Sede, QR y A4 responden sin filtrar orden, componente, ciclos ni coste',
        $siteMachines->getStatusCode() === 200
            && $siteSanitary->getStatusCode() === 200
            && $siteA4->getStatusCode() === 200
            && $qr->getStatusCode() === 200
            && $qrBatch->getStatusCode() === 200
            && $leaks === [],
        'status=' . implode('/', [
            $siteMachines->getStatusCode(),
            $siteSanitary->getStatusCode(),
            $siteA4->getStatusCode(),
            $qr->getStatusCode(),
            $qrBatch->getStatusCode(),
        ]) . ' leaks=' . json_encode($leaks)
    );

    // =====================================================================
    // 2. Costes y proyecciones de campo
    // =====================================================================
    echo "\n--- 2. Art. V.4 · Técnico y Reponedor sin costes ni auditoría ---\n";

    $techDetail = $call(
        'GET',
        "/api/technician/usage-wear/orders/{$wearOrderId}",
        [],
        $technicianToken,
        [],
        [],
        ['id' => (string)$wearOrderId]
    );
    $techDetailRaw = (string)$techDetail->getBody();
    $techItems = $data($techDetail)['wear_items'] ?? [];
    $assert(
        '2.1 El detalle del Técnico no publica coste y sí stock M18',
        $techDetail->getStatusCode() === 200
            && $techItems !== []
            && array_key_exists('van_stock_quantity', $techItems[0])
            && !array_key_exists('spare_part_reference_cost', $techItems[0])
            && !str_contains($techDetailRaw, 'reference_cost'),
        'status=' . $techDetail->getStatusCode()
    );

    $capturedAt = (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m-d H:i:sP');
    $readingResponse = $call('POST', "/api/technician/machines/{$normalMachineId}/usage-readings", [
        'counter_value' => 1200,
        'captured_at' => $capturedAt,
        'client_mutation_id' => 'uwm11-const-reading-0001',
        'notes' => 'Lectura manual para certificar la proyección del Reponedor.',
    ], $technicianToken, [], [], ['machineId' => (string)$normalMachineId]);
    $readingId = (int)($data($readingResponse)['reading']['id'] ?? 0);
    $assert(
        '2.2 La lectura manual del Técnico se registra ACTIVE',
        $readingResponse->getStatusCode() === 201 && $readingId > 0,
        (string)$readingResponse->getBody()
    );

    $restockerReading = $call(
        'GET',
        "/api/restocker/machines/{$normalMachineId}/usage-readings",
        [],
        $restockerToken,
        [],
        [],
        ['machineId' => (string)$normalMachineId]
    );
    $restockerPayload = $data($restockerReading)['reading'] ?? [];
    $assert(
        '2.3 La última lectura del Reponedor oculta delta y auditoría interna',
        $restockerReading->getStatusCode() === 200
            && (int)($restockerPayload['counter_value'] ?? -1) === 1200
            && !array_key_exists('delta_cycles', $restockerPayload)
            && !array_key_exists('recorded_by', $restockerPayload)
            && !array_key_exists('spare_part_reference_cost', $restockerPayload),
        (string)$restockerReading->getBody()
    );

    // =====================================================================
    // 3. M05 intacto: KPIs y fecha sanitaria
    // =====================================================================
    echo "\n--- 3. Art. II · el desgaste no mueve el ciclo sanitario M05 ---\n";

    $dueBefore = (string)$pdo->query(
        "SELECT next_sanitary_inspection_due FROM machines WHERE id = {$normalMachineId}"
    )->fetchColumn();
    $pendingItemId = (int)$pdo->query(
        "SELECT id FROM preventive_order_wear_items
          WHERE preventive_order_id = {$wearOrderId} AND outcome = 'PENDING' LIMIT 1"
    )->fetchColumn();

    $completed = $call(
        'POST',
        "/api/technician/usage-wear/orders/{$wearOrderId}/complete",
        [
            'items' => [[
                'item_id' => $pendingItemId,
                'outcome' => 'SERVICED_OR_REPLACED',
                'technician_notes' => 'Bomba revisada y sustituida en la certificación constitucional.',
            ]],
            'notes' => 'Cierre de desgaste sin efecto sobre el ciclo sanitario M05.',
        ],
        $technicianToken,
        [],
        [],
        ['id' => (string)$wearOrderId]
    );
    $completedData = $data($completed);
    $dueAfter = (string)$pdo->query(
        "SELECT next_sanitary_inspection_due FROM machines WHERE id = {$normalMachineId}"
    )->fetchColumn();
    $assert(
        '3.1 La orden USAGE_WEAR se cierra con result NULL',
        $completed->getStatusCode() === 200
            && ($completedData['order']['status'] ?? '') === 'COMPLETED'
            && array_key_exists('result', $completedData['order'] ?? [])
            && $completedData['order']['result'] === null,
        (string)$completed->getBody()
    );
    $assert(
        '3.2 next_sanitary_inspection_due permanece intacto tras el cierre de desgaste',
        $dueBefore === $dueDate && $dueAfter === $dueBefore,
        'before=' . $dueBefore . ' after=' . $dueAfter
    );

    // =====================================================================
    // 4. Primacía sanitaria
    // =====================================================================
    echo "\n--- 4. Art. II.2 · cuarentena y avería térmica ---\n";

    $claim = $call(
        'POST',
        "/api/technician/preventive/orders/{$claimMachineId}/claim",
        [],
        $technicianToken,
        [],
        [],
        ['id' => (string)$claimMachineId]
    );
    $assert(
        '4.1 claim en cuarentena => 409 SANITARY_QUARANTINE_BLOCKED',
        $claim->getStatusCode() === 409
            && $errorCode($claim) === 'SANITARY_QUARANTINE_BLOCKED'
            && (string)$pdo->query("SELECT status FROM preventive_orders WHERE machine_id = {$claimMachineId}")->fetchColumn() === 'PENDING_ASSIGNMENT',
        (string)$claim->getBody()
    );

    $startOrderId = (int)$pdo->query(
        "SELECT id FROM preventive_orders WHERE machine_id = {$startMachineId} AND order_type = 'USAGE_WEAR'"
    )->fetchColumn();
    $start = $call(
        'POST',
        "/api/technician/usage-wear/orders/{$startOrderId}/start",
        [],
        $technicianToken,
        [],
        [],
        ['id' => (string)$startOrderId]
    );
    $assert(
        '4.2 start en cuarentena => 409 SANITARY_QUARANTINE_BLOCKED',
        $start->getStatusCode() === 409
            && $errorCode($start) === 'SANITARY_QUARANTINE_BLOCKED'
            && (string)$pdo->query("SELECT status FROM preventive_orders WHERE id = {$startOrderId}")->fetchColumn() === 'SCHEDULED',
        (string)$start->getBody()
    );

    $completeItemId = (int)$pdo->query(
        "SELECT id FROM preventive_order_wear_items
          WHERE preventive_order_id = {$completeOrderId} AND outcome = 'PENDING' LIMIT 1"
    )->fetchColumn();
    $complete = $call(
        'POST',
        "/api/technician/usage-wear/orders/{$completeOrderId}/complete",
        [
            'items' => [[
                'item_id' => $completeItemId,
                'outcome' => 'SERVICED_OR_REPLACED',
            ]],
        ],
        $technicianToken,
        [],
        [],
        ['id' => (string)$completeOrderId]
    );
    $assert(
        '4.3 complete en cuarentena => 409 SANITARY_QUARANTINE_BLOCKED',
        $complete->getStatusCode() === 409
            && $errorCode($complete) === 'SANITARY_QUARANTINE_BLOCKED'
            && (string)$pdo->query("SELECT status FROM preventive_orders WHERE id = {$completeOrderId}")->fetchColumn() === 'IN_INSPECTION',
        (string)$complete->getBody()
    );

    $restockerQuarantine = $call(
        'POST',
        "/api/restocker/machines/{$readingQuarantineMachineId}/usage-readings",
        [
            'counter_value' => 100,
            'captured_at' => $capturedAt,
            'client_mutation_id' => 'uwm11-const-restock-q-0001',
        ],
        $restockerToken,
        [],
        [],
        ['machineId' => (string)$readingQuarantineMachineId]
    );
    $assert(
        '4.4 El Reponedor no captura en cuarentena => 409 SANITARY_USAGE_READING_BLOCKED',
        $restockerQuarantine->getStatusCode() === 409
            && $errorCode($restockerQuarantine) === 'SANITARY_USAGE_READING_BLOCKED',
        (string)$restockerQuarantine->getBody()
    );

    $restockerThermal = $call(
        'POST',
        "/api/restocker/machines/{$readingThermalMachineId}/usage-readings",
        [
            'counter_value' => 100,
            'captured_at' => $capturedAt,
            'client_mutation_id' => 'uwm11-const-restock-t-0001',
        ],
        $restockerToken,
        [],
        [],
        ['machineId' => (string)$readingThermalMachineId]
    );
    $assert(
        '4.5 El Reponedor no captura con avería TEMPERATURE_COLD => 409 SANITARY_USAGE_READING_BLOCKED',
        $restockerThermal->getStatusCode() === 409
            && $errorCode($restockerThermal) === 'SANITARY_USAGE_READING_BLOCKED',
        (string)$restockerThermal->getBody()
    );

    $technicianQuarantine = $call(
        'POST',
        "/api/technician/machines/{$technicalQuarantineMachineId}/usage-readings",
        [
            'counter_value' => 50,
            'captured_at' => $capturedAt,
            'client_mutation_id' => 'uwm11-const-tech-q-0001',
        ],
        $technicianToken,
        [],
        [],
        ['machineId' => (string)$technicalQuarantineMachineId]
    );
    $assert(
        '4.6 El Técnico conserva la captura forense en cuarentena',
        $technicianQuarantine->getStatusCode() === 201,
        (string)$technicianQuarantine->getBody()
    );

    // =====================================================================
    // 5. Inmutabilidad ACTIVE → VOIDED y dictamen cerrado
    // =====================================================================
    echo "\n--- 5. Art. III.3 · inmutabilidad de lectura y dictamen ---\n";

    $void = $call(
        'POST',
        "/api/coordinator/usage-readings/{$readingId}/void",
        ['void_reason' => 'Error de tecleo detectado al revisar la captura del contador.'],
        $coordinatorToken,
        [],
        [],
        ['id' => (string)$readingId]
    );
    $assert(
        '5.1 La lectura manual admite ACTIVE → VOIDED',
        $void->getStatusCode() === 200
            && ($data($void)['reading']['status'] ?? '') === 'VOIDED',
        (string)$void->getBody()
    );

    $sqlRejected = static function (string $sql, string $needle) use ($pdo, $assert): void {
        try {
            $pdo->exec($sql);
            $assert('La base rechaza la escritura prohibida', false, 'sin excepción · ' . $sql);
        } catch (PDOException $exception) {
            $assert(
                'La base rechaza la escritura prohibida',
                str_contains($exception->getMessage(), $needle),
                $exception->getMessage()
            );
        }
    };

    $sqlRejected(
        "UPDATE machine_usage_readings SET status = 'ACTIVE' WHERE id = {$readingId}",
        'ART_III_3_USAGE_READING_TERMINAL'
    );
    $sqlRejected(
        "DELETE FROM machine_usage_readings WHERE id = {$readingId}",
        'ART_III_1_VIOLATION'
    );
    $sqlRejected(
        "UPDATE preventive_order_wear_items SET technician_notes = 'Reescritura posterior' WHERE id = {$wearItemId}",
        'ART_III_3_USAGE_WEAR_ITEM_IMMUTABLE'
    );

    $voidedRow = $pdo->query(
        "SELECT status, void_reason FROM machine_usage_readings WHERE id = {$readingId}"
    )->fetch(PDO::FETCH_ASSOC);
    $assert(
        '5.2 La lectura anulada conserva la fila y su motivo',
        is_array($voidedRow)
            && ($voidedRow['status'] ?? '') === 'VOIDED'
            && str_contains((string)($voidedRow['void_reason'] ?? ''), 'Error de tecleo')
    );

    $auditCount = (int)$pdo->query(
        "SELECT COUNT(*) FROM audit_log
          WHERE entity_type = 'MACHINE_USAGE_READING' AND entity_id = {$readingId}"
    )->fetchColumn();
    $assert(
        '5.3 La anulación deja rastro en audit_log',
        $auditCount >= 1,
        'audit_rows=' . $auditCount
    );
} catch (Throwable $exception) {
    echo "\n[ERROR INESPERADO]\n" . $exception->getMessage() . "\n";
    echo $exception->getTraceAsString() . "\n";
    $failures++;
} finally {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ($schemaReady && isset($pdo)) {
        try {
            PostgresFixtureBuilder::dropIsolationSchema($pdo, UWM11_CONST_SCHEMA);
        } catch (Throwable $cleanupException) {
            echo "\n[LIMPIEZA] No se pudo retirar el esquema aislado: " . $cleanupException->getMessage() . "\n";
            $failures++;
        }
    }
}

echo "\n======================================================================\n";
echo sprintf(" Aserciones: %d · Fallos: %d\n", $assertions, $failures);
echo $failures === 0
    ? " RESULTADO: 100% EN VERDE. T-UWM-11 (blindaje constitucional) CERTIFICADO.\n"
    : " RESULTADO: FALLOS DETECTADOS EN EL BLINDAJE CONSTITUCIONAL.\n";
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
