<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

use VendGuard\Application\DTO\UnitEconomicsBiFilterDto;
use VendGuard\Application\DTO\UnitEconomicsBiReportDto;

/**
 * UnitEconomicsBiCalculator
 *
 * Motor matemático puro de la Cuenta de Explotación y Rentabilidad Real por
 * Máquina y Sede (Módulo 42; `D1`–`D4`, `C2`–`C4`, `Q1`–`Q6`, `QA-1`, `QA-3`–`QA-6`,
 * Art. II).
 *
 * No lee la base de datos, no consulta el reloj y no escribe nada: entran las
 * filas agregadas que `PdoUnitEconomicsBiRepository` ha resuelto por fuente
 * independiente (`RNF-02`) y salen tablas ordenadas, KPIs y series de gráfico
 * deterministas.
 *
 * Reglas que aplica, en el orden del contrato:
 *
 *   1. **Ingreso de cámara (`D1`).** `vault_revenue_eur` suma exclusivamente
 *      `vault_counted_eur` de recaudaciones cerradas; las bolsas pendientes se
 *      cuentan aparte y nunca estiman ingresos. La referencia `.dex` es contexto
 *      informativo y vive solo en `by_machine` (`QA-6`).
 *   2. **Coste sin dobles conteos (`D2`).**
 *      `total_net_costs_eur = loaded + sat − workshop + refunds` y
 *      `net_operating_margin_eur = vault − total_net_costs_eur`. Las mermas
 *      `M34`/`M29`/`M41`, los descuadres `M35` y el efectivo en conserjería no
 *      vuelven a restarse: se publican como fugas informativas.
 *   3. **Devengo puro (`Q1`).** `net_technical_cost_eur = sat − workshop` sin
 *      suelo en `0,00 €`: puede ser negativo cuando un reacondicionamiento
 *      resuelto en el periodo supera el gasto SAT de la misma ventana.
 *   4. **Semáforo (`D3`).** `NO_AUDIT` sin arqueo cerrado; `DEFICIT_VAMPIRE` con
 *      margen negativo; `WATCHLIST` con margen no negativo y tasa nula o
 *      `< 15,00 %`; `PROFITABLE` con tasa `>= 15,00 %`. Solo los dos estados
 *      accionables reciben sugerencia, por precedencia estricta: coste técnico
 *      (`>= 25 %` del ingreso, o dominante sin ingreso), merma comercial `M34`
 *      (`>= 15 %` del producto cargado, excluyendo `M29`/`M41`, `QA-3`),
 *      reintegros digitales (`>= 5 %` o con ingreso cero) y reubicación.
 *   5. **Inclusión y orden (`Q4`, `QA-5`).** Entra toda máquina con cualquier
 *      actividad en el periodo, incluidas las que solo tienen una bolsa
 *      pendiente o un `.dex` elegible. `by_machine` conserva el orden financiero
 *      puro (`DEFICIT_VAMPIRE` → `WATCHLIST` → `PROFITABLE` → `NO_AUDIT`) y
 *      expone la insignia sanitaria sin alterar el ranking (Art. II.2).
 *   6. **Subconjunto filtrado (`Q2`, `Q3`, `QA-1`).** Al filtrar por estado se
 *      recalcula resumen, gráficos y las tres agrupaciones, mientras los tres
 *      contadores territoriales viajan inmunes al filtro.
 *   7. **Agrupaciones (`C4`, `QA-6`).** Sumas aditivas exactas, etiqueta de
 *      modelo tomada de la máquina con menor `machine_code`, `net_margin_pct`
 *      recalculado sobre los totales del grupo, cuatro contadores por grupo e
 *      `is_active` en sede y zona.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias, sin E/S.
 * Dualismo Lingüístico: código en inglés, claves del contrato en castellano.
 */
final class UnitEconomicsBiCalculator
{
    /** Umbral fijo del semáforo de rentabilidad (`D3`, 0 DDL). */
    public const WATCHLIST_MARGIN_THRESHOLD_PCT = 15.00;

    /** Umbral de la regla 1: coste técnico neto sobre ingreso (`D3`). */
    public const TECHNICAL_COST_REVIEW_RATIO = 0.25;

    /** Umbral de la regla 2: merma comercial sobre producto cargado (`QA-3`). */
    public const COMMERCIAL_SPOILAGE_RATIO = 0.15;

    /** Umbral de la regla 3: reintegros digitales sobre ingreso (`D3`). */
    public const DIGITAL_REFUNDS_RATIO = 0.05;

    /** Tamaño máximo de cada serie del Gráfico 2 (`D5`, `QA-4`). */
    public const TOP_MACHINES_LIMIT = 10;

    /** Códigos y textos de la sugerencia determinista (`D3`). */
    public const RECOMMENDATION_NONE = 'NONE';
    public const RECOMMENDATION_REVIEW_TECHNICAL_COSTS = 'REVIEW_TECHNICAL_COSTS';
    public const RECOMMENDATION_ADJUST_PLANOGRAM_SPOILAGE = 'ADJUST_PLANOGRAM_SPOILAGE';
    public const RECOMMENDATION_REVIEW_PAYMENT_REFUNDS = 'REVIEW_PAYMENT_REFUNDS';
    public const RECOMMENDATION_EVALUATE_RELOCATION_OR_CONTRACT = 'EVALUATE_RELOCATION_OR_CONTRACT';

    /** Textos accionables en castellano, por código (`RF-03.2`). */
    public const RECOMMENDATION_LABELS = [
        self::RECOMMENDATION_NONE => '—',
        self::RECOMMENDATION_REVIEW_TECHNICAL_COSTS => 'Revisar coste técnico / amortización',
        self::RECOMMENDATION_ADJUST_PLANOGRAM_SPOILAGE => 'Ajustar planograma por mermas',
        self::RECOMMENDATION_REVIEW_PAYMENT_REFUNDS => 'Revisar sistema de pago / extracción',
        self::RECOMMENDATION_EVALUATE_RELOCATION_OR_CONTRACT => 'Evaluar reubicación o revisión de contrato',
    ];

    /** Estados del semáforo (`D3`). */
    public const STATUS_NO_AUDIT = 'NO_AUDIT';
    public const STATUS_DEFICIT_VAMPIRE = 'DEFICIT_VAMPIRE';
    public const STATUS_WATCHLIST = 'WATCHLIST';
    public const STATUS_PROFITABLE = 'PROFITABLE';

    private const EPSILON = 0.000000001;

    /**
     * Ensambla el informe completo del filtro activo.
     *
     * @param list<array<string, mixed>> $machineCatalog Catálogo de máquinas del ámbito.
     * @param list<array<string, mixed>> $cashCollections Agregados `M35` por máquina.
     * @param list<array<string, mixed>> $restockProductCosts Agregados `M34` por máquina.
     * @param list<array<string, mixed>> $replacedParts Agregados `M06` por máquina.
     * @param list<array<string, mixed>> $workshopSavings Agregados `M27` por máquina.
     * @param list<array<string, mixed>> $digitalRefunds Agregados `M08` por máquina.
     * @param list<array<string, mixed>> $sanitarySpoilage Agregados `M29`/`M41` por máquina.
     * @param list<array<string, mixed>> $dexReferenceSales Agregados `M39` por máquina.
     * @param int $silentActiveMachinesCount Activas sin pausa estacional y sin movimientos (`Q3`).
     * @param array<string, mixed> $availableFilters Catálogos de selectores del repositorio.
     * @param int $quarantinedMachinesWithoutActivity Activas en cuarentena sin actividad (`QA-1`).
     */
    public static function buildReport(
        UnitEconomicsBiFilterDto $filter,
        array $machineCatalog,
        array $cashCollections,
        array $restockProductCosts,
        array $replacedParts,
        array $workshopSavings,
        array $digitalRefunds,
        array $sanitarySpoilage,
        array $dexReferenceSales,
        int $silentActiveMachinesCount,
        array $availableFilters = [],
        int $quarantinedMachinesWithoutActivity = 0
    ): UnitEconomicsBiReportDto {
        $catalog = self::indexByMachine($machineCatalog);
        $cash = self::indexByMachine($cashCollections);
        $restock = self::indexByMachine($restockProductCosts);
        $parts = self::indexByMachine($replacedParts);
        $workshop = self::indexByMachine($workshopSavings);
        $refunds = self::indexByMachine($digitalRefunds);
        $sanitary = self::indexByMachine($sanitarySpoilage);
        $dex = self::indexByMachine($dexReferenceSales);

        /** @var array<int, true> $machineIds */
        $machineIds = [];
        foreach ([$catalog, $cash, $restock, $parts, $workshop, $refunds, $sanitary, $dex] as $source) {
            foreach ($source as $machineId => $unused) {
                if ($machineId > 0) {
                    $machineIds[$machineId] = true;
                }
            }
        }

        $territorialRows = [];
        foreach (array_keys($machineIds) as $machineId) {
            $territorialRows[] = self::buildMachineRow(
                $catalog[$machineId] ?? [],
                (int)$machineId,
                $cash[$machineId] ?? [],
                $restock[$machineId] ?? [],
                $parts[$machineId] ?? [],
                $workshop[$machineId] ?? [],
                $refunds[$machineId] ?? [],
                $sanitary[$machineId] ?? [],
                $dex[$machineId] ?? []
            );
        }

        usort($territorialRows, self::compareMachineRows(...));

        // Contadores territoriales: inmunes al filtro de estado (Q2, Q3, QA-1).
        $territorialPending = 0;
        // La cuarentena sin actividad no entra en `by_machine` (Q3), así que el
        // repositorio la cuenta aparte y aquí se suma sin doble conteo (QA-1).
        // Las máquinas con baja lógica conservan su alerta sanitaria (Art. III).
        $sanitaryAlerts = $quarantinedMachinesWithoutActivity;
        foreach ($territorialRows as $row) {
            $territorialPending += (int)$row['pending_vault_collections_count'];
            if ($row['has_sanitary_alert'] === true) {
                $sanitaryAlerts++;
            }
        }

        $status = $filter->profitabilityStatus();
        $rows = $status === null
            ? $territorialRows
            : array_values(array_filter(
                $territorialRows,
                static fn(array $row): bool => $row['profitability_status'] === $status
            ));

        $summary = self::buildSummary($rows, $silentActiveMachinesCount, $territorialPending, $sanitaryAlerts);

        return new UnitEconomicsBiReportDto(
            $filter->toArray(),
            self::normalizeAvailableFilters($availableFilters),
            $summary,
            self::buildCharts($rows, $summary),
            $rows,
            self::buildModelRows($rows),
            self::buildLocationRows($rows),
            self::buildZoneRows($rows)
        );
    }

    /**
     * Diferencia porcentual redondeada a dos decimales, o `null` sin denominador.
     */
    public static function marginRatePct(float $netMargin, float $vaultRevenue): ?float
    {
        if ($vaultRevenue <= 0.0) {
            return null;
        }

        return round($netMargin / $vaultRevenue * 100, 2);
    }

    /**
     * @param list<array<string, mixed>> $rows
     *
     * @return array<string, int|float|null>
     */
    private static function buildSummary(
        array $rows,
        int $silentActiveMachinesCount,
        int $territorialPendingCollections,
        int $sanitaryAlertMachinesCount
    ): array {
        $totals = self::zeroGroupTotals();
        $counters = ['vampire' => 0, 'watchlist' => 0, 'profitable' => 0, 'no_audit' => 0];

        foreach ($rows as $row) {
            $counters[self::counterKey((string)$row['profitability_status'])]++;
            foreach ($totals as $field => $current) {
                $totals[$field] = $current + self::numericField($row, $field);
            }
        }

        $vault = round($totals['vault_revenue_eur'], 2);
        $loaded = round($totals['loaded_product_cost_eur'], 2);
        $sat = round($totals['sat_replaced_parts_cost_eur'], 2);
        $workshop = round($totals['workshop_net_savings_eur'], 2);
        $refunds = round($totals['digital_refunds_paid_eur'], 2);
        $netTechnical = round($sat - $workshop, 2);
        $totalCosts = round($loaded + $sat - $workshop + $refunds, 2);
        $margin = round($vault - $totalCosts, 2);

        return [
            'machines_count' => count($rows),
            'reconciled_collections_count' => (int)$totals['reconciled_collections_count'],
            'vampire_machines_count' => $counters['vampire'],
            'watchlist_machines_count' => $counters['watchlist'],
            'profitable_machines_count' => $counters['profitable'],
            'no_audit_machines_count' => $counters['no_audit'],
            'pending_vault_collections_count' => $territorialPendingCollections,
            'silent_active_machines_count' => $silentActiveMachinesCount,
            'sanitary_alert_machines_count' => $sanitaryAlertMachinesCount,
            'vault_revenue_eur' => $vault,
            'loaded_product_cost_eur' => $loaded,
            'sat_replaced_parts_cost_eur' => $sat,
            'workshop_net_savings_eur' => $workshop,
            'net_technical_cost_eur' => $netTechnical,
            'digital_refunds_paid_eur' => $refunds,
            'total_net_costs_eur' => $totalCosts,
            'net_operating_margin_eur' => $margin,
            'net_margin_pct' => self::marginRatePct($margin, $vault),
            'commercial_spoilage_eur' => round($totals['commercial_spoilage_eur'], 2),
            'sanitary_spoilage_eur' => round($totals['sanitary_spoilage_eur'], 2),
            'batch_recall_spoilage_eur' => round($totals['batch_recall_spoilage_eur'], 2),
            'total_spoilage_leakage_eur' => round(
                $totals['commercial_spoilage_eur']
                + $totals['sanitary_spoilage_eur']
                + $totals['batch_recall_spoilage_eur'],
                2
            ),
            'cash_discrepancy_net_eur' => round($totals['cash_discrepancy_net_eur'], 2),
            'cash_discrepancy_abs_eur' => round($totals['cash_discrepancy_abs_eur'], 2),
        ];
    }

    /**
     * @param list<array<string, mixed>> $rows
     * @param array<string, int|float|null> $summary
     *
     * @return array<string, mixed>
     */
    private static function buildCharts(array $rows, array $summary): array
    {
        return [
            'pnl_decomposition' => [
                'labels' => [
                    'Ingresos Cámara',
                    'Producto Cargado',
                    'Coste Técnico Neto',
                    'Reintegros Digitales',
                    'Margen Operativo Neto',
                ],
                'keys' => [
                    'vault_revenue_eur',
                    'loaded_product_cost_eur',
                    'net_technical_cost_eur',
                    'digital_refunds_paid_eur',
                    'net_operating_margin_eur',
                ],
                'values' => [
                    (float)$summary['vault_revenue_eur'],
                    (float)$summary['loaded_product_cost_eur'],
                    (float)$summary['net_technical_cost_eur'],
                    (float)$summary['digital_refunds_paid_eur'],
                    (float)$summary['net_operating_margin_eur'],
                ],
            ],
            'top_machines' => [
                'worst' => self::topMachines($rows, true),
                'best' => self::topMachines($rows, false),
            ],
        ];
    }

    /**
     * Top 10 exclusivo de máquinas auditadas (`QA-4`).
     *
     * @param list<array<string, mixed>> $rows
     *
     * @return list<array<string, mixed>>
     */
    private static function topMachines(array $rows, bool $ascending): array
    {
        $audited = array_values(array_filter(
            $rows,
            static fn(array $row): bool => (int)$row['reconciled_collections_count'] >= 1
        ));

        usort($audited, static function (array $left, array $right) use ($ascending): int {
            $comparison = $ascending
                ? ((float)$left['net_operating_margin_eur'] <=> (float)$right['net_operating_margin_eur'])
                : ((float)$right['net_operating_margin_eur'] <=> (float)$left['net_operating_margin_eur']);

            return $comparison !== 0
                ? $comparison
                : strcmp((string)$left['machine_code'], (string)$right['machine_code']);
        });

        return array_map(static fn(array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'machine_code' => (string)$row['machine_code'],
            'net_operating_margin_eur' => (float)$row['net_operating_margin_eur'],
            'net_margin_pct' => $row['net_margin_pct'],
            'profitability_status' => (string)$row['profitability_status'],
        ], array_slice($audited, 0, self::TOP_MACHINES_LIMIT));
    }

    /**
     * @param list<array<string, mixed>> $rows
     *
     * @return list<array<string, mixed>>
     */
    private static function buildModelRows(array $rows): array
    {
        /** @var array<string, array<string, mixed>> $groups */
        $groups = [];

        foreach ($rows as $row) {
            // Etiqueta literal del contrato: TRIM(model), sin valores de reserva.
            $label = trim((string)$row['model']);
            $key = 'model:' . strtoupper($label);
            $code = (string)$row['machine_code'];

            if (!isset($groups[$key])) {
                $groups[$key] = self::emptyAccumulator($label, $code);
            } elseif (strcmp($code, (string)$groups[$key]['label_code']) < 0) {
                // Etiqueta determinista: TRIM(model) del menor machine_code (QA-6).
                $groups[$key]['label'] = $label;
                $groups[$key]['label_code'] = $code;
            }

            self::accumulateGroup($groups[$key], $row);
        }

        return self::finalizeGroups(
            $groups,
            static fn(array $group): array => ['model' => (string)$group['label']],
            'model'
        );
    }

    /**
     * @param list<array<string, mixed>> $rows
     *
     * @return list<array<string, mixed>>
     */
    private static function buildLocationRows(array $rows): array
    {
        /** @var array<string, array<string, mixed>> $groups */
        $groups = [];

        foreach ($rows as $row) {
            $locationId = $row['location_id'];
            $key = 'location:' . ($locationId === null ? 'null' : (string)$locationId);
            // Etiqueta literal del contrato: el nombre de la sede tal cual llega.
            $label = (string)($row['location_name'] ?? '');

            if (!isset($groups[$key])) {
                $groups[$key] = self::emptyAccumulator($label, (string)$row['machine_code']);
                $groups[$key]['location_id'] = $locationId;
                $groups[$key]['location_name'] = $row['location_name'] ?? null;
                $groups[$key]['is_active'] = (bool)($row['location_is_active'] ?? true);
            }

            self::accumulateGroup($groups[$key], $row);
        }

        $finalized = self::finalizeGroups(
            $groups,
            static fn(array $group): array => [
                'location_id' => $group['location_id'],
                'location_name' => $group['location_name'],
                'is_active' => (bool)$group['is_active'],
            ],
            'location_name'
        );

        return $finalized;
    }

    /**
     * @param list<array<string, mixed>> $rows
     *
     * @return list<array<string, mixed>>
     */
    private static function buildZoneRows(array $rows): array
    {
        /** @var array<string, array<string, mixed>> $groups */
        $groups = [];

        foreach ($rows as $row) {
            $zoneId = $row['zone_id'];
            $key = 'zone:' . ($zoneId === null ? 'null' : (string)$zoneId);
            // Única etiqueta de reserva del contrato: «Sin zona» sin demarcación.
            $label = $zoneId === null ? 'Sin zona' : (string)($row['zone_name'] ?? '');

            if (!isset($groups[$key])) {
                $groups[$key] = self::emptyAccumulator($label, (string)$row['machine_code']);
                $groups[$key]['zone_id'] = $zoneId;
                $groups[$key]['zone_name'] = $label;
                // «Sin zona» no es una demarcación dada de baja (QA-6).
                $groups[$key]['is_active'] = $zoneId === null ? true : (bool)($row['zone_is_active'] ?? true);
            }

            self::accumulateGroup($groups[$key], $row);
        }

        $finalized = self::finalizeGroups(
            $groups,
            static fn(array $group): array => [
                'zone_id' => $group['zone_id'],
                'zone_name' => $group['zone_name'],
                'is_active' => (bool)$group['is_active'],
            ],
            'zone_name'
        );

        return $finalized;
    }

    /**
     * @return array<string, mixed>
     */
    private static function emptyAccumulator(string $label, string $labelCode): array
    {
        return [
            'label' => $label,
            'label_code' => $labelCode,
            'machines_count' => 0,
            'totals' => self::zeroGroupTotals(),
            'counters' => ['vampire' => 0, 'watchlist' => 0, 'profitable' => 0, 'no_audit' => 0],
            'is_active' => true,
        ];
    }

    /**
     * @return array<string, int|float>
     */
    private static function zeroGroupTotals(): array
    {
        return [
            'vault_revenue_eur' => 0.0,
            'loaded_product_cost_eur' => 0.0,
            'sat_replaced_parts_cost_eur' => 0.0,
            'workshop_net_savings_eur' => 0.0,
            'digital_refunds_paid_eur' => 0.0,
            'commercial_spoilage_eur' => 0.0,
            'sanitary_spoilage_eur' => 0.0,
            'batch_recall_spoilage_eur' => 0.0,
            'cash_discrepancy_net_eur' => 0.0,
            'cash_discrepancy_abs_eur' => 0.0,
            'reconciled_collections_count' => 0,
            'pending_vault_collections_count' => 0,
        ];
    }

    /**
     * @param array<string, mixed> $group
     * @param array<string, mixed> $row
     */
    private static function accumulateGroup(array &$group, array $row): void
    {
        $group['machines_count']++;
        $group['counters'][self::counterKey((string)$row['profitability_status'])]++;

        foreach ($group['totals'] as $field => $current) {
            $group['totals'][$field] = $current + self::numericField($row, $field);
        }
    }

    /**
     * @param array<string, array<string, mixed>> $groups
     * @param callable(array<string, mixed>): array<string, mixed> $metaResolver
     *
     * @return list<array<string, mixed>>
     */
    private static function finalizeGroups(array $groups, callable $metaResolver, string $labelKey): array
    {
        $rows = [];

        foreach ($groups as $group) {
            $totals = $group['totals'];
            $vault = round((float)$totals['vault_revenue_eur'], 2);
            $loaded = round((float)$totals['loaded_product_cost_eur'], 2);
            $sat = round((float)$totals['sat_replaced_parts_cost_eur'], 2);
            $workshop = round((float)$totals['workshop_net_savings_eur'], 2);
            $refunds = round((float)$totals['digital_refunds_paid_eur'], 2);
            $netTechnical = round($sat - $workshop, 2);
            $totalCosts = round($loaded + $sat - $workshop + $refunds, 2);
            $margin = round($vault - $totalCosts, 2);

            $rows[] = array_merge($metaResolver($group), [
                'machines_count' => (int)$group['machines_count'],
                'vampire_machines_count' => (int)$group['counters']['vampire'],
                'watchlist_machines_count' => (int)$group['counters']['watchlist'],
                'profitable_machines_count' => (int)$group['counters']['profitable'],
                'no_audit_machines_count' => (int)$group['counters']['no_audit'],
                'reconciled_collections_count' => (int)$totals['reconciled_collections_count'],
                'pending_vault_collections_count' => (int)$totals['pending_vault_collections_count'],
                'vault_revenue_eur' => $vault,
                'loaded_product_cost_eur' => $loaded,
                'sat_replaced_parts_cost_eur' => $sat,
                'workshop_net_savings_eur' => $workshop,
                'net_technical_cost_eur' => $netTechnical,
                'digital_refunds_paid_eur' => $refunds,
                'total_net_costs_eur' => $totalCosts,
                'net_operating_margin_eur' => $margin,
                'net_margin_pct' => self::marginRatePct($margin, $vault),
                'commercial_spoilage_eur' => round((float)$totals['commercial_spoilage_eur'], 2),
                'sanitary_spoilage_eur' => round((float)$totals['sanitary_spoilage_eur'], 2),
                'batch_recall_spoilage_eur' => round((float)$totals['batch_recall_spoilage_eur'], 2),
                'total_spoilage_leakage_eur' => round(
                    (float)$totals['commercial_spoilage_eur']
                    + (float)$totals['sanitary_spoilage_eur']
                    + (float)$totals['batch_recall_spoilage_eur'],
                    2
                ),
                'cash_discrepancy_net_eur' => round((float)$totals['cash_discrepancy_net_eur'], 2),
                'cash_discrepancy_abs_eur' => round((float)$totals['cash_discrepancy_abs_eur'], 2),
            ]);
        }

        usort($rows, static fn(array $left, array $right): int => (
            (int)$right['vampire_machines_count'] <=> (int)$left['vampire_machines_count']
        )
            ?: ((float)$left['net_operating_margin_eur'] <=> (float)$right['net_operating_margin_eur'])
            ?: strcmp((string)$left[$labelKey], (string)$right[$labelKey]));

        return $rows;
    }

    /**
     * @param array<string, mixed> $machine
     * @param array<string, mixed> $cash
     * @param array<string, mixed> $restock
     * @param array<string, mixed> $parts
     * @param array<string, mixed> $workshop
     * @param array<string, mixed> $refunds
     * @param array<string, mixed> $sanitary
     * @param array<string, mixed> $dex
     *
     * @return array<string, mixed>
     */
    private static function buildMachineRow(
        array $machine,
        int $machineId,
        array $cash,
        array $restock,
        array $parts,
        array $workshop,
        array $refunds,
        array $sanitary,
        array $dex
    ): array {
        $vault = round((float)($cash['vault_revenue_eur'] ?? 0.0), 2);
        $reconciled = (int)($cash['reconciled_collections_count'] ?? 0);
        $pending = (int)($cash['pending_vault_collections_count'] ?? 0);
        $loaded = round((float)($restock['loaded_product_cost_eur'] ?? 0.0), 2);
        $commercialSpoilage = round((float)($restock['commercial_spoilage_eur'] ?? 0.0), 2);
        $sat = round((float)($parts['sat_replaced_parts_cost_eur'] ?? 0.0), 2);
        $savings = round((float)($workshop['workshop_net_savings_eur'] ?? 0.0), 2);
        $digitalRefunds = round((float)($refunds['digital_refunds_paid_eur'] ?? 0.0), 2);
        $sanitarySpoilage = round((float)($sanitary['sanitary_spoilage_eur'] ?? 0.0), 2);
        $batchRecall = round((float)($sanitary['batch_recall_spoilage_eur'] ?? 0.0), 2);

        $netTechnical = round($sat - $savings, 2);
        $totalCosts = round($loaded + $sat - $savings + $digitalRefunds, 2);
        $margin = round($vault - $totalCosts, 2);
        $marginPct = self::marginRatePct($margin, $vault);

        $sanitaryStatus = $machine['sanitary_status'] ?? null;
        $sanitaryStatus = is_string($sanitaryStatus) && trim($sanitaryStatus) !== ''
            ? $sanitaryStatus
            : null;

        $dexReference = null;
        $dexResetWarning = false;
        if (array_key_exists('dex_reference_sales_eur', $dex) && $dex['dex_reference_sales_eur'] !== null) {
            $dexReference = round((float)$dex['dex_reference_sales_eur'], 2);
            $dexResetWarning = (bool)($dex['dex_has_counter_reset_warning'] ?? false);
        }

        $status = self::classifyStatus($reconciled, $margin, $marginPct);
        $recommendation = self::recommendationFor(
            $status,
            $vault,
            $loaded,
            $netTechnical,
            $commercialSpoilage,
            $digitalRefunds
        );

        return [
            'machine_id' => $machineId,
            'machine_code' => (string)($machine['machine_code'] ?? ''),
            'machine_type' => (string)($machine['machine_type'] ?? ''),
            'model' => (string)($machine['model'] ?? ''),
            'location_id' => isset($machine['location_id']) ? (int)$machine['location_id'] : null,
            'location_name' => $machine['location_name'] ?? null,
            'location_is_active' => (bool)($machine['location_is_active'] ?? true),
            'zone_id' => isset($machine['zone_id']) ? (int)$machine['zone_id'] : null,
            'zone_name' => $machine['zone_name'] ?? null,
            'zone_is_active' => (bool)($machine['zone_is_active'] ?? true),
            'is_active' => (bool)($machine['is_active'] ?? true),
            'profitability_status' => $status,
            'is_vampire' => $status === self::STATUS_DEFICIT_VAMPIRE,
            'recommendation_code' => $recommendation,
            'recommendation_label' => self::RECOMMENDATION_LABELS[$recommendation],
            'sanitary_status' => $sanitaryStatus,
            'has_sanitary_alert' => $sanitaryStatus === 'QUARANTINE'
                || $sanitarySpoilage > 0.0
                || $batchRecall > 0.0,
            'reconciled_collections_count' => $reconciled,
            'pending_vault_collections_count' => $pending,
            'vault_revenue_eur' => $vault,
            'loaded_product_cost_eur' => $loaded,
            'sat_replaced_parts_cost_eur' => $sat,
            'workshop_net_savings_eur' => $savings,
            'net_technical_cost_eur' => $netTechnical,
            'digital_refunds_paid_eur' => $digitalRefunds,
            'total_net_costs_eur' => $totalCosts,
            'net_operating_margin_eur' => $margin,
            'net_margin_pct' => $marginPct,
            'commercial_spoilage_eur' => $commercialSpoilage,
            'sanitary_spoilage_eur' => $sanitarySpoilage,
            'batch_recall_spoilage_eur' => $batchRecall,
            'total_spoilage_leakage_eur' => round($commercialSpoilage + $sanitarySpoilage + $batchRecall, 2),
            'cash_discrepancy_net_eur' => round((float)($cash['cash_discrepancy_net_eur'] ?? 0.0), 2),
            'cash_discrepancy_abs_eur' => round((float)($cash['cash_discrepancy_abs_eur'] ?? 0.0), 2),
            'dex_reference_sales_eur' => $dexReference,
            'dex_vs_vault_gap_eur' => $dexReference === null ? null : round($dexReference - $vault, 2),
            'dex_has_counter_reset_warning' => $dexResetWarning,
        ];
    }

    /**
     * Semáforo excluyente de cuatro estados (`D3`).
     */
    private static function classifyStatus(int $reconciledCollections, float $netMargin, ?float $netMarginPct): string
    {
        if ($reconciledCollections === 0) {
            return self::STATUS_NO_AUDIT;
        }

        if ($netMargin < 0.0) {
            return self::STATUS_DEFICIT_VAMPIRE;
        }

        if ($netMarginPct === null || $netMarginPct < self::WATCHLIST_MARGIN_THRESHOLD_PCT) {
            return self::STATUS_WATCHLIST;
        }

        return self::STATUS_PROFITABLE;
    }

    /**
     * Sugerencia determinista por causa dominante (`D3`, `QA-3`).
     */
    private static function recommendationFor(
        string $status,
        float $vault,
        float $loaded,
        float $netTechnical,
        float $commercialSpoilage,
        float $digitalRefunds
    ): string {
        if ($status !== self::STATUS_DEFICIT_VAMPIRE && $status !== self::STATUS_WATCHLIST) {
            return self::RECOMMENDATION_NONE;
        }

        $technicalDominantWithoutRevenue = $vault <= 0.0
            && $netTechnical + self::EPSILON >= $loaded
            && $netTechnical + self::EPSILON >= $digitalRefunds;

        if ($netTechnical > 0.0
            && (($vault > 0.0 && self::ratioAtLeast($netTechnical, $vault, self::TECHNICAL_COST_REVIEW_RATIO))
                || $technicalDominantWithoutRevenue)
        ) {
            return self::RECOMMENDATION_REVIEW_TECHNICAL_COSTS;
        }

        if ($loaded > 0.0
            && self::ratioAtLeast($commercialSpoilage, $loaded, self::COMMERCIAL_SPOILAGE_RATIO)
        ) {
            return self::RECOMMENDATION_ADJUST_PLANOGRAM_SPOILAGE;
        }

        if ($digitalRefunds > 0.0
            && ($vault <= 0.0 || self::ratioAtLeast($digitalRefunds, $vault, self::DIGITAL_REFUNDS_RATIO))
        ) {
            return self::RECOMMENDATION_REVIEW_PAYMENT_REFUNDS;
        }

        return self::RECOMMENDATION_EVALUATE_RELOCATION_OR_CONTRACT;
    }

    private static function ratioAtLeast(float $numerator, float $denominator, float $ratio): bool
    {
        if ($denominator <= 0.0) {
            return false;
        }

        return ($numerator / $denominator) + self::EPSILON >= $ratio;
    }

    /**
     * @param array<string, mixed> $left
     * @param array<string, mixed> $right
     */
    private static function compareMachineRows(array $left, array $right): int
    {
        $rank = self::statusRank((string)$left['profitability_status'])
            <=> self::statusRank((string)$right['profitability_status']);

        if ($rank !== 0) {
            return $rank;
        }

        $comparison = match ($left['profitability_status']) {
            self::STATUS_DEFICIT_VAMPIRE => (float)$left['net_operating_margin_eur']
                <=> (float)$right['net_operating_margin_eur'],
            self::STATUS_WATCHLIST => (
                ($left['net_margin_pct'] === null ? -INF : (float)$left['net_margin_pct'])
                <=> ($right['net_margin_pct'] === null ? -INF : (float)$right['net_margin_pct'])
            ) ?: ((float)$left['net_operating_margin_eur'] <=> (float)$right['net_operating_margin_eur']),
            self::STATUS_PROFITABLE => (float)$right['net_operating_margin_eur']
                <=> (float)$left['net_operating_margin_eur'],
            default => (float)$right['total_net_costs_eur'] <=> (float)$left['total_net_costs_eur'],
        };

        return $comparison !== 0
            ? $comparison
            : strcmp((string)$left['machine_code'], (string)$right['machine_code']);
    }

    private static function statusRank(string $status): int
    {
        return match ($status) {
            self::STATUS_DEFICIT_VAMPIRE => 0,
            self::STATUS_WATCHLIST => 1,
            self::STATUS_PROFITABLE => 2,
            default => 3,
        };
    }

    private static function counterKey(string $status): string
    {
        return match ($status) {
            self::STATUS_DEFICIT_VAMPIRE => 'vampire',
            self::STATUS_WATCHLIST => 'watchlist',
            self::STATUS_PROFITABLE => 'profitable',
            default => 'no_audit',
        };
    }

    /**
     * Campo numérico de la fila, con `0` cuando falta.
     *
     * @param array<string, mixed> $row
     */
    private static function numericField(array $row, string $field): int|float
    {
        if ($field === 'reconciled_collections_count' || $field === 'pending_vault_collections_count') {
            return (int)($row[$field] ?? 0);
        }

        return (float)($row[$field] ?? 0.0);
    }

    /**
     * @param list<array<string, mixed>> $rows
     *
     * @return array<int, array<string, mixed>>
     */
    private static function indexByMachine(array $rows): array
    {
        $indexed = [];

        foreach ($rows as $row) {
            $machineId = (int)($row['machine_id'] ?? 0);
            if ($machineId > 0) {
                $indexed[$machineId] = $row;
            }
        }

        return $indexed;
    }

    /**
     * @param array<string, mixed> $availableFilters
     *
     * @return array{
     *   zones: list<array<string, mixed>>,
     *   locations: list<array<string, mixed>>,
     *   machine_types: list<string>,
     *   profitability_statuses: list<string>
     * }
     */
    private static function normalizeAvailableFilters(array $availableFilters): array
    {
        return [
            'zones' => $availableFilters['zones'] ?? [],
            'locations' => $availableFilters['locations'] ?? [],
            'machine_types' => $availableFilters['machine_types'] ?? UnitEconomicsBiFilterDto::MACHINE_TYPES,
            'profitability_statuses' => $availableFilters['profitability_statuses']
                ?? UnitEconomicsBiFilterDto::PROFITABILITY_STATUSES,
        ];
    }
}
