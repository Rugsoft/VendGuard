<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use PDO;
use VendGuard\Application\DTO\UnitEconomicsBiFilterDto;
use VendGuard\Core\Domain\Repository\UnitEconomicsBiRepositoryInterface;

/**
 * PdoUnitEconomicsBiRepository
 *
 * Implementación PostgreSQL de lectura agregada de la Cuenta de Explotación y
 * Rentabilidad Real por Máquina y Sede (Módulo 42; `RNF-01`, `RNF-02`, `C1`,
 * `C2`, `Q2`, `Q3`, `Q5`, `Q6`, `QA-5`, `QA-6`, Art. II, Art. III, Art. IV).
 *
 * **Cero DDL (`RNF-01`, Art. IV).** Esta clase solo ejecuta `SELECT` sobre las
 * 61 tablas del esquema canónico. No crea, altera ni elimina nada.
 *
 * **Una consulta por fuente (`RNF-02`).** Arqueos, carga, repuestos, taller,
 * reintegros, actas sanitarias y `.dex` se agregan en sentencias independientes
 * y se cruzan después en memoria PHP por `machine_id`. Es la única forma de no
 * multiplicar filas `1:N` (una máquina con varias visitas, varios arqueos y
 * varias actas devolvería el producto cartesiano de todas ellas) y de mantener
 * la latencia acotada sobre Supavisor.
 *
 * **Ventana semiabierta (`C1`).** `>= fromAt AND < toExclusiveAt`, cada fuente
 * por su marca operativa: `collected_at` (M35), `completed_at` (M34),
 * `installed_at` (M06), `resolved_at` (M27), `paid_at` (M08), `created_at`
 * (M29/M41) y `captured_at` (M39).
 *
 * **Reglas que el SQL materializa y no se deducen de los nombres.**
 *
 *   - Solo `COMPLETED` en M34: un aborto térmico no cargó producto (Art. II).
 *   - Solo `REFURBISHED_RESTORED` en M27, filtrado por `resolved_at`.
 *   - Solo `PAID_DIGITAL` vivo en M08, con `paid_at` no nulo y
 *     `COALESCE(paid_amount, 0.00)` (`QA-6`).
 *   - `BATCH_RECALL` separado del resto de orígenes de cuarentena (`QA-3`).
 *   - `.dex` elegible: `ACTIVE`, `delta_sales_eur` no nulo y
 *     `out_of_order_sync = FALSE`; `BOOL_OR(counter_reset_detected)` (`Q5`).
 *
 * **Bajas lógicas (`C2`, Art. III).** Ningún agregado filtra `is_active` ni
 * `deleted_at` de máquinas, sedes o zonas: el estado se publica para que la UI
 * muestre la insignia *«Baja»*. El filtro territorial se resuelve por la sede
 * real de la máquina (`locations.zone_id` / `locations.id`), nunca por una
 * copia en el hecho.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
final class PdoUnitEconomicsBiRepository implements UnitEconomicsBiRepositoryInterface
{
    public function __construct(private readonly PDO $pdo)
    {
    }

    /**
     * {@inheritDoc}
     */
    public function fetchMachineCatalog(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [];
        $activity = $this->activitySql('m.id', $this->fromStamp($filter), $this->toStamp($filter), $params);
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);

        $sql = "
            SELECT m.id AS machine_id,
                   m.code AS machine_code,
                   m.machine_type AS machine_type,
                   m.model AS model,
                   l.id AS location_id,
                   l.name AS location_name,
                   (l.is_active AND l.deleted_at IS NULL) AS location_is_active,
                   l.zone_id AS zone_id,
                   z.name AS zone_name,
                   COALESCE(z.is_active, TRUE) AS zone_is_active,
                   (m.is_active AND m.deleted_at IS NULL) AS is_active,
                   m.is_seasonal_pause AS is_seasonal_pause,
                   m.sanitary_status AS sanitary_status
              FROM machines m
              JOIN locations l ON l.id = m.location_id
              LEFT JOIN operational_zones z ON z.id = l.zone_id
             WHERE {$activity}{$where}
             ORDER BY m.code ASC
        ";

        return array_map(static fn(array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'machine_code' => (string)$row['machine_code'],
            'machine_type' => (string)$row['machine_type'],
            'model' => (string)$row['model'],
            'location_id' => $row['location_id'] === null ? null : (int)$row['location_id'],
            'location_name' => $row['location_name'] === null ? null : (string)$row['location_name'],
            'location_is_active' => self::toBool($row['location_is_active']),
            'zone_id' => $row['zone_id'] === null ? null : (int)$row['zone_id'],
            'zone_name' => $row['zone_name'] === null ? null : (string)$row['zone_name'],
            'zone_is_active' => self::toBool($row['zone_is_active']),
            'is_active' => self::toBool($row['is_active']),
            'is_seasonal_pause' => self::toBool($row['is_seasonal_pause']),
            'sanitary_status' => $row['sanitary_status'] === null ? null : (string)$row['sanitary_status'],
        ], $this->fetchAll($sql, $params));
    }

    /**
     * {@inheritDoc}
     */
    public function fetchCashCollectionsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [$this->fromStamp($filter), $this->toStamp($filter)];
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);

        $sql = "
            SELECT mcc.machine_id,
                   COALESCE(SUM(mcc.vault_counted_eur) FILTER (
                       WHERE mcc.status IN ('RECONCILED_OK', 'DISCREPANCY_FLAGGED')
                   ), 0) AS vault_revenue_eur,
                   COUNT(*) FILTER (
                       WHERE mcc.status IN ('RECONCILED_OK', 'DISCREPANCY_FLAGGED')
                   ) AS reconciled_collections_count,
                   COUNT(*) FILTER (
                       WHERE mcc.status IN ('SEALED_IN_ROUTE', 'DELIVERED_TO_VAULT')
                   ) AS pending_vault_collections_count,
                   COALESCE(SUM(COALESCE(mcc.discrepancy_eur, 0.00)) FILTER (
                       WHERE mcc.status IN ('RECONCILED_OK', 'DISCREPANCY_FLAGGED')
                   ), 0) AS cash_discrepancy_net_eur,
                   COALESCE(SUM(ABS(COALESCE(mcc.discrepancy_eur, 0.00))) FILTER (
                       WHERE mcc.status IN ('RECONCILED_OK', 'DISCREPANCY_FLAGGED')
                   ), 0) AS cash_discrepancy_abs_eur
              FROM machine_cash_collections mcc
              JOIN machines m ON m.id = mcc.machine_id
              JOIN locations l ON l.id = m.location_id
             WHERE mcc.collected_at >= ? AND mcc.collected_at < ?{$where}
             GROUP BY mcc.machine_id
             ORDER BY mcc.machine_id ASC
        ";

        return array_map(static fn(array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'vault_revenue_eur' => round((float)$row['vault_revenue_eur'], 2),
            'reconciled_collections_count' => (int)$row['reconciled_collections_count'],
            'pending_vault_collections_count' => (int)$row['pending_vault_collections_count'],
            'cash_discrepancy_net_eur' => round((float)$row['cash_discrepancy_net_eur'], 2),
            'cash_discrepancy_abs_eur' => round((float)$row['cash_discrepancy_abs_eur'], 2),
        ], $this->fetchAll($sql, $params));
    }

    /**
     * {@inheritDoc}
     */
    public function fetchRestockProductCostsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [$this->fromStamp($filter), $this->toStamp($filter)];
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);

        $sql = "
            SELECT mrv.machine_id,
                   COALESCE(SUM(mvi.qty_added * mvi.unit_cost_snapshot_eur), 0) AS loaded_product_cost_eur,
                   COALESCE(SUM(mvi.commercial_spoilage_loss_eur), 0) AS commercial_spoilage_eur
              FROM machine_restock_visit_items mvi
              JOIN machine_restock_visits mrv ON mrv.id = mvi.visit_id
              JOIN machines m ON m.id = mrv.machine_id
              JOIN locations l ON l.id = m.location_id
             WHERE mrv.status = 'COMPLETED'
               AND mrv.completed_at >= ? AND mrv.completed_at < ?{$where}
             GROUP BY mrv.machine_id
             ORDER BY mrv.machine_id ASC
        ";

        return array_map(static fn(array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'loaded_product_cost_eur' => round((float)$row['loaded_product_cost_eur'], 2),
            'commercial_spoilage_eur' => round((float)$row['commercial_spoilage_eur'], 2),
        ], $this->fetchAll($sql, $params));
    }

    /**
     * {@inheritDoc}
     */
    public function fetchReplacedPartsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [$this->fromStamp($filter), $this->toStamp($filter)];
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);

        $sql = "
            SELECT irp.machine_id,
                   COALESCE(SUM(irp.total_cost_snapshot), 0) AS sat_replaced_parts_cost_eur
              FROM incident_replaced_parts irp
              JOIN machines m ON m.id = irp.machine_id
              JOIN locations l ON l.id = m.location_id
             WHERE irp.installed_at >= ? AND irp.installed_at < ?{$where}
             GROUP BY irp.machine_id
             ORDER BY irp.machine_id ASC
        ";

        return array_map(static fn(array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'sat_replaced_parts_cost_eur' => round((float)$row['sat_replaced_parts_cost_eur'], 2),
        ], $this->fetchAll($sql, $params));
    }

    /**
     * {@inheritDoc}
     */
    public function fetchWorkshopSavingsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [$this->fromStamp($filter), $this->toStamp($filter)];
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);

        $sql = "
            SELECT wri.machine_id,
                   COALESCE(SUM(wri.net_savings_eur), 0) AS workshop_net_savings_eur
              FROM workshop_repair_items wri
              JOIN machines m ON m.id = wri.machine_id
              JOIN locations l ON l.id = m.location_id
             WHERE wri.status = 'REFURBISHED_RESTORED'
               AND wri.resolved_at >= ? AND wri.resolved_at < ?{$where}
             GROUP BY wri.machine_id
             ORDER BY wri.machine_id ASC
        ";

        return array_map(static fn(array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'workshop_net_savings_eur' => round((float)$row['workshop_net_savings_eur'], 2),
        ], $this->fetchAll($sql, $params));
    }

    /**
     * {@inheritDoc}
     */
    public function fetchDigitalRefundsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [$this->fromStamp($filter), $this->toStamp($filter)];
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);

        $sql = "
            SELECT rr.machine_id,
                   COALESCE(SUM(COALESCE(rr.paid_amount, 0.00)), 0) AS digital_refunds_paid_eur
              FROM refund_requests rr
              JOIN machines m ON m.id = rr.machine_id
              JOIN locations l ON l.id = m.location_id
             WHERE rr.status = 'PAID_DIGITAL'
               AND rr.paid_at IS NOT NULL
               AND rr.paid_at >= ? AND rr.paid_at < ?
               AND rr.is_active = TRUE
               AND rr.deleted_at IS NULL{$where}
             GROUP BY rr.machine_id
             ORDER BY rr.machine_id ASC
        ";

        return array_map(static fn(array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'digital_refunds_paid_eur' => round((float)$row['digital_refunds_paid_eur'], 2),
        ], $this->fetchAll($sql, $params));
    }

    /**
     * {@inheritDoc}
     */
    public function fetchSanitarySpoilageByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [$this->fromStamp($filter), $this->toStamp($filter)];
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);

        $sql = "
            SELECT ssr.machine_id,
                   COALESCE(SUM(ssr.estimated_merchandise_loss_eur) FILTER (
                       WHERE ssr.quarantine_origin <> 'BATCH_RECALL'
                   ), 0) AS sanitary_spoilage_eur,
                   COALESCE(SUM(ssr.estimated_merchandise_loss_eur) FILTER (
                       WHERE ssr.quarantine_origin = 'BATCH_RECALL'
                   ), 0) AS batch_recall_spoilage_eur
              FROM sanitary_spoilage_records ssr
              JOIN machines m ON m.id = ssr.machine_id
              JOIN locations l ON l.id = m.location_id
             WHERE ssr.created_at >= ? AND ssr.created_at < ?{$where}
             GROUP BY ssr.machine_id
             ORDER BY ssr.machine_id ASC
        ";

        return array_map(static fn(array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'sanitary_spoilage_eur' => round((float)$row['sanitary_spoilage_eur'], 2),
            'batch_recall_spoilage_eur' => round((float)$row['batch_recall_spoilage_eur'], 2),
        ], $this->fetchAll($sql, $params));
    }

    /**
     * {@inheritDoc}
     */
    public function fetchDexReferenceSalesByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [$this->fromStamp($filter), $this->toStamp($filter)];
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);

        $sql = "
            SELECT mda.machine_id,
                   ROUND(SUM(mda.delta_sales_eur), 2) AS dex_reference_sales_eur,
                   BOOL_OR(mda.counter_reset_detected) AS dex_has_counter_reset_warning
              FROM machine_dex_audits mda
              JOIN machines m ON m.id = mda.machine_id
              JOIN locations l ON l.id = m.location_id
             WHERE mda.status = 'ACTIVE'
               AND mda.delta_sales_eur IS NOT NULL
               AND mda.out_of_order_sync = FALSE
               AND mda.captured_at >= ? AND mda.captured_at < ?{$where}
             GROUP BY mda.machine_id
             ORDER BY mda.machine_id ASC
        ";

        return array_map(static fn(array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'dex_reference_sales_eur' => round((float)$row['dex_reference_sales_eur'], 2),
            'dex_has_counter_reset_warning' => self::toBool($row['dex_has_counter_reset_warning']),
        ], $this->fetchAll($sql, $params));
    }

    /**
     * {@inheritDoc}
     */
    public function countTerritorialSilentActiveMachines(UnitEconomicsBiFilterDto $filter): int
    {
        $params = [];
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);
        $activity = $this->activitySql('m.id', $this->fromStamp($filter), $this->toStamp($filter), $params);

        $sql = "
            SELECT COUNT(*) AS silent_machines
              FROM machines m
              JOIN locations l ON l.id = m.location_id
             WHERE m.is_active = TRUE
               AND m.deleted_at IS NULL
               AND m.is_seasonal_pause = FALSE{$where}
               AND NOT {$activity}
        ";

        $value = $this->fetchValue($sql, $params);

        return (int)$value;
    }

    /**
     * {@inheritDoc}
     */
    public function countTerritorialQuarantinedMachinesWithoutActivity(UnitEconomicsBiFilterDto $filter): int
    {
        $params = [];
        $conditions = $this->scopeConditions('l', 'm', $filter, $params);
        $where = $conditions === [] ? '' : ' AND ' . implode(' AND ', $conditions);
        $activity = $this->activitySql('m.id', $this->fromStamp($filter), $this->toStamp($filter), $params);

        $sql = "
            SELECT COUNT(*) AS quarantined_silent_machines
              FROM machines m
              JOIN locations l ON l.id = m.location_id
             WHERE m.is_active = TRUE
               AND m.deleted_at IS NULL
               AND m.sanitary_status = 'QUARANTINE'{$where}
               AND NOT {$activity}
        ";

        return (int)$this->fetchValue($sql, $params);
    }

    /**
     * {@inheritDoc}
     */
    public function fetchAvailableFilters(UnitEconomicsBiFilterDto $filter): array
    {
        return [
            'zones' => $this->fetchAvailableZones($filter),
            'locations' => $this->fetchAvailableLocations($filter),
            'machine_types' => UnitEconomicsBiFilterDto::MACHINE_TYPES,
            'profitability_statuses' => UnitEconomicsBiFilterDto::PROFITABILITY_STATUSES,
        ];
    }

    /**
     * Zonas activas, inactivas con actividad y la seleccionada (`QA-6`).
     *
     * @return list<array{id: int, code: string, name: string, is_active: bool}>
     */
    private function fetchAvailableZones(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [$filter->zoneId()];
        $activity = $this->activitySql('am.id', $this->fromStamp($filter), $this->toStamp($filter), $params);

        $sql = "
            SELECT z.id, z.code, z.name, z.is_active
              FROM operational_zones z
             WHERE z.is_active = TRUE
                OR z.id = ?
                OR EXISTS (
                    SELECT 1
                      FROM locations al
                      JOIN machines am ON am.location_id = al.id
                     WHERE al.zone_id = z.id
                       AND {$activity}
                )
             ORDER BY z.code ASC
        ";

        return array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'code' => (string)$row['code'],
            'name' => (string)$row['name'],
            'is_active' => self::toBool($row['is_active']),
        ], $this->fetchAll($sql, $params));
    }

    /**
     * Sedes activas, inactivas con actividad y la seleccionada (`QA-6`).
     *
     * @return list<array{id: int, site_code: string, name: string, zone_id: int|null, is_active: bool}>
     */
    private function fetchAvailableLocations(UnitEconomicsBiFilterDto $filter): array
    {
        $params = [$filter->locationId()];
        $activity = $this->activitySql('am.id', $this->fromStamp($filter), $this->toStamp($filter), $params);

        $sql = "
            SELECT l.id, l.site_code, l.name, l.zone_id,
                   (l.is_active AND l.deleted_at IS NULL) AS is_active
              FROM locations l
             WHERE (l.is_active AND l.deleted_at IS NULL)
                OR l.id = ?
                OR EXISTS (
                    SELECT 1
                      FROM machines am
                     WHERE am.location_id = l.id
                       AND {$activity}
                )
             ORDER BY l.site_code ASC
        ";

        return array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'site_code' => (string)$row['site_code'],
            'name' => (string)$row['name'],
            'zone_id' => $row['zone_id'] === null ? null : (int)$row['zone_id'],
            'is_active' => self::toBool($row['is_active']),
        ], $this->fetchAll($sql, $params));
    }

    /**
     * Predicado de actividad de una máquina en la ventana, sobre las 7 fuentes.
     *
     * Los parámetros se añaden en el orden exacto en que aparecen en el SQL.
     *
     * @param list<mixed> $params
     */
    private function activitySql(string $machineColumn, string $from, string $to, array &$params): string
    {
        $fragments = [];

        $sources = [
            // M35: cualquier bolsa, cerrada o pendiente, es actividad operativa.
            "EXISTS (SELECT 1 FROM machine_cash_collections ac
                      WHERE ac.machine_id = {$machineColumn}
                        AND ac.collected_at >= ? AND ac.collected_at < ?)",
            // M34: solo la visita completada cargó producto (Art. II).
            "EXISTS (SELECT 1 FROM machine_restock_visits av
                      WHERE av.machine_id = {$machineColumn}
                        AND av.status = 'COMPLETED'
                        AND av.completed_at >= ? AND av.completed_at < ?)",
            "EXISTS (SELECT 1 FROM incident_replaced_parts aip
                      WHERE aip.machine_id = {$machineColumn}
                        AND aip.installed_at >= ? AND aip.installed_at < ?)",
            "EXISTS (SELECT 1 FROM workshop_repair_items awri
                      WHERE awri.machine_id = {$machineColumn}
                        AND awri.status = 'REFURBISHED_RESTORED'
                        AND awri.resolved_at >= ? AND awri.resolved_at < ?)",
            "EXISTS (SELECT 1 FROM refund_requests arr
                      WHERE arr.machine_id = {$machineColumn}
                        AND arr.status = 'PAID_DIGITAL'
                        AND arr.paid_at IS NOT NULL
                        AND arr.paid_at >= ? AND arr.paid_at < ?
                        AND arr.is_active = TRUE
                        AND arr.deleted_at IS NULL)",
            "EXISTS (SELECT 1 FROM sanitary_spoilage_records assr
                      WHERE assr.machine_id = {$machineColumn}
                        AND assr.created_at >= ? AND assr.created_at < ?)",
            "EXISTS (SELECT 1 FROM machine_dex_audits amda
                      WHERE amda.machine_id = {$machineColumn}
                        AND amda.status = 'ACTIVE'
                        AND amda.delta_sales_eur IS NOT NULL
                        AND amda.out_of_order_sync = FALSE
                        AND amda.captured_at >= ? AND amda.captured_at < ?)",
        ];

        foreach ($sources as $source) {
            $fragments[] = $source;
            $params[] = $from;
            $params[] = $to;
        }

        return '(' . implode(' OR ', $fragments) . ')';
    }

    /**
     * Condiciones territoriales compartidas y sus parámetros.
     *
     * El filtro de zona excluye las sedes sin demarcación; la consulta general
     * sí las incluye (`Sin zona`, `C2`).
     *
     * @param list<mixed> $params Se amplía en el orden en que se añaden las condiciones.
     *
     * @return list<string>
     */
    private function scopeConditions(
        string $locationAlias,
        string $machineAlias,
        UnitEconomicsBiFilterDto $filter,
        array &$params
    ): array {
        $conditions = [];

        if ($filter->zoneId() !== null) {
            $conditions[] = $locationAlias . '.zone_id = ?';
            $params[] = $filter->zoneId();
        }

        if ($filter->locationId() !== null) {
            $conditions[] = $locationAlias . '.id = ?';
            $params[] = $filter->locationId();
        }

        if ($filter->machineType() !== null) {
            $conditions[] = $machineAlias . '.machine_type = ?';
            $params[] = $filter->machineType();
        }

        return $conditions;
    }

    private function fromStamp(UnitEconomicsBiFilterDto $filter): string
    {
        return $filter->fromAt()->format('Y-m-d H:i:sP');
    }

    private function toStamp(UnitEconomicsBiFilterDto $filter): string
    {
        return $filter->toExclusiveAt()->format('Y-m-d H:i:sP');
    }

    /**
     * @param list<mixed> $params
     *
     * @return list<array<string, mixed>>
     */
    private function fetchAll(string $sql, array $params): array
    {
        $statement = $this->pdo->prepare($sql);
        $statement->execute($params);
        $rows = $statement->fetchAll(PDO::FETCH_ASSOC);
        $statement->closeCursor();

        return $rows === false ? [] : $rows;
    }

    /**
     * @param list<mixed> $params
     */
    private function fetchValue(string $sql, array $params): mixed
    {
        $statement = $this->pdo->prepare($sql);
        $statement->execute($params);
        $value = $statement->fetchColumn();
        $statement->closeCursor();

        return $value;
    }

    private static function toBool(mixed $value): bool
    {
        return $value === true || $value === 't' || $value === 'true' || $value === 1 || $value === '1';
    }
}
