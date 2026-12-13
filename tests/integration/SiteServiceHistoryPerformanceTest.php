<?php

declare(strict_types=1);

/**
 * SiteServiceHistoryPerformanceTest · T-SHV-05
 *
 * Certifica el presupuesto de latencia del Archivo Histórico de Actuaciones, SLA
 * y Albaranes A4 en el Portal de Sede (Módulo 43; `RNF-01`, `RNF-02`, `QA-6`)
 * sobre PostgreSQL real:
 *
 *   1. **Parque sintético representativo.** Cuarenta máquinas y ciento veinte
 *      actuaciones cerradas con su hoja firmada, repartidas por el mes, más
 *      cancelaciones que alimentan el aviso sin cómputo.
 *   2. **Medición de los tres casos de uso.** `listHistory()` (página de 50 con
 *      catálogos de filtros), `getMonthlySlaSummary()` y
 *      `getMonthlySlaReport()` (incluye la firma `VIEW_SITE_SLA_REPORT`).
 *   3. **Percentil 95 por rango más cercano inferior a 250 ms** en los tres,
 *      tras dos muestras de calentamiento y quince muestras medidas.
 *   4. **Cero DDL.** El esquema aislado `t_shv05_performance` se crea desde el
 *      DDL canónico y se retira con `CASCADE`; la prueba verifica residuo cero.
 *
 * El motor remoto/Supavisor no se sustituye por el local: su medición pertenece
 * al canal de rendimiento remoto y no se declara cubierta aquí. Esta suite mide
 * el contrato local que exige `RNF-01` para el banco de certificación.
 *
 * CATEGORÍA: `new_engine`. Exige PostgreSQL real; sin motor responde código 2,
 * nunca un verde silencioso.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';

use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\SiteServiceHistoryService;
use VendGuard\Core\Service\SiteServiceHistoryFilterValidator;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoSiteServiceHistoryRepository;

const VENDGUARD_TEST_CATEGORY = 'new_engine';
const SHV05_PERF_SCHEMA = 't_shv05_performance';
const SHV05_PERF_MACHINES = 40;
const SHV05_PERF_INCIDENTS_PER_MACHINE = 3;
const SHV05_PERF_CANCELLED = 5;
const SHV05_PERF_WARMUPS = 2;
const SHV05_PERF_SAMPLES = 15;
const SHV05_PERF_P95_BUDGET_MS = 250.0;

echo "======================================================================\n";
echo " VENDGUARD · T-SHV-05 · Latencia del histórico y los A4 de sede\n";
echo " Categoría: new_engine · RNF-01 · QA-6\n";
echo "======================================================================\n";

try {
    $pdo = ConnectionFactory::getConnection();
    $pdo->query('SELECT 1');
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[CATEGORÍA NO EJECUTABLE] El motor PostgreSQL no responde: " . $exception->getMessage() . "\n");
    exit(2);
}

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;
$schemaReady = false;
$residue = null;
$exitCode = 1;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [PASS] ' : '  [FAIL] ') . $what . ($detail !== '' ? ' · ' . $detail : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

$percentile95 = static function (array $samples): float {
    sort($samples, SORT_NUMERIC);

    return $samples[max(0, (int)ceil(0.95 * count($samples)) - 1)];
};

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo, SHV05_PERF_SCHEMA);
    $schemaReady = true;
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    $insertId = static function (PDO $pdo, string $sql, array $params): int {
        $statement = $pdo->prepare($sql . ' RETURNING id');
        $statement->execute($params);
        $id = (int)$statement->fetchColumn();
        $statement->closeCursor();

        return $id;
    };

    $locationId = $insertId(
        $pdo,
        'INSERT INTO locations (site_code, site_code_key, name, address) VALUES (?, ?, ?, ?)',
        ['SHV-PERF', 'shv-perf', 'Sede Performance', 'Avenida de la Carga 43']
    );
    $technicianId = $insertId(
        $pdo,
        'INSERT INTO users (name, email, email_key, password_hash, role, operator_code) VALUES (?, ?, ?, ?, ?, ?)',
        ['Técnico Perf', 'shv05.perf.tec@example.test', 'shv05.perf.tec@example.test', 'hash', 'TECHNICIAN', 'TEC-P43']
    );

    $diagnosis = 'Diagnóstico sintético de la prueba de carga del Módulo 43.';
    $action = 'Solución sintética de la prueba de carga del Módulo 43.';
    $pngHex = '89504e470d0a1a0a' . str_repeat('00', 100);
    $insertSheet = $pdo->prepare(
        "INSERT INTO incident_service_sheets
            (incident_id, technician_id, signer_name, signer_document, signature_png,
             resolution_at, signed_document, recorded_at)
         VALUES (?, ?, 'Firmante Perf', '87654321X', decode(?, 'hex'), ?, ?, ?)"
    );

    $incidentIndex = 0;
    for ($machineIndex = 1; $machineIndex <= SHV05_PERF_MACHINES; $machineIndex++) {
        $machineId = $insertId(
            $pdo,
            'INSERT INTO machines (location_id, code, model, machine_type, floor_wing) VALUES (?, ?, ?, ?, ?)',
            [
                $locationId,
                sprintf('PERF-%02d', $machineIndex),
                'Modelo Perf',
                $machineIndex % 4 === 0 ? 'PERISHABLE_FOOD' : 'SNACKS',
                'Planta de carga',
            ]
        );

        for ($slot = 1; $slot <= SHV05_PERF_INCIDENTS_PER_MACHINE; $slot++) {
            $incidentIndex++;
            $day = (($incidentIndex - 1) % 28) + 1;
            $hour = 8 + ($incidentIndex % 10);
            $createdAt = sprintf('2026-12-%02d %02d:00:00+01', $day, $hour);
            $resolutionMinutes = 30 + ($incidentIndex % 5) * 60;
            $resolvedTimestamp = strtotime($createdAt) + $resolutionMinutes * 60;
            $resolvedAt = date('Y-m-d H:i:sP', $resolvedTimestamp);
            $ticket = sprintf('INC-SHV-PERF-%04d', $incidentIndex);
            $category = $machineIndex % 4 === 0 ? 'TEMPERATURE_COLD' : 'PAYMENT_SYSTEM';

            $incident = PostgresFixtureBuilder::insertIncident(
                $pdo,
                $ticket,
                $locationId,
                $machineId,
                [
                    'status' => $slot === SHV05_PERF_INCIDENTS_PER_MACHINE ? 'RESOLVED' : 'CLOSED',
                    'category' => $category,
                    'urgency' => 'MEDIUM',
                    'dispatch_level' => 'L2_SAT',
                    'sla_tier_snapshot' => 'STANDARD',
                    'sla_target_minutes' => $machineIndex % 4 === 0 ? 1440 : 240,
                    'created_at' => $createdAt,
                    'resolved_at' => $resolvedAt,
                    'closed_at' => date('Y-m-d H:i:sP', $resolvedTimestamp + 3600),
                    'resolution_diagnosis' => $diagnosis,
                    'resolution_action' => $action,
                    'assigned_technician_id' => $technicianId,
                ]
            );

            $document = json_encode([
                'version' => 1,
                'ticket_code' => $ticket,
                'resolved_at' => $resolvedAt,
                'location' => ['name' => 'Sede Performance', 'address' => 'Avenida de la Carga 43'],
                'machine' => ['code' => sprintf('PERF-%02d', $machineIndex), 'model' => 'Modelo Perf', 'serial_number' => 'SERIE-PERF'],
                'technician' => ['name' => 'Técnico Perf', 'document' => '87654321X'],
                'diagnosis' => $diagnosis,
                'action' => $action,
                'parts' => [['name' => 'Pieza sintética', 'quantity' => 1]],
            ], JSON_UNESCAPED_UNICODE);

            $insertSheet->execute([
                (int)$incident['id'],
                $technicianId,
                $pngHex,
                $resolvedAt,
                $document,
                $resolvedAt,
            ]);
            $insertSheet->closeCursor();
        }
    }

    for ($cancelledIndex = 1; $cancelledIndex <= SHV05_PERF_CANCELLED; $cancelledIndex++) {
        PostgresFixtureBuilder::insertIncident(
            $pdo,
            sprintf('INC-SHV-PERF-CANCEL-%02d', $cancelledIndex),
            $locationId,
            $machineId,
            [
                'status' => 'CANCELLED',
                'category' => 'OTHER',
                'urgency' => 'LOW',
                'dispatch_level' => 'L2_SAT',
                'created_at' => sprintf('2026-12-%02d 09:00:00+01', 20 + $cancelledIndex),
                'cancelled_at' => sprintf('2026-12-%02d 12:00:00+01', 20 + $cancelledIndex),
                'cancellation_reason' => 'Cancelación sintética de la prueba de carga.',
            ]
        );
    }

    $location = (new PdoLocationRepository($pdo))->findBySiteCode('SHV-PERF');
    if ($location === null) {
        throw new RuntimeException('La sede de la prueba de carga no se encontró en el esquema aislado.');
    }

    $service = new SiteServiceHistoryService(
        new PdoSiteServiceHistoryRepository($pdo),
        new AuditLogger(new PdoAuditLogRepository($pdo))
    );
    $filter = SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => '2026-12',
        'page' => '1',
        'per_page' => '50',
    ]);

    $measure = static function (callable $operation) use ($percentile95): array {
        for ($warmup = 0; $warmup < SHV05_PERF_WARMUPS; $warmup++) {
            $operation();
        }

        $samples = [];
        for ($iteration = 0; $iteration < SHV05_PERF_SAMPLES; $iteration++) {
            $started = hrtime(true);
            $operation();
            $samples[] = (hrtime(true) - $started) / 1_000_000;
        }

        return $samples;
    };

    $listSamples = $measure(static fn (): array => $service->listHistory($location, $filter));
    $summarySamples = $measure(static fn (): array => $service->getMonthlySlaSummary($location, '2026-12'));
    $reportSamples = $measure(static fn (): array => $service->getMonthlySlaReport($location, '2026-12'));

    $list = $service->listHistory($location, $filter);
    $summary = $service->getMonthlySlaSummary($location, '2026-12');
    $report = $service->getMonthlySlaReport($location, '2026-12');

    $assert(
        'El listado pagina 50 de las 120 actuaciones del parque',
        count($list['items']) === 50
        && ($list['pagination']['total'] ?? 0) === SHV05_PERF_MACHINES * SHV05_PERF_INCIDENTS_PER_MACHINE + SHV05_PERF_CANCELLED
        && count($list['available_filters']['machines'] ?? []) === SHV05_PERF_MACHINES,
        sprintf('items=%d total=%d', count($list['items']), (int)($list['pagination']['total'] ?? -1))
    );

    $assert(
        'El resumen cubre 120 intervenciones y 5 cancelaciones',
        ($summary['summary']['resolved_total'] ?? 0) === SHV05_PERF_MACHINES * SHV05_PERF_INCIDENTS_PER_MACHINE
        && ($summary['summary']['cancelled_total'] ?? 0) === SHV05_PERF_CANCELLED,
        json_encode($summary['summary'] ?? [])
    );

    $assert(
        'El informe desglosa las 40 máquinas',
        count($report['by_machine'] ?? []) === SHV05_PERF_MACHINES
        && ($report['interventions_total'] ?? 0) === SHV05_PERF_MACHINES * SHV05_PERF_INCIDENTS_PER_MACHINE,
        sprintf('maquinas=%d intervenciones=%d', count($report['by_machine'] ?? []), (int)($report['interventions_total'] ?? -1))
    );

    foreach ([
        'listHistory' => $listSamples,
        'getMonthlySlaSummary' => $summarySamples,
        'getMonthlySlaReport' => $reportSamples,
    ] as $useCase => $samples) {
        $p95 = $percentile95($samples);
        $assert(
            "{$useCase} mantiene p95 < 250 ms sobre PostgreSQL real",
            $p95 < SHV05_PERF_P95_BUDGET_MS,
            sprintf(
                'muestras=%d · p95=%.1f ms · max=%.1f ms · presupuesto=%.0f ms',
                count($samples),
                $p95,
                max($samples),
                SHV05_PERF_P95_BUDGET_MS
            )
        );
    }

    $enums = (int)$pdo->query(
        "SELECT COUNT(*) FROM pg_type t
           JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE t.typtype = 'e' AND n.nspname = current_schema()"
    )->fetchColumn();
    $assert('El esquema aislado conserva 67 tipos ENUM', $enums === 67, 'contados ' . $enums);

    $exitCode = $failures === 0 ? 0 : 1;
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[EXCEPCIÓN] " . $exception->getMessage() . "\n" . $exception->getTraceAsString() . "\n");
    $exitCode = 1;
} finally {
    try {
        if ($schemaReady) {
            PostgresFixtureBuilder::dropIsolationSchema($pdo, SHV05_PERF_SCHEMA);
        }
        $statement = $pdo->prepare('SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = ?');
        $statement->execute([SHV05_PERF_SCHEMA]);
        $residue = (int)$statement->fetchColumn();
    } catch (Throwable $exception) {
        fwrite(STDERR, "\n[RESIDUO] No se pudo verificar la limpieza: " . $exception->getMessage() . "\n");
        $exitCode = 1;
    }
}

$assert('El esquema aislado no deja residuo', $residue === 0, 'encontrados ' . (int)$residue);

echo "\n RESULTADO: " . ($failures === 0 ? 'VERDE' : 'ROJO') . " · {$assertions} aserciones · {$failures} fallos\n";
echo " Total Aserciones: {$assertions}\n";

exit($failures === 0 ? 0 : 1);
