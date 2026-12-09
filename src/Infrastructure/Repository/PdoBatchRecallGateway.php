<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use PDO;
use VendGuard\Core\Domain\Repository\BatchRecallGatewayInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;

/**
 * PdoBatchRecallGateway
 *
 * Puerta de enlace PDO de la retirada sanitaria (Módulo 41, RF-02–RF-06, RNF-01,
 * D3, D4, Q1–Q6, QA-1, QA-3, QA-5, QA-9, Art. II y Art. III.3).
 *
 * El doble radar se resuelve con dos ramas: carril que declara el lote
 * (`DIRECT_LIVE_SLOT`) y carril distinto con carga reciente del lote posterior al
 * último `qty_after = 0` (`MIXED_RECENT_LOAD`). Incluye máquinas activas en pausa
 * estacional o sin acceso (Q4=A). Los cerrojos usan `ORDER BY id ASC` y
 * `FOR UPDATE` (RNF-01). Las escrituras son primitivas: vaciado total de carriles
 * (Q3=A), saldo de furgoneta a cero y depuración lógica de la línea M33 (Q2=A).
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class PdoBatchRecallGateway implements BatchRecallGatewayInterface
{
    private PDO $pdo;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
    }

    public function findRadarCandidates(int $productId, string $batchCode): array
    {
        $batchCode = strtoupper(trim($batchCode));

        $coverage = "COALESCE(
            (SELECT rrdo.target_restocker_id
               FROM restock_route_daily_overrides rrdo
              WHERE rrdo.machine_id = m.id
                AND rrdo.target_restocker_id IS NOT NULL
                AND rrdo.service_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Madrid')::date
                AND rrdo.override_type = 'REASSIGNED'
                AND rrdo.status = 'ACTIVE'
              ORDER BY rrdo.id DESC LIMIT 1),
            (SELECT rza.restocker_id
               FROM restocker_zone_assignments rza
               INNER JOIN operational_zones oz ON oz.id = rza.zone_id AND oz.is_active = TRUE
              WHERE rza.zone_id = l.zone_id AND rza.removed_at IS NULL
              ORDER BY rza.id ASC LIMIT 1)
        )";

        $sql = "
            SELECT m.id AS machine_id, m.code AS machine_code, m.location_id,
                   l.name AS location_name, m.sanitary_status,
                   m.is_seasonal_pause, m.is_blocked_no_access,
                   {$coverage} AS covering_restocker_id,
                   mps.slot_code, mps.current_estimated_qty AS estimated_units,
                   'DIRECT_LIVE_SLOT' AS impact_origin
              FROM machine_planogram_slots mps
              INNER JOIN machines m ON m.id = mps.machine_id
              INNER JOIN locations l ON l.id = m.location_id
             WHERE mps.product_id = :p1
               AND mps.is_active = TRUE
               AND mps.current_batch_code = :b1
               AND mps.current_estimated_qty > 0
               AND m.is_active = TRUE
               AND m.deleted_at IS NULL

            UNION ALL

            SELECT m.id AS machine_id, m.code AS machine_code, m.location_id,
                   l.name AS location_name, m.sanitary_status,
                   m.is_seasonal_pause, m.is_blocked_no_access,
                   {$coverage} AS covering_restocker_id,
                   mps.slot_code, mps.current_estimated_qty AS estimated_units,
                   'MIXED_RECENT_LOAD' AS impact_origin
              FROM machine_planogram_slots mps
              INNER JOIN machines m ON m.id = mps.machine_id
              INNER JOIN locations l ON l.id = m.location_id
             WHERE mps.product_id = :p2
               AND mps.is_active = TRUE
               AND mps.current_estimated_qty > 0
               AND mps.current_batch_code IS DISTINCT FROM :b2
               AND m.is_active = TRUE
               AND m.deleted_at IS NULL
               AND EXISTS (
                   SELECT 1
                     FROM machine_restock_visit_items mrvi
                     INNER JOIN machine_restock_visits mrv ON mrv.id = mrvi.visit_id
                    WHERE mrvi.slot_id = mps.id
                      AND mrvi.loaded_batch_code = :b3
                      AND mrvi.qty_added > 0
                      AND mrv.machine_id = m.id
                      AND mrv.status = 'COMPLETED'
                      AND mrv.completed_at > COALESCE((
                          SELECT MAX(mrv2.completed_at)
                            FROM machine_restock_visits mrv2
                            INNER JOIN machine_restock_visit_items mrvi2
                              ON mrvi2.visit_id = mrv2.id AND mrvi2.slot_id = mps.id
                           WHERE mrv2.machine_id = m.id
                             AND mrv2.status = 'COMPLETED'
                             AND mrvi2.qty_after = 0
                      ), '-infinity'::timestamptz)
               )
             ORDER BY machine_id ASC, slot_code ASC";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([
            ':p1' => $productId,
            ':b1' => $batchCode,
            ':p2' => $productId,
            ':b2' => $batchCode,
            ':b3' => $batchCode,
        ]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return array_map(static fn (array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'machine_code' => (string)$row['machine_code'],
            'location_id' => (int)$row['location_id'],
            'location_name' => (string)$row['location_name'],
            'sanitary_status' => (string)$row['sanitary_status'],
            'is_seasonal_pause' => (bool)$row['is_seasonal_pause'],
            'is_blocked_no_access' => (bool)$row['is_blocked_no_access'],
            'covering_restocker_id' => $row['covering_restocker_id'] !== null ? (int)$row['covering_restocker_id'] : null,
            'slot_code' => (string)$row['slot_code'],
            'estimated_units' => max(0, (int)$row['estimated_units']),
            'impact_origin' => (string)$row['impact_origin'],
        ], $rows);
    }

    public function findVanStockCandidates(int $productId, string $batchCode): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT rvs.id AS van_stock_id, rvs.restocker_id, u.name AS restocker_name,
                    rvs.batch_code, rvs.quantity_available, rvs.expiration_date,
                    p.unit_cost_eur
               FROM restocker_van_product_stocks rvs
               INNER JOIN users u ON u.id = rvs.restocker_id
               INNER JOIN vending_products p ON p.id = rvs.product_id
              WHERE rvs.product_id = :product_id
                AND rvs.batch_code = :batch_code
                AND rvs.quantity_available > 0
              ORDER BY rvs.id ASC'
        );
        $stmt->execute([':product_id' => $productId, ':batch_code' => strtoupper(trim($batchCode))]);

        return array_map(static fn (array $row): array => [
            'van_stock_id' => (int)$row['van_stock_id'],
            'restocker_id' => (int)$row['restocker_id'],
            'restocker_name' => (string)$row['restocker_name'],
            'batch_code' => (string)$row['batch_code'],
            'quantity_available' => (int)$row['quantity_available'],
            'expiration_date' => $row['expiration_date'] !== null ? (string)$row['expiration_date'] : null,
            'unit_cost_eur' => (float)$row['unit_cost_eur'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function findLoadingOrderItemCandidates(int $productId, string $batchCode): array
    {
        $stmt = $this->pdo->prepare(
            "SELECT ploi.id AS item_id, ploi.order_id, ploi.product_id, ploi.batch_code,
                    ploi.requested_qty, ploi.dispatched_qty,
                    COALESCE(ploi.dispatched_qty, ploi.requested_qty) AS live_qty,
                    plo.order_code, plo.status AS order_status,
                    plo.restocker_id, u.name AS restocker_name, p.unit_cost_eur
               FROM product_loading_order_items ploi
               INNER JOIN product_loading_orders plo ON plo.id = ploi.order_id
               INNER JOIN users u ON u.id = plo.restocker_id
               INNER JOIN vending_products p ON p.id = ploi.product_id
              WHERE ploi.product_id = :product_id
                AND ploi.batch_code = :batch_code
                AND ploi.is_active = TRUE
                AND plo.status IN ('PENDING_PICKING', 'DISPATCHED')
              ORDER BY ploi.id ASC"
        );
        $stmt->execute([':product_id' => $productId, ':batch_code' => strtoupper(trim($batchCode))]);

        return array_map(static fn (array $row): array => [
            'item_id' => (int)$row['item_id'],
            'order_id' => (int)$row['order_id'],
            'product_id' => (int)$row['product_id'],
            'batch_code' => (string)$row['batch_code'],
            'requested_qty' => (int)$row['requested_qty'],
            'dispatched_qty' => $row['dispatched_qty'] !== null ? (int)$row['dispatched_qty'] : null,
            'live_qty' => (int)$row['live_qty'],
            'order_code' => (string)$row['order_code'],
            'order_status' => (string)$row['order_status'],
            'restocker_id' => (int)$row['restocker_id'],
            'restocker_name' => (string)$row['restocker_name'],
            'unit_cost_eur' => (float)$row['unit_cost_eur'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function findMachineCoverage(int $machineId): ?int
    {
        $stmt = $this->pdo->prepare(
            "SELECT COALESCE(
                (SELECT rrdo.target_restocker_id
                   FROM restock_route_daily_overrides rrdo
                  WHERE rrdo.machine_id = m.id
                    AND rrdo.service_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Madrid')::date
                    AND rrdo.override_type = 'REASSIGNED'
                    AND rrdo.status = 'ACTIVE'
                  ORDER BY rrdo.id DESC LIMIT 1),
                (SELECT rza.restocker_id
                   FROM restocker_zone_assignments rza
                   INNER JOIN operational_zones oz ON oz.id = rza.zone_id AND oz.is_active = TRUE
                  WHERE rza.zone_id = l.zone_id AND rza.removed_at IS NULL
                  ORDER BY rza.id ASC LIMIT 1)
            ) AS restocker_id
              FROM machines m
              INNER JOIN locations l ON l.id = m.location_id
             WHERE m.id = :machine_id"
        );
        $stmt->execute([':machine_id' => $machineId]);
        $value = $stmt->fetchColumn();

        return $value !== false && $value !== null ? (int)$value : null;
    }

    public function findMachineContext(int $machineId): ?array
    {
        return $this->machineContext($machineId, false);
    }

    public function lockMachine(int $machineId): ?array
    {
        return $this->machineContext($machineId, true);
    }

    public function lockMachines(array $machineIds): array
    {
        $ids = [];
        foreach ($machineIds as $machineId) {
            $id = (int)$machineId;
            if ($id > 0) {
                $ids[$id] = true;
            }
        }
        if ($ids === []) {
            return [];
        }

        $orderedIds = array_keys($ids);
        sort($orderedIds);
        $placeholders = implode(', ', array_fill(0, count($orderedIds), '?'));

        $stmt = $this->pdo->prepare(
            "SELECT m.id AS machine_id, m.code AS machine_code, m.location_id,
                    m.machine_type, l.name AS location_name, m.sanitary_status, m.is_active,
                    m.deleted_at, m.is_seasonal_pause, m.is_blocked_no_access
               FROM machines m
               INNER JOIN locations l ON l.id = m.location_id
              WHERE m.id IN ({$placeholders})
              ORDER BY m.id ASC
              FOR UPDATE OF m"
        );
        $stmt->execute($orderedIds);

        return array_map(static fn (array $row): array => [
            'machine_id' => (int)$row['machine_id'],
            'machine_code' => (string)$row['machine_code'],
            'location_id' => (int)$row['location_id'],
            'machine_type' => (string)$row['machine_type'],
            'location_name' => (string)$row['location_name'],
            'sanitary_status' => (string)$row['sanitary_status'],
            'is_active' => (bool)$row['is_active'],
            'is_deleted' => $row['deleted_at'] !== null,
            'is_seasonal_pause' => (bool)$row['is_seasonal_pause'],
            'is_blocked_no_access' => (bool)$row['is_blocked_no_access'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function lockCampaign(int $campaignId): ?array
    {
        $stmt = $this->pdo->prepare(
            'SELECT id, recall_code, product_id, batch_code, status, unit_cost_snapshot_eur
               FROM batch_recall_campaigns
              WHERE id = :id
              FOR UPDATE'
        );
        $stmt->execute([':id' => $campaignId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    public function lockVanStock(int $vanStockId): ?array
    {
        $stmt = $this->pdo->prepare(
            'SELECT id, restocker_id, product_id, batch_code, quantity_available
               FROM restocker_van_product_stocks
              WHERE id = :id
              FOR UPDATE'
        );
        $stmt->execute([':id' => $vanStockId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    public function lockLoadingOrder(int $orderId): ?array
    {
        $stmt = $this->pdo->prepare(
            'SELECT id, order_code, restocker_id, status
               FROM product_loading_orders
              WHERE id = :id
              FOR UPDATE'
        );
        $stmt->execute([':id' => $orderId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $row : null;
    }

    public function hasOpenL2SatIncident(int $machineId): bool
    {
        $stmt = $this->pdo->prepare(
            "SELECT EXISTS (
                SELECT 1 FROM incidents
                 WHERE machine_id = :machine_id
                   AND deleted_at IS NULL
                   AND status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')
                   AND (dispatch_level = 'L2_SAT' OR dispatch_level IS NULL)
            )"
        );
        $stmt->execute([':machine_id' => $machineId]);

        return (bool)$stmt->fetchColumn();
    }

    public function findPriorNonRecallQuarantineEpisodes(int $machineId): array
    {
        $stmt = $this->pdo->prepare(
            "SELECT id, record_code, quarantine_origin, incident_id, maintenance_order_id, created_at
               FROM sanitary_spoilage_records
              WHERE machine_id = :machine_id
                AND quarantine_origin <> 'BATCH_RECALL'
              ORDER BY created_at DESC, id DESC
              LIMIT 5"
        );
        $stmt->execute([':machine_id' => $machineId]);

        return array_map(static fn (array $row): array => [
            'id' => (int)$row['id'],
            'record_code' => (string)$row['record_code'],
            'quarantine_origin' => (string)$row['quarantine_origin'],
            'incident_id' => $row['incident_id'] !== null ? (int)$row['incident_id'] : null,
            'maintenance_order_id' => $row['maintenance_order_id'] !== null ? (int)$row['maintenance_order_id'] : null,
            'created_at' => (string)$row['created_at'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function setMachineSanitaryStatus(int $machineId, string $sanitaryStatus): bool
    {
        $stmt = $this->pdo->prepare(
            'UPDATE machines SET sanitary_status = :status WHERE id = :id'
        );
        $stmt->execute([':status' => strtoupper(trim($sanitaryStatus)), ':id' => $machineId]);

        return $stmt->rowCount() >= 1;
    }

    public function vacuumSlots(int $machineId, array $slotCodes): int
    {
        $codes = [];
        foreach ($slotCodes as $slotCode) {
            $code = strtoupper(trim((string)$slotCode));
            if ($code !== '') {
                $codes[$code] = true;
            }
        }
        if ($codes === []) {
            return 0;
        }

        $orderedCodes = array_keys($codes);
        sort($orderedCodes);
        $placeholders = implode(', ', array_fill(0, count($orderedCodes), '?'));
        $params = array_merge([$machineId], $orderedCodes);

        $stmt = $this->pdo->prepare(
            "UPDATE machine_planogram_slots
                SET current_estimated_qty = 0,
                    current_batch_code = NULL,
                    current_expiration_date = NULL
              WHERE machine_id = ?
                AND slot_code IN ({$placeholders})
                AND is_active = TRUE"
        );
        $stmt->execute($params);

        return $stmt->rowCount();
    }

    public function zeroVanStock(int $vanStockId): bool
    {
        $stmt = $this->pdo->prepare(
            'UPDATE restocker_van_product_stocks SET quantity_available = 0 WHERE id = :id'
        );
        $stmt->execute([':id' => $vanStockId]);

        return $stmt->rowCount() === 1;
    }

    public function countRemainingActiveOrderItems(int $orderId): int
    {
        $stmt = $this->pdo->prepare(
            'SELECT COUNT(*) FROM product_loading_order_items
              WHERE order_id = :order_id AND is_active = TRUE
                AND COALESCE(dispatched_qty, requested_qty) > 0'
        );
        $stmt->execute([':order_id' => $orderId]);

        return (int)$stmt->fetchColumn();
    }

    public function cancelLoadingOrder(int $orderId, int $userId, string $reason, string $cancelledAt): bool
    {
        $stmt = $this->pdo->prepare(
            "UPDATE product_loading_orders
                SET status = 'CANCELLED',
                    cancelled_at = :cancelled_at,
                    cancel_reason = :reason
              WHERE id = :id
                AND status IN ('PENDING_PICKING', 'DISPATCHED')"
        );
        $stmt->execute([
            ':cancelled_at' => $cancelledAt,
            ':reason' => $reason,
            ':id' => $orderId,
        ]);

        return $stmt->rowCount() === 1;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function machineContext(int $machineId, bool $forUpdate): ?array
    {
        if ($machineId <= 0) {
            return null;
        }

        $sql = 'SELECT m.id AS machine_id, m.code AS machine_code, m.location_id,
                       m.machine_type, l.name AS location_name, m.sanitary_status, m.is_active,
                       m.deleted_at, m.is_seasonal_pause, m.is_blocked_no_access
                  FROM machines m
                  INNER JOIN locations l ON l.id = m.location_id
                 WHERE m.id = :machine_id';
        if ($forUpdate) {
            $sql .= ' FOR UPDATE OF m';
        }
        $sql .= ' LIMIT 1';

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([':machine_id' => $machineId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            return null;
        }

        return [
            'machine_id' => (int)$row['machine_id'],
            'machine_code' => (string)$row['machine_code'],
            'location_id' => (int)$row['location_id'],
            'machine_type' => (string)$row['machine_type'],
            'location_name' => (string)$row['location_name'],
            'sanitary_status' => (string)$row['sanitary_status'],
            'is_active' => (bool)$row['is_active'],
            'is_deleted' => $row['deleted_at'] !== null,
            'is_seasonal_pause' => (bool)$row['is_seasonal_pause'],
            'is_blocked_no_access' => (bool)$row['is_blocked_no_access'],
        ];
    }
}
