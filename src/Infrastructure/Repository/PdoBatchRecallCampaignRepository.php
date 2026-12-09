<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use PDO;
use PDOException;
use VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Repository\BatchRecallCampaignRepositoryInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;

/**
 * PdoBatchRecallCampaignRepository
 *
 * Persistencia PDO del expediente maestro de retirada (Módulo 41, Tabla 59,
 * RF-01.2, RF-02, RF-07, RNF-04, D2, QA-4, Art. III.3 y Art. V.4).
 *
 * La numeración se reserva con `pg_advisory_xact_lock` sobre el año y un
 * `MAX(...)+1`; una colisión `23505` del código se reintenta de forma acotada.
 * El índice único parcial de campaña `ACTIVE` se traduce a
 * `409 BATCH_RECALL_ALREADY_ACTIVE`. Las lecturas hidratan la entidad completa;
 * los listados y KPIs devuelven arrays ya proyectados para la consola.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class PdoBatchRecallCampaignRepository implements BatchRecallCampaignRepositoryInterface
{
    private const CODE_RETRY_ATTEMPTS = 3;
    private const FIRST_SEQUENCE = 9001;

    private PDO $pdo;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
    }

    public function reserveNextRecallCode(int $year): string
    {
        $prefix = sprintf('RET-%04d-', $year);

        $lock = $this->pdo->prepare('SELECT pg_advisory_xact_lock(hashtext(:lock_key))');
        $lock->execute([':lock_key' => 'batch_recall_' . $year]);

        $stmt = $this->pdo->prepare(
            'SELECT COALESCE(MAX(NULLIF(regexp_replace(recall_code, \'^RET-[0-9]{4}-\', \'\'), \'\')::int), :first - 1) + 1 AS next_seq
               FROM batch_recall_campaigns
              WHERE recall_code LIKE :prefix'
        );
        $stmt->execute([':first' => self::FIRST_SEQUENCE, ':prefix' => $prefix . '%']);
        $next = (int)$stmt->fetchColumn();
        if ($next < self::FIRST_SEQUENCE) {
            $next = self::FIRST_SEQUENCE;
        }

        return $prefix . $next;
    }

    public function create(BatchRecallCampaign $campaign): BatchRecallCampaign
    {
        $recallCode = $campaign->getRecallCode();

        for ($attempt = 1; $attempt <= self::CODE_RETRY_ATTEMPTS; $attempt++) {
            $savepoint = 'batch_recall_create_' . $attempt;
            $inTransaction = $this->pdo->inTransaction();
            if ($inTransaction) {
                $this->pdo->exec('SAVEPOINT ' . $savepoint);
            }

            try {
                $stmt = $this->pdo->prepare(
                    'INSERT INTO batch_recall_campaigns
                        (recall_code, product_id, product_sku_snapshot, product_name_snapshot,
                         batch_code, unit_cost_snapshot_eur, status, alert_reason,
                         supplier_reference, external_authority_ref, created_by)
                     VALUES
                        (:recall_code, :product_id, :sku, :product_name,
                         :batch_code, :unit_cost, :status, :alert_reason,
                         :supplier_reference, :authority_ref, :created_by)
                     RETURNING id'
                );
                $stmt->execute([
                    ':recall_code' => $recallCode,
                    ':product_id' => $campaign->getProductId(),
                    ':sku' => $campaign->getProductSkuSnapshot(),
                    ':product_name' => $campaign->getProductNameSnapshot(),
                    ':batch_code' => $campaign->getBatchCode(),
                    ':unit_cost' => $campaign->getUnitCostSnapshotEur(),
                    ':status' => $campaign->getStatus()->value,
                    ':alert_reason' => $campaign->getAlertReason(),
                    ':supplier_reference' => $campaign->getSupplierReference(),
                    ':authority_ref' => $campaign->getExternalAuthorityRef(),
                    ':created_by' => $campaign->getCreatedBy(),
                ]);

                $id = (int)$stmt->fetchColumn();

                if ($inTransaction) {
                    $this->pdo->exec('RELEASE SAVEPOINT ' . $savepoint);
                }

                return $this->findById($id) ?? $campaign->withId($id);
            } catch (PDOException $exception) {
                if ($inTransaction && $this->pdo->inTransaction()) {
                    $this->pdo->exec('ROLLBACK TO SAVEPOINT ' . $savepoint);
                    $this->pdo->exec('RELEASE SAVEPOINT ' . $savepoint);
                }

                $state = (string)$exception->getCode();
                $message = $exception->getMessage();

                if ($state === '23505' && str_contains($message, 'uq_batch_recall_active_product_batch')) {
                    throw BatchRecallConflictException::alreadyActive(
                        $campaign->getProductId(),
                        $campaign->getBatchCode()
                    );
                }

                if ($state === '23505' && str_contains($message, 'uq_batch_recall_campaigns_code')
                    && $attempt < self::CODE_RETRY_ATTEMPTS) {
                    $recallCode = $this->nextCodeFrom($recallCode);
                    continue;
                }

                throw $exception;
            }
        }

        throw BatchRecallConflictException::alreadyActive($campaign->getProductId(), $campaign->getBatchCode());
    }

    public function findById(int $campaignId): ?BatchRecallCampaign
    {
        if ($campaignId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare('SELECT * FROM batch_recall_campaigns WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $campaignId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findByRecallCode(string $recallCode): ?BatchRecallCampaign
    {
        $stmt = $this->pdo->prepare('SELECT * FROM batch_recall_campaigns WHERE recall_code = :code LIMIT 1');
        $stmt->execute([':code' => strtoupper(trim($recallCode))]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findActiveByProductBatch(int $productId, string $batchCode): ?BatchRecallCampaign
    {
        return $this->findByStatusAndProductBatch($productId, $batchCode, ['ACTIVE']);
    }

    public function findBlockingByProductBatch(int $productId, string $batchCode): ?BatchRecallCampaign
    {
        return $this->findByStatusAndProductBatch($productId, $batchCode, ['ACTIVE', 'CLOSED']);
    }

    public function listCampaigns(array $filters = [], int $limit = 50, int $offset = 0): array
    {
        $where = [];
        $params = [];
        $this->appendFilters($where, $params, $filters);

        $limit = max(1, min($limit, 200));
        $offset = max(0, $offset);

        $sql = 'SELECT c.*,
                    (SELECT COUNT(*) FROM batch_recall_machine_targets mt
                      WHERE mt.campaign_id = c.id AND mt.status = \'PENDING\') AS pending_machine_targets,
                    (SELECT COUNT(*) FROM batch_recall_van_targets vt
                      WHERE vt.campaign_id = c.id AND vt.status = \'PENDING\') AS pending_van_targets,
                    (SELECT COUNT(*) FROM batch_recall_machine_targets mt2
                      WHERE mt2.campaign_id = c.id AND mt2.status = \'RESOLVED\') AS resolved_machine_targets,
                    (SELECT COUNT(*) FROM batch_recall_van_targets vt2
                      WHERE vt2.campaign_id = c.id AND vt2.status = \'RESOLVED\') AS resolved_van_targets
                  FROM batch_recall_campaigns c'
            . ($where !== [] ? ' WHERE ' . implode(' AND ', $where) : '')
            . ' ORDER BY c.created_at DESC, c.id DESC LIMIT :limit OFFSET :offset';

        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $key => $value) {
            $stmt->bindValue($key, $value);
        }
        $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
        $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return array_map(fn (array $row): array => $this->toListArray($row), $rows);
    }

    public function countCampaigns(array $filters = []): int
    {
        $where = [];
        $params = [];
        $this->appendFilters($where, $params, $filters);

        $sql = 'SELECT COUNT(*) FROM batch_recall_campaigns c'
            . ($where !== [] ? ' WHERE ' . implode(' AND ', $where) : '');
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);

        return (int)$stmt->fetchColumn();
    }

    public function kpis(): array
    {
        $stmt = $this->pdo->query(
            "SELECT
                (SELECT COUNT(*) FROM batch_recall_campaigns WHERE status = 'ACTIVE') AS active_campaigns,
                (SELECT COUNT(DISTINCT mt.machine_id)
                   FROM batch_recall_machine_targets mt
                   INNER JOIN batch_recall_campaigns c ON c.id = mt.campaign_id
                  WHERE mt.status = 'PENDING' AND c.status = 'ACTIVE') AS quarantined_machines,
                (SELECT COUNT(*)
                   FROM batch_recall_van_targets vt
                   INNER JOIN batch_recall_campaigns c2 ON c2.id = vt.campaign_id
                  WHERE vt.status = 'PENDING' AND c2.status = 'ACTIVE') AS pending_van_targets,
                COALESCE((
                    SELECT SUM(mt.estimated_loss_eur)
                      FROM batch_recall_machine_targets mt
                     WHERE mt.status = 'RESOLVED'
                ), 0) + COALESCE((
                    SELECT SUM(vt.estimated_loss_eur)
                      FROM batch_recall_van_targets vt
                     WHERE vt.status = 'RESOLVED'
                ), 0) AS total_estimated_loss_eur"
        );
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        $row = is_array($row) ? $row : [];

        return [
            'active_campaigns' => (int)($row['active_campaigns'] ?? 0),
            'quarantined_machines' => (int)($row['quarantined_machines'] ?? 0),
            'pending_van_targets' => (int)($row['pending_van_targets'] ?? 0),
            'total_estimated_loss_eur' => round((float)($row['total_estimated_loss_eur'] ?? 0), 2),
        ];
    }

    public function countPendingTargets(int $campaignId): int
    {
        $stmt = $this->pdo->prepare(
            "SELECT
                (SELECT COUNT(*) FROM batch_recall_machine_targets WHERE campaign_id = :id AND status = 'PENDING')
              + (SELECT COUNT(*) FROM batch_recall_van_targets WHERE campaign_id = :id2 AND status = 'PENDING') AS total"
        );
        $stmt->execute([':id' => $campaignId, ':id2' => $campaignId]);

        return (int)$stmt->fetchColumn();
    }

    public function countResolvedTargets(int $campaignId): int
    {
        $stmt = $this->pdo->prepare(
            "SELECT
                (SELECT COUNT(*) FROM batch_recall_machine_targets WHERE campaign_id = :id AND status = 'RESOLVED')
              + (SELECT COUNT(*) FROM batch_recall_van_targets WHERE campaign_id = :id2 AND status = 'RESOLVED') AS total"
        );
        $stmt->execute([':id' => $campaignId, ':id2' => $campaignId]);

        return (int)$stmt->fetchColumn();
    }

    public function updateStatus(BatchRecallCampaign $campaign): bool
    {
        if ($campaign->getId() === null) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "UPDATE batch_recall_campaigns
                SET status = :status,
                    closed_by = :closed_by,
                    closed_at = :closed_at,
                    closure_notes = :closure_notes,
                    cancelled_by = :cancelled_by,
                    cancelled_at = :cancelled_at,
                    cancel_reason = :cancel_reason
              WHERE id = :id AND status = 'ACTIVE'"
        );
        $stmt->execute([
            ':status' => $campaign->getStatus()->value,
            ':closed_by' => $campaign->getClosedBy(),
            ':closed_at' => $campaign->getClosedAt(),
            ':closure_notes' => $campaign->getClosureNotes(),
            ':cancelled_by' => $campaign->getCancelledBy(),
            ':cancelled_at' => $campaign->getCancelledAt(),
            ':cancel_reason' => $campaign->getCancelReason(),
            ':id' => $campaign->getId(),
        ]);

        return $stmt->rowCount() === 1;
    }

    /**
     * @param list<string> $statuses
     */
    private function findByStatusAndProductBatch(int $productId, string $batchCode, array $statuses): ?BatchRecallCampaign
    {
        $placeholders = implode(', ', array_fill(0, count($statuses), '?'));
        $stmt = $this->pdo->prepare(
            "SELECT * FROM batch_recall_campaigns
              WHERE product_id = ? AND batch_code = ? AND status IN ({$placeholders})
              ORDER BY id DESC LIMIT 1"
        );
        $stmt->execute(array_merge([$productId, strtoupper(trim($batchCode))], $statuses));
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    /**
     * @param array<string, mixed> $row
     */
    private function hydrate(array $row): BatchRecallCampaign
    {
        return new BatchRecallCampaign(
            (int)$row['id'],
            (string)$row['recall_code'],
            (int)$row['product_id'],
            (string)$row['product_sku_snapshot'],
            (string)$row['product_name_snapshot'],
            (string)$row['batch_code'],
            (float)$row['unit_cost_snapshot_eur'],
            BatchRecallCampaignStatus::from((string)$row['status']),
            (string)$row['alert_reason'],
            $row['supplier_reference'] !== null ? (string)$row['supplier_reference'] : null,
            $row['external_authority_ref'] !== null ? (string)$row['external_authority_ref'] : null,
            (int)$row['created_by'],
            $row['closed_by'] !== null ? (int)$row['closed_by'] : null,
            $row['closed_at'] !== null ? (string)$row['closed_at'] : null,
            $row['closure_notes'] !== null ? (string)$row['closure_notes'] : null,
            $row['cancelled_by'] !== null ? (int)$row['cancelled_by'] : null,
            $row['cancelled_at'] !== null ? (string)$row['cancelled_at'] : null,
            $row['cancel_reason'] !== null ? (string)$row['cancel_reason'] : null,
            $row['created_at'] !== null ? (string)$row['created_at'] : null,
            $row['updated_at'] !== null ? (string)$row['updated_at'] : null
        );
    }

    /**
     * @param array<string, mixed> $row
     *
     * @return array<string, mixed>
     */
    private function toListArray(array $row): array
    {
        $campaign = $this->hydrate($row);
        $projection = $campaign->toCoordinatorArray();
        $projection['pending_machine_targets'] = (int)$row['pending_machine_targets'];
        $projection['pending_van_targets'] = (int)$row['pending_van_targets'];
        $projection['resolved_machine_targets'] = (int)$row['resolved_machine_targets'];
        $projection['resolved_van_targets'] = (int)$row['resolved_van_targets'];
        $projection['pending_targets_total'] = $projection['pending_machine_targets'] + $projection['pending_van_targets'];

        return $projection;
    }

    /**
     * @param list<string> $where
     * @param array<string, mixed> $params
     * @param array<string, mixed> $filters
     */
    private function appendFilters(array &$where, array &$params, array $filters): void
    {
        if (isset($filters['status']) && in_array($filters['status'], ['ACTIVE', 'CLOSED', 'CANCELLED'], true)) {
            $where[] = 'c.status = :status';
            $params[':status'] = $filters['status'];
        }
        if (isset($filters['product_id']) && (int)$filters['product_id'] > 0) {
            $where[] = 'c.product_id = :product_id';
            $params[':product_id'] = (int)$filters['product_id'];
        }
        if (isset($filters['batch_code']) && trim((string)$filters['batch_code']) !== '') {
            $where[] = 'c.batch_code = :batch_code';
            $params[':batch_code'] = strtoupper(trim((string)$filters['batch_code']));
        }
        if (isset($filters['supplier_reference']) && trim((string)$filters['supplier_reference']) !== '') {
            $where[] = 'c.supplier_reference ILIKE :supplier_reference';
            $params[':supplier_reference'] = '%' . trim((string)$filters['supplier_reference']) . '%';
        }
        if (isset($filters['search']) && trim((string)$filters['search']) !== '') {
            $where[] = '(c.recall_code ILIKE :search OR c.product_name_snapshot ILIKE :search2 OR c.batch_code ILIKE :search3)';
            $term = '%' . trim((string)$filters['search']) . '%';
            $params[':search'] = $term;
            $params[':search2'] = $term;
            $params[':search3'] = $term;
        }
        if (isset($filters['date_from']) && trim((string)$filters['date_from']) !== '') {
            $where[] = 'c.created_at >= :date_from';
            $params[':date_from'] = trim((string)$filters['date_from']) . ' 00:00:00';
        }
        if (isset($filters['date_to']) && trim((string)$filters['date_to']) !== '') {
            $where[] = 'c.created_at <= :date_to';
            $params[':date_to'] = trim((string)$filters['date_to']) . ' 23:59:59';
        }
    }

    private function nextCodeFrom(string $recallCode): string
    {
        if (preg_match('/^RET-([0-9]{4})-([0-9]+)$/', $recallCode, $matches) === 1) {
            return sprintf('RET-%s-%d', $matches[1], (int)$matches[2] + 1);
        }

        return $recallCode . 'X';
    }
}
