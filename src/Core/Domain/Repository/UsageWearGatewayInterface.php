<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use VendGuard\Core\Domain\Model\PreventiveOrder;
use VendGuard\Core\Domain\Model\PreventiveOrderWearItem;

/**
 * UsageWearGatewayInterface
 *
 * Puerta de enlace transaccional del mantenimiento por desgaste (Módulo 40,
 * RNF-01, D3, Q3–Q5, QA-1, QA-4, QA-5, Art. II.2 y Art. III.3).
 *
 * `lockMachine()` abre la transacción corta del módulo: `SELECT ... FOR UPDATE
 * OF m` sobre `machines` serializa dos ingestas simultáneas antes de calcular
 * un delta o de crear/anexar una orden. El resto de métodos devuelve hechos
 * ajenos ya resueltos —perímetro M17/M31/M37 del actor, avería térmica abierta
 * `TEMPERATURE_COLD`, stock M18, estado del `.dex` M39 y de la visita M34— sin
 * decidir reglas de negocio.
 *
 * La orden `USAGE_WEAR` se reutiliza de `preventive_orders`, pero nunca se
 * mezcla con el ciclo sanitario: las búsquedas y escrituras de esta puerta
 * excluyen explícitamente `ROUTINE`/`REINSPECTION`/`MANUAL_EXTRA`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin dependencias de infraestructura.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface UsageWearGatewayInterface
{
    /**
     * Bloquea la fila de la máquina y devuelve su contexto operativo.
     *
     * @return array<string, mixed>|null
     */
    public function lockMachine(int $machineId): ?array;

    /**
     * Perímetro del actor sobre la máquina: rol, nombre, cobertura vigente de
     * Reponedor/Técnico y avería térmica abierta.
     *
     * @return array<string, mixed>|null
     */
    public function findActorPerimeter(int $userId, int $machineId): ?array;

    /**
     * Estado del volcado `.dex` enlazado, incluida la marca `is_voided`.
     *
     * @return array<string, mixed>|null
     */
    public function findDexAuditState(int $dexAuditId): ?array;

    /**
     * Estado de la visita M34 que respalda una estimación.
     *
     * @return array<string, mixed>|null
     */
    public function findRestockVisitState(int $restockVisitId): ?array;

    /**
     * Bloquea los destinos M34/M35/M16 que una lectura manual pretende enlazar
     * y los devuelve solo si pertenecen a la máquina. Un `null` por destino
     * significa inexistente, borrado (incidencia) o de otra máquina.
     *
     * @return array{
     *     restock_visit: array<string, mixed>|null,
     *     cash_collection: array<string, mixed>|null,
     *     incident: array<string, mixed>|null
     * }
     */
    public function lockReadingLinkTargets(
        int $machineId,
        ?int $restockVisitId,
        ?int $cashCollectionId,
        ?int $incidentId
    ): array;

    /**
     * Unidades disponibles del repuesto en la furgoneta del técnico (M18);
     * `null` si no hay fila para la pareja.
     */
    public function findVanStockQuantity(int $technicianId, int $sparePartId): ?int;

    /**
     * Repuesto activo del catálogo M06 (`is_active = TRUE AND deleted_at IS
     * NULL`), o `null` si no existe o está dado de baja.
     *
     * @return array<string, mixed>|null
     */
    public function findActiveSparePart(int $sparePartId): ?array;

    /**
     * Máquinas activas cuyo modelo normalizado coincide con la clave M28.
     *
     * @return list<int>
     */
    public function findActiveMachineIdsByModelKey(string $machineModelKey): array;

    /**
     * `true` si la visita M34 tiene una visita `COMPLETED` anterior de la misma
     * máquina; la primera visita no genera estimación (QA-3).
     */
    public function hasPreviousCompletedRestockVisit(int $restockVisitId): bool;

    /**
     * Ítems de la visita COMPLETED inmediatamente anterior de la misma máquina,
     * con el `unit_type` vigente de cada producto (RF-03.3, Q1, QA-3).
     *
     * @return array{visit_id:int, items:list<array{product_id:int, slot_code:string|null, qty_after:int, unit_type:string}>}|null
     */
    public function findPreviousCompletedRestockVisitItems(int $restockVisitId): ?array;

    /**
     * Carriles vaciados por una retirada de lote resuelta entre la visita
     * anterior y la actual (M41, QA-8).
     *
     * @return list<string> Códigos de carril normalizados en mayúsculas.
     */
    public function findRecallEmptiedSlotCodesBetweenVisits(int $previousVisitId, int $currentVisitId): array;

    /**
     * `true` si la visita M34 ya tiene una lectura manual vinculada en el mismo
     * acto y vigente; en ese caso no se genera el respaldo estimado (RF-03.3,
     * QA-3).
     */
    public function hasManualUsageReadingForRestockVisit(int $restockVisitId): bool;

    /**
     * `true` si la visita M34 ya tiene una lectura exacta `ACTIVE` y vigente
     * dentro de su ventana `started_at..completed_at`. Cubre lecturas DEX y
     * manuales, estén o no vinculadas por `restock_visit_id`, para que el
     * respaldo estimado no sume ciclos provisionales sobre el mismo acto
     * (RF-03.3, QA-3).
     */
    public function hasExactUsageReadingForRestockVisit(int $restockVisitId): bool;

    /**
     * Orden `USAGE_WEAR` abierta de la máquina. Incluye `EXPIRED` (admite
     * anexión y reclamo) y excluye `IN_INSPECTION`, `COMPLETED` y `CANCELLED`.
     */
    public function findActiveUsageWearOrder(int $machineId): ?PreventiveOrder;

    /**
     * Orden `USAGE_WEAR` viva de la máquina, incluyendo `IN_INSPECTION`.
     */
    public function findOpenUsageWearOrder(int $machineId): ?PreventiveOrder;

    /**
     * Orden `USAGE_WEAR` en `IN_INSPECTION`, si existe.
     */
    public function findUsageWearOrderInInspection(int $machineId): ?PreventiveOrder;

    /**
     * Ítems de una orden `USAGE_WEAR`, en orden de creación.
     *
     * @return list<PreventiveOrderWearItem>
     */
    public function findWearItemsByOrder(int $orderId): array;

    public function findWearItemById(int $wearItemId): ?PreventiveOrderWearItem;

    /**
     * Persiste el dictamen único de un ítem que siga `PENDING`.
     */
    public function updateWearItem(PreventiveOrderWearItem $item): bool;

    /**
     * Contexto de máquina sin bloquear la fila, para lecturas de consola.
     *
     * @return array<string, mixed>|null
     */
    public function findMachine(int $machineId): ?array;

    /**
     * Máquinas activas con al menos un estado de desgaste.
     *
     * @return list<int>
     */
    public function findMachineIdsWithWearStates(): array;

    /**
     * Contextos operativos de varias máquinas, indexados por `machine_id`.
     * Una sola consulta acotada para la consola; no bloquea filas.
     *
     * @param list<int> $machineIds
     * @return array<int, array<string, mixed>>
     */
    public function findMachinesByIds(array $machineIds): array;

    /**
     * Órdenes `USAGE_WEAR` abiertas de varias máquinas, indexadas por
     * `machine_id`. Incluye `IN_INSPECTION` y excluye las canceladas.
     *
     * @param list<int> $machineIds
     * @return array<int, PreventiveOrder>
     */
    public function findOpenUsageWearOrdersByMachineIds(array $machineIds): array;

    /**
     * Anexa ítems a una orden `USAGE_WEAR` de forma idempotente por
     * `(preventive_order_id, rule_id)`. Devuelve las filas realmente insertadas.
     *
     * @param list<PreventiveOrderWearItem> $items
     */
    public function appendWearItems(int $orderId, array $items): int;

    /**
     * Cierra la orden `USAGE_WEAR` con `result = NULL` y sella `completed_at`.
     * El ciclo sanitario no se toca: una orden `ROUTINE` devuelve `false`.
     */
    public function completeUsageWearOrder(int $orderId, ?int $linkedIncidentId = null, ?string $notes = null): bool;

    /**
     * Cancelación lógica de una orden `USAGE_WEAR` no iniciada, con motivo
     * real y `deleted_at`. Los ítems los ajusta el servicio de aplicación.
     */
    public function cancelUsageWearOrder(int $orderId, string $reason): bool;

    /**
     * Cancela una orden `USAGE_WEAR` por traslado de máquina y cierra sus ítems
     * `PENDING` como `DEFERRED` en la misma sentencia. No modifica
     * `machine_component_wear_states`: los ciclos viajan intactos y la
     * re-evaluación en destino puede volver a disparar la alerta.
     */
    public function cancelUsageWearOrderForTransfer(int $orderId, string $reason): bool;
}
