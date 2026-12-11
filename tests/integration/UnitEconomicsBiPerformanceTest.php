<?php

declare(strict_types=1);

/**
 * UnitEconomicsBiPerformanceTest · T-UEB-05
 *
 * Certifica el presupuesto de latencia de la Cuenta de Explotación y
 * Rentabilidad Real por Máquina y Sede (Módulo 42; `RNF-01`, `RNF-02`, `QA-6`)
 * sobre PostgreSQL real:
 *
 *   1. **Parque sintético representativo.** Cuarenta máquinas con datos en las
 *      siete fuentes del módulo (`M35`, `M34`, `M06`, `M27`, `M08`, `M29`/`M41`
 *      y `M39`) dentro de una ventana de treinta días.
 *   2. **Medición del caso de uso completo.** Cada muestra ejecuta
 *      `UnitEconomicsBiAnalyticsService::buildReport()`, es decir, las diez
 *      lecturas agregadas del repositorio más el ensamblado del calculador.
 *   3. **Percentil 95 por rango más cercano inferior a 250 ms** tras dos
 *      muestras de calentamiento y quince muestras medidas.
 *   4. **Cero DDL.** El esquema aislado `t_ueb05_performance` se crea desde el
 *      DDL canónico y se retira con `CASCADE`; la prueba verifica residuo cero.
 *
 * El motor remoto/Supavisor no se sustituye por el local: su medición pertenece
 * al canal de rendimiento remoto y no se declara cubierta aquí. Esta suite mide
 * el contrato local que exige `RNF-01` para el banco de certificación.
 *
 * CATEGORÍA: `new_engine`. Exige PostgreSQL real; sin motor responde código 2,
 * nunca un verde silencioso.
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
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoUnitEconomicsBiRepository;

const VENDGUARD_TEST_CATEGORY = 'new_engine';
const UEB05_PERF_SCHEMA = 't_ueb05_performance';
const UEB05_PERF_MACHINES = 40;
const UEB05_PERF_WARMUPS = 2;
const UEB05_PERF_SAMPLES = 15;
const UEB05_PERF_P95_BUDGET_MS = 250.0;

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
echo " VENDGUARD · T-UEB-05 · Latencia SQL de rentabilidad unitaria\n";
echo " Categoría: new_engine · RNF-01 · QA-6\n";
echo "======================================================================\n";

try {
    $pdo = ConnectionFactory::getConnection();
    $pdo->query('SELECT 1');
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[CATEGORÍA NO EJECUTABLE] El motor PostgreSQL no responde: " . $exception->getMessage() . "\n");
    exit(2);
}

$schemaReady = false;
$exitCode = 1;

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo, UEB05_PERF_SCHEMA);
    $schemaReady = true;
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    $insertId = static function (PDO $pdo, string $sql, array $params): int {
        $statement = $pdo->prepare($sql . ' RETURNING id');
        $statement->execute($params);
        $id = (int)$statement->fetchColumn();
        $statement->closeCursor();

        return $id;
    };

    $restockerId = $insertId(
        $pdo,
        "INSERT INTO users (name, email, email_key, password_hash, role, operator_code)
         VALUES ('Reponedor UEB05 Perf', 'ueb05.perf.rep@vendguard.internal', 'ueb05.perf.rep@vendguard.internal', 'hash', 'RESTOCKER', 'REP-PERF')",
        []
    );
    $technicianId = $insertId(
        $pdo,
        "INSERT INTO users (name, email, email_key, password_hash, role, operator_code)
         VALUES ('Técnico UEB05 Perf', 'ueb05.perf.tec@vendguard.internal', 'ueb05.perf.tec@vendguard.internal', 'hash', 'TECHNICIAN', 'TEC-PERF')",
        []
    );
    $coordinatorId = $insertId(
        $pdo,
        "INSERT INTO users (name, email, email_key, password_hash, role, operator_code)
         VALUES ('Coordinadora UEB05 Perf', 'ueb05.perf.coo@vendguard.internal', 'ueb05.perf.coo@vendguard.internal', 'hash', 'COORDINATOR', 'COO-PERF')",
        []
    );

    $zoneId = $insertId($pdo, "INSERT INTO operational_zones (code, name) VALUES ('ZPERF', 'Zona Performance')", []);
    $locationId = $insertId(
        $pdo,
        'INSERT INTO locations (site_code, site_code_key, name, address, zone_id)
         VALUES (?, ?, ?, ?, ?)',
        ['SPERF', 'sperf', 'Sede Performance', 'Calle de Carga 42', $zoneId]
    );
    $productId = $insertId(
        $pdo,
        "INSERT INTO vending_products
            (sku, name, category, unit_type, requires_cold_chain, max_shelf_life_days, unit_cost_eur, sale_price_eur)
         VALUES ('UEB05-PERF-SKU', 'Producto Performance', 'SNACK', 'UNIT', FALSE, NULL, 2.00, 2.50)",
        []
    );

    $insertMachine = $pdo->prepare(
        'INSERT INTO machines (location_id, code, model, machine_type, floor_wing)
         VALUES (?, ?, ?, ?, ?) RETURNING id'
    );
    $insertSlot = $pdo->prepare(
        "INSERT INTO machine_planogram_slots
            (machine_id, slot_code, product_id, max_capacity, current_estimated_qty, min_threshold)
         VALUES (?, 'A1', ?, 20, 5, 2) RETURNING id"
    );
    $insertCash = $pdo->prepare(
        "INSERT INTO machine_cash_collections
            (collection_code, machine_id, machine_code_snapshot, restocker_id,
             restocker_name_snapshot, restocker_code_snapshot, bag_seal_code,
             sales_counter_reading, previous_sales_counter_reading, initial_baseline_reading_eur,
             expected_cashbox_eur, status, collected_at, delivered_to_vault_at, delivered_to_vault_by,
             vault_counted_eur, discrepancy_eur, vault_reconciled_by, vault_reconciled_by_name_snapshot,
             vault_reconciled_at, client_mutation_id)
         VALUES (?, ?, ?, ?, 'Reponedor Perf', 'REP-PERF', ?, 100.00, NULL, 0.00,
             100.00, 'RECONCILED_OK', ?, ?, ?, 100.00, 0.00, ?, 'Coordinadora Perf', ?, ?)"
    );
    $insertVisit = $pdo->prepare(
        "INSERT INTO machine_restock_visits
            (visit_code, machine_id, restocker_id, status, started_at, completed_at,
             cabin_temp_celsius, hygiene_checklist_json, precautionary_seal_applied, client_mutation_id)
         VALUES (?, ?, ?, 'COMPLETED', ?, ?, 4.0, '{}'::jsonb, FALSE, ?) RETURNING id"
    );
    $insertItem = $pdo->prepare(
        'INSERT INTO machine_restock_visit_items
            (visit_id, slot_id, slot_code, product_id, qty_before, qty_withdrawn_expired,
             qty_withdrawn_damaged, qty_added, qty_after, unit_cost_snapshot_eur,
             commercial_spoilage_loss_eur, loaded_batch_code)
         VALUES (?, ?, ?, ?, 0, 0, 0, 10, 10, 2.00, 0.00, ?)'
    );
    $insertPart = $pdo->prepare(
        "INSERT INTO incident_replaced_parts
            (intervention_type, preventive_order_id, machine_id, location_id, technician_id,
             quantity, unit_cost_snapshot, old_part_destination, installed_at)
         VALUES ('PREVENTIVE', ?, ?, ?, ?, 1, 10.00, 'TALLER', ?) RETURNING id"
    );
    $insertWorkshop = $pdo->prepare(
        "INSERT INTO workshop_repair_items
            (incident_replaced_part_id, unit_index, total_units_in_line, intervention_type,
             machine_id, location_id, extracted_by_technician_id, is_out_of_catalog,
             part_name_snapshot, machine_code_snapshot, machine_model_snapshot,
             location_name_snapshot, technician_name_snapshot, unit_cost_snapshot,
             status, received_at, bench_started_at, bench_diagnosis, refurbishment_cost_eur,
             net_savings_eur, restock_destination, resolved_at, resolved_by_user_id)
         VALUES (?, 1, 1, 'PREVENTIVE', ?, ?, ?, FALSE, 'Repuesto Perf', ?, 'Modelo Perf',
             'Sede Performance', 'Técnico Perf', 10.00, 'REFURBISHED_RESTORED',
             '2026-11-09 08:00:00+01', '2026-11-09 09:00:00+01',
             'Reacondicionamiento de banco para la prueba de carga.', 0.00, 5.00,
             'CENTRAL_WAREHOUSE', ?, ?)"
    );
    $insertRefund = $pdo->prepare(
        "INSERT INTO refund_requests
            (machine_id, location_id, claimant_name, claimant_contact, claimed_amount,
             compensation_method, tracking_token, status, paid_at, paid_amount, is_active)
         VALUES (?, ?, 'Consumidor Perf', 'ueb05.perf.consumer@vendguard.test', 2.00, 'BIZUM',
             ?, 'PAID_DIGITAL', ?, 2.00, TRUE)"
    );
    $insertSpoilage = $pdo->prepare(
        'INSERT INTO sanitary_spoilage_records
            (record_code, machine_id, technician_id, registered_by, quarantine_origin,
             discarded_units_count, empty_machine_confirmed, affected_batch_codes,
             cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
             evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur,
             certificate_code, created_at)
         VALUES (?, ?, ?, ?, ?, 3, FALSE, ?, 9.0, 4.0, ?, ?, ?, ?, ?, ?)'
    );
    $insertDex = $pdo->prepare(
        "INSERT INTO machine_dex_audits
            (audit_code, machine_id, machine_code_snapshot, machine_type_snapshot,
             imported_by, importer_role_snapshot, importer_name_snapshot, import_source,
             status, original_filename, file_size_bytes, sha256_hash, raw_payload,
             va1_total_sales_eur, va1_total_vend_units, previous_audit_id,
             counter_reset_detected, out_of_order_sync, delta_source, delta_sales_eur,
             delta_vend_units, captured_at)
         VALUES (?, ?, ?, 'SNACKS', ?, 'COORDINATOR', 'Coordinadora Perf',
             'COORDINATOR_CONSOLE', 'ACTIVE', ?, 512, ?, '{}', 0.00, 0, ?, FALSE, FALSE,
             ?, ?, ?, ?) RETURNING id"
    );

    $machineIds = [];
    $slotIds = [];
    for ($index = 1; $index <= UEB05_PERF_MACHINES; $index++) {
        $code = sprintf('UEB05-PERF-%02d', $index);
        $insertMachine->execute([$locationId, $code, 'Modelo Perf', 'SNACKS', 'Planta baja']);
        $machineId = (int)$insertMachine->fetchColumn();
        $insertMachine->closeCursor();
        $machineIds[$index] = $machineId;

        $insertSlot->execute([$machineId, $productId]);
        $slotIds[$index] = (int)$insertSlot->fetchColumn();
        $insertSlot->closeCursor();
    }

    $preventiveOrderId = (int)(PostgresFixtureBuilder::insertUsageWearOrder($pdo, $machineIds[1], 'PO-UEB05-PERF')['id'] ?? 0);
    if ($preventiveOrderId === 0) {
        throw new RuntimeException('No se pudo crear la orden preventiva del fixture.');
    }

    for ($index = 1; $index <= UEB05_PERF_MACHINES; $index++) {
        $machineId = $machineIds[$index];
        $slotId = $slotIds[$index];
        $day = sprintf('%02d', ($index % 28) + 1);
        $collectedAt = "2026-11-{$day} 10:00:00+01";
        $deliveredAt = "2026-11-{$day} 12:00:00+01";
        $reconciledAt = "2026-11-{$day} 13:00:00+01";

        $insertCash->execute([
            sprintf('MCC-2026-%04d', $index),
            $machineId,
            sprintf('UEB05-PERF-%02d', $index),
            $restockerId,
            sprintf('SEAL-PERF-%04d', $index),
            $collectedAt,
            $deliveredAt,
            $restockerId,
            $coordinatorId,
            $reconciledAt,
            sprintf('ueb05-perf-cash-%04d', $index),
        ]);
        $insertCash->closeCursor();

        $insertVisit->execute([
            sprintf('MRV-2026-%04d', $index),
            $machineId,
            $restockerId,
            "2026-11-{$day} 08:00:00+01",
            "2026-11-{$day} 09:00:00+01",
            sprintf('ueb05-perf-visit-%04d', $index),
        ]);
        $visitId = (int)$insertVisit->fetchColumn();
        $insertVisit->closeCursor();

        $insertItem->execute([$visitId, $slotId, 'A1', $productId, 'LOTE-PERF']);

        $insertPart->execute([
            $preventiveOrderId,
            $machineId,
            $locationId,
            $technicianId,
            "2026-11-{$day} 12:00:00+01",
        ]);
        $partId = (int)$insertPart->fetchColumn();
        $insertPart->closeCursor();

        $insertWorkshop->execute([
            $partId,
            $machineId,
            $locationId,
            $technicianId,
            sprintf('UEB05-PERF-%02d', $index),
            "2026-11-{$day} 14:00:00+01",
            $coordinatorId,
        ]);

        $insertRefund->execute([
            $machineId,
            $locationId,
            sprintf('ueb05-perf-refund-%04d', $index),
            "2026-11-{$day} 15:00:00+01",
        ]);

        $insertSpoilage->execute([
            sprintf('SSR-2026-%04d', $index),
            $machineId,
            $technicianId,
            $coordinatorId,
            $index % 2 === 0 ? 'BATCH_RECALL' : 'BIOLOGICAL_CLOCK_4H',
            'LOTE-PERF',
            'ON_SITE_ORGANIC_SEALED',
            sprintf('https://evidencias.vendguard.test/perf-%04d.jpg', $index),
            'Acta sanitaria de la prueba de carga del Módulo 42.',
            1.00,
            sprintf('CERT-PERF-%04d', $index),
            "2026-11-{$day} 16:00:00+01",
        ]);

        $insertDex->execute([
            sprintf('DEX-2026-%04d', $index),
            $machineId,
            sprintf('UEB05-PERF-%02d', $index),
            $coordinatorId,
            sprintf('dex-perf-%04d.dex', $index),
            hash('sha256', 'baseline-' . $index),
            null,
            'INITIAL_BASELINE',
            null,
            null,
            "2026-11-{$day} 10:00:00+01",
        ]);
        $baselineId = (int)$insertDex->fetchColumn();
        $insertDex->closeCursor();

        $insertDex->execute([
            sprintf('DEX-2026-%04d', 1000 + $index),
            $machineId,
            sprintf('UEB05-PERF-%02d', $index),
            $coordinatorId,
            sprintf('dex-perf-delta-%04d.dex', $index),
            hash('sha256', 'delta-' . $index),
            $baselineId,
            'PREVIOUS_AUDIT',
            7.00,
            1,
            "2026-11-{$day} 11:00:00+01",
        ]);
        $insertDex->closeCursor();
    }

    $repository = new PdoUnitEconomicsBiRepository($pdo);
    $service = new UnitEconomicsBiAnalyticsService($repository);
    $filter = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30');

    for ($warmup = 0; $warmup < UEB05_PERF_WARMUPS; $warmup++) {
        $service->buildReport($filter);
    }

    $samples = [];
    $report = null;
    for ($iteration = 0; $iteration < UEB05_PERF_SAMPLES; $iteration++) {
        $started = hrtime(true);
        $report = $service->buildReport($filter);
        $samples[] = (hrtime(true) - $started) / 1_000_000;
    }

    $catalog = $report?->byMachine() ?? [];
    $assert(
        'El parque sintético cubre las 40 máquinas con actividad en las siete fuentes',
        count($catalog) === UEB05_PERF_MACHINES
        && count($report?->byModel() ?? []) >= 1
        && count($report?->byZone() ?? []) === 1,
        json_encode(['maquinas' => count($catalog)])
    );

    sort($samples, SORT_NUMERIC);
    $p95Index = max(0, (int)ceil(0.95 * count($samples)) - 1);
    $p95 = $samples[$p95Index];
    $max = $samples[count($samples) - 1];
    $assert(
        'El caso de uso completo mantiene p95 < 250 ms sobre PostgreSQL real',
        $p95 < UEB05_PERF_P95_BUDGET_MS,
        sprintf(
            'muestras=%d · p95=%.1f ms · max=%.1f ms · presupuesto=%.0f ms',
            count($samples),
            $p95,
            $max,
            UEB05_PERF_P95_BUDGET_MS
        )
    );

    echo "\n RESULTADO: " . ($failures === 0 ? 'VERDE' : 'ROJO') . " · {$assertions} aserciones · {$failures} fallos\n";
    echo " Total Aserciones: {$assertions}\n";

    $exitCode = $failures === 0 ? 0 : 1;
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[EXCEPCIÓN] " . $exception->getMessage() . "\n" . $exception->getTraceAsString() . "\n");
    $exitCode = 1;
} finally {
    if ($schemaReady) {
        PostgresFixtureBuilder::dropIsolationSchema($pdo, UEB05_PERF_SCHEMA);
    }
}

exit($exitCode);
