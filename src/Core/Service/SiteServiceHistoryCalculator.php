<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use Throwable;
use VendGuard\Core\Domain\Model\MachineType;
use VendGuard\Core\Domain\ValueObject\IncidentCategory;
use VendGuard\Core\Domain\ValueObject\SlaTier;
use VendGuard\Core\Domain\ValueObject\UrgencyLevel;

/**
 * SiteServiceHistoryCalculator
 *
 * Motor puro del Archivo Histórico de Actuaciones, SLA y Albaranes A4 en el
 * Portal de Sede (Módulo 43; `D2`, `Q2`–`Q4`, `Q6`, `QA-3`, `QA-4`, Art. II).
 *
 * No lee la base de datos, no consulta el reloj —salvo que el llamante lo
 * inyecte— y no escribe nada: entran las filas que
 * `PdoSiteServiceHistoryRepository` ya ha resuelto con `i.deleted_at IS NULL` y
 * salen filas proyectadas por lista blanca, KPIs mensuales y tablas ordenadas.
 *
 * Reglas que aplica, en el orden de la especificación:
 *
 *   1. **SLA neto (`D2`, Art. II).** `net_resolution_seconds = GREATEST(0,
 *      (resolved_at - created_at) - total_pending_info_seconds)` y el objetivo
 *      efectivo es `240` cuando `SlaTargetCalculator::isColdChainRisk()` es
 *      verdadero, o el `sla_target_minutes` congelado en el expediente. El techo
 *      sanitario manda aunque el contrato de la sede permita más minutos.
 *   2. **Elegibilidad (`QA-4`).** `CANCELLED` y `CLOSED` sin `resolved_at`
 *      publican `net_resolution_seconds = null`, `pending_info_seconds = null`
 *      y `sla_outcome = 'NOT_APPLICABLE'`, pero conservan
 *      `effective_sla_target_minutes` para que la UI explique el plazo.
 *   3. **Ventana de garantía (`D1`).** Una `RESOLVED` con `<= 48 h` desde
 *      `resolved_at` marca `in_warranty_window = true` y muestra *«Resuelta (en
 *      garantía 48 h)»*.
 *   4. **Alias enmascarado (`Q3`).** `Servicio de Reposición` para
 *      `L1_RESTOCKER` y `Servicio Técnico Oficial` para `L2_SAT`, con
 *      `· Operador #NN` derivado del `s.technician_id` de la hoja cuando existe
 *      y del `assigned_technician_id` en proyección viva (`QA-4`). Jamás se
 *      publica el identificador crudo.
 *   5. **Cancelación neutra (`Q2`).** `cancellation_reason` nunca se proyecta;
 *      las `CANCELLED` muestran `cancellation_notice` fijo.
 *   6. **Resumen mensual (`RF-02`, `Q3`, `Q4`).** `L1_RESTOCKER` y `L2_SAT`
 *      computan juntos en SLA/MTTR; solo `L2_SAT` entra en el denominador de
 *      albaranes. `signed_sheets_count` y `attested_absence_sheets_count` leen
 *      la hoja vigente que el repositorio ya ancló con la regla `S7`
 *      (`sh.resolution_at = i.resolved_at`).
 *   7. **Informe A4 (`Q6`, `QA-3`).** `by_machine` incluye solo máquinas con al
 *      menos una actuación resuelta y ordena por prevalencia sanitaria; la tabla
 *      `interventions` ordena por `resolved_at DESC, id DESC` y se corta en
 *      `200` filas conservando siempre las más recientes.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias, sin E/S.
 * Dualismo Lingüístico: código en inglés, claves del contrato en castellano.
 */
final class SiteServiceHistoryCalculator
{
    /** Zona horaria de negocio del módulo (`D2`). */
    public const TIMEZONE = 'Europe/Madrid';

    /** Ventana de garantía de una resolución (`Art. V.6`, `D1`). */
    public const WARRANTY_WINDOW_HOURS = 48;

    /** Techo sanitario innegociable del Art. II. */
    public const COLD_CHAIN_CEILING_MINUTES = SlaTargetCalculator::COLD_CHAIN_CEILING_MINUTES;

    /** Tope de filas de la tabla `interventions` del informe A4 (`Q6`). */
    public const INTERVENTIONS_LIMIT = 200;

    /** Nota neutra de una actuación cancelada (`Q2`). */
    public const CANCELLATION_NOTICE = 'Actuación cancelada · No computa en SLA';

    /** Dictámenes SLA del contrato (`D2`, `QA-4`). */
    public const OUTCOME_COMPLIANT = 'COMPLIANT';
    public const OUTCOME_BREACHED = 'BREACHED';
    public const OUTCOME_NOT_APPLICABLE = 'NOT_APPLICABLE';

    /** Niveles operativos del expediente (M36, `Q3`). */
    public const LEVEL_RESTOCKER = 'L1_RESTOCKER';
    public const LEVEL_SAT = 'L2_SAT';

    /** Alias oficial sin identificador cuando el operario es desconocido (`Q3`). */
    public const RESTOCKER_ALIAS = 'Servicio de Reposición';
    public const SAT_ALIAS = 'Servicio Técnico Oficial';

    /**
     * Proyecta una fila del listado histórico con la lista blanca de `RF-01.3`.
     *
     * @param array<string, mixed> $row Fila resuelta por el repositorio.
     * @param DateTimeImmutable|null $now Reloj inyectado para la garantía de 48 h.
     * @return array<string, mixed>
     */
    public static function buildHistoryRow(array $row, ?DateTimeImmutable $now = null): array
    {
        $timezone = new DateTimeZone(self::TIMEZONE);
        $reference = $now === null ? new DateTimeImmutable('now', $timezone) : $now->setTimezone($timezone);

        $status = self::text($row['status'] ?? '');
        $dispatchLevel = self::normalizeDispatchLevel($row['dispatch_level'] ?? null);
        $resolvedAt = self::asDate($row['resolved_at'] ?? null);
        $metrics = self::resolveMetrics($row);

        $inWarranty = $status === 'RESOLVED'
            && $resolvedAt !== null
            && ($reference->getTimestamp() - $resolvedAt->getTimestamp()) <= self::WARRANTY_WINDOW_HOURS * 3600;

        $operatorId = self::asPositiveInt($row['technician_id'] ?? null)
            ?? self::asPositiveInt($row['assigned_technician_id'] ?? null);

        return [
            'incident_id' => self::asPositiveInt($row['incident_id'] ?? null) ?? 0,
            'ticket_code' => self::text($row['ticket_code'] ?? ''),
            'machine_id' => self::asPositiveInt($row['machine_id'] ?? null) ?? 0,
            'machine_code' => self::text($row['machine_code'] ?? ''),
            'machine_model' => self::text($row['machine_model'] ?? ''),
            'machine_type' => self::machineTypeValue($row),
            'machine_is_active' => self::toBool($row['machine_is_active'] ?? true),
            'category' => self::text($row['category'] ?? ''),
            'category_label' => self::categoryLabel($row),
            'urgency' => self::text($row['urgency'] ?? ''),
            'status' => $status,
            'status_label' => self::statusLabel($status, $inWarranty),
            'in_warranty_window' => $inWarranty,
            'dispatch_level' => $dispatchLevel,
            'is_level1_restocker' => $dispatchLevel === self::LEVEL_RESTOCKER,
            'description' => self::nullableText($row['description'] ?? null),
            'resolution_diagnosis' => self::nullableText($row['resolution_diagnosis'] ?? null),
            'resolution_action' => self::nullableText($row['resolution_action'] ?? null),
            'cancellation_notice' => self::neutralizeCancellationNotice($status),
            'technician_alias' => $operatorId === null ? null : self::maskOperatorAlias($operatorId, $dispatchLevel),
            'sla_tier' => self::slaTierValue($row),
            'sla_tier_label' => self::slaTierLabel($row),
            'is_cold_chain_risk' => $metrics['cold'] ?? self::isColdChainRisk($row),
            'effective_sla_target_minutes' => $metrics['target'] ?? self::resolveEffectiveTargetMinutes($row),
            'net_resolution_seconds' => $metrics['net'] ?? null,
            'pending_info_seconds' => $metrics['pending'] ?? null,
            'sla_outcome' => $metrics['outcome'] ?? self::OUTCOME_NOT_APPLICABLE,
            'created_at' => self::timestampText($row['created_at'] ?? null),
            'resolved_at' => self::timestampText($row['resolved_at'] ?? null),
            'closed_at' => self::timestampText($row['closed_at'] ?? null),
            'cancelled_at' => self::timestampText($row['cancelled_at'] ?? null),
            'effective_activity_at' => self::firstTimestamp($row, ['resolved_at', 'closed_at', 'cancelled_at', 'created_at']),
            'can_open_service_sheet' => $dispatchLevel === self::LEVEL_SAT
                && ($status === 'RESOLVED' || $status === 'CLOSED'),
            'has_current_service_sheet' => self::toBool($row['has_current_service_sheet'] ?? false),
            'service_sheet_signed' => self::nullableBool($row['service_sheet_signed'] ?? null),
            'service_sheet_absent' => self::nullableBool($row['service_sheet_absent'] ?? null),
            'service_sheets_count' => max(0, self::asInt($row['service_sheets_count'] ?? 0)),
        ];
    }

    /**
     * Bloque `summary` del contrato §2.2 sobre el 100 % del mes (`RF-02`).
     *
     * @param list<array<string, mixed>> $resolvedRecords
     * @return array<string, int|float|bool|null>
     */
    public static function buildSummary(array $resolvedRecords, int $cancelledTotal = 0): array
    {
        $total = 0;
        $compliant = 0;
        $breached = 0;
        $netSum = 0;
        $coldTotal = 0;
        $coldCompliant = 0;
        $coldBreached = 0;
        $satTotal = 0;
        $signedSheets = 0;
        $absenceSheets = 0;
        $tiers = [];

        foreach ($resolvedRecords as $row) {
            $metrics = self::resolveMetrics($row);
            if ($metrics === null) {
                continue;
            }

            $total++;
            $netSum += $metrics['net'];

            if ($metrics['outcome'] === self::OUTCOME_COMPLIANT) {
                $compliant++;
            } else {
                $breached++;
            }

            if ($metrics['cold']) {
                $coldTotal++;
                if ($metrics['outcome'] === self::OUTCOME_COMPLIANT) {
                    $coldCompliant++;
                } else {
                    $coldBreached++;
                }
            }

            if (self::normalizeDispatchLevel($row['dispatch_level'] ?? null) === self::LEVEL_SAT) {
                $satTotal++;
                if (self::toBool($row['service_sheet_signed'] ?? false)) {
                    $signedSheets++;
                }
                if (self::toBool($row['service_sheet_absent'] ?? false)) {
                    $absenceSheets++;
                }
            }

            $tier = self::slaTierValue($row);
            if ($tier !== '') {
                $tiers[$tier] = true;
            }
        }

        return [
            'resolved_total' => $total,
            'cancelled_total' => max(0, $cancelledTotal),
            'sla_compliant_count' => $compliant,
            'sla_breached_count' => $breached,
            'sla_compliance_pct' => $total > 0 ? round($compliant / $total * 100, 2) : null,
            'avg_net_mttr_seconds' => $total > 0 ? (int)round($netSum / $total) : null,
            'cold_chain_total' => $coldTotal,
            'cold_chain_compliant_count' => $coldCompliant,
            'cold_chain_breached_count' => $coldBreached,
            'cold_chain_compliance_pct' => $coldTotal > 0 ? round($coldCompliant / $coldTotal * 100, 2) : null,
            'has_cold_chain_alert' => $coldBreached > 0,
            'sat_resolved_total' => $satTotal,
            'signed_sheets_count' => $signedSheets,
            'attested_absence_sheets_count' => $absenceSheets,
            'mixed_sla_tiers_in_month' => count($tiers) > 1,
        ];
    }

    /**
     * Bloques analíticos del Informe Mensual de SLA A4 (`RF-04.1`, `Q6`, `QA-3`).
     *
     * @param list<array<string, mixed>> $resolvedRecords
     * @return array<string, mixed>
     */
    public static function buildMonthlyReport(array $resolvedRecords, int $cancelledTotal = 0): array
    {
        $entries = [];
        foreach ($resolvedRecords as $row) {
            $metrics = self::resolveMetrics($row);
            if ($metrics === null) {
                continue;
            }

            $entries[] = ['row' => $row, 'metrics' => $metrics];
        }

        return [
            'summary' => self::buildSummary($resolvedRecords, $cancelledTotal),
            'by_machine' => self::buildByMachine($entries),
            'interventions_limit' => self::INTERVENTIONS_LIMIT,
            'interventions_total' => count($entries),
            'interventions_truncated' => count($entries) > self::INTERVENTIONS_LIMIT,
            'interventions' => self::buildInterventions($entries),
        ];
    }

    /**
     * Alias oficial enmascarado del operario (`Q3`, `QA-4`).
     *
     * Sin identificador devuelve el alias sin número; la fila del listado decide
     * si un expediente sin ninguna asignación debe publicar `null`.
     */
    public static function maskOperatorAlias(?int $operatorId, ?string $dispatchLevel = self::LEVEL_SAT): string
    {
        $alias = self::normalizeDispatchLevel($dispatchLevel) === self::LEVEL_RESTOCKER
            ? self::RESTOCKER_ALIAS
            : self::SAT_ALIAS;

        if ($operatorId === null) {
            return $alias;
        }

        return sprintf('%s · Operador #%02d', $alias, $operatorId);
    }

    /**
     * Nota neutra de cancelación (`Q2`); `null` en cualquier otro estado.
     */
    public static function neutralizeCancellationNotice(string $status): ?string
    {
        return strtoupper(trim($status)) === 'CANCELLED' ? self::CANCELLATION_NOTICE : null;
    }

    /**
     * Agrupa por máquina y ordena bajo prevalencia sanitaria (`QA-3`).
     *
     * @param list<array{row: array<string, mixed>, metrics: array<string, mixed>}> $entries
     * @return list<array<string, mixed>>
     */
    private static function buildByMachine(array $entries): array
    {
        $groups = [];

        foreach ($entries as $entry) {
            $row = $entry['row'];
            $metrics = $entry['metrics'];
            $machineId = self::asPositiveInt($row['machine_id'] ?? null) ?? 0;

            if (!isset($groups[$machineId])) {
                $groups[$machineId] = [
                    'machine_id' => $machineId,
                    'machine_code' => self::text($row['machine_code'] ?? ''),
                    'machine_model' => self::text($row['machine_model'] ?? ''),
                    'machine_type' => self::machineTypeValue($row),
                    'machine_is_active' => self::toBool($row['machine_is_active'] ?? true),
                    'resolved_count' => 0,
                    'compliant_count' => 0,
                    'breached_count' => 0,
                    'net_sum' => 0,
                    'cold_chain_breached_count' => 0,
                ];
            }

            $groups[$machineId]['resolved_count']++;
            $groups[$machineId]['net_sum'] += $metrics['net'];

            if ($metrics['outcome'] === self::OUTCOME_COMPLIANT) {
                $groups[$machineId]['compliant_count']++;
            } else {
                $groups[$machineId]['breached_count']++;
            }

            if ($metrics['cold'] && $metrics['outcome'] === self::OUTCOME_BREACHED) {
                $groups[$machineId]['cold_chain_breached_count']++;
            }
        }

        $rows = [];
        foreach ($groups as $group) {
            $resolvedCount = (int)$group['resolved_count'];
            $rows[] = [
                'machine_id' => (int)$group['machine_id'],
                'machine_code' => (string)$group['machine_code'],
                'machine_model' => (string)$group['machine_model'],
                'machine_type' => (string)$group['machine_type'],
                'machine_is_active' => (bool)$group['machine_is_active'],
                'resolved_count' => $resolvedCount,
                'compliant_count' => (int)$group['compliant_count'],
                'breached_count' => (int)$group['breached_count'],
                'compliance_pct' => $resolvedCount > 0
                    ? round((int)$group['compliant_count'] / $resolvedCount * 100, 2)
                    : null,
                'avg_net_mttr_seconds' => $resolvedCount > 0
                    ? (int)round((int)$group['net_sum'] / $resolvedCount)
                    : null,
                'cold_chain_breached_count' => (int)$group['cold_chain_breached_count'],
            ];
        }

        usort($rows, static function (array $left, array $right): int {
            $comparison = $right['cold_chain_breached_count'] <=> $left['cold_chain_breached_count'];
            if ($comparison !== 0) {
                return $comparison;
            }

            $comparison = $right['breached_count'] <=> $left['breached_count'];
            if ($comparison !== 0) {
                return $comparison;
            }

            $comparison = $right['resolved_count'] <=> $left['resolved_count'];
            if ($comparison !== 0) {
                return $comparison;
            }

            return strcmp(mb_strtoupper($left['machine_code']), mb_strtoupper($right['machine_code']));
        });

        return $rows;
    }

    /**
     * Tabla `interventions` acotada a `200` filas (`Q6`, `QA-3`).
     *
     * @param list<array{row: array<string, mixed>, metrics: array<string, mixed>}> $entries
     * @return list<array<string, mixed>>
     */
    private static function buildInterventions(array $entries): array
    {
        usort($entries, static function (array $left, array $right): int {
            $leftResolved = self::asDate($left['row']['resolved_at'] ?? null);
            $rightResolved = self::asDate($right['row']['resolved_at'] ?? null);

            $comparison = ($rightResolved?->getTimestamp() ?? 0) <=> ($leftResolved?->getTimestamp() ?? 0);
            if ($comparison !== 0) {
                return $comparison;
            }

            $leftId = self::asPositiveInt($left['row']['incident_id'] ?? null) ?? 0;
            $rightId = self::asPositiveInt($right['row']['incident_id'] ?? null) ?? 0;

            return $rightId <=> $leftId;
        });

        $projected = [];
        foreach (array_slice($entries, 0, self::INTERVENTIONS_LIMIT) as $entry) {
            $row = $entry['row'];
            $metrics = $entry['metrics'];
            $dispatchLevel = self::normalizeDispatchLevel($row['dispatch_level'] ?? null);
            $operatorId = self::asPositiveInt($row['technician_id'] ?? null)
                ?? self::asPositiveInt($row['assigned_technician_id'] ?? null);

            $projected[] = [
                'incident_id' => self::asPositiveInt($row['incident_id'] ?? null) ?? 0,
                'ticket_code' => self::text($row['ticket_code'] ?? ''),
                'machine_code' => self::text($row['machine_code'] ?? ''),
                'machine_model' => self::text($row['machine_model'] ?? ''),
                'machine_is_active' => self::toBool($row['machine_is_active'] ?? true),
                'category_label' => self::categoryLabel($row),
                'status_label' => self::statusLabel(self::text($row['status'] ?? ''), false),
                'dispatch_level' => $dispatchLevel,
                'technician_alias' => $operatorId === null
                    ? null
                    : self::maskOperatorAlias($operatorId, $dispatchLevel),
                'sla_tier_label' => self::slaTierLabel($row),
                'resolved_at' => self::timestampText($row['resolved_at'] ?? null),
                'effective_activity_at' => self::firstTimestamp($row, ['resolved_at', 'closed_at', 'cancelled_at', 'created_at']),
                'net_resolution_seconds' => $metrics['net'],
                'effective_sla_target_minutes' => $metrics['target'],
                'is_cold_chain_risk' => $metrics['cold'],
                'sla_outcome' => $metrics['outcome'],
                'service_sheet_signed' => self::nullableBool($row['service_sheet_signed'] ?? null),
            ];
        }

        return $projected;
    }

    /**
     * Métricas SLA de una fila elegible; `null` si no entra en denominadores.
     *
     * @param array<string, mixed> $row
     * @return array{net: int, pending: int, target: int, cold: bool, outcome: string}|null
     */
    private static function resolveMetrics(array $row): ?array
    {
        $status = self::text($row['status'] ?? '');
        if ($status !== 'RESOLVED' && $status !== 'CLOSED') {
            return null;
        }

        $resolvedAt = self::asDate($row['resolved_at'] ?? null);
        $createdAt = self::asDate($row['created_at'] ?? null);
        if ($resolvedAt === null || $createdAt === null) {
            return null;
        }

        $pending = max(0, self::asInt($row['pending_info_seconds'] ?? $row['total_pending_info_seconds'] ?? 0));
        $net = max(0, $resolvedAt->getTimestamp() - $createdAt->getTimestamp() - $pending);
        $target = self::resolveEffectiveTargetMinutes($row);

        return [
            'net' => $net,
            'pending' => $pending,
            'target' => $target,
            'cold' => self::isColdChainRisk($row),
            'outcome' => $net <= $target * 60 ? self::OUTCOME_COMPLIANT : self::OUTCOME_BREACHED,
        ];
    }

    /**
     * Objetivo efectivo: techo sanitario o minutos congelados del expediente.
     *
     * @param array<string, mixed> $row
     */
    private static function resolveEffectiveTargetMinutes(array $row): int
    {
        if (self::isColdChainRisk($row)) {
            return self::COLD_CHAIN_CEILING_MINUTES;
        }

        $snapshot = self::asPositiveInt($row['sla_target_minutes'] ?? null);
        if ($snapshot !== null) {
            return $snapshot;
        }

        $tier = SlaTier::tryFrom(self::slaTierValue($row));
        $urgency = UrgencyLevel::tryFrom(self::text($row['urgency'] ?? ''));
        if ($tier !== null && $urgency !== null) {
            return $tier->contractualTargetMinutes($urgency);
        }

        return SlaTier::STANDARD->contractualTargetMinutes(UrgencyLevel::MEDIUM);
    }

    /**
     * Riesgo de cadena de frío delegado en `SlaTargetCalculator` (Art. II).
     *
     * @param array<string, mixed> $row
     */
    private static function isColdChainRisk(array $row): bool
    {
        $machineType = MachineType::tryFrom(self::machineTypeValue($row));
        $category = IncidentCategory::tryFrom(self::text($row['category'] ?? ''));
        $urgency = UrgencyLevel::tryFrom(self::text($row['urgency'] ?? ''));

        if ($machineType === null || $category === null || $urgency === null) {
            return false;
        }

        return SlaTargetCalculator::isColdChainRisk($machineType, $category, $urgency);
    }

    /**
     * Etiqueta de estado con la ventana de garantía de 48 h (`D1`).
     */
    private static function statusLabel(string $status, bool $inWarranty): string
    {
        return match ($status) {
            'RESOLVED' => $inWarranty ? 'Resuelta (en garantía 48 h)' : 'Resuelta',
            'CLOSED' => 'Cerrada',
            'CANCELLED' => 'Cancelada',
            default => $status,
        };
    }

    /**
     * @param array<string, mixed> $row
     */
    private static function categoryLabel(array $row): string
    {
        $category = IncidentCategory::tryFrom(self::text($row['category'] ?? ''));

        return $category === null ? self::text($row['category'] ?? '') : $category->label();
    }

    /**
     * @param array<string, mixed> $row
     */
    private static function machineTypeValue(array $row): string
    {
        return self::text($row['machine_type'] ?? $row['machine_type_snapshot'] ?? '');
    }

    /**
     * @param array<string, mixed> $row
     */
    private static function slaTierValue(array $row): string
    {
        return self::text($row['sla_tier'] ?? $row['sla_tier_snapshot'] ?? '');
    }

    /**
     * @param array<string, mixed> $row
     */
    private static function slaTierLabel(array $row): string
    {
        $tier = SlaTier::tryFrom(self::slaTierValue($row));

        return $tier === null ? self::slaTierValue($row) : $tier->label();
    }

    /**
     * Nivel de despacho normalizado; por defecto `L2_SAT` como el esquema.
     */
    private static function normalizeDispatchLevel(mixed $value): string
    {
        return self::text($value) === self::LEVEL_RESTOCKER ? self::LEVEL_RESTOCKER : self::LEVEL_SAT;
    }

    /**
     * Primer instante disponible de la fila (`D2`).
     *
     * @param array<string, mixed> $row
     * @param list<string> $keys
     */
    private static function firstTimestamp(array $row, array $keys): ?string
    {
        foreach ($keys as $key) {
            $value = self::timestampText($row[$key] ?? null);
            if ($value !== null) {
                return $value;
            }
        }

        return null;
    }

    private static function timestampText(mixed $value): ?string
    {
        if ($value instanceof DateTimeInterface) {
            return $value->format('Y-m-d H:i:s');
        }

        return self::nullableText($value);
    }

    private static function asDate(mixed $value): ?DateTimeImmutable
    {
        if ($value instanceof DateTimeImmutable) {
            return $value;
        }

        if ($value instanceof DateTimeInterface) {
            return DateTimeImmutable::createFromInterface($value);
        }

        if (!is_string($value)) {
            return null;
        }

        $normalized = trim($value);
        if ($normalized === '') {
            return null;
        }

        try {
            return new DateTimeImmutable($normalized, new DateTimeZone(self::TIMEZONE));
        } catch (Throwable) {
            return null;
        }
    }

    private static function text(mixed $value): string
    {
        if (is_string($value)) {
            return trim($value);
        }

        if (is_int($value) || is_float($value)) {
            return (string)$value;
        }

        return '';
    }

    private static function nullableText(mixed $value): ?string
    {
        $text = self::text($value);

        return $text === '' ? null : $text;
    }

    private static function asInt(mixed $value): int
    {
        if (is_int($value)) {
            return $value;
        }

        if (is_float($value)) {
            return (int)$value;
        }

        if (is_string($value) && preg_match('/^[+-]?[0-9]+$/', trim($value)) === 1) {
            return (int)trim($value);
        }

        return 0;
    }

    private static function asPositiveInt(mixed $value): ?int
    {
        $integer = self::asInt($value);

        return $integer > 0 ? $integer : null;
    }

    private static function toBool(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }

        if (is_int($value)) {
            return $value !== 0;
        }

        if (is_string($value)) {
            return in_array(strtolower(trim($value)), ['1', 'true', 't', 'yes', 'si', 'sí', 'on'], true);
        }

        return false;
    }

    private static function nullableBool(mixed $value): ?bool
    {
        return $value === null ? null : self::toBool($value);
    }
}
