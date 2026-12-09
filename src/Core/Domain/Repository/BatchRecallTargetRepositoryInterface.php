<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;

/**
 * BatchRecallTargetRepositoryInterface
 *
 * Contrato de persistencia de los objetivos de retirada (Módulo 41, Tablas 60 y
 * 61, RF-02–RF-05, RF-07, Q1–Q3, QA-3, QA-4, Art. III.3).
 *
 * Los objetivos nacen `PENDING` y solo el servicio los resuelve o libera. La
 * inmutabilidad por etapas la impone el motor; el repositorio usa `WHERE status =
 * 'PENDING'` para no reescribir una fila ya cerrada.
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin dependencias de infraestructura.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface BatchRecallTargetRepositoryInterface
{
    public function insertMachineTarget(BatchRecallMachineTarget $target): BatchRecallMachineTarget;

    public function insertVanTarget(BatchRecallVanTarget $target): BatchRecallVanTarget;

    public function findMachineTargetById(int $targetId): ?BatchRecallMachineTarget;

    public function findVanTargetById(int $targetId): ?BatchRecallVanTarget;

    /**
     * @return list<BatchRecallMachineTarget>
     */
    public function findMachineTargetsByCampaign(int $campaignId): array;

    /**
     * @return list<BatchRecallVanTarget>
     */
    public function findVanTargetsByCampaign(int $campaignId): array;

    /**
     * Objetivos `PENDING` de campañas `ACTIVE` en la máquina, ordenados por
     * `campaign_id ASC` (Q1=A, RNF-01).
     *
     * @return list<BatchRecallMachineTarget>
     */
    public function findPendingMachineTargetsByMachine(int $machineId): array;

    /**
     * @return list<BatchRecallMachineTarget>
     */
    public function findPendingMachineTargetsByCampaign(int $campaignId): array;

    /**
     * @return list<BatchRecallVanTarget>
     */
    public function findPendingVanTargetsByCampaign(int $campaignId): array;

    /**
     * @return list<BatchRecallVanTarget>
     */
    public function findPendingVanTargetsByRestocker(int $restockerId): array;

    /**
     * Objetivos de máquina vinculados al acta M29 (QA-4).
     *
     * @return list<BatchRecallMachineTarget>
     */
    public function findMachineTargetsBySpoilageRecordId(int $spoilageRecordId): array;

    /**
     * Objetivos `PENDING` de línea de carga de la orden M33 (cierre por cancelación).
     *
     * @return list<BatchRecallVanTarget>
     */
    public function findPendingVanTargetsByOrderId(int $orderId): array;

    /**
     * Resuelve el objetivo solo si sigue `PENDING`.
     */
    public function resolveMachineTarget(BatchRecallMachineTarget $target): bool;

    public function resolveVanTarget(BatchRecallVanTarget $target): bool;

    /**
     * Ajuste contable QA-4 sobre un objetivo `RESOLVED` con unidades.
     */
    public function updateMachineTargetLoss(int $targetId, float $estimatedLossEur): bool;

    /**
     * Libera por cancelación todos los objetivos `PENDING` de la campaña.
     * Devuelve las filas afectadas.
     */
    public function releaseByCampaign(int $campaignId): int;

    /**
     * Baja lógica de una línea de carga (`Q2=A`, `QA-5`). Devuelve la orden.
     */
    public function deactivateLoadingOrderItem(int $itemId): ?int;

    /**
     * Líneas activas con cantidad viva en la orden.
     */
    public function countActiveLoadingOrderItems(int $orderId): int;
}
