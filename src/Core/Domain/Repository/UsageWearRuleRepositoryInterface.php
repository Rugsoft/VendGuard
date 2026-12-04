<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use VendGuard\Core\Domain\Model\MachineWearComponentRule;

/**
 * UsageWearRuleRepositoryInterface
 *
 * Contrato de persistencia de las reglas de desgaste por modelo (Módulo 40,
 * Tabla 55 `machine_wear_component_rules`, RF-02, D1, QA-4, Art. III.1 y
 * Art. III.3).
 *
 * La identidad funcional de una regla viva es `(machine_model_key,
 * component_code)`: el alta y la reactivación comprueban el duplicado activo y
 * lo traducen a `409 WEAR_RULE_ALREADY_EXISTS` sin borrar nunca la fila
 * histórica. La baja es lógica y conserva los snapshots de las órdenes ya
 * emitidas.
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin dependencias de infraestructura.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface UsageWearRuleRepositoryInterface
{
    public function findById(int $id): ?MachineWearComponentRule;

    /**
     * Reglas por identificador, indexadas por `id`; una sola consulta.
     *
     * @param list<int> $ids
     * @return array<int, MachineWearComponentRule>
     */
    public function findByIds(array $ids): array;

    /**
     * Reglas vivas del modelo, ordenadas por código de componente.
     *
     * @return list<MachineWearComponentRule>
     */
    public function findActiveByModelKey(string $machineModelKey): array;

    /**
     * Regla viva de la pareja modelo/componente, con el código normalizado a
     * mayúsculas; `null` si no existe o está dada de baja.
     */
    public function findActiveByModelAndComponent(string $machineModelKey, string $componentCode): ?MachineWearComponentRule;

    /**
     * Duplicado activo de la pareja, excluyendo opcionalmente la propia regla
     * que se está editando.
     */
    public function existsActiveDuplicate(string $machineModelKey, string $componentCode, ?int $excludeId = null): bool;

    /**
     * Listado administrativo de Coordinación.
     *
     * Filtros admitidos: `model_key`, `q` (modelo, código o nombre),
     * `is_active`, `limit` y `offset`.
     *
     * @param array<string, mixed> $filters
     * @return list<MachineWearComponentRule>
     */
    public function findAll(array $filters = []): array;

    /**
     * @param array<string, mixed> $filters
     */
    public function countAll(array $filters = []): int;

    /**
     * @throws \VendGuard\Core\Domain\Exception\UsageWearConflictException Si
     *         la pareja modelo/componente ya tiene una regla viva.
     */
    public function create(MachineWearComponentRule $rule): MachineWearComponentRule;

    public function update(MachineWearComponentRule $rule): MachineWearComponentRule;

    /**
     * Baja lógica: `is_active = FALSE` y `deleted_at` en la misma escritura.
     */
    public function deactivate(int $id, ?int $updatedBy, string $deletedAt): bool;

    /**
     * Reactivación de una regla con baja lógica, conservando su historial.
     */
    public function activate(int $id, ?int $updatedBy = null): bool;
}
