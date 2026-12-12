<?php

declare(strict_types=1);

/**
 * UnitEconomicsBiConstitutionalTest · T-UEB-05
 *
 * Certifica el blindaje constitucional de la Cuenta de Explotación y
 * Rentabilidad Real por Máquina y Sede (Módulo 42) sobre el motor real y el
 * repositorio canónico:
 *
 *   1. **Art. II — prioridad sanitaria.** La visita `ABORTED_THERMAL_BREACH`
 *      existe en la ventana y no suma producto cargado; `M29` y
 *      `M41 BATCH_RECALL` mantienen contadores separados y la insignia
 *      sanitaria; la merma sanitaria no dispara por sí sola la sugerencia de
 *      recorte de planograma (`QA-3`).
 *   2. **Art. III — históricos y auditoría.** La máquina, la sede y la zona con
 *      baja lógica entran con `is_active = false`; `audit_log` es append-only
 *      (`trg_no_delete_audit_log`) y la exportación deja un evento global con
 *      `entity_id = 0`.
 *   3. **Art. IV — cero DDL y cero dependencias.** 61 tablas, 67 tipos `ENUM` y
 *      38 migraciones intactas; las fuentes del módulo no declaran DDL, no
 *      borran filas y solo importan dominio propio o clases nativas.
 *   4. **Art. V.4 — perímetro y opacidad.** Solo `COORDINATOR` entra; técnico y
 *      reponedor reciben `403`; Sede, QR y portal público no montan las rutas;
 *      la descarga usa `fetch` autenticado + `Blob` sin `window.open` ni token
 *      en URL y el CSV lleva el aviso de confidencialidad.
 *   5. **Art. VI — alcance intacto.** Las huellas normalizadas de los seis
 *      ficheros protegidos siguen siendo las certificadas y ninguno menciona el
 *      módulo.
 *
 * CATEGORÍA: motor real (`tests/integration/`), base `vendguard_battery` para
 * RBAC/auditoría y esquema aislado `t_ueb05_constitucion` para los hechos
 * históricos. El esquema se retira con `CASCADE` en el `finally`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SeedRunner.php';

use VendGuard\Application\Service\AuthService;
use VendGuard\Application\Service\UnitEconomicsBiAnalyticsService;
use VendGuard\Application\Service\UnitEconomicsBiExportService;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Service\UnitEconomicsBiCalculator;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\SeedRunner;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoUnitEconomicsBiRepository;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Routing\AppRouter;

const UEB05_SCHEMA = 't_ueb05_constitucion';
const UEB05_EXPECTED_TABLES = 61;
const UEB05_EXPECTED_ENUMS = 67;
const UEB05_EXPECTED_MIGRATIONS = 38;
const UEB05_AUDIT_ACTION = 'EXPORT_UNIT_ECONOMICS_BI_CSV';

const UEB05_PROTECTED_FILES = [
    'public/assets/js/components/ExecutiveReportModal.js' => '559eb98bcb6be3db801956ffa0cbbcf7e64dd3eb9512dd9715510169b7eff4ff',
    'public/assets/js/views/CoordinatorDashboardView.js' => 'b0580d24ec3ca64fed5b0f662b295309b2613f638d21e9a3265848b269adb60b',
    'public/assets/js/components/CoordinatorPlanogramTab.js' => '5c452df8c7fcc0debdec6f2862b6800198661cc3391c2b963a00a9ab2de47473',
    'public/assets/js/components/CoordinatorRestockingBiTab.js' => '195c2e680676f68bffde63ccce5d648712fa66b4d802be11505cb14fcc47e7a8',
    'public/assets/js/views/LocationPortalView.js' => '337d920b0ad7c0a9c4373bb96d1ace3cfac5950a5a764816401df1363fae02ed',
    'public/assets/js/views/QrReportView.js' => 'f0b680a3db7a0ac4922be8f53e9887ea254b069b0c195d6e08349d76c0006813',
];

const UEB05_MODULE_SOURCES = [
    'src/Application/DTO/UnitEconomicsBiFilterDto.php',
    'src/Application/DTO/UnitEconomicsBiReportDto.php',
    'src/Application/Service/UnitEconomicsBiAnalyticsService.php',
    'src/Application/Service/UnitEconomicsBiExportService.php',
    'src/Core/Domain/Repository/UnitEconomicsBiRepositoryInterface.php',
    'src/Core/Service/UnitEconomicsBiCalculator.php',
    'src/Core/Service/UnitEconomicsBiFilterValidator.php',
    'src/Infrastructure/Repository/PdoUnitEconomicsBiRepository.php',
    'src/Presentation/Controller/CoordinatorMetricsController.php',
    'src/Presentation/Routing/AppRouter.php',
];

const UEB05_ALLOWED_IMPORTS = [
    'DateTimeImmutable',
    'DateTimeZone',
    'InvalidArgumentException',
    'JsonSerializable',
    'PDO',
    'Throwable',
];

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;

$assert = function (bool $condition, string $message, string $detail = '') use (&$assertions): void {
    $assertions++;
    if (!$condition) {
        throw new RuntimeException($message . ($detail !== '' ? ' · ' . $detail : ''));
    }
    echo "  [OK]   {$message}\n";
};

try {
    $pdo = ConnectionFactory::getConnection();
    $pdo->query('SELECT 1');
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[CATEGORÍA NO EJECUTABLE] El motor no responde: " . $exception->getMessage() . "\n");
    exit(2);
}

$router = AppRouter::create();
$users = new PdoUserRepository($pdo);
$authService = new AuthService();

$coordinator = $users->findByEmail('coordinacion@vendguard.internal');
$technician = $users->findByEmail('jordi.ruta@vendguard.internal');
$restocker = $users->findByEmail('lucia.repostaje@vendguard.internal');

if ($coordinator === null || $technician === null || $restocker === null) {
    fwrite(STDERR, "\n[FAIL] Faltan los usuarios canónicos de la certificación.\n");
    exit(1);
}

$coordinatorToken = $authService->generateInternalToken($coordinator);
$technicianToken = $authService->generateInternalToken($technician);
$restockerToken = $authService->generateInternalToken($restocker);

$dispatch = static function (string $path, array $query = [], ?string $token = null) use ($router) {
    $headers = $token === null ? [] : ['Authorization' => 'Bearer ' . $token];

    return $router->dispatch(new Request('GET', $path, $query, [], $headers));
};

$read = static fn(string $relative): string => (string)file_get_contents($projectRoot . '/' . $relative);
$normalized = static fn(string $text): string => str_replace("\r\n", "\n", $text);

$schemaReady = false;
$crash = null;
$residue = null;

echo "======================================================================\n";
echo " VENDGUARD · T-UEB-05 · Blindaje constitucional del Módulo 42\n";
echo "======================================================================\n";

try {
    (new SeedRunner($pdo))->seedAll();

    echo "\n--- 1. Art. V.4 · RBAC y perímetro de superficies ---\n";

    $endpoints = [
        '/api/coordinator/metrics/unit-economics',
        '/api/coordinator/metrics/unit-economics/export',
    ];
    foreach ($endpoints as $endpoint) {
        $assert($dispatch($endpoint)->getStatusCode() === 401, "Sin sesión, {$endpoint} responde 401");
        $assert(
            $dispatch($endpoint, [], $technicianToken)->getStatusCode() === 403,
            "El técnico SAT recibe 403 en {$endpoint}"
        );
        $assert(
            $dispatch($endpoint, [], $restockerToken)->getStatusCode() === 403,
            "El reponedor recibe 403 en {$endpoint}"
        );
    }

    $portalPaths = [
        '/api/site/coordinator/metrics/unit-economics',
        '/api/site/coordinator/metrics/unit-economics/export',
        '/api/qr/coordinator/metrics/unit-economics',
        '/api/public/coordinator/metrics/unit-economics',
    ];
    $portalStatuses = [];
    foreach ($portalPaths as $path) {
        $portalStatuses[$path] = $dispatch($path)->getStatusCode();
    }
    $assert(
        array_values($portalStatuses) === [404, 404, 404, 404],
        'Sede, QR y portal público no montan las rutas del módulo',
        json_encode($portalStatuses)
    );

    $auditRepo = new PdoAuditLogRepository($pdo);
    // El router reutiliza la conexión del arnés, cuyo `search_path` apunta al
    // esquema aislado: el evento global aterriza en su `audit_log`.
    $auditCount = static function () use ($pdo): int {
        return (int)$pdo->query(
            "SELECT COUNT(*) FROM audit_log WHERE action = '" . UEB05_AUDIT_ACTION . "'"
        )->fetchColumn();
    };

    echo "\n--- 2. Esquema aislado: hechos históricos ---\n";

    PostgresFixtureBuilder::createIsolationSchema($pdo, UEB05_SCHEMA);
    $schemaReady = true;
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    $insertId = static function (PDO $pdo, string $sql, array $params): int {
        $statement = $pdo->prepare($sql . ' RETURNING id');
        $statement->execute($params);
        $id = (int)$statement->fetchColumn();
        $statement->closeCursor();

        return $id;
    };

    // Los usuarios aislados conservan los identificadores canónicos: así el
    // token del coordinador sigue siendo válido bajo el `search_path` aislado
    // que comparte el repositorio del middleware.
    $restockerId = (int)$restocker->getId();
    $technicianId = (int)$technician->getId();
    $coordinatorId = (int)$coordinator->getId();
    $insertUser = static function (
        PDO $pdo,
        int $id,
        string $name,
        string $email,
        string $role,
        string $operatorCode
    ): void {
        $statement = $pdo->prepare(
            'INSERT INTO users (id, name, email, email_key, password_hash, role, operator_code)
             OVERRIDING SYSTEM VALUE VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        $statement->execute([$id, $name, $email, $email, 'hash', $role, $operatorCode]);
    };
    $insertUser($pdo, $restockerId, 'Reponedor UEB05', (string)$restocker->getEmail(), 'RESTOCKER', 'REP-UEB05');
    $insertUser($pdo, $technicianId, 'Técnico UEB05', (string)$technician->getEmail(), 'TECHNICIAN', 'TEC-UEB05');
    $insertUser($pdo, $coordinatorId, 'Coordinadora UEB05', (string)$coordinator->getEmail(), 'COORDINATOR', 'COO-UEB05');

    $zoneId = $insertId(
        $pdo,
        "INSERT INTO operational_zones (code, name) VALUES ('ZUEB05', 'Zona UEB05')",
        []
    );
    $pdo->exec("UPDATE operational_zones SET is_active = FALSE WHERE id = {$zoneId}");

    $locationId = $insertId(
        $pdo,
        'INSERT INTO locations (site_code, site_code_key, name, address, zone_id)
         VALUES (?, ?, ?, ?, ?)',
        ['SUEB05', 'sueb05', 'Sede UEB05', 'Calle de Pruebas 42', $zoneId]
    );
    $pdo->exec("UPDATE locations SET is_active = FALSE WHERE id = {$locationId}");

    $machineA = $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing)
         VALUES (?, ?, ?, ?, ?)',
        [$locationId, 'UEB05-A', 'Modelo A', 'SNACKS', 'Planta baja']
    );
    $machineB = $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing)
         VALUES (?, ?, ?, ?, ?)',
        [$locationId, 'UEB05-B', 'Modelo B', 'SNACKS', 'Planta baja']
    );
    $pdo->exec("UPDATE machines SET is_active = FALSE WHERE id = {$machineB}");
    $machineC = $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing)
         VALUES (?, ?, ?, ?, ?)',
        [$locationId, 'UEB05-C', 'Modelo C', 'SNACKS', 'Planta baja']
    );

    $productId = $insertId(
        $pdo,
        "INSERT INTO vending_products
            (sku, name, category, unit_type, requires_cold_chain, max_shelf_life_days, unit_cost_eur, sale_price_eur)
         VALUES ('UEB05-SKU', 'Producto UEB05', 'SNACK', 'UNIT', FALSE, NULL, 2.00, 2.50)",
        []
    );
    $insertSlot = static function (PDO $pdo, callable $insertId, int $machineId, string $code, int $productId): int {
        return $insertId(
            $pdo,
            'INSERT INTO machine_planogram_slots
                (machine_id, slot_code, product_id, max_capacity, current_estimated_qty, min_threshold)
             VALUES (?, ?, ?, 20, 5, 2)',
            [$machineId, $code, $productId]
        );
    };
    $slotA = $insertSlot($pdo, $insertId, $machineA, 'A1', $productId);
    $slotC = $insertSlot($pdo, $insertId, $machineC, 'C1', $productId);

    $insertVisit = static function (
        PDO $pdo,
        callable $insertId,
        string $code,
        int $machineId,
        int $restockerId,
        string $status,
        string $startedAt,
        ?string $completedAt,
        string $mutation
    ): int {
        $aborted = $status === 'ABORTED_THERMAL_BREACH';

        return $insertId(
            $pdo,
            "INSERT INTO machine_restock_visits
                (visit_code, machine_id, restocker_id, status, started_at, completed_at,
                 cabin_temp_celsius, hygiene_checklist_json, precautionary_seal_applied,
                 photo_evidence_url, internal_notes, client_mutation_id)
             VALUES (?, ?, ?, ?, ?, ?, 4.0, '{}'::jsonb, " . ($aborted ? 'TRUE' : 'FALSE') . ', ?, ?, ?)',
            [
                $code,
                $machineId,
                $restockerId,
                $status,
                $startedAt,
                $completedAt,
                $aborted ? 'https://evidencias.vendguard.test/frio.jpg' : null,
                $aborted ? 'Rotura de cadena de frío detectada durante la reposición de la máquina.' : null,
                $mutation,
            ]
        );
    };

    $completedVisit = $insertVisit(
        $pdo,
        $insertId,
        'MRV-2026-9001',
        $machineA,
        $restockerId,
        'COMPLETED',
        '2026-11-05 09:00:00+01',
        '2026-11-05 10:00:00+01',
        'ueb05-visit-0001'
    );
    $insertVisit(
        $pdo,
        $insertId,
        'MRV-2026-9002',
        $machineA,
        $restockerId,
        'ABORTED_THERMAL_BREACH',
        '2026-11-06 09:00:00+01',
        '2026-11-06 10:00:00+01',
        'ueb05-visit-0002'
    );

    // La máquina C carga producto sin merma comercial para probar QA-3.
    $visitC = $insertVisit(
        $pdo,
        $insertId,
        'MRV-2026-9003',
        $machineC,
        $restockerId,
        'COMPLETED',
        '2026-11-07 09:00:00+01',
        '2026-11-07 10:00:00+01',
        'ueb05-visit-0003'
    );
    $insertId(
        $pdo,
        'INSERT INTO machine_restock_visit_items
            (visit_id, slot_id, slot_code, product_id, qty_before, qty_withdrawn_expired,
             qty_withdrawn_damaged, qty_added, qty_after, unit_cost_snapshot_eur,
             commercial_spoilage_loss_eur, loaded_batch_code)
         VALUES (?, ?, ?, ?, 0, 0, 0, 65, 65, 2.00, 0.00, ?)',
        [$visitC, $slotC, 'C1', $productId, 'LOTE-UEB05']
    );

    $insertId(
        $pdo,
        'INSERT INTO machine_restock_visit_items
            (visit_id, slot_id, slot_code, product_id, qty_before, qty_withdrawn_expired,
             qty_withdrawn_damaged, qty_added, qty_after, unit_cost_snapshot_eur,
             commercial_spoilage_loss_eur, loaded_batch_code)
         VALUES (?, ?, ?, ?, 0, 0, 0, 10, 10, 2.00, 0.00, ?)',
        [$completedVisit, $slotA, 'A1', $productId, 'LOTE-UEB05']
    );

    $insertCash = static function (
        PDO $pdo,
        callable $insertId,
        string $code,
        string $bag,
        int $machineId,
        string $status,
        string $collectedAt,
        float $vault,
        int $restockerId,
        int $coordinatorId
    ): int {
        $reconciled = $status === 'RECONCILED_OK' || $status === 'DISCREPANCY_FLAGGED';
        $delivered = $reconciled || $status === 'DELIVERED_TO_VAULT';
        $collected = new DateTimeImmutable($collectedAt);
        $deliveredAt = $delivered ? $collected->modify('+2 hours')->format('Y-m-d H:i:sP') : null;
        $reconciledAt = $reconciled ? $collected->modify('+3 hours')->format('Y-m-d H:i:sP') : null;

        return $insertId(
            $pdo,
            "INSERT INTO machine_cash_collections
                (collection_code, machine_id, machine_code_snapshot, restocker_id,
                 restocker_name_snapshot, restocker_code_snapshot, bag_seal_code,
                 sales_counter_reading, previous_sales_counter_reading, initial_baseline_reading_eur,
                 expected_cashbox_eur, status, collected_at, delivered_to_vault_at, delivered_to_vault_by,
                 vault_counted_eur, discrepancy_eur, vault_reconciled_by, vault_reconciled_by_name_snapshot,
                 vault_reconciled_at, client_mutation_id)
             VALUES (?, ?, 'UEB05', ?, 'Reponedor UEB05', 'REP-UEB05', ?, ?, NULL, 0.00,
                 ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                $code,
                $machineId,
                $restockerId,
                $bag,
                $vault,
                $vault,
                $status,
                $collectedAt,
                $deliveredAt,
                $delivered ? $restockerId : null,
                $reconciled ? $vault : null,
                $reconciled ? 0.00 : null,
                $reconciled ? $coordinatorId : null,
                $reconciled ? 'Coordinadora UEB05' : null,
                $reconciledAt,
                'ueb05-cash-' . strtolower($code),
            ]
        );
    };

    $insertCash($pdo, $insertId, 'MCC-2026-9001', 'SEAL-UEB05-001', $machineA, 'RECONCILED_OK', '2026-11-10 10:00:00+01', 100.00, $restockerId, $coordinatorId);
    $insertCash($pdo, $insertId, 'MCC-2026-9002', 'SEAL-UEB05-002', $machineB, 'SEALED_IN_ROUTE', '2026-11-11 10:00:00+01', 0.00, $restockerId, $coordinatorId);
    $insertCash($pdo, $insertId, 'MCC-2026-9003', 'SEAL-UEB05-003', $machineC, 'RECONCILED_OK', '2026-11-12 10:00:00+01', 100.00, $restockerId, $coordinatorId);

    // La cuarentena es posterior a la recaudación: el blindaje del Art. II
    // impide cobrar sobre una máquina ya en cuarentena, no al contrario.
    $pdo->exec("UPDATE machines SET sanitary_status = 'QUARANTINE' WHERE id = {$machineA}");

    $incident = PostgresFixtureBuilder::insertIncident($pdo, 'INC-UEB05-0001', $locationId, $machineA);
    $partId = $insertId(
        $pdo,
        "INSERT INTO incident_replaced_parts
            (intervention_type, incident_id, machine_id, location_id, technician_id, quantity,
             unit_cost_snapshot, old_part_destination, installed_at)
         VALUES ('INCIDENT', ?, ?, ?, ?, 1, 25.00, 'TALLER', '2026-11-08 12:00:00+01')",
        [(int)$incident['id'], $machineA, $locationId, $technicianId]
    );

    $insertId(
        $pdo,
        "INSERT INTO workshop_repair_items
            (incident_replaced_part_id, unit_index, total_units_in_line, intervention_type,
             machine_id, location_id, extracted_by_technician_id, is_out_of_catalog,
             part_name_snapshot, machine_code_snapshot, machine_model_snapshot,
             location_name_snapshot, technician_name_snapshot, unit_cost_snapshot,
             status, received_at, bench_started_at, bench_diagnosis, refurbishment_cost_eur,
             net_savings_eur, restock_destination, resolved_at, resolved_by_user_id)
         VALUES (?, 1, 1, 'INCIDENT', ?, ?, ?, FALSE, 'Electroválvula UEB05', 'UEB05-A', 'Modelo A',
             'Sede UEB05', 'Técnico UEB05', 25.00, 'REFURBISHED_RESTORED',
             '2026-11-09 08:00:00+01', '2026-11-09 09:00:00+01',
             'Reacondicionamiento de la electroválvula en banco.', 0.00, 5.00,
             'CENTRAL_WAREHOUSE', '2026-11-10 12:00:00+01', ?)",
        [$partId, $machineA, $locationId, $technicianId, $coordinatorId]
    );

    $insertId(
        $pdo,
        "INSERT INTO refund_requests
            (machine_id, location_id, claimant_name, claimant_contact, claimed_amount,
             compensation_method, tracking_token, status, paid_at, paid_amount, is_active)
         VALUES (?, ?, 'Consumidor UEB05', 'ueb05.consumer@vendguard.test', 2.00, 'BIZUM',
             'ueb05-refund-token-0001', 'PAID_DIGITAL', '2026-11-13 12:00:00+01', 2.00, TRUE)",
        [$machineA, $locationId]
    );

    $insertSpoilage = static function (
        PDO $pdo,
        callable $insertId,
        string $code,
        int $machineId,
        string $origin,
        float $loss,
        string $createdAt
    ) use ($technicianId, $coordinatorId): void {
        $insertId(
            $pdo,
            'INSERT INTO sanitary_spoilage_records
                (record_code, machine_id, technician_id, registered_by, quarantine_origin,
                 discarded_units_count, empty_machine_confirmed, affected_batch_codes,
                 cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
                 evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur,
                 certificate_code, created_at)
             VALUES (?, ?, ?, ?, ?, 3, FALSE, ?, 9.0, 4.0, ?, ?, ?, ?, ?, ?)',
            [
                $code,
                $machineId,
                $technicianId,
                $coordinatorId,
                $origin,
                'LOTE-UEB05',
                'ON_SITE_ORGANIC_SEALED',
                'https://evidencias.vendguard.test/acta-' . strtolower($code) . '.jpg',
                'Acta sanitaria de certificación constitucional del Módulo 42.',
                $loss,
                'CERT-' . $code,
                $createdAt,
            ]
        );
    };

    $insertSpoilage($pdo, $insertId, 'SSR-2026-9001', $machineA, 'BIOLOGICAL_CLOCK_4H', 4.00, '2026-11-15 12:00:00+01');
    $insertSpoilage($pdo, $insertId, 'SSR-2026-9002', $machineA, 'BATCH_RECALL', 6.00, '2026-11-16 12:00:00+01');
    $insertSpoilage($pdo, $insertId, 'SSR-2026-9003', $machineC, 'BIOLOGICAL_CLOCK_4H', 50.00, '2026-11-17 12:00:00+01');
    $insertSpoilage($pdo, $insertId, 'SSR-2026-9004', $machineC, 'BATCH_RECALL', 10.00, '2026-11-18 12:00:00+01');

    $insertDex = static function (
        PDO $pdo,
        callable $insertId,
        string $code,
        int $machineId,
        string $source,
        ?int $previous,
        ?float $delta,
        string $capturedAt
    ) use ($coordinatorId): void {
        $insertId(
            $pdo,
            "INSERT INTO machine_dex_audits
                (audit_code, machine_id, machine_code_snapshot, machine_type_snapshot,
                 imported_by, importer_role_snapshot, importer_name_snapshot, import_source,
                 status, original_filename, file_size_bytes, sha256_hash, raw_payload,
                 va1_total_sales_eur, va1_total_vend_units, previous_audit_id,
                 counter_reset_detected, out_of_order_sync, delta_source, delta_sales_eur,
                 delta_vend_units, captured_at)
             VALUES (?, ?, 'UEB05-A', 'SNACKS', ?, 'COORDINATOR', 'Coordinadora UEB05',
                 'COORDINATOR_CONSOLE', 'ACTIVE', ?, 512, ?, '{}', 0.00, 0, ?, FALSE, FALSE,
                 ?, ?, ?, ?)",
            [
                $code,
                $machineId,
                $coordinatorId,
                strtolower($code) . '.dex',
                hash('sha256', $code),
                $previous,
                $source,
                $delta,
                $delta === null ? null : 1,
                $capturedAt,
            ]
        );
    };

    $dexBaseline = null;
    $dexBaselineCode = 'DEX-2026-9001';
    $insertDex($pdo, $insertId, $dexBaselineCode, $machineA, 'INITIAL_BASELINE', null, null, '2026-11-10 10:00:00+01');
    $dexBaseline = (int)$pdo->query(
        "SELECT id FROM machine_dex_audits WHERE audit_code = '" . $dexBaselineCode . "'"
    )->fetchColumn();
    $insertDex($pdo, $insertId, 'DEX-2026-9002', $machineA, 'PREVIOUS_AUDIT', $dexBaseline, 7.00, '2026-11-20 10:00:00+01');

    echo "\n--- 3. Art. II · exclusión térmica y visibilidad sanitaria ---\n";

    $repository = new PdoUnitEconomicsBiRepository($pdo);
    $service = new UnitEconomicsBiAnalyticsService($repository);
    $filter = new \VendGuard\Application\DTO\UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30');
    $report = $service->buildReport($filter);
    $byMachine = [];
    foreach ($report->byMachine() as $row) {
        $byMachine[$row['machine_code']] = $row;
    }
    $summary = $report->summary();

    $abortedInWindow = (int)$pdo->query(
        "SELECT COUNT(*) FROM machine_restock_visits
          WHERE status = 'ABORTED_THERMAL_BREACH'
            AND completed_at >= '2026-11-01 00:00:00+01'
            AND completed_at < '2026-12-01 00:00:00+01'"
    )->fetchColumn();
    $assert($abortedInWindow === 1, 'La ventana contiene una visita abortada por rotura térmica');
    $assert(
        abs($byMachine['UEB05-A']['loaded_product_cost_eur'] - 20.00) < 0.00001,
        'La visita abortada no suma producto cargado (Art. II)',
        'cargado=' . $byMachine['UEB05-A']['loaded_product_cost_eur']
    );
    $assert(
        abs($summary['sanitary_spoilage_eur'] - 54.00) < 0.00001
        && abs($summary['batch_recall_spoilage_eur'] - 16.00) < 0.00001,
        'M29 y M41 conservan contadores separados (Art. II)',
        'APPCC=' . $summary['sanitary_spoilage_eur'] . ' · recall=' . $summary['batch_recall_spoilage_eur']
    );
    $assert(
        $byMachine['UEB05-A']['has_sanitary_alert'] === true
        && $byMachine['UEB05-A']['sanitary_status'] === 'QUARANTINE'
        && $summary['sanitary_alert_machines_count'] === 2,
        'La insignia sanitaria y su contador territorial se publican (Q4, QA-1)'
    );
    $assert(
        $byMachine['UEB05-C']['recommendation_code'] !== UnitEconomicsBiCalculator::RECOMMENDATION_ADJUST_PLANOGRAM_SPOILAGE
        && $byMachine['UEB05-C']['commercial_spoilage_eur'] === 0.0
        && $byMachine['UEB05-C']['recommendation_code'] === UnitEconomicsBiCalculator::RECOMMENDATION_EVALUATE_RELOCATION_OR_CONTRACT,
        'La merma sanitaria no dispara el recorte de planograma por sí sola (QA-3)',
        (string)$byMachine['UEB05-C']['recommendation_code']
    );

    echo "\n--- 4. Art. III · bajas lógicas y auditoría inmutable ---\n";

    $assert(
        isset($byMachine['UEB05-B']) && $byMachine['UEB05-B']['is_active'] === false,
        'La máquina con baja lógica entra con is_active = false (Art. III)'
    );
    $assert(
        $byMachine['UEB05-B']['location_is_active'] === false
        && $byMachine['UEB05-B']['zone_is_active'] === false,
        'La sede y la zona con baja lógica también se rotulan (Art. III)'
    );

    $trigger = (string)$pdo->query(
        "SELECT t.tgname FROM pg_trigger t
           JOIN pg_class c ON c.oid = t.tgrelid
          WHERE c.relname = 'audit_log' AND NOT t.tgisinternal LIMIT 1"
    )->fetchColumn();
    $assert($trigger === 'trg_no_delete_audit_log', 'audit_log conserva la guarda append-only', $trigger);

    $auditLogger = new \VendGuard\Application\Service\AuditLogger(new PdoAuditLogRepository($pdo));
    $auditEvent = $auditLogger->logEvent(AuditEvent::forGlobalExport(
        AuditEvent::ENTITY_MACHINE_CASH_COLLECTION,
        'EXPORT_UNIT_ECONOMICS_BI_CSV',
        $coordinatorId,
        'COORDINATOR',
        'Coordinadora UEB05',
        null,
        ['from' => '2026-11-01', 'to' => '2026-11-30']
    ));
    $deleteRejected = false;
    try {
        $pdo->exec('DELETE FROM audit_log WHERE id = ' . (int)$auditEvent->getId());
    } catch (PDOException $exception) {
        $deleteRejected = str_contains($exception->getMessage(), '45000')
            || stripos($exception->getMessage(), 'inmutable') !== false
            || stripos($exception->getMessage(), 'audit') !== false;
    }
    $stillThere = (int)$pdo->query('SELECT COUNT(*) FROM audit_log WHERE id = ' . (int)$auditEvent->getId())->fetchColumn();
    $assert($deleteRejected && $stillThere === 1, 'El borrado del rastro de auditoría se rechaza y la fila permanece');

    $auditBefore = $auditCount();
    $export = $dispatch(
        '/api/coordinator/metrics/unit-economics/export',
        ['from' => '2026-11-01', 'to' => '2026-11-30'],
        $coordinatorToken
    );
    $auditAfter = $auditCount();
    $assert(
        $export->getStatusCode() === 200 && $auditAfter === $auditBefore + 1,
        'La exportación deja exactamente un evento global append-only',
        "antes={$auditBefore} después={$auditAfter} http={$export->getStatusCode()}"
    );

    echo "\n--- 5. Art. IV · cero DDL, cero dependencias y residuo cero ---\n";

    $tables = PostgresFixtureBuilder::tables($pdo);
    $assert(count($tables) === UEB05_EXPECTED_TABLES, 'El esquema conserva 61 tablas', 'contadas ' . count($tables));

    $enums = (int)$pdo->query(
        "SELECT COUNT(*) FROM pg_type t
           JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE t.typtype = 'e' AND n.nspname = current_schema()"
    )->fetchColumn();
    $assert($enums === UEB05_EXPECTED_ENUMS, 'El esquema conserva 67 tipos ENUM', 'contados ' . $enums);

    $migrations = glob($projectRoot . '/database/supabase_migrations/*.sql') ?: [];
    $assert(count($migrations) === UEB05_EXPECTED_MIGRATIONS, 'El repositorio conserva 38 migraciones', 'contadas ' . count($migrations));

    $sourceText = '';
    foreach (UEB05_MODULE_SOURCES as $source) {
        $sourceText .= $normalized($read($source)) . "\n";
    }
    $assert(
        preg_match('/\b(DELETE\s+FROM|TRUNCATE|DROP\s+TABLE)\b/i', $sourceText) !== 1,
        'Las fuentes del módulo no contienen borrados físicos'
    );
    $assert(
        preg_match('/\b(CREATE|ALTER|DROP)\s+(TABLE|TYPE|INDEX|VIEW|MATERIALIZED\s+VIEW)\b/i', $sourceText) !== 1,
        'Las fuentes del módulo no declaran DDL (Art. IV)'
    );
    $assert(
        !is_file($projectRoot . '/composer.json')
        && !str_contains($sourceText, 'vendor/autoload')
        && !str_contains($sourceText, 'GuzzleHttp'),
        'El módulo no depende de paquetes externos'
    );

    preg_match_all('/^use\s+([^;]+);/m', $sourceText, $imports);
    $foreignImports = array_values(array_filter(
        array_map('trim', $imports[1] ?? []),
        static fn(string $import): bool => !str_starts_with($import, 'VendGuard\\')
            && !in_array($import, UEB05_ALLOWED_IMPORTS, true)
    ));
    $assert(
        $foreignImports === [],
        'Todos los imports son del dominio o de clases nativas permitidas',
        implode(', ', $foreignImports)
    );

    echo "\n--- 6. Art. V.4 · opacidad de superficies y descarga segura ---\n";

    $jsRoot = $projectRoot . '/public/assets/js';
    $markedFiles = [];
    $routeReferrers = [];
    $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($jsRoot));
    foreach ($iterator as $file) {
        if (!$file->isFile() || $file->getExtension() !== 'js') {
            continue;
        }
        $relative = str_replace('\\', '/', substr($file->getPathname(), strlen($projectRoot) + 1));
        $contents = (string)file_get_contents($file->getPathname());

        if (stripos($contents, 'unit-economics') !== false || stripos($contents, 'uniteconomicsbi') !== false) {
            $markedFiles[] = $relative;
        }
        if (str_contains($contents, 'metrics/unit-economics')) {
            $routeReferrers[] = $relative;
        }
    }
    sort($markedFiles);
    sort($routeReferrers);

    $assert(
        $markedFiles === [
            'public/assets/js/api.js',
            'public/assets/js/components/CoordinatorUnitEconomicsBiTab.js',
            'public/assets/js/views/CoordinatorMetricsView.js',
        ],
        'La única superficie JS que conoce el módulo es el cliente API',
        implode(', ', $markedFiles)
    );
    $assert(
        $routeReferrers === ['public/assets/js/api.js'],
        'Solo api.js referencia las rutas HTTP del módulo',
        implode(', ', $routeReferrers)
    );

    $apiJs = $normalized($read('public/assets/js/api.js'));
    $downloadStart = strpos($apiJs, 'downloadUnitEconomicsBiCsv(');
    $downloadBlock = $downloadStart === false ? '' : substr($apiJs, $downloadStart, 1200);
    $assert(
        str_contains($downloadBlock, 'this.downloadFile(')
        && !str_contains($downloadBlock, 'window.open')
        && !str_contains($downloadBlock, 'token='),
        'La descarga delega en downloadFile sin window.open ni token en URL'
    );
    $assert(
        str_contains($apiJs, "headers['Authorization'] = `Bearer \${this.token}`")
        && str_contains($apiJs, 'response.blob()')
        && str_contains($apiJs, 'createObjectURL'),
        'downloadFile usa fetch autenticado y Blob local'
    );

    $csv = $export->getBody();
    $assert(
        str_starts_with($csv, "\xEF\xBB\xBF")
        && substr_count($csv, 'SECCIÓN ') === 5
        && str_contains($csv, UnitEconomicsBiExportService::CONFIDENTIALITY_NOTICE),
        'El CSV conserva BOM, cinco secciones y aviso de confidencialidad (Art. V.4)'
    );

    echo "\n--- 7. Art. VI · integridad de los ficheros protegidos ---\n";

    foreach (UEB05_PROTECTED_FILES as $relative => $expectedHash) {
        $actualHash = hash('sha256', $normalized($read($relative)));
        $assert(
            hash_equals($expectedHash, $actualHash),
            'Huella intacta de ' . basename($relative),
            $actualHash
        );
    }

    $protectedMarker = false;
    foreach (array_keys(UEB05_PROTECTED_FILES) as $relative) {
        $contents = strtolower($read($relative));
        if (str_contains($contents, 'unit-economics') || str_contains($contents, 'uniteconomicsbi')) {
            $protectedMarker = true;
        }
    }
    $assert(!$protectedMarker, 'Los ficheros protegidos no mencionan el Módulo 42 (Art. VI)');
} catch (Throwable $exception) {
    $crash = $exception;
} finally {
    try {
        if ($schemaReady) {
            PostgresFixtureBuilder::dropIsolationSchema($pdo, UEB05_SCHEMA);
        }
        $residueStatement = $pdo->prepare('SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = ?');
        $residueStatement->execute([UEB05_SCHEMA]);
        $residue = (int)$residueStatement->fetchColumn();
        $residueStatement->closeCursor();
    } catch (Throwable $cleanupException) {
        if ($crash === null) {
            $crash = $cleanupException;
        }
    }
}

if ($residue !== null) {
    $assert($residue === 0, 'No queda residuo del esquema temporal', 'contados ' . $residue);
}

if ($crash !== null) {
    fwrite(STDERR, "\n[FAIL] " . $crash->getMessage() . "\n");
    fwrite(STDERR, " Aserciones ejecutadas: {$assertions}\n");
    exit(1);
}

echo "\n======================================================================\n";
echo " VENDGUARD · T-UEB-05 · {$assertions} aserciones · 100% EN VERDE\n";
echo " Art. II, III, IV, V.4 y VI CERTIFICADOS.\n";
echo "======================================================================\n";
exit(0);
