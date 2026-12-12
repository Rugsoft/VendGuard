<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use VendGuard\Application\DTO\UnitEconomicsBiFilterDto;

/**
 * UnitEconomicsBiRepositoryInterface
 *
 * Contrato de lectura agregada de la Cuenta de Explotación y Rentabilidad Real
 * por Máquina y Sede (Módulo 42; `RF-01`–`RF-04`, `RNF-01`, `RNF-02`, `C1`,
 * `C2`, `Q2`, `Q3`, `Q5`, `Q6`, `QA-5`, `QA-6`, Art. II, Art. III, Art. IV).
 *
 * **Solo lee.** No existe aquí ningún método de escritura, ninguna migración y
 * ninguna vista materializada: el esquema canónico permanece intacto en
 * 61 tablas, 67 tipos `ENUM` y 38 migraciones (`RNF-01`, Art. IV).
 *
 * **Una consulta por fuente (`RNF-02`).** Cada método devuelve los agregados de
 * una sola tabla agrupados por `machine_id`, y `UnitEconomicsBiCalculator` los
 * cruza en memoria PHP. Unir arqueos, líneas de carga, repuestos, taller,
 * reintegros, actas sanitarias y volcados `.dex` en una sola sentencia
 * multiplicaría las filas `1:N` y falsearía todos los importes.
 *
 * **Ventana (`C1`).** Todas las fuentes se filtran por el intervalo semiabierto
 * `[fromAt, toExclusiveAt)` que resuelve `UnitEconomicsBiFilterDto`, cada una
 * por su fecha operativa: `collected_at`, `completed_at`, `installed_at`,
 * `resolved_at`, `paid_at`, `created_at` y `captured_at`.
 *
 * **Reglas materializadas en SQL.**
 *
 *   - `M35`: solo `RECONCILED_OK` y `DISCREPANCY_FLAGGED` suman ingreso;
 *     `SEALED_IN_ROUTE` y `DELIVERED_TO_VAULT` solo cuentan como pendientes.
 *   - `M34`: solo visitas `COMPLETED`; `ABORTED_THERMAL_BREACH` queda fuera del
 *     coste de producto cargado (Art. II).
 *   - `M06`: correctivo y preventivo, por `installed_at`.
 *   - `M27`: solo `REFURBISHED_RESTORED`, por `resolved_at`.
 *   - `M08`: solo `PAID_DIGITAL`, con `paid_at IS NOT NULL`, viva y no borrada;
 *     `COALESCE(paid_amount, 0.00)` (`QA-6`).
 *   - `M29`/`M41`: separación por `quarantine_origin = 'BATCH_RECALL'`.
 *   - `M39`: solo `ACTIVE`, con `delta_sales_eur IS NOT NULL` y
 *     `out_of_order_sync = FALSE`; `BOOL_OR(counter_reset_detected)` (`Q5`).
 *
 * **Bajas lógicas (`C2`, Art. III).** Ningún agregado filtra `is_active` ni
 * `deleted_at` de máquinas, sedes o zonas: una entidad dada de baja con
 * actividad en la ventana entra y publica `is_active = false`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface UnitEconomicsBiRepositoryInterface
{
    /**
     * Catálogo de máquinas con actividad en la ventana (`RF-04.1`, `QA-5`).
     *
     * Incluye toda máquina con al menos una fila en cualquiera de las siete
     * fuentes del periodo, incluidas las que solo tienen una bolsa `M35`
     * pendiente o un `.dex` `M39` elegible. Las máquinas activas sin pausa
     * estacional y sin movimientos no aparecen aquí: se cuentan aparte en
     * `countTerritorialSilentActiveMachines()` (`Q3`).
     *
     * @return list<array{
     *   machine_id: int,
     *   machine_code: string,
     *   machine_type: string,
     *   model: string,
     *   location_id: int|null,
     *   location_name: string|null,
     *   location_is_active: bool,
     *   zone_id: int|null,
     *   zone_name: string|null,
     *   zone_is_active: bool,
     *   is_active: bool,
     *   is_seasonal_pause: bool,
     *   sanitary_status: string|null
     * }>
     */
    public function fetchMachineCatalog(UnitEconomicsBiFilterDto $filter): array;

    /**
     * Arqueos `M35` por máquina (`D1`, `Q2`).
     *
     * @return list<array{
     *   machine_id: int,
     *   vault_revenue_eur: float,
     *   reconciled_collections_count: int,
     *   pending_vault_collections_count: int,
     *   cash_discrepancy_net_eur: float,
     *   cash_discrepancy_abs_eur: float
     * }>
     */
    public function fetchCashCollectionsByMachine(UnitEconomicsBiFilterDto $filter): array;

    /**
     * Producto cargado y merma comercial `M34` por máquina (`D2`, `QA-3`).
     *
     * @return list<array{
     *   machine_id: int,
     *   loaded_product_cost_eur: float,
     *   commercial_spoilage_eur: float
     * }>
     */
    public function fetchRestockProductCostsByMachine(UnitEconomicsBiFilterDto $filter): array;

    /**
     * Repuestos SAT `M06` por máquina, correctivos y preventivos (`D2`).
     *
     * @return list<array{machine_id: int, sat_replaced_parts_cost_eur: float}>
     */
    public function fetchReplacedPartsByMachine(UnitEconomicsBiFilterDto $filter): array;

    /**
     * Ahorro neto de taller `M27` por máquina (`D2`, `Q1`).
     *
     * @return list<array{machine_id: int, workshop_net_savings_eur: float}>
     */
    public function fetchWorkshopSavingsByMachine(UnitEconomicsBiFilterDto $filter): array;

    /**
     * Reintegros digitales pagados `M08` por máquina (`D2`, `QA-6`).
     *
     * @return list<array{machine_id: int, digital_refunds_paid_eur: float}>
     */
    public function fetchDigitalRefundsByMachine(UnitEconomicsBiFilterDto $filter): array;

    /**
     * Merma sanitaria `M29` y retirada de lote `M41` por máquina (`D2`, `QA-3`).
     *
     * @return list<array{
     *   machine_id: int,
     *   sanitary_spoilage_eur: float,
     *   batch_recall_spoilage_eur: float
     * }>
     */
    public function fetchSanitarySpoilageByMachine(UnitEconomicsBiFilterDto $filter): array;

    /**
     * Referencia de ventas `.dex` `M39` por máquina (`D1`, `Q5`).
     *
     * Solo incluye máquinas con al menos un volcado elegible con
     * `delta_sales_eur` no nulo.
     *
     * @return list<array{
     *   machine_id: int,
     *   dex_reference_sales_eur: float,
     *   dex_has_counter_reset_warning: bool
     * }>
     */
    public function fetchDexReferenceSalesByMachine(UnitEconomicsBiFilterDto $filter): array;

    /**
     * Máquinas activas sin pausa estacional y sin ningún movimiento (`Q3`).
     *
     * Cuenta el ámbito territorial (`zone_id`, `location_id`, `machine_type`) y
     * es inmune a `profitability_status`, que el dominio aplica después.
     */
    public function countTerritorialSilentActiveMachines(UnitEconomicsBiFilterDto $filter): int;

    /**
     * Máquinas en cuarentena sin actividad en la ventana (`QA-1`), incluidas
     * las que tienen baja lógica (`is_active = FALSE` o `deleted_at IS NOT NULL`).
     *
     * El resumen ya cuenta las máquinas con actividad que están en
     * `QUARANTINE` o tienen merma `M29`/`M41`. Esta consulta añade las que
     * están en cuarentena pero no registraron ningún movimiento en el periodo,
     * para que el aviso sanitario no las oculte. Son conjuntos disjuntos: una
     * máquina con actividad ya viaja en el catálogo y no se cuenta aquí.
     *
     * El ámbito es el territorial (`zone_id`, `location_id`, `machine_type`) y
     * es inmune a `profitability_status`.
     */
    public function countTerritorialQuarantinedMachinesWithoutActivity(UnitEconomicsBiFilterDto $filter): int;

    /**
     * Catálogos estables de filtros (`QA-6`).
     *
     * Incluye las entidades activas, las inactivas con actividad en la ventana y
     * la entidad seleccionada si existe. `locations` publica `zone_id` para la
     * cascada en cliente.
     *
     * @return array{
     *   zones: list<array{id: int, code: string, name: string, is_active: bool}>,
     *   locations: list<array{id: int, site_code: string, name: string, zone_id: int|null, is_active: bool}>,
     *   machine_types: list<string>,
     *   profitability_statuses: list<string>
     * }
     */
    public function fetchAvailableFilters(UnitEconomicsBiFilterDto $filter): array;
}
