<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use VendGuard\Core\Domain\Model\BatchRecallCampaign;

/**
 * BatchRecallCampaignRepositoryInterface
 *
 * Contrato de persistencia del expediente maestro de retirada (Módulo 41,
 * Tabla 59, RF-01.2, RF-02, RF-07, D2, QA-4, Art. III.3 y Art. V.4).
 *
 * La numeración `RET-AAAA-NNNN` se reserva dentro de la transacción de activación
 * con `pg_advisory_xact_lock`; la unicidad parcial de campaña `ACTIVE` por
 * `(product_id, batch_code)` la impone el motor y se traduce a `409`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin dependencias de infraestructura.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface BatchRecallCampaignRepositoryInterface
{
    /**
     * Reserva el siguiente código correlativo del año. Debe invocarse dentro de
     * una transacción: el cerrojo es `pg_advisory_xact_lock`.
     */
    public function reserveNextRecallCode(int $year): string;

    /**
     * Inserta la campaña y devuelve la entidad con id y sellos del motor.
     * Reintenta de forma acotada una colisión `23505` del código.
     */
    public function create(BatchRecallCampaign $campaign): BatchRecallCampaign;

    public function findById(int $campaignId): ?BatchRecallCampaign;

    public function findByRecallCode(string $recallCode): ?BatchRecallCampaign;

    public function findActiveByProductBatch(int $productId, string $batchCode): ?BatchRecallCampaign;

    /**
     * Campaña que bloquea el lote (`ACTIVE` o `CLOSED`), si existe.
     */
    public function findBlockingByProductBatch(int $productId, string $batchCode): ?BatchRecallCampaign;

    /**
     * Listado de Coordinación con filtros y contadores de objetivos.
     *
     * @param array<string, mixed> $filters
     * @return list<array<string, mixed>>
     */
    public function listCampaigns(array $filters = [], int $limit = 50, int $offset = 0): array;

    /**
     * @param array<string, mixed> $filters
     */
    public function countCampaigns(array $filters = []): int;

    /**
     * Los cuatro KPIs globales de la consola (el importe es exclusivo de
     * Coordinación, Art. V.4).
     *
     * @return array{active_campaigns:int, quarantined_machines:int, pending_van_targets:int, total_estimated_loss_eur:float}
     */
    public function kpis(): array;

    public function countPendingTargets(int $campaignId): int;

    public function countResolvedTargets(int $campaignId): int;

    /**
     * Persiste el estado terminal de una campaña solo si sigue `ACTIVE`.
     */
    public function updateStatus(BatchRecallCampaign $campaign): bool;
}
