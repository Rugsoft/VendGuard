<?php

declare(strict_types=1);

/**
 * SiteServiceHistoryConstitutionalTest · T-SHV-05
 *
 * Certifica el blindaje constitucional del Archivo Histórico de Actuaciones, SLA
 * y Albaranes A4 en el Portal de Sede (Módulo 43; `Art. II`, `Art. III`,
 * `Art. IV`, `Art. V.4`, `Art. VI`, `RNF-01`, `RNF-02`, `C1`, `C6`, `Q2`,
 * `Q3`, `Q6`, `QA-2`, `QA-3`).
 *
 * Bloques que cubre:
 *
 *   1. **Art. II — prioridad sanitaria.** El techo de `240 min` manda sobre el
 *      objetivo contractual del expediente de frío, `has_cold_chain_alert`
 *      enciende con un incumplimiento térmico y `by_machine` ordena primero por
 *      incumplimientos de cadena de frío (`QA-3`).
 *   2. **Art. III — historia e inmutabilidad.** `i.deleted_at IS NULL` excluye
 *      el expediente borrado, la baja lógica de la máquina sigue consultable con
 *      `machine_is_active = false`, y ni `incident_service_sheets` ni
 *      `audit_log` admiten `UPDATE`/`DELETE`.
 *   3. **Art. IV — cero DDL y cero dependencias.** 61 tablas, 67 tipos `ENUM` y
 *      38 migraciones intactas; las fuentes del módulo no declaran DDL, no
 *      borran filas y solo importan dominio propio o clases nativas.
 *   4. **Art. V.4 — opacidad absoluta.** Ninguna respuesta HTTP publica
 *      `cancellation_reason`, DNI completo, nombre real del técnico, costes,
 *      códigos internos de pieza, destino de taller, notas internas, causa raíz,
 *      solución estándar, custodia, zona, stock de furgoneta, sincronización
 *      offline, recaudación ni teléfono/correo del informante; el firmante sale
 *      siempre enmascarado (`Q6`).
 *   5. **Art. VI — alcance intacto.** Las huellas normalizadas de los ficheros
 *      protegidos siguen siendo las certificadas y ninguno menciona el módulo.
 *
 * CATEGORÍA: `new_engine`. Trabaja sobre un esquema aislado
 * `t_shv05_constitucion` creado desde el DDL canónico y retirado con `CASCADE`
 * en el `finally`; el residuo se verifica expresamente.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

const VENDGUARD_TEST_CATEGORY = 'new_engine';
const SHV05_SCHEMA = 't_shv05_constitucion';
const SHV05_EXPECTED_TABLES = 61;
const SHV05_EXPECTED_ENUMS = 67;
const SHV05_EXPECTED_MIGRATIONS = 38;

const SHV05_PROTECTED_FILES = [
    'src/Infrastructure/Repository/PdoIncidentServiceSheetRepository.php' => '9652a2d93ddf90a3b18ff12ae53b2efb4a93e598a79a24a4c62370a084d99968',
    'src/Infrastructure/Repository/PdoMetricsRepository.php' => 'dc7534fc263cc622177b6effaa735bdb7e8add1ca5c1fc7daf7de34887a2ef91',
    'src/Presentation/Controller/CoordinatorController.php' => 'db2c54fff15c5893c3b9c9748ff3af1cff759f5b4ea1bd9d7446e3f0fce2b90a',
    'src/Presentation/Controller/TechnicianController.php' => '3cb7415b34cf41e5db4f2b7965d85f6a199d75a236d0c5b7c5b1f4d239299220',
    'src/Presentation/Controller/RestockerRouteController.php' => '2ed309214ba0ca50ee8c0d9412e01dabdf21be5ee501f365a0f0e70948ddeaa6',
    'public/assets/js/views/QrReportView.js' => '2417d3752ffd2a25251453f16f5e2524cc958ed0620ce69c80537db682768748',
];

const SHV05_MODULE_SOURCES = [
    'src/Application/DTO/SiteServiceHistoryFilterDto.php',
    'src/Application/Service/SiteServiceHistoryService.php',
    'src/Core/Domain/Exception/SiteServiceSheetException.php',
    'src/Core/Domain/Repository/SiteServiceHistoryRepositoryInterface.php',
    'src/Core/Service/SiteServiceHistoryCalculator.php',
    'src/Core/Service/SiteServiceHistoryFilterValidator.php',
    'src/Core/Service/SiteServiceSheetProjector.php',
    'src/Infrastructure/Repository/PdoSiteServiceHistoryRepository.php',
    'src/Presentation/Controller/SiteServiceHistoryController.php',
];

const SHV05_ALLOWED_IMPORTS = [
    'DateTimeImmutable',
    'DateTimeInterface',
    'DateTimeZone',
    'DomainException',
    'InvalidArgumentException',
    'JsonSerializable',
    'PDO',
    'Throwable',
];

const SHV05_FORBIDDEN_KEYS = [
    'cancellation_reason',
    'cancellation_reason_text',
    'unit_cost',
    'unit_cost_eur',
    'unit_cost_snapshot',
    'internal_code',
    'part_code',
    'old_part_destination',
    'root_cause',
    'root_cause_id',
    'standard_solution',
    'standard_solution_id',
    'internal_notes',
    'custody',
    'zone_id',
    'zone_name',
    'zone_code',
    'van_stock',
    'offline_sync',
    'cash_collection',
    'reporter_phone',
    'reporter_email',
    'technician_id',
];

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';

use VendGuard\Application\Service\AuthService;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Routing\AppRouter;

echo "======================================================================\n";
echo " VENDGUARD · T-SHV-05 · Blindaje constitucional del Módulo 43\n";
echo " Categoría: new_engine (PostgreSQL real)\n";
echo "======================================================================\n\n";

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [OK]   ' : '  [FALLO] ') . $what . ($detail !== '' ? ' · ' . $detail : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

try {
    $pdo = ConnectionFactory::getConnection();
    $pdo->query('SELECT 1');
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[CATEGORÍA NO EJECUTABLE] El motor PostgreSQL no responde: " . $exception->getMessage() . "\n");
    exit(2);
}

$schemaReady = false;
$residue = null;

$insertId = static function (PDO $pdo, string $sql, array $params): int {
    $statement = $pdo->prepare($sql . ' RETURNING id');
    $statement->execute($params);
    $id = (int)$statement->fetchColumn();
    $statement->closeCursor();

    return $id;
};

$read = static fn (string $relative): string => (string)file_get_contents($projectRoot . '/' . $relative);
$normalized = static fn (string $text): string => str_replace("\r\n", "\n", $text);

$collectKeys = static function (mixed $value, array &$keys) use (&$collectKeys): void {
    if (!is_array($value)) {
        return;
    }
    foreach ($value as $key => $child) {
        if (is_string($key)) {
            $keys[$key] = true;
        }
        $collectKeys($child, $keys);
    }
};

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo, SHV05_SCHEMA);
    $schemaReady = true;
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    // ─────────────────────────────────────────────────────────────────────
    // Escenario: dos máquinas vivas, una en baja lógica y cuatro estados
    // ─────────────────────────────────────────────────────────────────────
    $locationId = $insertId(
        $pdo,
        'INSERT INTO locations (site_code, site_code_key, name, address) VALUES (?, ?, ?, ?)',
        ['SHV-CONS', 'shv-cons', 'Sede Constitucional', 'Calle de Pruebas 5']
    );
    $technicianId = $insertId(
        $pdo,
        'INSERT INTO users (name, email, email_key, password_hash, role, operator_code) VALUES (?, ?, ?, ?, ?, ?)',
        ['Técnico Real Protegido', 'shv05.tec@example.test', 'shv05.tec@example.test', 'hash-de-prueba', 'TECHNICIAN', 'TEC-05']
    );

    $machineA = $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing) VALUES (?, ?, ?, ?, ?)',
        [$locationId, 'CONS-COLD', 'ChillMax', 'PERISHABLE_FOOD', 'Planta baja']
    );
    $machineA2 = $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing) VALUES (?, ?, ?, ?, ?)',
        [$locationId, 'CONS-COLD-OK', 'ChillMax', 'PERISHABLE_FOOD', 'Planta baja']
    );
    $machineB = $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing) VALUES (?, ?, ?, ?, ?)',
        [$locationId, 'CONS-WARM', 'SnackPro', 'SNACKS', 'Planta baja']
    );
    $machineC = $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing) VALUES (?, ?, ?, ?, ?)',
        [$locationId, 'CONS-BAJA', 'SnackPro', 'SNACKS', 'Planta baja']
    );
    $machineD = $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing) VALUES (?, ?, ?, ?, ?)',
        [$locationId, 'CONS-CANCEL', 'SnackPro', 'SNACKS', 'Planta baja']
    );
    $machineE = $insertId(
        $pdo,
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing) VALUES (?, ?, ?, ?, ?)',
        [$locationId, 'CONS-DELETED', 'SnackPro', 'SNACKS', 'Planta baja']
    );

    $diagnosis = 'Diagnóstico de certificación constitucional con longitud suficiente.';
    $action = 'Solución aplicada de certificación constitucional suficiente.';

    $incident = static function (string $ticket, int $machineId, array $overrides) use ($pdo, $locationId, $technicianId, $diagnosis, $action): array {
        return PostgresFixtureBuilder::insertIncident(
            $pdo,
            $ticket,
            $locationId,
            $machineId,
            $overrides + [
                'resolution_diagnosis' => $diagnosis,
                'resolution_action' => $action,
                'assigned_technician_id' => $technicianId,
            ]
        );
    };

    $reporterMarkers = [
        'reporter_name' => 'Informante Secreto',
        'reporter_phone' => '+34 699 999 999',
        'reporter_email' => 'reportero.secreto@example.test',
    ];

    $coldBreach = $incident('INC-CONS-COLD-B', $machineA, $reporterMarkers + [
        'status' => 'RESOLVED',
        'category' => 'TEMPERATURE_COLD',
        'urgency' => 'CRITICAL',
        'dispatch_level' => 'L2_SAT',
        'sla_tier_snapshot' => 'STANDARD',
        'sla_target_minutes' => 1440,
        'created_at' => '2026-12-03 00:00:00+01',
        'resolved_at' => '2026-12-03 05:00:00+01',
    ]);
    $coldOk = $incident('INC-CONS-COLD-O', $machineA2, [
        'status' => 'RESOLVED',
        'category' => 'TEMPERATURE_COLD',
        'urgency' => 'HIGH',
        'dispatch_level' => 'L2_SAT',
        'sla_tier_snapshot' => 'STANDARD',
        'sla_target_minutes' => 1440,
        'created_at' => '2026-12-04 00:00:00+01',
        'resolved_at' => '2026-12-04 03:00:00+01',
    ]);

    $warmBreaches = [];
    foreach ([5, 6, 7] as $day) {
        $warmBreaches[] = $incident(sprintf('INC-CONS-WARM-%d', $day), $machineB, [
            'status' => $day === 7 ? 'RESOLVED' : 'CLOSED',
            'category' => 'PAYMENT_SYSTEM',
            'urgency' => 'MEDIUM',
            'dispatch_level' => 'L2_SAT',
            'sla_tier_snapshot' => 'STANDARD',
            'sla_target_minutes' => 240,
            'created_at' => sprintf('2026-12-%02d 09:00:00+01', $day),
            'resolved_at' => sprintf('2026-12-%02d 20:00:00+01', $day),
            'closed_at' => sprintf('2026-12-%02d 21:00:00+01', $day),
        ]);
    }

    $cancelled = $incident('INC-CONS-CANCEL', $machineD, [
        'status' => 'CANCELLED',
        'category' => 'OTHER',
        'urgency' => 'LOW',
        'dispatch_level' => 'L2_SAT',
        'created_at' => '2026-12-08 09:00:00+01',
        'cancelled_at' => '2026-12-08 12:00:00+01',
        'cancellation_reason' => 'MOTIVO-INTERNO-CANCELACION-77',
    ]);

    $deleted = $incident('INC-CONS-DELETED', $machineE, [
        'status' => 'RESOLVED',
        'category' => 'PAYMENT_SYSTEM',
        'urgency' => 'MEDIUM',
        'dispatch_level' => 'L2_SAT',
        'sla_tier_snapshot' => 'STANDARD',
        'sla_target_minutes' => 240,
        'created_at' => '2026-12-09 09:00:00+01',
        'resolved_at' => '2026-12-09 10:00:00+01',
        'deleted_at' => '2026-12-10 09:00:00+01',
    ]);

    $machineCLast = $incident('INC-CONS-BAJA', $machineC, [
        'status' => 'RESOLVED',
        'category' => 'PAYMENT_SYSTEM',
        'urgency' => 'MEDIUM',
        'dispatch_level' => 'L2_SAT',
        'sla_tier_snapshot' => 'STANDARD',
        'sla_target_minutes' => 240,
        'created_at' => '2026-12-11 09:00:00+01',
        'resolved_at' => '2026-12-11 11:00:00+01',
    ]);

    $pdo->exec("UPDATE machines SET is_active = FALSE, deleted_at = '2026-12-12 09:00:00+01' WHERE id = {$machineC}");

    $signedDocument = static function (string $ticket, string $resolvedAt, string $machineCode): string {
        return (string)json_encode([
            'version' => 1,
            'ticket_code' => $ticket,
            'resolved_at' => $resolvedAt,
            'location' => ['name' => 'Sede Constitucional', 'address' => 'Calle de Pruebas 5'],
            'machine' => ['code' => $machineCode, 'model' => 'ChillMax', 'serial_number' => 'SERIAL-SECRETO'],
            'technician' => ['name' => 'Técnico Real Protegido', 'document' => '12345678Z'],
            'diagnosis' => 'Diagnóstico público de certificación.',
            'action' => 'Solución pública de certificación.',
            'parts' => [
                [
                    'name' => 'Pieza pública',
                    'quantity' => 1,
                    'unit_cost_eur' => 987654.32,
                    'internal_code' => 'SP-INTERNO-XYZ',
                    'old_part_destination' => 'DESTINO-TALLER-SECRETO',
                ],
            ],
            'root_cause' => 'RC-SECRETA-42',
            'standard_solution' => 'SOL-SECRETA-42',
            'internal_notes' => 'NOTA-INTERNA-SECRETA',
            'custody' => 'CUSTODIA-SECRETA',
            'zone' => 'ZONA-SECRETA',
            'van_stock' => 'VAN-STOCK-SECRETO',
            'offline_sync' => 'OFFLINE-SECRETO',
            'cash_collection' => 'RECAUDACION-SECRETA',
            'reporter_phone' => '+34 699 999 999',
            'reporter_email' => 'reportero.secreto@example.test',
        ], JSON_UNESCAPED_UNICODE);
    };

    $pngHex = '89504e470d0a1a0a' . str_repeat('00', 100);
    $insertSheet = static function (int $incidentId, string $ticket, string $resolvedAt, string $machineCode) use ($pdo, $insertId, $technicianId, $pngHex, $signedDocument): int {
        return $insertId(
            $pdo,
            'INSERT INTO incident_service_sheets
                (incident_id, technician_id, signer_name, signer_document, signature_png,
                 resolution_at, signed_document, recorded_at)
             VALUES (?, ?, ?, ?, decode(?, \'hex\'), ?, ?, ?)',
            [
                $incidentId,
                $technicianId,
                'Ana Ruiz',
                '12345678Z',
                $pngHex,
                $resolvedAt,
                $signedDocument($ticket, $resolvedAt, $machineCode),
                $resolvedAt,
            ]
        );
    };

    $coldBreachSheet = $insertSheet((int)$coldBreach['id'], 'INC-CONS-COLD-B', '2026-12-03 05:00:00+01', 'CONS-COLD');
    $insertSheet((int)$coldOk['id'], 'INC-CONS-COLD-O', '2026-12-04 03:00:00+01', 'CONS-COLD');
    $insertSheet((int)$machineCLast['id'], 'INC-CONS-BAJA', '2026-12-11 11:00:00+01', 'CONS-BAJA');

    $location = (new PdoLocationRepository($pdo))->findBySiteCode('SHV-CONS');
    if ($location === null) {
        throw new RuntimeException('La sede de la certificación no se encontró en el esquema aislado.');
    }

    $siteToken = (new AuthService())->generateSiteToken($location);
    $router = AppRouter::create();

    $dispatch = static function (string $path, array $query = []) use ($router, $siteToken): array {
        $response = $router->dispatch(new Request('GET', $path, $query, [], [
            'Authorization' => 'Bearer ' . $siteToken,
        ]));
        $decoded = json_decode($response->getBody(), true);

        return [$response, is_array($decoded) ? $decoded : []];
    };

    // ─────────────────────────────────────────────────────────────────────
    // 1. Art. II · prioridad sanitaria
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- 1. Art. II · techo de 240 min, alerta y orden sanitario (QA-3) ---\n";

    [$historyResponse, $historyBody] = $dispatch('/api/site/service-history', ['month' => '2026-12', 'per_page' => '50']);
    $history = $historyBody['data'] ?? [];
    $byTicket = array_column($history['items'] ?? [], null, 'ticket_code');

    $assert('1.1 El histórico responde 200', $historyResponse->getStatusCode() === 200, (string)$historyResponse->getStatusCode());
    $assert(
        '1.2 El enfriamiento de 300 min incumple el techo sanitario de 240 min',
        ($byTicket['INC-CONS-COLD-B']['effective_sla_target_minutes'] ?? 0) === 240
        && ($byTicket['INC-CONS-COLD-B']['sla_outcome'] ?? '') === 'BREACHED'
        && ($byTicket['INC-CONS-COLD-B']['net_resolution_seconds'] ?? 0) === 18000
    );
    $assert(
        '1.3 El enfriamiento de 180 min cumple aunque su objetivo fuese 1440',
        ($byTicket['INC-CONS-COLD-O']['effective_sla_target_minutes'] ?? 0) === 240
        && ($byTicket['INC-CONS-COLD-O']['sla_outcome'] ?? '') === 'COMPLIANT'
    );
    $assert('1.4 La fila sanitaria publica is_cold_chain_risk', ($byTicket['INC-CONS-COLD-B']['is_cold_chain_risk'] ?? false) === true);

    [$summaryResponse, $summaryBody] = $dispatch('/api/site/service-history/sla-summary', ['month' => '2026-12']);
    $summary = $summaryBody['data']['summary'] ?? [];
    $assert('1.5 El resumen responde 200', $summaryResponse->getStatusCode() === 200);
    $assert('1.6 El resumen cuenta dos actuaciones de frío', ($summary['cold_chain_total'] ?? 0) === 2);
    $assert('1.7 El resumen enciende la alerta sanitaria', ($summary['has_cold_chain_alert'] ?? false) === true);
    $assert('1.8 El resumen cuenta un incumplimiento térmico', ($summary['cold_chain_breached_count'] ?? 0) === 1);

    [$reportResponse, $reportBody] = $dispatch('/api/site/service-history/sla-report', ['month' => '2026-12']);
    $report = $reportBody['data'] ?? [];
    $assert('1.9 El informe responde 200', $reportResponse->getStatusCode() === 200);
    $byMachine = array_column($report['by_machine'] ?? [], null, 'machine_code');
    $codes = array_column($report['by_machine'] ?? [], 'machine_code');
    $assert(
        '1.10 La máquina con frío incumplido encabeza el orden sanitario (QA-3)',
        ($codes[0] ?? '') === 'CONS-COLD'
        && ($byMachine['CONS-COLD']['cold_chain_breached_count'] ?? 0) === 1
    );
    $assert(
        '1.11 La máquina térmica va por delante aunque tenga menos incumplimientos totales',
        ($byMachine['CONS-WARM']['breached_count'] ?? 0) === 3
        && ($byMachine['CONS-WARM']['cold_chain_breached_count'] ?? -1) === 0
    );

    // ─────────────────────────────────────────────────────────────────────
    // 2. Art. III · bajas lógicas, exclusión del borrado e inmutabilidad
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- 2. Art. III · histórico inmutable y baja lógica ---\n";

    $assert('2.1 El expediente con baja lógica queda fuera del histórico', !isset($byTicket['INC-CONS-DELETED']));
    $assert(
        '2.2 La máquina dada de baja sigue consultable con is_active false',
        ($byTicket['INC-CONS-BAJA']['machine_is_active'] ?? true) === false
        && ($byTicket['INC-CONS-BAJA']['status'] ?? '') === 'RESOLVED'
    );
    $assert(
        '2.3 La cancelada entra en el histórico sin motivo',
        ($byTicket['INC-CONS-CANCEL']['status'] ?? '') === 'CANCELLED'
        && ($byTicket['INC-CONS-CANCEL']['cancellation_notice'] ?? '') === 'Actuación cancelada · No computa en SLA'
    );

    [$sheetResponse, $sheetBody] = $dispatch('/api/site/incidents/INC-CONS-COLD-B/service-sheet');
    $assert('2.4 El albarán responde 200', $sheetResponse->getStatusCode() === 200);
    $auditRows = static function (string $action) use ($pdo): array {
        $statement = $pdo->prepare('SELECT id, entity_type, entity_id, user_role, metadata FROM audit_log WHERE action = :action');
        $statement->execute([':action' => $action]);

        return $statement->fetchAll();
    };
    $reportEvents = $auditRows('VIEW_SITE_SLA_REPORT');
    $sheetEvents = $auditRows('VIEW_SERVICE_SHEET');
    $assert('2.5 El informe dejó su evento inmutable', count($reportEvents) === 1 && ($reportEvents[0]['entity_type'] ?? '') === 'LOCATION');
    $assert('2.6 El albarán dejó su evento inmutable', count($sheetEvents) === 1 && ($sheetEvents[0]['entity_type'] ?? '') === 'TICKET');

    $auditDeleteRejected = false;
    try {
        $pdo->exec('DELETE FROM audit_log WHERE id = ' . (int)$reportEvents[0]['id']);
    } catch (PDOException $exception) {
        $auditDeleteRejected = true;
    }
    $assert('2.7 El borrado de audit_log se rechaza', $auditDeleteRejected);

    $sheetUpdateRejected = false;
    try {
        $pdo->exec("UPDATE incident_service_sheets SET signer_name = '' WHERE id = {$coldBreachSheet}");
    } catch (PDOException $exception) {
        $sheetUpdateRejected = true;
    }
    $sheetDeleteRejected = false;
    try {
        $pdo->exec('DELETE FROM incident_service_sheets WHERE id = ' . $coldBreachSheet);
    } catch (PDOException $exception) {
        $sheetDeleteRejected = true;
    }
    $assert('2.8 La hoja firmada no admite modificación', $sheetUpdateRejected);
    $assert('2.9 La hoja firmada no admite borrado', $sheetDeleteRejected);

    // ─────────────────────────────────────────────────────────────────────
    // 3. Art. IV · cero DDL, cero dependencias y residuo cero
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- 3. Art. IV · 61 tablas, 67 ENUM, 38 migraciones y 0 dependencias ---\n";

    $tables = PostgresFixtureBuilder::tables($pdo);
    $assert('3.1 El esquema conserva 61 tablas', count($tables) === SHV05_EXPECTED_TABLES, 'contadas ' . count($tables));

    $enums = (int)$pdo->query(
        "SELECT COUNT(*) FROM pg_type t
           JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE t.typtype = 'e' AND n.nspname = current_schema()"
    )->fetchColumn();
    $assert('3.2 El esquema conserva 67 tipos ENUM', $enums === SHV05_EXPECTED_ENUMS, 'contados ' . $enums);

    $migrations = glob($projectRoot . '/database/supabase_migrations/*.sql') ?: [];
    $assert('3.3 El repositorio conserva 38 migraciones', count($migrations) === SHV05_EXPECTED_MIGRATIONS, 'contadas ' . count($migrations));

    $sourceText = '';
    foreach (SHV05_MODULE_SOURCES as $source) {
        $sourceText .= $normalized($read($source)) . "\n";
    }
    $assert('3.4 Las fuentes del módulo no borran filas', preg_match('/\b(DELETE\s+FROM|TRUNCATE)\b/i', $sourceText) !== 1);
    $assert(
        '3.5 Las fuentes del módulo no declaran DDL',
        preg_match('/\b(CREATE|ALTER|DROP)\s+(TABLE|TYPE|INDEX|VIEW|MATERIALIZED\s+VIEW)\b/i', $sourceText) !== 1
    );
    $assert('3.6 El repositorio no declara dependencias externas', !is_file($projectRoot . '/composer.json'));

    preg_match_all('/^use\s+([^;]+);/m', $sourceText, $imports);
    $foreignImports = array_values(array_filter(
        array_map('trim', $imports[1] ?? []),
        static fn (string $import): bool => !str_starts_with($import, 'VendGuard\\')
            && !in_array($import, SHV05_ALLOWED_IMPORTS, true)
    ));
    $assert('3.7 Todos los imports son dominio propio o clases nativas permitidas', $foreignImports === [], implode(', ', $foreignImports));

    // ─────────────────────────────────────────────────────────────────────
    // 4. Art. V.4 · opacidad absoluta de las cuatro respuestas
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- 4. Art. V.4 · lista blanca y doble enmascaramiento (Q2, Q6) ---\n";

    [$allHistoryResponse] = $dispatch('/api/site/service-history', ['month' => 'all']);
    [$summaryResponse] = $dispatch('/api/site/service-history/sla-summary', ['month' => '2026-12']);
    [$reportResponse] = $dispatch('/api/site/service-history/sla-report', ['month' => '2026-12']);

    $bodies = [
        'listado' => $allHistoryResponse->getBody(),
        'resumen' => $summaryResponse->getBody(),
        'informe' => $reportResponse->getBody(),
        'albarán' => $sheetResponse->getBody(),
    ];

    $markers = [
        'MOTIVO-INTERNO-CANCELACION-77',
        '987654.32',
        'SP-INTERNO-XYZ',
        'DESTINO-TALLER-SECRETO',
        'RC-SECRETA-42',
        'SOL-SECRETA-42',
        'NOTA-INTERNA-SECRETA',
        'CUSTODIA-SECRETA',
        'ZONA-SECRETA',
        'VAN-STOCK-SECRETO',
        'OFFLINE-SECRETO',
        'RECAUDACION-SECRETA',
        '+34 699 999 999',
        'reportero.secreto@example.test',
        'Técnico Real Protegido',
        '12345678Z',
        'SERIAL-SECRETO',
    ];

    foreach ($bodies as $label => $body) {
        $leaked = array_values(array_filter($markers, static fn (string $marker): bool => str_contains($body, $marker)));
        $assert("4.1 La respuesta de {$label} no contiene ningún marcador privado", $leaked === [], implode(', ', $leaked));
    }

    $forbiddenKeySet = array_fill_keys(SHV05_FORBIDDEN_KEYS, true);
    foreach ($bodies as $label => $body) {
        $decodedBody = json_decode($body, true);
        $keys = [];
        $collectKeys($decodedBody, $keys);
        $present = array_values(array_filter(array_keys($keys), static fn (string $key): bool => isset($forbiddenKeySet[$key])));
        $assert("4.2 La respuesta de {$label} no publica claves internas", $present === [], implode(', ', $present));
    }

    $parts = $sheetBody['data']['document']['parts'] ?? [];
    $assert(
        '4.3 Las piezas del albarán solo llevan nombre y cantidad',
        $parts === [['name' => 'Pieza pública', 'quantity' => 1]]
    );
    $signerDocument = (string)($sheetBody['data']['sheet']['signer_document'] ?? '');
    $assert('4.4 El DNI del firmante llega enmascarado con 4 visibles', $signerDocument === '*****678Z');
    $assert(
        '4.5 El técnico del documento sale como alias oficial, sin id',
        ($sheetBody['data']['document']['technician'] ?? []) === ['name' => 'Servicio Técnico Oficial · Operador #' . sprintf('%02d', $technicianId)]
    );
    $assert('4.6 El documento no publica la máquina de serie', !isset($sheetBody['data']['document']['machine']['serial_number']));

    // ─────────────────────────────────────────────────────────────────────
    // 5. Art. VI · alcance intacto
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- 5. Art. VI · integridad de los ficheros protegidos ---\n";

    foreach (SHV05_PROTECTED_FILES as $relative => $expectedHash) {
        $actualHash = hash('sha256', $normalized($read($relative)));
        $assert('5.1 Huella intacta de ' . basename($relative), hash_equals($expectedHash, $actualHash), $actualHash);
    }

    $protectedMarker = false;
    foreach (array_keys(SHV05_PROTECTED_FILES) as $relative) {
        $contents = strtolower($read($relative));
        if (str_contains($contents, 'site-service-history') || str_contains($contents, 'siteservicehistory')) {
            $protectedMarker = true;
        }
    }
    $assert('5.2 Los ficheros protegidos no mencionan el Módulo 43', !$protectedMarker);
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[EXCEPCIÓN] " . $exception->getMessage() . "\n" . $exception->getTraceAsString() . "\n");
    $failures++;
} finally {
    try {
        if ($schemaReady) {
            PostgresFixtureBuilder::dropIsolationSchema($pdo, SHV05_SCHEMA);
        }
        $statement = $pdo->prepare('SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = ?');
        $statement->execute([SHV05_SCHEMA]);
        $residue = (int)$statement->fetchColumn();
    } catch (Throwable $exception) {
        fwrite(STDERR, "\n[RESIDUO] No se pudo verificar la limpieza: " . $exception->getMessage() . "\n");
        $failures++;
    }
}

$assert('6.1 El esquema aislado no deja residuo', $residue === 0, 'encontrados ' . (int)$residue);

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions}\n";
echo ($failures === 0 ? " RESULTADO: 100% EN VERDE\n" : " RESULTADO: {$failures} FALLO(S) DETECTADO(S)\n");
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
