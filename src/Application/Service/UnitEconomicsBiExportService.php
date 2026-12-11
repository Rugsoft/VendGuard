<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use DateTimeImmutable;
use DateTimeZone;
use VendGuard\Application\DTO\UnitEconomicsBiFilterDto;
use VendGuard\Application\DTO\UnitEconomicsBiReportDto;
use VendGuard\Core\Domain\Model\AuditEvent;

/**
 * UnitEconomicsBiExportService
 *
 * Exportación CSV multi-sección de la Cuenta de Explotación y Rentabilidad Real
 * por Máquina y Sede (Módulo 42; `RF-06.2`, `D5`, `C5`, `QA-1`, `QA-2`, `QA-6`,
 * Art. III.3 y Art. V.4).
 *
 * Reutiliza el mismo `UnitEconomicsBiReportDto` que publica la API: el CSV es un
 * documento de auditoría y no puede discrepar del JSON que vio Coordinación.
 *
 * Garantías que concentra:
 *
 *   1. **Excel español:** BOM UTF-8 (`\xEF\xBB\xBF`) y separador `;`.
 *   2. **Cinco secciones siempre presentes,** incluso sin filas operativas:
 *      resumen P&L y metadatos, máquinas, modelos, sedes y zonas (`C5`).
 *   3. **Confidencialidad Art. V.4:** aviso interno en la cabecera y en la
 *      Sección 1; los importes y márgenes solo los ve `COORDINATOR`.
 *   4. **Contadores territoriales en la Sección 1:** bolsas pendientes, máquinas
 *      silenciosas y alertas sanitarias (`Q2`, `Q3`, `QA-1`).
 *   5. **`.dex` e insignias sanitarias solo en la Sección 2 (`QA-6`):** las
 *      agrupaciones por modelo, sede y zona no publican esa referencia.
 *   6. **Anti-fórmulas:** toda celda que empiece por `=`, `+`, `-`, `@`,
 *      tabulador o retorno de carro se prefija con `'` antes de citarse.
 *   7. **Auditoría (`QA-2`):** un `EXPORT_UNIT_ECONOMICS_BI_CSV` bajo
 *      `ENTITY_MACHINE_CASH_COLLECTION` con `entity_id = 0`, los filtros
 *      aplicados y la marca `Europe/Madrid`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
final class UnitEconomicsBiExportService
{
    /** Marca UTF-8 obligatoria para que Excel respete los acentos. */
    public const UTF8_BOM = "\xEF\xBB\xBF";

    /** Aviso que identifica el documento como interno (Art. V.4). */
    public const CONFIDENTIALITY_NOTICE = 'DOCUMENTO INTERNO DE COORDINACIÓN — CONFIDENCIAL ART. V.4: PROHIBIDA SU DISTRIBUCIÓN A SEDES CLIENTE';

    /** Acción inmutable del visor de auditoría (`QA-2`). */
    public const ACTION_EXPORT = 'EXPORT_UNIT_ECONOMICS_BI_CSV';

    /** Separador de columnas del contrato. */
    public const DELIMITER = ';';

    /** Relleno de campos anulables. */
    public const NULL_PLACEHOLDER = '—';

    /** Etiqueta de una sede o zona sin demarcación. */
    public const NO_ZONE_LABEL = 'Sin zona';

    public function __construct(
        private readonly UnitEconomicsBiAnalyticsService $analyticsService,
        private readonly ?AuditLogger $auditLogger = null
    ) {
    }

    /**
     * Genera la descarga del filtro activo y deja su rastro de auditoría.
     *
     * Sin actor identificable no se inventa un evento: el controlador siempre
     * entrega el coordinador autenticado (`T-UEB-04`).
     *
     * @param array{id?: int|string|null, role?: string, name?: string} $actor
     */
    public function exportCsv(UnitEconomicsBiFilterDto $filter, array $actor = []): string
    {
        $report = $this->analyticsService->buildReport($filter);
        $exportedAt = self::nowInMadrid();

        $csv = $this->renderCsv($report, $exportedAt);

        $this->recordAuditEvent($filter, $actor, $exportedAt);

        return $csv;
    }

    /**
     * Renderiza el CSV a partir de un informe ya ensamblado.
     *
     * Público para que la suite verifique el formato sin depender del reloj ni
     * de la base de datos; la producción entra por `exportCsv()`.
     */
    public function renderCsv(UnitEconomicsBiReportDto $report, ?string $exportedAt = null): string
    {
        $exportedAt ??= self::nowInMadrid();
        $summary = $report->summary();

        $lines = [];
        $lines[] = 'INFORME DE CUENTA DE EXPLOTACIÓN Y RENTABILIDAD REAL POR MÁQUINA Y SEDE (VENDGUARD)';
        $lines[] = self::CONFIDENTIALITY_NOTICE;
        $lines[] = '';

        $lines[] = 'SECCIÓN 1: RESUMEN P&L Y METADATOS DEL FILTRO';
        $lines[] = $this->csvLine(['Periodo_Desde', $report->filters()['from']]);
        $lines[] = $this->csvLine(['Periodo_Hasta', $report->filters()['to']]);
        $lines[] = $this->csvLine(['Zona', $this->filterLabel($report, 'zones', 'zone_id')]);
        $lines[] = $this->csvLine(['Sede', $this->filterLabel($report, 'locations', 'location_id')]);
        $lines[] = $this->csvLine(['Tipologia', $report->filters()['machine_type'] ?? 'Todas']);
        $lines[] = $this->csvLine(['Estado_Rentabilidad', $report->filters()['profitability_status'] ?? 'Todos']);
        $lines[] = $this->csvLine(['Exportado_El', $exportedAt]);
        $lines[] = $this->csvLine(['KPI', 'Valor']);

        foreach ($this->summaryLabels() as $key => $label) {
            $lines[] = $this->csvLine([$label, $this->summaryValue($summary[$key] ?? null)]);
        }

        $lines[] = '';
        $lines[] = 'SECCIÓN 2: CUENTA DE EXPLOTACIÓN POR MÁQUINA';
        $lines[] = $this->csvLine([
            'Maquina', 'Estado', 'Tipo', 'Modelo', 'Sede', 'Zona', 'Estado_Rentabilidad',
            'Es_Vampiro', 'Recomendacion', 'Alerta_Sanitaria', 'Estado_Sanitario',
            'Arqueos_Cerrados', 'Arqueos_Pendientes', 'Ingreso_Camara_EUR',
            'Producto_Cargado_EUR', 'Repuestos_SAT_EUR', 'Ahorro_Taller_EUR',
            'Coste_Tecnico_Neto_EUR', 'Reintegros_Digitales_EUR', 'Coste_Neto_Total_EUR',
            'Margen_Operativo_Neto_EUR', 'Margen_Neto_Pct', 'Merma_Comercial_EUR',
            'Merma_Sanitaria_EUR', 'Merma_Lote_EUR', 'Merma_Total_EUR',
            'Descuadre_Neto_EUR', 'Descuadre_Absoluto_EUR', 'Referencia_DEX_EUR',
            'DEX_vs_Camara_EUR', 'Aviso_Reset_DEX',
        ]);

        foreach ($report->byMachine() as $row) {
            $lines[] = $this->csvLine([
                (string)$row['machine_code'],
                self::activeLabel((bool)$row['is_active']),
                (string)$row['machine_type'],
                (string)$row['model'],
                $this->nullableText($row['location_name'] ?? null),
                $this->nullableZone($row['zone_name'] ?? null),
                (string)$row['profitability_status'],
                ((bool)($row['is_vampire'] ?? false)) ? 'SÍ' : 'NO',
                (string)($row['recommendation_label'] ?? self::NULL_PLACEHOLDER),
                ((bool)($row['has_sanitary_alert'] ?? false)) ? 'SÍ' : 'NO',
                $this->nullableText($row['sanitary_status'] ?? null),
                (string)(int)$row['reconciled_collections_count'],
                (string)(int)$row['pending_vault_collections_count'],
                $this->decimal((float)$row['vault_revenue_eur']),
                $this->decimal((float)$row['loaded_product_cost_eur']),
                $this->decimal((float)$row['sat_replaced_parts_cost_eur']),
                $this->decimal((float)$row['workshop_net_savings_eur']),
                $this->decimal((float)$row['net_technical_cost_eur']),
                $this->decimal((float)$row['digital_refunds_paid_eur']),
                $this->decimal((float)$row['total_net_costs_eur']),
                $this->decimal((float)$row['net_operating_margin_eur']),
                $this->nullableRate($row['net_margin_pct'] ?? null),
                $this->decimal((float)$row['commercial_spoilage_eur']),
                $this->decimal((float)$row['sanitary_spoilage_eur']),
                $this->decimal((float)$row['batch_recall_spoilage_eur']),
                $this->decimal((float)$row['total_spoilage_leakage_eur']),
                $this->decimal((float)$row['cash_discrepancy_net_eur']),
                $this->decimal((float)$row['cash_discrepancy_abs_eur']),
                $this->nullableDecimal($row['dex_reference_sales_eur'] ?? null),
                $this->nullableDecimal($row['dex_vs_vault_gap_eur'] ?? null),
                ((bool)($row['dex_has_counter_reset_warning'] ?? false)) ? 'SÍ' : 'NO',
            ]);
        }

        $lines[] = '';
        $lines[] = 'SECCIÓN 3: CUENTA DE EXPLOTACIÓN POR MODELO';
        $lines[] = $this->csvLine(array_merge(['Modelo'], $this->groupColumns()));

        foreach ($report->byModel() as $row) {
            $lines[] = $this->csvLine(array_merge(
                [(string)$row['model']],
                $this->groupValues($row)
            ));
        }

        $lines[] = '';
        $lines[] = 'SECCIÓN 4: CUENTA DE EXPLOTACIÓN POR SEDE';
        $lines[] = $this->csvLine(array_merge(['Sede', 'Estado'], $this->groupColumns()));

        foreach ($report->byLocation() as $row) {
            $lines[] = $this->csvLine(array_merge(
                [
                    $this->nullableText($row['location_name'] ?? null),
                    self::activeLabel((bool)($row['is_active'] ?? true)),
                ],
                $this->groupValues($row)
            ));
        }

        $lines[] = '';
        $lines[] = 'SECCIÓN 5: CUENTA DE EXPLOTACIÓN POR ZONA TERRITORIAL';
        $lines[] = $this->csvLine(array_merge(['Zona', 'Estado'], $this->groupColumns()));

        foreach ($report->byZone() as $row) {
            $lines[] = $this->csvLine(array_merge(
                [
                    $this->nullableZone($row['zone_name'] ?? null),
                    self::activeLabel((bool)($row['is_active'] ?? true)),
                ],
                $this->groupValues($row)
            ));
        }

        return self::UTF8_BOM . implode("\r\n", $lines) . "\r\n";
    }

    /**
     * Registra el evento global de exportación (`QA-2`, Art. III.3).
     *
     * @param array{id?: int|string|null, role?: string, name?: string} $actor
     */
    private function recordAuditEvent(
        UnitEconomicsBiFilterDto $filter,
        array $actor,
        string $exportedAt
    ): void {
        if ($this->auditLogger === null) {
            return;
        }

        $actorId = (int)($actor['id'] ?? 0);
        if ($actorId <= 0) {
            return;
        }

        $this->auditLogger->logEvent(AuditEvent::forGlobalExport(
            AuditEvent::ENTITY_MACHINE_CASH_COLLECTION,
            self::ACTION_EXPORT,
            $actorId,
            isset($actor['role']) ? (string)$actor['role'] : 'COORDINATOR',
            isset($actor['name']) ? (string)$actor['name'] : 'Coordinación de Servicio',
            null,
            [
                'from' => $filter->from(),
                'to' => $filter->to(),
                'zone_id' => $filter->zoneId(),
                'location_id' => $filter->locationId(),
                'machine_type' => $filter->machineType(),
                'profitability_status' => $filter->profitabilityStatus(),
                'exported_at' => $exportedAt,
            ]
        ));
    }

    /**
     * Nombre visible del filtro activo, resuelto contra `available_filters`.
     *
     * @param 'zones'|'locations' $catalog
     */
    private function filterLabel(UnitEconomicsBiReportDto $report, string $catalog, string $idKey): string
    {
        $filters = $report->filters();
        $selectedId = $filters[$idKey] ?? null;

        if ($selectedId === null) {
            return $catalog === 'zones' ? 'Todas' : 'Todas';
        }

        foreach ($report->availableFilters()[$catalog] ?? [] as $row) {
            if ((int)($row['id'] ?? 0) === (int)$selectedId) {
                return (string)($row['name'] ?? self::NULL_PLACEHOLDER);
            }
        }

        return self::NULL_PLACEHOLDER;
    }

    /**
     * Columnas aditivas compartidas por las agrupaciones (sin `.dex`, `QA-6`).
     *
     * @return list<string>
     */
    private function groupColumns(): array
    {
        return [
            'Maquinas', 'Vampiro', 'Watchlist', 'Rentables', 'Sin_Auditoria',
            'Arqueos_Cerrados', 'Arqueos_Pendientes', 'Ingreso_Camara_EUR',
            'Producto_Cargado_EUR', 'Repuestos_SAT_EUR', 'Ahorro_Taller_EUR',
            'Coste_Tecnico_Neto_EUR', 'Reintegros_Digitales_EUR', 'Coste_Neto_Total_EUR',
            'Margen_Operativo_Neto_EUR', 'Margen_Neto_Pct', 'Merma_Comercial_EUR',
            'Merma_Sanitaria_EUR', 'Merma_Lote_EUR', 'Merma_Total_EUR',
            'Descuadre_Neto_EUR', 'Descuadre_Absoluto_EUR',
        ];
    }

    /**
     * @param array<string, mixed> $row
     *
     * @return list<string>
     */
    private function groupValues(array $row): array
    {
        return [
            (string)(int)$row['machines_count'],
            (string)(int)$row['vampire_machines_count'],
            (string)(int)$row['watchlist_machines_count'],
            (string)(int)$row['profitable_machines_count'],
            (string)(int)$row['no_audit_machines_count'],
            (string)(int)$row['reconciled_collections_count'],
            (string)(int)$row['pending_vault_collections_count'],
            $this->decimal((float)$row['vault_revenue_eur']),
            $this->decimal((float)$row['loaded_product_cost_eur']),
            $this->decimal((float)$row['sat_replaced_parts_cost_eur']),
            $this->decimal((float)$row['workshop_net_savings_eur']),
            $this->decimal((float)$row['net_technical_cost_eur']),
            $this->decimal((float)$row['digital_refunds_paid_eur']),
            $this->decimal((float)$row['total_net_costs_eur']),
            $this->decimal((float)$row['net_operating_margin_eur']),
            $this->nullableRate($row['net_margin_pct'] ?? null),
            $this->decimal((float)$row['commercial_spoilage_eur']),
            $this->decimal((float)$row['sanitary_spoilage_eur']),
            $this->decimal((float)$row['batch_recall_spoilage_eur']),
            $this->decimal((float)$row['total_spoilage_leakage_eur']),
            $this->decimal((float)$row['cash_discrepancy_net_eur']),
            $this->decimal((float)$row['cash_discrepancy_abs_eur']),
        ];
    }

    /**
     * Etiquetas en castellano de todos los KPIs del resumen.
     *
     * @return array<string, string>
     */
    private function summaryLabels(): array
    {
        return [
            'machines_count' => 'Maquinas_Con_Actividad',
            'reconciled_collections_count' => 'Arqueos_Cerrados',
            'vampire_machines_count' => 'Maquinas_Vampiro',
            'watchlist_machines_count' => 'Maquinas_Watchlist',
            'profitable_machines_count' => 'Maquinas_Rentables',
            'no_audit_machines_count' => 'Maquinas_Sin_Auditoria',
            'pending_vault_collections_count' => 'Arqueos_Pendientes_Territoriales',
            'silent_active_machines_count' => 'Maquinas_Activas_Silenciosas',
            'sanitary_alert_machines_count' => 'Maquinas_Con_Alerta_Sanitaria',
            'vault_revenue_eur' => 'Ingreso_Camara_EUR',
            'loaded_product_cost_eur' => 'Producto_Cargado_EUR',
            'sat_replaced_parts_cost_eur' => 'Repuestos_SAT_EUR',
            'workshop_net_savings_eur' => 'Ahorro_Taller_EUR',
            'net_technical_cost_eur' => 'Coste_Tecnico_Neto_EUR',
            'digital_refunds_paid_eur' => 'Reintegros_Digitales_EUR',
            'total_net_costs_eur' => 'Coste_Neto_Total_EUR',
            'net_operating_margin_eur' => 'Margen_Operativo_Neto_EUR',
            'net_margin_pct' => 'Margen_Neto_Pct',
            'commercial_spoilage_eur' => 'Merma_Comercial_EUR',
            'sanitary_spoilage_eur' => 'Merma_Sanitaria_EUR',
            'batch_recall_spoilage_eur' => 'Merma_Lote_EUR',
            'total_spoilage_leakage_eur' => 'Merma_Total_EUR',
            'cash_discrepancy_net_eur' => 'Descuadre_Neto_EUR',
            'cash_discrepancy_abs_eur' => 'Descuadre_Absoluto_EUR',
        ];
    }

    /**
     * @param list<string> $fields
     */
    private function csvLine(array $fields): string
    {
        return implode(self::DELIMITER, array_map(
            fn(string $field): string => $this->csvField($field),
            $fields
        ));
    }

    /**
     * Neutraliza una fórmula y cita el campo si contiene separadores o comillas.
     *
     * El apóstrofo va delante del valor y dentro de las comillas: Excel lo
     * interpreta como texto literal y no ejecuta la celda (`RF-06.2`).
     */
    private function csvField(string $value): string
    {
        $value = $this->neutralizeCsvCell($value);

        if (strpbrk($value, self::DELIMITER . "\"\r\n") === false) {
            return $value;
        }

        return '"' . str_replace('"', '""', $value) . '"';
    }

    /**
     * Regla única anti-fórmulas: `=`, `+`, `-`, `@`, tabulador o retorno.
     */
    public function neutralizeCsvCell(string $value): string
    {
        if ($value === '') {
            return $value;
        }

        if (in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'" . $value;
        }

        return $value;
    }

    private function decimal(float $value): string
    {
        return number_format($value, 2, ',', '');
    }

    private function nullableDecimal(mixed $value): string
    {
        return $value === null ? self::NULL_PLACEHOLDER : $this->decimal((float)$value);
    }

    /** Entero, tasa o porcentaje; `—` cuando no hay dato. */
    private function summaryValue(mixed $value): string
    {
        if ($value === null || $value === '') {
            return self::NULL_PLACEHOLDER;
        }

        if (is_float($value)) {
            return $this->decimal($value);
        }

        return (string)(int)$value;
    }

    /** Porcentaje con dos decimales y coma, o `—`. */
    private function nullableRate(mixed $value): string
    {
        return $value === null ? self::NULL_PLACEHOLDER : $this->decimal((float)$value);
    }

    private function nullableText(mixed $value): string
    {
        return ($value === null || $value === '') ? self::NULL_PLACEHOLDER : (string)$value;
    }

    private function nullableZone(mixed $value): string
    {
        return ($value === null || $value === '') ? self::NO_ZONE_LABEL : (string)$value;
    }

    private static function activeLabel(bool $isActive): string
    {
        return $isActive ? 'Activa' : 'Baja';
    }

    private static function nowInMadrid(): string
    {
        return (new DateTimeImmutable('now', new DateTimeZone(UnitEconomicsBiFilterDto::TIMEZONE)))
            ->format('Y-m-d H:i:s');
    }
}
