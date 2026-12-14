<?php

declare(strict_types=1);

/**
 * SiteServiceHistoryDomainTest · T-SHV-01
 *
 * Certifica el dominio puro del Archivo Histórico de Actuaciones, SLA y
 * Albaranes A4 en el Portal de Sede (Módulo 43; `D1`–`D4`, `C1`–`C4`, `Q2`–`Q4`,
 * `Q6`, `QA-3`, `QA-4`, Art. II, Art. V.4).
 *
 * Bloques que cubre:
 *
 *   1. **Validación de filtros (`RF-01.2`, `C1`, `C3`).** Mes por defecto en
 *      `Europe/Madrid`, `'all'` permitido solo en el listado, ventana
 *      semiabierta `[01 00:00:00, siguiente 00:00:00)`, `#` recortado en `q`,
 *      paginación `1..50` y rechazo `400 INVALID_FILTER_PARAMS` / `400
 *      INVALID_SHEET_ID` con el campo culpable en el mensaje.
 *   2. **Proyección de fila histórica (`RF-01.3`, `RF-02`, `Q2`–`Q4`, `QA-4`).**
 *      SLA neto descontando `PENDING_INFO`, techo sanitario de `240 min` del
 *      Art. II, exclusión de `CANCELLED` y `CLOSED` sin `resolved_at`, ventana
 *      de garantía de `48 h`, alias enmascarado por nivel de despacho y regla
 *      `S7` de la hoja vigente.
 *   3. **Resumen mensual (`RF-02`, `Q3`, `Q4`, `QA-4`).** Paridad
 *      `L1_RESTOCKER` + `L2_SAT` en SLA/MTTR, solo `L2_SAT` en el denominador de
 *      albaranes, alerta de frío, tasas sin denominador en `null` y perfiles
 *      mixtos.
 *   4. **Informe mensual A4 (`RF-04.1`, `Q6`, `QA-3`).** Orden sanitario
 *      `cold_chain_breached_count DESC, breached_count DESC, resolved_count
 *      DESC, machine_code ASC`, tabla `interventions` acotada a `200` filas y
 *      `interventions_truncated`.
 *   5. **Proyector A4 (`RF-03.2`, `Q6`, Art. V.4).** Lista blanca estricta,
 *      `parts` solo `{name, quantity}`, técnico enmascarado y `signer_document`
 *      con los 4 últimos caracteres visibles.
 *
 * CATEGORÍA: hermética (`tests/unit/`). No toca PostgreSQL ni el reloj del
 * sistema: cada instante de referencia se declara como argumento explícito.
 *
 * Dogma Vanilla: PHP 8.2+ puro, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../../src/autoload.php';

use VendGuard\Application\DTO\SiteServiceHistoryFilterDto;
use VendGuard\Core\Service\SiteServiceHistoryCalculator;
use VendGuard\Core\Service\SiteServiceHistoryFilterValidator;
use VendGuard\Core\Service\SiteServiceSheetProjector;

$assertions = 0;

function assertShvCondition(bool $condition, string $message): void
{
    global $assertions;
    $assertions++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function assertShvSame(mixed $expected, mixed $actual, string $message): void
{
    assertShvCondition(
        $expected === $actual,
        $message . ' (esperado ' . var_export($expected, true) . ', recibido ' . var_export($actual, true) . ')'
    );
}

function assertShvFloat(float $expected, float $actual, string $message): void
{
    assertShvCondition(
        abs($expected - $actual) < 0.00001,
        $message . ' (esperado ' . $expected . ', recibido ' . $actual . ')'
    );
}

/**
 * Comprueba el código del contrato y el campo exacto publicado en el mensaje.
 */
function assertShvRejects(callable $action, string $expectedCode, string $expectedField, string $message): void
{
    try {
        $action();
    } catch (InvalidArgumentException $exception) {
        assertShvCondition(
            str_contains($exception->getMessage(), $expectedCode),
            $message . ' (falta el código ' . $expectedCode . ': ' . $exception->getMessage() . ')'
        );
        assertShvCondition(
            str_contains($exception->getMessage(), 'field: ' . $expectedField),
            $message . ' (campo esperado ' . $expectedField . ': ' . $exception->getMessage() . ')'
        );

        return;
    }

    throw new RuntimeException($message . ' (no se lanzó InvalidArgumentException)');
}

function shvNow(string $value = '2026-12-13 10:00:00'): DateTimeImmutable
{
    return new DateTimeImmutable($value, new DateTimeZone('Europe/Madrid'));
}

/**
 * Fila canónica que `PdoSiteServiceHistoryRepository` entregará en T-SHV-02.
 *
 * @param array<string, mixed> $overrides
 * @return array<string, mixed>
 */
function shvResolvedRecord(array $overrides = []): array
{
    return array_merge([
        'incident_id' => 101,
        'ticket_code' => 'INC-2026-000101',
        'machine_id' => 7,
        'machine_code' => 'MAQ-007',
        'machine_model' => 'Jofemar Vision',
        'machine_type' => 'COLD_DRINKS',
        'machine_is_active' => true,
        'category' => 'PAYMENT_SYSTEM',
        'urgency' => 'MEDIUM',
        'status' => 'RESOLVED',
        'dispatch_level' => 'L2_SAT',
        'sla_tier' => 'STANDARD',
        'sla_target_minutes' => 1440,
        'created_at' => '2026-12-01 09:00:00',
        'resolved_at' => '2026-12-01 10:00:00',
        'closed_at' => null,
        'cancelled_at' => null,
        'pending_info_seconds' => 0,
        'assigned_technician_id' => 12,
        'technician_id' => null,
        'has_current_service_sheet' => true,
        'service_sheet_signed' => true,
        'service_sheet_absent' => false,
        'service_sheets_count' => 1,
    ], $overrides);
}

try {
    // ─────────────────────────────────────────────────────────────────────────
    // 1. DTO y validador de filtros (`RF-01.2`, `C1`, `C3`)
    // ─────────────────────────────────────────────────────────────────────────
    $default = SiteServiceHistoryFilterValidator::validateListFilters([], shvNow());

    assertShvSame('2026-12', $default->month(), 'Sin month, el listado toma el mes actual en Europe/Madrid (C1)');
    assertShvSame('2026-12-01 00:00:00', $default->fromAt()?->format('Y-m-d H:i:s'), 'La ventana empieza el día 1 a las 00:00:00');
    assertShvSame('2027-01-01 00:00:00', $default->toExclusiveAt()?->format('Y-m-d H:i:s'), 'La ventana cierra en el mes siguiente (intervalo semiabierto)');
    assertShvSame(1, $default->page(), 'La página por defecto es 1 (C3)');
    assertShvSame(20, $default->perPage(), 'El tamaño de página por defecto es 20 (C3)');
    assertShvCondition($default->isAllMonths() === false, 'Un mes concreto no es «todos los meses»');
    assertShvSame(
        ['month', 'machine_id', 'status', 'sla_outcome', 'q', 'page', 'per_page'],
        array_keys($default->toArray()),
        'El bloque filters publica las siete claves del contrato §2.1'
    );
    assertShvSame($default->toArray(), $default->jsonSerialize(), 'El DTO serializa como el bloque filters');

    $all = SiteServiceHistoryFilterValidator::validateListFilters(['month' => 'all'], shvNow());
    assertShvSame(SiteServiceHistoryFilterDto::MONTH_ALL, $all->month(), 'El listado admite month=all (C1)');
    assertShvCondition($all->isAllMonths() === true, 'month=all se reconoce como histórico completo');
    assertShvCondition($all->fromAt() === null && $all->toExclusiveAt() === null, 'month=all no construye ventana mensual (C1)');

    $february = SiteServiceHistoryFilterValidator::validateListFilters(['month' => '2026-02'], shvNow());
    assertShvSame('2026-03-01 00:00:00', $february->toExclusiveAt()?->format('Y-m-d H:i:s'), 'Febrero cierra el 1 de marzo (semibierto)');

    $utcNow = new DateTimeImmutable('2026-12-31 23:30:00', new DateTimeZone('UTC'));
    $madridMonth = SiteServiceHistoryFilterValidator::validateListFilters([], $utcNow);
    assertShvSame('2027-01', $madridMonth->month(), 'El mes por defecto se calcula en Europe/Madrid, no en UTC (C1)');

    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['month' => '2026-13'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'month',
        'Un mes fuera de 01..12 se rechaza (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['month' => '2026-12-01'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'month',
        'Un month con día se rechaza (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateMonthQuery(['month' => 'all'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'month',
        'El resumen mensual no admite month=all (C1)'
    );

    $monthDefault = SiteServiceHistoryFilterValidator::validateMonthQuery([], shvNow());
    assertShvSame('2026-12', $monthDefault['month'], 'Sin month, el resumen toma el mes actual en Europe/Madrid (C1)');
    $monthEmpty = SiteServiceHistoryFilterValidator::validateMonthQuery(['month' => ''], shvNow());
    assertShvSame('2026-12', $monthEmpty['month'], 'Un month vacío equivale a no enviarlo (C1)');

    $monthQuery = SiteServiceHistoryFilterValidator::validateMonthQuery(['month' => '2026-12'], shvNow());
    assertShvSame('2026-12', $monthQuery['month'], 'validateMonthQuery devuelve el mes normalizado');
    assertShvSame('Diciembre 2026', $monthQuery['month_label'], 'El mes viaja con etiqueta legible en español');
    assertShvSame('2026-12-01 00:00:00', $monthQuery['from_at']->format('Y-m-d H:i:s'), 'El resumen mensual publica el inicio de la ventana');
    assertShvSame('2027-01-01 00:00:00', $monthQuery['to_exclusive_at']->format('Y-m-d H:i:s'), 'El resumen mensual publica el fin exclusivo');

    $filtered = SiteServiceHistoryFilterValidator::validateListFilters([
        'month' => '2026-12',
        'machine_id' => '7',
        'status' => 'closed',
        'sla_outcome' => 'BREACHED',
        'q' => '   #INC-2026-000101   ',
        'page' => '3',
        'per_page' => '50',
    ], shvNow());
    assertShvSame(7, $filtered->machineId(), 'machine_id se normaliza a entero positivo (C3)');
    assertShvSame('CLOSED', $filtered->status(), 'status se normaliza a mayúsculas del contrato (C3)');
    assertShvSame('BREACHED', $filtered->slaOutcome(), 'sla_outcome se valida contra el catálogo (C3)');
    assertShvSame('INC-2026-000101', $filtered->query(), 'q recorta espacios y el # inicial (QA-4)');
    assertShvSame(3, $filtered->page(), 'page admite enteros positivos (C3)');
    assertShvSame(50, $filtered->perPage(), 'per_page admite el máximo de 50 (C3)');

    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['machine_id' => '0'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'machine_id',
        'machine_id 0 se rechaza (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['machine_id' => 'abc'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'machine_id',
        'machine_id no numérico se rechaza (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['status' => 'OPEN'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'status',
        'status fuera del catálogo se rechaza (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['sla_outcome' => 'LATE'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'sla_outcome',
        'sla_outcome fuera del catálogo se rechaza (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['q' => str_repeat('A', 65)], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'q',
        'q superior a 64 caracteres se rechaza (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['page' => '0'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'page',
        'page 0 se rechaza (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['per_page' => '51'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'per_page',
        'per_page superior a 50 se rechaza (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateListFilters(['per_page' => '0'], shvNow()),
        SiteServiceHistoryFilterValidator::INVALID_FILTER_PARAMS,
        'per_page',
        'per_page 0 se rechaza (C3)'
    );

    assertShvSame(null, SiteServiceHistoryFilterValidator::validateSheetId(null), 'sheet_id ausente equivale a la hoja vigente');
    assertShvSame(null, SiteServiceHistoryFilterValidator::validateSheetId('  '), 'sheet_id vacío equivale a la hoja vigente');
    assertShvSame(15, SiteServiceHistoryFilterValidator::validateSheetId('15'), 'sheet_id numérico se normaliza a entero');
    assertShvSame(15, SiteServiceHistoryFilterValidator::validateSheetId(15), 'sheet_id entero se conserva');
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateSheetId('0'),
        SiteServiceHistoryFilterValidator::INVALID_SHEET_ID,
        'sheet_id',
        'sheet_id 0 responde 400 INVALID_SHEET_ID (C3)'
    );
    assertShvRejects(
        static fn() => SiteServiceHistoryFilterValidator::validateSheetId('abc'),
        SiteServiceHistoryFilterValidator::INVALID_SHEET_ID,
        'sheet_id',
        'sheet_id no numérico responde 400 INVALID_SHEET_ID (C3)'
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Proyección de una fila histórica (`RF-01.3`, `Q2`–`Q4`, `QA-4`)
    // ─────────────────────────────────────────────────────────────────────────
    $row = SiteServiceHistoryCalculator::buildHistoryRow(shvResolvedRecord(), shvNow('2026-12-01 12:00:00'));

    assertShvSame(101, $row['incident_id'], 'La fila conserva el identificador del expediente');
    assertShvSame('INC-2026-000101', $row['ticket_code'], 'La fila conserva el código de ticket');
    assertShvSame('Resuelta (en garantía 48 h)', $row['status_label'], 'Una RESOLVED de hace 2 h muestra la etiqueta de garantía (D1)');
    assertShvSame(true, $row['in_warranty_window'], 'Dentro de 48 h in_warranty_window es true (RF-01.1)');
    assertShvSame(3600, $row['net_resolution_seconds'], 'El neto es resolved_at - created_at sin pausas (D2)');
    assertShvSame(0, $row['pending_info_seconds'], 'pending_info_seconds se publica como entero (D2)');
    assertShvSame('COMPLIANT', $row['sla_outcome'], 'Un neto bajo el objetivo es COMPLIANT (D2)');
    assertShvSame(1440, $row['effective_sla_target_minutes'], 'Sin riesgo de frío se usa el objetivo contractual (D2)');
    assertShvSame(false, $row['is_cold_chain_risk'], 'COLD_DRINKS no activa el techo sanitario (Art. II)');
    assertShvSame(true, $row['can_open_service_sheet'], 'Una resolución SAT permite abrir albarán (C4)');
    assertShvSame(false, $row['is_level1_restocker'], 'Una resolución SAT no es Nivel 1 (M36)');
    assertShvSame('Servicio Técnico Oficial · Operador #12', $row['technician_alias'], 'El operario SAT se enmascara con su identificador (Q3)');
    assertShvSame('2026-12-01 10:00:00', $row['effective_activity_at'], 'La actividad efectiva usa resolved_at cuando existe (D2)');
    assertShvSame(true, $row['has_current_service_sheet'], 'La regla S7 publica la hoja vigente (Q4)');
    assertShvSame(true, $row['service_sheet_signed'], 'La regla S7 publica la firma de la hoja vigente (Q4)');
    assertShvSame(false, $row['service_sheet_absent'], 'La regla S7 publica la ausencia de la hoja vigente (Q4)');
    assertShvSame(1, $row['service_sheets_count'], 'El conteo total de hojas viaja como entero (Q4)');
    assertShvCondition(!array_key_exists('cancellation_reason', $row), 'cancellation_reason jamás se proyecta (Q2)');
    assertShvCondition(!array_key_exists('technician_id', $row), 'technician_id crudo jamás se proyecta (QA-4)');
    assertShvCondition(!array_key_exists('assigned_technician_id', $row), 'assigned_technician_id crudo jamás se proyecta (QA-4)');

    $outOfWarranty = SiteServiceHistoryCalculator::buildHistoryRow(
        shvResolvedRecord(),
        shvNow('2026-12-03 11:00:00')
    );
    assertShvSame(false, $outOfWarranty['in_warranty_window'], 'Pasadas 49 h la garantía de 48 h expira (RF-01.1)');
    assertShvSame('Resuelta', $outOfWarranty['status_label'], 'Fuera de garantía la etiqueta es «Resuelta» (D1)');

    $paused = SiteServiceHistoryCalculator::buildHistoryRow(
        shvResolvedRecord(['pending_info_seconds' => 1800]),
        shvNow('2026-12-01 12:00:00')
    );
    assertShvSame(1800, $paused['net_resolution_seconds'], 'Las pausas PENDING_INFO se descuentan del neto (D2)');
    assertShvSame(1800, $paused['pending_info_seconds'], 'pending_info_seconds se publica sin recortar (D2)');

    $coldBreached = SiteServiceHistoryCalculator::buildHistoryRow(
        shvResolvedRecord([
            'machine_type' => 'PERISHABLE_FOOD',
            'category' => 'TEMPERATURE_COLD',
            'urgency' => 'HIGH',
            'sla_target_minutes' => 1440,
            'resolved_at' => '2026-12-01 13:01:00',
        ]),
        shvNow('2026-12-01 14:00:00')
    );
    assertShvSame(true, $coldBreached['is_cold_chain_risk'], 'PERISHABLE_FOOD activa el riesgo sanitario (Art. II)');
    assertShvSame(240, $coldBreached['effective_sla_target_minutes'], 'El techo sanitario es 240 min aunque el contrato diga 1440 (Art. II)');
    assertShvSame(14460, $coldBreached['net_resolution_seconds'], 'El neto del frío se mide al segundo (D2)');
    assertShvSame('BREACHED', $coldBreached['sla_outcome'], 'Superar 240 min es BREACHED (Art. II)');

    $coldExact = SiteServiceHistoryCalculator::buildHistoryRow(
        shvResolvedRecord([
            'machine_type' => 'COMBO',
            'category' => 'TEMPERATURE_COLD',
            'resolved_at' => '2026-12-01 13:00:00',
        ]),
        shvNow('2026-12-01 14:00:00')
    );
    assertShvSame(240, $coldExact['effective_sla_target_minutes'], 'Una COMBO con frío también recibe 240 min (Art. II)');
    assertShvSame('COMPLIANT', $coldExact['sla_outcome'], 'El techo de 240 min se cumple con igualdad exacta (D2)');

    $cancelled = SiteServiceHistoryCalculator::buildHistoryRow(
        shvResolvedRecord([
            'status' => 'CANCELLED',
            'resolved_at' => null,
            'cancelled_at' => '2026-12-02 08:00:00',
            'cancellation_reason' => 'Texto interno de coordinación que jamás debe salir',
        ]),
        shvNow('2026-12-02 09:00:00')
    );
    assertShvSame('Cancelada', $cancelled['status_label'], 'CANCELLED muestra la etiqueta neutra (Q2)');
    assertShvSame(SiteServiceHistoryCalculator::CANCELLATION_NOTICE, $cancelled['cancellation_notice'], 'CANCELLED publica la nota fija neutra (Q2)');
    assertShvSame(null, $cancelled['net_resolution_seconds'], 'CANCELLED no tiene neto (QA-4)');
    assertShvSame(null, $cancelled['pending_info_seconds'], 'CANCELLED no tiene pausas (QA-4)');
    assertShvSame('NOT_APPLICABLE', $cancelled['sla_outcome'], 'CANCELLED queda fuera de denominadores (QA-4)');
    assertShvSame(false, $cancelled['in_warranty_window'], 'CANCELLED nunca está en garantía (D1)');
    assertShvSame(false, $cancelled['can_open_service_sheet'], 'CANCELLED no abre albarán (C4)');
    assertShvSame('2026-12-02 08:00:00', $cancelled['effective_activity_at'], 'CANCELLED ordena por cancelled_at (D2)');
    assertShvCondition(!array_key_exists('cancellation_reason', $cancelled), 'El motivo libre de cancelación no sale de Sede (Q2)');

    $closedWithoutResolution = SiteServiceHistoryCalculator::buildHistoryRow(
        shvResolvedRecord(['status' => 'CLOSED', 'resolved_at' => null, 'closed_at' => '2026-12-02 18:00:00']),
        shvNow('2026-12-03 09:00:00')
    );
    assertShvSame(null, $closedWithoutResolution['net_resolution_seconds'], 'CLOSED sin resolved_at no tiene neto (QA-4)');
    assertShvSame('NOT_APPLICABLE', $closedWithoutResolution['sla_outcome'], 'CLOSED sin resolved_at es NOT_APPLICABLE (QA-4)');
    assertShvSame(1440, $closedWithoutResolution['effective_sla_target_minutes'], 'El objetivo efectivo se publica aunque no haya neto (QA-4)');
    assertShvSame('2026-12-02 18:00:00', $closedWithoutResolution['effective_activity_at'], 'CLOSED ordena por closed_at cuando no hay resolución (D2)');

    $levelOne = SiteServiceHistoryCalculator::buildHistoryRow(
        shvResolvedRecord(['dispatch_level' => 'L1_RESTOCKER', 'assigned_technician_id' => 42]),
        shvNow('2026-12-01 12:00:00')
    );
    assertShvSame(true, $levelOne['is_level1_restocker'], 'L1_RESTOCKER se marca como Nivel 1 (M36)');
    assertShvSame('Servicio de Reposición · Operador #42', $levelOne['technician_alias'], 'El reponedor usa su alias propio (Q3)');
    assertShvSame(false, $levelOne['can_open_service_sheet'], 'L1_RESTOCKER no genera albarán SAT (C4)');

    $sheetOperator = SiteServiceHistoryCalculator::buildHistoryRow(
        shvResolvedRecord(['technician_id' => 99, 'assigned_technician_id' => 12]),
        shvNow('2026-12-01 12:00:00')
    );
    assertShvSame('Servicio Técnico Oficial · Operador #99', $sheetOperator['technician_alias'], 's.technician_id manda sobre assigned_technician_id (QA-4)');

    $neverAssigned = SiteServiceHistoryCalculator::buildHistoryRow(
        shvResolvedRecord(['assigned_technician_id' => null, 'technician_id' => null]),
        shvNow('2026-12-01 12:00:00')
    );
    assertShvSame(null, $neverAssigned['technician_alias'], 'Sin asignación no se inventa alias (RF-01.3)');

    assertShvSame(
        SiteServiceHistoryCalculator::CANCELLATION_NOTICE,
        SiteServiceHistoryCalculator::neutralizeCancellationNotice('CANCELLED'),
        'neutralizeCancellationNotice devuelve la nota neutra (Q2)'
    );
    assertShvSame(
        null,
        SiteServiceHistoryCalculator::neutralizeCancellationNotice('RESOLVED'),
        'neutralizeCancellationNotice es null fuera de CANCELLED (Q2)'
    );
    assertShvSame(
        'Servicio de Reposición',
        SiteServiceHistoryCalculator::maskOperatorAlias(null, 'L1_RESTOCKER'),
        'maskOperatorAlias sin operario no añade identificador (Q3)'
    );
    assertShvSame(
        'Servicio Técnico Oficial · Operador #07',
        SiteServiceHistoryCalculator::maskOperatorAlias(7, 'L2_SAT'),
        'maskOperatorAlias rellena el identificador a dos dígitos (Q3)'
    );

    // ─────────────────────────────────────────────────────────────────────────
    // 3. Resumen mensual (`RF-02`, `Q3`, `Q4`, `QA-4`, Art. II)
    // ─────────────────────────────────────────────────────────────────────────
    $satCompliant = shvResolvedRecord();
    $restockerCompliant = shvResolvedRecord([
        'incident_id' => 102,
        'ticket_code' => 'INC-2026-000102',
        'dispatch_level' => 'L1_RESTOCKER',
        'assigned_technician_id' => 42,
    ]);
    $coldSatBreached = shvResolvedRecord([
        'incident_id' => 103,
        'ticket_code' => 'INC-2026-000103',
        'machine_id' => 8,
        'machine_code' => 'MAQ-008',
        'machine_type' => 'PERISHABLE_FOOD',
        'category' => 'TEMPERATURE_COLD',
        'urgency' => 'CRITICAL',
        'resolved_at' => '2026-12-01 13:01:00',
        'service_sheet_signed' => false,
        'service_sheet_absent' => true,
        'service_sheets_count' => 2,
    ]);

    $summary = SiteServiceHistoryCalculator::buildSummary(
        [$satCompliant, $restockerCompliant, $coldSatBreached],
        2
    );

    assertShvSame(3, $summary['resolved_total'], 'L1 y L2 computan juntos en resolved_total (Q3)');
    assertShvSame(2, $summary['cancelled_total'], 'cancelled_total es informativo y ajeno al SLA (RF-02)');
    assertShvSame(2, $summary['sla_compliant_count'], 'Dos actuaciones cumplen el objetivo (D2)');
    assertShvSame(1, $summary['sla_breached_count'], 'Una actuación supera el objetivo (D2)');
    assertShvFloat(66.67, $summary['sla_compliance_pct'], 'El cumplimiento se redondea a dos decimales (RF-02)');
    assertShvSame(7220, $summary['avg_net_mttr_seconds'], 'El MTTR medio se redondea al segundo (RF-02)');
    assertShvSame(1, $summary['cold_chain_total'], 'Solo la máquina de frío entra en cold_chain_total (Art. II)');
    assertShvSame(0, $summary['cold_chain_compliant_count'], 'La actuación de frío incumplió (Art. II)');
    assertShvSame(1, $summary['cold_chain_breached_count'], 'La actuación de frío superó 240 min (Art. II)');
    assertShvFloat(0.0, $summary['cold_chain_compliance_pct'], 'El cumplimiento de frío sin aprobados es 0,00 % (Art. II)');
    assertShvSame(true, $summary['has_cold_chain_alert'], 'Un incumplimiento térmico activa la alerta sanitaria (RF-02.2)');
    assertShvSame(2, $summary['sat_resolved_total'], 'Solo L2_SAT entra en sat_resolved_total (Q3)');
    assertShvSame(1, $summary['signed_sheets_count'], 'Solo la hoja vigente firmada cuenta (Q4)');
    assertShvSame(1, $summary['attested_absence_sheets_count'], 'La ausencia de la hoja vigente también cuenta (Q4)');
    assertShvSame(false, $summary['mixed_sla_tiers_in_month'], 'Un solo perfil contractual no mezcla perfiles (QA-4)');
    assertShvSame(
        [
            'resolved_total',
            'cancelled_total',
            'sla_compliant_count',
            'sla_breached_count',
            'sla_compliance_pct',
            'avg_net_mttr_seconds',
            'cold_chain_total',
            'cold_chain_compliant_count',
            'cold_chain_breached_count',
            'cold_chain_compliance_pct',
            'has_cold_chain_alert',
            'sat_resolved_total',
            'signed_sheets_count',
            'attested_absence_sheets_count',
            'mixed_sla_tiers_in_month',
        ],
        array_keys($summary),
        'El resumen publica las quince claves del contrato §2.2'
    );

    $mixed = SiteServiceHistoryCalculator::buildSummary([
        $satCompliant,
        shvResolvedRecord(['incident_id' => 104, 'sla_tier' => 'PRIORITY_CORPORATE']),
    ]);
    assertShvSame(true, $mixed['mixed_sla_tiers_in_month'], 'Dos perfiles en el mes activan la nota de perfiles mixtos (QA-4)');

    $empty = SiteServiceHistoryCalculator::buildSummary([], 0);
    assertShvSame(0, $empty['resolved_total'], 'Un mes vacío no inventa actuaciones (C1)');
    assertShvSame(null, $empty['sla_compliance_pct'], 'Sin denominador el cumplimiento es null, no 0 % (RF-02)');
    assertShvSame(null, $empty['avg_net_mttr_seconds'], 'Sin denominador el MTTR es null (RF-02)');
    assertShvSame(null, $empty['cold_chain_compliance_pct'], 'Sin frío el cumplimiento térmico es null (RF-02)');
    assertShvSame(false, $empty['has_cold_chain_alert'], 'Un mes vacío no dispara la alerta sanitaria (RF-02.2)');
    assertShvSame(false, $empty['mixed_sla_tiers_in_month'], 'Sin datos no hay perfiles mixtos (QA-4)');

    $cancelledOnly = SiteServiceHistoryCalculator::buildSummary([
        shvResolvedRecord(['status' => 'CANCELLED', 'resolved_at' => null, 'cancelled_at' => '2026-12-02 08:00:00']),
    ], 1);
    assertShvSame(0, $cancelledOnly['resolved_total'], 'Una fila CANCELLED nunca entra en el denominador SLA (QA-4)');
    assertShvSame(1, $cancelledOnly['cancelled_total'], 'La cancelación se informa aparte (RF-02)');

    // ─────────────────────────────────────────────────────────────────────────
    // 4. Informe mensual A4 (`RF-04.1`, `Q6`, `QA-3`)
    // ─────────────────────────────────────────────────────────────────────────
    $snackBreached = shvResolvedRecord([
        'incident_id' => 201,
        'ticket_code' => 'INC-2026-000201',
        'machine_id' => 20,
        'machine_code' => 'MAQ-020',
        'machine_model' => 'Necta Snakky',
        'machine_type' => 'SNACKS',
        'category' => 'PRODUCT_JAM',
        'urgency' => 'LOW',
        'sla_tier' => 'STANDARD',
        'created_at' => '2026-12-02 08:00:00',
        'resolved_at' => '2026-12-03 09:00:00',
    ]);
    $snackCompliant = shvResolvedRecord([
        'incident_id' => 202,
        'ticket_code' => 'INC-2026-000202',
        'machine_id' => 20,
        'machine_code' => 'MAQ-020',
        'machine_model' => 'Necta Snakky',
        'machine_type' => 'SNACKS',
        'category' => 'PAYMENT_SYSTEM',
        'urgency' => 'LOW',
        'created_at' => '2026-12-04 08:00:00',
        'resolved_at' => '2026-12-04 09:00:00',
    ]);
    $coldMachineBreached = shvResolvedRecord([
        'incident_id' => 203,
        'ticket_code' => 'INC-2026-000203',
        'machine_id' => 21,
        'machine_code' => 'MAQ-021',
        'machine_model' => 'Jofemar Cold',
        'machine_type' => 'PERISHABLE_FOOD',
        'category' => 'TEMPERATURE_COLD',
        'urgency' => 'HIGH',
        'created_at' => '2026-12-05 08:00:00',
        'resolved_at' => '2026-12-05 13:00:00',
        'service_sheet_signed' => false,
        'service_sheet_absent' => true,
    ]);

    $report = SiteServiceHistoryCalculator::buildMonthlyReport(
        [$snackBreached, $snackCompliant, $coldMachineBreached],
        1
    );

    assertShvSame(3, $report['interventions_total'], 'El informe informa del total real del mes (Q6)');
    assertShvSame(200, $report['interventions_limit'], 'El tope de la tabla de intervenciones es 200 (Q6)');
    assertShvSame(false, $report['interventions_truncated'], 'Con menos de 200 filas no hay truncado (Q6)');
    assertShvSame(3, $report['summary']['resolved_total'], 'El resumen del informe agrega el 100 % del mes (Q6)');
    assertShvSame(2, count($report['by_machine']), 'Solo las máquinas con actuaciones resueltas aparecen (RF-04.1)');
    assertShvSame('MAQ-021', $report['by_machine'][0]['machine_code'], 'El incumplimiento térmico sube al inicio (QA-3)');
    assertShvSame('MAQ-020', $report['by_machine'][1]['machine_code'], 'Después se ordena por incumplimiento general (QA-3)');
    assertShvSame(1, $report['by_machine'][0]['cold_chain_breached_count'], 'El desglose publica el incumplimiento térmico por máquina (QA-3)');
    assertShvSame(2, $report['by_machine'][1]['resolved_count'], 'El desglose cuenta las actuaciones de la máquina (QA-3)');
    assertShvSame(1, $report['by_machine'][1]['breached_count'], 'El desglose cuenta los incumplimientos de la máquina (QA-3)');
    assertShvFloat(50.0, $report['by_machine'][1]['compliance_pct'], 'El cumplimiento por máquina se redondea a dos decimales (QA-3)');
    assertShvSame(46800, $report['by_machine'][1]['avg_net_mttr_seconds'], 'El MTTR por máquina se redondea al segundo (QA-3)');
    assertShvSame(
        [
            'machine_id',
            'machine_code',
            'machine_model',
            'machine_type',
            'machine_is_active',
            'resolved_count',
            'compliant_count',
            'breached_count',
            'compliance_pct',
            'avg_net_mttr_seconds',
            'cold_chain_breached_count',
        ],
        array_keys($report['by_machine'][0]),
        'El desglose por máquina publica las once claves del contrato §2.3'
    );

    assertShvSame(203, $report['interventions'][0]['incident_id'], 'Las intervenciones ordenan por resolved_at descendente (QA-3)');
    assertShvSame('2026-12-05 13:00:00', $report['interventions'][0]['effective_activity_at'], 'La tabla de intervenciones publica la actividad efectiva que consume el A4 (D2)');
    assertShvSame(202, $report['interventions'][1]['incident_id'], 'La segunda intervención es la más reciente restante (QA-3)');
    assertShvSame(201, $report['interventions'][2]['incident_id'], 'La tercera cierra el orden determinista (QA-3)');
    assertShvSame(
        [
            'incident_id',
            'ticket_code',
            'machine_code',
            'machine_model',
            'machine_is_active',
            'category_label',
            'status_label',
            'dispatch_level',
            'technician_alias',
            'sla_tier_label',
            'resolved_at',
            'effective_activity_at',
            'net_resolution_seconds',
            'effective_sla_target_minutes',
            'is_cold_chain_risk',
            'sla_outcome',
            'service_sheet_signed',
        ],
        array_keys($report['interventions'][0]),
        'La tabla de intervenciones publica las diecisiete claves del contrato §2.3'
    );
    assertShvCondition(!array_key_exists('parts', $report['interventions'][0]), 'El informe A4 jamás publica piezas (Q6)');
    assertShvSame(false, $report['interventions'][0]['service_sheet_signed'], 'La regla S7 viaja en la tabla del informe (Q4)');

    $bulk = [];
    for ($index = 1; $index <= 201; $index++) {
        $bulk[] = shvResolvedRecord([
            'incident_id' => 1000 + $index,
            'ticket_code' => sprintf('INC-2026-%06d', 1000 + $index),
            'resolved_at' => sprintf('2026-12-01 %02d:%02d:00', 10 + intdiv($index, 60), $index % 60),
        ]);
    }
    $truncatedReport = SiteServiceHistoryCalculator::buildMonthlyReport($bulk);
    assertShvSame(201, $truncatedReport['interventions_total'], 'El total no se recorta aunque la tabla sí (Q6)');
    assertShvSame(true, $truncatedReport['interventions_truncated'], 'Superar 200 filas marca interventions_truncated (Q6)');
    assertShvSame(200, count($truncatedReport['interventions']), 'La tabla se corta exactamente en 200 filas (Q6)');
    assertShvSame(1201, $truncatedReport['interventions'][0]['incident_id'], 'El truncado conserva las 200 actuaciones más recientes (QA-3)');

    // ─────────────────────────────────────────────────────────────────────────
    // 5. Proyector A4 por lista blanca (`RF-03.2`, `Q6`, Art. V.4)
    // ─────────────────────────────────────────────────────────────────────────
    $rawSheet = [
        'ticket_code' => 'INC-2026-000101',
        'status' => 'RESOLVED',
        'current' => true,
        'document' => [
            'version' => 1,
            'ticket_code' => 'INC-2026-000101',
            'resolved_at' => '2026-12-01 10:00:00',
            'location' => ['name' => 'Hospital Central', 'address' => 'Calle Salud 1'],
            'machine' => ['code' => 'MAQ-007', 'model' => 'Jofemar Vision', 'machine_type' => 'COLD_DRINKS'],
            'technician' => ['name' => 'Juan Pérez', 'technician_id' => 12, 'email' => 'juan@example.test'],
            'diagnosis' => 'Fallo del monedero',
            'action' => 'Sustitución del monedero',
            'parts' => [
                [
                    'name' => 'Monedero MFT',
                    'quantity' => 1,
                    'unit_cost_eur' => 35.5,
                    'internal_code' => 'SP-99',
                    'destination' => 'TALLER',
                ],
            ],
            'internal_notes' => 'No mostrar',
            'root_cause_name' => 'No mostrar',
        ],
        'sheet' => [
            'id' => 55,
            'recorded_at' => '2026-12-01 10:05:00',
            'resolved_at' => '2026-12-01 10:00:00',
            'current' => true,
            'signed' => true,
            'signer_name' => 'Ana Ruiz',
            'signer_document' => '12345678A',
            'png_base64' => 'iVBORw0KGgo=',
            'absence_reason' => null,
            'technician_id' => 12,
        ],
        'history' => [
            [
                'id' => 54,
                'recorded_at' => '2026-11-20 09:05:00',
                'resolved_at' => '2026-11-20 09:00:00',
                'signed' => true,
                'current' => false,
                'signer_document' => '87654321Z',
            ],
        ],
        'cancellation_reason' => 'No mostrar',
        'costs' => ['total' => 35.5],
    ];

    $projected = SiteServiceSheetProjector::project($rawSheet, 12, 'false');

    assertShvSame('INC-2026-000101', $projected['ticket_code'], 'El albarán conserva el código de ticket');
    assertShvSame('RESOLVED', $projected['status'], 'El albarán conserva el estado');
    assertShvSame(true, $projected['current'], 'El albarán conserva la marca de hoja vigente');
    assertShvSame(
        ['version', 'ticket_code', 'resolved_at', 'location', 'machine', 'technician', 'diagnosis', 'action', 'parts'],
        array_keys($projected['document']),
        'El documento publica las nueve claves de la lista blanca §2.4'
    );
    assertShvSame(['name', 'address'], array_keys($projected['document']['location']), 'La sede solo publica nombre y dirección');
    assertShvSame(['code', 'model', 'is_active'], array_keys($projected['document']['machine']), 'La máquina publica código, modelo y baja lógica (C2)');
    assertShvSame(false, $projected['document']['machine']['is_active'], 'La baja lógica de la máquina viaja como booleano (C2)');
    assertShvSame('Hospital Central', $projected['document']['location']['name'], 'La sede conserva su nombre');
    assertShvSame('Jofemar Vision', $projected['document']['machine']['model'], 'La máquina conserva su modelo');
    assertShvSame(
        'Servicio Técnico Oficial · Operador #12',
        $projected['document']['technician']['name'],
        'El técnico se sustituye por el alias oficial (QA-4)'
    );
    assertShvSame(['name'], array_keys($projected['document']['technician']), 'El técnico no filtra identificador ni correo (Art. V.4)');
    assertShvSame(
        [['name' => 'Monedero MFT', 'quantity' => 1]],
        $projected['document']['parts'],
        'Las piezas conservan solo nombre y cantidad (Art. V.4)'
    );
    assertShvSame('Fallo del monedero', $projected['document']['diagnosis'], 'El diagnóstico público se conserva');
    assertShvSame('Sustitución del monedero', $projected['document']['action'], 'La solución pública se conserva');
    assertShvCondition(!array_key_exists('internal_notes', $projected['document']), 'Las notas internas no se proyectan (Art. V.4)');
    assertShvCondition(!array_key_exists('root_cause_name', $projected['document']), 'La causa raíz no se proyecta (Art. V.4)');
    assertShvCondition(!array_key_exists('cancellation_reason', $projected), 'El motivo de cancelación no se proyecta (Q2)');
    assertShvCondition(!array_key_exists('costs', $projected), 'Los costes no se proyectan (Art. V.4)');

    assertShvSame(
        ['id', 'recorded_at', 'resolved_at', 'current', 'signed', 'signer_name', 'signer_document', 'png_base64', 'absence_reason'],
        array_keys($projected['sheet']),
        'La hoja publica las nueve claves de la lista blanca §2.4'
    );
    assertShvSame('*****678A', $projected['sheet']['signer_document'], 'El documento del firmante deja visibles los 4 últimos caracteres (Q6)');
    assertShvSame('Ana Ruiz', $projected['sheet']['signer_name'], 'El nombre del firmante se conserva íntegro (Q6)');
    assertShvSame('iVBORw0KGgo=', $projected['sheet']['png_base64'], 'El trazo PNG se conserva íntegro (Q6)');
    assertShvSame(true, $projected['sheet']['signed'], 'La firma se conserva como booleano');
    assertShvSame(
        [['id', 'recorded_at', 'resolved_at', 'signed', 'current']],
        array_map(static fn(array $item): array => array_keys($item), $projected['history']),
        'El historial publica solo las cinco claves de visita'
    );
    assertShvSame(54, $projected['history'][0]['id'], 'El historial conserva el identificador de la visita previa (Q1)');
    assertShvCondition(!array_key_exists('signer_document', $projected['history'][0]), 'El historial no filtra documentos de firmantes previos (Q6)');

    $shortDocument = SiteServiceSheetProjector::project([
        'ticket_code' => 'INC-2026-000101',
        'status' => 'RESOLVED',
        'current' => false,
        'document' => ['technician' => ['name' => 'Juan Pérez']],
        'sheet' => ['id' => 9, 'signed' => true, 'signer_document' => '567A', 'png_base64' => 'iVBORw0KGgo='],
        'history' => [],
    ], null);
    assertShvSame('*', $shortDocument['sheet']['signer_document'], 'Un documento de 4 caracteres queda totalmente enmascarado (Q6)');
    assertShvSame('Servicio Técnico Oficial', $shortDocument['document']['technician']['name'], 'Sin operario se publica el alias sin número (Q6)');
    assertShvCondition(!array_key_exists('is_active', $shortDocument['document']['machine']), 'Sin dato de baja no se inventa is_active (C2)');

    $unsigned = SiteServiceSheetProjector::project([
        'ticket_code' => 'INC-2026-000101',
        'status' => 'RESOLVED',
        'current' => true,
        'document' => ['technician' => ['name' => 'Juan Pérez']],
        'sheet' => null,
        'history' => [],
    ], 12);
    assertShvSame(null, $unsigned['sheet'], 'Un expediente sin firma publica sheet = null (C4)');

    $liveOnly = SiteServiceSheetProjector::project([
        'ticket_code' => 'INC-2026-000101',
        'status' => 'CLOSED',
        'current' => true,
        'document' => ['technician' => ['name' => 'Juan Pérez'], 'parts' => []],
        'sheet' => null,
        'history' => [],
    ], 12, 'true');
    assertShvSame(true, $liveOnly['document']['machine']['is_active'], 'La máquina activa viaja como true (C2)');
    assertShvSame([], $liveOnly['document']['parts'], 'Sin piezas el bloque queda vacío, nunca null (Art. V.4)');

    $noParts = SiteServiceSheetProjector::project(['ticket_code' => 'INC-1', 'status' => 'RESOLVED'], 5);
    assertShvSame([], $noParts['document']['parts'], 'Un documento sin piezas publica un arreglo vacío (Art. V.4)');
    assertShvSame([], $noParts['history'], 'Sin historial se publica un arreglo vacío (Q1)');
} catch (Throwable $exception) {
    fwrite(STDERR, "\n[FAIL] " . $exception->getMessage() . "\n");
    exit(1);
}

echo "======================================================================\n";
echo " VENDGUARD · T-SHV-01 · Dominio histórico de sede, SLA A4 y proyector\n";
echo " Total Aserciones: {$assertions}\n";
echo " RESULTADO: 100% EN VERDE\n";
echo "======================================================================\n";
exit(0);
