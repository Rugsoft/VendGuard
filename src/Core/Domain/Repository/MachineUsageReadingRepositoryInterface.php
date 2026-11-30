<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use VendGuard\Core\Domain\Model\MachineUsageReading;

/**
 * MachineUsageReadingRepositoryInterface
 *
 * Contrato del libro mayor inmutable de lecturas del contador global de
 * servicios (Módulo 40, Tabla 56 `machine_usage_readings`, D2, RF-03, QA-2,
 * QA-3, QA-5, Art. III.3 y Art. V.1).
 *
 * Cada lectura nace `ACTIVE` y queda congelada desde el `INSERT`. La única
 * escritura admitida es la transición `ACTIVE` → `VOIDED` de una lectura
 * `MANUAL_*`, con motivo real, autor, nombre congelado y fecha. Las lecturas
 * anuladas y las fuera de orden no anclan la cadena de deltas.
 *
 * La idempotencia es triple: `(recorded_by, client_mutation_id)` para el
 * replay Offline M24, `dex_audit_id` para el volcado M39 y
 * `restock_visit_id` para la estimación M34. Las colisiones se resuelven en el
 * motor con `23505`; el reintento acotado del código es responsabilidad del
 * servicio de aplicación (QA-5).
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin dependencias de infraestructura.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface MachineUsageReadingRepositoryInterface
{
    public function findById(int $id): ?MachineUsageReading;

    public function findByReadingCode(string $readingCode): ?MachineUsageReading;

    public function findByClientMutationId(int $recordedBy, string $clientMutationId): ?MachineUsageReading;

    public function findByDexAuditId(int $dexAuditId): ?MachineUsageReading;

    public function findByRestockVisitId(int $restockVisitId): ?MachineUsageReading;

    /**
     * Lectura `ACTIVE` más reciente de la máquina, excluyendo las marcadas
     * `out_of_order`; es el ancla de la cadena de deltas.
     */
    public function findLatestActiveByMachine(int $machineId): ?MachineUsageReading;

    /**
     * Lectura exacta (`DEX_AUDIT` o `MANUAL_*`) más reciente de la máquina.
     */
    public function findLatestActiveExactByMachine(int $machineId): ?MachineUsageReading;

    /**
     * Historial paginado de la máquina, de más reciente a más antigua.
     *
     * Filtros admitidos: `status`, `source`, `from`, `to`, `limit` y `offset`.
     *
     * @param array<string, mixed> $filters
     * @return list<MachineUsageReading>
     */
    public function findHistoryByMachine(int $machineId, array $filters = []): array;

    /**
     * @param array<string, mixed> $filters
     */
    public function countHistoryByMachine(int $machineId, array $filters = []): int;

    /**
     * @throws \PDOException Si una clave de idempotencia ya está registrada
     *         (SQLSTATE `23505`).
     */
    public function create(MachineUsageReading $reading): MachineUsageReading;

    /**
     * Persiste la copia anulada. Devuelve `false` si la fila ya no estaba
     * `ACTIVE` o su fuente no era `MANUAL_*` (transición única y terminal).
     */
    public function void(MachineUsageReading $reading): bool;

    /**
     * Siguiente código anual libre, con formato `USR-AAAA-NNNN`.
     */
    public function nextReadingCode(int $year): string;

    /**
     * `true` si la lectura está enlazada a un volcado M39 que pasó a
     * `VOIDED`; la lectura permanece inmutable y Coordinación ve la marca
     * `source_dex_voided` (QA-3).
     */
    public function isSourceDexVoided(int $readingId): bool;
}
