<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use VendGuard\Core\Domain\Model\MachineComponentWearState;

/**
 * MachineComponentWearRepositoryInterface
 *
 * Contrato del estado vivo del desgaste por componente (Módulo 40, Tabla 57
 * `machine_component_wear_states`, D1–D4, QA-2, QA-4, Art. III.1 y V.1).
 *
 * Un estado solo participa en la evaluación si su regla sigue activa **y** su
 * `machine_model_key` coincide con el modelo actual de la máquina. Un cambio
 * de modelo o la baja de la regla no borra la fila: la excluye de los cálculos
 * y de los KPIs como estado obsoleto, conservando el historial.
 *
 * La inicialización base crea un estado `INITIAL_BASELINE` por regla activa del
 * modelo y es idempotente, de modo que una máquina nueva no arrastra el
 * histórico previo no monitorizado.
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin dependencias de infraestructura.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface MachineComponentWearRepositoryInterface
{
    public function findById(int $id): ?MachineComponentWearState;

    public function findByMachineAndRule(int $machineId, int $ruleId): ?MachineComponentWearState;

    /**
     * Todos los estados de la máquina, incluidos los obsoletos.
     *
     * @return list<MachineComponentWearState>
     */
    public function findByMachine(int $machineId): array;

    /**
     * Estados vigentes: regla activa y modelo de la máquina coincidente.
     *
     * @return list<MachineComponentWearState>
     */
    public function findActiveForMachine(int $machineId): array;

    /**
     * Estados vigentes de varias máquinas, agrupados por `machine_id`.
     * Una sola consulta acotada para la consola.
     *
     * @param list<int> $machineIds
     * @return array<int, list<MachineComponentWearState>>
     */
    public function findActiveForMachineIds(array $machineIds): array;

    /**
     * Estados excluidos de la evaluación por regla inactiva o cambio de modelo.
     *
     * @return list<MachineComponentWearState>
     */
    public function findObsoleteForMachine(int $machineId): array;

    public function create(MachineComponentWearState $state): MachineComponentWearState;

    /**
     * Actualización atómica de contadores, anclas y diferimiento.
     */
    public function update(MachineComponentWearState $state): bool;

    /**
     * Crea los estados que falten para las reglas activas del modelo actual,
     * sin tocar los existentes. Devuelve todos los estados de la máquina.
     *
     * @return list<MachineComponentWearState>
     */
    public function ensureBaselineForMachine(int $machineId): array;
}
