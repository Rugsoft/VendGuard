<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use InvalidArgumentException;
use PDO;
use RuntimeException;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Enum\WearResetSource;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Repository\MachineComponentWearRepositoryInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;

/**
 * PdoMachineComponentWearRepository
 *
 * Implementación PDO de los estados vivos de desgaste (Módulo 40, Tabla 57,
 * D1–D4, QA-2, QA-4, Art. III.1 y Art. V.1).
 *
 * Un estado solo cuenta si su regla sigue activa y su `machine_model_key`
 * coincide con el modelo actual de la máquina. La consulta de estados vigentes
 * resuelve la clave con la misma normalización M28 que la entidad, en PHP, y la
 * aplica como predicado: ni un cambio de modelo ni una baja lógica borran la
 * fila histórica, simplemente la excluyen de la evaluación.
 *
 * `ensureBaselineForMachine()` usa `ON CONFLICT (machine_id, rule_id) DO
 * NOTHING`, de modo que la inicialización base es segura ante reintentos y no
 * reinicia contadores ya vivos.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class PdoMachineComponentWearRepository implements MachineComponentWearRepositoryInterface
{
    private PDO $pdo;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
    }

    public function findById(int $id): ?MachineComponentWearState
    {
        if ($id <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare('SELECT * FROM machine_component_wear_states WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findByMachineAndRule(int $machineId, int $ruleId): ?MachineComponentWearState
    {
        if ($machineId <= 0 || $ruleId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            'SELECT * FROM machine_component_wear_states
              WHERE machine_id = :machine_id AND rule_id = :rule_id
              LIMIT 1'
        );
        $stmt->execute([':machine_id' => $machineId, ':rule_id' => $ruleId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findByMachine(int $machineId): array
    {
        if ($machineId <= 0) {
            return [];
        }

        $stmt = $this->pdo->prepare(
            'SELECT s.*
               FROM machine_component_wear_states s
               INNER JOIN machine_wear_component_rules r ON r.id = s.rule_id
              WHERE s.machine_id = :machine_id
              ORDER BY r.component_code ASC'
        );
        $stmt->execute([':machine_id' => $machineId]);

        return $this->hydrateAll($stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function findActiveForMachine(int $machineId): array
    {
        $modelKey = $this->machineModelKey($machineId);
        if ($modelKey === null) {
            return [];
        }

        $stmt = $this->pdo->prepare(
            'SELECT s.*
               FROM machine_component_wear_states s
               INNER JOIN machine_wear_component_rules r ON r.id = s.rule_id
              WHERE s.machine_id = :machine_id
                AND r.is_active = TRUE
                AND r.deleted_at IS NULL
                AND r.machine_model_key = :model_key
              ORDER BY r.component_code ASC'
        );
        $stmt->execute([':machine_id' => $machineId, ':model_key' => $modelKey]);

        return $this->hydrateAll($stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function findActiveForMachineIds(array $machineIds): array
    {
        $ids = [];
        foreach ($machineIds as $machineId) {
            $value = (int)$machineId;
            if ($value > 0) {
                $ids[$value] = $value;
            }
        }
        if ($ids === []) {
            return [];
        }

        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $stmt = $this->pdo->prepare(
            "SELECT s.*, m.model AS current_machine_model, r.machine_model_key AS current_rule_model_key
               FROM machine_component_wear_states s
               INNER JOIN machine_wear_component_rules r ON r.id = s.rule_id
               INNER JOIN machines m ON m.id = s.machine_id
              WHERE s.machine_id IN ({$placeholders})
                AND m.deleted_at IS NULL
                AND r.is_active = TRUE
                AND r.deleted_at IS NULL
              ORDER BY s.machine_id ASC, r.component_code ASC"
        );
        $stmt->execute(array_values($ids));

        $grouped = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $currentModelKey = MachineWearComponentRule::normalizeModelKey((string)$row['current_machine_model']);
            if ((string)$row['current_rule_model_key'] !== $currentModelKey) {
                continue;
            }
            $state = $this->hydrate($row);
            $grouped[$state->getMachineId()][] = $state;
        }

        return $grouped;
    }

    public function findObsoleteForMachine(int $machineId): array
    {
        $modelKey = $this->machineModelKey($machineId);
        if ($modelKey === null) {
            return [];
        }

        $stmt = $this->pdo->prepare(
            'SELECT s.*
               FROM machine_component_wear_states s
               INNER JOIN machine_wear_component_rules r ON r.id = s.rule_id
              WHERE s.machine_id = :machine_id
                AND NOT (
                    r.is_active = TRUE
                    AND r.deleted_at IS NULL
                    AND r.machine_model_key = :model_key
                )
              ORDER BY r.component_code ASC'
        );
        $stmt->execute([':machine_id' => $machineId, ':model_key' => $modelKey]);

        return $this->hydrateAll($stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function create(MachineComponentWearState $state): MachineComponentWearState
    {
        $sql = '
            INSERT INTO machine_component_wear_states (
                machine_id, rule_id,
                exact_cycles_since_reset, provisional_estimated_cycles, has_exact_cycle_source,
                last_exact_reading_id, last_exact_reading_at,
                last_reading_id, last_reading_at,
                last_reset_at, last_reset_source, last_reset_by, last_reset_reason, last_reset_order_id,
                deferred_at_stage, deferred_at, deferred_reason, deferred_order_id
            ) VALUES (
                :machine_id, :rule_id,
                :exact_cycles, :provisional_cycles, :has_exact_source,
                :last_exact_reading_id, :last_exact_reading_at,
                :last_reading_id, :last_reading_at,
                :last_reset_at, :last_reset_source, :last_reset_by, :last_reset_reason, :last_reset_order_id,
                :deferred_at_stage, :deferred_at, :deferred_reason, :deferred_order_id
            )
        ';

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($this->stateParams($state));

        $id = (int)$this->pdo->lastInsertId();
        $created = $this->findById($id);
        if ($created === null) {
            throw new RuntimeException('No se pudo recuperar el estado de desgaste recién creado.');
        }

        return $created;
    }

    public function update(MachineComponentWearState $state): bool
    {
        $id = $state->getId();
        if ($id === null) {
            throw new InvalidArgumentException('La actualización exige un estado de desgaste persistido.');
        }

        $sql = '
            UPDATE machine_component_wear_states
               SET exact_cycles_since_reset = :exact_cycles,
                   provisional_estimated_cycles = :provisional_cycles,
                   has_exact_cycle_source = :has_exact_source,
                   last_exact_reading_id = :last_exact_reading_id,
                   last_exact_reading_at = :last_exact_reading_at,
                   last_reading_id = :last_reading_id,
                   last_reading_at = :last_reading_at,
                   last_reset_at = :last_reset_at,
                   last_reset_source = :last_reset_source,
                   last_reset_by = :last_reset_by,
                   last_reset_reason = :last_reset_reason,
                   last_reset_order_id = :last_reset_order_id,
                   deferred_at_stage = :deferred_at_stage,
                   deferred_at = :deferred_at,
                   deferred_reason = :deferred_reason,
                   deferred_order_id = :deferred_order_id,
                   updated_at = CURRENT_TIMESTAMP
             WHERE id = :id
        ';

        $params = $this->stateParams($state);
        unset($params[':machine_id'], $params[':rule_id']);
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params + [':id' => $id]);

        return $stmt->rowCount() > 0;
    }

    public function ensureBaselineForMachine(int $machineId): array
    {
        $modelKey = $this->machineModelKey($machineId);
        if ($modelKey === null) {
            return [];
        }

        $rulesStmt = $this->pdo->prepare(
            'SELECT id
               FROM machine_wear_component_rules
              WHERE machine_model_key = :model_key
                AND is_active = TRUE
                AND deleted_at IS NULL
              ORDER BY component_code ASC'
        );
        $rulesStmt->execute([':model_key' => $modelKey]);
        $ruleIds = array_map('intval', $rulesStmt->fetchAll(PDO::FETCH_COLUMN));

        $insert = $this->pdo->prepare(
            "INSERT INTO machine_component_wear_states (
                machine_id, rule_id, last_reset_at, last_reset_source
             ) VALUES (
                :machine_id, :rule_id, CURRENT_TIMESTAMP, 'INITIAL_BASELINE'
             )
             ON CONFLICT (machine_id, rule_id) DO NOTHING"
        );
        foreach ($ruleIds as $ruleId) {
            $insert->execute([':machine_id' => $machineId, ':rule_id' => $ruleId]);
        }

        return $this->findByMachine($machineId);
    }

    /**
     * Clave normalizada del modelo actual de la máquina, o `null` si no existe.
     */
    private function machineModelKey(int $machineId): ?string
    {
        if ($machineId <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare(
            'SELECT model FROM machines WHERE id = :id AND deleted_at IS NULL LIMIT 1'
        );
        $stmt->execute([':id' => $machineId]);
        $model = $stmt->fetchColumn();
        if (!is_string($model) || trim($model) === '') {
            return null;
        }

        return MachineWearComponentRule::normalizeModelKey($model);
    }

    /**
     * @return array<string, mixed>
     */
    private function stateParams(MachineComponentWearState $state): array
    {
        return [
            ':machine_id' => $state->getMachineId(),
            ':rule_id' => $state->getRuleId(),
            ':exact_cycles' => $state->getExactCyclesSinceReset(),
            ':provisional_cycles' => $state->getProvisionalEstimatedCycles(),
            ':has_exact_source' => $state->hasExactCycleSource() ? 1 : 0,
            ':last_exact_reading_id' => $state->getLastExactReadingId(),
            ':last_exact_reading_at' => $state->getLastExactReadingAt(),
            ':last_reading_id' => $state->getLastReadingId(),
            ':last_reading_at' => $state->getLastReadingAt(),
            ':last_reset_at' => $state->getLastResetAt(),
            ':last_reset_source' => $state->getLastResetSource()->value,
            ':last_reset_by' => $state->getLastResetBy(),
            ':last_reset_reason' => $state->getLastResetReason(),
            ':last_reset_order_id' => $state->getLastResetOrderId(),
            ':deferred_at_stage' => $state->getDeferredAtStage()?->value,
            ':deferred_at' => $state->getDeferredAt(),
            ':deferred_reason' => $state->getDeferredReason(),
            ':deferred_order_id' => $state->getDeferredOrderId(),
        ];
    }

    /**
     * @param array<string, mixed> $row
     */
    private function hydrate(array $row): MachineComponentWearState
    {
        return new MachineComponentWearState(
            (int)$row['id'],
            (int)$row['machine_id'],
            (int)$row['rule_id'],
            (string)$row['last_reset_at'],
            (int)$row['exact_cycles_since_reset'],
            (int)$row['provisional_estimated_cycles'],
            (bool)$row['has_exact_cycle_source'],
            $row['last_exact_reading_id'] !== null ? (int)$row['last_exact_reading_id'] : null,
            $row['last_exact_reading_at'] !== null ? (string)$row['last_exact_reading_at'] : null,
            $row['last_reading_id'] !== null ? (int)$row['last_reading_id'] : null,
            $row['last_reading_at'] !== null ? (string)$row['last_reading_at'] : null,
            WearResetSource::from((string)$row['last_reset_source']),
            $row['last_reset_by'] !== null ? (int)$row['last_reset_by'] : null,
            $row['last_reset_reason'] !== null ? (string)$row['last_reset_reason'] : null,
            $row['last_reset_order_id'] !== null ? (int)$row['last_reset_order_id'] : null,
            $row['deferred_at_stage'] !== null ? WearAlertStage::from((string)$row['deferred_at_stage']) : null,
            $row['deferred_at'] !== null ? (string)$row['deferred_at'] : null,
            $row['deferred_reason'] !== null ? (string)$row['deferred_reason'] : null,
            $row['deferred_order_id'] !== null ? (int)$row['deferred_order_id'] : null,
            $row['created_at'] !== null ? (string)$row['created_at'] : null,
            $row['updated_at'] !== null ? (string)$row['updated_at'] : null
        );
    }

    /**
     * @param array<int, array<string, mixed>> $rows
     * @return list<MachineComponentWearState>
     */
    private function hydrateAll(array $rows): array
    {
        return array_map(fn (array $row): MachineComponentWearState => $this->hydrate($row), $rows);
    }
}
