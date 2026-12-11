<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use InvalidArgumentException;
use PDO;
use VendGuard\Core\Domain\Enum\UsageWearItemOutcome;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Model\PreventiveOrderWearItem;
use VendGuard\Core\Domain\Repository\PreventiveOrderRepositoryInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;

/**
 * PdoUsageWearGateway
 *
 * Puerta de enlace PDO del mantenimiento por desgaste (Módulo 40, RNF-01, D3,
 * Q3–Q5, QA-1, QA-4, QA-5, Art. II.2 y Art. III.3).
 *
 * `lockMachine()` es el cerrojo de la transacción corta: `SELECT ... FOR UPDATE
 * OF m` sobre `machines`, sin llamadas externas. Con la fila bloqueada, dos
 * ingestas simultáneas no pueden anclar el mismo predecesor ni anexar dos veces
 * el mismo componente.
 *
 * Las consultas de perímetro y hechos ajenos no deciden: devuelven la cobertura
 * vigente del Reponedor/Técnico, la avería térmica abierta, el stock M18 y el
 * estado del `.dex`/visita. Las escrituras de orden excluyen explícitamente los
 * tres tipos sanitarios para que `USAGE_WEAR` no contamine el ciclo M05.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class PdoUsageWearGateway implements UsageWearGatewayInterface
{
    private PDO $pdo;

    private PreventiveOrderRepositoryInterface $orderRepository;

    public function __construct(?PDO $pdo = null, ?PreventiveOrderRepositoryInterface $orderRepository = null)
    {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
        $this->orderRepository = $orderRepository ?? new PdoPreventiveOrderRepository($this->pdo);
    }

    public function lockMachine(int $machineId): ?array
    {
        return $this->machineContext($machineId, true);
    }

    public function findActorPerimeter(int $userId, int $machineId): ?array
    {
        if ($userId <= 0 || $machineId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            "SELECT
                u.id AS actor_id,
                u.name AS actor_name,
                u.role AS actor_role,
                u.is_active AS actor_is_active,
                m.id AS machine_id,
                m.code AS machine_code,
                m.location_id,
                l.zone_id,
                (
                    EXISTS (
                        SELECT 1
                        FROM restocker_zone_assignments rza
                        INNER JOIN operational_zones oz ON oz.id = rza.zone_id
                        WHERE rza.restocker_id = u.id
                          AND rza.zone_id = l.zone_id
                          AND rza.removed_at IS NULL
                          AND oz.is_active = TRUE
                    )
                    OR EXISTS (
                        SELECT 1
                        FROM restock_route_daily_overrides rrdo
                        WHERE rrdo.machine_id = m.id
                          AND rrdo.target_restocker_id = u.id
                          AND rrdo.service_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Madrid')::date
                          AND rrdo.override_type = 'REASSIGNED'
                          AND rrdo.status = 'ACTIVE'
                    )
                ) AS is_covered_restocker,
                (
                    EXISTS (
                        SELECT 1
                        FROM technician_zone_assignments tza
                        INNER JOIN operational_zones oz2 ON oz2.id = tza.zone_id
                        WHERE tza.technician_id = u.id
                          AND tza.zone_id = l.zone_id
                          AND tza.removed_at IS NULL
                          AND oz2.is_active = TRUE
                    )
                    OR EXISTS (
                        SELECT 1
                        FROM incidents i2
                        WHERE i2.machine_id = m.id
                          AND i2.assigned_technician_id = u.id
                          AND i2.deleted_at IS NULL
                          AND i2.status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')
                    )
                ) AS is_covered_technician,
                EXISTS (
                    SELECT 1
                    FROM incidents i
                    WHERE i.machine_id = m.id
                      AND i.deleted_at IS NULL
                      AND i.status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')
                      AND i.category = 'TEMPERATURE_COLD'
                ) AS has_open_thermal_breakdown
            FROM users u
            INNER JOIN machines m ON m.id = :machine_id
            INNER JOIN locations l ON l.id = m.location_id
            WHERE u.id = :user_id
            LIMIT 1"
        );
        $stmt->execute([':machine_id' => $machineId, ':user_id' => $userId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            return null;
        }

        return [
            'actor_id' => (int)$row['actor_id'],
            'actor_name' => (string)$row['actor_name'],
            'actor_role' => (string)$row['actor_role'],
            'actor_is_active' => (bool)$row['actor_is_active'],
            'machine_id' => (int)$row['machine_id'],
            'machine_code' => (string)$row['machine_code'],
            'location_id' => (int)$row['location_id'],
            'zone_id' => $row['zone_id'] !== null ? (int)$row['zone_id'] : null,
            'is_covered_restocker' => (bool)$row['is_covered_restocker'],
            'is_covered_technician' => (bool)$row['is_covered_technician'],
            'has_open_thermal_breakdown' => (bool)$row['has_open_thermal_breakdown'],
        ];
    }

    public function findDexAuditState(int $dexAuditId): ?array
    {
        if ($dexAuditId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            'SELECT id, machine_id, status, captured_at, va1_total_vend_units,
                    va1_reset_vend_units, restock_visit_id, cash_collection_id, incident_id
               FROM machine_dex_audits
              WHERE id = :id
              LIMIT 1'
        );
        $stmt->execute([':id' => $dexAuditId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            return null;
        }

        return [
            'id' => (int)$row['id'],
            'machine_id' => (int)$row['machine_id'],
            'status' => (string)$row['status'],
            'is_voided' => (string)$row['status'] === 'VOIDED',
            'captured_at' => $row['captured_at'] !== null ? (string)$row['captured_at'] : null,
            'total_vend_units' => $row['va1_total_vend_units'] !== null ? (int)$row['va1_total_vend_units'] : null,
            'va1_reset_vend_units' => $row['va1_reset_vend_units'] !== null
                ? (int)$row['va1_reset_vend_units']
                : null,
            'restock_visit_id' => $row['restock_visit_id'] !== null ? (int)$row['restock_visit_id'] : null,
            'cash_collection_id' => $row['cash_collection_id'] !== null ? (int)$row['cash_collection_id'] : null,
            'incident_id' => $row['incident_id'] !== null ? (int)$row['incident_id'] : null,
        ];
    }

    public function findRestockVisitState(int $restockVisitId): ?array
    {
        if ($restockVisitId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            'SELECT id, machine_id, restocker_id, status, completed_at
               FROM machine_restock_visits
              WHERE id = :id
              LIMIT 1'
        );
        $stmt->execute([':id' => $restockVisitId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            return null;
        }

        return [
            'id' => (int)$row['id'],
            'machine_id' => (int)$row['machine_id'],
            'restocker_id' => (int)$row['restocker_id'],
            'status' => (string)$row['status'],
            'completed_at' => $row['completed_at'] !== null ? (string)$row['completed_at'] : null,
        ];
    }

    public function lockReadingLinkTargets(
        int $machineId,
        ?int $restockVisitId,
        ?int $cashCollectionId,
        ?int $incidentId
    ): array {
        $targets = [
            'restock_visit' => null,
            'cash_collection' => null,
            'incident' => null,
        ];

        if ($machineId <= 0) {
            return $targets;
        }

        if ($restockVisitId !== null && $restockVisitId > 0) {
            $stmt = $this->pdo->prepare(
                'SELECT id, machine_id, restocker_id, status, completed_at
                   FROM machine_restock_visits
                  WHERE id = :visit_id AND machine_id = :machine_id
                  FOR UPDATE'
            );
            $stmt->bindValue(':visit_id', $restockVisitId, PDO::PARAM_INT);
            $stmt->bindValue(':machine_id', $machineId, PDO::PARAM_INT);
            $stmt->execute();
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if (is_array($row)) {
                $targets['restock_visit'] = [
                    'id' => (int)$row['id'],
                    'machine_id' => (int)$row['machine_id'],
                    'restocker_id' => (int)$row['restocker_id'],
                    'status' => (string)$row['status'],
                    'completed_at' => $row['completed_at'] !== null ? (string)$row['completed_at'] : null,
                ];
            }
        }

        if ($cashCollectionId !== null && $cashCollectionId > 0) {
            $stmt = $this->pdo->prepare(
                'SELECT id, machine_id, restocker_id, status, collected_at
                   FROM machine_cash_collections
                  WHERE id = :collection_id AND machine_id = :machine_id
                  FOR UPDATE'
            );
            $stmt->bindValue(':collection_id', $cashCollectionId, PDO::PARAM_INT);
            $stmt->bindValue(':machine_id', $machineId, PDO::PARAM_INT);
            $stmt->execute();
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if (is_array($row)) {
                $targets['cash_collection'] = [
                    'id' => (int)$row['id'],
                    'machine_id' => (int)$row['machine_id'],
                    'restocker_id' => (int)$row['restocker_id'],
                    'status' => (string)$row['status'],
                    'collected_at' => (string)$row['collected_at'],
                ];
            }
        }

        if ($incidentId !== null && $incidentId > 0) {
            $stmt = $this->pdo->prepare(
                'SELECT id, machine_id, assigned_technician_id, category, status
                   FROM incidents
                  WHERE id = :incident_id AND machine_id = :machine_id AND deleted_at IS NULL
                  FOR UPDATE'
            );
            $stmt->bindValue(':incident_id', $incidentId, PDO::PARAM_INT);
            $stmt->bindValue(':machine_id', $machineId, PDO::PARAM_INT);
            $stmt->execute();
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if (is_array($row)) {
                $targets['incident'] = [
                    'id' => (int)$row['id'],
                    'machine_id' => (int)$row['machine_id'],
                    'assigned_technician_id' => $row['assigned_technician_id'] !== null
                        ? (int)$row['assigned_technician_id']
                        : null,
                    'category' => (string)$row['category'],
                    'status' => (string)$row['status'],
                ];
            }
        }

        return $targets;
    }

    public function findVanStockQuantity(int $technicianId, int $sparePartId): ?int
    {
        if ($technicianId <= 0 || $sparePartId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            'SELECT quantity_available
               FROM technician_van_stocks
              WHERE technician_id = :technician_id
                AND spare_part_id = :spare_part_id
              LIMIT 1'
        );
        $stmt->execute([':technician_id' => $technicianId, ':spare_part_id' => $sparePartId]);
        $quantity = $stmt->fetchColumn();

        return $quantity === false ? null : (int)$quantity;
    }

    public function findActiveSparePart(int $sparePartId): ?array
    {
        if ($sparePartId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            'SELECT id, part_code, name, category, reference_cost
               FROM spare_parts
              WHERE id = :id
                AND is_active = TRUE
                AND deleted_at IS NULL
              LIMIT 1'
        );
        $stmt->execute([':id' => $sparePartId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            return null;
        }

        return [
            'id' => (int)$row['id'],
            'part_code' => (string)$row['part_code'],
            'name' => (string)$row['name'],
            'category' => (string)$row['category'],
            'reference_cost' => (float)$row['reference_cost'],
        ];
    }

    public function findActiveMachineIdsByModelKey(string $machineModelKey): array
    {
        $key = MachineWearComponentRule::normalizeModelKey($machineModelKey);
        if ($key === '') {
            return [];
        }

        $stmt = $this->pdo->query(
            'SELECT id, model
               FROM machines
              WHERE is_active = TRUE
                AND deleted_at IS NULL
              ORDER BY id ASC'
        );

        $ids = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            if (MachineWearComponentRule::normalizeModelKey((string)$row['model']) === $key) {
                $ids[] = (int)$row['id'];
            }
        }

        return $ids;
    }

    public function hasPreviousCompletedRestockVisit(int $restockVisitId): bool
    {
        if ($restockVisitId <= 0) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "SELECT 1
               FROM machine_restock_visits current_visit
              WHERE current_visit.id = :id
                AND EXISTS (
                    SELECT 1
                      FROM machine_restock_visits previous_visit
                     WHERE previous_visit.machine_id = current_visit.machine_id
                       AND previous_visit.status = 'COMPLETED'
                       AND previous_visit.id <> current_visit.id
                       AND (
                           previous_visit.completed_at < current_visit.completed_at
                           OR (previous_visit.completed_at = current_visit.completed_at
                               AND previous_visit.id < current_visit.id)
                       )
                )
              LIMIT 1"
        );
        $stmt->execute([':id' => $restockVisitId]);

        return $stmt->fetchColumn() !== false;
    }

    public function findPreviousCompletedRestockVisitItems(int $restockVisitId): ?array
    {
        if ($restockVisitId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            "SELECT previous_visit.id
               FROM machine_restock_visits current_visit
               JOIN machine_restock_visits previous_visit
                 ON previous_visit.machine_id = current_visit.machine_id
                AND previous_visit.status = 'COMPLETED'
                AND previous_visit.id <> current_visit.id
                AND (
                    previous_visit.completed_at < current_visit.completed_at
                    OR (previous_visit.completed_at = current_visit.completed_at
                        AND previous_visit.id < current_visit.id)
                )
              WHERE current_visit.id = :id
              ORDER BY previous_visit.completed_at DESC, previous_visit.id DESC
              LIMIT 1"
        );
        $stmt->execute([':id' => $restockVisitId]);
        $previousId = $stmt->fetchColumn();
        if ($previousId === false) {
            return null;
        }

        $itemsStmt = $this->pdo->prepare(
            "SELECT i.product_id, i.slot_code, i.qty_after, p.unit_type::text AS unit_type
               FROM machine_restock_visit_items i
               JOIN vending_products p ON p.id = i.product_id
              WHERE i.visit_id = :visit_id
              ORDER BY i.id ASC"
        );
        $itemsStmt->execute([':visit_id' => (int)$previousId]);

        $items = [];
        foreach ($itemsStmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $slotCode = trim((string)($row['slot_code'] ?? ''));
            $items[] = [
                'product_id' => (int)$row['product_id'],
                'slot_code' => $slotCode !== '' ? $slotCode : null,
                'qty_after' => (int)$row['qty_after'],
                'unit_type' => (string)$row['unit_type'],
            ];
        }

        return ['visit_id' => (int)$previousId, 'items' => $items];
    }

    public function findRecallEmptiedSlotCodesBetweenVisits(int $previousVisitId, int $currentVisitId): array
    {
        if ($previousVisitId <= 0 || $currentVisitId <= 0) {
            return [];
        }

        $stmt = $this->pdo->prepare(
            "SELECT DISTINCT UPPER(TRIM(slot_code)) AS slot_code
               FROM batch_recall_machine_targets mt
               JOIN machine_restock_visits previous_visit ON previous_visit.id = :previous_id
               JOIN machine_restock_visits current_visit ON current_visit.id = :current_id
              CROSS JOIN LATERAL jsonb_array_elements_text(mt.detected_slot_codes_json) AS slot_code
              WHERE mt.machine_id = previous_visit.machine_id
                AND current_visit.machine_id = previous_visit.machine_id
                AND mt.status = 'RESOLVED'
                AND mt.resolved_at > previous_visit.completed_at
                AND mt.resolved_at <= current_visit.completed_at
              ORDER BY slot_code ASC"
        );
        $stmt->execute([
            ':previous_id' => $previousVisitId,
            ':current_id' => $currentVisitId,
        ]);

        return array_values(array_filter(array_map(
            static fn (mixed $value): string => trim((string)$value),
            $stmt->fetchAll(PDO::FETCH_COLUMN)
        )));
    }

    public function hasManualUsageReadingForRestockVisit(int $restockVisitId): bool
    {
        if ($restockVisitId <= 0) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "SELECT 1
               FROM machine_usage_readings
              WHERE restock_visit_id = :visit_id
                AND status = 'ACTIVE'
                AND out_of_order = FALSE
                AND source IN ('MANUAL_RESTOCKER', 'MANUAL_TECHNICIAN', 'MANUAL_COORDINATOR')
              LIMIT 1"
        );
        $stmt->execute([':visit_id' => $restockVisitId]);

        return $stmt->fetchColumn() !== false;
    }

    public function hasExactUsageReadingForRestockVisit(int $restockVisitId): bool
    {
        if ($restockVisitId <= 0) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "SELECT 1
               FROM machine_usage_readings r
               JOIN machine_restock_visits v ON v.id = :visit_id
              WHERE r.machine_id = v.machine_id
                AND r.status = 'ACTIVE'
                AND r.out_of_order = FALSE
                AND r.source IN ('DEX_AUDIT', 'MANUAL_RESTOCKER', 'MANUAL_TECHNICIAN', 'MANUAL_COORDINATOR')
                AND r.captured_at BETWEEN v.started_at AND v.completed_at
              LIMIT 1"
        );
        $stmt->execute([':visit_id' => $restockVisitId]);

        return $stmt->fetchColumn() !== false;
    }

    public function findActiveUsageWearOrder(int $machineId): ?PreventiveOrder
    {
        if ($machineId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            "SELECT id
               FROM preventive_orders
              WHERE machine_id = :machine_id
                AND deleted_at IS NULL
                AND status IN ('PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED')
                AND order_type NOT IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA')
              ORDER BY id DESC
              LIMIT 1"
        );
        $stmt->execute([':machine_id' => $machineId]);
        $id = $stmt->fetchColumn();

        return $id === false ? null : $this->orderRepository->findById((int)$id);
    }

    public function findOpenUsageWearOrder(int $machineId): ?PreventiveOrder
    {
        return $this->findUsageWearOrderByStatuses(
            $machineId,
            ['PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED', 'IN_INSPECTION']
        );
    }

    public function findUsageWearOrderInInspection(int $machineId): ?PreventiveOrder
    {
        return $this->findUsageWearOrderByStatuses($machineId, ['IN_INSPECTION']);
    }

    public function findWearItemsByOrder(int $orderId): array
    {
        if ($orderId <= 0) {
            return [];
        }

        $stmt = $this->pdo->prepare(
            'SELECT * FROM preventive_order_wear_items
              WHERE preventive_order_id = :order_id
              ORDER BY id ASC'
        );
        $stmt->execute([':order_id' => $orderId]);

        return array_map(
            fn (array $row): PreventiveOrderWearItem => $this->hydrateWearItem($row),
            $stmt->fetchAll(PDO::FETCH_ASSOC)
        );
    }

    public function findWearItemById(int $wearItemId): ?PreventiveOrderWearItem
    {
        if ($wearItemId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare('SELECT * FROM preventive_order_wear_items WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $wearItemId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrateWearItem($row) : null;
    }

    public function updateWearItem(PreventiveOrderWearItem $item): bool
    {
        $id = $item->getId();
        if ($id === null || $id <= 0) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "UPDATE preventive_order_wear_items
                SET outcome = :outcome,
                    technician_notes = :technician_notes,
                    cycles_at_completion = :cycles_at_completion,
                    reset_applied = :reset_applied,
                    completed_at = :completed_at,
                    updated_at = CURRENT_TIMESTAMP
              WHERE id = :id
                AND outcome = 'PENDING'"
        );
        $stmt->execute([
            ':outcome' => $item->getOutcome()->value,
            ':technician_notes' => $item->getTechnicianNotes(),
            ':cycles_at_completion' => $item->getCyclesAtCompletion(),
            ':reset_applied' => $item->isResetApplied() ? 1 : 0,
            ':completed_at' => $item->getCompletedAt(),
            ':id' => $id,
        ]);

        return $stmt->rowCount() > 0;
    }

    public function findMachine(int $machineId): ?array
    {
        return $this->machineContext($machineId, false);
    }

    public function findMachineIdsWithWearStates(): array
    {
        $stmt = $this->pdo->query(
            "SELECT DISTINCT mcws.machine_id
               FROM machine_component_wear_states mcws
               INNER JOIN machines m ON m.id = mcws.machine_id
              WHERE m.is_active = TRUE
                AND m.deleted_at IS NULL
              ORDER BY mcws.machine_id ASC"
        );

        return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
    }

    public function findMachinesByIds(array $machineIds): array
    {
        $ids = $this->normalizedIds($machineIds);
        if ($ids === []) {
            return [];
        }

        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $this->pdo->prepare(
            "SELECT
                m.id,
                m.code AS machine_code,
                m.model,
                m.machine_type,
                m.location_id,
                l.name AS location_name,
                l.zone_id,
                oz.name AS zone_name,
                m.sanitary_status,
                m.is_active,
                m.is_seasonal_pause,
                m.deleted_at,
                EXISTS (
                    SELECT 1
                    FROM incidents i
                    WHERE i.machine_id = m.id
                      AND i.deleted_at IS NULL
                      AND i.status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')
                      AND i.category = 'TEMPERATURE_COLD'
                ) AS has_open_thermal_breakdown
              FROM machines m
              INNER JOIN locations l ON l.id = m.location_id
              LEFT JOIN operational_zones oz ON oz.id = l.zone_id
             WHERE m.id IN ({$placeholders})"
        );
        $stmt->execute($ids);

        $contexts = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $context = $this->mapMachineContext($row);
            $contexts[(int)$context['machine_id']] = $context;
        }

        return $contexts;
    }

    public function findOpenUsageWearOrdersByMachineIds(array $machineIds): array
    {
        $ids = $this->normalizedIds($machineIds);
        if ($ids === []) {
            return [];
        }

        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $this->pdo->prepare(
            "SELECT id, machine_id
               FROM preventive_orders
              WHERE machine_id IN ({$placeholders})
                AND deleted_at IS NULL
                AND status IN ('PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED', 'IN_INSPECTION')
                AND order_type NOT IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA')
              ORDER BY machine_id ASC, id DESC"
        );
        $stmt->execute($ids);

        $orders = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $machineId = (int)$row['machine_id'];
            if (isset($orders[$machineId])) {
                continue;
            }
            $order = $this->orderRepository->findById((int)$row['id']);
            if ($order !== null) {
                $orders[$machineId] = $order;
            }
        }

        return $orders;
    }

    public function appendWearItems(int $orderId, array $items): int
    {
        if ($orderId <= 0 || $items === []) {
            return 0;
        }

        $orderType = $this->usageWearOrderType($orderId);
        if ($orderType === null) {
            throw new InvalidArgumentException(
                sprintf('La orden %d no existe o no es una orden USAGE_WEAR abierta.', $orderId)
            );
        }

        $sql = '
            INSERT INTO preventive_order_wear_items (
                preventive_order_id, machine_wear_state_id, rule_id,
                component_code_snapshot, component_name_snapshot,
                spare_part_id_snapshot, spare_part_code_snapshot, spare_part_name_snapshot,
                cycle_limit_snapshot, warning_threshold_pct_snapshot, max_interval_days_snapshot,
                cycles_at_trigger, days_since_reset_at_trigger, trigger_stage, outcome,
                technician_notes, cycles_at_completion, reset_applied, completed_at
            ) VALUES (
                :preventive_order_id, :machine_wear_state_id, :rule_id,
                :component_code_snapshot, :component_name_snapshot,
                :spare_part_id_snapshot, :spare_part_code_snapshot, :spare_part_name_snapshot,
                :cycle_limit_snapshot, :warning_threshold_pct_snapshot, :max_interval_days_snapshot,
                :cycles_at_trigger, :days_since_reset_at_trigger, :trigger_stage, :outcome,
                :technician_notes, :cycles_at_completion, :reset_applied, :completed_at
            )
            ON CONFLICT (preventive_order_id, rule_id) DO NOTHING
        ';
        $stmt = $this->pdo->prepare($sql);

        $inserted = 0;
        foreach ($items as $item) {
            if (!$item instanceof PreventiveOrderWearItem) {
                throw new InvalidArgumentException('La anexión solo admite ítems PreventiveOrderWearItem.');
            }
            if ($item->getPreventiveOrderId() !== $orderId) {
                throw new InvalidArgumentException('Todos los ítems deben pertenecer a la orden que los anexa.');
            }

            $stmt->execute([
                ':preventive_order_id' => $orderId,
                ':machine_wear_state_id' => $item->getMachineWearStateId(),
                ':rule_id' => $item->getRuleId(),
                ':component_code_snapshot' => $item->getComponentCodeSnapshot(),
                ':component_name_snapshot' => $item->getComponentNameSnapshot(),
                ':spare_part_id_snapshot' => $item->getSparePartIdSnapshot(),
                ':spare_part_code_snapshot' => $item->getSparePartCodeSnapshot(),
                ':spare_part_name_snapshot' => $item->getSparePartNameSnapshot(),
                ':cycle_limit_snapshot' => $item->getCycleLimitSnapshot(),
                ':warning_threshold_pct_snapshot' => $item->getWarningThresholdPctSnapshot(),
                ':max_interval_days_snapshot' => $item->getMaxIntervalDaysSnapshot(),
                ':cycles_at_trigger' => $item->getCyclesAtTrigger(),
                ':days_since_reset_at_trigger' => $item->getDaysSinceResetAtTrigger(),
                ':trigger_stage' => $item->getTriggerStage()->value,
                ':outcome' => $item->getOutcome()->value,
                ':technician_notes' => $item->getTechnicianNotes(),
                ':cycles_at_completion' => $item->getCyclesAtCompletion(),
                ':reset_applied' => $item->isResetApplied() ? 1 : 0,
                ':completed_at' => $item->getCompletedAt(),
            ]);
            $inserted += $stmt->rowCount();
        }

        return $inserted;
    }

    public function completeUsageWearOrder(int $orderId, ?int $linkedIncidentId = null, ?string $notes = null): bool
    {
        if ($orderId <= 0) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "UPDATE preventive_orders
                SET status = 'COMPLETED',
                    result = NULL,
                    linked_incident_id = COALESCE(:linked_incident_id, linked_incident_id),
                    notes = COALESCE(:notes, notes),
                    completed_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
              WHERE id = :id
                AND deleted_at IS NULL
                AND status IN ('SCHEDULED', 'IN_INSPECTION', 'EXPIRED')
                AND order_type NOT IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA')"
        );
        $stmt->execute([
            ':linked_incident_id' => $linkedIncidentId,
            ':notes' => $notes,
            ':id' => $orderId,
        ]);

        return $stmt->rowCount() > 0;
    }

    public function cancelUsageWearOrder(int $orderId, string $reason): bool
    {
        if ($orderId <= 0) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "UPDATE preventive_orders
                SET status = 'CANCELLED',
                    cancellation_reason = :reason,
                    deleted_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
              WHERE id = :id
                AND deleted_at IS NULL
                AND status IN ('PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED')
                AND order_type NOT IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA')"
        );
        $stmt->execute([
            ':reason' => $reason,
            ':id' => $orderId,
        ]);

        return $stmt->rowCount() > 0;
    }

    public function cancelUsageWearOrderForTransfer(int $orderId, string $reason): bool
    {
        if ($orderId <= 0) {
            return false;
        }

        // Una sola sentencia: o la orden queda CANCELLED y sus ítems PENDING
        // pasan a DEFERRED, o no se modifica nada. Los estados de desgaste no
        // se tocan para que la re-evaluación en destino pueda emitir una orden
        // nueva si el componente sigue en alerta (Q4).
        $stmt = $this->pdo->prepare(
            "WITH cancelled AS (
                UPDATE preventive_orders
                   SET status = 'CANCELLED',
                       cancellation_reason = :reason_order,
                       deleted_at = CURRENT_TIMESTAMP,
                       updated_at = CURRENT_TIMESTAMP
                 WHERE id = :id
                   AND deleted_at IS NULL
                   AND status IN ('PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED')
                   AND order_type NOT IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA')
                 RETURNING id
             ), deferred AS (
                UPDATE preventive_order_wear_items
                   SET outcome = 'DEFERRED',
                       technician_notes = :reason_item,
                       completed_at = CURRENT_TIMESTAMP,
                       updated_at = CURRENT_TIMESTAMP
                 WHERE preventive_order_id IN (SELECT id FROM cancelled)
                   AND outcome = 'PENDING'
                 RETURNING id
             )
             SELECT (SELECT COUNT(*) FROM cancelled) AS cancelled_count,
                    (SELECT COUNT(*) FROM deferred) AS deferred_count"
        );
        $stmt->execute([
            ':reason_order' => $reason,
            ':reason_item' => $reason,
            ':id' => $orderId,
        ]);
        $result = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($result) && (int)($result['cancelled_count'] ?? 0) === 1;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function findUsageWearOrderByStatuses(int $machineId, array $statuses): ?PreventiveOrder
    {
        if ($machineId <= 0 || $statuses === []) {
            return null;
        }

        $placeholders = implode(', ', array_fill(0, count($statuses), '?'));
        $stmt = $this->pdo->prepare(
            "SELECT id
               FROM preventive_orders
              WHERE machine_id = ?
                AND deleted_at IS NULL
                AND status IN ({$placeholders})
                AND order_type NOT IN ('ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA')
              ORDER BY id DESC
              LIMIT 1"
        );
        $stmt->execute(array_merge([$machineId], array_values($statuses)));
        $id = $stmt->fetchColumn();

        return $id === false ? null : $this->orderRepository->findById((int)$id);
    }

    /**
     * @param array<string, mixed> $row
     */
    private function hydrateWearItem(array $row): PreventiveOrderWearItem
    {
        return new PreventiveOrderWearItem(
            (int)$row['id'],
            (int)$row['preventive_order_id'],
            (int)$row['machine_wear_state_id'],
            (int)$row['rule_id'],
            (string)$row['component_code_snapshot'],
            (string)$row['component_name_snapshot'],
            (int)$row['cycle_limit_snapshot'],
            (int)$row['warning_threshold_pct_snapshot'],
            (int)$row['cycles_at_trigger'],
            (int)$row['days_since_reset_at_trigger'],
            WearAlertStage::from((string)$row['trigger_stage']),
            UsageWearItemOutcome::from((string)$row['outcome']),
            $row['spare_part_id_snapshot'] !== null ? (int)$row['spare_part_id_snapshot'] : null,
            $row['spare_part_code_snapshot'] !== null ? (string)$row['spare_part_code_snapshot'] : null,
            $row['spare_part_name_snapshot'] !== null ? (string)$row['spare_part_name_snapshot'] : null,
            $row['max_interval_days_snapshot'] !== null ? (int)$row['max_interval_days_snapshot'] : null,
            $row['technician_notes'] !== null ? (string)$row['technician_notes'] : null,
            $row['cycles_at_completion'] !== null ? (int)$row['cycles_at_completion'] : null,
            (bool)$row['reset_applied'],
            $row['completed_at'] !== null ? (string)$row['completed_at'] : null,
            $row['created_at'] !== null ? (string)$row['created_at'] : null,
            $row['updated_at'] !== null ? (string)$row['updated_at'] : null
        );
    }

    private function machineContext(int $machineId, bool $forUpdate): ?array
    {
        if ($machineId <= 0) {
            return null;
        }

        $sql = "SELECT
                    m.id,
                    m.code AS machine_code,
                    m.model,
                    m.machine_type,
                    m.location_id,
                    l.name AS location_name,
                    l.zone_id,
                    oz.name AS zone_name,
                    m.sanitary_status,
                    m.is_active,
                    m.is_seasonal_pause,
                    m.deleted_at,
                    EXISTS (
                        SELECT 1
                        FROM incidents i
                        WHERE i.machine_id = m.id
                          AND i.deleted_at IS NULL
                          AND i.status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')
                          AND i.category = 'TEMPERATURE_COLD'
                    ) AS has_open_thermal_breakdown
                FROM machines m
                INNER JOIN locations l ON l.id = m.location_id
                LEFT JOIN operational_zones oz ON oz.id = l.zone_id
                WHERE m.id = :machine_id";
        if ($forUpdate) {
            $sql .= ' FOR UPDATE OF m';
        }
        $sql .= ' LIMIT 1';

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([':machine_id' => $machineId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->mapMachineContext($row) : null;
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private function mapMachineContext(array $row): array
    {
        return [
            'machine_id' => (int)$row['id'],
            'machine_code' => (string)$row['machine_code'],
            'machine_model' => (string)$row['model'],
            'machine_model_key' => MachineWearComponentRule::normalizeModelKey((string)$row['model']),
            'machine_type' => (string)$row['machine_type'],
            'location_id' => (int)$row['location_id'],
            'location_name' => (string)$row['location_name'],
            'zone_id' => $row['zone_id'] !== null ? (int)$row['zone_id'] : null,
            'zone_name' => $row['zone_name'] !== null ? (string)$row['zone_name'] : null,
            'sanitary_status' => (string)$row['sanitary_status'],
            'is_active' => (bool)$row['is_active'],
            'is_seasonal_pause' => (bool)$row['is_seasonal_pause'],
            'deleted_at' => $row['deleted_at'] !== null ? (string)$row['deleted_at'] : null,
            'has_open_thermal_breakdown' => (bool)$row['has_open_thermal_breakdown'],
        ];
    }

    /**
     * @param list<int> $ids
     * @return list<int>
     */
    private function normalizedIds(array $ids): array
    {
        $normalized = [];
        foreach ($ids as $id) {
            $value = (int)$id;
            if ($value > 0) {
                $normalized[$value] = $value;
            }
        }

        return array_values($normalized);
    }

    /**
     * Tipo de la orden si es una `USAGE_WEAR` viva; `null` en cualquier otro
     * caso (orden sanitaria, inexistente o cancelada lógicamente).
     */
    private function usageWearOrderType(int $orderId): ?string
    {
        $stmt = $this->pdo->prepare(
            'SELECT order_type
               FROM preventive_orders
              WHERE id = :id
                AND deleted_at IS NULL
              LIMIT 1'
        );
        $stmt->execute([':id' => $orderId]);
        $orderType = $stmt->fetchColumn();
        if ($orderType === false || in_array((string)$orderType, ['ROUTINE', 'REINSPECTION', 'MANUAL_EXTRA'], true)) {
            return null;
        }

        return (string)$orderType;
    }
}
