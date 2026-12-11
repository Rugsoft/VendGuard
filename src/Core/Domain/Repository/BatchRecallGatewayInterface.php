<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

/**
 * BatchRecallGatewayInterface
 *
 * Puerta de enlace transaccional de la retirada sanitaria (Módulo 41, RF-02–RF-06,
 * RNF-01, D3, D4, Q1–Q6, QA-1, QA-3, QA-5, QA-9, Art. II y Art. III.3).
 *
 * Concentra las consultas del doble radar, los cerrojos `FOR UPDATE` ordenados por
 * `id ASC`, los hechos ajenos que el servicio no debe reinterpretar (cobertura
 * M31/M37, avería `L2_SAT`, episodios previos) y las escrituras atómicas de
 * vaciado (`Q3=A`), saldo de furgoneta y línea M33.
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin dependencias de infraestructura.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface BatchRecallGatewayInterface
{
    /**
     * Máquinas alcanzadas por el doble radar, con sus carriles.
     *
     * @return list<array{
     *     machine_id:int,
     *     machine_code:string,
     *     location_id:int,
     *     location_name:string,
     *     sanitary_status:string,
     *     is_seasonal_pause:bool,
     *     is_blocked_no_access:bool,
     *     covering_restocker_id:int|null,
     *     slot_code:string,
     *     estimated_units:int,
     *     impact_origin:string
     * }>
     */
    public function findRadarCandidates(int $productId, string $batchCode): array;

    /**
     * @return list<array<string, mixed>>
     */
    public function findVanStockCandidates(int $productId, string $batchCode): array;

    /**
     * @return list<array<string, mixed>>
     */
    public function findLoadingOrderItemCandidates(int $productId, string $batchCode): array;

    /**
     * Reponedor que cubre hoy la máquina (desvío M37 o zona M31), o `null`.
     */
    public function findMachineCoverage(int $machineId): ?int;

    /**
     * Contexto de la máquina sin bloquear.
     *
     * @return array<string, mixed>|null
     */
    public function findMachineContext(int $machineId): ?array;

    /**
     * Bloquea la máquina (`FOR UPDATE OF m`) y devuelve su contexto, incluido
     * `machine_type` para validar el techo térmico de reapertura (M29).
     *
     * @return array<string, mixed>|null
     */
    public function lockMachine(int $machineId): ?array;

    /**
     * Bloquea varias máquinas en orden estricto de id.
     *
     * @param list<int> $machineIds
     * @return list<array<string, mixed>>
     */
    public function lockMachines(array $machineIds): array;

    /**
     * @return array<string, mixed>|null
     */
    public function lockCampaign(int $campaignId): ?array;

    /**
     * @return array<string, mixed>|null
     */
    public function lockVanStock(int $vanStockId): ?array;

    /**
     * @return array<string, mixed>|null
     */
    public function lockLoadingOrder(int $orderId): ?array;

    /**
     * Avería correctiva abierta `L2_SAT` (o `NULL` legado): bloquea el
     * levantamiento (Q6=A). Un aviso `L1_RESTOCKER` no bloquea.
     */
    public function hasOpenL2SatIncident(int $machineId): bool;

    /**
     * Episodios M29 previos ajenos al recall para vincularlos al Acta (QA-1).
     *
     * @return list<array<string, mixed>>
     */
    public function findPriorNonRecallQuarantineEpisodes(int $machineId): array;

    public function setMachineSanitaryStatus(int $machineId, string $sanitaryStatus): bool;

    /**
     * Vacía los carriles indicados a 0 / NULL / NULL (Q3=A).
     *
     * @param list<string> $slotCodes
     */
    public function vacuumSlots(int $machineId, array $slotCodes): int;

    public function zeroVanStock(int $vanStockId): bool;

    public function countRemainingActiveOrderItems(int $orderId): int;

    /**
     * Cancela la orden M33 completa con motivo real.
     */
    public function cancelLoadingOrder(int $orderId, int $userId, string $reason, string $cancelledAt): bool;
}
