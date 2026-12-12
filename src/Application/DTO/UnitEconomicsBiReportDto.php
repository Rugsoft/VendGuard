<?php

declare(strict_types=1);

namespace VendGuard\Application\DTO;

use JsonSerializable;

/**
 * UnitEconomicsBiReportDto
 *
 * Proyección inmutable de la Cuenta de Explotación y Rentabilidad Real por
 * Máquina y Sede (Módulo 42; contrato técnico §2.1, `RF-01`–`RF-06`).
 *
 * El DTO no calcula nada: transporta los ocho bloques que
 * `UnitEconomicsBiCalculator` ha ensamblado y `UnitEconomicsBiAnalyticsService`
 * publica, de modo que el controlador solo tenga que serializarlos y
 * `UnitEconomicsBiExportService` pueda reutilizar exactamente las mismas cifras
 * que la pantalla. Dos cálculos distintos para el JSON y el CSV acabarían
 * discrepando, y el CSV es un documento de auditoría (`Art. III.3`).
 *
 * Bloques, en el orden del contrato:
 *
 *   1. `filters`: ventana, territorio y catálogos aplicados.
 *   2. `available_filters`: zonas, sedes con `zone_id`, tipologías y estados.
 *   3. `summary`: P&L global, contadores filtrados y contadores territoriales
 *      (`Q2`, `Q3`, `QA-1`).
 *   4. `charts`: descomposición P&L y Top 10 de máquinas auditadas (`QA-4`).
 *   5. `by_machine`: cuenta unitaria con semáforo, sugerencia, alerta sanitaria
 *      y referencia `.dex` (`Q4`, `Q5`, `QA-6`).
 *   6. `by_model`, `by_location` y `by_zone`: sumas aditivas exactas con el
 *      margen porcentual recalculado sobre los totales del grupo (`C4`).
 *
 * Dogma Vanilla: PHP 8.2+ puro, propiedades `readonly`, sin dependencias.
 * Dualismo Lingüístico: código en inglés, claves del contrato en castellano.
 */
final class UnitEconomicsBiReportDto implements JsonSerializable
{
    /**
     * @param array{from: string, to: string, zone_id: int|null, location_id: int|null, machine_type: string|null, profitability_status: string|null} $filters
     * @param array{zones: list<array<string, mixed>>, locations: list<array<string, mixed>>, machine_types: list<string>, profitability_statuses: list<string>} $availableFilters
     * @param array<string, int|float|null> $summary
     * @param array<string, mixed> $charts
     * @param list<array<string, mixed>> $byMachine
     * @param list<array<string, mixed>> $byModel
     * @param list<array<string, mixed>> $byLocation
     * @param list<array<string, mixed>> $byZone
     */
    public function __construct(
        private readonly array $filters,
        private readonly array $availableFilters,
        private readonly array $summary,
        private readonly array $charts,
        private readonly array $byMachine,
        private readonly array $byModel,
        private readonly array $byLocation,
        private readonly array $byZone
    ) {
    }

    /**
     * @return array{from: string, to: string, zone_id: int|null, location_id: int|null, machine_type: string|null, profitability_status: string|null}
     */
    public function filters(): array
    {
        return $this->filters;
    }

    /**
     * @return array{zones: list<array<string, mixed>>, locations: list<array<string, mixed>>, machine_types: list<string>, profitability_statuses: list<string>}
     */
    public function availableFilters(): array
    {
        return $this->availableFilters;
    }

    /**
     * @return array<string, int|float|null>
     */
    public function summary(): array
    {
        return $this->summary;
    }

    /**
     * @return array<string, mixed>
     */
    public function charts(): array
    {
        return $this->charts;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function byMachine(): array
    {
        return $this->byMachine;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function byModel(): array
    {
        return $this->byModel;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function byLocation(): array
    {
        return $this->byLocation;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function byZone(): array
    {
        return $this->byZone;
    }

    /**
     * Payload completo del contrato §2.1, bloque a bloque y en su orden.
     *
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'filters' => $this->filters,
            'available_filters' => $this->availableFilters,
            'summary' => $this->summary,
            'charts' => $this->charts,
            'by_machine' => $this->byMachine,
            'by_model' => $this->byModel,
            'by_location' => $this->byLocation,
            'by_zone' => $this->byZone,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function jsonSerialize(): array
    {
        return $this->toArray();
    }
}
