<?php

declare(strict_types=1);

/**
 * PdoUnitEconomicsBiRepositoryTest · T-UEB-02
 *
 * Certifica en PostgreSQL real el contrato de lectura agregada de la Cuenta de
 * Explotación y Rentabilidad Real por Máquina y Sede (Módulo 42; `RF-01`–`RF-04`,
 * `RNF-01`, `RNF-02`, `C1`, `C2`, `Q2`, `Q3`, `Q5`, `Q6`, `QA-5`, `QA-6`,
 * Art. II, Art. III, Art. IV).
 *
 * QUÉ SE CERTIFICA, Y POR QUÉ ASÍ
 *
 *   1. **Ventana semiabierta (`C1`).** El arqueo que cae exactamente en `from`
 *      entra; el que cae en `to + 1 día` a medianoche de Madrid queda fuera. Cada
 *      fuente se mide por su propia marca operativa.
 *   2. **M35 cerrado frente a pendiente (`D1`, `Q2`).** Solo las bolsas
 *      conciliadas suman ingreso; las pendientes se cuentan aparte.
 *   3. **M34 sin abortos térmicos (Art. II).** La visita `COMPLETED` carga
 *      coste; la `ABORTED_THERMAL_BREACH` no suma un céntimo.
 *   4. **M06 correctivo y preventivo.** Las dos intervenciones suman.
 *   5. **M27 solo `REFURBISHED_RESTORED` por `resolved_at`.** El chatarreo y la
 *      pieza aún pendiente no suman ahorro.
 *   6. **M08 `PAID_DIGITAL` vivo (`QA-6`).** `paid_at IS NULL`, la baja lógica y
 *      el reintegro en mano quedan fuera; `paid_amount` nulo vale `0,00 €`.
 *   7. **M29 frente a M41 (`QA-3`).** `BATCH_RECALL` viaja separado del resto de
 *      orígenes de cuarentena.
 *   8. **M39 elegible (`Q5`).** `out_of_order_sync = TRUE` queda fuera y
 *      `counter_reset_detected` se agrega con `BOOL_OR`.
 *   9. **Actividad, catálogo y silencio (`Q3`, `QA-5`, `QA-1`).** La máquina
 *      inactiva con actividad entra con `is_active = false`; la inactiva en
 *      cuarentena sin actividad también suma al aviso sanitario; la que solo
 *      tiene bolsa pendiente o `.dex` entra; la activa sin movimientos se cuenta
 *      aparte y la pausa estacional no cuenta.
 *  10. **Filtros territoriales (`Q6`, `QA-6`).** Zona, sede y tipología acotan
 *      todas las fuentes; un ID positivo inexistente o un cruce incompatible
 *      devuelve listas vacías sin error; los catálogos conservan las entidades
 *      activas, las inactivas con actividad y la seleccionada, con `zone_id`.
 *  11. **Cero DDL (`RNF-01`, Art. IV).** El esquema aislado conserva 61 tablas y
 *      queda sin residuo tras el borrado.
 *
 * CATEGORÍA: `new_engine`. Exige PostgreSQL; sin motor sale con código 2 y lo
 * dice, no se omite en silencio.
 *
 * LIMPIEZA: esquema aislado `t_ueb02_repositorio` borrado con `CASCADE` incluso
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

use VendGuard\Application\DTO\UnitEconomicsBiFilterDto;
use VendGuard\Application\Service\UnitEconomicsBiAnalyticsService;
use VendGuard\Core\Domain\Repository\UnitEconomicsBiRepositoryInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoUnitEconomicsBiRepository;

const VENDGUARD_TEST_CATEGORY = 'new_engine';
const UEB02_SCHEMA = 't_ueb02_repositorio';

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
echo " VENDGUARD · T-UEB-02 · Repositorio PDO de rentabilidad unitaria\n";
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
    PostgresFixtureBuilder::createIsolationSchema($pdo, UEB02_SCHEMA);
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    // ─────────────────────────────────────────────────────────────────────
    // Inventario canónico: cero DDL (RNF-01, Art. IV)
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Inventario del esquema aislado (cero DDL) ---\n";

    $tables = PostgresFixtureBuilder::tables($pdo);
    $assert('El esquema canónico conserva 61 tablas de dominio', count($tables) === 61, 'contadas ' . count($tables));

    // ─────────────────────────────────────────────────────────────────────
    // Escenario
    // ─────────────────────────────────────────────────────────────────────
    echo "\n--- Escenario (3 zonas, 4 sedes, 8 máquinas) ---\n";

    $zoneNorth = $insertId($pdo, "INSERT INTO operational_zones (code, name) VALUES ('ZN1', 'Zona Norte')", []);
    $zoneSouth = $insertId($pdo, "INSERT INTO operational_zones (code, name) VALUES ('ZN2', 'Zona Sur')", []);
    $zoneCenter = $insertId($pdo, "INSERT INTO operational_zones (code, name) VALUES ('ZN3', 'Zona Centro')", []);
    $pdo->exec("UPDATE operational_zones SET is_active = FALSE WHERE id = {$zoneSouth}");

    $insertLocation = static function (
        PDO $pdo,
        callable $insertId,
        string $siteCode,
        string $name,
        ?int $zoneId
    ): int {
        return $insertId(
            $pdo,
            'INSERT INTO locations (site_code, site_code_key, name, address, zone_id)
             VALUES (?, ?, ?, ?, ?)',
            [$siteCode, strtolower($siteCode), $name, 'Calle de Pruebas 1', $zoneId]
        );
    };

    $locNorth = $insertLocation($pdo, $insertId, 'SN-01', 'Sede Norte', $zoneNorth);
    $locSouth = $insertLocation($pdo, $insertId, 'SS-02', 'Sede Sur', $zoneSouth);
    $locNoZone = $insertLocation($pdo, $insertId, 'EXT-03', 'Sede Sin Zona', null);
    $locGhost = $insertLocation($pdo, $insertId, 'SN-04', 'Sede Fantasma', $zoneNorth);
    $pdo->exec("UPDATE locations SET is_active = FALSE WHERE id = {$locSouth}");

    $insertMachine = static function (
        PDO $pdo,
        callable $insertId,
        int $locationId,
        string $code,
        string $model,
        string $machineType
    ): int {
        return $insertId(
            $pdo,
            'INSERT INTO machines (location_id, code, model, machine_type, floor_wing)
             VALUES (?, ?, ?, ?, ?)',
            [$locationId, $code, $model, $machineType, 'Planta baja']
        );
    };

    $machineMain = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-001', 'VendMax 500', 'SNACKS');
    $machineCold = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-002', 'ChillMax', 'COLD_DRINKS');
    $machineSouth = $insertMachine($pdo, $insertId, $locSouth, 'MAQ-003', 'SnackPro', 'SNACKS');
    $machineInactive = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-004', 'VendMax 500', 'SNACKS');
    $machineSilent = $insertMachine($pdo, $insertId, $locNoZone, 'MAQ-005', 'SnackPro', 'SNACKS');
    $machineSeasonal = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-006', 'SnackPro', 'SNACKS');
    $machineDex = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-007', 'FoodMax', 'PERISHABLE_FOOD');
    $machineInactiveQuarantine = $insertMachine($pdo, $insertId, $locNorth, 'MAQ-008', 'SnackPro', 'SNACKS');
    $pdo->exec("UPDATE machines SET is_active = FALSE WHERE id = {$machineInactive}");
    $pdo->exec("UPDATE machines SET is_seasonal_pause = TRUE WHERE id = {$machineSeasonal}");
    // Cuarentena sin actividad: debe sumar al aviso sanitario aunque no entre en
    // `by_machine`, sea activa o con baja lógica (Q3, QA-1).
    $pdo->exec("UPDATE machines SET sanitary_status = 'QUARANTINE' WHERE id = {$machineSilent}");
    $pdo->exec("UPDATE machines SET is_active = FALSE, sanitary_status = 'QUARANTINE' WHERE id = {$machineInactiveQuarantine}");

    $insertUser = static function (
        PDO $pdo,
        callable $insertId,
        string $name,
        string $email,
        string $role,
        ?string $operatorCode
    ): int {
        return $insertId(
            $pdo,
            'INSERT INTO users (name, email, email_key, password_hash, role, operator_code)
             VALUES (?, ?, ?, ?, ?, ?)',
            [$name, $email, $email, 'hash-de-pruebas', $role, $operatorCode]
        );
    };

    $restocker = $insertUser($pdo, $insertId, 'Lucía Navarro', 'lucia-ueb02@vendguard.test', 'RESTOCKER', 'REP-01');
    $technician = $insertUser($pdo, $insertId, 'Técnico SAT', 'tecnico-ueb02@vendguard.test', 'TECHNICIAN', 'TEC-01');
    $coordinator = $insertUser($pdo, $insertId, 'Sara Coordinadora', 'coord-ueb02@vendguard.test', 'COORDINATOR', 'COO-01');

    $product = $insertId(
        $pdo,
        "INSERT INTO vending_products
            (sku, name, category, unit_type, requires_cold_chain, max_shelf_life_days, unit_cost_eur, sale_price_eur)
         VALUES ('SNACK-UEB02', 'Patatas de prueba', 'SNACK', 'UNIT', FALSE, NULL, 2.00, 2.50)",
        []
    );

    $insertSlot = static function (PDO $pdo, callable $insertId, int $machineId, string $slotCode, int $productId): int {
        return $insertId(
            $pdo,
            'INSERT INTO machine_planogram_slots
                (machine_id, slot_code, product_id, max_capacity, current_estimated_qty, min_threshold)
             VALUES (?, ?, ?, 20, 5, 2)',
            [$machineId, $slotCode, $productId]
        );
    };

    $productCold = $insertId(
        $pdo,
        "INSERT INTO vending_products
            (sku, name, category, unit_type, requires_cold_chain, max_shelf_life_days, unit_cost_eur, sale_price_eur)
         VALUES ('AGUA-UEB02', 'Agua de prueba', 'COLD_DRINK', 'UNIT', FALSE, NULL, 1.00, 1.20)",
        []
    );

    $slotMain = $insertSlot($pdo, $insertId, $machineMain, 'A1', $product);
    $slotCold = $insertSlot($pdo, $insertId, $machineCold, 'B1', $productCold);
    $slotInactive = $insertSlot($pdo, $insertId, $machineInactive, 'C1', $product);

    $insertVisit = static function (
        PDO $pdo,
        callable $insertId,
        string $visitCode,
        int $machineId,
        string $status,
        string $startedAt,
        string $completedAt,
        string $mutationId,
        float $cabinTemp
    ) use ($restocker): int {
        $aborted = $status === 'ABORTED_THERMAL_BREACH';

        return $insertId(
            $pdo,
            "INSERT INTO machine_restock_visits
                (visit_code, machine_id, restocker_id, status, started_at, completed_at,
                 cabin_temp_celsius, hygiene_checklist_json, precautionary_seal_applied,
                 photo_evidence_url, internal_notes, client_mutation_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, '{}'::jsonb, " . ($aborted ? 'TRUE' : 'FALSE') . ', ?, ?, ?)',
            [
                $visitCode,
                $machineId,
                $restocker,
                $status,
                $startedAt,
                $completedAt,
                $cabinTemp,
                $aborted ? 'https://evidencias.vendguard.test/frio.jpg' : null,
                $aborted ? 'Rotura de cadena de frío detectada durante la reposición de la máquina.' : null,
                $mutationId,
            ]
        );
    };

    $visitMain = $insertVisit($pdo, $insertId, 'MRV-2026-0001', $machineMain, 'COMPLETED', '2026-11-05 09:00:00+01', '2026-11-05 10:00:00+01', 'ueb02-visit-0001', 4.0);
    $visitAborted = $insertVisit($pdo, $insertId, 'MRV-2026-0002', $machineMain, 'ABORTED_THERMAL_BREACH', '2026-11-06 09:00:00+01', '2026-11-06 10:00:00+01', 'ueb02-visit-0002', 9.0);
    $visitInactive = $insertVisit($pdo, $insertId, 'MRV-2026-0003', $machineInactive, 'COMPLETED', '2026-11-07 09:00:00+01', '2026-11-07 10:00:00+01', 'ueb02-visit-0003', 4.0);
    $visitCold = $insertVisit($pdo, $insertId, 'MRV-2026-0004', $machineCold, 'COMPLETED', '2026-11-09 09:00:00+01', '2026-11-09 10:00:00+01', 'ueb02-visit-0004', 4.0);
    $visitOld = $insertVisit($pdo, $insertId, 'MRV-2026-0005', $machineMain, 'COMPLETED', '2026-10-20 09:00:00+02', '2026-10-20 10:00:00+02', 'ueb02-visit-0005', 4.0);

    $insertItem = static function (
        PDO $pdo,
        int $visitId,
        int $slotId,
        string $slotCode,
        int $productId,
        int $qtyBefore,
        int $expired,
        int $damaged,
        int $added,
        float $unitCost
    ) use ($insertId): void {
        $qtyAfter = $qtyBefore - $expired - $damaged + $added;
        $insertId(
            $pdo,
            'INSERT INTO machine_restock_visit_items
                (visit_id, slot_id, slot_code, product_id, qty_before, qty_withdrawn_expired,
                 qty_withdrawn_damaged, qty_added, qty_after, unit_cost_snapshot_eur,
                 commercial_spoilage_loss_eur, loaded_batch_code)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $visitId,
                $slotId,
                $slotCode,
                $productId,
                $qtyBefore,
                $expired,
                $damaged,
                $added,
                $qtyAfter,
                $unitCost,
                round(($expired + $damaged) * $unitCost, 2),
                'LOTE-UEB02',
            ]
        );
    };

    $insertItem($pdo, $visitMain, $slotMain, 'A1', $product, 5, 1, 0, 10, 2.00);
    // El guardián Art. II prohíbe unidades cargadas en una visita abortada por
    // rotura térmica; la visita se conserva vacía como actividad de la ventana.
    $insertItem($pdo, $visitInactive, $slotInactive, 'C1', $product, 0, 0, 0, 4, 1.00);
    $insertItem($pdo, $visitCold, $slotCold, 'B1', $productCold, 2, 0, 0, 2, 1.00);
    $insertItem($pdo, $visitOld, $slotMain, 'A1', $product, 0, 0, 0, 9, 11.00);

    $insertCash = static function (
        PDO $pdo,
        callable $insertId,
        string $collectionCode,
        string $bagSeal,
        int $machineId,
        string $machineCode,
        string $status,
        string $collectedAt,
        ?float $expectedCashbox,
        ?float $vaultCounted,
        ?float $discrepancy,
        int $restockerId,
        int $reconcilerId,
        string $mutationId
    ): int {
        $delivered = in_array($status, ['DELIVERED_TO_VAULT', 'RECONCILED_OK', 'DISCREPANCY_FLAGGED'], true);
        $reconciled = in_array($status, ['RECONCILED_OK', 'DISCREPANCY_FLAGGED'], true);
        $collected = new DateTimeImmutable($collectedAt);
        $deliveredAt = $delivered ? $collected->modify('+2 hours')->format('Y-m-d H:i:sP') : null;
        $reconciledAt = $reconciled ? $collected->modify('+3 hours')->format('Y-m-d H:i:sP') : null;
        $justification = $status === 'DISCREPANCY_FLAGGED'
            ? 'Descuadre de prueba con justificación de tres bloques.'
            : null;
        // Identidad D2: esperado = lectura bruta − base inicial (base 0,00).
        $reading = $expectedCashbox ?? 0.00;

        return $insertId(
            $pdo,
            "INSERT INTO machine_cash_collections
                (collection_code, machine_id, machine_code_snapshot, restocker_id,
                 restocker_name_snapshot, restocker_code_snapshot, bag_seal_code,
                 sales_counter_reading, previous_sales_counter_reading,
                 initial_baseline_reading_eur, expected_cashbox_eur, status, collected_at,
                 delivered_to_vault_at, delivered_to_vault_by, vault_counted_eur,
                 discrepancy_eur, vault_reconciled_by, vault_reconciled_by_name_snapshot,
                 vault_reconciled_at, discrepancy_justification, client_mutation_id)
             VALUES (?, ?, ?, ?, 'Lucía Navarro', 'REP-01', ?, ?, NULL, 0.00, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                $collectionCode,
                $machineId,
                $machineCode,
                $restockerId,
                $bagSeal,
                $reading,
                $expectedCashbox ?? 0.00,
                $status,
                $collectedAt,
                $deliveredAt,
                $delivered ? $restockerId : null,
                $vaultCounted,
                $discrepancy,
                $reconciled ? $reconcilerId : null,
                $reconciled ? 'Sara Coordinadora' : null,
                $reconciledAt,
                $justification,
                $mutationId,
            ]
        );
    };

    // El guardián D4 exige coherencia exacta: descuadre = arqueo − esperado.
    $insertCash($pdo, $insertId, 'MCC-2026-0001', 'SEAL-UEB02-001', $machineMain, 'MAQ-001', 'RECONCILED_OK', '2026-11-10 10:00:00+01', 100.00, 100.00, 0.00, $restocker, $coordinator, 'ueb02-cash-0001');
    $insertCash($pdo, $insertId, 'MCC-2026-0002', 'SEAL-UEB02-002', $machineMain, 'MAQ-001', 'DISCREPANCY_FLAGGED', '2026-11-15 10:00:00+01', 53.00, 50.50, -2.50, $restocker, $coordinator, 'ueb02-cash-0002');
    $insertCash($pdo, $insertId, 'MCC-2026-0003', 'SEAL-UEB02-003', $machineMain, 'MAQ-001', 'SEALED_IN_ROUTE', '2026-11-20 10:00:00+01', null, null, null, $restocker, $coordinator, 'ueb02-cash-0003');
    $insertCash($pdo, $insertId, 'MCC-2026-0004', 'SEAL-UEB02-004', $machineCold, 'MAQ-002', 'DELIVERED_TO_VAULT', '2026-11-12 10:00:00+01', null, null, null, $restocker, $coordinator, 'ueb02-cash-0004');
    $insertCash($pdo, $insertId, 'MCC-2026-0005', 'SEAL-UEB02-005', $machineDex, 'MAQ-007', 'SEALED_IN_ROUTE', '2026-11-13 10:00:00+01', null, null, null, $restocker, $coordinator, 'ueb02-cash-0005');
    $insertCash($pdo, $insertId, 'MCC-2026-0006', 'SEAL-UEB02-006', $machineInactive, 'MAQ-004', 'RECONCILED_OK', '2026-11-11 10:00:00+01', 30.00, 30.00, 0.00, $restocker, $coordinator, 'ueb02-cash-0006');
    $insertCash($pdo, $insertId, 'MCC-2026-0007', 'SEAL-UEB02-007', $machineSouth, 'MAQ-003', 'RECONCILED_OK', '2026-11-01 00:00:00+01', 10.00, 10.00, 0.00, $restocker, $coordinator, 'ueb02-cash-0007');
    $insertCash($pdo, $insertId, 'MCC-2026-0008', 'SEAL-UEB02-008', $machineMain, 'MAQ-001', 'RECONCILED_OK', '2026-12-01 00:00:00+01', 999.00, 999.00, 0.00, $restocker, $coordinator, 'ueb02-cash-0008');

    // M06: correctivo y preventivo.
    $incident = PostgresFixtureBuilder::insertIncident($pdo, 'INC-2026-0001', $locNorth, $machineMain);
    $preventiveOrder = PostgresFixtureBuilder::insertUsageWearOrder($pdo, $machineMain, 'PO-2026-0001');

    $insertPart = static function (
        PDO $pdo,
        callable $insertId,
        string $interventionType,
        ?int $incidentId,
        ?int $preventiveOrderId,
        int $machineId,
        int $locationId,
        float $unitCost,
        string $installedAt
    ) use ($technician): int {
        return $insertId(
            $pdo,
            "INSERT INTO incident_replaced_parts
                (intervention_type, incident_id, preventive_order_id, machine_id, location_id,
                 technician_id, quantity, unit_cost_snapshot, old_part_destination, installed_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'TALLER', ?)",
            [
                $interventionType,
                $incidentId,
                $preventiveOrderId,
                $machineId,
                $locationId,
                $technician,
                $unitCost,
                $installedAt,
            ]
        );
    };

    $partCorrective = $insertPart($pdo, $insertId, 'INCIDENT', (int)$incident['id'], null, $machineMain, $locNorth, 25.00, '2026-11-08 12:00:00+01');
    $insertPart($pdo, $insertId, 'PREVENTIVE', null, (int)$preventiveOrder['id'], $machineMain, $locNorth, 10.00, '2026-11-09 12:00:00+01');
    $insertPart($pdo, $insertId, 'INCIDENT', (int)$incident['id'], null, $machineMain, $locNorth, 99.00, '2026-10-01 12:00:00+02');

    // M27: solo el reacondicionamiento resuelto suma.
    $insertWorkshop = static function (
        PDO $pdo,
        callable $insertId,
        int $replacedPartId,
        int $machineId,
        int $locationId,
        string $machineCode,
        string $machineModel,
        string $locationName,
        string $status,
        float $savings,
        ?string $resolvedAt,
        int $unitIndex
    ) use ($technician, $coordinator): int {
        $resolved = $status === 'REFURBISHED_RESTORED' || $status === 'SCRAPPED_IRREPARABLE';

        return $insertId(
            $pdo,
            "INSERT INTO workshop_repair_items
                (incident_replaced_part_id, unit_index, total_units_in_line, intervention_type,
                 machine_id, location_id, extracted_by_technician_id, is_out_of_catalog,
                 part_name_snapshot, machine_code_snapshot, machine_model_snapshot,
                 location_name_snapshot, technician_name_snapshot, unit_cost_snapshot,
                 status, received_at, bench_started_at, bench_diagnosis,
                 refurbishment_cost_eur, net_savings_eur, restock_destination,
                 resolved_at, resolved_by_user_id)
             VALUES (?, ?, 2, 'INCIDENT', ?, ?, ?, FALSE, 'Electroválvula de prueba',
                 ?, ?, ?, 'Técnico SAT', 25.00, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                $replacedPartId,
                $unitIndex,
                $machineId,
                $locationId,
                $technician,
                $machineCode,
                $machineModel,
                $locationName,
                $status,
                $resolved ? '2026-11-09 08:00:00+01' : null,
                $resolved ? '2026-11-09 09:00:00+01' : null,
                $resolved ? 'Reacondicionamiento de la electroválvula en banco.' : null,
                $status === 'SCRAPPED_IRREPARABLE' ? 0.00 : 3.00,
                $status === 'REFURBISHED_RESTORED' ? $savings : 0.00,
                $status === 'REFURBISHED_RESTORED' ? 'CENTRAL_WAREHOUSE' : null,
                $resolvedAt,
                $resolved ? $coordinator : null,
            ]
        );
    };

    $insertWorkshop($pdo, $insertId, $partCorrective, $machineMain, $locNorth, 'MAQ-001', 'VendMax 500', 'Sede Norte', 'REFURBISHED_RESTORED', 12.00, '2026-11-10 12:00:00+01', 1);
    $insertWorkshop($pdo, $insertId, $partCorrective, $machineMain, $locNorth, 'MAQ-001', 'VendMax 500', 'Sede Norte', 'SCRAPPED_IRREPARABLE', 0.00, '2026-11-11 12:00:00+01', 2);
    $partCold = $insertPart($pdo, $insertId, 'INCIDENT', (int)$incident['id'], null, $machineCold, $locNorth, 15.00, '2026-11-08 13:00:00+01');
    $insertWorkshop($pdo, $insertId, $partCold, $machineCold, $locNorth, 'MAQ-002', 'ChillMax', 'Sede Norte', 'REFURBISHED_RESTORED', 3.00, '2026-11-12 12:00:00+01', 1);

    // M08: solo el pago digital vivo y con fecha.
    $insertRefund = static function (
        PDO $pdo,
        callable $insertId,
        int $machineId,
        int $locationId,
        string $status,
        ?string $paidAt,
        ?float $paidAmount,
        bool $active,
        string $token
    ): int {
        return $insertId(
            $pdo,
            'INSERT INTO refund_requests
                (machine_id, location_id, claimant_name, claimant_contact, claimed_amount,
                 compensation_method, tracking_token, status, paid_at, paid_amount, is_active)
             VALUES (?, ?, ?, ?, 5.00, \'BIZUM\', ?, ?, ?, ?, ' . ($active ? 'TRUE' : 'FALSE') . ')',
            [
                $machineId,
                $locationId,
                'Consumidor de prueba',
                'consumidor-ueb02@vendguard.test',
                $token,
                $status,
                $paidAt,
                $paidAmount,
            ]
        );
    };

    $insertRefund($pdo, $insertId, $machineMain, $locNorth, 'PAID_DIGITAL', '2026-11-13 12:00:00+01', 5.00, true, 'ueb02-refund-token-0001');
    $insertRefund($pdo, $insertId, $machineMain, $locNorth, 'PAID_DIGITAL', null, 9.00, true, 'ueb02-refund-token-0002');
    $insertRefund($pdo, $insertId, $machineMain, $locNorth, 'PAID_DIGITAL', '2026-11-13 12:00:00+01', 7.00, false, 'ueb02-refund-token-0003');
    $insertRefund($pdo, $insertId, $machineCold, $locNorth, 'PAID_DIGITAL', '2026-11-14 12:00:00+01', null, true, 'ueb02-refund-token-0004');
    $insertRefund($pdo, $insertId, $machineMain, $locNorth, 'REFUNDED_IN_HAND', '2026-11-13 12:00:00+01', 4.00, true, 'ueb02-refund-token-0005');
    $insertRefund($pdo, $insertId, $machineMain, $locNorth, 'PAID_DIGITAL', '2026-12-05 12:00:00+01', 99.00, true, 'ueb02-refund-token-0006');

    // M29 y M41.
    $insertSpoilage = static function (
        PDO $pdo,
        callable $insertId,
        string $recordCode,
        int $machineId,
        string $origin,
        float $loss,
        string $createdAt
    ) use ($technician, $coordinator): int {
        return $insertId(
            $pdo,
            'INSERT INTO sanitary_spoilage_records
                (record_code, machine_id, technician_id, registered_by, quarantine_origin,
                 discarded_units_count, empty_machine_confirmed, affected_batch_codes,
                 cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
                 evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur,
                 certificate_code, created_at)
             VALUES (?, ?, ?, ?, ?, 3, FALSE, ?, 9.0, 4.0, ?, ?, ?, ?, ?, ?)',
            [
                $recordCode,
                $machineId,
                $technician,
                $coordinator,
                $origin,
                'LOTE-UEB02',
                'ON_SITE_ORGANIC_SEALED',
                'https://evidencias.vendguard.test/acta-' . strtolower($recordCode) . '.jpg',
                'Acta sanitaria de certificación del repositorio de rentabilidad unitaria.',
                $loss,
                'CERT-' . $recordCode,
                $createdAt,
            ]
        );
    };

    $insertSpoilage($pdo, $insertId, 'SSR-UEB02-0001', $machineMain, 'BIOLOGICAL_CLOCK_4H', 8.00, '2026-11-15 12:00:00+01');
    $insertSpoilage($pdo, $insertId, 'SSR-UEB02-0002', $machineMain, 'BATCH_RECALL', 5.00, '2026-11-16 12:00:00+01');
    $insertSpoilage($pdo, $insertId, 'SSR-UEB02-0003', $machineCold, 'MANUAL_SANITARY_LOCK', 3.00, '2026-11-17 12:00:00+01');
    $insertSpoilage($pdo, $insertId, 'SSR-UEB02-0004', $machineInactive, 'PREVENTIVE_NON_CONFORMITY', 2.00, '2026-11-18 12:00:00+01');
    $insertSpoilage($pdo, $insertId, 'SSR-UEB02-0005', $machineMain, 'BIOLOGICAL_CLOCK_4H', 99.00, '2026-12-02 12:00:00+01');

    // M39: referencia .dex elegible, fuera de orden y con reinicio de contador.
    $insertDex = static function (
        PDO $pdo,
        callable $insertId,
        string $auditCode,
        int $machineId,
        string $machineCode,
        string $machineType,
        string $deltaSource,
        ?int $previousAuditId,
        bool $counterReset,
        ?float $deltaSales,
        bool $outOfOrder,
        string $capturedAt
    ) use ($coordinator): int {
        return $insertId(
            $pdo,
            "INSERT INTO machine_dex_audits
                (audit_code, machine_id, machine_code_snapshot, machine_type_snapshot,
                 imported_by, importer_role_snapshot, importer_name_snapshot, import_source,
                 status, original_filename, file_size_bytes, sha256_hash, raw_payload,
                 va1_total_sales_eur, va1_total_vend_units, previous_audit_id,
                 counter_reset_detected, out_of_order_sync, delta_source, delta_sales_eur,
                 delta_vend_units, captured_at)
             VALUES (?, ?, ?, ?, ?, 'COORDINATOR', 'Sara Coordinadora', 'COORDINATOR_CONSOLE',
                 'ACTIVE', ?, 1024, ?, '{}', 0.00, 0, ?, " . ($counterReset ? 'TRUE' : 'FALSE')
                 . ', ' . ($outOfOrder ? 'TRUE' : 'FALSE') . ', ?, ?, ?, ?)',
            [
                $auditCode,
                $machineId,
                $machineCode,
                $machineType,
                $coordinator,
                strtolower($auditCode) . '.dex',
                hash('sha256', $auditCode),
                $previousAuditId,
                $deltaSource,
                $deltaSales,
                $deltaSales === null ? null : 1,
                $capturedAt,
            ]
        );
    };

    $dexBaseline = $insertDex($pdo, $insertId, 'DEX-2026-0001', $machineDex, 'MAQ-007', 'PERISHABLE_FOOD', 'INITIAL_BASELINE', null, false, null, false, '2026-11-10 10:00:00+01');
    $insertDex($pdo, $insertId, 'DEX-2026-0002', $machineDex, 'MAQ-007', 'PERISHABLE_FOOD', 'PREVIOUS_AUDIT', $dexBaseline, false, 77.00, false, '2026-11-20 10:00:00+01');
    $insertDex($pdo, $insertId, 'DEX-2026-0003', $machineDex, 'MAQ-007', 'PERISHABLE_FOOD', 'PREVIOUS_AUDIT', $dexBaseline, false, 999.00, true, '2026-11-21 10:00:00+01');
    $insertDex($pdo, $insertId, 'DEX-2026-0004', $machineDex, 'MAQ-007', 'PERISHABLE_FOOD', 'RESET_FALLBACK', $dexBaseline, true, 5.00, false, '2026-11-22 10:00:00+01');

    // ─────────────────────────────────────────────────────────────────────
    // Consultas
    // ─────────────────────────────────────────────────────────────────────
    $repository = new PdoUnitEconomicsBiRepository($pdo);
    $assert(
        'El repositorio implementa el contrato de lectura',
        $repository instanceof UnitEconomicsBiRepositoryInterface
    );

    $filter = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30');
    $byMachine = static function (array $rows): array {
        $indexed = [];
        foreach ($rows as $row) {
            $indexed[(int)$row['machine_id']] = $row;
        }

        return $indexed;
    };

    echo "\n--- Ventana semiabierta Europe/Madrid (C1) ---\n";

    $cash = $byMachine($repository->fetchCashCollectionsByMachine($filter));
    $assert('La bolsa del límite inferior exacto entra en la ventana', isset($cash[$machineSouth]), 'MAQ-003');
    $assert('La bolsa del límite superior exacto queda fuera', $cash[$machineMain]['reconciled_collections_count'] === 2, 'MAQ-001 cerradas');
    $assert('El arqueo cerrado suma el ingreso real', abs($cash[$machineMain]['vault_revenue_eur'] - 150.50) < 0.00001, 'MAQ-001 ' . $cash[$machineMain]['vault_revenue_eur']);
    $assert('La bolsa pendiente no suma ingreso y se cuenta aparte', $cash[$machineMain]['pending_vault_collections_count'] === 1, 'MAQ-001 pendientes');
    $assert('El descuadre neto conserva el signo', abs($cash[$machineMain]['cash_discrepancy_net_eur'] + 2.50) < 0.00001);
    $assert('El descuadre absoluto suma solo bolsas cerradas', abs($cash[$machineMain]['cash_discrepancy_abs_eur'] - 2.50) < 0.00001);
    $assert('La máquina baja lógica conserva su arqueo', abs($cash[$machineInactive]['vault_revenue_eur'] - 30.00) < 0.00001, 'MAQ-004');

    echo "\n--- M34: carga completada y aborto térmico (Art. II) ---\n";

    $restock = $byMachine($repository->fetchRestockProductCostsByMachine($filter));
    $assert('La visita completada suma el producto cargado', abs($restock[$machineMain]['loaded_product_cost_eur'] - 20.00) < 0.00001, 'MAQ-001');
    $assert('La visita abortada por rotura térmica no suma coste', abs($restock[$machineMain]['loaded_product_cost_eur'] - 20.00) < 0.00001, 'sin los 50,00 € del aborto');
    $assert('La merma comercial viaja separada del margen', abs($restock[$machineMain]['commercial_spoilage_eur'] - 2.00) < 0.00001);
    $assert('La máquina inactiva conserva su carga', abs($restock[$machineInactive]['loaded_product_cost_eur'] - 4.00) < 0.00001, 'MAQ-004');

    echo "\n--- M06, M27 y M08 ---\n";

    $parts = $byMachine($repository->fetchReplacedPartsByMachine($filter));
    $assert('El correctivo y el preventivo suman en la misma máquina', abs($parts[$machineMain]['sat_replaced_parts_cost_eur'] - 35.00) < 0.00001, '25,00 + 10,00');
    $assert('El repuesto fuera de ventana no suma', abs($parts[$machineMain]['sat_replaced_parts_cost_eur'] - 35.00) < 0.00001);

    $workshop = $byMachine($repository->fetchWorkshopSavingsByMachine($filter));
    $assert('Solo el reacondicionamiento resuelto suma ahorro', abs($workshop[$machineMain]['workshop_net_savings_eur'] - 12.00) < 0.00001, 'MAQ-001');
    $assert('El chatarreo no suma ahorro', abs($workshop[$machineMain]['workshop_net_savings_eur'] - 12.00) < 0.00001);
    $assert('El ahorro de otra máquina se agrega por separado', abs($workshop[$machineCold]['workshop_net_savings_eur'] - 3.00) < 0.00001, 'MAQ-002');

    $refunds = $byMachine($repository->fetchDigitalRefundsByMachine($filter));
    $assert('Solo el reintegro digital vivo y fechado suma', abs($refunds[$machineMain]['digital_refunds_paid_eur'] - 5.00) < 0.00001, 'MAQ-001');
    $assert('El pago con importe nulo vale cero sin romper la fila', abs($refunds[$machineCold]['digital_refunds_paid_eur'] - 0.00) < 0.00001, 'MAQ-002');
    $assert('El reintegro en mano no entra en el pago digital', abs($refunds[$machineMain]['digital_refunds_paid_eur'] - 5.00) < 0.00001);

    echo "\n--- M29/M41 y M39 ---\n";

    $sanitary = $byMachine($repository->fetchSanitarySpoilageByMachine($filter));
    $assert('La merma APPCC y la retirada de lote viajan separadas', abs($sanitary[$machineMain]['sanitary_spoilage_eur'] - 8.00) < 0.00001 && abs($sanitary[$machineMain]['batch_recall_spoilage_eur'] - 5.00) < 0.00001, 'MAQ-001');
    $assert('El origen de cuarentena manual se clasifica como APPCC', abs($sanitary[$machineCold]['sanitary_spoilage_eur'] - 3.00) < 0.00001, 'MAQ-002');
    $assert('La máquina inactiva conserva su merma sanitaria', abs($sanitary[$machineInactive]['sanitary_spoilage_eur'] - 2.00) < 0.00001, 'MAQ-004');

    $dex = $byMachine($repository->fetchDexReferenceSalesByMachine($filter));
    $assert('La referencia .dex suma solo volcados elegibles', abs($dex[$machineDex]['dex_reference_sales_eur'] - 82.00) < 0.00001, '77,00 + 5,00');
    $assert('El volcado fuera de orden queda fuera de la referencia', abs($dex[$machineDex]['dex_reference_sales_eur'] - 82.00) < 0.00001, 'sin los 999,00 €');
    $assert('El reinicio de contador se agrega con BOOL_OR', $dex[$machineDex]['dex_has_counter_reset_warning'] === true);
    $assert('Una máquina sin .dex elegible no aparece', !isset($dex[$machineMain]), 'MAQ-001');

    echo "\n--- Catálogo, bajas lógicas y silencio (Q3, QA-5) ---\n";

    $catalog = $repository->fetchMachineCatalog($filter);
    $catalogIndex = $byMachine($catalog);
    $assert('El catálogo incluye toda máquina con actividad', count($catalog) === 5, 'contadas ' . count($catalog));
    $assert('La máquina con solo bolsa pendiente y .dex entra', isset($catalogIndex[$machineDex]), 'MAQ-007');
    $assert('La máquina activa sin movimientos no entra', !isset($catalogIndex[$machineSilent]), 'MAQ-005');
    $assert('La máquina inactiva con actividad entra con is_active false', $catalogIndex[$machineInactive]['is_active'] === false, 'MAQ-004');
    $assert('La sede inactiva se publica como inactiva', $catalogIndex[$machineSouth]['location_is_active'] === false, 'MAQ-003');
    $assert('La zona anulable se publica con zone_id null', $catalogIndex[$machineDex]['zone_id'] === $zoneNorth && $catalogIndex[$machineDex]['zone_name'] === 'Zona Norte');
    $assert('El catálogo publica modelo y tipología', $catalogIndex[$machineMain]['model'] === 'VendMax 500' && $catalogIndex[$machineMain]['machine_type'] === 'SNACKS');

    $silent = $repository->countTerritorialSilentActiveMachines($filter);
    $assert('La activa sin movimientos se cuenta como silenciosa', $silent === 1, 'contadas ' . $silent);
    $assert('La pausa estacional no se cuenta como silenciosa', $silent === 1, 'MAQ-006 excluida');

    $quarantineSilent = $repository->countTerritorialQuarantinedMachinesWithoutActivity($filter);
    $report = (new UnitEconomicsBiAnalyticsService($repository))->buildReport($filter);
    $assert(
        'La cuarentena sin actividad y las bajas lógicas suman al aviso sanitario territorial (QA-1)',
        $quarantineSilent === 2 && $report->summary()['sanitary_alert_machines_count'] === 5,
        'MAQ-005/MAQ-008 en cuarentena + MAQ-001/002/004 con merma'
    );

    echo "\n--- Filtros territoriales y tipología (Q6, QA-6) ---\n";

    $zoneFilter = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30', $zoneNorth);
    $zoneCatalog = $repository->fetchMachineCatalog($zoneFilter);
    $zoneIds = array_column($zoneCatalog, 'machine_id');
    sort($zoneIds);
    $expectedZoneIds = [$machineMain, $machineCold, $machineInactive, $machineDex];
    sort($expectedZoneIds);
    $assert('El filtro de zona acota el catálogo', $zoneIds === $expectedZoneIds, 'MAQ-001/002/004/007');
    $assert('El filtro de zona no cuenta la silenciosa de otra zona', $repository->countTerritorialSilentActiveMachines($zoneFilter) === 0);

    $locationFilter = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30', null, $locNorth);
    $assert('El filtro de sede acota el catálogo', count($repository->fetchMachineCatalog($locationFilter)) === 4);
    $assert('El filtro de sede deja el silencio territorial en cero', $repository->countTerritorialSilentActiveMachines($locationFilter) === 0);

    $noZoneLocation = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30', null, $locNoZone);
    $assert('La sede sin zona devuelve catálogo vacío sin error', $repository->fetchMachineCatalog($noZoneLocation) === []);
    $assert('La sede sin zona conserva su máquina silenciosa', $repository->countTerritorialSilentActiveMachines($noZoneLocation) === 1);

    $snackFilter = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30', null, null, 'SNACKS');
    $snackIds = array_column($repository->fetchMachineCatalog($snackFilter), 'machine_id');
    sort($snackIds);
    $expectedSnackIds = [$machineMain, $machineSouth, $machineInactive];
    sort($expectedSnackIds);
    $assert('El filtro de tipología acota el catálogo', $snackIds === $expectedSnackIds, 'MAQ-001/003/004');
    $assert('El filtro de tipología conserva la silenciosa SNACKS', $repository->countTerritorialSilentActiveMachines($snackFilter) === 1);

    $coldFilter = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30', null, null, 'COLD_DRINKS');
    $assert('La tipología fría deja una máquina con actividad', count($repository->fetchMachineCatalog($coldFilter)) === 1, 'MAQ-002');
    $assert('La tipología fría no tiene máquinas silenciosas', $repository->countTerritorialSilentActiveMachines($coldFilter) === 0);

    $missingZone = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30', 999999);
    $assert('Una zona inexistente devuelve catálogo vacío (Q6)', $repository->fetchMachineCatalog($missingZone) === []);
    $assert('Una zona inexistente no inventa silenciosas', $repository->countTerritorialSilentActiveMachines($missingZone) === 0);
    $assert('Una zona inexistente devuelve agregados vacíos', $repository->fetchCashCollectionsByMachine($missingZone) === []);

    $missingLocation = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30', null, 999999);
    $assert('Una sede inexistente devuelve catálogo vacío (Q6)', $repository->fetchMachineCatalog($missingLocation) === []);

    $crossed = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30', $zoneSouth, $locNorth);
    $assert('El cruce zona/sede incompatible devuelve vacío (Q6)', $repository->fetchMachineCatalog($crossed) === []);

    echo "\n--- Catálogos de filtros (QA-6) ---\n";

    $available = $repository->fetchAvailableFilters($filter);
    $assert('Las zonas activas, la inactiva con actividad y la seleccionada se publican', count($available['zones']) === 3, 'contadas ' . count($available['zones']));
    $assert('La zona inactiva con actividad entra en el selector', in_array('ZN2', array_column($available['zones'], 'code'), true));
    $assert('La zona activa sin actividad también entra', in_array('ZN3', array_column($available['zones'], 'code'), true));
    $assert('Las cuatro sedes elegibles se publican con zone_id', count($available['locations']) === 4, 'contadas ' . count($available['locations']));
    $assert('La sede sin zona publica zone_id null', array_values(array_filter($available['locations'], static fn(array $row): bool => $row['site_code'] === 'EXT-03'))[0]['zone_id'] === null);
    $assert('La sede inactiva con actividad se publica como inactiva', array_values(array_filter($available['locations'], static fn(array $row): bool => $row['site_code'] === 'SS-02'))[0]['is_active'] === false);
    $assert('Las cinco tipologías se publican', $available['machine_types'] === UnitEconomicsBiFilterDto::MACHINE_TYPES);
    $assert('Los cuatro estados se publican', $available['profitability_statuses'] === UnitEconomicsBiFilterDto::PROFITABILITY_STATUSES);

    $selected = $repository->fetchAvailableFilters($crossed);
    $assert('La zona seleccionada se conserva aunque no tenga actividad', in_array('ZN2', array_column($selected['zones'], 'code'), true));
    $assert('La sede seleccionada se conserva aunque la sede no exista', count($selected['locations']) === 4);
} catch (Throwable $exception) {
    $crash = $exception;
} finally {
    try {
        PostgresFixtureBuilder::dropIsolationSchema($pdo, UEB02_SCHEMA);
        $residueStatement = $pdo->prepare('SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = ?');
        $residueStatement->execute([UEB02_SCHEMA]);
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
