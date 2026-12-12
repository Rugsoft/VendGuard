<?php

declare(strict_types=1);

/**
 * UnitEconomicsBiDomainTest · T-UEB-01
 *
 * Certifica el dominio puro de la Cuenta de Explotación y Rentabilidad Real por
 * Máquina y Sede (Módulo 42; `RF-01`–`RF-04`, `D1`–`D4`, `C1`–`C4`, `Q1`–`Q6`,
 * `QA-1`, `QA-3`–`QA-6`).
 *
 * Bloques que cubre:
 *
 *   1. **Validación de filtros (`RF-01.2`, `C3`, `Q6`).** Ventana por defecto de
 *      30 días en `Europe/Madrid`, par obligatorio `from`/`to`, formato estricto
 *      `YYYY-MM-DD`, fecha civil real, orden, techo de 366 días inclusivos,
 *      admisión de `to > today`, IDs `>= 1` y listas blancas de `machine_type` y
 *      `profitability_status`. Los IDs positivos inexistentes no son asunto del
 *      validador (`200 OK` vacío, `Q6`).
 *   2. **DTO de filtro.** Ventana semiabierta segura frente al cambio de hora y
 *      bloque `filters` del contrato.
 *   3. **Cuenta de explotación (`D1`, `D2`).** Ingreso de cámara, producto
 *      cargado, repuestos SAT, ahorro de taller y reintegros digitales; fórmula
 *      exacta al céntimo e identidad `margen = ingreso − coste total`.
 *   4. **Sin dobles conteos (`D2`).** Mermas `M34`/`M29`/`M41`, descuadres `M35`
 *      y reintegros en mano quedan fuera de la resta del margen.
 *   5. **Devengo puro (`Q1`).** `net_technical_cost_eur` negativo cuando el
 *      ahorro de taller supera el gasto SAT y la regla 1 no se dispara.
 *   6. **Semáforo y sugerencias (`D3`, `QA-3`).** Cuatro estados excluyentes y
 *      precedencia estricta de las cuatro recomendaciones; la merma térmica y el
 *      recall nunca disparan el recorte de planograma.
 *   7. **Contadores territoriales (`Q2`, `Q3`, `QA-1`, `QA-6`).** Inmunes al
 *      filtro `profitability_status`, diferenciados de las sumas filtradas.
 *   8. **Inclusión y orden (`Q4`, `QA-5`).** Máquinas `NO_AUDIT` con solo bolsa
 *      pendiente o `.dex` elegible, orden financiero puro y alerta sanitaria.
 *   9. **Agrupaciones (`C4`, `QA-6`).** Etiqueta determinista de modelo,
 *      `net_margin_pct` recalculado sobre totales de grupo, cuatro contadores
 *      por grupo, `is_active` en sede y zona y `Sin zona` cuando no hay vínculo.
 *  10. **Gráficos (`QA-4`, `QA-6`).** Descomposición P&L con cinco series y
 *      Top 10 exclusivo de máquinas auditadas.
 *  11. **Referencia `.dex` (`D1`, `Q5`, `QA-6`).** Presente solo en `by_machine`,
 *      con diferencia frente al arqueo y aviso de reinicio de contador.
 *  12. **Etiquetas literales (`QA-6`).** Modelo y sede usan el valor literal del
 *      contrato; solo la ausencia de zona publica «Sin zona».
 *  13. **Periodo vacío (`C3`).** Respuesta coherente con ceros, tasas en `null`
 *      y colecciones vacías.
 *
 * CATEGORÍA: hermética (`tests/unit/`). No toca la base de datos ni el reloj del
 * sistema: la fecha de referencia y todas las cifras se declaran como argumento
 * explícito.
 *
 * Dogma Vanilla: PHP 8.2+ puro, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../../src/autoload.php';

use VendGuard\Application\DTO\UnitEconomicsBiFilterDto;
use VendGuard\Application\DTO\UnitEconomicsBiReportDto;
use VendGuard\Core\Service\UnitEconomicsBiCalculator;
use VendGuard\Core\Service\UnitEconomicsBiFilterValidator;

$assertions = 0;

function assertUebCondition(bool $condition, string $message): void
{
    global $assertions;
    $assertions++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function assertUebFloat(float $expected, float $actual, string $message): void
{
    assertUebCondition(
        abs($expected - $actual) < 0.00001,
        $message . ' (esperado ' . $expected . ', recibido ' . $actual . ')'
    );
}

function assertUebNull(mixed $value, string $message): void
{
    assertUebCondition($value === null, $message . ' (recibido ' . var_export($value, true) . ')');
}

/**
 * Comprueba que el validador rechaza con `INVALID_FILTER_PARAMS` y el campo
 * exacto que el controlador publicará en `error.details.field`.
 */
function assertUebFilterRejects(callable $action, string $expectedField, string $message): void
{
    try {
        $action();
    } catch (InvalidArgumentException $exception) {
        assertUebCondition(
            str_contains($exception->getMessage(), UnitEconomicsBiFilterValidator::INVALID_FILTER_PARAMS),
            $message . ' (falta el código INVALID_FILTER_PARAMS)'
        );
        assertUebCondition(
            str_contains($exception->getMessage(), 'field: ' . $expectedField),
            $message . ' (campo esperado ' . $expectedField . ': ' . $exception->getMessage() . ')'
        );
        return;
    } catch (Throwable $exception) {
        assertUebCondition(false, $message . ' (se lanzó ' . $exception::class . ': ' . $exception->getMessage() . ')');
        return;
    }

    assertUebCondition(false, $message . ' (no se lanzó ninguna excepción)');
}

/**
 * Fila de catálogo de máquina con los valores del contrato de lectura.
 *
 * @return array<string, mixed>
 */
function uebMachine(
    int $id,
    string $code,
    string $model,
    ?int $locationId,
    ?string $locationName,
    ?int $zoneId,
    ?string $zoneName,
    bool $isActive = true,
    bool $locationActive = true,
    bool $zoneActive = true,
    ?string $sanitaryStatus = null,
    string $machineType = 'SNACKS',
    bool $seasonal = false
): array {
    return [
        'machine_id' => $id,
        'machine_code' => $code,
        'machine_type' => $machineType,
        'model' => $model,
        'location_id' => $locationId,
        'location_name' => $locationName,
        'location_is_active' => $locationActive,
        'zone_id' => $zoneId,
        'zone_name' => $zoneName,
        'zone_is_active' => $zoneActive,
        'is_active' => $isActive,
        'is_seasonal_pause' => $seasonal,
        'sanitary_status' => $sanitaryStatus,
    ];
}

try {
    // ─────────────────────────────────────────────────────────────────────────
    // 1. Ventana por defecto y fechas de corte (`RF-01.1`, `C1`)
    // ─────────────────────────────────────────────────────────────────────────
    $now = new DateTimeImmutable('2026-11-24 09:30:00', new DateTimeZone('Europe/Madrid'));

    $default = UnitEconomicsBiFilterValidator::validate([], $now);
    assertUebCondition($default->from() === '2026-10-26', 'The default window starts 29 days before today');
    assertUebCondition($default->to() === '2026-11-24', 'The default window ends today');
    assertUebCondition($default->inclusiveDays() === 30, 'The default window covers 30 inclusive calendar days');
    assertUebCondition(
        $default->fromAt()->format('Y-m-d H:i:s') === '2026-10-26 00:00:00',
        'The lower bound is civil midnight in Europe/Madrid (C1)'
    );
    assertUebCondition(
        $default->toExclusiveAt()->format('Y-m-d H:i:s') === '2026-11-25 00:00:00',
        'The upper bound is the next civil midnight, exclusive (C1)'
    );
    assertUebCondition(
        $default->fromAt()->getTimezone()->getName() === 'Europe/Madrid',
        'The query instants carry the business timezone (C1)'
    );
    assertUebNull($default->zoneId(), 'An absent zone_id normalizes to null');
    assertUebNull($default->locationId(), 'An absent location_id normalizes to null');
    assertUebNull($default->machineType(), 'An absent machine_type normalizes to null');
    assertUebNull($default->profitabilityStatus(), 'An absent profitability_status normalizes to null');
    assertUebCondition(!$default->hasTerritorialFilter(), 'Without zone or site there is no territorial filter');
    assertUebCondition(
        $default->toArray() === [
            'from' => '2026-10-26',
            'to' => '2026-11-24',
            'zone_id' => null,
            'location_id' => null,
            'machine_type' => null,
            'profitability_status' => null,
        ],
        'The filters block publishes the six contract keys in order'
    );

    // La zona horaria del reloj inyectado no importa: la fecha civil se lee en Madrid.
    $utcClock = new DateTimeImmutable('2026-11-24 23:30:00', new DateTimeZone('UTC'));
    $madridDay = UnitEconomicsBiFilterValidator::validate([], $utcClock);
    assertUebCondition(
        $madridDay->to() === '2026-11-25',
        'The reference day is resolved in Europe/Madrid, not in the clock timezone'
    );

    $explicit = UnitEconomicsBiFilterValidator::validate(
        ['from' => '2026-11-01', 'to' => '2026-11-10', 'zone_id' => '4', 'location_id' => 9],
        $now
    );
    assertUebCondition($explicit->inclusiveDays() === 10, 'An explicit pair keeps its civil bounds');
    assertUebCondition($explicit->zoneId() === 4 && $explicit->locationId() === 9, 'Numeric strings become integers');
    assertUebCondition($explicit->hasTerritorialFilter(), 'An informed zone activates the territorial flag');

    $future = UnitEconomicsBiFilterValidator::validate(['from' => '2026-12-01', 'to' => '2026-12-31'], $now);
    assertUebCondition($future->to() === '2026-12-31', 'to > today is expressly admitted (RF-01.2)');

    $annual = UnitEconomicsBiFilterValidator::validate(['from' => '2025-11-24', 'to' => '2026-11-24'], $now);
    assertUebCondition($annual->inclusiveDays() === 366, 'The 366-day ceiling is inclusive');

    // El cambio de hora de octubre no puede acortar la ventana civil (C1).
    $dst = UnitEconomicsBiFilterValidator::validate(['from' => '2026-10-24', 'to' => '2026-10-26'], $now);
    assertUebCondition($dst->inclusiveDays() === 3, 'A window crossing the October DST change keeps 3 civil days');
    assertUebCondition(
        (int)round(($dst->toExclusiveAt()->getTimestamp() - $dst->fromAt()->getTimestamp()) / 3600) === 73,
        'The semi-open window covers the 73 real hours of the three civil days'
    );
    assertUebCondition(
        $dst->toExclusiveAt()->format('Y-m-d H:i:s') === '2026-10-27 00:00:00',
        'The exclusive upper bound stays at the next civil midnight across DST'
    );

    $whitelisted = UnitEconomicsBiFilterValidator::validate(
        ['machine_type' => 'PERISHABLE_FOOD', 'profitability_status' => 'DEFICIT_VAMPIRE'],
        $now
    );
    assertUebCondition($whitelisted->machineType() === 'PERISHABLE_FOOD', 'A whitelisted machine_type is kept');
    assertUebCondition(
        $whitelisted->profitabilityStatus() === 'DEFICIT_VAMPIRE',
        'A whitelisted profitability_status is kept'
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Validación fail-fast (`RF-01.2`, `C3`, `Q6`)
    // ─────────────────────────────────────────────────────────────────────────
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['from' => '2026-11-01'], $now),
        'to',
        'An incomplete pair with only from is rejected on the missing to'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['to' => '2026-11-24'], $now),
        'from',
        'An incomplete pair with only to is rejected on the missing from'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['from' => '24-11-2026', 'to' => '2026-11-24'], $now),
        'from',
        'A non ISO from date is rejected'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['from' => '2026-02-30', 'to' => '2026-03-10'], $now),
        'from',
        'An impossible civil date is rejected instead of being corrected'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['from' => '2026-11-24', 'to' => '2026-11-01'], $now),
        'from',
        'A reversed range is rejected'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['from' => '2025-11-23', 'to' => '2026-11-24'], $now),
        'to',
        'A 367-day range is rejected'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['zone_id' => '0'], $now),
        'zone_id',
        'zone_id zero is rejected'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['location_id' => '-3'], $now),
        'location_id',
        'A negative location_id is rejected'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['location_id' => '9.5'], $now),
        'location_id',
        'A decimal location_id is rejected'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['machine_type' => 'SNACK'], $now),
        'machine_type',
        'machine_type outside the whitelist is rejected'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['machine_type' => 'snacks'], $now),
        'machine_type',
        'machine_type is case sensitive'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['profitability_status' => 'PROFIT'], $now),
        'profitability_status',
        'profitability_status outside the whitelist is rejected'
    );
    assertUebFilterRejects(
        static fn() => UnitEconomicsBiFilterValidator::validate(['from' => '2026-11-24'], new DateTimeImmutable()),
        'to',
        'The clock is optional but the pair is still mandatory'
    );

    $blank = UnitEconomicsBiFilterValidator::validate(
        ['zone_id' => '', 'location_id' => '  ', 'machine_type' => ''],
        $now
    );
    assertUebNull($blank->zoneId(), 'A blank zone_id normalizes to null');
    assertUebNull($blank->locationId(), 'A blank location_id normalizes to null');
    assertUebNull($blank->machineType(), 'A blank machine_type normalizes to null');

    // ─────────────────────────────────────────────────────────────────────────
    // 3. DTO y frontera del dominio
    // ─────────────────────────────────────────────────────────────────────────
    assertUebCondition(
        UnitEconomicsBiFilterDto::TIMEZONE === 'Europe/Madrid',
        'The DTO declares the business timezone'
    );
    assertUebCondition(UnitEconomicsBiFilterDto::DEFAULT_WINDOW_DAYS === 30, 'The DTO declares the 30-day default');
    assertUebCondition(UnitEconomicsBiFilterDto::MAX_INCLUSIVE_DAYS === 366, 'The DTO declares the 366-day ceiling');
    assertUebCondition(
        UnitEconomicsBiFilterDto::MACHINE_TYPES === ['HOT_DRINKS', 'COLD_DRINKS', 'SNACKS', 'PERISHABLE_FOOD', 'COMBO'],
        'The DTO publishes the five machine types of the whitelist'
    );
    assertUebCondition(
        UnitEconomicsBiFilterDto::PROFITABILITY_STATUSES === ['NO_AUDIT', 'DEFICIT_VAMPIRE', 'WATCHLIST', 'PROFITABLE'],
        'The DTO publishes the four profitability states'
    );

    $direct = new UnitEconomicsBiFilterDto('2026-10-01', '2026-10-31', 2, 7, 'COLD_DRINKS', 'WATCHLIST');
    assertUebCondition($direct->inclusiveDays() === 31, 'The DTO counts 31 inclusive days for October');
    assertUebCondition($direct->jsonSerialize() === $direct->toArray(), 'The filter DTO serializes as the contract block');

    try {
        new UnitEconomicsBiFilterDto('2026-10-01', '2026-10-31', 0);
        assertUebCondition(false, 'The DTO rejects a non-positive zone_id');
    } catch (InvalidArgumentException $exception) {
        assertUebCondition(
            str_contains($exception->getMessage(), UnitEconomicsBiFilterDto::INVALID_FILTER_PARAMS),
            'The DTO rejection carries INVALID_FILTER_PARAMS'
        );
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 4. Escenario base: 11 máquinas con actividad heterogénea
    // ─────────────────────────────────────────────────────────────────────────
    $machines = [
        uebMachine(1, 'A-001', 'VendMax 500', 10, 'Sede Norte', 1, 'Zona Norte'),
        uebMachine(2, 'A-002', ' vendmax 500 ', 10, 'Sede Norte', 1, 'Zona Norte'),
        uebMachine(3, 'B-010', 'SnackPro', 20, 'Sede Sur', null, null, true, true, true),
        uebMachine(4, 'C-020', 'VendMax 500', 10, 'Sede Norte', 1, 'Zona Norte', false, true, true),
        uebMachine(5, 'D-030', 'SnackPro', 20, 'Sede Sur', null, null),
        uebMachine(6, 'E-040', 'ChillMax', 30, 'Sede Este', 2, 'Zona Este'),
        uebMachine(7, 'F-050', 'ChillMax', 30, 'Sede Este', 2, 'Zona Este'),
        uebMachine(8, 'G-060', 'ChillMax', 30, 'Sede Este', 2, 'Zona Este'),
        uebMachine(9, 'H-070', 'VendMax 500', 10, 'Sede Norte', 1, 'Zona Norte'),
        uebMachine(10, 'I-080', 'AquaPro', 40, 'Sede Oeste', null, null, true, true, true, 'QUARANTINE'),
        uebMachine(11, 'J-090', 'ChillMax', 40, 'Sede Oeste', null, null, false),
    ];

    $cash = [
        ['machine_id' => 1, 'vault_revenue_eur' => 1000.00, 'reconciled_collections_count' => 2, 'pending_vault_collections_count' => 0, 'cash_discrepancy_net_eur' => -10.00, 'cash_discrepancy_abs_eur' => 10.00],
        ['machine_id' => 2, 'vault_revenue_eur' => 200.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
        ['machine_id' => 3, 'vault_revenue_eur' => 100.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
        ['machine_id' => 4, 'vault_revenue_eur' => 0.00, 'reconciled_collections_count' => 0, 'pending_vault_collections_count' => 1],
        ['machine_id' => 6, 'vault_revenue_eur' => 100.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
        ['machine_id' => 7, 'vault_revenue_eur' => 100.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
        ['machine_id' => 8, 'vault_revenue_eur' => 100.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
        ['machine_id' => 9, 'vault_revenue_eur' => 100.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
        ['machine_id' => 10, 'vault_revenue_eur' => 1000.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
        ['machine_id' => 11, 'vault_revenue_eur' => 0.00, 'reconciled_collections_count' => 0, 'pending_vault_collections_count' => 1],
    ];

    $restock = [
        ['machine_id' => 1, 'loaded_product_cost_eur' => 500.00, 'commercial_spoilage_eur' => 50.00],
        ['machine_id' => 2, 'loaded_product_cost_eur' => 100.00, 'commercial_spoilage_eur' => 10.00],
        ['machine_id' => 3, 'loaded_product_cost_eur' => 80.00, 'commercial_spoilage_eur' => 20.00],
        ['machine_id' => 5, 'loaded_product_cost_eur' => 100.00, 'commercial_spoilage_eur' => 10.00],
        ['machine_id' => 6, 'loaded_product_cost_eur' => 100.00, 'commercial_spoilage_eur' => 20.00],
        ['machine_id' => 7, 'loaded_product_cost_eur' => 100.00, 'commercial_spoilage_eur' => 0.00],
        ['machine_id' => 8, 'loaded_product_cost_eur' => 95.00, 'commercial_spoilage_eur' => 0.00],
        ['machine_id' => 9, 'loaded_product_cost_eur' => 200.00, 'commercial_spoilage_eur' => 0.00],
        ['machine_id' => 10, 'loaded_product_cost_eur' => 100.00, 'commercial_spoilage_eur' => 0.00],
    ];

    $parts = [
        ['machine_id' => 1, 'sat_replaced_parts_cost_eur' => 100.00],
        ['machine_id' => 2, 'sat_replaced_parts_cost_eur' => 50.00],
        ['machine_id' => 3, 'sat_replaced_parts_cost_eur' => 30.00],
        ['machine_id' => 9, 'sat_replaced_parts_cost_eur' => 20.00],
    ];

    $workshop = [
        ['machine_id' => 1, 'workshop_net_savings_eur' => 20.00],
        ['machine_id' => 9, 'workshop_net_savings_eur' => 50.00],
    ];

    $refunds = [
        ['machine_id' => 1, 'digital_refunds_paid_eur' => 30.00],
        ['machine_id' => 5, 'digital_refunds_paid_eur' => 6.00],
        ['machine_id' => 8, 'digital_refunds_paid_eur' => 5.00],
    ];

    $sanitary = [
        ['machine_id' => 7, 'sanitary_spoilage_eur' => 40.00, 'batch_recall_spoilage_eur' => 30.00],
        ['machine_id' => 11, 'sanitary_spoilage_eur' => 10.00, 'batch_recall_spoilage_eur' => 0.00],
    ];

    $dex = [
        ['machine_id' => 4, 'dex_reference_sales_eur' => 150.00, 'dex_has_counter_reset_warning' => true],
    ];

    $availableFilters = [
        'zones' => [
            ['id' => 1, 'name' => 'Zona Norte', 'is_active' => true],
        ],
        'locations' => [
            ['id' => 10, 'site_code' => 'SN', 'name' => 'Sede Norte', 'zone_id' => 1, 'is_active' => true],
            ['id' => 20, 'site_code' => 'SS', 'name' => 'Sede Sur', 'zone_id' => null, 'is_active' => true],
        ],
    ];

    $report = UnitEconomicsBiCalculator::buildReport(
        $default,
        $machines,
        $cash,
        $restock,
        $parts,
        $workshop,
        $refunds,
        $sanitary,
        $dex,
        3,
        $availableFilters
    );

    assertUebCondition($report instanceof UnitEconomicsBiReportDto, 'The calculator returns the report DTO');
    assertUebCondition(
        array_keys($report->toArray()) === [
            'filters',
            'available_filters',
            'summary',
            'charts',
            'by_machine',
            'by_model',
            'by_location',
            'by_zone',
        ],
        'The report DTO publishes the eight contract blocks in order'
    );
    assertUebCondition($report->filters() === $default->toArray(), 'The report keeps the filters block');
    assertUebCondition($report->jsonSerialize() === $report->toArray(), 'The report serializes as the contract payload');

    /** @var array<string, array<string, mixed>> $byCode */
    $byCode = [];
    foreach ($report->byMachine() as $row) {
        $byCode[(string)$row['machine_code']] = $row;
    }

    assertUebCondition(count($report->byMachine()) === 11, 'Every machine with any activity enters by_machine');
    assertUebCondition(
        array_keys($byCode) === ['H-070', 'B-010', 'E-040', 'F-050', 'G-060', 'I-080', 'A-001', 'A-002', 'D-030', 'C-020', 'J-090'],
        'by_machine keeps the financial order: deficit, watchlist, profitable, no audit (Q4) — '
        . implode(',', array_keys($byCode))
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 5. Cuenta de explotación exacta y sin dobles conteos (`D1`, `D2`)
    // ─────────────────────────────────────────────────────────────────────────
    $m1 = $byCode['A-001'];
    assertUebFloat(1000.00, $m1['vault_revenue_eur'], 'The vault revenue is the reconciled cash (D1)');
    assertUebCondition($m1['reconciled_collections_count'] === 2, 'The reconciled collections count is kept');
    assertUebFloat(500.00, $m1['loaded_product_cost_eur'], 'The loaded product cost is kept (M34)');
    assertUebFloat(100.00, $m1['sat_replaced_parts_cost_eur'], 'The SAT replaced parts cost is kept (M06)');
    assertUebFloat(20.00, $m1['workshop_net_savings_eur'], 'The workshop net savings is kept (M27)');
    assertUebFloat(80.00, $m1['net_technical_cost_eur'], 'The net technical cost is SAT minus workshop (Q1)');
    assertUebFloat(30.00, $m1['digital_refunds_paid_eur'], 'The paid digital refunds are kept (M08)');
    assertUebFloat(610.00, $m1['total_net_costs_eur'], 'Total net costs apply the signed formula (D2)');
    assertUebFloat(390.00, $m1['net_operating_margin_eur'], 'The net operating margin is exact to the cent (D2)');
    assertUebFloat(390.00, $m1['vault_revenue_eur'] - $m1['total_net_costs_eur'], 'Margin identity holds');
    assertUebFloat(39.00, $m1['net_margin_pct'], 'The margin percentage is 39.00 %');
    assertUebCondition($m1['profitability_status'] === 'PROFITABLE', 'A 39 % margin is PROFITABLE (D3)');
    assertUebCondition($m1['is_vampire'] === false, 'A profitable machine is not a vampire');
    assertUebCondition($m1['recommendation_code'] === 'NONE', 'A profitable machine has no recommendation');
    assertUebCondition($m1['recommendation_label'] === '—', 'No recommendation renders as an em dash');

    // Las fugas informativas se publican pero jamás vuelven a restarse (D2).
    assertUebFloat(50.00, $m1['commercial_spoilage_eur'], 'Commercial spoilage is published as context (M34)');
    assertUebFloat(-10.00, $m1['cash_discrepancy_net_eur'], 'The signed cash discrepancy is published (M35)');
    assertUebFloat(10.00, $m1['cash_discrepancy_abs_eur'], 'The absolute cash discrepancy is published (M35)');
    assertUebFloat(390.00, $m1['net_operating_margin_eur'], 'Spoilage and discrepancy never re-enter the margin (D2)');

    // ─────────────────────────────────────────────────────────────────────────
    // 6. Devengo puro (`Q1`): ahorro de taller mayor que el gasto SAT
    // ─────────────────────────────────────────────────────────────────────────
    $m9 = $byCode['H-070'];
    assertUebFloat(-30.00, $m9['net_technical_cost_eur'], 'A pure accrual admits a negative net technical cost (Q1)');
    assertUebFloat(-70.00, $m9['net_operating_margin_eur'], 'The negative technical accrual keeps the loss');
    assertUebCondition($m9['profitability_status'] === 'DEFICIT_VAMPIRE', 'A negative margin is a vampire (D3)');
    assertUebCondition($m9['is_vampire'] === true, 'The vampire flag is set for a deficit');
    assertUebCondition(
        $m9['recommendation_code'] === 'EVALUATE_RELOCATION_OR_CONTRACT',
        'Rule 1 does not fire on a negative net technical cost (Q1)'
    );
    assertUebCondition(
        $m9['recommendation_label'] === 'Evaluar reubicación o revisión de contrato',
        'The fallback recommendation carries its Spanish label'
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 7. Semáforo y sugerencias deterministas (`D3`, `QA-3`)
    // ─────────────────────────────────────────────────────────────────────────
    $m2 = $byCode['A-002'];
    assertUebFloat(25.00, $m2['net_margin_pct'], 'A 25 % margin is computed exactly');
    assertUebCondition($m2['profitability_status'] === 'PROFITABLE', '25 % reaches the PROFITABLE threshold');
    assertUebCondition(
        $m2['recommendation_code'] === 'NONE',
        'A profitable machine with 25 % technical cost still gets no recommendation'
    );

    $m3 = $byCode['B-010'];
    assertUebFloat(-10.00, $m3['net_operating_margin_eur'], 'A negative margin of ten euros is kept');
    assertUebFloat(30.00, $m3['net_technical_cost_eur'], 'The net technical cost is positive');
    assertUebCondition($m3['profitability_status'] === 'DEFICIT_VAMPIRE', 'A negative margin is a vampire');
    assertUebCondition(
        $m3['recommendation_code'] === 'REVIEW_TECHNICAL_COSTS',
        'Technical cost precedence wins over the 25 % spoilage of the same machine (D3)'
    );
    assertUebCondition(
        $m3['recommendation_label'] === 'Revisar coste técnico / amortización',
        'The technical recommendation carries its Spanish label'
    );

    $m6 = $byCode['E-040'];
    assertUebFloat(0.00, $m6['net_operating_margin_eur'], 'A zero margin is not a deficit');
    assertUebFloat(0.00, $m6['net_margin_pct'], 'A zero margin is 0.00 %');
    assertUebCondition($m6['profitability_status'] === 'WATCHLIST', 'A zero margin stays in WATCHLIST');
    assertUebCondition(
        $m6['recommendation_code'] === 'ADJUST_PLANOGRAM_SPOILAGE',
        'Twenty percent commercial spoilage recommends a planogram adjustment (QA-3)'
    );

    $m7 = $byCode['F-050'];
    assertUebCondition($m7['profitability_status'] === 'WATCHLIST', 'A zero margin is WATCHLIST');
    assertUebCondition(
        $m7['recommendation_code'] === 'EVALUATE_RELOCATION_OR_CONTRACT',
        'Thermal and recall spoilage never trigger the planogram rule (QA-3)'
    );
    assertUebCondition($m7['has_sanitary_alert'] === true, 'M29 or M41 spoilage raises the sanitary badge (Q4)');
    assertUebCondition($m7['sanitary_status'] === null, 'The machine status is kept as null when absent');

    $m8 = $byCode['G-060'];
    assertUebCondition(
        $m8['recommendation_code'] === 'REVIEW_PAYMENT_REFUNDS',
        'A 5 % refund rate recommends reviewing the payment system'
    );
    assertUebCondition(
        $m8['recommendation_label'] === 'Revisar sistema de pago / extracción',
        'The refund recommendation carries its Spanish label'
    );

    $m10 = $byCode['I-080'];
    assertUebCondition($m10['profitability_status'] === 'PROFITABLE', 'A 90 % margin is PROFITABLE');
    assertUebCondition($m10['has_sanitary_alert'] === true, 'A QUARANTINE status raises the sanitary badge (Q4)');
    assertUebCondition($m10['sanitary_status'] === 'QUARANTINE', 'The sanitary status travels in the row');

    $m4 = $byCode['C-020'];
    assertUebCondition($m4['profitability_status'] === 'NO_AUDIT', 'A pending bag without audit is NO_AUDIT (QA-5)');
    assertUebCondition($m4['is_vampire'] === false, 'NO_AUDIT is never a vampire');
    assertUebCondition($m4['recommendation_code'] === 'NONE', 'NO_AUDIT has no recommendation');
    assertUebCondition($m4['is_active'] === false, 'A logically discharged machine keeps its row with is_active false');
    assertUebFloat(150.00, $m4['dex_reference_sales_eur'], 'A .dex row enters only by_machine (QA-6)');
    assertUebFloat(150.00, $m4['dex_vs_vault_gap_eur'], 'The .dex gap is reference sales minus vault revenue');
    assertUebCondition($m4['dex_has_counter_reset_warning'] === true, 'A counter reset raises the .dex warning (Q5)');

    $m5 = $byCode['D-030'];
    assertUebCondition($m5['profitability_status'] === 'NO_AUDIT', 'A machine without cash audit is NO_AUDIT');
    assertUebNull($m5['dex_reference_sales_eur'], 'Without an eligible .dex dump the reference is null');
    assertUebNull($m5['dex_vs_vault_gap_eur'], 'Without .dex there is no gap');
    assertUebCondition($m5['dex_has_counter_reset_warning'] === false, 'Without .dex there is no reset warning');
    assertUebNull($m5['net_margin_pct'], 'Without vault revenue the margin rate is null (C3)');

    // ─────────────────────────────────────────────────────────────────────────
    // 8. Resumen y contadores territoriales (`D2`, `Q2`, `Q3`, `QA-1`)
    // ─────────────────────────────────────────────────────────────────────────
    $summary = $report->summary();
    assertUebCondition($summary['machines_count'] === 11, 'The summary counts the filtered machines');
    assertUebCondition($summary['reconciled_collections_count'] === 9, 'The summary adds the reconciled collections');
    assertUebCondition($summary['vampire_machines_count'] === 2, 'The summary counts two vampires');
    assertUebCondition($summary['watchlist_machines_count'] === 3, 'The summary counts three watchlist machines');
    assertUebCondition($summary['profitable_machines_count'] === 3, 'The summary counts three profitable machines');
    assertUebCondition($summary['no_audit_machines_count'] === 3, 'The summary counts three machines without audit');
    assertUebFloat(2700.00, $summary['vault_revenue_eur'], 'The summary adds the vault revenue');
    assertUebFloat(1375.00, $summary['loaded_product_cost_eur'], 'The summary adds the loaded product cost');
    assertUebFloat(200.00, $summary['sat_replaced_parts_cost_eur'], 'The summary adds the SAT parts cost');
    assertUebFloat(70.00, $summary['workshop_net_savings_eur'], 'The summary adds the workshop savings');
    assertUebFloat(130.00, $summary['net_technical_cost_eur'], 'The summary technical cost is signed (Q1)');
    assertUebFloat(41.00, $summary['digital_refunds_paid_eur'], 'The summary adds the digital refunds');
    assertUebFloat(1546.00, $summary['total_net_costs_eur'], 'The summary total net cost is additive');
    assertUebFloat(1154.00, $summary['net_operating_margin_eur'], 'The summary margin is exact');
    assertUebFloat(42.74, $summary['net_margin_pct'], 'The summary margin rate is recomputed from totals');
    assertUebFloat(110.00, $summary['commercial_spoilage_eur'], 'The summary publishes commercial spoilage');
    assertUebFloat(50.00, $summary['sanitary_spoilage_eur'], 'The summary publishes M29 spoilage');
    assertUebFloat(30.00, $summary['batch_recall_spoilage_eur'], 'The summary publishes M41 recall spoilage');
    assertUebFloat(190.00, $summary['total_spoilage_leakage_eur'], 'The leakage total is the sum of the three');
    assertUebFloat(-10.00, $summary['cash_discrepancy_net_eur'], 'The summary publishes the signed discrepancy');
    assertUebFloat(10.00, $summary['cash_discrepancy_abs_eur'], 'The summary publishes the absolute discrepancy');
    assertUebCondition($summary['pending_vault_collections_count'] === 2, 'Pending bags are territorial (Q2)');
    assertUebCondition($summary['silent_active_machines_count'] === 3, 'Silent active machines come from the repository (Q3)');
    assertUebCondition($summary['sanitary_alert_machines_count'] === 3, 'Sanitary alerts are territorial for active and logically discharged machines (QA-1)');
    assertUebCondition(
        !array_key_exists('dex_reference_sales_eur', $summary),
        'The .dex reference is exclusive of by_machine (QA-6)'
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 9. Filtro por estado: recálculo del subconjunto y contadores inmunes
    // ─────────────────────────────────────────────────────────────────────────
    $vampireFilter = UnitEconomicsBiFilterValidator::validate(
        ['profitability_status' => 'DEFICIT_VAMPIRE'],
        $now
    );
    $vampireReport = UnitEconomicsBiCalculator::buildReport(
        $vampireFilter,
        $machines,
        $cash,
        $restock,
        $parts,
        $workshop,
        $refunds,
        $sanitary,
        $dex,
        3,
        $availableFilters
    );

    assertUebCondition(count($vampireReport->byMachine()) === 2, 'The status filter keeps only the matching machines');
    assertUebCondition(
        array_column($vampireReport->byMachine(), 'machine_code') === ['H-070', 'B-010'],
        'The filtered table keeps the financial order'
    );
    $vampireSummary = $vampireReport->summary();
    assertUebCondition($vampireSummary['machines_count'] === 2, 'The filtered summary counts two machines');
    assertUebCondition($vampireSummary['vampire_machines_count'] === 2, 'The filtered summary counts two vampires');
    assertUebCondition($vampireSummary['profitable_machines_count'] === 0, 'The filtered summary has no profitable machines');
    assertUebFloat(200.00, $vampireSummary['vault_revenue_eur'], 'The filtered summary adds only the subset revenue');
    assertUebFloat(-80.00, $vampireSummary['net_operating_margin_eur'], 'The filtered summary adds only the subset margin');
    assertUebFloat(-40.00, $vampireSummary['net_margin_pct'], 'The filtered margin rate uses the subset totals');
    assertUebCondition($vampireSummary['pending_vault_collections_count'] === 2, 'Pending bags stay territorial (Q2)');
    assertUebCondition($vampireSummary['silent_active_machines_count'] === 3, 'Silent machines stay territorial (Q3)');
    assertUebCondition($vampireSummary['sanitary_alert_machines_count'] === 3, 'Sanitary alerts stay territorial (QA-1)');
    assertUebCondition(
        count($vampireReport->byModel()) === 2,
        'The model grouping is recomputed over the filtered subset'
    );
    assertUebCondition(
        array_column($vampireReport->byModel(), 'model') === ['VendMax 500', 'SnackPro'],
        'The filtered model groups order by vampires and margin'
    );
    assertUebCondition(
        array_column($vampireReport->byZone(), 'zone_name') === ['Zona Norte', 'Sin zona'],
        'The filtered zone groups order by vampires and margin'
    );

    $noAuditReport = UnitEconomicsBiCalculator::buildReport(
        UnitEconomicsBiFilterValidator::validate(['profitability_status' => 'NO_AUDIT'], $now),
        $machines,
        $cash,
        $restock,
        $parts,
        $workshop,
        $refunds,
        $sanitary,
        $dex,
        3,
        $availableFilters
    );
    assertUebCondition(count($noAuditReport->byMachine()) === 3, 'The NO_AUDIT filter keeps three machines');
    assertUebCondition(
        array_column($noAuditReport->byMachine(), 'machine_code') === ['D-030', 'C-020', 'J-090'],
        'NO_AUDIT rows order by total net costs descending (C2)'
    );
    assertUebCondition(
        $noAuditReport->charts()['top_machines']['worst'] === [],
        'The chart excludes NO_AUDIT machines, so the worst list is empty (QA-4)'
    );
    assertUebCondition(
        $noAuditReport->charts()['top_machines']['best'] === [],
        'The chart best list is empty when only NO_AUDIT matches (QA-4)'
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 10. Agrupaciones (`D4`, `C4`, `QA-6`)
    // ─────────────────────────────────────────────────────────────────────────
    $byModel = $report->byModel();
    assertUebCondition(
        array_column($byModel, 'model') === ['SnackPro', 'VendMax 500', 'ChillMax', 'AquaPro'],
        'by_model orders by vampires, margin and label'
    );

    $vendmax = null;
    foreach ($byModel as $group) {
        if ($group['model'] === 'VendMax 500') {
            $vendmax = $group;
        }
    }
    assertUebCondition($vendmax !== null, 'The normalized model group exists');
    assertUebCondition($vendmax !== null && $vendmax['machines_count'] === 4, 'The normalized group joins four machines');
    assertUebFloat(1300.00, $vendmax['vault_revenue_eur'], 'The group adds the vault revenue');
    assertUebFloat(800.00, $vendmax['loaded_product_cost_eur'], 'The group adds the loaded cost');
    assertUebFloat(170.00, $vendmax['sat_replaced_parts_cost_eur'], 'The group adds the SAT cost');
    assertUebFloat(70.00, $vendmax['workshop_net_savings_eur'], 'The group adds the workshop savings');
    assertUebFloat(930.00, $vendmax['total_net_costs_eur'], 'The group total net cost is additive');
    assertUebFloat(370.00, $vendmax['net_operating_margin_eur'], 'The group margin is additive');
    assertUebFloat(28.46, $vendmax['net_margin_pct'], 'The group margin rate is recomputed from group totals (C4)');
    assertUebCondition($vendmax['vampire_machines_count'] === 1, 'The group keeps its vampire counter');
    assertUebCondition($vendmax['watchlist_machines_count'] === 0, 'The group keeps its watchlist counter');
    assertUebCondition($vendmax['profitable_machines_count'] === 2, 'The group keeps its profitable counter');
    assertUebCondition($vendmax['no_audit_machines_count'] === 1, 'The group keeps its no-audit counter');
    assertUebCondition(
        !array_key_exists('dex_reference_sales_eur', $vendmax),
        'The group omits the .dex reference (QA-6)'
    );
    assertUebCondition(
        $vendmax['model'] === 'VendMax 500',
        'The visible model label comes from the lowest machine code of the group (QA-6)'
    );

    $byLocation = $report->byLocation();
    assertUebCondition(
        array_column($byLocation, 'location_name') === ['Sede Sur', 'Sede Norte', 'Sede Este', 'Sede Oeste'],
        'by_location orders by vampires, margin and label'
    );
    assertUebCondition($byLocation[0]['location_id'] === 20, 'The site group keeps its identifier');
    assertUebCondition($byLocation[0]['is_active'] === true, 'by_location exposes is_active (QA-6)');
    assertUebFloat(-116.00, $byLocation[0]['net_operating_margin_eur'], 'The site margin is additive');

    $byZone = $report->byZone();
    assertUebCondition(
        array_column($byZone, 'zone_name') === ['Zona Norte', 'Sin zona', 'Zona Este'],
        'by_zone orders by vampires, margin and label'
    );
    assertUebCondition($byZone[1]['zone_id'] === null, 'A site without zone groups with a null zone_id');
    assertUebCondition($byZone[1]['zone_name'] === 'Sin zona', 'A machine without zone is labelled Sin zona');
    assertUebCondition($byZone[1]['is_active'] === true, 'Sin zona is not an inactive group');
    assertUebFloat(784.00, $byZone[1]['net_operating_margin_eur'], 'The null zone group adds its two sites');
    assertUebFloat(71.27, $byZone[1]['net_margin_pct'], 'The null zone margin rate is recomputed');

    // ─────────────────────────────────────────────────────────────────────────
    // 11. Gráficos (`D5`, `QA-4`, `QA-6`)
    // ─────────────────────────────────────────────────────────────────────────
    $charts = $report->charts();
    $pnl = $charts['pnl_decomposition'];
    assertUebCondition(
        $pnl['labels'] === [
            'Ingresos Cámara',
            'Producto Cargado',
            'Coste Técnico Neto',
            'Reintegros Digitales',
            'Margen Operativo Neto',
        ],
        'The P&L chart publishes the five contract series in order'
    );
    assertUebCondition(
        $pnl['keys'] === [
            'vault_revenue_eur',
            'loaded_product_cost_eur',
            'net_technical_cost_eur',
            'digital_refunds_paid_eur',
            'net_operating_margin_eur',
        ],
        'The P&L chart keys match the summary fields'
    );
    assertUebFloat(2700.00, $pnl['values'][0], 'The P&L chart starts with the vault revenue');
    assertUebFloat(130.00, $pnl['values'][2], 'The P&L chart keeps the signed technical cost (QA-6)');
    assertUebFloat(1154.00, $pnl['values'][4], 'The P&L chart closes with the net margin');

    $worst = $charts['top_machines']['worst'];
    $best = $charts['top_machines']['best'];
    assertUebCondition(count($worst) === 8 && count($best) === 8, 'The top chart lists only the eight audited machines');
    assertUebCondition(
        array_column($worst, 'machine_code') === ['H-070', 'B-010', 'E-040', 'F-050', 'G-060', 'A-002', 'A-001', 'I-080'],
        'The worst list orders by margin ascending and code'
    );
    assertUebCondition(
        array_column($best, 'machine_code') === ['I-080', 'A-001', 'A-002', 'E-040', 'F-050', 'G-060', 'B-010', 'H-070'],
        'The best list orders by margin descending and code'
    );
    foreach ($worst as $entry) {
        assertUebCondition($entry['profitability_status'] !== 'NO_AUDIT', 'The top chart never admits NO_AUDIT (QA-4)');
    }
    assertUebCondition(
        UnitEconomicsBiCalculator::TOP_MACHINES_LIMIT === 10,
        'The top chart is limited to ten rows'
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 12. Números negativos y top recortado (`Q1`, `QA-4`)
    // ─────────────────────────────────────────────────────────────────────────
    $manyMachines = [];
    $manyCash = [];
    for ($i = 1; $i <= 12; $i++) {
        $manyMachines[] = uebMachine(100 + $i, sprintf('Z-%03d', $i), 'Bulk', 50, 'Sede Bulk', 5, 'Zona Bulk');
        $manyCash[] = [
            'machine_id' => 100 + $i,
            'vault_revenue_eur' => 100.00,
            'reconciled_collections_count' => 1,
            'pending_vault_collections_count' => 0,
        ];
    }
    $manyReport = UnitEconomicsBiCalculator::buildReport(
        $default,
        $manyMachines,
        $manyCash,
        [],
        [],
        [],
        [],
        [],
        [],
        0
    );
    assertUebCondition(count($manyReport->charts()['top_machines']['worst']) === 10, 'The worst list is capped at ten');
    assertUebCondition(count($manyReport->charts()['top_machines']['best']) === 10, 'The best list is capped at ten');
    assertUebCondition(
        array_column($manyReport->charts()['top_machines']['worst'], 'machine_code')
            === ['Z-001', 'Z-002', 'Z-003', 'Z-004', 'Z-005', 'Z-006', 'Z-007', 'Z-008', 'Z-009', 'Z-010'],
        'Ties on margin break by machine code ascending'
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 13. Etiquetas literales del contrato, sin valores de reserva (QA-6)
    // ─────────────────────────────────────────────────────────────────────────
    $literalMachines = [
        uebMachine(201, 'L-001', '  ', 60, null, 7, ''),
        uebMachine(202, 'L-002', '', 60, null, 7, ''),
        uebMachine(203, 'L-003', '  ', 61, null, null, null),
    ];
    $literalCash = [
        ['machine_id' => 201, 'vault_revenue_eur' => 100.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
        ['machine_id' => 202, 'vault_revenue_eur' => 100.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
        ['machine_id' => 203, 'vault_revenue_eur' => 100.00, 'reconciled_collections_count' => 1, 'pending_vault_collections_count' => 0],
    ];
    $literalReport = UnitEconomicsBiCalculator::buildReport(
        $default,
        $literalMachines,
        $literalCash,
        [],
        [],
        [],
        [],
        [],
        [],
        0
    );
    assertUebCondition(
        array_column($literalReport->byModel(), 'model') === [''],
        'A blank model publishes the literal TRIM(model) label, not an invented one (QA-6)'
    );
    assertUebCondition(
        array_column($literalReport->byLocation(), 'location_name') === [null, null],
        'A site without name keeps the literal null, not an invented label'
    );
    assertUebCondition(
        array_column($literalReport->byZone(), 'zone_name') === ['Sin zona', ''],
        'Only a null zone receives the contract label Sin zona; a named zone keeps its literal name'
    );
    $inventedLabels = array_merge(
        array_column($literalReport->byModel(), 'model'),
        array_column($literalReport->byLocation(), 'location_name'),
        array_column($literalReport->byZone(), 'zone_name')
    );
    assertUebCondition(
        !in_array('Sin modelo', $inventedLabels, true)
        && !in_array('Sin sede', $inventedLabels, true)
        && !in_array('Sin nombre', $inventedLabels, true),
        'No grouping publishes a reserved label outside the approved contract (Art. I, Art. VI)'
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 14. Cero auditoría, periodo vacío y catálogos por defecto (`C3`)
    // ─────────────────────────────────────────────────────────────────────────
    $empty = UnitEconomicsBiCalculator::buildReport($default, [], [], [], [], [], [], [], [], 0, []);
    assertUebCondition($empty->byMachine() === [], 'An empty scope produces an empty machine table');
    assertUebCondition($empty->byModel() === [], 'An empty scope produces an empty model table');
    assertUebCondition($empty->byLocation() === [], 'An empty scope produces an empty site table');
    assertUebCondition($empty->byZone() === [], 'An empty scope produces an empty zone table');
    assertUebFloat(0.00, (float)$empty->summary()['vault_revenue_eur'], 'An empty scope reports zero revenue');
    assertUebFloat(0.00, (float)$empty->summary()['net_operating_margin_eur'], 'An empty scope reports zero margin');
    assertUebNull($empty->summary()['net_margin_pct'], 'An empty scope reports a null margin rate (C3)');
    assertUebCondition($empty->summary()['machines_count'] === 0, 'An empty scope reports zero machines');
    assertUebCondition(
        $empty->summary()['silent_active_machines_count'] === 0,
        'An empty scope reports zero silent machines'
    );
    assertUebCondition(
        $empty->charts()['top_machines']['worst'] === [] && $empty->charts()['top_machines']['best'] === [],
        'An empty scope produces empty top lists (QA-4)'
    );
    assertUebCondition(
        $empty->availableFilters()['machine_types'] === UnitEconomicsBiFilterDto::MACHINE_TYPES,
        'The calculator fills the machine types catalogue when the repository omits it'
    );
    assertUebCondition(
        $empty->availableFilters()['profitability_statuses'] === UnitEconomicsBiFilterDto::PROFITABILITY_STATUSES,
        'The calculator fills the profitability catalogue when the repository omits it'
    );
    assertUebCondition(
        $empty->availableFilters()['zones'] === [] && $empty->availableFilters()['locations'] === [],
        'The calculator defaults the territorial catalogues to empty lists'
    );

    // El catálogo de sedes conserva el zone_id para la cascada en cliente (QA-6).
    assertUebCondition(
        $report->availableFilters()['locations'][0]['zone_id'] === 1,
        'available_filters.locations keeps the zone_id for the client cascade (QA-6)'
    );
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[FAIL] " . $exception->getMessage() . "\n");
    exit(1);
}

echo "======================================================================\n";
echo " VENDGUARD · T-UEB-01 · Dominio puro de rentabilidad por máquina y sede\n";
echo " Total Aserciones: {$assertions}\n";
echo " RESULTADO: 100% EN VERDE\n";
echo "======================================================================\n";
exit(0);
