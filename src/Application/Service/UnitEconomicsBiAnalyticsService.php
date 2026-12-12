<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use VendGuard\Application\DTO\UnitEconomicsBiFilterDto;
use VendGuard\Application\DTO\UnitEconomicsBiReportDto;
use VendGuard\Core\Domain\Repository\UnitEconomicsBiRepositoryInterface;
use VendGuard\Core\Service\UnitEconomicsBiCalculator;

/**
 * UnitEconomicsBiAnalyticsService
 *
 * Caso de uso de lectura de la Cuenta de Explotación y Rentabilidad Real por
 * Máquina y Sede (Módulo 42; `RF-01.3`, `RF-02`, `RNF-02`, `Q2`, `Q3`, `QA-1`).
 *
 * No calcula: pide al repositorio las once lecturas agregadas —una por fuente y
 * los tres contadores/catálogos territoriales— y entrega el ensamblado
 * determinista a `UnitEconomicsBiCalculator`. Así el JSON de pantalla y el CSV
 * de auditoría consumen exactamente las mismas cifras, y el controlador no
 * necesita conocer ninguna regla de negocio.
 *
 * El orden de las lecturas es el del contrato y no se altera: cada consulta
 * agrega su tabla por `machine_id` y el cruce ocurre después, en memoria PHP
 * (`RNF-02`). Unir las siete fuentes en una sola sentencia multiplicaría las
 * filas `1:N` y falsearía importes, márgenes y contadores.
 *
 * Sin E/S, sin reloj y sin transacciones: es un caso de uso estrictamente de
 * solo lectura sobre registros históricos inmutables (Art. III.1).
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
final class UnitEconomicsBiAnalyticsService
{
    public function __construct(
        private readonly UnitEconomicsBiRepositoryInterface $repository
    ) {
    }

    /**
     * Ensambla el informe completo del filtro activo (`RF-01`).
     */
    public function buildReport(UnitEconomicsBiFilterDto $filter): UnitEconomicsBiReportDto
    {
        return UnitEconomicsBiCalculator::buildReport(
            $filter,
            $this->repository->fetchMachineCatalog($filter),
            $this->repository->fetchCashCollectionsByMachine($filter),
            $this->repository->fetchRestockProductCostsByMachine($filter),
            $this->repository->fetchReplacedPartsByMachine($filter),
            $this->repository->fetchWorkshopSavingsByMachine($filter),
            $this->repository->fetchDigitalRefundsByMachine($filter),
            $this->repository->fetchSanitarySpoilageByMachine($filter),
            $this->repository->fetchDexReferenceSalesByMachine($filter),
            $this->repository->countTerritorialSilentActiveMachines($filter),
            $this->repository->fetchAvailableFilters($filter),
            $this->repository->countTerritorialQuarantinedMachinesWithoutActivity($filter)
        );
    }
}
