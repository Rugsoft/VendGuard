<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use PDO;
use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Repository\PreventiveOrderRepositoryInterface;
use VendGuard\Core\Domain\Exception\PreventiveOrderAlreadyAssignedException;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Dialect\SqlDialectAdapter;

/**
 * PdoPreventiveOrderRepository
 * 
 * Implementación PDO del repositorio de órdenes de inspección preventiva.
 * Gestiona el ciclo de vida de órdenes, visita oportunista atómica, y cancelaciones lógicas (Art. III).
 */
class PdoPreventiveOrderRepository implements PreventiveOrderRepositoryInterface
{
    private PDO $pdo;
    private SqlDialectAdapter $dialect;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
        $this->dialect = SqlDialectAdapter::forConnection($this->pdo);
    }

    public function create(array $data): PreventiveOrder
    {
        $orderCode = $data['order_code'] ?? null;
        $generatedCode = empty($orderCode);
        // El código definitivo se deriva del id recién insertado. Calcularlo
        // antes con MAX(id)+1 hacía que dos altas simultáneas compitieran por
        // el mismo VARCHAR único; el perdedor quedaba con la transacción
        // abortada por 23505. El código temporal solo vive dentro de esta
        // transacción y se sustituye antes de devolver la orden.
        $insertionCode = $generatedCode
            ? 'TMP-' . bin2hex(random_bytes(10))
            : (string)$orderCode;

        $sql = "
            INSERT INTO preventive_orders (
                order_code,
                machine_id,
                location_id,
                assigned_technician_id,
                status,
                order_type,
                scheduled_date,
                due_date,
                notes,
                created_at,
                updated_at
            ) VALUES (
                :order_code,
                :machine_id,
                :location_id,
                :technician_id,
                :status,
                :order_type,
                :scheduled_date,
                :due_date,
                :notes,
                CURRENT_TIMESTAMP,
                CURRENT_TIMESTAMP
            )
        ";

        $status = $data['status'] ?? 'PENDING_ASSIGNMENT';
        $orderType = $data['order_type'] ?? 'ROUTINE';
        $scheduledDate = $data['scheduled_date'] ?? $data['due_date'];
        $dueDate = $data['due_date'];

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([
            ':order_code' => $insertionCode,
            ':machine_id' => $data['machine_id'],
            ':location_id' => $data['location_id'],
            ':technician_id' => $data['assigned_technician_id'] ?? null,
            ':status' => $status,
            ':order_type' => $orderType,
            ':scheduled_date' => $scheduledDate,
            ':due_date' => $dueDate,
            ':notes' => $data['notes'] ?? null,
        ]);

        $newId = (int)$this->pdo->lastInsertId();
        if ($generatedCode) {
            $orderCode = sprintf('PREV-%s-%04d', date('Y'), $newId);
            $updateCode = $this->pdo->prepare(
                'UPDATE preventive_orders SET order_code = :order_code WHERE id = :id'
            );
            $updateCode->execute([':order_code' => $orderCode, ':id' => $newId]);
        }
        $order = $this->findById($newId, true);
        if (!$order) {
            throw new \RuntimeException("Error al recuperar la orden preventiva recién creada.");
        }

        return $order;
    }

    public function findById(int $id, bool $allowCancelled = true): ?PreventiveOrder
    {
        $sql = $this->getBaseSelectQuery() . " WHERE po.id = :id";
        if (!$allowCancelled) {
            $sql .= " AND po.status != 'CANCELLED' AND po.deleted_at IS NULL";
        }
        $sql .= " LIMIT 1";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            return null;
        }

        return $this->hydrateOrder($row);
    }

    public function findByCode(string $orderCode, bool $allowCancelled = true): ?PreventiveOrder
    {
        $sql = $this->getBaseSelectQuery() . " WHERE po.order_code = :order_code";
        if (!$allowCancelled) {
            $sql .= " AND po.status != 'CANCELLED' AND po.deleted_at IS NULL";
        }
        $sql .= " LIMIT 1";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([':order_code' => $orderCode]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            return null;
        }

        return $this->hydrateOrder($row);
    }

    public function hasActiveOrPendingOrder(int $machineId): bool
    {
        $stmt = $this->pdo->prepare("
            SELECT COUNT(*) 
            FROM preventive_orders
            WHERE machine_id = :machine_id
              AND status IN ('PENDING_ASSIGNMENT', 'SCHEDULED', 'IN_INSPECTION')
              AND order_type <> 'USAGE_WEAR'
              AND deleted_at IS NULL
        ");
        $stmt->execute([':machine_id' => $machineId]);
        return ((int)$stmt->fetchColumn()) > 0;
    }

    public function assignTechnician(int $orderId, int $technicianId, string $scheduledDate): bool
    {
        $stmt = $this->pdo->prepare("
            UPDATE preventive_orders
            SET 
                assigned_technician_id = :technician_id,
                scheduled_date = :scheduled_date,
                status = 'SCHEDULED',
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :id
              AND status IN ('PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED')
              AND deleted_at IS NULL
        ");

        return $stmt->execute([
            ':technician_id' => $technicianId,
            ':scheduled_date' => $scheduledDate,
            ':id' => $orderId,
        ]);
    }

    public function claimOrderOpportunistically(int $orderId, int $technicianId): bool
    {
        // Actualización atómica con guarda de estado PENDING_ASSIGNMENT
        $stmt = $this->pdo->prepare("
            UPDATE preventive_orders
            SET 
                assigned_technician_id = :technician_id,
                scheduled_date = CURRENT_DATE,
                status = 'SCHEDULED',
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :id
              AND status = 'PENDING_ASSIGNMENT'
              AND deleted_at IS NULL
        ");

        $stmt->execute([
            ':technician_id' => $technicianId,
            ':id' => $orderId,
        ]);

        if ($stmt->rowCount() === 0) {
            $stmtCheck = $this->pdo->prepare("
                SELECT status, assigned_technician_id 
                FROM preventive_orders 
                WHERE id = :id
            ");
            $stmtCheck->execute([':id' => $orderId]);
            $current = $stmtCheck->fetch(PDO::FETCH_ASSOC);

            throw new PreventiveOrderAlreadyAssignedException(
                'La orden preventiva ya se encuentra asignada o ha cambiado de estado.',
                $orderId,
                $current['status'] ?? null,
                isset($current['assigned_technician_id']) ? (int)$current['assigned_technician_id'] : null
            );
        }

        return true;
    }

    public function startInspection(int $orderId, int $technicianId): bool
    {
        $stmt = $this->pdo->prepare("
            UPDATE preventive_orders
            SET 
                status = 'IN_INSPECTION',
                started_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :id
              AND assigned_technician_id = :technician_id
              AND status IN ('SCHEDULED', 'EXPIRED')
              AND deleted_at IS NULL
        ");

        return $stmt->execute([
            ':technician_id' => $technicianId,
            ':id' => $orderId,
        ]);
    }

    public function completeOrder(
        int $orderId,
        string $result,
        ?float $temperatureMeasured,
        bool $isQuarantineTriggered,
        ?int $linkedIncidentId = null,
        ?string $notes = null
    ): bool {
        $stmt = $this->pdo->prepare("
            UPDATE preventive_orders
            SET 
                status = 'COMPLETED',
                result = :result,
                temperature_measured = :temperature_measured,
                is_quarantine_triggered = :is_quarantine,
                linked_incident_id = :linked_incident_id,
                notes = COALESCE(:notes, notes),
                completed_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :id
        ");

        return $stmt->execute([
            ':result' => $result,
            ':temperature_measured' => $temperatureMeasured,
            ':is_quarantine' => $isQuarantineTriggered ? 1 : 0,
            ':linked_incident_id' => $linkedIncidentId,
            ':notes' => $notes,
            ':id' => $orderId,
        ]);
    }

    public function linkIncident(int $orderId, int $incidentId): bool
    {
        $stmt = $this->pdo->prepare("
            UPDATE preventive_orders
            SET linked_incident_id = :incident_id,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :id
        ");

        return $stmt->execute([
            ':incident_id' => $incidentId,
            ':id' => $orderId,
        ]);
    }

    public function softCancel(int $orderId, string $reason): bool
    {
        // Cancelación puramente lógica en estricto cumplimiento del Artículo III
        $stmt = $this->pdo->prepare("
            UPDATE preventive_orders
            SET 
                status = 'CANCELLED',
                cancellation_reason = :reason,
                deleted_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :id
              AND status != 'COMPLETED'
        ");

        return $stmt->execute([
            ':reason' => $reason,
            ':id' => $orderId,
        ]);
    }

    public function findForCoordinatorList(array $filters = []): array
    {
        // QA-1/QA-5: el listado sanitario de Coordinación no expone órdenes
        // `USAGE_WEAR`; estas viven en su propia consola y en su propio tipo.
        $sql = $this->getBaseSelectQuery() . " WHERE po.order_type <> 'USAGE_WEAR'";
        $params = [];

        if (!empty($filters['status'])) {
            $sql .= " AND po.status = :status";
            $params[':status'] = $filters['status'];
        }

        if (!empty($filters['machine_id'])) {
            $sql .= " AND po.machine_id = :machine_id";
            $params[':machine_id'] = (int)$filters['machine_id'];
        }

        if (!empty($filters['location_id'])) {
            $sql .= " AND po.location_id = :location_id";
            $params[':location_id'] = (int)$filters['location_id'];
        }

        if (!empty($filters['technician_id'])) {
            $sql .= " AND po.assigned_technician_id = :technician_id";
            $params[':technician_id'] = (int)$filters['technician_id'];
        }

        if (!empty($filters['search'])) {
            $sql .= " AND (po.order_code LIKE :search OR m.code LIKE :search OR l.name LIKE :search)";
            $params[':search'] = '%' . $filters['search'] . '%';
        }

        $sql .= " ORDER BY po.due_date ASC, po.id DESC";

        // Paginación con placeholders vinculados como enteros (hallazgo H-5). La conexión
        // usa prepares nativos (`ATTR_EMULATE_PREPARES = false`), de modo que LIMIT/OFFSET
        // no pueden viajar como texto: hay que declararlos `PDO::PARAM_INT`.
        $limit = null;
        $offset = 0;
        if (isset($filters['limit'])) {
            $limit = (int)$filters['limit'];
            $offset = isset($filters['offset']) ? (int)$filters['offset'] : 0;
            $sql .= " LIMIT :limit OFFSET :offset";
        }

        $stmt = $this->pdo->prepare($sql);
        // Todos los parámetros se vinculan explícitamente: `execute($params)` con un array
        // vacío descarta los valores ya vinculados, así que mezclar ambos caminos rompía
        // la paginación sin filtros (SQLSTATE HY093).
        foreach ($params as $name => $value) {
            $stmt->bindValue($name, $value, is_int($value) ? PDO::PARAM_INT : PDO::PARAM_STR);
        }
        if ($limit !== null) {
            $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
            $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        }
        $stmt->execute();
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $orders = [];
        foreach ($rows as $row) {
            $orders[] = $this->hydrateOrder($row);
        }

        return $orders;
    }

    public function countForCoordinatorList(array $filters = []): int
    {
        $sql = "
            SELECT COUNT(*) 
            FROM preventive_orders po
            INNER JOIN machines m ON po.machine_id = m.id
            INNER JOIN locations l ON po.location_id = l.id
            WHERE po.order_type <> 'USAGE_WEAR'
        ";
        $params = [];

        if (!empty($filters['status'])) {
            $sql .= " AND po.status = :status";
            $params[':status'] = $filters['status'];
        }

        if (!empty($filters['machine_id'])) {
            $sql .= " AND po.machine_id = :machine_id";
            $params[':machine_id'] = (int)$filters['machine_id'];
        }

        if (!empty($filters['location_id'])) {
            $sql .= " AND po.location_id = :location_id";
            $params[':location_id'] = (int)$filters['location_id'];
        }

        if (!empty($filters['technician_id'])) {
            $sql .= " AND po.assigned_technician_id = :technician_id";
            $params[':technician_id'] = (int)$filters['technician_id'];
        }

        if (!empty($filters['search'])) {
            $sql .= " AND (po.order_code LIKE :search OR m.code LIKE :search OR l.name LIKE :search)";
            $params[':search'] = '%' . $filters['search'] . '%';
        }

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return (int)$stmt->fetchColumn();
    }

    public function findForTechnicianRoute(int $technicianId, ?int $locationId = null): array
    {
        $sql = $this->getBaseSelectQuery() . " WHERE (
            (po.assigned_technician_id = :tech_id AND po.status IN ('SCHEDULED', 'IN_INSPECTION', 'EXPIRED'))
        ";

        $params = [':tech_id' => $technicianId];

        // Si se provee la sede donde el técnico está in situ, incluir preventivos pendientes de claim (EARS 2.3)
        if ($locationId !== null) {
            $sql .= " OR (po.location_id = :loc_id AND po.status = 'PENDING_ASSIGNMENT' AND po.deleted_at IS NULL)";
            $params[':loc_id'] = $locationId;
        }

        $sql .= ") ORDER BY po.due_date ASC, po.scheduled_date ASC";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $orders = [];
        foreach ($rows as $row) {
            $orders[] = $this->hydrateOrder($row);
        }

        return $orders;
    }

    public function getDashboardSummary(): array
    {
        // 1. Conteo de semáforos por estado sanitario de máquinas
        $statusSql = "
            SELECT 
                COUNT(*) AS total,
                SUM(CASE WHEN sanitary_status = 'OK' AND COALESCE(next_sanitary_inspection_due, CURRENT_DATE) > " . $this->dialect->addInterval('CURRENT_DATE', 5, 'DAY') . " THEN 1 ELSE 0 END) AS green,
                SUM(CASE WHEN sanitary_status = 'ATTENTION_REQUIRED' OR (sanitary_status = 'OK' AND COALESCE(next_sanitary_inspection_due, CURRENT_DATE) BETWEEN CURRENT_DATE AND " . $this->dialect->addInterval('CURRENT_DATE', 5, 'DAY') . ") THEN 1 ELSE 0 END) AS yellow,
                SUM(CASE WHEN sanitary_status = 'EXPIRED' OR COALESCE(next_sanitary_inspection_due, CURRENT_DATE) < CURRENT_DATE THEN 1 ELSE 0 END) AS red,
                SUM(CASE WHEN sanitary_status = 'QUARANTINE' THEN 1 ELSE 0 END) AS quarantine,
                SUM(CASE WHEN sanitary_status = 'SEASONAL_PAUSE' THEN 1 ELSE 0 END) AS seasonal_pause
            FROM machines
            WHERE deleted_at IS NULL AND is_active = " . $this->dialect->booleanLiteral(true);
        $stmtStatus = $this->pdo->query($statusSql);
        $counts = $stmtStatus->fetch(PDO::FETCH_ASSOC) ?: [];

        // 2. Órdenes vencidas y próximas a vencer
        $ordersSql = "
            SELECT
                SUM(CASE WHEN status = 'EXPIRED' OR (status IN ('PENDING_ASSIGNMENT', 'SCHEDULED') AND due_date < CURRENT_DATE) THEN 1 ELSE 0 END) AS expired_orders,
                SUM(CASE WHEN status IN ('PENDING_ASSIGNMENT', 'SCHEDULED') AND due_date BETWEEN CURRENT_DATE AND " . $this->dialect->addInterval('CURRENT_DATE', 5, 'DAY') . " THEN 1 ELSE 0 END) AS due_soon_orders
            FROM preventive_orders
            WHERE deleted_at IS NULL
              AND order_type <> 'USAGE_WEAR'";
        $stmtOrders = $this->pdo->query($ordersSql);
        $orderCounts = $stmtOrders->fetch(PDO::FETCH_ASSOC) ?: [];

        // 3. Máquinas en cuarentena urgente
        $quarantineSql = "
            SELECT 
                m.id AS machine_id,
                m.code AS machine_code,
                m.model,
                m.floor_wing,
                l.name AS location_name,
                po.order_code,
                po.temperature_measured,
                po.completed_at AS since,
                inc.ticket_code AS active_incident_code
            FROM machines m
            INNER JOIN locations l ON m.location_id = l.id
            LEFT JOIN preventive_orders po ON m.id = po.machine_id
                AND po.is_quarantine_triggered = " . $this->dialect->booleanLiteral(true) . "
                AND po.order_type <> 'USAGE_WEAR'
            LEFT JOIN incidents inc ON inc.machine_id = m.id AND " . $this->dialect->activeTicketCondition('inc') . "
            WHERE m.sanitary_status = 'QUARANTINE' AND m.deleted_at IS NULL
            ORDER BY po.completed_at DESC";
        $stmtQuarantine = $this->pdo->query($quarantineSql);
        $quarantineList = $stmtQuarantine->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $total = (int)($counts['total'] ?? 0);
        $green = (int)($counts['green'] ?? 0);
        $complianceRate = $total > 0 ? round(($green / $total) * 100, 1) : 100.0;

        return [
            'summary' => [
                'total_machines' => $total,
                'status_green' => $green,
                'status_yellow' => (int)($counts['yellow'] ?? 0),
                'status_red' => (int)($counts['red'] ?? 0),
                'status_quarantine' => (int)($counts['quarantine'] ?? 0),
                'status_seasonal_pause' => (int)($counts['seasonal_pause'] ?? 0),
                'compliance_rate_percent' => $complianceRate,
            ],
            'urgent_actions' => [
                'quarantine_machines' => $quarantineList,
                'expired_orders_count' => (int)($orderCounts['expired_orders'] ?? 0),
                'due_soon_orders_count' => (int)($orderCounts['due_soon_orders'] ?? 0),
            ],
        ];
    }

    private function getBaseSelectQuery(): string
    {
        return "
            SELECT 
                po.id,
                po.order_code,
                po.machine_id,
                po.location_id,
                po.assigned_technician_id,
                po.status,
                po.order_type,
                po.scheduled_date,
                po.due_date,
                po.started_at,
                po.completed_at,
                po.temperature_measured,
                po.result,
                po.linked_incident_id,
                po.is_quarantine_triggered,
                po.notes,
                po.cancellation_reason,
                po.created_at,
                po.updated_at,
                po.deleted_at,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type,
                m.floor_wing AS machine_floor_wing,
                m.sanitary_status AS machine_sanitary_status,
                l.site_code AS location_site_code,
                l.name AS location_name,
                l.address AS location_address,
                u.name AS technician_name,
                u.operator_code AS technician_operator_code
            FROM preventive_orders po
            INNER JOIN machines m ON po.machine_id = m.id
            INNER JOIN locations l ON po.location_id = l.id
            LEFT JOIN users u ON po.assigned_technician_id = u.id
        ";
    }

    /**
     * @param array<string, mixed> $row
     * @return PreventiveOrder
     */
    private function hydrateOrder(array $row): PreventiveOrder
    {
        $machineData = [
            'id' => (int)$row['machine_id'],
            'code' => (string)$row['machine_code'],
            'model' => (string)$row['machine_model'],
            'machine_type' => (string)$row['machine_type'],
            'floor_wing' => (string)$row['machine_floor_wing'],
            'sanitary_status' => (string)$row['machine_sanitary_status'],
        ];

        $locationData = [
            'id' => (int)$row['location_id'],
            'site_code' => (string)$row['location_site_code'],
            'name' => (string)$row['location_name'],
            'address' => (string)$row['location_address'],
        ];

        $technicianData = null;
        if (!empty($row['assigned_technician_id'])) {
            $technicianData = [
                'id' => (int)$row['assigned_technician_id'],
                'name' => (string)($row['technician_name'] ?? ''),
                'operator_code' => (string)($row['technician_operator_code'] ?? ''),
            ];
        }

        return new PreventiveOrder(
            (int)$row['id'],
            (string)$row['order_code'],
            (int)$row['machine_id'],
            (int)$row['location_id'],
            $row['assigned_technician_id'] !== null ? (int)$row['assigned_technician_id'] : null,
            (string)$row['status'],
            (string)$row['order_type'],
            (string)$row['scheduled_date'],
            (string)$row['due_date'],
            $row['started_at'],
            $row['completed_at'],
            $row['temperature_measured'] !== null ? (float)$row['temperature_measured'] : null,
            $row['result'],
            $row['linked_incident_id'] !== null ? (int)$row['linked_incident_id'] : null,
            (bool)$row['is_quarantine_triggered'],
            $row['notes'],
            $row['cancellation_reason'],
            $row['created_at'],
            $row['updated_at'],
            $row['deleted_at'],
            $machineData,
            $locationData,
            $technicianData
        );
    }

    /**
     * {@inheritdoc}
     */
    public function expireOverdueOrders(): int
    {
        $stmt = $this->pdo->prepare("
            UPDATE preventive_orders
            SET status = 'EXPIRED',
                updated_at = CURRENT_TIMESTAMP
            WHERE status IN ('PENDING_ASSIGNMENT', 'SCHEDULED')
              AND due_date < CURRENT_DATE
              AND deleted_at IS NULL
        ");

        $stmt->execute();
        return $stmt->rowCount();
    }
}
