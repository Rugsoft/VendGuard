<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use PDO;
use RuntimeException;
use VendGuard\Core\Domain\Enum\UsageReadingDeltaSource;
use VendGuard\Core\Domain\Enum\UsageReadingSource;
use VendGuard\Core\Domain\Enum\UsageReadingStatus;
use VendGuard\Core\Domain\Model\MachineUsageReading;
use VendGuard\Core\Domain\Repository\MachineUsageReadingRepositoryInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;

/**
 * PdoMachineUsageReadingRepository
 *
 * Implementación PDO del libro mayor de lecturas de ciclos (Módulo 40, Tabla 56,
 * D2, RF-03, QA-2, QA-3, QA-5, Art. III.3 y Art. V.1).
 *
 * Las lecturas nacen congeladas y la única escritura es la anulación lógica
 * `ACTIVE` → `VOIDED` de una fuente `MANUAL_*`; el `UPDATE` incluye el estado y
 * la fuente en el predicado, de modo que una segunda anulación no puede
 * reescribir la primera. La cadena de deltas ignora anuladas y lecturas
 * `out_of_order`, y la marca `source_dex_voided` se lee del volcado enlazado
 * sin tocar la fila histórica.
 *
 * Los tres índices únicos parciales siguen siendo la autoridad de idempotencia:
 * esta clase no los silencia ni los reinterpreta; el `23505` sube al servicio
 * para su reintento acotado (QA-5).
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class PdoMachineUsageReadingRepository implements MachineUsageReadingRepositoryInterface
{
    private PDO $pdo;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
    }

    public function findById(int $id): ?MachineUsageReading
    {
        if ($id <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare('SELECT * FROM machine_usage_readings WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findByReadingCode(string $readingCode): ?MachineUsageReading
    {
        $code = strtoupper(trim($readingCode));
        if ($code === '') {
            return null;
        }

        $stmt = $this->pdo->prepare('SELECT * FROM machine_usage_readings WHERE reading_code = :code LIMIT 1');
        $stmt->execute([':code' => $code]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findByClientMutationId(int $recordedBy, string $clientMutationId): ?MachineUsageReading
    {
        if ($recordedBy <= 0 || trim($clientMutationId) === '') {
            return null;
        }

        $stmt = $this->pdo->prepare(
            'SELECT * FROM machine_usage_readings
              WHERE recorded_by = :recorded_by
                AND client_mutation_id = :client_mutation_id
              LIMIT 1'
        );
        $stmt->execute([
            ':recorded_by' => $recordedBy,
            ':client_mutation_id' => trim($clientMutationId),
        ]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findByDexAuditId(int $dexAuditId): ?MachineUsageReading
    {
        if ($dexAuditId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare('SELECT * FROM machine_usage_readings WHERE dex_audit_id = :dex LIMIT 1');
        $stmt->execute([':dex' => $dexAuditId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findByRestockVisitId(int $restockVisitId): ?MachineUsageReading
    {
        if ($restockVisitId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            "SELECT * FROM machine_usage_readings
              WHERE restock_visit_id = :visit
                AND source = 'RESTOCK_ESTIMATED'
              LIMIT 1"
        );
        $stmt->execute([':visit' => $restockVisitId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findLatestActiveByMachine(int $machineId): ?MachineUsageReading
    {
        return $this->findLatestActive($machineId, false);
    }

    public function findLatestActiveExactByMachine(int $machineId): ?MachineUsageReading
    {
        return $this->findLatestActive($machineId, true);
    }

    public function findHistoryByMachine(int $machineId, array $filters = []): array
    {
        if ($machineId <= 0) {
            return [];
        }

        [$where, $params] = $this->buildHistoryFilters($machineId, $filters);
        $sql = 'SELECT * FROM machine_usage_readings' . $where . ' ORDER BY captured_at DESC, id DESC';

        $limit = isset($filters['limit']) ? max(1, (int)$filters['limit']) : null;
        $offset = isset($filters['offset']) ? max(0, (int)$filters['offset']) : 0;
        if ($limit !== null) {
            $sql .= ' LIMIT :limit OFFSET :offset';
        }

        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $name => $value) {
            $stmt->bindValue($name, $value, PDO::PARAM_STR);
        }
        if ($limit !== null) {
            $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
            $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        }
        $stmt->execute();

        return array_map(fn (array $row): MachineUsageReading => $this->hydrate($row), $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function countHistoryByMachine(int $machineId, array $filters = []): int
    {
        if ($machineId <= 0) {
            return 0;
        }

        [$where, $params] = $this->buildHistoryFilters($machineId, $filters);
        $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM machine_usage_readings' . $where);
        $stmt->execute($params);

        return (int)$stmt->fetchColumn();
    }

    public function create(MachineUsageReading $reading): MachineUsageReading
    {
        $sql = '
            INSERT INTO machine_usage_readings (
                reading_code, machine_id, machine_code_snapshot, source, status,
                counter_value, previous_reading_id, delta_cycles, delta_source,
                is_counter_reset, counter_reset_notes, out_of_order, is_estimated,
                dex_audit_id, restock_visit_id, cash_collection_id, incident_id,
                preventive_order_id, recorded_by, recorded_by_role_snapshot,
                recorded_by_name_snapshot, notes, client_mutation_id, captured_at,
                void_reason, voided_by, voided_by_name_snapshot, voided_at
            ) VALUES (
                :reading_code, :machine_id, :machine_code_snapshot, :source, :status,
                :counter_value, :previous_reading_id, :delta_cycles, :delta_source,
                :is_counter_reset, :counter_reset_notes, :out_of_order, :is_estimated,
                :dex_audit_id, :restock_visit_id, :cash_collection_id, :incident_id,
                :preventive_order_id, :recorded_by, :recorded_by_role_snapshot,
                :recorded_by_name_snapshot, :notes, :client_mutation_id, :captured_at,
                :void_reason, :voided_by, :voided_by_name_snapshot, :voided_at
            )
        ';

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([
            ':reading_code' => $reading->getReadingCode(),
            ':machine_id' => $reading->getMachineId(),
            ':machine_code_snapshot' => $reading->getMachineCodeSnapshot(),
            ':source' => $reading->getSource()->value,
            ':status' => $reading->getStatus()->value,
            ':counter_value' => $reading->getCounterValue(),
            ':previous_reading_id' => $reading->getPreviousReadingId(),
            ':delta_cycles' => $reading->getDeltaCycles(),
            ':delta_source' => $reading->getDeltaSource()->value,
            ':is_counter_reset' => $reading->isCounterReset() ? 1 : 0,
            ':counter_reset_notes' => $reading->getCounterResetNotes(),
            ':out_of_order' => $reading->isOutOfOrder() ? 1 : 0,
            ':is_estimated' => $reading->isEstimated() ? 1 : 0,
            ':dex_audit_id' => $reading->getDexAuditId(),
            ':restock_visit_id' => $reading->getRestockVisitId(),
            ':cash_collection_id' => $reading->getCashCollectionId(),
            ':incident_id' => $reading->getIncidentId(),
            ':preventive_order_id' => $reading->getPreventiveOrderId(),
            ':recorded_by' => $reading->getRecordedBy(),
            ':recorded_by_role_snapshot' => $reading->getRecordedByRoleSnapshot(),
            ':recorded_by_name_snapshot' => $reading->getRecordedByNameSnapshot(),
            ':notes' => $reading->getNotes(),
            ':client_mutation_id' => $reading->getClientMutationId(),
            ':captured_at' => $reading->getCapturedAt(),
            ':void_reason' => $reading->getVoidReason(),
            ':voided_by' => $reading->getVoidedBy(),
            ':voided_by_name_snapshot' => $reading->getVoidedByNameSnapshot(),
            ':voided_at' => $reading->getVoidedAt(),
        ]);

        $id = (int)$this->pdo->lastInsertId();
        $created = $this->findById($id);
        if ($created === null) {
            throw new RuntimeException('No se pudo recuperar la lectura de desgaste recién creada.');
        }

        return $created;
    }

    public function void(MachineUsageReading $reading): bool
    {
        $id = $reading->getId();
        if ($id === null || !$reading->isVoided()) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "UPDATE machine_usage_readings
                SET status = 'VOIDED',
                    void_reason = :void_reason,
                    voided_by = :voided_by,
                    voided_by_name_snapshot = :voided_by_name_snapshot,
                    voided_at = :voided_at
              WHERE id = :id
                AND status = 'ACTIVE'
                AND source IN ('MANUAL_RESTOCKER', 'MANUAL_TECHNICIAN', 'MANUAL_COORDINATOR')"
        );
        $stmt->execute([
            ':void_reason' => $reading->getVoidReason(),
            ':voided_by' => $reading->getVoidedBy(),
            ':voided_by_name_snapshot' => $reading->getVoidedByNameSnapshot(),
            ':voided_at' => $reading->getVoidedAt(),
            ':id' => $id,
        ]);

        return $stmt->rowCount() > 0;
    }

    public function nextReadingCode(int $year): string
    {
        $stmt = $this->pdo->prepare(
            'SELECT COALESCE(MAX(CAST(SUBSTRING(reading_code FROM 10) AS BIGINT)), 0)
               FROM machine_usage_readings
              WHERE reading_code LIKE :prefix'
        );
        $stmt->execute([':prefix' => sprintf('USR-%04d-%%', $year)]);
        $next = (int)$stmt->fetchColumn() + 1;

        return sprintf('USR-%04d-%04d', $year, $next);
    }

    public function isSourceDexVoided(int $readingId): bool
    {
        if ($readingId <= 0) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "SELECT 1
               FROM machine_usage_readings r
               INNER JOIN machine_dex_audits d ON d.id = r.dex_audit_id
              WHERE r.id = :id
                AND d.status = 'VOIDED'
              LIMIT 1"
        );
        $stmt->execute([':id' => $readingId]);

        return $stmt->fetchColumn() !== false;
    }

    private function findLatestActive(int $machineId, bool $exactOnly): ?MachineUsageReading
    {
        if ($machineId <= 0) {
            return null;
        }

        $sql = "SELECT * FROM machine_usage_readings
                 WHERE machine_id = :machine_id
                   AND status = 'ACTIVE'
                   AND out_of_order = FALSE";
        if ($exactOnly) {
            $sql .= " AND source <> 'RESTOCK_ESTIMATED'";
        }
        $sql .= ' ORDER BY captured_at DESC, id DESC LIMIT 1';

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([':machine_id' => $machineId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    /**
     * @return array{0: string, 1: array<string, string>}
     */
    private function buildHistoryFilters(int $machineId, array $filters): array
    {
        $clauses = ['machine_id = :machine_id'];
        $params = [':machine_id' => (string)$machineId];

        if (isset($filters['status']) && trim((string)$filters['status']) !== '') {
            $clauses[] = 'status = :status';
            $params[':status'] = strtoupper(trim((string)$filters['status']));
        }

        if (isset($filters['source']) && trim((string)$filters['source']) !== '') {
            $clauses[] = 'source = :source';
            $params[':source'] = strtoupper(trim((string)$filters['source']));
        }

        if (isset($filters['from']) && trim((string)$filters['from']) !== '') {
            $clauses[] = 'captured_at >= :from';
            $params[':from'] = trim((string)$filters['from']);
        }

        if (isset($filters['to']) && trim((string)$filters['to']) !== '') {
            $clauses[] = 'captured_at <= :to';
            $params[':to'] = trim((string)$filters['to']);
        }

        return [' WHERE ' . implode(' AND ', $clauses), $params];
    }

    /**
     * @param array<string, mixed> $row
     */
    private function hydrate(array $row): MachineUsageReading
    {
        return new MachineUsageReading(
            (int)$row['id'],
            (string)$row['reading_code'],
            (int)$row['machine_id'],
            (string)$row['machine_code_snapshot'],
            UsageReadingSource::from((string)$row['source']),
            $row['counter_value'] !== null ? (int)$row['counter_value'] : null,
            (int)$row['delta_cycles'],
            UsageReadingDeltaSource::from((string)$row['delta_source']),
            (string)$row['captured_at'],
            UsageReadingStatus::from((string)$row['status']),
            $row['previous_reading_id'] !== null ? (int)$row['previous_reading_id'] : null,
            (bool)$row['is_counter_reset'],
            $row['counter_reset_notes'] !== null ? (string)$row['counter_reset_notes'] : null,
            (bool)$row['out_of_order'],
            (bool)$row['is_estimated'],
            $row['dex_audit_id'] !== null ? (int)$row['dex_audit_id'] : null,
            $row['restock_visit_id'] !== null ? (int)$row['restock_visit_id'] : null,
            $row['cash_collection_id'] !== null ? (int)$row['cash_collection_id'] : null,
            $row['incident_id'] !== null ? (int)$row['incident_id'] : null,
            $row['preventive_order_id'] !== null ? (int)$row['preventive_order_id'] : null,
            $row['recorded_by'] !== null ? (int)$row['recorded_by'] : null,
            $row['recorded_by_role_snapshot'] !== null ? (string)$row['recorded_by_role_snapshot'] : null,
            $row['recorded_by_name_snapshot'] !== null ? (string)$row['recorded_by_name_snapshot'] : null,
            $row['notes'] !== null ? (string)$row['notes'] : null,
            $row['client_mutation_id'] !== null ? (string)$row['client_mutation_id'] : null,
            $row['void_reason'] !== null ? (string)$row['void_reason'] : null,
            $row['voided_by'] !== null ? (int)$row['voided_by'] : null,
            $row['voided_by_name_snapshot'] !== null ? (string)$row['voided_by_name_snapshot'] : null,
            $row['voided_at'] !== null ? (string)$row['voided_at'] : null,
            $row['created_at'] !== null ? (string)$row['created_at'] : null
        );
    }
}
