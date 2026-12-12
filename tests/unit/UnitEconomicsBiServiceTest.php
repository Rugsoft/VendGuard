<?php

declare(strict_types=1);

/**
 * UnitEconomicsBiServiceTest · T-UEB-03
 *
 * Certifica la orquestación de lecturas y la exportación CSV auditada de la
 * Cuenta de Explotación y Rentabilidad Real por Máquina y Sede (Módulo 42;
 * `RF-02`, `RF-06.2`, `D5`, `C3`, `C5`, `QA-1`, `QA-2`, `QA-6`, Art. III.3
 * y Art. V.4).
 *
 * Bloques que cubre:
 *
 *   1. **Orquestación (`RF-02`).** El servicio pide exactamente una vez cada
 *      una de las once lecturas agregadas y entrega el ensamblado al calculador;
 *      el informe publica los ocho bloques del contrato con las mismas cifras
 *      que consumirá el JSON.
 *   2. **Contadores territoriales (`Q2`, `Q3`, `QA-1`).** El filtro de estado
 *      vacía las filas de `by_machine` sin tocar los tres contadores de cabecera.
 *   3. **CSV (`RF-06.2`, `C5`).** BOM UTF-8, separador `;`, decimales con coma,
 *      aviso de confidencialidad Art. V.4, cinco secciones siempre presentes
 *      (también en periodo vacío), contadores territoriales en la Sección 1 y
 *      columnas `.dex`/insignias sanitarias solo en la Sección 2 (`QA-6`).
 *   4. **Anti-fórmulas.** `=`, `+`, `-`, `@`, tabulador y retorno de carro se
 *      prefijan con `'` antes de citarse.
 *   5. **Auditoría (`QA-2`, Art. III.3).** Un único
 *      `EXPORT_UNIT_ECONOMICS_BI_CSV` bajo `ENTITY_MACHINE_CASH_COLLECTION` con
 *      `entity_id = 0`, actor, filtros y marca `Europe/Madrid`; sin actor
 *      identificable no se inventa ningún evento.
 *
 * CATEGORÍA: hermética (`tests/unit/`). Repositorio y auditoría son dobles en
 * memoria; no hay PDO, ni reloj del sistema, ni dependencias externas.
 *
 * Dogma Vanilla: PHP 8.2+ puro.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../../src/autoload.php';

use VendGuard\Application\DTO\UnitEconomicsBiFilterDto;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\UnitEconomicsBiAnalyticsService;
use VendGuard\Application\Service\UnitEconomicsBiExportService;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Repository\AuditLogRepositoryInterface;
use VendGuard\Core\Domain\Repository\UnitEconomicsBiRepositoryInterface;

$assertions = 0;

function assertUebServiceCondition(bool $condition, string $message): void
{
    global $assertions;
    $assertions++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

/**
 * Repositorio en memoria con las filas ya agregadas por el PDO real.
 */
final class FakeUnitEconomicsBiRepository implements UnitEconomicsBiRepositoryInterface
{
    /** @var array<string, int> */
    public array $calls = [];

    public ?UnitEconomicsBiFilterDto $lastFilter = null;

    /**
     * @param list<array<string, mixed>> $machineCatalog
     * @param list<array<string, mixed>> $cashCollections
     * @param list<array<string, mixed>> $restockProductCosts
     * @param list<array<string, mixed>> $replacedParts
     * @param list<array<string, mixed>> $workshopSavings
     * @param list<array<string, mixed>> $digitalRefunds
     * @param list<array<string, mixed>> $sanitarySpoilage
     * @param list<array<string, mixed>> $dexReferenceSales
     * @param array{zones: list<array<string, mixed>>, locations: list<array<string, mixed>>, machine_types: list<string>, profitability_statuses: list<string>} $availableFilters
     */
    public function __construct(
        private readonly array $machineCatalog = [],
        private readonly array $cashCollections = [],
        private readonly array $restockProductCosts = [],
        private readonly array $replacedParts = [],
        private readonly array $workshopSavings = [],
        private readonly array $digitalRefunds = [],
        private readonly array $sanitarySpoilage = [],
        private readonly array $dexReferenceSales = [],
        private readonly int $silentActiveMachines = 0,
        private readonly int $quarantinedMachinesWithoutActivity = 0,
        private readonly array $availableFilters = [
            'zones' => [],
            'locations' => [],
            'machine_types' => [],
            'profitability_statuses' => [],
        ]
    ) {
    }

    public function fetchMachineCatalog(UnitEconomicsBiFilterDto $filter): array
    {
        return $this->record('fetchMachineCatalog', $filter, $this->machineCatalog);
    }

    public function fetchCashCollectionsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        return $this->record('fetchCashCollectionsByMachine', $filter, $this->cashCollections);
    }

    public function fetchRestockProductCostsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        return $this->record('fetchRestockProductCostsByMachine', $filter, $this->restockProductCosts);
    }

    public function fetchReplacedPartsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        return $this->record('fetchReplacedPartsByMachine', $filter, $this->replacedParts);
    }

    public function fetchWorkshopSavingsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        return $this->record('fetchWorkshopSavingsByMachine', $filter, $this->workshopSavings);
    }

    public function fetchDigitalRefundsByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        return $this->record('fetchDigitalRefundsByMachine', $filter, $this->digitalRefunds);
    }

    public function fetchSanitarySpoilageByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        return $this->record('fetchSanitarySpoilageByMachine', $filter, $this->sanitarySpoilage);
    }

    public function fetchDexReferenceSalesByMachine(UnitEconomicsBiFilterDto $filter): array
    {
        return $this->record('fetchDexReferenceSalesByMachine', $filter, $this->dexReferenceSales);
    }

    public function countTerritorialSilentActiveMachines(UnitEconomicsBiFilterDto $filter): int
    {
        $this->record('countTerritorialSilentActiveMachines', $filter, []);

        return $this->silentActiveMachines;
    }

    public function countTerritorialQuarantinedMachinesWithoutActivity(UnitEconomicsBiFilterDto $filter): int
    {
        $this->record('countTerritorialQuarantinedMachinesWithoutActivity', $filter, []);

        return $this->quarantinedMachinesWithoutActivity;
    }

    public function fetchAvailableFilters(UnitEconomicsBiFilterDto $filter): array
    {
        return $this->record('fetchAvailableFilters', $filter, $this->availableFilters);
    }

    /**
     * @param list<array<string, mixed>> $rows
     *
     * @return list<array<string, mixed>>
     */
    private function record(string $method, UnitEconomicsBiFilterDto $filter, array $rows): array
    {
        $this->calls[$method] = ($this->calls[$method] ?? 0) + 1;
        $this->lastFilter = $filter;

        return $rows;
    }
}

/**
 * Auditoría en memoria: captura los eventos sin tocar `audit_log`.
 */
final class FakeUnitEconomicsAuditLogRepository implements AuditLogRepositoryInterface
{
    /** @var list<AuditEvent> */
    public array $events = [];

    public function log(AuditEvent $event): AuditEvent
    {
        $this->events[] = $event;

        return $event;
    }

    public function findEvents(array $filters = [], int $limit = 50, int $offset = 0): array
    {
        return [];
    }

    public function countEvents(array $filters = []): int
    {
        return 0;
    }

    public function findByEntity(string $entityType, int $entityId): array
    {
        return [];
    }
}

/**
 * Escenario canónico: una máquina vampiro con alerta sanitaria y `.dex`, y una
 * máquina sin arqueo con dos bolsas pendientes y baja lógica de sede.
 */
function buildUnitEconomicsBiScenario(): FakeUnitEconomicsBiRepository
{
    return new FakeUnitEconomicsBiRepository(
        machineCatalog: [
            [
                'machine_id' => 1,
                'machine_code' => 'MAQ-001',
                'machine_type' => 'SNACKS',
                'model' => 'VendMax 500',
                'location_id' => 10,
                'location_name' => 'Sede Norte',
                'location_is_active' => true,
                'zone_id' => 1,
                'zone_name' => 'Zona Norte',
                'zone_is_active' => true,
                'is_active' => true,
                'is_seasonal_pause' => false,
                'sanitary_status' => 'QUARANTINE',
            ],
            [
                'machine_id' => 2,
                'machine_code' => 'MAQ-002',
                'machine_type' => 'COLD_DRINKS',
                'model' => '=ChillMax',
                'location_id' => 11,
                'location_name' => 'Sede Sin Zona',
                'location_is_active' => false,
                'zone_id' => null,
                'zone_name' => null,
                'zone_is_active' => true,
                'is_active' => true,
                'is_seasonal_pause' => false,
                'sanitary_status' => null,
            ],
        ],
        cashCollections: [
            [
                'machine_id' => 1,
                'vault_revenue_eur' => 100.0,
                'reconciled_collections_count' => 1,
                'pending_vault_collections_count' => 0,
                'cash_discrepancy_net_eur' => -2.5,
                'cash_discrepancy_abs_eur' => 2.5,
            ],
            [
                'machine_id' => 2,
                'vault_revenue_eur' => 0.0,
                'reconciled_collections_count' => 0,
                'pending_vault_collections_count' => 2,
                'cash_discrepancy_net_eur' => 0.0,
                'cash_discrepancy_abs_eur' => 0.0,
            ],
        ],
        restockProductCosts: [
            [
                'machine_id' => 1,
                'loaded_product_cost_eur' => 130.0,
                'commercial_spoilage_eur' => 20.0,
            ],
        ],
        replacedParts: [
            ['machine_id' => 1, 'sat_replaced_parts_cost_eur' => 40.0],
        ],
        workshopSavings: [
            ['machine_id' => 1, 'workshop_net_savings_eur' => 0.0],
        ],
        digitalRefunds: [
            ['machine_id' => 1, 'digital_refunds_paid_eur' => 5.0],
        ],
        sanitarySpoilage: [
            [
                'machine_id' => 1,
                'sanitary_spoilage_eur' => 3.0,
                'batch_recall_spoilage_eur' => 2.0,
            ],
        ],
        dexReferenceSales: [
            [
                'machine_id' => 1,
                'dex_reference_sales_eur' => 105.0,
                'dex_has_counter_reset_warning' => true,
            ],
        ],
        silentActiveMachines: 3,
        quarantinedMachinesWithoutActivity: 1,
        availableFilters: [
            'zones' => [
                ['id' => 1, 'code' => 'ZN1', 'name' => 'Zona Norte', 'is_active' => true],
            ],
            'locations' => [
                ['id' => 10, 'site_code' => 'SN-01', 'name' => 'Sede Norte', 'zone_id' => 1, 'is_active' => true],
                ['id' => 11, 'site_code' => 'EXT-02', 'name' => 'Sede Sin Zona', 'zone_id' => null, 'is_active' => false],
            ],
            'machine_types' => UnitEconomicsBiFilterDto::MACHINE_TYPES,
            'profitability_statuses' => UnitEconomicsBiFilterDto::PROFITABILITY_STATUSES,
        ]
    );
}

try {
    $filter = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30');
    $repository = buildUnitEconomicsBiScenario();
    $service = new UnitEconomicsBiAnalyticsService($repository);

    echo "--- Orquestación de las once lecturas ---\n";

    $report = $service->buildReport($filter);

    $expectedReads = [
        'fetchMachineCatalog',
        'fetchCashCollectionsByMachine',
        'fetchRestockProductCostsByMachine',
        'fetchReplacedPartsByMachine',
        'fetchWorkshopSavingsByMachine',
        'fetchDigitalRefundsByMachine',
        'fetchSanitarySpoilageByMachine',
        'fetchDexReferenceSalesByMachine',
        'countTerritorialSilentActiveMachines',
        'fetchAvailableFilters',
        'countTerritorialQuarantinedMachinesWithoutActivity',
    ];
    $allOnce = true;
    foreach ($expectedReads as $method) {
        if (($repository->calls[$method] ?? 0) !== 1) {
            $allOnce = false;
        }
    }
    assertUebServiceCondition(
        $allOnce && count($repository->calls) === 11,
        'El caso de uso pide exactamente una vez cada una de las once lecturas (RNF-02)'
    );
    assertUebServiceCondition(
        $repository->lastFilter === $filter,
        'El mismo filtro validado atraviesa todas las lecturas'
    );

    assertUebServiceCondition(
        array_keys($report->toArray()) === [
            'filters',
            'available_filters',
            'summary',
            'charts',
            'by_machine',
            'by_model',
            'by_location',
            'by_zone',
        ],
        'El informe publica los ocho bloques del contrato en orden (§2.1)'
    );

    $summary = $report->summary();
    assertUebServiceCondition(
        $summary['machines_count'] === 2
        && $summary['vault_revenue_eur'] === 100.0
        && $summary['sat_replaced_parts_cost_eur'] === 40.0
        && $summary['total_net_costs_eur'] === 175.0
        && $summary['net_operating_margin_eur'] === -75.0
        && $summary['net_margin_pct'] === -75.0,
        'El P&L se ensambla sin dobles conteos (D1, D2)'
    );
    assertUebServiceCondition(
        $summary['pending_vault_collections_count'] === 2
        && $summary['silent_active_machines_count'] === 3
        && $summary['sanitary_alert_machines_count'] === 2,
        'Los tres contadores territoriales llegan íntegros al resumen (Q2, Q3, QA-1)'
    );
    assertUebServiceCondition(
        $summary['vampire_machines_count'] === 1
        && $summary['no_audit_machines_count'] === 1
        && $summary['commercial_spoilage_eur'] === 20.0
        && $summary['sanitary_spoilage_eur'] === 3.0
        && $summary['batch_recall_spoilage_eur'] === 2.0
        && $summary['total_spoilage_leakage_eur'] === 25.0,
        'Las mermas informativas se publican sin volver a restarse (QA-3)'
    );

    $machine = $report->byMachine()[0];
    assertUebServiceCondition(
        $machine['machine_code'] === 'MAQ-001'
        && $machine['profitability_status'] === 'DEFICIT_VAMPIRE'
        && $machine['recommendation_code'] === 'REVIEW_TECHNICAL_COSTS'
        && $machine['has_sanitary_alert'] === true
        && $machine['dex_reference_sales_eur'] === 105.0
        && $machine['dex_vs_vault_gap_eur'] === 5.0
        && $machine['dex_has_counter_reset_warning'] === true,
        'La fila de máquina publica semáforo, sugerencia, alerta y `.dex` (Q4, Q5)'
    );

    echo "--- Subconjunto filtrado sin perder contadores territoriales ---\n";

    $profitableFilter = new UnitEconomicsBiFilterDto('2026-11-01', '2026-11-30', null, null, null, 'PROFITABLE');
    $profitableReport = $service->buildReport($profitableFilter);
    $profitableSummary = $profitableReport->summary();

    assertUebServiceCondition(
        $profitableReport->byMachine() === []
        && $profitableSummary['machines_count'] === 0
        && $profitableSummary['pending_vault_collections_count'] === 2
        && $profitableSummary['silent_active_machines_count'] === 3
        && $profitableSummary['sanitary_alert_machines_count'] === 2,
        'El filtro de estado recalcula filas y mantiene los contadores territoriales (Q2, QA-1)'
    );
    assertUebServiceCondition(
        $profitableSummary['net_operating_margin_eur'] === 0.0
        && $profitableSummary['net_margin_pct'] === null,
        'Un subconjunto vacío publica margen cero y tasa nula'
    );

    echo "--- CSV de cinco secciones ---\n";

    $exportService = new UnitEconomicsBiExportService($service);
    $csv = $exportService->renderCsv($report, '2026-11-30 18:00:00');

    assertUebServiceCondition(str_starts_with($csv, UnitEconomicsBiExportService::UTF8_BOM), 'El CSV empieza por BOM UTF-8');
    assertUebServiceCondition(
        substr_count($csv, 'SECCIÓN ') === 5
        && str_contains($csv, 'SECCIÓN 1: RESUMEN P&L Y METADATOS DEL FILTRO')
        && str_contains($csv, 'SECCIÓN 2: CUENTA DE EXPLOTACIÓN POR MÁQUINA')
        && str_contains($csv, 'SECCIÓN 3: CUENTA DE EXPLOTACIÓN POR MODELO')
        && str_contains($csv, 'SECCIÓN 4: CUENTA DE EXPLOTACIÓN POR SEDE')
        && str_contains($csv, 'SECCIÓN 5: CUENTA DE EXPLOTACIÓN POR ZONA TERRITORIAL'),
        'El CSV publica siempre las cinco secciones del contrato (C5)'
    );
    assertUebServiceCondition(
        str_contains($csv, UnitEconomicsBiExportService::CONFIDENTIALITY_NOTICE)
        && str_contains($csv, 'Exportado_El;2026-11-30 18:00:00')
        && str_contains($csv, 'Periodo_Desde;2026-11-01')
        && str_contains($csv, 'Periodo_Hasta;2026-11-30'),
        'La Sección 1 lleva aviso de confidencialidad, marca y periodo (Art. V.4)'
    );
    assertUebServiceCondition(
        str_contains($csv, 'Arqueos_Pendientes_Territoriales;2')
        && str_contains($csv, 'Maquinas_Activas_Silenciosas;3')
        && str_contains($csv, 'Maquinas_Con_Alerta_Sanitaria;2'),
        'La Sección 1 publica los tres contadores territoriales (Q2, Q3, QA-1)'
    );
    assertUebServiceCondition(
        str_contains($csv, 'Ingreso_Camara_EUR;100,00')
        && str_contains($csv, "Margen_Operativo_Neto_EUR;'-75,00"),
        'Los importes usan coma decimal y el signo negativo se neutraliza (RF-06.2)'
    );
    assertUebServiceCondition(
        str_contains($csv, 'Maquina;Estado;Tipo;Modelo;Sede;Zona;Estado_Rentabilidad')
        && str_contains($csv, 'MAQ-001;Activa;SNACKS;VendMax 500;Sede Norte;Zona Norte;DEFICIT_VAMPIRE')
        && str_contains($csv, ';Revisar coste técnico / amortización;SÍ;QUARANTINE;'),
        'La Sección 2 publica la cuenta por máquina, la insignia y la sugerencia (Q4)'
    );
    assertUebServiceCondition(
        str_contains($csv, 'Referencia_DEX_EUR') && substr_count($csv, 'Referencia_DEX_EUR') === 1
        && substr_count($csv, 'Aviso_Reset_DEX') === 1
        && substr_count($csv, ';Alerta_Sanitaria;') === 1,
        'Las columnas `.dex` y sanitarias solo existen en la Sección 2 (QA-6)'
    );
    assertUebServiceCondition(
        str_contains($csv, "105,00;5,00;SÍ"),
        'La referencia `.dex`, su brecha y el aviso de reinicio viajan juntos (Q5)'
    );
    assertUebServiceCondition(
        str_contains($csv, "'=ChillMax")
        && str_contains($csv, 'Sin zona')
        && str_contains($csv, 'Sede Sin Zona;Baja'),
        'La fórmula del modelo se neutraliza y las bajas lógicas se rotulan (C2, Art. V.4)'
    );

    echo "--- Periodo vacío ---\n";

    $emptyService = new UnitEconomicsBiAnalyticsService(new FakeUnitEconomicsBiRepository());
    $emptyCsv = (new UnitEconomicsBiExportService($emptyService))
        ->renderCsv($emptyService->buildReport($filter), '2026-11-30 18:00:00');

    assertUebServiceCondition(
        str_starts_with($emptyCsv, "\xEF\xBB\xBF")
        && substr_count($emptyCsv, 'SECCIÓN ') === 5
        && str_contains($emptyCsv, 'Maquinas_Con_Actividad;0')
        && str_contains($emptyCsv, 'Margen_Neto_Pct;—')
        && str_contains($emptyCsv, 'Maquina;Estado;Tipo;Modelo;Sede;Zona;Estado_Rentabilidad'),
        'Un periodo vacío sigue produciendo las cinco secciones con cabeceras (C5)'
    );

    echo "--- Neutralización anti-fórmulas ---\n";

    foreach (['=SUM(A1)', '+1', '-1', '@cmd', "\tTAB", "\rCR"] as $dangerous) {
        assertUebServiceCondition(
            $exportService->neutralizeCsvCell($dangerous) === "'" . $dangerous,
            'Neutralización uniforme de «' . addcslashes($dangerous, "\t\r") . '»'
        );
    }
    assertUebServiceCondition(
        $exportService->neutralizeCsvCell('VendMax 500') === 'VendMax 500',
        'Un valor inocuo no se altera'
    );

    echo "--- Auditoría de exportación ---\n";

    $auditRepo = new FakeUnitEconomicsAuditLogRepository();
    $auditedExport = new UnitEconomicsBiExportService($service, new AuditLogger($auditRepo));
    $auditedFilter = new UnitEconomicsBiFilterDto(
        '2026-11-01',
        '2026-11-30',
        1,
        10,
        'SNACKS',
        'DEFICIT_VAMPIRE'
    );
    $auditedCsv = $auditedExport->exportCsv($auditedFilter, [
        'id' => 9,
        'role' => 'COORDINATOR',
        'name' => 'Sara Coordinadora',
    ]);

    assertUebServiceCondition(str_starts_with($auditedCsv, "\xEF\xBB\xBF"), 'La descarga auditada conserva el BOM');
    assertUebServiceCondition(count($auditRepo->events) === 1, 'La exportación deja exactamente un evento');
    $event = $auditRepo->events[0];
    assertUebServiceCondition(
        $event->getEntityType() === AuditEvent::ENTITY_MACHINE_CASH_COLLECTION
        && $event->getEntityId() === AuditEvent::GLOBAL_SCOPE_ENTITY_ID
        && $event->getAction() === 'EXPORT_UNIT_ECONOMICS_BI_CSV'
        && $event->getUserId() === 9
        && $event->getUserRole() === 'COORDINATOR'
        && $event->getPreviousState() === null,
        'El evento usa MACHINE_CASH_COLLECTION con entity_id 0 y el actor (QA-2)'
    );
    assertUebServiceCondition(
        $event->getNewState()['from'] === '2026-11-01'
        && $event->getNewState()['to'] === '2026-11-30'
        && $event->getNewState()['zone_id'] === 1
        && $event->getNewState()['location_id'] === 10
        && $event->getNewState()['machine_type'] === 'SNACKS'
        && $event->getNewState()['profitability_status'] === 'DEFICIT_VAMPIRE'
        && preg_match(
            '/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/',
            (string)($event->getNewState()['exported_at'] ?? '')
        ) === 1,
        'El evento guarda el perímetro completo y la marca Europe/Madrid (QA-2)'
    );

    $before = count($auditRepo->events);
    $auditedExport->exportCsv($filter, ['id' => 0, 'role' => 'COORDINATOR']);
    assertUebServiceCondition(
        count($auditRepo->events) === $before,
        'Sin actor identificable no se inventa un evento de auditoría'
    );

    $ordinaryGuardRejected = false;
    try {
        new AuditEvent(
            null,
            AuditEvent::ENTITY_MACHINE_CASH_COLLECTION,
            0,
            'EXPORT_UNIT_ECONOMICS_BI_CSV',
            9,
            'COORDINATOR',
            'Sara Coordinadora',
            null,
            []
        );
    } catch (InvalidArgumentException) {
        $ordinaryGuardRejected = true;
    }
    assertUebServiceCondition(
        $ordinaryGuardRejected
        && AuditEvent::forGlobalExport(
            AuditEvent::ENTITY_MACHINE_CASH_COLLECTION,
            'EXPORT_UNIT_ECONOMICS_BI_CSV',
            9,
            'COORDINATOR',
            'Sara Coordinadora',
            null,
            []
        )->getEntityId() === 0,
        'Solo la fábrica global admite el ámbito cero'
    );
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[FAIL] " . $exception->getMessage() . "\n");
    exit(1);
}

echo "======================================================================\n";
echo " VENDGUARD · T-UEB-03 · Servicios BI y exportación CSV de rentabilidad\n";
echo " Total Aserciones: {$assertions}\n";
echo " RESULTADO: 100% EN VERDE\n";
echo "======================================================================\n";
exit(0);
