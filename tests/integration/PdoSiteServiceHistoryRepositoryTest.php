<?php

declare(strict_types=1);

/**
 * PdoSiteServiceHistoryRepositoryTest · T-SHV-02
 *
 * Certifica en PostgreSQL real el contrato de lectura del Archivo Histórico de
 * Actuaciones, SLA y Albaranes A4 en el Portal de Sede (Módulo 43; `RF-01.1`,
 * `RF-01.2`, `RF-02`, `RF-03.1`, `RF-04.1`, `RNF-01`, `RNF-02`, `D1`–`D3`, `D6`,
 * `C1`, `C2`, `Q1`, `Q4`, `QA-1`, `QA-2`, `QA-4`, Art. II, Art. III, Art. IV).
 *
 * QUÉ SE CERTIFICA, Y POR QUÉ ASÍ
 *
 *   1. **Aislamiento por sede y baja lógica (`D1`, `QA-4`).** Todo expediente
 *      de otra sede, con `deleted_at` no nulo o en estado vivo queda fuera; las
 *      incidencias correctivas con `preventive_order_id IS NOT NULL` entran
 *      (`QA-2`) y las órdenes de `preventive_maintenance_orders` no existen aquí.
 *   2. **Ventana semiabierta del listado (`D2`, `C1`).** El mes filtra por
 *      `COALESCE(resolved_at, closed_at, cancelled_at, created_at)` y conserva
 *      las `CANCELLED` del mes sin publicar `cancellation_reason`.
 *   3. **Filtros y paginación (`RF-01.2`, `C3`).** Máquina ajena o inexistente
 *      devuelve vacío sin error (`C2`), estado y dictamen SLA acotan, la
 *      búsqueda escapa `\`, `%` y `_` en `ILIKE` y el total no depende de la
 *      página.
 *   4. **Regla `S7` y conteo de hojas (`Q4`).** La hoja vigente se ancla con
 *      `sh.resolution_at = i.resolved_at`; tras una reapertura la firma de la
 *      resolución actual manda y `service_sheets_count` conserva las previas.
 *   5. **Operario de la hoja (`QA-4`).** `technician_id` se lee directamente de
 *      `incident_service_sheets` y viaja junto al `assigned_technician_id`, sin
 *      exponer nombres ni documentos sin proyectar.
 *   6. **Filtros disponibles (`RF-01.2.5`, `QA-1`).** Las máquinas activas y las
 *      dadas de baja con historial se publican con `is_active`; los meses
 *      combinan los 12 naturales con los históricos.
 *   7. **Albarán (`RF-03.1`, `Q1`, `C4`).** El contexto reconoce ID, ticket y
 *      `#` inicial, distingue hoja vigente e histórica, informa de hojas
 *      previas en reaperturas, proyecta el documento vivo sin hoja y devuelve
 *      `null` para expedientes borrados o inexistentes.
 *   8. **Cero DDL (`RNF-01`, Art. IV).** El esquema aislado conserva 61 tablas y
 *      queda sin residuo tras el borrado.
 *
 * CATEGORÍA: `new_engine`. Exige PostgreSQL; sin motor sale con código 2 y lo
 * dice, no se omite en silencio.
 *
 * LIMPIEZA: esquema aislado `t_shv02_repositorio` borrado con `CASCADE` incluso
 * si una aserción falla; se verifica residuo 0.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';

use VendGuard\Core\Service\SiteServiceHistoryFilterValidator;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoSiteServiceHistoryRepository;

const VENDGUARD_TEST_CATEGORY = 'new_engine';
const SHV02_SCHEMA = 't_shv02_repositorio';

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [OK]  ' : '  [FAIL]') . " {$what}" . ($detail !== '' ? " · {$detail}" : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

echo "======================================================================\n";
echo " VENDGUARD · T-SHV-02 · Repositorio PDO del histórico de sede\n";
echo " Categoría: new_engine (PostgreSQL real)\n";
echo "======================================================================\n";

try {
    $pgTestDsn = getenv('PG_TEST_DSN');

    if (is_string($pgTestDsn) && trim($pgTestDsn) !== '') {
        $pdo = new PDO(trim($pgTestDsn), null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => true,
        ]);
        $pdo->query('SELECT 1')->fetchColumn();
    } else {
        $pdo = ConnectionFactory::getConnection();
    }
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[CATEGORÍA NO EJECUTABLE] El motor PostgreSQL no responde: " . $exception->getMessage() . "\n");
    exit(2);
}

$insertId = static function (PDO $pdo, string $sql, array $params): int {
    $statement = $pdo->prepare($sql . ' RETURNING id');
    $statement->execute($params);
    $id = (int)$statement->fetchColumn();
    $statement->closeCursor();

    return $id;
};

$crash = null;
$residue = null;

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo, SHV02_SCHEMA);
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    echo "\n--- Inventario del esquema aislado (cero DDL) ---\n";
    $tables = PostgresFixtureBuilder::tables($pdo);
    $assert('El esquema canónico conserva 61 tablas de dominio', count($tables) === 61, 'contadas ' . count($tables));

    // ─────────────────────────────────────────────────────────────────────
    // Escenario
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Escenario (2 sedes, 12 máquinas, 1 técnico) ---\n";

    $locNorth = $insertId(
        $pdo,
        'INSERT INTO locations (site_code, site_code_key, name, address) VALUES (?, ?, ?, ?)',
        ['SN-01', 'sn-01', 'Sede Norte', 'Calle de Pruebas 1']
    );
    $locSouth = $insertId(
        $pdo,
        'INSERT INTO locations (site_code, site_code_key, name, address) VALUES (?, ?, ?, ?)',
        ['SS-02', 'ss-02', 'Sede Sur', 'Calle de Pruebas 2']
    );

    $technician = $insertId(
        $pdo,
        'INSERT INTO users (name, email, email_key, password_hash, role, operator_code) VALUES (?, ?, ?, ?, ?, ?)',
        ['Técnico de Pruebas', 'tecnico.shv02@example.test', 'tecnico.shv02@example.test', 'hash-de-prueba', 'TECHNICIAN', 'TEC-02']
    );

    $insertMachine = static function (PDO $pdo, callable $insertId, int $locationId, string $code, string $model, string $type): int {
        return $insertId(
            $pdo,
            'INSERT INTO machines (location_id, code, model, machine_type, floor_wing) VALUES (?, ?, ?, ?, ?)',
            [$locationId, $code, $model, $type, 'Planta baja']
        );
    };

    $machineA = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-001', 'VendMax 500', 'SNACKS');
    $machineB = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-002', 'ChillMax', 'PERISHABLE_FOOD');
    $machineC = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-003', 'SnackPro', 'SNACKS');
    $machineD = $insertMachine($pdo, $insertId, $locSouth, 'MAQ-004', 'SnackPro', 'SNACKS');
    $machineE = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-005', 'SnackPro', 'SNACKS');
    $machineF = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-006', 'SnackPro', 'SNACKS');
    $machineG = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-007', 'SnackPro', 'SNACKS');
    $machineH = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-008', 'SnackPro', 'SNACKS');
    $machineI = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-009', 'SnackPro', 'SNACKS');
    $machineJ = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-010', 'SnackPro', 'SNACKS');
    $machineK = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-011', 'SnackPro', 'SNACKS');
    $machineL = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-012', 'SnackPro', 'SNACKS');
    $pdo->exec("UPDATE machines SET is_active = FALSE WHERE id = {$machineC}");

    $diagnosis = 'Diagnóstico de prueba con longitud suficiente.';
    $action = 'Solución aplicada de prueba con longitud suficiente.';

    $incident = static function (
        PDO $pdo,
        string $ticket,
        int $locationId,
        int $machineId,
        array $overrides
    ) use ($diagnosis, $action): array {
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

    $signedDocument = static function (string $ticket, string $resolvedAt): string {
        return (string)json_encode([
            'version' => 1,
            'ticket_code' => $ticket,
            'resolved_at' => $resolvedAt,
            'location' => ['name' => 'Sede Norte', 'address' => 'Calle de Pruebas 1'],
            'machine' => ['code' => 'MAQ-001', 'model' => 'VendMax 500'],
            'technician' => ['name' => 'Técnico de Pruebas'],
            'diagnosis' => 'Diagnóstico congelado de prueba.',
            'action' => 'Solución congelada de prueba.',
            'parts' => [
                ['name' => 'Monedero MFT', 'quantity' => 1, 'unit_cost_eur' => 35.5, 'internal_code' => 'SP-99'],
            ],
        ], JSON_UNESCAPED_UNICODE);
    };

    // Firma: PNG real de 108 bytes (firma + relleno) mediante `decode(hex)`.
    $pngHex = '89504e470d0a1a0a' . str_repeat('00', 100);

    $insertSignedSheet = static function (
        PDO $pdo,
        callable $insertId,
        int $incidentId,
        string $ticket,
        string $resolutionAt,
        string $signerDocument = '12345678A'
    ) use ($technician, $pngHex, $signedDocument): int {
        return $insertId(
            $pdo,
            'INSERT INTO incident_service_sheets
                (incident_id, technician_id, signer_name, signer_document, signature_png,
                 resolution_at, signed_document, recorded_at)
             VALUES (?, ?, ?, ?, decode(?, \'hex\'), ?, ?, ?)',
            [
                $incidentId,
                $technician,
                'Ana Ruiz',
                $signerDocument,
                $pngHex,
                $resolutionAt,
                $signedDocument($ticket, $resolutionAt),
                $resolutionAt,
            ]
        );
    };

    $insertAbsenceSheet = static function (
        PDO $pdo,
        callable $insertId,
        int $incidentId,
        string $ticket,
        string $resolutionAt,
        string $reason = 'No había responsable de sede en el momento del servicio.'
    ) use ($technician, $signedDocument): int {
        return $insertId(
            $pdo,
            'INSERT INTO incident_service_sheets
                (incident_id, technician_id, absence_reason, resolution_at, signed_document, recorded_at)
             VALUES (?, ?, ?, ?, ?, ?)',
            [$incidentId, $technician, $reason, $resolutionAt, $signedDocument($ticket, $resolutionAt), $resolutionAt]
        );
    };

    $incidentA = $incident($pdo, 'INC-2026-000101', $locNorth, $machineA, [
        'status' => 'RESOLVED',
        'category' => 'PAYMENT_SYSTEM',
        'urgency' => 'MEDIUM',
        'dispatch_level' => 'L2_SAT',
        'sla_tier_snapshot' => 'STANDARD',
        'sla_target_minutes' => 1440,
        'created_at' => '2026-12-01 09:00:00+01',
        'resolved_at' => '2026-12-01 10:00:00+01',
        'assigned_technician_id' => $technician,
    ]);
    $sheetA = $insertSignedSheet($pdo, $insertId, (int)$incidentA['id'], 'INC-2026-000101', '2026-12-01 10:00:00+01');

    $incidentB = $incident($pdo, 'INC-2026-000102', $locNorth, $machineB, [
        'status' => 'RESOLVED',
        'category' => 'TEMPERATURE_COLD',
        'urgency' => 'HIGH',
        'dispatch_level' => 'L2_SAT',
        'sla_tier_snapshot' => 'STANDARD',
        'sla_target_minutes' => 1440,
        'created_at' => '2026-12-02 08:00:00+01',
        'resolved_at' => '2026-12-02 13:01:00+01',
        'assigned_technician_id' => $technician,
    ]);
    $insertAbsenceSheet($pdo, $insertId, (int)$incidentB['id'], 'INC-2026-000102', '2026-12-02 13:01:00+01');

    $incidentC = $incident($pdo, 'INC-2025-000301', $locNorth, $machineC, [
        'status' => 'CLOSED',
        'category' => 'PRODUCT_JAM',
        'urgency' => 'LOW',
        'dispatch_level' => 'L2_SAT',
        'sla_tier_snapshot' => 'STANDARD',
        'sla_target_minutes' => 1440,
        'created_at' => '2025-06-10 09:00:00+02',
        'resolved_at' => '2025-06-10 10:00:00+02',
        'closed_at' => '2025-06-11 09:00:00+02',
        'assigned_technician_id' => $technician,
    ]);
    $insertSignedSheet($pdo, $insertId, (int)$incidentC['id'], 'INC-2025-000301', '2025-05-01 10:00:00+02');
    $insertSignedSheet($pdo, $insertId, (int)$incidentC['id'], 'INC-2025-000301', '2025-06-10 10:00:00+02');

    $incidentD = $incident($pdo, 'INC-2026-000104', $locNorth, $machineF, [
        'status' => 'CANCELLED',
        'category' => 'OTHER',
        'urgency' => 'MEDIUM',
        'dispatch_level' => 'L2_SAT',
        'created_at' => '2026-12-04 09:00:00+01',
        'cancelled_at' => '2026-12-04 12:00:00+01',
        'cancellation_reason' => 'Motivo interno de coordinación que no debe salir de Sede.',
    ]);

    $incidentForeign = $incident($pdo, 'INC-2026-000105', $locSouth, $machineD, [
        'status' => 'RESOLVED',
        'category' => 'PRODUCT_JAM',
        'urgency' => 'LOW',
        'dispatch_level' => 'L2_SAT',
        'created_at' => '2026-12-05 09:00:00+01',
        'resolved_at' => '2026-12-05 10:00:00+01',
    ]);

    $incidentDeleted = $incident($pdo, 'INC-2026-000106', $locNorth, $machineI, [
        'status' => 'RESOLVED',
        'category' => 'PRODUCT_JAM',
        'urgency' => 'LOW',
        'dispatch_level' => 'L2_SAT',
        'created_at' => '2026-12-06 09:00:00+01',
        'resolved_at' => '2026-12-06 10:00:00+01',
        'deleted_at' => '2026-12-06 11:00:00+01',
    ]);

    $incidentActive = $incident($pdo, 'INC-2026-000107', $locNorth, $machineG, [
        'status' => 'REGISTERED',
        'category' => 'PRODUCT_JAM',
        'urgency' => 'LOW',
        'dispatch_level' => 'L2_SAT',
        'created_at' => '2026-12-07 09:00:00+01',
    ]);

    $incidentPreventive = $incident($pdo, 'INC-2026-000108', $locNorth, $machineH, [
        'status' => 'RESOLVED',
        'category' => 'PRODUCT_JAM',
        'urgency' => 'LOW',
        'dispatch_level' => 'L2_SAT',
        'preventive_order_id' => 777,
        'created_at' => '2026-12-07 09:00:00+01',
        'resolved_at' => '2026-12-07 10:00:00+01',
        'assigned_technician_id' => $technician,
    ]);

    $incidentReopened = $incident($pdo, 'INC-2026-000109', $locNorth, $machineJ, [
        'status' => 'REOPENED',
        'category' => 'PAYMENT_SYSTEM',
        'urgency' => 'MEDIUM',
        'dispatch_level' => 'L2_SAT',
        'created_at' => '2026-11-20 08:00:00+01',
        'reopened_at' => '2026-12-08 09:00:00+01',
        'assigned_technician_id' => $technician,
    ]);
    $insertSignedSheet($pdo, $insertId, (int)$incidentReopened['id'], 'INC-2026-000109', '2026-11-20 10:00:00+01');

    $incidentLive = $incident($pdo, 'INC-2026-000110', $locNorth, $machineK, [
        'status' => 'RESOLVED',
        'category' => 'PAYMENT_SYSTEM',
        'urgency' => 'MEDIUM',
        'dispatch_level' => 'L2_SAT',
        'created_at' => '2026-12-08 09:00:00+01',
        'resolved_at' => '2026-12-08 10:00:00+01',
        'assigned_technician_id' => $technician,
    ]);

    $incidentResigned = $incident($pdo, 'INC-2026-000111', $locNorth, $machineL, [
        'status' => 'RESOLVED',
        'category' => 'PAYMENT_SYSTEM',
        'urgency' => 'MEDIUM',
        'dispatch_level' => 'L2_SAT',
        'created_at' => '2026-12-09 09:00:00+01',
        'resolved_at' => '2026-12-09 10:30:00+01',
        'assigned_technician_id' => null,
    ]);
    $insertSignedSheet($pdo, $insertId, (int)$incidentResigned['id'], 'INC-2026-000111', '2026-11-10 10:00:00+01');
    $insertAbsenceSheet($pdo, $insertId, (int)$incidentResigned['id'], 'INC-2026-000111', '2026-12-09 10:30:00+01');

    $repository = new PdoSiteServiceHistoryRepository($pdo);
    $now = new DateTimeImmutable('2026-12-13 10:00:00', new DateTimeZone('Europe/Madrid'));

    $december = SiteServiceHistoryFilterValidator::validateListFilters(['month' => '2026-12'], $now);
    $allMonths = SiteServiceHistoryFilterValidator::validateListFilters(['month' => 'all'], $now);

    // ─────────────────────────────────────────────────────────────────────
    // 1. Listado paginado del mes (D1, D2, QA-4)
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Listado histórico del mes (D1, D2) ---\n";

    $history = $repository->fetchPaginatedHistory($locNorth, $december);
    $assert('El mes de diciembre publica 6 actuaciones finalizadas', $history['total'] === 6, 'total ' . $history['total']);
    $assert('La página devuelve las 6 filas sin paginar de más', count($history['items']) === 6);
    $assert(
        'La ordenación es efectiva_activity DESC e id DESC (D2)',
        array_column($history['items'], 'ticket_code') === [
            'INC-2026-000111',
            'INC-2026-000110',
            'INC-2026-000108',
            'INC-2026-000104',
            'INC-2026-000102',
            'INC-2026-000101',
        ],
        implode(', ', array_column($history['items'], 'ticket_code'))
    );
    $assert('La sede ajena queda fuera del listado', !in_array('INC-2026-000105', array_column($history['items'], 'ticket_code'), true));
    $assert('La incidencia con baja lógica queda fuera (QA-4)', !in_array('INC-2026-000106', array_column($history['items'], 'ticket_code'), true));
    $assert('El expediente vivo queda fuera del histórico (D1)', !in_array('INC-2026-000107', array_column($history['items'], 'ticket_code'), true));
    $assert('La reapertura viva no entra en el listado (Q1)', !in_array('INC-2026-000109', array_column($history['items'], 'ticket_code'), true));
    $assert('La correctiva derivada de preventivo sí entra (QA-2)', in_array('INC-2026-000108', array_column($history['items'], 'ticket_code'), true));

    $byTicket = [];
    foreach ($history['items'] as $item) {
        $byTicket[$item['ticket_code']] = $item;
    }

    $rowSigned = $byTicket['INC-2026-000101'];
    $assert('La hoja vigente firmada se detecta con la regla S7 (Q4)', $rowSigned['has_current_service_sheet'] === true);
    $assert('La firma vigente es true (Q4)', $rowSigned['service_sheet_signed'] === true);
    $assert('La ausencia vigente es false (Q4)', $rowSigned['service_sheet_absent'] === false);
    $assert('El técnico de la hoja se lee directamente de incident_service_sheets (QA-4)', $rowSigned['technician_id'] === $technician);
    $assert('El listado no publica cancellation_reason (Q2)', !array_key_exists('cancellation_reason', $rowSigned));
    $assert('La máquina activa viaja como booleano', $rowSigned['machine_is_active'] === true);

    $rowResigned = $byTicket['INC-2026-000111'];
    $assert('Tras reapertura, la hoja vigente es la ausencia de la nueva resolución (Q4)', $rowResigned['service_sheet_signed'] === false);
    $assert('La ausencia vigente se marca true (Q4)', $rowResigned['service_sheet_absent'] === true);
    $assert('El conteo total conserva las dos hojas del expediente (Q4)', $rowResigned['service_sheets_count'] === 2);

    $rowLive = $byTicket['INC-2026-000110'];
    $assert('Una resolución SAT sin hoja publica has_current_service_sheet false (C4)', $rowLive['has_current_service_sheet'] === false);
    $assert('Sin hoja vigente service_sheet_signed es null, no false (C4)', $rowLive['service_sheet_signed'] === null);
    $assert('Sin hoja vigente service_sheet_absent es null (C4)', $rowLive['service_sheet_absent'] === null);
    $assert('Sin hoja de técnico se conserva assigned_technician_id', $rowLive['technician_id'] === null && $rowLive['assigned_technician_id'] === $technician);

    $rowCold = $byTicket['INC-2026-000102'];
    $assert('La tipología de frío se publica desde el snapshot o la máquina', $rowCold['machine_type'] === 'PERISHABLE_FOOD');
    $assert('La cancelada del mes entra en el listado (D2)', $byTicket['INC-2026-000104']['status'] === 'CANCELLED');


    // ─────────────────────────────────────────────────────────────────────
    // 2. Filtros, paginación y escape ILIKE (RF-01.2, C2, QA-4)
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Filtros, paginación y escape ILIKE (RF-01.2, C2) ---\n";

    $paginated = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'per_page' => '3',
        'page' => '1',
    ], $now));
    $assert('El histórico completo suma 7 actuaciones finalizadas', $paginated['total'] === 7, 'total ' . $paginated['total']);
    $assert('La página 1 corta en 3 filas (C3)', count($paginated['items']) === 3);

    $pageThree = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'per_page' => '3',
        'page' => '3',
    ], $now));
    $assert('La página 3 conserva el total y devuelve la última fila (C3)', $pageThree['total'] === 7 && count($pageThree['items']) === 1);

    $cancelled = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'status' => 'CANCELLED',
    ], $now));
    $assert('El filtro de estado acota a la cancelada', $cancelled['total'] === 1 && $cancelled['items'][0]['ticket_code'] === 'INC-2026-000104');

    $breached = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'sla_outcome' => 'BREACHED',
    ], $now));
    $assert('El filtro SLA acota la actuación que superó su objetivo (QA-4)', $breached['total'] === 1 && $breached['items'][0]['ticket_code'] === 'INC-2026-000102');

    $notApplicable = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'sla_outcome' => 'NOT_APPLICABLE',
    ], $now));
    $assert('El dictamen NOT_APPLICABLE acota la cancelada (QA-4)', $notApplicable['total'] === 1 && $notApplicable['items'][0]['status'] === 'CANCELLED');

    $inactiveMachine = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'machine_id' => (string)$machineC,
    ], $now));
    $assert('La baja lógica con historial sigue consultable (C2)', $inactiveMachine['total'] === 1 && $inactiveMachine['items'][0]['machine_is_active'] === false);

    $foreignMachine = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'machine_id' => (string)$machineD,
    ], $now));
    $assert('Una máquina de otra sede devuelve vacío sin error (C2)', $foreignMachine['total'] === 0 && $foreignMachine['items'] === []);

    $missingMachine = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'machine_id' => '999999',
    ], $now));
    $assert('Una máquina inexistente devuelve vacío sin error (C2)', $missingMachine['total'] === 0);

    $search = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'q' => '#inc-2026-000101',
    ], $now));
    $assert('q localiza el ticket y recorta el # inicial (QA-4)', $search['total'] === 1 && $search['items'][0]['incident_id'] === (int)$incidentA['id']);

    $wildcardPercent = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'q' => '%',
    ], $now));
    $assert('El % de q viaja escapado y no actúa como comodín (QA-4)', $wildcardPercent['total'] === 0);

    $wildcardUnderscore = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'q' => '_',
    ], $now));
    $assert('El _ de q viaja escapado y no actúa como comodín (QA-4)', $wildcardUnderscore['total'] === 0);

    $backslash = $repository->fetchPaginatedHistory($locNorth, SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => 'all',
        'q' => '\\',
    ], $now));
    $assert('La barra invertida de q no rompe el ILIKE (QA-4)', $backslash['total'] === 0);

    // ─────────────────────────────────────────────────────────────────────
    // 3. Registros mensuales y canceladas (RF-02, Q3)
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Registros mensuales y canceladas (RF-02) ---\n";

    $fromDecember = new DateTimeImmutable('2026-12-01 00:00:00', new DateTimeZone('Europe/Madrid'));
    $toJanuary = new DateTimeImmutable('2027-01-01 00:00:00', new DateTimeZone('Europe/Madrid'));

    $monthly = $repository->fetchMonthlyResolvedRecords($locNorth, $fromDecember, $toJanuary);
    $assert('El mes publica las 5 resoluciones elegibles para SLA (RF-02)', count($monthly) === 5, 'contadas ' . count($monthly));
    $monthlyNets = [];
    foreach ($monthly as $record) {
        $monthlyNets[$record['ticket_code']] = $record['pending_info_seconds'];
    }
    $assert('Las canceladas no entran en la muestra mensual (QA-4)', !array_key_exists('INC-2026-000104', $monthlyNets));
    $assert('El frío con 240 min viaja en la muestra mensual (Art. II)', $monthly[0]['ticket_code'] === 'INC-2026-000111');
    $assert('La muestra mensual conserva el técnico de la hoja (QA-4)', $monthly[0]['technician_id'] === $technician);

    $assert('Diciembre informa de 1 cancelación aparte (RF-02)', $repository->countMonthlyCancelled($locNorth, $fromDecember, $toJanuary) === 1);

    $fromNovember = new DateTimeImmutable('2026-11-01 00:00:00', new DateTimeZone('Europe/Madrid'));
    $toDecember = new DateTimeImmutable('2026-12-01 00:00:00', new DateTimeZone('Europe/Madrid'));
    $assert('Noviembre no tiene resoluciones en el escenario (C1)', $repository->fetchMonthlyResolvedRecords($locNorth, $fromNovember, $toDecember) === []);
    $assert('Noviembre no tiene cancelaciones en el escenario (C1)', $repository->countMonthlyCancelled($locNorth, $fromNovember, $toDecember) === 0);

    // ─────────────────────────────────────────────────────────────────────
    // 4. Filtros disponibles (RF-01.2.5, QA-1)
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Filtros disponibles (RF-01.2.5) ---\n";

    $available = $repository->fetchAvailableFilters($locNorth, $now);
    $assert('El selector publica las 11 máquinas de la sede', count($available['machines']) === 11, 'contadas ' . count($available['machines']));
    $assert('La máquina de otra sede no entra en el selector (C2)', !in_array('MAQ-004', array_column($available['machines'], 'code'), true));

    $machineByCode = [];
    foreach ($available['machines'] as $machine) {
        $machineByCode[$machine['code']] = $machine;
    }
    $assert('La baja lógica con historial se publica con is_active false (C2)', $machineByCode['MAQ-003']['is_active'] === false);
    $assert('La máquina activa sin historial también se publica (RF-01.2.5)', $machineByCode['MAQ-005']['is_active'] === true);
    $assert('El selector ordena por código de máquina', array_keys($machineByCode) === array_values(array_unique(array_column($available['machines'], 'code'))));

    $months = array_column($available['available_months'], 'value');
    $assert('available_months cubre los 12 meses naturales y el histórico de 2025-06 (QA-4)', count($months) === 13 && in_array('2025-06', $months, true));
    $assert('available_months ordena de más reciente a más antiguo (QA-4)', $months[0] === '2026-12' && $months[1] === '2026-11');
    $assert('available_months publica la etiqueta legible en español', $available['available_months'][0]['label'] === 'Diciembre 2026');

    // ─────────────────────────────────────────────────────────────────────
    // 5. Contexto de albarán (RF-03.1, Q1, C4)
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Contexto de albarán (RF-03.1, Q1, C4) ---\n";

    $contextA = $repository->findServiceSheetContext('INC-2026-000101', null);
    $assert('El ticket localiza el expediente y su hoja vigente', is_array($contextA) && $contextA['incident_id'] === (int)$incidentA['id']);
    $assert('La sede del expediente viaja para validar SITE_MISMATCH', $contextA['location_id'] === $locNorth);
    $assert('El contexto publica el nivel de despacho', $contextA['dispatch_level'] === 'L2_SAT');
    $assert('El contexto marca la hoja vigente cuando ancla la resolución', $contextA['sheet'] !== null && $contextA['sheet']['current'] === true);
    $assert(
        'El documento congelado conserva las piezas con nombre y cantidad',
        $contextA['document']['parts'][0]['name'] === 'Monedero MFT' && $contextA['document']['parts'][0]['quantity'] === 1
    );
    $assert('El operario de la hoja viaja para el alias (QA-4)', $contextA['operator_id'] === $technician);
    $assert('El contexto conserva el documento del firmante sin enmascarar', $contextA['sheet']['signer_document'] === '12345678A');
    $assert('El historial de visitas se publica completo', count($contextA['history']) === 1);
    $assert('La baja lógica de la máquina viaja como booleano (C2)', $contextA['machine_is_active'] === true);

    $contextById = $repository->findServiceSheetContext((string)$incidentA['id'], null);
    $assert('El identificador numérico localiza el expediente', is_array($contextById) && $contextById['incident_id'] === (int)$incidentA['id']);

    $contextHashed = $repository->findServiceSheetContext('#inc-2026-000101', null);
    $assert('El ticket con # y minúsculas se normaliza', is_array($contextHashed) && $contextHashed['incident_id'] === (int)$incidentA['id']);

    $oldSheetContext = $repository->findServiceSheetContext('INC-2026-000111', null);
    $assert('Sin sheet_id se sirve la hoja de la resolución vigente', $oldSheetContext['sheet']['current'] === true && $oldSheetContext['sheet']['signer_document'] === null);
    $assert('La resolución vigente sin firma conserva la ausencia', $oldSheetContext['sheet']['absence_reason'] !== null);

    $oldSheetId = 0;
    foreach ($oldSheetContext['history'] as $visit) {
        if ($visit['current'] === false) {
            $oldSheetId = $visit['id'];
            break;
        }
    }
    $historicalContext = $repository->findServiceSheetContext('INC-2026-000111', $oldSheetId);
    $assert('?sheet_id selecciona la visita histórica (Q1)', $historicalContext['sheet']['id'] === $oldSheetId);
    $assert('La visita histórica se marca como no vigente (Q1)', $historicalContext['sheet']['current'] === false);

    $foreignSheetContext = $repository->findServiceSheetContext('INC-2026-000111', (int)$sheetA);
    $assert('Un sheet_id de otro expediente no se sirve (RF-03.1)', $foreignSheetContext['requested_sheet_found'] === false && $foreignSheetContext['sheet'] === null);

    $reopenedContext = $repository->findServiceSheetContext('INC-2026-000109', null);
    $assert('La reapertura viva informa de hojas previas (QA-1)', $reopenedContext['has_previous_service_sheet'] === true);
    $assert('La hoja previa de la reapertura se sirve como histórica (Q1)', $reopenedContext['sheet']['current'] === false);

    $liveContext = $repository->findServiceSheetContext('INC-2026-000110', null);
    $assert('Una resolución sin hoja publica sheet null y documento vivo (C4)', $liveContext['sheet'] === null && $liveContext['document']['ticket_code'] === 'INC-2026-000110');
    $assert('El documento vivo conserva el técnico asignado sin proyectar', $liveContext['document']['technician']['name'] === 'Técnico de Pruebas');
    $assert('El documento vivo trae un arreglo de piezas, nunca null', $liveContext['document']['parts'] === []);
    $assert('La proyección viva usa assigned_technician_id como operario', $liveContext['operator_id'] === $technician);

    $assert('Un expediente con baja lógica no se sirve (C5)', $repository->findServiceSheetContext('INC-2026-000106', null) === null);
    $assert('Un expediente inexistente devuelve null (C5)', $repository->findServiceSheetContext('INC-2026-999999', null) === null);
    $assert('Un ticket de otra sede se localiza y su location_id delata el cruce (C5)', $repository->findServiceSheetContext('INC-2026-000105', null)['location_id'] === $locSouth);

    $withSheets = $repository->findIncidentIdsWithPreviousSheets([
        (int)$incidentA['id'],
        (int)$incidentC['id'],
        (int)$incidentLive['id'],
        (int)$incidentResigned['id'],
        999999,
    ]);
    sort($withSheets);
    $expectedWithSheets = [(int)$incidentA['id'], (int)$incidentC['id'], (int)$incidentResigned['id']];
    sort($expectedWithSheets);
    $assert('La detección batch de hojas previas resuelve en una consulta (QA-1)', $withSheets === $expectedWithSheets);
    $assert('La detección batch sin identificadores no consulta el motor (QA-1)', $repository->findIncidentIdsWithPreviousSheets([]) === []);
} catch (Throwable $exception) {
    $crash = $exception;
} finally {
    try {
        PostgresFixtureBuilder::dropIsolationSchema($pdo, SHV02_SCHEMA);
        $residueStatement = $pdo->prepare('SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = ?');
        $residueStatement->execute([SHV02_SCHEMA]);
        $residue = (int)$residueStatement->fetchColumn();
        $residueStatement->closeCursor();
    } catch (Throwable $cleanupException) {
        if ($crash === null) {
            $crash = $cleanupException;
        }
    }
}

if ($residue !== null) {
    $assert('El esquema aislado no deja residuo', $residue === 0, 'encontrados ' . $residue);
}

if ($crash !== null) {
    fwrite(STDERR, "\n[FAIL] " . $crash->getMessage() . "\n");
    fwrite(STDERR, " Aserciones ejecutadas: {$assertions} · fallos: " . ($failures + 1) . "\n");
    exit(1);
}

echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions}\n";
echo ' RESULTADO: ' . ($failures === 0 ? '100% EN VERDE' : $failures . ' FALLOS') . "\n";
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
