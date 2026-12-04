<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use InvalidArgumentException;
use PDO;
use PDOException;
use RuntimeException;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Repository\UsageWearRuleRepositoryInterface;
use VendGuard\Infrastructure\Database\ConnectionFactory;

/**
 * PdoUsageWearRuleRepository
 *
 * Implementación PDO de las reglas de desgaste por modelo (Módulo 40, Tabla 55,
 * RF-02, D1, QA-4, Art. III.1 y Art. III.3).
 *
 * La identidad funcional `(machine_model_key, component_code)` se comprueba
 * antes del alta y de la reactivación, y el índice único parcial sigue siendo
 * la última palabra ante una carrera: cualquier `23505` se traduce al mismo
 * `409 WEAR_RULE_ALREADY_EXISTS` que el servicio puede devolver sin filtrar
 * detalles del motor. Ni la baja ni la reactivación borran filas.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class PdoUsageWearRuleRepository implements UsageWearRuleRepositoryInterface
{
    private PDO $pdo;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
    }

    public function findById(int $id): ?MachineWearComponentRule
    {
        if ($id <= 0) {
            return null;
        }

        $stmt = $this->pdo->prepare('SELECT * FROM machine_wear_component_rules WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function findByIds(array $ids): array
    {
        $normalized = [];
        foreach ($ids as $id) {
            $value = (int)$id;
            if ($value > 0) {
                $normalized[$value] = $value;
            }
        }
        if ($normalized === []) {
            return [];
        }

        $placeholders = implode(',', array_fill(0, count($normalized), '?'));
        $stmt = $this->pdo->prepare(
            "SELECT * FROM machine_wear_component_rules
              WHERE id IN ({$placeholders})
              ORDER BY id ASC"
        );
        $stmt->execute(array_values($normalized));

        $rules = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $rule = $this->hydrate($row);
            $rules[(int)$rule->getId()] = $rule;
        }

        return $rules;
    }

    public function findActiveByModelKey(string $machineModelKey): array
    {
        $key = MachineWearComponentRule::normalizeModelKey($machineModelKey);
        if ($key === '') {
            return [];
        }

        $stmt = $this->pdo->prepare(
            "SELECT * FROM machine_wear_component_rules
              WHERE machine_model_key = :model_key
                AND is_active = TRUE
                AND deleted_at IS NULL
              ORDER BY component_code ASC"
        );
        $stmt->execute([':model_key' => $key]);

        return $this->hydrateAll($stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function findActiveByModelAndComponent(string $machineModelKey, string $componentCode): ?MachineWearComponentRule
    {
        $key = MachineWearComponentRule::normalizeModelKey($machineModelKey);
        $code = strtoupper(trim($componentCode));
        if ($key === '' || $code === '') {
            return null;
        }

        $stmt = $this->pdo->prepare(
            "SELECT * FROM machine_wear_component_rules
              WHERE machine_model_key = :model_key
                AND component_code = :component_code
                AND is_active = TRUE
                AND deleted_at IS NULL
              LIMIT 1"
        );
        $stmt->execute([':model_key' => $key, ':component_code' => $code]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return is_array($row) ? $this->hydrate($row) : null;
    }

    public function existsActiveDuplicate(string $machineModelKey, string $componentCode, ?int $excludeId = null): bool
    {
        $key = MachineWearComponentRule::normalizeModelKey($machineModelKey);
        $code = strtoupper(trim($componentCode));
        if ($key === '' || $code === '') {
            return false;
        }

        $sql = "SELECT 1
                  FROM machine_wear_component_rules
                 WHERE machine_model_key = :model_key
                   AND component_code = :component_code
                   AND is_active = TRUE
                   AND deleted_at IS NULL";
        $params = [':model_key' => $key, ':component_code' => $code];
        if ($excludeId !== null) {
            $sql .= ' AND id <> :exclude_id';
            $params[':exclude_id'] = $excludeId;
        }
        $sql .= ' LIMIT 1';

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);

        return $stmt->fetchColumn() !== false;
    }

    public function findAll(array $filters = []): array
    {
        [$where, $params] = $this->buildFilters($filters);
        $sql = 'SELECT * FROM machine_wear_component_rules' . $where
            . ' ORDER BY machine_model_key ASC, component_code ASC';

        $limit = isset($filters['limit']) ? max(1, (int)$filters['limit']) : null;
        $offset = isset($filters['offset']) ? max(0, (int)$filters['offset']) : 0;
        if ($limit !== null) {
            $sql .= ' LIMIT :limit OFFSET :offset';
        }

        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $name => $value) {
            $stmt->bindValue($name, $value, is_bool($value) ? PDO::PARAM_BOOL : PDO::PARAM_STR);
        }
        if ($limit !== null) {
            $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
            $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        }
        $stmt->execute();

        return $this->hydrateAll($stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function countAll(array $filters = []): int
    {
        [$where, $params] = $this->buildFilters($filters);
        $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM machine_wear_component_rules' . $where);
        $stmt->execute($params);

        return (int)$stmt->fetchColumn();
    }

    public function create(MachineWearComponentRule $rule): MachineWearComponentRule
    {
        if ($this->existsActiveDuplicate($rule->getMachineModelKey(), $rule->getComponentCode())) {
            throw UsageWearConflictException::duplicateRule(
                $rule->getMachineModelKey(),
                $rule->getComponentCode()
            );
        }

        $sql = '
            INSERT INTO machine_wear_component_rules (
                machine_model, machine_model_key, component_code, component_name,
                cycle_limit, warning_threshold_pct, max_interval_days, spare_part_id,
                notes, is_active, created_by, updated_by, deleted_at
            ) VALUES (
                :machine_model, :machine_model_key, :component_code, :component_name,
                :cycle_limit, :warning_threshold_pct, :max_interval_days, :spare_part_id,
                :notes, :is_active, :created_by, :updated_by, :deleted_at
            )
        ';

        try {
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute($this->ruleParams($rule));
        } catch (PDOException $exception) {
            if ((string)$exception->getCode() === '23505') {
                throw UsageWearConflictException::duplicateRule(
                    $rule->getMachineModelKey(),
                    $rule->getComponentCode()
                );
            }
            throw $exception;
        }

        $id = (int)$this->pdo->lastInsertId();
        $created = $this->findById($id);
        if ($created === null) {
            throw new RuntimeException('No se pudo recuperar la regla de desgaste recién creada.');
        }

        return $created;
    }

    public function update(MachineWearComponentRule $rule): MachineWearComponentRule
    {
        $id = $rule->getId();
        if ($id === null) {
            throw new InvalidArgumentException('La actualización exige una regla con identificador persistido.');
        }

        if ($rule->isActive()
            && $this->existsActiveDuplicate($rule->getMachineModelKey(), $rule->getComponentCode(), $id)) {
            throw UsageWearConflictException::duplicateRule(
                $rule->getMachineModelKey(),
                $rule->getComponentCode()
            );
        }

        $sql = '
            UPDATE machine_wear_component_rules
               SET machine_model = :machine_model,
                   machine_model_key = :machine_model_key,
                   component_code = :component_code,
                   component_name = :component_name,
                   cycle_limit = :cycle_limit,
                   warning_threshold_pct = :warning_threshold_pct,
                   max_interval_days = :max_interval_days,
                   spare_part_id = :spare_part_id,
                   notes = :notes,
                   is_active = :is_active,
                   updated_by = :updated_by,
                   deleted_at = :deleted_at,
                   updated_at = CURRENT_TIMESTAMP
             WHERE id = :id
        ';

        try {
            $params = $this->ruleParams($rule);
            unset($params[':created_by']);
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute($params + [':id' => $id]);
        } catch (PDOException $exception) {
            if ((string)$exception->getCode() === '23505') {
                throw UsageWearConflictException::duplicateRule(
                    $rule->getMachineModelKey(),
                    $rule->getComponentCode()
                );
            }
            throw $exception;
        }

        $updated = $this->findById($id);
        if ($updated === null) {
            throw new RuntimeException('No se pudo recuperar la regla de desgaste actualizada.');
        }

        return $updated;
    }

    public function deactivate(int $id, ?int $updatedBy, string $deletedAt): bool
    {
        if ($id <= 0) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            'UPDATE machine_wear_component_rules
                SET is_active = FALSE,
                    deleted_at = :deleted_at,
                    updated_by = :updated_by,
                    updated_at = CURRENT_TIMESTAMP
              WHERE id = :id
                AND is_active = TRUE
                AND deleted_at IS NULL'
        );
        $stmt->execute([
            ':deleted_at' => $deletedAt,
            ':updated_by' => $updatedBy,
            ':id' => $id,
        ]);

        return $stmt->rowCount() > 0;
    }

    public function activate(int $id, ?int $updatedBy = null): bool
    {
        if ($id <= 0) {
            return false;
        }

        $existing = $this->findById($id);
        if ($existing === null) {
            return false;
        }
        if ($this->existsActiveDuplicate($existing->getMachineModelKey(), $existing->getComponentCode())) {
            throw UsageWearConflictException::duplicateRule(
                $existing->getMachineModelKey(),
                $existing->getComponentCode()
            );
        }

        $stmt = $this->pdo->prepare(
            'UPDATE machine_wear_component_rules
                SET is_active = TRUE,
                    deleted_at = NULL,
                    updated_by = :updated_by,
                    updated_at = CURRENT_TIMESTAMP
              WHERE id = :id
                AND is_active = FALSE
                AND deleted_at IS NOT NULL'
        );
        $stmt->execute([
            ':updated_by' => $updatedBy,
            ':id' => $id,
        ]);

        return $stmt->rowCount() > 0;
    }

    /**
     * @return array{0: string, 1: array<string, mixed>}
     */
    private function buildFilters(array $filters): array
    {
        $clauses = [];
        $params = [];

        if (isset($filters['model_key']) && trim((string)$filters['model_key']) !== '') {
            $clauses[] = 'machine_model_key = :model_key';
            $params[':model_key'] = MachineWearComponentRule::normalizeModelKey((string)$filters['model_key']);
        }

        if (isset($filters['q']) && trim((string)$filters['q']) !== '') {
            $clauses[] = '(machine_model ILIKE :q OR component_code ILIKE :q OR component_name ILIKE :q)';
            $params[':q'] = '%' . trim((string)$filters['q']) . '%';
        }

        if (array_key_exists('is_active', $filters) && $filters['is_active'] !== null) {
            $clauses[] = 'is_active = :is_active';
            $params[':is_active'] = (bool)$filters['is_active'];
        }

        if (array_key_exists('exclude_obsolete', $filters) && $filters['exclude_obsolete']) {
            $clauses[] = 'is_active = TRUE AND deleted_at IS NULL';
        }

        return [$clauses === [] ? '' : ' WHERE ' . implode(' AND ', $clauses), $params];
    }

    /**
     * @return array<string, mixed>
     */
    private function ruleParams(MachineWearComponentRule $rule): array
    {
        return [
            ':machine_model' => $rule->getMachineModel(),
            ':machine_model_key' => $rule->getMachineModelKey(),
            ':component_code' => $rule->getComponentCode(),
            ':component_name' => $rule->getComponentName(),
            ':cycle_limit' => $rule->getCycleLimit(),
            ':warning_threshold_pct' => $rule->getWarningThresholdPct(),
            ':max_interval_days' => $rule->getMaxIntervalDays(),
            ':spare_part_id' => $rule->getSparePartId(),
            ':notes' => $rule->getNotes(),
            ':is_active' => $rule->isActive(),
            ':created_by' => $rule->getCreatedBy(),
            ':updated_by' => $rule->getUpdatedBy(),
            ':deleted_at' => $rule->getDeletedAt(),
        ];
    }

    /**
     * @param array<string, mixed> $row
     */
    private function hydrate(array $row): MachineWearComponentRule
    {
        return new MachineWearComponentRule(
            (int)$row['id'],
            (string)$row['machine_model'],
            (string)$row['component_code'],
            (string)$row['component_name'],
            (int)$row['cycle_limit'],
            (int)$row['warning_threshold_pct'],
            $row['max_interval_days'] !== null ? (int)$row['max_interval_days'] : null,
            $row['spare_part_id'] !== null ? (int)$row['spare_part_id'] : null,
            $row['notes'] !== null ? (string)$row['notes'] : null,
            (bool)$row['is_active'],
            $row['created_by'] !== null ? (int)$row['created_by'] : null,
            $row['updated_by'] !== null ? (int)$row['updated_by'] : null,
            $row['created_at'] !== null ? (string)$row['created_at'] : null,
            $row['updated_at'] !== null ? (string)$row['updated_at'] : null,
            $row['deleted_at'] !== null ? (string)$row['deleted_at'] : null
        );
    }

    /**
     * @param array<int, array<string, mixed>> $rows
     * @return list<MachineWearComponentRule>
     */
    private function hydrateAll(array $rows): array
    {
        return array_map(fn (array $row): MachineWearComponentRule => $this->hydrate($row), $rows);
    }
}
