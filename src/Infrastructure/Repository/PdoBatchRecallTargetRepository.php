<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use PDO;
use VendGuard\Core\Domain\Enum\BatchRecallDisposalMethod;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetType;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;
use VendGuard\Core\Domain\Repository\BatchRecallTargetRepositoryInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;

/**
 * PdoBatchRecallTargetRepository
 *
 * Persistencia PDO de los objetivos de retirada (Módulo 41, Tablas 60 y 61,
 * RF-02–RF-05, RF-07, Q1–Q3, QA-3, QA-4, Art. III.3).
 *
 * Las inserciones nacen `PENDING`; las resoluciones y liberaciones usan
 * `WHERE status = 'PENDING'` para no competir con el trigger de inmutabilidad.
 * La depuración M33 es lógica (`is_active = FALSE`, `dispatched_qty = 0`) y nunca
 * borra la fila (Art. III.1, QA-5).
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class PdoBatchRecallTargetRepository implements BatchRecallTargetRepositoryInterface
{
    private PDO $pdo;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
    }

    public function insertMachineTarget(BatchRecallMachineTarget $target): BatchRecallMachineTarget
    {
        $stmt = $this->pdo->prepare(
            'INSERT INTO batch_recall_machine_targets
                (campaign_id, machine_id, machine_code_snapshot, location_id_snapshot,
                 location_name_snapshot, target_origin, detected_slot_codes_json,
                 estimated_affected_units, pre_recall_sanitary_status,
                 quarantine_applied_by_recall, status)
             VALUES
                (:campaign_id, :machine_id, :machine_code, :location_id,
                 :location_name, :target_origin, CAST(:slot_codes AS jsonb),
                 :estimated_units, :pre_status, :applied, :status)
             RETURNING id'
        );
        $stmt->execute([
            ':campaign_id' => $target->getCampaignId(),
            ':machine_id' => $target->getMachineId(),
            ':machine_code' => $target->getMachineCodeSnapshot(),
            ':location_id' => $target->getLocationIdSnapshot(),
            ':location_name' => $target->getLocationNameSnapshot(),
            ':target_origin' => $target->getTargetOrigin()->value,
            ':slot_codes' => json_encode($target->getDetectedSlotCodes(), JSON_THROW_ON_ERROR),
            ':estimated_units' => $target->getEstimatedAffectedUnits(),
            ':pre_status' => $target->getPreRecallSanitaryStatus(),
            ':applied' => $target->isQuarantineAppliedByRecall() ? 'true' : 'false',
            ':status' => $target->getStatus()->value,
        ]);

        $id = (int)$stmt->fetchColumn();

        return $this->findMachineTargetById($id) ?? $target->withId($id);
    }

    public function insertVanTarget(BatchRecallVanTarget $target): BatchRecallVanTarget
    {
        $stmt = $this->pdo->prepare(
            'INSERT INTO batch_recall_van_targets
                (campaign_id, target_type, restocker_id, restocker_name_snapshot,
                 van_stock_id, loading_order_id, loading_order_item_id,
                 loading_order_code_snapshot, detected_qty, status,
                 unit_cost_snapshot_eur)
             VALUES
                (:campaign_id, :target_type, :restocker_id, :restocker_name,
                 :van_stock_id, :loading_order_id, :loading_order_item_id,
                 :loading_order_code, :detected_qty, :status,
                 :unit_cost)
             RETURNING id'
        );
        $stmt->execute([
            ':campaign_id' => $target->getCampaignId(),
            ':target_type' => $target->getTargetType()->value,
            ':restocker_id' => $target->getRestockerId(),
            ':restocker_name' => $target->getRestockerNameSnapshot(),
            ':van_stock_id' => $target->getVanStockId(),
            ':loading_order_id' => $target->getLoadingOrderId(),
            ':loading_order_item_id' => $target->getLoadingOrderItemId(),
            ':loading_order_code' => $target->getLoadingOrderCodeSnapshot(),
            ':detected_qty' => $target->getDetectedQty(),
            ':status' => $target->getStatus()->value,
            ':unit_cost' => $target->getUnitCostSnapshotEur(),
        ]);

        $id = (int)$stmt->fetchColumn();

        return $this->findVanTargetById($id) ?? $target->withId($id);
    }

    public function findMachineTargetById(int $targetId): ?BatchRecallMachineTarget
    {
        if ($targetId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare('SELECT * FROM batch_recall_machine_targets WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $targetId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrateMachine($row) : null;
    }

    public function findVanTargetById(int $targetId): ?BatchRecallVanTarget
    {
        if ($targetId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare('SELECT * FROM batch_recall_van_targets WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $targetId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrateVan($row) : null;
    }

    public function findMachineTargetsByCampaign(int $campaignId): array
    {
        return array_map(
            fn (array $row): BatchRecallMachineTarget => $this->hydrateMachine($row),
            $this->fetchAll('SELECT * FROM batch_recall_machine_targets WHERE campaign_id = :id ORDER BY id ASC', $campaignId)
        );
    }

    public function findVanTargetsByCampaign(int $campaignId): array
    {
        return array_map(
            fn (array $row): BatchRecallVanTarget => $this->hydrateVan($row),
            $this->fetchAll('SELECT * FROM batch_recall_van_targets WHERE campaign_id = :id ORDER BY id ASC', $campaignId)
        );
    }

    public function findPendingMachineTargetsByMachine(int $machineId): array
    {
        $stmt = $this->pdo->prepare(
            "SELECT mt.*
               FROM batch_recall_machine_targets mt
               INNER JOIN batch_recall_campaigns c ON c.id = mt.campaign_id
              WHERE mt.machine_id = :machine_id AND mt.status = 'PENDING' AND c.status = 'ACTIVE'
              ORDER BY mt.campaign_id ASC, mt.id ASC"
        );
        $stmt->execute([':machine_id' => $machineId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return array_map(fn (array $row): BatchRecallMachineTarget => $this->hydrateMachine($row), $rows);
    }

    public function findPendingMachineTargetsByCampaign(int $campaignId): array
    {
        return array_map(
            fn (array $row): BatchRecallMachineTarget => $this->hydrateMachine($row),
            $this->fetchAll(
                "SELECT * FROM batch_recall_machine_targets WHERE campaign_id = :id AND status = 'PENDING' ORDER BY id ASC",
                $campaignId
            )
        );
    }

    public function findPendingVanTargetsByCampaign(int $campaignId): array
    {
        return array_map(
            fn (array $row): BatchRecallVanTarget => $this->hydrateVan($row),
            $this->fetchAll(
                "SELECT * FROM batch_recall_van_targets WHERE campaign_id = :id AND status = 'PENDING' ORDER BY id ASC",
                $campaignId
            )
        );
    }

    public function findPendingVanTargetsByRestocker(int $restockerId): array
    {
        $stmt = $this->pdo->prepare(
            "SELECT vt.*
               FROM batch_recall_van_targets vt
               INNER JOIN batch_recall_campaigns c ON c.id = vt.campaign_id
              WHERE vt.restocker_id = :restocker_id AND vt.status = 'PENDING' AND c.status = 'ACTIVE'
              ORDER BY vt.id ASC"
        );
        $stmt->execute([':restocker_id' => $restockerId]);

        return array_map(
            fn (array $row): BatchRecallVanTarget => $this->hydrateVan($row),
            $stmt->fetchAll(PDO::FETCH_ASSOC)
        );
    }

    public function findMachineTargetsBySpoilageRecordId(int $spoilageRecordId): array
    {
        $stmt = $this->pdo->prepare(
            'SELECT * FROM batch_recall_machine_targets
              WHERE spoilage_record_id = :record_id
              ORDER BY campaign_id ASC, id ASC'
        );
        $stmt->execute([':record_id' => $spoilageRecordId]);

        return array_map(
            fn (array $row): BatchRecallMachineTarget => $this->hydrateMachine($row),
            $stmt->fetchAll(PDO::FETCH_ASSOC)
        );
    }

    public function findPendingVanTargetsByOrderId(int $orderId): array
    {
        $stmt = $this->pdo->prepare(
            "SELECT * FROM batch_recall_van_targets
              WHERE loading_order_id = :order_id AND status = 'PENDING'
              ORDER BY id ASC"
        );
        $stmt->execute([':order_id' => $orderId]);

        return array_map(
            fn (array $row): BatchRecallVanTarget => $this->hydrateVan($row),
            $stmt->fetchAll(PDO::FETCH_ASSOC)
        );
    }

    public function resolveMachineTarget(BatchRecallMachineTarget $target): bool
    {
        if ($target->getId() === null) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "UPDATE batch_recall_machine_targets
                SET status = 'RESOLVED',
                    spoilage_record_id = :spoilage_record_id,
                    discarded_units_count = :discarded_units,
                    estimated_loss_eur = :loss,
                    resolved_by = :resolved_by,
                    resolved_at = :resolved_at
              WHERE id = :id AND status = 'PENDING'"
        );
        $stmt->execute([
            ':spoilage_record_id' => $target->getSpoilageRecordId(),
            ':discarded_units' => $target->getDiscardedUnitsCount(),
            ':loss' => $target->getEstimatedLossEur(),
            ':resolved_by' => $target->getResolvedBy(),
            ':resolved_at' => $target->getResolvedAt(),
            ':id' => $target->getId(),
        ]);

        return $stmt->rowCount() === 1;
    }

    public function resolveVanTarget(BatchRecallVanTarget $target): bool
    {
        if ($target->getId() === null) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "UPDATE batch_recall_van_targets
                SET status = 'RESOLVED',
                    withdrawn_units_count = :withdrawn_units,
                    empty_stock_confirmed = :empty_stock,
                    disposal_method = :disposal_method,
                    evidence_photo_url = :photo,
                    sanitary_notes = :notes,
                    estimated_loss_eur = :loss,
                    executed_by = :executed_by,
                    registered_by = :registered_by,
                    resolved_at = :resolved_at
              WHERE id = :id AND status = 'PENDING'"
        );
        $stmt->execute([
            ':withdrawn_units' => $target->getWithdrawnUnitsCount(),
            ':empty_stock' => $target->isEmptyStockConfirmed() ? 'true' : 'false',
            ':disposal_method' => $target->getDisposalMethod()?->value,
            ':photo' => $target->getEvidencePhotoUrl(),
            ':notes' => $target->getSanitaryNotes(),
            ':loss' => $target->getEstimatedLossEur(),
            ':executed_by' => $target->getExecutedBy(),
            ':registered_by' => $target->getRegisteredBy(),
            ':resolved_at' => $target->getResolvedAt(),
            ':id' => $target->getId(),
        ]);

        return $stmt->rowCount() === 1;
    }

    public function updateMachineTargetLoss(int $targetId, float $estimatedLossEur): bool
    {
        $stmt = $this->pdo->prepare(
            "UPDATE batch_recall_machine_targets
                SET estimated_loss_eur = :loss
              WHERE id = :id AND status = 'RESOLVED' AND discarded_units_count > 0"
        );
        $stmt->execute([':loss' => round($estimatedLossEur, 2), ':id' => $targetId]);

        return $stmt->rowCount() === 1;
    }

    public function releaseByCampaign(int $campaignId): int
    {
        $machine = $this->pdo->prepare(
            "UPDATE batch_recall_machine_targets
                SET status = 'RELEASED_ON_CANCEL',
                    spoilage_record_id = NULL,
                    discarded_units_count = NULL,
                    estimated_loss_eur = 0.00,
                    resolved_by = NULL,
                    resolved_at = NULL
              WHERE campaign_id = :id AND status = 'PENDING'"
        );
        $machine->execute([':id' => $campaignId]);

        $van = $this->pdo->prepare(
            "UPDATE batch_recall_van_targets
                SET status = 'RELEASED_ON_CANCEL',
                    withdrawn_units_count = NULL,
                    disposal_method = NULL,
                    estimated_loss_eur = 0.00,
                    resolved_at = NULL
              WHERE campaign_id = :id AND status = 'PENDING'"
        );
        $van->execute([':id' => $campaignId]);

        return $machine->rowCount() + $van->rowCount();
    }

    public function deactivateLoadingOrderItem(int $itemId): ?int
    {
        $stmt = $this->pdo->prepare(
            'UPDATE product_loading_order_items
                SET is_active = FALSE, dispatched_qty = 0
              WHERE id = :id AND is_active = TRUE
             RETURNING order_id'
        );
        $stmt->execute([':id' => $itemId]);
        $orderId = $stmt->fetchColumn();

        return $orderId !== false ? (int)$orderId : null;
    }

    public function countActiveLoadingOrderItems(int $orderId): int
    {
        $stmt = $this->pdo->prepare(
            'SELECT COUNT(*) FROM product_loading_order_items
              WHERE order_id = :order_id AND is_active = TRUE
                AND COALESCE(dispatched_qty, requested_qty) > 0'
        );
        $stmt->execute([':order_id' => $orderId]);

        return (int)$stmt->fetchColumn();
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function fetchAll(string $sql, int $campaignId): array
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([':id' => $campaignId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return array_values(array_filter($rows, 'is_array'));
    }

    /**
     * @param array<string, mixed> $row
     */
    private function hydrateMachine(array $row): BatchRecallMachineTarget
    {
        $slotCodes = json_decode((string)$row['detected_slot_codes_json'], true);
        if (!is_array($slotCodes)) {
            $slotCodes = [];
        }

        return new BatchRecallMachineTarget(
            (int)$row['id'],
            (int)$row['campaign_id'],
            (int)$row['machine_id'],
            (string)$row['machine_code_snapshot'],
            (int)$row['location_id_snapshot'],
            (string)$row['location_name_snapshot'],
            BatchRecallTargetOrigin::from((string)$row['target_origin']),
            array_values(array_map('strval', $slotCodes)),
            (int)$row['estimated_affected_units'],
            (string)$row['pre_recall_sanitary_status'],
            (bool)$row['quarantine_applied_by_recall'],
            BatchRecallMachineTargetStatus::from((string)$row['status']),
            $row['spoilage_record_id'] !== null ? (int)$row['spoilage_record_id'] : null,
            $row['discarded_units_count'] !== null ? (int)$row['discarded_units_count'] : null,
            (float)$row['estimated_loss_eur'],
            $row['resolved_by'] !== null ? (int)$row['resolved_by'] : null,
            $row['resolved_at'] !== null ? (string)$row['resolved_at'] : null,
            $row['created_at'] !== null ? (string)$row['created_at'] : null,
            $row['updated_at'] !== null ? (string)$row['updated_at'] : null
        );
    }

    /**
     * @param array<string, mixed> $row
     */
    private function hydrateVan(array $row): BatchRecallVanTarget
    {
        $disposal = $row['disposal_method'] !== null
            ? BatchRecallDisposalMethod::from((string)$row['disposal_method'])
            : null;

        return new BatchRecallVanTarget(
            (int)$row['id'],
            (int)$row['campaign_id'],
            BatchRecallVanTargetType::from((string)$row['target_type']),
            (int)$row['restocker_id'],
            (string)$row['restocker_name_snapshot'],
            $row['van_stock_id'] !== null ? (int)$row['van_stock_id'] : null,
            $row['loading_order_id'] !== null ? (int)$row['loading_order_id'] : null,
            $row['loading_order_item_id'] !== null ? (int)$row['loading_order_item_id'] : null,
            $row['loading_order_code_snapshot'] !== null ? (string)$row['loading_order_code_snapshot'] : null,
            (int)$row['detected_qty'],
            BatchRecallVanTargetStatus::from((string)$row['status']),
            $row['withdrawn_units_count'] !== null ? (int)$row['withdrawn_units_count'] : null,
            (bool)$row['empty_stock_confirmed'],
            $disposal,
            $row['evidence_photo_url'] !== null ? (string)$row['evidence_photo_url'] : null,
            $row['sanitary_notes'] !== null ? (string)$row['sanitary_notes'] : null,
            (float)$row['unit_cost_snapshot_eur'],
            (float)$row['estimated_loss_eur'],
            $row['executed_by'] !== null ? (int)$row['executed_by'] : null,
            $row['registered_by'] !== null ? (int)$row['registered_by'] : null,
            $row['resolved_at'] !== null ? (string)$row['resolved_at'] : null,
            $row['created_at'] !== null ? (string)$row['created_at'] : null,
            $row['updated_at'] !== null ? (string)$row['updated_at'] : null
        );
    }
}
